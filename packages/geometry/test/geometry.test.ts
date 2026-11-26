import fc from "fast-check";
import { describe, expect, it } from "vitest";
import {
  buildStructure,
  dielineToDxf,
  dielineToSvg,
  foldState,
  getStructure,
  panelMesh,
  pointInPolygon,
  polygonCentroid,
  printableBounds,
  structures,
  toFlat,
  transformPoint,
  type FoldingBuild,
  type Vec2,
} from "../src";

const folding = structures.filter((s) => {
  const b = buildStructure(s.id);
  return b.kind === "folding";
});
const surfaces = structures.filter((s) => buildStructure(s.id).kind === "surface");

function properCross(a: Vec2, b: Vec2, c: Vec2, d: Vec2): boolean {
  const o = (p: Vec2, q: Vec2, r: Vec2) => (q.x - p.x) * (r.y - p.y) - (q.y - p.y) * (r.x - p.x);
  const d1 = o(a, b, c),
    d2 = o(a, b, d),
    d3 = o(c, d, a),
    d4 = o(c, d, b);
  const e = 1e-7;
  return (
    ((d1 > e && d2 < -e) || (d1 < -e && d2 > e)) && ((d3 > e && d4 < -e) || (d3 < -e && d4 > e))
  );
}

function polygonsOverlap(p: Vec2[], q: Vec2[]): boolean {
  for (let i = 0; i < p.length; i++) {
    for (let j = 0; j < q.length; j++) {
      if (properCross(p[i]!, p[(i + 1) % p.length]!, q[j]!, q[(j + 1) % q.length]!)) return true;
    }
  }
  return pointInPolygon(polygonCentroid(p), q) || pointInPolygon(polygonCentroid(q), p);
}

const dims = (min: number, max: number) => fc.integer({ min, max });

describe("structure registry", () => {
  it("has unique ids and valid defaults", () => {
    const ids = structures.map((s) => s.id);
    expect(new Set(ids).size).toBe(ids.length);
    for (const s of structures) {
      for (const spec of Object.values(s.params)) {
        expect(spec.default).toBeGreaterThanOrEqual(spec.min);
        expect(spec.default).toBeLessThanOrEqual(spec.max);
      }
    }
  });

  it("clamps out-of-range parameters", () => {
    const b = buildStructure("reverse-tuck-end", { L: 99999, W: -5 });
    expect(b.params.L).toBe(getStructure("reverse-tuck-end").params.L!.max);
    expect(b.params.W).toBe(getStructure("reverse-tuck-end").params.W!.min);
  });
});

describe.each(folding.map((s) => [s.id]))("folding structure %s", (id) => {
  it("dieline panels never overlap and fit inside the artboard", () => {
    fc.assert(
      fc.property(dims(20, 400), dims(20, 300), dims(20, 400), (L, W, H) => {
        const b = buildStructure(id, { L, W, H }) as FoldingBuild;
        for (let i = 0; i < b.panels.length; i++) {
          for (let j = i + 1; j < b.panels.length; j++) {
            expect(
              polygonsOverlap(b.panels[i]!.polygon, b.panels[j]!.polygon),
              `${b.panels[i]!.id} × ${b.panels[j]!.id}`,
            ).toBe(false);
          }
          for (const p of b.panels[i]!.polygon) {
            expect(p.x).toBeGreaterThanOrEqual(0);
            expect(p.y).toBeGreaterThanOrEqual(0);
            expect(p.x).toBeLessThanOrEqual(b.artboard.width);
            expect(p.y).toBeLessThanOrEqual(b.artboard.height);
          }
        }
      }),
      { numRuns: 60 },
    );
  });

  it("folds closed to exactly the requested outer dimensions", () => {
    fc.assert(
      fc.property(dims(30, 400), dims(30, 300), dims(30, 400), (L, W, H) => {
        const b = buildStructure(id, { L, W, H }) as FoldingBuild;
        const { min, max } = foldState(b, 1);
        const size = [max[0] - min[0], max[1] - min[1], max[2] - min[2]];
        const p = b.params as { L: number; W: number; H: number };
        const expected = getStructure(id).closedSize?.(b.params) ?? [p.L, p.H, p.W];
        expect(size[0]).toBeCloseTo(expected[0], 2);
        expect(size[1]).toBeCloseTo(expected[1], 2);
        expect(size[2]).toBeCloseTo(expected[2], 2);
      }),
      { numRuns: 60 },
    );
  });

  it("is a flat sheet at t = 0", () => {
    const b = buildStructure(id) as FoldingBuild;
    const { min, max } = foldState(b, 0);
    expect(max[2] - min[2]).toBeLessThan(1e-6 + b.thickness * 3);
  });

  it("has one crease per hinge and produces cut lines", () => {
    const b = buildStructure(id) as FoldingBuild;
    expect(b.dieline.creases.length).toBe(b.panels.filter((p) => p.hinge).length);
    const cutLen = b.dieline.cuts.reduce((s, c) => s + Math.hypot(c.b.x - c.a.x, c.b.y - c.a.y), 0);
    expect(cutLen).toBeGreaterThan(0);
  });

  it("produces finite meshes with UVs in [0, 1]", () => {
    const b = buildStructure(id) as FoldingBuild;
    for (const panel of b.panels) {
      const m = panelMesh(b, panel);
      expect(m.indices.length % 3).toBe(0);
      for (const v of m.positions) expect(Number.isFinite(v)).toBe(true);
      for (const v of m.uvs) {
        expect(v).toBeGreaterThanOrEqual(-1e-9);
        expect(v).toBeLessThanOrEqual(1 + 1e-9);
      }
    }
  });

  it("exports SVG and DXF dielines", () => {
    const b = buildStructure(id);
    const svg = dielineToSvg(b.dieline, b.artboard);
    expect(svg).toContain('id="CutContour"');
    expect(svg).toContain(`width="${Number(b.artboard.width.toFixed(3))}mm"`);
    const dxf = dielineToDxf(b.dieline, b.artboard);
    expect(dxf.startsWith("0\nSECTION")).toBe(true);
    expect(dxf.trim().endsWith("EOF")).toBe(true);
    expect(dxf.match(/\nLINE\n/g)?.length).toBe(b.dieline.cuts.length + b.dieline.creases.length);
  });
});

