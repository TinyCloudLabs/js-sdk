/**
 * TinyCloudWeb — thin browser wrapper around TinyCloudNode.
 *
 * All core logic (auth, services, delegations) is handled by TinyCloudNode.
 * This wrapper provides:
 * - Browser-specific adapters (wallet signer, notifications, WASM bindings)
 * - The familiar TinyCloudWeb public API surface
 * - Static receiveShare() using browser WASM
 *
 * @packageDocumentation
 */

import { assertRequestedRestoreAccount, requestedRestoreAccount, SessionAccountMismatchError } from "./restoreAccount";
import {
  activateCompactRuntimeDelegation as activateCompactRuntimeDelegationOnNode,
  activateValidatedRuntimeDelegation as activateValidatedRuntimeDelegationOnNode,
  RuntimeDelegationRejectedError,
  TinyCloudNode,
  TinyCloudNodeConfig,
  wireOpenKeyAuthorize,
  isHostedOwnerProofRefusal,
  type OpenKeyAuthorizeTinyCloud,
  type PreparedOpenKeyAuthorization,
  type BootstrapWarning,
  type DelegateToOptions,
  type DelegateToResult,
  type ISessionStorage,
  type PersistedSessionData,
  type SignStrategy,
  type ValidatedRuntimeDelegation,
  type UnifiedOwnerRootInput,
  type UnifiedOwnerRootReceipt,
  type RegisterPolicyV3Input,
  type RegisterPolicyV3Receipt,
  type CreateTeamSpaceInput,
  type GrantCredentialAccessInput,
  type JoinTeamSpaceInput,
  type TeamSpaceMembership,
  refuseCaveated,
} from "@tinycloud/node-sdk/core";
import type { CredentialAccessGrant, TeamSpace } from "@tinycloud/sdk-core";
import type { NodeSignOutStatus } from "@tinycloud/node-sdk";
import {
  resolveReplicationConfig,
  validateReplicationConfig,
  type LocalCopyPurgeFailedEvent,
} from "./replica-wiring";
import {
  invalidateOwnSession,
  IKVService,
  ISQLService,
  IDuckDbService,
  IDataVaultService,
  ISecretsService,
  ISpaceService,
  ISpace,
  ISharingService,
  ICapabilityKeyRegistry,
  IHooksService,
  IEncryptionService,
  DelegationManager,
  Delegation,
  DelegationRevocationReceipt,
  CreateDelegationParams,
  Result,
  DelegationError,
  DelegationResult,
  ClientSession,
  type ClientSignInResult,
  type SignInResult,
  Extension,
  type TelemetryConfig,
  type RetryPolicy,
  ISpaceCreationHandler,
  type Manifest,
  type ComposedManifestRequest,
  type AccountService,
  type ResolvedDelegate,
  type PermissionEntry,
  type ResourceCapability,
  type NetworkDescriptor,
  type CreateOwnerDelegationParams,
  type OwnerDelegationReceipt,
  type LocalNodeIdentityStore,
  type OnNodeNotFound,
  type RegistrySequenceStore,
  SignInOptions,
  ACCOUNT_MANIFEST_PERMISSIONS,
  isFirstPartyOrigin,
  AccountSetupRequiredError,
  genericAppId,
  warnOnceWithoutAppHost,
  composeManifestRequest,
  manifestReadsSecrets,
  manifestUsesOwnerPlaceholder,
  pkhDid,
  resolveManifestOwner,
  createLocalStorageLocalNodeIdentityStore,
  createLocalStorageRegistrySequenceStore,
  createLocalStorageRegistryCacheStore,
  DEFAULT_TINYCLOUD_LOCATION_REGISTRY_URL,
  registryOwnerKeyV2,
  unregisteredSpaceNameFromError,
  type RegistryCacheStore,
  type RegistryVerdictCache,
  type ResolveOwnerHostsOptions,
  type StorageFullEvent,
  type IStorageService,
  type ActiveNodeInfo,
} from "@tinycloud/sdk-core";
import type { BiometricsClient, BiometricsGrant } from "@tinycloud/sdk-core";
import { routingFailure } from "@tinycloud/sdk-services";
import type {
  EnsureOwnerRegistryRecordOptions,
  OwnerRegistryRecordState,
  RegistryClearOutcome,
  RegistryPublishOutcome,
  RegistryRepairOutcome,
} from "../registry-publish";
import { closeActiveModal, showPermissionRequestModal } from "../notifications/lazy-prompts";
import { applyLegacyNotificationKeys } from "../notifications/legacy-config";
import {
  requestPermissionsCore,
  validateAdditionalPermissions,
  type RequestPermissionsOptions,
} from "./requestPermissionsCore";
import { openKeySignPresentation, type OpenKeySignPresentation } from "./openKeySignPresentation";
import {
  isPermissionPromptSuppressed,
  suppressPermissionPromptFor30Days,
} from "./permissionPromptSuppression";
import {
  clientSessionFromPersisted,
  restoreDataFromPersisted,
} from "./browserSessionPersistence";
import { WebSecretsService } from "./WebSecretsService";
import {
  type BrowserProvider,
  type BrowserWalletProvider,
} from "../adapters/browserProvider";

import { BrowserWalletSigner } from "../adapters/BrowserWalletSigner";
import { BrowserNotificationHandler } from "../adapters/BrowserNotificationHandler";
import { registerUiClient, type TinyCloudUI, type UiClientHandle, type UiConfig } from "../ui";
import type { ToastSink } from "../ui/toast-store";
import { BrowserWasmBindings } from "../adapters/BrowserWasmBindings";
import { BrowserENSResolver } from "../adapters/BrowserENSResolver";
import {
  BrowserSessionStorage,
  type BrowserSessionLoadResult,
} from "../adapters/BrowserSessionStorage";
import { isElevatedResource, isPanelResourceSet, isRememberableResourceSet, isSecretKeyGrant, isSecretKeyResourceSet, rememberAskedGrants, rememberRuntimeGrants, reuseRuntimeGrants, serializeRuntimeGrantMutation, storedGrantAskers, type RuntimeGrantStore } from "./runtimeGrantPersistence";
import { RPCProviders, ClientConfig, Extension as ExtensionType } from "../providers";
import { resolveSpaceCreationHandler } from "../authorization/WebSpaceCreationHandler";
import { resolveOpenKeySigningKey, type OpenKeyConnection } from "../openkey-signing-key";
import type { NotificationConfig } from "../notifications/types";
import type { PortableDelegation, DelegatedAccess, SpaceHosting } from "@tinycloud/node-sdk/core";
import { CredentialsService } from "../credentials";
import { ShareReceiverService, type ShareReceiverServiceOptions } from "../share";
import { markWithoutWallet } from "../wallet-session";

declare global {
  interface Window {
    ethereum?: any;
  }
}

/** The SIWE domain outside a browser when the app sets no `domain`. */
const DOMAIN_WITHOUT_HOST = "app.tinycloud.xyz";

// Config

/**
 * Signs a message for a runtime permission grant; see `TinyCloudWeb.setRuntimePermissionSigner`. A signer set with
 * `{ openKey: true }` also receives the `presentation` to pass on to OpenKey's approval; display-only, never signed.
 */
export interface RuntimePermissionSigner {
  signMessage(message: string, presentation?: OpenKeySignPresentation): Promise<string>;
}

/**
 * The byte-exact message signing the OpenKey SDK's `OpenKey` class offers beside `authorizeTinyCloud`. The SDK always sends a `keyId`.
 * `signMessagePresentation` is 1 on an OpenKey SDK that accepts a `presentation` on the request.
 */
interface OpenKeyMessageSigner extends OpenKeyConnection {
  readonly signMessagePresentation?: number;
  signMessage?: (
    request: { message: string; keyId: string; presentation?: OpenKeySignPresentation },
    opts?: { mode?: "iframe" | "popup" | "redirect" },
  ) => Promise<{ signature: string }>;
}

function isOpenKeyProvider(provider: unknown): boolean {
  if (provider === null || typeof provider !== "object") return false;
  const candidate = provider as { isOpenKey?: unknown; isOpenKeyProvider?: unknown; constructor?: { name?: unknown } };
  if (candidate.isOpenKey === true || candidate.isOpenKeyProvider === true) return true;
  const name = candidate.constructor?.name;
  return name === "OpenKeyProvider" || name === "OpenKeyEIP1193Provider";
}

/**
 * `@openkey/sdk`'s account setup (0.13.0-beta.5 and later): opens OpenKey's own setup page, where the owner sets the
 * account up and OpenKey publishes its registry record. Rejects when the owner cancels or setup does not finish.
 * Newer clients resolve `skipped` when the owner chose Skip: nothing was written and the app goes on without setup.
 */
interface OpenKeyAccountSetup {
  setupAccount?: (opts: { keyId: string }) => Promise<{ outcome: "published" | "present" | "skipped" }>;
}

export type SpaceRegistrationOutcome = "published" | "present" | "skipped";

export interface SpaceRegistrationRequestOptions {
  spaceName: string;
  keyId?: string;
}

export interface SpaceRegistrationResult {
  outcome: SpaceRegistrationOutcome;
}

interface OpenKeySpaceRegistrar {
  registerSpace(opts: SpaceRegistrationRequestOptions): Promise<SpaceRegistrationResult>;
}

/** An OpenKey key as `connect()` (`lastAuth`) or the sign-in continuation's identity names it. */
type OpenKeyKeyLike = { readonly keyId?: unknown; readonly keyType?: unknown; readonly address?: unknown };

interface OpenKeyProviderLike {
  readonly isOpenKey?: unknown;
  readonly isOpenKeyProvider?: unknown;
  getOpenKeyClient?: () => (OpenKeyAuthorizeTinyCloud & Partial<OpenKeySpaceRegistrar> & {
    readonly lastAuth?: OpenKeyKeyLike | null;
  }) | undefined;
  getAuth?: () => OpenKeyKeyLike | null | undefined;
  registerSpace?: (opts: { spaceName: string }) => Promise<SpaceRegistrationResult>;
}

/** The client's connected key; a `lastAuth` getter that throws reads as not connected. */
function readOpenKeyAuth(client: OpenKeyAuthorizeTinyCloud): OpenKeyKeyLike | undefined {
  try {
    const auth = "lastAuth" in client ? client.lastAuth : undefined;
    return auth !== null && typeof auth === "object" ? auth : undefined;
  } catch {
    return undefined;
  }
}

/**
 * Configuration for TinyCloudWeb.
 *
 * Extends ClientConfig with browser-specific options.
 */
export interface Config extends ClientConfig {
  /** Require TCW2 incoming network-key wraps, not signed receiver responses. Disabled by default. */
  requireKeyWrapV2?: boolean;
  /**
   * How long an encrypt may reuse the key or network descriptor it last read, in
   * milliseconds, at most one minute. Default `0`: each encrypt reads the current one.
   */
  encryptDescriptorCacheTtlMs?: number;
  /** Refuse explicitly designated legacy plaintext columns. Disabled by default. */
  strictEncryption?: boolean;
  /**
   * OpenKey authorize-sign client. Requires @openkey/sdk >=0.13.0-beta.9; popup is the default mode.
   *
   * `expiryChangeable: true` asks OpenKey to let the user change the session expiry in the approval. The SDK then
   * accepts the changed expiry and builds the session with the SIGNED value. It is a pass-through: `@openkey/sdk`
   * >= 0.13.0 (beta: 0.13.0-beta.0) forwards it; it is inert on 0.12.x, so the expiry stays as requested.
   *
   * On a third-party site, an owner with no registry record is refused before OpenKey is asked to approve anything, or,
   * for an app that asks only for its own `applications` space, after the approval when the default node does not host
   * that space (the hosted-owner proof). With `@openkey/sdk` >= 0.13.0-beta.5 (`setupAccount`) and a managed OpenKey key,
   * `signIn()` then opens OpenKey's account setup, and once the owner has set the account up it signs in again, which
   * OpenKey asks the owner to approve. In popup mode, if the browser blocks that popup, it asks in OpenKey's frame
   * instead. When the owner cancels, chooses Skip (`outcome: "skipped"`) or setup fails, for wallet keys and older
   * clients, and for any other refusal after the approval, `signIn()` rejects with the `AccountSetupRequiredError` as
   * before, and OpenKey is not asked to approve again; a third-party sign-in needs a set-up account.
   */
  openkey?: {
    client: OpenKeyAuthorizeTinyCloud;
    mode?: "iframe" | "popup" | "redirect";
    /**
     * The `host` the OpenKey client was created with (default `https://openkey.so`). A biometrics grant is accepted,
     * and `biometrics()` calls its `invokeUrl`, only on this host's API origin (`https://api.openkey.so` by default).
     */
    host?: string;
    expiryChangeable?: boolean;
    /**
     * With `expiryChangeable`: the latest expiry you will accept. A signed expiry beyond it is refused before the
     * session is built or stored. Epoch MILLISECONDS or a `Date`; a function is called when the approval comes back, so
     * a slow approval does not count against it. It is never sent to OpenKey. It limits a CHANGED expiry only, so keep
     * `sessionExpirationMs` within it.
     */
    maxExpiresAt?: number | Date | (() => number | Date);
  };
  /** Notifications. `throwErrors` rethrows each error's raw message asynchronously, once per burst of identical errors (200 ms window). It applies unless `ui: false` or `ui.toasts: false`, which turn off toasts and throws together, as the old `popups: false` did; `ui.button: false` leaves throws on. Toast placement and visibility are set through `ui`. */
  notifications?: NotificationConfig;

  /** Optional prefix for KV service keys */
  kvPrefix?: string;

  /** Prefix for space names when creating spaces */
  spacePrefix?: string;
  /** Local KV replication. Off unless set; node-sdk validates the config and owns the storage. */
  replication?: TinyCloudNodeConfig["replication"];

  /** Explicit host hints for owners absent from both registry namespaces. Signed v2 entries select their own hosts. */
  tinycloudHosts?: string[];
  /** TinyCloud location registry URL. Default: https://registry.tinycloud.xyz. */
  tinycloudRegistryUrl?: string | null;
  /** Host hint for owners absent from both v2 and v1 registries. Default https://node.tinycloud.xyz; null disables onboarding. */
  newUserHost?: string | null;
  /** Explicit wallet-owner signing for private share placement. */
  sharePlacementSigner?: (message: string) => Promise<string>;
  /** Chain ID used to distinguish a v1-only owner from an owner with no registry entry. Default 1. */
  registryChainId?: number;
  /** Highest signed v2 sequence seen per owner. Default: a `localStorage`-backed store. */
  registrySequenceStore?: RegistrySequenceStore;
  /** Exact signed responses in browser storage, reverified on every routing read. */
  registryCacheStore?: RegistryCacheStore;
  /** Called after an actual cached-settings or default-node fallback. */
  onRegistryFallback?: TinyCloudNodeConfig["onRegistryFallback"];
  /** Called only when no host resolves for a genuinely unregistered owner. */
  onNodeNotFound?: OnNodeNotFound;
  /** Probe local nodes only for owners absent from both registry namespaces. Default: true. */
  autoDiscoverLocalNode?: boolean;
  /** Local loopback node URL to probe. Omit to avoid probing loopback. */
  localNodeUrl?: string;
  /** Known `*.local.tinycloud.link` subdomain name, probed directly. */
  localLinkName?: string;
  /** Expected local node DID. A locally-discovered node whose DID differs is rejected. */
  expectedNodeDid?: string;
  /**
   * Pin store for trust-on-first-use local node identity verification.
   * Defaults to a `localStorage`-backed store (namespaced, falls back to
   * in-memory when `localStorage` is unavailable).
   */
  localNodeIdentityStore?: LocalNodeIdentityStore;
  /** Optional on-chain location registry resolver (overrides off-chain registry when non-null). */
  onChainResolver?: ResolveOwnerHostsOptions["onChainResolver"];

  /**
   * How the user's space is created on sign-in when it does not exist yet.
   *
   * - unset (default): confirm in a `<tinycloud-space-modal>` dialog first.
   * - `true`: create it without asking. No dialog is shown, so sign-in cannot
   *   block on one.
   * - `false`: never create it. Sign-in continues without a primary space,
   *   which is what you want when the app only ever uses delegated spaces.
   *
   * Ignored when {@link Config.spaceCreationHandler} is set.
   */
  autoCreateSpace?: boolean;

  /** Space creation handler (default: ModalSpaceCreationHandler) */
  spaceCreationHandler?: ISpaceCreationHandler;

