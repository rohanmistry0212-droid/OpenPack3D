import { foldState, panelMesh, transformPoint, type FoldingBuild, type Vec3 } from "../../src";

type Tri = { a: Vec3; b: Vec3; c: Vec3; panel: string; group: number; n: Vec3; d: number };

const sub = (p: Vec3, q: Vec3): Vec3 => [p[0] - q[0], p[1] - q[1], p[2] - q[2]];
const cross = (p: Vec3, q: Vec3): Vec3 => [
  p[1] * q[2] - p[2] * q[1],
  p[2] * q[0] - p[0] * q[2],
  p[0] * q[1] - p[1] * q[0],
];
const dot = (p: Vec3, q: Vec3) => p[0] * q[0] + p[1] * q[1] + p[2] * q[2];

/** Closed-pack triangles in world space, tagged by panel and material group (0 out, 1 in, 2 edge). */
export function closedTriangles(build: FoldingBuild, t = 1): Tri[] {
  const st = foldState(build, t);
  const out: Tri[] = [];
  for (const panel of build.panels) {
    const m = st.matrices.get(panel.id)!;
    const mesh = panelMesh(build, panel);
    const P = (i: number): Vec3 =>
      transformPoint(m, [
        mesh.positions[i * 3]!,
        mesh.positions[i * 3 + 1]!,
        mesh.positions[i * 3 + 2]!,
      ]);
    for (const g of mesh.groups) {
      for (let k = g.start; k < g.start + g.count; k += 3) {
        const a = P(mesh.indices[k]!),
          b = P(mesh.indices[k + 1]!),
          c = P(mesh.indices[k + 2]!);
        const cr = cross(sub(b, a), sub(c, a));
        const len = Math.hypot(...cr);
        if (len < 1e-9) continue;
        const n: Vec3 = [cr[0] / len, cr[1] / len, cr[2] / len];
        out.push({ a, b, c, panel: panel.id, group: g.materialIndex, n, d: dot(n, a) });
      }
    }
  }
  return out;
}

/** Area of the intersection of two coplanar triangles (convex clipping in the plane). */
function overlapArea(s: Tri, o: Tri): number {
  // 2D basis in the plane of s.
  const u0 = sub(s.b, s.a);
  const ul = Math.hypot(...u0);
  const u: Vec3 = [u0[0] / ul, u0[1] / ul, u0[2] / ul];
  const v = cross(s.n, u);
  const to2 = (p: Vec3) => {
    const r = sub(p, s.a);
    return [dot(r, u), dot(r, v)] as [number, number];
  };
  let poly = [to2(s.a), to2(s.b), to2(s.c)];
  const clip = [to2(o.a), to2(o.b), to2(o.c)];
  // Make the clip triangle counter-clockwise.
  const area2 = (p: [number, number][]) =>
    p.reduce((acc, q, i) => {
      const r = p[(i + 1) % p.length]!;
      return acc + q[0] * r[1] - r[0] * q[1];
    }, 0);
  if (area2(clip) < 0) clip.reverse();
  for (let i = 0; i < 3 && poly.length; i++) {
    const A = clip[i]!,
      B = clip[(i + 1) % 3]!;
    const side = (p: [number, number]) =>
      (B[0] - A[0]) * (p[1] - A[1]) - (B[1] - A[1]) * (p[0] - A[0]);
    const next: [number, number][] = [];
    for (let j = 0; j < poly.length; j++) {
      const P = poly[j]!,
        Q = poly[(j + 1) % poly.length]!;
      const sp = side(P),
        sq = side(Q);
      if (sp >= 0) next.push(P);
      if (sp >= 0 !== sq >= 0) {
        const k = sp / (sp - sq);
        next.push([P[0] + (Q[0] - P[0]) * k, P[1] + (Q[1] - P[1]) * k]);
      }
    }
    poly = next;
  }
  return poly.length < 3 ? 0 : Math.abs(area2(poly)) / 2;
}

export interface Fight {
  a: string;
  b: string;
  groups: [number, number];
  area: number;
}

/**
 * Pairs of surfaces from different panels that lie in the same plane (within `eps` mm) and
 * overlap: these z-fight (flicker) when rendered. Returns the overlapping area per panel pair.
 */
export function coplanarFights(build: FoldingBuild, eps = 0.01, minArea = 0.01): Fight[] {
  const tris = closedTriangles(build);
  const acc = new Map<string, Fight>();
  for (let i = 0; i < tris.length; i++) {
    const s = tris[i]!;
    for (let j = i + 1; j < tris.length; j++) {
      const o = tris[j]!;
      if (o.panel === s.panel) continue;
      const c = dot(s.n, o.n);
      if (Math.abs(c) < 0.9999) continue;
      if (Math.abs(o.d * Math.sign(c) - s.d) > eps) continue;
      const area = overlapArea(s, o);
      if (area < 1e-6) continue;
      const key =
        [s.panel, o.panel].sort().join("|") +
        `:${Math.min(s.group, o.group)}-${Math.max(s.group, o.group)}`;
      const f = acc.get(key) ?? { a: s.panel, b: o.panel, groups: [s.group, o.group], area: 0 };
      f.area += area;
      acc.set(key, f);
    }
  }
  return [...acc.values()].filter((f) => f.area >= minArea).sort((x, y) => y.area - x.area);
}
