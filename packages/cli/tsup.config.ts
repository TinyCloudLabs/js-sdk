import { defineConfig } from "tsup";

const sharedExternal = ["siwe"];
const sharedNoExternal = ["@tinycloud/share-sdk", "@tinycloud/share-envelope", "@tinycloud/replica", "@tinycloud/courier"];

export default defineConfig([
  {
    // Code-split the main entry and lazy command modules into demand-loaded chunks so
    // root `--help`, `--version`, and local commands start without evaluating SDK/WASM.
    entry: ["src/index.ts", "src/legacy-entry.ts"],
    format: ["esm"],
    target: "node20",
    dts: true,
    clean: true,
    sourcemap: true,
    splitting: true,
    external: sharedExternal,
    noExternal: sharedNoExternal,
  },
  {
    // The launcher, courier runner, background update-check, and prepack attestation
    // stay single-file entries so they never pull shared runtime chunks.
    entry: ["src/courier-entry.ts", "src/update-check-entry.ts", "src/launcher.ts", "src/release-attestation.ts"],
    format: ["esm"],
    target: "node20",
    dts: true,
    clean: false,
    sourcemap: true,
    splitting: false,
    external: sharedExternal,
    noExternal: sharedNoExternal,
  },
]);
