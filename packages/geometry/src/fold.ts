import earcut from "earcut";
import {
  cross3,
  deg2rad,
  identity,
  lerp,
  multiply,
  norm3,
  polygonCentroid,
  rotationAbout,
  rotationAxis,
  smoothstep,
  sub3,
  toFlat,
  transformPoint,
  translation,
} from "./math";
import type { FoldingBuild, Mat4, MeshData, PanelDef, Vec3 } from "./types";

interface HingeAxis {
  point: Vec3;
  dir: Vec3;
}

interface FoldCache {
  axes: Map<string, HingeAxis>;
  children: Map<string, PanelDef[]>;
  orders: number[];
  centerFlat: Vec3;
  centerClosed: Vec3;
}

const caches = new WeakMap<FoldingBuild, FoldCache>();

/**
 * The hinge axis direction is chosen so that a positive rotation moves the child panel
 * towards -z (the inside / unprinted side of the sheet).
 */
function hingeAxis(panel: PanelDef): HingeAxis {
  const h = panel.hinge!;
  const a = toFlat(h.a);
  const b = toFlat(h.b);
  let dir = norm3(sub3(b, a));
  const c = toFlat(polygonCentroid(panel.polygon));
  const r = sub3(c, a);
  if (cross3(dir, r)[2] > 0) dir = [-dir[0], -dir[1], -dir[2]];
  return { point: a, dir };
}

function getCache(build: FoldingBuild): FoldCache {
  let cache = caches.get(build);
  if (cache) return cache;
  const axes = new Map<string, HingeAxis>();
  const children = new Map<string, PanelDef[]>();
  for (const p of build.panels) {
    if (p.hinge && p.parent) {
      axes.set(p.id, hingeAxis(p));
      const list = children.get(p.parent) ?? [];
      list.push(p);
      children.set(p.parent, list);
    }
  }
  const orders = [...new Set(build.panels.filter((p) => p.hinge).map((p) => p.hinge!.order))].sort(
    (a, b) => a - b,
  );
  cache = { axes, children, orders, centerFlat: [0, 0, 0], centerClosed: [0, 0, 0] };
  caches.set(build, cache);
  cache.centerFlat = centerOf(build, rawWorld(build, cache, 0));
  cache.centerClosed = centerOf(build, rawWorld(build, cache, 1));
  return cache;
}

/** Local progress (0..1) of a hinge in fold group `order` at global progress t. */
function localProgress(cache: FoldCache, order: number, t: number): number {
  const n = cache.orders.length;
  if (n === 0) return 0;
  const k = cache.orders.indexOf(order);
  const span = 1 / n;
  const overlap = span * 0.15;
  const start = Math.max(0, k * span - overlap);
  const end = Math.min(1, (k + 1) * span + overlap);
  return smoothstep((t - start) / (end - start));
}

function rawWorld(build: FoldingBuild, cache: FoldCache, t: number): Map<string, Mat4> {
  const out = new Map<string, Mat4>();
  const visit = (panel: PanelDef, parentWorld: Mat4) => {
    let world = parentWorld;
    if (panel.hinge) {
      const axis = cache.axes.get(panel.id)!;
      const angle = deg2rad(panel.hinge.angle) * localProgress(cache, panel.hinge.order, t);
      world = multiply(parentWorld, rotationAbout(axis.point, axis.dir, angle));
    }
    out.set(panel.id, world);
    for (const child of cache.children.get(panel.id) ?? []) visit(child, world);
  };
  const root = build.panels.find((p) => p.id === build.rootId);
  if (!root) throw new Error(`Root panel ${build.rootId} not found`);
  visit(root, identity());
  return out;
}

export interface FoldState {
  /** Final per-panel matrices (flat mm space → world mm space), including layer inset. */
  matrices: Map<string, Mat4>;
  /** World-space bounds of the folded geometry (mm). */
  min: Vec3;
  max: Vec3;
}

/**
 * Computes every panel's transform at fold progress `t` (0 = flat sheet, 1 = fully closed).
 * The result is centred on the origin (lerped between flat and closed centres) and the optional
 * `closedRotation` is applied progressively.
 */
export function foldState(build: FoldingBuild, t: number): FoldState {
  const cache = getCache(build);
  const world = rawWorld(build, cache, t);
  const e = smoothstep(t);
  const center: Vec3 = [
    lerp(cache.centerFlat[0], cache.centerClosed[0], e),
    lerp(cache.centerFlat[1], cache.centerClosed[1], e),
    lerp(cache.centerFlat[2], cache.centerClosed[2], e),
  ];
  let base = translation(-center[0], -center[1], -center[2]);
  if (build.closedRotation) {
    base = multiply(
      rotationAxis(build.closedRotation.axis, deg2rad(build.closedRotation.angle) * e),
      base,
    );
  }
  const matrices = new Map<string, Mat4>();
  const min: Vec3 = [Infinity, Infinity, Infinity];
  const max: Vec3 = [-Infinity, -Infinity, -Infinity];
  const gap = build.thickness * 1.15 + 0.05;
  for (const panel of build.panels) {
    const w = world.get(panel.id)!;
    const inset = translation(0, 0, -(panel.layer ?? 0) * gap);
    const m = multiply(base, multiply(w, inset));
    matrices.set(panel.id, m);
    for (const p of panel.polygon) {
      const q = transformPoint(m, toFlat(p));
      for (let i = 0; i < 3; i++) {
        if (q[i]! < min[i]!) min[i] = q[i]!;
        if (q[i]! > max[i]!) max[i] = q[i]!;
      }
    }
  }
  return { matrices, min, max };
}

