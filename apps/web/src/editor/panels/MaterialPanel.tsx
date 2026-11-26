import { substrates } from "@openpack3d/document";
import { clsx } from "clsx";
import { ColorInput, Section, Segmented } from "../../components/ui";
import { useEditor } from "../../lib/store";

export function MaterialPanel() {
  const material = useEditor((s) => s.doc.material);
  const kind = useEditor((s) => s.build.kind);
  const setMaterial = useEditor((s) => s.setMaterial);
  const list = substrates.filter((s) => s.kinds.includes(kind));
  return (
    <>
      <Section title={kind === "folding" ? "Board" : "Material"}>
        <div className="grid grid-cols-2 gap-2">
          {list.map((s) => (
            <button
              key={s.id}
              type="button"
              onClick={() => setMaterial({ substrate: s.id, baseColor: null })}
              className={clsx(
                "flex items-center gap-2 rounded-lg border px-2 py-2 text-left text-xs",
                material.substrate === s.id
                  ? "border-brand-500 bg-brand-50 ring-2 ring-brand-100"
                  : "border-slate-200 hover:border-slate-300",
              )}
            >
              <span
                className="h-6 w-6 shrink-0 rounded-md border border-black/10"
                style={{
                  background:
                    s.metalness > 0.5
                      ? `linear-gradient(135deg, ${s.color}, #ffffff 45%, ${s.color})`
                      : s.color,
                  opacity: s.transmission ? 0.6 : 1,
                }}
              />
              <span className="leading-tight">{s.name}</span>
            </button>
          ))}
        </div>
      </Section>
      <Section title="Coating">
        <Segmented
          value={material.coating}
          onChange={(coating) => setMaterial({ coating })}
          options={[
            { value: "matte", label: "Matte" },
            { value: "satin", label: "Satin" },
            { value: "gloss", label: "Gloss" },
          ]}
        />
        <p className="mt-2 text-[11px] text-slate-500">
          Foil, spot UV and emboss are applied per layer in the layer settings.
        </p>
      </Section>
      <Section title="Base colour">
        <ColorInput
          value={material.baseColor}
          allowNone
          onChange={(baseColor) => setMaterial({ baseColor })}
          label="Base colour"
        />
        <p className="mt-2 text-[11px] text-slate-500">
          Colour of the unprinted {kind === "folding" ? "board" : "material"}. Leave empty for the
          natural colour.
        </p>
      </Section>
    </>
  );
}
