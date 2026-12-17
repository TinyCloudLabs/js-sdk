/**
 * @tinycloud/node-sdk
 *
 * TinyCloud SDK for Node.js environments.
 *
 * This package provides Node.js-specific implementations of the TinyCloud SDK:
 * - PrivateKeySigner: Sign messages using a private key
 * - NodeUserAuthorization: Authorize users with configurable sign strategies
 * - MemorySessionStorage: Store sessions in memory
 * - FileSessionStorage: Persist sessions to the file system
 *
 * @example
 * ```typescript
 * import { TinyCloud } from '@tinycloud/sdk-core';
 * import {
 *   NodeUserAuthorization,
 *   PrivateKeySigner,
 *   FileSessionStorage,
 * } from '@tinycloud/node-sdk';
 *
 * const signer = new PrivateKeySigner(process.env.PRIVATE_KEY);
 * const auth = new NodeUserAuthorization({
 *   signer,
 *   signStrategy: { type: 'auto-sign' },
 *   domain: 'api.myapp.com',
 *   sessionStorage: new FileSessionStorage('/tmp/sessions'),
 * });
 *
 * const tc = new TinyCloud(auth);
 * await tc.signIn();
 * ```
 *
 * @packageDocumentation
 */

// Register Node.js-specific defaults (NodeWasmBindings, PrivateKeySigner)
// This must be imported before TinyCloudNode is used, so it runs on module load.
import "./nodeDefaults";
import "./replication/node-loader";

// Re-export core values
export {
  TinyCloud,
  NodeUnreachableError,
  classifyNodeTransport,
  deriveLocalLinkCandidatesFromRemoteUrl,
  rankReachableDestinations,
  type ActiveNodeInfo,
  type NodeTransportKind,
} from "@tinycloud/sdk-core";
export { NodeNotRespondingError, NodeIdentityMismatchError, PartialNodeWriteError } from "@tinycloud/sdk-services";

// Re-export core types
export type {
  TinyCloudConfig,
  ISigner,
  ISessionStorage,
  IUserAuthorization,
  ClientSession,
  ClientSignInResult,
  SignInResult,
  SignInWarning,
  Extension,
  SignInOptions,
  PersistedSessionData,
  TinyCloudSession,
  INotificationHandler,
  IENSResolver,
  IWasmBindings,
  ISessionManager,
  ISpaceCreationHandler,
  SpaceCreationContext,
  CanonicalAddress,
  CanonicalParsedNetworkId,
  DidCacheKeyOptions,
  DidEqualsOptions,
  PkhDidParts,
  TinyCloudDebugEvent,
  TinyCloudDebugLevel,
  TinyCloudDebugEnableOptions,
  TinyCloudDebugTimer,
  StorageAccountUsage,
  StorageFullEvent,
  StorageStatus,
  StorageStatusOptions,
  StorageUsage,
  StorageUsageState,
  IStorageService,
} from "@tinycloud/sdk-core";
export type {
  AuthorityRefusal,
  KVListPage,
  KVReadThrough,
  KVReplicaHandle,
  KVReplicaSpec,
  KVReplicaStorage,
  KVReplicationController,
  KVReplicationDeps,
  LocalGetResult,
  LocalListResult,
  LocalReadMeta,
  LocalReplicaStatus,
  LocalSyncResult,
  PendingWriteRecord,
  PendingWriteState,
  PendingWriteStore,
  PinnedKey,
  PurgeTarget,
  ReplicaAuthorityState,
  ReplicaCoverage,
  ReplicaDevice,
  ReplicaGatedHandle,
  ReplicaInspectedStatus,
  ReplicaGrantInfo,
  ReplicaState,
  ReplicaStatusEntry,
  ReplicationAuthority,
  ReplicationControl,
  ReplicationEvent,
  ReplicationIdentity,
  ReplicationOptions,
  ReplicationPurgeReport,
  ReplicaLocalEraseOutcome,
  ReplicaPurgeError,
  ReplicaPurgeFailedEvent,
  ReplicaPurgeLocalCopyResult,
  ReplicaPurgeTrigger,
  ReplicationReason,
  ReplicationScheduler,
  ResolvedReplicationOptions,
} from "@tinycloud/sdk-core";

