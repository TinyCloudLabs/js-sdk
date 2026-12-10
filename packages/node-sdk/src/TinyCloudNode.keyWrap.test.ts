import { describe, expect, test } from "bun:test";
import { TinyCloudNode } from "./TinyCloudNode";
import { NodeWasmBindings } from "./NodeWasmBindings";
import { base64Decode } from "../../sdk-services/src/encryption/canonical";
import { decryptColumn, isKeyWrapV2, isKeyWrapV3, openKeyV2, sealKeyV2, type KeyWrapContext } from "../../sdk-services/src/encryption/keyWrap";
import type { EncryptionCrypto } from "@tinycloud/sdk-services";
import fixture from "../../sdk-services/src/encryption/fixtures/key-wrap-v2.json";
import { generateKeyPairSync, sign } from "node:crypto";
import { didKeyFromEd25519PublicKey } from "@tinycloud/share-envelope";
import { EncryptionService } from "../../sdk-services/src/encryption/EncryptionService";
import { canonicalSignedResponse } from "../../sdk-services/src/encryption/response";
import { base64Encode, canonicalHashHex, canonicalize, hexEncode, utf8Encode } from "../../sdk-services/src/encryption/canonical";
import { DEFAULT_ENCRYPTION_ALG, DECRYPT_RESULT_TYPE, type DecryptRequestBody, type DecryptResponseBody, type NetworkDescriptor } from "../../sdk-services/src/encryption/types";
import { KEY_WRAP_V2_ALG, readKeyWrapV2 } from "../../sdk-services/src/encryption/keyWrap";
import { NamedKeyClient } from "../../sdk-services/src/encryption/namedKeys";
import { encryptToNetwork as encryptLocally } from "../../sdk-services/src/encryption/envelope";
import { KEY_WRAP_V3_ALG, keyWrapV3KemPublicKey, openKeyV3, readKeyWrapV3, sealKeyV3 } from "../../sdk-services/src/encryption/keyWrapV3";
import { NETWORK_KEY_ATTESTATION_TYPE } from "../../sdk-services/src/encryption/keyAttestation";
import type { InlineEncryptedEnvelope } from "../../sdk-services/src/encryption/types";
import { createNamedKeyClient } from "./encryption-keys";

function adapter(strictEncryption = false): EncryptionCrypto {
  const node = new TinyCloudNode({ strictEncryption, wasmBindings: new NodeWasmBindings() });
  return Reflect.get(node, "createEncryptionCrypto").call(node);
}

