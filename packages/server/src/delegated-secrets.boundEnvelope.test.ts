import { describe, expect, test } from "bun:test";
import type { PortableDelegation } from "@tinycloud/node-sdk";
import { readDelegatedSecret } from "./delegated-secrets.js";

// TC-3370: a delegated secret is read only from an envelope bound to the
// delegation's space and the secret's name.
const SPACE = "tinycloud:pkh:eip155:1:0x00000000000000000000000000000000000000aa:secrets";
const OTHER_SPACE = "tinycloud:pkh:eip155:1:0x00000000000000000000000000000000000000bb:secrets";

const envelopeBoundTo = (space: string, key: string) => ({
  v: 1,
  networkId: "urn:tinycloud:encryption:did:key:z6MkOwner:default",
  alg: "x25519-aes256gcm/v1",
  keyVersion: 1,
  encryptedSymmetricKey: "wrapped",
  encryptedSymmetricKeyHash: "hash",
  ciphertext: "ciphertext",
  aad: Buffer.from(`tinycloud.vault:${space}:${key}`).toString("base64"),
});

function nodeServing(envelope: object) {
  let decrypts = 0;
  const node = {
    signIn: async () => undefined,
    useDelegation: async () => ({
      delegation: { cid: "bafy-delegation" },
      kv: { get: async () => ({ ok: true, data: { data: JSON.stringify(envelope) } }) },
    }),
    encryption: {
      decryptEnvelope: async () => {
        decrypts++;
        return { ok: true, data: new TextEncoder().encode(JSON.stringify({ value: "secret-value" })) };
      },
    },
  } as unknown as Parameters<typeof readDelegatedSecret>[0];
  return { node, decrypts: () => decrypts };
}

const delegation = { cid: "bafy-delegation", spaceId: SPACE } as unknown as PortableDelegation;

describe("delegated secret reads", () => {
  test("read a value stored for the delegation's space and this name", async () => {
    const served = nodeServing(envelopeBoundTo(SPACE, "secrets/API_KEY"));
    expect(await readDelegatedSecret(served.node, delegation, "API_KEY")).toBe("secret-value");
    expect(served.decrypts()).toBe(1);
  });

  test.each([
    ["another name", envelopeBoundTo(SPACE, "secrets/OTHER_KEY")],
    ["another space", envelopeBoundTo(OTHER_SPACE, "secrets/API_KEY")],
  ])("refuse an envelope copied from %s before decrypting it", async (_label, envelope) => {
    const served = nodeServing(envelope);
    await expect(readDelegatedSecret(served.node, delegation, "API_KEY")).rejects.toThrow("not bound to this space and name");
    expect(served.decrypts()).toBe(0);
  });
});
