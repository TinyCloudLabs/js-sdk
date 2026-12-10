import { createHmac } from "node:crypto";
import { lookup as dnsLookup } from "node:dns/promises";
import { constants as fsConstants } from "node:fs";
import { open } from "node:fs/promises";
import { isIP } from "node:net";
import { projectFeedResponseNotification, type FeedResponse, type FeedWatchEvent } from "@tinycloud/sdk-services/feed";
import { ExitCode } from "../config/constants.js";
import { CLIError } from "../output/errors.js";
import { safeInline } from "../output/safe-text.js";

export type FeedWebhookFormat = "standard" | "openbot";

export interface FeedWebhookConfig {
  readonly url: string;
  readonly secret: string;
  readonly format: FeedWebhookFormat;
}

export interface FeedWebhookEnvelope {
  readonly type: "tinycloud.feed.response";
  readonly occurredAt: string;
  readonly data: FeedResponse;
}

export interface FeedWebhookCliOptions {
  readonly runner?: string;
  readonly webhook?: string;
  readonly webhookSecretFile?: string;
  readonly webhookFormat?: string;
}

export type WebhookLookup = (hostname: string) => Promise<readonly { address: string }[]>;
export type WebhookFetch = (input: string | URL | Request, init?: RequestInit) => Promise<Response>;

export interface ResolveFeedWebhookConfigDeps {
  readonly lookupImpl?: WebhookLookup;
}

export interface DeliverFeedWebhookOptions {
  readonly signal?: AbortSignal;
  readonly timeoutMs?: number;
  readonly fetchImpl?: WebhookFetch;
  readonly lookupImpl?: WebhookLookup;
  readonly now?: () => Date;
  readonly onWarning?: (line: string) => void;
}

export const FEED_WEBHOOK_TIMEOUT_MS = 15_000;
export const MIN_FEED_WEBHOOK_TIMEOUT_MS = 1_000;
export const MAX_FEED_WEBHOOK_TIMEOUT_MS = 60_000;
export const MAX_FEED_WEBHOOK_SECRET_BYTES = 4_096;

const LOCAL_LOOPBACK_HOSTS = new Set(["localhost", "127.0.0.1", "[::1]", "::1"]);
const LOOPBACK_IP_ADDRESSES = new Set(["127.0.0.1", "::1"]);
const BASE64_PATTERN = /^[A-Za-z0-9+/]+={0,2}$/;
const CONTROL_CHAR_PATTERN = /[\u0000-\u001f\u007f]/;

function invalidInput(message: string): CLIError {
  return new CLIError("INVALID_INPUT", message, ExitCode.USAGE_ERROR);
}

function parseIpv4Octets(addr: string): [number, number, number, number] | undefined {
  const parts = addr.split(".");
  if (parts.length !== 4) return undefined;
  const nums: number[] = [];
  for (const part of parts) {
    if (!/^(0|[1-9]\d{0,2})$/.test(part)) return undefined;
    const value = Number(part);
    if (value < 0 || value > 255) return undefined;
    nums.push(value);
  }
  return [nums[0]!, nums[1]!, nums[2]!, nums[3]!];
}

function parseIpv6Hextets(addr: string): number[] | undefined {
  const doubleColonIndex = addr.indexOf("::");
  if (doubleColonIndex !== addr.lastIndexOf("::")) return undefined;
  const [headRaw, tailRaw] = doubleColonIndex === -1
    ? [addr, undefined]
    : [addr.slice(0, doubleColonIndex), addr.slice(doubleColonIndex + 2)];

  const parseSide = (segment: string | undefined): number[] | undefined => {
    if (!segment) return [];
    const parts = segment.split(":");
    const hextets: number[] = [];
    for (let i = 0; i < parts.length; i += 1) {
      const part = parts[i]!;
      if (part.includes(".")) {
        if (i !== parts.length - 1) return undefined;
        const octets = parseIpv4Octets(part);
        if (!octets) return undefined;
        hextets.push((octets[0] << 8) | octets[1], (octets[2] << 8) | octets[3]);
      } else {
        if (!/^[0-9a-f]{1,4}$/i.test(part)) return undefined;
        hextets.push(Number.parseInt(part, 16));
      }
    }
    return hextets;
  };

  const head = parseSide(headRaw);
  const tail = parseSide(tailRaw);
  if (!head || !tail) return undefined;
  if (tailRaw === undefined) {
    return head.length === 8 ? head : undefined;
  }
  const missing = 8 - head.length - tail.length;
  if (missing < 1) return undefined;
  return [...head, ...Array<number>(missing).fill(0), ...tail];
}

