import { preflight, type PreflightIssue } from "@openpack3d/document";
import { clsx } from "clsx";
import { AlertCircle, AlertTriangle, CheckCircle2, Info } from "lucide-react";
import { useMemo } from "react";
import { Section } from "../../components/ui";
import { useEditor } from "../../lib/store";

export function usePreflight(): PreflightIssue[] {
  const doc = useEditor((s) => s.doc);
  const build = useEditor((s) => s.build);
  return useMemo(() => preflight(doc, build), [doc, build]);
}

const ICON = { error: AlertCircle, warning: AlertTriangle, info: Info };

export function CheckPanel() {
  const issues = usePreflight();
  const select = useEditor((s) => s.select);
  const setSide = useEditor((s) => s.setSide);
  const setView = useEditor((s) => s.setView);
  const counts = {
    error: issues.filter((i) => i.severity === "error").length,
    warning: issues.filter((i) => i.severity === "warning").length,
  };
  return (
    <Section title="Print check">
      {issues.length === 0 ||
      (counts.error === 0 &&
        counts.warning === 0 &&
        issues.every((i) => i.code !== "empty-surface")) ? (
        <div className="mb-3 flex items-center gap-2 rounded-lg bg-emerald-50 px-3 py-2 text-sm text-emerald-800">
          <CheckCircle2 size={16} /> Ready for print – no problems found.
        </div>
      ) : (
        <p className="mb-3 text-xs text-slate-600">
          {counts.error} error{counts.error === 1 ? "" : "s"}, {counts.warning} warning
          {counts.warning === 1 ? "" : "s"}. Click an item to select the layer.
        </p>
      )}
      <ul className="space-y-1.5">
        {issues.map((i) => {
          const Icon = ICON[i.severity];
          return (
            <li key={i.id}>
              <button
                type="button"
                disabled={!i.layerId}
                onClick={() => {
                  if (!i.layerId) return;
                  setSide(i.side);
                  setView("split");
                  setTimeout(() => select([i.layerId!]), 0);
                }}
                className={clsx(
                  "flex w-full gap-2 rounded-lg border px-2.5 py-2 text-left text-xs",
                  i.severity === "error" && "border-red-200 bg-red-50 text-red-900",
                  i.severity === "warning" && "border-amber-200 bg-amber-50 text-amber-900",
                  i.severity === "info" && "border-slate-200 bg-white text-slate-700",
                )}
              >
                <Icon size={14} className="mt-0.5 shrink-0" />
                <span>
                  {i.side === "inside" && <b>Inside: </b>}
                  {i.message}
                </span>
              </button>
            </li>
          );
        })}
      </ul>
    </Section>
  );
}
