import assert from "node:assert/strict";
import test from "node:test";

import { npmPublishedManifest, shrinkwrapTreeProblems } from "./check-cli-shrinkwrap-tree.mjs";

// A workspace of four packages: cli requires node-sdk and share-envelope; node-sdk requires sdk-core and share-envelope.
const VERSIONS = { "@tinycloud/cli": "1.11.0", "@tinycloud/node-sdk": "3.18.0", "@tinycloud/sdk-core": "3.15.0", "@tinycloud/share-envelope": "1.7.0" };
const DEPS = {
  "@tinycloud/cli": { "@tinycloud/node-sdk": "3.18.0", "@tinycloud/share-envelope": "1.7.0" },
  "@tinycloud/node-sdk": { "@tinycloud/sdk-core": "3.15.0", "@tinycloud/share-envelope": "1.7.0" },
  "@tinycloud/sdk-core": { "@tinycloud/share-envelope": "1.7.0" },
  "@tinycloud/share-envelope": {},
};

const dir = (name) => `packages/${name.split("/")[1]}`;
const manifests = (versions = VERSIONS, deps = DEPS) =>
  new Map(Object.keys(versions).map((name) => [name, { name, version: versions[name], dependencies: deps[name] }]));

// bun.lock as the shrinkwrap generator reads it; `lockDeps` is what its workspace records say.
const lockOf = (versions = VERSIONS, lockDeps = DEPS) => ({
  workspaces: Object.fromEntries(Object.keys(versions).map((name) => [dir(name), { name, version: versions[name], dependencies: lockDeps[name] }])),
  packages: Object.fromEntries(Object.keys(versions).map((name) => [name, [`${name}@workspace:${dir(name)}`]])),
});

// What npm serves: the manifest of each published version, or null for a version this commit is about to publish.
const npm = (published) => (name, version) => published[`${name}@${version}`] ?? null;
const everythingButCli = (overrides = {}) => ({
  "@tinycloud/node-sdk@3.18.0": { dependencies: DEPS["@tinycloud/node-sdk"] },
  "@tinycloud/sdk-core@3.15.0": { dependencies: DEPS["@tinycloud/sdk-core"] },
  "@tinycloud/share-envelope@1.7.0": {},
  ...overrides,
});
const problems = (args) => shrinkwrapTreeProblems({ lock: lockOf(), manifests: manifests(), publishedManifest: npm(everythingButCli()), ...args });

test("a consistent tree passes", () => {
  assert.deepEqual(problems({}), []);
});

test("a CLI version npm already has is not a CLI release: nothing is checked", () => {
  const stale = lockOf(VERSIONS, { ...DEPS, "@tinycloud/cli": { "@tinycloud/node-sdk": "3.15.0", "@tinycloud/share-envelope": "1.7.0" } });
  const published = everythingButCli({ "@tinycloud/cli@1.11.0": { dependencies: {} } });
  assert.deepEqual(problems({ lock: stale, publishedManifest: npm(published) }), []);
});

test("bun.lock specs left behind by release version commits are reported before anything is pushed (TC-4437)", () => {
  const stale = lockOf(VERSIONS, { ...DEPS, "@tinycloud/cli": { "@tinycloud/node-sdk": "3.15.0", "@tinycloud/share-envelope": "1.7.0" } });
  assert.deepEqual(problems({ lock: stale }), ["bun.lock: @tinycloud/cli requires @tinycloud/node-sdk@3.15.0, but the workspace package is 3.18.0"]);
});

test("a lock spec that differs from package.json is reported even when it matches the workspace version", () => {
  // package.json asks for 3.17.0 of a package whose workspace is 3.18.0: the lock was regenerated from another manifest.
  const lockDeps = { ...DEPS, "@tinycloud/cli": { "@tinycloud/node-sdk": "3.18.0", "@tinycloud/share-envelope": "1.7.0" } };
  const changed = manifests();
  changed.get("@tinycloud/cli").dependencies = { "@tinycloud/node-sdk": "3.17.0", "@tinycloud/share-envelope": "1.7.0" };
  assert.deepEqual(problems({ lock: lockOf(VERSIONS, lockDeps), manifests: changed }), [
    "bun.lock lists @tinycloud/cli's dependencies @tinycloud/node-sdk as 3.18.0, but its package.json says 3.17.0",
  ]);
});

