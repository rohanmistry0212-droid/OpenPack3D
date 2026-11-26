import { buildStructure } from "@openpack3d/geometry";
import { Box, Download, Lock, Smartphone } from "lucide-react";
import { useEffect, useMemo, useState, type FormEvent } from "react";
import { Link, useParams } from "react-router";
import { Button, Loading, Modal, TextInput } from "../components/ui";
import { Logo } from "../editor/EditorPage";
import { api, ApiError, type ShareMeta } from "../lib/api";
import { loadImage } from "../lib/files";
import type { SurfaceMaps } from "../render/surfaceMaps";
import { Viewer, viewerRef } from "../three/Viewer";

async function toCanvas(url: string | undefined): Promise<HTMLCanvasElement | null> {
  if (!url) return null;
  const img = await loadImage(url);
  const c = document.createElement("canvas");
  c.width = img.naturalWidth;
  c.height = img.naturalHeight;
  c.getContext("2d")!.drawImage(img, 0, 0);
  return c;
}

async function loadMaps(meta: ShareMeta, side: "outside" | "inside"): Promise<SurfaceMaps | null> {
  const f = meta.files;
  const color = await toCanvas(f[`${side}.color`]);
  if (!color) return null;
  const pbr = (meta as ShareMeta & { pbr?: { roughness: number; metalness: number } }).pbr ?? {
    roughness: 0.7,
    metalness: 0,
  };
  return {
    color,
    rm: await toCanvas(f[`${side}.rm`]),
    bump: await toCanvas(f[`${side}.bump`]),
    holo: await toCanvas(f[`${side}.holo`]),
    ppmm: 0,
    roughness: pbr.roughness,
    metalness: pbr.metalness,
  };
}

function useShare(slug: string) {
  const [meta, setMeta] = useState<ShareMeta | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [needsPassword, setNeedsPassword] = useState(false);
  const [maps, setMaps] = useState<{
    outside: SurfaceMaps | null;
    inside: SurfaceMaps | null;
  } | null>(null);
  useEffect(() => {
    api
      .getShare(slug)
      .then(setMeta)
      .catch((err: ApiError) => {
        if (err.status === 401) setNeedsPassword(true);
        else
          setError(
            err.status === 404 || err.status === 410
              ? "This share link does not exist or has expired."
              : err.message,
          );
      });
  }, [slug]);
  useEffect(() => {
    if (!meta) return;
    Promise.all([loadMaps(meta, "outside"), loadMaps(meta, "inside")])
      .then(([outside, inside]) => setMaps({ outside, inside }))
      .catch(() => setError("Could not load the artwork for this mockup."));
  }, [meta]);
  const unlock = async (password: string) => {
    try {
      setMeta(await api.unlockShare(slug, password));
      setNeedsPassword(false);
      return null;
    } catch (err) {
      return (err as Error).message;
    }
  };
  return { meta, maps, error, needsPassword, unlock };
}

