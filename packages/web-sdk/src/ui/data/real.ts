import type {
  AccountInfo,
  ActionResult,
  DelegationConfirmation,
  DelegationPage,
  LocalCopyStatus,
  LocalNodeState,
  NodeRow,
  PanelDataHost,
  PanelDataSource,
  PanelView,
  RevokeOutcome,
  StorageView,
  ViewResult,
} from "../data";
import type { PanelClient } from "../slots";
import { viewError, viewLoading, viewNeedsPermission, viewReady } from "../view-result";

import { ACCOUNT_INDEX_READ, delegationQuerySpaces, sessionHolds, spaceInfoOn } from "./authority";
import { needsConfirmation, toDelegationRow } from "./map";

/** One bounded retry for a first account read that failed (no ready value yet). */
const ACCOUNT_RETRY_MS = 5_000;

/** Error code of a read that was not sent because the session does not hold the ability it needs. */
const NOT_GRANTED = "not-granted";

/** Codes that end a read for good: retrying an authorization refusal only repeats it. */
const REFUSAL_CODES: ReadonlySet<string> = new Set([NOT_GRANTED, "AUTH_UNAUTHORIZED", "PERMISSION_DENIED"]);

/**
 * The account index tables are created by the first index write, so a brand-new account reads
 * "no such table". The SDK's SQL read fails that way with code SQL_ERROR (HTTP 400) and one of two
 * messages (SQLService handleErrorResponse, responseErrors formatServiceResponseError): for the node's
 * plain-text body `SQL query failed: 400 - SQLite error: no such table: <table>`, for a JSON body its
 * parsed message `SQLite error: no such table: <table>`. Only a message that STARTS with that error, for
 * the table THIS read expects, is "not created yet", and the name must END there: any further identifier
 * character (`spaces_old`, `spaces-v2`, `spaces.v2`, `spaces$x`) makes it another table. Any other code,
 * another table and any error that merely quotes the text (mid-message, in a JSON body, after another
 * prefix) stay errors.
 */
const SQL_ERROR = "SQL_ERROR";
const MISSING_TABLE: Record<"spaces" | "applications", RegExp> = {
  spaces: /^(?:SQL query failed: 400 - )?SQLite error: no such table:\s*spaces(?![\w$.\-])/i,
  applications: /^(?:SQL query failed: 400 - )?SQLite error: no such table:\s*applications(?![\w$.\-])/i,
};

/**
 * Count from an index read: a number, `undefined` when the index does not exist yet (unknown, never 0),
 * or the error code (a string) for any other failure.
 */
function indexCount(
  res: { readonly ok: true; readonly data: readonly unknown[] } | { readonly ok: false; readonly error: { readonly code: string; readonly message?: string } },
  table: "spaces" | "applications",
): number | string | undefined {
  if (res.ok === true) return res.data.length;
  const missing = res.error.code === SQL_ERROR && MISSING_TABLE[table].test(res.error.message ?? "");
  return missing ? undefined : res.error.code;
}

const ACCOUNT_TTL_MS = 60_000;
const STORAGE_TTL_MS = 60_000;
const DELEGATIONS_TTL_MS = 10_000;
const PAGE_LIMIT = 50;
/** Status reads in flight while a page is confirmed. A page confirms at most its own PAGE_LIMIT rows. */
const CONFIRM_CONCURRENCY = 4;
const UNCONFIRMED: DelegationConfirmation = { state: "unconfirmed" };

/** Cached sections. Local node, nodes and local copy read in place (no network). */
type SectionKey = "account" | "delegations" | "storage";

interface Snapshot {
  value?: ViewResult<unknown>;
  /** Epoch ms of the last successful read. */
  at: number;
  /** Epoch ms of the last completed attempt, success or failure. Gates revalidation. */
  checkedAt: number;
  refreshing: boolean;
  /** Code of the last failed refresh. Set while a ready value is kept. */
  lastError?: string;
  /** An account retry is scheduled or spent for the current failure. */
  retried?: boolean;
  /** The pending retry timer. Cleared on reset and when a ready value lands. */
  retryTimer?: ReturnType<typeof setTimeout>;
  inflight?: Promise<void>;
}

const SECTION_VIEWS: Record<SectionKey, readonly PanelView[]> = {
  account: ["overview"],
  delegations: ["delegations"],
  storage: ["storage"],
};