// Re-export core values for extensibility
export {
  SilentNotificationHandler,
  AutoApproveSpaceCreationHandler,
  defaultSpaceCreationHandler,
  IdentityParseError,
  addressStorageKey,
  canonicalizeAddress,
  canonicalizeDid,
  canonicalizeDidUrl,
  canonicalizeNetworkId,
  didCacheKey,
  didEquals,
  isEvmAddress,
  makePkhSpaceId,
  parsePkhDid,
  pkhDid,
  principalDid,
  principalDidEquals,
  publicJwk,
  parseCanonicalNetworkId,
  TinyCloudDebugLogger,
  tinyCloudDebugLogger,
  enableTinyCloudDebug,
  disableTinyCloudDebug,
  getTinyCloudDebugLogs,
  clearTinyCloudDebugLogs,
  installTinyCloudDebugGlobals,
  isStorageFullError,
  STORAGE_FULL_MESSAGE,
  STORAGE_WRITE_TOO_LARGE_MESSAGE,
  STORAGE_MANAGE_URL,
  storageUsageState,
} from "@tinycloud/sdk-core";

// Signers
export { PrivateKeySigner } from "./signers/PrivateKeySigner";

// Storage implementations
export { MemorySessionStorage } from "./storage/MemorySessionStorage";
export { FileSessionStorage } from "./storage/FileSessionStorage";

// Authorization
export {
  NodeUserAuthorization,
  isHostedOwnerProofRefusal,
  type NodeUserAuthorizationConfig,
  type OpenKeyAuthorizeInput,
  type OpenKeyAuthorizationResultV1,
  type PreparedOpenKeyAuthorization,
  type SpaceHosting,
} from "./authorization/NodeUserAuthorization";
export { isAppKeyHostBound } from "./authorization/appKeyHostBinding";

// OpenKey integration adapter — Sol continuation contract requires a
// production entry point that wires OpenKey's authorizeTinyCloud into
// NodeUserAuthorization.signInWithOpenKey. Callers pass a concrete
// OpenKey (or any structurally compatible) instance and get back the
// authorizeFn callback shape the node-sdk consumes.
export {
  wireOpenKeyAuthorize,
  type OpenKeyAuthorizeTinyCloud,
  type OpenKeyBridgeInput,
  type NodeUserAuthorizationAuthorizeFn,
} from "./authorization/openKeyBridge";

// Sign strategies — value exports
export {
  createOpenKeyCallbackSigningStrategy,
  defaultSignStrategy,
} from "./authorization/strategies";

// Sign strategies — type exports (re-exported from sdk-core + Node.js-specific types)
export type {
  SignRequest,
  SignResponse,
  SignCallback,
  AutoSignStrategy,
  AutoRejectStrategy,
  CallbackStrategy,
  OpenKeySigningStrategyOptions,
  OpenKeySigningRequestBody,
  OpenKeySigningResponseBody,
  OpenKeyCallbackStrategy,
  NodeEventEmitterStrategy,
  SignStrategy,
} from "./authorization/strategies";

// High-level API
export {
  TinyCloudNode,
  UnsupportedSessionRestoreError,
  InvalidRestoredSessionError,
  RenewalLeaseOriginalExpiredError,
  type TinyCloudNodeConfig,
  type DelegateToOptions,
  type DelegateToResult,
  type RuntimePermissionGrantOptions,
  type RuntimePermissionCheckOptions,
  type EnsureEncryptionNetworkOptions,
  type CreateOwnerDelegationParams,
  type OwnerDelegationReceipt,
  type RegisterPolicyV3Input,
  type RegisterPolicyV3Receipt,
  type UnifiedOwnerRootInput,
  type UnifiedOwnerRootReceipt,
  type SecretReadInput,
  type SecretPermissionHint,
  type SecretReadResult,
  type BootstrapWarning,
  type BootstrapCompletionMarker,
  BOOTSTRAP_COMPLETION_MARKER_KEY,
  BOOTSTRAP_COMPLETION_MARKER_VERSION,
  ACCEPTED_MARKER_VERSIONS,
} from "./TinyCloudNode";
export type {
  CreateTeamSpaceInput,
  GrantCredentialAccessInput,
  JoinTeamSpaceInput,
  TeamSpaceMembership,
} from "./team-space";
export {
  createOrgMembershipRequirement,
  createXAccountCredentialRequirement,
  teamSpaceCapabilityCeiling,
  teamSpaceMemberCapabilities,
  validateTeamSpace,
  type CredentialAccessGrant,
  type TeamSpace,
} from "@tinycloud/sdk-core";
export {
  extractSiweExpiration,
  SECRET_KEY_GRANT_DEFAULT_MS,
  SECRET_KEY_GRANT_MAX_MS,
  secretKeyGrantExpiryMs,
} from "./delegateToHelpers";
export type { NodeSignOutFailure, NodeSignOutStatus } from "./sessionRetire";
export type { OwnerDelegationPermission } from "@tinycloud/sdk-core";

