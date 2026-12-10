import { describe, expect, test } from "bun:test";
import { CLIError } from "../output/errors.js";
import {
  buildNodeControlEnv,
  getNodeLogs,
  installService,
  parseNodeServiceStatus,
  redactNodeControlText,
  type NodeExec,
  type NodeServiceStatus,
} from "./node-control.js";

function sampleStatus(overrides: Partial<NodeServiceStatus> = {}): NodeServiceStatus {
  return {
    contractVersion: "1",
    profile: "macos-user",
    platform: "macos",
    manager: "homebrew-launchagent",
    state: "running",
    pid: 777,
    enabledAtLogin: true,
    version: "1.26.41",
    publicApi: { address: "127.0.0.1", port: 8081 },
    configPath: "/Users/alice/Library/Application Support/TinyCloud Node/tinycloud.toml",
    dataPath: "/Users/alice/Library/Application Support/TinyCloud Node",
    logMode: "file",
    keyBackend: "macos-keychain",
    identityReady: true,
    nodeDid: "did:key:z6MkControlTest",
    ...overrides,
  };
}

describe("node-control", () => {
  test("buildNodeControlEnv scrubs TINYCLOUD_* and ROCKET_* except TINYCLOUD_NODE_CONFIG_ROOT", () => {
    const clean = buildNodeControlEnv({
      PATH: "/opt/homebrew/bin:/usr/bin",
      HOME: "/Users/alice",
      TC_HOME: "/Users/alice",
      XDG_CONFIG_HOME: "/home/alice/.config",
      TINYCLOUD_KEYS__SECRET: "super-secret",
      TINYCLOUD_STORAGE__DATADIR: "/wrong/dir",
      TINYCLOUD_NODE_CONFIG_ROOT: "/tmp/isolated-node",
      ROCKET_PORT: "9999",
      ROCKET_ADDRESS: "0.0.0.0",
    });
    expect(clean.PATH).toBe("/opt/homebrew/bin:/usr/bin");
    expect(clean.HOME).toBe("/Users/alice");
    expect(clean.TC_HOME).toBe("/Users/alice");
    expect(clean.XDG_CONFIG_HOME).toBe("/home/alice/.config");
    expect(clean.TINYCLOUD_NODE_CONFIG_ROOT).toBe("/tmp/isolated-node");
    expect(clean.TINYCLOUD_KEYS__SECRET).toBeUndefined();
    expect(clean.TINYCLOUD_STORAGE__DATADIR).toBeUndefined();
    expect(clean.ROCKET_PORT).toBeUndefined();
    expect(clean.ROCKET_ADDRESS).toBeUndefined();
  });

  test("redactNodeControlText scrubs env secrets, bearer tokens, and JSON secrets", () => {
    const raw =
      'TINYCLOUD_KEYS__SECRET="abc123" Authorization: Bearer tok.xyz {"passphrase":"hunter2","token": "tok2"}';
    const out = redactNodeControlText(raw);
    expect(out).not.toContain("abc123");
    expect(out).not.toContain("tok.xyz");
    expect(out).not.toContain("hunter2");
    expect(out).not.toContain("tok2");
    expect(out).toContain("[REDACTED]");
  });

  test("parseNodeServiceStatus validates required fields and rejects malformed payloads", () => {
    const parsed = parseNodeServiceStatus(sampleStatus());
    expect(parsed.nodeDid).toBe("did:key:z6MkControlTest");
    expect(parsed.publicApi.port).toBe(8081);
    expect(() => parseNodeServiceStatus({ state: "running" })).toThrow(CLIError);
  });

  test("installService passes --port and --json and supports legacy install fallback", () => {
    const calls: string[][] = [];
    const execModern: NodeExec = (_bin, args) => {
      calls.push([...args]);
      return {
        status: 0,
        stdout: JSON.stringify(sampleStatus({ publicApi: { address: "127.0.0.1", port: 9091 } })),
        stderr: "",
      };
    };
    const modern = installService({ binary: "/opt/homebrew/bin/tinycloud-node", port: 9091, exec: execModern });
    expect(calls[0]).toEqual(["node", "service", "install", "--port", "9091", "--json"]);
    expect(modern.publicApi.port).toBe(9091);

    const legacyCalls: string[][] = [];
    const execLegacy: NodeExec = (_bin, args) => {
      legacyCalls.push([...args]);
      if (args.includes("--port")) {
        return { status: 2, stdout: "", stderr: "error: unexpected argument '--port' found" };
      }
      if (args.join(" ") === "node service install") {
        return { status: 0, stdout: "", stderr: "" };
      }
      return { status: 0, stdout: JSON.stringify(sampleStatus({ publicApi: { address: "127.0.0.1", port: 8081 } })), stderr: "" };
    };
    expect(() => installService({ binary: "/usr/local/bin/tinycloud-node", port: 9091, exec: execLegacy })).toThrow(
      CLIError,
    );
    expect(legacyCalls).toContainEqual(["node", "service", "install"]);
  });

  test("getNodeLogs preserves offline flag and log entries", () => {
    const exec: NodeExec = (_bin, args) => {
      expect(args).toEqual(["node", "logs", "--lines", "25", "--json"]);
      return {
        status: 0,
        stdout: JSON.stringify({
          contractVersion: "1",
          source: "file",
          offline: true,
          entries: [{ stream: "stdout", message: "ready" }],
        }),
        stderr: "",
      };
    };
    const logs = getNodeLogs({ binary: "/usr/local/bin/tinycloud-node", lines: 25, exec });
    expect(logs.offline).toBe(true);
    expect(logs.source).toBe("file");
    expect(logs.entries).toEqual([{ stream: "stdout", message: "ready" }]);
  });
});
