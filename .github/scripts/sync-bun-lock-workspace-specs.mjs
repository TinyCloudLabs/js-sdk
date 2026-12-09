#!/usr/bin/env node
// Makes bun.lock's workspace records carry the dependency specs the workspace manifests carry. `changeset version`
// rewrites the internal pins in package.json, and bun 1.3.14 (the Release job's bun) does not rewrite them in bun.lock
// on install, frozen or not: only the `version` lines follow. The CLI's prepack (release-shrinkwrap.mjs) reads the
// specs from bun.lock, so a stale one fails the CLI release after its version commit is pushed (TC-4437).
//
// Only the spec of a dependency that is itself a workspace package is rewritten, and only on its own line: no
// resolved package, version or integrity moves, and a manifest that lacks a dependency leaves the lock's line alone.
//
// usage: node .github/scripts/sync-bun-lock-workspace-specs.mjs [repo-root]

import { readFileSync, writeFileSync } from "node:fs";
import { join, resolve } from "node:path";
import { fileURLToPath, pathToFileURL } from "node:url";
import { parseBunLock } from "../../packages/cli/scripts/release-shrinkwrap.mjs";

const KINDS = ["dependencies", "devDependencies", "peerDependencies", "optionalDependencies"];

/**
 * `lockText` with every workspace dependency spec set to its manifest's. `manifestAt(path)` is the parsed
 * package.json of the workspace at `path` (or undefined); `workspaceNames` are the names of the workspace packages.
 * Returns the new text and one `{ workspace, kind, name, from, to }` per changed line.
 */
export function syncWorkspaceSpecs(lockText, manifestAt, workspaceNames) {
  const lines = lockText.split("\n");
  const start = lines.findIndex((line) => line.startsWith('  "workspaces": {'));
  if (start < 0) throw new Error("bun.lock has no workspaces section");
  let end = start + 1;
  while (end < lines.length && lines[end] !== "  },") end++;
  const changes = [];
  let workspace = null;
  let kind = null;
  let manifest;
  for (let i = start + 1; i < end; i++) {
    const record = /^ {4}"([^"]*)": \{$/.exec(lines[i]);
    if (record) {
      workspace = record[1];
      manifest = manifestAt(workspace);
      kind = null;
      continue;
    }
    const section = /^ {6}"([A-Za-z]+)": \{$/.exec(lines[i]);
    if (section) {
      kind = KINDS.includes(section[1]) ? section[1] : null;
      continue;
    }
    if (/^ {6}\},?$/.test(lines[i])) {
      kind = null;
      continue;
    }
    const entry = /^ {8}"([^"]+)": "([^"]*)"(,?)$/.exec(lines[i]);
    if (!entry || !kind || !manifest) continue;
    const [, name, spec, comma] = entry;
    const wanted = manifest[kind]?.[name];
    if (wanted === undefined || wanted === spec || !workspaceNames.has(name)) continue;
    lines[i] = `        ${JSON.stringify(name)}: ${JSON.stringify(wanted)}${comma}`;
    changes.push({ workspace, kind, name, from: spec, to: wanted });
  }
  return { text: lines.join("\n"), changes };
}

function main(root) {
  const lockPath = join(root, "bun.lock");
  const text = readFileSync(lockPath, "utf8");
  const lock = parseBunLock(text);
  const names = new Set(Object.values(lock.workspaces ?? {}).map((ws) => ws.name).filter(Boolean));
  const manifestAt = (path) => {
    try {
      return JSON.parse(readFileSync(join(root, path, "package.json"), "utf8"));
    } catch {
      return undefined;
    }
  };
  const { text: synced, changes } = syncWorkspaceSpecs(text, manifestAt, names);
  if (changes.length === 0) {
    console.log("bun.lock's workspace dependency specs already match the manifests.");
    return;
  }
  writeFileSync(lockPath, synced);
  console.log(`Synced ${changes.length} workspace dependency spec(s) in bun.lock:`);
  for (const { workspace, kind, name, from, to } of changes) console.log(`  ${workspace} ${kind} ${name}: ${from} -> ${to}`);
}

if (process.argv[1] && import.meta.url === pathToFileURL(process.argv[1]).href) {
  main(resolve(process.argv[2] ?? fileURLToPath(new URL("../..", import.meta.url))));
}
