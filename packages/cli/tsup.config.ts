import { defineConfig } from "tsup";

const shared = {
  format: ["esm"] as const,
  target: "node20" as const,
  dts: true,
  clean: false,
  sourcemap: true,
  external: ["siwe"],
  // The replica engine and store ship inside the CLI; SQLite itself is the
  // runtime's built-in module, loaded on demand by `tc replica`.
  // Courier ships inside the CLI as `tc courier`, in its own lazy entry.
  noExternal: ["@tinycloud/share-sdk", "@tinycloud/share-envelope", "@tinycloud/replica", "@tinycloud/courier"],
};

export default defineConfig([
  {
    ...shared,
    // Standalone entries that must remain self-contained (launcher, background updater, provenance, courier).
    entry: ["src/launcher.ts", "src/update-check-entry.ts", "src/release-attestation.ts", "src/courier-entry.ts"],
    splitting: false,
  },
  {
    ...shared,
    // Main CLI entries share split command chunks so normal invocations only load the dispatched command.
    entry: ["src/index.ts", "src/legacy-entry.ts", "src/share-entry.ts"],
    splitting: true,
  },
]);
