/**
 * Fresh re-issue of the delegations this session's key issued, and a schedule that does it ahead of expiry.
 *
 * `renew` signs a NEW delegation to the same delegate with the same authority and a later expiry, and records
 * the old one as superseded. It never widens: the request is rebuilt from the issued record, the successor is
 * read back from the node and compared with the predecessor before it is returned, and a grant the SDK cannot
 * reproduce exactly (caveats, an unknown terminal marker) is refused. It needs the issuing session alive and
 * unexpired. A session-key child never outlives its parent session, so a parent that is about to end is
 * reported as `parent-expiring` rather than renewed short. Grants held under an owner renewal lease are not
 * touched: the node extends those itself.
 *
 * Durability: a record per superseded CID is written BEFORE signing and again when the prepared successor
 * exists, under a per-CID lock. A restart reconciles against the node first and adopts an existing successor
 * instead of signing a second one. The predecessor is only revoked after the successor is recorded (and, under
 * the schedule, after `onRenewed` has accepted it).
 *
 * Nothing here logs or puts a grant payload, key or lease in an error message.
 *
 * @packageDocumentation
 */

import {
  CaveatedDelegationUnsupportedError,
  PermissionNotInManifestError,
  SessionExpiredError,
  parseCanonicalRecapResource,
  type AccountDelegationRecord,
  type PermissionEntry,
} from "@tinycloud/sdk-core";
import { deserializeDelegation, serializeDelegation, type PortableDelegation } from "./delegation";
import { DEFAULT_DELEGATION_EXPIRY_MS, resolveExpiryMs, wholeSecondExpiry } from "./delegateToHelpers";

const MINUTE_MS = 60_000;
const DEFAULT_BEFORE = "3d";
const DEFAULT_EVERY = "5m";
/** A successor within this much of the target already satisfies the request. */
const ADOPTION_TOLERANCE_MS = MINUTE_MS;

export type DelegationRenewalCode =
  | "signer-required"
  | "parent-expiring"
  | "revoked"
  | "not-found"
  | "node-unreachable"
  | "refused"
  | "unexpected";

/** These cannot change without someone acting, so the schedule stops retrying that grant. */
const NON_RETRYABLE: Readonly<Record<DelegationRenewalCode, boolean>> = {
  "signer-required": false,
  "parent-expiring": false,
  revoked: true,
  "not-found": true,
  "node-unreachable": false,
  refused: true,
  unexpected: false,
};

const NEXT_STEP: Readonly<Record<DelegationRenewalCode, string>> = {
  "signer-required": "Sign in as the account that issued this grant (or restore its session), then renew again.",
  "parent-expiring": "The issuing session ends before the renewed grant could. Renew the session first (a new sign-in, or an owner renewal lease), then renew again.",
  revoked: "This grant was revoked. Issue a new one if access is still wanted.",
  "not-found": "No grant with this id was issued by this session. Check the id and the signed-in account.",
  "node-unreachable": "The node could not be reached. It will be retried; check connectivity if this persists.",
  refused: "This grant cannot be renewed as it was issued. Issue a new grant with the authority you want.",
  unexpected: "Renewal failed unexpectedly. It will be retried; report it if this persists.",
};

/** A renewal failure with a stable code, whether another attempt can help, and what to do next. */
export class DelegationRenewalError extends Error {
  readonly code: DelegationRenewalCode;
  readonly cid: string | undefined;
  readonly retryable: boolean;
  readonly nextStep: string;
  constructor(code: DelegationRenewalCode, message: string, options: { cid?: string } = {}) {
    super(message);
    this.name = "DelegationRenewalError";
    this.code = code;
    this.cid = options.cid;
    this.retryable = !NON_RETRYABLE[code];
    this.nextStep = NEXT_STEP[code];
  }
}

function renewalError(code: DelegationRenewalCode, message: string, cid?: string): DelegationRenewalError {
  return new DelegationRenewalError(code, message, cid === undefined ? {} : { cid });
}

/** Map anything thrown by the host onto a renewal code. Messages of unknown errors are not copied. */
function classify(error: unknown, cid: string | undefined): DelegationRenewalError {
  if (error instanceof DelegationRenewalError) return error;
  if (error instanceof SessionExpiredError) {
    return renewalError("parent-expiring", "The issuing session has expired or is about to.", cid);
  }
  if (error instanceof CaveatedDelegationUnsupportedError) {
    return renewalError("refused", "This grant carries caveats the SDK cannot reproduce exactly.", cid);
  }
  if (error instanceof PermissionNotInManifestError) {
    return renewalError("refused", "The issuing session no longer holds the authority this grant needs.", cid);
  }
  const status = httpStatusOf(error);
  if (status === 401 || status === 403) {
    return renewalError("refused", `The node refused the request (HTTP ${status}).`, cid);
  }
  if (status !== undefined && (status >= 500 || status === 408 || status === 425 || status === 429)) {
    return renewalError("node-unreachable", `The node answered HTTP ${status}.`, cid);
  }
  const name = error instanceof Error ? error.name : "";
  if (name === "TypeError" || name === "AbortError" || name === "TimeoutError") {
    return renewalError("node-unreachable", "The node could not be reached.", cid);
  }
  return renewalError("unexpected", "Renewal failed unexpectedly.", cid);
}

