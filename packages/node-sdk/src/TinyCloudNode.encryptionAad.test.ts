/** The node's payload encryption binds `aad` and takes the descriptor-reuse setting. */
import { describe, expect, test } from "bun:test";
import type { EncryptionCrypto } from "@tinycloud/sdk-services";

import { createNamedKeyClient } from "./encryption-keys";
import { NodeWasmBindings } from "./NodeWasmBindings";
import { TinyCloudNode, type TinyCloudNodeConfig } from "./TinyCloudNode";

const node = (config: TinyCloudNodeConfig = {}) =>
  new TinyCloudNode({ host: "https://node.test", wasmBindings: new NodeWasmBindings(), ...config });
const bytes = (text: string) => new TextEncoder().encode(text);

const KEY = new Uint8Array(32).fill(7);
const AAD = bytes("tinycloud.vault:space:key");
const PLAINTEXT = bytes("a secret");

describe("payload encryption", () => {
  const crypto: EncryptionCrypto = Reflect.get(node(), "createEncryptionCrypto").call(node());

  test("the synchronous and asynchronous forms open each other", async () => {
    expect(await crypto.authDecryptAsync!(KEY, crypto.authEncrypt(KEY, PLAINTEXT, AAD), AAD)).toEqual(PLAINTEXT);
    expect(crypto.authDecrypt(KEY, await crypto.authEncryptAsync!(KEY, PLAINTEXT, AAD), AAD)).toEqual(PLAINTEXT);
    expect(crypto.authDecrypt(KEY, await crypto.authEncryptAsync!(KEY, PLAINTEXT))).toEqual(PLAINTEXT);
  });

  for (const [name, aad] of [["changed", bytes("tinycloud.vault:space:other")], ["missing", undefined]] as const) {
    test(`a ${name} aad is refused`, async () => {
      const sealed = crypto.authEncrypt(KEY, PLAINTEXT, AAD);
      expect(() => crypto.authDecrypt(KEY, sealed, aad)).toThrow();
      await expect(crypto.authDecryptAsync!(KEY, sealed, aad)).rejects.toThrow();
    });
  }
});

test("encryptDescriptorCacheTtlMs reaches both encryption paths and is off by default", () => {
  for (const [config, expected] of [[{}, undefined], [{ encryptDescriptorCacheTtlMs: 5000 }, 5000]] as const) {
    const instance = node(config);
    Reflect.set(instance, "requireEncryptionSession", () => ({}));
    const service = Reflect.get(instance, "createEncryptionService").call(instance);
    expect(Reflect.get(service, "_config").encryptDescriptorCacheTtlMs).toBe(expected);
    expect(Reflect.get(createNamedKeyClient(instance), "config").encryptDescriptorCacheTtlMs).toBe(expected);
  }
});
