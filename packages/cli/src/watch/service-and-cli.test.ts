import { afterEach, describe, expect, test } from "bun:test";
import { spawnSync } from "node:child_process";
import { createHmac } from "node:crypto";
import { chmodSync, existsSync, mkdirSync, mkdtempSync, readFileSync, rmSync, statSync, symlinkSync, writeFileSync } from "node:fs";
import { createServer, type IncomingHttpHeaders, type Server } from "node:http";
import { tmpdir } from "node:os";
import { join, resolve } from "node:path";
import { Command } from "commander";
import { registerWatchCommand } from "../commands/watch.js";
import {
  buildUnifiedWatchArgv,
  buildWatchServiceEnv,
  defaultWatchServiceName,
  getWatchServiceStatus,
  installWatchService,
  isWatchServiceInstalled,
  legacyFeedServiceConflictNotice,
  FEED_WATCH_SERVICE_NAMESPACE,
  renderLaunchdPlist,
  renderSystemdUnitFile,
  resolveWatchServiceAction,
  serviceLaunchdLabel,
  serviceSystemdUnit,
  uninstallWatchService,
  WATCH_SERVICE_NAMESPACE,
} from "../lib/watch-service.js";
import { CLIError } from "../output/errors.js";
import { createWatchSink, deliverWatchWebhook, printWatchEvent, runWatchRunner } from "./delivery.js";
import type { WatchEventEnvelope } from "./types.js";

const tempDirs: string[] = [];
const servers: Server[] = [];

afterEach(async () => {
  for (const server of servers.splice(0).reverse()) {
    await new Promise<void>((done) => server.close(() => done()));
  }
  for (const dir of tempDirs.splice(0)) {
    rmSync(dir, { recursive: true, force: true });
  }
});

function makeTempDir(prefix = "tc2205-watch-cli-"): string {
  const dir = mkdtempSync(join(tmpdir(), prefix));
  tempDirs.push(dir);
  return dir;
}

async function startServer(
  handler: (req: { method: string; headers: IncomingHttpHeaders; body: string }, res: import("node:http").ServerResponse) => void,
): Promise<{ url: string; server: Server }> {
  const server = createServer((req, res) => {
    const chunks: Buffer[] = [];
    req.on("data", (chunk: Buffer) => chunks.push(chunk));
    req.on("end", () => {
      handler(
        {
          method: req.method ?? "",
          headers: req.headers,
          body: Buffer.concat(chunks).toString("utf8"),
        },
        res,
      );
    });
  });
  servers.push(server);
  await new Promise<void>((done) => server.listen(0, "127.0.0.1", () => done()));
  const address = server.address();
  if (!address || typeof address === "string") throw new Error("Expected TCP address");
  return { url: `http://127.0.0.1:${address.port}/watch-hook`, server };
}

const sampleEnvelope: WatchEventEnvelope = {
  schemaVersion: 1,
  id: "auth:session:session:2026-12-02T00:00:00.000Z:expiring_soon",
  source: "auth",
  type: "auth.session_expiring",
  occurredAt: "2026-12-01T12:00:00.000Z",
  profile: "agent-a",
  data: {
    domain: "session",
    profile: "agent-a",
    expiresAt: "2026-12-02T00:00:00.000Z",
    remainingSec: 43200,
    bucket: "expiring_soon",
    reauthCommand: "tinycloud --profile agent-a auth login",
  },
};