function httpStatusOf(error: unknown): number | undefined {
  if (typeof error !== "object" || error === null) return undefined;
  const direct = (error as { status?: unknown }).status;
  if (typeof direct === "number") return direct;
  const meta = (error as { meta?: { status?: unknown } }).meta?.status;
  return typeof meta === "number" ? meta : undefined;
}

// ── State ───────────────────────────────────────────────────────────────────────────────────

/** What is remembered about renewing one issued grant. Contains the successor's signed payload: protect it like a credential. */
export interface RenewalRecord {
  v: 1;
  /** The grant being superseded. */
  cid: string;
  /** Set before signing, cleared when the successor is active. A leftover one means a crash mid-renewal. */
  attempt?: { id: string; startedAt: string };
  successor?: {
    cid: string;
    expiresAt: string;
    /** `serializeDelegation` of the prepared successor, kept until delivered so a restart can hand it over again. */
    grant?: string;
    activatedAt?: string;
    /** The successor was read back from the node and matched the predecessor's authority. */
    verified?: boolean;
    deliveredAt?: string;
  };
  failures: number;
  lastError?: { code: DelegationRenewalCode; message: string; at: string };
  nextAttemptAt?: string;
  latched?: boolean;
  atRiskAt?: string;
  previousRevokedAt?: string;
  /**
   * Whether the holder of THIS grant may not re-delegate it, when the SDK issued it as a renewal (or was told).
   * The node does not report this for an existing grant, so it is remembered here for the next renewal.
   */
  terminal?: boolean;
}

/**
 * Where renewal state lives. `withLock` must exclude every other holder of the same key, including other
 * processes when the store is shared. {@link MemoryRenewalStateStore} is per process; `FileRenewalStateStore`
 * (`@tinycloud/node-sdk`) is shared across processes; browsers pass an IndexedDB/`navigator.locks` store.
 */
export interface RenewalStateStore {
  read(key: string): Promise<RenewalRecord | undefined>;
  write(key: string, record: RenewalRecord): Promise<void>;
  withLock<T>(key: string, fn: () => Promise<T>): Promise<T>;
}

export class MemoryRenewalStateStore implements RenewalStateStore {
  private readonly records = new Map<string, string>();
  private readonly tails = new Map<string, Promise<unknown>>();

  async read(key: string): Promise<RenewalRecord | undefined> {
    const raw = this.records.get(key);
    return raw === undefined ? undefined : (JSON.parse(raw) as RenewalRecord);
  }

  async write(key: string, record: RenewalRecord): Promise<void> {
    this.records.set(key, JSON.stringify(record));
  }

  async withLock<T>(key: string, fn: () => Promise<T>): Promise<T> {
    const previous = this.tails.get(key) ?? Promise.resolve();
    const run = previous.then(fn, fn);
    const tail = run.then(() => undefined, () => undefined);
    this.tails.set(key, tail);
    try {
      return await run;
    } finally {
      if (this.tails.get(key) === tail) this.tails.delete(key);
    }
  }
}

// ── Host ────────────────────────────────────────────────────────────────────────────────────

/** What the renewer needs from a signed-in node. {@link TinyCloudNode.delegations} builds one over itself. */
export interface DelegationRenewalHost {
  /** Names the state: renewal records of different issuers never meet. */
  issuerDid(): string;
  /** Every delegation this session's key issued, every status. Throws with a numeric `status` on an HTTP refusal. */
  listIssued(): Promise<AccountDelegationRecord[]>;
  /** The issuing session: `undefined` when there is none, `expiresAt` null when it never expires. */
  parent(): { expiresAt: Date | null } | undefined;
  /** Whether the issued grant lets its holder re-delegate; `undefined` when the node does not say. */
  allowsSubDelegation(cid: string): Promise<boolean | undefined>;
  issue(
    did: string,
    permissions: PermissionEntry[],
    options: { expiry: number; disableSubDelegation: boolean; onPrepared: (prepared: PortableDelegation) => Promise<void> },
  ): Promise<PortableDelegation>;
  /** Revoke one issued grant; throws when the node refuses. */
  revoke(cid: string): Promise<void>;
  now(): number;
}

