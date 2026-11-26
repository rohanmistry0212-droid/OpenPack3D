import { rect, v2 } from "../math";
import type { PanelDef, ParamSpec, StructureDef, Vec2 } from "../types";
import { closureDims, dustFlaps, lidWithTuck, tubeBody } from "./boxes";
import { glueFlap, sideFlapH, tuckFlap } from "./shapes";

const mm = (
  label: string,
  min: number,
  max: number,
  def: number,
  group: ParamSpec["group"] = "size",
): ParamSpec => ({
  label,
  min,
  max,
  default: def,
  step: 1,
  unit: "mm",
  group,
});

const thickness = (def: number, max = 3): ParamSpec => ({
  label: "Board thickness",
  min: 0.2,
  max,
  default: def,
  step: 0.05,
  unit: "mm",
  group: "advanced",
});

/** Horizontal position and width of the four tube panels (front, right, back, left). */
const tubeSlots = (L: number, W: number) =>
  [
    { id: "front", x0: 0, w: L, major: true },
    { id: "right", x0: L, w: W, major: false },
    { id: "back", x0: L + W, w: L, major: true },
    { id: "left", x0: 2 * L + W, w: W, major: false },
  ] as const;

/**
 * Regular-slotted-container style flaps (FEFCO 0201) on the top or bottom of the tube:
 * all flaps are W/2 deep, separated by slots. The two side (minor) flaps fold first and sit
 * underneath the front/back (major) flaps, which meet in the middle.
 */
function rscFlaps(
  L: number,
  W: number,
  H: number,
  where: "top" | "bottom",
  slot: number,
): PanelDef[] {
  const y = where === "top" ? 0 : H;
  const s = slot / 2;
  return tubeSlots(L, W).map(({ id, x0, w, major }) => {
    // Minor flaps fold along the length; cap them so they never reach the opposite wall.
    const d = major ? W / 2 : Math.min(W / 2, L / 2 - slot);
    return {
      id: `${where}_flap_${id}`,
      name: `${where === "top" ? "Top" : "Bottom"} ${major ? "major" : "minor"} flap (${id})`,
      role: "flap" as const,
      polygon: rect(x0 + s, where === "top" ? -d : H, w - 2 * s, d),
      parent: id,
      hinge: { a: v2(x0 + s, y), b: v2(x0 + w - s, y), angle: 90, order: major ? 2 : 1 },
      layer: major ? 0 : 1,
      printable: true,
    };
  });
}

export const shippingBox: StructureDef = {
  id: "shipping-box",
  name: "Shipping Box (RSC)",
  category: "box",
  reference: "FEFCO 0201",
  description:
    "Regular slotted corrugated shipper: four body panels, glue flap and half-width flaps top and bottom.",
  params: {
    L: mm("Length", 50, 1200, 300),
    W: mm("Width", 50, 800, 200),
    H: mm("Height", 30, 1200, 150),
    t: thickness(1.5, 7),
  },
  build(p) {
    const { L, W, H } = p as { L: number; W: number; H: number };
    const slot = Math.min(6, p.t! * 2 + 1, W * 0.05);
    return {
      kind: "folding",
      rootId: "front",
      thickness: p.t!,
      insidePrint: true,
      panels: [
        ...tubeBody(L, W, H),
        ...rscFlaps(L, W, H, "top", slot),
        ...rscFlaps(L, W, H, "bottom", slot),
      ],
    };
  },
};

