import {
  computeAnchor,
  createDocument,
  defaultSubstrateFor,
  reflowDocument,
  type Layer,
  type Material,
  type ProjectDocument,
  type Scene,
  type SurfaceSide,
} from "@openpack3d/document";
import {
  buildStructure,
  getStructure,
  insideView,
  resolveParams,
  type StructureBuild,
} from "@openpack3d/geometry";
import { create } from "zustand";

export type ViewMode = "3d" | "2d" | "split";
export type LeftTab =
  "models" | "size" | "design" | "layers" | "material" | "scene" | "export" | "check";

const HISTORY_LIMIT = 100;
const MERGE_WINDOW_MS = 700;

export interface ProjectRef {
  id: string;
  source: "local" | "cloud";
  /** Server version for optimistic concurrency (cloud only). */
  version?: number;
}

interface EditorState {
  project: ProjectRef | null;
  doc: ProjectDocument;
  build: StructureBuild;
  insideBuild: StructureBuild;
  side: SurfaceSide;
  selection: string[];
  view: ViewMode;
  leftTab: LeftTab;
  past: ProjectDocument[];
  future: ProjectDocument[];
  lastMergeKey: string | null;
  lastMergeAt: number;
  dirty: boolean;
  savedAt: number | null;
  busy: string | null;

  load(doc: ProjectDocument, project: ProjectRef | null): void;
  newProject(structureId: string): void;
  commit(doc: ProjectDocument, mergeKey?: string): void;
  undo(): void;
  redo(): void;
  setStructure(structureId: string): void;
  setParams(params: Record<string, number>, mergeKey?: string): void;
  setName(name: string): void;
  setUnits(units: ProjectDocument["units"]): void;
  setMaterial(patch: Partial<Material>): void;
  setScene(patch: Partial<Scene>, mergeKey?: string): void;
  setSurfaceBackground(color: string | null): void;
  addLayers(layers: Layer[], select?: boolean): void;
  updateLayer(
    id: string,
    patch: Partial<Layer>,
    opts?: { mergeKey?: string; reanchor?: boolean },
  ): void;
  replaceLayer(id: string, layers: Layer[]): void;
  removeLayers(ids: string[]): void;
  moveLayer(id: string, dir: "up" | "down" | "top" | "bottom"): void;
  duplicateLayers(ids: string[]): void;
  select(ids: string[]): void;
  setSide(side: SurfaceSide): void;
  setView(view: ViewMode): void;
  setLeftTab(tab: LeftTab): void;
  markSaved(project?: ProjectRef): void;
  setBusy(msg: string | null): void;
}

const builds = (doc: ProjectDocument) => {
  const build = buildStructure(doc.structure.id, doc.structure.params);
  return { build, insideBuild: insideView(build) };
};

const initialDoc = createDocument("reverse-tuck-end");

