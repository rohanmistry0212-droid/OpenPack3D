import { clsx } from "clsx";
import {
  Box,
  ChevronDown,
  CircleCheck,
  Cloud,
  Download,
  HardDrive,
  Layers,
  Loader2,
  Palette,
  PenLine,
  Redo2,
  Ruler,
  Share2,
  ShieldCheck,
  X,
  SunMedium,
  Undo2,
} from "lucide-react";
import { useEffect, useMemo, useRef, useState, type ReactNode } from "react";
import { Link, useNavigate, useParams } from "react-router";
import { toast } from "sonner";
import { Button, IconButton, Loading, Segmented } from "../components/ui";
import { api } from "../lib/api";
import { useSession } from "../lib/auth";
import { loadLocal } from "../lib/localProjects";
import { saveCopy, saveProject } from "../lib/persistence";
import { useEditor, type LeftTab } from "../lib/store";
import { useSurfaceMaps } from "../render/useSurfaceMaps";
import { Viewer, viewerRef } from "../three/Viewer";
import { DesignCanvas } from "./DesignCanvas";
import { CheckPanel, usePreflight } from "./panels/CheckPanel";
import { DesignPanel } from "./panels/DesignPanel";
import { ExportPanel } from "./panels/ExportPanel";
import { LayersPanel } from "./panels/LayersPanel";
import { MaterialPanel } from "./panels/MaterialPanel";
import { ModelsPanel } from "./panels/ModelsPanel";
import { ScenePanel, VIEWS } from "./panels/ScenePanel";
import { SizePanel } from "./panels/SizePanel";
import { ShareModal } from "./ShareModal";
import { VersionsModal } from "./VersionsModal";
import { DetectDialogs } from "../detect/DetectDialogs";
import { autoDetectAndApply, takePendingArtwork } from "../detect/flow";

const TABS: { id: LeftTab; label: string; icon: ReactNode }[] = [
  { id: "models", label: "Models", icon: <Box size={18} /> },
  { id: "size", label: "Size", icon: <Ruler size={18} /> },
  { id: "design", label: "Design", icon: <PenLine size={18} /> },
  { id: "layers", label: "Layers", icon: <Layers size={18} /> },
  { id: "material", label: "Material", icon: <Palette size={18} /> },
  { id: "scene", label: "Scene", icon: <SunMedium size={18} /> },
  { id: "check", label: "Check", icon: <ShieldCheck size={18} /> },
  { id: "export", label: "Export", icon: <Download size={18} /> },
];

function useProjectLoader() {
  const params = useParams();
  const navigate = useNavigate();
  const load = useEditor((s) => s.load);
  const newProject = useEditor((s) => s.newProject);
  const [loading, setLoading] = useState(true);
  useEffect(() => {
    let cancelled = false;
    (async () => {
      setLoading(true);
      try {
        if (params.source === "new" && params.id === "auto") {
          newProject("reverse-tuck-end");
          const file = takePendingArtwork();
          if (file) void autoDetectAndApply(file);
        } else if (params.source === "new") {
          newProject(params.id ?? "reverse-tuck-end");
        } else if (params.source === "local" && params.id) {
          const doc = await loadLocal(params.id);
          if (!doc) throw new Error("This project was not found in this browser.");
          if (!cancelled) load(doc, { id: params.id, source: "local" });
        } else if (params.source === "cloud" && params.id) {
          const p = await api.getProject(params.id);
          if (!cancelled) load(p.document, { id: p.id, source: "cloud", version: p.version });
        } else if (!useEditor.getState().project && !useEditor.getState().dirty) {
          newProject("reverse-tuck-end");
        }
      } catch (err) {
        toast.error((err as Error).message);
        navigate("/", { replace: true });
      } finally {
        if (!cancelled) setLoading(false);
      }
    })();
    return () => {
      cancelled = true;
    };
  }, [params.source, params.id]); // eslint-disable-line react-hooks/exhaustive-deps
  return loading;
}

