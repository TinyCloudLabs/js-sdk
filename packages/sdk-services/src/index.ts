/**
 * TinyCloud SDK Services
 *
 * Platform-agnostic services with plugin architecture for TinyCloud.
 *
 * @packageDocumentation
 * @module @tinycloud/sdk-services
 *
 * @example
 * ```typescript
 * import {
 *   ServiceContext,
 *   BaseService,
 *   Result,
 *   ErrorCodes,
 * } from '@tinycloud/sdk-services';
 *
 * // Create a context
 * const context = new ServiceContext({
 *   invoke: wasmInvoke,
 *   hosts: ['https://node.tinycloud.xyz'],
 * });
 *
 * // Create and register a service
 * const kv = new KVService({ prefix: 'myapp' });
 * context.registerService('kv', kv);
 * kv.initialize(context);
 *
 * // Use the service
 * const result = await kv.get('key');
 * if (result.ok) {
 *   console.log(result.data);
 * }
 * ```
 */

// Core types
export type {
  Result,
  ServiceError,
  PermissionHint,
  StorageQuotaInfo,
  ErrorCode,
  IServiceContext,
  IService,
  ServiceSession,
  RetryPolicy,
  RetryStats,
  InvokeFunction,
  InvokeAnyFunction,
  InvokeAnyEntry,
  InvocationFact,
  InvocationFacts,
  FetchFunction,
  FetchRequestInit,
  FetchResponse,
  ServiceHeaders,
  EventHandler,
  TelemetryConfig,
  TelemetryEventHandler,
  ServiceRequestEvent,
  ServiceResponseEvent,
  ServiceErrorEvent,
  ServiceRetryEvent,
  TelemetrySpanEvent,
} from "./types";

export {
  ErrorCodes,
  defaultRetryPolicy,
  TelemetryEvents,
  ok,
  err,
  serviceError,
} from "./types";

export {
  TinyCloudDebugLogger,
  tinyCloudDebugLogger,
  enableTinyCloudDebug,
  disableTinyCloudDebug,
  getTinyCloudDebugLogs,
  clearTinyCloudDebugLogs,
  installTinyCloudDebugGlobals,
} from "./debug";
export type {
  TinyCloudDebugEvent,
  TinyCloudDebugLevel,
  TinyCloudDebugEnableOptions,
  TinyCloudDebugTimer,
} from "./debug";

// Zod schemas and validation
export {
  // Schemas
  ServiceErrorSchema,
  KVResponseHeadersSchema,
  KVListResponseSchema,
  ServiceRequestEventSchema,
  ServiceResponseEventSchema,
  ServiceErrorEventSchema,
  ServiceRetryEventSchema,
  TelemetrySpanEventSchema,
  RetryPolicySchema,
  ServiceSessionSchema,
  GenericResultSchema,
  GenericKVResponseSchema,
  KVListResultSchema,
  // Schema factories
  createResultSchema,
  createKVResponseSchema,
  // Validation functions
  validateServiceError,
  validateKVListResponse,
  validateKVResponseHeaders,
  validateServiceSession,
  validateRetryPolicy,
  validateServiceRequestEvent,
  validateServiceResponseEvent,
  validateTelemetrySpanEvent,
} from "./types.schema";

export type {
  // Inferred types from schemas
  ValidationError,
  ServiceErrorType,
  KVResponseHeadersType,
  KVListResponseType,
  GenericKVResponseType,
  KVListResultType,
  ServiceRequestEventType,
  ServiceResponseEventType,
  ServiceErrorEventType,
  ServiceRetryEventType,
  TelemetrySpanEventType,
  RetryPolicyType,
  ServiceSessionType,
} from "./types.schema";

// Context
export { ServiceContext } from "./context";
export type { ServiceContextConfig } from "./context";
export {
  createResourceRoutingFetch,
  createResourceTransportInvocationFetch,
  routeResourceRequest,
  routingResourceOf,
  isVaultResourceUri,
  namesVaultResourceUri,
  verifyResourceDestination,
  NodeNotRespondingError,
  NodeIdentityMismatchError,
  ResourceNotRoutedError,
  PartialNodeWriteError,
  routingFailure,
  failureRetiresNodeIdentity,
} from "./resourceRouting";
export { createNodeIdentityCache, NODE_IDENTITY_CACHE_TTL_MS } from "./nodeIdentityCache";
export type { NodeIdentityCache } from "./nodeIdentityCache";
export type { ResourceAccess, ResourceDestination, ResourceNodeInfo, ResourceRoutingConfig, ResourceTransport, ResourceTransportTarget, ResourceTransportOptions } from "./resourceRouting";

