/**
 * Binary ciphertext envelope for records sealed under a scope key.
 *
 * A JSON envelope carries its ciphertext as base64 and wraps a fresh key for
 * every record. This format stores raw bytes and derives each record's key
 * from a scope key, so a record costs {@link BINARY_ENVELOPE_OVERHEAD} bytes
 * and no network request. It suits media, transcripts and notes.
 *
 * Layout (integers big-endian):
 *
 *   offset  size  field
 *        0     4  magic "TCB1"
 *        4     1  algorithm: 1 = HKDF-SHA256 + AES-256-GCM
 *        5     1  reserved, 0
 *        6     4  scope key epoch, from 1
 *       10    16  scope tag: which space and prefix the scope key belongs to
 *       26    32  record salt
 *       58     n  ciphertext
 *     58+n    16  GCM tag
 *
 * The record key and nonce are HKDF-SHA256(scope key, salt, info) with
 * `info = "tinycloud/record/v1" || lp(spaceId) || lp(path)`, where `lp` is a
 * 4-byte length followed by the bytes. The GCM additional data is the 58-byte
 * header followed by `lp(aad)`.
 */
import { hkdf } from "@noble/hashes/hkdf";
import { sha256 } from "@noble/hashes/sha256";

import { aeadDecryptWithNonce, aeadEncryptWithNonce } from "./aead";
import { utf8Encode } from "./canonical";

const MAGIC = utf8Encode("TCB1");
const ALG_HKDF_SHA256_AES_256_GCM = 1;
const EPOCH_OFFSET = 6;
const SCOPE_TAG_OFFSET = 10;
const SCOPE_TAG_LENGTH = 16;
const SALT_OFFSET = SCOPE_TAG_OFFSET + SCOPE_TAG_LENGTH;
const SALT_LENGTH = 32;
const HEADER_LENGTH = SALT_OFFSET + SALT_LENGTH;
const GCM_TAG_LENGTH = 16;
const MAX_EPOCH = 0xffffffff;

/** Bytes an envelope adds to its plaintext. */
export const BINARY_ENVELOPE_OVERHEAD = HEADER_LENGTH + GCM_TAG_LENGTH;

/** One epoch of the key for the records under `prefix` in `spaceId`. */
export interface ScopeKey {
  /** 32 bytes. */
  key: Uint8Array;
  /** 1 for the first key, then one more per rotation. */
  epoch: number;
  spaceId: string;
  /** Path prefix, ending in `/`. */
  prefix: string;
}

/** What a record is bound to, besides its scope key. */
export interface BinaryRecordContext {
  /** The record's full path in the space. */
  path: string;
  /** Additional authenticated data. Opening needs the same bytes. */
  aad?: Uint8Array;
}

/** A parsed envelope. Byte fields are views into the parsed buffer. */
export interface BinaryCiphertextEnvelope {
  epoch: number;
  scopeTag: Uint8Array;
  salt: Uint8Array;
  /** Ciphertext followed by the GCM tag. */
  ciphertext: Uint8Array;
}

function concat(parts: readonly Uint8Array[]): Uint8Array {
  const out = new Uint8Array(parts.reduce((length, part) => length + part.length, 0));
  let offset = 0;
  for (const part of parts) {
    out.set(part, offset);
    offset += part.length;
  }
  return out;
}

/** Each value as a 4-byte length and its bytes, so no two lists share an encoding. */
function lengthPrefixed(...values: readonly Uint8Array[]): Uint8Array {
  return concat(values.flatMap((value) => {
    const length = new Uint8Array(4);
    new DataView(length.buffer).setUint32(0, value.length);
    return [length, value];
  }));
}

/** The header's scope tag for a space and prefix. */
export function scopeTag(spaceId: string, prefix: string): Uint8Array {
  return sha256(concat([
    utf8Encode("tinycloud/scope/v1"),
    lengthPrefixed(utf8Encode(spaceId), utf8Encode(prefix)),
  ])).slice(0, SCOPE_TAG_LENGTH);
}

function assertScopeKey(scopeKey: ScopeKey): void {
  if (scopeKey.key.length !== 32) throw new Error("scope key must be 32 bytes");
  if (!Number.isInteger(scopeKey.epoch) || scopeKey.epoch < 1 || scopeKey.epoch > MAX_EPOCH) {
    throw new Error("scope key epoch must be a positive 32-bit integer");
  }
}

