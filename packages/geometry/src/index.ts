import { computeDieline, translateDieline } from "./dieline";
import { clamp, pointInPolygon, polygonBounds } from "./math";
import {
  reverseTuckEnd,
  reverseTuckEndLeftGlue,
  sleeve,
  straightTuckEnd,
  tray,
  trayLid,
} from "./structures/boxes";
import {
  displayBox,
  gableBox,
  mailerBox,
  rollEndMailer,
  shippingBox,
  snapLockBottom,
} from "./structures/moreBoxes";
import { bottle, can, jar, standUpPouch, tube } from "./structures/surfaces";
import type {
  FoldingBuild,
  PanelDef,
  Params,
  StructureBuild,
  StructureDef,
  SurfaceBuild,
} from "./types";

export * from "./types";
export * from "./math";
export * from "./dieline";
export * from "./fold";

export const structures: StructureDef[] = [
  reverseTuckEnd,
  reverseTuckEndLeftGlue,
  straightTuckEnd,
  snapLockBottom,
  mailerBox,
  rollEndMailer,
  shippingBox,
  gableBox,
  trayLid,
  tray,
  displayBox,
  sleeve,
  standUpPouch,
  can,
  bottle,
  jar,
  tube,
];

export function getStructure(id: string): StructureDef {
  const s = structures.find((x) => x.id === id);
  if (!s) throw new Error(`Unknown structure "${id}"`);
  return s;
}

/** Merges defaults and clamps every parameter to its allowed range. Unknown keys are dropped. */
export function resolveParams(def: StructureDef, params: Partial<Params> = {}): Params {
  const out: Params = {};
  for (const [key, spec] of Object.entries(def.params)) {
    const raw = params[key];
    const v = typeof raw === "number" && Number.isFinite(raw) ? raw : spec.default;
    out[key] = clamp(v, spec.min, spec.max);
  }
  return out;
}

export const defaultParams = (def: StructureDef): Params => resolveParams(def, {});

const FOLDING_BLEED = 3;
const FOLDING_SAFE = 3;
const FOLDING_MARGIN = 10;

function shiftPanel(p: PanelDef, dx: number, dy: number): PanelDef {
  return {
    ...p,
    polygon: p.polygon.map((q) => ({ x: q.x + dx, y: q.y + dy })),
    hinge: p.hinge
      ? {
          ...p.hinge,
          a: { x: p.hinge.a.x + dx, y: p.hinge.a.y + dy },
          b: { x: p.hinge.b.x + dx, y: p.hinge.b.y + dy },
        }
      : undefined,
  };
}

/**
 * Builds a structure into a normalised, artboard-space result. This is the single source of
 * truth used by the 2D editor, the 3D viewer, the exporters and the server workers.
 */
export function buildStructure(id: string, params: Partial<Params> = {}): StructureBuild {
  const def = getStructure(id);
  const resolved = resolveParams(def, params);
  const raw = def.build(resolved);
  if (raw.kind === "folding") {
    const rawDieline = computeDieline(raw.panels);
    const b = rawDieline.bounds;
    const dx = FOLDING_MARGIN - b.x;
    const dy = FOLDING_MARGIN - b.y;
    const panels = raw.panels.map((p) => shiftPanel(p, dx, dy));
    const build: FoldingBuild = {
      ...raw,
      structureId: id,
      params: resolved,
      panels,
      dieline: translateDieline(rawDieline, dx, dy),
      artboard: {
        width: b.width + FOLDING_MARGIN * 2,
        height: b.height + FOLDING_MARGIN * 2,
        bleed: FOLDING_BLEED,
        safe: FOLDING_SAFE,
      },
    };
    return build;
  }
  const build: SurfaceBuild = {
    ...raw,
    structureId: id,
    params: resolved,
    dieline: computeDieline(raw.panels),
  };
  return build;
}

/**
 * 2D view of the sheet as seen from the INSIDE (mirrored horizontally). Inside artwork is
 * authored in this space so text reads correctly when the pack is opened. Only use the result
 * for 2D work (editor, anchoring, preflight) – not for folding.
 */
export function insideView<T extends StructureBuild>(build: T): T {
  const W = build.artboard.width;
  const m = (p: { x: number; y: number }) => ({ x: W - p.x, y: p.y });
  const b = build.dieline.bounds;
  return {
    ...build,
    panels: build.panels.map((p) => ({
      ...p,
      polygon: p.polygon.map(m).reverse(),
      hinge: p.hinge ? { ...p.hinge, a: m(p.hinge.a), b: m(p.hinge.b) } : undefined,
    })),
    dieline: {
      cuts: build.dieline.cuts.map((s) => ({ a: m(s.a), b: m(s.b) })),
      creases: build.dieline.creases.map((s) => ({ a: m(s.a), b: m(s.b) })),
      bounds: { ...b, x: W - b.x - b.width },
    },
  };
}

/**
 * Bounds of the printable panels only (glue flaps and other hidden panels excluded).
 * Designers often leave the glue flap out of their artwork; this lets such files register too.
 */
export function printableBounds(build: StructureBuild) {
  let r: ReturnType<typeof polygonBounds> | null = null;
  for (const p of build.panels) {
    if (p.printable === false) continue;
    const b = polygonBounds(p.polygon);
    if (!r) r = b;
    else {
      const x = Math.min(r.x, b.x),
        y = Math.min(r.y, b.y);
      r = {
        x,
        y,
        width: Math.max(r.x + r.width, b.x + b.width) - x,
        height: Math.max(r.y + r.height, b.y + b.height) - y,
      };
    }
  }
  return r ?? build.dieline.bounds;
}

/** Panel lookup helpers used for artwork anchoring and preflight. */
export function panelBounds(build: StructureBuild) {
  return build.panels.map((p) => ({
    id: p.id,
    name: p.name,
    role: p.role,
    printable: p.printable !== false,
    rect: polygonBounds(p.polygon),
  }));
}

export function panelAt(build: StructureBuild, x: number, y: number): PanelDef | undefined {
  const exact = build.panels.find((p) => pointInPolygon({ x, y }, p.polygon));
  if (exact) return exact;
  return build.panels.find((p) => {
    const r = polygonBounds(p.polygon);
    return x >= r.x && x <= r.x + r.width && y >= r.y && y <= r.y + r.height;
  });
}
export * from "./detect";
