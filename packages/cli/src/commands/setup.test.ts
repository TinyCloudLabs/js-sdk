import { afterEach, describe, expect, test } from "bun:test";
import { chmodSync, existsSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { dirname, join } from "node:path";
import { Command } from "commander";
import { CONFIG_DIR } from "../config/constants.js";
import { ProfileManager } from "../config/profiles.js";
import { readNodeSecretEnvForSpawn, resolveLocalNodePaths } from "../lib/local-node.js";
import { formatSetupHumanOutput, registerSetupCommand, runSetupWorkflow } from "./setup.js";

const tempDirs: string[] = [];

function makeTempBinDir(): string {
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
        "--link-name",
        "--link-service-url",
        "--link-bind",
        "--link-days",
        "--no-open",
        "--download",
        "--no-start",
        "--yes",
      ]),
    );
    const linkDaysOpt = setupCmd!.options.find((o) => o.long === "--link-days");
    expect(linkDaysOpt?.description).toContain("1-3650");
    expect(linkDaysOpt?.description).toContain("default: 365");
  });

  test("provisions config, 0600 secret, systemd unit, DID-pinned profile with zero secret leaks", async () => {
    const binDir = makeTempBinDir();
    const fakeBin = join(binDir, "tinycloud-node");
    writeFileSync(fakeBin, "#!/bin/sh\nexit 0\n");
    chmodSync(fakeBin, 0o755);

    const testHome = dirname(CONFIG_DIR);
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

  test("enables tinycloud-link before publishing registry and persists LAN/remote DID pins", async () => {
    const binDir = makeTempBinDir();
    const testHome = dirname(CONFIG_DIR);
    const fakeNodeBin = join(binDir, "tinycloud-node");
    const fakeDataDir = join(binDir, "node-data");
    writeFileSync(fakeNodeBin, "#!/bin/sh\nexit 0\n");
    chmodSync(fakeNodeBin, 0o755);

    const paths = resolveLocalNodePaths({ homeDir: testHome });
    const profileName = `setup-link-test-${Date.now()}`;
    const callOrder: string[] = [];
    let publishedServerUrl: string | undefined;

    const mockServiceDeps = {
      platform: "linux" as const,
      homeDir: testHome,
      run: () => ({ status: 1, stdout: "", stderr: "no dbus" }),
      spawnDetached: () => ({ pid: 43210 }),
      isPidAlive: () => true,
      readPidCmdline: () => `${fakeNodeBin} serve --config ${paths.configFile}`,
    };

    const res = await runSetupWorkflow(
      {
        nodeBin: fakeNodeBin,
        port: "19091",
        dataDir: fakeDataDir,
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
        serviceDeps: mockServiceDeps,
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
          return {
            published: true,
            changed: true,
            record: {} as never,
            disclosure: "",
            effect: "",
          };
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

  test("threads --link-days and --no-open into remote setup and validates link days upfront", async () => {
    const binDir = makeTempBinDir();
    const testHome = dirname(CONFIG_DIR);
    const fakeNodeBin = join(binDir, "tinycloud-node");
    const fakeDataDir = join(binDir, "node-data-link-days");
    writeFileSync(fakeNodeBin, "#!/bin/sh\nexit 0\n");
    chmodSync(fakeNodeBin, 0o755);

    const paths = resolveLocalNodePaths({ homeDir: testHome });
    const profileName = `setup-link-days-${Date.now()}`;

    await expect(
      runSetupWorkflow(
        {
          nodeBin: fakeNodeBin,
          remote: "link",
          linkDays: "3651",
          yes: true,
        },
        { profile: profileName },
      ),
    ).rejects.toMatchObject({ code: "INVALID_INPUT" });

    let capturedLinkDays: string | number | undefined;
    let capturedNoOpen: boolean | undefined;
    let capturedDepsNoOpen: boolean | undefined;

    await runSetupWorkflow(
      {
        nodeBin: fakeNodeBin,
        port: "19092",
        dataDir: fakeDataDir,
        default: false,
        publishRegistry: false,
        remote: "tinycloud-link",
        linkName: "days-node",
        linkDays: "180",
        open: false,
        yes: true,
      },
      { profile: profileName },
      {
        serviceDeps: {
          platform: "linux",
          homeDir: testHome,
          run: () => ({ status: 1, stdout: "", stderr: "no dbus" }),
          spawnDetached: () => ({ pid: 43211 }),
          isPidAlive: () => true,
          readPidCmdline: () => `${fakeNodeBin} serve --config ${paths.configFile}`,
        },
        waitReadyImpl: async () => ({
          healthy: true,
          latencyMs: 3,
          nodeId: "did:key:z6MkSetupDaysDid",
        }),
        enableRemoteImpl: async (opts) => {
          capturedLinkDays = opts.linkDays;
          capturedNoOpen = opts.noOpen;
          capturedDepsNoOpen = opts.deps?.noOpen;
          return {
            enabled: true,
            active: true,
            provider: "tinycloud-link",
            mode: "tinycloud-link",
            url: "https://days-node.tinycloud.link",
            target: "http://127.0.0.1:19092",
            linkName: "days-node",
            delegationExpiresAt: "2027-06-09T00:00:00Z",
            delegationDaysRemaining: 180,
          };
        },
      },
    );

    expect(capturedLinkDays).toBe(180);
    expect(capturedNoOpen).toBe(true);
    expect(capturedDepsNoOpen).toBe(true);

    const formatted = formatSetupHumanOutput({
      url: "http://127.0.0.1:19092",
      binaryPath: fakeNodeBin,
      serviceManager: "detached-pid",
      nodeDid: "did:key:z6MkSetupDaysDid",
      profile: profileName,
      madeDefault: false,
      remote: {
        provider: "tinycloud-link",
        url: "https://days-node.tinycloud.link",
        delegationExpiresAt: "2027-06-09T00:00:00Z",
        delegationDaysRemaining: 180,
      },
    });
    expect(formatted).toContain("Link Approval");
    expect(formatted).toContain("2027-06-09T00:00:00Z");
    expect(formatted).toContain("180d remaining");
  });
});
