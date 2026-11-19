import { describe, expect, test } from "bun:test";
import { createHash, createHmac } from "node:crypto";

import { base64Encode, type InlineEncryptedEnvelope } from "../encryption";
import {
  checkVaultValue,
  createMemoryVaultVersionStore,
  signVaultValue,
  vaultVersionScope,
  type StoredVaultValue,
  type VaultWriterAuthority,
} from "./writerProof";

const SPACE = "tinycloud:pkh:eip155:1:0x0000000000000000000000000000000000000001:secrets";
const sha256 = (bytes: Uint8Array): Uint8Array => new Uint8Array(createHash("sha256").update(bytes).digest());

const AUTHORIZED_WRITER = "owner-writer";
const mac = (name: string, payload: Uint8Array): Uint8Array =>
  new Uint8Array(createHmac("sha256", name).update(payload).digest());

// An authority whose "delegations" are writer names and whose signatures are
// keyed MACs: only the authorized name can produce a signature that verifies.
function authority(options: { writer?: string; requireSigned?: boolean } = {}): VaultWriterAuthority {
  return {
    versions: createMemoryVaultVersionStore(),
    ...(options.requireSigned === undefined ? {} : { requireSigned: options.requireSigned }),
    async signer() {
      const name = options.writer;
      return name === undefined ? undefined : { delegation: name, sign: async (payload) => mac(name, payload) };
    },
    async verify(claim) {
      return claim.delegation === AUTHORIZED_WRITER &&
        Buffer.from(mac(claim.delegation, claim.payload)).equals(Buffer.from(claim.signature));
    },
  };
}

function envelope(ciphertext: string): InlineEncryptedEnvelope {
  return {
    type: "tinycloud.encryption.envelope/v1",
    networkId: "urn:tinycloud:encryption:did:key:z6MkOwner:default",
    alg: "x25519-aes256gcm/v1",
    keyVersion: 1,
    encryptedSymmetricKey: base64Encode(new Uint8Array(32).fill(1)),
    nonce: base64Encode(new Uint8Array(12).fill(2)),
    ciphertext: base64Encode(new TextEncoder().encode(ciphertext)),
  } as unknown as InlineEncryptedEnvelope;
}

async function signed(writers: VaultWriterAuthority, key: string, ciphertext: string, now: number) {
  const result = await signVaultValue(writers, sha256, SPACE, key, envelope(ciphertext), now);
  return result;
}

describe("vault writer proofs", () => {
  test("a value signed by an authorized writer is accepted as verified, with its proof removed", async () => {
    const writers = authority({ writer: "owner-writer" });
    const { value, accepted } = await signed(writers, "secrets/A", "one", 1_000);
    expect(value.writer?.version).toBe(1_000);

    const checked = await checkVaultValue(writers, sha256, SPACE, "secrets/A", value);
    expect(checked).toEqual({ ok: true, envelope: envelope("one"), verified: true, accepted: accepted! });
  });

  test("a forged proof, a swapped envelope, or a proof for another entry or space is refused as forged", async () => {
    const writers = authority({ writer: "owner-writer" });
    const { value } = await signed(writers, "secrets/A", "one", 1_000);
    const forger = authority({ writer: "someone-else" });
    const { value: forged } = await signed(forger, "secrets/A", "evil", 2_000);

    const cases: Array<[string, string, StoredVaultValue]> = [
      ["unauthorized writer", "secrets/A", forged],
      ["envelope swapped under a valid proof", "secrets/A", { ...envelope("evil"), writer: value.writer! }],
      ["version edited", "secrets/A", { ...value, writer: { ...value.writer!, version: 5_000 } }],
      ["proof moved to another entry", "secrets/B", value],
      ["undecodable signature", "secrets/A", { ...value, writer: { ...value.writer!, signature: "%%%" } }],
      ["malformed proof", "secrets/A", { ...value, writer: "owner-writer" as never }],
    ];
    for (const [label, key, stored] of cases) {
      expect({ label, checked: await checkVaultValue(writers, sha256, SPACE, key, stored) })
        .toEqual({ label, checked: { ok: false, refusal: "forged" } });
    }
    expect(await checkVaultValue(writers, sha256, SPACE.replace(":secrets", ":other"), "secrets/A", value))
      .toEqual({ ok: false, refusal: "forged" });
  });

  test("once a version is accepted, an older one is refused, and the same version may not change", async () => {
    const writers = authority({ writer: "owner-writer" });
    const older = await signed(writers, "secrets/A", "old", 1_000);
    const newer = await signed(writers, "secrets/A", "new", 2_000);
    await writers.versions.set(vaultVersionScope(SPACE, "secrets/A"), newer.accepted!);

    expect(await checkVaultValue(writers, sha256, SPACE, "secrets/A", older.value)).toEqual({ ok: false, refusal: "rollback" });
    expect((await checkVaultValue(writers, sha256, SPACE, "secrets/A", newer.value)).ok).toBe(true);

    const reissued = await signVaultValue(writers, sha256, SPACE, "secrets/A", envelope("other"), 2_000);
    // A writer never reuses an accepted version...
    expect(reissued.value.writer?.version).toBe(2_001);
    // ...so a different envelope signed at an accepted version cannot replace it.
    const sameVersion = await signVaultValue(authority({ writer: "owner-writer" }), sha256, SPACE, "secrets/A", envelope("other"), 2_000);
    expect(await checkVaultValue(writers, sha256, SPACE, "secrets/A", sameVersion.value)).toEqual({ ok: false, refusal: "forged" });
  });

  test("an unsigned value reads as unverified until that name has had a signed version", async () => {
    const writers = authority({ writer: "owner-writer" });
    expect(await checkVaultValue(writers, sha256, SPACE, "secrets/A", envelope("legacy")))
      .toEqual({ ok: true, envelope: envelope("legacy"), verified: false });

    const { accepted } = await signed(writers, "secrets/A", "signed", 1_000);
    await writers.versions.set(vaultVersionScope(SPACE, "secrets/A"), accepted!);
    expect(await checkVaultValue(writers, sha256, SPACE, "secrets/A", envelope("stripped")))
      .toEqual({ ok: false, refusal: "unsigned" });
    // The rule is per name: other entries keep reading their unsigned values.
    expect((await checkVaultValue(writers, sha256, SPACE, "secrets/B", envelope("legacy"))).ok).toBe(true);
  });

  test("strict mode refuses every unsigned value; a session without a writer stores the envelope unchanged", async () => {
    const strict = authority({ requireSigned: true });
    expect(await checkVaultValue(strict, sha256, SPACE, "secrets/A", envelope("legacy")))
      .toEqual({ ok: false, refusal: "unsigned" });
    expect(await signVaultValue(strict, sha256, SPACE, "secrets/A", envelope("plain"))).toEqual({ value: envelope("plain") });
  });
});
