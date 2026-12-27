import {
  ProfileManager
} from "./chunk-RMUCLOUF.js";
import "./chunk-RV3VTREU.js";
import {
  CLIError,
  cliErrorFromService,
  handleError
} from "./chunk-XTT4UTGB.js";
import {
  CONFIG_DIR,
  ExitCode,
  output
} from "./chunk-3RSXBCGK.js";
import "./chunk-W7NC74ZX.js";

// src/commands/watch.ts
import { dirname, join, resolve } from "path";
import { CLI_NAME } from "@tinycloud/operations/cli-name";
function registerWatchCommand(program) {
  program.command("watch").description("Watch feed responses, Courier metadata events, and credential expiry on a unified stream").addHelpText("after", `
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
`).option("--sources <list>", "Comma-separated watch sources: feed,courier,auth (default: auto-include configured)").option("--agent <token>", "Stable owner-scoped agent token for the feed source").option("--space <name|uri>", "Owner space containing the feed resources", "applications").option("--courier-home <dir>", "Override Courier home directory (default: $COURIER_HOME or ~/.courier)").option("--recipient <id>", "Stable runtime recipient identity used by the watch ledger (default: active profile)").option("--runner <json>", `JSON argv array run once per event, e.g. '["node","handler.js"]' (default: stdout JSONL)`).option("--webhook <url>", "HTTPS webhook URL (or local loopback HTTP) to POST signed envelopes; mutually exclusive with --runner").option("--webhook-secret-file <path>", "UTF-8 owner-only file containing the webhook HMAC signing secret (required with --webhook)").option("--webhook-format <format>", "Webhook signing header format: standard or openbot (default: standard; requires --webhook)").option("--auto-ack", "Record an idempotent acknowledged handling receipt after each feed response is durably delivered").option("--once", "Exit after the first pass across active sources").option("--handoff <path>", "Durable local SQLite watch ledger path (default: profile watch-<recipient>.sqlite)").option("--install-service", "Install and start a background systemd user or launchd service (requires --runner or --webhook)").option("--uninstall-service", "Stop and remove the background service unit/plist without deleting local state").option("--service-status", "Report read-only background service status").option("--dry-run", "Print the service unit/plist and commands without writing files or changing daemons").option("--service-name <name>", "Custom service name (lowercase alphanumeric and hyphens, max 32 chars)").action(async (options, command) => {
    let ledger;
    const abort = new AbortController();
    const stop = () => abort.abort();
    const alive = setInterval(() => {
    }, 6e4);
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
        { parseWatchSources }
      ] = await Promise.all([
        import("@tinycloud/operations/state"),
        import("@tinycloud/sdk-services/feed"),
        import("./runner-4ZFBQSZD.js"),
        import("./space-HFTXQABQ.js"),
        import("./webhook-IVYWVUD4.js"),
        import("./sdk-JFCT7LHC.js"),
        import("./watch-service-IRTSLCAN.js"),
        import("./coordinator-VBHPXH3N.js"),
        import("./delivery-RNQMX5DC.js"),
        import("./ledger-AZCJQNGC.js"),
        import("./auth-SEJ677T2.js"),
        import("./courier-CODS3K4F.js"),
        import("./feed-Q2RMZ3BY.js"),
        import("./types-PN4F77JJ.js")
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
        WATCH_SERVICE_NAMESPACE
      } = watchService;
      const serviceAction = resolveWatchServiceAction({
        installService: options.installService,
        uninstallService: options.uninstallService,
        serviceStatus: options.serviceStatus,
        dryRun: options.dryRun,
        once: options.once,
        runner: options.runner,
        webhook: options.webhook
      });
      const requestedSources = options.sources !== void 0 ? parseWatchSources(String(options.sources)) : void 0;
      if (options.recipient !== void 0 && String(options.recipient).trim() === "") {
        throw new CLIError("INVALID_INPUT", "--recipient must not be empty", ExitCode.USAGE_ERROR);
      }
      const webhook = await resolveFeedWebhookConfig({
        runner: options.runner,
        webhook: options.webhook,
        webhookSecretFile: options.webhookSecretFile,
        webhookFormat: options.webhookFormat
      });
      const runner = options.runner === void 0 ? void 0 : parseFeedRunner(options.runner);
      const globals = command.optsWithGlobals();
      const resolvedProfile = await ProfileManager.resolveContext(globals, { storedSession: "unused" });
      const profileDir = namedProfilePath(resolvedProfile.profile);
      const recipient = assertCleanValue(
        options.recipient !== void 0 ? String(options.recipient).trim() : resolvedProfile.profile,
        "--recipient"
      );
      const handoffPath = resolve(
        options.handoff ?? join(profileDir, `watch-${sanitizeWatchFilenameToken(recipient)}.sqlite`)
      );
      const resolvedCourierHome = options.courierHome !== void 0 ? resolveCourierHomeDir(String(options.courierHome)) : void 0;
      if (serviceAction !== void 0) {
        clearInterval(alive);
        const serviceName = options.serviceName !== void 0 ? validateServiceName(String(options.serviceName)) : defaultWatchServiceName(resolvedProfile.profile, options.recipient ? recipient : void 0);
        const logFile = join(profileDir, `watch-${serviceName}.log`);
        const deliveryMode = webhook !== void 0 ? "webhook" : runner !== void 0 ? "runner" : void 0;
        if (serviceAction === "install") {
          if (!await ProfileManager.profileExists(resolvedProfile.profile)) {
            throw new CLIError(
              "PROFILE_NOT_FOUND",
              `Profile "${resolvedProfile.profile}" is not initialized. Run \`${CLI_NAME} init\` first.`
            );
          }
          if (options.agent !== void 0) {
            const names = feedResourceNames(FEED_PREFIX, String(options.agent));
            if (!names.ok) throw cliErrorFromService(names.error);
          }
          const dummyLedger = {};
          await resolveActiveWatchSources({
            requested: requestedSources,
            sources: [
              createFeedWatchSource({
                profileDir,
                agent: options.agent ? String(options.agent) : void 0,
                ledger: dummyLedger,
                resolveContext: async () => {
                  throw new Error("unreachable during preflight");
                }
              }),
              createCourierWatchSource({ courierHome: resolvedCourierHome ?? void 0 }),
              createAuthWatchSource({ profile: resolvedProfile.profile, ledger: dummyLedger })
            ]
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
            agent: options.agent ? String(options.agent) : void 0,
            space: options.agent ? String(options.space ?? "applications") : void 0,
            courierHome: resolvedCourierHome ?? void 0,
            recipient,
            handoffPath,
            runnerArgv: runner,
            webhookUrl: webhook?.url,
            webhookSecretFile: options.webhookSecretFile ? resolve(String(options.webhookSecretFile)) : void 0,
            webhookFormat: options.webhookFormat ? String(options.webhookFormat) : void 0,
            autoAck: options.autoAck === true
          });
          const result = installWatchService({
            spec: {
              argv,
              cwd: profileDir,
              // tinycloudHomePath() joins ".tinycloud" onto TC_HOME, so pass dirname(CONFIG_DIR).
              env: buildWatchServiceEnv(process.env, dirname(CONFIG_DIR), {
                courierHome: resolvedCourierHome ?? void 0
              }),
              logFile,
              name: serviceName
            },
            profileDir,
            handoffPath,
            deliveryMode,
            dryRun: options.dryRun === true,
            namespace: WATCH_SERVICE_NAMESPACE
          });
          output(
            result,
            () => result.dryRun ? result.plan ?? "" : `Installed service ${result.serviceName} (${result.file}). Logs: ${result.logFile}`
          );
          if (!result.dryRun && result.platform === "linux" && result.lingerEnabled === false) {
            process.stderr.write(`${linuxLingerNotice()}
`);
          }
          if (options.agent !== void 0) {
            const conflict = legacyFeedServiceConflictNotice({
              cliName: CLI_NAME,
              profile: resolvedProfile.profile,
              agent: String(options.agent),
              platform: result.platform
            });
            if (conflict) process.stderr.write(`${conflict}
`);
          }
          return;
        }
        if (serviceAction === "uninstall") {
          const result = uninstallWatchService({
            serviceName,
            handoffPath,
            logFile,
            dryRun: options.dryRun === true,
            namespace: WATCH_SERVICE_NAMESPACE
          });
          output(
            result,
            () => result.dryRun ? result.plan ?? "" : result.removed ? `Removed service ${result.serviceName} (${result.file}). Kept local watch ledger at ${result.handoffPath}.` : `Service ${result.serviceName} was not installed. Kept local watch ledger at ${result.handoffPath}.`
          );
          return;
        }
        const status = getWatchServiceStatus({
          serviceName,
          handoffPath,
          logFile,
          ...deliveryMode ? { deliveryMode } : {},
          namespace: WATCH_SERVICE_NAMESPACE
        });
        output(status, () => [
          `Service: ${status.serviceName} (${status.unit})`,
          `Installed: ${status.installed ? "yes" : "no"} (${status.file})`,
          `Running: ${status.running ? "yes" : "no"} (${status.activeState}${status.pid ? `, pid ${status.pid}` : ""})`,
          `Handoff: ${status.handoffPath}`,
          `Log: ${status.logFile}`,
          ...status.lingerEnabled !== void 0 ? [`Linger: ${status.lingerEnabled === null ? "unknown" : status.lingerEnabled ? "enabled" : "disabled"}`] : []
        ].join("\n"));
        if (status.installed && status.platform === "linux" && status.lingerEnabled === false) {
          process.stderr.write(`${linuxLingerNotice()}
`);
        }
        return;
      }
      const directory = await ProfileManager.ensureProfileDir(resolvedProfile.profile);
      const profileConfig = await ProfileManager.getProfile(resolvedProfile.profile).catch(() => null);
      ledger = await openWatchLedger(handoffPath, {
        profile: resolvedProfile.profile,
        spaceId: profileConfig?.spaceId,
        stopAt: directory
      });
      let cachedNode;
      const getAuthenticatedNode = () => {
        if (!cachedNode) {
          cachedNode = (async () => {
            const ctx = await ProfileManager.resolveContext(globals);
            return ensureAuthenticated(ctx, { preferNewestDelegations: options.agent !== void 0 });
          })();
        }
        return cachedNode;
      };
      let cachedFeedContext;
      const resolveFeedRuntimeContext = () => {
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
              hooks: node.hooks
            };
          })();
        }
        return cachedFeedContext;
      };
      const queryRemoteDelegations = async () => {
        const node = await getAuthenticatedNode();
        const account = node.account;
        if (typeof account?.delegations?.query !== "function") return [];
        const result = await account.delegations.query({ direction: "all" });
        if (Array.isArray(result)) return result;
        if (result && typeof result === "object" && "delegations" in result && Array.isArray(result.delegations)) {
          return result.delegations;
        }
        return [];
      };
      const feedSource = createFeedWatchSource({
        profileDir: directory,
        agent: options.agent ? String(options.agent) : void 0,
        autoAck: options.autoAck === true,
        ledger,
        resolveContext: resolveFeedRuntimeContext
      });
      const courierSource = createCourierWatchSource({
        courierHome: resolvedCourierHome ?? void 0
      });
      const authSource = createAuthWatchSource({
        profile: resolvedProfile.profile,
        ledger,
        queryRemoteDelegations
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
        signal: abort.signal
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
export {
  registerWatchCommand
};
//# sourceMappingURL=watch-JIVJ6RTL.js.map