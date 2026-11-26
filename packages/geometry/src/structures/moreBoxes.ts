import { rect, v2 } from "../math";
import type { PanelDef, ParamSpec, StructureDef, Vec2 } from "../types";
import { tubeBody } from "./boxes";
import { glueFlap, tuckFlap } from "./shapes";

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

/**
 * Tuck-top, 1-2-3 snap-lock bottom carton in the common industry layout
 * (glue | back + lid | left | front | right). Proportions of the flaps follow a production
 * dieline (JACY 12W spot light) measured from the artwork, scaled by W and L.
 */
export const snapLockBottom: StructureDef = {
  id: "snap-lock-bottom",
  name: "Snap-Lock Bottom Box",
  category: "box",
  reference: "ECMA A60.20 (1-2-3 bottom)",
  description:
    "Tuck top lid on the back panel and a 1-2-3 snap-lock bottom: side hooks fold in, the front tab flap follows and the notched back flap locks over.",
  params: {
    L: { label: "Length", min: 30, max: 400, default: 105, step: 0.5, unit: "mm", group: "size" },
    W: { label: "Width", min: 20, max: 300, default: 60, step: 0.5, unit: "mm", group: "size" },
    H: { label: "Height", min: 30, max: 600, default: 105, step: 0.5, unit: "mm", group: "size" },
    // Printers vary the top tuck a lot (13–25 mm on similar cartons), so it is its own setting.
    T: {
      label: "Top tuck depth",
      min: 6,
      max: 60,
      default: 17.4,
      step: 0.1,
      unit: "mm",
      group: "advanced",
    },
    t: thickness(0.45),
  },
  build(p) {
    const { L, W, H, T } = p as { L: number; W: number; H: number; T: number };
    // Panel x positions: back | left | front | right (glue flap on the back's free edge).
    const xBack = 0;
    const xLeft = L;
    const xFront = L + W;
    const xRight = 2 * L + W;
    const tuck = Math.min(T, H * 0.4, W * 0.9);
    const dust = Math.min(W * 0.52, L * 0.45);
    const glue = Math.min(15, Math.max(8, W * 0.25), L * 0.4);
    const sideHook = Math.min(W * 0.66, L * 0.48);

    /** Top dust flap: square on the outer edge, tapering towards the front panel. */
    const dustFlapTop = (x0: number, taperRight: boolean): Vec2[] => {
      const pts: [number, number][] = [
        [0.026, 0],
        [0.026, -1],
        [0.79, -1],
        [0.84, -0.85],
        [0.926, -0.34],
        [0.96, -0.28],
        [1, 0],
      ];
      const shape = pts.map(([u, v]) => v2(x0 + (taperRight ? u : 1 - u) * W, v * dust));
      return taperRight ? shape : shape.reverse();
    };
    /** Bottom hook flap on a side panel (hook towards the front panel). */
    const sideHookFlap = (x0: number, hookRight: boolean): Vec2[] => {
      const pts: [number, number][] = [
        [0, 0],
        [0.485, 0.38],
        [0.5, sideHook / W],
        [1, sideHook / W],
        [1, 0],
      ];
      const m = (u: number) => (hookRight ? 1 - u : u);
      const shape = pts.map(([u, v]) => v2(x0 + m(u) * W, H + Math.min(v * W, sideHook)));
      return hookRight ? shape.reverse() : shape;
    };
    const frontTab: Vec2[] = [
      v2(xFront, H),
      v2(xFront + 0.22 * L, H + 0.49 * W),
      v2(xFront + 0.22 * L, H + 0.78 * W),
      v2(xFront + 0.78 * L, H + 0.78 * W),
      v2(xFront + 0.78 * L, H + 0.49 * W),
      v2(xFront + L, H),
    ];
    const backLock: Vec2[] = [
      v2(xBack, H),
      v2(xBack + L, H),
      v2(xBack + L, H + 0.78 * W),
      v2(xBack + 0.775 * L, H + 0.78 * W),
      v2(xBack + 0.775 * L, H + 0.51 * W),
      v2(xBack + 0.225 * L, H + 0.51 * W),
      v2(xBack + 0.225 * L, H + 0.78 * W),
      v2(xBack, H + 0.78 * W),
    ];

    const panels: PanelDef[] = [
      { id: "front", name: "Front", role: "face", polygon: rect(xFront, 0, L, H), printable: true },
      {
        id: "left",
        name: "Left side",
        role: "face",
        polygon: rect(xLeft, 0, W, H),
        parent: "front",
        hinge: { a: v2(xFront, 0), b: v2(xFront, H), angle: 90, order: 0 },
        printable: true,
      },
      {
        id: "back",
        name: "Back",
        role: "face",
        polygon: rect(xBack, 0, L, H),
        parent: "left",
        hinge: { a: v2(xLeft, 0), b: v2(xLeft, H), angle: 90, order: 0 },
        printable: true,
      },
      {
        id: "right",
        name: "Right side",
        role: "face",
        polygon: rect(xRight, 0, W, H),
        parent: "front",
        hinge: { a: v2(xRight, 0), b: v2(xRight, H), angle: 90, order: 0 },
        printable: true,
      },
      {
        id: "glue",
        name: "Glue flap",
        role: "glue",
        polygon: glueFlap(xBack, 0, H, glue, -1),
        parent: "back",
        hinge: { a: v2(xBack, 0), b: v2(xBack, H), angle: 90, order: 0 },
        layer: 1,
        printable: false,
      },
      // Top: lid + tuck on the back, dust flaps on the sides.
      {
        id: "top_lid",
        name: "Top lid",
        role: "lid",
        polygon: rect(xBack, -W, L, W),
        parent: "back",
        hinge: { a: v2(xBack, 0), b: v2(xBack + L, 0), angle: 90, order: 2 },
        printable: true,
      },
      {
        id: "top_tuck",
        name: "Top tuck flap",
        role: "tuck",
        polygon: tuckFlap(xBack, -W, L, tuck, -1),
        parent: "top_lid",
        hinge: { a: v2(xBack, -W), b: v2(xBack + L, -W), angle: 90, order: 3 },
        layer: 1,
        printable: true,
      },
      {
        id: "top_dust_left",
        name: "Top dust flap (left)",
        role: "dust",
        polygon: dustFlapTop(xLeft, true),
        parent: "left",
        hinge: { a: v2(xLeft + 0.026 * W, 0), b: v2(xLeft + W, 0), angle: 90, order: 1 },
        layer: 1,
        printable: true,
      },
      {
        id: "top_dust_right",
        name: "Top dust flap (right)",
        role: "dust",
        polygon: dustFlapTop(xRight, false),
        parent: "right",
        hinge: { a: v2(xRight, 0), b: v2(xRight + 0.974 * W, 0), angle: 90, order: 1 },
        layer: 1,
        printable: true,
      },
      // Bottom: 1-2-3 snap lock.
      {
        id: "bottom_hook_left",
        name: "Bottom hook (left)",
        role: "flap",
        polygon: sideHookFlap(xLeft, false),
        parent: "left",
        hinge: { a: v2(xLeft, H), b: v2(xLeft + W, H), angle: 90, order: 1 },
        layer: 2,
        printable: true,
      },
      {
        id: "bottom_hook_right",
        name: "Bottom hook (right)",
        role: "flap",
        polygon: sideHookFlap(xRight, true),
        parent: "right",
        hinge: { a: v2(xRight, H), b: v2(xRight + W, H), angle: 90, order: 1 },
        layer: 2,
        printable: true,
      },
      {
        id: "bottom_front",
        name: "Bottom tab flap",
        role: "flap",
        polygon: frontTab,
        parent: "front",
        hinge: { a: v2(xFront, H), b: v2(xFront + L, H), angle: 90, order: 2 },
        layer: 1,
        printable: true,
      },
      {
        id: "bottom_back",
        name: "Bottom lock flap",
        role: "flap",
        polygon: backLock,
        parent: "back",
        hinge: { a: v2(xBack, H), b: v2(xBack + L, H), angle: 90, order: 3 },
        printable: true,
      },
    ];
    return { kind: "folding", rootId: "front", thickness: p.t!, insidePrint: true, panels };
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

/**
 * Roll-end tuck-front mailer (full FEFCO 0427): like `mailerBox`, but the side walls are double.
 * Each side wall rolls over a narrow rim and comes back down inside, trapping the front/back
 * wall ears between the two layers; small tabs at the foot of the inner wall rest on the base.
 * The lid is inset by the rim on both sides so its side flaps drop inside the inner walls.
 * Layout and proportions follow a production LED panel-light carton (base 220 × 200, walls 40).
 */
export const rollEndMailer: StructureDef = {
  id: "roll-end-mailer",
  name: "Roll End Mailer (double walls)",
  category: "box",
  reference: "FEFCO 0427",
  description:
    "Mailer with rolled double side walls: the walls fold over a rim and lock inside, the lid's front tuck and side flaps close inside.",
  params: {
    L: mm("Length", 60, 600, 220),
    W: mm("Width", 50, 500, 200),
    H: mm("Height", 15, 300, 40),
    t: thickness(0.5, 3),
  },
  build(p) {
    const { L, W, H, t } = p as { L: number; W: number; H: number; t: number };
    // Rim between the two wall layers, and the foot tabs that sit inside it.
    const r = Math.min(Math.max(H * 0.125, 3 * t, 3), 12, L * 0.05);
    const inner = H - t;
    const tab = r * 0.75;
    // Front and back ears meet in the middle of a shallow box at most.
    const ear = Math.min(H - 2 * t, W / 2 - t);
    const flap = Math.min(H * 0.92, W * 0.45);
    const tuck = Math.min(H - t, 45);
    const lidY = W + H;
    const lidX0 = r;
    const lidW = L - 2 * r;
    // Centre lock tab on the tuck: it slots in at the foot of the front wall and lies on the base.
    const lockW = lidW * 0.27;
    const lockD = Math.min(H * 0.4, W * 0.25);
    const lockTaper = Math.min(lockD, lockW) * 0.2;

    /** Near-rectangular vertical flap (2 mm lead-in chamfers), as on the production carton. */
    const squareFlapV = (x: number, y0: number, h: number, w: number, dir: 1 | -1): Vec2[] => {
      const c = Math.min(2, h * 0.1, w * 0.5);
      return [v2(x, y0), v2(x + dir * w, y0 + c), v2(x + dir * w, y0 + h - c), v2(x, y0 + h)];
    };
    const earFlap = (wall: "wall_front" | "wall_back", s: "left" | "right"): PanelDef => {
      const y0 = wall === "wall_front" ? -H : W;
      const x = s === "left" ? 0 : L;
      return {
        id: `${wall}_ear_${s}`,
        name: `Ear (${wall.replace("wall_", "")} ${s})`,
        role: "flap",
        polygon: squareFlapV(x, y0, H, ear, s === "left" ? -1 : 1),
        parent: wall,
        hinge: { a: v2(x, y0), b: v2(x, y0 + H), angle: 90, order: 1 },
        layer: 1,
        printable: false,
      };
    };
    /** Outer wall → rim → inner wall → foot tab, rolling away from the base on one side. */
    const sideWall = (s: "left" | "right"): PanelDef[] => {
      const d = s === "left" ? -1 : 1;
      const x0 = s === "left" ? 0 : L;
      const xs = [x0, x0 + d * H, x0 + d * (H + r), x0 + d * (H + r + inner)];
      const strip = (a: number, b: number) => rect(Math.min(a, b), 0, Math.abs(b - a), W);
      const name = s === "left" ? "Left" : "Right";
      const hinge = (x: number, order: number) => ({
        a: v2(x, 0),
        b: v2(x, W),
        angle: 90,
        order,
      });
      return [
        {
          id: `wall_${s}`,
          name: `${name} wall`,
          role: "wall",
          polygon: strip(xs[0]!, xs[1]!),
          parent: "base",
          hinge: hinge(xs[0]!, 2),
          printable: true,
        },
        {
          id: `rim_${s}`,
          name: `${name} wall rim`,
          role: "wall",
          polygon: strip(xs[1]!, xs[2]!),
          parent: `wall_${s}`,
          hinge: hinge(xs[1]!, 3),
          printable: true,
        },
        {
          id: `inner_${s}`,
          name: `${name} inner wall`,
          role: "wall",
          polygon: strip(xs[2]!, xs[3]!),
          parent: `rim_${s}`,
          hinge: hinge(xs[2]!, 3),
          printable: true,
        },
        {
          id: `foot_${s}`,
          name: `${name} wall foot tab`,
          role: "flap",
          polygon: glueFlap(xs[3]!, 0, W, tab, d as 1 | -1),
          parent: `inner_${s}`,
          hinge: hinge(xs[3]!, 3),
          // Rests on the base: one layer up so it does not share the base's inside surface.
          layer: 1,
          printable: false,
        },
      ];
    };
    const lidSide = (s: "left" | "right"): PanelDef => {
      const x = s === "left" ? lidX0 : lidX0 + lidW;
      return {
        id: `lid_flap_${s}`,
        name: `Lid side flap (${s})`,
        role: "dust",
        polygon: squareFlapV(x, lidY, W, flap, s === "left" ? -1 : 1),
        parent: "lid",
        hinge: { a: v2(x, lidY), b: v2(x, lidY + W), angle: 90, order: 5 },
        layer: 1,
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
      earFlap("wall_front", "left"),
      earFlap("wall_front", "right"),
      earFlap("wall_back", "left"),
      earFlap("wall_back", "right"),
      ...sideWall("left"),
      ...sideWall("right"),
      {
        id: "lid",
        name: "Lid",
        role: "lid",
        polygon: rect(lidX0, lidY, lidW, W),
        parent: "wall_back",
        hinge: { a: v2(lidX0, lidY), b: v2(lidX0 + lidW, lidY), angle: 90, order: 4 },
        printable: true,
      },
      {
        id: "lid_tuck",
        name: "Lid front tuck",
        role: "tuck",
        polygon: (() => {
          const c = Math.min(2, tuck * 0.1);
          const y = lidY + W;
          return [
            v2(lidX0, y),
            v2(lidX0 + lidW, y),
            v2(lidX0 + lidW - c, y + tuck),
            v2(lidX0 + c, y + tuck),
          ];
        })(),
        parent: "lid",
        hinge: { a: v2(lidX0, lidY + W), b: v2(lidX0 + lidW, lidY + W), angle: 90, order: 5 },
        layer: 1,
        printable: true,
      },
      lidSide("left"),
      lidSide("right"),
    ];
    // Only when the tuck reaches the base: the tab then turns back and lies on it.
    if (tuck >= H - t - 1e-9)
      panels.push({
        id: "lid_lock",
        name: "Tuck lock tab",
        role: "flap",
        polygon: [
          v2(lidX0 + (lidW - lockW) / 2, lidY + W + tuck),
          v2(lidX0 + (lidW + lockW) / 2, lidY + W + tuck),
          v2(lidX0 + (lidW + lockW) / 2 - lockTaper, lidY + W + tuck + lockD),
          v2(lidX0 + (lidW - lockW) / 2 + lockTaper, lidY + W + tuck + lockD),
        ],
        parent: "lid_tuck",
        hinge: {
          a: v2(lidX0 + (lidW - lockW) / 2, lidY + W + tuck),
          b: v2(lidX0 + (lidW + lockW) / 2, lidY + W + tuck),
          angle: 90,
          order: 6,
        },
        layer: 1,
        printable: true,
      });
    return {
      kind: "folding",
      rootId: "base",
      thickness: t,
      insidePrint: true,
      closedRotation: { axis: [1, 0, 0], angle: 90 },
      panels,
    };
  },
};
