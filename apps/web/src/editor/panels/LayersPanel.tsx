import type { Layer } from "@openpack3d/document";
import { clsx } from "clsx";
import {
  ArrowDown,
  ArrowUp,
  Barcode,
  Eye,
  EyeOff,
  Image as ImageIcon,
  Layers,
  Lock,
  PenTool,
  Shapes,
  Sparkles,
  Type,
} from "lucide-react";
import { Empty, IconButton, Section } from "../../components/ui";
import { useEditor } from "../../lib/store";
import { LayerProperties } from "./LayerProperties";

const icon = (l: Layer) =>
  l.type === "image" ? (
    <ImageIcon size={14} />
  ) : l.type === "text" ? (
    <Type size={14} />
  ) : l.type === "svg" ? (
    <PenTool size={14} />
  ) : l.type === "code" ? (
    <Barcode size={14} />
  ) : (
    <Shapes size={14} />
  );

export function LayersPanel() {
  const layers = useEditor((s) => s.doc[s.side].layers);
  const selection = useEditor((s) => s.selection);
  const select = useEditor((s) => s.select);
  const update = useEditor((s) => s.updateLayer);
  const move = useEditor((s) => s.moveLayer);
  const side = useEditor((s) => s.side);
  const build = useEditor((s) => (s.side === "inside" ? s.insideBuild : s.build));
  const ordered = [...layers].reverse();
  return (
    <>
      <Section title={`${side === "inside" ? "Inside" : "Outside"} layers (${layers.length})`}>
        {ordered.length === 0 ? (
          <Empty icon={<Layers className="text-slate-300" />} title="No layers yet">
            Upload artwork or add text from the Design tab.
          </Empty>
        ) : (
          <ul className="space-y-1" role="listbox" aria-label="Layers">
            {ordered.map((l) => {
              const active = selection.includes(l.id);
              const panel =
                build.panels.find((p) => p.id === l.anchor?.panelId)?.name ??
                (l.anchor?.panelId === "*" ? "Dieline" : "");
              return (
                <li
                  key={l.id}
                  role="option"
                  aria-selected={active}
                  onClick={(e) =>
                    select(
                      e.shiftKey || e.metaKey
                        ? active
                          ? selection.filter((x) => x !== l.id)
                          : [...selection, l.id]
                        : [l.id],
                    )
                  }
                  className={clsx(
                    "group flex cursor-pointer items-center gap-2 rounded-lg px-2 py-1.5 text-sm",
                    active ? "bg-brand-50 text-brand-800" : "hover:bg-slate-50",
                    !l.visible && "opacity-50",
                  )}
                >
                  <span className="text-slate-400">{icon(l)}</span>
                  <span className="min-w-0 flex-1">
                    <span className="block truncate text-xs font-medium">{l.name}</span>
                    <span className="block truncate text-[10px] text-slate-400">
                      {panel}
                      {l.finish !== "none" && " · "}
                      {l.finish !== "none" && <Sparkles size={9} className="inline" />}{" "}
                      {l.finish !== "none" ? l.finish : ""}
                    </span>
                  </span>
                  {l.locked && <Lock size={12} className="text-slate-400" />}
                  <span
                    className="flex group-focus-within:opacity-100 group-hover:opacity-100 pointer-fine:opacity-0"
                    onClick={(e) => e.stopPropagation()}
                  >
                    <IconButton label="Bring forward" onClick={() => move(l.id, "up")}>
                      <ArrowUp size={13} />
                    </IconButton>
                    <IconButton label="Send backward" onClick={() => move(l.id, "down")}>
                      <ArrowDown size={13} />
                    </IconButton>
                  </span>
                  <IconButton
                    label={l.visible ? "Hide" : "Show"}
                    onClick={(e) => {
                      e.stopPropagation();
                      update(l.id, { visible: !l.visible });
                    }}
                  >
                    {l.visible ? <Eye size={13} /> : <EyeOff size={13} />}
                  </IconButton>
                </li>
              );
            })}
          </ul>
        )}
      </Section>
      <LayerProperties />
    </>
  );
}
