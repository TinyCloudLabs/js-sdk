import { afterEach, describe, expect, test } from "bun:test";
import { Command } from "commander";
import {
  chmodSync,
  existsSync,
  mkdirSync,
  mkdtempSync,
  readFileSync,
  rmSync,
  statSync,
  symlinkSync,
  writeFileSync,
} from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { registerFeedCommand } from "../commands/feed.js";
import { CLIError } from "../output/errors.js";
import {
  buildFeedServiceEnv,
  buildFeedWatchArgv,
  checkLinuxLinger,
  defaultFeedServiceName,
  ensurePrivateLogFile,
  getFeedWatchServiceStatus,
  installFeedWatchService,
  launchdPlist,
  linuxLingerNotice,
  resolveFeedServiceAction,
  systemdUnitFile,
  uninstallFeedWatchService,
  validateServiceName,
} from "./service.js";

const tempDirs: string[] = [];

afterEach(() => {
  for (const dir of tempDirs.splice(0)) {
    rmSync(dir, { recursive: true, force: true });
  }
});

function makeTempDir(prefix = "tc2205-service-"): string {
  const dir = mkdtempSync(join(tmpdir(), prefix));
  tempDirs.push(dir);
  return dir;
}

describe("feed watch service flag validation and naming", () => {
  test("validates mutually exclusive lifecycle actions and refuses stdout-only or --once installs", () => {
    expect(resolveFeedServiceAction({})).toBeUndefined();
    expect(resolveFeedServiceAction({ installService: true, webhook: "https://hooks.example.test/f" })).toBe("install");
    expect(resolveFeedServiceAction({ installService: true, runner: '["node","r.js"]' })).toBe("install");
    expect(resolveFeedServiceAction({ uninstallService: true })).toBe("uninstall");
    expect(resolveFeedServiceAction({ serviceStatus: true })).toBe("status");

    for (const invalid of [
      { installService: true, uninstallService: true, webhook: "https://hooks.example.test/f" },
      { installService: true, serviceStatus: true, webhook: "https://hooks.example.test/f" },
      { uninstallService: true, serviceStatus: true },
      { dryRun: true },
      { dryRun: true, serviceStatus: true },
      { installService: true },
      { installService: true, once: true, webhook: "https://hooks.example.test/f" },
    ]) {
      expect(() => resolveFeedServiceAction(invalid)).toThrow(CLIError);
    }
  });

  test("validates --service-name and builds deterministic default names", () => {
    expect(validateServiceName("writer-agent-01")).toBe("writer-agent-01");
    expect(defaultFeedServiceName("My_Profile", "Agent.One")).toBe("my-profile-agent-one");
    expect(defaultFeedServiceName("very-long-profile-name", "very-long-agent-token").length).toBeLessThanOrEqual(32);

    for (const bad of ["../escape", "BadCaps", "-leading", "a/b", "name\nline", "unit@1", "pct%s", ""]) {
      expect(() => validateServiceName(bad)).toThrow(CLIError);
    }
  });

  test("registers service lifecycle flags on feed watch", () => {
    const program = new Command();
    registerFeedCommand(program);
    const feed = program.commands.find((cmd) => cmd.name() === "feed");
    const watch = feed?.commands.find((cmd) => cmd.name() === "watch");
    const flags = watch?.options.map((opt) => opt.long) ?? [];
    expect(flags).toContain("--install-service");
    expect(flags).toContain("--uninstall-service");
    expect(flags).toContain("--service-status");
    expect(flags).toContain("--dry-run");
    expect(flags).toContain("--service-name");
  });
});

