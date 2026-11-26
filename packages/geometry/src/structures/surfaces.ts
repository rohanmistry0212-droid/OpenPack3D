import { rect, smoothstep } from "../math";
import type { MeshData, PanelDef, StructureDef, SurfacePart, SurfacePartRole } from "../types";

const SEGMENTS = 96;

interface ProfilePoint {
  r: number;
  y: number;
}

function computeNormals(positions: number[], indices: number[]): number[] {
  const normals = new Array<number>(positions.length).fill(0);
  for (let i = 0; i < indices.length; i += 3) {
    const a = indices[i]! * 3,
      b = indices[i + 1]! * 3,
      c = indices[i + 2]! * 3;
    const ux = positions[b]! - positions[a]!,
      uy = positions[b + 1]! - positions[a + 1]!,
      uz = positions[b + 2]! - positions[a + 2]!;
    const vx = positions[c]! - positions[a]!,
      vy = positions[c + 1]! - positions[a + 1]!,
      vz = positions[c + 2]! - positions[a + 2]!;
    const nx = uy * vz - uz * vy,
      ny = uz * vx - ux * vz,
      nz = ux * vy - uy * vx;
    for (const k of [a, b, c]) {
      normals[k] = normals[k]! + nx;
      normals[k + 1] = normals[k + 1]! + ny;
      normals[k + 2] = normals[k + 2]! + nz;
    }
  }
  for (let i = 0; i < normals.length; i += 3) {
    const l = Math.hypot(normals[i]!, normals[i + 1]!, normals[i + 2]!) || 1;
    normals[i] = normals[i]! / l;
    normals[i + 1] = normals[i + 1]! / l;
    normals[i + 2] = normals[i + 2]! / l;
  }
  return normals;
}

function toMesh(positions: number[], uvs: number[], indices: number[]): MeshData {
  return {
    positions: new Float32Array(positions),
    normals: new Float32Array(computeNormals(positions, indices)),
    uvs: new Float32Array(uvs),
    indices: new Uint32Array(indices),
    groups: [{ start: 0, count: indices.length, materialIndex: 0 }],
  };
}

/**
 * Grid mesh: `rows` × `cols` vertices from a position/uv generator. Faces wind counter-clockwise
 * when columns increase to the viewer's right and rows increase upwards.
 */
function grid(
  rows: number,
  cols: number,
  at: (i: number, j: number) => { p: [number, number, number]; uv: [number, number] },
  flip = false,
): MeshData {
  const positions: number[] = [];
  const uvs: number[] = [];
  const indices: number[] = [];
  for (let i = 0; i < rows; i++) {
    for (let j = 0; j < cols; j++) {
      const { p, uv } = at(i, j);
      positions.push(...p);
      uvs.push(...uv);
    }
  }
  for (let i = 0; i < rows - 1; i++) {
    for (let j = 0; j < cols - 1; j++) {
      const a = i * cols + j,
        b = a + 1,
        c = a + cols,
        d = c + 1;
      if (flip) indices.push(a, c, b, b, c, d);
      else indices.push(a, b, c, b, d, c);
    }
  }
  return toMesh(positions, uvs, indices);
}

/** Surface of revolution. Profile ordered bottom → top. Seam at the back (u = 0/1), front at u = 0.5. */
function lathe(profile: ProfilePoint[], vRange?: [number, number]): MeshData {
  const s: number[] = [0];
  for (let i = 1; i < profile.length; i++) {
    const a = profile[i - 1]!,
      b = profile[i]!;
    s.push(s[i - 1]! + Math.hypot(b.r - a.r, b.y - a.y));
  }
  const total = s[s.length - 1]! || 1;
  const [v0, v1] = vRange ?? [0, total];
  return grid(profile.length, SEGMENTS + 1, (i, j) => {
    const u = j / SEGMENTS;
    const theta = 2 * Math.PI * (u - 0.5);
    const { r, y } = profile[i]!;
    return { p: [r * Math.sin(theta), y, r * Math.cos(theta)], uv: [u, (s[i]! - v0) / (v1 - v0)] };
  });
}

