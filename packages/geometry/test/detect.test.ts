import { describe, expect, it } from "vitest";
import {
  buildStructure,
  detectStructure,
  fitAbsolute,
  getStructure,
  rotateMask,
  scaleDetection,
  structureMask,
  structures,
  variantBounds,
  type DetectionVariant,
  type Mask,
} from "../src";

const folding = structures
  .filter((s) => buildStructure(s.id).kind === "folding" && s.id !== "sleeve")
  .map((s) => s.id);

/** Synthetic "artwork": the exact silhouette of a structure at some size, as a designer would export it. */
function artworkOf(
  id: string,
  params: Record<string, number>,
  variant: DetectionVariant,
  px = 800,
): Mask {
  const b = buildStructure(id, params);
  const r = variantBounds(b, variant);
  return structureMask(b, variant, { width: px, height: Math.round((px * r.height) / r.width) });
}

const ratio = (p: Record<string, number>, k: string) => p[k]! / p.W!;

/** Structures whose flat nets are identical (they only differ in how they close). */
const SAME_NET: Record<string, string[]> = { tray: ["tray-lid"], "tray-lid": ["tray"] };
const sameNet = (a: string, b: string) => a === b || (SAME_NET[a]?.includes(b) ?? false);

describe("box style detection", () => {
  it.each(folding)(
    "recognises %s at non-default proportions, with or without the glue flap",
    (id) => {
      const def = getStructure(id);
      // Push every free size parameter 20 % away from its default (within range).
      const params = Object.fromEntries(
        Object.entries(def.params).map(([k, s]) => [
          k,
          k === "t"
            ? s.default
            : Math.min(s.max, Math.max(s.min, s.default * (k === "W" ? 1 : 1.2))),
        ]),
      );
      // A shipping box without its glue flap is (almost) a plain rectangle; it is detected via the glue flap and slots.
      for (const variant of id === "shipping-box"
        ? (["full"] as const)
        : (["printable", "full"] as const)) {
        const results = detectStructure(artworkOf(id, params, variant));
        const top = results[0]!;
        expect(
          top.structureId,
          `${variant}: got ${results
            .slice(0, 3)
            .map((r) => `${r.structureId} ${r.score.toFixed(3)}`)
            .join(", ")}`,
        ).toSatisfy((got: string) => sameNet(got, id));
        expect(top.score).toBeGreaterThan(0.95);
        // Second best must be clearly worse, so the choice is not a coin flip.
        // (A display box whose header equals its front height *is* a tray, so that pair may tie.)
        const rival = results.find((r) => !sameNet(r.structureId, id));
        const tiesWithDisplay =
          (id === "tray" || id === "tray-lid") && rival?.structureId === "display-box";
        if (rival && !tiesWithDisplay) {
          expect(top.score - rival.score).toBeGreaterThan(0.015);
        }
        // Proportions within 1 % (gable: 1.5 %, its handle/roof trade-off makes the optimum flatter).
        const tol = id === "gable-box" ? 0.015 : 0.01;
        for (const k of ["L", "H"])
          if (k in params)
            expect(Math.abs(ratio(top.params, k) / ratio(params, k) - 1)).toBeLessThan(tol);
      }
    },
    60_000,
  );

  it("converts proportions to real dimensions when the physical width is known", () => {
    const params = { L: 104.5, W: 60, H: 103.5, t: 0.45 };
    const results = detectStructure(artworkOf("snap-lock-bottom", params, "printable"), {
      only: ["snap-lock-bottom"],
    });
    const scaled = scaleDetection(results[0]!, 329);
    expect(scaled.estimated).toBe(false);
    expect(scaled.params.L).toBeCloseTo(104.5, 0);
    expect(scaled.params.W).toBeCloseTo(60, 0);
    expect(scaled.params.H).toBeCloseTo(103.5, 0);
  });
});