describe("reverse tuck end box geometry", () => {
  it("places panels on the correct faces when closed", () => {
    const b = buildStructure("reverse-tuck-end", { L: 100, W: 60, H: 160 }) as FoldingBuild;
    const s = foldState(b, 1);
    const at = (id: string) =>
      b.panels
        .find((p) => p.id === id)!
        .polygon.map((p) => transformPoint(s.matrices.get(id)!, toFlat(p)));
    for (const q of at("front")) expect(q[2]).toBeCloseTo(s.max[2], 4);
    for (const q of at("back")) expect(q[2]).toBeCloseTo(s.min[2], 4);
    for (const q of at("right")) expect(q[0]).toBeCloseTo(s.max[0], 4);
    for (const q of at("left")) expect(q[0]).toBeCloseTo(s.min[0], 4);
    for (const q of at("top_lid")) expect(q[1]).toBeCloseTo(s.max[1], 4);
    for (const q of at("bottom_lid")) expect(q[1]).toBeCloseTo(s.min[1], 4);
  });

  it("tucks the top flap inside the front panel", () => {
    const b = buildStructure("reverse-tuck-end") as FoldingBuild;
    const s = foldState(b, 1);
    const tuck = b.panels.find((p) => p.id === "top_tuck")!;
    for (const p of tuck.polygon) {
      const q = transformPoint(s.matrices.get("top_tuck")!, toFlat(p));
      expect(q[2]).toBeLessThan(s.max[2]);
      expect(q[1]).toBeLessThanOrEqual(s.max[1] + 1e-6);
    }
  });
});

describe.each(surfaces.map((s) => [s.id]))("surface structure %s", (id) => {
  it("builds finite meshes with valid UVs for random sizes", () => {
    const def = getStructure(id);
    const keys = Object.keys(def.params);
    fc.assert(
      fc.property(
        fc.array(fc.double({ min: 0, max: 1, noNaN: true }), {
          minLength: keys.length,
          maxLength: keys.length,
        }),
        (ts) => {
          const params = Object.fromEntries(
            keys.map((k, i) => [
              k,
              def.params[k]!.min + (def.params[k]!.max - def.params[k]!.min) * ts[i]!,
            ]),
          );
          const b = buildStructure(id, params);
          if (b.kind !== "surface") throw new Error("expected surface");
          expect(b.artboard.width).toBeGreaterThan(0);
          expect(b.artboard.height).toBeGreaterThan(0);
          for (const part of b.parts) {
            for (const v of part.mesh.positions) expect(Number.isFinite(v)).toBe(true);
            for (const v of part.mesh.normals) expect(Number.isFinite(v)).toBe(true);
            if (part.role === "print") {
              for (const v of part.mesh.uvs) {
                expect(v).toBeGreaterThanOrEqual(-1e-6);
                expect(v).toBeLessThanOrEqual(1 + 1e-6);
              }
            }
          }
        },
      ),
      { numRuns: 25 },
    );
  });
});

