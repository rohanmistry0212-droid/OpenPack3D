/// <reference lib="webworker" />
import {
  detectStructure,
  fitAbsolute,
  type DetectionResult,
  type Mask,
} from "@openpack3d/geometry";

type Req =
  | { id: number; type: "detect"; mask: Mask }
  | { id: number; type: "absolute"; det: DetectionResult; mask: Mask; widthMm: number };

/** Runs box-style detection off the main thread (it takes about a second). */
self.onmessage = (e: MessageEvent<Req>) => {
  const msg = e.data;
  try {
    const result =
      msg.type === "detect"
        ? detectStructure(msg.mask)
        : fitAbsolute(msg.det, msg.mask, msg.widthMm);
    (self as unknown as Worker).postMessage({ id: msg.id, result });
  } catch (err) {
    (self as unknown as Worker).postMessage({ id: msg.id, error: (err as Error).message });
  }
};