describe("unified watch delivery sinks (stdout, runner, webhook)", () => {
  test("delivers signed v1 envelope over webhook (standard & openbot) and rejects redirects/non-2xx", async () => {
    const secret = "unified-watch-hmac-secret-12345";
    const received: { headers: IncomingHttpHeaders; body: string }[] = [];
    const { url } = await startServer((req, res) => {
      received.push({ headers: req.headers, body: req.body });
      res.writeHead(204);
      res.end();
    });

    const standardResult = await deliverWatchWebhook(
      { url, secret, format: "standard" },
      sampleEnvelope,
      { now: () => new Date(1_760_000_000_000) },
    );
    expect(standardResult).toBe("delivered");
    expect(received).toHaveLength(1);
    expect(JSON.parse(received[0]!.body)).toEqual(sampleEnvelope);
    const stdId = String(received[0]!.headers["webhook-id"]);
    const stdTs = String(received[0]!.headers["webhook-timestamp"]);
    const expectedStdSig = `v1,${createHmac("sha256", Buffer.from(secret, "utf8"))
      .update(`${stdId}.${stdTs}.${received[0]!.body}`)
      .digest("base64")}`;
    expect(received[0]!.headers["webhook-signature"]).toBe(expectedStdSig);

    const openbotResult = await deliverWatchWebhook(
      { url, secret, format: "openbot" },
      sampleEnvelope,
      { now: () => new Date(1_760_000_000_000) },
    );
    expect(openbotResult).toBe("delivered");
    expect(received).toHaveLength(2);
    const obDeliveryId = String(received[1]!.headers["x-openbot-delivery-id"]);
    expect(obDeliveryId).toStartWith("watch-");
    const obTs = String(received[1]!.headers["x-openbot-timestamp"]);
    const expectedObSig = `sha256=${createHmac("sha256", Buffer.from(secret, "utf8"))
      .update(`${obTs}.${obDeliveryId}.${received[1]!.body}`)
      .digest("hex")}`;
    expect(received[1]!.headers["x-openbot-signature"]).toBe(expectedObSig);

    // Non-2xx returns unconfirmed
    const failServer = await startServer((_req, res) => {
      res.writeHead(503);
      res.end("unavailable");
    });
    const warnings: string[] = [];
    const failed = await deliverWatchWebhook(
      { url: failServer.url, secret, format: "standard" },
      sampleEnvelope,
      { onWarning: (w) => warnings.push(w) },
    );
    expect(failed).toBe("unconfirmed");
    expect(warnings[0]).toContain("status 503");

    // Redirect returns unconfirmed (redirect: "error")
    const redirServer = await startServer((_req, res) => {
      res.writeHead(302, { Location: url });
      res.end();
    });
    const redir = await deliverWatchWebhook(
      { url: redirServer.url, secret, format: "standard" },
      sampleEnvelope,
      { onWarning: () => {} },
    );
    expect(redir).toBe("unconfirmed");
  });

  test("delivers via argv runner (exit 0 -> delivered, non-zero -> unconfirmed) and stdout sink", async () => {
    const dir = makeTempDir();
    const outFile = join(dir, "runner-out.json");
    const ok = await runWatchRunner(
      [
        process.execPath,
        "-e",
        `const fs = require('node:fs'); let d = ''; process.stdin.on('data', c => d += c); process.stdin.on('end', () => { fs.writeFileSync(${JSON.stringify(outFile)}, d); process.exit(0); });`,
      ],
      sampleEnvelope,
    );
    expect(ok).toBe("delivered");
    expect(JSON.parse(readFileSync(outFile, "utf8").trim())).toEqual(sampleEnvelope);

    const fail = await runWatchRunner([process.execPath, "-e", "process.exit(2)"], sampleEnvelope);
    expect(fail).toBe("unconfirmed");

    const lines: string[] = [];
    const sink = createWatchSink({
      writeStdout: (line, cb) => {
        lines.push(line);
        cb(null);
      },
    });
    expect(await sink(sampleEnvelope)).toBe("delivered");
    expect(JSON.parse(lines[0]!.trim())).toEqual(sampleEnvelope);
  });
});

