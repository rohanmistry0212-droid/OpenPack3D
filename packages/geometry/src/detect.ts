/**
 * Box-style detection from artwork.
 *
 * The artwork's silhouette (the filled outline of everything printed) is compared with the
 * silhouette of every folding structure. For each structure the proportions (L/W, H/W, extra
 * size parameters) are fitted by maximising intersection-over-union, so the result is both the
 * box style and its proportions. Everything here is pure TypeScript so it runs (and is tested)
 * outside the browser.
 */
import { buildStructure, printableBounds, structures } from "./index";
import { polygonBounds } from "./math";
import type { PanelDef, Params, Rect, StructureBuild, StructureDef, Vec2 } from "./types";

/** Binary image: 1 = artwork, 0 = empty. Row-major. Should be cropped tight to the content. */
export interface Mask {
  width: number;
  height: number;
  data: Uint8Array;
}

/**
 * Which panels the artwork is expected to cover:
 * - "full": every panel, glue flap included.
 * - "printable": everything visible on the finished pack (glue flap left out).
 * - "faces": only the outer faces and lids. Many printers' files leave out the tuck and dust
 *   flaps as well, since nothing on them is seen once the box is closed.
 * - "blocks": every panel (glue flap included), each filled out to its bounding rectangle. Artwork that only
 *   paints background colour over the flap areas (no cut shapes) looks like this.
 */
export type DetectionVariant = "printable" | "full" | "faces" | "blocks";

const FACE_ROLES = new Set(["face", "lid", "base", "wall", "label"]);

/** Whether a panel is part of the silhouette for a detection variant. */
export function inVariant(p: PanelDef, variant: DetectionVariant): boolean {
  if (variant === "full" || variant === "blocks") return true;
  if (p.printable === false) return false;
  return variant !== "faces" || FACE_ROLES.has(p.role);
}

export interface DetectionResult {
  structureId: string;
  name: string;
  /** Fitted parameters with W at the structure default (proportions only). */
  params: Params;
  /** Intersection over union of the silhouettes, 0..1. */
  score: number;
  /** "printable" = artwork leaves out hidden panels such as the glue flap. */
  variant: DetectionVariant;
}

export interface DetectOptions {
  /** Width in pixels of the analysis raster (the art mask is resampled to this). */
  resolution?: number;
  /** Restrict to these structure ids. */
  only?: string[];
}

/** Even-odd scanline fill of polygons into `mask` (pixel centres), after mapping p → p·s + o. */
export function fillPolygons(mask: Mask, polys: Vec2[][], s: number, ox: number, oy: number) {
  const { width, height, data } = mask;
  for (const poly of polys) {
    const pts = poly.map((p) => ({ x: p.x * s + ox, y: p.y * s + oy }));
    let minY = Infinity,
      maxY = -Infinity;
    for (const p of pts) {
      if (p.y < minY) minY = p.y;
      if (p.y > maxY) maxY = p.y;
    }
    const y0 = Math.max(0, Math.floor(minY));
    const y1 = Math.min(height - 1, Math.ceil(maxY));
    const xs: number[] = [];
    for (let y = y0; y <= y1; y++) {
      const cy = y + 0.5;
      xs.length = 0;
      for (let i = 0, j = pts.length - 1; i < pts.length; j = i++) {
        const a = pts[i]!,
          b = pts[j]!;
        if (a.y > cy !== b.y > cy) xs.push(a.x + ((cy - a.y) * (b.x - a.x)) / (b.y - a.y));
      }
      xs.sort((p, q) => p - q);
      for (let k = 0; k + 1 < xs.length; k += 2) {
        const xa = Math.max(0, Math.ceil(xs[k]! - 0.5));
        const xb = Math.min(width - 1, Math.floor(xs[k + 1]! - 0.5));
        for (let x = xa; x <= xb; x++) data[y * width + x] = 1;
      }
    }
  }
}

/**
 * Intersection over union of two masks of equal width, aligned top-left. Rows beyond the
 * shorter mask count as empty, so silhouettes that are too tall (or too short) are penalised.
 */
export function iou(a: Mask, b: Mask): number {
  if (a.width !== b.width) throw new Error("iou: masks must have the same width");
  const w = a.width;
  const h = Math.max(a.height, b.height);
  let inter = 0,
    union = 0;
  for (let y = 0; y < h; y++) {
    for (let x = 0; x < w; x++) {
      const p = y < a.height ? a.data[y * w + x]! : 0;
      const q = y < b.height ? b.data[y * w + x]! : 0;
      if (p | q) union++;
      if (p & q) inter++;
    }
  }
  return union === 0 ? 0 : inter / union;
}

