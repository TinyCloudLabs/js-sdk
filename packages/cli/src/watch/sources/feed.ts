import { join } from "node:path";
import {
  feedResourceNames,
  listenFeedResponses,
  projectFeedResponseNotification,
  type FeedDatabase,
  type FeedResponse,
} from "@tinycloud/sdk-services/feed";
import type { SqlValue } from "@tinycloud/sdk-services/sql";
import type { Result } from "@tinycloud/sdk-services";
import { autoAckFeedResponse } from "../../feed/auto-ack.js";
import { cardMdChangedText, cardMdOrDefaultForPublish } from "../../feed/card-md.js";
import { cliErrorFromService, isServiceErrorLike } from "../../output/errors.js";
import { importLegacyFeedLedger, type WatchLedger } from "../ledger.js";
import type { WatchSource, WatchSourceRunContext } from "../types.js";

export const FEED_PREFIX = "xyz.tinycloud.tinychat/feed";

export interface FeedWatchRuntimeContext {
  readonly space: string;
  readonly resources: { readonly outputResource: string; readonly responseResource: string };
  readonly output: FeedDatabase;
  readonly responses: FeedDatabase;
  readonly hooks: Parameters<typeof listenFeedResponses>[0]["hooks"];
}

export interface CreateFeedWatchSourceOptions {
  readonly profileDir: string;
  readonly agent?: string;
  readonly autoAck?: boolean;
  readonly ledger: WatchLedger;
  readonly legacyLedgerPath?: string;
  readonly resolveContext: () => Promise<FeedWatchRuntimeContext>;
  readonly listenImpl?: typeof listenFeedResponses;
  readonly cardMdImpl?: typeof cardMdOrDefaultForPublish;
  readonly autoAckImpl?: typeof autoAckFeedResponse;
}

/**
 * Ephemeral in-memory FeedDatabase used only to satisfy `listenFeedResponses`'s
 * internal `feed_handoffs` state machine while durable at-most-once state lives
 * strictly as metadata keys in `WatchLedger` (`watch-<recipient>.sqlite`).
 *
 * With `ledger` and `agent`, a response the ledger already recorded as delivered
 * or unconfirmed starts in that state, so the listener skips it exactly like a
 * durable handoff row. Only the ledger's metadata state is read; no response
 * content is written to the ledger.
 */
export function createEphemeralFeedHandoffDb(options: {
  readonly ledger?: WatchLedger;
  readonly agent?: string;
} = {}): FeedDatabase {
  const rows = new Map<string, { responseJson: string; state: string }>();
  const key = (responseId: unknown, recipient: unknown) => `${String(recipient)}\0${String(responseId)}`;
  const initialState = (responseId: unknown, recipient: unknown): string => {
    if (!options.ledger || !options.agent) return "prepared";
    const handled = options.ledger.getEventState(String(recipient), `feed:${options.agent}:${String(responseId)}`);
    return handled === "delivered" || handled === "unconfirmed" ? handled : "prepared";
  };

  return {
    async query<T>(sql: string, params: SqlValue[] = []): Promise<Result<{ columns: string[]; rows: T[][]; rowCount: number }>> {
      const normalized = sql.trim().toUpperCase();
      if (normalized.startsWith("SELECT RESPONSE_JSON, STATE FROM FEED_HANDOFFS")) {
        const entry = rows.get(key(params[0], params[1]));
        const out = entry ? ([[entry.responseJson, entry.state]] as unknown as T[][]) : [];
        return { ok: true, data: { columns: ["response_json", "state"], rows: out, rowCount: out.length } };
      }
      return { ok: true, data: { columns: [], rows: [], rowCount: 0 } };
    },
    async execute(sql: string, params: SqlValue[] = []): Promise<Result<{ changes: number; lastInsertRowId: number | null }>> {
      const normalized = sql.trim().toUpperCase();
      if (normalized.startsWith("CREATE TABLE")) {
        return { ok: true, data: { changes: 0, lastInsertRowId: null } };
      }
      if (normalized.startsWith("INSERT INTO FEED_HANDOFFS")) {
        const k = key(params[0], params[1]);
        if (!rows.has(k)) {
          rows.set(k, { responseJson: String(params[2] ?? ""), state: initialState(params[0], params[1]) });
          return { ok: true, data: { changes: 1, lastInsertRowId: null } };
        }
        return { ok: true, data: { changes: 0, lastInsertRowId: null } };
      }
      if (normalized.startsWith("UPDATE FEED_HANDOFFS SET STATE = 'UNCONFIRMED'")) {
        const k = key(params[0], params[1]);
        const entry = rows.get(k);
        if (entry && entry.state === "prepared") {
          entry.state = "unconfirmed";
          return { ok: true, data: { changes: 1, lastInsertRowId: null } };
        }
        return { ok: true, data: { changes: 0, lastInsertRowId: null } };
      }
      if (normalized.startsWith("UPDATE FEED_HANDOFFS SET STATE = 'DELIVERED'")) {
        const k = key(params[0], params[1]);
        const entry = rows.get(k);
        if (entry && entry.state === "unconfirmed") {
          entry.state = "delivered";
          return { ok: true, data: { changes: 1, lastInsertRowId: null } };
        }
        return { ok: true, data: { changes: 0, lastInsertRowId: null } };
      }
      return { ok: true, data: { changes: 0, lastInsertRowId: null } };
    },
    async batch(statements) {
      const results: { changes: number; lastInsertRowId: number | null }[] = [];
      for (const statement of statements) {
        const res = await this.execute(statement.sql, statement.params);
        if (!res.ok) return res;
        results.push(res.data);
      }
      return { ok: true, data: { results } };
    },
  };
}