export { AccountService } from "./account/AccountService";
export type {
  AccountApplication,
  AccountApplicationListOptions,
  AccountApplicationRegisterOptions,
  AccountDelegation,
  AccountDelegationListOptions,
  AccountDelegationRevokeOptions,
  AccountIndexEnsureResult,
  AccountIndexRebuildResult,
  AccountIndexStatus,
  AccountIndexedReadOptions,
  AccountServiceConfig,
  AccountSpace,
  AccountSpaceListOptions,
  AccountStatus,
  RegisterBatchSuccess,
} from "./account/AccountService";

// Capability-chain primitives (spec: .claude/specs/capability-chain.md).
export {
  type PermissionEntry,
  type Manifest,
  type ManifestDefaults,
  type ManifestDoc,
  type ManifestDocPointer,
  type ManifestSecretActions,
  type ComposeManifestOptions,
  type ComposedManifestRequest,
  type ManifestRegistryRecord,
  type ResolvedCapabilities,
  type ResolvedDelegate,
  type ResolvedManifestDoc,
  type ResourceCapability,
  type SpaceAbilitiesMap,
  ACCOUNT_REGISTRY_PATH,
  ACCOUNT_REGISTRY_SPACE,
  DEFAULT_MANIFEST_SPACE,
  DEFAULT_MANIFEST_VERSION,
  MAX_MANIFEST_DOC_TEXT_LENGTH,
  MAX_MANIFEST_DOC_URL_LENGTH,
  MAX_MANIFEST_DOCS,
  VAULT_PERMISSION_SERVICE,
  CaveatedDelegationUnsupportedError,
  PermissionNotInManifestError,
  SessionExpiredError,
  ManifestValidationError,
  ownerFullAccess,
  composeManifestRequest,
  resolveManifest,
  resolveManifestDocs,
  validateManifest,
  loadManifest,
  isCapabilitySubset,
  expandActionShortNames,
  expandPermissionEntries,
  expandPermissionEntry,
  parseExpiry,
  resourceCapabilitiesToSpaceAbilitiesMap,
} from "@tinycloud/sdk-core";

// WASM bindings
export { NodeWasmBindings } from "./NodeWasmBindings";

// Delegation
export { DelegatedAccess } from "./DelegatedAccess";
export type { DelegatedSecretReadInput, RestorableSession } from "./DelegatedAccess";
export {
  serializeDelegation,
  deserializeDelegation,
  grantAuthRequest,
  activateCompactRuntimeDelegation,
  activateValidatedRuntimeDelegation,
  siweRuntimeDelegation,
  signedCompactUcanExpiry,
  RUNTIME_DELEGATION_REJECTIONS,
  RuntimeDelegationRejectedError,
  MissingSpacesError,
} from "./delegation";
export type {
  PortableDelegation,
  AuthRequestArtifact,
  AuthDelegationArtifact,
  DelegationAuthority,
  CompactRuntimeDelegationInput,
  RuntimeDelegationRejection,
  RuntimeDelegationActivator,
  SessionGrantProof,
  ValidatedRuntimeDelegation,
  VerifiedSessionGrant,
} from "./delegation";

// Re-export KV service values
export {
  DEFAULT_SIGNED_READ_URL_EXPIRY_MS,
  KVService,
  PrefixedKVService,
} from "@tinycloud/sdk-core";

// Re-export KV service types
export type {
  IKVService,
  KVServiceConfig,
  KVCreateSignedReadUrlOptions,
  KVResponse,
  KVBatchReadResponse,
  KVSignedReadUrlResponse,
  IPrefixedKVService,
} from "@tinycloud/sdk-core";

// Re-export SQL service values
export { SQLService, SQLAction, DatabaseHandle } from "@tinycloud/sdk-core";

// Re-export SQL service types
export type {
  ISQLService,
  IDatabaseHandle,
  SQLServiceConfig,
  SqlValue,
  SqlStatement,
  QueryOptions,
  ExecuteOptions,
  BatchOptions,
  QueryResponse,
  ExecuteResponse,
  BatchResponse,
  SQLActionType,
} from "@tinycloud/sdk-core";

