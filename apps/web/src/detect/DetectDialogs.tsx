import { AlertTriangle, Loader2 } from "lucide-react";
import { Button, Modal } from "../components/ui";
import { layerFromImport } from "../lib/layers";
import { useEditor } from "../lib/store";
import { detectableStyles, MATCH_THRESHOLD } from "./autoDetect";
import { useDetectUi } from "./flow";

/** Progress overlay while detecting, and the "box type not available" alert. */
export function DetectDialogs() {
  const busy = useDetectUi((s) => s.busy);
  const unknown = useDetectUi((s) => s.unknown);
  const close = () => useDetectUi.setState({ unknown: null });
  return (
    <>
      {busy && (
        <div
          className="fixed inset-0 z-40 flex items-center justify-center bg-white/60 backdrop-blur-[1px]"
          role="status"
          aria-live="polite"
        >
          <div className="flex items-center gap-3 rounded-2xl border border-slate-200 bg-white px-5 py-4 text-sm font-medium shadow-lg">
            <Loader2 className="animate-spin text-brand-600" size={18} />
            {busy}
          </div>
        </div>
      )}
      <Modal open={!!unknown} onClose={close} title="Box type not available">
        {unknown && (
          <div className="space-y-4 text-sm text-slate-700">
            <div className="flex gap-3 rounded-xl bg-amber-50 p-3 text-amber-900">
              <AlertTriangle className="mt-0.5 shrink-0" size={18} />
              <p>
                The dieline in <b>{unknown.fileName}</b> doesn't match any box style OpenPack3D
                supports yet
                {unknown.closest && unknown.closest.score > 0.6 ? (
                  <>
                    {" "}
                    (closest: {unknown.closest.name}, {Math.round(unknown.closest.score * 100)}% – a{" "}
                    {Math.round(MATCH_THRESHOLD * 100)}% match is needed)
                  </>
                ) : null}
                .
              </p>
            </div>
            <div>
              <p className="mb-1 font-medium">Box styles that can be recognised automatically:</p>
              <p className="text-xs text-slate-500">{detectableStyles().join(" · ")}</p>
            </div>
            <p className="text-xs text-slate-500">
              Tips: upload the flat dieline artwork on its own (not a mockup photo), unrotated, with
              the cut outline visible. You can also pick a model yourself in the Models tab and
              place the artwork manually.
            </p>
            <div className="flex flex-wrap justify-end gap-2">
              <Button
                onClick={() => {
                  close();
                  useEditor.getState().setLeftTab("models");
                }}
              >
                Choose a model
              </Button>
              <Button
                variant="primary"
                onClick={() => {
                  const s = useEditor.getState();
                  const b = s.side === "inside" ? s.insideBuild : s.build;
                  s.addLayers([layerFromImport(unknown.import, b)]);
                  close();
                }}
              >
                Place on current box anyway
              </Button>
            </div>
          </div>
        )}
      </Modal>
    </>
  );
}
