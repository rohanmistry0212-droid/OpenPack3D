import {
  buildStructure,
  dielineToSvg,
  structures,
  type StructureCategory,
} from "@openpack3d/geometry";
import { clsx } from "clsx";
import { useMemo, useState } from "react";
import { StructurePreview } from "../../catalog/StructurePreview";
import { Section, TextInput } from "../../components/ui";
import { useEditor } from "../../lib/store";

const CATEGORY_LABEL: Record<StructureCategory, string> = {
  box: "Boxes",
  tray: "Trays",
  sleeve: "Sleeves",
  pouch: "Pouches",
  can: "Cans",
  bottle: "Bottles",
  jar: "Jars",
  tube: "Tubes",
};

/** Dieline preview generated from the real geometry – no static thumbnails to maintain. */
export function StructureThumb({ id, className }: { id: string; className?: string }) {
  const src = useMemo(() => {
    const b = buildStructure(id);
    const svg = dielineToSvg(b.dieline, b.artboard, {
      strokeWidth: Math.max(b.artboard.width, b.artboard.height) / 160,
    });
    return `data:image/svg+xml;charset=utf-8,${encodeURIComponent(svg)}`;
  }, [id]);
  return (
    <img
      src={src}
      alt=""
      className={clsx("h-full w-full object-contain", className)}
      draggable={false}
    />
  );
}

export function ModelsPanel() {
  const current = useEditor((s) => s.doc.structure.id);
  const setStructure = useEditor((s) => s.setStructure);
  const [q, setQ] = useState("");
  const groups = useMemo(() => {
    const list = structures.filter((s) =>
      `${s.name} ${s.category} ${s.description}`.toLowerCase().includes(q.toLowerCase()),
    );
    const map = new Map<StructureCategory, typeof list>();
    for (const s of list) map.set(s.category, [...(map.get(s.category) ?? []), s]);
    return [...map.entries()];
  }, [q]);
  return (
    <>
      <Section>
        <TextInput
          placeholder="Search models…"
          value={q}
          onChange={(e) => setQ(e.target.value)}
          aria-label="Search models"
        />
      </Section>
      {groups.map(([cat, list]) => (
        <Section key={cat} title={CATEGORY_LABEL[cat]}>
          <div className="grid grid-cols-1 gap-2">
            {list.map((s) => (
              <button
                key={s.id}
                type="button"
                onClick={() => setStructure(s.id)}
                className={clsx(
                  "group flex flex-col overflow-hidden rounded-xl border text-left transition-[border-color,box-shadow,transform] duration-200 active:scale-[0.99]",
                  s.id === current
                    ? "border-brand-500 ring-2 ring-brand-100"
                    : "border-slate-200 hover:border-slate-300 hover:shadow-sm",
                )}
                title={s.description}
              >
                <StructurePreview id={s.id} className="bg-[#f2f2f2] p-2" />
                <div className="px-2 py-1.5">
                  <div className="truncate text-xs font-medium text-slate-800">{s.name}</div>
                  {s.reference && <div className="text-[10px] text-slate-400">{s.reference}</div>}
                </div>
              </button>
            ))}
          </div>
        </Section>
      ))}
    </>
  );
}