describe("unified watch OS service supervision (tinycloud-watch-<name>)", () => {
  test("registers all watch CLI options and builds unified watch service namespace, argv, and env", () => {
    const program = new Command();
    registerWatchCommand(program);
    const watch = program.commands.find((c) => c.name() === "watch");
    const flags = watch?.options.map((o) => o.long) ?? [];
    for (const flag of [
      "--sources",
      "--agent",
      "--courier-home",
      "--recipient",
      "--handoff",
      "--runner",
      "--webhook",
      "--webhook-secret-file",
      "--webhook-format",
      "--auto-ack",
      "--once",
      "--install-service",
      "--uninstall-service",
      "--service-status",
      "--dry-run",
      "--service-name",
    ]) {
      expect(flags).toContain(flag);
    }

    expect(defaultWatchServiceName("Agent_One")).toBe("agent-one");
    expect(serviceSystemdUnit("agent-one", WATCH_SERVICE_NAMESPACE)).toBe("tinycloud-watch-agent-one.service");
    expect(serviceLaunchdLabel("agent-one", WATCH_SERVICE_NAMESPACE)).toBe("xyz.tinycloud.watch.agent-one");

    const argv = buildUnifiedWatchArgv({
      execPath: "/usr/bin/node",
      entryScript: "/opt/tinycloud/index.js",
      profile: "agent-a",
      sources: ["feed", "auth"],
      agent: "writer",
      courierHome: "/var/lib/agent/.courier",
      recipient: "r1",
      handoffPath: "/var/lib/agent/.tinycloud/profiles/agent-a/watch-r1.sqlite",
      webhookUrl: "https://hooks.example.test/watch",
      webhookSecretFile: "/etc/tinycloud/secret",
      webhookFormat: "openbot",
      autoAck: true,
    });
    expect(argv).toContain("watch");
    expect(argv).toContain("--sources");
    expect(argv).toContain("feed,auth");
    expect(argv).toContain("--courier-home");
    expect(argv).toContain("--auto-ack");

    const env = buildWatchServiceEnv(
      {
        PATH: "/usr/bin",
        COURIER_HOME: "/var/lib/agent/.courier",
        TC_HOST: "https://node.example.test",
        SECRET_KEY: "must-not-leak",
      },
      "/var/lib/agent/.tinycloud",
      { courierHome: "/var/lib/agent/.courier" },
    );
    expect(Object.keys(env).sort()).toEqual(["COURIER_HOME", "PATH", "TC_HOME", "TC_HOST"]);
    expect(env.SECRET_KEY).toBeUndefined();

    // Stdout-only and --once installs remain refused
    expect(() => resolveWatchServiceAction({ installService: true })).toThrow(CLIError);
    expect(() => resolveWatchServiceAction({ installService: true, once: true, webhook: "https://hooks.example.test/w" })).toThrow(CLIError);
  });

  test("installs, inspects, and non-destructively uninstalls a Linux systemd user service (leaving SQLite ledger untouched)", () => {
    const root = makeTempDir();
    const home = join(root, "home");
    const tcHome = join(home, ".tinycloud");
    const profileDir = join(tcHome, "profiles", "agent-a");
    const ledgerFile = join(profileDir, "watch-r1.sqlite");
    const logFile = join(profileDir, "watch-agent-a.log");
    mkdirSync(profileDir, { recursive: true, mode: 0o700 });
    writeFileSync(ledgerFile, "ledger-sentinel", { mode: 0o600 });

    const spec = {
      name: "agent-a",
      argv: ["/usr/bin/node", "/opt/cli/index.js", "--profile", "agent-a", "watch", "--webhook", "https://hooks.example.test/w", "--webhook-secret-file", "/tmp/s"],
      cwd: root,
      env: { PATH: "/usr/bin", TC_HOME: tcHome },
      logFile,
    };

    const execCalls: string[][] = [];
    const fakeRun = (argv: readonly string[]) => {
      execCalls.push([...argv]);
      return { status: 0, stdout: "ActiveState=active\nSubState=running\nMainPID=12345\n", stderr: "" };
    };

    const dry = installWatchService({
      namespace: WATCH_SERVICE_NAMESPACE,
      platform: "linux",
      spec,
      profileDir,
      handoffPath: ledgerFile,
      deliveryMode: "webhook",
      home,
      dryRun: true,
      run: fakeRun,
      checkLinger: () => true,
    });
    expect(dry.dryRun).toBe(true);
    expect(dry.unit).toBe("tinycloud-watch-agent-a.service");
    expect(dry.plan).toContain("UMask=0077");
    expect(existsSync(dry.file)).toBe(false);
    expect(execCalls).toEqual([]);

    const installed = installWatchService({
      namespace: WATCH_SERVICE_NAMESPACE,
      platform: "linux",
      spec,
      profileDir,
      handoffPath: ledgerFile,
      deliveryMode: "webhook",
      home,
      run: fakeRun,
      checkLinger: () => true,
    });
    expect(installed.installed).toBe(true);
    expect(existsSync(installed.file)).toBe(true);
    expect(existsSync(installed.logFile)).toBe(true);
    if (process.platform !== "win32") {
      expect(statSync(installed.logFile).mode & 0o777).toBe(0o600);
    }

    const status = getWatchServiceStatus({
      namespace: WATCH_SERVICE_NAMESPACE,
      platform: "linux",
      serviceName: "agent-a",
      handoffPath: ledgerFile,
      logFile,
      home,
      run: fakeRun,
      checkLinger: () => true,
    });
    expect(status.installed).toBe(true);
    expect(status.running).toBe(true);

    const removed = uninstallWatchService({
      namespace: WATCH_SERVICE_NAMESPACE,
      platform: "linux",
      serviceName: "agent-a",
      handoffPath: ledgerFile,
      logFile,
      home,
      run: fakeRun,
    });
    expect(removed.removed).toBe(true);
    expect(existsSync(installed.file)).toBe(false);
    // SQLite ledger MUST remain untouched after uninstall
    expect(readFileSync(ledgerFile, "utf8")).toBe("ledger-sentinel");

    // macOS launchd plist includes Umask 63
    const plist = renderLaunchdPlist(spec, WATCH_SERVICE_NAMESPACE);
    expect(plist).toContain("<string>xyz.tinycloud.watch.agent-a</string>");
    expect(plist).toContain("<key>Umask</key>");
    expect(plist).toContain("<integer>63</integer>");

    const unit = renderSystemdUnitFile(spec, WATCH_SERVICE_NAMESPACE);
    expect(unit).toContain("Description=TinyCloud watcher");
  });
});

