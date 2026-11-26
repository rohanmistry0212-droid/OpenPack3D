import {
  computeAnchor,
  fitToPanel,
  fitToSheet,
  newId,
  panelPrintRect,
  type CodeLayer,
  type ImageLayer,
  type Layer,
  type ShapeLayer,
  type TextLayer,
  type VectorLayer,
} from "@openpack3d/document";
import { polygonBounds, printableBounds, type StructureBuild } from "@openpack3d/geometry";
import type { ImportResult } from "../import/importFile";

const base = {
  visible: true,
  locked: false,
  rotation: 0,
  opacity: 1,
  flipX: false,
  flipY: false,
  anchor: null,
  sheetAnchored: false,
  fit: "scale" as const,
  finish: "none" as const,
};

/** The panel new content goes on by default: the front, else the largest printable panel. */
export function primaryPanel(build: StructureBuild): string {
  const printable = build.panels.filter((p) => p.printable !== false);
  const front = printable.find((p) => p.id === "front" || p.id === "base");
  if (front) return front.id;
  const largest = [...printable].sort((a, b) => {
    const ra = polygonBounds(a.polygon),
      rb = polygonBounds(b.polygon);
    return rb.width * rb.height - ra.width * ra.height;
  })[0];
  return largest?.id ?? build.panels[0]!.id;
}

type Frame = { x: number; y: number; width: number; height: number };

/**
 * If an import's physical size matches the artboard, the dieline (+bleed) or the bare dieline,
 * returns the exact frame it belongs in, so print-ready artwork registers 1:1 with the cut lines.
 */
export function dielineFrame(res: ImportResult, build: StructureBuild): Frame | null {
  const b = build.dieline.bounds;
  const bleed = build.artboard.bleed;
  const frames: Frame[] = [
    { x: 0, y: 0, width: build.artboard.width, height: build.artboard.height },
    { x: b.x - bleed, y: b.y - bleed, width: b.width + bleed * 2, height: b.height + bleed * 2 },
    { x: b.x, y: b.y, width: b.width, height: b.height },
    // Artwork that leaves out the glue flap (very common): printable panels only.
    printableBounds(build),
  ];
  if (res.widthMm && res.heightMm) {
    const tol = 1.5; // mm
    const hit = frames.find(
      (f) => Math.abs(res.widthMm! - f.width) < tol && Math.abs(res.heightMm! - f.height) < tol,
    );
    if (hit) return hit;
  }
  // No physical size (plain images): match by aspect ratio against dieline+bleed, then bare dieline.
  if (build.kind === "folding" && !res.widthMm) {
    const c = res.kind === "image" && res.content ? res.content : { w: 1, h: 1 };
    const aspect = (res.naturalWidth * c.w) / (res.naturalHeight * c.h);
    const hit = frames
      .slice(1)
      .concat(frames[0]!)
      .find((f) => Math.abs(aspect - f.width / f.height) / (f.width / f.height) < 0.01);
    if (hit) return hit;
  }
  return null;
}

/** True when an import's physical size or aspect ratio matches the whole dieline. */
export function looksLikeDieline(res: ImportResult, build: StructureBuild): boolean {
  return dielineFrame(res, build) !== null;
}

