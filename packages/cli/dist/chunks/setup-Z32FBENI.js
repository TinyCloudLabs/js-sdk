import {
  publishSpacesToRegistry
} from "./chunk-BTGBVHJF.js";
import {
  DEFAULT_LINK_DAYS,
  MAX_LINK_DAYS,
  MIN_LINK_DAYS,
  NODE_ARTIFACT_MAX_BYTES,
  NODE_BINARY_MAX_BYTES,
  NODE_BINARY_NAME,
  NODE_SERVICE_DEFAULT_HOST,
  NODE_SERVICE_DEFAULT_PORT,
  enableRemoteAccess,
  ensureLocalNodeDirs,
  ensureNodeSecretEnv,
  findNodeBinary,
  installLocalNodeService,
  loadNodeRelease,
  nodeArchiveMemberCandidates,
  nodeArchiveRoot,
  normalizeRemoteProvider,
  readLocalNodeState,
  resolveLocalNodePaths,
  resolveNodeTarget,
  validateLinkDays,
  validateLocalPort,
  waitForNodeReady,
  writeLocalNodeState,
  writeNodeConfig
} from "./chunk-S3KZJMH6.js";
import "./chunk-LUWLI6RU.js";
import "./chunk-HZQOPFYJ.js";
import "./chunk-QM6N4F2M.js";
import "./chunk-HSFUJ7DM.js";
import "./chunk-DPEB6NTC.js";
import "./chunk-CW7E22B3.js";
import "./chunk-ZCNPPHH7.js";
import "./chunk-TG5UCNGZ.js";
import {
  ProfileManager,
  resolveProfilePosture
} from "./chunk-FR4VQNIF.js";
import {
  CLIError,
  handleError
} from "./chunk-CGKZ3QXJ.js";
import {
  DEFAULT_CHAIN_ID,
  DEFAULT_PROFILE,
  ExitCode,
  formatField,
  outputJson,
  shouldOutputJson,
  theme
} from "./chunk-QMWSDNPC.js";
import "./chunk-W7NC74ZX.js";

// src/commands/setup.ts
import { createInterface } from "readline/promises";

