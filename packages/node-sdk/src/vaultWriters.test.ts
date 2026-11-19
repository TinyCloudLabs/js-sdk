import { describe, expect, test } from "bun:test";
import { createPrivateKey, sign as signEd25519 } from "node:crypto";

import { createMemoryVaultVersionStore, type InlineEncryptedEnvelope, type ServiceSession, type VaultWriteClaim } from "@tinycloud/sdk-services";
// Writers that store values themselves sign through the vault internals.
import { signVaultValue } from "../../sdk-services/src/vault/writerProof";

import { NodeWasmBindings } from "./NodeWasmBindings";
import { PrivateKeySigner } from "./signers/PrivateKeySigner";
import { TinyCloudNode } from "./TinyCloudNode";
import { createVaultWriterAuthority } from "./vaultWriters";

// TC-3370: a vault writer is a session key the space owner delegated to
// directly; readers check the real owner-signed SIWE and the key's signature.
const OWNER_KEY = "1".padStart(64, "0");
const OTHER_KEY = "2".padStart(64, "0");
const HOST = "http://127.0.0.1:9";
const wasm = new NodeWasmBindings();
const PAYLOAD = new TextEncoder().encode("vault write proof payload");

interface Writer {
  readonly session: ServiceSession;
  readonly expiresAt: number;
}

/** A real SIWE session signed by `privateKey` for the owner's secrets space, granting `actions` over `vault/secrets/`. */
async function writerSession(privateKey: string, ownerAddress: string, actions: string[]): Promise<Writer> {
  const signer = new PrivateKeySigner(privateKey, 1);
  const node = new TinyCloudNode({ host: HOST, tinycloudRegistryUrl: HOST, signer, wasmBindings: wasm });
  // Private session key, read the same way as the hermetic node fixture.
  const jwk = (node as unknown as { sessionKeyJwk: object }).sessionKeyJwk;
  const spaceId = wasm.makeSpaceId(ownerAddress, 1, "secrets");
  const issuedAt = new Date();
  const expiresAt = issuedAt.getTime() + 60 * 60_000;
  const prepared = wasm.prepareSession({
    abilities: { kv: { "vault/secrets/": actions } },
    address: wasm.ensureEip55(await signer.getAddress()),
    chainId: 1,
    domain: "127.0.0.1",
    issuedAt: issuedAt.toISOString(),
    expirationTime: new Date(expiresAt).toISOString(),
    spaceId,
    jwk,
  });
  const session = wasm.completeSessionSetup({ ...prepared, signature: await signer.signMessage(prepared.siwe) });
  return {
    expiresAt,
    session: {
      delegationHeader: session.delegationHeader,
      delegationCid: session.delegationCid,
      spaceId,
      verificationMethod: node.sessionDid,
      jwk,
    } as ServiceSession,
  };
}

async function signWithJwk(bytes: Uint8Array, jwk: object): Promise<Uint8Array> {
  return new Uint8Array(signEd25519(null, bytes, createPrivateKey({ key: jwk as never, format: "jwk" })));
}

function authorityFor(writer: Writer | undefined) {
  return createVaultWriterAuthority({
    session: () => writer?.session,
    sign: signWithJwk,
    versions: createMemoryVaultVersionStore(),
  });
}

async function claimBy(writer: Writer, overrides: Partial<VaultWriteClaim> = {}): Promise<VaultWriteClaim> {
  return {
    spaceId: writer.session.spaceId,
    key: "secrets/A",
    version: Date.now(),
    payload: PAYLOAD,
    delegation: writer.session.delegationHeader.Authorization,
    signature: await signWithJwk(PAYLOAD, writer.session.jwk),
    ...overrides,
  };
}