describe("real node key wrapping", () => {
  test("v1 writer rerolls a reserved-prefix ephemeral public key", () => {
    const bindings = new NodeWasmBindings();
    const fromSeed = bindings.vault_x25519_from_seed;
    const receiver = fromSeed(new Uint8Array(32).fill(9));
    let attempts = 0;
    bindings.vault_x25519_from_seed = seed => {
      const pair = fromSeed(seed);
      if (attempts++ === 0) pair.publicKey.set(utf8Encode("TCW2"));
      return pair;
    };
    const node = new TinyCloudNode({ wasmBindings: bindings });
    const crypto: EncryptionCrypto = Reflect.get(node, "createEncryptionCrypto").call(node);
    const key = new Uint8Array(32).fill(42);
    const wrapped = crypto.sealToNetworkKey(receiver.publicKey, key);
    expect(attempts).toBe(2);
    expect(isKeyWrapV2(wrapped)).toBe(false);
    expect(crypto.openWithReceiverKey(receiver.privateKey, wrapped)).toEqual(key);
  });

  for (const requireKeyWrapV2 of [false, true]) {
    test(`Node forwards reader policy ${requireKeyWrapV2} independently of writer`, () => {
      const node = new TinyCloudNode({ host: "https://node.test", requireKeyWrapV2, wasmBindings: new NodeWasmBindings() });
      Reflect.set(node, "requireEncryptionSession", () => ({}));
      const service = Reflect.get(node, "createEncryptionService").call(node);
      expect(Reflect.get(service, "_config")).toMatchObject({ requireKeyWrapV2, keyWrapV2: false });
      const client = createNamedKeyClient(node);
      expect(Reflect.get(client, "config")).toMatchObject({ requireKeyWrapV2, keyWrapV2: false });
      expect(Reflect.get(createNamedKeyClient(node, { requireKeyWrapV2: !requireKeyWrapV2 }), "config"))
        .toMatchObject({ requireKeyWrapV2: !requireKeyWrapV2, keyWrapV2: false });
    });
  }

  test("opens the legacy fixture with encrypted framing", () => {
    const crypto = adapter();
    const vector = fixture.vectors.find(v => v.version === 1)!;
    expect(crypto.openWithReceiverKey(base64Decode(vector.recipientPrivateKey), base64Decode(vector.wrappedKey)))
      .toEqual(base64Decode(vector.plaintext));
  });

  test("v1 reader requires framing even when strict mode is off", () => {
    const crypto = adapter();
    const receiver = crypto.x25519FromSeed(new Uint8Array(32).fill(3));
    const ephemeral = crypto.x25519FromSeed(new Uint8Array(32).fill(4));
    const unframed = new Uint8Array(64);
    unframed.set(ephemeral.publicKey);
    expect(() => crypto.openWithReceiverKey(receiver.privateKey, unframed)).toThrow();
    expect(() => crypto.openWithReceiverKey(receiver.privateKey, new TextEncoder().encode("TCW2"))).toThrow();
  });

  test("default v1 and opt-in v2 adapters interoperate", () => {
    const crypto = adapter();
    const receiver = crypto.x25519FromSeed(new Uint8Array(32).fill(5));
    const key = new Uint8Array(32).fill(6);
    const context: KeyWrapContext = { purpose: "receiver-key", networkId: "", keyPath: "", keyVersion: 1, metadata: {} };
    const v1 = crypto.sealToNetworkKey(receiver.publicKey, key);
    expect(isKeyWrapV2(v1)).toBe(false);
    expect(crypto.openWithReceiverKey(receiver.privateKey, v1)).toEqual(key);
    const v2 = crypto.sealToNetworkKey(receiver.publicKey, key, { keyWrapV2: true, context });
    expect(openKeyV2(receiver.privateKey, v2, context)).toEqual(key);
    expect(crypto.openWithReceiverKey(receiver.privateKey, sealKeyV2(receiver.publicKey, key, context), context)).toEqual(key);
  });

  test("explicit stored column format preserves marker-prefixed plaintext", () => {
    const wasm = new NodeWasmBindings();
    const key = new Uint8Array(32).fill(9);
    for (const plain of [new Uint8Array([0, 2, 3]), new Uint8Array([1, 2, 3])]) {
      expect(decryptColumn((k, b) => wasm.vault_decrypt(k, b), key, plain, "legacy-plaintext")).toBe(plain);
      expect(() => decryptColumn((k, b) => wasm.vault_decrypt(k, b), key, plain, "legacy-plaintext", true)).toThrow();
      expect(() => decryptColumn((k, b) => wasm.vault_decrypt(k, b), key, plain, "encrypted")).toThrow();
      const encrypted = wasm.vault_encrypt(key, plain);
      const frame = new Uint8Array(1 + encrypted.length); frame[0] = 1; frame.set(encrypted, 1);
      expect(decryptColumn((k, b) => wasm.vault_decrypt(k, b), key, frame, "encrypted", true)).toEqual(plain);
    }
  });
});

