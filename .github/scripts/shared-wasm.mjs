#!/usr/bin/env node
// Keeps the WebAssembly module that @tinycloud/web-sdk and @tinycloud/replica inline byte-identical on npm (TC-4776).
//
// Two builds of the same Rust source need not give the same bytes: proc macros in the dependency tree (nutype_macros,
// static-regular-grammar) iterate a std HashSet/HashMap while they generate code, so functions change places from
// build to build. Every release therefore inlines one artifact, the published @tinycloud/web-sdk-wasm:
//   - its workspace version is on npm: the release build takes that dist (checked against npm's sha512) instead of a
//     rebuild, and is refused when the WASM sources changed since the commit that set the version;
//   - it is a new version: the release builds it once, and web-sdk and replica inline that build.
//
// usage: shared-wasm.mjs <command>      (from the repository root)
//   sources          fail when the WASM sources changed since web-sdk-wasm's version and no pending changeset bumps it
//   prepare <dir>    before the build: print the path to the published dist for WEB_SDK_WASM_PUBLISHED_DIST
//                    when a package shipping the WASM is being released and its WASM version is already on npm
//   check            after the build, before anything is pushed or published: the WASM of web-sdk, replica and
//                    web-sdk-wasm as npm will have them after this release (this build for a new version, npm's tarball
//                    otherwise) must be one and the same

