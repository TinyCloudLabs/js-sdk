import { createInterface } from "node:readline/promises";
import { Command } from "commander";
import { ProfileManager } from "../config/profiles.js";
import { DEFAULT_CHAIN_ID, DEFAULT_PROFILE, ExitCode } from "../config/constants.js";
import { resolveProfilePosture } from "../config/types.js";
import { CLIError, handleError } from "../output/errors.js";
import { formatField, outputJson, shouldOutputJson } from "../output/formatter.js";
import { theme } from "../output/theme.js";
import { ensureLocalNodeDirs, resolveLocalNodePaths, validateLocalPort, waitForNodeReady } from "../lib/local-node.js";
import {
  getServiceStatus,
  installService,
  nodeLocalUrl,
  startService,
  type NodeControlOptions,
  type NodeExec,
} from "../lib/node-control.js";
import type { fetchNodeBinary } from "../lib/node-fetch.js";
import { ensureNodeBinary } from "../lib/node-install.js";
import { NODE_SERVICE_DEFAULT_PORT } from "../lib/node-release.js";
import { enableRemoteAccess, normalizeRemoteProvider, type RemoteProvider, type RemoteStatusResult } from "../lib/node-remote.js";
import { publishSpacesToRegistry } from "./registry-publish.js";

export interface SetupCommandOptions {
  readonly nodeBin?: string;
  readonly port?: string;
  readonly default?: boolean;
  readonly publishRegistry?: boolean;
  readonly spaces?: string;
  readonly remote?: string;
  readonly tunnelName?: string;
  readonly hostname?: string;
  readonly linkName?: string;
  readonly linkServiceUrl?: string;
  readonly linkBind?: string;
  readonly download?: boolean;
  readonly start?: boolean;
  readonly yes?: boolean;
}

export interface RunSetupDeps {
  /** OS home for the CLI-side `~/.tinycloud/node` paths. */
  readonly homeDir?: string;
  /** Environment passed (scrubbed) to `tinycloud-node`. */
  readonly env?: Readonly<Record<string, string | undefined>>;
  /** Runner for `tinycloud-node` invocations. */
  readonly nodeExec?: NodeExec;
  readonly promptYesNo?: (question: string, defaultYes: boolean) => Promise<boolean>;
  readonly fetchNodeImpl?: typeof fetchNodeBinary;
  readonly readNodeVersion?: (binary: string) => string | null;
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
  const requestedPort = options.port !== undefined
    ? validateLocalPort(Number.parseInt(options.port, 10))
    : undefined;
  const startNode = options.start !== false;
  const interactive = Boolean(process.stdin.isTTY && process.stderr.isTTY && !shouldOutputJson() && !options.yes);
  const promptYesNo = deps.promptYesNo ?? defaultPromptYesNo;

  const rawRemoteOption = (options.remote ?? "none").trim().toLowerCase();
  const remoteOption: "none" | RemoteProvider =
    rawRemoteOption === "none" ? "none" : normalizeRemoteProvider(rawRemoteOption);
  if (remoteOption !== "none" && !startNode) {
    throw new CLIError(
      "INVALID_INPUT",
      "--remote needs the node running; drop --no-start or configure remote access later with `tinycloud node remote enable`.",
      ExitCode.USAGE_ERROR,
    );
  }
  if (options.publishRegistry === true && !startNode) {
    throw new CLIError(
      "INVALID_INPUT",
      "--publish-registry needs the node running because the registry checks `/info`; drop --no-start.",
      ExitCode.USAGE_ERROR,
    );
  }

  const paths = resolveLocalNodePaths({ homeDir: deps.homeDir });
  ensureLocalNodeDirs(paths);

  // 1. Locate (or download / refresh the CLI-installed copy of) tinycloud-node.
  const binary = await ensureNodeBinary({
    paths,
    nodeBin: options.nodeBin,
    download: options.download,
    prompt: interactive ? (question) => promptYesNo(question, true) : undefined,
    env: deps.env,
    fetchNodeImpl: deps.fetchNodeImpl,
    readVersion: deps.readNodeVersion,
  });
  const ctl: NodeControlOptions = { binary: binary.path, env: deps.env, exec: deps.nodeExec };

  // 2. The node installs its own OS service, config, data dir and key backend.
  let status = installService({ ...ctl, port: requestedPort });

