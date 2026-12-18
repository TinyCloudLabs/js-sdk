import { sha256 } from "@noble/hashes/sha2";
import { canonicalize, utf8Encode, type Json } from "../encryption/canonical";
import {
  decodeBase64UrlBytes,
  nodeSupportsSigningKeys,
  parseSigningDidKey,
  signingDidKeyFromPublicKey,
  verifyStrictEd25519,
} from "../signing/resource";
import { COMPUTE_SPACE_ALIAS_RE, CREDENTIAL_SPACE_ALIAS_RE } from "./cid";
import {
  COMPUTE_FEATURE,
  COMPUTE_RECEIPT_DOMAIN,
  COMPUTE_RECEIPT_SCHEMA,
  ComputeError,
  SIGNED_COMPUTE_RECEIPT_DOMAIN,
  SIGNED_COMPUTE_RECEIPT_TYPE,
  type ComputeExecutionReceipt,
  type ComputeInfoSummary,
  type SignedComputeReceipt,
} from "./types";

function isPlainObject(value: unknown): value is Record<string, unknown> {
  if (typeof value !== "object" || value === null || Array.isArray(value)) return false;
  const proto = Object.getPrototypeOf(value);
  return proto === Object.prototype || proto === null;
}

/** True only when node `/info` features explicitly include `"compute-v1"`. */
export function nodeSupportsCompute(
  info: { features?: unknown } | null | undefined,
): boolean {
  const features = info?.features;
  return Array.isArray(features) && features.includes(COMPUTE_FEATURE);
}

/** True only when node `/info` includes both `"compute-v1"` and `"signing-keys-v1"`. */
export function nodeSupportsComputeSigning(
  info: { features?: unknown } | null | undefined,
): boolean {
  return nodeSupportsCompute(info) && nodeSupportsSigningKeys(info);
}

/** Validates a node `/info` payload and extracts compute identity & receipt key metadata. */
export function parseComputeInfo(raw: unknown): ComputeInfoSummary {
  if (!isPlainObject(raw)) {
    throw new ComputeError("INVALID_RESPONSE", "node /info payload must be a JSON object");
  }
  if (!nodeSupportsCompute(raw)) {
    throw new ComputeError("COMPUTE_UNSUPPORTED", "this node does not have compute enabled");
  }
  if (typeof raw.nodeId !== "string" || raw.nodeId.length === 0) {
    throw new ComputeError("INVALID_RESPONSE", "node /info payload missing nodeId");
  }
  const features = Array.isArray(raw.features)
    ? raw.features.filter((f): f is string => typeof f === "string")
    : [];
  const computeBlock = isPlainObject(raw.compute) ? raw.compute : undefined;

  let receiptSignerDid: string | undefined;
  let receiptPublicKey: string | undefined;
  if (computeBlock?.receiptSignerDid !== undefined) {
    if (
      typeof computeBlock.receiptSignerDid !== "string" ||
      !parseSigningDidKey(computeBlock.receiptSignerDid)
    ) {
      throw new ComputeError(
        "INVALID_RESPONSE",
        "node /info compute.receiptSignerDid is not a canonical Ed25519 did:key",
      );
    }
    receiptSignerDid = computeBlock.receiptSignerDid;
  }
  if (computeBlock?.receiptPublicKey !== undefined) {
    if (typeof computeBlock.receiptPublicKey !== "string") {
      throw new ComputeError(
        "INVALID_RESPONSE",
        "node /info compute.receiptPublicKey must be a base64url string",
      );
    }
    const pub = decodeBase64UrlBytes(computeBlock.receiptPublicKey);
    if (!pub || pub.length !== 32) {
      throw new ComputeError(
        "INVALID_RESPONSE",
        "node /info compute.receiptPublicKey must decode to 32 bytes",
      );
    }
    let derivedDid: string;
    try {
      derivedDid = signingDidKeyFromPublicKey(pub);
    } catch {
      throw new ComputeError(
        "INVALID_RESPONSE",
        "node /info compute.receiptPublicKey is not a strict Ed25519 key",
      );
    }
    if (receiptSignerDid !== undefined && derivedDid !== receiptSignerDid) {
      throw new ComputeError(
        "INVALID_RESPONSE",
        "node /info compute.receiptPublicKey does not match receiptSignerDid",
      );
    }
    receiptPublicKey = computeBlock.receiptPublicKey;
  }

  return {
    nodeId: raw.nodeId,
    features,
    ...(typeof computeBlock?.profile === "string" ? { profile: computeBlock.profile } : {}),
    ...(typeof computeBlock?.executionTier === "string"
      ? { executionTier: computeBlock.executionTier }
      : {}),
    ...(typeof computeBlock?.networkIsolation === "string"
      ? { networkIsolation: computeBlock.networkIsolation }
      : {}),
    ...(typeof computeBlock?.credentialBinding === "string"
      ? { credentialBinding: computeBlock.credentialBinding }
      : {}),
    ...(Array.isArray(computeBlock?.tiers) ? { tiers: computeBlock.tiers } : {}),
    ...(receiptSignerDid !== undefined ? { receiptSignerDid } : {}),
    ...(receiptPublicKey !== undefined ? { receiptPublicKey } : {}),
  };
}

