import { afterEach, expect, mock, setSystemTime, spyOn, test } from "bun:test";
import { ed25519 } from "@noble/curves/ed25519";
import { blake3 } from "@noble/hashes/blake3";
import { base58btc } from "multiformats/bases/base58";
import { CID } from "multiformats/cid";
import { create as createDigest } from "multiformats/hashes/digest";
import { pkhDid } from "@tinycloud/sdk-core";
import type { RenewalStampHistoryEntry } from "@tinycloud/sdk-core/delegations/renewal";
import { encodeDagCbor } from "../../sdk-core/src/delegations/cacao";
import { activateValidatedRuntimeDelegation, type PortableDelegation, type RuntimeDelegationActivator } from "./delegation";
import { NodeWasmBindings } from "./NodeWasmBindings";
import { renewedRuntimeDelegationExpiry } from "./runtime-renewal";
import { TinyCloudNode } from "./TinyCloudNode";
import { PrivateKeySigner } from "./signers/PrivateKeySigner";
import { signedLocationRecordForTest, signedRegistryResponseForTest } from "./test-support/restored-policy-node";
import { PROOF_PRIVATE_KEY, signedRestorableSession } from "./test-support/signed-restorable-session";

afterEach(() => {
  setSystemTime();
  mock.restore();
});

/** An owner grant to a runtime key, an owner lease on it, and one admitted stamp renewing it three hours. */
async function setup() {
  const host = "https://node.runtime-grant-renewal.test";
  const registry = "https://registry.runtime-grant-renewal.test";
  const proof = await signedRestorableSession();
  const signedEnd = Date.parse(proof.expiresAt);
  const renewedEnd = Math.floor((signedEnd + 3 * 60 * 60_000) / 1000) * 1000;
  const leaseEnd = renewedEnd + 60 * 60_000;
  const nodeKey = crypto.getRandomValues(new Uint8Array(32));
  const renewerKey = crypto.getRandomValues(new Uint8Array(32));
  const renewerPublicKey = ed25519.getPublicKey(renewerKey);
  const nodeDid = `did:key:${base58btc.encode(new Uint8Array([0xed, 0x01, ...ed25519.getPublicKey(nodeKey)]))}`;
  const renewerDid = `did:key:${base58btc.encode(new Uint8Array([0xed, 0x01, ...renewerPublicKey]))}`;
  const ownerDid = pkhDid(proof.address, proof.chainId);
  const record = await signedLocationRecordForTest({
    ownerDid, ownerPrivateKey: PROOF_PRIVATE_KEY, host, nodeDid, spaces: [proof.spaceId], sequence: 1,
  });
  const identity = { nodeDid, renewerDid, renewerPublicKey: Buffer.from(renewerPublicKey).toString("base64url"), renewerEpoch: 1 };
  spyOn(globalThis, "fetch").mockImplementation(async (input, init) => {
    const registryResponse = signedRegistryResponseForTest(input, init, registry, record);
    if (registryResponse) return registryResponse;
    const url = new URL(new Request(input, init).url);
    if (url.pathname === "/info") return Response.json({ protocol: 1, version: "test", features: [], nodeId: nodeDid });
    if (url.pathname === "/.well-known/tinycloud/node-keys") return Response.json({ ...identity, shareInvitationPublicKey: "A".repeat(43) });
    if (url.pathname === "/delegate") return Response.json({ activated: [proof.spaceId], skipped: [] });
    throw new Error(`Unexpected test route: ${url.pathname}`);
  });
  const owner = new TinyCloudNode({
    host, signer: new PrivateKeySigner(PROOF_PRIVATE_KEY), wasmBindings: new NodeWasmBindings(),
    tinycloudRegistryUrl: registry, autoDiscoverLocalNode: false,
  });
  await owner.restoreSession({ ...proof, tinycloudHosts: [host] });
  const lease = await owner.createRenewalLease(new Date(leaseEnd));
  const signedBytes = encodeDagCbor({
    domain: "tinycloud/node/renewal-stamp/v1",
    unsigned: {
      type: "TinyCloudRenewalStamp", newEnd: new Date(renewedEnd).toISOString().replace(".000Z", "Z"), nodeDid,
      version: 1, leaseCid: lease.leaseCid, originalCid: proof.delegationCid, renewerEpoch: 1, leaseGeneration: 1,
      previousStampCid: lease.leaseCid,
    },
  });
  const history: RenewalStampHistoryEntry[] = [{
    cid: CID.createV1(0x55, createDigest(0x1e, blake3(signedBytes))).toString(),
    lease_cid: lease.leaseCid,
    generation: 1,
    previous_stamp_cid: lease.leaseCid,
    new_end: renewedEnd / 1000,
    signed_bytes: Buffer.from(signedBytes).toString("base64url"),
    signature: Buffer.from(ed25519.sign(signedBytes, renewerKey)).toString("base64url"),
  }];
  const status = { exists: true, active: true, revoked: false, expired: false, effective_expiry: renewedEnd / 1000, renewal_history: history };
  const source = {
    renewalNodeIdentity: async () => identity,
    getDelegationStatus: async () => ({ ok: true as const, data: status }),
  };
  const grant = { cid: proof.delegationCid, authorization: proof.delegationHeader.Authorization.replace(/^Bearer\s+/i, ""), ownerDid };
  return { proof, lease, source, status, identity, grant, signedEnd, renewedEnd, ownerDid };
}

