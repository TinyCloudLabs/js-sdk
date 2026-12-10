import { resolve as resolvePath } from "node:path";
import { Command } from "commander";
import { ExitCode } from "../config/constants.js";
import { ProfileManager } from "../config/profiles.js";
import {
  ensureLocalNodeDirs,
  measureNodeStorage,
  resolveLocalNodePaths,
  validateLocalPort,
  waitForNodeReady,
} from "../lib/local-node.js";
import {
  backupNodeKey,
  exportNodeKey,
  getNodeLogs,
  getServiceStatus,
  installService,
  nodeLocalUrl,
  restartService,
  runNodeDoctor,
  startService,
  stopService,
  uninstallService,
  type NodeControlOptions,
  type NodeServiceStatus,
} from "../lib/node-control.js";
import { ensureNodeBinary, updateNodeBinary } from "../lib/node-install.js";
import { NODE_SERVICE_DEFAULT_PORT } from "../lib/node-release.js";
import {
  disableLinkLanHttps,
  disableRemoteAccess,
  enableLinkLanHttps,
  enableRemoteAccess,
  getLinkLanStatus,
  getRemoteAccessStatus,
  normalizeRemoteProvider,
  renewLinkLanCert,
  resolveNodeControl,
} from "../lib/node-remote.js";
import {
  collectTraySnapshot,
  installTrayAutostart,
  launchTrayApp,
  resolveCliBinaryPath,
  uninstallTrayAutostart,
} from "../lib/node-tray.js";
import { CLIError, handleError } from "../output/errors.js";
import { formatField, outputJson, shouldOutputJson } from "../output/formatter.js";
import { theme } from "../output/theme.js";

function parsePositiveInt(raw: string, label: string): number {
  const n = Number.parseInt(raw, 10);
  if (!Number.isInteger(n) || n <= 0) {
    throw new CLIError("INVALID_INPUT", `${label} must be a positive integer (got ${raw})`, ExitCode.USAGE_ERROR);
  }
  return n;
}

function parsePort(raw: string | undefined): number | undefined {
  return raw === undefined ? undefined : validateLocalPort(Number.parseInt(raw, 10));
}

function control(nodeBin?: string): NodeControlOptions {
  return resolveNodeControl(resolveLocalNodePaths(), {}, nodeBin);
}

function serviceSummary(status: NodeServiceStatus): Record<string, unknown> {
  return {
    state: status.state,
    url: nodeLocalUrl(status),
    manager: status.manager,
    pid: status.pid,
    enabledAtLogin: status.enabledAtLogin,
    version: status.version,
    nodeDid: status.nodeDid,
    keyBackend: status.keyBackend,
    configPath: status.configPath,
    dataPath: status.dataPath,
  };
}

function printStatusLines(title: string, status: NodeServiceStatus, nodeDid?: string | null): void {
  process.stdout.write(theme.success(`✓ ${title}`) + "\n");
  process.stdout.write(formatField("URL", nodeLocalUrl(status)) + "\n");
  process.stdout.write(formatField("State", status.state) + "\n");
  const did = nodeDid ?? status.nodeDid;
  if (did) process.stdout.write(formatField("Node DID", did) + "\n");
  process.stdout.write(formatField("Data", status.dataPath) + "\n");
}

async function waitReady(status: NodeServiceStatus, timeoutRaw: string | undefined): Promise<{ nodeId: string; version?: string }> {
  return waitForNodeReady(nodeLocalUrl(status), { timeoutMs: parsePositiveInt(timeoutRaw ?? "30000", "--timeout") });
}