  /**
   * How long the default space-creation dialog waits for the user before
   * failing sign-in, in milliseconds (default: 120000). Only applies when the
   * modal handler is in use.
   */
  spaceCreationTimeoutMs?: number;

  /** Session expiration time in milliseconds (default: 7 days, `EXPIRY.SESSION_MS`) */
  sessionExpirationMs?: number;

  /** Persist browser sessions so signIn() can restore before prompting. Default true. */
  persistSession?: boolean;
  /** Custom session storage implementation. */
  sessionStorage?: ISessionStorage;
  /** Enable first-party account bootstrap. Defaults on only at approved first-party page origins; false also omits implicit account and capabilities-read grants. */
  autoBootstrapAccount?: boolean;
  /** Browser storage key prefix for isolating apps/environments. */
  sessionStorageKeyPrefix?: string;

  /** SIWE domain (default: window.location.host in browser, app.tinycloud.xyz otherwise) */
  domain?: string;

  /** Shorthand for passing a Web3 provider */
  provider?: any;

  /**
   * App manifest used for sign-in and escalation flows. When set,
   * the SIWE recap issued at sign-in covers the union of the app's
   * own permissions and every manifest-declared delegation's
   * permissions — which is what enables
   * `tcw.delegateTo(manifestDeclaredDid, permissions)` to run via
   * the session-key UCAN path (no wallet prompt).
   *
   * When provided, {@link TinyCloudWeb.requestPermissions} uses the
   * manifest's `name` and `icon` to title the permission modal. The
   * manifest is forwarded into the underlying {@link TinyCloudNode}
   * so `signIn()` drives its SIWE recap from it directly.
   *
   * Without this or `capabilityRequest`, `signIn()` asks only for the app's
   * own folder (`applications/<reversed host>/`, KV and SQL, 7 days) and
   * logs a console warning.
   */
  manifest?: Manifest | Manifest[];
  /** Pre-composed manifest request. Takes precedence over `manifest`. */
  capabilityRequest?: ComposedManifestRequest;
  /** Strategy for TinyCloud root signature requests. */
  signStrategy?: SignStrategy;
  /** Include implicit account registry/bootstrap authority. First-party only; false or autoBootstrapAccount:false disables it. Third-party origins always omit it. */
  includeAccountRegistryPermissions?: boolean;
  /** Default-off service telemetry. */
  telemetry?: TelemetryConfig;
  /** Retry of node busy/timeout answers; `{ maxAttempts: 1 }` disables it. See {@link RetryPolicy}. */
  retryPolicy?: Partial<RetryPolicy>;
  /** Accountless share receiver transport and session-custody configuration. */
  shareReceiver?: ShareReceiverServiceOptions;
  /** Floating button, panel, and toasts. `false` creates no host, button, toasts, or listeners. See {@link UiConfig}. */
  ui?: UiConfig | false;

  /**
   * Notified on every error from {@link TinyCloudWeb.ensureOwnerRegistryRecord},
   * {@link TinyCloudWeb.inspectOwnerRegistryRecord} and
   * {@link TinyCloudWeb.repairOwnerRegistryRecord} (verdict lookup, signer resolution,
   * registry 4xx/5xx). Hosts can fold it into their own
   * telemetry. The method's return value carries the outcome.
   */
  onRegistryPublishError?: (error: unknown) => void;
}

/**
 * Result of {@link TinyCloudWeb.requestPermissions}. On approve, `session`
 * is the current session that received the runtime permission delegation.
 * On decline, `session` is omitted so callers can branch on `approved`.
 */
export interface RequestPermissionsResult {
  approved: boolean;
  session?: ClientSession;
  delegations?: readonly PortableDelegation[];
}

/**
 * `account.setup.pending`: the owner signed in, but has no account record yet (TC-4344). Their own space is hosted, so
 * nothing is blocked; OpenKey can set the account up in one step.
 */
export interface AccountSetupPendingEvent {
  /** The signed-in owner's address. */
  readonly address: string;
  /**
   * Opens OpenKey's account setup for the signing key. Call it from a click: it opens a window. Resolves true once
   * OpenKey reports the account set up; false when the owner closed it or chose Skip, or the owner signed out or
   * changed since. Never rejects. The current session keeps working either way.
   */
  finishSetup(): Promise<boolean>;
}

export type SessionRestoreStatus =
  | "idle"
  | "disabled"
  | "restoring"
  | "restored"
  | "missing"
  | "expired"
  | "corrupt"
  | "storage-unavailable"
  | "restore-failed"
  | "stale"
  | "logging-in";

export interface SessionRestoreResult {
  status: Exclude<SessionRestoreStatus, "idle" | "restoring" | "logging-in">;
  session?: ClientSession;
  error?: Error;
}


// Share Link Utilities (static, no auth required)

/** A session storage that can fence a signed-out session and record OpenKey session markers (BrowserSessionStorage); others rely on in-memory state. */
export type FenceCapableStorage = ISessionStorage & {
  markSignedOut?: (address: string, signature: string) => void;
  isSignedOut?: (address: string, signature: string) => boolean;
  markOpenKeySession?: (address: string, signature: string) => void;
  isOpenKeySession?: (address: string, signature: string) => boolean;
};


/**
 * Result of receiving a share link.
 */
export interface ShareReceiveResult<T = unknown> {
  data: T;
  delegation: Delegation;
  path: string;
  spaceId: string;
  /** Identity-checked registry destination where the verified parent was activated. */
  host: string;
}

// TinyCloudWeb

export class TinyCloudWeb {
  private openkeySignInInFlight = 0;
  private prepareSignInToken = 0;
  /** Time bound for the background hosting probe. */
  private spaceHostingCapMs = 5_000;
  private restoredNetworkWork?: {
    hosting: Promise<void>;
    grants: Promise<void>;
    cachedHosting: SpaceHosting;
    isCurrent(): boolean;
  };
  private preparedSignIn?: {
    node: TinyCloudNode;
    request: PreparedOpenKeyAuthorization;
    createdAt: number;
    signOuts: number;
  };

  private invalidatePreparedSignIn(): void {
    this.prepareSignInToken++;
    this.preparedSignIn = undefined;
  }
  /** The connected wallet's raw EIP-1193 provider. */
  public provider!: BrowserProvider;

  /** The normalized EIP-1193 provider used by the SDK. */
  public eip1193Provider!: BrowserProvider;

  /** Supported RPC Providers */
  public static RPCProviders = RPCProviders;

  /** Underlying TinyCloudNode (created after WASM init) */
  private _node: TinyCloudNode | null = null;
  private readonly uiClient: UiClientHandle;
  /** Listeners for the own-storage episode, forwarded from the current node. */
  private readonly storageEpisodeListeners = new Set<() => void>();
  /** Listeners for a delegated owner's storage being found full, forwarded from the current node. */
  private readonly delegatedStorageListeners = new Set<() => void>();
  /** The episode the UI reads. Lazy: the node is created after UI registration. */
  private readonly uiStorageEpisode = {
    current: () => this._node?.storageEpisode.current(),
    subscribe: (listener: () => void) => {
      this.storageEpisodeListeners.add(listener);
      return () => {
        this.storageEpisodeListeners.delete(listener);
      };
    },
    subscribeDelegated: (listener: () => void) => {
      this.delegatedStorageListeners.add(listener);
      return () => {
        this.delegatedStorageListeners.delete(listener);
      };
    },
  };

  /** Shows a toast in this instance's host. Returns false when nothing was shown. */
  private readonly showToast: ToastSink = (request) => this.uiClient.toast(request);

  /** Browser notification handler */
  private notificationHandler: BrowserNotificationHandler;

  /** Browser WASM bindings */
  private wasmBindings: BrowserWasmBindings;

  /** Browser wallet signer */
  private walletSigner?: BrowserWalletSigner;
  private sessionStorage?: ISessionStorage;
  private _sessionRestoreStatus: SessionRestoreStatus = "idle";
  /** Incremented by signOut; a sign-in that started before it does not complete. */
  private signOutCount = 0;
  /** The signer set with `setRuntimePermissionSigner`, with the session it was set for. */
  private runtimeSigner?: { readonly signer: RuntimePermissionSigner; readonly address: string; readonly signOuts: number; readonly openKey: boolean };
  /** Set when the active session was established or restored from an OpenKey sign-in. */
  private openKeySession?: { readonly address: string; readonly signOuts: number };
  private signOutInFlight = 0;
  private signOutOperation?: { node?: TinyCloudNode; remote?: Promise<void>; result: Promise<void> };
  /** The node the latest sign-out ended; it holds that sign-out's node status. */
  private signedOutNode?: TinyCloudNode;
  private persistedRestoreBlocked = false;
  private signOutCleanupFailed = false;
  private remoteSignOutTimeoutMs = 3000;
  private readonly pendingRestoreAddresses = new Map<string, number>();
  private _secrets = new Map<string, ISecretsService>();
  private _credentialsService?: CredentialsService;
  private _shareReceiverService?: ShareReceiverService;
  private readonly storageFullHandlers = new Set<(event: StorageFullEvent) => void>();
  private readonly purgeFailedHandlers = new Set<(event: LocalCopyPurgeFailedEvent) => void>();
  private readonly accountSetupHandlers = new Set<(event: AccountSetupPendingEvent) => void>();
  /** The setup the account-setup toast's button runs: the latest sign-in's offer, which refuses once that session ends. */
  private latestAccountSetupOffer?: () => Promise<boolean>;
  private registryVerdictCache?: RegistryVerdictCache;
  private registryCacheStore?: RegistryCacheStore;
  private readonly spaceRegistrationInFlight = new Map<string, Promise<boolean>>();
  private readonly ensureOwnedSpaceHostedInFlight = new Map<string, Promise<string>>();

  /** Promise that resolves when WASM + node are ready */
  private _initPromise: Promise<void>;

  /** User config */
  private config: Config;

  /**
   * App manifest stored from config (or updated via `setManifest`).
   *
   * `requestPermissions` reads this for the modal title/icon. `_init`
   * forwards this value into the underlying {@link TinyCloudNode} so
   * `signIn()` drives its SIWE recap from the manifest. `setManifest`
   * mirrors any post-construction updates onto the node so the next
   * sign-in picks them up.
   */
  private _manifest?: Manifest | Manifest[];
  private _capabilityRequest?: ComposedManifestRequest;

  private resetSessionScopedCaches(): void {
    this._secrets.clear();
  }

  /**
   * Test hook — override the modal shower and sign-in function used by
   * {@link requestPermissions}. Not part of the public API. Tests set
   * these via `(tcw as any)._testHooks = { ... }` so they can exercise
   * the escalation control flow without a real DOM or wallet.
   *
   * @internal
   */
  private _testHooks?: {
    showModal?: (opts: {
      appName: string;
      appIcon?: string;
      additional: PermissionEntry[];
    }) => Promise<{
      approved: boolean;
      suppressPromptFor30Days?: boolean;
    }>;
    hasRuntimePermissions?: (additional: PermissionEntry[]) => boolean;
    grantPermissions?: (
      additional: PermissionEntry[],
      options?: RequestPermissionsOptions,
    ) => Promise<readonly PortableDelegation[] | void>;
  };

  constructor(callerConfig: Config = {}) {
    const config = applyLegacyNotificationKeys(callerConfig);
    validateReplicationConfig(config);
    this.config = config;
    this._manifest = config.manifest;
    this._capabilityRequest = config.capabilityRequest;

    this.uiClient = registerUiClient({
      ui: config.ui,
      source: {
        signedIn: () => this._node?.session !== undefined,
        waitForAccountRegistrySync: () => this._node?.waitForAccountRegistrySync() ?? Promise.resolve(),
        storage: { status: () => this.storage.status() },
        storageEpisode: this.uiStorageEpisode,
        canRequestPermissions: () => this.canRequestPanelPermissions(),
        requestPermissions: (entries, options) => this.requestPanelPermissions(entries, options),
        signOut: this.signOut,
      },
      manifestAppId: () => {
        const manifest = this._manifest;
        const fromManifest = (Array.isArray(manifest) ? manifest[0] : manifest)?.app_id;
        return fromManifest ?? this._capabilityRequest?.manifests[0]?.app_id;
      },
      manifestName: () => ((Array.isArray(this._manifest) ? this._manifest[0] : this._manifest) ?? this._capabilityRequest?.manifests[0])?.name,
    });

    // Initialize browser notification handler
    // With `notifications.throwErrors`, error events rethrow even when no toast is shown.
    this.notificationHandler = new BrowserNotificationHandler(
      this.showToast,
      this.config.notifications?.throwErrors === true && this.config.ui !== false && this.config.ui?.toasts !== false,
    );

    // Create browser WASM bindings
    this.wasmBindings = new BrowserWasmBindings();

    if (config.persistSession !== false) {
      this.sessionStorage =
        config.sessionStorage ??
        new BrowserSessionStorage({
          keyPrefix: config.sessionStorageKeyPrefix,
        });
    }

    // Set up browser wallet signer if provider given
    const providerDriver = config.provider ?? config.providers?.web3?.driver ?? config.openkey?.client.getContinuationProvider?.();
    if (providerDriver) {
      this.walletSigner = new BrowserWalletSigner(providerDriver);
      this.provider = this.walletSigner.getProvider();
      this.eip1193Provider = this.provider;
    }

    // Start async initialization (WASM + TinyCloudNode creation)
    this._initPromise = this._init();
  }

  private bootstrapSignInPolicy() {
    const firstParty = isFirstPartyOrigin(typeof window === "undefined" ? undefined : window.location?.origin);
    const enabled = firstParty && this.config.autoBootstrapAccount !== false;
    return {
      autoBootstrapAccount: enabled,
      includeAccountRegistryPermissions: enabled && this.config.includeAccountRegistryPermissions !== false,
      includeImplicitCapabilitiesRead: enabled,
      requireExistingAccount: !firstParty,
    };
  }

  /** Outside a browser, an app with no domain and no manifest gets the folder every such app shares. */
  private warnIfWithoutAppHost(): void {
    if (this._manifest !== undefined || this._capabilityRequest !== undefined) return;
    if (this.config.domain !== undefined || this.config.siweConfig?.domain !== undefined) return;
    if (typeof window !== "undefined" && window.location?.host) return;
    warnOnceWithoutAppHost(genericAppId(DOMAIN_WITHOUT_HOST));
  }

