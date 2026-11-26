import { arcPoints, clamp, v2 } from "../math";
import type { Vec2 } from "../types";

/**
 * Tuck flap hinged on the horizontal segment (x0, y)–(x0 + w, y), extending `depth` in
 * direction `dir` (-1 = up, +1 = down) with rounded corners and 1 mm side clearance.
 */
export function tuckFlap(x0: number, y: number, w: number, depth: number, dir: 1 | -1): Vec2[] {
  const c = Math.min(1, w * 0.05);
  const r = clamp(Math.min(depth * 0.6, w * 0.2), 0.5, 40);
  const yEnd = y + dir * depth;
  const yArc = yEnd - dir * r;
  const pts: Vec2[] = [v2(x0, y), v2(x0 + w, y), v2(x0 + w - c, yArc)];
  // right corner arc: centre (x0+w-c-r, yArc)
  const cxR = x0 + w - c - r;
  const a0 = 0;
  const a1 = dir === 1 ? Math.PI / 2 : -Math.PI / 2;
  pts.push(...arcPoints(cxR, yArc, r, a0, a1));
  const cxL = x0 + c + r;
  pts.push(v2(cxL, yEnd));
  const b0 = dir === 1 ? Math.PI / 2 : -Math.PI / 2;
  pts.push(...arcPoints(cxL, yArc, r, b0, dir === 1 ? Math.PI : -Math.PI));
  return dedupe(pts);
}

/** Dust flap hinged on (x0, y)–(x0 + w, y), tapered, extending `depth` in `dir`. */
export function dustFlap(x0: number, y: number, w: number, depth: number, dir: 1 | -1): Vec2[] {
  const shoulder = Math.min(2, w * 0.1);
  const taper = w * 0.18;
  return [
    v2(x0, y),
    v2(x0 + w, y),
    v2(x0 + w - shoulder, y + dir * depth * 0.35),
    v2(x0 + w - taper, y + dir * depth),
    v2(x0 + taper, y + dir * depth),
    v2(x0 + shoulder, y + dir * depth * 0.35),
  ];
}

/** Vertical glue flap hinged on (x, y0)–(x, y0 + h), extending `w` to the right (+1) or left (-1). */
export function glueFlap(x: number, y0: number, h: number, w: number, dir: 1 | -1): Vec2[] {
  const taper = Math.min(w * 0.6, h * 0.15);
  return [v2(x, y0), v2(x + dir * w, y0 + taper), v2(x + dir * w, y0 + h - taper), v2(x, y0 + h)];
}

/** Horizontal glue/corner flap hinged on (x0, y)–(x0 + w, y) extending `d` in `dir`. */
export function sideFlapH(x0: number, y: number, w: number, d: number, dir: 1 | -1): Vec2[] {
  const taper = Math.min(d * 0.6, w * 0.15);
  return [v2(x0, y), v2(x0 + w, y), v2(x0 + w - taper, y + dir * d), v2(x0 + taper, y + dir * d)];
}

function dedupe(pts: Vec2[]): Vec2[] {
  const out: Vec2[] = [];
  for (const p of pts) {
    const last = out[out.length - 1];
    if (!last || Math.hypot(last.x - p.x, last.y - p.y) > 1e-6) out.push(p);
  }
  const first = out[0]!;
  const last = out[out.length - 1]!;
  if (out.length > 1 && Math.hypot(first.x - last.x, first.y - last.y) < 1e-6) out.pop();
  return out;
}
