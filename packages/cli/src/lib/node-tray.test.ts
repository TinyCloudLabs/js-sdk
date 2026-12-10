import { afterEach, describe, expect, test } from "bun:test";
import { chmodSync, existsSync, mkdirSync, mkdtempSync, readFileSync, rmSync, symlinkSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { CLIError } from "../output/errors.js";
import { MACOS_CONTENT_DIR, ensureLocalNodeDirs, resolveLocalNodePaths, writeLocalNodeRemoteState } from "./local-node.js";
import type { NodeExec, NodeServiceStatus } from "./node-control.js";
import {
  MENUBAR_BINARY_NAME,
  collectTraySnapshot,
  installTrayAutostart,
  launchTrayApp,
  prebuiltMenubarCandidates,
  quoteDesktopExecArg,
  renderLinuxTrayDesktopEntry,
  renderMacosTrayLaunchdPlist,
  resolveCliBinaryPath,
  resolveNodeLogsDir,
  stableHomebrewCliPath,
  uninstallTrayAutostart,
} from "./node-tray.js";

const tempDirs: string[] = [];

function makeTempHome(): string {
  const dir = mkdtempSync(join(tmpdir(), "tc-node-tray-test-"));
  tempDirs.push(dir);
  return dir;
}

function makeStatus(dataPath: string, overrides: Partial<NodeServiceStatus> = {}): NodeServiceStatus {
  return {
    contractVersion: "1",
    profile: "linux-user",
    platform: "linux",
    manager: "systemd-user",
    state: "running",
    pid: 12345,
    enabledAtLogin: true,
    version: "1.26.41",
    publicApi: { address: "127.0.0.1", port: 18089 },
    configPath: join(dataPath, "tinycloud.toml"),
    dataPath,
    logMode: "file",
    keyBackend: "encrypted-file",
    identityReady: true,
    nodeDid: "did:key:z6MkTest",
    ...overrides,
  };
}

afterEach(() => {
  while (tempDirs.length > 0) {
    rmSync(tempDirs.pop()!, { recursive: true, force: true });
  }
});

describe("node-tray", () => {
  test("collects running macOS snapshot with Storage.noindex, logsDir, and connected profile details", async () => {
    const home = makeTempHome();
    const paths = resolveLocalNodePaths({ homeDir: home });
    ensureLocalNodeDirs(paths);

    const dataDir = join(home, "Library", "Application Support", "TinyCloud Node");
    const contentDir = join(dataDir, MACOS_CONTENT_DIR);
    mkdirSync(contentDir, { recursive: true });
    writeFileSync(join(contentDir, "caps.db"), Buffer.alloc(1024));
    writeFileSync(join(dataDir, "tinycloud.toml"), "# ignored outside Storage.noindex\n");

    mkdirSync(join(paths.profilesDir, "app1"), { recursive: true });
    writeFileSync(join(paths.profilesDir, "app1", "profile.json"), JSON.stringify({ host: "http://127.0.0.1:18089" }));

    const nodeBin = join(home, "tinycloud-node");
    writeFileSync(nodeBin, "#!/bin/sh\nexit 0\n");
    chmodSync(nodeBin, 0o755);

    const status = makeStatus(dataDir, {
      profile: "macos-user",
      platform: "macos",
      manager: "homebrew-launchagent",
      keyBackend: "macos-keychain",
    });

    const nodeExec: NodeExec = (_bin, args) => {
      if (args.join(" ") === "node service status --json") {
        return { status: 0, stdout: JSON.stringify(status), stderr: "" };
      }
      throw new Error(`Unexpected node args: ${args.join(" ")}`);
    };

    const snapshot = await collectTraySnapshot({
      paths,
      platform: "darwin",
      env: { HOME: home },
      nodeBin,
      cliVersion: "1.16.0",
      cliPackageDir: null,
      recommendedNodeVersion: "1.26.41",
      remoteDeps: { nodeBin, nodeExec, env: { HOME: home } },
      fetchImpl: (async (url: string | URL | Request) => {
        if (String(url).endsWith("/healthz")) return new Response("ok", { status: 200 });
        return new Response(JSON.stringify({ nodeId: "did:key:z6MkTest", version: "1.26.41" }), { status: 200 });
      }) as typeof fetch,
    });

    expect(snapshot.state).toBe("running");
    expect(snapshot.nodeDid).toBe("did:key:z6MkTest");
    expect(snapshot.dataDir).toBe(dataDir);
    expect(snapshot.logsDir).toBe(join(home, "Library", "Logs", "TinyCloud Node"));
    expect(snapshot.keyBackend).toBe("macos-keychain");
    expect(snapshot.nodeEnabledAtLogin).toBe(true);
    expect(snapshot.storage.totalBytes).toBe(1024);
    expect(snapshot.storage.otherBytes).toBe(0);
    expect(snapshot.connected.localProfiles).toEqual(["app1"]);
    expect(snapshot.remote.enabled).toBe(false);
    expect(snapshot.updates.nodeAvailable).toBeNull();
  });

  test("collects remote status from ServiceStatus when tinycloud-node tunnel is enabled without remote.json", async () => {
    const home = makeTempHome();
    const paths = resolveLocalNodePaths({ homeDir: home });
    ensureLocalNodeDirs(paths);
    const dataDir = join(home, "node-data");
    mkdirSync(dataDir, { recursive: true });

    const nodeBin = join(home, "tinycloud-node");
    writeFileSync(nodeBin, "#!/bin/sh\nexit 0\n");
    chmodSync(nodeBin, 0o755);

    const status = makeStatus(dataDir, {
      publicApi: { address: "127.0.0.1", port: 8081 },
      linkName: "tray-node",
      localUrl: "https://tray-node.local.tinycloud.link:8443",
      certNotAfter: "2027-01-01T00:00:00Z",
      linkListener: "running",
      tunnelEnabled: true,
      tunnelConnected: true,
      tunnelRemoteUrl: "https://tray-node.tinycloud.link",
    });

    const nodeExec: NodeExec = () => ({ status: 0, stdout: JSON.stringify(status), stderr: "" });
    const snapshot = await collectTraySnapshot({
      paths,
      platform: "linux",
      env: { HOME: home },
      nodeBin,
      cliVersion: "1.16.0",
      cliPackageDir: null,
      remoteDeps: { nodeBin, nodeExec, env: { HOME: home } },
      fetchImpl: (async (url: string | URL) => {
        if (String(url).endsWith("/info")) {
          return new Response(JSON.stringify({ nodeId: "did:key:z6MkTest", version: "1.26.41" }), { status: 200 });
        }
        return new Response("ok", { status: 200 });
      }) as typeof fetch,
    });

    expect(snapshot.link.enabled).toBe(true);
    expect(snapshot.link.localUrl).toBe("https://tray-node.local.tinycloud.link:8443");
    expect(snapshot.remote.enabled).toBe(true);
    expect(snapshot.remote.provider).toBe("tinycloud-link");
    expect(snapshot.remote.url).toBe("https://tray-node.tinycloud.link");
    expect(snapshot.remote.lanUrl).toBe("https://tray-node.local.tinycloud.link:8443");
    expect(snapshot.remote.connected).toBe(true);
  });

  test("collects remote.json tinycloud-link URLs and keeps KeepAlive clean on macOS plist", async () => {
    const home = makeTempHome();
    const paths = resolveLocalNodePaths({ homeDir: home });
    ensureLocalNodeDirs(paths);
    const dataDir = join(home, "node-data");
    mkdirSync(dataDir, { recursive: true });

    const nodeBin = join(home, "tinycloud-node");
    writeFileSync(nodeBin, "#!/bin/sh\nexit 0\n");
    chmodSync(nodeBin, 0o755);

    writeLocalNodeRemoteState(paths, {
      provider: "tinycloud-link",
      mode: "tinycloud-link",
      url: "https://tray-node.tinycloud.link",
      target: "http://127.0.0.1:8081",
      linkName: "tray-node",
      lanUrl: "https://tray-node.local.tinycloud.link:8443",
      serviceUrl: "https://api.tinycloud.link",
      enabledAt: new Date().toISOString(),
    });

    const status = makeStatus(dataDir, {
      publicApi: { address: "127.0.0.1", port: 8081 },
      linkName: "tray-node",
      localUrl: "https://tray-node.local.tinycloud.link:8443",
      linkListener: "running",
      tunnelEnabled: true,
      tunnelConnected: true,
      tunnelRemoteUrl: "https://tray-node.tinycloud.link",
    });

    const snapshot = await collectTraySnapshot({
      paths,
      platform: "linux",
      env: { HOME: home },
      nodeBin,
      cliVersion: "1.16.0",
      cliPackageDir: null,
      remoteDeps: { nodeBin, nodeExec: () => ({ status: 0, stdout: JSON.stringify(status), stderr: "" }), env: { HOME: home } },
      fetchImpl: (async (url: string | URL) => {
        if (String(url).endsWith("/info")) {
          return new Response(JSON.stringify({ nodeId: "did:key:z6MkTrayMock", version: "1.26.41" }), { status: 200 });
        }
        return new Response("ok", { status: 200 });
      }) as typeof fetch,
    });

    expect(snapshot.link.enabled).toBe(true);
    expect(snapshot.remote.provider).toBe("tinycloud-link");
    expect(snapshot.remote.connected).toBe(true);

    const renderedPlist = renderMacosTrayLaunchdPlist({
      menubarBinary: "/bin/mb",
      cliBin: "/bin/tc",
      logFile: "/tmp/t.log",
      env: { PATH: "/custom/bin" },
      tcHome: "/Users/alice",
    });
    expect(renderedPlist).toContain("Aqua");
    expect(renderedPlist).toContain("<key>KeepAlive</key>\n  <dict>\n    <key>SuccessfulExit</key>\n    <false/>\n  </dict>");
    expect(renderedPlist).not.toContain("<key>KeepAlive</key>\n  <true/>");
  });

  test("resolves log dirs with TINYCLOUD_NODE_CONFIG_ROOT on both macOS and Linux", () => {
    expect(
      resolveNodeLogsDir(
        { profile: "macos-user", logMode: "file" },
        { HOME: "/Users/alice", TINYCLOUD_NODE_CONFIG_ROOT: "/tmp/node-root" },
      ),
    ).toBe("/tmp/node-root/logs");
    expect(
      resolveNodeLogsDir(
        { profile: "linux-user", logMode: "file" },
        { HOME: "/home/alice", TINYCLOUD_NODE_CONFIG_ROOT: "/tmp/node-root" },
      ),
    ).toBe("/tmp/node-root/logs");
    expect(
      resolveNodeLogsDir({ profile: "linux-system", logMode: "journald" }, { TINYCLOUD_NODE_CONFIG_ROOT: "/tmp/ignored" }),
    ).toBeNull();
  });

  test("prefers stable Homebrew symlinks and prebuilt Cellar/opt menubar binaries", () => {
    const home = makeTempHome();
    const brewRoot = join(home, "homebrew");
    const cellarBin = join(brewRoot, "Cellar", "tinycloud", "1.16.0", "libexec", "bin");
    const cellarEntry = join(brewRoot, "Cellar", "tinycloud", "1.16.0", "libexec", "lib", "node_modules", "@tinycloud", "cli", "dist");
    const optLink = join(brewRoot, "opt", "tinycloud");
    const brewBin = join(brewRoot, "bin");
    mkdirSync(cellarBin, { recursive: true });
    mkdirSync(cellarEntry, { recursive: true });
    mkdirSync(join(brewRoot, "opt"), { recursive: true });
    mkdirSync(brewBin, { recursive: true });

    const prebuilt = join(cellarBin, MENUBAR_BINARY_NAME);
    writeFileSync(prebuilt, "mach-o");
    chmodSync(prebuilt, 0o755);

    const entryFile = join(cellarEntry, "launcher.js");
    writeFileSync(entryFile, "#!/usr/bin/env node\n");
    chmodSync(entryFile, 0o755);

    const cellarWrapper = join(cellarBin, "tinycloud");
    symlinkSync(entryFile, cellarWrapper);
    symlinkSync(join(brewRoot, "Cellar", "tinycloud", "1.16.0"), optLink);
    const stableCli = join(brewBin, "tinycloud");
    symlinkSync(join(optLink, "bin", "tinycloud"), stableCli);
    mkdirSync(join(brewRoot, "Cellar", "tinycloud", "1.16.0", "bin"), { recursive: true });
    symlinkSync(cellarWrapper, join(brewRoot, "Cellar", "tinycloud", "1.16.0", "bin", "tinycloud"));

    expect(stableHomebrewCliPath(cellarWrapper, [stableCli])).toBe(stableCli);

    const candidates = prebuiltMenubarCandidates(stableCli);
    expect(candidates).toContain(prebuilt);
    expect(candidates).toContain(join(optLink, "libexec", "bin", MENUBAR_BINARY_NAME));

    const desktopEntry = renderLinuxTrayDesktopEntry({
      cliBin: '/home/a "b"$c/tinycloud',
      trayScript: "/opt/linux-tray.py",
      pythonBin: "/usr/bin/python3",
    });
    expect(desktopEntry).toContain('\\\\"');
    expect(desktopEntry).toContain('\\\\$');
    expect(quoteDesktopExecArg('/tmp/100%`x')).toBe('"/tmp/100%%\\\\`x"');
  });

  test("renders and installs/uninstalls Linux and macOS tray autostart entries with prebuilt reuse", () => {
    const home = makeTempHome();
    const paths = resolveLocalNodePaths({ homeDir: home });
    ensureLocalNodeDirs(paths);

    const desktop = installTrayAutostart({
      cliBin: "/usr/local/bin/tinycloud",
      paths,
      deps: { platform: "linux" },
    });
    expect(existsSync(desktop.file)).toBe(true);
    expect(readFileSync(desktop.file, "utf8")).toContain("linux-tray.py");

    const removedDesktop = uninstallTrayAutostart({ paths, deps: { platform: "linux" } });
    expect(removedDesktop.removed).toBe(true);
    expect(existsSync(desktop.file)).toBe(false);

    const prebuilt = join(home, "prebuilt-menubar");
    writeFileSync(prebuilt, "mach-o");
    chmodSync(prebuilt, 0o755);

    let compiledOut = "";
    const launchctlCalls: string[][] = [];
    const plistInstall = installTrayAutostart({
      cliBin: "/usr/local/bin/tinycloud",
      paths,
      deps: {
        platform: "darwin",
        uid: 501,
        prebuiltMenubar: [prebuilt],
        compileSwift: (_src, out) => {
          compiledOut = out;
        },
        run: (argv) => {
          launchctlCalls.push([...argv]);
          return { status: 0, stdout: "", stderr: "" };
        },
      },
    });
    expect(compiledOut).toBe("");
    expect(plistInstall.loaded).toBe(true);
    expect(launchctlCalls).toEqual([
      ["launchctl", "bootout", "gui/501/xyz.tinycloud.node.tray"],
      ["launchctl", "bootstrap", "gui/501", plistInstall.file],
    ]);
    const plistXml = readFileSync(plistInstall.file, "utf8");
    expect(plistXml).toContain(prebuilt);
    expect(plistXml).toContain("<key>SuccessfulExit</key>");

    const uninstalledMac = uninstallTrayAutostart({ paths, deps: { platform: "darwin" } });
    expect(uninstalledMac.removed).toBe(true);
    expect(existsSync(plistInstall.file)).toBe(false);

    expect(resolveCliBinaryPath().endsWith("/tinycloud")).toBe(true);
  });

  test("launchTrayApp refuses cleanly without DISPLAY/WAYLAND_DISPLAY on headless Linux", () => {
    const home = makeTempHome();
    const paths = resolveLocalNodePaths({ homeDir: home });
    expect(() =>
      launchTrayApp({
        cliBin: "/usr/local/bin/tinycloud",
        paths,
        deps: { platform: "linux", env: {} },
      }),
    ).toThrow(CLIError);
  });
});