export function registerNodeCommand(program: Command): void {
  const node = program.command("node").description("Local node lifecycle, health, remote access, and system tray");

  node
    .command("health")
    .description("Check node health")
    .action(async (_options, cmd) => {
      try {
        const globalOpts = cmd.optsWithGlobals();
        const ctx = await ProfileManager.resolveContext(globalOpts, { storedSession: "unused" });

        const start = Date.now();
        const response = await fetch(`${ctx.host}/healthz`);
        const latencyMs = Date.now() - start;

        outputJson({
          healthy: response.ok,
          host: ctx.host,
          latencyMs,
        });
      } catch (error) {
        if (error instanceof TypeError && (error as Error).message.includes("fetch")) {
          outputJson({
            healthy: false,
            host: (await ProfileManager.resolveContext(cmd.optsWithGlobals(), { storedSession: "unused" })).host,
            error: "Connection refused",
          });
        } else {
          return handleError(error);
        }
      }
    });

  node
    .command("version")
    .description("Get node version")
    .action(async (_options, cmd) => {
      try {
        const globalOpts = cmd.optsWithGlobals();
        const ctx = await ProfileManager.resolveContext(globalOpts, { storedSession: "unused" });

        const response = await fetch(`${ctx.host}/info`);
        if (!response.ok) {
          throw new CLIError("NODE_ERROR", `Node returned ${response.status}`, ExitCode.NODE_ERROR);
        }

        const data = (await response.json()) as Record<string, unknown>;
        outputJson({ ...data, host: ctx.host });
      } catch (error) {
        return handleError(error);
      }
    });


  node
    .command("status")
    .description("Combined health, version, and local node service status")
    .action(async (_options, cmd) => {
      try {
        const globalOpts = cmd.optsWithGlobals();
        const ctx = await ProfileManager.resolveContext(globalOpts, { storedSession: "unused" });

        const start = Date.now();
        const [healthRes, versionRes] = await Promise.allSettled([
          fetch(`${ctx.host}/healthz`),
          fetch(`${ctx.host}/info`),
        ]);

        const latencyMs = Date.now() - start;
        const healthy = healthRes.status === "fulfilled" && healthRes.value.ok;

        let versionData: Record<string, unknown> = {};
        if (versionRes.status === "fulfilled" && versionRes.value.ok) {
          versionData = (await versionRes.value.json()) as Record<string, unknown>;
        }

        let localNode: Record<string, unknown> | undefined;
        try {
          const status = getServiceStatus(control());
          if (status.state !== "not-installed") {
            localNode = {
              ...serviceSummary(status),
              storage: measureNodeStorage(status.dataPath),
              link: {
                enabled: Boolean(status.linkName),
                linkName: status.linkName ?? null,
                localUrl: status.localUrl ?? null,
                certNotAfter: status.certNotAfter ?? null,
                linkListener: status.linkListener ?? "disabled",
              },
              remote: await getRemoteAccessStatus(),
            };
          }
        } catch (error) {
          if (!(error instanceof CLIError && error.code === "NODE_BINARY_NOT_FOUND")) throw error;
        }

        outputJson({
          healthy,
          host: ctx.host,
          latencyMs,
          ...versionData,
          ...(localNode ? { localNode } : {}),
        });
      } catch (error) {
        return handleError(error);
      }
    });

  node
    .command("install")
    .description("Locate or download tinycloud-node and install it as an OS service (then run `tinycloud node start`)")
    .option("--node-bin <path>", "Path to tinycloud-node binary")
    .option("--port <port>", `Loopback port (default: ${NODE_SERVICE_DEFAULT_PORT})`)
    .option("--download", "Download the pinned tinycloud-node release when none is installed (refreshes a previous download)")
    .action(async (options: { nodeBin?: string; port?: string; download?: boolean }) => {
      try {
        const port = parsePort(options.port);
        const paths = resolveLocalNodePaths();
        ensureLocalNodeDirs(paths);
        const binary = await ensureNodeBinary({ paths, nodeBin: options.nodeBin, download: options.download });
        const status = installService({ binary: binary.path, port });
        const payload = { installed: true, binaryPath: binary.path, binarySource: binary.source, ...serviceSummary(status) };
        if (shouldOutputJson()) {
          outputJson(payload);
          return;
        }
        printStatusLines("TinyCloud node service installed", status);
        process.stdout.write(`\n${theme.muted("Start it with: tinycloud node start")}\n`);
      } catch (error) {
        return handleError(error);
      }
    });

  node
    .command("update")
    .description("Update the CLI-installed tinycloud-node to the pinned release and restart it")
    .option("--timeout <ms>", "Readiness timeout after restart in milliseconds", "30000")
    .action(async (options: { timeout?: string }) => {
      try {
        const paths = resolveLocalNodePaths();
        ensureLocalNodeDirs(paths);
        const result = await updateNodeBinary({ paths });
        let restarted = false;
        if (result.updated) {
          const ctl: NodeControlOptions = { binary: result.path };
          const before = getServiceStatus(ctl);
          if (before.state === "running" || before.state === "starting") {
            await waitReady(restartService(ctl), options.timeout);
            restarted = true;
          }
        }
        const payload = {
          updated: result.updated,
          binaryPath: result.path,
          previousVersion: result.previousVersion,
          version: result.version,
          restarted,
        };
        if (shouldOutputJson()) {
          outputJson(payload);
          return;
        }
        process.stdout.write(
          result.updated
            ? theme.success(`✓ tinycloud-node updated to ${result.version}`) + "\n"
            : theme.muted(`tinycloud-node ${result.version ?? ""} is the pinned release.`) + "\n",
        );
      } catch (error) {
        return handleError(error);
      }
    });

  node
    .command("start")
    .description("Start the local TinyCloud node service")
    .option("--node-bin <path>", "Path to tinycloud-node binary")
    .option("--timeout <ms>", "Startup readiness timeout in milliseconds", "30000")
    .action(async (options: { nodeBin?: string; timeout?: string }) => {
      try {
        const ctl = control(options.nodeBin);
        const started = startService(ctl);
        const ready = await waitReady(started, options.timeout);
        const payload = { started: true, ...serviceSummary(getServiceStatus(ctl)), nodeDid: ready.nodeId, nodeVersion: ready.version ?? null };
        if (shouldOutputJson()) {
          outputJson(payload);
          return;
        }
        printStatusLines("Local TinyCloud node started", started, ready.nodeId);
      } catch (error) {
        return handleError(error);
      }
    });

  node
    .command("stop")
    .description("Stop the local TinyCloud node service")
    .option("--node-bin <path>", "Path to tinycloud-node binary")
    .action(async (options: { nodeBin?: string }) => {
      try {
        const status = stopService(control(options.nodeBin));
        const payload = { stopped: status.state !== "running", ...serviceSummary(status) };
        if (shouldOutputJson()) {
          outputJson(payload);
          return;
        }
        process.stdout.write(theme.success("✓ Local TinyCloud node stopped") + "\n");
      } catch (error) {
        return handleError(error);
      }
    });

  node
    .command("restart")
    .description("Restart the local TinyCloud node service")
    .option("--node-bin <path>", "Path to tinycloud-node binary")
    .option("--timeout <ms>", "Startup readiness timeout in milliseconds", "30000")
    .action(async (options: { nodeBin?: string; timeout?: string }) => {
      try {
        const ctl = control(options.nodeBin);
        const restarted = restartService(ctl);
        const ready = await waitReady(restarted, options.timeout);
        const payload = { restarted: true, ...serviceSummary(getServiceStatus(ctl)), nodeDid: ready.nodeId, nodeVersion: ready.version ?? null };
        if (shouldOutputJson()) {
          outputJson(payload);
          return;
        }
        printStatusLines("Local TinyCloud node restarted", restarted, ready.nodeId);
      } catch (error) {
        return handleError(error);
      }
    });

  node
    .command("logs")
    .description("Show recent local TinyCloud node logs")
    .option("-n, --lines <n>", "Number of trailing log lines to show (1-2000)", "50")
    .option("--node-bin <path>", "Path to tinycloud-node binary")
    .action(async (options: { lines?: string; nodeBin?: string }) => {
      try {
        const lines = parsePositiveInt(options.lines ?? "50", "--lines");
        const tail = getNodeLogs({ ...control(options.nodeBin), lines });
        if (shouldOutputJson()) {
          outputJson(tail);
          return;
        }
        if (tail.entries.length === 0) {
          process.stdout.write(theme.muted("No local node log lines yet.") + "\n");
          return;
        }
        for (const entry of tail.entries) {
          const ts = typeof entry.timestamp === "string" ? entry.timestamp : "";
          const level = typeof entry.level === "string" ? entry.level : typeof entry.stream === "string" ? entry.stream : "";
          const message = typeof entry.message === "string" ? entry.message : JSON.stringify(entry);
          process.stdout.write(`${[ts, level, message].filter(Boolean).join(" ")}\n`);
        }
      } catch (error) {
        return handleError(error);
      }
    });

  node
    .command("doctor")
    .description("Diagnose the local TinyCloud node service, control API, identity, and config")
    .option("--node-bin <path>", "Path to tinycloud-node binary")
    .action(async (options: { nodeBin?: string }) => {
      try {
        const report = runNodeDoctor(control(options.nodeBin));
        if (shouldOutputJson()) {
          outputJson(report);
        } else {
          for (const check of report.checks) {
            const mark = check.status === "pass" ? theme.success("✓") : check.status === "warn" ? theme.warn("!") : theme.error("✗");
            process.stdout.write(`${mark} ${check.name}\n`);
          }
          for (const warning of report.warnings) process.stdout.write(theme.warn(`! ${warning}`) + "\n");
        }
        if (!report.ok) process.exitCode = ExitCode.NODE_ERROR;
      } catch (error) {
        return handleError(error);
      }
    });

  const key = node.command("key").description("Back up or export the local node identity key");

  key
    .command("backup")
    .description("Write a passphrase-sealed backup of the node identity key (prompts for the passphrase unless --passphrase-file is given)")
    .option("--output <path>", "Where to write the sealed backup bundle")
    .option("--passphrase-file <path>", "Read the backup passphrase from this file")
    .option("--node-bin <path>", "Path to tinycloud-node binary")
    .action(async (options: { output?: string; passphraseFile?: string; nodeBin?: string }) => {
      try {
        const result = backupNodeKey({
          ...control(options.nodeBin),
          output: options.output !== undefined ? resolvePath(options.output) : undefined,
          passphraseFile: options.passphraseFile !== undefined ? resolvePath(options.passphraseFile) : undefined,
        });
        if (shouldOutputJson()) {
          outputJson(result);
          return;
        }
        process.stdout.write(theme.success("✓ Node key backed up") + "\n");
        process.stdout.write(formatField("Backup", result.backupPath) + "\n");
        process.stdout.write(formatField("Node DID", result.nodeDid) + "\n");
        process.stdout.write(`\n${theme.muted("Keep this file and its passphrase somewhere safe and separate; the node key cannot be recovered without them.")}\n`);
      } catch (error) {
        return handleError(error);
      }
    });

  key
    .command("export")
    .description("Show the node's public identity (DID and public key)")
    .option("--node-bin <path>", "Path to tinycloud-node binary")
    .action(async (options: { nodeBin?: string }) => {
      try {
        outputJson(exportNodeKey(control(options.nodeBin)));
      } catch (error) {
        return handleError(error);
      }
    });

  const service = node.command("service").description("Manage the OS background service for the local TinyCloud node");

  service
    .command("install")
    .description("Install the local node OS service (owned by tinycloud-node)")
    .option("--node-bin <path>", "Path to tinycloud-node binary")
    .option("--port <port>", `Loopback port (default: ${NODE_SERVICE_DEFAULT_PORT})`)
    .action(async (options: { nodeBin?: string; port?: string }) => {
      try {
        outputJson(installService({ ...control(options.nodeBin), port: parsePort(options.port) }));
      } catch (error) {
        return handleError(error);
      }
    });

  for (const [name, description, run] of [
    ["uninstall", "Stop and remove the local node OS service definition", uninstallService],
    ["start", "Start the installed local node service", startService],
    ["stop", "Stop the installed local node service", stopService],
    ["restart", "Restart the installed local node service", restartService],
    ["status", "Show the local node service status (tinycloud-node ServiceStatus)", getServiceStatus],
  ] as const) {
    service
      .command(name)
      .description(description)
      .option("--node-bin <path>", "Path to tinycloud-node binary")
      .action(async (options: { nodeBin?: string }) => {
        try {
          outputJson(run(control(options.nodeBin)));
        } catch (error) {
          return handleError(error);
        }
      });
  }

  const remote = node
    .command("remote")
    .alias("expose")
    .description("Manage optional private remote reachability (Tailscale Serve, Cloudflare Tunnel, or tinycloud.link) while keeping the node on 127.0.0.1");

  remote
    .command("enable <provider>")
    .description("Expose the local loopback node remotely over Tailscale Serve, Cloudflare Tunnel, or tinycloud.link")
    .option("--tunnel-name <name>", "Named Cloudflare tunnel name (with cloudflare provider)")
    .option("--hostname <host>", "Hostname mapped inside a named Cloudflare tunnel")
    .option("--link-name <name>", "Custom label under tinycloud.link (defaults to generated tc-<12 base32> label)")
    .option("--link-service-url <url>", "Override tinycloud.link control service URL (default: https://api.tinycloud.link)")
    .option("--link-bind <addr>", "LAN TLS listener bind address for tinycloud-link (default: 0.0.0.0:8443)")
    .option("--node-bin <path>", "Path to tinycloud-node binary")
    .action(async (provider: string, options: {
      tunnelName?: string;
      hostname?: string;
      linkName?: string;
      linkServiceUrl?: string;
      linkBind?: string;
      nodeBin?: string;
    }) => {
      try {
        const result = await enableRemoteAccess({
          provider: normalizeRemoteProvider(provider),
          tunnelName: options.tunnelName,
          hostname: options.hostname,
          linkName: options.linkName,
          serviceUrl: options.linkServiceUrl,
          bind: options.linkBind,
          nodeBin: options.nodeBin,
        });
        outputJson(result);
      } catch (error) {
        return handleError(error);
      }
    });

  remote
    .command("disable")
    .description("Disable remote reachability for the local node")
    .option("--node-bin <path>", "Path to tinycloud-node binary")
    .action(async (options: { nodeBin?: string }) => {
      try {
        outputJson(await disableRemoteAccess({ nodeBin: options.nodeBin }));
      } catch (error) {
        return handleError(error);
      }
    });

  remote
    .command("status")
    .description("Check current private remote reachability status")
    .option("--node-bin <path>", "Path to tinycloud-node binary")
    .action(async (options: { nodeBin?: string }) => {
      try {
        outputJson(await getRemoteAccessStatus({ nodeBin: options.nodeBin }));
      } catch (error) {
        return handleError(error);
      }
    });

  const link = node
    .command("link")
    .description("Manage LAN HTTPS (*.local.tinycloud.link) certificates and listener for the local node");

  link
    .command("enable [name]")
    .description("Claim a *.local.tinycloud.link name (auto-generated when omitted) and provision a real TLS cert")
    .option("--service-url <url>", "Override tinycloud.link service URL (default: https://api.tinycloud.link)")
    .option("--bind <addr>", "LAN TLS listener bind address (default: 0.0.0.0:8443)")
    .option("--node-bin <path>", "Path to tinycloud-node binary")
    .option("--no-restart", "Do not restart a running local node after enabling link")
    .action(async (name: string | undefined, options: {
      serviceUrl?: string;
      bind?: string;
      nodeBin?: string;
      restart?: boolean;
    }) => {
      try {
        outputJson(await enableLinkLanHttps({
          name,
          serviceUrl: options.serviceUrl,
          bind: options.bind,
          nodeBin: options.nodeBin,
          restart: options.restart,
        }));
      } catch (error) {
        return handleError(error);
      }
    });

  link
    .command("disable")
    .description("Delete the *.local.tinycloud.link claim and remove local link TLS state")
    .option("--node-bin <path>", "Path to tinycloud-node binary")
    .option("--no-restart", "Do not restart a running local node after disabling link")
    .action(async (options: { nodeBin?: string; restart?: boolean }) => {
      try {
        outputJson(await disableLinkLanHttps({ nodeBin: options.nodeBin, restart: options.restart }));
      } catch (error) {
        return handleError(error);
      }
    });

  link
    .command("status")
    .description("Show current *.local.tinycloud.link LAN HTTPS status")
    .option("--node-bin <path>", "Path to tinycloud-node binary")
    .action(async (options: { nodeBin?: string }) => {
      try {
        outputJson(await getLinkLanStatus({ nodeBin: options.nodeBin }));
      } catch (error) {
        return handleError(error);
      }
    });

  link
    .command("renew")
    .description("Renew the *.local.tinycloud.link certificate and update LAN IPs")
    .option("--node-bin <path>", "Path to tinycloud-node binary")
    .option("--no-restart", "Do not restart a running local node after renewing the cert")
    .action(async (options: { nodeBin?: string; restart?: boolean }) => {
      try {
        outputJson(await renewLinkLanCert({ nodeBin: options.nodeBin, restart: options.restart }));
      } catch (error) {
        return handleError(error);
      }
    });

  node
    .command("tray")
    .description("Launch or inspect the lightweight local TinyCloud Node system tray / menu bar status")
    .option("--once", "Emit a single status snapshot and exit (no GUI window)")
    .option("--watch", "Continuously emit periodic status updates in the terminal")
    .option("--interval <ms>", "Polling interval in milliseconds for --watch (default: 15000)")
    .option("--install-autostart", "Install login autostart entry for the tray/menu-bar app")
    .option("--uninstall-autostart", "Remove login autostart entry for the tray/menu-bar app")
    .action(async (options: {
      once?: boolean;
      watch?: boolean;
      interval?: string;
      installAutostart?: boolean;
      uninstallAutostart?: boolean;
    }) => {
      try {
        const paths = resolveLocalNodePaths();
        const modes = [options.once, options.watch, options.installAutostart, options.uninstallAutostart].filter(Boolean).length;
        if (modes > 1) {
          throw new CLIError(
            "INVALID_INPUT",
            "Choose only one of --once, --watch, --install-autostart, or --uninstall-autostart.",
            ExitCode.USAGE_ERROR,
          );
        }
        if (options.interval !== undefined && !options.watch) {
          throw new CLIError("INVALID_INPUT", "--interval applies only to --watch.", ExitCode.USAGE_ERROR);
        }
        if (options.installAutostart) {
          const cliBin = resolveCliBinaryPath({ argv1: process.argv[1] });
          outputJson(installTrayAutostart({ cliBin, paths }));
          return;
        }
        if (options.uninstallAutostart) {
          outputJson(uninstallTrayAutostart({ paths }));
          return;
        }
        if (options.once) {
          const snapshot = await collectTraySnapshot({ paths });
          if (shouldOutputJson()) {
            outputJson(snapshot);
          } else {
            process.stdout.write(`State: ${snapshot.state} (${snapshot.url})\n`);
            if (snapshot.error) process.stdout.write(`Error: ${snapshot.error}\n`);
            if (snapshot.dataDir) process.stdout.write(`Data: ${snapshot.dataDir}\n`);
            if (snapshot.keyBackend) process.stdout.write(`Key Storage: ${snapshot.keyBackend}\n`);
            process.stdout.write(`Storage Used: ${snapshot.storage.formatted}\n`);
            process.stdout.write(`Connected: ${snapshot.connected.spacesCount} space(s), ${snapshot.connected.activeDelegatesCount} delegate(s), ${snapshot.connected.localProfiles.length} local profile(s)\n`);
            if (snapshot.link.localUrl) process.stdout.write(`LAN HTTPS: ${snapshot.link.localUrl}\n`);
            if (snapshot.remote.url) process.stdout.write(`Remote: ${snapshot.remote.url}\n`);
            if (snapshot.updates.command) process.stdout.write(`Update available: ${snapshot.updates.command}\n`);
          }
          return;
        }
        if (options.watch) {
          const intervalMs = parsePositiveInt(options.interval ?? "15000", "--interval");
          let running = true;
          const stop = () => { running = false; };
          process.once("SIGINT", stop);
          process.once("SIGTERM", stop);
          while (running) {
            const snapshot = await collectTraySnapshot({ paths });
            process.stdout.write(JSON.stringify(snapshot) + "\n");
            await new Promise((r) => setTimeout(r, intervalMs));
          }
          return;
        }
        const cliBin = resolveCliBinaryPath({ argv1: process.argv[1] });
        const launched = launchTrayApp({ cliBin, paths });
        outputJson(launched);
      } catch (error) {
        return handleError(error);
      }
    });
}
