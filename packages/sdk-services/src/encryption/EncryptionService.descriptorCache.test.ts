/**
 * TC-1441: decrypt can reuse active network descriptors. Encrypt shares
 * pending discovery but cannot reuse a settled descriptor.
 */
import { describe, expect, test } from "bun:test";

import { vaultDecrypt, vaultEncrypt } from "../vault/vaultFunctions";
import { aeadDecrypt, aeadEncrypt } from "./aead";
import {
  base64Decode,
  base64Encode,
  canonicalHashHex,
  canonicalize,
  hexEncode,
  utf8Encode,
} from "./canonical";
import {
  DEFAULT_NETWORK_DESCRIPTOR_CACHE_TTL_MS,
  DecryptTransportResponseError,
  EncryptionService,
  type EncryptionServiceConfig,
} from "./EncryptionService";
import {
  DECRYPT_RESULT_TYPE,
  type DecryptRequestBody,
  type DecryptResponseBody,
  type EncryptionCrypto,
  type InlineEncryptedEnvelope,
  type NetworkDescriptor,
} from "./types";
import { encryptToNetwork } from "./envelope";
import { makeHybridTestKey, openEnvelopeKeyV3, wrapForHybridReceiver } from "./test-support/hybridKey";

const NETWORK_ID = "urn:tinycloud:encryption:did:key:z6MkPrincipal:default";
const OTHER_NETWORK_ID = "urn:tinycloud:encryption:did:key:z6MkPrincipal:other";
const TARGET_NODE = "did:key:z6MkNode";

function xor(key: Uint8Array, data: Uint8Array): Uint8Array {
  return data.map((byte, index) => byte ^ key[index % key.length]!);
}

function sha256(data: Uint8Array): Uint8Array {
  const out = new Uint8Array(32);
  let h = 0x811c9dc5;
  for (let i = 0; i < data.length; i++) h = Math.imul(h ^ data[i]!, 0x01000193) >>> 0;
  for (let i = 0; i < 32; i++) {
    h = Math.imul(h ^ i, 0x01000193) >>> 0;
    out[i] = h & 0xff;
  }
  return out;
}

function makeCrypto(): EncryptionCrypto {
  let seed = 1;
  return {
    sha256,
    randomBytes: (length) => {
      const out = new Uint8Array(length);
      for (let i = 0; i < length; i++) {
        seed = (Math.imul(seed, 1664525) + 1013904223) >>> 0;
        out[i] = seed >>> 24;
      }
      return out;
    },
    x25519FromSeed: (bytes) => ({ publicKey: bytes, privateKey: bytes }),
    x25519Dh: (a, b) => sha256(xor(a, b)),
    authEncrypt: (key, plaintext) => xor(key, plaintext),
    authDecrypt: (key, ciphertext) => xor(key, ciphertext),
    sealToNetworkKey: (pub, sym) => xor(pub, sym),
    openWithReceiverKey: (priv, wrapped) => xor(priv, wrapped),
    verifyNodeSignature: () => true,
  };
}

const NETWORK_KEY = makeHybridTestKey({ sha256, networkId: NETWORK_ID, nodeId: TARGET_NODE, fill: 7 });

function descriptor(over: Partial<NetworkDescriptor> = {}): NetworkDescriptor {
  const networkId = over.networkId ?? NETWORK_ID;
  const keyVersion = over.keyVersion ?? 1;
  const key = makeHybridTestKey({ sha256, networkId, keyVersion, nodeId: TARGET_NODE, fill: 7 });
  return {
    networkId: NETWORK_ID,
    ownerDid: "did:key:z6MkPrincipal",
    name: "default",
    members: [{ nodeId: TARGET_NODE, role: "primary" }],
    threshold: { n: 1, t: 1 },
    state: "active",
    ...key.fields,
    alg: "x25519-aes256gcm/v1",
    keyVersion: 1,
    keyBackend: "local-one-of-one",
    createdAt: "2026-12-01T00:00:00.000Z",
    updatedAt: "2026-12-01T00:00:00.000Z",
    ...over,
  };
}

