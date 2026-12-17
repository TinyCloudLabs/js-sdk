import { afterEach, describe, expect, test } from "bun:test";
import { chmodSync, existsSync, mkdirSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { Command } from "commander";
import { ProfileManager } from "../config/profiles.js";
import { readNodeSecretEnvForSpawn, resolveLocalNodePaths } from "../lib/local-node.js";
import { registerSetupCommand, runSetupWorkflow } from "./setup.js";

const tempDirs: string[] = [];

function makeTempDir(): string {
  const dir = mkdtempSync(join(tmpdir(), "tc-setup-cmd-test-"));
  tempDirs.push(dir);
  return dir;
}

afterEach(() => {
  while (tempDirs.length > 0) {
    rmSync(tempDirs.pop()!, { recursive: true, force: true });
  }
});

describe("tinycloud setup command", () => {
  test("registers expected setup CLI options", () => {
    const program = new Command();
    registerSetupCommand(program);
    const setupCmd = program.commands.find((c) => c.name() === "setup");
    expect(setupCmd).toBeDefined();
    const flags = setupCmd!.options.map((o) => o.long);
    expect(flags).toEqual(
      expect.arrayContaining([
        "--node-bin",
        "--port",
        "--data-dir",
        "--default",
        "--no-default",
        "--publish-registry",
        "--no-publish-registry",
        "--spaces",
        "--remote",
        "--download",
        "--no-download",
        "--no-start",
        "--yes",
      ]),
    );
  });

  test("provisions config, 0600 secret, systemd unit, DID-pinned profile with zero secret leaks", async () => {
    const binDir = makeTempDir();
    const fakeBin = join(binDir, "tinycloud-node");
    writeFileSync(fakeBin, "#!/bin/sh\nexit 0\n");
    chmodSync(fakeBin, 0o755);

    // Node files, service units and pid records live in a home of the test's own; signals reach no real process.
    const testHome = makeTempDir();
    const paths = resolveLocalNodePaths({ homeDir: testHome });
    const profileName = `setup-test-${Date.now()}`;
    let spawnedPid = false;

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
        serviceDeps: {
          platform: "linux",
          homeDir: testHome,
          run: () => ({ status: 1, stdout: "", stderr: "no dbus" }),
          spawnDetached: () => {
            spawnedPid = true;
            return { pid: 515151 };
          },
          isPidAlive: () => true,
          readPidCmdline: () => `${fakeBin} serve --config ${paths.configFile}`,
          sendSignal: () => {},
        },
        waitReadyImpl: async () => ({
          healthy: true,
          latencyMs: 5,
          nodeId: "did:key:z6MkSetupMockDid",
          version: "1.26.32",
        }),
      },
    );

    expect(spawnedPid).toBe(true);
    expect(result.configured).toBe(true);
    expect(result.madeDefault).toBe(true);
    expect(result.nodeDid).toBe("did:key:z6MkSetupMockDid");
    expect(result.systemdUnitWritten).toBe(true);
    expect(result.serviceManager).toBe("detached-pid");

    const secret = readNodeSecretEnvForSpawn(paths.envFile).TINYCLOUD_KEYS__SECRET;
    expect(JSON.stringify(result)).not.toContain(secret);
    expect(readFileSync(paths.configFile, "utf8")).not.toContain(secret);
    expect(readFileSync(paths.stateFile, "utf8")).not.toContain(secret);
    expect(existsSync(join(testHome, ".config", "systemd", "user", "xyz.tinycloud.node.service"))).toBe(true);

    const profile = await ProfileManager.getProfile(profileName);
    expect(profile.host).toBe("http://127.0.0.1:18095");
    expect(profile.localNodeUrl).toBe("http://127.0.0.1:18095");
    expect(profile.autoDiscoverLocalNode).toBe(true);
    expect(profile.expectedNodeDid).toBe("did:key:z6MkSetupMockDid");
    expect(profile.pinnedLocalNodeDids?.["http://127.0.0.1:18095"]).toBe("did:key:z6MkSetupMockDid");

    // Verify default=false leaves profile untouched when --no-default is passed
    const profile2 = `setup-nodefault-${Date.now()}`;
    let pid2Alive = true;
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
        serviceDeps: {
          platform: "linux",
          homeDir: testHome,
          run: () => ({ status: 1, stdout: "", stderr: "no dbus" }),
          spawnDetached: () => {
            pid2Alive = true;
            return { pid: 515151 };
          },
          isPidAlive: () => pid2Alive,
          readPidCmdline: () => `${fakeBin} serve --config ${paths.configFile}`,
          sendSignal: (_pid, sig) => {
            if (sig === "SIGTERM") pid2Alive = false;
          },
        },
        waitReadyImpl: async () => ({
          healthy: true,
          latencyMs: 3,
          nodeId: "did:key:z6MkSetupMockDid",
        }),
      },
    );
    expect(res2.madeDefault).toBe(false);
    expect(await ProfileManager.profileExists(profile2)).toBe(false);
    // Secret must be reused on second run!
    expect(res2.secretCreated).toBe(false);
    expect(readNodeSecretEnvForSpawn(paths.envFile).TINYCLOUD_KEYS__SECRET).toBe(secret);
  });

  test("--yes downloads the pinned node when none is installed, unless --no-download is given", async () => {
    const testHome = makeTempDir();
    const emptyBinDir = makeTempDir();
    const savedPath = process.env.PATH;
    const savedNodeBin = process.env.TINYCLOUD_NODE_BIN;
    process.env.PATH = emptyBinDir;
    delete process.env.TINYCLOUD_NODE_BIN;
    try {
      const paths = resolveLocalNodePaths({ homeDir: testHome });
      const serviceDeps = {
        platform: "linux" as const,
        homeDir: testHome,
        run: () => ({ status: 1, stdout: "", stderr: "no dbus" }),
        spawnDetached: () => ({ pid: 525252 }),
        isPidAlive: () => false,
        readPidCmdline: () => null,
        sendSignal: () => {},
      };
      const fetched: string[] = [];
      const fetchNodeImpl = (async ({ destination }: { destination: string }) => {
        fetched.push(destination);
        mkdirSync(join(destination, ".."), { recursive: true });
        writeFileSync(destination, "#!/bin/sh\nexit 0\n");
        chmodSync(destination, 0o755);
        return destination;
      }) as never;

      await expect(
        runSetupWorkflow(
          { yes: true, download: false, start: false, default: false, publishRegistry: false, remote: "none" },
          {},
          { serviceDeps, fetchNodeImpl },
        ),
      ).rejects.toMatchObject({ code: "NODE_BINARY_NOT_FOUND" });
      expect(fetched).toEqual([]);

      const result = await runSetupWorkflow(
        { yes: true, start: false, default: false, publishRegistry: false, remote: "none" },
        {},
        { serviceDeps, fetchNodeImpl },
      );
      expect(fetched).toEqual([paths.installedBinary]);
      expect(result.configured).toBe(true);
    } finally {
      process.env.PATH = savedPath;
      if (savedNodeBin === undefined) delete process.env.TINYCLOUD_NODE_BIN;
      else process.env.TINYCLOUD_NODE_BIN = savedNodeBin;
    }
  });
});
