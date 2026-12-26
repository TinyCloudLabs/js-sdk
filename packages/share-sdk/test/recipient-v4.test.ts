import { describe, expect, test } from "bun:test";
import { ed25519 } from "@noble/curves/ed25519";
import { sha256 } from "@noble/hashes/sha256";
import {
  canonicalize,
  didKeyFromEd25519PublicKey,
  signCompactUcanAuthorization,
  toBase64Url,
  type ShareEnvelopeV3,
  verifyCompactUcanAuthorization,
} from "@tinycloud/share-envelope";
import { ShareRecipientClient } from "../src/recipient.js";

/** RFC 3339 at whole seconds, as envelopes carry their expiry. */
function wholeSeconds(seconds: number): string {
  return new Date(seconds * 1000).toISOString().replace(".000Z", "Z");
}

async function aesEncrypt(key: Uint8Array, plaintext: Uint8Array, aad?: Uint8Array): Promise<Uint8Array> {
  const nonce = crypto.getRandomValues(new Uint8Array(12));
  const cryptoKey = await crypto.subtle.importKey("raw", key as BufferSource, "AES-GCM", false, ["encrypt"]);
  const encrypted = new Uint8Array(await crypto.subtle.encrypt({ name: "AES-GCM", iv: nonce, ...(aad === undefined ? {} : { additionalData: aad as BufferSource }) }, cryptoKey, plaintext as BufferSource));
  return Uint8Array.from([...nonce, ...encrypted]);
}

/** Sign a compact UCAN of any lifetime; the library signer stops at 60 seconds. */
function signLongLived(key: Uint8Array, payload: Record<string, unknown>) {
  const encode = (value: unknown) => toBase64Url(new TextEncoder().encode(canonicalize(value)));
  const header = encode({ alg: "EdDSA", jwk: { alg: "EdDSA", crv: "Ed25519", kty: "OKP", x: toBase64Url(ed25519.getPublicKey(key)) }, typ: "JWT", ucv: "0.10.0" });
  const body = encode(payload);
  return verifyCompactUcanAuthorization(`${header}.${body}.${toBase64Url(ed25519.sign(new TextEncoder().encode(`${header}.${body}`), key))}`);
}

function policySessionFacts(input: {
  policyCid: string;
  policyRoot: string;
  enforcementRoot: string;
  enforcerDid: string;
  nodeAudience: string;
  recipientDid: string;
  overrides?: Record<string, unknown>;
}) {
  return {
    profile: "policy-session-ucan/v1",
    ownerDid: "did:key:z6MkOwner",
    policyId: "pol_tc500",
    policyDigestHex: "0".repeat(64),
    policyCid: input.policyCid,
    policyDelegationCid: input.policyRoot,
    enforcementDelegationCid: input.enforcementRoot,
    contentSourceDigestHex: "1".repeat(64),
    capabilityCeilingHashHex: "2".repeat(64),
    nativeProjectionHashHex: "3".repeat(64),
    enforcerDid: input.enforcerDid,
    nodeAudience: input.nodeAudience,
    recipientDid: input.recipientDid,
    challengeId: "challenge-500",
    claimDigestHex: "4".repeat(64),
    claimJti: "claim-jti-500",
    vpDigestHex: "5".repeat(64),
    credentialEvidenceDigestHex: "6".repeat(64),
    decisionContextDigestHex: "7".repeat(64),
    issuanceAuditDigestHex: "8".repeat(64),
    remainingRedelegationDepth: 8,
    credentialIdAuditDigestHex: "9".repeat(64),
    presentationJtiAuditDigestHex: "a".repeat(64),
    ...input.overrides,
  };
}

