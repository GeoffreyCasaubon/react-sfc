import { defineConfig } from "tsup";

export default defineConfig({
  entry: ["src/index.ts", "src/webpack-css.ts"],
  format: ["esm", "cjs"],
  target: "node18",
  dts: true,
  sourcemap: true,
  clean: true,
  splitting: false,
  treeshake: true,
  outDir: "dist",
  external: ["webpack", "@g-casau/rsfc-core", "webpack-virtual-modules"],
});
