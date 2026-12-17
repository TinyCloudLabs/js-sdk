import type { Command } from "commander";
import { readFile } from "node:fs/promises";
import { dirname, join, resolve } from "node:path";
import { parseSpaceUri } from "@tinycloud/sdk-core";
import { namedProfilePath } from "@tinycloud/operations/state";
import {
  appendFeedMessage, appendFeedResponse, feedHandlingSchema, feedResourceNames, feedResponsePayloadSchema,
  getFeedCardState, initializeFeedDatabases, listFeedCards, listFeedResponses,
  listenFeedResponses, newFeedMessageSchema, newFeedResponseSchema, publishFeedCard, readFeedCardMd, readFeedResponsePayload, recordFeedHandling, resolveFeedCard,
} from "@tinycloud/sdk-services/feed";
import type { Result } from "@tinycloud/sdk-services";
import type { FeedResponsePayload, FeedSource, FeedWatchEvent, NewFeedMessage, NewFeedResponse } from "@tinycloud/sdk-services/feed";
import { CONFIG_DIR, ExitCode } from "../config/constants.js";
import { ProfileManager } from "../config/profiles.js";
import { ensureAuthenticated } from "../lib/sdk.js";
import { resolveFeedSpace } from "../feed/space.js";
import { parseExpiry } from "../lib/duration.js";
import { output, outputJson } from "../output/formatter.js";
import { CLIError, cliErrorFromService, handleError, wrapError } from "../output/errors.js";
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
import { deliverFeedWebhook, resolveFeedWebhookConfig } from "../feed/webhook.js";
import { connectFeedAgent, feedAgentPermissions, FEED_PREFIX, FEED_REGISTRY } from "../feed/connection.js";
import { disconnectFeedAgent } from "../feed/disconnect.js";
import { revokeIssuedDelegation } from "./delegation.js";
import { exportFeedRawSnapshot } from "../feed/export.js";
import { importFeedPreparedBundle } from "../feed/import.js";
import { prepareFeedCard } from "../feed/card-check.js";
import { latestPublishedCard, withdrawFeedCard } from "../feed/withdraw.js";
import type { WithdrawnFeedCard } from "../feed/withdraw.js";
import {
  acknowledgeFeedResponse,
  findUnrepliedCommentHint,
  prepareRevisionInReplyTo,
  replyToFeedComment,
} from "../feed/reply.js";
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

import { registerFeedCommand } from "./feed-command.js";

export { registerFeedCommand };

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

export async function runFeedExport(options: { sourceSpace: string; prefix: string; out: string; sidecars?: string }, command: Command): Promise<void> {
      try {
        const profile = await ProfileManager.resolveContext(command.optsWithGlobals());
        const node = await ensureAuthenticated(profile);
        const receipt = await exportFeedRawSnapshot({
          kv: node.kvForSpace(options.sourceSpace), sourceSpace: options.sourceSpace,
          prefix: options.prefix, outFile: options.out, sidecarsFile: options.sidecars,
        });
        outputJson(receipt);
      } catch (error) { return handleError(error); }
}

export async function runFeedImport(options: { space: string; file: string }, command: Command): Promise<void> {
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
}

export async function runFeedConnect(options: { agent: string; to: string; label: string; expiry: string }, command: Command): Promise<void> {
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
}

export async function runFeedDisconnect(options: { agent: string }, command: Command): Promise<void> {
      try {
        const { node, sql, profile } = await context(command);
        outputJson(await disconnectFeedAgent(sql.db(FEED_REGISTRY), options.agent, async (cid) => {
          await revokeIssuedDelegation(node, profile, cid);
        }));
      } catch (error) { return handleError(error); }
}

async function readOptionalReplyText(
  inlineText: string | undefined,
  filePath: string | undefined,
  names: { inline: string; file: string; required: boolean },
): Promise<string | undefined> {
  if (inlineText !== undefined && filePath !== undefined) {
    throw new CLIError("INVALID_INPUT", `Pass either ${names.inline} or ${names.file}, not both.`, ExitCode.USAGE_ERROR);
  }
  if (inlineText !== undefined) return inlineText;
  if (filePath !== undefined) return readFile(filePath, "utf8");
  if (names.required) {
    throw new CLIError("INVALID_INPUT", `Pass ${names.inline} <text> or ${names.file} <path>.`, ExitCode.USAGE_ERROR);
  }
  return undefined;
}

