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
  authLinkAccess,
  DEFAULT_LINK_DAYS,
  disableLinkLanHttps,
  disableRemoteAccess,
  enableLinkLanHttps,
  enableRemoteAccess,
  getLinkLanStatus,
  getRemoteAccessStatus,
  MAX_LINK_DAYS,
  MIN_LINK_DAYS,
  normalizeRemoteProvider,
  renewLinkLanCert,
  revokeLinkAccess,
  validateLinkDays,
  type LinkAuthResult,
  type LinkRevokeResult,
  type LinkStatusResult,
  type RemoteStatusResult,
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

function writeApprovalSummaryFields(info: {
  readonly delegationStatus?: string | null;
  readonly delegationExpiresAt?: string | null;
  readonly delegationDaysRemaining?: number | null;
}): void {
  if (info.delegationStatus) {
    process.stdout.write(formatField("Approval Status", info.delegationStatus) + "\n");
  }
  if (info.delegationExpiresAt) {
    const daysSuffix =
      typeof info.delegationDaysRemaining === "number"
        ? ` (${info.delegationDaysRemaining}d remaining)`
        : "";
    process.stdout.write(formatField("Approval Expires", `${info.delegationExpiresAt}${daysSuffix}`) + "\n");
  }
  if (info.delegationStatus === "expiring-soon" || info.delegationStatus === "expired") {
    process.stdout.write(formatField("Renew Command", "tinycloud node link auth --renew") + "\n");
  }
}

function printLinkStatus(result: LinkStatusResult, headline: string): void {
  process.stdout.write(theme.success(headline) + "\n");
  process.stdout.write(formatField("Enabled", result.enabled) + "\n");
  if (result.linkName) process.stdout.write(formatField("Link Name", result.linkName) + "\n");
  if (result.localUrl) process.stdout.write(formatField("LAN URL", result.localUrl) + "\n");
  if (result.certNotAfter) process.stdout.write(formatField("Cert Expires", result.certNotAfter) + "\n");
  writeApprovalSummaryFields(result);
}

function printRemoteStatus(result: RemoteStatusResult, headline: string): void {
  process.stdout.write(theme.success(headline) + "\n");
  process.stdout.write(formatField("Enabled", result.enabled) + "\n");
  if (result.provider) process.stdout.write(formatField("Provider", result.provider) + "\n");
  if (result.url) process.stdout.write(formatField("Remote URL", result.url) + "\n");
  if (result.lanUrl) process.stdout.write(formatField("LAN URL", result.lanUrl) + "\n");
  writeApprovalSummaryFields(result);
}

function printLinkAuthResult(result: LinkAuthResult): void {
  process.stdout.write(
    theme.success(
      result.alreadyApproved ? "✓ tinycloud.link approval already active" : "✓ tinycloud.link approval confirmed",
    ) + "\n",
  );
  if (result.linkName) process.stdout.write(formatField("Link Name", result.linkName) + "\n");
  if (result.ownerDid) process.stdout.write(formatField("Owner DID", result.ownerDid) + "\n");
  writeApprovalSummaryFields(result);
}