export interface VerifyComputeExecutionReceiptExpectations {
  readonly nodeDid: string;
  readonly expectedSpaceAlias?: string;
  readonly expectedBindingId?: string;
  readonly expectedFunctionCid?: string;
  readonly expectedOutputSchemaHashHex?: string;
  readonly expectedInputDigestHex?: string;
  readonly expectedOutputDigestHex?: string;
}

/**
 * Verifies a `ComputeReceipt/v1` JSON receipt returned by `POST /<space_or_alias>/compute/bindings/<id>/invoke`.
 * Matches `ComputeService::verify_receipt` in `tinycloud-node`:
 * `sig == Ed25519_strict(nodeKey, sha256("tinycloud.compute/receipt/v1\0" || canonical_json(unsigned)))`.
 */
export function verifyComputeExecutionReceipt(
  receipt: unknown,
  expected: VerifyComputeExecutionReceiptExpectations,
): ComputeExecutionReceipt {
  if (!isPlainObject(receipt)) {
    throw new ComputeError("RECEIPT_INVALID", "compute execution receipt must be a JSON object");
  }
  const parsedNodeKey = parseSigningDidKey(expected.nodeDid);
  if (!parsedNodeKey) {
    throw new ComputeError(
      "RECEIPT_INVALID",
      "expected.nodeDid must be a canonical Ed25519 did:key",
    );
  }
  if (receipt.schema !== COMPUTE_RECEIPT_SCHEMA) {
    throw new ComputeError("RECEIPT_INVALID", "unexpected compute receipt schema");
  }
  if (receipt.nodeDid !== expected.nodeDid) {
    throw new ComputeError("RECEIPT_INVALID", "compute receipt nodeDid mismatch");
  }
  if (typeof receipt.space !== "string" || !COMPUTE_SPACE_ALIAS_RE.test(receipt.space)) {
    throw new ComputeError("RECEIPT_INVALID", "compute receipt space must be an opaque ca_... alias");
  }
  if (expected.expectedSpaceAlias && receipt.space !== expected.expectedSpaceAlias) {
    throw new ComputeError("RECEIPT_INVALID", "compute receipt space alias mismatch");
  }
  if (expected.expectedBindingId && receipt.bindingId !== expected.expectedBindingId) {
    throw new ComputeError("RECEIPT_INVALID", "compute receipt bindingId mismatch");
  }
  if (expected.expectedFunctionCid && receipt.functionCid !== expected.expectedFunctionCid) {
    throw new ComputeError("RECEIPT_INVALID", "compute receipt functionCid mismatch");
  }
  if (
    expected.expectedOutputSchemaHashHex &&
    receipt.outputSchemaHashHex !== expected.expectedOutputSchemaHashHex
  ) {
    throw new ComputeError("RECEIPT_INVALID", "compute receipt outputSchemaHashHex mismatch");
  }
  if (
    expected.expectedInputDigestHex &&
    receipt.inputDigestHex !== expected.expectedInputDigestHex
  ) {
    throw new ComputeError("RECEIPT_INVALID", "compute receipt inputDigestHex mismatch");
  }
  if (
    expected.expectedOutputDigestHex &&
    receipt.outputDigestHex !== expected.expectedOutputDigestHex
  ) {
    throw new ComputeError("RECEIPT_INVALID", "compute receipt outputDigestHex mismatch");
  }

  const signature = receipt.signature;
  if (!isPlainObject(signature)) {
    throw new ComputeError("RECEIPT_INVALID", "compute receipt missing signature object");
  }
  if (signature.suite !== "Ed25519") {
    throw new ComputeError("RECEIPT_INVALID", "unexpected compute receipt signature suite");
  }
  if (signature.signerDid !== expected.nodeDid) {
    throw new ComputeError("RECEIPT_INVALID", "compute receipt signerDid mismatch");
  }
  if (typeof signature.value !== "string") {
    throw new ComputeError("RECEIPT_INVALID", "compute receipt signature missing value");
  }
  const sigBytes = decodeBase64UrlBytes(signature.value);
  if (!sigBytes || sigBytes.length !== 64) {
    throw new ComputeError(
      "RECEIPT_INVALID",
      "compute receipt signature must be canonical unpadded base64url (64 bytes)",
    );
  }

  const unsigned: { [key: string]: Json } = {};
  for (const [k, v] of Object.entries(receipt)) {
    if (k !== "signature") {
      unsigned[k] = v as Json;
    }
  }
  const canonicalUnsigned = canonicalize(unsigned);
  const digest = sha256(utf8Encode(`${COMPUTE_RECEIPT_DOMAIN}${canonicalUnsigned}`));
  if (!verifyStrictEd25519(sigBytes, digest, parsedNodeKey.publicKey)) {
    throw new ComputeError("RECEIPT_INVALID", "compute execution receipt signature is invalid");
  }
  return receipt as unknown as ComputeExecutionReceipt;
}