/**
 * Live panel data. Every read is stale-while-revalidate per section:
 * - no snapshot: await one attempt;
 * - fresh snapshot (within TTL): return it;
 * - stale snapshot: return it now and refresh in the background.
 * A failed refresh keeps the previous ready snapshot. Reset (sign-out or
 * account switch) drops all snapshots and discards in-flight results.
 */
export function createRealPanelData(
  host: PanelDataHost,
  client: PanelClient,
  appName: string,
): PanelDataSource {
  const listeners = new Set<(view: PanelView) => void>();
  const snaps = new Map<SectionKey, Snapshot>();
  let epoch = 0;
  const cursors = new Set<string>();

  client.onReset(() => {
    // The pending retry must not fire for an account or a panel that is gone.
    for (const snap of snaps.values()) clearTimeout(snap.retryTimer);
    epoch += 1;
    snaps.clear();
    cursors.clear();
  });

  const snapFor = (key: SectionKey): Snapshot => {
    let snap = snaps.get(key);
    if (!snap) {
      snap = { at: 0, checkedAt: 0, refreshing: false };
      snaps.set(key, snap);
    }
    return snap;
  };

  const emit = (key: SectionKey): void => {
    for (const view of SECTION_VIEWS[key]) {
      for (const listener of listeners) listener(view);
    }
  };

  function refresh<T>(key: SectionKey, fetch: () => Promise<ViewResult<T>>): Promise<void> {
    const snap = snapFor(key);
    if (snap.inflight) return snap.inflight;
    const run = epoch;
    const inflight = fetch()
      .catch((): ViewResult<T> => viewError("unavailable"))
      .then((result) => {
        if (run !== epoch) return;
        if (result.state === "error" && snap.value?.state === "ready") {
          snap.lastError = result.code;
          return;
        }
        snap.value = result;
        snap.at = Date.now();
        snap.lastError = undefined;
        if (result.state === "ready") {
          snap.retried = false;
          clearTimeout(snap.retryTimer);
          snap.retryTimer = undefined;
        }
      })
      .finally(() => {
        if (run !== epoch) return;
        snap.inflight = undefined;
        snap.checkedAt = Date.now();
        snap.refreshing = false;
        emit(key);
        // A first account read that failed gets one more attempt, so an open Overview recovers without
        // the user leaving it. The epoch guard cancels it after a reset; a ready value re-arms it.
        // An authorization refusal or a read that was never sent does not: the same request gets the same answer.
        if (key === "account" && snap.value?.state === "error" && !REFUSAL_CODES.has(snap.value.code) && !snap.retried) {
          snap.retried = true;
          snap.retryTimer = setTimeout(() => {
            snap.retryTimer = undefined;
            if (run === epoch) void refresh(key, fetch);
          }, ACCOUNT_RETRY_MS);
        }
      });
    snap.inflight = inflight;
    snap.refreshing = true;
    emit(key);
    return inflight;
  }

  function present<T>(snap: Snapshot, value: ViewResult<T>): ViewResult<T> {
    if (value.state !== "ready") return value;
    return {
      ...value,
      freshness: { updatedAt: snap.at, refreshing: snap.refreshing, lastError: snap.lastError },
    };
  }

  async function read<T>(
    key: SectionKey,
    ttlMs: number,
    fetch: () => Promise<ViewResult<T>>,
    force = false,
  ): Promise<ViewResult<T>> {
    const snap = snapFor(key);
    if (snap.value === undefined || force) {
      const run = epoch;
      await refresh(key, fetch);
      if (run !== epoch) return viewLoading<T>();
      return snap.value === undefined
        ? viewLoading<T>()
        : present(snap, snap.value as ViewResult<T>);
    }
    if (Date.now() - snap.checkedAt > ttlMs) void refresh(key, fetch);
    return present(snap, snap.value as ViewResult<T>);
  }

  async function fetchDelegations(cursor?: string): Promise<ViewResult<DelegationPage>> {
    const run = epoch;
    const spaces = delegationQuerySpaces(host);
    // Nothing the session may list on: no request, the same needs-permission answer a refusal gives.
    if (spaces?.length === 0) return viewNeedsPermission("delegation/list");
    const query = {
      direction: "all",
      limit: PAGE_LIMIT,
      ...(cursor ? { cursor } : {}),
    } as const;
    const res = await (spaces === undefined ? host.delegations.query(query) : host.delegations.query(query, { spaces }));
    if (run !== epoch) return viewError("stale");
    if (res.ok === false) {
      return res.error.code === "PERMISSION_DENIED"
        ? viewNeedsPermission("delegation/list")
        : viewError(res.error.code);
    }
    const now = Date.now();
    if (res.data.nextCursor) cursors.add(res.data.nextCursor);
    const confirmations = await confirmPage(
      [...new Set(res.data.items.filter((r) => needsConfirmation(r, now)).map((r) => r.cid))],
      run,
    );
    if (run !== epoch) return viewError("stale");
    return viewReady({
      rows: res.data.items.map((r) => toDelegationRow(r, host.sessionDid, now, confirmations.get(r.cid))),
      ...(res.data.nextCursor ? { nextCursor: res.data.nextCursor } : {}),
    });
  }

  /** The node's exact-CID status for one candidate row. Only a well-formed answer for this CID confirms anything. */
  async function confirm(cid: string): Promise<DelegationConfirmation> {
    const res = await host.delegations.status(cid).catch(() => undefined);
    if (res?.ok !== true || res.data.cid !== cid) return UNCONFIRMED;
    switch (res.data.status) {
      case "active": {
        const end = res.data.effective_expiry;
        return {
          state: "active",
          effectiveExpiresAt: typeof end === "number" && Number.isSafeInteger(end) ? new Date(end * 1000) : null,
        };
      }
      case "expired":
      case "revoked":
        return { state: res.data.status };
      default:
        return UNCONFIRMED;
    }
  }

  /** Candidate rows of one page, at most CONFIRM_CONCURRENCY at a time. A reset stops further reads for the old account. */
  async function confirmPage(cids: readonly string[], run: number): Promise<Map<string, DelegationConfirmation>> {
    const confirmed = new Map<string, DelegationConfirmation>();
    let next = 0;
    const worker = async (): Promise<void> => {
      while (next < cids.length && run === epoch) {
        const cid = cids[next++]!;
        confirmed.set(cid, await confirm(cid));
      }
    };
    await Promise.all(Array.from({ length: Math.min(CONFIRM_CONCURRENCY, cids.length) }, worker));
    return confirmed;
  }

  async function fetchAccount(): Promise<ViewResult<AccountInfo>> {
    // The index reads go to the account space. A session without that grant would only collect refusals.
    if (!sessionHolds(host, ACCOUNT_INDEX_READ)) return viewError(NOT_GRANTED);
    const [spaces, applications, delegations] = await Promise.all([
      host.account.index.spaces.list(),
      host.account.index.applications.list(),
      read("delegations", DELEGATIONS_TTL_MS, () => fetchDelegations()),
    ]);
    const spaceCount = indexCount(spaces, "spaces");
    if (typeof spaceCount === "string") return viewError(spaceCount);
    const applicationCount = indexCount(applications, "applications");
    if (typeof applicationCount === "string") return viewError(applicationCount);

    // Delegation counts come from the first page only. They are lower bounds
    // when the delegations read is not ready, and are reported as derived.
    const page = delegations.state === "ready" ? delegations.data.rows : undefined;
    const granted = page?.filter((r) => r.direction === "granted").length ?? 0;
    const received = page?.filter((r) => r.direction === "received").length ?? 0;

    return viewReady({
      source: "real",
      fieldSources: { grantedDelegations: "derived", receivedDelegations: "derived" },
      did: host.did,
      host: host.hosts[0] ?? "",
      ...(applicationCount !== undefined ? { applications: applicationCount } : {}),
      ...(spaceCount !== undefined ? { spaces: spaceCount } : {}),
      grantedDelegations: granted,
      receivedDelegations: received,
      appName,
    });
  }

  async function fetchStorage(): Promise<ViewResult<StorageView>> {
    // The read is for the session's own space, which needs space/info. Without it nothing is sent:
    // the same needs-permission answer the SDK's own local refusal gives.
    if (host.spaceId !== undefined && !sessionHolds(host, spaceInfoOn(host.spaceId))) {
      return viewNeedsPermission("space/info");
    }
    // The SDK also fails closed locally (PERMISSION_DENIED, nothing sent) when the
    // space/info grant cannot be confirmed, so this read never reaches the node unauthorised.
    const res = await host.storage.status();
    if (res.ok === false) {
      // An expired or rejected session is a permission problem the user can fix (Allow storage details),
      // never the generic "didn't load".
      return res.error.code === "PERMISSION_DENIED" || res.error.code === "AUTH_UNAUTHORIZED"
        ? viewNeedsPermission("space/info")
        : viewError(res.error.code);
    }
    return viewReady({ source: "real", ...res.data });
  }

  return {
    subscribe(listener) {
      listeners.add(listener);
      return () => {
        listeners.delete(listener);
      };
    },

    account: () => read("account", ACCOUNT_TTL_MS, fetchAccount),
    // After a reset this source belongs to the previous account.
    knownDid: () => (epoch === 0 ? host.did : undefined),

    async localNode(): Promise<ViewResult<LocalNodeState>> {
      const run = epoch;
      const identity = await host.activeNodeIdentity().catch(() => undefined);
      if (run !== epoch) return viewLoading<LocalNodeState>();
      return viewReady({
        source: "real",
        fieldSources: { connection: "stub", version: "stub" },
        connection: "unavailable",
        ...(identity ? { identity } : {}),
      });
    },

    async setLocalNodeEnabled(): Promise<ActionResult> {
      // Stub today: the local node connection has no toggle in the SDK yet.
      return { ok: false, code: "unavailable" };
    },

    async localCopy(): Promise<ViewResult<LocalCopyStatus>> {
      const sync = client.sync;
      if (!sync) return viewError("unavailable");
      const { requested, effective, reason } = sync.state;
      return viewReady({
        source: "real",
        fieldSources: { lastSyncedAt: "stub", folders: "stub", pending: "stub", bytesOnDevice: "stub" },
        requested,
        effective,
        ...(reason !== undefined ? { reason } : {}),
        folders: [],
        pending: 0,
      });
    },

    delegations(cursor?: string) {
      if (!cursor) return read("delegations", DELEGATIONS_TTL_MS, () => fetchDelegations());
      if (!cursors.has(cursor)) return Promise.resolve(viewError("stale"));
      return fetchDelegations(cursor);
    },

    async revoke(cid: string): Promise<RevokeOutcome> {
      // Status can answer NOT_FOUND for authorization reasons; only an explicit revoked answer ends the grant.
      const run = epoch;
      const before = await host.delegations.status(cid);
      if (run !== epoch) return { ok: false, code: "stale" };
      if (before.ok && before.data.status === "revoked") return { ok: false, code: "not-revocable" };
      const res = await host.delegations.revoke(cid);
      if (run !== epoch) return { ok: false, code: "stale" };

      if (res.ok === false) {
        if (res.error.code !== "NOT_FOUND") return { ok: false, code: res.error.code };
        // Revoke found nothing while the list may still show the grant: it counts as ended only when a fresh
        // list no longer holds it (or holds it as revoked). A failed or partial re-read is a plain failure.
        snapFor("account").at = 0;
        let listed: ViewResult<DelegationPage> | undefined;
        await refresh("delegations", async () => (listed = await fetchDelegations()));
        if (run !== epoch) return { ok: false, code: "stale" };
        const page = listed?.state === "ready" ? listed.data : undefined;
        const row = page?.rows.find((r) => r.cid === cid);
        const gone = page !== undefined && (row === undefined
          ? page.nextCursor === undefined
          : row.status === "revoked" || row.confirmation?.state === "revoked");
        return { ok: false, code: gone ? "NOT_FOUND" : "REVOCATION_FAILED" };
      }

      // Refetch after the write so the panel shows the node's state.
      snapFor("account").at = 0;
      await refresh("delegations", () => fetchDelegations());
      if (run !== epoch) return { ok: false, code: "stale" };
      return { ok: true, cid };
    },

    async nodes(): Promise<ViewResult<readonly NodeRow[]>> {
      const run = epoch;
      const identity = await host.activeNodeIdentity().catch(() => undefined);
      if (run !== epoch) return viewLoading<readonly NodeRow[]>();
      return viewReady(
        host.hosts.map((origin): NodeRow => {
          const active = identity !== undefined && identity.origin === origin;
          return {
            source: "real",
            fieldSources: { kind: "stub", status: "stub", spaces: "stub" },
            origin,
            kind: "hosted",
            active,
            ...(active && identity ? { nodeDid: identity.nodeDid } : {}),
            status: "ok",
            spaces: [],
          };
        }),
      );
    },

    storage: (options) => read("storage", STORAGE_TTL_MS, fetchStorage, options?.fresh === true),
  };
}