export const mailerBox: StructureDef = {
  id: "mailer-box",
  name: "Mailer Box",
  category: "box",
  reference: "FEFCO 0427 (simplified)",
  description:
    "E-commerce mailer: tray with corner locks and a hinged lid whose front tuck and side flaps close inside the walls.",
  params: {
    L: mm("Length", 60, 600, 250),
    W: mm("Width", 50, 500, 180),
    H: mm("Height", 20, 300, 70),
    t: thickness(1.5, 5),
  },
  build(p) {
    const { L, W, H } = p as { L: number; W: number; H: number };
    const f = Math.min(W * 0.4, H * 1.5, 40);
    const tuck = Math.min(H * 0.7, 45);
    const side = Math.min(H * 0.75, W * 0.45, 45);
    const lidY = W + H; // lid hinge: top edge of the back wall (far end in the dieline)
    const corner = (wall: "wall_front" | "wall_back", s: "left" | "right"): PanelDef => {
      const y0 = wall === "wall_front" ? -H : W;
      const x = s === "left" ? 0 : L;
      return {
        id: `${wall}_flap_${s}`,
        name: `Corner flap (${wall.replace("wall_", "")} ${s})`,
        role: "flap",
        polygon: glueFlap(x, y0, H, f, s === "left" ? -1 : 1),
        parent: wall,
        hinge: { a: v2(x, y0), b: v2(x, y0 + H), angle: 90, order: 1 },
        layer: 1,
        printable: false,
      };
    };
    const lidSide = (s: "left" | "right"): PanelDef => {
      const x = s === "left" ? 0 : L;
      return {
        id: `lid_flap_${s}`,
        name: `Lid side flap (${s})`,
        role: "dust",
        polygon: glueFlap(x, lidY, W, side, s === "left" ? -1 : 1),
        parent: "lid",
        hinge: { a: v2(x, lidY), b: v2(x, lidY + W), angle: 90, order: 4 },
        layer: 2,
        printable: true,
      };
    };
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
      corner("wall_front", "left"),
      corner("wall_front", "right"),
      corner("wall_back", "left"),
      corner("wall_back", "right"),
      {
        id: "lid",
        name: "Lid",
        role: "lid",
        polygon: rect(0, lidY, L, W),
        parent: "wall_back",
        hinge: { a: v2(0, lidY), b: v2(L, lidY), angle: 90, order: 3 },
        printable: true,
      },
      {
        id: "lid_tuck",
        name: "Lid front tuck",
        role: "tuck",
        polygon: tuckFlap(0, lidY + W, L, tuck, 1),
        parent: "lid",
        hinge: { a: v2(0, lidY + W), b: v2(L, lidY + W), angle: 90, order: 4 },
        layer: 1,
        printable: true,
      },
      lidSide("left"),
      lidSide("right"),
    ];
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

export const snapLockBottom: StructureDef = {
  id: "snap-lock-bottom",
  name: "Snap-Lock Bottom Box",
  category: "box",
  reference: "ECMA A60.20 (1-2-3 bottom)",
  description:
    "Tuck top with a 1-2-3 snap-lock bottom: side flaps fold in, then the front flap, then the back flap locks over.",
  params: {
    L: { label: "Length", min: 30, max: 400, default: 90, step: 1, unit: "mm", group: "size" },
    W: { label: "Width", min: 20, max: 300, default: 60, step: 1, unit: "mm", group: "size" },
    H: { label: "Height", min: 30, max: 600, default: 180, step: 1, unit: "mm", group: "size" },
    t: thickness(0.45),
  },
  build(p) {
    const { L, W, H, tuck, dust } = closureDims(p);
    const xs = tubeSlots(L, W);
    const [front, right, back, left] = xs;
    const lockFlap = (x0: number, w: number, d: number): Vec2[] => [
      v2(x0, H),
      v2(x0 + w, H),
      v2(x0 + w, H + d * 0.82),
      v2(x0 + w * 0.68, H + d),
      v2(x0 + w * 0.32, H + d),
      v2(x0, H + d * 0.82),
    ];
    const bottom: PanelDef[] = [
      {
        id: "bottom_side_right",
        name: "Bottom side flap (right)",
        role: "flap",
        polygon: sideFlapH(right.x0, H, right.w, Math.min(W * 0.5, L * 0.45), 1),
        parent: "right",
        hinge: { a: v2(right.x0, H), b: v2(right.x0 + right.w, H), angle: 90, order: 1 },
        layer: 2,
        printable: false,
      },
      {
        id: "bottom_side_left",
        name: "Bottom side flap (left)",
        role: "flap",
        polygon: sideFlapH(left.x0, H, left.w, Math.min(W * 0.5, L * 0.45), 1),
        parent: "left",
        hinge: { a: v2(left.x0, H), b: v2(left.x0 + left.w, H), angle: 90, order: 1 },
        layer: 2,
        printable: false,
      },
      {
        id: "bottom_front",
        name: "Bottom front flap",
        role: "flap",
        polygon: sideFlapH(front.x0, H, front.w, W * 0.6, 1),
        parent: "front",
        hinge: { a: v2(front.x0, H), b: v2(front.x0 + front.w, H), angle: 90, order: 2 },
        layer: 1,
        printable: false,
      },
      {
        id: "bottom_back",
        name: "Bottom lock flap",
        role: "flap",
        polygon: lockFlap(back.x0, back.w, W),
        parent: "back",
        hinge: { a: v2(back.x0, H), b: v2(back.x0 + back.w, H), angle: 90, order: 3 },
        printable: true,
      },
    ];
    return {
      kind: "folding",
      rootId: "front",
      thickness: p.t!,
      insidePrint: true,
      panels: [
        ...tubeBody(L, W, H),
        ...dustFlaps(L, W, H, dust, "top"),
        ...lidWithTuck("back", "top", L, W, H, tuck),
        ...bottom,
      ],
    };
  },
};

/** Gable geometry shared by `build` and `closedSize`. */
function gable(p: { W: number; R: number }) {
  const g = p.W * 0.75; // roof slant length
  const ridge = Math.sqrt(g * g - (p.W / 2) ** 2);
  const angle = (Math.asin(p.W / 2 / g) * 180) / Math.PI;
  return { g, ridge, angle, handle: p.R };
}

export const gableBox: StructureDef = {
  id: "gable-box",
  name: "Gable Box",
  category: "box",
  reference: "ECMA style gable carrier (simplified)",
  description: "Carrier box with a peaked roof and a carry handle; flat RSC-style bottom.",
  params: {
    L: mm("Length", 40, 400, 150),
    W: mm("Width", 30, 300, 90),
    H: mm("Height", 30, 400, 120),
    R: mm("Handle height", 15, 120, 40, "advanced"),
    t: thickness(0.5),
  },
  closedSize: (p) => [p.L!, p.H! + gable({ W: p.W!, R: p.R! }).ridge + p.R!, p.W!],
  build(p) {
    const { L, W, H, R } = p as { L: number; W: number; H: number; R: number };
    const { g, ridge, angle } = gable({ W, R });
    const body = tubeBody(L, W, H).map((panel) => {
      if (panel.id !== "right" && panel.id !== "left") return panel;
      const x0 = panel.id === "right" ? L : 2 * L + W;
      // Side panels carry the triangular gable ends.
      return {
        ...panel,
        polygon: [v2(x0, 0), v2(x0 + W / 2, -ridge), v2(x0 + W, 0), v2(x0 + W, H), v2(x0, H)],
      };
    });
    const roof = (id: "front" | "back"): PanelDef[] => {
      const x0 = id === "front" ? 0 : L + W;
      const handleW = L * 0.8;
      const hx = x0 + (L - handleW) / 2;
      return [
        {
          id: `roof_${id}`,
          name: `Roof (${id})`,
          role: "lid",
          polygon: rect(x0, -g, L, g),
          parent: id,
          hinge: { a: v2(x0, 0), b: v2(x0 + L, 0), angle, order: 1 },
          printable: true,
        },
        {
          id: `handle_${id}`,
          name: `Handle (${id})`,
          role: "flap",
          polygon: tuckFlap(hx, -g, handleW, R, -1),
          parent: `roof_${id}`,
          // Fold back up to vertical so both handles stand back to back at the ridge.
          hinge: { a: v2(hx, -g), b: v2(hx + handleW, -g), angle: -angle, order: 2 },
          layer: -0.5,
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
        ...body,
        ...roof("front"),
        ...roof("back"),
        ...rscFlaps(L, W, H, "bottom", Math.min(3, W * 0.05)),
      ],
    };
  },
};

export const displayBox: StructureDef = {
  id: "display-box",
  name: "Counter Display Box",
  category: "tray",
  reference: "PDQ counter display",
  description:
    "Open-front counter display tray with a tall header panel for branding and sloped side walls.",
  params: {
    L: mm("Length", 80, 600, 220),
    W: mm("Depth", 60, 400, 160),
    H: mm("Front height", 20, 300, 60),
    T: mm("Header height", 40, 600, 220),
    t: thickness(0.6),
  },
  closedSize: (p) => [p.L!, Math.max(p.T!, p.H!), p.W!],
  build(p) {
    const { L, W, H } = p as { L: number; W: number; H: number };
    const T = Math.max(p.T!, H);
    const f = Math.min(W * 0.35, 30);
    // Height of the sloped side wall at depth f from the back – the back corner flaps stop there.
    const backFlapH = Math.max(H, T - ((T - H) * f) / W) - 2;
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
        id: "header",
        name: "Header",
        role: "wall",
        polygon: rect(0, W, L, T),
        parent: "base",
        hinge: { a: v2(0, W), b: v2(L, W), angle: 90, order: 0 },
        printable: true,
      },
      {
        id: "wall_left",
        name: "Left wall",
        role: "wall",
        polygon: [v2(0, 0), v2(0, W), v2(-T, W), v2(-H, 0)],
        parent: "base",
        hinge: { a: v2(0, 0), b: v2(0, W), angle: 90, order: 2 },
        printable: true,
      },
      {
        id: "wall_right",
        name: "Right wall",
        role: "wall",
        polygon: [v2(L, 0), v2(L + H, 0), v2(L + T, W), v2(L, W)],
        parent: "base",
        hinge: { a: v2(L, 0), b: v2(L, W), angle: 90, order: 2 },
        printable: true,
      },
    ];
    for (const s of ["left", "right"] as const) {
      const x = s === "left" ? 0 : L;
      const dir = s === "left" ? -1 : 1;
      panels.push(
        {
          id: `front_flap_${s}`,
          name: `Corner flap (front ${s})`,
          role: "flap",
          polygon: glueFlap(x, -H, H, f, dir),
          parent: "wall_front",
          hinge: { a: v2(x, -H), b: v2(x, 0), angle: 90, order: 1 },
          layer: 1,
          printable: false,
        },
        {
          id: `header_flap_${s}`,
          name: `Corner flap (header ${s})`,
          role: "flap",
          polygon: glueFlap(x, W, backFlapH, f, dir),
          parent: "header",
          hinge: { a: v2(x, W), b: v2(x, W + backFlapH), angle: 90, order: 1 },
          layer: 1,
          printable: false,
        },
      );
    }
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
