import { afterEach, describe, expect, test } from "bun:test";
import { existsSync, lstatSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import {
  ensureLocalNodeDirs,
  ensureNodeSecretEnv,
  readLocalNodeState,
  readNodeSecretEnvForSpawn,
  resolveLocalNodePaths,
  writeLocalNodeState,
  writeNodeConfig,
} from "./local-node.js";
import {
  getLocalNodeServiceStatus,
  installLocalNodeService,
  isMatchingProcess,
  LOCAL_NODE_LAUNCHD_LABEL,
  LOCAL_NODE_SYSTEMD_UNIT,
  parseSystemdProperties,
  readLocalNodeLogs,
  renderLocalNodeLaunchdPlist,
  renderLocalNodeSystemdUnit,
  renderMacosLaunchWrapper,
  restartLocalNodeService,
  startLocalNodeService,
  stopLocalNodeService,
  uninstallLocalNodeService,
} from "./node-service.js";

const tempDirs: string[] = [];

function makeTempHome(): string {
  const dir = mkdtempSync(join(tmpdir(), "tc-node-svc-test-"));
  tempDirs.push(dir);
  return dir;
}

afterEach(() => {
  while (tempDirs.length > 0) {
    rmSync(tempDirs.pop()!, { recursive: true, force: true });
  }
});

describe("node-service supervisor", () => {
  test("renders systemd unit without embedding secrets", () => {
    const unit = renderLocalNodeSystemdUnit({
      binaryPath: "/usr/local/bin/tinycloud-node",
      configFile: "/home/alice/.tinycloud/node/tinycloud.toml",
      envFile: "/home/alice/.tinycloud/node/node.env",
      dataDir: "/home/alice/.tinycloud/node/data",
      stdoutLog: "/home/alice/.tinycloud/node/logs/tinycloud-node.log",
      stderrLog: "/home/alice/.tinycloud/node/logs/tinycloud-node.err.log",
    });
    expect(unit).toContain("EnvironmentFile=/home/alice/.tinycloud/node/node.env");
    expect(unit).toContain('ExecStart="/usr/local/bin/tinycloud-node" serve --config "/home/alice/.tinycloud/node/tinycloud.toml"');
    expect(unit).not.toContain("TINYCLOUD_KEYS__SECRET");
  });

  test("renders macOS launchd plist and strict 0700 wrapper with zero secrets in plist", () => {
    const wrapper = renderMacosLaunchWrapper({
      binaryPath: "/opt/homebrew/bin/tinycloud-node",
      configFile: "/Users/alice/.tinycloud/node/tinycloud.toml",
      envFile: "/Users/alice/.tinycloud/node/node.env",
    });
    expect(wrapper).toContain("TINYCLOUD_KEYS__SECRET");
    expect(wrapper).toContain("exec '/opt/homebrew/bin/tinycloud-node' serve --config '/Users/alice/.tinycloud/node/tinycloud.toml'");

    const plist = renderLocalNodeLaunchdPlist({
      wrapperPath: "/Users/alice/.tinycloud/node/bin/start-local-node.sh",
      dataDir: "/Users/alice/.tinycloud/node/data",
      stdoutLog: "/Users/alice/.tinycloud/node/logs/tinycloud-node.log",
      stderrLog: "/Users/alice/.tinycloud/node/logs/tinycloud-node.err.log",
    });
    expect(plist).toContain(`<string>${LOCAL_NODE_LAUNCHD_LABEL}</string>`);
    expect(plist).toContain("start-local-node.sh");
    expect(plist).not.toContain("TINYCLOUD_KEYS__SECRET");
  });

  test("headless Linux fallback writes systemd unit AND manages detached PID safely", async () => {
    const home = makeTempHome();
    const paths = resolveLocalNodePaths({ homeDir: home });
    ensureLocalNodeDirs(paths);
    ensureNodeSecretEnv(paths.envFile, { stopAt: paths.root });
    writeNodeConfig(paths.configFile, { port: 18082, dataDir: paths.dataDir, stopAt: paths.root });
    const secret = readNodeSecretEnvForSpawn(paths.envFile).TINYCLOUD_KEYS__SECRET;

    const fakeBin = join(home, "tinycloud-node");
    writeFileSync(fakeBin, "#!/bin/sh\nexit 0\n");

    let alive = false;
    const signals: Array<{ pid: number; sig: string }> = [];
    let spawnEnv: NodeJS.ProcessEnv | undefined;

    const deps = {
      platform: "linux" as const,
      homeDir: home,
      run: (argv: readonly string[]) => {
        if (argv[0] === "systemctl" && argv[1] === "--user" && argv[2] === "show-environment") {
          return { status: 1, stdout: "", stderr: "Failed to connect to bus" };
        }
        return { status: 0, stdout: "", stderr: "" };
      },
      spawnDetached: (_cmd: string, _args: readonly string[], opts: { env: NodeJS.ProcessEnv }) => {
        spawnEnv = opts.env;
        alive = true;
        return { pid: 424242 };
      },
      isPidAlive: (pid: number) => pid === 424242 && alive,
      readPidCmdline: (pid: number) => (pid === 424242 ? `${fakeBin} serve --config ${paths.configFile}` : null),
      sendSignal: (pid: number, sig: NodeJS.Signals) => {
        signals.push({ pid, sig });
        if (sig === "SIGTERM") alive = false;
      },
    };

    const installed = await installLocalNodeService({
      paths,
      binaryPath: fakeBin,
      port: 18082,
      start: true,
      deps,
    });
    expect(installed.serviceManager).toBe("detached-pid");
    expect(installed.systemdUnitWritten).toBe(true);
    expect(installed.running).toBe(true);
    expect(installed.pid).toBe(424242);
    expect(spawnEnv?.TINYCLOUD_KEYS__SECRET).toBe(secret);

    const unitPath = join(home, ".config", "systemd", "user", LOCAL_NODE_SYSTEMD_UNIT);
    expect(existsSync(unitPath)).toBe(true);
    expect(readFileSync(unitPath, "utf8")).not.toContain(secret);
    expect(readFileSync(paths.stateFile, "utf8")).not.toContain(secret);
    expect(readLocalNodeState(paths.stateFile)?.serviceManager).toBe("detached-pid");

    const stopped = await stopLocalNodeService({ paths, deps });
    expect(stopped.running).toBe(false);
    expect(signals).toEqual([{ pid: 424242, sig: "SIGTERM" }]);

    const restarted = await startLocalNodeService({ paths, deps });
    expect(restarted.running).toBe(true);
    expect(restarted.pid).toBe(424242);

    const uninstalled = await uninstallLocalNodeService({ paths, deps });
    expect(uninstalled.installed).toBe(false);
    expect(existsSync(unitPath)).toBe(false);
  });

  test("macOS launchd-user install, status, stop, and uninstall invoke launchctl cleanly", async () => {
    const home = makeTempHome();
    const paths = resolveLocalNodePaths({ homeDir: home });
    ensureLocalNodeDirs(paths);
    ensureNodeSecretEnv(paths.envFile, { stopAt: paths.root });
    writeNodeConfig(paths.configFile, { port: 8081, dataDir: paths.dataDir, stopAt: paths.root });
    const secret = readNodeSecretEnvForSpawn(paths.envFile).TINYCLOUD_KEYS__SECRET;

    const fakeBin = "/usr/local/bin/tinycloud-node";
    const calls: string[][] = [];
    let loaded = false;

    const deps = {
      platform: "darwin" as const,
      homeDir: home,
      uid: 501,
      run: (argv: readonly string[]) => {
        calls.push([...argv]);
        if (argv[0] === "launchctl" && argv[1] === "bootstrap") {
          loaded = true;
          return { status: 0, stdout: "", stderr: "" };
        }
        if (argv[0] === "launchctl" && argv[1] === "bootout") {
          loaded = false;
          return { status: 0, stdout: "", stderr: "" };
        }
        if (argv[0] === "launchctl" && argv[1] === "print") {
          return loaded
            ? { status: 0, stdout: "state = running\npid = 9191\n", stderr: "" }
            : { status: 1, stdout: "", stderr: "Could not find service" };
        }
        return { status: 0, stdout: "", stderr: "" };
      },
    };

    const installed = await installLocalNodeService({ paths, binaryPath: fakeBin, port: 8081, start: true, deps });
    expect(installed.serviceManager).toBe("launchd-user");
    expect(installed.launchdPlistWritten).toBe(true);
    expect(installed.running).toBe(true);
    expect(installed.pid).toBe(9191);

    const plistPath = join(home, "Library", "LaunchAgents", `${LOCAL_NODE_LAUNCHD_LABEL}.plist`);
    expect(readFileSync(plistPath, "utf8")).not.toContain(secret);
    expect(lstatSync(paths.launchWrapper).mode & 0o777).toBe(0o700);
    expect(calls.some((c) => c[0] === "launchctl" && c[1] === "bootstrap" && c[2] === "gui/501")).toBe(true);
    // Fresh bootstrap (with RunAtLoad) must NOT immediately kickstart -k on install.
    expect(calls.some((c) => c[0] === "launchctl" && c[1] === "kickstart")).toBe(false);

    // When already loaded, restartLocalNodeService invokes kickstart -k without re-bootstrapping.
    calls.length = 0;
    await restartLocalNodeService({ paths, deps });
    expect(calls.some((c) => c[0] === "launchctl" && c[1] === "bootstrap")).toBe(false);
    expect(calls.some((c) => c[0] === "launchctl" && c[1] === "kickstart" && c[2] === "-k")).toBe(true);

    const status = getLocalNodeServiceStatus({ paths, deps });
    expect(status.running).toBe(true);
    await uninstallLocalNodeService({ paths, deps });
    expect(existsSync(plistPath)).toBe(false);
    expect(existsSync(paths.launchWrapper)).toBe(false);
  });

  test("re-running installLocalNodeService in detached-pid mode stops old PID, and isMatchingProcess requires config path", async () => {
    const home = makeTempHome();
    const paths = resolveLocalNodePaths({ homeDir: home });
    ensureLocalNodeDirs(paths);
    ensureNodeSecretEnv(paths.envFile, { stopAt: paths.root });
    writeNodeConfig(paths.configFile, { port: 18082, dataDir: paths.dataDir, stopAt: paths.root });

    const fakeBin = join(home, "tinycloud-node");
    writeFileSync(fakeBin, "#!/bin/sh\nexit 0\n");

    let currentPid = 111111;
    let alivePid: number | null = null;
    const signals: Array<{ pid: number; sig: string }> = [];

    const deps = {
      platform: "linux" as const,
      homeDir: home,
      run: () => ({ status: 1, stdout: "", stderr: "no dbus" }),
      spawnDetached: () => {
        const pid = currentPid;
        currentPid += 1;
        alivePid = pid;
        return { pid };
      },
      isPidAlive: (pid: number) => pid === alivePid,
      readPidCmdline: (pid: number) => (pid === alivePid ? `${fakeBin} serve --config ${paths.configFile}` : null),
      sendSignal: (pid: number, sig: NodeJS.Signals) => {
        signals.push({ pid, sig });
        if (sig === "SIGTERM" && pid === alivePid) alivePid = null;
      },
    };

    const first = await installLocalNodeService({ paths, binaryPath: fakeBin, port: 18082, start: true, deps });
    expect(first.pid).toBe(111111);

    const second = await installLocalNodeService({ paths, binaryPath: fakeBin, port: 18083, start: true, deps });
    expect(second.pid).toBe(111112);
    expect(signals).toEqual([{ pid: 111111, sig: "SIGTERM" }]);

    // Process cmdline containing `tinycloud-node` (e.g., `tail -f`) without configFile must NOT match.
    expect(
      isMatchingProcess(
        777777,
        ["tinycloud-node", fakeBin],
        {
          isPidAlive: () => true,
          readPidCmdline: () => "tail -f /var/log/tinycloud-node.log",
        },
        paths.configFile,
      ),
    ).toBe(false);
  });

  test("readLocalNodeLogs redacts any leaked secret", () => {
    const home = makeTempHome();
    const paths = resolveLocalNodePaths({ homeDir: home });
    ensureLocalNodeDirs(paths);
    ensureNodeSecretEnv(paths.envFile, { stopAt: paths.root });
    const secret = readNodeSecretEnvForSpawn(paths.envFile).TINYCLOUD_KEYS__SECRET;
    writeFileSync(paths.stdoutLog, `boot ok\nTINYCLOUD_KEYS__SECRET=${secret}\nready\n`);
    writeFileSync(paths.stderrLog, `warn ${secret}\n`);

    const logs = readLocalNodeLogs(paths, 10);
    expect(logs.stdout.join("\n")).not.toContain(secret);
    expect(logs.stderr.join("\n")).not.toContain(secret);
    expect(logs.stdout.join("\n")).toContain("[REDACTED]");
  });
  test("parseSystemdProperties reads Key=value lines in any order", () => {
    for (const stdout of ["ActiveState=active\nMainPID=4321\n", "MainPID=4321\nActiveState=active\n"]) {
      const properties = parseSystemdProperties(stdout);
      expect(properties.get("ActiveState")).toBe("active");
      expect(properties.get("MainPID")).toBe("4321");
    }
  });

  for (const [order, stdout] of [
    ["ActiveState first", "ActiveState=active\nMainPID=4321\n"],
    ["MainPID first", "MainPID=4321\nActiveState=active\n"],
  ] as const) {
    test(`systemd-user status reports an active service as running (${order})`, async () => {
      const home = makeTempHome();
      const paths = resolveLocalNodePaths({ homeDir: home });
      ensureLocalNodeDirs(paths);
      ensureNodeSecretEnv(paths.envFile, { stopAt: paths.root });
      writeNodeConfig(paths.configFile, { port: 18083, dataDir: paths.dataDir, stopAt: paths.root });
      const showCalls: string[][] = [];
      const deps = {
        platform: "linux" as const,
        homeDir: home,
        checkLinger: () => true,
        isPidAlive: () => false,
        sendSignal: () => {},
        run: (argv: readonly string[]) => {
          if (argv[0] === "systemctl" && argv[2] === "show") {
            showCalls.push([...argv]);
            return { status: 0, stdout, stderr: "" };
          }
          return { status: 0, stdout: "", stderr: "" };
        },
      };

      const installed = await installLocalNodeService({ paths, binaryPath: join(home, "tinycloud-node"), port: 18083, start: true, deps });
      expect(installed.serviceManager).toBe("systemd-user");
      expect(installed.running).toBe(true);
      expect(installed.activeState).toBe("active");
      expect(installed.pid).toBe(4321);
      expect(installed.serviceNotice).toBeUndefined();
      expect(showCalls.every((argv) => !argv.includes("--value"))).toBe(true);

      const status = getLocalNodeServiceStatus({ paths, deps });
      expect(status.running).toBe(true);
      expect(status.pid).toBe(4321);
    });
  }

  test("background-process fallback says it stops at the next restart and how to switch", async () => {
    const home = makeTempHome();
    const paths = resolveLocalNodePaths({ homeDir: home });
    ensureLocalNodeDirs(paths);
    ensureNodeSecretEnv(paths.envFile, { stopAt: paths.root });
    writeNodeConfig(paths.configFile, { port: 18084, dataDir: paths.dataDir, stopAt: paths.root });
    const fakeBin = join(home, "tinycloud-node");
    let userServices = false;
    let alive = false;
    const deps = {
      platform: "linux" as const,
      homeDir: home,
      user: "alice",
      run: (argv: readonly string[]) => {
        if (argv[0] === "systemctl" && argv[2] === "show-environment") {
          return userServices ? { status: 0, stdout: "", stderr: "" } : { status: 1, stdout: "", stderr: "Failed to connect to bus" };
        }
        return { status: 0, stdout: "", stderr: "" };
      },
      spawnDetached: () => {
        alive = true;
        return { pid: 525252 };
      },
      isPidAlive: (pid: number) => pid === 525252 && alive,
      readPidCmdline: (pid: number) => (pid === 525252 ? `${fakeBin} serve --config ${paths.configFile}` : null),
      sendSignal: () => {
        alive = false;
      },
    };

    const installed = await installLocalNodeService({ paths, binaryPath: fakeBin, port: 18084, start: true, deps });
    expect(installed.serviceManager).toBe("detached-pid");
    expect(installed.serviceNotice).toContain("stops when the machine restarts");
    expect(installed.serviceNotice).toContain("sudo loginctl enable-linger alice");
    expect(installed.serviceNotice).toContain("tinycloud node service install");
    expect(installed.serviceNotice).not.toContain("--data-dir");

    // Once user services work, status suggests switching to one.
    userServices = true;
    const status = getLocalNodeServiceStatus({ paths, deps });
    expect(status.serviceManager).toBe("detached-pid");
    expect(status.serviceNotice).toContain("user services are available now");
    expect(status.serviceNotice).toContain("tinycloud node service install");
    expect(status.serviceNotice).not.toContain("loginctl");
  });

  test("background-process notice keeps an account name it cannot quote out of the command", () => {
    const home = makeTempHome();
    const paths = resolveLocalNodePaths({ homeDir: home });
    ensureLocalNodeDirs(paths);
    ensureNodeSecretEnv(paths.envFile, { stopAt: paths.root });
    writeNodeConfig(paths.configFile, { port: 18085, dataDir: paths.dataDir, stopAt: paths.root });
    const status = getLocalNodeServiceStatus({
      paths,
      deps: {
        platform: "linux",
        homeDir: home,
        user: "x; rm -rf ~",
        run: () => ({ status: 1, stdout: "", stderr: "no bus" }),
      },
    });
    expect(status.serviceNotice).toContain("sudo loginctl enable-linger $USER");
    expect(status.serviceNotice).not.toContain("rm -rf");
  });

  // TC-4709: `tinycloud node service install` (with or without --node-bin) may point the service at another
  // executable without asking the node, so the release on record is dropped until the node reports one again.
  test("installing the service drops the release on record and keeps the node ID", async () => {
    const home = makeTempHome();
    const paths = resolveLocalNodePaths({ homeDir: home });
    ensureLocalNodeDirs(paths);
    ensureNodeSecretEnv(paths.envFile, { stopAt: paths.root });
    writeNodeConfig(paths.configFile, { port: 8081, dataDir: paths.dataDir, stopAt: paths.root });
    const recorded = {
      version: 1 as const, host: "127.0.0.1", port: 8081, url: "http://127.0.0.1:8081", dataDir: paths.dataDir,
      configFile: paths.configFile, envFile: paths.envFile, nodeDid: "did:key:z6MkNodeKeyStaysTheSame", nodeVersion: "1.26.43",
      serviceManager: "launchd-user" as const, updatedAt: "2026-12-01T00:00:00.000Z",
    };
    const deps = { platform: "darwin" as const, homeDir: home, uid: 501, run: () => ({ status: 0, stdout: "", stderr: "" }) };
    for (const binaryPath of [join(home, "custom", "tinycloud-node"), "/usr/local/bin/tinycloud-node"]) {
      writeLocalNodeState(paths.stateFile, { ...recorded, binaryPath: "/usr/local/bin/tinycloud-node" });
      await installLocalNodeService({ paths, binaryPath, port: 8081, start: false, deps });
      const state = readLocalNodeState(paths.stateFile);
      expect(state?.binaryPath).toBe(binaryPath);
      expect(state?.nodeDid).toBe("did:key:z6MkNodeKeyStaysTheSame");
      expect(state).not.toHaveProperty("nodeVersion");
    }
  });
});