/** Nearest-neighbour resample of a mask to a new width (aspect preserved). */
export function resampleMask(m: Mask, width: number): Mask {
  const height = Math.max(1, Math.round((m.height * width) / m.width));
  const data = new Uint8Array(width * height);
  for (let y = 0; y < height; y++) {
    const sy = Math.min(m.height - 1, Math.floor(((y + 0.5) * m.height) / height));
    for (let x = 0; x < width; x++) {
      const sx = Math.min(m.width - 1, Math.floor(((x + 0.5) * m.width) / width));
      data[y * width + x] = m.data[sy * m.width + sx]!;
    }
  }
  return { width, height, data };
}

/**
 * Rotates a mask by quarter turns clockwise (1 = 90° CW, 2 = 180°, 3 = 90° CCW). Used to find
 * dielines laid out sideways on the sheet (the tube running down the page instead of across).
 */
export function rotateMask(m: Mask, turns: number): Mask {
  const t = ((turns % 4) + 4) % 4;
  if (t === 0) return m;
  const odd = t % 2 === 1;
  const width = odd ? m.height : m.width;
  const height = odd ? m.width : m.height;
  const data = new Uint8Array(width * height);
  for (let y = 0; y < m.height; y++) {
    for (let x = 0; x < m.width; x++) {
      const v = m.data[y * m.width + x]!;
      if (!v) continue;
      let nx: number, ny: number;
      if (t === 1) {
        nx = m.height - 1 - y;
        ny = x;
      } else if (t === 2) {
        nx = m.width - 1 - x;
        ny = m.height - 1 - y;
      } else {
        nx = y;
        ny = m.width - 1 - x;
      }
      data[ny * width + nx] = 1;
    }
  }
  return { width, height, data };
}

/** Fraction of the bounding box covered by the mask (1 = a plain rectangle). */
export function rectangularity(m: Mask): number {
  let n = 0;
  for (const v of m.data) n += v;
  return n / m.data.length;
}

export function variantBounds(build: StructureBuild, variant: DetectionVariant): Rect {
  if (variant === "printable") return printableBounds(build);
  if (variant === "full" || variant === "blocks") return build.dieline.bounds;
  let x0 = Infinity,
    y0 = Infinity,
    x1 = -Infinity,
    y1 = -Infinity;
  for (const p of build.panels) {
    if (!inVariant(p, variant)) continue;
    const b = polygonBounds(p.polygon);
    x0 = Math.min(x0, b.x);
    y0 = Math.min(y0, b.y);
    x1 = Math.max(x1, b.x + b.width);
    y1 = Math.max(y1, b.y + b.height);
  }
  return Number.isFinite(x0)
    ? { x: x0, y: y0, width: x1 - x0, height: y1 - y0 }
    : printableBounds(build);
}

/** Rasterises a structure's silhouette into a mask the size of `like`, scaled uniformly by width. */
export function structureMask(
  build: StructureBuild,
  variant: DetectionVariant,
  like: { width: number; height?: number },
): Mask {
  const r = variantBounds(build, variant);
  const s = like.width / r.width;
  const height = Math.max(1, Math.round(r.height * s));
  const mask: Mask = { width: like.width, height, data: new Uint8Array(like.width * height) };
  const polys = build.panels
    .filter((p) => inVariant(p, variant))
    .map((p) => {
      if (variant !== "blocks") return p.polygon;
      const q = polygonBounds(p.polygon);
      return [
        { x: q.x, y: q.y },
        { x: q.x + q.width, y: q.y },
        { x: q.x + q.width, y: q.y + q.height },
        { x: q.x, y: q.y + q.height },
      ];
    });
  fillPolygons(mask, polys, s, -r.x * s, -r.y * s);
  return mask;
}

function freeParams(def: StructureDef): string[] {
  return Object.entries(def.params)
    .filter(([k, spec]) => spec.unit === "mm" && k !== "t" && k !== "W")
    .map(([k]) => k);
}

function score(def: StructureDef, params: Params, variant: DetectionVariant, art: Mask): number {
  const b = buildStructure(def.id, params);
  const r = variantBounds(b, variant);
  // Quick reject: aspect ratio far off means a poor match anyway.
  const aspect = r.width / r.height;
  const artAspect = art.width / art.height;
  if (Math.abs(Math.log(aspect / artAspect)) > 0.5) return 0;
  return iou(structureMask(b, variant, art), art);
}

