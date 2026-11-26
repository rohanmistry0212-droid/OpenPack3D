import { exportGlb } from "../export/model";
import { renderViewToCanvas } from "../export/image";
import { canvasToBlob } from "./files";
import { api } from "./api";
import { printBase, renderSurfaceMaps } from "../render/surfaceMaps";
import { useEditor } from "./store";
import { viewerRef } from "../three/Viewer";

export interface ShareOptions {
  title: string;
  password?: string;
  expiresInDays?: number | null;
  allowDownload: boolean;
}

/**
 * Publishes a read-only snapshot: structure + material + scene, the rendered print maps
 * (so the viewer can fold/unfold the pack), a GLB for AR, and a poster image.
 */
export async function createShare(opts: ShareOptions): Promise<{ slug: string; url: string }> {
  const { doc, build, insideBuild, project } = useEditor.getState();
  if (!viewerRef.current) throw new Error("Open the 3D view before sharing.");
  const base = printBase(doc.material, build.kind);
  const form = new FormData();
  const files: Record<string, Blob> = {};
  const add = async (key: string, canvas: HTMLCanvasElement | null) => {
    if (canvas) files[key] = await canvasToBlob(canvas, "image/png");
  };
  for (const side of ["outside", "inside"] as const) {
    const surface = doc[side];
    if (!surface.layers.length && !surface.background) continue;
    const sheet = side === "inside" ? insideBuild : build;
    const maps = await renderSurfaceMaps(surface, build.artboard, {
      ...base,
      maxSize: 3072,
      panels: sheet.kind === "folding" ? sheet.panels.map((p) => p.polygon) : undefined,
    });
    await add(`${side}.color`, maps.color);
    await add(`${side}.rm`, maps.rm);
    await add(`${side}.bump`, maps.bump);
    await add(`${side}.holo`, maps.holo);
  }
  files["model.glb"] = await exportGlb();
  files["poster.jpg"] = await canvasToBlob(
    await renderViewToCanvas(1200, 900, false),
    "image/jpeg",
    0.85,
  );
  form.append(
    "meta",
    JSON.stringify({
      title: opts.title,
      projectId: project?.source === "cloud" ? project.id : null,
      password: opts.password || null,
      expiresInDays: opts.expiresInDays ?? null,
      allowDownload: opts.allowDownload,
      structure: doc.structure,
      material: doc.material,
      scene: doc.scene,
      units: doc.units,
      pbr: { roughness: base.roughness, metalness: base.metalness },
    }),
  );
  for (const [key, blob] of Object.entries(files)) form.append(key, blob, key);
  const { slug } = await api.createShare(form);
  return { slug, url: `${window.location.origin}/s/${slug}` };
}