const SIGNED_COMPUTE_RECEIPT_PAYLOAD_KEYS = new Set([
  "type",
  "space",
  "bindingId",
  "functionCid",
  "outputHash",
  "issuedAt",
  "nodeDid",
  "signerDid",
  "nonce",
]);

export interface VerifySignedComputeReceiptExpectations {
  readonly nodeDid?: string;
  readonly receiptSignerDid?: string;
  readonly receiptPublicKey?: string;
  readonly allowUnpinnedSigner?: boolean;
  readonly expectedSpaceAlias?: string;
  readonly expectedBindingId?: string;
  readonly expectedFunctionCid?: string;
  readonly expectedOutputHash?: string;
  readonly expectedNonce?: string;
}

/**
 * Verifies a `SignedComputeReceipt` returned by `POST /compute/spaces/<alias>/bindings/<id>/present`.
 * Matches `SignedComputeReceipt::verify` in `tinycloud-compute/src/receipt.rs`:
 * `sig == Ed25519_strict(receiptKey, "xyz.tinycloud.compute/ExecutionReceipt/v1\0" || canonical_json(payload))`.
 * Requires at least one pinned signer expectation (`receiptSignerDid` or `receiptPublicKey`)
 * unless `allowUnpinnedSigner: true` is explicitly passed.
 */
