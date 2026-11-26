import { readAsDataURL, loadImage } from "../lib/files";
import { sanitizeSvg, svgSize } from "../lib/svg";

/** pdf.js is large; load it only when a PDF/AI file is imported. */
async function loadPdfjs() {
  const [pdfjs, worker] = await Promise.all([
    import("pdfjs-dist"),
    import("pdfjs-dist/build/pdf.worker.min.mjs?url"),
  ]);
  pdfjs.GlobalWorkerOptions.workerSrc = worker.default;
  return pdfjs;
}

export const ACCEPTED_EXTENSIONS = [
  ".png",
  ".jpg",
  ".jpeg",
  ".webp",
  ".gif",
  ".svg",
  ".pdf",
  ".ai",
  ".psd",
  ".eps",
];
export const ACCEPT_ATTR = ACCEPTED_EXTENSIONS.join(",") + ",image/*,application/pdf";
export const MAX_FILE_BYTES = 200 * 1024 * 1024;
const TARGET_DPI = 300;
const MAX_RASTER = 8192;

export type ImportResult =
  | {
      kind: "image";
      name: string;
      src: string;
      naturalWidth: number;
      naturalHeight: number;
      widthMm?: number;
      heightMm?: number;
      format: string;
      /** Normalised bounds of the non-blank content (white/transparent margins trimmed). */
      content?: { x: number; y: number; w: number; h: number };
    }
  | {
      kind: "svg";
      name: string;
      svg: string;
      naturalWidth: number;
      naturalHeight: number;
      widthMm?: number;
      heightMm?: number;
      format: string;
    };

export class ImportError extends Error {}

const ext = (name: string) => name.slice(name.lastIndexOf(".")).toLowerCase();

async function isPdf(file: Blob) {
  const head = new Uint8Array(await file.slice(0, 1024).arrayBuffer());
  const text = new TextDecoder("latin1").decode(head);
  return text.includes("%PDF-");
}

export async function pdfPageCount(file: File): Promise<number> {
  const pdfjs = await loadPdfjs();
  const task = pdfjs.getDocument({ data: new Uint8Array(await file.arrayBuffer()) });
  const doc = await task.promise;
  const n = doc.numPages;
  await task.destroy();
  return n;
}

async function importPdf(file: File, pageNumber: number, format: string): Promise<ImportResult> {
  if (!(await isPdf(file))) {
    throw new ImportError(
      format === "AI"
        ? "This Illustrator file has no PDF data. In Illustrator, use “Save As → Illustrator” with “Create PDF Compatible File” enabled, or export a PDF."
        : "This file is not a valid PDF.",
    );
  }
  const pdfjs = await loadPdfjs();
  const task = pdfjs.getDocument({ data: new Uint8Array(await file.arrayBuffer()) });
  const doc = await task.promise;
  try {
    const page = await doc.getPage(Math.min(Math.max(1, pageNumber), doc.numPages));
    const base = page.getViewport({ scale: 1 });
    const widthMm = (base.width * 25.4) / 72;
    const heightMm = (base.height * 25.4) / 72;
    let scale = TARGET_DPI / 72;
    if (Math.max(base.width, base.height) * scale > MAX_RASTER)
      scale = MAX_RASTER / Math.max(base.width, base.height);
    const viewport = page.getViewport({ scale });
    const canvas = document.createElement("canvas");
    canvas.width = Math.ceil(viewport.width);
    canvas.height = Math.ceil(viewport.height);
    // Explicit alpha context: keeps transparent page areas transparent (the substrate shows through).
    const canvasContext = canvas.getContext("2d", { alpha: true })!;
    await page.render({ canvas: null, canvasContext, viewport, background: "rgba(0,0,0,0)" })
      .promise;
    return {
      kind: "image",
      name: file.name,
      src: canvas.toDataURL("image/png"),
      naturalWidth: canvas.width,
      naturalHeight: canvas.height,
      widthMm,
      heightMm,
      format,
    };
  } finally {
    await task.destroy();
  }
}

async function importPsd(file: File): Promise<ImportResult> {
  const { readPsd } = await import("ag-psd");
  const psd = readPsd(await file.arrayBuffer(), { skipLayerImageData: true, skipThumbnail: true });
  if (!psd.canvas)
    throw new ImportError(
      "This PSD has no composite image. Re-save it with “Maximize compatibility” enabled.",
    );
  const canvas = psd.canvas as HTMLCanvasElement;
  const dpi = psd.imageResources?.resolutionInfo?.horizontalResolution;
  return {
    kind: "image",
    name: file.name,
    src: canvas.toDataURL("image/png"),
    naturalWidth: canvas.width,
    naturalHeight: canvas.height,
    widthMm: dpi ? (canvas.width / dpi) * 25.4 : undefined,
    heightMm: dpi ? (canvas.height / dpi) * 25.4 : undefined,
    format: "PSD",
  };
}

