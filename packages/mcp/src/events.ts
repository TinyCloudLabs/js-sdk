import { createHash } from "node:crypto";

import { fromJsonSchema } from "@modelcontextprotocol/server";
import {
  EventsError,
  EventsExtension,
  InMemoryWebhookSubscriptionStore,
  WEBHOOK_SUBSCRIPTION_ID_HEADER,
  type CheckContext,
  type EventContext,
  type EventHandle,
  type EventInput,
  type EventResult,
  type EventsOptions,
  type WebhookSender,
  type WebhookSubscriptionStore,
} from "@modelcontextprotocol/server/ext/events";
import { nodeWebhookSender } from "@modelcontextprotocol/server/ext/events/node";
import { invokeOperation } from "@tinycloud/operations";
import { withNodeDestinationCheck, type NodeDestinationCheck } from "@tinycloud/operations/state";
import type { RegistryVerdictCache } from "@tinycloud/sdk-core/registry-verdict-cache";

import { createJsonSchemaValidator, type McpInvocationTarget } from "./tools.js";
import { tenantFence } from "./tenant-fence.js";

export const TINYCLOUD_EVENT_NAMES = [
  "tinycloud.record.changed",
  "tinycloud.feed.responded",
  "tinycloud.grant.expiring",
] as const;

export type TinyCloudEventName = (typeof TINYCLOUD_EVENT_NAMES)[number];

export interface TinyCloudEventsOptions {
  /** Resolve the invocation target for one authenticated principal, or undefined if unknown. */
  readonly resolveTarget: (principal: string | null) => Promise<McpInvocationTarget | undefined> | McpInvocationTarget | undefined;
  /** Extract the authenticated principal identifier from a server request context. */
  readonly getPrincipal?: EventsOptions["getPrincipal"];
  /** An immutable principal's lifetime. Omitted on local/native; an unknown hosted principal is already aborted. */
  readonly lifetime?: (principal: string | null) => AbortSignal | undefined;
  /**
   * Whether a change notice may go to this principal now, asked before each one is sent. `ended` ends the
   * subscription; `unknown` sends nothing and tries again later. Omitted: every subscribed principal is notified.
   */
  readonly mayNotify?: (principal: string) => Promise<"open" | "ended" | "unknown">;
  /** Optional node destination check (hosted SSRF / allowlist enforcement). */
  readonly nodeDestinationCheck?: NodeDestinationCheck;
  /** Optional shared registry verdict cache. */
  readonly registryVerdictCache?: RegistryVerdictCache;
  /** Enable SEP-3415 signed webhook delivery (hosted HTTP). Defaults to false on local stdio. */
  readonly enableWebhooks?: boolean;
  /** Maximum webhook subscription TTL in milliseconds (default: 24 hours). */
  readonly webhookTtlMs?: number;
  /** Override webhook sender (defaults to SSRF-hardened `nodeWebhookSender()`). */
  readonly webhookSender?: WebhookSender;
  /** Override webhook subscription store (defaults to `InMemoryWebhookSubscriptionStore`). */
  readonly webhookStore?: WebhookSubscriptionStore;
  /** Exact trusted origins exempt from HTTPS/private-IP webhook rules (dev/tests only). */
  readonly trustedOrigins?: readonly string[];
  /** Interval in milliseconds between `check` runs for push and webhook subscriptions (default: 15s). */
  readonly checkIntervalMs?: number;
  /** Default poll interval hint in milliseconds (default: 10s). */
  readonly defaultNextPollMs?: number;
  /** Poll subscription inactivity TTL in milliseconds (default: 5 minutes). */
  readonly pollSubscriptionTtlMs?: number;
  /** Max concurrent subscriptions per server instance (default: 512). */
  readonly maxSubscriptions?: number;
  /** Optional clock override for deterministic tests. */
  readonly now?: () => number;
  /** Optional bounded diagnostic sink. */
  readonly onerror?: (error: Error) => void;
}

const DEFAULT_WEBHOOK_TTL_MS = 24 * 60 * 60 * 1000;
const DEFAULT_CHECK_INTERVAL_MS = 15_000;
const DEFAULT_POLL_TTL_MS = 5 * 60 * 1000;
const DEFAULT_NEXT_POLL_MS = 10_000;
const DEFAULT_MAX_SUBSCRIPTIONS = 512;
const DEFAULT_FEED_RESPONSE_PREFIX = "xyz.tinycloud.feed/responses/";
const MAX_ETAG_KEYS = 50;
const MAX_SNAPSHOTS = 2048;
/** How long a subscription with nothing to send goes between two questions whether its connection still stands. */
const STANDING_REUSE_MS = 60_000;

