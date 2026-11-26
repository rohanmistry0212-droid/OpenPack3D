import {
  buildStructure,
  getStructure,
  insideView,
  panelAt,
  polygonBounds,
  resolveParams,
  type Rect,
  type Segment,
  type StructureBuild,
} from "@openpack3d/geometry";
import { defaultSubstrateFor } from "./materials";
import {
  ProjectDocumentSchema,
  SCHEMA_VERSION,
  type Anchor,
  type ImageLayer,
  type Layer,
  type ProjectDocument,
  type SurfaceDoc,
} from "./schema";

export const SHEET = "*";

let idCounter = 0;
export function newId(prefix = "l"): string {
  idCounter = (idCounter + 1) % 1_000_000;
  const rand = Math.random().toString(36).slice(2, 8);
  return `${prefix}_${Date.now().toString(36)}${rand}${idCounter.toString(36)}`;
}

export function createDocument(structureId: string, name?: string): ProjectDocument {
  const def = getStructure(structureId);
  return ProjectDocumentSchema.parse({
    schemaVersion: SCHEMA_VERSION,
    name: name ?? `Untitled ${def.name}`,
    structure: { id: structureId, params: resolveParams(def) },
    material: { substrate: defaultSubstrateFor(structureId), coating: "satin", baseColor: null },
  });
}

/** Validates and upgrades any stored document. Throws a ZodError on invalid input. */
export function parseDocument(input: unknown): ProjectDocument {
  const raw = (input ?? {}) as { schemaVersion?: number };
  if (raw.schemaVersion !== undefined && raw.schemaVersion > SCHEMA_VERSION) {
    throw new Error(
      `Document schema v${raw.schemaVersion} is newer than this app (v${SCHEMA_VERSION}). Please update.`,
    );
  }
  // Future migrations go here: if (raw.schemaVersion === 1) raw = migrate1to2(raw) …
  return ProjectDocumentSchema.parse(input);
}

export function sheetRect(build: StructureBuild): Rect {
  return build.dieline.bounds;
}

export function panelRect(build: StructureBuild, panelId: string): Rect | undefined {
  if (panelId === SHEET) return sheetRect(build);
  const p = build.panels.find((x) => x.id === panelId);
  return p ? polygonBounds(p.polygon) : undefined;
}

/** Computes the anchor for a layer from its current absolute position. */
export function computeAnchor(layer: Layer, build: StructureBuild): Anchor {
  const panelId = layer.sheetAnchored ? SHEET : (panelAt(build, layer.x, layer.y)?.id ?? SHEET);
  const r = panelRect(build, panelId)!;
  return {
    panelId,
    u: (layer.x - r.x) / r.width,
    v: (layer.y - r.y) / r.height,
    sw: layer.width / r.width,
    sh: layer.height / r.height,
  };
}

export function withAnchor<T extends Layer>(layer: T, build: StructureBuild): T {
  return { ...layer, anchor: computeAnchor(layer, build) };
}

/** Re-positions one layer for a new structure build according to its anchor and fit policy. */
export function reflowLayer<T extends Layer>(layer: T, build: StructureBuild): T {
  const anchor = layer.anchor;
  if (!anchor) return layer;
  const r = panelRect(build, anchor.panelId) ?? sheetRect(build);
  const x = r.x + anchor.u * r.width;
  const y = r.y + anchor.v * r.height;
  let width = layer.width;
  let height = layer.height;
  if (layer.fit === "stretch") {
    width = anchor.sw * r.width;
    height = anchor.sh * r.height;
  } else if (layer.fit === "scale") {
    const f = Math.min((anchor.sw * r.width) / layer.width, (anchor.sh * r.height) / layer.height);
    if (Number.isFinite(f) && f > 0) {
      width = layer.width * f;
      height = layer.height * f;
    }
  }
  const next: Layer = { ...layer, x, y, width, height };
  if (next.type === "text" && layer.type === "text" && layer.fit !== "fixed") {
    next.fontSize = layer.fontSize * (height / layer.height);
  }
  return next as T;
}

