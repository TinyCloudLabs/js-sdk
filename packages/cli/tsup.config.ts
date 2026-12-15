import { rmSync } from "node:fs";
import { defineConfig, type Options } from "tsup";

const shared = {
  format: ["esm"],
  target: "node20",
  sourcemap: true,
  clean: false,
  // The replica engine and store ship inside the CLI; SQLite itself is the
  // runtime's built-in module, loaded on demand by `tc replica`.
  // Courier ships inside the CLI as `tc courier`, in its own lazy entry; `tc courier channels` (the channels agent
  // and its MLS stack) in another, so neither is a runtime dependency of the published CLI.
  noExternal: ["@tinycloud/share-sdk", "@tinycloud/share-envelope", "@tinycloud/replica", "@tinycloud/courier", "@tinycloud/courier-channels", "ts-mls", "@hpke/core", "@noble/curves", "@noble/hashes", "@scure/base"],
} satisfies Options;

// tsup runs array configs concurrently via Promise.all, so clean dist once upfront before building.
export default defineConfig((cliOptions) => {
  if (!cliOptions.watch) {
    rmSync(cliOptions.outDir ?? "dist", { recursive: true, force: true });
  }
  return [
    {
      ...shared,
      // Self-contained entries: no chunk imports.
      // The launcher entry chooses which installed version `bin/tinycloud` runs; it imports only Node built-ins.
      // release-attestation is the CLI's prepack check of same-run @tinycloud provenance (scripts/release-shrinkwrap.mjs).
      entry: ["src/index.ts", "src/courier-entry.ts", "src/courier-channels-entry.ts", "src/update-check-entry.ts", "src/launcher.ts", "src/release-attestation.ts"],
      dts: true,
      splitting: false,
    },
    {
      ...shared,
      // The command graph: legacy-entry loads each command's own chunk on demand (command-summaries.ts), so a run
      // evaluates only the invoked command. Its shared chunks all live in dist/chunks/; nothing else writes there.
      entry: ["src/legacy-entry.ts"],
      dts: false,
      splitting: true,
      esbuildOptions(options) {
        options.chunkNames = "chunks/[name]-[hash]";
      },
    },
  ];
});