// Developer request log
export type { RequestEvent, RequestLog, RequestLogReader, RequestSink, RequestService } from "./telemetry/requestLog";

// Errors
export {
  authRequiredError,
  authExpiredError,
  networkError,
  timeoutError,
  abortedError,
  notFoundError,
  permissionDeniedError,
  wrapError,
  errorResult,
  storageQuotaExceededError,
  storageLimitReachedError,
  storageRejectionError,
  nodeRetryError,
  parseStorageQuotaBytes,
  parseStorageRejection,
  type StorageAccountUsage,
  type StorageRejectionDetails,
  isStorageFullError,
  STORAGE_FULL_MESSAGE,
  STORAGE_WRITE_TOO_LARGE_MESSAGE,
  parseAuthError,
  authUnauthorizedError,
  authorizationVerdictOf,
  validatedCapabilityOf,
  parseCapabilityResource,
  type AuthorizationVerdict,
  parsePermissionHint,
  parsePermissionHintFromErrorText,
} from "./errors";

// Base service
export { BaseService } from "./base/index";
export type {
  ServiceConstructor,
  ServiceRegistration,
  BaseServiceOptions,
  RequestSignal,
} from "./base/index";

// KV service
export {
  DEFAULT_SIGNED_READ_URL_EXPIRY_MS,
  KVService,
  PrefixedKVService,
  IKVService,
  KVAction,
} from "./kv";
export type {
  IPrefixedKVService,
  KVServiceConfig,
  KVGetOptions,
  KVPutOptions,
  KVBatchPutItem,
  KVBatchPutOptions,
  KVBatchPutResponse,
  KVBatchReadResponse,
  KVListOptions,
  KVDeleteOptions,
  KVHeadOptions,
  KVCreateSignedReadUrlOptions,
  KVResponse,
  KVListResponse,
  KVSignedReadUrlResponse,
  KVChange,
  KVChangesAuthority,
  KVChangesOptions,
  KVChangesResponse,
  KVResponseHeaders,
  KVActionType,
} from "./kv";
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
  ReplicaPeerCommit,
  ReplicaState,
  ReplicaStatusEntry,
  ReplicationAuthority,
  ReplicationControl,
  ReplicationEvent,
  ReplicationIdentity,
  ReplicationOptions,
  ReplicationPurgeReport,
  ReplicationReason,
  ReplicationScheduler,
  ResolvedReplicationOptions,
} from "./kv/replication";
export type {
  ConsentDeadlineMs,
  ClampConsentAnchor,
  EffectiveGrantExpiry,
  EffectiveGrantExpiryInput,
  MintRemainingMs,
  NeedsSilentRenewal,
  ReplicaAccountGate,
  ReplicaBrowserGateAccess,
  ReplicaBrowserGateSnapshot,
  ReplicaBrowserGateTx,
  ReplicaClock,
  ReplicaAdmitHook,
  ReplicaBrowserPageAdmission,
  ReplicaConsentAnchor,
  ReplicaConsentSource,
  ReplicaDenyInput,
  ReplicaDenyOutcome,
  ReplicaDeliveryDecision,
  ReplicaEraseReport,
  ReplicaGateAccess,
  ReplicaGatedError,
  ReplicaGateReason,
  ReplicaGateScope,
  ReplicaGateSnapshot,
  ReplicaGatedSpec,
  ReplicaGatedStorage,
  ReplicaGateTx,
  ReplicaGuardedStore,
  ReplicaGrantPolicy,
  ReplicaLifecycleGate,
  ReplicaLocalEraseOutcome,
  ReplicaPurgeError,
  ReplicaPurgeFailedEvent,
  ReplicaPurgeLocalCopyResult,
  ReplicaPurgeTrigger,
  ReplicaPageAdmission,
  ReplicaPartitionEraser,
  ReplicaPartitionIndexEntry,
  ReplicaPrivateGateHash,
  ReplicaPurgeIntent,
  ReplicaQuotaLedger,
  ReplicaQuotaSpec,
  ReplicaSessionStamp,
  ReplicaStampedReply,
  SaltedHash,
} from "./kv/replication";
export {
  CLEAR_PENDING_WARNING,
  canonicalReplicationIdentity,
  kvPrefixCovers,
  replicationIdentityKey,
  requiresSecretsOptIn,
} from "./kv/replication";