describe("new box styles fold to the right places", () => {
  const pts = (b: FoldingBuild, id: string) => {
    const s = foldState(b, 1);
    return {
      s,
      p: b.panels
        .find((x) => x.id === id)!
        .polygon.map((q) => transformPoint(s.matrices.get(id)!, toFlat(q))),
    };
  };

  it("mailer: lid closes on top, tuck sits inside the front wall", () => {
    const b = buildStructure("mailer-box", { L: 250, W: 180, H: 70 }) as FoldingBuild;
    const { s, p: lid } = pts(b, "lid");
    for (const q of lid) expect(q[1]).toBeCloseTo(s.max[1], 3);
    const { p: front } = pts(b, "wall_front");
    for (const q of front) expect(q[2]).toBeCloseTo(s.max[2], 3);
    const { p: tuck } = pts(b, "lid_tuck");
    for (const q of tuck) expect(q[2]).toBeLessThan(s.max[2]);
  });

  it("gable: roof panels meet at the ridge and handles stand above it", () => {
    const b = buildStructure("gable-box", { L: 150, W: 90, H: 120, R: 40 }) as FoldingBuild;
    const { s, p: rf } = pts(b, "roof_front");
    const { p: rb } = pts(b, "roof_back");
    const ridgeF = rf.reduce((m, q) => (q[1] > m[1] ? q : m));
    const ridgeB = rb.reduce((m, q) => (q[1] > m[1] ? q : m));
    expect(ridgeF[2]).toBeCloseTo(ridgeB[2], 3);
    expect(ridgeF[1]).toBeCloseTo(ridgeB[1], 3);
    const { p: handle } = pts(b, "handle_front");
    expect(Math.max(...handle.map((q) => q[1]))).toBeCloseTo(s.max[1], 3);
    // Handle is vertical: all points share (almost) the same z.
    const zs = handle.map((q) => q[2]);
    expect(Math.max(...zs) - Math.min(...zs)).toBeLessThan(1e-6);
  });

  it("display: header is at the back and taller than the front wall", () => {
    const b = buildStructure("display-box", { L: 220, W: 160, H: 60, T: 220 }) as FoldingBuild;
    const { s, p: header } = pts(b, "header");
    for (const q of header) expect(q[2]).toBeCloseTo(s.min[2], 3);
    expect(Math.max(...header.map((q) => q[1]))).toBeCloseTo(s.max[1], 3);
    const { p: front } = pts(b, "wall_front");
    expect(Math.max(...front.map((q) => q[1])) - s.min[1]).toBeCloseTo(60, 3);
  });

  it("shipping box: major flaps meet in the middle of the top", () => {
    const b = buildStructure("shipping-box", { L: 300, W: 200, H: 150 }) as FoldingBuild;
    const { s, p: f } = pts(b, "top_flap_front");
    const { p: k } = pts(b, "top_flap_back");
    for (const q of [...f, ...k]) expect(q[1]).toBeCloseTo(s.max[1], 3);
    const mid = (s.max[2] + s.min[2]) / 2;
    expect(Math.min(...f.map((q) => q[2]))).toBeCloseTo(mid, 3);
    expect(Math.max(...k.map((q) => q[2]))).toBeCloseTo(mid, 3);
  });
});

