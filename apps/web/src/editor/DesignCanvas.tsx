import { getSubstrate, type Layer } from "@openpack3d/document";
import { polygonBounds, type StructureBuild } from "@openpack3d/geometry";
import {
  ActiveSelection,
  Canvas,
  InteractiveFabricObject,
  Point,
  Rect,
  Textbox,
  util,
  type FabricObject,
  type TPointerEventInfo,
} from "fabric";
import { Maximize, Minus, Plus } from "lucide-react";
import { useCallback, useEffect, useRef, useState } from "react";
import { toast } from "sonner";
import { IconButton } from "../components/ui";
import { importFile } from "../import/importFile";
import { autoDetectAndApply } from "../detect/flow";
import { layerFromImport } from "../lib/layers";
import { useEditor } from "../lib/store";
import { layerIdOf, layerToFabric } from "../render/fabricAdapter";

const PAD = 40;
const SNAP_PX = 6;

/** Cheap change signature: excludes large payloads (image data, SVG markup). */
function signature(l: Layer): string {
  const { ...rest } = l as Record<string, unknown>;
  for (const k of ["src", "svg"]) {
    const v = rest[k];
    if (typeof v === "string") rest[k] = `${v.length}:${v.slice(0, 48)}:${v.slice(-48)}`;
  }
  return JSON.stringify(rest);
}

interface Guides {
  x: number[];
  y: number[];
}

function snapLines(build: StructureBuild): Guides {
  const xs = new Set<number>();
  const ys = new Set<number>();
  for (const s of [...build.dieline.cuts, ...build.dieline.creases]) {
    if (Math.abs(s.a.x - s.b.x) < 1e-6) xs.add(round(s.a.x));
    if (Math.abs(s.a.y - s.b.y) < 1e-6) ys.add(round(s.a.y));
  }
  for (const p of build.panels) {
    const r = polygonBounds(p.polygon);
    xs.add(round(r.x + r.width / 2));
    ys.add(round(r.y + r.height / 2));
  }
  return { x: [...xs], y: [...ys] };
}
const round = (n: number) => Math.round(n * 1000) / 1000;

