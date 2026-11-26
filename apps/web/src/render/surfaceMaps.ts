import { getSubstrate, type Material, type SurfaceDoc } from "@openpack3d/document";
import type { Artboard } from "@openpack3d/geometry";
import { Rect, StaticCanvas, type FabricObject } from "fabric";
import { layerToFabric } from "./fabricAdapter";

export interface SurfaceMaps {
  /** Final printed colour (sRGB). */
  color: HTMLCanvasElement;
  /** Roughness in G, metalness in B (three.js convention). Present when finishes are used. */
  rm: HTMLCanvasElement | null;
  /** Height map for emboss/deboss (128 = flat). */
  bump: HTMLCanvasElement | null;
  /** Mask for holographic foil (drives iridescence). */
  holo: HTMLCanvasElement | null;
  /** Pixels per millimetre used to render. */
  ppmm: number;
  /** Base PBR values used when no rm map is present. */
  roughness: number;
  metalness: number;
}

export interface RenderOptions {
  /** Pixels per mm. Defaults to fit `maxSize`. */
  ppmm?: number;
  maxSize?: number;
  /** Base colour of the unprinted substrate under the artwork. */
  baseColor: string;
  roughness: number;
  metalness: number;
  /**
   * Panel outlines (artboard mm) of the sheet this surface wraps. When given, each panel's
   * colours are extended a little past its cut line in the texture ("edge padding"), so texture
   * filtering never pulls unprinted board into the panel edges (light seams on the 3D model).
   */
  panels?: { x: number; y: number }[][];
}

const coatingRoughness = { matte: 0.15, satin: 0, gloss: -0.35 } as const;

/** PBR base values for a printable surface given the chosen material. */
export function printBase(material: Material, kind: "folding" | "surface") {
  const sub = getSubstrate(material.substrate);
  const labelOnGlass = kind === "surface" && (sub.transmission ?? 0) > 0;
  const plasticLabel = kind === "surface" && sub.id.startsWith("plastic");
  const baseColor = material.baseColor ?? (labelOnGlass || plasticLabel ? "#ffffff" : sub.color);
  const rough = labelOnGlass ? 0.6 : sub.roughness;
  // Ink over metal (cans, metallised board) keeps some sheen but must not turn colours black.
  const metal = labelOnGlass || plasticLabel ? 0 : sub.metalness * 0.35;
  return {
    baseColor,
    roughness: Math.min(1, Math.max(0.05, rough + coatingRoughness[material.coating])),
    metalness: metal,
  };
}

async function renderPass(
  surface: SurfaceDoc,
  artboard: Artboard,
  ppmm: number,
  background: string,
  filter: (finish: string) => boolean,
  mode: "color" | "mask",
  maskColor = "#ffffff",
): Promise<HTMLCanvasElement> {
  const w = Math.max(1, Math.round(artboard.width * ppmm));
  const h = Math.max(1, Math.round(artboard.height * ppmm));
  const el = document.createElement("canvas");
  const sc = new StaticCanvas(el, {
    width: w,
    height: h,
    enableRetinaScaling: false,
    renderOnAddRemove: false,
    backgroundColor: background,
  });
  sc.setViewportTransform([ppmm, 0, 0, ppmm, 0, 0]);
  if (mode === "color" && surface.background) {
    sc.add(
      new Rect({
        left: 0,
        top: 0,
        originX: "left",
        originY: "top",
        width: artboard.width,
        height: artboard.height,
        fill: surface.background,
        objectCaching: false,
      }),
    );
  }
  const objs = await Promise.all(
    surface.layers
      .filter((l) => l.visible && filter(l.finish))
      .map((l) => layerToFabric(l, { mode, maskColor }).catch(() => null)),
  );
  for (const o of objs) if (o) sc.add(o as FabricObject);
  sc.renderAll();
  const out = document.createElement("canvas");
  out.width = w;
  out.height = h;
  out.getContext("2d")!.drawImage(sc.getElement(), 0, 0);
  void sc.dispose();
  return out;
}

