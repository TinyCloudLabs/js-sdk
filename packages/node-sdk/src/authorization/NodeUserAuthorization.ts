import type { EventEmitter } from "events";
import { sha256 } from "@noble/hashes/sha256";
import { bytesToHex, utf8ToBytes } from "@noble/hashes/utils";
import { SiweMessage } from "@tinycloud/sdk-core";
import {
  IUserAuthorization,
  ISigner,
  ISessionStorage,
  ClientSession,
  type ClientSignInResult,
  type SignInResult,
  Extension,
  PersistedSessionData,
  TinyCloudSession,
  SiweConfig,
  SignInOptions,
  SpaceHostResult,
  fetchPeerId,
  submitHostDelegation,
  activateSessionWithHost,
  checkNodeInfo,
  ISpaceCreationHandler,
  AutoApproveSpaceCreationHandler,
  IWasmBindings,
  ISessionManager,
  Manifest,
  ManifestValidationError,
  ComposedManifestRequest,
  AbilitiesMap,
  DEFAULT_MANIFEST_SPACE,
  ENCRYPTION_PERMISSION_SERVICE,
  composeManifestRequest,
  resolveManifestOwner,
  manifestUsesOwnerPlaceholder,
  MANIFEST_OWNER_PLACEHOLDER,
  GENERIC_APP_ID_WITHOUT_HOST,
  genericAppManifest,
  genericAppManifestWarning,
  warnOnceWithoutAppHost,
  principalDidEquals,
  resourceCapabilitiesToAbilitiesMap,
  resourceCapabilitiesToSpaceAbilitiesMap,
  type ResourceCapability,
  resolveRegistryResource,
  warnRegistryDefaultNode,
  parseSpaceUri,
  NodeNotFoundError,
  NodeUnreachableError,
  RegistryUnavailableError,
  DEFAULT_TINYCLOUD_FALLBACK_HOST,
  DEFAULT_LOCAL_LINK_PORT,
  LOCAL_LINK_HOST_SUFFIX,
  LOCAL_LINK_PROBE_TIMEOUT_MS,
  AccountSetupRequiredError,
  classifyNodeTransport,
  deriveLocalLinkCandidatesFromRemoteUrl,
  discoverLocalTinyCloudNode,
  exactHttpOrigin,
  assertSpaceCreationAllowed,
  createInMemoryRegistrySequenceStore,
  createInMemoryRegistryCacheStore,
  type ActiveNodeInfo,
  type NodeTransportKind,
  type RegistryCacheStore,
  type RegistryVerdictCache,
  type RegistryFallbackReason,
  registryOwnerSubjectV1,
  type LocalNodeIdentityStore,
  type OnNodeNotFound,
  type RegistryPolicy,
  type RegistrySequenceStore,
  type RegistryVerdict,
  type ResolveOwnerHostsOptions,
  type SpaceCreationContext,
  EXPIRY,
  assertExpiryWithinTechnicalLimit,
  canonicalizeAddress,
  verifyEip191MessageSignature,
  makePkhSpaceId,
  pkhDid,
  extractImmutableSiweFields,
  diffImmutableSiweFields,
  checkChangedExpiration,
  extractRecapAttenuations,
  unauthorizedRecapCapabilities,
  parseCanonicalRecapResource,
  ACCOUNT_REGISTRY_SPACE,
  ACCOUNT_MANIFEST_PERMISSIONS,
  KV,
  ENCRYPTION,
  publicJwk,
  parseBiometricsGrantResult,
  openKeyBiometricsInvokeOrigin,
  BIOMETRICS_VOICEPRINT_KEY_PATH,
  type BiometricsGrant,
  type CapabilityPresentationEnvelopeV1,
  endToEndNodeHost,
  sessionTouchesVault,
} from "@tinycloud/sdk-core";
import { parseEncryptionResource } from "@tinycloud/sdk-services/encryption/resource";
import {
  parseNetworkId,
  verifyResourceDestination,
  NodeIdentityMismatchError,
  NodeNotRespondingError,
  PartialNodeWriteError,
  routingFailure,
  isVaultResourceUri,
  isReservedSecretSpaceKeyPath,
  parseSecretKeyPath,
  type FetchFunction,
  type ResourceAccess,
  type ResourceDestination,
} from "@tinycloud/sdk-services";
import { appKeyHostBinding } from "./appKeyHostBinding";
import type { ReplicationOptions } from "@tinycloud/sdk-core";
import type { PermissionEntry } from "@tinycloud/sdk-core";
import { augmentSignInEntriesWithReplication } from "../replication/authority-sign-in";
import { refuseCaveated } from "./caveatRefusal";
import {
  SignStrategy,
  SignRequest,
  SignResponse,
  defaultSignStrategy,
} from "./strategies";
import { MemorySessionStorage } from "../storage/MemorySessionStorage";
import { clearPersistedSessionIfOwn } from "../storage/clearPersistedSessionIfOwn";
import { SessionHosts } from "../sessionRetire";
import type { OpenKeyBridgeInput, NodeUserAuthorizationAuthorizeFn, OpenKeySignInIdentity } from "./openKeyBridge";

/** A destination as the registry routes it. The mark stays apart from `mode`, which request routing acts on. */
export type RoutedDestination = ResourceDestination & {
  /** The registry lists the node as read-only for the requested space. */
  readonly readOnlyMember?: true;
};

export type OpenKeyAuthorizeInput = OpenKeyBridgeInput;

/** SIWE and session key prepared before an OpenKey approval click. */
export interface PreparedOpenKeyAuthorization {
  readonly identity?: OpenKeySignInIdentity;
  readonly request: OpenKeyAuthorizeInput;
  readonly prepared: PreparedOpenKeySession;
  readonly keyId: string;
  readonly jwk: Record<string, unknown>;
  readonly address: string;
  readonly chainId: number;
  readonly generation: number;
  readonly createdAt: number;
  /** The app-level maximum for a changed signed expiry, if one was given. In memory only; never sent or persisted. */
  readonly maxExpiresAt?: OpenKeyMaxExpiresAt;
}

/**
 * A latest acceptable signed expiry: epoch MILLISECONDS, a `Date`, or a function returning either. A function is read
 * when the OpenKey result arrives, not when the request is prepared.
 */
export type OpenKeyMaxExpiresAt = number | Date | (() => number | Date);

function assertMaxExpiresAt(value: OpenKeyMaxExpiresAt | undefined): void {
  if (value === undefined || typeof value === "function") return;
  const ms = value instanceof Date ? value.getTime() : value;
  if (typeof ms !== "number" || !Number.isFinite(new Date(ms).getTime())) {
    throw new Error("maxExpiresAt must be a finite number of epoch milliseconds, a valid Date, or a function returning one");
  }
}

/** The capture of the LAST match of a global, multiline, line-anchored pattern, or `undefined`. */
function lastAnchoredLine(siwe: string, pattern: RegExp): string | undefined {
  return [...siwe.matchAll(pattern)].at(-1)?.[1];
}

export type OpenKeyAuthorizationResultV1 = Awaited<ReturnType<NodeUserAuthorizationAuthorizeFn>>;

type PreparedOpenKeySession = SignInResult & {
  siwe: string;
  jwk: Record<string, unknown>;
  spaceId: string;
  verificationMethod: string;
};

/**
 * A PKH space id with its EIP-155 address lowercased: the address is
 * case-insensitive, the space name and every other segment are not.
 */
function pkhSpaceIdentity(spaceId: string): string {
  const match = /^(tinycloud:pkh:eip155:\d+:)(0x[0-9a-fA-F]{40})(:.+)$/.exec(spaceId);
  return match === null ? spaceId : `${match[1]}${match[2]!.toLowerCase()}${match[3]}`;
}

const DECRYPT_ACTION = ENCRYPTION.DECRYPT;

const NETWORK_CREATE_ACTION = ENCRYPTION.NETWORK_CREATE;

const KEY_CREATE_ACTION = "tinycloud.encryption/key.create";

/** `<status> - <server text>` for a failed host activation. */
function describeHostFailure(result: SpaceHostResult): string {
  const text = result.error?.trim();
  return text ? `${result.status} - ${text}` : `${result.status}`;
}

/** A registry node a session activates on; `lanUrl`/`remoteUrl` are set when `url` is a verified LAN shortcut. */
type RegisteredSessionTarget = { url: string; nodeDid: string; lanUrl?: string; remoteUrl?: string };

/** Whether two space ids name the same space, comparing pkh owners canonically. */
function sameSpace(a: string, b: string): boolean {
  if (a === b) return true;
  const left = parseSpaceUri(a);
  const right = parseSpaceUri(b);
  return left !== null && right !== null && left.owner === right.owner && left.name === right.name;
}

/**
 * `baseFetch` bounded by {@link LOCAL_LINK_PROBE_TIMEOUT_MS} for derived `*.local.tinycloud.link` probes, so an
 * off-LAN client moves on to the remote origin promptly. A caller signal still aborts the request.
 */
function localLinkProbeFetch(baseFetch: typeof fetch): FetchFunction {
  return async (input, init) => {
    const controller = new AbortController();
    const onParentAbort = () => controller.abort(init?.signal?.reason);
    if (init?.signal?.aborted) onParentAbort();
    else init?.signal?.addEventListener("abort", onParentAbort, { once: true });
    const timer = setTimeout(() => controller.abort(new DOMException("LAN probe timed out", "TimeoutError")), LOCAL_LINK_PROBE_TIMEOUT_MS);
    try {
      const { headersTimeoutMs: _headersTimeoutMs, ...requestInit } = init ?? {};
      return await baseFetch(input, { ...requestInit, signal: controller.signal });
    } finally {
      clearTimeout(timer);
      init?.signal?.removeEventListener("abort", onParentAbort);
    }
  };
}

/**
 * What the TinyCloud node says about whether a space is hosted. `unknown` means
 * no authorized read has answered yet (or the last one could not), never "hosted".
 */
export type SpaceHosting = "hosted" | "not-hosted" | "unknown";

/**
 * What lets an owner with no registry record sign in on a hosted space (TC-4082). It is held in memory only, for one
 * session and one owner, and never written to a registry, a cache or the session store.
 */
export interface HostedOwnerProof {
  /** Always the literal default node; no configured host is consulted. */
  host: string;
  /** The owner's own `applications` space: the only space the proof covers. */
  spaceId: string;
  /** The session delegation the node accepted; the proof covers that session only. */
  delegationCid?: string;
  /** `pending` until the signed read answers 2xx. */
  status: "pending" | "proven";
}

const hostedOwnerProofRefusals = new WeakSet<object>();

/**
 * The refusal a sign-in's hosted-owner proof (TC-4082) ends with, after the owner approved: the default node does not
 * host the owner's own `applications` space, or refused the proof's read. The owner has no registry record, so a caller
 * may offer account setup for it. A node that did not answer is a `NodeNotRespondingError` instead.
 */
export function hostedOwnerProofRefusal(): AccountSetupRequiredError {
  const refusal = new AccountSetupRequiredError();
  hostedOwnerProofRefusals.add(refusal);
  return refusal;
}

/** Whether `error` is exactly a {@link hostedOwnerProofRefusal}; every other `AccountSetupRequiredError` is not. */
export function isHostedOwnerProofRefusal(error: unknown): boolean {
  return typeof error === "object" && error !== null && hostedOwnerProofRefusals.has(error);
}

type JsonValue =
  | null
  | boolean
  | number
  | string
  | JsonValue[]
  | { [key: string]: JsonValue };

/**
 * Canonical sorted-key JSON used by the OpenKey manifest-digest protocol.
 * Ordinary JSON semantics are applied first so undefined object fields are
 * omitted identically to a published JSON file.
 */
export function canonicalizeOpenKeyManifestJson(value: unknown): string {
  const json = JSON.stringify(value);
  if (json === undefined) {
    throw new TypeError("manifest is not JSON-serializable");
  }
  return canonicalizeJsonValue(JSON.parse(json) as JsonValue);
}

function canonicalizeJsonValue(value: JsonValue): string {
  if (value === null || typeof value !== "object") {
    return JSON.stringify(value);
  }
  if (Array.isArray(value)) {
    return `[${value.map(canonicalizeJsonValue).join(",")}]`;
  }
  return `{${Object.keys(value)
    .sort()
    .map(
      (key) =>
        `${JSON.stringify(key)}:${canonicalizeJsonValue(value[key]!)}`,
    )
    .join(",")}}`;
}

/** SHA-256 hex of the canonical JSON form of a published manifest. */
export function canonicalOpenKeyManifestSha256Hex(value: unknown): string {
  return bytesToHex(sha256(utf8ToBytes(canonicalizeOpenKeyManifestJson(value))));
}

function didPrincipalMatches(actual: string, expected: string): boolean {
  try {
    return principalDidEquals(actual, expected);
  } catch {
    return actual === expected;
  }
}

/** Requests this class composed from manifests: the `secrets/` prefix never comes from one (TC-3284). */
const MANIFEST_COMPOSED = new WeakSet<ComposedManifestRequest>();

function addRawAbility(
  rawAbilities: Record<string, string[]>,
  resource: string,
  action: string,
): void {
  const actions = rawAbilities[resource];
  if (actions === undefined) {
    rawAbilities[resource] = [action];
    return;
  }
  if (!actions.includes(action)) {
    actions.push(action);
  }
}

/**
 * Validate a raw encryption ability entry when it targets `biometrics/`:
 * returns `true` when it is an allowed exact `default/biometrics/voiceprint/v1`
 * owner grant (`decrypt` / `key.create` only), `false` for non-biometrics
 * resources, and throws {@link ManifestValidationError} for wider biometrics
 * resources or disallowed actions.
 */
function validateBiometricsRawAbility(
  resource: string,
  actions: readonly string[],
  currentDid: string,
): boolean {
  if (!resource.toLowerCase().startsWith("urn:tinycloud:encryption:")) {
    return false;
  }
  let parsed;
  try {
    parsed = parseEncryptionResource(resource);
  } catch {
    const slash = resource.indexOf("/");
    if (slash !== -1) {
      const rawPath = resource.slice(slash + 1).replace(/^\/+/, "");
      const firstSegment = rawPath.split("/", 1)[0]?.toLowerCase();
      if (firstSegment === "biometrics") {
        throw new ManifestValidationError(
          `biometrics key must be exact: ${BIOMETRICS_VOICEPRINT_KEY_PATH}`,
        );
      }
    }
    return false;
  }
  if (parsed.kind === "network") {
    return false;
  }
  const keyPath = parsed.kind === "key" ? parsed.path : parsed.prefix;
  if (keyPath !== "biometrics" && !keyPath.startsWith("biometrics/")) {
    return false;
  }
  if (parsed.kind !== "key" || parsed.path !== BIOMETRICS_VOICEPRINT_KEY_PATH) {
    throw new ManifestValidationError(
      `biometrics key must be exact: ${BIOMETRICS_VOICEPRINT_KEY_PATH}`,
    );
  }
  if (parsed.network !== "default") {
    throw new ManifestValidationError(
      "biometrics key entries require the owner's default network",
    );
  }
  if (!didPrincipalMatches(parsed.ownerDid, currentDid)) {
    throw new ManifestValidationError(
      "biometrics key entries must target the signed-in owner",
    );
  }
  if (
    actions.length === 0 ||
    actions.some((action) => action !== DECRYPT_ACTION && action !== KEY_CREATE_ACTION)
  ) {
    throw new ManifestValidationError(
      `biometrics key entries only allow ${DECRYPT_ACTION} or ${KEY_CREATE_ACTION}`,
    );
  }
  return true;
}

/** Primary route only: applications when requested, otherwise the first canonical requested space. */
function primaryManifestSpace(resources: readonly ResourceCapability[]): string {
  const spaces = [...new Map(resources.map(entry => [pkhSpaceIdentity(entry.space), entry.space])).entries()]
    .sort(([a], [b]) => a < b ? -1 : a > b ? 1 : 0).map(([, space]) => space);
  return spaces.find(space => space === "applications" || space.endsWith(":applications")) ?? spaces[0] ?? DEFAULT_MANIFEST_SPACE;
}

function cloneAbilitiesMap(actions: AbilitiesMap): AbilitiesMap {
  return Object.fromEntries(
    Object.entries(actions).map(([service, paths]) => [
      service,
      Object.fromEntries(
        Object.entries(paths).map(([path, pathActions]) => [path, [...pathActions]]),
      ),
    ]),
  );
}

/**
 * Configuration for NodeUserAuthorization.
 */
export interface NodeUserAuthorizationConfig {
  /** The signer used for signing messages */
  signer: ISigner;
  /** Sign strategy for handling sign requests */
  signStrategy?: SignStrategy;
  /** Session storage implementation */
  sessionStorage?: ISessionStorage;
  /** Domain for SIWE messages */
  domain: string;
  /** URI for SIWE messages (default: domain) */
  uri?: string;
  /** Statement included in SIWE messages */
  statement?: string;
  /** Space prefix for new sessions */
  spacePrefix?: string;
  /**
   * Plain-session actions on the primary space, for owner tools that need
   * every action there: pass `ownerFullAccess(space).defaultActions`. There
   * is no built-in table: when neither this, `manifest` nor
   * `capabilityRequest` is set, sign-in uses {@link genericAppManifest}.
   */
  defaultActions?: Record<string, Record<string, string[]>>;
  /** Session expiration time in milliseconds (default: 7 days, `EXPIRY.SESSION_MS`) */
  sessionExpirationMs?: number;
  /** Automatically create space if it doesn't exist (default: false) */
  autoCreateSpace?: boolean;
  /** Custom space creation handler. If provided, takes precedence over autoCreateSpace. */
  spaceCreationHandler?: ISpaceCreationHandler;
  /** Host hints used only for owners absent from both registry namespaces. */
  tinycloudHosts?: string[];
  /** Constructor-trusted no-entry hosts; Node supplies these separately from restored host data. */
  registryNoEntryHosts?: readonly string[];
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
  /**
   * `fail-closed` only: host for owners with no registry record (and only
   * them). Default https://node.tinycloud.xyz. `null` refuses them with
   * `NodeNotFoundError`.
   */
  newUserHost?: string | null;
  /**
   * `fail-closed` only: chain ID of the v1 registry subject, which is built
   * from the signer address, never the session chain. Default 1.
   */
  registryChainId?: number;
  /** `fail-closed` only: highest registry sequence seen per owner. Default: in-memory. */
  registrySequenceStore?: RegistrySequenceStore;
  registryCacheStore?: RegistryCacheStore;
  /** Opt-in reuse of registry verdicts across lookups; default: every lookup asks the registry. */
  registryVerdictCache?: RegistryVerdictCache;
  /** Value-free warning after an actual cached-settings or default-node fallback. */
  onRegistryFallback?: (reason: string, code?: RegistryFallbackReason) => void;
  /**
   * `fail-closed` only: called when sign-in resolves no host
   * (`NodeNotFoundError` or `RegistryUnavailableError`) to retry, use another
   * host (not identity-checked; it persists with the session), or abort.
   * Without it, sign-in throws the error.
   */
  onNodeNotFound?: OnNodeNotFound;
  /** Probe configured/registered local nodes before registry/fallback resolution. Default: true. */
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
  /** Whether to include public space capabilities in the session (default: true) */
  enablePublicSpace?: boolean;
  /** WASM bindings for cryptographic operations. Required. */
  wasmBindings: IWasmBindings;
  /** Existing session manager to share with a higher-level SDK client. */
  sessionManager?: ISessionManager;
  /**
   * SIWE nonce override. If omitted, the WASM layer generates a random nonce.
   * If `siweConfig.nonce` is also provided, `siweConfig.nonce` wins.
   */
  nonce?: string;
  /** Optional SIWE configuration overrides (e.g., nonce for server-provided nonces) */
  siweConfig?: SiweConfig;
  /**
   * Host that names the generic manifest's app folder when nothing is
   * declared. Default: the SIWE domain. `null`: no web address (`node.app`).
   */
  genericAppHost?: string | null;
  /**
   * App manifest used to drive the SIWE recap at sign-in.
   *
   * When set, `signIn` resolves the manifest (via
   * {@link resolveManifest}), unions the app's own permissions with
   * every `delegations[*].permissions` list, converts to the WASM
   * abilities shape, and uses that map as the session's granted
   * capabilities — *instead* of `defaultActions`.
   *
   * This is what makes manifest-declared pre-delegations usable: the
   * session key's recap covers both the app's runtime needs and the
   * downstream delegation targets, so `delegateTo` can issue the
   * sub-delegation via the session-key UCAN path without a wallet
   * prompt.
   *
   * Without a manifest, `capabilityRequest` or `defaultActions`, sign-in
   * asks only for the app's own folder ({@link genericAppManifest}) and
   * logs {@link genericAppManifestWarning} once per sign-in.
   */
  manifest?: Manifest | Manifest[];
  /** Pre-composed manifest request. Takes precedence over `manifest`. */
  capabilityRequest?: ComposedManifestRequest;
  /** Include canonical account registry read/create-update/list permissions when composing `manifest` and plain sign-in. Default true. */
  includeAccountRegistryPermissions?: boolean;
  /** @internal Derived from the browser bootstrap policy. */
  includeImplicitCapabilitiesRead?: boolean;
  /** @internal Refuse new-account setup before requesting a signature. */
  requireExistingAccount?: boolean;
  /**
   * @internal Lets an owner with no registry record sign in when the default node already hosts their own
   * `applications` space (TC-4082). Default off. Sound only where the signer provisions nothing before the signature:
   * a wallet, a local key, or OpenKey with its no-provision guard for third-party origins. It is not derived from the
   * signer kind; the caller sets it (web-sdk does for every non-first-party origin, managed OpenKey included).
   */
  allowHostedOwnerProof?: boolean;
  /**
   * Replication sign-in augmentation (TC-858 §4.1): prefixes whose reads a
   * local replica may serve. For each prefix the session request gains one
   * `kv` entry `{get, sync}` on the primary space — but only where an
   * unrestricted `get` covering it is already requested. Storage and
   * scheduling never reach this layer.
   */
  replication?: Pick<ReplicationOptions, "enabled" | "prefixes" | "allowSecrets" | "syncScope">;
  /** Extra top-level resource URIs and their abilities added to the sign-in ReCap (e.g. named-key prefixes). */
  additionalRawAbilities?: Record<string, string[]>;
  /**
   * Mints the replica session stamp on each fresh sign-in (TC-858 §4). Returns
   * `undefined` when replication is off, so the persisted session carries no stamp.
   */
  establishReplicaStamp?: (session: TinyCloudSession) => Promise<PersistedSessionData["replicaStamp"]>;
  /**
   * Every host the current session's delegation is posted to, shared with
   * TinyCloudNode, which empties it when the session ends. Persisted with the
   * session so sign-out can retire the key on each host (TC-3443).
   */
  sessionHosts?: SessionHosts;
}