function printLinkRevokeResult(result: LinkRevokeResult): void {
  process.stdout.write(theme.success("✓ tinycloud.link approval revoked") + "\n");
  process.stdout.write(formatField("Revoked", result.revoked) + "\n");
  process.stdout.write(formatField("Enabled", result.enabled) + "\n");
  if (result.delegationCid) process.stdout.write(formatField("Delegation CID", result.delegationCid) + "\n");
  writeApprovalSummaryFields(result);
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
          const [link, remote] = await Promise.all([
            getLinkLanStatus({ paths }),
            getRemoteAccessStatus({ paths }),
          ]);
          const needsLinkRenewal =
            link.delegationStatus === "expiring-soon" || link.delegationStatus === "expired";
          localNode = {
            installed: svc.installed,
            state: svc.running ? "running" : "stopped",
            serviceManager: svc.serviceManager,
            pid: svc.pid,
            url: localState.url,
            nodeDid: (typeof versionData.nodeId === "string" ? versionData.nodeId : localState.nodeDid) ?? null,
            storage,
            link: {
              ...link,
              delegationStatus: link.delegationStatus ?? null,
              delegationExpiresAt: link.delegationExpiresAt ?? null,
              delegationDaysRemaining: link.delegationDaysRemaining ?? null,
              nodeCode: link.nodeCode ?? null,
              ...(needsLinkRenewal ? { renewalCommand: "tinycloud node link auth --renew" } : {}),
            },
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
    .description("Manage optional private remote reachability (Tailscale Serve, Cloudflare Tunnel, or tinycloud.link) while keeping the node on 127.0.0.1");

  remote
    .command("enable <provider>")
    .description("Expose the local loopback node remotely over Tailscale Serve, Cloudflare Tunnel, or tinycloud.link")
    .option("--tunnel-name <name>", "Named Cloudflare tunnel name (with cloudflare provider)")
    .option("--hostname <host>", "Hostname mapped inside a named Cloudflare tunnel")
    .option("--link-name <name>", "Custom label under tinycloud.link (defaults to generated tc-<12 base32> label)")
    .option("--link-service-url <url>", "Override tinycloud.link control service URL (default: https://api.tinycloud.link)")
    .option("--link-bind <addr>", "LAN TLS listener bind address for tinycloud-link (default: 0.0.0.0:8443)")
    .option("--link-days <days>", `Link approval lifetime in days (${MIN_LINK_DAYS}-${MAX_LINK_DAYS}, default: ${DEFAULT_LINK_DAYS})`)
    .option("--no-open", "Do not automatically open the OpenKey approval URL in a browser")
    .option("--node-bin <path>", "Path to tinycloud-node binary (with tinycloud-link provider)")
    .option("--port <port>", "Local loopback port override")
    .action(async (provider: string, options: {
      tunnelName?: string;
      hostname?: string;
      linkName?: string;
      linkServiceUrl?: string;
      linkBind?: string;
      linkDays?: string;
      open?: boolean;
      nodeBin?: string;
      port?: string;
    }) => {
      try {
        const port = options.port !== undefined
          ? validateLocalPort(Number.parseInt(options.port, 10))
          : undefined;
        const linkDays = options.linkDays !== undefined
          ? validateLinkDays(options.linkDays)
          : undefined;
        const result = await enableRemoteAccess({
          provider: normalizeRemoteProvider(provider),
          port,
          tunnelName: options.tunnelName,
          hostname: options.hostname,
          linkName: options.linkName,
          serviceUrl: options.linkServiceUrl,
          bind: options.linkBind,
          linkDays,
          noOpen: options.open === false,
          nodeBin: options.nodeBin,
        });
        if (shouldOutputJson()) {
          outputJson(result);
        } else {
          printRemoteStatus(result, "✓ Remote access enabled");
        }
      } catch (error) {
        return handleError(error);
      }
    });

  remote
    .command("disable")
    .description("Disable remote reachability for the local node")
    .action(async () => {
      try {
        const result = await disableRemoteAccess();
        if (shouldOutputJson()) {
          outputJson(result);
        } else {
          printRemoteStatus(result, "✓ Remote access disabled");
        }
      } catch (error) {
        return handleError(error);
      }
    });

  remote
    .command("status")
    .description("Check current private remote reachability status")
    .action(async () => {
      try {
        const result = await getRemoteAccessStatus();
        if (shouldOutputJson()) {
          outputJson(result);
        } else {
          printRemoteStatus(result, "Remote access status");
        }
      } catch (error) {
        return handleError(error);
      }
    });

  const link = node
    .command("link")
    .description("Manage LAN HTTPS (*.local.tinycloud.link) certificates and listener for the local node");

  link
    .command("auth")
    .description("Authorize or renew OpenKey approval for tinycloud.link")
    .option("--name <name>", "Custom label under tinycloud.link (defaults to generated tc-<12 base32> label)")
    .option("--days <days>", `Link approval lifetime in days (${MIN_LINK_DAYS}-${MAX_LINK_DAYS}, default: ${DEFAULT_LINK_DAYS})`)
    .option("--renew", "Request a fresh OpenKey approval to renew an existing link authorization")
    .option("--service-url <url>", "Override tinycloud.link service URL (default: https://api.tinycloud.link)")
    .option("--open", "Open the OpenKey approval URL in a browser")
    .option("--no-open", "Do not automatically open the OpenKey approval URL in a browser")
    .option("--timeout <secs>", "Approval wait timeout in seconds")
    .option("--node-bin <path>", "Path to tinycloud-node binary")
    .action(async (options: {
      name?: string;
      days?: string;
      renew?: boolean;
      serviceUrl?: string;
      open?: boolean;
      timeout?: string;
      nodeBin?: string;
    }) => {
      try {
        const result = await authLinkAccess({
          linkName: options.name,
          days: options.days,
          renew: Boolean(options.renew),
          serviceUrl: options.serviceUrl,
          open: options.open === true,
          noOpen: options.open === false,
          timeoutSecs: options.timeout,
          nodeBin: options.nodeBin,
        });
        if (shouldOutputJson()) {
          outputJson(result);
        } else {
          printLinkAuthResult(result);
        }
      } catch (error) {
        return handleError(error);
      }
    });

  link
    .command("revoke")
    .description("Revoke the tinycloud.link OpenKey authorization and remove local link state")
    .option("--service-url <url>", "Override tinycloud.link service URL (default: https://api.tinycloud.link)")
    .option("--node-bin <path>", "Path to tinycloud-node binary")
    .action(async (options: { serviceUrl?: string; nodeBin?: string }) => {
      try {
        const result = await revokeLinkAccess({
          serviceUrl: options.serviceUrl,
          nodeBin: options.nodeBin,
        });
        if (shouldOutputJson()) {
          outputJson(result);
        } else {
          printLinkRevokeResult(result);
        }
      } catch (error) {
        return handleError(error);
      }
    });

  link
    .command("enable [name]")
    .description("Claim a *.local.tinycloud.link name (auto-generated when omitted) and provision a real TLS cert")
    .option("--service-url <url>", "Override tinycloud.link service URL (default: https://api.tinycloud.link)")
    .option("--bind <addr>", "LAN TLS listener bind address (default: 0.0.0.0:8443)")
    .option("--link-days <days>", `Link approval lifetime in days (${MIN_LINK_DAYS}-${MAX_LINK_DAYS}, default: ${DEFAULT_LINK_DAYS})`)
    .option("--no-open", "Do not automatically open the OpenKey approval URL in a browser")
    .option("--node-bin <path>", "Path to tinycloud-node binary")
    .option("--no-restart", "Do not restart a running local node after enabling link")
    .action(async (name: string | undefined, options: {
      serviceUrl?: string;
      bind?: string;
      linkDays?: string;
      open?: boolean;
      nodeBin?: string;
      restart?: boolean;
    }) => {
      try {
        const result = await enableLinkLanHttps({
          name,
          serviceUrl: options.serviceUrl,
          bind: options.bind,
          days: options.linkDays,
          noOpen: options.open === false,
          nodeBin: options.nodeBin,
          restart: options.restart,
        });
        if (shouldOutputJson()) {
          outputJson(result);
        } else {
          printLinkStatus(result, "✓ LAN HTTPS link enabled");
        }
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
        const result = await disableLinkLanHttps({ nodeBin: options.nodeBin, restart: options.restart });
        if (shouldOutputJson()) {
          outputJson(result);
        } else {
          printLinkStatus(result, "✓ LAN HTTPS link disabled");
        }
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
        const result = await getLinkLanStatus({ nodeBin: options.nodeBin });
        if (shouldOutputJson()) {
          outputJson(result);
        } else {
          printLinkStatus(result, "LAN HTTPS link status");
        }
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
        const result = await renewLinkLanCert({ nodeBin: options.nodeBin, restart: options.restart });
        if (shouldOutputJson()) {
          outputJson(result);
        } else {
          printLinkStatus(result, "✓ LAN HTTPS link certificate renewed");
        }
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
}