export function createFeedWatchSource(options: CreateFeedWatchSourceOptions): WatchSource {
  const listen = options.listenImpl ?? listenFeedResponses;
  const checkCardMd = options.cardMdImpl ?? cardMdOrDefaultForPublish;
  const runAutoAck = options.autoAckImpl ?? autoAckFeedResponse;

  return {
    name: "feed",
    async preflight() {
      const agent = options.agent?.trim();
      if (!agent) {
        return {
          configured: false,
          reason: "Feed source requires --agent <token> (for example: tinycloud watch --agent my-agent --recipient r1)",
        };
      }
      const names = feedResourceNames(FEED_PREFIX, agent);
      if (!names.ok) {
        throw cliErrorFromService(names.error);
      }
      return { configured: true, summary: `feed(${agent})` };
    },
    async start(ctx: WatchSourceRunContext) {
      const agent = options.agent!.trim();
      const legacyPath = options.legacyLedgerPath ?? join(options.profileDir, `feed-${agent}.sqlite`);
      const importOutcome = await importLegacyFeedLedger({
        ledger: options.ledger,
        legacyPath,
        agent,
        recipient: ctx.recipient,
        stopAt: options.profileDir,
      });
      if (!importOutcome.skipped && importOutcome.imported > 0) {
        ctx.onWarning(`watch [feed]: imported ${importOutcome.imported} prior feed handoff record(s) from ${legacyPath}`);
      }

      const runtime = await options.resolveContext();
      const ephemeralHandoff = createEphemeralFeedHandoffDb({ ledger: options.ledger, agent });

      try {
        await listen({
          responses: runtime.responses,
          handoff: ephemeralHandoff,
          recipient: ctx.recipient,
          hooks: runtime.hooks,
          // A unified --once is one pass across sources: hand off what is unread now, then return.
          once: ctx.once,
          ...(ctx.once ? { noWait: true } : {}),
          subscription: {
            space: runtime.space,
            service: "sql",
            pathPrefix: runtime.resources.responseResource,
          },
          signal: ctx.signal,
          deliver: async (response: FeedResponse) => {
            const projected = projectFeedResponseNotification(response);
            const deliveryState = await ctx.emit({
              id: `feed:${agent}:${projected.responseId}`,
              type: "feed.response",
              occurredAt: projected.createdAt,
              data: projected as unknown as Record<string, unknown>,
            });
            if (typeof projected.sequence === "number" && Number.isFinite(projected.sequence)) {
              options.ledger.setCursor("feed", agent, String(projected.sequence));
            }
            if (deliveryState === "delivered" && options.autoAck === true) {
              await runAutoAck(runtime.output, ctx.recipient, projected, {
                onWarning: ctx.onWarning,
              });
            }
            return deliveryState === "unconfirmed" ? "unconfirmed" : "delivered";
          },
          onWarning: (line) => ctx.onWarning(line),
          onWake: async () => {
            try {
              const { changed } = await checkCardMd(runtime.responses, options.profileDir, agent);
              if (changed) {
                ctx.onWarning(cardMdChangedText(changed));
                await ctx.emit({
                  id: `feed:${agent}:card-md:${changed.version}`,
                  type: "feed.card_md_changed",
                  data: {
                    agent,
                    version: changed.version,
                    ...(changed.default === true ? { default: true } : {}),
                  },
                });
              }
            } catch {
              // Card instructions check is advisory and never interrupts response delivery.
            }
          },
        });
      } catch (error) {
        throw isServiceErrorLike(error) ? cliErrorFromService(error) : error;
      }
    },
  };
}
