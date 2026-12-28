import { buildSpaceUri, sameTinyCloudNode } from "@tinycloud/sdk-core";
import { admitOwnerRenewalLease, RENEWAL_LEASE_ORIGINAL_EXPIRED, RENEWAL_RENEWER_CHANGED } from "@tinycloud/sdk-core/delegations/renewal";
import { RENEWAL_ADMISSION_LEAD_MS, verifyOwnerRenewalLease } from "@tinycloud/sdk-core/delegations/renewal-receipt";
import { createHash, createHmac, createPrivateKey, randomBytes, sign, timingSafeEqual } from "node:crypto";
import { chmod, mkdir, readFile, readdir, rename, rm, rmdir, stat, utimes, writeFile } from "node:fs/promises";
import { basename, dirname, join } from "node:path";
import { setTimeout as sleep } from "node:timers/promises";

import {
  activateValidatedRuntimeDelegation,
  deserializeDelegation,
  InvalidRestoredSessionError,
  RuntimeDelegationRejectedError,
  serializeDelegation,
  TinyCloudNode,
  UnsupportedSessionRestoreError,
  isCapabilitySubset,
  principalDidEquals,
  RUNTIME_DELEGATION_REJECTIONS,
  siweRuntimeDelegation,
  signedCompactUcanExpiry,
  type PermissionEntry,
  type PortableDelegation,
  type TinyCloudSession,
} from "@tinycloud/node-sdk";
import { retireSessionKey } from "@tinycloud/node-sdk/session-retire";
import { TCWSessionManager, importKey, initPanicHook } from "@tinycloud/node-sdk-wasm";
import { createOrReusePermissionRequest } from "@tinycloud/operations/artifacts";
import { withNodeDestinationCheck, withTinyCloudStateRoot, type NodeDestinationCheck } from "@tinycloud/operations/state";
import { invokeOperation } from "@tinycloud/operations";
import { liveStoredLease, restoreStoredSession } from "@tinycloud/operations/profile";
import { nodeRevocationOf, operationRetryDescriptor, type NodeRevocation } from "@tinycloud/operations/mcp-authority";
import { tcAppsApprovalMessage, tcAppsApprovalReason } from "@tinycloud/operations/tc-apps";
import {
  APPROVAL_POLL_INTERVAL_MS,
  DEFAULT_LINKS_API_ORIGIN,
  isApprovalClientError,
  type ApprovalClientError,
  type ApprovalRenewal,
} from "@tinycloud/share-envelope/links";
import { nativeOwnerForConnectorGrant, canonicalOwnerDid, NATIVE_GRANT_MAX_LIFETIME_SECONDS } from "./native-auth.js";
import {
  ackOpenKeyResult,
  collectOpenKeyResult,
  createOpenKeyRequest,
  lifetimeSeconds,
  type OpenKeyCollection,
  type OpenKeyEndpoints,
  type OpenKeyRequestState,
} from "./openkey-approval.js";
import { deriveRequesterKey, type RequesterKey, type RequesterLabel } from "./requester-keys.js";
import {
  approvalNodeHost,
  everyRecordedNodeUsable,
  ownerRegistryUrl,
  retirementTargets,
  usableNodeAddress,
  usableNodeOrigin,
  type OwnerRecordOptions,
  type RetirementTargets,
} from "./owner-record.js";
import { retryReadOnConnectionReset } from "./node-keep-alive.js";
import { TC_APPS_CATALOG_READ_ACTIONS, TC_APPS_DISCOVERY_ROOT } from "@tinycloud/operations/tc-apps";
import type { McpAppConnectionAnswer, McpAppConnectionChecker } from "./mcp-app-connection.js";
import type { OAuthGrantPuller } from "./oauth-grant.js";
import { tenantFence } from "./tenant-fence.js";

import type { McpOperationInvocation } from "./tools.js";
const PROFILE = "agent";
const MAX_CALLBACK_BYTES = 256 * 1024;
const PENDING_VERSION = 2;
/** How long a call waits on OpenKey for one approval result. */
const CALL_COLLECTION_TIMEOUT_MS = 3_000;
/** How long a call waits for all of its tenant's approval results; the rest continue in the background. */
const CALL_COLLECTION_BUDGET_MS = 3_000;
const POLL_COLLECTION_TIMEOUT_MS = 10_000;
/** How long a call waits for an approval result being stored: more than the node's 10 s renewal-lease timeout. */
const CLAIM_WAIT_MS = 12_000;
/** The node check of a connect call, and of any other call. */
const CONNECT_PROBE_MS = 10_000;
const SESSION_PROBE_MS = 2_000;
/**
 * One connect call in total: the collection budget (3 s) + the claim wait (12 s) + the node check (10 s). The node
 * check gets what is left of this, so the call cannot outlast it. The one path outside it: when the session is
 * invalid and no claim is in flight the call goes on to create a link, one OpenKey request with its own transport
 * timeout, on top of the budget.
 */
const CONNECT_BUDGET_MS = CALL_COLLECTION_BUDGET_MS + CLAIM_WAIT_MS + CONNECT_PROBE_MS;
/** How long after storing an approval a connect that cannot confirm it says "finishing" rather than "unavailable". */
const RECENT_STORE_MS = 30_000;
const PROBE_TIMED_OUT = Symbol("session probe timed out");
/** Background polls run every 2 s for the first minute, then every 10 s. */
const FAST_POLL_WINDOW_MS = 60_000;
const SLOW_POLL_INTERVAL_MS = 10_000;
/** Approvals polled in the background at once; beyond this, calls collect. */
const MAX_COLLECTION_POLLS = 64;
/** Of those, the most one tenant may hold, so one tenant's links cannot take every slot. */
const MAX_COLLECTION_POLLS_PER_TENANT = 4;
/** How long after its request ends a result may still be collected (OpenKey keeps it 10 minutes). */
const RESULT_COLLECTION_GRACE_MS = 600_000;
/** A claimed result left by a stopped server becomes collectable again after this. */
const PROCESSING_STALE_MS = 120_000;
/**
 * The renewal lease every connection approval asks for. The owner may approve without it; then the
 * grant ends at its signed end and is approved again.
 */
export const BOOTSTRAP_LEASE_SECONDS = 90 * 86_400;
/** How long the signed connection grant lasts unless configured otherwise. Scoped task grants use `delegationExpiry`. */
export const DEFAULT_BOOTSTRAP_GRANT_EXPIRY = "30d";
/** How long a scoped (per-tool) grant lasts unless configured otherwise; it asks for the standing lease too (TC-4600). */
export const DEFAULT_TASK_GRANT_EXPIRY = "30d";
/** The renewal lease a scoped grant without secrets asks for: the connection's, so 30-day grants renew to 90 days. */
export const TASK_LEASE_SECONDS = BOOTSTRAP_LEASE_SECONDS;
/**
 * How long a scoped grant that reaches secrets or decryption lasts unless configured otherwise. It asks for no
 * renewal lease (TC-4600): secrets are never renewed by default.
 */
export const DEFAULT_SECRET_GRANT_EXPIRY = "1h";
/** The longest a grant that reaches secrets or decryption may last: one hour. */
export const MAX_SECRET_GRANT_SECONDS = 3_600;
/** How far a signed secrets grant may end past its lifetime: the clocks of the server and OpenKey differ. */
const SECRET_GRANT_CLOCK_SKEW_SECONDS = 60;
/** One tenant's directory name: 64 hex for the person, 64 for the person's connection of one MCP app. */
const TENANT_ID = /^[a-f0-9]{128}$/;
/** A tenant in the layout of versions up to 0.21. Never used; only closed. */
const EARLIER_TENANT_ID = /^[a-f0-9]{64}$/;
/** A closed tenant: its former name, when it was closed (ms), and a random suffix. */
const CLOSED_TENANT = /^[a-f0-9]{64}(?:[a-f0-9]{64})?\.([0-9]{13})\.[a-f0-9]{8}$/;
/** How long closing a tenant waits for the work still using it. */
const CLOSE_DRAIN_MS = 5_000;
/** How often closed tenants the node has not confirmed are tried again. */
const CLOSED_SWEEP_INTERVAL_MS = 3_600_000;
/** Backoff when a rate-limited node does not supply Retry-After. */
const RATE_LIMIT_WAIT_MS = 60_000;
/** How long one try of `beforeKeyRetired` may take. */
const BEFORE_RETIRE_TIMEOUT_MS = 30_000;
/** How often a refused question is logged for one tenant. */
const REFUSAL_LOG_MS = 86_400_000;
/** How long OpenKey's answer about a connection is reused, for the access token it was asked for only. */
const ADMISSION_REUSE_MS = 30_000;
/** How long that answer still counts while OpenKey does not answer. */
const ADMISSION_TOLERANCE_MS = 60_000;
const MAX_ADMISSIONS = 10_000;
/** How long a connection OpenKey gave no answer about goes without another question from a call. */
const ADMISSION_RETRY_MS = 5_000;
/** The background check of every connection that holds approvals: the first after startup, then at this interval. */
const CONNECTION_REVIEW_DELAY_MS = 60_000;
const CONNECTION_REVIEW_INTERVAL_MS = 15 * 60_000;
const CONNECTION_REVIEW_SPACING_MS = 100;
/** Idle tenants become eligible before seven days to leave time for the sweep and retries. */
export const TENANT_IDLE_MS = 6 * 86_400_000;
/** First sweep after startup, then on an hourly cadence without overlapping passes. */
const IDLE_SWEEP_DELAY_MS = 60_000;
const IDLE_SWEEP_INTERVAL_MS = 3_600_000;
/**
 * The node allows 10 `POST /session/retire` a minute per client IP. All five surfaces leave this interval between
 * sends to each destination, including additional chunks and retries. Other callers may still spend the node's limit.
 */
const RETIRE_SPACING_MS = 6_500;
/** A pending link for an already-active holder must leave time to retire that holder by day seven. */
const IDLE_APPROVAL_HEADROOM_MS = 12 * 3_600_000;
const NATIVE_GRANT_IMPORT_REJECTION_CODES = new Set([
  "DELEGATION_ARTIFACT_INVALID",
  "DELEGATION_EXPIRED",
  "DELEGATION_AUDIENCE_MISMATCH",
  "DELEGATION_HOST_MISMATCH",
  "DELEGATION_REJECTED",
]);
const PRODUCTION_NODE_HOSTS = new Set(["https://node.tinycloud.xyz", "https://tee.node.tinycloud.xyz"]);
const BOOTSTRAP_PERMISSIONS: PermissionEntry[] = [
  {
    service: "tinycloud.kv",
    space: "account",
    path: "spaces/",
    actions: ["tinycloud.kv/get", "tinycloud.kv/list"],
  },
  {
    service: "tinycloud.kv",
    space: "account",
    path: "applications/",
    actions: ["tinycloud.kv/get", "tinycloud.kv/list"],
  },
];

const PERSONAL_CATALOG_PERMISSION: PermissionEntry = {
  service: "tinycloud.kv",
  space: "applications",
  path: TC_APPS_DISCOVERY_ROOT,
  actions: [...TC_APPS_CATALOG_READ_ACTIONS],
};

/** Negative-cache TTL (ms) after OpenKey reports no pre-approved single-consent grant. */
const OAUTH_GRANT_MISS_TTL_MS = 30_000;

/** One person's connection of one MCP app (an OAuth client) at this address: the holder of one session key and its approvals. */
export interface ConnectedMcpApp {
  readonly subject: string;
  readonly clientId: string;
}

/** What a tenant records about the connection it belongs to. */
interface StoredConnection extends ConnectedMcpApp {
  readonly version: 1;
  /** OpenKey's value for the person's current approval of this MCP app; absent until OpenKey has given one. */
  readonly consent?: string;
}

/** `ended`: the person withdrew the MCP app's access. `unavailable`: OpenKey, or this server, cannot tell now. */
export type McpAppAdmission = "admitted" | "ended" | "unavailable";

/** OpenKey could not say how the connection stands, so nothing is handed out for it. */
export class ConnectionUnavailableError extends Error {
  constructor() {
    super("The connection's standing is unavailable.");
    this.name = "ConnectionUnavailableError";
  }
}

export interface OAuthBootstrapAsk {
  readonly sessionDid: string;
  readonly sessionJwk: { readonly kty: "OKP"; readonly crv: "Ed25519"; readonly x: string };
  readonly nodeHost: string;
  readonly permissions: readonly PermissionEntry[];
  readonly grantLifetimeSeconds: number;
  readonly leaseLifetimeSeconds?: number;
}

export interface RemoteStoreConfig {
  readonly stateDir: string;
  readonly stateSecret: string;
  readonly publicUrl: URL;
  /** Separate public-plugin approvals from the existing root approval link. */
  readonly approvalPath?: string;
  /** Which hosted address this store serves; its requester key signs OpenKey approval requests. Defaults to `hosted`. */
  readonly requesterLabel?: RequesterLabel;
  readonly nodeHost: string;
  /** OpenKey web origin approval links open on. */
  readonly openkeyHost: string;
  /**
   * OpenKey API origin approval results are fetched from. Defaults to
   * `https://api.openkey.so` for `https://openkey.so`, else `openkeyHost`.
   */
  readonly openkeyApiHost?: string;
  /** Links API origin that stores signed approval requests. */
  readonly linksApiOrigin?: string;
  readonly approvalTtlSeconds: number;
  /**
   * Lifetime of a scoped (task) grant without secrets (`30d` in the hosted server). It asks for the standing
   * `TASK_LEASE_SECONDS` renewal lease when that lease outlasts it.
   */
  readonly delegationExpiry: string;
  /**
   * Lifetime of a scoped grant that reaches secrets or decryption (`isSensitivePermissions`). Default and maximum:
   * one hour. It asks for no renewal lease.
   */
  readonly secretDelegationExpiry?: string;
  /** Lifetime of the signed connection (bootstrap) grant, which may carry an approved renewal lease. Defaults to 30 days. */
  readonly bootstrapDelegationExpiry?: string;
  /** Asks OpenKey how a connection stands. The hosted server always sets it; without it connections are not checked. */
  readonly mcpAppConnection?: McpAppConnectionChecker;
  /**
   * Work that needs a closed or idle tenant's key once more, done right before the key is retired. No call uses the
   * tenant any more. It can run again after it succeeded: when the server stopped, or the node did not confirm the
   * retirement. When it throws or runs into `signal`, the key is kept and a later pass tries again.
   */
  readonly beforeKeyRetired?: (stateRoot: string, signal: AbortSignal) => Promise<void>;
  /** Told that a tenant is about to close, so responses still streaming to its MCP app can be ended. */
  readonly onTenantClosing?: (stateRoot: string) => void;
  /** End Events state when the sign-in or stored authority ends, even if its directory stays in place. */
  readonly onEventAuthorizationEnded?: (stateRoot: string) => void;
  /** Minimum time between the sweeps' retire requests to the node; defaults to the node's limit of 10 a minute. */
  readonly retireSpacingMs?: number;
  /** Shared by the hosted surfaces so a restart retains the destination's next retire slot. Defaults to stateDir. */
  readonly retireStateDir?: string;
  /** How long a call waits for an approval result being stored before saying so; defaults to 12 s. */
  readonly claimWaitMs?: number;
  /** How long a connect call waits for the node to confirm the stored session; defaults to 10 s. */
  readonly connectProbeMs?: number;
  /** Shared secret used only by the Exo native client, never logged. */
  readonly nativeServiceCredential?: string;
  /**
   * Use node addresses from owners' location records and native grants on loopback, private or link-local hosts.
   * For local development and tests only; the hosted server leaves it off. `nodeHost` is always used.
   */
  readonly allowPrivateNodeHosts?: boolean;
  /** Every address a node host name resolves to. Defaults to the system resolver; tests replace it. */
  readonly nodeAddressLookup?: (hostname: string) => Promise<readonly string[]>;
}

interface TenantProfile {
  readonly stateRoot: string;
  readonly sessionDid: string;
  readonly jwk: Record<string, unknown>;
  readonly approvalEpoch: number;
}
interface NativeServiceKey {
  readonly version: 1;
  readonly jwk: Record<string, unknown>;
}

interface StoredNativeGrant {
  readonly version: 1;
  readonly ownerDid: string;
  readonly serviceDid: string;
  readonly serializedDelegation: string;
  readonly delegationCid: string;
  readonly spaceId: string;
  readonly permissions: PermissionEntry[];
  readonly expiresAt: string;
}

export type NativeGrantLookup =
  | { readonly status: "ok"; readonly ownerDid: string; readonly stateRoot: string; readonly expiresAt: string }
  | { readonly status: "required" | "expired" | "rejected" | "unavailable" };

export interface NativeServiceIdentity {
  readonly serviceDid: string;
}

interface PendingApproval {
  readonly version: 2;
  readonly nonce: string;
  readonly tenantId: string;
  readonly kind: "bootstrap" | "delegation";
  /** The operations authority request a scoped approval answers. */
  readonly requestId?: string;
  readonly permissions: PermissionEntry[];
  readonly ownerDids: string[];
  readonly createdAt: string;
  readonly approvalEpoch: number;
  readonly expiresAt: string;
  /** The OpenKey approval request, once the link was first opened. */
  readonly openkey?: OpenKeyRequestState;
  /** When a collection claimed this approval's result; only claimed files carry it. */
  readonly claimedAt?: string;
}

/** What one collection attempt left: keep polling, retry later, finished, or nothing to collect. */
type CollectionOutcome = "pending" | "retry" | "done" | "idle";

interface LeaseExposures {
  unknownSince: number;
  pending: Record<string, { createdAt: number; expiresAt: number }>;
}

export interface ConnectStatus {
  readonly connected: boolean;
  readonly sessionDid: string;
  readonly approvalUrl?: string;
  readonly expiresAt?: string;
  /** The owner's approval was received and its setup has not finished; there is no new link to open. */
  readonly finishing?: true;
  /** With `finishing`: the cause is an approval received moments ago, not a node that did not answer. Never sent to callers. */
  readonly approvalReceived?: true;
}

/** "unconfirmed": the node did not answer the check in time; "unknown": it answered otherwise, or not at all. */
type SessionState = "valid" | "invalid" | "unknown" | "unconfirmed";

interface CallbackSession {
  readonly delegationHeader: { Authorization: string };
  readonly delegationCid: string;
  readonly spaceId: string;
  readonly jwk: Record<string, unknown>;
  readonly verificationMethod: string;
  readonly address: string;
  readonly chainId: number;
  readonly siwe: string;
  readonly signature: string;
}

/**
 * The approving wallet is not the OpenKey principal whose MCP request created
 * the approval link. The message is static so callers may show it verbatim.
 */
export class ApprovalOwnerMismatchError extends Error {
  constructor() {
    super("This approval link was requested by a different TinyCloud account, so the delegation was not stored.");
    this.name = "ApprovalOwnerMismatchError";
  }
}

/** The stages that can refuse a collected approval. */
export type ApprovalStage = "restore_approval" | "siwe_runtime_delegation" | "auth_import" | "activation" | "renewal";

/**
 * A stage refused the approval. `code` and `reason` are server-authored
 * identifiers for diagnostics; the message and cause may quote OpenKey or node
 * data and are never sent or logged.
 */
export class ApprovalStageError extends Error {
  readonly stage: ApprovalStage;
  readonly code: string;
  readonly reason: string | undefined;

  constructor(stage: ApprovalStage, code: string, reason?: string, cause?: unknown) {
    super(`The approval failed at ${stage} (${code}).`, { cause });
    this.name = "ApprovalStageError";
    this.stage = stage;
    this.code = code;
    this.reason = reason;
  }
}

/**
 * The node could not be reached or did not answer while admitting an approved renewal lease, or the approved node's
 * address could not be checked. The approval is kept and stored again on the next collection; admission replays the
 * same signed lease. `diagnostic` is the server-authored line logged for it.
 */
class ApprovalDeferredError extends Error {
  readonly diagnostic: string;

  constructor(diagnostic: string, cause: unknown) {
    super("The approval could not be stored yet.", { cause });
    this.name = "ApprovalDeferredError";
    this.diagnostic = diagnostic;
  }
}

/**
 * Why an idle tenant's retirement at the node was not confirmed. Logged as is, so only these values exist.
 * The node's answer by status (`rate_limited` 429, `unavailable` 503, `refused` 401, `unsupported` 404, else its class),
 * `bad_response` for a 2xx that is not a `recorded` answer, `unreachable` for no answer, `local_state` for a failure
 * on this server's own files.
 */
export type IdleRetirementFailure =
  | "unreachable"
  | "refused"
  | "unsupported"
  | "rate_limited"
  | "unavailable"
  | "client_error"
  | "server_error"
  | "bad_response"
  | "failed"
  | "unfinished_work"
  | "local_state";

/** How one idle tenant's removal ended: removed (confirmed, or the node held nothing live), or why it was kept. */
type IdleRemoval = "retired" | "nothing_live" | IdleRetirementFailure;

class IdleRetirementUnconfirmedError extends Error {
  readonly reason: IdleRetirementFailure;
  constructor(reason: IdleRetirementFailure, readonly retryAt?: number) {
    super("Node did not record session retirement.");
    this.name = "IdleRetirementUnconfirmedError";
    this.reason = reason;
  }
}

/** Why an approval link was refused before its approval was read. */
export type ApprovalRequestDetail =
  | "state_missing"
  | "state_invalid"
  | "state_expired"
  | "state_not_pending"
  | "tenant_missing";

/**
 * The link's state or tenant was refused before the approval was read.
 * `detail` is for server diagnostics only: callers get one uniform response
 * so they cannot probe whether a state is valid.
 */
export class ApprovalRequestError extends Error {
  readonly detail: ApprovalRequestDetail;

