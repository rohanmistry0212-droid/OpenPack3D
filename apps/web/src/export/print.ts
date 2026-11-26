import type { ProjectDocument, SurfaceDoc } from "@openpack3d/document";
import {
  dielineToDxf,
  dielineToSvg,
  insideView,
  type Segment,
  type StructureBuild,
} from "@openpack3d/geometry";
import { LineCapStyle, PDFDocument, rgb } from "pdf-lib";
import { canvasToBlob } from "../lib/files";
import { renderFinishPlate, renderPrintArtwork } from "../render/surfaceMaps";

const MM_TO_PT = 72 / 25.4;
const PRINT_DPI = 300;

function printScale(build: StructureBuild) {
  const ppmm = PRINT_DPI / 25.4;
  return Math.min(ppmm, 8192 / Math.max(build.artboard.width, build.artboard.height));
}

export function exportDielineSvg(build: StructureBuild, withArtwork?: string): Blob {
  return new Blob(
    [dielineToSvg(build.dieline, build.artboard, { artworkHref: withArtwork, showBleed: true })],
    { type: "image/svg+xml" },
  );
}

export async function exportDielineSvgWithArtwork(
  doc: ProjectDocument,
  build: StructureBuild,
): Promise<Blob> {
  const art = await renderPrintArtwork(doc.outside, build.artboard, Math.min(printScale(build), 6));
  return exportDielineSvg(build, art.toDataURL("image/png"));
}

export function exportDielineDxf(build: StructureBuild): Blob {
  return new Blob([dielineToDxf(build.dieline, build.artboard)], { type: "application/dxf" });
}

const FINISH_PLATES: { name: string; finishes: string[] }[] = [
  { name: "Foil", finishes: ["foil-gold", "foil-silver", "foil-rose", "foil-holo"] },
  { name: "Spot UV", finishes: ["spot-uv"] },
  { name: "Emboss", finishes: ["emboss"] },
  { name: "Deboss", finishes: ["deboss"] },
];

/**
 * Print-ready PDF at real size: artwork page(s) with vector cut (magenta) and crease (cyan,
 * dashed) lines on top, an inside page when the inside is printed, and one plate page per
 * special finish. Text is rasterised at 300 DPI in this version.
 */
export async function exportPrintPdf(doc: ProjectDocument, build: StructureBuild): Promise<Blob> {
  const pdf = await PDFDocument.create();
  pdf.setTitle(doc.name);
  pdf.setCreator("OpenPack3D");
  pdf.setProducer("OpenPack3D (AGPL-3.0)");
  const W = build.artboard.width * MM_TO_PT;
  const H = build.artboard.height * MM_TO_PT;
  const ppmm = printScale(build);

  const drawLines = (
    page: ReturnType<typeof pdf.addPage>,
    segs: Segment[],
    color: [number, number, number],
    dashed: boolean,
  ) => {
    for (const s of segs) {
      page.drawLine({
        start: { x: s.a.x * MM_TO_PT, y: H - s.a.y * MM_TO_PT },
        end: { x: s.b.x * MM_TO_PT, y: H - s.b.y * MM_TO_PT },
        thickness: 0.5,
        color: rgb(...color),
        dashArray: dashed ? [4, 2] : undefined,
        lineCap: LineCapStyle.Round,
      });
    }
  };

  const addPage = async (title: string, canvas: HTMLCanvasElement | null, b: StructureBuild) => {
    const page = pdf.addPage([W, H]);
    if (canvas) {
      const png = await pdf.embedPng(
        new Uint8Array(await (await canvasToBlob(canvas)).arrayBuffer()),
      );
      page.drawImage(png, { x: 0, y: 0, width: W, height: H });
    }
    drawLines(page, b.dieline.cuts, [0.9, 0, 0.49], false);
    drawLines(page, b.dieline.creases, [0, 0.63, 0.91], true);
    page.drawText(`${doc.name} · ${title} · cut = magenta, crease = cyan dashed`, {
      x: 8,
      y: 8,
      size: 6,
      color: rgb(0.4, 0.4, 0.4),
    });
  };

  const sides: { title: string; surface: SurfaceDoc; build: StructureBuild }[] = [
    { title: "Outside", surface: doc.outside, build },
  ];
  const hasInside =
    build.kind === "folding" && (doc.inside.layers.length > 0 || doc.inside.background);
  if (hasInside)
    sides.push({
      title: "Inside (as seen from inside)",
      surface: doc.inside,
      build: insideView(build),
    });

  for (const s of sides) {
    await addPage(s.title, await renderPrintArtwork(s.surface, build.artboard, ppmm), s.build);
    for (const plate of FINISH_PLATES) {
      if (s.surface.layers.some((l) => l.visible && plate.finishes.includes(l.finish))) {
        await addPage(
          `${s.title} – ${plate.name} plate`,
          await renderFinishPlate(s.surface, build.artboard, ppmm, plate.finishes),
          s.build,
        );
      }
    }
  }
  const bytes = await pdf.save();
  return new Blob([bytes as unknown as BlobPart], { type: "application/pdf" });
}
