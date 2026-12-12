import { describe, expect, test } from "bun:test";
import { mkdtempSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { runNodeHostingCli } from "./node-hosting.js";
import { resolveLocalNodePaths } from "./local-node.js";

describe("runNodeHostingCli", () => {
  test("passes subcommands, default config path, and --json to tinycloud-node", () => {
    const tmpHome = mkdtempSync(join(tmpdir(), "tc-node-hosting-"));
    try {
      const paths = resolveLocalNodePaths({ homeDir: tmpHome });
      const seen: Array<{ bin: string; args: readonly string[] }> = [];
      const output = runNodeHostingCli(
        ["allow", "did:key:z6MkFriend", "--label", "Friend", "--storage", "10GiB", "--spaces", "5"],
        undefined,
        {
          paths,
          binaryPath: "/usr/local/bin/tinycloud-node",
          exists: (p) => p === paths.configFile,
          spawn: ((bin: string, args: readonly string[]) => {
            seen.push({ bin, args });
            return {
              status: 0,
              stdout: JSON.stringify({ ownerDid: "did:key:z6MkFriend", status: "active" }),
              stderr: "",
            };
          }) as unknown as typeof import("node:child_process").spawnSync,
        },
      );

      expect(output).toEqual({ ownerDid: "did:key:z6MkFriend", status: "active" });
      expect(seen[0]).toEqual({
        bin: "/usr/local/bin/tinycloud-node",
        args: [
          "node",
          "hosting",
          "allow",
          "did:key:z6MkFriend",
          "--label",
          "Friend",
          "--storage",
          "10GiB",
          "--spaces",
          "5",
          "--config",
          paths.configFile,
          "--json",
        ],
      });
    } finally {
      rmSync(tmpHome, { recursive: true, force: true });
    }
  });

  test("maps non-zero exit status into NODE_ERROR", () => {
    expect(() =>
      runNodeHostingCli(
        ["list"],
        "/tmp/custom.toml",
        {
          binaryPath: "/usr/local/bin/tinycloud-node",
          exists: () => false,
          spawn: (() => ({
            status: 1,
            stdout: "",
            stderr: "database unavailable",
          })) as unknown as typeof import("node:child_process").spawnSync,
        },
      ),
    ).toThrow("database unavailable");
  });
});
