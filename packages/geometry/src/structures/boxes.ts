import { rect, v2 } from "../math";
import type { PanelDef, ParamSpec, Params, StructureDef } from "../types";
import { dustFlap, glueFlap, tuckFlap } from "./shapes";

export const sizeParams = (L: number, W: number, H: number): Record<string, ParamSpec> => ({
  L: { label: "Length", min: 20, max: 600, default: L, step: 1, unit: "mm", group: "size" },
  W: { label: "Width", min: 15, max: 400, default: W, step: 1, unit: "mm", group: "size" },
  H: { label: "Height", min: 15, max: 800, default: H, step: 1, unit: "mm", group: "size" },
  t: {
    label: "Board thickness",
    min: 0.2,
    max: 3,
    default: 0.4,
    step: 0.05,
    unit: "mm",
    group: "advanced",
  },
});

export const ORDER = { body: 0, dust: 1, lid: 2, tuck: 3 } as const;

/** Four-panel tube (front, right, back, left) + glue flap. Front is the root panel. */
export function tubeBody(L: number, W: number, H: number): PanelDef[] {
  const g = Math.min(15, Math.max(8, W * 0.35), L * 0.4);
  const xs = [0, L, L + W, 2 * L + W, 2 * L + 2 * W];
  return [
    { id: "front", name: "Front", role: "face", polygon: rect(0, 0, L, H), printable: true },
    {
      id: "right",
      name: "Right side",
      role: "face",
      polygon: rect(xs[1]!, 0, W, H),
      parent: "front",
      hinge: { a: v2(xs[1]!, 0), b: v2(xs[1]!, H), angle: 90, order: ORDER.body },
      printable: true,
    },
    {
      id: "back",
      name: "Back",
      role: "face",
      polygon: rect(xs[2]!, 0, L, H),
      parent: "right",
      hinge: { a: v2(xs[2]!, 0), b: v2(xs[2]!, H), angle: 90, order: ORDER.body },
      printable: true,
    },
    {
      id: "left",
      name: "Left side",
      role: "face",
      polygon: rect(xs[3]!, 0, W, H),
      parent: "back",
      hinge: { a: v2(xs[3]!, 0), b: v2(xs[3]!, H), angle: 90, order: ORDER.body },
      printable: true,
    },
    {
      id: "glue",
      name: "Glue flap",
      role: "glue",
      polygon: glueFlap(xs[4]!, 0, H, g, 1),
      parent: "left",
      hinge: { a: v2(xs[4]!, 0), b: v2(xs[4]!, H), angle: 90, order: ORDER.body },
      layer: 1,
      printable: false,
    },
  ];
}

export function closureDims(p: Params) {
  const { L, W, H } = p as { L: number; W: number; H: number };
  const tuck = Math.min(Math.max(W * 0.55, 8), 25, H * 0.4);
  const dust = Math.min(L * 0.45, Math.max(W * 0.8, 8));
  return { L, W, H, tuck, dust };
}

/** Dust flaps on top (dir -1) or bottom (dir +1) of both side panels. */
export function dustFlaps(
  L: number,
  W: number,
  H: number,
  dust: number,
  where: "top" | "bottom",
): PanelDef[] {
  const y = where === "top" ? 0 : H;
  const dir = where === "top" ? -1 : 1;
  return (["right", "left"] as const).map((side) => {
    const x0 = side === "right" ? L : 2 * L + W;
    return {
      id: `${where}_dust_${side}`,
      name: `${where === "top" ? "Top" : "Bottom"} dust flap (${side})`,
      role: "dust",
      polygon: dustFlap(x0, y, W, dust, dir),
      parent: side,
      hinge: { a: v2(x0, y), b: v2(x0 + W, y), angle: 90, order: ORDER.dust },
      layer: 1,
      printable: true,
    } satisfies PanelDef;
  });
}

/** Lid + tuck flap hinged on `parent` (front or back) at top or bottom. */
export function lidWithTuck(
  parent: "front" | "back",
  where: "top" | "bottom",
  L: number,
  W: number,
  H: number,
  tuck: number,
): PanelDef[] {
  const x0 = parent === "front" ? 0 : L + W;
  const dir = where === "top" ? -1 : 1;
  const y = where === "top" ? 0 : H;
  const yFar = y + dir * W;
  const lidId = `${where}_lid`;
  return [
    {
      id: lidId,
      name: `${where === "top" ? "Top" : "Bottom"} lid`,
      role: "lid",
      polygon: rect(x0, Math.min(y, yFar), L, W),
      parent,
      hinge: { a: v2(x0, y), b: v2(x0 + L, y), angle: 90, order: ORDER.lid },
      printable: true,
    },
    {
      id: `${where}_tuck`,
      name: `${where === "top" ? "Top" : "Bottom"} tuck flap`,
      role: "tuck",
      polygon: tuckFlap(x0, yFar, L, tuck, dir),
      parent: lidId,
      hinge: { a: v2(x0, yFar), b: v2(x0 + L, yFar), angle: 90, order: ORDER.tuck },
      layer: 1,
      printable: true,
    },
  ];
}