  constructor(detail: ApprovalRequestDetail, message: string, cause?: unknown) {
    super(message, { cause });
    this.name = "ApprovalRequestError";
    this.detail = detail;
  }
}

/** OpenKey could not store the approval request, so there is no link to open yet. */
export class ApprovalLinkUnavailableError extends Error {
  constructor(cause: unknown) {
    super("The approval link could not be created.", { cause });
    this.name = "ApprovalLinkUnavailableError";
  }
}
export class NativeGrantValidationError extends Error {
  readonly code:
    | "native_grant_required"
    | "native_grant_expired"
    | "native_grant_rejected"
    | "native_grant_validation_unavailable"
    | "native_service_unavailable";

  constructor(
    status: "required" | "expired" | "rejected" | "unavailable" |
      "native_grant_required" | "native_grant_expired" | "native_grant_rejected" |
      "native_grant_validation_unavailable" | "native_service_unavailable",
  ) {
    const code = status.startsWith("native_")
      ? status as NativeGrantValidationError["code"]
      : status === "required"
        ? "native_grant_required"
        : status === "expired"
          ? "native_grant_expired"
          : status === "unavailable"
            ? "native_grant_validation_unavailable"
            : "native_grant_rejected";
    super(code);
    this.name = "NativeGrantValidationError";
    this.code = code;
  }
}

export class RemoteTenantStore {
  readonly #config: RemoteStoreConfig;
  readonly #initializing = new Map<string, Promise<TenantProfile>>();
  readonly #sessionChecks = new Map<string, Promise<SessionState>>();
  readonly #clearing = new Map<string, Promise<void>>();
  readonly #activeSessions = new Map<string, { cids: string; until: number }>();
  readonly #pendingWrites = new Map<string, Promise<PendingApproval>>();
  readonly #renewalRequired = new Set<string>();
  readonly #approvalEpochs = new Map<string, number>();
  readonly #scopedClearing = new Map<string, Promise<void>>();
  readonly #clearedScoped = new Map<string, Set<string>>();
  readonly #approvalProcessing = new Map<string, Promise<void>>();
  /** The bootstrap approvals among them: until one is stored the tenant has no session to connect with. */
  readonly #bootstrapProcessing = new Map<string, Promise<void>>();
  /** When this process last stored a bootstrap approval for each tenant (performance.now()). */
  readonly #bootstrapStoredAt = new Map<string, number>();
  /** In-flight single-approval OAuth grant pulls coalesced per tenant state root. */
  readonly #oauthGrantClaims = new Map<string, Promise<boolean>>();
  /** Tenants where OpenKey recently reported no pre-approved OAuth grant (stateRoot -> monotonic ms). */
  readonly #oauthGrantMissUntil = new Map<string, number>();
  readonly #linkCreations = new Map<string, Promise<string>>();
  readonly #collections = new Map<string, Promise<CollectionOutcome>>();
  /** Requests OpenKey's page has not opened yet: their results are discovered with the requester key. */
  readonly #requesterKeyWorked = new Set<string>();
  readonly #polls = new Map<string, { readonly stateRoot: string; timer: NodeJS.Timeout }>();
  /** state root -> last verified approval or successful authenticated use (ms). */
  readonly #lastCalls = new Map<string, number>();
  /** state root and access token hash -> when OpenKey was last asked and the call admitted (performance.now()). */
  readonly #admissions = new Map<string, { at: number; consent: string | null | undefined }>();
  /** state root -> when a call's question to OpenKey last went without an answer (performance.now()). */
  readonly #unansweredAt = new Map<string, number>();
  /** tenant state root -> when a refused question about it was last logged. */
  readonly #refusalLoggedAt = new Map<string, number>();
  /** state root -> the last question to OpenKey about that connection, and what was done with its answer. */
  readonly #connectionQueues = new Map<string, Promise<unknown>>();
  /** Serialize durable updates to a tenant's idle markers and approval exposures. */
  readonly #idleSignalWrites = new Map<string, Promise<void>>();
  readonly #liveExposureUntil = new Map<string, number>();
  readonly #idleRemovals = new Map<string, Promise<IdleRemoval>>();
  #sweepTimer?: NodeJS.Timeout;
  #sweeping?: Promise<number>;
  #closingTimer?: NodeJS.Timeout;
  #closingRetryAt = Infinity;
  #closing?: Promise<number>;
  #reviewTimer?: NodeJS.Timeout;
  #reviewing?: Promise<void>;
  #closed = false;
  readonly #retireLedger: string;
  readonly #wakePacing = new Set<() => void>();
  readonly #endpoints: OpenKeyEndpoints;
  readonly #taskGrantLifetimeSeconds: number;
  readonly #secretGrantLifetimeSeconds: number;
  readonly #bootstrapGrantLifetimeSeconds: number;
  readonly #requester: RequesterKey;
  #nativeIdentity?: Promise<{ did: string; jwk: Record<string, unknown> }>;
  readonly #nativeGrantQueues = new Map<string, Promise<void>>();
  /** native state root -> CIDs of stored grants this process dropped after the node refused them as revoked. */
  readonly #droppedNativeGrants = new Map<string, Set<string>>();

