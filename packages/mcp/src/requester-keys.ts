/**
 * The Ed25519 keys the hosted server signs OpenKey approval requests with.
 *
 * OpenKey names who asked only when a request is signed by a key it has reviewed and listed, so the signer
 * must be stable and known in advance. A tenant's own delegate key is neither: it is generated per account.
 * Each address the server hosts therefore has one requester key, derived from `TC_MCP_STATE_SECRET` (which the
 * server already holds) and a fixed label, so no new credential is provisioned and a redeploy keeps the same
 * identity. The tenant key stays the request's `targetDid`, the audience of the grant.
 *
 * Changing the secret or a label changes the DID. OpenKey then no longer lists the signer, and an approval shows
 * as not verified until its policy is updated (`--print-requester-dids` prints the DIDs to list).
 */
import { createHmac, createPrivateKey, createPublicKey } from "node:crypto";

import { signerFromSeed, type Ed25519PrivateJwk } from "@tinycloud/share-envelope/links";

/** The requester labels, one per hosted address, in the order OpenKey lists them. */
export const REQUESTER_LABELS = ["hosted", "chatgpt", "claude", "grok", "muse"] as const;
export type RequesterLabel = (typeof REQUESTER_LABELS)[number];

/** The PKCS#8 header of an Ed25519 private key; the 32-byte seed follows it. */
const PKCS8_ED25519_PREFIX = Buffer.from("302e020100300506032b657004220420", "hex");

export interface RequesterKey {
  readonly did: string;
  readonly jwk: Ed25519PrivateJwk;
}

/** The requester key of one hosted address. The seed is domain-separated from every other use of the secret. */
export function deriveRequesterKey(stateSecret: string, label: RequesterLabel): RequesterKey {
  const seed = createHmac("sha256", stateSecret).update(`openkey-requester:v1:${label}`).digest();
  const privateKey = createPrivateKey({ key: Buffer.concat([PKCS8_ED25519_PREFIX, seed]), format: "der", type: "pkcs8" });
  const { x } = createPublicKey(privateKey).export({ format: "jwk" });
  if (typeof x !== "string") throw new Error("The requester key has no public part.");
  return {
    did: signerFromSeed(seed).did,
    jwk: { kty: "OKP", crv: "Ed25519", x, d: seed.toString("base64url") },
  };
}

/** `label did` lines for every hosted address; public keys only. */
export function requesterDidLines(stateSecret: string): string[] {
  return REQUESTER_LABELS.map((label) => `${label} ${deriveRequesterKey(stateSecret, label).did}`);
}