// ── Public shapes ───────────────────────────────────────────────────────────────────────────

export interface RenewOptions {
  /** Lifetime of the new grant from now: `"30d"` or milliseconds. Default: the old grant's own lifetime. */
  expiry?: string | number;
  /** Revoke the old grant once the successor is recorded. Default false: the old one just expires. */
  revokePrevious?: boolean;
  /**
   * Whether the holder of the new grant may not re-delegate it. Required only when the node does not say how
   * the old grant was issued; it is never guessed.
   */
  disableSubDelegation?: boolean;
  /** Where this renewal is remembered. Default: this node's in-memory store, which does not survive a restart. */
  store?: RenewalStateStore;
}

export interface RenewalResult {
  outcome: "renewed" | "adopted-existing";
  /** The grant that was renewed. */
  supersedes: string;
  successorCid: string;
  expiresAt: Date;
  /** The signed successor. Absent only when an existing successor was found on the node and no copy is held. */
  grant?: PortableDelegation;
  /** The requested lifetime was cut short by the issuing session's own end. */
  cappedByParent: boolean;
  previousRevoked: boolean;
}

export interface DelegationRenewalFailure {
  cid: string | undefined;
  error: DelegationRenewalError;
  /** When the schedule will try again; absent when it will not. */
  retryAt?: Date;
}

export interface RenewAllOptions extends RenewOptions {
  /** Renew grants ending within this window. Default `"3d"`. */
  within?: string | number;
  /** Only grants for which this returns true. */
  filter?: (record: AccountDelegationRecord) => boolean;
}

export interface RenewAllResult {
  renewed: RenewalResult[];
  adopted: RenewalResult[];
  failed: DelegationRenewalFailure[];
  skipped: Array<{ cid: string; reason: "not-due" | "inactive" | "filtered" | "sensitive" }>;
}

export interface ScheduleOptions {
  /** Renew a grant once it is within this long of its end. Default `"3d"`. */
  before?: string | number;
  /** How often to check. Default `"5m"`; `before` must be at least twice this. */
  every?: string | number;
  filter?: (record: AccountDelegationRecord) => boolean;
  /** Lifetime of each new grant. Default: the old grant's own lifetime. */
  expiry?: string | number;
  revokePrevious?: boolean;
  /** The choice to make when the node does not say whether the old grants were terminal. See {@link RenewOptions.disableSubDelegation}. */
  disableSubDelegation?: boolean;
  /**
   * Hand the new grant to whoever needs it. A holder cannot use a re-issued grant until it has it. Called at
   * least once per successor (again after a restart if the first call did not complete), so be idempotent on
   * `successorCid`. When it rejects, the successor is kept and delivery is retried; nothing is revoked.
   */
  onRenewed?: (result: RenewalResult) => void | Promise<void>;
  /** A renewal attempt failed. Never called for a failure the schedule will not surface again. */
  onFailure?: (failure: DelegationRenewalFailure) => void | Promise<void>;
  /** Once per grant, when it is within a third of `before` of its end and still has no live successor. */
  onAtRisk?: (info: { cid: string; expiresAt: Date; lastError?: DelegationRenewalError }) => void | Promise<void>;
  /** Default: this node's in-memory store. Pass a durable store to survive restarts. */
  store?: RenewalStateStore;
  backoff?: { baseMs?: number; maxMs?: number };
}

export type GrantRenewalState = "ok" | "due" | "renewed" | "backoff" | "latched";

export interface ScheduleStatus {
  running: boolean;
  lastCheckAt: Date | undefined;
  grants: Array<{
    cid: string;
    expiresAt: Date;
    state: GrantRenewalState;
    successorCid?: string;
    failures: number;
    lastError?: { code: DelegationRenewalCode; message: string; at: string };
    nextAttemptAt?: Date;
  }>;
}

export interface TickReport {
  checked: number;
  renewed: RenewalResult[];
  adopted: RenewalResult[];
  failed: DelegationRenewalFailure[];
}

export interface RenewalSchedule {
  /** Stop checking and wait for any renewal in flight. Safe to call twice. */
  stop(): Promise<void>;
  status(): ScheduleStatus;
  /** One check now, in step with the timer's own (never overlapping). */
  runOnce(): Promise<TickReport>;
}

export interface DelegationRenewal {
  renew(grant: string | { cid: string }, options?: RenewOptions): Promise<RenewalResult>;
  renewAll(options?: RenewAllOptions): Promise<RenewAllResult>;
  scheduleRenewal(options?: ScheduleOptions): RenewalSchedule;
}