  // 3. Start and wait for /healthz + /info.
  let nodeDid: string | null = status.nodeDid;
  let nodeVersion: string | null = status.version;
  if (startNode) {
    status = startService(ctl);
    const waitFn = deps.waitReadyImpl ?? waitForNodeReady;
    const ready = await waitFn(nodeLocalUrl(status), { timeoutMs: 30_000 });
    nodeDid = ready.nodeId;
    nodeVersion = ready.version ?? nodeVersion;
    status = getServiceStatus(ctl);
  }
  const port = status.publicApi.port;
  const url = nodeLocalUrl(status);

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
      nodeBin: binary.path,
      paths,
      deps: { nodeBin: binary.path, env: deps.env, nodeExec: deps.nodeExec },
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
  if (options.publishRegistry === undefined && startNode && makeDefault && canSignRegistry && interactive) {
    wantsPublish = await promptYesNo(
      `Publish spaces (${spaces.join(", ")}) for this local node to your TinyCloud location registry? [y/N] `,
      false,
    );
  }
  if (wantsPublish) {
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
  } else if (!startNode) {
    registrySkippedReason = "node-not-started";
  } else {
    registrySkippedReason = canSignRegistry ? "not-requested" : "no-local-owner-key";
  }

  return {
    configured: true,
    binaryPath: binary.path,
    binarySource: binary.source,
    url,
    port,
    configPath: status.configPath,
    dataPath: status.dataPath,
    keyBackend: status.keyBackend,
    serviceManager: status.manager,
    serviceState: status.state,
    enabledAtLogin: status.enabledAtLogin,
    nodeDid,
    nodeVersion,
    profile: profileName,
    madeDefault: makeDefault,
    registryPublished,
    ...(registrySkippedReason ? { registrySkippedReason } : {}),
    remote: remoteResult,
    ...(!makeDefault ? { defaultHint: "To make this your default node later, run: tinycloud setup --default" } : {}),
  };
}

export function registerSetupCommand(program: Command): void {
  program
    .command("setup")
    .description("Set up and start a local TinyCloud personal node with zero manual configuration")
    .option("--node-bin <path>", "Path to tinycloud-node binary")
    .option("--port <port>", `Loopback port to bind on 127.0.0.1 (default: ${NODE_SERVICE_DEFAULT_PORT})`)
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
    .option("--download", "Download the pinned tinycloud-node release when none is installed (refreshes a previous download)")
    .option("--no-start", "Install the node service without starting it")
    .option("--yes", "Non-interactive mode: accept default setup choices without prompting")
    .action(async (options: SetupCommandOptions, cmd: Command) => {
      try {
        const result = await runSetupWorkflow(options, cmd.optsWithGlobals());
        if (shouldOutputJson()) {
          outputJson(result);
          return;
        }
        process.stdout.write(theme.success("✓ Local TinyCloud node configured") + "\n");
        process.stdout.write(formatField("URL", String(result.url)) + "\n");
        process.stdout.write(formatField("Binary", String(result.binaryPath)) + "\n");
        process.stdout.write(formatField("Service Manager", String(result.serviceManager)) + "\n");
        process.stdout.write(formatField("Data", String(result.dataPath)) + "\n");
        if (result.keyBackend) process.stdout.write(formatField("Key Storage", String(result.keyBackend)) + "\n");
        process.stdout.write(formatField("Node DID", result.nodeDid ? String(result.nodeDid) : "pending start") + "\n");
        process.stdout.write(formatField("Default Profile", `${String(result.profile)} (${result.madeDefault ? "updated & DID-pinned" : "unchanged"})`) + "\n");
        if (result.registryPublished) {
          process.stdout.write(formatField("Location Registry", "published") + "\n");
        }
        if (result.remote && typeof result.remote === "object") {
          const remote = result.remote as RemoteStatusResult;
          process.stdout.write(formatField("Remote Access", `${remote.provider} -> ${remote.url}`) + "\n");
        }
        process.stdout.write(`\n${theme.muted("Back up your node key: tinycloud node key backup")}\n`);
        if (typeof result.defaultHint === "string") {
          process.stdout.write(`\n${theme.muted(result.defaultHint)}\n`);
        }
      } catch (error) {
        return handleError(error);
      }
    });
}
