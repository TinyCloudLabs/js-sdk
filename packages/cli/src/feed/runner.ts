import { spawn } from "node:child_process";
import type { FeedWatchEvent } from "@tinycloud/sdk-services/feed";

export function parseFeedRunner(json: string): [string, ...string[]] {
  const argv: unknown = JSON.parse(json);
  if (!Array.isArray(argv) || argv.length === 0 || argv.some((item) => typeof item !== "string") || !argv[0]) {
    throw new Error("--runner must be a nonempty JSON string argv array");
  }
  return [argv[0], ...argv.slice(1)];
}

/** One JSON line per response; delivered once stdout has accepted the write. */
export function printFeedResponse(response: FeedWatchEvent): Promise<"delivered" | "unconfirmed"> {
  return new Promise((resolve) => {
    process.stdout.write(`${JSON.stringify(response)}\n`, (error) => resolve(error ? "unconfirmed" : "delivered"));
  });
}

/** Exit zero must mean this runner durably accepted the response ID. */
export function runFeedRunner(
  argv: readonly [string, ...string[]], response: FeedWatchEvent, signal?: AbortSignal,
): Promise<"delivered" | "unconfirmed"> {
  if (signal?.aborted) return Promise.resolve("unconfirmed");
  // Executor form supports the CLI's Node 20 floor (no Promise.withResolvers).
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
        // Explicit cancellation must not wait indefinitely for a cooperative runner.
        // Its action may already have happened; the handoff remains unconfirmed.
        child.kill("SIGKILL");
      };
      signal?.addEventListener("abort", stop, { once: true });
      if (signal?.aborted) stop();
      else child.stdin.end(`${JSON.stringify(response)}\n`);
    } catch {
      finish("unconfirmed");
    }
  });
}
