import type { Scene } from "@openpack3d/document";
import { clsx } from "clsx";
import { ColorInput, Section, Toggle } from "../../components/ui";
import { useEditor } from "../../lib/store";
import { viewerRef } from "../../three/Viewer";

const LIGHTS: { id: Scene["lighting"]; label: string }[] = [
  { id: "studio", label: "Studio" },
  { id: "soft", label: "Soft box" },
  { id: "warm", label: "Warm" },
  { id: "dramatic", label: "Dramatic" },
  { id: "outdoor", label: "Daylight" },
];

const BACKGROUNDS = [
  "#eef0f3",
  "#ffffff",
  "#f5efe6",
  "#e8f0ea",
  "#e7ecf7",
  "#1f2937",
  "#0b0b0f",
  "#fde2e4",
];

export const VIEWS: { id: string; label: string; az: number; polar: number }[] = [
  { id: "34", label: "¾ view", az: -0.6, polar: 1.15 },
  { id: "front", label: "Front", az: 0, polar: Math.PI / 2 },
  { id: "back", label: "Back", az: Math.PI, polar: Math.PI / 2 },
  { id: "left", label: "Left", az: -Math.PI / 2, polar: Math.PI / 2 },
  { id: "right", label: "Right", az: Math.PI / 2, polar: Math.PI / 2 },
  { id: "top", label: "Top", az: 0, polar: 0.05 },
  { id: "low", label: "Hero (low)", az: 0.5, polar: 1.42 },
];

export function ScenePanel() {
  const scene = useEditor((s) => s.doc.scene);
  const setScene = useEditor((s) => s.setScene);
  return (
    <>
      <Section title="Lighting">
        <div className="grid grid-cols-3 gap-1.5">
          {LIGHTS.map((l) => (
            <button
              key={l.id}
              type="button"
              onClick={() => setScene({ lighting: l.id })}
              className={clsx(
                "rounded-lg border px-2 py-2 text-xs",
                scene.lighting === l.id
                  ? "border-brand-500 bg-brand-50 text-brand-800"
                  : "border-slate-200 hover:border-slate-300",
              )}
            >
              {l.label}
            </button>
          ))}
        </div>
      </Section>
      <Section title="Background">
        <div className="mb-2 flex flex-wrap gap-1.5">
          {BACKGROUNDS.map((c) => (
            <button
              key={c}
              type="button"
              aria-label={`Background ${c}`}
              onClick={() => setScene({ background: c, transparent: false })}
              className={clsx(
                "h-7 w-7 rounded-full border",
                scene.background === c && !scene.transparent
                  ? "ring-2 ring-brand-500 ring-offset-1"
                  : "border-slate-200",
              )}
              style={{ background: c }}
            />
          ))}
        </div>
        <ColorInput
          value={scene.background}
          onChange={(v) => v && setScene({ background: v, transparent: false })}
          label="Background colour"
        />
        <Toggle
          label="Transparent background"
          checked={scene.transparent}
          onChange={(transparent) => setScene({ transparent })}
        />
        <Toggle
          label="Ground shadow"
          checked={scene.shadow}
          onChange={(shadow) => setScene({ shadow })}
        />
        <Toggle
          label="Show dimensions"
          checked={scene.showDimensions}
          onChange={(showDimensions) => setScene({ showDimensions })}
        />
      </Section>
      <Section title="Camera">
        <div className="grid grid-cols-3 gap-1.5">
          {VIEWS.map((v) => (
            <button
              key={v.id}
              type="button"
              className="rounded-lg border border-slate-200 px-2 py-2 text-xs hover:border-brand-400 hover:bg-brand-50"
              onClick={() => {
                viewerRef.current?.setView(v.az, v.polar);
                setScene({
                  camera: { azimuth: v.az, polar: v.polar, distance: scene.camera.distance },
                });
              }}
            >
              {v.label}
            </button>
          ))}
        </div>
      </Section>
    </>
  );
}
