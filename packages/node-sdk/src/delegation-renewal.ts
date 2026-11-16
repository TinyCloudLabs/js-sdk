/**
 * Fresh re-issue of the delegations this session's key issued, and a schedule that does it ahead of expiry.
 *
 * `renew` signs a NEW delegation to the same delegate with the same authority and a later expiry. The old
 * one is untouched: it stays valid until its own expiry (renewing never shortens anything), and revoking it
 * is a separate call (`delegationManager.revokeIssued`, or the explicit `revokePrevious` option).
 *
 * What it will not do:
 * - Bring back what was withdrawn. A predecessor the node lists as revoked, or whose ancestor is revoked,
 *   is refused (`revoked`) and its renewable mark is cleared, from a listing read right before signing.
 * - Widen. The request is rebuilt from the NODE's record of the signed delegation (never from the local
 *   state file, which holds no scope), the successor is read back from the node and compared with that
 *   record (delegate, issuer, resources, actions, caveats) before it is returned, and anything the SDK cannot
 *   reproduce exactly (caveats, an unknown terminal marker) is refused.
 * - Adopt a lookalike. A successor found on the node is adopted only if its issuer is this session key, its
 *   delegate and authority equal the predecessor's, it is active and it ends later; anything else is ignored
 *   (reported as a reason code only).
 * - Renew without limit. `renewAll` and `scheduleRenewal` act only on grants the issuer marked renewable
 *   with `markRenewable` (default horizon 30 days, optional renewal count), the mark passes to each
 *   successor with its horizon, and a schedule ends itself at its own `until`/`maxRenewals`.
 * - Outlive its signer. The issuing session key signs (the session-key UCAN path, within what the session was
 *   approved for); it never asks a wallet or OpenKey and never escalates. A child ends at its parent's whole
 *   second, and a parent that is about to end is reported (`parent-expiring`) rather than renewed short.
 *
 * State: a record per superseded CID, written before signing and again when the successor is prepared,
 * under a per-CID lock. It holds CIDs, timestamps, codes and intent only: never grant bytes, keys or
 * leases. A new grant that could not be delivered is kept in memory for retries in this process; after a
 * crash it is withdrawn and a new one is signed, not recovered from disk. A restart asks the node what it has
 * issued and adopts a verified existing successor instead of signing a second one.
 *
 * Nothing here puts a grant payload, key or lease in an error message.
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
import type { PortableDelegation } from "./delegation";
import { DEFAULT_DELEGATION_EXPIRY_MS, resolveExpiryMs, wholeSecondExpiry } from "./delegateToHelpers";

const MINUTE_MS = 60_000;
const DEFAULT_BEFORE = "3d";
const DEFAULT_EVERY = "5m";
/** How long a mark or a schedule lasts when the caller does not say. */
const DEFAULT_HORIZON = "30d";
/** A successor within this much of the target already satisfies the request. */
const ADOPTION_TOLERANCE_MS = MINUTE_MS;

export type DelegationRenewalCode =
  | "signer-required"
  | "parent-expiring"
  | "revoked"
  | "not-found"
  | "node-unreachable"
  | "refused"
  | "sensitive-needs-approval"
  | "unexpected";

/** True: nothing short of someone acting can change the outcome, so the schedule stops retrying that grant. */
const NON_RETRYABLE: Readonly<Record<DelegationRenewalCode, boolean>> = {
  "signer-required": false,
  "parent-expiring": false,
  revoked: true,
  "not-found": true,
  "node-unreachable": false,
  refused: true,
  "sensitive-needs-approval": true,
  unexpected: false,
};