export const useEditor = create<EditorState>((set, get) => {
  const surfaceBuild = (side: SurfaceSide) => (side === "inside" ? get().insideBuild : get().build);

  const mutateSurface = (fn: (layers: Layer[]) => Layer[], mergeKey?: string) => {
    const { doc, side } = get();
    get().commit({ ...doc, [side]: { ...doc[side], layers: fn(doc[side].layers) } }, mergeKey);
  };

  return {
    project: null,
    doc: initialDoc,
    ...builds(initialDoc),
    side: "outside",
    selection: [],
    view: "3d",
    leftTab: "design",
    past: [],
    future: [],
    lastMergeKey: null,
    lastMergeAt: 0,
    dirty: false,
    savedAt: null,
    busy: null,

    load(doc, project) {
      set({
        doc,
        ...builds(doc),
        project,
        past: [],
        future: [],
        selection: [],
        dirty: false,
        savedAt: Date.now(),
        side: "outside",
      });
    },

    newProject(structureId) {
      const doc = createDocument(structureId);
      set({
        doc,
        ...builds(doc),
        project: null,
        past: [],
        future: [],
        selection: [],
        dirty: false,
        savedAt: null,
        side: "outside",
      });
    },

    commit(doc, mergeKey) {
      const s = get();
      if (doc === s.doc) return;
      const now = Date.now();
      const merge =
        mergeKey && mergeKey === s.lastMergeKey && now - s.lastMergeAt < MERGE_WINDOW_MS;
      const past = merge ? s.past : [...s.past, s.doc].slice(-HISTORY_LIMIT);
      const structureChanged =
        doc.structure.id !== s.doc.structure.id ||
        JSON.stringify(doc.structure.params) !== JSON.stringify(s.doc.structure.params);
      set({
        doc,
        ...(structureChanged ? builds(doc) : {}),
        past,
        future: [],
        lastMergeKey: mergeKey ?? null,
        lastMergeAt: now,
        dirty: true,
      });
    },

    undo() {
      const { past, doc, future } = get();
      const prev = past[past.length - 1];
      if (!prev) return;
      set({
        doc: prev,
        ...builds(prev),
        past: past.slice(0, -1),
        future: [doc, ...future],
        lastMergeKey: null,
        dirty: true,
      });
    },

    redo() {
      const { past, doc, future } = get();
      const next = future[0];
      if (!next) return;
      set({
        doc: next,
        ...builds(next),
        past: [...past, doc],
        future: future.slice(1),
        lastMergeKey: null,
        dirty: true,
      });
    },

    setStructure(structureId) {
      const { doc } = get();
      if (doc.structure.id === structureId) return;
      const def = getStructure(structureId);
      const build = buildStructure(structureId, resolveParams(def));
      const kindChanged = build.kind !== get().build.kind;
      const next: ProjectDocument = {
        ...doc,
        structure: { id: structureId, params: build.params },
        material:
          kindChanged || doc.material.substrate === defaultSubstrateFor(doc.structure.id)
            ? { ...doc.material, substrate: defaultSubstrateFor(structureId) }
            : doc.material,
      };
      get().commit(reflowDocument(next, build));
      set({ selection: [], side: build.kind === "folding" ? get().side : "outside" });
    },

    setParams(params, mergeKey) {
      const { doc } = get();
      const build = buildStructure(doc.structure.id, { ...doc.structure.params, ...params });
      get().commit(reflowDocument(doc, build), mergeKey ?? "params");
    },

    setName(name) {
      get().commit({ ...get().doc, name: name.trim() || "Untitled" }, "name");
    },

    setUnits(units) {
      get().commit({ ...get().doc, units });
    },

    setMaterial(patch) {
      const { doc } = get();
      get().commit({ ...doc, material: { ...doc.material, ...patch } }, "material");
    },

    setScene(patch, mergeKey) {
      const { doc } = get();
      get().commit(
        { ...doc, scene: { ...doc.scene, ...patch } },
        mergeKey ?? `scene:${Object.keys(patch).join(",")}`,
      );
    },

    setSurfaceBackground(color) {
      const { doc, side } = get();
      get().commit({ ...doc, [side]: { ...doc[side], background: color } }, `bg:${side}`);
    },

    addLayers(layers, selectNew = true) {
      const b = surfaceBuild(get().side);
      const anchored = layers.map((l) => (l.anchor ? l : { ...l, anchor: computeAnchor(l, b) }));
      mutateSurface((ls) => [...ls, ...anchored]);
      if (selectNew) set({ selection: anchored.map((l) => l.id) });
    },

    updateLayer(id, patch, opts = {}) {
      const b = surfaceBuild(get().side);
      const reanchor =
        opts.reanchor ??
        ("x" in patch ||
          "y" in patch ||
          "width" in patch ||
          "height" in patch ||
          "sheetAnchored" in patch);
      mutateSurface(
        (ls) =>
          ls.map((l) => {
            if (l.id !== id) return l;
            const next = { ...l, ...patch } as Layer;
            return reanchor ? { ...next, anchor: computeAnchor(next, b) } : next;
          }),
        opts.mergeKey,
      );
    },

    replaceLayer(id, layers) {
      const b = surfaceBuild(get().side);
      mutateSurface((ls) => {
        const i = ls.findIndex((l) => l.id === id);
        if (i < 0) return ls;
        const anchored = layers.map((l) => (l.anchor ? l : { ...l, anchor: computeAnchor(l, b) }));
        return [...ls.slice(0, i), ...anchored, ...ls.slice(i + 1)];
      });
      set({ selection: layers.map((l) => l.id) });
    },

    removeLayers(ids) {
      mutateSurface((ls) => ls.filter((l) => !ids.includes(l.id)));
      set({ selection: get().selection.filter((s) => !ids.includes(s)) });
    },

    moveLayer(id, dir) {
      mutateSurface((ls) => {
        const i = ls.findIndex((l) => l.id === id);
        if (i < 0) return ls;
        const copy = [...ls];
        const [item] = copy.splice(i, 1);
        const j =
          dir === "up"
            ? Math.min(i + 1, ls.length - 1)
            : dir === "down"
              ? Math.max(i - 1, 0)
              : dir === "top"
                ? ls.length - 1
                : 0;
        copy.splice(j, 0, item!);
        return copy;
      });
    },

    duplicateLayers(ids) {
      const b = surfaceBuild(get().side);
      const { doc, side } = get();
      const clones = doc[side].layers
        .filter((l) => ids.includes(l.id))
        .map((l) => {
          const c = {
            ...l,
            id: `${l.id.split("_")[0]}_${Math.random().toString(36).slice(2, 10)}`,
            x: l.x + 5,
            y: l.y + 5,
            name: `${l.name} copy`,
          } as Layer;
          return { ...c, anchor: computeAnchor(c, b) };
        });
      mutateSurface((ls) => [...ls, ...clones]);
      set({ selection: clones.map((c) => c.id) });
    },

    select(ids) {
      set({ selection: ids });
    },
    setSide(side) {
      set({ side, selection: [] });
    },
    setView(view) {
      set({ view });
    },
    setLeftTab(leftTab) {
      set({ leftTab });
    },
    markSaved(project) {
      set({ dirty: false, savedAt: Date.now(), ...(project ? { project } : {}) });
    },
    setBusy(busy) {
      set({ busy });
    },
  };
});

export const currentSurfaceBuild = () => {
  const s = useEditor.getState();
  return s.side === "inside" ? s.insideBuild : s.build;
};

if (import.meta.env.DEV && typeof window !== "undefined") {
  (window as unknown as { __op3dStore: typeof useEditor }).__op3dStore = useEditor;
}
