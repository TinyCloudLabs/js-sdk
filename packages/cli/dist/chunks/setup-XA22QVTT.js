import {
  publishSpacesToRegistry
} from "./chunk-BTGBVHJF.js";
import {
  NODE_SERVICE_DEFAULT_HOST,
  NODE_SERVICE_DEFAULT_PORT,
  enableRemoteAccess,
  ensureLocalNodeDirs,
  ensureNodeSecretEnv,
  fetchNodeBinary,
  findNodeBinary,
  installLocalNodeService,
  loadNodeRelease,
  readLocalNodeState,
  resolveLocalNodePaths,
  resolveNodeTarget,
  validateLocalPort,
  waitForNodeReady,
  writeLocalNodeState,
  writeNodeConfig
} from "./chunk-I4WBR73U.js";
import "./chunk-LUWLI6RU.js";
import "./chunk-HZQOPFYJ.js";
import "./chunk-QM6N4F2M.js";
import "./chunk-HSFUJ7DM.js";
import "./chunk-DPEB6NTC.js";
import "./chunk-CW7E22B3.js";
import "./chunk-ZCNPPHH7.js";
import "./chunk-TG5UCNGZ.js";
import {
  ProfileManager,
  resolveProfilePosture
} from "./chunk-FR4VQNIF.js";
import {
  CLIError,
  handleError
} from "./chunk-CGKZ3QXJ.js";
import {
  DEFAULT_CHAIN_ID,
  DEFAULT_PROFILE,
  ExitCode,
  formatField,
  outputJson,
  shouldOutputJson,
  theme
} from "./chunk-QMWSDNPC.js";
import "./chunk-W7NC74ZX.js";

