import {
  CLIError
} from "./chunk-CGKZ3QXJ.js";
import {
  ExitCode,
  safeInline
} from "./chunk-QMWSDNPC.js";

// src/feed/webhook.ts
import { createHmac } from "crypto";
import { lookup as dnsLookup } from "dns/promises";
import { constants as fsConstants } from "fs";
import { open } from "fs/promises";
import { isIP } from "net";
import { projectFeedResponseNotification } from "@tinycloud/sdk-services/feed";
var FEED_WEBHOOK_TIMEOUT_MS = 15e3;
var MIN_FEED_WEBHOOK_TIMEOUT_MS = 1e3;
var MAX_FEED_WEBHOOK_TIMEOUT_MS = 6e4;
var MAX_FEED_WEBHOOK_SECRET_BYTES = 4096;
var LOCAL_LOOPBACK_HOSTS = /* @__PURE__ */ new Set(["localhost", "127.0.0.1", "[::1]", "::1"]);
var LOOPBACK_IP_ADDRESSES = /* @__PURE__ */ new Set(["127.0.0.1", "::1"]);
var BASE64_PATTERN = /^[A-Za-z0-9+/]+={0,2}$/;
var CONTROL_CHAR_PATTERN = /[\u0000-\u001f\u007f]/;
function invalidInput(message) {
  return new CLIError("INVALID_INPUT", message, ExitCode.USAGE_ERROR);
}
function parseIpv4Octets(addr) {
  const parts = addr.split(".");
  if (parts.length !== 4) return void 0;
  const nums = [];
  for (const part of parts) {
    if (!/^(0|[1-9]\d{0,2})$/.test(part)) return void 0;
    const value = Number(part);
    if (value < 0 || value > 255) return void 0;
    nums.push(value);
  }
  return [nums[0], nums[1], nums[2], nums[3]];
}
function parseIpv6Hextets(addr) {
  const doubleColonIndex = addr.indexOf("::");
  if (doubleColonIndex !== addr.lastIndexOf("::")) return void 0;
  const [headRaw, tailRaw] = doubleColonIndex === -1 ? [addr, void 0] : [addr.slice(0, doubleColonIndex), addr.slice(doubleColonIndex + 2)];
  const parseSide = (segment) => {
    if (!segment) return [];
    const parts = segment.split(":");
    const hextets = [];
    for (let i = 0; i < parts.length; i += 1) {
      const part = parts[i];
      if (part.includes(".")) {
        if (i !== parts.length - 1) return void 0;
        const octets = parseIpv4Octets(part);
        if (!octets) return void 0;
        hextets.push(octets[0] << 8 | octets[1], octets[2] << 8 | octets[3]);
      } else {
        if (!/^[0-9a-f]{1,4}$/i.test(part)) return void 0;
        hextets.push(Number.parseInt(part, 16));
      }
    }
    return hextets;
  };
  const head = parseSide(headRaw);
  const tail = parseSide(tailRaw);
  if (!head || !tail) return void 0;
  if (tailRaw === void 0) {
    return head.length === 8 ? head : void 0;
  }
  const missing = 8 - head.length - tail.length;
  if (missing < 1) return void 0;
  return [...head, ...Array(missing).fill(0), ...tail];
}
function isBlockedWebhookIp(hostname) {
  const bare = hostname.startsWith("[") && hostname.endsWith("]") ? hostname.slice(1, -1) : hostname;
  if (bare.includes("%")) return true;
  const family = isIP(bare);
  if (family === 4) {
    const octets = parseIpv4Octets(bare);
    if (!octets) return true;
    const [a, b] = octets;
    return a === 0 || a === 169 && b === 254;
  }
  if (family === 6) {
    const hextets = parseIpv6Hextets(bare);
    if (!hextets) return true;
    if (hextets.every((h) => h === 0)) return true;
    if ((hextets[0] & 65472) === 65152) return true;
    if (hextets[0] === 64768 && hextets[1] === 3778 && hextets[2] === 0 && hextets[3] === 0 && hextets[4] === 0 && hextets[5] === 0 && hextets[6] === 0 && hextets[7] === 596) {
      return true;
    }
    if (hextets[0] === 0 && hextets[1] === 0 && hextets[2] === 0 && hextets[3] === 0 && hextets[4] === 0 && hextets[5] === 65535) {
      const a = hextets[6] >> 8;
      const b = hextets[6] & 255;
      return a === 0 || a === 169 && b === 254 || a === 127;
    }
  }
  return false;
}
async function verifyLocalhostLoopback(rawUrl, lookupImpl = (hostname) => dnsLookup(hostname, { all: true, verbatim: true })) {
  const parsed = new URL(rawUrl);
  if (parsed.protocol !== "http:" || parsed.hostname.toLowerCase() !== "localhost") {
    return;
  }
  let resolved;
  try {
    resolved = await lookupImpl(parsed.hostname);
  } catch {
    throw invalidInput("--webhook http://localhost did not resolve to local loopback");
  }
  if (resolved.length === 0 || !resolved.every((entry) => LOOPBACK_IP_ADDRESSES.has(entry.address.toLowerCase()))) {
    throw invalidInput("--webhook http://localhost must resolve strictly to 127.0.0.1 or ::1");
  }
}
function parseFeedWebhookUrl(rawUrl) {
  if (CONTROL_CHAR_PATTERN.test(rawUrl)) {
    throw invalidInput("--webhook URL must not contain control characters");
  }
  let parsed;
  try {
    parsed = new URL(rawUrl);
  } catch {
    throw invalidInput("--webhook must be a valid URL");
  }
  if (parsed.username !== "" || parsed.password !== "") {
    throw invalidInput("--webhook URL must not include embedded credentials");
  }
  const hostname = parsed.hostname.toLowerCase();
  if (!hostname) {
    throw invalidInput("--webhook must include a hostname");
  }
  if (isBlockedWebhookIp(hostname)) {
    throw invalidInput("--webhook URL must not target link-local, metadata, or unspecified IP addresses");
  }
  if (parsed.protocol === "https:") {
    return parsed.toString();
  }
  if (parsed.protocol === "http:" && LOCAL_LOOPBACK_HOSTS.has(hostname)) {
    return parsed.toString();
  }
  throw invalidInput("--webhook must use https:// (http:// is allowed only for localhost, 127.0.0.1, or [::1])");
}
function parseFeedWebhookFormat(rawFormat) {
  if (rawFormat === void 0) return "standard";
  if (rawFormat === "standard" || rawFormat === "openbot") return rawFormat;
  throw invalidInput('--webhook-format must be "standard" or "openbot"');
}
function resolveStandardWebhookKey(secret) {
  if (!secret.startsWith("whsec_")) return Buffer.from(secret, "utf8");
  const encoded = secret.slice("whsec_".length);
  if (!encoded || encoded.length % 4 === 1 || !BASE64_PATTERN.test(encoded)) {
    throw invalidInput("Webhook secret with whsec_ prefix must contain valid base64 bytes");
  }
  const decoded = Buffer.from(encoded, "base64");
  if (decoded.length === 0) {
    throw invalidInput("Webhook secret with whsec_ prefix must not be empty");
  }
  return decoded;
}
async function readFeedWebhookSecret(filePath, format = "standard") {
  if (!filePath.trim()) {
    throw invalidInput("--webhook-secret-file must be a non-empty file path");
  }
  const openFlags = fsConstants.O_RDONLY | (fsConstants.O_NOFOLLOW ?? 0) | (fsConstants.O_NONBLOCK ?? 0);
  let handle;
  try {
    handle = await open(filePath, openFlags);
  } catch (error) {
    if (error?.code === "ELOOP") {
      throw invalidInput("--webhook-secret-file must not be a symlink");
    }
    throw invalidInput("Could not read a valid webhook secret file");
  }
  let raw;
  try {
    const info = await handle.stat();
    if (!info.isFile()) {
      throw invalidInput("--webhook-secret-file must point to a regular file");
    }
    if (process.platform !== "win32") {
      const uid = typeof process.getuid === "function" ? process.getuid() : void 0;
      if (uid !== void 0 && info.uid !== uid) {
        throw invalidInput("--webhook-secret-file must be owned by the current user");
      }
      if ((info.mode & 63) !== 0) {
        throw invalidInput("--webhook-secret-file must have owner-only permissions (for example chmod 600)");
      }
    }
    if (info.size > MAX_FEED_WEBHOOK_SECRET_BYTES) {
      throw invalidInput(`--webhook-secret-file must not exceed ${MAX_FEED_WEBHOOK_SECRET_BYTES} bytes`);
    }
    const buffer = Buffer.allocUnsafe(MAX_FEED_WEBHOOK_SECRET_BYTES + 1);
    let totalRead = 0;
    while (totalRead < buffer.length) {
      const { bytesRead } = await handle.read(buffer, totalRead, buffer.length - totalRead, totalRead);
      if (bytesRead === 0) break;
      totalRead += bytesRead;
    }
    if (totalRead > MAX_FEED_WEBHOOK_SECRET_BYTES) {
      throw invalidInput(`--webhook-secret-file must not exceed ${MAX_FEED_WEBHOOK_SECRET_BYTES} bytes`);
    }
    raw = buffer.subarray(0, totalRead).toString("utf8");
  } catch (error) {
    if (error instanceof CLIError) throw error;
    throw invalidInput("Could not read a valid webhook secret file");
  } finally {
    await handle.close();
  }
  const secret = raw.replace(/\r?\n$/, "");
  if (/[\r\n\0]/.test(secret)) {
    throw invalidInput("--webhook-secret-file must be a single line without control characters");
  }
  if (secret.trim().length === 0) {
    throw invalidInput("Webhook secret file must not be empty");
  }
  if (format === "standard") {
    resolveStandardWebhookKey(secret);
  }
  return secret;
}
async function resolveFeedWebhookConfig(options, deps = {}) {
  if (options.webhook !== void 0 && options.runner !== void 0) {
    throw invalidInput("--webhook and --runner cannot be used together");
  }
  if (options.webhook === void 0) {
    if (options.webhookSecretFile !== void 0) {
      throw invalidInput("--webhook-secret-file requires --webhook");
    }
    if (options.webhookFormat !== void 0) {
      throw invalidInput("--webhook-format requires --webhook");
    }
    return void 0;
  }
  if (options.webhookSecretFile === void 0) {
    throw invalidInput("--webhook requires --webhook-secret-file");
  }
  const format = parseFeedWebhookFormat(options.webhookFormat);
  const url = parseFeedWebhookUrl(options.webhook);
  await verifyLocalhostLoopback(url, deps.lookupImpl);
  const secret = await readFeedWebhookSecret(options.webhookSecretFile, format);
  return { url, secret, format };
}
function sanitizeHeaderToken(value) {
  const cleaned = value.replace(/[^A-Za-z0-9._-]/g, "_");
  return cleaned.length > 0 ? cleaned : "unknown";
}
function buildFeedWebhookEnvelope(response, now = () => /* @__PURE__ */ new Date()) {
  const projected = projectFeedResponseNotification(response);
  return {
    type: "tinycloud.feed.response",
    occurredAt: projected.createdAt || now().toISOString(),
    data: projected
  };
}
function signWebhookPayload(options) {
  const ts = String(options.timestampSeconds ?? Math.floor(Date.now() / 1e3));
  const token = sanitizeHeaderToken(options.deliveryToken);
  if (options.format === "openbot") {
    const deliveryId = `${sanitizeHeaderToken(options.openbotPrefix)}-${token}`;
    const digest2 = createHmac("sha256", Buffer.from(options.secret, "utf8")).update(`${ts}.${deliveryId}.${options.body}`, "utf8").digest("hex");
    return {
      "x-openbot-timestamp": ts,
      "x-openbot-delivery-id": deliveryId,
      "x-openbot-signature": `sha256=${digest2}`
    };
  }
  const webhookId = `msg_${token}`;
  const key = resolveStandardWebhookKey(options.secret);
  const digest = createHmac("sha256", key).update(`${webhookId}.${ts}.${options.body}`, "utf8").digest("base64");
  return {
    "webhook-id": webhookId,
    "webhook-timestamp": ts,
    "webhook-signature": `v1,${digest}`
  };
}
function signFeedWebhook(options) {
  return signWebhookPayload({
    format: options.format,
    secret: options.secret,
    deliveryToken: options.responseId,
    openbotPrefix: "feed",
    body: options.body,
    timestampSeconds: options.timestampSeconds
  });
}
function classifyFetchError(error, timedOut, callerAborted) {
  if (timedOut) return "timeout";
  if (callerAborted) return "aborted";
  const inspect = (value) => {
    if (value instanceof Error) {
      const causeText = "cause" in value ? inspect(value.cause) : "";
      return `${value.name} ${value.message} ${causeText}`.toLowerCase();
    }
    return "";
  };
  if (inspect(error).includes("redirect")) return "redirect rejected";
  return "network error";
}
function defaultWarning(line) {
  process.stderr.write(`${line}
`);
}
async function deliverSignedWebhookPayload(config, payload, options = {}) {
  const timeoutMs = options.timeoutMs ?? FEED_WEBHOOK_TIMEOUT_MS;
  if (typeof timeoutMs !== "number" || !Number.isFinite(timeoutMs) || !Number.isInteger(timeoutMs) || timeoutMs < MIN_FEED_WEBHOOK_TIMEOUT_MS || timeoutMs > MAX_FEED_WEBHOOK_TIMEOUT_MS) {
    throw invalidInput(
      `Webhook timeout must be an integer between ${MIN_FEED_WEBHOOK_TIMEOUT_MS} and ${MAX_FEED_WEBHOOK_TIMEOUT_MS} ms`
    );
  }
  if (options.signal?.aborted) return "unconfirmed";
  const now = options.now ?? (() => /* @__PURE__ */ new Date());
  const fetchImpl = options.fetchImpl ?? fetch;
  const warn = options.onWarning ?? defaultWarning;
  try {
    await verifyLocalhostLoopback(config.url, options.lookupImpl);
  } catch {
    warn(`${payload.warningLabel} (loopback check failed)`);
    return "unconfirmed";
  }
  const headers = signWebhookPayload({
    format: config.format,
    secret: config.secret,
    deliveryToken: payload.deliveryToken,
    openbotPrefix: payload.openbotPrefix,
    body: payload.body,
    timestampSeconds: Math.floor(now().getTime() / 1e3)
  });
  const controller = new AbortController();
  let timedOut = false;
  const onAbort = () => controller.abort();
  options.signal?.addEventListener("abort", onAbort, { once: true });
  const timer = setTimeout(() => {
    timedOut = true;
    controller.abort();
  }, timeoutMs);
  timer.unref?.();
  try {
    const reply = await fetchImpl(config.url, {
      method: "POST",
      headers: {
        "content-type": "application/json",
        ...headers
      },
      body: payload.body,
      redirect: "error",
      signal: controller.signal
    });
    try {
      await reply.body?.cancel();
    } catch {
    }
    if (reply.status >= 200 && reply.status < 300) {
      return "delivered";
    }
    warn(`${payload.warningLabel} (status ${reply.status})`);
    return "unconfirmed";
  } catch (error) {
    const reason = classifyFetchError(error, timedOut, options.signal?.aborted === true);
    warn(`${payload.warningLabel} (${reason})`);
    return "unconfirmed";
  } finally {
    clearTimeout(timer);
    options.signal?.removeEventListener("abort", onAbort);
  }
}
async function deliverFeedWebhook(config, response, options = {}) {
  const now = options.now ?? (() => /* @__PURE__ */ new Date());
  const envelope = response.kind === "direct_message" ? { type: "tinycloud.feed.direct_message", occurredAt: response.createdAt, data: response } : buildFeedWebhookEnvelope(response, now);
  const id = response.kind === "direct_message" ? response.messageId : response.responseId;
  return deliverSignedWebhookPayload(
    config,
    {
      deliveryToken: id,
      openbotPrefix: "feed",
      body: JSON.stringify(envelope),
      warningLabel: `feed watch: webhook delivery failed for response ${safeInline(id)}`
    },
    { ...options, now }
  );
}

export {
  FEED_WEBHOOK_TIMEOUT_MS,
  MIN_FEED_WEBHOOK_TIMEOUT_MS,
  MAX_FEED_WEBHOOK_TIMEOUT_MS,
  MAX_FEED_WEBHOOK_SECRET_BYTES,
  verifyLocalhostLoopback,
  parseFeedWebhookUrl,
  parseFeedWebhookFormat,
  readFeedWebhookSecret,
  resolveFeedWebhookConfig,
  buildFeedWebhookEnvelope,
  signWebhookPayload,
  signFeedWebhook,
  deliverSignedWebhookPayload,
  deliverFeedWebhook
};
//# sourceMappingURL=chunk-CYLQTP6E.js.map