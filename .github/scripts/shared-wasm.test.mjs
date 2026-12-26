import assert from "node:assert/strict";
import { execFileSync } from "node:child_process";
import { createHash } from "node:crypto";
import { existsSync, mkdirSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { dirname, join } from "node:path";
import { fileURLToPath } from "node:url";
import test from "node:test";

import { changedSources, check, inlinedWasm, npmDist, prepare, sourceProblem, unpackPublished } from "./shared-wasm.mjs";

const WEB_SDK = "@tinycloud/web-sdk";
const REPLICA = "@tinycloud/replica";
const WASM = "@tinycloud/web-sdk-wasm";
const DIRS = { [WEB_SDK]: "packages/web-sdk", [REPLICA]: "packages/replica", [WASM]: "packages/sdk-rs/packages/web" };
const wasm = (text) => Buffer.concat([Buffer.from("\0asm\x01\0\0\0", "latin1"), Buffer.from(text)]);
const sha256 = (bytes) => createHash("sha256").update(bytes).digest("hex");
const bundle = (text) => `const m = load(0, null, "${wasm(text).toString("base64")}", undefined);\n`;
const json = (value) => `${JSON.stringify(value, null, 2)}\n`;

function directory(t) {
  const root = mkdtempSync(join(tmpdir(), "shared-wasm-test-"));
  t.after(() => rmSync(root, { recursive: true, force: true }));
  const write = (path, source) => {
    mkdirSync(dirname(join(root, path)), { recursive: true });
    writeFileSync(join(root, path), source);
  };
  return { root, write };
}

// `built`: the WASM of each package's local build. `npm`: "name@version" -> the WASM of npm's tarball.
function release(t, { versions, built, npm }) {
  const { root, write } = directory(t);
  for (const [name, dir] of Object.entries(DIRS)) {
    write(`${dir}/package.json`, json({ name, version: versions[name] }));
    write(`${dir}/dist/index.js`, bundle(built[name]));
  }
  const distOf = (name, version) => npm[`${name}@${version}`] ?? null;
  const unpack = async (name, version, into) => {
    const text = distOf(name, version);
    mkdirSync(join(into, "package/dist"), { recursive: true });
    writeFileSync(join(into, "package/dist/index.mjs"), bundle(text));
    return join(into, "package");
  };
  return check(root, { distOf, unpack, log: () => {} });
}

const next = { [WEB_SDK]: "3.38.1", [REPLICA]: "0.6.6", [WASM]: "2.0.1" };
const onNpm = { [`${WASM}@2.0.1`]: "A", [`${REPLICA}@0.6.5`]: "A", [`${WEB_SDK}@3.38.0`]: "B" };

test("passes when web-sdk and replica are released with the published web-sdk-wasm", async (t) => {
  assert.deepEqual(await release(t, { versions: next, built: { [WEB_SDK]: "A", [REPLICA]: "A", [WASM]: "A" }, npm: onNpm }), []);
});

test("passes when only one is released and npm's copy of the other has the same WASM", async (t) => {
  // The local dist of the package that is not released does not count: npm serves the published one.
  const versions = { ...next, [REPLICA]: "0.6.5" };
  assert.deepEqual(await release(t, { versions, built: { [WEB_SDK]: "A", [REPLICA]: "local", [WASM]: "A" }, npm: onNpm }), []);
});

test("refuses a release of only one package whose WASM differs from npm's copy of the other, and names the changeset", async (t) => {
  const versions = { [WEB_SDK]: "3.38.1", [REPLICA]: "0.6.5", [WASM]: "2.0.2" };
  const [problem, ...rest] = await release(t, { versions, built: { [WEB_SDK]: "C", [REPLICA]: "C", [WASM]: "C" }, npm: onNpm });
  assert.deepEqual(rest, []);
  assert.match(problem, /@tinycloud\/web-sdk@3\.38\.1 \(this build\) has [0-9a-f]{64}; @tinycloud\/replica@0\.6\.5 \(on npm\) has [0-9a-f]{64}/);
  assert.match(problem, /Fix: add a changeset with "@tinycloud\/replica": patch, so that it is released from the same build\.$/);

  const other = await release(t, { versions: { ...next, [WEB_SDK]: "3.38.0" }, built: { [WEB_SDK]: "A", [REPLICA]: "A", [WASM]: "A" }, npm: onNpm });
  assert.match(other[0], /Fix: add a changeset with "@tinycloud\/web-sdk": patch/);
});

test("refuses packages built apart, and a build that did not inline the published web-sdk-wasm", async (t) => {
  const apart = await release(t, { versions: next, built: { [WEB_SDK]: "A", [REPLICA]: "B", [WASM]: "A" }, npm: onNpm });
  assert.match(apart[0], /Fix: build every package in one/);
  const rebuilt = await release(t, { versions: next, built: { [WEB_SDK]: "B", [REPLICA]: "B", [WASM]: "B" }, npm: onNpm });
  assert.match(rebuilt[0], /Fix: the build must inline the published @tinycloud\/web-sdk-wasm: run `shared-wasm\.mjs prepare`/);
});

test("refuses a package with no inlined WASM, and leaves a release of other packages alone", async (t) => {
  const { root, write } = directory(t);
  for (const [name, dir] of Object.entries(DIRS)) {
    write(`${dir}/package.json`, json({ name, version: "1.0.0" }));
    write(`${dir}/dist/index.js`, name === REPLICA ? "nothing\n" : bundle("A"));
  }
  assert.deepEqual(await check(root, { distOf: () => null, log: () => {} }), ["@tinycloud/replica@1.0.0 inlines 0 different WASM modules, expected exactly 1"]);
  // None of the three is released: the mismatch npm has today is not this release's doing.
  const today = { [WEB_SDK]: "3.38.0", [REPLICA]: "0.6.5", [WASM]: "2.0.1" };
  assert.deepEqual(await release(t, { versions: today, built: { [WEB_SDK]: "x", [REPLICA]: "y", [WASM]: "z" }, npm: onNpm }), []);
});

test("finds every distinct module in nested JavaScript files only", (t) => {
  const { root, write } = directory(t);
  write("index.cjs", bundle("one") + bundle("one"));
  write("vendor/worker.js", bundle("two"));
  write("vendor/worker.js.map", bundle("three"));
  assert.deepEqual(inlinedWasm(root), [sha256(wasm("one")), sha256(wasm("two"))].sort());
});

// ---- npm's tarball ---------------------------------------------------------------------------------------------

function tarball(t, text) {
  const { root, write } = directory(t);
  write("package/dist/index.js", bundle(text));
  return execFileSync("tar", ["-cz", "-C", root, "package"]);
}
const integrity = (bytes) => `sha512-${createHash("sha512").update(bytes).digest("base64")}`;
const answer = (bytes, status = 200) => async () => ({ status, arrayBuffer: async () => bytes });

test("unpacks npm's tarball only when it matches npm's sha512 integrity", async (t) => {
  const bytes = tarball(t, "A");
  const { root } = directory(t);
  const distOf = () => ({ tarball: "https://registry.example/a.tgz", integrity: integrity(bytes) });
  const unpacked = await unpackPublished(WASM, "2.0.1", join(root, "ok"), { distOf, fetchFn: answer(bytes) });
  assert.deepEqual(inlinedWasm(unpacked), [sha256(wasm("A"))]);

  const into = join(root, "bad");
  await assert.rejects(unpackPublished(WASM, "2.0.1", into, { distOf, fetchFn: answer(tarball(t, "B")) }), /does not match npm's integrity/);
  await assert.rejects(unpackPublished(WASM, "2.0.1", into, { distOf: () => ({ tarball: "https://registry.example/a.tgz", shasum: "0" }), fetchFn: answer(bytes) }), /no sha512 integrity/);
  await assert.rejects(unpackPublished(WASM, "2.0.1", into, { distOf, fetchFn: answer(bytes, 503) }), /answered 503/);
  assert.equal(existsSync(into), false);
  assert.equal(await unpackPublished(WASM, "2.0.2", into, { distOf: () => null }), null);
});

test("an unreachable tarball blocks only a release that ships the WASM", async (t) => {
  const versions = { [WEB_SDK]: "3.38.0", [REPLICA]: "0.6.5", [WASM]: "2.0.1" };
  const makeRelease = (versions) => {
    const { root, write } = directory(t);
    for (const [name, dir] of Object.entries(DIRS)) {
      write(`${dir}/package.json`, json({ name, version: versions[name] }));
      write(`${dir}/dist/index.js`, bundle("A"));
    }
    return root;
  };
  const distOf = (name, version) => `${name}@${version}` in onNpm
    ? { tarball: "https://registry.example/unreachable.tgz", integrity: "sha512-AAAA" }
    : null;
  const unpack = (name, version, into) =>
    unpackPublished(name, version, into, { distOf, fetchFn: answer(null, 503) });
  const options = { distOf, unpack, log: () => {} };

  assert.deepEqual(await check(makeRelease(versions), options), []);
  await assert.rejects(check(makeRelease(next), options), /unreachable\.tgz answered 503/);
});

test("only npm's E404 means a version is not published", () => {
  assert.equal(npmDist(WASM, "9.9.9", () => ({ status: 1, stdout: '{"error":{"code":"E404"}}', stderr: "" })), null);
  assert.throws(() => npmDist(WASM, "2.0.1", () => ({ status: 1, stdout: "", stderr: "ENOTFOUND" })), /ENOTFOUND/);
});

// ---- the WASM sources --------------------------------------------------------------------------------------------

function repository(t) {
  const { root, write } = directory(t);
  const env = { ...process.env, GIT_AUTHOR_NAME: "t", GIT_AUTHOR_EMAIL: "t@example.com", GIT_COMMITTER_NAME: "t", GIT_COMMITTER_EMAIL: "t@example.com" };
  const git = (...args) => execFileSync("git", args, { cwd: root, env, encoding: "utf8" }).trim();
  const commit = (message, files) => {
    for (const [path, source] of Object.entries(files)) write(path, source);
    git("add", "--all");
    git("commit", "--quiet", "-m", message);
    return git("rev-parse", "HEAD");
  };
  git("init", "--quiet", "--initial-branch=master");
  git("config", "commit.gpgsign", "false");
  const version = (value) => ({ [`${DIRS[WASM]}/package.json`]: webManifest("rollup -c && ./fixup-types.sh", value) });
  commit("start", {
    ...version("2.0.0"), "Cargo.lock": "one\n", "packages/sdk-rs/src/lib.rs": "one\n",
    [`${DIRS[WEB_SDK]}/package.json`]: json({ version: "3.38.1" }),
    [`${DIRS[REPLICA]}/package.json`]: json({ version: "0.6.6" }),
    "packages/sdk-rs/package.json": json({ scripts: { "build:wasm:web": "wasm-pack --features browser", clean: "x" } }),
    ".changeset/README.md": "# Changesets\n",
  });
  const released = commit("chore: release stable packages [skip ci]", version("2.0.1"));
  return { root, commit, released };
}
const changeset = (...names) => `---\n${names.map((name) => `"${name}": patch`).join("\n")}\n---\n\nChange.\n`;
const webManifest = (build, version = "2.0.1") => json({ name: WASM, version, scripts: { build } });

test("prepare uses the published dist while the WASM sources are those of its version", async (t) => {
  const repo = repository(t);
  repo.commit("other", {
    "packages/web-sdk/src/index.ts": "changed\n",
    "packages/sdk-rs/package.json": json({ scripts: { "build:wasm:web": "wasm-pack --features browser", clean: "y" } }),
    [`${DIRS[WASM]}/package.json`]: webManifest("rollup -c && ./fixup-types.sh && ./use-published-dist.sh"),
  });
  assert.deepEqual(changedSources(repo.root), { version: "2.0.1", commit: repo.released, files: [] });
  assert.equal(sourceProblem(repo.root), undefined);
  const bytes = tarball(t, "A");
  const metadata = { tarball: "https://registry.example/a.tgz", integrity: integrity(bytes) };
  const distOf = (name) => name === WASM ? metadata : null;
  const unpack = (name, version, into, options) => unpackPublished(name, version, into, { ...options, fetchFn: answer(bytes) });
  const { root: into } = directory(t);
  const dist = await prepare(repo.root, join(into, "published"), { distOf, unpack, log: () => {} });
  assert.deepEqual(inlinedWasm(dist), [sha256(wasm("A"))]);
  assert.equal(await prepare(repo.root, into, { distOf: () => null, log: () => {} }), undefined, "a version npm does not have is built");
  const unavailable = (name, version, into, options) => unpackPublished(name, version, into, { ...options, fetchFn: answer(null, 503) });
  assert.equal(await prepare(repo.root, into, { distOf: () => metadata, unpack: unavailable }), undefined);
  await assert.rejects(prepare(repo.root, into, { distOf, unpack: unavailable }), /answered 503/);
});

test("a WASM source change without a web-sdk-wasm version is refused, and names the changesets", async (t) => {
  const fix = /WASM sources changed since @tinycloud\/web-sdk-wasm@2\.0\.1 \([0-9a-f]{12}\): .*Fix: add a changeset with "@tinycloud\/web-sdk-wasm": patch, "@tinycloud\/replica": patch\.$/;
  for (const [path, source] of [
    ["packages/sdk-rs/src/lib.rs", "two\n"],
    ["Cargo.lock", "two\n"],
    ["packages/sdk-rs/package.json", json({ scripts: { "build:wasm:web": "wasm-pack --features other" } })],
    [`${DIRS[WASM]}/package.json`, webManifest("rollup -c other.config.js && ./fixup-types.sh && ./use-published-dist.sh")],
  ]) {
    const repo = repository(t);
    repo.commit("change", { [path]: source });
    assert.match(sourceProblem(repo.root), fix, path);
    await assert.rejects(prepare(repo.root, "unused", { distOf: () => ({}), log: () => {} }), fix, path);
    repo.commit("changeset for another package", { ".changeset/other.md": changeset(REPLICA) });
    assert.match(sourceProblem(repo.root), fix, path);
    repo.commit("changeset", { ".changeset/wasm.md": changeset(WASM, REPLICA) });
    assert.equal(sourceProblem(repo.root), undefined, path);
  }
});

// ---- wiring -----------------------------------------------------------------------------------------------------

const file = (path) => readFileSync(new URL(`../../${path}`, import.meta.url), "utf8");

test("the web-sdk-wasm build ends with the published dist when the release sets one", (t) => {
  assert.match(JSON.parse(file("packages/sdk-rs/packages/web/package.json")).scripts.build, /&& \.\/use-published-dist\.sh$/);
  assert.ok(JSON.parse(file("turbo.json")).tasks.build.env.includes("WEB_SDK_WASM_PUBLISHED_DIST"));
  const script = fileURLToPath(new URL("../../packages/sdk-rs/packages/web/use-published-dist.sh", import.meta.url));
  const { root, write } = directory(t);
  write("dist/index.js", "rebuilt\n");
  write("dist/extra.js", "rebuilt\n");
  write("published/index.js", "published\n");
  const run = (dist) => execFileSync(script, { cwd: root, env: { ...process.env, WEB_SDK_WASM_PUBLISHED_DIST: dist }, stdio: "pipe" });
  run("");
  assert.equal(readFileSync(join(root, "dist/index.js"), "utf8"), "rebuilt\n");
  assert.throws(() => run(join(root, "missing")));
  assert.equal(readFileSync(join(root, "dist/index.js"), "utf8"), "rebuilt\n");
  run(join(root, "published"));
  assert.equal(readFileSync(join(root, "dist/index.js"), "utf8"), "published\n");
  assert.equal(existsSync(join(root, "dist/extra.js")), false);
});

test("a resumed release uses shared WASM only if its checkout has the build hook", (t) => {
  const { root, write } = directory(t);
  const resume = file(".github/workflows/changesets.yml").split("\n  release-resume:\n")[1];
  const step = (name) => {
    const body = resume.split(`      - name: ${name}\n`)[1].split("\n      - name:")[0];
    return body.split("        run: |\n")[1].split("\n        env:")[0].split("\n").filter((line) => line.startsWith("          ")).map((line) => line.slice(10)).join("\n");
  };
  const run = () => execFileSync("bash", ["-e", "-c", `
    node() {
      case "$*" in
        *shared-wasm.mjs*prepare*) echo published ;;
        *shared-wasm.mjs*check) echo 'check WASM' ;;
        *check-internal-dep-pins.mjs) echo 'check pins' ;;
      esac
    }
    bun() { echo "build \${WEB_SDK_WASM_PUBLISHED_DIST:-local}"; }
    unset WEB_SDK_WASM_PUBLISHED_DIST
    ${step("Build")}
    ${step("Check internal dependency pins")}
  `], { cwd: root, encoding: "utf8" });
  assert.equal(run(), "build local\ncheck pins\n");
  write(`${DIRS[WASM]}/use-published-dist.sh`, "#!/bin/sh\n");
  assert.equal(run(), "build published\ncheck pins\ncheck WASM\n");
});

test("both publish jobs prepare before the build and check before anything is pushed or published", () => {
  const workflow = file(".github/workflows/changesets.yml");
  for (const [job, scripts, boundary] of [["release", ".github/scripts/", "name: Push release version bumps"], ["release-resume", '"$RUNNER_TEMP/release-scripts/', "name: Publish stable to npm"]]) {
    const body = new RegExp(`^  ${job}:\\n([\\s\\S]*?)(?=^  [\\w-]+:$)`, "m").exec(workflow)[1];
    const at = (text) => {
      const index = body.indexOf(text);
      assert.ok(index >= 0 && body.indexOf(text, index + 1) < 0, `${job}: expected exactly one ${text}`);
      return index;
    };
    const quote = scripts.startsWith('"') ? '"' : "";
    const order = [
      at(`WEB_SDK_WASM_PUBLISHED_DIST=$(node ${scripts}shared-wasm.mjs${quote} prepare "$RUNNER_TEMP/web-sdk-wasm")\n`),
      at("export WEB_SDK_WASM_PUBLISHED_DIST\n"),
      at("bun run build:release\n"),
      at(`node ${scripts}shared-wasm.mjs${quote} check\n`),
      at(boundary),
    ];
    assert.deepEqual(order, [...order].sort((a, b) => a - b), job);
  }
});