function isBlockedWebhookIp(hostname: string): boolean {
  const bare = hostname.startsWith("[") && hostname.endsWith("]") ? hostname.slice(1, -1) : hostname;
  if (bare.includes("%")) return true;
  const family = isIP(bare);
  if (family === 4) {
    const octets = parseIpv4Octets(bare);
    if (!octets) return true;
    const [a, b] = octets;
    return a === 0 || (a === 169 && b === 254);
  }
  if (family === 6) {
    const hextets = parseIpv6Hextets(bare);
    if (!hextets) return true;
    if (hextets.every((h) => h === 0)) return true;
    if ((hextets[0]! & 0xffc0) === 0xfe80) return true;
    if (
      hextets[0] === 0xfd00 && hextets[1] === 0x0ec2 && hextets[2] === 0 && hextets[3] === 0
      && hextets[4] === 0 && hextets[5] === 0 && hextets[6] === 0 && hextets[7] === 0x0254
    ) {
      return true;
    }
    if (
      hextets[0] === 0 && hextets[1] === 0 && hextets[2] === 0 && hextets[3] === 0
      && hextets[4] === 0 && hextets[5] === 0xffff
    ) {
      const a = hextets[6]! >> 8;
      const b = hextets[6]! & 0xff;
      return a === 0 || (a === 169 && b === 254) || a === 127;
    }
  }
  return false;
}

/** Ensure http://localhost only targets local loopback addresses (prevents off-host cleartext HTTP). */
export async function verifyLocalhostLoopback(
  rawUrl: string,
  lookupImpl: WebhookLookup = (hostname) => dnsLookup(hostname, { all: true, verbatim: true }),
): Promise<void> {
  const parsed = new URL(rawUrl);
  if (parsed.protocol !== "http:" || parsed.hostname.toLowerCase() !== "localhost") {
    return;
  }
  let resolved: readonly { address: string }[];
  try {
    resolved = await lookupImpl(parsed.hostname);
  } catch {
    throw invalidInput("--webhook http://localhost did not resolve to local loopback");
  }
  if (
    resolved.length === 0
    || !resolved.every((entry) => LOOPBACK_IP_ADDRESSES.has(entry.address.toLowerCase()))
  ) {
    throw invalidInput("--webhook http://localhost must resolve strictly to 127.0.0.1 or ::1");
  }
}