/**
 * Re-flows a whole surface after the structure changed (e.g. the user resized the box).
 * Anchors are kept relative to their panel, so artwork never drifts across fold lines —
 * the exact failure seen in other mockup tools.
 */
export function reflowSurface(surface: SurfaceDoc, build: StructureBuild): SurfaceDoc {
  return { ...surface, layers: surface.layers.map((l) => reflowLayer(l, build)) };
}

export function reflowDocument(doc: ProjectDocument, build: StructureBuild): ProjectDocument {
  return {
    ...doc,
    structure: { id: build.structureId, params: build.params },
    outside: reflowSurface(doc.outside, build),
    inside: reflowSurface(doc.inside, insideView(build)),
  };
}

/** Applies new structure parameters and re-flows all artwork. Returns the new doc and build. */
export function resizeDocument(doc: ProjectDocument, params: Record<string, number>) {
  const build = buildStructure(doc.structure.id, { ...doc.structure.params, ...params });
  return { doc: reflowDocument(doc, build), build };
}

const onSegment = (r: Rect, side: "top" | "bottom" | "left" | "right", creases: Segment[]) => {
  const tol = 0.01;
  const x0 = r.x,
    x1 = r.x + r.width,
    y0 = r.y,
    y1 = r.y + r.height;
  return creases.some((c) => {
    if (side === "top" || side === "bottom") {
      const y = side === "top" ? y0 : y1;
      return (
        Math.abs(c.a.y - y) < tol &&
        Math.abs(c.b.y - y) < tol &&
        Math.max(c.a.x, c.b.x) > x0 + tol &&
        Math.min(c.a.x, c.b.x) < x1 - tol
      );
    }
    const x = side === "left" ? x0 : x1;
    return (
      Math.abs(c.a.x - x) < tol &&
      Math.abs(c.b.x - x) < tol &&
      Math.max(c.a.y, c.b.y) > y0 + tol &&
      Math.min(c.a.y, c.b.y) < y1 - tol
    );
  });
};

/**
 * The printable rectangle of a panel: its bounds, extended by the bleed on free (cut) edges
 * only. Hinge edges stop exactly on the fold so colour never spills onto the neighbour panel.
 */
export function panelPrintRect(build: StructureBuild, panelId: string): Rect | undefined {
  const panel = build.panels.find((p) => p.id === panelId);
  if (!panel) return undefined;
  const pr = polygonBounds(panel.polygon);
  const bleed = build.artboard.bleed;
  const c = build.dieline.creases;
  const top = onSegment(pr, "top", c) ? 0 : bleed;
  const bottom = onSegment(pr, "bottom", c) ? 0 : bleed;
  const left = onSegment(pr, "left", c) ? 0 : bleed;
  const right = onSegment(pr, "right", c) ? 0 : bleed;
  return {
    x: pr.x - left,
    y: pr.y - top,
    width: pr.width + left + right,
    height: pr.height + top + bottom,
  };
}

/**
 * Splits an un-rotated full-sheet image (typically an uploaded print-ready dieline artwork)
 * into one cropped layer per printable panel. Each slice is anchored to its panel with the
 * `stretch` policy, so the artwork stays registered when the structure is resized.
 * Free (cut) edges get bleed; hinge edges are cut exactly on the fold.
 */
