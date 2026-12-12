/**
 * Background re-wrap of stored network envelopes to key wrap v3 (TC-2518).
 *
 * The node cannot rewrite an envelope stored in KV (the owner writes it), so the owner's SDK does: for each stored
 * envelope that is not v3, it decrypts the envelope through the node, encrypts the same plaintext again to the
 * network's attested v3 keys (same network, key path, associated data and metadata) and writes the result back with
 * a compare-and-swap on the value it read. Readers open v1, v2 and v3 envelopes throughout.
 *
 * On by default ({@link ENVELOPE_REWRAP_DEFAULT_ENABLED}); pass `enabled: false` to switch it off.
 *
 * - Atomic: a value is replaced only by `store.write(key, value, etag)`, which must be a compare-and-swap on the
 *   value's version (KV `ifMatch`). A value that changed meanwhile is read again, never overwritten.
 * - Idempotent: a v3 envelope is left as it is, so running the job again does nothing to finished values.
 * - Resumable and restart-safe: the list cursor is saved to `checkpoint` after each page is finished, and a restart
 *   continues from it. A crash inside a page redoes that page, which is safe because finished values are already v3.
 * - Reports counts and keys only: no plaintext, data key or wrapped key is passed to `onItem` or kept.
 */
import { ErrorCodes, type Result } from "../types";
import type { IEncryptionService } from "./IEncryptionService";
import { base64Decode } from "./canonical";
import { KEY_WRAP_V3_ALG } from "./keyWrapV3";
import { NamedKeyError, type NamedKeyClient, type NamedKeyEnvelope } from "./namedKeys";
import { encryptionError, toError, type DecryptCapabilityProof, type EncryptionError, type InlineEncryptedEnvelope } from "./types";

/** The code default: the re-wrap job runs unless the caller passes `enabled: false`. */
export const ENVELOPE_REWRAP_DEFAULT_ENABLED = true;

/** Where the envelopes live. `write` must be an atomic compare-and-swap on `etag`. */
export interface EnvelopeRewrapStore {
  /** One page of keys after `cursor` (undefined: from the start). `nextCursor` undefined: the last page. */
  list(cursor: string | undefined, limit: number): Promise<{ keys: string[]; nextCursor?: string }>;
  /** The stored value and its version, or null when the key is gone. */
  read(key: string): Promise<{ value: unknown; etag: string } | null>;
  /** Writes `value` only if the stored version is still `etag`. Returns false when it is not. */
  write(key: string, value: unknown, etag: string): Promise<boolean>;
}

/** Durable progress: the cursor of the first page not yet finished. */
export interface EnvelopeRewrapCheckpoint {
  load(): Promise<string | undefined>;
  save(cursor: string | undefined): Promise<void>;
}

export type EnvelopeRewrapItemStatus =
  | "rewrapped"     // a v3 envelope replaced the stored one
  | "already-v3"    // nothing to do
  | "skipped"       // not an envelope, or gone
  | "conflict"      // the value kept changing; left for the next run
  | "failed";       // decrypt or encrypt failed; the stored value is untouched

export interface EnvelopeRewrapReport {
  status: "disabled" | "done" | "stopped";
  scanned: number;
  rewrapped: number;
  alreadyV3: number;
  skipped: number;
  conflicts: number;
  failed: number;
}

export interface RewrapEnvelopesInput {
  store: EnvelopeRewrapStore;
  /** Re-encrypts one envelope to v3; usually {@link rewrapEnvelopeToV3} bound to a service and capability proof. */
  rewrap(envelope: InlineEncryptedEnvelope | NamedKeyEnvelope): Promise<Result<InlineEncryptedEnvelope | NamedKeyEnvelope, EncryptionError>>;
  checkpoint?: EnvelopeRewrapCheckpoint;
  /** The envelope inside a stored value. Defaults to the value itself when it has the envelope shape. */
  envelopeOf?(value: unknown): InlineEncryptedEnvelope | NamedKeyEnvelope | undefined;
  /** The stored value with its envelope replaced. Defaults to the new envelope itself. */
  withEnvelope?(value: unknown, envelope: InlineEncryptedEnvelope | NamedKeyEnvelope): unknown;
  /** Defaults to {@link ENVELOPE_REWRAP_DEFAULT_ENABLED}. */
  enabled?: boolean;
  /** Keys per page. Defaults to 100. */
  pageSize?: number;
  /** Stops after the current item; the checkpoint keeps the unfinished page. */
  signal?: AbortSignal;
  /** Progress per key. Receives no key material. */
  onItem?(key: string, status: EnvelopeRewrapItemStatus): void;
}