test("a renewed grant's end is the node-admitted stamp's, past its signed end", async () => {
  const { source, grant, lease, signedEnd, renewedEnd } = await setup();
  setSystemTime(new Date(signedEnd + 60_000));
  expect((await renewedRuntimeDelegationExpiry(source, grant, lease.leaseAuthorization)).getTime()).toBe(renewedEnd);
});

test("a lease that renews another grant, a stopped or revoked grant, or a rotated renewer is refused", async () => {
  const { source, grant, lease, status, identity, signedEnd } = await setup();
  setSystemTime(new Date(signedEnd + 60_000));
  const other = await signedRestorableSession();
  await expect(renewedRuntimeDelegationExpiry(source, {
    ...grant, cid: other.delegationCid, authorization: other.delegationHeader.Authorization.replace(/^Bearer\s+/i, ""),
  }, lease.leaseAuthorization)).rejects.toThrow("does not authorize only this delegation");
  for (const change of [{ revoked: true }, { active: false }, { expired: true }, { effective_expiry: null }]) {
    await expect(renewedRuntimeDelegationExpiry({
      ...source, getDelegationStatus: async () => ({ ok: true as const, data: { ...status, ...change } }),
    }, grant, lease.leaseAuthorization)).rejects.toHaveProperty("code", "RENEWAL_AUTHORITY_INACTIVE");
  }
  await expect(renewedRuntimeDelegationExpiry({
    ...source, renewalNodeIdentity: async () => ({ ...identity, renewerDid: grant.ownerDid }),
  }, grant, lease.leaseAuthorization)).rejects.toHaveProperty("code", "RENEWAL_RENEWER_CHANGED");
  // A grant that names another owner is not renewed by this owner's lease.
  await expect(renewedRuntimeDelegationExpiry(source, { ...grant, ownerDid: "did:pkh:eip155:1:0x0000000000000000000000000000000000000001" },
    lease.leaseAuthorization)).rejects.toThrow("does not authorize only this delegation");
});

