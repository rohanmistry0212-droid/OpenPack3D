import type { Material, SurfaceDoc } from "@openpack3d/document";
import type { Artboard } from "@openpack3d/geometry";
import { useEffect, useRef, useState } from "react";
import { printBase, renderSurfaceMaps, type SurfaceMaps } from "./surfaceMaps";

/**
 * Renders a surface's print maps in the background whenever the artwork changes.
 * Renders are debounced and stale results are discarded, so fast edits never show
 * an older state after a newer one. Maps rendered for a clearly different artboard (the box
 * style just changed) are withheld, so old artwork never shows stretched over new geometry.
 */
export function useSurfaceMaps(
  surface: SurfaceDoc | null,
  artboard: Artboard,
  material: Material,
  kind: "folding" | "surface",
  maxSize = 4096,
  delay = 120,
  panels?: { x: number; y: number }[][],
): SurfaceMaps | null {
  const [state, setState] = useState<{ maps: SurfaceMaps; w: number; h: number } | null>(null);
  const seq = useRef(0);
  useEffect(() => {
    const id = ++seq.current;
    if (!surface || (surface.layers.length === 0 && !surface.background)) {
      setState(null);
      return;
    }
    const base = printBase(material, kind);
    const timer = setTimeout(() => {
      renderSurfaceMaps(surface, artboard, { ...base, maxSize, panels })
        .then((m) => {
          if (id === seq.current) setState({ maps: m, w: artboard.width, h: artboard.height });
        })
        .catch((err) => console.error("Texture render failed", err));
    }, delay);
    return () => clearTimeout(timer);
  }, [surface, artboard, material, kind, maxSize, delay, panels]);
  if (!state) return null;
  // Small size edits keep the previous maps until the new ones arrive (no flicker); a different
  // layout (new box style, very different size) shows the plain board instead.
  const aspect = Math.abs(Math.log(artboard.width / artboard.height / (state.w / state.h)));
  const scale = Math.abs(Math.log(artboard.width / state.w));
  return aspect < 0.05 && scale < 0.22 ? state.maps : null;
}