export function verifySignedComputeReceipt(
  receipt: unknown,
  expected: VerifySignedComputeReceiptExpectations = {},
): SignedComputeReceipt {
  if (!isPlainObject(receipt)) {
    throw new ComputeError("RECEIPT_INVALID", "signed compute receipt must be a JSON object");
  }
  if (
    expected.receiptSignerDid === undefined &&
    expected.receiptPublicKey === undefined &&
    expected.allowUnpinnedSigner !== true
  ) {
    throw new ComputeError(
      "RECEIPT_INVALID",
      "verifySignedComputeReceipt requires receiptSignerDid or receiptPublicKey unless allowUnpinnedSigner is true",
    );
  }
  if (receipt.domain !== SIGNED_COMPUTE_RECEIPT_DOMAIN) {
    throw new ComputeError("RECEIPT_INVALID", "unexpected signed compute receipt domain");
  }
  if (!isPlainObject(receipt.payload)) {
    throw new ComputeError("RECEIPT_INVALID", "signed compute receipt payload must be an object");
  }
  const p = receipt.payload;
  const keys = Object.keys(p);
  if (
    keys.length !== SIGNED_COMPUTE_RECEIPT_PAYLOAD_KEYS.size ||
    keys.some((k) => !SIGNED_COMPUTE_RECEIPT_PAYLOAD_KEYS.has(k))
  ) {
    throw new ComputeError(
      "RECEIPT_INVALID",
      "signed compute receipt payload must contain only canonical receipt fields",
    );
  }
  if (p.type !== SIGNED_COMPUTE_RECEIPT_TYPE) {
    throw new ComputeError("RECEIPT_INVALID", "unexpected signed compute receipt type");
  }
  if (typeof p.space !== "string" || !CREDENTIAL_SPACE_ALIAS_RE.test(p.space)) {
    throw new ComputeError("RECEIPT_INVALID", "receipt space must be a valid tcsa_... alias");
  }
  if (
    typeof p.bindingId !== "string" ||
    p.bindingId.length === 0 ||
    typeof p.functionCid !== "string" ||
    p.functionCid.length === 0 ||
    typeof p.outputHash !== "string" ||
    p.outputHash.length === 0 ||
    typeof p.nodeDid !== "string" ||
    p.nodeDid.length === 0 ||
    typeof p.signerDid !== "string" ||
    p.signerDid.length === 0 ||
    typeof p.nonce !== "string" ||
    p.nonce.length === 0 ||
    typeof p.issuedAt !== "number" ||
    !Number.isSafeInteger(p.issuedAt)
  ) {
    throw new ComputeError("RECEIPT_INVALID", "signed compute receipt payload missing required fields");
  }
  if (expected.nodeDid && p.nodeDid !== expected.nodeDid) {
    throw new ComputeError("RECEIPT_INVALID", "signed compute receipt nodeDid mismatch");
  }
  if (expected.receiptSignerDid && p.signerDid !== expected.receiptSignerDid) {
    throw new ComputeError("RECEIPT_INVALID", "signed compute receipt signerDid mismatch");
  }
  if (expected.expectedSpaceAlias && p.space !== expected.expectedSpaceAlias) {
    throw new ComputeError("RECEIPT_INVALID", "signed compute receipt space alias mismatch");
  }
  if (expected.expectedBindingId && p.bindingId !== expected.expectedBindingId) {
    throw new ComputeError("RECEIPT_INVALID", "signed compute receipt bindingId mismatch");
  }
  if (expected.expectedFunctionCid && p.functionCid !== expected.expectedFunctionCid) {
    throw new ComputeError("RECEIPT_INVALID", "signed compute receipt functionCid mismatch");
  }
  if (expected.expectedOutputHash && p.outputHash !== expected.expectedOutputHash) {
    throw new ComputeError("RECEIPT_INVALID", "signed compute receipt outputHash mismatch");
  }
  if (expected.expectedNonce && p.nonce !== expected.expectedNonce) {
    throw new ComputeError("RECEIPT_INVALID", "signed compute receipt nonce mismatch");
  }

  const parsedSignerKey = parseSigningDidKey(p.signerDid);
  if (!parsedSignerKey) {
    throw new ComputeError(
      "RECEIPT_INVALID",
      "signed compute receipt signerDid must be a canonical Ed25519 did:key",
    );
  }
  if (expected.receiptPublicKey !== undefined) {
    const pub = decodeBase64UrlBytes(expected.receiptPublicKey);
    if (!pub || signingDidKeyFromPublicKey(pub) !== p.signerDid) {
      throw new ComputeError(
        "RECEIPT_INVALID",
        "signed compute receipt signerDid does not match expected receiptPublicKey",
      );
    }
  }

  if (typeof receipt.signature !== "string") {
    throw new ComputeError("RECEIPT_INVALID", "signed compute receipt missing signature");
  }
  const sigBytes = decodeBase64UrlBytes(receipt.signature);
  if (!sigBytes || sigBytes.length !== 64) {
    throw new ComputeError(
      "RECEIPT_INVALID",
      "signed compute receipt signature must be canonical unpadded base64url (64 bytes)",
    );
  }

  const signingBytes = utf8Encode(
    `${SIGNED_COMPUTE_RECEIPT_DOMAIN}\0${canonicalize(p as Json)}`,
  );
  if (!verifyStrictEd25519(sigBytes, signingBytes, parsedSignerKey.publicKey)) {
    throw new ComputeError("RECEIPT_INVALID", "signed compute receipt signature is invalid");
  }

  return receipt as unknown as SignedComputeReceipt;
}