describe("unified service cutover from legacy feed watch services", () => {
  test("detects an installed legacy feed watch unit/plist read-only and prints a safe uninstall command", () => {
    const home = makeTempDir();
    expect(legacyFeedServiceConflictNotice({ cliName: "tinycloud", profile: "default", agent: "writer", platform: "linux", home })).toBeNull();

    const systemdDir = join(home, ".config", "systemd", "user");
    mkdirSync(systemdDir, { recursive: true, mode: 0o700 });
    writeFileSync(join(systemdDir, "tinycloud-feed-watch-default-writer.service"), "[Unit]\n", { mode: 0o600 });
    expect(isWatchServiceInstalled({ serviceName: "default-writer", namespace: FEED_WATCH_SERVICE_NAMESPACE, platform: "linux", home })).toBe(true);
    // The unified namespace is distinct: the legacy unit is not the unified service.
    expect(isWatchServiceInstalled({ serviceName: "default-writer", namespace: WATCH_SERVICE_NAMESPACE, platform: "linux", home })).toBe(false);

    const notice = legacyFeedServiceConflictNotice({ cliName: "tinycloud", profile: "default", agent: "writer", platform: "linux", home });
    expect(notice).toContain("legacy feed watch service (default-writer)");
    expect(notice).toContain("tinycloud --profile 'default' feed watch --agent 'writer' --uninstall-service");

    // Other agents and platforms are independent.
    expect(legacyFeedServiceConflictNotice({ cliName: "tinycloud", profile: "default", agent: "reader", platform: "linux", home })).toBeNull();
    expect(legacyFeedServiceConflictNotice({ cliName: "tinycloud", profile: "default", agent: "writer", platform: "darwin", home })).toBeNull();
    const agentsDir = join(home, "Library", "LaunchAgents");
    mkdirSync(agentsDir, { recursive: true, mode: 0o700 });
    writeFileSync(join(agentsDir, "xyz.tinycloud.feed.watch.default-writer.plist"), "<plist/>", { mode: 0o600 });
    expect(legacyFeedServiceConflictNotice({ cliName: "tinycloud", profile: "default", agent: "writer", platform: "darwin", home })).not.toBeNull();
  });

  test("ignores symlinked legacy units and invalid names", () => {
    const home = makeTempDir();
    const systemdDir = join(home, ".config", "systemd", "user");
    mkdirSync(systemdDir, { recursive: true, mode: 0o700 });
    const real = join(home, "elsewhere.service");
    writeFileSync(real, "[Unit]\n", { mode: 0o600 });
    symlinkSync(real, join(systemdDir, "tinycloud-feed-watch-default-writer.service"));
    expect(isWatchServiceInstalled({ serviceName: "default-writer", namespace: FEED_WATCH_SERVICE_NAMESPACE, platform: "linux", home })).toBe(false);
    expect(isWatchServiceInstalled({ serviceName: "../escape", namespace: FEED_WATCH_SERVICE_NAMESPACE, platform: "linux", home })).toBe(false);
  });
});

