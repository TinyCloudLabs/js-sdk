import assert from "node:assert/strict";
import test from "node:test";

import { parseBunLock } from "../../packages/cli/scripts/release-shrinkwrap.mjs";
import { syncWorkspaceSpecs } from "./sync-bun-lock-workspace-specs.mjs";

// The shape bun 1.3 writes: two-space indent, trailing commas, workspace records before the packages table.
const LOCK = `{
  "lockfileVersion": 1,
  "workspaces": {
    "": {
      "name": "root",
      "devDependencies": {
        "left-pad": "^1.0.0",
      },
    },
    "packages/cli": {
      "name": "@tinycloud/cli",
      "version": "1.11.0",
      "dependencies": {
        "@tinycloud/node-sdk": "3.18.0",
        "left-pad": "^1.0.0",
      },
      "devDependencies": {
        "@tinycloud/courier": "0.8.2",
      },
    },
    "packages/node-sdk": {
      "name": "@tinycloud/node-sdk",
      "version": "3.18.1",
      "dependencies": {
        "@tinycloud/share-envelope": "1.6.0",
      },
      "peerDependencies": {
        "@tinycloud/cli": "^1.0.0",
      },
    },
  },
  "packages": {
    "left-pad": ["left-pad@1.3.0", "", {}, "sha512-x"],
  },
}
`;
const NAMES = new Set(["@tinycloud/cli", "@tinycloud/node-sdk", "@tinycloud/courier", "@tinycloud/share-envelope"]);
const manifests = {
  "": { name: "root", devDependencies: { "left-pad": "^2.0.0" } },
  "packages/cli": {
    name: "@tinycloud/cli",
    dependencies: { "@tinycloud/node-sdk": "3.18.1", "left-pad": "^2.0.0" },
    devDependencies: { "@tinycloud/courier": "0.9.0" },
  },
  "packages/node-sdk": {
    name: "@tinycloud/node-sdk",
    dependencies: { "@tinycloud/share-envelope": "1.7.0" },
    peerDependencies: { "@tinycloud/cli": "^1.0.0" },
  },
};
const sync = (lock = LOCK, at = manifests, names = NAMES) => syncWorkspaceSpecs(lock, (path) => at[path], names);

test("workspace dependency specs follow the manifests, in every dependency kind", () => {
  const { text, changes } = sync();
  assert.deepEqual(changes.map(({ workspace, kind, name, from, to }) => [workspace, kind, name, from, to]), [
    ["packages/cli", "dependencies", "@tinycloud/node-sdk", "3.18.0", "3.18.1"],
    ["packages/cli", "devDependencies", "@tinycloud/courier", "0.8.2", "0.9.0"],
    ["packages/node-sdk", "dependencies", "@tinycloud/share-envelope", "1.6.0", "1.7.0"],
  ]);
  const lock = parseBunLock(text);
  assert.equal(lock.workspaces["packages/cli"].dependencies["@tinycloud/node-sdk"], "3.18.1");
  assert.equal(lock.workspaces["packages/cli"].devDependencies["@tinycloud/courier"], "0.9.0");
  assert.equal(lock.workspaces["packages/node-sdk"].dependencies["@tinycloud/share-envelope"], "1.7.0");
});

test("nothing else in the file moves: only the changed spec lines differ, and third-party specs stay", () => {
  const { text } = sync();
  const before = LOCK.split("\n");
  const after = text.split("\n");
  assert.equal(after.length, before.length);
  const differing = before.flatMap((line, i) => (line === after[i] ? [] : [after[i].trim()]));
  assert.deepEqual(differing, ['"@tinycloud/node-sdk": "3.18.1",', '"@tinycloud/courier": "0.9.0",', '"@tinycloud/share-envelope": "1.7.0",']);
  assert.match(text, /"left-pad": "\^1\.0\.0",/, "a third-party spec that the manifest changed is not the sync's to rewrite");
});

test("running it again changes nothing", () => {
  const once = sync().text;
  const again = sync(once);
  assert.equal(again.text, once);
  assert.deepEqual(again.changes, []);
});

test("a dependency the manifest does not list, a workspace without a manifest and a non-workspace name are left alone", () => {
  const { text, changes } = sync(LOCK, { "packages/cli": { name: "@tinycloud/cli", dependencies: {} } });
  assert.equal(text, LOCK);
  assert.deepEqual(changes, []);
  const external = sync(LOCK, manifests, new Set(["@tinycloud/cli"]));
  assert.deepEqual(external.changes.map((change) => change.name), []);
});

test("a lock without a workspaces section is refused", () => {
  assert.throws(() => sync('{ "packages": {} }\n'), /no workspaces section/);
});
