import { createInterface } from "node:readline/promises";
import { Command } from "commander";
import { ProfileManager } from "../config/profiles.js";
import { DEFAULT_CHAIN_ID, DEFAULT_PROFILE, ExitCode } from "../config/constants.js";
import { resolveProfilePosture } from "../config/types.js";
import { CLIError, handleError } from "../output/errors.js";
import { formatField, outputJson, shouldOutputJson } from "../output/formatter.js";
import { theme } from "../output/theme.js";
import {
  ensureLocalNodeDirs,
  ensureNodeSecretEnv,
  findNodeBinary,
  readLocalNodeState,
  resolveLocalNodePaths,
  validateLocalPort,
  waitForNodeReady,
  writeLocalNodeState,
  writeNodeConfig,
  type LocalNodeState,
} from "../lib/local-node.js";
import { fetchNodeBinary } from "../lib/node-fetch.js";
import { loadNodeRelease, NODE_SERVICE_DEFAULT_HOST, NODE_SERVICE_DEFAULT_PORT, resolveNodeTarget } from "../lib/node-release.js";
import {
  DEFAULT_LINK_DAYS,
  enableRemoteAccess,
  MAX_LINK_DAYS,
  MIN_LINK_DAYS,
  normalizeRemoteProvider,
  validateLinkDays,
  type RemoteProvider,
  type RemoteStatusResult,
} from "../lib/node-remote.js";
import { installLocalNodeService, type NodeServiceDeps } from "../lib/node-service.js";
import { publishSpacesToRegistry } from "./registry-publish.js";

export interface SetupCommandOptions {
  readonly nodeBin?: string;
  readonly port?: string;
  readonly dataDir?: string;
  readonly default?: boolean;
  readonly publishRegistry?: boolean;
  readonly spaces?: string;
  readonly remote?: string;
  readonly tunnelName?: string;
  readonly hostname?: string;
  readonly linkName?: string;
  readonly linkServiceUrl?: string;
  readonly linkBind?: string;
  readonly linkDays?: string | number;
  readonly open?: boolean;
  readonly noOpen?: boolean;
  readonly download?: boolean;
  readonly start?: boolean;
  readonly yes?: boolean;
}

export interface RunSetupDeps {
  readonly serviceDeps?: NodeServiceDeps;
  readonly promptYesNo?: (question: string, defaultYes: boolean) => Promise<boolean>;
  readonly fetchNodeImpl?: typeof fetchNodeBinary;
  readonly waitReadyImpl?: typeof waitForNodeReady;
  readonly enableRemoteImpl?: typeof enableRemoteAccess;
  readonly publishRegistryImpl?: typeof publishSpacesToRegistry;
}

async function defaultPromptYesNo(question: string, defaultYes: boolean): Promise<boolean> {
  const rl = createInterface({ input: process.stdin, output: process.stderr });
  try {
    const answer = (await rl.question(question)).trim().toLowerCase();
    if (answer === "") return defaultYes;
    return answer === "y" || answer === "yes";
  } finally {
    rl.close();
  }
}

export function parseSetupSpaces(raw?: string): string[] {
  const parts = (raw ?? "default,applications")
    .split(",")
    .map((s) => s.trim())
    .filter(Boolean);
  if (parts.length === 0) {
    throw new CLIError("INVALID_INPUT", "--spaces must list at least one space name.", ExitCode.USAGE_ERROR);
  }
  return parts;
}