function useShortcuts(onSave: () => void) {
  useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      const t = e.target as HTMLElement;
      const typing =
        t instanceof HTMLInputElement ||
        t instanceof HTMLTextAreaElement ||
        t instanceof HTMLSelectElement ||
        t.isContentEditable ||
        t.closest("textarea");
      const mod = e.metaKey || e.ctrlKey;
      const s = useEditor.getState();
      if (mod && e.key.toLowerCase() === "s") {
        e.preventDefault();
        onSave();
        return;
      }
      if (typing) return;
      // Fabric's hidden textarea for in-place text editing.
      if (document.activeElement?.getAttribute("data-fabric") === "textarea") return;
      if (mod && e.key.toLowerCase() === "z") {
        e.preventDefault();
        if (e.shiftKey) s.redo();
        else s.undo();
      } else if (mod && e.key.toLowerCase() === "y") {
        e.preventDefault();
        s.redo();
      } else if (mod && e.key.toLowerCase() === "d" && s.selection.length) {
        e.preventDefault();
        s.duplicateLayers(s.selection);
      } else if ((e.key === "Delete" || e.key === "Backspace") && s.selection.length) {
        e.preventDefault();
        s.removeLayers(s.selection);
      } else if (e.key === "Escape") {
        s.select([]);
      } else if (e.key.startsWith("Arrow") && s.selection.length) {
        e.preventDefault();
        const step = e.shiftKey ? 10 : 1;
        const dx = e.key === "ArrowLeft" ? -step : e.key === "ArrowRight" ? step : 0;
        const dy = e.key === "ArrowUp" ? -step : e.key === "ArrowDown" ? step : 0;
        const layers = s.doc[s.side].layers;
        for (const id of s.selection) {
          const l = layers.find((x) => x.id === id);
          if (l && !l.locked)
            s.updateLayer(
              id,
              { x: l.x + dx, y: l.y + dy },
              { mergeKey: `nudge:${s.selection.join()}` },
            );
        }
      }
    };
    window.addEventListener("keydown", onKey);
    return () => window.removeEventListener("keydown", onKey);
  }, [onSave]);
}