export function ShareViewer({ embed = false }: { embed?: boolean }) {
  const { slug = "" } = useParams();
  const { meta, maps, error, needsPassword, unlock } = useShare(slug);
  const [fold, setFold] = useState(1);
  const [ar, setAr] = useState(false);
  const build = useMemo(
    () => (meta ? buildStructure(meta.structure.id, meta.structure.params) : null),
    [meta],
  );

  if (needsPassword) return <PasswordGate onUnlock={unlock} />;
  if (error) {
    return (
      <div className="flex h-full flex-col items-center justify-center gap-3 text-slate-600">
        <Box className="text-slate-300" size={36} />
        <p>{error}</p>
        {!embed && (
          <Link to="/" className="text-sm font-medium text-brand-700">
            Go to OpenPack3D
          </Link>
        )}
      </div>
    );
  }
  if (!meta || !build || !maps) {
    return <Loading label="Loading 3D mockup…" />;
  }
  return (
    <div className="flex h-full flex-col">
      {!embed && (
        <header className="flex h-14 shrink-0 items-center gap-2 border-b border-slate-200 bg-white px-3 sm:gap-3 sm:px-4">
          <Link to="/" className="flex shrink-0 items-center gap-2 font-semibold">
            <Logo /> <span className="hidden sm:inline">OpenPack3D</span>
          </Link>
          <div className="mx-1 h-6 w-px shrink-0 bg-slate-200" />
          <h1 className="min-w-0 truncate text-sm font-medium">{meta.title}</h1>
          <div className="flex-1" />
          {meta.allowDownload && meta.files["model.glb"] && (
            <a
              href={meta.files["model.glb"]}
              download={`${meta.title}.glb`}
              className="inline-flex h-9 shrink-0 items-center gap-1.5 rounded-lg border border-slate-200 px-3 text-sm font-medium hover:bg-slate-50"
            >
              <Download size={15} /> GLB
            </a>
          )}
          <Button
            variant="primary"
            className="shrink-0"
            icon={<Smartphone size={15} />}
            onClick={() => setAr(true)}
          >
            <span className="hidden sm:inline">View in </span>AR
          </Button>
        </header>
      )}
      <div className="relative min-h-0 flex-1">
        <Viewer
          build={build}
          material={meta.material}
          outsideMaps={maps.outside}
          insideMaps={maps.inside}
          scene={{ ...meta.scene, fold, showDimensions: false }}
          units={meta.units}
        />
        {build.kind === "folding" && (
          <div className="absolute bottom-4 left-1/2 flex -translate-x-1/2 items-center gap-3 rounded-full border border-slate-200 bg-white/95 px-4 py-2 shadow-sm">
            <span className="text-xs text-slate-500">Open</span>
            <input
              type="range"
              min={0}
              max={1}
              step={0.01}
              value={fold}
              aria-label="Fold"
              onChange={(e) => setFold(Number(e.target.value))}
              className="w-28 sm:w-40"
            />
            <span className="text-xs text-slate-500">Closed</span>
          </div>
        )}
        {embed && (
          <a
            href={`/s/${meta.slug}`}
            target="_blank"
            rel="noreferrer"
            className="absolute top-2 left-2 flex items-center gap-1 rounded-lg bg-white/90 px-2 py-1 text-[11px] font-medium text-slate-600 shadow"
          >
            <Logo size={14} /> Open in OpenPack3D
          </a>
        )}
        <div className="pointer-events-none absolute top-3 right-3 text-[11px] text-slate-400">
          <span className="pointer-coarse:hidden">Drag to rotate · scroll to zoom</span>
          <span className="hidden pointer-coarse:inline">Drag to rotate · pinch to zoom</span>
        </div>
      </div>
      <ArModal
        open={ar}
        onClose={() => setAr(false)}
        src={meta.files["model.glb"]}
        poster={meta.files["poster.jpg"]}
        title={meta.title}
      />
    </div>
  );
}

function PasswordGate({ onUnlock }: { onUnlock: (p: string) => Promise<string | null> }) {
  const [pw, setPw] = useState("");
  const [err, setErr] = useState<string | null>(null);
  const submit = async (e: FormEvent) => {
    e.preventDefault();
    setErr(await onUnlock(pw));
  };
  return (
    <div className="flex h-full items-center justify-center p-4">
      <form
        onSubmit={submit}
        className="w-full max-w-xs space-y-3 rounded-2xl border border-slate-200 bg-white p-6 text-center shadow-sm"
      >
        <Lock className="mx-auto text-brand-600" />
        <h1 className="font-semibold">This mockup is password protected</h1>
        <TextInput
          type="password"
          value={pw}
          onChange={(e) => setPw(e.target.value)}
          placeholder="Password"
          autoFocus
        />
        {err && <p className="text-xs text-red-600">{err}</p>}
        <Button type="submit" variant="primary" className="w-full">
          View
        </Button>
      </form>
    </div>
  );
}

function ArModal({
  open,
  onClose,
  src,
  poster,
  title,
}: {
  open: boolean;
  onClose: () => void;
  src?: string;
  poster?: string;
  title: string;
}) {
  const [ready, setReady] = useState(false);
  useEffect(() => {
    if (open) void import("@google/model-viewer").then(() => setReady(true));
  }, [open]);
  const absolute = src ? new URL(src, window.location.origin).toString() : undefined;
  return (
    <Modal open={open} onClose={onClose} title="View in your space" width="max-w-xl">
      {!src ? (
        <p className="text-sm text-slate-600">This share has no AR model.</p>
      ) : !ready ? (
        <p className="text-sm text-slate-500">Loading AR viewer…</p>
      ) : (
        <div className="space-y-3">
          {/* @ts-expect-error – custom element from @google/model-viewer */}
          <model-viewer
            src={absolute}
            poster={poster}
            alt={title}
            ar
            ar-modes="webxr scene-viewer quick-look"
            ar-scale="fixed"
            camera-controls
            touch-action="pan-y"
            shadow-intensity="1"
            style={{
              width: "100%",
              height: "min(360px, 55vh)",
              background: "#f1f5f9",
              borderRadius: 12,
            }}
          />
          <p className="text-xs text-slate-500">
            On a phone, tap the AR button in the viewer to place the pack at real size. On a
            computer, open this page on your phone (scan the QR code from the share dialog).
          </p>
        </div>
      )}
    </Modal>
  );
}

export function EmbedPage() {
  useEffect(() => {
    document.body.style.background = "transparent";
  }, []);
  void viewerRef;
  return <ShareViewer embed />;
}