// SQL service
export { SQLService, DatabaseHandle, SQLMigrations, SQLAction } from "./sql";
export type { ISQLService, IDatabaseHandle, ISQLMigrations } from "./sql";
export type {
  SQLServiceConfig,
  QueryOptions,
  ExecuteOptions,
  BatchOptions,
  SqlValue,
  SqlStatement,
  QueryResponse,
  ExecuteResponse,
  BatchResponse,
  SqlMigration,
  SqlMigrationApplyOptions,
  SqlMigrationApplyResponse,
  SQLActionType,
} from "./sql";

// DuckDB service
export { DuckDbService, DuckDbDatabaseHandle, DuckDbAction } from "./duckdb";
export type { IDuckDbService, IDuckDbDatabaseHandle } from "./duckdb";
export type {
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
} from "./duckdb";

// Hooks service
export { HooksService } from "./hooks";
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
  HookStreamRetryConfig,
} from "./hooks";

// Storage status and the single storage.full event
export {
  StorageFullMonitor,
  STORAGE_MANAGE_URL,
  STORAGE_NEARLY_FULL_RATIO,
  parseStorageStatus,
  storageUsageState,
} from "./storage";
export type {
  IStorageService,
  StorageFullEvent,
  StorageFullHandler,
  StorageStatus,
  StorageStatusOptions,
  StorageUsage,
  StorageUsageState,
} from "./storage";

// Quota (deprecated: use storage.status() and on("storage.full"))
export { TinyCloudQuota } from "./quota";
export type { QuotaConfig, QuotaStatus } from "./quota";

// Vault service
export {
  DataVaultService,
  VaultHeaders,
  jsVaultFunctions,
} from "./vault";
export type {
  IDataVaultService,
} from "./vault";
export type {
  DataVaultConfig,
  VaultPutOptions,
  VaultGetOptions,
  VaultListOptions,
  VaultListPage,
  VaultEntry,
  VaultNetworkReadResult,
  VaultResealResult,
  VaultError,
} from "./vault";

export {
  SecretsService,
  NAMED_KEYS_UNSUPPORTED,
  NAMED_KEYS_UNSUPPORTED_MESSAGE,
  NAMED_KEYS_CHECK_FAILED,
  NAMED_KEYS_CHECK_FAILED_MESSAGE,
  namedKeysPutRefusal,
  namedKeysUnsupportedResult,
  DEFAULT_SECRET_TYPE,
  SECRET_TYPES,
  isSecretType,
  secretTypeOf,
  SECRET_NAME_RE,
  canonicalizeSecretScope,
  appSecretScope,
  SECRET_SCOPE_RE,
  MAX_SECRET_SCOPE_LENGTH,
  MAX_SECRET_NAME_LENGTH,
  TC832_RESERVED_SCOPES,
  BOT_HISTORY_KEY_PATH,
  isReservedSecretSpaceKeyPath,
  parseSecretCatalogKey,
  parseStoredSecretCatalogKey,
  secretNameTooLongMessage,
  secretNameTooLongRefusal,
  resolveSecretListPrefix,
  resolveSecretPath,
  parseSecretKeyPath,
  secretKeyPath,
  secretReadPermissions,
} from "./secrets";
export type {
  ISecretsService,
  SecretCatalogEntry,
  SecretEntry,
  SecretPayload,
  SecretType,
  SecretsError,
  ParsedSecretCatalogKey,
  ResolvedSecretPath,
  SecretScopeOptions,
  SecretPutOptions,
  SecretGetOptions,
} from "./secrets";

// Encryption service (network-scoped one-of-one decrypt)
export {
  EncryptionService,
  DecryptTransportResponseError,
  parseNetworkId,
  parseEncryptionResource,
  buildNetworkId,
  isNetworkId,
  networkDiscoveryKey,
  NetworkIdError,
  ENCRYPTION_NETWORK_URN_PREFIX,
  NETWORK_NAME_PATTERN,
  canonicalize as canonicalizeEncryptionJson,
  canonicalHashHex,
  hexEncode,
  hexDecode,
  base64Encode,
  base64Decode,
  utf8Encode,
  utf8Decode,
  encryptToNetwork,
  decryptEnvelopeWithKey,
  aeadEncrypt,
  aeadDecrypt,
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
} from "./encryption";
export type {
  IEncryptionService,
  EncryptionServiceConfig,
  DecryptTransport,
  EncryptToNetworkOptions,
  DecryptEnvelopeOptions,
  ParsedNetworkId,
  ParsedEncryptionResource,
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
  Json,
} from "./encryption";