export async function runSetupWorkflow(
  options: SetupCommandOptions,
  globalOpts: Record<string, unknown>,
  deps: RunSetupDeps = {},
): Promise<Record<string, unknown>> {
  const port = options.port !== undefined
    ? validateLocalPort(Number.parseInt(options.port, 10))
    : NODE_SERVICE_DEFAULT_PORT;
  const host = NODE_SERVICE_DEFAULT_HOST;
  const url = `http://${host}:${port}`;
  const startNode = options.start !== false;
  const interactive = Boolean(process.stdin.isTTY && process.stderr.isTTY && !shouldOutputJson() && !options.yes);
  const promptYesNo = deps.promptYesNo ?? defaultPromptYesNo;

  const rawRemoteOption = (options.remote ?? "none").trim().toLowerCase();
  const remoteOption: "none" | RemoteProvider =
    rawRemoteOption === "none" ? "none" : normalizeRemoteProvider(rawRemoteOption);
  const linkDays = options.linkDays !== undefined ? validateLinkDays(options.linkDays) : undefined;
  const noOpen = options.noOpen === true || options.open === false;

  const paths = resolveLocalNodePaths({
    homeDir: deps.serviceDeps?.homeDir,
    dataDir: options.dataDir,
  });

  // 1. Locate or download tinycloud-node
  let found = findNodeBinary({
    explicitPath: options.nodeBin,
    paths,
    homeDir: deps.serviceDeps?.homeDir,
  });
  let downloadedBinary = false;
  if (!found) {
    let shouldDownload = options.download === true;
    if (!shouldDownload && interactive) {
      shouldDownload = await promptYesNo(
        `tinycloud-node binary was not found locally. Download verified release into ${paths.installedBinary}? [Y/n] `,
        true,
      );
    }
    if (!shouldDownload) {
      throw new CLIError(
        "NODE_BINARY_NOT_FOUND",
        "Could not find a `tinycloud-node` binary on PATH or standard install locations.",
        ExitCode.NOT_FOUND,
        {
          hint: "Re-run `tinycloud setup --download`, install via Homebrew (`brew install tinycloudlabs/tap/tinycloud-node`), or pass `--node-bin <path>`.",
        },
      );
    }
    const target = resolveNodeTarget();
    if (!target) {
      throw new CLIError(
        "UNSUPPORTED_PLATFORM",
        `No prebuilt tinycloud-node release exists for ${process.platform}/${process.arch}. Build from source and pass --node-bin <path>.`,
        ExitCode.ERROR,
      );
    }
    const release = loadNodeRelease();
    const fetchImpl = deps.fetchNodeImpl ?? fetchNodeBinary;
    await fetchImpl({ artifact: release.targets[target], destination: paths.installedBinary });
    downloadedBinary = true;
    found = { path: paths.installedBinary, source: "installed" };
  }

  // 2. Provision dirs, atomic 0600 secret (idempotent), and 127.0.0.1 config
  ensureLocalNodeDirs(paths);
  const envResult = ensureNodeSecretEnv(paths.envFile, { stopAt: paths.root });
  writeNodeConfig(paths.configFile, { host, port, dataDir: paths.dataDir, stopAt: paths.root });

  // 3. Install OS service supervisor files & start unless --no-start
  const serviceResult = await installLocalNodeService({
    paths,
    binaryPath: found.path,
    port,
    start: startNode,
    deps: deps.serviceDeps,
  });

  // 4. Probe /healthz + /info when started
  let nodeDid: string | null = serviceResult.nodeDid ?? null;
  let nodeVersion: string | null = null;
  if (startNode) {
    const waitFn = deps.waitReadyImpl ?? waitForNodeReady;
    const ready = await waitFn(url, {
      timeoutMs: 15_000,
      ...(serviceResult.serviceManager === "detached-pid"
        ? {
            pid: serviceResult.pid,
            isPidAlive: deps.serviceDeps?.isPidAlive,
            stderrLog: paths.stderrLog,
            envFile: paths.envFile,
          }
        : {}),
    });
    nodeDid = ready.nodeId;
    nodeVersion = ready.version ?? null;
  }

  const prevState = readLocalNodeState(paths.stateFile);
  const updatedState: LocalNodeState = {
    version: 1,
    binaryPath: found.path,
    host,
    port,
    url,
    dataDir: paths.dataDir,
    configFile: paths.configFile,
    envFile: paths.envFile,
    ...(nodeDid ? { nodeDid } : prevState?.nodeDid ? { nodeDid: prevState.nodeDid } : {}),
    ...(nodeVersion ? { nodeVersion } : prevState?.nodeVersion ? { nodeVersion: prevState.nodeVersion } : {}),
    serviceManager: serviceResult.serviceManager,
    serviceUnit: serviceResult.serviceUnit,
    serviceFile: serviceResult.serviceFile,
    updatedAt: new Date().toISOString(),
    ...(prevState?.remote !== undefined ? { remote: prevState.remote } : {}),
  };
  writeLocalNodeState(paths.stateFile, updatedState);

  // 5. Default node decision & profile DID-pin wiring
  let makeDefault: boolean;
  if (typeof options.default === "boolean") {
    makeDefault = options.default;
  } else if (interactive) {
    makeDefault = await promptYesNo(
      `Make this local node (${url}) your default TinyCloud node? [Y/n] `,
      true,
    );
  } else {
    makeDefault = options.yes === true;
  }

  const globalConfig = await ProfileManager.getConfig();
  const profileName =
    (typeof globalOpts.profile === "string" ? globalOpts.profile : undefined) ??
    process.env.TC_PROFILE ??
    globalConfig.defaultProfile ??
    DEFAULT_PROFILE;

  let canSignRegistry = false;
  if (makeDefault) {
    await ProfileManager.ensureConfigDir();
    if (await ProfileManager.profileExists(profileName)) {
      const updated = await ProfileManager.updateProfile(profileName, (profile) => ({
        ...profile,
        host: url,
        localNodeUrl: url,
        autoDiscoverLocalNode: true,
        ...(nodeDid
          ? {
              expectedNodeDid: nodeDid,
              pinnedLocalNodeDids: { ...profile.pinnedLocalNodeDids, [url]: nodeDid },
            }
          : {}),
      }));
      canSignRegistry =
        resolveProfilePosture(updated) === "local-owner-key" &&
        updated.authMethod === "local" &&
        Boolean(updated.privateKey) &&
        !updated.authSignedOut;
    } else {
      await ProfileManager.setProfile(profileName, {
        name: profileName,
        host: url,
        chainId: DEFAULT_CHAIN_ID,
        spaceName: "default",
        did: "",
        createdAt: new Date().toISOString(),
        localNodeUrl: url,
        autoDiscoverLocalNode: true,
        ...(nodeDid
          ? {
              expectedNodeDid: nodeDid,
              pinnedLocalNodeDids: { [url]: nodeDid },
            }
          : {}),
      });
      if (profileName === DEFAULT_PROFILE || !(await ProfileManager.profileExists(globalConfig.defaultProfile))) {
        await ProfileManager.setConfig({ ...globalConfig, defaultProfile: profileName });
      }
    }
  } else if (await ProfileManager.profileExists(profileName)) {
    const existing = await ProfileManager.getProfile(profileName);
    canSignRegistry =
      resolveProfilePosture(existing) === "local-owner-key" &&
      existing.authMethod === "local" &&
      Boolean(existing.privateKey) &&
      !existing.authSignedOut;
  }

  // 6. Optional private remote reachability (tailscale serve / cloudflared / tinycloud-link)
  let remoteResult: RemoteStatusResult | null = null;
  if (remoteOption !== "none") {
    const remoteFn = deps.enableRemoteImpl ?? enableRemoteAccess;
    remoteResult = await remoteFn({
      provider: remoteOption,
      port,
      tunnelName: options.tunnelName,
      hostname: options.hostname,
      linkName: options.linkName,
      serviceUrl: options.linkServiceUrl,
      bind: options.linkBind,
      ...(linkDays !== undefined ? { linkDays } : {}),
      ...(noOpen ? { noOpen } : {}),
      nodeBin: found.path,
      paths,
      deps: { nodeBin: found.path, serviceDeps: deps.serviceDeps, ...(noOpen ? { noOpen } : {}) },
    });
  }

  if (makeDefault && remoteResult) {
    const remotePins: Record<string, string> = {};
    if (nodeDid && remoteResult.lanUrl) {
      remotePins[remoteResult.lanUrl] = nodeDid;
    }
    if (nodeDid && remoteResult.url && /^https?:\/\//.test(remoteResult.url)) {
      remotePins[remoteResult.url] = nodeDid;
    }
    if (remoteResult.linkName || Object.keys(remotePins).length > 0) {
      await ProfileManager.updateProfile(profileName, (profile) => ({
        ...profile,
        ...(remoteResult?.linkName ? { localLinkName: remoteResult.linkName } : {}),
        ...(Object.keys(remotePins).length > 0
          ? { pinnedLocalNodeDids: { ...profile.pinnedLocalNodeDids, ...remotePins } }
          : {}),
      }));
    }
  }

  // 7. Optional TinyCloud location registry publish (runs after --remote so HTTPS URLs are published when available)
  const spaces = parseSetupSpaces(options.spaces);
  let registryPublished = false;
  let registrySkippedReason: string | undefined;
  let wantsPublish = options.publishRegistry === true;
  if (options.publishRegistry === undefined && makeDefault && canSignRegistry && interactive) {
    wantsPublish = await promptYesNo(
      `Publish spaces (${spaces.join(", ")}) for this local node to your TinyCloud location registry? [y/N] `,
      false,
    );
  }
  if (wantsPublish) {
    if (!startNode) {
      throw new CLIError(
        "NODE_NOT_RUNNING",
        "Cannot publish to the location registry while --no-start is set because the registry checks `/info` on the running node.",
        ExitCode.ERROR,
      );
    }
    const publishFn = deps.publishRegistryImpl ?? publishSpacesToRegistry;
    const registryServerUrl =
      remoteResult?.url && /^https?:\/\//.test(remoteResult.url) ? remoteResult.url : url;
    await publishFn({
      globalOpts: { ...globalOpts, profile: profileName },
      spaces,
      serverUrl: registryServerUrl,
      yes: options.yes === true,
    });
    registryPublished = true;
  } else if (options.publishRegistry === false) {
    registrySkippedReason = "disabled-by-flag";
  } else {
    registrySkippedReason = canSignRegistry ? "not-requested" : "no-local-owner-key";
  }

  const latestServiceStatus = {
    serviceManager: serviceResult.serviceManager,
    serviceUnit: serviceResult.serviceUnit,
    serviceFile: serviceResult.serviceFile,
    systemdUnitWritten: serviceResult.systemdUnitWritten,
    launchdPlistWritten: serviceResult.launchdPlistWritten,
    running: startNode,
    ...(serviceResult.lingerNotice ? { lingerNotice: serviceResult.lingerNotice } : {}),
  };

  return {
    configured: true,
    binaryPath: found.path,
    binarySource: downloadedBinary ? "downloaded" : found.source,
    url,
    host,
    port,
    dataDir: paths.dataDir,
    configFile: paths.configFile,
    envFile: paths.envFile,
    secretCreated: envResult.created,
    nodeDid,
    nodeVersion,
    profile: profileName,
    madeDefault: makeDefault,
    registryPublished,
    ...(registrySkippedReason ? { registrySkippedReason } : {}),
    remote: remoteResult,
    ...latestServiceStatus,
    ...(!makeDefault ? { defaultHint: `To make this your default node later, run: tinycloud setup --default --node-bin ${found.path}` } : {}),
  };
}

