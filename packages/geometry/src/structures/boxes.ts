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

/**
 * Lid + tuck flap hinged on `parent` (front or back) at top or bottom. A tuck that slides into the
 * panel carrying the glue flap goes behind the glue flap (`tuckLayer` 2), not into the same layer.
 */
export function lidWithTuck(
  parent: "front" | "back",
  where: "top" | "bottom",
  L: number,
  W: number,
  H: number,
  tuck: number,
  tuckLayer = 1,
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
      layer: tuckLayer,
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
        // The glue flap lies inside the front, so the top tuck slides in behind it.
        ...lidWithTuck("back", "top", L, W, H, tuck, 2),
        ...lidWithTuck("front", "bottom", L, W, H, tuck),
      ],
    };
  },
};

/**
 * Reverse tuck end in the layout most carton printers use: glue | back | left | front | right.
 * The glue flap sits on the back panel's free (left) edge, the top lid + tuck hang off the back
 * and the bottom lid + tuck off the front. Same closed box as `reverseTuckEnd`, different net,
 * so artwork laid out this way only registers against this structure.
 */
export const reverseTuckEndLeftGlue: StructureDef = {
  id: "reverse-tuck-end-left-glue",
  name: "Reverse Tuck End Box (left glue)",
  category: "box",
  reference: "ECMA A20.20 (glue on back panel)",
  description:
    "Printer-style reverse tuck: glue flap on the left of the back panel, top tuck on the back, bottom tuck on the front.",
  params: sizeParams(105, 80, 105),
  build(p) {
    const { L, W, H, tuck, dust } = closureDims(p);
    const g = Math.min(15, Math.max(8, W * 0.35), L * 0.4);
    const xBack = 0;
    const xLeft = L;
    const xFront = L + W;
    const xRight = 2 * L + W;
    const side = (id: "left" | "right", x0: number, parent: string, hingeX: number): PanelDef => ({
      id,
      name: id === "left" ? "Left side" : "Right side",
      role: "face",
      polygon: rect(x0, 0, W, H),
      parent,
      hinge: { a: v2(hingeX, 0), b: v2(hingeX, H), angle: 90, order: ORDER.body },
      printable: true,
    });
    const dusts = (where: "top" | "bottom"): PanelDef[] => {
      const y = where === "top" ? 0 : H;
      const dir = where === "top" ? -1 : 1;
      return (
        [
          ["left", xLeft],
          ["right", xRight],
        ] as const
      ).map(([s, x0]) => ({
        id: `${where}_dust_${s}`,
        name: `${where === "top" ? "Top" : "Bottom"} dust flap (${s})`,
        role: "dust",
        polygon: dustFlap(x0, y, W, dust, dir),
        parent: s,
        hinge: { a: v2(x0, y), b: v2(x0 + W, y), angle: 90, order: ORDER.dust },
        layer: 1,
        printable: true,
      }));
    };
    const lid = (where: "top" | "bottom", parent: "back" | "front", x0: number): PanelDef[] => {
      const y = where === "top" ? 0 : H;
      const dir = where === "top" ? -1 : 1;
      const yFar = y + dir * W;
      const label = where === "top" ? "Top" : "Bottom";
      return [
        {
          id: `${where}_lid`,
          name: `${label} lid`,
          role: "lid",
          polygon: rect(x0, Math.min(y, yFar), L, W),
          parent,
          hinge: { a: v2(x0, y), b: v2(x0 + L, y), angle: 90, order: ORDER.lid },
          printable: true,
        },
        {
          id: `${where}_tuck`,
          name: `${label} tuck flap`,
          role: "tuck",
          polygon: tuckFlap(x0, yFar, L, tuck, dir),
          parent: `${where}_lid`,
          hinge: { a: v2(x0, yFar), b: v2(x0 + L, yFar), angle: 90, order: ORDER.tuck },
          layer: 1,
          printable: true,
        },
      ];
    };
    return {
      kind: "folding",
      rootId: "front",
      thickness: p.t!,
      insidePrint: true,
      panels: [
        {
          id: "front",
          name: "Front",
          role: "face",
          polygon: rect(xFront, 0, L, H),
          printable: true,
        },
        side("left", xLeft, "front", xFront),
        {
          id: "back",
          name: "Back",
          role: "face",
          polygon: rect(xBack, 0, L, H),
          parent: "left",
          hinge: { a: v2(xLeft, 0), b: v2(xLeft, H), angle: 90, order: ORDER.body },
          printable: true,
        },
        side("right", xRight, "front", xRight),
        {
          id: "glue",
          name: "Glue flap",
          role: "glue",
          polygon: glueFlap(xBack, 0, H, g, -1),
          parent: "back",
          hinge: { a: v2(xBack, 0), b: v2(xBack, H), angle: 90, order: ORDER.body },
          layer: 1,
          printable: false,
        },
        ...dusts("top"),
        ...dusts("bottom"),
        ...lid("top", "back", xBack),
        ...lid("bottom", "front", xFront),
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
        // Both tucks slide into the front, behind the glue flap.
        ...lidWithTuck("back", "top", L, W, H, tuck, 2),
        ...lidWithTuck("back", "bottom", L, W, H, tuck, 2),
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

/**
 * Lid of a two-piece (lid & base) box: the same net as the folding tray, but it closes face
 * down, so the printed base panel becomes the top of the pack. Artwork that puts the hero image
 * on the base panel is a lid, so on an exact tie with the tray detection prefers this.
 */
export const trayLid: StructureDef = {
  ...tray,
  id: "tray-lid",
  name: "Tray Lid (lid & base box)",
  reference: "ECMA B10.20 (as telescoping lid)",
  description:
    "Top half of a lid-and-base box: a printed top panel with four walls and corner flaps, worn over a tray.",
  build(p) {
    const b = tray.build(p);
    return { ...b, closedRotation: { axis: [1, 0, 0], angle: -90 } } as ReturnType<
      typeof tray.build
    >;
  },
};