export const reverseTuckEnd: StructureDef = {
  id: "reverse-tuck-end",
  name: "Reverse Tuck End Box",
  category: "box",
  reference: "ECMA A20.20",
  description:
    "Folding carton with the top tuck closing front-to-back and the bottom tuck back-to-front.",
  params: sizeParams(100, 60, 160),
  build(p) {
    const { L, W, H, tuck, dust } = closureDims(p);
    return {
      kind: "folding",
      rootId: "front",
      thickness: p.t!,
      insidePrint: true,
      panels: [
        ...tubeBody(L, W, H),
        ...dustFlaps(L, W, H, dust, "top"),
        ...dustFlaps(L, W, H, dust, "bottom"),
        ...lidWithTuck("back", "top", L, W, H, tuck),
        ...lidWithTuck("front", "bottom", L, W, H, tuck),
      ],
    };
  },
};

export const straightTuckEnd: StructureDef = {
  id: "straight-tuck-end",
  name: "Straight Tuck End Box",
  category: "box",
  reference: "ECMA A20.20.03.01",
  description:
    "Folding carton with both tucks hinged on the back panel, closing towards the front.",
  params: sizeParams(80, 40, 120),
  build(p) {
    const { L, W, H, tuck, dust } = closureDims(p);
    return {
      kind: "folding",
      rootId: "front",
      thickness: p.t!,
      insidePrint: true,
      panels: [
        ...tubeBody(L, W, H),
        ...dustFlaps(L, W, H, dust, "top"),
        ...dustFlaps(L, W, H, dust, "bottom"),
        ...lidWithTuck("back", "top", L, W, H, tuck),
        ...lidWithTuck("back", "bottom", L, W, H, tuck),
      ],
    };
  },
};

export const sleeve: StructureDef = {
  id: "sleeve",
  name: "Sleeve",
  category: "sleeve",
  detectable: false,
  description: "Open-ended four-panel sleeve with a glue flap, used over trays or as a band.",
  params: sizeParams(120, 40, 80),
  build(p) {
    const { L, W, H } = p as { L: number; W: number; H: number };
    return {
      kind: "folding",
      rootId: "front",
      thickness: p.t!,
      insidePrint: true,
      panels: tubeBody(L, W, H),
    };
  },
};

export const tray: StructureDef = {
  id: "tray",
  name: "Folding Tray",
  category: "tray",
  reference: "ECMA B10.20",
  description: "Open tray with four walls and corner flaps that lock inside the short walls.",
  params: {
    L: { label: "Length", min: 30, max: 600, default: 150, step: 1, unit: "mm", group: "size" },
    W: { label: "Width", min: 30, max: 400, default: 100, step: 1, unit: "mm", group: "size" },
    H: { label: "Height", min: 10, max: 200, default: 40, step: 1, unit: "mm", group: "size" },
    t: {
      label: "Board thickness",
      min: 0.2,
      max: 3,
      default: 0.5,
      step: 0.05,
      unit: "mm",
      group: "advanced",
    },
  },
  build(p) {
    const { L, W, H } = p as { L: number; W: number; H: number };
    const f = Math.min(W * 0.4, 30);
    const panels: PanelDef[] = [
      { id: "base", name: "Base", role: "base", polygon: rect(0, 0, L, W), printable: true },
      {
        id: "wall_front",
        name: "Front wall",
        role: "wall",
        polygon: rect(0, -H, L, H),
        parent: "base",
        hinge: { a: v2(0, 0), b: v2(L, 0), angle: 90, order: 0 },
        printable: true,
      },
      {
        id: "wall_back",
        name: "Back wall",
        role: "wall",
        polygon: rect(0, W, L, H),
        parent: "base",
        hinge: { a: v2(0, W), b: v2(L, W), angle: 90, order: 0 },
        printable: true,
      },
      {
        id: "wall_left",
        name: "Left wall",
        role: "wall",
        polygon: rect(-H, 0, H, W),
        parent: "base",
        hinge: { a: v2(0, 0), b: v2(0, W), angle: 90, order: 2 },
        printable: true,
      },
      {
        id: "wall_right",
        name: "Right wall",
        role: "wall",
        polygon: rect(L, 0, H, W),
        parent: "base",
        hinge: { a: v2(L, 0), b: v2(L, W), angle: 90, order: 2 },
        printable: true,
      },
    ];
    const corner = (wall: "wall_front" | "wall_back", side: "left" | "right"): PanelDef => {
      const y0 = wall === "wall_front" ? -H : W;
      const x = side === "left" ? 0 : L;
      return {
        id: `${wall}_flap_${side}`,
        name: `Corner flap (${wall.replace("wall_", "")} ${side})`,
        role: "flap",
        polygon: glueFlap(x, y0, H, f, side === "left" ? -1 : 1),
        parent: wall,
        hinge: { a: v2(x, y0), b: v2(x, y0 + H), angle: 90, order: 1 },
        layer: 1,
        printable: false,
      };
    };
    panels.push(
      corner("wall_front", "left"),
      corner("wall_front", "right"),
      corner("wall_back", "left"),
      corner("wall_back", "right"),
    );
    return {
      kind: "folding",
      rootId: "base",
      thickness: p.t!,
      insidePrint: true,
      closedRotation: { axis: [1, 0, 0], angle: 90 },
      panels,
    };
  },
};
