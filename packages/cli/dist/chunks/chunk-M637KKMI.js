// src/feed/runner.ts
import { spawn } from "child_process";
function parseFeedRunner(json) {
  const argv = JSON.parse(json);
  if (!Array.isArray(argv) || argv.length === 0 || argv.some((item) => typeof item !== "string") || !argv[0]) {
    throw new Error("--runner must be a nonempty JSON string argv array");
  }
  return [argv[0], ...argv.slice(1)];
}
function printFeedResponse(response) {
  return new Promise((resolve) => {
    process.stdout.write(`${JSON.stringify(response)}
`, (error) => resolve(error ? "unconfirmed" : "delivered"));
  });
}
function runFeedRunner(argv, response, signal) {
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
      else child.stdin.end(`${JSON.stringify(response)}
`);
    } catch {
      finish("unconfirmed");
    }
  });
}

export {
  parseFeedRunner,
  printFeedResponse,
  runFeedRunner
};
//# sourceMappingURL=chunk-M637KKMI.js.map