/**
 * Known-answer tests for the JS vault primitives (`vaultFunctions.ts`).
 *
 * `vault-kat-vectors.json` was generated from the `vault_*` exports of the
 * pre-R4 `tinycloud-sdk-wasm` (Rust `aes-gcm`, `hkdf`, `sha2`,
 * `x25519-dalek`, `curve25519-dalek`). Encryption vectors carry the random
 * nonce the WASM chose, so re-encrypting with that nonce must give the same
 * blob byte for byte.
 *
 * Runtime-agnostic: `vaultFunctions.kat.test.ts` runs it under Bun/Node and
 * `packages/web-sdk/e2e/vault-kat.pw.ts` runs it in browsers.
 */
import {
  vaultDecrypt,
  vaultDeriveKey,
  vaultEd25519PubToX25519,
  vaultEd25519SeedToX25519,
  vaultEncrypt,
  vaultEncryptWithNonce,
  vaultRandomBytes,
  vaultSha256,
  vaultX25519Dh,
  vaultX25519FromSeed,
} from "./vaultFunctions";

type Outcome = { ok: string } | { error: string };

export interface VaultKatVectors {
  sha256: Array<{ data: string; digest: string }>;
  deriveKey: Array<{ salt: string; signature: string; info: string; key: string }>;
  encrypt: Array<{ key: string; plaintext: string; blob: string }>;
  decryptErrors: Array<{ name: string; key: string; blob: string; result: Outcome }>;
  x25519FromSeed: Array<{ seed: string; publicKey: string; privateKey: string }>;
  x25519Dh: Array<{ privateKey: string; publicKey: string; shared: string }>;
  ed25519SeedToX25519: Array<{ seed: string; publicKey: string; privateKey: string }>;
  ed25519PubToX25519: Array<{ publicKey: string; result: Outcome }>;
  lengthErrors: Array<{ name: string; result: Outcome }>;
}

export interface VaultKatReport {
  passed: number;
  failures: string[];
}

export function hexToBytes(hex: string): Uint8Array {
  const out = new Uint8Array(hex.length / 2);
  for (let i = 0; i < out.length; i++) out[i] = parseInt(hex.slice(i * 2, i * 2 + 2), 16);
  return out;
}

export function bytesToHex(bytes: Uint8Array): string {
  let hex = "";
  for (const b of bytes) hex += b.toString(16).padStart(2, "0");
  return hex;
}

function outcome(fn: () => Uint8Array): Outcome {
  try {
    return { ok: bytesToHex(fn()) };
  } catch (e) {
    return { error: e instanceof Error ? e.message : String(e) };
  }
}

function fill(length: number, seed: number): Uint8Array {
  return Uint8Array.from({ length }, (_, i) => (i * 31 + seed) & 0xff);
}