// Writes are key wrap v3 only (TC-2518): every envelope this suite writes is v3, and the service always asks for a
// hybrid (v3) response. Envelopes wrapped as v1 or v2 are built by hand to show they still open, under each reader
// policy.
describe("service key wrap versions with real crypto", () => {
  const networkId = "urn:tinycloud:encryption:did:key:zTestOwner:default";
  const crypto = adapter();
  const network = crypto.x25519FromSeed(new Uint8Array(32).fill(13));
  const networkKemSeed = new Uint8Array(64).fill(14);
  const networkKemPublicKey = keyWrapV3KemPublicKey(networkKemSeed);
  const signer = generateKeyPairSync("ed25519");
  const signingPublic = signer.publicKey.export({ format: "jwk" });
  const nodeId = didKeyFromEd25519PublicKey(new Uint8Array(Buffer.from(signingPublic.x!, "base64url")));
  const metadata = { mediaType: "text/plain" };
  const plaintext = utf8Encode("real encryption service round trip");

  function attested(keyPath?: string) {
    const publicKemKeyHash = hexEncode(crypto.sha256(networkKemPublicKey));
    const unsigned = {
      type: NETWORK_KEY_ATTESTATION_TYPE, networkId, ...(keyPath === undefined ? {} : { keyPath }), keyVersion: 1,
      alg: KEY_WRAP_V3_ALG, publicEncryptionKeyHash: hexEncode(crypto.sha256(network.publicKey)), publicKemKeyHash, nodeId,
    };
    const nodeSignature = base64Encode(new Uint8Array(sign(null, Buffer.from(canonicalize(unsigned)), signer.privateKey)));
    return { publicKemKey: base64Encode(networkKemPublicKey), publicKemKeyHash, keyAttestation: { ...unsigned, nodeSignature } };
  }

  const descriptor: NetworkDescriptor = {
    networkId, ownerDid: "did:key:zTestOwner", name: "default", members: [{ nodeId, role: "primary" }],
    threshold: { n: 1, t: 1 }, state: "active", publicEncryptionKey: base64Encode(network.publicKey),
    alg: DEFAULT_ENCRYPTION_ALG, keyVersion: 1, keyBackend: "local-one-of-one", createdAt: "", updatedAt: "",
    ...attested(),
  };

  function networkContext(keyPath: string | undefined, contextMetadata: Record<string, string>): KeyWrapContext {
    return { purpose: "network-key", networkId, keyPath: keyPath ?? "", keyVersion: 1, metadata: contextMetadata };
  }

  function responseFor(body: DecryptRequestBody): DecryptResponseBody {
    const wrapped = base64Decode(body.encryptedSymmetricKey);
    const key = body.alg === KEY_WRAP_V3_ALG
      ? openKeyV3({ x25519PrivateKey: network.privateKey, kemSeed: networkKemSeed }, wrapped,
        networkContext(body.keyPath, readKeyWrapV3(wrapped).header.metadata))
      : body.alg === KEY_WRAP_V2_ALG
        ? openKeyV2(network.privateKey, wrapped, networkContext(body.keyPath, metadata))
        : crypto.openWithReceiverKey(network.privateKey, wrapped);
    expect(body.receiverKemPublicKey).toBeString();
    const receiverContext: KeyWrapContext = { purpose: "receiver-key", networkId, keyPath: body.keyPath ?? "", keyVersion: 1, metadata: {} };
    const wrappedKey = sealKeyV3({
      x25519PublicKey: base64Decode(body.receiverPublicKey), kemPublicKey: base64Decode(body.receiverKemPublicKey!),
    }, key, receiverContext);
    const result: DecryptResponseBody = {
      type: DECRYPT_RESULT_TYPE, targetNode: nodeId, networkId, invocationCid: "invocation-test",
      encryptedSymmetricKeyHash: body.encryptedSymmetricKeyHash, receiverPublicKeyHash: body.receiverPublicKeyHash,
      wrappedKey: base64Encode(wrappedKey), alg: KEY_WRAP_V3_ALG,
      receiverKemPublicKeyHash: canonicalHashHex(crypto.sha256, body.receiverKemPublicKey!), keyVersion: 1,
      requestHash: hexEncode(crypto.sha256(utf8Encode(`invocation-test${canonicalHashHex(crypto.sha256, { ...body })}`))),
      nodeId, nodeSignature: "",
    };
    result.nodeSignature = base64Encode(new Uint8Array(sign(null, Buffer.from(canonicalSignedResponse(result)), signer.privateKey)));
    return result;
  }

  function service(requireKeyWrapV2 = false) {
    return new EncryptionService({
      requireKeyWrapV2, crypto,
      node: { fetchByNetworkId: async () => descriptor },
      signer: { signDecryptInvocation: async input => ({
        authorization: "test-authorization", invocationCid: "invocation-test", canonicalBody: canonicalize({ ...input.body }),
      }) },
      transport: { postDecrypt: async ({ canonicalBody }) => responseFor(JSON.parse(canonicalBody)) },
    });
  }

  /** An envelope whose key is wrapped as v1 or v2, as earlier writers produced it. */
  function legacyEnvelope(version: 1 | 2, keyPath?: string): InlineEncryptedEnvelope {
    const { envelope, symmetricKey } = encryptLocally(crypto, {
      networkId, keyPath, plaintext, metadata,
      recipient: { x25519PublicKey: network.publicKey, kemPublicKey: networkKemPublicKey },
    });
    const wrapped = version === 2
      ? sealKeyV2(network.publicKey, symmetricKey, networkContext(keyPath, metadata))
      : crypto.sealToNetworkKey(network.publicKey, symmetricKey);
    const encryptedSymmetricKey = base64Encode(wrapped);
    return {
      ...envelope, alg: version === 2 ? KEY_WRAP_V2_ALG : DEFAULT_ENCRYPTION_ALG, encryptedSymmetricKey,
      encryptedSymmetricKeyHash: canonicalHashHex(crypto.sha256, encryptedSymmetricKey),
    };
  }

  for (const keyPath of [undefined, "share/test"]) {
    test(`writes v3 and round trips through a hybrid response, ${keyPath ?? "root"}`, async () => {
      const client = service();
      const encrypted = await client.encryptToNetwork(networkId, plaintext, { keyPath, metadata });
      expect(encrypted.ok).toBe(true);
      if (!encrypted.ok) throw encrypted.error;
      expect(encrypted.data.v).toBe(1);
      expect(encrypted.data.alg).toBe(KEY_WRAP_V3_ALG);
      expect(isKeyWrapV3(base64Decode(encrypted.data.encryptedSymmetricKey))).toBe(true);
      const result = await client.decryptEnvelope(encrypted.data, { proofs: ["test-proof"] });
      expect(result).toEqual({ ok: true, data: plaintext });
    });
  }

  for (const requireV2 of [false, true]) for (const version of [1, 2] as const) for (const keyPath of [undefined, "share/test"]) {
    test(`reader policy require=${requireV2} opens a v${version} envelope, ${keyPath ?? "root"}`, async () => {
      const reader = service(requireV2);
      const result = await reader.decryptEnvelope(legacyEnvelope(version, keyPath), { proofs: ["test-proof"] });
      if (requireV2 && version === 1) {
        expect(result.ok).toBe(false);
        if (!result.ok) expect(result.error.code).toBe("INVALID_ENVELOPE");
      } else expect(result).toEqual({ ok: true, data: plaintext });
    });
  }

  test("the keyWrapV2 option no longer changes the written format", async () => {
    const client = service();
    for (const keyWrapV2 of [undefined, false, true]) {
      const result = await client.encryptToNetwork(networkId, plaintext, keyWrapV2 === undefined ? {} : { keyWrapV2 });
      expect(result.ok && result.data.alg).toBe(KEY_WRAP_V3_ALG);
    }
  });

  test("refuses a network key without an attested ML-KEM-768 half", async () => {
    const { publicKemKey: _kem, publicKemKeyHash: _hash, keyAttestation: _attestation, ...classical } = descriptor;
    const client = new EncryptionService({
      crypto, node: { fetchByNetworkId: async () => classical as NetworkDescriptor },
      signer: { signDecryptInvocation: async () => { throw new Error("not reached"); } },
      transport: { postDecrypt: async () => { throw new Error("not reached"); } },
    });
    const result = await client.encryptToNetwork(networkId, plaintext);
    expect(result.ok).toBe(false);
  });

  test("checks inline metadata and capsule algorithm before transport", async () => {
    const client = service();
    const result = await client.encryptToNetwork(networkId, plaintext, { metadata });
    if (!result.ok) throw result.error;
    for (const changed of [
      { metadata: {} }, { keyVersion: 2 }, { keyPath: "share/other" }, { alg: DEFAULT_ENCRYPTION_ALG }, { alg: KEY_WRAP_V2_ALG },
    ]) {
      const decrypted = await client.decryptEnvelope({ ...result.data, ...changed }, { proofs: ["test-proof"] });
      expect(decrypted.ok).toBe(false);
      if (!decrypted.ok) expect(decrypted.error.code).toBe("INVALID_ENVELOPE");
    }
    expect(readKeyWrapV3(base64Decode(result.data.encryptedSymmetricKey)).header.metadata).toEqual(metadata);
  });

  test("named key client keeps its payload schema, writes v3 to the attested named key and opens v1/v2 envelopes", async () => {
    for (const requireV2 of [false, true]) {
      const path = "share/test";
      const client = new NamedKeyClient({
        host: "https://node.test", crypto, requireKeyWrapV2: requireV2, defaultNetworkId: () => networkId,
        signInvocation: async () => ({ authorization: "test", invocationCid: "invocation-test" }),
        fetch: (async (input, init) => {
          if (String(input).endsWith("/info")) return Response.json({ nodeId, features: ["encryption-named-keys-v1"] });
          if (String(input).endsWith("/invoke")) return Response.json(responseFor(JSON.parse(String(init?.body))));
          return Response.json({
            networkId, keyPath: path, alg: DEFAULT_ENCRYPTION_ALG, keyVersion: 1,
            publicEncryptionKey: base64Encode(network.publicKey), ...attested(path),
          });
        }) as typeof fetch,
      });
      const envelope = await client.encrypt(path, plaintext, { metadata });
      expect(envelope.v).toBe(2);
      expect(envelope.alg).toBe(KEY_WRAP_V3_ALG);
      expect(await client.decrypt(envelope)).toEqual(plaintext);
      await expect(client.decrypt({ ...envelope, metadata: {} })).rejects.toMatchObject({ code: "INVALID_ENVELOPE" });
    }
  });

  for (const requireV2 of [false, true]) for (const version of [1, 2, 3] as const) {
    test(`named root reader policy require=${requireV2}, wrap v${version}`, async () => {
      let envelope: InlineEncryptedEnvelope;
      if (version === 3) {
        const encrypted = await service().encryptToNetwork(networkId, plaintext, { metadata });
        if (!encrypted.ok) throw encrypted.error;
        envelope = encrypted.data;
      } else envelope = legacyEnvelope(version);
      const client = new NamedKeyClient({
        host: "https://node.test", crypto, requireKeyWrapV2: requireV2,
        defaultNetworkId: () => networkId, fetch: globalThis.fetch,
        signInvocation: async () => { throw new Error("root path must use decryptRoot"); },
        decryptRoot: root => service().decryptEnvelope(root, { proofs: ["test-proof"] }),
      });
      if (requireV2 && version === 1) {
        await expect(client.decrypt(envelope)).rejects.toMatchObject({ code: "INVALID_ENVELOPE" });
      } else {
        expect(await client.decrypt(envelope)).toEqual(plaintext);
      }
    });
  }
});