describe("unknown shapes", () => {
  it("does not confidently match a shape that is not one of our box styles", () => {
    // An L-shaped "dieline" (no structure produces this).
    const w = 400,
      h = 300;
    const data = new Uint8Array(w * h);
    for (let y = 0; y < h; y++)
      for (let x = 0; x < w; x++) if (x < 120 || y > 200) data[y * w + x] = 1;
    const top = detectStructure({ width: w, height: h, data })[0]!;
    expect(top.score).toBeLessThan(0.9);
  }, 60_000);

  it("does not confidently match an ellipse (e.g. a round label)", () => {
    const w = 400,
      h = 260;
    const data = new Uint8Array(w * h);
    for (let y = 0; y < h; y++)
      for (let x = 0; x < w; x++)
        if (((x - 200) / 200) ** 2 + ((y - 130) / 130) ** 2 <= 1) data[y * w + x] = 1;
    expect(detectStructure({ width: w, height: h, data })[0]!.score).toBeLessThan(0.9);
  }, 60_000);
});

describe("absolute size fit", () => {
  it.each([
    ["reverse-tuck-end", { L: 70, W: 40, H: 180, t: 0.4 }],
    ["mailer-box", { L: 280, W: 200, H: 90, t: 1.5 }],
  ] as const)(
    "recovers the real size of %s from a file with a physical width",
    (id, params) => {
      const b = buildStructure(id, params);
      const r = variantBounds(b, "printable");
      const mask = structureMask(b, "printable", { width: 800 });
      const det = detectStructure(mask, { only: [id] })[0]!;
      const fitted = fitAbsolute(det, mask, r.width).params;
      for (const k of ["L", "W", "H"] as const)
        expect(Math.abs(fitted[k]! / params[k] - 1), k).toBeLessThan(0.015);
    },
    60_000,
  );
});

describe("printer-style artwork", () => {
  it("recognises artwork that only prints the faces and lids (no tuck or dust flaps)", () => {
    const params = { L: 110, W: 35, H: 151, t: 0.4 };
    const results = detectStructure(artworkOf("reverse-tuck-end-left-glue", params, "faces"));
    expect(results[0]!.structureId).toBe("reverse-tuck-end-left-glue");
    expect(results[0]!.variant).toBe("faces");
    expect(results[0]!.score).toBeGreaterThan(0.97);
    for (const k of ["L", "H"])
      expect(
        Math.abs(ratio(results[0]!.params, k) / ratio(params, k) - 1),
        `${k}: ${JSON.stringify(results[0]!.params)}`,
        // Thin side panels are only ~100 px wide here, so proportions settle within ~2 %; the
        // absolute fit on real files (physical width known) tightens this further.
      ).toBeLessThan(0.025);
  }, 60_000);

  it("recognises flaps painted as plain rectangles of background colour", () => {
    const params = { L: 120, W: 45, H: 120, T: 20, t: 0.45 };
    const results = detectStructure(artworkOf("snap-lock-bottom", params, "blocks"));
    expect(results[0]!.structureId).toBe("snap-lock-bottom");
    expect(results[0]!.variant).toBe("blocks");
    expect(results[0]!.score).toBeGreaterThan(0.97);
  }, 60_000);

  it("rotates masks by quarter turns", () => {
    const m: Mask = { width: 3, height: 2, data: new Uint8Array([1, 0, 0, 0, 0, 1]) };
    expect(Array.from(rotateMask(m, 1).data)).toEqual([0, 1, 0, 0, 1, 0]);
    expect(rotateMask(m, 1).width).toBe(2);
    expect(Array.from(rotateMask(m, 2).data)).toEqual([1, 0, 0, 0, 0, 1]);
    expect(rotateMask(rotateMask(m, 1), 3)).toEqual(m);
  });

  it("finds a dieline laid out sideways once the sheet is turned upright", () => {
    const params = { L: 50, W: 25, H: 115, t: 0.4 };
    const upright = artworkOf("reverse-tuck-end-left-glue", params, "printable", 600);
    const sideways = rotateMask(upright, 3);
    const back = detectStructure(rotateMask(sideways, 1))[0]!;
    expect(back.structureId).toBe("reverse-tuck-end-left-glue");
    expect(back.score).toBeGreaterThan(0.97);
  }, 60_000);
});