/** A runtime that verifies a session grant ignoring its time window, as a renewing runtime does. */
function renewingRuntime(setupData: Awaited<ReturnType<typeof setup>>, options: { renewalVerifier?: boolean } = {}) {
  const { proof, source } = setupData;
  const installed: PortableDelegation[] = [];
  const verifier = () => ({
    recap: [{ service: "kv", space: proof.spaceId, path: "", actions: ["tinycloud.kv/get"] }],
    expiresAt: new Date(proof.expiresAt),
  });
  const node: RuntimeDelegationActivator = {
    sessionDid: proof.verificationMethod,
    did: setupData.ownerDid,
    computeDelegationCid: () => proof.delegationCid,
    useRuntimeDelegation: async (delegation) => { installed.push(delegation); },
    getRuntimePermissionDelegations: () => installed,
    verifySessionGrant: () => { throw new Error("Session grant has expired"); },
    ...(options.renewalVerifier === false ? {} : { verifySessionGrantForRenewal: verifier }),
    ...source,
  };
  const delegation: PortableDelegation = {
    cid: proof.delegationCid,
    delegationHeader: { Authorization: proof.delegationHeader.Authorization },
    ownerAddress: proof.address,
    chainId: proof.chainId,
    delegatorDID: setupData.ownerDid,
    delegateDID: proof.verificationMethod,
    spaceId: proof.spaceId,
    path: "",
    actions: ["tinycloud.kv/get"],
    expiry: new Date(proof.expiresAt),
    siweProof: { siwe: proof.siwe, signature: proof.signature },
  } as PortableDelegation;
  return { node, delegation, installed };
}

test("replay installs a renewed grant past its signed end until the verified renewed end, and only with its lease", async () => {
  const data = await setup();
  setSystemTime(new Date(data.signedEnd + 60_000));
  const { node, delegation, installed } = renewingRuntime(data);
  await expect(activateValidatedRuntimeDelegation(node, delegation, { host: "https://node.runtime-grant-renewal.test" }))
    .rejects.toHaveProperty("reason", "expired");
  expect(installed).toEqual([]);
  const activated = await activateValidatedRuntimeDelegation(node, delegation, {
    host: "https://node.runtime-grant-renewal.test", renewal: { leaseAuthorization: data.lease.leaseAuthorization },
  });
  expect(activated.expiry.getTime()).toBe(data.renewedEnd);
  expect(installed.map((entry) => entry.expiry.getTime())).toEqual([data.renewedEnd]);
  // The signed bytes are installed unchanged.
  expect(installed[0]!.delegationHeader.Authorization).toBe(delegation.delegationHeader.Authorization);
});

test("a renewed grant is refused as expired when the runtime cannot verify it past its end or the node stopped its renewal", async () => {
  const data = await setup();
  setSystemTime(new Date(data.signedEnd + 60_000));
  const renewal = { leaseAuthorization: data.lease.leaseAuthorization };
  const host = "https://node.runtime-grant-renewal.test";
  const plain = renewingRuntime(data, { renewalVerifier: false });
  await expect(activateValidatedRuntimeDelegation(plain.node, plain.delegation, { host, renewal })).rejects.toHaveProperty("reason", "expired");
  const stopped = renewingRuntime({
    ...data, source: { ...data.source, getDelegationStatus: async () => ({ ok: true as const, data: { ...data.status, revoked: true } }) },
  });
  await expect(activateValidatedRuntimeDelegation(stopped.node, stopped.delegation, { host, renewal })).rejects.toHaveProperty("reason", "expired");
  expect([...plain.installed, ...stopped.installed]).toEqual([]);
});

test("a live grant ignores its lease: the signed expiry is installed and the node is not asked about renewal", async () => {
  const data = await setup();
  const status = mock(data.source.getDelegationStatus);
  const { node, delegation, installed } = renewingRuntime({ ...data, source: { ...data.source, getDelegationStatus: status } });
  node.verifySessionGrant = () => ({
    recap: [{ service: "kv", space: data.proof.spaceId, path: "", actions: ["tinycloud.kv/get"] }],
    expiresAt: new Date(data.proof.expiresAt),
  });
  const activated = await activateValidatedRuntimeDelegation(node, delegation, {
    host: "https://node.runtime-grant-renewal.test", renewal: { leaseAuthorization: data.lease.leaseAuthorization },
  });
  expect(activated.expiry.getTime()).toBe(data.signedEnd);
  expect(installed).toHaveLength(1);
  expect(status).not.toHaveBeenCalled();
});