export function isEnvelope(value: unknown): value is InlineEncryptedEnvelope | NamedKeyEnvelope {
  if (typeof value !== "object" || value === null) return false;
  const v = value as Record<string, unknown>;
  const validVersion =
    (v.v === 1 && v.keyPath === undefined) ||
    (v.v === 2 && typeof v.keyPath === "string" && v.keyPath.length > 0);
  return validVersion && typeof v.networkId === "string" && typeof v.alg === "string" &&
    typeof v.encryptedSymmetricKey === "string" && typeof v.ciphertext === "string" &&
    typeof v.keyVersion === "number";
}

const defaultEnvelopeOf = (value: unknown) => (isEnvelope(value) ? value : undefined);

function namedKeyErrorToEncryptionError(error: unknown): EncryptionError {
  if (error instanceof NamedKeyError) {
    switch (error.code) {
      case "INVALID_ENVELOPE":
        return encryptionError({ code: "INVALID_ENVELOPE", message: error.message });
      case "INVALID_KEY_TARGET":
      case "KEY_PATH_INVALID":
        return encryptionError({ code: "INVALID_INPUT", message: error.message });
      case "NETWORK_NOT_FOUND":
        return encryptionError({ code: "NETWORK_NOT_FOUND", message: error.message });
      case "NETWORK_NOT_ACTIVE":
        return encryptionError({ code: "NETWORK_NOT_ACTIVE", state: "unknown", message: error.message });
      case "INVALID_RESPONSE":
      case "NODE_IDENTITY_MISMATCH":
      case "RECEIVER_KEY_INVALID":
        return encryptionError({ code: "INVALID_RESPONSE", message: error.message });
      case "DECRYPT_FAILED":
      case "KEY_BLOCKED":
      case "KEY_NOT_FOUND":
      case "KEY_UNAVAILABLE":
      case "KEY_UNWRAP_FAILED":
        return encryptionError({ code: "DECRYPT_DENIED", message: error.message });
      default:
        return encryptionError({ code: "TRANSPORT_ERROR", cause: toError(error), message: error.message });
    }
  }
  return encryptionError({ code: "TRANSPORT_ERROR", cause: toError(error) });
}

/**
 * Decrypts `envelope` through the node and encrypts the same plaintext to the network's attested v3 keys, keeping
 * its network, key path, associated data and metadata. The plaintext is wiped before returning.
 */
export async function rewrapEnvelopeToV3(
  service: Pick<IEncryptionService, "decryptEnvelope" | "encryptToNetwork">,
  envelope: InlineEncryptedEnvelope | NamedKeyEnvelope,
  capabilityProof: DecryptCapabilityProof,
  namedKeys?: Pick<NamedKeyClient, "decrypt" | "encrypt">,
): Promise<Result<InlineEncryptedEnvelope | NamedKeyEnvelope, EncryptionError>> {
  if (envelope.v === 2 || envelope.keyPath !== undefined) {
    if (
      envelope.v !== 2 ||
      typeof envelope.keyPath !== "string" ||
      envelope.keyPath.length === 0 ||
      !isEnvelope(envelope)
    ) {
      return {
        ok: false,
        error: encryptionError({
          code: "INVALID_ENVELOPE",
          message: "Named-key envelope must have v: 2 and a non-empty keyPath",
        }),
      };
    }
    if (namedKeys === undefined) {
      return {
        ok: false,
        error: encryptionError({
          code: "INVALID_INPUT",
          message: "NamedKeyClient is required to re-wrap named-key envelopes",
        }),
      };
    }
    let aad: Uint8Array | undefined;
    if (envelope.aad !== undefined) {
      try {
        aad = base64Decode(envelope.aad);
      } catch {
        return {
          ok: false,
          error: encryptionError({
            code: "INVALID_ENVELOPE",
            message: "Malformed named-key envelope aad",
          }),
        };
      }
    }
    let plaintext: Uint8Array;
    try {
      plaintext = await namedKeys.decrypt(envelope);
    } catch (error) {
      return { ok: false, error: namedKeyErrorToEncryptionError(error) };
    }
    try {
      const rewrapped = await namedKeys.encrypt(envelope.keyPath, plaintext, {
        networkId: envelope.networkId,
        ...(aad !== undefined ? { aad } : {}),
        ...(envelope.metadata !== undefined ? { metadata: envelope.metadata } : {}),
      });
      return { ok: true, data: rewrapped };
    } catch (error) {
      return { ok: false, error: namedKeyErrorToEncryptionError(error) };
    } finally {
      plaintext.fill(0);
    }
  }
  const opened = await service.decryptEnvelope(envelope, capabilityProof);
  if (!opened.ok) return opened;
  try {
    return await service.encryptToNetwork(envelope.networkId, opened.data, {
      ...(envelope.aad !== undefined ? { aad: base64Decode(envelope.aad) } : {}),
      ...(envelope.metadata !== undefined ? { metadata: envelope.metadata } : {}),
    });
  } finally {
    opened.data.fill(0);
  }
}

const MAX_ATTEMPTS = 3;

