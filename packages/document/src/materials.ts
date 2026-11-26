export interface Substrate {
  id: string;
  name: string;
  /** Which structure kinds this substrate applies to. */
  kinds: ("folding" | "surface")[];
  color: string;
  edgeColor: string;
  roughness: number;
  metalness: number;
  /** 0..1 – used for glass / clear film. */
  transmission?: number;
  /** Visible fibre/noise strength for paper boards. */
  grain?: number;
}

export const substrates: Substrate[] = [
  {
    id: "sbs-white",
    name: "White paperboard (SBS)",
    kinds: ["folding"],
    color: "#f7f6f2",
    edgeColor: "#e9e6dc",
    roughness: 0.75,
    metalness: 0,
    grain: 0.04,
  },
  {
    id: "kraft",
    name: "Kraft board",
    kinds: ["folding"],
    color: "#c49a6c",
    edgeColor: "#b08455",
    roughness: 0.9,
    metalness: 0,
    grain: 0.12,
  },
  {
    id: "black-board",
    name: "Black board",
    kinds: ["folding"],
    color: "#1d1d1f",
    edgeColor: "#141414",
    roughness: 0.7,
    metalness: 0,
    grain: 0.05,
  },
  {
    id: "e-flute",
    name: "Corrugated E-flute (white)",
    kinds: ["folding"],
    color: "#f1efe9",
    edgeColor: "#c9ab82",
    roughness: 0.85,
    metalness: 0,
    grain: 0.06,
  },
  {
    id: "metallic-board",
    name: "Metallised board",
    kinds: ["folding"],
    color: "#d9dde3",
    edgeColor: "#e9e6dc",
    roughness: 0.25,
    metalness: 0.85,
  },
  {
    id: "aluminium",
    name: "Aluminium",
    kinds: ["surface"],
    color: "#d5d8dc",
    edgeColor: "#d5d8dc",
    roughness: 0.28,
    metalness: 1,
  },
  {
    id: "plastic-white",
    name: "White plastic (PP/PE)",
    kinds: ["surface"],
    color: "#f4f4f4",
    edgeColor: "#f4f4f4",
    roughness: 0.35,
    metalness: 0,
  },
  {
    id: "plastic-black",
    name: "Black plastic",
    kinds: ["surface"],
    color: "#202022",
    edgeColor: "#202022",
    roughness: 0.35,
    metalness: 0,
  },
  {
    id: "glass-clear",
    name: "Clear glass",
    kinds: ["surface"],
    color: "#ffffff",
    edgeColor: "#ffffff",
    roughness: 0.05,
    metalness: 0,
    transmission: 0.95,
  },
  {
    id: "glass-amber",
    name: "Amber glass",
    kinds: ["surface"],
    color: "#9a5a1c",
    edgeColor: "#9a5a1c",
    roughness: 0.05,
    metalness: 0,
    transmission: 0.8,
  },
  {
    id: "film-matte",
    name: "Matte film",
    kinds: ["surface"],
    color: "#f2f2f2",
    edgeColor: "#f2f2f2",
    roughness: 0.85,
    metalness: 0,
  },
  {
    id: "film-foil",
    name: "Foil film",
    kinds: ["surface"],
    color: "#cfd3d8",
    edgeColor: "#cfd3d8",
    roughness: 0.3,
    metalness: 0.9,
  },
  {
    id: "kraft-film",
    name: "Kraft paper film",
    kinds: ["surface"],
    color: "#c49a6c",
    edgeColor: "#c49a6c",
    roughness: 0.9,
    metalness: 0,
    grain: 0.1,
  },
];

export const getSubstrate = (id: string): Substrate =>
  substrates.find((s) => s.id === id) ?? substrates[0]!;

export const defaultSubstrateFor = (structureId: string): string => {
  switch (structureId) {
    case "can":
      return "aluminium";
    case "bottle":
    case "tube":
      return "plastic-white";
    case "jar":
      return "glass-clear";
    case "shipping-box":
    case "mailer-box":
      return "e-flute";
    case "stand-up-pouch":
      return "film-matte";
    default:
      return "sbs-white";
  }
};

export const finishLabels: Record<string, string> = {
  none: "None",
  "foil-gold": "Hot foil – gold",
  "foil-silver": "Hot foil – silver",
  "foil-rose": "Hot foil – rose gold",
  "foil-holo": "Holographic foil",
  "spot-uv": "Spot UV (gloss)",
  emboss: "Emboss",
  deboss: "Deboss",
};