// src/commands/setup.ts
import { createInterface } from "readline/promises";
async function defaultPromptYesNo(question, defaultYes) {
  const rl = createInterface({ input: process.stdin, output: process.stderr });
  try {
    const answer = (await rl.question(question)).trim().toLowerCase();
    if (answer === "") return defaultYes;
    return answer === "y" || answer === "yes";
  } finally {
    rl.close();
  }
}
function parseSetupSpaces(raw) {
  const parts = (raw ?? "default,applications").split(",").map((s) => s.trim()).filter(Boolean);
  if (parts.length === 0) {
    throw new CLIError("INVALID_INPUT", "--spaces must list at least one space name.", ExitCode.USAGE_ERROR);
  }
  return parts;
}
async function runSetupWorkflow(options, globalOpts, deps = {}) {
  const port = options.port !== void 0 ? validateLocalPort(Number.parseInt(options.port, 10)) : NODE_SERVICE_DEFAULT_PORT;
  const host = NODE_SERVICE_DEFAULT_HOST;
  const url = `http://${host}:${port}`;
  const startNode = options.start !== false;
  const interactive = Boolean(process.stdin.isTTY && process.stderr.isTTY && !shouldOutputJson() && !options.yes);
  const promptYesNo = deps.promptYesNo ?? defaultPromptYesNo;
  const remoteOption = (options.remote ?? "none").trim().toLowerCase();
  if (remoteOption !== "none" && remoteOption !== "tailscale" && remoteOption !== "cloudflare") {
    throw new CLIError("INVALID_INPUT", `Invalid --remote value "${remoteOption}". Use none, tailscale, or cloudflare.`, ExitCode.USAGE_ERROR);
  }
  const paths = resolveLocalNodePaths({
    homeDir: deps.serviceDeps?.homeDir,
    dataDir: options.dataDir
  });
  let found = findNodeBinary({
    explicitPath: options.nodeBin,
    paths,
    homeDir: deps.serviceDeps?.homeDir
  });
  let downloadedBinary = false;
  if (!found) {
    let shouldDownload = options.download === true || options.download !== false && options.yes === true;
    if (!shouldDownload && options.download !== false && interactive) {
      shouldDownload = await promptYesNo(
        `tinycloud-node binary was not found locally. Download verified release into ${paths.installedBinary}? [Y/n] `,
        true
      );
    }
    if (!shouldDownload) {
      throw new CLIError(
        "NODE_BINARY_NOT_FOUND",
        "Could not find a `tinycloud-node` binary on PATH or standard install locations.",
        ExitCode.NOT_FOUND,
        {
          hint: "Re-run `tinycloud setup --download`, install via Homebrew (`brew install tinycloudlabs/tap/tinycloud-node`), or pass `--node-bin <path>`."
        }
      );
    }
    const target = resolveNodeTarget();
    if (!target) {
      throw new CLIError(
        "UNSUPPORTED_PLATFORM",
        `No prebuilt tinycloud-node release exists for ${process.platform}/${process.arch}. Build from source and pass --node-bin <path>.`,
        ExitCode.ERROR
      );
    }
    const release = loadNodeRelease();
    const fetchImpl = deps.fetchNodeImpl ?? fetchNodeBinary;
    await fetchImpl({ artifact: release.targets[target], destination: paths.installedBinary });
    downloadedBinary = true;
    found = { path: paths.installedBinary, source: "installed" };
  }
  ensureLocalNodeDirs(paths);
  const envResult = ensureNodeSecretEnv(paths.envFile, { stopAt: paths.root });
  writeNodeConfig(paths.configFile, { host, port, dataDir: paths.dataDir, stopAt: paths.root });
  const serviceResult = await installLocalNodeService({
    paths,
    binaryPath: found.path,
    port,
    start: startNode,
    deps: deps.serviceDeps
  });
  let nodeDid = serviceResult.nodeDid ?? null;
  let nodeVersion = null;
  if (startNode) {
    const waitFn = deps.waitReadyImpl ?? waitForNodeReady;
    const ready = await waitFn(url, {
      timeoutMs: 15e3,
      ...serviceResult.serviceManager === "detached-pid" ? {
        pid: serviceResult.pid,
        isPidAlive: deps.serviceDeps?.isPidAlive,
        stderrLog: paths.stderrLog,
        envFile: paths.envFile
      } : {}
    });
    nodeDid = ready.nodeId;
    nodeVersion = ready.version ?? null;
  }
  const prevState = readLocalNodeState(paths.stateFile);
  const updatedState = {
    version: 1,
    binaryPath: found.path,
    host,
    port,
    url,
    dataDir: paths.dataDir,
    configFile: paths.configFile,
    envFile: paths.envFile,
    ...nodeDid ? { nodeDid } : prevState?.nodeDid ? { nodeDid: prevState.nodeDid } : {},
    // The release is recorded only as the node started here reports it; `--no-start` records none.
    ...nodeVersion ? { nodeVersion } : {},
    serviceManager: serviceResult.serviceManager,
    serviceUnit: serviceResult.serviceUnit,
    serviceFile: serviceResult.serviceFile,
    updatedAt: (/* @__PURE__ */ new Date()).toISOString(),
    ...prevState?.remote !== void 0 ? { remote: prevState.remote } : {}
  };
  writeLocalNodeState(paths.stateFile, updatedState);
  let makeDefault;
  if (typeof options.default === "boolean") {
    makeDefault = options.default;
  } else if (interactive) {
    makeDefault = await promptYesNo(
      `Make this local node (${url}) your default TinyCloud node? [Y/n] `,
      true
    );
  } else {
    makeDefault = options.yes === true;
  }
  const globalConfig = await ProfileManager.getConfig();
  const profileName = (typeof globalOpts.profile === "string" ? globalOpts.profile : void 0) ?? process.env.TC_PROFILE ?? globalConfig.defaultProfile ?? DEFAULT_PROFILE;
  let canSignRegistry = false;
  if (makeDefault) {
    await ProfileManager.ensureConfigDir();
    if (await ProfileManager.profileExists(profileName)) {
      const updated = await ProfileManager.updateProfile(profileName, (profile) => ({
        ...profile,
        host: url,
        localNodeUrl: url,
        autoDiscoverLocalNode: true,
        ...nodeDid ? {
          expectedNodeDid: nodeDid,
          pinnedLocalNodeDids: { ...profile.pinnedLocalNodeDids, [url]: nodeDid }
        } : {}
      }));
      canSignRegistry = resolveProfilePosture(updated) === "local-owner-key" && updated.authMethod === "local" && Boolean(updated.privateKey) && !updated.authSignedOut;
    } else {
      await ProfileManager.setProfile(profileName, {
        name: profileName,
        host: url,
        chainId: DEFAULT_CHAIN_ID,
        spaceName: "default",
        did: "",
        createdAt: (/* @__PURE__ */ new Date()).toISOString(),
        localNodeUrl: url,
        autoDiscoverLocalNode: true,
        ...nodeDid ? {
          expectedNodeDid: nodeDid,
          pinnedLocalNodeDids: { [url]: nodeDid }
        } : {}
      });
      if (profileName === DEFAULT_PROFILE || !await ProfileManager.profileExists(globalConfig.defaultProfile)) {
        await ProfileManager.setConfig({ ...globalConfig, defaultProfile: profileName });
      }
    }
  } else if (await ProfileManager.profileExists(profileName)) {
    const existing = await ProfileManager.getProfile(profileName);
    canSignRegistry = resolveProfilePosture(existing) === "local-owner-key" && existing.authMethod === "local" && Boolean(existing.privateKey) && !existing.authSignedOut;
  }
  const spaces = parseSetupSpaces(options.spaces);
  let registryPublished = false;
  let registrySkippedReason;
  let wantsPublish = options.publishRegistry === true;
  if (options.publishRegistry === void 0 && makeDefault && canSignRegistry && interactive) {
    wantsPublish = await promptYesNo(
      `Publish spaces (${spaces.join(", ")}) for this local node to your TinyCloud location registry? [y/N] `,
      false
    );
  }
  if (wantsPublish) {
    if (!startNode) {
      throw new CLIError(
        "NODE_NOT_RUNNING",
        "Cannot publish to the location registry while --no-start is set because the registry checks `/info` on the running node.",
        ExitCode.ERROR
      );
    }
    const publishFn = deps.publishRegistryImpl ?? publishSpacesToRegistry;
    await publishFn({
      globalOpts: { ...globalOpts, profile: profileName },
      spaces,
      serverUrl: url,
      yes: options.yes === true
    });
    registryPublished = true;
  } else if (options.publishRegistry === false) {
    registrySkippedReason = "disabled-by-flag";
  } else {
    registrySkippedReason = canSignRegistry ? "not-requested" : "no-local-owner-key";
  }
  let remoteResult = null;
  if (remoteOption !== "none") {
    const remoteFn = deps.enableRemoteImpl ?? enableRemoteAccess;
    remoteResult = await remoteFn({
      provider: remoteOption,
      port,
      tunnelName: options.tunnelName,
      hostname: options.hostname,
      paths
    });
  }
  const latestServiceStatus = {
    serviceManager: serviceResult.serviceManager,
    serviceUnit: serviceResult.serviceUnit,
    serviceFile: serviceResult.serviceFile,
    systemdUnitWritten: serviceResult.systemdUnitWritten,
    launchdPlistWritten: serviceResult.launchdPlistWritten,
    running: startNode,
    ...serviceResult.lingerNotice ? { lingerNotice: serviceResult.lingerNotice } : {},
    ...serviceResult.serviceNotice ? { serviceNotice: serviceResult.serviceNotice } : {}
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
    ...registrySkippedReason ? { registrySkippedReason } : {},
    remote: remoteResult,
    ...latestServiceStatus,
    ...!makeDefault ? { defaultHint: `To make this your default node later, run: tinycloud setup --default --node-bin ${found.path}` } : {}
  };
}
function registerSetupCommand(program) {
  program.command("setup").description("Set up and start a local TinyCloud personal node with zero manual configuration").option("--node-bin <path>", "Path to tinycloud-node binary").option("--port <port>", `Loopback port to bind on 127.0.0.1 (default: ${NODE_SERVICE_DEFAULT_PORT})`).option("--data-dir <path>", "Node data directory (default: ~/.tinycloud/node/data)").option("--default", "Make this local node your default TinyCloud node (writes DID pin)").option("--no-default", "Do not modify your active profile host or default-node settings").option("--publish-registry", "Publish this local node to the TinyCloud location registry").option("--no-publish-registry", "Skip location registry publication").option("--spaces <list>", "Comma-separated spaces to publish (default: default,applications)").option("--remote <provider>", "Configure private remote reachability: none | tailscale | cloudflare", "none").option("--tunnel-name <name>", "Cloudflare named tunnel (with --remote cloudflare)").option("--hostname <host>", "Hostname for named Cloudflare tunnel").option("--download", "Download the pinned tinycloud-node binary if not already installed (the default with --yes)").option("--no-download", "Never download tinycloud-node; use a binary already installed or --node-bin").option("--no-start", "Write config and service files without starting the node").option("--yes", "Non-interactive mode: accept default setup choices without prompting").action(async (options, cmd) => {
    try {
      const result = await runSetupWorkflow(options, cmd.optsWithGlobals());
      if (shouldOutputJson()) {
        outputJson(result);
        return;
      }
      process.stdout.write(theme.success("\u2713 Local TinyCloud node configured") + "\n");
      process.stdout.write(formatField("URL", String(result.url)) + "\n");
      process.stdout.write(formatField("Binary", String(result.binaryPath)) + "\n");
      process.stdout.write(formatField("Service Manager", String(result.serviceManager)) + "\n");
      process.stdout.write(formatField("Node DID", result.nodeDid ? String(result.nodeDid) : "pending start") + "\n");
      process.stdout.write(formatField("Default Profile", `${String(result.profile)} (${result.madeDefault ? "updated & DID-pinned" : "unchanged"})`) + "\n");
      if (result.registryPublished) {
        process.stdout.write(formatField("Location Registry", "published") + "\n");
      }
      if (result.remote && typeof result.remote === "object") {
        const remote = result.remote;
        process.stdout.write(formatField("Remote Access", `${remote.provider} -> ${remote.url}`) + "\n");
      }
      if (typeof result.lingerNotice === "string") {
        process.stdout.write(`
${theme.warn(result.lingerNotice)}
`);
      }
      if (typeof result.serviceNotice === "string") {
        process.stdout.write(`
${theme.warn(result.serviceNotice)}
`);
      }
      if (typeof result.defaultHint === "string") {
        process.stdout.write(`
${theme.muted(result.defaultHint)}
`);
      }
    } catch (error) {
      return handleError(error);
    }
  });
}
export {
  parseSetupSpaces,
  registerSetupCommand,
  runSetupWorkflow
};
//# sourceMappingURL=setup-XA22QVTT.js.map