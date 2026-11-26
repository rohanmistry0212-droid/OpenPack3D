import { polygonBounds, type StructureBuild } from "@openpack3d/geometry";
import { PDFDocument, StandardFonts, rgb } from "pdf-lib";

/**
 * Test fixture: a print-ready PDF the exact size of the artboard with each panel filled in a
 * different colour and labelled. Used by end-to-end tests and manual QA of registration.
 */
export async function makeDielinePdf(build: StructureBuild, title = "JACY"): Promise<File> {
  const pt = 72 / 25.4;
  const pdf = await PDFDocument.create();
  const page = pdf.addPage([build.artboard.width * pt, build.artboard.height * pt]);
  const font = await pdf.embedFont(StandardFonts.HelveticaBold);
  const colors: [number, number, number][] = [
    [0.18, 0.18, 0.22],
    [0.85, 0.4, 0.1],
    [0.1, 0.5, 0.8],
    [0.2, 0.6, 0.3],
    [0.7, 0.2, 0.5],
  ];
  const H = build.artboard.height;
  build.panels.forEach((p, i) => {
    if (p.printable === false) return; // designers usually leave the glue flap unprinted
    const r = polygonBounds(p.polygon);
    // Draw the true panel outline (SVG coordinates: y down from the page top-left).
    const d =
      p.polygon.map((q, k) => `${k ? "L" : "M"}${q.x.toFixed(3)} ${q.y.toFixed(3)}`).join(" ") +
      " Z";
    page.drawSvgPath(d, { x: 0, y: H * pt, scale: pt, color: rgb(...colors[i % colors.length]!) });
    page.drawText(p.name.slice(0, 14), {
      x: (r.x + 2) * pt,
      y: (H - r.y - r.height / 2) * pt,
      size: 6,
      font,
      color: rgb(1, 1, 1),
    });
  });
  const front = build.panels.find((p) => p.id === "front");
  if (front) {
    const r = polygonBounds(front.polygon);
    page.drawText(title, {
      x: (r.x + r.width * 0.15) * pt,
      y: (H - r.y - r.height * 0.35) * pt,
      size: Math.min(r.width * 0.3, 60) * pt * 0.9,
      font,
      color: rgb(1, 1, 1),
    });
  }
  return new File(
    [(await pdf.save()) as unknown as BlobPart],
    `${title.toLowerCase()}-dieline.pdf`,
    { type: "application/pdf" },
  );
}