export function layerFromImport(
  res: ImportResult,
  build: StructureBuild,
  placement: "auto" | "sheet" | "panel" = "auto",
): Layer {
  const aspect = res.naturalWidth / res.naturalHeight;
  const w = res.widthMm ?? 80;
  const h = res.widthMm ? (res.heightMm ?? w / aspect) : w / aspect;
  const name = res.name.replace(/\.\w+$/, "");
  let layer: ImageLayer | VectorLayer =
    res.kind === "image"
      ? {
          ...base,
          id: newId("img"),
          type: "image",
          name,
          x: 0,
          y: 0,
          width: w,
          height: h,
          src: res.src,
          naturalWidth: res.naturalWidth,
          naturalHeight: res.naturalHeight,
          crop: null,
          sourceName: res.name,
        }
      : {
          ...base,
          id: newId("svg"),
          type: "svg",
          name,
          x: 0,
          y: 0,
          width: w,
          height: h,
          svg: res.svg,
          sourceName: res.name,
        };
  const frame = placement === "panel" ? null : dielineFrame(res, build);
  if (frame) {
    // Trimmed raster: crop the white margins so the content edges sit exactly on the frame.
    const trim = res.kind === "image" && res.content && !res.widthMm ? res.content : null;
    const placed = {
      ...layer,
      ...(trim && layer.type === "image" ? { crop: trim } : {}),
      x: frame.x + frame.width / 2,
      y: frame.y + frame.height / 2,
      width: frame.width,
      height: frame.height,
      sheetAnchored: true,
      fit: "stretch" as const,
    };
    return { ...placed, anchor: computeAnchor(placed, build) };
  }
  if (placement === "sheet") return fitToSheet(layer, build);
  layer = fitToPanel(layer, build, primaryPanel(build));
  return layer;
}

export function centerOf(build: StructureBuild, panelId = primaryPanel(build)) {
  const p = build.panels.find((x) => x.id === panelId)!;
  const r = polygonBounds(p.polygon);
  return { x: r.x + r.width / 2, y: r.y + r.height / 2, w: r.width, h: r.height };
}

export function newText(
  build: StructureBuild,
  text = "Your brand",
  preset: "heading" | "body" = "heading",
): TextLayer {
  const c = centerOf(build);
  const fontSize =
    preset === "heading"
      ? Math.max(4, Math.min(c.w, c.h) * 0.12)
      : Math.max(2.5, Math.min(c.w, c.h) * 0.045);
  return {
    ...base,
    id: newId("txt"),
    type: "text",
    name: text.slice(0, 24),
    x: c.x,
    y: c.y,
    width: c.w * 0.8,
    height: fontSize * 1.3,
    text,
    fontFamily: preset === "heading" ? "Montserrat" : "Inter",
    fontSize,
    fontWeight: preset === "heading" ? 700 : 400,
    fontStyle: "normal",
    fill: "#111827",
    align: "center",
    lineHeight: 1.2,
    letterSpacing: 0,
  };
}

export function newShape(build: StructureBuild, shape: ShapeLayer["shape"]): ShapeLayer {
  const c = centerOf(build);
  const s = Math.min(c.w, c.h) * 0.4;
  return {
    ...base,
    id: newId("shp"),
    type: "shape",
    name: shape[0]!.toUpperCase() + shape.slice(1),
    shape,
    x: c.x,
    y: c.y,
    width: s,
    height: shape === "line" ? 1 : s,
    fill: "#7c3aed",
    stroke: null,
    strokeWidth: 0,
    cornerRadius: 0,
  };
}

export function newCode(
  build: StructureBuild,
  format: CodeLayer["format"],
  value: string,
): CodeLayer {
  const c = centerOf(build);
  const w = format === "qr" ? Math.min(25, c.w * 0.3) : Math.min(37.3, c.w * 0.5);
  const h = format === "qr" ? w : w * 0.7;
  return {
    ...base,
    id: newId("code"),
    type: "code",
    name: format === "qr" ? "QR code" : `Barcode ${format.toUpperCase()}`,
    x: c.x,
    y: c.y + c.h * 0.3,
    width: w,
    height: h,
    format,
    value,
    fill: "#000000",
    background: "#ffffff",
    fit: "fixed",
  };
}

/** A full-panel background rectangle that extends into bleed on every side. */
export function panelBackground(build: StructureBuild, panelId: string, fill: string): ShapeLayer {
  const p = build.panels.find((x) => x.id === panelId)!;
  const r = panelPrintRect(build, panelId)!;
  return {
    ...base,
    id: newId("bg"),
    type: "shape",
    shape: "rect",
    name: `${p.name} colour`,
    x: r.x + r.width / 2,
    y: r.y + r.height / 2,
    width: r.width,
    height: r.height,
    fill,
    stroke: null,
    strokeWidth: 0,
    cornerRadius: 0,
    fit: "stretch",
  };
}