async function importViaServer(file: File, format: string): Promise<ImportResult> {
  const body = new FormData();
  body.append("file", file);
  const res = await fetch("/api/convert", { method: "POST", body, credentials: "include" }).catch(
    () => null,
  );
  if (!res || !res.ok) {
    const msg = res
      ? ((await res.json().catch(() => null)) as { error?: string } | null)?.error
      : null;
    throw new ImportError(
      msg ??
        `${format} files need the OpenPack3D server with Ghostscript installed. Export a PDF instead.`,
    );
  }
  const pdf = new File([await res.blob()], file.name.replace(/\.\w+$/, ".pdf"), {
    type: "application/pdf",
  });
  return importPdf(pdf, 1, format);
}

async function importFileRaw(file: File, opts: { page?: number } = {}): Promise<ImportResult> {
  if (file.size > MAX_FILE_BYTES) throw new ImportError("Files must be 200 MB or smaller.");
  const e = ext(file.name);
  if (e === ".pdf") return importPdf(file, opts.page ?? 1, "PDF");
  if (e === ".ai") return importPdf(file, opts.page ?? 1, "AI");
  if (e === ".psd") return importPsd(file);
  if (e === ".eps") return importViaServer(file, "EPS");
  if (e === ".svg" || file.type === "image/svg+xml") {
    const svg = sanitizeSvg(await file.text());
    const size = svgSize(svg);
    return {
      kind: "svg",
      name: file.name,
      svg,
      naturalWidth: size.width,
      naturalHeight: size.height,
      widthMm: (size.width * 25.4) / 96,
      heightMm: (size.height * 25.4) / 96,
      format: "SVG",
    };
  }
  if (file.type.startsWith("image/") || [".png", ".jpg", ".jpeg", ".webp", ".gif"].includes(e)) {
    const src = await readAsDataURL(file);
    const img = await loadImage(src).catch(() => {
      throw new ImportError(
        "This image format is not supported by your browser. Use PNG, JPG, WebP, SVG, PDF or PSD.",
      );
    });
    return {
      kind: "image",
      name: file.name,
      src,
      naturalWidth: img.naturalWidth,
      naturalHeight: img.naturalHeight,
      format: e.slice(1).toUpperCase(),
    };
  }
  throw new ImportError(
    `Unsupported file type “${e}”. Supported: ${ACCEPTED_EXTENSIONS.join(", ")}`,
  );
}

/**
 * Finds the bounding box of visible content, ignoring transparent and near-white margins.
 * Analysed at up to 2048 px for speed; precise to well under 0.5 mm on typical dielines.
 */
export async function contentBounds(
  src: string,
): Promise<{ x: number; y: number; w: number; h: number } | undefined> {
  const img = await loadImage(src);
  const scale = Math.min(1, 2048 / Math.max(img.naturalWidth, img.naturalHeight));
  const w = Math.max(1, Math.round(img.naturalWidth * scale));
  const h = Math.max(1, Math.round(img.naturalHeight * scale));
  const c = document.createElement("canvas");
  c.width = w;
  c.height = h;
  const ctx = c.getContext("2d", { willReadFrequently: true })!;
  ctx.drawImage(img, 0, 0, w, h);
  const d = ctx.getImageData(0, 0, w, h).data;
  const blank = (i: number) =>
    d[i + 3]! < 16 || (d[i]! > 242 && d[i + 1]! > 242 && d[i + 2]! > 242);
  let minX = w,
    minY = h,
    maxX = -1,
    maxY = -1;
  for (let y = 0; y < h; y++) {
    for (let x = 0; x < w; x++) {
      if (blank((y * w + x) * 4)) continue;
      if (x < minX) minX = x;
      if (x > maxX) maxX = x;
      if (y < minY) minY = y;
      if (y > maxY) maxY = y;
    }
  }
  if (maxX < 0) return undefined;
  const box = { x: minX / w, y: minY / h, w: (maxX + 1 - minX) / w, h: (maxY + 1 - minY) / h };
  // Only report a trim when there is a real margin.
  return box.w > 0.995 && box.h > 0.995 ? undefined : box;
}

/** Converts any supported design file into an image or SVG layer source. */
export async function importFile(file: File, opts: { page?: number } = {}): Promise<ImportResult> {
  const res = await importFileRaw(file, opts);
  if (res.kind === "image") {
    const content = await contentBounds(res.src).catch(() => undefined);
    if (content) return { ...res, content };
  }
  return res;
}
