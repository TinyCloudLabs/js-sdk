/**
 * `@tinycloud/sdk-services/encryption/key-wrap-v3`: the opt-in hybrid X25519 + ML-KEM-768 key wrap (v3) and its
 * upgrade path. A separate entry point, so applications that only use v1 and v2 never bundle ML-KEM.
 */
export {
  KEY_WRAP_V3_ALG, KEY_WRAP_V3_KEY_BYTES, ML_KEM_768_PUBLIC_KEY_BYTES, ML_KEM_768_CIPHERTEXT_BYTES, ML_KEM_768_SEED_BYTES,
  sealKeyV3, openKeyV3, readKeyWrapV3,
  generateKeyWrapV3KemSeed, keyWrapV3KemPublicKey, keyWrapV3KemKeyId, assertKeyWrapV3KemPublicKey,
  sealKeyForRecipient, keyWrapRecipientOf,
  type KeyWrapV3Header, type KeyWrapV3RecipientPublic, type KeyWrapV3RecipientSecret,
  type KeyWrapRecipientKeys, type KeyWrapV2Fallback, type SealedKey,
} from "./keyWrapV3";

export { isKeyWrapV3, openKeyV1 } from "./keyWrap";

export {
  KEY_WRAP_V1_ALG, KEY_WRAP_V3_UPGRADE_DEFAULT_ENABLED, upgradeKeyWrapToV3, rewrapKeyToV3, openStoredKeyWrap,
  type StoredKeyWrap, type StoredKeyWrapAlg, type KeyWrapStore, type KeyWrapUpgradeStatus, type KeyWrapUpgradeResult,
  type UpgradeKeyWrapInput,
} from "./keyWrapUpgrade";
