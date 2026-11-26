import { insideView, polygonBounds, type Rect, type StructureBuild } from "@openpack3d/geometry";
import { SHEET, panelRect } from "./ops";
import type { Layer, ProjectDocument, SurfaceSide } from "./schema";

export type Severity = "error" | "warning" | "info";

export interface PreflightIssue {
  id: string;
  severity: Severity;
  code:
    | "low-resolution"
    | "medium-resolution"
    | "crosses-fold"
    | "missing-bleed"
    | "outside-safe-zone"
    | "small-text"
    | "non-printable-panel"
    | "off-artboard"
    | "empty-surface";
  message: string;
  side: SurfaceSide;
  layerId?: string;
  panelId?: string;
}

export interface PreflightOptions {
  minDpi?: number;
  recommendedDpi?: number;
  /** Minimum text size in mm (6 pt ≈ 2.1 mm). */
  minTextMm?: number;
}

/** Axis-aligned bounds of a (possibly rotated) layer. */
export function layerBounds(l: Layer): Rect {
  const a = (l.rotation * Math.PI) / 180;
  const c = Math.abs(Math.cos(a));
  const s = Math.abs(Math.sin(a));
  const w = l.width * c + l.height * s;
  const h = l.width * s + l.height * c;
  return { x: l.x - w / 2, y: l.y - h / 2, width: w, height: h };
}

const intersects = (a: Rect, b: Rect) =>
  a.x < b.x + b.width && a.x + a.width > b.x && a.y < b.y + b.height && a.y + a.height > b.y;

/** Effective print resolution of an image layer in DPI (pixels per inch at final size). */
export function effectiveDpi(l: Layer): number | null {
  if (l.type !== "image") return null;
  const crop = l.crop ?? { x: 0, y: 0, w: 1, h: 1 };
  const pxW = l.naturalWidth * crop.w;
  const pxH = l.naturalHeight * crop.h;
  return Math.min(pxW / (l.width / 25.4), pxH / (l.height / 25.4));
}

/**
 * Print-readiness checks. Pure and deterministic, so they can run in the editor on every change
 * and on the server before a print export.
 */