function recordKey(scopeKey: ScopeKey, salt: Uint8Array, path: string): { key: Uint8Array; nonce: Uint8Array } {
  const info = concat([
    utf8Encode("tinycloud/record/v1"),
    lengthPrefixed(utf8Encode(scopeKey.spaceId), utf8Encode(path)),
  ]);
  const derived = hkdf(sha256, scopeKey.key, salt, info, 44);
  return { key: derived.subarray(0, 32), nonce: derived.subarray(32) };
}

const additionalData = (header: Uint8Array, aad: Uint8Array = new Uint8Array(0)): Uint8Array =>
  concat([header, lengthPrefixed(aad)]);

/** Whether `bytes` start as a binary envelope. */
export function isBinaryEnvelope(bytes: Uint8Array): boolean {
  return bytes.length >= BINARY_ENVELOPE_OVERHEAD && MAGIC.every((byte, index) => bytes[index] === byte);
}

/** Parse an envelope without opening it. */
export function readBinaryEnvelope(bytes: Uint8Array): BinaryCiphertextEnvelope {
  if (!isBinaryEnvelope(bytes) || bytes[4] !== ALG_HKDF_SHA256_AES_256_GCM || bytes[5] !== 0) {
    throw new Error("not a supported binary envelope");
  }
  const epoch = new DataView(bytes.buffer, bytes.byteOffset, bytes.byteLength).getUint32(EPOCH_OFFSET);
  if (epoch === 0) throw new Error("not a supported binary envelope");
  return {
    epoch,
    scopeTag: bytes.subarray(SCOPE_TAG_OFFSET, SALT_OFFSET),
    salt: bytes.subarray(SALT_OFFSET, HEADER_LENGTH),
    ciphertext: bytes.subarray(HEADER_LENGTH),
  };
}

/**
 * {@link sealBinaryEnvelope} with a caller-supplied salt, for known-answer
 * tests. A salt must never repeat under one scope key and path.
 *
 * @internal
 */
export async function sealBinaryEnvelopeWithSalt(
  scopeKey: ScopeKey,
  record: BinaryRecordContext,
  plaintext: Uint8Array,
  salt: Uint8Array,
): Promise<Uint8Array> {
  assertScopeKey(scopeKey);
  if (salt.length !== SALT_LENGTH) throw new Error("salt must be 32 bytes");
  const header = new Uint8Array(HEADER_LENGTH);
  header.set(MAGIC);
  header[4] = ALG_HKDF_SHA256_AES_256_GCM;
  new DataView(header.buffer).setUint32(EPOCH_OFFSET, scopeKey.epoch);
  header.set(scopeTag(scopeKey.spaceId, scopeKey.prefix), SCOPE_TAG_OFFSET);
  header.set(salt, SALT_OFFSET);
  const derived = recordKey(scopeKey, salt, record.path);
  try {
    const sealed = await aeadEncryptWithNonce(derived.key, derived.nonce, plaintext, additionalData(header, record.aad));
    return concat([header, sealed]);
  } finally {
    derived.key.fill(0);
  }
}

/** Seal one record under a scope key. */
export function sealBinaryEnvelope(
  scopeKey: ScopeKey,
  record: BinaryRecordContext,
  plaintext: Uint8Array,
): Promise<Uint8Array> {
  return sealBinaryEnvelopeWithSalt(
    scopeKey,
    record,
    plaintext,
    globalThis.crypto.getRandomValues(new Uint8Array(SALT_LENGTH)),
  );
}

/**
 * Open one record. Throws unless the scope key, epoch, space, prefix, path and
 * `aad` are the ones it was sealed with.
 */
export async function openBinaryEnvelope(
  scopeKey: ScopeKey,
  record: BinaryRecordContext,
  bytes: Uint8Array,
): Promise<Uint8Array> {
  assertScopeKey(scopeKey);
  const envelope = readBinaryEnvelope(bytes);
  const tag = scopeTag(scopeKey.spaceId, scopeKey.prefix);
  if (envelope.epoch !== scopeKey.epoch || !tag.every((byte, index) => envelope.scopeTag[index] === byte)) {
    throw new Error("binary envelope was sealed under another scope key");
  }
  const derived = recordKey(scopeKey, envelope.salt, record.path);
  try {
    return await aeadDecryptWithNonce(
      derived.key,
      derived.nonce,
      envelope.ciphertext,
      additionalData(bytes.subarray(0, HEADER_LENGTH), record.aad),
    );
  } finally {
    derived.key.fill(0);
  }
}
