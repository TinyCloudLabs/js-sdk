import { createHmac } from "node:crypto";
import { readFile, stat } from "node:fs/promises";
import type { FeedResponse } from "@tinycloud/sdk-services/feed";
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

export interface DeliverFeedWebhookOptions {
  readonly signal?: AbortSignal;
  readonly timeoutMs?: number;
  readonly fetchImpl?: typeof fetch;
  readonly now?: () => Date;
  readonly onWarning?: (line: string) => void;
}

export const FEED_WEBHOOK_TIMEOUT_MS = 15_000;

const LOCAL_LOOPBACK_HOSTS = new Set(["localhost", "127.0.0.1", "[::1]", "::1"]);
const BASE64_PATTERN = /^[A-Za-z0-9+/]+={0,2}$/;

function invalidInput(message: string): CLIError {
  return new CLIError("INVALID_INPUT", message, ExitCode.USAGE_ERROR);
}

/** Validate a webhook endpoint URL: HTTPS required, HTTP allowed only on local loopback, no embedded credentials. */
export function parseFeedWebhookUrl(rawUrl: string): string {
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

/** Read a UTF-8 signing secret from a regular file, trimming trailing whitespace/newlines. */
export async function readFeedWebhookSecret(filePath: string, format: FeedWebhookFormat = "standard"): Promise<string> {
  if (!filePath.trim()) {
    throw invalidInput("--webhook-secret-file must be a non-empty file path");
  }
  let info;
  try {
    info = await stat(filePath);
  } catch {
    throw invalidInput("Could not read a valid webhook secret file");
  }
  if (!info.isFile()) {
    throw invalidInput("--webhook-secret-file must point to a regular file");
  }
  let raw: string;
  try {
    raw = await readFile(filePath, "utf8");
  } catch {
    throw invalidInput("Could not read a valid webhook secret file");
  }
  const secret = raw.replace(/\s+$/, "");
  if (secret.length === 0) {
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
  return {
    type: "tinycloud.feed.response",
    occurredAt: response.createdAt || now().toISOString(),
    data: response,
  };
}

export function signFeedWebhook(options: {
  readonly format: FeedWebhookFormat;
  readonly secret: string;
  readonly responseId: string;
  readonly body: string;
  readonly timestampSeconds?: number;
}): Record<string, string> {
  const ts = String(options.timestampSeconds ?? Math.floor(Date.now() / 1000));
  const token = sanitizeHeaderToken(options.responseId);
  if (options.format === "openbot") {
    const deliveryId = `feed-${token}`;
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
 * Deliver one feed response over HTTP POST with HMAC signatures.
 * HTTP 2xx confirms delivery; any other outcome returns "unconfirmed" so the
 * durable ledger preserves at-most-once semantics without automatic resends.
 */
export async function deliverFeedWebhook(
  config: FeedWebhookConfig,
  response: FeedResponse,
  options: DeliverFeedWebhookOptions = {},
): Promise<"delivered" | "unconfirmed"> {
  if (options.signal?.aborted) return "unconfirmed";
  const now = options.now ?? (() => new Date());
  const fetchImpl = options.fetchImpl ?? fetch;
  const timeoutMs = options.timeoutMs ?? FEED_WEBHOOK_TIMEOUT_MS;
  const warn = options.onWarning ?? defaultWarning;

  const envelope = buildFeedWebhookEnvelope(response, now);
  const body = JSON.stringify(envelope);
  const headers = signFeedWebhook({
    format: config.format,
    secret: config.secret,
    responseId: response.responseId,
    body,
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
      body,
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
    warn(`feed watch: webhook delivery failed for response ${safeInline(response.responseId)} (status ${reply.status})`);
    return "unconfirmed";
  } catch (error) {
    const reason = classifyFetchError(error, timedOut, options.signal?.aborted === true);
    warn(`feed watch: webhook delivery failed for response ${safeInline(response.responseId)} (${reason})`);
    return "unconfirmed";
  } finally {
    clearTimeout(timer);
    options.signal?.removeEventListener("abort", onAbort);
  }
}