export function formatSetupHumanOutput(result: Record<string, unknown>): string {
  const lines = [
    theme.success("✓ Local TinyCloud node configured"),
    formatField("URL", String(result.url)),
    formatField("Binary", String(result.binaryPath)),
    formatField("Service Manager", String(result.serviceManager)),
    formatField("Node DID", result.nodeDid ? String(result.nodeDid) : "pending start"),
    formatField(
      "Default Profile",
      `${String(result.profile)} (${result.madeDefault ? "updated & DID-pinned" : "unchanged"})`,
    ),
  ];
  if (result.registryPublished) {
    lines.push(formatField("Location Registry", "published"));
  }
  if (result.remote && typeof result.remote === "object") {
    const remote = result.remote as RemoteStatusResult;
    lines.push(formatField("Remote Access", `${remote.provider} -> ${remote.url}`));
    if (remote.provider === "tinycloud-link" && remote.delegationExpiresAt) {
      const daysSuffix =
        typeof remote.delegationDaysRemaining === "number"
          ? ` (${remote.delegationDaysRemaining}d remaining)`
          : "";
      lines.push(formatField("Link Approval", `expires ${remote.delegationExpiresAt}${daysSuffix}`));
    }
  }
  if (typeof result.lingerNotice === "string") {
    lines.push("", theme.warn(result.lingerNotice));
  }
  if (typeof result.defaultHint === "string") {
    lines.push("", theme.muted(result.defaultHint));
  }
  return `${lines.join("\n")}\n`;
}

