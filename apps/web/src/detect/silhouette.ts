import type { Mask } from "@openpack3d/geometry";
import { loadImage } from "../lib/files";

/**
 * Builds the filled silhouette of artwork: every pixel that is printed, plus enclosed white
 * areas (white panels inside the outline). Only blank regions connected to the image border
 * count as outside. The mask is cropped to the content box.
 */
export async function silhouetteFromImage(
  src: string,
  content?: { x: number; y: number; w: number; h: number },
  maxWidth = 800,
): Promise<Mask> {
  const img = await loadImage(src);
  const c = content ?? { x: 0, y: 0, w: 1, h: 1 };
  const sw = img.naturalWidth * c.w;
  const sh = img.naturalHeight * c.h;
  const width = Math.max(8, Math.round(Math.min(maxWidth, sw)));
  const height = Math.max(8, Math.round((width * sh) / sw));
  // One pixel of padding so the flood fill can walk around the whole outline.
  const W = width + 2,
    H = height + 2;
  const canvas = document.createElement("canvas");
  canvas.width = W;
  canvas.height = H;
  const ctx = canvas.getContext("2d", { willReadFrequently: true })!;
  ctx.fillStyle = "#ffffff";
  ctx.fillRect(0, 0, W, H);
  ctx.drawImage(img, c.x * img.naturalWidth, c.y * img.naturalHeight, sw, sh, 1, 1, width, height);
  const px = ctx.getImageData(0, 0, W, H).data;
  const blank = new Uint8Array(W * H);
  for (let i = 0; i < W * H; i++) {
    const r = px[i * 4]!,
      g = px[i * 4 + 1]!,
      b = px[i * 4 + 2]!;
    blank[i] = r > 242 && g > 242 && b > 242 ? 1 : 0;
  }
  // Flood fill the outside from the padded border.
  const outside = new Uint8Array(W * H);
  const stack: number[] = [0];
  outside[0] = 1;
  while (stack.length) {
    const i = stack.pop()!;
    const x = i % W,
      y = (i - x) / W;
    const visit = (j: number) => {
      if (!outside[j] && blank[j]) {
        outside[j] = 1;
        stack.push(j);
      }
    };
    if (x > 0) visit(i - 1);
    if (x < W - 1) visit(i + 1);
    if (y > 0) visit(i - W);
    if (y < H - 1) visit(i + W);
  }
  const data = new Uint8Array(width * height);
  for (let y = 0; y < height; y++)
    for (let x = 0; x < width; x++) data[y * width + x] = outside[(y + 1) * W + x + 1] ? 0 : 1;
  return { width, height, data };
}
