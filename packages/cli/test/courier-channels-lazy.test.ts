import { afterAll, beforeAll, describe, expect, test } from "bun:test";
import { spawnSync } from "node:child_process";
import { existsSync, mkdtempSync, readdirSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join, resolve } from "node:path";
import { pathToFileURL } from "node:url";
import { courierChannelsEntrySpecifier } from "../src/lib/courier-channels-loader.js";

// Runs the built CLI (`bun run --cwd packages/cli build` first) under Node, as users do. `tc courier channels` (the
// channels agent and its MLS stack) must stay in its own entry: neither `tc` startup nor any other `tc courier`
// command may load it, and the published CLI must never import the workspace-only channels package at run time.
const PACKAGE_DIR = resolve(import.meta.dir, "..");
const DIST = join(PACKAGE_DIR, "dist");
const CLI = join(DIST, "index.js");
const CHANNELS_ENTRY = join(DIST, "courier-channels-entry.js");
// Text only the channels agent carries (its --help); finding it elsewhere means the agent was bundled eagerly.
const CHANNELS_MARKER = "Join TinyCloud Courier channels as an agent device";
const BARE_CHANNELS_IMPORT = /(?:from\s*|import\s*\(\s*)["'](?:@tinycloud\/courier-channels(?:\/[^"']*)?|ts-mls(?:\/[^"']*)?|@hpke\/core)["']/;

let work: string;

function jsFiles(dir: string): string[] {
  return readdirSync(dir, { withFileTypes: true }).flatMap((entry) =>
    entry.isDirectory() ? jsFiles(join(dir, entry.name)) : entry.name.endsWith(".js") ? [join(dir, entry.name)] : [],
  );
}

/** Run the built CLI with a module hook that records every module URL Node resolves. */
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
      TC_COURIER_CHANNELS_HOME: join(home, ".courier-channels"),
      TC_TEST_MODULE_LOG: log,
    },
  });
  return { code: result.status, stdout: result.stdout, stderr: result.stderr, modules: readFileSync(log, "utf8") };
}

describe("tc courier channels stays lazy", () => {
  beforeAll(() => {
    if (!existsSync(CLI)) throw new Error(`Build the CLI first: ${CLI} is missing.`);
    work = mkdtempSync(join(tmpdir(), "tc-channels-lazy-"));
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

  test("the channels agent is bundled only in its own entry", () => {
    expect(existsSync(CHANNELS_ENTRY)).toBe(true);
    expect(readFileSync(CHANNELS_ENTRY, "utf8")).toContain(CHANNELS_MARKER);
    for (const file of jsFiles(DIST)) {
      const source = readFileSync(file, "utf8");
      if (file !== CHANNELS_ENTRY) expect({ file, eager: source.includes(CHANNELS_MARKER) }).toEqual({ file, eager: false });
      // Bundled, never imported: @tinycloud/courier-channels is a workspace devDependency, not a published one.
      expect({ file, leaked: BARE_CHANNELS_IMPORT.test(source) }).toEqual({ file, leaked: false });
    }
  });

  test("the channels package is not a runtime dependency of the published CLI", () => {
    const pkg = JSON.parse(readFileSync(join(PACKAGE_DIR, "package.json"), "utf8")) as Record<string, Record<string, string> | undefined>;
    for (const field of ["dependencies", "peerDependencies", "optionalDependencies"]) {
      expect(pkg[field]?.["@tinycloud/courier-channels"]).toBeUndefined();
      expect(pkg[field]?.["ts-mls"]).toBeUndefined();
    }
    expect(pkg.devDependencies?.["@tinycloud/courier-channels"]).toBe("workspace:*");
  });

  for (const [args, code] of [
    [["--version"], 0],
    [["--help"], 0],
    [["courier", "--help"], 0],
    [["courier", "manifest"], 0],
    [["courier", "no-such-command"], 2],
  ] as const) {
    test(`tc ${args.join(" ")} never loads the channels entry`, () => {
      const result = tc([...args]);
      expect(result.code).toBe(code);
      expect(result.modules).toContain("/dist/index.js");
      expect(result.modules).not.toContain("courier-channels-entry");
    });
  }

  test("tc courier channels --help loads the channels entry on demand", () => {
    const result = tc(["courier", "channels", "--help"]);
    expect(result.code).toBe(0);
    expect(result.stdout).toMatch(/^Usage: \S+ courier channels <command>/);
    expect(result.stdout).toContain(CHANNELS_MARKER);
    expect(result.modules).toContain("/dist/courier-entry.js");
    expect(result.modules).toContain("/dist/courier-channels-entry.js");
  });

  test("the channels entry resolves next to its caller in dist/ and src/", () => {
    expect(courierChannelsEntrySpecifier("file:///repo/packages/cli/dist/courier-entry.js")).toBe(
      "file:///repo/packages/cli/dist/courier-channels-entry.js",
    );
    expect(courierChannelsEntrySpecifier("file:///repo/packages/cli/src/courier-entry.ts")).toBe(
      "file:///repo/packages/cli/src/courier-channels-entry.ts",
    );
    expect(courierChannelsEntrySpecifier("file:///C:/Users/sam/node_modules/@tinycloud/cli/dist/courier-entry.js")).toBe(
      "file:///C:/Users/sam/node_modules/@tinycloud/cli/dist/courier-channels-entry.js",
    );
  });
});
