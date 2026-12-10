import { afterEach, describe, expect, test } from "bun:test";
import { chmodSync, mkdtempSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { dirname, join } from "node:path";
import { Command } from "commander";
import { CONFIG_DIR } from "../config/constants.js";
import { ProfileManager } from "../config/profiles.js";
import { resolveLocalNodePaths } from "../lib/local-node.js";
import type { NodeExec, NodeServiceStatus } from "../lib/node-control.js";
import { registerSetupCommand, runSetupWorkflow } from "./setup.js";

const tempDirs: string[] = [];

function makeTempBinDir(): string {
  const dir = mkdtempSync(join(tmpdir(), "tc-setup-cmd-test-"));
  tempDirs.push(dir);
  return dir;
}

function makeServiceStatus(dataPath: string, port: number, overrides: Partial<NodeServiceStatus> = {}): NodeServiceStatus {
  return {
    contractVersion: "1",
    profile: "linux-user",
    platform: "linux",
    manager: "systemd-user",
    state: "running",
    pid: 515151,
    enabledAtLogin: true,
    version: "1.26.41",
    publicApi: { address: "127.0.0.1", port },
    configPath: join(dataPath, "tinycloud.toml"),
    dataPath,
    logMode: "file",
    keyBackend: "encrypted-file",
    identityReady: true,
    nodeDid: "did:key:z6MkSetupMockDid",
    ...overrides,
  };
}

afterEach(() => {
  while (tempDirs.length > 0) {
    rmSync(tempDirs.pop()!, { recursive: true, force: true });
  }
});

describe("tinycloud setup command", () => {
  test("registers expected setup CLI options without --data-dir", () => {
    const program = new Command();
    registerSetupCommand(program);
    const setupCmd = program.commands.find((c) => c.name() === "setup");
    expect(setupCmd).toBeDefined();
    const flags = setupCmd!.options.map((o) => o.long);
    expect(flags).toEqual(
      expect.arrayContaining([
        "--node-bin",
        "--port",
        "--default",
        "--no-default",
        "--publish-registry",
        "--no-publish-registry",
        "--spaces",
        "--remote",
        "--link-name",
        "--link-service-url",
        "--link-bind",
        "--download",
        "--no-start",
        "--yes",
      ]),
    );
    expect(flags).not.toContain("--data-dir");
  });

  test("delegates service install and start to tinycloud-node and DID-pins the active profile", async () => {
    const binDir = makeTempBinDir();
    const fakeBin = join(binDir, "tinycloud-node");
    writeFileSync(fakeBin, "#!/bin/sh\nexit 0\n");
    chmodSync(fakeBin, 0o755);

    const testHome = dirname(CONFIG_DIR);
    const dataPath = join(testHome, "xdg-data", "tinycloud-node");
    const calls: string[][] = [];
    let state: NodeServiceStatus["state"] = "stopped";

    const nodeExec: NodeExec = (_bin, args) => {
      calls.push([...args]);
      const cmd = args.join(" ");
      if (cmd.startsWith("node service install")) {
        return { status: 0, stdout: JSON.stringify(makeServiceStatus(dataPath, 18095, { state: "stopped" })), stderr: "" };
      }
      if (cmd === "node service start") {
        state = "running";
        return { status: 0, stdout: "", stderr: "" };
      }
      if (cmd === "node service status --json") {
        return { status: 0, stdout: JSON.stringify(makeServiceStatus(dataPath, 18095, { state })), stderr: "" };
      }
      throw new Error(`Unexpected node args: ${cmd}`);
    };

    const profileName = `setup-test-${Date.now()}`;
    const result = await runSetupWorkflow(
      {
        nodeBin: fakeBin,
        port: "18095",
        default: true,
        publishRegistry: false,
        remote: "none",
      },
      { profile: profileName },
      {
        homeDir: testHome,
        nodeExec,
        readNodeVersion: () => "1.26.41",
        waitReadyImpl: async () => ({
          healthy: true,
          latencyMs: 5,
          nodeId: "did:key:z6MkSetupMockDid",
          version: "1.26.41",
        }),
      },
    );

    expect(calls[0]).toEqual(["node", "service", "install", "--port", "18095", "--json"]);
    expect(calls).toContainEqual(["node", "service", "start"]);
    expect(result.configured).toBe(true);
    expect(result.madeDefault).toBe(true);
    expect(result.nodeDid).toBe("did:key:z6MkSetupMockDid");
    expect(result.serviceManager).toBe("systemd-user");
    expect(result.keyBackend).toBe("encrypted-file");
    expect(result.dataPath).toBe(dataPath);

    const profile = await ProfileManager.getProfile(profileName);
    expect(profile.host).toBe("http://127.0.0.1:18095");
    expect(profile.localNodeUrl).toBe("http://127.0.0.1:18095");
    expect(profile.autoDiscoverLocalNode).toBe(true);
    expect(profile.expectedNodeDid).toBe("did:key:z6MkSetupMockDid");
    expect(profile.pinnedLocalNodeDids?.["http://127.0.0.1:18095"]).toBe("did:key:z6MkSetupMockDid");

    const profile2 = `setup-nodefault-${Date.now()}`;
    const res2 = await runSetupWorkflow(
      {
        nodeBin: fakeBin,
        port: "18095",
        default: false,
        publishRegistry: false,
        remote: "none",
      },
      { profile: profile2 },
      {
        homeDir: testHome,
        nodeExec,
        readNodeVersion: () => "1.26.41",
        waitReadyImpl: async () => ({
          healthy: true,
          latencyMs: 3,
          nodeId: "did:key:z6MkSetupMockDid",
        }),
      },
    );
    expect(res2.madeDefault).toBe(false);
    expect(await ProfileManager.profileExists(profile2)).toBe(false);
  });

  test("enables tinycloud-link before publishing registry and persists LAN/remote DID pins", async () => {
    const binDir = makeTempBinDir();
    const testHome = dirname(CONFIG_DIR);
    const fakeNodeBin = join(binDir, "tinycloud-node");
    const dataPath = join(testHome, "xdg-data", "tinycloud-node");
    writeFileSync(fakeNodeBin, "#!/bin/sh\nexit 0\n");
    chmodSync(fakeNodeBin, 0o755);

    const paths = resolveLocalNodePaths({ homeDir: testHome });
    expect(paths.tinycloudDir).toBe(join(testHome, ".tinycloud"));
    const profileName = `setup-link-test-${Date.now()}`;
    const callOrder: string[] = [];
    let publishedServerUrl: string | undefined;

    const nodeExec: NodeExec = (_bin, args) => {
      const cmd = args.join(" ");
      if (cmd.startsWith("node service install")) {
        return { status: 0, stdout: JSON.stringify(makeServiceStatus(dataPath, 19091, { nodeDid: "did:key:z6MkSetupLinkDid" })), stderr: "" };
      }
      if (cmd === "node service start") return { status: 0, stdout: "", stderr: "" };
      if (cmd === "node service status --json") {
        return { status: 0, stdout: JSON.stringify(makeServiceStatus(dataPath, 19091, { nodeDid: "did:key:z6MkSetupLinkDid" })), stderr: "" };
      }
      throw new Error(`Unexpected node args: ${cmd}`);
    };

    const res = await runSetupWorkflow(
      {
        nodeBin: fakeNodeBin,
        port: "19091",
        default: true,
        publishRegistry: true,
        remote: "link",
        linkName: "my-home-node",
        linkServiceUrl: "https://api.tinycloud.link",
        linkBind: "127.0.0.1:18443",
        yes: true,
      },
      { profile: profileName },
      {
        homeDir: testHome,
        nodeExec,
        readNodeVersion: () => "1.26.41",
        waitReadyImpl: async () => ({
          healthy: true,
          latencyMs: 4,
          nodeId: "did:key:z6MkSetupLinkDid",
        }),
        enableRemoteImpl: async (opts) => {
          callOrder.push(`remote:${opts.provider}:${opts.linkName}:${opts.serviceUrl}:${opts.bind}`);
          return {
            enabled: true,
            active: true,
            provider: "tinycloud-link",
            mode: "tinycloud-link",
            url: "https://my-home-node.tinycloud.link",
            target: `http://127.0.0.1:${opts.port ?? 19091}`,
            lanUrl: "https://my-home-node.local.tinycloud.link:18443",
            linkName: "my-home-node",
            serviceUrl: "https://api.tinycloud.link",
            connected: true,
          };
        },
        publishRegistryImpl: async (opts) => {
          callOrder.push("publish");
          publishedServerUrl = opts.serverUrl;
          return [];
        },
      },
    );

    expect(callOrder).toEqual([
      "remote:tinycloud-link:my-home-node:https://api.tinycloud.link:127.0.0.1:18443",
      "publish",
    ]);
    expect(publishedServerUrl).toBe("https://my-home-node.tinycloud.link");
    expect((res.remote as { url?: string })?.url).toBe("https://my-home-node.tinycloud.link");

    const savedProfile = await ProfileManager.getProfile(profileName);
    expect(savedProfile.localLinkName).toBe("my-home-node");
    expect(savedProfile.pinnedLocalNodeDids?.["https://my-home-node.tinycloud.link"]).toBe("did:key:z6MkSetupLinkDid");
    expect(savedProfile.pinnedLocalNodeDids?.["https://my-home-node.local.tinycloud.link:18443"]).toBe("did:key:z6MkSetupLinkDid");
  });
});