export interface CreateBootstrapSessionOptions {
  spaceId: string;
  capabilityRequest: ComposedManifestRequest;
  rawAbilities?: Record<string, string[]>;
}

/**
 * Node.js implementation of IUserAuthorization.
 *
 * Supports multiple sign strategies for different use cases:
 * - auto-sign: Automatically approve all sign requests (trusted backends)
 * - auto-reject: Reject all sign requests (read-only mode)
 * - callback: Delegate to a custom callback function (CLI prompts)
 * - event-emitter: Emit sign requests as events (async workflows)
 *
 * @example
 * ```typescript
 * // Auto-sign for backend services
 * const auth = new NodeUserAuthorization({
 *   signer: new PrivateKeySigner(process.env.PRIVATE_KEY),
 *   signStrategy: { type: 'auto-sign' },
 *   domain: 'api.myapp.com',
 * });
 *
 * // Callback for CLI prompts
 * const auth = new NodeUserAuthorization({
 *   signer,
 *   signStrategy: {
 *     type: 'callback',
 *     handler: async (req) => {
 *       const approved = await promptUser(`Sign for ${req.address}?`);
 *       return { approved };
 *     }
 *   },
 *   domain: 'cli.myapp.com',
 * });
 * ```
 */
export class NodeUserAuthorization implements IUserAuthorization {
  private readonly signer: ISigner;
  private readonly signStrategy: SignStrategy;
  private readonly sessionStorage: ISessionStorage;
  private readonly domain: string;
  private readonly uri: string;
  private readonly statement?: string;
  private readonly spacePrefix: string;
  private readonly defaultActions?: Record<string, Record<string, string[]>>;
  private readonly genericAppHost: string | null;
  /** The generated request, while sign-in is using the generic manifest. */
  private genericRequest?: { request: ComposedManifestRequest; manifest: Manifest };
  private readonly sessionExpirationMs: number;
  private readonly autoCreateSpace: boolean;
  private readonly spaceCreationHandler?: ISpaceCreationHandler;
  private tinycloudHosts?: string[];
  private registryNoEntryHosts: readonly string[];
  private readonly tinycloudRegistryUrl?: string | null;
  private readonly tinycloudFallbackHosts?: string[] | null;
  /** The API origin a biometrics grant's `invokeUrl` must be on. */
  readonly biometricsInvokeOrigin: string;
  private readonly newUserHost?: string | null;
  private readonly registryChainId?: number;
  private readonly registrySequenceStore: RegistrySequenceStore;
  private readonly registryCacheStore: RegistryCacheStore;
  private readonly registryVerdictCache?: RegistryVerdictCache;
  private readonly onNodeNotFound?: OnNodeNotFound;
  private readonly onRegistryFallback?: (reason: string, code?: RegistryFallbackReason) => void;
  /** Verdict from the last `fail-closed` host resolution, reused by {@link assertMayCreateSpace}. */
  private registryVerdict?: RegistryVerdict;
  private readonly autoDiscoverLocalNode?: boolean;
  private readonly localNodeUrl?: string;
  private readonly localLinkName?: string;
  private readonly expectedNodeDid?: string;
  private readonly localNodeIdentityStore?: LocalNodeIdentityStore;
  private readonly onChainResolver?: ResolveOwnerHostsOptions["onChainResolver"];
  private _activeNodeInfo: ActiveNodeInfo | null = null;
  private _verifiedLanByNodeDid?: Map<string, { url: string; remoteUrl: string; latencyMs: number }>;
  private _lastLocalDiscovery?: { url: string; nodeDid: string; transport: NodeTransportKind };
  private readonly enablePublicSpace: boolean;
  private readonly replication?: Pick<ReplicationOptions, "enabled" | "prefixes" | "allowSecrets" | "syncScope">;
  private readonly additionalRawAbilities?: Record<string, string[]>;
  private readonly establishReplicaStamp?: NodeUserAuthorizationConfig["establishReplicaStamp"];
  private readonly nonce?: string;
  private readonly siweConfig?: SiweConfig;
  private readonly wasm: IWasmBindings;
  /**
   * Stored manifest, if one was provided at construction time. Used by
   * {@link signIn} to derive the session's granted capabilities instead
   * of falling back to {@link defaultActions}.
   */
  private _manifest?: Manifest | Manifest[];
  private _capabilityRequest?: ComposedManifestRequest;
  /** The owner `{owner}` in manifest paths resolves to: `did:pkh:eip155:<chain>:<EIP-55 address>`, bound once the signer's address and chain are known. */
  private _manifestOwnerDid?: string;
  /** The owner the cached request was composed for, when a manifest path holds `{owner}`. */
  private _capabilityRequestOwner?: string;
  private readonly includeAccountRegistryPermissions: boolean;
  private readonly includeImplicitCapabilitiesRead: boolean;
  private readonly requireExistingAccount: boolean;
  private readonly allowHostedOwnerProof: boolean;
  /** The proof the active session stands on, once a read proved it. */
  private _hostedOwnerProof?: HostedOwnerProof;
  /** The sign-in in flight. Kept apart so a second sign-in never strips or reuses the active session's proof. */
  private _pendingHostedOwnerProof?: HostedOwnerProof;
  /** How the sign-in in flight failed its proof, recorded by the proof that failed and only while it was still the pending one. */
  private _failedHostedOwnerProof?: { delegateMayHaveLanded: boolean };

  private sessionManager: ISessionManager;
  private activeSessionKeyId = "default";
  private preparedSessionCounter = 0;
  /** Incremented by resetSession; a sign-in started earlier publishes nothing. */
  private sessionGeneration = 0;
  /**
   * Sign-in saves run one at a time, in order, each together with its own
   * cancellation cleanup, so no later write can land between the two.
   */
  private persistenceQueue: Promise<void> = Promise.resolve();
  private readonly pendingPersistence = new Set<PersistedSessionData>();
  private extensions: Extension[] = [];
  private _session?: ClientSession;
  private _tinyCloudSession?: TinyCloudSession;
  /** The biometrics grant from the OpenKey sign-in, bound to the session object it arrived with. In memory only. */
  private _biometricsGrant?: { grant: BiometricsGrant; session: TinyCloudSession };
  private _address?: string;
  private _chainId?: number;
  private _nodeFeatures: string[] = [];
  private _nodeFeaturesKnown = false;
  /** The host whose `/info` this sign-in already read before it built the request; the read after the session is then skipped. */
  private _signInNodeInfoHost: string | undefined;
  /**
   * `nodeId` from the `GET /info` performed during sign-in/restore, tagged with
   * the host it came from. Callers that need the node DID (encryption-network
   * admin invocations) reuse this instead of re-fetching `/info`.
   */
  private _nodeInfoIdentity?: { host: string; nodeId: string };
  private readonly sessionHosts: SessionHosts;
  private _lastActivationSkippedSpaceIds: string[] = [];
  /**
   * Spaces the sign-in activation reported hosted. Only the first POST of a
   * delegation lists them: the node answers a repeat with empty lists.
   */
  private _lastActivationActivatedSpaceIds: string[] = [];
  /** See {@link spaceHosting}. Written only from node answers. */
  private _spaceHosting: SpaceHosting = "unknown";

  constructor(config: NodeUserAuthorizationConfig) {
    this.wasm = config.wasmBindings;

    this.signer = config.signer;
    this.signStrategy = config.signStrategy ?? defaultSignStrategy;
    this.sessionStorage = config.sessionStorage ?? new MemorySessionStorage();
    this.domain = config.domain;
    this.uri = config.uri ?? `https://${config.domain}`;
    this.statement = config.statement;
    this.spacePrefix = config.spacePrefix ?? "default";
    this.defaultActions = config.defaultActions;
    this.sessionExpirationMs = config.sessionExpirationMs ?? EXPIRY.SESSION_MS;
    this.autoCreateSpace = config.autoCreateSpace ?? false;
    this.spaceCreationHandler = config.spaceCreationHandler;
    this.tinycloudHosts = config.tinycloudHosts;
    this.registryNoEntryHosts = config.registryNoEntryHosts ?? config.tinycloudHosts ?? [];
    this.tinycloudRegistryUrl = config.tinycloudRegistryUrl;
    this.biometricsInvokeOrigin = openKeyBiometricsInvokeOrigin(config.openKeyHost);
    this.sessionHosts = config.sessionHosts ?? new SessionHosts();
    this.sessionHosts.onAdd = () => this.saveSessionHosts();
    this.tinycloudFallbackHosts = config.tinycloudFallbackHosts;
    this.newUserHost = config.newUserHost;
    this.registryChainId = config.registryChainId;
    this.registrySequenceStore =
      config.registrySequenceStore ?? createInMemoryRegistrySequenceStore();
    this.registryCacheStore = config.registryCacheStore ?? createInMemoryRegistryCacheStore();
    this.registryVerdictCache = config.registryVerdictCache;
    this.onNodeNotFound = config.onNodeNotFound;
    this.onRegistryFallback = config.onRegistryFallback;
    this.autoDiscoverLocalNode = config.autoDiscoverLocalNode;
    this.localNodeUrl = config.localNodeUrl;
    this.localLinkName = config.localLinkName;
    this.expectedNodeDid = config.expectedNodeDid;
    this.localNodeIdentityStore = config.localNodeIdentityStore;
    this.onChainResolver = config.onChainResolver;
    this.enablePublicSpace = config.enablePublicSpace ?? true;
    this.nonce = config.nonce;
    this.siweConfig = config.siweConfig;
    this.genericAppHost = config.genericAppHost === undefined
      ? config.siweConfig?.domain ?? config.domain ?? null
      : config.genericAppHost;
    this.includeAccountRegistryPermissions =
      config.includeAccountRegistryPermissions ?? true;
    this.includeImplicitCapabilitiesRead = config.includeImplicitCapabilitiesRead !== false;
    this.requireExistingAccount = config.requireExistingAccount === true;
    this.allowHostedOwnerProof = config.allowHostedOwnerProof === true;
    this.replication =
      config.replication?.enabled === true ? config.replication : undefined;
    this.establishReplicaStamp = config.establishReplicaStamp;
    this.additionalRawAbilities = config.additionalRawAbilities;
    this._manifest = config.manifest;
    this._capabilityRequest = config.capabilityRequest;

    // Reuse the caller's manager when authorization is owned by a higher-level
    // client so both layers address the same session keys.
    this.sessionManager = config.sessionManager ?? this.wasm.createSessionManager();
  }

  /**
   * Return the manifest currently driving sign-in behavior, or
   * `undefined` if none is set. Used by TinyCloudWeb/TinyCloudNode
   * internals to surface the manifest for requestPermissions flows
   * without forcing the caller to track it separately.
   */
  get manifest(): Manifest | Manifest[] | undefined {
    return this._manifest;
  }

  get capabilityRequest(): ComposedManifestRequest | undefined {
    return this.getCapabilityRequest();
  }

  /**
   * The manifests a sign-in checks for caveats before any signer call. A template whose owner
   * is not bound yet is checked as published: resolving the token adds no caveats.
   * @internal
   */
  get manifestsForCaveatRefusal(): readonly Manifest[] | undefined {
    if (this._capabilityRequest === undefined && this._manifest !== undefined && this._manifestOwnerDid === undefined) {
      const manifests = Array.isArray(this._manifest) ? this._manifest : [this._manifest];
      if (manifests.some(manifestUsesOwnerPlaceholder)) return manifests;
    }
    return this.getCapabilityRequest()?.manifests;
  }

  get hosts(): string[] {
    return this.tinycloudHosts ? [...this.tinycloudHosts] : [];
  }

  get activeNodeInfo(): ActiveNodeInfo | null {
    return this._activeNodeInfo ?? null;
  }

  private get verifiedLanByNodeDid(): Map<string, { url: string; remoteUrl: string; latencyMs: number }> {
    return (this._verifiedLanByNodeDid ??= new Map());
  }

  /** Drop a verified LAN HTTPS shortcut if a mid-session request fails against it. */
  evictVerifiedLanShortcut(url: string): void {
    for (const [nodeDid, entry] of this.verifiedLanByNodeDid.entries()) {
      if (entry.url === url) {
        this.verifiedLanByNodeDid.delete(nodeDid);
        if (this._activeNodeInfo?.url === url) {
          this._activeNodeInfo = {
            url: entry.remoteUrl,
            nodeDid,
            transport: classifyNodeTransport(entry.remoteUrl),
          };
        }
      }
    }
  }

  /** Record a live verified destination observed by resource routing. */
  recordVerifiedDestination(target: ResourceDestination, latencyMs?: number): void {
    if (!this._activeNodeInfo || this._activeNodeInfo.url === target.url || this._activeNodeInfo.latencyMs === undefined) {
      this._activeNodeInfo = {
        url: target.url,
        ...(target.nodeDid ? { nodeDid: target.nodeDid } : {}),
        transport: classifyNodeTransport(target.url),
        ...(latencyMs !== undefined ? { latencyMs: Math.round(latencyMs) } : {}),
      };
    }
  }

  /**
   * Install or replace the stored manifest. Takes effect on the next
   * `signIn()` call — the current session (if any) is not touched.
   */
  setManifest(manifest: Manifest | Manifest[] | undefined): void {
    this._manifest = manifest;
    this._capabilityRequest = undefined;
    this._capabilityRequestOwner = undefined;
  }

  setCapabilityRequest(request: ComposedManifestRequest | undefined): void {
    this._capabilityRequest = request;
  }

  /**
   * The current active session (web-core compatible).
   */
  get session(): ClientSession | undefined {
    return this._session;
  }

  /**
   * The current TinyCloud session with full delegation data.
   * Includes spaceId, delegationHeader, and delegationCid.
   */
  get tinyCloudSession(): TinyCloudSession | undefined {
    return this._tinyCloudSession;
  }

  /**
   * The voiceprint biometrics grant OpenKey issued with the current sign-in,
   * if the manifest asked for one and the user granted it. Undefined after
   * sign-out, after another sign-in, or after a restore (it is not persisted).
   */
  get biometricsGrant(): BiometricsGrant | undefined {
    const held = this._biometricsGrant;
    return held !== undefined && held.session === this._tinyCloudSession ? held.grant : undefined;
  }

  /**
   * Rehydrate the auth-layer session from previously-persisted delegation
   * data. Used by {@link TinyCloudNode.restoreSession} so that downstream
   * surfaces that read from `tinyCloudSession` (notably
   * `grantRuntimePermissions`, which extracts the SIWE expiry from it) work
   * without re-running the full sign-in flow.
   *
   * Caller must supply the same fields that `signIn` would have written —
   * `siwe` is the load-bearing one because `extractSiweExpiration` returns
   * undefined for missing SIWEs and the SDK then treats the session as
   * expired-at-epoch-zero.
   *
   * @param hosts - Persisted host hints for genuine no-entry onboarding.
   *   Current signed registry membership always takes precedence.
   */
  setRestoredTinyCloudSession(
    session: TinyCloudSession,
    hosts?: string[],
  ): void {
    const address = canonicalizeAddress(session.address);
    this._tinyCloudSession = { ...session, address };
    this._address = address;
    this._chainId = session.chainId;
    this.bindManifestOwner(address, session.chainId);
    // Don't overwrite an explicitly-configured host (e.g. local dev) with a
    // possibly-stale persisted value: only adopt persisted hosts when none
    // are already set.
    if (
      (!this.tinycloudHosts || this.tinycloudHosts.length === 0) &&
      hosts &&
      hosts.length > 0
    ) {
      this.tinycloudHosts = [...hosts];
    }
    if (!this._activeNodeInfo && this.tinycloudHosts && this.tinycloudHosts.length > 0) {
      this._activeNodeInfo = {
        url: this.tinycloudHosts[0]!,
        transport: classifyNodeTransport(this.tinycloudHosts[0]!),
      };
    }
  }

  /**
   * @internal End the session: adopt a fresh session manager whose active key
   * is `sessionKeyId`, and return to the constructed state.
   */
  resetSession(sessionManager: ISessionManager, sessionKeyId: string, hosts?: string[]): void {
    this.sessionGeneration++;
    this.installRestoredSession(sessionManager, undefined, hosts);
    this.activeSessionKeyId = sessionKeyId;
  }

  /** Throws when the session was reset (signed out) after `generation` was read. */
  private assertSignInCurrent(generation: number): void {
    if (generation !== this.sessionGeneration) {
      throw new Error("Sign-in was cancelled by sign-out.");
    }
  }

  /** Runs `task` after every earlier queued persistence task has settled. */
  private enqueuePersistence(task: () => Promise<void>): Promise<void> {
    const run = this.persistenceQueue.then(task);
    this.persistenceQueue = run.catch(() => undefined);
    return run;
  }

  private persistSession(address: string, data: PersistedSessionData, generation: number): Promise<void> {
    this.assertSignInCurrent(generation);
    this.pendingPersistence.add(data);
    return this.enqueuePersistence(async () => {
      this.assertSignInCurrent(generation);
      let failure: { error: unknown } | undefined;
      try {
        await this.sessionStorage.save(address, data);
      } catch (error) {
        failure = { error };
      }
      if (generation !== this.sessionGeneration) {
        await clearPersistedSessionIfOwn(this.sessionStorage, address, data.signature);
        this.assertSignInCurrent(generation);
      }
      if (failure) throw failure.error;
    }).finally(() => { this.pendingPersistence.delete(data); });
  }

  /**
   * Add the current session's hosts to its saved session, if that is this
   * session. Best effort: a failed save leaves the hosts in memory for this
   * sign-out.
   */
  private saveSessionHosts(): void {
    const address = this._address;
    const signature = this._tinyCloudSession?.signature;
    if (address === undefined || signature === undefined) return;
    const generation = this.sessionGeneration;
    void this.enqueuePersistence(async () => {
      if (generation !== this.sessionGeneration) return;
      const stored = await this.sessionStorage.load(address);
      if (stored?.signature !== signature) return;
      const activatedHosts = [...new Set([...stored.activatedHosts ?? [], ...this.sessionHosts.list()])];
      if (activatedHosts.length === stored.activatedHosts?.length) return;
      await this.sessionStorage.save(address, { ...stored, activatedHosts });
      // A sign-out that started meanwhile already cleared the record; don't leave it restored.
      if (generation !== this.sessionGeneration) await clearPersistedSessionIfOwn(this.sessionStorage, address, signature);
    }).catch(() => undefined);
  }

  /**
   * @internal The registry's current nodes for every space the session's
   * ReCap names, and the encryption node when it names an encryption network,
   * from the record this sign-in or restore resolved. Empty when the account
   * is not registered or the record was not resolved.
   */
  registeredSessionHosts(): { url: string; nodeDid: string }[] {
    if (!this._tinyCloudSession) return [];
    const { spaces, encryption } = this.registeredSessionTargetGroups(this._tinyCloudSession);
    const targets = new Map<string, { url: string; nodeDid: string }>();
    for (const { url, nodeDid } of [...spaces.flatMap(({ hosts }) => hosts), ...(encryption ? [encryption] : [])]) {
      targets.set(url, { url, nodeDid });
    }
    return [...targets.values()];
  }

  /**
   * The registry nodes {@link ensureSpaceExists} activates `session` on, grouped by what each group must cover: one
   * group per space the session's ReCap names (its hosts are redundant for that space), and the encryption node when
   * the ReCap names an encryption network. A target on a verified LAN shortcut carries its `lanUrl` and `remoteUrl`.
   */
  private registeredSessionTargetGroups(session: TinyCloudSession): {
    spaces: Array<{ space: string; hosts: RegisteredSessionTarget[] }>;
    encryption?: RegisteredSessionTarget;
  } {
    const spaces: Array<{ space: string; hosts: RegisteredSessionTarget[] }> = [];
    if (this.registryVerdict?.status !== "registered" || !this.registryVerdict.record) return { spaces };
    const record = this.registryVerdict.record;
    const resources = Object.keys(extractRecapAttenuations(session.siwe ?? ""));
    const target = (node: { did: string; url: string }, origin: (url: string) => string = (url) => url): RegisteredSessionTarget => {
      const lanShortcut = this.verifiedLanByNodeDid.get(node.did);
      return lanShortcut?.remoteUrl === node.url
        ? { url: origin(lanShortcut.url), nodeDid: node.did, lanUrl: lanShortcut.url, remoteUrl: origin(node.url) }
        : { url: origin(node.url), nodeDid: node.did };
    };
    for (const space of record.spaces) {
      if (!resources.some((resource) => sameSpace(resource.split("/")[0], space.space))) continue;
      spaces.push({
        space: space.space,
        hosts: space.nodes.map((membership) => target(record.nodes.find((candidate) => candidate.did === membership.did)!)),
      });
    }
    if (record.encryptionNode && resources.some((resource) => resource.startsWith("urn:tinycloud:encryption:"))) {
      const node = record.nodes.find((candidate) => candidate.did === record.encryptionNode)!;
      // Encryption traffic uses the node's TEE-terminated origin (TC-2923), like TinyCloudNode routing.
      return { spaces, encryption: target(node, endToEndNodeHost) };
    }
    return { spaces };
  }

