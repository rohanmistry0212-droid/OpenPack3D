import {
  finishLabels,
  fitToPanel,
  fitToSheet,
  splitImageIntoPanels,
  SHEET,
  type Finish,
  type Fit,
  type Layer,
} from "@openpack3d/document";
import {
  AlignCenter,
  AlignLeft,
  AlignRight,
  Copy,
  FlipHorizontal,
  FlipVertical,
  Lock,
  Scissors,
  Trash2,
  Unlock,
} from "lucide-react";
import { toast } from "sonner";
import {
  Button,
  ColorInput,
  Field,
  IconButton,
  NumberInput,
  Section,
  Segmented,
  Select,
  Toggle,
} from "../../components/ui";
import { validateCode } from "../../lib/codes";
import { FONT_FAMILIES, ensureFont } from "../../lib/fonts";
import { currentSurfaceBuild, useEditor } from "../../lib/store";
import { fromUnits, toUnits, type Units } from "../../lib/units";

const PT = 0.3528;

export function LayerProperties() {
  const selection = useEditor((s) => s.selection);
  const layers = useEditor((s) => s.doc[s.side].layers);
  const units = useEditor((s) => s.doc.units) as Units;
  const update = useEditor((s) => s.updateLayer);
  const removeLayers = useEditor((s) => s.removeLayers);
  const duplicateLayers = useEditor((s) => s.duplicateLayers);
  const replaceLayer = useEditor((s) => s.replaceLayer);
  const selected = layers.filter((l) => selection.includes(l.id));

  if (selected.length === 0) return null;
  if (selected.length > 1) {
    return (
      <Section title={`${selected.length} layers selected`}>
        <div className="flex gap-2">
          <Button size="sm" icon={<Copy size={13} />} onClick={() => duplicateLayers(selection)}>
            Duplicate
          </Button>
          <Button
            size="sm"
            variant="danger"
            icon={<Trash2 size={13} />}
            onClick={() => removeLayers(selection)}
          >
            Delete
          </Button>
        </div>
      </Section>
    );
  }
  const l = selected[0]!;
  const build = currentSurfaceBuild();
  const set = (patch: Partial<Layer>, key?: string) =>
    update(l.id, patch, { mergeKey: key ?? `prop:${l.id}:${Object.keys(patch).join()}` });
  const len = (mm: number) => toUnits(mm, units);
  const panelName =
    l.anchor?.panelId === SHEET
      ? "Whole dieline"
      : (build.panels.find((p) => p.id === l.anchor?.panelId)?.name ?? "—");

  return (
    <Section
      title={l.name}
      actions={
        <div className="flex">
          <IconButton
            label={l.locked ? "Unlock" : "Lock"}
            onClick={() => set({ locked: !l.locked })}
          >
            {l.locked ? <Lock size={14} /> : <Unlock size={14} />}
          </IconButton>
          <IconButton label="Flip horizontally" onClick={() => set({ flipX: !l.flipX })}>
            <FlipHorizontal size={14} />
          </IconButton>
          <IconButton label="Flip vertically" onClick={() => set({ flipY: !l.flipY })}>
            <FlipVertical size={14} />
          </IconButton>
          <IconButton label="Duplicate" onClick={() => duplicateLayers([l.id])}>
            <Copy size={14} />
          </IconButton>
          <IconButton label="Delete" onClick={() => removeLayers([l.id])}>
            <Trash2 size={14} className="text-red-600" />
          </IconButton>
        </div>
      }
    >
      <div className="space-y-3">
        {l.type === "text" && (
          <>
            <textarea
              aria-label="Text"
              className="min-h-16 w-full rounded-md border border-slate-200 p-2 text-sm outline-none focus:border-brand-500 focus:ring-2 focus:ring-brand-100"
              defaultValue={l.text}
              key={`${l.id}:${l.text}`}
              onBlur={(e) =>
                e.target.value !== l.text &&
                set({ text: e.target.value, name: e.target.value.slice(0, 24) || "Text" })
              }
            />
            <div className="grid grid-cols-2 gap-2">
              <Field label="Font">
                <Select
                  value={l.fontFamily}
                  onChange={async (v) => {
                    await ensureFont(v, l.fontWeight);
                    set({ fontFamily: v });
                  }}
                  options={FONT_FAMILIES.map((f) => ({ value: f, label: f }))}
                />
              </Field>
              <Field label="Size">
                <NumberInput
                  value={l.fontSize / PT}
                  min={2}
                  max={2000}
                  step={0.5}
                  suffix="pt"
                  onCommit={(v) => set({ fontSize: v * PT })}
                />
              </Field>
              <Field label="Weight">
                <Select
                  value={String(l.fontWeight)}
                  onChange={(v) => set({ fontWeight: Number(v) })}
                  options={[
                    { value: "400", label: "Regular" },
                    { value: "700", label: "Bold" },
                    { value: "900", label: "Black" },
                  ]}
                />
              </Field>
              <Field label="Colour">
                <ColorInput value={l.fill} onChange={(v) => v && set({ fill: v })} />
              </Field>
            </div>
            <div className="flex items-center justify-between">
              <Segmented
                size="sm"
                value={l.align}
                onChange={(v) => set({ align: v })}
                options={[
                  { value: "left", label: <AlignLeft size={13} />, title: "Align left" },
                  { value: "center", label: <AlignCenter size={13} />, title: "Centre" },
                  { value: "right", label: <AlignRight size={13} />, title: "Align right" },
                ]}
              />
              <Segmented
                size="sm"
                value={l.fontStyle}
                onChange={(v) => set({ fontStyle: v })}
                options={[
                  { value: "normal", label: "Normal" },
                  { value: "italic", label: <i>Italic</i> },
                ]}
              />
            </div>
          </>
        )}
        {l.type === "shape" && (
          <div className="grid grid-cols-2 gap-2">
            <Field label="Fill">
              <ColorInput value={l.fill} onChange={(v) => v && set({ fill: v })} />
            </Field>
            <Field label="Outline">
              <ColorInput
                value={l.stroke}
                allowNone
                onChange={(v) =>
                  set({ stroke: v, strokeWidth: v ? Math.max(l.strokeWidth, 0.5) : 0 })
                }
              />
            </Field>
            {l.stroke && (
              <Field label="Outline width">
                <NumberInput
                  value={len(l.strokeWidth)}
                  min={0}
                  max={50}
                  step={0.1}
                  suffix={units}
                  onCommit={(v) => set({ strokeWidth: fromUnits(v, units) })}
                />
              </Field>
            )}
            {l.shape === "rect" && (
              <Field label="Corner radius">
                <NumberInput
                  value={len(l.cornerRadius)}
                  min={0}
                  max={500}
                  step={0.5}
                  suffix={units}
                  onCommit={(v) => set({ cornerRadius: fromUnits(v, units) })}
                />
              </Field>
            )}
          </div>
        )}
        {l.type === "code" && (
          <div className="space-y-2">
            <Field label={l.format === "qr" ? "QR content" : "Number"}>
              <input
                className="h-8 w-full rounded-md border border-slate-200 px-2 text-sm"
                defaultValue={l.value}
                key={`${l.id}:${l.value}`}
                onBlur={(e) => {
                  const err = validateCode(l.format, e.target.value);
                  if (err) toast.error(err);
                  else set({ value: e.target.value });
                }}
              />
            </Field>
            <div className="grid grid-cols-2 gap-2">
              <Field label="Bars">
                <ColorInput value={l.fill} onChange={(v) => v && set({ fill: v })} />
              </Field>
              <Field label="Background">
                <ColorInput value={l.background} onChange={(v) => v && set({ background: v })} />
              </Field>
            </div>
          </div>
        )}
        <div className="grid grid-cols-2 gap-2">
          <Field label="X">
            <NumberInput
              value={len(l.x)}
              step={0.5}
              suffix={units}
              onCommit={(v) => set({ x: fromUnits(v, units) })}
            />
          </Field>
          <Field label="Y">
            <NumberInput
              value={len(l.y)}
              step={0.5}
              suffix={units}
              onCommit={(v) => set({ y: fromUnits(v, units) })}
            />
          </Field>
          <Field label="Width">
            <NumberInput
              value={len(l.width)}
              min={0.01}
              step={0.5}
              suffix={units}
              onCommit={(v) =>
                set(
                  l.type === "text"
                    ? { width: fromUnits(v, units) }
                    : { width: fromUnits(v, units) },
                )
              }
            />
          </Field>
          <Field label="Height">
            <NumberInput
              value={len(l.height)}
              min={0.01}
              step={0.5}
              suffix={units}
              disabled={l.type === "text"}
              onCommit={(v) => set({ height: fromUnits(v, units) })}
            />
          </Field>
          <Field label="Rotation">
            <NumberInput
              value={l.rotation}
              min={-360}
              max={360}
              step={1}
              suffix="°"
              onCommit={(v) => set({ rotation: ((v % 360) + 360) % 360 })}
            />
          </Field>
          <Field label="Opacity">
            <NumberInput
              value={Math.round(l.opacity * 100)}
              min={0}
              max={100}
              step={5}
              suffix="%"
              onCommit={(v) => set({ opacity: v / 100 })}
            />
          </Field>
        </div>
        <div className="grid grid-cols-2 gap-2">
          <Field label="Special finish">
            <Select
              value={l.finish}
              onChange={(v) => set({ finish: v as Finish })}
              options={Object.entries(finishLabels).map(([value, label]) => ({
                value: value as Finish,
                label,
              }))}
            />
          </Field>
          <Field label="When resizing">
            <Select
              value={l.fit}
              onChange={(v) => set({ fit: v as Fit }, "fit")}
              options={[
                { value: "scale", label: "Scale with panel" },
                { value: "stretch", label: "Stretch to panel" },
                { value: "fixed", label: "Keep size" },
              ]}
            />
          </Field>
        </div>
        <div className="rounded-lg bg-slate-50 px-3 py-2 text-[11px] text-slate-600">
          Anchored to <b>{panelName}</b>.
          <Toggle
            label="Anchor to whole dieline"
            checked={l.sheetAnchored}
            onChange={(v) => set({ sheetAnchored: v })}
          />
        </div>
        <div className="flex flex-wrap gap-1.5">
          {l.anchor && l.anchor.panelId !== SHEET && (
            <>
              <Button
                size="sm"
                onClick={() =>
                  replaceLayer(l.id, [fitToPanel(l, build, l.anchor!.panelId, "contain")])
                }
              >
                Fit panel
              </Button>
              <Button
                size="sm"
                onClick={() =>
                  replaceLayer(l.id, [fitToPanel(l, build, l.anchor!.panelId, "cover")])
                }
              >
                Fill panel
              </Button>
            </>
          )}
          {build.kind === "folding" && (
            <Button size="sm" onClick={() => replaceLayer(l.id, [fitToSheet(l, build)])}>
              Fit to dieline
            </Button>
          )}
          {l.type === "image" && build.kind === "folding" && (
            <Button
              size="sm"
              variant="primary"
              icon={<Scissors size={13} />}
              title="Cut this artwork into one piece per panel so it stays aligned when the size changes"
              onClick={() => {
                try {
                  const slices = splitImageIntoPanels(l, build);
                  if (!slices.length) return toast.error("The image does not cover any panel.");
                  replaceLayer(l.id, slices);
                  toast.success(
                    `Split into ${slices.length} panel pieces. They will now follow every resize.`,
                  );
                } catch (err) {
                  toast.error((err as Error).message);
                }
              }}
            >
              Split into panels
            </Button>
          )}
        </div>
      </div>
    </Section>
  );
}
