import { afterEach, describe, expect, test } from "bun:test";
import { chmodSync, mkdirSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { CLIError } from "../output/errors.js";
import { ensureLocalNodeDirs, resolveLocalNodePaths, writeLocalNodeState } from "./local-node.js";
import {
  disableLinkLanHttps,
  disableRemoteAccess,
  enableLinkLanHttps,
  enableRemoteAccess,
  enableTinyCloudLinkRemote,
  getLinkLanStatus,
  getRemoteAccessStatus,
  normalizeRemoteProvider,
  renderCloudflaredConfigYaml,
  renewLinkLanCert,
} from "./node-remote.js";

const tempDirs: string[] = [];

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

    const invocations: Array<{ argv: string[]; env: Record<string, string | undefined> }> = [];
    let restartCalls = 0;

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
    expect(restartCalls).toBe(1);
    expect(invocations[0]!.argv).toEqual([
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
    const cmds: string[][] = [];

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
      runWithEnv: (argv: string[]) => {
        cmds.push(argv);
        const sub = argv.slice(1, 4).join(" ");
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
    expect(restartCalls).toBe(1);
    expect(cmds.some((a) => a.includes("tunnel") && a.includes("enable") && a.includes("--config"))).toBe(true);

    const status = await getRemoteAccessStatus({ nodeBin, paths, deps: remoteDeps });
    expect(status.provider).toBe("tinycloud-link");
    expect(status.connected).toBe(true);
    expect(status.url).toBe("https://tc-abcd23456789.tinycloud.link");
    expect(status.lanUrl).toBe("https://tc-abcd23456789.local.tinycloud.link:8443");

    const disabled = await disableRemoteAccess({ nodeBin, paths, deps: remoteDeps });
    expect(disabled.enabled).toBe(false);
    expect(disabled.active).toBe(false);
  });
});