  /** @internal Atomically adopt the state staged by TinyCloudNode.restoreSession. */
  installRestoredSession(
    sessionManager: ISessionManager,
    session: TinyCloudSession | undefined,
    hosts?: string[],
    nodeFeatures?: string[],
  ): void {
    this.sessionManager = sessionManager;
    this._nodeFeatures = nodeFeatures === undefined ? [] : [...nodeFeatures];
    this._nodeFeaturesKnown = nodeFeatures !== undefined;
    this._nodeInfoIdentity = undefined;
    // Restore is a complete session replacement, not an additive update. In
    // particular, a second restore may target a different host and must not
    // retain skip decisions from the previous activation.
    this.tinycloudHosts = hosts && hosts.length > 0 ? [...hosts] : undefined;
    this.verifiedLanByNodeDid.clear();
    this._lastLocalDiscovery = undefined;
    this._activeNodeInfo = hosts && hosts.length > 0
      ? { url: hosts[0]!, transport: classifyNodeTransport(hosts[0]!) }
      : null;
    this.registryVerdict = undefined;
    this._lastActivationSkippedSpaceIds = [];
    this._lastActivationActivatedSpaceIds = [];
    this._spaceHosting = "unknown";
    this._hostedOwnerProof = undefined;
    this._pendingHostedOwnerProof = undefined;
    this._failedHostedOwnerProof = undefined;
    if (!session) {
      this._session = undefined;
      this._tinyCloudSession = undefined;
      this._address = undefined;
      this._chainId = undefined;
      return;
    }
    this._tinyCloudSession = { ...session };
    this._address = session.address;
    this._chainId = session.chainId;
    this.bindManifestOwner(session.address, session.chainId);
    this._session = {
      address: session.address,
      walletAddress: session.address,
      chainId: session.chainId,
      sessionKey: session.sessionKey,
      siwe: session.siwe,
      signature: session.signature,
    };
  }

  /** Refresh the primary space's registry destinations, including after restore. */
  async ensureTinyCloudHosts(assertCurrent?: () => void): Promise<void> {
    if (this._address === undefined || this._chainId === undefined) {
      throw new Error("Cannot resolve TinyCloud hosts: sign in or restore a session first.");
    }
    await this.resolveTinyCloudHostsForSignIn(this._address, this._chainId, this._tinyCloudSession?.spaceId, assertCurrent);
  }

  /**
   * The owner of a not-yet-registered account (TC-4082): the pinned default node, after the explicit sign-in and one
   * `/delegate`, and a single read the request already holds. `pending` until that read answers, `proven` after.
   */
  get hostedOwnerProof(): Readonly<HostedOwnerProof> | undefined {
    return this._pendingHostedOwnerProof ?? this.activeHostedOwnerProof();
  }

  /** True once the current sign-in's proof was refused or could not be checked: the session is discarded; whether a node is asked to retire it follows {@link hostedOwnerDelegateMayHaveLanded}. */
  get hostedOwnerProofFailed(): boolean {
    return this._failedHostedOwnerProof !== undefined;
  }

  /** The failed proof's `/delegate` was accepted, or its outcome is unknown (5xx, transport error, timeout). False when nothing was sent or the node refused it. */
  get hostedOwnerDelegateMayHaveLanded(): boolean {
    return this._failedHostedOwnerProof?.delegateMayHaveLanded === true;
  }

  /**
   * The read answered positively: from now on routing to the proven space uses the pinned host. Only the proof that read
   * belonged to is promoted; false when a newer sign-in has replaced it meanwhile.
   */
  markHostedOwnerProven(proof: Readonly<HostedOwnerProof>): boolean {
    if (this._pendingHostedOwnerProof !== proof) return false;
    this._hostedOwnerProof = { ...proof, status: "proven" };
    this._pendingHostedOwnerProof = undefined;
    return true;
  }

  /**
   * The proof was refused or could not be read. Nothing it started may be used. `delegateMayHaveLanded` says whether
   * its `/delegate` may be held by the node (accepted, or sent with an unknown outcome), which a cleanup then retires.
   * A proof a newer sign-in has replaced is left alone: neither the failure nor its outcome is recorded.
   */
  failHostedOwnerProof(proof: Readonly<HostedOwnerProof>, delegateMayHaveLanded: boolean): void {
    if (this._pendingHostedOwnerProof !== proof) return;
    this._pendingHostedOwnerProof = undefined;
    this._failedHostedOwnerProof = { delegateMayHaveLanded };
  }

  /** A sign-in that ended before its read (a cancelled wallet, an abandoned prepared request) leaves nothing behind. */
  discardPendingHostedOwnerProof(): void {
    this._pendingHostedOwnerProof = undefined;
  }

  /**
   * A restored session whose owner the registry just authoritatively said has no record: the one pinned host and the
   * session's own primary `applications` space, which a read may now confirm. Undefined for anything else.
   */
  restoredHostedOwnerCandidate(): { host: string; spaceId: string; session: TinyCloudSession } | undefined {
    const session = this._tinyCloudSession;
    const verdict = this.registryVerdict;
    if (!this.allowHostedOwnerProof || !this.requireExistingAccount || this.activeHostedOwnerProof() || !session ||
      verdict?.status !== "unregistered" || verdict.offline) return undefined;
    // Only the session's own primary space: owned by the session's address, on its chain. No other space is read.
    const owned = /^tinycloud:pkh:eip155:(\d+):(0x[0-9a-fA-F]{40}):[^/]+$/.exec(session.spaceId);
    if (!owned || Number(owned[1]) !== session.chainId || owned[2]!.toLowerCase() !== session.address.toLowerCase()) return undefined;
    const spaceId = session.spaceId;
    return { host: DEFAULT_TINYCLOUD_FALLBACK_HOST, spaceId, session };
  }

  /** Whether a read made for the candidate still belongs to the current session: a newer sign-in has no part in its answer. */
  private isRestoredCandidateCurrent(candidate: { session: TinyCloudSession }): boolean {
    return this._tinyCloudSession?.delegationCid === candidate.session.delegationCid
      && this._tinyCloudSession?.signature === candidate.session.signature;
  }

  /** A read has just confirmed the candidate: the proof now stands for this restored session only. */
  adoptRestoredHostedOwnerProof(candidate: { host: string; spaceId: string; session: TinyCloudSession }): void {
    const session = this._tinyCloudSession;
    if (!session || !this.isRestoredCandidateCurrent(candidate)) return;
    this._hostedOwnerProof = {
      host: candidate.host, spaceId: candidate.spaceId, delegationCid: session.delegationCid, status: "proven",
    };
  }

  /**
   * A restored session the strict read refused is no longer kept in storage. Only the record of that exact session goes:
   * `clearPersistedSessionIfOwn` compares the stored record's signature with the refused session's, so a newer sign-in's
   * record (persisted before that session becomes current, under another signature) is never removed.
   */
  async discardRefusedRestoredSession(candidate: { session: TinyCloudSession }): Promise<void> {
    await clearPersistedSessionIfOwn(this.sessionStorage, candidate.session.address, candidate.session.signature);
  }

  /**
   * Before anything is signed: whether an owner the registry authoritatively says has no record may go on, and where.
   * Only the pinned default node, only for a request that is exactly the owner's own `applications` space with a read
   * it already holds and no way to host or create anything. Anything else keeps the refusal.
   */
  private async beginHostedOwnerProof(address: string, chainId: number): Promise<ResourceDestination | undefined> {
    this._pendingHostedOwnerProof = undefined;
    const verdict = this.registryVerdict;
    if (!this.allowHostedOwnerProof || !this.requireExistingAccount || verdict?.status !== "unregistered" || verdict.offline) return undefined;
    const plan = this.resolveSignInCapabilities(address, chainId);
    const spaceId = makePkhSpaceId(address, chainId, "applications");
    const { assessHostedOwnerRecap, hostedOwnerPlanOperations } = await import("../space-hosting.js");
    if (pkhSpaceIdentity(plan.spaceId) !== pkhSpaceIdentity(spaceId) ||
      assessHostedOwnerRecap(hostedOwnerPlanOperations(plan), spaceId) === undefined) return undefined;
    this._pendingHostedOwnerProof = { host: DEFAULT_TINYCLOUD_FALLBACK_HOST, spaceId, status: "pending" };
    return { url: DEFAULT_TINYCLOUD_FALLBACK_HOST };
  }

  /** The proof of the active session: proven, and for that session's delegation only. */
  activeHostedOwnerProof(): HostedOwnerProof | undefined {
    const proof = this._hostedOwnerProof;
    return proof && proof.delegationCid === this._tinyCloudSession?.delegationCid ? proof : undefined;
  }

  /** The pinned node for a resource the proof covers: the proven space itself, to read or write, never to host. */
  private provenDestinations(resource: string, access: ResourceAccess): ResourceDestination[] | undefined {
    const proof = this.activeHostedOwnerProof();
    if (proof?.status !== "proven" || (access !== "read" && access !== "write")) return undefined;
    const inSpace = pkhSpaceIdentity(resource) === pkhSpaceIdentity(proof.spaceId) ||
      pkhSpaceIdentity(resource).startsWith(`${pkhSpaceIdentity(proof.spaceId)}/`);
    return inSpace ? [{ url: proof.host }] : undefined;
  }

  private async resolveTinyCloudHostsForSignIn(
    address: string,
    chainId: number,
    restoredSpaceId?: string,
    assertCurrent?: () => void,
    mayProveHostedOwner = false,
  ): Promise<void> {
    assertCurrent?.();
    if (mayProveHostedOwner) {
      this._failedHostedOwnerProof = undefined;
      this._pendingHostedOwnerProof = undefined;
    }
    const spaceId = restoredSpaceId ?? this.resolveSignInCapabilities(address, chainId).spaceId;
    let destinations: ResourceDestination[];
    try {
      destinations = await this.resolveResourceDestinations(spaceId, "read", undefined, undefined, mayProveHostedOwner);
    } catch (error) {
      const pinned = mayProveHostedOwner && error instanceof AccountSetupRequiredError
        ? await this.beginHostedOwnerProof(address, chainId)
        : undefined;
      if (!pinned) throw error;
      destinations = [pinned];
    }
    if (this.requireExistingAccount && this.registryVerdict?.status === "unregistered" && this._pendingHostedOwnerProof === undefined &&
      !(this.activeHostedOwnerProof() && !mayProveHostedOwner)) {
      throw new AccountSetupRequiredError();
    }
    const hasNodeDid = destinations.some((destination) => Boolean(destination.nodeDid));
    if (!hasNodeDid) {
      assertCurrent?.();
      this.tinycloudHosts = destinations.map(({ url }) => url);
      const primaryUrl = this.tinycloudHosts[0];
      if (primaryUrl) {
        const matchedLocal = this._lastLocalDiscovery?.url === primaryUrl ? this._lastLocalDiscovery : undefined;
        this._activeNodeInfo = {
          url: primaryUrl,
          ...(matchedLocal ? { nodeDid: matchedLocal.nodeDid } : {}),
          transport: matchedLocal?.transport ?? classifyNodeTransport(primaryUrl),
        };
      } else {
        this._activeNodeInfo = null;
      }
      return;
    }

    type ProbedCandidate = {
      url: string;
      nodeDid?: string;
      remoteUrl?: string;
      isDerivedLan: boolean;
      index: number;
    };
    const candidates: ProbedCandidate[] = [];
    for (let index = 0; index < destinations.length; index++) {
      const dest = destinations[index]!;
      if (dest.nodeDid) {
        for (const lanUrl of deriveLocalLinkCandidatesFromRemoteUrl(dest.url)) {
          candidates.push({
            url: lanUrl,
            nodeDid: dest.nodeDid,
            remoteUrl: dest.url,
            isDerivedLan: true,
            index,
          });
        }
      }
      candidates.push({
        url: dest.url,
        ...(dest.nodeDid ? { nodeDid: dest.nodeDid } : {}),
        isDerivedLan: false,
        index,
      });
    }

    const baseFetch = globalThis.fetch.bind(globalThis);
    const lanProbeFetch = localLinkProbeFetch(baseFetch);
    const results = await Promise.all(
      candidates.map(async (candidate) => {
        const started = performance.now();
        const probeFetch: FetchFunction = candidate.isDerivedLan ? lanProbeFetch : baseFetch;
        try {
          await verifyResourceDestination(
            { url: candidate.url, ...(candidate.nodeDid ? { nodeDid: candidate.nodeDid } : {}) },
            probeFetch,
          );
          return {
            ok: true as const,
            candidate,
            transport: classifyNodeTransport(candidate.url),
            latencyMs: Math.max(0, performance.now() - started),
          };
        } catch (error) {
          return {
            ok: false as const,
            candidate,
            error,
          };
        }
      }),
    );

    assertCurrent?.();

    const succeeded = results.filter((entry): entry is Extract<(typeof results)[number], { ok: true }> => entry.ok);
    if (succeeded.length === 0) {
      const registeredMismatch = results.find(
        (entry): entry is Extract<(typeof results)[number], { ok: false }> =>
          !entry.ok && !entry.candidate.isDerivedLan && entry.error instanceof NodeIdentityMismatchError,
      );
      if (registeredMismatch) {
        throw registeredMismatch.error;
      }
      const subject = registryOwnerSubjectV1(address, this.registryChainId ?? chainId);
      const firstFailure = results.find(
        (entry): entry is Extract<(typeof results)[number], { ok: false }> => !entry.ok && !entry.candidate.isDerivedLan,
      )?.error;
      throw new NodeUnreachableError(
        subject,
        destinations.map((d) => d.url),
        this.registryVerdict,
        firstFailure,
      );
    }

    const secureOrigin = (globalThis as { location?: { protocol?: string } }).location?.protocol === "https:";
    const byIdentity = new Map<string, (typeof succeeded)[number]>();
    for (const entry of succeeded) {
      const key = entry.candidate.nodeDid ? `did:${entry.candidate.nodeDid}` : `url:${entry.candidate.url}`;
      const existing = byIdentity.get(key);
      if (!existing) {
        byIdentity.set(key, entry);
        continue;
      }
      const entryScore = entry.transport === "lan-https" ? 4 : entry.transport === "loopback" ? (secureOrigin ? 0 : 3) : entry.transport === "remote-https" ? 2 : 1;
      const existingScore = existing.transport === "lan-https" ? 4 : existing.transport === "loopback" ? (secureOrigin ? 0 : 3) : existing.transport === "remote-https" ? 2 : 1;
      if (entryScore > existingScore || (entryScore === existingScore && entry.latencyMs + 5 < existing.latencyMs)) {
        byIdentity.set(key, entry);
      }
    }

    this.verifiedLanByNodeDid.clear();
    for (const entry of byIdentity.values()) {
      if (entry.candidate.isDerivedLan && entry.candidate.nodeDid && entry.candidate.remoteUrl) {
        this.verifiedLanByNodeDid.set(entry.candidate.nodeDid, {
          url: entry.candidate.url,
          remoteUrl: entry.candidate.remoteUrl,
          latencyMs: entry.latencyMs,
        });
      }
    }

    const ranked = Array.from(byIdentity.values()).sort((a, b) => {
      if (secureOrigin) {
        const aSecure = a.transport !== "loopback" ? 0 : 1;
        const bSecure = b.transport !== "loopback" ? 0 : 1;
        if (aSecure !== bSecure) return aSecure - bSecure;
      }
      if (a.transport === "lan-https" && b.transport === "remote-https") return -1;
      if (a.transport === "remote-https" && b.transport === "lan-https") return 1;
      if (Math.abs(a.latencyMs - b.latencyMs) >= 5) {
        return a.latencyMs - b.latencyMs;
      }
      return a.candidate.index - b.candidate.index;
    });

    this.tinycloudHosts = ranked.map((entry) => entry.candidate.url);
    const primaryRanked = ranked[0]!;
    this._activeNodeInfo = {
      url: primaryRanked.candidate.url,
      ...(primaryRanked.candidate.nodeDid ? { nodeDid: primaryRanked.candidate.nodeDid } : {}),
      transport: primaryRanked.transport,
      latencyMs: Math.round(primaryRanked.latencyMs),
    };
  }

  /** Current registry routing; mutable restored hosts never supply no-entry authority. */
  async resolveResourceDestinations(resource: string, access: ResourceAccess, noEntryHosts: readonly string[] = this.registryNoEntryHosts, dataRead?: boolean, ignoreProof = false): Promise<RoutedDestination[]> {
    const owner = resource.startsWith("urn:tinycloud:encryption:")
      ? parseNetworkId(resource.split("/")[0]).ownerDid
      : parseSpaceUri(resource)?.owner ?? (() => {
        const key = /^tinycloud:key:(z[^:]+):[^/]+$/.exec(resource);
        return key ? `did:key:${key[1]}` : undefined;
      })();
    if (!owner) throw new Error(`Cannot determine registry owner for ${resource}`);
    const subject = owner.startsWith("did:pkh:") ? registryOwnerSubjectV1(owner.slice(owner.lastIndexOf(":") + 1), this.registryChainId) : owner;
    for (let attempt = 1; ; attempt++) {
      try {
        const resolved = await resolveRegistryResource(subject, resource, access, {
          registryUrl: this.tinycloudRegistryUrl,
          registryChainId: this.registryChainId,
          sequenceStore: this.registrySequenceStore,
          cacheStore: this.registryCacheStore,
          verdictCache: this.registryVerdictCache,
          dataRead,
          onRegistryFallback: this.onRegistryFallback,
          onChainResolver: this.onChainResolver,
        });
        this.registryVerdict = resolved.verdict;
        if (resolved.verdict.status === "unregistered") {
          if (this.requireExistingAccount) {
            // A sign-in in flight asks the registry afresh: the active session's proof says nothing about the new one.
            const proven = ignoreProof ? undefined : this.provenDestinations(resource, access);
            if (proven) return proven;
            throw new AccountSetupRequiredError();
          }
          const explicitLocalConfigured = Boolean(this.localNodeUrl || this.localLinkName || this.expectedNodeDid);
          if (noEntryHosts.length === 0 && (this.autoDiscoverLocalNode ?? true)) {
            const local = await discoverLocalTinyCloudNode({
              localNodeUrl: this.localNodeUrl,
              localLinkName: this.localLinkName,
              expectedNodeDid: this.expectedNodeDid,
              identityStore: this.localNodeIdentityStore,
            });
            if (local) {
              this._lastLocalDiscovery = {
                url: local.url,
                nodeDid: local.nodeDid,
                transport: classifyNodeTransport(local.url),
              };
              warnRegistryDefaultNode(resolved.verdict, this.registryCacheStore, this.onRegistryFallback);
              return [{ url: local.url }];
            }
            if (explicitLocalConfigured) {
              const attempted: string[] = [];
              if (this.localNodeUrl) attempted.push(this.localNodeUrl);
              if (this.localLinkName) {
                attempted.push(`https://${this.localLinkName}${LOCAL_LINK_HOST_SUFFIX}`);
                attempted.push(`https://${this.localLinkName}${LOCAL_LINK_HOST_SUFFIX}:${DEFAULT_LOCAL_LINK_PORT}`);
              }
              throw new NodeUnreachableError(subject, attempted, resolved.verdict);
            }
          }
          const host = noEntryHosts[0] ?? this.newUserHost ??
            (this.tinycloudFallbackHosts === undefined ? "https://node.tinycloud.xyz" : this.tinycloudFallbackHosts?.[0]);
          if (!host || (this.newUserHost === null && noEntryHosts.length === 0)) throw new NodeNotFoundError(subject, resolved.verdict, { resource, access });
          const url = exactHttpOrigin(host, "new-user host");
          warnRegistryDefaultNode(resolved.verdict, this.registryCacheStore, this.onRegistryFallback);
          return [{ url }];
        }
        const destinations = resolved.hosts.flatMap((host) => host.urls.map((url) => {
          const lanShortcut = host.nodeDid ? this.verifiedLanByNodeDid.get(host.nodeDid) : undefined;
          const preferredUrl = lanShortcut?.remoteUrl === url ? lanShortcut.url : url;
          return { url: preferredUrl, nodeDid: host.nodeDid, ...(host.mode === "read-only" ? { readOnlyMember: true as const } : {}) };
        }));
        return destinations;
      } catch (error) {
        if (!(error instanceof NodeNotFoundError) && !(error instanceof RegistryUnavailableError)) throw error;
        if (!this.onNodeNotFound) throw error;
        const decision = await this.onNodeNotFound({ error, attempt });
        if (decision.action === "retry") continue;
        if (decision.action === "use-host" && error.verdict?.status === "unregistered") {
          const url = exactHttpOrigin(decision.host, "new-user host");
          warnRegistryDefaultNode(error.verdict, this.registryCacheStore, this.onRegistryFallback);
          return [{ url }];
        }
        throw error;
      }
    }
  }

  get registryRecordPresent(): boolean {
    return this.registryVerdict?.status === "registered";
  }

  /** @internal Gates optional setup only; every actual operation still resolves its route afresh. */
  allowsAutomaticSetup(resource: string): boolean {
    const verdict = this.registryVerdict;
    if (verdict === undefined) return true;
    if (verdict.status === "unregistered") return !this.requireExistingAccount;
    if (verdict.status !== "registered") return false;
    // A v1-only owner on the default node (TC-3168) gets 3.11's setup there; no other record-less verdict does.
    if (verdict.record === undefined) return verdict.legacy === "v1-default-node";
    if (resource.startsWith("urn:tinycloud:encryption:")) return verdict.record.encryptionNode !== null;
    const identity = pkhSpaceIdentity(resource);
    return verdict.record.spaces.some((space) =>
      pkhSpaceIdentity(space.space) === identity &&
      space.nodes.some((node) => node.mode === "read-write"));
  }

