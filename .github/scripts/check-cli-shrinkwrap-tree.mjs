#!/usr/bin/env node
// Runs in the Release job after `scoped-version.mjs version`, before the version commit is pushed. When the release
// publishes @tinycloud/cli, the CLI's prepack (packages/cli/scripts/release-shrinkwrap.mjs) must be able to
// shrinkwrap its runtime tree: bun.lock's workspace records must carry the specs the manifests carry, and every
// @tinycloud package of the tree that is already on npm must require exactly the workspace versions of the
// other @tinycloud packages, because the shrinkwrap pins one version of each. Prepack finds a violation only after
// the push, when nothing can be undone (TC-4437: the CLI 1.11.0 release was pushed and never published).
//
// usage: node .github/scripts/check-cli-shrinkwrap-tree.mjs [repo-root]
//
// Exits 1 listing every violation; exits 0 when the CLI version is already on npm (this is not a CLI release) or
// when the tree is consistent.

import { spawnSync } from "node:child_process";
import { existsSync, readFileSync } from "node:fs";
import { join, resolve } from "node:path";
import { fileURLToPath, pathToFileURL } from "node:url";
import { bunRuntimeTree, parseBunLock } from "../../packages/cli/scripts/release-shrinkwrap.mjs";

const CLI = "@tinycloud/cli";
const PREFIX = "@tinycloud/";
const RUNTIME_KINDS = ["dependencies", "optionalDependencies", "peerDependencies"];

const internal = (deps = {}) => Object.entries(deps).filter(([name]) => name.startsWith(PREFIX));

/**
 * Problems that would make the CLI's prepack refuse this commit.
 * `manifests`: workspace name -> package.json. `publishedManifest(name, version)`: the manifest npm serves for it,
 * or null when npm does not have that version (it is about to be published from this commit).
 */
export function shrinkwrapTreeProblems({ lock, manifests, publishedManifest }) {
  const cli = manifests.get(CLI);
  if (!cli) return [`no workspace package ${CLI}`];
  if (publishedManifest(CLI, cli.version)) return [];

  let tree;
  try {
    tree = bunRuntimeTree(lock, CLI);
  } catch (error) {
    return [`bun.lock: ${error.message}`];
  }

  const problems = [];
  const lockByName = new Map(Object.values(lock.workspaces ?? {}).filter((ws) => ws.name).map((ws) => [ws.name, ws]));
  for (const [name, lockVersion] of tree.workspaces) {
    const manifest = manifests.get(name);
    if (!manifest) {
      problems.push(`bun.lock links ${name}, which has no workspace package.json`);
      continue;
    }
    if (manifest.version !== lockVersion) problems.push(`bun.lock has ${name}@${lockVersion}, but its package.json is ${manifest.version}`);
    for (const kind of RUNTIME_KINDS) {
      const wanted = Object.fromEntries(internal(manifest[kind]));
      const locked = Object.fromEntries(internal(lockByName.get(name)?.[kind]));
      for (const dep of new Set([...Object.keys(wanted), ...Object.keys(locked)])) {
        if (wanted[dep] !== locked[dep]) {
          problems.push(`bun.lock lists ${name}'s ${kind} ${dep} as ${locked[dep] ?? "(absent)"}, but its package.json says ${wanted[dep] ?? "(absent)"}`);
        }
      }
    }
  }

  for (const [name] of tree.workspaces) {
    const manifest = manifests.get(name);
    if (!manifest || name === CLI) continue;
    const published = publishedManifest(name, manifest.version);
    if (!published) continue; // released from this commit, with the manifest on disk
    for (const kind of RUNTIME_KINDS) {
      for (const [dep, spec] of internal(published[kind])) {
        const workspace = manifests.get(dep);
        if (workspace && spec !== workspace.version) {
          problems.push(`${name}@${manifest.version} on npm requires ${dep}@${spec}, but this commit has ${dep}@${workspace.version}: the shrinkwrap can hold only one, so ${name} must be released with the ${dep} pin updated`);
        }
      }
    }
  }
  return problems;
}

// Every workspace package bun.lock records, read from its package.json (a package can sit anywhere in the tree).
function workspaceManifests(root, lock) {
  const manifests = new Map();
  for (const path of Object.keys(lock.workspaces ?? {})) {
    const file = join(root, path, "package.json");
    if (path === "" || !existsSync(file)) continue;
    const manifest = JSON.parse(readFileSync(file, "utf8"));
    if (manifest.name) manifests.set(manifest.name, manifest);
  }
  return manifests;
}

/**
 * npm's manifest for name@version, or null when npm does not have it. A failed lookup of any other kind throws:
 * this check must not pass because the registry did not answer.
 */
export function npmPublishedManifest(name, version, spawn = spawnSync) {
  const result = spawn("npm", ["view", `${name}@${version}`, "version", "dependencies", "optionalDependencies", "peerDependencies", "--json"], { encoding: "utf8" });
  const stdout = (result.stdout ?? "").trim();
  if (result.status !== 0) {
    const output = `${stdout}${result.stderr ?? ""}`;
    if (/E404/.test(output)) return null;
    throw new Error(`npm view ${name}@${version} failed (exit ${result.status}): ${output.trim()}`);
  }
  return stdout === "" ? null : JSON.parse(stdout);
}

function main(root) {
  const lock = parseBunLock(readFileSync(join(root, "bun.lock"), "utf8"));
  const manifests = workspaceManifests(root, lock);
  const cli = manifests.get(CLI);
  const cache = new Map();
  const published = (name, version) => {
    const id = `${name}@${version}`;
    if (!cache.has(id)) cache.set(id, npmPublishedManifest(name, version));
    return cache.get(id);
  };
  if (cli && published(CLI, cli.version)) {
    console.log(`${CLI}@${cli.version} is already on npm: not a CLI release, nothing to check.`);
    return 0;
  }
  const problems = shrinkwrapTreeProblems({ lock, manifests, publishedManifest: published });
  if (problems.length === 0) {
    console.log(`${CLI}@${cli?.version}: the shrinkwrap tree is consistent with bun.lock and with npm.`);
    return 0;
  }
  console.error(`${CLI}@${cli?.version} cannot be shrinkwrapped by its prepack; nothing was pushed or published:`);
  for (const problem of problems) console.error(`::error::${problem}`);
  return 1;
}

if (process.argv[1] && import.meta.url === pathToFileURL(process.argv[1]).href) {
  process.exit(main(resolve(process.argv[2] ?? fileURLToPath(new URL("../..", import.meta.url)))));
}