  /**
   * Async initialization: ensure WASM is ready, then create TinyCloudNode.
   * @internal
   */
  private async _init(): Promise<void> {
    await this.wasmBindings.ensureInitialized();
    let registryVerdictCache: TinyCloudNodeConfig["registryVerdictCache"];
    try {
      const { createRegistryVerdictCache } = await import("../registry-verdict-cache-entry");
      registryVerdictCache = createRegistryVerdictCache();
    } catch {
      console.warn("Registry cache unavailable; using uncached routing.");
    }
    const registryCacheStore = this.config.registryCacheStore ?? createLocalStorageRegistryCacheStore();
    this.registryVerdictCache = registryVerdictCache;
    this.registryCacheStore = registryCacheStore;
    const loc = typeof window !== 'undefined' ? window.location : undefined;

    const nodeConfig: TinyCloudNodeConfig = {
      requireKeyWrapV2: this.config.requireKeyWrapV2 ?? false,
      encryptDescriptorCacheTtlMs: this.config.encryptDescriptorCacheTtlMs,
      strictEncryption: this.config.strictEncryption ?? false,
      host: this.config.tinycloudHosts?.[0],
      tinycloudRegistryUrl: this.config.tinycloudRegistryUrl,
      ...(this.config.openkey?.host === undefined ? {} : { openKeyHost: this.config.openkey.host }),
      newUserHost: this.config.newUserHost,
      sharePlacementSigner: this.config.sharePlacementSigner,
      registryChainId: this.config.registryChainId,
      registrySequenceStore:
        this.config.registrySequenceStore ??
        createLocalStorageRegistrySequenceStore(),
      registryCacheStore,
      registryVerdictCache,
      onNodeNotFound: this.config.onNodeNotFound,
      onRegistryFallback: this.config.onRegistryFallback,
      autoDiscoverLocalNode: this.config.autoDiscoverLocalNode,
      localNodeUrl: this.config.localNodeUrl,
      localLinkName: this.config.localLinkName,
      expectedNodeDid: this.config.expectedNodeDid,
      localNodeIdentityStore:
        this.config.localNodeIdentityStore ??
        createLocalStorageLocalNodeIdentityStore(),
      onChainResolver: this.config.onChainResolver,
      domain: this.config.domain ?? loc?.host ?? DOMAIN_WITHOUT_HOST,
      uri: this.config.domain === undefined ? loc?.origin : undefined,
      prefix: this.config.spacePrefix,
      autoCreateSpace: this.config.autoCreateSpace ?? true,
      sessionExpirationMs: this.config.sessionExpirationMs,
      sessionStorage: this.sessionStorage,
      notificationHandler: this.notificationHandler,
      wasmBindings: this.wasmBindings,
      nonce: this.config.nonce,
      siweConfig: this.config.siweConfig,
      // Forward the manifest into the node-sdk layer. This is what
      // finally wires up the manifest-driven sign-in flow end-to-end:
      // TinyCloudWeb.Config.manifest → TinyCloudNode → NodeUserAuthorization,
      // where `resolveManifest` + `manifestAbilitiesUnion` produce the
      // actual `abilities` map passed to `prepareSession`.
      manifest: this._manifest,
      capabilityRequest: this._capabilityRequest,
      signStrategy: this.config.signStrategy,
      ...this.bootstrapSignInPolicy(),
      // TC-4082: outside first-party origins an owner with no registry record may sign in once the default node is
      // shown to host their own `applications` space; the node-sdk refuses anything else.
      allowHostedOwnerProof: this.bootstrapSignInPolicy().requireExistingAccount,
      telemetry: this.config.telemetry,
      retryPolicy: this.config.retryPolicy,
    };
    const resolved = await resolveReplicationConfig(this.config, this.walletSigner);
    if (resolved) nodeConfig.replication = resolved;

    // Wire up signer if available
    if (this.walletSigner) {
      nodeConfig.signer = this.walletSigner;
      nodeConfig.ensResolver = new BrowserENSResolver(this.provider);
    }

    // Space creation handler.
    //
    // Do NOT unconditionally install the modal handler here: node-sdk gives an
    // explicit handler precedence over `autoCreateSpace`, so always setting one
    // made `autoCreateSpace` dead config in the browser and forced every app
    // through a dialog it may have opted out of.
    nodeConfig.spaceCreationHandler = resolveSpaceCreationHandler({ ...this.config, toast: this.showToast, promptScope: this.uiClient.promptScope });

    this._node = new TinyCloudNode(nodeConfig);
    this._node.on("storage.full", (event) => {
      for (const handler of this.storageFullHandlers) {
        try {
          handler(event);
        } catch (error) {
          console.error('Error in "storage.full" handler:', error);
        }
      }
    });
    this._node.on("replica.purge.failed", (event) => {
      for (const handler of this.purgeFailedHandlers) {
        try {
          handler(event);
        } catch (error) {
          console.error('Error in "replica.purge.failed" handler:', error);
        }
      }
    });
    this._node.storageEpisode.subscribe(() => {
      for (const listener of [...this.storageEpisodeListeners]) {
        try {
          listener();
        } catch (error) {
          console.error("Error in storage episode listener:", error);
        }
      }
    });
    this._node.storageEpisode.subscribeDelegated(() => {
      for (const listener of [...this.delegatedStorageListeners]) {
        try {
          listener();
        } catch (error) {
          console.error("Error in delegated storage listener:", error);
        }
      }
    });
  }

  /**
   * Get the TinyCloudNode instance, awaiting init if necessary.
   * @internal
   */
  private async ensureNode(): Promise<TinyCloudNode> {
    if (!this._node) {
      await this._initPromise;
    }
    return this._node!;
  }

  /** Bind a wrapper call to its entry-time authority before initialization can yield. */
  private async dispatchCurrentNode<T>(
    dispatch: (node: TinyCloudNode, assertCurrent: () => void) => T | Promise<T>,
  ): Promise<T> {
    const entryNode = this._node;
    const session = entryNode?.restorableSession;
    const signOuts = this.signOutCount;
    if (this.signOutInFlight > 0) throw new Error("Operation cancelled by sign-out.");
    const node = await this.ensureNode();
    const assertCurrent = (): void => {
      if (this.signOutCount !== signOuts || this.signOutInFlight > 0 ||
        this._node !== node || (entryNode != null && entryNode !== node) ||
        node.restorableSession !== session) {
        throw new Error("Operation cancelled because the signed session changed or signed out.");
      }
    };
    assertCurrent();
    // Dispatch synchronously after the check so the Node captures this same graph.
    return this.withOpenKeySpaceRegistration(
      () => dispatch(node, assertCurrent),
      {
        signOuts,
        retryOperation: () => {
          assertCurrent();
          return dispatch(node, assertCurrent);
        },
      },
    );
  }

  /**
   * Get the TinyCloudNode instance synchronously.
   * Throws if called before WASM initialization completes.
   * @internal
   */
  private get node(): TinyCloudNode {
    if (!this._node) {
      throw new Error(
        "TinyCloudWeb not yet initialized. WASM is still loading. " +
        "Use TinyCloudWeb.create() or await an async method (e.g., signIn()) first."
      );
    }
    return this._node;
  }

  /**
   * Factory method for guaranteed correct initialization.
   * Awaits WASM loading before returning the instance.
   */
  static async create(config: Config = {}): Promise<TinyCloudWeb> {
    const instance = new TinyCloudWeb(config);
    await instance._initPromise;
    return instance;
  }

  // ===========================================================================
  // Service Accessors (delegate to TinyCloudNode)
  // ===========================================================================

  get kv(): IKVService { return this.node.kv; }
  get sql(): ISQLService { return this.node.sql; }

  /** Whether the last signIn() skipped client-side account bootstrap. */
  get bootstrapSkipped(): boolean { return this.node.bootstrapSkipped; }
  /** Outcome of the last signIn()'s account-bootstrap attempt. */
  get bootstrapStatus(): { skipped: boolean; reason?: string; warnings?: BootstrapWarning[] } { return this.node.bootstrapStatus; }

  /**
   * Subscribe to `storage.full`. It fires once, on the first write any
   * service had rejected because the owner's TinyCloud storage is full, so an
   * app can show one read-only banner. Reads keep working. Safe to call before
   * initialization finishes. Returns the unsubscribe function.
   */
  on(event: "storage.full", handler: (event: StorageFullEvent) => void): () => void;
  /**
   * Subscribe to `replica.purge.failed`. It fires when the local copy could not be erased after
   * sign-out or account switch, after the SDK's bounded retries; the event carries the typed
   * reason and `retryNow`. The SDK retries again on the next load; `replication.purgeLocalCopy()`
   * retries now. Safe to call before initialization finishes. Returns the unsubscribe function.
   */
  on(event: "replica.purge.failed", handler: (event: LocalCopyPurgeFailedEvent) => void): () => void;
  /**
   * Subscribe to `account.setup.pending`. It fires at the end of a `signIn()` that succeeded for an owner with no
   * account record whose OpenKey key can be set up from here, so the app can offer "finish setup" in its own UI; call
   * the event's `finishSetup` from the owner's click. While any handler is subscribed, the SDK shows no setup toast
   * of its own. Safe to call before initialization finishes. Returns the unsubscribe function.
   */
  on(event: "account.setup.pending", handler: (event: AccountSetupPendingEvent) => void): () => void;
  on(
    event: "storage.full" | "replica.purge.failed" | "account.setup.pending",
    handler:
      | ((event: StorageFullEvent) => void)
      | ((event: LocalCopyPurgeFailedEvent) => void)
      | ((event: AccountSetupPendingEvent) => void),
  ): () => void {
    if (event === "replica.purge.failed") {
      const listener = handler as (event: LocalCopyPurgeFailedEvent) => void;
      this.purgeFailedHandlers.add(listener);
      return () => {
        this.purgeFailedHandlers.delete(listener);
      };
    }
    if (event === "account.setup.pending") {
      const listener = handler as (event: AccountSetupPendingEvent) => void;
      this.accountSetupHandlers.add(listener);
      return () => {
        this.accountSetupHandlers.delete(listener);
      };
    }
    if (event !== "storage.full") {
      throw new Error(`Unknown TinyCloud event: ${String(event)}`);
    }
    const listener = handler as (event: StorageFullEvent) => void;
    this.storageFullHandlers.add(listener);
    return () => {
      this.storageFullHandlers.delete(listener);
    };
  }

  /** The owner's TinyCloud storage; `storage.status()` reads usage and plan from the node. */
  get storage(): IStorageService { return this.node.storage; }

  /** Browser UI API: `open`, `close`, `toggle`, `isOpen`, and `available`. Inert when `ui: false` or the page cannot render UI. */
  get ui(): TinyCloudUI { return this.uiClient.api; }

  /** Space-scoped SQL service for a non-primary space (e.g. the owner's `applications` space). */
  sqlForSpace(spaceId: string): ISQLService { return this.node.sqlForSpace(spaceId); }
  /** Space-scoped KV service for a non-primary space (e.g. the owner's `applications` space). */
  kvForSpace(spaceId: string): IKVService { return this.node.kvForSpace(spaceId); }
  get duckdb(): IDuckDbService { return this.node.duckdb; }
  get hooks(): IHooksService { return this.node.hooks; }
  get encryption(): IEncryptionService { return this.node.encryption; }
  /** Named keys bound to the signed-in session. */
  get keys() { return this.node.keys; }
  get vault(): IDataVaultService { return this.node.vault; }
  get secrets(): ISecretsService {
    return this.secretsForSpace("secrets");
  }
  secretsForSpace(spaceId: string): ISecretsService {
    const resolvedSpace = spaceId.startsWith("tinycloud:")
      ? spaceId
      : this.node.spaces.get(spaceId).id;
    let secrets = this._secrets.get(resolvedSpace);
    if (!secrets) {
      secrets = new WebSecretsService({
        getService: () => this.node.secretsForSpace(resolvedSpace),
        space: resolvedSpace,
        getManifest: () => this._manifest === undefined ? undefined : this.node.capabilityRequest?.manifests,
        requestPermissions: (additional, options) => options === undefined
          ? this.requestPermissions(additional)
          : this.requestPermissions(additional, options),
        getEncryptionNetworkId: () => this.node.getEncryptionNetworkIdForSpace(resolvedSpace),
        namedKeysSupported: () => this.node.namedKeysSupported(),
        resolveSpace: (space) => space.startsWith("tinycloud:") ? space : this.node.spaces.get(space).id,
      });
      this._secrets.set(resolvedSpace, secrets);
    }
    return secrets;
  }
  get spaces(): ISpaceService { return this.node.spaces; }
  get sharing(): ISharingService { return this.node.sharing; }
  get delegations(): DelegationManager { return this.node.delegationManager; }
  get capabilityRegistry(): ICapabilityKeyRegistry { return this.node.capabilityRegistry; }
  get spaceId(): string | undefined { return this._node?.spaceId; }
  /** Hosting display hint bound to account, space and host, corrected by the automatic background probe. */
  get spaceHosting(): SpaceHosting {
    const observed = this._node?.spaceHosting ?? "unknown";
    const work = this.restoredNetworkWork;
    return observed === "unknown" && work?.isCurrent() ? work.cachedHosting : observed;
  }
  get accountSpaceId(): string | undefined { return this._node?.accountSpaceId; }
  /**
   * The voiceprint biometrics grant OpenKey issued with this sign-in, when the
   * manifest asked for `biometrics` and the user granted it. Undefined when
   * declined, absent, or after a restore (it is held in memory only).
   */
  get biometricsGrant(): BiometricsGrant | undefined { return this._node?.biometricsGrant; }
  /** Enroll / match / status / revoke against the grant's `invokeUrl`, signed by the session key. */
  biometrics(grant?: BiometricsGrant): BiometricsClient { return this.node.biometrics(grant); }
  get account(): AccountService { return this.node.account; }
  get hosts(): string[] { return this.node.hosts; }
  get activeNodeInfo(): ActiveNodeInfo | null { return this.node.activeNodeInfo; }
  /** Replication control for the local KV mirror; undefined unless `replication` is configured. */
  get replication(): TinyCloudNode["replication"] { return this.node.replication; }
  /** Registry-resolved owner Node identity used to bind native share targets. */
  async activeNodeIdentity(): Promise<{ readonly origin: string; readonly nodeDid: string }> {
    return this.dispatchCurrentNode((node) => node.activeNodeIdentity());
  }
  /** Publish the active owner Node as a session-signed registry record. */
  async publishActiveNodeLocation(registryUrl: string, fetchFn?: typeof fetch) {
    return this.dispatchCurrentNode((node) => fetchFn === undefined
      ? node.publishActiveNodeLocation(registryUrl)
      : node.publishActiveNodeLocation(registryUrl, fetchFn));
  }
  get sessionRestoreStatus(): SessionRestoreStatus { return this._sessionRestoreStatus; }

  /** Holder-bound OpenCredentials issuance using the active TinyCloud session. */
  get credentials(): CredentialsService {
    this._credentialsService ??= new CredentialsService(this);
    return this._credentialsService;
  }

  /** First-class signed-in or accountless share receiving. */
  get share(): ShareReceiverService {
    this._shareReceiverService ??= new ShareReceiverService(this, this.config.shareReceiver);
    return this._shareReceiverService;
  }

  space(nameOrUri: string): ISpace { return this.spaces.get(nameOrUri); }
  get kvPrefix(): string { return this.config.kvPrefix || ""; }

  async getEncryptionNetwork(
    nameOrNetworkId = "default",
  ): Promise<NetworkDescriptor | null> {
    return this.dispatchCurrentNode((node) => node.getEncryptionNetwork(nameOrNetworkId));
  }

  async createEncryptionNetwork(
    name = "default",
  ): Promise<NetworkDescriptor> {
    return this.dispatchCurrentNode((node) => node.createEncryptionNetwork(name));
  }

  async ensureEncryptionNetwork(
    name = "default",
  ): Promise<NetworkDescriptor> {
    return this.dispatchCurrentNode((node) => node.ensureEncryptionNetwork(name));
  }

  /**
   * Ensure one of this user's owned spaces (e.g. `"secrets"`) is hosted on the
   * server.
   *
   * A full-authority sign-in auto-hosts the owner's `secrets` space, but a
   * session created with a manifest / capabilityRequest does not. Such a
   * session can hold valid `tinycloud.kv/*` capabilities for the owned
   * `secrets` space yet still fail its first scoped `secrets.put(...)` with
   * `404 Space not found`, because the space was never registered on the node.
   *
   * Calling this resolves `name` to the owner's owned-space URI. It first
   * consults the account spaces registry and, if the space is already
   * registered/hosted, returns without prompting for a host signature; only
   * when the space is absent (or the registry check fails) does it host via the
   * host-SIWE delegation flow (one signature, idempotent server-side). Must be
   * called after {@link signIn}.
   *
   * @param name - The owned space name (e.g. `"secrets"`).
   * @returns The hosted owned-space URI.
   */
  async ensureOwnedSpaceHosted(name: string): Promise<string> {
    const signOuts = this.signOutCount;
    const key = `${signOuts}:${name}`;
    const existing = this.ensureOwnedSpaceHostedInFlight.get(key);
    if (existing) return existing;

    const flight = this.dispatchCurrentNode((node) => node.ensureOwnedSpaceHosted(name));
    this.ensureOwnedSpaceHostedInFlight.set(key, flight);
    try {
      return await flight;
    } finally {
      if (this.ensureOwnedSpaceHostedInFlight.get(key) === flight) {
        this.ensureOwnedSpaceHostedInFlight.delete(key);
      }
    }
  }

  // ===========================================================================
  // Auth Methods (delegate to TinyCloudNode)
  // ===========================================================================

  private async resolveRestoreAddress(
    address?: string,
    allowExpiredRenewalCandidate = false,
  ): Promise<string | undefined> {
    if (address) return requestedRestoreAccount(address).address;
    if (this._node?.address) return this._node.address;
    const connected = await this.walletSigner?.getConnectedAddress();
    if (connected !== undefined) return connected;
    const storage = this.sessionStorage as
      | (ISessionStorage & {
        activeAddress?: () => string | undefined;
        activeAddressForRenewal?: () => string | undefined;
      })
      | undefined;
    return allowExpiredRenewalCandidate
      ? storage?.activeAddressForRenewal?.()
      : storage?.activeAddress?.();
  }

  private async loadPersistedSession(
    address: string,
    allowRenewalCandidate = false,
  ): Promise<BrowserSessionLoadResult> {
    if (!this.sessionStorage) return { status: "storage-unavailable", data: null };
    if (allowRenewalCandidate && "loadRenewalCandidate" in this.sessionStorage) {
      return (this.sessionStorage as BrowserSessionStorage).loadRenewalCandidate(address);
    }
    if ("loadWithStatus" in this.sessionStorage) {
      return (this.sessionStorage as BrowserSessionStorage).loadWithStatus(address);
    }

    const data = await this.sessionStorage.load(address);
    return data
      ? { status: "loaded", data }
      : { status: "missing", data: null };
  }