/** The renewal half of {@link TinyCloudNode.delegations}. `scheduleRenewal` is async because the renewer loads on first use. */
export interface DelegationRenewalApi {
  renew(grant: string | { cid: string }, options?: RenewOptions): Promise<RenewalResult>;
  renewAll(options?: RenewAllOptions): Promise<RenewAllResult>;
  scheduleRenewal(options?: ScheduleOptions): Promise<RenewalSchedule>;
}

export interface DelegationRenewalDeps {
  store?: RenewalStateStore;
  random?: () => number;
  timers?: {
    setTimeout(fn: () => void, ms: number): unknown;
    clearTimeout(handle: unknown): void;
  };
}

// ── Authority comparison ────────────────────────────────────────────────────────────────────

function stable(value: unknown): string {
  if (Array.isArray(value)) return `[${value.map(stable).join(",")}]`;
  if (typeof value === "object" && value !== null) {
    const entries = Object.entries(value as Record<string, unknown>)
      .filter(([, item]) => item !== undefined)
      .sort(([left], [right]) => (left < right ? -1 : left > right ? 1 : 0));
    return `{${entries.map(([key, item]) => `${JSON.stringify(key)}:${stable(item)}`).join(",")}}`;
  }
  return JSON.stringify(value);
}

function hasCaveats(entry: AccountDelegationRecord["resources"][number]): boolean {
  return entry.caveats.some((caveat) => Object.keys(caveat).length > 0);
}

/** Per-action equality including caveats: a subset is not "the same authority". */
function authorityOf(record: AccountDelegationRecord): string {
  const tuples = record.resources.flatMap((entry) =>
    entry.actions.map((action) => stable({
      resource: entry.resource,
      action,
      caveats: hasCaveats(entry) ? entry.caveats : [],
    })));
  return stable([...new Set(tuples)].sort());
}

function bareDid(did: string): string {
  const fragment = did.indexOf("#");
  return fragment === -1 ? did : did.slice(0, fragment);
}

/** Rebuild what `delegateTo` needs from an issued record. Throws `refused` for authority it cannot reproduce. */
function permissionsOf(record: AccountDelegationRecord): PermissionEntry[] {
  if (record.resources.length === 0) {
    throw renewalError("refused", "This grant lists no authority to reproduce.", record.cid);
  }
  return record.resources.map((entry) => {
    if (hasCaveats(entry)) {
      throw renewalError("refused", "This grant carries caveats the SDK cannot reproduce exactly.", record.cid);
    }
    const { space, path } = parseCanonicalRecapResource(entry.resource);
    const service = entry.resource.slice(space.length + 1).split("/")[0];
    if (!service) {
      throw renewalError("refused", "This grant names a resource the SDK cannot read.", record.cid);
    }
    return { service: `tinycloud.${service}`, space, path, actions: [...entry.actions] };
  });
}

/**
 * Secret and decryption grants are never renewed by this helper: extending them is an owner decision
 * (renewal policy D7), not a background chore. They are skipped by `renewAll` and the schedule, and refused by `renew`.
 */
