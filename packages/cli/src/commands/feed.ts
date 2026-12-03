import { Command } from "commander";
import { readFile } from "node:fs/promises";
import { dirname, join, resolve } from "node:path";
import { parseSpaceUri } from "@tinycloud/sdk-core";
import { namedProfilePath } from "@tinycloud/operations/state";
import {
  appendFeedMessage, appendFeedResponse, feedCardSchema, feedHandlingSchema, feedResourceNames, feedResponsePayloadSchema,
  getFeedCardState, initializeFeedDatabases, listFeedCards, listFeedResponses,
  listenFeedResponses, newFeedMessageSchema, newFeedResponseSchema, publishFeedCard, readFeedCardMd, readFeedResponsePayload, recordFeedHandling, resolveFeedCard,
} from "@tinycloud/sdk-services/feed";
import type { Result } from "@tinycloud/sdk-services";
import type { FeedResponse, FeedResponsePayload, FeedSource, NewFeedMessage, NewFeedResponse } from "@tinycloud/sdk-services/feed";
import { CONFIG_DIR, ExitCode } from "../config/constants.js";
import { ProfileManager } from "../config/profiles.js";
import { ensureAuthenticated } from "../lib/sdk.js";
import { resolveFeedSpace } from "../feed/space.js";
import { parseExpiry } from "../lib/duration.js";
import { output, outputJson } from "../output/formatter.js";
import { CLIError, cliErrorFromService, handleError, isServiceErrorLike } from "../output/errors.js";
import { openFeedHandoff } from "../feed/local.js";
import type { LocalFeedHandoff } from "../feed/local.js";
import { parseFeedRunner, printFeedResponse, runFeedRunner } from "../feed/runner.js";
import { wrapDeliverWithAutoAck } from "../feed/auto-ack.js";
import {
  buildFeedServiceEnv,
  buildFeedWatchArgv,
  defaultFeedServiceName,
  getFeedWatchServiceStatus,
  installFeedWatchService,
  linuxLingerNotice,
  resolveFeedServiceAction,
  uninstallFeedWatchService,
  validateServiceName,
} from "../feed/service.js";
import { parseWatchTimeoutMs } from "../lib/watch-service.js";
import { deliverFeedWebhook, resolveFeedWebhookConfig } from "../feed/webhook.js";
import { connectFeedAgent, feedAgentPermissions, FEED_PREFIX, FEED_REGISTRY } from "../feed/connection.js";
import { disconnectFeedAgent } from "../feed/disconnect.js";
import { revokeIssuedDelegation } from "./delegation.js";
import { exportFeedRawSnapshot } from "../feed/export.js";
import { importFeedPreparedBundle } from "../feed/import.js";
import { CARD_MD_RESOURCE, DEFAULT_CARD_MD, cardMdChangedText, cardMdOrDefaultForPublish, copyCardMdToAgent, markDefault, rememberCardMdVersion } from "../feed/card-md.js";

function value<T>(result: Result<T>): T {
  if (!result.ok) throw cliErrorFromService(result.error);
  return result.data;
}

async function context(command: Command) {
  const opts = command.optsWithGlobals();
  const profile = await ProfileManager.resolveContext(opts);
  const node = await ensureAuthenticated(profile);
  const space = await resolveFeedSpace(node.spaceId, opts.space ?? "applications", profile.profile);
  if (!space) throw new Error("Feed requires an explicit owner space");
  const resources = value(feedResourceNames(FEED_PREFIX, opts.agent));
  const sql = node.sqlForSpace(space);
  return {
    profile, node, space, resources, sql,
    output: sql.db(resources.outputResource), responses: sql.db(resources.responseResource),
  };
}

function agentOptions(command: Command): Command {
  return command.requiredOption("--agent <token>", "Stable owner-scoped agent token")
    .option("--space <name|uri>", "Owner space containing the feed resources", "applications");
}

async function readPrivatePayload(file: string | undefined): Promise<FeedResponsePayload | undefined> {
  if (file === undefined) return undefined;
  try {
    const parsed = feedResponsePayloadSchema.safeParse(JSON.parse(await readFile(file, "utf8")));
    if (!parsed.success) throw new Error("Invalid payload envelope");
    return parsed.data;
  } catch {
    // JSON parser snippets and nested validation/IO causes can contain private data.
    throw new Error("Could not read a valid private feed response payload file");
  }
}

