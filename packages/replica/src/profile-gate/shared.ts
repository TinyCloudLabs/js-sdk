import { saltedHash } from "./saltedHash";

/**
 * Durable deny floor beside the gate, written before each deny commits. It survives loss of the
 * gate file: a missing gate, or a gate behind this floor, fails closed instead of being recreated.
 */
export const REPLICA_DENY_FLOOR_FILE = "replica-deny-floor.json";

/** Lowercase hex HMAC-SHA-256(salt, lower-cased principal DID). The only principal form stored. */
export function principalHashOf(salt: string, principal: string): Promise<string> {
  return saltedHash(salt, principal.toLowerCase());
}

/** Salted opaque identity id, derived before a guarded data operation. */
export function identityHashOf(salt: string, identityKey: string): Promise<string> {
  return saltedHash(salt, identityKey);
}

/** One account identity and signed CID, without persisting a plaintext CID in gate metadata. */
export function grantInstallHashOf(salt: string, identityKeyHash: string, cid: string): Promise<string> {
  return saltedHash(salt, `grantInstall\0${identityKeyHash}\0${cid}`);
}
