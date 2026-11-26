import { buildStructure, type Segment } from "@openpack3d/geometry";
import { clsx } from "clsx";
import { useEffect, useMemo, useState } from "react";

const CUT_COLOR = "#4b4f9e";
const CREASE_COLOR = "#f4716b";

const toPath = (segments: Segment[]) =>
  segments.map((s) => `M${s.a.x} ${s.a.y}L${s.b.x} ${s.b.y}`).join("");

/** Flat dieline with hairlines that stay crisp at any card size. */
function DielineDrawing({ id }: { id: string }) {
  const { viewBox, cuts, creases } = useMemo(() => {
    const { dieline } = buildStructure(id);
    const b = dieline.bounds;
    const pad = Math.max(b.width, b.height) / 100;
    return {
      viewBox: `${b.x - pad} ${b.y - pad} ${b.width + pad * 2} ${b.height + pad * 2}`,
      cuts: toPath(dieline.cuts),
      creases: toPath(dieline.creases),
    };
  }, [id]);
  return (
    <svg viewBox={viewBox} className="h-full w-full" fill="none" aria-hidden="true">
      <g strokeWidth={1} strokeLinecap="round">
        <path d={creases} stroke={CREASE_COLOR} vectorEffect="non-scaling-stroke" />
        <path d={cuts} stroke={CUT_COLOR} vectorEffect="non-scaling-stroke" />
      </g>
    </svg>
  );
}

function Render3D({ id }: { id: string }) {
  const [image, setImage] = useState<{ id: string; src: string } | null>(null);
  useEffect(() => {
    let active = true;
    // Loaded on demand so three.js does not delay the first paint of the list.
    import("./renderPreview")
      .then((m) => m.renderPreview(id))
      .then((src) => active && setImage({ id, src }))
      .catch((err) => console.warn(`No 3D preview for ${id}`, err));
    return () => {
      active = false;
    };
  }, [id]);
  if (image?.id !== id) return <div className="skeleton h-full w-full rounded-2xl opacity-60" />;
  return (
    <img
      src={image.src}
      alt=""
      // Fades out long shadows instead of clipping them at the edge of the render.
      className="h-full w-full animate-fade-in object-contain [mask-image:linear-gradient(to_right,black_85%,transparent)]"
      draggable={false}
    />
  );
}

/** Catalog view of a structure: its dieline beside the folded pack. */
export function StructurePreview({ id, className }: { id: string; className?: string }) {
  return (
    <div className={clsx("grid grid-cols-2 items-center gap-2", className)}>
      <div className="aspect-square min-w-0">
        <DielineDrawing id={id} />
      </div>
      <div className="aspect-square min-w-0">
        <Render3D id={id} />
      </div>
    </div>
  );
}