  /** Refresh membership before hosting; a saved no-entry verdict never authorizes a later creation. */
  async assertMayCreateSpace(spaceId = this._tinyCloudSession?.spaceId, host = this.primaryTinyCloudHost): Promise<void> {
    if (!spaceId) throw new Error("Must be signed in to create a space");
    const destinations = await this.resolveResourceDestinations(spaceId, "host");
    if (!destinations.some((destination) => destination.url === host)) {
      const subject = parseSpaceUri(spaceId)?.owner;
      if (!subject || !this.registryVerdict) throw new Error("Cannot resolve space owner");
      assertSpaceCreationAllowed(this.registryVerdict, host, spaceId);
    }
  }

  private requireTinyCloudHosts(): string[] {
    if (!this.tinycloudHosts || this.tinycloudHosts.length === 0) {
      throw new Error("TinyCloud hosts have not been resolved. Call signIn() first.");
    }
    return this.tinycloudHosts;
  }

  private get primaryTinyCloudHost(): string {
    return this.requireTinyCloudHosts()[0];
  }

  get nodeFeatures(): string[] {
    return this._nodeFeatures;
  }
  get nodeFeaturesKnown(): boolean {
    return this._nodeFeaturesKnown;
  }

  /** The read after the session, unless this sign-in already read the same host's `/info` before building its request. */
  private async refreshNodeInfoUnlessReadForSignIn(): Promise<void> {
    const readHost = this._signInNodeInfoHost;
    this._signInNodeInfoHost = undefined;
    if (readHost !== undefined && readHost === this.primaryTinyCloudHost) return;
    await this.refreshNodeInfo();
  }

  async refreshNodeInfo(): Promise<void> {
    const infoHost = this.primaryTinyCloudHost;
    const nodeInfo = await checkNodeInfo(infoHost, this.wasm.protocolVersion());
    this._nodeFeatures = nodeInfo.features;
    this._nodeFeaturesKnown = true;
    this._nodeInfoIdentity = nodeInfo.nodeId
      ? { host: infoHost, nodeId: nodeInfo.nodeId }
      : undefined;
  }

  /**
   * The node DID reported by `GET /info` for `host`, if the sign-in (or
   * restore) that populated it targeted that same host. Returns `undefined`
   * for any other host, and for nodes whose `/info` omits `nodeId`, so callers
   * fall back to fetching it themselves rather than using a foreign node's DID.
   */
  nodeIdForHost(host: string): string | undefined {
    return this._nodeInfoIdentity?.host === host
      ? this._nodeInfoIdentity.nodeId
      : undefined;
  }

  get lastActivationSkippedSpaceIds(): string[] {
    return [...this._lastActivationSkippedSpaceIds];
  }

  get lastActivationActivatedSpaceIds(): string[] {
    return [...this._lastActivationActivatedSpaceIds];
  }

  /**
   * The node's last answer for whether this session's primary space is hosted:
   * recorded from the sign-in activation, or by {@link noteSpaceHosting}.
   * `unknown` until one of them answers, and after a restore.
   */
  get spaceHosting(): SpaceHosting {
    return this._spaceHosting;
  }

  /** @internal Record the hosting probe's answer for the primary space. */
  noteSpaceHosting(hosting: SpaceHosting): void {
    this._spaceHosting = hosting;
  }

  /**
   * Compute the `abilities` map the WASM `prepareSession` call should
   * see at sign-in time.
   *
   * When a manifest is installed, we resolve it and union together:
   * - the app's own `resources` (what it needs at runtime)
   * - every `additionalDelegates[*].permissions` list (what it will
   *   re-delegate to other DIDs post sign-in)
   *
   * into the short-service / path / full-URN-actions shape the WASM
   * layer expects. This is the key invariant that lets
   * {@link TinyCloudNode.delegateTo} issue manifest-declared
   * delegations via the session key (no wallet prompt): the session's
   * own recap already covers every action those delegations need.
   *
   * Without a manifest or `capabilityRequest`, this returns `undefined`
   * when the caller set explicit {@link defaultActions}, and otherwise the
   * generic own-folder request ({@link genericAppManifest}).
   *
   * This is a pure function of `this._manifest`
   * — the manifest resolution performs no I/O and throws a
   * {@link ManifestValidationError} on structural problems (missing
   * id/name, unparseable expiry, etc), which will surface at sign-in
   * rather than being silently swallowed.
   *
   * @internal
   */
  private getCapabilityRequest(): ComposedManifestRequest | undefined {
    if (this._capabilityRequest !== undefined) {
      return this._capabilityRequest;
    }
    if (this._manifest === undefined) {
      if (this.defaultActions !== undefined) return undefined;
      const manifest = genericAppManifest(this.genericAppHost);
      // The generic folder never carries account rows.
      const request = composeManifestRequest([manifest], {
        includeAccountRegistryPermissions: false,
        includeImplicitCapabilitiesRead: this.includeImplicitCapabilitiesRead,
      });
      this.genericRequest = { request, manifest };
      this._capabilityRequest = request;
      return request;
    }
    const manifests = Array.isArray(this._manifest) ? this._manifest : [this._manifest];
    const usesOwner = manifests.some(manifestUsesOwnerPlaceholder);
    if (usesOwner && this._manifestOwnerDid === undefined) {
      throw new ManifestValidationError(
        `a manifest path holds ${MANIFEST_OWNER_PLACEHOLDER} and the signer's address is not known yet; sign in before reading the requested permissions`,
      );
    }
    const ownerDid = this._manifestOwnerDid;
    this._capabilityRequest = composeManifestRequest(
      ownerDid === undefined ? manifests : manifests.map((manifest) => resolveManifestOwner(manifest, ownerDid)),
      {
        includeAccountRegistryPermissions:
          this.includeAccountRegistryPermissions,
        includeImplicitCapabilitiesRead: this.includeImplicitCapabilitiesRead,
      }
    );
    MANIFEST_COMPOSED.add(this._capabilityRequest);
    this._capabilityRequestOwner = usesOwner ? ownerDid : undefined;
    return this._capabilityRequest;
  }

  /**
   * Binds `{owner}` in manifest paths to the signer. Does nothing for a manifest without the
   * token, so apps that use none see no change. A request composed for another owner is dropped.
   */
  private bindManifestOwner(address: string, chainId: number): void {
    if (this._manifest === undefined) return;
    const manifests = Array.isArray(this._manifest) ? this._manifest : [this._manifest];
    if (!manifests.some(manifestUsesOwnerPlaceholder)) return;
    const ownerDid = pkhDid(address, chainId);
    this._manifestOwnerDid = ownerDid;
    if (this._capabilityRequestOwner !== undefined && this._capabilityRequestOwner !== ownerDid) {
      this._capabilityRequest = undefined;
      this._capabilityRequestOwner = undefined;
    }
  }

  /** {@link bindManifestOwner} for a sign-in that has not read the signer yet (only reads it when a manifest uses the token). */
  private async bindManifestOwnerFromSigner(identity?: { readonly address: string; readonly chainId: number }): Promise<void> {
    if (this._manifest === undefined) return;
    const manifests = Array.isArray(this._manifest) ? this._manifest : [this._manifest];
    if (!manifests.some(manifestUsesOwnerPlaceholder)) return;
    this.bindManifestOwner(
      canonicalizeAddress(identity?.address ?? await this.signer.getAddress()),
      identity?.chainId ?? await this.signer.getChainId(),
    );
  }

  /**
   * One console line per sign-in that falls back to the generic manifest, and
   * once per process when that folder is the shared one for apps without a domain.
   */
  private warnIfGenericManifest(): void {
    const request = this.getCapabilityRequest();
    if (request !== undefined && request === this.genericRequest?.request) {
      console.warn(genericAppManifestWarning(this.genericRequest.manifest));
      if (this.genericRequest.manifest.app_id === GENERIC_APP_ID_WITHOUT_HOST) {
        warnOnceWithoutAppHost(GENERIC_APP_ID_WITHOUT_HOST);
      }
    }
  }

  private async refreshNamedKeyFeatureForSignIn(address: string, chainId: number): Promise<void> {
    this.bindManifestOwner(address, chainId);
    this._signInNodeInfoHost = undefined;
    const request = this.getCapabilityRequest();
    const siweDomain = this.siweConfig?.domain ?? this.domain;
    const hasNamedKeys = request?.manifests.some((manifest) =>
      manifest.keys?.length && appKeyHostBinding(siweDomain, manifest.keys_app_id ?? manifest.app_id))
      || request?.resources.some((entry) =>
        entry.service === ENCRYPTION_PERMISSION_SERVICE &&
        (entry.path.includes("/secrets/") || entry.path.endsWith(`/${BIOMETRICS_VOICEPRINT_KEY_PATH}`)))
      || Object.keys(this.additionalRawAbilities ?? {}).some((resource) =>
        resource.toLowerCase().startsWith("urn:tinycloud:encryption:") &&
        resource.endsWith(`/${BIOMETRICS_VOICEPRINT_KEY_PATH}`));
    if (hasNamedKeys) {
      await this.resolveTinyCloudHostsForSignIn(address, chainId);
      await this.refreshNodeInfo();
      this._signInNodeInfoHost = this.primaryTinyCloudHost;
    }
  }

  /** Manifest key paths that this sign-in cannot grant. */
  get unavailableKeyPaths(): string[] {
    const request = this.getCapabilityRequest();
    const siweDomain = this.siweConfig?.domain ?? this.domain;
    return (request?.manifests ?? []).flatMap((manifest) =>
      this._nodeFeatures.includes("encryption-named-keys-v1") &&
      appKeyHostBinding(siweDomain, manifest.keys_app_id ?? manifest.app_id)
        ? []
        : (manifest.keys ?? []).map((entry) => "path" in entry ? entry.path : entry.prefix),
    );
  }

  private primaryRequestedSpace(
    request: ComposedManifestRequest, fallback: readonly ResourceCapability[], address: string, chainId: number,
  ): string {
    // Registry permissions are signed companions, not a request to route the app
    // through account. Choose among the manifest's own requested spaces first.
    const requested = request.manifests.length === 0 ? []
      : composeManifestRequest(request.manifests, { includeAccountRegistryPermissions: false }).resources
        .filter(entry => entry.service !== ENCRYPTION_PERMISSION_SERVICE);
    const grantedSpaces = new Set(fallback.map(entry => pkhSpaceIdentity(this.resolveSpaceName(entry.space, address, chainId))));
    const candidates = requested.filter(entry => grantedSpaces.has(pkhSpaceIdentity(this.resolveSpaceName(entry.space, address, chainId))));
    return primaryManifestSpace((candidates.length ? candidates : fallback)
      .map(entry => ({ ...entry, space: this.resolveSpaceName(entry.space, address, chainId) })));
  }

  private resolveSpaceName(space: string, address: string, chainId: number): string {
    if (space.startsWith("tinycloud:")) {
      return space;
    }
    return makePkhSpaceId(address, chainId, space);
  }

  /**
   * The plain-session primary abilities: the caller's `defaultActions`
   * (empty on a restore without them) unless the primary space IS the
   * account space, where account-registry permissions merge into a private
   * clone so the caller's table is never mutated. Shared between
   * `resolveSignInCapabilities` and `signInPermissionInputs` so sign-in and
   * `replicationSignInEntries` can't disagree (§4.6).
   */
  private primaryActionsForSignIn(): AbilitiesMap {
    const defaultActions = this.defaultActions ?? {};
    const primaryActions =
      this.includeAccountRegistryPermissions && this.spacePrefix === ACCOUNT_REGISTRY_SPACE
        ? cloneAbilitiesMap(defaultActions)
        : defaultActions;
    if (this.includeAccountRegistryPermissions && this.spacePrefix === ACCOUNT_REGISTRY_SPACE) {
      const accountAbilities = resourceCapabilitiesToAbilitiesMap(
        ACCOUNT_MANIFEST_PERMISSIONS,
      );
      for (const [service, paths] of Object.entries(accountAbilities)) {
        const existingPaths = primaryActions[service] ?? (primaryActions[service] = {});
        for (const [path, actions] of Object.entries(paths)) {
          const existingActions = existingPaths[path] ?? (existingPaths[path] = []);
          for (const action of actions) {
            if (!existingActions.includes(action)) existingActions.push(action);
          }
        }
      }
    }
    return primaryActions;
  }
  /**
   * The abilities a `spacePrefix: "secrets"` plain session actually requests
   * for its primary space: the vault-secrets subtree only — the
   * `defaultActions` root `get` is REPLACED, not merged (sign-in installs
   * this map under the primary space id). Shared between
   * `resolveSignInCapabilities` and `signInPermissionInputs` so the
   * replication augmentation measures coverage against the effective
   * pre-replication request, never the uninstalled `primaryActions` (§4.1).
   */
  private secretsPrimaryAbilities(): AbilitiesMap {
    return {
      kv: {
        "vault/secrets/": [
          KV.GET,
          KV.PUT,
          KV.DEL,
          KV.LIST,
          KV.METADATA,
        ],
      },
    };
  }


  /**
   * The effective sign-in request as `PermissionEntry`s plus the resolved
   * primary space id — the inputs to the replication augmentation (§4.1).
   * `resolveSignInCapabilities` merges the augmented entries into its
   * abilities; `replicationSignInEntries()` returns them verbatim, so the
   * entries the SIWE recap carries and the restore check sees are the same.
   */
  private signInPermissionInputs(
    address: string,
    chainId: number,
  ): { entries: PermissionEntry[]; primarySpaceId: string } {
    this.bindManifestOwner(address, chainId);
    const request = this.getCapabilityRequest();
    if (request === undefined) {
      const primarySpaceId = makePkhSpaceId(address, chainId, this.spacePrefix);
      const effectivePrimary =
        this.spacePrefix === "secrets"
          ? this.secretsPrimaryAbilities()
          : this.primaryActionsForSignIn();
      const kvPaths = effectivePrimary["kv"] ?? {};
      return {
        primarySpaceId,
        entries: Object.entries(kvPaths).map(([path, actions]) => ({
          service: "tinycloud.kv",
          space: primarySpaceId,
          path,
          actions: [...actions],
        })),
      };
    }
    const spaceResources = request.resources.filter(
      (entry) => entry.service !== ENCRYPTION_PERMISSION_SERVICE,
    );
    const primarySpaceName = this.primaryRequestedSpace(request, spaceResources, address, chainId);
    const primarySpaceId = this.resolveSpaceName(
      primarySpaceName,
      address,
      chainId,
    );
    return {
      primarySpaceId,
      entries: spaceResources.map((entry) => ({
        service: entry.service,
        space: this.resolveSpaceName(entry.space, address, chainId),
        path: entry.path,
        actions: [...entry.actions],
      })),
    };
  }

  /**
   * Merge replication augmentation entries into a space's abilities map
   * without mutating shared tables (`defaultActions` may back the base map):
   * the primary entry in `spaceAbilities` is replaced with a copy whose `kv`
   * paths gain `get`/`sync`. Returns the merged map for `abilities`.
   */
  private mergeReplicationEntries(
    spaceAbilities: Record<string, AbilitiesMap>,
    primarySpaceId: string,
    abilities: AbilitiesMap,
    entries: PermissionEntry[],
  ): AbilitiesMap {
    // No augmentation → return the base map untouched; never fabricate a
    // spaceAbilities entry for a space the request doesn't name.
    if (entries.length === 0) {
      return abilities;
    }
    const base = spaceAbilities[primarySpaceId] ?? abilities;
    const kv: Record<string, string[]> = {};
    for (const [path, actions] of Object.entries(base["kv"] ?? {})) {
      kv[path] = [...actions];
    }
    for (const entry of entries) {
      const list = (kv[entry.path] ??= []);
      for (const action of entry.actions) {
        if (!list.includes(action)) list.push(action);
      }
    }
    const merged = { ...base, kv };
    spaceAbilities[primarySpaceId] = merged;
    return merged;
  }

  /**
   * The replication entries this authorization's sign-in request carries
   * for the signed-in or restored address (TC-858 §4.1/§4.6): the output of
   * the same augmentation `resolveSignInCapabilities` runs — one
   * `{tinycloud.kv, primarySpace, prefix, [get, sync]}` per configured
   * prefix that already has an unrestricted covering `get` and passes the
   * secrets opt-in gate. Empty when replication is off or no address is
   * known. Pure.
   */
  replicationSignInEntries(): PermissionEntry[] {
    if (this.replication === undefined) return [];
    const address = this._address ?? this._tinyCloudSession?.address;
    const chainId = this._chainId ?? this._tinyCloudSession?.chainId;
    if (address === undefined || chainId === undefined) return [];
    const { entries, primarySpaceId } = this.signInPermissionInputs(address, chainId);
    return augmentSignInEntriesWithReplication({
      entries,
      primarySpaceId,
      replication: this.replication,
    });
  }


  private defaultEncryptionNetworkId(address: string, chainId: number): string {
    return `urn:tinycloud:encryption:${pkhDid(address, chainId)}:default`;
  }

  /** Sign-in capabilities plus the caller's additional top-level resource abilities. */
  private resolveSignInCapabilities(
    address: string,
    chainId: number,
  ): SignInResult & {
    abilities: AbilitiesMap;
    spaceId: string;
    spaceAbilities?: Record<string, AbilitiesMap>;
    rawAbilities?: Record<string, string[]>;
  } {
    const currentDid = pkhDid(address, chainId);
    const base = this.resolveBaseSignInCapabilities(address, chainId);
    const rawAbilities: Record<string, string[]> = {};
    for (const [resource, actions] of Object.entries(base.rawAbilities ?? {})) {
      rawAbilities[resource] = [...actions];
    }
    const extra = this.additionalRawAbilities;
    if (extra !== undefined) {
      for (const [resource, actions] of Object.entries(extra)) {
        validateBiometricsRawAbility(resource, actions, currentDid);
        for (const action of actions) addRawAbility(rawAbilities, resource, action);
      }
    }
    const omittedBiometrics: string[] = [];
    for (const [resource, actions] of Object.entries(rawAbilities)) {
      const isValidBiometrics = validateBiometricsRawAbility(resource, actions, currentDid);
      if (
        isValidBiometrics &&
        this._nodeFeaturesKnown &&
        !this._nodeFeatures.includes("encryption-named-keys-v1")
      ) {
        delete rawAbilities[resource];
        omittedBiometrics.push(resource);
      }
    }
    let warnings = base.warnings;
    if (omittedBiometrics.length > 0) {
      const existing = warnings?.find(
        (warning) =>
          warning.code === "NODE_FEATURE_UNAVAILABLE" &&
          warning.feature === "encryption-named-keys-v1",
      );
      if (existing !== undefined) {
        const mergedResources = [...new Set([...existing.resources, ...omittedBiometrics])];
        warnings = warnings!.map((warning) =>
          warning === existing ? { ...warning, resources: mergedResources } : warning,
        );
      } else {
        warnings = [
          ...(warnings ?? []),
          {
            code: "NODE_FEATURE_UNAVAILABLE",
            feature: "encryption-named-keys-v1",
            resources: omittedBiometrics,
          },
        ];
      }
    }
    return {
      ...base,
      rawAbilities: Object.keys(rawAbilities).length > 0 ? rawAbilities : undefined,
      ...(warnings === undefined ? {} : { warnings }),
    };
  }

