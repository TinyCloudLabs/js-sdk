import {
  registerShareCommand
} from "./chunk-GW25DPGJ.js";
import {
  parseDuration
} from "./chunk-GHRMMBVK.js";
import {
  ADDRESSED_SHARE_TOO_LARGE_MESSAGE,
  ArtifactError,
  SHARE_RENEWAL_MAX_MS,
  ShareHistoryReadError,
  ShareHistoryRetryError,
  ShareHistoryUnreadableError,
  ShareNotifyError,
  SharePublishAuthorityError,
  SharePublishError,
  ShareReceiveError,
  ShareRenewalError,
  ShareRevocationIncompleteError,
  assertArtifactId,
  canonicalMailbox,
  canonicalShareFilename,
  hasUnsafeFilenameCodePoint,
  historyRecordForPublishedShare,
  inspectShare,
  linkFailureReason,
  listArtifactVersions,
  listShares,
  newArtifactId,
  normalizeShareTarget,
  notifyShare,
  parseArtifactVersionPath,
  parseNativeShareUrl,
  publishTargetShare,
  quarantineUnreadableProfileHistory,
  receiveShare,
  recipientMatchesShareRecord,
  redactPublishedShare,
  revokeShare,
  shareDeliveryWindowExpiresAt,
  shareHistoryReason,
  shortLinkId,
  showShare
} from "./chunk-XQWHECV6.js";
import "./chunk-WKL5HFEG.js";
import "./chunk-DPEB6NTC.js";
import "./chunk-GKF5TURW.js";
import "./chunk-CW7E22B3.js";
import "./chunk-P5WEZCQP.js";
import "./chunk-ZCNPPHH7.js";
import "./chunk-TG5UCNGZ.js";
import "./chunk-GWQ5AJFO.js";
import {
  ProfileManager
} from "./chunk-IGVE7NF4.js";
import "./chunk-RZA2BIBK.js";
import {
  CLIError,
  handleError,
  storageFullError,
  wrapError
} from "./chunk-TI2LCSFB.js";
import {
  ECHO_LIST_MAX,
  ExitCode,
  safeClipped,
  safeClippedList
} from "./chunk-3RSXBCGK.js";
import "./chunk-W7NC74ZX.js";

// src/commands/share.ts
import { readFile as readFile2 } from "fs/promises";
import { CLI_NAME } from "@tinycloud/operations/cli-name";
import { ProfileLockTimeoutError } from "@tinycloud/operations/state";

// src/share/failure-class.ts
import { authorizationVerdictOf } from "@tinycloud/sdk-core";
var NETWORK_FAILURE = /\b(?:fetch failed|ECONNREFUSED|ECONNRESET|ETIMEDOUT|ENOTFOUND|EAI_AGAIN|UND_ERR_[A-Z_]+)\b|network ?error|failed to fetch/i;
function record(value) {
  return typeof value === "object" && value !== null ? value : void 0;
}
function httpStatus(value) {
  const status = typeof value === "number" && Number.isInteger(value) && value >= 400 && value <= 599 ? value : void 0;
  return status;
}
function statusOf(error, depth = 0) {
  const fields = record(error);
  if (fields === void 0) return void 0;
  const direct = httpStatus(fields.status) ?? httpStatus(fields.statusCode) ?? httpStatus(record(fields.meta)?.status);
  return direct ?? (depth === 0 ? statusOf(fields.cause, 1) : void 0);
}
function codeOf(error) {
  const code = record(error)?.code;
  return typeof code === "string" && /^[A-Z][A-Z0-9_]{2,63}$/.test(code) ? code : void 0;
}
function classifyShareFailure(error, loginHint) {
  const status = statusOf(error);
  const verdict = authorizationVerdictOf(error);
  const message = error instanceof Error ? error.message : "";
  const code = codeOf(error);
  const detail = (text) => {
    const parts = [status === void 0 ? void 0 : `HTTP ${status}`, code].filter((part) => part !== void 0);
    return parts.length === 0 ? text : `${text} (${parts.join(", ")})`;
  };
  if (verdict === "unauthenticated" || status === 401) {
    return { code: "AUTH_REQUIRED", exitCode: ExitCode.AUTH_REQUIRED, reason: detail(`the node did not accept this session; sign in again with ${loginHint}`) };
  }
  if (verdict === "forbidden" || status === 403) {
    return { code: "PERMISSION_DENIED", exitCode: ExitCode.PERMISSION_DENIED, reason: detail("the node refused this session's authority for the request") };
  }
  if (status === 404) {
    return { code: "NOT_FOUND", exitCode: ExitCode.NOT_FOUND, reason: detail("the node could not find what the request names") };
  }
  if (status !== void 0 && (status >= 500 || status === 408 || status === 429)) {
    return { code: "NODE_UNAVAILABLE", exitCode: ExitCode.NODE_ERROR, reason: detail("the node could not complete the request; try again shortly") };
  }
  if (status === 400 || status === 422) {
    return { code: "INVALID_ARGUMENT", exitCode: ExitCode.USAGE_ERROR, reason: detail("the node rejected the request as invalid") };
  }
  if (status !== void 0) {
    return { code: "NODE_REJECTED", exitCode: ExitCode.ERROR, reason: detail("the node rejected the request") };
  }
  if (NETWORK_FAILURE.test(message) || typeof record(error)?.code === "string" && NETWORK_FAILURE.test(String(record(error)?.code))) {
    return { code: "NETWORK_ERROR", exitCode: ExitCode.NETWORK_ERROR, reason: "the TinyCloud node could not be reached; check the connection and retry" };
  }
  return void 0;
}

// src/share/output.ts
function writeJson(value) {
  process.stdout.write(`${JSON.stringify(value, null, 2)}
`);
}
function authorizationRequiredJson(result) {
  return {
    state: "authorization-required",
    method: result.method,
    next: "complete authorization through the configured authority adapter, then retry with the required proof"
  };
}
function publishHuman(url) {
  process.stdout.write(`${url}
`);
}
function inspectHuman(result) {
  const metadata = result.metadata;
  process.stdout.write([
    `Share ${metadata.shareId}`,
    `File: ${metadata.display.filename ?? "unnamed"}`,
    `Target: ${metadata.target.kind === "bearer" ? "bearer (anyone with the complete link can read)" : metadata.target.kind}`,
    `Expires: ${metadata.expiresAt}`,
    `Resource: ${metadata.resource.path}`,
    `Link format: ${result.link.kind}`
  ].join("\n") + "\n");
}
function receiveHuman(path) {
  process.stdout.write(`${path}
`);
}
function receiveJson(result, path) {
  writeJson({ protocol: "tinycloud-share", version: 1, path, metadata: result.metadata });
}

// src/share/io.ts
import { constants } from "fs";
import { lstat, mkdir, mkdtemp, open, readFile, realpath, stat, link, rename, rm, unlink } from "fs/promises";
import { randomBytes } from "crypto";
import { basename, join, resolve, sep } from "path";
var MAX_SHARE_STDIN_BYTES = 95 * 1024 * 1024;
var MAX_ADDRESSED_SHARE_BYTES = 71 * 1024 * 1024;
var MAX_SHARE_URL_BYTES = 64 * 1024;
async function readBoundedStdin(limit = MAX_SHARE_STDIN_BYTES) {
  if (!Number.isSafeInteger(limit) || limit <= 0) throw new Error("MAX_BYTES_EXCEEDED");
  const chunks = [];
  let total = 0;
  for await (const chunk of process.stdin) {
    const bytes = typeof chunk === "string" ? Buffer.from(chunk) : chunk;
    total += bytes.byteLength;
    if (total > limit) throw new Error("MAX_BYTES_EXCEEDED");
    chunks.push(bytes);
  }
  return new Uint8Array(Buffer.concat(chunks, total));
}
async function readBoundedUrlStdin() {
  const bytes = await readBoundedStdin(MAX_SHARE_URL_BYTES);
  const value = new TextDecoder("utf-8", { fatal: true }).decode(bytes).trim();
  if (value.length === 0 || /\s/.test(value)) throw new Error("INVALID_ARGUMENT");
  return value;
}
function safeFilename(value) {
  return shareFilename(value);
}
function shareFilename(value) {
  try {
    return canonicalShareFilename(value);
  } catch {
    throw new CLIError(
      "UNSAFE_FILENAME",
      hasUnsafeFilenameCodePoint(value) ? "filename contains control or invisible characters" : "filename must be one safe path segment",
      2
    );
  }
}
function shareInputFilename(input, name) {
  return shareFilename(name ?? (input === "-" ? "stdin.md" : basename(resolve(input))));
}
async function readShareInput(input, name, limit = MAX_SHARE_STDIN_BYTES) {
  const filename = shareInputFilename(input, name);
  if (input === "-") return { bytes: await readBoundedStdin(limit), filename };
  const path = resolve(input);
  const info = await stat(path);
  if (!info.isFile() || info.size > limit) throw new Error("MAX_BYTES_EXCEEDED");
  const bytes = new Uint8Array(await readFile(path));
  if (bytes.byteLength > limit) throw new Error("MAX_BYTES_EXCEEDED");
  return { bytes, filename };
}
async function assertDirectory(path) {
  const absolute = resolve(path);
  const segments = absolute.split(sep).filter(Boolean);
  let current = absolute.startsWith(sep) ? sep : "";
  for (const segment of segments) {
    current = current === sep ? join(current, segment) : join(current, segment);
    try {
      const info = await lstat(current);
      if (info.isSymbolicLink()) {
        const canonical = await realpath(current);
        if (current !== "/tmp" && current !== "/var") throw new Error("OUTPUT_EXISTS");
        if (canonical !== `/private${current}`) throw new Error("OUTPUT_EXISTS");
      } else if (!info.isDirectory()) throw new Error("OUTPUT_EXISTS");
    } catch (error) {
      if (error.code !== "ENOENT") throw error;
      await mkdir(current, { mode: 448 });
      const created = await lstat(current);
      if (created.isSymbolicLink() || !created.isDirectory()) throw new Error("OUTPUT_EXISTS");
    }
  }
}
async function writeShareOutput(directory, filename, bytes, force) {
  const outputDirectory = resolve(directory);
  await assertDirectory(outputDirectory);
  const safeName = safeFilename(filename);
  const directoryHandle = await open(outputDirectory, constants.O_RDONLY | (constants.O_DIRECTORY ?? 0) | (constants.O_NOFOLLOW ?? 0));
  const stableDirectory = await realpath(outputDirectory);
  const outputPath = join(stableDirectory, safeName);
  const directoryIdentity = await directoryHandle.stat();
  const assertStableDirectory = async () => {
    const current = await stat(stableDirectory);
    if (current.dev !== directoryIdentity.dev || current.ino !== directoryIdentity.ino) throw new Error("OUTPUT_EXISTS");
  };
  await assertStableDirectory();
  const stagingDirectory = await mkdtemp(join(stableDirectory, ".tinycloud-share-stage-"));
  const stagingInfo = await lstat(stagingDirectory);
  if (!stagingInfo.isDirectory() || (stagingInfo.mode & 511) !== 448) throw new Error("OUTPUT_EXISTS");
  const stagingPath = join(stagingDirectory, `.tinycloud-share-${randomBytes(16).toString("hex")}.tmp`);
  let temporaryPath;
  let handle;
  try {
    await assertStableDirectory();
    try {
      const existing = await lstat(outputPath);
      if (existing.isSymbolicLink()) throw new Error("UNSAFE_FILENAME");
    } catch (error) {
      if (error.code !== "ENOENT") throw error;
    }
    temporaryPath = stagingPath;
    handle = await open(temporaryPath, constants.O_WRONLY | constants.O_CREAT | constants.O_EXCL | (constants.O_NOFOLLOW ?? 0), 384);
    await handle.writeFile(bytes);
    await handle.close();
    handle = void 0;
    await assertStableDirectory();
    if (force) {
      await rename(temporaryPath, outputPath);
    } else {
      await link(temporaryPath, outputPath);
      await unlink(temporaryPath);
    }
    await assertStableDirectory();
  } catch (error) {
    if (error.code === "EEXIST") throw new Error("OUTPUT_EXISTS");
    if (error.code === "ELOOP") throw new Error("UNSAFE_FILENAME");
    throw error;
  } finally {
    await handle?.close();
    try {
      if (temporaryPath !== void 0) await unlink(temporaryPath);
    } catch {
    }
    await rm(stagingDirectory, { recursive: true, force: true });
    await directoryHandle.close();
  }
  return join(outputDirectory, safeName);
}

// src/share/html-folder.ts
import { constants as constants2, existsSync } from "fs";
import { lstat as lstat2, open as open2, readdir, realpath as realpath2, stat as stat2 } from "fs/promises";
import { basename as basename2, dirname, isAbsolute, join as join2, relative as relativePath, resolve as resolve2, sep as sep2 } from "path";