/** Byte-for-byte parity of the JS vault primitives with the recorded WASM outputs. */
export function runVaultKats(v: VaultKatVectors): VaultKatReport {
  const report: VaultKatReport = { passed: 0, failures: [] };
  const check = (name: string, actual: unknown, expected: unknown) => {
    const a = JSON.stringify(actual);
    const e = JSON.stringify(expected);
    if (a === e) report.passed++;
    else report.failures.push(`${name}: expected ${e.slice(0, 120)}, got ${a.slice(0, 120)}`);
  };

  v.sha256.forEach((t, i) => check(`sha256[${i}]`, bytesToHex(vaultSha256(hexToBytes(t.data))), t.digest));

  v.deriveKey.forEach((t, i) =>
    check(
      `deriveKey[${i}]`,
      bytesToHex(vaultDeriveKey(hexToBytes(t.salt), hexToBytes(t.signature), hexToBytes(t.info))),
      t.key
    )
  );

  v.encrypt.forEach((t, i) => {
    const key = hexToBytes(t.key);
    const blob = hexToBytes(t.blob);
    const plaintext = hexToBytes(t.plaintext);
    check(`encrypt[${i}]`, bytesToHex(vaultEncryptWithNonce(key, blob.subarray(0, 12), plaintext)), t.blob);
    check(`decrypt[${i}]`, bytesToHex(vaultDecrypt(key, blob)), t.plaintext);
    // A fresh random-nonce encryption must round-trip and keep the wire layout.
    const fresh = vaultEncrypt(key, plaintext);
    check(`encrypt-layout[${i}]`, fresh.length, blob.length);
    check(`encrypt-roundtrip[${i}]`, bytesToHex(vaultDecrypt(key, fresh)), t.plaintext);
  });

  v.decryptErrors.forEach((t) =>
    check(`decryptErrors.${t.name}`, outcome(() => vaultDecrypt(hexToBytes(t.key), hexToBytes(t.blob))), t.result)
  );

  v.x25519FromSeed.forEach((t, i) => {
    const kp = vaultX25519FromSeed(hexToBytes(t.seed));
    check(`x25519FromSeed[${i}]`, [bytesToHex(kp.publicKey), bytesToHex(kp.privateKey)], [t.publicKey, t.privateKey]);
  });

  v.x25519Dh.forEach((t, i) =>
    check(
      `x25519Dh[${i}]`,
      bytesToHex(vaultX25519Dh(hexToBytes(t.privateKey), hexToBytes(t.publicKey))),
      t.shared
    )
  );

  v.ed25519SeedToX25519.forEach((t, i) => {
    const kp = vaultEd25519SeedToX25519(hexToBytes(t.seed));
    check(
      `ed25519SeedToX25519[${i}]`,
      [bytesToHex(kp.publicKey), bytesToHex(kp.privateKey)],
      [t.publicKey, t.privateKey]
    );
  });

  v.ed25519PubToX25519.forEach((t, i) =>
    check(`ed25519PubToX25519[${i}]`, outcome(() => vaultEd25519PubToX25519(hexToBytes(t.publicKey))), t.result)
  );

  const k32 = fill(32, 7);
  const lengthCases: Record<string, () => unknown> = {
    encrypt_key31: () => vaultEncrypt(fill(31, 1), new Uint8Array(1)),
    encrypt_key33: () => vaultEncrypt(fill(33, 1), new Uint8Array(1)),
    decrypt_key16: () => vaultDecrypt(fill(16, 1), new Uint8Array(40)),
    fromSeed_31: () => vaultX25519FromSeed(fill(31, 1)),
    dh_priv31: () => vaultX25519Dh(fill(31, 1), k32),
    dh_pub33: () => vaultX25519Dh(k32, fill(33, 1)),
    dh_both_bad: () => vaultX25519Dh(fill(31, 1), fill(33, 1)),
    edSeed_33: () => vaultEd25519SeedToX25519(fill(33, 1)),
    edPub_31: () => vaultEd25519PubToX25519(fill(31, 1)),
  };
  v.lengthErrors.forEach((t) => {
    const run = lengthCases[t.name];
    if (!run) {
      report.failures.push(`lengthErrors.${t.name}: no JS case`);
      return;
    }
    let result: Outcome;
    try {
      run();
      result = { ok: "no error" };
    } catch (e) {
      result = { error: e instanceof Error ? e.message : String(e) };
    }
    check(`lengthErrors.${t.name}`, result, t.result);
  });

  // Byte arguments must be Uint8Arrays; a plain number array throws instead of being used.
  const arr32 = Array.from(k32);
  const plain = arr32 as unknown as Uint8Array;
  const plainCases: Array<[string, () => unknown, string]> = [
    ["sha256", () => vaultSha256(plain), "data"],
    ["deriveKey_salt", () => vaultDeriveKey(plain, k32, k32), "salt"],
    ["deriveKey_signature", () => vaultDeriveKey(k32, plain, k32), "signature"],
    ["deriveKey_info", () => vaultDeriveKey(k32, k32, plain), "info"],
    ["encrypt_key", () => vaultEncrypt(plain, k32), "key"],
    ["encrypt_plaintext", () => vaultEncrypt(k32, plain), "plaintext"],
    ["encryptWithNonce_nonce", () => vaultEncryptWithNonce(k32, arr32.slice(0, 12) as unknown as Uint8Array, k32), "nonce"],
    ["decrypt_key", () => vaultDecrypt(plain, new Uint8Array(40)), "key"],
    ["decrypt_blob", () => vaultDecrypt(k32, Array(40).fill(0) as unknown as Uint8Array), "blob"],
    ["fromSeed", () => vaultX25519FromSeed(plain), "seed"],
    ["dh_priv", () => vaultX25519Dh(plain, hexToBytes(v.x25519Dh[0].publicKey)), "private_key"],
    ["dh_pub", () => vaultX25519Dh(k32, plain), "public_key"],
    ["edSeed", () => vaultEd25519SeedToX25519(plain), "ed25519_seed"],
    ["edPub", () => vaultEd25519PubToX25519(plain), "ed25519_pub"],
  ];
  for (const [name, run, arg] of plainCases) {
    let result: Outcome;
    try {
      run();
      result = { ok: "no error" };
    } catch (e) {
      result = { error: e instanceof Error ? e.message : String(e) };
    }
    check(`plainArray.${name}`, result, { error: `${arg} must be a Uint8Array` });
  }

  for (const length of [0, 1, 12, 32, 65536, 65537, 200000]) {
    const bytes = vaultRandomBytes(length);
    check(`randomBytes(${length}).length`, bytes.length, length);
  }
  // 64 random bytes being all zero means the generator never ran.
  check("randomBytes non-zero", vaultRandomBytes(64).some((b) => b !== 0), true);

  // Inputs must not be mutated (noble masks/clamps on copies).
  const pub = hexToBytes(v.x25519Dh[0].publicKey);
  pub[31] |= 0x80;
  const pubBefore = bytesToHex(pub);
  const seed = hexToBytes(v.x25519FromSeed[0].seed);
  const seedBefore = bytesToHex(seed);
  vaultX25519Dh(seed, pub);
  vaultX25519FromSeed(seed);
  check("inputs unmodified", [bytesToHex(pub), bytesToHex(seed)], [pubBefore, seedBefore]);

  return report;
}

