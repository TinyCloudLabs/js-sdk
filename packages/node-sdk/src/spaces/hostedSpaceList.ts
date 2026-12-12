import { secp256k1 } from "@noble/curves/secp256k1";
import { sha256 } from "@noble/hashes/sha256";
import {
  listHostedSpacesPage,
  listAllHostedSpaces,
  type HostedSpaceListOptions,
  type HostedSpaceListPage,
} from "@tinycloud/sdk-services";

function base64UrlEncode(input: string | Uint8Array): string {
  const bytes = typeof input === "string" ? new TextEncoder().encode(input) : input;
  return Buffer.from(bytes)
    .toString("base64")
    .replace(/\+/g, "-")
    .replace(/\//g, "_")
    .replace(/=+$/g, "");
}

function defaultNonce(): string {
  return typeof globalThis.crypto?.randomUUID === "function"
    ? globalThis.crypto.randomUUID()
    : `urn:uuid:00000000-0000-4000-8000-${Date.now().toString(16).padStart(12, "0").slice(0, 12)}`;
}

/**
 * Create a UCAN `tinycloud.space/list` authorizer for `POST /space/list`
 * signed by the owner's raw `secp256k1` private key (`ES256KR`).
 */
export function createPkhSpaceListAuthorizer(
  privateKeyHex: string,
): HostedSpaceListOptions["authorize"] {
  const keyHex = privateKeyHex.startsWith("0x") ? privateKeyHex.slice(2) : privateKeyHex;
  const keyBytes = Uint8Array.from(Buffer.from(keyHex, "hex"));

  return ({ idempotencyKey, ownerDid, hostId }) => {
    const nowSec = Math.floor(Date.now() / 1000);
    const header = { alg: "ES256KR", typ: "JWT", ucv: "0.10.0" };
    const fact: Record<string, unknown> = { idempotency_key: idempotencyKey };
    if (hostId !== undefined) fact.hostId = hostId;

    const payload = {
      iss: `${ownerDid}#blockchainAccountId`,
      aud: ownerDid,
      nbf: nowSec,
      exp: nowSec + 120,
      nnc: defaultNonce(),
      prf: [],
      att: {
        [ownerDid]: {
          "tinycloud.space/list": [{}],
        },
      },
      fct: [fact],
    };
    const signingInput = `${base64UrlEncode(JSON.stringify(header))}.${base64UrlEncode(JSON.stringify(payload))}`;
    const digest = sha256(new TextEncoder().encode(signingInput));
    const sig = secp256k1.sign(digest, keyBytes, { lowS: true });
    const sigBytes = new Uint8Array(65);
    sigBytes.set(sig.toCompactRawBytes(), 0);
    sigBytes[64] = sig.recovery;
    return `${signingInput}.${base64UrlEncode(sigBytes)}`;
  };
}

export {
  listHostedSpacesPage,
  listAllHostedSpaces,
  type HostedSpaceListOptions,
  type HostedSpaceListPage,
};