/**
 * Pattern search in log space on the free parameters: single-axis moves plus pairwise diagonal
 * moves (L and H are coupled through the overall scale, so axis-only search stalls on ridges).
 */
function refine(
  def: StructureDef,
  start: Params,
  variant: DetectionVariant,
  art: Mask,
  minStep = 1.003,
  startStep = 1.2,
) {
  const keys = freeParams(def);
  const moves: Record<string, number>[] = [];
  for (const k of keys) moves.push({ [k]: 1 }, { [k]: -1 });
  for (let i = 0; i < keys.length; i++) {
    for (let j = i + 1; j < keys.length; j++) {
      for (const [a, b] of [
        [1, 1],
        [1, -1],
        [-1, 1],
        [-1, -1],
      ])
        moves.push({ [keys[i]!]: a!, [keys[j]!]: b! });
    }
  }
  let best = { ...start };
  let bestScore = score(def, best, variant, art);
  let step = startStep;
  while (step > minStep) {
    let improved = false;
    for (const mv of moves) {
      const cand = { ...best };
      let changed = false;
      for (const [k, dir] of Object.entries(mv)) {
        const spec = def.params[k]!;
        const v = Math.min(spec.max, Math.max(spec.min, best[k]! * Math.pow(step, dir)));
        if (v !== best[k]) changed = true;
        cand[k] = v;
      }
      if (!changed) continue;
      const sc = score(def, cand, variant, art);
      if (sc > bestScore + 1e-7) {
        best = cand;
        bestScore = sc;
        improved = true;
      }
    }
    if (!improved) step = 1 + (step - 1) * 0.5;
  }
  return { params: best, score: bestScore };
}

function seeds(def: StructureDef): Params[] {
  const keys = freeParams(def);
  const base: Params = Object.fromEntries(
    Object.entries(def.params).map(([k, s]) => [k, s.default]),
  );
  let list: Params[] = [base];
  for (const k of keys) {
    const spec = def.params[k]!;
    const next: Params[] = [];
    for (const p of list) {
      for (const f of [0.6, 1, 1.7])
        next.push({ ...p, [k]: Math.min(spec.max, Math.max(spec.min, spec.default * f)) });
    }
    list = next;
  }
  return list;
}

/**
 * Ranks every folding structure by how well its fitted silhouette matches the artwork.
 * Results are sorted best first. A score above ~0.9 is a confident match.
 */
export function detectStructure(artMask: Mask, opts: DetectOptions = {}): DetectionResult[] {
  const coarse = resampleMask(artMask, opts.resolution ?? 120);
  const mid = resampleMask(artMask, Math.min(artMask.width, 280));
  const fine = resampleMask(artMask, Math.min(artMask.width, 640));
  const complexity = (id: string) => freeParams(structures.find((x) => x.id === id)!).length;
  const rank = (list: DetectionResult[]) =>
    // Near-ties (e.g. a display box whose header equals its front height *is* a tray) go to the
    // simpler structure with fewer free parameters.
    list.sort((a, b) =>
      Math.abs(a.score - b.score) < 0.004
        ? complexity(a.structureId) - complexity(b.structureId) || b.score - a.score
        : b.score - a.score,
    );

  // Phase 1: every structure × variant on a coarse raster.
  const coarseResults: DetectionResult[] = [];
  for (const def of structures) {
    if (opts.only && !opts.only.includes(def.id)) continue;
    if (def.detectable === false || buildStructure(def.id).kind !== "folding") continue;
    const b0 = buildStructure(def.id);
    // "faces" only differs from "printable" when the structure has visible non-face flaps.
    const hasFlaps = b0.panels.some((p) => p.printable !== false && !FACE_ROLES.has(p.role));
    const variants: DetectionVariant[] = hasFlaps
      ? ["printable", "full", "faces", "blocks"]
      : ["printable", "full"];
    for (const variant of variants) {
      const scored = seeds(def)
        .map((p) => ({ p, s: score(def, p, variant, coarse) }))
        .sort((a, b) => b.s - a.s)
        .slice(0, 3);
      // Keep every refined start: the coarse winner is not always the basin of the true optimum.
      for (const { p } of scored) {
        const r = refine(def, p, variant, coarse, 1.01);
        coarseResults.push({
          structureId: def.id,
          name: def.name,
          params: r.params,
          score: r.score,
          variant,
        });
      }
    }
  }
  // "blocks" ignores the real flap shapes, so it only wins when it is clearly the better match.
  const handicap = (v: DetectionVariant) => (v === "blocks" ? 0.01 : 0);
  // Best variant per structure.
  const byId = new Map<string, DetectionResult>();
  for (const r of coarseResults) {
    const prev = byId.get(r.structureId);
    if (!prev || r.score - handicap(r.variant) > prev.score - handicap(prev.variant))
      byId.set(r.structureId, r);
  }
  const ranked = rank([...byId.values()]);
  // Phase 2: polish the two leading candidates at full resolution for precise proportions.
  const polished = ranked.slice(0, 2).map((lead) => {
    const def = structures.find((x) => x.id === lead.structureId)!;
    // Choose the basin on a medium raster, then polish only that one at full resolution.
    let best = lead;
    let bestMid = -1;
    for (const cand of coarseResults.filter((c) => c.structureId === lead.structureId)) {
      const p = refine(def, cand.params, cand.variant, mid, 1.004);
      if (p.score - handicap(cand.variant) > bestMid) {
        bestMid = p.score - handicap(cand.variant);
        best = { ...cand, params: p.params };
      }
    }
    const p = refine(def, best.params, best.variant, fine, 1.0003);
    return { ...best, params: p.params, score: p.score };
  });
  return [...rank(polished), ...ranked.slice(2)];
}