  private resolveBaseSignInCapabilities(
    address: string,
    chainId: number,
  ): SignInResult & {
    abilities: AbilitiesMap;
    spaceId: string;
    spaceAbilities?: Record<string, AbilitiesMap>;
    rawAbilities?: Record<string, string[]>;
  } {
    this.bindManifestOwner(address, chainId);
    const request = this.getCapabilityRequest();
    if (request === undefined) {
      const defaultNetworkId = this.defaultEncryptionNetworkId(address, chainId);
      const primarySpaceId = makePkhSpaceId(address, chainId, this.spacePrefix);
      const secretsSpaceId = makePkhSpaceId(address, chainId, "secrets");
      const primaryActions = this.primaryActionsForSignIn();
      const spaceAbilities: Record<string, AbilitiesMap> = {
        [primarySpaceId]: primaryActions,
        [secretsSpaceId]: this.secretsPrimaryAbilities(),
      };
      // Plain sessions receive the canonical account-manifest permissions in
      // the signer-derived account space. Do not duplicate the space object
      // when the primary space itself is `account`; merge into its existing
      // defaultActions map instead.
      if (
        this.includeAccountRegistryPermissions &&
        this.spacePrefix !== ACCOUNT_REGISTRY_SPACE
      ) {
        spaceAbilities[makePkhSpaceId(address, chainId, ACCOUNT_REGISTRY_SPACE)] =
          resourceCapabilitiesToAbilitiesMap(ACCOUNT_MANIFEST_PERMISSIONS);
      }
      // Replication augmentation (TC-858 §4.1): one {get, sync} entry per
      // configured prefix the plain request already covers with an
      // unrestricted get. Merged into a copy — `primaryActions` may be the
      // caller's `defaultActions` table.
      const mergedPrimary = this.mergeReplicationEntries(
        spaceAbilities,
        primarySpaceId,
        primaryActions,
        augmentSignInEntriesWithReplication({
          ...this.signInPermissionInputs(address, chainId),
          replication: this.replication,
        }),
      );
      return {
        abilities: mergedPrimary,
        spaceId: primarySpaceId,
        spaceAbilities,
        rawAbilities: {
          [defaultNetworkId]: [DECRYPT_ACTION, NETWORK_CREATE_ACTION],
        },
      };
    }

    const rawAbilities: Record<string, string[]> = {};
    const currentDid = pkhDid(address, chainId);
    if (this._nodeFeatures.includes("encryption-named-keys-v1")) {
      const siweDomain = this.siweConfig?.domain ?? this.domain;
      for (const manifest of request.manifests) {
        if (!appKeyHostBinding(siweDomain, manifest.keys_app_id ?? manifest.app_id)) continue;
        for (const declaration of manifest.keys ?? []) {
          const path = "path" in declaration ? declaration.path : declaration.prefix;
          const resource = `urn:tinycloud:encryption:${currentDid}:default/${path}`;
          for (const ability of declaration.abilities) {
            addRawAbility(rawAbilities, resource, `tinycloud.encryption/${ability}`);
          }
        }
      }
    }
    let omittedResources: Set<string> | undefined;
    const spaceResources = request.resources.filter((entry) => {
      if (entry.service !== ENCRYPTION_PERMISSION_SERVICE) {
        return true;
      }
      const parsed = entry.path.includes("/")
        ? parseEncryptionResource(entry.path)
        : { ...parseNetworkId(entry.path), kind: "network" as const };
      const ownDefault = parsed.kind !== "network" && parsed.network === "default" &&
        entry.actions.length > 0 && didPrincipalMatches(parsed.ownerDid, currentDid);
      const sharePrefix = ownDefault && parsed.kind === "prefix" && parsed.prefix === "share" &&
        entry.actions.every((action) => action === DECRYPT_ACTION);
      // The owner's secrets' own keys (TC-3284): an exact key as secretKeyPath
      // derives it, the reserved bot-history key (TC-4322), or the whole
      // `secrets/` prefix from an explicit capabilityRequest only; decrypt and
      // key.create, nothing else.
      const ownSecrets = ownDefault && entry.space === "encryption" &&
        entry.actions.every((action) => action === DECRYPT_ACTION || action === KEY_CREATE_ACTION) &&
        (parsed.kind === "key"
          ? parseSecretKeyPath(parsed.path) !== undefined || isReservedSecretSpaceKeyPath(parsed.path)
          : parsed.prefix === "secrets" && !MANIFEST_COMPOSED.has(request));
      const ownBiometrics = ownDefault && entry.space === "encryption" &&
        entry.actions.every((action) => action === DECRYPT_ACTION || action === KEY_CREATE_ACTION) &&
        parsed.kind === "key" && parsed.path === BIOMETRICS_VOICEPRINT_KEY_PATH;
      if (parsed.kind !== "network" && !sharePrefix && !ownSecrets && !ownBiometrics) {
        throw new ManifestValidationError("named keys go in manifest.keys");
      }
      // A node that does not list named keys cannot parent a grant on a secret's
      // or biometrics' own key: the whole sign-in would be refused. Drop only
      // those entries; the rest of the request, the network decrypt included, is
      // signed as asked.
      if ((ownSecrets || ownBiometrics) && this._nodeFeaturesKnown && !this._nodeFeatures.includes("encryption-named-keys-v1")) {
        (omittedResources ??= new Set()).add(entry.path);
        return false;
      }
      for (const action of entry.actions) {
        addRawAbility(rawAbilities, entry.path, action);
      }
      if (entry.actions.includes(DECRYPT_ACTION) && parsed.kind === "network") {
        if (didPrincipalMatches(parsed.ownerDid, currentDid)) {
          addRawAbility(rawAbilities, entry.path, NETWORK_CREATE_ACTION);
        }
      }
      return false;
    });

    const primarySpaceName = this.primaryRequestedSpace(request, spaceResources, address, chainId);
    const primarySpaceId = this.resolveSpaceName(
      primarySpaceName,
      address,
      chainId,
    );

    const bySpace = resourceCapabilitiesToSpaceAbilitiesMap(spaceResources);
    const spaceAbilities: Record<string, AbilitiesMap> = {};
    for (const [space, abilities] of Object.entries(bySpace)) {
      spaceAbilities[this.resolveSpaceName(space, address, chainId)] = abilities;
    }

    // Replication augmentation (TC-858 §4.1): merged into the resolved
    // primary space's abilities only where an unrestricted covering get is
    // already requested. The request object itself is never mutated.
    const mergedPrimaryAbilities = this.mergeReplicationEntries(
      spaceAbilities,
      primarySpaceId,
      spaceAbilities[primarySpaceId] ?? resourceCapabilitiesToAbilitiesMap([]),
      augmentSignInEntriesWithReplication({
        ...this.signInPermissionInputs(address, chainId),
        replication: this.replication,
      }),
    );

    return {
      abilities: mergedPrimaryAbilities,
      spaceId: primarySpaceId,
      spaceAbilities,
      rawAbilities:
        Object.keys(rawAbilities).length > 0 ? rawAbilities : undefined,
      ...(omittedResources === undefined ? {} : {
        warnings: [{ code: "NODE_FEATURE_UNAVAILABLE", feature: "encryption-named-keys-v1", resources: [...omittedResources] }],
      }),
    };
  }

  /**
   * Build SIWE overrides from the top-level nonce and siweConfig.
   * - Top-level `nonce` is seeded first so `siweConfig.nonce` wins if both are set.
   * - resources are inserted after WASM preparation, before the final ReCap
   * - uri triggers a warning (overwriting delegation target)
   * - all other fields override directly
   * - per-call nonce overrides siweConfig.nonce when provided
   */
  private buildSiweOverrides(options?: SignInOptions): Record<string, unknown> {
    const base: Record<string, unknown> = { uri: this.uri };
    if (this.nonce !== undefined) {
      base.nonce = this.nonce;
    }

    if (!this.siweConfig && !options?.nonce) {
      return base;
    }

    const { statement, resources, uri, ...rest } = this.siweConfig ?? {};
    const overrides: Record<string, unknown> = { ...base, ...rest };

    if (statement) {
      overrides.statement = this.statement
        ? `${statement} ${this.statement}`
        : statement;
    }

    // Resources are metadata inserted into the prepared SIWE, not WASM overrides.

    if (uri) {
      console.warn(
        "[tinycloud] siweConfig.uri is overwriting the delegation target URI. " +
          "This may break delegation chain validation if the URI does not match the session key DID.",
      );
      overrides.uri = uri;
    }

    if (options?.nonce) {
      overrides.nonce = options.nonce;
    }

    return overrides;
  }

  private prepareSessionWithResources(
    params: Record<string, unknown>,
  ) {
    const resources = this.siweConfig?.resources;
    if (resources?.some(resource => typeof resource !== "string" ||
      !/^urn:tinycloud:recipients:[A-Za-z0-9_-]+$/.test(resource))) {
      throw new Error("SIWE metadata resources must be base64url recipients URIs");
    }
    const prepared = this.wasm.prepareSession(params);
    if (!resources?.length) return prepared;

    const recapLines = /^- urn:recap:[^\r\n]+$/gim;
    const recaps = prepared.siwe.match(recapLines);
    const recap = recaps?.[0];
    if (recaps?.length !== 1 || !prepared.siwe.endsWith(recap)) {
      throw new Error("Prepared SIWE must end with exactly one ReCap");
    }
    const insertedLines = resources.map(resource => `- ${resource}`);
    // Splice only resource lines; every original byte remains in place.
    const siwe = prepared.siwe.slice(0, -recap.length) +
      insertedLines.join("\n") + "\n" + recap;
    const expectedFields = extractImmutableSiweFields(prepared.siwe);
    expectedFields.nonRecapResources = [expectedFields.nonRecapResources, ...insertedLines]
      .filter(Boolean).join("\n");
    const actualRecaps = siwe.match(recapLines);
    if (actualRecaps?.length !== 1 || actualRecaps[0] !== recap ||
      diffImmutableSiweFields(expectedFields, extractImmutableSiweFields(siwe)).length) {
      throw new Error("SIWE metadata insertion changed the prepared message");
    }
    return { ...prepared, siwe };
  }

  /**
   * Add an extension to the authorization flow.
   */
  extend(extension: Extension): void {
    this.extensions.push(extension);
  }

  /**
   * Get the space ID for the current session.
   */
  getSpaceId(): string | undefined {
    return this._tinyCloudSession?.spaceId;
  }

  /**
   * Create the space on the TinyCloud server (host delegation).
   * This registers the user as the owner of the space.
   */
  private async hostSpace(
    targetSpaceId?: string | SpaceCreationContext,
    purpose?: SignRequest["purpose"],
    signal?: AbortSignal,
    assertCurrent?: () => void,
    siweParameters?: (peerId: string) => {
      address: string;
      chainId: number;
      domain: string;
      issuedAt: string;
      spaceId: string;
      peerId: string;
    },
  ): Promise<SpaceHostResult> {
    const context = typeof targetSpaceId === "object" ? targetSpaceId : undefined;
    const address = context?.address ?? this._address;
    const chainId = context?.chainId ?? this._chainId;
    if (!address || chainId === undefined || !this._tinyCloudSession) {
      throw new Error("Must be signed in to host space");
    }
    const checkCurrent = () => {
      signal?.throwIfAborted();
      assertCurrent?.();
    };

    checkCurrent();
    await this.ensureTinyCloudHosts(checkCurrent);
    checkCurrent();
    const host = context?.host ?? this.primaryTinyCloudHost;
    const spaceId = context?.spaceId ?? (typeof targetSpaceId === "string" ? targetSpaceId : this._tinyCloudSession.spaceId);
    // The secrets space, or a session that names vault data, activates only on end-to-end origins.
    const endToEnd = isVaultResourceUri(spaceId) || await sessionTouchesVault(this._tinyCloudSession);
    const destinations = (await this.resolveResourceDestinations(spaceId, "host"))
      .map((destination) => endToEnd ? { ...destination, url: endToEndNodeHost(destination.url) } : destination);
    if (this.registryVerdict?.status === "registered") {
      const results: SpaceHostResult[] = [];
      for (const destination of destinations) {
        checkCurrent();
        try {
          await verifyResourceDestination(destination, globalThis.fetch.bind(globalThis));
          checkCurrent();
          this.sessionHosts.add(destination.url);
          const result = await activateSessionWithHost(destination.url, this._tinyCloudSession.delegationHeader, signal);
          checkCurrent();
          results.push(result.skipped?.includes(spaceId) ? { ...result, success: false, status: 403, error: "The session does not activate the requested space" } : result);
        } catch (error) {
          if (routingFailure(error) || signal?.aborted) throw error;
          throw new NodeNotRespondingError([destination.url], error);
        }
      }
      const failed = results.flatMap((result, index) => result.success ? [] : [{ url: destinations[index].url, status: result.status }]);
      if (failed.length) {
        if (destinations.length === 1) return results[0];
        throw new PartialNodeWriteError(destinations.filter((_, index) => results[index].success).map(({ url }) => url), failed);
      }
      return {
        ...results[0],
        activated: [...new Set(results.flatMap((result) => result.activated ?? []))],
        skipped: [...new Set(results.flatMap((result) => result.skipped ?? []))],
      };
    }

    // Get peer ID from TinyCloud server
    const peerId = await fetchPeerId(host, spaceId, signal);
    checkCurrent();
    // Keep host-only construction in the existing deferred browser hosting entry.
    const { withHostExpiry } = await import("../space-hosting.js");
    checkCurrent();

    // Generate host SIWE message
    const now = new Date();
    const hostSiwe = this.wasm.generateHostSIWEMessage(
      context && siweParameters
        ? siweParameters(peerId)
        : {
            address,
            chainId,
            domain: this.domain,
            issuedAt: now.toISOString(),
            spaceId,
            peerId,
          },
    );
    const siwe = withHostExpiry(hostSiwe, now, EXPIRY.HOSTING_YEARS, this.siweConfig?.expirationTime);

    checkCurrent();
    const signing = this.signMessage(siwe, purpose);
    let signature: string;
    if (!signal) {
      signature = await signing;
    } else {
      let rejectOnAbort!: (reason?: unknown) => void;
      const aborted = new Promise<never>((_resolve, reject) => {
        rejectOnAbort = reject;
      });
      const onAbort = () => rejectOnAbort(signal.reason);
      signal.addEventListener("abort", onAbort, { once: true });
      if (signal.aborted) onAbort();
      try {
        // The wallet prompt itself has no AbortSignal API. Stop awaiting it on
        // deadline; the post-sign check below prevents a late signature from
        // starting the host-delegation write.
        signature = await Promise.race([signing, aborted]);
      } finally {
        signal.removeEventListener("abort", onAbort);
      }
    }
    checkCurrent();
    // Convert to delegation headers and submit
    const headers = this.wasm.siweToDelegationHeaders({ siwe, signature });
    checkCurrent();
    // Hosting the secrets space is posted only to the end-to-end origin.
    return submitHostDelegation(isVaultResourceUri(spaceId) ? endToEndNodeHost(host) : host, headers, signal);
  }

  /**
   * Create a specific space on the server via host delegation.
   * Used for lazy creation of additional spaces (e.g., public).
   */
  async hostPublicSpace(spaceId: string, signal?: AbortSignal): Promise<boolean> {
    return (await this.hostSpace(spaceId, undefined, signal)).success;
  }

  /**
   * Create a specific owned space on the server via host delegation.
   * Used by manifest registry setup for the account space.
   */
  async hostOwnedSpace(
    spaceId: string,
    purpose?: SignRequest["purpose"],
  ): Promise<boolean> {
    return (await this.hostOwnedSpaceResult(spaceId, purpose)).success;
  }

  /**
   * {@link hostOwnedSpace} with the full host-delegation result, so a failure
   * keeps its HTTP status (e.g. a typed 401/403) instead of collapsing to
   * `false`.
   */
  async hostOwnedSpaceResult(
    spaceId: string,
    purpose?: SignRequest["purpose"],
    signal?: AbortSignal,
  ): Promise<SpaceHostResult> {
    return this.hostSpace(spaceId, purpose, signal);
  }

  /**
   * Ensure the user's space exists on the TinyCloud server.
   * Creates the space if it doesn't exist and autoCreateSpace is enabled.
   * If autoCreateSpace is false and space doesn't exist, silently returns
   * (user may be using delegations to access other spaces).
   *
   * @throws Error if space creation fails
   */
  async ensureSpaceExists(): Promise<void> {
    if (!this._tinyCloudSession) {
      throw new Error("Must be signed in to ensure space exists");
    }
    if (this._pendingHostedOwnerProof) return this.activateForHostedOwnerProof(this._pendingHostedOwnerProof, this._tinyCloudSession);

    const primarySpaceId = this._tinyCloudSession.spaceId;
    const primary = [...(await this.resolveResourceDestinations(primarySpaceId, "read"))];
    const lanFallbackByLanUrl = new Map<string, ResourceDestination>();

    if (this.registryVerdict?.status === "registered" && (this.autoDiscoverLocalNode ?? true)) {
      const fetchFn = localLinkProbeFetch(globalThis.fetch.bind(globalThis));
      await Promise.all(
        primary.map(async (destination, index) => {
          if (!destination.nodeDid) return;
          const existingShortcut = this.verifiedLanByNodeDid.get(destination.nodeDid);
          if (existingShortcut) {
            if (existingShortcut.url === destination.url) {
              lanFallbackByLanUrl.set(existingShortcut.url, {
                ...destination,
                url: existingShortcut.remoteUrl,
              });
            }
            return;
          }
          const lanCandidates = deriveLocalLinkCandidatesFromRemoteUrl(destination.url);
          if (lanCandidates.length === 0) return;
          const probes = await Promise.all(
            lanCandidates.map(async (lanUrl) => {
              const probeStart = performance.now();
              try {
                await verifyResourceDestination({ url: lanUrl, nodeDid: destination.nodeDid }, fetchFn);
                return { lanUrl, latencyMs: Math.max(0, performance.now() - probeStart) };
              } catch {
                return null;
              }
            }),
          );
          const verifiedLan = probes.find((entry): entry is { lanUrl: string; latencyMs: number } => entry !== null);
          if (!verifiedLan) return;
          this.verifiedLanByNodeDid.set(destination.nodeDid, {
            url: verifiedLan.lanUrl,
            remoteUrl: destination.url,
            latencyMs: verifiedLan.latencyMs,
          });
          lanFallbackByLanUrl.set(verifiedLan.lanUrl, destination);
          primary[index] = { ...destination, url: verifiedLan.lanUrl };
        }),
      );
    }

    this.tinycloudHosts = primary.map(({ url }) => url);
    // A session that names vault data activates only on end-to-end origins.
    const endToEnd = await sessionTouchesVault(this._tinyCloudSession);
    const activationUrl = (url: string) => endToEnd ? endToEndNodeHost(url) : url;
    const session = this._tinyCloudSession;
    const activatedHosts: string[] = [];
    type Activation = { activated: SpaceHostResult; latencyMs: number };
    type ActivationCandidate = { destination: ResourceDestination; lanUrl?: string; fallback?: ResourceDestination; onFallback?: () => void };
    const candidate = (destination: ResourceDestination, lanUrl?: string, remoteUrl?: string): ActivationCandidate => ({
      destination: { ...destination, url: activationUrl(destination.url) },
      ...(lanUrl !== undefined && remoteUrl !== undefined
        ? { lanUrl, fallback: { ...destination, url: activationUrl(remoteUrl) } }
        : {}),
    });

    const tryActivateTarget = async (destination: ResourceDestination): Promise<Activation> => {
      const probeStart = performance.now();
      await verifyResourceDestination(destination, globalThis.fetch.bind(globalThis));
      let activated: SpaceHostResult;
      try {
        this.sessionHosts.add(destination.url);
        activated = await activateSessionWithHost(destination.url, session.delegationHeader);
      } catch (error) {
        throw new NodeNotRespondingError([destination.url], error);
      }
      if (!activated.success && activated.status !== 404) {
        throw Object.assign(new Error(`Failed to activate session: ${describeHostFailure(activated)}`), { cause: activated });
      }
      activatedHosts.push(destination.url);
      return { activated, latencyMs: Math.max(0, performance.now() - probeStart) };
    };
    // One activation per origin, however many spaces it serves.
    const activations = new Map<string, Promise<Activation>>();
    const activateOnce = (destination: ResourceDestination): Promise<Activation> => {
      let activation = activations.get(destination.url);
      if (!activation) {
        activation = tryActivateTarget(destination);
        activations.set(destination.url, activation);
      }
      return activation;
    };
    // Activates every host of one required group. Its hosts are redundant for that group, so it is met when any
    // host (or that host's remote origin behind a LAN shortcut) activates. Any answer other than an unresponsive
    // node ends sign-in.
    const activateGroup = async (group: readonly ActivationCandidate[]) => {
      const succeeded: Array<{ destination: ResourceDestination } & Activation> = [];
      const failed: Array<{ url: string; cause: unknown }> = [];
      const attempt = async (destination: ResourceDestination): Promise<boolean> => {
        try {
          succeeded.push({ destination, ...(await activateOnce(destination)) });
          return true;
        } catch (error) {
          if (error instanceof NodeIdentityMismatchError || !(error instanceof NodeNotRespondingError)) throw error;
          failed.push({ url: destination.url, cause: error });
          return false;
        }
      };
      for (const entry of group) {
        if (await attempt(entry.destination) || !entry.fallback) continue;
        this.evictVerifiedLanShortcut(entry.lanUrl!);
        entry.onFallback?.();
        await attempt(entry.fallback);
      }
      return { succeeded, failed };
    };

    const primaryOutcome = await activateGroup(primary.map((destination, index) => {
      const fallback = lanFallbackByLanUrl.get(destination.url);
      return {
        ...candidate(destination, fallback && destination.url, fallback?.url),
        ...(fallback ? { onFallback: () => { primary[index] = fallback; } } : {}),
      };
    }));
    // Hosts are tried in registry order, so the first success is the earliest reachable primary host.
    const winningPrimary = primaryOutcome.succeeded[0];
    if (!winningPrimary) {
      const firstFailure = primaryOutcome.failed[0]?.cause;
      if (firstFailure instanceof NodeNotRespondingError && this.registryVerdict?.status === "registered") {
        this._activeNodeInfo = null;
        throw new NodeUnreachableError(
          this.registryVerdict.subject,
          primaryOutcome.failed.map(({ url }) => url),
          this.registryVerdict,
          firstFailure,
        );
      }
      if (firstFailure) throw firstFailure;
      throw new Error("Primary space activation did not return a result");
    }
    const result = winningPrimary.activated;

    // Every other requested space, and the encryption node, must activate too.
    const groups = this.registeredSessionTargetGroups(session);
    const required = [
      ...groups.spaces.filter(({ space }) => !sameSpace(space, primarySpaceId)).map(({ hosts }) => hosts),
      ...(groups.encryption ? [[groups.encryption]] : []),
    ];
    const failedTargets = new Map<string, { url: string; cause: unknown }>();
    for (const hosts of required) {
      const outcome = await activateGroup(hosts.map(({ lanUrl, remoteUrl, ...destination }) => candidate(destination, lanUrl, remoteUrl)));
      if (outcome.succeeded.length === 0) {
        for (const failure of outcome.failed) failedTargets.set(failure.url, failure);
      }
    }

    this.tinycloudHosts = primary
      .map(({ url }) => url)
      .filter((url) => activatedHosts.includes(activationUrl(url)));
    this._activeNodeInfo = {
      url: winningPrimary.destination.url,
      ...(winningPrimary.destination.nodeDid ? { nodeDid: winningPrimary.destination.nodeDid } : {}),
      transport: classifyNodeTransport(winningPrimary.destination.url),
      latencyMs: Math.round(winningPrimary.latencyMs),
    };
    if (failedTargets.size > 0) throw new PartialNodeWriteError([...activatedHosts], [...failedTargets.values()]);
    this.recordActivationSkippedSpaces(result, primarySpaceId);

    // A 404 is the backwards-compatible "not hosted" of older servers; any other
    // failure is not an answer about hosting.
    if (!result.success && result.status !== 404) {
      throw Object.assign(
        new Error(`Failed to activate session: ${describeHostFailure(result)}`),
        { cause: result },
      );
    }

    await this.ensurePrimarySpaceHosted(this._spaceHosting);
  }

