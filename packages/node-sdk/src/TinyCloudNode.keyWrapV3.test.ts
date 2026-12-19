import { describe, expect, test } from "bun:test";
import { x25519 } from "@noble/curves/ed25519";
import { TinyCloudNode } from "./TinyCloudNode";
import { NodeWasmBindings } from "./NodeWasmBindings";
import { type KeyWrapContext } from "../../sdk-services/src/encryption/keyWrap";
import {
  keyWrapV3KemPublicKey, sealKeyV3,
} from "../../sdk-services/src/encryption/keyWrapV3";
import { utf8Encode } from "../../sdk-services/src/encryption/canonical";
import type { EncryptionCrypto } from "@tinycloud/sdk-services";

// Key wrap v3 (hybrid X25519 + ML-KEM-768) beside the node adapter's receiver-key path: the receiver-key path refuses
// a v3 wrap instead of trying it as v1.
describe("node adapter and key wrap v3", () => {
  test("the receiver-key path refuses a v3 wrap", () => {
    const node = new TinyCloudNode({ wasmBindings: new NodeWasmBindings() });
    const crypto: EncryptionCrypto = Reflect.get(node, "createEncryptionCrypto").call(node);
    const secret = new Uint8Array(32).fill(3);
    const context: KeyWrapContext = { purpose: "receiver-key", networkId: "", keyPath: "", keyVersion: 1, metadata: {} };
    const wrapped = sealKeyV3({ x25519PublicKey: x25519.getPublicKey(secret), kemPublicKey: keyWrapV3KemPublicKey(new Uint8Array(64).fill(4)) }, new Uint8Array(32).fill(6), context);
    expect(() => crypto.openWithReceiverKey(secret, wrapped)).toThrow("V3 key wrap requires an ML-KEM key");
    expect(() => crypto.openWithReceiverKey(secret, utf8Encode("TCW3"))).toThrow("V3 key wrap requires an ML-KEM key");
  });
});
