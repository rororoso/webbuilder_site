import { build } from "esbuild";
await build({
  entryPoints: ["./electron/main.ts"],
  bundle: true,
  platform: "node",
  format: "cjs",
  external: ["electron", "sharp"],
  outfile: "build-electron/main.cjs",
  target: "node22",
});
await build({
  entryPoints: ["./electron/preload.ts"],
  bundle: true,
  platform: "node",
  format: "cjs",
  external: ["electron"],
  outfile: "build-electron/preload.cjs",
  target: "node22",
});
