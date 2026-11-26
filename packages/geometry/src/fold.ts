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

/** How far (mm) the inside face of `panel` is pulled back from each polygon edge. */
function edgeInsets(build: FoldingBuild, panel: PanelDef): number[] {
  const poly = panel.polygon;
  const n = poly.length;
  const th = build.thickness;
  const hinges = [
    ...(panel.hinge ? [panel.hinge] : []),
    ...build.panels.filter((p) => p.parent === panel.id && p.hinge).map((p) => p.hinge!),
  ];
  const out = new Array<number>(n).fill(0);
  if (th <= 0 || hinges.length === 0) return out;
  for (let i = 0; i < n; i++) {
    const a = poly[i]!,
      b = poly[(i + 1) % n]!;
    const ex = b.x - a.x,
      ey = b.y - a.y;
    const len = Math.hypot(ex, ey);
    if (len < 1e-9) continue;
    const ux = ex / len,
      uy = ey / len;
    for (const h of hinges) {
      // Collinear with the edge?
      const off = (q: { x: number; y: number }) => Math.abs((q.x - a.x) * uy - (q.y - a.y) * ux);
      if (off(h.a) > 1e-4 || off(h.b) > 1e-4) continue;
      const s0 = (h.a.x - a.x) * ux + (h.a.y - a.y) * uy;
      const s1 = (h.b.x - a.x) * ux + (h.b.y - a.y) * uy;
      const overlap = Math.min(len, Math.max(s0, s1)) - Math.max(0, Math.min(s0, s1));
      if (overlap < Math.min(len, Math.abs(s1 - s0)) * 0.25) continue;
      // Only folds towards the inside compress the inside face.
      const angle = Math.min(Math.max(h.angle, 0), 170);
      out[i] = Math.max(out[i]!, th * Math.tan(deg2rad(angle) / 2));
    }
  }
  return out;
}

/**
 * Pulls every edge of `poly` inwards by its inset (mitred corners). Edges with inset 0 stay put.
 * Used for the inside face so folded panels meet in a clean mitre instead of overlapping slabs.
 */
function insetPolygon(poly: { x: number; y: number }[], insets: number[]) {
  const n = poly.length;
  let area = 0;
  for (let i = 0; i < n; i++) {
    const p = poly[i]!,
      q = poly[(i + 1) % n]!;
    area += p.x * q.y - q.x * p.y;
  }
  const sgn = area > 0 ? 1 : -1;
  const edge = (i: number) => {
    const p = poly[i]!,
      q = poly[(i + 1) % n]!;
    const len = Math.hypot(q.x - p.x, q.y - p.y) || 1;
    const ux = (q.x - p.x) / len,
      uy = (q.y - p.y) / len;
    // Inward normal (y-down artboard space).
    const nx = -uy * sgn,
      ny = ux * sgn;
    const d = insets[i]!;
    return { px: p.x + nx * d, py: p.y + ny * d, ux, uy, nx, ny, d };
  };
  const maxD = Math.max(...insets, 0);
  return poly.map((v, i) => {
    const e0 = edge((i - 1 + n) % n),
      e1 = edge(i);
    if (e0.d === 0 && e1.d === 0) return { x: v.x, y: v.y };
    const det = e0.ux * e1.uy - e0.uy * e1.ux;
    if (Math.abs(det) < 1e-6) {
      const d = Math.max(e0.d, e1.d);
      return { x: v.x + e1.nx * d, y: v.y + e1.ny * d };
    }
    // Intersect the two offset lines.
    const k = ((e1.px - e0.px) * e1.uy - (e1.py - e0.py) * e1.ux) / det;
    const x = e0.px + e0.ux * k,
      y = e0.py + e0.uy * k;
    // Very sharp corners: keep the mitre point close to the vertex.
    const dist = Math.hypot(x - v.x, y - v.y);
    const cap = maxD * 4;
    if (dist > cap) return { x: v.x + ((x - v.x) * cap) / dist, y: v.y + ((y - v.y) * cap) / dist };
    return { x, y };
  });
}

/**
 * Builds a panel mesh in FLAT space: outside face at z = 0 (normal +z), inside face at
 * z = -thickness (normal -z) and edge strips. Apply `foldState().matrices` to place it.
 *
 * Along every crease the inside face is mitred back by t·tan(angle / 2), so when two panels fold
 * their boards meet in a clean joint at the corner (like real board) rather than overlapping, and
 * no raw edge ends up in the same plane as the neighbouring printed face (which flickers).
 */
export function panelMesh(build: FoldingBuild, panel: PanelDef): MeshData {
  const { width, height } = build.artboard;
  const th = build.thickness;
  const poly = panel.polygon;
  const n = poly.length;
  const inner = th > 0 ? insetPolygon(poly, edgeInsets(build, panel)) : poly;
  const tris = earcut(poly.flatMap((p) => [p.x, p.y]));
  const innerTris = inner === poly ? tris : earcut(inner.flatMap((p) => [p.x, p.y]));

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

  // Earcut winding is not guaranteed; fix it per triangle. In flat space y is flipped.
  const signedArea = (pts: { x: number; y: number }[], i0: number, i1: number, i2: number) => {
    const a = pts[i0]!,
      b = pts[i1]!,
      c = pts[i2]!;
    return (b.x - a.x) * (-c.y + a.y) - (-b.y + a.y) * (c.x - a.x);
  };

  // Outside face, pointing +z.
  let start = indices.length;
  for (const p of poly) pushVertex(p.x, p.y, 0, 0, 0, 1);
  for (let i = 0; i < tris.length; i += 3) {
    const i0 = tris[i]!,
      i1 = tris[i + 1]!,
      i2 = tris[i + 2]!;
    if (signedArea(poly, i0, i1, i2) >= 0) indices.push(i0, i1, i2);
    else indices.push(i0, i2, i1);
  }
  groups.push({ start, count: indices.length - start, materialIndex: 0 });

  // Inside face, pointing -z.
  start = indices.length;
  const base = n;
  for (const p of inner) pushVertex(p.x, p.y, -th, 0, 0, -1);
  for (let i = 0; i < innerTris.length; i += 3) {
    const i0 = innerTris[i]!,
      i1 = innerTris[i + 1]!,
      i2 = innerTris[i + 2]!;
    if (signedArea(inner, i0, i1, i2) >= 0) indices.push(base + i0, base + i2, base + i1);
    else indices.push(base + i0, base + i1, base + i2);
  }
  groups.push({ start, count: indices.length - start, materialIndex: 1 });

  // Edge strips (raw board edge, mitred along creases). Rendered double-sided.
  if (th > 0) {
    start = indices.length;
    for (let i = 0; i < n; i++) {
      const a = poly[i]!,
        b = poly[(i + 1) % n]!;
      const a2 = inner[i]!,
        b2 = inner[(i + 1) % n]!;
      // Normal of the strip in flat space (x, -y, z).
      const ux = b.x - a.x,
        uy = -(b.y - a.y);
      const vx = a2.x - a.x,
        vy = -(a2.y - a.y),
        vz = -th;
      let nx = uy * vz,
        ny = -ux * vz,
        nz = ux * vy - uy * vx;
      const len = Math.hypot(nx, ny, nz) || 1;
      nx /= len;
      ny /= len;
      nz /= len;
      const vi = positions.length / 3;
      pushVertex(a.x, a.y, 0, nx, ny, nz);
      pushVertex(b.x, b.y, 0, nx, ny, nz);
      pushVertex(b2.x, b2.y, -th, nx, ny, nz);
      pushVertex(a2.x, a2.y, -th, nx, ny, nz);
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