describe("vault writer authority", async () => {
  const ownerAddress = await new PrivateKeySigner(OWNER_KEY, 1).getAddress();
  const owner = await writerSession(OWNER_KEY, ownerAddress, ["tinycloud.kv/put", "tinycloud.kv/get"]);
  const reader = authorityFor(undefined);

  test("the owner's directly delegated session signs, and a reader verifies it", async () => {
    const signer = await authorityFor(owner).signer(owner.session.spaceId, "secrets/A");
    expect(signer?.delegation).toBe(owner.session.delegationHeader.Authorization);
    const signature = await signer!.sign(PAYLOAD);
    expect(await reader.verify(await claimBy(owner, { signature }))).toBe(true);
  });

  test("a session whose grant the space owner did not sign, or that lacks put, neither signs nor verifies", async () => {
    const other = await writerSession(OTHER_KEY, ownerAddress, ["tinycloud.kv/put"]);
    const readOnly = await writerSession(OWNER_KEY, ownerAddress, ["tinycloud.kv/get"]);
    for (const writer of [other, readOnly]) {
      expect(await authorityFor(writer).signer(writer.session.spaceId, "secrets/A")).toBeUndefined();
      // Its real grant and a real signature by its own key are still refused.
      expect(await reader.verify(await claimBy(writer))).toBe(false);
    }
  });

  test("an owner proof is refused for other bytes, another key, an entry outside the grant, or a time outside it", async () => {
    const wrongKey = await writerSession(OTHER_KEY, ownerAddress, ["tinycloud.kv/put"]);
    const cases: Array<[string, Partial<VaultWriteClaim>]> = [
      ["other bytes", { payload: new TextEncoder().encode("something else") }],
      ["signed by another key", { signature: await signWithJwk(PAYLOAD, wrongKey.session.jwk) }],
      ["entry outside the grant", { key: "keys/A" }],
      ["another space", { spaceId: owner.session.spaceId.replace(/:secrets$/, ":other") }],
      ["dated after the grant expired", { version: owner.expiresAt + 60_000 }],
      ["unreadable delegation", { delegation: "Bearer not-a-grant" }],
    ];
    for (const [label, overrides] of cases) {
      expect({ label, verified: await reader.verify(await claimBy(owner, overrides)) }).toEqual({ label, verified: false });
    }
  });
});

describe("readers that fetch a vault value themselves", async () => {
  const ownerAddress = await new PrivateKeySigner(OWNER_KEY, 1).getAddress();
  const owner = await writerSession(OWNER_KEY, ownerAddress, ["tinycloud.kv/put", "tinycloud.kv/get"]);
  const spaceId = owner.session.spaceId;
  const sha256 = (bytes: Uint8Array) => wasm.vault_sha256(bytes);
  const envelope = (ciphertext: string): InlineEncryptedEnvelope => ({
    v: 1, networkId: `urn:tinycloud:encryption:did:pkh:eip155:1:${ownerAddress}:default`, alg: "x25519-aes256gcm/v1",
    keyVersion: 1, encryptedSymmetricKey: "wrapped", encryptedSymmetricKeyHash: "hash", ciphertext,
  }) as InlineEncryptedEnvelope;
  const signed = async (ciphertext: string, at: number) =>
    (await signVaultValue(authorityFor(owner), sha256, spaceId, "secrets/A", envelope(ciphertext), at)).value;
  const reader = () => new TinyCloudNode({ host: HOST, tinycloudRegistryUrl: HOST, signer: new PrivateKeySigner(OTHER_KEY, 1), wasmBindings: wasm });

  test("an unsigned value with no signed version seen opens and is flagged unverified", async () => {
    const opened: string[] = [];
    const result = await reader().openVaultValue(spaceId, "secrets/A", envelope("plain"), async (value) => {
      opened.push(value.ciphertext);
      return "value";
    });
    expect(result).toEqual({ ok: true, value: "value", unverified: true });
    expect(opened).toEqual(["plain"]);
  });

  test("after a signed version is accepted, an unsigned value and an older signed version are refused before decryption", async () => {
    const now = Date.now();
    const older = await signed("older", now);
    const newer = await signed("newer", now + 1_000);
    const node = reader();
    const opened: string[] = [];
    const open = async (value: InlineEncryptedEnvelope) => {
      opened.push(value.ciphertext);
      return value.ciphertext;
    };
    // The owner address may be spelled in another case by the reader.
    expect(await node.openVaultValue(spaceId.toLowerCase(), "secrets/A", newer, open)).toEqual({ ok: true, value: "newer" });
    expect(await node.openVaultValue(spaceId, "secrets/A", envelope("plain"), open)).toEqual({ ok: false, refusal: "unsigned" });
    expect(await node.openVaultValue(spaceId, "secrets/A", older, open)).toEqual({ ok: false, refusal: "rollback" });
    expect(await node.openVaultValue(spaceId, "secrets/A", { ...newer, ciphertext: "swapped" }, open)).toEqual({ ok: false, refusal: "forged" });
    expect(opened).toEqual(["newer"]);
  });
});