function validResponse(crypto: EncryptionCrypto, canonicalBody: string): DecryptResponseBody {
  const request = JSON.parse(canonicalBody) as DecryptRequestBody;
  const symmetricKey = openEnvelopeKeyV3(NETWORK_KEY, request.encryptedSymmetricKey);
  const invocationCid = "bafy-descriptor-cache";
  const requestBodyHash = canonicalHashHex(crypto.sha256, request as never);
  return {
    type: DECRYPT_RESULT_TYPE,
    targetNode: request.targetNode,
    networkId: request.networkId,
    invocationCid,
    encryptedSymmetricKeyHash: request.encryptedSymmetricKeyHash,
    receiverPublicKeyHash: request.receiverPublicKeyHash,
    ...wrapForHybridReceiver(crypto.sha256, request, symmetricKey),
    keyVersion: request.keyVersion,
    requestHash: hexEncode(crypto.sha256(utf8Encode(`${invocationCid}${requestBodyHash}`))),
    nodeId: TARGET_NODE,
    nodeSignature: base64Encode(new Uint8Array(64)),
  };
}

function harness(over: Partial<EncryptionServiceConfig> = {}) {
  const crypto = makeCrypto();
  let clock = 5_000_000;
  const state = {
    discoveries: [] as string[],
    next: (networkId: string): Promise<NetworkDescriptor | null> =>
      Promise.resolve(descriptor({ networkId, name: networkId.split(":").at(-1)! })),
    post: (canonicalBody: string): Promise<DecryptResponseBody> =>
      Promise.resolve(validResponse(crypto, canonicalBody)),
  };
  const service = new EncryptionService({
    crypto,
    signer: {
      signDecryptInvocation: async (input) => ({
        authorization: "authorization",
        invocationCid: "bafy-descriptor-cache",
        canonicalBody: canonicalize(input.body as never),
      }),
    },
    transport: { postDecrypt: ({ canonicalBody }) => state.post(canonicalBody) },
    node: {
      fetchByNetworkId: (networkId) => {
        state.discoveries.push(networkId);
        return state.next(networkId);
      },
    },
    now: () => clock,
    ...over,
  });
  return { service, state, advance: (ms: number) => { clock += ms; } };
}

const plaintext = utf8Encode("hello");

async function encrypt(service: EncryptionService, networkId = NETWORK_ID): Promise<InlineEncryptedEnvelope> {
  const result = await service.encryptToNetwork(networkId, plaintext);
  if (!result.ok) throw new Error(`encrypt failed: ${result.error.code}`);
  return result.data;
}

test("the next network encrypt uses a rotated descriptor without waiting for decryption's TTL", async () => {
  const h = harness();
  expect((await encrypt(h.service)).keyVersion).toBe(1);
  h.state.next = async (networkId) => descriptor({ networkId, keyVersion: 2 });

  expect((await encrypt(h.service)).keyVersion).toBe(2);
});

