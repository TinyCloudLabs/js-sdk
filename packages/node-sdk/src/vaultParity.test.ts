import { describe, expect, test } from "bun:test";
import { randomBytes } from "node:crypto";
import * as wasm from "@tinycloud/node-sdk-wasm";
import { jsVaultFunctions as js } from "@tinycloud/sdk-core";

// Live differential check of the JS vault primitives against the WASM `vault_*` exports, on random inputs. It runs
// while the pinned tinycloud-sdk-wasm still exports them; the fixed vectors in
// sdk-services/src/vault/vault-kat-vectors.json keep the check after the exports are gone.
const w = wasm as unknown as Partial<typeof js>;
const hasWasmVault = typeof w.vault_encrypt === "function";
const hex = (b: Uint8Array) => Buffer.from(b).toString("hex");
const rand = (n: number) => new Uint8Array(randomBytes(n));

describe.skipIf(!hasWasmVault)("JS vault primitives vs WASM vault_* (random inputs)", () => {
  const ROUNDS = 200;

  test("AES-256-GCM both ways", () => {
    for (let i = 0; i < ROUNDS; i++) {
      const key = rand(32);
      const plaintext = rand(i * 7);
      expect(hex(js.vault_decrypt(key, w.vault_encrypt!(key, plaintext)))).toBe(hex(plaintext));
      expect(hex(w.vault_decrypt!(key, js.vault_encrypt(key, plaintext)))).toBe(hex(plaintext));
    }
  });

  test("HKDF-SHA256 and SHA-256", () => {
    for (let i = 0; i < ROUNDS; i++) {
      const salt = rand(i % 70);
      const signature = rand(65);
      const info = rand(i % 40);
      expect(hex(js.vault_derive_key(salt, signature, info))).toBe(hex(w.vault_derive_key!(salt, signature, info)));
      const data = rand(i * 3);
      expect(hex(js.vault_sha256(data))).toBe(hex(w.vault_sha256!(data)));
    }
  });

  test("X25519 key pairs and shared secrets", () => {
    for (let i = 0; i < ROUNDS; i++) {
      const seed = rand(32);
      const a = js.vault_x25519_from_seed(seed);
      const b = w.vault_x25519_from_seed!(seed);
      expect([hex(a.publicKey), hex(a.privateKey)]).toEqual([hex(b.publicKey), hex(b.privateKey)]);
      const peer = rand(32);
      expect(hex(js.vault_x25519_dh(seed, peer))).toBe(hex(w.vault_x25519_dh!(seed, peer)));
    }
  });

  test("random bytes keep their length", () => {
    for (const n of [0, 1, 32, 70000]) expect(js.vault_random_bytes(n).length).toBe(w.vault_random_bytes!(n).length);
  });
});
