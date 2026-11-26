/**
 * Removes active content from user-supplied SVG: scripts, event handlers, foreignObject and
 * external references. Embedded data: images are kept.
 */
export function sanitizeSvg(markup: string): string {
  const doc = new DOMParser().parseFromString(markup, "image/svg+xml");
  if (doc.querySelector("parsererror")) throw new Error("This SVG file could not be parsed.");
  const root = doc.documentElement;
  if (root.nodeName.toLowerCase() !== "svg") throw new Error("Not an SVG document.");
  doc.querySelectorAll("script, foreignObject, iframe, object, embed").forEach((n) => n.remove());
  const walk = (el: Element) => {
    for (const attr of Array.from(el.attributes)) {
      const name = attr.name.toLowerCase();
      const value = attr.value.trim().toLowerCase();
      if (name.startsWith("on")) el.removeAttribute(attr.name);
      if (
        (name === "href" || name === "xlink:href") &&
        !value.startsWith("#") &&
        !value.startsWith("data:image/")
      ) {
        el.removeAttribute(attr.name);
      }
      if (value.startsWith("javascript:")) el.removeAttribute(attr.name);
    }
    Array.from(el.children).forEach(walk);
  };
  walk(root);
  return new XMLSerializer().serializeToString(root);
}

/** Intrinsic SVG size in CSS px (from width/height or viewBox), fallback 512. */
export function svgSize(markup: string): { width: number; height: number } {
  const doc = new DOMParser().parseFromString(markup, "image/svg+xml");
  const root = doc.documentElement;
  const toPx = (v: string | null): number | null => {
    if (!v) return null;
    const m = /^([\d.]+)\s*(px|mm|cm|in|pt)?$/.exec(v.trim());
    if (!m) return null;
    const n = parseFloat(m[1]!);
    const u = m[2] ?? "px";
    return u === "mm"
      ? (n * 96) / 25.4
      : u === "cm"
        ? (n * 96) / 2.54
        : u === "in"
          ? n * 96
          : u === "pt"
            ? (n * 96) / 72
            : n;
  };
  const vb = root
    .getAttribute("viewBox")
    ?.split(/[\s,]+/)
    .map(Number);
  const w = toPx(root.getAttribute("width")) ?? (vb && vb[2]) ?? 512;
  const h = toPx(root.getAttribute("height")) ?? (vb && vb[3]) ?? 512;
  return { width: w || 512, height: h || 512 };
}
