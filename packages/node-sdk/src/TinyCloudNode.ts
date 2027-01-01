import type { SharePlacement, SharePlacementParent } from "@tinycloud/sdk-core/share-placement";
import { decryptColumn, isKeyWrapV2, isKeyWrapV3, openKeyV2, type ColumnFormat } from "@tinycloud/sdk-services/encryption";
import { createServiceContext } from "./recordingServiceContext";
import { unrecordedFetchOf } from "./recordingRegistry";
import { MissingSpacesError, signedCompactUcanExpiry } from "./delegation";
import { DelegationFallback, delegationTiming } from "./delegation-fallback";
import {
  createResourceRoutingFetch,
  routeResourceRequest,
  routingResourceOf,
  isVaultResourceUri,
  verifyResourceDestination,
  createNodeIdentityCache,
  createHostHealthMemory,
  firstVerifiedDestination,
  orderResourceDestinations,
  failureRetiresNodeIdentity,
  NodeNotRespondingError,
  NodeIdentityMismatchError,
  PartialNodeWriteError,
  ReadOnlyResourceHostError,
  ResourceNotRoutedError,
  routingFailure,
  type NodeIdentityCache,
  type ResourceDestination,
  type ResourceNodeInfo,
  type ResourceAccess,
  type ResourceTransport,
  type FetchResponse,
} from "@tinycloud/sdk-services";
import { generateNonce, SiweMessage } from "@tinycloud/sdk-core";
/**
 * TinyCloudNode - High-level API for Node.js users.
 *
 * Each user has their own TinyCloudNode instance with their own key.
 * This class provides a simplified interface for:
 * - Signing in and managing sessions
 * - Key-value storage operations on own space
 * - Creating and using delegations
 *
 * @example
 * ```typescript
 * const alice = new TinyCloudNode({
 *   privateKey: process.env.ALICE_PRIVATE_KEY,
 *   host: "https://node.tinycloud.xyz",
 *   prefix: "myapp",
 * });
 *
 * await alice.signIn();
 * await alice.kv.put("greeting", "Hello, world!");
 *
 * // Delegate access to Bob
 * const delegation = await alice.createDelegation({
 *   path: "shared/",
 *   actions: ["tinycloud.kv/get", "tinycloud.kv/put"],
 *   delegateDID: bob.did,
 * });
 *
 * // Bob uses the delegation
 * const access = await bob.useDelegation(delegation);
 * const data = await access.kv.get("shared/data");
 * ```
 */

import type { KVReplicaStorage, ReplicationAuthority, ReplicationControl, ReplicationOptions } from "@tinycloud/sdk-core";
import type {
  ReplicaDenyInput,
  ReplicaGateReason,
  ReplicaPurgeError,
  ReplicaPurgeFailedEvent,
  ReplicaPurgeTrigger,
  ReplicaSessionStamp,
} from "@tinycloud/sdk-services/kv/replication";
import type { ReplicaLocalEraseReport } from "./replication/authority";
import type { ReplicationRuntime } from "./replication/runtime";
import { getNodeReplicationLoaders } from "./replication/module-registry";
import {
  TinyCloud,
  checkNodeInfo,
  ProtocolMismatchError,
  TinyCloudSession,
  activateSessionWithHost,
  authorizationVerdictOf,
  httpResponseError,
  type SpaceHostResult,
  KVService,
  IKVService,
  SQLService,
  ISQLService,
  DuckDbService,
  IDuckDbService,
  HooksService,
  DataVaultService,
  IDataVaultService,
  EncryptionService,
  DecryptTransportResponseError,
  SecretsService,
  ISecretsService,
  IEncryptionService,
  IHooksService,
  aeadDecrypt,
  aeadEncrypt,
  ServiceSession,
  ServiceContext,
  type TelemetryConfig,
  type RetryPolicy,
  ISessionStorage,
  ISigner,
  type InvokeAnyFunction,
  type InvokeFunction,
  type FetchFunction,
  type SignRequest,
  type SignResponse,
  INotificationHandler,
  SilentNotificationHandler,
  IENSResolver,
  IWasmBindings,
  ISessionManager,
  type WasmRecapEntry,
  ISpaceCreationHandler,
  SignInOptions,
  type SignInResult,
  // v2 services
  DelegationManager,
  SpaceService,
  ISpaceService,
  ISpace,
  CapabilityKeyRegistry,
  ICapabilityKeyRegistry,
  SharingService,
  type EncodedShareData,
  ISharingService,
  // v2 types
  SiweConfig,
  Delegation,
  DelegationStatus,
  DelegationRevocationReceipt,
  CreateDelegationParams,
  KeyInfo,
  JWK,
  DelegationResult,
  CreateDelegationWasmParams,
  CreateDelegationWasmResult,
  type DelegatedResource,
  UnsupportedFeatureError,
  makePublicSpaceId,
  ACCOUNT_REGISTRY_SPACE,
  BOOTSTRAP_SESSION_REQUESTS,
  SECRET_RECORDS_SCHEMA,
  SECRETS_SPACE,
  TINYCLOUD_SECRETS_BOOTSTRAP_MANIFEST,
  bootstrapSteps,
  type BootstrapSpaceName,
  type BootstrapStep,
  type ComposedManifestRequest,
  type ResolvedDelegate,
  // Capability-chain delegation
  type PermissionEntry,
  ErrorCodes,
  ENCRYPTION_PERMISSION_SERVICE,
  CaveatedDelegationUnsupportedError,
  PermissionNotInManifestError,
  ManifestValidationError,
  SessionExpiredError,
  canonicalizeRecapCaveats,
  recapCaveatsEqual,
  expandPermissionEntries as expandPermissionEntriesCore,
  expandDelegationPermissionEntries,
  isCapabilitySubset,
  isExplicitOnlyAction,
  parseRecapCapabilities,
  // Manifest-driven sign-in
  type Manifest,
  type AbilitiesMap,
  resourceCapabilitiesToAbilitiesMap,
  SERVICE_LONG_TO_SHORT,
  SERVICE_SHORT_TO_LONG,
  KV,
  SQL,
  DUCKDB,
  ENCRYPTION,
  EXPIRY,
  parseSignedSiweCacao,
  type RenewalNodeIdentity,
  type RenewalStampHistoryEntry,
  assertExpiryWithinTechnicalLimit,
  canonicalHashHex,
  canonicalizeEncryptionJson,
  verifyDidKeyEd25519Signature,
  canonicalizeAddress,
  pkhDid,
  parseSpaceUri,
  resolveRegistryResource,
  warnRegistryDefaultNode,
  NodeNotFoundError,
  AccountSetupRequiredError,
  isKnownTinyCloudNode,
  exactHttpOrigin,
  createInMemoryRegistrySequenceStore,
  createInMemoryRegistryCacheStore,
  refreshOwnerRegistry,
  lookupOwnerRegistryVerdict,
  registryOwnerKeyV2,
  type RegistryCacheStore,
  type RegistryVerdictCache,
  type RegistryFallbackReason,
  publishLocationRecord,
  classifyNodeTransport,
  type ActiveNodeInfo,
  type LocalNodeIdentityStore,
  type OnNodeNotFound,
  type RegistryPolicy,
  type RegistrySequenceStore,
  type ResolveOwnerHostsOptions,
  principalDidEquals,
  parseNetworkId,
  resolveSecretPath,
  type BuildDecryptInvocationInput,
  type BuiltDecryptInvocation,
  type CanonicalJson,
  type DecryptResponseBody,
  type DecryptTransport,
  type EncryptionCrypto,
  type NetworkDescriptor,
  type CreateOwnerDelegationParams as CoreCreateOwnerDelegationParams,
  type OwnerDelegationPermission,
  type OwnerDelegationReceipt as CoreOwnerDelegationReceipt,
  registerPolicyV3,
  type RegisterPolicyV3Input,
  type RegisterPolicyV3Receipt,
  type ShareDeliveryAuthorizationV3Receipt,
  CREDENTIAL_INVITATION_REQUEST_DOMAIN,
  ShareDeliveryRefusedError,
  shortDeliveryLinkBodyCid,
  verifyShareDeliveryAuthorizationV3Bytes,
  withoutShareLink,
  verifyEip191MessageSignature,
  signCompactUcanRootAuthorization,
  compactAttenuationForPolicyCapabilities,
  signCompactUcanAuthorization,
  type SessionInvocationSigner,
  markDelegationTerminal,
  type UnifiedPolicyCapability,
  isStorageFullError,
  STORAGE_FULL_MESSAGE,
  STORAGE_WRITE_TOO_LARGE_MESSAGE,
  StorageFullMonitor,
  type StorageFullEvent,
  type StorageStatus,
  type StorageStatusOptions,
  type IStorageService,
  parseStorageStatus,
  ok,
  err,
  serviceError,
  type Result,
  endToEndNodeHost,
  sessionTouchesVault,
  createBiometricsClient,
  openKeyBiometricsInvokeOrigin,
  type BiometricsClient,
  type BiometricsGrant,
} from "@tinycloud/sdk-core";
import {
  parsePermissionHint,
  tinyCloudDebugLogger,
  type RequestLogReader,
  type RequestSink,
} from "@tinycloud/sdk-services";
import { RequestLog, observeReplicaReads, readOnlyRequestLog } from "@tinycloud/sdk-services/telemetry/requestLog";
import { parseEncryptionResource } from "@tinycloud/sdk-services/encryption/resource";
import type { NamedKeyClient } from "./encryption-keys";
import {
  hostedOwnerProofRefusal,
  NodeUserAuthorization,
  type PreparedOpenKeyAuthorization,
  type RoutedDestination,
  type SpaceHosting,
} from "./authorization/NodeUserAuthorization";
import { refuseCaveated } from "./authorization/caveatRefusal";
import type { SignStrategy } from "./authorization/strategies";
import { AccountService } from "./account/AccountService";
import { FileSessionStorage } from "./storage/FileSessionStorage";
import { clearPersistedSessionIfOwn } from "./storage/clearPersistedSessionIfOwn";
import { SessionHosts, type LeavingSession, type NodeSignOutStatus, type SessionRootProof } from "./sessionRetire";
import { MemorySessionStorage } from "./storage/MemorySessionStorage";
import type { PortableDelegation, SessionGrantProof, VerifiedSessionGrant } from "./delegation";
import { DelegatedAccess, type DelegatedEncryptionFactory } from "./DelegatedAccess";
import { WasmKeyProvider } from "./keys/WasmKeyProvider";
import {
  legacyParamsToPermissionEntries,
  isSecretKeyEntry,
  resolveExpiryMs,
  secretKeyGrantExpiryMs,
  extractSiweExpiration,
  wholeSecondExpiry,
  signedGrantStartSecs,
  defaultNotBeforeSecs,
} from "./delegateToHelpers";
import { NodeSecretsService } from "./NodeSecretsService";
import type {
  CreateTeamSpaceInput,
  GrantCredentialAccessInput,
  JoinTeamSpaceInput,
  TeamSpaceMembership,
} from "./team-space";
import type { CredentialAccessGrant, TeamSpace } from "@tinycloud/sdk-core";

export type {
  RegisterPolicyV3Input,
  RegisterPolicyV3Receipt,
  ShareDeliveryAuthorizationV3Receipt,
} from "@tinycloud/sdk-core";

/** Default TinyCloud host */
const DEFAULT_HOST = "https://node.tinycloud.xyz";
const DEFAULT_ENCRYPTION_NETWORK_NAME = "default";
const NETWORK_CREATE_ACTION = ENCRYPTION.NETWORK_CREATE;
const DECRYPT_ACTION = ENCRYPTION.DECRYPT;
/** An encryption URN's owner part; its address is the only case-insensitive piece. */
const ENCRYPTION_URN_OWNER = /^urn:tinycloud:encryption:did:pkh:eip155:\d+:0x[0-9a-fA-F]{40}(?=:)/;
export const BOOTSTRAP_COMPLETION_MARKER_KEY = "system/bootstrap/complete";
export const BOOTSTRAP_COMPLETION_MARKER_VERSION = 1;
export const ACCEPTED_MARKER_VERSIONS: readonly number[] = [BOOTSTRAP_COMPLETION_MARKER_VERSION];
const NETWORK_ADMIN_TYPE = "tinycloud.encryption.network-admin/v1";

/** Input for {@link TinyCloudNode.readSecret}. The target space is required. */
export interface SecretReadInput {
  /** Explicit full space URI or an owned-space name. */
  space: string;
  /** Env-style secret name. */
  name: string;
  /** Optional logical secret scope. */
  scope?: string;
}

/** Safe, validated capability hint returned when the node denies one read phase. */
export interface SecretPermissionHint {
  readonly service: "tinycloud.kv" | "tinycloud.encryption";
  readonly space?: string;
  readonly path: string;
  readonly actions: readonly string[];
}

/**
 * Safe classified result for an explicit-space secret read.
 *
 * Failure variants contain no raw node response, envelope, plaintext, keys,
 * tokens, or delegation data.
 */
export type SecretReadResult =
  | { status: "ok"; value: string }
  | { status: "not_found" }
  | { status: "permission_required"; hint: SecretPermissionHint }
  | { status: "node_unreachable" }
  | { status: "read_failed" }
  | { status: "corrupt_envelope" }
  | { status: "decrypt_failed" }
  | { status: "invalid_payload" }
  /** The secret is still sealed to the network key and this reader has no network decrypt (TC-3284). */
  | { status: "legacy_envelope" };

/**
 * Full actions the session key's root delegation grants over a space. Used for
 * both the primary space and any additional (e.g. public) spaces registered in
 * {@link TinyCloudNode.initializeV2Services}. URNs come from the canonical
 * capability registry in `@tinycloud/bootstrap` (TC-112).
 */
const ROOT_DELEGATION_ACTIONS: string[] = [
  KV.PUT,
  KV.GET,
  KV.DEL,
  KV.LIST,
  KV.METADATA,
  SQL.READ,
  SQL.WRITE,
  SQL.ADMIN,
  SQL.ALL,
  DUCKDB.READ,
  DUCKDB.WRITE,
  DUCKDB.ADMIN,
  DUCKDB.DESCRIBE,
  DUCKDB.EXPORT,
  DUCKDB.IMPORT,
  DUCKDB.ALL,
];

/**
 * Default lifetime of a SIWE session when {@link TinyCloudNodeConfig.sessionExpirationMs}
 * is not set. Sourced from the shared SESSION tier so all sign-in code
 * paths land on the same number — see `@tinycloud/sdk-core/expiry.ts`
 * for the tier rationale.
 */
const DEFAULT_SESSION_EXPIRATION_MS = EXPIRY.SESSION_MS;
const OWNER_REVOCATION_WINDOW_MS = 10 * 60_000;

export type CreateOwnerDelegationParams = CoreCreateOwnerDelegationParams;

export interface RenewalLeaseReceipt {
  readonly originalCid: string;
  readonly leaseCid: string;
  readonly leaseAuthorization: string;
  readonly leaseExpiresAt: string;
  readonly leaseGeneration: 1;
  readonly nodeIdentity: RenewalNodeIdentity;
}


export interface UnifiedOwnerRootInput {
  readonly ownerDid: string;
  readonly role: "policy-authority" | "policy-enforcement";
  readonly audienceDid: string;
  readonly policyId: string;
  readonly policyDigestHex: string;
  readonly policyCid: string;
  readonly contentSourceDigestHex: string;
  readonly capabilityCeilingHashHex: string;
  readonly nativeProjectionHashHex: string;
  readonly notBefore: Date;
  readonly expiresAt: Date;
  readonly nodeAudience: string;
  readonly capabilities: readonly UnifiedPolicyCapability[];
}

export interface UnifiedOwnerRootReceipt {
  readonly cid: string;
  readonly delegationHeader: { readonly Authorization: string };
  readonly delegateDID: string;
  readonly spaceId: string;
  readonly path: string;
  readonly actions: readonly string[];
  readonly expiry: Date;
}

function unifiedRootAttenuation(
  capabilities: readonly UnifiedPolicyCapability[],
): Record<string, Record<string, readonly Record<string, unknown>[]>> {
  // Same-resource entries merge (prefix + writer-prefix on one folder); see sdk-core.
  return compactAttenuationForPolicyCapabilities(capabilities) as Record<string, Record<string, readonly Record<string, unknown>[]>>;
}

export function decodeAuthorizationBytes(authorization: string): Uint8Array {
  const encoded = authorization.replace(/^Bearer /i, "");
  const match = /^([A-Za-z0-9_-]+)(={1,2})?$/.exec(encoded);
  const unpadded = match?.[1];
  const paddingLength = match?.[2]?.length ?? 0;
  const remainder = unpadded === undefined ? 1 : unpadded.length % 4;
  const expectedPaddingLength = remainder === 2 ? 2 : remainder === 3 ? 1 : 0;
  if (
    unpadded === undefined ||
    remainder === 1 ||
    (paddingLength !== 0 && paddingLength !== expectedPaddingLength)
  ) {
    throw new Error("Delegation Authorization is not canonical base64url DAG-CBOR");
  }
  const decoded = base64UrlDecode(unpadded);
  if (base64UrlEncode(decoded) !== unpadded) {
    throw new Error("Delegation Authorization is not canonical base64url DAG-CBOR");
  }
  return decoded;
}

export interface OwnerDelegationReceipt extends CoreOwnerDelegationReceipt {
  readonly delegation: Delegation;
  readonly nodeReceipt: {
    /** Raw /delegate response CID: a commit-event id, not delegation identity. */
    readonly commitEventCid?: string;
    readonly activated: readonly string[];
    readonly skipped: readonly string[];
  };
}

function isOpenKeyAutoSignStrategy(strategy: SignStrategy | undefined): boolean {
  return (strategy as { openKeyAutoSign?: unknown } | undefined)?.openKeyAutoSign === true;
}

function openKeyApproval(
  strategy: SignStrategy | undefined,
): ((request: SignRequest) => Promise<SignResponse>) | undefined {
  return (strategy as { openKeyRequestApproval?: unknown } | undefined)
    ?.openKeyRequestApproval as ((request: SignRequest) => Promise<SignResponse>) | undefined;
}

/**
 * Returns true when the signer is an external/interactive signer (browser
 * wallet, EIP-1193 provider, etc.) that will open a UI prompt for every
 * `signMessage()` call.
 *
 * Detection: the config provides a `signer` but NOT a `privateKey`, and the
 * `signStrategy` is neither the OpenKey auto-sign callback nor the auto-sign
 * strategy backed by a local key. In practice:
 * - `privateKey` present → local PrivateKeySigner → non-interactive
 * - `signStrategy.openKeyAutoSign === true` → OpenKey /api/delegate/sign → non-interactive
 * - `signer` only, no `privateKey`, no OpenKey strategy → interactive (browser wallet)
 */
function isInteractiveSigner(config: TinyCloudNodeConfig): boolean {
  if (config.privateKey) {
    // Local key: always non-interactive.
    return false;
  }
  if (isOpenKeyAutoSignStrategy(config.signStrategy)) {
    // OpenKey auto-sign path: non-interactive.
    return false;
  }
  // External signer with no auto-sign strategy. Treat as interactive.
  return config.signer !== undefined;
}

/**
 * Storage is one budget per owner. Key a space id by its owner
 * (`eip155:<chain>:<address>`, case-folded); a non-PKH space id is its own key.
 */
function spaceOwnerKey(spaceId: string | undefined): string | undefined {
  if (!spaceId) return undefined;
  const match = /^tinycloud:pkh:(eip155:\d+:0x[0-9a-fA-F]{40}):/.exec(spaceId);
  return match ? match[1]!.toLowerCase() : spaceId;
}

function didPrincipalMatches(actual: string, expected: string): boolean {
  try {
    return principalDidEquals(actual, expected);
  } catch {
    return actual === expected;
  }
}

function clonePersistedSessionJwk(jwk: unknown): object {
  if (jwk === null || typeof jwk !== "object" || Array.isArray(jwk)) {
    throw new Error("Persisted session has an invalid private Ed25519 session key.");
  }

  try {
    const serialized = JSON.stringify(jwk);
    const cloned = serialized === undefined ? undefined : JSON.parse(serialized);
    if (cloned === null || typeof cloned !== "object" || Array.isArray(cloned)) {
      throw new Error("invalid JWK object");
    }
    return cloned;
  } catch {
    throw new Error("Persisted session has an invalid private Ed25519 session key.");
  }
}

function cloneRecapCaveats(
  caveats: readonly Record<string, unknown>[] | undefined,
): Record<string, unknown>[] {
  if (!caveats) return [];
  const cloneJson = (value: unknown): unknown => {
    if (value === null || typeof value === "boolean" || typeof value === "string") {
      return value;
    }
    if (typeof value === "number") {
      if (Number.isFinite(value)) return value;
      throw new Error("ReCap caveats must contain only JSON values.");
    }
    if (Array.isArray(value)) return value.map(cloneJson);
    if (typeof value === "object") {
      const prototype = Object.getPrototypeOf(value);
      if (prototype !== Object.prototype && prototype !== null) {
        throw new Error("ReCap caveats must contain only JSON values.");
      }
      const copy: Record<string, unknown> = Object.create(null);
      for (const [key, nested] of Object.entries(value as Record<string, unknown>)) {
        copy[key] = cloneJson(nested);
      }
      return copy;
    }
    throw new Error("ReCap caveats must contain only JSON values.");
  };
  try {
    return JSON.parse(JSON.stringify(caveats.map(cloneJson))) as Record<string, unknown>[];
  } catch {
    throw new Error("Verified persisted session ReCap contains invalid caveats.");
  }
}

/**
 * The WASM verifier serializes ReCap caveats with serde-wasm-bindgen, which
 * returns JSON objects as `Map`s and JSON `null` as `undefined`. Convert
 * exactly those back to JSON: string-keyed `Map`s to plain objects and
 * `undefined` to `null`, recursively. Anything else is passed through for
 * cloneRecapCaveats to accept or reject.
 */
function jsonFromVerifier(value: unknown): unknown {
  if (value === undefined) return null;
  if (Array.isArray(value)) return value.map(jsonFromVerifier);
  if (value instanceof Map) {
    const entries = [...value.entries()];
    if (!entries.every(([key]) => typeof key === "string")) return value;
    return Object.fromEntries(entries.map(([key, nested]) => [key, jsonFromVerifier(nested)]));
  }
  if (value !== null && typeof value === "object" && Object.getPrototypeOf(value) === Object.prototype) {
    return Object.fromEntries(Object.entries(value).map(([key, nested]) => [key, jsonFromVerifier(nested)]));
  }
  return value;
}

/** Verifier ReCap entries with their caveats converted by jsonFromVerifier. */
function verifierRecapEntries<T extends { caveats?: Record<string, unknown>[] }>(entries: T[]): T[] {
  return entries.map((entry) => Array.isArray(entry.caveats)
    ? { ...entry, caveats: entry.caveats.map((caveat) => jsonFromVerifier(caveat) as Record<string, unknown>) }
    : entry);
}

/**
 * The caveat-preserving ReCap a persisted-session verifier returned, as plain
 * JSON. A binding without the v2 witness cannot reconstruct signed authority.
 */
function exactVerifiedRecap(verified: { verifiedRecap?: unknown }): WasmRecapEntry[] {
  // Caveats are verifier output (Maps, undefined for null): convert them
  // before the strict JSON checks below.
  const exactRecap = Array.isArray(verified.verifiedRecap)
    ? verifierRecapEntries(verified.verifiedRecap as WasmRecapEntry[])
    : verified.verifiedRecap;
  if (!Array.isArray(exactRecap) || !exactRecap.every((entry) =>
    entry !== null && typeof entry === "object" &&
    typeof entry.service === "string" &&
    typeof entry.space === "string" &&
    typeof entry.path === "string" &&
    Array.isArray(entry.actions) && entry.actions.every((action: unknown) => typeof action === "string") &&
    Array.isArray(entry.caveats) && entry.caveats.every((caveat: unknown) =>
      caveat !== null && typeof caveat === "object" && !Array.isArray(caveat)
    )
  )) {
    throw new UnsupportedSessionRestoreError(
      "it cannot reconstruct caveat-preserving persisted ReCap authority",
    );
  }
  return exactRecap.map((entry: WasmRecapEntry) => ({
    service: entry.service,
    space: entry.space,
    path: entry.path,
    actions: [...entry.actions],
    caveats: cloneRecapCaveats(entry.caveats),
  }));
}

/** A fresh session manager and its ready "default" session key. */
function createDefaultSessionKey(wasm: IWasmBindings): { manager: ISessionManager; keyId: string; jwk: object } {
  const manager = wasm.createSessionManager();
  // Use the binding's "default" key, creating it if the binding did not.
  let keyId = "default";
  let jwkStr = manager.jwk(keyId);
  if (!jwkStr) {
    keyId = manager.createSessionKey(keyId);
    jwkStr = manager.jwk(keyId);
  }
  if (!jwkStr) {
    throw new Error("Failed to get session key JWK");
  }
  return { manager, keyId, jwk: JSON.parse(jwkStr) };
}

const sessionReplacedError = () => new Error("Service graph has been retired: its session was replaced or signed out.");

/** One replaceable set of services bound to a single host/session authority. */
class ServiceGraphLifetime {
  private readonly abortController = new AbortController();
  private readonly contexts = new Set<ServiceContext>();
  private retired = false;

  constructor(
    private readonly invokeFn: InvokeFunction,
    private readonly invokeAnyFn: InvokeAnyFunction,
    private readonly fetchFn: FetchFunction,
    private readonly observeContext: (context: ServiceContext) => void,
    readonly requestSink?: RequestSink,
    /** Verified node identities of this graph's routed invocations; discarded with the graph. */
    readonly nodeIdentities: NodeIdentityCache = createNodeIdentityCache(),
  ) {}

  readonly invoke: InvokeFunction = (session, service, path, action, facts) => {
    this.assertActive();
    return this.invokeFn(session, service, path, action, facts);
  };

  readonly invokeAny: InvokeAnyFunction = (session, entries, facts) => {
    this.assertActive();
    return this.invokeAnyFn(session, entries, facts);
  };

  readonly fetch: FetchFunction = (url, init) => {
    this.assertActive();
    return this.fetchFn(url, {
      ...init,
      signal: this.combineSignals(init?.signal),
    });
  };

  track(context: ServiceContext): ServiceContext {
    this.assertActive();
    this.contexts.add(context);
    this.observeContext(context);
    return context;
  }

  retire(): void {
    if (this.retired) return;
    this.retired = true;
    this.abortController.abort();
    this.nodeIdentities.clear();
    try {
      for (const context of this.contexts) {
        try {
          const retire = (context as ServiceContext & { retire?: () => void }).retire;
          if (retire) retire.call(context);
          else context.abort();
        } catch (error) {
          // Graph replacement is committed before retirement. A custom
          // service's best-effort cleanup must not roll that replacement back
          // or leave later contexts active.
          console.error("Error retiring service graph context:", error);
        }
      }
    } finally {
      this.contexts.clear();
    }
  }

  /** Aborted when the graph retires: cancels requests made for its session. */
  get signal(): AbortSignal {
    return this.abortController.signal;
  }

  assertActive(): void {
    if (this.retired) {
      throw sessionReplacedError();
    }
  }

  private combineSignals(signal?: AbortSignal): AbortSignal {
    if (!signal) return this.abortController.signal;
    // `AbortSignal.any` links the two signals for as long as the composite lives, with no listener on the long-lived
    // signal (TC-2418), so retiring the graph (sign-out) still cancels a response body being read. It carries the
    // aborting signal's own reason; the listeners below abort without one. Trade-off: on Node its composites stay
    // reachable while the long-lived signal lives (about 65 B per request on Node 20, 180 B on Node 22; a listener
    // that is never removed retains about 1 KB). Where it is missing (older browsers) the listeners are unchanged.
    // node-floor-ok: the typeof check on the next line guards it
    if (typeof AbortSignal.any === "function") return AbortSignal.any([signal, this.abortController.signal]);
    const combined = new AbortController();
    const abort = () => combined.abort();
    if (signal.aborted || this.abortController.signal.aborted) {
      abort();
    } else {
      signal.addEventListener("abort", abort, { once: true });
      this.abortController.signal.addEventListener("abort", abort, { once: true });
    }
    return combined.signal;
  }
}

export class UnsupportedSessionRestoreError extends Error {
  readonly code = "RESTORE_SESSION_KEY_REPLACEMENT_UNSUPPORTED" as const;

  constructor(reason = "it cannot replace and enumerate every live session signer") {
    super(`Persisted session restore is unsupported by this WASM binding because ${reason}.`);
    this.name = "UnsupportedSessionRestoreError";
  }
}
export class InvalidRestoredSessionError extends Error {
  readonly code = "AUTH_EXPIRED" as const;

  constructor(message = "Persisted session authority is invalid or expired.") {
    super(message);
    this.name = "InvalidRestoredSessionError";
  }
}
export class RenewalLeaseOriginalExpiredError extends Error {
  readonly code = "RENEWAL_LEASE_ORIGINAL_EXPIRED" as const;

  constructor() {
    super("Cannot create a renewal lease after the original session expires");
    this.name = "RenewalLeaseOriginalExpiredError";
  }
}

function canonicalRestoredVerificationMethod(
  canonicalVerificationMethod: string,
  persistedVerificationMethod: unknown,
): string | undefined {
  if (typeof persistedVerificationMethod !== "string") return undefined;
  const principal = canonicalVerificationMethod.split("#", 1)[0];
  return persistedVerificationMethod === principal ||
    persistedVerificationMethod === canonicalVerificationMethod
    ? canonicalVerificationMethod
    : undefined;
}

function persistedExpiry(value: unknown): Date {
  if (typeof value !== "string") throw new InvalidRestoredSessionError("Persisted session must include expiresAt.");
  const expiry = new Date(value);
  if (!Number.isFinite(expiry.getTime()) || expiry.getTime() <= Date.now()) {
    throw new InvalidRestoredSessionError();
  }
  return expiry;
}

function sameInstant(left: Date, right: Date): boolean {
  return left.getTime() === right.getTime();
}

/** `<status> - <server text>` for a failed host/activation request; never drops the status. */
function describeHostFailure(result: SpaceHostResult): string {
  const text = result.error?.trim();
  return text ? `${result.status} - ${text}` : `${result.status}`;
}

/**
 * Throws if activation failed. With `requireActivation`, also throws when the node answered 200 but
 * skipped a space the delegation targets (it registers the delegation without attaching it).
 */
function assertDelegationActivated(result: SpaceHostResult, delegation: PortableDelegation, requireActivation: boolean): void {
  const skipped = requireActivation
    ? (delegation.resources?.map((r) => r.space) ?? [delegation.spaceId]).filter((space) => result.skipped?.includes(space))
    : [];
  if (result.success && skipped.length === 0) return;
  const detail = result.success
    ? `the node skipped ${[...new Set(skipped)].join(", ")} (space not hosted on the node)`
    : describeHostFailure(result);
  const message = `Failed to activate delegation with host: ${detail}`;
  throw Object.assign(new Error(mayHoldGrant(result) ? withPreparedCid(message, delegation.cid) : message), { cause: result });
}

/** Whether a node that gave this answer may hold the grant: it accepted it, or a server error leaves that open. */
function mayHoldGrant(result: SpaceHostResult): boolean {
  return result.success || result.status >= 500;
}

/** The CID identifies the one grant that was submitted; it does not carry the grant's token. */
function withPreparedCid(message: string, cid: string): string {
  return `${message.replace(/\.?$/, ".")} Delegation ${cid} may already be active.`;
}

/**
 * An activation failure that leaves open whether a node holds the grant, as a new error of the same type whose message
 * names the grant and whose `cause` is what was thrown. Every other failure is returned as it is.
 */
function namePreparedGrant(thrown: unknown, cid: string): unknown {
  if (!(thrown instanceof Error)) return thrown;
  const message = withPreparedCid(thrown.message, cid);
  if (thrown instanceof PartialNodeWriteError) {
    return Object.assign(new PartialNodeWriteError(thrown.succeeded, thrown.failed), { message, cause: thrown });
  }
  if (thrown instanceof NodeNotRespondingError) {
    return Object.assign(new NodeNotRespondingError(thrown.hosts, thrown), { message });
  }
  // The node answered 200 and skipped a space the registry routes to it.
  if (thrown instanceof ResourceNotRoutedError) {
    return Object.assign(new ResourceNotRoutedError(thrown.resource), { message, cause: thrown });
  }
  // `DOMException.message` is read-only, so it is given to the constructor.
  if (thrown.name === "AbortError") return Object.assign(new DOMException(message, "AbortError"), { cause: thrown });
  return thrown;
}

function ownerDelegationPermissions(
  params: CreateOwnerDelegationParams,
): OwnerDelegationPermission[] {
  const hasPermissions = Object.prototype.hasOwnProperty.call(params, "permissions");
  const hasLegacy = Object.prototype.hasOwnProperty.call(params, "path")
    || Object.prototype.hasOwnProperty.call(params, "actions");
  if (hasPermissions === hasLegacy) {
    throw new Error("Owner delegation requires exactly one authority shape: path/actions or permissions");
  }

  const permissions: OwnerDelegationPermission[] = [];
  if (hasPermissions) {
    if (!Array.isArray(params.permissions)) {
      throw new Error("Owner delegation permissions are invalid");
    }
    // `OwnerDelegationPermission` has no caveat field, but a spread argument can carry one.
    refuseCaveated(params.permissions as readonly PermissionEntry[]);
    permissions.push(...params.permissions.map((permission) => ({
      service: permission.service,
      path: permission.path,
      actions: [...permission.actions],
    })));
  } else {
    if (typeof params.path !== "string" || !Array.isArray(params.actions)) {
      throw new Error("Owner delegation requires bounded capabilities");
    }
    const byService = new Map<string, string[]>();
    for (const action of params.actions) {
      if (typeof action !== "string") {
        throw new Error("Owner delegation capabilities are unsupported");
      }
      const slash = action.indexOf("/");
      const service = slash === -1 ? "" : action.slice(0, slash);
      if (SERVICE_LONG_TO_SHORT[service] === undefined) {
        throw new Error("Owner delegation capabilities are unsupported");
      }
      const actions = byService.get(service) ?? [];
      actions.push(action);
      byService.set(service, actions);
    }
    for (const [service, actions] of byService) {
      permissions.push({ service, path: params.path, actions });
    }
  }

  if (permissions.length === 0 || permissions.length > 16) {
    throw new Error("Owner delegation requires bounded capabilities");
  }
  const resources = new Set<string>();
  for (const permission of permissions) {
    if (
      typeof permission.service !== "string"
      || SERVICE_LONG_TO_SHORT[permission.service] === undefined
      || typeof permission.path !== "string"
      || permission.path.length === 0
      || permission.path.trim() !== permission.path
      || /[\u0000-\u001f\u007f\\*]/.test(permission.path)
      || !Array.isArray(permission.actions)
      || permission.actions.length === 0
      || permission.actions.length > 32
    ) {
      throw new Error("Owner delegation requires bounded capabilities");
    }
    const resourceKey = `${permission.service}\0${permission.path}`;
    if (resources.has(resourceKey)) {
      throw new Error("Owner delegation permissions contain duplicate resources");
    }
    resources.add(resourceKey);
    const actions = new Set<string>();
    for (const action of permission.actions) {
      if (
        typeof action !== "string"
        || !action.startsWith(`${permission.service}/`)
        || action.length === permission.service.length + 1
        || actions.has(action)
      ) {
        throw new Error("Owner delegation capabilities are unsupported");
      }
      actions.add(action);
    }
    if (permission.service === ENCRYPTION_PERMISSION_SERVICE) {
      try {
        parseNetworkId(permission.path);
      } catch {
        throw new Error("Owner delegation encryption permission requires a canonical network URN");
      }
    }
  }
  return permissions;
}

function ownerPermissionsToAbilities(
  permissions: readonly OwnerDelegationPermission[],
): { readonly abilities: AbilitiesMap; readonly rawAbilities: Record<string, string[]> } {
  const abilities: AbilitiesMap = {};
  const rawAbilities: Record<string, string[]> = {};
  for (const permission of permissions) {
    if (
      permission.service === ENCRYPTION_PERMISSION_SERVICE
      || (permission.service === "tinycloud.delegation" && permission.path.startsWith("urn:cid:"))
    ) {
      rawAbilities[permission.path] = [...permission.actions];
      continue;
    }
    const shortService = SERVICE_LONG_TO_SHORT[permission.service]!;
    abilities[shortService] ??= {};
    abilities[shortService][permission.path] = [...permission.actions];
  }
  return { abilities, rawAbilities };
}

/**
 * Configuration for TinyCloudNode.
 * All fields are optional - TinyCloudNode can work with zero configuration.
 */
export interface TinyCloudNodeConfig {
  /** Require TCW2 incoming network-key wraps, not signed receiver responses. Disabled by default. */
  requireKeyWrapV2?: boolean;
  /**
   * How long an encrypt may reuse the key or network descriptor it last read, in
   * milliseconds, at most one minute. Default `0`: each encrypt reads the current one.
   */
  encryptDescriptorCacheTtlMs?: number;
  /** Refuse explicitly designated legacy plaintext columns. Disabled by default. */
  strictEncryption?: boolean;
  /** Hex-encoded private key (with or without 0x prefix). Optional - only needed for wallet mode and signIn() */
  privateKey?: string;
  /** Custom signer implementation. If provided, takes precedence over privateKey. */
  signer?: ISigner;
  /** Strategy for root signature requests. Defaults to auto-sign for local keys. */
  signStrategy?: SignStrategy;
  /** Host hint for genuine no-entry onboarding; a signed registry entry takes precedence. */
  host?: string;
  /** Build a developer request log (sanitized, in-memory, bounded). Off by default. */
  requestLog?: boolean;
  /** Observe successful signed data invocations without exposing credentials or response bodies. */
  onAcceptedInvocation?: () => void;
  /** TinyCloud location registry URL. Default: https://registry.tinycloud.xyz. */
  tinycloudRegistryUrl?: string | null;
  /** Host hints for genuine no-entry onboarding. Never used for registered or unavailable owners. */
  tinycloudFallbackHosts?: string[] | null;
  /**
   * The OpenKey host the sign-in uses (default `https://openkey.so`). A biometrics grant is accepted, and the
   * biometrics client calls its `invokeUrl`, only on this host's API origin (`https://api.openkey.so` by default).
   */
  openKeyHost?: string;
  /** Registry routing is always v2-first and fail-closed. */
  registryPolicy?: RegistryPolicy;
  /** `fail-closed` only: host for owners with no registry record. Default https://node.tinycloud.xyz; `null` refuses them with `NodeNotFoundError`. */
  newUserHost?: string | null;
  /** Explicit wallet-owner signing for share-only placement; never a session key. */
  sharePlacementSigner?: (message: string) => Promise<string>;
  /** `fail-closed` only: chain ID of the v1 registry subject built from the signer address (never the session chain). Default 1. */
  registryChainId?: number;
  /** `fail-closed` only: highest registry sequence seen per owner. Default: in-memory for this client. */
  registrySequenceStore?: RegistrySequenceStore;
  /** Exact signed-v2 responses; pass a persistent adapter to survive restarts. */
  registryCacheStore?: RegistryCacheStore;
  /**
   * Opt-in reuse of registry verdicts, shareable across clients in one process: a registered record or a confirmed
   * absence for 60 s; failures and outage fallbacks are never reused. Default: every lookup asks the registry.
   */
  registryVerdictCache?: RegistryVerdictCache;
  /** Value-free warning after an actual cached-settings or default-node fallback. */
  onRegistryFallback?: (reason: string, code?: RegistryFallbackReason) => void;
  /** Retry or abort when registry resolution fails; `use-host` is accepted only for genuine no-entry onboarding. */
  onNodeNotFound?: OnNodeNotFound;
  /**
   * A routing filter: checks each node a resource route lists (the location registry's nodes, a no-entry host, or a
   * share placement's nodes) before the route uses it. A node it answers `false` for is left out of the route and not
   * contacted through it; a route left with no node is refused (`ResourceNotRoutedError`), and an error it throws
   * fails the route. It does not check `host`, `hosts`, or a delegation's own `host`, which are used as configured.
   * Default: every listed node is used.
   */
  acceptDestination?: (url: string) => boolean | Promise<boolean>;
  /** Probe configured local nodes only for genuine no-entry onboarding. Default: true. */
  autoDiscoverLocalNode?: boolean;
  /** Local loopback node URL to probe. Omit to avoid probing loopback. */
  localNodeUrl?: string;
  /** Known `*.local.tinycloud.link` subdomain name, probed directly. */
  localLinkName?: string;
  /** Expected local node DID. A locally-discovered node whose DID differs is rejected. */
  expectedNodeDid?: string;
  /** Pin store for trust-on-first-use local node identity verification. Defaults to an in-memory store. */
  localNodeIdentityStore?: LocalNodeIdentityStore;
  /** Optional on-chain location registry resolver (overrides off-chain registry when non-null). */
  onChainResolver?: ResolveOwnerHostsOptions["onChainResolver"];
  /** Space prefix for this user's space. Optional - only needed for signIn() */
  prefix?: string;
  /** Domain for SIWE messages (default: derived from host) */
  domain?: string;
  /** SIWE URI (default: `https://<domain>`). web-sdk defaults it to the page origin when domain is derived from the window. */
  uri?: string;
  /** Session expiration time in milliseconds (default: 7 days, `EXPIRY.SESSION_MS`) */
  sessionExpirationMs?: number;
  /**
   * Prefer the newest covering imported SQL or hook grant and retry once on a node-confirmed revocation.
   * For imported grants without a signed issuance time, import order decides. Off by default.
   */
  preferNewestDelegations?: boolean;
  /** Whether to automatically create space if it doesn't exist (default: false) */
  autoCreateSpace?: boolean;
  /** Custom session storage implementation (default: MemorySessionStorage) */
  sessionStorage?: ISessionStorage;
  /** Whether to include public space capabilities in the session (default: true).
   * When true, signIn() automatically includes capabilities for the user's public space,
   * accessible via spaces.get('public').kv */
  enablePublicSpace?: boolean;
  /** Custom WASM bindings (default: @tinycloud/node-sdk-wasm). Used by browser wrapper. */
  wasmBindings?: IWasmBindings;
  /** Notification handler for sign-in/sign-out/error events (default: SilentNotificationHandler) */
  notificationHandler?: INotificationHandler;
  /** ENS resolver for resolving .eth names in delegation methods */
  ensResolver?: IENSResolver;
  /** Custom space creation handler (default: auto-approve when autoCreateSpace is true) */
  spaceCreationHandler?: ISpaceCreationHandler;
  /**
   * SIWE nonce override. If omitted, the WASM layer generates a random nonce.
   * If `siweConfig.nonce` is also provided, `siweConfig.nonce` wins.
   */
  nonce?: string;
  /** Optional SIWE configuration overrides (e.g., nonce for server-provided nonces) */
  siweConfig?: SiweConfig;
  /**
   * App manifest driving the SIWE recap at sign-in.
   *
   * When set, `signIn()` resolves the manifest, unions the app's own
   * permissions with every manifest-declared delegation's permissions,
   * and uses that union as the session's granted capabilities. This is
   * what makes
   * `delegateTo(manifestDeclaredDid, permissions)` work without a
   * wallet prompt: the session key's recap already covers the
   * delegation target's needs at sign-in time.
   *
   * Without a manifest, `capabilityRequest` or `defaultActions`, `signIn()`
   * asks only for the app's own folder (`applications/<reversed domain>/`,
   * or `applications/node.app/` without a `domain`; KV and SQL, 7 days) and
   * logs a console warning.
   */
  manifest?: Manifest | Manifest[];
  /** Pre-composed manifest request. Takes precedence over `manifest`. */
  capabilityRequest?: ComposedManifestRequest;
  /**
   * Plain owner-session actions on the primary space (`prefix`). Owner tools
   * pass `...ownerFullAccess(space)`; apps declare a `manifest` instead.
   */
  defaultActions?: Record<string, Record<string, string[]>>;
  /** Include implicit account bootstrap authority. Default true; autoBootstrapAccount:false always disables it. */
  includeAccountRegistryPermissions?: boolean;
  /** Run canonical account bootstrap. Default true; false also omits implicit account and space capabilities-read grants. */
  autoBootstrapAccount?: boolean;
  /** @internal Browser apps outside first-party origins must finish account setup first. */
  requireExistingAccount?: boolean;
  /**
   * @internal Only for a signer that provisions nothing before the signature (a wallet or local key, or OpenKey with its
   * no-provision guard for third-party origins). With `requireExistingAccount`, an owner with no registry record may
   * then sign in when the default node already hosts their own `applications` space (TC-4082).
   */
  allowHostedOwnerProof?: boolean;
  /** Default-off service telemetry. */
  telemetry?: TelemetryConfig;
  /** Retry of node busy/timeout answers; `{ maxAttempts: 1 }` disables it. See {@link RetryPolicy}. */
  retryPolicy?: Partial<RetryPolicy>;
  /**
   * Optional read-through replica configuration; disabled unless explicitly enabled.
   * Node profile mutations require `profileDir` and a caller-supplied `profileGuard` holding
   * the same cross-process profile lock as SQLite and pending writes. Browser storage uses
   * its mandatory origin Web Lock instead. Missing guards gate the replica, not the session.
   */
  /** Extra top-level resource URIs and their abilities added to the sign-in ReCap (e.g. named-key prefixes). */
  additionalRawAbilities?: Record<string, string[]>;
  replication?: ReplicationOptions & {
    storage: KVReplicaStorage;
    mode?: "background" | "foreground";
    profileDir?: string;
    profileGuard?: <T>(section: () => Promise<T>) => Promise<T>;
  };
}

/**
 * The node's terminal marker is a UCAN fact; a wallet-signed SIWE (CACAO)
 * delegation cannot carry it, so such a delegation would stay re-delegatable.
 * Callers must request only capabilities the current session holds. A wallet
 * (`did:pkh`) recipient chains its own session from a grant (`useDelegation`),
 * which the node refuses for a terminal parent, so only a session-key
 * `did:key` can use a terminal grant.
 */
const TERMINAL_DELEGATION_REQUIRES_SESSION_KEY =
  "disableSubDelegation requires a session-key delegation to a did:key (not did:pkh); use the session-key DID or drop the flag";

/**
 * Check `DelegateToOptions.notBefore` against the expiry the delegation will actually be signed with, and return it
 * as whole seconds since the epoch (floored, as the expiry is).
 */
function resolveNotBeforeSecs(notBefore: Date, expiration: Date, nowMs: number): number {
  if (!(notBefore instanceof Date) || !Number.isFinite(notBefore.getTime()) || notBefore.getTime() < 0) {
    throw new Error("delegateTo: notBefore must be a valid Date");
  }
  const notBeforeSecs = Math.floor(notBefore.getTime() / 1000);
  if (notBeforeSecs >= Math.floor(expiration.getTime() / 1000)) {
    throw new Error(`delegateTo: notBefore (${notBefore.toISOString()}) is not before the delegation's expiry (${expiration.toISOString()})`);
  }
  if (notBefore.getTime() > nowMs) {
    throw new Error(`delegateTo: notBefore (${notBefore.toISOString()}) is in the future; the node would reject the delegation until then, so it must not be later than now`);
  }
  return notBeforeSecs;
}

/**
 * Options for {@link TinyCloudNode.delegateTo}.
 *
 * `expiry` accepts either an ms-format duration string (e.g. `"7d"`, `"1h"`)
 * or a raw number of milliseconds. When omitted, the default is
 * `EXPIRY.SESSION_MS` (7 days), still capped at the session's own expiry.
 *
 * `forceWalletSign` bypasses the derivability check and sends the
 * delegation through the legacy wallet-signed SIWE path, which always
 * triggers a wallet prompt. Used for testing, for explicit wallet
 * confirmation flows, and by the legacy `createDelegation` fallback.
 *
 * `onPrepared` runs after the delegation is fully built and signed (CID
 * included) and before it is activated with the host. It receives the same
 * `PortableDelegation` object that `delegateTo` returns as
 * `result.delegation`, so callers can durably record the grant before it
 * goes live. If the hook rejects, the delegation is not activated and
 * `delegateTo` rejects with the same error. It runs once in a single
 * `TinyCloudNode.delegateTo`. `TinyCloudWeb.delegateTo` runs the whole
 * delegation again after registering a missing space through OpenKey, and then
 * `onPrepared` runs for each of the two delegations; the returned one is the
 * last. It cannot be combined with `forceWalletSign`, whose wallet path
 * activates as part of signing.
 */
export interface DelegateToOptions {
  /**
   * Override expiry. ms-format string ("7d", "1h") or raw milliseconds. Default 7 d (`EXPIRY.SESSION_MS`). When any entry is
   * an encryption grant on a secret's key (or keys under `secrets`), the default is 1 h and an expiry over 7 d is capped to
   * 7 d (TC-3801); the returned `delegation.expiry` is the expiry signed. It counts from the call; nothing is signed when it
   * is reached before the nodes for the delegation are known.
   */
  expiry?: string | number;
  /**
   * Sign the delegation with this not-before (`nbf`), to the whole second, so a delegation can be backdated to cover an
   * issuer clock that runs ahead of the node's. Refused when it is in the future (the node checks a delegation against its own
   * clock with no leeway, so a future `nbf` fails activation), when it is not before the delegation's expiry (the
   * expiry delegateTo will sign, after the session cap and, on the runtime-grant path, the runtime grant's own end), or not a valid Date, and with `forceWalletSign`, whose SIWE
   * path cannot carry it.
   *
   * If you pass on a grant that has a default start, leave this option out or use a start no earlier than that grant's: an
   * earlier one is refused with 401. An explicit start is signed as given.
   *
   * Without this option the delegation gets a default start when every node it is sent to lists
   * `delegation-inherited-start-v1` in its `/info`: 60 seconds before now, but never before the signed start of the grant it
   * is delegated from. Its signed period (expiry minus start) is then up to 60 seconds longer than the requested `expiry`.
   * It gets none when a node does not list the feature, is registered as read-only for the space or does not answer within
   * 2 seconds; when the session, the grant it is delegated from or the delegation itself ends too soon to ask; when the
   * start would be later than now, by this clock or by a node's `Date` header where it can be read; with `onPrepared`; and
   * with `forceWalletSign`.
   *
   * If a node is taken back below 1.26.61, it refuses wallet recipients who open delegations made with a default start, and
   * recipients who pass such a delegation on without a start. Sign in again, then delegate again.
   *
   * A start makes a session-key delegation eligible for renewal. The renewal itself takes a lease from its issuer.
   * A wallet-signed delegation (`forceWalletSign`) carries `Issued At` instead, which the node accepts for a lease.
   *
   * `delegateTo` signs and sends one delegation. When it fails for a session-key delegation and a node may already hold that
   * delegation, the error's message names its CID. The CID identifies it and does not contain it: use `onPrepared` to keep
   * the delegation itself. Errors with `forceWalletSign` do not name it.
   */
  notBefore?: Date;
  /** Force the wallet-signed SIWE path even if the caps are derivable. Default false. */
  forceWalletSign?: boolean;
  /**
   * Called with the prepared delegation before host activation. A rejection
   * aborts activation and propagates from `delegateTo`. A delegation prepared
   * through it carries no default start; pass `notBefore` to sign one.
   */
  onPrepared?: (prepared: PortableDelegation) => Promise<void>;
  /**
   * Mark the delegation terminal: the node refuses any delegation that cites
   * it as a parent (`terminal-parent-cannot-redelegate`). The delegate can
   * still use it directly. Only session-key UCAN delegations can carry the
   * marker, so this throws with `forceWalletSign`, and with a `did:pkh`
   * recipient (use its session-key DID). Default false.
   */
  disableSubDelegation?: boolean;
  /**
   * Throw when the node answers 200 but skips a space the delegation targets (a space it does not
   * host): it registers the delegation without attaching it, which otherwise looks like success.
   * Off by default because grants to a not-yet-hosted space (e.g. secrets) are valid. Default false.
   */
  requireActivation?: boolean;
}

/**
 * Result of {@link TinyCloudNode.delegateTo}.
 *
 * `prompted` indicates whether a wallet prompt was shown — `true` for the
 * legacy wallet path (always), `false` for the session-key UCAN path (never).
 * Callers wiring single-prompt sign-in flows use this to assert that their
 * capability chain was derivable.
 */
export interface DelegateToResult {
  delegation: PortableDelegation;
  prompted: boolean;
}

/**
 * Narrows which installed runtime grants a permission check counts.
 */
export interface RuntimePermissionCheckOptions {
  /**
   * Count only installed runtime grants with these cids. The session's own permissions are always counted. A cid that
   * names no installed grant counts for nothing.
   */
  grantCids?: readonly string[];
}

/**
 * Options for runtime permission escalation.
 */
export interface RuntimePermissionGrantOptions {
  /**
   * Override expiry. ms-format string ("7d", "1h") or raw milliseconds. A grant
   * that includes a secret's own key defaults to 1 h and is capped at 7 d.
   * Every grant ends by the session's expiry.
   */
  expiry?: string | number;
  /**
   * Signs the prepared SIWE and returns the EIP-191 signature, in place of the connected signer's `signMessage`.
   * For a session whose wallet provider does not sign (an OpenKey session). The signature must recover to the
   * session's address.
   */
  signMessage?: (siwe: string) => Promise<string>;
  /**
   * Reuse an installed runtime grant that already covers the request. Default `true`. `false` always signs a new
   * grant for permissions the session itself does not cover.
   */
  reuseExisting?: boolean;
}

export interface EnsureEncryptionNetworkOptions {
  /**
   * Skip the `GET /encryption/networks/{id}` existence probe and go straight
   * to the create.
   *
   * The probe pays for itself only when the network already exists. On a
   * freshly bootstrapped account it is a guaranteed 404, so it costs a round
   * trip on the cold sign-in path and saves nothing. Creating without it is
   * safe: the server answers `409 Conflict` if the network is already there,
   * which {@link TinyCloudNode.createEncryptionNetwork} resolves by reading the
   * existing descriptor. Set this only when the caller knows the account was
   * just provisioned.
   */
  assumeMissing?: boolean;
}

interface RuntimePermissionOperation {
  spaceId?: string;
  resource?: string;
  service: string;
  path: string;
  action: string;
  /** Exact signed ReCap attenuation for this action, if any. */
  caveats?: Record<string, unknown>[];
}

/**
 * A grant signed with one prefix selector (`xyz.tinycloud.resource/selector`,
 * kind `prefix`, as a Policy/v3 writer-prefix or prefix capability carries)
 * covers its path and everything below it, though the path has no trailing `/`.
 */
function grantedPrefixSelector(granted: RuntimePermissionOperation): boolean {
  const caveat = granted.caveats?.length === 1 ? granted.caveats[0] : undefined;
  return caveat?.type === "xyz.tinycloud.resource/selector" && caveat.kind === "prefix";
}

/** `path` itself or a path below it, on a segment boundary. */
function pathSegmentContains(path: string, requested: string): boolean {
  const base = path.replace(/\/+$/, "");
  return base !== "" && (requested === base || requested.startsWith(`${base}/`));
}


/**
 * The parent `delegateTo` would sign under (TC-858 §4.3): the session's own
 * delegation CID on the session path, or the selected runtime grant's
 * session CID on the runtime path. Refusals classify why no authority can
 * be derived; `expiredAt`/`missing`/`granted`/`caveated` let `delegateTo`
 * reproduce its exact typed errors from the same decision.
 */
type DelegationPlan =
  | {
      path: "session";
      parentCid: string;
      expiresAt: number;
      effectiveExpiration: Date;
    }
  | {
      path: "runtime";
      parentCid: string;
      expiresAt: number;
      effectiveExpiration: Date;
      grant: RuntimePermissionGrant;
      operations: RuntimePermissionOperation[];
    }
  | {
      refused: "NOT_COVERED" | "CAVEATED_AUTHORITY" | "SESSION_EXPIRING";
      expiredAt?: Date;
      missing?: PermissionEntry[];
      granted?: PermissionEntry[];
      caveated?: PermissionEntry[];
    };

/** What a grant is signed for: its space, and the actions by short service name and path. */
type GrantContents = { spaceId: string; abilities: AbilitiesMap };

/** One resolved routing decision, shared by feature discovery and activation. */
type ActivationPlan = {
  readonly targets: readonly {
    readonly destination: ResourceDestination;
    readonly spaces: readonly string[];
  }[];
  readonly routedSpaces: readonly string[];
  /** One URL was routed under different node identities, so the identity in `targets` is only the first of them. */
  readonly identityConflict: boolean;
  /** The registry lists one of these nodes as read-only for a space of the grant. */
  readonly readOnlyMember: boolean;
};

/** How long `delegateTo` waits for the answers a default start needs. Asking is optional, so it never waits longer. */
const DEFAULT_START_ANSWER_MS = 2_000;
/** With less time than this left, `delegateTo` does not ask at all. */
const DEFAULT_START_MIN_TIME_LEFT_MS = 60_000;

interface RuntimePermissionGrant {
  session: ServiceSession;
  delegation: PortableDelegation;
  operations: RuntimePermissionOperation[];
  expiresAt: Date;
  timing?: ReturnType<typeof delegationTiming>;
  /**
   * Where this grant came from. Drives precedence in
   * {@link TinyCloudNode.findGrantForOperations} (a `"primary"` grant — the
   * synthetic representation of the base session's own recap — always
   * out-ranks other covering grants) and gates the public-surface guardrails
   * that must never surface the synthetic primary grant. Optional so existing
   * test constructors and older call sites remain valid.
   */
  provenance?: "primary" | "bootstrap" | "delegated" | "runtime";
}

/**
 * One account-bootstrap attempt's private authority. Its grants are selectable
 * only by calls made through `graph`, which only the attempt's own provisioning
 * calls use: public calls on the same client never see them. `close()` drops
 * the grants and retires `graph`.
 */
interface BootstrapScope {
  readonly grants: RuntimePermissionGrant[];
  readonly graph: ServiceGraphLifetime;
  account(): AccountService;
  kv(spaceId: string): IKVService;
  sql(spaceId: string): ISQLService;
  close(): void;
}

type CanonicalizableEncryptionJson = CanonicalJson;
type NetworkInvocationFact = object;

function base64UrlEncode(bytes: Uint8Array): string {
  const alphabet = "ABCDEFGHIJKLMNOPQRSTUVWXYZabcdefghijklmnopqrstuvwxyz0123456789-_";
  let output = "";
  for (let i = 0; i < bytes.length; i += 3) {
    const a = bytes[i];
    const b = bytes[i + 1];
    const c = bytes[i + 2];
    const triplet = (a << 16) | ((b ?? 0) << 8) | (c ?? 0);
    output += alphabet[(triplet >> 18) & 63];
    output += alphabet[(triplet >> 12) & 63];
    if (i + 1 < bytes.length) output += alphabet[(triplet >> 6) & 63];
    if (i + 2 < bytes.length) output += alphabet[triplet & 63];
  }
  return output;
}

function base64UrlDecode(value: string): Uint8Array {
  const alphabet = "ABCDEFGHIJKLMNOPQRSTUVWXYZabcdefghijklmnopqrstuvwxyz0123456789-_";
  const bytes: number[] = [];
  let buffer = 0;
  let bits = 0;
  for (const char of value) {
    const index = alphabet.indexOf(char);
    if (index < 0) {
      throw new Error("invalid base64url input");
    }
    buffer = (buffer << 6) | index;
    bits += 6;
    if (bits >= 8) {
      bits -= 8;
      bytes.push((buffer >> bits) & 0xff);
    }
  }
  return new Uint8Array(bytes);
}

async function signJwtInputWithJwk(
  signingInput: string,
  jwk: object,
): Promise<Uint8Array> {
  return signBytesWithJwk(new TextEncoder().encode(signingInput), jwk);
}

/** A sign-out status naming every host `failed` with `error`: the retire was not sent. `undefined` with no host. */
function retireNotSent(hosts: readonly string[], error: unknown): NodeSignOutStatus | undefined {
  const message = String(error).slice(0, 200);
  const notConfirmed = [...new Set(hosts.filter(Boolean))].map((host) => ({ host, reason: "failed" as const, message }));
  return notConfirmed.length ? { confirmed: [], nothingToRecord: [], notConfirmed } : undefined;
}

async function signBytesWithJwk(bytes: Uint8Array, jwk: object): Promise<Uint8Array> {
  try {
    const subtle = globalThis.crypto?.subtle;
    if (!subtle) {
      throw new Error("WebCrypto subtle API is unavailable");
    }
    const key = await subtle.importKey(
      "jwk",
      jwk as any,
      { name: "Ed25519" },
      false,
      ["sign"],
    );
    return new Uint8Array(await subtle.sign({ name: "Ed25519" }, key, bytes));
  } catch {
    const nodeCrypto = await import("node:crypto");
    const key = nodeCrypto.createPrivateKey({ key: jwk as any, format: "jwk" });
    return new Uint8Array(nodeCrypto.sign(null, Buffer.from(bytes), key));
  }
}

async function rewriteInvocationAudience(
  authorization: string,
  audience: string,
  jwk: object,
): Promise<string> {
  const [headerPart, payloadPart] = authorization.split(".");
  if (!headerPart || !payloadPart) {
    throw new Error("invalid invocation authorization");
  }
  const header = JSON.parse(new TextDecoder().decode(base64UrlDecode(headerPart)));
  const payload = JSON.parse(new TextDecoder().decode(base64UrlDecode(payloadPart)));
  payload.aud = audience;
  const signingInput = `${base64UrlEncode(
    new TextEncoder().encode(JSON.stringify(header)),
  )}.${base64UrlEncode(new TextEncoder().encode(JSON.stringify(payload)))}`;
  const signature = await signJwtInputWithJwk(signingInput, jwk);
  return `${signingInput}.${base64UrlEncode(signature)}`;
}

function authorizationHeader(headers: Record<string, string> | [string, string][]): string {
  if (Array.isArray(headers)) {
    const entry = headers.find(([name]) => name.toLowerCase() === "authorization");
    if (!entry) {
      throw new Error("network invocation did not include an Authorization header");
    }
    return entry[1];
  }
  const value = headers.Authorization ?? headers.authorization;
  if (!value) {
    throw new Error("network invocation did not include an Authorization header");
  }
  return value;
}

/**
 * High-level TinyCloud API for Node.js environments.
 *
 * Each user creates their own TinyCloudNode instance with their private key.
 * The instance manages the user's session and provides access to their space.
 */
/** @internal */
export interface NodeDefaults {
  createWasmBindings: () => IWasmBindings;
  createSigner: (privateKey: string, chainId?: number) => ISigner;
}

/**
 * A bootstrap step that COMPLETED but did so in a degraded way — e.g. a KV
 * batch write that failed ambiguously and was recovered by per-space
 * reconciliation. Structured (not prose) so callers can branch on `kind` and
 * `code` without parsing messages (TC-361).
 */
export interface BootstrapWarning {
  /** The BootstrapStep.id that degraded, e.g. "account:seed-spaces"
   *  (BootstrapStepBase.id — packages/bootstrap/src/index.ts:642-645). */
  stepId: string;
  /** What kind of degradation. Additive union; one member today. */
  kind: "batch-write-reconciled";
  /** ServiceError.code of the underlying failure that was recovered from. */
  code: string;
  /** Human-readable detail. Diagnostics only — never parse this. */
  message: string;
}

/** Durable attestation that the canonical account bootstrap ceremony completed. */
export interface BootstrapCompletionMarker {
  v: number;
  stepIds: string[];
  completedAt: string;
}

type BootstrapDecision =
  | { action: "skip" }
  | { action: "run"; mode: "fresh" | "repair" };

/** Index failures are diagnostic only: never hand a transport error to logging. */
function accountIndexWarningDiagnostic(error: unknown): { status?: number; code?: string } {
  const diagnostic: { status?: number; code?: string } = {};
  let current = error;
  for (let depth = 0; depth < 8 && current !== null && typeof current === "object"; depth += 1) {
    const record = current as Record<string, unknown>;
    if (diagnostic.status === undefined) {
      if (typeof record.status === "number" && Number.isFinite(record.status)) {
        diagnostic.status = record.status;
      } else if (typeof record.statusCode === "number" && Number.isFinite(record.statusCode)) {
        diagnostic.status = record.statusCode;
      } else {
        const meta = record.meta;
        if (meta !== null && typeof meta === "object") {
          const status = (meta as Record<string, unknown>).status;
          if (typeof status === "number" && Number.isFinite(status)) diagnostic.status = status;
        }
      }
    }
    if (diagnostic.code === undefined && typeof record.code === "string" &&
      /^[A-Z][A-Z0-9_]*$/.test(record.code)) {
      diagnostic.code = record.code;
    }
    if (diagnostic.status !== undefined && diagnostic.code !== undefined) break;
    current = record.cause;
  }
  return diagnostic;
}

function replicaRestoreRefusal(error: unknown): ReplicaGateReason {
  if (error !== null && typeof error === "object" && "code" in error && error.code === "REPLICA_GATED" && "gate" in error) {
    switch (error.gate) {
      case "not_established":
      case "stamp_stale":
      case "principal_mismatch":
      case "purge_pending":
      case "logout_pending":
      case "gate_unavailable":
      case "wallet_provider_required":
        return error.gate;
    }
  }
  return "gate_unavailable";
}

/**
 * The node's busy or timeout answer, which the SDK has already retried (under
 * its retry policy, honouring the node's Retry-After) by the time it reaches a
 * caller. Read from the error or the error it wraps.
 */
function isSdkRetriedNodeAnswer(error: unknown): boolean {
  let current = error;
  for (let depth = 0; depth < 4 && typeof current === "object" && current !== null; depth += 1) {
    const code = Reflect.get(current, "code");
    if (code === ErrorCodes.NODE_BUSY || code === ErrorCodes.REQUEST_TIMEOUT) return true;
    current = Reflect.get(current, "cause");
  }
  return false;
}

export class TinyCloudNode {
  /** @internal Registered by importing @tinycloud/node-sdk (not /core) */
  private static nodeDefaults?: NodeDefaults;

  /** @internal Register Node.js-specific defaults (NodeWasmBindings, PrivateKeySigner) */
  static registerNodeDefaults(defaults: NodeDefaults): void {
    TinyCloudNode.nodeDefaults = defaults;
  }

  private config: TinyCloudNodeConfig;
  private readonly explicitHost?: string;
  private readonly trustedNoEntryHosts: readonly string[];
  private readonly registryRefreshOwners = new Set<string>();
  private signer: ISigner | null = null;
  private auth: NodeUserAuthorization | null = null;
  /** Hosts that recently did not respond; they are tried after the others for a short while. */
  private readonly hostHealth = createHostHealthMemory();
  /** Try hosts in the order sign-in measured (fastest verified first), recently unresponsive hosts last. */
  private readonly orderDestinations = (targets: readonly ResourceDestination[]): ResourceDestination[] =>
    orderResourceDestinations(targets, this.auth?.hosts ?? [], this.hostHealth);
  private readonly observeDestination = (target: ResourceDestination, responded: boolean): void => {
    if (responded) this.hostHealth.markReachable(target.url);
    else this.hostHealth.markUnreachable(target.url);
  };
  private readonly consumedOpenKeyPendings = new WeakSet<PreparedOpenKeyAuthorization>();
  private tc: TinyCloud | null = null;
  private _address?: string;
  private _chainId: number = 1;
  private wasmBindings: IWasmBindings;
  private sessionManager: ISessionManager;
  private _serviceGraph!: ServiceGraphLifetime;
  /** The node-verified renewed end recorded by {@link restoreSessionWithRenewal}, for the service graph it restored. */
  private renewedSessionEnd?: { graph: ServiceGraphLifetime; end: Date };
  private readonly _requestLog?: RequestLog;
  private _serviceContext?: ServiceContext;
  private _kv?: KVService;
  private readonly replicationRuntime?: Promise<ReplicationRuntime>;
  private replicationRuntimeInstance?: ReplicationRuntime;
  private replicationDelegateSession?: Pick<TinyCloudSession, "delegationHeader" | "delegationCid" | "spaceId" | "verificationMethod" | "jwk">;
  private replicationScopeError?: string;
  private replicaRestoreGate?: ReplicaGateReason;
  private startRestoredReplica?: () => Promise<void>;
  private replicaSessionPrincipal?: string;
  private replicaSessionStamp?: ReplicaSessionStamp;
  private readonly replicaPurgeFailedHandlers = new Set<(event: ReplicaPurgeFailedEvent) => void>();
  /** Mints the replica session stamp on each fresh sign-in (TC-858 §4.1). Undefined when replication is off. */
  private readonly establishReplicaStamp = async (session: TinyCloudSession) => {
    const replication = this.config.replication;
    if (!replication?.enabled) return undefined;
    const epoch = this.sessionEpoch;
    const attempt = this.latestSessionAttempt;
    try {
      const { verifiedOwnerConsentAnchor, establishReplicaSessionStamp } =
        await getNodeReplicationLoaders().authority();
      if (epoch !== this.sessionEpoch || attempt !== this.latestSessionAttempt) return undefined;
      const anchor = verifiedOwnerConsentAnchor(session, this.wasmBindings, exactVerifiedRecap);
      if (anchor === null) {
        throw Object.assign(new Error("Replica sign-in requires a verified finite owner SIWE and exact-space KV get+sync."), {
          code: "REPLICA_GATED" as const,
          gate: "not_established" as const,
        });
      }
      const stamp = await establishReplicaSessionStamp(
        replication.storage, pkhDid(session.address, session.chainId), anchor,
      );
      if (epoch !== this.sessionEpoch || attempt !== this.latestSessionAttempt) return undefined;
      this.replicaSessionStamp = stamp;
      return stamp;
    } catch (error) {
      // A refused local replica must not cancel the independently verified network sign-in.
      if (epoch === this.sessionEpoch && attempt === this.latestSessionAttempt) {
        this.replicaRestoreGate = replicaRestoreRefusal(error);
      }
      return undefined;
    }
  };
  private readonly replicationControl?: ReplicationControl;
  private _sql?: SQLService;
  private _duckdb?: DuckDbService;
  private _hooks?: HooksService;
  private _vault?: DataVaultService;
  private _encryption?: EncryptionService;
  private _namedKeyClient?: Promise<NamedKeyClient>;
  private _keysUnavailable: string[] = [];
  private _baseVaults = new Map<string, DataVaultService>();
  private _baseSecrets = new Map<string, ISecretsService>();
  private _secrets = new Map<string, ISecretsService>();
  private _account?: AccountService;
  /** Cached public KV with proper delegation (set by ensurePublicSpace) */
  private _publicKV?: KVService;

  /** Session key ID - always available */
  private sessionKeyId: string;
  /** Session key JWK as object - always available */
  private sessionKeyJwk: object;
  /**
   * Every host the current session's delegations were posted to (shared with
   * the authorization layer, which persists it). Sign-out retires the session
   * key on each (TC-3443).
   */
  private readonly sessionHosts = new SessionHosts();

  /** Notification handler for user-facing events */
  private notificationHandler: INotificationHandler;

  // v2 services (initialized in constructor)
  private _capabilityRegistry: CapabilityKeyRegistry;
  private _keyProvider: WasmKeyProvider;
  private _sharingService: SharingService;
  // These are initialized after signIn()
  private _delegationManager?: DelegationManager;
  private _spaceService?: SpaceService;
  private runtimePermissionGrants: RuntimePermissionGrant[] = [];
  /** Every runtime-grant root signed for the session key, posted or not; sign-out sends them with the retire (TC-3443). */
  private signedSessionRoots: SessionRootProof[] = [];
  /** Bootstrap session keys sent to a host for activation; sign-out retires each with the session key (TC-3443). */
  private bootstrapSessions: TinyCloudSession[] = [];
  /**
   * Memoized `recapOperationsFromSession` result, keyed by the exact SIWE it
   * was parsed from. The primary session is stable for the life of a sign-in,
   * so this avoids re-parsing the recap on every registration.
   */
  private _recapOperationsCache?: { siwe: string; operations: RuntimePermissionOperation[] };

  /**
   * Owned space ids this sign-in has already confirmed are hosted. Consulted by
   * {@link ensureOwnedSpaceHostedById}; cleared on every {@link signIn} because
   * hosting is confirmed against the session that was active at the time.
   */
  private readonly confirmedHostedSpaceIds = new Set<string>();

  /** The primary space's hosting answer when no authorization layer holds it (a session-only restore). */
  private _restoredSpaceHosting: SpaceHosting = "unknown";

  /**
   * Owned space ids known to be hosted for the current session: the sign-in
   * activation listed them as `activated`, or this session hosted them. Unlike
   * {@link confirmedHostedSpaceIds}, nothing here is inferred from a space being
   * merely absent from `skipped`. Read by {@link ensureOwnedSpaceHosted}.
   */
  private readonly hostedOwnedSpaceIds = new Set<string>();
  /**
   * In-flight host delegations, so concurrent callers share one approval per
   * space. `waiters` counts callers still waiting; the request is cancelled
   * once every caller with a signal has aborted and none waits without one.
   */
  private readonly ownedSpaceHosts = new Map<string, {
    promise: Promise<SpaceHostResult>;
    controller: AbortController;
    waiters: number;
  }>();

  /** Serializes account-registry writes for the active node instance. */
  private accountRegistryTail: Promise<void> = Promise.resolve();
  /**
   * Hang guard for the background registry sync. It is off the sign-in path,
   * so it must outlast a slow but healthy sync (9–18 s on prod 1.20.2, TC-998).
   */
  private accountRegistryDeadlineMs = 30_000;
  private pendingAccountRegistrySync?: {
    session: TinyCloudSession;
    promise: Promise<void>;
    controller: AbortController;
  };

  /**
   * TinyCloudSession captured by {@link restoreSession} when there's no
   * auth-layer signer available (session-only mode used by OpenKey-backed
   * CLI restores, public-space replays, …). Read by
   * {@link currentTinyCloudSession} as a fallback for `auth.tinyCloudSession`.
   */
  private _restoredTcSession?: TinyCloudSession;
  private _restoredNodeFeatures?: string[];
  /** The `/info` features read by {@link nodeFeaturesAt}, by host. */
  private _nodeFeatureProbes = new Map<string, Promise<readonly string[] | undefined>>();
  private _activeServiceSession?: ServiceSession;
  /** The sign-out in progress; signIn and restoreSession wait for it. */
  private signOutInFlight?: Promise<void>;
  /** The caller's result can reject before captured cleanup releases the sign-in gate. */
  private signOutResult?: Promise<void>;
  /** The latest session-ending sign-out's node calls (TC-3443). Never rejects. */
  private sessionRetire?: Promise<NodeSignOutStatus | undefined>;
  /**
   * Incremented by every sign-out. A sign-in or restore records it when it
   * starts and does not establish its session once it has changed.
   */
  private sessionEpoch = 0;
  /**
   * Numbers sign-in and restore attempts. A cancelled attempt cleans up only
   * while it is still the latest, so it never ends a newer session.
   */
  private latestSessionAttempt = 0;

  /**
   * True when the last signIn() detected an interactive signer and skipped
   * client-side bootstrap. Apps can read this to know whether bootstrap was
   * deferred to the server (OpenKey) or requires a separate user action.
   */
  private _bootstrapSkipped = false;

  /**
   * Outcome of the last signIn()'s account-bootstrap attempt. `skipped` is
   * true when bootstrap did not complete in this invocation (interactive signer,
   * auto-bootstrap disabled, already provisioned, or a decision/provisioning
   * step failed). `already-provisioned` means the bootstrap was not run here;
   * it does not mean a prior provisioning attempt failed to complete.
   * `reason` carries the cause so apps can surface a "finish account setup"
   * call-to-action. `warnings` is
   * present when bootstrap completed, but one or more steps recovered from
   * an ambiguous failure (e.g. a KV batch write reconciled via per-space
   * fallback) — clean vs. recovered runs are otherwise byte-identical.
   */
  private _bootstrapStatus: { skipped: boolean; reason?: string; warnings?: BootstrapWarning[] } = {
    skipped: false,
  };

  /** Whether the last signIn() skipped client-side bootstrap because the
   * signer is interactive (browser wallet / EIP-1193 provider). */
  get bootstrapSkipped(): boolean {
    return this._bootstrapSkipped;
  }

  /** Outcome of the last signIn()'s account-bootstrap attempt. */
  get bootstrapStatus(): { skipped: boolean; reason?: string; warnings?: BootstrapWarning[] } {
    return this._bootstrapStatus;
  }

  /**
   * True while the session stands on the hosted-owner proof (TC-4082): the registry had no record for the owner and
   * the default node showed it hosts their own space. The owner may use this app, but has no account record yet;
   * an app may offer them setup. A registered owner's session, or no session, is false.
   */
  get accountSetupPending(): boolean {
    return this.auth?.activeHostedOwnerProof()?.status === "proven";
  }

  private _freshEncryptionNetworkCreated = false;

  /** Whether the last sign-in's fresh account bootstrap created its encryption network. */
  get freshEncryptionNetworkCreated(): boolean {
    return this._freshEncryptionNetworkCreated;
  }

  /**
   * Turns every service's storage rejections into one `storage.full` event,
   * and remembers whose storage is full so sign-in and listing skip their
   * best-effort writes. Lives as long as this instance, across sign-ins.
   */
  private readonly storageFull = new StorageFullMonitor(
    (spaceId) => spaceOwnerKey(spaceId) ?? spaceId,
    () => this.currentStorageOwner(),
  );

  /**
   * Subscribe to `storage.full`. It fires on the first write any service had
   * rejected because the owner's TinyCloud storage is full
   * (`STORAGE_QUOTA_EXCEEDED` or `STORAGE_LIMIT_REACHED`), so an app can show
   * one read-only banner. Reads keep working. For the signed-in account's own
   * storage it fires once per episode: the episode ends only when a write to
   * that storage succeeds, or on sign-out. A `storage.status()` read does not
   * end it. A rejection on another owner's delegated space fires once per
   * owner, until that owner's `storage.status()` reports space again. Returns
   * the unsubscribe function.
   */
  on(event: "storage.full", handler: (event: StorageFullEvent) => void): () => void;
  /**
   * Subscribe to `replica.purge.failed`. It fires when the browser local copy could not be erased
   * after the bounded retries (sign-out, account switch or `purgeLocalCopy()`). The event carries the
   * typed gate reason and `retryNow`; the SDK retries again on the next load. Returns the unsubscribe function.
   */
  on(event: "replica.purge.failed", handler: (event: ReplicaPurgeFailedEvent) => void): () => void;
  on(
    event: "storage.full" | "replica.purge.failed",
    handler: ((event: StorageFullEvent) => void) | ((event: ReplicaPurgeFailedEvent) => void),
  ): () => void {
    if (event === "replica.purge.failed") {
      const listener = handler as (event: ReplicaPurgeFailedEvent) => void;
      this.replicaPurgeFailedHandlers.add(listener);
      return () => { this.replicaPurgeFailedHandlers.delete(listener); };
    }
    if (event !== "storage.full") {
      throw new Error(`Unknown TinyCloud event: ${String(event)}`);
    }
    return this.storageFull.on(handler as (event: StorageFullEvent) => void);
  }

  /**
   * Storage episode state for the UI mount. @internal
   *
   * `current()` returns the own-storage rejection that started the episode, or
   * undefined. `subscribe` calls its listener when the own episode starts or
   * ends; read `current()` inside it. `subscribeDelegated` calls its listener
   * once per delegated owner found full, until that owner is cleared.
   */
  get storageEpisode(): {
    current(): StorageFullEvent | undefined;
    subscribe(listener: () => void): () => void;
    subscribeDelegated(listener: () => void): () => void;
  } {
    return {
      current: () => this.storageFull.rejection,
      subscribe: (listener) => this.storageFull.onEpisode(listener),
      subscribeDelegated: (listener) => this.storageFull.onDelegated(listener),
    };
  }

  /** Owner key of the account the current session's own storage belongs to. */
  private currentStorageOwner(): string | undefined {
    return spaceOwnerKey(this._serviceContext?.session?.spaceId ?? this.currentTinyCloudSession()?.spaceId);
  }

  /**
   * True once a write to the signed-in account's own storage was rejected.
   * A rejection on another owner's space (a delegated space) does not stop
   * this account's read-path maintenance writes.
   */
  private get ownStorageFull(): boolean {
    return this.storageFull.isFullFor(this._serviceContext?.session?.spaceId ?? this.currentTinyCloudSession()?.spaceId);
  }

  /**
   * The owner's TinyCloud storage. `storage.status()` reads usage and plan
   * from the node (`tinycloud.space/info`) and returns
   * `{ usedBytes, limitBytes, account, plan, state, manageUrl }`, where
   * `state` is `ok`, `nearly_full` (≥ 90%) or `full`, taken from the account
   * totals when the node has them. Needs `tinycloud.space/info` on the space,
   * from the session's recap or an installed runtime delegation; default
   * sessions do not request it yet. When that grant cannot be confirmed
   * locally (including restored sessions without a parseable recap), this
   * returns `PERMISSION_DENIED` and sends nothing. A node 401/403 after a
   * confirmed grant (e.g. an expired session) stays `AUTH_UNAUTHORIZED`.
   */
  get storage(): IStorageService {
    return {
      status: (options) => this.readStorageStatus(options),
    };
  }

  private async readStorageStatus(options?: StorageStatusOptions): Promise<Result<StorageStatus>> {
    const session = this._serviceContext?.session;
    if (!this._serviceContext || !session) {
      return err(serviceError(ErrorCodes.AUTH_REQUIRED, "Not signed in. Call signIn() first.", "storage"));
    }
    const spaceId = options?.space === undefined
      ? session.spaceId
      : options.space.startsWith("tinycloud:") ? options.space : this.ownedSpaceId(options.space);
    const action = "tinycloud.space/info";

    // Fail closed: without a grant we can confirm, the request would only earn
    // a 401. The primary recap and installed runtime delegations both count.
    if (!this.findGrantForOperation({ spaceId, service: "space", path: "", action })) {
      return err(serviceError(
        ErrorCodes.PERMISSION_DENIED,
        `Reading storage status needs ${action} on ${spaceId}, which this session was not granted.`,
        "storage",
        { meta: { requiredAction: action, resource: spaceId } },
      ));
    }

    try {
      const headers = this._serviceContext.invoke({ ...session, spaceId }, "space", "", action);
      const response = await this._serviceContext.fetch(`${this._serviceContext.hosts[0]}/invoke`, {
        method: "POST",
        headers,
        body: "{}",
      });
      const text = await response.text();
      if (!response.ok) {
        const unauthorized = response.status === 401 || response.status === 403;
        return err(serviceError(
          unauthorized ? ErrorCodes.AUTH_UNAUTHORIZED : ErrorCodes.NETWORK_ERROR,
          `Failed to read storage status: ${response.status} - ${text.slice(0, 300)}`,
          "storage",
          { meta: { status: response.status, ...(unauthorized ? { requiredAction: action, resource: spaceId } : {}) } },
        ));
      }
      let body: unknown;
      try {
        body = JSON.parse(text);
      } catch {
        body = undefined;
      }
      const status = parseStorageStatus(body);
      if (!status) {
        return err(serviceError(
          ErrorCodes.STORAGE_STATUS_UNAVAILABLE,
          "This TinyCloud node does not report storage usage yet.",
          "storage",
          { meta: { status: response.status } },
        ));
      }
      // Room again on this space's owner: best-effort writes resume there. The
      // storage.full episode is not ended here; only a successful write ends it.
      if (status.state !== "full") {
        this.storageFull.clearFor(spaceId);
        // A rejection whose space was unknown counted against the signed-in account.
        if (spaceOwnerKey(spaceId) === this.currentStorageOwner()) this.storageFull.clearFor(undefined);
      }
      return ok(status);
    } catch (error) {
      return err(serviceError(
        ErrorCodes.NETWORK_ERROR,
        `Failed to read storage status: ${error instanceof Error ? error.message : String(error)}`,
        "storage",
        { cause: error instanceof Error ? error : undefined },
      ));
    }
  }

  /**
   * Whether the TinyCloud node hosts the primary space (the default) or a named
   * or full-id space: `"hosted"`, `"not-hosted"`, or `"unknown"` when the node
   * cannot say.
   *
   * Sends one authorized read the session already holds on that space (a kv
   * list under a granted prefix, else kv metadata, `tinycloud.space/info`, or
   * a kv get of a key that does not exist), signed for that space. A session
   * with no such read sends nothing and answers `unknown`. A 401/403 registers
   * the session delegation with the node once and asks again once. Network
   * failures, 5xx and a 5 s timeout answer `unknown`; this never throws.
   *
   * `hosted` is remembered for the session and `not-hosted` never is. The
   * answer for the primary space is also what {@link spaceHosting} reports; a
   * `unknown` answer leaves the previous one in place.
   */
  async checkSpaceHosting(space?: string): Promise<SpaceHosting> {
    try {
      return await this.probeSpaceHosting(space);
    } catch {
      return "unknown";
    }
  }
  /** Run the existing primary-space creation flow for the restored session. */
  async ensurePrimarySpaceHosted(hosting: SpaceHosting): Promise<void> {
    const graph = this._serviceGraph;
    const epoch = this.sessionEpoch;
    graph.assertActive();
    this.assertSessionEpoch(epoch, "Space hosting");
    const auth = this.auth;
    if (!auth || !this.session) return;
    await auth.ensurePrimarySpaceHosted(hosting, graph.signal);
    graph.assertActive();
    this.assertSessionEpoch(epoch, "Space hosting");
  }


  /**
   * The node's last answer for the primary space: recorded at sign-in from the
   * activation, or by {@link checkSpaceHosting}. `unknown` after a restore until
   * something asks.
   */
  get spaceHosting(): SpaceHosting {
    return this.auth ? this.auth.spaceHosting : this._restoredSpaceHosting;
  }

  private hostedOwnerRestore?: { epoch: number; result: Promise<boolean> };

  /** One strict read per session epoch for a restored owner with no registry record. No `/delegate`, no retry. */
  private restoreHostedOwnerProof(): Promise<boolean> {
    // A sign-in since then may have proven this session: the cached answer belongs to the epoch, the proof to the session.
    if (this.auth?.activeHostedOwnerProof()?.status === "proven") return Promise.resolve(true);
    const attempt = this.hostedOwnerRestore;
    if (attempt?.epoch === this.sessionEpoch) return attempt.result;
    const auth = this.auth;
    const candidate = auth?.restoredHostedOwnerCandidate();
    if (!auth || !candidate) return Promise.resolve(false);
    const epoch = this.sessionEpoch;
    const result = (async () => {
      const outcome = await this.readHostedOwner(candidate.host, candidate.spaceId, false);
      // A session replaced while the read was in flight owns no answer; a read that did not answer is asked again later.
      if (epoch !== this.sessionEpoch || this.auth !== auth) return false;
      if (outcome === "unreachable" && this.hostedOwnerRestore?.epoch === epoch) this.hostedOwnerRestore = undefined;
      if (outcome === "refused") {
        // The refused session is not kept: only its own stored record goes, and never a newer sign-in's (compared by signature).
        await auth.discardRefusedRestoredSession(candidate).catch(() => undefined);
        return false;
      }
      if (outcome !== "positive") return false;
      auth.adoptRestoredHostedOwnerProof(candidate);
      return true;
    })();
    this.hostedOwnerRestore = { epoch, result };
    return result;
  }

  /**
   * The one signed read a hosted-owner proof rests on (TC-4082): the read the session's own recap already holds, sent to
   * the pinned host with a transport that does not route by resource.
   */
  private async readHostedOwner(host: string, spaceId: string, signedRequest: boolean): Promise<"positive" | "refused" | "unreachable" | "no-read"> {
    const session = this._serviceContext?.session;
    const primary = this.currentTinyCloudSession();
    if (!session || !primary) return "no-read";
    const graph = this._serviceGraph;
    // Not a static import on purpose: web-sdk's root size budget has no room for the proof, so bundlers ship it as its own file.
    const { assessHostedOwnerRecap, selectHostedOwnerRead, readHostedOwnerSpace } = await import("./space-hosting.js");
    // A fresh sign-in checks everything the signer actually signed; a restore only picks the read it already holds.
    const operations = this.recapOperationsFromSession(primary);
    const read = signedRequest ? assessHostedOwnerRecap(operations, spaceId) : selectHostedOwnerRead(operations, spaceId);
    if (!read) return "no-read";
    return readHostedOwnerSpace({
      spaceId,
      host,
      read,
      fetch: globalThis.fetch.bind(globalThis),
      sign: (entries) => {
        graph.assertActive();
        return graph.invokeAny({ ...session, spaceId }, entries);
      },
    });
  }

  /** A pending proof is confirmed by that read, or the sign-in is refused; nothing past this point runs for a failed proof. */
  private async confirmHostedOwnerProof(epoch: number): Promise<void> {
    const auth = this.auth;
    const proof = auth?.hostedOwnerProof;
    if (!auth || proof?.status !== "pending") return;
    const outcome = await this.readHostedOwner(proof.host, proof.spaceId, true);
    this.assertSessionEpoch(epoch, "Sign-in");
    if (outcome === "positive") {
      if (!auth.markHostedOwnerProven(proof)) throw new Error("Sign-in was replaced before the hosted-space check finished.");
      return;
    }
    auth.failHostedOwnerProof(proof, true);
    throw outcome === "refused" || outcome === "no-read"
      ? hostedOwnerProofRefusal()
      : new NodeNotRespondingError([proof.host], new Error("The hosted-space check did not answer."));
  }

  private async probeSpaceHosting(space: string | undefined): Promise<SpaceHosting> {
    const context = this._serviceContext;
    const session = context?.session;
    const host = context?.hosts[0];
    if (!context || !session || !host) {
      return "unknown";
    }
    const spaceId = space === undefined
      ? session.spaceId
      : space.startsWith("tinycloud:") ? space : this.ownedSpaceId(space);
    const graph = this._serviceGraph;
    const epoch = this.sessionEpoch;
    // A probe belongs to the session it started under (the same guards sign-in and restore use): once that
    // session's graph retires or another session is installed, it neither signs, registers nor reports anything.
    const assertCurrent = () => {
      graph.assertActive();
      if (epoch !== this.sessionEpoch || graph !== this._serviceGraph || this._serviceContext !== context) {
        throw new Error("The session changed during the hosting check.");
      }
    };
    // Not a static import on purpose: web-sdk's root size budget has no room for the probe, so bundlers ship it as its own file.
    const { askSpaceHosting } = await import("./space-hosting.js");
    assertCurrent();
    this.pruneExpiredRuntimePermissionGrants();
    // The recap counts even when sign-in dropped it from the runtime grants because the node had not hosted the
    // space yet: that is the read that says when it has.
    const primary = this.currentTinyCloudSession();
    const answer = await askSpaceHosting({
      spaceId,
      operations: [
        ...this.runtimePermissionGrants.flatMap((grant) => grant.operations),
        ...(primary ? this.recapOperationsFromSession(primary) : []),
      ],
      covers: (granted, requested) => this.operationCovers(granted, requested),
      scope: context,
      host,
      fetch: unrecordedFetchOf(context),
      sign: (entries) => {
        assertCurrent();
        return graph.invokeAny({ ...session, spaceId }, entries);
      },
      // A session saved but never registered on this node is refused: it registers once.
      activate: (signal) => {
        assertCurrent();
        // node-floor-ok: Node 20.3+; floor raise tracked in TC-4280
        const activationSignal = AbortSignal.any([signal, graph.signal]);
        if (primary && primary.delegationCid === session.delegationCid) {
          return this.activateSignedSession(primary, primary.siwe, activationSignal, true);
        }
        return this.activateResourceSession(session.delegationHeader, [spaceId], activationSignal);
      },
    });
    // A session replaced while the read was in flight owns neither answer.
    assertCurrent();
    if (answer !== "unknown" && this.spaceIdsEqual(spaceId, session.spaceId)) {
      if (this.auth) this.auth.noteSpaceHosting(answer);
      else this._restoredSpaceHosting = answer;
    }
    return answer;
  }

  private get nodeFeatures(): string[] {
    return this.auth?.nodeFeatures ?? this._restoredNodeFeatures ?? [];
  }

  private get replicationNodeFeatures(): readonly string[] | undefined {
    if (this.auth) return this.auth.nodeFeaturesKnown ? this.auth.nodeFeatures : undefined;
    return this._restoredNodeFeatures;
  }

  /**
   * Whether the node lists `encryption-named-keys-v1`. A secrets `put` seals to the secret's own key,
   * so on a node without it the put is refused before anything is asked or written.
   *
   * A sign-in knows the answer. A restored session (the CLI's) does not, so its host's `/info` is read
   * once, with no credentials. `undefined` when the node cannot be asked: the put then fails closed (`NAMED_KEYS_CHECK_FAILED`,
   * retryable), because a put on a node without named keys would ask the wallet to sign before the node refuses it.
   */
  async namedKeysSupported(): Promise<boolean | undefined> {
    return (await this.sessionNodeFeatures())?.includes("encryption-named-keys-v1");
  }

  /**
   * The features the session's node lists: what a sign-in learned, or for a restored session its host's `/info`.
   * `undefined` when the node cannot be asked.
   */
  private async sessionNodeFeatures(): Promise<readonly string[] | undefined> {
    const host = this.config.host;
    return this.replicationNodeFeatures ?? (host === undefined ? undefined : await this.nodeFeaturesAt(host));
  }

  /** The features `host` lists in its `/info`, read once with no credentials. `undefined` when it cannot be asked; the next call asks again. */
  private async nodeFeaturesAt(host: string): Promise<readonly string[] | undefined> {
    const probes = this._nodeFeatureProbes;
    const probe = probes.get(host) ?? checkNodeInfo(host, this.wasmBindings.protocolVersion()).then(
      ({ features }) => Array.isArray(features) ? features : undefined,
      () => undefined,
    );
    probes.set(host, probe);
    const answer = await probe;
    if (answer === undefined && probes.get(host) === probe) probes.delete(host);
    return answer;
  }

  /** Where activation sends a grant of `contents`: the nodes of its resources, at the origins activation uses. */
  private grantActivationPlan({ spaceId, abilities }: GrantContents, signal: AbortSignal): Promise<ActivationPlan> {
    const resources = new Set<string>();
    let endToEnd = false;
    for (const [service, paths] of Object.entries(abilities)) {
      for (const [path, actions] of Object.entries(paths)) {
        const network = this.isEncryptionNetworkOperation(service, path);
        resources.add(network ? path.split("/")[0]! : spaceId);
        // The URI as it is signed, so that it is read by the rule `sessionTouchesVault` applies to the signed grant.
        endToEnd ||= isVaultResourceUri(network ? path : [spaceId, service, ...(path === "" ? [] : [path])].join("/"), actions);
      }
    }
    return this.resolveActivationPlan(resources, endToEnd, signal);
  }

  /**
   * The latest default start (epoch ms) for a grant sent to `plan`: the earliest `Date` its nodes answer with, `Infinity`
   * when none can be read. `undefined`, for no start, unless every destination answers in time and lists `feature`. What
   * sign-in learned does not count, and the answer of a registered node counts only with its identity checked.
   */
  private async latestDefaultStartMs(feature: string, plan: ActivationPlan, signal: AbortSignal): Promise<number | undefined> {
    if (plan.identityConflict || plan.readOnlyMember) return undefined;
    // node-floor-ok: Node 20.3+; floor raise tracked in TC-4280
    const inTime = AbortSignal.any([signal, AbortSignal.timeout(DEFAULT_START_ANSWER_MS)]);
    let latest = Infinity;
    const ask = async (url: string, init?: RequestInit): Promise<Response> => {
      const response = await globalThis.fetch(url, { ...init, signal: init?.signal ? AbortSignal.any([inTime, init.signal]) : inTime });
      const date = Date.parse(response.headers.get("Date") ?? "");
      if (date < latest) latest = date;
      return response;
    };
    try {
      const answers = await Promise.all(plan.targets.map(async ({ destination }) => {
        const node = destination.nodeDid === undefined
          ? await this.unregisteredNodeInfo(destination.url, ask)
          : await verifyResourceDestination(destination, ask);
        return node?.mode !== "read-only" && Array.isArray(node?.features) && node.features.includes(feature);
      }));
      return answers.every(Boolean) ? latest : undefined;
    } catch {
      return undefined;
    }
  }

  /** The `/info` of a node without a registered identity, from exactly `url`. `undefined` when this SDK cannot use the node. */
  private async unregisteredNodeInfo(
    url: string,
    ask: (url: string, init?: RequestInit) => Promise<Response>,
  ): Promise<{ features?: unknown; mode?: unknown } | undefined> {
    const response = await ask(`${url}/info`, { redirect: "error" });
    const info = response.ok ? await response.json() as { protocol?: unknown; features?: unknown; mode?: unknown } | null : null;
    return info?.protocol === this.wasmBindings.protocolVersion() ? info : undefined;
  }

  /** SIWE domain — uses config override or defaults to app.tinycloud.xyz */
  private get siweDomain(): string {
    return this.config.domain ?? 'app.tinycloud.xyz';
  }

  private readonly invokeWithRuntimePermissions: InvokeFunction = this.invokeSelecting([]);

  /** An invoke that signs with the covering grant among the runtime grants and `grants`, else with the caller's session. */
  private invokeSelecting(grants: readonly RuntimePermissionGrant[], fallback?: DelegationFallback): InvokeFunction {
    return (session, service, path, action, facts) => {
      const operation = { spaceId: session.spaceId, service: this.invocationServiceName(service), path, action };
      const grant = this.findGrantForOperation(operation, { grants });
      const signed = this.mintSelectedInvocation(session, service, operation, facts, grant);
      if (!fallback || grant?.provenance !== "delegated" || (operation.service !== "sql" && operation.service !== "hooks")) return signed;
      return fallback.track(signed, grant.delegation.cid, () => {
        const next = this.findGrantForOperation(operation, { grants });
        return next?.provenance === "delegated" && next.delegation.cid !== grant.delegation.cid
          ? this.mintSelectedInvocation(session, service, operation, facts, next) : undefined;
      });
    };
  }

  private mintSelectedInvocation(
    session: ServiceSession, service: string, operation: RuntimePermissionOperation, facts: Parameters<InvokeFunction>[4],
    grant: RuntimePermissionGrant | undefined,
  ) {
    const { path, action } = operation;
    const caveats = grant?.operations.find(candidate => this.operationCovers(candidate, operation))?.caveats;
    const invocationSession = !grant || grant.provenance === "primary" ? session : this.grantSessionForSpace(grant, session.spaceId);
    // The single-capability binding cannot carry caveats.
    if (caveats?.length) {
      if (!this.wasmBindings.invokeAny) throw new Error("WASM binding does not support caveat-preserving invocation");
      return this.wasmBindings.invokeAny(invocationSession, [{
        spaceId: invocationSession.spaceId, service, path, action, caveats: cloneRecapCaveats(caveats),
      }], facts);
    }
    return this.wasmBindings.invoke(invocationSession, service, path, action, facts);
  }

  /**
   * The session (key, issuer, proof) that signs an invokeAny call for `entries`:
   * the explicit revocation authority, else the covering non-primary grant
   * among the runtime grants and `grants`, else the caller's session.
   * Everything that re-signs the resulting invocation must use this session's key.
   */
  private selectInvokeAnySession(
    session: ServiceSession,
    entries: Parameters<InvokeAnyFunction>[1],
    grants: readonly RuntimePermissionGrant[] = [],
  ): { session: ServiceSession; grant: RuntimePermissionGrant | undefined } {
    const routedEntries = entries as Array<typeof entries[number] & {
      revokeAuthorityCid?: string;
    }>;
    const operations = routedEntries.flatMap((entry) => {
      const operation = this.operationFromInvokeAnyEntry(entry);
      return operation ? [operation] : [];
    });
    const authorityCid = routedEntries.length === 1
      ? routedEntries[0]?.revokeAuthorityCid
      : undefined;
    const explicitGrant = authorityCid === undefined
      ? undefined
      : this.runtimePermissionGrants.find((grant) => grant.delegation.cid === authorityCid);
    if (authorityCid !== undefined && !explicitGrant) {
      throw new Error(`Explicit revocation authority ${authorityCid} is not installed.`);
    }
    const grant = explicitGrant ?? this.findGrantForOperations(operations, { grants });
    const invocationSession = explicitGrant
      ? explicitGrant.session
      : !grant || grant.provenance === "primary" ? session : grant.session;
    return { session: invocationSession, grant };
  }

  private readonly invokeAnyWithRuntimePermissions: InvokeAnyFunction = this.invokeAnySelecting([]);

  /** The invokeAny counterpart of {@link invokeSelecting}. */
  private invokeAnySelecting(grants: readonly RuntimePermissionGrant[], fallback?: DelegationFallback): InvokeAnyFunction {
    return (session, entries, facts) => {
      if (!this.wasmBindings.invokeAny) {
        throw new Error("WASM binding does not support invokeAny");
      }
      const routedEntries = entries as Array<typeof entries[number] & {
        revokeAuthorityCid?: string;
      }>;
      const selected = this.selectInvokeAnySession(session, entries, grants);
      const signed = this.mintSelectedInvocationAny(selected, routedEntries, facts);
      const { grant } = selected;
      if (!fallback || grant?.provenance !== "delegated" || !routedEntries.every(({ service, revokeAuthorityCid }) =>
        revokeAuthorityCid === undefined && ["sql", "hooks"].includes(this.invocationServiceName(service)))) return signed;
      return fallback.track(signed, grant.delegation.cid, () => {
        const next = this.selectInvokeAnySession(session, entries, grants);
        return next.grant?.provenance === "delegated" && next.grant.delegation.cid !== grant.delegation.cid
          ? this.mintSelectedInvocationAny(next, routedEntries, facts) : undefined;
      });
    };
  }

  private mintSelectedInvocationAny(
    { session, grant }: { session: ServiceSession; grant: RuntimePermissionGrant | undefined },
    routedEntries: Array<Parameters<InvokeAnyFunction>[1][number] & { revokeAuthorityCid?: string }>,
    facts: Parameters<InvokeAnyFunction>[2],
  ) {
    const caveatPreservingEntries = routedEntries.map(({ revokeAuthorityCid: _cid, ...entry }) => {
      const requested = this.operationFromInvokeAnyEntry(entry);
      const granted = grant && requested && grant.operations.find(candidate => this.operationCovers(candidate, requested));
      if (!granted?.caveats?.length) return entry;
      if (entry.caveats !== undefined && !recapCaveatsEqual(entry.caveats, granted.caveats)) {
        throw new Error("Invocation caveats do not match signed ReCap authority.");
      }
      return { ...entry, caveats: cloneRecapCaveats(granted.caveats) };
    });
    return this.wasmBindings.invokeAny!(session, caveatPreservingEntries, facts);
  }

  /**
   * Create a new TinyCloudNode instance.
   *
   * All configuration is optional. Without a privateKey, the instance operates
   * in "session-only" mode where it can receive delegations but cannot create
   * its own space via signIn().
   *
   * @param config - Configuration options (all optional)
   *
   * @example
   * ```typescript
   * // Session-only mode - can receive delegations
   * const bob = new TinyCloudNode();
   * console.log(bob.did); // did:key:z6Mk... - available immediately
   *
   * // Wallet mode - can create own space
   * const alice = new TinyCloudNode({
   *   privateKey: process.env.ALICE_PRIVATE_KEY,
   *   prefix: "myapp",
   * });
   * await alice.signIn();
   * ```
   */
  constructor(config: TinyCloudNodeConfig = {}) {
    // An enabled client must validate before scheduling any runtime work. The
    // loader is registered synchronously; disabled clients do not load replica policy.
    if (config.replication?.enabled) getNodeReplicationLoaders().validateConfig(config.replication);
    this.explicitHost = config.host;
    this.trustedNoEntryHosts = config.host ? [config.host] : [];

    // Store config with default host
    this.config = {
      ...config,
      host: config.host ?? DEFAULT_HOST,
      registryPolicy: "fail-closed",
      // One store for every authorization this client creates.
      registrySequenceStore:
        config.registrySequenceStore ?? createInMemoryRegistrySequenceStore(),
      registryCacheStore: config.registryCacheStore ?? createInMemoryRegistryCacheStore(),
    };
    if (this.config.replication?.enabled) {
      const runtime = getNodeReplicationLoaders()
        .runtime()
        .then(({ ReplicationRuntime }) => {
          const instance = new ReplicationRuntime(this.config.replication!);
          this.replicationRuntimeInstance = instance;
          return instance;
        });
      this.replicationRuntime = runtime;
      this.replicationControl = {
        status: async () => {
          await this.prepareRestoredReplica();
          const gate = this.replicaRestoreGate;
          if (gate) return this.config.replication!.prefixes.map((prefix) => ({
            prefix,
            state: "gated" as const,
            gate,
            errorCode: "REPLICA_GATED",
            pending: { inFlight: 0, committed: 0, ambiguous: 0 },
            pinned: [],
            lagMs: null,
          }));
          const status = await runtime.then((ready) => ready.control.status());
          const scopeError = this.replicationScopeError;
          if (!scopeError) return status;
          return this.config.replication!.prefixes.map((prefix) => ({
            prefix,
            state: "unavailable" as const,
            lastError: {
              at: new Date().toISOString(),
              code: "SESSION_SCOPE_MISMATCH",
              message: scopeError,
            },
            pending: { inFlight: 0, committed: 0, ambiguous: 0 },
            pinned: [],
            lagMs: null,
          }));
        },
        sync: async (input) => {
          await this.prepareRestoredReplica();
          if (this.replicaRestoreGate) {
            throw Object.assign(new Error("Replica restore is gated."), {
              code: "REPLICA_GATED" as const,
              gate: this.replicaRestoreGate,
            });
          }
          return (await runtime).control.sync(input);
        },
        purge: (input) => {
          const start = this.startRestoredReplica;
          if (start) return this.prepareRestoredReplica().then(() => runtime).then((ready) => ready.control.purge(input));
          const instance = this.replicationRuntimeInstance;
          return instance
            ? instance.control.purge(input)
            : runtime.then((ready) => ready.control.purge(input));
        },
        clearPending: async () => {
          await this.prepareRestoredReplica();
          return (await runtime).control.clearPending();
        },
        purgeLocalCopy: async () =>
          (await this.eraseReplicaLocalCopy("purge_local_copy"))?.purge ?? { ok: false as const, retryNow: false },
        close: async () => {
          this.startRestoredReplica = undefined;
          return (await runtime).control.close();
        },
      };
    }

    // Initialize WASM bindings (uses registered Node defaults if not provided)
    if (config.wasmBindings) {
      this.wasmBindings = config.wasmBindings;
    } else if (TinyCloudNode.nodeDefaults) {
      this.wasmBindings = TinyCloudNode.nodeDefaults.createWasmBindings();
    } else {
      throw new Error(
        "wasmBindings must be provided in config. " +
        "Import from '@tinycloud/node-sdk' (not '/core') for automatic Node.js defaults."
      );
    }

    // Always create session manager and session key immediately
    const sessionKey = createDefaultSessionKey(this.wasmBindings);
    this.sessionManager = sessionKey.manager;
    this.sessionKeyId = sessionKey.keyId;
    this.sessionKeyJwk = sessionKey.jwk;

    this._requestLog = config.requestLog === true ? new RequestLog() : undefined;
    this._serviceGraph = this.createServiceGraphLifetime();

    // Initialize capability registry for all users (needed for tracking received delegations)
    this._capabilityRegistry = new CapabilityKeyRegistry();

    // Initialize KeyProvider for SharingService
    this._keyProvider = new WasmKeyProvider({
      sessionManager: this.sessionManager,
    });

    // Initialize notification handler
    this.notificationHandler = config.notificationHandler ?? new SilentNotificationHandler();

    this._sharingService = this.createReceiveOnlySharing();

    // Set up wallet/auth if signer or privateKey is provided
    if (config.signer) {
      this.signer = config.signer;
      this.setupAuth(config);
    } else if (config.privateKey) {
      if (!TinyCloudNode.nodeDefaults) {
        throw new Error(
          "privateKey requires PrivateKeySigner. Either provide a signer in config, " +
          "or import from '@tinycloud/node-sdk' (not '/core') for automatic Node.js defaults."
        );
      }
      this.signer = TinyCloudNode.nodeDefaults.createSigner(config.privateKey, this._chainId);
      this.setupAuth(config);
    }
  }

  /**
   * SharingService for receive-only access (no session required), bound to the
   * current service graph. This lets session-only users receive sharing links
   * without signIn(); full capabilities (generate) are added after signIn().
   */
  private createReceiveOnlySharing(): SharingService {
    const receiveOnlyGraph = this._serviceGraph;
    return new SharingService({
      createPlacement: this.config.sharePlacementSigner || this.config.privateKey
        ? share => this.createPlacementForShare(receiveOnlyGraph, share) : undefined,
      receivedPlacementTransport: share => this.transportForPlacedShare(receiveOnlyGraph, share),
      receivedHostHintTransport: host => this.transportForShareHost(receiveOnlyGraph, host),
      hosts: [this.config.host!],
      // session: undefined - not needed for receive()
      invoke: receiveOnlyGraph.invoke,
      fetch: receiveOnlyGraph.fetch,
      resourceTransport: this.createResourceTransport(receiveOnlyGraph),
      assertActive: () => receiveOnlyGraph.assertActive(),
      keyProvider: this._keyProvider,
      registry: this._capabilityRegistry,
      createDelegationWasm: (params) => this.createDelegationWrapper(params),
      computeCid: (data, codec) => {
        if (!this.wasmBindings.computeCid) throw new Error("computeCid is unavailable");
        return this.wasmBindings.computeCid(data, codec);
      },
      createKVService: (config) => {
        // Use pathPrefix as the KV service prefix for sharing links
        // Strip trailing slash to match DelegatedAccess behavior
        const prefix = config.pathPrefix?.replace(/\/$/, '');
        const kvService = new KVService({ prefix });
        // Create a new service context for the KV service
        const kvContext = receiveOnlyGraph.track(createServiceContext({
          requestSink: receiveOnlyGraph.requestSink,
          invoke: config.invoke,
          fetch: config.fetch ?? globalThis.fetch.bind(globalThis),
          hosts: config.hosts,
          telemetry: this.config.telemetry,
          retryPolicy: this.config.retryPolicy,
        }));
        kvContext.setSession(config.session);
        kvService.initialize(kvContext);
        return kvService;
      },
    });
  }

  /**
   * Set up authorization handler and TinyCloud instance.
   * @internal
   */
  private setupAuth(config: TinyCloudNodeConfig): void {
    this.auth = new NodeUserAuthorization({
      signer: this.signer!,
      signStrategy: config.signStrategy ?? { type: "auto-sign" },
      wasmBindings: this.wasmBindings,
      ...(config.replication?.enabled === true ? { establishReplicaStamp: this.establishReplicaStamp } : {}),
      ...(config.additionalRawAbilities === undefined ? {} : { additionalRawAbilities: config.additionalRawAbilities }),
      sessionManager: this.sessionManager,
      sessionHosts: this.sessionHosts,
      sessionStorage: config.sessionStorage ?? new MemorySessionStorage(),
      domain: this.siweDomain,
      uri: config.uri,
      spacePrefix: config.prefix,
      sessionExpirationMs: config.sessionExpirationMs ?? DEFAULT_SESSION_EXPIRATION_MS,
      tinycloudHosts: this.explicitHost ? [this.explicitHost] : undefined,
      tinycloudRegistryUrl: config.tinycloudRegistryUrl,
      tinycloudFallbackHosts: config.tinycloudFallbackHosts,
      ...(config.openKeyHost === undefined ? {} : { openKeyHost: config.openKeyHost }),
      ...this.registryPolicyConfig(),
      autoDiscoverLocalNode: config.autoDiscoverLocalNode,
      localNodeUrl: config.localNodeUrl,
      localLinkName: config.localLinkName,
      expectedNodeDid: config.expectedNodeDid,
      localNodeIdentityStore: config.localNodeIdentityStore,
      onChainResolver: config.onChainResolver,
      autoCreateSpace: config.autoCreateSpace,
      enablePublicSpace: config.enablePublicSpace ?? true,
      spaceCreationHandler: config.spaceCreationHandler,
      nonce: config.nonce,
      siweConfig: config.siweConfig,
      genericAppHost: config.siweConfig?.domain ?? config.domain ?? null,
      manifest: config.manifest,
      capabilityRequest: config.capabilityRequest,
      ...(config.defaultActions === undefined ? {} : { defaultActions: config.defaultActions }),
      includeAccountRegistryPermissions: config.autoBootstrapAccount === false
        ? false
        : config.includeAccountRegistryPermissions,
      includeImplicitCapabilitiesRead: config.autoBootstrapAccount !== false,
      requireExistingAccount: config.requireExistingAccount,
      allowHostedOwnerProof: config.allowHostedOwnerProof === true,
      // Sign-in needs only the entry inputs (prefixes + secrets opt-in);
      // storage and scheduling never leave TinyCloudNode.
      replication: config.replication?.enabled === true
        ? {
            enabled: true,
            prefixes: config.replication.prefixes,
            allowSecrets: config.replication.allowSecrets === true,
            syncScope: config.replication.syncScope,
          }
        : undefined,
    });

    this.tc = new TinyCloud(this.auth, {
      invokeAny: this.invokeAnyWithRuntimePermissions,
      telemetry: config.telemetry,
      retryPolicy: config.retryPolicy,
    });
  }

  /** Sanitized developer request events; undefined unless the node was built with `requestLog: true`. */
  get requests(): RequestLogReader | undefined {
    return this._requestLog === undefined ? undefined : readOnlyRequestLog(this._requestLog);
  }

  private throwRegistryRefusal(status: number, text: string): void {
    if ((status !== 403 && status !== 503) ||
      (!text.startsWith("registry_unavailable:") && !text.startsWith("registry_hosting_denied:"))) return;
    const code = status === 503 ? "registry_unavailable" : "node_registry_entry_exists";
    throw Object.assign(new Error(status === 503 ? "The location registry is unavailable for this resource." : "The registry does not authorize this node for the requested resource."), { code, meta: { status } });
  }

  private createServiceGraphLifetime(session?: ServiceSession): ServiceGraphLifetime {
    const nodeIdentities = createNodeIdentityCache();
    const routed = this.createRoutedFetch(nodeIdentities, session);
    const fallback = this.config.preferNewestDelegations ? new DelegationFallback(cid => {
      this.runtimePermissionGrants = this.runtimePermissionGrants.filter(grant => grant.delegation.cid !== cid);
    }) : undefined;
    return new ServiceGraphLifetime(
      fallback ? this.invokeSelecting([], fallback) : this.invokeWithRuntimePermissions,
      fallback ? this.invokeAnySelecting([], fallback) : this.invokeAnyWithRuntimePermissions,
      fallback ? fallback.wrap(routed) : routed,
      (context) => this.observeServiceContext(context),
      this._requestLog,
      nodeIdentities,
    );
  }

  /** Routes signed /invoke traffic; `grants` are extra sessions whose invocations it may re-bind. */
  private createRoutedFetch(nodeIdentities: NodeIdentityCache, session?: ServiceSession, grants: readonly RuntimePermissionGrant[] = []): FetchFunction {
    return createResourceRoutingFetch(
      async (url, init) => {
        try {
          const response = await globalThis.fetch(url, init);
          if (response.status === 403 || response.status === 503) {
            this.throwRegistryRefusal(response.status, await response.clone().text());
          }
          this.reportAcceptedInvocation(url, init, response);
          return response;
        } catch (error) {
          if (routingFailure(error)) throw error;
          if (new URL(url).pathname.startsWith("/encryption/") && !init?.signal?.aborted) {
            throw new NodeNotRespondingError([new URL(url).origin], error);
          }
          throw error;
        }
      },
      {
        resolveResource: (resource, access, dataRead, endToEnd) => this.routingDestinations(resource, access, undefined, dataRead, endToEnd),
        bindAudience: (authorization, nodeDid) => this.bindRoutedAudience(authorization, nodeDid, session, undefined, grants),
        verifyDestination: async (target) => {
          const started = performance.now();
          const info = await nodeIdentities.verify(target, globalThis.fetch.bind(globalThis));
          this.auth?.recordVerifiedDestination?.(target, performance.now() - started);
          return info;
        },
        retireDestination: (target) => {
          nodeIdentities.evict(target);
          this.auth?.evictVerifiedLanShortcut?.(target.url);
        },
        orderDestinations: this.orderDestinations,
        observeDestination: this.observeDestination,
      },
    );
  }

  private observeServiceContext(context: ServiceContext): void {
    this.storageFull.observe(context);
    if (this._requestLog) observeReplicaReads(context, this._requestLog);
  }

  private async routingDestinations(resource: string, access: ResourceAccess, noEntryHosts?: readonly string[], dataRead?: boolean, endToEnd?: boolean): Promise<RoutedDestination[]> {
    const destinations = await this.registryDestinations(resource, access, noEntryHosts, dataRead);
    // Encryption-network traffic carries key material and public keys, and
    // vault traffic carries secret values and names, so both only use the
    // origin whose TLS terminates inside the node (TC-2923, TC-2944). The
    // identity check that follows runs against that origin; nothing retries on
    // the other production name.
    // The secrets space is vault data at space level, whatever the caller says.
    return this.acceptedDestinations(resource, access === "encryption" || endToEnd || isVaultResourceUri(resource)
      ? destinations.map((destination) => ({ ...destination, url: endToEndNodeHost(destination.url) }))
      : destinations);
  }

  /** The destinations `acceptDestination` allows, in order; refuses the route when it allows none of them. */
  private async acceptedDestinations(resource: string, destinations: RoutedDestination[]): Promise<RoutedDestination[]> {
    const accept = this.config.acceptDestination;
    if (accept === undefined || destinations.length === 0) return destinations;
    const accepted: RoutedDestination[] = [];
    for (const destination of destinations) {
      if (await accept(destination.url)) accepted.push(destination);
    }
    if (accepted.length === 0) throw new ResourceNotRoutedError(resource);
    return accepted;
  }

  private async registryDestinations(resource: string, access: ResourceAccess, noEntryHosts?: readonly string[], dataRead?: boolean): Promise<RoutedDestination[]> {
    const owner = resource.startsWith("urn:tinycloud:encryption:")
      ? parseNetworkId(resource.split("/")[0]).ownerDid : parseSpaceUri(resource)?.owner ??
        (() => { const key = /^tinycloud:key:(z[^:]+):[^/]+$/.exec(resource); return key ? `did:key:${key[1]}` : undefined; })();
    if (!owner) throw new ResourceNotRoutedError(resource);
    // Pure restoration stays offline; the first live route also prefetches the
    // verified wallet owner when the requested resource belongs to someone else.
    const session = this.currentTinyCloudSession();
    if (session) this.refreshRegistryOwner(pkhDid(session.address, session.chainId));
    // Auth receives constructor-trusted hosts separately and may accept an
    // explicit code-supplied sign-in override, never a restored host list.
    if (this.auth) {
      try {
        return await this.auth.resolveResourceDestinations(resource, access, noEntryHosts, dataRead);
      } catch (error) {
        // A restored session whose owner has no registry record routes to the default node only once a read confirms it.
        if (!(error instanceof AccountSetupRequiredError) || !(await this.restoreHostedOwnerProof())) throw error;
        return this.auth.resolveResourceDestinations(resource, access, noEntryHosts, dataRead);
      }
    }
    const candidates = noEntryHosts ?? this.trustedNoEntryHosts;
    const subject = owner.startsWith("did:pkh:") ? pkhDid(owner.slice(owner.lastIndexOf(":") + 1), this.config.registryChainId ?? 1) : owner;
    const resolved = await resolveRegistryResource(subject, resource, access, {
      registryUrl: this.config.tinycloudRegistryUrl,
      registryChainId: this.config.registryChainId,
      sequenceStore: this.config.registrySequenceStore,
      cacheStore: this.config.registryCacheStore,
      verdictCache: this.config.registryVerdictCache,
      dataRead,
      onRegistryFallback: this.config.onRegistryFallback,
      onChainResolver: this.config.onChainResolver,
    });
    if (resolved.verdict.status === "unregistered") {
      // Restored config.host is a hint, never authority for a new registration.
      const hint = candidates[0];
      const host = hint ?? this.config.newUserHost ??
        (this.config.tinycloudFallbackHosts === undefined ? DEFAULT_HOST : this.config.tinycloudFallbackHosts?.[0]);
      if (!host || (!hint && this.config.newUserHost === null)) throw new NodeNotFoundError(subject, resolved.verdict, { resource, access });
      const url = exactHttpOrigin(host, "new-user host");
      warnRegistryDefaultNode(resolved.verdict, this.config.registryCacheStore, this.config.onRegistryFallback);
      return [{ url }];
    }
    const destinations = resolved.hosts.flatMap((host) => host.urls.map((url) => ({
      url, nodeDid: host.nodeDid, ...(host.mode === "read-only" ? { readOnlyMember: true as const } : {}),
    })));
    return destinations;
  }
  private async resolveNodeDestination(
    resource: string,
    access: ResourceAccess,
  ): Promise<ResourceDestination> {
    const graph = this._serviceGraph;
    graph.assertActive();
    const targets = await this.routingDestinations(resource, access);
    graph.assertActive();
    if (targets.length === 0) throw new ResourceNotRoutedError(resource);
    const graphFetch = this.fetchForGraph(graph);
    const { target } = await firstVerifiedDestination(this.orderDestinations(targets), (candidate) => {
      graph.assertActive();
      return verifyResourceDestination(candidate, graphFetch);
    }, this.hostHealth);
    graph.assertActive();
    return target;
  }

  private fetchForGraph(graph: ServiceGraphLifetime): FetchFunction {
    return async (url, init) => {
      graph.assertActive();
      // node-floor-ok: Node 20.3+; floor raise tracked in TC-4280
      const signal = init?.signal ? AbortSignal.any([init.signal, graph.signal]) : graph.signal;
      const response = await globalThis.fetch(url, { ...init, signal });
      graph.assertActive();
      this.reportAcceptedInvocation(url, init, response);
      return response;
    };
  }

  private reportAcceptedInvocation(url: string, init: Parameters<FetchFunction>[1], response: Response): void {
    const observe = this.config.onAcceptedInvocation;
    if (observe === undefined || !response.ok || init?.method !== "POST") return;
    try {
      if (new URL(url).pathname === "/invoke" && new Headers(init.headers).has("Authorization")) observe();
    } catch {
      // A failing observer must not turn an accepted response into a failure.
    }
  }

  /** A resource-specific transport bound to the current service graph. */
  get resourceTransport(): ResourceTransport {
    return this.createResourceTransport(this._serviceGraph, this._serviceContext?.session ?? undefined);
  }

  private async createPlacementForShare(graph: ServiceGraphLifetime, share: EncodedShareData): Promise<SharePlacement> {
    graph.assertActive();
    const sign = this.config.sharePlacementSigner ?? (this.config.privateKey && this.signer
      ? (message: string) => this.signer!.signMessage(message) : undefined);
    if (!sign) throw new Error("Share placement requires an explicit wallet owner signer");
    const node = await this.activeNodeIdentity();
    graph.assertActive();
    const { signSharePlacement } = await import("@tinycloud/sdk-core/share-placement");
    const record = await signSharePlacement({ ...share.delegation, spaceId: share.spaceId }, { did: node.nodeDid, url: node.origin }, async message => {
      graph.assertActive();
      const signature = await sign(message);
      graph.assertActive();
      return signature;
    });
    graph.assertActive();
    return record;
  }

  private async transportForPlacedShare(graph: ServiceGraphLifetime, share: EncodedShareData): Promise<ResourceTransport> {
    if (this.config.tinycloudRegistryUrl === null) throw new Error("Share placement registry lookup is explicitly disabled");
    const parent = { cid: share.delegation.cid, authHeader: share.delegation.authHeader, spaceId: share.spaceId };
    const { verifySharePlacement } = await import("@tinycloud/sdk-core/share-placement");
    const record = await verifySharePlacement(share.placement, parent);
    graph.assertActive();
    return this.createResourceTransport(graph, undefined, { record, parent });
  }

  /**
   * A received v1 share's own host as the no-record destination. Only a known
   * node (production, or one the recipient configured) is accepted; the
   * registry record still decides whenever the owner has one.
   */
  private transportForShareHost(graph: ServiceGraphLifetime, host: string): ResourceTransport | undefined {
    const { newUserHost, tinycloudFallbackHosts } = this.config;
    if (!isKnownTinyCloudNode(host, [this.explicitHost, newUserHost, ...(tinycloudFallbackHosts ?? [])])) return undefined;
    return this.createResourceTransport(graph, undefined, undefined, [host]);
  }

  private createResourceTransport(graph: ServiceGraphLifetime, session?: ServiceSession,
    placement?: { record: SharePlacement; parent: SharePlacementParent }, noEntryHosts?: readonly string[]): ResourceTransport {
    const rawFetch = this.fetchForGraph(graph);
    return async (resources, send, options) => {
      graph.assertActive();
      const verifiedInfo = new Map<ResourceDestination, ResourceNodeInfo>();
      const isWrite =
        options?.independentResources === true ||
        resources.some(({ access }) => access === "write" || access === "host");
      return routeResourceRequest(resources, {
        resolveResource: async (requestedResource, requestedAccess, dataRead, endToEnd) => {
          graph.assertActive();
          const targets = placement && requestedResource === placement.parent.spaceId && requestedAccess !== "encryption"
            ? await (await import("@tinycloud/sdk-core/share-placement")).sharePlacementDestinations(placement.record, placement.parent, {
              registryUrl: this.config.tinycloudRegistryUrl ?? undefined, sequenceStore: this.config.registrySequenceStore,
              cacheStore: this.config.registryCacheStore, registryChainId: this.config.registryChainId,
              fetch: rawFetch as typeof fetch,
            }).then((destinations) => this.acceptedDestinations(requestedResource,
              endToEnd ? destinations.map((destination) => ({ ...destination, url: endToEndNodeHost(destination.url) })) : destinations))
            : await this.routingDestinations(requestedResource, requestedAccess, noEntryHosts, dataRead, endToEnd);
          graph.assertActive();
          return targets;
        },
        orderDestinations: this.orderDestinations,
        observeDestination: this.observeDestination,
      }, async (target) => {
        graph.assertActive();
        // An expected DID from routing or from an existing node-bound authority is reusable; one read from the host
        // itself proves nothing beyond that host, so it is verified on every send exactly as before.
        const expected = target.nodeDid ?? options?.nodeDid;
        const nodeDid = expected ?? await this.fetchNodeId(target.url);
        const destination = { url: target.url, nodeDid };
        try {
          const nodeInfo = expected
            ? await graph.nodeIdentities.verify(destination, rawFetch)
            : await verifyResourceDestination(destination, rawFetch);
          if (!nodeInfo) throw new NodeIdentityMismatchError(target.url, nodeDid);
          verifiedInfo.set(target, nodeInfo);
          if (isWrite && nodeInfo.mode === "read-only") {
            throw new ReadOnlyResourceHostError(nodeInfo);
          }
          graph.assertActive();
          const response = await send({
            url: target.url,
            nodeDid,
            nodeInfo,
            bindAudience: async (authorization) => {
              graph.assertActive();
              const signed = await this.bindRoutedAudience(authorization, nodeDid, session, options?.invocationSession);
              graph.assertActive();
              return signed;
            },
            fetch: async (url, init) => {
              const parsed = new URL(url);
              if (parsed.origin !== target.url || parsed.username || parsed.password || parsed.hash) throw new ResourceNotRoutedError(resources.map(({ resource }) => resource).join(", "));
              const timeout = AbortSignal.timeout(5_000);
              // node-floor-ok: Node 20.3+; floor raise tracked in TC-4280
              const signal = init?.signal ? AbortSignal.any([init.signal, timeout]) : timeout;
              try {
                return await rawFetch(url, { ...init, signal, redirect: "error" });
              } catch (error) {
                if (init?.signal?.aborted || routingFailure(error)) throw error;
                graph.assertActive();
                throw new NodeNotRespondingError([target.url], error);
              }
            },
          });
          graph.assertActive();
          return response;
        } catch (error) {
          if (failureRetiresNodeIdentity(error)) graph.nodeIdentities.evict(destination);
          throw error;
        }
      }, { ...options, getTargetNodeInfo: (target) => verifiedInfo.get(target) });
    };
  }


  /** Transport hints cannot override verified full-resource registry routing. */
  async resolveRegisteredDelegationHost(permissions: readonly PermissionEntry[], noEntryHost: string): Promise<string | undefined> {
    const resources = new Map<string, "host" | "encryption">();
    let hasData = false;
    for (const permission of permissions) {
      const encryption = this.isEncryptionNetworkOperation(this.invocationServiceName(permission.service), permission.path, permission.space);
      const resource = encryption ? permission.path.split("/")[0] : permission.space;
      if (!resource) throw new ResourceNotRoutedError("delegation");
      resources.set(resource, encryption ? "encryption" : "host");
      hasData ||= !encryption;
    }
    let dataHost: string | undefined;
    let encryptionHost: string | undefined;
    let unserved: NodeNotFoundError | undefined;
    for (const [resource, access] of resources) {
      try {
        const destinations = await this.routingDestinations(resource, access, [noEntryHost]);
        if (destinations.some(({ nodeDid }) => nodeDid === undefined)) return undefined;
        if (access === "host") dataHost ??= destinations[0]?.url;
        else encryptionHost ??= destinations[0]?.url;
      } catch (error) {
        if (!(error instanceof NodeNotFoundError) || error.verdict.status !== "registered") throw error;
        // Mixed grants may carry unserved extras, but those never establish a host.
        unserved ??= error;
      }
    }
    const host = hasData ? dataHost : encryptionHost;
    if (!host) throw unserved ?? new ResourceNotRoutedError("delegation");
    return host;
  }

  private async bindRoutedAudience(authorization: string, nodeDid: string, stagedSession?: ServiceSession, requiredSession?: ServiceSession, grants: readonly RuntimePermissionGrant[] = []): Promise<string> {
    const payload: unknown = JSON.parse(new TextDecoder().decode(base64UrlDecode(authorization.split(".")[1])));
    const issuer = typeof payload === "object" && payload !== null && "iss" in payload ? payload.iss : undefined;
    let session: ServiceSession | undefined;
    if (requiredSession) {
      if (typeof issuer === "string" && requiredSession.verificationMethod.split("#", 1)[0] === issuer.split("#", 1)[0]) session = requiredSession;
    } else {
      session = [
        stagedSession, this._serviceContext?.session, this.auth?.tinyCloudSession,
        ...this.runtimePermissionGrants.map((grant) => grant.session),
        ...grants.map((grant) => grant.session),
      ].find((candidate) => candidate?.verificationMethod === issuer) ?? undefined;
    }
    if (!session) throw new Error("Invocation signing session is not active");
    return rewriteInvocationAudience(authorization, nodeDid, session.jwk);
  }

  private syncResolvedHostFromAuth(): void {
    const host = this.auth?.hosts[0];
    if (host) {
      this.config.host = host;
    }
  }

  /**
   * Install or replace the manifest that drives the SIWE recap at
   * sign-in. Takes effect on the next `signIn()` call — the current
   * session (if any) is not touched. Wire this up from a higher
   * layer (e.g. TinyCloudWeb.setManifest) so the manifest is kept
   * in sync across the stack.
   */
  setManifest(manifest: Manifest | Manifest[] | undefined): void {
    if (!this.auth) {
      // Session-only mode has no auth handler, so there's nothing to
      // update. The caller almost certainly wanted wallet mode — fail
      // loudly rather than silently dropping the manifest.
      throw new Error(
        "setManifest requires wallet mode. Provide a signer or privateKey in the TinyCloudNode config.",
      );
    }
    this.config.manifest = manifest;
    this.config.capabilityRequest = undefined;
    this.auth.setManifest(manifest);
  }

  setCapabilityRequest(request: ComposedManifestRequest | undefined): void {
    if (!this.auth) {
      throw new Error(
        "setCapabilityRequest requires wallet mode. Provide a signer or privateKey in the TinyCloudNode config.",
      );
    }
    this.config.capabilityRequest = request;
    this.config.manifest = request?.manifests;
    this.auth.setCapabilityRequest(request);
  }

  /**
   * Return the manifest currently installed on the auth handler,
   * or `undefined` if none is set.
   */
  get manifest(): Manifest | Manifest[] | undefined {
    return this.auth?.manifest;
  }

  get capabilityRequest(): ComposedManifestRequest | undefined {
    return this.auth?.capabilityRequest;
  }

  get hosts(): string[] {
    const authHosts = this.auth?.hosts ?? [];
    return authHosts.length > 0 ? authHosts : [this.config.host!];
  }

  get activeNodeInfo(): ActiveNodeInfo | null {
    if (this.auth?.activeNodeInfo) return this.auth.activeNodeInfo;
    const primary = this.hosts[0];
    return primary ? { url: primary, transport: classifyNodeTransport(primary) } : null;
  }

  /** The registry-resolved Node endpoint and the identity returned by that exact Node. */
  async activeNodeIdentity(): Promise<{ readonly origin: string; readonly nodeDid: string }> {
    const graph = this._serviceGraph;
    const resource = this._serviceContext?.session?.spaceId ?? this.currentTinyCloudSession()?.spaceId;
    if (!resource) throw new Error("Node identity requires an authenticated resource");
    const destination = await this.resolveNodeDestination(resource, "read");
    graph.assertActive();
    const parsed = new URL(destination.url);
    if ((parsed.protocol !== "https:" && !(parsed.protocol === "http:" && (parsed.hostname === "127.0.0.1" || parsed.hostname === "localhost"))) || parsed.origin !== destination.url) {
      throw new Error("TinyCloud node host is not a canonical origin");
    }
    const nodeDid = destination.nodeDid ?? await this.fetchNodeId(destination.url);
    graph.assertActive();
    if (!nodeDid.startsWith("did:key:z")) throw new Error("TinyCloud node identity is not a did:key");
    return Object.freeze({ origin: parsed.origin, nodeDid });
  }

  /**
   * A failure that makes the node's discovered identity untrustworthy (a key or signature that does not verify, a
   * rotated renewer): nothing verified before it is reused for this graph, so the next use verifies again.
   * @internal
   */
  retireNodeDiscovery(): void {
    this._serviceGraph.nodeIdentities.clear();
  }

  /** Discover the active node's public renewal identity over that node's verified origin. Always fetched fresh. */
  async renewalNodeIdentity(): Promise<RenewalNodeIdentity> {
    const graph = this._serviceGraph;
    const active = await this.activeNodeIdentity();
    graph.assertActive();
    try {
      const response = await this.fetchForGraph(graph)(
        `${active.origin}/.well-known/tinycloud/node-keys`,
        { redirect: "error", signal: AbortSignal.timeout(5_000) },
      );
      graph.assertActive();
      if (!response.ok) throw await httpResponseError(response, "Failed to fetch node renewal identity");
      const value: unknown = await response.json();
      if (typeof value !== "object" || value === null || Array.isArray(value)) {
        throw new Error("Node renewal identity response is invalid");
      }
      const keys = value as Record<string, unknown>;
      if (
        keys.nodeDid !== active.nodeDid ||
        typeof keys.renewerDid !== "string" ||
        typeof keys.renewerPublicKey !== "string" ||
        !Number.isSafeInteger(keys.renewerEpoch) ||
        (keys.renewerEpoch as number) < 0
      ) {
        throw new Error("Node renewal identity response is invalid");
      }
      const identity: RenewalNodeIdentity = {
        nodeDid: active.nodeDid,
        renewerDid: keys.renewerDid,
        renewerPublicKey: keys.renewerPublicKey,
        renewerEpoch: keys.renewerEpoch as number,
      };
      const { assertRenewalNodeIdentity } = await import("@tinycloud/sdk-core/delegations/renewal");
      assertRenewalNodeIdentity(identity);
      return identity;
    } catch (error) {
      if (!graph.signal.aborted) graph.nodeIdentities.clear();
      throw error;
    }
  }

  /**
   * Admit one owner-signed renewal lease for this session's exact delegation.
   * The node records it while importing the ordinary delegation; this method
   * does not initiate a renewal.
   */
  async createRenewalLease(expiresAt: Date): Promise<RenewalLeaseReceipt> {
    const session = this.currentTinyCloudSession();
    if (!session || !this.signer) throw new Error("Owner wallet signer and session are required");
    const original = await parseSignedSiweCacao(
      session.delegationHeader.Authorization.replace(/^Bearer\s+/i, ""),
      session.delegationCid,
    );
    const ownerDid = pkhDid(session.address, session.chainId);
    const sessionDid = session.verificationMethod.split("#", 1)[0]!;
    if (
      !principalDidEquals(original.issuer, ownerDid)
      || !principalDidEquals(original.audience, sessionDid)
      || original.expiresAt === undefined
    ) {
      throw new Error("Renewal lease requires an owner-signed expiring session delegation");
    }
    const now = Date.now();
    const originalExpiresAt = Date.parse(original.expiresAt);
    const requestedExpiry = expiresAt instanceof Date ? expiresAt.getTime() : NaN;
    if (!Number.isSafeInteger(originalExpiresAt) || originalExpiresAt <= now) {
      throw new RenewalLeaseOriginalExpiredError();
    }
    if (
      !Number.isSafeInteger(requestedExpiry) || requestedExpiry <= now
      || requestedExpiry > now + 365 * 24 * 60 * 60 * 1000
    ) {
      throw new Error("Renewal lease expiry must be future and at most 365 days");
    }
    const nodeIdentity = await this.renewalNodeIdentity();
    const receipt = await this.createOwnerDelegation({
      delegateDid: nodeIdentity.renewerDid,
      spaceId: session.spaceId,
      expiresAt,
      permissions: [{
        service: "tinycloud.delegation",
        path: `urn:cid:${session.delegationCid}`,
        actions: ["tinycloud.delegation/renew"],
      }],
    });
    const leaseAuthorization = receipt.delegation.authHeader;
    if (!leaseAuthorization) throw new Error("Node did not return the admitted renewal lease");
    return Object.freeze({
      originalCid: session.delegationCid,
      leaseCid: receipt.delegationCid,
      leaseAuthorization,
      leaseExpiresAt: expiresAt.toISOString(),
      leaseGeneration: 1,
      nodeIdentity,
    });
  }


  /**
   * Recompute current session authority from the owner's signed lease, the
   * node's live status, and its independently verified admitted-stamp chain.
   * Node-reported expiry can only shorten the result; it never grants access.
   */
  async getRenewalEffectiveExpiry(leaseAuthorization: string): Promise<number> {
    const { verifyRenewalHistory, RenewalLeaseExpiredError, RenewalAuthorityInactiveError, RenewalRenewerChangedError } = await import("@tinycloud/sdk-core/delegations/renewal");
    const session = this.currentTinyCloudSession();
    if (!session) throw new Error("A session is required to verify renewal authority");
    const original = await parseSignedSiweCacao(
      session.delegationHeader.Authorization.replace(/^Bearer\s+/i, ""),
      session.delegationCid,
    );
    const ownerDid = pkhDid(session.address, session.chainId);
    const lease = await parseSignedSiweCacao(leaseAuthorization);
    const identity = await this.renewalNodeIdentity();
    const target = `urn:cid:${session.delegationCid}`;
    const resource = lease.attenuation[target];
    const caveats = resource?.["tinycloud.delegation/renew"];
    if (
      !principalDidEquals(original.issuer, ownerDid)
      || !principalDidEquals(lease.issuer, original.issuer)
      || original.expiresAt === undefined
      || lease.expiresAt === undefined
      || Object.keys(lease.attenuation).length !== 1
      || !resource || Object.keys(resource).length !== 1
      || !Array.isArray(caveats) || caveats.length !== 1
      || typeof caveats[0] !== "object" || caveats[0] === null
      || Array.isArray(caveats[0]) || Object.keys(caveats[0]).length !== 0
    ) {
      throw new Error("Renewal lease does not authorize only this session delegation");
    }
    // The lease names the renewer it was issued to; a node that rotated its renewer never renews it.
    if (lease.audience !== identity.renewerDid) {
      this.retireNodeDiscovery();
      throw new RenewalRenewerChangedError();
    }
    const leaseExpiresAt = Math.floor(Date.parse(lease.expiresAt) / 1000);
    const now = Math.floor(Date.now() / 1000);
    if (!Number.isSafeInteger(leaseExpiresAt) || leaseExpiresAt <= now) {
      throw new RenewalLeaseExpiredError();
    }
    const statusResult = await this.getDelegationStatus(session.delegationCid);
    if (!statusResult.ok) throw statusResult.error;
    const status = statusResult.data;
    if (
      !status.exists || !status.active || status.revoked || status.expired
      || status.effective_expiry === undefined || status.effective_expiry === null
      || !Number.isSafeInteger(status.effective_expiry)
    ) {
      throw new RenewalAuthorityInactiveError();
    }
    try {
      return verifyRenewalHistory({
        originalCid: session.delegationCid,
        leaseCid: lease.cid,
        leaseExpiresAt,
        ancestorEffectiveExpiry: status.effective_expiry,
        nodeIdentity: identity,
        history: status.renewal_history ?? [],
        now,
      }).effectiveExpiry;
    } catch (error) {
      this.retireNodeDiscovery();
      throw error;
    }
  }

  /**
   * Restore only after the node reports a still-live admitted renewal stamp.
   * The persisted expiry is treated as a candidate, never as renewed authority.
   */
  async restoreSessionWithRenewal(
    sessionData: Parameters<TinyCloudNode["restoreSession"]>[0],
    leaseAuthorization: string,
  ): Promise<void> {
    const epoch = this.sessionEpoch;
    const candidateConfig = { ...this.config, wasmBindings: this.wasmBindings };
    delete candidateConfig.signer;
    delete candidateConfig.privateKey;
    delete candidateConfig.replication;
    const candidate = new TinyCloudNode(candidateConfig);
    try {
      await candidate.restoreSessionInternal(sessionData, { allowExpired: true });
      const session = candidate.currentTinyCloudSession();
      if (!session || extractSiweExpiration(session.siwe) === undefined) {
        throw new InvalidRestoredSessionError("Renewal restore requires an owner-signed session with a finite expiry.");
      }
      const effectiveExpiry = await candidate.getRenewalEffectiveExpiry(leaseAuthorization);
      const effectiveExpiryDate = new Date(effectiveExpiry * 1000);
      if (!Number.isFinite(effectiveExpiryDate.getTime()) || effectiveExpiryDate.getTime() <= Date.now()) {
        const { RenewalAuthorityInactiveError } = await import("@tinycloud/sdk-core/delegations/renewal");
        throw new RenewalAuthorityInactiveError();
      }
      this.assertSessionEpoch(epoch, "Session renewal restore");
      await this.restoreSessionInternal(sessionData, { allowExpired: true, effectiveExpiry: effectiveExpiryDate });
      this.renewedSessionEnd = { graph: this._serviceGraph, end: effectiveExpiryDate };
    } finally {
      candidate._serviceGraph.retire();
      (candidate.tc as { retireServices?: () => void } | null)?.retireServices?.();
    }
  }
  /** Publish the active owner Node as a session-signed registry record. */
  async publishActiveNodeLocation(
    registryUrl: string,
    fetchFn: typeof fetch = globalThis.fetch.bind(globalThis),
  ) {
    const graph = this._serviceGraph;
    graph.assertActive();
    const session = this.currentTinyCloudSession();
    if (!session) throw new Error("Node publication requires an authenticated session");
    const subject = session.verificationMethod.split("#", 1)[0]!;
    const node = await this.activeNodeIdentity();
    graph.assertActive();
    const record = await publishLocationRecord({
      registryUrl,
      subject,
      nodeOrigin: node.origin,
      signer: { type: "did:key", signBytes: async (bytes) => {
        graph.assertActive();
        const signature = await signBytesWithJwk(bytes, session.jwk);
        graph.assertActive();
        return signature;
      } },
      fetch: async (url, init) => {
        graph.assertActive();
        // node-floor-ok: Node 20.3+; floor raise tracked in TC-4280
        const signal = init?.signal ? AbortSignal.any([init.signal, graph.signal]) : graph.signal;
        const response = await fetchFn(url, { ...init, signal });
        graph.assertActive();
        return response;
      },
    });
    // Our own registration changed: the next lookup asks the registry.
    this.config.registryVerdictCache?.invalidate(registryUrl, subject);
    graph.assertActive();
    return record;
  }

  /**
   * Get the primary identity DID for this user.
   * - If wallet connected and signed in: returns PKH DID (did:pkh:eip155:{chainId}:{address})
   * - If session-only mode: returns session key DID (did:key:z6Mk...)
   *
   * Use this for delegations - it always returns the appropriate identity.
   */
  get did(): string {
    // If wallet is connected and signed in, return PKH (persistent identity)
    if (this._address) {
      return pkhDid(this._address, this._chainId);
    }
    // Session-only mode: return session key DID (ephemeral identity)
    return this.sessionManager.getDID(this.sessionKeyId);
  }

  /**
   * Get the session key DID. Always available.
   * Format: did:key:z6Mk...#z6Mk...
   *
   * Use this when you specifically need the session key, not the user identity.
   */
  get sessionDid(): string {
    return this.sessionManager.getDID(this.sessionKeyId);
  }

  /** Bare did:key principal used as the credential subject and holder binding. */
  get credentialHolderDid(): string {
    return this.sessionDid.split("#", 1)[0];
  }

  /** Canonical verification method for the active credential holder key. */
  get credentialHolderKid(): string {
    const holder = this.credentialHolderDid;
    return `${holder}#${holder.slice("did:key:".length)}`;
  }

  /**
   * Return the current session's signed ReCap capabilities after the session
   * has been authenticated or restored. This is intentionally distinct from
   * installed runtime delegations: it reports base-session authority only.
   *
   * Invalid or unparseable signed ReCap material throws so callers fail closed
   * rather than treating a malformed session as unrestricted authority.
   */
  getVerifiedSessionCapabilities(): PermissionEntry[] {
    const session = this.currentTinyCloudSession();
    return session?.siwe ? this.projectSignedRecapCapabilities(session.siwe) : [];
  }

  /** Start one background refresh for each owner derived from verified authority. */
  refreshRegistryForCapabilities(permissions: readonly PermissionEntry[]): void {
    for (const permission of permissions) {
      try {
        const owner = permission.service === "tinycloud.encryption" && permission.path.startsWith("urn:tinycloud:encryption:")
          ? parseNetworkId(permission.path.split("/")[0]).ownerDid
          : permission.space ? this.ownerDidFromSpaceId(permission.space) : undefined;
        if (owner) this.refreshRegistryOwner(owner);
      } catch {
        // Unsupported resources never become owner hints or routing authority.
      }
    }
  }

  private refreshRegistryOwner(owner: string): void {
    if (this.config.tinycloudRegistryUrl === null) return;
    const subject = owner.startsWith("did:pkh:")
      ? pkhDid(owner.slice(owner.lastIndexOf(":") + 1), this.config.registryChainId ?? 1)
      : owner;
    const key = registryOwnerKeyV2(subject);
    if (this.registryRefreshOwners.has(key)) return;
    this.registryRefreshOwners.add(key);
    const options = {
      registryUrl: this.config.tinycloudRegistryUrl,
      registryChainId: this.config.registryChainId,
      sequenceStore: this.config.registrySequenceStore,
      cacheStore: this.config.registryCacheStore,
    };
    // With a verdict cache the prefetch is the lookup later routing joins, not an extra one. Its result is
    // discarded, so it may keep an absence for data reads.
    void (this.config.registryVerdictCache
      ? lookupOwnerRegistryVerdict(subject, { ...options, verdictCache: this.config.registryVerdictCache, dataRead: true })
      : refreshOwnerRegistry(subject, options)).catch(() => undefined);
  }

  /** Normalize signed capabilities without collapsing nested encryption into raw authority. */
  private projectSignedRecapCapabilities(siwe: string): PermissionEntry[] {
    const projected = this.parseRecapWithCaveats(siwe).map((entry) => {
      const normalized = parseRecapCapabilities(() => [entry], siwe)[0]!;
      if (normalized.service !== "tinycloud.encryption") return normalized;
      if (!this.isEncryptionNetworkOperation("encryption", entry.path, entry.space)) {
        return { ...normalized, space: entry.space };
      }
      return {
        service: normalized.service,
        path: normalized.path,
        actions: normalized.actions,
        ...(normalized.caveats === undefined ? {} : { caveats: normalized.caveats }),
      };
    });
    return projected.sort((left, right) =>
      (left.space ?? "").localeCompare(right.space ?? "") ||
      left.service.localeCompare(right.service) ||
      left.path.localeCompare(right.path)
    );
  }

  /**
   * Get the Ethereum address for this user.
   */
  get address(): string | undefined {
    return this.auth?.address() ?? this._address;
  }

  /**
   * Check if this instance is in session-only mode (no wallet).
   * In session-only mode, the instance can receive delegations but cannot
   * create its own space via signIn().
   */
  get isSessionOnly(): boolean {
    return this.signer === null;
  }

  /**
   * Primary space of the signed-in or restored network session, including compact sessions.
   */
  get spaceId(): string | undefined {
    return this.auth?.tinyCloudSession?.spaceId ?? this._activeServiceSession?.spaceId;
  }

  /**
   * Get the account space ID for this wallet identity.
   * Available after wallet-backed sign-in or a restored session with address metadata.
   */
  get accountSpaceId(): string | undefined {
    if (!this._address) {
      return undefined;
    }
    return this.wasmBindings.makeSpaceId(this._address, this._chainId, ACCOUNT_REGISTRY_SPACE);
  }

  /**
   * Account-level application and delegation helpers.
   */
  get account(): AccountService {
    this._account ??= this.createAccountService(
      () => this.spaces,
      (spaceId) => this.sqlForSpace(spaceId),
      () => this.canWriteAccountIndex(),
    );
    return this._account;
  }

  /** An AccountService reading and writing through `spaces` and `sql`. */
  private createAccountService(
    spaces: () => ISpaceService,
    sql: (spaceId: string) => ISQLService,
    canWriteAccountIndex?: () => boolean,
  ): AccountService {
    return new AccountService({
      getDid: () => this.did,
      getHost: () => this.hosts[0] ?? this.config.host!,
      getPrimarySpaceId: () => this.spaceId,
      getAccountSpaceId: () => this.accountSpaceId,
      getSpaces: spaces,
      getDelegationManager: () => this.delegationManager,
      getAccountDb: () =>
        this.accountSpaceId
          ? sql(this.accountSpaceId).db("account")
          : undefined,
      ensureAccountSpaceHosted: async () => {
        if (this.accountSpaceId && this.auth) {
          await this.ensureOwnedSpaceHostedById(this.accountSpaceId);
        }
      },
      canWriteAccountIndex,
    });
  }

  /**
   * Get the current TinyCloud session.
   * Available after signIn().
   */
  get session(): TinyCloudSession | undefined {
    return this.auth?.tinyCloudSession;
  }

  /**
   * The voiceprint biometrics grant from the current OpenKey sign-in, when the
   * manifest asked for `biometrics` and the user granted it. Undefined when
   * declined or absent; never persisted (a restored session has none).
   */
  get biometricsGrant(): BiometricsGrant | undefined {
    return this.auth?.biometricsGrant;
  }

  /**
   * A biometrics client (enroll / match / status / revoke) that signs each
   * request with the current session key. Uses {@link biometricsGrant} unless
   * a grant (for example one the app saved earlier) is passed.
   */
  biometrics(grant?: BiometricsGrant): BiometricsClient {
    const session = this.currentTinyCloudSession();
    if (session === undefined) throw new Error("Not signed in. Call signIn() first.");
    const held = grant ?? this.biometricsGrant;
    if (held === undefined || held.status !== "granted") {
      throw new Error("No biometrics grant. Ask for `biometrics` in the manifest and sign in with OpenKey.");
    }
    return createBiometricsClient({
      grant: held,
      session,
      invoke: this.wasmBindings.invoke,
      invokeOrigin: openKeyBiometricsInvokeOrigin(this.config.openKeyHost),
    });
  }

  /**
   * Get the currently active session in the shape callers can persist and later
   * pass back to {@link restoreSession}.
   */
  get restorableSession(): TinyCloudSession | undefined {
    return this.currentTinyCloudSession();
  }

  /**
   * When the current session's authority ends: after {@link restoreSessionWithRenewal}, the renewed end the node
   * reported at that restore; otherwise the signed expiry. Undefined without a session or a signed expiry.
   * Delegations from this session end by it.
   */
  get sessionEnd(): Date | undefined {
    const session = this.currentTinyCloudSession();
    return session ? this.sessionAuthorityEnd(session) : undefined;
  }

  private sessionAuthorityEnd(session: TinyCloudSession): Date | undefined {
    const signed = extractSiweExpiration(session.siwe);
    const renewed = this.renewedSessionEnd;
    return renewed && renewed.graph === this._serviceGraph && signed && renewed.end > signed ? renewed.end : signed;
  }

  /** The active, verified replica stamp. Undefined when the replica is refused or the session has ended. */
  get replicaStamp(): ReplicaSessionStamp | undefined {
    const stamp = this.replicaSessionStamp;
    if (!stamp || this.replicaRestoreGate !== undefined || !this.currentTinyCloudSession()) return undefined;
    return { incarnation: stamp.incarnation, lifecycleEpoch: stamp.lifecycleEpoch };
  }

  /**
   * Sign out and end the session on this instance.
   *
   * Every service built for the session (and every `useDelegation()` result)
   * is retired and the session key is replaced before anything is awaited, so
   * nothing captured from the session can sign once sign-out has started.
   * Pending work is aborted and the persisted session is cleared from the
   * configured session storage. Afterwards session accessors return
   * `undefined` and service calls fail with "Not signed in" until
   * {@link signIn} or {@link restoreSession}, which wait for a sign-out in
   * progress.
   *
   * Sign-out also asks every node the session used to stop accepting its
   * session key. It does not wait for those calls; {@link nodeSignOutStatus}
   * reports them.
   */
  signOut(): Promise<void> {
    return this.endSession();
  }

  /**
   * Which nodes stopped accepting the session key at the latest sign-out that
   * ended a session. Resolves when every node call has finished (each node is
   * tried at most 3 times, 5 s per try); never rejects. Resolves `undefined`
   * when this instance has not ended a session; a `signOut()` with no session
   * leaves the previous status in place.
   *
   * The session key is refused on the `confirmed` nodes only. Sign-out is
   * complete on every node only when `nothingToRecord` and `notConfirmed`
   * are both empty. In a browser, a node's first request outlives a page that
   * unloads right after sign-out only while the sign-out's requests stay
   * under the keepalive allowance (48 KiB in total) and the retire code,
   * loaded when the session starts, has loaded. If it can't load, every node
   * is `failed`.
   */
  nodeSignOutStatus(): Promise<NodeSignOutStatus | undefined> {
    return this.sessionRetire ?? Promise.resolve(undefined);
  }

  /**
   * The sign-out retire module, loading. Called at session start, so a sign-out right after has it; a load that fails
   * there is ignored and tried again at sign-out. Not a static import on purpose: web-sdk's root size budget keeps it
   * a separate file.
   */
  private sessionRetireModule() {
    const loading = import("./session-retire.js");
    loading.catch(() => undefined);
    return loading;
  }

  private endSession(options?: { retireAtNodes?: boolean }): Promise<void> {
    if (this.signOutResult) return this.signOutResult;
    let resolveResult!: () => void;
    let rejectResult!: (error: unknown) => void;
    const result = new Promise<void>((resolve, reject) => {
      resolveResult = resolve;
      rejectResult = reject;
    });
    let releaseCleanup!: () => void;
    this.signOutInFlight = new Promise<void>((resolve) => { releaseCleanup = resolve; });
    this.signOutResult = result;

    // Taken before teardown replaces the key: the retire is signed with the leaving key.
    // A throw here never stops local sign-out; every host it knew of is then reported unconfirmed.
    let retire: LeavingSession | undefined;
    try {
      // A hosted-owner proof that was refused before any `/delegate` could have landed is discarded locally: the retire request carries session roots, so it would write.
      if (options?.retireAtNodes === false) throw new Error("The session was refused before a delegation reached a node, so no node is asked to retire it.");
      // Otherwise the current session is retired wherever it is held, even while a newer sign-in or proof is pending:
      // a sign-out before the first session exists has no key to retire, and one after the proof's /delegate is cleaned up.
      retire = this.leavingSessionRetire();
    } catch (error) {
      let hosts: string[] = [];
      try {
        hosts = [...this.sessionHosts.list(), ...this.hosts];
      } catch {
        // Hosts unreadable too: no status, rather than one that names no unconfirmed host.
      }
      this.sessionRetire = Promise.resolve(retireNotSent(hosts, error));
    }

    const leavingAddress = this.address ?? this._restoredTcSession?.address;
    const leavingChainId = this._chainId;
    const leavingPrincipal = this.replicaSessionPrincipal
      ?? (leavingAddress ? pkhDid(leavingAddress, leavingChainId) : undefined);
    const leavingAuth = this.auth;
    const leavingSignature = leavingAuth?.tinyCloudSession?.signature ?? this._restoredTcSession?.signature;
    const leavingContext = this._serviceContext;
    const registryTail = this.accountRegistryTail;
    let teardownFailure: { error: unknown } | undefined;
    try {
      this.teardownSession();
    } catch (error) {
      teardownFailure = { error };
    }
    // Runs beside local sign-out, which never waits for it. The captured keys leave memory when it settles.
    // The module is normally loaded at session start; a module that fails to load is a retire not sent.
    if (retire) {
      const leaving = retire;
      this.sessionRetire = this.sessionRetireModule()
        .then(({ retireLeavingSession }) => retireLeavingSession(leaving))
        .catch((error: unknown) => retireNotSent(leaving.hosts, error));
    }

    // Start auth invalidation independently of every cleanup wait, even if key replacement failed.
    let invalidation: Promise<void>;
    try {
      invalidation = Promise.resolve(leavingAddress
        ? leavingAuth
          ? leavingAuth.clearPersistedSession(leavingAddress, leavingSignature)
          : this.config.sessionStorage && clearPersistedSessionIfOwn(this.config.sessionStorage, leavingAddress, leavingSignature)
        : undefined);
    } catch (error) {
      invalidation = Promise.reject(error);
    }
    void invalidation.then(() => {
      if (teardownFailure) rejectResult(teardownFailure.error);
    }, rejectResult);

    const cleanup = (async () => {
      let denied: { status: string; code?: string } | undefined;
      let erased: ReplicaLocalEraseReport | undefined;
      try {
        denied = leavingPrincipal
          ? await this.denyReplicaGate({ reason: "sign_out", principal: leavingPrincipal }, leavingContext)
          : undefined;
      } finally {
        try {
          await registryTail;
        } finally {
          try {
            await this.quiesceReplicaRuntime();
          } finally {
            if (denied) erased = await this.eraseReplicaLocalCopy("sign_out", denied.status);
          }
        }
      }
      if (denied?.status === "unguarded" && erased?.outcome.status !== "erased") {
        throw Object.assign(
          new Error(`Replica gate was not denied (${denied.code ?? "unknown"}); the replica may still be restorable.`),
          {
            code: "REPLICA_PURGE_FAILED" as const,
            reason: "gate_unavailable" as const,
            retryNow: erased?.outcome.status === "failed",
          } satisfies Omit<ReplicaPurgeError, keyof Error>,
        );
      }
    })();
    void cleanup.catch(rejectResult);
    // A rejected public result must not free a replacement sign-in to race the old erase.
    void Promise.allSettled([invalidation, cleanup]).then(([auth, replica]) => {
      if (auth.status === "rejected") rejectResult(auth.reason);
      else if (teardownFailure) rejectResult(teardownFailure.error);
      else if (replica.status === "rejected") rejectResult(replica.reason);
      else resolveResult();
      this.signOutResult = undefined;
      this.signOutInFlight = undefined;
      releaseCleanup();
    });
    return result;
  }

  /**
   * What sign-out needs to retire the current session key and its bootstrap
   * keys, or `undefined` with no session. Taken synchronously, before
   * teardown; `session-retire` picks each key's roots from it.
   */
  private leavingSessionRetire(): LeavingSession | undefined {
    const session = this.currentTinyCloudSession() ?? this._activeServiceSession;
    if (!session) return undefined;
    const hosts = [...this.sessionHosts.list(), ...this.hosts].filter(Boolean);
    const knownNodeIds = new Map<string, string>();
    try {
      for (const { url, nodeDid } of this.auth?.registeredSessionHosts() ?? []) {
        hosts.push(url);
        knownNodeIds.set(url, nodeDid);
      }
      for (const host of hosts) {
        const nodeId = this.auth?.nodeIdForHost(host);
        if (nodeId && !knownNodeIds.has(host)) knownNodeIds.set(host, nodeId);
      }
    } catch {
      // An unreadable cached record never stops sign-out; the recorded hosts are still asked.
    }
    const bindings = this.wasmBindings;
    const current = this.currentTinyCloudSession();
    return {
      keys: [session, ...this.bootstrapSessions],
      hosts,
      knownNodeIds,
      roots: [...this.signedSessionRoots, ...(current ? [current] : []), ...this.bootstrapSessions],
      grants: this.runtimePermissionGrants.map(({ delegation }) => delegation),
      canonicalizeAddress,
      validate: (bindings.validateSessionRoot ?? bindings.validateSessionGrant ?? bindings.validatePersistedSession)?.bind(bindings),
      signBytes: signBytesWithJwk,
    };
  }

  /**
   * Erases the browser local copy after a deny (retry, event and next-load marker live in the lazy
   * replication authority). Never rejects; `undefined` when replication is off or the storage keeps
   * no browser database.
   */
  private async eraseReplicaLocalCopy(
    trigger: ReplicaPurgeTrigger,
    denyStatus?: string,
  ): Promise<ReplicaLocalEraseReport | undefined> {
    const replication = this.config.replication;
    if (!replication?.enabled) return undefined;
    try {
      const { eraseReplicaLocalCopy } = await getNodeReplicationLoaders().authority();
      const erased = await eraseReplicaLocalCopy(
        replication.storage.lifecycle, trigger, denyStatus, this.replicaPurgeFailedHandlers,
      );
      if (erased?.logoutPending) this.replicaRestoreGate = "logout_pending";
      return erased;
    } catch {
      return undefined;
    }
  }

  /**
   * Step 1 of replica sign-out. Never rejects: failures come back as `unguarded` so the session
   * is still cleared. Returns `undefined` when replication is off.
   */
  private async denyReplicaGate(
    input: ReplicaDenyInput,
    context = this._serviceContext,
  ): Promise<{ status: string; code?: string } | undefined> {
    const replication = this.config.replication;
    if (!replication?.enabled) return undefined;
    try {
      const lifecycle = replication.storage.lifecycle;
      if (lifecycle?.kind !== (replication.storage.kind === "indexeddb" ? "indexeddb" : "file")) {
        return { status: "unguarded", code: "gate_unavailable" };
      }
      const result = await lifecycle.deny(input);
      if (result.status === "denied" || result.status === "deleted" || result.status === "marker") {
        // Notification follows durable denial; loader failure cannot undo that denial or change logout.
        try {
          (await getNodeReplicationLoaders().authority()).reportReplicaDenial(
            result, input.reason, replication.onEvent, context,
          );
        } catch { /* Observability cannot undo committed denial. */ }
      }
      return result;
    } catch (error) {
      const code = typeof error === "object" && error !== null && "code" in error && typeof error.code === "string"
        ? error.code
        : "gate_unavailable";
      return { status: "unguarded", code };
    }
  }

  /**
   * Synchronously drop every piece of in-memory session authority and
   * invalidate sign-ins and restores still in flight (see `sessionEpoch`).
   */
  private teardownSession(): void {
    this.sessionEpoch++;
    this.pendingAccountRegistrySync?.controller.abort();
    const oldGraph = this._serviceGraph;
    const oldCore = this.tc;
    const oldAuth = this.auth;
    // Revoke the old graph and detach its authority before allocating the
    // replacement key. If key generation fails, this instance stays inert.
    this.auth = null;
    this.tc = null;
    this._address = undefined;
    this._restoredTcSession = undefined;
    this._activeServiceSession = undefined;
    oldGraph.retire();
    oldCore?.retireServices();
    this.config.host = this.explicitHost ?? DEFAULT_HOST;
    this._chainId = 1;
    this._restoredNodeFeatures = undefined;
    this._nodeFeatureProbes = new Map();
    this._serviceContext = undefined;
    this._kv = undefined;
    this._sql = undefined;
    this._duckdb = undefined;
    this._hooks = undefined;
    this._vault = undefined;
    this._encryption = undefined;
    this._namedKeyClient = undefined;
    this._keysUnavailable = [];
    this._baseVaults.clear();
    this._baseSecrets.clear();
    this._secrets.clear();
    this._account = undefined;
    this._publicKV = undefined;
    this._delegationManager = undefined;
    this._spaceService = undefined;
    this.runtimePermissionGrants = [];
    this.signedSessionRoots = [];
    this.bootstrapSessions = [];
    this._recapOperationsCache = undefined;
    this._restoredSpaceHosting = "unknown";
    this.confirmedHostedSpaceIds.clear();
    this.sessionHosts.reset();
    this.hostedOwnedSpaceIds.clear();
    this.cancelOwnedSpaceHosts();
    this.storageFull.clear();
    this._requestLog?.clear();
    this._bootstrapSkipped = false;
    this._bootstrapStatus = { skipped: false };
    this.startRestoredReplica = undefined;
    this.replicationDelegateSession = undefined;
    this.replicationScopeError = undefined;
    this.replicaSessionPrincipal = undefined;
    this.replicaSessionStamp = undefined;
    this.replicaRestoreGate = undefined;
    // Fence the auth writer before fallible allocation; the later reset adopts the replacement manager.
    oldAuth?.resetSession(this.sessionManager, this.sessionKeyId, this.explicitHost ? [this.explicitHost] : undefined);
    const sessionKey = createDefaultSessionKey(this.wasmBindings);
    this.sessionManager = sessionKey.manager;
    this.sessionKeyId = sessionKey.keyId;
    this.sessionKeyJwk = sessionKey.jwk;
    oldAuth?.resetSession(
      sessionKey.manager,
      sessionKey.keyId,
      this.explicitHost ? [this.explicitHost] : undefined,
    );
    this.replicaSessionPrincipal = undefined;
    this.replicaSessionStamp = undefined;
    this.replicaRestoreGate = undefined;
    this._serviceGraph = this.createServiceGraphLifetime();
    this.auth = oldAuth;
    // A fresh core: the retired one must not be notified by a later sign-in.
    this.tc = this.auth
      ? new TinyCloud(this.auth, {
        invokeAny: this.invokeAnyWithRuntimePermissions,
        telemetry: this.config.telemetry,
        retryPolicy: this.config.retryPolicy,
      })
      : null;
    // Receiving shared links keeps working without a session, as before sign-in.
    this._capabilityRegistry = new CapabilityKeyRegistry();
    this._keyProvider = new WasmKeyProvider({ sessionManager: this.sessionManager });
    this._sharingService = this.createReceiveOnlySharing();
  }


  /** Throws when a sign-out started after `epoch` was read. */
  private assertSessionEpoch(epoch: number, operation: string): void {
    if (epoch !== this.sessionEpoch) {
      throw new Error(`${operation} was cancelled by sign-out.`);
    }
  }

  /**
   * Sign in and create a new session.
   * This creates the user's space if it doesn't exist.
   * Requires wallet mode (privateKey in config).
   *
   * @param options - Optional per-call SIWE overrides for this sign-in only
   */
  async signIn(options?: SignInOptions): Promise<SignInResult | void> {
    if (!this.signer || !this.tc) {
      throw new Error(
        "Cannot signIn() in session-only mode. Provide a privateKey in config to create your own space."
      );
    }
    return this.signInWith(() => this.tc!.signIn(options));
  }

  /**
   * Fresh OpenKey sign-in. The callback receives the SDK's original SIWE and
   * public session JWK before approval; the signed result is verified against those
   * bytes before the network session or replica stamp is committed.
   */
  async signInWithOpenKey(
    authorizeFn: Parameters<NodeUserAuthorization["signInWithOpenKey"]>[0],
    options?: Parameters<NodeUserAuthorization["signInWithOpenKey"]>[1],
  ): Promise<SignInResult | void> {
    if (!this.signer || !this.tc || !this.auth) {
      throw new Error("Cannot signInWithOpenKey() in session-only mode. Provide a signer in config.");
    }
    return this.signInWith(() => this.auth!.signInWithOpenKey(authorizeFn, options));
  }

  /** Prepare the OpenKey request before the approval click. */
  async prepareOpenKeySignIn(
    options?: Parameters<NodeUserAuthorization["prepareOpenKeySignIn"]>[0],
    identity?: Parameters<NodeUserAuthorization["prepareOpenKeySignIn"]>[1],
  ): Promise<PreparedOpenKeyAuthorization> {
    if (!this.signer || !this.tc || !this.auth) {
      throw new Error("Cannot prepare OpenKey sign-in in session-only mode. Provide a signer in config.");
    }
    await this.signOutInFlight;
    await this.accountRegistryTail;
    await this.wasmBindings.ensureInitialized?.();
    return this.auth.prepareOpenKeySignIn(options, identity);
  }

  verifyPreparedOpenKeySignIn(
    ...args: Parameters<NodeUserAuthorization["verifyPreparedOpenKeySignIn"]>
  ): Promise<void> {
    if (!this.auth) throw new Error("OpenKey authorization unavailable");
    return this.auth.verifyPreparedOpenKeySignIn(...args);
  }

  /** Start OpenKey authorization synchronously, then complete normal session setup. */
  signInWithPreparedOpenKey(
    pending: PreparedOpenKeyAuthorization,
    authorizeFn: Parameters<NodeUserAuthorization["signInWithOpenKey"]>[0],
  ): Promise<SignInResult | void> {
    if (!this.signer || !this.tc || !this.auth || this.signOutInFlight) {
      throw new Error("Prepared OpenKey sign-in is unavailable");
    }
    if (this.consumedOpenKeyPendings.has(pending)) {
      throw new Error("Prepared OpenKey sign-in was already used");
    }
    if (Date.now() - pending.createdAt > 5 * 60_000) {
      throw new Error("Prepared OpenKey sign-in expired; prepare again");
    }
    this.consumedOpenKeyPendings.add(pending);
    const authorization = authorizeFn(pending.request);
    // The normal sign-in preflight may still reject before it awaits this result.
    void authorization.catch(() => undefined);
    return this.signInWith(() => {
      if (this._address !== pending.address || this._chainId !== pending.chainId) {
        throw new Error("OpenKey account changed after sign-in preparation");
      }
      return this.auth!.completeOpenKeySignIn(pending, authorization);
    }, pending.identity);
  }

  private async signInWith(performSignIn: () => Promise<SignInResult | void>, identity?: PreparedOpenKeyAuthorization["identity"]): Promise<SignInResult | void> {
    // Refuse a caveated manifest before any signer, registry or host call.
    refuseCaveated(this.auth?.manifestsForCaveatRefusal);
    // Read synchronously: a sign-out called after this sign-in started wins,
    // while a sign-out already in progress finishes before it starts.
    const epoch = this.sessionEpoch;
    const attempt = ++this.latestSessionAttempt;
    await this.signOutInFlight;
    try {
      return await this.establishSignIn(epoch, performSignIn, identity);
    } catch (error) {
      // A sign-out during sign-in wins: end whatever this sign-in established,
      // unless a newer sign-in or restore has started since.
      if (epoch !== this.sessionEpoch && attempt === this.latestSessionAttempt) {
        await this.endSession();
      } else if (this.auth?.hostedOwnerProofFailed && attempt === this.latestSessionAttempt) {
        // The proof failed. A `/delegate` the node may hold (accepted, or sent with an unknown outcome) is retired for the
        // CURRENT session at the pinned host; a refused or never-sent one is only discarded locally. Under overlapping
        // sign-ins this is best effort: endSession retires whichever session is current and the landed flag can be
        // misattributed (TC-4154). The proof's own failure is what the caller gets: a teardown or retire problem never
        // replaces it (a retire that fails is in nodeSignOutStatus()).
        const retireAtNodes = this.auth.hostedOwnerDelegateMayHaveLanded;
        await this.endSession({ retireAtNodes }).catch(() => undefined);
      } else if (attempt === this.latestSessionAttempt && this.config.allowHostedOwnerProof === true) {
        // A cancelled wallet or a refused prepared request leaves no half-made proof for a later restore to trip over.
        this.auth?.discardPendingHostedOwnerProof();
      }
      throw error;
    }
  }

  private async establishSignIn(epoch: number, performSignIn: () => Promise<SignInResult | void>, identity?: PreparedOpenKeyAuthorization["identity"]): Promise<SignInResult | void> {
    if (!this.signer || !this.tc) {
      throw new Error("Not signed in. Call signIn() first.");
    }

    // Do not replace the active session while its best-effort registry sync is
    // still issuing writes with that session's authority. That sync's remaining
    // work belongs to the session being replaced, so stop it before draining.
    this.pendingAccountRegistrySync?.controller.abort();
    await this.accountRegistryTail;

    // Ensure WASM is ready (critical for browser where WASM loads asynchronously)
    await this.wasmBindings.ensureInitialized?.();

    const address = canonicalizeAddress(identity?.address ?? await this.signer.getAddress());
    const chainId = identity?.chainId ?? await this.signer.getChainId();
    this.assertSessionEpoch(epoch, "Sign-in");
    const nextPrincipal = pkhDid(address, chainId);
    const priorPrincipal = this.replicaSessionPrincipal
      ?? (this.address ? pkhDid(this.address, this._chainId) : undefined);
    if (this.config.replication?.enabled && priorPrincipal && priorPrincipal !== nextPrincipal) {
      const denial = await this.denyReplicaGate({ reason: "account_switch", principal: priorPrincipal, next: nextPrincipal });
      // The old account's copy goes before the new account signs in; a new gate is minted afresh.
      if (denial) {
        await this.quiesceReplicaRuntime();
        await this.eraseReplicaLocalCopy("account_switch", denial.status);
      }
      this.replicaRestoreGate = denial?.status === "unguarded" ? "gate_unavailable" : "stamp_stale";
    }
    // Storage is one budget per account: another account starts with no known rejection.
    if (address !== this._address || chainId !== this._chainId) {
      this.storageFull.clear();
      this._requestLog?.clear();
    }
    this._address = address;
    this._chainId = chainId;

    // Reset services so they get recreated with new session
    this._kv = undefined;
    this._sql = undefined;
    this._duckdb = undefined;
    this._hooks = undefined;
    this._vault = undefined;
    this._encryption = undefined;
    this._namedKeyClient = undefined;
    this._keysUnavailable = [];
    this._baseVaults.clear();
    this._baseSecrets.clear();
    this._secrets.clear();
    this._spaceService = undefined;
    this._serviceContext = undefined;
    this.runtimePermissionGrants = [];
    this.signedSessionRoots = [];
    this.bootstrapSessions = [];
    this.confirmedHostedSpaceIds.clear();
    this._nodeFeatureProbes = new Map();
    this.sessionHosts.reset();
    void this.sessionRetireModule();
    this.hostedOwnedSpaceIds.clear();

    const signInAttempt = this.latestSessionAttempt;
    const previousReplicaGate = this.replicaRestoreGate;
    const previousReplicaStamp = this.replicaSessionStamp;
    this.replicaRestoreGate = undefined;
    this.replicaSessionStamp = undefined;
    let result: SignInResult | void;
    try {
      result = await performSignIn();
    } catch (error) {
      if (epoch === this.sessionEpoch && signInAttempt === this.latestSessionAttempt) {
        this.replicaRestoreGate = previousReplicaGate;
        this.replicaSessionStamp = previousReplicaStamp;
      }
      throw error;
    }
    this.assertSessionEpoch(epoch, "Sign-in");
    this.cancelOwnedSpaceHosts();
    this.syncResolvedHostFromAuth();
    // The first POST of a delegation is the only one that lists hosted spaces.
    for (const spaceId of (this.auth as NodeUserAuthorization).lastActivationActivatedSpaceIds ?? []) {
      this.hostedOwnedSpaceIds.add(spaceId);
    }

    // Bind the replacement services to the runtime dependencies active for
    // this sign-in and permanently retire anything captured from the previous
    // session. The authorization flow above remains transactional: a rejected
    // sign-in leaves the existing graph untouched.
    this.startRestoredReplica = undefined;
    this.replicationDelegateSession = undefined;
    this.replicaSessionPrincipal = pkhDid(address, chainId);
    this.replicationScopeError = undefined;
    // Keep the replica-only refusal recorded by establishReplicaStamp during sign-in.
    await this.quiesceReplicaRuntime();
    this.assertSessionEpoch(epoch, "Sign-in");
    const oldGraph = this._serviceGraph;
    this._serviceGraph = this.createServiceGraphLifetime();
    oldGraph.retire();
    this.tc.retireServices();

    // NodeUserAuthorization renames the constructor's "default" key when it
    // creates the signed-in session. Keep node-level key accessors in sync so
    // sessionDid and delegation flows use the active key instead of the old ID.
    const signedInSession = this.currentTinyCloudSession();
    if (signedInSession) {
      this.sessionKeyId = signedInSession.sessionKey;
      this.sessionKeyJwk = signedInSession.jwk;
    }

    // Initialize service context with session
    await this.initializeServices();
    this.assertSessionEpoch(epoch, "Sign-in");

    // Register the primary session's own recap as the highest-trust
    // (`provenance: "primary"`) runtime grant so it always wins invocation
    // selection over broader bootstrap/delegated grants (TC-111). Must run
    // after the primary session is established and after grants were cleared
    // above, so no dupes. `lastActivationSkippedSpaceIds` was already
    // populated by the auth layer's session activation inside `tc.signIn`
    // above, so the skipped-activation exclusion sees the real skip set here.
    const primarySession = this.currentTinyCloudSession();
    if (primarySession) {
      this.registerPrimarySessionGrant(primarySession);
      this.refreshRegistryOwner(pkhDid(primarySession.address, primarySession.chainId));
      this.refreshRegistryForCapabilities(this.getVerifiedSessionCapabilities());
      if (this.auth?.hostedOwnerProof?.status === "pending") {
        await this.confirmHostedOwnerProof(epoch);
      }
      // The activation says nothing about the primary space when both of its
      // lists are empty: ask the node with a read the session holds.
      if (this.auth?.spaceHosting === "unknown") {
        await this.checkSpaceHosting();
        this.assertSessionEpoch(epoch, "Sign-in");
      }
    }

    const bootstrapped = await this.bootstrapAccountIfNeeded();
    this.assertSessionEpoch(epoch, "Sign-in");
    // Bootstrap grants never join the runtime grants: they belong to the
    // bootstrap attempt alone. Bootstrap has now hosted the spaces this
    // session's first activation skipped, so rebuild the primary grant to
    // cover them.
    this.runtimePermissionGrants = this.runtimePermissionGrants.filter(
      (grant) => grant.provenance !== "primary",
    );
    if (primarySession) this.registerPrimarySessionGrant(primarySession);

    if (!this.auth?.hostedOwnerProof) await this.ensureRequestedEncryptionNetworks();
    this.assertSessionEpoch(epoch, "Sign-in");

    this._keysUnavailable = this.auth?.unavailableKeyPaths ?? [];
    if (this._keysUnavailable.length > 0) {
      this.notificationHandler.warning(`Named keys unavailable: ${this._keysUnavailable.join(", ")}`);
    }
    if (this.nodeFeatures.includes("encryption-named-keys-v1") && !this.auth?.hostedOwnerProof) {
      for (const manifest of this.auth?.capabilityRequest?.manifests ?? []) {
        for (const declaration of manifest.keys ?? []) {
          if ("path" in declaration && declaration.abilities.includes("key.create") &&
              !this._keysUnavailable.includes(declaration.path)) {
            try {
              await this.keys.ensureKey(declaration.path);
            } catch (error) {
              this._keysUnavailable.push(declaration.path);
              const code = error && typeof error === "object" && "code" in error &&
                typeof error.code === "string" && /^[A-Z_]+$/.test(error.code)
                ? error.code : "UNKNOWN";
              this.notificationHandler.warning(`Named key unavailable: ${declaration.path} (${code})`);
            }
            this.assertSessionEpoch(epoch, "Sign-in");
          }
        }
      }
    }

    if (
      !bootstrapped && !this.auth?.hostedOwnerProof &&
      this.config.manifest === undefined &&
      this.config.capabilityRequest === undefined
    ) {
      const spaceId = this.ownedSpaceId(SECRETS_SPACE);
      if (!this.auth?.registryRecordPresent || this.auth.allowsAutomaticSetup(spaceId)) {
        await this.ensureOwnedSpaceHostedById(spaceId);
      }
    }
    this.assertSessionEpoch(epoch, "Sign-in");

    if (!bootstrapped && !this.auth?.hostedOwnerProof) {
      // Best-effort and off the critical path (TC-998); callers that need the
      // registry written await waitForAccountRegistrySync().
      this.scheduleAccountRegistrySync();
    }

    this.notificationHandler.success("Successfully signed in");
    const warnings = result?.warnings;
    if (warnings !== undefined) return { warnings };
  }

  /**
   * Wait for the account-registry sync that {@link signIn} starts in the
   * background (account index, this app's manifest record, space list).
   * Resolves once it has finished, failed or hit its hang guard; it never
   * rejects, and failures are logged as warnings. `signIn()` does not wait for
   * it, so call this only when you need the registry written, or before a first
   * write against a SQLite-backed node older than 1.20.2 (TC-899).
   */
  async waitForAccountRegistrySync(): Promise<void> {
    await this.accountRegistryTail;
  }

  private ownedSpaceId(name: string): string {
    if (!this._address) {
      throw new Error("Cannot resolve owned space before sign-in");
    }
    return this.wasmBindings.makeSpaceId(this._address, this._chainId, name);
  }

  private async bootstrapAccountIfNeeded(): Promise<boolean> {
    this._bootstrapSkipped = false;
    this._bootstrapStatus = { skipped: false };
    this._freshEncryptionNetworkCreated = false;

    if (this.config.autoBootstrapAccount === false) {
      this._bootstrapStatus = { skipped: true, reason: "auto-bootstrap-disabled" };
      return false;
    }
    if (!this.auth || !this._address) {
      return false;
    }
    // A hosted-owner proof is not an account: nothing is provisioned for it.
    if (this.auth.hostedOwnerProof) {
      this._bootstrapStatus = { skipped: true, reason: "registry-scope-limited" };
      return false;
    }

    // Interactive signers (browser wallet / EIP-1193) prompt the user for
    // every signMessage() call. Running bootstrap through an interactive
    // signer would open 10+ sequential sign prompts. Skip client-side
    // bootstrap entirely: the server (OpenKey) handles bootstrap inside
    // POST /api/keys/{keyId}/sign before returning the first signature.
    if (isInteractiveSigner(this.config)) {
      console.debug(
        "[TinyCloudNode] bootstrap skipped: interactive signer detected. " +
        "Server-side bootstrap (OpenKey) is expected to have provisioned the account.",
      );
      this._bootstrapSkipped = true;
      this._bootstrapStatus = { skipped: true, reason: "interactive-signer" };
      return false;
    }

    const steps = bootstrapSteps(this._address, this._chainId);
    const auth = this.auth;
    if (auth.registryRecordPresent && steps.some((step) =>
      ("spaceId" in step && !auth.allowsAutomaticSetup(step.spaceId)) ||
      (step.kind === "encryption-network-create" && !auth.allowsAutomaticSetup(step.networkId)))) {
      this._bootstrapStatus = { skipped: true, reason: "registry-scope-limited" };
      return false;
    }
    const scope = this.createBootstrapScope();
    try {
      const decision = await this.resolveBootstrapDecision(steps);
      if (decision.action === "skip") {
        this._bootstrapStatus = { skipped: true, reason: "already-provisioned" };
        return false;
      }
      if (decision.mode === "repair" && this.ownStorageFull) {
        // A repair ends with the marker write, and a write was already
        // rejected because storage is full. Re-running it on every sign-in
        // only repeats rejected writes; it runs again once storage has room.
        this._bootstrapSkipped = true;
        this._bootstrapStatus = { skipped: true, reason: "storage-full" };
        return false;
      }

      const warnings = await this.runAccountBootstrap(steps, { mode: decision.mode }, scope);
      await this.writeBootstrapCompletionMarker(steps, scope);
      if (warnings.length > 0) {
        this._bootstrapStatus = { skipped: false, warnings };
        this.notificationHandler.warning(
          `Account bootstrap completed with warnings: ${warnings
            .map((w) => `${w.stepId} (${w.kind}: ${w.code})`)
            .join("; ")}`,
        );
      }
    } catch (err) {
      // Bootstrap is provisioning, not a precondition of the session the
      // user just signed: never fail signIn() because of it. Surface the
      // outcome instead so apps can offer a "finish account setup" action.
      const reason = err instanceof Error ? err.message : String(err);
      this._bootstrapSkipped = true;
      this._bootstrapStatus = { skipped: true, reason };
      this.notificationHandler.warning(
        `Account bootstrap did not complete: ${reason}`,
      );
      console.warn(`[TinyCloudNode] account bootstrap failed: ${reason}`);
      return false;
    } finally {
      // However the attempt ends, its grants end with it.
      scope.close();
    }
    return true;
  }

  private async resolveBootstrapDecision(steps: BootstrapStep[]): Promise<BootstrapDecision> {
    const enshrinedSpaceIds = new Set<string>();
    for (const step of steps) {
      if (step.kind === "session") {
        enshrinedSpaceIds.add(step.spaceId);
      }
    }
    const auth = this.auth;
    if (!auth) {
      throw new Error("Account bootstrap requires an active wallet session");
    }
    const accountSpaceId = this.ownedSpaceId(ACCOUNT_REGISTRY_SPACE);
    const skipped = auth.lastActivationSkippedSpaceIds;
    // Fresh blind-writes registry records; only an unhosted account space
    // proves the registry is empty.
    if (skipped.includes(accountSpaceId)) return { action: "run", mode: "fresh" };
    // Another canonical space is unhosted on an existing account (e.g. one
    // added after this account was bootstrapped): repair, never overwrite.
    if (skipped.some((spaceId) => enshrinedSpaceIds.has(spaceId))) {
      return { action: "run", mode: "repair" };
    }

    try {
      const markerPermission: PermissionEntry = {
        service: "tinycloud.kv",
        space: accountSpaceId,
        path: BOOTSTRAP_COMPLETION_MARKER_KEY,
        actions: ["get"],
      };

      if (!this.hasRuntimePermissions([markerPermission])) {
        return { action: "run", mode: "repair" };
      }

      const marker = await this.readBootstrapCompletionMarker();
      if (marker.ok) {
        if (this.isAcceptedBootstrapCompletionMarker(marker.data.data, steps.map((step) => step.id))) {
          return { action: "skip" };
        }
        return { action: "run", mode: "repair" };
      }

      if (
        marker.error.code === ErrorCodes.KV_NOT_FOUND &&
        this.markerReadIsUnhostedSpace(marker.error.meta)
      ) {
        return { action: "run", mode: "fresh" };
      }
    } catch (err) {
      // Marker decision and transport failures are unknown state: make one
      // bounded, idempotent repair attempt instead of treating them as
      // provisioned. Emit this separately from the repair result so callers
      // can diagnose the original decision failure.
      const reason = err instanceof Error ? err.message : String(err);
      this.notificationHandler.warning(
        `Account bootstrap decision failed; attempting one bounded repair: ${reason}`,
      );
      console.warn(`[TinyCloudNode] account bootstrap decision failed: ${reason}`);
      return { action: "run", mode: "repair" };
    }

    return { action: "run", mode: "repair" };
  }

  private async readBootstrapCompletionMarker() {
    return this.kvForSpace(this.ownedSpaceId(ACCOUNT_REGISTRY_SPACE)).get<unknown>(
      BOOTSTRAP_COMPLETION_MARKER_KEY,
    );
  }

  private async writeBootstrapCompletionMarker(
    steps: BootstrapStep[],
    scope: Pick<BootstrapScope, "kv">,
  ): Promise<void> {
    if (!this._address) {
      throw new Error("Bootstrap completion marker requires an active wallet session");
    }
    const canonicalStepIds = new Set(
      bootstrapSteps(this._address, this._chainId).map((step) => step.id),
    );
    const providedStepIds = new Set(steps.map((step) => step.id));
    if (
      canonicalStepIds.size !== providedStepIds.size ||
      [...canonicalStepIds].some((stepId) => !providedStepIds.has(stepId))
    ) {
      throw new Error("Bootstrap completion marker requires the canonical bootstrap step set");
    }

    const marker: BootstrapCompletionMarker = {
      v: BOOTSTRAP_COMPLETION_MARKER_VERSION,
      stepIds: [...canonicalStepIds],
      completedAt: new Date().toISOString(),
    };
    const written = await scope.kv(this.ownedSpaceId(ACCOUNT_REGISTRY_SPACE)).put(
      BOOTSTRAP_COMPLETION_MARKER_KEY,
      marker,
    );
    if (!written.ok) {
      throw Object.assign(
        new Error(`Failed to write bootstrap completion marker: ${written.error.message}`),
        { cause: written.error },
      );
    }
  }
  /**
   * A marker written before a canonical space was added triggers one bounded repair.
   */
  private isAcceptedBootstrapCompletionMarker(
    value: unknown,
    canonicalStepIds: readonly string[],
  ): boolean {
    // KV returns a text/plain value as a string; markers written from Node
    // were stored text/plain (TC-999).
    if (typeof value === "string") {
      try {
        value = JSON.parse(value);
      } catch {
        return false;
      }
    }
    if (typeof value !== "object" || value === null) return false;
    const entries = Object.entries(value);
    const markerValue = (name: string): unknown =>
      entries.find(([key]) => key === name)?.[1];
    const version = markerValue("v");
    const stepIds = markerValue("stepIds");
    return (
      typeof version === "number" &&
      Number.isInteger(version) &&
      ACCEPTED_MARKER_VERSIONS.some((acceptedVersion) => acceptedVersion === version) &&
      Array.isArray(stepIds) &&
      canonicalStepIds.every((stepId) => stepIds.includes(stepId))
    );
  }

  private markerReadIsUnhostedSpace(meta: Record<string, unknown> | undefined): boolean {
    return meta?.status === 404;
  }

  private async runAccountBootstrap(
    steps: BootstrapStep[],
    { mode }: { mode: "fresh" | "repair" } = { mode: "fresh" },
    scope: BootstrapScope,
  ): Promise<BootstrapWarning[]> {
    if (!this.auth || !this._address) {
      throw new Error("Account bootstrap requires an active wallet session");
    }

    const host = this.hosts[0] ?? this.config.host;
    if (!host) {
      throw new Error("Account bootstrap requires a TinyCloud host");
    }

    const auth = this.auth as NodeUserAuthorization;
    // Sign-out retires this graph; no further bootstrap step runs after that.
    const graph = this._serviceGraph;
    const sessions = new Map<BootstrapSpaceName, TinyCloudSession>();
    const rawAbilitiesBySpace = new Map<BootstrapSpaceName, Record<string, string[]>>();
    const warnings: BootstrapWarning[] = [];
    const primarySession = auth.tinyCloudSession;
    const defaultSpaceId = this.ownedSpaceId("default");
    const canReusePrimaryBootstrapSession =
      primarySession?.spaceId === defaultSpaceId &&
      auth.capabilityRequest === BOOTSTRAP_SESSION_REQUESTS.default;

    // Refuse before any bootstrap signature is requested.
    for (const step of steps) {
      if (step.kind === "host") await this.assertMayCreateSpace(step.spaceId);
    }

    for (const step of steps) {
      if (step.kind !== "session") continue;
      graph.assertActive();
      if (step.space === "default" && canReusePrimaryBootstrapSession && primarySession) {
        sessions.set(step.space, primarySession);
        continue;
      }
      const rawAbilities = step.rawAbilities;
      if (rawAbilities) {
        rawAbilitiesBySpace.set(step.space, rawAbilities);
      }
      let session: TinyCloudSession;
      try {
        session = await auth.createBootstrapSession({
          spaceId: step.spaceId,
          capabilityRequest: step.request ?? BOOTSTRAP_SESSION_REQUESTS[step.space],
          rawAbilities,
        });
      } catch (err) {
        // Abort immediately — do not cascade into remaining bootstrap steps.
        // A single clear error is surfaced instead of one error per space.
        throw Object.assign(
          new Error(
            `Account bootstrap aborted: signature rejected for space "${step.space}". ` +
            `Cause: ${err instanceof Error ? err.message : String(err)}`,
          ),
          { cause: err },
        );
      }
      sessions.set(step.space, session);
    }

    for (const step of steps) {
      if (step.kind !== "host") continue;
      graph.assertActive();
      const hosted = await auth.hostOwnedSpaceResult(step.spaceId, "bootstrap-host");
      if (!hosted.success) {
        throw Object.assign(
          new Error(`Failed to host bootstrap space ${step.spaceId}: ${describeHostFailure(hosted)}`),
          { cause: hosted },
        );
      }
    }

    await new Promise((resolve) => setTimeout(resolve, 100));

    for (const step of steps) {
      if (step.kind !== "activate") continue;
      graph.assertActive();
      const session = sessions.get(step.space);
      if (!session) {
        throw new Error(`Missing bootstrap session for ${step.space}`);
      }
      this.bootstrapSessions.push(session);
      const destinations = await this.routingDestinations(step.spaceId, "host", undefined, undefined,
        await sessionTouchesVault(session));
      let activated: SpaceHostResult | undefined;
      for (const destination of destinations) {
        try {
          await verifyResourceDestination(destination, globalThis.fetch.bind(globalThis));
          this.sessionHosts.add(destination.url);
          const result = await activateSessionWithHost(destination.url, session.delegationHeader, graph.signal);
          if (!result.success) throw Object.assign(new Error("Bootstrap activation failed"), { cause: result });
          activated = result;
        } catch (error) {
          graph.assertActive();
          throw error;
        }
      }
      if (!activated) throw new Error("Bootstrap space has no destination");
      // Signed out during activation: install nothing for the retired session.
      graph.assertActive();
      if (!activated.success || activated.skipped?.includes(step.spaceId)) {
        throw Object.assign(
          new Error(
            `Failed to activate bootstrap session for ${step.spaceId}: ${
              activated.success ? "space was skipped" : describeHostFailure(activated)
            }`,
          ),
          { cause: activated },
        );
      }
      scope.grants.push(this.bootstrapGrant(
        session,
        BOOTSTRAP_SESSION_REQUESTS[step.space],
        rawAbilitiesBySpace.get(step.space),
      ));
      this.hostedOwnedSpaceIds.add(step.spaceId);
    }

    for (const step of steps) {
      graph.assertActive();
      if (step.kind === "account-index-schema") {
        const ensured = await scope.account().index.ensure();
        if (!ensured.ok) {
          throw Object.assign(new Error(`Failed to create account index schema: ${ensured.error.message}`), { cause: ensured.error });
        }
      }

      if (step.kind === "seed-spaces") {
        const inputs = step.spaces.map((space) => ({
          spaceId: space.spaceId,
          name: space.name,
          ownerDid: this.did,
          type: "owned" as const,
          permissions: ["*"],
          status: "active" as const,
        }));
        if (mode === "fresh") {
          // Fresh batches because the registry is provably empty. Repair
          // preserves existing records and only creates missing spaces.
          const registered = await scope.account().spaces.registerBatch(inputs);
          if (!registered.ok) {
            throw Object.assign(
              new Error(`Failed to seed account spaces: ${registered.error.message}`),
              { cause: registered.error },
            );
          }
          const batchError = registered.data.recoveredFromBatchError;
          if (batchError) {
            warnings.push({
              stepId: step.id,
              kind: "batch-write-reconciled",
              code: batchError.code,
              message: batchError.message,
            });
          }
        } else {
          const ensured = await scope.account().spaces.registerMissing(inputs);
          if (!ensured.ok) {
            throw Object.assign(
              new Error(`Failed to seed account spaces: ${ensured.error.message}`),
              { cause: ensured.error },
            );
          }
        }
      }

      if (step.kind === "seed-applications") {
        const registered = await scope.account().applications.register(
          step.manifests.length > 0
            ? [...step.manifests]
            : TINYCLOUD_SECRETS_BOOTSTRAP_MANIFEST,
          // The write is an INSERT OR REPLACE and is safe to repeat during a
          // repair, so skip the manifest-hash pre-read.
          { assumeUnregistered: true },
        );
        if (!registered.ok) {
          throw Object.assign(new Error(`Failed to seed bootstrap applications: ${registered.error.message}`), { cause: registered.error });
        }
      }

      if (step.kind === "encryption-network-create") {
        // A repair probes before creating because the network may already
        // exist; a 409 remains a race guard in both modes.
        await this.ensureEncryptionNetworkIn(scope, step.networkId, { assumeMissing: mode === "fresh" });
        if (mode === "fresh") this._freshEncryptionNetworkCreated = true;
      }

      if (step.kind === "secret-records-schema") {
        const db = scope.sql(step.spaceId).db(step.database);
        const migrated = await db.migrations.apply({
          namespace: "tinycloud.secrets.records",
          migrations: [
            {
              id: "001_initial",
              sql: [...SECRET_RECORDS_SCHEMA],
            },
          ],
        });
        if (!migrated.ok) {
          throw Object.assign(
            new Error(`Failed to create secret_records schema: ${migrated.error.message}`),
            { cause: migrated.error },
          );
        }
      }
    }

    return warnings;
  }

  private bootstrapGrant(
    session: TinyCloudSession,
    request: { resources: readonly { service: string; space: string; path: string; actions: readonly string[] }[] },
    rawAbilities?: Record<string, string[]>,
  ): RuntimePermissionGrant {
    const operations: RuntimePermissionOperation[] = [];
    for (const resource of request.resources) {
      const service = resource.service.startsWith("tinycloud.")
        ? this.shortServiceName(resource.service)
        : resource.service;
      const spaceId = resource.space.startsWith("tinycloud:")
        ? resource.space
        : this.ownedSpaceId(resource.space);
      for (const action of resource.actions) {
        operations.push({
          spaceId,
          service,
          path: resource.path,
          action,
        });
      }
    }
    for (const [resource, actions] of Object.entries(rawAbilities ?? {})) {
      for (const action of actions) {
        operations.push({
          resource,
          service: "encryption",
          path: resource,
          action,
        });
      }
    }

    const expiresAt = extractSiweExpiration(session.siwe) ?? this.getSessionExpiry();
    const actions = [...new Set(operations.map((operation) => operation.action))];
    return {
      session: {
        delegationHeader: session.delegationHeader,
        delegationCid: session.delegationCid,
        spaceId: session.spaceId,
        verificationMethod: session.verificationMethod,
        jwk: session.jwk,
      },
      delegation: {
        cid: session.delegationCid,
        delegationHeader: session.delegationHeader,
        delegateDID: session.verificationMethod,
        delegatorDID: this.did,
        spaceId: session.spaceId,
        path: "",
        actions,
        expiry: expiresAt,
        allowSubDelegation: true,
        ownerAddress: session.address,
        chainId: session.chainId,
        host: this.config.host,
      },
      operations,
      expiresAt,
      provenance: "bootstrap",
    };
  }

  /**
   * A bootstrap attempt's private authority (see {@link BootstrapScope}). Its
   * graph stops with the current session's graph as well as on `close()`.
   */
  private createBootstrapScope(): BootstrapScope {
    const parent = this._serviceGraph;
    const grants: RuntimePermissionGrant[] = [];
    const invoke = this.invokeSelecting(grants);
    const invokeAny = this.invokeAnySelecting(grants);
    const nodeIdentities = createNodeIdentityCache();
    const routedFetch = this.createRoutedFetch(nodeIdentities, undefined, grants);
    const graph = new ServiceGraphLifetime(
      (...args) => {
        parent.assertActive();
        return invoke(...args);
      },
      (...args) => {
        parent.assertActive();
        return invokeAny(...args);
      },
      (url, init) => {
        parent.assertActive();
        return routedFetch(url, {
          ...init,
          // node-floor-ok: Node 20.3+; floor raise tracked in TC-4280
          signal: init?.signal ? AbortSignal.any([init.signal, parent.signal]) : parent.signal,
        });
      },
      (context) => this.observeServiceContext(context),
      this._requestLog,
      nodeIdentities,
    );
    const signedIn = (): { hosts: string[]; session: ServiceSession } => {
      const base = this._serviceContext;
      if (!base?.session) {
        throw new Error("Not signed in. Call signIn() first.");
      }
      return { hosts: base.hosts, session: base.session };
    };
    const contextFor = (spaceId: string): ServiceContext => {
      const base = signedIn();
      const context = graph.track(createServiceContext({
        requestSink: graph.requestSink,
        invoke: graph.invoke,
        invokeAny: graph.invokeAny,
        fetch: graph.fetch,
        hosts: base.hosts,
        telemetry: this.config.telemetry,
        retryPolicy: this.config.retryPolicy,
      }));
      context.setSession({ ...base.session, spaceId });
      return context;
    };
    const kv = (spaceId: string): IKVService => {
      const service = new KVService({});
      service.initialize(contextFor(spaceId));
      return service;
    };
    const sql = (spaceId: string): ISQLService => {
      const service = new SQLService({});
      service.initialize(contextFor(spaceId));
      return service;
    };
    let account: AccountService | undefined;
    return {
      grants,
      graph,
      kv,
      sql,
      account: () => {
        if (!account) {
          const base = signedIn();
          const spaces = new SpaceService({
            hosts: base.hosts,
            session: base.session,
            invoke: graph.invoke,
            fetch: graph.fetch,
            userDid: this.did,
            createKVService: kv,
          });
          account = this.createAccountService(() => spaces, sql);
        }
        return account;
      },
      close: () => {
        grants.length = 0;
        graph.retire();
      },
    };
  }

  /**
   * Map the base session's OWN recap into runtime permission operations.
   *
   * Uses the RAW `parseRecapFromSiwe` binding — NOT `parseRecapCapabilities`,
   * whose `normalizeSpace` collapses `tinycloud:pkh:...:<owner>:<space>` to a
   * bare short name and would conflate two owners' identically-named spaces.
   * We must keep the full owner-scoped URI so a synthetic primary grant can
   * never cover an operation on a different owner's space.
   *
   * Only top-level encryption network entries (`space: "encryption"` or
   * absent) become `resource` ops. A network-shaped path nested under a
   * data space remains a `spaceId` op, not raw network authority.
   * One op per action.
   *
   * Returns `[]` for session-only / restored-without-siwe modes and for any
   * unparseable SIWE — the primary grant is simply not registered in that case.
   */
  private recapOperationsFromSession(
    session: TinyCloudSession,
  ): RuntimePermissionOperation[] {
    const siwe = session.siwe;
    if (!siwe) {
      return [];
    }
    if (this._recapOperationsCache?.siwe === siwe) {
      return this._recapOperationsCache.operations;
    }
    let operations: RuntimePermissionOperation[] = [];
    try {
      const entries = this.parseRecapWithCaveats(siwe);
      if (Array.isArray(entries)) {
        operations = entries.flatMap((entry) => {
          const service = this.invocationServiceName(entry.service);
          return entry.actions.map((action) => ({
            ...(this.isEncryptionNetworkOperation(service, entry.path, entry.space)
              ? { resource: entry.path }
              : { spaceId: entry.space }),
            service,
            path: entry.path,
            action,
            caveats: cloneRecapCaveats(entry.caveats),
          }));
        });
      }
    } catch {
      operations = [];
    }
    this._recapOperationsCache = { siwe, operations };
    return operations;
  }

  /**
   * Register the base (primary) session's own recap as a synthetic runtime
   * grant tagged `provenance: "primary"` so it always out-ranks other covering
   * grants in {@link findGrantForOperations}. This closes the selection-design
   * hazard where a broad — possibly broken — bootstrap/delegated grant could
   * hijack an operation the primary session itself already authorized (TC-111).
   *
   * Two safety exclusions:
   *  - Ops whose space is in `lastActivationSkippedSpaceIds` are dropped: the
   *    node refused to activate those spaces this sign-in even though the recap
   *    claims them. Including them would let the synthetic primary out-rank a
   *    working grant and 401 (the "skipped-activation inverted hijack").
   *  - Encryption `resource` ops are kept as-is (space-independent).
   *
   * No-ops when nothing remains after exclusion. Callers (`signIn`,
   * `restoreSession`) clear `runtimePermissionGrants` first, so no dupes.
   */
  private registerPrimarySessionGrant(session: TinyCloudSession): void {
    const skipped = this.auth
      ? (this.auth as NodeUserAuthorization).lastActivationSkippedSpaceIds ?? []
      : [];
    const operations = this.recapOperationsFromSession(session).filter(
      (operation) =>
        operation.spaceId === undefined ||
        this.hostedOwnedSpaceIds.has(operation.spaceId) ||
        !skipped.some((spaceId) => this.spaceIdsEqual(spaceId, operation.spaceId!)),
    );
    if (operations.length === 0) {
      return;
    }

    const expiresAt = extractSiweExpiration(session.siwe) ?? this.getSessionExpiry();
    const actions = [...new Set(operations.map((operation) => operation.action))];
    this.runtimePermissionGrants.push({
      session: {
        delegationHeader: session.delegationHeader,
        delegationCid: session.delegationCid,
        spaceId: session.spaceId,
        verificationMethod: session.verificationMethod,
        jwk: session.jwk,
      },
      delegation: {
        cid: session.delegationCid,
        delegationHeader: session.delegationHeader,
        delegateDID: session.verificationMethod,
        delegatorDID: this.did,
        spaceId: session.spaceId,
        path: "",
        actions,
        expiry: expiresAt,
        allowSubDelegation: true,
        ownerAddress: session.address,
        chainId: session.chainId,
        host: this.config.host,
      },
      operations,
      expiresAt,
      provenance: "primary",
    });
  }

  private async writeManifestRegistryRecords(
    account: AccountService,
    signal: AbortSignal,
  ): Promise<void> {
    const request = this.capabilityRequest;
    if (!request || request.registryRecords.length === 0) {
      return;
    }
    if (!this.auth || !this.signer) {
      throw new Error("Manifest registry write requires wallet mode");
    }

    const accountSpaceId = this.ownedSpaceId(ACCOUNT_REGISTRY_SPACE);
    await this.ensureOwnedSpaceHostedById(accountSpaceId, signal);
    if (signal.aborted) throw signal.reason;
    const result = await account.applications.register(request.manifests);
    if (!result.ok) {
      throw Object.assign(
        new Error(`Failed to write manifest registry records: ${result.error.message}`),
        { cause: result.error },
      );
    }
  }

  private createAccountRegistryServices(
    context: ServiceContext,
    signal: AbortSignal,
  ): { account: AccountService; contexts: ServiceContext[] } {
    const session = context.session;
    if (!session) throw new Error("Account registry requires an active service session");
    const contexts: ServiceContext[] = [context];
    const accountSpaceId = this.ownedSpaceId(ACCOUNT_REGISTRY_SPACE);
    const createScopedContext = (spaceId: string): ServiceContext => {
      const scoped = this._serviceGraph.track(createServiceContext({
        requestSink: this._serviceGraph.requestSink,
        invoke: context.invoke,
        invokeAny: context.invokeAny,
        fetch: unrecordedFetchOf(context),
        hosts: context.hosts,
        telemetry: this.config.telemetry,
        retryPolicy: this.config.retryPolicy,
      }));
      scoped.setOperationAbortSignal(signal);
      scoped.setSession({ ...session, spaceId });
      contexts.push(scoped);
      return scoped;
    };

    const sql = new SQLService({});
    const sqlContext = createScopedContext(accountSpaceId);
    sql.initialize(sqlContext);
    const spaces = new SpaceService({
      hosts: context.hosts,
      session,
      resourceTransport: this.createResourceTransport(this._serviceGraph, session),
      invoke: context.invoke,
      fetch: (url, init) =>
        context.fetch(url, {
          ...init,
          signal: init?.signal
            // node-floor-ok: Node 20.3+; floor raise tracked in TC-4280
            ? AbortSignal.any([init.signal, signal])
            : signal,
        }),
      userDid: this.did,
      createKVService: (spaceId) => {
        const kv = new KVService({});
        kv.initialize(createScopedContext(spaceId));
        return kv;
      },
    });

    return {
      contexts,
      account: new AccountService({
        getDid: () => this.did,
        getHost: () => context.hosts[0] ?? this.config.host!,
        getPrimarySpaceId: () => session.spaceId,
        getAccountSpaceId: () => accountSpaceId,
        getSpaces: () => spaces,
        getAccountDb: () => sql.db("account"),
        ensureAccountSpaceHosted: () =>
          this.ensureOwnedSpaceHostedById(accountSpaceId, signal),
        canWriteAccountIndex: () => this.canWriteAccountIndex(),
      }),
    };
  }

  /** Set once per process: the registry sync was skipped for want of account access. */
  private static accountRegistrySkipLogged = false;

  private scheduleAccountRegistrySync(): void {
    const session = this.currentTinyCloudSession();
    if (!session || this.pendingAccountRegistrySync?.session === session) {
      return;
    }
    // Index and registry writes would only be refused while this account's
    // storage is full; they run again on a sign-in after it has room.
    if (this.ownStorageFull) {
      return;
    }
    // Index and registry writes need both session authority and a published writable account route.
    if (!this.currentSessionCoversAccountRegistry() ||
        (this.auth?.registryRecordPresent && !this.auth.allowsAutomaticSetup(this.ownedSpaceId(ACCOUNT_REGISTRY_SPACE)))) {
      if (!TinyCloudNode.accountRegistrySkipLogged) {
        TinyCloudNode.accountRegistrySkipLogged = true;
        // Registry sync skipped: account authority or its writable route is absent. Event name and
        // message stay short because web-sdk bundles this file under a zero-headroom size ceiling.
        tinyCloudDebugLogger.log("registry.skip");
      }
      return;
    }

    const controller = new AbortController();
    const deadline = setTimeout(
      () => controller.abort(new DOMException("Account registry deadline exceeded", "TimeoutError")),
      this.accountRegistryDeadlineMs,
    );
    const promise = this.enqueueAccountRegistryOperation(session, async () => {
      const sharedContext = this._serviceContext;
      if (!sharedContext) return;
      const context = this._serviceGraph.track(createServiceContext({
        requestSink: this._serviceGraph.requestSink,
        invoke: sharedContext.invoke,
        invokeAny: sharedContext.invokeAny,
        fetch: unrecordedFetchOf(sharedContext),
        hosts: sharedContext.hosts,
        telemetry: this.config.telemetry,
        retryPolicy: this.config.retryPolicy,
      }));
      context.setOperationAbortSignal(controller.signal);
      const current = this.currentTinyCloudSession();
      if (!current) return;
      context.setSession({
        delegationHeader: current.delegationHeader,
        delegationCid: current.delegationCid,
        spaceId: current.spaceId,
        verificationMethod: current.verificationMethod,
        jwk: current.jwk,
      });
      const registry = this.createAccountRegistryServices(context, controller.signal);
      let indexWarningLogged = false;
      try {
        await this.withAccountRegistryRetry(async () => {
          // Re-check before each write: storage may have been found full while
          // this sync waited in the queue, or by the step just before.
          if (controller.signal.aborted) throw controller.signal.reason;
          if (this.currentTinyCloudSession() !== session || this.ownStorageFull) return;
          let indexFailure: unknown;
          try {
            const index = await registry.account.index.ensure();
            if (!index.ok) indexFailure = index.error;
          } catch (error) {
            indexFailure = error;
          }
          if (controller.signal.aborted) throw controller.signal.reason;
          if (this.currentTinyCloudSession() !== session || this.ownStorageFull) return;
          if (indexFailure !== undefined && !indexWarningLogged) {
            indexWarningLogged = true;
            console.warn(
              "TinyCloud account index initialization failed; continuing registry sync",
              accountIndexWarningDiagnostic(indexFailure),
            );
          }

          await this.writeManifestRegistryRecords(registry.account, controller.signal);
          if (controller.signal.aborted) throw controller.signal.reason;
          if (this.currentTinyCloudSession() !== session || this.ownStorageFull) return;

          if (this.currentSessionCanListSpaces()) {
            const result = await registry.account.spaces.syncAccessible();
            if (controller.signal.aborted) throw controller.signal.reason;
            if (!result.ok) {
              throw Object.assign(
                new Error(`Failed to sync account spaces: ${result.error.message}`),
                { cause: result.error },
              );
            }
          }
          // Recap sessions without tinycloud.space/list cannot use syncAccessible.
        }, controller.signal);
      } finally {
        for (const operationContext of registry.contexts) {
          operationContext.retire();
        }
        clearTimeout(deadline);
      }
    });
    this.pendingAccountRegistrySync = { session, promise, controller };
    const settle = () => {
      clearTimeout(deadline);
      if (this.pendingAccountRegistrySync?.promise === promise) {
        this.pendingAccountRegistrySync = undefined;
      }
    };
    void promise.then(settle, (error: unknown) => {
      settle();
      console.warn("TinyCloud account registry sync failed", error);
    });
  }

  private enqueueAccountRegistryOperation(
    session: TinyCloudSession,
    task: () => Promise<void>,
  ): Promise<void> {
    const operation = this.accountRegistryTail.then(async () => {
      if (this.currentTinyCloudSession() === session) {
        await task();
      }
    });
    this.accountRegistryTail = operation.catch(() => {});
    return operation;
  }

  /**
   * Whether the current primary session may invoke `tinycloud.space/list`.
   *
   * A session with NO parseable recap (session-only / restored-without-siwe)
   * yields zero recap operations — we preserve today's behavior and let
   * `syncAccessible()` run. A session whose parseable recap has entries but
   * none granting `tinycloud.space/list` cannot list owned spaces; the guard
   * skips. Every wallet SIWE session in this stack carries a recap (manifest
   * sessions and the default non-manifest recap alike), and none grant
   * `space/list`, so all of them skip.
   *
   * Reuses the TC-111 {@link recapOperationsFromSession} primitive — no second
   * recap parser.
   */
  private currentSessionCanListSpaces(): boolean {
    const session = this.currentTinyCloudSession();
    const operations = session
      ? this.recapOperationsFromSession(session)
      : [];
    if (operations.length === 0) {
      return true;
    }
    return operations.some(
      (operation) =>
        operation.service === "space" &&
        this.actionContains(operation.action, "tinycloud.space/list"),
    );
  }

  /**
   * Whether the current primary session's recap covers the account index
   * writes (`tinycloud.sql` write and schema on the owned account space's
   * `account` database). A session with no parseable recap attempts them.
   */
  private canWriteAccountIndex(): boolean {
    const session = this.currentTinyCloudSession();
    const operations = session ? this.recapOperationsFromSession(session) : [];
    if (operations.length === 0) {
      return true;
    }
    return ["tinycloud.sql/write", "tinycloud.sql/schema"].every((action) =>
      operations.some((granted) =>
        this.operationCovers(granted, {
          spaceId: this.ownedSpaceId(ACCOUNT_REGISTRY_SPACE),
          service: "sql",
          path: "account",
          action,
        }),
      ),
    );
  }

  /**
   * Whether the current primary session's recap covers the account index read
   * (`tinycloud.sql/read` on the owned account space's `account` database),
   * the first call of every registry sync. As in
   * {@link currentSessionCanListSpaces}, a session with no parseable recap
   * keeps today's behavior.
   */
  private currentSessionCoversAccountRegistry(): boolean {
    const session = this.currentTinyCloudSession();
    const operations = session ? this.recapOperationsFromSession(session) : [];
    if (operations.length === 0) {
      return true;
    }
    const indexRead: RuntimePermissionOperation = {
      spaceId: this.ownedSpaceId(ACCOUNT_REGISTRY_SPACE),
      service: "sql",
      path: "account",
      action: "tinycloud.sql/read",
    };
    return operations.some((granted) => this.operationCovers(granted, indexRead));
  }

  private async withAccountRegistryRetry(
    task: () => Promise<void>,
    signal: AbortSignal,
  ): Promise<void> {
    const delays = [250, 1_000, 3_000];
    // A newer sign-in superseding this sync is routine; only the hang guard warns.
    const stopped = (detail: unknown) => {
      if (signal.reason instanceof DOMException && signal.reason.name === "TimeoutError") {
        console.warn("TinyCloud account registry sync stopped: deadline exceeded", detail);
      }
    };
    let lastError: unknown;
    for (let attempt = 0; attempt < delays.length; attempt += 1) {
      if (signal.aborted) {
        stopped(signal.reason);
        return;
      }
      try {
        await task();
        return;
      } catch (error) {
        if (signal.aborted) {
          stopped(error);
          return;
        }
        // Authorization verdicts are deterministic, not transient: retrying a
        // 401/403 only re-emits the doomed request (the 2026-07-03 recap-storm
        // incident). The typed status/code decides whatever the body says;
        // the message pattern is only a fallback for untyped errors. Warn once
        // and stop; generic errors still get the full retry budget below.
        const verdict = authorizationVerdictOf(error);
        const message = error instanceof Error ? error.message : String(error);
        const isAuthorizationVerdict = verdict === undefined
          ? /^(?:Unauthorized Action\b|(?:(?:request failed|HTTP request failed|status(?: code)?|response status)\s*:\s*)?(?:HTTP\s*)?(?:401|403)\b)/i.test(message)
          : verdict !== "other";
        if (isAuthorizationVerdict) {
          console.warn(
            "TinyCloud account registry sync stopped: authorization verdict is not retryable",
            error,
          );
          return;
        }
        // A full account space stays full until the owner frees space or
        // upgrades, so retrying only repeats a rejected write. The wrapped
        // SDK error decides; the message is the fallback for untyped errors.
        if (
          isStorageFullError(error as { code?: string }) ||
          isStorageFullError((error as { cause?: { code?: string } } | null)?.cause) ||
          message.includes(STORAGE_FULL_MESSAGE) ||
          message.includes(STORAGE_WRITE_TOO_LARGE_MESSAGE)
        ) {
          console.warn(
            "TinyCloud account registry sync stopped: storage is full",
            error,
          );
          return;
        }
        // The node's busy and timeout answers reach here after the SDK has
        // retried them under its retry policy and the node's Retry-After. A
        // second loop would multiply the requests a busy node gets (up to 12
        // per write instead of 4), so stop; the next sync tries again.
        if (isSdkRetriedNodeAnswer(error)) {
          console.warn(
            "TinyCloud account registry sync stopped: the node is busy; the SDK already retried it",
            error,
          );
          return;
        }
        lastError = error;
        if (attempt < delays.length - 1) {
          await new Promise<void>((resolve, reject) => {
            const timer = setTimeout(() => {
              signal.removeEventListener("abort", onAbort);
              resolve();
            }, delays[attempt]);
            const onAbort = () => {
              clearTimeout(timer);
              signal.removeEventListener("abort", onAbort);
              reject(signal.reason);
            };
            signal.addEventListener("abort", onAbort, { once: true });
          }).catch((error) => {
            if (!signal.aborted) throw error;
          });
        }
      }
    }
    console.warn(
      "TinyCloud account registry sync failed after retries",
      lastError,
    );
  }

  private requestedEncryptionNetworkIds(): string[] {
    const request = this.capabilityRequest;
    if (!request) {
      return [];
    }

    const networkIds = new Set<string>();
    for (const resource of request.resources) {
      if (
        resource.service === ENCRYPTION_PERMISSION_SERVICE &&
        resource.path.startsWith("urn:tinycloud:encryption:") &&
        resource.actions.includes(DECRYPT_ACTION)
      ) {
        const parsed = resource.path.includes("/")
          ? parseEncryptionResource(resource.path)
          : { ...parseNetworkId(resource.path), kind: "network" as const };
        if (parsed.kind === "network") networkIds.add(resource.path);
      }
    }
    return [...networkIds];
  }

  private async ensureRequestedEncryptionNetworks(): Promise<void> {
    if (!this.signer || !this.auth) {
      return;
    }

    for (const networkId of this.requestedEncryptionNetworkIds()) {
      const parsed = parseNetworkId(networkId);
      if (!didPrincipalMatches(parsed.ownerDid, this.did)) {
        continue;
      }
      if (this.config.manifest === undefined && this.config.capabilityRequest === undefined &&
          this.auth.registryRecordPresent && !this.auth.allowsAutomaticSetup(networkId)) continue;
      await this.ensureEncryptionNetwork(networkId);
    }
  }

  /**
   * Ensure one of this user's owned spaces is hosted, at most once per space
   * per sign-in.
   *
   * Account bootstrap funnels six calls through here (via
   * `AccountService.ensureAccountSpaceHosted`), and each one re-submits
   * `activateSessionWithHost` with the *primary* session. That session's recap
   * covers only `default` and `secrets`, so the account space appears in
   * neither `activated` nor `skipped` and the guard below returns immediately
   * — the repeat calls cannot change the outcome, they only cost round trips.
   *
   * The memo is per sign-in ({@link confirmedHostedSpaceIds} is cleared in
   * `signIn`) and only records confirmed successes. A wrong skip is
   * self-revealing: the next write to the space fails immediately and loudly
   * with `404 Space not found`.
   */
  private async ensureOwnedSpaceHostedById(spaceId: string, signal?: AbortSignal): Promise<void> {
    if (!this.auth) {
      throw new Error("Owned space hosting requires wallet mode");
    }

    const session = this.auth.tinyCloudSession;
    if (!session) {
      throw new Error("Owned space hosting requires an active session");
    }

    await this.assertMayCreateSpace(spaceId);
    if (this.auth.registryRecordPresent) {
      const hosted = await this.hostOwnedSpaceOnce(spaceId, signal);
      if (!hosted.success) throw Object.assign(new Error(`Failed to activate listed space ${spaceId}: ${describeHostFailure(hosted)}`), { cause: hosted });
      if (this.auth.tinyCloudSession === session) this.confirmedHostedSpaceIds.add(spaceId);
      return;
    }

    if (this.confirmedHostedSpaceIds.has(spaceId) || this.hostedOwnedSpaceIds.has(spaceId)) {
      return;
    }

    const host = this.hosts[0] ?? this.config.host;
    if (!host) {
      throw new Error("Owned space hosting requires a TinyCloud host");
    }

    const activationHost = await sessionTouchesVault(session) ? endToEndNodeHost(host) : host;
    this.sessionHosts.add(activationHost);
    const activation = await activateSessionWithHost(activationHost, session.delegationHeader, signal);
    if (activation.success && !activation.skipped?.includes(spaceId)) {
      this.confirmedHostedSpaceIds.add(spaceId);
      return;
    }

    if (!activation.success && activation.status !== 404) {
      throw Object.assign(
        new Error(`Failed to check owned space ${spaceId}: ${describeHostFailure(activation)}`),
        { cause: activation },
      );
    }

    await this.assertMayCreateSpace(spaceId);
    if (signal?.aborted) throw signal.reason;
    const created = await this.hostOwnedSpaceOnce(spaceId, signal);
    if (!created.success) {
      throw Object.assign(
        new Error(`Failed to create owned space ${spaceId}: ${describeHostFailure(created)}`),
        { cause: created },
      );
    }

    if (signal?.aborted) throw signal.reason;

    const retry = await activateSessionWithHost(activationHost, session.delegationHeader, signal);
    if (!retry.success || retry.skipped?.includes(spaceId)) {
      throw Object.assign(
        new Error(
          `Failed to activate session after creating owned space ${spaceId}: ${
            retry.success ? "space was skipped" : describeHostFailure(retry)
          }`,
        ),
        { cause: retry },
      );
    }
    // A host that finishes after a session replacement says nothing about the new session.
    if (this.auth.tinyCloudSession === session) {
      this.confirmedHostedSpaceIds.add(spaceId);
      this.hostedOwnedSpaceIds.add(spaceId);
    }
  }

  /**
   * Host one of this user's owned spaces by name (e.g. `"applications"`).
   *
   * Resolves the name to the owned space URI
   * (`tinycloud:pkh:eip155:<chain>:<addr>:<name>`) and registers it on the
   * server via the host-SIWE delegation flow, so subsequent KV/SQL writes to
   * that space succeed instead of returning `404 - Space not found`. The
   * caller is the root authority of their own owned spaces, so no additional
   * delegation is required.
   *
   * Unlike {@link ensureOwnedSpaceHostedById}, this always submits the host
   * delegation rather than inferring hosting from session activation: a space
   * the current session has never referenced is reported neither as
   * `activated` nor `skipped`, so activation-based detection would wrongly
   * skip the host. The host SIWE is idempotent server-side, so re-hosting an
   * existing space is a safe no-op. Must be called after {@link signIn}.
   *
   * @param name - The owned space name (e.g. `"applications"`).
   * @returns The hosted space URI.
   */
  async hostOwnedSpace(name: string): Promise<string> {
    const session = this.auth?.tinyCloudSession;
    if (!this.auth || !session) {
      throw new Error("Not signed in. Call signIn() first.");
    }

    const spaceId = this.ownedSpaceId(name);

    const host = this.hosts[0] ?? this.config.host;
    if (!host) {
      throw new Error("Owned space hosting requires a TinyCloud host");
    }

    const hosted = await this.hostOwnedSpaceOnce(spaceId);
    if (!hosted.success) {
      throw Object.assign(
        new Error(`Failed to host owned space ${spaceId}: ${describeHostFailure(hosted)}`),
        { cause: hosted },
      );
    }

    // Re-activate the session so it covers the newly hosted space, and prove
    // the session can actually use it before reporting success: a successful
    // /delegate that still lists the space under `skipped` means it is not
    // hosted for this session.
    if (!this.auth.registryRecordPresent) {
      const activationHost = await sessionTouchesVault(session) ? endToEndNodeHost(host) : host;
      this.sessionHosts.add(activationHost);
      const activation = await activateSessionWithHost(activationHost, session.delegationHeader);
      if (!activation.success || activation.skipped?.includes(spaceId)) {
        throw Object.assign(
          new Error(
            `Failed to activate session for owned space ${spaceId}: ${
              activation.success ? "space was skipped" : describeHostFailure(activation)
            }`,
          ),
          { cause: activation },
        );
      }
    }
    if (this.auth?.tinyCloudSession === session) this.hostedOwnedSpaceIds.add(spaceId);

    try {
      await this.enqueueAccountRegistryOperation(session, async () => {
        await this.account.spaces.register({
          spaceId,
          name,
          ownerDid: this.did,
          type: "owned",
          permissions: ["*"],
          status: "active",
        });
      });
    } catch {
      // Registry write is best-effort; the space is hosted regardless.
    }

    return spaceId;
  }

  /**
   * Ensure one of this user's owned spaces (e.g. `"secrets"`) is hosted on the
   * server.
   *
   * At sign-in, a full-authority session auto-hosts the owner's `secrets`
   * space, but a session created with a manifest / capabilityRequest does not.
   * Such a session can therefore hold valid `tinycloud.kv/*` capabilities for
   * the owned `secrets` space yet still fail its first scoped
   * `secrets.put(...)` with `404 Space not found`, because the space was never
   * registered on the node.
   *
   * Calling this resolves `name` to the owner's owned-space URI
   * (`tinycloud:pkh:eip155:<chain>:<addr>:<name>`). It returns WITHOUT
   * submitting a host delegation when the space is known to be hosted: the
   * sign-in activation listed it as `activated` (any space the session's recap
   * covers), this session already hosted it, or the account-space spaces
   * registry (`account/spaces/{space_id}`, the canonical KV source of truth,
   * fronted by a best-effort SQLite index) has its record. Otherwise it falls
   * through to {@link hostOwnedSpace}, which asks for a signature; a host
   * already in flight for the same space (e.g. from the background registry
   * sync) is shared rather than asked for twice.
   *
   * Hosting is still needed when the space really isn't hosted, or when the
   * session's recap doesn't cover it and the registry has no record; the host
   * SIWE is idempotent server-side. Must be called after {@link signIn}.
   *
   * Current signed per-space membership is checked before both automatic and
   * explicit hosting. Registered replicas use the session grant; no-entry
   * onboarding retains the host-SIWE flow.
   *
   * @param name - The owned space name (e.g. `"secrets"`).
   * @returns The hosted owned-space URI.
   */
  async ensureOwnedSpaceHosted(name: string): Promise<string> {
    if (!this.auth || !this.auth.tinyCloudSession) {
      throw new Error("Not signed in. Call signIn() first.");
    }

    const spaceId = this.ownedSpaceId(name);
    await this.assertMayCreateSpace(spaceId);

    if (this.hostedOwnedSpaceIds.has(spaceId) || await this.isOwnedSpaceRegistered(spaceId)) {
      return spaceId;
    }

    return this.hostOwnedSpace(name);
  }

  /** Refresh full-space membership before any automatic or explicit hosting. */
  private async assertMayCreateSpace(spaceId: string): Promise<void> {
    await this.routingDestinations(spaceId, "host");
  }

  /** Registry-policy settings shared by every authorization this client creates. */
  private registryPolicyConfig(): Pick<
    TinyCloudNodeConfig,
    "registryPolicy" | "newUserHost" | "registryChainId" | "registrySequenceStore" | "registryCacheStore" | "registryVerdictCache" | "onNodeNotFound" | "onRegistryFallback"
  > & { registryNoEntryHosts: readonly string[] } {
    const { registryPolicy, newUserHost, registryChainId, registrySequenceStore, registryCacheStore, registryVerdictCache, onNodeNotFound, onRegistryFallback } = this.config;
    return { registryPolicy, newUserHost, registryChainId, registrySequenceStore, registryCacheStore, registryVerdictCache, onNodeNotFound, onRegistryFallback,
      registryNoEntryHosts: this.trustedNoEntryHosts };
  }

  /**
   * Submit the host delegation for an owned space, sharing one in-flight
   * request (and so one approval) between concurrent callers in this session,
   * such as the background registry sync and {@link ensureOwnedSpaceHosted}.
   * Each caller's `signal` releases only its own wait; the request itself is
   * cancelled once no caller is left waiting, or when the session is replaced
   * ({@link cancelOwnedSpaceHosts}), so a late approval is discarded.
   */
  private hostOwnedSpaceOnce(spaceId: string, signal?: AbortSignal): Promise<SpaceHostResult> {
    // An aborted caller must neither open an approval nor leave a rejection unhandled.
    if (signal?.aborted) return Promise.reject(signal.reason);
    let entry = this.ownedSpaceHosts.get(spaceId);
    if (!entry) {
      const controller = new AbortController();
      const promise = (this.auth as NodeUserAuthorization).hostOwnedSpaceResult(spaceId, undefined, controller.signal);
      const created = { promise, controller, waiters: 0 };
      this.ownedSpaceHosts.set(spaceId, created);
      const forget = () => {
        if (this.ownedSpaceHosts.get(spaceId) === created) this.ownedSpaceHosts.delete(spaceId);
      };
      promise.then(forget, forget);
      entry = created;
    }
    if (!signal) {
      // A caller without a signal waits to the end, so the request is never cancelled for it.
      entry.waiters = Number.POSITIVE_INFINITY;
      return entry.promise;
    }
    entry.waiters += 1;
    const shared = entry;
    // node-sdk's lib target predates Promise.withResolvers.
    return new Promise<SpaceHostResult>((resolve, reject) => {
      const onAbort = () => {
        reject(signal.reason);
        shared.waiters -= 1;
        if (shared.waiters !== 0) return;
        shared.controller.abort(signal.reason);
        // A caller arriving now must start a fresh request, not join the cancelled one.
        if (this.ownedSpaceHosts.get(spaceId) === shared) this.ownedSpaceHosts.delete(spaceId);
      };
      signal.addEventListener("abort", onAbort, { once: true });
      shared.promise.then(resolve, reject).finally(() => signal.removeEventListener("abort", onAbort));
    });
  }

  /** Session replacement: cancel the replaced session's in-flight hosts and forget them. */
  private cancelOwnedSpaceHosts(): void {
    for (const { controller } of this.ownedSpaceHosts.values()) controller.abort();
    this.ownedSpaceHosts.clear();
  }

  /** Resolve and authenticate the owner encoded by an owned-space URI. */
  credentialSpaceOwnerDid(spaceId: string): string {
    const ownerDid = this.ownerDidFromSpaceId(spaceId);
    if (ownerDid === undefined || !didPrincipalMatches(ownerDid, this.did)) {
      throw new Error("Credential space owner does not match the active TinyCloud owner");
    }
    return ownerDid;
  }

  /**
   * Check whether an owned space is already registered/hosted by consulting the
   * account spaces registry.
   *
   * Source of truth is the canonical KV registry record
   * `account/spaces/{space_id}`, read here via `account.spaces.get(spaceId)`.
   * The KV path is used (rather than `syncAccessible()`) because it works under
   * a manifest/recap session with NO extra prompt: the composed manifest recap
   * already grants `tinycloud.kv get/list` on the account space `spaces/`
   * prefix, whereas `syncAccessible()` depends on `tinycloud.space/list`, which
   * a recap session does not hold. Before reading, it consults the fast SQLite
   * index (`account.index.spaces.list()`) as a best-effort short-circuit; on a
   * cold index (`no such table: spaces`) or any other index failure it falls
   * back to the canonical KV read.
   *
   * This is a best-effort optimization. ANY failure of the check path (missing
   * table, KV error, missing record, thrown exception) resolves to `false` so
   * the caller falls through to hosting — per the directive, "if it fails in any
   * way then create the space".
   */
  private async isOwnedSpaceRegistered(spaceId: string): Promise<boolean> {
    // Best-effort fast path: the SQLite index. Only trust a positive hit; treat
    // misses/empties/errors/throws (e.g. a cold `no such table: spaces`) as
    // inconclusive and fall through to the canonical KV read.
    try {
      const indexed = await this.account.index.spaces.list();
      if (indexed.ok && indexed.data.some((space) => space.spaceId === spaceId)) {
        return true;
      }
    } catch {
      // Cache miss/error — fall back to canonical below.
    }

    // Canonical: the `account/spaces/{space_id}` KV record. This is the registry
    // source of truth and is recap-readable. Any failure here (missing record,
    // KV error, throw) resolves to "not registered" so the caller hosts.
    try {
      const record = await this.account.spaces.get(spaceId);
      return record.ok;
    } catch {
      return false;
    }
  }

  /**
   * Restore a previously established session from stored delegation data.
   *
   * This is used by the CLI to restore a session that was created via the
   * browser-based delegation flow (OpenKey `/delegate` page). Instead of
   * signing in with a private key, it injects the delegation data directly.
   * A session without persisted SIWE proof is also refused locally once its
   * compact UCAN's signed expiry has passed, before host resolution.
   *
   * @param sessionData - The stored delegation data from the browser flow
   */
  async restoreSession(sessionData: {
    delegationHeader: { Authorization: string };
    delegationCid: string;
    spaceId: string;
    /** Additional capability spaces persisted with the primary session. */
    spaces?: Record<string, string>;
    jwk: object;
    verificationMethod: string;
    address?: string;
    chainId?: number;
    /**
     * The SIWE message that authorized this session. Required for
     * downstream operations that need the session's expiry (e.g.
     * {@link grantRuntimePermissions}). When omitted the SDK can still
     * invoke services with the existing delegation, but anything that
     * reads `auth.tinyCloudSession.siwe` will treat the session as
     * expired-at-epoch-zero.
     */
    siwe?: string;
    /**
     * The wallet/OpenKey signature over `siwe`. When any signed-session
     * metadata is restored, this is required and verified in WASM before
     * local ReCap or expiry authority is installed.
     */
    signature?: string;
    /**
     * Persisted policy expiry. Required when an otherwise valid SIWE omits
     * `Expiration Time`; restore never invents a new renewable lifetime.
     */
    expiresAt?: string;
    /**
     * Persisted node origins are no-entry hints only. Restore resolves the
     * current signed entry before selecting any data destination.
     */
    tinycloudHosts?: string[];
    /** Hosts the session's delegations were posted to (sdk-core `activatedHosts`); sign-out retires the key on each. */
    activatedHosts?: string[];
    /**
     * Replica gate stamp persisted at sign-in (sdk-core `replicaStamp`).
     * Validated against the node account gate only when replication is
     * enabled; ignored otherwise. Absent or null is refused when replication
     * is enabled (`not_established`).
     */
    replicaStamp?: { incarnation: string; lifecycleEpoch: number } | null;
  }): Promise<void> {
    return this.restoreSessionInternal(sessionData);
  }

  private async restoreSessionInternal(
    sessionData: Parameters<TinyCloudNode["restoreSession"]>[0],
    renewalRestore?: { allowExpired: true; effectiveExpiry?: Date },
  ): Promise<void> {
    // Read synchronously: a sign-out called after this restore started wins,
    // while a sign-out already in progress finishes before it starts.
    const epoch = this.sessionEpoch;
    ++this.latestSessionAttempt;
    await this.signOutInFlight;
    // Ensure WASM is ready (critical for browser where WASM loads asynchronously)
    await this.wasmBindings.ensureInitialized?.();

    // Build every part of the restored state against a disposable manager.
    // Nothing live is touched until the commit below.
    let restoredJwk: object;
    try {
      restoredJwk = clonePersistedSessionJwk(sessionData.jwk);
    } catch {
      throw new InvalidRestoredSessionError("Persisted session has an invalid private Ed25519 session key.");
    }
    if (
      sessionData.chainId !== undefined &&
      (!Number.isSafeInteger(sessionData.chainId) || sessionData.chainId <= 0)
    ) {
      throw new InvalidRestoredSessionError("Persisted session chain ID must be a positive safe integer.");
    }
    const stagedManager = this.wasmBindings.createSessionManager();
    const stagedReplace = stagedManager.replaceSessionKey;
    const liveKeys = this.sessionManager.listSessionKeys;
    const stagedKeys = stagedManager.listSessionKeys;
    if (
      typeof stagedReplace !== "function" ||
      typeof liveKeys !== "function" ||
      typeof stagedKeys !== "function"
    ) {
      throw new UnsupportedSessionRestoreError();
    }
    let stagedKeyId: string;
    let stagedJwk: object;
    let canonicalVerificationMethod: string;
    // Replacing a primary signer without a complete key inventory silently
    // loses receive/share keys. Require the capability rather than guessing.
    const keyIds = liveKeys.call(this.sessionManager);
    if (!Array.isArray(keyIds) || !keyIds.every((keyId) => typeof keyId === "string")) {
      throw new UnsupportedSessionRestoreError("it cannot reliably enumerate every live session signer");
    }
    for (const keyId of keyIds) {
      if (keyId === this.sessionKeyId) continue;
      const jwk = this.sessionManager.jwk(keyId);
      if (!jwk) throw new Error("missing live session key");
      stagedReplace.call(stagedManager, clonePersistedSessionJwk(JSON.parse(jwk)), keyId);
    }
    try {
      stagedKeyId = stagedReplace.call(stagedManager, restoredJwk, this.sessionKeyId);
    } catch {
      throw new InvalidRestoredSessionError("Persisted session has an invalid private Ed25519 session key.");
    }
    const stagedJwkJson = stagedManager.jwk(stagedKeyId);
    if (!stagedJwkJson) throw new Error("missing restored session key");
    stagedJwk = clonePersistedSessionJwk(JSON.parse(stagedJwkJson));
    canonicalVerificationMethod = stagedManager.getDID(stagedKeyId);
    const restoredVerificationMethod = canonicalRestoredVerificationMethod(
      canonicalVerificationMethod,
      sessionData.verificationMethod,
    );
    if (!restoredVerificationMethod) {
      throw new InvalidRestoredSessionError(
        "Persisted session verification method does not match its private Ed25519 session key.",
      );
    }
    const proofValues = [
      sessionData.siwe,
      sessionData.signature,
      sessionData.address,
      sessionData.chainId,
    ];
    const hasPersistedProof = proofValues.every((value) => value !== undefined);
    if (!hasPersistedProof && (proofValues.some((value) => value !== undefined) || sessionData.expiresAt !== undefined)) {
      throw new InvalidRestoredSessionError("Persisted session authority metadata is incomplete.");
    }
    if (renewalRestore && !hasPersistedProof) {
      throw new InvalidRestoredSessionError("Renewal restore requires the original signed SIWE proof.");
    }
    let delegationExpiry: Date | undefined;
    if (!hasPersistedProof) {
      // A SIWE-less session (a delegate session `tc auth import` bootstrapped)
      // lasts as long as the compact UCAN it restores. Refuse it once
      // that has passed, as an expired SIWE is refused below, before any host
      // lookup. Other bytes are left to the node, as before.
      const authorization = sessionData.delegationHeader?.Authorization;
      delegationExpiry = typeof authorization === "string" ? signedCompactUcanExpiry(authorization) : undefined;
      if (delegationExpiry !== undefined && delegationExpiry.getTime() <= Date.now()) {
        throw new InvalidRestoredSessionError("Persisted session delegation has expired.");
      }
    }

    let restoredAddress: string | undefined;
    try {
      restoredAddress = hasPersistedProof ? canonicalizeAddress(sessionData.address!) : undefined;
    } catch {
      throw new InvalidRestoredSessionError("Persisted session has an invalid wallet address.");
    }
    let stagedSessionExpiry = new Date(0);
    let stagedRecap: WasmRecapEntry[] = [];
    if (hasPersistedProof) {
      const validate = renewalRestore?.allowExpired
        ? this.wasmBindings.validatePersistedSessionForRenewal
        : this.wasmBindings.validatePersistedSession;
      if (typeof validate !== "function") {
        throw new UnsupportedSessionRestoreError("it cannot verify persisted SIWE authority");
      }
      const verified = (() => {
        try {
          return validate.call(this.wasmBindings, {
            delegationHeader: sessionData.delegationHeader,
            delegationCid: sessionData.delegationCid,
            spaceId: sessionData.spaceId,
            jwk: stagedJwk,
            address: restoredAddress!,
            chainId: sessionData.chainId!,
            siwe: sessionData.siwe!,
            signature: sessionData.signature!,
          });
        } catch (error) {
          throw new InvalidRestoredSessionError(error instanceof Error ? error.message : String(error));
        }
      })();
      stagedRecap = exactVerifiedRecap(verified);
      const parseExpiry = (value: unknown): Date | undefined => {
        if (value === undefined) return undefined;
        if (!renewalRestore) return persistedExpiry(value);
        if (typeof value !== "string") throw new InvalidRestoredSessionError("Persisted session must include expiresAt.");
        const expiry = new Date(value);
        if (!Number.isFinite(expiry.getTime())) throw new InvalidRestoredSessionError("Persisted session expiry is invalid.");
        return expiry;
      };
      const signedExpiry = parseExpiry(verified.expiresAt);
      const persistedPolicyExpiry = parseExpiry(sessionData.expiresAt);
      if (signedExpiry && persistedPolicyExpiry && !sameInstant(signedExpiry, persistedPolicyExpiry)) {
        throw new InvalidRestoredSessionError("Persisted session expiry does not match its signed SIWE authority.");
      }
      stagedSessionExpiry = renewalRestore?.effectiveExpiry
        ?? signedExpiry
        ?? persistedPolicyExpiry
        ?? persistedExpiry(undefined);
    }
    const restoreHints = this.explicitHost ? [this.explicitHost] : sessionData.tinycloudHosts ?? [];
    const stagedHost = exactHttpOrigin(restoreHints[0] ?? this.config.host!, "restored host hint");
    // Never blend a metadata-light restore with the prior wallet identity.
    const stagedAddress = restoredAddress;
    const stagedChainId = sessionData.chainId ?? 1;
    let replicationPrincipal: string | undefined;
    let compactReplicationSession: typeof this.replicationDelegateSession;
    let replicationScopeError: string | undefined;
    let replicationScopeUnavailable = false;
    if (this.config.replication?.enabled) {
      if (stagedAddress !== undefined) {
        replicationPrincipal = pkhDid(stagedAddress, stagedChainId);
      } else {
        try {
          const { replicationScopeFromSignedSession } = await getNodeReplicationLoaders().authority();
          const signedScope = replicationScopeFromSignedSession({
            delegationHeader: sessionData.delegationHeader,
            delegationCid: sessionData.delegationCid,
            verificationMethod: restoredVerificationMethod,
            persistedSpace: sessionData.spaceId,
          });
          if (!signedScope) {
            replicationScopeError = "Persisted space does not match the locally verified delegation scope.";
          } else {
            replicationPrincipal = signedScope.principal;
            compactReplicationSession = {
              delegationHeader: sessionData.delegationHeader,
              delegationCid: sessionData.delegationCid,
              spaceId: signedScope.space,
              verificationMethod: restoredVerificationMethod,
              jwk: stagedJwk as { [k: string]: unknown },
            };
          }
        } catch {
          replicationScopeUnavailable = true;
          replicationScopeError = "Replica scope could not be verified for this network session.";
        }
      }
    }
    let replicaRestoreGate: ReplicaGateReason | undefined;
    let restoredReplicaStamp: ReplicaSessionStamp | undefined;
    const replication = this.config.replication;
    if (replication?.enabled) {
      if (replicationPrincipal === undefined) {
        replicaRestoreGate = replicationScopeUnavailable ? "gate_unavailable" : "principal_mismatch";
      } else {
        try {
          const { restoreReplicaSessionStamp } = await getNodeReplicationLoaders().authority();
          restoredReplicaStamp = await restoreReplicaSessionStamp(
            replication.storage, replicationPrincipal, sessionData.replicaStamp ?? undefined,
          );
        } catch (error) {
          replicaRestoreGate = replicaRestoreRefusal(error);
        }
      }
    }
    const stagedNodeDid = stagedAddress
      ? pkhDid(stagedAddress, stagedChainId)
      : canonicalVerificationMethod;
    const serviceSession: ServiceSession = {
      delegationHeader: sessionData.delegationHeader,
      delegationCid: sessionData.delegationCid,
      spaceId: sessionData.spaceId,
      verificationMethod: restoredVerificationMethod,
      jwk: stagedJwk,
    };
    const stagedTcSession: TinyCloudSession | undefined =
      hasPersistedProof ? {
        address: restoredAddress!,
        chainId: sessionData.chainId!,
        sessionKey: JSON.stringify(stagedJwk),
        spaceId: sessionData.spaceId,
        spaces: sessionData.spaces,
        delegationCid: sessionData.delegationCid,
        delegationHeader: sessionData.delegationHeader,
        verificationMethod: restoredVerificationMethod,
        jwk: stagedJwk as { [k: string]: unknown },
        siwe: sessionData.siwe!,
        signature: sessionData.signature!,
      } : undefined;
    const stagedPrimary = this.stagePrimarySessionState(
      stagedTcSession,
      stagedNodeDid,
      stagedHost,
      stagedSessionExpiry,
      stagedRecap,
    );
    const stagedAccountSpaceId = stagedAddress
      ? this.wasmBindings.makeSpaceId(stagedAddress, stagedChainId, ACCOUNT_REGISTRY_SPACE)
      : undefined;
    const stagedGraph = this.stageRestoredServiceGraph({
      host: stagedHost,
      manager: stagedManager,
      serviceSession,
      verificationMethod: canonicalVerificationMethod,
      nodeDid: stagedNodeDid,
      address: stagedAddress,
      chainId: stagedChainId,
      accountSpaceId: stagedAccountSpaceId,
      tinyCloudSession: stagedTcSession,
      sessionExpiry: stagedSessionExpiry,
      recap: stagedRecap,
    });

    // Like signIn: stop the replaced session's background registry sync and let
    // its in-flight writes drain before the session is swapped. A rejected
    // restore threw above and leaves that sync running.
    this.pendingAccountRegistrySync?.controller.abort();
    await this.accountRegistryTail;
    // Nothing is committed yet: a sign-out since the start simply wins.
    this.assertSessionEpoch(epoch, "Session restore");
    // Expiry was checked before the awaits above. A session that lapsed meanwhile is not installed; the
    // renewal candidate pass (allowExpired without effectiveExpiry) restores an expired original on purpose.
    const commitExpiry = !hasPersistedProof
      ? delegationExpiry
      : renewalRestore && !renewalRestore.effectiveExpiry ? undefined : stagedSessionExpiry;
    if (commitExpiry !== undefined && commitExpiry.getTime() <= Date.now()) {
      throw new InvalidRestoredSessionError("Persisted session expired during restore.");
    }

    // Every operation below is a non-throwing pointer/value swap.
    const oldGraph = this._serviceGraph;
    const oldCore = this.tc;
    this.sessionManager = stagedManager;
    this.sessionKeyId = stagedKeyId;
    this.sessionKeyJwk = stagedJwk;
    this.config.host = stagedHost;
    // Another account starts with no known rejection. Decide that from the
    // primary space's owner alone: restore metadata (address, SIWE) is
    // optional, so its appearing or disappearing says nothing about the owner.
    if (spaceOwnerKey(serviceSession.spaceId) !== this.currentStorageOwner()) {
      this.storageFull.clear();
      this._requestLog?.clear();
    }
    this._address = stagedAddress;
    this._chainId = stagedChainId;
    this._serviceContext = stagedGraph.serviceContext;
    this._kv = stagedGraph.kv;
    this._sql = stagedGraph.sql;
    this._duckdb = stagedGraph.duckdb;
    this._hooks = stagedGraph.hooks;
    this._vault = stagedGraph.vault;
    this._encryption = stagedGraph.encryption;
    this._namedKeyClient = undefined;
    this._keysUnavailable = [];
    this._capabilityRegistry = stagedGraph.capabilityRegistry;
    this._keyProvider = stagedGraph.keyProvider;
    this._sharingService = stagedGraph.sharingService;
    this._delegationManager = stagedGraph.delegationManager;
    this._spaceService = stagedGraph.spaceService;
    this._serviceGraph = stagedGraph.graph;
    this._activeServiceSession = serviceSession;
    this._baseSecrets = new Map();
    this._secrets = new Map();
    this._publicKV = undefined;
    this._account = undefined;
    this.tc = stagedGraph.core;
    this._recapOperationsCache = stagedPrimary.cache;
    this.runtimePermissionGrants = stagedPrimary.grants;
    this._restoredSpaceHosting = "unknown";
    this.confirmedHostedSpaceIds.clear();
    this.hostedOwnedSpaceIds.clear();
    this.cancelOwnedSpaceHosts();
    this._restoredNodeFeatures = undefined;
    this._nodeFeatureProbes = new Map();
    this.sessionHosts.reset(sessionData.activatedHosts);
    void this.sessionRetireModule();
    if (this.auth) {
      this.auth.installRestoredSession(stagedManager, stagedTcSession, [stagedHost]);
      this._restoredTcSession = undefined;
    } else {
      this._restoredTcSession = stagedTcSession;
    }
    this.replicationDelegateSession = compactReplicationSession;
    this.replicationScopeError = replicationScopeError;
    this.replicaRestoreGate = replicaRestoreGate;
    this.replicaSessionPrincipal = replicationPrincipal;
    this.replicaSessionStamp = restoredReplicaStamp;
    const retiredReplica = this.quiesceReplicaRuntime();
    oldGraph.retire();
    (oldCore as { retireServices?: () => void } | null)?.retireServices?.();
    if (replicationScopeError) {
      stagedGraph.serviceContext.emit("replication.state", {
        state: "unavailable",
        code: "SESSION_SCOPE_MISMATCH",
        detail: replicationScopeError,
      });
    }
    this.assertSessionEpoch(epoch, "Session restore");
    if (this.replicationRuntime) {
      const isCurrent = () => this.startRestoredReplica === start && epoch === this.sessionEpoch &&
        this._serviceGraph === stagedGraph.graph && this._kv === stagedGraph.kv;
      let binding: Promise<void> | undefined;
      const start = () => binding ??= (async () => {
        await retiredReplica;
        if (!isCurrent()) return;
        let features: string[] | undefined;
        try {
          // Hint-only probe with no credentials. Offline restores can still serve complete local data.
          features = (await checkNodeInfo(stagedHost, this.wasmBindings.protocolVersion())).features;
        } catch (error) {
          if (isCurrent() && error instanceof ProtocolMismatchError) this.replicaRestoreGate = "gate_unavailable";
        }
        if (!isCurrent()) return;
        if (stagedAddress !== undefined) this.refreshRegistryOwner(pkhDid(stagedAddress, stagedChainId));
        this.refreshRegistryForCapabilities(this.getVerifiedSessionCapabilities());
        await this.bindReplicaOrGate(stagedGraph.serviceContext, serviceSession, stagedGraph.kv, replicationPrincipal, features);
      })();
      this.startRestoredReplica = start;
      stagedGraph.kv.setReadThroughReady(start);
    }
  }

  private stagePrimarySessionState(
    session: TinyCloudSession | undefined,
    verificationMethod: string,
    host: string,
    sessionExpiry: Date,
    recap: WasmRecapEntry[],
  ): { cache: { siwe: string; operations: RuntimePermissionOperation[] } | undefined; grants: RuntimePermissionGrant[] } {
    if (!session?.siwe) return { cache: undefined, grants: [] };
    let operations: RuntimePermissionOperation[] = [];
    operations = recap.flatMap((entry) => {
      const service = this.invocationServiceName(entry.service);
      return entry.actions.map((action) => ({
        ...(this.isEncryptionNetworkOperation(service, entry.path, entry.space) ? { resource: entry.path } : { spaceId: entry.space }),
        service,
        path: entry.path,
        action,
        caveats: cloneRecapCaveats(entry.caveats),
      }));
    });
    const cache = { siwe: session.siwe, operations };
    // Restored authority has no host-activation result yet. Importing a skip
    // list from an unrelated prior session would erase valid restored grants.
    if (operations.length === 0) return { cache, grants: [] };
    const expiresAt = sessionExpiry;
    return {
      cache,
      grants: [{
        session: {
          delegationHeader: session.delegationHeader,
          delegationCid: session.delegationCid,
          spaceId: session.spaceId,
          verificationMethod: session.verificationMethod,
          jwk: session.jwk,
        },
        delegation: {
          cid: session.delegationCid,
          delegationHeader: session.delegationHeader,
          delegateDID: session.verificationMethod,
          delegatorDID: verificationMethod,
          spaceId: session.spaceId,
          path: "",
          actions: [...new Set(operations.map((operation) => operation.action))],
          expiry: expiresAt,
          allowSubDelegation: true,
          ownerAddress: session.address,
          chainId: session.chainId,
          host,
        },
        operations,
        expiresAt,
        provenance: "primary",
      }],
    };
  }

  private stageRestoredServiceGraph(input: {
    host: string;
    manager: ISessionManager;
    serviceSession: ServiceSession;
    verificationMethod: string;
    nodeDid: string;
    address: string | undefined;
    chainId: number;
    accountSpaceId: string | undefined;
    tinyCloudSession: TinyCloudSession | undefined;
    sessionExpiry: Date;
    recap: WasmRecapEntry[];
  }): {
    core: TinyCloud | null;
    graph: ServiceGraphLifetime;
    serviceContext: ServiceContext;
    kv: KVService;
    sql: SQLService;
    duckdb: DuckDbService;
    hooks: HooksService;
    vault: DataVaultService;
    encryption: EncryptionService;
    capabilityRegistry: CapabilityKeyRegistry;
    keyProvider: WasmKeyProvider;
    sharingService: SharingService;
    delegationManager: DelegationManager;
    spaceService: SpaceService;
  } {
    // TinyCloud owns the public-KV service graph. Stage a replacement core
    // context alongside the node graph so repeated cross-host restores cannot
    // leave publicKV pointed at a stale or uninitialized context.
    const graph = this.createServiceGraphLifetime(input.serviceSession);
    const resourceTransport = this.createResourceTransport(graph, input.serviceSession);
    const core = this.auth
      ? new TinyCloud(this.auth, {
        invokeAny: graph.invokeAny,
        telemetry: this.config.telemetry,
        retryPolicy: this.config.retryPolicy,
      })
      : null;
    if (core) {
      core.initializeServices(graph.invoke, [input.host], graph.fetch);
      const coreContext = graph.track(core.serviceContext as ServiceContext);
      coreContext.setSession(input.serviceSession);
    }
    const serviceContext = graph.track(createServiceContext({
      requestSink: graph.requestSink,
      invoke: graph.invoke,
      invokeAny: graph.invokeAny,
      fetch: graph.fetch,
      hosts: [input.host],
      telemetry: this.config.telemetry,
      retryPolicy: this.config.retryPolicy,
    }));
    const kv = new KVService({});
    kv.initialize(serviceContext);
    serviceContext.registerService('kv', kv);
    const sql = new SQLService({});
    sql.initialize(serviceContext);
    serviceContext.registerService('sql', sql);
    const duckdb = new DuckDbService({});
    duckdb.initialize(serviceContext);
    serviceContext.registerService('duckdb', duckdb);
    const hooks = new HooksService({});
    hooks.initialize(serviceContext);
    serviceContext.registerService('hooks', hooks);
    serviceContext.setSession(input.serviceSession);
    const encryption = this.createEncryptionService({
      graph,
      host: input.host,
      session: input.serviceSession,
      did: input.nodeDid,
      address: input.address,
      chainId: input.chainId,
    });
    encryption.initialize(serviceContext);
    serviceContext.registerService('encryption', encryption);
    const vault = this.createVaultService(input.serviceSession.spaceId, kv, encryption, {
      did: input.nodeDid,
      serviceGraph: graph,
    });
    vault.initialize(serviceContext);
    serviceContext.registerService('vault', vault);

    const capabilityRegistry = new CapabilityKeyRegistry();
    if (input.tinyCloudSession) {
      const session = input.tinyCloudSession;
      // ReCap entries are returned by the verifier that authenticated this
      // SIWE. Persisted space metadata is only a routing hint and cannot add
      // an unsigned space, path, or action to the registry.
      const delegations: Delegation[] = input.recap.map((entry) => ({
          cid: session.delegationCid,
          delegateDID: session.verificationMethod,
          spaceId: this.spaceIdsEqual(entry.space, session.spaceId) ? session.spaceId : entry.space,
          path: entry.path,
          actions: [...entry.actions],
          caveats: cloneRecapCaveats(entry.caveats),
          expiry: input.sessionExpiry,
          isRevoked: false,
          allowSubDelegation: true,
        }));
      if (delegations.length > 0) {
        capabilityRegistry.registerKey({
          id: session.sessionKey,
          did: session.verificationMethod,
          type: "session",
          jwk: session.jwk as JWK,
          priority: 0,
        }, delegations);
      }
    }
    const delegationManager = new DelegationManager({
      hosts: [input.host],
      accountSpaceId: input.accountSpaceId,
      session: input.serviceSession,
      invoke: graph.invoke,
      invokeAny: graph.invokeAny,
      signOwnerRevocation: this.signer ? (cid) => this.signOwnerRevocation(cid) : undefined,
      sessionInvocationSigner: this.sessionInvocationSignerFor(input.serviceSession),
      fetch: graph.fetch,
      resourceTransport,
    });
    const keyProvider = new WasmKeyProvider({ sessionManager: input.manager });
    const sharingService = new SharingService({
      createPlacement: this.config.sharePlacementSigner || this.config.privateKey
        ? share => this.createPlacementForShare(graph, share) : undefined,
      receivedPlacementTransport: share => this.transportForPlacedShare(graph, share),
      receivedHostHintTransport: host => this.transportForShareHost(graph, host),
      hosts: [input.host],
      invoke: graph.invoke,
      fetch: graph.fetch,
      resourceTransport,
      assertActive: () => graph.assertActive(),
      keyProvider,
      registry: capabilityRegistry,
      createDelegationWasm: (params) => this.createDelegationWrapper(params),
      computeCid: (data, codec) => {
        if (!this.wasmBindings.computeCid) throw new Error("computeCid is unavailable");
        return this.wasmBindings.computeCid(data, codec);
      },
      createKVService: (config) => {
        const service = new KVService({ prefix: config.pathPrefix?.replace(/\/$/, '') });
        const context = graph.track(createServiceContext({
          requestSink: graph.requestSink,
          invoke: config.invoke,
          fetch: config.fetch ?? globalThis.fetch.bind(globalThis),
          hosts: config.hosts,
          telemetry: this.config.telemetry,
          retryPolicy: this.config.retryPolicy,
        }));
        context.setSession(config.session);
        service.initialize(context);
        this.attachReplicationKV(config.session.spaceId, service);
        return service;
      },
    });
    sharingService.updateConfig({
      session: input.serviceSession,
      sessionExpiry: input.sessionExpiry,
      createDelegationWasm: (params) => {
        graph.assertActive();
        return this.createDelegationWrapper(params);
      },
      onRootDelegationNeeded: this.signer ? async (params) => {
        graph.assertActive();
        const delegation = await this.createRootDelegationForSharing(
          params,
          () => graph.assertActive(),
        );
        graph.assertActive();
        return delegation;
      } : undefined,
    });
    const spaceService = new SpaceService({
      hosts: [input.host],
      session: input.serviceSession,
      invoke: graph.invoke,
      fetch: graph.fetch,
      resourceTransport,
      capabilityRegistry,
      userDid: input.nodeDid,
      createKVService: (spaceId) => {
        graph.assertActive();
        const scopedKv = new KVService({});
        const context = graph.track(createServiceContext({
          requestSink: graph.requestSink,
          invoke: graph.invoke,
          invokeAny: graph.invokeAny,
          fetch: graph.fetch,
          hosts: [input.host],
          telemetry: this.config.telemetry,
          retryPolicy: this.config.retryPolicy,
        }));
        context.setSession({ ...input.serviceSession, spaceId });
        scopedKv.initialize(context);
        this.attachReplicationKV(spaceId, scopedKv);
        return scopedKv;
      },
      createVaultService: (spaceId) => {
        graph.assertActive();
        const scopedKv = new KVService({});
        const context = graph.track(createServiceContext({
          requestSink: graph.requestSink,
          invoke: graph.invoke,
          invokeAny: graph.invokeAny,
          fetch: graph.fetch,
          hosts: [input.host],
          telemetry: this.config.telemetry,
          retryPolicy: this.config.retryPolicy,
        }));
        context.setSession({ ...input.serviceSession, spaceId });
        scopedKv.initialize(context);
        this.attachReplicationKV(spaceId, scopedKv);
        const scopedVault = this.createVaultService(spaceId, scopedKv, encryption, {
          did: input.nodeDid,
          serviceGraph: graph,
        });
        scopedVault.initialize(context);
        return scopedVault;
      },
      createSecretsService: (spaceId) => {
        graph.assertActive();
        return this.secretsForSpace(spaceId);
      },
      createDelegation: async (params) => {
        graph.assertActive();
        try {
          const portableDelegation = await this.createDelegation({
            delegateDID: params.delegateDID,
            path: params.path,
            actions: params.actions,
            disableSubDelegation: params.disableSubDelegation,
            expiryMs: params.expiry ? params.expiry.getTime() - Date.now() : undefined,
          });
          return { ok: true as const, data: {
            cid: portableDelegation.cid,
            delegateDID: portableDelegation.delegateDID,
            delegatorDID: this.did,
            spaceId: portableDelegation.spaceId,
            path: portableDelegation.path,
            actions: portableDelegation.actions,
            expiry: portableDelegation.expiry,
            isRevoked: false,
            allowSubDelegation: !portableDelegation.disableSubDelegation,
            createdAt: new Date(),
            authHeader: portableDelegation.delegationHeader.Authorization,
          }};
        } catch (error) {
          return { ok: false as const, error: {
            code: "CREATION_FAILED",
            message: error instanceof Error ? error.message : String(error),
            service: "delegation",
          }};
        }
      },
      onSpaceRegistered: async (space) => {
        graph.assertActive();
        await this.account.spaces.register(space);
      },
      isStorageFull: () => this.ownStorageFull,
    });
    spaceService.updateConfig({ sharingService });
    return { core, graph, serviceContext, kv, sql, duckdb, hooks, vault, encryption, capabilityRegistry, keyProvider, sharingService, delegationManager, spaceService };
  }


  /**
   * Resolve the currently-active TinyCloudSession, preferring the auth
   * layer's value (wallet mode) and falling back to the node-level
   * rehydration set by {@link restoreSession} (session-only mode).
   */
  private currentTinyCloudSession(): TinyCloudSession | undefined {
    return this.auth?.tinyCloudSession ?? this._restoredTcSession;
  }

  /**
   * Mint a multi-capability invocation through the established session key.
   * Callers receive only the signed headers; session key material remains
   * owned by the session manager and is never part of the caller contract.
   */
  invokeAny(
    entries: Parameters<InvokeAnyFunction>[1],
    facts?: Parameters<InvokeAnyFunction>[2],
  ): ReturnType<InvokeAnyFunction> {
    const session = this.currentTinyCloudSession() ?? this._activeServiceSession;
    if (session === undefined) throw new Error("Not signed in. Call signIn() first.");
    return this._serviceGraph.invokeAny(session, entries, facts);
  }

  /** Sign protocol bytes with the established in-memory session key. */
  async signSessionBytes(bytes: Uint8Array): Promise<Uint8Array> {
    const session = this.currentTinyCloudSession() ?? this._activeServiceSession;
    if (session === undefined) throw new Error("Not signed in. Call signIn() first.");
    return signBytesWithJwk(bytes, session.jwk);
  }

  /**
   * Signs proofless invocations with `session`'s own did:key, for the node's
   * issued-delegation list and revocation by the delegator. The audience is
   * this Node's DID; each invocation lives 60 seconds.
   */
  private sessionInvocationSignerFor(session: ServiceSession): SessionInvocationSigner {
    const sign = async (
      attenuation: Readonly<Record<string, Readonly<Record<string, readonly unknown[]>>>>,
      nodeAudience?: string,
    ) => {
      const now = Math.floor(Date.now() / 1000);
      const invocation = await signCompactUcanAuthorization({
        issuerDid: session.verificationMethod.split("#", 1)[0]!,
        audienceDid: nodeAudience ?? await this.fetchNodeId(undefined, session.spaceId),
        attenuation,
        facts: [{}],
        proofs: [],
        notBefore: now,
        expiresAt: now + 60,
        nonce: `urn:uuid:${crypto.randomUUID()}`,
        sign: (bytes) => signBytesWithJwk(bytes, session.jwk),
      });
      return invocation.authorization;
    };
    return {
      did: () => session.verificationMethod.split("#", 1)[0]!,
      sign,
      signDelegationStatus: async (cid) => {
        const invokeStatus = this.wasmBindings.invokeDelegationStatus;
        if (!invokeStatus || cid !== session.delegationCid) {
          return sign({
            [`urn:cid:${cid}`]: { "tinycloud.delegation/status": [{}] },
          });
        }
        const audience = await this.fetchNodeId(undefined, session.spaceId);
        const headers = invokeStatus(session, cid, audience);
        if (Array.isArray(headers)) {
          const authorization = headers.find(([name]) => name.toLowerCase() === "authorization")?.[1];
          if (authorization) return authorization;
        } else {
          const authorization = headers.Authorization ?? headers.authorization;
          if (authorization) return authorization;
        }
        throw new Error("WASM delegation status invocation returned no Authorization header");
      },
    };
  }

  /**
   * Admit every holder of a credential that meets `requirement`, from the pinned issuer, to
   * `capabilities`. Signs one Policy/v2 and its two owner roots and registers them with this
   * account's node. Holders join with the returned grant; nothing is sent to them.
   */
  async grantCredentialAccess(input: GrantCredentialAccessInput): Promise<CredentialAccessGrant> {
    const { grantCredentialAccess } = await import("./team-space.js");
    return grantCredentialAccess(this, input);
  }

  /**
   * Open `shared/` of an owned space to the members of an org: every member reads all of
   * `shared/` and writes only `shared/<their 0x address>/`. The owner keeps full access
   * through ownership. Hand the returned handle to members; they call `joinTeamSpace`.
   */
  async createTeamSpace(input: CreateTeamSpaceInput): Promise<TeamSpace> {
    const { createTeamSpace } = await import("./team-space.js");
    return createTeamSpace(this, input);
  }

  /**
   * Join a team space with this account's org-membership credential. One admission grants
   * read on `shared/`, write on `shared/<this account's address>/` and the team-space key.
   * The membership's `kv` signs with that session. The sign-in must cover this account's
   * `credentials` space (kv on `v1/`, or hosting it): the Node admits a credential only for
   * the account whose root authorization controls the space it is kept in.
   */
  async joinTeamSpace(input: JoinTeamSpaceInput): Promise<TeamSpaceMembership> {
    const jwk = (this.currentTinyCloudSession() ?? this._activeServiceSession)?.jwk as { d?: unknown } | undefined;
    if (typeof jwk?.d !== "string") throw new Error("Not signed in. Call signIn() first.");
    const { joinTeamSpace } = await import("./team-space.js");
    return joinTeamSpace(this, input, { sessionPrivateKey: base64UrlDecode(jwk.d) });
  }

  /** Author a proofless Policy/v3 owner root with the authenticated holder key. */
  async createUnifiedOwnerRoot(input: UnifiedOwnerRootInput): Promise<UnifiedOwnerRootReceipt> {
    const ownerDid = this.credentialHolderDid;
    if (input.ownerDid !== ownerDid) throw new Error("unified owner root signer does not match owner DID");
    const facts = {
      role: input.role,
      mode: input.role === "policy-authority" ? "policy-source" : "conditional-mint",
      ownerDid,
      policyId: input.policyId,
      policyDigestHex: input.policyDigestHex,
      policyCid: input.policyCid,
      contentSourceDigestHex: input.contentSourceDigestHex,
      capabilityCeilingHashHex: input.capabilityCeilingHashHex,
      nativeProjectionHashHex: input.nativeProjectionHashHex,
      nodeAudience: input.nodeAudience,
      ...(input.role === "policy-enforcement" ? { enforcerDid: input.audienceDid } : {}),
    };
    const root = await signCompactUcanRootAuthorization({
      issuerDid: ownerDid,
      audienceDid: input.audienceDid,
      attenuation: unifiedRootAttenuation(input.capabilities),
      facts: [facts],
      notBefore: Math.floor(input.notBefore.getTime() / 1000),
      expiresAt: Math.floor(input.expiresAt.getTime() / 1000),
      nonce: base64UrlEncode(crypto.getRandomValues(new Uint8Array(16))),
      sign: (bytes) => this.signSessionBytes(bytes),
    });
    const kv = input.capabilities.find((capability) => capability.kind === "kv");
    const resource = kv?.resource ?? "";
    const marker = resource.indexOf("/kv/");
    return {
      cid: root.cid,
      delegationHeader: { Authorization: root.authorization },
      delegateDID: input.audienceDid,
      spaceId: marker === -1 ? "" : resource.slice("tinycloud://".length, marker),
      path: marker === -1 ? resource : resource.slice(marker + 4),
      actions: kv?.actions ?? [],
      expiry: input.expiresAt,
    };
  }

  /** Apply only an already-enabled signing policy to the exact credential request. */
  async autoSignCredentialBytes(bytes: Uint8Array): Promise<Uint8Array | undefined> {
    const strategy = this.config.signStrategy;
    if (strategy?.type === "auto-sign") return this.signSessionBytes(bytes);
    if (strategy?.type !== "callback" || !isOpenKeyAutoSignStrategy(strategy)) return undefined;
    const session = this.currentTinyCloudSession() ?? this._activeServiceSession;
    if (session === undefined) throw new Error("Not signed in. Call signIn() first.");
    const request = {
      address: this.address ?? "",
      chainId: this.session?.chainId ?? this._chainId,
      message: new TextDecoder().decode(bytes),
      type: "message" as const,
      purpose: "message" as const,
    };
    const decision = await strategy.handler(request);
    if (!decision.approved) {
      if (decision.needsApproval) return undefined;
      throw new Error(decision.reason ?? "OpenKey automatic credential signing was rejected");
    }
    if (
      typeof decision.signature !== "string" ||
      !(await verifyEip191MessageSignature(
        request.message,
        decision.signature,
        request.address,
      ))
    ) {
      throw new Error("OpenKey credential signature evidence is invalid");
    }
    return this.signSessionBytes(bytes);
  }

  /** Invoke the configured interactive approval strategy before session signing. */
  async approveCredentialBytes(bytes: Uint8Array): Promise<Uint8Array> {
    const strategy = this.config.signStrategy;
    const session = this.currentTinyCloudSession() ?? this._activeServiceSession;
    if (session === undefined) throw new Error("Not signed in. Call signIn() first.");
    const request = {
      address: this.address ?? "",
      chainId: this.session?.chainId ?? this._chainId,
      message: new TextDecoder().decode(bytes),
      type: "message" as const,
      purpose: "message" as const,
    };
    const approval = isOpenKeyAutoSignStrategy(strategy)
      ? openKeyApproval(strategy)
      : strategy?.type === "callback"
      ? strategy.handler
      : undefined;
    if (approval) {
      const decision = await approval(request);
      if (!decision.approved) throw new Error(decision.reason ?? "Credential signing was rejected");
      if (
        decision.signature !== undefined &&
        !(await verifyEip191MessageSignature(
          request.message,
          decision.signature,
          request.address,
        ))
      ) {
        throw new Error("OpenKey credential signature evidence is invalid");
      }
      return this.signSessionBytes(bytes);
    }
    if (strategy?.type === "auto-reject") throw new Error("Credential signing was rejected");
    if (this.config.signer) {
      await this.config.signer.signMessage(request.message);
      return this.signSessionBytes(bytes);
    }
    throw new Error("Interactive OpenKey approval is not configured");
  }

  /** Bind a session-signed invocation to the canonical service audience. */
  async bindInvocationAudience(authorization: string, audience: string): Promise<string> {
    const session = this.currentTinyCloudSession() ?? this._activeServiceSession;
    if (session === undefined) throw new Error("Not signed in. Call signIn() first.");
    // Re-sign with the key of the session named by the token's own `iss`, so a
    // token built under a runtime grant keeps one session's key, iss and prf.
    const payload = JSON.parse(
      new TextDecoder().decode(base64UrlDecode(authorization.split(".")[1] ?? "")),
    ) as { iss?: unknown };
    const did = (value: unknown) => String(value).split("#", 1)[0];
    const signer = [session, ...this.runtimePermissionGrants.map((grant) => grant.session)]
      .find((candidate) => did(candidate.verificationMethod) === did(payload.iss));
    if (!signer) throw new Error("invocation issuer does not match a held session");
    return rewriteInvocationAudience(authorization, audience, signer.jwk);
  }

  /**
   * Connect a wallet to upgrade from session-only mode to wallet mode.
   *
   * This allows a user who started in session-only mode to later connect
   * a wallet and gain the ability to create their own space.
   *
   * Note: This does NOT automatically sign in. Call signIn() after connecting
   * the wallet to create your space.
   *
   * @param privateKey - The Ethereum private key (hex string, no 0x prefix)
   * @param options - Optional configuration
   * @param options.prefix - Space name prefix (defaults to "default")
   *
   * @example
   * ```typescript
   * // Start in session-only mode
   * const node = new TinyCloudNode({ host: "https://node.tinycloud.xyz" });
   * console.log(node.did); // did:key:z6Mk... (session key)
   *
   * // Later, connect a wallet
   * node.connectWallet(privateKey);
   * await node.signIn();
   * console.log(node.did); // did:pkh:eip155:1:0x... (PKH)
   * ```
   */
  connectWallet(privateKey: string, options?: { prefix?: string; sessionStorage?: ISessionStorage }): void {
    if (this.signer) {
      throw new Error("Wallet already connected. Cannot connect another wallet.");
    }

    const prefix = options?.prefix ?? "default";

    // Create signer from private key
    if (!TinyCloudNode.nodeDefaults) {
      throw new Error(
        "connectWallet() requires PrivateKeySigner. Use connectSigner() instead, " +
        "or import from '@tinycloud/node-sdk' (not '/core') for automatic Node.js defaults."
      );
    }
    this.signer = TinyCloudNode.nodeDefaults.createSigner(privateKey);

    // Create authorization handler
    this.auth = new NodeUserAuthorization({
      signer: this.signer,
      signStrategy: this.config.signStrategy ?? { type: "auto-sign" },
      wasmBindings: this.wasmBindings,
      ...(this.config.replication?.enabled === true ? { establishReplicaStamp: this.establishReplicaStamp } : {}),
      sessionManager: this.sessionManager,
      sessionHosts: this.sessionHosts,
      sessionStorage: options?.sessionStorage ?? this.config.sessionStorage ?? new MemorySessionStorage(),
      domain: this.siweDomain,
      uri: this.config.uri,
      spacePrefix: prefix,
      sessionExpirationMs: this.config.sessionExpirationMs ?? DEFAULT_SESSION_EXPIRATION_MS,
      tinycloudHosts: this.explicitHost ? [this.explicitHost] : undefined,
      tinycloudRegistryUrl: this.config.tinycloudRegistryUrl,
      tinycloudFallbackHosts: this.config.tinycloudFallbackHosts,
      ...this.registryPolicyConfig(),
      autoDiscoverLocalNode: this.config.autoDiscoverLocalNode,
      localNodeUrl: this.config.localNodeUrl,
      localLinkName: this.config.localLinkName,
      expectedNodeDid: this.config.expectedNodeDid,
      localNodeIdentityStore: this.config.localNodeIdentityStore,
      autoCreateSpace: this.config.autoCreateSpace,
      enablePublicSpace: this.config.enablePublicSpace ?? true,
      spaceCreationHandler: this.config.spaceCreationHandler,
      nonce: this.config.nonce,
      siweConfig: this.config.siweConfig,
      genericAppHost: this.config.siweConfig?.domain ?? this.config.domain ?? null,
      manifest: this.config.manifest,
      capabilityRequest: this.config.capabilityRequest,
      ...(this.config.defaultActions === undefined ? {} : { defaultActions: this.config.defaultActions }),
      includeAccountRegistryPermissions: this.config.includeAccountRegistryPermissions,
      replication: this.config.replication?.enabled === true
        ? {
            enabled: true,
            prefixes: this.config.replication.prefixes,
            allowSecrets: this.config.replication.allowSecrets === true,
            syncScope: this.config.replication.syncScope,
          }
        : undefined,
    });

    // Create TinyCloud instance
    this.tc = new TinyCloud(this.auth, {
      invokeAny: this.invokeAnyWithRuntimePermissions,
      telemetry: this.config.telemetry,
      retryPolicy: this.config.retryPolicy,
    });

    // Update config with prefix
    this.config.prefix = prefix;
  }

  /**
   * Connect any ISigner to upgrade from session-only mode to wallet mode.
   *
   * Same as connectWallet() but accepts any ISigner implementation instead
   * of a raw private key string. Use this for browser wallets, hardware wallets,
   * or custom signing backends.
   *
   * Note: This does NOT automatically sign in. Call signIn() after connecting.
   *
   * @param signer - Any ISigner implementation
   * @param options - Optional configuration
   * @param options.prefix - Space name prefix (defaults to "default")
   */
  connectSigner(signer: ISigner, options?: { prefix?: string; sessionStorage?: ISessionStorage }): void {
    if (this.signer) {
      throw new Error("Signer already connected. Cannot connect another signer.");
    }

    const prefix = options?.prefix ?? "default";

    this.signer = signer;

    this.auth = new NodeUserAuthorization({
      signer: this.signer,
      signStrategy: this.config.signStrategy ?? { type: "auto-sign" },
      wasmBindings: this.wasmBindings,
      ...(this.config.replication?.enabled === true ? { establishReplicaStamp: this.establishReplicaStamp } : {}),
      sessionManager: this.sessionManager,
      sessionHosts: this.sessionHosts,
      sessionStorage: options?.sessionStorage ?? this.config.sessionStorage ?? new MemorySessionStorage(),
      domain: this.siweDomain,
      uri: this.config.uri,
      spacePrefix: prefix,
      sessionExpirationMs: this.config.sessionExpirationMs ?? DEFAULT_SESSION_EXPIRATION_MS,
      tinycloudHosts: this.explicitHost ? [this.explicitHost] : undefined,
      tinycloudRegistryUrl: this.config.tinycloudRegistryUrl,
      tinycloudFallbackHosts: this.config.tinycloudFallbackHosts,
      ...this.registryPolicyConfig(),
      autoDiscoverLocalNode: this.config.autoDiscoverLocalNode,
      localNodeUrl: this.config.localNodeUrl,
      localLinkName: this.config.localLinkName,
      expectedNodeDid: this.config.expectedNodeDid,
      localNodeIdentityStore: this.config.localNodeIdentityStore,
      autoCreateSpace: this.config.autoCreateSpace,
      enablePublicSpace: this.config.enablePublicSpace ?? true,
      spaceCreationHandler: this.config.spaceCreationHandler,
      nonce: this.config.nonce,
      siweConfig: this.config.siweConfig,
      genericAppHost: this.config.siweConfig?.domain ?? this.config.domain ?? null,
      manifest: this.config.manifest,
      capabilityRequest: this.config.capabilityRequest,
      ...(this.config.defaultActions === undefined ? {} : { defaultActions: this.config.defaultActions }),
      includeAccountRegistryPermissions: this.config.includeAccountRegistryPermissions,
      replication: this.config.replication?.enabled === true
        ? {
            enabled: true,
            prefixes: this.config.replication.prefixes,
            allowSecrets: this.config.replication.allowSecrets === true,
            syncScope: this.config.replication.syncScope,
          }
        : undefined,
    });

    this.tc = new TinyCloud(this.auth, {
      invokeAny: this.invokeAnyWithRuntimePermissions,
      telemetry: this.config.telemetry,
      retryPolicy: this.config.retryPolicy,
    });
    this.config.prefix = prefix;
  }

  /**
   * Initialize the service context and KV service after sign-in.
   * @internal
   */
  private async initializeServices(): Promise<void> {
    const session = this.currentTinyCloudSession();
    if (!session) {
      return;
    }

    // Initialize TinyCloud core services (needed for publicKV, ensurePublicSpace)
    this.tc!.initializeServices(
      this._serviceGraph.invoke,
      [this.config.host!],
      this._serviceGraph.fetch,
    );
    this._serviceGraph.track(this.tc!.serviceContext as ServiceContext);

    // Create service context
    this._serviceContext = this._serviceGraph.track(createServiceContext({
      requestSink: this._serviceGraph.requestSink,
      invoke: this._serviceGraph.invoke,
      invokeAny: this._serviceGraph.invokeAny,
      fetch: this._serviceGraph.fetch,
      hosts: [this.config.host!],
      telemetry: this.config.telemetry,
      retryPolicy: this.config.retryPolicy,
    }));

    // Create and register KV service
    this._kv = new KVService({});
    this._kv.initialize(this._serviceContext);
    this._serviceContext.registerService('kv', this._kv);

    // Create and register SQL service (if supported)
    const features = this.nodeFeatures;
    if (features.length === 0 || features.includes("sql")) {
      this._sql = new SQLService({});
      this._sql.initialize(this._serviceContext);
      this._serviceContext.registerService('sql', this._sql);
    }

    // Create and register DuckDB service (if supported)
    if (features.length === 0 || features.includes("duckdb")) {
      this._duckdb = new DuckDbService({});
      this._duckdb.initialize(this._serviceContext);
      this._serviceContext.registerService('duckdb', this._duckdb);
    }

    this._hooks = new HooksService({});
    this._hooks.initialize(this._serviceContext);
    this._serviceContext.registerService('hooks', this._hooks);

    // Set session on context
    const serviceSession: ServiceSession = {
      delegationHeader: session.delegationHeader,
      delegationCid: session.delegationCid,
      spaceId: session.spaceId,
      verificationMethod: session.verificationMethod,
      jwk: session.jwk,
    };
    this._serviceContext.setSession(serviceSession);
    await this.bindReplicaOrGate(this._serviceContext, serviceSession, this._kv!);
    (this.tc!.serviceContext as ServiceContext).setSession(serviceSession);

    // Create and register Vault service
    this._vault = this.createVaultService(session.spaceId, this._kv!);
    this._vault.initialize(this._serviceContext);
    this._serviceContext.registerService('vault', this._vault);

    // Initialize v2 services
    this.initializeV2Services(serviceSession);
  }

  private attachReplicationKV(spaceId: string, kvService: KVService): void {
    if (!this.replicationRuntime) return;
    const runtime = this.replicationRuntime;
    const start = this.startRestoredReplica;
    const graph = this._serviceGraph;
    const attach = async () => {
      await start?.();
      const ready = await runtime;
      if (this._serviceGraph === graph) await ready.attach(spaceId, kvService);
    };
    kvService.setReadThroughReady(start ? attach : attach());
  }

  private createSpaceScopedKVService(spaceId: string): KVService {
    const kvService = new KVService({});
    if (this._serviceContext) {
      const spaceScopedContext = this._serviceGraph.track(createServiceContext({
        requestSink: this._serviceGraph.requestSink,
        invoke: this._serviceContext.invoke,
        invokeAny: this._serviceContext.invokeAny,
        fetch: unrecordedFetchOf(this._serviceContext),
        hosts: this._serviceContext.hosts,
        telemetry: this.config.telemetry,
        retryPolicy: this.config.retryPolicy,
      }));
      const session = this._serviceContext.session;
      if (session) {
        spaceScopedContext.setSession({ ...session, spaceId });
      }
      kvService.initialize(spaceScopedContext);
      this.attachReplicationKV(spaceId, kvService);
    }
    return kvService;
  }

  getDefaultEncryptionNetworkId(name = DEFAULT_ENCRYPTION_NETWORK_NAME): string {
    return `urn:tinycloud:encryption:${this.did}:${name}`;
  }

  getEncryptionNetworkIdForSpace(
    spaceId: string,
    name = DEFAULT_ENCRYPTION_NETWORK_NAME,
  ): string {
    const ownerDid = this.ownerDidFromSpaceId(spaceId) ?? this.did;
    return `urn:tinycloud:encryption:${ownerDid}:${name}`;
  }

  private ownerDidFromSpaceId(spaceId: string): string | undefined {
    if (!spaceId.startsWith("tinycloud:")) return undefined;
    const body = spaceId.slice("tinycloud:".length);
    const lastSeparator = body.lastIndexOf(":");
    if (lastSeparator <= 0) return undefined;
    const owner = body.slice(0, lastSeparator);
    if (owner.startsWith("did:")) return owner;
    if (!owner.includes(":")) return undefined;
    return `did:${owner}`;
  }

  private requireServiceSession(): ServiceSession {
    const session = this._serviceContext?.session;
    if (!session) {
      throw new Error("Not signed in. Call signIn() first.");
    }
    return session;
  }

  /**
   * Runtime-permission helpers can be used from an authenticated Node session
   * before its public ServiceContext is initialized. They still need the
   * current signed session, never an optional or stale authority object.
   */
  private requireEncryptionSession(): ServiceSession {
    const session = this._serviceContext?.session ?? this.auth?.tinyCloudSession;
    if (!session) {
      throw new Error("Not signed in. Call signIn() first.");
    }
    return session;
  }

  private createEncryptionCrypto(): EncryptionCrypto {
    const wasm = this.wasmBindings;
    const columnDecrypt = (key: Uint8Array, blob: Uint8Array, expectedFormat: ColumnFormat): Uint8Array =>
      decryptColumn((k, ciphertext) => wasm.vault_decrypt(k, ciphertext), key, blob, expectedFormat, this.config.strictEncryption ?? false);
    return {
      sha256: (data) => wasm.vault_sha256(data),
      randomBytes: (length) => wasm.vault_random_bytes(length),
      x25519FromSeed: (seed) => wasm.vault_x25519_from_seed(seed),
      x25519Dh: (privateKey, publicKey) =>
        wasm.vault_x25519_dh(privateKey, publicKey),
      authEncrypt: (key, plaintext, aad) => wasm.vault_encrypt(key, plaintext, aad),
      authDecrypt: (key, ciphertext, aad) => wasm.vault_decrypt(key, ciphertext, aad),
      authEncryptAsync: aeadEncrypt,
      authDecryptAsync: aeadDecrypt,
      openWithReceiverKey: (receiverPrivateKey, wrappedKey, expected) => {
        // v3 (hybrid ML-KEM) wraps are opened only with an ML-KEM key (openKeyV3); a receiver key never guesses.
        if (isKeyWrapV3(wrappedKey)) throw new Error("V3 key wrap requires an ML-KEM key");
        if (isKeyWrapV2(wrappedKey)) {
          if (!expected) throw new Error("V2 key wrap requires expected context");
          return openKeyV2(receiverPrivateKey, wrappedKey, expected);
        }
        if (wrappedKey.length < 32 + 1 + 12 + 16) throw new Error("Invalid v1 key wrap length");
        const peerPublic = wrappedKey.slice(0, 32);
        const ciphertext = wrappedKey.slice(32);
        const shared = wasm.vault_x25519_dh(receiverPrivateKey, peerPublic);
        if (shared.every(byte => byte === 0)) throw new Error("Invalid key agreement");
        return columnDecrypt(shared, ciphertext, "encrypted");
      },
      verifyNodeSignature: (nodeId, message, signature) =>
        verifyDidKeyEd25519Signature(nodeId, message, signature),
    };
  }

  /**
   * Default identity lookups resolve the signed session's resource first.
   * Explicit hosts are used only after a resource-specific routing decision.
   */
  private async fetchNodeId(
    host?: string,
    resource = this._serviceContext?.session?.spaceId ?? this.currentTinyCloudSession()?.spaceId,
  ): Promise<string> {
    const graph = this._serviceGraph;
    graph.assertActive();
    if (host === undefined) {
      if (!resource) throw new Error("Node identity requires an authenticated resource");
      const destination = await this.resolveNodeDestination(resource, "read");
      graph.assertActive();
      if (destination.nodeDid) return destination.nodeDid;
      host = destination.url;
    }
    const response = await this.fetchForGraph(graph)(`${host}/info`, { redirect: "error", signal: AbortSignal.timeout(5_000) });
    graph.assertActive();
    if (!response.ok) {
      throw await httpResponseError(response, "Failed to fetch node info");
    }
    const info = (await response.json()) as { nodeId?: unknown };
    graph.assertActive();
    if (typeof info.nodeId !== "string" || info.nodeId.length === 0) {
      throw new Error("Node /info response did not include nodeId");
    }
    return info.nodeId;
  }

  private async signRawNetworkAuthorization(input: {
    targetNode: string;
    networkId: string;
    action: string;
    facts: NetworkInvocationFact;
  }, binding?: {
    graph: ServiceGraphLifetime;
    session: ServiceSession;
    /** Sign with exactly `session` (a DelegatedAccess's own delegation), never another installed grant. */
    exactSession?: boolean;
    /** A bootstrap attempt's grants, selectable for this signature only. */
    grants?: readonly RuntimePermissionGrant[];
  }): Promise<{ authorization: string; invocationCid: string }> {
    binding?.graph.assertActive();
    if (!this.wasmBindings.invokeAny) {
      throw new Error("WASM binding does not support raw-resource invokeAny");
    }
    if (!this.wasmBindings.computeCid) {
      throw new Error("WASM binding does not support invocation CID computation");
    }
    const session = binding?.session ?? this.requireEncryptionSession();
    const entries = [
      {
        resource: input.networkId,
        service: "encryption",
        path: input.networkId,
        action: input.action,
      },
    ];
    const facts = [input.facts as Record<string, unknown>];
    const headers = binding?.exactSession
      ? this.wasmBindings.invokeAny(session, entries, facts)
      : (binding?.grants ? this.invokeAnySelecting(binding.grants) : this.invokeAnyWithRuntimePermissions)(session, entries, facts);
    const signingSession = binding?.exactSession
      ? session
      : this.selectInvokeAnySession(session, entries, binding?.grants).session;
    const authorization = authorizationHeader(headers);
    const audienceBound = await rewriteInvocationAudience(
      authorization,
      input.targetNode,
      signingSession.jwk,
    );
    binding?.graph.assertActive();
    return {
      authorization: audienceBound,
      invocationCid: this.wasmBindings.computeCid(
        new TextEncoder().encode(audienceBound),
        0x55n,
      ),
    };
  }

  private async encryptionDestination(networkId: string): Promise<ResourceDestination & { nodeDid: string }> {
    const destinations = await this.routingDestinations(networkId, "encryption");
    if (destinations.length === 0) throw new Error("No encryption destination is registered");
    const { target: destination } = await firstVerifiedDestination(this.orderDestinations(destinations), undefined, this.hostHealth);
    return { ...destination, nodeDid: destination.nodeDid ?? await this.fetchNodeId(destination.url) };
  }

  private async fetchEncryptionNetworkAt(
    host: string,
    networkId: string,
    fetchFn: FetchFunction,
    callerSignal?: AbortSignal,
  ): Promise<NetworkDescriptor | null> {
    let response: FetchResponse;
    const timeout = AbortSignal.timeout(5_000);
    try {
      response = await fetchFn(`${host}/encryption/networks/${encodeURIComponent(networkId)}`, {
        // node-floor-ok: Node 20.3+; floor raise tracked in TC-4280
        signal: callerSignal ? AbortSignal.any([callerSignal, timeout]) : timeout, redirect: "error",
      });
    } catch (error) {
      if (routingFailure(error) || callerSignal?.aborted ||
          (!timeout.aborted && error instanceof Error && error.name === "AbortError")) throw error;
      throw new NodeNotRespondingError([host], error);
    }
    if (response.status === 404) return null;
    if (!response.ok) {
      throw await httpResponseError(response, `Failed to fetch encryption network ${networkId}`);
    }
    const body = (await response.json()) as {
      descriptor?: NetworkDescriptor;
    } | NetworkDescriptor;
    return "descriptor" in body && body.descriptor ? body.descriptor : body as NetworkDescriptor;
  }

  private createEncryptionService(binding?: {
    graph: ServiceGraphLifetime;
    host: string;
    session: ServiceSession;
    did: string;
    address: string | undefined;
    chainId: number;
    /** See `signRawNetworkAuthorization`: decrypt signs with exactly `session`. */
    exactSession?: boolean;
  }): EncryptionService {
    const graph = binding?.graph ?? this._serviceGraph;
    // The public service path always has a ServiceContext. Keep the auth-session
    // fallback for the internal runtime-permission helpers, which construct an
    // encryption service before a ServiceContext is installed. Both paths bind
    // the resulting service to this graph, so a later graph replacement still
    // retires the captured service permanently.
    const session = binding?.session ?? this.requireEncryptionSession();
    const did = binding?.did ?? this.did;
    const address = binding?.address ?? this._address;
    const chainId = binding?.chainId ?? this._chainId;
    const crypto = this.createEncryptionCrypto();
    const transport: DecryptTransport = {
      postDecrypt: async ({ targetNode, networkId, authorization, canonicalBody, signal }) => {
        graph.assertActive();
        const destination = await this.encryptionDestination(networkId);
        if (destination.nodeDid !== targetNode) throw new NodeIdentityMismatchError(destination.url, destination.nodeDid, targetNode);
        const response = await graph.fetch(
          `${destination.url}/encryption/networks/${encodeURIComponent(networkId)}/decrypt`,
          {
            method: "POST",
            redirect: "error",
            headers: {
              Authorization: authorization,
              "Content-Type": "application/json",
            },
            body: canonicalBody,
            signal,
          },
        );
        graph.assertActive();
        if (!response.ok) {
          // A decrypt denial identifies the attempted authority, not a permission
          // named by the response body, which may describe another operation.
          const permissionHint = response.status === 401 || response.status === 403
            ? parsePermissionHint({
              service: "tinycloud.encryption",
              path: networkId,
              actions: ["tinycloud.encryption/decrypt"],
            })
            : undefined;
          // The node answers a missing network with 404 and the body "network
          // not found"; advise re-sign-in only for the owner's default network.
          throw new DecryptTransportResponseError(
            response.status,
            permissionHint,
            response.status === 404 &&
              networkId === this.getDefaultEncryptionNetworkId() &&
              (await response.text().catch(() => "")) === "network not found"
              ? `Network not found: ${networkId}. Sign in again with a current SDK to create the account's encryption network.`
              : undefined,
          );
        }
        return (await response.json()) as DecryptResponseBody;
      },
    };
    return new EncryptionService({
      requireKeyWrapV2: this.config.requireKeyWrapV2 ?? false,
      encryptDescriptorCacheTtlMs: this.config.encryptDescriptorCacheTtlMs,
      resolveTargetNode: async (networkId) => (await this.encryptionDestination(networkId)).nodeDid,
      crypto,
      signer: {
        signDecryptInvocation: async (
          input: BuildDecryptInvocationInput,
        ): Promise<BuiltDecryptInvocation> => {
          graph.assertActive();
          const signed = await this.signRawNetworkAuthorization({
            targetNode: input.targetNode,
            networkId: input.body.keyPath === undefined
              ? input.networkId
              : `${input.networkId}/${input.body.keyPath}`,
            action: DECRYPT_ACTION,
            facts: input.facts,
          }, { graph, session, exactSession: binding?.exactSession });
          graph.assertActive();
          return {
            ...signed,
            canonicalBody: canonicalizeEncryptionJson(
              input.body as unknown as CanonicalizableEncryptionJson,
            ),
          };
        },
      },
      transport,
      node: {
        fetchByNetworkId: async (networkId) => {
          graph.assertActive();
          const destination = await this.encryptionDestination(networkId);
          const descriptor = await this.fetchEncryptionNetworkAt(destination.url, networkId, graph.fetch, graph.signal);
          graph.assertActive();
          return descriptor;
        },
      },
      wellKnown: {
        fetchWellKnown: async (principal, discoveryKey) => {
          graph.assertActive();
          const networkId = this.getDefaultEncryptionNetworkId();
          // The advisory record is only for an owner with no registry record:
          // a registered owner's descriptor is authoritative at its node. A
          // session-only restore has no auth object, so ask the router.
          const routed = await this.routingDestinations(networkId, "encryption");
          if (this.auth?.registryRecordPresent || routed.some(({ nodeDid }) => nodeDid !== undefined)) return null;
          const destination = await this.encryptionDestination(networkId);
          if (!address || !didPrincipalMatches(principal, did)) {
            return null;
          }
          const publicSpaceId = makePublicSpaceId(address, chainId);
          const encodedKey = discoveryKey.split("/").map(encodeURIComponent).join("/");
          const response = await graph.fetch(
            `${destination.url}/public/${encodeURIComponent(publicSpaceId)}/kv/${encodedKey}`,
            { method: "GET", redirect: "error" },
          );
          graph.assertActive();
          if (!response.ok) {
            return null;
          }
          const body = await response.json() as
            | NetworkDescriptor
            | { descriptor?: NetworkDescriptor };
          graph.assertActive();
          return "descriptor" in body && body.descriptor
            ? body.descriptor
            : (body as NetworkDescriptor);
        },
      },
      assertActive: () => graph.assertActive(),
    });
  }

  private getEncryptionService(): EncryptionService {
    if (!this._serviceContext) {
      throw new Error("Not signed in. Call signIn() first.");
    }
    if (!this._encryption) {
      this._encryption = this.createEncryptionService();
      this._encryption.initialize(this._serviceContext);
      this._serviceContext.registerService("encryption", this._encryption);
    }
    return this._encryption;
  }

  private createVaultService(
    spaceId: string,
    kv: IKVService,
    encryptionService = this.getEncryptionService(),
    nodeContext?: {
      did: string;
      serviceGraph?: ServiceGraphLifetime;
      /** The session whose delegation proves decrypt authority; defaults to this node's. */
      session?: ServiceSession;
    },
  ): DataVaultService {
    const serviceGraph = nodeContext?.serviceGraph ?? this._serviceGraph;
    const did = nodeContext?.did ?? this.did;
    const ownerDid = this.ownerDidFromSpaceId(spaceId) ?? did;
    const session = nodeContext?.session;
    let delegatedKeys: Promise<NamedKeyClient> | undefined;
    return new DataVaultService({
      spaceId,
      encryption: {
        networkId: `urn:tinycloud:encryption:${ownerDid}:${DEFAULT_ENCRYPTION_NETWORK_NAME}`,
        service: encryptionService,
        decryptCapabilityProof: () => ({
          proofs: [(session ?? this.requireServiceSession()).delegationCid],
        }),
        // Secrets' own keys (TC-3284). A delegated vault signs with exactly its
        // delegation's session, never this node's or another installed grant.
        namedKeys: () => session === undefined
          ? (this._namedKeyClient ??= import("./encryption-keys.js").then(({ createNamedKeyClient }) => createNamedKeyClient(this)))
          : (delegatedKeys ??= import("./encryption-keys.js").then(({ createNamedKeyClient }) =>
            createNamedKeyClient(this, { binding: { graph: serviceGraph, session, exactSession: true } }))),
      },
      tc: { kv },
    });
  }

  /**
   * Initialize the v2 delegation system services.
   * @internal
   */
  private initializeV2Services(serviceSession: ServiceSession): void {
    const graph = this._serviceGraph;
    const resourceTransport = this.createResourceTransport(graph, serviceSession);

    // Initialize CapabilityKeyRegistry
    this._capabilityRegistry = new CapabilityKeyRegistry();

    const tcSession = this.auth?.tinyCloudSession;
    // Register the session key with its capabilities
    if (tcSession && this._address) {
      const sessionKey: KeyInfo = {
        id: tcSession.sessionKey,
        did: tcSession.verificationMethod,
        type: "session",
        // Cast jwk from generic object to JWK - we know it has the required structure
        jwk: tcSession.jwk as JWK,
        priority: 0, // Session keys have highest priority
      };

      // Create root delegation for the session
      const rootDelegation: Delegation = {
        cid: tcSession.delegationCid,
        delegateDID: tcSession.verificationMethod,
        spaceId: tcSession.spaceId,
        path: "", // Root access
        actions: [...ROOT_DELEGATION_ACTIONS],
        expiry: this.getSignedSessionExpiry(),
        isRevoked: false,
        allowSubDelegation: true,
      };

      // Register root delegations
      const delegations = [rootDelegation];

      // If session includes additional spaces (e.g., public), register delegations for those too
      if (tcSession.spaces) {
        for (const [spaceName, spaceId] of Object.entries(tcSession.spaces)) {
          delegations.push({
            cid: tcSession.delegationCid,
            delegateDID: tcSession.verificationMethod,
            spaceId,
            path: "",
            actions: [...ROOT_DELEGATION_ACTIONS],
            expiry: this.getSignedSessionExpiry(),
            isRevoked: false,
            allowSubDelegation: true,
          });
        }
      }

      this._capabilityRegistry.registerKey(sessionKey, delegations);
    }

    // Initialize DelegationManager
    this._delegationManager = new DelegationManager({
      hosts: [this.config.host!],
      accountSpaceId: this.accountSpaceId,
      session: serviceSession,
      invoke: graph.invoke,
      invokeAny: graph.invokeAny,
      signOwnerRevocation: this.signer ? (cid) => this.signOwnerRevocation(cid) : undefined,
      sessionInvocationSigner: this.sessionInvocationSignerFor(serviceSession),
      fetch: graph.fetch,
      resourceTransport,
    });

    // Initialize SpaceService
    this._spaceService = new SpaceService({
      hosts: [this.config.host!],
      session: serviceSession,
      invoke: graph.invoke,
      fetch: graph.fetch,
      resourceTransport,
      capabilityRegistry: this._capabilityRegistry,
      userDid: this.did,
      createKVService: (spaceId: string) => {
        graph.assertActive();
        return this.createSpaceScopedKVService(spaceId);
      },
      createVaultService: (spaceId: string) => {
        graph.assertActive();
        const kvService = this.createSpaceScopedKVService(spaceId);
        const vaultService = this.createVaultService(spaceId, kvService);
        if (this._serviceContext) {
          vaultService.initialize(this._serviceContext);
        }
        return vaultService;
      },
      createSecretsService: (spaceId: string) => {
        graph.assertActive();
        return this.secretsForSpace(spaceId);
      },
      // Enable space.delegations.create() via SIWE-based delegation
      createDelegation: async (params) => {
        try {
          graph.assertActive();
          // Use the existing createDelegation method which calls /delegate with SIWE
          const portableDelegation = await this.createDelegation({
            delegateDID: params.delegateDID,
            path: params.path,
            actions: params.actions,
            disableSubDelegation: params.disableSubDelegation,
            expiryMs: params.expiry
              ? params.expiry.getTime() - Date.now()
              : undefined,
          });

          // Convert PortableDelegation to Delegation type for Space API
          const delegation: Delegation = {
            cid: portableDelegation.cid,
            delegateDID: portableDelegation.delegateDID,
            delegatorDID: this.did,
            spaceId: portableDelegation.spaceId,
            path: portableDelegation.path,
            actions: portableDelegation.actions,
            expiry: portableDelegation.expiry,
            isRevoked: false,
            allowSubDelegation: !portableDelegation.disableSubDelegation,
            createdAt: new Date(),
            authHeader: portableDelegation.delegationHeader.Authorization,
          };

          return { ok: true, data: delegation };
        } catch (error) {
          return {
            ok: false,
            error: {
              code: "CREATION_FAILED",
              message: error instanceof Error ? error.message : String(error),
              service: "delegation",
            },
          };
        }
      },
      onSpaceRegistered: async (space) => {
        graph.assertActive();
        await this.account.spaces.register(space);
      },
      isStorageFull: () => this.ownStorageFull,
    });

    // A SharingService retains its invoke/fetch functions and lifetime guard.
    // Recreate it for this graph instead of updating the receive-only instance
    // from the graph that was just retired during a subsequent sign-in.
    this._sharingService = new SharingService({
      createPlacement: this.config.sharePlacementSigner || this.config.privateKey
        ? share => this.createPlacementForShare(graph, share) : undefined,
      receivedPlacementTransport: share => this.transportForPlacedShare(graph, share),
      receivedHostHintTransport: host => this.transportForShareHost(graph, host),
      hosts: [this.config.host!],
      session: serviceSession,
      invoke: graph.invoke,
      fetch: graph.fetch,
      resourceTransport,
      assertActive: () => graph.assertActive(),
      keyProvider: this._keyProvider,
      registry: this._capabilityRegistry,
      sessionExpiry: this.getSignedSessionExpiry(),
      createDelegationWasm: (params) => {
        graph.assertActive();
        return this.createDelegationWrapper(params);
      },
      computeCid: (data, codec) => {
        if (!this.wasmBindings.computeCid) throw new Error("computeCid is unavailable");
        return this.wasmBindings.computeCid(data, codec);
      },
      createKVService: (config) => {
        graph.assertActive();
        const service = new KVService({ prefix: config.pathPrefix?.replace(/\/$/, "") });
        const context = graph.track(createServiceContext({
          requestSink: graph.requestSink,
          invoke: config.invoke,
          fetch: config.fetch ?? graph.fetch,
          hosts: config.hosts,
          telemetry: this.config.telemetry,
          retryPolicy: this.config.retryPolicy,
        }));
        context.setSession(config.session);
        service.initialize(context);
        this.attachReplicationKV(config.session.spaceId, service);
        return service;
      },
      onRootDelegationNeeded: this.signer
        ? async (params) => {
          graph.assertActive();
          const delegation = await this.createRootDelegationForSharing(
            params,
            () => graph.assertActive(),
          );
          graph.assertActive();
          return delegation;
        }
        : undefined,
    });

    // Wire up SharingService to SpaceService for space.sharing.generate()
    this._spaceService.updateConfig({
      sharingService: this._sharingService,
    });
  }

  /**
   * Get the session expiry time.
   * @internal
   */
  private getSessionExpiry(): Date {
    // Default to the SESSION tier (7 days) if not explicitly set
    const expirationMs = this.config.sessionExpirationMs ?? DEFAULT_SESSION_EXPIRATION_MS;
    return new Date(Date.now() + expirationMs);
  }

  /**
   * The expiry of the session that was actually signed, so the registry root
   * and the sharing service never outlive or undercut what the SIWE grants
   * (a user may change the expiry in the OpenKey approval).
   *
   * Any expiry the SIWE parses to is used exactly as signed, however near or
   * far. The configured lifetime is used only when the SIWE cannot be parsed
   * (the session is already established, so failing sign-in here would be
   * worse; real sign-ins verify the SIWE first) or when a valid SIWE carries
   * no `Expiration Time` line, as the other `extractSiweExpiration` callers do.
   * @internal
   */
  private getSignedSessionExpiry(): Date {
    const siwe = this.auth?.tinyCloudSession?.siwe;
    if (!siwe) return this.getSessionExpiry();
    let signed: Date | undefined;
    try {
      signed = extractSiweExpiration(siwe);
    } catch {
      return this.getSessionExpiry();
    }
    return signed ?? this.getSessionExpiry();
  }

  /**
   * Wrapper for the WASM createDelegation function.
   *
   * The WASM call now takes a multi-resource `abilities` map
   * (matching `prepareSession`'s shape) and emits ONE UCAN that
   * covers every `(service, path, actions)` entry. We mirror the raw
   * result back through `CreateDelegationWasmResult`, converting the
   * seconds-since-epoch `expiry` to a Date and normalizing the
   * `delegateDid` → `delegateDID` case.
   *
   * Both SharingService (single-entry) and
   * {@link TinyCloudNode.delegateTo} (multi-entry) drive this through
   * the same code path so there's exactly one place that touches the
   * WASM boundary. `terminal` adds the node's terminal marker, which the
   * WASM builder cannot emit.
   *
   * @internal
   */
  private createDelegationWrapper(params: CreateDelegationWasmParams, terminal = params.disableSubDelegation === true): CreateDelegationWasmResult {
    // Convert ServiceSession to the format WASM expects
    const wasmSession = {
      delegationHeader: params.session.delegationHeader,
      delegationCid: params.session.delegationCid,
      jwk: params.session.jwk,
      spaceId: params.session.spaceId,
      // Session storage carries the verification method as a DID URL
      // (`did:key:...#key-id`). The Rust UCAN builder expects the principal
      // DID here and rejects the fragment as an invalid audience DID.
      verificationMethod: params.session.verificationMethod.split("#", 1)[0],
    };

    assertExpiryWithinTechnicalLimit(params.expirationSecs * 1000, "ucan");
    const result = this.wasmBindings.createDelegation(
      wasmSession,
      params.delegateDID,
      params.spaceId,
      params.abilities,
      params.expirationSecs,
      params.notBeforeSecs
    );

    return {
      ...(terminal
        ? markDelegationTerminal(result.delegation, params.session.jwk)
        : { delegation: result.delegation, cid: result.cid }),
      // Rust serde `rename_all = "camelCase"` emits `delegateDid`
      // (lowercase d); the TypeScript interface uses `delegateDID`
      // (historical, matches Delegation.delegateDID). Normalize here.
      delegateDID: result.delegateDid ?? result.delegateDID,
      expiry: new Date(result.expiry * 1000),
      resources: result.resources,
    };
  }

  /**
   * Create a direct root delegation from the wallet to a share key.
   * This bypasses the session delegation chain, allowing share links
   * with expiry longer than the current session.
   * @internal
   */
  async createOwnerDelegation(
    params: CreateOwnerDelegationParams,
    assertActive?: () => void,
    onPrepared?: (delegation: Delegation) => Promise<void>,
  ): Promise<OwnerDelegationReceipt> {
    const graph = this._serviceGraph;
    const assertOwnerGraphActive = assertActive ?? graph.assertActive.bind(graph);
    assertOwnerGraphActive();
    if (!params.delegateDid.startsWith("did:key:")) {
      throw new Error("Owner delegation requires an external did:key audience and bounded capabilities");
    }
    const permissions = ownerDelegationPermissions(params);
    const now = new Date();
    if (!(params.expiresAt instanceof Date) || params.expiresAt.getTime() <= now.getTime()) {
      throw new Error("Owner delegation expiry must be explicit, future, and a valid date");
    }
    assertExpiryWithinTechnicalLimit(params.expiresAt, "siwe");
    if (!this.signer) throw new Error("Owner wallet signer is required");
    const session = this.currentTinyCloudSession();
    if (!session) throw new Error("Owner session is required");
    const ownerDid = pkhDid(session.address, session.chainId);
    for (const permission of permissions) {
      if (
        permission.service === ENCRYPTION_PERMISSION_SERVICE
        && !principalDidEquals(parseNetworkId(permission.path).ownerDid, ownerDid)
      ) {
        throw new Error("Owner delegation cannot grant a foreign encryption network");
      }
    }
    const { abilities, rawAbilities } = ownerPermissionsToAbilities(permissions);
    const primary = permissions[0]!;

    const host = this.config.host!;
    const prepared = this.wasmBindings.prepareSession({
      abilities,
      ...(Object.keys(rawAbilities).length === 0 ? {} : { rawAbilities }),
      address: this.wasmBindings.ensureEip55(session.address),
      chainId: session.chainId,
      domain: this.siweDomain,
      issuedAt: now.toISOString(),
      expirationTime: params.expiresAt.toISOString(),
      spaceId: params.spaceId,
      delegateUri: params.delegateDid,
    });
    const signature = await this.signer.signMessage(prepared.siwe);
    assertOwnerGraphActive();
    const delegationSession = this.wasmBindings.completeSessionSetup({ ...prepared, signature });
    const delegation: Delegation = {
      cid: delegationSession.delegationCid,
      delegateDID: params.delegateDid,
      delegatorDID: ownerDid,
      spaceId: params.spaceId,
      path: primary.path,
      actions: [...primary.actions],
      expiry: params.expiresAt,
      isRevoked: false,
      allowSubDelegation: true,
      createdAt: now,
      authHeader: delegationSession.delegationHeader.Authorization,
    };
    if (onPrepared) await onPrepared(delegation);
    assertOwnerGraphActive();
    const activation = await this.activateSignedSession(delegationSession, prepared.siwe, graph.signal);
    assertOwnerGraphActive();
    if (!activation.success) {
      throw Object.assign(
        new Error(`Owner delegation import failed: ${activation.status} ${activation.error ?? ""}`.trim()),
        { cause: activation },
      );
    }

    return {
      delegation,
      signedDagCbor: decodeAuthorizationBytes(delegationSession.delegationHeader.Authorization),
      delegationCid: delegationSession.delegationCid,
      permissions,
      nodeReceipt: {
        commitEventCid: (activation as typeof activation & { commitEventCid?: string }).commitEventCid,
        activated: activation.activated ?? [],
        skipped: activation.skipped ?? [],
      },
    };
  }

  /**
   * Sign a wallet (CACAO) revocation of the delegation `cid` for the node's
   * `POST /revoke`, and return its Authorization header value. The node
   * accepts it when the owner delegated `cid` or owns a space its abilities
   * target, whichever key issued it. Valid for 10 minutes. Requires the
   * owner wallet signer.
   */
  async signOwnerRevocation(cid: string): Promise<string> {
    if (!this.signer) throw new Error("Owner wallet signer is required");
    const session = this.currentTinyCloudSession();
    if (!session) throw new Error("Owner session is required");
    const issuedAt = new Date();
    const siwe = new SiweMessage({
      domain: this.siweDomain,
      address: this.wasmBindings.ensureEip55(session.address),
      uri: `ucan:${cid}`,
      version: "1",
      chainId: session.chainId,
      nonce: generateNonce(),
      issuedAt: issuedAt.toISOString(),
      expirationTime: new Date(issuedAt.getTime() + OWNER_REVOCATION_WINDOW_MS).toISOString(),
    }).prepareMessage();
    const signature = await this.signer.signMessage(siwe);
    return this.wasmBindings.siweToDelegationHeaders({ siwe, signature }).Authorization;
  }

  /** Register a signed policy and sibling roots with this Node's Policy/v3 runtime. */
  async registerPolicy(
    params: Omit<RegisterPolicyV3Input, "nodeOrigin" | "fetch">,
  ): Promise<RegisterPolicyV3Receipt> {
    const graph = this._serviceGraph;
    graph.assertActive();
    const source = params.policy.contentSource;
    if (typeof source !== "object" || source === null || !("kvResource" in source) || typeof source.kvResource !== "string") {
      throw new ResourceNotRoutedError("policy content source");
    }
    const resource = routingResourceOf(source.kvResource);
    let receipt: RegisterPolicyV3Receipt | undefined;
    await this.resourceTransport([{ resource, access: "write" }], async (target) => {
      let response: FetchResponse | undefined;
      const registered = await registerPolicyV3({
        ...params,
        nodeOrigin: target.url,
        fetch: async (url, init) => {
          response = await target.fetch(url, init);
          return response;
        },
      });
      receipt ??= registered;
      return response!;
    }, { nodeLocal: true, nodeDid: params.expectedNodeAudience });
    return receipt!;
  }

  /**
   * Authorize one short-lived v3 delivery. `shareUrl` is the short `/s/<id>#v=4&k=…&c=…` link: the node fetches the
   * sealed body by id and opens it with the link's key, so the body of the request carries the link and nothing else
   * of the share. `envelope` is the signed v3 envelope the sender holds; it checks the node's admission here and is
   * not sent.
   */
  async authorizeShareDeliveryV3(input: {
    readonly envelope: Record<string, CanonicalJson | undefined>;
    readonly resourcePath: string;
    readonly recipientEmail: string;
    readonly shareUrl: string;
    readonly documentName: string;
    readonly expiresAt: string;
    readonly deliveryAudience: string;
    /** Stable caller retry identity. It is hashed into the protocol's 16-byte JTI. */
    readonly idempotencyKey: string;
    /** The origins `shareUrl` may be on: the node's `return_origin`. Default: `https://share.tinycloud.xyz`. */
    readonly trustedOrigins?: readonly string[];
  }): Promise<ShareDeliveryAuthorizationV3Receipt> {
    const graph = this._serviceGraph;
    graph.assertActive();
    const session = this.currentTinyCloudSession();
    const serviceSession = this._serviceContext?.session;
    if (!session || !serviceSession) throw new Error("Share delivery requires an authenticated session");
    const transport = this.createResourceTransport(graph, serviceSession);
    const senderKeyDid = session.verificationMethod.split("#", 1)[0]!;
    assertExpiryWithinTechnicalLimit(new Date(input.expiresAt), "siwe");
    const envelopeRef = await shortDeliveryLinkBodyCid(input.shareUrl, input.trustedOrigins);
    graph.assertActive();
    const idempotencyBytes = new TextEncoder().encode(input.idempotencyKey);
    if (idempotencyBytes.byteLength === 0 || idempotencyBytes.byteLength > 512) {
      throw new Error("Share delivery idempotency key is invalid");
    }
    // Node and OpenCredentials deduplicate on the signed 16-byte JTI/nonce.
    // Never send the caller's opaque retry key over the wire: it can contain
    // application identifiers and has no protocol meaning beyond this binding.
    const jtiDigest = new Uint8Array(await crypto.subtle.digest("SHA-256", idempotencyBytes));
    graph.assertActive();
    const body = {
      recipientEmail: input.recipientEmail,
      shareUrl: input.shareUrl,
      documentName: input.documentName,
      jti: base64UrlEncode(jtiDigest.slice(0, 16)),
      // Re-normalised through Date, so the sent value is always `YYYY-MM-DDTHH:mm:ss.SSSZ` (UTC, three digits).
      expiresAt: new Date(input.expiresAt).toISOString(),
    };
    const requestBodyDigest = base64UrlEncode(new Uint8Array(await crypto.subtle.digest("SHA-256", new TextEncoder().encode(canonicalizeEncryptionJson(body)))));
    graph.assertActive();
    const request = { ...body, requestBodyDigest };
    // The node records this invocation's signer as the admission's senderKeyDid,
    // and the receipt below is bound to (and countersigned by) credentialHolderDid.
    // Sign with the primary session key so both are the same key; a broader
    // runtime grant held by a different key would make the receipt unusable.
    // Accepted trade-off: if the primary recap lacks kv/get on the resource, the
    // node now refuses this invocation, where a covering grant used to be tried.
    // Same single-capability binding ordinary KV reads use; serviceSession.spaceId is session.spaceId.
    const authorization = authorizationHeader(this.wasmBindings.invoke(serviceSession, "kv", input.resourcePath, "tinycloud.kv/get"));
    const response = await transport([{ resource: serviceSession.spaceId, access: "read" }], async (target) => {
      const signed = await target.bindAudience(authorization);
      graph.assertActive();
      return target.fetch(`${target.url}/policy/v3/deliveries/authorize`, {
        method: "POST",
        headers: { accept: "application/json", "content-type": "application/json", authorization: signed },
        body: canonicalizeEncryptionJson(request),
      });
    });
    graph.assertActive();
    // 422 (the body did not parse) and 400 (it failed the node's checks) are one refusal with one error.
    if (response.status === 400 || response.status === 422) throw new ShareDeliveryRefusedError();
    if (!response.ok) {
      // The node's reply is part of the message. The whole reply is redacted before it is cut to 512 characters, so a
      // link or key that crosses the cut is replaced too.
      const reply = await response.text().catch(() => response.statusText);
      graph.assertActive();
      const body = (await withoutShareLink(reply, input.shareUrl)).trim().slice(0, 512);
      graph.assertActive();
      throw Object.assign(new Error(`V3 share delivery authorization failed: HTTP ${response.status}${body ? ` - ${body}` : ""}`), { status: response.status });
    }
    const responseBytes = new Uint8Array(await response.arrayBuffer());
    graph.assertActive();
    const verified = await verifyShareDeliveryAuthorizationV3Bytes(responseBytes, {
      request,
      envelope: input.envelope,
      envelopeRef,
      senderKeyDid,
      deliveryAudience: input.deliveryAudience,
    });
    graph.assertActive();
    const requestDigest = new Uint8Array(await crypto.subtle.digest(
      "SHA-256",
      new TextEncoder().encode(`${CREDENTIAL_INVITATION_REQUEST_DOMAIN}${canonicalizeEncryptionJson(verified.request as any)}`),
    ));
    graph.assertActive();
    const signature = await signBytesWithJwk(requestDigest, session.jwk);
    graph.assertActive();
    return {
      ...verified,
      proof: {
        alg: "EdDSA",
        kid: senderKeyDid,
        signature: base64UrlEncode(signature),
      },
    };
  }

  private async createRootDelegationForSharing(params: {
    onPrepared?: (delegation: Delegation) => Promise<void>;
    shareKeyDID: string;
    spaceId: string;
    path: string;
    actions: string[];
    resources?: Array<{ path: string; actions: string[] }>;
    requestedExpiry: Date;
  }, assertActive?: () => void): Promise<Delegation | undefined> {
    // A share past the technical limit is a clear refusal, not a swallowed failure below.
    assertExpiryWithinTechnicalLimit(params.requestedExpiry, "siwe");
    // One resource keeps the path/actions shape; several are one permission each,
    // in share order, so the returned delegation's flat path is the share's first.
    const authority = params.resources && params.resources.length > 1
      ? {
        permissions: params.resources.map((resource) => ({
          service: resource.actions[0]?.split("/", 1)[0] ?? "",
          path: resource.path,
          actions: [...resource.actions],
        })),
      }
      : { path: params.path, actions: params.actions };
    try {
      return (await this.createOwnerDelegation({
        delegateDid: params.shareKeyDID,
        spaceId: params.spaceId,
        ...authority,
        expiresAt: params.requestedExpiry,
      }, assertActive, params.onPrepared)).delegation;
    } catch {
      assertActive?.();
      return undefined;
    }
  }

  /**
   * Track a received delegation in the capability registry.
   * @internal
   */
  private trackReceivedDelegation(delegation: PortableDelegation, jwk: JWK): void {
    if (!this._capabilityRegistry) {
      return;
    }

    const keyInfo: KeyInfo = {
      id: `received:${delegation.cid}`,
      did: this.sessionDid,
      type: "ingested",
      jwk,
      priority: 2,
    };

    // Convert PortableDelegation to Delegation type
    const delegationRecord: Delegation = {
      cid: delegation.cid,
      delegateDID: delegation.delegateDID,
      spaceId: delegation.spaceId,
      path: delegation.path,
      actions: delegation.actions,
      expiry: delegation.expiry,
      isRevoked: false,
      allowSubDelegation: !delegation.disableSubDelegation,
    };

    this._capabilityRegistry.ingestKey(keyInfo, delegationRecord);
  }

  /**
   * Key-value storage operations on this user's space.
   */
  get kv(): IKVService {
    if (!this._kv) {
      throw new Error("Not signed in. Call signIn() first.");
    }
    return this._kv;
  }

  /**
   * SQL database operations on this user's space.
   */
  get sql(): ISQLService {
    if (!this._sql) {
      const features = this.nodeFeatures;
      if (features.length > 0 && !features.includes("sql")) {
        throw new UnsupportedFeatureError("sql", this.config.host!, features);
      }
      throw new Error("Not signed in. Call signIn() first.");
    }
    return this._sql;
  }

  /**
   * Get an SQL service scoped to a specific space.
   *
   * Mirrors {@link SpaceService}'s per-space KV factory: clones the active
   * service context and overrides its session's spaceId so that subsequent
   * `sql/<dbName>/<action>` invocations route to that space. Useful when
   * the caller already holds a delegation covering the target space (e.g.
   * via {@link grantRuntimePermissions} or {@link useRuntimeDelegation})
   * but the SDK's per-space SQL surface isn't otherwise exposed.
   *
   * Does NOT auto-create the space.
   *
   * @param spaceId - Full space URI (`tinycloud:pkh:eip155:<chain>:<addr>:<name>`).
   */
  sqlForSpace(spaceId: string): ISQLService {
    if (!this._serviceContext || !this._serviceContext.session) {
      throw new Error("Not signed in. Call signIn() first.");
    }

    const sql = new SQLService({});
    const spaceScopedContext = this._serviceGraph.track(createServiceContext({
      requestSink: this._serviceGraph.requestSink,
      invoke: this._serviceContext.invoke,
      invokeAny: this._serviceContext.invokeAny,
      fetch: unrecordedFetchOf(this._serviceContext),
      hosts: this._serviceContext.hosts,
      telemetry: this.config.telemetry,
      retryPolicy: this.config.retryPolicy,
    }));
    spaceScopedContext.setSession({ ...this._serviceContext.session, spaceId });
    sql.initialize(spaceScopedContext);
    return sql;
  }

  /**
   * Get a KV service scoped to a specific space.
   *
   * The KV counterpart to {@link sqlForSpace}: clones the active service
   * context and overrides its session's spaceId so that subsequent
   * `kv/<action>` invocations route to that space. Useful for reading data
   * that a manifest app stores outside the primary space (e.g. transcripts a
   * `defaults: true` app keeps under the owner's `applications` space), when
   * the caller already holds a delegation covering the target space.
   *
   * Does NOT auto-create the space.
   *
   * @param spaceId - Full space URI (`tinycloud:pkh:eip155:<chain>:<addr>:<name>`).
   */
  kvForSpace(spaceId: string): IKVService {
    if (!this._serviceContext || !this._serviceContext.session) {
      throw new Error("Not signed in. Call signIn() first.");
    }

    const kv = new KVService({});
    const spaceScopedContext = this._serviceGraph.track(createServiceContext({
      requestSink: this._serviceGraph.requestSink,
      invoke: this._serviceContext.invoke,
      invokeAny: this._serviceContext.invokeAny,
      fetch: unrecordedFetchOf(this._serviceContext),
      hosts: this._serviceContext.hosts,
    }));
    spaceScopedContext.setSession({ ...this._serviceContext.session, spaceId });
    kv.initialize(spaceScopedContext);
    this.attachReplicationKV(spaceId, kv);
    return kv;
  }

  /**
   * DuckDB database operations on this user's space.
   */
  get duckdb(): IDuckDbService {
    if (!this._duckdb) {
      const features = this.nodeFeatures;
      if (features.length > 0 && !features.includes("duckdb")) {
        throw new UnsupportedFeatureError("duckdb", this.config.host!, features);
      }
      throw new Error("Not signed in. Call signIn() first.");
    }
    return this._duckdb;
  }

  /**
   * Data Vault operations - client-side encrypted KV storage, sealed to the
   * account's encryption network. Ready to use after signIn().
   */
  get vault(): IDataVaultService {
    if (!this._vault) {
      throw new Error("Not signed in. Call signIn() first.");
    }
    return this._vault;
  }

  /**
   * Network-scoped encryption/decrypt service.
   */
  get encryption(): IEncryptionService {
    return this.getEncryptionService();
  }

  /** Named keys bound to the current session. */
  get keys(): NamedKeyClient {
    return new Proxy({} as NamedKeyClient, {
      get: (_target, property) => {
        // Cache resets: nothing to reset before the client loads.
        if (property === "refreshNodeInfo" || property === "clearDescriptorCache") {
          return () => { void this._namedKeyClient?.then((client) => client[property]()); };
        }
        if (typeof property !== "string" || ![
          "getPublicKey", "describeKey", "createKey", "blockKey", "unblockKey",
          "ensureKey", "encrypt", "decrypt", "decryptMany",
        ].includes(property)) return undefined;
        return (...args: unknown[]) => {
          this._namedKeyClient ??= import("./encryption-keys.js").then(({ createNamedKeyClient }) => createNamedKeyClient(this));
          return this._namedKeyClient.then((client) => {
            const method = (client as unknown as Record<string, (...args: unknown[]) => unknown>)[property];
            return method.apply(client, args);
          });
        };
      },
    });
  }

  /** Manifest key paths unavailable during the latest `signIn()` attempt. */
  get keysUnavailable(): readonly string[] {
    return this._keysUnavailable;
  }

  async getEncryptionNetwork(
    nameOrNetworkId = this.getDefaultEncryptionNetworkId(),
  ): Promise<NetworkDescriptor | null> {
    const networkId = nameOrNetworkId.startsWith("urn:tinycloud:encryption:")
      ? nameOrNetworkId
      : this.getDefaultEncryptionNetworkId(nameOrNetworkId);
    return this.fetchEncryptionNetworkAt(
      (await this.encryptionDestination(networkId)).url,
      networkId,
      globalThis.fetch.bind(globalThis),
    );
  }

  /**
   * Create one of this user's encryption networks. A network that already
   * exists is returned as it is: it is read without signing, and no
   * `network.create` is sent for it.
   */
  async createEncryptionNetwork(
    name = DEFAULT_ENCRYPTION_NETWORK_NAME,
  ): Promise<NetworkDescriptor> {
    const graph = this._serviceGraph;
    graph.assertActive();
    this.requireEncryptionSession();
    const existing = await this.getEncryptionNetwork(this.getDefaultEncryptionNetworkId(name));
    graph.assertActive();
    return existing ?? this.submitEncryptionNetworkCreate(name);
  }

  /** `scope`: a bootstrap attempt creating the network with its own grants. */
  private async submitEncryptionNetworkCreate(
    name: string,
    scope?: BootstrapScope,
  ): Promise<NetworkDescriptor> {
    const graph = scope?.graph ?? this._serviceGraph;
    graph.assertActive();
    const session = this.requireEncryptionSession();
    const ownerDid = this.did;
    const networkId = this.getDefaultEncryptionNetworkId(name);
    const destination = await this.encryptionDestination(networkId);
    graph.assertActive();
    const targetNode = destination.nodeDid;
    const body = {
      name,
      ownerDid,
      threshold: { n: 1, t: 1 },
    };
    const crypto = this.createEncryptionCrypto();
    const facts = {
      type: NETWORK_ADMIN_TYPE,
      targetNode,
      networkId,
      bodyHash: canonicalHashHex(
        crypto.sha256,
        body as unknown as CanonicalizableEncryptionJson,
      ),
      action: NETWORK_CREATE_ACTION,
    };
    const signed = await this.signRawNetworkAuthorization({
      targetNode,
      networkId,
      action: NETWORK_CREATE_ACTION,
      facts,
    }, { graph, session, grants: scope?.grants });
    graph.assertActive();
    const response = await graph.fetch(`${destination.url}/encryption/networks`, {
      method: "POST",
      redirect: "error",
      headers: {
        Authorization: signed.authorization,
        "Content-Type": "application/json",
      },
      body: canonicalizeEncryptionJson(
        body as unknown as CanonicalizableEncryptionJson,
      ),
    });
    graph.assertActive();
    // `NetworkAlreadyExists` is the only error this route maps to Conflict
    // (`NetworkNotActive`, the other Conflict in the shared error mapper, is
    // reachable only from the decrypt routes). So a 409 means the network is
    // already there — which is exactly the post-condition `create` promises.
    // Read it back rather than failing an otherwise-successful ensure.
    if (response.status === 409) {
      const existing = await this.getEncryptionNetwork(networkId);
      graph.assertActive();
      if (existing) return existing;
      throw new Error(
        `Encryption network ${networkId} already exists but could not be read back`,
      );
    }
    if (!response.ok) {
      throw await httpResponseError(response, `Failed to create encryption network ${networkId}`);
    }
    const created = (await response.json()) as { descriptor: NetworkDescriptor };
    graph.assertActive();
    return created.descriptor;
  }

  /**
   * Ensure an encryption network exists, creating it if necessary.
   *
   * @param nameOrNetworkId - Network name or full `urn:tinycloud:encryption:` id.
   * @param options - See {@link EnsureEncryptionNetworkOptions}.
   */
  async ensureEncryptionNetwork(
    nameOrNetworkId = DEFAULT_ENCRYPTION_NETWORK_NAME,
    options: EnsureEncryptionNetworkOptions = {},
  ): Promise<NetworkDescriptor> {
    return this.ensureEncryptionNetworkIn(undefined, nameOrNetworkId, options);
  }

  private async ensureEncryptionNetworkIn(
    scope: BootstrapScope | undefined,
    nameOrNetworkId: string,
    options: EnsureEncryptionNetworkOptions,
  ): Promise<NetworkDescriptor> {
    const networkId = nameOrNetworkId.startsWith("urn:tinycloud:encryption:")
      ? nameOrNetworkId
      : this.getDefaultEncryptionNetworkId(nameOrNetworkId);
    // The existence probe is worth a round trip only when the network is
    // likely to be there. On a freshly bootstrapped account it always 404s,
    // so callers that know the account is new skip straight to the create —
    // which is itself safe to race, since 409 is handled above.
    if (!options.assumeMissing) {
      const existing = await this.getEncryptionNetwork(networkId);
      if (existing) {
        return existing;
      }
    }
    const parsed = parseNetworkId(networkId);
    if (!didPrincipalMatches(parsed.ownerDid, this.did)) {
      throw new Error(
        `Cannot create encryption network ${networkId}: owner ${parsed.ownerDid} does not match signed-in DID ${this.did}`,
      );
    }
    return this.submitEncryptionNetworkCreate(parsed.name, scope);
  }

  /**
   * App-facing secrets API backed by the `secrets` space vault.
   */
  get secrets(): ISecretsService {
    if (!this._spaceService) {
      throw new Error("Not signed in. Call signIn() first.");
    }
    return this.secretsForSpace("secrets");
  }

  /**
   * App-facing secrets API backed by the requested space's vault.
   */
  secretsForSpace(spaceId: string): ISecretsService {
    if (!this._spaceService) {
      throw new Error("Not signed in. Call signIn() first.");
    }
    const resolvedSpace = spaceId.startsWith("tinycloud:")
      ? spaceId
      : this.ownedSpaceId(spaceId);
    let secrets = this._secrets.get(resolvedSpace);
    if (!secrets) {
      secrets = new NodeSecretsService({
        getService: () => this.getBaseSecrets(resolvedSpace),
        space: resolvedSpace,
        getManifest: () => this.manifest === undefined ? undefined : this.capabilityRequest?.manifests,
        hasPermissions: (permissions) => this.hasRuntimePermissions(permissions),
        grantPermissions: (additional) => this.grantRuntimePermissions(additional),
        uncoveredEntries: (permissions) =>
          permissions.filter((entry) => !this.hasRuntimePermissions([entry])),
        // `signer` is null on a session-only node, never undefined.
        canEscalate: () => this.signer != null && this.tc !== undefined,
        getEncryptionNetworkId: () => this.getEncryptionNetworkIdForSpace(resolvedSpace),
        decryptsWithNetwork: () => this.decryptsWithNetwork(this.getEncryptionNetworkIdForSpace(resolvedSpace)),
        namedKeysSupported: () => this.namedKeysSupported(),
        resolveSpace: (space) => space.startsWith("tinycloud:") ? space : this.ownedSpaceId(space),
      });
      this._secrets.set(resolvedSpace, secrets);
    }
    return secrets;
  }

  /**
   * Read a secret from an explicit target space without requesting or
   * auto-signing authority. Active runtime delegations are selected by the
   * normal KV and encryption invocation paths. A secret on its own key needs
   * `decrypt` on that key (TC-3284); one still sealed to the network key is
   * `legacy_envelope` unless the session or a grant decrypts with the network.
   */
  async readSecret(input: SecretReadInput): Promise<SecretReadResult> {
    const resolved = resolveSecretPath(input.name, { scope: input.scope });
    const targetSpace = input.space.startsWith("tinycloud:")
      ? input.space
      : this.ownedSpaceId(input.space);
    const result = await this.getBaseVault(targetSpace).readNetworkEncrypted<unknown>(
      resolved.vaultKey,
      {
        expectAad: true,
        keyPath: resolved.keyPath,
        namedKeyOnly: !this.decryptsWithNetwork(this.getEncryptionNetworkIdForSpace(targetSpace)),
      },
    );

    // Not a static import on purpose: web-sdk's root size budget has no room for it, so bundlers ship it as its own file.
    // A file that fails to load is a failed read: readSecret never rejects after the read, and nothing here caches the failure.
    const loaded = await import("./secret-read.js").catch(() => undefined);
    return loaded ? loaded.secretReadResult(result, parsePermissionHint) : { status: "read_failed" };
  }

  /**
   * Whether the signed session or any installed grant decrypts with this
   * network's root key. Unlike `hasRuntimePermissions`, no signed session is
   * needed: a delegate profile holds only its imported delegations.
   */
  private decryptsWithNetwork(networkId: string): boolean {
    const session = this.currentTinyCloudSession();
    const entry = { service: "tinycloud.encryption", path: networkId, actions: [DECRYPT_ACTION] };
    if (session !== undefined && this.sessionCoversPermissionEntries(session, [entry])) return true;
    if (!this.runtimePermissionGrants?.length) return false;
    return this.findGrantForOperation({ resource: networkId, service: "encryption", path: networkId, action: DECRYPT_ACTION }) !== undefined;
  }

  private getBaseSecrets(spaceId: string): ISecretsService {
    if (!this._spaceService) {
      throw new Error("Not signed in. Call signIn() first.");
    }
    const resolvedSpace = spaceId.startsWith("tinycloud:")
      ? spaceId
      : this.ownedSpaceId(spaceId);
    let secrets = this._baseSecrets.get(resolvedSpace);
    if (!secrets) {
      secrets = new SecretsService(() => this.getBaseVault(resolvedSpace));
      this._baseSecrets.set(resolvedSpace, secrets);
    }
    return secrets;
  }

  private getBaseVault(spaceId: string): DataVaultService {
    if (!this._spaceService) {
      throw new Error("Not signed in. Call signIn() first.");
    }
    const resolvedSpace = spaceId.startsWith("tinycloud:")
      ? spaceId
      : this.ownedSpaceId(spaceId);
    let vault = this._baseVaults.get(resolvedSpace);
    if (!vault) {
      vault = this.createVaultService(
        resolvedSpace,
        this.createSpaceScopedKVService(resolvedSpace),
      );
      if (this._serviceContext) {
        vault.initialize(this._serviceContext);
      }
      this._baseVaults.set(resolvedSpace, vault);
    }
    return vault;
  }

  /**
   * Hooks write stream subscription API.
   */
  get hooks(): IHooksService {
    if (!this._hooks) {
      throw new Error("Not signed in. Call signIn() first.");
    }
    return this._hooks;
  }

  // ===========================================================================
  // v2 Service Accessors
  // ===========================================================================

  /**
   * Get the CapabilityKeyRegistry for managing keys and their capabilities.
   *
   * The registry tracks keys (session, main, ingested) and their associated
   * delegations, enabling automatic key selection for operations.
   *
   * @example
   * ```typescript
   * const registry = alice.capabilityRegistry;
   *
   * // Get the best key for an operation
   * const key = registry.getKeyForCapability(
   *   "tinycloud://my-space/kv/data",
   *   "tinycloud.kv/get"
   * );
   *
   * // List all capabilities
   * const capabilities = registry.getAllCapabilities();
   * ```
   */
  get capabilityRegistry(): ICapabilityKeyRegistry {
    if (!this._capabilityRegistry) {
      throw new Error("CapabilityKeyRegistry not initialized.");
    }
    return this._capabilityRegistry;
  }

  /**
   * Access received delegations (recipient view).
   *
   * Use this to see what delegations have been received via useDelegation().
   *
   * @example
   * ```typescript
   * // List all received delegations
   * const received = bob.delegations.list();
   * console.log("I have access to:", received.length, "spaces");
   *
   * // Get a specific delegation by CID
   * const delegation = bob.delegations.get(cid);
   * ```
   */
  get delegations(): {
    /** List all received delegations */
    list: () => Delegation[];
    /** Get a delegation by CID */
    get: (cid: string) => Delegation | undefined;
  } {
    const registry = this._capabilityRegistry;
    if (!registry) {
      return {
        list: () => [],
        get: () => undefined,
      };
    }

    return {
      list: () => registry.getAllCapabilities().map((entry) => entry.delegation),
      get: (cid: string) => {
        const capabilities = registry.getAllCapabilities();
        const entry = capabilities.find((e) => e.delegation.cid === cid);
        return entry?.delegation;
      },
    };
  }

  /**
   * Check whether the current session or an approved runtime delegation covers
   * every requested permission. `options.grantCids` narrows which runtime
   * delegations count; the session's own permissions always do.
   */
  hasRuntimePermissions(permissions: PermissionEntry[], options?: RuntimePermissionCheckOptions): boolean {
    const session = this.currentTinyCloudSession();
    if (!session || !Array.isArray(permissions) || permissions.length === 0) {
      return false;
    }

    const expanded = expandPermissionEntriesCore(permissions);
    if (this.sessionCoversPermissionEntries(session, expanded)) {
      return true;
    }

    return this.findRuntimeGrantsForPermissionEntries(expanded, session, options?.grantCids).length > 0;
  }

  /**
   * Return installed runtime permission delegations. When `permissions` is
   * provided, only delegations currently covering those permissions are
   * returned. Base-session manifest permissions are not represented here.
   */
  getRuntimePermissionDelegations(
    permissions?: PermissionEntry[],
    options?: RuntimePermissionCheckOptions,
  ): PortableDelegation[] {
    this.pruneExpiredRuntimePermissionGrants();
    if (permissions === undefined) {
      // Exclude the synthetic primary grant: it represents the base session's
      // own recap, not an installed runtime delegation. Per this method's
      // contract, base-session manifest permissions are not represented here.
      return this.runtimePermissionGrants
        .filter((grant) => grant.provenance !== "primary")
        .map((grant) => grant.delegation);
    }

    const session = this.currentTinyCloudSession();
    if (!session || !Array.isArray(permissions) || permissions.length === 0) {
      return [];
    }
    const expanded = expandPermissionEntriesCore(permissions);
    return this.findRuntimeGrantsForPermissionEntries(expanded, session, options?.grantCids).map(
      (grant) => grant.delegation,
    );
  }

  /**
   * Reorder installed runtime permission grants to match a deterministic CID
   * order after concurrent activation. Grants not named in `cids` stay ahead
   * of reordered grants in their existing relative order.
   */
  orderRuntimePermissionDelegations(cids: readonly string[]): void {
    if (cids.length <= 1) return;
    const rank = new Map(cids.map((cid, index) => [cid, index]));
    this.runtimePermissionGrants.sort((left, right) => {
      const leftRank = rank.get(left.delegation.cid);
      const rightRank = rank.get(right.delegation.cid);
      if (leftRank === undefined && rightRank === undefined) return 0;
      if (leftRank === undefined) return -1;
      if (rightRank === undefined) return 1;
      return leftRank - rightRank;
    });
  }

  /**
   * Return the effective capabilities of installed runtime grants.
   *
   * The result is projected from the SDK's activated, expiry-pruned grant
   * operations rather than from PortableDelegation transport metadata. Base
   * session authority is intentionally omitted; callers that need the full
   * live authority must combine this with {@link getVerifiedSessionCapabilities}.
   */
  getEffectiveRuntimePermissionEntries(): PermissionEntry[] {
    const session = this.currentTinyCloudSession();
    if (!session) return [];

    this.pruneExpiredRuntimePermissionGrants();
    const grouped = new Map<string, PermissionEntry>();
    for (const grant of this.runtimePermissionGrants) {
      if (grant.provenance === "primary") continue;
      for (const operation of grant.operations) {
        const service = SERVICE_SHORT_TO_LONG[operation.service];
        if (service === undefined || typeof operation.path !== "string" ||
          typeof operation.action !== "string") {
          continue;
        }

        let space: string | undefined;
        if (service !== "tinycloud.encryption" || operation.resource === undefined) {
          if (typeof operation.spaceId !== "string") continue;
          try {
            space = this.resolvePermissionSpace(operation.spaceId, session);
          } catch {
            continue;
          }
        }

        const caveats = operation.caveats === undefined || operation.caveats.length === 0
          ? undefined
          : cloneRecapCaveats(operation.caveats);
        const identity = JSON.stringify({
          service,
          ...(space === undefined ? {} : { space }),
          path: operation.path,
          caveats: canonicalizeRecapCaveats(caveats),
        });
        const existing = grouped.get(identity);
        if (existing === undefined) {
          grouped.set(identity, {
            service,
            ...(space === undefined ? {} : { space }),
            path: operation.path,
            actions: [operation.action],
            ...(caveats === undefined ? {} : { caveats }),
          });
          continue;
        }
        if (!existing.actions.includes(operation.action)) {
          existing.actions.push(operation.action);
          existing.actions.sort();
        }
      }
    }

    return [...grouped.values()].sort((left, right) =>
      left.service.localeCompare(right.service) ||
      (left.space ?? "").localeCompare(right.space ?? "") ||
      left.path.localeCompare(right.path) ||
      left.actions.join("\u0000").localeCompare(right.actions.join("\u0000")),
    );
  }

  /**
   * Verify a wallet-signed session grant (a CACAO built from a SIWE and its
   * EIP-191 signature) issued to this instance's live session key. The
   * verifier rebuilds the CACAO from `siwe` and `signature`, so the grant is
   * accepted only when its authorization bytes and CID are exactly that CACAO,
   * its signer is `address`, its audience is this session key, it is valid
   * now, and its ReCap covers `spaceId` or names only raw encryption networks
   * (a decrypt-only grant has no space). Returns the signed ReCap and expiry.
   * Bindings without `validateSessionGrant` fall back to the session verifier,
   * which also refuses decrypt-only grants.
   */
  verifySessionGrant(grant: SessionGrantProof): VerifiedSessionGrant {
    const bindings = this.wasmBindings;
    const validate = typeof bindings.validateSessionGrant === "function"
      ? bindings.validateSessionGrant.bind(bindings)
      : bindings.validatePersistedSession?.bind(bindings);
    if (validate === undefined) {
      throw new UnsupportedSessionRestoreError("it cannot verify persisted SIWE authority");
    }
    const verified = validate({
      delegationHeader: { Authorization: grant.delegationHeader.Authorization },
      delegationCid: grant.delegationCid,
      spaceId: grant.spaceId,
      jwk: this.sessionKeyJwk,
      address: canonicalizeAddress(grant.address),
      chainId: grant.chainId,
      siwe: grant.siwe,
      signature: grant.signature,
    });
    if (typeof verified.expiresAt !== "string") {
      throw new Error("Session grant has no signed expiry.");
    }
    const expiresAt = new Date(verified.expiresAt);
    if (!Number.isFinite(expiresAt.getTime())) {
      throw new Error("Session grant has an invalid signed expiry.");
    }
    return { recap: exactVerifiedRecap(verified), expiresAt };
  }

  /**
   * `routedNotFoundIsFault`: a 404 from a node the registry routes a requested
   * space to is a routing fault (`ResourceNotRoutedError`) instead of the
   * node's refusal. Only runtime grants opt in; replay and best-effort
   * activations keep the refusal.
   */
  private async activateResourceSession(
    delegationHeader: TinyCloudSession["delegationHeader"],
    resources: Iterable<string>,
    signal: AbortSignal = this._serviceGraph.signal,
    options: { routedNotFoundIsFault?: boolean } = {},
    siwe?: string,
  ): Promise<SpaceHostResult> {
    const plan = await this.resolveActivationPlan(resources, await sessionTouchesVault({ siwe, delegationHeader }), signal);
    return this.submitActivationPlan(delegationHeader, plan, signal, options);
  }

  private async resolveActivationPlan(
    resources: Iterable<string>,
    endToEnd: boolean,
    signal: AbortSignal,
  ): Promise<ActivationPlan> {
    const targets = new Map<string, { destination: ResourceDestination; spaces: string[] }>();
    const routedSpaces: string[] = [];
    let identityConflict = false;
    let readOnlyMember = false;
    let unserved: NodeNotFoundError | undefined;
    let requestedResource: string | undefined;
    for (const resource of new Set(resources)) {
      requestedResource ??= resource;
      signal?.throwIfAborted();
      try {
        const encryption = resource.startsWith("urn:tinycloud:encryption:");
        const destinations = await this.routingDestinations(resource, encryption ? "encryption" : "host", undefined, undefined, endToEnd);
        if (!encryption && destinations.some(({ nodeDid }) => nodeDid !== undefined)) routedSpaces.push(resource);
        for (const destination of destinations) {
          let target = targets.get(destination.url);
          if (!target) {
            target = { destination, spaces: [] };
            targets.set(destination.url, target);
          }
          identityConflict ||= target.destination.nodeDid !== destination.nodeDid;
          readOnlyMember ||= destination.readOnlyMember === true;
          if (!encryption && destination.nodeDid !== undefined) target.spaces.push(resource);
        }
      } catch (error) {
        if (!(error instanceof NodeNotFoundError)) throw error;
        // A mixed grant may also name unserved resources; never route those
        // elsewhere, but register the original proof on its legitimate union.
        unserved ??= error;
      }
    }
    if (targets.size === 0) throw unserved ?? new ResourceNotRoutedError(requestedResource ?? "session grant");
    return Object.freeze({
      targets: Object.freeze([...targets.values()].map(({ destination, spaces }) => Object.freeze({
        destination: Object.freeze({ ...destination }),
        spaces: Object.freeze(spaces),
      }))),
      routedSpaces: Object.freeze(routedSpaces),
      identityConflict,
      readOnlyMember,
    });
  }

  /**
   * `keepOutcomes`: a cancellation after a destination has answered is
   * reported with those outcomes instead of alone. Only `delegateTo` opts in.
   */
  private async submitActivationPlan(
    delegationHeader: TinyCloudSession["delegationHeader"],
    { targets, routedSpaces }: ActivationPlan,
    signal: AbortSignal,
    { routedNotFoundIsFault = false, keepOutcomes = false }: { routedNotFoundIsFault?: boolean; keepOutcomes?: boolean },
  ): Promise<SpaceHostResult> {
    const succeeded: string[] = [];
    const accepted: SpaceHostResult[] = [];
    const failed: Array<PartialNodeWriteError["failed"][number]> = [];
    let refusal: SpaceHostResult | undefined;
    for (const { destination: target, spaces } of targets) {
      try {
        signal.throwIfAborted();
        await verifyResourceDestination(target, globalThis.fetch.bind(globalThis));
        signal.throwIfAborted();
        const timeout = AbortSignal.timeout(5_000);
        this.sessionHosts.add(target.url);
        const result = await activateSessionWithHost(target.url, delegationHeader,
          // node-floor-ok: Node 20.3+; floor raise tracked in TC-4280
          AbortSignal.any([signal, timeout]));
        if (!keepOutcomes) signal.throwIfAborted();
        this.throwRegistryRefusal(result.status, result.error ?? "");
        if (result.success) {
          const skipped = result.skipped?.find((space) => spaces.some((expected) => this.spaceIdsEqual(space, expected)));
          if (skipped) {
            failed.push({ url: target.url, status: result.status, cause: new ResourceNotRoutedError(skipped) });
            continue;
          }
          succeeded.push(target.url);
          accepted.push(result);
        } else if (routedNotFoundIsFault && result.status === 404 && spaces.length > 0) {
          // The registry routes these spaces to this node: its 404 is a routing fault, not a missing space.
          failed.push({ url: target.url, status: result.status, cause: new ResourceNotRoutedError(spaces[0]!) });
        } else {
          refusal = result;
          failed.push({ url: target.url, status: result.status, cause: result });
        }
      } catch (error) {
        if (signal.aborted && !(keepOutcomes && succeeded.length + failed.length > 0)) throw error;
        failed.push({ url: target.url, cause: signal.aborted || routingFailure(error) ? error : new NodeNotRespondingError([target.url], error) });
      }
    }
    if (failed.length > 0) {
      if (targets.length > 1) throw new PartialNodeWriteError(succeeded, failed);
      if (refusal) return refusal;
      throw failed[0]!.cause;
    }
    const activated = new Set(accepted.flatMap((result) => result.activated ?? []));
    return {
      ...accepted[0]!,
      activated: [...activated],
      skipped: [...new Set(accepted.flatMap((result) => result.skipped ?? []))]
        .filter((space) => !activated.has(space) && !routedSpaces.some((expected) => this.spaceIdsEqual(space, expected))),
    };
  }

  private activateRoutedDelegation(delegation: PortableDelegation, signal?: AbortSignal): Promise<SpaceHostResult> {
    return this.activateResourceSession(delegation.delegationHeader, this.activationResources(delegation), signal);
  }

  /** Submit the one grant `delegateTo` signed. A failure after which a node may hold it names its CID. */
  private async activatePreparedDelegation(
    delegation: PortableDelegation,
    graph: ServiceGraphLifetime,
    requireActivation: boolean,
    plan?: ActivationPlan,
  ): Promise<void> {
    const { delegationHeader } = delegation;
    // Nothing has been sent when this fails, so its error names no grant.
    plan ??= await this.resolveActivationPlan(this.activationResources(delegation), await sessionTouchesVault({ delegationHeader }), graph.signal);
    let result: SpaceHostResult;
    try {
      result = await this.submitActivationPlan(delegationHeader, plan, graph.signal, { keepOutcomes: true });
    } catch (thrown) {
      throw namePreparedGrant(thrown, delegation.cid);
    }
    try {
      graph.assertActive();
    } catch (cause) {
      throw mayHoldGrant(result) ? Object.assign(new Error(withPreparedCid((cause as Error).message, delegation.cid)), { cause }) : cause;
    }
    assertDelegationActivated(result, delegation, requireActivation);
  }

  private activationResources(delegation: PortableDelegation): string[] {
    return this.operationResources(this.operationsFromDelegation(delegation), delegation.spaceId);
  }

  private operationResources(operations: RuntimePermissionOperation[], spaceId: string): string[] {
    return operations.map((operation) =>
      operation.resource?.startsWith("urn:tinycloud:encryption:")
        ? operation.resource.split("/")[0]!
        : operation.spaceId ?? spaceId,
    );
  }

  /**
   * Activate a signed grant. Only this instance's own session passes
   * `ownSession`: it is audienced to its session key and is classified by the
   * vault names it carries. A grant to anyone else is classified by what it
   * covers, ancestors included.
   */
  private activateSignedSession(
    session: Pick<TinyCloudSession, "delegationHeader" | "spaceId">,
    siwe: string,
    signal?: AbortSignal,
    ownSession = false,
  ): Promise<SpaceHostResult> {
    const resources = this.parseRecapWithCaveats(siwe).map((entry) =>
      this.isEncryptionNetworkOperation(this.invocationServiceName(entry.service), entry.path, entry.space) ? entry.path.split("/")[0]!
        : entry.space.startsWith("tinycloud:") ? entry.space : session.spaceId,
    );
    return this.activateResourceSession(session.delegationHeader,
      resources.length > 0 ? resources : [session.spaceId], signal, {}, ownSession ? siwe : undefined);
  }

  /**
   * Install a portable runtime permission delegation into this SDK instance so
   * matching service calls and downstream `delegateTo()` calls can use it.
   */
  async useRuntimeDelegation(delegation: PortableDelegation): Promise<void> {
    const graph = this._serviceGraph;
    const session = this.currentTinyCloudSession();
    if (!session) {
      throw new SessionExpiredError(new Date(0));
    }
    if (delegation.expiry.getTime() <= Date.now()) {
      throw new SessionExpiredError(delegation.expiry);
    }

    const expectedDids = [session.verificationMethod, this.sessionDid];
    if (!expectedDids.some((did) => didPrincipalMatches(delegation.delegateDID, did))) {
      throw new Error(
        `Runtime delegation targets ${delegation.delegateDID} but this session key is ${session.verificationMethod}.`,
      );
    }

    let activateResult: SpaceHostResult;
    try {
      activateResult = await this.activateRoutedDelegation(delegation, graph.signal);
    } catch (cause) {
      graph.assertActive();
      if (routingFailure(cause)) throw cause;
      throw Object.assign(
        new Error("The TinyCloud host could not be reached to activate the delegation."),
        { code: "ACTIVATION_TRANSPORT_FAILED", cause },
      );
    }
    if (!activateResult.success) {
      if (
        this.operationsFromDelegation(delegation).some((operation) =>
          operation.resource?.startsWith("urn:cid:") === true &&
          operation.service === "delegation" &&
          operation.action === "tinycloud.delegation/revoke"
        ) &&
        activateResult.status === 401 &&
        /Cannot find parent delegation/i.test(activateResult.error ?? "")
      ) {
        throw Object.assign(
          new Error("The host cannot activate a root raw-CID revoke authority without a parent delegation."),
          { code: "RAW_RECAP_RESOURCE_UNSUPPORTED", cause: activateResult },
        );
      }
      throw Object.assign(
        new Error(`Failed to activate runtime permission delegation: ${describeHostFailure(activateResult)}`),
        { cause: activateResult },
      );
    }

    // The session may have been replaced or signed out during activation.
    graph.assertActive();
    this.runtimePermissionGrants = this.runtimePermissionGrants.filter(
      (grant) => grant.delegation.cid !== delegation.cid,
    );
    this.runtimePermissionGrants.push(
      this.runtimeGrantFromDelegation(delegation, session),
    );
  }

  /**
   * Store additional permissions as narrow delegations to the current session
   * key. Future service invocations automatically use a stored delegation when
   * its `(space, service, path, action)` covers the request.
   *
   * A request across several spaces is one signed SIWE: every returned
   * per-space delegation shares its cid and header, and its ReCap names every
   * requested space, missing ones included. Do not persist or replay these
   * delegations (replay rebuilds resources from the ReCap and ignores which
   * spaces the node skipped); revoking one revokes all of them.
   */
  async grantRuntimePermissions(
    permissions: PermissionEntry[],
    options?: RuntimePermissionGrantOptions,
  ): Promise<PortableDelegation[]> {
    if (!Array.isArray(permissions) || permissions.length === 0) {
      throw new Error("grantRuntimePermissions requires a non-empty permissions array");
    }
    const graph = this._serviceGraph;
    const session = this.currentTinyCloudSession();
    if (!session) {
      throw new SessionExpiredError(new Date(0));
    }

    const sessionExpiry = this.sessionAuthorityEnd(session);
    if (sessionExpiry !== undefined) {
      const marginMs = TinyCloudNode.SESSION_EXPIRY_SAFETY_MARGIN_MS;
      if (sessionExpiry.getTime() <= Date.now() + marginMs) {
        throw new SessionExpiredError(sessionExpiry);
      }
    }

    const expanded = expandPermissionEntriesCore(permissions);
    if (this.sessionCoversPermissionEntries(session, expanded)) {
      return [];
    }

    if (options?.reuseExisting !== false) {
      const existingGrants = this.findRuntimeGrantsForPermissionEntries(expanded, session);
      if (existingGrants.length > 0) {
        return existingGrants.map((grant) => grant.delegation);
      }
    }

    // Not a static import on purpose: web-sdk's root size budget has no room for the signing half, so bundlers ship it as its own file.
    const { issueRuntimeGrants } = await import("./runtime-grants.js");
    return issueRuntimeGrants({
      wasm: this.wasmBindings,
      domain: this.siweDomain,
      host: this.config.host,
      signer: this.signer,
      lib: {
        Siwe: SiweMessage,
        canonicalizeAddress,
        parseSpaceUri,
        verifySignature: verifyEip191MessageSignature,
        expiryMs: resolveExpiryMs,
        isSecretKey: isSecretKeyEntry,
        secretKeyExpiryMs: secretKeyGrantExpiryMs,
        wholeSecond: wholeSecondExpiry,
        assertExpiry: assertExpiryWithinTechnicalLimit,
        describeFailure: describeHostFailure,
        MissingSpaces: MissingSpacesError,
        NodeNotFound: NodeNotFoundError,
        PartialNodeWrite: PartialNodeWriteError,
        ResourceNotRouted: ResourceNotRoutedError,
      },
      assertCaveats: (entries) => this.assertDelegationCaveatsPreservable(entries),
      isEncryption: (entry) => this.isEncryptionPermissionEntry(entry),
      isRawRevocation: (entry) => this.isRawRevocationPermissionEntry(entry),
      resolveSpace: (space, current) => this.resolvePermissionSpace(space, current),
      abilities: (entries) => this.permissionsToAbilities(entries),
      resources: (entries, spaceId) => this.delegatedResourcesForEntries(entries, spaceId),
      activationResources: (delegation) => this.activationResources(delegation),
      activate: (header, resources, signal) =>
        this.activateResourceSession(header, resources, signal, { routedNotFoundIsFault: true }),
      spaceIdsEqual: (a, b) => this.spaceIdsEqual(a, b),
      operations: (entries, spaceId) => this.permissionOperations(entries, spaceId),
      retainRoot: (root) => { this.signedSessionRoots.push(root); },
      install: (grant) => this.runtimePermissionGrants.push(grant),
    }, { graph, session, sessionExpiry, expanded, options });
  }

  /**
   * Get the DelegationManager for delegation CRUD operations.
   *
   * This is the v2 delegation service providing a cleaner API than
   * the legacy createDelegation/useDelegation methods.
   *
   * @example
   * ```typescript
   * const delegations = alice.delegationManager;
   *
   * // Query account delegations
   * const page = await delegations.query();
   *
   * // Revoke a delegation
   * await delegations.revoke(delegationCid);
   * ```
   */
  get delegationManager(): DelegationManager {
    if (!this._delegationManager) {
      throw new Error("Not signed in. Call signIn() first.");
    }
    return this._delegationManager;
  }

  /**
   * Get the SpaceService for managing spaces.
   *
   * The SpaceService provides access to owned and delegated spaces,
   * including space creation, listing, and scoped operations.
   *
   * @example
   * ```typescript
   * const spaces = alice.spaces;
   *
   * // List all accessible spaces
   * const result = await spaces.list();
   *
   * // Create a new space
   * const createResult = await spaces.create('photos');
   *
   * // Get a space object for operations
   * const mySpace = spaces.get('default');
   * await mySpace.kv.put('key', 'value');
   *
   * // Check if a space exists
   * const exists = await spaces.exists('photos');
   * ```
   */
  get spaces(): ISpaceService {
    if (!this._spaceService) {
      throw new Error("Not signed in. Call signIn() first.");
    }
    return this._spaceService;
  }

  /**
   * Alias for `spaces` - get the SpaceService.
   * @see spaces
   */
  get spaceService(): ISpaceService {
    return this.spaces;
  }

  /**
   * Get a Space object by short name or full URI.
   */
  space(nameOrUri: string): ISpace {
    return this.spaces.get(nameOrUri);
  }

  /**
   * Get the SharingService for creating and receiving v2 sharing links.
   *
   * The SharingService creates sharing links with embedded private keys,
   * allowing recipients to exercise delegations without prior session setup.
   *
   * @example
   * ```typescript
   * const sharing = alice.sharing;
   *
   * // Generate a sharing link
   * const result = await sharing.generate({
   *   path: "/kv/documents/report.pdf",
   *   actions: ["tinycloud.kv/get"],
   *   expiry: new Date(Date.now() + 24 * 60 * 60 * 1000),
   * });
   *
   * if (result.ok) {
   *   console.log("Share URL:", result.data.url);
   *   // Send the URL to the recipient
   * }
   *
   * // Receive a sharing link
   * const receiveResult = await sharing.receive(shareUrl);
   * if (receiveResult.ok) {
   *   // Use the pre-configured KV service
   *   const data = await receiveResult.data.kv.get("report.pdf");
   * }
   * ```
   */
  get sharing(): ISharingService {
    // SharingService is initialized in constructor for receive-only access
    // Full capabilities (generate) are added after signIn()
    return this._sharingService;
  }

  /**
   * Alias for `sharing` - get the SharingService.
   * @see sharing
   */
  get sharingService(): ISharingService {
    return this.sharing;
  }

  // ===========================================================================
  // Public Space Methods
  // ===========================================================================

  /**
   * Ensure the user's public space exists and is accessible.
   * Creates the space and activates a session delegation for it.
   * This is the trigger for lazy public space creation — call it
   * before writing to spaces.get('public').kv.
   * Under `registryPolicy: "fail-closed"` creation goes through the
   * space-creation guard.
   */
  async ensurePublicSpace() {
    const graph = this._serviceGraph;
    graph.assertActive();
    if (!this.auth || !this.session || !this.signer) {
      throw new Error("Not signed in. Call signIn() first.");
    }

    const publicSpaceId = this.session.spaces?.public;
    if (!publicSpaceId) {
      throw new Error("Public space not enabled. Set enablePublicSpace: true in config.");
    }

    await this.assertMayCreateSpace(publicSpaceId);
    graph.assertActive();
    // Create the public space on the server (host SIWE)
    await (this.auth as NodeUserAuthorization).hostPublicSpace(publicSpaceId, graph.signal);
    graph.assertActive();

    // Create a session delegation for the public space using the session key JWK.
    // This mirrors the primary session flow (prepareSession with jwk), ensuring
    // the delegation targets the session key — not the PKH DID — so that
    // invoke() requests signed by the session key are properly authorized.
    const kvActions = [KV.PUT, KV.GET, KV.DEL, KV.LIST, KV.METADATA];
    const abilities = { kv: { "": kvActions } };
    const now = new Date();
    // EPHEMERAL tier — this sub-delegation is auto-derived from the
    // session and re-issued whenever the SDK touches the public space,
    // so a short lifetime bounds replay without forcing user re-prompts.
    const expiryMs = EXPIRY.EPHEMERAL_MS;
    const expirationTime = new Date(now.getTime() + expiryMs);

    const prepared = this.wasmBindings.prepareSession({
      abilities,
      address: this.wasmBindings.ensureEip55(this.session.address),
      chainId: this.session.chainId,
      domain: this.siweDomain,
      issuedAt: now.toISOString(),
      expirationTime: expirationTime.toISOString(),
      spaceId: publicSpaceId,
      jwk: this.session.jwk,
      parents: [this.session.delegationCid],
    });

    const signature = await this.signer.signMessage(prepared.siwe);
    graph.assertActive();

    const delegationSession = this.wasmBindings.completeSessionSetup({
      ...prepared,
      signature,
    });
    // Sign-out sends this root with the retire even if no host stores it (TC-3443).
    this.signedSessionRoots.push({
      delegationHeader: delegationSession.delegationHeader,
      delegationCid: delegationSession.delegationCid,
      spaceId: publicSpaceId,
      address: this.session.address,
      chainId: this.session.chainId,
      siwe: prepared.siwe,
      signature,
    });

    const activateResult = await this.activateSignedSession(delegationSession, prepared.siwe, graph.signal);
    graph.assertActive();

    if (!activateResult.success) {
      throw Object.assign(
        new Error(`Failed to activate public space delegation: ${describeHostFailure(activateResult)}`),
        { cause: activateResult },
      );
    }

    // Register the delegation in the capability registry so
    // spaces.get('public').kv operations are authorized
    if (this._capabilityRegistry && this.session) {
      const sessionKey: KeyInfo = {
        id: this.session.sessionKey,
        did: this.session.verificationMethod,
        type: "session",
        jwk: this.session.jwk as JWK,
        priority: 0,
      };
      this._capabilityRegistry.registerKey(sessionKey, [{
        cid: delegationSession.delegationCid,
        delegateDID: this.session.verificationMethod,
        spaceId: publicSpaceId,
        path: "",
        actions: kvActions,
        expiry: expirationTime,
        isRevoked: false,
        allowSubDelegation: true,
      }]);
    }

    // Cache a properly authorized public KV service using the new delegation
    if (this._serviceContext) {
      const publicKV = new KVService({ prefix: "" });
      const publicContext = this._serviceGraph.track(createServiceContext({
        requestSink: this._serviceGraph.requestSink,
        invoke: this._serviceGraph.invoke,
        fetch: this._serviceGraph.fetch,
        hosts: this._serviceContext.hosts,
        telemetry: this.config.telemetry,
        retryPolicy: this.config.retryPolicy,
      }));
      publicContext.setSession({
        delegationHeader: delegationSession.delegationHeader,
        delegationCid: delegationSession.delegationCid,
        spaceId: publicSpaceId,
        verificationMethod: this.session.verificationMethod,
        jwk: this.session.jwk,
      });
      publicKV.initialize(publicContext);
      this._publicKV = publicKV;
    }
  }

  /**
   * Get a KVService scoped to the user's own public space.
   * Writes require authentication (owner/delegate).
   */
  get publicKV(): IKVService {
    if (this._publicKV) {
      return this._publicKV;
    }
    if (!this.tc) {
      throw new Error("Not signed in. Call signIn() first.");
    }
    return this.tc.publicKV;
  }

  // ===========================================================================
  // v2 Delegation Convenience Methods
  // ===========================================================================

  /**
   * Revoke a delegation with the owner wallet when available. Session-only
   * clients continue to use their delegated revocation authority.
   *
   * @param cid - The CID of the delegation to revoke
   * @returns Result indicating success or failure
   */
  async revokeDelegation(cid: string): Promise<DelegationResult<DelegationRevocationReceipt>> {
    return this.delegationManager.revoke(cid);
  }

  /** Read node-confirmed lifecycle state for one delegation. */
  async getDelegationStatus(cid: string): Promise<DelegationResult<DelegationStatus>> {
    return this.delegationManager.status(cid);
  }

  /** Compute the canonical CID of a compact UCAN or DAG-CBOR delegation authorization. */
  computeDelegationCid(authorization: string): string {
    if (!authorization || !this.wasmBindings.computeCid) {
      throw new Error("Delegation CID computation is unavailable");
    }
    const compact = authorization.replace(/^Bearer /i, "");
    return this.wasmBindings.computeCid(
      compact.includes(".")
        ? new TextEncoder().encode(compact)
        : decodeAuthorizationBytes(authorization),
      0x55n,
    );
  }

  /**
   * Check if the current session has permission for a path and action.
   *
   * @param path - The resource path to check
   * @param action - The action to check (e.g., "tinycloud.kv/get")
   * @returns Result containing boolean permission status
   */
  async checkPermission(path: string, action: string): Promise<DelegationResult<boolean>> {
    return this.delegationManager.checkPermission(path, action);
  }

  // ===========================================================================
  // Capability-chain delegation (spec: .claude/specs/capability-chain.md)
  // ===========================================================================

  /**
   * Safety margin before the session's own expiry at which {@link delegateTo}
   * will refuse to issue a derived delegation. Prevents issuing sub-delegations
   * that would be invalid by the time the recipient used them. Spec: 60 seconds.
   *
   * @internal
   */
  private static readonly SESSION_EXPIRY_SAFETY_MARGIN_MS = 60_000;

  /**
   * Issue a delegation using the capability-chain flow.
   *
   * When every requested permission is a subset of the current
   * session's recap, or of one installed runtime permission delegation,
   * the delegation is signed by the session key via WASM — no wallet
   * prompt. When at least one is NOT derivable, a
   * {@link PermissionNotInManifestError} is raised (carrying the
   * missing entries) so the caller can trigger an escalation flow
   * (e.g. `TinyCloudWeb.requestPermissions`). Passing
   * `forceWalletSign: true` bypasses the derivability check and
   * always uses the wallet-signed SIWE path — used by the legacy
   * `createDelegation` fallback and by callers that want explicit
   * wallet confirmation.
   *
   * Multi-entry delegations are now emitted as **one** signed UCAN:
   * the underlying WASM `createDelegation` takes a full
   * `HashMap<Service, HashMap<Path, Vec<Ability>>>` abilities map
   * and produces a single attenuation carrying every
   * `(service, path, actions)` entry. The returned
   * {@link DelegateToResult.delegation} is that single blob, and
   * apps can POST it to their backend exactly like a single-entry
   * delegation (the server verifies all granted resources from one
   * UCAN).
   *
   * For single-entry requests the `PortableDelegation.path` and
   * `.actions` fields mirror the one granted entry. For
   * multi-entry requests they mirror the **first** entry (stable
   * lexicographic order from the Rust side); consumers that need
   * the full picture read `PortableDelegation.resources`.
   *
   * @throws {@link SessionExpiredError} when there is no session or
   *   the current session has expired (or will within the 60s
   *   safety margin).
   * @throws {@link PermissionNotInManifestError} when any requested
   *   entry is not a subset of the granted session capabilities and
   *   `forceWalletSign` is not set.
   * @throws when `onPrepared` is combined with `forceWalletSign: true`,
   *   before anything is signed.
   * @throws the `onPrepared` rejection, unchanged, without activating the
   *   delegation.
   */
  async delegateTo(
    did: string,
    permissions: PermissionEntry[],
    options?: DelegateToOptions,
  ): Promise<DelegateToResult> {
    // 0. `onPrepared` needs a seam between signing and activation; the
    //    legacy wallet path signs and activates in one step, so reject the
    //    combination before any signing work.
    const onPrepared = options?.onPrepared;
    if (onPrepared && options?.forceWalletSign) {
      throw new Error(
        "delegateTo: onPrepared cannot be combined with forceWalletSign=true; " +
          "the wallet-signed path activates the delegation before it could be " +
          "handed to onPrepared.",
      );
    }
    if (options?.notBefore !== undefined && options.forceWalletSign) {
      throw new Error("delegateTo: notBefore cannot be combined with forceWalletSign=true; the wallet-signed path cannot carry it.");
    }
    if (options?.disableSubDelegation && did.startsWith("did:pkh:")) {
      throw new Error(TERMINAL_DELEGATION_REQUIRES_SESSION_KEY);
    }

    // 1. Session validity check — fail fast with a clear error class so
    //    callers can catch and trigger a fresh sign-in.
    const session = this.currentTinyCloudSession();
    if (!session) {
      throw new SessionExpiredError(new Date(0));
    }
    const sessionEndAt = (atMs: number): Date | undefined => {
      const end = this.sessionAuthorityEnd(session);
      if (end !== undefined && end.getTime() <= atMs + TinyCloudNode.SESSION_EXPIRY_SAFETY_MARGIN_MS) {
        throw new SessionExpiredError(end);
      }
      return end;
    };
    let nowMs = Date.now();
    sessionEndAt(nowMs);

    // 2. Input validation. Empty arrays and non-arrays both fail here so
    //    downstream code can safely assume at least one entry.
    if (!Array.isArray(permissions) || permissions.length === 0) {
      throw new Error(
        "delegateTo requires a non-empty permissions array",
      );
    }

    // 3. Defensively expand any short-form action names into full URNs
    //    for every entry so the subset check and downstream WASM call
    //    both see canonical form. This also deep-copies the entries so
    //    we don't mutate caller-owned data.
    const expandedEntries = expandDelegationPermissionEntries(permissions);
    const namedKeyEntries = expandedEntries.filter((entry) =>
      entry.service === ENCRYPTION_PERMISSION_SERVICE && entry.path.includes("/"));
    if (namedKeyEntries.length > 0) {
      if (expandedEntries.some((entry) =>
        entry.service === ENCRYPTION_PERMISSION_SERVICE && !entry.path.includes("/"))) {
        throw new ManifestValidationError("named-key delegation cannot include bare-network permissions");
      }
      if (options?.forceWalletSign) {
        throw new ManifestValidationError("named-key delegation requires a signed session grant");
      }
      const granted = this.projectSignedRecapCapabilities(session.siwe);
      const { subset, missing } = this.signedCapabilitySubset(namedKeyEntries, granted);
      if (!subset) throw new PermissionNotInManifestError(missing, granted);
    }

    // 4. Compute expiration. `options.expiry` overrides the default
    //    (DEFAULT_DELEGATION_EXPIRY_MS); ms-format ("7d") or a raw
    //    millisecond count are both accepted. A grant on any secret's key
    //    gets N1's lifetime instead: 1 h unless asked, capped at 7 d
    //    (TC-3801). Cap at the session's own expiry so we never emit a UCAN
    //    whose validity exceeds the parent chain, which makes the default
    //    the longest the session allows.
    const expiryMs = expandedEntries.some(isSecretKeyEntry)
      ? secretKeyGrantExpiryMs(options?.expiry)
      : resolveExpiryMs(options?.expiry);
    const sessionExpiry = sessionEndAt(nowMs);
    const requestedExpiration = new Date(nowMs + expiryMs);
    const effectiveExpiration = sessionExpiry !== undefined && sessionExpiry < requestedExpiration ? sessionExpiry : requestedExpiration;

    // 5. forceWalletSign short-circuit → always legacy path. The
    //    legacy wallet path currently handles one `(space, path)` at
    //    a time, so we only support single-entry when forced. Callers
    //    that need multi-entry wallet-signed delegations should issue
    //    them via the legacy `createDelegation` which loops internally
    //    (or just not pass `forceWalletSign: true`).
    if (options?.forceWalletSign) {
      if (options.disableSubDelegation) {
        throw new Error(TERMINAL_DELEGATION_REQUIRES_SESSION_KEY);
      }
      if (expandedEntries.length > 1) {
        throw new Error(
          "delegateTo with forceWalletSign=true supports at most one " +
            "PermissionEntry. Multi-entry requests must go through the " +
            "session-key UCAN path (drop forceWalletSign) or the legacy " +
            "createDelegation method.",
        );
      }
      this.assertDelegationCaveatsPreservable(expandedEntries);
      const delegation = await this.createDelegationLegacyWalletPath(
        did,
        expandedEntries[0],
        effectiveExpiration,
      );
      return { delegation, prompted: true };
    }

    // 6. Derivability check across ALL entries. The pure plan is shared with
    //    {@link planDelegation} (TC-858 replication authority): the session
    //    path when the signed recap covers every entry, the runtime-grant
    //    path otherwise, or a refusal classified as CAVEATED_AUTHORITY /
    //    SESSION_EXPIRING / NOT_COVERED.
    let granted: PermissionEntry[] | undefined;
    const signedCapabilities = () => granted ??= this.projectSignedRecapCapabilities(session.siwe);
    const plan = this.planDerivation(expandedEntries, session, effectiveExpiration, nowMs, signedCapabilities);
    if ("refused" in plan) {
      if (plan.refused === "SESSION_EXPIRING") {
        throw new SessionExpiredError(plan.expiredAt ?? new Date(0));
      }
      if (plan.refused === "CAVEATED_AUTHORITY") {
        throw new CaveatedDelegationUnsupportedError(plan.caveated ?? []);
      }
      throw new PermissionNotInManifestError(plan.missing ?? [], plan.granted ?? []);
    }

    const originalExpiration = new Date(plan.expiresAt);

    // 7. A default start is signed only when every node the grant is
    //    activated on lists the feature. Fix the route before the nodes are
    //    asked and reuse it for submission. Asking is optional: it is bounded,
    //    skipped when an end is near, and never moves the end or selects a new
    //    parent. onPrepared keeps its no-discovery, no-default-start contract.
    const graph = this._serviceGraph;
    let activationPlan: ActivationPlan | undefined;
    let latestStartMs: number | undefined;
    if (options?.notBefore === undefined && !onPrepared) {
      const contents = plan.path === "runtime"
        ? { spaceId: plan.grant.session.spaceId, abilities: this.permissionsToAbilities(expandedEntries) }
        : this.sessionGrantContents(expandedEntries, session);
      activationPlan = await this.grantActivationPlan(contents, graph.signal);
      const parentEnd = Math.min(sessionExpiry?.getTime() ?? Infinity, plan.path === "runtime" ? plan.grant.expiresAt.getTime() : Infinity);
      const askUntil = Math.min(originalExpiration.getTime(), parentEnd - TinyCloudNode.SESSION_EXPIRY_SAFETY_MARGIN_MS);
      if (askUntil - Date.now() >= DEFAULT_START_MIN_TIME_LEFT_MS) {
        latestStartMs = await this.latestDefaultStartMs("delegation-inherited-start-v1", activationPlan, graph.signal);
      }
      graph.assertActive();
      nowMs = Date.now();
      // The end lies within the parent's, so this covers an ended parent too.
      if (Math.floor(originalExpiration.getTime() / 1000) <= Math.floor(nowMs / 1000)) {
        throw new Error("delegateTo: the delegation's expiry was reached before it could be signed");
      }
      // A sign-in replaces the session, and clears the runtime grants, before it retires the graph. Nothing from here to
      // the signature is asynchronous, so what is checked here is what signs. The same grant installed again counts.
      if (this.currentTinyCloudSession() !== session || (plan.path === "runtime" &&
        !this.runtimePermissionGrants.some((grant) => grant.delegation.cid === plan.grant.delegation.cid))) {
        throw sessionReplacedError();
      }
    }
    let notBeforeSecs: number | undefined;
    if (options?.notBefore !== undefined) {
      notBeforeSecs = resolveNotBeforeSecs(options.notBefore, originalExpiration, nowMs);
    } else if (latestStartMs !== undefined) {
      notBeforeSecs = defaultNotBeforeSecs(
        plan.path === "runtime" ? this.runtimeGrantStarts(plan.grant, session) : [
          signedGrantStartSecs(session.delegationHeader.Authorization, session.siwe),
        ],
        nowMs,
        Math.min(nowMs, latestStartMs),
      );
    }

    // 8. Sign ONE sub-delegation with the session key via WASM that carries
    //    every requested entry, under the runtime grant or the session the
    //    plan chose. No wallet prompt. The single PortableDelegation's
    //    `.resources` field lists every granted entry.
    const delegation = plan.path === "runtime"
      ? await this.createDelegationViaRuntimeGrant(
          did,
          expandedEntries,
          originalExpiration,
          plan.grant,
          plan.operations,
          onPrepared,
          options?.disableSubDelegation === true,
          options?.requireActivation === true,
          notBeforeSecs,
          activationPlan,
        )
      : await this.createDelegationViaWasmPath(
          did,
          expandedEntries,
          originalExpiration,
          session,
          onPrepared,
          options?.disableSubDelegation === true,
          options?.requireActivation === true,
          notBeforeSecs,
          activationPlan,
        );
    return { delegation, prompted: false };
  }

  /** Signed starts of the grant a runtime-path delegation is signed under, and of the received grant behind it. */
  private runtimeGrantStarts(grant: RuntimePermissionGrant, session: TinyCloudSession): (number | undefined)[] {
    const siwe = grant.delegation.siweProof?.siwe ??
      (grant.delegation.cid === session.delegationCid ? session.siwe : undefined);
    return [
      signedGrantStartSecs(grant.session.delegationHeader.Authorization),
      signedGrantStartSecs(grant.delegation.delegationHeader.Authorization, siwe),
    ];
  }

  /**
   * What `delegateTo` would select for `entries`, without signing or any
   * network call (TC-858 plan v3 §4.3): the session path when the signed
   * recap covers every entry, the runtime-grant path otherwise, or a
   * refusal. A refusal of `CAVEATED_AUTHORITY` means coverage exists only
   * through caveated branches, which the action-only WASM child-delegation
   * boundary cannot preserve — replication never derives authority through
   * them. `expiredAt`/`missing`/`granted`/`caveated` carry the payload
   * `delegateTo` turns back into its typed errors.
   * @internal
   */
  private planDerivation(
    expandedEntries: PermissionEntry[],
    session: TinyCloudSession,
    effectiveExpiration: Date,
    nowMs: number,
    signedCapabilities = () => this.projectSignedRecapCapabilities(session.siwe),
  ): DelegationPlan {
    // Requested entries carrying caveats are refused outright: identical to
    // the assert at the top of both create paths, and to the runtime-grant
    // path's preservable-caveats refusal.
    const caveatedRequest = expandedEntries.filter((entry) =>
      !recapCaveatsEqual(entry.caveats, undefined),
    );
    if (caveatedRequest.length > 0) {
      return { refused: "CAVEATED_AUTHORITY", caveated: caveatedRequest };
    }

    // Derivability check across ALL entries: same subset check delegateTo
    // ran, over the same signed recap projection. A caveated grant only
    // covers the exact same caveat set, so a recap whose only covering
    // branches are caveated fails here and is re-checked below.
    const granted = signedCapabilities();
    const { subset, missing } = this.signedCapabilitySubset(expandedEntries, granted);
    if (subset) {
      return {
        path: "session",
        parentCid: session.delegationCid,
        expiresAt: effectiveExpiration.getTime(),
        effectiveExpiration,
      };
    }

    const runtimeOperations = this.permissionEntriesToOperations(expandedEntries, session);
    const runtimeGrant = this.findGrantForOperations(
      runtimeOperations,
      { excludePrimary: true },
    );
    if (runtimeGrant) {
      const marginMs = TinyCloudNode.SESSION_EXPIRY_SAFETY_MARGIN_MS;
      if (runtimeGrant.expiresAt.getTime() <= nowMs + marginMs) {
        return { refused: "SESSION_EXPIRING", expiredAt: runtimeGrant.expiresAt };
      }
      const caveated = this.caveatedRuntimeGrantEntries(
        expandedEntries,
        runtimeOperations,
        runtimeGrant,
      );
      if (caveated.length > 0) {
        return { refused: "CAVEATED_AUTHORITY", caveated };
      }
      const runtimeExpiration =
        runtimeGrant.expiresAt < effectiveExpiration
          ? runtimeGrant.expiresAt
          : effectiveExpiration;
      return {
        path: "runtime",
        parentCid: runtimeGrant.session.delegationCid,
        expiresAt: runtimeExpiration.getTime(),
        effectiveExpiration: runtimeExpiration,
        grant: runtimeGrant,
        operations: runtimeOperations,
      };
    }

    // No parent. Coverage that exists only behind caveated branches is a
    // CAVEATED_AUTHORITY refusal, not a plain miss: compare again with
    // caveats stripped from both sides.
    const relaxedGranted = granted.map((entry) => ({ ...entry, caveats: undefined }));
    const relaxedRequested = expandedEntries.map((entry) => ({ ...entry, caveats: undefined }));
    const relaxed = this.signedCapabilitySubset(relaxedRequested, relaxedGranted);
    if (relaxed.subset) {
      return {
        refused: "CAVEATED_AUTHORITY",
        caveated: missing.map((entry) => ({ ...entry, caveats: [{ via: "session-recap" }] })),
      };
    }
    return { refused: "NOT_COVERED", missing, granted };
  }

  /**
   * The plan `delegateTo(device, entries)` would follow, as a pure lookup:
   * no WASM sign and no `POST /delegate`. Backs
   * `ReplicationAuthority.plan` (and `mint` inside it) so a predicted
   * parent and expiry can never disagree with what a mint would use (§4.3,
   * §4.4). Session expiry inside the 60 s margin refuses with
   * `SESSION_EXPIRING`; the same check delegateTo performs.
   * @internal
   */
  planDelegation(
    entries: PermissionEntry[],
    options?: { expiry?: string | number },
  ): DelegationPlan {
    if (!Array.isArray(entries) || entries.length === 0) {
      throw new Error("planDelegation requires a non-empty permissions array");
    }
    const session = this.currentTinyCloudSession();
    if (!session) {
      return { refused: "SESSION_EXPIRING", expiredAt: new Date(0) };
    }
    const nowMs = Date.now();
    const sessionExpiry = this.sessionAuthorityEnd(session);
    if (
      sessionExpiry !== undefined &&
      sessionExpiry.getTime() <= nowMs + TinyCloudNode.SESSION_EXPIRY_SAFETY_MARGIN_MS
    ) {
      return { refused: "SESSION_EXPIRING", expiredAt: sessionExpiry };
    }
    const expandedEntries = this.expandPermissionEntries(entries);
    const expiryMs = expandedEntries.some(isSecretKeyEntry)
      ? secretKeyGrantExpiryMs(options?.expiry)
      : resolveExpiryMs(options?.expiry);
    const expirationTime = new Date(nowMs + expiryMs);
    const effectiveExpiration =
      sessionExpiry !== undefined && sessionExpiry < expirationTime
        ? sessionExpiry
        : expirationTime;
    return this.planDerivation(expandedEntries, session, effectiveExpiration, nowMs);
  }


  /**
   * The replication entries this node's sign-in request carries for the
   * current replication config and the signed-in or restored address: the
   * output of the same augmentation step `resolveSignInCapabilities` runs,
   * with the unrestricted-get and secrets gates applied (§4.1, §4.6).
   * Empty when replication is off or no address is known. Pure.
   */
  replicationSignInEntries(): PermissionEntry[] {

    if (this.config.replication?.enabled !== true) return [];
    const auth = this.auth as NodeUserAuthorization | undefined;
    if (auth === undefined || typeof auth.replicationSignInEntries !== "function") {
      return [];
    }
    return auth.replicationSignInEntries();
  }

  private async replicationAuthority(): Promise<ReplicationAuthority> {
    const { createReplicationAuthority, mintNodeReplicationGrant, verifiedOwnerConsentAnchor } = await getNodeReplicationLoaders().authority();
    return createReplicationAuthority({
      replicationSession: () => this.currentTinyCloudSession() ?? this.replicationDelegateSession,
      verifiedConsentAnchor: (session: unknown) => {
        const current = this.currentTinyCloudSession();
        return session === current && current !== undefined
          ? verifiedOwnerConsentAnchor(current, this.wasmBindings, exactVerifiedRecap)
          : null;
      },
      siweExpiration: (siwe) => extractSiweExpiration(siwe),
      planDelegation: (entries, options) => this.planDelegation(entries, options),
      mintDelegation: (deviceDid, entries, options) =>
        mintNodeReplicationGrant(
          deviceDid,
          entries,
          options,
          options?.renewalOnly ? this.currentTinyCloudSession() : undefined,
          this,
        ),
    });
  }

  private async prepareRestoredReplica(): Promise<void> {
    const start = this.startRestoredReplica;
    if (!start) return;
    const graph = this._serviceGraph;
    await start();
    graph.assertActive();
  }

  private async quiesceReplicaRuntime(): Promise<void> {
    if (!this.replicationRuntime) return;
    const graph = this._serviceGraph;
    try {
      await (await this.replicationRuntime).unbind();
    } catch {
      if (this._serviceGraph === graph) this.replicaRestoreGate = "gate_unavailable";
    }
  }

  private async bindReplicaOrGate(
    context: ServiceContext,
    session: ServiceSession,
    kv: KVService,
    principal?: string,
    nodeFeatures = this.replicationNodeFeatures,
  ): Promise<void> {
    if (!this.replicationRuntime) return;
    const gate = this.replicaRestoreGate;
    const epoch = this.sessionEpoch;
    try {
      const runtime = await this.replicationRuntime;
      if (epoch !== this.sessionEpoch ||
          this._kv !== kv || this._serviceContext !== context || gate !== this.replicaRestoreGate) return;
      if (gate) {
        await runtime.bindGatedNetworkOnly({
          context, session, gate, primaryKV: [{ space: session.spaceId, kv }],
        }, getNodeReplicationLoaders().gatedNetwork);
        return;
      }
      const identityPrincipal = principal ??
        (this._address === undefined ? undefined : pkhDid(this._address, this._chainId));
      if (identityPrincipal === undefined) return;
      const authority = await this.replicationAuthority();
      if (epoch !== this.sessionEpoch ||
          this._kv !== kv || this._serviceContext !== context) return;
      await runtime.bind({
        context,
        session,
        principal: identityPrincipal,
        stamp: this.replicaSessionStamp,
        authority,
        nodeFeatures,
        primaryKV: [{ space: session.spaceId, kv }],
      });
    } catch {
      if (epoch !== this.sessionEpoch ||
          this._kv !== kv || this._serviceContext !== context) return;
      this.replicaRestoreGate = "gate_unavailable";
      await this.quiesceReplicaRuntime();
    }
  }

  /** Stable control facade for this node's optional replication runtime. */
  get replication(): ReplicationControl | undefined {
    return this.replicationControl;
  }


  /**
   * Materialize one manifest-declared delegation using the current session key.
   * Delivery is intentionally out of band; callers decide how to transmit the
   * returned UCAN to the delegate.
   */
  async materializeDelegation(
    did: string,
    request: ComposedManifestRequest | undefined = this.capabilityRequest,
  ): Promise<DelegateToResult & { target: ResolvedDelegate }> {
    const graph = this._serviceGraph;
    graph.assertActive();
    if (!request) {
      throw new Error(
        "materializeDelegation requires a composed manifest request",
      );
    }
    const target = request.delegationTargets.find((entry) =>
      didPrincipalMatches(entry.did, did),
    );
    if (!target) {
      throw new Error(`No manifest delegation target found for DID ${did}`);
    }
    const result = await this.delegateTo(target.did, target.permissions, {
      expiry: target.expiryMs,
    });
    graph.assertActive();
    return { ...result, target };
  }

  /**
   * Materialize every delegation target declared by the composed manifest
   * request. This does not deliver the delegations anywhere.
   */
  async materializeDelegations(
    request: ComposedManifestRequest | undefined = this.capabilityRequest,
  ): Promise<Array<DelegateToResult & { target: ResolvedDelegate }>> {
    const graph = this._serviceGraph;
    graph.assertActive();
    if (!request) {
      throw new Error(
        "materializeDelegations requires a composed manifest request",
      );
    }
    const out: Array<DelegateToResult & { target: ResolvedDelegate }> = [];
    for (const target of request.delegationTargets) {
      out.push(await this.materializeDelegation(target.did, request));
      graph.assertActive();
    }
    return out;
  }

  /**
   * Issue a delegation via the session-key UCAN WASM path.
   *
   * The caller has already verified every entry is derivable from
   * the current session; we build one multi-resource abilities map
   * and emit one signed UCAN covering them all.
   *
   * Non-encryption entries must share the same target space. Encryption
   * entries are raw network URNs and do not participate in space grouping.
   *
   * @internal
   */
  private async createDelegationViaWasmPath(
    did: string,
    entries: PermissionEntry[],
    expirationTime: Date,
    session: TinyCloudSession,
    onPrepared?: DelegateToOptions["onPrepared"],
    disableSubDelegation = false,
    requireActivation = false,
    notBeforeSecs?: number,
    activationPlan?: ActivationPlan,
  ): Promise<PortableDelegation> {
    const graph = this._serviceGraph;
    graph.assertActive();
    if (entries.length === 0) {
      throw new Error(
        "createDelegationViaWasmPath requires a non-empty entries array",
      );
    }
    this.assertDelegationCaveatsPreservable(entries);

    const { spaceId, abilities } = this.sessionGrantContents(entries, session);

    // Build ServiceSession from TinyCloudSession. This mirrors how
    // SharingService hands sessions to createDelegationWrapper.
    const serviceSession: ServiceSession = {
      delegationHeader: session.delegationHeader,
      delegationCid: session.delegationCid,
      jwk: session.jwk,
      spaceId,
      verificationMethod: session.verificationMethod,
    };

    const expirationSecs = Math.floor(expirationTime.getTime() / 1000);
    const result = this.createDelegationWrapper({
      session: serviceSession,
      delegateDID: did,
      spaceId,
      abilities,
      expirationSecs,
      notBeforeSecs,
    }, disableSubDelegation);

    // Translate the WASM result into a PortableDelegation. We don't
    // have a structured delegation header from the WASM path, so we
    // synthesize one from the serialized delegation (the recipient
    // decodes it via `deserializeDelegation`).
    //
    // The flat `.path` and `.actions` fields mirror the first
    // resource — stable because the Rust side sorts by
    // (service, path) before signing. Consumers that need the full
    // multi-resource picture read `.resources`.
    const primary = result.resources[0];
    // Use the raw JWT without a "Bearer " prefix. The host's HeaderEncode
    // decoder passes the header value directly to Ucan::decode(), which
    // expects a bare JWT string. The wallet-signed CACAO path also uses
    // raw base64 without any prefix. Adding "Bearer " causes a parse
    // failure that surfaces as a 401 from the host.
    const delegationHeader = { Authorization: result.delegation };

    const delegation: PortableDelegation = {
      cid: result.cid,
      delegationHeader,
      spaceId,
      path: primary.path,
      actions: primary.actions,
      resources: result.resources,
      disableSubDelegation,
      expiry: result.expiry,
      delegateDID: did,
      ownerAddress: session.address,
      chainId: session.chainId,
      host: this.config.host,
    };

    // Hand the caller the exact object we return before it goes live, so a
    // lost activation response can't leave an unrecorded active grant.
    if (onPrepared) {
      await onPrepared(delegation);
    }

    // Activate the delegation with the host so downstream consumers (e.g.
    // a backend calling useDelegation) can find it by CID when building
    // their invoker SIWE. The host validates the UCAN's parent chain
    // (session key → wallet SIWE) to confirm authority.
    await this.activatePreparedDelegation(delegation, graph, requireActivation, activationPlan);

    return delegation;
  }

  /** What the session path signs for `entries`: one space, and every entry's actions by service and path. */
  private sessionGrantContents(entries: PermissionEntry[], session: TinyCloudSession): GrantContents {
    // Translate non-raw manifest `space` fields into the server-side
    // spaceId. Encryption entries target raw network URNs, not spaces.
    const resolvedSpaces = new Set<string>();
    for (const entry of entries) {
      if (this.isEncryptionPermissionEntry(entry)) {
        continue;
      }
      const spaceId = this.resolvePermissionSpace(entry.space, session);
      resolvedSpaces.add(spaceId);
    }
    if (resolvedSpaces.size > 1) {
      throw new Error(
        `delegateTo: all permission entries must target the same space, got ${resolvedSpaces.size}: ${JSON.stringify([...resolvedSpaces])}`,
      );
    }
    const spaceId = resolvedSpaces.size === 1
      ? [...resolvedSpaces][0]
      : session.spaceId;

    // Convert entries to the WASM abilities shape. Each entry's
    // `service` is the long form (e.g. "tinycloud.kv") which we
    // translate to the short form keyed by the abilities map. Raw
    // encryption network entries stay in this map because the Rust
    // create_delegation boundary special-cases network URNs into raw
    // resources while preserving the legacy spaceId parameter.
    // Multiple entries on the same (service, path) merge and dedupe
    // their action lists — unusual in practice (the subset check
    // should have pruned dupes already) but cheap and safe.
    const abilities: AbilitiesMap = {};
    for (const entry of entries) {
      const shortService = SERVICE_LONG_TO_SHORT[entry.service];
      if (shortService === undefined) {
        throw new Error(
          `delegateTo: unknown service '${entry.service}' — no short-form mapping`,
        );
      }
      if (abilities[shortService] === undefined) {
        abilities[shortService] = {};
      }
      const pathsMap = abilities[shortService];
      const existing = pathsMap[entry.path];
      if (existing === undefined) {
        pathsMap[entry.path] = [...entry.actions];
      } else {
        const seen = new Set(existing);
        for (const action of entry.actions) {
          if (!seen.has(action)) {
            existing.push(action);
            seen.add(action);
          }
        }
      }
    }
    return { spaceId, abilities };
  }

  private async createDelegationViaRuntimeGrant(
    did: string,
    entries: PermissionEntry[],
    expirationTime: Date,
    grant: RuntimePermissionGrant,
    requestedOperations: RuntimePermissionOperation[],
    onPrepared?: DelegateToOptions["onPrepared"],
    disableSubDelegation = false,
    requireActivation = false,
    notBeforeSecs?: number,
    activationPlan?: ActivationPlan,
  ): Promise<PortableDelegation> {
    const graph = this._serviceGraph;
    graph.assertActive();
    this.assertRuntimeGrantCaveatsPreservable(entries, requestedOperations, grant);
    this.assertDelegationCaveatsPreservable(entries);
    const result = this.createDelegationWrapper({
      session: grant.session,
      delegateDID: did,
      spaceId: grant.session.spaceId,
      abilities: this.permissionsToAbilities(entries),
      expirationSecs: Math.floor(expirationTime.getTime() / 1000),
      notBeforeSecs,
    }, disableSubDelegation);

    const primary = result.resources[0];
    const delegationHeader = { Authorization: result.delegation };
    const targetHost = grant.delegation.host ?? this.config.host!;
    const delegation: PortableDelegation = {
      cid: result.cid,
      delegationHeader,
      spaceId: grant.session.spaceId,
      path: primary.path,
      actions: primary.actions,
      resources: result.resources,
      disableSubDelegation,
      expiry: result.expiry,
      delegateDID: did,
      ownerAddress: grant.delegation.ownerAddress,
      chainId: grant.delegation.chainId,
      host: targetHost,
    };

    if (onPrepared) {
      await onPrepared(delegation);
    }

    await this.activatePreparedDelegation(delegation, graph, requireActivation, activationPlan);

    return delegation;
  }

  private resolvePermissionSpace(
    space: string | undefined,
    session: TinyCloudSession,
  ): string {
    if (space === undefined) {
      return this.wasmBindings.makeSpaceId(
        session.address,
        session.chainId,
        "applications",
      );
    }
    if (space === "default") {
      return session.spaceId;
    }
    if (space.startsWith("tinycloud:")) {
      return space;
    }
    return this.wasmBindings.makeSpaceId(session.address, session.chainId, space);
  }

  private expandPermissionEntries(
    permissions: PermissionEntry[],
  ): PermissionEntry[] {
    return expandPermissionEntriesCore(permissions);
  }

  /**
   * The current WASM child-delegation APIs accept action-only maps. Refuse any
   * constrained branch rather than signing a broader action-only child UCAN.
   */
  private assertDelegationCaveatsPreservable(entries: PermissionEntry[]): void {
    const caveated = entries.filter((entry) =>
      !recapCaveatsEqual(entry.caveats, undefined)
    );
    if (caveated.length > 0) {
      throw new CaveatedDelegationUnsupportedError(caveated);
    }
  }

  /**
   * Runtime grant selection intentionally allows an uncaveated operation to
   * select a caveated grant so invocation can restore the signed caveat before
   * crossing the caveat-aware WASM boundary. Child delegation cannot do that:
   * it only accepts action maps, so reject the selected constrained branch.
   */
  private assertRuntimeGrantCaveatsPreservable(
    entries: PermissionEntry[],
    requestedOperations: RuntimePermissionOperation[],
    grant: RuntimePermissionGrant,
  ): void {
    const caveated = this.caveatedRuntimeGrantEntries(entries, requestedOperations, grant);
    if (caveated.length > 0) {
      throw new CaveatedDelegationUnsupportedError(caveated);
    }
  }

  /**
   * The entries of `grant` that cover a requested operation while carrying
   * caveats — the branches {@link assertRuntimeGrantCaveatsPreservable}
   * rejects and {@link planDerivation} classifies as `CAVEATED_AUTHORITY`.
   * Shared so the pure plan and the mint path can't disagree.
   */
  private caveatedRuntimeGrantEntries(
    entries: PermissionEntry[],
    requestedOperations: RuntimePermissionOperation[],
    grant: RuntimePermissionGrant,
  ): PermissionEntry[] {
    let operationIndex = 0;
    const caveated: PermissionEntry[] = [];
    for (const entry of entries) {
      for (const action of entry.actions) {
        const requested = requestedOperations[operationIndex++];
        if (!requested) continue;
        const constrained = grant.operations.find((granted) =>
          this.operationCovers(granted, requested) &&
          !recapCaveatsEqual(granted.caveats, undefined),
        );
        if (constrained) {
          caveated.push({
            ...entry,
            actions: [action],
            caveats: cloneRecapCaveats(constrained.caveats),
          });
        }
      }
    }
    return caveated;
  }

  /** Reject caveated parent branches before action-only child signing. */
  private assertPortableDelegationCaveatsPreservable(
    delegation: PortableDelegation,
  ): void {
    const entries: PermissionEntry[] = [];
    const add = (
      service: string,
      space: string,
      path: string,
      actions: string[],
      caveats: readonly Record<string, unknown>[] | undefined,
    ): void => {
      if (recapCaveatsEqual(caveats, undefined)) return;
      entries.push({
        service: service.startsWith("tinycloud.") ? service : `tinycloud.${service}`,
        space,
        path,
        actions: [...actions],
        caveats: cloneRecapCaveats(caveats),
      });
    };

    add(
      delegation.actions[0]?.split("/", 1)[0] ?? "tinycloud.unknown",
      delegation.spaceId,
      delegation.path,
      delegation.actions,
      delegation.caveats,
    );
    for (const resource of delegation.resources ?? []) {
      add(resource.service, resource.space, resource.path, resource.actions, resource.caveats);
    }
    if (entries.length > 0) {
      throw new CaveatedDelegationUnsupportedError(entries);
    }
  }

  private shortServiceName(service: string): string {
    const short = SERVICE_LONG_TO_SHORT[service];
    if (short === undefined) {
      throw new Error(
        `unknown service '${service}' — no short-form mapping`,
      );
    }
    return short;
  }

  private permissionsToAbilities(entries: PermissionEntry[]): AbilitiesMap {
    const abilities: AbilitiesMap = {};
    for (const entry of entries) {
      if (this.isRawRevocationPermissionEntry(entry)) continue;
      const service = this.shortServiceName(entry.service);
      abilities[service] ??= {};
      const existing = abilities[service][entry.path] ?? [];
      const seen = new Set(existing);
      for (const action of entry.actions) {
        if (!seen.has(action)) {
          existing.push(action);
          seen.add(action);
        }
      }
      abilities[service][entry.path] = existing;
    }
    return abilities;
  }

  private isEncryptionPermissionEntry(entry: PermissionEntry): boolean {
    return entry.service === ENCRYPTION_PERMISSION_SERVICE &&
      this.isEncryptionNetworkOperation("encryption", entry.path, entry.space);
  }
  private isRawRevocationPermissionEntry(entry: PermissionEntry): boolean {
    return entry.service === "tinycloud.delegation" &&
      entry.path === "" &&
      entry.space?.startsWith("urn:cid:") === true &&
      entry.actions.includes("tinycloud.delegation/revoke");
  }

  private permissionOperations(
    entries: PermissionEntry[],
    spaceId: string,
  ): RuntimePermissionOperation[] {
    return entries.flatMap((entry) => {
      const service = this.shortServiceName(entry.service);
      return entry.actions.map((action) => ({
        ...(this.isRawRevocationPermissionEntry(entry)
          ? { resource: entry.space }
          : this.isEncryptionNetworkOperation(service, entry.path, entry.space)
            ? { resource: entry.path }
            : { spaceId }),
        service,
        path: entry.path,
        action,
        ...(entry.caveats === undefined ? {} : { caveats: cloneRecapCaveats(entry.caveats) }),
      }));
    });
  }

  /** Raw network authority cannot be covered by a nested encryption space. */
  private signedCapabilitySubset(
    requested: PermissionEntry[],
    granted: PermissionEntry[],
  ): { subset: boolean; missing: PermissionEntry[] } {
    const rawGranted = granted
      .filter((entry) => this.isEncryptionPermissionEntry(entry) || this.isRawRevocationPermissionEntry(entry))
      .map((entry) => this.isEncryptionPermissionEntry(entry) ? { ...entry, space: "encryption" } : entry);
    const spaceGranted = granted.filter((entry) =>
      !this.isEncryptionPermissionEntry(entry) && !this.isRawRevocationPermissionEntry(entry)
    );
    const missing = requested.filter((entry) => {
      const raw = this.isEncryptionPermissionEntry(entry) || this.isRawRevocationPermissionEntry(entry);
      // Only bare networks need the signed spelling for string comparison.
      // Named keys are already canonical: a bare grant may spell the same owner
      // in lowercase, which would make the named key fail to parse.
      const comparable = raw && this.isEncryptionPermissionEntry(entry)
        ? { ...entry, space: "encryption", path: entry.path.includes("/") ? entry.path : this.signedOwnerSpelling(entry.path, rawGranted) }
        : entry;
      return !isCapabilitySubset([comparable], raw ? rawGranted : spaceGranted).subset;
    });
    return { subset: missing.length === 0, missing };
  }

  private signedOwnerSpelling(path: string, granted: readonly PermissionEntry[]): string {
    const owner = ENCRYPTION_URN_OWNER.exec(path)?.[0];
    if (owner === undefined) return path;
    const signed = granted
      .map((entry) => ENCRYPTION_URN_OWNER.exec(entry.path)?.[0])
      .find((candidate) => candidate !== undefined && candidate.toLowerCase() === owner.toLowerCase());
    return signed === undefined ? path : `${signed}${path.slice(owner.length)}`;
  }

  private sessionCoversPermissionEntries(
    session: TinyCloudSession,
    entries: PermissionEntry[],
  ): boolean {
    try {
      const granted = this.projectSignedRecapCapabilities(session.siwe);
      return this.signedCapabilitySubset(entries, granted).subset;
    } catch {
      return false;
    }
  }

  private permissionEntriesToOperations(
    entries: PermissionEntry[],
    session: TinyCloudSession,
  ): RuntimePermissionOperation[] {
    return entries.flatMap((entry) => {
      const rawRevocation = this.isRawRevocationPermissionEntry(entry);
      const spaceId = rawRevocation ? undefined : this.resolvePermissionSpace(entry.space, session);
      const service = this.shortServiceName(entry.service);
      return entry.actions.map((action) => ({
        ...(rawRevocation
          ? { resource: entry.space }
          : this.isEncryptionNetworkOperation(service, entry.path, entry.space)
            ? { resource: entry.path }
            : { spaceId }),
        service,
        path: entry.path,
        action,
        ...(entry.caveats === undefined ? {} : { caveats: cloneRecapCaveats(entry.caveats) }),
      }));
    });
  }

  private findRuntimeGrantsForPermissionEntries(
    entries: PermissionEntry[],
    session: TinyCloudSession,
    grantCids?: readonly string[],
  ): RuntimePermissionGrant[] {
    const grants: RuntimePermissionGrant[] = [];
    const operations = this.permissionEntriesToOperations(entries, session);
    if (operations.length === 0) {
      return grants;
    }

    for (const operation of operations) {
      // Public surface: never surface the synthetic primary grant. It exists
      // only to win runtime invocation selection; the base session's own recap
      // is not an installed runtime delegation, so excluding it keeps the
      // `getRuntimePermissionDelegations` contract (base-session manifest
      // permissions are not represented here) airtight.
      const grant = this.findGrantForOperation(operation, { excludePrimary: true, ...(grantCids === undefined ? {} : { grantCids }) });
      if (!grant) {
        return [];
      }
      if (!grants.includes(grant)) {
        grants.push(grant);
      }
    }
    return grants;
  }

  private runtimeGrantFromDelegation(
    delegation: PortableDelegation,
    session: TinyCloudSession,
  ): RuntimePermissionGrant {
    const operations = this.operationsFromDelegation(delegation);
    return {
      session: {
        delegationHeader: delegation.delegationHeader,
        delegationCid: delegation.cid,
        spaceId: delegation.spaceId,
        verificationMethod: session.verificationMethod,
        jwk: session.jwk,
      },
      delegation,
      operations,
      expiresAt: delegation.expiry,
      timing: this.config.preferNewestDelegations ? delegationTiming(delegation.delegationHeader.Authorization) : undefined,
      provenance: "delegated",
    };
  }

  private installRuntimeGrantFromServiceSession(
    delegation: PortableDelegation,
    session: ServiceSession,
    expiresAt: Date,
  ): void {
    const operations = this.operationsFromDelegation(delegation);
    if (operations.length === 0) {
      return;
    }
    this.runtimePermissionGrants = this.runtimePermissionGrants.filter(
      (grant) =>
        grant.delegation.cid !== delegation.cid &&
        grant.session.delegationCid !== session.delegationCid,
    );
    this.runtimePermissionGrants.push({
      session,
      delegation,
      operations,
      expiresAt,
      timing: this.config.preferNewestDelegations ? delegationTiming(delegation.delegationHeader.Authorization) : undefined,
      provenance: "delegated",
    });
  }

  private delegatedResourcesForEntries(
    entries: PermissionEntry[],
    spaceId: string,
  ): DelegatedResource[] {
    return entries.map((entry) => ({
      service: this.shortServiceName(entry.service),
      space: this.isRawRevocationPermissionEntry(entry)
        ? entry.space!
        : this.isEncryptionPermissionEntry(entry) ? "encryption" : spaceId,
      path: entry.path,
      actions: [...entry.actions],
      ...(entry.caveats === undefined ? {} : { caveats: cloneRecapCaveats(entry.caveats) }),
    }));
  }

  private operationsFromDelegation(
    delegation: PortableDelegation,
  ): RuntimePermissionOperation[] {
    const resources =
      delegation.resources !== undefined && delegation.resources.length > 0
        ? delegation.resources
        : this.flatDelegationResources(delegation);

    return resources.flatMap((resource) => {
      const service = this.invocationServiceName(resource.service);
      const rawRevocation = service === "delegation" &&
        resource.space.startsWith("urn:cid:") &&
        resource.path === "";
      return resource.actions.map((action) => ({
        ...(rawRevocation
          ? { resource: resource.space }
          : this.isEncryptionNetworkOperation(service, resource.path, resource.space)
            ? { resource: resource.path }
            : { spaceId: resource.space }),
        service,
        path: resource.path,
        action,
        caveats: cloneRecapCaveats(resource.caveats),
      }));
    });
  }

  private flatDelegationResources(
    delegation: PortableDelegation,
  ): DelegatedResource[] {
    const byService = new Map<string, string[]>();
    for (const action of delegation.actions) {
      const service = this.shortServiceName(action.split("/")[0]);
      const actions = byService.get(service) ?? [];
      actions.push(action);
      byService.set(service, actions);
    }
    return [...byService.entries()].map(([service, actions]) => ({
      service,
      space: delegation.spaceId,
      path: delegation.path,
      actions,
      ...(delegation.caveats === undefined ? {} : { caveats: cloneRecapCaveats(delegation.caveats) }),
    }));
  }

  /**
   * Build the abilities/rawAbilities maps for a wallet-mode activation
   * sub-delegation from the FULL resource set of a received delegation.
   *
   * Each entry in `delegation.resources[]` is one `(service, space, path,
   * actions)` grant; the flat top-level `path`/`actions` mirror only the
   * first resource. We must reconstruct every grant so the activated
   * session carries all of them (e.g. both `tinycloud.kv/get` and
   * `tinycloud.encryption/decrypt`) — not just the primary one.
   *
   * Encryption resources are raw network URNs (space-independent) and go
   * into `rawAbilities`. All other resources are space-scoped and go into
   * `abilities` keyed by short service name. The activation `prepareSession`
   * call uses a single `spaceId` (`delegation.spaceId`), so every
   * non-encryption resource must target that same space — which is exactly
   * what the multi-resource issuance path enforces. A resource targeting a
   * different space cannot be activated in one call, so we fail loudly
   * rather than silently dropping it.
   *
   * @internal
   */
  private buildActivationAbilities(delegation: PortableDelegation): {
    abilities: Record<string, Record<string, string[]>>;
    rawAbilities: Record<string, string[]>;
  } {
    const resources =
      delegation.resources !== undefined && delegation.resources.length > 0
        ? delegation.resources
        : this.flatDelegationResources(delegation);

    const abilities: Record<string, Record<string, string[]>> = {};
    const rawAbilities: Record<string, string[]> = {};

    const addActions = (target: string[], actions: string[]): void => {
      const seen = new Set(target);
      for (const action of actions) {
        if (!seen.has(action)) {
          target.push(action);
          seen.add(action);
        }
      }
    };

    for (const resource of resources) {
      const service = this.invocationServiceName(resource.service);
      if (this.isEncryptionNetworkOperation(service, resource.path, resource.space)) {
        rawAbilities[resource.path] ??= [];
        addActions(rawAbilities[resource.path], resource.actions);
        continue;
      }
      if (service === "delegation" && resource.space.startsWith("urn:cid:") && resource.path === "") {
        rawAbilities[resource.space] ??= [];
        addActions(rawAbilities[resource.space], resource.actions);
        continue;
      }

      if (resource.space !== delegation.spaceId) {
        throw new Error(
          `useDelegation: resource targets space '${resource.space}' but the ` +
            `delegation activates space '${delegation.spaceId}'. Multi-space ` +
            `delegations cannot be activated in a single useDelegation call.`,
        );
      }

      abilities[service] ??= {};
      abilities[service][resource.path] ??= [];
      addActions(abilities[service][resource.path], resource.actions);
    }

    return { abilities, rawAbilities };
  }

  private selectInvocationSession(
    fallback: ServiceSession,
    service: string,
    path: string,
    action: string,
  ): ServiceSession {
    const grant = this.findGrantForOperation({
      spaceId: fallback.spaceId,
      service: this.invocationServiceName(service),
      path,
      action,
    });
    if (!grant) {
      return fallback;
    }
    // "Primary wins" means the caller's own session already authorizes the op:
    // use the PASSED session, not the stored primary `ServiceSession`. The stored
    // primary carries the primary space's `spaceId`, but a multi-space recap can
    // cover scoped ops on OTHER spaces whose fallback session carries the correct
    // target `spaceId`. Returning `grant.session` there would mint the invocation
    // against the wrong space (TC-111 follow-up). Non-primary grants keep their
    // own session.
    return grant.provenance === "primary"
      ? fallback
      : this.grantSessionForSpace(grant, fallback.spaceId);
  }

  /**
   * A non-primary grant's session, aimed at `spaceId`. The grant's delegation
   * may span spaces (the widened default bootstrap session also carries
   * account-space entries, TC-957); its session's own `spaceId` is the space
   * it was minted for, so an op on another covered space must keep the grant's
   * key and proof but target that space. A grant on the target space itself is
   * returned unchanged, keeping its own spelling of the space id.
   */
  private grantSessionForSpace(
    grant: RuntimePermissionGrant,
    spaceId: string,
  ): ServiceSession {
    return this.spaceIdsEqual(grant.session.spaceId, spaceId)
      ? grant.session
      : { ...grant.session, spaceId };
  }

  private findGrantForOperations(
    operations: RuntimePermissionOperation[],
    /** `grants`: a bootstrap attempt's own grants, considered before the runtime grants. */
    options?: { excludePrimary?: boolean; grants?: readonly RuntimePermissionGrant[]; grantCids?: readonly string[] },
  ): RuntimePermissionGrant | undefined {
    if (operations.length === 0) {
      return undefined;
    }
    this.pruneExpiredRuntimePermissionGrants();
    const now = Date.now();
    const candidates = options?.grants?.length
      ? [...options.grants.filter((grant) => grant.expiresAt.getTime() > now), ...this.runtimePermissionGrants]
      : this.runtimePermissionGrants;
    const preferNewest = this.config.preferNewestDelegations &&
      operations.every(({ service }) => service === "sql" || service === "hooks");
    let covering: RuntimePermissionGrant | undefined;
    for (const grant of candidates) {
      if (options?.excludePrimary && grant.provenance === "primary") continue;
      if (options?.grantCids !== undefined && !options.grantCids.includes(grant.delegation.cid)) continue;
      if (preferNewest && grant.timing?.notBefore !== undefined && grant.timing.notBefore * 1000 > now) continue;
      if (!operations.every(operation => grant.operations.some(granted => this.operationCovers(granted, operation)))) continue;
      // The wallet/session's own signed capabilities keep precedence.
      if (grant.provenance === "primary") return grant;
      if (!covering) covering = grant;
      else if (preferNewest && covering.provenance === "delegated" && grant.provenance === "delegated") {
        const previous = covering.timing?.issuedAt;
        const next = grant.timing?.issuedAt;
        if (previous === undefined || next === undefined || next >= previous) covering = grant;
      }
    }
    return covering;
  }

  private findGrantForOperation(
    operation: RuntimePermissionOperation,
    options?: { excludePrimary?: boolean; grants?: readonly RuntimePermissionGrant[]; grantCids?: readonly string[] },
  ): RuntimePermissionGrant | undefined {
    return this.findGrantForOperations([operation], options);
  }

  private pruneExpiredRuntimePermissionGrants(): void {
    const now = Date.now();
    this.runtimePermissionGrants = this.runtimePermissionGrants.filter(
      (grant) => grant.expiresAt.getTime() > now,
    );
  }

  private operationCovers(
    granted: RuntimePermissionOperation,
    requested: RuntimePermissionOperation,
  ): boolean {
    if (granted.service !== requested.service ||
      !this.actionContains(granted.action, requested.action)
    ) {
      return false;
    }

    // A caller that already carries a caveat can only be covered by the exact
    // same signed attenuation.  An uncaveated request is decorated with the
    // grant's caveat immediately before WASM signs it.
    if (requested.caveats !== undefined &&
      !recapCaveatsEqual(granted.caveats, requested.caveats)
    ) {
      return false;
    }

    if (granted.resource !== undefined || requested.resource !== undefined) {
      return granted.resource !== undefined &&
        requested.resource !== undefined &&
        this.normalizeEncryptionUrn(granted.resource) === this.normalizeEncryptionUrn(requested.resource) &&
        this.pathContains(this.normalizeEncryptionUrn(granted.path), this.normalizeEncryptionUrn(requested.path));
    }

    return granted.spaceId !== undefined &&
      requested.spaceId !== undefined &&
      this.spaceIdsEqual(granted.spaceId, requested.spaceId) &&
      (this.pathContains(granted.path, requested.path) ||
        (grantedPrefixSelector(granted) && pathSegmentContains(granted.path, requested.path)));
  }

  // Space IDs are `tinycloud:pkh:eip155:<chain>:<0xADDR>:<name>`. Compare
  // only the embedded EIP-155 address without case sensitivity; chain, name,
  // and all non-PKH space identifiers remain byte-exact.
  private spaceIdsEqual(a: string, b: string): boolean {
    return this.normalizeSpaceAddress(a) === this.normalizeSpaceAddress(b);
  }

  private normalizeSpaceAddress(space: string): string {
    const match = /^(tinycloud:pkh:eip155:\d+:)(0x[0-9a-fA-F]{40})(:.+)$/.exec(space);
    return match === null ? space : `${match[1]}${match[2]!.toLowerCase()}${match[3]}`;
  }

  // Encryption URNs (resource and path) embed their owner's DID; a space id's
  // lowercase address and a signed recap's EIP-55 one name the same network or
  // key. Only that address is compared without case sensitivity.
  private normalizeEncryptionUrn(urn: string): string {
    return urn.replace(ENCRYPTION_URN_OWNER, (owner) => owner.toLowerCase());
  }

  private actionContains(grantedAction: string, requestedAction: string): boolean {
    if (grantedAction === requestedAction) {
      return true;
    }
    // `tinycloud.kv/sync` and `tinycloud.kv/retain` must be granted by name;
    // a `tinycloud.kv/*` runtime grant does not cover them (TC-732).
    if (isExplicitOnlyAction(requestedAction)) {
      return false;
    }
    if (grantedAction.endsWith("/*")) {
      const prefix = grantedAction.slice(0, -2);
      return requestedAction.startsWith(`${prefix}/`);
    }
    return false;
  }

  private invocationServiceName(service: string): string {
    return service.startsWith("tinycloud.")
      ? this.shortServiceName(service)
      : service;
  }

  /** Prefer the v2 caveat-preserving parser while retaining old custom WASM. */
  private parseRecapWithCaveats(siwe: string): WasmRecapEntry[] {
    const verified = this.wasmBindings.parseVerifiedRecapFromSiwe?.(siwe);
    return verified == null
      ? this.wasmBindings.parseRecapFromSiwe(siwe)
      : verifierRecapEntries(verified);
  }

  private isEncryptionNetworkOperation(service: string, path: string, space?: string): boolean {
    return service === "encryption" &&
      (space === undefined || space === "encryption") &&
      path.startsWith("urn:tinycloud:encryption:");
  }

  private operationFromInvokeAnyEntry(entry: {
    spaceId?: string;
    resource?: string;
    service: string;
    path: string;
    action: string;
    caveats?: Record<string, unknown>[];
  }): RuntimePermissionOperation | undefined {
    const service = this.invocationServiceName(entry.service);
    if (typeof entry.resource === "string") {
      return {
        resource: entry.resource,
        service,
        path: entry.path,
        action: entry.action,
        ...(entry.caveats === undefined ? {} : { caveats: cloneRecapCaveats(entry.caveats) }),
      };
    }
    if (entry.spaceId === undefined && this.isEncryptionNetworkOperation(service, entry.path)) {
      return {
        resource: entry.path,
        service,
        path: entry.path,
        action: entry.action,
        ...(entry.caveats === undefined ? {} : { caveats: cloneRecapCaveats(entry.caveats) }),
      };
    }
    if (typeof entry.spaceId === "string") {
      return {
        spaceId: entry.spaceId,
        service,
        path: entry.path,
        action: entry.action,
        ...(entry.caveats === undefined ? {} : { caveats: cloneRecapCaveats(entry.caveats) }),
      };
    }
    return undefined;
  }

  private pathContains(grantedPath: string, requestedPath: string): boolean {
    if (grantedPath === "" || grantedPath === "/") {
      return true;
    }
    if (grantedPath.endsWith("/**")) {
      return requestedPath.startsWith(grantedPath.slice(0, -3));
    }
    if (grantedPath.endsWith("/*")) {
      const prefix = grantedPath.slice(0, -2);
      if (!requestedPath.startsWith(prefix)) {
        return false;
      }
      const remainder = requestedPath.slice(prefix.length);
      return !remainder.includes("/") || remainder === "/";
    }
    if (grantedPath.endsWith("/")) {
      return requestedPath.startsWith(grantedPath);
    }
    return grantedPath === requestedPath;
  }

  /**
   * Issue a delegation via the legacy wallet-signed SIWE path for a single
   * {@link PermissionEntry}. Shares the implementation with the public
   * `createDelegation` method via {@link createDelegationWalletPath} so
   * both entry points hit exactly the same SIWE / signer / public-space
   * logic without mutual recursion.
   *
   * @internal
   */
  private async createDelegationLegacyWalletPath(
    delegateDID: string,
    entry: PermissionEntry,
    expirationTime: Date,
  ): Promise<PortableDelegation> {
    const session = this.auth?.tinyCloudSession;
    const spaceIdOverride =
      session === undefined || entry.space === "default"
        ? undefined
        : this.resolvePermissionSpace(entry.space, session);
    return this.createDelegationWalletPath({
      path: entry.path,
      actions: entry.actions,
      delegateDID,
      includePublicSpace: true,
      expiryMs: Math.max(0, expirationTime.getTime() - Date.now()),
      spaceIdOverride,
    });
  }

  /**
   * Create a delegation from this user to another user.
   *
   * The delegation grants the recipient access to a specific path and actions
   * within this user's space.
   *
   * @param params - Delegation parameters
   * @returns A portable delegation that can be sent to the recipient
   */
  async createDelegation(params: {
    /** Path within the space to delegate access to */
    path: string;
    /** Actions to allow (e.g., ["tinycloud.kv/get", "tinycloud.kv/put"]) */
    actions: string[];
    /** DID of the recipient (from their TinyCloudNode.did) */
    delegateDID: string;
    /**
     * Prevent the recipient from creating sub-delegations (default: false).
     * The delegation carries the node's terminal marker, so the node refuses
     * its children. Needs capabilities the current session holds; throws
     * rather than fall back to a wallet-signed delegation, and throws for a
     * `did:pkh` recipient (a wallet-mode `useDelegation` of it is refused);
     * grant the recipient's session-key DID instead.
     */
    disableSubDelegation?: boolean;
    /** Expiration time in milliseconds from now (default: 1 hour) */
    expiryMs?: number;
    /** Override space ID (for creating delegations to non-primary spaces like public) */
    spaceIdOverride?: string;
    /** Include a companion delegation for the user's public space (default: true) */
    includePublicSpace?: boolean;
  }): Promise<PortableDelegation> {
    // Legacy compatibility shim.
    //
    // Route through delegateTo so that callers whose requested capabilities
    // are a subset of their current session get the session-key UCAN path
    // (no wallet prompt). Fall back to the legacy wallet-sign path on
    // PermissionNotInManifestError, preserving today's behaviour for
    // callers that request scope outside their session.
    //
    // SessionExpiredError propagates — an expired session can't be fixed
    // by re-signing the SIWE, the caller needs to run signIn() again.
    if (!this.signer) {
      throw new Error("Cannot createDelegation() in session-only mode. Requires wallet mode.");
    }
    if (!this.auth?.tinyCloudSession) {
      throw new Error("Not signed in. Call signIn() first.");
    }

    // Resolve ENS names to PKH DIDs up front so both paths see the resolved
    // DID. The wallet path mutates params further below; we do it here so
    // the fast path (delegateTo) also picks up the resolved DID.
    let resolvedDelegateDID = params.delegateDID;
    if (resolvedDelegateDID.endsWith('.eth') && this.config.ensResolver) {
      const address = await this.config.ensResolver.resolveAddress(resolvedDelegateDID);
      if (!address) throw new Error(`Could not resolve ENS name: ${resolvedDelegateDID}`);
      resolvedDelegateDID = pkhDid(address, 1);
    }

    // Legacy params lump multiple services' actions under one path. We
    // now emit ONE multi-resource UCAN for any number of entries via
    // the fast path, so there's no longer a "single-entry only" gate
    // here — the fast path handles N entries and returns a single
    // PortableDelegation whose `.resources` describes the full set.
    //
    // Fall back to the wallet path when the capabilities aren't
    // derivable from the current session (PermissionNotInManifestError)
    // so legacy callers requesting scope outside their session continue
    // to see a wallet prompt, matching today's behaviour.
    const entries = legacyParamsToPermissionEntries(
      params.actions,
      params.path,
      params.spaceIdOverride,
    );
    try {
      const result = await this.delegateTo(resolvedDelegateDID, entries, {
        ...(params.expiryMs !== undefined ? { expiry: params.expiryMs } : {}),
        disableSubDelegation: params.disableSubDelegation,
      });
      return result.delegation;
    } catch (err) {
      if (err instanceof PermissionNotInManifestError) {
        // Expected — fall through to the wallet path below. Legacy
        // callers that request scope outside their current session
        // continue to see a wallet prompt, matching today's behaviour.
      } else {
        // SessionExpiredError and any other error class must propagate.
        // An expired session can't be rescued by re-signing the SIWE
        // here — the caller needs to run signIn() again.
        throw err;
      }
    }

    // Legacy wallet-signed SIWE path — same implementation as before the
    // delegateTo refactor. Callers that request scope outside their
    // current session land here and see the familiar wallet prompt.
    return this.createDelegationWalletPath({
      ...params,
      delegateDID: resolvedDelegateDID,
    });
  }

  /**
   * Legacy wallet-signed SIWE delegation path. Lifted from the original
   * `createDelegation` body verbatim so both the legacy public method and
   * `delegateTo({ forceWalletSign: true })` hit the same code.
   *
   * @internal
   */
  private async createDelegationWalletPath(params: {
    path: string;
    actions: string[];
    delegateDID: string;
    disableSubDelegation?: boolean;
    expiryMs?: number;
    spaceIdOverride?: string;
    includePublicSpace?: boolean;
  }): Promise<PortableDelegation> {
    const graph = this._serviceGraph;
    graph.assertActive();
    if (params.disableSubDelegation) {
      throw new Error(TERMINAL_DELEGATION_REQUIRES_SESSION_KEY);
    }
    if (!this.signer) {
      throw new Error("Cannot createDelegation() in session-only mode. Requires wallet mode.");
    }
    const session = this.auth?.tinyCloudSession;
    if (!session) {
      throw new Error("Not signed in. Call signIn() first.");
    }

    // Build abilities for the delegation
    const abilities: Record<string, Record<string, string[]>> = {};
    const kvActions = params.actions.filter(a => a.startsWith("tinycloud.kv/"));
    const sqlActions = params.actions.filter(a => a.startsWith("tinycloud.sql/"));
    const duckdbActions = params.actions.filter(a => a.startsWith("tinycloud.duckdb/"));
    if (kvActions.length > 0) {
      abilities.kv = { [params.path]: kvActions };
    }
    if (sqlActions.length > 0) {
      abilities.sql = { [params.path]: sqlActions };
    }
    if (duckdbActions.length > 0) {
      abilities.duckdb = { [params.path]: duckdbActions };
    }

    const now = new Date();
    const expiryMs = params.expiryMs ?? 60 * 60 * 1000; // Default 1 hour
    const expirationTime = new Date(now.getTime() + expiryMs);
    assertExpiryWithinTechnicalLimit(expirationTime, "siwe");

    // Prepare the delegation session with:
    // - delegateUri: target the recipient's DID directly (for user-to-user delegation)
    // - parents: reference our session CID for chain validation
    const prepared = this.wasmBindings.prepareSession({
      abilities,
      address: this.wasmBindings.ensureEip55(session.address),
      chainId: session.chainId,
      domain: this.siweDomain,
      issuedAt: now.toISOString(),
      expirationTime: expirationTime.toISOString(),
      spaceId: params.spaceIdOverride ?? session.spaceId,
      delegateUri: params.delegateDID,
      parents: [session.delegationCid],
    });

    // Sign the SIWE message with this user's signer
    const signature = await this.signer.signMessage(prepared.siwe);
    graph.assertActive();

    // Complete the session setup
    const delegationSession = this.wasmBindings.completeSessionSetup({
      ...prepared,
      signature,
    });

    // Activate the delegation with the server
    const activateResult = await this.activateSignedSession(delegationSession, prepared.siwe, graph.signal);
    graph.assertActive();

    if (!activateResult.success) {
      throw Object.assign(
        new Error(`Failed to activate delegation: ${describeHostFailure(activateResult)}`),
        { cause: activateResult },
      );
    }

    const result: PortableDelegation = {
      cid: delegationSession.delegationCid,
      delegationHeader: delegationSession.delegationHeader,
      spaceId: params.spaceIdOverride ?? session.spaceId,
      path: params.path,
      actions: params.actions,
      disableSubDelegation: false,
      expiry: expirationTime,
      delegateDID: params.delegateDID,
      ownerAddress: session.address,
      chainId: session.chainId,
      host: this.config.host,
    };

    // Auto-create public-space delegation for vault key publishing
    const hasKvActions = params.actions.some(a => a.startsWith("tinycloud.kv/"));
    if (hasKvActions && params.includePublicSpace !== false) {
      const publicSpaceId = makePublicSpaceId(
        this.wasmBindings.ensureEip55(session.address), session.chainId
      );
      const publicAbilities: Record<string, Record<string, string[]>> = {
        kv: { "": [KV.GET, KV.PUT, KV.METADATA] },
      };
      const publicPrepared = this.wasmBindings.prepareSession({
        abilities: publicAbilities,
        address: this.wasmBindings.ensureEip55(session.address),
        chainId: session.chainId,
        domain: this.siweDomain,
        issuedAt: now.toISOString(),
        expirationTime: expirationTime.toISOString(),
        spaceId: publicSpaceId,
        delegateUri: params.delegateDID,
        parents: [session.delegationCid],
      });
      const publicSignature = await this.signer.signMessage(publicPrepared.siwe);
      graph.assertActive();
      const publicSession = this.wasmBindings.completeSessionSetup({
        ...publicPrepared,
        signature: publicSignature,
      });

      const publicActivateResult = await this.activateSignedSession(publicSession, publicPrepared.siwe, graph.signal);
      graph.assertActive();

      if (publicActivateResult.success) {
        result.publicDelegation = {
          cid: publicSession.delegationCid,
          delegationHeader: publicSession.delegationHeader,
          spaceId: publicSpaceId,
          path: "",
          actions: [KV.GET, KV.PUT, KV.METADATA],
          disableSubDelegation: false,
          expiry: expirationTime,
          delegateDID: params.delegateDID,
          ownerAddress: session.address,
          chainId: session.chainId,
          host: this.config.host,
        };
      }
    }

    return result;
  }

  /**
   * Encryption for a `useDelegation` access: signed with the access's
   * delegated session (never this node's own session) and bound to the
   * encryption network of the delegation's owner.
   */
  private delegatedEncryptionFactory(
    graph: ServiceGraphLifetime,
    host: string,
    session: TinyCloudSession,
    delegation: PortableDelegation,
  ): DelegatedEncryptionFactory {
    const serviceSession: ServiceSession = {
      delegationHeader: session.delegationHeader,
      delegationCid: session.delegationCid,
      spaceId: session.spaceId,
      verificationMethod: session.verificationMethod,
      jwk: session.jwk,
    };
    const owner = () => ({
      host,
      did: pkhDid(delegation.ownerAddress, delegation.chainId),
      address: delegation.ownerAddress,
      chainId: delegation.chainId,
    });
    return {
      encryption: () => this.createEncryptionService({ graph, session: serviceSession, ...owner(), exactSession: true }),
      vault: (kv, encryption) => this.createVaultService(delegation.spaceId, kv, encryption, {
        ...owner(),
        serviceGraph: graph,
        session: serviceSession,
      }),
    };
  }

  /**
   * Use a delegation received from another user.
   *
   * This creates a new session key for this user that chains from the
   * received delegation, allowing operations on the delegator's space.
   *
   * Works in both modes:
   * - **Wallet mode**: Creates a SIWE sub-delegation from PKH to session key
   * - **Session-only mode**: Uses the delegation directly (must target session key DID)
   *
   * @param delegation - The PortableDelegation to use (from createDelegation or transport)
   * @returns A DelegatedAccess instance for performing operations
   */
  async useDelegation(delegation: PortableDelegation): Promise<DelegatedAccess> {
    const graph = this._serviceGraph;
    const delegationHeader = delegation.delegationHeader;

    // Use the host from the delegation if provided, otherwise fall back to config
    const targetHost = delegation.host ?? this.config.host!;

    // Session-only mode: use the delegation directly
    // The delegation must target this user's session key DID
    if (this.isSessionOnly) {
      // Verify the delegation targets our session key DID
      const myDid = this.did; // In session-only mode, this is the session key DID
      if (!didPrincipalMatches(delegation.delegateDID, myDid)) {
        throw new Error(
          `Delegation targets ${delegation.delegateDID} but this user's DID is ${myDid}. ` +
          `The delegation must target this user's DID.`
        );
      }

      // Create a session using the delegation directly
      // In session-only mode, we use the received delegation as-is
      const session: TinyCloudSession = {
        address: delegation.ownerAddress,
        chainId: delegation.chainId,
        sessionKey: JSON.stringify(this.sessionKeyJwk),
        spaceId: delegation.spaceId,
        delegationCid: delegation.cid,
        delegationHeader,
        verificationMethod: this.sessionDid,
        jwk: this.sessionKeyJwk as unknown as JWK,
        siwe: "", // Not used in session-only mode
        signature: "", // Not used in session-only mode
      };

      // Track received delegation in registry
      this.trackReceivedDelegation(delegation, this.sessionKeyJwk as unknown as JWK);
      this.installRuntimeGrantFromServiceSession(
        delegation,
        {
          delegationHeader: session.delegationHeader,
          delegationCid: session.delegationCid,
          spaceId: session.spaceId,
          verificationMethod: session.verificationMethod,
          jwk: session.jwk,
        },
        delegation.expiry,
      );

      return new DelegatedAccess(
        session,
        delegation,
        targetHost,
        this.wasmBindings.invoke,
        this.wasmBindings.invokeAny,
        this.config.telemetry,
        graph,
        this.delegatedEncryptionFactory(graph, targetHost, session, delegation),
      );
    }

    // Wallet mode: create a SIWE sub-delegation
    const mySession = this.auth?.tinyCloudSession;
    if (!mySession) {
      throw new Error("Not signed in. Call signIn() first.");
    }

    // Use our existing session key - the delegation targets our DID from signIn
    // We must use the same key that the delegation was created for
    const jwk = mySession.jwk;

    // Build the activation abilities from the FULL resource set, not just
    // the flat top-level path/actions. A multi-resource delegation (e.g.
    // [{kv get vault/secrets/X}, {encryption decrypt <networkId>}]) carries
    // every grant in `delegation.resources[]`; the flat `path`/`actions`
    // mirror only the first resource. Building from the flat fields alone
    // silently drops every other resource from the activated session.
    // Activation replays an already-signed delegation: this map restates that
    // delegation's resources and is not a new permission request.
    const { abilities, rawAbilities } = this.buildActivationAbilities(delegation);

    const now = new Date();
    // The activated session lasts as long as the delegation it is proven by, to the whole second: the node
    // compares a child's expiry with its parent's, and a child at the parent's milliseconds can read as later.
    const expirationTime = wholeSecondExpiry(delegation.expiry);
    if (expirationTime.getTime() <= now.getTime()) {
      throw new Error("The delegation expires within a second; ask for a new one.");
    }
    assertExpiryWithinTechnicalLimit(expirationTime, "siwe");

    // Prepare the session with:
    // - THIS user's address (we are the invoker)
    // - The delegation owner's space (where we're accessing data)
    // - Our existing session key (must match the DID the delegation targets)
    // - Parent reference to the received delegation
    const prepared = this.wasmBindings.prepareSession({
      abilities,
      address: this.wasmBindings.ensureEip55(mySession.address),
      chainId: mySession.chainId,
      domain: this.siweDomain,
      issuedAt: now.toISOString(),
      expirationTime: expirationTime.toISOString(),
      spaceId: delegation.spaceId,
      jwk,
      parents: [delegation.cid],
      ...(Object.keys(rawAbilities).length > 0 ? { rawAbilities } : {}),
    });

    // Sign with THIS user's signer
    const signature = await this.signer!.signMessage(prepared.siwe);
    // Nothing is activated for a session that ended while the wallet signed.
    graph.assertActive();

    // Complete the session setup
    const invokerSession = this.wasmBindings.completeSessionSetup({
      ...prepared,
      signature,
    });
    void this.sessionRetireModule();
    // Sign-out sends this root with the retire even if no host stores it (TC-3443).
    this.signedSessionRoots.push({
      delegationHeader: invokerSession.delegationHeader,
      delegationCid: invokerSession.delegationCid,
      spaceId: delegation.spaceId,
      address: mySession.address,
      chainId: mySession.chainId,
      siwe: prepared.siwe,
      signature,
    });

    // Activate with server
    const activateResult = await this.activateSignedSession(invokerSession, prepared.siwe, graph.signal).catch((error: unknown) => {
      graph.assertActive();
      throw error;
    });

    if (!activateResult.success) {
      throw Object.assign(
        new Error(`Failed to activate delegated session: ${describeHostFailure(activateResult)}`),
        { cause: activateResult },
      );
    }

    // Create TinyCloudSession for the delegated access
    const session: TinyCloudSession = {
      address: mySession.address,
      chainId: mySession.chainId,
      sessionKey: mySession.sessionKey,
      spaceId: delegation.spaceId,
      delegationCid: invokerSession.delegationCid,
      delegationHeader: invokerSession.delegationHeader,
      verificationMethod: mySession.verificationMethod,
      jwk,
      siwe: prepared.siwe,
      signature,
    };

    // The session may have been replaced or signed out during activation.
    graph.assertActive();
    // Track received delegation in registry
    this.trackReceivedDelegation(delegation, jwk as unknown as JWK);
    this.installRuntimeGrantFromServiceSession(
      delegation,
      {
        delegationHeader: session.delegationHeader,
        delegationCid: session.delegationCid,
        spaceId: session.spaceId,
        verificationMethod: session.verificationMethod,
        jwk: session.jwk,
      },
      expirationTime,
    );

    return new DelegatedAccess(
      session,
      delegation,
      targetHost,
      this.wasmBindings.invoke,
      this.wasmBindings.invokeAny,
      this.config.telemetry,
      graph,
      this.delegatedEncryptionFactory(graph, targetHost, session, delegation),
    );
  }

  /**
   * Create a sub-delegation from a received delegation.
   *
   * This allows further delegating access that was received from another user,
   * if the original delegation allows sub-delegation.
   *
   * @param parentDelegation - The delegation received from another user
   * @param params - Sub-delegation parameters (must be within parent's scope)
   * @returns A portable delegation for the sub-delegate
   */
  async createSubDelegation(
    parentDelegation: PortableDelegation,
    params: {
      /** Path within the delegated path to sub-delegate */
      path: string;
      /** Actions to allow (must be subset of parent's actions) */
      actions: string[];
      /** DID of the recipient */
      delegateDID: string;
      /**
       * Not supported: this method issues a wallet-signed delegation, which
       * cannot carry the node's terminal marker, so `true` throws.
       */
      disableSubDelegation?: boolean;
      /** Expiration in milliseconds from now; defaults to the parent's own expiry, the longest allowed. */
      expiryMs?: number;
      /** Explicit multi-resource projection, including encryption networks. */
      resources?: Array<{
        service: string;
        space?: string;
        path: string;
        actions: string[];
      }>;
    }
  ): Promise<PortableDelegation> {
    const graph = this._serviceGraph;
    graph.assertActive();
    this.assertPortableDelegationCaveatsPreservable(parentDelegation);
    // Requested resources have no caveat field; a spread argument can still carry one.
    refuseCaveated(params.resources);

    if (!this.signer) {
      throw new Error("Cannot createSubDelegation() in session-only mode. Requires wallet mode.");
    }
    if (!this._address) {
      throw new Error("Not signed in. Call signIn() first.");
    }

    // Validate sub-delegation is allowed
    if (parentDelegation.disableSubDelegation) {
      throw new Error("Parent delegation does not allow sub-delegation");
    }
    if (params.disableSubDelegation) {
      throw new Error(TERMINAL_DELEGATION_REQUIRES_SESSION_KEY);
    }

    const parentResources = parentDelegation.resources ?? [{
      service: parentDelegation.actions[0]?.split("/", 1)[0]?.replace(/^tinycloud\./, "") ?? "kv",
      space: parentDelegation.spaceId,
      path: parentDelegation.path,
      actions: parentDelegation.actions,
    }];
    const requestedResources = params.resources ?? [{
      service: params.actions[0]?.split("/", 1)[0]?.replace(/^tinycloud\./, "") ?? "kv",
      space: parentDelegation.spaceId,
      path: params.path,
      actions: params.actions,
    }];
    const resourceIsContained = (parent: typeof parentResources[number], child: typeof requestedResources[number]): boolean => {
      const parentEncryption = parent.service === "encryption" || parent.service === "tinycloud.encryption";
      const childEncryption = child.service === "encryption" || child.service === "tinycloud.encryption";
      if (parentEncryption || childEncryption) return parentEncryption && childEncryption && parent.path === child.path && child.actions.every((action) => parent.actions.includes(action));
      const pathContained = parent.path === child.path || parent.path.endsWith("/") && child.path.startsWith(parent.path) || child.path.startsWith(`${parent.path}/`);
      return pathContained && child.actions.every((action) => parent.actions.includes(action));
    };
    if (requestedResources.length === 0 || requestedResources.some((child) => !parentResources.some((parent) => resourceIsContained(parent, child)))) {
      throw new Error(
        "Sub-delegation resources exceed the received delegation"
      );
    }

    // Default to the longest a sub-delegation may last: its parent's expiry, to the whole second (the node
    // compares a child's expiry with its parent's, and a child at the parent's milliseconds can read as later).
    const now = new Date();
    const parentExpiry = wholeSecondExpiry(parentDelegation.expiry);
    const requestedExpiry = params.expiryMs === undefined
      ? parentExpiry
      : new Date(now.getTime() + params.expiryMs);
    // Sub-delegation cannot outlive parent, so cap at parent's expiry
    const actualExpiry =
      requestedExpiry > parentExpiry ? parentExpiry : requestedExpiry;
    assertExpiryWithinTechnicalLimit(actualExpiry, "siwe");

    // Build abilities for the sub-delegation
    const abilities: Record<string, Record<string, string[]>> = {};
    const rawAbilities: Record<string, string[]> = {};
    for (const resource of requestedResources) {
      const service = resource.service.replace(/^tinycloud\./, "");
      if (service === "encryption") {
        rawAbilities[resource.path] = [...resource.actions];
        continue;
      }
      abilities[service] ??= {};
      abilities[service][resource.path] = [...resource.actions];
    }

    // Use parent's host or fall back to config
    const targetHost = parentDelegation.host ?? this.config.host!;

    // Prepare the sub-delegation session
    // Uses THIS user's address (who received the delegation and is now sub-delegating)
    // Targets the recipient's PKH DID (delegateUri)
    // References the parent delegation as the chain
    const prepared = this.wasmBindings.prepareSession({
      abilities,
      address: this.wasmBindings.ensureEip55(this._address),
      chainId: this._chainId,
      domain: this.siweDomain,
      issuedAt: now.toISOString(),
      expirationTime: actualExpiry.toISOString(),
      spaceId: parentDelegation.spaceId,
      delegateUri: params.delegateDID,
      parents: [parentDelegation.cid],
      ...(Object.keys(rawAbilities).length > 0 ? { rawAbilities } : {}),
    });

    // Sign with THIS user's signer
    const signature = await this.signer.signMessage(prepared.siwe);
    graph.assertActive();

    // Complete the session setup
    const subDelegationSession = this.wasmBindings.completeSessionSetup({
      ...prepared,
      signature,
    });

    // Activate the sub-delegation with the server
    const activateResult = await this.activateSignedSession(subDelegationSession, prepared.siwe, graph.signal);
    graph.assertActive();

    if (!activateResult.success) {
      throw Object.assign(
        new Error(`Failed to activate sub-delegation: ${describeHostFailure(activateResult)}`),
        { cause: activateResult },
      );
    }

    // Return the portable sub-delegation
    return {
      cid: subDelegationSession.delegationCid,
      delegationHeader: subDelegationSession.delegationHeader,
      spaceId: parentDelegation.spaceId,
      path: requestedResources[0]!.path,
      actions: requestedResources[0]!.actions,
      disableSubDelegation: false,
      expiry: actualExpiry,
      delegateDID: params.delegateDID,
      ownerAddress: parentDelegation.ownerAddress!,
      chainId: parentDelegation.chainId!,
      host: targetHost,
      resources: requestedResources.map((resource) => ({
        service: resource.service.replace(/^tinycloud\./, ""),
        space: resource.service.replace(/^tinycloud\./, "") === "encryption"
          ? "encryption"
          : resource.space ?? parentDelegation.spaceId,
        path: resource.path,
        actions: [...resource.actions],
      })),
    };
  }
}
