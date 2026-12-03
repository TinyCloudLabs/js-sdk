import { dirname, resolve } from "node:path";
import { CONFIG_DIR } from "../config/constants.js";
import {
  assertAbsoluteCleanPath,
  assertCleanValue,
  buildInstallWatchServicePlan,
  buildUninstallWatchServicePlan,
  buildWatchServiceEnv,
  checkLinuxLinger,
  defaultCommandRunner,
  ensurePrivateLogFile,
  FEED_WATCH_SERVICE_NAMESPACE,
  getWatchServiceStatus,
  installWatchService,
  linuxLingerNotice,
  renderLaunchdPlist,
  renderSystemdUnitFile,
  renderWatchServicePlan,
  resolveExecutableOnPath,
  resolveServicePlatform,
  resolveWatchServiceAction,
  sanitizeServiceName,
  serviceLaunchdLabel,
  serviceSystemdUnit,
  uninstallWatchService,
  validateServiceName,
  type ServiceAction,
  type ServiceCommandRunner,
  type ServicePlatform,
  type WatchServiceActionResult,
  type WatchServiceCommand,
  type WatchServicePlan,
  type WatchServiceSpec,
} from "../lib/watch-service.js";

export type { ServiceAction, ServiceCommandRunner, ServicePlatform };
export type FeedServiceSpec = WatchServiceSpec;
export type FeedServiceCommand = WatchServiceCommand;
export type FeedServicePlan = WatchServicePlan;
export type FeedServiceActionResult = WatchServiceActionResult;

export interface FeedWatchArgvInput {
  readonly execPath: string;
  readonly entryScript: string;
  readonly profile: string;
  readonly host?: string;
  readonly retry?: boolean;
  readonly agent: string;
  readonly space: string;
  readonly recipient: string;
  readonly handoffPath: string;
  readonly runnerArgv?: readonly [string, ...string[]];
  readonly webhookUrl?: string;
  readonly webhookSecretFile?: string;
  readonly webhookFormat?: string;
  readonly autoAck?: boolean;
  readonly pathEnv?: string;
}

export {
  checkLinuxLinger,
  defaultCommandRunner,
  ensurePrivateLogFile,
  linuxLingerNotice,
  resolveExecutableOnPath,
  resolveServicePlatform,
  validateServiceName,
};

export const defaultFeedServiceName = (profile: string, agent: string): string =>
  sanitizeServiceName(profile, agent);

export const resolveFeedServiceAction = resolveWatchServiceAction;
export const feedLaunchdLabel = (name: string): string => serviceLaunchdLabel(name, FEED_WATCH_SERVICE_NAMESPACE);
export const feedSystemdUnit = (name: string): string => serviceSystemdUnit(name, FEED_WATCH_SERVICE_NAMESPACE);
export const launchdPlist = (spec: FeedServiceSpec): string => renderLaunchdPlist(spec, FEED_WATCH_SERVICE_NAMESPACE);
export const systemdUnitFile = (spec: FeedServiceSpec): string => renderSystemdUnitFile(spec, FEED_WATCH_SERVICE_NAMESPACE);
export const renderFeedServicePlan = renderWatchServicePlan;

export function buildFeedServiceEnv(
  env: Readonly<Record<string, string | undefined>> = process.env,
  tcHome: string = dirname(CONFIG_DIR),
): Record<string, string> {
  const out = buildWatchServiceEnv(env, tcHome);
  delete out.COURIER_HOME;
  return out;
}

export function buildFeedWatchArgv(input: FeedWatchArgvInput): string[] {
  const execPath = assertAbsoluteCleanPath(input.execPath, "node executable");
  const entryScript = assertAbsoluteCleanPath(input.entryScript, "CLI entrypoint");
  const handoffPath = assertAbsoluteCleanPath(input.handoffPath, "--handoff path");
  const argv: string[] = [
    execPath,
    entryScript,
    "--profile",
    assertCleanValue(input.profile, "--profile"),
  ];
  if (input.host) {
    argv.push("--host", assertCleanValue(input.host, "--host"));
  }
  if (input.retry === false) {
    argv.push("--no-retry");
  }
  argv.push(
    "feed",
    "watch",
    "--agent",
    assertCleanValue(input.agent, "--agent"),
    "--space",
    assertCleanValue(input.space, "--space"),
    "--recipient",
    assertCleanValue(input.recipient, "--recipient"),
    "--handoff",
    handoffPath,
  );
  if (input.runnerArgv) {
    const [bin, ...rest] = input.runnerArgv;
    const pinned: [string, ...string[]] = [resolveExecutableOnPath(bin, input.pathEnv), ...rest];
    argv.push("--runner", assertCleanValue(JSON.stringify(pinned), "--runner"));
  }
  if (input.webhookUrl) {
    argv.push("--webhook", assertCleanValue(input.webhookUrl, "--webhook"));
    if (input.webhookSecretFile) {
      argv.push("--webhook-secret-file", assertAbsoluteCleanPath(resolve(input.webhookSecretFile), "--webhook-secret-file"));
    }
    if (input.webhookFormat) {
      argv.push("--webhook-format", assertCleanValue(input.webhookFormat, "--webhook-format"));
    }
  }
  if (input.autoAck) {
    argv.push("--auto-ack");
  }
  return argv;
}

export function buildInstallServicePlan(options: {
  readonly platform: ServicePlatform;
  readonly spec: FeedServiceSpec;
  readonly handoffPath: string;
  readonly home?: string;
  readonly uid?: number;
}): FeedServicePlan {
  return buildInstallWatchServicePlan({ ...options, namespace: FEED_WATCH_SERVICE_NAMESPACE });
}

export function buildUninstallServicePlan(options: {
  readonly platform: ServicePlatform;
  readonly serviceName: string;
  readonly handoffPath: string;
  readonly home?: string;
  readonly uid?: number;
}): FeedServicePlan {
  return buildUninstallWatchServicePlan({ ...options, namespace: FEED_WATCH_SERVICE_NAMESPACE });
}

export function installFeedWatchService(options: {
  readonly spec: FeedServiceSpec;
  readonly profileDir: string;
  readonly handoffPath: string;
  readonly deliveryMode: "webhook" | "runner";
  readonly platform?: ServicePlatform;
  readonly home?: string;
  readonly uid?: number;
  readonly dryRun?: boolean;
  readonly run?: ServiceCommandRunner;
  readonly checkLinger?: () => boolean | null;
}): FeedServiceActionResult {
  return installWatchService({ ...options, namespace: FEED_WATCH_SERVICE_NAMESPACE });
}

export function uninstallFeedWatchService(options: {
  readonly serviceName: string;
  readonly handoffPath: string;
  readonly logFile: string;
  readonly platform?: ServicePlatform;
  readonly home?: string;
  readonly uid?: number;
  readonly dryRun?: boolean;
  readonly run?: ServiceCommandRunner;
}): FeedServiceActionResult {
  return uninstallWatchService({ ...options, namespace: FEED_WATCH_SERVICE_NAMESPACE });
}

export function getFeedWatchServiceStatus(options: {
  readonly serviceName: string;
  readonly handoffPath: string;
  readonly logFile: string;
  readonly deliveryMode?: "webhook" | "runner";
  readonly platform?: ServicePlatform;
  readonly home?: string;
  readonly uid?: number;
  readonly run?: ServiceCommandRunner;
  readonly checkLinger?: () => boolean | null;
}): FeedServiceActionResult {
  return getWatchServiceStatus({ ...options, namespace: FEED_WATCH_SERVICE_NAMESPACE });
}