  private trackRestoreAddress(address: string): void {
    this.pendingRestoreAddresses.set(address, (this.pendingRestoreAddresses.get(address) ?? 0) + 1);
  }

  private untrackRestoreAddress(address: string): void {
    const count = this.pendingRestoreAddresses.get(address)!;
    if (count === 1) this.pendingRestoreAddresses.delete(address);
    else this.pendingRestoreAddresses.set(address, count - 1);
  }

  async restoreSession(address?: string): Promise<SessionRestoreResult> {
    return this.restoreSessionInternal(address);
  }

  /**
   * Restore an expired browser session only when the owner-signed lease admission
   * and the node's independently verified renewal history extend its authority.
   * The lease authorization must come from an owner-approved source, not storage metadata.
   */
  async restoreSessionWithRenewal(
    leaseAuthorization: string,
    address?: string,
  ): Promise<SessionRestoreResult> {
    if (!leaseAuthorization) {
      return {
        status: "restore-failed",
        error: new Error("An owner-signed renewal lease authorization is required."),
      };
    }
    return this.restoreSessionInternal(address, leaseAuthorization);
  }

  private async restoreSessionInternal(
    address?: string,
    leaseAuthorization?: string,
  ): Promise<SessionRestoreResult> {
    const requestedAccount = address;
    if (address) {
      try { address = requestedRestoreAccount(address).address; } catch (error) {
        this._sessionRestoreStatus = "restore-failed";
        return { status: "restore-failed", error: error as Error };
      }
    }

    const signOuts = this.signOutCount;
    // A restore may bring back a different account: a runtime permission signer set for the current one is cleared.
    this.runtimeSigner = undefined;
    this.openKeySession = undefined;
    const assertNotSignedOut = (): void => {
      if (this.signOutCount !== signOuts || this.signOutInFlight > 0) {
        throw new Error("Session restore was cancelled by sign-out.");
      }
    };
    if (!this.sessionStorage) {
      this._sessionRestoreStatus = "disabled";
      return { status: "disabled" };
    }
    const refused = () => ({ status: "restore-failed" as const, error: new Error("Session restore was cancelled by sign-out.") });
    if (this.signOutInFlight > 0) return refused();
    if (this.persistedRestoreBlocked) {
      if (this.signOutCleanupFailed) return refused();
      try {
        const restoreAddress = await this.resolveRestoreAddress(address, leaseAuthorization !== undefined);
        if (this.signOutCount !== signOuts || this.signOutInFlight > 0) return refused();
        if (!restoreAddress || (await this.loadPersistedSession(restoreAddress)).status === "missing") {
          if (this.signOutCount !== signOuts || this.signOutInFlight > 0) return refused();
          this._sessionRestoreStatus = "missing";
          return { status: "missing" };
        }
      } catch { /* Storage errors cannot release authority blocked by explicit logout. */ }
      return refused();
    }
    // An explicit address is known before resolveRestoreAddress's first await.
    // Sign-out must see it even when storage has no activeAddress() hook.
    if (address) this.trackRestoreAddress(address);

    const restoreAddress = await this.resolveRestoreAddress(address, leaseAuthorization !== undefined);
    if (this.signOutCount !== signOuts || this.signOutInFlight > 0) {
      if (address) this.untrackRestoreAddress(address);
      return refused();
    }
    if (!restoreAddress) {
      if (address) this.untrackRestoreAddress(address);
      this._sessionRestoreStatus = "missing";
      return { status: "missing" };
    }
    if (!address) this.trackRestoreAddress(restoreAddress);

    this._sessionRestoreStatus = "restoring";
    try {
      const loaded = await this.loadPersistedSession(restoreAddress, leaseAuthorization !== undefined);
      assertNotSignedOut();
      if (loaded.status !== "loaded" && loaded.status !== "renewal-candidate") {
        this._sessionRestoreStatus = loaded.status;
        return { status: loaded.status };
      }
      if (loaded.status === "renewal-candidate" && leaseAuthorization === undefined) {
        this._sessionRestoreStatus = "expired";
        return { status: "expired" };
      }
      // A record that sign-out could not remove stays fenced: a reload must not bring it back.
      const fencing: FenceCapableStorage = this.sessionStorage;
      if (fencing.isSignedOut?.(restoreAddress, loaded.data.signature)) {
        this._sessionRestoreStatus = "missing";
        return { status: "missing" };
      }
      await assertRequestedRestoreAccount(requestedAccount ?? restoreAddress, loaded.data);
      const node = await this.ensureNode();
      assertNotSignedOut();
      const was = node.spaceId;
      const priorHosting = this.spaceHosting;
      const priorHost = node.hosts?.[0];
      const priorAccount = node.restorableSession;
      try {
        const restoreData = restoreDataFromPersisted(loaded.data);
        if (loaded.status === "renewal-candidate") {
          await node.restoreSessionWithRenewal(restoreData, leaseAuthorization!);
        } else {
          await node.restoreSession(restoreData);
        }
      } finally {
        // Also when a later step throws after the node committed the new account. A sign-out resets itself.
        if (was && was !== node.spaceId && this.signOutCount === signOuts && !this.signOutInFlight) this.uiClient.reset();
      }
      // Another instance on this storage may have signed this session out while the node restored it.
      if (fencing.isSignedOut?.(restoreAddress, loaded.data.signature)) {
        await node.signOut().catch(() => undefined);
        assertNotSignedOut();
        this._sessionRestoreStatus = "missing";
        return { status: "missing" };
      }
      assertNotSignedOut();
      this.resetSessionScopedCaches();
      const data = loaded.data;
      if (fencing.isOpenKeySession?.(restoreAddress, data.signature) === true || this.usesConfiguredOpenKey()) {
        this.recordOpenKeySession(data.address, node.session?.signature ?? data.signature, signOuts);
      }
      const restoredHost = node.hosts?.[0];
      const cachedHosting = priorAccount?.address === data.address && priorAccount.chainId === data.chainId &&
        was === node.spaceId && priorHost === restoredHost && priorHosting !== "unknown"
        ? priorHosting
        : restoredHost && data.tinycloudHosts?.[0] === restoredHost && data.tinycloudSession?.spaceId === node.spaceId
          ? data.spaceHosting ?? "unknown"
          : "unknown";
      this.startRestoredNetworkWork(node, restoreAddress, data, cachedHosting, signOuts);
      this._sessionRestoreStatus = "restored";
      return {
        status: "restored",
        session: clientSessionFromPersisted(loaded.data),
      };
    } catch (err) {
      if (this.signOutCount !== signOuts || this.signOutInFlight > 0) {
        return refused();
      }
      if (err instanceof SessionAccountMismatchError) {
        try { await this.sessionStorage.clear(restoreAddress); } catch { /* Preserve the account refusal. */ }
      }
      // Restore rejection is intentionally transactional. Persisted storage
      // is user state, and attempting best-effort cleanup here can both mask
      // the authority error and strand this wrapper in "restoring" when a
      // storage backend itself fails. Callers can explicitly clear a session
      // after presenting the recoverable restore failure.
      this._sessionRestoreStatus = "restore-failed";
      return {
        status: "restore-failed",
        error: err instanceof Error ? err : new Error(String(err)),
      };
    } finally {
      this.untrackRestoreAddress(restoreAddress);
    }
  }

  private startRestoredNetworkWork(
    node: TinyCloudNode,
    address: string,
    data: PersistedSessionData,
    cachedHosting: SpaceHosting,
    signOuts: number,
  ): void {
    const session = node.restorableSession;
    const nextTask = new Promise<void>((resolve) => setTimeout(resolve, 0));
    const isCurrent = () => this.restoredNetworkWork === work && this._node === node &&
      node.restorableSession === session && this.signOutCount === signOuts && this.signOutInFlight === 0;
    const grants = nextTask.then(async () => {
      if (!isCurrent()) return;
      const grantStore = this.runtimeGrantStore();
      if (grantStore !== undefined) {
        const owner = { address: data.address, chainId: data.chainId };
        await reuseRuntimeGrants(
          grantStore,
          address,
          async (grant) => {
            const validated = await activateValidatedRuntimeDelegationOnNode(node, grant, {
              host: node.hosts[0]!,
              authorize: (permissions) => {
                const signed = permissions.map((entry) => ({ ...entry, space: entry.space ?? "" }));
                if (!isPanelResourceSet(signed, owner) && !isRememberableResourceSet(signed, owner) && !isSecretKeyResourceSet(signed, owner)) {
                  throw new RuntimeDelegationRejectedError("authority_invalid", "Stored grant is not one that is kept across a reload.");
                }
                return true;
              },
            });
            const askers = storedGrantAskers(grant);
            if (askers.length > 0) this.grantAskersOf(node).set(validated.cid, new Set(askers));
            return validated;
          },
          { isCurrent },
        );
      }
    }).finally(() => {
      if (isCurrent()) this.uiClient.armPrefetch(this);
    }).catch(() => undefined);
    const work: NonNullable<TinyCloudWeb["restoredNetworkWork"]> = {
      cachedHosting,
      grants,
      isCurrent,
      hosting: nextTask.then(async () => {
        if (!isCurrent()) return;
        await this.probeSpaceHosting(node);
        if (isCurrent()) work.cachedHosting = "unknown";
      }),
    };
    this.restoredNetworkWork = work;
  }

  /** One node read for the restored session, held to {@link spaceHostingCapMs}; past it, or on any failure, the answer stays unknown. */
  private async probeSpaceHosting(node: TinyCloudNode): Promise<void> {
    let timer: ReturnType<typeof setTimeout> | undefined;
    try {
      await Promise.race([node.checkSpaceHosting(), new Promise((resolve) => { timer = setTimeout(resolve, this.spaceHostingCapMs); })]);
    } catch { /* a probe never fails a restore */ } finally {
      clearTimeout(timer);
    }
  }

  private spaceHostingInFlight?: {
    run: Promise<SpaceHosting>;
    signOuts: number;
    spaceId: string | undefined;
  };

  /**
   * Host a restored session's primary space only when the node reports it
   * missing. Reuses that session and its existing creation confirmation.
   * Call from a user gesture so the approval popup can open.
   */
  private async restoredSessionNotHosted(restored: ClientSession): Promise<ClientSession> {
    const signOuts = this.signOutCount;
    try {
      await this.ensureSpaceHosted();
      if (this.signOutCount !== signOuts) throw new Error("Sign-in was cancelled by sign-out.");
      return restored;
    } catch (error) {
      if (this.signOutCount !== signOuts) throw new Error("Sign-in was cancelled by sign-out.");
      throw error;
    }
  }

  /**
   * Ensure the primary space is hosted, asking for approval only when needed.
   * Resolves `"hosted"` when the node reports hosting or the space is created;
   * resolves `"not-hosted"` when creation is unavailable or declined; and
   * resolves `"unknown"` when the node has no hosting answer.
   * Rejects with `Error("Space hosting was cancelled by sign-out.")` if sign-out
   * happens during the hosting run. Call from a user gesture so the approval popup can open.
   * Also rejects if the initiating session is replaced before hosting finishes.
   */
  async ensureSpaceHosted(): Promise<SpaceHosting> {
    const signOuts = this.signOutCount;
    const cancellation = () => new Error("Space hosting was cancelled by sign-out.");
    try {
      return await this.dispatchCurrentNode(async (node, assertCurrent) => {
        await this.restoredNetworkWork?.hosting;
        assertCurrent();
        const hosting = node.spaceHosting;
        if (hosting !== "not-hosted") return hosting;
        const session = node.restorableSession;
        if (session && this.walletSigner) {
          const signerAddress = await this.walletSigner.getAddress();
          assertCurrent();
          if (signerAddress.toLowerCase() !== session.address.toLowerCase()) return "not-hosted";
        }

        const spaceId = node.spaceId;
        const existing = this.spaceHostingInFlight;
        if (existing && existing.signOuts === signOuts && existing.spaceId === spaceId) {
          return existing.run;
        }

        const hasCreationPath = this.walletSigner !== undefined &&
          (this.config.spaceCreationHandler !== undefined || this.config.autoCreateSpace !== false);
        if (!hasCreationPath) return "not-hosted";

        const run = node.ensurePrimarySpaceHosted("not-hosted").then(() => {
          assertCurrent();
          return node.spaceHosting;
        });
        const inFlight = { run, signOuts, spaceId };
        this.spaceHostingInFlight = inFlight;
        try {
          return await run;
        } finally {
          if (this.spaceHostingInFlight === inFlight) this.spaceHostingInFlight = undefined;
        }
      });
    } catch (error) {
      if (this.signOutCount !== signOuts || this.signOutInFlight > 0) throw cancellation();
      throw error;
    }
  }

  async clearPersistedSession(address?: string): Promise<void> {
    if (!this.sessionStorage) return;
    const restoreAddress = await this.resolveRestoreAddress(address);
    if (restoreAddress) {
      await this.sessionStorage.clear(restoreAddress);
    }
  }

  private async restoredSessionCoversConfiguredManifest(
    node: TinyCloudNode,
    restored: { readonly address: string; readonly chainId: number },
  ): Promise<boolean> {
    const covers = (permissions: ResourceCapability[]) =>
      permissions.length === 0 || node.hasRuntimePermissions(permissions);
    if (this._capabilityRequest !== undefined) {
      return covers(this._capabilityRequest.resources);
    }
    if (this._manifest !== undefined) {
      const manifests = Array.isArray(this._manifest) ? this._manifest : [this._manifest];
      const readsSecrets = manifests.some(manifestReadsSecrets);
      const ownerDid = manifests.some(manifestUsesOwnerPlaceholder) || readsSecrets
        ? pkhDid(restored.address, restored.chainId)
        : undefined;
      const resolved = ownerDid === undefined ? manifests : manifests.map(manifest => resolveManifestOwner(manifest, ownerDid));
      const policy = this.bootstrapSignInPolicy();
      if (covers(composeManifestRequest(resolved, { ...policy, ownerDid }).resources)) return true;
      // Old nodes omit generated secret decrypt grants at sign-in. Recompose without
      // generating them so explicit grants (including resolved owner paths) still count.
      return readsSecrets && covers(composeManifestRequest(resolved, policy).resources)
        && (await node.namedKeysSupported()) === false;
    }
    if (!this.bootstrapSignInPolicy().includeAccountRegistryPermissions) {
      return true;
    }
    if (node.accountSpaceId === undefined) {
      throw new Error("Cannot check restored account permissions before account space resolution");
    }
    const accountSpaceId = node.accountSpaceId;
    return covers(ACCOUNT_MANIFEST_PERMISSIONS.map((resource) => ({
      ...resource,
      space: accountSpaceId,
      actions: [...resource.actions],
    })));
  }

  /**
   * Prepare an OpenKey SIWE before showing an approval button. Call after
   * OpenKey connect(), then call signIn() from the button's click handler.
   * A prepared request is single-use and valid for five minutes; call this
   * method again if the approval button remains visible longer.
   */
  async prepareSignIn(): Promise<void> {
    if (!this.config.openkey) throw new Error("prepareSignIn requires an OpenKey client");
    if (this.openkeySignInInFlight > 0) {
      throw new Error("OpenKey sign-in is in progress; prepare after it finishes");
    }
    refuseCaveated(this._capabilityRequest?.manifests ?? this._manifest);
    this.invalidatePreparedSignIn();
    const token = this.prepareSignInToken;
    const signOuts = this.signOutCount;
    const assertCurrent = (): void => {
      if (this.signOutCount !== signOuts) throw new Error("Sign-in was cancelled by sign-out.");
      if (token !== this.prepareSignInToken || this.openkeySignInInFlight > 0) {
        throw new Error("OpenKey sign-in preparation was superseded");
      }
    };
    const connected = await this.walletSigner?.getConnectedAddress().catch(() => undefined);
    const restored = await this.restoreSession(connected);
    assertCurrent();
    const node = await this.ensureNode();
    if (restored.status === "restored" && restored.session) {
      const covered = await this.restoredSessionCoversConfiguredManifest(node, restored.session);
      assertCurrent();
      if (covered) {
        await this.restoredNetworkWork?.hosting;
        assertCurrent();
        return;
      }
      await this.clearPersistedSession(restored.session.address);
      this._sessionRestoreStatus = "stale";
    }
    assertCurrent();
    const request = await node.prepareOpenKeySignIn(this.openKeySignInOptions());
    assertCurrent();
    this.preparedSignIn = { node, request, createdAt: Date.now(), signOuts };
  }