describe("EncryptionService descriptor cache", () => {
  test("defaults to five minutes", () => {
    expect(DEFAULT_NETWORK_DESCRIPTOR_CACHE_TTL_MS).toBe(300_000);
  });

  test("decrypt reuses a discovered descriptor but encrypt reads again", async () => {
    const h = harness();
    const envelope = await encrypt(h.service);
    for (let i = 0; i < 2; i++) {
      expect(await h.service.decryptEnvelope(envelope, { proofs: [] })).toEqual({ ok: true, data: plaintext });
    }
    expect(h.state.discoveries).toEqual([NETWORK_ID]);
    await encrypt(h.service);
    expect(h.state.discoveries).toEqual([NETWORK_ID, NETWORK_ID]);
  });

  test("the public discoverNetwork is never served from the cache", async () => {
    const h = harness();
    await encrypt(h.service);
    await h.service.discoverNetwork(NETWORK_ID);
    await h.service.discoverNetwork(NETWORK_ID);
    expect(h.state.discoveries).toHaveLength(3);
  });

  test("entries are separate per network", async () => {
    const h = harness();
    const first = await encrypt(h.service);
    const other = await encrypt(h.service, OTHER_NETWORK_ID);
    for (const envelope of [first, other, first, other]) {
      expect(await h.service.decryptEnvelope(envelope, { proofs: [] })).toEqual({ ok: true, data: plaintext });
    }
    expect(h.state.discoveries).toEqual([NETWORK_ID, OTHER_NETWORK_ID]);
  });

  test("re-reads after the TTL and not before", async () => {
    const h = harness();
    const envelope = await encrypt(h.service);
    h.advance(DEFAULT_NETWORK_DESCRIPTOR_CACHE_TTL_MS - 1);
    expect((await h.service.decryptEnvelope(envelope, { proofs: [] })).ok).toBe(true);
    expect(h.state.discoveries).toHaveLength(1);
    h.advance(1);
    expect((await h.service.decryptEnvelope(envelope, { proofs: [] })).ok).toBe(true);
    expect(h.state.discoveries).toHaveLength(2);
  });

  test("a TTL of 0 disables the cache", async () => {
    const h = harness({ descriptorCacheTtlMs: 0 });
    const envelope = await encrypt(h.service);
    expect((await h.service.decryptEnvelope(envelope, { proofs: [] })).ok).toBe(true);
    expect((await h.service.decryptEnvelope(envelope, { proofs: [] })).ok).toBe(true);
    expect(h.state.discoveries).toHaveLength(3);
  });

  test("concurrent calls share one in-flight discovery", async () => {
    const h = harness();
    let release!: () => void;
    const gate = new Promise<void>((resolve) => { release = resolve; });
    h.state.next = async (networkId) => {
      await gate;
      return descriptor({ networkId });
    };
    const pending = Promise.all(Array.from({ length: 6 }, () => encrypt(h.service)));
    release();
    expect(await pending).toHaveLength(6);
    expect(h.state.discoveries).toHaveLength(1);
  });

  test("a failed discovery is shared by its waiters and not cached", async () => {
    const h = harness();
    h.state.next = async () => null;
    const results = await Promise.all([
      h.service.encryptToNetwork(NETWORK_ID, plaintext),
      h.service.encryptToNetwork(NETWORK_ID, plaintext),
    ]);
    expect(results.every((r) => !r.ok)).toBe(true);
    expect(h.state.discoveries).toHaveLength(1);
    h.state.next = async (networkId) => descriptor({ networkId });
    await encrypt(h.service);
    expect(h.state.discoveries).toHaveLength(2);
  });

  test.each(["rotating", "pending", "revoked"] as const)("a %s descriptor is not cached", async (state) => {
    const h = harness();
    const envelope = await encrypt(h.service);
    h.service.clearDescriptorCache();
    h.state.next = async (networkId) => descriptor({ networkId, state });
    for (let i = 0; i < 2; i++) {
      expect((await h.service.decryptEnvelope(envelope, { proofs: [] })).ok).toBe(state === "rotating");
    }
    expect(h.state.discoveries).toHaveLength(3);
  });

  test("clearDescriptorCache drops every entry", async () => {
    const h = harness();
    const envelope = await encrypt(h.service);
    h.service.clearDescriptorCache();
    expect((await h.service.decryptEnvelope(envelope, { proofs: [] })).ok).toBe(true);
    expect(h.state.discoveries).toHaveLength(2);
  });

  test.each([
    ["a transport failure", () => Promise.reject(new Error("offline"))],
    ["a 404", () => Promise.reject(new DecryptTransportResponseError(404))],
    ["a 403", () => Promise.reject(new DecryptTransportResponseError(403))],
    ["a malformed response", () => Promise.resolve({} as DecryptResponseBody)],
  ] as const)("a decrypt failure from %s drops the network's entry", async (_name, post) => {
    const h = harness();
    const envelope = await encrypt(h.service);
    const other = await encrypt(h.service, OTHER_NETWORK_ID);
    const normalPost = h.state.post;
    h.state.post = post;
    const failed = await h.service.decryptEnvelope(envelope, { proofs: [] });
    expect(failed.ok).toBe(false);
    h.state.post = normalPost;
    expect((await h.service.decryptEnvelope(envelope, { proofs: [] })).ok).toBe(true);
    expect((await h.service.decryptEnvelope(other, { proofs: [] })).ok).toBe(true);
    expect(h.state.discoveries).toEqual([NETWORK_ID, OTHER_NETWORK_ID, NETWORK_ID]);
  });

  test("a registry destination mismatch on decrypt drops the entry", async () => {
    let destination = TARGET_NODE;
    const h = harness({ resolveTargetNode: async () => destination });
    const envelope = await encrypt(h.service);
    destination = "did:key:z6MkMovedNode";
    const failed = await h.service.decryptEnvelope(envelope, { proofs: [] });
    expect(failed).toMatchObject({ ok: false, error: { code: "INVALID_INPUT" } });
    destination = TARGET_NODE;
    expect(h.state.discoveries).toHaveLength(1);
    expect((await h.service.decryptEnvelope(envelope, { proofs: [] })).ok).toBe(true);
    expect(h.state.discoveries).toHaveLength(2);
  });

  test("an envelope under a newer key version re-reads the descriptor", async () => {
    const h = harness();
    const envelope = await encrypt(h.service);
    h.state.next = async (networkId) => descriptor({ networkId, keyVersion: 2 });
    // The wrap binds its key version, so the newer envelope is sealed under version 2.
    const rotated = encryptToNetwork(makeCrypto(), {
      networkId: envelope.networkId,
      recipient: { x25519PublicKey: NETWORK_KEY.publicKey, kemPublicKey: NETWORK_KEY.kemPublicKey },
      keyVersion: 2,
      plaintext: utf8Encode("rotated"),
    }).envelope;
    expect((await h.service.decryptEnvelope(rotated, { proofs: [] })).ok).toBe(true);
    expect(h.state.discoveries).toHaveLength(2);
    // Decrypt can reuse the new descriptor; no settled read is reusable for encrypt.
    expect((await h.service.decryptEnvelope(rotated, { proofs: [] })).ok).toBe(true);
    expect(h.state.discoveries).toHaveLength(2);
  });

  test("a caller-supplied descriptor skips discovery and the cache", async () => {
    const h = harness();
    const envelope = await encrypt(h.service);
    const result = await h.service.decryptEnvelope(envelope, { proofs: [] }, { descriptor: descriptor() });
    expect(result.ok).toBe(true);
    expect(h.state.discoveries).toHaveLength(1);
  });

  test("an inactive service graph still refuses a cached call", async () => {
    let active = true;
    const h = harness({ assertActive: () => { if (!active) throw new Error("retired"); } });
    const envelope = await encrypt(h.service);
    active = false;
    const result = await h.service.decryptEnvelope(envelope, { proofs: [] });
    expect(result.ok).toBe(false);
    expect(h.state.discoveries).toHaveLength(1);
  });
});