  constructor(config: RemoteStoreConfig) {
    this.#config = config;
    this.#retireLedger = join(config.retireStateDir ?? config.stateDir, "retire-pacing.json");
    const openkeyOrigin = new URL(config.openkeyHost).origin;
    const openkeyApiOrigin = new URL(
      config.openkeyApiHost ?? (openkeyOrigin === "https://openkey.so" ? "https://api.openkey.so" : openkeyOrigin),
    ).origin;
    // Approval results, and the owner's signed approval inside them, are fetched from this origin.
    if (!openkeyApiOrigin.startsWith("https://")) {
      throw new Error("The OpenKey API origin must use https.");
    }
    this.#endpoints = {
      openkeyOrigin,
      openkeyApiOrigin,
      linksApiOrigin: new URL(config.linksApiOrigin ?? DEFAULT_LINKS_API_ORIGIN).origin,
    };
    this.#taskGrantLifetimeSeconds = lifetimeSeconds(config.delegationExpiry);
    this.#secretGrantLifetimeSeconds = lifetimeSeconds(config.secretDelegationExpiry ?? DEFAULT_SECRET_GRANT_EXPIRY);
    if (this.#secretGrantLifetimeSeconds > MAX_SECRET_GRANT_SECONDS) {
      throw new Error("TC_MCP_SECRET_DELEGATION_EXPIRY must be at most one hour (1h).");
    }
    this.#bootstrapGrantLifetimeSeconds = lifetimeSeconds(config.bootstrapDelegationExpiry ?? DEFAULT_BOOTSTRAP_GRANT_EXPIRY);
    this.#requester = deriveRequesterKey(config.stateSecret, config.requesterLabel ?? "hosted");
    this.#scheduleSweep(IDLE_SWEEP_DELAY_MS);
    this.#scheduleClosing(0);
    if (config.mcpAppConnection !== undefined) this.#scheduleReview(CONNECTION_REVIEW_DELAY_MS);
  }

  #scheduleSweep(delay: number): void {
    this.#sweepTimer = setTimeout(() => {
      const started = performance.now();
      void this.sweepIdleTenants()
        .catch(() => writeDiagnostic("idle sweep failed"))
        .finally(() => {
          if (!this.#closed) this.#scheduleSweep(Math.max(0, IDLE_SWEEP_INTERVAL_MS - (performance.now() - started)));
        });
    }, delay);
    this.#sweepTimer.unref();
  }

  #scheduleClosing(delay: number): void {
    if (this.#closed) return;
    clearTimeout(this.#closingTimer);
    this.#closingTimer = setTimeout(() => {
      this.#closingTimer = undefined;
      void this.sweepClosedTenants()
        .catch(() => writeDiagnostic("closing sweep failed"))
        .finally(() => {
          // A newly closed tenant gets an immediate pass, regardless of earlier tenants' destinations.
          if (!this.#closingTimer) this.#scheduleClosing(Math.max(1_000, Math.min(CLOSED_SWEEP_INTERVAL_MS, this.#closingRetryAt - Date.now())));
        });
    }, delay);
    this.#closingTimer.unref();
  }

  #scheduleReview(delay: number): void {
    this.#reviewTimer = setTimeout(() => {
      void this.reviewConnections()
        .catch(() => writeDiagnostic("connection review failed"))
        .finally(() => {
          if (!this.#closed) this.#scheduleReview(CONNECTION_REVIEW_INTERVAL_MS);
        });
    }, delay);
    this.#reviewTimer.unref();
  }

  async nativeServiceIdentity(): Promise<NativeServiceIdentity> {
    const identity = await this.#loadNativeServiceKey();
    return { serviceDid: normalizeDid(identity.did) };
  }

  nativeTenantStateRoot(ownerDid: string): string {
    const canonical = canonicalOwnerDid(ownerDid);
    if (canonical === undefined) throw new NativeGrantValidationError("rejected");
    const tenant = createHmac("sha256", this.#config.stateSecret)
      .update(`native-tenant:${canonical}`)
      .digest("hex");
    return join(this.#config.stateDir, "native-tenants", tenant);
  }

  async acceptNativeGrant(serializedDelegation: string): Promise<{
    ownerDid: string;
    serviceDid: string;
    expiresAt: string;
    stateRoot: string;
  }> {
    // The scope starts before the grant is verified: an erase that finishes while the verification waits on the
    // network refuses this admission's first write.
    return tenantFence.scope(() => this.#acceptNativeGrant(serializedDelegation));
  }

  async #acceptNativeGrant(serializedDelegation: string): Promise<{
    ownerDid: string;
    serviceDid: string;
    expiresAt: string;
    stateRoot: string;
  }> {
    if (Buffer.byteLength(serializedDelegation) > MAX_CALLBACK_BYTES) {
      throw new NativeGrantValidationError("rejected");
    }
    const identity = await this.#loadNativeServiceKey();
    const activated = await this.#activateNativeDelegation(serializedDelegation, identity);
    const { ownerDid, spaceId, permissions, expiresAt } = activated;
    return this.#withNativeGrantLock(ownerDid, async () => {
      const stateRoot = this.nativeTenantStateRoot(ownerDid);
      let previous: StoredNativeGrant | null = null;
      try {
        const stored = await readJson<unknown>(this.#nativeGrantPath(stateRoot));
        if (isRecord(stored) && stored.version === 1 && stored.ownerDid === ownerDid &&
          typeof stored.serviceDid === "string" && samePrincipal(stored.serviceDid, identity.did) &&
          typeof stored.serializedDelegation === "string" && typeof stored.delegationCid === "string" &&
          typeof stored.spaceId === "string" && Array.isArray(stored.permissions) &&
          stored.permissions.every(isPermissionEntry) &&
          nativeOwnerForConnectorGrant(stored.permissions) === ownerDid &&
          typeof stored.expiresAt === "string" && Number.isFinite(Date.parse(stored.expiresAt))) {
          previous = stored as unknown as StoredNativeGrant;
        }
      } catch (error) {
        if (!(error instanceof SyntaxError)) throw error;
      }
      if (previous !== null) {
        const previousExpiry = Date.parse(previous.expiresAt);
        const nextExpiry = expiresAt.getTime();
        if (previousExpiry > nextExpiry ||
          (previousExpiry === nextExpiry && previous.delegationCid !== activated.cid)) {
          throw new NativeGrantValidationError("rejected");
        }
        if (previous.delegationCid === activated.cid) {
          return {
            ownerDid,
            serviceDid: normalizeDid(identity.did),
            expiresAt: previous.expiresAt,
            stateRoot,
          };
        }
      }
      const session = {
        delegationHeader: activated.delegation.delegationHeader,
        delegationCid: activated.cid,
        spaceId,
        jwk: identity.jwk,
        verificationMethod: identity.did,
        tinycloudHosts: [this.#config.nodeHost],
      };
      const grant: StoredNativeGrant = {
        version: 1,
        ownerDid,
        serviceDid: normalizeDid(identity.did),
        serializedDelegation: serializeDelegation(activated.delegation),
        delegationCid: activated.cid,
        spaceId,
        permissions,
        expiresAt: expiresAt.toISOString(),
      };
      const sessionPath = this.#sessionPath(stateRoot);
      const previousSession = await readOptionalText(sessionPath);
      try {
        await secureWrite(this.#profilePath(stateRoot), {
          name: PROFILE,
          host: this.#config.nodeHost,
          chainId: activated.delegation.chainId,
          spaceName: "applications",
          did: identity.did,
          createdAt: new Date().toISOString(),
          profile: PROFILE,
          operatorType: "agent",
          posture: "delegate-session",
          ownerDid,
          sessionDid: identity.did,
          spaceId,
          tinycloudHost: this.#config.nodeHost,
        });
        await secureWrite(this.#keyPath(stateRoot), identity.jwk);
        await secureWrite(sessionPath, session);
        const request = await withTinyCloudStateRoot(stateRoot, () => createOrReusePermissionRequest({
          profile: PROFILE,
          posture: "delegate-session",
          operatorType: "agent",
          host: this.#config.nodeHost,
          sessionDid: identity.did,
          ownerDid,
          spaceId,
          missing: permissions,
          granted: [],
          replace: true,
        }));
        if (request.status !== "created") {
          throw new NativeGrantValidationError("native_grant_validation_unavailable");
        }
        const imported = await this.#withNodeCheck(() => invokeOperation(
          "tinycloud.auth.import",
          1,
          { profile: PROFILE, stateRoot },
          {
            kind: "tinycloud.auth.delegation",
            version: 1,
            requestId: request.request.requestId,
            delegationCid: activated.cid,
            delegation: activated.delegation,
          },
        ));
        if (imported.status === "error") {
          throw new NativeGrantValidationError(
            NATIVE_GRANT_IMPORT_REJECTION_CODES.has(imported.error.code)
              ? "native_grant_rejected"
              : "native_grant_validation_unavailable",
          );
        }
        if (imported.status !== "ok" || !isRecord(imported.output) ||
          imported.output.activated !== true || imported.output.cid !== activated.cid) {
          throw new NativeGrantValidationError("native_grant_validation_unavailable");
        }
        await secureWrite(this.#nativeGrantPath(stateRoot), grant);
      } catch (error) {
        try {
          await restoreOptionalText(sessionPath, previousSession);
        } catch {
          await rm(this.#nativeGrantPath(stateRoot), { force: true }).catch(() => undefined);
          throw new NativeGrantValidationError("native_grant_validation_unavailable");
        }
        throw error;
      }
      return { ownerDid, serviceDid: normalizeDid(identity.did), expiresAt: grant.expiresAt, stateRoot };
    });
  }

  async nativeGrantForOwner(ownerDid: string): Promise<NativeGrantLookup> {
    const canonical = canonicalOwnerDid(ownerDid);
    if (canonical === undefined) return { status: "rejected" };
    const stateRoot = this.nativeTenantStateRoot(canonical);
    let stored: StoredNativeGrant | null;
    try {
      stored = await readJson<StoredNativeGrant>(this.#nativeGrantPath(stateRoot));
    } catch {
      return { status: "rejected" };
    }
    if (stored === null) return { status: "required" };
    if (!isRecord(stored) || stored.version !== 1 || stored.ownerDid !== canonical ||
      typeof stored.serviceDid !== "string" || typeof stored.serializedDelegation !== "string" ||
      typeof stored.delegationCid !== "string" || typeof stored.spaceId !== "string" ||
      typeof stored.expiresAt !== "string" || !Array.isArray(stored.permissions) ||
      !stored.permissions.every(isPermissionEntry) ||
      nativeOwnerForConnectorGrant(stored.permissions) !== canonical) {
      return { status: "rejected" };
    }
    const expires = Date.parse(stored.expiresAt);
    if (!Number.isFinite(expires)) return { status: "rejected" };
    if (expires <= Date.now()) return { status: "expired" };
    try {
      const identity = await this.#loadNativeServiceKey();
      if (!samePrincipal(stored.serviceDid, identity.did)) return { status: "rejected" };
      const activated = await this.#activateNativeDelegation(stored.serializedDelegation, identity);
      if (activated.ownerDid !== canonical || activated.cid !== stored.delegationCid ||
        activated.spaceId !== stored.spaceId ||
        JSON.stringify(activated.permissions) !== JSON.stringify(stored.permissions) ||
        activated.expiresAt.toISOString() !== stored.expiresAt) return { status: "rejected" };
      return { status: "ok", ownerDid: canonical, stateRoot, expiresAt: stored.expiresAt };
    } catch (error) {
      if (error instanceof NativeGrantValidationError) {
        return { status: error.code === "native_grant_expired" ? "expired" :
          error.code === "native_grant_validation_unavailable" ? "unavailable" : "rejected" };
      }
      return { status: "unavailable" };
    }
  }

  async assertNativeGrantActive(ownerDid: string): Promise<void> {
    const canonical = canonicalOwnerDid(ownerDid);
    if (canonical === undefined) throw new NativeGrantValidationError("rejected");
    const stateRoot = this.nativeTenantStateRoot(canonical);
    let stored: StoredNativeGrant | null;
    try {
      stored = await readJson<StoredNativeGrant>(this.#nativeGrantPath(stateRoot));
    } catch {
      throw new NativeGrantValidationError("rejected");
    }
    if (stored === null) throw new NativeGrantValidationError("required");
    if (!isRecord(stored) || stored.version !== 1 || stored.ownerDid !== canonical ||
      typeof stored.expiresAt !== "string" || !Number.isFinite(Date.parse(stored.expiresAt))) {
      throw new NativeGrantValidationError("rejected");
    }
    if (Date.parse(stored.expiresAt) <= Date.now()) throw new NativeGrantValidationError("expired");
  }

  /**
   * A native call came back refused because a stored grant it presented was revoked (the node's
   * `delegation-revoked` or `delegation-ancestor-revoked` 401, seen as `AUTH_REQUIRED` with the refused CID).
   * Forget that one stored grant, so the owner's other grants serve the next attempt and later calls never
   * present it. Answers true when the caller should repeat the call: the grant was dropped now, or by a call
   * that ran at the same time. The grant the owner connected last stays, so a revoked current grant leaves the
   * refusal as it is. Any other result drops nothing; for an ancestor refusal only the refused (invoked) grant goes.
   */
  async dropRefusedNativeGrant(ownerDid: string, result: unknown): Promise<boolean> {
    const refusal = isRecord(result) && result.status === "error" && isRecord(result.error) &&
      result.error.code === "AUTH_REQUIRED"
      ? revocationFromResult(result.error)
      : undefined;
    const canonical = canonicalOwnerDid(ownerDid);
    if (refusal === undefined || canonical === undefined) return false;
    const stateRoot = this.nativeTenantStateRoot(canonical);
    return tenantFence.scope(() => this.#withNativeGrantLock(canonical, async () => {
      const refused = refusal.revokedCid;
      const current = await readJson<StoredNativeGrant>(this.#nativeGrantPath(stateRoot)).catch(() => null);
      if (!isRecord(current) || current.delegationCid === refused) return false;
      const dropped = this.#droppedNativeGrants.get(stateRoot);
      const additional = await readJson<unknown>(this.#additionalPath(stateRoot)).catch(() => null);
      if (!Array.isArray(additional)) return dropped?.has(refused) === true;
      const remaining = additional.filter((entry) =>
        !(isRecord(entry) && isRecord(entry.delegation) && entry.delegation.cid === refused));
      if (remaining.length === additional.length) return dropped?.has(refused) === true;
      tenantFence.touch(stateRoot);
      if (remaining.length === 0) await rm(this.#additionalPath(stateRoot), { force: true });
      else await secureWrite(this.#additionalPath(stateRoot), remaining);
      if (dropped === undefined) this.#droppedNativeGrants.set(stateRoot, new Set([refused]));
      else dropped.add(refused);
      return true;
    }));
  }

  tenantStateRoot(app: ConnectedMcpApp): string {
    return join(this.#config.stateDir, "tenants", this.#tenantId(app));
  }

  /** The directory holding this surface's OAuth tenants. */
  get tenantsDirectory(): string {
    return join(this.#config.stateDir, "tenants");
  }

  /** The directory holding tenants that were closed and wait for the node to retire their keys. */
  get closedTenantsDirectory(): string {
    return join(this.#config.stateDir, "closed-tenants");
  }

  /** What every tenant name of one person starts with, open or closed, whatever MCP apps they connected. */
  tenantNamePrefixes(subject: string): string[] {
    return [this.#personId(subject), this.#earlierTenantId(subject)];
  }

  /** The directory holding native tenants (the hosted `/mcp` surface only). */
  get nativeTenantsDirectory(): string {
    return join(this.#config.stateDir, "native-tenants");
  }

  /**
   * Drop what this process remembers about one erased tenant directory (a root from `tenantStateRoot` or
   * `nativeTenantStateRoot`): single-flight work, cached sessions, epochs, activity marks and approval polls.
   * Nothing in memory outlives the files.
   */
  forgetTenant(stateRoot: string): void {
    this.#config.onEventAuthorizationEnded?.(stateRoot);
    const prefix = `${stateRoot}/`;
    const tenantId = basename(stateRoot);
    for (const map of [
      this.#clearing, this.#activeSessions, this.#approvalEpochs, this.#scopedClearing, this.#clearedScoped,
      this.#approvalProcessing, this.#bootstrapProcessing, this.#bootstrapStoredAt, this.#oauthGrantClaims, this.#oauthGrantMissUntil, this.#lastCalls,
      this.#idleSignalWrites, this.#liveExposureUntil, this.#droppedNativeGrants, this.#unansweredAt, this.#refusalLoggedAt,
    ] as Array<Map<string, unknown>>) map.delete(stateRoot);
    this.#renewalRequired.delete(stateRoot);
    this.#initializing.delete(tenantId);
    for (const key of [...this.#admissions.keys()]) if (key.startsWith(`${stateRoot}\n`)) this.#admissions.delete(key);
    for (const key of [...this.#sessionChecks.keys()]) if (key.startsWith(`["${stateRoot}",`)) this.#sessionChecks.delete(key);
    for (const key of [...this.#pendingWrites.keys()]) if (key.startsWith(`["${tenantId}",`)) this.#pendingWrites.delete(key);
    for (const map of [this.#linkCreations, this.#collections] as Array<Map<string, unknown>>) {
      for (const key of [...map.keys()]) if (key.startsWith(prefix)) map.delete(key);
    }
    for (const [key, poll] of [...this.#polls]) {
      if (poll.stateRoot !== stateRoot) continue;
      clearTimeout(poll.timer);
      this.#polls.delete(key);
    }
  }

  /** Prepare only this authenticated account's profile before its first operation. */
  async initializeTenant(app: ConnectedMcpApp): Promise<string> {
    return tenantFence.scope(async () => (await this.#ensureTenant(app)).stateRoot);
  }

  /**
   * Whether a call with this verified access token may use what is stored for its connection. OpenKey is asked first,
   * and approvals given under an earlier connection are closed before the call goes on.
   */
  async admitMcpApp(
    app: ConnectedMcpApp,
    accessToken: string,
    /** Called with the consent this request was admitted under; undefined for token-only, null for no sign-in. */
    onAdmitted?: (consent: string | null | undefined) => void,
  ): Promise<McpAppAdmission> {
    if (this.#config.mcpAppConnection === undefined) {
      onAdmitted?.(undefined);
      return "admitted";
    }
    const stateRoot = this.tenantStateRoot(app);
    const key = `${stateRoot}\n${createHash("sha256").update(accessToken).digest("hex")}`;
    const reuse = (withinMs: number): boolean => {
      const entry = this.#admissions.get(key);
      if (entry === undefined || performance.now() - entry.at >= withinMs) return false;
      onAdmitted?.(entry.consent);
      return true;
    };
    // Settled without a question: this token was admitted moments ago, or OpenKey gave no answer moments ago.
    const settled = (): McpAppAdmission | undefined => {
      if (reuse(ADMISSION_REUSE_MS)) return "admitted";
      const unansweredAt = this.#unansweredAt.get(stateRoot);
      if (unansweredAt === undefined || performance.now() - unansweredAt >= ADMISSION_RETRY_MS) return undefined;
      return reuse(ADMISSION_TOLERANCE_MS) ? "admitted" : "unavailable";
    };
    const known = settled();
    if (known !== undefined) return known;
    return this.#askConnection(app, async (answer, askedAt, storedConsent) => {
      if (answer === "unavailable" || (answer === "refused" && storedConsent !== undefined)) {
        this.#unansweredAt.delete(stateRoot);
        if (this.#unansweredAt.size >= MAX_ADMISSIONS) this.#unansweredAt.delete(this.#unansweredAt.keys().next().value!);
        this.#unansweredAt.set(stateRoot, performance.now());
        return reuse(ADMISSION_TOLERANCE_MS) ? "admitted" : "unavailable";
      }
      this.#unansweredAt.delete(stateRoot);
      if (typeof answer !== "string") {
        if (!await this.#applyConsent(app, storedConsent, answer.consent)) return "unavailable";
        if (answer.consent === null) return "ended";
      }
      this.#admissions.delete(key);
      if (this.#admissions.size >= MAX_ADMISSIONS) this.#admissions.delete(this.#admissions.keys().next().value!);
      const consent = answer === "refused" ? undefined : answer.active ? answer.consent : null;
      this.#admissions.set(key, { at: askedAt, consent });
      onAdmitted?.(consent);
      return "admitted";
    }, settled);
  }

  /**
   * Whether a change notice may go out for this connection now. `unknown` sends nothing and asks again later.
   */
  async mcpAppMayBeNotified(app: ConnectedMcpApp, registered?: { readonly consent?: string }): Promise<"open" | "ended" | "unknown"> {
    if (this.#config.mcpAppConnection === undefined) return "open";
    return this.#askConnection(app, async (answer, _at, storedConsent) => {
      if (typeof answer === "string") return "unknown";
      const expected = registered === undefined ? storedConsent : registered.consent;
      return answer.active && answer.consent !== null && answer.consent === expected ? "open" : "ended";
    });
  }

  /**
   * Ask OpenKey about one connection and act on the answer before anyone else asks about the same one, so an answer
   * is never acted on after a later one. `settled` may answer without asking once the wait for earlier questions ends.
   */
  async #askConnection<T>(
    app: ConnectedMcpApp,
    act: (answer: McpAppConnectionAnswer, askedAt: number, storedConsent: string | undefined) => Promise<T>,
    settled: () => T | undefined = () => undefined,
  ): Promise<T> {
    const stateRoot = this.tenantStateRoot(app);
    const asking = (this.#connectionQueues.get(stateRoot) ?? Promise.resolve()).catch(() => undefined).then(async () => {
      const known = settled();
      if (known !== undefined) return known;
      const askedAt = performance.now();
      const answer = await this.#config.mcpAppConnection!.ask(app.subject, app.clientId);
      const storedConsent = answer === "unavailable" ? undefined : (await this.#storedConnection(stateRoot))?.consent;
      if (typeof answer !== "string" && (answer.consent !== storedConsent || !answer.active)) {
        this.#config.onEventAuthorizationEnded?.(stateRoot);
        for (const [key, admission] of this.#admissions) {
          if (!key.startsWith(`${stateRoot}\n`)) continue;
          if (answer.consent !== storedConsent) this.#admissions.delete(key);
          else admission.consent = null; // Same consent, but no remaining sign-in may receive notices.
        }
      }
      // OpenKey answered for these IDs before: worth a look, such as an MCP app that may no longer ask for MCP access.
      if (answer === "refused" && askedAt - (this.#refusalLoggedAt.get(stateRoot) ?? -Infinity) >= REFUSAL_LOG_MS &&
        storedConsent !== undefined) {
        this.#refusalLoggedAt.set(stateRoot, askedAt);
        writeDiagnostic("connection check refused for an MCP app it was answered for before: approvals kept until idle");
      }
      return act(answer, askedAt, storedConsent);
    });
    this.#connectionQueues.set(stateRoot, asking);
    try {
      return await asking;
    } finally {
      if (this.#connectionQueues.get(stateRoot) === asking) this.#connectionQueues.delete(stateRoot);
    }
  }

  /**
   * Bring a tenant in line with the person's current approval of its MCP app. Stored approvals stay only under the value
   * they were given under. With another value, none, or approvals kept without one, the tenant is closed. A tenant that
   * holds no approvals and no value yet keeps its key: OpenKey may be asking the person to sign for it right now.
   * False when work still using the tenant kept it from closing.
   */
  async #applyConsent(app: ConnectedMcpApp, storedConsent: string | undefined, consent: string | null, record = true): Promise<boolean> {
    const stateRoot = this.tenantStateRoot(app);
    if (storedConsent === undefined ? await this.#holdsApprovals(stateRoot) : storedConsent !== consent) {
      if (!await this.#closeTenant(stateRoot)) return false;
      writeDiagnostic("connection ended: approvals closed");
    } else if (storedConsent !== undefined) {
      return true;
    }
    if (record && consent !== null) await this.#recordConsent(app, consent);
    return true;
  }

  async #recordConsent(app: ConnectedMcpApp, consent: string): Promise<void> {
    await tenantFence.scope(async () => {
      const { stateRoot } = await this.#ensureTenant(app);
      await secureWrite(this.#connectionPath(stateRoot), { version: 1, subject: app.subject, clientId: app.clientId, consent } satisfies StoredConnection);
    });
  }

  /** The stored connection, or null when the tenant has none that can be read. */
  async #storedConnection(stateRoot: string): Promise<StoredConnection | null> {
    const stored = await readJson<unknown>(this.#connectionPath(stateRoot)).catch((error: unknown) => {
      if (error instanceof SyntaxError) return null;
      throw error;
    });
    if (!isRecord(stored) || stored.version !== 1) return null;
    const { subject, clientId, consent } = stored;
    if (typeof subject !== "string" || subject === "" || typeof clientId !== "string" || clientId === "") return null;
    if (consent === undefined) return { version: 1, subject, clientId };
    return typeof consent === "string" ? { version: 1, subject, clientId, consent } : null;
  }

  /** Whether a tenant holds a session or a grant, or has asked for one that could still arrive. */
  async #holdsApprovals(stateRoot: string): Promise<boolean> {
    if (await fileModifiedAt(this.#sessionPath(stateRoot)) !== undefined ||
      await fileModifiedAt(this.#additionalPath(stateRoot)) !== undefined) return true;
    return (await entriesOf(this.#pendingDirectory(stateRoot))).length > 0;
  }

  /**
   * Take a tenant out of use for good. Its directory moves aside in one step once no work writes to it any more, so
   * its key and approvals are never read again, also after a restart; the closing sweep then retires the key at the
   * node and deletes them. False when work still using the tenant did not end in time; nothing has changed then.
   */
  async #closeTenant(stateRoot: string): Promise<boolean> {
    await this.#idleRemovals.get(stateRoot);
    this.#config.onTenantClosing?.(stateRoot);
    if (!await tenantFence.fence([stateRoot], CLOSE_DRAIN_MS)) return false;
    try {
      await mkdir(this.closedTenantsDirectory, { recursive: true, mode: 0o700 });
      await rename(stateRoot, join(
        this.closedTenantsDirectory,
        `${basename(stateRoot)}.${String(Date.now()).padStart(13, "0")}.${randomBytes(4).toString("hex")}`,
      ));
    } catch (error) {
      if (!(isRecord(error) && error.code === "ENOENT")) throw error;
    } finally {
      this.forgetTenant(stateRoot);
      tenantFence.release([stateRoot]);
    }
    this.#scheduleClosing(0);
    return true;
  }

  /**
   * Close every tenant left in the earlier layout, then retire every closed tenant's key at
   * the node and delete its custody. A tenant the node does not confirm stays closed and is tried again.
   * Resolves to the number of tenants finished.
   */
  async sweepClosedTenants(): Promise<number> {
    this.#closing ??= this.#sweepClosed().finally(() => {
      this.#closing = undefined;
    });
    return this.#closing;
  }

  async #sweepClosed(): Promise<number> {
    this.#closingRetryAt = Infinity;
    for (const name of await entriesOf(this.tenantsDirectory)) {
      if (EARLIER_TENANT_ID.test(name) && !await this.#closeTenant(join(this.tenantsDirectory, name))) {
        writeDiagnostic("earlier tenant not closed yet");
      }
    }
    let finished = 0;
    const tried = new Set<string>();
    const paused = new Map<string, RetireSlot>();
    for (;;) {
      // Include arrivals during the batch without rereading the whole backlog after each tenant.
      const previous = tried.size;
      for (const name of await entriesOf(this.closedTenantsDirectory)) {
        if (this.#closed) return finished;
        if (!CLOSED_TENANT.test(name) || tried.has(name)) continue;
        tried.add(name);
        const stateRoot = join(this.closedTenantsDirectory, name);
        const outcome = await tenantFence.scope(async () => {
          tenantFence.touch(stateRoot);
          // A keyless tenant can finish custody cleanup only if removal left its durable fence.
          if (await fileModifiedAt(this.#keyPath(stateRoot)) !== undefined ||
              await fileModifiedAt(this.#retiringPath(stateRoot)) !== undefined) {
            return this.#removeTenant(stateRoot, paused);
          }
          return this.#pruneEmptyCustodyDirectories(stateRoot);
        }, { fresh: true }).catch((error: unknown): IdleRetirementFailure => {
          if (!(error instanceof IdleRetirementUnconfirmedError)) return "local_state";
          if (error.retryAt !== undefined) this.#closingRetryAt = Math.min(this.#closingRetryAt, error.retryAt);
          return error.reason;
        });
        if (outcome === "retired" || outcome === "nothing_live") {
          finished++;
          writeDiagnostic("closed tenant removed");
        } else if (outcome !== undefined) {
          writeDiagnostic(`closed tenant retirement not confirmed: reason=${outcome}`);
        }
        this.forgetTenant(stateRoot);
      }
      if (tried.size === previous) return finished;
    }
  }

  /**
   * Ask OpenKey about every connection that holds approvals and close those the person has ended, for MCP apps that
   * never call again. Only OpenKey's own answer closes anything. A question it refuses is asked again in the next pass;
   * when it does not answer at all, the rest of this pass waits for the next one too.
   */
  async reviewConnections(): Promise<void> {
    this.#reviewing ??= this.#reviewEach().finally(() => {
      this.#reviewing = undefined;
    });
    return this.#reviewing;
  }

  async #reviewEach(): Promise<void> {
    if (this.#config.mcpAppConnection === undefined) return;
    for (const name of await entriesOf(this.tenantsDirectory)) {
      if (this.#closed) return;
      const stateRoot = join(this.tenantsDirectory, name);
      if (!TENANT_ID.test(name) || !await this.#holdsApprovals(stateRoot)) continue;
      const app = await this.#storedConnection(stateRoot);
      if (app === null || this.tenantStateRoot(app) !== stateRoot) continue;
      const answered = await this.#askConnection(app, async (answer, _at, storedConsent) => {
        if (typeof answer !== "string") await this.#applyConsent(app, storedConsent, answer.consent, false);
        return answer !== "unavailable";
      });
      if (!answered) return;
      await sleep(CONNECTION_REVIEW_SPACING_MS, undefined, { ref: false });
    }
  }

  /**
   * Ensure a tenant's Ed25519 session key exists and return ONLY its public JWK and
   * initial bootstrap permissions so OpenKey can sign the grant during OAuth consent (TC-2170).
   * Approvals of an ended connection are closed first, so the key OpenKey signs for is one that stays. Usually the
   * person has not approved the MCP app yet; that keeps a key nobody has signed for, so a repeated request gets it again.
   */
  async prepareOAuthBootstrap(
    app: ConnectedMcpApp,
    options: { readonly includePersonalCatalog?: boolean } = {},
  ): Promise<OAuthBootstrapAsk> {
    if (this.#config.mcpAppConnection !== undefined) {
      const ready = await this.#askConnection(app, async (answer, _at, storedConsent) =>
        typeof answer === "string" ? answer === "refused" && storedConsent === undefined : this.#applyConsent(app, storedConsent, answer.consent));
      if (!ready) throw new ConnectionUnavailableError();
    }
    return tenantFence.scope(async () => {
      const tenant = await this.#ensureTenant(app);
      const { kty, crv, x } = tenant.jwk;
      if (kty !== "OKP" || crv !== "Ed25519" || typeof x !== "string" || x.length === 0) {
        throw new Error("Tenant session key is not a valid Ed25519 JWK.");
      }
      const permissions: PermissionEntry[] = options.includePersonalCatalog
        ? [...BOOTSTRAP_PERMISSIONS, PERSONAL_CATALOG_PERMISSION]
        : [...BOOTSTRAP_PERMISSIONS];
      const leaseLifetimeSeconds = this.#bootstrapGrantLifetimeSeconds < BOOTSTRAP_LEASE_SECONDS
        ? BOOTSTRAP_LEASE_SECONDS
        : undefined;
      return {
        sessionDid: tenant.sessionDid,
        sessionJwk: { kty: "OKP", crv: "Ed25519", x },
        nodeHost: this.#config.nodeHost,
        permissions,
        grantLifetimeSeconds: this.#bootstrapGrantLifetimeSeconds,
        ...(leaseLifetimeSeconds === undefined ? {} : { leaseLifetimeSeconds }),
      };
    });
  }

  /**
   * Pull and install a pre-approved single-consent bootstrap delegation from OpenKey if the
   * tenant does not yet have a stored session. Returns true when a valid session is now stored.
   */
  async claimOAuthGrant(
    app: ConnectedMcpApp,
    ownerDids: readonly string[],
    grantPuller: OAuthGrantPuller,
    accessToken: string,
  ): Promise<boolean> {
    if (await this.hasStoredSession(app)) return true;
    return tenantFence.scope(async () => {
      const tenant = await this.#ensureTenant(app);
      const missUntil = this.#oauthGrantMissUntil.get(tenant.stateRoot);
      if (missUntil !== undefined && performance.now() < missUntil) return false;

      const existing = this.#oauthGrantClaims.get(tenant.stateRoot);
      if (existing !== undefined) return existing;

      const claiming = (async (): Promise<boolean> => {
        const pulled = await grantPuller.pull(accessToken, tenant.sessionDid);
        if (pulled === null) {
          this.#oauthGrantMissUntil.set(tenant.stateRoot, performance.now() + OAUTH_GRANT_MISS_TTL_MS);
          return false;
        }
        if (pulled.subject !== app.subject || pulled.clientId !== app.clientId || pulled.audience !== this.#config.publicUrl.toString()) {
          writeDiagnostic("oauth grant refused: reason=other_connection");
          return false;
        }
        try {
          const { node, session } = await this.#restoreApproval(tenant, pulled.delegation, pulled.ownerDid);
          if (!ownerDids.some((did) => samePrincipal(node.did, did))) {
            return false;
          }
          if (!isCapabilitySubset(BOOTSTRAP_PERMISSIONS, node.getVerifiedSessionCapabilities()).subset) {
            return false;
          }
          const approvedHost = this.#config.nodeHost;
          if (pulled.renewal !== undefined) {
            await this.#admitRenewal(tenant, node.did, session, pulled.renewal, approvedHost);
          }
          if (!await this.#grantStillWanted(app)) return false;
          const profile = await readJson<Record<string, unknown>>(this.#profilePath(tenant.stateRoot));
          await secureWrite(this.#profilePath(tenant.stateRoot), {
            ...profile,
            ownerDid: normalizeDid(node.did),
            spaceId: session.spaceId,
          });
          await this.#installBootstrap(tenant.stateRoot, session, approvedHost, pulled.renewal);
          this.#oauthGrantMissUntil.delete(tenant.stateRoot);
          this.#bootstrapStoredAt.set(tenant.stateRoot, performance.now());
          return true;
        } catch {
          return false;
        }
      })().finally(() => {
        this.#oauthGrantClaims.delete(tenant.stateRoot);
      });

      this.#oauthGrantClaims.set(tenant.stateRoot, claiming);
      return claiming;
    });
  }

  /**
   * Asked again right before a pulled grant is stored: the approval it came with must stand, and its value is written
   * into the tenant first. Nothing is stored otherwise; the next call asks and pulls again.
   */
  async #grantStillWanted(app: ConnectedMcpApp): Promise<boolean> {
    if (this.#config.mcpAppConnection === undefined) return true;
    return this.#askConnection(app, async (answer, _at, storedConsent) => {
      if (typeof answer === "string") return answer === "refused" && storedConsent === undefined;
      if (answer.consent === null) return false;
      if (storedConsent === undefined) await this.#recordConsent(app, answer.consent);
      return storedConsent === undefined || storedConsent === answer.consent;
    });
  }

  async hasStoredSession(app: ConnectedMcpApp): Promise<boolean> {
    return tenantFence.scope(async () => {
      const stateRoot = this.tenantStateRoot(app);
      if (this.#renewalRequired.has(stateRoot)) return false;
      try {
        const raw = await readJson<Record<string, unknown>>(this.#sessionPath(stateRoot));
        return raw !== null &&
          typeof raw.delegationCid === "string" && raw.delegationCid.length > 0 &&
          typeof raw.spaceId === "string" && raw.spaceId.length > 0 &&
          isRecord(raw.delegationHeader);
      } catch {
        return false;
      }
    });
  }
  /** Check stored node authority before an authenticated operation uses it. */
  async validateTenant(app: ConnectedMcpApp, ownerDids: readonly string[]): Promise<void> {
    return tenantFence.scope(async () => {
      const tenant = await this.#ensureTenant(app);
      await this.#collectApprovals(tenant);
      await this.#hasValidSession(tenant, ownerDids);
    });
  }

  async connectStatus(app: ConnectedMcpApp, ownerDids: readonly string[]): Promise<ConnectStatus> {
    return tenantFence.scope(() => this.#connectStatus(app, ownerDids));
  }

  async #connectStatus(app: ConnectedMcpApp, ownerDids: readonly string[]): Promise<ConnectStatus> {
    const startedAt = performance.now();
    const tenant = await this.#ensureTenant(app);
    const finishing = await this.#collectApprovals(tenant);
    // The call as a whole stays within CONNECT_BUDGET_MS: the probe gets what the collection and the claim wait left.
    const probeMs = Math.min(
      this.#config.connectProbeMs ?? CONNECT_PROBE_MS,
      Math.max(0, CONNECT_BUDGET_MS - (performance.now() - startedAt)),
    );
    const state = await this.#sessionState(tenant, ownerDids, true, probeMs);
    if (state === "valid") {
      await this.#recordSuccessfulUse(tenant.stateRoot);
      return { connected: true, sessionDid: tenant.sessionDid };
    }
    // A node that did not answer, or an approval stored moments ago that the node has not confirmed yet, is
    // not a reason to ask the owner again, nor to say the service is down: the owner is done, the call is early.
    const storedAt = this.#bootstrapStoredAt.get(tenant.stateRoot);
    const approvalReceived = storedAt !== undefined && performance.now() - storedAt < RECENT_STORE_MS;
    if (state === "unconfirmed" || (state === "unknown" && approvalReceived)) {
      return {
        connected: false,
        sessionDid: tenant.sessionDid,
        finishing: true,
        ...(approvalReceived ? { approvalReceived: true as const } : {}),
      };
    }
    // An unconfirmed session is not connected, but no new approval is issued for it.
    if (state === "unknown") return { connected: false, sessionDid: tenant.sessionDid };
    // The owner's approval was received and is still being stored: a new link would only ask them again.
    if (finishing) return { connected: false, sessionDid: tenant.sessionDid, finishing: true, approvalReceived: true };
    const pending = await this.#createPending(app, ownerDids, "bootstrap", BOOTSTRAP_PERMISSIONS);
    return {
      connected: false,
      sessionDid: tenant.sessionDid,
      approvalUrl: this.#connectUrl(pending),
      expiresAt: pending.expiresAt,
    };
  }

  async decorateAuthorityResult(
    app: ConnectedMcpApp,
    ownerDids: readonly string[],
    result: unknown,
    invocation?: McpOperationInvocation,
    acceptedNodeInvocation = false,
  ): Promise<unknown> {
    return tenantFence.scope(() => this.#decorateAuthorityResult(app, ownerDids, result, invocation, acceptedNodeInvocation));
  }

  async #decorateAuthorityResult(
    app: ConnectedMcpApp,
    ownerDids: readonly string[],
    result: unknown,
    invocation?: McpOperationInvocation,
    acceptedNodeInvocation = false,
  ): Promise<unknown> {
    if (!isRecord(result)) return result;
    if (result.status === "ok") {
      if (acceptedNodeInvocation) await this.#recordSuccessfulUse(this.tenantStateRoot(app));
      return result;
    }
    if (result.status === "error" && isRecord(result.error) &&
      (result.error.code === "SESSION_NOT_FOUND" || result.error.code === "AUTH_REQUIRED")) {
      const tenant = await this.#ensureTenant(app);
      const refusal = revocationFromResult(result.error);
      const cleared = refusal === undefined ? undefined : await this.#clearRefusedAuthority(tenant, refusal);
      if (cleared === "scoped" && invocation !== undefined) {
        return this.#renewScopedApproval(app, ownerDids, tenant, result, invocation);
      }
      const valid = await this.#hasValidSession(tenant, ownerDids, true);
      if (valid && result.error.code === "AUTH_REQUIRED") {
        if (refusal === undefined) return result;
        return {
          ...result,
          error: { code: "AUTH_REQUIRED", message: "TinyCloud approval is required.", retryable: false },
        };
      }
      const pending = await this.#createPending(app, ownerDids, "bootstrap", BOOTSTRAP_PERMISSIONS);
      return {
        status: "error",
        operation: result.operation,
        context: result.context,
        error: {
          code: result.error.code === "SESSION_NOT_FOUND" &&
            await readJson<unknown>(this.#sessionPath(tenant.stateRoot)) === null
            ? "SESSION_NOT_FOUND"
            : "AUTH_REQUIRED",
          message: "This MCP app needs your approval to use your TinyCloud. Your saved data isn't affected.",
          retryable: false,
          details: { approvalUrl: this.#connectUrl(pending), expiresAt: pending.expiresAt },
        },
      };
    }
    if (result.status !== "authority_required") return result;
    const tenant = await this.#ensureTenant(app);
    if (this.#renewalRequired.has(tenant.stateRoot) ||
      !(await this.#hasValidSession(tenant, ownerDids, true))) {
      if (this.#renewalRequired.has(tenant.stateRoot)) {
        const pending = await this.#createPending(app, ownerDids, "bootstrap", BOOTSTRAP_PERMISSIONS);
        return {
          status: "error",
          operation: result.operation,
          context: result.context,
          error: {
            code: "AUTH_REQUIRED",
            message: "This MCP app needs your approval to use your TinyCloud. Your saved data isn't affected.",
            retryable: false,
            details: { approvalUrl: this.#connectUrl(pending), expiresAt: pending.expiresAt },
          },
        };
      }
    }
    const request = isRecord(result.request) ? result.request : undefined;
    const requestId = typeof request?.requestId === "string" ? request.requestId : undefined;
    const requested = approvalPermissions(request?.requested);
    if (requestId === undefined || requested.length === 0) return result;
    const pending = await this.#createPending(app, ownerDids, "delegation", requested, requestId);
    return {
      ...result,
      approval: {
        ...(isRecord(result.approval) ? result.approval : {}),
        kind: "openkey",
        requestId,
        url: this.#connectUrl(pending),
        fallback: tcAppsApprovalMessage(requested) ??
          "Open the approval URL, then retry the same MCP tool.",
      },
    };
  }

  async #renewScopedApproval(
    app: ConnectedMcpApp,
    ownerDids: readonly string[],
    tenant: TenantProfile,
    result: Record<string, unknown>,
    invocation: McpOperationInvocation,
  ): Promise<unknown> {
    tenantFence.touch(tenant.stateRoot);
    const planned = await this.#withNodeCheck(() => invokeOperation(
      "tinycloud.auth.request",
      1,
      { profile: PROFILE, stateRoot: tenant.stateRoot },
      invocation,
    ));
    const output = planned.status === "ok" && isRecord(planned.output) ? planned.output : undefined;
    const request = isRecord(output?.request) ? output.request : undefined;
    const requestId = typeof request?.requestId === "string" ? request.requestId : undefined;
    const requested = approvalPermissions(request?.requested);
    const missing = approvalPermissions(output?.missing);
    if (requestId === undefined || requested.length === 0 || missing.length === 0) {
      return {
        status: "error",
        operation: result.operation,
        context: result.context,
        error: { code: "AUTH_REQUIRED", message: "This MCP app needs your approval to use your TinyCloud. Your saved data isn't affected.", retryable: false },
      };
    }
    const pending = await this.#createPending(app, ownerDids, "delegation", requested, requestId);
    return {
      status: "authority_required",
      operation: result.operation,
      context: result.context,
      missing,
      request,
      approval: {
        kind: "openkey",
        requestId,
        url: this.#connectUrl(pending),
        fallback: tcAppsApprovalMessage(requested) ??
          "Open the approval URL, then retry the same MCP tool.",
      },
      retry: operationRetryDescriptor(invocation, invocation.input),
    };
  }

  async #clearRefusedAuthority(
    tenant: TenantProfile,
    refusal: NodeRevocation,
  ): Promise<"bootstrap" | "scoped" | undefined> {
    const raw = await readJson<Record<string, unknown>>(this.#sessionPath(tenant.stateRoot)).catch(() => null);
    const bootstrapCid = raw?.delegationCid;
    const ancestorCid = refusal.reason === "delegation_ancestor_revoked" ? refusal.ancestorCid : undefined;
    if (typeof bootstrapCid === "string" &&
      (bootstrapCid === refusal.revokedCid || bootstrapCid === ancestorCid)) {
      await this.#clearAuthority(tenant);
      return "bootstrap";
    }
    const key = tenant.stateRoot;
    const removed = this.#clearedScoped.get(tenant.stateRoot);
    if (removed?.has(refusal.revokedCid)) return "scoped";
    const additional = await readJson<unknown>(this.#additionalPath(tenant.stateRoot));
    if (this.#clearedScoped.get(key)?.has(refusal.revokedCid)) return "scoped";
    if (!Array.isArray(additional)) return undefined;
    const affected = additional.some((entry) => {
      const cid = isRecord(entry) && isRecord(entry.delegation) ? entry.delegation.cid : undefined;
      return typeof cid === "string" && (cid === refusal.revokedCid || cid === ancestorCid);
    });
    const inProgress = this.#scopedClearing.get(key);
    if (inProgress) {
      await inProgress;
      return this.#clearRefusedAuthority(tenant, refusal);
    }
    if (!affected) return undefined;
    const clearing = this.#detached(async () => {
      const latest = await readJson<unknown>(this.#additionalPath(tenant.stateRoot));
      if (!Array.isArray(latest)) return;
      const remaining = latest.filter((entry) => {
        const cid = isRecord(entry) && isRecord(entry.delegation) ? entry.delegation.cid : undefined;
        return typeof cid !== "string" || (cid !== refusal.revokedCid && cid !== ancestorCid);
      });
      if (remaining.length === latest.length) return;
      this.#config.onEventAuthorizationEnded?.(tenant.stateRoot);
      this.#activeSessions.delete(tenant.stateRoot);
      const epoch = (this.#approvalEpochs.get(tenant.stateRoot) ?? tenant.approvalEpoch) + 1;
      this.#approvalEpochs.set(tenant.stateRoot, epoch);
      const profilePath = this.#profilePath(tenant.stateRoot);
      const profile = await readJson<Record<string, unknown>>(profilePath);
      await secureWrite(profilePath, { ...profile, approvalEpoch: epoch });
      if (remaining.length === 0) await rm(this.#additionalPath(tenant.stateRoot), { force: true });
      else await secureWrite(this.#additionalPath(tenant.stateRoot), remaining);
      const cleared = removed ?? new Set<string>();
      cleared.add(refusal.revokedCid);
      this.#clearedScoped.set(tenant.stateRoot, cleared);
    }).finally(() => this.#scopedClearing.delete(key));
    this.#scopedClearing.set(key, clearing);
    await clearing;
    return "scoped";
  }

  /**
   * The OpenKey link behind one of this server's `/connect?state=` links. The
   * first visit creates the OpenKey approval request, signed by this address's
   * requester key and targeting the tenant's own key; later visits reuse it. Collection starts in the background and on
   * the tenant's next call.
   */
  async approvalLink(state: string): Promise<string> {
    return tenantFence.scope(() => this.#approvalLink(state));
  }

  async #approvalLink(state: string): Promise<string> {
    const located = await this.#readPending(state);
    const removal = this.#idleRemovals.get(located.stateRoot);
    if (removal !== undefined) {
      await removal;
      return this.approvalLink(state);
    }
    const path = this.#pendingPath(located.stateRoot, located.pending.nonce);
    const prior = this.#linkCreations.get(path);
    if (prior) return prior;
    const creating = this.#detached(() => this.#createApprovalLink(located.stateRoot, located.pending))
      .finally(() => this.#linkCreations.delete(path));
    this.#linkCreations.set(path, creating);
    return creating;
  }

  async #createApprovalLink(stateRoot: string, initial: PendingApproval): Promise<string> {
    const path = this.#pendingPath(stateRoot, initial.nonce);
    // Reread under the per-link lock: an earlier visit may have created the request.
    const pending = await readJson<PendingApproval>(path);
    if (pending === null || pending.version !== PENDING_VERSION) {
      throw new ApprovalRequestError("state_not_pending", "Approval state is invalid or already used.");
    }
    if (await fileModifiedAt(this.#retiringPath(stateRoot)) !== undefined) {
      throw new ApprovalRequestError("state_not_pending", "Approval state is invalid or already used.");
    }
    if (pending.openkey !== undefined && this.#currentRequest(pending.openkey) &&
      this.#askCurrent(pending.kind, pending.openkey, pending.permissions)) {
      if (Date.parse(pending.openkey.expiresAt) <= Date.now()) {
        throw new ApprovalRequestError("state_expired", "Approval state has expired.");
      }
      this.#startCollectionPoll(stateRoot, pending.nonce);
      return pending.openkey.link;
    }
    if (pending.openkey !== undefined) {
      // Typed reasons only; a request made against other origins, or asking for more than this server now grants,
      // is never opened or collected on this visit, and this visit asks again.
      writeDiagnostic(!this.#currentRequest(pending.openkey)
        ? "approval dropped: reason=openkey_origin_changed"
        : !this.#withinGrantCeiling(pending.kind, pending.openkey, pending.permissions)
          ? "approval dropped: reason=grant_lifetime_over_ceiling"
          : "approval dropped: reason=request_ask_changed");
    }
    const tenant = await this.#readTenant(pending.tenantId);
    const [marker, exposures] = await Promise.all([
      fileModifiedAt(this.#callMarkerPath(stateRoot)),
      readJson<LeaseExposures>(this.#leaseExposuresPath(stateRoot)),
    ]);
    const verified = Math.max(this.#lastCalls.get(stateRoot) ?? 0, marker ?? 0);
    let anchor = verified || Date.parse(pending.createdAt);
    if (verified === 0 && exposures !== null) {
      anchor = Math.min(anchor, exposures.unknownSince || Infinity);
      for (const exposure of Object.values(exposures.pending)) anchor = Math.min(anchor, exposure.createdAt);
    }
    const lastPossibleEnd = anchor + TENANT_IDLE_MS + IDLE_APPROVAL_HEADROOM_MS;
    // The approval names the node the owner's location record lists for the space; an owner with none uses ours.
    const nodeHost = await approvalNodeHost(this.#config.nodeHost, pending.ownerDids, pending.permissions, this.#ownerRecordOptions)
      .catch((error: unknown) => {
        writeDiagnostic(`approval node from owner record unavailable: reason=${registryFailureCode(error)}`);
        return this.#config.nodeHost;
      });
    let openkey: OpenKeyRequestState;
    try {
      openkey = await createOpenKeyRequest(this.#endpoints, {
        requesterJwk: this.#requester.jwk,
        targetJwk: tenant.jwk,
        nodeHost,
        permissions: pending.permissions,
        reason: approvalReason(pending),
        ...this.#ask(pending.kind, pending.permissions),
        expiresAt: new Date(Math.min(Date.parse(pending.expiresAt), lastPossibleEnd)),
      });
    } catch (error) {
      throw new ApprovalLinkUnavailableError(error);
    }
    if (Date.parse(openkey.expiresAt) > lastPossibleEnd) {
      throw new ApprovalRequestError("state_expired", "Approval state has expired.");
    }
    if (!samePrincipal(openkey.request.targetDid, tenant.sessionDid) || openkey.request.issuer !== this.#requester.did) {
      throw new ApprovalLinkUnavailableError(new Error("The approval request does not name this tenant's key."));
    }
    // Record the exposure before revealing the link. A stopped/restarted server may never see the result.
    if (openkey.request.renewal !== undefined) {
      await this.#updateIdleSignals(stateRoot, { exposure: {
        id: openkey.requestId, createdAt: Date.parse(pending.createdAt), expiresAt: Date.parse(openkey.expiresAt),
      } });
    }
    // Reopening an approval must not extend the lifetime of the MCP's original link.
    await secureWrite(path, { ...pending, openkey });
    this.#startCollectionPoll(stateRoot, pending.nonce);
    return openkey.link;
  }

  /**
   * Collect every approval result this tenant has open in OpenKey before a
   * call decides whether it is connected. The call waits at most
   * `CALL_COLLECTION_BUDGET_MS` in total; whatever is still running then
   * finishes in the background, and a failure leaves the pending approval for
   * the next call or poll.
   *
   * A result already claimed is being stored (the node may take seconds to admit its lease), and until it is
   * stored the tenant has no session. The call waits for it, at most `CLAIM_WAIT_MS`, rather than decide on a
   * half-stored approval. True when the result is still being stored after that.
   */
  async #collectApprovals(tenant: TenantProfile): Promise<boolean> {
    const budget = new AbortController();
    await Promise.race([
      this.#collectEach(tenant),
      sleep(CALL_COLLECTION_BUDGET_MS, undefined, { signal: budget.signal, ref: false }).catch(() => undefined),
    ]).finally(() => budget.abort());
    if (!this.#bootstrapProcessing.has(tenant.stateRoot)) return false;
    const pending = `${this.#pendingDirectory(tenant.stateRoot)}/`;
    const running = [...this.#collections].filter(([path]) => path.startsWith(pending)).map(([, collecting]) => collecting);
    const waiting = new AbortController();
    await Promise.race([
      Promise.allSettled(running),
      sleep(this.#config.claimWaitMs ?? CLAIM_WAIT_MS, undefined, { signal: waiting.signal, ref: false }).catch(() => undefined),
    ]).finally(() => waiting.abort());
    return this.#bootstrapProcessing.has(tenant.stateRoot);
  }

  async #collectEach(tenant: TenantProfile): Promise<void> {
    const directory = this.#pendingDirectory(tenant.stateRoot);
    let names: string[];
    try {
      names = await readdir(directory);
    } catch (error) {
      if (isRecord(error) && error.code === "ENOENT") return;
      throw error;
    }
    const nonces = new Set<string>();
    for (const name of names) {
      const match = /^([A-Za-z0-9_-]{32})\.json(\.processing)?$/.exec(name);
      if (match === null) continue;
      // A claim this process is finishing is not waited for: a call never blocks behind an approval in flight.
      if (match[2] !== undefined && this.#collections.has(this.#pendingPath(tenant.stateRoot, match[1]!))) continue;
      nonces.add(match[1]!);
    }
    for (const nonce of nonces) {
      await this.#collectApproval(tenant.stateRoot, nonce, CALL_COLLECTION_TIMEOUT_MS);
    }
  }

  /**
   * A claimed result whose processing never finished (the server stopped
   * mid-way). Once it is stored only the acknowledgement remains; otherwise,
   * after a grace period, it becomes collectable again.
   */
  async #recoverProcessing(claimed: string): Promise<void> {
    const pending = await readJson<PendingApproval>(claimed).catch(() => null);
    if (pending === null || pending.version !== PENDING_VERSION || pending.openkey === undefined) {
      await rm(claimed, { force: true });
      return;
    }
    const stateRoot = join(this.#config.stateDir, "tenants", pending.tenantId);
    await this.#retainLegacyExposure(stateRoot, pending);
    if (pending.openkey.storedCid !== undefined) {
      await this.#acknowledge(stateRoot, pending.openkey);
      await rm(claimed, { force: true });
      return;
    }
    // The claim records its own time: a rename keeps the pending file's older mtime.
    const claimedAt = pending.claimedAt === undefined ? Number.NaN : Date.parse(pending.claimedAt);
    if (Date.now() - claimedAt < PROCESSING_STALE_MS) return;
    const { claimedAt: _claimed, ...fresh } = pending;
    await secureWrite(claimed.slice(0, -".processing".length), fresh);
    await rm(claimed, { force: true });
  }

  /**
   * Work shared between callers (single-flight) and able to outlive the request that started it runs in its own
   * scope that holds what the starting request holds. It never borrows that request's lease, which ends with
   * the response.
   */
  #detached<T>(work: () => Promise<T>): Promise<T> {
    return tenantFence.detach(work);
  }

  /** One collection attempt for one pending approval, single-flight per approval. */
  async #collectApproval(stateRoot: string, nonce: string, timeoutMs: number): Promise<CollectionOutcome> {
    if (this.#idleRemovals.has(stateRoot)) return "pending";
    const path = this.#pendingPath(stateRoot, nonce);
    const running = this.#collections.get(path);
    if (running) return running;
    const collecting = this.#detached(() => this.#collectStep(stateRoot, nonce, timeoutMs))
      .catch((error: unknown) => {
        writeDiagnostic(`approval collection failed: code=${collectionErrorCode(error)}`);
        return "retry" as const;
      })
      .finally(() => this.#collections.delete(path));
    this.#collections.set(path, collecting);
    return collecting;
  }

  async #collectStep(stateRoot: string, nonce: string, timeoutMs: number): Promise<CollectionOutcome> {
    if (await fileModifiedAt(this.#retiringPath(stateRoot)) !== undefined) return "idle";
    const path = this.#pendingPath(stateRoot, nonce);
    let pending = await readJson<PendingApproval>(path);
    if (pending === null && await fileModifiedAt(`${path}.processing`) !== undefined) {
      await this.#recoverProcessing(`${path}.processing`);
      pending = await readJson<PendingApproval>(path);
      if (pending === null && await fileModifiedAt(`${path}.processing`) !== undefined) return "pending";
    }
    if (pending === null || pending.version !== PENDING_VERSION || pending.openkey === undefined) return "idle";
    const openkey = pending.openkey;
    await this.#retainLegacyExposure(stateRoot, pending);
    // Results are fetched only from the OpenKey API origin this server is configured with.
    if (!this.#currentRequest(openkey)) {
      writeDiagnostic("approval dropped: reason=openkey_origin_changed");
      await rm(path, { force: true });
      return "done";
    }
    // A request signed by another requester key (a tenant's own key, or a key derived from another secret) is not
    // one OpenKey names this server for, and this server's key cannot collect its result.
    if (openkey.request.requesterDid !== this.#requester.did) {
      writeDiagnostic("approval dropped: reason=request_ask_changed");
      await rm(path, { force: true });
      return "done";
    }
    // A scoped request that asks for more than the configured task lifetime is never collected, so its result is
    // never admitted or stored. The file stays until it expires; the owner's next visit asks again.
    if (!this.#withinGrantCeiling(pending.kind, openkey, pending.permissions)) {
      writeDiagnostic("approval held: reason=grant_lifetime_over_ceiling");
      return "idle";
    }
    if (Date.now() >= collectionDeadline(openkey)) {
      await rm(path, { force: true });
      return "done";
    }
    const tenant = await this.#readTenant(pending.tenantId);
    if ((pending.approvalEpoch ?? 0) !== tenant.approvalEpoch) {
      await rm(path, { force: true });
      return "done";
    }
    let collected: OpenKeyCollection;
    try {
      collected = await collectOpenKeyResult(
        openkey,
        { target: tenant.jwk, requester: this.#requester.jwk, requesterFirst: this.#requesterKeyWorked.has(openkey.requestId) },
        timeoutMs,
      );
    } catch (error) {
      if (!isApprovalClientError(error)) throw error;
      this.#requesterKeyWorked.delete(openkey.requestId);
      return this.#collectionRefused(path, pending, error);
    }
    // Which key OpenKey accepts for a request tells whether its page has opened it; the next poll starts there.
    if (collected.status === "pending" && collected.via === "requester") this.#requesterKeyWorked.add(openkey.requestId);
    else this.#requesterKeyWorked.delete(openkey.requestId);
    if (collected.status === "pending") return "pending";
    if (collected.status === "discovered") {
      await secureWrite(path, {
        ...pending,
        openkey: { ...openkey, resultRef: collected.resultRef, resultExpiresAt: collected.resultExpiresAt },
      });
      return this.#collectStep(stateRoot, nonce, timeoutMs);
    }
    const claimed = `${path}.processing`;
    try {
      tenantFence.touchPath(path);
      await rename(path, claimed);
    } catch (error) {
      if (isRecord(error) && error.code === "ENOENT") return "done";
      throw error;
    }
    const claimedAt = performance.now();
    // The claim is visible to callers (#approvalProcessing) in the same tick as the rename: no await in between.
    const prior = this.#approvalProcessing.get(stateRoot);
    const processing = (async () => {
      await secureWrite(claimed, { ...pending, claimedAt: new Date().toISOString() });
      if (prior) await prior.catch(() => undefined);
      const current = await this.#readTenant(pending.tenantId);
      if ((pending.approvalEpoch ?? 0) !== current.approvalEpoch) {
        throw new ApprovalRequestError("state_not_pending", "Approval state is invalid or already used.");
      }
      const { checked } = collected;
      const stored = pending.kind === "bootstrap"
        ? await this.#storeBootstrap(current, pending, checked.delegation, checked.ownerDid, checked.renewal)
        : await this.#storeDelegation(current, pending, checked.delegation, checked.ownerDid, checked.renewal);
      await this.#updateIdleSignals(stateRoot, {
        at: stored.approvedAt,
        ...(openkey.request.renewal === undefined ? {} : { resolved: openkey.requestId }),
      });
      await secureWrite(claimed, { ...pending, openkey: { ...openkey, storedCid: stored.cid } });
    })();
    this.#approvalProcessing.set(stateRoot, processing);
    if (pending.kind === "bootstrap") this.#bootstrapProcessing.set(stateRoot, processing);
    try {
      await processing;
    } catch (error) {
      if (error instanceof ApprovalDeferredError) {
        // Nothing was stored: the same result is fetched and admitted again on the next collection.
        await secureWrite(path, pending).catch(() => undefined);
        await rm(claimed, { force: true });
        writeDiagnostic(error.diagnostic);
        return "retry";
      }
      // The link stays usable: its next visit asks OpenKey again.
      const { openkey: _spent, ...fresh } = pending;
      await secureWrite(path, fresh).catch(() => undefined);
      await rm(claimed, { force: true });
      writeDiagnostic(approvalRefusalDiagnostic(error));
      return "done";
    } finally {
      if (this.#approvalProcessing.get(stateRoot) === processing) this.#approvalProcessing.delete(stateRoot);
      if (this.#bootstrapProcessing.get(stateRoot) === processing) this.#bootstrapProcessing.delete(stateRoot);
    }
    writeDiagnostic(`approval stored: duration_ms=${Math.round(performance.now() - claimedAt)}`);
    if (pending.kind === "bootstrap") this.#bootstrapStoredAt.set(stateRoot, performance.now());
    await this.#acknowledge(stateRoot, openkey);
    await rm(claimed, { force: true });
    return "done";
  }

  async #collectionRefused(
    path: string,
    pending: PendingApproval,
    error: ApprovalClientError,
  ): Promise<CollectionOutcome> {
    switch (error.code) {
      case "network":
      case "unavailable":
        return "retry";
      case "request_expired":
        if (pending.openkey !== undefined && Date.now() < Date.parse(pending.openkey.expiresAt)) return "retry";
        await rm(path, { force: true });
        return "done";
      case "acknowledged":
        await rm(path, { force: true });
        return "done";
      default: {
        // The result is gone, refused by OpenKey, or does not answer this request.
        const { openkey: _spent, ...fresh } = pending;
        await secureWrite(path, fresh);
        writeDiagnostic(`approval result rejected: stage=collect code=${error.code.toUpperCase()}`);
        return "done";
      }
    }
  }

  async #acknowledge(stateRoot: string, openkey: OpenKeyRequestState): Promise<void> {
    try {
      const tenant = await this.#readTenant(basename(stateRoot));
      await ackOpenKeyResult(openkey, tenant.jwk, POLL_COLLECTION_TIMEOUT_MS);
    } catch (error) {
      // OpenKey drops an unacknowledged result when its retention ends.
      writeDiagnostic(`approval acknowledgement failed: code=${collectionErrorCode(error)}`);
    }
  }

  /**
   * Poll one opened approval until it is collected or its request and result
   * window end: every 2 s for the first minute, then every 10 s. At most
   * `MAX_COLLECTION_POLLS` run at once, and one tenant holds at most
   * `MAX_COLLECTION_POLLS_PER_TENANT` of them; beyond that the tenant's next call
   * collects.
   */
  #startCollectionPoll(stateRoot: string, nonce: string): void {
    const key = this.#pendingPath(stateRoot, nonce);
    if (this.#closed || this.#polls.has(key) || this.#polls.size >= MAX_COLLECTION_POLLS) return;
    let tenantPolls = 0;
    for (const poll of this.#polls.values()) if (poll.stateRoot === stateRoot) tenantPolls++;
    if (tenantPolls >= MAX_COLLECTION_POLLS_PER_TENANT) return;
    const startedAt = Date.now();
    const since = tenantFence.generation;
    const schedule = (): void => {
      const delay = Date.now() - startedAt < FAST_POLL_WINDOW_MS ? APPROVAL_POLL_INTERVAL_MS : SLOW_POLL_INTERVAL_MS;
      const timer = setTimeout(() => void tick(), delay);
      timer.unref();
      this.#polls.set(key, { stateRoot, timer });
    };
    const tick = async (): Promise<void> => {
      // A timer inherits the scope that created it: run in a new one that dates from the poll's start, so an erase
      // that finishes first refuses this poll's writes.
      const outcome = await tenantFence.scope(
        () => this.#collectApproval(stateRoot, nonce, POLL_COLLECTION_TIMEOUT_MS),
        { fresh: true, since },
      );
      if (this.#closed || outcome === "done" || outcome === "idle") {
        this.#polls.delete(key);
        return;
      }
      schedule();
    };
    schedule();
  }

  /** Stop background collection and idle sweeps. Pending approvals stay on disk for the next start. */
  async close(): Promise<void> {
    this.#closed = true;
    clearTimeout(this.#sweepTimer);
    clearTimeout(this.#closingTimer);
    clearTimeout(this.#reviewTimer);
    for (const wake of this.#wakePacing) wake();
    for (const { timer } of this.#polls.values()) clearTimeout(timer);
    this.#polls.clear();
    await Promise.allSettled([...this.#collections.values(), this.#sweeping, this.#closing, this.#reviewing]);
  }

  /**
   * Retire idle holders at the node before removing their keys, sessions, grants and links.
   * Resolves to the number of tenants removed.
   */
  async sweepIdleTenants(): Promise<number> {
    const since = tenantFence.generation;
    this.#sweeping ??= this.#sweepIdle(since).finally(() => {
      this.#sweeping = undefined;
    });
    return this.#sweeping;
  }

  async #sweepIdle(since: number): Promise<number> {
    const tenants = join(this.#config.stateDir, "tenants");
    const names = await readdir(tenants).catch((error: unknown) => {
      if (isRecord(error) && error.code === "ENOENT") return [];
      throw error;
    });
    let removed = 0;
    const paused = new Map<string, RetireSlot>();
    tenants: for (const tenantId of names) {
      if (this.#closed) break;
      if (!TENANT_ID.test(tenantId)) continue;
      const stateRoot = join(tenants, tenantId);
      for (;;) {
        const lastActivity = await tenantFence.scope(() => this.#lastActivity(stateRoot), { fresh: true, since }).catch(() => {
          writeDiagnostic("idle tenant activity unavailable");
          return undefined;
        });
        if (lastActivity === undefined || Date.now() - lastActivity < TENANT_IDLE_MS) continue tenants;
        let slot: RetireSlot | undefined;
        try {
          slot = await this.#tenantRetireSlot(stateRoot, paused);
        } catch (error) {
          writeDiagnostic(`idle tenant retirement not confirmed: reason=${error instanceof IdleRetirementUnconfirmedError ? error.reason : "local_state"}`);
          continue tenants;
        }
        // Read again with no await before the removal is registered: a call seen meanwhile keeps the tenant.
        if (this.#closed) break tenants;
        if (Date.now() - Math.max(lastActivity, this.#lastCalls.get(stateRoot) ?? 0) < TENANT_IDLE_MS) continue tenants;
        if (this.#idleSignalWrites.has(stateRoot)) continue tenants;
        if ((this.#liveExposureUntil.get(stateRoot) ?? 0) > Date.now()) continue tenants;
        // Do not let a slow approval for one account block every other account's retirement.
        const pending = `${this.#pendingDirectory(stateRoot)}/`;
        for (const work of [this.#linkCreations, this.#collections]) {
          for (const path of work.keys()) {
            if (path.startsWith(pending)) continue tenants;
          }
        }
        if (slot?.status !== undefined) continue tenants;
        if (slot === undefined || slot.until <= Date.now()) break;
        // Do not fence an idle tenant during normal spacing: a successful call meanwhile may keep it.
        if (!await this.#waitForRetire(slot.until)) break tenants;
      }
      const removal: Promise<IdleRemoval> = tenantFence.scope(() => this.#removeTenant(stateRoot, paused, true), { fresh: true, since })
        .catch((error: unknown) => {
          const failure = error instanceof IdleRetirementUnconfirmedError ? error.reason : "local_state";
          writeDiagnostic(`idle tenant retirement not confirmed: reason=${failure}`);
          return failure;
        })
        .finally(() => this.#idleRemovals.delete(stateRoot));
      this.#idleRemovals.set(stateRoot, removal);
      const result = await removal;
      if (result === "retired") {
        removed++;
        writeDiagnostic("idle tenant removed");
      } else if (result === "nothing_live") {
        removed++;
        writeDiagnostic("idle tenant removed nothing live");
      }
    }
    return removed;
  }

  /** If our node is paused, find another destination that can progress before skipping the tenant. */
  async #tenantRetireSlot(stateRoot: string, paused: ReadonlyMap<string, RetireSlot>): Promise<RetireSlot | undefined> {
    if (await fileModifiedAt(this.#keyPath(stateRoot)) === undefined) return undefined;
    const ownHost = new URL(this.#config.nodeHost).origin;
    let ledger = paused.has(ownHost) ? undefined : await readJson<RetireLedger>(this.#retireLedger);
    const own = paused.get(ownHost) ?? currentRetireSlot(ledger, ownHost);
    if (own?.status === undefined) return own;

    const { session, additional } = await this.#retirementGrants(stateRoot);
    if (session === null && additional.length === 0) return own;
    const { hosts } = await this.#retirementTargets(session, additional);
    if (ledger === undefined) ledger = await readJson<RetireLedger>(this.#retireLedger);
    let spaced: RetireSlot | undefined;
    let backoff = own;
    for (const host of hosts) {
      const slot = paused.get(host) ?? currentRetireSlot(ledger, host);
      if (!slot) return undefined;
      if (slot.status === undefined) {
        if (!spaced || slot.until < spaced.until) spaced = slot;
      } else if (slot.until < backoff.until) backoff = slot;
    }
    return spaced ?? backoff;
  }

  /** Last verified activity; a lost result can be bounded only by its durable request creation. */
  async #lastActivity(stateRoot: string): Promise<number | undefined> {
    if (await fileModifiedAt(this.#retiringPath(stateRoot)) !== undefined) return 0;
    await this.#restoreApprovalPolling(stateRoot);
    const [marker, session, key, exposures] = await Promise.all([
      fileModifiedAt(this.#callMarkerPath(stateRoot)),
      fileModifiedAt(this.#sessionPath(stateRoot)),
      fileModifiedAt(this.#keyPath(stateRoot)),
      readJson<LeaseExposures>(this.#leaseExposuresPath(stateRoot)),
    ]);
    if (session === undefined && key === undefined) return undefined;
    const verified = Math.max(this.#lastCalls.get(stateRoot) ?? 0, marker ?? 0);
    let unknownSince = exposures?.unknownSince || Infinity;
    const now = Date.now();
    for (const exposure of Object.values(exposures?.pending ?? {})) {
      if (!Number.isFinite(exposure.createdAt) || !Number.isFinite(exposure.expiresAt)) {
        throw new Error("Invalid stored approval exposure.");
      }
      if (exposure.expiresAt > now) return undefined;
      unknownSince = Math.min(unknownSince, exposure.createdAt);
    }
    return verified || (Number.isFinite(unknownSince) ? unknownSince : Math.max(session ?? 0, key ?? 0));
  }

  /** Resume durable polling and backfill the custody record for pre-upgrade exposed links. */
  async #restoreApprovalPolling(stateRoot: string): Promise<void> {
    const directory = this.#pendingDirectory(stateRoot);
    const names = await readdir(directory).catch((error: unknown) => {
      if (isRecord(error) && error.code === "ENOENT") return [];
      throw error;
    });
    for (const name of names) {
      if (!name.endsWith(".json") && !name.endsWith(".json.processing")) continue;
      const pending = await readJson<PendingApproval>(join(directory, name));
      if (pending?.version !== PENDING_VERSION || pending.openkey === undefined) continue;
      await this.#retainLegacyExposure(stateRoot, pending);
      if (collectionDeadline(pending.openkey) > Date.now()) {
        this.#startCollectionPoll(stateRoot, pending.nonce);
      }
    }
  }

  async #retainLegacyExposure(stateRoot: string, pending: PendingApproval): Promise<void> {
    const openkey = pending.openkey;
    if (openkey?.request?.renewal === undefined || openkey.storedCid !== undefined) return;
    const createdAt = Date.parse(pending.createdAt);
    const expiresAt = Date.parse(openkey.expiresAt);
    const exposures = await readJson<LeaseExposures>(this.#leaseExposuresPath(stateRoot));
    if (exposures?.pending[openkey.requestId] !== undefined ||
      (expiresAt <= Date.now() && (exposures?.unknownSince || Infinity) <= createdAt)) return;
    await this.#updateIdleSignals(stateRoot, { exposure: { id: openkey.requestId, createdAt, expiresAt } });
  }

  async #recordSuccessfulUse(stateRoot: string): Promise<void> {
    if (await fileModifiedAt(this.#retiringPath(stateRoot)) !== undefined || this.#idleRemovals.has(stateRoot)) return;
    const calledAt = Date.now();
    await this.#updateIdleSignals(stateRoot, { at: calledAt });
  }

  async #updateIdleSignals(
    stateRoot: string,
    change: { at?: number; exposure?: { id: string; createdAt: number; expiresAt: number }; resolved?: string },
  ): Promise<void> {
    if (change.at !== undefined) {
      this.#lastCalls.set(stateRoot, Math.max(this.#lastCalls.get(stateRoot) ?? 0, change.at));
    }
    const prior = this.#idleSignalWrites.get(stateRoot);
    const updating = (async () => {
      if (prior) await prior.catch(() => undefined);
      if (change.at !== undefined) {
        const marker = this.#callMarkerPath(stateRoot);
        const previous = await fileModifiedAt(marker);
        if (previous === undefined || change.at > previous) await secureWrite(marker, "", change.at);
      }
      if (change.exposure !== undefined || change.resolved !== undefined) {
        const path = this.#leaseExposuresPath(stateRoot);
        const exposures = await readJson<LeaseExposures>(path) ?? { unknownSince: 0, pending: {} };
        if (change.resolved !== undefined) delete exposures.pending[change.resolved];
        const now = Date.now();
        let liveUntil = 0;
        for (const [id, exposure] of Object.entries(exposures.pending)) {
          if (exposure.expiresAt + RESULT_COLLECTION_GRACE_MS > now) {
            liveUntil = Math.max(liveUntil, exposure.expiresAt);
            continue;
          }
          exposures.unknownSince = Math.min(exposures.unknownSince || Infinity, exposure.createdAt);
          delete exposures.pending[id];
        }
        if (change.exposure !== undefined) {
          const { id, createdAt, expiresAt } = change.exposure;
          if (!Number.isFinite(createdAt) || !Number.isFinite(expiresAt) || expiresAt <= createdAt) {
            throw new Error("Invalid approval link expiry.");
          }
          exposures.pending[id] = { createdAt, expiresAt };
          liveUntil = Math.max(liveUntil, expiresAt);
        }
        await secureWrite(path, exposures);
        if (liveUntil > now) this.#liveExposureUntil.set(stateRoot, liveUntil);
        else this.#liveExposureUntil.delete(stateRoot);
      }
    })();
    this.#idleSignalWrites.set(stateRoot, updating);
    try {
      await updating;
    } finally {
      if (this.#idleSignalWrites.get(stateRoot) === updating) this.#idleSignalWrites.delete(stateRoot);
    }
  }

  async #waitForRetire(until: number): Promise<boolean> {
    for (let wait = until - Date.now(); wait > 0 && !this.#closed; wait = until - Date.now()) {
      const woken = new AbortController();
      const wake = () => woken.abort();
      this.#wakePacing.add(wake);
      await sleep(Math.min(wait, 2_147_483_647), undefined, { signal: woken.signal, ref: false }).catch(() => undefined);
      this.#wakePacing.delete(wake);
    }
    return !this.#closed;
  }


  /**
   * Fence new approval work, then retire the key at the node before touching saved authority. A node holding no live
   * grant for the key has nothing to record: no authority is left for the node to refuse, so the tenant goes the same way.
   */
  async #removeTenant(stateRoot: string, paused: Map<string, RetireSlot>, slotChecked = false): Promise<"retired" | "nothing_live"> {
    if (!slotChecked) {
      const slot = await this.#tenantRetireSlot(stateRoot, paused);
      if (slot?.status !== undefined) throw new IdleRetirementUnconfirmedError(slot.status === 429 ? "rate_limited" : "unavailable", slot.until);
    }
    const retiring = this.#retiringPath(stateRoot);
    const retiringSince = await fileModifiedAt(retiring);
    if (retiringSince === undefined) {
      await secureWrite(retiring, true);
    } else if (await fileModifiedAt(this.#keyPath(stateRoot)) === undefined) {
      // A removal that stopped after the key went. The key is deleted only once the node confirmed retirement,
      // so only local files are left, and there is no key to retire with: finish them, with the fence last.
      await this.#removeCustody(stateRoot);
      this.#lastCalls.delete(stateRoot);
      this.#bootstrapStoredAt.delete(stateRoot);
      this.#liveExposureUntil.delete(stateRoot);
      return "retired";
    }
    const tenant = await this.#readTenantAt(stateRoot);
    if (this.#config.beforeKeyRetired !== undefined) {
      const signal = AbortSignal.timeout(BEFORE_RETIRE_TIMEOUT_MS);
      const stopped = new Promise<never>((_resolve, reject) => {
        signal.addEventListener("abort", () => reject(signal.reason), { once: true });
      });
      try {
        await Promise.race([this.#config.beforeKeyRetired(stateRoot, signal), stopped]);
      } catch {
        throw new IdleRetirementUnconfirmedError("unfinished_work");
      }
    }
    const { session, additional } = await this.#retirementGrants(stateRoot);
    const delegations: string[] = [];
    if (session !== null) delegations.push(retirementRoot(session));
    for (const entry of additional) delegations.push(retirementRoot(isRecord(entry) ? entry.delegation : undefined));
    const { hosts, knownNodeIds } = await this.#retirementTargets(session, additional);
    const key = createPrivateKey({ key: tenant.jwk, format: "jwk" });
    // A destination owns its turn until the node has answered and its deadline is durable. Different destinations
    // can progress independently. Wait for them all, including on failure: no work may outlive its tenant fence.
    const results = await Promise.allSettled(hosts.map((host) => orderedRetirement(`${this.#retireLedger}\0${host}`, async () => {
      const spacing = this.#config.retireSpacingMs ?? RETIRE_SPACING_MS;
      let slot = paused.get(host) ?? currentRetireSlot(await readJson<RetireLedger>(this.#retireLedger), host);
      if (slot?.status !== undefined) {
        paused.set(host, slot);
        throw new IdleRetirementUnconfirmedError(slot.status === 429 ? "rate_limited" : "unavailable", slot.until);
      }
      if (!await this.#waitForRetire(slot?.until ?? 0)) throw new IdleRetirementUnconfirmedError("unavailable");
      let unclear = false;
      const receipt = await retireSessionKey({
        hosts: [host], knownNodeIds, delegations,
        signer: {
          verificationMethod: tenant.sessionDid,
          signJwt: async (header, payload) => {
            // Subsequent chunks and SDK retries each need a slot too. Wait before the fetch timeout starts.
            if (slot?.status === undefined && !await this.#waitForRetire(slot?.until ?? 0)) throw new Error("Store closed.");
            const input = `${Buffer.from(JSON.stringify(header)).toString("base64url")}.${Buffer.from(JSON.stringify(payload)).toString("base64url")}`;
            return `${input}.${sign(null, Buffer.from(input), key).toString("base64url")}`;
          },
        },
        fetch: Object.assign(async (input: string | URL | Request, init?: RequestInit): Promise<Response> => {
          if (slot?.status !== undefined) return new Response(null, { status: slot.status });
          if (this.#closed) throw new Error("Store closed.");
          // Resolve the host again before each request; do not follow redirects.
          if (!await usableNodeAddress(host, this.#config.nodeHost, this.#ownerRecordOptions)) throw new Error("Node address unavailable.");
          const retire = init?.method === "POST";
          if (retire && spacing > 0) {
            slot = { until: Math.ceil(Date.now() + spacing) };
            await saveRetireSlot(this.#retireLedger, host, slot);
          }
          const response = await globalThis.fetch(input, { ...init, redirect: "error" });
          const after = response.headers.get("retry-after");
          if (response.status === 429 || (!response.ok && after !== null)) {
            const now = Date.now();
            const deadline = after !== null && /^\d+$/.test(after) ? now + Number(after) * 1000 : Date.parse(after ?? "");
            slot = {
              until: Math.max(slot?.until ?? 0, now + spacing, Number.isNaN(deadline) ? now + RATE_LIMIT_WAIT_MS : Math.min(deadline, Number.MAX_SAFE_INTEGER)),
              status: response.status === 429 ? 429 : 503,
            };
            paused.set(host, slot);
            await saveRetireSlot(this.#retireLedger, host, slot);
          } else if (retire && spacing > 0) {
            // Space from receipt too: time spent persisting a reservation or waiting on the network is not idle time.
            slot = { until: Math.ceil(Date.now() + spacing) };
            await saveRetireSlot(this.#retireLedger, host, slot);
          }
          if (retire && response.ok) {
            const body: unknown = await response.clone().json().catch(() => undefined);
            if (!isRecord(body) || typeof body.recorded !== "boolean") unclear = true;
          }
          return response;
        }, { preconnect: globalThis.fetch.preconnect }),
        sleep: async (ms) => {
          if (slot?.status !== undefined || this.#closed) return;
          // The SDK's transient-error delay belongs to this destination as well, even across a restart.
          slot = { until: Math.max(slot?.until ?? 0, Date.now() + ms) };
          await saveRetireSlot(this.#retireLedger, host, slot);
          await this.#waitForRetire(slot.until);
        },
      });
      if (slot?.status !== undefined) throw new IdleRetirementUnconfirmedError(slot.status === 429 ? "rate_limited" : "unavailable", slot.until);
      if (receipt.nothingToRecord.includes(host)) {
        if (unclear) throw new IdleRetirementUnconfirmedError("bad_response");
        return "nothing_live";
      }
      if (!receipt.confirmed.includes(host)) throw new IdleRetirementUnconfirmedError(retirementFailure(receipt.notConfirmed[0]));
      return "retired";
    })));
    // Wake when the first paused destination can progress, even if another must wait longer.
    let backoff: IdleRetirementUnconfirmedError | undefined;
    for (const result of results) {
      if (result.status === "rejected" && result.reason instanceof IdleRetirementUnconfirmedError &&
        result.reason.retryAt !== undefined && result.reason.retryAt < (backoff?.retryAt ?? Infinity)) backoff = result.reason;
    }
    if (backoff) throw backoff;
    for (const result of results) if (result.status === "rejected") throw result.reason;
    const nothingLive = results.every((result) => result.status === "fulfilled" && result.value === "nothing_live");
    await this.#clearAuthority(tenant);
    await this.#removeCustody(stateRoot);
    this.#lastCalls.delete(stateRoot);
    this.#bootstrapStoredAt.delete(stateRoot);
    this.#liveExposureUntil.delete(stateRoot);
    return nothingLive ? "nothing_live" : "retired";
  }

  async #retirementGrants(stateRoot: string): Promise<{ session: unknown; additional: unknown[] }> {
    const [session, additional] = await Promise.all([
      readJson<unknown>(this.#sessionPath(stateRoot)),
      readJson<unknown>(this.#additionalPath(stateRoot)),
    ]);
    if (additional !== null && !Array.isArray(additional)) throw new Error("Malformed stored grants.");
    return { session, additional: additional ?? [] };
  }

  /**
   * The nodes a tenant's grants are retired on: every node the owner's location record lists for the spaces the
   * stored grants cover, every node a stored grant was activated on, and this server's node. A registry that cannot
   * be read leaves the tenant for a later pass.
   */
  async #retirementTargets(session: unknown, additional: readonly unknown[]): Promise<RetirementTargets> {
    const spaces: string[] = [];
    const activationHosts: string[] = [];
    const hostsOf = (value: unknown) => {
      if (!isRecord(value)) return;
      if (typeof value.spaceId === "string") spaces.push(value.spaceId);
      if (typeof value.host === "string") activationHosts.push(value.host);
      for (const field of [value.tinycloudHosts, value.activatedHosts]) {
        if (Array.isArray(field)) for (const host of field) if (typeof host === "string") activationHosts.push(host);
      }
    };
    hostsOf(session);
    for (const entry of additional) hostsOf(isRecord(entry) ? entry.delegation : undefined);
    try {
      return await retirementTargets(
        { nodeHost: this.#config.nodeHost, spaces, activationHosts },
        this.#ownerRecordOptions,
      );
    } catch {
      throw new IdleRetirementUnconfirmedError("unavailable");
    }
  }

  get #ownerRecordOptions(): OwnerRecordOptions {
    return {
      allowPrivateHosts: this.#config.allowPrivateNodeHosts === true,
      nodeHost: this.#config.nodeHost,
      ...(this.#config.nodeAddressLookup === undefined ? {} : { lookup: this.#config.nodeAddressLookup }),
    };
  }

  /**
   * The check every node a tool call or grant routes to passes before it is contacted: this server's node, or a
   * public host whose name resolves only to public addresses. A name that cannot be resolved fails the request.
   * `undefined` when `allowPrivateNodeHosts` admits every node.
   */
  get nodeDestinationCheck(): NodeDestinationCheck | undefined {
    if (this.#config.allowPrivateNodeHosts === true) return undefined;
    return (url) => usableNodeAddress(url, this.#config.nodeHost, this.#ownerRecordOptions);
  }

  /** `run` with {@link nodeDestinationCheck} on the runtimes its operations create. */
  #withNodeCheck<T>(run: () => Promise<T>): Promise<T> {
    const check = this.nodeDestinationCheck;
    return check === undefined ? run() : withNodeDestinationCheck(check, run);
  }

  /**
   * A node this store creates itself (approval restore, session check, native activation): this server's node, the
   * registry the operations runtime reads, and {@link nodeDestinationCheck} on every node a route picks.
   */
  #storeNode(): TinyCloudNode {
    const check = this.nodeDestinationCheck;
    const registryUrl = ownerRegistryUrl();
    return new TinyCloudNode({
      host: this.#config.nodeHost,
      ...(check === undefined ? {} : { acceptDestination: check }),
      ...(registryUrl === undefined ? {} : { tinycloudRegistryUrl: registryUrl }),
    });
  }

  /**
   * Remove the custody this server holds for a retired tenant, by name: the delegate key, session, grants, approvals,
   * markers and caches (`CUSTODY_PROFILE_NAMES`, `CUSTODY_TINYCLOUD_FILE`). Every other file in the state directory
   * is not ours to delete and stays, and so does any directory that still holds one. The key and the retiring fence
   * go last, so an interrupted removal can be retried.
   */
  async #removeCustody(stateRoot: string): Promise<void> {
    const tinycloud = join(stateRoot, ".tinycloud");
    const profiles = join(tinycloud, "profiles");
    const profile = join(profiles, PROFILE);
    await removeNamed(profile, (name) => name === "pending" || (name !== "key.json" && CUSTODY_PROFILE_FILE.test(name)));
    await removeNamed(tinycloud, (name) => name !== "retiring" && CUSTODY_TINYCLOUD_FILE.test(name));
    await rm(this.#keyPath(stateRoot), { force: true });
    await rm(this.#retiringPath(stateRoot), { force: true });
    await this.#pruneEmptyCustodyDirectories(stateRoot);
  }

  /** rmdir removes only the layout's empty directories. User files, including tc-apps.json, stay put. */
  async #pruneEmptyCustodyDirectories(stateRoot: string): Promise<void> {
    const tinycloud = join(stateRoot, ".tinycloud");
    const profiles = join(tinycloud, "profiles");
    for (const directory of [join(profiles, PROFILE), profiles, tinycloud, stateRoot]) {
      await rmdir(directory).catch((error: unknown) => {
        if (!(isRecord(error) && (error.code === "ENOENT" || error.code === "ENOTEMPTY" || error.code === "EEXIST"))) throw error;
      });
    }
  }

  /** Whether a stored request opens on, and is collected from, the OpenKey origins this server is configured with. */
  #currentRequest(openkey: OpenKeyRequestState): boolean {
    return openkey.apiOrigin === this.#endpoints.openkeyApiOrigin &&
      URL.canParse(openkey.link) && URL.canParse(this.#endpoints.openkeyOrigin) &&
      new URL(openkey.link).origin === new URL(this.#endpoints.openkeyOrigin).origin;
  }

  /**
   * What this server asks OpenKey for now. A connection asks for its lifetime, the standing purpose and the 90-day
   * lease. A scoped grant without secrets asks for the task lifetime (30 days) and, when it outlasts that, the same
   * standing lease. A scoped grant that reaches secrets or decryption asks for the secret lifetime (1 hour) and no
   * lease or purpose: one secret never turns standing renewal on (TC-4600).
   */
  #ask(kind: PendingApproval["kind"], permissions: readonly PermissionEntry[]): {
    grantLifetimeSeconds: number; leaseLifetimeSeconds?: number; purpose?: "standing";
  } {
    if (kind === "bootstrap") {
      return { grantLifetimeSeconds: this.#bootstrapGrantLifetimeSeconds, leaseLifetimeSeconds: BOOTSTRAP_LEASE_SECONDS, purpose: "standing" };
    }
    if (isSensitivePermissions(permissions)) return { grantLifetimeSeconds: this.#secretGrantLifetimeSeconds };
    return this.#taskGrantLifetimeSeconds < TASK_LEASE_SECONDS
      ? { grantLifetimeSeconds: this.#taskGrantLifetimeSeconds, leaseLifetimeSeconds: TASK_LEASE_SECONDS, purpose: "standing" }
      : { grantLifetimeSeconds: this.#taskGrantLifetimeSeconds };
  }

  /**
   * Whether a request asks for no more than this server grants. A scoped request is held to the lifetime for its
   * kind (secrets or not), so one opened under an older, longer setting never stores a longer scoped grant. A shorter
   * ask is always allowed.
   */
  #withinGrantCeiling(
    kind: PendingApproval["kind"],
    openkey: OpenKeyRequestState,
    permissions: readonly PermissionEntry[],
  ): boolean {
    return kind === "bootstrap" || openkey.request.grantLifetimeSeconds <= this.#ask(kind, permissions).grantLifetimeSeconds;
  }

  /**
   * Whether a stored request is the ask this server makes now, so a link is served or reused only for it. It is
   * signed by this address's requester key and carries exactly the current lease and purpose (see `#ask`).
   */
  #askCurrent(kind: PendingApproval["kind"], openkey: OpenKeyRequestState, permissions: readonly PermissionEntry[]): boolean {
    const { renewal, purpose, requesterDid } = openkey.request;
    if (requesterDid !== this.#requester.did) return false;
    const ask = this.#ask(kind, permissions);
    const leaseCurrent = ask.leaseLifetimeSeconds === undefined
      ? renewal === undefined
      : renewal?.version === 1 && renewal.leaseLifetimeSeconds === ask.leaseLifetimeSeconds;
    return leaseCurrent && purpose === ask.purpose && this.#withinGrantCeiling(kind, openkey, permissions);
  }

  async #storeBootstrap(
    tenant: TenantProfile,
    pending: PendingApproval,
    data: Record<string, unknown>,
    resultOwner: string,
    renewal: ApprovalRenewal | undefined,
  ): Promise<{ cid: string; approvedAt: number }> {
    const { node, session } = await this.#restoreApproval(tenant, data, resultOwner);
    const issuedAt = this.#assertCurrentApproval(pending, session);
    // An approval is stored only when its verified signer is the OAuth principal that asked.
    if (!pending.ownerDids.some((did) => samePrincipal(node.did, did))) {
      throw new ApprovalOwnerMismatchError();
    }
    // The verifier reports one entry per signed action; the SDK subset check
    // judges each requested entry against every matching grant together.
    if (!isCapabilitySubset(pending.permissions, node.getVerifiedSessionCapabilities()).subset) {
      throw new Error("The approved delegation does not cover the requested account access.");
    }
    const approvedHost = await this.#approvedNodeHost(pending);
    const approvedAt = renewal === undefined
      ? issuedAt
      : await this.#admitRenewal(tenant, node.did, session, renewal, approvedHost);
    const profile = await readJson<Record<string, unknown>>(this.#profilePath(tenant.stateRoot));
    await secureWrite(this.#profilePath(tenant.stateRoot), {
      ...profile,
      ownerDid: normalizeDid(node.did),
      spaceId: session.spaceId,
    });
    await this.#installBootstrap(tenant.stateRoot, session, approvedHost, renewal);
    return { cid: session.delegationCid, approvedAt };
  }

  async #installBootstrap(stateRoot: string, session: CallbackSession, approvedHost: string, renewal?: ApprovalRenewal): Promise<void> {
    const sessionPath = this.#sessionPath(stateRoot);
    const replacing = this.#config.onEventAuthorizationEnded !== undefined && await fileModifiedAt(sessionPath) !== undefined;
    // Keep the approved host and renewal with the session for restores and retirement.
    await secureWrite(sessionPath, {
      authMethod: "openkey",
      ...session,
      activatedHosts: [new URL(approvedHost).origin],
      ...(renewal === undefined ? {} : { renewal }),
    });
    if (replacing) this.#config.onEventAuthorizationEnded?.(stateRoot);
    this.#renewalRequired.delete(stateRoot);
    this.#activeSessions.delete(stateRoot);
  }

  /**
   * Check the owner's renewal lease against the grant it renews, then admit it at the node, before the
   * session is stored. Admission replays the exact signed lease, so a retry admits the same one.
   */
  async #admitRenewal(
    tenant: TenantProfile,
    ownerDid: string,
    session: CallbackSession,
    renewal: ApprovalRenewal,
    nodeHost: string,
  ): Promise<number> {
    let signed: { originalExpiresAt: string; leaseSignedExpiresAt: string };
    try {
      signed = await verifyOwnerRenewalLease(session, ownerDid, renewal);
      if (Date.parse(renewal.approvedAt) > Date.now() + 60_000) throw new Error("Approval time is in the future.");
    } catch (error) {
      throw new ApprovalStageError("renewal", "RENEWAL_LEASE_MISMATCH", undefined, error);
    }
    // The node renews only a grant that outlives a few of its renewal rounds.
    if (Date.parse(signed.originalExpiresAt) - Date.now() < RENEWAL_ADMISSION_LEAD_MS) {
      throw new ApprovalStageError("renewal", "RENEWAL_GRANT_ENDS_TOO_SOON");
    }
    try {
      await admitOwnerRenewalLease({
        host: new URL(nodeHost).origin,
        originalAuthorization: session.delegationHeader.Authorization,
        originalCid: session.delegationCid,
        ownerDid,
        agentDid: tenant.sessionDid.split("#")[0]!,
        spaceId: session.spaceId,
        nodeIdentity: renewal.receipt.nodeIdentity,
        leaseAuthorization: renewal.receipt.leaseAuthorization,
        leaseCid: renewal.receipt.leaseCid,
        leaseExpiresAt: signed.leaseSignedExpiresAt,
        signal: AbortSignal.timeout(10_000),
      });
    } catch (error) {
      const code = isRecord(error) ? error.code : undefined;
      // A changed renewer never renews this lease, and an ended grant cannot start one: ask again.
      if (code === RENEWAL_RENEWER_CHANGED || code === RENEWAL_LEASE_ORIGINAL_EXPIRED) {
        throw new ApprovalStageError("renewal", code, undefined, error);
      }
      throw new ApprovalDeferredError("approval renewal admission deferred: code=NODE_UNAVAILABLE", error);
    }
    return Date.parse(renewal.approvedAt);
  }

  async #storeDelegation(
    tenant: TenantProfile,
    pending: PendingApproval,
    data: Record<string, unknown>,
    resultOwner: string,
    renewal: ApprovalRenewal | undefined,
  ): Promise<{ cid: string; approvedAt: number }> {
    tenantFence.touch(tenant.stateRoot);
    if (pending.requestId === undefined) throw new Error("Authority request is missing.");
    // Unlike bootstrap there is no empty-list exemption: a delegation is only
    // imported when its verified signer is the OAuth principal that asked.
    const { node, session } = await this.#restoreApproval(tenant, data, resultOwner);
    const issuedAt = this.#assertCurrentApproval(pending, session);
    if (!pending.ownerDids.some((did) => samePrincipal(node.did, did))) throw new ApprovalOwnerMismatchError();
    // A grant that reaches secrets or decryption is never renewed, and lasts no longer than it was asked for.
    if (isSensitivePermissions(pending.permissions)) {
      if (renewal !== undefined) throw new ApprovalStageError("renewal", "RENEWAL_LEASE_MISMATCH");
      const ends = Date.parse(/^Expiration Time: ([^\r\n]+)\r?$/m.exec(session.siwe)?.[1] ?? "");
      if (!(ends - issuedAt <= (this.#secretGrantLifetimeSeconds + SECRET_GRANT_CLOCK_SKEW_SECONDS) * 1_000)) {
        throw new ApprovalStageError("restore_approval", "GRANT_LIFETIME_EXCEEDED");
      }
    }
    // The lease is checked against the grant and admitted at the node before the grant is stored with it, as for the
    // connection; replay past the grant's signed end then goes through the node's verified renewal.
    const approvedHost = await this.#approvedNodeHost(pending);
    const approvedAt = renewal === undefined
      ? issuedAt
      : await this.#admitRenewal(tenant, node.did, session, renewal, approvedHost);
    // OpenKey returns a signed-login (CACAO) delegation. Every field is
    // projected from the verified SIWE; `tinycloud.auth.import` verifies it
    // again and checks it stays within the stored request.
    let delegation: PortableDelegation;
    try {
      delegation = siweRuntimeDelegation(node, {
        authorization: session.delegationHeader.Authorization,
        cid: session.delegationCid,
        spaceId: session.spaceId,
        ownerAddress: session.address,
        chainId: session.chainId,
        siwe: session.siwe,
        signature: session.signature,
        // Activated by OpenKey on the node the request named; the import reconciles it with the owner's record.
        host: approvedHost,
      });
    } catch (error) {
      throw new ApprovalStageError(
        "siwe_runtime_delegation",
        "DELEGATION_REJECTED",
        error instanceof RuntimeDelegationRejectedError ? error.reason : undefined,
        error,
      );
    }
    const result = await this.#withNodeCheck(() => invokeOperation(
      "tinycloud.auth.import",
      1,
      { profile: PROFILE, stateRoot: tenant.stateRoot },
      {
        kind: "tinycloud.auth.delegation",
        version: 1,
        requestId: pending.requestId,
        delegationCid: delegation.cid,
        delegation,
        ...(renewal === undefined ? {} : { renewal }),
      },
    ));
    if (result.status === "error") {
      const reason = result.error.details?.reason;
      // Only a refused node activation carries a rejection reason on DELEGATION_REJECTED.
      throw new ApprovalStageError(
        result.error.code === "DELEGATION_REJECTED" && typeof reason === "string" ? "activation" : "auth_import",
        result.error.code,
        typeof reason === "string" ? reason : undefined,
      );
    }
    if (result.status !== "ok") throw new ApprovalStageError("auth_import", "AUTHORITY_REQUIRED");
    return { cid: session.delegationCid, approvedAt };
  }

  /**
   * The node an approval was asked for and activated on: the request's node, or this server's node when the request
   * named none. A request node that is not a public host or no longer resolves only to public addresses refuses the
   * approval; one whose name cannot be resolved now defers it to the next collection. Either way nothing is stored.
   */
  async #approvedNodeHost(pending: PendingApproval): Promise<string> {
    const origin = pending.openkey?.request.nodeOrigin;
    if (origin === undefined || !URL.canParse(origin)) return this.#config.nodeHost;
    const approved = new URL(origin).origin;
    if (approved === new URL(this.#config.nodeHost).origin) return this.#config.nodeHost;
    let usable: boolean;
    try {
      usable = await usableNodeAddress(approved, this.#config.nodeHost, this.#ownerRecordOptions);
    } catch (error) {
      throw new ApprovalDeferredError("approval node address check deferred: code=NODE_UNAVAILABLE", error);
    }
    if (!usable) throw new ApprovalStageError("activation", "NODE_HOST_REFUSED");
    return approved;
  }

  #assertCurrentApproval(pending: PendingApproval, session: CallbackSession): number {
    const issuedAt = Date.parse(/^Issued At: ([^\r\n]+)\r?$/m.exec(session.siwe)?.[1] ?? "");
    if (!Number.isFinite(issuedAt) || issuedAt < Date.parse(pending.createdAt)) {
      throw new ApprovalStageError("restore_approval", "APPROVAL_PREDATES_REQUEST");
    }
    return issuedAt;
  }

  /**
   * Verify OpenKey's delegation as a SIWE session for this tenant's key. It
   * must carry the full signed proof (SIWE, signature, address and chain), so
   * the WASM verifier always runs: it binds the authorization bytes and CID to
   * the signed SIWE, and `node.did` is the wallet that signed exactly the
   * delegation being stored. That wallet must be the owner OpenKey's result
   * names.
   */
  async #restoreApproval(
    tenant: TenantProfile,
    data: Record<string, unknown>,
    resultOwner: string,
  ): Promise<{ node: TinyCloudNode; session: CallbackSession }> {
    let session: CallbackSession;
    try {
      session = sessionFromCallback(data, tenant.jwk);
    } catch (error) {
      throw new ApprovalStageError("restore_approval", "CALLBACK_INCOMPLETE", undefined, error);
    }
    const node = this.#storeNode();
    try {
      await node.restoreSession(session);
    } catch (error) {
      throw new ApprovalStageError(
        "restore_approval",
        error instanceof InvalidRestoredSessionError || error instanceof UnsupportedSessionRestoreError
          ? error.code
          : "SESSION_RESTORE_FAILED",
        undefined,
        error,
      );
    }
    if (!samePrincipal(node.sessionDid, tenant.sessionDid)) {
      throw new ApprovalStageError("restore_approval", "SESSION_MISMATCH");
    }
    if (!samePrincipal(node.did, resultOwner)) {
      throw new ApprovalStageError("restore_approval", "RESULT_OWNER_MISMATCH");
    }
    return { node, session };
  }

  async #ensureTenant(app: ConnectedMcpApp): Promise<TenantProfile> {
    const tenantId = this.#tenantId(app);
    const stateRoot = join(this.#config.stateDir, "tenants", tenantId);
    await this.#idleRemovals.get(stateRoot);
    if (await fileModifiedAt(this.#retiringPath(stateRoot)) !== undefined) {
      throw new Error("The hosted delegate is being retired.");
    }
    let initializing = this.#initializing.get(tenantId);
    if (initializing === undefined) {
      initializing = this.#detached(() => this.#initializeTenant(tenantId, app)).finally(() => {
        this.#initializing.delete(tenantId);
      });
      this.#initializing.set(tenantId, initializing);
    }
    return initializing;
  }

  async #hasValidSession(
    tenant: TenantProfile,
    ownerDids: readonly string[],
    fresh = false,
  ): Promise<boolean> {
    return (await this.#sessionState(tenant, ownerDids, fresh)) !== "invalid";
  }

  async #sessionState(
    tenant: TenantProfile,
    ownerDids: readonly string[],
    fresh = false,
    probeMs = SESSION_PROBE_MS,
  ): Promise<SessionState> {
    if (this.#renewalRequired.has(tenant.stateRoot)) return "invalid";
    const key = JSON.stringify([tenant.stateRoot, ownerDids.map(normalizeDid), fresh, probeMs]);
    const current = this.#sessionChecks.get(key);
    if (current) return current;
    const checking = this.#detached(() => this.#checkSession(tenant, ownerDids, fresh, probeMs)).finally(() => {
      this.#sessionChecks.delete(key);
    });
    this.#sessionChecks.set(key, checking);
    return checking;
  }

  async #checkSession(
    tenant: TenantProfile,
    ownerDids: readonly string[],
    fresh: boolean,
    probeMs: number,
  ): Promise<SessionState> {
    let raw: Record<string, unknown> | null;
    try {
      raw = await readJson<Record<string, unknown>>(this.#sessionPath(tenant.stateRoot));
    } catch (error) {
      if (!(error instanceof SyntaxError)) throw error;
      await this.#clearAuthority(tenant);
      return "invalid";
    }
    if (raw === null) return "invalid";
    const node = this.#storeNode();
    try {
      // Past its signed end, a session stored with a renewal lease restores only through the node.
      await restoreStoredSession(node, raw as unknown as TinyCloudSession, raw);
    } catch (error) {
      const header = isRecord(raw.delegationHeader) ? raw.delegationHeader.Authorization : undefined;
      const signedExpiry = typeof header === "string" ? signedCompactUcanExpiry(header) : undefined;
      const siweExpiry = typeof raw.siwe === "string"
        ? /^Expiration Time: ([^\r\n]+)\r?$/m.exec(raw.siwe)?.[1]
        : undefined;
      const expiry = signedExpiry ?? (siweExpiry === undefined ? undefined : new Date(siweExpiry));
      if (expiry !== undefined && expiry.getTime() <= Date.now()) {
        // An ended, stopped or re-issued lease asks again; a node that did not answer confirms nothing.
        const ended = isRecord(error) && error.code === "AUTH_EXPIRED";
        if (liveStoredLease(raw) !== undefined && !ended) return "unknown";
        this.#config.onEventAuthorizationEnded?.(tenant.stateRoot);
        return "invalid";
      }
      await this.#clearAuthority(tenant);
      return "invalid";
    }
    if (!samePrincipal(node.sessionDid, tenant.sessionDid) ||
      !ownerDids.some((did) => samePrincipal(node.did, did))) return "invalid";
    const additional = await readJson<unknown>(this.#additionalPath(tenant.stateRoot));
    const cids = [raw.delegationCid];
    if (additional !== null) {
      if (!Array.isArray(additional)) throw new Error("Stored TinyCloud authority is unavailable.");
      for (const entry of additional) {
        const cid = isRecord(entry) && isRecord(entry.delegation) ? entry.delegation.cid : undefined;
        cids.push(cid);
      }
    }
    if (!cids.every((cid): cid is string => typeof cid === "string" && cid.length > 0)) {
      throw new Error("Stored TinyCloud authority is unavailable.");
    }
    const fingerprint = cids.join("\n");
    const cached = this.#activeSessions.get(tenant.stateRoot);
    if (!fresh && cached?.cids === fingerprint && cached.until > Date.now()) return "valid";
    // A node refusal is actionable only when it names this stored permission.
    const probeStarted = performance.now();
    let timer: NodeJS.Timeout | undefined;
    const timeout = new Promise<typeof PROBE_TIMED_OUT>((resolve) => {
      timer = setTimeout(() => resolve(PROBE_TIMED_OUT), probeMs);
      timer.unref();
    });
    const answer = await Promise.race([
      retryReadOnConnectionReset(() => node.kvForSpace(buildSpaceUri(node.did, "account")).list({ prefix: "spaces/" }))
        .catch(() => undefined),
      timeout,
    ]).finally(() => clearTimeout(timer));
    const probe = answer === PROBE_TIMED_OUT ? undefined : answer;
    const refusal = probe !== undefined && !probe.ok ? nodeRevocationOf(probe.error) : undefined;
    if (refusal !== undefined &&
      (refusal.revokedCid === raw.delegationCid ||
        (refusal.reason === "delegation_ancestor_revoked" && refusal.ancestorCid === raw.delegationCid))) {
      await this.#clearAuthority(tenant);
      return "invalid";
    }
    if (this.#renewalRequired.has(tenant.stateRoot)) return "invalid";
    if (probe?.ok) {
      this.#activeSessions.set(tenant.stateRoot, { cids: fingerprint, until: Date.now() + 30_000 });
      return "valid";
    }
    // Timeouts, transport errors and refusals that do not name this permission
    // leave the stored session in place without confirming it. Only a timeout is "unconfirmed": the node
    // did not answer, so a later call may still confirm it.
    const outcome = answer === PROBE_TIMED_OUT ? "timeout" : probe === undefined ? "error" : "refused";
    if (fresh) {
      writeDiagnostic(`session probe not confirmed: outcome=${outcome} duration_ms=${Math.round(performance.now() - probeStarted)}`);
    }
    return outcome === "timeout" ? "unconfirmed" : "unknown";
  }

  async #clearAuthority(tenant: TenantProfile): Promise<void> {
    const current = this.#clearing.get(tenant.stateRoot);
    if (current) return current;
    this.#config.onEventAuthorizationEnded?.(tenant.stateRoot);
    this.#activeSessions.delete(tenant.stateRoot);
    this.#renewalRequired.add(tenant.stateRoot);
    this.#clearedScoped.delete(tenant.stateRoot);
    this.#approvalEpochs.set(
      tenant.stateRoot,
      (this.#approvalEpochs.get(tenant.stateRoot) ?? tenant.approvalEpoch) + 1,
    );
    const clearing = this.#detached(async () => {
      const processing = this.#approvalProcessing.get(tenant.stateRoot);
      if (processing) await processing.catch(() => undefined);
      const scoped = this.#scopedClearing.get(tenant.stateRoot);
      if (scoped) await scoped;
      this.#renewalRequired.add(tenant.stateRoot);
      const profilePath = this.#profilePath(tenant.stateRoot);
      const profile = await readJson<Record<string, unknown>>(profilePath);
      await secureWrite(profilePath, {
        ...profile,
        approvalEpoch: this.#approvalEpochs.get(tenant.stateRoot),
      });
      await rm(this.#additionalPath(tenant.stateRoot), { force: true });
      await rm(join(tenant.stateRoot, ".tinycloud", "profiles", PROFILE, "auth-requests.json"), { force: true });
      await rm(this.#pendingDirectory(tenant.stateRoot), { recursive: true, force: true });
      await rm(this.#sessionPath(tenant.stateRoot), { force: true });
    }).finally(() => this.#clearing.delete(tenant.stateRoot));
    this.#clearing.set(tenant.stateRoot, clearing);
    await clearing;
  }

  async #initializeTenant(tenantId: string, app: ConnectedMcpApp): Promise<TenantProfile> {
    const stateRoot = join(this.#config.stateDir, "tenants", tenantId);
    const keyPath = this.#keyPath(stateRoot);
    await secureDirectory(join(stateRoot, ".tinycloud", "profiles", PROFILE));
    // Before the key: every key on disk names the connection it belongs to.
    if (await fileModifiedAt(this.#connectionPath(stateRoot)) === undefined) {
      await secureWrite(this.#connectionPath(stateRoot), { version: 1, subject: app.subject, clientId: app.clientId } satisfies StoredConnection);
    }
    let jwk = await readJson<Record<string, unknown>>(keyPath);
    let sessionDid: string;
    if (jwk === null) {
      const generated = generateSessionKey();
      jwk = generated.jwk;
      sessionDid = generated.did;
      await secureWrite(keyPath, jwk);
    } else {
      sessionDid = didFromJwk(jwk);
    }
    const profilePath = this.#profilePath(stateRoot);
    const profile = await readJson<Record<string, unknown>>(profilePath);
    if (profile === null) {
      await secureWrite(profilePath, {
        name: PROFILE,
        host: this.#config.nodeHost,
        chainId: 1,
        spaceName: "default",
        did: sessionDid,
        sessionDid,
        createdAt: new Date().toISOString(),
        posture: "delegate-session",
        operatorType: "agent",
        authMethod: "openkey",
        openkeyHost: this.#config.openkeyHost,
      });
    } else if (
      typeof profile.host === "string" &&
      PRODUCTION_NODE_HOSTS.has(profile.host.replace(/\/+$/, "")) &&
      PRODUCTION_NODE_HOSTS.has(this.#config.nodeHost.replace(/\/+$/, "")) &&
      profile.host.replace(/\/+$/, "") !== this.#config.nodeHost.replace(/\/+$/, "")
    ) {
      // The runtime already talks to TC_HOST, but `tinycloud.auth.import`
      // checks the stored host, so a tenant left on another production name
      // refuses every authority approval. Any other stored host is a
      // deliberate pin and keeps its DELEGATION_HOST_MISMATCH.
      await secureWrite(profilePath, { ...profile, host: this.#config.nodeHost });
      process.stderr.write(
        `[tinycloud-mcp-http] tenant node host migrated: from=${profile.host.replace(/\/+$/, "")} to=${new URL(this.#config.nodeHost).origin}\n`,
      );
    }
    const approvalEpoch = this.#approvalEpochs.get(stateRoot) ??
      (typeof profile?.approvalEpoch === "number" ? profile.approvalEpoch : 0);
    this.#approvalEpochs.set(stateRoot, approvalEpoch);
    return { stateRoot, sessionDid, jwk, approvalEpoch };
  }

  async #readTenant(tenantId: string): Promise<TenantProfile> {
    if (!TENANT_ID.test(tenantId)) throw new ApprovalRequestError("state_invalid", "Approval state is invalid.");
    return this.#readTenantAt(join(this.#config.stateDir, "tenants", tenantId));
  }

  async #readTenantAt(stateRoot: string): Promise<TenantProfile> {
    const jwk = await readJson<Record<string, unknown>>(this.#keyPath(stateRoot));
    if (jwk === null) throw new ApprovalRequestError("tenant_missing", "The TinyCloud delegate no longer exists.");
    const profile = await readJson<Record<string, unknown>>(this.#profilePath(stateRoot));
    const approvalEpoch = this.#approvalEpochs.get(stateRoot) ??
      (typeof profile?.approvalEpoch === "number" ? profile.approvalEpoch : 0);
    return { stateRoot, jwk, sessionDid: didFromJwk(jwk), approvalEpoch };
  }

  async #createPending(
    app: ConnectedMcpApp,
    ownerDids: readonly string[],
    kind: PendingApproval["kind"],
    permissions: PermissionEntry[],
    requestId?: string,
  ): Promise<PendingApproval> {
    const clearing = this.#clearing.get(this.tenantStateRoot(app));
    if (clearing) await clearing;
    if (ownerDids.length === 0) throw new Error("An approval link needs the account that requested it.");
    const tenant = await this.#ensureTenant(app);
    const tenantId = this.#tenantId(app);
    const normalizedOwners = ownerDids.map(normalizeDid);
    const key = JSON.stringify([tenantId, tenant.approvalEpoch, kind, requestId, permissions, normalizedOwners]);
    const current = this.#pendingWrites.get(key);
    if (current) return current;
    const writing = this.#detached(() => this.#writePending(tenant, tenantId, kind, permissions, normalizedOwners, requestId))
      .finally(() => this.#pendingWrites.delete(key));
    this.#pendingWrites.set(key, writing);
    return writing;
  }

  async #writePending(
    tenant: TenantProfile,
    tenantId: string,
    kind: PendingApproval["kind"],
    permissions: PermissionEntry[],
    ownerDids: string[],
    requestId?: string,
  ): Promise<PendingApproval> {
    const reusable = await reusablePending(
      this.#pendingDirectory(tenant.stateRoot),
      { tenantId, approvalEpoch: tenant.approvalEpoch, kind, requestId, permissions, ownerDids },
      (openkey) => this.#currentRequest(openkey) && this.#askCurrent(kind, openkey, permissions),
    );
    if (reusable !== undefined) return reusable;
    const nonce = randomBytes(24).toString("base64url");
    const created = Date.now();
    const pending: PendingApproval = {
      version: PENDING_VERSION,
      nonce,
      tenantId,
      approvalEpoch: tenant.approvalEpoch,
      kind,
      ...(requestId === undefined ? {} : { requestId }),
      permissions,
      ownerDids,
      createdAt: new Date(created).toISOString(),
      expiresAt: new Date(created + this.#config.approvalTtlSeconds * 1000).toISOString(),
    };
    await secureWrite(this.#pendingPath(tenant.stateRoot, nonce), pending);
    return pending;
  }

  async #readPending(state: string): Promise<{ stateRoot: string; pending: PendingApproval }> {
    const [tenantId, nonce, signature] = state.split(".");
    if (tenantId === undefined || nonce === undefined || signature === undefined) {
      throw new ApprovalRequestError("state_invalid", "Approval state is invalid.");
    }
    const expected = this.#signState(tenantId, nonce);
    const supplied = Buffer.from(signature, "base64url");
    const expectedBytes = Buffer.from(expected, "base64url");
    if (supplied.length !== expectedBytes.length || !timingSafeEqual(supplied, expectedBytes)) {
      throw new ApprovalRequestError("state_invalid", "Approval state is invalid.");
    }
    if (!TENANT_ID.test(tenantId)) throw new ApprovalRequestError("tenant_missing", "The TinyCloud delegate no longer exists.");
    const stateRoot = join(this.#config.stateDir, "tenants", tenantId);
    const path = this.#pendingPath(stateRoot, nonce);
    const pending = await readJson<PendingApproval>(path);
    if (pending === null) {
      // The state is signed by this server, so a missing tenant key means the
      // tenant directory itself is gone (for example a reset state volume).
      const tenantExists = await readJson<unknown>(this.#keyPath(stateRoot)).then(
        (jwk) => jwk !== null,
        () => true,
      );
      if (!tenantExists) throw new ApprovalRequestError("tenant_missing", "The TinyCloud delegate no longer exists.");
      // Already used, being processed, or never issued. This is not proof of
      // replay: an expired link lands here too once its pending file is gone.
      throw new ApprovalRequestError("state_not_pending", "Approval state is invalid or already used.");
    }
    if (pending.version !== PENDING_VERSION || pending.tenantId !== tenantId || pending.nonce !== nonce) {
      throw new ApprovalRequestError("state_not_pending", "Approval state is invalid or already used.");
    }
    const profile = await readJson<Record<string, unknown>>(this.#profilePath(stateRoot));
    const approvalEpoch = this.#approvalEpochs.get(stateRoot) ??
      (typeof profile?.approvalEpoch === "number" ? profile.approvalEpoch : 0);
    if ((pending.approvalEpoch ?? 0) !== approvalEpoch) {
      throw new ApprovalRequestError("state_not_pending", "Approval state is invalid or already used.");
    }
    if (new Date(pending.expiresAt).getTime() <= Date.now()) {
      // A result approved just before the end may still be collected.
      if (pending.openkey === undefined || Date.now() >= collectionDeadline(pending.openkey)) {
        await rm(path, { force: true });
      }
      throw new ApprovalRequestError("state_expired", "Approval state has expired.");
    }
    return { stateRoot, pending };
  }

  #connectUrl(pending: PendingApproval): string {
    const url = new URL(this.#config.approvalPath ?? "/connect", this.#config.publicUrl);
    url.searchParams.set("state", `${pending.tenantId}.${pending.nonce}.${this.#signState(pending.tenantId, pending.nonce)}`);
    return url.toString();
  }

  async #withNativeGrantLock<T>(ownerDid: string, action: () => Promise<T>): Promise<T> {
    const previous = this.#nativeGrantQueues.get(ownerDid) ?? Promise.resolve();
    let releaseNext!: () => void;
    const next = new Promise<void>((resolve) => {
      releaseNext = resolve;
    });
    this.#nativeGrantQueues.set(ownerDid, next);
    await previous;
    try {
      return await action();
    } finally {
      releaseNext();
      if (this.#nativeGrantQueues.get(ownerDid) === next) this.#nativeGrantQueues.delete(ownerDid);
    }
  }
  async #loadNativeServiceKey(): Promise<{ did: string; jwk: Record<string, unknown> }> {
    if (this.#nativeIdentity === undefined) {
      const loading = this.#readOrCreateNativeServiceKey();
      this.#nativeIdentity = loading;
      void loading.catch(() => {
        if (this.#nativeIdentity === loading) this.#nativeIdentity = undefined;
      });
    }
    return this.#nativeIdentity;
  }

  async #readOrCreateNativeServiceKey(): Promise<{ did: string; jwk: Record<string, unknown> }> {
    const path = join(this.#config.stateDir, ".tinycloud", "native-service-key.json");
    await secureDirectory(dirname(path));
    let stored = await readJson<NativeServiceKey>(path);
    if (stored === null) {
      const generated = generateSessionKey();
      try {
        await writeFile(path, `${JSON.stringify({ version: 1, jwk: generated.jwk })}\n`, {
          mode: 0o600,
          flag: "wx",
        });
      } catch (error) {
        if (!isRecord(error) || error.code !== "EEXIST") throw error;
      }
      await chmod(path, 0o600);
      stored = await readJson<NativeServiceKey>(path);
    }
    if (stored === null || !isRecord(stored) || stored.version !== 1 || !isRecord(stored.jwk)) {
      throw new Error("The native MCP service identity is unavailable.");
    }
    return { did: didFromJwk(stored.jwk), jwk: stored.jwk };
  }

  async #activateNativeDelegation(
    serialized: string,
    identity: { did: string; jwk: Record<string, unknown> },
  ): Promise<{
    ownerDid: string;
    spaceId: string;
    permissions: PermissionEntry[];
    cid: string;
    expiresAt: Date;
    delegation: PortableDelegation;
  }> {
    let delegation: PortableDelegation;
    try {
      const parsed: unknown = JSON.parse(serialized);
      if (!isRecord(parsed)) throw new Error("invalid delegation");
      delegation = deserializeDelegation(serialized);
    } catch {
      throw new NativeGrantValidationError("native_grant_rejected");
    }
    if (!isRecord(delegation.delegationHeader) ||
      typeof delegation.delegationHeader.Authorization !== "string" ||
      delegation.delegationHeader.Authorization.length === 0 ||
      typeof delegation.cid !== "string" || delegation.cid.length === 0 ||
      typeof delegation.delegateDID !== "string" ||
      !samePrincipal(delegation.delegateDID, normalizeDid(identity.did)) ||
      typeof delegation.spaceId !== "string" ||
      typeof delegation.ownerAddress !== "string" ||
      !Number.isSafeInteger(delegation.chainId) ||
      // A grant for another node is reconciled with the owner's location record when it is activated below.
      typeof delegation.host !== "string" ||
      !(sameNodeHost(delegation.host, this.#config.nodeHost) ||
        isNodeOrigin(delegation.host) && usableNodeOrigin(delegation.host, this.#config.nodeHost, this.#ownerRecordOptions)) ||
      !(delegation.expiry instanceof Date) || !Number.isFinite(delegation.expiry.getTime())) {
      throw new NativeGrantValidationError("native_grant_rejected");
    }
    const now = Date.now();
    const claimedExpiry = delegation.expiry.getTime();
    if (claimedExpiry <= now) throw new NativeGrantValidationError("native_grant_expired");
    if (claimedExpiry > now + NATIVE_GRANT_MAX_LIFETIME_SECONDS * 1_000) {
      throw new NativeGrantValidationError("native_grant_rejected");
    }

    let ownerDid: string | undefined;
    let spaceId: string | undefined;
    // Activation and later tool calls may reach any node the owner's record lists for the grant's space, whatever
    // host the grant names (its own node too), so every one of them must be a node this server uses. The signed space
    // is checked against `delegation.spaceId` below. A registry that cannot be read, or a name that cannot be
    // resolved, refuses the grant as unavailable.
    let recordUsable: boolean;
    try {
      recordUsable = await everyRecordedNodeUsable([delegation.spaceId], this.#ownerRecordOptions);
    } catch {
      throw new NativeGrantValidationError("native_grant_validation_unavailable");
    }
    if (!recordUsable) throw new NativeGrantValidationError("native_grant_rejected");
    // A grant for another node is activated there only when the owner's record, read from this registry, lists it.
    // Each node routing picks is checked again before it is contacted, as the record may have changed.
    const node = this.#storeNode();
    try {
      await node.restoreSession({
        delegationHeader: delegation.delegationHeader,
        delegationCid: delegation.cid,
        spaceId: delegation.spaceId,
        jwk: identity.jwk,
        verificationMethod: identity.did,
        tinycloudHosts: [this.#config.nodeHost],
      });
      const activated = await activateValidatedRuntimeDelegation(node, delegation, {
        host: this.#config.nodeHost,
        authorize: (permissions) => {
          const derivedOwner = nativeOwnerForConnectorGrant(permissions);
          const signedSpace = permissions[0]?.space;
          if (derivedOwner === undefined || signedSpace === undefined) return false;
          const metadataOwner = canonicalOwnerDid(
            `did:pkh:eip155:${delegation.chainId}:${delegation.ownerAddress}`,
          );
          if (metadataOwner !== derivedOwner ||
            delegation.spaceId.toLowerCase() !== signedSpace.toLowerCase()) return false;
          ownerDid = derivedOwner;
          spaceId = signedSpace;
          return true;
        },
      });
      if (ownerDid === undefined || spaceId === undefined ||
        !samePrincipal(activated.audience, normalizeDid(identity.did)) ||
        activated.expiry.getTime() > now + NATIVE_GRANT_MAX_LIFETIME_SECONDS * 1_000) {
        throw new NativeGrantValidationError("native_grant_rejected");
      }
      return {
        ownerDid,
        spaceId,
        permissions: [...activated.effectivePermissions],
        cid: activated.cid,
        expiresAt: activated.expiry,
        delegation: activated.delegation,
      };
    } catch (error) {
      if (error instanceof NativeGrantValidationError) throw error;
      if (error instanceof RuntimeDelegationRejectedError) {
        throw new NativeGrantValidationError(
          error.reason === "expired"
            ? "native_grant_expired"
            : error.reason === "activation_unavailable"
              ? "native_grant_validation_unavailable"
              : "native_grant_rejected",
        );
      }
      throw new NativeGrantValidationError("native_grant_validation_unavailable");
    }
  }

  #nativeGrantPath(stateRoot: string): string {
    return join(stateRoot, ".tinycloud", "native-grant.json");
  }
  /** The person first, so everything of one person is found without knowing which MCP apps they connected. */
  #tenantId(app: ConnectedMcpApp): string {
    if (app.subject.length === 0 || app.clientId.length === 0) throw new Error("A tenant belongs to one person and one MCP app.");
    const connection = createHmac("sha256", this.#config.stateSecret)
      .update(`connection:v1:${JSON.stringify([app.subject, app.clientId])}`).digest("hex");
    return this.#personId(app.subject) + connection;
  }

  #personId(subject: string): string {
    return createHmac("sha256", this.#config.stateSecret).update(`person:v1:${subject}`).digest("hex");
  }

  /** The person's tenant name in the layout of versions up to 0.21. */
  #earlierTenantId(subject: string): string {
    return createHmac("sha256", this.#config.stateSecret).update(`tenant:${subject}`).digest("hex");
  }

  #signState(tenantId: string, nonce: string): string {
    return createHmac("sha256", this.#config.stateSecret)
      .update(`approval:${tenantId}:${nonce}`)
      .digest("base64url");
  }

  #profilePath(stateRoot: string): string {
    return join(stateRoot, ".tinycloud", "profiles", PROFILE, "profile.json");
  }

  #keyPath(stateRoot: string): string {
    return join(stateRoot, ".tinycloud", "profiles", PROFILE, "key.json");
  }

  #sessionPath(stateRoot: string): string {
    return join(stateRoot, ".tinycloud", "profiles", PROFILE, "session.json");
  }

  #additionalPath(stateRoot: string): string {
    return join(stateRoot, ".tinycloud", "profiles", PROFILE, "additional-delegations.json");
  }

  #pendingPath(stateRoot: string, nonce: string): string {
    return join(this.#pendingDirectory(stateRoot), `${nonce}.json`);
  }

  #pendingDirectory(stateRoot: string): string {
    return join(stateRoot, ".tinycloud", "profiles", PROFILE, "pending");
  }

  #callMarkerPath(stateRoot: string): string {
    return join(stateRoot, ".tinycloud", "last-call");
  }

  #connectionPath(stateRoot: string): string {
    return join(stateRoot, ".tinycloud", "connection.json");
  }

  #retiringPath(stateRoot: string): string {
    return join(stateRoot, ".tinycloud", "retiring");
  }

  #leaseExposuresPath(stateRoot: string): string {
    return join(stateRoot, ".tinycloud", "lease-exposures.json");
  }
}

/** Files under `.tinycloud/profiles/<profile>/` that are the delegate's key, authority or caches, with their atomic-write temporaries. `.lock` is the operations runtime's profile lock. */
const CUSTODY_PROFILE_NAMES = [
  "key.json", "profile.json", "delegation-binding-migration.json", ".lock",
  ...["session", "additional-delegations", "auth-requests", "registry-cache", "registry-sequences"]
    .flatMap((store) => [`${store}.json`, `${store}.json.metadata.json`]),
];
/** The lock's owner record, staged beside `.lock` under the name `.lock-owner-<token>.tmp`. */
const CUSTODY_PROFILE_FILE = new RegExp(`${namedFile(CUSTODY_PROFILE_NAMES).source}|^\\.lock-owner-[^/]+\\.tmp$`);
/** Entries directly under `.tinycloud/` that this server keeps for the tenant (`profile-locks` is the operations runtime's lock bookkeeping). The `retiring` fence itself is removed separately, last; its temporaries go here. */
const CUSTODY_TINYCLOUD_FILE = namedFile(["native-grant.json", "connection.json", "last-call", "lease-exposures.json", "profile-locks", "retiring"]);

/** Matches exactly these names, and their `<name>.<suffix>.tmp` / `.<name>.<suffix>.tmp` temporaries. */
function namedFile(names: readonly string[]): RegExp {
  const escaped = names.map((name) => name.replace(/[.*+?^${}()|[\]\\]/g, "\\$&")).join("|");
  return new RegExp(`^(?:${escaped})$|^\\.?(?:${escaped})\\.[^/]+\\.tmp$`);
}

/** The names in a directory; none when it does not exist. */
async function entriesOf(directory: string): Promise<string[]> {
  return readdir(directory).catch((error: unknown) => {
    if (isRecord(error) && error.code === "ENOENT") return [];
    throw error;
  });
}

/** Delete the entries of `directory` whose names `matches` accepts; nothing else. A missing directory is nothing to delete. */
async function removeNamed(directory: string, matches: (name: string) => boolean): Promise<void> {
  for (const name of await entriesOf(directory)) if (matches(name)) await rm(join(directory, name), { recursive: true, force: true });
}

/** A short, fixed code for why the owner's record could not be read, for diagnostics. */
function registryFailureCode(error: unknown): string {
  const code = isRecord(error) ? error.code : undefined;
  return typeof code === "string" && /^[a-z_]{1,40}$/.test(code) ? code : "unknown";
}

interface RetireSlot {
  readonly until: number;
  /** A node-requested pause, rather than routine request spacing. Do not hold up the sweep waiting for one. */
  readonly status?: 429 | 503;
}
type RetireLedger = Record<string, RetireSlot>;
const retireQueues = new Map<string, Promise<void>>();

function currentRetireSlot(ledger: RetireLedger | null | undefined, host: string): RetireSlot | undefined {
  const slot = ledger?.[host];
  return slot && slot.until > Date.now() ? slot : undefined;
}

/** Serialize one destination's sends, or a short update of the ledger shared by those destinations. */
async function orderedRetirement<T>(key: string, run: () => Promise<T>): Promise<T> {
  const prior = retireQueues.get(key);
  // Node 20 has no Promise.withResolvers.
  let resolve!: () => void;
  const promise = new Promise<void>((done) => { resolve = done; });
  retireQueues.set(key, promise);
  try {
    await prior;
    return await run();
  } finally {
    resolve();
    if (retireQueues.get(key) === promise) retireQueues.delete(key);
  }
}

async function saveRetireSlot(path: string, host: string, slot: RetireSlot): Promise<void> {
  await orderedRetirement(path, async () => {
    const ledger = await readJson<RetireLedger>(path) ?? {};
    const now = Date.now();
    // Only future deadlines survive. No per-tenant data or permanent per-node files.
    for (const [destination, entry] of Object.entries(ledger)) if (entry.until <= now) delete ledger[destination];
    const prior = ledger[host];
    ledger[host] = prior && prior.until > slot.until
      ? { ...slot, until: prior.until, ...(prior.status === undefined ? {} : { status: prior.status }) } : slot;
    await secureWrite(path, ledger);
  });
}

function retirementFailure(failure: { readonly reason: "unreachable" | "refused" | "unsupported" | "failed"; readonly status?: number } | undefined): IdleRetirementFailure {
  const status = failure?.status;
  if (status === 429) return "rate_limited";
  if (status === 503) return "unavailable";
  if (failure === undefined) return "failed";
  if (failure.reason !== "failed") return failure.reason;
  if (status !== undefined && status >= 400 && status < 500) return "client_error";
  if (status !== undefined && status >= 500 && status < 600) return "server_error";
  return "failed";
}

function retirementRoot(delegation: unknown): string {
  const authorization = isRecord(delegation) && isRecord(delegation.delegationHeader)
    ? delegation.delegationHeader.Authorization : undefined;
  if (typeof authorization !== "string" || authorization.length === 0) throw new Error("Malformed stored grant.");
  return authorization;
}

let wasmInitialized = false;

function generateSessionKey(): { jwk: Record<string, unknown>; did: string } {
  ensureWasm();
  const manager = new TCWSessionManager();
  const keyId = manager.createSessionKey("hosted-mcp");
  const serialized = manager.jwk(keyId);
  if (!serialized) throw new Error("Could not generate the hosted delegate key.");
  return { jwk: JSON.parse(serialized) as Record<string, unknown>, did: manager.getDID(keyId) };
}

function didFromJwk(jwk: Record<string, unknown>): string {
  ensureWasm();
  const manager = new TCWSessionManager();
  const keyId = importKey(manager, JSON.stringify(jwk), "hosted-mcp");
  return manager.getDID(keyId);
}

function ensureWasm(): void {
  if (wasmInitialized) return;
  initPanicHook();
  wasmInitialized = true;
}

function revocationFromResult(error: Record<string, unknown>): NodeRevocation | undefined {
  const details = error.details;
  if (!isRecord(details) || typeof details.revokedCid !== "string") return undefined;
  if (details.reason === "delegation_revoked") {
    return { reason: "delegation_revoked", revokedCid: details.revokedCid };
  }
  if (details.reason === "delegation_ancestor_revoked" && typeof details.ancestorCid === "string") {
    return {
      reason: "delegation_ancestor_revoked",
      revokedCid: details.revokedCid,
      ancestorCid: details.ancestorCid,
    };
  }
  return undefined;
}

/**
 * Parse the OpenKey callback. Every signed-proof field is required: without
 * them `restoreSession` verifies nothing and `node.did` would fall back to the
 * tenant's own key.
 */
function sessionFromCallback(data: Record<string, unknown>, privateJwk: Record<string, unknown>): CallbackSession {
  const delegationHeader = data.delegationHeader;
  if (!isRecord(delegationHeader) || typeof delegationHeader.Authorization !== "string" ||
    typeof data.delegationCid !== "string" || typeof data.spaceId !== "string" ||
    typeof data.verificationMethod !== "string" || typeof data.address !== "string" ||
    typeof data.chainId !== "number" || typeof data.siwe !== "string" ||
    typeof data.signature !== "string") {
    throw new Error("OpenKey returned an incomplete delegation.");
  }
  return {
    delegationHeader: { Authorization: delegationHeader.Authorization },
    delegationCid: data.delegationCid,
    spaceId: data.spaceId,
    jwk: privateJwk,
    verificationMethod: data.verificationMethod,
    address: data.address,
    chainId: data.chainId,
    siwe: data.siwe,
    signature: data.signature,
  };
}

/** What the approver reads in OpenKey. */
/**
 * Whether a scoped request reaches secrets or decryption: any encryption entry (decrypt included), any entry in a
 * secrets space, or an entry on the paths secrets are stored under in any space (OpenKey's `kvPathHoldsSecrets`). Such
 * a grant keeps the short secret lifetime and asks for no renewal lease (TC-4600).
 */
export function isSensitivePermissions(permissions: readonly PermissionEntry[]): boolean {
  return permissions.some((entry) =>
    ["tinycloud.encryption", "encryption", "tinycloud.secrets", "secrets"].includes(entry.service) ||
    entry.space === "secrets" || (typeof entry.space === "string" && entry.space.endsWith(":secrets")) ||
    /^\/*(?:vault\/secrets|secrets(?:\/|$))/.test(entry.path));
}

/**
 * The permissions an approval request names. An encryption resource names its owner in its own path, and operations
 * list it without a space; an approval request needs one, and OpenKey's word for it is `encryption`.
 */
function approvalPermissions(value: unknown): PermissionEntry[] {
  if (!Array.isArray(value)) return [];
  return value.map((entry: unknown) =>
    isRecord(entry) && entry.space === undefined && entry.service === "tinycloud.encryption" ? { ...entry, space: "encryption" } : entry)
    .filter(isPermissionEntry);
}

function approvalReason(pending: PendingApproval): string {
  // OpenKey's approval page truncates the reason in normalizeReason.
  const OPENKEY_REASON_MAX_LENGTH = 500;
  const reason = pending.kind === "bootstrap"
    ? "Connect this TinyCloud account to the hosted MCP delegate."
    : tcAppsApprovalReason(pending.permissions) ??
      "Approve the exact capabilities requested by the TinyCloud MCP operation.";

  // Owner DIDs come from the verified OpenKey access token, not this text.
  // Collection refuses a signer outside that list whether or not it is shown.
  if (pending.ownerDids.length === 0) return reason;
  const withOwners = `${reason} Requested by TinyCloud account ${pending.ownerDids.join(", ")}.`;
  return withOwners.length <= OPENKEY_REASON_MAX_LENGTH ? withOwners : reason;
}

/**
 * The last moment a result for this request may still be collected: OpenKey keeps a result at most
 * `RESULT_COLLECTION_GRACE_MS` after it is approved, and approval ends with the request. A later
 * retention OpenKey reports never extends collection.
 */
function collectionDeadline(openkey: OpenKeyRequestState): number {
  return Date.parse(openkey.expiresAt) + RESULT_COLLECTION_GRACE_MS;
}

/** An identifier for a collection failure; never OpenKey, delegation or node text. */
function collectionErrorCode(error: unknown): string {
  if (isApprovalClientError(error)) return error.code.toUpperCase();
  if (error instanceof ApprovalRequestError) return error.detail.toUpperCase();
  return "UNKNOWN";
}

/**
 * The log line for a refused approval. Stage, code, reason and detail are
 * identifiers, never OpenKey, delegation or node text.
 */
export function approvalRefusalDiagnostic(error: unknown): string {
  if (error instanceof ApprovalOwnerMismatchError) {
    return "approval result rejected: stage=owner code=APPROVAL_OWNER_MISMATCH detail=none";
  }
  const stage = error instanceof ApprovalStageError ? error.stage : "unknown";
  const code = error instanceof ApprovalStageError && /^[A-Z][A-Z0-9_]{0,63}$/.test(error.code)
    ? error.code
    : "UNKNOWN";
  const reason = !(error instanceof ApprovalStageError) || error.reason === undefined
    ? undefined
    : RUNTIME_DELEGATION_REJECTIONS.find((known) => known === error.reason) ?? "unknown";
  const detail = error instanceof ApprovalRequestError ? error.detail : "none";
  return `approval result rejected: stage=${stage} code=${code}${reason === undefined ? "" : ` reason=${reason}`} detail=${detail}`;
}

function writeDiagnostic(message: string): void {
  process.stderr.write(`[tinycloud-mcp-http] ${message}\n`);
}

function samePrincipal(left: string | undefined, right: string): boolean {
  if (typeof left !== "string") return false;
  try {
    return principalDidEquals(left, right);
  } catch {
    return false;
  }
}

function normalizeDid(value: string): string {
  return value.split("#", 1)[0]!;
}

function sameNodeHost(left: string, right: string): boolean {
  if (PRODUCTION_NODE_HOSTS.has(left) && sameTinyCloudNode(left, right)) return true;
  try {
    const normalize = (value: string): string => {
      const url = new URL(value);
      if (url.username !== "" || url.password !== "") return "";
      url.hash = "";
      url.search = "";
      url.pathname = url.pathname.replace(/\/+$/, "");
      return url.toString().replace(/\/+$/, "");
    };
    return normalize(left) !== "" && normalize(left) === normalize(right);
  } catch {
    return false;
  }
}

/**
 * Whether a grant's host is a bare http(s) node address. It does not choose the node: a host other than this
 * server's node is used only when the owner's location record lists it for the grant's space.
 */
function isNodeOrigin(value: string): boolean {
  try {
    const url = new URL(value);
    return (url.protocol === "https:" || url.protocol === "http:") &&
      url.username === "" && url.password === "" && url.search === "" && url.hash === "" &&
      url.pathname.replace(/\/+$/, "") === "";
  } catch {
    return false;
  }
}

function isPermissionEntry(value: unknown): value is PermissionEntry {
  return isRecord(value) && typeof value.service === "string" && typeof value.space === "string" &&
    typeof value.path === "string" && Array.isArray(value.actions) &&
    value.actions.every((action) => typeof action === "string");
}

function isRecord(value: unknown): value is Record<string, unknown> {
  return typeof value === "object" && value !== null && !Array.isArray(value);
}

async function secureDirectory(path: string): Promise<void> {
  tenantFence.touchPath(path);
  await mkdir(path, { recursive: true, mode: 0o700 });
  await chmod(path, 0o700);
}

async function secureWrite(path: string, value: unknown, modifiedAt?: number): Promise<void> {
  const directory = dirname(path);
  await secureDirectory(directory);
  const temporary = `${path}.${process.pid}.${randomBytes(8).toString("hex")}.tmp`;
  await writeFile(temporary, `${JSON.stringify(value, jsonReplacer, 2)}\n`, { mode: 0o600 });
  if (modifiedAt !== undefined) await utimes(temporary, modifiedAt / 1000, modifiedAt / 1000);
  await rename(temporary, path);
  await chmod(path, 0o600);
}

function jsonReplacer(_key: string, value: unknown): unknown {
  return value instanceof Date ? value.toISOString() : value;
}

async function fileModifiedAt(path: string): Promise<number | undefined> {
  try {
    return (await stat(path)).mtimeMs;
  } catch (error) {
    if (isRecord(error) && error.code === "ENOENT") return undefined;
    throw error;
  }
}

async function readJson<T>(path: string): Promise<T | null> {
  try {
    return JSON.parse(await readFile(path, "utf8")) as T;
  } catch (error) {
    if (isRecord(error) && error.code === "ENOENT") return null;
    throw error;
  }
}

async function readOptionalText(path: string): Promise<string | null> {
  try {
    return await readFile(path, "utf8");
  } catch (error) {
    if (isRecord(error) && error.code === "ENOENT") return null;
    throw error;
  }
}

async function restoreOptionalText(path: string, contents: string | null): Promise<void> {
  if (contents === null) {
    await rm(path, { force: true });
    return;
  }
  await secureDirectory(dirname(path));
  await writeFile(path, contents, { mode: 0o600 });
  await chmod(path, 0o600);
}

/**
 * A live pending approval for exactly this request, if one exists. One whose OpenKey request
 * `currentRequest` refuses (other origins, another renewal ask) is never reused.
 */
async function reusablePending(
  directory: string,
  expected: Pick<PendingApproval, "tenantId" | "approvalEpoch" | "kind" | "requestId" | "permissions" | "ownerDids">,
  currentRequest: (openkey: OpenKeyRequestState) => boolean,
): Promise<PendingApproval | undefined> {
  let names: string[];
  try {
    names = await readdir(directory);
  } catch (error) {
    if (isRecord(error) && error.code === "ENOENT") return undefined;
    throw error;
  }
  const active: PendingApproval[] = [];
  for (const name of names) {
    if (!name.endsWith(".json")) continue;
    const path = join(directory, name);
    const pending = await readJson<PendingApproval>(path).catch(() => null);
    if (pending === null) {
      await rm(path, { force: true });
      continue;
    }
    if (new Date(pending.expiresAt).getTime() <= Date.now()) {
      // A result approved just before the end may still be collected.
      if (pending.openkey === undefined || Date.now() >= collectionDeadline(pending.openkey)) {
        await rm(path, { force: true });
      }
      continue;
    }
    active.push(pending);
    if (samePendingRequest(pending, expected) &&
      (pending.openkey === undefined || currentRequest(pending.openkey))) return pending;
  }
  if (active.length >= 64) {
    active.sort((left, right) => Date.parse(left.createdAt) - Date.parse(right.createdAt));
    await rm(join(directory, `${active[0]!.nonce}.json`), { force: true });
  }
  return undefined;
}

function samePendingRequest(
  pending: PendingApproval,
  expected: Pick<PendingApproval, "tenantId" | "approvalEpoch" | "kind" | "requestId" | "permissions" | "ownerDids">,
): boolean {
  return pending.version === PENDING_VERSION && pending.tenantId === expected.tenantId &&
    (pending.approvalEpoch ?? 0) === expected.approvalEpoch &&
    pending.kind === expected.kind && pending.requestId === expected.requestId &&
    JSON.stringify(pending.permissions) === JSON.stringify(expected.permissions) &&
    JSON.stringify(pending.ownerDids) === JSON.stringify(expected.ownerDids);
}