/** Validate a webhook endpoint URL: HTTPS required, HTTP allowed only on local loopback, no credentials or blocked IPs. */
export function parseFeedWebhookUrl(rawUrl: string): string {
  if (CONTROL_CHAR_PATTERN.test(rawUrl)) {
    throw invalidInput("--webhook URL must not contain control characters");
  }
  let parsed: URL;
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

export function parseFeedWebhookFormat(rawFormat: string | undefined): FeedWebhookFormat {
  if (rawFormat === undefined) return "standard";
  if (rawFormat === "standard" || rawFormat === "openbot") return rawFormat;
  throw invalidInput('--webhook-format must be "standard" or "openbot"');
}

/** Decode the Standard Webhooks signing key (`whsec_<base64>` or raw UTF-8 bytes). */
function resolveStandardWebhookKey(secret: string): Buffer {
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

/** Read a single-line UTF-8 signing secret from an owner-only regular file without following symlinks. */
export async function readFeedWebhookSecret(filePath: string, format: FeedWebhookFormat = "standard"): Promise<string> {
  if (!filePath.trim()) {
    throw invalidInput("--webhook-secret-file must be a non-empty file path");
  }
  const openFlags = fsConstants.O_RDONLY | (fsConstants.O_NOFOLLOW ?? 0) | (fsConstants.O_NONBLOCK ?? 0);
  let handle: Awaited<ReturnType<typeof open>>;
  try {
    handle = await open(filePath, openFlags);
  } catch (error) {
    if ((error as NodeJS.ErrnoException | null)?.code === "ELOOP") {
      throw invalidInput("--webhook-secret-file must not be a symlink");
    }
    throw invalidInput("Could not read a valid webhook secret file");
  }
  let raw: string;
  try {
    const info = await handle.stat();
    if (!info.isFile()) {
      throw invalidInput("--webhook-secret-file must point to a regular file");
    }
    if (process.platform !== "win32") {
      const uid = typeof process.getuid === "function" ? process.getuid() : undefined;
      if (uid !== undefined && info.uid !== uid) {
        throw invalidInput("--webhook-secret-file must be owned by the current user");
      }
      if ((info.mode & 0o077) !== 0) {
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

/** Validate and load webhook delivery options from CLI flags, failing closed on invalid combinations. */
export async function resolveFeedWebhookConfig(
  options: FeedWebhookCliOptions,
  deps: ResolveFeedWebhookConfigDeps = {},
): Promise<FeedWebhookConfig | undefined> {
  if (options.webhook !== undefined && options.runner !== undefined) {
    throw invalidInput("--webhook and --runner cannot be used together");
  }
  if (options.webhook === undefined) {
    if (options.webhookSecretFile !== undefined) {
      throw invalidInput("--webhook-secret-file requires --webhook");
    }
    if (options.webhookFormat !== undefined) {
      throw invalidInput("--webhook-format requires --webhook");
    }
    return undefined;
  }
  if (options.webhookSecretFile === undefined) {
    throw invalidInput("--webhook requires --webhook-secret-file");
  }
  const format = parseFeedWebhookFormat(options.webhookFormat);
  const url = parseFeedWebhookUrl(options.webhook);
  await verifyLocalhostLoopback(url, deps.lookupImpl);
  const secret = await readFeedWebhookSecret(options.webhookSecretFile, format);
  return { url, secret, format };
}

function sanitizeHeaderToken(value: string): string {
  const cleaned = value.replace(/[^A-Za-z0-9._-]/g, "_");
  return cleaned.length > 0 ? cleaned : "unknown";
}

export function buildFeedWebhookEnvelope(
  response: FeedResponse,
  now: () => Date = () => new Date(),
): FeedWebhookEnvelope {
  const projected = projectFeedResponseNotification(response);
  return {
    type: "tinycloud.feed.response",
    occurredAt: projected.createdAt || now().toISOString(),
    data: projected,
  };
}

export function signWebhookPayload(options: {
  readonly format: FeedWebhookFormat;
  readonly secret: string;
  readonly deliveryToken: string;
  readonly openbotPrefix: string;
  readonly body: string;
  readonly timestampSeconds?: number;
}): Record<string, string> {
  const ts = String(options.timestampSeconds ?? Math.floor(Date.now() / 1000));
  const token = sanitizeHeaderToken(options.deliveryToken);
  if (options.format === "openbot") {
    const deliveryId = `${sanitizeHeaderToken(options.openbotPrefix)}-${token}`;
    const digest = createHmac("sha256", Buffer.from(options.secret, "utf8"))
      .update(`${ts}.${deliveryId}.${options.body}`, "utf8")
      .digest("hex");
    return {
      "x-openbot-timestamp": ts,
      "x-openbot-delivery-id": deliveryId,
      "x-openbot-signature": `sha256=${digest}`,
    };
  }
  const webhookId = `msg_${token}`;
  const key = resolveStandardWebhookKey(options.secret);
  const digest = createHmac("sha256", key)
    .update(`${webhookId}.${ts}.${options.body}`, "utf8")
    .digest("base64");
  return {
    "webhook-id": webhookId,
    "webhook-timestamp": ts,
    "webhook-signature": `v1,${digest}`,
  };
}

export function signFeedWebhook(options: {
  readonly format: FeedWebhookFormat;
  readonly secret: string;
  readonly responseId: string;
  readonly body: string;
  readonly timestampSeconds?: number;
}): Record<string, string> {
  return signWebhookPayload({
    format: options.format,
    secret: options.secret,
    deliveryToken: options.responseId,
    openbotPrefix: "feed",
    body: options.body,
    timestampSeconds: options.timestampSeconds,
  });
}

function classifyFetchError(error: unknown, timedOut: boolean, callerAborted: boolean): string {
  if (timedOut) return "timeout";
  if (callerAborted) return "aborted";
  const inspect = (value: unknown): string => {
    if (value instanceof Error) {
      const causeText = "cause" in value ? inspect((value as { cause?: unknown }).cause) : "";
      return `${value.name} ${value.message} ${causeText}`.toLowerCase();
    }
    return "";
  };
  if (inspect(error).includes("redirect")) return "redirect rejected";
  return "network error";
}

function defaultWarning(line: string): void {
  process.stderr.write(`${line}\n`);
}

/**
 * Deliver one serialized JSON envelope over HTTP POST with HMAC signatures.
 * HTTP 2xx confirms delivery; redirects are rejected and response bodies are never read or logged.
 */
export async function deliverSignedWebhookPayload(
  config: FeedWebhookConfig,
  payload: {
    readonly deliveryToken: string;
    readonly openbotPrefix: string;
    readonly body: string;
    readonly warningLabel: string;
  },
  options: DeliverFeedWebhookOptions = {},
): Promise<"delivered" | "unconfirmed"> {
  const timeoutMs = options.timeoutMs ?? FEED_WEBHOOK_TIMEOUT_MS;
  if (
    typeof timeoutMs !== "number"
    || !Number.isFinite(timeoutMs)
    || !Number.isInteger(timeoutMs)
    || timeoutMs < MIN_FEED_WEBHOOK_TIMEOUT_MS
    || timeoutMs > MAX_FEED_WEBHOOK_TIMEOUT_MS
  ) {
    throw invalidInput(
      `Webhook timeout must be an integer between ${MIN_FEED_WEBHOOK_TIMEOUT_MS} and ${MAX_FEED_WEBHOOK_TIMEOUT_MS} ms`,
    );
  }
  if (options.signal?.aborted) return "unconfirmed";
  const now = options.now ?? (() => new Date());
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
    timestampSeconds: Math.floor(now().getTime() / 1000),
  });

  // Combine caller abort and request timeout without AbortSignal.any (Node 20.0 floor).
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
        ...headers,
      },
      body: payload.body,
      redirect: "error",
      signal: controller.signal,
    });
    try {
      await reply.body?.cancel();
    } catch {
      // Ignore body cancellation failures; never read or log response body text.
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

/**
 * Deliver one feed response over HTTP POST with HMAC signatures.
 * HTTP 2xx confirms delivery; any other outcome returns "unconfirmed" so the
 * durable ledger preserves at-most-once semantics without automatic resends.
 */
export async function deliverFeedWebhook(
  config: FeedWebhookConfig,
  response: FeedWatchEvent,
  options: DeliverFeedWebhookOptions = {},
): Promise<"delivered" | "unconfirmed"> {
  const now = options.now ?? (() => new Date());
  const envelope = response.kind === "direct_message"
    ? { type: "tinycloud.feed.direct_message", occurredAt: response.createdAt, data: response }
    : buildFeedWebhookEnvelope(response, now);
  const id = response.kind === "direct_message" ? response.messageId : response.responseId;
  return deliverSignedWebhookPayload(
    config,
    {
      deliveryToken: id,
      openbotPrefix: "feed",
      body: JSON.stringify(envelope),
      warningLabel: `feed watch: webhook delivery failed for response ${safeInline(id)}`,
    },
    { ...options, now },
  );
}
