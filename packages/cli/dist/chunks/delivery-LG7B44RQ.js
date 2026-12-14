import {
  deliverSignedWebhookPayload
} from "./chunk-CYLQTP6E.js";
import "./chunk-CGKZ3QXJ.js";
import {
  safeInline
} from "./chunk-QMWSDNPC.js";
import "./chunk-W7NC74ZX.js";

// src/watch/delivery.ts
import { spawn } from "child_process";
function printWatchEvent(envelope, write = (line, cb) => {
  process.stdout.write(line, cb);
}) {
  return new Promise((resolve) => {
    write(`${JSON.stringify(envelope)}
`, (error) => resolve(error ? "unconfirmed" : "delivered"));
  });
}
function runWatchRunner(argv, envelope, signal) {
  if (signal?.aborted) return Promise.resolve("unconfirmed");
  return new Promise((resolve) => {
    let settled = false;
    let interrupted = false;
    let failed = false;
    let stop;
    const finish = (state) => {
      if (settled) return;
      settled = true;
      if (stop) signal?.removeEventListener("abort", stop);
      resolve(state);
    };
    try {
      const child = spawn(argv[0], argv.slice(1), { shell: false, stdio: ["pipe", "inherit", "inherit"] });
      child.once("error", () => {
        failed = true;
        finish("unconfirmed");
      });
      child.stdin.on("error", () => {
        failed = true;
      });
      child.once("close", (code, exitSignal) => finish(!interrupted && !failed && code === 0 && exitSignal === null ? "delivered" : "unconfirmed"));
      stop = () => {
        interrupted = true;
        child.kill("SIGKILL");
      };
      signal?.addEventListener("abort", stop, { once: true });
      if (signal?.aborted) stop();
      else child.stdin.end(`${JSON.stringify(envelope)}
`);
    } catch {
      finish("unconfirmed");
    }
  });
}
async function deliverWatchWebhook(config, envelope, options = {}) {
  const body = JSON.stringify(envelope);
  return deliverSignedWebhookPayload(
    config,
    {
      deliveryToken: envelope.id,
      openbotPrefix: "watch",
      body,
      warningLabel: `watch: webhook delivery failed for event ${safeInline(envelope.id)}`
    },
    options
  );
}
function createWatchSink(options) {
  if (options.webhook !== void 0) {
    const config = options.webhook;
    return (envelope, signal) => deliverWatchWebhook(config, envelope, { ...options.webhookOptions, signal });
  }
  if (options.runner !== void 0) {
    const runner = options.runner;
    return (envelope, signal) => runWatchRunner(runner, envelope, signal);
  }
  return (envelope) => printWatchEvent(envelope, options.writeStdout);
}
export {
  createWatchSink,
  deliverWatchWebhook,
  printWatchEvent,
  runWatchRunner
};
//# sourceMappingURL=delivery-LG7B44RQ.js.map