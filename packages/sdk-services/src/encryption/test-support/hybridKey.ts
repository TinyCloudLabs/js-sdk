/**
 * Test support (TC-2518): a hybrid X25519 + ML-KEM-768 key with a node
 * attestation, and the node side of a decrypt (open the envelope's v3 wrap,
 * re-wrap as v3 to the request's hybrid receiver key). Not exported by any
 * package entry point.
 */
import { x25519 } from "@noble/curves/ed25519";
import { base64Decode, base64Encode, canonicalHashHex, canonicalize, hexEncode, type Json } from "../canonical";
import { NETWORK_KEY_ATTESTATION_TYPE, type NetworkKeyAttestation } from "../keyAttestation";
import {
  KEY_WRAP_V3_ALG,
  keyWrapV3KemPublicKey,
  openKeyV3,
  readKeyWrapV3,
  sealKeyV3,
} from "../keyWrapV3";

export interface HybridTestKey {
  x25519PrivateKey: Uint8Array;
  kemSeed: Uint8Array;
  publicKey: Uint8Array;
  kemPublicKey: Uint8Array;
  /** Fields a node publishes beside the X25519 key. */
  fields: {
    publicEncryptionKey: string;
    publicKemKey: string;
    publicKemKeyHash: string;
    keyAttestation: NetworkKeyAttestation;
  };
}

export interface MakeHybridTestKeyInput {
  sha256: (bytes: Uint8Array) => Uint8Array;
  networkId: string;
  keyPath?: string;
  keyVersion?: number;
  nodeId: string;
  /** Fills the X25519 and ML-KEM seeds, so a key is reproducible. */
  fill?: number;
  /** Signs the attestation message; defaults to 64 zero bytes (for a crypto stub that accepts any signature). */
  sign?: (message: Uint8Array) => Uint8Array;
}

export function makeHybridTestKey(input: MakeHybridTestKeyInput): HybridTestKey {
  const fill = input.fill ?? 11;
  const x25519PrivateKey = new Uint8Array(32).fill(fill);
  const kemSeed = new Uint8Array(64).fill(fill ^ 0x5a);
  const publicKey = x25519.getPublicKey(x25519PrivateKey);
  const kemPublicKey = keyWrapV3KemPublicKey(kemSeed);
  const publicKemKeyHash = hexEncode(input.sha256(kemPublicKey));
  const unsigned: Omit<NetworkKeyAttestation, "nodeSignature"> = {
    type: NETWORK_KEY_ATTESTATION_TYPE,
    networkId: input.networkId,
    ...(input.keyPath !== undefined && input.keyPath !== "" ? { keyPath: input.keyPath } : {}),
    keyVersion: input.keyVersion ?? 1,
    alg: KEY_WRAP_V3_ALG,
    publicEncryptionKeyHash: hexEncode(input.sha256(publicKey)),
    publicKemKeyHash,
    nodeId: input.nodeId,
  };
  const message = new TextEncoder().encode(canonicalize(unsigned as unknown as Json));
  const signature = input.sign ? input.sign(message) : new Uint8Array(64);
  return {
    x25519PrivateKey,
    kemSeed,
    publicKey,
    kemPublicKey,
    fields: {
      publicEncryptionKey: base64Encode(publicKey),
      publicKemKey: base64Encode(kemPublicKey),
      publicKemKeyHash,
      keyAttestation: { ...unsigned, nodeSignature: base64Encode(signature) },
    },
  };
}

/** The node side: open an envelope's v3 wrap with the key's secret halves. */
export function openEnvelopeKeyV3(key: HybridTestKey, encryptedSymmetricKey: string): Uint8Array {
  const wrapped = base64Decode(encryptedSymmetricKey);
  const { header } = readKeyWrapV3(wrapped);
  return openKeyV3({ x25519PrivateKey: key.x25519PrivateKey, kemSeed: key.kemSeed }, wrapped, {
    purpose: header.purpose,
    networkId: header.networkId,
    keyPath: header.keyPath,
    keyVersion: header.keyVersion,
    metadata: header.metadata,
  });
}

export interface HybridDecryptRequest {
  networkId: string;
  keyPath?: string;
  keyVersion: number;
  receiverPublicKey: string;
  receiverKemPublicKey?: string;
}

/** The node side: wrap the data key as v3 to the request's hybrid receiver key. */
export function wrapForHybridReceiver(
  sha256: (bytes: Uint8Array) => Uint8Array,
  body: HybridDecryptRequest,
  symmetricKey: Uint8Array,
): { wrappedKey: string; alg: typeof KEY_WRAP_V3_ALG; receiverKemPublicKeyHash: string } {
  if (body.receiverKemPublicKey === undefined) throw new Error("request has no receiverKemPublicKey");
  const wrapped = sealKeyV3(
    {
      x25519PublicKey: base64Decode(body.receiverPublicKey),
      kemPublicKey: base64Decode(body.receiverKemPublicKey),
    },
    symmetricKey,
    { purpose: "receiver-key", networkId: body.networkId, keyPath: body.keyPath ?? "", keyVersion: body.keyVersion, metadata: {} },
  );
  return {
    wrappedKey: base64Encode(wrapped),
    alg: KEY_WRAP_V3_ALG,
    receiverKemPublicKeyHash: canonicalHashHex(sha256, body.receiverKemPublicKey),
  };
}
