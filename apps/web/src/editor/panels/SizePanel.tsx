import { getStructure } from "@openpack3d/geometry";
import { Download } from "lucide-react";
import { useState } from "react";
import { toast } from "sonner";
import { Button, Field, NumberInput, Section, Segmented } from "../../components/ui";
import { exportDielineDxf, exportDielineSvg, exportPrintPdf } from "../../export/print";
import { downloadBlob, safeFileName } from "../../lib/files";
import { useEditor } from "../../lib/store";
import { formatLength, fromUnits, toUnits, type Units } from "../../lib/units";

const PRESETS: Record<string, { label: string; params: Record<string, number> }[]> = {
  "shipping-box": [
    { label: "Small 300×200×150", params: { L: 300, W: 200, H: 150 } },
    { label: "Medium 400×300×250", params: { L: 400, W: 300, H: 250 } },
    { label: "Large 600×400×400", params: { L: 600, W: 400, H: 400 } },
  ],
  "mailer-box": [
    { label: "Apparel 300×220×80", params: { L: 300, W: 220, H: 80 } },
    { label: "Subscription 250×180×70", params: { L: 250, W: 180, H: 70 } },
    { label: "Shoe 340×200×120", params: { L: 340, W: 200, H: 120 } },
  ],
  "snap-lock-bottom": [
    { label: "Bottle 80×80×250", params: { L: 80, W: 80, H: 250 } },
    { label: "Cosmetics 60×40×150", params: { L: 60, W: 40, H: 150 } },
  ],
  "gable-box": [
    { label: "Party favour 100×60×80", params: { L: 100, W: 60, H: 80 } },
    { label: "Bakery 200×120×120", params: { L: 200, W: 120, H: 120 } },
  ],
  "display-box": [
    { label: "Counter 220×160×60", params: { L: 220, W: 160, H: 60, T: 220 } },
    { label: "Snack PDQ 300×200×80", params: { L: 300, W: 200, H: 80, T: 260 } },
  ],
  "reverse-tuck-end": [
    { label: "Cosmetics 50×50×150", params: { L: 50, W: 50, H: 150 } },
    { label: "Tea 70×50×120", params: { L: 70, W: 50, H: 120 } },
    { label: "Lamp 100×60×160", params: { L: 100, W: 60, H: 160 } },
    { label: "Phone 90×30×170", params: { L: 90, W: 30, H: 170 } },
  ],
  "straight-tuck-end": [
    { label: "Soap 90×35×60", params: { L: 90, W: 35, H: 60 } },
    { label: "Supplement 60×60×120", params: { L: 60, W: 60, H: 120 } },
  ],
  tray: [
    { label: "Chocolates 150×100×30", params: { L: 150, W: 100, H: 30 } },
    { label: "Bakery 200×200×50", params: { L: 200, W: 200, H: 50 } },
  ],
  can: [
    { label: "Standard 330 ml", params: { D: 66, H: 115 } },
    { label: "Sleek 330 ml", params: { D: 58, H: 146 } },
    { label: "Tall 500 ml", params: { D: 66, H: 168 } },
  ],
  bottle: [
    { label: "Water 500 ml", params: { D: 65, H: 210, N: 28 } },
    { label: "Wine 750 ml", params: { D: 75, H: 300, N: 30 } },
  ],
};