test("a package on npm that requires an older internal version than this commit has is reported, naming it", () => {
  // sdk-core 3.15.0 was published with share-envelope 1.6.0 while the workspace has moved to 1.7.0.
  const published = everythingButCli({ "@tinycloud/sdk-core@3.15.0": { dependencies: { "@tinycloud/share-envelope": "1.6.0" } } });
  assert.deepEqual(problems({ publishedManifest: npm(published) }), [
    "@tinycloud/sdk-core@3.15.0 on npm requires @tinycloud/share-envelope@1.6.0, but this commit has @tinycloud/share-envelope@1.7.0: the shrinkwrap can hold only one, so @tinycloud/sdk-core must be released with the @tinycloud/share-envelope pin updated",
  ]);
});

test("a package on npm that pins a package this release replaces is reported: its dependent must be released too", () => {
  // sdk-core is released as 3.15.1 here; node-sdk 3.18.0 on npm still requires sdk-core 3.15.0.
  const versions = { ...VERSIONS, "@tinycloud/sdk-core": "3.15.1" };
  const deps = { ...DEPS, "@tinycloud/node-sdk": { "@tinycloud/sdk-core": "3.15.1", "@tinycloud/share-envelope": "1.7.0" } };
  const published = everythingButCli({ "@tinycloud/sdk-core@3.15.0": undefined, "@tinycloud/node-sdk@3.18.0": { dependencies: DEPS["@tinycloud/node-sdk"] } });
  assert.deepEqual(problems({ lock: lockOf(versions, deps), manifests: manifests(versions, deps), publishedManifest: npm(published) }), [
    "@tinycloud/node-sdk@3.18.0 on npm requires @tinycloud/sdk-core@3.15.0, but this commit has @tinycloud/sdk-core@3.15.1: the shrinkwrap can hold only one, so @tinycloud/node-sdk must be released with the @tinycloud/sdk-core pin updated",
  ]);
});

test("packages released from this commit are not looked up on npm for their pins", () => {
  const versions = { ...VERSIONS, "@tinycloud/node-sdk": "3.18.1", "@tinycloud/sdk-core": "3.15.1" };
  const deps = {
    ...DEPS,
    "@tinycloud/cli": { "@tinycloud/node-sdk": "3.18.1", "@tinycloud/share-envelope": "1.7.0" },
    "@tinycloud/node-sdk": { "@tinycloud/sdk-core": "3.15.1", "@tinycloud/share-envelope": "1.7.0" },
  };
  assert.deepEqual(problems({ lock: lockOf(versions, deps), manifests: manifests(versions, deps), publishedManifest: npm({ "@tinycloud/share-envelope@1.7.0": {} }) }), []);
});

test("npm view: a missing version is null, a manifest is returned, and any other failure throws", () => {
  const answer = (status, stdout, stderr = "") => () => ({ status, stdout, stderr });
  assert.equal(npmPublishedManifest("@tinycloud/cli", "1.11.0", answer(0, "")), null);
  assert.equal(npmPublishedManifest("@tinycloud/cli", "1.11.0", answer(1, "", "npm error code E404")), null);
  assert.deepEqual(npmPublishedManifest("@tinycloud/cli", "1.10.0", answer(0, '{"version":"1.10.0","dependencies":{"a":"1"}}')), { version: "1.10.0", dependencies: { a: "1" } });
  assert.throws(() => npmPublishedManifest("@tinycloud/cli", "1.10.0", answer(1, "", "npm error network ETIMEDOUT")), /ETIMEDOUT/);
});
