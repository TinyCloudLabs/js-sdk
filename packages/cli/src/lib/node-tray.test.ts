import { afterEach, describe, expect, test } from "bun:test";
import { existsSync, mkdirSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { CLIError } from "../output/errors.js";
import { ensureLocalNodeDirs, resolveLocalNodePaths, writeLocalNodeState } from "./local-node.js";
import {
  collectTraySnapshot,
  installTrayAutostart,
  launchTrayApp,
  renderLinuxTrayDesktopEntry,
  renderMacosTrayLaunchdPlist,
  resolveCliBinaryPath,
  uninstallTrayAutostart,
} from "./node-tray.js";

const tempDirs: string[] = [];

function makeTempHome(): string {
  const dir = mkdtempSync(join(tmpdir(), "tc-node-tray-test-"));
  tempDirs.push(dir);
  return dir;
}

afterEach(() => {
  while (tempDirs.length > 0) {
    rmSync(tempDirs.pop()!, { recursive: true, force: true });
  }
});

describe("node-tray", () => {
  test("collects running snapshot with storage and connected profile details", async () => {
    const home = makeTempHome();
    const paths = resolveLocalNodePaths({ homeDir: home });
    ensureLocalNodeDirs(paths);
    writeFileSync(join(paths.dataDir, "caps.db"), Buffer.alloc(1024));
    mkdirSync(join(paths.profilesDir, "app1"), { recursive: true });
    writeFileSync(join(paths.profilesDir, "app1", "profile.json"), JSON.stringify({ host: "http://127.0.0.1:18089" }));
    writeLocalNodeState(paths.stateFile, {
      version: 1,
      binaryPath: "/usr/local/bin/tinycloud-node",
      host: "127.0.0.1",
      port: 18089,
      url: "http://127.0.0.1:18089",
      dataDir: paths.dataDir,
      configFile: paths.configFile,
      envFile: paths.envFile,
      nodeDid: "did:key:z6MkTest",
      serviceManager: "detached-pid",
      updatedAt: new Date().toISOString(),
    });

    const snapshot = await collectTraySnapshot({
      paths,
      fetchImpl: (async (url: string | URL | Request) => {
        if (String(url).endsWith("/healthz")) return new Response("ok", { status: 200 });
        return new Response(JSON.stringify({ nodeId: "did:key:z6MkTest", version: "1.26.32" }), { status: 200 });
      }) as typeof fetch,
      serviceDeps: {
        platform: "linux",
        homeDir: home,
        run: () => ({ status: 1, stdout: "", stderr: "" }),
      },
    });

    expect(snapshot.state).toBe("running");
    expect(snapshot.nodeDid).toBe("did:key:z6MkTest");
    expect(snapshot.storage.totalBytes).toBe(1024);
    expect(snapshot.connected.localProfiles).toEqual(["app1"]);
    expect(snapshot.remote.enabled).toBe(false);
  });

  test("renders and installs/uninstalls Linux and macOS tray autostart entries", () => {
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

    let compiledOut = "";
    const plistInstall = installTrayAutostart({
      cliBin: "/usr/local/bin/tinycloud",
      paths,
      deps: {
        platform: "darwin",
        compileSwift: (_src, out) => {
          compiledOut = out;
          writeFileSync(out, "mach-o");
        },
      },
    });
    expect(existsSync(compiledOut)).toBe(true);
    expect(existsSync(plistInstall.file)).toBe(true);
    const plistXml = readFileSync(plistInstall.file, "utf8");
    expect(plistXml).toContain("LimitLoadToSessionType");
    expect(plistXml).toContain("<key>EnvironmentVariables</key>");
    expect(plistXml).toContain("<key>PATH</key>");
    expect(plistXml).toContain("<key>TC_HOME</key>");

    const launchctlCalls: string[][] = [];
    const uninstalledMac = uninstallTrayAutostart({
      paths,
      deps: {
        platform: "darwin",
        uid: 501,
        run: (argv) => {
          launchctlCalls.push([...argv]);
          return { status: 0, stdout: "", stderr: "" };
        },
      },
    });
    expect(uninstalledMac.removed).toBe(true);
    expect(launchctlCalls).toContainEqual(["launchctl", "bootout", "gui/501/xyz.tinycloud.node.tray"]);

    expect(renderLinuxTrayDesktopEntry({ cliBin: "/bin/tc", trayScript: "/opt/linux-tray.py" })).toContain("--cli");
    const renderedPlist = renderMacosTrayLaunchdPlist({
      menubarBinary: "/bin/mb",
      cliBin: "/bin/tc",
      logFile: "/tmp/t.log",
      env: { PATH: "/custom/bin" },
      tcHome: "/Users/alice",
    });
    expect(renderedPlist).toContain("Aqua");
    expect(renderedPlist).toContain("<key>EnvironmentVariables</key>");
    expect(renderedPlist).toContain("/custom/bin");
    expect(renderedPlist).toContain("/Users/alice");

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

  test("collectTraySnapshot surfaces tinycloud-link LAN and remote URLs without leaking secrets", async () => {
    const home = makeTempHome();
    const paths = resolveLocalNodePaths({ homeDir: home });
    ensureLocalNodeDirs(paths);
    const secret = "0x4444444444444444444444444444444444444444444444444444444444444444";
    writeFileSync(paths.configFile, "");
    writeFileSync(
      paths.envFile,
      `TINYCLOUD_KEYS__TYPE=Static\nTINYCLOUD_KEYS__SECRET=${secret}\n`,
      { mode: 0o600 },
    );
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
      link: {
        enabled: true,
        linkName: "tray-node",
        localUrl: "https://tray-node.local.tinycloud.link:8443",
        serviceUrl: "https://api.tinycloud.link",
        bind: "0.0.0.0:8443",
        updatedAt: new Date().toISOString(),
      },
      remote: {
        provider: "tinycloud-link",
        mode: "tinycloud-link",
        url: "https://tray-node.tinycloud.link",
        target: "http://127.0.0.1:8081",
        linkName: "tray-node",
        lanUrl: "https://tray-node.local.tinycloud.link:8443",
        serviceUrl: "https://api.tinycloud.link",
        bind: "0.0.0.0:8443",
        enabledAt: new Date().toISOString(),
      },
      updatedAt: new Date().toISOString(),
    });

    const snapshot = await collectTraySnapshot({
      paths,
      serviceDeps: {
        platform: "linux",
        run: () => ({ status: 0, stdout: "", stderr: "" }),
        isPidAlive: () => false,
        readPidCmdline: () => "",
      },
      fetchImpl: (async (input: string | URL) => {
        const urlStr = String(input);
        if (urlStr.endsWith("/info")) {
          return new Response(
            JSON.stringify({ node_id: "did:key:z6MkTrayMock", version: "1.26.32" }),
            { status: 200, headers: { "content-type": "application/json" } },
          );
        }
        return new Response(JSON.stringify({ ok: true }), {
          status: 200,
          headers: { "content-type": "application/json" },
        });
      }) as typeof fetch,
      remoteDeps: {
        runWithEnv: (argv) => {
          const sub = argv.slice(1, 4).join(" ");
          if (sub === "node link status") {
            return {
              status: 0,
              stderr: "",
              stdout: JSON.stringify({
                enabled: true,
                linkName: "tray-node",
                localUrl: "https://tray-node.local.tinycloud.link:8443",
                serviceUrl: "https://api.tinycloud.link",
                bind: "0.0.0.0:8443",
                linkListener: "running",
              }),
            };
          }
          if (sub === "node tunnel status") {
            return {
              status: 0,
              stderr: "",
              stdout: JSON.stringify({
                tunnelEnabled: true,
                connected: true,
                remoteUrl: "https://tray-node.tinycloud.link",
              }),
            };
          }
          throw new Error(`Unexpected argv: ${argv.join(" ")}`);
        },
      },
    });

    expect(snapshot.link?.enabled).toBe(true);
    expect(snapshot.link?.localUrl).toBe("https://tray-node.local.tinycloud.link:8443");
    expect(snapshot.remote.provider).toBe("tinycloud-link");
    expect(snapshot.remote.url).toBe("https://tray-node.tinycloud.link");
    expect(snapshot.remote.lanUrl).toBe("https://tray-node.local.tinycloud.link:8443");
    expect(snapshot.remote.connected).toBe(true);
    expect(JSON.stringify(snapshot)).not.toContain(secret);
  });
});