describe("tinycloud watch CLI subprocess integration", () => {
  const cliEntry = resolve(import.meta.dir, "../index.ts");

  test("exposes watch help, fails fast on explicit unconfigured feed source, emits v1 auth JSONL, and supports --install-service --dry-run", () => {
    const root = makeTempDir();
    const home = join(root, "home");
    const tcHome = join(home, ".tinycloud");
    const profileDir = join(tcHome, "profiles", "test-agent");
    mkdirSync(profileDir, { recursive: true, mode: 0o700 });
    writeFileSync(
      join(tcHome, "config.json"),
      JSON.stringify({ defaultProfile: "test-agent", autoUpdate: false }),
      { mode: 0o600 },
    );
    writeFileSync(
      join(profileDir, "profile.json"),
      JSON.stringify({
        name: "test-agent",
        host: "https://node.example.test",
        posture: "delegate-session",
        operator: "agent",
      }),
      { mode: 0o600 },
    );
    // Session with a renewable lease expiring in 12 hours (7-day initial lifetime)
    const nowMs = Date.now();
    const leaseIssuedAt = new Date(nowMs - 6 * 24 * 3600_000).toISOString();
    const leaseExpiresAt = new Date(nowMs + 12 * 3600_000).toISOString();
    writeFileSync(
      join(profileDir, "session.json"),
      JSON.stringify({
        did: "did:key:zTestAgent",
        expiresAt: new Date(nowMs + 30 * 60_000).toISOString(),
        renewal: {
          receipt: {
            leaseAuthorization: "eyJhbGciOiJFZERTQSJ9.stub.sig",
            leaseExpiresAt,
            issuedAt: leaseIssuedAt,
          },
        },
      }),
      { mode: 0o600 },
    );
    const secretFile = join(root, "webhook-secret.txt");
    writeFileSync(secretFile, "super-secret-for-dry-run-only", { mode: 0o600 });
    chmodSync(secretFile, 0o600);

    const env = {
      ...process.env,
      HOME: home,
      TC_HOME: home,
      TC_NO_AUTO_UPDATE: "1",
      CI: "1",
    };

    // 1. --help
    const help = spawnSync("bun", [cliEntry, "watch", "--help"], { env, encoding: "utf8" });
    expect(help.status).toBe(0);
    expect(help.stdout).toContain("--sources");
    expect(help.stdout).toContain("--install-service");
    expect(help.stdout).toContain("never publishes Feed cards");
    expect(help.stdout).not.toContain("warning card");

    // 2. Explicit --sources feed without --agent fails fast with exit 2
    const badFeed = spawnSync("bun", [cliEntry, "--profile", "test-agent", "watch", "--sources", "feed", "--once"], {
      env,
      encoding: "utf8",
    });
    expect(badFeed.status).toBe(2);
    expect(badFeed.stderr).toContain("--agent");

    // 3. --sources auth --once emits v1 auth.session_expiring JSONL envelope on stdout & logs Watching sources on stderr
    const authOnce = spawnSync("bun", [cliEntry, "--profile", "test-agent", "watch", "--sources", "auth", "--once"], {
      env,
      encoding: "utf8",
    });
    expect(authOnce.status).toBe(0);
    expect(authOnce.stderr).toContain("Watching sources: auth");
    const lines = authOnce.stdout.trim().split("\n").filter(Boolean);
    expect(lines).toHaveLength(1);
    const event = JSON.parse(lines[0]!) as WatchEventEnvelope;
    expect(event.schemaVersion).toBe(1);
    expect(event.source).toBe("auth");
    expect(event.type).toBe("auth.session_expiring");
    expect(event.profile).toBe("test-agent");
    expect(event.data.bucket).toBe("expiring_soon");
    expect(event.data.expiresAt).toBe(leaseExpiresAt);

    // 4. Re-running --sources auth --once deduplicates via durable 0600 watch-default.sqlite ledger
    const authSecond = spawnSync("bun", [cliEntry, "--profile", "test-agent", "watch", "--sources", "auth", "--once"], {
      env,
      encoding: "utf8",
    });
    expect(authSecond.status).toBe(0);
    expect(authSecond.stdout.trim()).toBe("");

    // 5. --install-service --dry-run prints unit/plist without touching system files
    const dryInstall = spawnSync(
      "bun",
      [
        cliEntry,
        "--profile",
        "test-agent",
        "--json",
        "watch",
        "--webhook",
        "https://hooks.example.test/watch",
        "--webhook-secret-file",
        secretFile,
        "--install-service",
        "--dry-run",
      ],
      { env, encoding: "utf8" },
    );
    expect(dryInstall.status).toBe(0);
    const parsedDry = JSON.parse(dryInstall.stdout) as { dryRun: boolean; unit: string; plan: string };
    expect(parsedDry.dryRun).toBe(true);
    expect(parsedDry.unit).toContain("watch");
    expect(parsedDry.plan).toContain(`TC_HOME=${home}`);
    expect(parsedDry.plan).not.toContain(`TC_HOME=${tcHome}`);
    expect(parsedDry.plan).not.toContain("super-secret-for-dry-run-only");

    // 6. Cutover: with a legacy feed watch unit installed for the same profile/agent, the unified
    //    install (dry-run here) prints the uninstall command for the legacy service on stderr.
    if (process.platform === "linux") {
      const systemdDir = join(home, ".config", "systemd", "user");
      mkdirSync(systemdDir, { recursive: true, mode: 0o700 });
      writeFileSync(join(systemdDir, "tinycloud-feed-watch-test-agent-writer.service"), "[Unit]\n", { mode: 0o600 });
      const cutover = spawnSync(
        "bun",
        [
          cliEntry,
          "--profile",
          "test-agent",
          "--json",
          "watch",
          "--agent",
          "writer",
          "--runner",
          '["true"]',
          "--install-service",
          "--dry-run",
        ],
        { env, encoding: "utf8" },
      );
      expect(cutover.status).toBe(0);
      expect(JSON.parse(cutover.stdout).dryRun).toBe(true);
      expect(cutover.stderr).toContain("legacy feed watch service (test-agent-writer)");
      expect(cutover.stderr).toContain("feed watch --agent 'writer' --uninstall-service");
    }
  }, 30_000);

  test("rendered TC_HOME from watch and feed watch --install-service --dry-run resolves profiles with HOME unset", () => {
    const root = makeTempDir();
    const home = join(root, "home");
    const tcHome = join(home, ".tinycloud");
    const profileDir = join(tcHome, "profiles", "test-agent");
    mkdirSync(profileDir, { recursive: true, mode: 0o700 });
    writeFileSync(
      join(tcHome, "config.json"),
      JSON.stringify({ defaultProfile: "test-agent", autoUpdate: false }),
      { mode: 0o600 },
    );
    writeFileSync(
      join(profileDir, "profile.json"),
      JSON.stringify({
        name: "test-agent",
        host: "https://node.example.test",
        posture: "delegate-session",
        operator: "agent",
      }),
      { mode: 0o600 },
    );
    const secretFile = join(root, "webhook-secret.txt");
    writeFileSync(secretFile, "super-secret-for-dry-run-only", { mode: 0o600 });
    chmodSync(secretFile, 0o600);

    const env = {
      ...process.env,
      HOME: home,
      TC_HOME: home,
      TC_NO_AUTO_UPDATE: "1",
      CI: "1",
    };

    const dryInstall = spawnSync(
      "bun",
      [
        cliEntry,
        "--profile",
        "test-agent",
        "--json",
        "watch",
        "--webhook",
        "https://hooks.example.test/watch",
        "--webhook-secret-file",
        secretFile,
        "--install-service",
        "--dry-run",
      ],
      { env, encoding: "utf8" },
    );
    expect(dryInstall.status).toBe(0);
    const parsedDry = JSON.parse(dryInstall.stdout) as { dryRun: boolean; plan: string };
    const renderedTcHome = parsedDry.plan.match(/TC_HOME=([^\n"<]+)/)?.[1];
    expect(renderedTcHome).toBe(home);

    // Round-trip proof: running the CLI with HOME=/nonexistent and ONLY the rendered TC_HOME resolves the profile
    const daemonProbe = spawnSync(
      "bun",
      [cliEntry, "--profile", "test-agent", "watch", "--sources", "auth", "--once"],
      {
        env: {
          PATH: process.env.PATH,
          HOME: join(root, "nonexistent-home"),
          TC_HOME: renderedTcHome,
          TC_NO_AUTO_UPDATE: "1",
          CI: "1",
        },
        encoding: "utf8",
      },
    );
    expect(daemonProbe.status).toBe(0);
    expect(daemonProbe.stderr).toContain("Watching sources: auth");

    // feed watch --install-service --dry-run also renders TC_HOME=<parent> (not <parent>/.tinycloud)
    const feedDryInstall = spawnSync(
      "bun",
      [
        cliEntry,
        "--profile",
        "test-agent",
        "--json",
        "feed",
        "watch",
        "--agent",
        "writer",
        "--recipient",
        "r1",
        "--webhook",
        "https://hooks.example.test/feed",
        "--webhook-secret-file",
        secretFile,
        "--install-service",
        "--dry-run",
      ],
      { env, encoding: "utf8" },
    );
    expect(feedDryInstall.status).toBe(0);
    const parsedFeedDry = JSON.parse(feedDryInstall.stdout) as { dryRun: boolean; plan: string };
    expect(parsedFeedDry.plan).toContain(`TC_HOME=${home}`);
    expect(parsedFeedDry.plan).not.toContain(`TC_HOME=${tcHome}`);
  }, 15_000);

  test("ignores renewal.receipt.leaseExpiresAt when leaseAuthorization is missing", () => {
    const root = makeTempDir();
    const home = join(root, "home");
    const tcHome = join(home, ".tinycloud");
    const profileDir = join(tcHome, "profiles", "no-lease-auth");
    mkdirSync(profileDir, { recursive: true, mode: 0o700 });
    writeFileSync(
      join(tcHome, "config.json"),
      JSON.stringify({ defaultProfile: "no-lease-auth", autoUpdate: false }),
      { mode: 0o600 },
    );
    writeFileSync(
      join(profileDir, "profile.json"),
      JSON.stringify({
        name: "no-lease-auth",
        host: "https://node.example.test",
        posture: "delegate-session",
        operator: "agent",
      }),
      { mode: 0o600 },
    );
    const nowMs = Date.now();
    const signedExpiresAt = new Date(nowMs + 60 * 60_000).toISOString(); // 1h -> expiring_urgent
    const unauthLeaseExpiresAt = new Date(nowMs + 20 * 24 * 3600_000).toISOString(); // 20d -> would suppress if trusted
    writeFileSync(
      join(profileDir, "session.json"),
      JSON.stringify({
        did: "did:key:zNoLeaseAuth",
        expiresAt: signedExpiresAt,
        renewal: {
          receipt: {
            leaseExpiresAt: unauthLeaseExpiresAt,
          },
        },
      }),
      { mode: 0o600 },
    );
    const res = spawnSync(
      "bun",
      [cliEntry, "--profile", "no-lease-auth", "watch", "--sources", "auth", "--once"],
      {
        env: {
          ...process.env,
          HOME: home,
          TC_HOME: home,
          TC_NO_AUTO_UPDATE: "1",
          CI: "1",
        },
        encoding: "utf8",
      },
    );
    expect(res.status).toBe(0);
    const event = JSON.parse(res.stdout.trim()) as WatchEventEnvelope;
    expect(event.type).toBe("auth.session_expiring");
    expect(event.data.bucket).toBe("expiring_urgent");
    expect(event.data.expiresAt).toBe(signedExpiresAt);
    expect(event.data.reauthCommand).toContain("--profile 'no-lease-auth' auth login");
  }, 15_000);
});
