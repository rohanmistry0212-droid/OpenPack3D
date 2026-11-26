import type { Material, SurfaceDoc } from "@openpack3d/document";
import type { Artboard } from "@openpack3d/geometry";
import { useEffect, useRef, useState } from "react";
import { printBase, renderSurfaceMaps, type SurfaceMaps } from "./surfaceMaps";

/**
 * Renders a surface's print maps in the background whenever the artwork changes.
 * Renders are debounced and stale results are discarded, so fast edits never show
 * an older state after a newer one.
 */
export function useSurfaceMaps(
  surface: SurfaceDoc | null,
  artboard: Artboard,
  material: Material,
  kind: "folding" | "surface",
  maxSize = 4096,
  delay = 120,
): SurfaceMaps | null {
  const [maps, setMaps] = useState<SurfaceMaps | null>(null);
  const seq = useRef(0);
  useEffect(() => {
    const id = ++seq.current;
    if (!surface || (surface.layers.length === 0 && !surface.background)) {
      setMaps(null);
      return;
    }
    const base = printBase(material, kind);
    const timer = setTimeout(() => {
      renderSurfaceMaps(surface, artboard, { ...base, maxSize })
        .then((m) => {
          if (id === seq.current) setMaps(m);
        })
        .catch((err) => console.error("Texture render failed", err));
    }, delay);
    return () => clearTimeout(timer);
  }, [surface, artboard, material, kind, maxSize, delay]);
  return maps;
}
