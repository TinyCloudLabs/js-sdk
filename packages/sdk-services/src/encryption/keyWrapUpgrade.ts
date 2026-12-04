/**
 * Re-wrap a stored v1/v2 key to v3 (X25519 + ML-KEM-768) when its owner next unlocks it.
 *
 * OFF BY DEFAULT. Nothing in the SDK calls this on its own, and `upgradeKeyWrapToV3` does nothing (no read, no write)
 * unless the caller passes `enabled: true`. Turning it on for live data is a separate, reviewed change.
 *
 * Crash safety: the old wrap is never removed until a v3 wrap has been (1) sealed, (2) opened again and compared with
 * the key, (3) written beside the old one, (4) read back from the store and opened again, and only then (5) swapped
 * in with an atomic compare-and-swap. Two upgraders on one key: one wins the swap, the other reports a conflict. A crash at any step leaves the old wrap readable; the next run finishes or
 * redoes the work. Running it again on an upgraded key does nothing (idempotent).
 */
import { KEY_WRAP_V2_ALG, isKeyWrapV2, isKeyWrapV3, openKeyV1, openKeyV2, readKeyWrapV2, type KeyWrapContext } from "./keyWrap";
import {
  KEY_WRAP_V3_ALG, openKeyV3, sealKeyV3, type KeyWrapV3RecipientSecret,
} from "./keyWrapV3";
import { x25519 } from "@noble/curves/ed25519";
import { ml_kem768 } from "@noble/post-quantum/ml-kem";

export const KEY_WRAP_V1_ALG = "x25519-aes256gcm/v1" as const;
export type StoredKeyWrapAlg = typeof KEY_WRAP_V1_ALG | typeof KEY_WRAP_V2_ALG | typeof KEY_WRAP_V3_ALG;

/** The default for every caller: re-wrapping stays off until it is explicitly enabled. */
export const KEY_WRAP_V3_UPGRADE_DEFAULT_ENABLED = false;

export interface StoredKeyWrap {
  /** The declared algorithm, as stored beside the bytes. The version is never guessed from the bytes alone. */
  alg: StoredKeyWrapAlg;
  wrapped: Uint8Array;
}

/**
 * Where one wrapped key lives. `primary` is what readers use; `staged` is a verified v3 wrap written beside it and
 * not yet in use. Implementations must make `commit` an atomic compare-and-swap.
 */
export interface KeyWrapStore {
  read(): Promise<{ primary: StoredKeyWrap; staged?: StoredKeyWrap | null }>;
  /** Writes `next` beside the primary. Must not touch the primary. */
  stage(next: StoredKeyWrap): Promise<void>;
  /** Atomically: if the primary still equals `expected`, make `next` the primary and clear the staged slot. */
  commit(expected: StoredKeyWrap, next: StoredKeyWrap): Promise<boolean>;
  /** Clears a staged wrap that did not verify. Must not touch the primary. */
  discardStaged(): Promise<void>;
}

export type KeyWrapUpgradeStatus =
  | "disabled"       // enabled was not true: nothing was read or written
  | "already-v3"     // the primary is v3 and opens: nothing to do
  | "upgraded"       // a verified v3 wrap replaced the old one
  | "conflict"       // the primary changed meanwhile: nothing replaced; run again later
  | "failed";        // the old wrap or the new one did not open: the old wrap is untouched

export interface KeyWrapUpgradeResult { status: KeyWrapUpgradeStatus; reason?: string }

export interface UpgradeKeyWrapInput {
  store: KeyWrapStore;
  context: KeyWrapContext;
  /** The owner's unlocked secrets: the X25519 key (v1/v2/v3) and the ML-KEM seed (v3). */
  recipient: KeyWrapV3RecipientSecret;
  /** Must be exactly `true` to do anything. Defaults to KEY_WRAP_V3_UPGRADE_DEFAULT_ENABLED (false). */
  enabled?: boolean;
}

function constantTimeEqual(a: Uint8Array, b: Uint8Array): boolean {
  if (a.length !== b.length) return false;
  let difference = 0;
  for (let i = 0; i < a.length; i++) difference |= a[i] ^ b[i];
  return difference === 0;
}

const sameWrap = (a: StoredKeyWrap, b: StoredKeyWrap) => a.alg === b.alg && constantTimeEqual(a.wrapped, b.wrapped);

/** Opens a stored wrap by its declared algorithm; the bytes must agree with the declaration. */
export function openStoredKeyWrap(recipient: KeyWrapV3RecipientSecret, stored: StoredKeyWrap, context: KeyWrapContext): Uint8Array {
  switch (stored.alg) {
    case KEY_WRAP_V1_ALG:
      return openKeyV1(recipient.x25519PrivateKey, stored.wrapped);
    case KEY_WRAP_V2_ALG:
      if (!isKeyWrapV2(stored.wrapped)) throw new Error("Key wrap algorithm mismatch");
      return openKeyV2(recipient.x25519PrivateKey, stored.wrapped, context);
    case KEY_WRAP_V3_ALG:
      if (!isKeyWrapV3(stored.wrapped)) throw new Error("Key wrap algorithm mismatch");
      return openKeyV3(recipient, stored.wrapped, context);
    default:
      throw new Error("Unsupported key wrap algorithm");
  }
}