  /**
   * Options forwarded to the node's OpenKey sign-in; `undefined` unless the app opted in to `expiryChangeable`.
   * `maxExpiresAt` is forwarded only with it.
   */
  private openKeySignInOptions():
    | { expiryChangeable: true; maxExpiresAt?: number | Date | (() => number | Date) }
    | undefined {
    const openkey = this.config.openkey;
    if (openkey?.expiryChangeable !== true) return undefined;
    return openkey.maxExpiresAt === undefined
      ? { expiryChangeable: true }
      : { expiryChangeable: true, maxExpiresAt: openkey.maxExpiresAt };
  }

  /**
   * The OpenKey key to set up after a refusal setup is offered for, or undefined when OpenKey can't set it up from here:
   * the client has no `setupAccount` (`@openkey/sdk` before 0.13.0-beta.5), or the key is not a managed OpenKey key
   * of the account signing in. A wallet key is set up in TinyCloud One; with no keyId, OpenKey would set up the
   * account's primary key, which may be another account.
   */
  private openKeyAccountSetupKey(key: OpenKeyKeyLike | null | undefined, address: string | undefined): string | undefined {
    const client = this.config.openkey?.client as (OpenKeyAuthorizeTinyCloud & OpenKeyAccountSetup) | undefined;
    if (typeof client?.setupAccount !== "function" || key?.keyType !== "MANAGED") return undefined;
    if (typeof key.keyId !== "string" || key.keyId === "" || typeof key.address !== "string" || !address ||
        key.address.toLowerCase() !== address.toLowerCase()) return undefined;
    return key.keyId;
  }

  /**
   * Opens OpenKey's account setup for `keyId` and waits for it. True when OpenKey reports the account set up; false
   * when the owner cancelled, chose Skip (`skipped`, a choice and not a failure) or setup did not finish, so the caller
   * keeps its `AccountSetupRequiredError` and asks for no further approval. Never rejects.
   */
  private async setUpOpenKeyAccount(keyId: string): Promise<boolean> {
    const client = this.config.openkey!.client as OpenKeyAuthorizeTinyCloud & OpenKeyAccountSetup;
    try {
      const result = await client.setupAccount!({ keyId });
      const outcome = result !== null && typeof result === "object" ? result.outcome : undefined;
      return outcome === "published" || outcome === "present";
    } catch {
      return false;
    }
  }

  /**
   * After a sign-in that succeeded for an owner with no account record (the hosted-owner proof, TC-4344): the
   * `account.setup.pending` event, or with no handler subscribed, a toast whose button opens OpenKey's setup. It never
   * opens anything by itself and never blocks the sign-in. Only a managed OpenKey key of the signed-in owner is offered.
   */
  private offerAccountSetup(node: TinyCloudNode, address: string, key: OpenKeyKeyLike | null | undefined): void {
    if (!node.accountSetupPending) return;
    const keyId = this.openKeyAccountSetupKey(key, address);
    if (keyId === undefined) return;
    const signOuts = this.signOutCount;
    let flight: Promise<boolean> | undefined;
    const finishSetup = (): Promise<boolean> => {
      if (this.signOutCount !== signOuts || this.signOutInFlight > 0 || this._node?.session?.address !== address) {
        return Promise.resolve(false);
      }
      flight ??= this.setUpOpenKeyAccount(keyId).finally(() => { flight = undefined; });
      return flight;
    };
    if (this.accountSetupHandlers.size === 0) {
      // The toast store keeps one visible copy of this toast across sign-ins, so its button runs the latest offer.
      this.latestAccountSetupOffer = finishSetup;
      this.showToast({
        kind: "info",
        textCode: "toast.account_setup_pending",
        action: { labelCode: "toast.account_setup_action", run: () => { void this.latestAccountSetupOffer?.(); } },
      });
      return;
    }
    const event: AccountSetupPendingEvent = { address, finishSetup };
    for (const handler of [...this.accountSetupHandlers]) {
      try {
        handler(event);
      } catch (error) {
        console.error('Error in "account.setup.pending" handler:', error);
      }
    }
  }

  private resolveOpenKeySpaceRegistrar(explicitKey?: OpenKeyKeyLike | null): {
    readonly key: OpenKeyKeyLike | undefined;
    readonly registerSpace: (spaceName: string, keyId?: string) => Promise<SpaceRegistrationResult>;
  } | undefined {
    const provider = this.config.provider ?? this.config.providers?.web3?.driver ?? this.provider;
    const providerLike = provider !== null && typeof provider === "object"
      ? provider as OpenKeyProviderLike
      : undefined;
    const providerAuth = typeof providerLike?.getAuth === "function"
      ? (() => { try { return providerLike.getAuth!() ?? undefined; } catch { return undefined; } })()
      : undefined;

    const openkeyClient = this.config.openkey?.client as (OpenKeyAuthorizeTinyCloud & Partial<OpenKeySpaceRegistrar>) | undefined;
    if (openkeyClient && typeof openkeyClient.registerSpace === "function") {
      return {
        key: explicitKey ?? readOpenKeyAuth(openkeyClient) ?? providerAuth,
        registerSpace: (spaceName, keyId) =>
          openkeyClient.registerSpace!({ spaceName, ...(keyId ? { keyId } : {}) }),
      };
    }

    if (providerLike) {
      const providerClient = typeof providerLike.getOpenKeyClient === "function"
        ? (() => { try { return providerLike.getOpenKeyClient!(); } catch { return undefined; } })()
        : undefined;
      const key = explicitKey ?? providerAuth ?? (providerClient ? readOpenKeyAuth(providerClient) : undefined);
      if (typeof providerLike.registerSpace === "function") {
        return {
          key,
          registerSpace: (spaceName) => providerLike.registerSpace!({ spaceName }),
        };
      }
      if (providerClient && typeof providerClient.registerSpace === "function") {
        return {
          key,
          registerSpace: (spaceName, keyId) =>
            providerClient.registerSpace!({ spaceName, ...(keyId ? { keyId } : {}) }),
        };
      }
    }
    return undefined;
  }

  private async invalidateRegistryCaches(subject: string): Promise<void> {
    if (this.config.tinycloudRegistryUrl !== null) {
      const registryUrl = this.config.tinycloudRegistryUrl ?? DEFAULT_TINYCLOUD_LOCATION_REGISTRY_URL;
      this.registryVerdictCache?.invalidate(registryUrl, subject);
    }
    const cacheStore = this.registryCacheStore ?? this.config.registryCacheStore;
    if (cacheStore) {
      await cacheStore.delete(registryOwnerKeyV2(subject)).catch(() => undefined);
    }
  }

  private async tryOpenKeySpaceRegistration(
    error: unknown,
    options: {
      readonly explicitKey?: OpenKeyKeyLike | null;
      readonly beforePrompt?: () => Promise<void>;
      readonly signOuts?: number;
    } = {},
  ): Promise<boolean> {
    const missing = unregisteredSpaceNameFromError(error);
    if (missing === null) return false;

    const signOuts = options.signOuts ?? this.signOutCount;
    if (this.signOutCount !== signOuts || this.signOutInFlight > 0) return false;

    const resolved = this.resolveOpenKeySpaceRegistrar(options.explicitKey);
    if (!resolved) return false;

    const subjectOwner = missing.subject.slice(missing.subject.lastIndexOf(":") + 1);
    const key = resolved.key;
    if (key?.keyType !== "MANAGED") return false;
    if (typeof key.address !== "string" || key.address.toLowerCase() !== subjectOwner.toLowerCase()) {
      return false;
    }
    const keyId = typeof key.keyId === "string" && key.keyId !== "" ? key.keyId : undefined;

    await options.beforePrompt?.();
    if (this.signOutCount !== signOuts || this.signOutInFlight > 0) return false;

    const flightKey = `${signOuts}:${missing.subject.toLowerCase()}:${missing.spaceName}`;
    const existing = this.spaceRegistrationInFlight.get(flightKey);
    if (existing) return existing;

    const flight = (async () => {
      let outcome: SpaceRegistrationOutcome | undefined;
      try {
        const result = await resolved.registerSpace(missing.spaceName, keyId);
        outcome = result !== null && typeof result === "object" ? result.outcome : undefined;
      } catch {
        return false;
      }
      if (outcome !== "published" && outcome !== "present") return false;
      if (this.signOutCount !== signOuts || this.signOutInFlight > 0) return false;
      await this.invalidateRegistryCaches(missing.subject);
      return true;
    })();
    this.spaceRegistrationInFlight.set(flightKey, flight);
    try {
      return await flight;
    } finally {
      if (this.spaceRegistrationInFlight.get(flightKey) === flight) {
        this.spaceRegistrationInFlight.delete(flightKey);
      }
    }
  }

  private async withOpenKeySpaceRegistration<T>(
    operation: () => T | Promise<T>,
    options: {
      readonly explicitKey?: OpenKeyKeyLike | null;
      readonly beforePrompt?: () => Promise<void>;
      readonly retryOperation?: () => T | Promise<T>;
      readonly signOuts?: number;
    } = {},
  ): Promise<T> {
    const signOuts = options.signOuts ?? this.signOutCount;
    const assertActive = (): void => {
      if (this.signOutCount !== signOuts || this.signOutInFlight > 0) {
        throw new Error("Operation cancelled by sign-out.");
      }
    };
    try {
      return await operation();
    } catch (error) {
      assertActive();
      const registered = await this.tryOpenKeySpaceRegistration(error, {
        explicitKey: options.explicitKey,
        beforePrompt: options.beforePrompt,
        signOuts,
      });
      if (!registered) throw error;
      assertActive();
      return await (options.retryOperation ?? operation)();
    }
  }

  /**
   * The sign-in again once OpenKey set the account up; its preparation reads the registry afresh. The owner's clicks
   * went to OpenKey's window, so this one may no longer open a popup: a blocked popup asks in OpenKey's frame instead.
   */
  private async signInWithOpenKeyAfterAccountSetup(node: TinyCloudNode, openkeyKeyId?: string): Promise<SignInResult | void> {
    const openkey = this.config.openkey!;
    const mode = openkey.mode ?? "popup";
    const baseOpts = this.openKeySignInOptions();
    const opts = openkeyKeyId
      ? { ...baseOpts, openkeyKeyId }
      : baseOpts;
    try {
      return await node.signInWithOpenKey(wireOpenKeyAuthorize(openkey.client, { mode }), opts);
    } catch (error) {
      const blocked = error !== null && typeof error === "object" && "code" in error && error.code === "POPUP_BLOCKED" &&
        !("reason" in error && error.reason === "embedded-webview");
      if (mode !== "popup" || !blocked) throw error;
      return node.signInWithOpenKey(wireOpenKeyAuthorize(openkey.client, { mode: "iframe" }), opts);
    }
  }

  signIn = (options?: SignInOptions): Promise<ClientSignInResult> => {
    this.warnIfWithoutAppHost();
    if (!this.config.openkey) return this.performSignIn(options);
    const client = this.config.openkey.client;
    const state: {
      handle?: ReturnType<NonNullable<OpenKeyAuthorizeTinyCloud["beginTinyCloudSignIn"]>>;
      pending?: PreparedOpenKeyAuthorization;
      node?: TinyCloudNode;
    } = {};
    const openKeyMode = this.config.openkey.mode ?? "popup";
    if (!options && !this.preparedSignIn && openKeyMode !== "redirect" &&
        client.beginTinyCloudSignIn && client.supportsTinyCloudSignIn) {
      refuseCaveated(this._capabilityRequest?.manifests ?? this._manifest);
      state.handle = client.beginTinyCloudSignIn({
        mode: openKeyMode,
        chainId: () => this.walletSigner?.getChainId() ?? Promise.resolve(1),
        verify: async ({ result, identity, request, origin }) => {
          const pending = state.pending;
          const pinned = pending?.identity;
          if (!pending || !pinned || !state.node || request.siwe !== pending.request.siwe ||
              identity.address.toLowerCase() !== pinned.address.toLowerCase() || identity.chainId !== pinned.chainId ||
              identity.keyId !== pinned.keyId || identity.keyType !== pinned.keyType || identity.requestId !== pinned.requestId ||
              ["kty", "crv", "x"].some(field => request.jwk?.[field] !== pending.request.jwk[field]) ||
              origin !== globalThis.location?.origin) throw new Error("OpenKey sign-in context changed");
          await state.node.verifyPreparedOpenKeySignIn(pending, result, origin);
          return true;
        },
      });
    }
    this.openkeySignInInFlight++;
    return this.performSignIn(options, state).finally(async () => {
      this.openkeySignInInFlight--;
      await state.handle?.cancel();
    });
  };

