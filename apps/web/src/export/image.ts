import * as THREE from "three";
import { canvasToBlob } from "../lib/files";
import { viewerRef } from "../three/Viewer";

export interface ImageExportOptions {
  width: number;
  height: number;
  format: "png" | "jpeg" | "webp";
  transparent: boolean;
  quality?: number;
}

export const IMAGE_PRESETS = [
  { id: "1k", label: "HD 1920×1080", width: 1920, height: 1080 },
  { id: "2k", label: "2K 2560×1440", width: 2560, height: 1440 },
  { id: "4k", label: "4K 3840×2160", width: 3840, height: 2160 },
  { id: "8k", label: "8K 7680×4320", width: 7680, height: 4320 },
  { id: "sq", label: "Square 2048×2048", width: 2048, height: 2048 },
  { id: "sq4", label: "Square 4096×4096", width: 4096, height: 4096 },
  { id: "story", label: "Story 1080×1920", width: 1080, height: 1920 },
  { id: "post", label: "Portrait post 1080×1350", width: 1080, height: 1350 },
] as const;

function requireViewer() {
  const v = viewerRef.current;
  if (!v) throw new Error("The 3D view is not ready yet.");
  return v;
}

/**
 * Renders the current 3D view at any resolution by rendering tiles with a camera view offset
 * and stitching them. This works beyond the GPU's maximum framebuffer size (e.g. 8K).
 */
export async function renderViewToCanvas(
  width: number,
  height: number,
  transparent: boolean,
): Promise<HTMLCanvasElement> {
  const { gl, scene, camera } = requireViewer();
  const ctxGl = gl.getContext();
  const maxRb = Math.min(ctxGl.getParameter(ctxGl.MAX_RENDERBUFFER_SIZE) as number, 4096);
  const tile = Math.min(maxRb, 2048);

  const prevSize = gl.getSize(new THREE.Vector2());
  const prevRatio = gl.getPixelRatio();
  const prevAspect = camera.aspect;
  const prevBg = scene.background;
  const prevClear = gl.getClearColor(new THREE.Color());
  const prevAlpha = gl.getClearAlpha();

  const out = document.createElement("canvas");
  out.width = width;
  out.height = height;
  const ctx = out.getContext("2d")!;
  try {
    if (transparent) {
      scene.background = null;
      gl.setClearColor(0x000000, 0);
    }
    gl.setPixelRatio(1);
    camera.aspect = width / height;
    for (let y = 0; y < height; y += tile) {
      for (let x = 0; x < width; x += tile) {
        const tw = Math.min(tile, width - x);
        const th = Math.min(tile, height - y);
        gl.setSize(tw, th, false);
        camera.setViewOffset(width, height, x, y, tw, th);
        camera.updateProjectionMatrix();
        gl.render(scene, camera);
        ctx.drawImage(gl.domElement, 0, 0, tw, th, x, y, tw, th);
        await new Promise((r) => requestAnimationFrame(r));
      }
    }
  } finally {
    camera.clearViewOffset();
    camera.aspect = prevAspect;
    camera.updateProjectionMatrix();
    gl.setPixelRatio(prevRatio);
    gl.setSize(prevSize.x, prevSize.y, false);
    scene.background = prevBg;
    gl.setClearColor(prevClear, prevAlpha);
    gl.render(scene, camera);
  }
  return out;
}

export async function exportImage(opts: ImageExportOptions): Promise<Blob> {
  const transparent = opts.transparent && opts.format !== "jpeg";
  const canvas = await renderViewToCanvas(opts.width, opts.height, transparent);
  if (opts.format === "jpeg" && opts.transparent) {
    // JPEG has no alpha: flatten onto white.
    const flat = document.createElement("canvas");
    flat.width = canvas.width;
    flat.height = canvas.height;
    const c = flat.getContext("2d")!;
    c.fillStyle = "#ffffff";
    c.fillRect(0, 0, flat.width, flat.height);
    c.drawImage(canvas, 0, 0);
    return canvasToBlob(flat, "image/jpeg", opts.quality ?? 0.92);
  }
  return canvasToBlob(canvas, `image/${opts.format}`, opts.quality ?? 0.92);
}

/** Small square thumbnail for project lists. */
export async function captureThumbnail(size = 360): Promise<string | null> {
  if (!viewerRef.current) return null;
  const c = await renderViewToCanvas(size, size, false);
  return c.toDataURL("image/jpeg", 0.8);
}
