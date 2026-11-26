/**
 * Core types for the OpenPack3D geometry kernel.
 *
 * Coordinate conventions
 * - All lengths are millimetres.
 * - "Artboard" / dieline space is 2D, origin top-left, +x right, +y DOWN (same as SVG/canvas).
 * - "Flat" 3D space is the artboard laid on the XY plane: (x, -y, 0). The printed OUTSIDE
 *   of the sheet faces +z. Folding always rotates panels towards -z (the inside).
 * - UV space equals normalised artboard space: u = x / width, v = 1 - y / height.
 *   This is the key invariant: artwork placed on the 2D artboard lands at exactly the
 *   same spot on the 3D model.
 */

export interface Vec2 {
  x: number;
  y: number;
}

export type Vec3 = [number, number, number];

/** Column-major 4x4 matrix (same layout as three.js `Matrix4.elements`). */
export type Mat4 = number[];

export interface Rect {
  x: number;
  y: number;
  width: number;
  height: number;
}

export type ParamUnit = "mm" | "count";

export interface ParamSpec {
  label: string;
  min: number;
  max: number;
  default: number;
  step?: number;
  unit: ParamUnit;
  /** "size" params are shown in the main size panel, "advanced" behind a disclosure. */
  group: "size" | "advanced";
}

export type Params = Record<string, number>;

export type StructureCategory =
  "box" | "tray" | "sleeve" | "can" | "bottle" | "jar" | "tube" | "pouch";

export type PanelRole =
  "face" | "lid" | "tuck" | "dust" | "glue" | "base" | "wall" | "flap" | "label";

export interface Hinge {
  /** Hinge segment endpoints in artboard space. */
  a: Vec2;
  b: Vec2;
  /** Fold angle in degrees when fully closed (positive folds towards the inside). */
  angle: number;
  /** Fold sequence group. Lower orders fold first in the open→close animation. */
  order: number;
}

export interface PanelDef {
  id: string;
  name: string;
  role: PanelRole;
  /** Closed polygon in artboard space (do not repeat the first point). */
  polygon: Vec2[];
  parent?: string;
  hinge?: Hinge;
  /** Inward offset layers (in board thicknesses) to avoid overlapping coplanar flaps. */
  layer?: number;
  /** Whether artwork on this panel is visible on the finished pack (glue flaps are not). */
  printable?: boolean;
}

export interface Segment {
  a: Vec2;
  b: Vec2;
}

export interface Dieline {
  cuts: Segment[];
  creases: Segment[];
  /** Tight bounds of the dieline (cut lines), artboard space. */
  bounds: Rect;
}

export interface MeshData {
  positions: Float32Array;
  normals: Float32Array;
  uvs: Float32Array;
  /** Separate UV set used for the inside print surface (mirrored). */
  uvsInside?: Float32Array;
  indices: Uint32Array;
  /** Index ranges: material slot 0 = outside print, 1 = inside print, 2 = raw edge/other. */
  groups: { start: number; count: number; materialIndex: number }[];
}

export type SurfacePartRole = "print" | "cap" | "metal" | "film" | "glass" | "plastic";

export interface SurfacePart {
  id: string;
  name: string;
  role: SurfacePartRole;
  mesh: MeshData;
}

export interface Artboard {
  width: number;
  height: number;
  /** Recommended bleed in mm beyond cut lines. */
  bleed: number;
  /** Recommended safe-zone inset in mm inside cut lines. */
  safe: number;
}

export interface BuildBase {
  structureId: string;
  params: Params;
  artboard: Artboard;
  panels: PanelDef[];
  dieline: Dieline;
}

export interface FoldingBuild extends BuildBase {
  kind: "folding";
  rootId: string;
  thickness: number;
  /** Extra rotation applied progressively while closing (e.g. trays end opening-up). */
  closedRotation?: { axis: Vec3; angle: number };
  /** Whether the structure supports an inside print surface. */
  insidePrint: boolean;
}

export interface SurfaceBuild extends BuildBase {
  kind: "surface";
  parts: SurfacePart[];
}

export type StructureBuild = FoldingBuild | SurfaceBuild;

export interface StructureDef {
  id: string;
  name: string;
  category: StructureCategory;
  description: string;
  /** Industry reference, e.g. ECMA code, if applicable. */
  reference?: string;
  params: Record<string, ParamSpec>;
  /**
   * Expected outer size of the closed pack [x, y, z] in mm. Used by the geometry tests to prove
   * every size folds correctly. Defaults to [L, H, W].
   */
  closedSize?: (params: Params) => [number, number, number];
  /** Set to false for shapes too generic to recognise from artwork (e.g. a plain sleeve). */
  detectable?: boolean;
  /** Builds geometry in raw dieline coordinates (any origin). Normalised by the registry. */
  build(
    params: Params,
  ):
    | Omit<FoldingBuild, "dieline" | "artboard" | "structureId" | "params">
    | Omit<SurfaceBuild, "dieline" | "structureId" | "params">;
}