export function DesignCanvas() {
  const hostRef = useRef<HTMLDivElement>(null);
  const elRef = useRef<HTMLCanvasElement>(null);
  const canvasRef = useRef<Canvas | null>(null);
  const objects = useRef(new Map<string, FabricObject>());
  const applied = useRef(new Map<string, string>());
  const paper = useRef<Rect | null>(null);
  const suppress = useRef(false);
  const syncingSelection = useRef(false);
  const queue = useRef<Promise<void>>(Promise.resolve());
  const activeGuides = useRef<Guides>({ x: [], y: [] });
  const [zoom, setZoom] = useState(1);
  const [dragOver, setDragOver] = useState(false);

  const side = useEditor((s) => s.side);
  const build = useEditor((s) => (s.side === "inside" ? s.insideBuild : s.build));

  const buildRef = useRef(build);
  buildRef.current = build;

  const fit = useCallback(() => {
    const c = canvasRef.current;
    const host = hostRef.current;
    if (!c || !host) return;
    const { width, height } = buildRef.current.artboard;
    const w = host.clientWidth;
    const h = host.clientHeight;
    const z = Math.max(0.05, Math.min((w - PAD * 2) / width, (h - PAD * 2) / height));
    c.setViewportTransform([z, 0, 0, z, (w - width * z) / 2, (h - height * z) / 2]);
    setZoom(z);
  }, []);

  const zoomBy = (factor: number, at?: Point) => {
    const c = canvasRef.current;
    if (!c) return;
    const z = Math.min(80, Math.max(0.05, c.getZoom() * factor));
    c.zoomToPoint(at ?? new Point(c.getWidth() / 2, c.getHeight() / 2), z);
    setZoom(z);
  };

  // ---- reconcile store → canvas ----
  const reconcile = useCallback(() => {
    queue.current = queue.current.then(async () => {
      const c = canvasRef.current;
      if (!c) return;
      const state = useEditor.getState();
      const layers = state.doc[state.side].layers;
      const ids = new Set(layers.map((l) => l.id));
      for (const [id, obj] of objects.current) {
        if (!ids.has(id)) {
          c.remove(obj);
          objects.current.delete(id);
          applied.current.delete(id);
        }
      }
      for (const layer of layers) {
        const sig = signature(layer);
        if (applied.current.get(layer.id) === sig && objects.current.has(layer.id)) continue;
        const next = await layerToFabric(layer).catch((err) => {
          console.error(err);
          return null;
        });
        if (!next) continue;
        // The doc may have moved on while we were loading – only apply if still current.
        const latest = useEditor
          .getState()
          .doc[useEditor.getState().side].layers.find((l) => l.id === layer.id);
        if (!latest || signature(latest) !== sig) continue;
        const prev = objects.current.get(layer.id);
        const wasActive = prev && c.getActiveObjects().includes(prev);
        if (prev) c.remove(prev);
        c.add(next);
        objects.current.set(layer.id, next);
        applied.current.set(layer.id, sig);
        if (wasActive && c.getActiveObjects().length <= 1) {
          syncingSelection.current = true;
          c.setActiveObject(next);
          syncingSelection.current = false;
        }
      }
      // z-order: paper, then layers in document order.
      if (paper.current) c.moveObjectTo(paper.current, 0);
      layers.forEach((l, i) => {
        const o = objects.current.get(l.id);
        if (o) c.moveObjectTo(o, i + 1);
      });
      c.requestRenderAll();
    });
  }, []);

  // ---- canvas → store ----
  const commitObjects = useCallback(
    (objs: FabricObject[], mergeKey?: string, live = false) => {
      const state = useEditor.getState();
      const layers = state.doc[state.side].layers;
      suppress.current = true;
      try {
        for (const obj of objs) {
          const id = layerIdOf(obj);
          const layer = id && layers.find((l) => l.id === id);
          if (!layer) continue;
          if (live && layer.type === "text") continue;
          const m = obj.calcTransformMatrix();
          const d = util.qrDecompose(m);
          const patch: Partial<Layer> = {
            x: d.translateX,
            y: d.translateY,
            rotation: ((d.angle % 360) + 360) % 360,
            flipX: !!obj.flipX,
            flipY: !!obj.flipY,
          };
          const sx = Math.abs(d.scaleX);
          const sy = Math.abs(d.scaleY);
          if (layer.type === "text" && obj instanceof Textbox) {
            Object.assign(patch, {
              width: obj.width * sx,
              height: Math.max(0.5, obj.height * sy),
              fontSize: layer.fontSize * sy,
              text: obj.text ?? layer.text,
            });
          } else {
            Object.assign(patch, {
              width: Math.max(0.1, (obj.width || 1) * sx),
              height: Math.max(0.1, (obj.height || 1) * sy),
            });
          }
          state.updateLayer(layer.id, patch, { mergeKey });
        }
      } finally {
        suppress.current = false;
      }
      reconcile();
    },
    [reconcile],
  );

  // ---- setup ----
  useEffect(() => {
    const host = hostRef.current!;
    const objectMap = objects.current;
    const appliedMap = applied.current;
    const c = new Canvas(elRef.current!, {
      width: host.clientWidth,
      height: host.clientHeight,
      preserveObjectStacking: true,
      selectionColor: "rgba(124,58,237,0.08)",
      selectionBorderColor: "#7c3aed",
      backgroundColor: "#e9ebef",
      fireRightClick: false,
      stopContextMenu: true,
    });
    canvasRef.current = c;

    paper.current = new Rect({
      left: 0,
      top: 0,
      originX: "left",
      originY: "top",
      width: 1,
      height: 1,
      selectable: false,
      evented: false,
      excludeFromExport: true,
      objectCaching: false,
      shadow: undefined,
    });
    c.add(paper.current);

    // Dieline overlay, drawn after objects so it is always visible but never intercepts clicks.
    c.on("after:render", ({ ctx }) => {
      const b = buildRef.current;
      const v = c.viewportTransform;
      ctx.save();
      ctx.transform(v[0], v[1], v[2], v[3], v[4], v[5]);
      const z = v[0];
      const line = (segs: typeof b.dieline.cuts, color: string, dash: number[], width = 1.2) => {
        ctx.beginPath();
        for (const s of segs) {
          ctx.moveTo(s.a.x, s.a.y);
          ctx.lineTo(s.b.x, s.b.y);
        }
        ctx.strokeStyle = color;
        ctx.lineWidth = width / z;
        ctx.setLineDash(dash.map((d) => d / z));
        ctx.stroke();
      };
      // bleed and safe guides
      const db = b.dieline.bounds;
      ctx.setLineDash([3 / z, 3 / z]);
      ctx.lineWidth = 1 / z;
      ctx.strokeStyle = "rgba(239,68,68,0.45)";
      ctx.strokeRect(
        db.x - b.artboard.bleed,
        db.y - b.artboard.bleed,
        db.width + b.artboard.bleed * 2,
        db.height + b.artboard.bleed * 2,
      );
      line(b.dieline.cuts, "#e6007e", []);
      line(b.dieline.creases, "#00a0e9", [6, 4]);
      // panel labels
      ctx.setLineDash([]);
      ctx.fillStyle = "rgba(15,23,42,0.35)";
      ctx.font = `${11 / z}px Inter, sans-serif`;
      ctx.textAlign = "center";
      for (const p of b.panels) {
        const r = polygonBounds(p.polygon);
        if (r.width * z < 60 || r.height * z < 24) continue;
        ctx.fillText(p.name, r.x + r.width / 2, r.y + 14 / z);
      }
      // snap guides
      const g = activeGuides.current;
      ctx.strokeStyle = "#f43f5e";
      ctx.lineWidth = 1 / z;
      for (const x of g.x) {
        ctx.beginPath();
        ctx.moveTo(x, -1e4);
        ctx.lineTo(x, 1e4);
        ctx.stroke();
      }
      for (const y of g.y) {
        ctx.beginPath();
        ctx.moveTo(-1e4, y);
        ctx.lineTo(1e4, y);
        ctx.stroke();
      }
      ctx.restore();
    });

    let lastLive = 0;
    c.on("object:moving", (e) => {
      const obj = e.target;
      const z = c.getZoom();
      const lines = snapLines(buildRef.current);
      const br = obj.getBoundingRect();
      // getBoundingRect is in canvas (scene) coords in fabric v6+.
      const cx = br.left + br.width / 2;
      const cy = br.top + br.height / 2;
      const tol = SNAP_PX / z;
      const gx: number[] = [];
      const gy: number[] = [];
      let dx = 0;
      let dy = 0;
      const tryX = (val: number) => {
        for (const x of lines.x)
          if (Math.abs(val - x) < tol && !gx.length) {
            dx = x - val;
            gx.push(x);
          }
      };
      const tryY = (val: number) => {
        for (const y of lines.y)
          if (Math.abs(val - y) < tol && !gy.length) {
            dy = y - val;
            gy.push(y);
          }
      };
      tryX(cx);
      tryX(br.left);
      tryX(br.left + br.width);
      tryY(cy);
      tryY(br.top);
      tryY(br.top + br.height);
      if (dx || dy) obj.set({ left: (obj.left ?? 0) + dx, top: (obj.top ?? 0) + dy });
      activeGuides.current = { x: gx, y: gy };
      const now = performance.now();
      if (now - lastLive > 160) {
        lastLive = now;
        commitObjects(
          obj instanceof ActiveSelection ? obj.getObjects() : [obj],
          `drag:${layerIdOf(obj) ?? "sel"}`,
          true,
        );
      }
    });
    c.on("object:modified", (e) => {
      activeGuides.current = { x: [], y: [] };
      const obj = e.target;
      commitObjects(
        obj instanceof ActiveSelection ? obj.getObjects() : [obj],
        `drag:${layerIdOf(obj) ?? "sel"}`,
      );
    });
    c.on("mouse:up", () => {
      if (activeGuides.current.x.length || activeGuides.current.y.length) {
        activeGuides.current = { x: [], y: [] };
        c.requestRenderAll();
      }
    });
    c.on("text:editing:exited", (e) => {
      const t = (e as { target: FabricObject }).target;
      commitObjects([t]);
    });
    const onSelect = () => {
      if (syncingSelection.current) return;
      const ids = c
        .getActiveObjects()
        .map(layerIdOf)
        .filter((x): x is string => !!x);
      useEditor.getState().select(ids);
    };
    c.on("selection:created", onSelect);
    c.on("selection:updated", onSelect);
    c.on("selection:cleared", onSelect);

    // Zoom with wheel / trackpad pinch; pan with Space+drag, middle mouse or two-finger scroll.
    c.on("mouse:wheel", (opt: TPointerEventInfo<WheelEvent>) => {
      const e = opt.e;
      e.preventDefault();
      e.stopPropagation();
      if (e.ctrlKey || e.metaKey) {
        zoomBy(Math.pow(0.996, e.deltaY), c.getViewportPoint(e));
      } else {
        const v = c.viewportTransform;
        c.setViewportTransform([v[0], v[1], v[2], v[3], v[4] - e.deltaX, v[5] - e.deltaY]);
      }
    });
    let panning = false;
    let space = false;
    let last = { x: 0, y: 0 };
    const keyDown = (e: KeyboardEvent) => {
      if (
        e.code === "Space" &&
        !(document.activeElement instanceof HTMLInputElement) &&
        !(document.activeElement instanceof HTMLTextAreaElement)
      ) {
        space = true;
        c.defaultCursor = "grab";
      }
    };
    const keyUp = (e: KeyboardEvent) => {
      if (e.code === "Space") {
        space = false;
        c.defaultCursor = "default";
      }
    };
    window.addEventListener("keydown", keyDown);
    window.addEventListener("keyup", keyUp);
    c.on("mouse:down", (opt) => {
      const e = opt.e as MouseEvent;
      if (space || e.button === 1) {
        panning = true;
        c.selection = false;
        last = { x: e.clientX, y: e.clientY };
      }
    });
    c.on("mouse:move", (opt) => {
      if (!panning) return;
      const e = opt.e as MouseEvent;
      const v = c.viewportTransform;
      c.setViewportTransform([
        v[0],
        v[1],
        v[2],
        v[3],
        v[4] + e.clientX - last.x,
        v[5] + e.clientY - last.y,
      ]);
      last = { x: e.clientX, y: e.clientY };
    });
    c.on("mouse:up", () => {
      panning = false;
      c.selection = true;
    });

    // Touch: two fingers pinch to zoom and drag to pan (one finger still selects and moves).
    let pinch: { dist: number; mid: { x: number; y: number } } | null = null;
    const touchInfo = (e: TouchEvent) => {
      const r = host.getBoundingClientRect();
      const [a, b] = [e.touches[0]!, e.touches[1]!];
      return {
        dist: Math.hypot(a.clientX - b.clientX, a.clientY - b.clientY),
        mid: { x: (a.clientX + b.clientX) / 2 - r.left, y: (a.clientY + b.clientY) / 2 - r.top },
      };
    };
    const touchStart = (e: TouchEvent) => {
      if (e.touches.length !== 2) return;
      e.preventDefault();
      e.stopPropagation();
      pinch = touchInfo(e);
      c.selection = false;
    };
    const touchMove = (e: TouchEvent) => {
      if (!pinch || e.touches.length !== 2) return;
      e.preventDefault();
      e.stopPropagation();
      const next = touchInfo(e);
      const v = c.viewportTransform;
      c.setViewportTransform([
        v[0],
        v[1],
        v[2],
        v[3],
        v[4] + next.mid.x - pinch.mid.x,
        v[5] + next.mid.y - pinch.mid.y,
      ]);
      if (pinch.dist > 0) zoomBy(next.dist / pinch.dist, new Point(next.mid.x, next.mid.y));
      pinch = next;
    };
    const touchEnd = (e: TouchEvent) => {
      if (!pinch || e.touches.length >= 2) return;
      pinch = null;
      c.selection = true;
    };
    host.addEventListener("touchstart", touchStart, { capture: true, passive: false });
    host.addEventListener("touchmove", touchMove, { capture: true, passive: false });
    host.addEventListener("touchend", touchEnd, { capture: true });
    host.addEventListener("touchcancel", touchEnd, { capture: true });

    const ro = new ResizeObserver(() => {
      c.setDimensions({ width: host.clientWidth, height: host.clientHeight });
      fit();
    });
    ro.observe(host);

    const unsub = useEditor.subscribe((s, prev) => {
      if (s.doc !== prev.doc || s.side !== prev.side) {
        if (s.side !== prev.side) {
          for (const o of objects.current.values()) c.remove(o);
          objects.current.clear();
          applied.current.clear();
        }
        if (suppress.current) {
          for (const l of s.doc[s.side].layers)
            if (l.type !== "text") applied.current.set(l.id, signature(l));
          return;
        }
        reconcile();
      }
      if (s.selection !== prev.selection && !suppress.current) {
        const sel = s.selection
          .map((id) => objects.current.get(id))
          .filter((o): o is FabricObject => !!o);
        const current = c.getActiveObjects();
        if (sel.length === current.length && sel.every((o) => current.includes(o))) return;
        syncingSelection.current = true;
        c.discardActiveObject();
        if (sel.length === 1) c.setActiveObject(sel[0]!);
        else if (sel.length > 1) c.setActiveObject(new ActiveSelection(sel, { canvas: c }));
        syncingSelection.current = false;
        c.requestRenderAll();
      }
    });

    reconcile();
    return () => {
      unsub();
      ro.disconnect();
      host.removeEventListener("touchstart", touchStart, { capture: true });
      host.removeEventListener("touchmove", touchMove, { capture: true });
      host.removeEventListener("touchend", touchEnd, { capture: true });
      host.removeEventListener("touchcancel", touchEnd, { capture: true });
      window.removeEventListener("keydown", keyDown);
      window.removeEventListener("keyup", keyUp);
      void c.dispose();
      canvasRef.current = null;
      objectMap.clear();
      appliedMap.clear();
    };
  }, [commitObjects, fit, reconcile]);

  // Paper (substrate colour) follows the artboard size and material.
  const material = useEditor((s) => s.doc.material);
  const background = useEditor((s) => s.doc[s.side].background);
  useEffect(() => {
    const c = canvasRef.current;
    if (!c || !paper.current) return;
    const sub = getSubstrate(material.substrate);
    paper.current.set({
      width: build.artboard.width,
      height: build.artboard.height,
      fill:
        background ??
        material.baseColor ??
        (build.kind === "surface" && sub.transmission ? "#ffffff" : sub.color),
    });
    c.requestRenderAll();
  }, [build, material, background]);

  useEffect(() => {
    fit();
  }, [build.structureId, side, fit]);
  useEffect(() => {
    canvasRef.current?.requestRenderAll();
  }, [build]);

  const onDrop = async (e: React.DragEvent) => {
    e.preventDefault();
    setDragOver(false);
    const files = Array.from(e.dataTransfer.files);
    if (!files.length) return;
    const state = useEditor.getState();
    const b = state.side === "inside" ? state.insideBuild : state.build;
    const c = canvasRef.current;
    for (const f of files) {
      const cur = useEditor.getState().doc;
      if (
        cur.outside.layers.length === 0 &&
        cur.inside.layers.length === 0 &&
        !cur.outside.background
      ) {
        await autoDetectAndApply(f);
        continue;
      }
      const id = toast.loading(`Importing ${f.name}…`);
      try {
        const res = await importFile(f);
        let layer = layerFromImport(res, b);
        if (c && !layer.sheetAnchored) {
          const rect = c.getElement().getBoundingClientRect();
          const p = util.transformPoint(
            new Point(e.clientX - rect.left, e.clientY - rect.top),
            util.invertTransform(c.viewportTransform),
          );
          layer = { ...layer, x: p.x, y: p.y, anchor: null };
        }
        state.addLayers([layer]);
        toast.success(`Added ${f.name}`, { id });
      } catch (err) {
        toast.error((err as Error).message, { id });
      }
    }
  };

  return (
    <div
      ref={hostRef}
      className="relative h-full w-full overflow-hidden"
      onDragOver={(e) => {
        e.preventDefault();
        setDragOver(true);
      }}
      onDragLeave={() => setDragOver(false)}
      onDrop={onDrop}
      data-testid="design-canvas"
    >
      <canvas ref={elRef} />
      {dragOver && (
        <div className="pointer-events-none absolute inset-3 flex items-center justify-center rounded-2xl border-2 border-dashed border-brand-500 bg-brand-50/60 text-sm font-medium text-brand-700">
          Drop files to add them to the {side} artwork
        </div>
      )}
      <div className="absolute right-3 bottom-3 flex items-center gap-1 rounded-xl border border-slate-200 bg-white/95 p-1 shadow-sm">
        <IconButton label="Zoom out" onClick={() => zoomBy(1 / 1.25)}>
          <Minus size={15} />
        </IconButton>
        <span className="w-12 text-center text-xs tabular-nums text-slate-600">
          {Math.round((zoom / 3.78) * 100)}%
        </span>
        <IconButton label="Zoom in" onClick={() => zoomBy(1.25)}>
          <Plus size={15} />
        </IconButton>
        <IconButton label="Fit to screen" onClick={fit}>
          <Maximize size={15} />
        </IconButton>
      </div>
      <div className="pointer-events-none absolute bottom-3 left-3 flex gap-3 rounded-lg bg-white/90 px-2.5 py-1.5 text-[11px] text-slate-500 shadow-sm">
        <span className="flex items-center gap-1">
          <i className="inline-block h-0.5 w-4 bg-[#e6007e]" /> Cut
        </span>
        <span className="flex items-center gap-1">
          <i className="inline-block h-0.5 w-4 border-t-2 border-dashed border-[#00a0e9]" /> Fold
        </span>
        <span className="flex items-center gap-1">
          <i className="inline-block h-0.5 w-4 border-t border-dashed border-red-400" /> Bleed
        </span>
        {side === "inside" && (
          <span className="font-medium text-brand-700">Inside view (mirrored)</span>
        )}
      </div>
    </div>
  );
}

/** House style for selection handles. */
Object.assign((InteractiveFabricObject as unknown as { ownDefaults: object }).ownDefaults, {
  transparentCorners: false,
  cornerColor: "#ffffff",
  cornerStrokeColor: "#7c3aed",
  borderColor: "#7c3aed",
  cornerSize: 9,
  cornerStyle: "circle",
  padding: 0,
  borderScaleFactor: 1.5,
});
