export type Units = "mm" | "cm" | "in";

const factor: Record<Units, number> = { mm: 1, cm: 10, in: 25.4 };

export const toUnits = (mm: number, u: Units) => mm / factor[u];
export const fromUnits = (v: number, u: Units) => v * factor[u];
export const formatLength = (mm: number, u: Units, digits?: number) => {
  const d = digits ?? (u === "mm" ? 1 : u === "cm" ? 2 : 3);
  return `${Number(toUnits(mm, u).toFixed(d))} ${u}`;
};