export async function runFeedPublish(
  options: {
    agent: string;
    space?: string;
    file: string;
    supersedes?: string;
    inReplyTo?: string;
    reply?: string;
    replyFile?: string;
  },
  command: Command,
): Promise<void> {
      try {
        const replyText = await readOptionalReplyText(options.reply, options.replyFile, {
          inline: "--reply",
          file: "--reply-file",
          required: false,
        });
        if (replyText !== undefined && options.inReplyTo === undefined) {
          throw new CLIError("INVALID_INPUT", "--reply and --reply-file require --in-reply-to <responseId>.", ExitCode.USAGE_ERROR);
        }
        const preparedInput = prepareFeedCard(await readFile(options.file, "utf8"));
        let card = preparedInput.card;
        const warnings = preparedInput.warnings;
        if (options.supersedes === card.cardId) {
          throw new CLIError("INVALID_INPUT", "--supersedes names this card's own ID: publish a higher revision of it instead.", ExitCode.USAGE_ERROR);
        }
        const { output, responses, profile } = await context(command);
        let inReplyToResponse: Awaited<ReturnType<typeof prepareRevisionInReplyTo>>["response"] | undefined;
        if (options.inReplyTo !== undefined) {
          const preparedRevision = await prepareRevisionInReplyTo({
            output,
            responses,
            card,
            inReplyTo: options.inReplyTo,
            ...(replyText === undefined ? {} : { replyText }),
          });
          card = preparedRevision.card;
          inReplyToResponse = preparedRevision.response;
        }
        // Refuse before publishing, so a wrong ID never leaves the new card published beside the old one.
        if (options.supersedes !== undefined && !(await latestPublishedCard(output, options.supersedes))) {
          throw new CLIError("NOT_FOUND", `--supersedes: no published card has the ID ${JSON.stringify(options.supersedes)}. Nothing was published.`, ExitCode.NOT_FOUND);
        }
        const published = value(await publishFeedCard(output, card));
        for (const { message } of warnings) process.stderr.write(`${message}\n`);
        let acknowledged: boolean | undefined;
        if (inReplyToResponse !== undefined) {
          acknowledged = await acknowledgeFeedResponse(output, inReplyToResponse);
        } else {
          const hint = await findUnrepliedCommentHint(responses, published);
          if (hint) process.stderr.write(`${hint}\n`);
        }
        let superseded: WithdrawnFeedCard | undefined;
        if (options.supersedes !== undefined) {
          try {
            superseded = await withdrawFeedCard(output, options.supersedes, { supersededBy: card.cardId });
          } catch (error) {
            const cause = wrapError(error);
            throw new CLIError(cause.code, `Published ${card.cardId}, but could not withdraw ${options.supersedes}: ${cause.message}. Run feed withdraw --agent ${options.agent} --space ${options.space} --card ${options.supersedes} to retry.`, cause.exitCode);
          }
        }
        // card.md is advice about the next card: it never changes whether this one was published.
        const directory = await ProfileManager.ensureProfileDir(profile.profile).catch(() => undefined);
        const { cardMd, changed } = directory === undefined ? {} : await cardMdOrDefaultForPublish(responses, directory, options.agent);
        if (changed) process.stderr.write(`${cardMdChangedText(changed)}\n`);
        outputJson({
          ...published,
          ...(inReplyToResponse === undefined ? {} : { replyTo: inReplyToResponse.responseId, acknowledged }),
          ...(cardMd === undefined ? {} : { cardMd }),
          ...(warnings.length === 0 ? {} : { warnings }),
          ...(superseded === undefined ? {} : { superseded }),
        });
      } catch (error) { return handleError(error); }
}

export async function runFeedReply(
  options: {
    agent: string;
    card: string;
    to: string;
    text?: string;
    textFile?: string;
    from?: string;
    ack?: boolean;
  },
  command: Command,
): Promise<void> {
      try {
        const text = (await readOptionalReplyText(options.text, options.textFile, {
          inline: "--text",
          file: "--text-file",
          required: true,
        }))!;
        const { output, responses } = await context(command);
        outputJson(await replyToFeedComment({
          output,
          responses,
          agent: options.agent,
          cardId: options.card,
          responseId: options.to,
          text,
          ...(options.from === undefined ? {} : { from: options.from }),
          noAck: options.ack === false,
        }));
      } catch (error) { return handleError(error); }
}

