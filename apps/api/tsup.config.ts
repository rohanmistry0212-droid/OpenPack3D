import { defineConfig } from "tsup";

export default defineConfig({
  entry: ["src/main.ts"],
  format: ["esm"],
  platform: "node",
  target: "node22",
  sourcemap: true,
  clean: true,
  // Bundle our workspace packages (TypeScript sources); keep npm deps external.
  noExternal: [/^@openpack3d\//],
});