describe("TC-500 accountless v4 recipient", () => {
  test("rejects a substituted or expired challenge audience before credential presentation", async () => {
    const receiverKey = new Uint8Array(32).fill(61);
    const nodeKey = new Uint8Array(32).fill(62);
    const enforcerKey = new Uint8Array(32).fill(63);
    const receiverDid = didKeyFromEd25519PublicKey(ed25519.getPublicKey(receiverKey));
    const nodeDid = didKeyFromEd25519PublicKey(ed25519.getPublicKey(nodeKey));
    const enforcerDid = didKeyFromEd25519PublicKey(ed25519.getPublicKey(enforcerKey));
    const envelope = { version: 3, actions: ["read"], resource: { kind: "exact", path: "shares/file" }, target: { origin: "https://node.example", nodeAudience: enforcerDid, spaceId: "space" }, attestedEnforcerBinding: { enforcerDid, nodeAudience: nodeDid }, policyCid: "policy", policy: { capabilityCeiling: [] }, policyRoot: { cid: "root" }, enforcementRoot: { cid: "enforcement" } } as any;
    let presentations = 0;
    const client = new ShareRecipientClient({
      nodeOrigin: "https://node.example",
      trustedNode: { invitationKid: "did:web:keys.example#share", invitationPublicKey: new Uint8Array(32).fill(1) },
      holderDid: receiverDid,
      envelope,
      fetchFn: async () => Response.json({ challengeId: "challenge", nonce: "nonce", policyCid: "policy", recipientDid: receiverDid, nodeAudience: "did:web:attacker.example", expiresAt: new Date(Date.now() - 1_000).toISOString() }),
      buildPresentation: async () => { presentations += 1; throw new Error("must not present"); },
    });
    await expect(client.establishPolicySession()).rejects.toThrow("challenge binding");
    expect(presentations).toBe(0);
  });

  test("keeps the challenge refusal status when its response body cannot be read", async () => {
    const receiverDid = didKeyFromEd25519PublicKey(ed25519.getPublicKey(new Uint8Array(32).fill(64)));
    const nodeDid = didKeyFromEd25519PublicKey(ed25519.getPublicKey(new Uint8Array(32).fill(65)));
    const enforcerDid = didKeyFromEd25519PublicKey(ed25519.getPublicKey(new Uint8Array(32).fill(66)));
    const client = new ShareRecipientClient({
      nodeOrigin: "https://node.example",
      holderDid: receiverDid,
      envelope: {
        version: 3, target: { origin: "https://node.example", nodeAudience: enforcerDid, spaceId: "space" },
        attestedEnforcerBinding: { enforcerDid, nodeAudience: nodeDid },
        policyCid: "policy", policy: { capabilityCeiling: [] },
      } as unknown as ShareEnvelopeV3,
      fetchFn: async () => new Response(new ReadableStream<Uint8Array>({
        start(controller) { controller.error(new Error("body stream failed")); },
      }), { status: 401 }),
      buildPresentation: async () => { throw new Error("must not present after refusal"); },
    });
    await expect(client.establishPolicySession()).rejects.toMatchObject({
      status: 401,
    });
  });

  test("posts only v4 evidence, imports the ordinary delegation, and invokes with the receiver signer", async () => {
    const receiverKey = new Uint8Array(32).fill(51);
    const nodeKey = new Uint8Array(32).fill(52);
    const enforcerKey = new Uint8Array(32).fill(53);
    const receiverDid = didKeyFromEd25519PublicKey(ed25519.getPublicKey(receiverKey));
    const nodeDid = didKeyFromEd25519PublicKey(ed25519.getPublicKey(nodeKey));
    const enforcerDid = didKeyFromEd25519PublicKey(ed25519.getPublicKey(enforcerKey));
    const policyRoot = "bafy-policy-root-500";
    const enforcementRoot = "bafy-enforcement-root-500";
    const policyCid = "bafy-policy-500";
    const resource = "tinycloud://owner-space/kv/shares/tc-500/document.txt";
    const encryptionNetwork = "urn:tinycloud:encryption:owner:default";
    const encryptionKeyPath = "share/tc-500";
    const capability = { kind: "kv", resource, selector: "exact", actions: ["tinycloud.kv/get"] };
    const decryptCapability = { kind: "encryption", resource: `${encryptionNetwork}/${encryptionKeyPath}`, action: "tinycloud.encryption/decrypt" };
    const now = Math.floor(Date.now() / 1000);
    const session = await signCompactUcanAuthorization({
      issuerDid: nodeDid,
      audienceDid: receiverDid,
      attenuation: {
        [resource]: { "tinycloud.kv/get": [{ type: "xyz.tinycloud.resource/selector", kind: "exact", value: resource }] },
        [`${encryptionNetwork}/${encryptionKeyPath}`]: { "tinycloud.encryption/decrypt": [{}] },
      },
      facts: [policySessionFacts({ policyCid, policyRoot, enforcementRoot, enforcerDid, nodeAudience: nodeDid, recipientDid: receiverDid, overrides: { remainingRedelegationDepth: 0 } })],
      proofs: [policyRoot, enforcementRoot],
      notBefore: now,
      expiresAt: now + 60,
      nonce: "session-500",
      sign: async (bytes) => ed25519.sign(bytes, nodeKey),
    });
    let delegationRequest: Record<string, unknown> | undefined;
    let importedAuthorization = "";
    let invocationAuthorization = "";
    let decryptAuthorization = "";
    let decryptBody: Record<string, unknown> | undefined;
    let refusal: { path: string; response: () => Response } | undefined;
    const fetchFn: typeof fetch = async (input, init) => {
      const path = new URL(String(input)).pathname;
      if (refusal?.path === path) return refusal.response();
      if (path === "/policy/v3/challenges") return Response.json({ challengeId: "challenge-500", nonce: "nonce-500", policyCid, recipientDid: receiverDid, nodeAudience: nodeDid, expiresAt: new Date((now + 60) * 1000).toISOString() });
      if (path === "/policy/v3/delegations") {
        delegationRequest = JSON.parse(String(init?.body));
        return Response.json({ admitted: true, sessionCid: session.cid, authorization: session.authorization });
      }
      if (path === "/delegate") {
        importedAuthorization = new Headers(init?.headers).get("Authorization") ?? "";
        return new Response(null, { status: 204 });
      }
      if (path === "/invoke") {
        const authorization = new Headers(init?.headers).get("Authorization") ?? "";
        if (init?.body !== undefined) {
          decryptAuthorization = authorization;
          decryptBody = JSON.parse(String(init.body));
          return new Response("decrypt permission denied", { status: 403 });
        }
        invocationAuthorization = authorization;
        return new Response(new Uint8Array([1, 2, 3]));
      }
      throw new Error(`unexpected request ${path}`);
    };
    const envelope = {
      version: 3,
      shareId: "tc-500",
      actions: ["read"],
      resource: { kind: "exact", path: "shares/tc-500/document.txt" },
      target: { origin: "https://node.example", nodeAudience: enforcerDid, spaceId: "space" },
      attestedEnforcerBinding: { enforcerDid, nodeAudience: nodeDid },
      policyCid,
      policy: { ownerDid: "did:key:z6MkOwner", policyId: "pol_tc500", capabilityCeiling: [capability, decryptCapability] },
      policyRoot: { cid: policyRoot },
      enforcementRoot: { cid: enforcementRoot },
      contentSourceDigestHex: "1".repeat(64),
      encryptionNetwork,
      contentSource: { kvResource: "space/kv/shares/tc-500/document.txt", encryptionNetwork, encryptionKeyPath, keyVersion: 1, encryptedSymmetricKeyDigestHex: "unused" },
      metadata: { mediaType: "text/plain" },
      expiry: wholeSeconds(now + 3600),
    } as any;
    let signerCalls = 0;
    const sign = async (bytes: Uint8Array) => { signerCalls += 1; return ed25519.sign(bytes, receiverKey); };
    const presentation = { schema: "xyz.tinycloud.policy/presentation/v4", holderDid: receiverDid, subjectDid: receiverDid };
    const credential = { type: "OpenCredentialsIssuedCredential", version: 1, holderDid: receiverDid, subjectDid: receiverDid };
    const requirement = { type: "TinyCloudCredentialRequirement", version: 1, claims: { email: "receiver@example.com" } };
    const client = new ShareRecipientClient({
      nodeOrigin: "https://node.example",
      trustedNode: { invitationKid: `${nodeDid}#${nodeDid.slice("did:key:".length)}`, invitationPublicKey: ed25519.getPublicKey(nodeKey) },
      holderDid: receiverDid,
      envelope,
      fetchFn,
      sign,
      buildPresentation: async () => ({ holderDid: receiverDid, credential: "not-sent", holderBinding: {}, proof: {}, sign, presentation, credentialEnvelope: credential, requirement }),
    });
    await client.establishPolicySession();
    const response = await client.nativeInvoke({ action: "get", resource: envelope.resource });
    expect(response.ok).toBe(true);
    // TC-531: the receiver asks for a session as long as the share.
    expect(Object.keys(delegationRequest!).sort()).toEqual(["challengeId", "credential", "nonce", "policyCid", "presentation", "requestedExpiresAt", "requirement"]);
    expect(delegationRequest!.requestedExpiresAt).toBe(envelope.expiry);
    expect(delegationRequest).toMatchObject({ credential, presentation, requirement });
    expect(JSON.stringify(delegationRequest)).not.toMatch(/account|wallet|chain|credentialSpace|holderBinding|proof/i);
    expect(importedAuthorization).toBe(session.authorization);
    const invocation = verifyCompactUcanAuthorization(invocationAuthorization);
    expect(invocation.payload.iss.split("#", 1)[0]).toBe(receiverDid);
    expect(invocation.payload.aud).toBe(nodeDid);
    expect(invocation.payload.prf).toEqual([session.cid]);

    const wrappedBytes = new TextEncoder().encode("wrapped-key");
    const encryptedSymmetricKey = Buffer.from(wrappedBytes).toString("base64");
    const encryptedSymmetricKeyHash = [...sha256(new TextEncoder().encode(canonicalize(encryptedSymmetricKey)))]
      .map((byte) => byte.toString(16).padStart(2, "0")).join("");
    envelope.contentSource.encryptedSymmetricKeyDigestHex = [...sha256(wrappedBytes)]
      .map((byte) => byte.toString(16).padStart(2, "0")).join("");
    const ciphertext = await aesEncrypt(new Uint8Array(32).fill(41), new TextEncoder().encode("hello"));
    const encryptedEnvelope = new TextEncoder().encode(JSON.stringify({
      v: 2,
      networkId: encryptionNetwork,
      keyPath: encryptionKeyPath,
      alg: "x25519-aes256gcm/v1",
      keyVersion: 1,
      encryptedSymmetricKey,
      encryptedSymmetricKeyHash,
      ciphertext: Buffer.from(ciphertext).toString("base64"),
    }));
    envelope.contentSource.initialCiphertextDigestHex = [...sha256(encryptedEnvelope)]
      .map((byte) => byte.toString(16).padStart(2, "0")).join("");
    await expect(client.decryptV3Content(encryptedEnvelope)).rejects.toMatchObject({
      status: 403,
    });
    expect(decryptBody?.targetNode).toBe(nodeDid);
    expect(decryptBody?.keyPath).toBe(encryptionKeyPath);
    expect(decryptBody?.encryptedSymmetricKeyHash).toBe(encryptedSymmetricKeyHash);
    expect(verifyCompactUcanAuthorization(decryptAuthorization).payload.aud).toBe(nodeDid);
    expect(signerCalls).toBeGreaterThan(0);

    const fastPath = new ShareRecipientClient({
      nodeOrigin: "https://node.example",
      trustedNode: { invitationKid: `${nodeDid}#key`, invitationPublicKey: ed25519.getPublicKey(nodeKey) },
      holderDid: receiverDid,
      envelope,
      fetchFn,
      sign,
      policyAuthorization: { authorization: session.authorization, cid: session.cid },
    });
    expect((await fastPath.establishPolicySession()).sessionId).toBe(session.cid);

    refusal = { path: "/policy/v3/delegations", response: () => new Response("credential rejected", { status: 403 }) };
    await expect(new ShareRecipientClient({
      nodeOrigin: "https://node.example", holderDid: receiverDid, envelope, fetchFn, sign,
      buildPresentation: async () => ({ holderDid: receiverDid, credential: "not-sent", holderBinding: {}, proof: {}, sign, presentation, credentialEnvelope: credential, requirement }),
    }).establishPolicySession()).rejects.toMatchObject({
      status: 403,
    });

    refusal = { path: "/delegate", response: () => new Response(new ReadableStream<Uint8Array>({
      start(controller) { controller.error(new Error("body stream failed")); },
    }), { status: 401 }) };
    await expect(new ShareRecipientClient({
      nodeOrigin: "https://node.example", holderDid: receiverDid, envelope, fetchFn, sign,
      buildPresentation: async () => ({ holderDid: receiverDid, credential: "not-sent", holderBinding: {}, proof: {}, sign, presentation, credentialEnvelope: credential, requirement }),
    }).establishPolicySession()).rejects.toMatchObject({
      status: 401,
    });

    // A redirect answer rejects like a failed fetch: it is neither returned nor reported as an HTTP refusal.
    const redirect = () => new Response("moved", { status: 307, headers: { location: "https://elsewhere.example/" } });
    for (const path of ["/policy/v3/challenges", "/policy/v3/delegations", "/delegate"]) {
      refusal = { path, response: redirect };
      await expect(new ShareRecipientClient({
        nodeOrigin: "https://node.example", holderDid: receiverDid, envelope, fetchFn, sign,
        buildPresentation: async () => ({ holderDid: receiverDid, credential: "not-sent", holderBinding: {}, proof: {}, sign, presentation, credentialEnvelope: credential, requirement }),
      }).establishPolicySession()).rejects.toBeInstanceOf(TypeError);
    }
    refusal = { path: "/invoke", response: redirect };
    await expect(client.nativeInvoke({ action: "get", resource: envelope.resource })).rejects.toBeInstanceOf(TypeError);
    await expect(client.decryptV3Content(encryptedEnvelope)).rejects.toBeInstanceOf(TypeError);
  });

  test("rejects substituted, inactive, or overbroad S0 authority before import", async () => {
    const receiverKey = new Uint8Array(32).fill(41);
    const nodeKey = new Uint8Array(32).fill(42);
    const attackerKey = new Uint8Array(32).fill(43);
    const enforcerKey = new Uint8Array(32).fill(44);
    const receiverDid = didKeyFromEd25519PublicKey(ed25519.getPublicKey(receiverKey));
    const nodeDid = didKeyFromEd25519PublicKey(ed25519.getPublicKey(nodeKey));
    const attackerDid = didKeyFromEd25519PublicKey(ed25519.getPublicKey(attackerKey));
    const enforcerDid = didKeyFromEd25519PublicKey(ed25519.getPublicKey(enforcerKey));
    const policyRoot = "bafy-policy-root-security";
    const enforcementRoot = "bafy-enforcement-root-security";
    const policyCid = "bafy-policy-security";
    const resource = "tinycloud://owner-space/kv/shares/security/document.txt";
    const capability = { kind: "kv", resource, selector: "exact", actions: ["tinycloud.kv/get"] };
    const expectedAttenuation = { [resource]: { "tinycloud.kv/get": [{ type: "xyz.tinycloud.resource/selector", kind: "exact", value: resource }] } };
    const now = Math.floor(Date.now() / 1000);
    const envelope = {
      version: 3,
      actions: ["read"],
      resource: { kind: "exact", path: "shares/security/document.txt" },
      target: { origin: "https://node.example", nodeAudience: enforcerDid, spaceId: "space" },
      attestedEnforcerBinding: { enforcerDid, nodeAudience: nodeDid },
      policyCid,
      policy: { ownerDid: "did:key:z6MkOwner", policyId: "pol_tc500", capabilityCeiling: [capability] },
      policyRoot: { cid: policyRoot },
      enforcementRoot: { cid: enforcementRoot },
      contentSourceDigestHex: "1".repeat(64),
      expiry: wholeSeconds(now + 3600),
    } as any;
    const createSession = async (input: {
      key: Uint8Array;
      nodeAudience: string;
      notBefore?: number;
      attenuation?: Record<string, Record<string, unknown[]>>;
      factOverrides?: Record<string, unknown>;
    }) => signCompactUcanAuthorization({
      issuerDid: didKeyFromEd25519PublicKey(ed25519.getPublicKey(input.key)),
      audienceDid: receiverDid,
      attenuation: input.attenuation ?? expectedAttenuation,
      facts: [policySessionFacts({ policyCid, policyRoot, enforcementRoot, enforcerDid, nodeAudience: input.nodeAudience, recipientDid: receiverDid, overrides: input.factOverrides })],
      proofs: [policyRoot, enforcementRoot],
      notBefore: input.notBefore ?? now,
      expiresAt: (input.notBefore ?? now) + 60,
      nonce: "session-security",
      sign: async (bytes) => ed25519.sign(bytes, input.key),
    });
    const presentation = { schema: "xyz.tinycloud.policy/presentation/v4", holderDid: receiverDid, subjectDid: receiverDid };
    const credential = { type: "OpenCredentialsIssuedCredential", version: 1, holderDid: receiverDid, subjectDid: receiverDid };
    const requirement = { type: "TinyCloudCredentialRequirement", version: 1, claims: { email: "receiver@example.com" } };
    const sign = async (bytes: Uint8Array) => ed25519.sign(bytes, receiverKey);
    const rejectSession = async (session: Awaited<ReturnType<typeof createSession>>) => {
      let imports = 0;
      expect(() => new ShareRecipientClient({
        nodeOrigin: "https://node.example",
        trustedNode: { invitationKid: `${nodeDid}#key`, invitationPublicKey: ed25519.getPublicKey(nodeKey) },
        holderDid: receiverDid,
        envelope,
        sign,
        policyAuthorization: { authorization: session.authorization, cid: session.cid },
      })).toThrow("signed binding");
      const client = new ShareRecipientClient({
        nodeOrigin: "https://node.example",
        trustedNode: { invitationKid: `${nodeDid}#key`, invitationPublicKey: ed25519.getPublicKey(nodeKey) },
        holderDid: receiverDid,
        envelope,
        fetchFn: async (input) => {
          const path = new URL(String(input)).pathname;
          if (path === "/policy/v3/challenges") return Response.json({ challengeId: "challenge-security", nonce: "nonce-security", policyCid, recipientDid: receiverDid, nodeAudience: nodeDid, expiresAt: new Date((now + 60) * 1000).toISOString() });
          if (path === "/policy/v3/delegations") return Response.json({ admitted: true, sessionCid: session.cid, authorization: session.authorization });
          if (path === "/delegate") { imports += 1; return new Response(null, { status: 204 }); }
          throw new Error(`unexpected request ${path}`);
        },
        buildPresentation: async () => ({ holderDid: receiverDid, credential: "not-sent", holderBinding: {}, proof: {}, sign, presentation, credentialEnvelope: credential, requirement }),
      });
      await expect(client.establishPolicySession()).rejects.toThrow("signed binding");
      expect(imports).toBe(0);
    };

    await rejectSession(await createSession({ key: attackerKey, nodeAudience: attackerDid }));
    await rejectSession(await createSession({ key: nodeKey, nodeAudience: nodeDid, factOverrides: { ownerDid: attackerDid } }));
    await rejectSession(await createSession({ key: nodeKey, nodeAudience: nodeDid, notBefore: now + 30 }));
    await rejectSession(await createSession({
      key: nodeKey,
      nodeAudience: nodeDid,
      attenuation: { ...expectedAttenuation, "tinycloud://owner-space/kv/private": { "tinycloud.kv/get": [{}] } },
    }));
  });

  describe("TC-531 durable and re-delegated access", () => {
    const keyFor = (fill: number) => new Uint8Array(32).fill(fill);
    const didFor = (key: Uint8Array) => didKeyFromEd25519PublicKey(ed25519.getPublicKey(key));
    const nodeKey = keyFor(61);
    const receiverKey = keyFor(62);
    const delegateKey = keyFor(63);
    const enforcerDid = didFor(keyFor(64));
    const nodeDid = didFor(nodeKey);
    const receiverDid = didFor(receiverKey);
    const delegateDid = didFor(delegateKey);
    const policyRoot = "bafy-policy-root-531";
    const enforcementRoot = "bafy-enforcement-root-531";
    const policyCid = "bafy-policy-531";
    const resource = "tinycloud://owner-space/kv/shares/tc-531/document.txt";
    const network = "urn:tinycloud:encryption:owner:default";
    const attenuation = {
      [resource]: { "tinycloud.kv/get": [{ type: "xyz.tinycloud.resource/selector", kind: "exact", value: resource }] },
      [network]: { "tinycloud.encryption/decrypt": [{}] },
    };
    const now = Math.floor(Date.now() / 1000);
    const envelope = {
      version: 3,
      actions: ["read"],
      resource: { kind: "exact", path: "shares/tc-531/document.txt" },
      target: { origin: "https://node.example", nodeAudience: enforcerDid, spaceId: "space" },
      attestedEnforcerBinding: { enforcerDid, nodeAudience: nodeDid },
      policyCid,
      policy: { ownerDid: "did:key:z6MkOwner", policyId: "pol_tc500", capabilityCeiling: [{ kind: "kv", resource, selector: "exact", actions: ["tinycloud.kv/get"] }, { kind: "encryption", resource: network, action: "tinycloud.encryption/decrypt" }] },
      policyRoot: { cid: policyRoot },
      enforcementRoot: { cid: enforcementRoot },
      contentSourceDigestHex: "1".repeat(64),
      encryptionNetwork: network,
      metadata: { mediaType: "text/plain" },
      expiry: wholeSeconds(now + 7200),
    } as any;
    const facts = policySessionFacts({ policyCid, policyRoot, enforcementRoot, enforcerDid, nodeAudience: nodeDid, recipientDid: receiverDid });
    const session = (lifetime: number) => signLongLived(nodeKey, {
      att: attenuation, aud: receiverDid, exp: now + lifetime, fct: [facts],
      // Minted a little earlier, so a child can start strictly after it and still be valid now.
      iss: `${nodeDid}#${nodeDid.slice("did:key:".length)}`, nbf: now - 10, nnc: "session-531", prf: [policyRoot, enforcementRoot],
    });
    const client = (holderDid: string, policyAuthorization: { authorization: string; cid: string; descendants?: { authorization: string; cid: string }[] }, fetchFn?: typeof fetch) => new ShareRecipientClient({
      nodeOrigin: "https://node.example",
      holderDid,
      envelope,
      sign: async (bytes) => ed25519.sign(bytes, holderDid === delegateDid ? delegateKey : receiverKey),
      policyAuthorization,
      ...(fetchFn === undefined ? {} : { fetchFn }),
    });

    test("accepts a session as long as the share and never longer", () => {
      const hour = session(3600);
      expect(client(receiverDid, { authorization: hour.authorization, cid: hour.cid })).toBeDefined();
      const outlivesShare = session(7201);
      expect(() => client(receiverDid, { authorization: outlivesShare.authorization, cid: outlivesShare.cid })).toThrow("signed binding");
      const noExpiry = { ...envelope, expiry: "not a time" };
      expect(() => new ShareRecipientClient({ nodeOrigin: "https://node.example", holderDid: receiverDid, envelope: noExpiry, policyAuthorization: { authorization: hour.authorization, cid: hour.cid } })).toThrow("signed binding");
    });

    test("opens through a verified re-delegation and invokes with the delegate's key", async () => {
      const s0 = session(3600);
      const child = (overrides: Record<string, unknown> = {}, key = receiverKey) => signLongLived(key, {
        att: attenuation, aud: delegateDid, exp: now + 3599, fct: [{ ...facts, remainingRedelegationDepth: 7 }],
        iss: `${receiverDid}#${receiverDid.slice("did:key:".length)}`, nbf: now - 9, nnc: "delegate-531", prf: [s0.cid],
        ...overrides,
      });
      const d1 = child();
      let invocation = "";
      const fetchFn: typeof fetch = async (input, init) => {
        expect(new URL(String(input)).pathname).toBe("/invoke");
        invocation = new Headers(init?.headers).get("Authorization") ?? "";
        return new Response(new Uint8Array([1]));
      };
      const delegated = client(delegateDid, { authorization: s0.authorization, cid: s0.cid, descendants: [{ authorization: d1.authorization, cid: d1.cid }] }, fetchFn);
      expect((await delegated.establishPolicySession()).sessionId).toBe(d1.cid);
      expect((await delegated.nativeInvoke({ action: "get", resource: envelope.resource })).ok).toBe(true);
      const signed = verifyCompactUcanAuthorization(invocation);
      expect(signed.payload.iss.split("#", 1)[0]).toBe(delegateDid);
      expect(signed.payload.prf).toEqual([d1.cid]);

      // The chain has to end at the key that uses it.
      expect(() => client(receiverDid, { authorization: s0.authorization, cid: s0.cid, descendants: [{ authorization: d1.authorization, cid: d1.cid }] })).toThrow("does not end at this holder");
      // Every link must extend its parent exactly.
      for (const broken of [
        child({ prf: ["bafy-some-other-parent"] }),
        child({ exp: now + 3600 }),
        child({ nbf: now - 10 }),
        child({ fct: [{ ...facts, remainingRedelegationDepth: 8 }] }),
        child({ fct: [{ ...facts, remainingRedelegationDepth: 7, ownerDid: "did:key:z6MkAttacker" }] }),
        child({ att: { ...attenuation, "tinycloud://owner-space/kv/private": { "tinycloud.kv/get": [{}] } } }),
        // Issued by a key other than the parent's audience.
        child({ iss: `${delegateDid}#${delegateDid.slice("did:key:".length)}` }, delegateKey),
        // Proves more than its parent.
        child({ prf: [s0.cid, "bafy-another-proof"] }),
      ]) {
        expect(() => client(delegateDid, { authorization: s0.authorization, cid: s0.cid, descendants: [{ authorization: broken.authorization, cid: broken.cid }] })).toThrow("does not extend its parent");
      }
      // A leaf that has expired authorizes nothing.
      const expired = child({ nbf: now - 9, exp: now - 1 });
      expect(() => client(delegateDid, { authorization: s0.authorization, cid: s0.cid, descendants: [{ authorization: expired.authorization, cid: expired.cid }] })).toThrow("not currently valid");
    });

    test("decrypts through the chain with the delegate's key, proving the leaf", async () => {
      const s0 = session(3600);
      const d1 = signLongLived(receiverKey, {
        att: attenuation, aud: delegateDid, exp: now + 3599, fct: [{ ...facts, remainingRedelegationDepth: 7 }],
        iss: `${receiverDid}#${receiverDid.slice("did:key:".length)}`, nbf: now - 9, nnc: "delegate-decrypt-531", prf: [s0.cid],
      });
      let decryptAuthorization = "";
      const delegated = client(delegateDid, { authorization: s0.authorization, cid: s0.cid, descendants: [{ authorization: d1.authorization, cid: d1.cid }] }, async (_input, init) => {
        decryptAuthorization = new Headers(init?.headers).get("Authorization") ?? "";
        return new Response(null, { status: 400 });
      });
      const wrappedBytes = new TextEncoder().encode("wrapped-key");
      const encryptedSymmetricKey = Buffer.from(wrappedBytes).toString("base64");
      const encryptedSymmetricKeyHash = [...sha256(new TextEncoder().encode(canonicalize(encryptedSymmetricKey)))].map((byte) => byte.toString(16).padStart(2, "0")).join("");
      const ciphertext = await aesEncrypt(new Uint8Array(32).fill(41), new TextEncoder().encode("hello"));
      const encrypted = new TextEncoder().encode(JSON.stringify({ v: 1, networkId: network, alg: "x25519-aes256gcm/v1", keyVersion: 1, encryptedSymmetricKey, encryptedSymmetricKeyHash, ciphertext: Buffer.from(ciphertext).toString("base64") }));
      envelope.contentSource = { kvResource: "space/kv/shares/tc-531/document.txt", encryptionNetwork: network, keyVersion: 1, encryptedSymmetricKeyDigestHex: encryptedSymmetricKeyHash, initialCiphertextDigestHex: [...sha256(encrypted)].map((byte) => byte.toString(16).padStart(2, "0")).join("") };
      await expect(delegated.decryptV3Content(encrypted)).rejects.toMatchObject({ status: 400 });
      const invocation = verifyCompactUcanAuthorization(decryptAuthorization);
      expect(invocation.payload.iss.split("#", 1)[0]).toBe(delegateDid);
      expect(invocation.payload.prf).toEqual([d1.cid]);
      expect(Object.keys(invocation.payload.att)).toEqual([network]);
    });

    test("refuses a chain whose session the owner's Node never signed, or that redelegates past depth zero", () => {
      // A recipient cannot stand in for the Node: the session must be Node-signed.
      const forgedSession = signLongLived(receiverKey, {
        att: attenuation, aud: receiverDid, exp: now + 3600, fct: [facts],
        iss: `${receiverDid}#${receiverDid.slice("did:key:".length)}`, nbf: now - 10, nnc: "forged-531", prf: [policyRoot, enforcementRoot],
      });
      const forgedChild = signLongLived(receiverKey, {
        att: attenuation, aud: delegateDid, exp: now + 3599, fct: [{ ...facts, remainingRedelegationDepth: 7 }],
        iss: `${receiverDid}#${receiverDid.slice("did:key:".length)}`, nbf: now - 9, nnc: "forged-child-531", prf: [forgedSession.cid],
      });
      expect(() => client(delegateDid, { authorization: forgedSession.authorization, cid: forgedSession.cid, descendants: [{ authorization: forgedChild.authorization, cid: forgedChild.cid }] })).toThrow("signed binding");
      // A session that may not be redelegated cannot gain a child.
      const final = signLongLived(nodeKey, {
        att: attenuation, aud: receiverDid, exp: now + 3600, fct: [{ ...facts, remainingRedelegationDepth: 0 }],
        iss: `${nodeDid}#${nodeDid.slice("did:key:".length)}`, nbf: now - 10, nnc: "final-531", prf: [policyRoot, enforcementRoot],
      });
      const beyond = signLongLived(receiverKey, {
        att: attenuation, aud: delegateDid, exp: now + 3599, fct: [{ ...facts, remainingRedelegationDepth: -1 }],
        iss: `${receiverDid}#${receiverDid.slice("did:key:".length)}`, nbf: now - 9, nnc: "beyond-531", prf: [final.cid],
      });
      expect(() => client(delegateDid, { authorization: final.authorization, cid: final.cid, descendants: [{ authorization: beyond.authorization, cid: beyond.cid }] })).toThrow("does not extend its parent");
    });
  });
});