export async function runFeedWithdraw(options: { card: string }, command: Command): Promise<void> {
      try {
        const { output } = await context(command);
        outputJson(await withdrawFeedCard(output, options.card));
      } catch (error) { return handleError(error); }
}

export async function runFeedCardMd(options: { agent: string }, command: Command): Promise<void> {
      try {
        const { responses, profile } = await context(command);
        const stored = value(await readFeedCardMd(responses));
        const cardMd = stored === null ? DEFAULT_CARD_MD : markDefault(stored);
        await rememberCardMdVersion(await ProfileManager.ensureProfileDir(profile.profile), options.agent, cardMd.version);
        outputJson(cardMd);
      } catch (error) { return handleError(error); }
}

export async function runFeedRespond(options: { file: string; payloadFile?: string }, command: Command): Promise<void> {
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
}

export async function runFeedMessage(options: { file: string; payloadFile?: string }, command: Command): Promise<void> {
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
}

export async function runFeedHandling(options: { file: string }, command: Command): Promise<void> {
      try {
        const { output } = await context(command);
        const handling = feedHandlingSchema.parse(JSON.parse(await readFile(options.file, "utf8")));
        outputJson(value(await recordFeedHandling(output, handling)));
      } catch (error) { return handleError(error); }
}

export async function runFeedList(command: Command): Promise<void> {
      try { outputJson(value(await listFeedCards((await context(command)).output))); }
      catch (error) { return handleError(error); }
}

export async function runFeedShow(reference: string, command: Command): Promise<void> {
      try {
        const { output, responses } = await context(command);
        const identity = value(await resolveFeedCard(output, reference));
        outputJson(value(await getFeedCardState(output, responses, identity, { carryReplyOnlyAnswer: true })));
      } catch (error) { return handleError(error); }
}

export async function runFeedResponses(options: { after: string; limit: string }, command: Command): Promise<void> {
      try {
        const { responses } = await context(command);
        outputJson(value(await listFeedResponses(responses, { afterSequence: Number(options.after), limit: Number(options.limit) })));
      } catch (error) { return handleError(error); }
}

export async function runFeedPayload(options: { response: string; card: string; revision: string; issuance: string }, command: Command): Promise<void> {
      try {
        const { responses } = await context(command);
        const payload = value(await readFeedResponsePayload(responses, {
          responseId: options.response, cardId: options.card,
          revision: Number(options.revision), issuanceId: options.issuance,
        }));
        outputJson(payload ?? null);
      } catch (error) { return handleError(error); }
}

export async function runFeedWatch(options: Record<string, any>, command: Command): Promise<void> {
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
          runner: options.runner,
          webhook: options.webhook,
        });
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
        const sender = parseSpaceUri(space)?.owner;
        const directory = await ProfileManager.ensureProfileDir(profile.profile);
        local = await openFeedHandoff(options.handoff ?? join(directory, `feed-${options.agent}.sqlite`));
        process.on("SIGINT", stop);
        process.on("SIGTERM", stop);
        const baseDeliver = webhook !== undefined
          ? (response: FeedWatchEvent) => deliverFeedWebhook(webhook, response, { signal: abort.signal })
          : runner !== undefined
            ? (response: FeedWatchEvent) => runFeedRunner(runner, response, abort.signal)
            : printFeedResponse;
        const deliver = options.autoAck === true
          ? wrapDeliverWithAutoAck({ output: feedOutput, recipient: options.recipient, deliver: baseDeliver })
          : baseDeliver;
        await listenFeedResponses({
          responses, handoff: local.handle, recipient: options.recipient, hooks: node.hooks, once: options.once === true,
          subscription: { space, service: "sql", pathPrefix: resources.responseResource },
          signal: abort.signal, deliver,
          ...(sender ? { directMessages: { sender, deliver: baseDeliver } } : {}),
          onWarning: (line) => process.stderr.write(`${line}\n`),
          // The owner's card.md write wakes the watch with no response; show it once per version, on stderr.
          onWake: async () => {
            const { changed } = await cardMdOrDefaultForPublish(responses, directory, options.agent);
            if (changed) process.stderr.write(`${cardMdChangedText(changed)}\n`);
          },
        });
      } catch (error) { return handleError(error); }
      finally {
        clearInterval(alive);
        process.off("SIGINT", stop);
        process.off("SIGTERM", stop);
        local?.close();
      }
}
