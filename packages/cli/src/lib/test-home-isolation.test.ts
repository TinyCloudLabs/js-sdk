import { describe, expect, test } from "bun:test";
import { execFileSync } from "node:child_process";
import { statSync } from "node:fs";
import { homedir } from "node:os";
import { resolve } from "node:path";
import { defaultCommandRunner } from "./watch-service.js";

// The account's own home, from the OS account record (Bun's userInfo() follows HOME).
const accountHome = resolve(
  execFileSync(process.env.NODE_BINARY ?? "node", ["-p", "require('node:os').userInfo().homedir"], {
    encoding: "utf8",
    env: { ...process.env, NODE_OPTIONS: "" },
  }).trim(),
);

function childEnvironment(): Record<string, string> {
  const result = defaultCommandRunner([
    "sh",
    "-c",
    'printf "HOME=%s\\nDBUS=%s\\nXDG_RUNTIME_DIR=%s\\nPROBE=%s\\n" "$HOME" "${DBUS_SESSION_BUS_ADDRESS-unset}" "$XDG_RUNTIME_DIR" "${TC_ISOLATION_PROBE-unset}"',
  ]);
  expect(result.status).toBe(0);
  return Object.fromEntries(result.stdout.trim().split("\n").map((line) => line.split(/=(.*)/s).slice(0, 2)));
}

describe.skipIf(process.platform === "win32")("test home isolation", () => {
  test("os.homedir() is the test home, not the account's home", () => {
    expect(process.env.HOME).toBeDefined();
    expect(homedir()).toBe(process.env.HOME!);
    expect(resolve(homedir())).not.toBe(accountHome);
  });

  test("commands started by the CLI get the test home and no session bus", () => {
    process.env.TC_ISOLATION_PROBE = "set-after-start";
    try {
      const env = childEnvironment();
      expect(env.HOME).toBe(process.env.HOME!);
      expect(resolve(env.HOME!)).not.toBe(accountHome);
      expect(env.DBUS).toBe("unset");
      expect(env.XDG_RUNTIME_DIR!.startsWith(`${process.env.HOME}/`)).toBe(true);
      expect(env.PROBE).toBe("set-after-start");
    } finally {
      delete process.env.TC_ISOLATION_PROBE;
    }
  });

  test("the preload and its static imports stay under 4 KB", () => {
    // A larger file makes Bun read HOME before the preload sets it (operations/test-support/process-environment.mjs).
    const files = [
      "../../../operations/test-support/private-test-home.mjs",
      "../../../operations/test-support/process-environment.mjs",
      "../../../operations/test-support/private-home.mjs",
    ];
    expect(files.filter((file) => statSync(new URL(file, import.meta.url)).size >= 4096)).toEqual([]);
  });

  const systemctl = Bun.which("systemctl");
  test.skipIf(process.platform !== "linux" || !systemctl)("systemctl --user reaches no service manager", () => {
    const result = defaultCommandRunner(["systemctl", "--user", "show-environment"]);
    expect(result.status).not.toBe(0);
    expect(result.stdout).not.toContain(`HOME=${accountHome}`);
  });
});
