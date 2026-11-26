import { describe, expect, it } from "vitest";
import {
  buildStructure,
  foldState,
  panelMesh,
  structures,
  transformPoint,
  type FoldingBuild,
} from "../src";
import { coplanarFights } from "./support/coplanar";

const folding = structures.filter((s) => buildStructure(s.id).kind === "folding").map((s) => s.id);

describe("render quality of the closed pack", () => {
  it.each(folding)("%s: no two printed surfaces share a plane (no z-fighting flicker)", (id) => {
    for (const params of [{}, { t: 1.2 }]) {
      const b = buildStructure(id, params) as FoldingBuild;
      // Raw edges (group 2) are depth-biased behind prints in the viewer, so only
      // print-against-print ties can flicker.
      const fights = coplanarFights(b).filter((f) => f.groups[0] !== 2 && f.groups[1] !== 2);
      expect(fights.map((f) => `${f.a}/${f.b} [${f.groups}] ${f.area.toFixed(1)} mm²`)).toEqual([]);
    }
  });

  it.each(folding)("%s: creases are mitred, so no raw edge lies on a neighbouring print", (id) => {
    const b = buildStructure(id) as FoldingBuild;
    const hinged = new Set(b.panels.filter((p) => p.hinge).flatMap((p) => [p.id, p.parent!]));
    const pairs = new Set(
      b.panels.filter((p) => p.hinge).map((p) => [p.id, p.parent!].sort().join("|")),
    );
    // Edge-vs-print overlaps between a panel and the panel it is hinged to would mean the
    // crease is not mitred (the old overlapping-slab corners).
    const atCreases = coplanarFights(b).filter(
      (f) =>
        (f.groups[0] === 2) !== (f.groups[1] === 2) &&
        pairs.has([f.a, f.b].sort().join("|")) &&
        hinged.has(f.a),
    );
    expect(atCreases.map((f) => `${f.a}/${f.b} [${f.groups}] ${f.area.toFixed(1)}`)).toEqual([]);
  });

  it("meets in a clean 45° mitre at a box corner", () => {
    const b = buildStructure("reverse-tuck-end", { L: 100, W: 60, H: 160, t: 1 }) as FoldingBuild;
    const s = foldState(b, 1);
    const inside = (id: string) => {
      const p = b.panels.find((q) => q.id === id)!;
      const m = panelMesh(b, p);
      const g = m.groups.find((x) => x.materialIndex === 1)!;
      const pts = [];
      for (let k = g.start; k < g.start + g.count; k++) {
        const i = m.indices[k]!;
        pts.push(
          transformPoint(s.matrices.get(id)!, [
            m.positions[i * 3]!,
            m.positions[i * 3 + 1]!,
            m.positions[i * 3 + 2]!,
          ]),
        );
      }
      return pts;
    };
    // The front's inside face stops one board thickness short of the right side's outer face…
    const frontMaxX = Math.max(...inside("front").map((q) => q[0]));
    expect(frontMaxX).toBeCloseTo(s.max[0] - 1, 3);
    // …and the right side's inside face stops one thickness short of the front's outer face.
    const rightMaxZ = Math.max(...inside("right").map((q) => q[2]));
    expect(rightMaxZ).toBeCloseTo(s.max[2] - 1, 3);
  });
});
