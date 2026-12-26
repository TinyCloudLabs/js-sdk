import { expect, test } from "bun:test";
import { mkdtemp, rm, writeFile } from "node:fs/promises";
import { createRequire } from "node:module";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { pathToFileURL } from "node:url";
import type * as Esbuild from "esbuild";
import type * as ProfileGate from "@tinycloud/replica/profile-gate";

// Exercise the built package's public exports with the esbuild used by tsup.
const require = createRequire(import.meta.url);
const { build } = createRequire(require.resolve("tsup"))("esbuild") as typeof Esbuild;

async function bundleGate(platform: "browser" | "node", conditions?: string[]): Promise<typeof ProfileGate> {
  const { outputFiles } = await build({
    stdin: {
      contents: `export { readGateSnapshot } from "@tinycloud/replica/profile-gate";`,
      resolveDir: join(import.meta.dir, ".."),
    },
    bundle: true,
    platform,
    conditions,
    format: "esm",
    write: false,
  });
  // Load the emitted bundle to exercise the entry the bundler selected.
  const dir = await mkdtemp(join(tmpdir(), "replica-profile-gate-"));
  try {
    const bundle = join(dir, "bundle.mjs");
    await writeFile(bundle, outputFiles[0]!.contents);
    return await import(pathToFileURL(bundle).href) as typeof ProfileGate;
  } finally {
    await rm(dir, { recursive: true, force: true });
  }
}

test("the profile-gate subpath bundles for browsers and refuses filesystem calls", async () => {
  const { readGateSnapshot } = await bundleGate("browser");
  await expect(readGateSnapshot("unused-profile-directory")).rejects.toThrow("Replica profile gate files require Node.js or Bun.");
});

test("profile-gate keeps filesystem access when both node and browser conditions are active", async () => {
  const { readGateSnapshot } = await bundleGate("node", ["browser"]);
  await expect(readGateSnapshot("unused-profile-directory")).resolves.toBeUndefined();
});