describe("systemd unit and launchd plist security rendering", () => {
  test("escapes systemd %/$ quotes and sets UMask=0077 without secrets in env", () => {
    const dir = makeTempDir();
    const env = buildFeedServiceEnv(
      {
        PATH: "/usr/local/bin:/usr/bin",
        TC_HOST: "https://node.example.test",
        TINYCLOUD_RETRY: "0",
        OPENAI_API_KEY: "sk-must-never-appear",
        TC_PRIVATE_KEY: "0xdeadbeef",
        WEBHOOK_SECRET: "secret-must-never-appear",
      },
      join(dir, "tc%home"),
    );
    expect(Object.keys(env).sort()).toEqual(["PATH", "TC_HOME", "TC_HOST", "TINYCLOUD_RETRY"]);

    const unit = systemdUnitFile({
      name: "writer-01",
      argv: ["/usr/bin/node", "/opt/cli/index.js", "feed", "watch", "--runner", '["node","100%$ok"]'],
      cwd: join(dir, "work%dir"),
      env,
      logFile: join(dir, "logs%dir", "feed-watch-writer-01.log"),
    });
    expect(unit).toContain("UMask=0077");
    expect(unit).toContain("KillMode=control-group");
    expect(unit).toContain("Restart=always");
    expect(unit).toContain(`WorkingDirectory=${join(dir, "work%%dir")}`);
    expect(unit).toContain(`StandardOutput=append:${join(dir, "logs%%dir", "feed-watch-writer-01.log")}`);
    expect(unit).toContain(`StandardError=append:${join(dir, "logs%%dir", "feed-watch-writer-01.log")}`);
    expect(unit).toContain('"[\\"node\\",\\"100%%$$ok\\"]"');
    expect(unit).not.toContain("sk-must-never-appear");
    expect(unit).not.toContain("0xdeadbeef");
    expect(unit).not.toContain("secret-must-never-appear");
  });

  test("escapes XML special chars and sets Umask 63 in launchd plist", () => {
    const dir = makeTempDir();
    const plist = launchdPlist({
      name: "writer-02",
      argv: ["/usr/local/bin/node", "/opt/cli/index.js", "--webhook", "https://hooks.example.test/h?a=1&b=2"],
      cwd: join(dir, "cwd&one"),
      env: { PATH: "/usr/bin:/bin", TC_HOME: join(dir, "tc<home>") },
      logFile: join(dir, "log's.log"),
    });
    expect(plist).toContain("<key>Label</key>\n  <string>xyz.tinycloud.feed.watch.writer-02</string>");
    expect(plist).toContain("<key>Umask</key>\n  <integer>63</integer>");
    expect(plist).toContain("<key>AbandonProcessGroup</key>\n  <false/>");
    expect(plist).toContain("https://hooks.example.test/h?a=1&amp;b=2");
    expect(plist).toContain("cwd&amp;one");
    expect(plist).toContain("tc&lt;home&gt;");
    expect(plist).toContain("log&apos;s.log");
  });

  test("rejects newlines and control characters in argv, cwd, logFile, and env", () => {
    const dir = makeTempDir();
    expect(() => systemdUnitFile({
      name: "bad-newline",
      argv: ["/usr/bin/node", "bad\nExecStart=/bin/sh"],
      cwd: dir,
      env: { PATH: "/usr/bin", TC_HOME: dir },
      logFile: join(dir, "feed.log"),
    })).toThrow(CLIError);
    expect(() => launchdPlist({
      name: "bad-ctrl",
      argv: ["/usr/bin/node", "/opt/cli.js"],
      cwd: dir,
      env: { PATH: "/usr/bin", TC_HOME: dir },
      logFile: join(dir, "feed\x07.log"),
    })).toThrow(CLIError);
  });

  test("reconstructs deterministic argv stripping one-shot/install flags and canonicalizing paths", () => {
    const dir = makeTempDir();
    const runnerBin = join(dir, "bin", "my-runner");
    mkdirSync(join(dir, "bin"), { recursive: true });
    writeFileSync(runnerBin, "#!/bin/sh\nexit 0\n", { mode: 0o755 });

    const argv = buildFeedWatchArgv({
      execPath: join(dir, "node"),
      entryScript: join(dir, "cli", "index.js"),
      profile: "agent-prof",
      host: "https://node.example.test",
      retry: false,
      agent: "writer",
      space: "applications",
      recipient: "runtime-1",
      handoffPath: join(dir, "profile", "feed-writer.sqlite"),
      runnerArgv: ["my-runner", "--flag"],
      pathEnv: join(dir, "bin"),
      autoAck: true,
    });
    expect(argv).toContain("--no-retry");
    expect(argv).toContain("--auto-ack");
    expect(argv).toContain(JSON.stringify([runnerBin, "--flag"]));
    expect(argv).not.toContain("--once");
    expect(argv).not.toContain("--install-service");
    expect(argv).not.toContain("--dry-run");
  });
});

