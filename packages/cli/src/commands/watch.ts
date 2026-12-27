import { Command } from "commander";
import { dirname, join, resolve } from "node:path";
import { CLI_NAME } from "@tinycloud/operations/cli-name";
import type { RemoteDelegationRecord } from "../watch/sources/auth.js";
import type { FeedWatchRuntimeContext } from "../watch/sources/feed.js";
import type { WatchLedger } from "../watch/ledger.js";
import type { WatchSourceName } from "../watch/types.js";
import { CONFIG_DIR, ExitCode } from "../config/constants.js";
import { ProfileManager } from "../config/profiles.js";
import { CLIError, cliErrorFromService, handleError } from "../output/errors.js";
import { output } from "../output/formatter.js";

export function registerWatchCommand(program: Command): void {
  program
    .command("watch")
    .description("Watch feed responses, Courier metadata events, and credential expiry on a unified stream")
    .addHelpText("after", `
Unified profile-level watcher for TinyCloud feed responses, Courier peer/approval metadata,
and local session/delegation expiry alerts. Each source runs inside its own isolated trust
domain ($TC_HOME vs $COURIER_HOME); credentials and grants are never merged across sources.

Without --sources, configured sources for the active profile are auto-included and logged
on stderr (Watching sources: ...). Explicitly naming an unconfigured source via --sources
fails fast with setup guidance.

Events use a versioned JSON envelope (schemaVersion: 1) delivered to stdout JSONL, a
non-shell --runner JSON argv array, or a signed HTTPS/loopback --webhook (--webhook-format
standard|openbot). A durable 0600 SQLite ledger (watch-<recipient>.sqlite) deduplicates
delivery at-most-once using metadata keys only, and non-destructively imports prior
feed-<agent>.sqlite handoffs once on first run.

Auth monitoring is read-only (startup + 15-minute poll) and emits at most three milestones
per credential and expiry (24h expiring_soon, skipped for grants issued with under 24h of
lifetime; 2h expiring_urgent; expired). Milestones go only to the configured sink (stdout,
--runner, or --webhook) with a reauthCommand hint; watch never publishes Feed cards.

--install-service, --uninstall-service, and --service-status manage background systemd user
or launchd supervision (--dry-run prints the unit/plist without writing; stdout-only and
--once installs are refused). This is the recommended background service per profile/agent;
\`${CLI_NAME} feed watch\` remains available as a backwards-compatible single-agent alias, and
an installed feed watch service for the same agent should be uninstalled to avoid double delivery.
`)
    .option("--sources <list>", "Comma-separated watch sources: feed,courier,auth (default: auto-include configured)")
    .option("--agent <token>", "Stable owner-scoped agent token for the feed source")
    .option("--space <name|uri>", "Owner space containing the feed resources", "applications")
    .option("--courier-home <dir>", "Override Courier home directory (default: $COURIER_HOME or ~/.courier)")
    .option("--recipient <id>", "Stable runtime recipient identity used by the watch ledger (default: active profile)")
    .option("--runner <json>", "JSON argv array run once per event, e.g. '[\"node\",\"handler.js\"]' (default: stdout JSONL)")
    .option("--webhook <url>", "HTTPS webhook URL (or local loopback HTTP) to POST signed envelopes; mutually exclusive with --runner")
    .option("--webhook-secret-file <path>", "UTF-8 owner-only file containing the webhook HMAC signing secret (required with --webhook)")
    .option("--webhook-format <format>", "Webhook signing header format: standard or openbot (default: standard; requires --webhook)")
    .option("--auto-ack", "Record an idempotent acknowledged handling receipt after each feed response is durably delivered")
    .option("--once", "Exit after the first pass across active sources")
    .option("--handoff <path>", "Durable local SQLite watch ledger path (default: profile watch-<recipient>.sqlite)")
    .option("--install-service", "Install and start a background systemd user or launchd service (requires --runner or --webhook)")
    .option("--uninstall-service", "Stop and remove the background service unit/plist without deleting local state")
    .option("--service-status", "Report read-only background service status")
    .option("--dry-run", "Print the service unit/plist and commands without writing files or changing daemons")
    .option("--service-name <name>", "Custom service name (lowercase alphanumeric and hyphens, max 32 chars)")
    .action(async (options, command) => {
      let ledger: WatchLedger | undefined;
      const abort = new AbortController();
      const stop = () => abort.abort();
      const alive = setInterval(() => {}, 60_000);
      try {
        const [
          { namedProfilePath },
          { feedResourceNames },
          { parseFeedRunner },
          { resolveFeedSpace },
          { resolveFeedWebhookConfig },
          { ensureAuthenticated },
          watchService,
          { runWatchCoordinator, resolveActiveWatchSources },
          { createWatchSink },
          { openWatchLedger, sanitizeWatchFilenameToken },
          { createAuthWatchSource },
          { createCourierWatchSource, resolveCourierHomeDir },
          { createFeedWatchSource, FEED_PREFIX },
          { parseWatchSources },
        ] = await Promise.all([
          import("@tinycloud/operations/state"),
          import("@tinycloud/sdk-services/feed"),
          import("../feed/runner.js"),
          import("../feed/space.js"),
          import("../feed/webhook.js"),
          import("../lib/sdk.js"),
          import("../lib/watch-service.js"),
          import("../watch/coordinator.js"),
          import("../watch/delivery.js"),
          import("../watch/ledger.js"),
          import("../watch/sources/auth.js"),
          import("../watch/sources/courier.js"),
          import("../watch/sources/feed.js"),
          import("../watch/types.js"),
        ]);
        const {
          assertCleanValue,
          buildUnifiedWatchArgv,
          buildWatchServiceEnv,
          defaultWatchServiceName,
          getWatchServiceStatus,
          installWatchService,
          legacyFeedServiceConflictNotice,
          linuxLingerNotice,
          resolveWatchServiceAction,
          uninstallWatchService,
          validateServiceName,
          WATCH_SERVICE_NAMESPACE,
        } = watchService;
        const serviceAction = resolveWatchServiceAction({
          installService: options.installService,
          uninstallService: options.uninstallService,
          serviceStatus: options.serviceStatus,
          dryRun: options.dryRun,
          once: options.once,
          runner: options.runner,
          webhook: options.webhook,
        });

        const requestedSources: WatchSourceName[] | undefined = options.sources !== undefined
          ? parseWatchSources(String(options.sources))
          : undefined;
        if (options.recipient !== undefined && String(options.recipient).trim() === "") {
          throw new CLIError("INVALID_INPUT", "--recipient must not be empty", ExitCode.USAGE_ERROR);
        }

        const webhook = await resolveFeedWebhookConfig({
          runner: options.runner,
          webhook: options.webhook,
          webhookSecretFile: options.webhookSecretFile,
          webhookFormat: options.webhookFormat,
        });
        const runner = options.runner === undefined ? undefined : parseFeedRunner(options.runner);

        const globals = command.optsWithGlobals();
        const resolvedProfile = await ProfileManager.resolveContext(globals, { storedSession: "unused" });
        const profileDir = namedProfilePath(resolvedProfile.profile);
        const recipient = assertCleanValue(
          options.recipient !== undefined ? String(options.recipient).trim() : resolvedProfile.profile,
          "--recipient",
        );
        const handoffPath = resolve(
          options.handoff ?? join(profileDir, `watch-${sanitizeWatchFilenameToken(recipient)}.sqlite`),
        );
        const resolvedCourierHome = options.courierHome !== undefined
          ? resolveCourierHomeDir(String(options.courierHome))
          : undefined;

        if (serviceAction !== undefined) {
          clearInterval(alive);
          const serviceName = options.serviceName !== undefined
            ? validateServiceName(String(options.serviceName))
            : defaultWatchServiceName(resolvedProfile.profile, options.recipient ? recipient : undefined);
          const logFile = join(profileDir, `watch-${serviceName}.log`);
          const deliveryMode = webhook !== undefined ? "webhook" : runner !== undefined ? "runner" : undefined;

          if (serviceAction === "install") {
            if (!(await ProfileManager.profileExists(resolvedProfile.profile))) {
              throw new CLIError(
                "PROFILE_NOT_FOUND",
                `Profile "${resolvedProfile.profile}" is not initialized. Run \`${CLI_NAME} init\` first.`,
              );
            }
            if (options.agent !== undefined) {
              const names = feedResourceNames(FEED_PREFIX, String(options.agent));
              if (!names.ok) throw cliErrorFromService(names.error);
            }
            // Validate explicit --sources fail-fast before writing any service unit.
            const dummyLedger = {} as WatchLedger;
            await resolveActiveWatchSources({
              requested: requestedSources,
              sources: [
                createFeedWatchSource({
                  profileDir,
                  agent: options.agent ? String(options.agent) : undefined,
                  ledger: dummyLedger,
                  resolveContext: async () => { throw new Error("unreachable during preflight"); },
                }),
                createCourierWatchSource({ courierHome: resolvedCourierHome ?? undefined }),
                createAuthWatchSource({ profile: resolvedProfile.profile, ledger: dummyLedger }),
              ],
            });

            const entryScript = process.argv[1];
            if (!entryScript) {
              throw new CLIError("INVALID_INPUT", "Cannot resolve CLI entrypoint path for service installation", ExitCode.USAGE_ERROR);
            }
            const argv = buildUnifiedWatchArgv({
              execPath: process.execPath,
              entryScript: resolve(entryScript),
              profile: resolvedProfile.profile,
              host: globals.host,
              retry: globals.retry,
              sources: requestedSources,
              agent: options.agent ? String(options.agent) : undefined,
              space: options.agent ? String(options.space ?? "applications") : undefined,
              courierHome: resolvedCourierHome ?? undefined,
              recipient,
              handoffPath,
              runnerArgv: runner,
              webhookUrl: webhook?.url,
              webhookSecretFile: options.webhookSecretFile ? resolve(String(options.webhookSecretFile)) : undefined,
              webhookFormat: options.webhookFormat ? String(options.webhookFormat) : undefined,
              autoAck: options.autoAck === true,
            });
            const result = installWatchService({
              spec: {
                argv,
                cwd: profileDir,
                // tinycloudHomePath() joins ".tinycloud" onto TC_HOME, so pass dirname(CONFIG_DIR).
                env: buildWatchServiceEnv(process.env, dirname(CONFIG_DIR), {
                  courierHome: resolvedCourierHome ?? undefined,
                }),
                logFile,
                name: serviceName,
              },
              profileDir,
              handoffPath,
              deliveryMode: deliveryMode!,
              dryRun: options.dryRun === true,
              namespace: WATCH_SERVICE_NAMESPACE,
            });
            output(result, () =>
              result.dryRun
                ? (result.plan ?? "")
                : `Installed service ${result.serviceName} (${result.file}). Logs: ${result.logFile}`,
            );
            if (!result.dryRun && result.platform === "linux" && result.lingerEnabled === false) {
              process.stderr.write(`${linuxLingerNotice()}\n`);
            }
            if (options.agent !== undefined) {
              const conflict = legacyFeedServiceConflictNotice({
                cliName: CLI_NAME,
                profile: resolvedProfile.profile,
                agent: String(options.agent),
                platform: result.platform,
              });
              if (conflict) process.stderr.write(`${conflict}\n`);
            }
            return;
          }

          if (serviceAction === "uninstall") {
            const result = uninstallWatchService({
              serviceName,
              handoffPath,
              logFile,
              dryRun: options.dryRun === true,
              namespace: WATCH_SERVICE_NAMESPACE,
            });
            output(result, () =>
              result.dryRun
                ? (result.plan ?? "")
                : result.removed
                  ? `Removed service ${result.serviceName} (${result.file}). Kept local watch ledger at ${result.handoffPath}.`
                  : `Service ${result.serviceName} was not installed. Kept local watch ledger at ${result.handoffPath}.`,
            );
            return;
          }

          const status = getWatchServiceStatus({
            serviceName,
            handoffPath,
            logFile,
            ...(deliveryMode ? { deliveryMode } : {}),
            namespace: WATCH_SERVICE_NAMESPACE,
          });
          output(status, () => [
            `Service: ${status.serviceName} (${status.unit})`,
            `Installed: ${status.installed ? "yes" : "no"} (${status.file})`,
            `Running: ${status.running ? "yes" : "no"} (${status.activeState}${status.pid ? `, pid ${status.pid}` : ""})`,
            `Handoff: ${status.handoffPath}`,
            `Log: ${status.logFile}`,
            ...(status.lingerEnabled !== undefined ? [`Linger: ${status.lingerEnabled === null ? "unknown" : status.lingerEnabled ? "enabled" : "disabled"}`] : []),
          ].join("\n"));
          if (status.installed && status.platform === "linux" && status.lingerEnabled === false) {
            process.stderr.write(`${linuxLingerNotice()}\n`);
          }
          return;
        }

        // Runtime watch mode
        const directory = await ProfileManager.ensureProfileDir(resolvedProfile.profile);
        const profileConfig = await ProfileManager.getProfile(resolvedProfile.profile).catch(() => null);
        ledger = await openWatchLedger(handoffPath, {
          profile: resolvedProfile.profile,
          spaceId: profileConfig?.spaceId,
          stopAt: directory,
        });

        let cachedNode: Promise<Awaited<ReturnType<typeof ensureAuthenticated>>> | undefined;
        const getAuthenticatedNode = () => {
          if (!cachedNode) {
            cachedNode = (async () => {
              const ctx = await ProfileManager.resolveContext(globals);
              return ensureAuthenticated(ctx, { preferNewestDelegations: options.agent !== undefined });
            })();
          }
          return cachedNode;
        };

        let cachedFeedContext: Promise<FeedWatchRuntimeContext> | undefined;
        const resolveFeedRuntimeContext = (): Promise<FeedWatchRuntimeContext> => {
          if (!cachedFeedContext) {
            cachedFeedContext = (async () => {
              const node = await getAuthenticatedNode();
              const space = await resolveFeedSpace(node.spaceId, String(options.space ?? "applications"), resolvedProfile.profile);
              if (!space) throw new CLIError("INVALID_INPUT", "Feed requires an explicit owner space", ExitCode.USAGE_ERROR);
              const names = feedResourceNames(FEED_PREFIX, String(options.agent));
              if (!names.ok) throw cliErrorFromService(names.error);
              const sql = node.sqlForSpace(space);
              return {
                space,
                resources: names.data,
                output: sql.db(names.data.outputResource),
                responses: sql.db(names.data.responseResource),
                hooks: node.hooks,
              };
            })();
          }
          return cachedFeedContext;
        };

        const queryRemoteDelegations = async (): Promise<readonly RemoteDelegationRecord[]> => {
          const node = await getAuthenticatedNode();
          const account = (node as unknown as {
            account?: { delegations?: { query?: (opts: { direction: string }) => Promise<unknown> } };
          }).account;
          if (typeof account?.delegations?.query !== "function") return [];
          const result = await account.delegations.query({ direction: "all" });
          if (Array.isArray(result)) return result as RemoteDelegationRecord[];
          if (result && typeof result === "object" && "delegations" in result && Array.isArray((result as { delegations?: unknown }).delegations)) {
            return (result as { delegations: RemoteDelegationRecord[] }).delegations;
          }
          return [];
        };

        const feedSource = createFeedWatchSource({
          profileDir: directory,
          agent: options.agent ? String(options.agent) : undefined,
          autoAck: options.autoAck === true,
          ledger,
          resolveContext: resolveFeedRuntimeContext,
        });
        const courierSource = createCourierWatchSource({
          courierHome: resolvedCourierHome ?? undefined,
        });
        const authSource = createAuthWatchSource({
          profile: resolvedProfile.profile,
          ledger,
          queryRemoteDelegations,
        });

        process.on("SIGINT", stop);
        process.on("SIGTERM", stop);

        const sink = createWatchSink({ webhook, runner });
        await runWatchCoordinator({
          profile: resolvedProfile.profile,
          recipient,
          sources: [feedSource, courierSource, authSource],
          requestedSources,
          ledger,
          sink,
          once: options.once === true,
          signal: abort.signal,
        });
      } catch (error) {
        return handleError(error);
      } finally {
        clearInterval(alive);
        process.off("SIGINT", stop);
        process.off("SIGTERM", stop);
        ledger?.close();
      }
    });
}