function arcLength(profile: ProfilePoint[]): number {
  let s = 0;
  for (let i = 1; i < profile.length; i++)
    s += Math.hypot(profile[i]!.r - profile[i - 1]!.r, profile[i]!.y - profile[i - 1]!.y);
  return s;
}

function part(id: string, name: string, role: SurfacePartRole, mesh: MeshData): SurfacePart {
  return { id, name, role, mesh };
}

/** Label artboard split into front (middle half) and two back quarters for artwork anchoring. */
function wrapPanels(width: number, height: number): PanelDef[] {
  return [
    {
      id: "back_left",
      name: "Back (left)",
      role: "label",
      polygon: rect(0, 0, width / 4, height),
      printable: true,
    },
    {
      id: "front",
      name: "Front",
      role: "label",
      polygon: rect(width / 4, 0, width / 2, height),
      printable: true,
    },
    {
      id: "back_right",
      name: "Back (right)",
      role: "label",
      polygon: rect((width * 3) / 4, 0, width / 4, height),
      printable: true,
    },
  ];
}

const bez = (n: number, f: (t: number) => ProfilePoint): ProfilePoint[] =>
  Array.from({ length: n + 1 }, (_, i) => f(i / n));

export const can: StructureDef = {
  id: "can",
  name: "Beverage Can",
  category: "can",
  description: "Two-piece aluminium can with full-wrap printed body.",
  params: {
    D: { label: "Diameter", min: 40, max: 120, default: 66, step: 1, unit: "mm", group: "size" },
    H: { label: "Height", min: 60, max: 260, default: 122, step: 1, unit: "mm", group: "size" },
  },
  build(p) {
    const r = p.D! / 2;
    const H = p.H!;
    const bodyStart = 10;
    const bodyEnd = H - 16;
    const bottom: ProfilePoint[] = [
      { r: 0, y: 4 },
      { r: r * 0.55, y: 3 },
      { r: r * 0.8, y: 0 },
      { r: r * 0.92, y: 1.5 },
      { r: r * 0.99, y: 6 },
      { r, y: bodyStart },
    ];
    const body: ProfilePoint[] = [
      { r, y: bodyStart },
      { r, y: bodyEnd },
    ];
    const top: ProfilePoint[] = [
      { r, y: bodyEnd },
      ...bez(6, (t) => ({ r: r - r * 0.12 * smoothstep(t), y: bodyEnd + 12 * t })),
      { r: r * 0.9, y: H - 1 },
      { r: r * 0.86, y: H },
      { r: r * 0.83, y: H - 2 },
      { r: 0, y: H - 2 },
    ];
    const width = 2 * Math.PI * r;
    const height = bodyEnd - bodyStart;
    return {
      kind: "surface",
      artboard: { width, height, bleed: 2, safe: 3 },
      panels: wrapPanels(width, height),
      parts: [
        part("body", "Body", "print", lathe(body)),
        part("bottom", "Bottom", "metal", lathe(bottom)),
        part("top", "Top", "metal", lathe(top)),
      ],
    };
  },
};

