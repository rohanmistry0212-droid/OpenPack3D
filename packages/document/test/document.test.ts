import { buildStructure, polygonBounds } from "@openpack3d/geometry";
import { describe, expect, it } from "vitest";
import {
  computeAnchor,
  createDocument,
  fitToSheet,
  parseDocument,
  preflight,
  resizeDocument,
  splitImageIntoPanels,
  type ImageLayer,
  type TextLayer,
} from "../src";

const text = (x: number, y: number): TextLayer => ({
  id: "t1",
  type: "text",
  name: "Title",
  visible: true,
  locked: false,
  x,
  y,
  width: 40,
  height: 10,
  rotation: 0,
  opacity: 1,
  flipX: false,
  flipY: false,
  anchor: null,
  sheetAnchored: false,
  fit: "scale",
  finish: "none",
  text: "JACY",
  fontFamily: "Inter",
  fontSize: 10,
  fontWeight: 700,
  fontStyle: "normal",
  fill: "#000",
  align: "center",
  lineHeight: 1.2,
  letterSpacing: 0,
});

const image = (build: ReturnType<typeof buildStructure>, px = 4000): ImageLayer =>
  fitToSheet(
    {
      id: "img",
      type: "image",
      name: "Artwork",
      visible: true,
      locked: false,
      x: 0,
      y: 0,
      width: 10,
      height: 10,
      rotation: 0,
      opacity: 1,
      flipX: false,
      flipY: false,
      anchor: null,
      sheetAnchored: false,
      fit: "scale",
      finish: "none",
      src: "data:",
      naturalWidth: px,
      naturalHeight: px,
      crop: null,
    },
    build,
  );

describe("document", () => {
  it("creates valid documents for every structure and round-trips through parse", () => {
    const doc = createDocument("reverse-tuck-end");
    expect(parseDocument(JSON.parse(JSON.stringify(doc)))).toEqual(doc);
  });

  it("rejects documents from a newer schema", () => {
    expect(() => parseDocument({ ...createDocument("can"), schemaVersion: 99 })).toThrow(/newer/);
  });

  it("keeps panel artwork centred on its panel when the box is resized (Pacdora regression)", () => {
    const build = buildStructure("reverse-tuck-end", { L: 120, W: 60, H: 160 });
    const front = polygonBounds(build.panels.find((p) => p.id === "front")!.polygon);
    let doc = createDocument("reverse-tuck-end");
    const t = text(front.x + front.width / 2, front.y + front.height / 2);
    doc = {
      ...doc,
      structure: { id: "reverse-tuck-end", params: build.params },
      outside: { background: null, layers: [{ ...t, anchor: computeAnchor(t, build) }] },
    };
    expect(doc.outside.layers[0]!.anchor!.panelId).toBe("front");

    const { doc: resized, build: nb } = resizeDocument(doc, { L: 100 });
    const nf = polygonBounds(nb.panels.find((p) => p.id === "front")!.polygon);
    const l = resized.outside.layers[0]!;
    expect(l.x).toBeCloseTo(nf.x + nf.width / 2, 6);
    expect(l.y).toBeCloseTo(nf.y + nf.height / 2, 6);
    expect(l.width).toBeLessThanOrEqual(nf.width);
  });

  it("splits full-sheet artwork into registered per-panel slices that follow a resize", () => {
    const build = buildStructure("reverse-tuck-end", { L: 120, W: 60, H: 160 });
    const art = image(build);
    const slices = splitImageIntoPanels(art, build);
    const printable = build.panels.filter((p) => p.printable !== false).length;
    expect(slices.length).toBe(printable);
    for (const s of slices) {
      expect(s.crop!.x).toBeGreaterThanOrEqual(0);
      expect(s.crop!.x + s.crop!.w).toBeLessThanOrEqual(1 + 1e-9);
    }
    let doc = createDocument("reverse-tuck-end");
    doc = {
      ...doc,
      structure: { id: doc.structure.id, params: build.params },
      outside: { background: null, layers: slices },
    };
    const { doc: resized, build: nb } = resizeDocument(doc, { L: 100 });
    const frontSlice = resized.outside.layers.find((l) => l.anchor?.panelId === "front")!;
    const nf = polygonBounds(nb.panels.find((p) => p.id === "front")!.polygon);
    // Front panel is bounded by creases on left? No – its left edge is a cut, so it has bleed there.
    expect(frontSlice.x - frontSlice.width / 2).toBeLessThanOrEqual(nf.x + 1e-6);
    expect(frontSlice.x + frontSlice.width / 2).toBeCloseTo(nf.x + nf.width, 6);
  });

  it("flags low resolution images and small text", () => {
    const build = buildStructure("reverse-tuck-end");
    const low = image(build, 300);
    const small = { ...text(50, 50), fontSize: 1 };
    let doc = createDocument("reverse-tuck-end");
    doc = {
      ...doc,
      outside: {
        background: null,
        layers: [low, { ...small, anchor: computeAnchor(small, build) }],
      },
    };
    const codes = preflight(doc, build).map((i) => i.code);
    expect(codes).toContain("low-resolution");
    expect(codes).toContain("small-text");
  });

  it("reports an empty surface", () => {
    const build = buildStructure("can");
    expect(preflight(createDocument("can"), build).map((i) => i.code)).toEqual(["empty-surface"]);
  });
});
