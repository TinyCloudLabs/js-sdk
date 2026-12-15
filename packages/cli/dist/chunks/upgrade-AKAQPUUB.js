import {
  CLI_PACKAGE,
  acquireInstallLock,
  activeVersion,
  baseInstall,
  installedVersions,
  isVerified,
  isVersion,
  liveLeases,
  markVerified,
  processAlive,
  readPointer,
  removePointer,
  writeFileAtomic,
  writePointer
} from "./chunk-YIYWZUIU.js";
import {
  ExitCode,
  outputJson,
  shouldOutputJson,
  theme
} from "./chunk-QMWSDNPC.js";
import "./chunk-W7NC74ZX.js";

// src/commands/upgrade.ts
import { homedir as homedir3 } from "os";
import { join as join3 } from "path";
import { createInterface } from "readline/promises";
import { CLI_NAME } from "@tinycloud/operations/cli-name";

// src/lib/auto-update.ts
import { spawn } from "child_process";
import { readFileSync } from "fs";
import { mkdir, open, readFile, rename, rm, stat } from "fs/promises";
import { dirname } from "path";
function selectUpdateVersion(currentVersion, distTags) {
  const current2 = parseVersion(currentVersion);
  if (!current2) return null;
  const channel = current2.prerelease[0];
  const candidateString = distTags[channel ?? "latest"];
  if (!candidateString) return null;
  const candidate = parseVersion(candidateString);
  if (!candidate) return null;
  if (channel === void 0 ? candidate.prerelease.length > 0 : candidate.prerelease[0] !== channel) return null;
  return compareVersions(candidate, current2) > 0 ? formatVersion(candidate) : null;
}
function parseVersion(value) {
  const match = /^(0|[1-9]\d*)\.(0|[1-9]\d*)\.(0|[1-9]\d*)(?:-([0-9A-Za-z.-]+))?(?:\+[0-9A-Za-z.-]+)?$/.exec(value);
  if (!match) return null;
  return {
    major: Number(match[1]),
    minor: Number(match[2]),
    patch: Number(match[3]),
    prerelease: match[4] === void 0 ? [] : match[4].split(".")
  };
}
function formatVersion(version) {
  const core = `${version.major}.${version.minor}.${version.patch}`;
  return version.prerelease.length === 0 ? core : `${core}-${version.prerelease.join(".")}`;
}
function compareVersionStrings(left, right) {
  const a = parseVersion(left);
  const b = parseVersion(right);
  return a && b ? compareVersions(a, b) : null;
}
function compareVersions(left, right) {
  for (const key of ["major", "minor", "patch"]) {
    if (left[key] !== right[key]) return left[key] > right[key] ? 1 : -1;
  }
  if (left.prerelease.length === 0 || right.prerelease.length === 0) {
    return left.prerelease.length === right.prerelease.length ? 0 : left.prerelease.length === 0 ? 1 : -1;
  }
  const length = Math.max(left.prerelease.length, right.prerelease.length);
  for (let index = 0; index < length; index += 1) {
    const a = left.prerelease[index];
    const b = right.prerelease[index];
    if (a === void 0 || b === void 0) return a === b ? 0 : a === void 0 ? -1 : 1;
    if (a === b) continue;
    const aNumeric = /^\d+$/.test(a);
    const bNumeric = /^\d+$/.test(b);
    if (aNumeric && bNumeric) return Number(a) > Number(b) ? 1 : -1;
    if (aNumeric !== bNumeric) return aNumeric ? -1 : 1;
    return a > b ? 1 : -1;
  }
  return 0;
}
var DAY_MS = 24 * 60 * 60 * 1e3;
function isAutoUpdateEnabled(env) {
  const ci = env.CI?.toLowerCase();
  const inCi = ci !== void 0 && ci !== "" && ci !== "false" && ci !== "0";
  return env.TC_NO_AUTO_UPDATE !== "1" && !inCi;
}
function detectInstallKind(packagePath, workingDirectory, homeDirectory) {
  const normalized = packagePath.replaceAll("\\", "/");
  if (normalized.includes("/Cellar/")) return "homebrew";
  if (normalized.includes("/_npx/") || normalized.includes("/_bunx/")) return "npx";
  if (isWithin(`${workingDirectory.replaceAll("\\", "/")}/node_modules`, normalized)) return "project";
  if (normalized.includes("/.bun/install/global/node_modules/")) return "bun-global";
  if (normalized.includes("/lib/node_modules/")) return "npm-global";
  if (normalized.startsWith(`${homeDirectory.replaceAll("\\", "/")}/.nvm/`)) return "npm-global";
  return "unknown";
}
function isWithin(parent, child) {
  const normalizedParent = parent.endsWith("/") ? parent : `${parent}/`;
  return child.startsWith(normalizedParent);
}

// src/lib/self-update.ts
import { spawn as spawn2 } from "child_process";
import { appendFileSync, existsSync, mkdirSync, readdirSync, readFileSync as readFileSync3, renameSync, rmSync, statSync as statSync2, truncateSync } from "fs";
import { homedir as homedir2 } from "os";
import { dirname as dirname2, isAbsolute, join as join2, relative, resolve as resolve2, sep } from "path";

// src/lib/install-kind.ts
import { readFileSync as readFileSync2, realpathSync } from "fs";
import { homedir } from "os";
import { join, resolve } from "path";
function bunGlobalModules(env = process.env, home = homedir()) {
  const globalDir = env.BUN_INSTALL_GLOBAL_DIR || join(env.BUN_INSTALL || join(home, ".bun"), "install", "global");
  return join(globalDir, "node_modules");
}
async function verifyInstallKind(packageDir, roots) {
  const actual = realpathOrNull(packageDir);
  if (!actual) return null;
  if (realpathOrNull(join(roots.bun(), CLI_PACKAGE)) === actual) return "bun-global";
  const npmRoot = await roots.npm();
  if (npmRoot && realpathOrNull(join(npmRoot, CLI_PACKAGE)) === actual) return "npm-global";
  return null;
}
function recordInstallKind(root, packageDir, version, kind) {
  const actual = realpathOrNull(packageDir);
  if (!actual) return;
  try {
    writeFileAtomic(join(root, "install.json"), `${JSON.stringify({ packageDir: actual, version, kind })}
`);
  } catch {
  }
}
function realpathOrNull(path) {
  try {
    return realpathSync(resolve(path));
  } catch {
    return null;
  }
}