// Re-export DuckDB service values
export {
  DuckDbService,
  DuckDbDatabaseHandle,
  DuckDbAction,
} from "@tinycloud/sdk-core";

// Re-export DuckDB service types
export type {
  IDuckDbService,
  IDuckDbDatabaseHandle,
  DuckDbServiceConfig,
  DuckDbQueryOptions,
  DuckDbExecuteOptions,
  DuckDbBatchOptions,
  DuckDbOptions,
  DuckDbValue,
  DuckDbStatement,
  DuckDbQueryResponse,
  DuckDbExecuteResponse,
  DuckDbBatchResponse,
  DuckDbActionType,
  SchemaInfo,
  TableInfo,
  ColumnInfo,
  ViewInfo,
} from "@tinycloud/sdk-core";

// Re-export Vault service values
export {
  DataVaultService,
  VaultHeaders,
  SecretsService,
  SECRET_NAME_RE,
  canonicalizeSecretScope,
  appSecretScope,
  SECRET_SCOPE_RE,
  MAX_SECRET_SCOPE_LENGTH,
  TC832_RESERVED_SCOPES,
  parseSecretCatalogKey,
  resolveSecretListPrefix,
  resolveSecretPath,
} from "@tinycloud/sdk-core";

// Re-export Vault and Secrets service types
export type {
  IDataVaultService,
  DataVaultConfig,
  VaultPutOptions,
  VaultGetOptions,
  VaultListOptions,
  VaultEntry,
  VaultNetworkReadResult,
  VaultError,
  ISecretsService,
  SecretCatalogEntry,
  SecretEntry,
  SecretPayload,
  SecretType,
  SecretsError,
  ResolvedSecretPath,
  ParsedSecretCatalogKey,
  SecretScopeOptions,
  SecretPutOptions,
  SecretGetOptions,
} from "@tinycloud/sdk-core";

// Re-export encryption service values and helpers
export {
  EncryptionService,
  DecryptTransportResponseError,
  parseNetworkId,
  buildNetworkId,
  isNetworkId,
  networkDiscoveryKey,
  NetworkIdError,
  ENCRYPTION_NETWORK_URN_PREFIX,
  NETWORK_NAME_PATTERN,
  canonicalizeEncryptionJson,
  canonicalHashHex,
  hexEncode,
  hexDecode,
  encryptionBase64Encode,
  encryptionBase64Decode,
  encryptionUtf8Encode,
  encryptionUtf8Decode,
  encryptToNetwork,
  decryptEnvelopeWithKey,
  validateEnvelope,
  generateRandomReceiverKey,
  deriveSignedReceiverKey,
  buildCanonicalDecryptRequest,
  buildDecryptFacts,
  buildDecryptAttenuation,
  buildDecryptInvocation,
  checkDecryptInvocationInput,
  verifyDecryptResponse,
  canonicalSignedResponse,
  openWrappedKey,
  discoverNetwork,
  ensureNetworkUsableForDecrypt,
  DEFAULT_ENCRYPTION_ALG,
  ENVELOPE_VERSION,
  DEFAULT_KEY_VERSION,
  DECRYPT_FACT_TYPE,
  DECRYPT_RESULT_TYPE,
  DECRYPT_ACTION,
  ENCRYPTION_SERVICE,
  ENCRYPTION_SERVICE_SHORT,
  encryptionError,
} from "@tinycloud/sdk-core";
export type {
  IEncryptionService,
  EncryptionServiceConfig,
  DecryptTransport,
  EncryptToNetworkOptions,
  DecryptEnvelopeOptions,
  ParsedNetworkId,
  BuildDecryptInvocationInput,
  BuiltDecryptInvocation,
  CanonicalJson,
  DecryptCapabilityProof,
  DecryptInvocationFact,
  DecryptInvocationSigner,
  DecryptRequestBody,
  DecryptResponseBody,
  EncryptionCrypto,
  EncryptionError,
  EncryptionErrorInput,
  InlineEncryptedEnvelope,
  NetworkDescriptor,
  ReceiverKeyPair,
  ReceiverKeySigner,
  EncryptToNetworkInput,
  EncryptToNetworkResult,
  CanonicalDecryptRequest,
  BuildCanonicalDecryptRequestInput,
  BuildDecryptFactsInput,
  RandomReceiverKeyInput,
  SignedReceiverKeyInput,
  VerifyDecryptResponseInput,
  DiscoverNetworkInput,
  DiscoveredNetwork,
  DiscoverySource,
  NodeDescriptorFetcher,
  WellKnownDescriptorFetcher,
} from "@tinycloud/sdk-core";

