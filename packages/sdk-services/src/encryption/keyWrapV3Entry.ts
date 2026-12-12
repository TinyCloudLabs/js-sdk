/**
 * `@tinycloud/sdk-services/encryption/key-wrap-v3`: the low-level hybrid X25519 + ML-KEM-768 key wrap (v3), key
 * attestation checks and the re-wrap helpers (TC-2518).
 */
export {
  KEY_WRAP_V3_ALG, KEY_WRAP_V3_KEY_BYTES, ML_KEM_768_PUBLIC_KEY_BYTES, ML_KEM_768_CIPHERTEXT_BYTES, ML_KEM_768_SEED_BYTES,
  sealKeyV3, openKeyV3, readKeyWrapV3,
  generateKeyWrapV3KemSeed, keyWrapV3KemPublicKey, keyWrapV3KemKeyId, assertKeyWrapV3KemPublicKey,
  type KeyWrapV3Header, type KeyWrapV3RecipientPublic, type KeyWrapV3RecipientSecret,
} from "./keyWrapV3";

export { isKeyWrapV3, openKeyV1 } from "./keyWrap";

export {
  KEY_WRAP_V1_ALG, KEY_WRAP_V3_UPGRADE_DEFAULT_ENABLED, upgradeKeyWrapToV3, rewrapKeyToV3, openStoredKeyWrap,
  type StoredKeyWrap, type StoredKeyWrapAlg, type KeyWrapStore, type KeyWrapUpgradeStatus, type KeyWrapUpgradeResult,
  type UpgradeKeyWrapInput,
} from "./keyWrapUpgrade";

export {
  NETWORK_KEY_ATTESTATION_TYPE, KeyAttestationError, verifyKeyAttestation,
  type NetworkKeyAttestation, type AttestedKeyFields, type VerifyKeyAttestationInput,
} from "./keyAttestation";