export const bottle: StructureDef = {
  id: "bottle",
  name: "Bottle",
  category: "bottle",
  description: "Round bottle with shoulder, neck and screw cap; label wraps the body.",
  params: {
    D: { label: "Diameter", min: 30, max: 140, default: 70, step: 1, unit: "mm", group: "size" },
    H: { label: "Height", min: 80, max: 400, default: 220, step: 1, unit: "mm", group: "size" },
    N: {
      label: "Neck diameter",
      min: 15,
      max: 60,
      default: 28,
      step: 1,
      unit: "mm",
      group: "advanced",
    },
  },
  build(p) {
    const r = p.D! / 2;
    const H = p.H!;
    const rn = Math.min(p.N! / 2, r * 0.8);
    const labelStart = H * 0.1;
    const labelEnd = H * 0.55;
    const shoulder = H * 0.62;
    const neckStart = H * 0.82;
    const capStart = H * 0.88;
    const lower: ProfilePoint[] = [
      { r: 0, y: 1.5 },
      { r: r * 0.85, y: 0 },
      ...bez(4, (t) => ({ r: r * (0.85 + 0.15 * Math.sin((t * Math.PI) / 2)), y: 6 * t })),
      { r, y: labelStart },
    ];
    const label: ProfilePoint[] = [
      { r, y: labelStart },
      { r, y: labelEnd },
    ];
    const upper: ProfilePoint[] = [
      { r, y: labelEnd },
      { r, y: shoulder },
      ...bez(10, (t) => ({
        r: rn + (r - rn) * (1 - smoothstep(t)),
        y: shoulder + (neckStart - shoulder) * t,
      })),
      { r: rn, y: capStart + 2 },
    ];
    const capR = rn * 1.18;
    const cap: ProfilePoint[] = [
      { r: 0, y: capStart },
      { r: capR, y: capStart },
      { r: capR, y: H - 1.5 },
      { r: capR - 1.5, y: H },
      { r: 0, y: H },
    ];
    const width = 2 * Math.PI * r;
    const height = labelEnd - labelStart;
    return {
      kind: "surface",
      artboard: { width, height, bleed: 2, safe: 3 },
      panels: wrapPanels(width, height),
      parts: [
        part("label", "Label", "print", lathe(label)),
        part("lower", "Bottle base", "plastic", lathe(lower)),
        part("upper", "Shoulder & neck", "plastic", lathe(upper)),
        part("cap", "Cap", "cap", lathe(cap)),
      ],
    };
  },
};

export const jar: StructureDef = {
  id: "jar",
  name: "Jar",
  category: "jar",
  description: "Wide-mouth jar with screw lid and wrap-around label.",
  params: {
    D: { label: "Diameter", min: 40, max: 200, default: 90, step: 1, unit: "mm", group: "size" },
    H: { label: "Height", min: 40, max: 250, default: 100, step: 1, unit: "mm", group: "size" },
  },
  build(p) {
    const r = p.D! / 2;
    const H = p.H!;
    const bodyTop = H * 0.8;
    const labelStart = H * 0.12;
    const labelEnd = H * 0.72;
    const lower: ProfilePoint[] = [
      { r: 0, y: 1 },
      { r: r * 0.85, y: 0 },
      ...bez(5, (t) => ({ r: r * (0.85 + 0.15 * Math.sin((t * Math.PI) / 2)), y: labelStart * t })),
    ];
    const label: ProfilePoint[] = [
      { r, y: labelStart },
      { r, y: labelEnd },
    ];
    const upper: ProfilePoint[] = [
      { r, y: labelEnd },
      { r, y: bodyTop - 3 },
      { r: r * 0.96, y: bodyTop },
    ];
    const lidR = r * 1.01;
    const lid: ProfilePoint[] = [
      { r: 0, y: bodyTop - 1 },
      { r: lidR, y: bodyTop - 1 },
      { r: lidR, y: H - 2 },
      { r: lidR - 2, y: H },
      { r: 0, y: H },
    ];
    const width = 2 * Math.PI * r;
    const height = labelEnd - labelStart;
    return {
      kind: "surface",
      artboard: { width, height, bleed: 2, safe: 3 },
      panels: wrapPanels(width, height),
      parts: [
        part("label", "Label", "print", lathe(label)),
        part("lower", "Jar base", "glass", lathe(lower)),
        part("upper", "Jar shoulder", "glass", lathe(upper)),
        part("lid", "Lid", "cap", lathe(lid)),
      ],
    };
  },
};