  private performSignIn = async (options?: SignInOptions, continuation?: {
    handle?: ReturnType<NonNullable<OpenKeyAuthorizeTinyCloud["beginTinyCloudSignIn"]>>;
    pending?: PreparedOpenKeyAuthorization;
    node?: TinyCloudNode;
  }): Promise<ClientSignInResult> => {
    // Refuse a caveated manifest before any restore, signer or network call.
    refuseCaveated(this._capabilityRequest?.manifests ?? this._manifest);
    const signOuts = this.signOutCount;
    const assertNotSignedOut = (): void => {
      if (this.signOutCount !== signOuts || this.signOutInFlight > 0) {
        throw new Error("Sign-in was cancelled by sign-out.");
      }
    };
    assertNotSignedOut();
    // A new sign-in is a new session: a runtime permission signer set for an earlier one does not carry over.
    this.runtimeSigner = undefined;
    this.openKeySession = undefined;
    if (this.config.openkey && options) {
      throw new Error("OpenKey sign-in does not accept wallet SIWE overrides");
    }
    if (continuation?.handle && !await this.config.openkey!.client.supportsTinyCloudSignIn!({ mode: this.config.openkey!.mode ?? "popup" })) {
      await continuation.handle.cancel();
      continuation.handle = undefined;
    }
    assertNotSignedOut();
    const pending = this.preparedSignIn;
    this.invalidatePreparedSignIn();
    if (pending) {
      if (Date.now() - pending.createdAt > 5 * 60_000 || pending.signOuts !== signOuts) {
        throw new Error("Prepared OpenKey sign-in expired; call prepareSignIn() again");
      }
    }
    let node: TinyCloudNode;
    if (pending) {
      node = pending.node;
    } else {
      const connected = await this.walletSigner?.getConnectedAddress().catch(() => undefined);
      assertNotSignedOut();
      const restored = await this.restoreSession(connected);
      assertNotSignedOut();
      if (restored.status === "restored" && restored.session) {
        const restoredNode = await this.ensureNode();
        assertNotSignedOut();
        const covered = await this.restoredSessionCoversConfiguredManifest(restoredNode, restored.session);
        assertNotSignedOut();
        if (covered) {
          await this.restoredNetworkWork?.hosting;
          assertNotSignedOut();
          return restoredNode.spaceHosting === "not-hosted"
            ? this.restoredSessionNotHosted(restored.session)
            : restored.session;
        }
        await this.clearPersistedSession(restored.session.address);
        assertNotSignedOut();
        this._sessionRestoreStatus = "stale";
      }
      node = await this.ensureNode();
      assertNotSignedOut();
    }
    this.restoredNetworkWork = undefined;
    this._sessionRestoreStatus = "logging-in";
    const was = node.spaceId;
    let result: SignInResult | void;
    // Only two refusals are offered OpenKey's account setup, each kept with its exact error and the key it names:
    // the registry's refusal before OpenKey is asked to approve anything, and after the approval only the hosted-owner
    // proof's refusal (TC-4082: the default node does not host the owner's own space). Any other error, including any
    // other AccountSetupRequiredError after the approval, is the sign-in's error.
    let setupOffer: { error: unknown; key: OpenKeyKeyLike | null | undefined; address: string | undefined } | undefined;
    let spaceRegOffer: { error: unknown; key: OpenKeyKeyLike | null | undefined } | undefined;
    try {
      try {
        if (continuation?.handle) {
          continuation.node = node;
          const signed = await continuation.handle.authorize(async identity => {
            assertNotSignedOut();
            // Each prepare starts afresh: an earlier prepare's refusal says nothing about this one.
            setupOffer = undefined;
            spaceRegOffer = undefined;
            let prepared: PreparedOpenKeyAuthorization;
            try {
              prepared = await node.prepareOpenKeySignIn(this.openKeySignInOptions(), identity);
            } catch (error) {
              if (error instanceof AccountSetupRequiredError) setupOffer = { error, key: identity, address: identity.address };
              else if (unregisteredSpaceNameFromError(error) !== null) spaceRegOffer = { error, key: identity };
              throw error;
            }
            assertNotSignedOut();
            continuation.pending = prepared;
            return prepared.request;
          });
          assertNotSignedOut();
          const approved = continuation.pending;
          if (!approved) throw new Error("OpenKey sign-in was not prepared");
          try {
            result = await node.signInWithPreparedOpenKey(approved, async () => signed);
          } catch (error) {
            if (isHostedOwnerProofRefusal(error)) setupOffer = { error, key: approved.identity, address: approved.identity?.address };
            else if (unregisteredSpaceNameFromError(error) !== null) spaceRegOffer = { error, key: approved.identity };
            throw error;
          }
        } else if (pending) {
          try {
            result = await node.signInWithPreparedOpenKey(
              pending.request,
              wireOpenKeyAuthorize(this.config.openkey!.client, { mode: this.config.openkey!.mode ?? "popup" }),
            );
          } catch (error) {
            if (unregisteredSpaceNameFromError(error) !== null) {
              spaceRegOffer = { error, key: pending.request.identity ?? readOpenKeyAuth(this.config.openkey!.client) };
            }
            throw error;
          }
        } else if (this.config.openkey) {
          const authorize = wireOpenKeyAuthorize(this.config.openkey.client, { mode: this.config.openkey.mode ?? "popup" });
          let approvalAsked = false;
          try {
            result = await node.signInWithOpenKey((request) => {
              approvalAsked = true;
              return authorize(request);
            }, this.openKeySignInOptions());
          } catch (error) {
            if ((!approvalAsked && error instanceof AccountSetupRequiredError) || isHostedOwnerProofRefusal(error)) {
              setupOffer = {
                error,
                key: readOpenKeyAuth(this.config.openkey.client),
                address: await this.walletSigner?.getConnectedAddress().catch(() => undefined),
              };
            } else if (unregisteredSpaceNameFromError(error) !== null) {
              spaceRegOffer = { error, key: readOpenKeyAuth(this.config.openkey.client) };
            }
            throw error;
          }
        } else {
          result = await node.signIn(options);
        }
      } catch (error) {
        const offer = setupOffer?.error === error ? setupOffer : undefined;
        const keyId = offer && this.openKeyAccountSetupKey(offer.key, offer.address);
        if (keyId !== undefined) {
          // The continuation's window waits on an approval that will not come; close it before OpenKey's setup opens.
          if (continuation?.handle) {
            const handle = continuation.handle;
            continuation.handle = undefined;
            await handle.cancel();
          }
          assertNotSignedOut();
          if (!(await this.setUpOpenKeyAccount(keyId))) throw error;
          assertNotSignedOut();
          // One more sign-in, which OpenKey asks the owner to approve (again, after a hosted-owner proof's refusal).
          result = await this.signInWithOpenKeyAfterAccountSetup(node);
        } else {
          const explicitKey = spaceRegOffer?.error === error ? spaceRegOffer.key : undefined;
          const registered = await this.tryOpenKeySpaceRegistration(error, {
            explicitKey,
            signOuts,
            beforePrompt: async () => {
              if (continuation?.handle) {
                const handle = continuation.handle;
                continuation.handle = undefined;
                await handle.cancel();
              }
            },
          });
          if (!registered) throw error;
          assertNotSignedOut();
          const retryKeyId = typeof explicitKey?.keyId === "string" && explicitKey.keyId !== ""
            ? explicitKey.keyId
            : undefined;
          result = this.config.openkey
            ? await this.signInWithOpenKeyAfterAccountSetup(node, retryKeyId)
            : await node.signIn(options);
        }
      }
    } finally {
      if (was && was !== node.spaceId && this.signOutCount === signOuts && !this.signOutInFlight) this.uiClient.reset();
    }
    assertNotSignedOut();
    this.resetSessionScopedCaches();
    this.uiClient.armPrefetch(this);
    const session = node.session;
    if (!session) throw new Error("Sign-in completed but no session available");
    if (this.usesConfiguredOpenKey()) {
      this.recordOpenKeySession(session.address, session.signature, signOuts);
    }
    // Explicit logout never permits an older tab's persisted proof to satisfy the next sign-in.
    if (!this.signOutCleanupFailed && this.signOutInFlight === 0) this.persistedRestoreBlocked = false;
    if (this.config.openkey) {
      this.offerAccountSetup(node, session.address,
        (continuation?.pending ?? pending?.request)?.identity ?? readOpenKeyAuth(this.config.openkey.client));
    }
    const warnings = result ? result.warnings : undefined;
    return {
      address: session.address,
      walletAddress: session.address,
      chainId: session.chainId,
      sessionKey: session.sessionKey,
      siwe: session.siwe,
      signature: session.signature,
      ...(warnings === undefined ? {} : { warnings }),
    };
  };

  /**
   * Publish the owner's registry location record when the registry has none. The host app
   * calls it, for example from TinyCloud One's `finish-setup=registry` link. The owner's
   * wallet or OpenKey signature prompt is the consent: one signature, only when a record is
   * missing.
   * Pass `signer` to sign these same bytes for this call when the restored wallet provider
   * cannot sign. It must return the session owner's EIP-191 signature. It does not replace
   * the session or change the signer for any other call.
   *
   * Only TinyCloud One and Home publish; elsewhere the SDK asks for no signature. On any
   * other host, or when OpenKey refuses, an owner who has no
   * record gets `"needs-one"`: send them to `AccountSetupRequiredError.setupUrl`
   * (`https://tinycloud.one/?finish-setup=registry`) and have them sign in to the app
   * again. A record is only ever created, never overwritten.
   *
   * On TinyCloud One or Home, the page that reads the `finish-setup=registry` intent must
   * set `frame-ancestors 'self'` (or equivalent) so no outside origin can clickjack the
   * tap, and must strip the query with `history.replaceState` after reading it so a reload
   * or shared link does not keep reopening the prompt.
   *
   * Returns `"published"`, `"already-current"`, `"needs-one"` or `"unavailable"`.
   * This method never throws.
   */
  async ensureOwnerRegistryRecord(options?: { signer?: (message: string) => Promise<string> }): Promise<RegistryPublishOutcome> {
    return this.withOwnerRegistry("already-current", (registry, request) => registry.ensureOwnerRegistryRecord(request), options?.signer);
  }

  /**
   * Read the owner's verified registry record and say whether it routes every account space.
   * Read-only: never signs or writes.
   *
   * Returns `"complete"` (every account space listed and an encryption node named),
   * `"incomplete"` (an account space is missing or the encryption node is null; offer
   * {@link TinyCloudWeb.repairOwnerRegistryRecord}), `"absent"` (no record; see
   * {@link TinyCloudWeb.ensureOwnerRegistryRecord}) or `"unavailable"` (registry unreachable,
   * not signed in, or not a `did:pkh` owner). This method never throws.
   */
  async inspectOwnerRegistryRecord(): Promise<OwnerRegistryRecordState> {
    return this.withOwnerRegistry("unavailable", (registry, options) => registry.inspectOwnerRegistryRecord(options));
  }

  /**
   * Complete an owner's existing registry record that is missing account spaces or the
   * encryption node. The owner's wallet or OpenKey signature prompt is the consent: one
   * signature, only when something is missing.
   *
   * The repair only adds: each missing account space, read-write on the record's node, and
   * that node as the encryption node when there is none. Existing entries are never removed or
   * changed, and the signature is not requested if the registry's record changed since it was
   * read. Only TinyCloud One and Home repair; elsewhere (or when OpenKey refuses) an
   * incomplete record gets `"needs-one"`.
   *
   * Pass `signer` to sign these same bytes for this call when the restored wallet provider
   * cannot sign. It must return the session owner's EIP-191 signature. It does not replace
   * the session or change the signer for any other call.
   *
   * Returns `"repaired"`, `"already-complete"`, `"absent"` (use
   * {@link TinyCloudWeb.ensureOwnerRegistryRecord}), `"needs-one"` or `"unavailable"`.
   * This method never throws.
   */
  async repairOwnerRegistryRecord(options?: { signer?: (message: string) => Promise<string> }): Promise<RegistryRepairOutcome> {
    return this.withOwnerRegistry("unavailable", (registry, request) => registry.repairOwnerRegistryRecord(request), options?.signer);
  }

  /**
   * Replaces the owner's v2 registry record with an empty one signed by the owner: no
   * servers, spaces or encryption service. Only the v2 record changes. Nothing is merged,
   * no storage node is contacted, and nothing is retried.
   *
   * Only TinyCloud One and Home sign the clear; elsewhere (or when OpenKey refuses) a
   * record that needs clearing gets `"needs-one"`, before anything is signed. A sign-out or
   * account switch during the signature prompt is refused before the write.
   *
   * Pass `signer` to sign these same bytes for this call when the restored wallet provider
   * cannot sign. It must return the session owner's EIP-191 signature. It does not replace
   * the session or change the signer for any other call.
   *
   * Returns `"cleared"`, `"already-empty"`, `"absent"`, `"needs-one"` or `"unavailable"`.
   * This method never throws.
   */
  async clearOwnerRegistryRecord(options?: { signer?: (message: string) => Promise<string> }): Promise<RegistryClearOutcome> {
    return this.withOwnerRegistry("unavailable", (registry, request) => registry.clearOwnerRegistryRecord(request), options?.signer);
  }

  /**
   * Shared by the owner registry record methods: the owner's options for the registry-publish
   * module, or `signedOut` without a `did:pkh` session. Errors are reported through
   * `onRegistryPublishError` and return `"unavailable"`.
   */
  private async withOwnerRegistry<T extends string>(
    signedOut: T,
    run: (registry: typeof import("../registry-publish"), options: EnsureOwnerRegistryRecordOptions) => Promise<T>,
    signMessage?: (message: string) => Promise<string>,
  ): Promise<T | "unavailable"> {
    const node = this._node;
    const session = node?.session;
    if (!node || !session || !session.address) return signedOut;
    const subject = node.did;
    if (!subject.startsWith("did:pkh:")) return signedOut;
    // Capture the sign-out generation and the owner address at entry. The helper calls
    // `assertCurrent()` after each of its awaits and last in `onPrepared`, before the
    // signature prompt. A sign-out or account switch by then throws: nothing is signed or
    // PUT, and the call returns "unavailable". One during the signature prompt or the PUT
    // is not stopped; the PUT goes ahead and the check after it returns "unavailable".
    const signOutsAtEntry = this.signOutCount;
    const addressAtEntry = session.address;
    const assertCurrent = () => {
      if (this.signOutCount !== signOutsAtEntry || this.signOutInFlight > 0) {
        throw new Error("Session signed out during registry publish; aborting.");
      }
      if (this._node?.session?.address !== addressAtEntry) {
        throw new Error("Owner address changed during registry publish; aborting.");
      }
    };
    const walletSigner = this.walletSigner;
    const openkey = this.config.openkey;
    // tcw.ts stays clear of a static import on `@tinycloud/sdk-core`; the OpenKey client wears
    // the library's OpenKeyAuthorizeTinyCloud type, and the owner-message `signMessage` entry
    // is structurally present on the hosted client but not visible through that type. The same
    // intersection-cast pattern is already used at the runtime-signer boundary above.
    const openkeyMessageClient: (OpenKeyAuthorizeTinyCloud & OpenKeyMessageSigner) | undefined =
      openkey ? openkey.client as (OpenKeyAuthorizeTinyCloud & OpenKeyMessageSigner) : undefined;
    const onError = this.config.onRegistryPublishError;
    try {
      // The root build pins one chunk, so this import is merged into the root; its bytes are the
      // tc3891OwnerRegistryRecordRoot TC-858 row. A lazy entry would carry all of sdk-core.
      const registry = await import("../registry-publish");
      return await run(registry, {
        node,
        subject,
        ...(this.config.tinycloudRegistryUrl !== undefined ? { registryUrl: this.config.tinycloudRegistryUrl } : {}),
        ...(this.config.registryChainId !== undefined ? { registryChainId: this.config.registryChainId } : {}),
        ...(this.config.registrySequenceStore ? { registrySequenceStore: this.config.registrySequenceStore } : {}),
        ...(this.config.registryCacheStore ? { registryCacheStore: this.config.registryCacheStore } : {}),
        origin: typeof window === "undefined" ? undefined : window.location?.origin,
        ...(onError ? { onError } : {}),
        assertCurrent,
        resolveSigner: async () => {
          if (signMessage) return { subject, signMessage };
          if (walletSigner) {
            return {
              subject,
              signMessage: (message) => walletSigner.signMessage(message),
            };
          }
          if (openkeyMessageClient && typeof openkeyMessageClient.signMessage === "function") {
            const account = node.address;
            if (!account) return undefined;
            const mode = openkey?.mode ?? "popup";
            const keyId = await resolveOpenKeySigningKey(openkeyMessageClient, account, mode, assertCurrent);
            return {
              subject,
              signMessage: async (message) => {
                const { signature } = await openkeyMessageClient.signMessage!({ message, keyId }, { mode });
                return signature;
              },
            };
          }
          return undefined;
        },
      });
    } catch (error) {
      onError?.(error);
      return "unavailable";
    }
  }

  /**
   * Sign out: end the session on this instance and clear the persisted
   * session. Afterwards accessors return `undefined` and service calls remain
   * unavailable until a fresh sign-in; prior persisted sessions cannot restore.
   */
  signOut = (): Promise<void> => {
    try {
      const node = this._node;
      // Capture before asking the node to retire authority, including when checking a prior operation.
      const liveAddress = node?.address;
      const ownSignature = node?.session?.signature ?? node?.restorableSession?.signature;
      const pendingAddresses = this.pendingRestoreAddresses.size
        ? [...this.pendingRestoreAddresses.keys()]
        : undefined;
      const prior = this.signOutOperation;
      let remote: Promise<void> | undefined;
      if (prior && prior.node === node) {
        if (this.signOutInFlight > 0) return prior.result;
        remote = node?.signOut();
        if (node && remote === prior.remote) return prior.result;
      }
      this.signOutCount++;
      closeActiveModal();
      this.runtimeSigner = undefined;
      this.openKeySession = undefined;
      this.spaceHostingInFlight = undefined;
      this.spaceRegistrationInFlight.clear();
      this.ensureOwnedSpaceHostedInFlight.clear();
      this.restoredNetworkWork = undefined;
      this.invalidatePreparedSignIn();
      this.signOutInFlight++;
      this.persistedRestoreBlocked = true;
      remote ??= node?.signOut();
      remote?.catch(() => undefined);
      const result = (async () => {
        let cleaned = false;
        try {
          try {
            this.resetSessionScopedCaches();
            this._credentialsService = undefined;
            this._shareReceiverService = undefined;
            this._sessionRestoreStatus = "idle";
            this.uiClient.reset();
            const address = liveAddress ?? await this.resolveRestoreAddress().catch(() => undefined);
            const store = this.runtimeGrantStore();
            await serializeRuntimeGrantMutation(store, async () => {
              if (address) await this.clearOwnPersistedSession(address, ownSignature);
              for (const pendingAddress of pendingAddresses ?? []) {
                if (pendingAddress !== address) await this.clearPersistedSession(pendingAddress);
              }
              if (store && address && await this.sessionStorage?.load(address) === null) {
                await store.saveRuntimeGrants(address, []);
              }
            });
            cleaned = true;
          } finally {
            if (!cleaned) this.signOutCleanupFailed = true;
          }
          if (remote) {
            let timer: ReturnType<typeof setTimeout> | undefined;
            try {
              await Promise.race([remote, new Promise<void>((resolve) => { timer = setTimeout(resolve, this.remoteSignOutTimeoutMs); })]);
            } finally {
              clearTimeout(timer);
            }
          }
        } finally {
          this.signOutInFlight--;
        }
      })();
      this.signOutOperation = { node, remote, result };
      if (node) this.signedOutNode = node;
      // A failed node result can precede its cleanup. Repeated calls compare the node's operation identity
      // rather than resolving a new active address and clearing somebody else's session.
      void Promise.all([result, remote]).then(() => {
        if (this.signOutOperation?.result === result) this.signOutOperation = undefined;
      }, () => {
        if (!remote && this.signOutOperation?.result === result) this.signOutOperation = undefined;
      });
      return result;
    } catch (error) {
      return Promise.reject(error);
    }
  };