// src/lib/npm-command.ts
import { accessSync, constants, statSync } from "fs";
import { posix, win32 } from "path";
function isExecutableFile(file) {
  try {
    accessSync(file, constants.X_OK);
    return statSync(file).isFile();
  } catch {
    return false;
  }
}
function resolveNpm(env = process.env, platform = process.platform, execPath = process.execPath, exists = isExecutableFile) {
  const path = platform === "win32" ? win32 : posix;
  const directories = (env.PATH ?? env.Path ?? "").split(path.delimiter).filter((directory) => directory !== "" && path.isAbsolute(directory));
  if (platform !== "win32") {
    const npm = directories.map((directory) => path.join(directory, "npm")).find(exists);
    return npm ? { command: npm, args: [] } : null;
  }
  const npmDirectories = [path.dirname(execPath), ...directories.filter((directory) => exists(path.join(directory, "npm.cmd")))];
  for (const directory of npmDirectories) {
    const cli = path.join(directory, "node_modules", "npm", "bin", "npm-cli.js");
    if (exists(cli)) return { command: execPath, args: [cli] };
  }
  return null;
}

// src/lib/provenance.ts
import { createHash, createPublicKey, verify as verifySignature } from "crypto";

// src/lib/tarball.ts
import { gunzipSync } from "zlib";
function readTarballFiles(tgz, wanted) {
  const tar = gunzipSync(tgz);
  const found = /* @__PURE__ */ new Map();
  let offset = 0;
  let paxPath;
  while (offset + 512 <= tar.length) {
    const header = tar.subarray(offset, offset + 512);
    if (header.every((byte) => byte === 0)) break;
    const field = (start, length) => {
      const raw = header.subarray(start, start + length);
      const end = raw.indexOf(0);
      return raw.subarray(0, end === -1 ? length : end).toString("utf8");
    };
    const size = parseInt(field(124, 12).trim() || "0", 8);
    if (!Number.isFinite(size) || size < 0) throw new Error("unreadable tarball");
    const type = field(156, 1);
    const prefix = field(345, 155);
    const name = paxPath ?? (prefix ? `${prefix}/${field(0, 100)}` : field(0, 100));
    const body = tar.subarray(offset + 512, offset + 512 + size);
    offset += 512 + Math.ceil(size / 512) * 512;
    if (type === "x") {
      paxPath = /(?:^|\n)\d+ path=([^\n]*)\n/.exec(body.toString("utf8"))?.[1];
      continue;
    }
    paxPath = void 0;
    if (type !== "0" && type !== "") continue;
    const relative2 = name.replace(/^\.?\/?[^/]+\//, "");
    if (wanted.includes(relative2)) found.set(relative2, Buffer.from(body));
  }
  return found;
}

// src/lib/provenance.ts
var REGISTRY = "https://registry.npmjs.org";
var RELEASE_IDENTITY = {
  certificateIssuer: "https://token.actions.githubusercontent.com",
  certificateIdentityURI: "https://github.com/TinyCloudLabs/js-sdk/.github/workflows/changesets.yml@refs/heads/master",
  /** Fulcio extensions 1.3.6.1.4.1.57264.1.12 / .14 / .15: source repository URI, ref and (rename-proof) id. */
  sourceRepositoryURI: "https://github.com/TinyCloudLabs/js-sdk",
  sourceRepositoryRef: "refs/heads/master",
  sourceRepositoryId: "913991042"
};
var SLSA_PROVENANCE = "https://slsa.dev/provenance/v1";
var FULCIO_SOURCE_OIDS = {
  "1.3.6.1.4.1.57264.1.12": RELEASE_IDENTITY.sourceRepositoryURI,
  "1.3.6.1.4.1.57264.1.14": RELEASE_IDENTITY.sourceRepositoryRef,
  "1.3.6.1.4.1.57264.1.15": RELEASE_IDENTITY.sourceRepositoryId
};
var VerificationError = class extends Error {
  constructor(code, packageId, detail) {
    super(`${packageId}: ${detail}`);
    this.code = code;
    this.packageId = packageId;
    this.name = "VerificationError";
  }
};
var ProvenanceUnavailableError = class extends Error {
  constructor(cause) {
    super(`sigstore trust root unavailable: ${cause instanceof Error ? cause.message : String(cause)}`);
    this.name = "ProvenanceUnavailableError";
  }
};
function derUtf8(value) {
  const bytes = Buffer.from(value);
  if (bytes[0] !== 12 || bytes.length < 2) return null;
  let length = bytes[1];
  let offset = 2;
  if (length & 128) {
    const count = length & 127;
    if (count === 0 || count > 2 || bytes.length < 2 + count) return null;
    length = 0;
    for (let index = 0; index < count; index += 1) length = length * 256 + bytes[2 + index];
    offset = 2 + count;
  }
  return bytes.length === offset + length ? bytes.subarray(offset).toString("utf8") : null;
}
function releaseIdentityMismatch(identity) {
  if (identity.subjectAlternativeName !== RELEASE_IDENTITY.certificateIdentityURI) {
    return `signed by ${JSON.stringify(identity.subjectAlternativeName)}, not the Release workflow`;
  }
  if (identity.extensions?.issuer !== RELEASE_IDENTITY.certificateIssuer) return `issuer ${JSON.stringify(identity.extensions?.issuer)}`;
  for (const [oid, expected] of Object.entries(FULCIO_SOURCE_OIDS)) {
    const values = (identity.oids ?? []).filter((entry) => entry.oid?.id.join(".") === oid).map((entry) => derUtf8(entry.value));
    if (values.length !== 1 || values[0] !== expected) return `certificate extension ${oid} is ${JSON.stringify(values)}, not ${JSON.stringify(expected)}`;
  }
  return null;
}
function packageUrlPath(name) {
  return name.startsWith("@") ? `@${encodeURIComponent(name.slice(1))}` : encodeURIComponent(name);
}
function purl(name, version) {
  return `pkg:npm/${name.startsWith("@") ? `%40${name.slice(1)}` : name}@${version}`;
}
function sha512Hex(integrity) {
  const sri = integrity.split(/\s+/).find((part) => part.startsWith("sha512-"));
  return sri ? Buffer.from(sri.slice("sha512-".length), "base64").toString("hex") : null;
}
async function verifyRegistrySignature(registry, manifest, keys) {
  const id = `${manifest.name}@${manifest.version}`;
  const signatures = manifest.dist.signatures ?? [];
  if (signatures.length === 0) throw new VerificationError("SIGNATURE_INVALID", id, "no registry signature");
  const message = Buffer.from(`${id}:${manifest.dist.integrity}`);
  for (const { keyid, sig } of signatures) {
    const key = keys.find((candidate) => candidate.keyid === keyid);
    if (!key) continue;
    if (key.expires && Date.parse(key.expires) < await registry.publishedAt(manifest.name, manifest.version)) continue;
    const publicKey = createPublicKey({ key: Buffer.from(key.key, "base64"), format: "der", type: "spki" });
    if (verifySignature("sha256", message, publicKey, Buffer.from(sig, "base64"))) return;
  }
  throw new VerificationError("SIGNATURE_INVALID", id, "registry signature does not verify");
}
async function verifyProvenance(registry, verifyBundle, manifest) {
  const id = `${manifest.name}@${manifest.version}`;
  const attestations = await registry.attestations(manifest.name, manifest.version);
  const provenance = attestations?.find((attestation) => attestation.predicateType === SLSA_PROVENANCE);
  if (!provenance) return false;
  const statement = dsseStatement(provenance.bundle);
  const subject = statement?.subject?.[0];
  if (!subject || subject.name !== purl(manifest.name, manifest.version) || subject.digest?.sha512 !== sha512Hex(manifest.dist.integrity)) {
    throw new VerificationError("PROVENANCE_INVALID", id, "provenance does not name this package's tarball");
  }
  let signer;
  try {
    signer = await verifyBundle(provenance.bundle);
  } catch (error) {
    if (error instanceof ProvenanceUnavailableError) throw new VerificationError("PROVENANCE_UNAVAILABLE", id, error.message);
    const code = error.code;
    throw new VerificationError("PROVENANCE_INVALID", id, `provenance does not verify: ${typeof code === "string" ? `${code}: ` : ""}${error.message}`);
  }
  const mismatch = releaseIdentityMismatch(signer);
  if (mismatch) throw new VerificationError("PROVENANCE_INVALID", id, `provenance ${mismatch}`);
  return true;
}
function dsseStatement(bundle) {
  if (!bundle || typeof bundle !== "object" || !("dsseEnvelope" in bundle)) return null;
  const envelope = bundle.dsseEnvelope;
  if (!envelope || typeof envelope !== "object" || !("payload" in envelope) || typeof envelope.payload !== "string") return null;
  try {
    const statement = JSON.parse(Buffer.from(envelope.payload, "base64").toString("utf8"));
    return statement && typeof statement === "object" ? statement : null;
  } catch {
    return null;
  }
}
async function verifyCliRelease(registry, verifyBundle, version) {
  const manifest = await registry.manifest(CLI_PACKAGE, version);
  if (manifest.name !== CLI_PACKAGE || manifest.version !== version) {
    throw new VerificationError("SIGNATURE_INVALID", `${CLI_PACKAGE}@${version}`, "registry returned a different package");
  }
  await verifyRegistrySignature(registry, manifest, await registry.keys());
  if (!await verifyProvenance(registry, verifyBundle, manifest)) {
    throw new VerificationError("PROVENANCE_MISSING", `${CLI_PACKAGE}@${version}`, "no provenance attestation");
  }
  return manifest;
}
function lockedPackages(lockfile) {
  if (!lockfile || typeof lockfile !== "object" || !("packages" in lockfile) || !lockfile.packages || typeof lockfile.packages !== "object") {
    throw new VerificationError("SIGNATURE_INVALID", "package-lock.json", "unreadable lockfile");
  }
  const packages = [];
  for (const [path, entry] of Object.entries(lockfile.packages)) {
    if (path === "" || !entry || typeof entry !== "object") continue;
    if ("inBundle" in entry && entry.inBundle === true) continue;
    const name = "name" in entry && typeof entry.name === "string" ? entry.name : path.slice(path.lastIndexOf("node_modules/") + "node_modules/".length);
    const version = "version" in entry ? entry.version : void 0;
    const integrity = "integrity" in entry ? entry.integrity : void 0;
    const resolved = "resolved" in entry ? entry.resolved : void 0;
    const link = "link" in entry && entry.link === true;
    if (link || typeof version !== "string" || typeof integrity !== "string" || typeof resolved !== "string" || !isRegistryTarball(resolved, name)) {
      throw new VerificationError("DEPENDENCY_NOT_FROM_REGISTRY", path, `not a package from the npm registry (${JSON.stringify(resolved ?? null)})`);
    }
    packages.push({
      name,
      version,
      integrity,
      ..."dev" in entry && entry.dev === true ? { dev: true } : {},
      ..."optional" in entry && entry.optional === true ? { optional: true } : {}
    });
  }
  return packages;
}
function isRegistryTarball(resolved, name) {
  let url;
  try {
    url = new URL(resolved);
  } catch {
    return false;
  }
  return url.origin === REGISTRY && url.search === "" && url.hash === "" && url.pathname.startsWith(`/${name}/-/`) && url.pathname.endsWith(".tgz") && !url.pathname.slice(name.length + 4).includes("/");
}
function sha512Base64(data) {
  return createHash("sha512").update(data).digest("base64");
}
async function releaseShrinkwrap(registry, cli) {
  const id = `${cli.name}@${cli.version}`;
  const tarball = await registry.tarball(cli.name, cli.version);
  const expected = cli.dist.integrity.split(/\s+/).find((part) => part.startsWith("sha512-"))?.slice("sha512-".length);
  if (!expected || sha512Base64(tarball) !== expected) throw new VerificationError("SIGNATURE_INVALID", id, "downloaded tarball is not the one the registry signed");
  let file;
  try {
    file = readTarballFiles(tarball, ["npm-shrinkwrap.json"]).get("npm-shrinkwrap.json");
  } catch {
    throw new VerificationError("SIGNATURE_INVALID", id, "unreadable tarball");
  }
  if (!file) return null;
  let shrinkwrap;
  try {
    shrinkwrap = JSON.parse(file.toString("utf8"));
  } catch {
    throw new VerificationError("SIGNATURE_INVALID", id, "unreadable npm-shrinkwrap.json");
  }
  return lockedPackages(shrinkwrap).filter((entry) => !entry.dev);
}
function checkResolvedAgainstShrinkwrap(resolved, shrinkwrap, cli) {
  const key = (entry) => `${entry.name}@${entry.version} ${entry.integrity}`;
  const want = /* @__PURE__ */ new Set([...shrinkwrap.map(key), key({ name: cli.name, version: cli.version, integrity: cli.dist.integrity })]);
  const got = new Set(resolved.filter((entry) => !entry.dev).map(key));
  const extra = [...got].filter((entry) => !want.has(entry));
  const missing = [...want].filter((entry) => !got.has(entry));
  if (extra.length > 0 || missing.length > 0) {
    throw new VerificationError(
      "SIGNATURE_INVALID",
      `${cli.name}@${cli.version}`,
      `resolved tree differs from the release's npm-shrinkwrap.json (extra: ${extra.slice(0, 3).join(", ") || "none"}; missing: ${missing.slice(0, 3).join(", ") || "none"})`
    );
  }
}
async function verifyStagedTree(registry, verifyBundle, packages, cli, concurrency = 8) {
  const cliEntries = packages.filter((entry) => entry.name === CLI_PACKAGE);
  if (cliEntries.length !== 1 || cliEntries[0].version !== cli.version || cliEntries[0].integrity !== cli.dist.integrity) {
    throw new VerificationError("SIGNATURE_INVALID", `${CLI_PACKAGE}@${cli.version}`, "the installed CLI is not the verified release");
  }
  const keys = await registry.keys();
  const unattested = [];
  const queue = [...new Map(packages.map((entry) => [`${entry.name}@${entry.version}\0${entry.integrity}`, entry])).values()];
  const worker = async () => {
    for (let entry = queue.shift(); entry; entry = queue.shift()) {
      const id = `${entry.name}@${entry.version}`;
      const manifest = entry.name === CLI_PACKAGE ? cli : await registry.manifest(entry.name, entry.version);
      if (manifest.name !== entry.name || manifest.version !== entry.version || manifest.dist.integrity !== entry.integrity) {
        throw new VerificationError("SIGNATURE_INVALID", id, "installed tarball is not the one the registry signed");
      }
      if (entry.name === CLI_PACKAGE) continue;
      await verifyRegistrySignature(registry, manifest, keys);
      if (entry.name.startsWith("@tinycloud/") && !await verifyProvenance(registry, verifyBundle, manifest) && !unattested.includes(id)) unattested.push(id);
    }
  };
  await Promise.all(Array.from({ length: Math.min(concurrency, queue.length) }, worker));
  return unattested.sort();
}
async function getJson(url, timeoutMs) {
  const response = await fetch(url, { signal: AbortSignal.timeout(timeoutMs), headers: { accept: "application/json" } });
  return { status: response.status, body: response.status === 200 ? await response.json() : null };
}
function npmRegistry(timeoutMs = 3e4) {
  let keys;
  const packuments = /* @__PURE__ */ new Map();
  const expect = async (url) => {
    const { status, body } = await getJson(url, timeoutMs);
    if (status !== 200) throw new Error(`${url} returned ${status}`);
    return body;
  };
  return {
    async manifest(name, version) {
      return await expect(`${REGISTRY}/${packageUrlPath(name)}/${version}`);
    },
    async attestations(name, version) {
      const { status, body } = await getJson(`${REGISTRY}/-/npm/v1/attestations/${packageUrlPath(name)}@${version}`, timeoutMs);
      if (status === 404) return null;
      if (status !== 200 || !body || typeof body !== "object" || !("attestations" in body) || !Array.isArray(body.attestations)) {
        throw new Error(`attestations for ${name}@${version} returned ${status}`);
      }
      return body.attestations;
    },
    keys() {
      keys ??= expect(`${REGISTRY}/-/npm/v1/keys`).then((body) => {
        if (!body || typeof body !== "object" || !("keys" in body) || !Array.isArray(body.keys)) throw new Error("registry keys unreadable");
        return body.keys;
      });
      return keys;
    },
    async publishedAt(name, version) {
      let packument = packuments.get(name);
      if (!packument) packuments.set(name, packument = expect(`${REGISTRY}/${packageUrlPath(name)}`));
      const body = await packument;
      const time = body && typeof body === "object" && "time" in body && body.time && typeof body.time === "object" && version in body.time ? Date.parse(String(body.time[version])) : NaN;
      if (!Number.isFinite(time)) throw new Error(`no publish time for ${name}@${version}`);
      return time;
    },
    async tarball(name, version) {
      const url = `${REGISTRY}/${name}/-/${name.split("/").pop()}-${version}.tgz`;
      const response = await fetch(url, { signal: AbortSignal.timeout(Math.max(timeoutMs, 12e4)) });
      if (response.status !== 200) throw new Error(`${url} returned ${response.status}`);
      return new Uint8Array(await response.arrayBuffer());
    }
  };
}
function sigstoreVerifier(tufCachePath) {
  let verifier;
  return async (bundle) => {
    const pending = verifier ??= import("sigstore").then(({ createVerifier }) => createVerifier({ tufCachePath })).catch((error) => {
      verifier = void 0;
      throw new ProvenanceUnavailableError(error);
    });
    const { identity } = (await pending).verify(bundle);
    if (!identity) throw new Error("the bundle has no certificate identity");
    return identity;
  };
}

// src/lib/self-update.ts
var HOUR_MS = 60 * 60 * 1e3;
var DAY_MS2 = 24 * HOUR_MS;
var SOAK_MS = 6 * HOUR_MS;
var SPAWN_CLAIM_MS = 15 * 60 * 1e3;
var MIN_TARGET_VERSION = "1.10.0";
var MIN_BUN_VERSION = "1.4.0";
function runtimeRefusal(deps) {
  if (deps.bunVersion === void 0 || (compareVersionStrings(deps.bunVersion, MIN_BUN_VERSION) ?? -1) >= 0) return null;
  return { status: "refused", reason: "UNSUPPORTED_RUNTIME", from: current(deps), detail: `Bun ${deps.bunVersion}` };
}
var UpdateStop = class extends Error {
  constructor(result) {
    super(result.status);
    this.result = result;
  }
};
function channelOf(version) {
  return /^[^-+]+-([0-9A-Za-z-]+)/.exec(version)?.[1] ?? "latest";
}
function readJson(file) {
  try {
    return JSON.parse(readFileSync3(file, "utf8"));
  } catch {
    return void 0;
  }
}
function readState(root) {
  const value = readJson(join2(root, "auto-update.json"));
  if (!value || typeof value !== "object") return {};
  const state = {};
  if ("pending" in value && isVersion(value.pending)) state.pending = value.pending;
  if ("soak" in value && value.soak && typeof value.soak === "object") {
    const soak = value.soak;
    if ("channel" in soak && typeof soak.channel === "string" && "version" in soak && isVersion(soak.version) && "firstSeen" in soak && typeof soak.firstSeen === "number" && Number.isFinite(soak.firstSeen)) {
      state.soak = { channel: soak.channel, version: soak.version, firstSeen: soak.firstSeen };
    }
  }
  return state;
}
function writeState(root, state) {
  writeFileAtomic(join2(root, "auto-update.json"), `${JSON.stringify(state)}
`);
}
function courierRunning(deps, version) {
  return liveLeases(deps.root, deps.alive ?? processAlive).some((lease) => lease.courier && lease.version === version);
}
function current(deps) {
  return activeVersion(deps.root, deps.base.packageDir, deps.base.version).version;
}
function livePointer(deps) {
  const pointer = readPointer(deps.root);
  return pointer && pointer.base === deps.base.version && current(deps) === pointer.version ? pointer : null;
}
async function prepareVersion(deps, version, from) {
  if (version === deps.base.version || isVerified(deps.root, version)) return [];
  const refused = (error) => new UpdateStop(error instanceof VerificationError ? { status: "refused", reason: error.code, from, to: version, detail: error.message } : { status: "refused", reason: /\b404\b/.test(String(error.message)) ? "VERSION_NOT_FOUND" : "REGISTRY_UNAVAILABLE", from, to: version });
  let manifest;
  let shrinkwrap;
  try {
    manifest = await verifyCliRelease(deps.registry, deps.verifyBundle, version);
    shrinkwrap = await releaseShrinkwrap(deps.registry, manifest);
  } catch (error) {
    throw refused(error);
  }
  if (!shrinkwrap) throw new UpdateStop({ status: "refused", reason: "TARGET_TOO_OLD", from, to: version, detail: "the release has no npm-shrinkwrap.json" });
  mkdirSync(deps.root, { recursive: true, mode: 448 });
  const staging = join2(deps.root, `.staging-${version}-${process.pid}-${Math.random().toString(36).slice(2)}`);
  const failed = (reason, detail) => new UpdateStop({ status: "failed-rolled-back", reason, from, to: version, current: from, ...detail ? { detail } : {} });
  const npmStep = async (step) => {
    try {
      await step();
    } catch (error) {
      if (error.code === "ENOENT") throw new UpdateStop({ status: "refused", reason: "NPM_NOT_FOUND", from, to: version });
      throw failed("INSTALL_FAILED", error.message);
    }
  };
  try {
    mkdirSync(staging, { mode: 448 });
    await npmStep(() => deps.resolve(staging, version));
    const lockfile = readJson(join2(staging, "package-lock.json"));
    let unattested;
    try {
      const locked = lockedPackages(lockfile);
      checkResolvedAgainstShrinkwrap(locked, shrinkwrap, manifest);
      unattested = await verifyStagedTree(deps.registry, deps.verifyBundle, locked, manifest);
    } catch (error) {
      throw refused(error);
    }
    for (const id of unattested) deps.log(`${id} has no provenance attestation; its registry signature verified`);
    await npmStep(() => deps.install(staging));
    const mismatch = installedTreeMismatch(staging, lockfile);
    if (mismatch) throw failed("INSTALL_FAILED", mismatch);
    const packageDir = join2(staging, "node_modules", "@tinycloud", "cli");
    if (!existsSync(join2(packageDir, "dist", "launcher.js"))) throw new UpdateStop({ status: "refused", reason: "TARGET_TOO_OLD", from, to: version });
    const smoke = await deps.run(join2(packageDir, "bin", "tinycloud"), ["--version"]);
    if (smoke.code !== 0 || smoke.stdout.trim() !== version) throw failed("SMOKE_FAILED", `staged --version printed ${JSON.stringify(smoke.stdout.trim())}`);
    const courier = await deps.run(join2(packageDir, "bin", "tinycloud"), ["courier", "--version"]);
    if (courier.code !== 0) throw failed("SMOKE_FAILED", `staged courier --version exited ${courier.code}`);
    const command = await deps.run(join2(packageDir, "bin", "tinycloud"), ["profile", "--help"]);
    if (command.code !== 0) throw failed("SMOKE_FAILED", `staged profile --help exited ${command.code}`);
    markVerified(staging, version, manifest.dist.integrity);
    const final = join2(deps.root, version);
    if (!holdsLock(deps)) throw new UpdateStop({ status: "refused", reason: "LOCKED", from, to: version });
    if (existsSync(final)) discard(deps.root, final);
    renameSync(staging, final);
    return unattested;
  } finally {
    rmSync(staging, { recursive: true, force: true });
  }
}
function installedTreeMismatch(directory, lockfile) {
  const locked = lockfile?.packages ?? {};
  const hidden = readJson(join2(directory, "node_modules", ".package-lock.json"));
  const installed = hidden && typeof hidden === "object" && "packages" in hidden && hidden.packages && typeof hidden.packages === "object" ? Object.keys(hidden.packages) : null;
  if (!installed) return "npm left no record of the install";
  const extra = installed.filter((path) => !(path in locked) || locked[path]?.dev === true);
  if (extra.length > 0) return `installed ${extra[0]}, which the verified lockfile doesn't hold`;
  for (const [path, entry] of Object.entries(locked)) {
    if (path === "" || entry.dev === true || entry.inBundle === true) continue;
    const name = typeof entry.name === "string" ? entry.name : path.slice(path.lastIndexOf("node_modules/") + "node_modules/".length);
    const manifest = readJson(join2(directory, path, "package.json"));
    if (manifest === void 0 && entry.optional === true && !installed.includes(path)) continue;
    const got = manifest && typeof manifest === "object" && "name" in manifest && "version" in manifest ? `${String(manifest.name)}@${String(manifest.version)}` : "nothing";
    if (got !== `${name}@${String(entry.version)}`) return `${path} holds ${got}, not the verified ${name}@${String(entry.version)}`;
  }
  return null;
}
function discard(root, directory) {
  const trash = join2(root, `.trash-${process.pid}-${Math.random().toString(36).slice(2)}`);
  renameSync(directory, trash);
  rmSync(trash, { recursive: true, force: true });
}
async function switchTo(deps, version, flags) {
  const from = current(deps);
  const before = readPointer(deps.root);
  const floor = flags.auto ? livePointer(deps)?.floor : version;
  const failure = (detail) => restore(deps, before, from, version, detail);
  if (!holdsLock(deps)) return { status: "refused", reason: "LOCKED", from, to: version };
  try {
    writePointer(deps.root, { version, base: deps.base.version, ...flags, ...from !== version ? { previous: from } : before?.previous ? { previous: before.previous } : {}, ...floor ? { floor } : {} });
  } catch (error) {
    return failure(error.message);
  }
  const check = await deps.run(deps.base.bin, ["--version"]);
  if (check.code !== 0 || check.stdout.trim() !== version) return failure(`tinycloud --version printed ${JSON.stringify(check.stdout.trim())}`);
  return { status: "ok", from, to: version, changed: from !== version };
}
async function restore(deps, before, from, to, detail) {
  try {
    if (!holdsLock(deps)) return { status: "failed-not-rolled-back", reason: "SWITCH_FAILED", from, to, detail };
    if (before) writePointer(deps.root, before);
    else removePointer(deps.root);
    const check = await deps.run(deps.base.bin, ["--version"]);
    if (check.code === 0 && check.stdout.trim() === from) return { status: "failed-rolled-back", reason: "SWITCH_FAILED", from, to, current: from, detail };
  } catch {
  }
  return { status: "failed-not-rolled-back", reason: "SWITCH_FAILED", from, to, detail };
}
function prune(deps) {
  if (!holdsLock(deps)) return;
  const pointer = readPointer(deps.root);
  const keep = /* @__PURE__ */ new Set([deps.base.version, current(deps), pointer?.version, pointer?.previous, readState(deps.root).pending]);
  for (const lease of liveLeases(deps.root, deps.alive ?? processAlive)) keep.add(lease.version);
  for (const version of installedVersions(deps.root)) {
    if (!keep.has(version)) discard(deps.root, join2(deps.root, version));
  }
  let entries = [];
  try {
    entries = readdirSync(deps.root);
  } catch {
  }
  for (const leftover of entries) {
    if (leftover.startsWith(".staging-") || leftover.startsWith(".trash-")) rmSync(join2(deps.root, leftover), { recursive: true, force: true });
  }
}
async function withLock(deps, locked, busy) {
  mkdirSync(deps.root, { recursive: true, mode: 448 });
  const lock = acquireInstallLock(deps.root, deps.alive ? { alive: deps.alive } : {});
  if (!lock) return busy();
  try {
    return await locked({ ...deps, lock });
  } finally {
    lock.release();
  }
}
function holdsLock(deps) {
  return deps.lock === void 0 || deps.lock.valid();
}
async function recoverFromUnexpected(deps, before, from, to, error) {
  if (to === void 0 || JSON.stringify(readPointer(deps.root)) === JSON.stringify(before)) throw error;
  return restore(deps, before, from, to, error instanceof Error ? error.message : String(error));
}
async function runManualUpgrade(deps, options) {
  const from = current(deps);
  const unsupported = runtimeRefusal(deps);
  if (unsupported) return unsupported;
  if (options.installKind !== "npm-global" && options.installKind !== "bun-global") return { status: "refused", reason: "UNSUPPORTED_INSTALL", from };
  if (options.to !== void 0 && !isVersion(options.to)) return { status: "refused", reason: "INVALID_VERSION", from, to: options.to };
  if (options.to !== void 0 && (compareVersionStrings(options.to, MIN_TARGET_VERSION) ?? -1) < 0) {
    return { status: "refused", reason: "TARGET_TOO_OLD", from, to: options.to };
  }
  return withLock(deps, async (locked) => {
    const before = readPointer(locked.root);
    const attempt = {};
    try {
      return await manualLocked(locked, options, from, attempt);
    } catch (error) {
      if (error instanceof UpdateStop) return error.result;
      return recoverFromUnexpected(locked, before, from, attempt.to, error);
    }
  }, () => ({ status: "refused", reason: "LOCKED", from }));
}
async function manualLocked(deps, options, from, attempt) {
  const pointer = livePointer(deps);
  let target = options.to;
  if (target === void 0) {
    let tags;
    try {
      tags = await deps.registry.distTags();
    } catch {
      return { status: "refused", reason: "REGISTRY_UNAVAILABLE", from };
    }
    const channel = channelOf(from);
    const tag = tags[channel];
    if (!isVersion(tag) || selectUpdateVersion(from, { [channel]: tag }) !== tag) {
      if (pointer?.pinned && holdsLock(deps)) writePointer(deps.root, { ...pointer, pinned: false });
      return { status: "ok", from, to: from, changed: false };
    }
    target = tag;
  }
  if (target === from) {
    if (options.to !== void 0 && holdsLock(deps)) writePointer(deps.root, { version: from, base: deps.base.version, auto: false, pinned: true, ...pointer?.previous ? { previous: pointer.previous } : {}, floor: from });
    return { status: "ok", from, to: from, changed: false };
  }
  if (options.confirm && !await options.confirm(from, target)) return { status: "refused", reason: "DECLINED", from, to: target };
  attempt.to = target;
  const unattested = await prepareVersion(deps, target, from);
  if (courierRunning(deps, from)) return { status: "refused", reason: "COURIER_RUNNING", from, to: target };
  const result = await switchTo(deps, target, { auto: false, pinned: options.to !== void 0 });
  if (result.status === "ok") {
    writeState(deps.root, {});
    rmSync(join2(deps.root, LAST_SWITCH_FILE), { force: true });
    prune(deps);
    return unattested.length > 0 ? { ...result, unattested } : result;
  }
  return result;
}
var LAST_SWITCH_FILE = "last-switch.json";
function appendUpdateLog(root, line, now = /* @__PURE__ */ new Date()) {
  const file = join2(root, "auto-update.log");
  try {
    mkdirSync(root, { recursive: true, mode: 448 });
    if (existsSync(file) && statSync2(file).size > 256 * 1024) truncateSync(file, 0);
    appendFileSync(file, `${now.toISOString()} ${line}
`, { mode: 384 });
  } catch {
  }
}
function runProcess(command, args, options) {
  return new Promise((done, reject) => {
    const child = spawn2(command, args, { env: options.env, cwd: options.cwd, shell: false, stdio: ["ignore", "pipe", "pipe"], timeout: options.timeoutMs });
    let stdout = "";
    let stderr = "";
    child.stdout.on("data", (chunk) => {
      stdout += chunk;
    });
    child.stderr.on("data", (chunk) => {
      stderr = (stderr + chunk).slice(-4096);
    });
    child.on("error", reject);
    child.on("close", (code) => done({ code, stdout, stderr }));
  });
}
function runNpm(args, cwd, timeoutMs, env = process.env) {
  const npm = resolveNpm(env);
  if (!npm) return Promise.reject(Object.assign(new Error("npm not found"), { code: "ENOENT" }));
  return runProcess(npm.command, [...npm.args, ...args], { env, cwd, timeoutMs });
}
function systemGlobalRoots(env = process.env) {
  return {
    async npm() {
      try {
        const result = await runNpm(["root", "-g"], homedir2(), 3e4, env);
        return result.code === 0 && result.stdout.trim() ? result.stdout.trim() : null;
      } catch {
        return null;
      }
    },
    bun: () => bunGlobalModules(env)
  };
}
function defaultUpdater(install, log, fetchedTags) {
  const { root, ...base } = install;
  const deps = productionDeps(root, base, npmRegistry(), sigstoreVerifier(join2(root, ".tuf")), log, fetchedTags);
  return process.versions.bun !== void 0 ? { ...deps, bunVersion: process.versions.bun } : deps;
}
function stringEntries(value) {
  if (!value || typeof value !== "object") return void 0;
  return Object.fromEntries(Object.entries(value).filter((entry) => typeof entry[1] === "string"));
}
function productionDeps(root, base, registry, verifyBundle, log, fetchedTags) {
  return {
    root,
    base,
    now: Date.now,
    registry: {
      manifest: (name, version) => registry.manifest(name, version),
      attestations: (name, version) => registry.attestations(name, version),
      keys: () => registry.keys(),
      publishedAt: (name, version) => registry.publishedAt(name, version),
      tarball: (name, version) => registry.tarball(name, version),
      async distTags() {
        if (fetchedTags) return fetchedTags;
        const response = await fetch(`${REGISTRY}/-/package/${packageUrlPath(CLI_PACKAGE)}/dist-tags`, { signal: AbortSignal.timeout(3e4) });
        if (!response.ok) throw new Error(`dist-tags returned ${response.status}`);
        const tags = stringEntries(await response.json());
        if (!tags) throw new Error("dist-tags unreadable");
        return tags;
      }
    },
    verifyBundle,
    async resolve(directory, version) {
      writeFileAtomic(join2(directory, "package.json"), `${JSON.stringify({ private: true, dependencies: { [CLI_PACKAGE]: version } })}
`);
      const result = await runNpm([
        "install",
        "--package-lock-only",
        "--ignore-scripts",
        "--no-audit",
        "--no-fund",
        "--registry",
        `${REGISTRY}/`
      ], directory, 5 * 60 * 1e3);
      if (result.code !== 0) throw new Error(`npm install --package-lock-only exited ${result.code}: ${result.stderr.trim().split("\n").slice(-3).join(" ")}`);
    },
    async install(directory) {
      const result = await runNpm(["ci", "--ignore-scripts", "--no-audit", "--no-fund", "--registry", `${REGISTRY}/`], directory, 15 * 60 * 1e3);
      if (result.code !== 0) throw new Error(`npm ci exited ${result.code}: ${result.stderr.trim().split("\n").slice(-3).join(" ")}`);
    },
    async run(bin, args) {
      const { code, stdout } = await runProcess(process.execPath, [bin, ...args], { env: { ...process.env, TC_NO_AUTO_UPDATE: "1" }, cwd: dirname2(bin), timeoutMs: 12e4 });
      return { code, stdout };
    },
    log
  };
}

// src/commands/upgrade.ts
var EXIT_FOR_STATUS = {
  ok: ExitCode.SUCCESS,
  refused: ExitCode.UPGRADE_REFUSED,
  "failed-rolled-back": ExitCode.UPGRADE_FAILED_ROLLED_BACK,
  "failed-not-rolled-back": ExitCode.UPGRADE_FAILED_NOT_ROLLED_BACK
};
function manualCommand(kind, version) {
  const spec = `${CLI_PACKAGE}@${version}`;
  if (kind === "npx") return `npx ${spec}`;
  if (kind === "project") return `npm install ${spec}`;
  return `npm install -g ${spec}`;
}
var FAILURE_PHRASE = {
  INSTALL_FAILED: "the install failed",
  SMOKE_FAILED: "the new version didn't start",
  SWITCH_FAILED: "the switch failed"
};
function resultLines(result, extra) {
  switch (result.status) {
    case "ok":
      if (!result.changed) return [`TinyCloud CLI ${result.from} is the newest version on the ${channelOf(result.from)} channel.`];
      return [
        `Updated TinyCloud CLI from ${result.from} to ${result.to}. Your next ${CLI_NAME} command uses ${result.to}.`,
        "Next steps:",
        `  Run one normal command for each profile, for example: ${CLI_NAME} --profile <name> auth caps`,
        `  Restart any running Courier (${CLI_NAME} courier watch, ${CLI_NAME} courier broker): it keeps the old version until it restarts.`
      ];
    case "refused":
      return [refusalLine(result, extra.manualCommand)];
    case "failed-rolled-back":
      return [`The update to ${result.to} failed (${FAILURE_PHRASE[result.reason]}). You're on ${result.current}.`];
    case "failed-not-rolled-back":
      return [
        `The update to ${result.to} failed (${FAILURE_PHRASE[result.reason]}) and the previous version couldn't be restored.`,
        `To go back to the version npm installed, run: ${extra.recoveryCommand}`
      ];
  }
}
function refusalLine(result, manual) {
  const to = result.to ?? "the new version";
  switch (result.reason) {
    case "UNSUPPORTED_INSTALL":
      return `This TinyCloud CLI wasn't installed globally with npm or bun, so ${CLI_NAME} upgrade can't update it. Update it with: ${manual}`;
    case "NEEDS_YES":
      return `${CLI_NAME} upgrade needs --yes when it doesn't run in a terminal or when CI is set to anything but false or 0.`;
    case "DECLINED":
      return "Nothing was changed.";
    case "LOCKED":
      return "Another TinyCloud CLI update is running. Retry in a few minutes.";
    case "NPM_NOT_FOUND":
      return `${CLI_NAME} upgrade needs npm to download and verify ${to}, and npm isn't on your PATH.`;
    case "INVALID_VERSION":
      return `${to} isn't a version number (for example ${MIN_TARGET_VERSION}).`;
    case "VERSION_NOT_FOUND":
      return `TinyCloud CLI ${to} isn't on npm.`;
    case "TARGET_TOO_OLD":
      return `${CLI_NAME} upgrade can't install versions before ${MIN_TARGET_VERSION}. To install ${to} anyway, run: npm install -g ${CLI_PACKAGE}@${to}`;
    case "REGISTRY_UNAVAILABLE":
      return "Couldn't reach the npm registry. Retry in a few minutes.";
    case "COURIER_RUNNING":
      return `Courier is running, so ${to} was downloaded and verified but not switched on. Stop Courier, rerun ${CLI_NAME} upgrade, then start Courier.`;
    // Monica (TC-4276, 21:06Z), verbatim; detail is "Bun <version>".
    case "UNSUPPORTED_RUNTIME":
      return `TinyCloud CLI can't verify updates under ${result.detail}; it needs Node or Bun 1.4 or newer. Nothing was installed. Run ${CLI_NAME} with Node (without \`bun --bun\`).`;
    case "PROVENANCE_MISSING":
      return `TinyCloud CLI ${to} has no provenance record, so it can't be verified and wasn't installed.`;
    case "PROVENANCE_INVALID":
      return `TinyCloud CLI ${to} failed the provenance check, so it wasn't installed.`;
    case "SIGNATURE_INVALID":
      return `A package in TinyCloud CLI ${to} failed npm's signature check, so it wasn't installed.`;
    case "PROVENANCE_UNAVAILABLE":
      return `Couldn't reach the provenance service to verify TinyCloud CLI ${to}, so nothing was installed. Check your network and retry in a few minutes.`;
    case "DEPENDENCY_NOT_FROM_REGISTRY":
      return `TinyCloud CLI ${to} depends on a package that isn't from the npm registry, so it can't be verified and nothing was installed.`;
  }
}
async function confirmInTerminal(from, to) {
  const prompt = createInterface({ input: process.stdin, output: process.stderr });
  try {
    return /^y(es)?$/i.test((await prompt.question(`Update TinyCloud CLI from ${from} to ${to}? [y/N] `)).trim());
  } finally {
    prompt.close();
  }
}
function confirmation(yes, stdinIsTTY, env) {
  if (yes) return "skip";
  return stdinIsTTY && isAutoUpdateEnabled({ CI: env.CI }) ? "ask" : "refuse";
}
function registerUpgradeCommand(program) {
  program.command("upgrade").description("Update the TinyCloud CLI to a newer verified version").option("--to <version>", "Switch to this exact version; automatic updates pause until a plain upgrade").option("-y, --yes", "Don't ask before switching (needed outside a terminal)").action(async (options) => {
    const json = shouldOutputJson();
    const base = baseInstall();
    const guessedKind = detectInstallKind(base.packageDir, process.cwd(), homedir3());
    const verifiedKind = await verifyInstallKind(base.packageDir, systemGlobalRoots());
    if (verifiedKind) recordInstallKind(base.root, base.packageDir, base.version, verifiedKind);
    const deps = defaultUpdater(base, (line) => appendUpdateLog(base.root, line));
    const mode = confirmation(options.yes === true, Boolean(process.stdin.isTTY), process.env);
    let result;
    const unsupported = runtimeRefusal(deps);
    if (unsupported) {
      result = unsupported;
    } else if (mode === "refuse" && verifiedKind) {
      result = { status: "refused", reason: "NEEDS_YES", from: deps.base.version };
    } else {
      if (!json) process.stderr.write(theme.muted("Checking for a verified update\u2026") + "\n");
      result = await runManualUpgrade(deps, {
        installKind: verifiedKind ?? "unknown",
        ...options.to !== void 0 ? { to: options.to } : {},
        ...mode === "ask" ? { confirm: confirmInTerminal } : {}
      });
    }
    const extra = {};
    if (result.status === "refused" && result.reason === "UNSUPPORTED_INSTALL") {
      const channel = channelOf(result.from);
      const target = options.to ?? (await deps.registry.distTags().catch(() => ({})))[channel] ?? channel;
      extra.manualCommand = manualCommand(guessedKind, target);
    }
    if (result.status === "failed-not-rolled-back") extra.recoveryCommand = `rm "${join3(base.root, "current.json")}"`;
    if (json) {
      outputJson({ ...result, ...extra });
    } else {
      const lines = resultLines(result, extra);
      const write = result.status === "ok" ? (line) => process.stdout.write(`${line}
`) : (line) => process.stderr.write(`${line}
`);
      for (const line of lines) write(line);
    }
    process.exitCode = EXIT_FOR_STATUS[result.status];
  });
}
export {
  confirmation,
  manualCommand,
  registerUpgradeCommand,
  resultLines
};
//# sourceMappingURL=upgrade-AKAQPUUB.js.map