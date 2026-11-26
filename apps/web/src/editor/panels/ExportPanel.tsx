import {
  Box,
  FileArchive,
  FileDown,
  Film,
  Image as ImageIcon,
  Printer,
  Upload,
} from "lucide-react";
import { useRef, useState } from "react";
import { toast } from "sonner";
import { Button, Field, Progress, Section, Select, Toggle } from "../../components/ui";
import { exportImage, IMAGE_PRESETS } from "../../export/image";
import { exportGlb, exportObj, exportUsdz } from "../../export/model";
import { exportDielineDxf, exportDielineSvgWithArtwork, exportPrintPdf } from "../../export/print";
import { exportVideo, videoSupported, type VideoAnimation } from "../../export/video";
import { downloadBlob, safeFileName } from "../../lib/files";
import { exportProjectFile, importProjectFile } from "../../lib/projectFile";
import { useEditor } from "../../lib/store";

type Job = { label: string; progress: number | null };

export function ExportPanel() {
  const doc = useEditor((s) => s.doc);
  const build = useEditor((s) => s.build);
  const load = useEditor((s) => s.load);
  const [job, setJob] = useState<Job | null>(null);
  const abort = useRef<AbortController | null>(null);
  const [preset, setPreset] = useState<string>("4k");
  const [format, setFormat] = useState<"png" | "jpeg" | "webp">("png");
  const [transparent, setTransparent] = useState(doc.scene.transparent);
  const [anim, setAnim] = useState<VideoAnimation>(
    build.kind === "folding" ? "fold-turntable" : "turntable",
  );
  const [vfmt, setVfmt] = useState<"mp4" | "webm">("mp4");
  const [vsize, setVsize] = useState("1080");
  const [fps, setFps] = useState<"30" | "60" | "24">("30");
  const [seconds, setSeconds] = useState("6");
  const projectInput = useRef<HTMLInputElement>(null);
  const base = safeFileName(doc.name);

  const run = async (label: string, fn: (progress: (p: number) => void) => Promise<void>) => {
    if (job) return;
    setJob({ label, progress: null });
    try {
      await fn((p) => setJob({ label, progress: p }));
      toast.success(`${label} ready`);
    } catch (err) {
      if ((err as Error).name !== "AbortError") toast.error((err as Error).message);
    } finally {
      setJob(null);
      abort.current = null;
    }
  };

  const p = IMAGE_PRESETS.find((x) => x.id === preset)!;
  const sizes: Record<string, [number, number]> = {
    "720": [1280, 720],
    "1080": [1920, 1080],
    "1440": [2560, 1440],
    "2160": [3840, 2160],
    sq: [1080, 1080],
    story: [1080, 1920],
  };

  return (
    <>
      {job && (
        <div className="sticky top-0 z-10 border-b border-brand-100 bg-brand-50 px-4 py-3">
          <div className="mb-1.5 flex items-center justify-between text-xs font-medium text-brand-800">
            <span>{job.label}…</span>
            {job.progress !== null && <span>{Math.round(job.progress * 100)}%</span>}
            {abort.current && (
              <button
                type="button"
                className="text-brand-700 underline"
                onClick={() => abort.current?.abort()}
              >
                Cancel
              </button>
            )}
          </div>
          <Progress value={job.progress ?? 0.3} />
        </div>
      )}
      <Section title="Image">
        <div className="grid grid-cols-2 gap-2">
          <Field label="Size">
            <Select
              value={preset}
              onChange={setPreset}
              options={IMAGE_PRESETS.map((x) => ({ value: x.id, label: x.label }))}
            />
          </Field>
          <Field label="Format">
            <Select
              value={format}
              onChange={setFormat}
              options={[
                { value: "png", label: "PNG" },
                { value: "jpeg", label: "JPG" },
                { value: "webp", label: "WebP" },
              ]}
            />
          </Field>
        </div>
        <Toggle
          label="Transparent background"
          checked={transparent && format !== "jpeg"}
          onChange={setTransparent}
        />
        <Button
          variant="primary"
          className="mt-1 w-full"
          icon={<ImageIcon size={15} />}
          disabled={!!job}
          onClick={() =>
            run("Image", async () =>
              downloadBlob(
                await exportImage({ width: p.width, height: p.height, format, transparent }),
                `${base}-${p.width}x${p.height}.${format === "jpeg" ? "jpg" : format}`,
              ),
            )
          }
        >
          Download image
        </Button>
        <p className="mt-2 text-[11px] text-slate-500">
          Uses the current camera angle. No watermark, any size up to 8K.
        </p>
      </Section>
      <Section title="Video">
        {!videoSupported() ? (
          <p className="text-xs text-amber-700">
            Your browser does not support in-browser video encoding (WebCodecs). Use a recent
            Chrome, Edge, Safari or Firefox.
          </p>
        ) : (
          <>
            <div className="grid grid-cols-2 gap-2">
              <Field label="Animation">
                <Select
                  value={anim}
                  onChange={setAnim}
                  options={[
                    { value: "turntable", label: "360° turntable" },
                    ...(build.kind === "folding"
                      ? [
                          { value: "fold" as const, label: "Fold / assemble" },
                          { value: "fold-turntable" as const, label: "Fold + turntable" },
                        ]
                      : []),
                  ]}
                />
              </Field>
              <Field label="Format">
                <Select
                  value={vfmt}
                  onChange={setVfmt}
                  options={[
                    { value: "mp4", label: "MP4 (H.264)" },
                    { value: "webm", label: "WebM (VP9)" },
                  ]}
                />
              </Field>
              <Field label="Resolution">
                <Select
                  value={vsize}
                  onChange={setVsize}
                  options={[
                    { value: "720", label: "720p" },
                    { value: "1080", label: "1080p" },
                    { value: "1440", label: "1440p" },
                    { value: "2160", label: "4K" },
                    { value: "sq", label: "Square 1080" },
                    { value: "story", label: "Story 9:16" },
                  ]}
                />
              </Field>
              <Field label="Length">
                <Select
                  value={seconds}
                  onChange={setSeconds}
                  options={["4", "6", "8", "10", "15"].map((s) => ({ value: s, label: `${s} s` }))}
                />
              </Field>
              <Field label="Frame rate">
                <Select
                  value={fps}
                  onChange={setFps}
                  options={[
                    { value: "24", label: "24 fps" },
                    { value: "30", label: "30 fps" },
                    { value: "60", label: "60 fps" },
                  ]}
                />
              </Field>
            </div>
            <Button
              variant="primary"
              className="mt-2 w-full"
              icon={<Film size={15} />}
              disabled={!!job}
              onClick={() => {
                abort.current = new AbortController();
                const [w, h] = sizes[vsize]!;
                void run("Video", async (progress) =>
                  downloadBlob(
                    await exportVideo({
                      width: w,
                      height: h,
                      fps: Number(fps) as 24 | 30 | 60,
                      seconds: Number(seconds),
                      animation: anim,
                      format: vfmt,
                      onProgress: progress,
                      signal: abort.current!.signal,
                      restoreFold: doc.scene.fold,
                    }),
                    `${base}-${anim}.${vfmt}`,
                  ),
                );
              }}
            >
              Render video
            </Button>
            <p className="mt-2 text-[11px] text-slate-500">
              Rendered and encoded on your device – nothing is uploaded.
            </p>
          </>
        )}
      </Section>
      <Section title="3D model & AR">
        <div className="grid grid-cols-3 gap-2">
          <Button
            size="sm"
            icon={<Box size={13} />}
            disabled={!!job}
            onClick={() => run("GLB", async () => downloadBlob(await exportGlb(), `${base}.glb`))}
          >
            GLB
          </Button>
          <Button
            size="sm"
            icon={<Box size={13} />}
            disabled={!!job}
            onClick={() =>
              run("USDZ", async () => downloadBlob(await exportUsdz(), `${base}.usdz`))
            }
          >
            USDZ
          </Button>
          <Button
            size="sm"
            icon={<Box size={13} />}
            disabled={!!job}
            onClick={() => run("OBJ", async () => downloadBlob(exportObj(), `${base}.obj`))}
          >
            OBJ
          </Button>
        </div>
        <p className="mt-2 text-[11px] text-slate-500">
          Real-world scale in metres. GLB works in Blender, web viewers and Android AR; USDZ opens
          in iOS AR Quick Look.
        </p>
      </Section>
      <Section title="Print files">
        <div className="grid grid-cols-3 gap-2">
          <Button
            size="sm"
            icon={<Printer size={13} />}
            disabled={!!job}
            onClick={() =>
              run("Print PDF", async () =>
                downloadBlob(await exportPrintPdf(doc, build), `${base}-print.pdf`),
              )
            }
          >
            PDF
          </Button>
          <Button
            size="sm"
            icon={<FileDown size={13} />}
            disabled={!!job}
            onClick={() =>
              run("SVG", async () =>
                downloadBlob(await exportDielineSvgWithArtwork(doc, build), `${base}-dieline.svg`),
              )
            }
          >
            SVG
          </Button>
          <Button
            size="sm"
            icon={<FileDown size={13} />}
            disabled={!!job}
            onClick={() =>
              run("DXF", async () => downloadBlob(exportDielineDxf(build), `${base}-dieline.dxf`))
            }
          >
            DXF
          </Button>
        </div>
      </Section>
      <Section title="Project file">
        <div className="grid grid-cols-2 gap-2">
          <Button
            size="sm"
            icon={<FileArchive size={13} />}
            onClick={() => downloadBlob(exportProjectFile(doc), `${base}.op3d`)}
          >
            Save .op3d
          </Button>
          <Button
            size="sm"
            icon={<Upload size={13} />}
            onClick={() => projectInput.current?.click()}
          >
            Open .op3d
          </Button>
        </div>
        <input
          ref={projectInput}
          type="file"
          accept=".op3d,.json,application/zip"
          hidden
          onChange={async (e) => {
            const f = e.target.files?.[0];
            e.target.value = "";
            if (!f) return;
            try {
              load(await importProjectFile(f), null);
              toast.success(`Opened ${f.name}`);
            } catch (err) {
              toast.error(`Could not open this project: ${(err as Error).message}`);
            }
          }}
        />
        <p className="mt-2 text-[11px] text-slate-500">
          A portable file with all artwork embedded – back it up or move it to another OpenPack3D
          server.
        </p>
      </Section>
    </>
  );
}