  /**
   * Which nodes stopped accepting the session key at the latest sign-out that ended a session; see
   * `TinyCloudNode.nodeSignOutStatus()`. Resolves `undefined` before any. `signOut()` does not wait for these node
   * calls, and only a node's first request, within a 48 KiB keepalive allowance, may outlive a page that unloads
   * right after it, once the retire code (loaded when the session starts) has loaded.
   */
  nodeSignOutStatus = (): Promise<NodeSignOutStatus | undefined> =>
    this.signedOutNode?.nodeSignOutStatus() ?? Promise.resolve(undefined);

  /**
   * Clears the stored session for `address` only while it is the signing-out session (`ownSignature`); a newer
   * session saved for the same address is left alone. The session is fenced first, so that a clear that fails
   * cannot let a reload restore it.
   */
  private async clearOwnPersistedSession(address: string, ownSignature: string | undefined): Promise<void> {
    const storage: FenceCapableStorage | undefined = this.sessionStorage;
    if (!storage) return;
    if (ownSignature !== undefined) {
      const owned = invalidateOwnSession(storage, address, ownSignature);
      if (owned !== undefined) return owned;
    }
    let fenceError: unknown;
    if (ownSignature !== undefined) {
      const stored = await storage.load(address);
      if (stored !== null && stored.signature !== ownSignature) return;
      try {
        storage.markSignedOut?.(address, ownSignature);
      } catch (error) {
        fenceError = error;
      }
    }
    await storage.clear(address);
    if (fenceError !== undefined) throw fenceError;
  }

  /** The active session, including one that `restoreSession()` brought back with no wallet attached. */
  session = (): ClientSession | undefined => {
    const s = this._node?.restorableSession;
    if (!s) return undefined;
    const session: ClientSession = {
      address: s.address,
      walletAddress: s.address,
      chainId: s.chainId,
      sessionKey: s.sessionKey,
      siwe: s.siwe,
      signature: s.signature,
    };
    return this._node?.session === undefined ? markWithoutWallet(session) : session;
  };

  address = (): string | undefined => this._node?.address;
  chainId = (): number | undefined => this._node?.restorableSession?.chainId;

  /**
   * Returns whether the session or an unexpired runtime grant covers all entries. Never prompts. With
   * `options.onBehalfOf`, only the session's own permissions and the grants approved for that app count; a grant
   * approved for no app, or for another one, does not. Without it, every grant counts.
   *
   * After a page reload, elevated runtime grants (such as `decrypt` outside secret-key grants) are not
   * persisted, so `hasPermissions` returns `false` until escalated again via {@link requestPermissions}.
   * If the session was restored without a provider, attach one with {@link connectWallet} (or bind a signer
   * with {@link setRuntimePermissionSigner}) before calling {@link requestPermissions}.
   */
  hasPermissions(entries: PermissionEntry[], options?: { readonly onBehalfOf?: string }): boolean {
    const node = this._node;
    if (!node) return false;
    const asker = options?.onBehalfOf;
    return asker === undefined ? node.hasRuntimePermissions(entries) : node.hasRuntimePermissions(entries, { grantCids: this.grantCidsAskedBy(node, asker) });
  }

  /** The apps each installed grant was approved for, by cid. Per node, so a new sign-in starts empty. */
  private readonly grantAskers = new WeakMap<TinyCloudNode, Map<string, Set<string>>>();

  private grantAskersOf(node: TinyCloudNode): Map<string, Set<string>> {
    const known = this.grantAskers.get(node);
    if (known !== undefined) return known;
    const created = new Map<string, Set<string>>();
    this.grantAskers.set(node, created);
    return created;
  }

  private grantCidsAskedBy(node: TinyCloudNode, asker: string): string[] {
    return [...this.grantAskersOf(node)].flatMap(([cid, askers]) => (askers.has(asker) ? [cid] : []));
  }

  /**
   * Resolves once the grants kept from before a page reload are active again, or after at most four seconds. Never
   * rejects. Call it before `hasPermissions` right after a reload, so an app is not under-granted.
   */
  async permissionsReady(): Promise<void> {
    await this.restoredNetworkWork?.grants;
  }

  get did(): string { return this.node.did; }
  get sessionDid(): string { return this.node.sessionDid; }
  get credentialHolderDid(): string { return this.node.credentialHolderDid; }
  get credentialHolderKid(): string { return this.node.credentialHolderKid; }
  get isSessionOnly(): boolean { return this.node.isSessionOnly; }
  get isWalletConnected(): boolean { return this.walletSigner !== undefined; }

  /** Sign protocol bytes with the established session key without exposing key material. */
  async signSessionBytes(bytes: Uint8Array): Promise<Uint8Array> {
    return this.node.signSessionBytes(bytes);
  }

  async createUnifiedOwnerRoot(input: UnifiedOwnerRootInput): Promise<UnifiedOwnerRootReceipt> {
    return this.node.createUnifiedOwnerRoot(input);
  }

  /** See {@link TinyCloudNode.grantCredentialAccess}. */
  async grantCredentialAccess(input: GrantCredentialAccessInput): Promise<CredentialAccessGrant> {
    return this.node.grantCredentialAccess(input);
  }

  /** See {@link TinyCloudNode.createTeamSpace}. */
  async createTeamSpace(input: CreateTeamSpaceInput): Promise<TeamSpace> {
    return this.node.createTeamSpace(input);
  }

  /** See {@link TinyCloudNode.joinTeamSpace}. */
  async joinTeamSpace(input: JoinTeamSpaceInput): Promise<TeamSpaceMembership> {
    return this.node.joinTeamSpace(input);
  }

  async autoSignCredentialBytes(bytes: Uint8Array): Promise<Uint8Array | undefined> {
    return this.node.autoSignCredentialBytes(bytes);
  }

  async approveCredentialBytes(bytes: Uint8Array): Promise<Uint8Array> {
    return this.node.approveCredentialBytes(bytes);
  }

  async activateCompactRuntimeDelegation(input: {
    readonly authorization: string;
    readonly cid: string;
    readonly host: string;
  }): Promise<ValidatedRuntimeDelegation> {
    const session = this._node?.session;
    if (session === undefined) throw new Error("Not signed in. Call signIn() first.");
    return this.withOpenKeySpaceRegistration(() =>
      activateCompactRuntimeDelegationOnNode(this.node, {
        ...input,
        ownerAddress: session.address,
        chainId: session.chainId,
      }),
    );
  }

  credentialSpaceOwnerDid(spaceId: string): string {
    return this.node.credentialSpaceOwnerDid(spaceId);
  }

  /** Root authorization CID of the active session, which {@link session} omits. */
  accountAuthorizationCid(): string {
    const cid = this._node?.restorableSession?.delegationCid;
    if (typeof cid !== "string" || cid.length === 0) {
      throw new Error("Not signed in. Call signIn() first.");
    }
    return cid;
  }

  // ===========================================================================
  // Extension & Lifecycle
  // ===========================================================================

  extend(_extension: Extension): void {
    // Not yet implemented — TinyCloudNode.extend() needed
  }

  cleanup(): void {
    this.uiClient.unregister();
    this.notificationHandler.cancelPendingThrows();
  }

  /**
   * Attach an EIP-1193 browser wallet provider to this client, upgrading a
   * session-only instance (such as one created without `provider` before
   * calling {@link restoreSession}) so it can sign runtime permission grants
   * in {@link requestPermissions} and perform wallet-backed operations.
   */
  connectWallet(
    provider: BrowserWalletProvider,
    options?: { spacePrefix?: string }
  ): void {
    this.invalidatePreparedSignIn();
    this.walletSigner = new BrowserWalletSigner(provider);
    this.provider = this.walletSigner.getProvider();
    this.eip1193Provider = this.provider;
    if (this._node) {
      this._node.connectSigner(this.walletSigner, {
        prefix: options?.spacePrefix,
      });
    }
  }

  // ===========================================================================
  // Delegation Methods (delegate to TinyCloudNode)
  // ===========================================================================

  async createDelegation(params: {
    path: string;
    actions: string[];
    delegateDID: string;
    disableSubDelegation?: boolean;
    expiryMs?: number;
  }): Promise<PortableDelegation> {
    return this.dispatchCurrentNode((node) => node.createDelegation(params));
  }

  /** Owner-sign and admit a bounded renewal lease for the current session. */
  async createRenewalLease(
    expiresAt: Date,
  ): Promise<Awaited<ReturnType<TinyCloudNode["createRenewalLease"]>>> {
    return this.dispatchCurrentNode((node) => node.createRenewalLease(expiresAt));
  }

  /** Verify current node-admitted renewal authority for the current session. */
  async getRenewalEffectiveExpiry(leaseAuthorization: string): Promise<number> {
    return this.dispatchCurrentNode((node) => node.getRenewalEffectiveExpiry(leaseAuthorization));
  }

  /** Create and activate a wallet-rooted delegation for an ephemeral share key. */
  async createOwnerDelegation(
    params: CreateOwnerDelegationParams extends infer PermissionShape
      ? PermissionShape extends CreateOwnerDelegationParams
        ? Omit<PermissionShape, "spaceId"> & { readonly spaceId?: string }
        : never
      : never,
  ): Promise<OwnerDelegationReceipt> {
    return this.dispatchCurrentNode((node) => {
      const spaceId = params.spaceId ?? node.spaceId;
      if (spaceId === undefined) throw new Error("Owner share delegation requires an authenticated space.");
      if ("permissions" in params) {
        return node.createOwnerDelegation({
          delegateDid: params.delegateDid,
          permissions: params.permissions!,
          expiresAt: params.expiresAt,
          spaceId,
        });
      }
      return node.createOwnerDelegation({
        delegateDid: params.delegateDid,
        path: params.path,
        actions: params.actions,
        expiresAt: params.expiresAt,
        spaceId,
      });
    });
  }

  /** Register signed policy material through the Node-owned Policy/v3 runtime. */
  async registerPolicy(
    params: Omit<RegisterPolicyV3Input, "nodeOrigin" | "fetch">,
  ): Promise<RegisterPolicyV3Receipt> {
    return this.dispatchCurrentNode((node) => node.registerPolicy(params));
  }

  /** Authorize a short-lived, one-use v3 delivery against the signed envelope and roots. */
  async authorizeShareDeliveryV3(input: Parameters<TinyCloudNode["authorizeShareDeliveryV3"]>[0]): Promise<Awaited<ReturnType<TinyCloudNode["authorizeShareDeliveryV3"]>>> {
    return this.dispatchCurrentNode((node) => node.authorizeShareDeliveryV3(input));
  }

  /**
   * Issue a delegation using the capability-chain flow (spec:
   * `.claude/specs/capability-chain.md`). When the requested permissions
   * are a subset of the current session's recap, no wallet prompt is
   * shown — the delegation is signed by the session key via WASM. When
   * they are not, this throws `PermissionNotInManifestError` so callers
   * can trigger an escalation flow via {@link requestPermissions}.
   *
   * Pass `{ forceWalletSign: true }` to bypass the derivability check and
   * always use the wallet-signed SIWE path.
   */
  delegateTo = async (
    did: string,
    permissions: PermissionEntry[],
    options?: DelegateToOptions,
  ): Promise<DelegateToResult> => {
    return this.dispatchCurrentNode((node) => node.delegateTo(did, permissions, options));
  };

  materializeDelegation = async (
    did: string,
    request?: ComposedManifestRequest,
  ): Promise<DelegateToResult & { target: ResolvedDelegate }> => {
    return this.dispatchCurrentNode((node) => node.materializeDelegation(did, request));
  };

  materializeDelegations = async (
    request?: ComposedManifestRequest,
  ): Promise<Array<DelegateToResult & { target: ResolvedDelegate }>> => {
    return this.dispatchCurrentNode((node) => node.materializeDelegations(request));
  };

  /**
   * Get the stored manifest (if any). Returns a shallow clone so callers
   * can't accidentally mutate our internal state.
   */
  getManifest(): Manifest | Manifest[] | undefined {
    if (this._manifest === undefined) return undefined;
    return Array.isArray(this._manifest)
      ? this._manifest.map((manifest) => ({ ...manifest }))
      : { ...this._manifest };
  }

  /**
   * Install or replace the stored manifest. Used by apps that compose
   * their manifest at runtime (e.g. after fetching a backend's advertised
   * permissions) and by the escalation flow inside
   * {@link requestPermissions}.
   *
   * The manifest is forwarded to the underlying TinyCloudNode so the
   * next `signIn()` picks it up. If the node has not been constructed
   * yet (pre-init), the manifest is stored locally and forwarded
   * later inside `_init`.
   */
  setManifest(manifest: Manifest | Manifest[]): void {
    this.invalidatePreparedSignIn();
    this._manifest = manifest;
    this._capabilityRequest = undefined;
    // Forward eagerly if the node is already up. Pre-init, the
    // manifest rides into the constructor via `nodeConfig.manifest`
    // inside `_init`, which reads `this._manifest` at that time.
    if (this._node) {
      this._node.setManifest(manifest);
    }
  }

  setCapabilityRequest(request: ComposedManifestRequest): void {
    this.invalidatePreparedSignIn();
    this._capabilityRequest = request;
    this._manifest = request.manifests;
    if (this._node) {
      this._node.setCapabilityRequest(request);
    }
  }

  /**
   * Request additional permissions on top of the currently-signed
   * session. Shows a confirmation modal; on approve, stores a narrow
   * runtime delegation that matching service calls can use. On decline,
   * returns `{ approved: false }` with no state changes.
   *
   * Spec: `.claude/specs/capability-chain.md` §requestPermissions.
   *
   * On approve, this does not mutate the manifest or force a new sign-in.
   * The underlying node creates a secondary delegation to the current
   * session key and records it in the invocation permission map.
   *
   * `options.expiryMs` sets the requested lifetime of the issued step-up
   * delegation, in milliseconds. Omitted, the node's default applies. The
   * node clamps the lifetime to the session expiry, so the issued
   * delegation never outlives the session. The expiry applies when new
   * permissions are requested. Permissions already covered by the session
   * or an existing runtime grant return without a new delegation, so
   * `expiryMs` does not apply to them.
   *
   * `options.onBehalfOf` names the app the permissions are for when this
   * app asks on its behalf; the prompt names both. With it, only the session's own
   * permissions and approvals given for that app count as already covering the request,
   * and a new approval is signed for it even when another app's approval covers the same
   * access. `options.allowPromptSuppression: false`
   * always shows the prompt, ignoring an earlier 30-day opt-out, and offers none; a request
   * to decrypt, create keys or read secrets always does so.
   *
   * The prompt states each entry in plain words derived from the request: the exact resource (for an encryption key,
   * its key path), each action and the expiry. `options.caption` is the app's own short label for the request, such as
   * `"TrustBot's chat history"`; the prompt shows it as plain text beneath that line, attributed to the app, and never
   * in its place. It is cut to 120 characters.
   *
   * An approved request that is not elevated (no decrypt or key creation, nothing in the secrets
   * space, no caveats) is kept with the session and active again after a page reload, with its own
   * signed expiry. An elevated one is not kept across a reload, except a grant made only of exact keys of the owner's
   * own secrets (decrypt and/or key creation, any number of keys), which is kept for its signed expiry.
   *
   * Escalating permissions that are not already covered requires a signing path: a connected wallet
   * provider (via config `provider` or {@link connectWallet}), a runtime signer bound via
   * {@link setRuntimePermissionSigner}, or a configured OpenKey client that supports `signMessage`.
   * On a session restored without any of those (for example `restoreSession()` on an instance created
   * without `provider` or `openkey`), this rejects with a `WALLET_REQUIRED` error before opening any
   * approval modal.
   */
  requestPermissions(
    additional: PermissionEntry[],
    options?: RequestPermissionsOptions,
  ): Promise<RequestPermissionsResult> {
    return this.requestPermissionsKeeping(additional, options, true);
  }

  /** Whether runtime permission escalation has a signing path: attached wallet, bound runtime signer, or OpenKey client. */
  private canSignRuntimePermissions(node: TinyCloudNode): boolean {
    if (node.isSessionOnly !== true) return true;
    if (this.boundRuntimeSigner() !== undefined) return true;
    const openkey = this.config?.openkey;
    const client = openkey?.client as (OpenKeyAuthorizeTinyCloud & OpenKeyMessageSigner) | undefined;
    return openkey !== undefined && typeof client?.signMessage === "function";
  }

