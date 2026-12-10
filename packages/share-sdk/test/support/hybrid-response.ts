import { sha256 } from "@noble/hashes/sha256";
import { canonicalize } from "@tinycloud/share-envelope";
import { KEY_WRAP_V3_ALG, sealKeyV3 } from "@tinycloud/sdk-services/encryption/key-wrap-v3";

const base64 = (bytes: Uint8Array): string => Buffer.from(bytes).toString("base64");
const fromBase64 = (value: unknown): Uint8Array => Uint8Array.from(Buffer.from(String(value), "base64"));

/**
 * The node's answer to a hybrid decrypt request (TC-2518): the content key sealed as key wrap v3 to the request's X25519
 * and ML-KEM-768 receiver keys by the sdk-services sealer (the same frame the node writes), bound to the request's key.
 */
export function hybridResponseFields(body: Record<string, unknown>, symmetricKey: Uint8Array): {
  wrappedKey: string;
  alg: typeof KEY_WRAP_V3_ALG;
  receiverKemPublicKeyHash: string;
} {
  if (typeof body.receiverKemPublicKey !== "string") throw new Error("expected a hybrid receiver key");
  const wrapped = sealKeyV3(
    { x25519PublicKey: fromBase64(body.receiverPublicKey), kemPublicKey: fromBase64(body.receiverKemPublicKey) },
    symmetricKey,
    {
      purpose: "receiver-key",
      networkId: String(body.networkId),
      keyPath: typeof body.keyPath === "string" ? body.keyPath : "",
      keyVersion: Number(body.keyVersion),
      metadata: {},
    },
  );
  return {
    wrappedKey: base64(wrapped),
    alg: KEY_WRAP_V3_ALG,
    receiverKemPublicKeyHash: Buffer.from(sha256(new TextEncoder().encode(canonicalize(body.receiverKemPublicKey)))).toString("hex"),
  };
}