async function rewrapOne(input: RewrapEnvelopesInput, key: string): Promise<EnvelopeRewrapItemStatus> {
  const envelopeOf = input.envelopeOf ?? defaultEnvelopeOf;
  for (let attempt = 0; attempt < MAX_ATTEMPTS; attempt++) {
    const stored = await input.store.read(key);
    if (!stored) return "skipped";
    const envelope = envelopeOf(stored.value);
    if (!envelope) return "skipped";
    if (envelope.alg === KEY_WRAP_V3_ALG) return "already-v3";
    let next: Result<InlineEncryptedEnvelope | NamedKeyEnvelope, EncryptionError>;
    try { next = await input.rewrap(envelope); } catch { return "failed"; }
    if (!next.ok) return "failed";
    const value = input.withEnvelope ? input.withEnvelope(stored.value, next.data) : next.data;
    if (await input.store.write(key, value, stored.etag)) return "rewrapped";
  }
  return "conflict";
}

/** Runs the re-wrap job from the saved checkpoint to the end of the store, or until `signal` aborts. */
export async function rewrapEnvelopesToV3(input: RewrapEnvelopesInput): Promise<EnvelopeRewrapReport> {
  const report: EnvelopeRewrapReport = {
    status: "disabled", scanned: 0, rewrapped: 0, alreadyV3: 0, skipped: 0, conflicts: 0, failed: 0,
  };
  if ((input.enabled ?? ENVELOPE_REWRAP_DEFAULT_ENABLED) !== true) return report;
  const pageSize = input.pageSize ?? 100;
  let cursor = await input.checkpoint?.load();
  let checkpointBlocked = false;
  for (;;) {
    if (input.signal?.aborted) return { ...report, status: "stopped" };
    const page = await input.store.list(cursor, pageSize);
    for (const key of page.keys) {
      if (input.signal?.aborted) return { ...report, status: "stopped" };
      // A store error propagates: the checkpoint still names this page, so the next run redoes it.
      const status = await rewrapOne(input, key);
      report.scanned++;
      if (status === "rewrapped") report.rewrapped++;
      else if (status === "already-v3") report.alreadyV3++;
      else if (status === "skipped") report.skipped++;
      else if (status === "conflict") {
        report.conflicts++;
        checkpointBlocked = true;
      } else {
        report.failed++;
        checkpointBlocked = true;
      }
      input.onItem?.(key, status);
    }
    cursor = page.nextCursor;
    if (!checkpointBlocked) {
      await input.checkpoint?.save(cursor);
    }
    if (cursor === undefined) return { ...report, status: "done" };
  }
}

/** The KV calls {@link kvEnvelopeRewrapStore} uses. */
export interface EnvelopeRewrapKV {
  list(options: { prefix?: string; limit?: number; cursor?: string; source?: "network" }):
    Promise<Result<{ keys: string[]; nextCursor?: string; truncated?: boolean }, unknown>>;
  get(key: string, options: { prefix?: string; source?: "network" }):
    Promise<Result<{ data: unknown; headers: { etag?: string } }, unknown>>;
  put(key: string, value: unknown, options: { prefix?: string; ifMatch: string }): Promise<Result<unknown, unknown>>;
}

const errorCode = (error: unknown) =>
  typeof error === "object" && error !== null ? (error as { code?: unknown }).code : undefined;

/**
 * A store over a KV prefix. Reads bypass replication; writes use `ifMatch`, so a write against a changed value is
 * refused (`KV_PRECONDITION_FAILED`) and the job reads the value again. Other KV errors stop the run before the
 * checkpoint moves past the page.
 */
export function kvEnvelopeRewrapStore(kv: EnvelopeRewrapKV, prefix?: string): EnvelopeRewrapStore {
  const scope = prefix !== undefined ? { prefix } : {};
  return {
    async list(cursor, limit) {
      const page = await kv.list({ ...scope, limit, source: "network", ...(cursor !== undefined ? { cursor } : {}) });
      if (!page.ok) throw new Error("KV list failed");
      return { keys: page.data.keys, ...(page.data.truncated && page.data.nextCursor ? { nextCursor: page.data.nextCursor } : {}) };
    },
    async read(key) {
      const got = await kv.get(key, { ...scope, source: "network" });
      if (!got.ok) {
        if (errorCode(got.error) === ErrorCodes.KV_NOT_FOUND) return null;
        throw new Error("KV read failed");
      }
      const etag = got.data.headers.etag;
      if (etag === undefined) throw new Error("KV read returned no ETag");
      return { value: got.data.data, etag };
    },
    async write(key, value, etag) {
      const put = await kv.put(key, value, { ...scope, ifMatch: etag });
      if (put.ok) return true;
      if (errorCode(put.error) === ErrorCodes.KV_PRECONDITION_FAILED) return false;
      throw new Error("KV write failed");
    },
  };
}