export function preflight(
  doc: ProjectDocument,
  build: StructureBuild,
  opts: PreflightOptions = {},
): PreflightIssue[] {
  const minDpi = opts.minDpi ?? 150;
  const recDpi = opts.recommendedDpi ?? 300;
  const minText = opts.minTextMm ?? 2.1;
  const issues: PreflightIssue[] = [];
  const sides: SurfaceSide[] =
    build.kind === "folding" && build.insidePrint ? ["outside", "inside"] : ["outside"];
  const sheet = build.dieline.bounds;
  const bleed = build.artboard.bleed;
  const safe = build.artboard.safe;

  const outsideBuild = build;
  for (const side of sides) {
    build = side === "inside" ? insideView(outsideBuild) : outsideBuild;
    const surface = doc[side];
    const layers = surface.layers.filter((l) => l.visible);
    if (side === "outside" && layers.length === 0 && !surface.background) {
      issues.push({
        id: `${side}:empty`,
        severity: "info",
        code: "empty-surface",
        side,
        message: "No artwork yet. Upload a design or add text to get started.",
      });
    }
    for (const l of layers) {
      const b = layerBounds(l);
      const name = `“${l.name}”`;
      const dpi = effectiveDpi(l);
      if (dpi !== null) {
        if (dpi < minDpi) {
          issues.push({
            id: `${side}:${l.id}:dpi`,
            severity: "error",
            code: "low-resolution",
            side,
            layerId: l.id,
            message: `${name} is only ${Math.round(dpi)} DPI at this size – it will print blurry. Use an image of at least ${recDpi} DPI.`,
          });
        } else if (dpi < recDpi) {
          issues.push({
            id: `${side}:${l.id}:dpi`,
            severity: "warning",
            code: "medium-resolution",
            side,
            layerId: l.id,
            message: `${name} is ${Math.round(dpi)} DPI. ${recDpi} DPI is recommended for print.`,
          });
        }
      }
      if (!intersects(b, sheet)) {
        issues.push({
          id: `${side}:${l.id}:off`,
          severity: "info",
          code: "off-artboard",
          side,
          layerId: l.id,
          message: `${name} is outside the dieline and will not be printed.`,
        });
        continue;
      }
      if (l.type === "text" && l.fontSize < minText) {
        issues.push({
          id: `${side}:${l.id}:small`,
          severity: "warning",
          code: "small-text",
          side,
          layerId: l.id,
          message: `${name} is ${(l.fontSize / 0.3528).toFixed(1)} pt. Text under 6 pt may not print legibly.`,
        });
      }
      const panelId = l.anchor?.panelId;
      if (panelId && panelId !== SHEET) {
        const panel = build.panels.find((p) => p.id === panelId);
        const pr = panelRect(build, panelId)!;
        if (panel && panel.printable === false) {
          issues.push({
            id: `${side}:${l.id}:np`,
            severity: "info",
            code: "non-printable-panel",
            side,
            layerId: l.id,
            panelId,
            message: `${name} sits on the ${panel.name.toLowerCase()}, which is hidden once the pack is assembled.`,
          });
        }
        // Crossing a fold line: the layer spills over a crease into a neighbouring panel.
        const crosses = build.dieline.creases.some((c) => {
          const vertical = Math.abs(c.a.x - c.b.x) < 1e-6;
          const horizontal = Math.abs(c.a.y - c.b.y) < 1e-6;
          const inset = 1;
          if (vertical) {
            const x = c.a.x;
            const y0 = Math.min(c.a.y, c.b.y),
              y1 = Math.max(c.a.y, c.b.y);
            return b.x + inset < x && b.x + b.width - inset > x && b.y < y1 && b.y + b.height > y0;
          }
          if (horizontal) {
            const y = c.a.y;
            const x0 = Math.min(c.a.x, c.b.x),
              x1 = Math.max(c.a.x, c.b.x);
            return b.y + inset < y && b.y + b.height - inset > y && b.x < x1 && b.x + b.width > x0;
          }
          return false;
        });
        if (crosses && l.type === "text") {
          issues.push({
            id: `${side}:${l.id}:fold`,
            severity: "warning",
            code: "crosses-fold",
            side,
            layerId: l.id,
            panelId,
            message: `${name} crosses a fold line. Text over a fold usually looks broken on the finished box.`,
          });
        }
        // Safe zone for text and codes.
        if ((l.type === "text" || l.type === "code") && panel) {
          const inside =
            b.x >= pr.x + safe &&
            b.y >= pr.y + safe &&
            b.x + b.width <= pr.x + pr.width - safe &&
            b.y + b.height <= pr.y + pr.height - safe;
          if (!inside && !crosses) {
            issues.push({
              id: `${side}:${l.id}:safe`,
              severity: "warning",
              code: "outside-safe-zone",
              side,
              layerId: l.id,
              panelId,
              message: `${name} is within ${safe} mm of the ${panel.name.toLowerCase()} edge and may be trimmed or folded.`,
            });
          }
        }
      }
      // Bleed: artwork that reaches a cut edge must extend past it by the bleed amount.
      if (l.type === "image" || (l.type === "shape" && l.shape === "rect")) {
        const reaches = (edge: number, value: number) =>
          Math.abs(edge - value) < bleed - 0.1 && Math.abs(edge - value) >= 0;
        const short =
          (b.x > sheet.x - bleed + 0.1 && reaches(b.x, sheet.x)) ||
          (b.y > sheet.y - bleed + 0.1 && reaches(b.y, sheet.y)) ||
          (b.x + b.width < sheet.x + sheet.width + bleed - 0.1 &&
            reaches(b.x + b.width, sheet.x + sheet.width)) ||
          (b.y + b.height < sheet.y + sheet.height + bleed - 0.1 &&
            reaches(b.y + b.height, sheet.y + sheet.height));
        if (short) {
          issues.push({
            id: `${side}:${l.id}:bleed`,
            severity: "warning",
            code: "missing-bleed",
            side,
            layerId: l.id,
            message: `${name} touches the outer cut line. Extend it ${bleed} mm beyond the edge (bleed) to avoid white slivers.`,
          });
        }
      }
    }
  }
  return issues;
}

export function panelOf(build: StructureBuild, id: string) {
  const p = build.panels.find((x) => x.id === id);
  return p ? { ...p, rect: polygonBounds(p.polygon) } : undefined;
}