export const tube: StructureDef = {
  id: "tube",
  name: "Squeeze Tube",
  category: "tube",
  description: "Cosmetic squeeze tube that flattens into a crimp seal; cap at the bottom.",
  params: {
    D: { label: "Diameter", min: 16, max: 60, default: 35, step: 1, unit: "mm", group: "size" },
    L: { label: "Length", min: 50, max: 250, default: 140, step: 1, unit: "mm", group: "size" },
  },
  build(p) {
    const r = p.D! / 2;
    const capH = Math.max(12, r * 1.1);
    const shoulderH = Math.max(4, r * 0.3);
    const bodyStart = capH + shoulderH;
    const bodyLen = p.L! - capH - shoulderH;
    const rows = 60;
    const body = grid(rows + 1, SEGMENTS + 1, (i, j) => {
      const s = i / rows;
      const u = j / SEGMENTS;
      const theta = 2 * Math.PI * (u - 0.5);
      const e = smoothstep(Math.min(1, s * 1.08));
      const xs = 1 + (Math.PI / 2 - 1) * e;
      const zs = Math.max(1 - e, 0.015);
      return {
        p: [r * xs * Math.sin(theta), bodyStart + bodyLen * s, r * zs * Math.cos(theta)],
        uv: [u, s],
      };
    });
    const capR = r * 0.55;
    const shoulder: ProfilePoint[] = [
      { r: capR, y: capH },
      { r, y: bodyStart },
    ];
    const cap: ProfilePoint[] = [
      { r: 0, y: 0 },
      { r: capR * 1.05, y: 0 },
      { r: capR * 1.05, y: capH - 1 },
      { r: capR, y: capH },
    ];
    const width = 2 * Math.PI * r;
    return {
      kind: "surface",
      artboard: { width, height: bodyLen, bleed: 2, safe: 4 },
      panels: wrapPanels(width, bodyLen),
      parts: [
        part("body", "Tube body", "print", body),
        part("shoulder", "Shoulder", "plastic", lathe(shoulder)),
        part("cap", "Cap", "cap", lathe(cap)),
      ],
    };
  },
};

export const standUpPouch: StructureDef = {
  id: "stand-up-pouch",
  name: "Stand-up Pouch",
  category: "pouch",
  description: "Flexible stand-up pouch with bottom gusset; front and back printed separately.",
  params: {
    W: { label: "Width", min: 60, max: 400, default: 140, step: 1, unit: "mm", group: "size" },
    H: { label: "Height", min: 80, max: 500, default: 210, step: 1, unit: "mm", group: "size" },
    G: { label: "Gusset", min: 20, max: 160, default: 70, step: 1, unit: "mm", group: "size" },
  },
  build(p) {
    const W = p.W!,
      H = p.H!,
      G = Math.min(p.G!, W * 0.8);
    const seal = Math.min(25, H * 0.12);
    const nx = 48,
      ny = 64;
    const bulge = (x: number, y: number) => {
      const across = Math.sqrt(Math.max(0, Math.cos((Math.PI * x) / W)));
      const yy = y / (H - seal);
      const along =
        y >= H - seal
          ? 0
          : (1 - smoothstep(yy) * 0.75) * (1 - smoothstep((y - (H - seal - 20)) / 20));
      return (G / 2) * across * Math.max(0, along);
    };
    const face = (side: 1 | -1) =>
      grid(ny + 1, nx + 1, (i, j) => {
        const y = (H * i) / ny;
        const xs = -W / 2 + (W * j) / nx;
        const x = side === 1 ? xs : -xs;
        const z = side * bulge(x, y);
        const u = side === 1 ? (x + W / 2) / (2 * W) : 0.5 + (W / 2 - x) / (2 * W);
        return { p: [x, y, z], uv: [u, y / H] };
      });
    // Bottom gusset as an elliptical film disk.
    const segs = SEGMENTS;
    const positions: number[] = [0, 0, 0];
    const uvs: number[] = [0.5, 0.5];
    const indices: number[] = [];
    for (let k = 0; k <= segs; k++) {
      const a = (2 * Math.PI * k) / segs;
      const x = (W / 2) * Math.cos(a);
      const zMax = bulge(x, 0);
      positions.push(x, 0, zMax * Math.sin(a));
      uvs.push(0.5, 0.5);
      if (k > 0) indices.push(0, k + 1, k);
    }
    const width = 2 * W;
    return {
      kind: "surface",
      artboard: { width, height: H, bleed: 3, safe: 5 },
      panels: [
        { id: "front", name: "Front", role: "label", polygon: rect(0, 0, W, H), printable: true },
        { id: "back", name: "Back", role: "label", polygon: rect(W, 0, W, H), printable: true },
      ],
      parts: [
        part("front", "Front film", "print", face(1)),
        part("back", "Back film", "print", face(-1)),
        part("gusset", "Bottom gusset", "film", toMesh(positions, uvs, indices)),
      ],
    };
  },
};

export { arcLength };