  /** `requestPermissions`; `keep` stores the issued non-elevated grants beside the session. The panel stores its own. */
  private async requestPermissionsKeeping(
    additional: PermissionEntry[],
    options: RequestPermissionsOptions | undefined,
    keep: boolean,
  ): Promise<RequestPermissionsResult> {
    validateAdditionalPermissions(additional);

    const manifest = Array.isArray(this._manifest)
      ? this._manifest[0]
      : this._manifest;
    // Escalation requires a stored manifest so the confirmation modal can
    // identify the app asking for additional permissions. Apps that signed
    // in without a manifest must set one via `setManifest` before escalating.
    if (manifest === undefined) {
      throw new Error(
        "requestPermissions requires a stored manifest. Pass `manifest` in the TinyCloudWeb config or call setManifest() before requesting escalation.",
      );
    }

    const node = await this.ensureNode();
    const signOuts = this.signOutCount;
    await this.restoredNetworkWork?.grants;
    const asker = options?.onBehalfOf;
    const grantFilter = asker === undefined ? undefined : { grantCids: this.grantCidsAskedBy(node, asker) };
    const hasRuntimePermissions =
      this._testHooks?.hasRuntimePermissions ?? ((requested) =>
        grantFilter === undefined ? node.hasRuntimePermissions(requested) : node.hasRuntimePermissions(requested, grantFilter));
    if (hasRuntimePermissions(additional)) {
      const delegations = grantFilter === undefined
        ? node.getRuntimePermissionDelegations(additional)
        : node.getRuntimePermissionDelegations(additional, grantFilter);
      return delegations.length > 0
        ? { approved: true, session: this.session(), delegations }
        : { approved: true, session: this.session() };
    }

    if (this._testHooks?.grantPermissions === undefined && !this.canSignRuntimePermissions(node)) {
      throw Object.assign(
        new Error(
          "requestPermissions requires an attached wallet or runtime permission signer. Call connectWallet(provider), setRuntimePermissionSigner(...), or configure OpenKey before requesting permissions.",
        ),
        { code: "WALLET_REQUIRED" as const },
      );
    }

    const grantPermissions = this._testHooks?.grantPermissions ??
      ((approved: PermissionEntry[], grantOptions?: RequestPermissionsOptions) => {
        const signMessage = this.runtimeMessageSigner(openKeySignPresentation(manifest, options?.onBehalfOf));
        const grant = {
          ...(grantOptions?.expiryMs !== undefined ? { expiry: grantOptions.expiryMs } : {}),
          ...(signMessage !== undefined ? { signMessage } : {}),
          ...(asker !== undefined ? { reuseExisting: false } : {}),
        };
        return node.grantRuntimePermissions(approved, Object.keys(grant).length > 0 ? grant : undefined);
      });
    const result = await requestPermissionsCore(additional, {
      manifest,
      showModal: this._testHooks?.showModal ?? ((options) => showPermissionRequestModal(options, this.uiClient.promptScope)),
      skipPrompt: this.runtimeSignedByOpenKey(),
      isPromptSuppressed: () => isPermissionPromptSuppressed(manifest),
      suppressPromptFor30Days: () =>
        suppressPermissionPromptFor30Days(manifest),
      grantPermissions,
    // An elevated request (decrypt, key creation, secrets) is always asked: the "don't ask again" opt-out never covers it.
    }, additional.some((entry) => isElevatedResource(entry)) ? { ...options, allowPromptSuppression: false } : options);
    if (!result.approved) return result;
    if (result.delegations !== undefined) await this.keepGrants(node, result.delegations, asker, keep, signOuts);
    return {
      approved: true,
      session: this.session(),
      ...(result.delegations !== undefined ? { delegations: result.delegations } : {}),
    };
  }

  /**
   * Records which app approved each grant. A grant of one of the owner's secrets' own keys is always stored beside the
   * session (TC-3284); the other non-elevated grants are stored when `keep`.
   */
  private async keepGrants(
    node: TinyCloudNode,
    delegations: readonly PortableDelegation[],
    asker: string | undefined,
    keep: boolean,
    signOuts: number,
  ): Promise<void> {
    if (asker !== undefined) {
      const askers = this.grantAskersOf(node);
      for (const delegation of delegations) askers.set(delegation.cid, new Set([...(askers.get(delegation.cid) ?? []), asker]));
    }
    const address = node.address;
    const store = this.runtimeGrantStore();
    if (store === undefined || address === undefined || this.signOutCount !== signOuts || this.signOutInFlight !== 0) return;
    const isCurrent = () => this.signOutCount === signOuts && this.signOutInFlight === 0 && this._node === node;
    await rememberRuntimeGrants(store, address, delegations.filter((grant) => isSecretKeyGrant(grant, address)), isCurrent);
    if (keep) await rememberAskedGrants(store, address, delegations, asker, isCurrent);
  }

  /**
   * The signer a valid `setRuntimePermissionSigner` call bound to the current session, or undefined. A signer bound to a
   * session that has ended or been replaced is cleared.
   */
  private boundRuntimeSigner(): NonNullable<typeof this.runtimeSigner> | undefined {
    const bound = this.runtimeSigner;
    if (bound === undefined) return undefined;
    const current = this._node?.address;
    const sameSession =
      bound.signOuts === this.signOutCount &&
      this.signOutInFlight === 0 &&
      current !== undefined &&
      current.toLowerCase() === bound.address.toLowerCase();
    if (sameSession) return bound;
    // The session it was set for has ended or been replaced.
    this.runtimeSigner = undefined;
    return undefined;
  }

  private usesConfiguredOpenKey(): boolean {
    if (this.config?.openkey !== undefined) return true;
    if ((this.config?.signStrategy as { openKeyAutoSign?: unknown } | undefined)?.openKeyAutoSign === true) return true;
    const provider =
      this.provider ??
      this.walletSigner?.getProvider?.() ??
      this.config?.provider ??
      this.config?.providers?.web3?.driver;
    return isOpenKeyProvider(provider);
  }

  private recordOpenKeySession(address: string, signature: string | undefined, signOuts: number): void {
    this.openKeySession = { address, signOuts };
    if (signature !== undefined) {
      (this.sessionStorage as FenceCapableStorage | undefined)?.markOpenKeySession?.(address, signature);
    }
  }

  private hasActiveOpenKeySession(): boolean {
    const marker = this.openKeySession;
    if (marker === undefined) return false;
    const current = this._node?.address;
    const same =
      marker.signOuts === this.signOutCount &&
      this.signOutInFlight === 0 &&
      current !== undefined &&
      current.toLowerCase() === marker.address.toLowerCase();
    if (same) return true;
    this.openKeySession = undefined;
    return false;
  }

  /** Whether OpenKey is used by the current session or runtime permission signer. */
  private runtimeSignedByOpenKey(): boolean {
    return (
      this.boundRuntimeSigner()?.openKey === true ||
      this.usesConfiguredOpenKey() ||
      this.hasActiveOpenKeySession()
    );
  }

  /**
   * Signs the SIWE of a runtime permission grant. Precedence: the signer set with `setRuntimePermissionSigner`, then
   * the configured OpenKey client's byte-exact `signMessage` (an OpenKey session's wallet provider does not implement
   * `personal_sign`), signing with the keyId of the connected account after connecting the client first when it is not
   * connected; a missing or ambiguous key throws `OpenKeySigningKeyError`. Without an OpenKey client or a session account,
   * undefined: the connected wallet signs. Only `requestPermissions` calls this; sign-in and session setup never do.
   * `presentation` names the app beside the requesting origin in the OpenKey approval.
   */
  private runtimeMessageSigner(presentation: OpenKeySignPresentation): ((siwe: string) => Promise<string>) | undefined {
    const bound = this.boundRuntimeSigner();
    if (bound !== undefined) {
      return (siwe) => bound.openKey ? bound.signer.signMessage(siwe, presentation) : bound.signer.signMessage(siwe);
    }
    const openkey = this.config?.openkey;
    const client = openkey?.client as (OpenKeyAuthorizeTinyCloud & OpenKeyMessageSigner) | undefined;
    if (openkey === undefined || typeof client?.signMessage !== "function") return undefined;
    // TC-2281: OpenKey opens a sign dialog with no key when `signMessage` carries no keyId, and the dialog dead-ends on "Please connect
    // first to sign messages." So every request names the keyId of the connected account, and a client that is not connected is
    // connected first (popup mode: the browser would block a sign popup after the slow connect popup, so the grant ends with OPENKEY_CONNECTED_RETRY and the
    // next click signs). No key, or a key that is not the session's account, is an OpenKeySigningKeyError: never a request without a keyId.
    const node = this._node;
    const account = node?.address;
    if (node === undefined || account === undefined) return undefined;
    const session = node.session;
    const signOuts = this.signOutCount;
    const mode = openkey.mode ?? "popup";
    // The connect and sign dialogs can outlive the session they were opened for: the same node, account and session object.
    const assertCurrent = (): void => {
      if (this.signOutCount !== signOuts || this.signOutInFlight > 0 || this._node !== node || node.address !== account || node.session !== session) {
        throw new Error("Permission request cancelled because the signed session changed or signed out.");
      }
    };
    return async (siwe) => {
      const keyId = await resolveOpenKeySigningKey(client, account, mode, assertCurrent);
      const { signature } = await client.signMessage!(
        { message: siwe, keyId, ...(client.signMessagePresentation === 1 ? { presentation } : {}) },
        { mode },
      );
      assertCurrent();
      return signature;
    };
  }

  /**
   * Sets the signer for runtime permission grants (`requestPermissions`, and the panel's "allow" buttons), or clears
   * it with no argument. For apps whose sign-in is not the SDK's OpenKey flow, for example a restored session whose
   * wallet provider cannot sign: the signer signs each grant's SIWE as an EIP-191 message (`personal_sign`), and the
   * grant is refused unless the signature recovers to the session's account.
   *
   * Call it after the session is established (including after `restoreSession()` on a session-only client without a
   * wallet provider; alternatively attach an EIP-1193 provider with {@link connectWallet}); it throws without a session.
   * It is bound to that session: sign-out, a new sign-in, a restore, or a session for another account clear it. It is
   * never used for sign-in or session setup. Without it, grants sign through the `openkey` client when configured, else
   * the connected wallet.
   *
   * `options.openKey: true` declares that the signer signs through OpenKey and passes the `presentation` it receives with
   * the message on to OpenKey's approval. Permission requests skip the SDK's own prompt whenever OpenKey is used by the
   * signer or the session.
   */
  setRuntimePermissionSigner(signer?: RuntimePermissionSigner, options?: { openKey?: boolean }): void {
    if (signer === undefined) {
      this.runtimeSigner = undefined;
      return;
    }
    const address = this._node?.address;
    if (address === undefined) throw new Error("setRuntimePermissionSigner requires a signed-in session.");
    this.runtimeSigner = { signer, address, signOuts: this.signOutCount, openKey: options?.openKey === true };
  }

  /** True when the panel may ask for a permission: a manifest, a page signer and a live session exist. */
  private canRequestPanelPermissions(): boolean {
    const manifest = Array.isArray(this._manifest) ? this._manifest[0] : this._manifest;
    return manifest !== undefined && this._node !== undefined && !this._node.isSessionOnly && this._node.session !== undefined;
  }

  /**
   * The panel's request for one tab's entry. A grant is kept with the stored session record so it survives a reload;
   * the entry is not stored when the user signed out while the prompt was open.
   */
  private async requestPanelPermissions(
    entries: PermissionEntry[],
    options: RequestPermissionsOptions,
  ): Promise<{ approved: boolean }> {
    await this.restoredNetworkWork?.grants;
    const signOuts = this.signOutCount;
    const result = await this.requestPermissionsKeeping(entries, options, false);
    const address = this._node?.address;
    const store = this.runtimeGrantStore();
    if (
      result.approved &&
      result.delegations !== undefined &&
      store !== undefined &&
      address !== undefined &&
      this.signOutCount === signOuts &&
      this.signOutInFlight === 0
    ) {
      await rememberRuntimeGrants(store, address, result.delegations,
        () => this.signOutCount === signOuts && this.signOutInFlight === 0 && this._node?.address === address);
    }
    return { approved: result.approved };
  }

  private runtimeGrantStore(): RuntimeGrantStore | undefined {
    const store = this.sessionStorage as Partial<BrowserSessionStorage> | undefined;
    return store?.loadRuntimeGrants !== undefined && store.saveRuntimeGrants !== undefined
      ? (store as BrowserSessionStorage)
      : undefined;
  }

  getRuntimePermissionDelegations(
    permissions?: PermissionEntry[],
  ): readonly PortableDelegation[] {
    return this.node.getRuntimePermissionDelegations(permissions);
  }

  async useRuntimeDelegation(delegation: PortableDelegation): Promise<void> {
    return this.dispatchCurrentNode((node) => node.useRuntimeDelegation(delegation));
  }

  async useDelegation(delegation: PortableDelegation): Promise<DelegatedAccess> {
    return this.dispatchCurrentNode((node) => node.useDelegation(delegation));
  }

  async createSubDelegation(
    parentDelegation: PortableDelegation,
    params: {
      path: string;
      actions: string[];
      delegateDID: string;
      disableSubDelegation?: boolean;
      expiryMs?: number;
      resources?: Array<{
        service: string;
        space?: string;
        path: string;
        actions: string[];
      }>;
    }
  ): Promise<PortableDelegation> {
    return this.dispatchCurrentNode((node) => node.createSubDelegation(parentDelegation, params));
  }

  async revokeDelegation(cid: string): Promise<Result<DelegationRevocationReceipt, DelegationError>> {
    return this.dispatchCurrentNode((node) => node.revokeDelegation(cid));
  }

  async checkPermission(path: string, action: string): Promise<Result<boolean, DelegationError>> {
    return this.dispatchCurrentNode((node) => node.checkPermission(path, action));
  }

  // ===========================================================================
  // Static Methods
  // ===========================================================================

  /**
   * Receive and retrieve data from a native TinyCloud bearer delegation.
   * Static method — no sign-in required. Verifies the parent with browser WASM and routes through the owner's registry.
   */
  public static async receiveShare<T = unknown>(
    link: string,
    key?: string,
    options?: { readonly binary?: boolean },
  ): Promise<Result<ShareReceiveResult<T>, DelegationError>> {
    const wasmBindings = new BrowserWasmBindings();
    await wasmBindings.ensureInitialized();

    try {
      const node = new TinyCloudNode({
        wasmBindings,
        registrySequenceStore: createLocalStorageRegistrySequenceStore(),
        registryCacheStore: createLocalStorageRegistryCacheStore(),
        newUserHost: null,
        autoDiscoverLocalNode: false,
      });
      const received = await node.sharing.receive(link, {
        autoSubdelegate: false,
        useSessionKey: false,
      });
      if (received.ok === false) return { ok: false, error: {
        code: received.error.code, message: "Could not receive shared data.", service: "delegation",
      } };
      const share = received.data;

      // receive() has verified the parent CID, signature, space and embedded key.
      // Its recorded host is never promoted to routing authority.
      let registeredHost: string | undefined;
      const delegateResponse = await (share.resourceTransport ?? node.resourceTransport)(
        [{ resource: share.spaceId, access: "read" }],
        async (target) => {
          const response = await target.fetch(`${target.url}/delegate`, {
            method: "POST",
            headers: { Authorization: share.delegation.authHeader! },
            redirect: "error",
          });
          if (response.ok) registeredHost = target.url;
          return response;
        },
      );
      if (!delegateResponse.ok) {
        return {
          ok: false,
          error: {
            code: "DELEGATION_FAILED",
            message: "Could not activate the shared delegation.",
            service: "delegation",
          },
        };
      }

      // The public static API accepts full keys, unlike the path-prefixed ShareAccess.
      const kvResult = await share.kv.get<T>(key ?? share.path, { ...options, prefix: "" });

      if (kvResult.ok === true) {
        return {
          ok: true as const,
          data: {
            data: kvResult.data.data,
            delegation: share.delegation,
            path: share.path,
            spaceId: share.spaceId,
            host: registeredHost!,
          },
        };
      }

      const routed = routingFailure(kvResult.error);
      if (routed) return { ok: false, error: { code: routed.code, message: "Could not access shared data.", service: "delegation" } };
      return {
        ok: false as const,
        error: {
          code: "DATA_FETCH_FAILED",
          message: "Could not fetch shared data.",
          service: "delegation" as const,
        },
      };
    } catch (err) {
      const routed = routingFailure(err);
      if (routed) return { ok: false, error: { code: routed.code, message: "Could not access shared data.", service: "delegation" } };
      return {
        ok: false,
        error: {
          code: "DECODE_FAILED",
          message: "Could not process the sharing link.",
          service: "delegation",
        },
      };
    }
  }
}