const isFoil = (f: string) => f.startsWith("foil-");

/**
 * Edge padding: repeats each panel's border pixels outwards (up to ~32 px) into the unprinted
 * area around it. Mipmapped, filtered sampling then only ever blends a panel's own colours at its
 * edges, instead of the board colour between panels, which shows as flickering light seams along
 * every edge and corner while the model moves.
 */
export function padEdges(
  canvas: HTMLCanvasElement,
  panels: { x: number; y: number }[][],
  ppmm: number,
  baseColor: string,
  reach = 32,
) {
  const { width: w, height: h } = canvas;
  const make = () => {
    const c = document.createElement("canvas");
    c.width = w;
    c.height = h;
    return c;
  };
  // Only the panels' own pixels.
  const inner = make();
  const ictx = inner.getContext("2d")!;
  ictx.beginPath();
  for (const poly of panels) {
    poly.forEach((p, i) =>
      i === 0 ? ictx.moveTo(p.x * ppmm, p.y * ppmm) : ictx.lineTo(p.x * ppmm, p.y * ppmm),
    );
    ictx.closePath();
  }
  ictx.save();
  ictx.clip("nonzero");
  ictx.drawImage(canvas, 0, 0);
  ictx.restore();
  // Dilate by doubling steps: each pass fills transparent pixels from 8 shifted copies.
  const pad = make();
  const pctx = pad.getContext("2d")!;
  pctx.drawImage(inner, 0, 0);
  const snap = make();
  const sctx = snap.getContext("2d")!;
  pctx.globalCompositeOperation = "destination-over";
  for (let r = 1; r < reach; r *= 2) {
    sctx.clearRect(0, 0, w, h);
    sctx.drawImage(pad, 0, 0);
    for (const [dx, dy] of [
      [1, 0],
      [-1, 0],
      [0, 1],
      [0, -1],
      [1, 1],
      [1, -1],
      [-1, 1],
      [-1, -1],
    ] as const)
      pctx.drawImage(snap, dx * r, dy * r);
  }
  // Anything still empty (far from every panel) is plain board.
  pctx.fillStyle = baseColor;
  pctx.fillRect(0, 0, w, h);
  const ctx = canvas.getContext("2d")!;
  ctx.clearRect(0, 0, w, h);
  ctx.drawImage(pad, 0, 0);
}

export function chooseTextureScale(artboard: Artboard, maxSize: number): number {
  return Math.min(16, maxSize / Math.max(artboard.width, artboard.height));
}