// Re-export Hooks service values
export { HooksService } from "@tinycloud/sdk-core";

// Re-export Hooks service types
export type {
  IHooksService,
  HookServiceName,
  HookSubscription,
  HookEvent,
  HookStreamEvent,
  HookWebhookScope,
  HookWebhookRegistration,
  HookWebhookRecord,
  HookWebhookListOptions,
  HookWebhookUnregisterOptions,
  SubscribeOptions,
  HooksServiceConfig,
} from "@tinycloud/sdk-core";

// Re-export v2 Delegation service values
export {
  DelegationManager,
  SharingService,
  createSharingService,
  inspectShareToken,
  DelegationErrorCodes,
} from "@tinycloud/sdk-core";

// Re-export v2 Delegation types
export type {
  DelegationManagerConfig,
  ISharingService,
  SharingServiceConfig,
  EncodedShareData,
  ReceiveOptions,
  ShareAccess,
  DelegateReceivedShareParams,
  DelegatedShareAccess,
  Delegation,
  DelegationRevocationReceipt,
  AccountDelegationResource,
  AccountDelegationRecord,
  AccountDelegationPage,
  AccountDelegationQueryOptions,
  CreateDelegationParams,
  DelegationResult,
  DelegationError,
  DelegationErrorCode,
  JWK,
  KeyType,
  KeyInfo,
  CapabilityEntry,
  DelegationRecord,
  SpaceOwnership,
  SpaceInfo,
  ShareSchema,
  ShareLink,
  ShareLinkData,
  IngestOptions,
  GenerateShareParams,
  DelegationChain,
  DelegationChainV2,
  DelegationDirection,
  DelegationFilters,
} from "@tinycloud/sdk-core";

// Re-export CapabilityKeyRegistry values (v2)
export {
  CapabilityKeyRegistry,
  createCapabilityKeyRegistry,
  CapabilityKeyRegistryErrorCodes,
} from "@tinycloud/sdk-core";

// Re-export CapabilityKeyRegistry types (v2)
export type {
  ICapabilityKeyRegistry,
  StoredDelegationChain,
  CapabilityKeyRegistryErrorCode,
} from "@tinycloud/sdk-core";

// Re-export SpaceService values (v2)
export {
  SpaceService,
  SpaceErrorCodes,
  createSpaceService,
  parseSpaceUri,
  buildSpaceUri,
  makePublicSpaceId,
  Space,
} from "@tinycloud/sdk-core";

// Re-export SpaceService types (v2)
export type {
  ISpaceService,
  SpaceServiceConfig,
  SpaceErrorCode,
  ISpace,
  SpaceConfig,
  ISpaceScopedDelegations,
  ISpaceScopedSharing,
} from "@tinycloud/sdk-core";

// Protocol version checking
export {
  ProtocolMismatchError,
  VersionCheckError,
  UnsupportedFeatureError,
  checkNodeInfo,
} from "@tinycloud/sdk-core";

// Re-export ServiceContext value for advanced usage
export { ServiceContext } from "@tinycloud/sdk-core";

// Re-export ServiceContext types for advanced usage
export type {
  ServiceContextConfig,
  ServiceSession,
  InvokeFunction,
  FetchFunction,
  TelemetryConfig,
  TelemetryEventHandler,
} from "@tinycloud/sdk-core";

// Re-export KeyProvider interface from sdk-core
export type { KeyProvider } from "@tinycloud/sdk-core";

// Key management for node-sdk
export {
  WasmKeyProvider,
  type WasmKeyProviderConfig,
  createWasmKeyProvider,
} from "./keys/WasmKeyProvider";

// Read-through replication storage (TC-858 §11.1): Node entry ONLY —
// loading the adapter is lazy (replica/sqlite/wasm import at first use),
// but the export itself must never reach `@tinycloud/node-sdk/core`.
export {
  sqliteReplicaStorage,
  createProfileReplicaPurge,
  REPLICA_LOGOUT_PENDING_FILE,
  assertProfileLogoutClear,
  logoutPrincipalDigest,
  RESTORED_GATE_MESSAGE,
  type ProfileReplicaPurge,
  type ProfileReplicaDeferredToken,
} from "./replication/sqlite";
