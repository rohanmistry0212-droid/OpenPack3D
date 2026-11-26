import { toast } from "sonner";
import { create } from "zustand";
import type { ImportResult } from "../import/importFile";
import { layerFromImport } from "../lib/layers";
import { useEditor } from "../lib/store";
import { formatLength, type Units } from "../lib/units";
import { detectFromFile } from "./autoDetect";

interface DetectUiState {
  busy: string | null;
  unknown: {
    fileName: string;
    closest: { name: string; score: number } | null;
    import: ImportResult;
  } | null;
}

export const useDetectUi = create<DetectUiState>(() => ({ busy: null, unknown: null }));

/** Artwork handed over from the home page ("Start from artwork") to the editor. */
let pending: File | null = null;
export const setPendingArtwork = (f: File) => {
  pending = f;
};
export const takePendingArtwork = () => {
  const f = pending;
  pending = null;
  return f;
};

/**
 * Recognises the box style from a dieline artwork and applies it: builds the matching box at the
 * fitted size and wraps the artwork, registered per panel. Unknown shapes open the
 * "box type not available" dialog.
 */
export async function autoDetectAndApply(file: File): Promise<boolean> {
  useDetectUi.setState({ busy: `Recognising the box style in ${file.name}…` });
  try {
    const out = await detectFromFile(file);
    if (out.status === "matched") {
      useEditor.getState().load(out.doc, null);
      useEditor.setState({ dirty: true, view: "3d" });
      const u = (out.doc.units ?? "mm") as Units;
      const p = out.params;
      const size = ["L", "W", "H"]
        .filter((k) => k in p)
        .map((k) => formatLength(p[k]!, u, 1))
        .join(" × ");
      toast.success(`Detected: ${out.name} (${Math.round(out.score * 100)}% match)`, {
        description: out.estimatedSize
          ? `Proportions matched. The image has no physical size, so the size ${size} is an estimate – set the real width in the Size tab and the artwork follows.`
          : `Size ${size}, taken from the file. Artwork is registered to every panel.`,
        duration: 9000,
      });
      return true;
    }
    if (out.status === "not-a-dieline") {
      const s = useEditor.getState();
      const b = s.side === "inside" ? s.insideBuild : s.build;
      s.addLayers([layerFromImport(out.import, b)]);
      toast.info(
        "This looks like a regular image, not a flat box dieline – added it to the current box.",
        { duration: 7000 },
      );
      return false;
    }
    useDetectUi.setState({
      unknown: { fileName: file.name, closest: out.closest, import: out.import },
    });
    return false;
  } catch (err) {
    toast.error((err as Error).message);
    return false;
  } finally {
    useDetectUi.setState({ busy: null });
  }
}