/** The owner's own v3 public keys, from their secrets. */
function recipientPublic(recipient: KeyWrapV3RecipientSecret) {
  const { publicKey, secretKey } = ml_kem768.keygen(recipient.kemSeed);
  secretKey.fill(0);
  return { x25519PublicKey: x25519.getPublicKey(recipient.x25519PrivateKey), kemPublicKey: publicKey };
}

/**
 * Pure step: open `stored`, seal the same key as v3 to the same owner, and open the result again. Returns the v3 wrap
 * only if it decrypts to exactly the original key. Writes nothing.
 */
export function rewrapKeyToV3(recipient: KeyWrapV3RecipientSecret, stored: StoredKeyWrap, context: KeyWrapContext): StoredKeyWrap {
  if (stored.alg === KEY_WRAP_V3_ALG) throw new Error("Already v3");
  if (stored.alg === KEY_WRAP_V2_ALG) readKeyWrapV2(stored.wrapped);
  const key = openStoredKeyWrap(recipient, stored, context);
  let check: Uint8Array | undefined;
  try {
    const wrapped = sealKeyV3(recipientPublic(recipient), key, context);
    check = openKeyV3(recipient, wrapped, context);
    if (!constantTimeEqual(check, key)) throw new Error("Re-wrapped key did not verify");
    return { alg: KEY_WRAP_V3_ALG, wrapped };
  } finally { key.fill(0); check?.fill(0); }
}

/** True when `candidate` opens to the same key as `reference` (both opened with the owner's secrets). */
function opensToSameKey(recipient: KeyWrapV3RecipientSecret, reference: StoredKeyWrap, candidate: StoredKeyWrap, context: KeyWrapContext): boolean {
  let a: Uint8Array | undefined;
  let b: Uint8Array | undefined;
  try {
    a = openStoredKeyWrap(recipient, reference, context);
    b = openStoredKeyWrap(recipient, candidate, context);
    return constantTimeEqual(a, b);
  } catch { return false; }
  finally { a?.fill(0); b?.fill(0); }
}

/**
 * Upgrade one stored wrap to v3. Off unless `enabled: true`. Idempotent and crash-safe (see the file comment).
 */
export async function upgradeKeyWrapToV3(input: UpgradeKeyWrapInput): Promise<KeyWrapUpgradeResult> {
  if ((input.enabled ?? KEY_WRAP_V3_UPGRADE_DEFAULT_ENABLED) !== true) return { status: "disabled" };
  const { store, context, recipient } = input;
  const { primary, staged } = await store.read();
  if (primary.alg === KEY_WRAP_V3_ALG) {
    try { openStoredKeyWrap(recipient, primary, context).fill(0); }
    catch { return { status: "failed", reason: "the stored v3 wrap does not open" }; }
    if (staged) await store.discardStaged();
    return { status: "already-v3" };
  }
  // The old wrap must open before anything is written.
  try { openStoredKeyWrap(recipient, primary, context).fill(0); }
  catch { return { status: "failed", reason: "the stored wrap does not open" }; }

  // A v3 wrap staged by an earlier run that stopped part-way: use it if it verifies, else discard it and redo.
  let next: StoredKeyWrap | undefined;
  if (staged) {
    if (staged.alg === KEY_WRAP_V3_ALG && opensToSameKey(recipient, primary, staged, context)) next = staged;
    else await store.discardStaged();
  }
  if (!next) {
    try { next = rewrapKeyToV3(recipient, primary, context); }
    catch { return { status: "failed", reason: "the v3 wrap did not verify" }; }
    await store.stage(next);
  }
  // Read back what the store holds and verify that, not the copy in memory. Another upgrader may have staged its own
  // wrap meanwhile: whichever staged wrap is there is committed only if it is v3 and opens to the same key.
  const after = await store.read();
  if (!sameWrap(after.primary, primary)) return { status: "conflict", reason: "the stored wrap changed" };
  if (!after.staged) return { status: "conflict", reason: "the staged wrap was removed meanwhile" };
  if (after.staged.alg !== KEY_WRAP_V3_ALG || !opensToSameKey(recipient, after.primary, after.staged, context)) {
    return { status: "failed", reason: "the staged v3 wrap did not read back" };
  }
  const swapped = await store.commit(primary, after.staged);
  return swapped ? { status: "upgraded" } : { status: "conflict", reason: "the stored wrap changed" };
}
