import { describe, expect, test } from "bun:test";

import { ServiceContext } from "../context";
import { base64Encode, utf8Encode } from "../encryption";
import { KVService } from "../kv/KVService";
import { DataVaultService } from "../vault/DataVaultService";
import { SecretsService } from "./SecretsService";

// TC-3370: a secret is read only from an envelope bound to its own space and
// name, so a stored envelope copied to another name or space is refused.
const SPACE = "tinycloud:pkh:eip155:1:0x00000000000000000000000000000000000000aa:secrets";
const OTHER_SPACE = "tinycloud:pkh:eip155:1:0x00000000000000000000000000000000000000bb:secrets";
const PAYLOAD = { value: "secret-value", createdAt: "2026-11-19T00:00:00.000Z", updatedAt: "2026-11-19T00:00:00.000Z" };

const envelopeBoundTo = (space: string, key: string) => JSON.stringify({
  v: 1,
  networkId: "urn:tinycloud:encryption:did:key:z6MkOwner:default",
  alg: "x25519-aes256gcm/v1",
  keyVersion: 1,
  encryptedSymmetricKey: "wrapped",
  encryptedSymmetricKeyHash: "0123456789abcdef0123",
  ciphertext: "ciphertext",
  aad: base64Encode(utf8Encode(`tinycloud.vault:${space}:${key}`)),
});

function secretsReading(stored: string) {
  let decrypts = 0;
  const context = new ServiceContext({
    hosts: ["https://tinycloud.test"],
    invoke: () => ({ Authorization: "test-authorization" }),
    fetch: (async () => new Response(stored, { status: 200 })) as never,
  });
  context.setSession({
    delegationHeader: { Authorization: "test-authorization" },
    delegationCid: "bafy-delegation",
    spaceId: SPACE,
    verificationMethod: "did:key:z6MkSession",
    jwk: {},
  });
  const kv = new KVService();
  kv.initialize(context);
  const vault = new DataVaultService({
    spaceId: SPACE,
    crypto: {} as never,
    encryption: {
      networkId: "urn:tinycloud:encryption:did:key:z6MkOwner:default",
      service: {
        decryptEnvelope: async () => {
          decrypts++;
          return { ok: true, data: utf8Encode(JSON.stringify(PAYLOAD)) };
        },
      } as never,
      decryptCapabilityProof: { proofs: ["bafy-delegation"] },
    },
    tc: { kv, hosts: ["https://tinycloud.test"] },
  } as never);
  vault.initialize(context);
  return { secrets: new SecretsService(vault), decrypts: () => decrypts };
}

describe("secret reads", () => {
  test("read a value stored for this space and name", async () => {
    const reader = secretsReading(envelopeBoundTo(SPACE, "secrets/API_KEY"));
    expect(await reader.secrets.get("API_KEY")).toEqual({ ok: true, data: "secret-value" });
    expect(reader.decrypts()).toBe(1);
  });

  test.each([
    ["another name", envelopeBoundTo(SPACE, "secrets/OTHER_KEY")],
    ["another scope of the same name", envelopeBoundTo(SPACE, "secrets/scoped/app/API_KEY")],
    ["another space", envelopeBoundTo(OTHER_SPACE, "secrets/API_KEY")],
  ])("refuse an envelope copied from %s before decrypting it", async (_label, stored) => {
    const reader = secretsReading(stored);
    const result = await reader.secrets.get("API_KEY");
    expect(!result.ok && result.error.code).toBe("AAD_MISMATCH");
    expect(reader.decrypts()).toBe(0);
  });
});