/** Renders the colour map and (if needed) finish maps for a surface. */
export async function renderSurfaceMaps(
  surface: SurfaceDoc,
  artboard: Artboard,
  opts: RenderOptions,
): Promise<SurfaceMaps> {
  if (typeof document !== "undefined" && document.fonts) await document.fonts.ready;
  const ppmm = opts.ppmm ?? chooseTextureScale(artboard, opts.maxSize ?? 4096);
  const color = await renderPass(surface, artboard, ppmm, opts.baseColor, () => true, "color");
  if (opts.panels?.length) padEdges(color, opts.panels, ppmm, opts.baseColor);
  const finishes = new Set(
    surface.layers.filter((l) => l.visible && l.finish !== "none").map((l) => l.finish),
  );
  let rm: HTMLCanvasElement | null = null;
  let bump: HTMLCanvasElement | null = null;
  let holo: HTMLCanvasElement | null = null;

  const needsRm = [...finishes].some((f) => isFoil(f) || f === "spot-uv");
  if (needsRm) {
    // Coarser masks are fine for roughness/metalness.
    const mppmm = Math.min(ppmm, 2048 / Math.max(artboard.width, artboard.height));
    const foil = [...finishes].some(isFoil)
      ? await renderPass(surface, artboard, mppmm, "#000000", isFoil, "mask")
      : null;
    const spot = finishes.has("spot-uv")
      ? await renderPass(surface, artboard, mppmm, "#000000", (f) => f === "spot-uv", "mask")
      : null;
    const ref = (foil ?? spot)!;
    rm = document.createElement("canvas");
    rm.width = ref.width;
    rm.height = ref.height;
    const ctx = rm.getContext("2d")!;
    const out = ctx.createImageData(rm.width, rm.height);
    const fd = foil?.getContext("2d")!.getImageData(0, 0, ref.width, ref.height).data;
    const sd = spot?.getContext("2d")!.getImageData(0, 0, ref.width, ref.height).data;
    const baseR = opts.roughness * 255;
    const baseM = opts.metalness * 255;
    for (let i = 0; i < out.data.length; i += 4) {
      const f = fd ? fd[i]! / 255 : 0;
      const s = sd ? sd[i]! / 255 : 0;
      let r = baseR;
      r = r * (1 - s) + 0.06 * 255 * s;
      r = r * (1 - f) + 0.22 * 255 * f;
      out.data[i] = 255;
      out.data[i + 1] = r;
      out.data[i + 2] = baseM * (1 - f) + 255 * f;
      out.data[i + 3] = 255;
    }
    ctx.putImageData(out, 0, 0);
    if (finishes.has("foil-holo")) {
      holo = await renderPass(
        surface,
        artboard,
        mppmm,
        "#000000",
        (f) => f === "foil-holo",
        "mask",
      );
    }
  }
  if (finishes.has("emboss") || finishes.has("deboss")) {
    const bppmm = Math.min(ppmm, 3072 / Math.max(artboard.width, artboard.height));
    const up = finishes.has("emboss")
      ? await renderPass(
          surface,
          artboard,
          bppmm,
          "#808080",
          (f) => f === "emboss",
          "mask",
          "#ffffff",
        )
      : null;
    const down = finishes.has("deboss")
      ? await renderPass(
          surface,
          artboard,
          bppmm,
          "#808080",
          (f) => f === "deboss",
          "mask",
          "#000000",
        )
      : null;
    bump = up ?? down;
    if (up && down) {
      // Composite deboss on top of emboss: draw only non-grey pixels.
      const ctx = up.getContext("2d")!;
      const a = ctx.getImageData(0, 0, up.width, up.height);
      const b = down.getContext("2d")!.getImageData(0, 0, up.width, up.height).data;
      for (let i = 0; i < a.data.length; i += 4)
        if (b[i]! < 120) a.data[i] = a.data[i + 1] = a.data[i + 2] = b[i]!;
      ctx.putImageData(a, 0, 0);
      bump = up;
    }
    // Soften edges so the bump reads as a pressed shape, not a cliff.
    if (bump) {
      const blurred = document.createElement("canvas");
      blurred.width = bump.width;
      blurred.height = bump.height;
      const bctx = blurred.getContext("2d")!;
      bctx.filter = `blur(${Math.max(1, bppmm * 0.25)}px)`;
      bctx.drawImage(bump, 0, 0);
      bump = blurred;
    }
  }
  return { color, rm, bump, holo, ppmm, roughness: opts.roughness, metalness: opts.metalness };
}

/** Colour artwork for print output (transparent where unprinted). */
export function renderPrintArtwork(surface: SurfaceDoc, artboard: Artboard, ppmm: number) {
  return renderPass(surface, artboard, ppmm, "rgba(0,0,0,0)", () => true, "color");
}

/** A finish plate (foil / spot UV / emboss) as solid black on white, as printers expect. */
export function renderFinishPlate(
  surface: SurfaceDoc,
  artboard: Artboard,
  ppmm: number,
  finishes: string[],
) {
  return renderPass(
    surface,
    artboard,
    ppmm,
    "#ffffff",
    (f) => finishes.includes(f),
    "mask",
    "#000000",
  );
}
