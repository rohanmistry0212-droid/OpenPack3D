import { polygonBounds } from "@openpack3d/geometry";
import {
  Barcode,
  Circle,
  ImagePlus,
  QrCode,
  Square,
  Triangle,
  Type,
  Upload,
  Wand2,
} from "lucide-react";
import { useRef, useState } from "react";
import { toast } from "sonner";
import { Button, ColorInput, Modal, Section, Segmented } from "../../components/ui";
import { ACCEPT_ATTR, importFile, pdfPageCount } from "../../import/importFile";
import {
  layerFromImport,
  looksLikeDieline,
  newCode,
  newShape,
  newText,
  panelBackground,
} from "../../lib/layers";
import { currentSurfaceBuild, useEditor } from "../../lib/store";
import { LayerProperties } from "./LayerProperties";
import { autoDetectAndApply } from "../../detect/flow";

export function DesignPanel() {
  const side = useEditor((s) => s.side);
  const setSide = useEditor((s) => s.setSide);
  const build = useEditor((s) => s.build);
  const selection = useEditor((s) => s.selection);
  const background = useEditor((s) => s.doc[s.side].background);
  const setSurfaceBackground = useEditor((s) => s.setSurfaceBackground);
  const addLayers = useEditor((s) => s.addLayers);
  const fileRef = useRef<HTMLInputElement>(null);
  const detectRef = useRef<HTMLInputElement>(null);
  const [pdfPick, setPdfPick] = useState<{ file: File; pages: number } | null>(null);
  const [panelFill, setPanelFill] = useState("#7c3aed");

  const insideAllowed = build.kind === "folding" && build.insidePrint;

  const handleFiles = async (files: File[]) => {
    for (const f of files) {
      if (/\.(pdf|ai)$/i.test(f.name)) {
        try {
          const pages = await pdfPageCount(f);
          if (pages > 1) {
            setPdfPick({ file: f, pages });
            continue;
          }
        } catch {
          /* fall through: importFile reports the error */
        }
      }
      await addFile(f);
    }
  };

  const addFile = async (f: File, page?: number) => {
    // First artwork in an empty project: recognise the box style from the dieline and apply it.
    const st = useEditor.getState();
    if (
      !page &&
      st.doc.outside.layers.length === 0 &&
      st.doc.inside.layers.length === 0 &&
      !st.doc.outside.background
    ) {
      await autoDetectAndApply(f);
      return;
    }
    const id = toast.loading(`Importing ${f.name}…`);
    try {
      const res = await importFile(f, { page });
      const b = currentSurfaceBuild();
      const layer = layerFromImport(res, b);
      addLayers([layer]);
      if (looksLikeDieline(res, b) && b.kind === "folding") {
        toast.success(`${f.name} matches the dieline – placed edge to edge.`, {
          id,
          description:
            "Use “Split into panels” in the layer settings to keep it registered when you resize the box.",
          duration: 7000,
        });
      } else {
        toast.success(`Added ${f.name}`, { id });
      }
    } catch (err) {
      toast.error((err as Error).message, { id });
    }
  };

  const addPanelFill = (panelId: string) => {
    const b = currentSurfaceBuild();
    const layer = panelBackground(b, panelId, panelFill);
    addLayers([layer]);
    // Put colour fills underneath existing artwork.
    useEditor.getState().moveLayer(layer.id, "bottom");
  };

  return (
    <>
      {insideAllowed && (
        <Section>
          <Segmented
            value={side}
            onChange={setSide}
            options={[
              { value: "outside", label: "Outside", title: "Print on the outside of the box" },
              { value: "inside", label: "Inside", title: "Print on the inside (seen when opened)" },
            ]}
          />
        </Section>
      )}
      {selection.length > 0 && <LayerProperties />}
      <Section title="Upload artwork">
        <input
          ref={fileRef}
          type="file"
          multiple
          hidden
          accept={ACCEPT_ATTR}
          onChange={(e) => {
            const files = Array.from(e.target.files ?? []);
            e.target.value = "";
            void handleFiles(files);
          }}
        />
        <button
          type="button"
          onClick={() => fileRef.current?.click()}
          className="flex w-full flex-col items-center gap-2 rounded-xl border-2 border-dashed border-brand-200 bg-brand-50/50 px-4 py-6 text-center transition hover:border-brand-400 hover:bg-brand-50"
        >
          <Upload className="text-brand-600" size={22} />
          <span className="text-sm font-medium text-brand-700">Upload images or design files</span>
          <span className="text-[11px] text-slate-500">
            PNG, JPG, WebP, SVG, PDF, AI, PSD · up to 200 MB · or drop on the canvas
          </span>
        </button>
        <input
          ref={detectRef}
          type="file"
          hidden
          accept={ACCEPT_ATTR}
          onChange={(e) => {
            const f = e.target.files?.[0];
            e.target.value = "";
            if (f) void autoDetectAndApply(f);
          }}
        />
        <Button
          size="sm"
          className="mt-2 w-full"
          icon={<Wand2 size={13} />}
          onClick={() => detectRef.current?.click()}
        >
          Detect box style from dieline artwork
        </Button>
        <p className="mt-2 text-[11px] text-slate-500">
          Tip: download the dieline (Size tab), design on it in your favourite app, then upload the
          PDF – it lands exactly on the panels.
        </p>
      </Section>
      <Section title="Add">
        <div className="grid grid-cols-4 gap-2">
          <AddTile
            icon={<Type size={18} />}
            label="Heading"
            onClick={() => addLayers([newText(currentSurfaceBuild(), "Your brand", "heading")])}
          />
          <AddTile
            icon={<Type size={14} />}
            label="Text"
            onClick={() =>
              addLayers([newText(currentSurfaceBuild(), "Product description", "body")])
            }
          />
          <AddTile
            icon={<Square size={18} />}
            label="Rectangle"
            onClick={() => addLayers([newShape(currentSurfaceBuild(), "rect")])}
          />
          <AddTile
            icon={<Circle size={18} />}
            label="Ellipse"
            onClick={() => addLayers([newShape(currentSurfaceBuild(), "ellipse")])}
          />
          <AddTile
            icon={<Triangle size={18} />}
            label="Triangle"
            onClick={() => addLayers([newShape(currentSurfaceBuild(), "triangle")])}
          />
          <AddTile
            icon={<QrCode size={18} />}
            label="QR code"
            onClick={() => addLayers([newCode(currentSurfaceBuild(), "qr", "https://example.com")])}
          />
          <AddTile
            icon={<Barcode size={18} />}
            label="EAN-13"
            onClick={() => addLayers([newCode(currentSurfaceBuild(), "ean13", "590123412345")])}
          />
          <AddTile
            icon={<ImagePlus size={18} />}
            label="Image"
            onClick={() => fileRef.current?.click()}
          />
        </div>
      </Section>
      <Section title="Colours">
        <div className="space-y-3">
          <div>
            <span className="mb-1 block text-xs font-medium text-slate-600">
              Whole {side} print colour
            </span>
            <ColorInput
              value={background}
              onChange={setSurfaceBackground}
              allowNone
              label="Surface colour"
            />
          </div>
          <div>
            <span className="mb-1 block text-xs font-medium text-slate-600">Fill a panel</span>
            <div className="mb-2 w-40">
              <ColorInput
                value={panelFill}
                onChange={(v) => v && setPanelFill(v)}
                label="Panel fill colour"
              />
            </div>
            <div className="flex flex-wrap gap-1">
              {currentSurfaceBuild()
                .panels.filter((p) => p.printable !== false)
                .map((p) => {
                  const r = polygonBounds(p.polygon);
                  return (
                    <button
                      key={p.id}
                      type="button"
                      onClick={() => addPanelFill(p.id)}
                      className="rounded-md border border-slate-200 px-2 py-1 text-[11px] hover:border-brand-400 hover:bg-brand-50"
                      title={`${Math.round(r.width)}×${Math.round(r.height)} mm`}
                    >
                      {p.name}
                    </button>
                  );
                })}
            </div>
          </div>
        </div>
      </Section>
      <Modal open={!!pdfPick} onClose={() => setPdfPick(null)} title="Choose a page">
        {pdfPick && (
          <div>
            <p className="mb-3 text-sm text-slate-600">
              “{pdfPick.file.name}” has {pdfPick.pages} pages. Which one should be placed?
            </p>
            <div className="grid grid-cols-6 gap-2">
              {Array.from({ length: Math.min(pdfPick.pages, 60) }, (_, i) => (
                <Button
                  key={i}
                  onClick={() => {
                    const f = pdfPick.file;
                    setPdfPick(null);
                    void addFile(f, i + 1);
                  }}
                >
                  {i + 1}
                </Button>
              ))}
            </div>
          </div>
        )}
      </Modal>
    </>
  );
}

function AddTile({
  icon,
  label,
  onClick,
}: {
  icon: React.ReactNode;
  label: string;
  onClick: () => void;
}) {
  return (
    <button
      type="button"
      onClick={onClick}
      className="flex flex-col items-center gap-1 rounded-lg border border-slate-200 bg-white py-2.5 text-slate-700 transition hover:border-brand-400 hover:bg-brand-50 hover:text-brand-700 active:scale-95"
    >
      {icon}
      <span className="text-[10px] font-medium">{label}</span>
    </button>
  );
}
