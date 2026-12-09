import { spawn } from "node:child_process";
import {
  deliverSignedWebhookPayload,
  type DeliverFeedWebhookOptions,
  type FeedWebhookConfig,
} from "../feed/webhook.js";
import { safeInline } from "../output/safe-text.js";
import type { WatchEventEnvelope } from "./types.js";

export type WatchSinkDeliver = (
  envelope: WatchEventEnvelope,
  signal?: AbortSignal,
) => Promise<"delivered" | "unconfirmed">;

/** One JSON line per unified watch event; delivered once stdout accepts the write. */
export function printWatchEvent(
  envelope: WatchEventEnvelope,
  write: (line: string, cb: (error?: Error | null) => void) => void = (line, cb) => {
    process.stdout.write(line, cb);
  },
): Promise<"delivered" | "unconfirmed"> {
  return new Promise((resolve) => {
    write(`${JSON.stringify(envelope)}\n`, (error) => resolve(error ? "unconfirmed" : "delivered"));
  });
}

/** Spawn a non-shell argv runner, pipe one JSON line on stdin, and treat exit 0 (no signal) as delivered. */
export function runWatchRunner(
  argv: readonly [string, ...string[]],
  envelope: WatchEventEnvelope,
  signal?: AbortSignal,
): Promise<"delivered" | "unconfirmed"> {
  if (signal?.aborted) return Promise.resolve("unconfirmed");
  return new Promise((resolve) => {
    let settled = false;
    let interrupted = false;
    let failed = false;
    let stop: (() => void) | undefined;
    const finish = (state: "delivered" | "unconfirmed") => {
      if (settled) return;
      settled = true;
      if (stop) signal?.removeEventListener("abort", stop);
      resolve(state);
    };
    try {
      const child = spawn(argv[0], argv.slice(1), { shell: false, stdio: ["pipe", "inherit", "inherit"] });
      child.once("error", () => { failed = true; finish("unconfirmed"); });
      child.stdin.on("error", () => { failed = true; });
      child.once("close", (code, exitSignal) =>
        finish(!interrupted && !failed && code === 0 && exitSignal === null ? "delivered" : "unconfirmed"));
      stop = () => {
        interrupted = true;
        child.kill("SIGKILL");
      };
      signal?.addEventListener("abort", stop, { once: true });
      if (signal?.aborted) stop();
      else child.stdin.end(`${JSON.stringify(envelope)}\n`);
    } catch {
      finish("unconfirmed");
    }
  });
}

/** Deliver one v1 WatchEventEnvelope over HTTP POST with single-serialization HMAC signing. */
export async function deliverWatchWebhook(
  config: FeedWebhookConfig,
  envelope: WatchEventEnvelope,
  options: DeliverFeedWebhookOptions = {},
): Promise<"delivered" | "unconfirmed"> {
  const body = JSON.stringify(envelope);
  return deliverSignedWebhookPayload(
    config,
    {
      deliveryToken: envelope.id,
      openbotPrefix: "watch",
      body,
      warningLabel: `watch: webhook delivery failed for event ${safeInline(envelope.id)}`,
    },
    options,
  );
}

/** Build the unified delivery sink callback from validated webhook/runner CLI options. */
export function createWatchSink(options: {
  readonly webhook?: FeedWebhookConfig;
  readonly runner?: readonly [string, ...string[]];
  readonly webhookOptions?: Omit<DeliverFeedWebhookOptions, "signal">;
  readonly writeStdout?: (line: string, cb: (error?: Error | null) => void) => void;
}): WatchSinkDeliver {
  if (options.webhook !== undefined) {
    const config = options.webhook;
    return (envelope, signal) => deliverWatchWebhook(config, envelope, { ...options.webhookOptions, signal });
  }
  if (options.runner !== undefined) {
    const runner = options.runner;
    return (envelope, signal) => runWatchRunner(runner, envelope, signal);
  }
  return (envelope) => printWatchEvent(envelope, options.writeStdout);
}