const NEXT_STEP: Readonly<Record<DelegationRenewalCode, string>> = {
  "signer-required": "Sign in as the account that issued this grant (or restore its session), then renew again.",
  "parent-expiring": "The issuing session ends before the renewed grant could. Sign in again (or renew the session, e.g. with an owner renewal lease), then renew again.",
  revoked: "This grant was revoked, so it will not be renewed. Issue a new one if access is still wanted.",
  "not-found": "No grant with this id was issued by this session. Check the id and the signed-in account.",
  "node-unreachable": "The node could not be reached. It will be retried; check connectivity if this persists.",
  refused: "This grant cannot be renewed as it was issued. Issue a new grant with the authority you want.",
  "sensitive-needs-approval": "This grant reaches secrets or decryption. Renewing it needs the owner's approval through the sensitive-access warning: ask the owner to approve a new grant.",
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
export function classify(error: unknown, cid: string | undefined): DelegationRenewalError {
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

/**
 * What is remembered about renewing one issued grant. CIDs, timestamps, codes and intent only: no grant
 * bytes, keys, leases or scope. It is a writable file for anyone with access to it; nothing here is
 * authority, and scope is always re-read from the node.
 */
export interface RenewalRecord {
  v: 1;
  /** The grant being superseded. */
  cid: string;
  /** Set before signing, cleared when the successor is active. A leftover one means a crash mid-renewal. */
  attempt?: { id: string; startedAt: string };
  successor?: {
    cid: string;
    expiresAt: string;
    activatedAt?: string;
    /** The successor was read back from the node and matched the predecessor's authority. */
    verified?: boolean;
    deliveredAt?: string;
  };
  failures: number;
  lastError?: { code: DelegationRenewalCode; at: string };
  nextAttemptAt?: string;
  latched?: boolean;
  atRiskAt?: string;
  previousRevokedAt?: string;
  /**
   * Whether the holder of THIS grant may not re-delegate it, when the SDK issued it as a renewal (or was told).
   * The node does not report this for an existing grant, so it is remembered here for the next renewal.
   */
  terminal?: boolean;
  /** `terminal` was assumed (the marker could not be read), not learned: an explicit choice may still override it. */
  terminalAssumed?: boolean;
  /** The issuer marked this grant renewable: until when, and how many renewals are left (absent: no count limit). */
  renewable?: { until: string; remaining?: number };
  /** The lease this issuer signed for THIS grant (leases module): its CID and end only, never the signed token. */
  lease?: { cid: string; end: string };
}

/**
 * Where renewal state lives. `withLock` must exclude every other holder of the same key, including other
 * processes when the store is shared. {@link MemoryRenewalStateStore} is per process; `FileRenewalStateStore`
 * (`@tinycloud/node-sdk/delegation-renewal-file-store`) is shared across processes; browsers pass an
 * IndexedDB/`navigator.locks` store.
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
  /** This session key's DID. Names the state, and is the issuer a successor must carry. */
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
  /**
   * Whether renewing this secret/decrypt-bearing grant is approved (renewal policy D7). The node-backed host answers
   * with `derivedSensitiveApproval` (the parent's signed recap carries it AND the parent has a live, node-verified
   * lease). A host may only make that stricter; absent means never.
   */
  sensitiveApproved?(record: AccountDelegationRecord): boolean | Promise<boolean>;
  now(): number;
}

// ── Public shapes ───────────────────────────────────────────────────────────────────────────

/** A point in time: a Date, a duration from now (`"30d"`), or milliseconds from now. */
export type Horizon = Date | string | number;

/**
 * What to renew: a grant id, or the grant itself. Passing the grant (a `PortableDelegation`, which carries its
 * signed `delegationHeader`) lets the renewal COPY how it was issued (whether its holder may re-delegate)
 * from the signed bytes instead of assuming.
 */
export type RenewTarget = string | { cid: string; delegationHeader?: { Authorization?: string } };

export interface RenewOptions {
  /** Lifetime of the new grant from now: `"30d"` or milliseconds. Default: the old grant's own lifetime. */
  expiry?: string | number;
  /**
   * Revoke the old grant once the new one is recorded and handed over. Default false: the old one stays valid
   * until its own expiry. Revoking is otherwise a separate call.
   */
  revokePrevious?: boolean;
  /**
   * Whether the holder of the new grant may not re-delegate it. The node does not say how an existing grant
   * was issued, so the first renewal of one the SDK has not renewed before needs this; later renewals of its
   * successors remember it.
   */
  disableSubDelegation?: boolean;
  /**
   * Let the holder of the new grant re-delegate it (`true`), or not (`false`, same as `disableSubDelegation: true`).
   * Where the old grant's signed form or the node shows how it was issued, that is copied exactly and `true` can
   * never widen a terminal grant. Where it cannot be read, the new grant is TERMINAL unless this says otherwise.
   */
  allowSubDelegation?: boolean;
  /** Where this renewal is remembered. Default: this node's in-memory store, which does not survive a restart. */
  store?: RenewalStateStore;
  /**
   * Hand the new grant to its holder, over the channel the original used. Called before the grant is recorded
   * as delivered; when it rejects the grant is kept in memory for the next attempt in this process. Without
   * it, the returned result IS the hand-over: lose it and the successor must be revoked and renewed again.
   */
  onRenewed?: (result: RenewalResult) => void | Promise<void>;
  /** A candidate successor was ignored: its CID and a reason code, never its contents. */
  onIgnored?: (info: { cid: string; reason: "issuer-mismatch" }) => void;
}

export interface RenewalResult {
  outcome: "renewed" | "adopted-existing";
  /** The grant that was renewed. */
  supersedes: string;
  successorCid: string;
  expiresAt: Date;
  /**
   * The signed successor. Present for a grant made by this call or still undelivered in this process; absent
   * when the successor was already handed over (or found on the node with no copy held).
   */
  grant?: PortableDelegation;
  /** The requested lifetime was cut short by the issuing session's own end. */
  cappedByParent: boolean;
  previousRevoked: boolean;
  /** Whether the holder may pass the new grant on, and where that came from. Set when a new grant was signed. */
  subDelegation?: {
    allowed: boolean;
    source: "signed-bytes" | "remembered" | "node" | "chosen" | "assumed-terminal";
    /** Said on the first renewal of a grant whose marker could not be read: what was assumed and how to change it. */
    note?: string;
  };
}

export interface DelegationRenewalFailure {
  cid: string | undefined;
  error: DelegationRenewalError;
  /** When the schedule will try again; absent when it will not. */
  retryAt?: Date;
}

export interface MarkRenewableOptions {
  /** Stop renewing after this point. Default `"30d"`. */
  until?: Horizon;
  /** Stop after this many renewals of the chain (the mark passes to each successor with one fewer). Default: no count limit. */
  maxRenewals?: number;
  store?: RenewalStateStore;
}

export interface RenewableMark {
  cid: string;
  until: Date;
  /** Renewals left, absent when only the date limits it. */
  remaining?: number;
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
  skipped: Array<{ cid: string; reason: "not-due" | "inactive" | "filtered" | "sensitive-needs-approval" | "not-marked" }>;
}

export interface ScheduleOptions {
  /** Renew a grant once it is within this long of its end. Default `"3d"`. */
  before?: string | number;
  /** How often to check. Default `"5m"`; `before` must be at least twice this. */
  every?: string | number;
  /** The schedule ends itself here. Default 30 days from now: there is no unbounded schedule. */
  until?: Horizon;
  /** The schedule ends itself after this many renewals it made. Default: no count limit. */
  maxRenewals?: number;
  filter?: (record: AccountDelegationRecord) => boolean;
  /** Lifetime of each new grant. Default: the old grant's own lifetime. */
  expiry?: string | number;
  revokePrevious?: boolean;
  /** See {@link RenewOptions.disableSubDelegation}. */
  disableSubDelegation?: boolean;
  /** See {@link RenewOptions.allowSubDelegation}. */
  allowSubDelegation?: boolean;
  /**
   * Hand the new grant to its holder. A holder cannot use a re-issued grant until it has it. When it rejects
   * the grant is kept in memory and delivery is retried; nothing is revoked. After a crash the undelivered
   * grant is withdrawn and a new one is signed.
   */
  onRenewed?: (result: RenewalResult) => void | Promise<void>;
  /** A renewal attempt failed. */
  onFailure?: (failure: DelegationRenewalFailure) => void | Promise<void>;
  /** Once per grant, when it is within a third of `before` of its end and still has no live successor. CID, code and time only. */
  onAtRisk?: (info: { cid: string; expiresAt: Date; code?: DelegationRenewalCode }) => void | Promise<void>;
  /** The schedule ended itself. */
  onEnded?: (reason: "until" | "max-renewals") => void | Promise<void>;
  /** See {@link RenewOptions.onIgnored}. */
  onIgnored?: (info: { cid: string; reason: "issuer-mismatch" }) => void;
  /** Default: this node's in-memory store. Pass a durable store to survive restarts. */
  store?: RenewalStateStore;
  backoff?: { baseMs?: number; maxMs?: number };
}

export type GrantRenewalState = "ok" | "due" | "renewed" | "backoff" | "latched";

export interface ScheduleStatus {
  running: boolean;
  endedBy?: "until" | "max-renewals";
  lastCheckAt: Date | undefined;
  renewals: number;
  grants: Array<{
    cid: string;
    expiresAt: Date;
    state: GrantRenewalState;
    successorCid?: string;
    failures: number;
    lastError?: { code: DelegationRenewalCode; at: string };
    nextAttemptAt?: Date;
  }>;
}

export interface TickReport {
  /** Marked grants looked at. */
  checked: number;
  /** Active grants the issuer never marked renewable: left alone. */
  unmarked: number;
  /** Marked-or-not grants that reach secrets or decryption without the owner's approval: never renewed. */
  sensitive: number;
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
  renew(grant: RenewTarget, options?: RenewOptions): Promise<RenewalResult>;
  renewAll(options?: RenewAllOptions): Promise<RenewAllResult>;
  scheduleRenewal(options?: ScheduleOptions): RenewalSchedule;
  markRenewable(grant: string | { cid: string }, options?: MarkRenewableOptions): Promise<RenewableMark>;
  stopRenewing(grant: string | { cid: string }, options?: { store?: RenewalStateStore }): Promise<void>;
}

/** The renewal half of {@link TinyCloudNode.delegations}. `scheduleRenewal` is async because the renewer loads on first use. */
export interface DelegationRenewalApi {
  renew(grant: RenewTarget, options?: RenewOptions): Promise<RenewalResult>;
  renewAll(options?: RenewAllOptions): Promise<RenewAllResult>;
  scheduleRenewal(options?: ScheduleOptions): Promise<RenewalSchedule>;
  markRenewable(grant: string | { cid: string }, options?: MarkRenewableOptions): Promise<RenewableMark>;
  stopRenewing(grant: string | { cid: string }, options?: { store?: RenewalStateStore }): Promise<void>;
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


/** The two spellings of the same choice may not disagree. Checked before any work, as a plain argument error. */
function assertChoiceConsistent(options: { allowSubDelegation?: boolean; disableSubDelegation?: boolean }): void {
  if (
    options.allowSubDelegation !== undefined && options.disableSubDelegation !== undefined
    && options.allowSubDelegation === options.disableSubDelegation
  ) {
    throw new Error("allowSubDelegation and disableSubDelegation contradict each other");
  }
}
const TERMINAL_FACT_KEY = "xyz.tinycloud.policy/delegationMode";

function decodeBase64Url(text: string): string {
  const padded = text.replace(/-/g, "+").replace(/_/g, "/").padEnd(Math.ceil(text.length / 4) * 4, "=");
  const binary = atob(padded);
  return new TextDecoder().decode(Uint8Array.from(binary, (char) => char.charCodeAt(0)));
}

/**
 * What a compact UCAN's signed payload says about onward delegation (the node's "terminal" fact), with its
 * issuer and audience so the caller can check the bytes are this grant's. `undefined` when it cannot be read:
 * not a compact UCAN, bad encoding, or facts that are not an array. Never throws.
 */
function signedDelegationFacts(authorization: string): { terminal: boolean; iss?: string; aud?: string } | undefined {
  const parts = authorization.replace(/^Bearer\s+/i, "").trim().split(".");
  if (parts.length !== 3 || parts.some((part) => part.length === 0)) return undefined;
  let payload: unknown;
  try {
    payload = JSON.parse(decodeBase64Url(parts[1]!));
  } catch {
    return undefined;
  }
  if (typeof payload !== "object" || payload === null || Array.isArray(payload)) return undefined;
  const { fct, iss, aud } = payload as { fct?: unknown; iss?: unknown; aud?: unknown };
  if (fct !== undefined && !Array.isArray(fct)) return undefined;
  const terminal = (fct ?? []).some((fact: unknown) =>
    typeof fact === "object" && fact !== null && (fact as Record<string, unknown>)[TERMINAL_FACT_KEY] === "terminal");
  return {
    terminal,
    ...(typeof iss === "string" ? { iss } : {}),
    ...(typeof aud === "string" ? { aud } : {}),
  };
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
 * Secret and decryption grants are renewed only with the owner's D7 approval (see `derivedSensitiveApproval`):
 * otherwise `renew` and `markRenewable` refuse them, `renewAll` skips them and a schedule only counts them.
 */
export function isSensitive(record: AccountDelegationRecord): boolean {
  return record.resources.some(isSensitiveEntry);
}

/** What the parent's own signed recap grants: resource → ability → caveats, as `parseSignedSiweCacao` returns it. */
export type SignedAttenuation = Readonly<Record<string, Readonly<Record<string, unknown>>>>;

function isSensitiveEntry(entry: AccountDelegationRecord["resources"][number]): boolean {
  return entry.resource.startsWith("urn:tinycloud:encryption:")
    || entry.actions.some((action) => action.startsWith("tinycloud.encryption/"))
    || /:secrets\//.test(entry.resource);
}

/** True when `parent` names the same resource as `child`, or a path above it (whole path segments only). */
function resourceCovers(parent: string, child: string): boolean {
  if (parent === child) return true;
  const base = parent.endsWith("/") ? parent : `${parent}/`;
  return child.startsWith(base);
}

/**
 * Renewal policy D7, derived (never a flag): a secret or decrypt grant may be renewed only when (1) the parent's own
 * SIGNED recap already carries every sensitive ability the grant carries, on the same network or path with the same
 * actions (child ⊆ parent), AND (2) the node confirms the parent's renewal lease is live right now AND not stopped.
 * Both reads come from the node at the time, never from a stored lease, and (2) FAILS CLOSED: a read that throws,
 * answers nothing, or cannot tell a stopped lease apart (`leaseNotStopped` resolves anything but `true`) means "not
 * approved".
 */
export async function derivedSensitiveApproval(input: {
  record: AccountDelegationRecord;
  parentAttenuation: SignedAttenuation | undefined;
  /** Seconds since the epoch of the parent's node-verified effective end; throws or returns undefined when there is no live lease. */
  leaseEffectiveEnd: () => Promise<number | undefined>;
  /** `true` only when the node confirms the lease is not stopped. `undefined`: the read cannot tell. */
  leaseNotStopped: () => Promise<boolean | undefined>;
  now: number;
}): Promise<boolean> {
  const { record, parentAttenuation } = input;
  if (parentAttenuation === undefined) return false;
  for (const entry of record.resources.filter(isSensitiveEntry)) {
    const covered = Object.entries(parentAttenuation).some(([resource, abilities]) =>
      resourceCovers(resource, entry.resource)
      && entry.actions.every((action) => Array.isArray(abilities[action])));
    if (!covered) return false;
  }
  try {
    const end = await input.leaseEffectiveEnd();
    if (end === undefined || !Number.isFinite(end) || end * 1000 <= input.now) return false;
    return (await input.leaseNotStopped()) === true;
  } catch {
    return false;
  }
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

/** A mark still allows renewing: its date has not passed and it has renewals left. */
function markUsable(state: RenewalRecord | undefined, now: number): boolean {
  const mark = state?.renewable;
  return mark !== undefined && Date.parse(mark.until) > now && (mark.remaining === undefined || mark.remaining > 0);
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
  /** New grants not yet handed over, in this process only. Never written to a store. */
  const pending = new Map<string, PortableDelegation>();

  const keyFor = (store: RenewalStateStore, cid: string): { store: RenewalStateStore; key: string } => ({
    store,
    key: `${host.issuerDid()}|${cid}`,
  });

  function horizon(value: Horizon | undefined, fallback: string): number {
    if (value instanceof Date) return value.getTime();
    return host.now() + resolveExpiryMs(value ?? fallback);
  }

  /** The node's list of what this session issued; a missing session is `signer-required`, not an opaque failure. */
  async function listIssued(): Promise<AccountDelegationRecord[]> {
    if (!host.parent()) throw renewalError("signer-required", "No issuing session is signed in.");
    return host.listIssued();
  }

  /** True when the grant reaches secrets or decryption and the owner has not approved renewing it (renewal policy D7). */
  async function sensitiveBlocked(record: AccountDelegationRecord): Promise<boolean> {
    if (!isSensitive(record)) return false;
    return (await host.sensitiveApproved?.(record)) !== true;
  }

  /** A successor from an earlier attempt (or another process), verified, never re-signed. */
  function findSuccessor(
    record: AccountDelegationRecord,
    records: AccountDelegationRecord[],
    state: RenewalRecord,
    target: number,
    ignored: (info: { cid: string; reason: "issuer-mismatch" }) => void,
  ): AccountDelegationRecord | undefined {
    const now = host.now();
    const oldEnd = record.expiresAt?.getTime() ?? 0;
    const wantedAuthority = authorityOf(record);
    const issuer = bareDid(host.issuerDid());
    const matches: AccountDelegationRecord[] = [];
    for (const item of records) {
      const own = state.successor?.cid === item.cid;
      if (
        item.cid === record.cid
        || !isActive(item, now)
        || bareDid(item.delegateDid) !== bareDid(record.delegateDid)
        || (item.expiresAt as Date).getTime() <= oldEnd
        || (!own && (item.expiresAt as Date).getTime() < target - ADOPTION_TOLERANCE_MS)
        || authorityOf(item) !== wantedAuthority
        || (!own && record.issuedAt !== null && item.issuedAt !== null && item.issuedAt.getTime() < record.issuedAt.getTime())
      ) continue;
      if (bareDid(item.delegatorDid) !== issuer) {
        ignored({ cid: item.cid, reason: "issuer-mismatch" });
        continue;
      }
      matches.push(item);
    }
    matches.sort((left, right) => (right.expiresAt as Date).getTime() - (left.expiresAt as Date).getTime());
    return matches[0];
  }

  /** A grant is only revoked after its successor is on record; a refusal leaves the old one to expire. */
  async function revokePredecessor(store: RenewalStateStore, key: string, state: RenewalRecord, cid: string): Promise<boolean> {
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

  /** Runs with the per-CID lock held. Reads a fresh listing itself: the caller's may be stale. */
  async function renewLocked(
    store: RenewalStateStore,
    key: string,
    cid: string,
    options: RenewOptions & { signed?: string },
  ): Promise<RenewalResult> {
    const state = (await store.read(key)) ?? freshState(cid);
    const records = await listIssued();
    const record = records.find((item) => item.cid === cid);
    if (record === undefined) throw renewalError("not-found", "No grant with this id was issued by this session.", cid);
    if (await sensitiveBlocked(record)) {
      delete state.renewable;
      await store.write(key, state);
      throw renewalError("sensitive-needs-approval", "This grant reaches secrets or decryption and the owner has not approved renewing it.", cid);
    }
    // Never bring back what the owner withdrew: not this grant, not one under a revoked ancestor.
    if (record.status === "revoked" || record.status === "ancestor_revoked") {
      delete state.renewable;
      await store.write(key, state);
      throw renewalError("revoked", "This grant was revoked.", cid);
    }
    const now = host.now();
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

    const ignore = options.onIgnored ?? (() => undefined);
    let existing = findSuccessor(record, records, state, target, ignore);
    if (existing !== undefined) {
      const own = state.successor?.cid === existing.cid;
      if (own && state.successor?.deliveredAt === undefined && !pending.has(existing.cid)) {
        // Made by an earlier run that never handed it over, and nothing of it survives to hand over now (grant
        // bytes are never stored). Withdraw it and sign a new one.
        await host.revoke(existing.cid).catch(() => undefined);
        delete state.successor;
        await store.write(key, state);
        existing = undefined;
      }
    }
    if (existing !== undefined) {
      const known = state.successor?.cid === existing.cid ? state.successor : undefined;
      state.successor = {
        cid: existing.cid,
        expiresAt: (existing.expiresAt as Date).toISOString(),
        activatedAt: known?.activatedAt ?? new Date(now).toISOString(),
        verified: true,
        // Found on the node with no record of handing it over and no copy: nothing left to hand over.
        deliveredAt: known?.deliveredAt ?? (pending.has(existing.cid) ? undefined : new Date(now).toISOString()),
      };
      if (state.successor.deliveredAt === undefined) delete state.successor.deliveredAt;
      state.attempt = undefined;
      await store.write(key, state);
      const grant = pending.get(existing.cid);
      return {
        outcome: "adopted-existing",
        supersedes: cid,
        successorCid: existing.cid,
        expiresAt: existing.expiresAt as Date,
        ...(grant === undefined ? {} : { grant }),
        cappedByParent: false,
        previousRevoked: false,
      };
    }

    const permissions = permissionsOf(record);
    // How the old grant was issued: copy it exactly where it can be read, otherwise TERMINAL (never widen).
    const explicitAllow = options.allowSubDelegation ?? (options.disableSubDelegation === undefined ? undefined : !options.disableSubDelegation);
    let known: { terminal: boolean; source: "signed-bytes" | "remembered" | "node" } | undefined;
    const signedFacts = options.signed === undefined ? undefined : signedDelegationFacts(options.signed);
    if (
      signedFacts !== undefined
      && (signedFacts.aud === undefined || bareDid(signedFacts.aud) === bareDid(record.delegateDid))
      && (signedFacts.iss === undefined || bareDid(signedFacts.iss) === bareDid(host.issuerDid()))
    ) {
      known = { terminal: signedFacts.terminal, source: "signed-bytes" };
    } else if (state.terminal !== undefined && state.terminalAssumed !== true) {
      known = { terminal: state.terminal, source: "remembered" };
    } else {
      try {
        const fromNode = await host.allowsSubDelegation(cid);
        if (fromNode !== undefined) known = { terminal: !fromNode, source: "node" };
      } catch (error) {
        throw classify(error, cid);
      }
    }
    let terminal: boolean;
    let subSource: NonNullable<RenewalResult["subDelegation"]>["source"];
    if (known !== undefined) {
      if (explicitAllow === true && known.terminal) {
        throw renewalError("refused", "This grant was issued so its holder may not re-delegate it; renewing cannot widen that.", cid);
      }
      // An explicit "terminal" may narrow a grant that was re-delegable; otherwise the known marker is copied.
      terminal = known.terminal || explicitAllow === false;
      subSource = explicitAllow === false && !known.terminal ? "chosen" : known.source;
    } else if (explicitAllow !== undefined) {
      terminal = !explicitAllow;
      subSource = "chosen";
    } else {
      terminal = true;
      subSource = "assumed-terminal";
    }
    const subNote = subSource === "assumed-terminal" && state.terminal === undefined
      ? "How this grant was issued could not be read, so the renewed grant is terminal: its holder cannot pass it on. Pass allowSubDelegation: true to allow that."
      : undefined;

    // Written before signing: a crash from here on leaves evidence for the next run to reconcile.
    state.attempt = { id: `${now.toString(36)}-${Math.floor(random() * 1e9).toString(36)}`, startedAt: new Date(now).toISOString() };
    await store.write(key, state);

    let grant: PortableDelegation;
    try {
      grant = await host.issue(bareDid(record.delegateDid), permissions, {
        expiry: target - now,
        disableSubDelegation: terminal,
        // Fails closed: when the record cannot be written, the successor is not activated.
        onPrepared: async (prepared) => {
          state.successor = { cid: prepared.cid, expiresAt: prepared.expiry.toISOString() };
          await store.write(key, state);
        },
      });
    } catch (error) {
      throw classify(error, cid);
    }
    pending.set(grant.cid, grant);

    state.successor = { cid: grant.cid, expiresAt: grant.expiry.toISOString(), activatedAt: new Date(host.now()).toISOString() };
    state.attempt = undefined;
    state.failures = 0;
    delete state.lastError;
    delete state.nextAttemptAt;
    state.latched = false;
    await store.write(key, state);

    // The successor must be the same authority for the same holder, from the same issuer, before anyone is handed it.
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
    if (
      bareDid(created.delegateDid) !== bareDid(record.delegateDid)
      || bareDid(created.delegatorDid) !== bareDid(host.issuerDid())
      || authorityOf(created) !== authorityOf(record)
    ) {
      await host.revoke(grant.cid).catch(() => undefined);
      pending.delete(grant.cid);
      delete state.successor;
      await store.write(key, state);
      throw renewalError("refused", "The new grant did not match the old one, so it was revoked and not delivered.", cid);
    }
    state.successor.verified = true;
    await store.write(key, state);

    // The successor carries what the node will not tell us later, and the mark with one renewal fewer.
    const mark = state.renewable;
    const remaining = mark?.remaining === undefined ? undefined : mark.remaining - 1;
    await store.write(keyFor(store, grant.cid).key, {
      v: 1,
      cid: grant.cid,
      failures: 0,
      terminal,
      ...(subSource === "assumed-terminal" ? { terminalAssumed: true } : {}),
      ...(mark !== undefined && (remaining === undefined || remaining > 0)
        ? { renewable: { until: mark.until, ...(remaining === undefined ? {} : { remaining }) } }
        : {}),
    });
    return {
      outcome: "renewed",
      subDelegation: { allowed: !terminal, source: subSource, ...(subNote === undefined ? {} : { note: subNote }) },
      supersedes: cid,
      successorCid: grant.cid,
      expiresAt: grant.expiry,
      grant,
      cappedByParent: grant.expiry.getTime() < wanted - 1500,
      previousRevoked: false,
    };
  }

  /** Renew, hand the successor over, and only then (if asked) revoke the old one. Runs under the per-CID lock. */
  async function renewOne(store: RenewalStateStore, key: string, cid: string, options: RenewOptions & { signed?: string }): Promise<RenewalResult> {
    const result = await renewLocked(store, key, cid, options);
    const state = (await store.read(key)) ?? freshState(cid);
    if (state.successor?.cid !== result.successorCid || state.successor.deliveredAt !== undefined) return result;
    if (result.grant !== undefined && options.onRenewed) {
      try {
        await options.onRenewed(result);
      } catch {
        throw renewalError("unexpected", "The new grant was made but its delivery failed; delivery will be retried.", cid);
      }
    }
    state.successor.deliveredAt = new Date(host.now()).toISOString();
    await store.write(key, state);
    pending.delete(result.successorCid);
    if (options.revokePrevious === true) result.previousRevoked = await revokePredecessor(store, key, state, cid);
    return result;
  }

  function targetCid(target: string | { cid: string }): string {
    const cid = typeof target === "string" ? target : target.cid;
    if (typeof cid !== "string" || cid.length === 0) throw renewalError("not-found", "A grant id is required.");
    return cid;
  }

  async function renew(target: RenewTarget, options: RenewOptions = {}): Promise<RenewalResult> {
    assertChoiceConsistent(options);
    const cid = targetCid(target);
    const signed = typeof target === "string" ? undefined : target.delegationHeader?.Authorization;
    const { store, key } = keyFor(options.store ?? defaultStore, cid);
    try {
      return await store.withLock(key, () => renewOne(store, key, cid, signed === undefined ? options : { ...options, signed }));
    } catch (error) {
      throw classify(error, cid);
    }
  }

  async function markRenewable(target: string | { cid: string }, options: MarkRenewableOptions = {}): Promise<RenewableMark> {
    const cid = targetCid(target);
    if (options.maxRenewals !== undefined && (!Number.isInteger(options.maxRenewals) || options.maxRenewals < 1)) {
      throw new Error("markRenewable: maxRenewals must be a positive whole number");
    }
    const until = horizon(options.until, DEFAULT_HORIZON);
    if (until <= host.now()) throw new Error("markRenewable: `until` is already past");
    const { store, key } = keyFor(options.store ?? defaultStore, cid);
    try {
      return await store.withLock(key, async () => {
        const record = (await listIssued()).find((item) => item.cid === cid);
        if (record === undefined) throw renewalError("not-found", "No grant with this id was issued by this session.", cid);
        if (await sensitiveBlocked(record)) {
          throw renewalError("sensitive-needs-approval", "This grant reaches secrets or decryption and the owner has not approved renewing it.", cid);
        }
        if (record.status === "revoked" || record.status === "ancestor_revoked") {
          throw renewalError("revoked", "This grant was revoked.", cid);
        }
        const state = (await store.read(key)) ?? freshState(cid);
        state.renewable = { until: new Date(until).toISOString(), ...(options.maxRenewals === undefined ? {} : { remaining: options.maxRenewals }) };
        state.latched = false;
        await store.write(key, state);
        return { cid, until: new Date(until), ...(options.maxRenewals === undefined ? {} : { remaining: options.maxRenewals }) };
      });
    } catch (error) {
      throw classify(error, cid);
    }
  }

  async function stopRenewing(target: string | { cid: string }, options: { store?: RenewalStateStore } = {}): Promise<void> {
    const cid = targetCid(target);
    const { store, key } = keyFor(options.store ?? defaultStore, cid);
    await store.withLock(key, async () => {
      const state = await store.read(key);
      if (state?.renewable === undefined) return;
      delete state.renewable;
      await store.write(key, state);
    });
  }

  async function renewAll(options: RenewAllOptions = {}): Promise<RenewAllResult> {
    assertChoiceConsistent(options);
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
      if (await sensitiveBlocked(record)) { result.skipped.push({ cid: record.cid, reason: "sensitive-needs-approval" }); continue; }
      if (options.filter && !options.filter(record)) { result.skipped.push({ cid: record.cid, reason: "filtered" }); continue; }
      const { store, key } = keyFor(options.store ?? defaultStore, record.cid);
      if (!markUsable(await store.read(key), now)) { result.skipped.push({ cid: record.cid, reason: "not-marked" }); continue; }
      if ((record.expiresAt as Date).getTime() - now > within) { result.skipped.push({ cid: record.cid, reason: "not-due" }); continue; }
      try {
        const renewed = await store.withLock(key, () => renewOne(store, key, record.cid, options));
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
    assertChoiceConsistent(options);
    const before = resolveExpiryMs(options.before ?? DEFAULT_BEFORE);
    const every = resolveExpiryMs(options.every ?? DEFAULT_EVERY);
    if (before < every * 2) {
      throw new Error("scheduleRenewal: `before` must be at least twice `every`, or a grant can expire between checks");
    }
    if (options.maxRenewals !== undefined && (!Number.isInteger(options.maxRenewals) || options.maxRenewals < 1)) {
      throw new Error("scheduleRenewal: maxRenewals must be a positive whole number");
    }
    const until = horizon(options.until, DEFAULT_HORIZON);
    if (until <= host.now()) throw new Error("scheduleRenewal: `until` is already past");
    const store = options.store ?? defaultStore;
    const renewOptions: RenewOptions = {
      store,
      ...(options.expiry === undefined ? {} : { expiry: options.expiry }),
      ...(options.disableSubDelegation === undefined ? {} : { disableSubDelegation: options.disableSubDelegation }),
      ...(options.allowSubDelegation === undefined ? {} : { allowSubDelegation: options.allowSubDelegation }),
      ...(options.revokePrevious === undefined ? {} : { revokePrevious: options.revokePrevious }),
      ...(options.onRenewed === undefined ? {} : { onRenewed: options.onRenewed }),
      ...(options.onIgnored === undefined ? {} : { onIgnored: options.onIgnored }),
    };
    let stopped = false;
    let endedBy: "until" | "max-renewals" | undefined;
    let timer: unknown;
    let running: Promise<TickReport> | undefined;
    let lastCheckAt: Date | undefined;
    let tickFailures = 0;
    let renewals = 0;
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
        state.lastError = { code: error.code, at: new Date(host.now()).toISOString() };
        let next: Date | undefined;
        if (error.retryable) {
          next = new Date(host.now() + backoffMs(state.failures, options.backoff));
          state.nextAttemptAt = next.toISOString();
        } else {
          state.latched = true;
          delete state.nextAttemptAt;
        }
        // A withdrawn grant stops being renewed for good, not just until someone looks.
        if (error.code === "revoked" || error.code === "sensitive-needs-approval") delete state.renewable;
        await store.write(key, state);
        return next;
      });
      return { cid, error, ...(retryAt === undefined ? {} : { retryAt }) };
    }

    async function markAtRisk(record: AccountDelegationRecord, remaining: number): Promise<void> {
      if (remaining > before / 3) return;
      const { key } = keyFor(store, record.cid);
      // `null`: already announced; otherwise the last error code to carry (possibly none).
      const announce = await store.withLock(key, async (): Promise<{ code?: DelegationRenewalCode } | null> => {
        const state = (await store.read(key)) ?? freshState(record.cid);
        if (state.atRiskAt !== undefined) return null;
        state.atRiskAt = new Date(host.now()).toISOString();
        await store.write(key, state);
        return state.lastError ? { code: state.lastError.code } : {};
      });
      if (announce === null) return;
      await safely(options.onAtRisk
        ? () => options.onAtRisk!({ cid: record.cid, expiresAt: record.expiresAt as Date, ...announce })
        : undefined);
    }

    async function end(reason: "until" | "max-renewals"): Promise<void> {
      if (endedBy !== undefined) return;
      endedBy = reason;
      stopped = true;
      if (timer !== undefined) { timers.clearTimeout(timer); timer = undefined; }
      await safely(options.onEnded ? () => options.onEnded!(reason) : undefined);
    }

    async function tick(): Promise<TickReport> {
      const report: TickReport = { checked: 0, unmarked: 0, sensitive: 0, renewed: [], adopted: [], failed: [] };
      if (host.now() >= until) { await end("until"); return report; }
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
        if (endedBy !== undefined) break;
        const now = host.now();
        if (!isActive(record, now)) continue;
        if (options.filter && !options.filter(record)) continue;
        const { key } = keyFor(store, record.cid);
        const state = (await store.read(key)) ?? freshState(record.cid);
        if (await sensitiveBlocked(record)) {
          if (markUsable(state, now) && state.latched !== true) {
            // A mark that should not exist (the state file is writable by anyone with the directory): refuse once, loudly.
            const failure = await recordFailure(record.cid, renewalError("sensitive-needs-approval", "This grant reaches secrets or decryption and the owner has not approved renewing it.", record.cid));
            report.failed.push(failure);
            await surface(failure);
          } else {
            report.sensitive += 1;
          }
          continue;
        }
        if (!markUsable(state, now)) { report.unmarked += 1; continue; }
        report.checked += 1;
        const end_ = (record.expiresAt as Date).getTime();
        const remaining = end_ - now;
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
          const result = await store.withLock(key, () => renewOne(store, key, record.cid, renewOptions));
          (result.outcome === "renewed" ? report.renewed : report.adopted).push(result);
          if (result.outcome === "renewed") renewals += 1;
          entry.state = "renewed";
          entry.successorCid = result.successorCid;
          entry.failures = 0;
          delete entry.lastError;
          delete entry.nextAttemptAt;
          if (options.maxRenewals !== undefined && renewals >= options.maxRenewals) await end("max-renewals");
        } catch (error) {
          const failure = await recordFailure(record.cid, classify(error, record.cid));
          report.failed.push(failure);
          entry.state = failure.error.retryable ? "backoff" : "latched";
          entry.failures += 1;
          entry.lastError = { code: failure.error.code, at: new Date(host.now()).toISOString() };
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
        return {
          running: !stopped,
          ...(endedBy === undefined ? {} : { endedBy }),
          lastCheckAt,
          renewals,
          grants: snapshot.map((grant) => ({ ...grant })),
        };
      },
      runOnce,
    };
  }

  return { renew, renewAll, scheduleRenewal, markRenewable, stopRenewing };
}

// ── Node renewal lease, signed by the issuing session key ───────────────────────────────────
//
// A lease lets the NODE extend a grant this key issued, with nobody present, up to the lease end and never past
// the issuing session's own authority. The node verifies and enforces it; this section signs the request and reads
// the state back. It never leases a secret/decrypt grant without the derived D7 approval, never uses a stored
// lease as authority, and controls only leases this key signed. The grant needs a signed start (`nbf`).

const DAY_MS = 86_400_000;
/** The SDK's long-lived UCAN signer (`signCompactUcanRootAuthorization`) stops at 31 days; the node would allow 365. */
const MAX_LEASE_MS = 31 * DAY_MS;
/** A signed `nbf` may sit slightly in the past so a node whose clock runs behind still accepts it. */
const SKEW_SECONDS = 5;
const INVOCATION_SECONDS = 60;
const RENEW_ABILITY = "tinycloud.delegation/renew";

export interface LeaseNodeIdentity {
  /** Audience of the lease: the node's renewal identity. */
  renewerDid: string;
  /** Audience of control invocations: the node's stable DID. */
  nodeDid: string;
}

export interface LeaseHttpResponse {
  status: number;
  body: unknown;
}

export interface DelegationLeaseHost {
  now(): number;
  issuerDid(): string;
  nodeIdentity(): Promise<LeaseNodeIdentity>;
  /** A proofless UCAN signed by the session key. `notBefore`/`expiresAt` are seconds since the epoch. */
  signUcan(input: {
    /** `lease`: a long-lived delegation (up to the lease cap); `invocation`: one minute at most. */
    kind: "lease" | "invocation";
    audienceDid: string;
    attenuation: Readonly<Record<string, Readonly<Record<string, readonly unknown[]>>>>;
    notBefore: number;
    expiresAt: number;
  }): Promise<string>;
  /** POST with an Authorization header; resolves with the status and parsed JSON (or text) whatever the status. */
  post(path: string, body: unknown, authorization: string): Promise<LeaseHttpResponse>;
  /** The grants this key issued, as the node lists them. */
  listIssued(): Promise<AccountDelegationRecord[]>;
  /** What the node says about one grant (effective end and the stamps it has applied). */
  grantStatus(cid: string): Promise<{ effectiveExpiry?: number; renewals: number } | undefined>;
  /** Owner approval for secret/decrypt grants (renewal policy D7), derived from signed data; absent means never. */
  sensitiveApproved?(record: AccountDelegationRecord): boolean | Promise<boolean>;
}

export interface LeaseOptions {
  /** When the lease ends: a Date, epoch milliseconds, or a duration ("30d"). At most 31 days; lease again to go on. */
  until: Date | string | number;
  store?: RenewalStateStore;
}

export interface LeaseResult {
  /** The grant that is leased. */
  grantCid: string;
  leaseCid: string;
  leaseEnd: Date;
}

export interface LeaseStatus {
  grantCid: string;
  leaseCid: string;
  /** `stopped`: the node will not renew the grant until it is enabled again. */
  state: "active" | "stopped";
  generation: number;
  leaseEnd: Date;
  /** What the node reports as the grant's effective end now (informational). */
  nodeEffectiveEnd?: Date;
  /** Renewals the node has applied. */
  renewals: number;
}

export interface LeaseSummary {
  grantCid: string;
  leaseCid: string;
  /** The lease end this key signed. */
  leaseEnd: Date;
}

export interface DelegationLeaseApi {
  lease(grant: string | { cid: string }, options: LeaseOptions): Promise<LeaseResult>;
  leaseStatus(grant: string | { cid: string }, options?: { store?: RenewalStateStore }): Promise<LeaseStatus>;
  stopRenewal(grant: string | { cid: string }, options?: { store?: RenewalStateStore }): Promise<LeaseStatus>;
  enableRenewal(grant: string | { cid: string }, options?: { store?: RenewalStateStore }): Promise<LeaseStatus>;
  /** The leases this key signed, from what is remembered locally: ask the node with `leaseStatus`. */
  leases(options?: { store?: RenewalStateStore }): Promise<LeaseSummary[]>;
}

export interface DelegationLeaseDeps {
  store?: RenewalStateStore;
}

type ControlAbility = "status" | "stop-renewal" | "enable-renewal";

/** The node's lease state moved between the read and the change (HTTP 409): read again, once. */
class LeaseConflict extends DelegationRenewalError {}

const cidOf = (grant: string | { cid: string }): string => (typeof grant === "string" ? grant : grant.cid);

function fail(code: ConstructorParameters<typeof DelegationRenewalError>[0], message: string, cid: string | undefined): DelegationRenewalError {
  return new DelegationRenewalError(code, message, cid === undefined ? {} : { cid });
}

function bodyCode(body: unknown): string | undefined {
  if (typeof body === "object" && body !== null && typeof (body as { code?: unknown }).code === "string") {
    return (body as { code: string }).code;
  }
  return undefined;
}

function bodyText(body: unknown): string {
  if (typeof body === "string") return body;
  return bodyCode(body) ?? "";
}

/** What the node's control codes mean to the caller. Messages carry codes only, never a token. */
function controlFailure(response: LeaseHttpResponse, cid: string): DelegationRenewalError {
  const code = bodyCode(response.body);
  if (response.status === 403 || code === "unauthorized_control") {
    return fail("refused", "Only the key that signed this lease can control it.", cid);
  }
  if (code === "lease_expired" || code === "grant_expired") {
    return fail("refused", `The lease cannot be changed: ${code.replace("_", " ")}.`, cid);
  }
  if (code === "lease_revoked" || code === "grant_revoked") {
    return fail("revoked", `The lease cannot be changed: ${code.replace("_", " ")}.`, cid);
  }
  if (response.status >= 500 || response.status === 408 || response.status === 429) {
    return fail("node-unreachable", `The node answered HTTP ${response.status}.`, cid);
  }
  return fail("refused", `The node refused the lease request (HTTP ${response.status}${code ? `, ${code}` : ""}).`, cid);
}

export function createDelegationLease(host: DelegationLeaseHost, deps: DelegationLeaseDeps = {}): DelegationLeaseApi {
  const defaultStore = deps.store ?? new MemoryRenewalStateStore();
  const keyFor = (cid: string): string => `${host.issuerDid()}|lease|${cid}`;

  async function remembered(store: RenewalStateStore, cid: string): Promise<{ cid: string; end: string } | undefined> {
    return (await store.read(keyFor(cid)))?.lease;
  }

  async function signed(ability: string, resourceCid: string, audienceDid: string, caveat: unknown, notBefore: number, expiresAt: number): Promise<string> {
    return host.signUcan({
      kind: ability === RENEW_ABILITY ? "lease" : "invocation",
      audienceDid,
      attenuation: { [`urn:cid:${resourceCid}`]: { [ability]: [caveat] } },
      notBefore,
      expiresAt,
    });
  }

  async function lease(grant: string | { cid: string }, options: LeaseOptions): Promise<LeaseResult> {
    const cid = cidOf(grant);
    const store = options.store ?? defaultStore;
    const now = host.now();
    const requested = options.until instanceof Date
      ? options.until.getTime()
      : typeof options.until === "string" ? now + resolveExpiryMs(options.until) : options.until;
    if (!Number.isFinite(requested) || requested <= now) {
      throw fail("refused", "A lease must end in the future.", cid);
    }
    if (requested > now + MAX_LEASE_MS) {
      throw fail("refused", "A lease can last at most 31 days. Lease again before it ends to go on.", cid);
    }

    let records: AccountDelegationRecord[];
    try {
      records = await host.listIssued();
    } catch (error) {
      throw classify(error, cid);
    }
    const record = records.find((item) => item.cid === cid);
    if (record === undefined) throw fail("not-found", "No grant with this id was issued by this session.", cid);
    if (record.status === "revoked" || record.status === "ancestor_revoked") {
      throw fail("revoked", "This grant was revoked, so it cannot be leased.", cid);
    }
    const end = record.expiresAt?.getTime();
    if (record.status !== "active" || end === undefined || end <= now) {
      throw fail("refused", "Only a grant that is active now can be leased.", cid);
    }
    if (isSensitive(record) && (await host.sensitiveApproved?.(record)) !== true) {
      throw fail("sensitive-needs-approval", "This grant reaches secrets or decryption and the owner has not approved renewing it.", cid);
    }

    const identity = await host.nodeIdentity().catch((error: unknown) => { throw classify(error, cid); });
    const nowSeconds = Math.floor(now / 1000);
    const authorization = await signed(
      RENEW_ABILITY,
      cid,
      identity.renewerDid,
      {},
      nowSeconds - SKEW_SECONDS,
      Math.floor(requested / 1000),
    );
    let response: LeaseHttpResponse;
    try {
      response = await host.post("/delegate", undefined, authorization);
    } catch (error) {
      throw classify(error, cid);
    }
    if (response.status !== 200) {
      if (/no valid signed anchor/i.test(bodyText(response.body))) {
        throw fail("refused", "This grant has no signed start time, so the node cannot lease it. Issue it with a notBefore.", cid);
      }
      if (response.status >= 500 || response.status === 408 || response.status === 429) {
        throw fail("node-unreachable", `The node answered HTTP ${response.status}.`, cid);
      }
      throw fail("refused", `The node refused the lease (HTTP ${response.status}).`, cid);
    }
    const leaseCid = typeof (response.body as { cid?: unknown } | undefined)?.cid === "string"
      ? (response.body as { cid: string }).cid
      : undefined;
    if (leaseCid === undefined) throw fail("unexpected", "The node did not name the lease it admitted.", cid);

    const leaseEnd = new Date(Math.floor(requested / 1000) * 1000);
    await store.withLock(keyFor(cid), async () => {
      const existing: RenewalRecord = (await store.read(keyFor(cid))) ?? { v: 1, cid, failures: 0 };
      await store.write(keyFor(cid), { ...existing, lease: { cid: leaseCid, end: leaseEnd.toISOString() } });
    });
    return { grantCid: cid, leaseCid, leaseEnd };
  }

  async function control(
    cid: string,
    stored: { cid: string; end: string },
    ability: ControlAbility,
    expectedGeneration?: number,
  ): Promise<LeaseStatus> {
    const identity = await host.nodeIdentity().catch((error: unknown) => { throw classify(error, cid); });
    const nowSeconds = Math.floor(host.now() / 1000);
    const caveat = ability === "status" ? {} : { expectedGeneration };
    const authorization = await signed(
      `tinycloud.delegation/${ability}`,
      stored.cid,
      identity.nodeDid,
      caveat,
      nowSeconds - SKEW_SECONDS,
      nowSeconds - SKEW_SECONDS + INVOCATION_SECONDS,
    );
    const body = { version: 1, leaseCid: stored.cid, ...(ability === "status" ? {} : { expectedGeneration }) };
    let response: LeaseHttpResponse;
    try {
      response = await host.post("/delegation/renewal/state", body, authorization);
    } catch (error) {
      throw classify(error, cid);
    }
    if (response.status === 409 && bodyCode(response.body) === "renewal_state_conflict") {
      throw new LeaseConflict("unexpected", "The lease changed while it was being read.", { cid });
    }
    if (response.status !== 200) throw controlFailure(response, cid);
    const data = response.body as { state?: unknown; generation?: unknown; leaseEnd?: unknown } | undefined;
    if ((data?.state !== "active" && data?.state !== "stopped") || typeof data.generation !== "number") {
      throw fail("unexpected", "The node's lease state could not be read.", cid);
    }
    const leaseEnd = typeof data.leaseEnd === "string" ? new Date(data.leaseEnd) : new Date(stored.end);
    let nodeEffectiveEnd: Date | undefined;
    let renewals = 0;
    try {
      const status = await host.grantStatus(cid);
      if (status?.effectiveExpiry !== undefined) nodeEffectiveEnd = new Date(status.effectiveExpiry * 1000);
      renewals = status?.renewals ?? 0;
    } catch {
      // Informational only: the lease state above is what the node enforces.
    }
    // The informational reads above never decide anything: the lease state is what the node enforces.
    return {
      grantCid: cid,
      leaseCid: stored.cid,
      state: data.state,
      generation: data.generation,
      leaseEnd,
      ...(nodeEffectiveEnd === undefined ? {} : { nodeEffectiveEnd }),
      renewals,
    };
  }

  async function storedLease(store: RenewalStateStore, cid: string): Promise<{ cid: string; end: string }> {
    const stored = await remembered(store, cid);
    if (stored === undefined) {
      throw fail("not-found", "This session has no lease recorded for this grant. It can only control leases it signed.", cid);
    }
    return stored;
  }

  async function leaseStatus(grant: string | { cid: string }, options: { store?: RenewalStateStore } = {}): Promise<LeaseStatus> {
    const cid = cidOf(grant);
    const store = options.store ?? defaultStore;
    return control(cid, await storedLease(store, cid), "status");
  }

  /** Stop or enable: read the generation, change it, and on a conflict read once more and retry once. */
  async function change(grant: string | { cid: string }, target: "stopped" | "active", options: { store?: RenewalStateStore }): Promise<LeaseStatus> {
    const cid = cidOf(grant);
    const store = options.store ?? defaultStore;
    const stored = await storedLease(store, cid);
    const ability: ControlAbility = target === "stopped" ? "stop-renewal" : "enable-renewal";
    for (let attempt = 0; attempt < 2; attempt += 1) {
      const current = await control(cid, stored, "status");
      if (current.state === target) return current;
      try {
        return await control(cid, stored, ability, current.generation);
      } catch (error) {
        if (!(error instanceof LeaseConflict) || attempt === 1) {
          throw error;
        }
      }
    }
    throw fail("unexpected", "The lease changed while it was being read.", cid);
  }

  return {
    lease,
    leaseStatus,
    stopRenewal: (grant, options = {}) => change(grant, "stopped", options),
    enableRenewal: (grant, options = {}) => change(grant, "active", options),
    async leases(options = {}) {
      const store = options.store ?? defaultStore;
      const out: LeaseSummary[] = [];
      for (const record of await host.listIssued()) {
        const stored = await remembered(store, record.cid);
        if (stored !== undefined) out.push({ grantCid: record.cid, leaseCid: stored.cid, leaseEnd: new Date(stored.end) });
      }
      return out;
    },
  };
}