  /**
   * The only write a hosted-owner proof makes (TC-4082): one `/delegate` of the session delegation to the pinned node.
   * It is not retried and nothing else is sent. The node must report the exact primary space as activated; anything
   * else, including a skipped space, is a refusal.
   *
   * The request is bounded by the SDK's usual 5 s node timeout. Passing a signal also keeps it a single request:
   * without one the shared activation flight may send a second attempt. An accepted answer, a 5xx, a transport error
   * and a timeout all leave the delegation possibly persisted at the node, so a failed proof is then retired there;
   * only a 4xx answer, which refuses the delegation, is not. The outcome is recorded with the proof that sent the
   * request, and only while that proof is still the pending one.
   *
   * Cleanup is best effort and not exact under overlapping sign-ins: the later steps of a proof (`ensureSpaceExists`)
   * read the shared pending-proof slot, so one sign-in's failure can be attributed to another's proof. The result is a
   * needless retire of the current session, or a delegation row the node keeps until its signed expiry. It never gains
   * authority: an unretired session still needs a strict 2xx read before anything routes (TC-4154).
   */
  private async activateForHostedOwnerProof(proof: HostedOwnerProof, session: TinyCloudSession): Promise<void> {
    this.sessionHosts.add(proof.host);
    let activated: SpaceHostResult;
    try {
      activated = await activateSessionWithHost(proof.host, session.delegationHeader, AbortSignal.timeout(5_000));
    } catch (error) {
      this.failHostedOwnerProof(proof, true);
      throw new NodeNotRespondingError([proof.host], error);
    }
    if (!activated.success && activated.status >= 500) {
      this.failHostedOwnerProof(proof, true);
      throw Object.assign(new Error(`Failed to activate session: ${describeHostFailure(activated)}`), { cause: activated });
    }
    this.recordActivationSkippedSpaces(activated, session.spaceId);
    const hostsPrimary = activated.success && (activated.activated ?? []).some((space) => pkhSpaceIdentity(space) === pkhSpaceIdentity(proof.spaceId));
    if (!hostsPrimary) {
      this.failHostedOwnerProof(proof, activated.success);
      throw hostedOwnerProofRefusal();
    }
    if (this._pendingHostedOwnerProof !== proof) throw new Error("Sign-in was replaced before the hosted-space check finished.");
    this._pendingHostedOwnerProof = { ...proof, delegationCid: session.delegationCid };
  }

  /**
   * The create step of {@link ensureSpaceExists}: given the node's answer for
   * the primary space, host it through the space creation handler when it is
   * `not-hosted`. Any other answer, and a missing handler, change nothing. The
   * caller supplies the answer (sign-in's activation, or the hosting probe);
   * an empty activation list is never one.
   *
   * @throws Error if the creation handler fails or times out, or hosting fails
   */
  async ensurePrimarySpaceHosted(hosting: SpaceHosting, signal?: AbortSignal): Promise<void> {
    const session = this._tinyCloudSession;
    if (hosting !== "not-hosted") return;
    // A hosted-owner proof never creates a space: the account is not set up, and nothing here may set it up.
    if (this.hostedOwnerProof) return;
    if (!session) throw new Error("Must be signed in to host the primary space");
    // Determine the effective space creation handler:
    // 1. Explicit spaceCreationHandler takes precedence
    // 2. autoCreateSpace: true uses AutoApproveSpaceCreationHandler
    // 3. Otherwise, no handler (space creation skipped silently)
    const handler: ISpaceCreationHandler | undefined =
      this.spaceCreationHandler ??
      (this.autoCreateSpace ? new AutoApproveSpaceCreationHandler() : undefined);
    if (!handler) return;

    // Not a static import on purpose: the creation sequence is rare, and web-sdk's root has no room for it.
    const { createPrimarySpace } = await import("../space-hosting.js");
    await createPrimarySpace({
      handler,
      session,
      currentSession: () => this._tinyCloudSession,
      signerAddress: () => this.signer.getAddress(),
      resolveHost: async () => {
        await this.ensureTinyCloudHosts();
        return this.primaryTinyCloudHost;
      },
      domain: this.domain,
      guard: (context) => this.guardSpaceCreation(handler, context),
      host: (context, assertCurrent, siweParameters) =>
        this.hostSpace(context, undefined, signal, assertCurrent, siweParameters),
      onHosted: () => {
        this._spaceHosting = "hosted";
      },
      activate: async (context) => {
        const host = await sessionTouchesVault(session) ? endToEndNodeHost(context.host) : context.host;
        this.sessionHosts.add(host);
        return activateSessionWithHost(host, session.delegationHeader);
      },
      signal,
    });
  }

  /** {@link assertMayCreateSpace}, reporting a refusal to the creation handler before rethrowing it. */
  private async guardSpaceCreation(
    handler: ISpaceCreationHandler,
    context: SpaceCreationContext,
  ): Promise<void> {
    try {
      await this.assertMayCreateSpace(context.spaceId, context.host);
    } catch (error) {
      const failure = error instanceof Error ? error : new Error(String(error));
      handler.onSpaceCreationFailed?.(context, failure);
      throw failure;
    }
  }

  private recordActivationSkippedSpaces(
    result: SpaceHostResult,
    primarySpaceId: string,
  ): void {
    if (result.success) {
      this._lastActivationSkippedSpaceIds = result.skipped ?? [];
      this._lastActivationActivatedSpaceIds = result.activated ?? [];
      // Only a first-time registration lists the primary space. Empty lists are
      // what the node returns for a delegation it already holds, hosted or not,
      // so they answer nothing.
      this._spaceHosting = this._lastActivationSkippedSpaceIds.includes(primarySpaceId)
        ? "not-hosted"
        : this._lastActivationActivatedSpaceIds.includes(primarySpaceId)
          ? "hosted"
          : "unknown";
      return;
    }
    this._lastActivationActivatedSpaceIds = [];
    this._lastActivationSkippedSpaceIds = result.status === 404
      ? [primarySpaceId]
      : [];
    this._spaceHosting = result.status === 404 ? "not-hosted" : "unknown";
  }

  async createBootstrapSession(
    options: CreateBootstrapSessionOptions,
  ): Promise<TinyCloudSession> {
    refuseCaveated(options.capabilityRequest.manifests);
    if (!this._address || !this._chainId) {
      throw new Error("Must be signed in before creating bootstrap sessions");
    }

    const address = this._address;
    const chainId = this._chainId;
    const keyId = `bootstrap-${Date.now()}-${Math.random().toString(36).slice(2)}`;
    this.sessionManager.createSessionKey(keyId);
    const jwkString = this.sessionManager.jwk(keyId);
    if (!jwkString) {
      throw new Error("Failed to create bootstrap session key");
    }
    const jwk = JSON.parse(jwkString);
    const now = new Date();
    const expirationTime = this.sessionExpiryFrom(now);
    // Sign every requested permission onto its own space. The widened
    // default request carries account-space entries; flattening them under
    // `options.spaceId` signed `…:default/sql/account`, which the node
    // rightly refuses for `…:account/sql/account` (TC-957). Entries are
    // grouped by resolved space id, so a short name and its full URI merge
    // rather than overwrite each other. Only the address segment is
    // case-insensitive (`makePkhSpaceId` checksums it; callers may not), and
    // the step's own space is keyed exactly as the caller spelled it.
    const primaryIdentity = pkhSpaceIdentity(options.spaceId);
    const resourcesBySpace = new Map<
      string,
      { spaceId: string; resources: ResourceCapability[] }
    >();
    for (const resource of options.capabilityRequest.resources) {
      const resolved = this.resolveSpaceName(resource.space, address, chainId);
      const identity = pkhSpaceIdentity(resolved);
      const group = resourcesBySpace.get(identity) ?? {
        spaceId: identity === primaryIdentity ? options.spaceId : resolved,
        resources: [],
      };
      group.resources.push(resource);
      resourcesBySpace.set(identity, group);
    }
    const spaceAbilities: Record<string, AbilitiesMap> = {};
    for (const { spaceId, resources } of resourcesBySpace.values()) {
      spaceAbilities[spaceId] = resourceCapabilitiesToAbilitiesMap(resources);
    }
    const abilities =
      spaceAbilities[options.spaceId] ?? resourceCapabilitiesToAbilitiesMap([]);
    const prepared = this.prepareSessionWithResources({
      abilities,
      spaceAbilities,
      ...(options.rawAbilities !== undefined
        ? { rawAbilities: options.rawAbilities }
        : {}),
      address,
      chainId,
      domain: this.domain,
      issuedAt: now.toISOString(),
      expirationTime: expirationTime.toISOString(),
      spaceId: options.spaceId,
      jwk,
      ...this.buildSiweOverrides(),
    });
    const signature = await this.requestSignature({
      address,
      chainId,
      message: prepared.siwe,
      type: "siwe",
      purpose: "bootstrap-session",
    });
    const session = this.wasm.completeSessionSetup({
      ...prepared,
      signature,
    });

    return {
      address,
      chainId,
      sessionKey: keyId,
      spaceId: options.spaceId,
      delegationCid: session.delegationCid,
      delegationHeader: session.delegationHeader,
      verificationMethod: this.sessionManager.getDID(keyId),
      jwk,
      siwe: prepared.siwe,
      signature,
    };
  }

  /**
   * When a session that starts at `now` ends. Refused with a dated message when
   * the configured lifetime reaches past what a sign-in message can carry,
   * instead of the bare `RangeError` or WASM parse error `toISOString()` and
   * `prepareSession` would otherwise give.
   */
  private sessionExpiryFrom(now: Date): Date {
    const expirationTime = new Date(now.getTime() + this.sessionExpirationMs);
    assertExpiryWithinTechnicalLimit(expirationTime, "siwe");
    return expirationTime;
  }

  private persistedData(
    session: TinyCloudSession,
    expiresAt: string,
    createdAt: string,
    replicaStamp?: PersistedSessionData["replicaStamp"],
  ): PersistedSessionData {
    return {
      address: session.address,
      chainId: session.chainId,
      sessionKey: JSON.stringify(session.jwk),
      siwe: session.siwe,
      signature: session.signature,
      tinycloudSession: {
        delegationHeader: session.delegationHeader,
        delegationCid: session.delegationCid,
        spaceId: session.spaceId,
        spaces: session.spaces,
        verificationMethod: session.verificationMethod,
      },
      expiresAt,
      createdAt,
      version: "1.0",
      tinycloudHosts: this.tinycloudHosts,
      ...(this.sessionHosts.list().length > 0 ? { activatedHosts: this.sessionHosts.list() } : {}),
      ...(this._spaceHosting !== "unknown" ? { spaceHosting: this._spaceHosting } : {}),
      ...(replicaStamp ? { replicaStamp } : {}),
    };
  }

  /**
   * Sign in and create a new session.
   *
   * This follows the correct SIWE-ReCap flow:
   * 1. Create session key and get JWK
   * 2. Call prepareSession() which generates the SIWE with ReCap capabilities
   * 3. Sign the SIWE string from prepareSession
   * 4. Call completeSessionSetup() with the prepared session + signature
   *
   * @param options - Optional per-call SIWE overrides for this sign-in only
   */
  async signIn(options?: SignInOptions): Promise<ClientSignInResult> {
    await this.bindManifestOwnerFromSigner();
    this.warnIfGenericManifest();
    refuseCaveated(this.getCapabilityRequest()?.manifests);
    const generation = this.sessionGeneration;
    // Get signer address and chain ID
    const address = canonicalizeAddress(await this.signer.getAddress());
    const chainId = await this.signer.getChainId();
    this.assertSignInCurrent(generation);
    this._address = address;
    this._chainId = chainId;

    await this.resolveTinyCloudHostsForSignIn(address, chainId, undefined, undefined, true);
    this.assertSignInCurrent(generation);
    await this.refreshNamedKeyFeatureForSignIn(address, chainId);
    this.assertSignInCurrent(generation);

    // Create a session key
    const keyId = `session-${Date.now()}-${Math.random().toString(36).slice(2)}`;
    this.sessionManager.createSessionKey(keyId);
    this.activeSessionKeyId = keyId;

    // Get JWK for session key
    const jwkString = this.sessionManager.jwk(keyId);
    if (!jwkString) {
      throw new Error("Failed to create session key");
    }
    const jwk = JSON.parse(jwkString);

    const capabilityPlan = this.resolveSignInCapabilities(address, chainId);
    const spaceId = capabilityPlan.spaceId;

    const now = new Date();
    const expirationTime = this.sessionExpiryFrom(now);

    // Prepare session - this creates the SIWE message with ReCap capabilities.
    //
    // When a manifest is installed, `resolveSignInAbilities()` returns
    // the union of app permissions + every manifest-declared
    // delegation's permissions in the shape `prepareSession` accepts.
    // Otherwise it returns the caller's explicit `defaultActions`.
    const prepared = this.prepareSessionWithResources({
      abilities: capabilityPlan.abilities,
      ...(capabilityPlan.spaceAbilities !== undefined
        ? { spaceAbilities: capabilityPlan.spaceAbilities }
        : {}),
      ...(capabilityPlan.rawAbilities !== undefined
        ? { rawAbilities: capabilityPlan.rawAbilities }
        : {}),
      address,
      chainId,
      domain: this.domain,
      issuedAt: now.toISOString(),
      expirationTime: expirationTime.toISOString(),
      spaceId,
      jwk,
      ...this.buildSiweOverrides(options),
    });

    // Sign the SIWE message from prepareSession (NOT a separately generated SIWE)
    const signature = await this.requestSignature({
      address,
      chainId,
      message: prepared.siwe,
      type: "siwe",
      purpose: "sign-in",
    });
    this.assertSignInCurrent(generation);

    // Complete session setup with the prepared session + signature
    const session = this.wasm.completeSessionSetup({
      ...prepared,
      signature,
    });

    // Create client session (web-core compatible)
    const clientSession: ClientSession = {
      address,
      walletAddress: address,
      chainId,
      sessionKey: keyId,
      siwe: prepared.siwe,
      signature,
    };

    // Compute additional spaces as metadata (not in the delegation itself).
    // The public space delegation is created lazily via ensurePublicSpace(),
    // not at signIn time, to avoid creating spaces the user may never use.
    const spacesMetadata: Record<string, string> | undefined = this
      .enablePublicSpace
      ? { public: makePkhSpaceId(address, chainId, "public") }
      : undefined;

    // Create TinyCloud session with full delegation data
    // Use sessionManager.getDID(keyId) for verificationMethod to get properly formatted DID URL
    // The prepared.verificationMethod from Rust WASM has a bug that doubles the DID fragment
    const tinyCloudSession: TinyCloudSession = {
      address,
      chainId,
      sessionKey: keyId,
      spaceId,
      spaces: spacesMetadata,
      delegationCid: session.delegationCid,
      delegationHeader: session.delegationHeader,
      verificationMethod: this.sessionManager.getDID(keyId),
      jwk,
      siwe: prepared.siwe,
      signature,
    };

    const replicaStamp = await this.establishReplicaStamp?.(tinyCloudSession);
    const persistedData = this.persistedData(
      tinyCloudSession,
      expirationTime.toISOString(),
      now.toISOString(),
      replicaStamp,
    );
    await this.persistSession(address, persistedData, generation);
    this.assertSignInCurrent(generation);

    // Set current session
    this._session = clientSession;
    this._tinyCloudSession = tinyCloudSession;
    this._address = address;
    this._chainId = chainId;

    // Verify SDK-node protocol compatibility and discover supported features.
    await this.refreshNodeInfoUnlessReadForSignIn();
    this.assertSignInCurrent(generation);

    // Call extension hooks
    for (const ext of this.extensions) {
      if (ext.afterSignIn) {
        await ext.afterSignIn(clientSession);
        this.assertSignInCurrent(generation);
      }
    }

    // Ensure space exists (creates if needed when autoCreateSpace is true)
    await this.ensureSpaceExists();
    this.assertSignInCurrent(generation);

    const { warnings } = capabilityPlan;
    return warnings === undefined ? clientSession : { ...clientSession, warnings };
  }

  /**
   * Sign out and clear the current session.
   */
  signOut(): Promise<void> {
    const address = this._address;
    const signature = this._tinyCloudSession?.signature;
    this.resetSession(this.sessionManager, this.activeSessionKeyId, this.tinycloudHosts);
    return this.clearPersistedSession(address, signature);
  }

  /**
   * Get the current wallet/signer address.
   */
  address(): string | undefined {
    return this._address;
  }

  /**
   * Get the current chain ID.
   */
  chainId(): number | undefined {
    return this._chainId;
  }

  /**
   * Sign a message with the connected signer.
   */
  async signMessage(
    message: string,
    purpose?: SignRequest["purpose"],
  ): Promise<string> {
    if (!this._address) {
      this._address = canonicalizeAddress(await this.signer.getAddress());
    }
    if (!this._chainId) {
      this._chainId = await this.signer.getChainId();
    }

    return this.requestSignature({
      address: this._address,
      chainId: this._chainId,
      message,
      type: "message",
      ...(purpose ? { purpose } : {}),
    });
  }

  /**
   * Prepare a session for external signing.
   *
   * Use this method when you need to sign the SIWE message externally (e.g., via
   * a hardware wallet, multi-sig, or external service). After obtaining the signature,
   * call `signInWithPreparedSession()` to complete the sign-in.
   *
   * @example
   * ```typescript
   * const { prepared, keyId, jwk } = await auth.prepareSessionForSigning();
   * const signature = await externalSigner.signMessage(prepared.siwe);
   * const session = await auth.signInWithPreparedSession(prepared, signature, keyId, jwk);
   * ```
   */
  async prepareSessionForSigning(identity?: OpenKeySignInIdentity): Promise<{
    prepared: PreparedOpenKeySession;
    keyId: string;
    jwk: Record<string, unknown>;
    address: string;
    chainId: number;
  }> {
    await this.bindManifestOwnerFromSigner(identity);
    this.warnIfGenericManifest();
    refuseCaveated(this.getCapabilityRequest()?.manifests);
    const address = canonicalizeAddress(identity?.address ?? await this.signer.getAddress());
    const chainId = identity?.chainId ?? await this.signer.getChainId();
    if (this.requireExistingAccount) await this.resolveTinyCloudHostsForSignIn(address, chainId, undefined, undefined, true);
    await this.refreshNamedKeyFeatureForSignIn(address, chainId);

    // Create a session key
    const keyId = `openkey-session-${Date.now()}-${++this.preparedSessionCounter}`;
    this.sessionManager.createSessionKey(keyId);

    // Get JWK for session key
    const jwkString = this.sessionManager.jwk(keyId);
    if (!jwkString) {
      throw new Error("Failed to create session key");
    }
    const jwk = JSON.parse(jwkString);

    const capabilityPlan = this.resolveSignInCapabilities(address, chainId);
    const spaceId = capabilityPlan.spaceId;

    const now = new Date();
    const expirationTime = this.sessionExpiryFrom(now);

    // Prepare session - this creates the SIWE message with ReCap capabilities.
    //
    // When a manifest is installed, `resolveSignInAbilities()` returns
    // the union of app permissions + every manifest-declared
    // delegation's permissions in the shape `prepareSession` accepts.
    // Otherwise it returns the caller's explicit `defaultActions`.
    const prepared = this.prepareSessionWithResources({
      abilities: capabilityPlan.abilities,
      ...(capabilityPlan.spaceAbilities !== undefined
        ? { spaceAbilities: capabilityPlan.spaceAbilities }
        : {}),
      ...(capabilityPlan.rawAbilities !== undefined
        ? { rawAbilities: capabilityPlan.rawAbilities }
        : {}),
      address,
      chainId,
      domain: this.domain,
      issuedAt: now.toISOString(),
      expirationTime: expirationTime.toISOString(),
      spaceId,
      jwk,
      ...this.buildSiweOverrides(),
      ...(identity ? { uri: this.sessionManager.getDID(keyId) } : {}),
    });

    return {
      prepared: capabilityPlan.warnings === undefined ? prepared : { ...prepared, warnings: capabilityPlan.warnings },
      keyId,
      jwk,
      address,
      chainId,
    };
  }

  /**
   * Complete sign-in with a prepared session and signature.
   *
   * Use this method after obtaining a signature for the SIWE message from
   * `prepareSessionForSigning()`. The signature MUST be over `prepared.siwe`.
   *
   * @param prepared - The prepared session from `prepareSessionForSigning()`
   * @param signature - The signature over `prepared.siwe`
   * @param keyId - The session key ID from `prepareSessionForSigning()`
   * @param jwk - The JWK from `prepareSessionForSigning()`
   */
  async signInWithPreparedSession(
    prepared: PreparedOpenKeySession,
    signature: string,
    keyId: string,
    jwk: Record<string, unknown>,
  ): Promise<ClientSignInResult> {
    const generation = this.sessionGeneration;
    return this.completePreparedSession(prepared, signature, keyId, jwk, generation);
  }

