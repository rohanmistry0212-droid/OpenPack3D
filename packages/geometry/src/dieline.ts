import { polygonBounds, unionRect } from "./math";
import type { Artboard, Dieline, PanelDef, Rect, Segment, Vec2 } from "./types";

const TOL = 1e-4;

function distToLine(p: Vec2, a: Vec2, b: Vec2): number {
  const dx = b.x - a.x;
  const dy = b.y - a.y;
  const len = Math.hypot(dx, dy);
  if (len < TOL) return Math.hypot(p.x - a.x, p.y - a.y);
  return Math.abs((p.x - a.x) * dy - (p.y - a.y) * dx) / len;
}

function param(p: Vec2, a: Vec2, b: Vec2): number {
  const dx = b.x - a.x;
  const dy = b.y - a.y;
  const l2 = dx * dx + dy * dy;
  return ((p.x - a.x) * dx + (p.y - a.y) * dy) / l2;
}

/** Subtract collinear `holes` from segment a→b. Returns remaining sub-segments. */
export function subtractCollinear(a: Vec2, b: Vec2, holes: Segment[]): Segment[] {
  const len = Math.hypot(b.x - a.x, b.y - a.y);
  if (len < TOL) return [];
  const tol = 1e-3;
  let intervals: [number, number][] = [[0, 1]];
  for (const h of holes) {
    if (distToLine(h.a, a, b) > tol || distToLine(h.b, a, b) > tol) continue;
    const s0 = Math.min(param(h.a, a, b), param(h.b, a, b));
    const s1 = Math.max(param(h.a, a, b), param(h.b, a, b));
    const next: [number, number][] = [];
    for (const [i0, i1] of intervals) {
      if (s1 <= i0 || s0 >= i1) {
        next.push([i0, i1]);
        continue;
      }
      if (s0 > i0) next.push([i0, s0]);
      if (s1 < i1) next.push([s1, i1]);
    }
    intervals = next;
  }
  const minParam = tol / len;
  return intervals
    .filter(([i0, i1]) => i1 - i0 > minParam)
    .map(([i0, i1]) => ({
      a: { x: a.x + (b.x - a.x) * i0, y: a.y + (b.y - a.y) * i0 },
      b: { x: a.x + (b.x - a.x) * i1, y: a.y + (b.y - a.y) * i1 },
    }));
}

/** Derives cut and crease lines from panel polygons and their hinges. */
export function computeDieline(panels: PanelDef[]): Dieline {
  const creases: Segment[] = panels
    .filter((p) => p.hinge)
    .map((p) => ({ a: p.hinge!.a, b: p.hinge!.b }));
  const cuts: Segment[] = [];
  for (const panel of panels) {
    const poly = panel.polygon;
    for (let i = 0; i < poly.length; i++) {
      const a = poly[i]!;
      const b = poly[(i + 1) % poly.length]!;
      cuts.push(...subtractCollinear(a, b, creases));
    }
  }
  let bounds: Rect | null = null;
  for (const p of panels) {
    const r = polygonBounds(p.polygon);
    bounds = bounds ? unionRect(bounds, r) : r;
  }
  return { cuts, creases, bounds: bounds ?? { x: 0, y: 0, width: 0, height: 0 } };
}

export function translateDieline(d: Dieline, dx: number, dy: number): Dieline {
  const mv = (s: Segment): Segment => ({
    a: { x: s.a.x + dx, y: s.a.y + dy },
    b: { x: s.b.x + dx, y: s.b.y + dy },
  });
  return {
    cuts: d.cuts.map(mv),
    creases: d.creases.map(mv),
    bounds: { ...d.bounds, x: d.bounds.x + dx, y: d.bounds.y + dy },
  };
}

const f = (n: number) => Number(n.toFixed(3));

export interface DielineSvgOptions {
  /** Embed an artwork image (data URL or href) underneath the lines. */
  artworkHref?: string;
  cutColor?: string;
  creaseColor?: string;
  strokeWidth?: number;
  showBleed?: boolean;
}

