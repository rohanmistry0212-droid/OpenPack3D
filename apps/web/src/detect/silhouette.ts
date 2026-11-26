import type { Mask } from "@openpack3d/geometry";
import { loadImage } from "../lib/files";

type Box = { x: number; y: number; w: number; h: number };

export interface Silhouette {
  mask: Mask;
  /** Normalised image region the mask covers (tighter than the input when a page frame was removed). */
  content: Box;
}

/**
 * Finds a thin line running (almost) the full length of the sheet near one edge, e.g. a page
 * border drawn around the whole artboard. `coverage(i)` is the inked fraction of row/column i,
 * scanned from the edge inwards.
 */
function edgeLine(coverage: (i: number) => number, n: number): number[] | null {
  const band = Math.max(3, Math.round(n * 0.04));
  const maxThick = Math.max(2, Math.round(n * 0.006));
  let start = -1;
  for (let i = 0; i < band; i++) {
    if (coverage(i) > 0.9) {
      start = i;
      break;
    }
  }
  if (start < 0) return null;
  let end = start;
  while (end + 1 < n && coverage(end + 1) > 0.9) end++;
  // A filled panel along the edge is not a frame: the line must be thin.
  if (end - start + 1 > maxThick) return null;
  return Array.from({ length: end - start + 1 }, (_, k) => start + k);
}

/**
 * Removes small pieces detached from the dieline, such as a "SIZE: L × W × H" note, crop marks
 * or a colour bar printed beside the net: every connected blob under 2 % of the largest one.
 */
function dropSpecks(m: Uint8Array, width: number) {
  const label = new Int32Array(m.length);
  const sizes: number[] = [0];
  const stack: number[] = [];
  for (let start = 0; start < m.length; start++) {
    if (!m[start] || label[start]) continue;
    const id = sizes.length;
    let n = 0;
    label[start] = id;
    stack.push(start);
    while (stack.length) {
      const i = stack.pop()!;
      n++;
      const x = i % width;
      const visit = (j: number) => {
        if (m[j] && !label[j]) {
          label[j] = id;
          stack.push(j);
        }
      };
      if (x > 0) visit(i - 1);
      if (x < width - 1) visit(i + 1);
      if (i >= width) visit(i - width);
      if (i + width < m.length) visit(i + width);
    }
    sizes.push(n);
  }
  if (sizes.length <= 2) return;
  const keep = Math.max(...sizes) * 0.02;
  for (let i = 0; i < m.length; i++) if (m[i] && sizes[label[i]!]! < keep) m[i] = 0;
}

/**
 * Builds the filled silhouette of artwork: every pixel that is printed, plus enclosed white
 * areas (white panels inside the outline). Only blank regions connected to the image border
 * count as outside. A thin border drawn around the whole page is ignored. The mask is cropped
 * to the content box.
 */
export async function silhouetteFromImage(
  src: string,
  content?: Box,
  maxWidth = 800,
): Promise<Silhouette> {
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

  // Page frame: thin lines along all four edges. Erase them so the flood fill can get inside.
  const rowCov = (y: number) => {
    let n = 0;
    for (let x = 1; x <= width; x++) n += blank[y * W + x] ? 0 : 1;
    return n / width;
  };
  const colCov = (x: number) => {
    let n = 0;
    for (let y = 1; y <= height; y++) n += blank[y * W + x] ? 0 : 1;
    return n / height;
  };
  const top = edgeLine((i) => rowCov(1 + i), height);
  const bottom = edgeLine((i) => rowCov(height - i), height);
  const left = edgeLine((i) => colCov(1 + i), width);
  const right = edgeLine((i) => colCov(width - i), width);
  const framed = !!(top && bottom && left && right);
  if (top && bottom && left && right) {
    for (const i of top) blank.fill(1, (1 + i) * W, (2 + i) * W);
    for (const i of bottom) blank.fill(1, (height - i) * W, (height - i + 1) * W);
    for (let y = 0; y < H; y++) {
      for (const i of left) blank[y * W + 1 + i] = 1;
      for (const i of right) blank[y * W + width - i] = 1;
    }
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
  const full = new Uint8Array(width * height);
  for (let y = 0; y < height; y++)
    for (let x = 0; x < width; x++) full[y * width + x] = outside[(y + 1) * W + x + 1] ? 0 : 1;
  dropSpecks(full, width);
  let x0 = width,
    y0 = height,
    x1 = -1,
    y1 = -1;
  for (let y = 0; y < height; y++)
    for (let x = 0; x < width; x++) {
      if (!full[y * width + x]) continue;
      if (x < x0) x0 = x;
      if (x > x1) x1 = x;
      if (y < y0) y0 = y;
      if (y > y1) y1 = y;
    }
  if (x1 < 0) return { mask: { width, height, data: full }, content: c };
  if (framed) {
    // Anti-aliased remnants of the frame can survive as specks along the edges: trim rows and
    // columns that are almost empty.
    const rowN = (y: number) => {
      let n = 0;
      for (let x = x0; x <= x1; x++) n += full[y * width + x]!;
      return n;
    };
    const colN = (x: number) => {
      let n = 0;
      for (let y = y0; y <= y1; y++) n += full[y * width + x]!;
      return n;
    };
    const minRow = Math.max(2, (x1 - x0 + 1) * 0.01);
    const minCol = Math.max(2, (y1 - y0 + 1) * 0.01);
    for (let k = 0; k < 4; k++) {
      while (y0 < y1 && rowN(y0) < minRow) y0++;
      while (y1 > y0 && rowN(y1) < minRow) y1--;
      while (x0 < x1 && colN(x0) < minCol) x0++;
      while (x1 > x0 && colN(x1) < minCol) x1--;
    }
  }
  // Crop to the silhouette (only differs from the input when a frame was removed).
  const cw = x1 - x0 + 1,
    ch = y1 - y0 + 1;
  const data = new Uint8Array(cw * ch);
  for (let y = 0; y < ch; y++)
    data.set(full.subarray((y + y0) * width + x0, (y + y0) * width + x0 + cw), y * cw);
  return {
    mask: { width: cw, height: ch, data },
    content: {
      x: c.x + (x0 / width) * c.w,
      y: c.y + (y0 / height) * c.h,
      w: (cw / width) * c.w,
      h: (ch / height) * c.h,
    },
  };
}