describe("encryptDescriptorCacheTtlMs: reusing a network descriptor", () => {
  test("a run of encrypts discovers the network once, until the time is up", async () => {
    const h = harness({ encryptDescriptorCacheTtlMs: 10_000 });
    for (let i = 0; i < 20; i++) await encrypt(h.service);
    h.advance(9_999);
    await encrypt(h.service);
    expect(h.state.discoveries).toHaveLength(1);
    h.advance(1);
    await encrypt(h.service);
    expect(h.state.discoveries).toHaveLength(2);
  });

  test("lasts at most one minute", async () => {
    const h = harness({ encryptDescriptorCacheTtlMs: Infinity });
    await encrypt(h.service);
    h.advance(60_000);
    await encrypt(h.service);
    expect(h.state.discoveries).toHaveLength(2);
  });

  test("a failed call or clearDescriptorCache discovers it again", async () => {
    const h = harness({ encryptDescriptorCacheTtlMs: 10_000 });
    const envelope = await encrypt(h.service);
    const normalPost = h.state.post;
    h.state.post = () => Promise.reject(new DecryptTransportResponseError(403));
    expect((await h.service.decryptEnvelope(envelope, { proofs: [] })).ok).toBe(false);
    h.state.post = normalPost;
    await encrypt(h.service);
    expect(h.state.discoveries).toHaveLength(2);
    h.service.clearDescriptorCache();
    await encrypt(h.service);
    expect(h.state.discoveries).toHaveLength(3);
  });
});

test("an envelope's aad is authenticated", async () => {
  const h = harness({
    crypto: { ...makeCrypto(), authEncrypt: vaultEncrypt, authDecrypt: vaultDecrypt, authEncryptAsync: aeadEncrypt, authDecryptAsync: aeadDecrypt },
  });
  const sealed = await h.service.encryptToNetwork(NETWORK_ID, plaintext, { aad: utf8Encode("space:key") });
  if (!sealed.ok) throw new Error(sealed.error.code);
  expect(await h.service.decryptEnvelope(sealed.data, { proofs: [] })).toEqual({ ok: true, data: plaintext });
  const changed = { ...sealed.data, aad: base64Encode(utf8Encode("space:other")) };
  expect(await h.service.decryptEnvelope(changed, { proofs: [] })).toMatchObject({ ok: false, error: { code: "INVALID_RESPONSE" } });
});