export function EditorPage() {
  const loading = useProjectLoader();
  const navigate = useNavigate();
  const session = useSession();
  const doc = useEditor((s) => s.doc);
  const build = useEditor((s) => s.build);
  const insideBuild = useEditor((s) => s.insideBuild);
  const view = useEditor((s) => s.view);
  const setView = useEditor((s) => s.setView);
  const leftTab = useEditor((s) => s.leftTab);
  const setLeftTab = useEditor((s) => s.setLeftTab);
  const setScene = useEditor((s) => s.setScene);
  const setName = useEditor((s) => s.setName);
  const undo = useEditor((s) => s.undo);
  const redo = useEditor((s) => s.redo);
  const canUndo = useEditor((s) => s.past.length > 0);
  const canRedo = useEditor((s) => s.future.length > 0);
  const dirty = useEditor((s) => s.dirty);
  const project = useEditor((s) => s.project);
  const side = useEditor((s) => s.side);
  const [shareOpen, setShareOpen] = useState(false);
  const [historyOpen, setHistoryOpen] = useState(false);
  const [saving, setSaving] = useState(false);
  const [saveMenu, setSaveMenu] = useState(false);
  const saveMenuRef = useRef<HTMLDivElement>(null);
  // On phones the tool panel is a bottom sheet over the viewer, opened by tapping a tool.
  const [sheetOpen, setSheetOpen] = useState(false);
  const issues = usePreflight();
  const problemCount = issues.filter((i) => i.severity !== "info").length;

  // Panel outlines for texture edge padding (the inside is authored mirrored).
  const outsidePanels = useMemo(
    () => (build.kind === "folding" ? build.panels.map((p) => p.polygon) : undefined),
    [build],
  );
  const insidePanels = useMemo(
    () => (insideBuild.kind === "folding" ? insideBuild.panels.map((p) => p.polygon) : undefined),
    [insideBuild],
  );
  const outsideMaps = useSurfaceMaps(
    doc.outside,
    build.artboard,
    doc.material,
    build.kind,
    4096,
    120,
    outsidePanels,
  );
  const insideMaps = useSurfaceMaps(
    build.kind === "folding" ? doc.inside : null,
    build.artboard,
    doc.material,
    build.kind,
    4096,
    120,
    insidePanels,
  );

  const save = async (target?: "local" | "cloud", copy = false) => {
    setSaving(true);
    setSaveMenu(false);
    try {
      const ref = copy ? await saveCopy(target ?? "local") : await saveProject(target);
      navigate(`/editor/${ref.source}/${ref.id}`, { replace: true });
      toast.success(ref.source === "cloud" ? "Saved to your account" : "Saved in this browser");
    } catch (err) {
      toast.error((err as Error).message);
    } finally {
      setSaving(false);
    }
  };
  const saveRef = useRef(save);
  saveRef.current = save;
  useShortcuts(() => void saveRef.current());

  // Autosave local projects; warn before leaving with unsaved cloud changes.
  useEffect(() => {
    if (!dirty || project?.source !== "local") return;
    const t = setTimeout(() => void saveProject("local").catch(() => undefined), 4000);
    return () => clearTimeout(t);
  }, [dirty, doc, project]);
  useEffect(() => {
    const onUnload = (e: BeforeUnloadEvent) => {
      if (useEditor.getState().dirty) e.preventDefault();
    };
    window.addEventListener("beforeunload", onUnload);
    return () => window.removeEventListener("beforeunload", onUnload);
  }, []);

  useEffect(() => {
    if (!saveMenu) return;
    const onDown = (e: PointerEvent) => {
      if (!saveMenuRef.current?.contains(e.target as Node)) setSaveMenu(false);
    };
    const onKey = (e: KeyboardEvent) => e.key === "Escape" && setSaveMenu(false);
    window.addEventListener("pointerdown", onDown);
    window.addEventListener("keydown", onKey);
    return () => {
      window.removeEventListener("pointerdown", onDown);
      window.removeEventListener("keydown", onKey);
    };
  }, [saveMenu]);

  if (loading) {
    return <Loading label="Loading project…" />;
  }

  const viewer = (
    <div className="relative h-full w-full">
      <Viewer
        build={build}
        material={doc.material}
        outsideMaps={outsideMaps}
        insideMaps={insideMaps}
        scene={doc.scene}
        units={doc.units}
        onCameraChange={(camera) => setScene({ camera }, "camera")}
      />
      <div className="absolute top-2 right-2 flex flex-col gap-0.5 rounded-xl sm:top-3 sm:right-3 sm:gap-1 border border-slate-200 bg-white/95 p-1 shadow-sm">
        {VIEWS.slice(0, 6).map((v) => (
          <button
            key={v.id}
            type="button"
            className="rounded-md px-2 py-1 text-[11px] text-slate-600 transition-colors hover:bg-slate-100 active:bg-slate-200"
            onClick={() => viewerRef.current?.flyTo(v.az, v.polar)}
          >
            {v.label}
          </button>
        ))}
      </div>
      {!outsideMaps && (doc.outside.layers.length > 0 || doc.outside.background) && (
        <div
          className="pointer-events-none absolute top-3 left-1/2 flex -translate-x-1/2 animate-fade-in items-center gap-2 rounded-full border border-slate-200 bg-white/95 px-3 py-1.5 text-xs text-slate-600 shadow-sm"
          style={{ animationDelay: "250ms" }}
          role="status"
        >
          <Loader2 size={12} className="animate-spin text-brand-600" />
          Applying artwork…
        </div>
      )}
      {build.kind === "folding" && (
        <div className="absolute bottom-4 left-1/2 flex -translate-x-1/2 items-center gap-2 rounded-full border border-slate-200 bg-white/95 px-3 py-2 shadow-sm sm:gap-3 sm:px-4">
          <span className="text-xs text-slate-500">Open</span>
          <input
            type="range"
            min={0}
            max={1}
            step={0.01}
            value={doc.scene.fold}
            aria-label="Fold"
            className="w-28 sm:w-48"
            onChange={(e) => setScene({ fold: Number(e.target.value) }, "fold")}
          />
          <span className="text-xs text-slate-500">Closed</span>
        </div>
      )}
    </div>
  );

  return (
    <div className="flex h-full flex-col">
      <header className="flex h-14 shrink-0 items-center gap-1.5 border-b border-slate-200 bg-white px-2 sm:gap-3 sm:px-3">
        <Link
          to="/"
          className="flex shrink-0 items-center gap-2 font-semibold text-slate-900"
          title="All projects"
        >
          <Logo />
          <span className="hidden xl:inline">OpenPack3D</span>
        </Link>
        <div className="mx-1 hidden h-6 w-px bg-slate-200 sm:block" />
        <input
          aria-label="Project name"
          key={doc.name}
          defaultValue={doc.name}
          onBlur={(e) => e.target.value !== doc.name && setName(e.target.value)}
          onKeyDown={(e) => e.key === "Enter" && (e.target as HTMLInputElement).blur()}
          className="w-full max-w-56 min-w-0 flex-1 truncate rounded-md px-2 py-1 lg:flex-none text-sm font-medium outline-none hover:bg-slate-50 focus:bg-white focus:ring-2 focus:ring-brand-100"
        />
        <span className="hidden shrink-0 items-center gap-1 text-xs text-slate-400 lg:flex">
          {saving ? (
            <Loader2 size={12} className="animate-spin" />
          ) : dirty ? (
            <span className="h-1.5 w-1.5 rounded-full bg-amber-400" />
          ) : (
            <CircleCheck size={12} className="text-emerald-500" />
          )}
          {saving
            ? "Saving"
            : dirty
              ? "Unsaved changes"
              : project
                ? project.source === "cloud"
                  ? "Saved to account"
                  : "Saved in browser"
                : "Not saved"}
        </span>
        <div className="hidden shrink-0 items-center sm:flex">
          <IconButton label="Undo (⌘Z)" disabled={!canUndo} onClick={undo}>
            <Undo2 size={16} />
          </IconButton>
          <IconButton label="Redo (⇧⌘Z)" disabled={!canRedo} onClick={redo}>
            <Redo2 size={16} />
          </IconButton>
        </div>
        <div className="hidden flex-1 lg:block" />
        <div className="shrink-0">
          <Segmented
            value={view}
            onChange={setView}
            options={[
              { value: "3d", label: "3D" },
              { value: "split", label: "Split" },
              {
                value: "2d",
                label: (
                  <>
                    2D<span className="hidden lg:inline"> design</span>
                  </>
                ),
              },
            ]}
          />
        </div>
        <div className="hidden flex-1 lg:block" />
        <div ref={saveMenuRef} className="relative flex shrink-0">
          <Button
            className="rounded-r-none max-sm:px-2.5"
            aria-label="Save"
            icon={project?.source === "cloud" ? <Cloud size={15} /> : <HardDrive size={15} />}
            onClick={() => save()}
            disabled={saving}
          >
            <span className="hidden sm:inline">Save</span>
          </Button>
          <Button
            className="rounded-l-none border-l-0 px-2"
            aria-label="More save options"
            onClick={() => setSaveMenu((v) => !v)}
          >
            <ChevronDown size={14} />
          </Button>
          {saveMenu && (
            <div className="absolute top-10 right-0 z-30 w-56 origin-top-right animate-pop-in rounded-xl border border-slate-200 bg-white p-1 text-sm shadow-lg">
              <div className="flex gap-1 border-b border-slate-100 p-1 sm:hidden">
                <MenuItem disabled={!canUndo} onClick={undo}>
                  <span className="flex items-center gap-2">
                    <Undo2 size={14} /> Undo
                  </span>
                </MenuItem>
                <MenuItem disabled={!canRedo} onClick={redo}>
                  <span className="flex items-center gap-2">
                    <Redo2 size={14} /> Redo
                  </span>
                </MenuItem>
              </div>
              <MenuItem onClick={() => save("local")}>Save in this browser</MenuItem>
              <MenuItem disabled={!session.data} onClick={() => save("cloud")}>
                {session.data ? "Save to my account" : "Sign in to save to account"}
              </MenuItem>
              <MenuItem onClick={() => save(project?.source ?? "local", true)}>
                Save a copy
              </MenuItem>
              <MenuItem
                disabled={project?.source !== "cloud"}
                onClick={() => {
                  setSaveMenu(false);
                  setHistoryOpen(true);
                }}
              >
                Version history…
              </MenuItem>
            </div>
          )}
        </div>
        <Button
          variant="primary"
          className="shrink-0 max-sm:px-2.5"
          aria-label="Share"
          icon={<Share2 size={15} />}
          onClick={() => setShareOpen(true)}
        >
          <span className="hidden sm:inline">Share</span>
        </Button>
      </header>

      <div className="flex min-h-0 flex-1 flex-col-reverse md:flex-row">
        <nav
          className="flex shrink-0 items-center gap-0.5 overflow-x-auto [scrollbar-width:none] border-t border-slate-200 bg-white px-1 py-1 md:w-16 md:flex-col md:gap-1 md:overflow-x-hidden md:overflow-y-auto md:border-t-0 md:border-r md:px-0 md:py-2"
          aria-label="Editor tools"
        >
          {TABS.map((t) => (
            <button
              key={t.id}
              type="button"
              aria-pressed={leftTab === t.id}
              onClick={() => {
                // Phones: tapping the open tool again closes its sheet.
                setSheetOpen(leftTab === t.id ? !sheetOpen : true);
                setLeftTab(t.id);
              }}
              className={clsx(
                "relative flex min-w-11 flex-1 flex-col md:w-14 md:flex-none items-center gap-0.5 rounded-lg py-2 text-[10px] font-medium transition-[color,background-color,transform] active:scale-95",
                leftTab === t.id
                  ? clsx("text-brand-700 md:bg-brand-50", sheetOpen && "max-md:bg-brand-50")
                  : "text-slate-500 hover:bg-slate-50 hover:text-slate-800",
              )}
            >
              {t.icon}
              {t.label}
              {t.id === "check" && problemCount > 0 && (
                <span className="absolute top-1 right-2 h-4 min-w-4 rounded-full bg-amber-500 px-1 text-[9px] leading-4 text-white">
                  {problemCount}
                </span>
              )}
            </button>
          ))}
        </nav>
        <div className="relative flex min-h-0 min-w-0 flex-1">
          <aside
            className={clsx(
              "overflow-y-auto overscroll-contain bg-white",
              "max-md:absolute max-md:inset-x-0 max-md:bottom-0 max-md:z-20 max-md:max-h-[60%] max-md:rounded-t-2xl max-md:border-t max-md:border-slate-200 max-md:shadow-[0_-8px_30px_rgba(15,23,42,0.12)] max-md:animate-sheet-in",
              "md:w-72 md:shrink-0 md:border-r md:border-slate-200 lg:w-80",
              !sheetOpen && "max-md:hidden",
            )}
            aria-label={`${leftTab} panel`}
          >
            <div className="sticky top-0 z-10 flex items-center justify-between border-b border-slate-100 bg-white px-4 py-2 md:hidden">
              <span className="text-sm font-semibold">
                {TABS.find((t) => t.id === leftTab)?.label}
              </span>
              <IconButton label="Close panel" onClick={() => setSheetOpen(false)}>
                <X size={16} />
              </IconButton>
            </div>
            <div key={leftTab} className="animate-panel-in">
              {leftTab === "models" && <ModelsPanel />}
              {leftTab === "size" && <SizePanel />}
              {leftTab === "design" && <DesignPanel />}
              {leftTab === "layers" && <LayersPanel />}
              {leftTab === "material" && <MaterialPanel />}
              {leftTab === "scene" && <ScenePanel />}
              {leftTab === "check" && <CheckPanel />}
              {leftTab === "export" && <ExportPanel />}
            </div>
          </aside>
          <main className="relative flex min-w-0 flex-1 flex-col bg-slate-100 sm:flex-row">
            {view !== "2d" && (
              <div
                className={clsx(
                  "relative min-h-0 min-w-0",
                  view === "split"
                    ? "h-1/2 w-full border-b border-slate-200 sm:h-full sm:w-1/2 sm:border-r sm:border-b-0"
                    : "h-full w-full",
                )}
              >
                {viewer}
              </div>
            )}
            {view !== "3d" && (
              <div
                className={clsx(
                  "relative min-h-0 min-w-0",
                  view === "split" ? "h-1/2 w-full sm:h-full sm:w-1/2" : "h-full w-full",
                )}
              >
                <DesignCanvas key={side} />
              </div>
            )}
          </main>
        </div>
      </div>
      <ShareModal open={shareOpen} onClose={() => setShareOpen(false)} />
      <VersionsModal open={historyOpen} onClose={() => setHistoryOpen(false)} />
      <DetectDialogs />
    </div>
  );
}

function MenuItem({
  children,
  onClick,
  disabled,
}: {
  children: ReactNode;
  onClick: () => void;
  disabled?: boolean;
}) {
  return (
    <button
      type="button"
      disabled={disabled}
      onClick={onClick}
      className="block w-full rounded-lg px-3 py-2 text-left hover:bg-slate-50 disabled:text-slate-400"
    >
      {children}
    </button>
  );
}

export function Logo({ size = 26 }: { size?: number }) {
  return (
    <svg width={size} height={size} viewBox="0 0 64 64" aria-hidden="true">
      <path fill="#7c3aed" d="M32 4 58 18v28L32 60 6 46V18z" />
      <path fill="#a78bfa" d="M32 4 58 18 32 32 6 18z" />
      <path fill="#5b21b6" d="M32 32v28L6 46V18z" />
    </svg>
  );
}
