import {
  createDocument,
  splitImageIntoPanels,
  computeAnchor,
  newId,
  type ImageLayer,
  type ProjectDocument,
} from "@openpack3d/document";
import {
  buildStructure,
  rectangularity,
  rotateMask,
  scaleDetection,
  structures,
  variantBounds,
  type DetectionResult,
  type Mask,
  type StructureBuild,
} from "@openpack3d/geometry";
import { importFile, type ImportResult } from "../import/importFile";
import { silhouetteFromImage } from "./silhouette";

/** Silhouette IoU needed to accept a box style automatically. */
export const MATCH_THRESHOLD = 0.92;

let worker: Worker | null = null;
let seq = 0;
function call<T>(msg: Record<string, unknown>): Promise<T> {
  worker ??= new Worker(new URL("./detect.worker.ts", import.meta.url), { type: "module" });
  const id = ++seq;
  const w = worker;
  return new Promise((resolve, reject) => {
    const onMessage = (e: MessageEvent<{ id: number; result?: T; error?: string }>) => {
      if (e.data.id !== id) return;
      w.removeEventListener("message", onMessage);
      if (e.data.error) reject(new Error(e.data.error));
      else resolve(e.data.result as T);
    };
    w.addEventListener("message", onMessage);
    w.postMessage({ id, ...msg });
  });
}

export type DetectOutcome =
  | {
      status: "matched";
      structureId: string;
      name: string;
      score: number;
      params: Record<string, number>;
      estimatedSize: boolean;
      doc: ProjectDocument;
      build: StructureBuild;
      import: ImportResult;
    }
  | { status: "not-a-dieline"; import: ImportResult }
  | { status: "unknown"; closest: { name: string; score: number } | null; import: ImportResult };

/** The box styles the detector can recognise (shown in the "not available" message). */
export const detectableStyles = () =>
  structures
    .filter((s) => s.detectable !== false && buildStructure(s.id).kind === "folding")
    .map((s) => s.name);

/**
 * Recognises the box style from a flat dieline artwork, fits its proportions, and returns a
 * ready document with the artwork registered and split per panel.
 */
type Box = { x: number; y: number; w: number; h: number };

interface Attempt {
  turns: number;
  mask: Mask;
  top: DetectionResult | undefined;
  fitted: { params: Record<string, number>; score: number } | null;
  score: number;
}

/** Rotates a normalised crop box by quarter turns clockwise, matching `rotateMask`. */
function rotateBox(b: Box, turns: number): Box {
  if (turns === 1) return { x: 1 - b.y - b.h, y: b.x, w: b.h, h: b.w };
  if (turns === 3) return { x: b.y, y: 1 - b.x - b.w, w: b.h, h: b.w };
  return b;
}

/**
 * Turns the imported artwork into a raster rotated by quarter turns clockwise, so a sideways
 * dieline can be registered like any other image.
 */
async function rotateImport(res: ImportResult, src: string, turns: number, content: Box) {
  const img = await new Promise<HTMLImageElement>((resolve, reject) => {
    const i = new Image();
    i.onload = () => resolve(i);
    i.onerror = () => reject(new Error("Could not render the artwork"));
    i.src = src;
  });
  const w0 = img.naturalWidth || 1024;
  const h0 = img.naturalHeight || 1024;
  const scale =
    res.kind === "svg"
      ? Math.min(8, 4096 / Math.max(w0, h0))
      : Math.min(1, 8192 / Math.max(w0, h0));
  const w = Math.round(w0 * scale),
    h = Math.round(h0 * scale);
  const cv = document.createElement("canvas");
  cv.width = h;
  cv.height = w;
  const ctx = cv.getContext("2d")!;
  ctx.translate(h / 2, w / 2);
  ctx.rotate((turns === 1 ? 1 : -1) * (Math.PI / 2));
  ctx.drawImage(img, -w / 2, -h / 2, w, h);
  const rotated: ImportResult = {
    kind: "image",
    name: res.name,
    src: cv.toDataURL("image/png"),
    naturalWidth: cv.width,
    naturalHeight: cv.height,
    widthMm: res.heightMm,
    heightMm: res.widthMm,
    format: res.format,
    content: rotateBox(content, turns),
  };
  return rotated;
}

/**
 * Recognises the box style from a flat dieline artwork, fits its proportions, and returns a
 * ready document with the artwork registered and split per panel. Dielines laid out sideways
 * on the sheet are found too (the artwork is turned upright for registration).
 */