export interface WebCryptoKatReport extends VaultKatReport {
  /** Checks the runtime's WebCrypto could not run (missing algorithm, rejected input). */
  unsupported: string[];
}

/**
 * The same vectors through `crypto.subtle`: shows the recorded WASM outputs
 * are plain AES-256-GCM / HKDF-SHA256 / SHA-256 / X25519 that the platform
 * reproduces, for any later move of a call site to async WebCrypto.
 */
export async function runWebCryptoKats(subtle: SubtleCrypto, v: VaultKatVectors): Promise<WebCryptoKatReport> {
  const report: WebCryptoKatReport = { passed: 0, failures: [], unsupported: [] };
  const check = (name: string, actual: string, expected: string) => {
    if (actual === expected) report.passed++;
    else report.failures.push(`${name}: expected ${expected.slice(0, 80)}, got ${actual.slice(0, 80)}`);
  };
  const attempt = async (name: string, fn: () => Promise<void>) => {
    try {
      await fn();
    } catch (e) {
      report.unsupported.push(`${name}: ${e instanceof Error ? `${e.name}: ${e.message}` : String(e)}`);
    }
  };
  const buf = (hex: string) => hexToBytes(hex) as Uint8Array<ArrayBuffer>;

  for (const [i, t] of v.sha256.entries()) {
    await attempt(`sha256[${i}]`, async () =>
      check(`sha256[${i}]`, bytesToHex(new Uint8Array(await subtle.digest("SHA-256", buf(t.data)))), t.digest)
    );
  }

  for (const [i, t] of v.deriveKey.entries()) {
    await attempt(`hkdf[${i}]`, async () => {
      const ikm = await subtle.importKey("raw", buf(t.signature), "HKDF", false, ["deriveBits"]);
      const bits = await subtle.deriveBits(
        { name: "HKDF", hash: "SHA-256", salt: buf(t.salt), info: buf(t.info) },
        ikm,
        256
      );
      check(`hkdf[${i}]`, bytesToHex(new Uint8Array(bits)), t.key);
    });
  }

  for (const [i, t] of v.encrypt.entries()) {
    await attempt(`aes-gcm[${i}]`, async () => {
      const blob = hexToBytes(t.blob);
      const iv = blob.slice(0, 12);
      const key = await subtle.importKey("raw", buf(t.key), "AES-GCM", false, ["encrypt", "decrypt"]);
      const sealed = new Uint8Array(await subtle.encrypt({ name: "AES-GCM", iv }, key, buf(t.plaintext)));
      check(`aes-gcm-encrypt[${i}]`, bytesToHex(iv) + bytesToHex(sealed), t.blob);
      const opened = new Uint8Array(await subtle.decrypt({ name: "AES-GCM", iv }, key, blob.slice(12)));
      check(`aes-gcm-decrypt[${i}]`, bytesToHex(opened), t.plaintext);
    });
  }

  // X25519: pairs with a non-zero shared secret; WebCrypto returns an error for an all-zero one.
  const PKCS8_X25519 = "302e020100300506032b656e04220420";
  for (const [i, t] of v.x25519Dh.entries()) {
    if (/^0+$/.test(t.shared)) continue;
    await attempt(`x25519[${i}]`, async () => {
      const priv = await subtle.importKey("pkcs8", buf(PKCS8_X25519 + t.privateKey), { name: "X25519" }, false, [
        "deriveBits",
      ]);
      const pub = await subtle.importKey("raw", buf(t.publicKey), { name: "X25519" }, false, []);
      const bits = await subtle.deriveBits({ name: "X25519", public: pub } as unknown as Parameters<SubtleCrypto["deriveBits"]>[0], priv, 256);
      check(`x25519[${i}]`, bytesToHex(new Uint8Array(bits)), t.shared);
    });
  }

  return report;
}
