import { Command } from "commander";
import { ExitCode } from "../config/constants.js";
import { ProfileManager } from "../config/profiles.js";
import {
  ensureLocalNodeDirs,
  ensureNodeSecretEnv,
  findNodeBinary,
  measureNodeStorage,
  probeNodeHealthAndInfo,
  readLocalNodeState,
  resolveLocalNodePaths,
  validateLocalPort,
  waitForNodeReady,
  writeLocalNodeState,
  writeNodeConfig,
} from "../lib/local-node.js";
import { NODE_SERVICE_DEFAULT_PORT } from "../lib/node-release.js";
import {
  disableRemoteAccess,
  enableRemoteAccess,
  getRemoteAccessStatus,
  type RemoteProvider,
} from "../lib/node-remote.js";
import {
  getLocalNodeServiceStatus,
  installLocalNodeService,
  readLocalNodeLogs,
  restartLocalNodeService,
  startLocalNodeService,
  stopLocalNodeService,
  uninstallLocalNodeService,
} from "../lib/node-service.js";
import { addHostToAccount } from "../lib/add-host.js";
import { runNodeHostingCli } from "../lib/node-hosting.js";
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
    .description("Combined health, version, and local node runtime status")
    .action(async (_options, cmd) => {
      try {
        const globalOpts = cmd.optsWithGlobals();
        const ctx = await ProfileManager.resolveContext(globalOpts, { storedSession: "unused" });
        const paths = resolveLocalNodePaths();
        const localState = readLocalNodeState(paths.stateFile);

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
        if (localState) {
          const svc = getLocalNodeServiceStatus({ paths });
          const storage = measureNodeStorage(localState.dataDir);
          const remote = await getRemoteAccessStatus({ paths });
          localNode = {
            installed: svc.installed,
            state: svc.running ? "running" : "stopped",
            serviceManager: svc.serviceManager,
            pid: svc.pid,
            url: localState.url,
            nodeDid: (typeof versionData.nodeId === "string" ? versionData.nodeId : localState.nodeDid) ?? null,
            storage,
            remote,
          };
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
    .command("start")
    .description("Start the local TinyCloud node service")
    .option("--node-bin <path>", "Path to tinycloud-node binary")
    .option("--port <port>", "Local loopback port override")
    .option("--timeout <ms>", "Startup readiness timeout in milliseconds", "15000")
    .action(async (options: { nodeBin?: string; port?: string; timeout?: string }) => {
      try {
        const paths = resolveLocalNodePaths();
        const prevState = readLocalNodeState(paths.stateFile);
        const port = options.port !== undefined
          ? validateLocalPort(Number.parseInt(options.port, 10))
          : prevState?.port ?? NODE_SERVICE_DEFAULT_PORT;
        const binaryPath = options.nodeBin
          ? findNodeBinary({ explicitPath: options.nodeBin, paths })?.path
          : prevState?.binaryPath ?? findNodeBinary({ paths })?.path;

        const portChanged = options.port !== undefined && port !== prevState?.port;
        const binChanged = options.nodeBin !== undefined && Boolean(binaryPath) && binaryPath !== prevState?.binaryPath;
        if (portChanged) {
          ensureLocalNodeDirs(paths);
          writeNodeConfig(paths.configFile, { port, dataDir: prevState?.dataDir ?? paths.dataDir, stopAt: paths.root });
        }
        const url = `http://127.0.0.1:${port}`;
        if (prevState && (portChanged || binChanged)) {
          writeLocalNodeState(paths.stateFile, {
            ...prevState,
            port,
            url,
            ...(binaryPath ? { binaryPath } : {}),
            updatedAt: new Date().toISOString(),
          });
        }

        const started = (portChanged || binChanged) && binaryPath
          ? await installLocalNodeService({ paths, binaryPath, port, start: true })
          : await startLocalNodeService({ paths, binaryPath, port });
        const ready = await waitForNodeReady(url, {
          timeoutMs: parsePositiveInt(options.timeout ?? "15000", "--timeout"),
          ...(started.serviceManager === "detached-pid"
            ? { pid: started.pid, stderrLog: paths.stderrLog, envFile: paths.envFile }
            : {}),
        });

        const latest = readLocalNodeState(paths.stateFile);
        if (latest) {
          writeLocalNodeState(paths.stateFile, {
            ...latest,
            port,
            url,
            ...(binaryPath ? { binaryPath } : {}),
            nodeDid: ready.nodeId,
            ...(ready.version ? { nodeVersion: ready.version } : {}),
            updatedAt: new Date().toISOString(),
          });
        }

        const payload = {
          started: true,
          url,
          nodeDid: ready.nodeId,
          nodeVersion: ready.version ?? null,
          serviceManager: started.serviceManager,
          pid: started.pid,
        };
        if (shouldOutputJson()) {
          outputJson(payload);
        } else {
          process.stdout.write(theme.success("✓ Local TinyCloud node started") + "\n");
          process.stdout.write(formatField("URL", url) + "\n");
          process.stdout.write(formatField("Node DID", ready.nodeId) + "\n");
        }
      } catch (error) {
        return handleError(error);
      }
    });

  node
    .command("stop")
    .description("Stop the local TinyCloud node service")
    .action(async () => {
      try {
        const paths = resolveLocalNodePaths();
        const stopped = await stopLocalNodeService({ paths });
        const payload = {
          stopped: !stopped.running,
          running: stopped.running,
          serviceManager: stopped.serviceManager,
          pid: stopped.pid,
        };
        if (shouldOutputJson()) {
          outputJson(payload);
        } else {
          process.stdout.write(theme.success("✓ Local TinyCloud node stopped") + "\n");
        }
      } catch (error) {
        return handleError(error);
      }
    });

  node
    .command("restart")
    .description("Restart the local TinyCloud node service")
    .option("--timeout <ms>", "Startup readiness timeout in milliseconds", "15000")
    .action(async (options: { timeout?: string }) => {
      try {
        const paths = resolveLocalNodePaths();
        const prevState = readLocalNodeState(paths.stateFile);
        const port = prevState?.port ?? NODE_SERVICE_DEFAULT_PORT;
        const url = prevState?.url ?? `http://127.0.0.1:${port}`;
        const restarted = await restartLocalNodeService({ paths, port });
        const ready = await waitForNodeReady(url, {
          timeoutMs: parsePositiveInt(options.timeout ?? "15000", "--timeout"),
          ...(restarted.serviceManager === "detached-pid"
            ? { pid: restarted.pid, stderrLog: paths.stderrLog, envFile: paths.envFile }
            : {}),
        });

        const payload = {
          restarted: true,
          url,
          nodeDid: ready.nodeId,
          nodeVersion: ready.version ?? null,
          serviceManager: restarted.serviceManager,
          pid: restarted.pid,
        };
        if (shouldOutputJson()) {
          outputJson(payload);
        } else {
          process.stdout.write(theme.success("✓ Local TinyCloud node restarted") + "\n");
          process.stdout.write(formatField("URL", url) + "\n");
          process.stdout.write(formatField("Node DID", ready.nodeId) + "\n");
        }
      } catch (error) {
        return handleError(error);
      }
    });

  node
    .command("logs")
    .description("Show recent local TinyCloud node logs")
    .option("-n, --lines <n>", "Number of trailing log lines to show", "50")
    .action(async (options: { lines?: string }) => {
      try {
        const lines = parsePositiveInt(options.lines ?? "50", "--lines");
        const paths = resolveLocalNodePaths();
        const result = readLocalNodeLogs(paths, lines);
        if (shouldOutputJson()) {
          outputJson({
            stdoutLog: paths.stdoutLog,
            stderrLog: paths.stderrLog,
            stdout: result.stdout,
            stderr: result.stderr,
          });
          return;
        }
        if (result.stdout.length === 0 && result.stderr.length === 0) {
          process.stdout.write(theme.muted("No local node log lines yet.") + "\n");
          return;
        }
        for (const line of result.stdout) process.stdout.write(`${line}\n`);
        for (const line of result.stderr) process.stderr.write(`${line}\n`);
      } catch (error) {
        return handleError(error);
      }
    });

  const service = node.command("service").description("Manage the OS background service for the local TinyCloud node");

  service
    .command("install")
    .description("Install and optionally start the local node OS service")
    .option("--node-bin <path>", "Path to tinycloud-node binary")
    .option("--port <port>", `Loopback port (default: ${NODE_SERVICE_DEFAULT_PORT})`)
    .option("--data-dir <path>", "Node data directory")
    .option("--no-start", "Install service definition without starting immediately")
    .action(async (options: { nodeBin?: string; port?: string; dataDir?: string; start?: boolean }) => {
      try {
        const paths = resolveLocalNodePaths({ dataDir: options.dataDir });
        const found = findNodeBinary({ explicitPath: options.nodeBin, paths });
        if (!found) {
          throw new CLIError("NODE_BINARY_NOT_FOUND", "No tinycloud-node binary found. Pass --node-bin <path> or run `tinycloud setup --download`.", ExitCode.NOT_FOUND);
        }
        const prevState = readLocalNodeState(paths.stateFile);
        const port = options.port !== undefined
          ? validateLocalPort(Number.parseInt(options.port, 10))
          : prevState?.port ?? NODE_SERVICE_DEFAULT_PORT;
        ensureLocalNodeDirs(paths);
        ensureNodeSecretEnv(paths.envFile, { stopAt: paths.root });
        writeNodeConfig(paths.configFile, { port, dataDir: paths.dataDir, stopAt: paths.root });
        const result = await installLocalNodeService({
          paths,
          binaryPath: found.path,
          port,
          start: options.start !== false,
        });
        outputJson(result);
      } catch (error) {
        return handleError(error);
      }
    });

  service
    .command("uninstall")
    .description("Stop and remove the local node OS service definition")
    .action(async () => {
      try {
        const result = await uninstallLocalNodeService();
        outputJson(result);
      } catch (error) {
        return handleError(error);
      }
    });

  service
    .command("status")
    .description("Show local node service installation and process status")
    .action(async () => {
      try {
        const paths = resolveLocalNodePaths();
        const status = getLocalNodeServiceStatus({ paths });
        const probe = status.url ? await probeNodeHealthAndInfo(status.url) : null;
        outputJson({
          ...status,
          ...(probe ? { healthy: probe.healthy, latencyMs: probe.latencyMs } : {}),
        });
      } catch (error) {
        return handleError(error);
      }
    });

  service
    .command("start")
    .description("Start the installed local node service")
    .action(async () => {
      try {
        outputJson(await startLocalNodeService());
      } catch (error) {
        return handleError(error);
      }
    });

  service
    .command("stop")
    .description("Stop the installed local node service")
    .action(async () => {
      try {
        outputJson(await stopLocalNodeService());
      } catch (error) {
        return handleError(error);
      }
    });

  service
    .command("restart")
    .description("Restart the installed local node service")
    .action(async () => {
      try {
        outputJson(await restartLocalNodeService());
      } catch (error) {
        return handleError(error);
      }
    });

  const remote = node
    .command("remote")
    .alias("expose")
    .description("Manage optional private remote reachability (Tailscale Serve or Cloudflare Tunnel) while keeping the node on 127.0.0.1");

  remote
    .command("enable <provider>")
    .description("Expose the local loopback node remotely over Tailscale Serve or Cloudflare Tunnel")
    .option("--tunnel-name <name>", "Named Cloudflare tunnel name (with cloudflare provider)")
    .option("--hostname <host>", "Hostname mapped inside a named Cloudflare tunnel")
    .option("--port <port>", "Local loopback port override")
    .action(async (provider: string, options: { tunnelName?: string; hostname?: string; port?: string }) => {
      try {
        const port = options.port !== undefined
          ? validateLocalPort(Number.parseInt(options.port, 10))
          : undefined;
        const result = await enableRemoteAccess({
          provider: provider.toLowerCase() as RemoteProvider,
          port,
          tunnelName: options.tunnelName,
          hostname: options.hostname,
        });
        outputJson(result);
      } catch (error) {
        return handleError(error);
      }
    });

  remote
    .command("disable")
    .description("Disable remote reachability for the local node")
    .action(async () => {
      try {
        outputJson(await disableRemoteAccess());
      } catch (error) {
        return handleError(error);
      }
    });

  remote
    .command("status")
    .description("Check current private remote reachability status")
    .action(async () => {
      try {
        outputJson(await getRemoteAccessStatus());
      } catch (error) {
        return handleError(error);
      }
    });

  node
    .command("tray")
    .description("Launch or inspect the lightweight local TinyCloud Node system tray / menu bar status")
    .option("--once", "Emit a single status snapshot and exit (no GUI window)")
    .option("--watch", "Continuously emit periodic status updates in the terminal")
    .option("--interval <ms>", "Polling interval in milliseconds for --watch", "5000")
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
        if (options.installAutostart && options.uninstallAutostart) {
          throw new CLIError("INVALID_INPUT", "Choose only one of --install-autostart or --uninstall-autostart.", ExitCode.USAGE_ERROR);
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
            process.stdout.write(`Storage Used: ${snapshot.storage.formatted}\n`);
            process.stdout.write(`Connected: ${snapshot.connected.spacesCount} space(s), ${snapshot.connected.activeDelegatesCount} delegate(s), ${snapshot.connected.localProfiles.length} local profile(s)\n`);
          }
          return;
        }
        if (options.watch) {
          const intervalMs = parsePositiveInt(options.interval ?? "5000", "--interval");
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

  node
    .command("add-host")
    .description("Add a local or friend storage host to your account location record without removing TinyCloud Hosted")
    .option("--url <url>", "URL of the storage node to add (defaults to local node URL)")
    .option("--space <space...>", "Spaces to include (defaults to existing hosted/registered spaces)")
    .option("--read-only", "Grant read-only placement to the added host")
    .option("--yes", "Publish updated location record without prompting")
    .action(async (options: { url?: string; space?: string[]; readOnly?: boolean; yes?: boolean }, cmd: Command) => {
      try {
        const result = await addHostToAccount({
          globalOpts: cmd.optsWithGlobals(),
          url: options.url,
          spaces: options.space,
          readOnly: options.readOnly,
          yes: options.yes,
        });
        if (shouldOutputJson()) {
          outputJson(result);
        } else {
          process.stdout.write(`${result.confirmation}\n`);
        }
      } catch (error) {
        return handleError(error);
      }
    });

  const hosting = node
    .command("hosting")
    .description("Manage friend hosting allowlists, per-owner/space quotas, eviction, and node storage limits");

  const emitHosting = (data: unknown): void => {
    if (shouldOutputJson()) {
      outputJson(data);
    } else {
      process.stdout.write(`${JSON.stringify(data, null, 2)}\n`);
    }
  };

  hosting
    .command("allow")
    .argument("<owner-did>", "Owner DID to allow")
    .description("Allow an owner DID to host spaces on this node")
    .option("--label <label>", "Optional label for this owner")
    .option("--storage <bytes>", "Per-owner storage cap (e.g. 10GiB or bytes)")
    .option("--spaces <n>", "Maximum number of spaces for this owner")
    .option("--config <path>", "Path to tinycloud-node config file")
    .action((ownerDid: string, options: { label?: string; storage?: string; spaces?: string; config?: string }) => {
      try {
        const args = ["allow", ownerDid];
        if (options.label !== undefined) args.push("--label", options.label);
        if (options.storage !== undefined) args.push("--storage", options.storage);
        if (options.spaces !== undefined) args.push("--spaces", options.spaces);
        emitHosting(runNodeHostingCli(args, options.config));
      } catch (error) {
        return handleError(error);
      }
    });

  hosting
    .command("deny")
    .argument("<owner-did>", "Owner DID to deny")
    .description("Deny an owner DID from hosting new spaces on this node")
    .option("--config <path>", "Path to tinycloud-node config file")
    .action((ownerDid: string, options: { config?: string }) => {
      try {
        emitHosting(runNodeHostingCli(["deny", ownerDid], options.config));
      } catch (error) {
        return handleError(error);
      }
    });

  hosting
    .command("quota")
    .argument("[owner-did]", "Owner DID to update")
    .description("Set a storage or space limit for an owner DID or specific space")
    .option("--space <space-id>", "Space ID for a per-space quota override")
    .option("--storage <bytes>", "Storage quota (e.g. 5GiB or bytes)")
    .option("--spaces <n>", "Maximum spaces limit for the owner")
    .option("--config <path>", "Path to tinycloud-node config file")
    .action((ownerDid: string | undefined, options: { space?: string; storage?: string; spaces?: string; config?: string }) => {
      try {
        const args = ["quota"];
        if (ownerDid !== undefined) args.push(ownerDid);
        if (options.space !== undefined) args.push("--space", options.space);
        if (options.storage !== undefined) args.push("--storage", options.storage);
        if (options.spaces !== undefined) args.push("--spaces", options.spaces);
        emitHosting(runNodeHostingCli(args, options.config));
      } catch (error) {
        return handleError(error);
      }
    });

  hosting
    .command("list")
    .description("List hosted owners, quotas, and machine storage usage")
    .option("--config <path>", "Path to tinycloud-node config file")
    .action((options: { config?: string }) => {
      try {
        emitHosting(runNodeHostingCli(["list"], options.config));
      } catch (error) {
        return handleError(error);
      }
    });

  hosting
    .command("evict")
    .argument("<owner-did>", "Owner DID to place in eviction grace period")
    .description("Begin an owner's eviction grace period (read-only + KV delete until purged)")
    .option("--grace-days <days>", "Grace period in days", "7")
    .option("--grace-seconds <seconds>", "Grace period in seconds (overrides --grace-days)")
    .option("--reason <text>", "Optional reason included in signed eviction notice")
    .option("--config <path>", "Path to tinycloud-node config file")
    .action((ownerDid: string, options: { graceDays?: string; graceSeconds?: string; reason?: string; config?: string }) => {
      try {
        const args = ["evict", ownerDid];
        if (options.graceDays !== undefined) args.push("--grace-days", options.graceDays);
        if (options.graceSeconds !== undefined) args.push("--grace-seconds", options.graceSeconds);
        if (options.reason !== undefined) args.push("--reason", options.reason);
        emitHosting(runNodeHostingCli(args, options.config));
      } catch (error) {
        return handleError(error);
      }
    });

  hosting
    .command("purge")
    .argument("<owner-did>", "Owner DID whose spaces and data should be purged")
    .description("Purge an evicted owner's spaces, KV blocks, and databases")
    .option("--yes", "Confirm immediate purge without prompting")
    .option("--config <path>", "Path to tinycloud-node config file")
    .action((ownerDid: string, options: { yes?: boolean; config?: string }) => {
      try {
        const args = ["purge", ownerDid];
        if (options.yes) args.push("--yes");
        emitHosting(runNodeHostingCli(args, options.config));
      } catch (error) {
        return handleError(error);
      }
    });

  hosting
    .command("limit")
    .description("Configure or inspect machine-wide and default owner hosting limits")
    .option("--mode <mode>", "Hosting mode: open, owner_only, or allowlist")
    .option("--machine <bytes>", "Machine-wide storage limit (e.g. 500GiB)")
    .option("--default-owner <bytes>", "Default per-owner storage limit (e.g. 10GiB)")
    .option("--default-spaces <n>", "Default maximum number of spaces per owner")
    .option("--config <path>", "Path to tinycloud-node config file")
    .action((options: { mode?: string; machine?: string; defaultOwner?: string; defaultSpaces?: string; config?: string }) => {
      try {
        const args = ["limit"];
        if (options.mode !== undefined) args.push("--mode", options.mode);
        if (options.machine !== undefined) args.push("--machine", options.machine);
        if (options.defaultOwner !== undefined) args.push("--default-owner", options.defaultOwner);
        if (options.defaultSpaces !== undefined) args.push("--default-spaces", options.defaultSpaces);
        emitHosting(runNodeHostingCli(args, options.config));
      } catch (error) {
        return handleError(error);
      }
    });
}