export async function detectFromFile(file: File): Promise<DetectOutcome> {
  let res = await importFile(file);
  const src =
    res.kind === "image"
      ? res.src
      : `data:image/svg+xml;charset=utf-8,${encodeURIComponent(res.svg)}`;
  const sil = await silhouetteFromImage(src, res.kind === "image" ? res.content : undefined);
  const full = { x: 0, y: 0, w: 1, h: 1 };
  let content: Box = sil.content;
  // Plain rectangles (photos, labels, logos on a background) are not dielines.
  const rect = rectangularity(sil.mask);
  if (rect > 0.998) return { status: "not-a-dieline", import: res };

  const attempt = async (turns: number): Promise<Attempt> => {
    const mask = rotateMask(sil.mask, turns);
    const results = await call<DetectionResult[]>({ type: "detect", mask });
    const top = results[0];
    const box = rotateBox(content, turns);
    const widthMm = turns % 2 ? res.heightMm : res.widthMm;
    const contentWidthMm = widthMm ? widthMm * box.w : undefined;
    // Files with a physical size get a final fit at real scale (fixed-mm details such as slots and
    // tuck caps), and that score is what we judge.
    const fitted =
      top && contentWidthMm
        ? await call<{ params: Record<string, number>; score: number }>({
            type: "absolute",
            det: top,
            mask,
            widthMm: contentWidthMm,
          })
        : null;
    return { turns, mask, top, fitted, score: Math.max(top?.score ?? 0, fitted?.score ?? 0) };
  };

  let pick = await attempt(0);
  // Not recognised upright: the tube may run down the page. Try the sheet turned both ways.
  if (pick.score < MATCH_THRESHOLD) {
    for (const turns of [1, 3]) {
      const a = await attempt(turns);
      if (a.score > pick.score + 0.01) pick = a;
    }
  }
  const { top, fitted } = pick;
  const best = top ? { ...top, score: pick.score } : top;
  // A nearly rectangular image is only a dieline if a box explains its outline better than a
  // plain rectangle does (e.g. the thin slots of a shipping box).
  if (rect > 0.97 && (!best || best.score < rect + 0.0015))
    return { status: "not-a-dieline", import: res };
  if (!best || best.score < MATCH_THRESHOLD) {
    return {
      status: "unknown",
      closest: best ? { name: best.name, score: best.score } : null,
      import: res,
    };
  }
  if (pick.turns) {
    res = await rotateImport(res, src, pick.turns, content);
    content = res.kind === "image" && res.content ? res.content : full;
  }
  const estimated = !fitted;
  const params = fitted ? fitted.params : scaleDetection(best).params;
  const build = buildStructure(best.structureId, params);
  const frame = variantBounds(build, best.variant);
  const base = createDocument(best.structureId, file.name.replace(/\.\w+$/, ""));
  const doc: ProjectDocument = {
    ...base,
    structure: { id: best.structureId, params: build.params },
  };

  let layer: ImageLayer;
  if (res.kind === "image") {
    layer = {
      id: newId("img"),
      type: "image",
      name: res.name.replace(/\.\w+$/, ""),
      visible: true,
      locked: false,
      x: frame.x + frame.width / 2,
      y: frame.y + frame.height / 2,
      width: frame.width,
      height: frame.height,
      rotation: 0,
      opacity: 1,
      flipX: false,
      flipY: false,
      anchor: null,
      sheetAnchored: true,
      fit: "stretch",
      finish: "none",
      src: res.src,
      naturalWidth: res.naturalWidth,
      naturalHeight: res.naturalHeight,
      crop: content.w < 0.999 || content.h < 0.999 ? content : null,
      sourceName: res.name,
    };
  } else {
    // Rasterise SVG dielines once so they can be split per panel.
    const img = await new Promise<HTMLImageElement>((resolve, reject) => {
      const i = new Image();
      i.onload = () => resolve(i);
      i.onerror = () => reject(new Error("Could not render the SVG"));
      i.src = src;
    });
    const scale = Math.min(8, 4096 / Math.max(img.naturalWidth || 1024, img.naturalHeight || 1024));
    const cv = document.createElement("canvas");
    cv.width = Math.round((img.naturalWidth || 1024) * scale);
    cv.height = Math.round((img.naturalHeight || 1024) * scale);
    cv.getContext("2d")!.drawImage(img, 0, 0, cv.width, cv.height);
    layer = {
      id: newId("img"),
      type: "image",
      name: res.name.replace(/\.\w+$/, ""),
      visible: true,
      locked: false,
      x: frame.x + frame.width / 2,
      y: frame.y + frame.height / 2,
      width: frame.width,
      height: frame.height,
      rotation: 0,
      opacity: 1,
      flipX: false,
      flipY: false,
      anchor: null,
      sheetAnchored: true,
      fit: "stretch",
      finish: "none",
      src: cv.toDataURL("image/png"),
      naturalWidth: cv.width,
      naturalHeight: cv.height,
      crop: content.w < 0.999 || content.h < 0.999 ? content : null,
      sourceName: res.name,
    };
  }
  layer = { ...layer, anchor: computeAnchor(layer, build) };
  const slices = splitImageIntoPanels(layer, build);
  doc.outside = { background: null, layers: slices.length ? slices : [layer] };
  return {
    status: "matched",
    structureId: best.structureId,
    name: best.name,
    score: best.score,
    params: build.params,
    estimatedSize: estimated,
    doc,
    build,
    import: res,
  };
}