function isSensitive(record: AccountDelegationRecord): boolean {
  return record.resources.some((entry) =>
    entry.resource.startsWith("urn:tinycloud:encryption:")
    || entry.actions.some((action) => action.startsWith("tinycloud.encryption/"))
    || /:secrets\//.test(entry.resource));
}

function defaultLifetimeMs(record: AccountDelegationRecord): number {
  const start = record.issuedAt?.getTime();
  const end = record.expiresAt?.getTime();
  return start !== undefined && end !== undefined && end > start ? end - start : DEFAULT_DELEGATION_EXPIRY_MS;
}

function isActive(record: AccountDelegationRecord, now: number): boolean {
  const end = record.expiresAt?.getTime();
  return record.status === "active" && end !== undefined && end > now;
}

function freshState(cid: string): RenewalRecord {
  return { v: 1, cid, failures: 0 };
}

// ── Engine ──────────────────────────────────────────────────────────────────────────────────

export function createDelegationRenewal(host: DelegationRenewalHost, deps: DelegationRenewalDeps = {}): DelegationRenewal {
  const defaultStore = deps.store ?? new MemoryRenewalStateStore();
  const random = deps.random ?? Math.random;
  const timers = deps.timers ?? {
    setTimeout: (fn: () => void, ms: number) => {
      const handle = setTimeout(fn, ms);
      (handle as { unref?: () => void }).unref?.();
      return handle;
    },
    clearTimeout: (handle: unknown) => clearTimeout(handle as number),
  };

  const keyFor = (store: RenewalStateStore, cid: string): { store: RenewalStateStore; key: string } => ({
    store,
    key: `${host.issuerDid()}|${cid}`,
  });

  /** The node's list of what this session issued; a missing session is `signer-required`, not an opaque failure. */
  async function listIssued(): Promise<AccountDelegationRecord[]> {
    if (!host.parent()) throw renewalError("signer-required", "No issuing session is signed in.");
    return host.listIssued();
  }

  /** Runs with the per-CID lock held. */
  async function renewLocked(
    store: RenewalStateStore,
    key: string,
    record: AccountDelegationRecord,
    snapshot: AccountDelegationRecord[],
    options: RenewOptions,
  ): Promise<RenewalResult> {
    const cid = record.cid;
    const now = host.now();
    const state = (await store.read(key)) ?? freshState(cid);

    if (isSensitive(record)) {
      throw renewalError("refused", "Secret and decryption grants are not renewed automatically; the owner approves a new one.", cid);
    }
    if (record.status === "revoked" || record.status === "ancestor_revoked") {
      throw renewalError("revoked", "This grant was revoked.", cid);
    }
    const parent = host.parent();
    if (!parent) throw renewalError("signer-required", "No issuing session is signed in.", cid);

    const lifetimeMs = options.expiry !== undefined ? resolveExpiryMs(options.expiry) : defaultLifetimeMs(record);
    const wanted = now + lifetimeMs;
    const parentEnd = parent.expiresAt === null ? undefined : wholeSecondExpiry(parent.expiresAt).getTime();
    const target = parentEnd === undefined ? wanted : Math.min(wanted, parentEnd);
    const currentEnd = Math.max(record.expiresAt?.getTime() ?? 0, now);
    if (target <= currentEnd + 1000) {
      if (parentEnd !== undefined && parentEnd <= currentEnd + 1000) {
        throw renewalError("parent-expiring", "The issuing session ends no later than this grant.", cid);
      }
      throw renewalError("refused", "The requested lifetime does not extend this grant.", cid);
    }

    // Reconcile first: a successor from an earlier attempt (or another process) is adopted, never re-signed.
    const records = state.successor === undefined && state.attempt === undefined ? snapshot : await listIssued();
    const existing = findSuccessor(record, records, state, target);
    if (existing !== undefined) {
      const grant = state.successor?.cid === existing.cid && state.successor.grant !== undefined
        ? deserializeDelegation(state.successor.grant)
        : undefined;
      state.successor = {
        cid: existing.cid,
        expiresAt: (existing.expiresAt as Date).toISOString(),
        ...(state.successor?.cid === existing.cid && state.successor.grant !== undefined ? { grant: state.successor.grant } : {}),
        activatedAt: state.successor?.activatedAt ?? new Date(now).toISOString(),
        verified: true,
        ...(state.successor?.cid === existing.cid && state.successor.deliveredAt !== undefined
          ? { deliveredAt: state.successor.deliveredAt }
          : {}),
      };
      state.attempt = undefined;
      await store.write(key, state);
      const previousRevoked = options.revokePrevious === true ? await revokePrevious(store, key, state, cid) : false;
      return {
        outcome: "adopted-existing",
        supersedes: cid,
        successorCid: existing.cid,
        expiresAt: existing.expiresAt as Date,
        ...(grant === undefined ? {} : { grant }),
        cappedByParent: false,
        previousRevoked,
      };
    }

    const permissions = permissionsOf(record);
    let allowsSub: boolean | undefined;
    if (options.disableSubDelegation !== undefined) {
      allowsSub = !options.disableSubDelegation;
    } else if (state.terminal !== undefined) {
      allowsSub = !state.terminal;
    } else {
      try {
        allowsSub = await host.allowsSubDelegation(cid);
      } catch (error) {
        throw classify(error, cid);
      }
    }
    if (allowsSub === undefined) {
      throw renewalError(
        "refused",
        "The node does not say whether this grant lets its holder re-delegate; pass disableSubDelegation (true: it may not, false: it may) for the first renewal, and later renewals remember it.",
        cid,
      );
    }

    // Written before signing: a crash from here on leaves evidence for the next run to reconcile.
    state.attempt = { id: `${now.toString(36)}-${Math.floor(random() * 1e9).toString(36)}`, startedAt: new Date(now).toISOString() };
    await store.write(key, state);

    let grant: PortableDelegation;
    try {
      grant = await host.issue(bareDid(record.delegateDid), permissions, {
        expiry: target - now,
        disableSubDelegation: !allowsSub,
        // Fails closed: when the record cannot be written, the successor is not activated.
        onPrepared: async (prepared) => {
          state.successor = { cid: prepared.cid, expiresAt: prepared.expiry.toISOString(), grant: serializeDelegation(prepared) };
          await store.write(key, state);
        },
      });
    } catch (error) {
      throw classify(error, cid);
    }

    state.successor = {
      cid: grant.cid,
      expiresAt: grant.expiry.toISOString(),
      grant: serializeDelegation(grant),
      activatedAt: new Date(host.now()).toISOString(),
    };
    state.attempt = undefined;
    state.failures = 0;
    delete state.lastError;
    delete state.nextAttemptAt;
    state.latched = false;
    await store.write(key, state);
    // The node will not say how the new grant was issued either; the next renewal reads it from here.
    await store.write(keyFor(store, grant.cid).key, { v: 1, cid: grant.cid, failures: 0, terminal: !allowsSub });

    // The successor must be the same authority for the same holder before anyone is handed it.
    let listed: AccountDelegationRecord[];
    try {
      listed = await listIssued();
    } catch (error) {
      throw classify(error, cid);
    }
    const created = listed.find((item) => item.cid === grant.cid);
    if (created === undefined) {
      throw renewalError("unexpected", "The new grant is not listed by the node yet; it will be checked again.", cid);
    }
    if (bareDid(created.delegateDid) !== bareDid(record.delegateDid) || authorityOf(created) !== authorityOf(record)) {
      await host.revoke(grant.cid).catch(() => undefined);
      delete state.successor;
      await store.write(key, state);
      throw renewalError("refused", "The new grant did not match the old one, so it was revoked and not delivered.", cid);
    }
    state.successor.verified = true;
    await store.write(key, state);

    const previousRevoked = options.revokePrevious === true ? await revokePrevious(store, key, state, cid) : false;
    return {
      outcome: "renewed",
      supersedes: cid,
      successorCid: grant.cid,
      expiresAt: grant.expiry,
      grant,
      cappedByParent: grant.expiry.getTime() < wanted - 1500,
      previousRevoked,
    };
  }

  /** A grant is only revoked after its successor is on record; a refusal leaves the old one to expire. */
  async function revokePrevious(store: RenewalStateStore, key: string, state: RenewalRecord, cid: string): Promise<boolean> {
    if (state.successor === undefined) return false;
    try {
      await host.revoke(cid);
    } catch {
      return false;
    }
    state.previousRevokedAt = new Date(host.now()).toISOString();
    await store.write(key, state);
    return true;
  }

  function findSuccessor(
    record: AccountDelegationRecord,
    records: AccountDelegationRecord[],
    state: RenewalRecord,
    target: number,
  ): AccountDelegationRecord | undefined {
    const now = host.now();
    const oldEnd = record.expiresAt?.getTime() ?? 0;
    const wantedAuthority = authorityOf(record);
    const matches = records.filter((item) =>
      item.cid !== record.cid
      && isActive(item, now)
      && bareDid(item.delegateDid) === bareDid(record.delegateDid)
      && (item.expiresAt as Date).getTime() > oldEnd
      && (state.successor?.cid === item.cid || (item.expiresAt as Date).getTime() >= target - ADOPTION_TOLERANCE_MS)
      && authorityOf(item) === wantedAuthority
      && (state.successor?.cid === item.cid
        || record.issuedAt === null || item.issuedAt === null || item.issuedAt.getTime() >= record.issuedAt.getTime()));
    matches.sort((left, right) => (right.expiresAt as Date).getTime() - (left.expiresAt as Date).getTime());
    return matches[0];
  }

  async function renew(target: string | { cid: string }, options: RenewOptions = {}): Promise<RenewalResult> {
    const cid = typeof target === "string" ? target : target.cid;
    if (typeof cid !== "string" || cid.length === 0) {
      throw renewalError("not-found", "A grant id is required.");
    }
    const { store, key } = keyFor(options.store ?? defaultStore, cid);
    try {
      return await store.withLock(key, async () => {
        const records = await listIssued();
        const record = records.find((item) => item.cid === cid);
        if (record === undefined) throw renewalError("not-found", "No grant with this id was issued by this session.", cid);
        return renewLocked(store, key, record, records, options);
      });
    } catch (error) {
      throw classify(error, cid);
    }
  }

  async function renewAll(options: RenewAllOptions = {}): Promise<RenewAllResult> {
    const within = resolveExpiryMs(options.within ?? DEFAULT_BEFORE);
    let records: AccountDelegationRecord[];
    try {
      records = await listIssued();
    } catch (error) {
      throw classify(error, undefined);
    }
    const result: RenewAllResult = { renewed: [], adopted: [], failed: [], skipped: [] };
    const now = host.now();
    for (const record of records) {
      if (!isActive(record, now)) { result.skipped.push({ cid: record.cid, reason: "inactive" }); continue; }
      if (isSensitive(record)) { result.skipped.push({ cid: record.cid, reason: "sensitive" }); continue; }
      if (options.filter && !options.filter(record)) { result.skipped.push({ cid: record.cid, reason: "filtered" }); continue; }
      if ((record.expiresAt as Date).getTime() - now > within) { result.skipped.push({ cid: record.cid, reason: "not-due" }); continue; }
      const { store, key } = keyFor(options.store ?? defaultStore, record.cid);
      try {
        const renewed = await store.withLock(key, () => renewLocked(store, key, record, records, options));
        (renewed.outcome === "renewed" ? result.renewed : result.adopted).push(renewed);
      } catch (error) {
        result.failed.push({ cid: record.cid, error: classify(error, record.cid) });
      }
    }
    return result;
  }

  function backoffMs(failures: number, backoff: { baseMs?: number; maxMs?: number } | undefined): number {
    const base = backoff?.baseMs ?? 30_000;
    const max = backoff?.maxMs ?? 15 * MINUTE_MS;
    const raw = Math.min(max, base * 2 ** Math.max(0, failures - 1));
    return Math.max(1, Math.round(raw * (0.8 + random() * 0.4)));
  }

  function scheduleRenewal(options: ScheduleOptions = {}): RenewalSchedule {
    const before = resolveExpiryMs(options.before ?? DEFAULT_BEFORE);
    const every = resolveExpiryMs(options.every ?? DEFAULT_EVERY);
    if (before < every * 2) {
      throw new Error("scheduleRenewal: `before` must be at least twice `every`, or a grant can expire between checks");
    }
    const store = options.store ?? defaultStore;
    const renewOptions: RenewOptions = {
      ...(options.expiry === undefined ? {} : { expiry: options.expiry }),
      ...(options.disableSubDelegation === undefined ? {} : { disableSubDelegation: options.disableSubDelegation }),
      // Revoking waits for the successor to be delivered; see renewAndDeliver().
    };
    let stopped = false;
    let timer: unknown;
    let running: Promise<TickReport> | undefined;
    let lastCheckAt: Date | undefined;
    let tickFailures = 0;
    let snapshot: ScheduleStatus["grants"] = [];

    async function safely(fn: (() => void | Promise<void>) | undefined): Promise<void> {
      if (!fn) return;
      try { await fn(); } catch { /* a handler's failure must not stop the schedule */ }
    }

    async function surface(failure: DelegationRenewalFailure): Promise<void> {
      await safely(options.onFailure ? () => options.onFailure!(failure) : undefined);
    }

    async function recordFailure(cid: string, error: DelegationRenewalError): Promise<DelegationRenewalFailure> {
      const { key } = keyFor(store, cid);
      const retryAt = await store.withLock(key, async (): Promise<Date | undefined> => {
        const state = (await store.read(key)) ?? freshState(cid);
        state.failures += 1;
        state.lastError = { code: error.code, message: error.message, at: new Date(host.now()).toISOString() };
        let next: Date | undefined;
        if (error.retryable) {
          next = new Date(host.now() + backoffMs(state.failures, options.backoff));
          state.nextAttemptAt = next.toISOString();
        } else {
          state.latched = true;
          delete state.nextAttemptAt;
        }
        await store.write(key, state);
        return next;
      });
      return { cid, error, ...(retryAt === undefined ? {} : { retryAt }) };
    }

    async function markAtRisk(record: AccountDelegationRecord, remaining: number): Promise<void> {
      if (remaining > before / 3) return;
      const { key } = keyFor(store, record.cid);
      // `null`: already announced; otherwise the last error to carry (possibly none).
      const announce = await store.withLock(key, async (): Promise<{ lastError?: DelegationRenewalError } | null> => {
        const state = (await store.read(key)) ?? freshState(record.cid);
        if (state.atRiskAt !== undefined) return null;
        state.atRiskAt = new Date(host.now()).toISOString();
        await store.write(key, state);
        return state.lastError ? { lastError: renewalError(state.lastError.code, state.lastError.message, record.cid) } : {};
      });
      if (announce === null) return;
      await safely(options.onAtRisk
        ? () => options.onAtRisk!({ cid: record.cid, expiresAt: record.expiresAt as Date, ...announce })
        : undefined);
    }

    /** Deliver under the per-CID lock so two schedulers never hand over the same successor twice at once. */
    async function renewAndDeliver(record: AccountDelegationRecord, records: AccountDelegationRecord[]): Promise<RenewalResult> {
      const { key } = keyFor(store, record.cid);
      return store.withLock(key, async () => {
        const result = await renewLocked(store, key, record, records, renewOptions);
        const state = (await store.read(key)) ?? freshState(record.cid);
        if (state.successor !== undefined && state.successor.deliveredAt === undefined) {
          if (result.grant !== undefined && options.onRenewed) {
            try {
              await options.onRenewed(result);
            } catch {
              throw renewalError("unexpected", "The new grant was made but its delivery failed; delivery will be retried.", record.cid);
            }
          }
          state.successor.deliveredAt = new Date(host.now()).toISOString();
          delete state.successor.grant;
          await store.write(key, state);
          if (options.revokePrevious === true) {
            result.previousRevoked = await revokePrevious(store, key, state, record.cid);
          }
        }
        return result;
      });
    }

    async function tick(): Promise<TickReport> {
      const report: TickReport = { checked: 0, renewed: [], adopted: [], failed: [] };
      let records: AccountDelegationRecord[];
      try {
        records = await listIssued();
        tickFailures = 0;
      } catch (error) {
        tickFailures += 1;
        const failure: DelegationRenewalFailure = {
          cid: undefined,
          error: classify(error, undefined),
          retryAt: new Date(host.now() + backoffMs(tickFailures, options.backoff)),
        };
        report.failed.push(failure);
        await surface(failure);
        return report;
      }
      lastCheckAt = new Date(host.now());
      const grants: ScheduleStatus["grants"] = [];
      for (const record of records) {
        const now = host.now();
        if (!isActive(record, now)) continue;
        if (isSensitive(record)) continue;
        if (options.filter && !options.filter(record)) continue;
        report.checked += 1;
        const end = (record.expiresAt as Date).getTime();
        const remaining = end - now;
        const { key } = keyFor(store, record.cid);
        const state = (await store.read(key)) ?? freshState(record.cid);
        const entry: ScheduleStatus["grants"][number] = {
          cid: record.cid,
          expiresAt: record.expiresAt as Date,
          state: "ok",
          failures: state.failures,
          ...(state.lastError ? { lastError: state.lastError } : {}),
          ...(state.nextAttemptAt ? { nextAttemptAt: new Date(state.nextAttemptAt) } : {}),
          ...(state.successor ? { successorCid: state.successor.cid } : {}),
        };
        grants.push(entry);
        if (remaining > before) continue;
        const delivered = state.successor?.deliveredAt !== undefined
          && Date.parse(state.successor.expiresAt) - now > before;
        if (delivered) { entry.state = "renewed"; continue; }
        if (state.latched === true) {
          entry.state = "latched";
          await markAtRisk(record, remaining);
          continue;
        }
        if (state.nextAttemptAt !== undefined && Date.parse(state.nextAttemptAt) > now) {
          entry.state = "backoff";
          await markAtRisk(record, remaining);
          continue;
        }
        entry.state = "due";
        try {
          const result = await renewAndDeliver(record, records);
          (result.outcome === "renewed" ? report.renewed : report.adopted).push(result);
          entry.state = "renewed";
          entry.successorCid = result.successorCid;
          entry.failures = 0;
          delete entry.lastError;
          delete entry.nextAttemptAt;
        } catch (error) {
          const failure = await recordFailure(record.cid, classify(error, record.cid));
          report.failed.push(failure);
          entry.state = failure.error.retryable ? "backoff" : "latched";
          entry.failures += 1;
          entry.lastError = { code: failure.error.code, message: failure.error.message, at: new Date(host.now()).toISOString() };
          if (failure.retryAt) entry.nextAttemptAt = failure.retryAt;
          await surface(failure);
          await markAtRisk(record, remaining);
        }
      }
      snapshot = grants;
      return report;
    }

    function runOnce(): Promise<TickReport> {
      const prior = running;
      const next = (prior === undefined ? Promise.resolve() : prior.then(() => undefined, () => undefined))
        .then(() => tick());
      running = next;
      const clear = () => { if (running === next) running = undefined; };
      next.then(clear, clear);
      return next;
    }

    function arm(delay: number): void {
      if (stopped) return;
      timer = timers.setTimeout(() => {
        timer = undefined;
        void runOnce().then(
          (report) => arm(report.failed.some((failure) => failure.cid === undefined)
            ? backoffMs(Math.max(1, tickFailures), options.backoff)
            : every),
          () => arm(every),
        );
      }, delay);
    }
    arm(0);

    return {
      async stop() {
        stopped = true;
        if (timer !== undefined) { timers.clearTimeout(timer); timer = undefined; }
        await (running ?? Promise.resolve()).catch(() => undefined);
      },
      status() {
        return { running: !stopped, lastCheckAt, grants: snapshot.map((grant) => ({ ...grant })) };
      },
      runOnce,
    };
  }

  return { renew, renewAll, scheduleRenewal };
}