describe("install, dry-run, 0600 logs, uninstall, and status lifecycle", () => {
  test("dry-run install and uninstall print plans without creating files or invoking systemctl/launchctl", () => {
    const home = makeTempDir("tc2205-home-");
    const profileDir = join(home, ".tinycloud", "profiles", "default");
    const handoffPath = join(profileDir, "feed-writer.sqlite");
    const logFile = join(profileDir, "feed-watch-default-writer.log");

    let calls = 0;
    const installPlan = installFeedWatchService({
      platform: "linux",
      home,
      profileDir,
      handoffPath,
      deliveryMode: "webhook",
      dryRun: true,
      spec: {
        name: "default-writer",
        argv: ["/usr/bin/node", "/opt/cli.js", "feed", "watch"],
        cwd: profileDir,
        env: { PATH: "/usr/bin:/bin", TC_HOME: join(home, ".tinycloud") },
        logFile,
      },
      run: () => {
        calls += 1;
        return { status: 0, stdout: "", stderr: "" };
      },
    });
    expect(installPlan.dryRun).toBe(true);
    expect(installPlan.plan).toContain("tinycloud-feed-watch-default-writer.service");
    expect(installPlan.plan).toContain("systemctl --user enable --now");
    expect(existsSync(installPlan.file)).toBe(false);
    expect(existsSync(logFile)).toBe(false);

    const uninstallPlan = uninstallFeedWatchService({
      platform: "darwin",
      home,
      uid: 501,
      serviceName: "default-writer",
      handoffPath,
      logFile,
      dryRun: true,
      run: () => {
        calls += 1;
        return { status: 0, stdout: "", stderr: "" };
      },
    });
    expect(uninstallPlan.dryRun).toBe(true);
    expect(uninstallPlan.plan).toContain("launchctl bootout gui/501/xyz.tinycloud.feed.watch.default-writer");
    expect(calls).toBe(0);
  });

  test("pre-creates 0600 log files inside 0700 profile dir and refuses symlinks", () => {
    const dir = makeTempDir();
    const profileDir = join(dir, "profile");
    const logFile = join(profileDir, "feed-watch-a.log");
    ensurePrivateLogFile(profileDir, logFile);
    if (process.platform !== "win32") {
      expect(statSync(profileDir).mode & 0o777).toBe(0o700);
      expect(statSync(logFile).mode & 0o777).toBe(0o600);
    }

    const symlinkLog = join(profileDir, "sym.log");
    symlinkSync(logFile, symlinkLog);
    expect(() => ensurePrivateLogFile(profileDir, symlinkLog)).toThrow(CLIError);

    const symlinkTargetHome = makeTempDir();
    const unitDir = join(symlinkTargetHome, ".config", "systemd", "user");
    mkdirSync(unitDir, { recursive: true });
    symlinkSync(logFile, join(unitDir, "tinycloud-feed-watch-sym.service"));
    expect(() => installFeedWatchService({
      platform: "linux",
      home: symlinkTargetHome,
      profileDir,
      handoffPath: join(profileDir, "feed.sqlite"),
      deliveryMode: "runner",
      spec: {
        name: "sym",
        argv: ["/usr/bin/node", "/opt/cli.js"],
        cwd: profileDir,
        env: { PATH: "/usr/bin", TC_HOME: dir },
        logFile,
      },
    })).toThrow(CLIError);
  });

  test("install creates unit and private log; uninstall removes unit while preserving ledger, log, and secret", () => {
    const home = makeTempDir("tc2205-life-");
    const profileDir = join(home, ".tinycloud", "profiles", "default");
    const handoffPath = join(profileDir, "feed-writer.sqlite");
    const secretFile = join(profileDir, "webhook.secret");
    const logFile = join(profileDir, "feed-watch-default-writer.log");
    mkdirSync(profileDir, { recursive: true, mode: 0o700 });
    writeFileSync(handoffPath, "sqlite-ledger", { mode: 0o600 });
    writeFileSync(secretFile, "hmac-secret\n", { mode: 0o600 });

    const commands: string[][] = [];
    const installRes = installFeedWatchService({
      platform: "linux",
      home,
      profileDir,
      handoffPath,
      deliveryMode: "webhook",
      spec: {
        name: "default-writer",
        argv: ["/usr/bin/node", "/opt/cli.js", "feed", "watch", "--webhook-secret-file", secretFile],
        cwd: profileDir,
        env: { PATH: "/usr/bin:/bin", TC_HOME: join(home, ".tinycloud") },
        logFile,
      },
      run: (argv) => {
        commands.push([...argv]);
        return { status: 0, stdout: "", stderr: "" };
      },
      checkLinger: () => false,
    });
    expect(installRes.installed).toBe(true);
    expect(installRes.lingerEnabled).toBe(false);
    expect(existsSync(installRes.file)).toBe(true);
    expect(existsSync(logFile)).toBe(true);
    if (process.platform !== "win32") {
      expect(statSync(logFile).mode & 0o777).toBe(0o600);
      chmodSync(logFile, 0o600);
    }
    expect(readFileSync(installRes.file, "utf8")).toContain("UMask=0077");

    const activeStatus = getFeedWatchServiceStatus({
      platform: "linux",
      home,
      serviceName: "default-writer",
      handoffPath,
      logFile,
      deliveryMode: "webhook",
      run: () => ({ status: 0, stdout: "ActiveState=active\nSubState=running\nMainPID=4242\n", stderr: "" }),
      checkLinger: () => true,
    });
    expect(activeStatus).toMatchObject({
      installed: true,
      running: true,
      activeState: "active",
      pid: 4242,
      lingerEnabled: true,
    });

    const uninstallRes = uninstallFeedWatchService({
      platform: "linux",
      home,
      serviceName: "default-writer",
      handoffPath,
      logFile,
      run: () => ({ status: 0, stdout: "", stderr: "" }),
    });
    expect(uninstallRes.removed).toBe(true);
    expect(existsSync(uninstallRes.file)).toBe(false);
    // Crucial: SQLite ledger, secret file, and log file stay intact on uninstall.
    expect(readFileSync(handoffPath, "utf8")).toBe("sqlite-ledger");
    expect(readFileSync(secretFile, "utf8")).toBe("hmac-secret\n");
    expect(existsSync(logFile)).toBe(true);

    const missingStatus = getFeedWatchServiceStatus({
      platform: "linux",
      home,
      serviceName: "default-writer",
      handoffPath,
      logFile,
      run: () => ({ status: 1, stdout: "", stderr: "" }),
      checkLinger: () => false,
    });
    expect(missingStatus).toMatchObject({
      installed: false,
      running: false,
      activeState: "not-installed",
      pid: null,
      lingerEnabled: false,
    });
  });

  test("checks Linux linger status cleanly and formats conditional notice", () => {
    const lingerDir = makeTempDir("tc2205-linger-");
    expect(checkLinuxLinger({ user: "alice", lingerDir, run: () => ({ status: 1, stdout: "", stderr: "" }) })).toBe(false);
    writeFileSync(join(lingerDir, "alice"), "");
    expect(checkLinuxLinger({ user: "alice", lingerDir, run: () => ({ status: 1, stdout: "", stderr: "" }) })).toBe(true);
    expect(linuxLingerNotice("alice")).toContain("sudo loginctl enable-linger alice");
  });
});