// Node-resident signing keys (`tinycloud.signing/*`) and D2 re-bind helpers
export {
  SIGNING_SERVICE,
  SIGNING_SERVICE_SHORT,
  SIGNING_URN_PREFIX,
  SIGNING_NAMESPACE,
  SIGNING_FEATURE,
  SIGNING_KEY_PURPOSE,
  SIGNING_KEY_CREATE_ABILITY,
  SIGNING_SIGN_KB_JWT_ABILITY,
  SIGNING_KEY_BLOCK_ABILITY,
  SIGNING_KEY_UNBLOCK_ABILITY,
  SIGNING_KEY_DELETE_ABILITY,
  DELEGABLE_SIGNING_ABILITIES,
  SigningResourceError,
  encodeBase64UrlBytes,
  decodeBase64UrlBytes,
  isStrictEd25519PublicKey,
  signingDidKeyFromPublicKey,
  signingJwkFromPublicKey,
  parseSigningDidKey,
  parseSigningEd25519Jwk,
  assertCanonicalSigningOwner,
  parseSigningResource,
  formatSigningKeyResource,
  formatSigningPrefixResource,
  signingResourceContains,
  nodeSupportsSigningKeys,
  REBIND_PROOF_TYPE,
  REBIND_OWNER_APPROVAL_SCHEMA,
  REBIND_REQUEST_SCHEMA,
  REBIND_RESPONSE_SCHEMA,
  REBIND_BATCH_APPROVAL_SCHEMA,
  EMAIL_HELD_PROFILE_ID,
  EMAIL_KEY_HELD_PROFILE_ID,
  EMAIL_CREDENTIAL_VCT,
  DEFAULT_WITNESS_ORIGINS,
  DEFAULT_EXP_BUCKET_SECONDS,
  DEFAULT_IAT_BUCKET_SECONDS,
  DEFAULT_SIGNING_CAVEAT_MAX_TTL_SECONDS,
  DEFAULT_SIGNING_CAVEAT_MAX_INVOCATIONS,
  MAX_EMAIL_CREDENTIAL_LIFETIME_SECONDS,
  SigningValidationError,
  assertOpaqueAppAlias,
  isOpaqueAppAlias,
  createOpaqueAppAlias,
  formatOpaqueComputeInvokePath,
  assertValidSigningAudience,
  validateSigningCaveats,
  clampSigningCaveats,
  clampRebindExpiryDown,
  bucketRebindIssuedAt,
  buildWitnessRebindRequest,
  validateWitnessRebindResponse,
  validateRebindBatchRenewalRequest,
  SIGNING_KEY_ADMIN_FACT_TYPE,
  SIGNING_KEY_DESCRIBE_FACT_TYPE,
  SIGNING_KB_JWT_FACT_TYPE,
  SIGNING_KEY_DELETE_FACT_TYPE,
  SigningKeyError,
  SigningKeyClient,
  mapNodeSigningError,
  requireSigningKeyTarget,
  buildSigningKeyAdminFacts,
  buildSigningKeyDescribeFacts,
  buildSigningKbJwtFacts,
  buildSigningKeyDeleteFacts,
} from "./signing";
export type {
  SigningResourceErrorCode,
  SigningEd25519PublicJwk,
  ParsedSigningDidKey,
  ParsedSigningKeyResource,
  ParsedSigningPrefixResource,
  ParsedSigningResource,
  SigningValidationErrorCode,
  SigningCaveats,
  ValidateSigningCaveatsOptions,
  ClampSigningCaveatsCeilings,
  ClampRebindExpiryInput,
  BucketRebindIssuedAtInput,
  RebindDirection,
  RebindTargetProfile,
  RebindOwnerApproval,
  RebindTargetProofOfPossession,
  WitnessRebindChallengeRequest,
  WitnessRebindChallengeResponse,
  BuildWitnessRebindRequestInput,
  WitnessRebindRequest,
  WitnessRebindResponse,
  ExpectedWitnessRebindResponse,
  RebindBatchRenewalTarget,
  RebindBatchRenewalRequest,
  SigningKeyErrorCode,
  SigningKeyErrorInit,
  SigningCrypto,
  SigningKeyInvocationInput,
  SigningKeyClientConfig,
  SigningKeyCallOptions,
  CreateSigningKeyOptions,
  DescribeSigningKeyOptions,
  DeleteSigningKeyOptions,
  SignKbJwtInput,
  SigningKeyDescriptor,
  SignKbJwtResult,
  SigningKeyDeleteReceipt,
} from "./signing";