  private async completePreparedSession(
    prepared: PreparedOpenKeySession,
    signature: string,
    keyId: string,
    jwk: Record<string, unknown>,
    generation: number,
    identity?: OpenKeySignInIdentity,
  ): Promise<ClientSignInResult> {
    this.assertSignInCurrent(generation);
    // Complete session setup with the prepared session + signature
    const { warnings, ...signedSession } = prepared;
    const session = this.wasm.completeSessionSetup({
      ...signedSession,
      signature,
    });

    // Parse address and chainId from the prepared session
    // The SIWE message contains this info, but we need to extract it
    // For now, we'll get it from the signer since it should match
    const address = canonicalizeAddress(identity?.address ?? await this.signer.getAddress());
    const chainId = identity?.chainId ?? await this.signer.getChainId();
    this.bindManifestOwner(address, chainId);
    this.assertSignInCurrent(generation);

    await this.resolveTinyCloudHostsForSignIn(address, chainId, undefined, undefined, true);
    this.assertSignInCurrent(generation);

    // Create client session (web-core compatible)
    const clientSession: ClientSession = {
      address,
      walletAddress: address,
      chainId,
      sessionKey: keyId,
      siwe: prepared.siwe,
      signature,
    };

    // Compute additional spaces as metadata (not in the delegation itself).
    const spacesMetadata: Record<string, string> | undefined = this
      .enablePublicSpace
      ? { public: makePkhSpaceId(address, chainId, "public") }
      : undefined;

    // Create TinyCloud session with full delegation data
    // Use sessionManager.getDID(keyId) for properly formatted DID URL
    const tinyCloudSession: TinyCloudSession = {
      address,
      chainId,
      sessionKey: keyId,
      spaceId: prepared.spaceId,
      spaces: spacesMetadata,
      delegationCid: session.delegationCid,
      delegationHeader: session.delegationHeader,
      verificationMethod: this.sessionManager.getDID(keyId),
      jwk,
      siwe: prepared.siwe,
      signature,
    };

    // The signed expiry and creation time are the message's own lines. Anchored, and the LAST match: a ReCap statement
    // is not compared, and a statement that itself begins with `Expiration Time: ` or `Issued At: ` matches the anchored
    // regex too, but the real lines follow the statement.
    const expiresAt =
      lastAnchoredLine(prepared.siwe ?? "", /^Expiration Time: (.+)$/gm) ??
      this.sessionExpiryFrom(new Date()).toISOString();
    const createdAt = lastAnchoredLine(prepared.siwe ?? "", /^Issued At: (.+)$/gm) ?? new Date().toISOString();

    const replicaStamp = await this.establishReplicaStamp?.(tinyCloudSession);
    const persistedData = this.persistedData(tinyCloudSession, expiresAt, createdAt, replicaStamp);
    await this.persistSession(address, persistedData, generation);
    this.assertSignInCurrent(generation);

    // Set current session
    this._session = clientSession;
    this._tinyCloudSession = tinyCloudSession;
    this.activeSessionKeyId = keyId;
    this._address = address;
    this._chainId = chainId;

    // Verify SDK-node protocol compatibility and discover supported features.
    await this.refreshNodeInfoUnlessReadForSignIn();
    this.assertSignInCurrent(generation);

    // Call extension hooks
    for (const ext of this.extensions) {
      if (ext.afterSignIn) {
        await ext.afterSignIn(clientSession);
        this.assertSignInCurrent(generation);
      }
    }

    // Ensure space exists (creates if needed when autoCreateSpace is true)
    await this.ensureSpaceExists();
    this.assertSignInCurrent(generation);

    return warnings === undefined ? clientSession : { ...clientSession, warnings };
  }

  /**
   * End-to-end sign-in via OpenKey `authorizeTinyCloud()` (Sol CRITICAL-4).
   *
   * This is the production entry point that wires
   * {@link prepareSessionForSigning} → OpenKey `authorizeTinyCloud()` →
   * {@link signInWithOpenKeyResult} into one call. Consumers pass in a
   * caller-provided `authorizeFn` (typically a thin wrapper around
   * `openkey.authorizeTinyCloud()`) so this method has no direct
   * dependency on the OpenKey SDK — it works with any transport that
   * conforms to the versioned protocol.
   *
   * The `authorizeFn` MUST:
   *   1. Send the prepared SIWE bytes to OpenKey.
   *   2. Return the exact `TinyCloudAuthorizationResultV1` shape (with
   *      `signedMessage` — the bytes the signature actually verifies
   *      against — plus `selectedActionKeys` and `permissions`).
   *
   * NodeUserAuthorization then completes the session with `signedMessage`
   * (never the prepared bytes), verifying the signature, the immutable
   * SIWE fields, and every subset invariant enforced by
   * {@link signInWithOpenKeyResult}. This preserves the exact-byte
   * guarantee: if the user did NOT narrow, the returned `signedMessage`
   * equals the prepared SIWE byte-for-byte; if the user narrowed, only
   * the ReCap block differs and every immutable header field survives.
   *
   * Legacy exact-byte {@link signIn} callers are unaffected — this method
   * is opt-in.
   *
   * @param authorizeFn Callback that invokes the versioned OpenKey
   *   `authorizeTinyCloud()` protocol and returns the result. Receives
   *   the prepared SIWE bytes plus a `host` hint the widget should bind
   *   into its /authorize-sign-prepare context.
   * @param options Optional overrides for the OpenKey request.
   */
  async signInWithOpenKey(
    authorizeFn: NodeUserAuthorizationAuthorizeFn,
    options?: {
      host?: string;
      openkeyKeyId?: string;
      /** Caller-supplied display reason, not signed authority. */
      reason?: string;
      /**
       * Let the user change the session expiry in the OpenKey approval. Sent
       * to OpenKey as `expiryChangeable: true` (`@openkey/sdk` >= 0.13.0
       * (beta: 0.13.0-beta.0) forwards it; 0.12.x ignores it). The SIGNED
       * expiry is then the session's expiry.
       */
      expiryChangeable?: boolean;
      /**
       * The latest signed expiry the caller will accept, used only with `expiryChangeable`: a signed expiry beyond it
       * is refused before any session is built, stored or activated. Epoch MILLISECONDS or a `Date`; a function is
       * called when the result arrives (so a slow approval does not count against it) and returns either. It is not
       * sent to OpenKey and not persisted. It limits a CHANGED expiry only: an expiry equal to the one this SDK
       * requested is accepted, so keep the configured session lifetime within the maximum.
       */
      maxExpiresAt?: OpenKeyMaxExpiresAt;
      /**
       * Supply another candidate without regenerating the SIWE or session key.
       * Called only after transport or pre-commit verification rejects a result.
       * Return null to cancel; activation errors are never signing retries.
       */
      retryResult?: (
        error: Error,
        originalRequest: OpenKeyAuthorizeInput,
        attempt: number,
      ) => Promise<OpenKeyAuthorizationResultV1 | null>;
    },
  ): Promise<ClientSignInResult> {
    const pending = await this.prepareOpenKeySignIn(options);
    return this.completeOpenKeySignIn(pending, authorizeFn(pending.request), options);
  }

  /** Finish address, host and SIWE preparation before an approval click. */
  async prepareOpenKeySignIn(
    options?: Parameters<NodeUserAuthorization["signInWithOpenKey"]>[1],
    identity?: OpenKeySignInIdentity,
  ): Promise<PreparedOpenKeyAuthorization> {
    const generation = this.sessionGeneration;
    identity = identity ? Object.freeze({ ...identity, address: canonicalizeAddress(identity.address) }) : undefined;
    await this.bindManifestOwnerFromSigner(identity);
    refuseCaveated(this.getCapabilityRequest()?.manifests);
    assertMaxExpiresAt(options?.maxExpiresAt);
    // A per-call host override is the host this session will actually use,
    // not merely a display hint for OpenKey. Install it before preparation so
    // the same value is bound into the authorization context and later used
    // for activation.
    if (options?.host !== undefined) {
      const overrideHost = options.host.trim();
      if (!overrideHost) {
        throw new Error("OpenKey authorization host must not be empty");
      }
      this.tinycloudHosts = [overrideHost];
      this.registryNoEntryHosts = this.tinycloudHosts;
    }

    // OpenKey binds the target host into its authorization context. Resolve
    // the same host activation will use before asking OpenKey to prepare or
    // sign anything; signInWithPreparedSession is intentionally too late.
    const signingAddress = canonicalizeAddress(identity?.address ?? await this.signer.getAddress());
    const signingChainId = identity?.chainId ?? await this.signer.getChainId();
    this.assertSignInCurrent(generation);
    await this.resolveTinyCloudHostsForSignIn(signingAddress, signingChainId, undefined, undefined, true);
    this.assertSignInCurrent(generation);

    // 1. Prepare — this creates a SIWE bound to a fresh session key.
    const { prepared, keyId, jwk, address, chainId } = await this.prepareSessionForSigning(identity);
    this.assertSignInCurrent(generation);

    // 2. Build the presentation envelope from the instance manifest (if
    //    any). This is the SUPPORTED production path for surfacing an
    //    honest app identity in the OpenKey review UI — we NEVER
    //    fabricate manifest fields, and the envelope is display-only.
    const presentation = this.buildPresentationEnvelope(options?.reason);

    // 3. Delegate signing to OpenKey via the caller-supplied bridge.
    //    We forward the PUBLIC session key so the OpenKey server can
    //    regenerate a narrowed SIWE bound to the same session key when the
    //    user edits the review. The private key never leaves this process.
    //
    //    We forward the TinyCloud host so the widget can bind it into
    //    its authorization context (Sol MAJOR-2). Falls back to the
    //    first resolved TinyCloud host when not overridden.
    //
    //    Sol MAJOR-3: forward an OpenKey keyId when the caller supplied
    //    one so the widget/SDK routes to the specific OpenKey key rather
    //    than the SDK's connected-key default.
    const hostHint = this.primaryTinyCloudHost;
    const biometricsRequest = this.getCapabilityRequest()?.biometrics;
    const originalRequest: OpenKeyAuthorizeInput = {
      protocolVersion: 1,
      siwe: prepared.siwe,
      jwk: publicJwk(jwk),
      verificationMethod: prepared.verificationMethod,
      host: hostHint,
      keyId: identity?.keyId ?? options?.openkeyKeyId,
      presentation,
      // Present only when set, so the default request shape is unchanged.
      ...(options?.expiryChangeable === true ? { expiryChangeable: true } : {}),
      // Present only when the manifest asks for biometrics.
      ...(biometricsRequest !== undefined ? { biometrics: biometricsRequest } : {}),
    };
    return {
      ...(identity ? { identity } : {}),
      request: originalRequest,
      prepared,
      keyId,
      jwk,
      address,
      chainId,
      generation,
      createdAt: Date.now(),
      // Kept in memory with the pending request. It is not part of `request`, so it is never sent to OpenKey, and
      // nothing here is persisted.
      ...(options?.maxExpiresAt === undefined ? {} : { maxExpiresAt: options.maxExpiresAt }),
    };
  }

  /** Verify the new continuation before OpenKey resolves and before any activation. */
  async verifyPreparedOpenKeySignIn(
    pending: PreparedOpenKeyAuthorization,
    result: OpenKeyAuthorizationResultV1,
    origin: string,
  ): Promise<void> {
    this.assertSignInCurrent(pending.generation);
    if (!pending.identity || Date.now() - pending.createdAt > 5 * 60_000) throw new Error("OpenKey identity preparation expired");
    const original = new SiweMessage(pending.request.siwe);
    const key = publicJwk(pending.jwk);
    if (!key || original.address.toLowerCase() !== pending.identity.address.toLowerCase() ||
        original.chainId !== pending.identity.chainId || original.domain !== new URL(origin).host ||
        original.uri !== this.sessionManager.getDID(pending.keyId)) throw new Error("OpenKey identity or session key changed");
    const localKey = publicJwk(JSON.parse(this.sessionManager.jwk(pending.keyId) ?? "null"));
    if (!localKey || ["kty", "crv", "x"].some(field => key[field] !== localKey[field] || key[field] !== pending.request.jwk[field])) {
      throw new Error("OpenKey session JWK changed");
    }
    await this.verifyOpenKeyResult(result, pending.prepared, {
      identity: pending.identity, allowExpirationChange: pending.request.expiryChangeable === true, maxExpiresAt: pending.maxExpiresAt,
    });
    this.assertSignInCurrent(pending.generation);
  }

  /** Complete a prepared approval. The caller starts authorization before awaiting this method. */
  async completeOpenKeySignIn(
    pending: PreparedOpenKeyAuthorization,
    authorization: Promise<OpenKeyAuthorizationResultV1>,
    options?: Parameters<NodeUserAuthorization["signInWithOpenKey"]>[1],
  ): Promise<ClientSignInResult> {
    if (Date.now() - pending.createdAt > 5 * 60_000) {
      throw new Error("Prepared OpenKey sign-in expired; prepare again");
    }
    if (pending.generation !== this.sessionGeneration) {
      throw new Error("Prepared OpenKey sign-in expired after sign-out");
    }
    const { request: originalRequest, prepared, keyId, jwk } = pending;
    let result: OpenKeyAuthorizationResultV1 | undefined;
    let signed: PreparedOpenKeySession;
    let signature: string;
    for (let attempt = 0; ; ) {
      try {
        result ??= await authorization;
        this.assertSignInCurrent(pending.generation);
        signed = await this.verifyOpenKeyResult(result, prepared, {
          // Relax only for a request that actually carried the opt-in.
          allowExpirationChange: originalRequest.expiryChangeable === true,
          maxExpiresAt: pending.maxExpiresAt,
          identity: pending.identity,
        });
        signature = result.signature;
        break;
      } catch (error) {
        this.assertSignInCurrent(pending.generation);
        if (!options?.retryResult) throw error;
        const next = await options.retryResult(
          error instanceof Error ? error : new Error(String(error)),
          originalRequest,
          ++attempt,
        );
        if (next === null) throw error;
        result = next;
      }
    }
    // Verification retries never repeat network activation or create a new SIWE.
    this.assertSignInCurrent(pending.generation);
    const signedIn = await this.completePreparedSession(signed, signature, keyId, jwk, pending.generation, pending.identity);
    this.acceptBiometricsGrant(originalRequest, result.biometrics, pending.address);
    return signedIn;
  }

  /**
   * Keep a granted biometrics result for the session just activated. Accepted
   * only when the request carried `biometrics`. A declined, absent or
   * malformed result leaves the sign-in as it is.
   */
  private acceptBiometricsGrant(request: OpenKeyAuthorizeInput, value: unknown, address: string): void {
    this._biometricsGrant = undefined;
    const session = this._tinyCloudSession;
    if (request.biometrics === undefined || value === undefined || session === undefined) return;
    try {
      const parsed = parseBiometricsGrantResult(value, {
        address,
        actions: request.biometrics.actions,
        invokeOrigin: this.biometricsInvokeOrigin,
      });
      if (parsed.status === "granted") this._biometricsGrant = { grant: parsed, session };
    } catch (error) {
      console.warn(
        `[TinyCloud] Ignoring the biometrics grant from OpenKey: ${error instanceof Error ? error.message : String(error)}`,
      );
    }
  }

  /**
   * Build a `CapabilityPresentationEnvelopeV1` from `this._manifest`. The
   * envelope is display-only — the OpenKey widget renders it under an
   * honest trust label, and the server /authorize-sign-prepare route
   * decides whether to upgrade the label to `origin-bound` by fetching
   * the well-known manifest and comparing its digest to
   * `manifestDigest`.
   *
   * Returns `undefined` when no manifest is set — the widget renders as
   * "no manifest supplied" (unsigned).
   *
   * The digest is a deterministic SHA-256 over canonical JSON of the
   * first manifest payload; OpenKey parses the fetched well-known manifest
   * and applies the same canonicalization before comparing digests.
   */
  private buildPresentationEnvelope(
    reason?: string,
  ): CapabilityPresentationEnvelopeV1 | undefined {
    const manifests = Array.isArray(this._manifest)
      ? this._manifest
      : this._manifest
        ? [this._manifest]
        : [];
    if (manifests.length === 0 && !reason) {
      return undefined;
    }
    // Canonical JSON: sort keys so the digest is stable across process
    // invocations and formatting/key-order changes in the published
    // well-known manifest.
    const primary = manifests[0];
    let displayName: string | undefined;
    let manifestId: string | undefined;
    let manifestDigest: string | undefined;
    const envelopeManifests: NonNullable<
      CapabilityPresentationEnvelopeV1["manifests"]
    > = [];
    for (const m of manifests) {
      envelopeManifests.push({
        name: m.name,
        appId: m.app_id,
        // Deep-copy to prevent later mutations from affecting the digest.
        payload: JSON.parse(JSON.stringify(m)) as Record<string, unknown>,
      });
    }
    if (primary) {
      displayName = primary.name;
      manifestId = primary.app_id;
      manifestDigest = canonicalOpenKeyManifestSha256Hex(primary);
    }
    return {
      protocolVersion: 1,
      displayName,
      reason: reason && reason.length > 0 ? reason : undefined,
      manifestId,
      manifestDigest,
      // A hint only: OpenKey resolves `{owner}` with the owner it derives itself and treats a different value as unsigned.
      owner: primary && manifestUsesOwnerPlaceholder(primary) ? this._manifestOwnerDid : undefined,
      manifests: envelopeManifests.length > 0 ? envelopeManifests : undefined,
    };
  }

  /**
   * Complete sign-in with a versioned OpenKey authorization result.
   *
   * Where `signInWithPreparedSession` completes with a signature over the
   * ORIGINAL prepared SIWE, this method completes with the SIWE bytes the
   * OpenKey widget actually presented and signed (`signedMessage`). It
   * exists because the versioned authorizeTinyCloud protocol lets the user
   * narrow capabilities; the returned bytes may differ from the original
   * request and are the only ones the signature actually verifies against.
   *
   * The `result` parameter is validated at the trust boundary via
   * `validateAuthorizationResultV1` (in sdk-core). Callers should validate
   * BEFORE calling this method so unknown/missing fields are rejected
   * before any session state is created.
   *
   * Validation performed here (defence-in-depth: even a "valid" v1 payload
   * must clear these checks before any session state is created):
   * 1. `result.address` matches the local signer's address.
   * 2. `result.signature` recovers to `result.address` when verified against
   *    `result.signedMessage`.
   * 3. Every immutable SIWE header field (domain, address, URI, version,
   *    chainId, nonce, issuedAt) in the original prepared SIWE is preserved
   *    byte-for-byte in `result.signedMessage`. `statement` is NOT in this
   *    list because the WASM renders it from the ReCap contents; it MUST
   *    change when the ReCap is narrowed.
   * 4. Every capability in `result.signedMessage`'s ReCap block was present
   *    in the original prepared SIWE — narrowing OK, broadening rejected.
   * 5. Every `result.selectedActionKeys` entry corresponds to a
   *    (resource, action) pair in the returned SIWE.
   *
   * `options.expiryChangeable` is true only when the request sent to OpenKey
   * carried `expiryChangeable: true`. Then (and only then) the signed
   * `Expiration Time` may differ from the prepared one and is the expiry the
   * session is built with; the changed expiry must pass
   * `checkChangedExpiration` and every other field in (3) must still match.
   * Without it, any expiry difference is refused as in (3).
   */
  async signInWithOpenKeyResult(
    result: OpenKeyAuthorizationResultV1,
    prepared: PreparedOpenKeySession,
    keyId: string,
    jwk: Record<string, unknown>,
    options?: { expiryChangeable?: boolean; maxExpiresAt?: OpenKeyMaxExpiresAt },
  ): Promise<ClientSignInResult> {
    const generation = this.sessionGeneration;
    const signed = await this.verifyOpenKeyResult(result, prepared, {
      allowExpirationChange: options?.expiryChangeable === true,
      maxExpiresAt: options?.maxExpiresAt,
    });
    this.assertSignInCurrent(generation);
    return this.completePreparedSession(signed, result.signature, keyId, jwk, generation);
  }