export function SizePanel() {
  const doc = useEditor((s) => s.doc);
  const build = useEditor((s) => s.build);
  const setParams = useEditor((s) => s.setParams);
  const setUnits = useEditor((s) => s.setUnits);
  const [busy, setBusy] = useState(false);
  const def = getStructure(doc.structure.id);
  const u = doc.units as Units;
  const entries = Object.entries(def.params);
  const size = entries.filter(([, p]) => p.group === "size");
  const advanced = entries.filter(([, p]) => p.group === "advanced");

  const input = ([key, spec]: (typeof entries)[number]) => (
    <Field key={key} label={spec.label}>
      <NumberInput
        ariaLabel={spec.label}
        value={
          spec.unit === "mm"
            ? toUnits(doc.structure.params[key] ?? spec.default, u)
            : (doc.structure.params[key] ?? spec.default)
        }
        min={spec.unit === "mm" ? toUnits(spec.min, u) : spec.min}
        max={spec.unit === "mm" ? toUnits(spec.max, u) : spec.max}
        step={spec.unit === "mm" ? (u === "mm" ? (spec.step ?? 1) : 0.1) : 1}
        suffix={spec.unit === "mm" ? u : undefined}
        onCommit={(v) => setParams({ [key]: spec.unit === "mm" ? fromUnits(v, u) : v })}
      />
    </Field>
  );

  const download = async (kind: "svg" | "dxf" | "pdf") => {
    setBusy(true);
    try {
      const name = safeFileName(`${doc.name}-dieline`);
      if (kind === "svg") downloadBlob(exportDielineSvg(build), `${name}.svg`);
      else if (kind === "dxf") downloadBlob(exportDielineDxf(build), `${name}.dxf`);
      else downloadBlob(await exportPrintPdf(doc, build), `${name}.pdf`);
    } catch (err) {
      toast.error((err as Error).message);
    } finally {
      setBusy(false);
    }
  };

  const b = build.dieline.bounds;
  return (
    <>
      <Section
        title="Dimensions"
        actions={
          <Segmented
            size="sm"
            value={u}
            onChange={setUnits}
            options={[
              { value: "mm", label: "mm" },
              { value: "cm", label: "cm" },
              { value: "in", label: "in" },
            ]}
          />
        }
      >
        <div className="grid grid-cols-3 gap-2">{size.map(input)}</div>
        <p className="mt-2 text-[11px] text-slate-500">
          Inner dimensions of the finished pack. Artwork re-flows automatically when you change
          them.
        </p>
      </Section>
      {PRESETS[def.id] && (
        <Section title="Common sizes">
          <div className="flex flex-wrap gap-1.5">
            {PRESETS[def.id]!.map((p) => (
              <button
                key={p.label}
                type="button"
                className="rounded-full border border-slate-200 px-2.5 py-1 text-xs hover:border-brand-400 hover:bg-brand-50"
                onClick={() => setParams(p.params, `preset:${p.label}`)}
              >
                {p.label}
              </button>
            ))}
          </div>
        </Section>
      )}
      {advanced.length > 0 && (
        <Section title="Advanced">
          <div className="grid grid-cols-2 gap-2">{advanced.map(input)}</div>
        </Section>
      )}
      <Section title="Dieline">
        <dl className="mb-3 grid grid-cols-2 gap-y-1 text-xs">
          <dt className="text-slate-500">
            {build.kind === "folding" ? "Flat sheet" : "Label area"}
          </dt>
          <dd className="text-right font-medium tabular-nums">
            {formatLength(b.width, u)} × {formatLength(b.height, u)}
          </dd>
          <dt className="text-slate-500">Bleed</dt>
          <dd className="text-right tabular-nums">{formatLength(build.artboard.bleed, u)}</dd>
          <dt className="text-slate-500">Safe zone</dt>
          <dd className="text-right tabular-nums">{formatLength(build.artboard.safe, u)}</dd>
          <dt className="text-slate-500">Panels</dt>
          <dd className="text-right tabular-nums">{build.panels.length}</dd>
        </dl>
        <div className="grid grid-cols-3 gap-2">
          <Button
            size="sm"
            disabled={busy}
            icon={<Download size={13} />}
            onClick={() => download("pdf")}
          >
            PDF
          </Button>
          <Button
            size="sm"
            disabled={busy}
            icon={<Download size={13} />}
            onClick={() => download("svg")}
          >
            SVG
          </Button>
          <Button
            size="sm"
            disabled={busy}
            icon={<Download size={13} />}
            onClick={() => download("dxf")}
          >
            DXF
          </Button>
        </div>
        <p className="mt-2 text-[11px] text-slate-500">
          PDF includes your artwork, cut and fold lines and a plate per special finish. SVG/DXF are
          vector dielines for cutting tables and design apps.
        </p>
      </Section>
    </>
  );
}