import { execFileSync, spawnSync } from "node:child_process";
import { createHash } from "node:crypto";
import { mkdirSync, mkdtempSync, readFileSync, readdirSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { join, resolve } from "node:path";
import { pathToFileURL } from "node:url";

import { gitRepo, versionCommit } from "./check-npm-release-provenance.mjs";
import { parseChangeset } from "./scoped-version.mjs";

export const WASM_PACKAGE = "@tinycloud/web-sdk-wasm";
const PACKAGES = [
  { name: "@tinycloud/web-sdk", dir: "packages/web-sdk" },
  { name: "@tinycloud/replica", dir: "packages/replica" },
  { name: WASM_PACKAGE, dir: "packages/sdk-rs/packages/web" },
];
const WASM_DIR = PACKAGES[2].dir;
// Files that decide the published web-sdk-wasm dist, in addition to the build commands below.
export const WASM_SOURCES = [
  "Cargo.toml",
  "Cargo.lock",
  "packages/sdk-rs/Cargo.toml",
  "packages/sdk-rs/.cargo",
  "packages/sdk-rs/src",
  `${WASM_DIR}/src`,
  `${WASM_DIR}/rollup.config.js`,
  `${WASM_DIR}/tsconfig.json`,
  `${WASM_DIR}/fixup-types.sh`,
];
const FETCH_TIMEOUT_MS = 60_000;

const quoted = (names) => names.map((name) => `"${name}": patch`).join(", ");
const versionAt = (root, dir) => JSON.parse(readFileSync(join(root, dir, "package.json"), "utf8")).version;

// The WASM sources that differ between the working tree and the commit that set web-sdk-wasm's version.
export function changedSources(root) {
  const version = versionAt(root, WASM_DIR);
  const repo = gitRepo(root);
  const commit = versionCommit(repo, "HEAD", { dir: WASM_DIR, version });
  if (!commit) throw new Error(`no commit in the history sets ${WASM_PACKAGE} to ${version}: cannot tell whether its sources changed (full history needed)`);
  const files = execFileSync("git", ["diff", "--name-only", commit, "--", ...WASM_SOURCES], { cwd: root, encoding: "utf8" }).split("\n").filter(Boolean);
  for (const [manifest, script] of [["packages/sdk-rs/package.json", "build:wasm:web"], [`${WASM_DIR}/package.json`, "build"]]) {
    const command = (source) => JSON.parse(source ?? "{}").scripts?.[script];
    const before = command(repo.show(commit, manifest));
    let after = command(readFileSync(join(root, manifest), "utf8"));
    // The added release hook copies npm's dist; it does not change the build of a new WASM version.
    if (script === "build" && !repo.show(commit, `${WASM_DIR}/use-published-dist.sh`)) {
      after = after?.replace(/ && \.\/use-published-dist\.sh$/, "");
    }
    if (before !== after) files.push(`${manifest} (${script})`);
  }
  return { version, commit, files };
}

const staleMessage = ({ version, commit, files }) =>
  `the WASM sources changed since ${WASM_PACKAGE}@${version} (${commit.slice(0, 12)}): ${files.join(", ")}. A release would inline that version's published WASM without the change. Fix: add a changeset with ${quoted([WASM_PACKAGE, "@tinycloud/replica"])}.`;

export function sourceProblem(root) {
  const changed = changedSources(root);
  if (changed.files.length === 0) return undefined;
  const dir = join(root, ".changeset");
  const bumped = readdirSync(dir)
    .filter((name) => name.endsWith(".md") && name.toLowerCase() !== "readme.md")
    .some((name) => parseChangeset(readFileSync(join(dir, name), "utf8"))?.bumps.some(([pkg]) => pkg === WASM_PACKAGE));
  return bumped ? undefined : staleMessage(changed);
}

// npm's { tarball, integrity } for name@version, or null when npm does not have it. Any other failure throws.
export function npmDist(name, version, spawn = spawnSync) {
  const result = spawn("npm", ["view", `${name}@${version}`, "dist", "--json"], { encoding: "utf8", timeout: FETCH_TIMEOUT_MS });
  const stdout = (result.stdout ?? "").trim();
  if (result.status !== 0) {
    const output = `${stdout}${result.stderr ?? ""}`;
    if (/E404/.test(output)) return null;
    throw new Error(`npm view ${name}@${version} failed (exit ${result.status}): ${output.trim() || result.error?.message}`);
  }
  return stdout === "" ? null : JSON.parse(stdout);
}

/** Unpack npm's name@version into the new directory `into`, or return null when npm does not have that version. */
export async function unpackPublished(name, version, into, { distOf = npmDist, fetchFn = fetch } = {}) {
  const dist = distOf(name, version);
  if (dist === null) return null;
  if (!/^sha512-[A-Za-z0-9+/]+=*$/.test(dist.integrity ?? "")) throw new Error(`npm gives no sha512 integrity for ${name}@${version}`);
  const response = await fetchFn(dist.tarball, { signal: AbortSignal.timeout(FETCH_TIMEOUT_MS) });
  if (response.status !== 200) throw new Error(`${dist.tarball} answered ${response.status}`);
  const bytes = Buffer.from(await response.arrayBuffer());
  const got = `sha512-${createHash("sha512").update(bytes).digest("base64")}`;
  if (got !== dist.integrity) throw new Error(`the tarball of ${name}@${version} does not match npm's integrity: ${got}, expected ${dist.integrity}`);
  mkdirSync(into, { recursive: true });
  if (readdirSync(into).length) throw new Error(`${into} is not empty`);
  execFileSync("tar", ["-xz", "-C", into], { input: bytes });
  return join(into, "package");
}

/** sha256 of every distinct WebAssembly module inlined as base64 in the JavaScript files under `dir`. */
export function inlinedWasm(dir) {
  const hashes = new Set();
  for (const entry of readdirSync(dir, { recursive: true, withFileTypes: true })) {
    if (!entry.isFile() || !/\.[cm]?js$/.test(entry.name)) continue;
    const source = readFileSync(join(entry.parentPath ?? entry.path, entry.name), "latin1");
    // "\0asm" and version 1, in base64.
    for (const [module] of source.matchAll(/AGFzbQEAAA[A-Za-z0-9+/]+={0,2}/g)) {
      hashes.add(createHash("sha256").update(Buffer.from(module, "base64")).digest("hex"));
    }
  }
  return [...hashes].sort();
}

/**
 * Why the packages would not inline the same WASM after this release; [] when they do. `found`: one
 * { name, version, released, hashes } per package, `released` when this release publishes that version.
 */
export function wasmProblems(found) {
  if (!found.some(({ released }) => released)) return [];
  const problems = found
    .filter(({ hashes }) => hashes.length !== 1)
    .map(({ name, version, hashes }) => `${name}@${version} inlines ${hashes.length} different WASM modules, expected exactly 1`);
  if (problems.length) return problems;
  if (new Set(found.map(({ hashes }) => hashes[0])).size === 1) return [];

  const list = found.map(({ name, version, released, hashes }) => `${name}@${version} (${released ? "this build" : "on npm"}) has ${hashes[0]}`).join("; ");
  const built = new Set(found.filter(({ released }) => released).map(({ hashes }) => hashes[0]));
  const behind = found.filter(({ released, hashes }) => !released && !built.has(hashes[0])).map(({ name }) => name);
  let fix;
  if (built.size > 1) fix = "build every package in one `bun run build:release`, after `shared-wasm.mjs prepare`";
  else if (behind.includes(WASM_PACKAGE)) fix = `the build must inline the published ${WASM_PACKAGE}: run \`shared-wasm.mjs prepare\` and set WEB_SDK_WASM_PUBLISHED_DIST for \`bun run build:release\``;
  else fix = `add a changeset with ${quoted(behind)}, so that it is released from the same build`;
  return [`the inlined WASM would differ on npm: ${list}. Fix: ${fix}.`];
}

function packageDists(root, distOf) {
  return PACKAGES.map(({ name, dir }) => {
    const version = versionAt(root, dir);
    return { name, dir, version, dist: distOf(name, version) };
  });
}

export async function check(root, { distOf = npmDist, unpack = unpackPublished, log = console.log } = {}) {
  const packages = packageDists(root, distOf);
  if (packages.every(({ dist }) => dist !== null)) return [];

  const temp = mkdtempSync(join(tmpdir(), "shared-wasm-"));
  try {
    const found = [];
    for (const [index, { name, dir, version, dist }] of packages.entries()) {
      const released = dist === null;
      const location = released ? join(root, dir) : await unpack(name, version, join(temp, String(index)), { distOf: () => dist });
      const hashes = inlinedWasm(join(location, "dist"));
      found.push({ name, version, released, hashes });
      log(`${name}@${version} (${released ? "this build" : "on npm"}): ${hashes.join(", ") || "no inlined WASM"}`);
    }
    return wasmProblems(found);
  } finally {
    rmSync(temp, { recursive: true, force: true });
  }
}

/** The directory for WEB_SDK_WASM_PUBLISHED_DIST when the release needs the published dist. */
export async function prepare(root, into, { distOf = npmDist, unpack = unpackPublished, log = console.error } = {}) {
  const packages = packageDists(root, distOf);
  const { version, dist: npm } = packages.find(({ name }) => name === WASM_PACKAGE);
  if (npm === null) {
    log(`${WASM_PACKAGE}@${version} is not on npm: this release builds it.`);
    return undefined;
  }
  const changed = changedSources(root);
  if (changed.files.length) throw new Error(staleMessage(changed));
  if (packages.every(({ dist }) => dist !== null)) return undefined;

  const published = await unpack(WASM_PACKAGE, version, into, { distOf: () => npm });
  const dist = join(published, "dist");
  log(`The build inlines the published ${WASM_PACKAGE}@${version}: ${inlinedWasm(dist).join(", ")}`);
  return dist;
}

async function main([command, into]) {
  const root = process.cwd();
  const problems = [];
  if (command === "sources") {
    const problem = sourceProblem(root);
    if (problem) problems.push(problem);
    else console.log(`The WASM sources match ${WASM_PACKAGE}'s version, or a pending changeset bumps it.`);
  } else if (command === "prepare" && into) {
    const dist = await prepare(root, resolve(into));
    if (dist) console.log(dist);
  } else if (command === "check") {
    problems.push(...(await check(root)));
    if (!problems.length) console.log("The packages inline the same WASM, or this release publishes none of them.");
  } else {
    console.error("usage: shared-wasm.mjs sources | prepare <empty-dir> | check");
    process.exitCode = 2;
  }
  if (problems.length) throw new Error(problems.join("\n"));
}

if (process.argv[1] && import.meta.url === pathToFileURL(process.argv[1]).href) {
  try {
    await main(process.argv.slice(2));
  } catch (error) {
    // On stderr: `prepare`'s stdout is captured by the workflow.
    if (process.env.GITHUB_ACTIONS === "true") console.error(`::error title=shared-wasm::${error.message.replace(/\n/g, " ")}`);
    else console.error(error.message);
    process.exitCode = 1;
  }
}