describe("snap-lock bottom box (industry layout, measured from a production dieline)", () => {
  it("uses the glue | back+lid | left | front | right order and folds each panel to its face", () => {
    const b = buildStructure("snap-lock-bottom", { L: 104.5, W: 60, H: 103.5 }) as FoldingBuild;
    const x = (id: string) =>
      Math.min(...b.panels.find((p) => p.id === id)!.polygon.map((q) => q.x));
    expect(x("glue")).toBeLessThan(x("back"));
    expect(x("back")).toBeLessThan(x("left"));
    expect(x("left")).toBeLessThan(x("front"));
    expect(x("front")).toBeLessThan(x("right"));
    const s = foldState(b, 1);
    const at = (id: string) =>
      b.panels
        .find((p) => p.id === id)!
        .polygon.map((q) => transformPoint(s.matrices.get(id)!, toFlat(q)));
    for (const q of at("front")) expect(q[2]).toBeCloseTo(s.max[2], 3);
    for (const q of at("back")) expect(q[2]).toBeCloseTo(s.min[2], 3);
    for (const q of at("left")) expect(q[0]).toBeCloseTo(s.min[0], 1);
    for (const q of at("right")) expect(q[0]).toBeCloseTo(s.max[0], 1);
    for (const q of at("top_lid")) expect(q[1]).toBeCloseTo(s.max[1], 3);
    for (const q of at("bottom_back")) expect(q[1]).toBeCloseTo(s.min[1], 3);
  });

  it("matches the measured proportions of the reference artwork (printable area 329 × 227.7 mm)", () => {
    const b = buildStructure("snap-lock-bottom", { L: 104.5, W: 60, H: 103.5 });
    const r = printableBounds(b);
    expect(r.width).toBeCloseTo(329, 1);
    expect(r.height).toBeCloseTo(227.7, 1);
  });
});

describe("reverse tuck end, left glue (printer layout)", () => {
  it("uses the glue | back | left | front | right order with the top lid on the back", () => {
    const b = buildStructure("reverse-tuck-end-left-glue", {
      L: 105,
      W: 81,
      H: 105,
    }) as FoldingBuild;
    const x = (id: string) =>
      Math.min(...b.panels.find((p) => p.id === id)!.polygon.map((q) => q.x));
    expect(x("glue")).toBeLessThan(x("back"));
    expect(x("back")).toBeLessThan(x("left"));
    expect(x("left")).toBeLessThan(x("front"));
    expect(x("front")).toBeLessThan(x("right"));
    expect(x("top_lid")).toBeCloseTo(x("back"), 6);
    expect(x("bottom_lid")).toBeCloseTo(x("front"), 6);
    const s = foldState(b, 1);
    const at = (id: string) =>
      b.panels
        .find((p) => p.id === id)!
        .polygon.map((q) => transformPoint(s.matrices.get(id)!, toFlat(q)));
    for (const q of at("front")) expect(q[2]).toBeCloseTo(s.max[2], 3);
    for (const q of at("back")) expect(q[2]).toBeCloseTo(s.min[2], 3);
    for (const q of at("top_lid")) expect(q[1]).toBeCloseTo(s.max[1], 3);
    for (const q of at("bottom_lid")) expect(q[1]).toBeCloseTo(s.min[1], 3);
  });
});

describe("roll end mailer (FEFCO 0427)", () => {
  it("rolls each side wall over a rim and back down inside", () => {
    const b = buildStructure("roll-end-mailer", { L: 220, W: 200, H: 40 }) as FoldingBuild;
    const s = foldState(b, 1);
    const at = (id: string) =>
      b.panels
        .find((p) => p.id === id)!
        .polygon.map((q) => transformPoint(s.matrices.get(id)!, toFlat(q)));
    for (const q of at("wall_left")) expect(q[0]).toBeCloseTo(s.min[0], 3);
    for (const q of at("rim_left")) expect(q[1]).toBeCloseTo(s.max[1], 3);
    for (const q of at("inner_left")) expect(q[0]).toBeGreaterThan(s.min[0] + 1);
    for (const q of at("lid")) expect(q[1]).toBeCloseTo(s.max[1], 3);
    // Lid side flaps drop inside the inner walls.
    const innerX = Math.max(...at("inner_left").map((q) => q[0]));
    for (const q of at("lid_flap_left")) expect(q[0]).toBeGreaterThan(innerX);
  });
});

describe("tray lid", () => {
  it("has the tray's net but closes with the printed base on top", () => {
    const lid = buildStructure("tray-lid", { L: 150, W: 280, H: 50 }) as FoldingBuild;
    const tray = buildStructure("tray", { L: 150, W: 280, H: 50 }) as FoldingBuild;
    expect(lid.dieline).toEqual(tray.dieline);
    const baseY = (b: FoldingBuild) => {
      const s = foldState(b, 1);
      const ys = b.panels
        .find((p) => p.id === "base")!
        .polygon.map((q) => transformPoint(s.matrices.get("base")!, toFlat(q))[1]);
      return { y: ys[0]!, s };
    };
    const l = baseY(lid);
    expect(l.y).toBeCloseTo(l.s.max[1], 3);
    const t = baseY(tray);
    expect(t.y).toBeCloseTo(t.s.min[1], 3);
  });
});