/**
 * Converts fitted proportions to real dimensions. If the artwork's physical width of the matched
 * region is known (from a PDF/AI/PSD), the parameters are scaled to it; otherwise W stays at the
 * structure default and the size is an estimate.
 */
export function scaleDetection(
  det: DetectionResult,
  contentWidthMm?: number,
): { params: Params; estimated: boolean; clamped: boolean } {
  const def = structures.find((s) => s.id === det.structureId)!;
  if (!contentWidthMm) return { params: det.params, estimated: true, clamped: false };
  const b = buildStructure(det.structureId, det.params);
  const k = contentWidthMm / variantBounds(b, det.variant).width;
  let clamped = false;
  const params: Params = {};
  for (const [key, v] of Object.entries(det.params)) {
    const spec = def.params[key]!;
    if (spec.unit !== "mm" || key === "t") {
      params[key] = v;
      continue;
    }
    const scaled = v * k;
    const c = Math.min(spec.max, Math.max(spec.min, scaled));
    if (Math.abs(c - scaled) > 1e-6) clamped = true;
    params[key] = Math.round(c * 10) / 10;
  }
  return { params, estimated: false, clamped };
}

/**
 * Final fit at real scale, for files with a physical size (PDF/AI/PSD). Some features are capped
 * in millimetres (e.g. tuck depth ≤ 25 mm), so proportions alone are not exact. Every size
 * parameter (W included) is searched while the matched region is held at `contentWidthMm`.
 */
export function fitAbsolute(
  det: DetectionResult,
  artMask: Mask,
  contentWidthMm: number,
): { params: Params; score: number } {
  const def = structures.find((s) => s.id === det.structureId)!;
  const keys = Object.entries(def.params)
    .filter(([k, s]) => s.unit === "mm" && k !== "t")
    .map(([k]) => k);
  const project = (p: Params): Params => {
    // Rescale so the matched region is exactly the known physical width (two fixed-point steps).
    let q = { ...p };
    for (let i = 0; i < 2; i++) {
      const w = variantBounds(buildStructure(def.id, q), det.variant).width;
      const k = contentWidthMm / w;
      q = Object.fromEntries(
        Object.entries(q).map(([key, v]) => {
          const spec = def.params[key]!;
          return [key, keys.includes(key) ? Math.min(spec.max, Math.max(spec.min, v * k)) : v];
        }),
      );
    }
    return q;
  };
  const art = resampleMask(artMask, Math.min(artMask.width, 640));
  const evalP = (p: Params) => iou(structureMask(buildStructure(def.id, p), det.variant, art), art);
  let best = project(scaleDetection(det, contentWidthMm).params);
  let bestScore = evalP(best);
  let step = 1.05;
  while (step > 1.0005) {
    let improved = false;
    for (const k of keys) {
      for (const f of [step, 1 / step]) {
        const cand = project({ ...best, [k]: best[k]! * f });
        const sc = evalP(cand);
        if (sc > bestScore + 1e-7) {
          best = cand;
          bestScore = sc;
          improved = true;
        }
      }
    }
    if (!improved) step = 1 + (step - 1) * 0.5;
  }
  const params = Object.fromEntries(
    Object.entries(best).map(([k, v]) => [k, keys.includes(k) ? Math.round(v * 10) / 10 : v]),
  );
  return { params, score: bestScore };
}
