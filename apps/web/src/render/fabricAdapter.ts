import type { Finish, Layer } from "@openpack3d/document";
import {
  Ellipse,
  FabricImage,
  FabricObject,
  Group,
  Rect,
  Textbox,
  Triangle,
  filters,
  loadSVGFromString,
  util,
} from "fabric";
import { codeToSvg } from "../lib/codes";
import { loadImage } from "../lib/files";
import { ensureFont } from "../lib/fonts";

/** Units: one fabric unit = one millimetre on the artboard. */

export const FOIL_COLORS: Partial<Record<Finish, string>> = {
  "foil-gold": "#d8b25a",
  "foil-silver": "#d9dce1",
  "foil-rose": "#e0a990",
  "foil-holo": "#dfe3ee",
};

export type RenderMode = "color" | "mask";

const imageCache = new Map<string, Promise<HTMLImageElement>>();
export function cachedImage(src: string) {
  let p = imageCache.get(src);
  if (!p) {
    p = loadImage(src);
    imageCache.set(src, p);
    p.catch(() => imageCache.delete(src));
  }
  return p;
}

const svgCache = new Map<string, Promise<FabricObject>>();
async function svgObject(markup: string): Promise<FabricObject> {
  let p = svgCache.get(markup);
  if (!p) {
    p = loadSVGFromString(markup).then(({ objects, options }) => {
      const valid = objects.filter((o): o is FabricObject => !!o);
      return util.groupSVGElements(valid, options) as FabricObject;
    });
    svgCache.set(markup, p);
    p.catch(() => svgCache.delete(markup));
  }
  const base = await p;
  return base.clone();
}

function applyMaskFill(obj: FabricObject, color: string) {
  if (obj instanceof Group) {
    obj.getObjects().forEach((o) => applyMaskFill(o, color));
    return;
  }
  if (obj.fill && obj.fill !== "none" && obj.fill !== "transparent") obj.set({ fill: color });
  if (obj.stroke && obj.stroke !== "none") obj.set({ stroke: color });
}

interface ToFabricOptions {
  mode?: RenderMode;
  /** Fill colour used in mask mode. */
  maskColor?: string;
}

/** Creates a fabric object for a layer. Geometry is centred with origin = center. */
export async function layerToFabric(
  layer: Layer,
  opts: ToFabricOptions = {},
): Promise<FabricObject | null> {
  const mode = opts.mode ?? "color";
  const foil = FOIL_COLORS[layer.finish];
  const forced = mode === "mask" ? (opts.maskColor ?? "#ffffff") : foil;
  const common = {
    left: layer.x,
    top: layer.y,
    originX: "center" as const,
    originY: "center" as const,
    angle: layer.rotation,
    flipX: layer.flipX,
    flipY: layer.flipY,
    opacity: mode === "mask" ? 1 : layer.opacity,
    visible: layer.visible,
    selectable: !layer.locked,
    evented: !layer.locked,
    lockMovementX: layer.locked,
    lockMovementY: layer.locked,
  };
  let obj: FabricObject | null = null;
  switch (layer.type) {
    case "image": {
      const img = await cachedImage(layer.src);
      const crop = layer.crop ?? { x: 0, y: 0, w: 1, h: 1 };
      const cw = Math.max(1, crop.w * img.naturalWidth);
      const ch = Math.max(1, crop.h * img.naturalHeight);
      const fi = new FabricImage(img, {
        ...common,
        cropX: crop.x * img.naturalWidth,
        cropY: crop.y * img.naturalHeight,
        width: cw,
        height: ch,
        scaleX: layer.width / cw,
        scaleY: layer.height / ch,
      });
      if (forced) {
        fi.filters = [new filters.BlendColor({ color: forced, mode: "tint", alpha: 1 })];
        fi.applyFilters();
      }
      obj = fi;
      break;
    }
    case "text": {
      await ensureFont(layer.fontFamily, layer.fontWeight);
      const tb = new Textbox(layer.text, {
        ...common,
        width: layer.width,
        fontSize: layer.fontSize,
        fontFamily: layer.fontFamily,
        fontWeight: layer.fontWeight,
        fontStyle: layer.fontStyle,
        fill: forced ?? layer.fill,
        textAlign: layer.align,
        lineHeight: layer.lineHeight,
        charSpacing: layer.letterSpacing * 10,
        splitByGrapheme: false,
      });
      obj = tb;
      break;
    }
    case "shape": {
      const fill = forced ?? layer.fill;
      const stroke = mode === "mask" ? null : layer.stroke;
      const shapeOpts = {
        ...common,
        fill,
        stroke: stroke ?? undefined,
        strokeWidth: stroke ? layer.strokeWidth : 0,
        strokeUniform: true,
      };
      if (layer.shape === "ellipse")
        obj = new Ellipse({ ...shapeOpts, rx: layer.width / 2, ry: layer.height / 2 });
      else if (layer.shape === "triangle")
        obj = new Triangle({ ...shapeOpts, width: layer.width, height: layer.height });
      else
        obj = new Rect({
          ...shapeOpts,
          width: layer.width,
          height: layer.height,
          rx: layer.cornerRadius,
          ry: layer.cornerRadius,
        });
      break;
    }
    case "svg":
    case "code": {
      const markup = layer.type === "svg" ? layer.svg : await codeToSvg(layer);
      const g = await svgObject(markup);
      const w = g.width || 1;
      const h = g.height || 1;
      g.set({ ...common, scaleX: layer.width / w, scaleY: layer.height / h });
      if (forced) applyMaskFill(g, forced);
      obj = g;
      break;
    }
  }
  if (obj) (obj as FabricObject & { layerId?: string }).layerId = layer.id;
  return obj;
}

export const layerIdOf = (o: FabricObject) => (o as FabricObject & { layerId?: string }).layerId;

/**
 * Reads the transform of a fabric object back into layer geometry (mm). For text the scale is
 * folded into font size and box width so text stays crisp.
 */
export function fabricToPatch(obj: FabricObject, layer: Layer): Partial<Layer> {
  const center = obj.getCenterPoint();
  const sx = obj.scaleX ?? 1;
  const sy = obj.scaleY ?? 1;
  const base = {
    x: center.x,
    y: center.y,
    rotation: (((obj.angle ?? 0) % 360) + 360) % 360,
    flipX: !!obj.flipX,
    flipY: !!obj.flipY,
  };
  if (layer.type === "text" && obj instanceof Textbox) {
    const fontSize = layer.fontSize * sy;
    return {
      ...base,
      width: obj.width * sx,
      height: Math.max(1, obj.height * sy),
      fontSize,
      text: obj.text ?? layer.text,
    };
  }
  if (layer.type === "shape" && obj instanceof Ellipse) {
    return { ...base, width: obj.rx * 2 * sx, height: obj.ry * 2 * sy };
  }
  return {
    ...base,
    width: Math.max(0.1, (obj.width ?? 1) * sx),
    height: Math.max(0.1, (obj.height ?? 1) * sy),
  };
}