/** Vector dieline as SVG with real-world mm units. Layers: artwork, bleed, cut, crease. */
export function dielineToSvg(d: Dieline, artboard: Artboard, opts: DielineSvgOptions = {}): string {
  const cut = opts.cutColor ?? "#e6007e";
  const crease = opts.creaseColor ?? "#00a0e9";
  const sw = opts.strokeWidth ?? 0.25;
  const lines = (segs: Segment[]) =>
    segs.map((s) => `M${f(s.a.x)} ${f(s.a.y)}L${f(s.b.x)} ${f(s.b.y)}`).join("");
  const b = d.bounds;
  const parts: string[] = [
    `<?xml version="1.0" encoding="UTF-8"?>`,
    `<svg xmlns="http://www.w3.org/2000/svg" xmlns:xlink="http://www.w3.org/1999/xlink" width="${f(artboard.width)}mm" height="${f(artboard.height)}mm" viewBox="0 0 ${f(artboard.width)} ${f(artboard.height)}">`,
  ];
  if (opts.artworkHref) {
    parts.push(
      `<g id="Artwork"><image x="0" y="0" width="${f(artboard.width)}" height="${f(artboard.height)}" preserveAspectRatio="none" xlink:href="${opts.artworkHref}"/></g>`,
    );
  }
  if (opts.showBleed) {
    parts.push(
      `<g id="Bleed"><rect x="${f(b.x - artboard.bleed)}" y="${f(b.y - artboard.bleed)}" width="${f(b.width + artboard.bleed * 2)}" height="${f(b.height + artboard.bleed * 2)}" fill="none" stroke="#999" stroke-width="${sw}" stroke-dasharray="1 1"/></g>`,
    );
  }
  parts.push(
    `<g id="CutContour"><path d="${lines(d.cuts)}" fill="none" stroke="${cut}" stroke-width="${sw}"/></g>`,
  );
  parts.push(
    `<g id="Crease"><path d="${lines(d.creases)}" fill="none" stroke="${crease}" stroke-width="${sw}" stroke-dasharray="2 1"/></g>`,
  );
  parts.push(`</svg>`);
  return parts.join("\n");
}

/**
 * Minimal, widely compatible DXF (AC1009 / R12) with LINE entities on CUT and CREASE layers.
 * DXF uses y-up, so y is flipped relative to the artboard.
 */
export function dielineToDxf(d: Dieline, artboard: Artboard): string {
  const out: string[] = [];
  const g = (code: number, value: string | number) => out.push(String(code), String(value));
  g(0, "SECTION");
  g(2, "HEADER");
  g(9, "$ACADVER");
  g(1, "AC1009");
  g(9, "$INSUNITS");
  g(70, 4); // millimetres
  g(0, "ENDSEC");
  g(0, "SECTION");
  g(2, "TABLES");
  g(0, "TABLE");
  g(2, "LAYER");
  g(70, 2);
  g(0, "LAYER");
  g(2, "CUT");
  g(70, 0);
  g(62, 1);
  g(6, "CONTINUOUS");
  g(0, "LAYER");
  g(2, "CREASE");
  g(70, 0);
  g(62, 5);
  g(6, "CONTINUOUS");
  g(0, "ENDTAB");
  g(0, "ENDSEC");
  g(0, "SECTION");
  g(2, "ENTITIES");
  const line = (s: Segment, layer: string) => {
    g(0, "LINE");
    g(8, layer);
    g(10, f(s.a.x));
    g(20, f(artboard.height - s.a.y));
    g(30, 0);
    g(11, f(s.b.x));
    g(21, f(artboard.height - s.b.y));
    g(31, 0);
  };
  d.cuts.forEach((s) => line(s, "CUT"));
  d.creases.forEach((s) => line(s, "CREASE"));
  g(0, "ENDSEC");
  g(0, "EOF");
  return out.join("\n") + "\n";
}