// src/lib/node-fetch.ts
import { createHash } from "crypto";
import { spawn } from "child_process";
import { once } from "events";
import { accessSync, constants, createReadStream, statSync } from "fs";
import { chmod, mkdir, mkdtemp, open, rename, rm } from "fs/promises";
import { tmpdir } from "os";
import { dirname, isAbsolute, join } from "path";
import { createGunzip } from "zlib";
var NODE_DOWNLOAD_HOSTS = [
  "github.com",
  "release-assets.githubusercontent.com",
  "objects.githubusercontent.com"
];
var MAX_REDIRECTS = 5;
var DEFAULT_IDLE_TIMEOUT_MS = 3e4;
var MAX_UNPACKED_BYTES = 512 * 1024 * 1024;
var MAX_BINARY_BYTES = NODE_BINARY_MAX_BYTES;
var MAX_METADATA_BYTES = 64 * 1024;
var TAR_BLOCK = 512;
var SHA256_RE = /^[0-9a-f]{64}$/;
var XZ_LOCATIONS = ["/usr/bin/xz", "/bin/xz", "/usr/local/bin/xz", "/opt/homebrew/bin/xz"];
var downloadError = (code, message) => new CLIError(code, message, ExitCode.NETWORK_ERROR);
var unsafeArchive = (message) => new CLIError("NODE_ARCHIVE_UNSAFE", `Refusing node archive: ${message}`, ExitCode.ERROR);
var invalidArchive = (message) => new CLIError("NODE_ARCHIVE_INVALID", `Invalid node archive: ${message}`, ExitCode.ERROR);
async function writeFully(handle, data) {
  let offset = 0;
  while (offset < data.length) {
    const { bytesWritten } = await handle.write(data, offset, data.length - offset);
    if (bytesWritten <= 0) {
      throw new CLIError("NODE_WRITE_FAILED", "Could not write the node download to disk: no progress (disk full?)", ExitCode.ERROR);
    }
    offset += bytesWritten;
  }
}
async function sha256File(path) {
  const hash = createHash("sha256");
  let size = 0;
  for await (const chunk of createReadStream(path)) {
    hash.update(chunk);
    size += chunk.length;
  }
  return { sha256: hash.digest("hex"), size };
}
function resolveXz(explicit, candidates = XZ_LOCATIONS) {
  if (explicit !== void 0) {
    if (!isAbsolute(explicit)) {
      throw new CLIError("NODE_UNPACK_TOOL_REJECTED", "The xz path must be absolute; PATH is never searched", ExitCode.ERROR);
    }
    return explicit;
  }
  for (const candidate of candidates) {
    if (!isAbsolute(candidate)) continue;
    try {
      const info = statSync(candidate);
      if (!info.isFile() || (info.mode & 2) !== 0) continue;
      accessSync(candidate, constants.X_OK);
      return candidate;
    } catch {
    }
  }
  throw new CLIError(
    "NODE_UNPACK_TOOL_MISSING",
    `Unpacking the node archive needs xz at one of ${candidates.join(", ")} (install xz-utils or xz)`,
    ExitCode.ERROR
  );
}
function checkDownloadUrl(raw) {
  let url;
  try {
    url = new URL(raw);
  } catch {
    throw new CLIError("NODE_DOWNLOAD_URL_REJECTED", "Refusing node download: not a valid URL", ExitCode.ERROR);
  }
  if (url.protocol !== "https:" || !NODE_DOWNLOAD_HOSTS.includes(url.hostname) || url.username !== "" || url.password !== "" || url.port !== "" && url.port !== "443") {
    throw new CLIError(
      "NODE_DOWNLOAD_URL_REJECTED",
      `Refusing node download from ${url.protocol}//${url.host}: only https://${NODE_DOWNLOAD_HOSTS.join(" and https://")} are allowed`,
      ExitCode.ERROR
    );
  }
  return url;
}
function checkArtifact(artifact) {
  const { pathname } = checkDownloadUrl(artifact.url);
  if (!SHA256_RE.test(artifact.sha256)) {
    throw new CLIError("NODE_RELEASE_INVALID", "Node artifact sha256 must be 64 lowercase hex characters", ExitCode.ERROR);
  }
  if (!Number.isSafeInteger(artifact.size) || artifact.size < 1 || artifact.size > NODE_ARTIFACT_MAX_BYTES) {
    throw new CLIError("NODE_RELEASE_INVALID", `Node artifact size must be between 1 and ${NODE_ARTIFACT_MAX_BYTES} bytes`, ExitCode.ERROR);
  }
  if (pathname.endsWith(".tar.xz")) return "xz";
  if (pathname.endsWith(".tar.gz")) return "gz";
  throw new CLIError("NODE_RELEASE_INVALID", "Node artifact must be a .tar.xz or .tar.gz archive", ExitCode.ERROR);
}
async function downloadArchive(artifact, file, fetchImpl, idleTimeoutMs, signal) {
  const controller = new AbortController();
  let timer;
  const touch = () => {
    clearTimeout(timer);
    timer = setTimeout(
      () => controller.abort(downloadError("NODE_DOWNLOAD_TIMEOUT", `Node download stalled for ${idleTimeoutMs / 1e3}s`)),
      idleTimeoutMs
    );
  };
  const onAbort = () => controller.abort(signal?.reason);
  if (signal?.aborted) onAbort();
  else signal?.addEventListener("abort", onAbort, { once: true });
  try {
    touch();
    let url = checkDownloadUrl(artifact.url);
    let response;
    for (let hop = 0; hop <= MAX_REDIRECTS; hop++) {
      const current = await fetchImpl(url.href, {
        redirect: "manual",
        signal: controller.signal,
        headers: { accept: "application/octet-stream", "accept-encoding": "identity", "user-agent": "tinycloud-cli" }
      });
      if (![301, 302, 303, 307, 308].includes(current.status)) {
        response = current;
        break;
      }
      await current.body?.cancel();
      const location = current.headers.get("location");
      if (!location) throw downloadError("NODE_DOWNLOAD_FAILED", `Node download redirected from ${url.host} without a location`);
      url = checkDownloadUrl(new URL(location, url).href);
      touch();
    }
    if (!response) throw downloadError("NODE_DOWNLOAD_FAILED", `Node download redirected more than ${MAX_REDIRECTS} times`);
    if (response.status !== 200 || !response.body) {
      await response.body?.cancel();
      throw downloadError("NODE_DOWNLOAD_FAILED", `Node download from ${url.host} failed with HTTP ${response.status}`);
    }
    const encoding = response.headers.get("content-encoding");
    if (encoding && encoding.toLowerCase() !== "identity") {
      await response.body.cancel();
      throw downloadError("NODE_DOWNLOAD_FAILED", `Node download used unexpected content-encoding ${encoding}`);
    }
    const declared = response.headers.get("content-length");
    if (declared !== null && Number(declared) !== artifact.size) {
      await response.body.cancel();
      throw downloadError(
        Number(declared) > artifact.size ? "NODE_DOWNLOAD_TOO_LARGE" : "NODE_DOWNLOAD_FAILED",
        `Node download declares ${declared} bytes; the pin expects ${artifact.size}`
      );
    }
    const hash = createHash("sha256");
    let received = 0;
    const out = await open(file, "wx", 384);
    try {
      const reader = response.body.getReader();
      for (; ; ) {
        const { done, value } = await reader.read();
        if (done) break;
        touch();
        received += value.byteLength;
        if (received > artifact.size) {
          await reader.cancel();
          throw downloadError("NODE_DOWNLOAD_TOO_LARGE", `Node download exceeds the pinned size of ${artifact.size} bytes`);
        }
        hash.update(value);
        await writeFully(out, value);
      }
      await out.sync();
      if ((await out.stat()).size !== received) {
        throw new CLIError("NODE_WRITE_FAILED", "The node download was not written to disk completely", ExitCode.ERROR);
      }
    } finally {
      await out.close();
    }
    if (received !== artifact.size) {
      throw downloadError("NODE_DOWNLOAD_FAILED", `Node download was truncated: received ${received} of ${artifact.size} bytes`);
    }
    const actual = hash.digest("hex");
    if (actual !== artifact.sha256) {
      throw new CLIError(
        "NODE_ARTIFACT_INTEGRITY",
        `Node archive SHA-256 does not match the pin in this CLI (expected ${artifact.sha256}, got ${actual}); nothing was installed`,
        ExitCode.ERROR
      );
    }
  } catch (error) {
    if (error instanceof CLIError) throw error;
    const reason = (error instanceof Error ? error.message : String(error)).replace(/\S+:\/\/\S+/g, "<url>");
    throw downloadError("NODE_DOWNLOAD_FAILED", `Node download failed: ${reason}`);
  } finally {
    clearTimeout(timer);
    signal?.removeEventListener("abort", onAbort);
  }
}
async function* xzChunks(file, xzPath) {
  const child = spawn(xzPath, ["-d", "-c"], {
    stdio: ["pipe", "pipe", "pipe"],
    env: { LC_ALL: "C" }
  });
  const closed = once(child, "close");
  closed.catch(() => {
  });
  child.stdin.on("error", () => {
  });
  let stderr = "";
  child.stderr.on("data", (data) => {
    if (stderr.length < 512) stderr += data.toString("utf8", 0, 512);
  });
  createReadStream(file).on("error", () => child.kill("SIGKILL")).pipe(child.stdin);
  let streamError;
  let outputEnded = false;
  try {
    for await (const chunk of child.stdout) yield chunk;
    outputEnded = true;
  } catch (error) {
    streamError = error;
  } finally {
    if (!outputEnded && child.exitCode === null && child.signalCode === null) child.kill("SIGKILL");
  }
  let code;
  try {
    [code] = await closed;
  } catch (error) {
    if (error instanceof Error && "code" in error && error.code === "ENOENT") {
      throw new CLIError(
        "NODE_UNPACK_TOOL_MISSING",
        `Unpacking the node archive needs \`${xzPath}\` (install xz-utils or xz)`,
        ExitCode.ERROR
      );
    }
    throw error;
  }
  if (code !== 0 || streamError) {
    throw invalidArchive(`xz could not decompress it (${stderr.trim() || `exit ${code}`})`);
  }
}
async function* gzipChunks(file) {
  const gunzip = createGunzip();
  createReadStream(file).on("error", (error) => gunzip.destroy(error)).pipe(gunzip);
  try {
    for await (const chunk of gunzip) yield chunk;
  } catch (error) {
    throw invalidArchive(`gzip could not decompress it (${error instanceof Error ? error.message : String(error)})`);
  }
}
var ByteReader = class {
  iterator;
  chunks = [];
  buffered = 0;
  total = 0;
  constructor(source) {
    this.iterator = source[Symbol.asyncIterator]();
  }
  async fill(n) {
    while (this.buffered < n) {
      const { done, value } = await this.iterator.next();
      if (done) return false;
      this.total += value.length;
      if (this.total > MAX_UNPACKED_BYTES) throw unsafeArchive(`it expands beyond ${MAX_UNPACKED_BYTES} bytes`);
      this.chunks.push(value);
      this.buffered += value.length;
    }
    return true;
  }
  shift(max) {
    const first = this.chunks[0];
    let piece = first;
    if (first.length > max) {
      piece = first.subarray(0, max);
      this.chunks[0] = first.subarray(max);
    } else {
      this.chunks.shift();
    }
    this.buffered -= piece.length;
    return piece;
  }
  /** Exactly `n` bytes, or `null` if the stream ended before any byte of them. */
  async read(n) {
    if (!await this.fill(n)) {
      if (this.buffered === 0) return null;
      throw invalidArchive("it ends in the middle of an entry");
    }
    const parts = [];
    for (let left = n; left > 0; ) {
      const piece = this.shift(left);
      parts.push(piece);
      left -= piece.length;
    }
    return Buffer.concat(parts);
  }
  /** The next `n` bytes in pieces, without holding them all. */
  async *stream(n) {
    for (let left = n; left > 0; ) {
      if (!await this.fill(1)) throw invalidArchive("it ends in the middle of an entry");
      const piece = this.shift(left);
      left -= piece.length;
      yield piece;
    }
  }
  async skip(n) {
    for await (const _ of this.stream(n)) void _;
  }
  /** Consume the rest so the decompressor can finish (and the size cap applies). */
  async drain() {
    while (await this.fill(this.buffered + 1)) {
      this.chunks = [];
      this.buffered = 0;
    }
  }
};
function cString(buf) {
  const end = buf.indexOf(0);
  return buf.toString("utf8", 0, end === -1 ? buf.length : end);
}
function octal(buf, field) {
  if (buf[0] & 128) throw invalidArchive(`${field} uses an unsupported binary encoding`);
  const text = cString(buf).trim();
  if (!/^[0-7]+$/.test(text)) throw invalidArchive(`${field} is not an octal number`);
  return Number.parseInt(text, 8);
}
function parsePax(data) {
  const records = {};
  let pos = 0;
  while (pos < data.length) {
    const space = data.indexOf(32, pos);
    const length = Number(data.toString("ascii", pos, space));
    if (space === -1 || !Number.isInteger(length) || length <= space - pos + 1 || pos + length > data.length) {
      throw invalidArchive("malformed pax header");
    }
    const record = data.toString("utf8", space + 1, pos + length - 1);
    const eq = record.indexOf("=");
    if (eq === -1) throw invalidArchive("malformed pax header");
    records[record.slice(0, eq)] = record.slice(eq + 1);
    pos += length;
  }
  return records;
}
function entryPath(name, root) {
  if (name === "" || name.includes("\0") || name.includes("\\")) throw unsafeArchive("an entry has an invalid name");
  if (name.startsWith("/")) throw unsafeArchive("an entry has an absolute path");
  const parts = name.split("/");
  if (parts.includes("..")) throw unsafeArchive("an entry path contains '..'");
  const clean = parts.filter((part) => part !== "" && part !== ".");
  if (clean[0] !== root) throw unsafeArchive(`an entry lies outside ${root}/`);
  return clean.join("/");
}
async function extractMember(source, root, members, outPath) {
  const reader = new ByteReader(source);
  let found;
  let pax = {};
  let longName;
  for (; ; ) {
    const header = await reader.read(TAR_BLOCK);
    if (header === null || header.every((byte) => byte === 0)) break;
    let sum = 0;
    for (let i = 0; i < TAR_BLOCK; i++) sum += i >= 148 && i < 156 ? 32 : header[i];
    if (octal(header.subarray(148, 156), "checksum") !== sum) throw invalidArchive("a header checksum is wrong");
    const type = String.fromCharCode(header[156]);
    let size = octal(header.subarray(124, 136), "size");
    let name = cString(header.subarray(0, 100));
    if (header.toString("latin1", 257, 265) === "ustar\x0000") {
      const prefix = cString(header.subarray(345, 500));
      if (prefix !== "") name = `${prefix}/${name}`;
    }
    if (type === "x" || type === "g" || type === "L") {
      if (size > MAX_METADATA_BYTES) throw invalidArchive("a metadata entry is too large");
      const data = await reader.read(size) ?? Buffer.alloc(0);
      await reader.skip((TAR_BLOCK - size % TAR_BLOCK) % TAR_BLOCK);
      if (type === "L") {
        longName = cString(data);
      } else {
        const records = parsePax(data);
        if (type === "g") {
          if ("path" in records || "size" in records) throw unsafeArchive("a global pax header overrides entry paths");
        } else {
          pax = records;
        }
      }
      continue;
    }
    name = pax.path ?? longName ?? name;
    if (pax.size !== void 0) {
      size = Number(pax.size);
      if (!Number.isSafeInteger(size) || size < 0) throw invalidArchive("a pax size is not a valid number");
    }
    pax = {};
    longName = void 0;
    if (type !== "0" && type !== "\0" && type !== "5") {
      throw unsafeArchive(`entry ${JSON.stringify(name)} has type ${JSON.stringify(type)}; only files and directories are allowed`);
    }
    const path = entryPath(name, root);
    if (type === "5") {
      if (size !== 0) throw invalidArchive("a directory entry has content");
      if (members.includes(path)) throw unsafeArchive(`${path} is a directory`);
      continue;
    }
    if (members.includes(path)) {
      if (found) throw unsafeArchive(`archive contains multiple binary entries (${path})`);
      if (size < 1 || size > MAX_BINARY_BYTES) throw unsafeArchive(`${path} has an unreasonable size (${size})`);
      const hash = createHash("sha256");
      const out = await open(outPath, "wx", 384);
      try {
        for await (const piece of reader.stream(size)) {
          hash.update(piece);
          await writeFully(out, piece);
        }
        await out.sync();
      } finally {
        await out.close();
      }
      found = { sha256: hash.digest("hex"), size };
    } else {
      await reader.skip(size);
    }
    await reader.skip((TAR_BLOCK - size % TAR_BLOCK) % TAR_BLOCK);
  }
  await reader.drain();
  if (!found) throw invalidArchive(`it does not contain ${members.join(" or ")}`);
  return found;
}
async function downloadAndUnpack(artifact, staging, options) {
  const format = checkArtifact(artifact);
  const xzPath = format === "xz" ? resolveXz(options.xzBinary, options.xzCandidates) : void 0;
  const fetchImpl = options.fetchImpl ?? ((url, init) => fetch(url, init));
  const archive = join(staging, "archive");
  await downloadArchive(artifact, archive, fetchImpl, options.idleTimeoutMs ?? DEFAULT_IDLE_TIMEOUT_MS, options.signal);
  const staged = join(staging, NODE_BINARY_NAME);
  const chunks = xzPath ? xzChunks(archive, xzPath) : gzipChunks(archive);
  let extracted;
  try {
    extracted = await extractMember(chunks, nodeArchiveRoot(artifact.target), nodeArchiveMemberCandidates(artifact.target), staged);
  } finally {
    await chunks.return(void 0);
  }
  const onDisk = await sha256File(staged);
  if (onDisk.sha256 !== extracted.sha256 || onDisk.size !== extracted.size) {
    throw new CLIError("NODE_WRITE_FAILED", "The unpacked node executable on disk differs from what was extracted", ExitCode.ERROR);
  }
  return { staged, ...onDisk };
}
async function fetchNodeBinary(options) {
  const { artifact, destination } = options;
  if (!SHA256_RE.test(artifact.binary.sha256) || !Number.isSafeInteger(artifact.binary.size) || artifact.binary.size < 1 || artifact.binary.size > MAX_BINARY_BYTES) {
    throw new CLIError("NODE_RELEASE_INVALID", "Node artifact has no valid pin for its executable", ExitCode.ERROR);
  }
  const dir = dirname(destination);
  await mkdir(dir, { recursive: true });
  const staging = await mkdtemp(join(dir, ".tinycloud-fetch-"));
  try {
    const { staged, sha256, size } = await downloadAndUnpack(artifact, staging, options);
    if (sha256 !== artifact.binary.sha256 || size !== artifact.binary.size) {
      throw new CLIError(
        "NODE_ARTIFACT_INTEGRITY",
        `The unpacked node executable does not match the pin in this CLI (expected ${artifact.binary.sha256}, got ${sha256}); nothing was installed`,
        ExitCode.ERROR
      );
    }
    await chmod(staged, 493);
    await rename(staged, destination);
    return { destination, archiveSha256: artifact.sha256, archiveSize: artifact.size, binarySha256: sha256, binarySize: size };
  } finally {
    await rm(staging, { recursive: true, force: true });
  }
}

