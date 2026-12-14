import { afterEach, describe, expect, spyOn, test } from "bun:test";
import { chmodSync, mkdirSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { ExitCode } from "../config/constants.js";
import { CLIError } from "../output/errors.js";
import { ensureLocalNodeDirs, readLocalNodeState, resolveLocalNodePaths, writeLocalNodeState } from "./local-node.js";
import {
  authLinkAccess,
  computeDelegationDaysRemaining,
  disableLinkLanHttps,
  disableRemoteAccess,
  enableLinkLanHttps,
  enableRemoteAccess,
  enableTinyCloudLinkRemote,
  ensureTinyCloudLinkApproval,
  getLinkLanStatus,
  getRemoteAccessStatus,
  normalizeRemoteProvider,
  renderCloudflaredConfigYaml,
  renewLinkLanCert,
  revokeLinkAccess,
  validateLinkDays,
} from "./node-remote.js";

const tempDirs: string[] = [];

const TEST_NODE_DID = "did:key:z6MkfTestNodeLinkContract";
const TEST_SERVICE_URL = "https://api.tinycloud.link";

type LinkDelegationStatusValue = "active" | "expiring-soon" | "expired" | "missing";

/** `tinycloud-node node link start-url --json` (StartUrlReport). */
interface StartUrlReportFixture {
  readonly startUrl: string;
  readonly nodeDid: string;
  readonly nodeCode: string;
  readonly serviceUrl: string;
  readonly name?: string;
  readonly days?: number;
  readonly renew: boolean;
  readonly expiresInSecs: number;
  readonly alreadyApproved: boolean;
  readonly linkName?: string;
  readonly delegationCid?: string;
  readonly ownerDid?: string;
  readonly delegationExpiresAt?: string;
  readonly delegationStatus: LinkDelegationStatusValue;
}

/** `tinycloud-node node link wait-auth --json` / `node link auth --json` (LinkAuthReport). */
interface LinkAuthReportFixture {
  readonly authorized: boolean;
  readonly serviceUrl: string;
  readonly nodeDid: string;
  readonly nodeCode: string;
  readonly delegationCid: string;
  readonly ownerDid: string;
  readonly issuedAt: string;
  readonly delegationExpiresAt: string;
  readonly tosVersion: string;
  readonly delegationStatus: LinkDelegationStatusValue;
}

/** `tinycloud-node node link revoke --json` (RevokeReport). */
interface RevokeReportFixture {
  readonly revoked: true;
  readonly enabled: false;
  readonly serviceUrl: string;
  readonly nodeDid: string;
  readonly nodeCode: string;
  readonly delegationCid?: string;
  readonly delegationStatus: "missing";
}

function startUrlReport(fields: Partial<StartUrlReportFixture> & Pick<StartUrlReportFixture, "nodeCode">): string {
  const report: StartUrlReportFixture = {
    startUrl: "https://openkey.so/link/approve?session=default",
    nodeDid: TEST_NODE_DID,
    serviceUrl: TEST_SERVICE_URL,
    renew: false,
    expiresInSecs: 900,
    alreadyApproved: false,
    delegationStatus: "missing",
    ...fields,
  };
  return JSON.stringify(report);
}

function linkAuthReport(
  fields: Partial<LinkAuthReportFixture> &
    Pick<LinkAuthReportFixture, "delegationCid" | "ownerDid" | "delegationExpiresAt" | "nodeCode">,
): string {
  const report: LinkAuthReportFixture = {
    authorized: true,
    serviceUrl: TEST_SERVICE_URL,
    nodeDid: TEST_NODE_DID,
    issuedAt: new Date().toISOString(),
    tosVersion: "2026-01-01",
    delegationStatus: "active",
    ...fields,
  };
  return JSON.stringify(report);
}

function revokeReport(fields: Partial<RevokeReportFixture> & Pick<RevokeReportFixture, "nodeCode">): string {
  const report: RevokeReportFixture = {
    revoked: true,
    enabled: false,
    serviceUrl: TEST_SERVICE_URL,
    nodeDid: TEST_NODE_DID,
    delegationStatus: "missing",
    ...fields,
  };
  return JSON.stringify(report);
}

function makeTempEnv() {
  const home = mkdtempSync(join(tmpdir(), "tc-node-remote-test-"));
  tempDirs.push(home);
  const paths = resolveLocalNodePaths({ homeDir: home });
  ensureLocalNodeDirs(paths);
  writeLocalNodeState(paths.stateFile, {
    version: 1,
    binaryPath: "/usr/local/bin/tinycloud-node",
    host: "127.0.0.1",
    port: 8081,
    url: "http://127.0.0.1:8081",
    dataDir: paths.dataDir,
    configFile: paths.configFile,
    envFile: paths.envFile,
    serviceManager: "detached-pid",
    updatedAt: new Date().toISOString(),
  });
  const binDir = join(home, "mock-bin");
  mkdirSync(binDir, { recursive: true });
  return { home, paths, binDir };
}

afterEach(() => {
  while (tempDirs.length > 0) {
    rmSync(tempDirs.pop()!, { recursive: true, force: true });
  }
});

describe("node-remote", () => {
  test("tailscale serve configures private HTTPS without ever calling funnel", async () => {
    const { paths, binDir } = makeTempEnv();
    const tsBin = join(binDir, "tailscale");
    writeFileSync(tsBin, "#!/bin/sh\nexit 0\n");
    chmodSync(tsBin, 0o755);

    const calls: string[][] = [];
    const deps = {
      platform: "linux" as const,
      env: { PATH: binDir, USER: "alice" },
      run: (argv: readonly string[]) => {
        calls.push([...argv]);
        if (argv[1] === "status") {
          return {
            status: 0,
            stdout: JSON.stringify({
              BackendState: "Running",
              Self: { DNSName: "my-mac.tail123.ts.net." },
              CertDomains: ["my-mac.tail123.ts.net"],
            }),
            stderr: "",
          };
        }
        if (argv[1] === "serve" && argv[2] === "status") {
          return {
            status: 0,
            stdout: JSON.stringify({ Web: { "my-mac.tail123.ts.net:443": { Handlers: { "/": { Proxy: "http://127.0.0.1:8081" } } } } }),
            stderr: "",
          };
        }
        return { status: 0, stdout: "", stderr: "" };
      },
    };

    const enabled = await enableRemoteAccess({ provider: "tailscale", paths, deps });
    expect(enabled).toEqual({
      enabled: true,
      active: true,
      provider: "tailscale",
      mode: "tailscale-serve",
      url: "https://my-mac.tail123.ts.net",
      target: "http://127.0.0.1:8081",
    });
    expect(calls.some((c) => c.includes("funnel"))).toBe(false);
    expect(calls.some((c) => c[1] === "serve" && c[2] === "--bg" && c[3] === "http://127.0.0.1:8081")).toBe(true);

    const status = await getRemoteAccessStatus({ paths, deps });
    expect(status.active).toBe(true);
    expect(status.url).toBe("https://my-mac.tail123.ts.net");

    const disabled = await disableRemoteAccess({ paths, deps });
    expect(disabled.enabled).toBe(false);
    expect(calls.some((c) => c[1] === "serve" && c[2] === "--https=443" && c[3] === "off")).toBe(true);
  });

  test("tailscale surfaces operator permission hint cleanly", async () => {
    const { paths, binDir } = makeTempEnv();
    const tsBin = join(binDir, "tailscale");
    writeFileSync(tsBin, "#!/bin/sh\nexit 0\n");
    chmodSync(tsBin, 0o755);

    const deps = {
      platform: "linux" as const,
      env: { PATH: binDir, USER: "alice" },
      run: (argv: readonly string[]) => {
        if (argv[1] === "status") {
          return {
            status: 0,
            stdout: JSON.stringify({
              BackendState: "Running",
              Self: { DNSName: "box.tail.ts.net." },
              CertDomains: ["box.tail.ts.net"],
            }),
            stderr: "",
          };
        }
        return { status: 1, stdout: "", stderr: "Access denied: serve operator access required" };
      },
    };

    const err = await enableRemoteAccess({ provider: "tailscale", paths, deps }).catch((e) => e);
    expect(err).toBeInstanceOf(CLIError);
    expect((err as CLIError).code).toBe("TAILSCALE_OPERATOR_REQUIRED");
  });

  test("cloudflare quick tunnel parses trycloudflare URL and named tunnel writes validated YAML", async () => {
    const { paths, binDir } = makeTempEnv();
    // Missing binary fails with CLOUDFLARED_NOT_FOUND
    const missingErr = await enableRemoteAccess({
      provider: "cloudflare",
      paths,
      deps: { env: { PATH: binDir }, quickTunnelTimeoutMs: 500 },
    }).catch((e) => e);
    expect(missingErr).toBeInstanceOf(CLIError);
    expect((missingErr as CLIError).code).toBe("CLOUDFLARED_NOT_FOUND");

    const cfBin = join(binDir, "cloudflared");
    writeFileSync(cfBin, "#!/bin/sh\nexit 0\n");
    chmodSync(cfBin, 0o755);

    let alive = false;
    const signals: string[] = [];
    const deps = {
      env: { PATH: binDir },
      run: (argv: readonly string[]) => {
        if (argv[1] === "tunnel" && argv[2] === "info") {
          return { status: 0, stdout: "ID: 1234\n", stderr: "" };
        }
        return { status: 0, stdout: "", stderr: "" };
      },
      spawnCloudflared: ({ logFile, args }: { logFile: string; args: readonly string[] }) => {
        alive = true;
        if (args.includes("--url")) {
          writeFileSync(logFile, "INF +--------------------------------------+\nINF |  https://calm-cloud-demo.trycloudflare.com  |\n");
        }
        return { pid: 81818 };
      },
      isPidAlive: (pid: number) => pid === 81818 && alive,
      readPidCmdline: () => `${cfBin} tunnel`,
      sendSignal: (_pid: number, sig: NodeJS.Signals) => {
        signals.push(sig);
        alive = false;
      },
      quickTunnelTimeoutMs: 1_000,
    };

    const quick = await enableRemoteAccess({ provider: "cloudflare", paths, deps });
    expect(quick.url).toBe("https://calm-cloud-demo.trycloudflare.com");
    expect(quick.mode).toBe("cloudflared-quick");
    expect(quick.warning).toContain("ephemeral");

    await disableRemoteAccess({ paths, deps });
    expect(signals).toEqual(["SIGTERM"]);

    const named = await enableRemoteAccess({
      provider: "cloudflare",
      tunnelName: "my-local-node",
      hostname: "node.example.com",
      paths,
      deps,
    });
    expect(named.mode).toBe("cloudflared-named");
    expect(named.url).toBe("https://node.example.com");
    const yml = readFileSync(paths.cloudflaredConfig, "utf8");
    expect(yml).toContain("tunnel: my-local-node");
    expect(yml).toContain("hostname: node.example.com");
    expect(yml).toContain("service: http://127.0.0.1:8081");
    expect(yml).toContain("http_status:404");

    // Without --hostname, omit http_status:404 so there is only one catch-all rule.
    const noHostYaml = renderCloudflaredConfigYaml({ tunnelName: "my-local-node", port: 8081 });
    expect(noHostYaml).toContain("service: http://127.0.0.1:8081");
    expect(noHostYaml).not.toContain("http_status:404");

    expect(() => renderCloudflaredConfigYaml({ tunnelName: "bad\nname", port: 8081 })).toThrow(CLIError);
    expect(() => renderCloudflaredConfigYaml({ tunnelName: "my-local-node", port: 0 })).toThrow(CLIError);
    expect(() => renderCloudflaredConfigYaml({ tunnelName: "my-local-node", port: 70000 })).toThrow(CLIError);
  });

  test("cloudflare quick tunnel skips stale URLs in existing log, fails fast on early exit, and blocks tunnel-name flag injection", async () => {
    const { paths, binDir } = makeTempEnv();
    const cfBin = join(binDir, "cloudflared");
    writeFileSync(cfBin, "#!/bin/sh\nexit 0\n");
    chmodSync(cfBin, 0o755);

    // Pre-populate stale URL from an earlier run.
    writeFileSync(paths.remoteLog, "INF |  https://stale-old-tunnel.trycloudflare.com  |\n");

    let runCalls = 0;
    let alive = false;
    const injectionErr = await enableRemoteAccess({
      provider: "cloudflare",
      tunnelName: "--origincert=/etc/passwd",
      paths,
      deps: {
        env: { PATH: binDir },
        run: () => {
          runCalls++;
          return { status: 0, stdout: "", stderr: "" };
        },
      },
    }).catch((e) => e);
    expect(injectionErr).toBeInstanceOf(CLIError);
    expect((injectionErr as CLIError).code).toBe("INVALID_INPUT");
    expect(runCalls).toBe(0);

    // Appended new URL wins over stale URL in log.
    const second = await enableRemoteAccess({
      provider: "cloudflare",
      paths,
      deps: {
        env: { PATH: binDir },
        spawnCloudflared: ({ logFile }) => {
          alive = true;
          const prev = readFileSync(logFile, "utf8");
          writeFileSync(logFile, prev + "INF |  https://fresh-new-tunnel.trycloudflare.com  |\n");
          return { pid: 92929 };
        },
        isPidAlive: (pid) => pid === 92929 && alive,
        readPidCmdline: () => `${cfBin} tunnel`,
        sendSignal: () => { alive = false; },
        quickTunnelTimeoutMs: 1_000,
      },
    });
    expect(second.url).toBe("https://fresh-new-tunnel.trycloudflare.com");

    // Early exit without printing a new URL fails fast with CLOUDFLARE_QUICK_TUNNEL_FAILED.
    const crashedErr = await enableRemoteAccess({
      provider: "cloudflare",
      paths,
      deps: {
        env: { PATH: binDir },
        spawnCloudflared: () => {
          alive = false;
          return { pid: 93939 };
        },
        isPidAlive: () => false,
        readPidCmdline: () => `${cfBin} tunnel`,
        quickTunnelTimeoutMs: 5_000,
      },
    }).catch((e) => e);
    expect(crashedErr).toBeInstanceOf(CLIError);
    expect((crashedErr as CLIError).code).toBe("CLOUDFLARE_QUICK_TUNNEL_FAILED");
  });

  test("normalizeRemoteProvider accepts tinycloud-link and link alias", () => {
    expect(normalizeRemoteProvider("tailscale")).toBe("tailscale");
    expect(normalizeRemoteProvider("cloudflare")).toBe("cloudflare");
    expect(normalizeRemoteProvider("tinycloud-link")).toBe("tinycloud-link");
    expect(normalizeRemoteProvider("link")).toBe("tinycloud-link");
    expect(() => normalizeRemoteProvider("ngrok")).toThrow(CLIError);
  });

  test("link LAN HTTPS lifecycle passes --config and scrubbed env secret, redacts errors, and restarts service", async () => {
    const { home, paths, binDir } = makeTempEnv();
    const nodeBin = join(binDir, "tinycloud-node");
    writeFileSync(nodeBin, "#!/bin/sh\nexit 0\n");
    chmodSync(nodeBin, 0o755);
    writeFileSync(paths.configFile, "");
    writeFileSync(paths.pidFile, JSON.stringify({ pid: 55111, startedAt: new Date().toISOString() }));

    const secret = "0x2222222222222222222222222222222222222222222222222222222222222222";
    writeFileSync(
      paths.envFile,
      `TINYCLOUD_KEYS__TYPE=Static\nTINYCLOUD_KEYS__SECRET=${secret}\n`,
      { mode: 0o600 },
    );

    const invocations: Array<{ argv: readonly string[]; env: Record<string, string | undefined> }> = [];
    let restartCalls = 0;
    const futureExpiry = new Date(Date.now() + 30 * 86_400_000).toISOString();

    const enableRes = await enableLinkLanHttps({
      name: "home-node",
      serviceUrl: "https://api.tinycloud.link",
      bind: "0.0.0.0:8443",
      nodeBin,
      restart: true,
      paths,
      deps: {
        env: { PATH: binDir, TINYCLOUD_KEYS__SECRET: "should-not-win" },
        serviceDeps: {
          platform: "linux",
          homeDir: home,
          run: () => ({ status: 1, stdout: "", stderr: "no dbus" }),
          isPidAlive: (pid) => pid === 55111,
          readPidCmdline: () => `${nodeBin} serve --config ${paths.configFile}`,
        },
        runWithEnv: (argv, env) => {
          invocations.push({ argv, env });
          const sub = argv.slice(1, 4).join(" ");
          if (sub === "node link start-url") {
            return {
              status: 0,
              stderr: "",
              stdout: startUrlReport({
                startUrl: "https://openkey.so/link/approve?session=home",
                name: "home-node",
                alreadyApproved: true,
                linkName: "home-node",
                delegationCid: "bafyLinkDelegation1",
                ownerDid: "did:pkh:eip155:1:0x1111111111111111111111111111111111111111",
                delegationExpiresAt: futureExpiry,
                delegationStatus: "active",
                nodeCode: "ABCD-EFGH-JKLM",
              }),
            };
          }
          if (sub === "node link enable" || sub === "node link status") {
            return {
              status: 0,
              stderr: "",
              stdout: JSON.stringify({
                enabled: true,
                linkName: "home-node",
                localUrl: "https://home-node.local.tinycloud.link:8443",
                certNotAfter: "2027-01-01T00:00:00Z",
                serviceUrl: "https://api.tinycloud.link",
                bind: "0.0.0.0:8443",
                delegationCid: "bafyLinkDelegation1",
                ownerDid: "did:pkh:eip155:1:0x1111111111111111111111111111111111111111",
                delegationExpiresAt: futureExpiry,
                delegationStatus: "active",
                nodeCode: "ABCD-EFGH-JKLM",
                linkListener: "running",
              }),
            };
          }
          throw new Error(`Unexpected argv: ${argv.join(" ")}`);
        },
        restartService: async () => {
          restartCalls++;
          return {};
        },
      },
    });

    expect(enableRes.enabled).toBe(true);
    expect(enableRes.linkName).toBe("home-node");
    expect(enableRes.localUrl).toBe("https://home-node.local.tinycloud.link:8443");
    expect(enableRes.delegationCid).toBe("bafyLinkDelegation1");
    expect(enableRes.delegationStatus).toBe("active");
    expect(enableRes.delegationDaysRemaining).toBe(30);
    expect(restartCalls).toBe(1);
    expect(invocations[0]!.argv).toEqual([
      nodeBin,
      "node",
      "link",
      "start-url",
      "--name",
      "home-node",
      "--service-url",
      "https://api.tinycloud.link",
      "--config",
      paths.configFile,
      "--json",
    ]);
    expect(invocations[1]!.argv).toEqual([
      nodeBin,
      "node",
      "link",
      "enable",
      "home-node",
      "--service-url",
      "https://api.tinycloud.link",
      "--bind",
      "0.0.0.0:8443",
      "--config",
      paths.configFile,
      "--json",
    ]);
    expect(invocations[0]!.env.TINYCLOUD_KEYS__TYPE).toBe("Static");
    expect(invocations[0]!.env.TINYCLOUD_KEYS__SECRET).toBe(secret);

    const statusRes = await getLinkLanStatus({
      nodeBin,
      paths,
      deps: {
        env: { PATH: binDir },
        runWithEnv: (argv) => {
          invocations.push({ argv, env: {} });
          return {
            status: 0,
            stderr: "",
            stdout: JSON.stringify({
              enabled: true,
              linkName: "home-node",
              localUrl: "https://home-node.local.tinycloud.link:8443",
              serviceUrl: "https://api.tinycloud.link",
              bind: "0.0.0.0:8443",
              linkListener: "running",
            }),
          };
        },
      },
    });
    expect(statusRes.enabled).toBe(true);
    expect(statusRes.localUrl).toBe("https://home-node.local.tinycloud.link:8443");

    const renewRes = await renewLinkLanCert({
      nodeBin,
      restart: false,
      paths,
      deps: {
        env: { PATH: binDir },
        runWithEnv: () => ({
          status: 0,
          stderr: "",
          stdout: JSON.stringify({
            enabled: true,
            linkName: "home-node",
            localUrl: "https://home-node.local.tinycloud.link:8443",
            certNotAfter: "2027-02-01T00:00:00Z",
            linkListener: "running",
          }),
        }),
      },
    });
    expect(renewRes.certNotAfter).toBe("2027-02-01T00:00:00Z");

    const disableRes = await disableLinkLanHttps({
      nodeBin,
      restart: false,
      paths,
      deps: {
        env: { PATH: binDir },
        runWithEnv: () => ({
          status: 0,
          stderr: "",
          stdout: JSON.stringify({
            enabled: false,
            linkListener: "disabled",
          }),
        }),
      },
    });
    expect(disableRes.enabled).toBe(false);

    // Secrets in node-control stderr must be redacted in thrown errors.
    const err = await enableLinkLanHttps({
      nodeBin,
      restart: false,
      paths,
      deps: {
        env: { PATH: binDir },
        runWithEnv: () => ({
          status: 1,
          stdout: "",
          stderr: `boom with secret ${secret}`,
        }),
      },
    }).catch((e) => e);
    expect(err).toBeInstanceOf(CLIError);
    expect((err as Error).message).not.toContain(secret);
    expect((err as Error).message).toContain("[REDACTED]");
  });

  test("enableTinyCloudLinkRemote configures link + tunnel, restarts node, and supports status/disable", async () => {
    const { home, paths, binDir } = makeTempEnv();
    const nodeBin = join(binDir, "tinycloud-node");
    writeFileSync(nodeBin, "#!/bin/sh\nexit 0\n");
    chmodSync(nodeBin, 0o755);
    writeFileSync(paths.configFile, "");
    writeFileSync(paths.pidFile, JSON.stringify({ pid: 55222, startedAt: new Date().toISOString() }));

    const secret = "0x3333333333333333333333333333333333333333333333333333333333333333";
    writeFileSync(
      paths.envFile,
      `TINYCLOUD_KEYS__TYPE=Static\nTINYCLOUD_KEYS__SECRET=${secret}\n`,
      { mode: 0o600 },
    );

    let tunnelConnected = false;
    let restartCalls = 0;
    const cmds: Array<readonly string[]> = [];
    const expiresAt = new Date(Date.now() + 60 * 86_400_000).toISOString();

    const remoteDeps = {
      env: { PATH: binDir },
      waitForTunnelMs: 500,
      serviceDeps: {
        platform: "linux" as const,
        homeDir: home,
        run: () => ({ status: 1, stdout: "", stderr: "no dbus" }),
        isPidAlive: (pid: number) => pid === 55222,
        readPidCmdline: () => `${nodeBin} serve --config ${paths.configFile}`,
      },
      restartService: async () => {
        restartCalls++;
        tunnelConnected = true;
        return {};
      },
      runWithEnv: (argv: readonly string[]) => {
        cmds.push(argv);
        const sub = argv.slice(1, 4).join(" ");
        if (sub === "node link start-url") {
          return {
            status: 0,
            stderr: "",
            stdout: startUrlReport({
              startUrl: "https://openkey.so/link/approve?session=remote",
              alreadyApproved: true,
              linkName: "tc-abcd23456789",
              delegationCid: "bafyRemoteDelegation1",
              ownerDid: "did:pkh:eip155:1:0x2222222222222222222222222222222222222222",
              delegationExpiresAt: expiresAt,
              delegationStatus: "active",
              nodeCode: "WXYZ-1234-5678",
            }),
          };
        }
        if (sub === "node link enable" || sub === "node link status") {
          return {
            status: 0,
            stderr: "",
            stdout: JSON.stringify({
              enabled: true,
              linkName: "tc-abcd23456789",
              localUrl: "https://tc-abcd23456789.local.tinycloud.link:8443",
              serviceUrl: "https://api.tinycloud.link",
              bind: "0.0.0.0:8443",
              certNotAfter: "2027-01-01T00:00:00Z",
              delegationCid: "bafyRemoteDelegation1",
              ownerDid: "did:pkh:eip155:1:0x2222222222222222222222222222222222222222",
              delegationExpiresAt: expiresAt,
              delegationStatus: "active",
              nodeCode: "WXYZ-1234-5678",
              linkListener: "running",
            }),
          };
        }
        if (sub === "node tunnel enable") {
          return {
            status: 0,
            stderr: "",
            stdout: JSON.stringify({
              tunnelEnabled: true,
              connected: false,
              remoteUrl: "https://tc-abcd23456789.tinycloud.link",
            }),
          };
        }
        if (sub === "node tunnel status") {
          return {
            status: 0,
            stderr: "",
            stdout: JSON.stringify({
              tunnelEnabled: true,
              connected: tunnelConnected,
              remoteUrl: "https://tc-abcd23456789.tinycloud.link",
            }),
          };
        }
        if (sub === "node tunnel disable") {
          tunnelConnected = false;
          return {
            status: 0,
            stderr: "",
            stdout: JSON.stringify({
              tunnelEnabled: false,
              connected: false,
            }),
          };
        }
        throw new Error(`Unexpected argv: ${argv.join(" ")}`);
      },
    };

    const enabled = await enableTinyCloudLinkRemote({
      port: 8081,
      serviceUrl: "https://api.tinycloud.link",
      bind: "0.0.0.0:8443",
      nodeBin,
      paths,
      deps: remoteDeps,
    });

    expect(enabled.enabled).toBe(true);
    expect(enabled.provider).toBe("tinycloud-link");
    expect(enabled.mode).toBe("tinycloud-link");
    expect(enabled.linkName).toBe("tc-abcd23456789");
    expect(enabled.url).toBe("https://tc-abcd23456789.tinycloud.link");
    expect(enabled.lanUrl).toBe("https://tc-abcd23456789.local.tinycloud.link:8443");
    expect(enabled.connected).toBe(true);
    expect(enabled.delegationCid).toBe("bafyRemoteDelegation1");
    expect(enabled.delegationStatus).toBe("active");
    expect(enabled.delegationDaysRemaining).toBe(60);
    expect(restartCalls).toBe(1);
    expect(cmds.filter((a) => a.slice(1, 4).join(" ") === "node link start-url")).toHaveLength(1);
    expect(cmds.some((a) => a.includes("tunnel") && a.includes("enable") && a.includes("--config"))).toBe(true);

    const status = await getRemoteAccessStatus({ nodeBin, paths, deps: remoteDeps });
    expect(status.provider).toBe("tinycloud-link");
    expect(status.connected).toBe(true);
    expect(status.url).toBe("https://tc-abcd23456789.tinycloud.link");
    expect(status.lanUrl).toBe("https://tc-abcd23456789.local.tinycloud.link:8443");
    expect(status.delegationCid).toBe("bafyRemoteDelegation1");
    expect(status.delegationStatus).toBe("active");

    const disabled = await disableRemoteAccess({ nodeBin, paths, deps: remoteDeps });
    expect(disabled.enabled).toBe(false);
    expect(disabled.active).toBe(false);
  });

  test("validateLinkDays enforces 1..3650 integers with default 365", () => {
    expect(validateLinkDays()).toBe(365);
    expect(validateLinkDays(1)).toBe(1);
    expect(validateLinkDays("365")).toBe(365);
    expect(validateLinkDays(400)).toBe(400);
    expect(validateLinkDays(" 3650 ")).toBe(3650);

    for (const invalid of [0, -1, 3651, 1.5, Number.NaN, "", "0", "3651", "30d", "12.5", "abc"]) {
      const caught = (() => {
        try {
          validateLinkDays(invalid);
          return null;
        } catch (err) {
          return err;
        }
      })();
      expect(caught).toBeInstanceOf(CLIError);
      expect((caught as CLIError).code).toBe("INVALID_INPUT");
      expect((caught as CLIError).exitCode).toBe(ExitCode.USAGE_ERROR);
      expect((caught as CLIError).message).toContain("1 and 3650");
    }
  });

  test("ensureTinyCloudLinkApproval opens browser with plain-English guidance, handles renew, and respects suppression flags", async () => {
    const { paths, binDir } = makeTempEnv();
    const nodeBin = join(binDir, "tinycloud-node");
    writeFileSync(nodeBin, "#!/bin/sh\nexit 0\n");
    chmodSync(nodeBin, 0o755);
    writeFileSync(paths.configFile, "");
    writeFileSync(
      paths.envFile,
      "TINYCLOUD_KEYS__TYPE=Static\nTINYCLOUD_KEYS__SECRET=0x5555555555555555555555555555555555555555555555555555555555555555\n",
      { mode: 0o600 },
    );

    const expiresAt = new Date(Date.now() + 365 * 86_400_000).toISOString();
    const stderrChunks: string[] = [];
    const stderrSpy = spyOn(process.stderr, "write").mockImplementation(((chunk: string | Uint8Array) => {
      stderrChunks.push(typeof chunk === "string" ? chunk : Buffer.from(chunk).toString("utf8"));
      return true;
    }) as typeof process.stderr.write);

    try {
      const openedUrls: string[] = [];
      const calls: Array<readonly string[]> = [];
      let warnCount = 0;

      const approval = await ensureTinyCloudLinkApproval({
        linkName: "studio-node",
        serviceUrl: "https://api.tinycloud.link",
        days: 365,
        timeoutSecs: 180,
        nodeBin,
        paths,
        deps: {
          env: { PATH: binDir },
          isOutputJson: () => false,
          stderrIsTTY: true,
          openBrowser: async (url) => {
            openedUrls.push(url);
            return true;
          },
          warnBrowserNotOpened: () => {
            warnCount++;
          },
          runWithEnv: (argv) => {
            calls.push(argv);
            const sub = argv.slice(1, 4).join(" ");
            if (sub === "node link start-url") {
              return {
                status: 0,
                stderr: "",
                stdout: startUrlReport({
                  alreadyApproved: false,
                  startUrl: "https://openkey.so/link/approve?session=abc123",
                  nodeCode: "ABCD-EFGH-JKLM",
                  name: "studio-node",
                  days: 365,
                }),
              };
            }
            if (sub === "node link wait-auth") {
              return {
                status: 0,
                stderr: "",
                stdout: linkAuthReport({
                  delegationCid: "bafyApprovedCid1",
                  ownerDid: "did:pkh:eip155:1:0x3333333333333333333333333333333333333333",
                  delegationExpiresAt: expiresAt,
                  delegationStatus: "active",
                  nodeCode: "ABCD-EFGH-JKLM",
                }),
              };
            }
            throw new Error(`Unexpected argv: ${argv.join(" ")}`);
          },
        },
      });

      expect(approval.authorized).toBe(true);
      expect(approval.alreadyApproved).toBe(false);
      expect(approval.linkName).toBe("studio-node");
      expect(approval.browserOpened).toBe(true);
      expect(approval.delegationCid).toBe("bafyApprovedCid1");
      expect(approval.delegationDaysRemaining).toBe(365);
      expect(openedUrls).toEqual(["https://openkey.so/link/approve?session=abc123"]);
      expect(warnCount).toBe(0);
      expect(calls[0]).toEqual([
        nodeBin,
        "node",
        "link",
        "start-url",
        "--name",
        "studio-node",
        "--days",
        "365",
        "--service-url",
        "https://api.tinycloud.link",
        "--config",
        paths.configFile,
        "--json",
      ]);
      expect(calls[1]).toEqual([
        nodeBin,
        "node",
        "link",
        "wait-auth",
        "--service-url",
        "https://api.tinycloud.link",
        "--timeout",
        "180",
        "--config",
        paths.configFile,
        "--json",
      ]);

      const guidance = stderrChunks.join("");
      expect(guidance).toContain("https://openkey.so/link/approve?session=abc123");
      expect(guidance).toContain("ABCD-EFGH-JKLM");
      expect(guidance).not.toContain("{");

      // Verify 10-year max (3650 days) flows through without clamping errors.
      const maxExpiry = new Date(Date.now() + 3650 * 86_400_000).toISOString();
      const maxCalls: Array<readonly string[]> = [];
      const maxApproval = await ensureTinyCloudLinkApproval({
        linkName: "ten-year-node",
        days: 3650,
        noOpen: true,
        nodeBin,
        paths,
        deps: {
          env: { PATH: binDir },
          runWithEnv: (argv) => {
            maxCalls.push(argv);
            const sub = argv.slice(1, 4).join(" ");
            if (sub === "node link start-url") {
              return {
                status: 0,
                stderr: "",
                stdout: startUrlReport({
                  alreadyApproved: false,
                  startUrl: "https://openkey.so/link/approve?session=tenyr",
                  nodeCode: "TENY-0000-3650",
                  days: 3650,
                }),
              };
            }
            return {
              status: 0,
              stderr: "",
              stdout: linkAuthReport({
                delegationCid: "bafyTenYearCid",
                ownerDid: "did:pkh:eip155:1:0x3333333333333333333333333333333333333333",
                delegationExpiresAt: maxExpiry,
                nodeCode: "TENY-0000-3650",
              }),
            };
          },
        },
      });
      expect(maxCalls[0]).toContain("3650");
      expect(maxApproval.delegationDaysRemaining).toBe(3650);

      // Warn when browser open fails.
      stderrChunks.length = 0;
      const failedOpen = await ensureTinyCloudLinkApproval({
        nodeBin,
        paths,
        deps: {
          env: { PATH: binDir },
          isOutputJson: () => false,
          stderrIsTTY: true,
          openBrowser: async () => false,
          warnBrowserNotOpened: () => {
            warnCount++;
          },
          runWithEnv: (argv) => {
            const sub = argv.slice(1, 4).join(" ");
            if (sub === "node link start-url") {
              return {
                status: 0,
                stderr: "",
                stdout: startUrlReport({
                  alreadyApproved: false,
                  startUrl: "https://openkey.so/link/approve?session=fail1",
                  nodeCode: "1111-2222-3333",
                }),
              };
            }
            return {
              status: 0,
              stderr: "",
              stdout: linkAuthReport({
                delegationCid: "bafyFailOpenCid",
                ownerDid: "did:pkh:eip155:1:0x3333333333333333333333333333333333333333",
                delegationExpiresAt: expiresAt,
                nodeCode: "1111-2222-3333",
              }),
            };
          },
        },
      });
      expect(failedOpen.browserOpened).toBe(false);
      expect(warnCount).toBe(1);

      // Browser suppression rules: noOpen, TC_AUTH_NO_POPUP, TC_NO_POPUP, non-TTY JSON mode.
      const suppressionCases: Array<{
        readonly label: string;
        readonly noOpen?: boolean;
        readonly open?: boolean;
        readonly env?: Record<string, string>;
        readonly isOutputJson: boolean;
        readonly stderrIsTTY: boolean;
        readonly expectOpen: boolean;
      }> = [
        { label: "noOpen", noOpen: true, isOutputJson: false, stderrIsTTY: true, expectOpen: false },
        { label: "TC_AUTH_NO_POPUP=1", env: { TC_AUTH_NO_POPUP: "1" }, isOutputJson: false, stderrIsTTY: true, expectOpen: false },
        { label: "TC_AUTH_NO_POPUP=true", env: { TC_AUTH_NO_POPUP: "true" }, isOutputJson: false, stderrIsTTY: true, expectOpen: false },
        { label: "TC_NO_POPUP=1", env: { TC_NO_POPUP: "1" }, isOutputJson: false, stderrIsTTY: true, expectOpen: false },
        { label: "TC_NO_POPUP=true", env: { TC_NO_POPUP: "true" }, isOutputJson: false, stderrIsTTY: true, expectOpen: false },
        { label: "json non-tty", isOutputJson: true, stderrIsTTY: false, expectOpen: false },
        { label: "json tty", isOutputJson: true, stderrIsTTY: true, expectOpen: true },
        { label: "json non-tty explicit --open", open: true, isOutputJson: true, stderrIsTTY: false, expectOpen: true },
      ];

      for (const item of suppressionCases) {
        let openCalled = false;
        const res = await ensureTinyCloudLinkApproval({
          noOpen: item.noOpen,
          open: item.open,
          nodeBin,
          paths,
          deps: {
            env: { PATH: binDir, ...item.env },
            isOutputJson: () => item.isOutputJson,
            stderrIsTTY: item.stderrIsTTY,
            openBrowser: async () => {
              openCalled = true;
              return true;
            },
            runWithEnv: (argv) => {
              const sub = argv.slice(1, 4).join(" ");
              if (sub === "node link start-url") {
                return {
                  status: 0,
                  stderr: "",
                  stdout: startUrlReport({
                    alreadyApproved: false,
                    startUrl: "https://openkey.so/link/approve?session=sup",
                    nodeCode: "9999-8888-7777",
                  }),
                };
              }
              return {
                status: 0,
                stderr: "",
                stdout: linkAuthReport({
                  delegationCid: "bafySuppressionCid",
                  ownerDid: "did:pkh:eip155:1:0x3333333333333333333333333333333333333333",
                  delegationExpiresAt: expiresAt,
                  nodeCode: "9999-8888-7777",
                }),
              };
            },
          },
        });
        expect({ label: item.label, openCalled }).toEqual({ label: item.label, openCalled: item.expectOpen });
        expect(res.browserOpened).toBe(item.expectOpen);
      }

    } finally {
      stderrSpy.mockRestore();
    }
  });

  test("enableTinyCloudLinkRemote runs approval once before enabling link and tunnel", async () => {
    const { home, paths, binDir } = makeTempEnv();
    const nodeBin = join(binDir, "tinycloud-node");
    writeFileSync(nodeBin, "#!/bin/sh\nexit 0\n");
    chmodSync(nodeBin, 0o755);
    writeFileSync(paths.configFile, "");
    writeFileSync(
      paths.envFile,
      "TINYCLOUD_KEYS__TYPE=Static\nTINYCLOUD_KEYS__SECRET=0x6666666666666666666666666666666666666666666666666666666666666666\n",
      { mode: 0o600 },
    );

    const sequence: string[] = [];
    const expiresAt = new Date(Date.now() + 120 * 86_400_000).toISOString();
    const stderrSpy = spyOn(process.stderr, "write").mockImplementation((() => true) as typeof process.stderr.write);
    try {
      let browserOpens = 0;
      const result = await enableTinyCloudLinkRemote({
        linkName: "once-node",
        linkDays: 120,
        nodeBin,
        paths,
        deps: {
          env: { PATH: binDir },
          isOutputJson: () => false,
          stderrIsTTY: true,
          serviceDeps: {
            platform: "linux",
            homeDir: home,
            run: () => ({ status: 1, stdout: "", stderr: "no dbus" }),
            isPidAlive: () => false,
          },
          openBrowser: async () => {
            browserOpens++;
            return true;
          },
          runWithEnv: (argv) => {
            const sub = argv.slice(1, 4).join(" ");
            sequence.push(sub);
            if (sub === "node link start-url") {
              expect(argv).toContain("--days");
              expect(argv).toContain("120");
              return {
                status: 0,
                stderr: "",
                stdout: startUrlReport({
                  alreadyApproved: false,
                  startUrl: "https://openkey.so/link/approve?session=once",
                  nodeCode: "ONCE-1111-2222",
                  name: "once-node",
                  days: 120,
                }),
              };
            }
            if (sub === "node link wait-auth") {
              return {
                status: 0,
                stderr: "",
                stdout: linkAuthReport({
                  delegationCid: "bafyOnceCid",
                  ownerDid: "did:pkh:eip155:1:0x4444444444444444444444444444444444444444",
                  delegationExpiresAt: expiresAt,
                  delegationStatus: "active",
                  nodeCode: "ONCE-1111-2222",
                }),
              };
            }
            if (sub === "node link enable") {
              return {
                status: 0,
                stderr: "",
                stdout: JSON.stringify({
                  enabled: true,
                  linkName: "once-node",
                  localUrl: "https://once-node.local.tinycloud.link:8443",
                  linkListener: "running",
                }),
              };
            }
            if (sub === "node tunnel enable") {
              return {
                status: 0,
                stderr: "",
                stdout: JSON.stringify({
                  tunnelEnabled: true,
                  connected: true,
                  remoteUrl: "https://once-node.tinycloud.link",
                }),
              };
            }
            throw new Error(`Unexpected argv: ${argv.join(" ")}`);
          },
        },
      });

      expect(browserOpens).toBe(1);
      expect(sequence).toEqual([
        "node link start-url",
        "node link wait-auth",
        "node link enable",
        "node tunnel enable",
      ]);
      expect(result.delegationCid).toBe("bafyOnceCid");
      expect(result.delegationDaysRemaining).toBe(120);
      expect(result.nodeCode).toBe("ONCE-1111-2222");

      const persisted = readLocalNodeState(paths.stateFile);
      expect(persisted?.link?.delegationCid).toBe("bafyOnceCid");
      expect(persisted?.remote?.delegationCid).toBe("bafyOnceCid");
    } finally {
      stderrSpy.mockRestore();
    }
  });

  test("authLinkAccess updates state and revokeLinkAccess clears link and remote state", async () => {
    const { home, paths, binDir } = makeTempEnv();
    const nodeBin = join(binDir, "tinycloud-node");
    writeFileSync(nodeBin, "#!/bin/sh\nexit 0\n");
    chmodSync(nodeBin, 0o755);
    writeFileSync(paths.configFile, "");
    writeFileSync(
      paths.envFile,
      "TINYCLOUD_KEYS__TYPE=Static\nTINYCLOUD_KEYS__SECRET=0x7777777777777777777777777777777777777777777777777777777777777777\n",
      { mode: 0o600 },
    );
    writeLocalNodeState(paths.stateFile, {
      ...readLocalNodeState(paths.stateFile)!,
      link: {
        enabled: true,
        linkName: "auth-node",
        localUrl: "https://auth-node.local.tinycloud.link:8443",
        updatedAt: new Date().toISOString(),
      },
      remote: {
        provider: "tinycloud-link",
        mode: "tinycloud-link",
        url: "https://auth-node.tinycloud.link",
        target: "http://127.0.0.1:8081",
        linkName: "auth-node",
        enabledAt: new Date().toISOString(),
      },
    });

    const newExpiry = new Date(Date.now() + 90 * 86_400_000).toISOString();
    const stderrSpy = spyOn(process.stderr, "write").mockImplementation((() => true) as typeof process.stderr.write);
    try {
      const authRes = await authLinkAccess({
        renew: true,
        noOpen: true,
        nodeBin,
        paths,
        deps: {
          env: { PATH: binDir },
          serviceDeps: {
            platform: "linux",
            homeDir: home,
            run: () => ({ status: 1, stdout: "", stderr: "no dbus" }),
            isPidAlive: () => false,
          },
          runWithEnv: (argv) => {
            const sub = argv.slice(1, 4).join(" ");
            if (sub === "node link start-url") {
              return {
                status: 0,
                stderr: "",
                stdout: startUrlReport({
                  alreadyApproved: false,
                  renew: true,
                  startUrl: "https://openkey.so/link/approve?session=auth1",
                  nodeCode: "AUTH-0001-0002",
                  delegationCid: "bafyOldAuthCid",
                  delegationStatus: "active",
                }),
              };
            }
            if (sub === "node link wait-auth") {
              return {
                status: 0,
                stderr: "",
                stdout: linkAuthReport({
                  delegationCid: "bafyRenewedAuthCid",
                  ownerDid: "did:pkh:eip155:1:0x5555555555555555555555555555555555555555",
                  delegationExpiresAt: newExpiry,
                  delegationStatus: "active",
                  nodeCode: "AUTH-0001-0002",
                }),
              };
            }
            throw new Error(`Unexpected argv: ${argv.join(" ")}`);
          },
        },
      });
      expect(authRes.authorized).toBe(true);
      expect(authRes.delegationCid).toBe("bafyRenewedAuthCid");
      const afterAuth = readLocalNodeState(paths.stateFile);
      expect(afterAuth?.link?.delegationCid).toBe("bafyRenewedAuthCid");
      expect(afterAuth?.remote?.delegationCid).toBe("bafyRenewedAuthCid");

      const revokeCalls: Array<readonly string[]> = [];
      const revokeRes = await revokeLinkAccess({
        serviceUrl: "https://api.tinycloud.link",
        nodeBin,
        paths,
        deps: {
          env: { PATH: binDir },
          serviceDeps: {
            platform: "linux",
            homeDir: home,
            run: () => ({ status: 1, stdout: "", stderr: "no dbus" }),
            isPidAlive: () => false,
          },
          runWithEnv: (argv) => {
            revokeCalls.push(argv);
            return {
              status: 0,
              stderr: "",
              stdout: revokeReport({ nodeCode: "AUTH-0001-0002", delegationCid: "bafyRenewedAuthCid" }),
            };
          },
        },
      });

      expect(revokeRes.revoked).toBe(true);
      expect(revokeRes.enabled).toBe(false);
      expect(revokeRes.delegationStatus).toBe("missing");
      expect(revokeCalls[0]).toEqual([
        nodeBin,
        "node",
        "link",
        "revoke",
        "--service-url",
        "https://api.tinycloud.link",
        "--config",
        paths.configFile,
        "--json",
      ]);
      const afterRevoke = readLocalNodeState(paths.stateFile);
      expect(afterRevoke?.link).toBeNull();
      expect(afterRevoke?.remote).toBeNull();
    } finally {
      stderrSpy.mockRestore();
    }
  });

  test("computeDelegationDaysRemaining derives remaining days and getLinkLanStatus computes expiry status", async () => {
    const now = Date.UTC(2026, 11, 11, 12, 0, 0);
    expect(computeDelegationDaysRemaining("2026-12-21T12:00:00Z", null, now)).toBe(10);
    expect(computeDelegationDaysRemaining("2026-12-11T12:00:00Z", null, now)).toBe(0);
    expect(computeDelegationDaysRemaining("2026-12-01T00:00:00Z", null, now)).toBe(0);
    expect(computeDelegationDaysRemaining(null, 45, now)).toBe(45);
    expect(computeDelegationDaysRemaining(null, null, now)).toBeNull();

    const { paths, binDir } = makeTempEnv();
    const nodeBin = join(binDir, "tinycloud-node");
    writeFileSync(nodeBin, "#!/bin/sh\nexit 0\n");
    chmodSync(nodeBin, 0o755);
    writeFileSync(paths.configFile, "");
    writeFileSync(
      paths.envFile,
      "TINYCLOUD_KEYS__TYPE=Static\nTINYCLOUD_KEYS__SECRET=0x8888888888888888888888888888888888888888888888888888888888888888\n",
      { mode: 0o600 },
    );

    const fiveDaysOut = new Date(Date.now() + 5 * 86_400_000).toISOString();
    const expiringStatus = await getLinkLanStatus({
      nodeBin,
      paths,
      deps: {
        env: { PATH: binDir },
        runWithEnv: () => ({
          status: 0,
          stderr: "",
          stdout: JSON.stringify({
            enabled: true,
            linkName: "expiring-node",
            delegationExpiresAt: fiveDaysOut,
            linkListener: "running",
          }),
        }),
      },
    });
    expect(expiringStatus.delegationDaysRemaining).toBe(5);
    expect(expiringStatus.delegationStatus).toBe("expiring-soon");

    const pastExpiry = new Date(Date.now() - 86_400_000).toISOString();
    const expiredStatus = await getLinkLanStatus({
      nodeBin,
      paths,
      deps: {
        env: { PATH: binDir },
        runWithEnv: () => ({
          status: 0,
          stderr: "",
          stdout: JSON.stringify({
            enabled: true,
            linkName: "expired-node",
            delegationExpiresAt: pastExpiry,
            linkListener: "stopped",
          }),
        }),
      },
    });
    expect(expiredStatus.delegationDaysRemaining).toBe(0);
    expect(expiredStatus.delegationStatus).toBe("expired");
  });
});

describe("tinycloud-node link report contract", () => {
  function setupLinkEnv() {
    const env = makeTempEnv();
    const nodeBin = join(env.binDir, "tinycloud-node");
    writeFileSync(nodeBin, "#!/bin/sh\nexit 0\n");
    chmodSync(nodeBin, 0o755);
    writeFileSync(env.paths.configFile, "");
    writeFileSync(
      env.paths.envFile,
      "TINYCLOUD_KEYS__TYPE=Static\nTINYCLOUD_KEYS__SECRET=0x8888888888888888888888888888888888888888888888888888888888888888\n",
      { mode: 0o600 },
    );
    return { ...env, nodeBin };
  }

  function silenceStderr() {
    return spyOn(process.stderr, "write").mockImplementation((() => true) as typeof process.stderr.write);
  }

  const OWNER_DID = "did:pkh:eip155:1:0x9999999999999999999999999999999999999999";

  test("start-url alreadyApproved returns the existing delegation without opening a browser or running wait-auth", async () => {
    const { paths, binDir, nodeBin } = setupLinkEnv();
    const expiresAt = new Date(Date.now() + 45 * 86_400_000).toISOString();
    const subcommands: string[] = [];
    let browserOpens = 0;
    const stderrSpy = silenceStderr();
    try {
      const result = await ensureTinyCloudLinkApproval({
        linkName: "ready-node",
        nodeBin,
        paths,
        deps: {
          env: { PATH: binDir },
          isOutputJson: () => false,
          stderrIsTTY: true,
          openBrowser: async () => {
            browserOpens++;
            return true;
          },
          runWithEnv: (argv) => {
            const sub = argv.slice(1, 4).join(" ");
            subcommands.push(sub);
            if (sub === "node link start-url") {
              return {
                status: 0,
                stderr: "",
                stdout: startUrlReport({
                  startUrl: "https://openkey.so/link/approve?session=ready",
                  name: "ready-node",
                  alreadyApproved: true,
                  linkName: "ready-node",
                  delegationCid: "bafyReadyCid",
                  ownerDid: OWNER_DID,
                  delegationExpiresAt: expiresAt,
                  delegationStatus: "active",
                  nodeCode: "REDY-0001-0002",
                }),
              };
            }
            throw new Error(`Unexpected argv: ${argv.join(" ")}`);
          },
        },
      });

      expect(subcommands).toEqual(["node link start-url"]);
      expect(browserOpens).toBe(0);
      expect(result).toEqual({
        authorized: true,
        alreadyApproved: true,
        linkName: "ready-node",
        delegationCid: "bafyReadyCid",
        ownerDid: OWNER_DID,
        delegationExpiresAt: expiresAt,
        delegationStatus: "active",
        delegationDaysRemaining: 45,
        nodeCode: "REDY-0001-0002",
        serviceUrl: TEST_SERVICE_URL,
        browserOpened: false,
      });
    } finally {
      stderrSpy.mockRestore();
    }
  });

  test("renew passes start-url delegationCid to wait-auth as --previous-cid", async () => {
    const { paths, binDir, nodeBin } = setupLinkEnv();
    const expiresAt = new Date(Date.now() + 90 * 86_400_000).toISOString();
    const calls: Array<readonly string[]> = [];
    const stderrSpy = silenceStderr();
    try {
      const renewed = await ensureTinyCloudLinkApproval({
        renew: true,
        noOpen: true,
        nodeBin,
        paths,
        deps: {
          env: { PATH: binDir },
          runWithEnv: (argv) => {
            calls.push(argv);
            const sub = argv.slice(1, 4).join(" ");
            if (sub === "node link start-url") {
              return {
                status: 0,
                stderr: "",
                stdout: startUrlReport({
                  startUrl: "https://openkey.so/link/approve?session=renew1",
                  renew: true,
                  alreadyApproved: false,
                  delegationCid: "bafyPrevCid99",
                  ownerDid: OWNER_DID,
                  delegationStatus: "expiring-soon",
                  nodeCode: "RENE-W123-4567",
                }),
              };
            }
            if (sub === "node link wait-auth") {
              return {
                status: 0,
                stderr: "",
                stdout: linkAuthReport({
                  delegationCid: "bafyNewCid100",
                  ownerDid: OWNER_DID,
                  delegationExpiresAt: expiresAt,
                  nodeCode: "RENE-W123-4567",
                }),
              };
            }
            throw new Error(`Unexpected argv: ${argv.join(" ")}`);
          },
        },
      });

      expect(calls.map((argv) => argv.slice(1, 4).join(" "))).toEqual(["node link start-url", "node link wait-auth"]);
      expect(calls[0]).toContain("--renew");
      expect(calls[1]).toEqual([
        nodeBin,
        "node",
        "link",
        "wait-auth",
        "--previous-cid",
        "bafyPrevCid99",
        "--config",
        paths.configFile,
        "--json",
      ]);
      expect(renewed.alreadyApproved).toBe(false);
      expect(renewed.delegationCid).toBe("bafyNewCid100");
    } finally {
      stderrSpy.mockRestore();
    }
  });

  test("renew reads --previous-cid from node link status when start-url omits delegationCid", async () => {
    const { paths, binDir, nodeBin } = setupLinkEnv();
    const expiresAt = new Date(Date.now() + 90 * 86_400_000).toISOString();
    const calls: Array<readonly string[]> = [];
    const stderrSpy = silenceStderr();
    try {
      const renewed = await ensureTinyCloudLinkApproval({
        renew: true,
        noOpen: true,
        nodeBin,
        paths,
        deps: {
          env: { PATH: binDir },
          runWithEnv: (argv) => {
            calls.push(argv);
            const sub = argv.slice(1, 4).join(" ");
            if (sub === "node link start-url") {
              return {
                status: 0,
                stderr: "",
                stdout: startUrlReport({
                  startUrl: "https://openkey.so/link/approve?session=renew2",
                  renew: true,
                  alreadyApproved: false,
                  delegationStatus: "missing",
                  nodeCode: "RENE-W999-0000",
                }),
              };
            }
            if (sub === "node link status") {
              return {
                status: 0,
                stderr: "",
                stdout: JSON.stringify({
                  enabled: true,
                  linkName: "status-node",
                  localUrl: "https://status-node.local.tinycloud.link:8443",
                  certNotAfter: "2027-01-01T00:00:00Z",
                  serviceUrl: TEST_SERVICE_URL,
                  bind: "0.0.0.0:8443",
                  linkListener: "running",
                  delegationCid: "bafyStatusCid7",
                  ownerDid: OWNER_DID,
                  delegationExpiresAt: new Date(Date.now() + 3 * 86_400_000).toISOString(),
                  delegationStatus: "expiring-soon",
                  nodeCode: "RENE-W999-0000",
                }),
              };
            }
            if (sub === "node link wait-auth") {
              return {
                status: 0,
                stderr: "",
                stdout: linkAuthReport({
                  delegationCid: "bafyStatusRenewedCid",
                  ownerDid: OWNER_DID,
                  delegationExpiresAt: expiresAt,
                  nodeCode: "RENE-W999-0000",
                }),
              };
            }
            throw new Error(`Unexpected argv: ${argv.join(" ")}`);
          },
        },
      });

      expect(calls.map((argv) => argv.slice(1, 4).join(" "))).toEqual([
        "node link start-url",
        "node link status",
        "node link wait-auth",
      ]);
      const waitArgv = calls[2]!;
      expect(waitArgv[waitArgv.indexOf("--previous-cid") + 1]).toBe("bafyStatusCid7");
      expect(renewed.delegationCid).toBe("bafyStatusRenewedCid");
    } finally {
      stderrSpy.mockRestore();
    }
  });

  test("wait-auth authorized with delegationExpiresAt populates delegationDaysRemaining and persists expiry to local-node-state.json", async () => {
    const { home, paths, binDir, nodeBin } = setupLinkEnv();
    writeLocalNodeState(paths.stateFile, {
      ...readLocalNodeState(paths.stateFile)!,
      link: {
        enabled: true,
        linkName: "expiry-node",
        localUrl: "https://expiry-node.local.tinycloud.link:8443",
        delegationCid: "bafyExpiryOldCid",
        delegationExpiresAt: new Date(Date.now() + 2 * 86_400_000).toISOString(),
        delegationStatus: "expiring-soon",
        updatedAt: new Date().toISOString(),
      },
    });
    const expiresAt = new Date(Date.now() + 60 * 86_400_000).toISOString();
    const stderrSpy = silenceStderr();
    try {
      const result = await authLinkAccess({
        renew: true,
        noOpen: true,
        restart: false,
        nodeBin,
        paths,
        deps: {
          env: { PATH: binDir },
          serviceDeps: {
            platform: "linux",
            homeDir: home,
            run: () => ({ status: 1, stdout: "", stderr: "no dbus" }),
            isPidAlive: () => false,
          },
          runWithEnv: (argv) => {
            const sub = argv.slice(1, 4).join(" ");
            if (sub === "node link start-url") {
              return {
                status: 0,
                stderr: "",
                stdout: startUrlReport({
                  startUrl: "https://openkey.so/link/approve?session=expiry",
                  renew: true,
                  alreadyApproved: false,
                  linkName: "expiry-node",
                  delegationCid: "bafyExpiryOldCid",
                  ownerDid: OWNER_DID,
                  delegationStatus: "expiring-soon",
                  nodeCode: "EXPY-0001-0002",
                }),
              };
            }
            if (sub === "node link wait-auth") {
              return {
                status: 0,
                stderr: "",
                stdout: linkAuthReport({
                  authorized: true,
                  delegationCid: "bafyExpiryNewCid",
                  ownerDid: OWNER_DID,
                  delegationExpiresAt: expiresAt,
                  delegationStatus: "active",
                  nodeCode: "EXPY-0001-0002",
                }),
              };
            }
            throw new Error(`Unexpected argv: ${argv.join(" ")}`);
          },
        },
      });

      expect(result.authorized).toBe(true);
      expect(result.delegationCid).toBe("bafyExpiryNewCid");
      expect(result.delegationExpiresAt).toBe(expiresAt);
      expect(result.delegationDaysRemaining).toBe(60);
      expect(result.delegationStatus).toBe("active");

      const persisted = readLocalNodeState(paths.stateFile);
      expect(persisted?.link?.delegationCid).toBe("bafyExpiryNewCid");
      expect(persisted?.link?.delegationExpiresAt).toBe(expiresAt);
      expect(persisted?.link?.delegationStatus).toBe("active");
      expect(persisted?.link?.ownerDid).toBe(OWNER_DID);
    } finally {
      stderrSpy.mockRestore();
    }
  });

  test("wait-auth authorized false fails with LINK_APPROVAL_FAILED", async () => {
    const { paths, binDir, nodeBin } = setupLinkEnv();
    const stderrSpy = silenceStderr();
    try {
      const caught = await ensureTinyCloudLinkApproval({
        noOpen: true,
        nodeBin,
        paths,
        deps: {
          env: { PATH: binDir },
          runWithEnv: (argv) => {
            const sub = argv.slice(1, 4).join(" ");
            if (sub === "node link start-url") {
              return { status: 0, stderr: "", stdout: startUrlReport({ nodeCode: "DENY-0001-0002" }) };
            }
            return {
              status: 0,
              stderr: "",
              stdout: linkAuthReport({
                authorized: false,
                delegationCid: "",
                ownerDid: "",
                delegationExpiresAt: "",
                delegationStatus: "missing",
                nodeCode: "DENY-0001-0002",
              }),
            };
          },
        },
      }).catch((error: unknown) => error);
      expect(caught).toBeInstanceOf(CLIError);
      expect((caught as CLIError).code).toBe("LINK_APPROVAL_FAILED");
    } finally {
      stderrSpy.mockRestore();
    }
  });

  test("revoke reporting enabled false and delegationStatus missing clears local link and remote state and restarts the node", async () => {
    const { home, paths, binDir, nodeBin } = setupLinkEnv();
    writeFileSync(paths.pidFile, JSON.stringify({ pid: 55333, startedAt: new Date().toISOString() }));
    writeLocalNodeState(paths.stateFile, {
      ...readLocalNodeState(paths.stateFile)!,
      link: {
        enabled: true,
        linkName: "gone-node",
        localUrl: "https://gone-node.local.tinycloud.link:8443",
        delegationCid: "bafyGoneCid",
        delegationStatus: "active",
        updatedAt: new Date().toISOString(),
      },
      remote: {
        provider: "tinycloud-link",
        mode: "tinycloud-link",
        url: "https://gone-node.tinycloud.link",
        target: "http://127.0.0.1:8081",
        linkName: "gone-node",
        enabledAt: new Date().toISOString(),
      },
    });

    let restartCalls = 0;
    const calls: Array<readonly string[]> = [];
    const result = await revokeLinkAccess({
      nodeBin,
      paths,
      deps: {
        env: { PATH: binDir },
        serviceDeps: {
          platform: "linux",
          homeDir: home,
          run: () => ({ status: 1, stdout: "", stderr: "no dbus" }),
          isPidAlive: (pid) => pid === 55333,
          readPidCmdline: () => `${nodeBin} serve --config ${paths.configFile}`,
        },
        restartService: async () => {
          restartCalls++;
          return {};
        },
        runWithEnv: (argv) => {
          calls.push(argv);
          if (argv.slice(1, 4).join(" ") === "node link revoke") {
            return { status: 0, stderr: "", stdout: revokeReport({ nodeCode: "GONE-0001-0002", delegationCid: "bafyGoneCid" }) };
          }
          throw new Error(`Unexpected argv: ${argv.join(" ")}`);
        },
      },
    });

    expect(calls).toHaveLength(1);
    expect(result).toEqual({
      revoked: true,
      enabled: false,
      linkName: null,
      localUrl: null,
      certNotAfter: null,
      serviceUrl: TEST_SERVICE_URL,
      bind: null,
      delegationCid: "bafyGoneCid",
      ownerDid: null,
      delegationExpiresAt: null,
      delegationStatus: "missing",
      delegationDaysRemaining: null,
      nodeCode: "GONE-0001-0002",
      nodeDid: TEST_NODE_DID,
      linkListener: "disabled",
    });
    const persisted = readLocalNodeState(paths.stateFile);
    expect(persisted?.link).toBeNull();
    expect(persisted?.remote).toBeNull();
    expect(restartCalls).toBe(1);
  });
});