// ../share-sdk/dist/html-bundle.js
var UNSAFE_FILENAME_CODE_POINT = /[\p{Cc}\p{Cf}\p{Cs}\u2028\u2029]/u;
function hasUnsafeFilenameCodePoint2(value) {
  return UNSAFE_FILENAME_CODE_POINT.test(value);
}
var ARTIFACT_ENTRY = "index.html";
var MAX_ARTIFACT_FILES = 1e3;
var MAX_ARTIFACT_SOURCE_BYTES = 100 * 1024 * 1024;
var MAX_ARTIFACT_RENDER_BYTES = 10 * 1024 * 1024;
var MAX_ARTIFACT_TEXT_BYTES = 5 * 1024 * 1024;
var MAX_ARTIFACT_REFERENCES = 2e3;
var MAX_ARTIFACT_CSS_IMPORT_DEPTH = 16;
var MAX_ARTIFACT_COMMENTS = 2e4;
var MAX_ARTIFACT_ATTRIBUTES_PER_ELEMENT = 5e3;
var ArtifactBundleError = class extends Error {
  /**
   * `path` is the bundle file being processed when the refusal happened; `reference` is the reference text inside it
   * that was refused, when there is one. Both are the folder's own text: print them through a terminal-safe printer.
   */
  constructor(kind, message, path, reference) {
    super(message);
    this.kind = kind;
    this.path = path;
    this.reference = reference;
    this.name = "ArtifactBundleError";
  }
};
var MIME_BY_EXTENSION = Object.freeze({
  html: "text/html;charset=utf-8",
  htm: "text/html;charset=utf-8",
  css: "text/css;charset=utf-8",
  js: "text/javascript;charset=utf-8",
  json: "application/json;charset=utf-8",
  txt: "text/plain;charset=utf-8",
  md: "text/markdown;charset=utf-8",
  svg: "image/svg+xml",
  png: "image/png",
  jpg: "image/jpeg",
  jpeg: "image/jpeg",
  gif: "image/gif",
  webp: "image/webp",
  avif: "image/avif",
  ico: "image/x-icon",
  woff: "font/woff",
  woff2: "font/woff2",
  ttf: "font/ttf",
  otf: "font/otf",
  mp3: "audio/mpeg",
  wav: "audio/wav",
  mp4: "video/mp4",
  webm: "video/webm",
  pdf: "application/pdf"
});
var SCHEME = /^[a-z][a-z0-9+.-]*:/i;
var ENCODED_PATH_ALIAS = /%2f|%5c|%2e/i;
var SAFE_MEDIA_QUERY = /^[a-z0-9\s,().:%\-+/]+$/i;
var UNSAFE_CLASSIC_SCRIPT = /\b(?:fetch|XMLHttpRequest|WebSocket|EventSource|Worker|SharedWorker|importScripts|sendBeacon)\s*\(|\b(?:window|self|globalThis|top|parent|opener)\s*\.\s*open\s*\(|\b(?:window|document|globalThis|self|top|parent|opener)\s*(?:\.\s*location|\[\s*["']location["']\s*\])|\blocation\s*(?:=|(?:\.\s*|\[\s*["'])href(?:["']\s*\])?|\.assign\s*\(|\.replace\s*\(|\.reload\s*\()|\bimport\s*\(|\beval\s*\(|\bWebAssembly\b/;
function fail(kind, detail) {
  throw new ArtifactBundleError(kind, detail);
}
function defaultParseHtml(html) {
  if (typeof DOMParser === "undefined") {
    throw new TypeError("html-bundle needs a DOM parser: pass parseHtml outside a browser");
  }
  return new DOMParser().parseFromString(html, "text/html");
}
function canonicalArtifactPath(input) {
  const value = input.normalize("NFC");
  const encodedLength = new TextEncoder().encode(value).byteLength;
  if (value.length === 0 || encodedLength > 4096 || value.startsWith("/") || value.endsWith("/") || value.includes("\\") || hasUnsafeFilenameCodePoint2(value) || ENCODED_PATH_ALIAS.test(value)) {
    fail("malformed", "artifact path is not canonical");
  }
  const segments = value.split("/");
  if (segments.some((segment) => segment.length === 0 || segment === "." || segment === ".." || new TextEncoder().encode(segment).byteLength > 255)) {
    fail("malformed", "artifact path is not canonical");
  }
  return segments.join("/");
}
function artifactMediaType(path, supplied) {
  const normalized = supplied?.split(";")[0]?.trim().toLowerCase();
  if (normalized !== void 0 && /^[a-z0-9!#$&^_.+-]+\/[a-z0-9!#$&^_.+-]+$/.test(normalized)) {
    return supplied.trim();
  }
  const extension = path.split(".").at(-1)?.toLowerCase() ?? "";
  return MIME_BY_EXTENSION[extension] ?? "application/octet-stream";
}
function resolveArtifactReference(basePath, reference) {
  const raw = trimUrl(reference);
  if (raw.length === 0) return { path: canonicalArtifactPath(basePath), fragment: "", fragmentOnly: true };
  if (raw.startsWith("#")) {
    return { path: canonicalArtifactPath(basePath), fragment: raw, fragmentOnly: true };
  }
  if (raw.startsWith("//") || raw.startsWith("/") || SCHEME.test(raw)) {
    fail("unsupported", "external artifact reference");
  }
  const hashAt = raw.indexOf("#");
  const queryAt = raw.indexOf("?");
  const end = [hashAt, queryAt].filter((value) => value >= 0).reduce((min, value) => Math.min(min, value), raw.length);
  const pathname = raw.slice(0, end);
  const fragment = hashAt >= 0 ? raw.slice(hashAt) : "";
  if (pathname.length === 0) return { path: canonicalArtifactPath(basePath), fragment, fragmentOnly: true };
  if (pathname.includes("\\") || hasUnsafeFilenameCodePoint2(pathname) || ENCODED_PATH_ALIAS.test(pathname)) {
    fail("malformed", "artifact reference is not canonical");
  }
  const output = basePath.split("/").slice(0, -1);
  for (const segment of pathname.normalize("NFC").split("/")) {
    if (segment === "" || segment === ".") continue;
    if (segment === "..") {
      if (output.length === 0) fail("malformed", "artifact reference escapes its bundle");
      output.pop();
      continue;
    }
    output.push(segment);
  }
  return { path: canonicalArtifactPath(output.join("/")), fragment, fragmentOnly: false };
}
function detectHtmlArtifact(paths) {
  const seen = /* @__PURE__ */ new Set();
  let rootCount = 0;
  for (const rawPath of paths) {
    const path = canonicalArtifactPath(rawPath);
    const key = path.toLowerCase();
    if (seen.has(key)) fail("malformed", "artifact paths collide after canonicalization");
    seen.add(key);
    if (path === ARTIFACT_ENTRY) rootCount += 1;
  }
  if (rootCount === 1) return { kind: "html", entry: ARTIFACT_ENTRY };
  return { kind: "folder", reason: "missing-root-index" };
}
function toBase64(bytes) {
  let binary = "";
  const chunk = 32768;
  for (let offset = 0; offset < bytes.length; offset += chunk) {
    binary += String.fromCharCode(...bytes.subarray(offset, offset + chunk));
  }
  return btoa(binary);
}
function chargeInlinedBytes(context, bytes) {
  context.counter.inlinedBytes += bytes;
  if (context.counter.inlinedBytes > MAX_ARTIFACT_RENDER_BYTES) fail("limit", "artifact inlined resources exceed the render limit");
}
function asDataUrl(file, context) {
  if (file.bytes.byteLength > MAX_ARTIFACT_RENDER_BYTES) fail("limit", "artifact resource exceeds render limit");
  const prefix = `data:${artifactMediaType(file.path, file.mediaType)};base64,`;
  chargeInlinedBytes(context, prefix.length + 4 * Math.ceil(file.bytes.byteLength / 3));
  return `${prefix}${toBase64(file.bytes)}`;
}
function decodeText(file, context) {
  if (file.bytes.byteLength > MAX_ARTIFACT_TEXT_BYTES) fail("limit", "artifact text file exceeds render limit");
  if (context !== void 0) chargeInlinedBytes(context, file.bytes.byteLength);
  try {
    return new TextDecoder("utf-8", { fatal: true }).decode(file.bytes);
  } catch {
    return fail("malformed", "artifact text is not utf-8");
  }
}
function assertClassicScript(source) {
  if (UNSAFE_CLASSIC_SCRIPT.test(source)) fail("unsupported", "artifact script uses a blocked browser capability");
}
function normalizeMediaQuery(media, detail = "artifact uses an unsupported stylesheet media query") {
  const value = media?.trim() ?? "";
  if (value.length === 0 || value.toLowerCase() === "all") return null;
  if (/[\u0000-\u001f\u007f<>{};"'`\\]/.test(value) || !SAFE_MEDIA_QUERY.test(value)) fail("unsupported", detail);
  return value;
}
function wrapMediaCss(source, media, detail) {
  const value = normalizeMediaQuery(media, detail);
  if (value === null) return source;
  return `@media ${value} {
${source}
}`;
}
function classifyLinkRelation(rel) {
  const tokens = rel?.trim().toLowerCase().split(/\s+/).filter(Boolean) ?? [];
  if (tokens.length === 0) return null;
  const tokenSet = new Set(tokens);
  if (tokenSet.has("stylesheet") && [...tokenSet].every((token) => token === "stylesheet" || token === "alternate")) return "stylesheet";
  if ((tokenSet.has("icon") || tokenSet.has("apple-touch-icon")) && [...tokenSet].every((token) => token === "icon" || token === "apple-touch-icon" || token === "shortcut")) return "icon";
  return null;
}
var SVG_NAMESPACE = "http://www.w3.org/2000/svg";
function documentRoots(doc) {
  const roots = [doc];
  for (let index = 0; index < roots.length; index += 1) {
    for (const template of roots[index].querySelectorAll("template")) roots.push(template.content);
  }
  return roots;
}
function queryAll(roots, selector) {
  return roots.flatMap((root) => [...root.querySelectorAll(selector)]);
}
var URL_ATTRIBUTES = /* @__PURE__ */ new Set([
  "href",
  "src",
  "srcset",
  "imagesrcset",
  "poster",
  "action",
  "formaction",
  "cite",
  "data",
  "codebase",
  "longdesc",
  "usemap",
  "ping",
  "background",
  "manifest",
  "icon",
  "archive",
  "classid",
  "profile",
  "lowsrc",
  "dynsrc",
  "attributionsrc",
  "itemtype",
  "itemid"
]);
function trimUrl(value) {
  return value.replace(/^[\u0000-\u0020]+|[\u0000-\u0020]+$/g, "");
}
function urlText(value) {
  return trimUrl(value).replace(/[\t\n\r]/g, "");
}
function isFragmentOnly(trimmed) {
  return /^#[^\u0000-\u0020\u007f-\u009f\\]*$/.test(trimmed);
}
var INLINE_DATA_URL = /^data:;base64(?:,[A-Za-z0-9+/=]*)?(?:#[^\u0000-\u0020\\]*)?$/;
function isInlineReference(value) {
  const text = urlText(value);
  return isFragmentOnly(text) || INLINE_DATA_URL.test(text);
}
function assertInlineSrcset(value) {
  for (const raw of value.split(/[\t\n\f\r ]+/)) {
    const token = raw.replace(/,+$/, "");
    if (token === "" || /^\d+(?:\.\d+)?[wx]$/i.test(token)) continue;
    if (!isInlineReference(token)) throw new ArtifactBundleError("unsupported", "artifact page still references a resource", void 0, token);
  }
}
var JAVASCRIPT_TYPES = /* @__PURE__ */ new Set([
  "application/ecmascript",
  "application/javascript",
  "application/x-ecmascript",
  "application/x-javascript",
  "text/ecmascript",
  "text/javascript",
  "text/javascript1.0",
  "text/javascript1.1",
  "text/javascript1.2",
  "text/javascript1.3",
  "text/javascript1.4",
  "text/javascript1.5",
  "text/jscript",
  "text/livescript",
  "text/x-ecmascript",
  "text/x-javascript"
]);
function isJavaScriptType(value) {
  const type = (value ?? "").replace(/^[\t\n\f\r ]+|[\t\n\f\r ]+$/g, "").toLowerCase();
  if (type === "") return true;
  return JAVASCRIPT_TYPES.has(type.split(";")[0].replace(/[\t\n\f\r ]+$/g, ""));
}
var BLOCKED_ELEMENTS = "base, form, iframe, frame, frameset, object, embed, portal, noscript, plaintext, xmp, noembed, noframes, applet, area[href], link:not([href]), [ping]";
var DATA_URI = /data:[a-z0-9!#$&^_.+/-]*(?:;[a-z0-9!#$&^_.+=-]+)*;base64,[A-Za-z0-9+/=]*/gi;
function withoutDataUris(html) {
  return html.replace(DATA_URI, "data:;base64,");
}
var TEXT_ATTRIBUTES = /^(?:alt|title|placeholder|value|label|content|name|id|class|lang|summary|abbr|datetime|pattern|xmlns(?::[\w.-]+)?|aria-[\w.:-]*|data-[\w.:-]*)$/;
function looksLikeUrl(raw) {
  const value = raw.replace(/\\/g, "/");
  return /(?:^|[^a-z0-9+.-])(?:https?|ftps?|wss?|file|javascript|vbscript|blob|about|view-source|filesystem):/i.test(value) || /(?:^|[\s,;(="'])\/\/\S/.test(value) || /:\/\//.test(value) || /^\s*\.{0,2}\/[^\s]/.test(value);
}
var NAMED_CHARACTERS = {
  amp: "&",
  quot: '"',
  apos: "'",
  lt: "<",
  gt: ">",
  nbsp: "\xA0",
  colon: ":",
  sol: "/",
  bsol: "\\",
  period: ".",
  comma: ",",
  semi: ";",
  equals: "=",
  num: "#",
  quest: "?",
  lpar: "(",
  rpar: ")",
  tab: "	",
  newline: "\n"
};
function decodeAttributeValue(value) {
  return value.replace(/&(?:#[xX]([0-9a-fA-F]{1,6})|#([0-9]{1,7})|([A-Za-z]{2,8}));?/g, (whole, hex, decimal, name) => {
    if (name !== void 0) return NAMED_CHARACTERS[name.toLowerCase()] ?? whole;
    const point = Number.parseInt(hex ?? decimal ?? "", hex === void 0 ? 10 : 16);
    return point > 0 && point <= 1114111 && !(point >= 55296 && point <= 57343) ? String.fromCodePoint(point) : "\uFFFD";
  });
}
var MARKUP_BLOCKED_NAMES = /* @__PURE__ */ new Set(["base", "form", "iframe", "frame", "frameset", "object", "embed", "portal", "noscript", "plaintext", "xmp", "noembed", "noframes", "applet"]);
function unsupportedOutput(detail, reference) {
  throw new ArtifactBundleError("unsupported", detail, void 0, reference);
}
function isHrefAnimation(tag, attributeName, value) {
  return /^(?:animate|set|animatetransform|animatemotion)$/i.test(tag) && attributeName.toLowerCase() === "attributename" && /^(?:xlink:)?href$/i.test(trimUrl(value));
}
function checkAttribute(name, decoded) {
  const local = name.slice(name.lastIndexOf(":") + 1);
  if (/^on/.test(name)) unsupportedOutput("artifact output contains a blocked html feature");
  if (name === "style") {
    assertOnlyInlineCssReferences(decoded);
    return;
  }
  if (local === "srcset" || local === "imagesrcset") {
    assertInlineSrcset(decoded);
    return;
  }
  if (URL_ATTRIBUTES.has(local)) {
    if (!isInlineReference(decoded)) unsupportedOutput("artifact page still references a resource", decoded);
    return;
  }
  if (TEXT_ATTRIBUTES.test(name)) return;
  if (looksLikeUrl(urlText(decoded))) unsupportedOutput("artifact page still references a resource", decoded);
  if (/url\s*\(|image-set|@import|\\/i.test(decoded) || /(?:^|[^\w-])src\s*\(/i.test(decoded)) assertOnlyInlineCssReferences(decoded);
}
function isOwnPolicyMeta(httpEquiv, content) {
  return httpEquiv.trim().toLowerCase() === "content-security-policy" && content === INNER_CSP;
}
var HTML_SPACE = "\\t\\n\\f\\r ";
var TAG_NAME = new RegExp(`[^${HTML_SPACE}/>]*`, "y");
var ATTRIBUTE_NAME = new RegExp(`=?[^${HTML_SPACE}/>=]*`, "y");
var UNQUOTED_VALUE = new RegExp(`[^${HTML_SPACE}>]*`, "y");
var SKIPPED = new RegExp(`[${HTML_SPACE}/]`);
var SPACE = new RegExp(`[${HTML_SPACE}]`);
var ODD_TAG_NAME = /[\u00a0\u1680\u180e\u2000-\u200f\u2028-\u202f\u205f-\u2064\u3000\ufeff]/;
var COMMENT_END = /--!?>/g;
var SCRIPT_END = /<\/script/gi;
var STYLE_END = /<\/style/gi;
function scanMarkup(html, options) {
  const checkReferences = options.references;
  const length = html.length;
  let index = 0;
  let comments = 0;
  const malformed = (detail) => {
    if (checkReferences) unsupportedOutput(detail);
    return true;
  };
  const countComment = () => {
    comments += 1;
    if (comments > MAX_ARTIFACT_COMMENTS) fail("limit", "artifact page has too many comments");
  };
  while (index < length) {
    const open3 = html.indexOf("<", index);
    if (open3 === -1) return;
    index = open3 + 1;
    const next = html[index] ?? "";
    if (html.startsWith("!--", index)) {
      countComment();
      let end;
      if (html[index + 3] === ">") end = index + 4;
      else if (html.startsWith("->", index + 3)) end = index + 5;
      else {
        COMMENT_END.lastIndex = index + 3;
        const close = COMMENT_END.exec(html);
        if (close === null) {
          if (malformed("artifact output has an unterminated comment")) return;
          return;
        }
        end = close.index + close[0].length;
      }
      index = end;
      continue;
    }
    if (next === "!" || next === "?" || next === "/") {
      if (next === "?" || next === "!" && !/^!doctype/i.test(html.slice(index, index + 8))) countComment();
      const close = html.indexOf(">", index);
      if (close === -1) {
        if (malformed("artifact output has an unterminated tag")) return;
        return;
      }
      index = close + 1;
      continue;
    }
    if (!/[A-Za-z]/.test(next)) continue;
    TAG_NAME.lastIndex = index;
    const rawTag = TAG_NAME.exec(html)[0];
    const tag = rawTag.toLowerCase();
    index = TAG_NAME.lastIndex;
    if (checkReferences) {
      if (ODD_TAG_NAME.test(rawTag)) unsupportedOutput("artifact output has a tag name with an unexpected character");
      if (MARKUP_BLOCKED_NAMES.has(tag)) unsupportedOutput("artifact output contains a blocked html feature");
    }
    const attributes = /* @__PURE__ */ new Map();
    let attributeCount = 0;
    for (; ; ) {
      while (index < length && SKIPPED.test(html[index])) index += 1;
      if (index >= length) {
        if (malformed("artifact output has an unterminated tag")) return;
        return;
      }
      if (html[index] === ">") {
        index += 1;
        break;
      }
      ATTRIBUTE_NAME.lastIndex = index;
      const rawName = ATTRIBUTE_NAME.exec(html)[0];
      index = ATTRIBUTE_NAME.lastIndex;
      while (index < length && SPACE.test(html[index])) index += 1;
      let rawValue = "";
      if (html[index] === "=") {
        index += 1;
        while (index < length && SPACE.test(html[index])) index += 1;
        const quote = html[index];
        if (quote === '"' || quote === "'") {
          const close = html.indexOf(quote, index + 1);
          if (close === -1) {
            if (malformed("artifact output has an unterminated attribute")) return;
            return;
          }
          rawValue = html.slice(index + 1, close);
          index = close + 1;
        } else {
          UNQUOTED_VALUE.lastIndex = index;
          rawValue = UNQUOTED_VALUE.exec(html)[0];
          index = UNQUOTED_VALUE.lastIndex;
        }
      }
      if (rawName.length > 0) {
        attributeCount += 1;
        if (attributeCount > MAX_ARTIFACT_ATTRIBUTES_PER_ELEMENT) fail("limit", "artifact element has too many attributes");
        if (!checkReferences) continue;
        const name = rawName.toLowerCase();
        const decoded = decodeAttributeValue(rawValue);
        checkAttribute(name, decoded);
        if (isHrefAnimation(tag, name, decoded)) unsupportedOutput("artifact svg animates a resource reference");
        if (!attributes.has(name)) attributes.set(name, decoded);
      } else if (index < length && html[index] !== ">" && !SKIPPED.test(html[index])) {
        index += 1;
      }
    }
    if (checkReferences) {
      if (tag === "area" && attributes.has("href") || attributes.has("ping") || tag === "link" && !attributes.has("href")) {
        unsupportedOutput("artifact output contains a blocked html feature");
      }
      if (tag === "meta" && attributes.has("http-equiv") && !isOwnPolicyMeta(attributes.get("http-equiv"), attributes.get("content") ?? null)) {
        unsupportedOutput("artifact output contains a meta http-equiv", attributes.get("http-equiv"));
      }
      if (tag === "script" && !isJavaScriptType(attributes.get("type"))) {
        unsupportedOutput("artifact output holds a script type that is not JavaScript", attributes.get("type"));
      }
    }
    if (tag === "script") {
      SCRIPT_END.lastIndex = index;
      const close = SCRIPT_END.exec(html);
      if (close === null) return;
      index = close.index;
    } else if (tag === "style" && checkReferences) {
      STYLE_END.lastIndex = index;
      const close = STYLE_END.exec(html);
      assertOnlyInlineCssReferences(html.slice(index, close === null ? length : close.index));
    }
  }
}
function assertSelfContainedPage(output, options = {}) {
  const page = withoutDataUris(output);
  if (options.only !== "dom") scanMarkup(page, { references: true });
  if (options.only === "bytes") return;
  const doc = (options.parseHtml ?? defaultParseHtml)(page);
  const roots = documentRoots(doc);
  if (queryAll(roots, BLOCKED_ELEMENTS).length > 0) fail("unsupported", "artifact output contains a blocked html feature");
  for (const meta of queryAll(roots, "meta[http-equiv]")) {
    if (!isOwnPolicyMeta(meta.getAttribute("http-equiv") ?? "", meta.getAttribute("content"))) fail("unsupported", "artifact output contains a meta http-equiv");
  }
  if (queryAll(roots, "script[src]").length > 0) fail("unsupported", "artifact output still loads a script");
  for (const script of queryAll(roots, "script")) {
    if (!isJavaScriptType(script.getAttribute("type"))) fail("unsupported", "artifact output holds a script type that is not JavaScript");
  }
  for (const style of queryAll(roots, "style")) assertOnlyInlineCssReferences(style.textContent ?? "");
  for (const element of queryAll(roots, "*")) {
    const inSvg = element.namespaceURI === SVG_NAMESPACE;
    if (inSvg && element.localName === "script") fail("unsupported", "artifact svg contains a script");
    for (const name of element.getAttributeNames()) {
      const lower = name.toLowerCase();
      const local = lower.slice(lower.lastIndexOf(":") + 1);
      const value = element.getAttribute(name) ?? "";
      if (/^on/.test(lower)) fail("unsupported", "artifact output contains a blocked html feature");
      if (URL_ATTRIBUTES.has(local)) {
        if (local === "srcset" || local === "imagesrcset") assertInlineSrcset(value);
        else if (!isInlineReference(value)) throw new ArtifactBundleError("unsupported", "artifact page still references a resource", void 0, value);
      } else if (lower !== "style" && !TEXT_ATTRIBUTES.test(lower) && looksLikeUrl(urlText(value))) {
        throw new ArtifactBundleError("unsupported", "artifact page still references a resource", void 0, value);
      }
      if (lower === "style" || inSvg) assertOnlyInlineCssReferences(value);
      if (isHrefAnimation(element.localName, lower, value)) fail("unsupported", "artifact svg animates a resource reference");
    }
  }
}
function verifySelfContained(output, context) {
  assertSelfContainedPage(output, { parseHtml: context.parseHtml });
}
function rejectSvgResourceReferences(roots) {
  for (const element of queryAll(roots, "*")) {
    if (element.namespaceURI !== SVG_NAMESPACE) continue;
    const animatesHref = /^(?:animate|set|animatetransform|animatemotion)$/i.test(element.localName) && element.getAttributeNames().some((name) => name.toLowerCase() === "attributename" && /^(?:xlink:)?href$/i.test(trimUrl(element.getAttribute(name) ?? "")));
    if (animatesHref) fail("unsupported", "artifact svg animates a resource reference");
    if (element.localName === "script") fail("unsupported", "artifact svg contains a script");
    for (const attributeName of element.getAttributeNames()) {
      if (attributeName !== "href" && !attributeName.endsWith(":href")) continue;
      if (element.localName === "a" && attributeName === "href") continue;
      if (!isFragmentOnly(urlText(element.getAttribute(attributeName) ?? ""))) fail("unsupported", "artifact svg references a resource");
    }
  }
}
function rejectEventHandlerAttributes(roots) {
  for (const element of queryAll(roots, "*")) {
    for (const attributeName of element.getAttributeNames()) {
      if (/^on/i.test(attributeName)) fail("unsupported", "artifact contains a blocked html feature");
    }
  }
}
function replaceAsync(input, expression, replacer) {
  const matches = [...input.matchAll(expression)];
  return matches.reduceRight(
    async (next, match) => {
      const value = await next;
      const replacement = await replacer(...match.map((entry) => entry ?? ""));
      return `${value.slice(0, match.index)}${replacement}${value.slice((match.index ?? 0) + match[0].length)}`;
    },
    Promise.resolve(input)
  );
}
function newDeferred() {
  const bytes = new Uint8Array(8);
  if (globalThis.crypto?.getRandomValues !== void 0) globalThis.crypto.getRandomValues(bytes);
  else for (let index = 0; index < bytes.length; index += 1) bytes[index] = Math.floor(Math.random() * 256);
  return { token: Array.from(bytes, (byte) => byte.toString(16).padStart(2, "0")).join(""), urls: [] };
}
function parkUrl(deferred, url) {
  deferred.urls.push(url);
  return `data:;base64,TCPH${deferred.token}x${deferred.urls.length - 1}x`;
}
function restoreParkedUrls(page, deferred) {
  if (deferred.urls.length === 0) return page;
  const pattern = new RegExp(`data:;base64,TCPH${deferred.token}x(\\d+)x`, "g");
  return page.replace(pattern, (_whole, index) => deferred.urls[Number(index)]);
}
function resolveReferenceFrom(basePath, reference) {
  try {
    return resolveArtifactReference(basePath, reference);
  } catch (error) {
    if (error instanceof ArtifactBundleError) throw new ArtifactBundleError(error.kind, error.message, basePath, reference);
    throw error;
  }
}
function requiredFile(context, basePath, reference) {
  context.counter.references += 1;
  if (context.counter.references > MAX_ARTIFACT_REFERENCES) fail("limit", "artifact has too many resource references");
  const resolved = resolveReferenceFrom(basePath, reference);
  const file = context.files.get(resolved.path);
  if (file === void 0) throw new ArtifactBundleError("missing", "artifact resource is missing", basePath, reference);
  return { file, resolved };
}
var CSS_REFERENCE_NAMES = /* @__PURE__ */ new Set(["url", "image-set", "-webkit-image-set", "src", "import"]);
function isCssIdentifierCode(code) {
  return code >= 128 || code >= 48 && code <= 57 || code >= 65 && code <= 90 || code >= 97 && code <= 122 || code === 95 || code === 45;
}
function normalizeCssEscapes(source) {
  let output = "";
  let index = 0;
  const length = source.length;
  while (index < length) {
    const char = source[index];
    if (char === "/" && source[index + 1] === "*") {
      const end = source.indexOf("*/", index + 2);
      const stop = end === -1 ? length : end + 2;
      output += source.slice(index, stop);
      index = stop;
      continue;
    }
    if (char === '"' || char === "'") {
      let cursor = index + 1;
      while (cursor < length && source[cursor] !== char && source[cursor] !== "\n") cursor += source[cursor] === "\\" ? 2 : 1;
      const stop = Math.min(source[cursor] === char ? cursor + 1 : cursor, length);
      output += source.slice(index, stop);
      index = stop;
      continue;
    }
    if (char === "\\" || isCssIdentifierCode(source.charCodeAt(index))) {
      let cursor = index;
      let decoded = "";
      let escaped = false;
      while (cursor < length) {
        if (source[cursor] === "\\") {
          const next = source[cursor + 1];
          if (next === void 0) {
            decoded += "\uFFFD";
            escaped = true;
            cursor += 1;
            break;
          }
          if (next === "\n" || next === "\r" || next === "\f") break;
          escaped = true;
          const hex = /^[0-9a-fA-F]{1,6}/.exec(source.slice(cursor + 1, cursor + 7));
          if (hex !== null) {
            const point = Number.parseInt(hex[0], 16);
            cursor += 1 + hex[0].length;
            if (source[cursor] === "\r" && source[cursor + 1] === "\n") cursor += 2;
            else if (/[ \t\n\r\f]/.test(source[cursor] ?? "")) cursor += 1;
            decoded += point === 0 || point > 1114111 || point >= 55296 && point <= 57343 ? "\uFFFD" : String.fromCodePoint(point);
          } else {
            const point = source.codePointAt(cursor + 1);
            decoded += String.fromCodePoint(point);
            cursor += 1 + (point > 65535 ? 2 : 1);
          }
        } else if (isCssIdentifierCode(source.charCodeAt(cursor))) {
          decoded += source[cursor];
          cursor += 1;
        } else break;
      }
      const raw = source.slice(index, cursor);
      const startsReference = escaped && (source[cursor] === "(" || output.endsWith("@")) && CSS_REFERENCE_NAMES.has(decoded.toLowerCase());
      output += startsReference ? decoded : raw;
      index = cursor;
      continue;
    }
    output += char;
    index += 1;
  }
  return output;
}
function assertOnlyInlineCssReferences(css) {
  const text = normalizeCssEscapes(css);
  if (/@import/i.test(text)) fail("unsupported", "artifact css still imports a stylesheet");
  if (/(?:^|[^\w-])(?:-webkit-)?image-set\s*\(/i.test(text) || /(?:^|[^\w-])src\s*\(/i.test(text)) fail("unsupported", "artifact css uses an unsupported resource function");
  const opened = text.match(/url\(/gi)?.length ?? 0;
  let read = 0;
  for (const match of text.matchAll(/url\([ \t\n\r\f]*(?:"([^"]*)"|'([^']*)'|([^)"' \t\n\r\f]*))[ \t\n\r\f]*\)/gi)) {
    read += 1;
    const value = match[1] ?? match[2] ?? match[3] ?? "";
    if (!isInlineReference(value) || value.includes("\\")) {
      throw new ArtifactBundleError("unsupported", "artifact css references a resource", void 0, value);
    }
  }
  if (read !== opened) fail("unsupported", "artifact css has a url() that cannot be read");
}
async function transformCss(sourceText, basePath, context) {
  if (context.cssStack.length > MAX_ARTIFACT_CSS_IMPORT_DEPTH) fail("limit", "artifact stylesheet import depth exceeded");
  const source = normalizeCssEscapes(sourceText);
  const imported = await replaceAsync(
    source,
    /@import\s+(?:url\(\s*(?:(["'])([^"']+)\1|([^"')\s]+))\s*\)|(["'])([^"']+)\4)\s*([^;]*);/gi,
    async (_whole, _urlQuote, quotedUrl, unquotedUrl, _quote, quotedReference, media) => {
      const reference = quotedUrl || unquotedUrl || quotedReference;
      if (/^(?:layer|supports)\b/i.test(media.trim()) || /\b(?:layer|supports)\b/i.test(media)) fail("unsupported", "artifact uses an unsupported stylesheet import condition");
      const { file, resolved } = requiredFile(context, basePath, reference);
      if (context.cssStack.includes(resolved.path)) fail("unsupported", "artifact stylesheet import cycle");
      const css = await transformCss(decodeText(file, context), resolved.path, { ...context, cssStack: [...context.cssStack, resolved.path] });
      return wrapMediaCss(css, media, "artifact uses an unsupported stylesheet import condition");
    }
  );
  return replaceAsync(
    imported,
    /url\(\s*(["']?)([^"')]+)\1\s*\)/gi,
    async (_whole, _quote, reference) => {
      if (trimUrl(reference).startsWith("#")) return `url("${trimUrl(reference)}")`;
      const { file, resolved } = requiredFile(context, basePath, reference);
      const dataUrl = asDataUrl(file, context);
      return `url("${context.deferred === void 0 ? dataUrl : parkUrl(context.deferred, dataUrl)}${resolved.fragment}")`;
    }
  );
}
function serializeSrcset(value, basePath, context) {
  return value.split(",").map((candidate) => {
    const trimmed = candidate.trim();
    const separator = trimmed.search(/\s/);
    const reference = separator === -1 ? trimmed : trimmed.slice(0, separator);
    const descriptor = separator === -1 ? "" : trimmed.slice(separator).trim();
    const { file, resolved } = requiredFile(context, basePath, reference);
    return `${asDataUrl(file, context)}${resolved.fragment}${descriptor.length === 0 ? "" : ` ${descriptor}`}`;
  }).join(", ");
}
var CHILD_BOOTSTRAP = `(function(){
  "use strict";
  document.addEventListener("click",function(event){
    var target=event.target instanceof Element?event.target.closest("a[data-tc-artifact-path]"):null;
    if(!target)return;
    event.preventDefault();
    window.parent.postMessage({type:"navigate",path:target.getAttribute("data-tc-artifact-path"),fragment:target.getAttribute("data-tc-artifact-fragment")||""},"*");
  },true);
  window.addEventListener("message",function(event){
    if(event.source!==window.parent||event.origin!=="null"||!event.data||event.data.type!=="artifact-fragment"||typeof event.data.fragment!=="string")return;
    var fragment=event.data.fragment;
    if(!/^#[^\\u0000-\\u001f\\u007f]{1,1024}$/.test(fragment))return;
    try{var target=document.getElementById(decodeURIComponent(fragment.slice(1)));if(target)target.scrollIntoView();}catch(_){}
  });
  window.parent.postMessage({type:"artifact-ready"},"*");
})();`;
var INNER_CSP = [
  "default-src 'none'",
  "script-src 'unsafe-inline'",
  "style-src 'unsafe-inline'",
  "img-src data: blob:",
  "font-src data: blob:",
  "media-src data: blob:",
  "connect-src 'none'",
  "frame-src 'none'",
  "child-src 'none'",
  "object-src 'none'",
  "base-uri 'none'",
  "form-action 'none'"
].join("; ");
async function transformHtml(path, file, context) {
  const text = decodeText(file);
  scanMarkup(text, { references: false });
  const doc = context.parseHtml(text);
  const roots = documentRoots(doc);
  const deferred = newDeferred();
  if (doc.querySelector("parsererror") !== null) fail("malformed", "artifact html is malformed");
  if (queryAll(roots, BLOCKED_ELEMENTS).length > 0) {
    fail("unsupported", "artifact contains a blocked html feature");
  }
  rejectEventHandlerAttributes(roots);
  rejectSvgResourceReferences(roots);
  const inlineStyles = queryAll(roots, "style");
  for (const meta of queryAll(roots, "meta[http-equiv]")) meta.remove();
  for (const link2 of queryAll(roots, "link[href]")) {
    const relation = classifyLinkRelation(link2.getAttribute("rel"));
    if (relation === "stylesheet") {
      const { file: stylesheet, resolved } = requiredFile(context, path, link2.getAttribute("href") ?? "");
      const style = doc.createElement("style");
      style.textContent = wrapMediaCss(await transformCss(decodeText(stylesheet, context), resolved.path, { ...context, cssStack: [resolved.path] }), link2.getAttribute("media"));
      link2.replaceWith(style);
      continue;
    }
    if (relation === "icon") {
      const { file: icon, resolved } = requiredFile(context, path, link2.getAttribute("href") ?? "");
      link2.href = `${asDataUrl(icon, context)}${resolved.fragment}`;
      continue;
    }
    fail("unsupported", "artifact contains an unsupported link relation");
  }
  for (const style of inlineStyles) {
    style.textContent = wrapMediaCss(await transformCss(style.textContent ?? "", path, { ...context, cssStack: [] }), style.getAttribute("media"));
  }
  for (const element of queryAll(roots, "[style]")) {
    const value = element.getAttribute("style");
    if (value !== null) element.setAttribute("style", await transformCss(value, path, { ...context, cssStack: [], deferred }));
  }
  for (const script of queryAll(roots, "script")) {
    if ((script.getAttribute("type") ?? "").trim().toLowerCase() === "module" || script.hasAttribute("async") || script.hasAttribute("defer")) {
      fail("unsupported", "artifact uses an unsupported script mode");
    }
    if (!isJavaScriptType(script.getAttribute("type"))) fail("unsupported", "artifact uses a script type that is not JavaScript");
    let source = script.textContent ?? "";
    const reference = script.getAttribute("src");
    if (reference !== null) {
      const { file: scriptFile } = requiredFile(context, path, reference);
      source = decodeText(scriptFile, context);
      script.removeAttribute("src");
    }
    assertClassicScript(source);
    script.textContent = source.replace(/<\/script/gi, "<\\/script");
  }
  const resourceAttributes = [
    ["img[src]", "src"],
    ["source[src]", "src"],
    ["video[src]", "src"],
    ["video[poster]", "poster"],
    ["audio[src]", "src"],
    ["track[src]", "src"],
    ["input[type=image][src]", "src"]
  ];
  for (const [selector, attribute] of resourceAttributes) {
    for (const element of queryAll(roots, selector)) {
      const reference = element.getAttribute(attribute);
      if (reference === null) continue;
      const { file: resource, resolved } = requiredFile(context, path, reference);
      element.setAttribute(attribute, `${asDataUrl(resource, context)}${resolved.fragment}`);
    }
  }
  for (const element of queryAll(roots, "[srcset]")) {
    const value = element.getAttribute("srcset");
    if (value !== null) element.setAttribute("srcset", serializeSrcset(value, path, context));
  }
  for (const anchor of queryAll(roots, "a[href]")) {
    anchor.removeAttribute("target");
    anchor.removeAttribute("download");
    const reference = anchor.getAttribute("href") ?? "";
    if (reference.startsWith("#")) continue;
    const resolved = resolveReferenceFrom(path, reference);
    if (context.singlePage) throw new ArtifactBundleError("unsupported", "artifact links to another page", path, reference);
    if (!context.files.has(resolved.path) || !/\.html?$/i.test(resolved.path)) fail("unsupported", "artifact link leaves its html bundle");
    anchor.href = "#";
    anchor.dataset.tcArtifactPath = resolved.path;
    if (resolved.fragment.length > 0) anchor.dataset.tcArtifactFragment = resolved.fragment;
  }
  const head = doc.head ?? doc.documentElement.insertBefore(doc.createElement("head"), doc.body);
  const csp = doc.createElement("meta");
  csp.httpEquiv = "Content-Security-Policy";
  csp.content = INNER_CSP;
  const bootstrap = doc.createElement("script");
  bootstrap.textContent = CHILD_BOOTSTRAP;
  head.prepend(bootstrap);
  head.prepend(csp);
  const output = restoreParkedUrls(`<!DOCTYPE html>
${doc.documentElement.outerHTML}`, deferred);
  verifySelfContained(output, context);
  return output;
}
async function prepareHtmlArtifact(input, options = {}) {
  if (input.length === 0) fail("malformed", "artifact bundle is empty");
  if (input.length > MAX_ARTIFACT_FILES) fail("limit", "artifact has too many files");
  const files = /* @__PURE__ */ new Map();
  const aliases = /* @__PURE__ */ new Set();
  let sourceBytes = 0;
  for (const candidate of input) {
    let path;
    try {
      path = canonicalArtifactPath(candidate.path);
    } catch (error) {
      if (error instanceof ArtifactBundleError) throw new ArtifactBundleError(error.kind, error.message, candidate.path);
      throw error;
    }
    const alias = path.toLowerCase();
    if (aliases.has(alias)) throw new ArtifactBundleError("malformed", "artifact paths collide after canonicalization", path);
    aliases.add(alias);
    sourceBytes += candidate.bytes.byteLength;
    if (!Number.isSafeInteger(sourceBytes) || sourceBytes > MAX_ARTIFACT_SOURCE_BYTES) throw new ArtifactBundleError("limit", "artifact source exceeds limit", path);
    files.set(path, { ...candidate, path });
  }
  const detection = detectHtmlArtifact([...files.keys()]);
  if (detection.kind !== "html") fail("malformed", "artifact root index is missing");
  const renderBytes = [...files.values()].filter((file) => /^(?:text\/|application\/(?:javascript|json)|image\/svg\+xml)/i.test(artifactMediaType(file.path, file.mediaType))).reduce((total, file) => total + file.bytes.byteLength, 0);
  if (renderBytes > MAX_ARTIFACT_RENDER_BYTES) fail("limit", "artifact render aggregate exceeds limit");
  const context = {
    files,
    cssStack: [],
    counter: { references: 0, inlinedBytes: 0 },
    parseHtml: options.parseHtml ?? defaultParseHtml,
    singlePage: options.singlePage === true
  };
  const pages = {};
  let renderedBytes = 0;
  for (const [path, file] of files) {
    if (!/\.html?$/i.test(path)) continue;
    if (context.singlePage && path !== ARTIFACT_ENTRY) continue;
    let page;
    try {
      page = await transformHtml(path, file, context);
    } catch (error) {
      if (error instanceof ArtifactBundleError && error.path === void 0) throw new ArtifactBundleError(error.kind, error.message, path, error.reference);
      throw error;
    }
    renderedBytes += new TextEncoder().encode(page).byteLength;
    if (!Number.isSafeInteger(renderedBytes) || renderedBytes > MAX_ARTIFACT_RENDER_BYTES) {
      fail("limit", "artifact rendered output exceeds limit");
    }
    pages[path] = page;
  }
  return { entry: ARTIFACT_ENTRY, pages: Object.freeze(pages), fileCount: files.size, sourceBytes };
}
function isPassiveArtifactPath(canonicalPath) {
  const lower = canonicalPath.toLowerCase();
  return lower === "manifest.json" || lower.startsWith("knowledge/");
}
function canonicalWithPath(path) {
  try {
    return canonicalArtifactPath(path);
  } catch (error) {
    if (error instanceof ArtifactBundleError) throw new ArtifactBundleError(error.kind, error.message, path);
    throw error;
  }
}
async function inlineHtmlFolder(files, options = {}) {
  if (files.length === 0) throw new ArtifactBundleError("malformed", "artifact bundle is empty");
  if (files.length > MAX_ARTIFACT_FILES) throw new ArtifactBundleError("limit", "artifact has too many files");
  const canonical = /* @__PURE__ */ new Map();
  const aliases = /* @__PURE__ */ new Map();
  let sourceBytes = 0;
  for (const candidate of files) {
    const path = canonicalWithPath(candidate.path);
    const alias = path.toLowerCase();
    if (aliases.has(alias)) throw new ArtifactBundleError("malformed", "artifact paths collide after canonicalization", path);
    aliases.set(alias, path);
    sourceBytes += candidate.bytes.byteLength;
    if (!Number.isSafeInteger(sourceBytes) || sourceBytes > MAX_ARTIFACT_SOURCE_BYTES) {
      throw new ArtifactBundleError("limit", "artifact source exceeds limit", path);
    }
    canonical.set(path, { ...candidate, path });
  }
  if (!canonical.has(ARTIFACT_ENTRY)) throw new ArtifactBundleError("missing", "artifact root index is missing", ARTIFACT_ENTRY);
  const active = [];
  const passive = [];
  for (const file of canonical.values()) (isPassiveArtifactPath(file.path) ? passive : active).push(file);
  const prepared = await prepareHtmlArtifact(active, { ...options, singlePage: true });
  passive.sort((left, right) => left.path < right.path ? -1 : left.path > right.path ? 1 : 0);
  return {
    entry: ARTIFACT_ENTRY,
    html: new TextEncoder().encode(prepared.pages[ARTIFACT_ENTRY]),
    passive,
    fileCount: canonical.size,
    sourceBytes
  };
}

// src/share/html-folder.ts
var MAX_HTML_FOLDER_DEPTH = 16;
var VIEWER_PREVIEW_BYTES = 1024 * 1024;
var FOLDER_HINT = "A folder is published as one self-contained page: every stylesheet, script and image it uses is inlined, and external URLs, frames, forms, <base>, module scripts and links to other pages are refused.";
var FOLDER_NOT_AVAILABLE = "Folders can only be published as a single page for an anyone-with-the-link share (`--to anyone`); for others publish a single file";
async function isDirectoryInput(input) {
  if (input === "-") return false;
  try {
    return (await stat2(resolve2(input))).isDirectory();
  } catch {
    return false;
  }
}
function limitError(message) {
  return new CLIError("MAX_BYTES_EXCEEDED", message, 7);
}
function isWithinFolder(root, candidate) {
  const path = relativePath(root, candidate);
  return path !== "" && path !== ".." && !path.startsWith(`..${sep2}`) && !isAbsolute(path);
}
var CHANGED = "changed while it was read";
function isRaceError(error) {
  const code = error?.code;
  return code === "ENOENT" || code === "ENOTDIR" || code === "ELOOP";
}
var PROC_FD = "/proc/self/fd";
async function linuxDescriptorPath(fd) {
  if (process.platform !== "linux" || !existsSync(PROC_FD)) return void 0;
  return realpath2(`${PROC_FD}/${fd}`);
}
async function parentChainIsRealDirectories(root, path) {
  let current = dirname(path);
  while (current !== root && isWithinFolder(root, current)) {
    const info = await lstat2(current);
    if (info.isSymbolicLink() || !info.isDirectory()) return false;
    current = dirname(current);
  }
  return current === root;
}
async function readRegularFile(root, path, relative, remaining, limit, hooks = {}) {
  const problem = (reason) => ({ code: "UNSUPPORTED_FOLDER_ENTRY", path: relative, reason });
  const descriptorPath = hooks.descriptorPath ?? linuxDescriptorPath;
  let handle;
  let before;
  try {
    await hooks.beforeOpen?.();
    before = await lstat2(path);
    await hooks.afterLstat?.();
    handle = await open2(path, constants2.O_RDONLY | (constants2.O_NOFOLLOW ?? 0) | (constants2.O_NONBLOCK ?? 0));
  } catch (error) {
    if (error.code === "ELOOP") return problem("symbolic link");
    if (isRaceError(error)) return problem(CHANGED);
    throw error;
  }
  try {
    await hooks.afterOpen?.();
    const info = await handle.stat();
    if (!info.isFile()) return problem("not a regular file");
    let byDescriptor;
    try {
      if (before.dev !== info.dev || before.ino !== info.ino) return problem(CHANGED);
      byDescriptor = await descriptorPath(handle.fd);
      if (byDescriptor !== void 0) {
        if (byDescriptor !== path || !isWithinFolder(root, byDescriptor)) return problem("symbolic link");
      } else {
        const real = await realpath2(path);
        if (real !== path || !isWithinFolder(root, real)) return problem("symbolic link");
      }
    } catch (error) {
      if (isRaceError(error)) return problem(CHANGED);
      throw error;
    }
    if (info.size > remaining) throw limitError(`folder is larger than the ${limit} byte limit (at "${safeClipped(relative)}")`);
    const chunks = [];
    let total = 0;
    for (; ; ) {
      const chunk = Buffer.allocUnsafe(Math.min(1 << 20, remaining - total + 1));
      const { bytesRead } = await handle.read(chunk, 0, chunk.length, null);
      if (bytesRead === 0) break;
      total += bytesRead;
      if (total > remaining) throw limitError(`folder is larger than the ${limit} byte limit (at "${safeClipped(relative)}")`);
      chunks.push(chunk.subarray(0, bytesRead));
    }
    await hooks.afterRead?.();
    if (byDescriptor === void 0) {
      try {
        const again = await lstat2(path);
        if (again.isSymbolicLink() || again.dev !== info.dev || again.ino !== info.ino || !await parentChainIsRealDirectories(root, path)) return problem(CHANGED);
      } catch (error) {
        if (isRaceError(error)) return problem(CHANGED);
        throw error;
      }
    }
    return new Uint8Array(Buffer.concat(chunks, total));
  } finally {
    await handle.close();
  }
}
async function listFolderDirectory(root, absolute, relative, hooks = {}) {
  const problem = (reason) => ({ code: "UNSUPPORTED_FOLDER_ENTRY", path: relative === "" ? "." : relative, reason });
  const descriptorPath = hooks.descriptorPath ?? linuxDescriptorPath;
  try {
    await hooks.beforeOpen?.();
    const before = await lstat2(absolute);
    if (before.isSymbolicLink()) return problem("symbolic link");
    if (!before.isDirectory()) return problem(CHANGED);
    await hooks.afterLstat?.();
    const handle = await open2(absolute, constants2.O_RDONLY | (constants2.O_DIRECTORY ?? 0) | (constants2.O_NOFOLLOW ?? 0));
    try {
      await hooks.afterOpen?.();
      const info = await handle.stat();
      if (!info.isDirectory() || info.dev !== before.dev || info.ino !== before.ino) return problem(CHANGED);
      const byDescriptor = await descriptorPath(handle.fd);
      if (byDescriptor !== void 0) {
        if (byDescriptor !== absolute || absolute !== root && !isWithinFolder(root, byDescriptor)) return problem("symbolic link");
        await hooks.beforeList?.();
        return { entries: await readdir(`${PROC_FD}/${handle.fd}`, { withFileTypes: true }) };
      }
      const real = await realpath2(absolute);
      if (real !== absolute || absolute !== root && !isWithinFolder(root, real)) return problem("symbolic link");
      const entries = await readdir(absolute, { withFileTypes: true });
      const after = await lstat2(absolute);
      if (after.isSymbolicLink() || after.dev !== info.dev || after.ino !== info.ino) return problem(CHANGED);
      if (absolute !== root && !await parentChainIsRealDirectories(root, absolute)) return problem(CHANGED);
      return { entries };
    } finally {
      await handle.close();
    }
  } catch (error) {
    if (isRaceError(error)) return problem(CHANGED);
    throw error;
  }
}
function problemError(problems) {
  const first = problems[0];
  const listed = problems.slice(0, ECHO_LIST_MAX).map((problem) => `"${safeClipped(problem.path)}" (${problem.reason})`).join(", ");
  const more = problems.length > ECHO_LIST_MAX ? ` \u2026 and ${problems.length - ECHO_LIST_MAX} more` : "";
  const noun = first.code === "UNSAFE_PATH" ? "paths that cannot be published safely" : "entries that cannot be published";
  return new CLIError(
    first.code,
    `folder has ${problems.length} ${noun}: ${listed}${more}`,
    2,
    { hint: first.code === "UNSAFE_PATH" ? "Rename these files to plain names without control, invisible or direction-changing characters." : "Symbolic links and special files are never followed or read; copy the real files into the folder." }
  );
}
async function readHtmlFolder(directory, limit) {
  const root = await realpath2(resolve2(directory));
  const files = [];
  const problems = [];
  let skippedHidden = 0;
  let total = 0;
  const walk = async (absolute, relative, depth) => {
    const listed = await listFolderDirectory(root, absolute, relative);
    if ("reason" in listed) {
      problems.push(listed);
      return;
    }
    const entries = listed.entries.sort((left, right) => left.name < right.name ? -1 : left.name > right.name ? 1 : 0);
    for (const entry of entries) {
      if (entry.name.startsWith(".")) {
        skippedHidden += 1;
        continue;
      }
      const path = relative === "" ? entry.name : `${relative}/${entry.name}`;
      const child = join2(absolute, entry.name);
      if (entry.isSymbolicLink()) {
        problems.push({ code: "UNSUPPORTED_FOLDER_ENTRY", path, reason: "symbolic link" });
      } else if (entry.isDirectory()) {
        if (depth >= MAX_HTML_FOLDER_DEPTH) problems.push({ code: "UNSUPPORTED_FOLDER_ENTRY", path, reason: `nested deeper than ${MAX_HTML_FOLDER_DEPTH} folders` });
        else await walk(child, path, depth + 1);
      } else if (!entry.isFile()) {
        problems.push({ code: "UNSUPPORTED_FOLDER_ENTRY", path, reason: "not a regular file" });
      } else {
        try {
          canonicalArtifactPath(path);
        } catch {
          problems.push({ code: "UNSAFE_PATH", path, reason: "unsafe name" });
          continue;
        }
        if (files.length >= MAX_ARTIFACT_FILES) throw limitError(`folder has more than ${MAX_ARTIFACT_FILES} files`);
        const read = await readRegularFile(root, child, path, limit - total, limit);
        if (read instanceof Uint8Array) {
          total += read.byteLength;
          files.push({ path: path.normalize("NFC"), bytes: read });
        } else problems.push(read);
      }
    }
  };
  await walk(root, "", 0);
  if (problems.length > 0) throw problemError(problems);
  return { files, skippedHidden };
}
function htmlFolderError(error) {
  const file = error.path === void 0 ? "" : `"${safeClipped(error.path)}"`;
  const reference = error.reference === void 0 ? "" : ` "${safeClipped(error.reference)}"`;
  if (error.kind === "limit") return limitError(`folder cannot be published as one page: ${error.message.replace(/^artifact /, "")}${file === "" ? "" : ` (${file})`}`);
  if (error.kind === "missing") {
    if (error.reference === void 0) {
      return new CLIError("INVALID_ARGUMENT", "folder needs an index.html at its top level", 2, { hint: "Publish the folder that directly contains index.html." });
    }
    return new CLIError(
      "HTML_RESOURCE_MISSING",
      `${file} refers to${reference}, which is not in the folder`,
      2,
      { hint: "manifest.json and knowledge/ are never inlined, so a page cannot refer to them. Names are case-sensitive." }
    );
  }
  if (error.kind === "unsupported") {
    return new CLIError("UNSUPPORTED_HTML", `${file === "" ? "folder" : file} cannot be published as one page: ${error.message.replace(/^artifact /, "")}${reference}`, 2, { hint: FOLDER_HINT });
  }
  const pathProblem = /\b(?:path|paths|reference)\b/.test(error.message);
  return new CLIError(
    pathProblem ? "UNSAFE_PATH" : "INVALID_ARGUMENT",
    `folder cannot be published as one page: ${error.message.replace(/^artifact /, "")}${file === "" ? "" : ` (${file}${reference})`}`,
    2
  );
}
async function jsdomParser() {
  const { JSDOM } = await import("jsdom");
  const window = new JSDOM("").window;
  const parser = new window.DOMParser();
  return { parseHtml: (html) => parser.parseFromString(html, "text/html"), close: () => window.close() };
}
function htmlFolderFilename(directory, name) {
  const filename = shareFilename(name ?? `${basename2(resolve2(directory))}.html`);
  if (!/\.html?$/i.test(filename)) throw new CLIError("INVALID_ARGUMENT", "a folder is published as an .html file; --name must end in .html", 2);
  return filename;
}
async function bundleHtmlFolder(directory, options = {}) {
  const filename = htmlFolderFilename(directory, options.name);
  const { files, skippedHidden } = await readHtmlFolder(directory, Math.min(options.maxBytes ?? MAX_ARTIFACT_SOURCE_BYTES, MAX_ARTIFACT_SOURCE_BYTES));
  const parser = await jsdomParser();
  try {
    const inlined = await inlineHtmlFolder(files, { parseHtml: parser.parseHtml });
    return { filename, bytes: inlined.html, passive: inlined.passive, skippedHidden, fileCount: inlined.fileCount };
  } catch (error) {
    if (error instanceof ArtifactBundleError) throw htmlFolderError(error);
    throw error;
  } finally {
    parser.close();
  }
}
function htmlFolderNotice(bundle) {
  const parts = [];
  if (bundle.passive.length > 0) {
    parts.push(`Left out of the page and not published (never inlined): ${safeClippedList(bundle.passive.map((file) => file.path))}.`);
  }
  if (bundle.bytes.byteLength > VIEWER_PREVIEW_BYTES) {
    parts.push(`The page is ${(bundle.bytes.byteLength / (1024 * 1024)).toFixed(1)} MiB; the Share viewer previews pages up to 1 MiB and offers a download above that.`);
  }
  if (bundle.skippedHidden > 0) parts.push(`Skipped ${bundle.skippedHidden} hidden ${bundle.skippedHidden === 1 ? "entry" : "entries"} (names starting with a dot).`);
  return parts.length === 0 ? void 0 : `${parts.join(" ")}
`;
}

// src/commands/share.ts
var NOTIFY_WINDOW_MESSAGE = "Share notification authorization expired (at share expiry or 5 minutes after publication); publish a new share and invite the recipient then.\n";
var INVITATIONS_UNAVAILABLE_MESSAGE = "Invitation emails are not available yet.";
var NOTIFY_NEEDS_SHORT_LINK_MESSAGE = "This share has no short link, and an invitation email carries only a short link, so no invitation was sent. Publish it again to get one.";
var SHARE_TOO_LARGE_MESSAGE = "Shared files can be up to 95 MiB. Use a smaller file or split it.";
var ADDRESSED_SHARE_TOO_LARGE_FILE_MESSAGE = "Files shared with specific people can be up to 71 MiB. Use a smaller file or split it.";
var ONGOING_UNAVAILABLE = "Ongoing shares are not available yet; v1 shares pin a version";
function artifactRequest(options, actions, inputCount) {
  if (options.artifact === void 0) {
    if (options.note !== void 0) throw new CLIError("INVALID_ARGUMENT", "--note requires --artifact", 2);
    return void 0;
  }
  if (actions.includes("edit")) {
    throw new CLIError("INVALID_ARGUMENT", "--action edit is not available for artifact shares: a pinned version is read-only", 2);
  }
  if (options.prefix === true) throw new CLIError("INVALID_ARGUMENT", "--artifact does not combine with --prefix: an artifact share pins one file", 2);
  if (inputCount !== 1) throw new CLIError("INVALID_ARGUMENT", "an artifact share takes exactly one file", 2);
  const note = options.note;
  if (note !== void 0 && (note.length === 0 || note.length > 1024)) throw new CLIError("INVALID_ARGUMENT", "--note must be 1 to 1024 characters", 2);
  return { id: options.artifact === "new" ? newArtifactId() : assertArtifactId(options.artifact), ...note === void 0 ? {} : { note } };
}
var shareServices = {};
function configureShareCommandServices(services) {
  shareServices = services;
}
var X_ACCOUNT_ID = /^[0-9]{1,20}$/;
var X_HANDLE = /^[A-Za-z0-9_]{1,15}$/;
function parseXTarget(value) {
  if (X_ACCOUNT_ID.test(value)) return { kind: "xAccount", xAccountId: value };
  if (value.startsWith("@") && X_HANDLE.test(value.slice(1))) return { kind: "xHandle", handle: value.slice(1) };
  throw new CLIError("INVALID_ARGUMENT", "--to x: takes a numeric X account id (x:123) or a handle (x:@name)", 2);
}
async function resolveShareTarget(value, resolveXHandle) {
  const parsed = parseShareTarget(value);
  if (parsed.kind !== "xHandle") return parsed;
  if (resolveXHandle === void 0) {
    throw new CLIError("INVALID_ARGUMENT", `cannot resolve @${parsed.handle}: no X handle resolver is configured; pass the numeric account id as x:<id>`, 2);
  }
  let resolved;
  try {
    resolved = await resolveXHandle(parsed.handle);
  } catch {
    throw new CLIError("X_HANDLE_UNRESOLVED", `could not resolve X handle @${parsed.handle} to an account id; pass the numeric account id as x:<id>`, 1);
  }
  if (typeof resolved !== "string" || !X_ACCOUNT_ID.test(resolved)) {
    throw new CLIError("X_HANDLE_UNRESOLVED", `X handle @${parsed.handle} did not resolve to a numeric account id`, 1);
  }
  return { kind: "xAccount", xAccountId: resolved };
}
function parseShareTarget(value) {
  if (value.startsWith("x:")) return parseXTarget(value.slice("x:".length));
  if (value === "anyone" || value === "bearer") return { kind: "bearer" };
  if (value.startsWith("did:")) return { kind: "recipientDid", did: value };
  if (value.startsWith("domain:")) return canonicalMailboxTarget({ kind: "emailDomain", domain: value.slice("domain:".length) });
  if (value.startsWith("email:")) return canonicalMailboxTarget({ kind: "email", address: value.slice("email:".length) });
  if (value.includes("@")) return canonicalMailboxTarget({ kind: "email", address: value });
  throw new CLIError("INVALID_ARGUMENT", "--to must be anyone, a did:, an email address, domain:example.com, or x:<account id|@handle>", 2);
}
function canonicalMailboxTarget(target) {
  try {
    return normalizeShareTarget(target);
  } catch (error) {
    throw new CLIError("INVALID_ARGUMENT", error instanceof TypeError ? error.message : "share recipient is invalid", 2);
  }
}
var SHARE_HISTORY_RECOVER_FS_ERRNO = { EACCES: true, EEXIST: true, EIO: true, ENOSPC: true, ENOTSUP: true, EPERM: true, EROFS: true, EXDEV: true };
function shareHistoryRecoverError(error) {
  if (error instanceof ShareHistoryReadError) {
    return new CLIError("SHARE_HISTORY_RECOVER_FAILED", "could not read the unreadable sender history to move it aside", 1, { hint: "The original history file was not deleted. Check read permission on the history file, then retry." });
  }
  const code = error instanceof Error ? error.code : void 0;
  if (code !== void 0 && SHARE_HISTORY_RECOVER_FS_ERRNO[code] === true) {
    return new CLIError("SHARE_HISTORY_RECOVER_FAILED", `could not move the unreadable sender history aside (${code})`, 1, { hint: "The original history file was not deleted. Check write permission on the profile directory, then retry." });
  }
  return shareCliError(error);
}
function shareCliError(error, operation = "publish") {
  if (error instanceof CLIError) return error;
  if (error instanceof ArtifactError) {
    if (error.code === "invalid-argument") return new CLIError("INVALID_ARGUMENT", error.message, 2);
    if (error.code === "conflict") return new CLIError("ARTIFACT_CONFLICT", error.message, 1, { hint: "Another publisher is writing this artifact; retry." });
    return new CLIError("UNAVAILABLE", error.message, 4);
  }
  if (error instanceof ProfileLockTimeoutError) return wrapError(error);
  if (error instanceof ShareHistoryRetryError) {
    return new CLIError(
      "SHARE_HISTORY_RETRY",
      `sender history for profile ${JSON.stringify(error.profile)} changed or disappeared during this command`,
      1,
      { hint: `Retry this command with --profile ${JSON.stringify(error.profile)}. If this was a revoke, check its node state first: revocation may already have succeeded.` }
    );
  }
  if (error instanceof ShareHistoryUnreadableError) {
    return new CLIError(
      "SHARE_HISTORY_UNREADABLE",
      "sender history cannot be read with the current session key",
      1,
      { hint: `Run \`${CLI_NAME} share history recover\` to move the unreadable file aside. The old file is kept, not deleted.` }
    );
  }
  if (error instanceof ShareRevocationIncompleteError) {
    return new CLIError(
      "REVOCATION_INCOMPLETE",
      `the share was not fully revoked: ${error.failed.map((failure) => `${failure.targetRole} root ${failure.rootCid}`).join(", ")} is still live`,
      1,
      { hint: error.revoked.length > 0 ? "Recipient access has already ended. Run the same command again to revoke the rest." : "Run the same command again." }
    );
  }
  if (error instanceof ShareRenewalError) {
    if (error.code === "invalid-request" || error.code === "lifetime-exceeds-cap") return new CLIError("INVALID_RENEW", error.message, 2);
    return new CLIError("SHARE_NOT_RENEWABLE", error.message, 1, { hint: `Publish it again with \`${CLI_NAME} share publish\`.` });
  }
  if (error instanceof SharePublishAuthorityError) {
    const failure = error.failure;
    const profileName = "profileName" in failure ? failure.profileName : void 0;
    const localKey = "localKey" in failure && failure.localKey === true;
    const profileHint = profileName === void 0 ? "" : `--profile ${profileName} `;
    const loginHint = localKey ? `\`${CLI_NAME} ${profileHint}auth login --method local\`` : `\`${CLI_NAME} ${profileHint}auth login --manifest builtin:share-publishing\` (or \`${CLI_NAME} ${profileHint}enable share\`)`;
    if (failure.kind === "caveated-session") {
      const holder = profileName === void 0 ? "this session" : `profile ${profileName}'s session`;
      return new CLIError(
        "PERMISSION_DENIED",
        `${holder} carries signed restrictions (caveats) on the authority an anyone-with-link share needs, so it cannot create the share link; nothing was shared. Approve Share publishing without restrictions on a new, dedicated profile (any unused name): \`${CLI_NAME} init --name publisher --key-only && ${CLI_NAME} --profile publisher enable share\``,
        5
      );
    }
    if (failure.kind === "owner-space-unresolved") {
      return new CLIError("AUTH_REQUIRED", `a valid signed TinyCloud session is required; run ${loginHint}`, 3);
    }
    if (failure.kind === "scope-denied") {
      const requiredAction = failure.requiredAction === void 0 ? "" : ` (${failure.requiredAction})`;
      const renew = localKey ? `renew it with ${loginHint} using the required capability` : `verify the session includes the builtin:share-publishing scope; if it does not, request it with ${loginHint}`;
      return new CLIError("PERMISSION_DENIED", `the session lacks ${failure.capability} authority${requiredAction}; ${renew}`, 5);
    }
    if (failure.kind === "lifetime-exceeds-session") {
      const expiresAt = failure.sessionExpiresAt.toISOString();
      if (failure.reason === "session-too-close") {
        return new CLIError("AUTH_REQUIRED", `the signed session expires too soon (${expiresAt}); log in again with ${loginHint}`, 3);
      }
      if (failure.reason === "below-minimum") {
        return new CLIError("SESSION_LIFETIME_EXCEEDED", "share expiry must be at least 60 seconds from now; use a longer --expires value", 2);
      }
      return new CLIError("SESSION_LIFETIME_EXCEEDED", `requested share lifetime exceeds session expiry ${expiresAt}; use a shorter --expires value or renew the session with ${loginHint}`, 2);
    }
    if (failure.kind === "origin-mismatch") {
      return new CLIError("ORIGIN_MISMATCH", "share origin does not match the configured service", 2);
    }
    if (failure.kind === "invalid-request") {
      return new CLIError("INVALID_ARGUMENT", failure.reason, 2);
    }
    if (failure.kind === "registry-unavailable") {
      return new CLIError("UNAVAILABLE", "the TinyCloud location registry could not be reached, so nothing was shared; try again shortly", 4);
    }
    if (failure.kind === "share-service-unavailable") {
      const outcome = operation === "publish" ? "nothing was shared" : "no invitation was sent";
      return new CLIError("SHARE_SERVICE_UNAVAILABLE", `the Share service at ${failure.origin} could not be reached, so ${outcome}; try again shortly`, 4);
    }
    if (failure.kind === "email-issuer-unavailable") {
      return new CLIError("UNAVAILABLE", failure.reason === "mismatch" ? "the OpenCredentials email issuer doesn't match the issuer this CLI trusts, so nothing was shared" : "couldn't reach the OpenCredentials email issuer, so nothing was shared; try again shortly", 4);
    }
    if (failure.kind === "node-info-unavailable") {
      const outcome = operation === "publish" ? "nothing was shared and no invitation was sent" : "no invitation was sent";
      return new CLIError("UNAVAILABLE", `could not verify TinyCloud node 1.17.3 domain delivery support; ${outcome}. Check the node and retry`, 4);
    }
    if (failure.kind === "registry-rejected") {
      return new CLIError("REGISTRY_REJECTED", "the TinyCloud location registry rejected this session's location record, so nothing was shared; retrying will not help. Log in again, and report the problem if it persists", 6);
    }
    if (failure.kind === "storage-full") {
      return storageFullError(failure);
    }
    if (failure.kind === "space-not-ready") {
      return Object.assign(
        new CLIError(
          "SPACE_NOT_READY",
          "Your TinyCloud space isn't ready for this yet (SPACE_NOT_READY). This is a known node problem being fixed: retry after the node update; contact support with this code if it persists.",
          4,
          { hint: "Nothing was shared, and repeating the command is safe. Retries keep failing until the node is updated." }
        ),
        { cause: error.cause }
      );
    }
    if (failure.kind === "upload-failed") {
      return new CLIError("UPLOAD_FAILED", "share source upload failed; nothing was shared", 4);
    }
    if (failure.kind === "decrypt-not-held") {
      return new CLIError("PERMISSION_DENIED", `Email shares need a paste sign-in: run ${CLI_NAME} auth login --paste --manifest builtin:share-publishing`, 5);
    }
    if (failure.kind === "invite-access-too-long") {
      return new CLIError("INVALID_ARGUMENT", `Couldn't create the invitation: file access can last at most ${failure.limitDays} days, and you asked for ${failure.requestedDays} days. Choose ${failure.limitDays} days or less and try again. Run it again with --expires ${failure.limitDays}d or less.`, 2);
    }
    if (failure.kind === "over-limit") {
      return new CLIError("MAX_BYTES_EXCEEDED", ADDRESSED_SHARE_TOO_LARGE_MESSAGE, 7, { hint: `What stays behind: ${failure.remaining.join("; ")}.` });
    }
  }
  if (error instanceof ShareNotifyError) {
    return new CLIError("INVALID_ARGUMENT", error.message, 2);
  }
  if (error instanceof SharePublishError) {
    const exit = error.code === "authority-required" ? 3 : error.code === "max-bytes-exceeded" ? 7 : 2;
    const code = error.code === "authority-required" ? "AUTH_REQUIRED" : error.code === "max-bytes-exceeded" ? "MAX_BYTES_EXCEEDED" : "INVALID_ARGUMENT";
    return new CLIError(code, error.message, exit);
  }
  if (error instanceof ShareReceiveError) {
    const verification = /* @__PURE__ */ new Set(["cid-mismatch", "decrypt-failed", "envelope-invalid", "origin-mismatch", "signature-invalid", "capability-invalid", "content-integrity-failed"]);
    const exit = error.code === "max-bytes-exceeded" ? 7 : verification.has(error.code) ? 5 : error.code === "expired" || error.code === "fetch-failed" ? 4 : error.code === "invalid-link" || error.code === "unsupported-target" ? 2 : 2;
    const code = error.code === "fetch-failed" ? "NOT_FOUND" : error.code.replaceAll("-", "_").toUpperCase();
    return new CLIError(code, error.message, exit);
  }
  const storageFull = storageFullError(error);
  if (storageFull) return storageFull;
  const message = error instanceof Error ? error.message : String(error);
  const nodeCode = typeof error === "object" && error !== null && "code" in error ? error.code : void 0;
  const known = {
    MAX_BYTES_EXCEEDED: { code: "MAX_BYTES_EXCEEDED", exit: 7 },
    UNSAFE_FILENAME: { code: "UNSAFE_FILENAME", exit: 2 },
    OUTPUT_EXISTS: { code: "OUTPUT_EXISTS", exit: 2 },
    INVALID_ARGUMENT: { code: "INVALID_ARGUMENT", exit: 2 },
    "share not found": { code: "NOT_FOUND", exit: 4 },
    AUTH_REQUIRED: { code: "AUTH_REQUIRED", exit: 3 },
    UNAVAILABLE: { code: "UNAVAILABLE", exit: 4 }
  };
  if (nodeCode === "ENOENT") return new CLIError("INVALID_ARGUMENT", "share input was not found", 2);
  if (nodeCode === "EISDIR") return new CLIError("INVALID_ARGUMENT", "share input must be a Markdown file", 2);
  const mapped = typeof nodeCode === "string" && known[nodeCode] !== void 0 ? known[nodeCode] : known[message];
  const classified = mapped === void 0 ? classifyShareFailure(error, `\`${CLI_NAME} auth login\``) : void 0;
  if (classified !== void 0) return Object.assign(new CLIError(classified.code, classified.reason, classified.exitCode), { cause: error });
  if (error instanceof TypeError) return new CLIError("INVALID_ARGUMENT", "share input is invalid", 2);
  return new CLIError(mapped?.code ?? "INVALID_ARGUMENT", mapped ? mapped.code : "share operation failed", mapped?.exit ?? 2);
}
function inputUrl(value, stdin) {
  if (stdin || value === "-") return readBoundedUrlStdin();
  if (value === void 0 || value.length === 0) throw new CLIError("INVALID_ARGUMENT", "a share URL or - is required", 2);
  return Promise.resolve(value);
}
function assertTrustedShareOrigin(link2, expectedOrigin) {
  if (URL.canParse(link2) && new URL(link2).origin !== expectedOrigin) {
    throw new ShareReceiveError("origin-mismatch", "share link origin is not the trusted Share origin");
  }
}
async function inspectShareInputOnce(value, stdin, expectedOrigin, dependencies = {}) {
  const link2 = stdin || value === "-" ? await (dependencies.read ?? readBoundedUrlStdin)() : await inputUrl(value, false);
  try {
    parseNativeShareUrl(link2);
  } catch {
    assertTrustedShareOrigin(link2, expectedOrigin);
    return (dependencies.inspect ?? inspectShare)(link2, { expectedOrigin });
  }
  assertTrustedShareOrigin(link2, expectedOrigin);
  throw new CLIError("UNSUPPORTED_LINK", "native bearer links are opaque; receive the link to verify access", 2);
}
function jsonOutput(options, command) {
  return options.json === true || command.optsWithGlobals().json === true;
}
function relativeExpiryMs(value) {
  return /^\d+(m|h|d|w)$/.test(value) ? parseDuration(value) : void 0;
}
function renewDuration(value) {
  let ms;
  try {
    ms = parseDuration(value);
  } catch {
    throw new CLIError("INVALID_RENEW", `Invalid --renew "${value}". Use a duration such as 14d.`, 2);
  }
  if (!Number.isSafeInteger(ms) || ms <= 0 || ms > SHARE_RENEWAL_MAX_MS) {
    throw new CLIError("INVALID_RENEW", `--renew must be a duration of at most ${SHARE_RENEWAL_MAX_MS / 864e5} days (${SHARE_RENEWAL_MAX_MS / 864e5}d); nothing was shared`, 2);
  }
  return ms;
}
function expires(value, nowMs = Date.now()) {
  try {
    return new Date(nowMs + parseDuration(value));
  } catch {
    throw new CLIError("INVALID_ARGUMENT", "invalid expiry duration", 2);
  }
}
async function rememberPublishedShare(result, link2) {
  const record2 = { ...historyRecordForPublishedShare(result), link: link2 };
  try {
    if (shareServices.records === void 0) throw new Error("sender history is not configured");
    await shareServices.records.put(record2);
    return { record: record2, history: { recorded: true } };
  } catch (error) {
    const reason = shareHistoryReason(error);
    process.stderr.write(`Warning: share was published but not recorded in sender history (${reason}); future share list, share notify, and share revoke by ID will not find it. Keep share ID ${result.metadata.shareId} and CID ${result.link.cid}.
`);
    return { record: record2, history: { recorded: false, reason } };
  }
}
function assertInvitationsAvailable(outcome) {
  if (shareServices.shortLinkInvitations !== true) throw new CLIError("UNAVAILABLE", `${INVITATIONS_UNAVAILABLE_MESSAGE} ${outcome}`, 4);
}
async function notifyRecordedShare(record2, recipient, adapter, storage, published) {
  const result = await notifyShare({ shareId: record2.shareId, recipient, record: record2, adapter, checkDeliveryWindow: true });
  if (result.state !== "partial-failure" && storage !== void 0) {
    const mailbox = canonicalMailbox(recipient).email;
    if (!record2.deliveredRecipients?.includes(mailbox)) {
      try {
        if (storage.update === void 0) throw new Error("atomic sender history update is unavailable");
        const updated = await storage.update(record2.shareId, (current) => ({
          ...current,
          deliveredRecipients: current.deliveredRecipients?.includes(mailbox) ? current.deliveredRecipients : [...current.deliveredRecipients ?? [], mailbox]
        }));
        if (updated === void 0) throw new Error("sender history record was removed");
      } catch (error) {
        const reason = shareHistoryReason(error);
        const identifiers = published === void 0 ? "" : ` Keep share ID ${published.shareId} and CID ${published.cid}.`;
        process.stderr.write(`Warning: delivery succeeded, but could not record its confirmation in sender history (${reason}).${identifiers}
`);
      }
    }
  }
  return result;
}
function byteLimit(value) {
  if (value === void 0) return void 0;
  const parsed = Number(value);
  if (!Number.isSafeInteger(parsed) || parsed <= 0 || parsed > MAX_SHARE_STDIN_BYTES) throw new CLIError("MAX_BYTES_EXCEEDED", "--max-bytes must be between 1 byte and 95 MiB.", 7);
  return parsed;
}
function shareCeiling(target) {
  return target.kind === "bearer" ? MAX_SHARE_STDIN_BYTES : MAX_ADDRESSED_SHARE_BYTES;
}
function shareTooLarge(maxBytes, ceiling, together = false) {
  const defaultLimit = maxBytes === void 0 || maxBytes >= ceiling;
  const largest = ceiling === MAX_SHARE_STDIN_BYTES ? "95" : "71";
  const message = together ? defaultLimit ? `These files add up to more than ${largest} MiB. Share fewer at once or use smaller files.` : `These files add up to more than the --max-bytes limit you set (${maxBytes} bytes). Share fewer at once or raise --max-bytes, up to ${largest} MiB.` : defaultLimit ? ceiling === MAX_SHARE_STDIN_BYTES ? SHARE_TOO_LARGE_MESSAGE : ADDRESSED_SHARE_TOO_LARGE_FILE_MESSAGE : `This file is over the --max-bytes limit you set (${maxBytes} bytes). Use a smaller file or raise --max-bytes, up to ${largest} MiB.`;
  return new CLIError("MAX_BYTES_EXCEEDED", message, 7);
}
function mediaTypeFor(filename) {
  const extension = filename.toLowerCase().split(".").at(-1);
  return extension === "md" || extension === "markdown" ? "text/markdown" : extension === "txt" ? "text/plain" : extension === "html" || extension === "htm" ? "text/html" : extension === "json" ? "application/json" : extension === "css" ? "text/css" : extension === "js" ? "text/javascript" : extension === "jsx" ? "text/jsx" : extension === "tsx" ? "text/tsx" : "application/octet-stream";
}
function requestedActions(values) {
  const actions = values === void 0 || values.length === 0 ? ["read"] : values;
  if (actions.some((value) => value !== "read" && value !== "list" && value !== "edit")) throw new CLIError("INVALID_ARGUMENT", "--action must be read, list, or edit", 2);
  return [...new Set(actions)];
}
function assertAggregateInputLimit(inputs, maxBytes, ceiling) {
  const limit = Math.min(maxBytes ?? ceiling, ceiling);
  let total = 0;
  for (const input of inputs) {
    total += input.bytes.byteLength;
    if (!Number.isSafeInteger(total) || total > limit) throw shareTooLarge(maxBytes, ceiling, inputs.length > 1);
  }
}
async function runSharePublish(files, options, command) {
  try {
    const json = jsonOutput(options, command);
    if (options.ongoing === true) throw new CLIError("UNSUPPORTED_TARGET", ONGOING_UNAVAILABLE, 2);
    const resolvedTarget = await resolveShareTarget(options.to, shareServices.resolveXHandle);
    if (resolvedTarget.kind === "xAccount") {
      throw new CLIError("UNSUPPORTED_TARGET", `share publish does not address X accounts (x:${resolvedTarget.xAccountId}); nothing was shared`, 2);
    }
    const target = resolvedTarget;
    const renewMs = options.renew === void 0 ? void 0 : renewDuration(options.renew);
    if (renewMs !== void 0 && target.kind !== "bearer") throw new CLIError("INVALID_RENEW", "--renew is available only with --to anyone: an addressed share signs its expiry into its policy; nothing was shared", 2);
    const maxBytes = byteLimit(options.maxBytes);
    const ceiling = shareCeiling(target);
    if (files.length === 0 || files.includes("-") && files.length > 1) throw new CLIError("INVALID_ARGUMENT", "stdin must be the only publish input", 2);
    const name = files.length === 1 ? options.name : void 0;
    const actions = requestedActions(options.action);
    if (options.notify === true && !actions.includes("read")) throw new CLIError("INVALID_ARGUMENT", "--notify requires the read action; nothing was shared", 2);
    const credentialOptions = [options.credentialDescriptor, options.issuerDid, options.issuerKid];
    if (target.kind !== "email" && credentialOptions.some(Boolean)) {
      throw new CLIError("INVALID_ARGUMENT", "credential options require an exact email target", 2);
    }
    if (target.kind === "email" && credentialOptions.some(Boolean) && !credentialOptions.every(Boolean)) {
      throw new CLIError("INVALID_ARGUMENT", "--credential-descriptor, --issuer-did and --issuer-kid go together; give all three, or none to use the built-in OpenCredentials issuer", 2);
    }
    let credentialDescriptor;
    if (target.kind === "email" && options.credentialDescriptor) {
      try {
        credentialDescriptor = JSON.parse(await readFile2(options.credentialDescriptor, "utf8"));
      } catch {
        throw new CLIError("INVALID_ARGUMENT", "--credential-descriptor must be a readable JSON file; nothing was shared", 2);
      }
    }
    const folder = files.length === 1 && target.kind === "bearer" && options.prefix !== true && await isDirectoryInput(files[0]);
    let inputs;
    if (folder) {
      if (options.mediaType !== void 0 && options.mediaType.split(";")[0].trim().toLowerCase() !== "text/html") {
        throw new CLIError("INVALID_ARGUMENT", "a folder is published as text/html; drop --media-type", 2);
      }
      const bundle = await bundleHtmlFolder(files[0], { ...name === void 0 ? {} : { name }, ...maxBytes === void 0 ? {} : { maxBytes } });
      const notice = htmlFolderNotice(bundle);
      if (notice !== void 0) process.stderr.write(notice);
      inputs = [{ bytes: bundle.bytes, filename: bundle.filename }];
    } else {
      for (const file of files) if (await isDirectoryInput(file)) throw new CLIError("MAX_BYTES_EXCEEDED", FOLDER_NOT_AVAILABLE, 7);
      for (const file of files) shareInputFilename(file, name);
      inputs = await Promise.all(files.map((file) => readShareInput(file, name, Math.min(maxBytes ?? ceiling, ceiling)).catch((error) => {
        throw error instanceof Error && error.message === "MAX_BYTES_EXCEEDED" ? shareTooLarge(maxBytes, ceiling) : error;
      })));
    }
    assertAggregateInputLimit(inputs, maxBytes, ceiling);
    if (options.prefix && target.kind === "bearer") throw new CLIError("INVALID_ARGUMENT", "--prefix requires an addressed target", 2);
    if (target.kind === "bearer" && actions.includes("edit")) throw new CLIError("INVALID_ARGUMENT", `--action edit is not available with --to ${options.to}: a link can only be read; address a recipient to allow edits`, 2);
    if (inputs.length > 1 && target.kind === "bearer") throw new CLIError("UNSUPPORTED_LINK", "multiple files require an addressed target", 2);
    const artifact = artifactRequest(options, actions, inputs.length);
    if (inputs.length > 1 && !options.prefix) throw new CLIError("INVALID_ARGUMENT", "multiple files require --prefix", 2);
    if (options.notifyTo !== void 0 && (options.notify !== true || target.kind !== "emailDomain")) {
      throw new CLIError("INVALID_ARGUMENT", "--notify-to requires --to domain:<name> --notify", 2);
    }
    let notifyRecipient;
    if (options.notify === true && target.kind === "email") notifyRecipient = target.address;
    else if (options.notify === true && target.kind === "emailDomain") {
      const mailbox = options.notifyTo === void 0 ? void 0 : canonicalMailbox(options.notifyTo);
      if (mailbox === void 0 || mailbox.domain !== target.domain) {
        throw new CLIError("INVALID_ARGUMENT", "--to domain:<name> --notify requires --notify-to <email> at that exact domain (node 1.17.3+)", 2);
      }
      notifyRecipient = mailbox.email;
    } else if (options.notify === true) {
      throw new CLIError("INVALID_ARGUMENT", "--notify requires an email target, or a domain target with --notify-to on node 1.17.3+", 2);
    }
    if (notifyRecipient !== void 0) assertInvitationsAvailable("Nothing was shared and no invitation was sent.");
    const nowMs = Date.now();
    const result = await publishTargetShare({
      source: inputs[0].bytes,
      filename: inputs[0].filename,
      files: inputs.map((input) => ({ bytes: input.bytes, filename: input.filename, mediaType: mediaTypeFor(input.filename) })),
      mediaType: options.mediaType ?? mediaTypeFor(inputs[0].filename),
      allowBinary: options.binary === true,
      target,
      resourceKind: options.prefix || inputs.length > 1 ? "prefix" : "exact",
      actions,
      expiresAt: expires(options.expires ?? "7d", nowMs),
      now: () => nowMs,
      expiryWasExplicit: options.expires !== void 0,
      // The duration the user chose ("7d", or the default), so a rerun of the same choice resumes an open approval with its own absolute date.
      ...relativeExpiryMs(options.expires ?? "7d") === void 0 ? {} : { expiresInMs: relativeExpiryMs(options.expires ?? "7d") },
      origin: options.viewerOrigin,
      ...maxBytes === void 0 ? {} : { maxBytes },
      ...renewMs === void 0 ? {} : { renewMs },
      notify: options.notify === true,
      ...credentialDescriptor === void 0 ? {} : { credentialDescriptor, issuerDid: options.issuerDid, issuerKid: options.issuerKid },
      // The artifact request rides on the adapter call rather than through `publishTargetShare`, whose code is part of
      // the browser bundles (the web-sdk size ceiling counts every byte it carries).
      targetAdapter: artifact === void 0 || shareServices.targetAdapter === void 0 ? shareServices.targetAdapter : { publish: (request) => shareServices.targetAdapter.publish({ ...request, artifact }) }
    });
    if ("state" in result) {
      if (json) {
        writeJson({ protocol: "tinycloud-share", version: 1, authorization: authorizationRequiredJson(result) });
        process.exitCode = 6;
        return;
      }
      throw new CLIError(result.method === "openkey-device" ? "DEVICE_AUTH_REQUIRED" : "CLAIM_REQUIRED", "recipient authorization is required; continue through the configured authority adapter", 6);
    }
    const shown = shareServices.links === void 0 || result.link.kind !== "policy" ? { url: result.url, short: false } : await shareServices.links.show(result, { fullLink: options.fullLink === true });
    if (shown.notice !== void 0) process.stderr.write(`${shown.notice}
`);
    const { record: record2, history } = await rememberPublishedShare(result, shown.url);
    let notification;
    if (notifyRecipient !== void 0) {
      if (shareServices.delivery === void 0) throw new CLIError("AUTH_REQUIRED", "delivery authority is not configured", 3);
      if (!shown.short) {
        process.stderr.write(`${NOTIFY_NEEDS_SHORT_LINK_MESSAGE}
`);
        process.exitCode = 9;
      } else {
        notification = await notifyRecordedShare(record2, notifyRecipient, shareServices.delivery, history.recorded ? shareServices.records : void 0, { shareId: result.metadata.shareId, cid: result.link.cid });
        if (notification.state === "partial-failure") process.exitCode = 9;
        if (notification.reason === "delivery-window-expired") process.stderr.write(NOTIFY_WINDOW_MESSAGE);
      }
    }
    if (result.metadata.expiryClamped === true) process.stderr.write(`Share expiry clamped to session expiry (${result.metadata.expiresAt}).
`);
    if (json) writeJson({ ...redactPublishedShare(result), history, expiryClamped: result.metadata.expiryClamped === true, ...artifact === void 0 || result.metadata.artifact === void 0 ? {} : { artifactId: result.metadata.artifact.id, version: result.metadata.artifact.version, mode: result.metadata.artifact.mode }, ...notification === void 0 ? {} : { notification }, ...shown.notice === void 0 ? {} : { linkNotice: shown.notice } });
    else {
      if (result.metadata.artifact !== void 0) process.stderr.write(`Artifact ${result.metadata.artifact.id} v${result.metadata.artifact.version} (${result.metadata.artifact.mode})
`);
      publishHuman(shown.url);
    }
  } catch (error) {
    return handleError(shareCliError(error));
  }
}
async function runShareInspect(url, options, command) {
  try {
    const json = jsonOutput(options, command);
    const result = await inspectShareInputOnce(url, options.stdin === true, options.viewerOrigin);
    if (json) writeJson(result);
    else inspectHuman(result);
  } catch (error) {
    return handleError(shareCliError(error));
  }
}
async function runShareVersions(artifactId, options, command) {
  try {
    const json = jsonOutput(options, command);
    const id = assertArtifactId(artifactId);
    if (shareServices.artifactStore === void 0) throw new CLIError("AUTH_REQUIRED", "artifact storage is not configured", 3);
    const versions = await listArtifactVersions(await shareServices.artifactStore(), id);
    const pinned = /* @__PURE__ */ new Map();
    for (const record2 of await shareServices.records?.list() ?? []) {
      const path = parseArtifactVersionPath(record2.resource.path);
      if (path === void 0 || path.artifactId !== id) continue;
      const shares = pinned.get(path.version) ?? [];
      shares.push({ shareId: record2.shareId, target: record2.targetKind ?? record2.recipientMatcher.kind, expiresAt: record2.expiresAt, ...record2.revokedAt === void 0 ? {} : { revokedAt: record2.revokedAt } });
      pinned.set(path.version, shares);
    }
    const view = versions.map((version) => ({
      version: version.version,
      complete: version.complete,
      ...version.corrupt === true ? { corrupt: true } : {},
      ...version.manifest === void 0 ? {} : {
        createdAt: version.manifest.createdAt,
        parent: version.manifest.parent,
        ...version.manifest.note === void 0 ? {} : { note: version.manifest.note },
        files: version.manifest.files.map((file) => ({ path: file.path, sha256: file.sha256, bytes: file.bytes })),
        manifestSha256: version.manifestSha256
      },
      pinnedShares: pinned.get(version.version) ?? []
    }));
    if (json) writeJson({ protocol: "tinycloud-share", version: 1, artifactId: id, versions: view });
    else {
      process.stdout.write(view.map((entry) => `v${entry.version}	${entry.complete ? entry.createdAt ?? "" : entry.corrupt === true ? "corrupt" : "incomplete"}	${entry.pinnedShares.length} pinned share${entry.pinnedShares.length === 1 ? "" : "s"}${entry.note === void 0 ? "" : `	${entry.note}`}`).join("\n") + (view.length ? "\n" : ""));
    }
  } catch (error) {
    return handleError(shareCliError(error));
  }
}
async function runShareReceive(url, options, command) {
  try {
    const json = jsonOutput(options, command);
    if (options.stdout && json) throw new CLIError("INVALID_ARGUMENT", "--stdout and --json are mutually exclusive", 2);
    const maxBytes = byteLimit(options.maxBytes);
    const link2 = await inputUrl(url, options.stdin === true);
    let nativeLink = false;
    try {
      parseNativeShareUrl(link2);
      nativeLink = true;
    } catch {
    }
    if (nativeLink) {
      assertTrustedShareOrigin(link2, options.viewerOrigin);
      if (shareServices.nativeReader === void 0) throw new CLIError("AUTH_REQUIRED", "native TinyCloud receive is not configured", 3);
      const native = await shareServices.nativeReader(link2);
      if (maxBytes !== void 0 && native.bytes.byteLength > maxBytes) throw new CLIError("MAX_BYTES_EXCEEDED", "shared content exceeds max-bytes", 7);
      if (options.stdout) {
        process.stdout.write(Buffer.from(native.bytes));
        return;
      }
      const output2 = await writeShareOutput(options.output ?? ".", native.filename, native.bytes, options.force === true);
      if (json) writeJson({ protocol: "tinycloud-share", version: 1, path: output2, transport: "native" });
      else receiveHuman(output2);
      return;
    }
    assertTrustedShareOrigin(link2, options.viewerOrigin);
    const result = await receiveShare(link2, {
      expectedOrigin: options.viewerOrigin,
      ...maxBytes === void 0 ? {} : { maxContentBlobBytes: maxBytes }
    });
    if ("state" in result) {
      if (json) {
        writeJson({ protocol: "tinycloud-share", version: 1, authorization: authorizationRequiredJson(result) });
        process.exitCode = 6;
        return;
      }
      if (result.method === "email-claim") throw new CLIError("CLAIM_REQUIRED", "email-addressed shares cannot be opened with this version of the CLI yet; open the link in a web browser", 6);
      throw new CLIError(result.method === "openkey-device" ? "DEVICE_AUTH_REQUIRED" : "CLAIM_REQUIRED", "recipient authorization is required; resume through the configured authority adapter", 6);
    }
    if (options.stdout) {
      process.stdout.write(Buffer.from(result.bytes));
      return;
    }
    const output = await writeShareOutput(options.output ?? ".", result.metadata.display.filename ?? "share.md", result.bytes, options.force === true);
    if (json) receiveJson(result, output);
    else receiveHuman(output);
  } catch (error) {
    return handleError(shareCliError(error));
  }
}
async function runShareRenew(id, options, command) {
  try {
    const json = jsonOutput(options, command);
    if (shareServices.records === void 0) throw new CLIError("AUTH_REQUIRED", "sender history storage is not configured", 3);
    if (shareServices.renewBearer === void 0) throw new CLIError("AUTH_REQUIRED", "share renewal authority is not configured", 3);
    const record2 = await shareServices.records.get(id);
    if (record2 === void 0) throw new CLIError("NOT_FOUND", `no share ${id} in sender history`, 1);
    const renewed = await shareServices.renewBearer(record2, options.expires === void 0 ? void 0 : expires(options.expires));
    let history = { recorded: true };
    try {
      await shareServices.records.put(renewed.record);
    } catch (error) {
      history = { recorded: false, reason: shareHistoryReason(error) };
      process.stderr.write(`Warning: the share was renewed but the new link was not recorded in sender history (${history.reason}). Keep share ID ${renewed.record.shareId}.
`);
    }
    if (renewed.expiryClamped) process.stderr.write(`Share expiry clamped to session expiry (${renewed.record.expiresAt}).
`);
    if (json) {
      writeJson({ protocol: "tinycloud-share", version: 1, shareId: renewed.record.shareId, renewedFrom: record2.shareId, expiresAt: renewed.record.expiresAt, renewUntil: renewed.record.renewal?.renewUntil, expiryClamped: renewed.expiryClamped, history });
    } else publishHuman(renewed.record.link);
  } catch (error) {
    return handleError(shareCliError(error));
  }
}
async function runShareList(options, command) {
  try {
    const json = jsonOutput(options, command);
    if (shareServices.records === void 0) throw new CLIError("AUTH_REQUIRED", "sender history storage is not configured", 3);
    const result = await listShares(shareServices.records);
    if (json) writeJson({ protocol: "tinycloud-share", version: 1, shares: result });
    else process.stdout.write(result.map((item) => `${item.shareId}	${item.target}	${item.expiresAt}	${item.revoked ? "revoked" : Date.parse(item.expiresAt) < Date.now() ? "expired" : "active"}`).join("\n") + (result.length ? "\n" : ""));
  } catch (error) {
    return handleError(shareCliError(error));
  }
}
async function runShareShow(id, options, command) {
  try {
    const json = jsonOutput(options, command);
    if (options.revealLink && json) throw new CLIError("INVALID_ARGUMENT", "--reveal-link cannot be combined with --json", 2);
    if (shareServices.records === void 0) throw new CLIError("AUTH_REQUIRED", "sender history storage is not configured", 3);
    const result = await showShare({ storage: shareServices.records, shareId: id, revealLink: options.revealLink === true });
    if (json) writeJson({ protocol: "tinycloud-share", version: 1, share: result });
    else writeJson(result);
  } catch (error) {
    return handleError(shareCliError(error));
  }
}
async function runShareNotify(id, options, command) {
  try {
    const json = jsonOutput(options, command);
    assertInvitationsAvailable("No invitation was sent.");
    if (shareServices.delivery === void 0) throw new CLIError("AUTH_REQUIRED", "delivery authority is not configured", 3);
    if (shareServices.records === void 0) throw new CLIError("AUTH_REQUIRED", "sender history storage is not configured", 3);
    const record2 = await shareServices.records.get(id);
    if (record2 === void 0) throw new CLIError("NOT_FOUND", "share not found", 4);
    if (!record2.actions.includes("tinycloud.kv/get")) {
      throw new CLIError("INVALID_ARGUMENT", "share notify requires a stored share with the read action; no invitation was sent", 2);
    }
    if (shortLinkId(record2.link) === void 0) throw new CLIError("NO_SHORT_LINK", NOTIFY_NEEDS_SHORT_LINK_MESSAGE, 2);
    const mailbox = canonicalMailbox(options.to);
    if (mailbox === void 0) throw new ShareNotifyError("recipient is invalid");
    if (!recipientMatchesShareRecord(record2, mailbox.email)) throw new ShareNotifyError("recipient does not match the stored share target");
    if (record2.recipientMatcher.kind === "emailDomain" && shareDeliveryWindowExpiresAt(record2) > Date.now()) {
      if (shareServices.assertDomainDelivery === void 0) throw new CLIError("UNAVAILABLE", "could not verify TinyCloud node 1.17.3 domain delivery support; no invitation was sent", 4);
      await shareServices.assertDomainDelivery();
    }
    const result = await notifyRecordedShare(record2, options.to, shareServices.delivery, shareServices.records);
    if (json) writeJson(result);
    else process.stdout.write(`${result.state}
`);
    if (result.reason === "delivery-window-expired") process.stderr.write(NOTIFY_WINDOW_MESSAGE);
    if (result.state === "partial-failure") process.exitCode = 9;
  } catch (error) {
    return handleError(shareCliError(error, "notify"));
  }
}
async function runShareRevoke(id, options, command) {
  try {
    const json = jsonOutput(options, command);
    if (shareServices.records === void 0) throw new CLIError("AUTH_REQUIRED", "sender history storage is not configured", 3);
    const record2 = shareServices.getRecord ? await shareServices.getRecord(id) : await shareServices.records.get(id);
    if (record2 === void 0) throw new CLIError("NOT_FOUND", "share not found", 4);
    const result = await revokeShare({ record: record2, records: shareServices.records, adapter: shareServices.revocation, scope: options.ancestor ? "ancestor" : "direct" });
    if (result.state === "unsupported") {
      throw new CLIError("UNSUPPORTED_TARGET", result.reason, 2);
    }
    if (json) writeJson({ protocol: "tinycloud-share", version: 1, result });
    else process.stdout.write(`${result.state}
`);
  } catch (error) {
    return handleError(shareCliError(error));
  }
}
async function runShareUnlink(id, options, command) {
  try {
    const json = jsonOutput(options, command);
    if (shareServices.records === void 0) throw new CLIError("AUTH_REQUIRED", "sender history storage is not configured", 3);
    if (shareServices.links === void 0) throw new CLIError("AUTH_REQUIRED", "link authority is not configured", 3);
    const record2 = shareServices.getRecord ? await shareServices.getRecord(id) : await shareServices.records.get(id);
    if (record2 === void 0) throw new CLIError("NOT_FOUND", "share not found", 4);
    const linkId = shortLinkId(record2.link);
    if (linkId === void 0) throw new CLIError("NO_SHORT_LINK", "this share has no short link to delete: it was shared as a full link, or its link was not recorded", 2);
    let state;
    try {
      state = await shareServices.links.unlink(linkId);
    } catch (error) {
      throw new CLIError("UNAVAILABLE", `the short link was not deleted: ${linkFailureReason(error, "delete")}; try again shortly`, 4);
    }
    if (json) writeJson({ protocol: "tinycloud-share", version: 1, result: { state, shareId: record2.shareId } });
    else process.stdout.write(`${state}
`);
  } catch (error) {
    return handleError(shareCliError(error));
  }
}
async function runShareHistoryRecover(options, command) {
  try {
    const json = jsonOutput(options, command);
    const ctx = await ProfileManager.resolveContext(command.optsWithGlobals(), { storedSession: "unused" });
    const quarantined = await quarantineUnreadableProfileHistory(ctx.profile);
    if (json) writeJson({ protocol: "tinycloud-share", version: 1, result: { profile: ctx.profile, quarantined } });
    else process.stdout.write(quarantined === null ? "no unreadable sender history to recover\n" : `moved unreadable sender history to ${quarantined}
`);
  } catch (error) {
    return handleError(shareHistoryRecoverError(error));
  }
}
export {
  configureShareCommandServices,
  inspectShareInputOnce,
  parseShareTarget,
  registerShareCommand,
  resolveShareTarget,
  runShareHistoryRecover,
  runShareInspect,
  runShareList,
  runShareNotify,
  runSharePublish,
  runShareReceive,
  runShareRenew,
  runShareRevoke,
  runShareShow,
  runShareUnlink,
  runShareVersions,
  shareCliError,
  shareHistoryRecoverError
};
//# sourceMappingURL=share-LJFFNIV4.js.map