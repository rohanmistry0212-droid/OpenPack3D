import { z } from "zod";

export const SCHEMA_VERSION = 1;

export const FinishSchema = z.enum([
  "none",
  "foil-gold",
  "foil-silver",
  "foil-rose",
  "foil-holo",
  "spot-uv",
  "emboss",
  "deboss",
]);
export type Finish = z.infer<typeof FinishSchema>;

export const FitSchema = z.enum(["scale", "stretch", "fixed"]);
export type Fit = z.infer<typeof FitSchema>;

/** Panel-relative anchor. `panelId: "*"` anchors to the whole dieline (sheet). */
export const AnchorSchema = z.object({
  panelId: z.string(),
  /** Layer centre relative to the panel bounding box (0..1, may exceed for overhang). */
  u: z.number(),
  v: z.number(),
  /** Layer size relative to the panel bounding box. */
  sw: z.number(),
  sh: z.number(),
});
export type Anchor = z.infer<typeof AnchorSchema>;

const LayerBase = z.object({
  id: z.string(),
  name: z.string().default("Layer"),
  visible: z.boolean().default(true),
  locked: z.boolean().default(false),
  /** Centre position on the artboard (mm). */
  x: z.number(),
  y: z.number(),
  width: z.number().positive(),
  height: z.number().positive(),
  rotation: z.number().default(0),
  opacity: z.number().min(0).max(1).default(1),
  flipX: z.boolean().default(false),
  flipY: z.boolean().default(false),
  anchor: AnchorSchema.nullable().default(null),
  /** Pin the anchor to the whole sheet instead of auto-detecting the panel. */
  sheetAnchored: z.boolean().default(false),
  fit: FitSchema.default("scale"),
  finish: FinishSchema.default("none"),
});

export const ImageLayerSchema = LayerBase.extend({
  type: z.literal("image"),
  /** Asset reference: `asset:<sha256>` or a data/http URL. */
  src: z.string(),
  naturalWidth: z.number().positive(),
  naturalHeight: z.number().positive(),
  /** Normalised source crop (0..1). */
  crop: z
    .object({ x: z.number(), y: z.number(), w: z.number(), h: z.number() })
    .nullable()
    .default(null),
  /** Original source file name and format, for preflight messages. */
  sourceName: z.string().optional(),
});

export const TextLayerSchema = LayerBase.extend({
  type: z.literal("text"),
  text: z.string(),
  fontFamily: z.string().default("Inter"),
  /** Font size in mm (1 pt ≈ 0.3528 mm). */
  fontSize: z.number().positive(),
  fontWeight: z.union([z.number(), z.string()]).default(400),
  fontStyle: z.enum(["normal", "italic"]).default("normal"),
  fill: z.string().default("#111111"),
  align: z.enum(["left", "center", "right"]).default("center"),
  lineHeight: z.number().default(1.2),
  letterSpacing: z.number().default(0),
});

export const ShapeLayerSchema = LayerBase.extend({
  type: z.literal("shape"),
  shape: z.enum(["rect", "ellipse", "triangle", "line"]),
  fill: z.string().default("#7c3aed"),
  stroke: z.string().nullable().default(null),
  strokeWidth: z.number().default(0),
  cornerRadius: z.number().default(0),
});

export const VectorLayerSchema = LayerBase.extend({
  type: z.literal("svg"),
  /** Raw SVG markup (sanitised on import). */
  svg: z.string(),
  sourceName: z.string().optional(),
});

export const CodeLayerSchema = LayerBase.extend({
  type: z.literal("code"),
  format: z.enum(["qr", "ean13", "upca", "code128"]),
  value: z.string(),
  fill: z.string().default("#000000"),
  background: z.string().default("#ffffff"),
});

export const LayerSchema = z.discriminatedUnion("type", [
  ImageLayerSchema,
  TextLayerSchema,
  ShapeLayerSchema,
  VectorLayerSchema,
  CodeLayerSchema,
]);
export type Layer = z.infer<typeof LayerSchema>;
export type ImageLayer = z.infer<typeof ImageLayerSchema>;
export type TextLayer = z.infer<typeof TextLayerSchema>;
export type ShapeLayer = z.infer<typeof ShapeLayerSchema>;
export type VectorLayer = z.infer<typeof VectorLayerSchema>;
export type CodeLayer = z.infer<typeof CodeLayerSchema>;
export type LayerType = Layer["type"];

export const SurfaceDocSchema = z.object({
  /** Solid colour printed over the whole sheet (below all layers). */
  background: z.string().nullable().default(null),
  layers: z.array(LayerSchema).default([]),
});
export type SurfaceDoc = z.infer<typeof SurfaceDocSchema>;

export const MaterialSchema = z.object({
  /** Substrate preset id (see `materials`). */
  substrate: z.string().default("sbs-white"),
  /** Overall coating. */
  coating: z.enum(["matte", "satin", "gloss"]).default("satin"),
  /** Base colour of the unprinted substrate / film / plastic. */
  baseColor: z.string().nullable().default(null),
});
export type Material = z.infer<typeof MaterialSchema>;

export const SceneSchema = z.object({
  background: z.string().default("#eef0f3"),
  transparent: z.boolean().default(false),
  lighting: z.enum(["studio", "soft", "warm", "dramatic", "outdoor"]).default("studio"),
  shadow: z.boolean().default(true),
  fold: z.number().min(0).max(1).default(1),
  /** Camera spherical position (radians) and distance multiplier. */
  camera: z
    .object({ azimuth: z.number(), polar: z.number(), distance: z.number() })
    .default({ azimuth: -0.6, polar: 1.15, distance: 1 }),
  showDimensions: z.boolean().default(false),
});
export type Scene = z.infer<typeof SceneSchema>;

export const ProjectDocumentSchema = z.object({
  schemaVersion: z.literal(SCHEMA_VERSION),
  name: z.string().min(1).max(200),
  structure: z.object({ id: z.string(), params: z.record(z.string(), z.number()) }),
  units: z.enum(["mm", "cm", "in"]).default("mm"),
  material: MaterialSchema.default({ substrate: "sbs-white", coating: "satin", baseColor: null }),
  outside: SurfaceDocSchema.default({ background: null, layers: [] }),
  inside: SurfaceDocSchema.default({ background: null, layers: [] }),
  scene: SceneSchema.default({
    background: "#eef0f3",
    transparent: false,
    lighting: "studio",
    shadow: true,
    fold: 1,
    camera: { azimuth: -0.6, polar: 1.15, distance: 1 },
    showDimensions: false,
  }),
});
export type ProjectDocument = z.infer<typeof ProjectDocumentSchema>;
export type SurfaceSide = "outside" | "inside";