// src/commands/setup.ts
async function defaultPromptYesNo(question, defaultYes) {
  const rl = createInterface({ input: process.stdin, output: process.stderr });
  try {
    const answer = (await rl.question(question)).trim().toLowerCase();
    if (answer === "") return defaultYes;
    return answer === "y" || answer === "yes";
  } finally {
    rl.close();
  }
}
function parseSetupSpaces(raw) {
  const parts = (raw ?? "default,applications").split(",").map((s) => s.trim()).filter(Boolean);
  if (parts.length === 0) {
    throw new CLIError("INVALID_INPUT", "--spaces must list at least one space name.", ExitCode.USAGE_ERROR);
  }
  return parts;
}
async function runSetupWorkflow(options, globalOpts, deps = {}) {
  const port = options.port !== void 0 ? validateLocalPort(Number.parseInt(options.port, 10)) : NODE_SERVICE_DEFAULT_PORT;
  const host = NODE_SERVICE_DEFAULT_HOST;
  const url = `http://${host}:${port}`;
  const startNode = options.start !== false;
  const interactive = Boolean(process.stdin.isTTY && process.stderr.isTTY && !shouldOutputJson() && !options.yes);
  const promptYesNo = deps.promptYesNo ?? defaultPromptYesNo;
  const rawRemoteOption = (options.remote ?? "none").trim().toLowerCase();
  const remoteOption = rawRemoteOption === "none" ? "none" : normalizeRemoteProvider(rawRemoteOption);
  const linkDays = options.linkDays !== void 0 ? validateLinkDays(options.linkDays) : void 0;
  const noOpen = options.noOpen === true || options.open === false;
  const paths = resolveLocalNodePaths({
    homeDir: deps.serviceDeps?.homeDir,
    dataDir: options.dataDir
  });
  let found = findNodeBinary({
    explicitPath: options.nodeBin,
    paths,
    homeDir: deps.serviceDeps?.homeDir
  });
  let downloadedBinary = false;
  if (!found) {
    let shouldDownload = options.download === true;
    if (!shouldDownload && interactive) {
      shouldDownload = await promptYesNo(
        `tinycloud-node binary was not found locally. Download verified release into ${paths.installedBinary}? [Y/n] `,
        true
      );
    }
    if (!shouldDownload) {
      throw new CLIError(
        "NODE_BINARY_NOT_FOUND",
        "Could not find a `tinycloud-node` binary on PATH or standard install locations.",
        ExitCode.NOT_FOUND,
        {
          hint: "Re-run `tinycloud setup --download`, install via Homebrew (`brew install tinycloudlabs/tap/tinycloud-node`), or pass `--node-bin <path>`."
        }
      );
    }
    const target = resolveNodeTarget();
    if (!target) {
      throw new CLIError(
        "UNSUPPORTED_PLATFORM",
        `No prebuilt tinycloud-node release exists for ${process.platform}/${process.arch}. Build from source and pass --node-bin <path>.`,
        ExitCode.ERROR
      );
    }
    const release = loadNodeRelease();
    const fetchImpl = deps.fetchNodeImpl ?? fetchNodeBinary;
    await fetchImpl({ artifact: release.targets[target], destination: paths.installedBinary });
    downloadedBinary = true;
    found = { path: paths.installedBinary, source: "installed" };
  }
  ensureLocalNodeDirs(paths);
  const envResult = ensureNodeSecretEnv(paths.envFile, { stopAt: paths.root });
  writeNodeConfig(paths.configFile, { host, port, dataDir: paths.dataDir, stopAt: paths.root });
  const serviceResult = await installLocalNodeService({
    paths,
    binaryPath: found.path,
    port,
    start: startNode,
    deps: deps.serviceDeps
  });
  let nodeDid = serviceResult.nodeDid ?? null;
  let nodeVersion = null;
  if (startNode) {
    const waitFn = deps.waitReadyImpl ?? waitForNodeReady;
    const ready = await waitFn(url, {
      timeoutMs: 15e3,
      ...serviceResult.serviceManager === "detached-pid" ? {
        pid: serviceResult.pid,
        isPidAlive: deps.serviceDeps?.isPidAlive,
        stderrLog: paths.stderrLog,
        envFile: paths.envFile
      } : {}
    });
    nodeDid = ready.nodeId;
    nodeVersion = ready.version ?? null;
  }
  const prevState = readLocalNodeState(paths.stateFile);
  const updatedState = {
    version: 1,
    binaryPath: found.path,
    host,
    port,
    url,
    dataDir: paths.dataDir,
    configFile: paths.configFile,
    envFile: paths.envFile,
    ...nodeDid ? { nodeDid } : prevState?.nodeDid ? { nodeDid: prevState.nodeDid } : {},
    ...nodeVersion ? { nodeVersion } : prevState?.nodeVersion ? { nodeVersion: prevState.nodeVersion } : {},
    serviceManager: serviceResult.serviceManager,
    serviceUnit: serviceResult.serviceUnit,
    serviceFile: serviceResult.serviceFile,
    updatedAt: (/* @__PURE__ */ new Date()).toISOString(),
    ...prevState?.remote !== void 0 ? { remote: prevState.remote } : {}
  };
  writeLocalNodeState(paths.stateFile, updatedState);
  let makeDefault;
  if (typeof options.default === "boolean") {
    makeDefault = options.default;
  } else if (interactive) {
    makeDefault = await promptYesNo(
      `Make this local node (${url}) your default TinyCloud node? [Y/n] `,
      true
    );
  } else {
    makeDefault = options.yes === true;
  }
  const globalConfig = await ProfileManager.getConfig();
  const profileName = (typeof globalOpts.profile === "string" ? globalOpts.profile : void 0) ?? process.env.TC_PROFILE ?? globalConfig.defaultProfile ?? DEFAULT_PROFILE;
  let canSignRegistry = false;
  if (makeDefault) {
    await ProfileManager.ensureConfigDir();
    if (await ProfileManager.profileExists(profileName)) {
      const updated = await ProfileManager.updateProfile(profileName, (profile) => ({
        ...profile,
        host: url,
        localNodeUrl: url,
        autoDiscoverLocalNode: true,
        ...nodeDid ? {
          expectedNodeDid: nodeDid,
          pinnedLocalNodeDids: { ...profile.pinnedLocalNodeDids, [url]: nodeDid }
        } : {}
      }));
      canSignRegistry = resolveProfilePosture(updated) === "local-owner-key" && updated.authMethod === "local" && Boolean(updated.privateKey) && !updated.authSignedOut;
    } else {
      await ProfileManager.setProfile(profileName, {
        name: profileName,
        host: url,
        chainId: DEFAULT_CHAIN_ID,
        spaceName: "default",
        did: "",
        createdAt: (/* @__PURE__ */ new Date()).toISOString(),
        localNodeUrl: url,
        autoDiscoverLocalNode: true,
        ...nodeDid ? {
          expectedNodeDid: nodeDid,
          pinnedLocalNodeDids: { [url]: nodeDid }
        } : {}
      });
      if (profileName === DEFAULT_PROFILE || !await ProfileManager.profileExists(globalConfig.defaultProfile)) {
        await ProfileManager.setConfig({ ...globalConfig, defaultProfile: profileName });
      }
    }
  } else if (await ProfileManager.profileExists(profileName)) {
    const existing = await ProfileManager.getProfile(profileName);
    canSignRegistry = resolveProfilePosture(existing) === "local-owner-key" && existing.authMethod === "local" && Boolean(existing.privateKey) && !existing.authSignedOut;
  }
  let remoteResult = null;
  if (remoteOption !== "none") {
    const remoteFn = deps.enableRemoteImpl ?? enableRemoteAccess;
    remoteResult = await remoteFn({
      provider: remoteOption,
      port,
      tunnelName: options.tunnelName,
      hostname: options.hostname,
      linkName: options.linkName,
      serviceUrl: options.linkServiceUrl,
      bind: options.linkBind,
      ...linkDays !== void 0 ? { linkDays } : {},
      ...noOpen ? { noOpen } : {},
      nodeBin: found.path,
      paths,
      deps: { nodeBin: found.path, serviceDeps: deps.serviceDeps, ...noOpen ? { noOpen } : {} }
    });
  }
  if (makeDefault && remoteResult) {
    const remotePins = {};
    if (nodeDid && remoteResult.lanUrl) {
      remotePins[remoteResult.lanUrl] = nodeDid;
    }
    if (nodeDid && remoteResult.url && /^https?:\/\//.test(remoteResult.url)) {
      remotePins[remoteResult.url] = nodeDid;
    }
    if (remoteResult.linkName || Object.keys(remotePins).length > 0) {
      await ProfileManager.updateProfile(profileName, (profile) => ({
        ...profile,
        ...remoteResult?.linkName ? { localLinkName: remoteResult.linkName } : {},
        ...Object.keys(remotePins).length > 0 ? { pinnedLocalNodeDids: { ...profile.pinnedLocalNodeDids, ...remotePins } } : {}
      }));
    }
  }
  const spaces = parseSetupSpaces(options.spaces);
  let registryPublished = false;
  let registrySkippedReason;
  let wantsPublish = options.publishRegistry === true;
  if (options.publishRegistry === void 0 && makeDefault && canSignRegistry && interactive) {
    wantsPublish = await promptYesNo(
      `Publish spaces (${spaces.join(", ")}) for this local node to your TinyCloud location registry? [y/N] `,
      false
    );
  }
  if (wantsPublish) {
    if (!startNode) {
      throw new CLIError(
        "NODE_NOT_RUNNING",
        "Cannot publish to the location registry while --no-start is set because the registry checks `/info` on the running node.",
        ExitCode.ERROR
      );
    }
    const publishFn = deps.publishRegistryImpl ?? publishSpacesToRegistry;
    const registryServerUrl = remoteResult?.url && /^https?:\/\//.test(remoteResult.url) ? remoteResult.url : url;
    await publishFn({
      globalOpts: { ...globalOpts, profile: profileName },
      spaces,
      serverUrl: registryServerUrl,
      yes: options.yes === true
    });
    registryPublished = true;
  } else if (options.publishRegistry === false) {
    registrySkippedReason = "disabled-by-flag";
  } else {
    registrySkippedReason = canSignRegistry ? "not-requested" : "no-local-owner-key";
  }
  const latestServiceStatus = {
    serviceManager: serviceResult.serviceManager,
    serviceUnit: serviceResult.serviceUnit,
    serviceFile: serviceResult.serviceFile,
    systemdUnitWritten: serviceResult.systemdUnitWritten,
    launchdPlistWritten: serviceResult.launchdPlistWritten,
    running: startNode,
    ...serviceResult.lingerNotice ? { lingerNotice: serviceResult.lingerNotice } : {}
  };
  return {
    configured: true,
    binaryPath: found.path,
    binarySource: downloadedBinary ? "downloaded" : found.source,
    url,
    host,
    port,
    dataDir: paths.dataDir,
    configFile: paths.configFile,
    envFile: paths.envFile,
    secretCreated: envResult.created,
    nodeDid,
    nodeVersion,
    profile: profileName,
    madeDefault: makeDefault,
    registryPublished,
    ...registrySkippedReason ? { registrySkippedReason } : {},
    remote: remoteResult,
    ...latestServiceStatus,
    ...!makeDefault ? { defaultHint: `To make this your default node later, run: tinycloud setup --default --node-bin ${found.path}` } : {}
  };
}
function formatSetupHumanOutput(result) {
  const lines = [
    theme.success("\u2713 Local TinyCloud node configured"),
    formatField("URL", String(result.url)),
    formatField("Binary", String(result.binaryPath)),
    formatField("Service Manager", String(result.serviceManager)),
    formatField("Node DID", result.nodeDid ? String(result.nodeDid) : "pending start"),
    formatField(
      "Default Profile",
      `${String(result.profile)} (${result.madeDefault ? "updated & DID-pinned" : "unchanged"})`
    )
  ];
  if (result.registryPublished) {
    lines.push(formatField("Location Registry", "published"));
  }
  if (result.remote && typeof result.remote === "object") {
    const remote = result.remote;
    lines.push(formatField("Remote Access", `${remote.provider} -> ${remote.url}`));
    if (remote.provider === "tinycloud-link" && remote.delegationExpiresAt) {
      const daysSuffix = typeof remote.delegationDaysRemaining === "number" ? ` (${remote.delegationDaysRemaining}d remaining)` : "";
      lines.push(formatField("Link Approval", `expires ${remote.delegationExpiresAt}${daysSuffix}`));
    }
  }
  if (typeof result.lingerNotice === "string") {
    lines.push("", theme.warn(result.lingerNotice));
  }
  if (typeof result.defaultHint === "string") {
    lines.push("", theme.muted(result.defaultHint));
  }
  return `${lines.join("\n")}
`;
}
function registerSetupCommand(program) {
  program.command("setup").description("Set up and start a local TinyCloud personal node with zero manual configuration").option("--node-bin <path>", "Path to tinycloud-node binary").option("--port <port>", `Loopback port to bind on 127.0.0.1 (default: ${NODE_SERVICE_DEFAULT_PORT})`).option("--data-dir <path>", "Node data directory (default: ~/.tinycloud/node/data)").option("--default", "Make this local node your default TinyCloud node (writes DID pin)").option("--no-default", "Do not modify your active profile host or default-node settings").option("--publish-registry", "Publish this local node to the TinyCloud location registry").option("--no-publish-registry", "Skip location registry publication").option("--spaces <list>", "Comma-separated spaces to publish (default: default,applications)").option("--remote <provider>", "Configure private remote reachability: none | tailscale | cloudflare | tinycloud-link", "none").option("--tunnel-name <name>", "Cloudflare named tunnel (with --remote cloudflare)").option("--hostname <host>", "Hostname for named Cloudflare tunnel").option("--link-name <name>", "Custom label under tinycloud.link (with --remote tinycloud-link)").option("--link-service-url <url>", "Override tinycloud.link service URL (with --remote tinycloud-link)").option("--link-bind <addr>", "LAN TLS listener bind address (with --remote tinycloud-link)").option(
    "--link-days <days>",
    `Link approval lifetime in days, ${MIN_LINK_DAYS}-${MAX_LINK_DAYS}, default: ${DEFAULT_LINK_DAYS} (with --remote tinycloud-link)`
  ).option("--no-open", "Do not automatically open the OpenKey approval URL in a browser").option("--download", "Download the pinned tinycloud-node binary if not already installed").option("--no-start", "Write config and service files without starting the node").option("--yes", "Non-interactive mode: accept default setup choices without prompting").action(async (options, cmd) => {
    try {
      const result = await runSetupWorkflow(options, cmd.optsWithGlobals());
      if (shouldOutputJson()) {
        outputJson(result);
        return;
      }
      process.stdout.write(formatSetupHumanOutput(result));
    } catch (error) {
      return handleError(error);
    }
  });
}
export {
  formatSetupHumanOutput,
  parseSetupSpaces,
  registerSetupCommand,
  runSetupWorkflow
};
//# sourceMappingURL=setup-Z32FBENI.js.map