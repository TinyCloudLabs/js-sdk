import { describe, expect, test } from "bun:test";
import { x25519 } from "@noble/curves/ed25519";
import { TinyCloudNode } from "./TinyCloudNode";
import { NodeWasmBindings } from "./NodeWasmBindings";
import { isKeyWrapV3, openKeyV1, type KeyWrapContext } from "../../sdk-services/src/encryption/keyWrap";
import {
  keyWrapV3KemPublicKey, sealKeyV3,
} from "../../sdk-services/src/encryption/keyWrapV3";
import { utf8Encode } from "../../sdk-services/src/encryption/canonical";
import type { EncryptionCrypto } from "@tinycloud/sdk-services";

// Key wrap v3 (hybrid X25519 + ML-KEM-768) beside the node adapter's v1/v2 paths: a v1 wrap never starts with the TCW3
// marker, and the receiver-key path refuses a v3 wrap instead of trying it as v1.
describe("node adapter and key wrap v3", () => {
  test("the v1 writer rerolls an ephemeral public key that starts with TCW3", () => {
    const bindings = new NodeWasmBindings();
    const fromSeed = bindings.vault_x25519_from_seed;
    const receiver = fromSeed(new Uint8Array(32).fill(9));
    let attempts = 0;
    bindings.vault_x25519_from_seed = seed => {
      const pair = fromSeed(seed);
      if (attempts++ === 0) pair.publicKey.set(utf8Encode("TCW3"));
      return pair;
    };
    const node = new TinyCloudNode({ wasmBindings: bindings });
    const crypto: EncryptionCrypto = Reflect.get(node, "createEncryptionCrypto").call(node);
    const key = new Uint8Array(32).fill(42);
    const wrapped = crypto.sealToNetworkKey(receiver.publicKey, key);
    expect(attempts).toBe(2);
    expect(isKeyWrapV3(wrapped)).toBe(false);
    expect(crypto.openWithReceiverKey(receiver.privateKey, wrapped)).toEqual(key);
  });

  test("the receiver-key path refuses a v3 wrap", () => {
    const node = new TinyCloudNode({ wasmBindings: new NodeWasmBindings() });
    const crypto: EncryptionCrypto = Reflect.get(node, "createEncryptionCrypto").call(node);
    const secret = new Uint8Array(32).fill(3);
    const context: KeyWrapContext = { purpose: "receiver-key", networkId: "", keyPath: "", keyVersion: 1, metadata: {} };
    const wrapped = sealKeyV3({ x25519PublicKey: x25519.getPublicKey(secret), kemPublicKey: keyWrapV3KemPublicKey(new Uint8Array(64).fill(4)) }, new Uint8Array(32).fill(6), context);
    expect(() => crypto.openWithReceiverKey(secret, wrapped)).toThrow("V3 key wrap requires an ML-KEM key");
    expect(() => crypto.openWithReceiverKey(secret, utf8Encode("TCW3"))).toThrow("V3 key wrap requires an ML-KEM key");
  });

  test("v1 wraps the WASM writer produces open with openKeyV1", () => {
    const bindings = new NodeWasmBindings();
    const node = new TinyCloudNode({ wasmBindings: bindings });
    const crypto: EncryptionCrypto = Reflect.get(node, "createEncryptionCrypto").call(node);
    const receiver = bindings.vault_x25519_from_seed(new Uint8Array(32).fill(5));
    for (let i = 0; i < 16; i++) {
      const key = bindings.vault_random_bytes(32);
      const wrapped = crypto.sealToNetworkKey(receiver.publicKey, key);
      expect(openKeyV1(receiver.privateKey, wrapped)).toEqual(key);
      expect(() => openKeyV1(new Uint8Array(32).fill(6), wrapped)).toThrow();
    }
  });
});