export function registerSetupCommand(program: Command): void {
  program
    .command("setup")
    .description("Set up and start a local TinyCloud personal node with zero manual configuration")
    .option("--node-bin <path>", "Path to tinycloud-node binary")
    .option("--port <port>", `Loopback port to bind on 127.0.0.1 (default: ${NODE_SERVICE_DEFAULT_PORT})`)
    .option("--data-dir <path>", "Node data directory (default: ~/.tinycloud/node/data)")
    .option("--default", "Make this local node your default TinyCloud node (writes DID pin)")
    .option("--no-default", "Do not modify your active profile host or default-node settings")
    .option("--publish-registry", "Publish this local node to the TinyCloud location registry")
    .option("--no-publish-registry", "Skip location registry publication")
    .option("--spaces <list>", "Comma-separated spaces to publish (default: default,applications)")
    .option("--remote <provider>", "Configure private remote reachability: none | tailscale | cloudflare | tinycloud-link", "none")
    .option("--tunnel-name <name>", "Cloudflare named tunnel (with --remote cloudflare)")
    .option("--hostname <host>", "Hostname for named Cloudflare tunnel")
    .option("--link-name <name>", "Custom label under tinycloud.link (with --remote tinycloud-link)")
    .option("--link-service-url <url>", "Override tinycloud.link service URL (with --remote tinycloud-link)")
    .option("--link-bind <addr>", "LAN TLS listener bind address (with --remote tinycloud-link)")
    .option(
      "--link-days <days>",
      `Link approval lifetime in days, ${MIN_LINK_DAYS}-${MAX_LINK_DAYS}, default: ${DEFAULT_LINK_DAYS} (with --remote tinycloud-link)`,
    )
    .option("--no-open", "Do not automatically open the OpenKey approval URL in a browser")
    .option("--download", "Download the pinned tinycloud-node binary if not already installed")
    .option("--no-start", "Write config and service files without starting the node")
    .option("--yes", "Non-interactive mode: accept default setup choices without prompting")
    .action(async (options: SetupCommandOptions, cmd: Command) => {
      try {
        const result = await runSetupWorkflow(options, cmd.optsWithGlobals());
        if (shouldOutputJson()) {
          outputJson(result);
          return;
        }
        process.stdout.write(formatSetupHumanOutput(result));
      } catch (error) {
        return handleError(error);
      }
    });
}
