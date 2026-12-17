import { afterEach, describe, expect, test } from "bun:test";
import { chmodSync, mkdirSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { CLIError } from "../output/errors.js";
import { ensureLocalNodeDirs, resolveLocalNodePaths, writeLocalNodeState } from "./local-node.js";
import {
  disableRemoteAccess,
  enableRemoteAccess,
  getRemoteAccessStatus,
  parseTailscaleServeStatus,
  renderCloudflaredConfigYaml,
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
    let served = false;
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
            stdout: served
              ? JSON.stringify({ TCP: { "443": { HTTPS: true } }, Web: { "my-mac.tail123.ts.net:443": { Handlers: { "/": { Proxy: "http://127.0.0.1:8081" } } } } })
              : "{}",
            stderr: "",
          };
        }
        if (argv[1] === "serve" && argv[2] === "--bg") served = true;
        if (argv[1] === "serve" && argv[3] === "off") served = false;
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
      httpsPort: 443,
    });
    expect(calls.some((c) => c.includes("funnel"))).toBe(false);
    expect(calls.some((c) => c[1] === "serve" && c[2] === "--bg" && c[3] === "--https=443" && c[4] === "http://127.0.0.1:8081")).toBe(true);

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
        if (argv[1] === "serve" && argv[2] === "status") return { status: 0, stdout: "{}", stderr: "" };
        return { status: 1, stdout: "", stderr: "Access denied: serve operator access required" };
      },
    };

    const err = await enableRemoteAccess({ provider: "tailscale", paths, deps }).catch((e) => e);
    expect(err).toBeInstanceOf(CLIError);
    expect((err as CLIError).code).toBe("TAILSCALE_OPERATOR_REQUIRED");
    // Names the exact command for an account that may run `tailscale serve` only through sudo.
    expect((err as CLIError).metadata?.hint).toContain("sudo tailscale set --operator=alice");
    expect((err as CLIError).metadata?.hint).toContain("sudo tailscale serve --bg --https=443 http://127.0.0.1:8081");
  });

  function tailscaleDeps(binDir: string, initial: Record<string, unknown>) {
    let config: Record<string, unknown> = initial;
    const calls: string[][] = [];
    return {
      calls,
      get config() {
        return config;
      },
      deps: {
        platform: "linux" as const,
        env: { PATH: binDir, USER: "alice" },
        run: (argv: readonly string[]) => {
          calls.push([...argv]);
          if (argv[1] === "status") {
            return {
              status: 0,
              stdout: JSON.stringify({ BackendState: "Running", Self: { DNSName: "box.tail.ts.net." }, CertDomains: ["box.tail.ts.net"] }),
              stderr: "",
            };
          }
          if (argv[1] === "serve" && argv[2] === "status") return { status: 0, stdout: JSON.stringify(config), stderr: "" };
          if (argv[1] === "serve" && argv[2] === "--bg") {
            const port = argv[3].replace("--https=", "");
            const web = { ...((config.Web as Record<string, unknown>) ?? {}), [`box.tail.ts.net:${port}`]: { Handlers: { "/": { Proxy: argv[4] } } } };
            config = { ...config, TCP: { ...((config.TCP as Record<string, unknown>) ?? {}), [port]: { HTTPS: true } }, Web: web };
          }
          if (argv[1] === "serve" && argv[3] === "off") {
            const port = argv[2].replace("--https=", "");
            const web = { ...((config.Web as Record<string, unknown>) ?? {}) };
            delete web[`box.tail.ts.net:${port}`];
            const tcp = { ...((config.TCP as Record<string, unknown>) ?? {}) };
            delete tcp[port];
            config = { ...config, TCP: tcp, Web: web };
          }
          return { status: 0, stdout: "", stderr: "" };
        },
      },
    };
  }

  function fakeTailscale(binDir: string): void {
    const tsBin = join(binDir, "tailscale");
    writeFileSync(tsBin, "#!/bin/sh\nexit 0\n");
    chmodSync(tsBin, 0o755);
  }

  test("tailscale stops before replacing another service on the HTTPS port and suggests a free one", async () => {
    const { paths, binDir } = makeTempEnv();
    fakeTailscale(binDir);
    const other = {
      TCP: { "443": { HTTPS: true } },
      Web: { "box.tail.ts.net:443": { Handlers: { "/": { Proxy: "http://127.0.0.1:3000" } } } },
    };
    const ts = tailscaleDeps(binDir, other);

    const err = await enableRemoteAccess({ provider: "tailscale", paths, deps: ts.deps }).catch((e) => e);
    expect(err).toBeInstanceOf(CLIError);
    expect((err as CLIError).code).toBe("TAILSCALE_HTTPS_PORT_IN_USE");
    expect((err as CLIError).message).toContain("http://127.0.0.1:3000");
    expect((err as CLIError).metadata?.hint).toContain("--https-port 8443");
    expect(ts.calls.some((c) => c[1] === "serve" && (c[2] === "--bg" || c[3] === "off"))).toBe(false);
    expect(ts.config).toEqual(other);
  });

  test("tailscale --https-port serves on that port, reports it in the URL, and disable turns off only that port", async () => {
    const { paths, binDir } = makeTempEnv();
    fakeTailscale(binDir);
    const other = { "box.tail.ts.net:443": { Handlers: { "/": { Proxy: "http://127.0.0.1:3000" } } } };
    const ts = tailscaleDeps(binDir, { TCP: { "443": { HTTPS: true } }, Web: other });

    const enabled = await enableRemoteAccess({ provider: "tailscale", httpsPort: 8460, paths, deps: ts.deps });
    expect(enabled.url).toBe("https://box.tail.ts.net:8460");
    expect(enabled.httpsPort).toBe(8460);
    expect(ts.calls.some((c) => c[1] === "serve" && c[2] === "--bg" && c[3] === "--https=8460")).toBe(true);
    expect(readFileSync(paths.stateFile, "utf8")).toContain("https://box.tail.ts.net:8460");

    const status = await getRemoteAccessStatus({ paths, deps: ts.deps });
    expect(status.active).toBe(true);
    expect(status.httpsPort).toBe(8460);

    const disabled = await disableRemoteAccess({ paths, deps: ts.deps });
    expect(disabled.warning).toBeUndefined();
    const offCalls = ts.calls.filter((c) => c[1] === "serve" && c[3] === "off");
    expect(offCalls).toEqual([[join(binDir, "tailscale"), "serve", "--https=8460", "off"]]);
    expect((ts.config.Web as Record<string, unknown>)["box.tail.ts.net:443"]).toEqual(other["box.tail.ts.net:443"]);
  });

  test("tailscale enable is a no-op on a port that already serves this node (for example after a sudo serve)", async () => {
    const { paths, binDir } = makeTempEnv();
    fakeTailscale(binDir);
    const ts = tailscaleDeps(binDir, {
      TCP: { "443": { HTTPS: true } },
      Web: { "box.tail.ts.net:443": { Handlers: { "/": { Proxy: "http://127.0.0.1:8081" } } } },
    });
    const enabled = await enableRemoteAccess({ provider: "tailscale", paths, deps: ts.deps });
    expect(enabled.url).toBe("https://box.tail.ts.net");
    expect(ts.calls.some((c) => c[1] === "serve" && c[2] === "--bg")).toBe(false);
  });

  test("tailscale disable leaves a port alone once it serves something else", async () => {
    const { paths, binDir } = makeTempEnv();
    fakeTailscale(binDir);
    const ts = tailscaleDeps(binDir, {});
    await enableRemoteAccess({ provider: "tailscale", paths, deps: ts.deps });
    // Someone points port 443 at another service afterwards.
    const replaced = { TCP: { "443": { HTTPS: true } }, Web: { "box.tail.ts.net:443": { Handlers: { "/": { Proxy: "http://127.0.0.1:3000" } } } } };
    const ts2 = tailscaleDeps(binDir, replaced);
    const disabled = await disableRemoteAccess({ paths, deps: ts2.deps });
    expect(disabled.enabled).toBe(false);
    expect(disabled.warning).toContain("http://127.0.0.1:3000");
    expect(ts2.calls.some((c) => c[1] === "serve" && c[3] === "off")).toBe(false);
    expect(ts2.config).toEqual(replaced);
  });

  test("tailscale moving to another HTTPS port turns off the old port it used", async () => {
    const { paths, binDir } = makeTempEnv();
    fakeTailscale(binDir);
    const ts = tailscaleDeps(binDir, {});
    await enableRemoteAccess({ provider: "tailscale", paths, deps: ts.deps });
    const moved = await enableRemoteAccess({ provider: "tailscale", httpsPort: 8443, paths, deps: ts.deps });
    expect(moved.url).toBe("https://box.tail.ts.net:8443");
    expect(ts.calls.some((c) => c[1] === "serve" && c[2] === "--https=443" && c[3] === "off")).toBe(true);
    expect(Object.keys(ts.config.Web as Record<string, unknown>)).toEqual(["box.tail.ts.net:8443"]);
  });

  test("disable with a provider leaves remote access through another provider as it is", async () => {
    const { paths, binDir } = makeTempEnv();
    fakeTailscale(binDir);
    const ts = tailscaleDeps(binDir, {});
    await enableRemoteAccess({ provider: "tailscale", paths, deps: ts.deps });

    const untouched = await disableRemoteAccess({ provider: "cloudflare", paths, deps: ts.deps });
    expect(untouched.enabled).toBe(true);
    expect(untouched.provider).toBe("tailscale");
    expect(ts.calls.some((c) => c[1] === "serve" && c[3] === "off")).toBe(false);

    const disabled = await disableRemoteAccess({ provider: "tailscale", paths, deps: ts.deps });
    expect(disabled.enabled).toBe(false);
    expect(ts.calls.some((c) => c[1] === "serve" && c[2] === "--https=443" && c[3] === "off")).toBe(true);

    const err = await disableRemoteAccess({ provider: "ngrok", paths, deps: ts.deps }).catch((e) => e);
    expect((err as CLIError).code).toBe("INVALID_INPUT");
  });

  test("--https-port applies to tailscale only", async () => {
    const { paths } = makeTempEnv();
    const err = await enableRemoteAccess({ provider: "cloudflare", httpsPort: 8443, paths }).catch((e) => e);
    expect((err as CLIError).code).toBe("INVALID_INPUT");
  });

  test("parseTailscaleServeStatus reads TCP forwards, web handlers and foreground servers", () => {
    const uses = parseTailscaleServeStatus(JSON.stringify({
      TCP: { "5432": { TCPForward: "127.0.0.1:5432" } },
      Foreground: { abc: { TCP: { "8460": { HTTPS: true } }, Web: { "box.tail.ts.net:8460": { Handlers: { "/": { Proxy: "http://127.0.0.1:9000" } } } } } },
    }));
    expect([...uses.keys()].sort()).toEqual([5432, 8460]);
    expect(uses.get(5432)?.handlers.get("*")).toBe("TCP forward to 127.0.0.1:5432");
    expect(uses.get(8460)?.handlers.get("/")).toBe("http://127.0.0.1:9000");
    expect(parseTailscaleServeStatus("").size).toBe(0);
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
});