export function splitImageIntoPanels(layer: ImageLayer, build: StructureBuild): ImageLayer[] {
  if (Math.abs(layer.rotation % 360) > 0.01)
    throw new Error("Only un-rotated images can be split into panels.");
  const left = layer.x - layer.width / 2;
  const top = layer.y - layer.height / 2;
  const crop = layer.crop ?? { x: 0, y: 0, w: 1, h: 1 };
  const bleed = build.artboard.bleed;
  const out: ImageLayer[] = [];
  for (const panel of build.panels) {
    if (panel.printable === false) continue;
    const pr = polygonBounds(panel.polygon);
    const creases = build.dieline.creases;
    const ex = {
      top: onSegment(pr, "top", creases) ? 0 : bleed,
      bottom: onSegment(pr, "bottom", creases) ? 0 : bleed,
      left: onSegment(pr, "left", creases) ? 0 : bleed,
      right: onSegment(pr, "right", creases) ? 0 : bleed,
    };
    let x0 = pr.x - ex.left,
      y0 = pr.y - ex.top,
      x1 = pr.x + pr.width + ex.right,
      y1 = pr.y + pr.height + ex.bottom;
    x0 = Math.max(x0, left);
    y0 = Math.max(y0, top);
    x1 = Math.min(x1, left + layer.width);
    y1 = Math.min(y1, top + layer.height);
    if (x1 - x0 < 0.5 || y1 - y0 < 0.5) continue;
    let cx = (x0 - left) / layer.width;
    const cw = (x1 - x0) / layer.width;
    const cy = (y0 - top) / layer.height,
      ch = (y1 - y0) / layer.height;
    if (layer.flipX) cx = 1 - cx - cw;
    const slice: ImageLayer = {
      ...layer,
      id: newId("slice"),
      name: `${layer.name} · ${panel.name}`,
      x: (x0 + x1) / 2,
      y: (y0 + y1) / 2,
      width: x1 - x0,
      height: y1 - y0,
      fit: "stretch",
      sheetAnchored: false,
      crop: {
        x: crop.x + cx * crop.w,
        y: crop.y + (layer.flipY ? 1 - cy - ch : cy) * crop.h,
        w: cw * crop.w,
        h: ch * crop.h,
      },
      anchor: null,
    };
    const r = pr;
    slice.anchor = {
      panelId: panel.id,
      u: (slice.x - r.x) / r.width,
      v: (slice.y - r.y) / r.height,
      sw: slice.width / r.width,
      sh: slice.height / r.height,
    };
    out.push(slice);
  }
  return out;
}

/** Centres and scales a layer to exactly cover the dieline bounds (for full-sheet artwork). */
export function fitToSheet<T extends Layer>(layer: T, build: StructureBuild): T {
  const r = sheetRect(build);
  const bleed = build.artboard.bleed;
  const next = {
    ...layer,
    x: r.x + r.width / 2,
    y: r.y + r.height / 2,
    width: r.width + bleed * 2,
    height: r.height + bleed * 2,
    rotation: 0,
    sheetAnchored: true,
    fit: "stretch" as const,
  };
  return { ...next, anchor: computeAnchor(next, build) };
}

/** Centres and fits a layer inside a panel (keeping aspect) with a safe margin. */
export function fitToPanel<T extends Layer>(
  layer: T,
  build: StructureBuild,
  panelId: string,
  mode: "contain" | "cover" = "contain",
): T {
  const r = panelRect(build, panelId);
  if (!r) return layer;
  const margin = mode === "cover" ? -build.artboard.bleed : build.artboard.safe;
  const w = r.width - margin * 2;
  const h = r.height - margin * 2;
  const s =
    mode === "cover"
      ? Math.max(w / layer.width, h / layer.height)
      : Math.min(w / layer.width, h / layer.height);
  const next = {
    ...layer,
    x: r.x + r.width / 2,
    y: r.y + r.height / 2,
    width: layer.width * s,
    height: layer.height * s,
    rotation: 0,
    sheetAnchored: false,
  };
  return { ...next, anchor: computeAnchor(next, build) };
}

export function updateLayer(surface: SurfaceDoc, id: string, patch: Partial<Layer>): SurfaceDoc {
  return {
    ...surface,
    layers: surface.layers.map((l) => (l.id === id ? ({ ...l, ...patch } as Layer) : l)),
  };
}