interface RecordSnapshot {
  readonly entries: ReadonlyMap<string, string>;
  readonly seq: number;
}

interface GrantAlertState {
  readonly alerted: ReadonlySet<string>;
  readonly seq: number;
}

function sha256Hex(value: string): string {
  return createHash("sha256").update(value).digest("hex");
}

function boundMap<K, V>(map: Map<K, V>, max: number): void {
  while (map.size > max) {
    const oldest = map.keys().next().value;
    if (oldest === undefined) break;
    map.delete(oldest);
  }
}

/**
 * Create a SEP-3415 `EventsExtension` serving TinyCloud's delegated event types:
 * - `tinycloud.record.changed` (KV key additions, removals, and optional ETag updates)
 * - `tinycloud.feed.responded` (TinyCloud One Feed responses)
 * - `tinycloud.grant.expiring` (upcoming delegated capability expirations)
 */
export function createTinyCloudEventsExtension(options: TinyCloudEventsOptions): EventsExtension {
  const validator = createJsonSchemaValidator();
  const now = options.now ?? Date.now;
  const checkIntervalMs = options.checkIntervalMs ?? DEFAULT_CHECK_INTERVAL_MS;
  const pollSubscriptionTtlMs = options.pollSubscriptionTtlMs ?? DEFAULT_POLL_TTL_MS;
  const defaultNextPollMs = Math.min(
    options.defaultNextPollMs ?? DEFAULT_NEXT_POLL_MS,
    Math.floor(pollSubscriptionTtlMs / 2),
  );

  const webhookStore = options.webhookStore ?? new InMemoryWebhookSubscriptionStore();
  const webhookSender = options.webhookSender ?? nodeWebhookSender();
  /** Every POST to a subscriber, retries included, is checked again. A new endpoint's verification has no subscription yet. */
  const checkedSender: WebhookSender = async (request) => {
    if (options.mayNotify === undefined) return webhookSender(request);
    const body: unknown = JSON.parse(request.body);
    if (typeof body === "object" && body !== null && "type" in body && body.type === "verification") return webhookSender(request);
    const principal = (await webhookStore.get(request.headers[WEBHOOK_SUBSCRIPTION_ID_HEADER] ?? ""))?.principal;
    const standing = principal === undefined ? "ended" : await options.mayNotify(principal);
    const lifetime = principal === undefined ? undefined : options.lifetime?.(principal);
    if (standing === "open" && !lifetime?.aborted) return webhookSender(lifetime === undefined ? request :
      { ...request, signal: AbortSignal.any([request.signal, lifetime]) });
    // 410 is how a receiver ends a subscription; the other is a delivery to try again.
    return standing === "ended" || lifetime?.aborted ? { status: 410, body: "" } : { error: "connection_refused" };
  };
  const extensionOptions: EventsOptions = {
    ...(options.getPrincipal === undefined ? {} : { getPrincipal: options.getPrincipal }),
    ...(options.enableWebhooks === true
      ? {
        webhookTtlMs: options.webhookTtlMs ?? DEFAULT_WEBHOOK_TTL_MS,
        webhookSender: checkedSender,
        webhookStore,
        ...(options.trustedOrigins === undefined ? {} : { trustedOrigins: options.trustedOrigins }),
      }
      : {}),
    checkIntervalMs,
    pollSubscriptionTtlMs,
    defaultNextPollMs,
    maxSubscriptions: options.maxSubscriptions ?? DEFAULT_MAX_SUBSCRIPTIONS,
    onerror: options.onerror ?? (() => undefined),
  };

  const events = new EventsExtension(extensionOptions);
  const recordSnapshots = new Map<string, RecordSnapshot>();
  const feedSnapshots = new Map<string, RecordSnapshot>();
  const grantStates = new Map<string, GrantAlertState>();

  /** principal -> when its connection last stood (`now()`), for checks with nothing to send. */
  const lastOpen = new Map<string, number>();
  const ended = () => new EventsError("forbidden", "The connection that made this subscription has ended.");
  const requireLive = (principal: string | null) => {
    const lifetime = options.lifetime?.(principal);
    if (lifetime?.aborted) throw ended();
    return lifetime;
  };
  const bindLifetime = (ctx: EventContext, handle: EventHandle): void => {
    const lifetime = requireLive(ctx.principal);
    lifetime?.addEventListener("abort", () => {
      if (ctx.principal !== null) lastOpen.delete(ctx.principal);
      void handle.terminate(ended(), { subscriptionId: ctx.subscriptionId })
        .catch((error: Error) => options.onerror?.(error));
    }, { once: true, signal: ctx.signal });
  };
  /**
   * Check before recording a change. With no answer, keep the old cursor and snapshot so every mode can retry.
   */
  const canAdvance = async (principal: string | null, sending: boolean): Promise<boolean> => {
    const lifetime = requireLive(principal);
    if (options.mayNotify === undefined || principal === null) return true;
    if (!sending && now() - (lastOpen.get(principal) ?? -Infinity) < STANDING_REUSE_MS) return true;
    // A close can be waiting for this poll's HTTP lease while our OpenKey question is queued behind
    // that close. Release the poll as soon as its generation ends, without waiting for the question.
    let onEnd: (() => void) | undefined;
    const closed = lifetime === undefined ? undefined : new Promise<"ended">((resolve) => {
      onEnd = () => resolve("ended");
      lifetime.addEventListener("abort", onEnd, { once: true });
    });
    const check = options.mayNotify(principal);
    const standing = closed === undefined ? await check : await Promise.race([closed, check]).finally(() => {
      lifetime!.removeEventListener("abort", onEnd!);
    });
    requireLive(principal);
    if (standing === "open") {
      lastOpen.delete(principal);
      lastOpen.set(principal, now());
      boundMap(lastOpen, MAX_SNAPSHOTS);
    } else if (standing === "ended") {
      lastOpen.delete(principal);
      throw ended();
    }
    return standing === "open";
  };

  const runOp = async (
    principal: string | null,
    operationId: string,
    input: unknown,
  ): Promise<Record<string, unknown>> => {
    const lifetime = requireLive(principal);
    const target = await options.resolveTarget(principal);
    if (target === undefined) {
      throw new EventsError("forbidden", "TinyCloud session is not connected for this principal.");
    }
    const invoke = () => invokeOperation(operationId, 1, target, input, undefined, options.registryVerdictCache);
    const checked = () => options.nodeDestinationCheck === undefined ? invoke() :
      withNodeDestinationCheck(options.nodeDestinationCheck, invoke);
    // Detached webhook checks may outlive their HTTP request. Do not let a tenant's directory be
    // replaced while an operation is reading it (or writing its profile caches).
    const result = lifetime === undefined ? await checked() : await tenantFence.scope(async () => {
      requireLive(principal);
      if (target.stateRoot !== undefined) tenantFence.touch(target.stateRoot);
      return checked();
    }, { fresh: true });
    requireLive(principal);
    const envelope = result as unknown as Record<string, unknown>;
    if (envelope.status === "authority_required" || envelope.status === "setup_required") {
      throw new EventsError("forbidden", `Delegated authorization is required for ${operationId}.`);
    }
    if (envelope.status !== "ok") {
      const err = envelope.error as { code?: unknown; message?: unknown } | undefined;
      const code = typeof err?.code === "string" ? err.code : "INTERNAL_ERROR";
      if (
        code === "PERMISSION_DENIED" ||
        code === "AUTH_REQUIRED" ||
        code === "SESSION_NOT_FOUND" ||
        code === "PROFILE_OWNER_OPT_IN_REQUIRED"
      ) {
        throw new EventsError("forbidden", typeof err?.message === "string" ? err.message : "Not authorized.");
      }
      throw new Error(typeof err?.message === "string" ? err.message : `Operation ${operationId} failed (${code}).`);
    }
    return envelope.output as Record<string, unknown>;
  };

  const readKeySnapshot = async (
    principal: string | null,
    space: string,
    prefix: string | undefined,
    watchEtags: boolean,
  ): Promise<Map<string, string>> => {
    const listed = await runOp(principal, "tinycloud.kv.list", {
      space,
      ...(prefix === undefined || prefix.length === 0 ? {} : { prefix }),
    });
    const keys = Array.isArray(listed.keys)
      ? listed.keys.filter((k): k is string => typeof k === "string")
      : [];
    const entries = new Map<string, string>();
    if (watchEtags && keys.length > 0 && keys.length <= MAX_ETAG_KEYS) {
      const heads = await Promise.all(keys.map(async (key) => {
        try {
          const head = await runOp(principal, "tinycloud.kv.head", { space, key });
          const etag = typeof head.etag === "string" ? head.etag : "present";
          return [key, etag] as const;
        } catch {
          return [key, "present"] as const;
        }
      }));
      for (const [key, etag] of heads) entries.set(key, etag);
    } else {
      for (const key of keys) entries.set(key, "present");
    }
    return entries;
  };

  // 1. tinycloud.record.changed
  const records: EventHandle = events.registerEvent("tinycloud.record.changed", {
    onSubscribe(ctx) { bindLifetime(ctx, records); },
    description: "Fires when KV keys under an authorized space and optional prefix are added, updated, or removed.",
    inputSchema: fromJsonSchema({
      type: "object",
      properties: {
        space: { type: "string", minLength: 1, description: "Delegated TinyCloud space name or space ID." },
        prefix: { type: "string", description: "Optional KV key prefix to watch." },
        watchEtags: { type: "boolean", description: "When true (up to 50 keys), check ETags to detect in-place updates." },
      },
      required: ["space"],
      additionalProperties: false,
    }, validator),
    payloadSchema: fromJsonSchema({
      type: "object",
      properties: {
        space: { type: "string" },
        key: { type: "string" },
        change: { type: "string", enum: ["added", "updated", "removed"] },
        etag: { type: "string" },
      },
      required: ["space", "key", "change"],
      additionalProperties: false,
    }, validator),
    async check(ctx: CheckContext, rawArgs: Record<string, unknown>, cursor: string | null): Promise<EventResult<Record<string, unknown>>> {
      const space = String(rawArgs.space);
      const prefix = typeof rawArgs.prefix === "string" ? rawArgs.prefix : undefined;
      const watchEtags = rawArgs.watchEtags === true;
      const stateKey = `${ctx.principal ?? "local"}:${ctx.subscriptionId}`;
      const current = await readKeySnapshot(ctx.principal, space, prefix, watchEtags);
      requireLive(ctx.principal);
      const prev = cursor === null ? undefined : recordSnapshots.get(stateKey);
      const nextSeq = (prev?.seq ?? 0) + 1;
      const nextCursor = `rec:${ctx.subscriptionId}:${nextSeq}`;
      const timestamp = new Date(now()).toISOString();

      if (prev === undefined) {
        recordSnapshots.set(stateKey, { entries: current, seq: nextSeq });
        boundMap(recordSnapshots, MAX_SNAPSHOTS);
        return { events: [], cursor: nextCursor, nextPollMs: defaultNextPollMs };
      }

      const maxEvents = ctx.maxEvents ?? 100;
      const changes: Array<EventInput<Record<string, unknown>> & { eventId: string }> = [];
      for (const [key, etag] of current) {
        const oldEtag = prev.entries.get(key);
        if (oldEtag === undefined) {
          changes.push({
            eventId: sha256Hex(`${stateKey}:added:${key}:${etag}:${nextSeq}`),
            timestamp,
            data: { space, key, change: "added", ...(etag !== "present" ? { etag } : {}) },
          });
        } else if (etag !== oldEtag) {
          changes.push({
            eventId: sha256Hex(`${stateKey}:updated:${key}:${etag}:${nextSeq}`),
            timestamp,
            data: { space, key, change: "updated", ...(etag !== "present" ? { etag } : {}) },
          });
        }
      }
      for (const [key] of prev.entries) {
        if (!current.has(key)) {
          changes.push({
            eventId: sha256Hex(`${stateKey}:removed:${key}:${nextSeq}`),
            timestamp,
            data: { space, key, change: "removed" },
          });
        }
      }

      const limited = changes.slice(0, maxEvents);
      if (!await canAdvance(ctx.principal, limited.length > 0)) return { events: [], cursor, nextPollMs: defaultNextPollMs };
      requireLive(ctx.principal);
      recordSnapshots.set(stateKey, { entries: current, seq: nextSeq });
      boundMap(recordSnapshots, MAX_SNAPSHOTS);
      return {
        events: limited,
        cursor: nextCursor,
        hasMore: changes.length > maxEvents,
        nextPollMs: defaultNextPollMs,
      };
    },
    onUnsubscribe(ctx) {
      recordSnapshots.delete(`${ctx.principal ?? "local"}:${ctx.subscriptionId}`);
    },
  });

  // 2. tinycloud.feed.responded
  const feed: EventHandle = events.registerEvent("tinycloud.feed.responded", {
    onSubscribe(ctx) { bindLifetime(ctx, feed); },
    description: "Fires when the owner responds to a TinyCloud One Feed card.",
    inputSchema: fromJsonSchema({
      type: "object",
      properties: {
        cardId: { type: "string", minLength: 1, description: "Optional specific Feed card ID to watch." },
        prefix: { type: "string", minLength: 1, description: "Optional Feed responses KV prefix in applications space." },
      },
      additionalProperties: false,
    }, validator),
    payloadSchema: fromJsonSchema({
      type: "object",
      properties: {
        cardId: { type: "string" },
        key: { type: "string" },
        change: { type: "string", enum: ["added", "updated"] },
        etag: { type: "string" },
      },
      required: ["cardId", "key", "change"],
      additionalProperties: false,
    }, validator),
    async check(ctx: CheckContext, rawArgs: Record<string, unknown>, cursor: string | null): Promise<EventResult<Record<string, unknown>>> {
      const basePrefix = typeof rawArgs.prefix === "string" ? rawArgs.prefix : DEFAULT_FEED_RESPONSE_PREFIX;
      const cardId = typeof rawArgs.cardId === "string" ? rawArgs.cardId : undefined;
      const watchPrefix = cardId === undefined ? basePrefix : `${basePrefix}${cardId}`;
      const stateKey = `${ctx.principal ?? "local"}:${ctx.subscriptionId}`;
      const current = await readKeySnapshot(ctx.principal, "applications", watchPrefix, true);
      requireLive(ctx.principal);
      const prev = cursor === null ? undefined : feedSnapshots.get(stateKey);
      const nextSeq = (prev?.seq ?? 0) + 1;
      const nextCursor = `feed:${ctx.subscriptionId}:${nextSeq}`;
      const timestamp = new Date(now()).toISOString();

      if (prev === undefined) {
        feedSnapshots.set(stateKey, { entries: current, seq: nextSeq });
        boundMap(feedSnapshots, MAX_SNAPSHOTS);
        return { events: [], cursor: nextCursor, nextPollMs: defaultNextPollMs };
      }

      const maxEvents = ctx.maxEvents ?? 100;
      const changes: Array<EventInput<Record<string, unknown>> & { eventId: string }> = [];
      for (const [key, etag] of current) {
        const oldEtag = prev.entries.get(key);
        if (oldEtag === undefined || etag !== oldEtag) {
          const suffix = key.startsWith(basePrefix) ? key.slice(basePrefix.length) : key;
          const resolvedCardId = cardId ?? (suffix.split("/")[0] || suffix);
          const change = oldEtag === undefined ? "added" : "updated";
          changes.push({
            eventId: sha256Hex(`${stateKey}:${change}:${key}:${etag}:${nextSeq}`),
            timestamp,
            data: {
              cardId: resolvedCardId,
              key,
              change,
              ...(etag !== "present" ? { etag } : {}),
            },
          });
        }
      }

      const limited = changes.slice(0, maxEvents);
      if (!await canAdvance(ctx.principal, limited.length > 0)) return { events: [], cursor, nextPollMs: defaultNextPollMs };
      requireLive(ctx.principal);
      feedSnapshots.set(stateKey, { entries: current, seq: nextSeq });
      boundMap(feedSnapshots, MAX_SNAPSHOTS);
      return {
        events: limited,
        cursor: nextCursor,
        hasMore: changes.length > maxEvents,
        nextPollMs: defaultNextPollMs,
      };
    },
    onUnsubscribe(ctx) {
      feedSnapshots.delete(`${ctx.principal ?? "local"}:${ctx.subscriptionId}`);
    },
  });

  // 3. tinycloud.grant.expiring
  const grants: EventHandle = events.registerEvent("tinycloud.grant.expiring", {
    onSubscribe(ctx) { bindLifetime(ctx, grants); },
    description: "Fires when an active delegated capability is nearing expiration within the requested window.",
    inputSchema: fromJsonSchema({
      type: "object",
      properties: {
        withinHours: {
          type: "integer",
          minimum: 1,
          maximum: 720,
          description: "Alert window in hours before expiry (default: 48).",
        },
      },
      additionalProperties: false,
    }, validator),
    payloadSchema: fromJsonSchema({
      type: "object",
      properties: {
        service: { type: "string" },
        space: { type: "string" },
        path: { type: "string" },
        actions: { type: "array", items: { type: "string" } },
        expiresAt: { type: "string" },
        hoursRemaining: { type: "number" },
      },
      required: ["service", "path", "actions", "expiresAt", "hoursRemaining"],
      additionalProperties: false,
    }, validator),
    async check(ctx: CheckContext, rawArgs: Record<string, unknown>, cursor: string | null): Promise<EventResult<Record<string, unknown>>> {
      const withinHours = typeof rawArgs.withinHours === "number" ? rawArgs.withinHours : 48;
      const stateKey = `${ctx.principal ?? "local"}:${ctx.subscriptionId}`;
      const [capsOutput, statusOutput] = await Promise.all([
        runOp(ctx.principal, "tinycloud.auth.capabilities", {}),
        runOp(ctx.principal, "tinycloud.auth.status", {}),
      ]);
      requireLive(ctx.principal);
      const capabilities = Array.isArray(capsOutput.capabilities)
        ? (capsOutput.capabilities as Array<{
          service: string;
          space?: string;
          path: string;
          actions: string[];
          expiry?: string;
        }>)
        : [];
      const sessionObj = statusOutput.session as { expiresAt?: unknown } | undefined;
      const sessionExpiresAt = typeof sessionObj?.expiresAt === "string" ? sessionObj.expiresAt : undefined;
      const currentMs = now();
      const windowMs = withinHours * 60 * 60 * 1000;
      const prev = cursor === null ? undefined : grantStates.get(stateKey);
      const alerted = new Set<string>(prev?.alerted ?? []);
      const nextSeq = (prev?.seq ?? 0) + 1;
      const nextCursor = `grant:${ctx.subscriptionId}:${nextSeq}`;
      const timestamp = new Date(currentMs).toISOString();

      // SEP-3415 drops events returned on the initial `cursor: null` baseline probe.
      // Return only the cursor on the initial call so expiring grants emit on the first live check.
      if (cursor === null) {
        grantStates.set(stateKey, { alerted, seq: nextSeq });
        boundMap(grantStates, MAX_SNAPSHOTS);
        return { events: [], cursor: nextCursor, nextPollMs: defaultNextPollMs };
      }

      const maxEvents = ctx.maxEvents ?? 100;
      const emitted: Array<EventInput<Record<string, unknown>> & { eventId: string }> = [];
      const candidates = capabilities.length > 0
        ? capabilities.map((cap) => ({
          ...cap,
          effectiveExpiry: typeof cap.expiry === "string" ? cap.expiry : sessionExpiresAt,
        }))
        : (sessionExpiresAt === undefined
          ? []
          : [{
            service: "tinycloud.session",
            path: "/",
            actions: ["session"],
            effectiveExpiry: sessionExpiresAt,
          }]);

      for (const cap of candidates) {
        if (typeof cap.effectiveExpiry !== "string") continue;
        const expiryMs = Date.parse(cap.effectiveExpiry);
        if (!Number.isFinite(expiryMs)) continue;
        const remainingMs = expiryMs - currentMs;
        if (remainingMs <= 0 || remainingMs > windowMs) continue;
        const fingerprint = sha256Hex(`${cap.service}\n${cap.space ?? ""}\n${cap.path}\n${cap.effectiveExpiry}`);
        if (alerted.has(fingerprint)) continue;
        alerted.add(fingerprint);
        emitted.push({
          eventId: sha256Hex(`${stateKey}:${fingerprint}`),
          timestamp,
          data: {
            service: cap.service,
            ...(cap.space === undefined ? {} : { space: cap.space }),
            path: cap.path,
            actions: cap.actions,
            expiresAt: cap.effectiveExpiry,
            hoursRemaining: Math.round((remainingMs / (60 * 60 * 1000)) * 100) / 100,
          },
        });
      }

      if (!await canAdvance(ctx.principal, emitted.length > 0)) return { events: [], cursor, nextPollMs: defaultNextPollMs };
      requireLive(ctx.principal);
      grantStates.set(stateKey, { alerted, seq: nextSeq });
      boundMap(grantStates, MAX_SNAPSHOTS);
      return {
        events: emitted.slice(0, maxEvents),
        cursor: nextCursor,
        hasMore: emitted.length > maxEvents,
        nextPollMs: defaultNextPollMs,
      };
    },
    onUnsubscribe(ctx) {
      grantStates.delete(`${ctx.principal ?? "local"}:${ctx.subscriptionId}`);
    },
  });

  return events;
}
