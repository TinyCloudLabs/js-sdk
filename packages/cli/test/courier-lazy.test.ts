import { afterAll, beforeAll, describe, expect, test } from "bun:test";
import { spawnSync } from "node:child_process";
import { existsSync, mkdtempSync, readdirSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join, resolve } from "node:path";
import { pathToFileURL } from "node:url";

// Runs the built CLI (`bun run --cwd packages/cli build` first) under Node, as users do. `tc courier`
// and its MLS stack must stay inside `courier-entry.js` so `tc --version` and non-courier commands remain lazy.
const PACKAGE_DIR = resolve(import.meta.dir, "..");
const DIST = join(PACKAGE_DIR, "dist");
const CLI = join(DIST, "index.js");
const COURIER_ENTRY = join(DIST, "courier-entry.js");
const LEGACY_CHANNELS_ENTRY = join(DIST, "courier-channels-entry.js");
const BARE_COURIER_IMPORT = /(?:from\s*|import\s*\(\s*)["'](?:@tinycloud\/courier(?:\/[^"']*)?|@tinycloud\/courier-channels(?:\/[^"']*)?|ts-mls(?:\/[^"']*)?|@hpke\/core)["']/;

let work: string;

function jsFiles(dir: string): string[] {
  return readdirSync(dir, { withFileTypes: true }).flatMap((entry) =>
    entry.isDirectory() ? jsFiles(join(dir, entry.name)) : entry.name.endsWith(".js") ? [join(dir, entry.name)] : [],
  );
}

function tc(args: string[]) {
  const home = mkdtempSync(join(work, "home-"));
  const log = join(home, "modules.log");
  writeFileSync(log, "");
  const { NODE_OPTIONS: _options, TC_PROFILE: _profile, TC_HOST: _host, TC_HOME: _home, TC_PRIVATE_KEY: _key, ...ambient } = process.env;
  const result = spawnSync("node", ["--import", pathToFileURL(join(work, "preload.mjs")).href, CLI, ...args], {
    encoding: "utf8",
    timeout: 60_000,
    env: {
      ...ambient,
      CI: "1",
      TC_NO_AUTO_UPDATE: "1",
      NO_COLOR: "1",
      HOME: home,
      TC_HOME: join(home, ".tinycloud"),
      COURIER_HOME: join(home, ".courier"),
      TC_TEST_MODULE_LOG: log,
    },
  });
  return { code: result.status, stdout: result.stdout, stderr: result.stderr, modules: readFileSync(log, "utf8") };
}

describe("tc courier stays lazily loaded", () => {
  beforeAll(() => {
    if (!existsSync(CLI)) throw new Error(`Build the CLI first: ${CLI} is missing.`);
    work = mkdtempSync(join(tmpdir(), "tc-courier-lazy-"));
    writeFileSync(
      join(work, "hooks.mjs"),
      `import { appendFileSync } from "node:fs";
export async function resolve(specifier, context, next) {
  const result = await next(specifier, context);
  if (process.env.TC_TEST_MODULE_LOG) appendFileSync(process.env.TC_TEST_MODULE_LOG, result.url + "\\n");
  return result;
}
`,
    );
    writeFileSync(
      join(work, "preload.mjs"),
      `import { register } from "node:module";\nregister(${JSON.stringify(pathToFileURL(join(work, "hooks.mjs")).href)});\n`,
    );
  });

  afterAll(() => {
    if (work) rmSync(work, { recursive: true, force: true });
  });

  test("courier is bundled only in courier-entry and legacy channels entry is removed", () => {
    expect(existsSync(LEGACY_CHANNELS_ENTRY)).toBe(false);
    expect(existsSync(COURIER_ENTRY)).toBe(true);
    for (const file of jsFiles(DIST)) {
      const source = readFileSync(file, "utf8");
      expect({ file, leaked: BARE_COURIER_IMPORT.test(source) }).toEqual({ file, leaked: false });
    }
  });

  test("courier and mls dependencies are not runtime dependencies of the published CLI", () => {
    const pkg = JSON.parse(readFileSync(join(PACKAGE_DIR, "package.json"), "utf8")) as Record<string, Record<string, string> | undefined>;
    for (const field of ["dependencies", "peerDependencies", "optionalDependencies"]) {
      expect(pkg[field]?.["@tinycloud/courier-channels"]).toBeUndefined();
      expect(pkg[field]?.["@tinycloud/courier"]).toBeUndefined();
      expect(pkg[field]?.["ts-mls"]).toBeUndefined();
    }
    expect(pkg.devDependencies?.["@tinycloud/courier-channels"]).toBeUndefined();
    expect(pkg.devDependencies?.["@tinycloud/courier"]).toBeDefined();
  });

  for (const args of [["--version"], ["--help"]] as const) {
    test(`tc ${args.join(" ")} exits 0 without loading courier-entry`, () => {
      const result = tc([...args]);
      expect(result.code).toBe(0);
      expect(result.modules).not.toContain("courier-entry");
    });
  }

  test("tc courier --help loads courier-entry and prints usage", () => {
    const result = tc(["courier", "--help"]);
    expect(result.code).toBe(0);
    expect(result.modules).toContain("courier-entry");
  });
});