  /** Validate a candidate without activating a network session, so paste retries reuse one preparation. */
  private async verifyOpenKeyResult(
    result: OpenKeyAuthorizationResultV1,
    prepared: PreparedOpenKeySession,
    options?: { allowExpirationChange?: boolean; maxExpiresAt?: OpenKeyMaxExpiresAt; identity?: OpenKeySignInIdentity },
  ): Promise<PreparedOpenKeySession> {
    if (result.protocolVersion !== 1) {
      throw new Error(`Unsupported OpenKey protocol version ${result.protocolVersion}`);
    }
    if (!result.signedMessage) {
      throw new Error("OpenKey result must include signedMessage");
    }
    if (!prepared.siwe) {
      throw new Error(
        "signInWithOpenKeyResult requires prepared.siwe (the SDK-generated SIWE the sign-in was proposed with)",
      );
    }
    // Verify the signer matches what we expect. If the address that signed
    // does not match the address the local signer will present, refuse the
    // session — the widget returned bytes signed by someone else.
    const expectedAddress = canonicalizeAddress(options?.identity?.address ?? await this.signer.getAddress());
    if (canonicalizeAddress(result.address) !== expectedAddress) {
      throw new Error(
        `OpenKey returned signature from ${result.address} but expected ${expectedAddress}`,
      );
    }

    // Verify the bytes returned by OpenKey before interpreting their fields.
    if (!await verifyEip191MessageSignature(result.signedMessage, result.signature, expectedAddress)) {
      throw new Error("OpenKey signature verification failed");
    }
    let parsedSignedSiwe: SiweMessage;
    try {
      parsedSignedSiwe = new SiweMessage(result.signedMessage);
    } catch {
      throw new Error("OpenKey signedMessage is not a parseable SIWE");
    }
    if (new SiweMessage(parsedSignedSiwe).prepareMessage() !== result.signedMessage) {
      throw new Error("OpenKey signedMessage is not a canonical SIWE");
    }
    if (canonicalizeAddress(parsedSignedSiwe.address) !== expectedAddress) {
      throw new Error("OpenKey signedMessage owner does not match the expected signer");
    }
    // The expiry this code goes on to read (persisted `expiresAt`, the immutable-field comparison, the changed-expiry
    // check) comes from the message's `Expiration Time` LINES. The parsed message must have an expiry of its own, and it
    // must be the same instant as that line, so text inside the (ReCap-bearing, uncompared) statement can never stand in
    // for a dropped real line.
    const parsedExpiry = parsedSignedSiwe.expirationTime;
    const lineExpiry = lastAnchoredLine(result.signedMessage, /^Expiration Time: (.+)$/gm);
    if (parsedExpiry === undefined || parsedExpiry === null || lineExpiry === undefined) {
      throw new Error("OpenKey signedMessage has no Expiration Time line of its own");
    }
    const parsedExpiryMs = Date.parse(parsedExpiry);
    if (!Number.isFinite(parsedExpiryMs) || parsedExpiryMs !== Date.parse(lineExpiry)) {
      throw new Error("OpenKey signedMessage Expiration Time line does not match the message's own expiry");
    }

    const now = Date.now();
    const clockSkew = 30_000;
    const issuedAt = Date.parse(parsedSignedSiwe.issuedAt ?? "");
    const expiresAt = Date.parse(parsedSignedSiwe.expirationTime ?? "");
    const notBefore = parsedSignedSiwe.notBefore === undefined ? undefined : Date.parse(parsedSignedSiwe.notBefore);
    if (!Number.isFinite(issuedAt) || issuedAt > now + clockSkew ||
        !Number.isFinite(expiresAt) || expiresAt <= now || issuedAt >= expiresAt ||
        (notBefore !== undefined && (!Number.isFinite(notBefore) || notBefore > now + clockSkew || notBefore >= expiresAt))) {
      throw new Error("OpenKey signedMessage is outside its valid time range");
    }

    // (3) Immutable-fields comparison. Any drift on domain/address/URI/version/
    // chainId/nonce/issuedAt/expirationTime/notBefore/requestId/nonRecapResources
    // means the widget is signing a materially different SIWE than we prepared —
    // potentially binding the session to a different relying party or a different
    // session key.
    //
    // Sol final continuation contract requirement 2: pass `originalHasRecap`
    // so `diffImmutableSiweFields` excludes `statement` for ReCap-bearing
    // SIWEs. WASM's `prepareSession` renders the entire statement from the
    // ReCap contents, so narrowing ALWAYS changes the statement — the
    // ReCap subset check below is the authoritative narrowing gate. For
    // plain SIWE flows (no urn:recap: resource) the statement remains
    // byte-immutable.
    const originalHasRecap = /(?:^|\n)-\s+urn:recap:/i.test(prepared.siwe);
    if (originalHasRecap) {
      try {
        if (!this.wasm.parseVerifiedRecapFromSiwe) throw new Error("Strict ReCap verification unavailable");
        this.wasm.parseVerifiedRecapFromSiwe(result.signedMessage);
      } catch {
        throw new Error("OpenKey signedMessage has an invalid ReCap");
      }
    }
    const originalFields = extractImmutableSiweFields(prepared.siwe);
    const signedFields = extractImmutableSiweFields(result.signedMessage);
    if (options?.allowExpirationChange === true) {
      // TC-2276: the request told OpenKey the user may change the expiry, so
      // the signed Expiration Time may differ. Every other immutable field
      // still has to match, and the signed expiry must be one this SDK will
      // run a session on. The helper reports both kinds of refusal.
      // An app-level maximum, when the caller gave one. A function is read now, when the result arrives, so the time a
      // person takes to approve does not count against it.
      const maxExpiresAt = typeof options.maxExpiresAt === "function" ? options.maxExpiresAt() : options.maxExpiresAt;
      const refusal = checkChangedExpiration({
        preparedSiwe: prepared.siwe,
        signedSiwe: result.signedMessage,
        now: Date.now(),
        originalHasRecap,
        ...(maxExpiresAt === undefined ? {} : { maxExpiresAt }),
      });
      if (refusal !== null) {
        throw new Error(`OpenKey signedMessage ${refusal}`);
      }
    } else {
      const changedFields = diffImmutableSiweFields(originalFields, signedFields, {
        originalHasRecap,
      });
      if (changedFields.length > 0) {
        throw new Error(
          `OpenKey signedMessage altered immutable SIWE fields: ${changedFields.join(", ")}`,
        );
      }
    }

    // (4) Capability subset. The widget may narrow the caller's request but
    // MUST NOT introduce (resource, action) pairs the caller never asked for.
    // Both sides are parsed from their `urn:recap:` resources.
    let originalCaps;
    let signedCaps;
    try {
      originalCaps = extractRecapAttenuations(prepared.siwe);
    } catch (err) {
      throw new Error(
        `Failed to decode prepared SIWE recap: ${(err as Error).message}`,
      );
    }
    try {
      signedCaps = extractRecapAttenuations(result.signedMessage);
    } catch (err) {
      throw new Error(
        `Failed to decode OpenKey signedMessage recap: ${(err as Error).message}`,
      );
    }
    const unauthorized = unauthorizedRecapCapabilities(signedCaps, originalCaps);
    if (unauthorized.length > 0) {
      const previewLimit = 5;
      const preview = unauthorized
        .slice(0, previewLimit)
        .map((u) => `${u.resource}::${u.action}`)
        .join(", ");
      const overflow =
        unauthorized.length > previewLimit
          ? ` (and ${unauthorized.length - previewLimit} more)`
          : "";
      throw new Error(
        `OpenKey signedMessage broadened authorization beyond the original request: ${preview}${overflow}`,
      );
    }

    // Structural check: the signed SIWE must reference the expected spaceId.
    // We accept a substring match because the spaceId appears inside the
    // ReCap capability list rather than as a distinct header.
    if (!result.signedMessage.includes(prepared.spaceId)) {
      throw new Error(
        `OpenKey signedMessage does not reference the expected spaceId ${prepared.spaceId}`,
      );
    }

    // (5) `selectedActionKeys` and `permissions` must EXACTLY reflect the
    // capabilities in signedMessage — anything less is a trust boundary
    // violation. Two rules:
    //
    // Rule A (selectedActionKeys covers signedCaps):
    //   If signedMessage grants capabilities beyond the structurally-required
    //   ones (currently `tinycloud.capabilities/read`), then `selectedActionKeys`
    //   MUST include a coverage entry for EVERY (resource, action) pair in
    //   signedCaps. Otherwise the client has no evidence that the SDK-visible
    //   selection matches the ReCap it is about to trust.
    //
    // Rule B (each selectedActionKeys entry is grounded in signedCaps):
    //   Every ID the widget returns must correspond to a real (resource, action)
    //   pair in signedCaps. Broadening rejected.
    //
    // Sol continuation contract: the CANONICAL OpenKey action ID format is
    // FOUR NUL-separated parts: `service\0space\0path\0ability`. The keys of
    // `signedCaps` are the raw ReCap resource URIs — `space` for whole-space
    // grants, or `space/path` when a path is present. The action key is
    // `ability` (e.g. `tinycloud.kv/get`). We build a canonical index of
    // granted authority keyed by the four-part tuple and REJECT
    // selectedActionKeys that do not conform to it. Legacy 2-part
    // `resource\0action` IDs are no longer accepted.
    const grantedPairs = new Set<string>();
    // 4-part index: `${service}\0${space}\0${path}\0${ability}` → canonical
    // resource\0action pair (used to populate the coverage-check set).
    // `service` is derived from the ability's namespace prefix
    // (`tinycloud.kv/get` → `tinycloud.kv`). `space` and `path` are derived
    // from the resource URI by splitting on the first `/` after the
    // `tinycloud:...:name` prefix.
    const grantedFourPartIndex = new Map<string, string>();
    for (const [resource, actions] of Object.entries(signedCaps)) {
      // Sol final continuation contract requirement 1: use the SHARED
      // canonical resource parser so consumer four-part IDs match the
      // producer's IDs byte-for-byte. Prior inline code left the service
      // segment inside `path` (e.g. `path="kv"` for a `<space>/kv`
      // resource), which produced a different ID than OpenKey emits via
      // WASM `parseRecapFromSiwe` (which strips the service segment). The
      // divergence was the actual production round-trip failure Sol cited.
      const { space, path } = parseCanonicalRecapResource(resource);
      for (const action of Object.keys(actions)) {
        // Populate the coverage set with the canonical resource\0action
        // pair so Rule A can check every non-required capability got
        // covered by a matching selectedActionKeys entry.
        grantedPairs.add(`${resource}\0${action}`);
        // Canonical four-part index: derive `service` from the ability
        // prefix. Missing prefix (bare action) is refused server-side
        // in OpenKey — we simply skip it here rather than fabricate a
        // half-form 4-part ID.
        const slashIdx = action.indexOf("/");
        const service = slashIdx > 0 ? action.slice(0, slashIdx) : "";
        if (service) {
          grantedFourPartIndex.set(
            `${service}\0${space}\0${path}\0${action}`,
            `${resource}\0${action}`,
          );
        }
      }
    }

    // Sol MAJOR-5: rich-result `permissions` MUST equal the signed
    // authority for EVERY resource/action pair, including structurally-
    // required capabilities. Removing required capabilities from the
    // coverage set let a widget silently omit them from the reported
    // grants — which is fine for user consent (the user cannot remove
    // them anyway) but a wire-format drift for the SDK's authoritative
    // return value. Callers that build a UI on top of `permissions` end
    // up under-reporting authority when required pairs are absent.
    // Track both the full set (for rich-result equality) and the
    // non-required set (retained for selectedActionKeys Rule A which
    // legitimately does not surface required pairs in the widget UI).
    const isStructurallyRequired = (action: string) =>
      action === "tinycloud.capabilities/read" || action === "capabilities/read";

    const nonRequiredGrantedPairs = new Set<string>();
    for (const pair of grantedPairs) {
      const idx = pair.indexOf("\0");
      const action = idx >= 0 ? pair.slice(idx + 1) : pair;
      if (!isStructurallyRequired(action)) {
        nonRequiredGrantedPairs.add(pair);
      }
    }
    // Sol MAJOR-5: the full granted-pair set — including required
    // capabilities — is what `permissions` must equal exactly.
    const allSignedGrantedPairs = new Set<string>(grantedPairs);

    // Rule B — validate each returned selectedActionKeys entry.
    // Build a set of grounded pairs so we can also enforce Rule A.
    // Sol MAJOR-4: dedupe using the raw key first — duplicates in the
    // client-supplied selection would let a subset be reported as
    // full coverage. Callers must send each ID exactly once.
    const seenRawKeys = new Set<string>();
    for (const rawKey of result.selectedActionKeys) {
      if (seenRawKeys.has(rawKey)) {
        throw new Error(
          `OpenKey selectedActionKeys contains duplicate entry ${rawKey}`,
        );
      }
      seenRawKeys.add(rawKey);
    }
    const selectedResourceActionPairs = new Set<string>();
    for (const rawKey of result.selectedActionKeys) {
      const parts = rawKey.split("\0");
      // Sol continuation contract: OpenKey emits ONLY the canonical
      // four-part `service\0space\0path\0ability` shape. Legacy 2-part
      // IDs are no longer accepted — the previous fallback let a
      // malicious widget forward a `resource\0action` pair that matched
      // by suffix without proving service canonicalization, which
      // silently expanded authority when service short-names collided.
      if (parts.length !== 4) {
        throw new Error(
          `OpenKey selectedActionKeys entry is malformed (expected canonical 4-part service\\0space\\0path\\0ability): ${rawKey}`,
        );
      }
      const canonical = grantedFourPartIndex.get(rawKey);
      if (!canonical) {
        throw new Error(
          `OpenKey selectedActionKeys entry ${rawKey} is not covered by any granted capability`,
        );
      }
      selectedResourceActionPairs.add(canonical);
    }

    // Rule A — every non-required granted pair MUST be covered by at least
    // one selectedActionKeys entry. If nonRequiredGrantedPairs is empty
    // (e.g. bootstrap-only session), we do not require selectedActionKeys
    // to be non-empty. If it is non-empty, the widget must have returned
    // selection metadata for every non-required capability the user was
    // shown; anything else is a UI/wire drift.
    if (nonRequiredGrantedPairs.size > 0) {
      const missingPairs: string[] = [];
      for (const pair of nonRequiredGrantedPairs) {
        if (!selectedResourceActionPairs.has(pair)) {
          missingPairs.push(pair);
        }
      }
      if (missingPairs.length > 0) {
        const previewLimit = 5;
        const preview = missingPairs
          .slice(0, previewLimit)
          .map((p) => p.replace("\0", "::"))
          .join(", ");
        const overflow =
          missingPairs.length > previewLimit
            ? ` (and ${missingPairs.length - previewLimit} more)`
            : "";
        throw new Error(
          `OpenKey selectedActionKeys is missing entries for signedMessage capabilities: ${preview}${overflow}`,
        );
      }
    }

    // Sol MAJOR-4: rich-result permissions MUST exactly equal the signed
    // authority. Strict rules:
    //   1. If the signed SIWE grants any capabilities, `permissions` MUST
    //      cover ALL of them — an empty `permissions` array with a
    //      capability-bearing SIWE is a wire-format drift and is rejected.
    //   2. Every permission entry MUST have a non-empty actions[].
    //   3. Every (permission, action) pair MUST resolve to a real
    //      (resource, action) pair in signedCaps via a CANONICAL
    //      resolution — no substring fallback (which would let a
    //      permission on `space` match a resource on `space/leaked/path`
    //      and silently expand authority to unintended paths).
    //   4. Permission entries MUST be duplicate-free after canonical
    //      normalization; duplicates would let the same authority be
    //      reported twice and mask a missing entry.
    // Sol MAJOR-5: reject empty `permissions` for a capability-bearing
    // SIWE regardless of whether the pairs are structurally required.
    // A signed SIWE with any granted authority MUST come back with a
    // matching non-empty permissions[] — otherwise the SDK cannot
    // reconcile local state with what was actually signed.
    if (
      allSignedGrantedPairs.size > 0 &&
      result.permissions.length === 0
    ) {
      throw new Error(
        "OpenKey permissions is empty but signedMessage carries capabilities — refusing to accept a session without an authoritative grant list",
      );
    }
    const permissionCanonicalKeys = new Set<string>();
    const permissionPairsCovered = new Set<string>();
    for (const perm of result.permissions) {
      const { service, space, path, actions } = perm;
      if (typeof service !== "string" || typeof space !== "string" || typeof path !== "string") {
        throw new Error(
          `OpenKey permissions entry has non-string service/space/path (service=${service}, space=${space}, path=${path})`,
        );
      }
      if (!Array.isArray(actions) || actions.length === 0) {
        throw new Error(
          `OpenKey permissions entry (${service} ${space} ${path}) has empty actions — a capability-bearing entry must list at least one action`,
        );
      }
      const canonicalKey = `${service}\0${space}\0${path}`;
      if (permissionCanonicalKeys.has(canonicalKey)) {
        throw new Error(
          `OpenKey permissions has duplicate entry for (${service} ${space} ${path})`,
        );
      }
      permissionCanonicalKeys.add(canonicalKey);

      // Sol final continuation contract requirement 1: canonical
      // resource resolution matches the shared `parseCanonicalRecapResource`
      // used elsewhere. Two distinct on-wire resource shapes exist:
      //   (a) `tinycloud:pkh:...` spaces derived from the WASM
      //       `prepareSession` `abilities` map. These encode as
      //       `<space>/<short-service>[/<sub-path>]` and the canonical
      //       parser strips the `<short-service>` segment out of the
      //       reported `path`. To match back to the raw ATT resource key
      //       we RECONSTRUCT `<space>/<short>[/<path>]`.
      //   (b) Non-`tinycloud:` URNs (e.g. `urn:tinycloud:encryption:...`)
      //       emitted via `rawAbilities`. Here the resource URI IS the
      //       space verbatim — there is no `<short-service>` segment to
      //       reconstruct. `parseCanonicalRecapResource` returns
      //       `{ space: uri, path: "" }` for these; the matched
      //       resource is just `space`.
      //
      // We refuse the substring fallback that would let a permission on
      // `space` silently match a `<space>/leaked/path` resource.
      let expectedResource: string;
      if (space.startsWith("tinycloud:")) {
        const shortService = service.startsWith("tinycloud.")
          ? service.slice("tinycloud.".length)
          : service;
        expectedResource = path
          ? `${space}/${shortService}/${path}`
          : `${space}/${shortService}`;
      } else {
        // Raw ability resource: URI is the resource key verbatim.
        // A non-empty `path` on a non-tinycloud URI would be a wire
        // shape drift — reject rather than silently permit.
        if (path) {
          throw new Error(
            `OpenKey permissions entry (${service} ${space} ${path}) carries a path on a non-tinycloud: resource URI, which is not a recognized encoding`,
          );
        }
        expectedResource = space;
      }
      let matchedResource: string;
      if (signedCaps[expectedResource] !== undefined) {
        matchedResource = expectedResource;
      } else {
        throw new Error(
          `OpenKey permissions entry (${service} ${space} ${path}) claims grants not confirmed in signedMessage capabilities`,
        );
      }
      const grantedActionsForResource = new Set(
        Object.keys(signedCaps[matchedResource]),
      );
      for (const action of actions) {
        if (typeof action !== "string" || !action) {
          throw new Error(
            `OpenKey permissions entry (${service} ${space} ${path}) has non-string action ${String(action)}`,
          );
        }
        if (!grantedActionsForResource.has(action)) {
          throw new Error(
            `OpenKey permissions entry (${service} ${space} ${path}) claims action ${action} not present in signedMessage capabilities`,
          );
        }
        permissionPairsCovered.add(`${matchedResource}\0${action}`);
      }
    }
    // Sol MAJOR-5: EXACT equality between `permissions` coverage and the
    // signed authority — for every resource/action pair, including
    // structurally-required ones. Any missing or extra pair is a
    // wire-format drift and the SDK refuses to build a session state
    // that does not match the signed bytes byte-for-byte.
    if (allSignedGrantedPairs.size > 0) {
      const missingFromPerms: string[] = [];
      for (const pair of allSignedGrantedPairs) {
        if (!permissionPairsCovered.has(pair)) {
          missingFromPerms.push(pair);
        }
      }
      if (missingFromPerms.length > 0) {
        const previewLimit = 5;
        const preview = missingFromPerms
          .slice(0, previewLimit)
          .map((p) => p.replace("\0", "::"))
          .join(", ");
        const overflow =
          missingFromPerms.length > previewLimit
            ? ` (and ${missingFromPerms.length - previewLimit} more)`
            : "";
        throw new Error(
          `OpenKey permissions is missing entries for signedMessage capabilities: ${preview}${overflow}`,
        );
      }
      const extrasInPerms: string[] = [];
      for (const pair of permissionPairsCovered) {
        if (!allSignedGrantedPairs.has(pair)) {
          extrasInPerms.push(pair);
        }
      }
      if (extrasInPerms.length > 0) {
        const previewLimit = 5;
        const preview = extrasInPerms
          .slice(0, previewLimit)
          .map((p) => p.replace("\0", "::"))
          .join(", ");
        const overflow =
          extrasInPerms.length > previewLimit
            ? ` (and ${extrasInPerms.length - previewLimit} more)`
            : "";
        throw new Error(
          `OpenKey permissions contains entries not present in the signed authority: ${preview}${overflow}`,
        );
      }
    }
    // Retain nonRequiredGrantedPairs reference so tsc doesn't drop it.
    void nonRequiredGrantedPairs;

    return {
      siwe: result.signedMessage,
      jwk: prepared.jwk,
      spaceId: prepared.spaceId,
      verificationMethod: prepared.verificationMethod,
      ...(prepared.warnings === undefined ? {} : { warnings: prepared.warnings }),
    };
  }

  /**
   * Clear persisted session data. With `ownSignature`, a stored session that provably has a different
   * signature (a newer sign-in for the same address) is left alone.
   */
  clearPersistedSession(address?: string, ownSignature?: string): Promise<void> {
    const invalidations: Promise<void>[] = [];
    const targetAddress = address ?? this._address;
    if (targetAddress) {
      invalidations.push(clearPersistedSessionIfOwn(this.sessionStorage, targetAddress, ownSignature));
    }
    for (const pending of this.pendingPersistence) {
      if (pending.address !== targetAddress || pending.signature !== ownSignature) {
        invalidations.push(clearPersistedSessionIfOwn(this.sessionStorage, pending.address, pending.signature));
      }
    }
    return Promise.all(invalidations).then(() => undefined);
  }

  /**
   * Check if a session is persisted for an address.
   */
  isSessionPersisted(address: string): boolean {
    return this.sessionStorage.exists(address);
  }

  /**
   * Request a signature based on the configured strategy.
   */
  private async requestSignature(request: SignRequest): Promise<string> {
    switch (this.signStrategy.type) {
      case "auto-sign":
        return this.signer.signMessage(request.message);

      case "auto-reject":
        throw new Error("Sign request rejected by auto-reject strategy");

      case "callback": {
        const response = await this.signStrategy.handler(request);
        if (!response.approved) {
          throw new Error(
            response.reason ?? "Sign request rejected by callback",
          );
        }
        // If callback provides signature, use it; otherwise sign with signer
        return (
          response.signature ?? (await this.signer.signMessage(request.message))
        );
      }

      case "event-emitter": {
        return this.requestSignatureViaEmitter(
          request,
          this.signStrategy.emitter,
          this.signStrategy.timeout ?? 60000,
        );
      }

      default:
        throw new Error(
          `Unknown sign strategy: ${(this.signStrategy as any).type}`,
        );
    }
  }

  /**
   * Request signature via event emitter with timeout.
   */
  private requestSignatureViaEmitter(
    request: SignRequest,
    emitter: EventEmitter,
    timeout: number,
  ): Promise<string> {
    return new Promise((resolve, reject) => {
      const timeoutId = setTimeout(() => {
        reject(new Error("Sign request timed out"));
      }, timeout);

      const respond = async (response: SignResponse) => {
        clearTimeout(timeoutId);
        if (!response.approved) {
          reject(
            new Error(response.reason ?? "Sign request rejected via emitter"),
          );
        } else {
          // If response provides signature, use it; otherwise sign with signer
          const signature =
            response.signature ??
            (await this.signer.signMessage(request.message));
          resolve(signature);
        }
      };

      emitter.emit("sign-request", request, respond);
    });
  }
}
