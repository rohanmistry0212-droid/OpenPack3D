# Adding a packaging structure

Structures live in `packages/geometry/src/structures/`. A structure is a `StructureDef`:

```ts
export const myBox: StructureDef = {
  id: "my-box", // stable id stored in projects – never change it
  name: "My Box",
  category: "box",
  reference: "ECMA A20.20", // optional industry reference
  description: "One sentence for the catalogue.",
  params: {
    L: { label: "Length", min: 20, max: 600, default: 100, step: 1, unit: "mm", group: "size" },
    // …
  },
  build(p) {
    return {
      kind: "folding",
      rootId: "front", // the panel that stays fixed while folding
      thickness: p.t!,
      insidePrint: true,
      panels: [
        {
          id: "front",
          name: "Front",
          role: "face",
          polygon: rect(0, 0, p.L!, p.H!),
          printable: true,
        },
        {
          id: "side",
          name: "Side",
          role: "face",
          polygon: rect(p.L!, 0, p.W!, p.H!),
          parent: "front",
          hinge: { a: v2(p.L!, 0), b: v2(p.L!, p.H!), angle: 90, order: 0 },
        },
        // …
      ],
    };
  },
};
```

## Rules

- Coordinates are millimetres on the flat sheet, with **y pointing down**. Any origin is fine; the registry normalises it.
- A hinge segment must lie exactly on an edge of both the parent and the child polygon. That edge becomes a crease, and every other edge is a cut.
- `angle: 90` folds towards the inside (unprinted side). Use `order` to sequence the fold animation: walls first, then dust flaps, lids, tucks.
- Flaps that end up behind another panel get `layer: 1` (or 2…) to avoid z-fighting, and glue flaps get `printable: false`.
- Give panels clear names. Users see them in the editor and in print-check messages.

Register the structure in `packages/geometry/src/index.ts` (`structures` array). The tests in `packages/geometry/test/geometry.test.ts` automatically check every folding structure across random sizes:

- panels never overlap
- the pack folds to exactly L × H × W
- UVs stay in range
- SVG/DXF export works

Run `pnpm --filter @openpack3d/geometry test` before opening a PR.