function centerOf(build: FoldingBuild, world: Map<string, Mat4>): Vec3 {
  const min: Vec3 = [Infinity, Infinity, Infinity];
  const max: Vec3 = [-Infinity, -Infinity, -Infinity];
  for (const panel of build.panels) {
    const m = world.get(panel.id)!;
    for (const p of panel.polygon) {
      const q = transformPoint(m, toFlat(p));
      for (let i = 0; i < 3; i++) {
        if (q[i]! < min[i]!) min[i] = q[i]!;
        if (q[i]! > max[i]!) max[i] = q[i]!;
      }
    }
  }
  return [(min[0] + max[0]) / 2, (min[1] + max[1]) / 2, (min[2] + max[2]) / 2];
}

/**
 * Builds a panel mesh in FLAT space: outside face at z = 0 (normal +z), inside face at
 * z = -thickness (normal -z) and edge strips. Apply `foldState().matrices` to place it.
 */
export function panelMesh(build: FoldingBuild, panel: PanelDef): MeshData {
  const { width, height } = build.artboard;
  const th = build.thickness;
  const poly = panel.polygon;
  const n = poly.length;
  const flatCoords = poly.flatMap((p) => [p.x, p.y]);
  const tris = earcut(flatCoords);

  const positions: number[] = [];
  const normals: number[] = [];
  const uvs: number[] = [];
  const uvsInside: number[] = [];
  const indices: number[] = [];
  const groups: MeshData["groups"] = [];

  const pushVertex = (x: number, y: number, z: number, nx: number, ny: number, nz: number) => {
    positions.push(x, -y, z);
    normals.push(nx, ny, nz);
    uvs.push(x / width, 1 - y / height);
    uvsInside.push(1 - x / width, 1 - y / height);
  };

  // Outside face. Earcut winding is not guaranteed; fix it so the face points +z.
  const signedArea = (i0: number, i1: number, i2: number) => {
    const a = poly[i0]!,
      b = poly[i1]!,
      c = poly[i2]!;
    // In flat space y is flipped, so compute with -y.
    return (b.x - a.x) * (-c.y + a.y) - (-b.y + a.y) * (c.x - a.x);
  };
  let start = indices.length;
  for (const p of poly) pushVertex(p.x, p.y, 0, 0, 0, 1);
  for (let i = 0; i < tris.length; i += 3) {
    const i0 = tris[i]!,
      i1 = tris[i + 1]!,
      i2 = tris[i + 2]!;
    if (signedArea(i0, i1, i2) >= 0) indices.push(i0, i1, i2);
    else indices.push(i0, i2, i1);
  }
  groups.push({ start, count: indices.length - start, materialIndex: 0 });

  // Inside face (reversed winding).
  start = indices.length;
  const base = n;
  for (const p of poly) pushVertex(p.x, p.y, -th, 0, 0, -1);
  for (let i = 0; i < tris.length; i += 3) {
    const i0 = tris[i]!,
      i1 = tris[i + 1]!,
      i2 = tris[i + 2]!;
    if (signedArea(i0, i1, i2) >= 0) indices.push(base + i0, base + i2, base + i1);
    else indices.push(base + i0, base + i1, base + i2);
  }
  groups.push({ start, count: indices.length - start, materialIndex: 1 });

  // Edge strips (raw board edge). Rendered double-sided, so winding is irrelevant.
  if (th > 0) {
    start = indices.length;
    for (let i = 0; i < n; i++) {
      const a = poly[i]!;
      const b = poly[(i + 1) % n]!;
      const ex = b.x - a.x;
      const ey = -(b.y - a.y);
      const len = Math.hypot(ex, ey) || 1;
      const nx = ey / len;
      const ny = -ex / len;
      const vi = positions.length / 3;
      pushVertex(a.x, a.y, 0, nx, ny, 0);
      pushVertex(b.x, b.y, 0, nx, ny, 0);
      pushVertex(b.x, b.y, -th, nx, ny, 0);
      pushVertex(a.x, a.y, -th, nx, ny, 0);
      indices.push(vi, vi + 1, vi + 2, vi, vi + 2, vi + 3);
    }
    groups.push({ start, count: indices.length - start, materialIndex: 2 });
  }

  return {
    positions: new Float32Array(positions),
    normals: new Float32Array(normals),
    uvs: new Float32Array(uvs),
    uvsInside: new Float32Array(uvsInside),
    indices: new Uint32Array(indices),
    groups,
  };
}

/** Folded world-space position of an artboard point lying on `panelId`, at progress t. */
export function foldedPoint(
  build: FoldingBuild,
  panelId: string,
  p: { x: number; y: number },
  t: number,
): Vec3 {
  const m = foldState(build, t).matrices.get(panelId);
  if (!m) throw new Error(`Unknown panel ${panelId}`);
  return transformPoint(m, toFlat(p));
}
