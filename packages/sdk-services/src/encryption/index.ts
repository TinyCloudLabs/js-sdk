/**
 * TinyCloud encryption service exports.
 *
 * Reference architecture:
 * - Network ids: `urn:tinycloud:encryption:<ownerDid>:<network>`
 * - Inline envelopes: `{ v, networkId, alg, keyVersion,
 *   encryptedSymmetricKey, encryptedSymmetricKeyHash, ciphertext, aad,
 *   metadata }`
 * - Decrypt requests: UCAN-style invocations against a node + networkId.
 */

export {
  EncryptionService,
} from "./EncryptionService";
// The root and `/encryption` entrypoints both load this canonical CJS module.
// That gives this public error normal class identity in CJS and ESM without a
// mutable global registry or a forgeable structural marker.
export { DecryptTransportResponseError } from "@tinycloud/sdk-services/internal/decrypt-transport-response-error";
export type {
  DecryptTransport,
  EncryptionServiceConfig,
} from "./EncryptionService";
export type {
  IEncryptionService,
  EncryptToNetworkOptions,
  DecryptEnvelopeOptions,
} from "./IEncryptionService";

export {
  parseNetworkId,
  parseEncryptionResource,
  buildNetworkId,
  isNetworkId,
  networkDiscoveryKey,
  NetworkIdError,
  ENCRYPTION_NETWORK_URN_PREFIX,
  NETWORK_NAME_PATTERN,
  type ParsedNetworkId,
  type ParsedEncryptionResource,
} from "./networkId";

export {
  canonicalize,
  canonicalHashHex,
  hexEncode,
  hexDecode,
  base64Encode,
  base64Decode,
  utf8Encode,
  utf8Decode,
  type Json,
} from "./canonical";

export {
  encryptToNetwork,
  decryptEnvelopeWithKey,
  validateEnvelope,
  type EncryptToNetworkInput,
  type EncryptToNetworkResult,
} from "./envelope";

export { aeadEncrypt, aeadDecrypt } from "./aead";
export {
  sealBinaryEnvelope,
  openBinaryEnvelope,
  readBinaryEnvelope,
  isBinaryEnvelope,
  BINARY_ENVELOPE_OVERHEAD,
  type BinaryCiphertextEnvelope,
  type BinaryRecordContext,
  type ScopeKey,
} from "./binaryEnvelope";
export {
  ScopeKeyCache,
  ScopeKeyError,
  generateScopeKey,
  type EncryptionScope,
  type ScopeKeyCacheConfig,
  type ScopeKeyErrorCode,
  type ScopeRecordOptions,
} from "./scopeKeys";

export {
  generateRandomReceiverKey,
  deriveSignedReceiverKey,
  generateRandomHybridReceiverKey,
  type HybridReceiverKey,
  type RandomReceiverKeyInput,
  type SignedReceiverKeyInput,
} from "./receiverKey";

export {
  buildCanonicalDecryptRequest,
  buildDecryptFacts,
  buildDecryptAttenuation,
  buildDecryptInvocation,
  checkDecryptInvocationInput,
  DECRYPT_ACTION,
  ENCRYPTION_SERVICE,
  type CanonicalDecryptRequest,
  type BuildCanonicalDecryptRequestInput,
  type BuildDecryptFactsInput,
} from "./invocation";

export {
  verifyDecryptResponse,
  canonicalSignedResponse,
  openWrappedKey,
  type VerifyDecryptResponseInput,
} from "./response";

export {
  discoverNetwork,
  ensureNetworkUsableForDecrypt,
  type DiscoverNetworkInput,
  type DiscoveredNetwork,
  type DiscoverySource,
  type NodeDescriptorFetcher,
  type WellKnownDescriptorFetcher,
} from "./discovery";

export {
  DEFAULT_ENCRYPTION_ALG,
  ENVELOPE_VERSION,
  DEFAULT_KEY_VERSION,
  DECRYPT_FACT_TYPE,
  DECRYPT_RESULT_TYPE,
  ENCRYPTION_SERVICE_SHORT,
  encryptionError,
  type BuildDecryptInvocationInput,
  type BuiltDecryptInvocation,
  type CanonicalJson,
  type DecryptCapabilityProof,
  type DecryptInvocationFact,
  type DecryptInvocationSigner,
  type DecryptRequestBody,
  type DecryptResponseBody,
  type EncryptionCrypto,
  type EncryptionError,
  type EncryptionErrorInput,
  type InlineEncryptedEnvelope,
  type NetworkDescriptor,
  type ReceiverKeyPair,
  type ReceiverKeySigner,
} from "./types";

export {
  KEY_WRAP_V2_ALG, sealKeyV2, openKeyV2, readKeyWrapV2, isKeyWrapV2,
  assertKeyWrapAlgorithm, assertKeyWrapContext, decryptColumn,
  type KeyWrapContext, type KeyWrapV2Header, type ColumnFormat,
  // The low-level v3 (hybrid ML-KEM) seal and open functions are in "@tinycloud/sdk-services/encryption/key-wrap-v3".
  isKeyWrapV3, openKeyV1,
} from "./keyWrap";

export { KEY_WRAP_V3_ALG } from "./keyWrapV3";

export {
  NETWORK_KEY_ATTESTATION_TYPE, KeyAttestationError, verifyKeyAttestation,
  type NetworkKeyAttestation, type AttestedKeyFields, type VerifyKeyAttestationInput,
} from "./keyAttestation";

export {
  ENVELOPE_REWRAP_DEFAULT_ENABLED, rewrapEnvelopeToV3, rewrapEnvelopesToV3, kvEnvelopeRewrapStore,
  type EnvelopeRewrapStore, type EnvelopeRewrapCheckpoint, type EnvelopeRewrapItemStatus, type EnvelopeRewrapReport,
  type RewrapEnvelopesInput, type EnvelopeRewrapKV,
} from "./envelopeRewrap";