export function registerFeedCommand(program: Command): void {
  const feed = program.command("feed").description("SQLite agent cards, owner responses and durable runtime handoff")
    .addHelpText("after", `
Owner connection provisions separate output and response databases and activates one
bundled delegation. Agent labels and tokens select resources, never confer authority.
TinyCloud One's owner grant uses ${FEED_PREFIX}/ (trailing slash namespace); agent grants
name exact output, response and response-hook resources. No agent schema or response write.

publish/respond/message/handling read JSON files carrying full card/revision/issuance
and response IDs. Retain the same response ID when retrying a saved answer or message.
Messages never answer cards; saving an answer is not acknowledgement or completion.

watch requires Bun or Node.js 22.13+ (built-in SQLite). It subscribes to response hooks,
reconnects on its own, and keeps a durable per-recipient ledger, so a restart delivers only
responses that recipient has not had. Without --runner or --webhook it prints each response
header as one JSON line on stdout. --runner is a JSON argv array, never a shell command; the
runner receives allowlisted response-header JSON on stdin and must exit zero only after durable
acceptance. --webhook POSTs a signed JSON envelope to an HTTPS URL (or local loopback HTTP)
using the secret in --webhook-secret-file (--webhook-format standard|openbot, default standard);
redirects are rejected and only HTTP 2xx confirms delivery. --auto-ack records an idempotent
acknowledged handling receipt only after delivery confirms. --install-service, --uninstall-service,
and --service-status manage background systemd user or launchd supervision (--dry-run prints
the unit or plist without writing; stdout-only installs are refused). --once waits for and exits
after the first batch it hands off, to wake a runtime whose tools return when a command exits.
--once --no-wait runs one catch-up pass over unread responses and exits, even when none are
pending. --timeout <duration> (0, 30s, 5m, 1h; at most 24h) stops waiting after that long and
exits 0 when no response arrived; a delivery already started still finishes. Uncertain delivery
remains unconfirmed and is never automatically repeated; with --once it exits non-zero
(DELIVERY_UNCONFIRMED). Renewal and periodic
reconciliation keep catching up after disconnects or stalls with bounded retry backoff; hook
notifications are wakeups, not replay or execution proof. stdout lines carry the owner's response
content, as sensitive as the runner's stdin: never pipe them into shared logs.
Private typed payloads are saved atomically with respond/message --payload-file and read
explicitly with feed payload. Default notifications include metadata, never payload data.

card-md prints the owner's card.md: {text, version, updatedAt}. When the owner hasn't set one it
prints the default instead, as {text, version, default: true}.
publish and watch print the text once on stderr when its version differs from the last
one this profile saw for the agent. publish also adds cardMd {version} to its JSON each time,
with default: true while it is the default.
An agent connected before card.md existed reads it with the same grant.

export captures an owner-only raw KV snapshot to an unused private file. Source space,
slash prefix and output are explicit; source get/sync grants are separate from feed SQL.
`);

  feed.command("export").description("Owner: export lossless raw source bytes without classification or restore")
    .requiredOption("--source-space <uri>", "Explicit full tinycloud:... source-space URI")
    .requiredOption("--prefix <prefix/>", "Explicit full space-relative source namespace ending in /")
    .requiredOption("--out <file>", "Unused owner-only raw snapshot output file; never stdout or an implicit overwrite")
    .option("--sidecars <file>", "Explicit JSON array of sourceKey/sourceArea/path sidecar records")
    .action(async (options, command) => {
      try {
        const profile = await ProfileManager.resolveContext(command.optsWithGlobals());
        const node = await ensureAuthenticated(profile);
        const receipt = await exportFeedRawSnapshot({
          kv: node.kvForSpace(options.sourceSpace), sourceSpace: options.sourceSpace,
          prefix: options.prefix, outFile: options.out, sidecarsFile: options.sidecars,
        });
        outputJson(receipt);
      } catch (error) { return handleError(error); }
    });

  feed.command("import").description("Owner: restore a prepared FORMAT1 bundle and retain its private source archive")
    .requiredOption("--space <uri>", "Explicit full tinycloud:... target-space URI; no primary-space inference")
    .requiredOption("--file <file>", "Owner-only prepared FORMAT1 JSON bundle")
    .action(async (options: { space: string; file: string }, command: Command) => {
      try {
        if (!options.space.startsWith("tinycloud:") || !parseSpaceUri(options.space)?.owner) {
          throw cliErrorFromService({ code: "INVALID_INPUT", message: "Feed import requires an explicit full target-space URI" });
        }
        let bundle: unknown;
        try {
          bundle = JSON.parse(new TextDecoder("utf-8", { fatal: true }).decode(await readFile(options.file)));
        } catch {
          throw cliErrorFromService({ code: "INVALID_INPUT", message: "Could not read a valid prepared feed bundle file" });
        }
        const profile = await ProfileManager.resolveContext(command.optsWithGlobals());
        const node = await ensureAuthenticated(profile);
        outputJson(await importFeedPreparedBundle({ sql: node.sqlForSpace(options.space), targetSpace: options.space, bundle }));
      } catch (error) { return handleError(error); }
    });

  agentOptions(feed.command("connect").description("Owner: provision an agent feed and activate its exact bundled grant"))
    .requiredOption("--to <did>", "Authenticated agent DID receiving the grant")
    .requiredOption("--label <label>", "Owner registry display label")
    .option("--expiry <duration>", "Delegation expiry duration", "24h")
    .action(async (options, command) => {
      try {
        const { node, space, sql, resources, output, responses } = await context(command);
        const did = options.to.split("#")[0];
        const source: FeedSource = {
          sourceId: options.agent, agentDid: did, label: options.label,
          output: { spaceId: space, database: resources.outputResource },
          responses: { spaceId: space, database: resources.responseResource },
        };
        const delegation = await connectFeedAgent(sql.db(FEED_REGISTRY), source, async () => {
          value(await initializeFeedDatabases({ output, responses }));
          // The agent has the owner's card.md from its first read, not from the Feed's next open.
          await copyCardMdToAgent(sql.db(CARD_MD_RESOURCE), responses);
          const expiry = parseExpiry(options.expiry).getTime() - Date.now();
          const { delegation } = await node.delegateTo(did, feedAgentPermissions(space, resources), { expiry, requireActivation: true });
          return delegation;
        });
        outputJson({ source, delegation });
      } catch (error) { return handleError(error); }
    });

  agentOptions(feed.command("disconnect").description("Owner: revoke an agent's feed grant and remove it from the registry"))
    .addHelpText("after", `
Reads the grant ID from the owner registry and revokes it with this profile's own key, so no OpenKey approval is
needed. Run it with the profile that ran feed connect: a profile can revoke only grants its own key issued. The registry
row is removed only after the revoke succeeds; the token stays reserved for the same agent DID.
`)
    .action(async (options, command) => {
      try {
        const { node, sql, profile } = await context(command);
        outputJson(await disconnectFeedAgent(sql.db(FEED_REGISTRY), options.agent, async (cid) => {
          await revokeIssuedDelegation(node, profile, cid);
        }));
      } catch (error) { return handleError(error); }
    });

  agentOptions(feed.command("publish").description("Agent: publish an immutable card issuance"))
    .requiredOption("--file <path>", "Card JSON file")
    .action(async (options, command) => {
      try {
        const { output, responses, profile } = await context(command);
        const card = feedCardSchema.parse(JSON.parse(await readFile(options.file, "utf8")));
        const published = value(await publishFeedCard(output, card));
        // card.md is advice about the next card: it never changes whether this one was published.
        const directory = await ProfileManager.ensureProfileDir(profile.profile).catch(() => undefined);
        const { cardMd, changed } = directory === undefined ? {} : await cardMdOrDefaultForPublish(responses, directory, options.agent);
        if (changed) process.stderr.write(`${cardMdChangedText(changed)}\n`);
        outputJson(cardMd === undefined ? published : { ...published, cardMd });
      } catch (error) { return handleError(error); }
    });

  agentOptions(feed.command("card-md").description("Agent: read the owner's card.md, the owner's instructions for the cards you post"))
    .action(async (options, command) => {
      try {
        const { responses, profile } = await context(command);
        const stored = value(await readFeedCardMd(responses));
        const cardMd = stored === null ? DEFAULT_CARD_MD : markDefault(stored);
        await rememberCardMdVersion(await ProfileManager.ensureProfileDir(profile.profile), options.agent, cardMd.version);
        outputJson(cardMd);
      } catch (error) { return handleError(error); }
    });

  agentOptions(feed.command("respond").description("Owner: append a response bound to an exact card revision and issuance"))
    .requiredOption("--file <path>", "Response JSON file including its durable full responseId")
    .option("--payload-file <path>", "Private typed JSON payload envelope, stored separately from the response header")
    .action(async (options, command) => {
      try {
        const { output, responses } = await context(command);
        let response: NewFeedResponse;
        try {
          const parsed = newFeedResponseSchema.safeParse(JSON.parse(await readFile(options.file, "utf8")));
          if (!parsed.success) throw new Error("Invalid response header");
          response = parsed.data;
        } catch {
          throw new Error("Could not read a valid feed response header file");
        }
        const payload = await readPrivatePayload(options.payloadFile);
        outputJson(value(await appendFeedResponse(output, responses, response, payload)));
      } catch (error) { return handleError(error); }
    });

  agentOptions(feed.command("message").description("Owner: send a note without answering or superseding a card"))
    .requiredOption("--file <path>", "Message JSON with kind=message, text and full response/card/revision/issuance IDs")
    .option("--payload-file <path>", "Private typed JSON payload envelope, stored separately from the message header")
    .action(async (options, command) => {
      try {
        const { output, responses } = await context(command);
        let message: NewFeedMessage;
        try {
          const parsed = newFeedMessageSchema.safeParse(JSON.parse(await readFile(options.file, "utf8")));
          if (!parsed.success) throw new Error("Invalid message header");
          message = parsed.data;
        } catch {
          throw new Error("Could not read a valid feed message header file");
        }
        const payload = await readPrivatePayload(options.payloadFile);
        outputJson(value(await appendFeedMessage(output, responses, message, payload)));
      } catch (error) { return handleError(error); }
    });

  agentOptions(feed.command("handling").description("Agent: append response acknowledgement or outcome without changing owner responses"))
    .requiredOption("--file <path>", "Handling JSON including full response and card identities")
    .action(async (options, command) => {
      try {
        const { output } = await context(command);
        const handling = feedHandlingSchema.parse(JSON.parse(await readFile(options.file, "utf8")));
        outputJson(value(await recordFeedHandling(output, handling)));
      } catch (error) { return handleError(error); }
    });

  agentOptions(feed.command("list").description("List current card issuances"))
    .action(async (_options, command) => {
      try { outputJson(value(await listFeedCards((await context(command)).output))); }
      catch (error) { return handleError(error); }
    });

  agentOptions(feed.command("show <reference>").description("Read the current answer, acknowledgement and outcome separately; messages are excluded"))
    .action(async (reference: string, _options, command) => {
      try {
        const { output, responses } = await context(command);
        const identity = value(await resolveFeedCard(output, reference));
        outputJson(value(await getFeedCardState(output, responses, identity)));
      } catch (error) { return handleError(error); }
    });

  agentOptions(feed.command("responses").description("Read a durable ordered response page"))
    .option("--after <sequence>", "Exclusive sequence cursor", "0")
    .option("--limit <count>", "Maximum rows (1-1000)", "100")
    .action(async (options, command) => {
      try {
        const { responses } = await context(command);
        outputJson(value(await listFeedResponses(responses, { afterSequence: Number(options.after), limit: Number(options.limit) })));
      } catch (error) { return handleError(error); }
    });

  agentOptions(feed.command("payload").description("Explicitly read a private response payload using its full identity"))
    .requiredOption("--response <id>", "Full durable response ID")
    .requiredOption("--card <id>", "Full card ID")
    .requiredOption("--revision <number>", "Exact card revision")
    .requiredOption("--issuance <id>", "Exact card issuance ID")
    .action(async (options, command) => {
      try {
        const { responses } = await context(command);
        const payload = value(await readFeedResponsePayload(responses, {
          responseId: options.response, cardId: options.card,
          revision: Number(options.revision), issuanceId: options.issuance,
        }));
        outputJson(payload ?? null);
      } catch (error) { return handleError(error); }
    });

  agentOptions(feed.command("watch").description("Agent: deliver durable owner responses as JSON lines, to an argv runner, or to a signed webhook"))
    .option("--recipient <id>", "Stable runtime recipient identity used by the handoff ledger")
    .option("--runner <json>", "JSON argv array run once per response, e.g. '[\"node\",\"agent-handler.js\"]' (default: print JSON lines)")
    .option("--webhook <url>", "HTTPS webhook URL (or local loopback HTTP) to POST signed response envelopes; mutually exclusive with --runner")
    .option("--webhook-secret-file <path>", "UTF-8 file containing the webhook HMAC signing secret (required with --webhook)")
    .option("--webhook-format <format>", "Webhook signing header format: standard or openbot (default: standard; requires --webhook)")
    .option("--auto-ack", "Record an idempotent acknowledged handling receipt after each response is durably delivered")
    .option("--once", "Exit after the first batch of new responses is handed off (waits for one unless --no-wait or --timeout)")
    .option("--no-wait", "With --once, run one catch-up drain pass and exit even if no new responses are pending")
    .option("--timeout <duration>", "Stop watching after a bounded duration (e.g. 0, 30s, 5m, 1h); exits 0 when no responses arrive")
    .option("--handoff <path>", "Durable local SQLite handoff path (default: profile feed ledger)")
    .option("--install-service", "Install and start a background systemd user or launchd service (requires --runner or --webhook)")
    .option("--uninstall-service", "Stop and remove the background service unit/plist without deleting local state")
    .option("--service-status", "Report read-only background service status")
    .option("--dry-run", "Print the service unit/plist and commands without writing files or changing daemons")
    .option("--service-name <name>", "Custom service name (lowercase alphanumeric and hyphens, max 32 chars)")
    .action(async (options, command) => {
      let local: LocalFeedHandoff | undefined;
      const abort = new AbortController();
      const stop = () => abort.abort();
      // The hooks service waits out reconnect backoff on unref'd timers, so when the
      // node ends an idle stream (about every 60 s) nothing else holds the event loop
      // and Node would exit 0 mid-watch. Hold it until the watch ends.
      const alive = setInterval(() => {}, 60_000);
      try {
        const serviceAction = resolveFeedServiceAction({
          installService: options.installService,
          uninstallService: options.uninstallService,
          serviceStatus: options.serviceStatus,
          dryRun: options.dryRun,
          once: options.once,
          // Commander sets wait to false for --no-wait (default true).
          noWait: options.wait === false,
          timeout: options.timeout,
          runner: options.runner,
          webhook: options.webhook,
        });
        const noWait = options.wait === false;
        if (noWait && options.once !== true) {
          throw new CLIError("INVALID_INPUT", "--no-wait requires --once", ExitCode.USAGE_ERROR);
        }
        if (noWait && options.timeout !== undefined) {
          throw new CLIError("INVALID_INPUT", "Choose only one of --no-wait or --timeout", ExitCode.USAGE_ERROR);
        }
        const timeoutMs = options.timeout === undefined ? undefined : parseWatchTimeoutMs(String(options.timeout));
        if ((serviceAction === undefined || serviceAction === "install") && (!options.recipient || !String(options.recipient).trim())) {
          throw new CLIError("INVALID_INPUT", "--recipient <id> is required", ExitCode.USAGE_ERROR);
        }
        const webhook = await resolveFeedWebhookConfig({
          runner: options.runner,
          webhook: options.webhook,
          webhookSecretFile: options.webhookSecretFile,
          webhookFormat: options.webhookFormat,
        });
        const runner = options.runner === undefined ? undefined : parseFeedRunner(options.runner);

        if (serviceAction !== undefined) {
          clearInterval(alive);
          value(feedResourceNames(FEED_PREFIX, options.agent));
          const globals = command.optsWithGlobals();
          const resolvedProfile = await ProfileManager.resolveContext(globals, { storedSession: "unused" });
          const profileDir = namedProfilePath(resolvedProfile.profile);
          const serviceName = options.serviceName !== undefined
            ? validateServiceName(String(options.serviceName))
            : defaultFeedServiceName(resolvedProfile.profile, options.agent);
          const handoffPath = resolve(options.handoff ?? join(profileDir, `feed-${options.agent}.sqlite`));
          const logFile = join(profileDir, `feed-watch-${serviceName}.log`);
          const deliveryMode = webhook !== undefined ? "webhook" : runner !== undefined ? "runner" : undefined;

          if (serviceAction === "install") {
            if (!(await ProfileManager.profileExists(resolvedProfile.profile))) {
              throw new CLIError(
                "PROFILE_NOT_FOUND",
                `Profile "${resolvedProfile.profile}" is not initialized. Run \`tinycloud init\` first.`,
              );
            }
            const entryScript = process.argv[1];
            if (!entryScript) {
              throw new CLIError("INVALID_INPUT", "Cannot resolve CLI entrypoint path for service installation", ExitCode.USAGE_ERROR);
            }
            const argv = buildFeedWatchArgv({
              execPath: process.execPath,
              entryScript: resolve(entryScript),
              profile: resolvedProfile.profile,
              host: globals.host,
              retry: globals.retry,
              agent: options.agent,
              space: options.space ?? "applications",
              recipient: options.recipient,
              handoffPath,
              runnerArgv: runner,
              webhookUrl: webhook?.url,
              webhookSecretFile: options.webhookSecretFile ? resolve(options.webhookSecretFile) : undefined,
              webhookFormat: options.webhookFormat,
              autoAck: options.autoAck === true,
            });
            const result = installFeedWatchService({
              spec: {
                argv,
                cwd: profileDir,
                // tinycloudHomePath() joins ".tinycloud" onto TC_HOME, so pass dirname(CONFIG_DIR).
                env: buildFeedServiceEnv(process.env, dirname(CONFIG_DIR)),
                logFile,
                name: serviceName,
              },
              profileDir,
              handoffPath,
              deliveryMode: deliveryMode!,
              dryRun: options.dryRun === true,
            });
            output(result, () =>
              result.dryRun
                ? (result.plan ?? "")
                : `Installed service ${result.serviceName} (${result.file}). Logs: ${result.logFile}`,
            );
            if (!result.dryRun && result.platform === "linux" && result.lingerEnabled === false) {
              process.stderr.write(`${linuxLingerNotice()}\n`);
            }
            return;
          }

          if (serviceAction === "uninstall") {
            const result = uninstallFeedWatchService({
              serviceName,
              handoffPath,
              logFile,
              dryRun: options.dryRun === true,
            });
            output(result, () =>
              result.dryRun
                ? (result.plan ?? "")
                : result.removed
                  ? `Removed service ${result.serviceName} (${result.file}). Kept local handoff ledger at ${result.handoffPath}.`
                  : `Service ${result.serviceName} was not installed. Kept local handoff ledger at ${result.handoffPath}.`,
            );
            return;
          }

          const status = getFeedWatchServiceStatus({
            serviceName,
            handoffPath,
            logFile,
            ...(deliveryMode ? { deliveryMode } : {}),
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

        const { profile, node, space, output: feedOutput, responses, resources } = await context(command);
        const directory = await ProfileManager.ensureProfileDir(profile.profile);
        local = await openFeedHandoff(options.handoff ?? join(directory, `feed-${options.agent}.sqlite`));
        process.on("SIGINT", stop);
        process.on("SIGTERM", stop);
        const baseDeliver = webhook !== undefined
          ? (response: FeedResponse) => deliverFeedWebhook(webhook, response, { signal: abort.signal })
          : runner !== undefined
            ? (response: FeedResponse) => runFeedRunner(runner, response, abort.signal)
            : printFeedResponse;
        const deliver = options.autoAck === true
          ? wrapDeliverWithAutoAck({ output: feedOutput, recipient: options.recipient, deliver: baseDeliver })
          : baseDeliver;
        await listenFeedResponses({
          responses, handoff: local.handle, recipient: options.recipient, hooks: node.hooks, once: options.once === true,
          ...(noWait ? { noWait: true } : {}),
          ...(timeoutMs !== undefined ? { timeoutMs } : {}),
          subscription: { space, service: "sql", pathPrefix: resources.responseResource },
          signal: abort.signal, deliver,
          onWarning: (line) => process.stderr.write(`${line}\n`),
          // The owner's card.md write wakes the watch with no response; show it once per version, on stderr.
          onWake: async () => {
            const { changed } = await cardMdOrDefaultForPublish(responses, directory, options.agent);
            if (changed) process.stderr.write(`${cardMdChangedText(changed)}\n`);
          },
        });
      } catch (error) { return handleError(isServiceErrorLike(error) ? cliErrorFromService(error) : error); }
      finally {
        clearInterval(alive);
        process.off("SIGINT", stop);
        process.off("SIGTERM", stop);
        local?.close();
      }
    });
}
