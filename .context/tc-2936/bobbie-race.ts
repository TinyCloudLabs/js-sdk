// Node-only port of Bobbie's review-renewal.mjs race section (lines 17-48, 64-86), imports from this checkout's src.
import { randomBytes } from "node:crypto";
import { ed25519 } from "@noble/curves/ed25519";
import { blake3 } from "@noble/hashes/blake3";
import { bases } from "multiformats/basics";
import { CID } from "multiformats/cid";
import { create as createDigest } from "multiformats/hashes/digest";
import { TinyCloudNode } from "../../packages/node-sdk/src/TinyCloudNode";
import { NodeWasmBindings } from "../../packages/node-sdk/src/NodeWasmBindings";
import { PrivateKeySigner } from "../../packages/node-sdk/src/signers/PrivateKeySigner";
import { encodeDagCbor } from "../../packages/sdk-core/src/delegations/cacao";

const oldFetch = globalThis.fetch, oldNow = Date.now;
const host = "http://127.0.0.1:31801", registry = "http://127.0.0.1:31802";
const signer = new PrivateKeySigner(randomBytes(32).toString("hex")), wasm = new NodeWasmBindings() as any, manager = wasm.createSessionManager();
const address = await signer.getAddress(), chainId = await signer.getChainId(), spaceId = wasm.makeSpaceId(address, chainId, "default"), jwk = JSON.parse(manager.jwk("default"));
const expires = new Date(Date.now() + 3600000);
const prepared = wasm.prepareSession({ abilities: { kv: { "xyz.tinycloud.tinychat/connectors/": ["tinycloud.kv/get", "tinycloud.kv/list"] } }, address, chainId, domain: "localhost", issuedAt: new Date().toISOString(), expirationTime: expires.toISOString(), spaceId, jwk });
const signature = await signer.signMessage(prepared.siwe), session = wasm.completeSessionSetup({ ...prepared, signature });
const proof = { ...session, jwk, spaceId, verificationMethod: manager.getDID("default"), address, chainId, siwe: prepared.siwe, signature, expiresAt: expires.toISOString() };
const did = (seed: Uint8Array) => `did:key:${bases.base58btc.encode(Uint8Array.from([0xed, 1, ...ed25519.getPublicKey(seed)]))}`;
const nodeDid = did(randomBytes(32)), renewerSeed = randomBytes(32), renewerDid = did(renewerSeed);
const identity = { nodeDid, renewerDid, renewerPublicKey: Buffer.from(ed25519.getPublicKey(renewerSeed)).toString("base64url"), renewerEpoch: 1 };
let history: unknown[] = [], stampEnd = Math.floor((expires.getTime() + 7200000) / 1000), mode = "valid", statusCalls = 0;
globalThis.fetch = (async (input: RequestInfo | URL, init?: RequestInit) => {
  const request = input instanceof Request ? input : new Request(input, init), url = new URL(request.url);
  if (url.origin === registry || url.origin === "https://registry.tinycloud.xyz") return Response.json({ error: "location record not found" }, { status: 404 });
  if (url.origin !== host) throw new Error("Nonloopback request blocked");
  if (url.pathname === "/info") return Response.json({ protocol: 1, version: "test", features: [], nodeId: nodeDid });
  if (url.pathname === "/.well-known/tinycloud/node-keys") return Response.json(identity);
  if (url.pathname === "/delegate") return Response.json({ activated: [spaceId], skipped: [] });
  if (url.pathname === "/delegation/status") { statusCalls++; return Response.json({ cid: proof.delegationCid, status: "active", exists: true, active: true, revoked: mode === "revoked", expired: false, effective_expiry: stampEnd, renewal_history: history }); }
  throw new Error("Unexpected synthetic endpoint");
}) as typeof fetch;
const owner = new TinyCloudNode({ host, signer, wasmBindings: wasm, tinycloudRegistryUrl: registry, autoDiscoverLocalNode: false });
try {
  await owner.restoreSession(proof);
  const lease = await owner.createRenewalLease(new Date(expires.getTime() + 10800000));
  const makeStamp = () => {
    const bytes = encodeDagCbor({ domain: "tinycloud/node/renewal-stamp/v1", unsigned: { type: "TinyCloudRenewalStamp", newEnd: new Date(stampEnd * 1000).toISOString().replace(".000Z", "Z"), nodeDid, version: 1, leaseCid: lease.leaseCid, originalCid: proof.delegationCid, renewerEpoch: 1, leaseGeneration: 1, previousStampCid: lease.leaseCid } });
    return { cid: CID.createV1(0x55, createDigest(0x1e, blake3(bytes))).toString(), lease_cid: lease.leaseCid, generation: 1, previous_stamp_cid: lease.leaseCid, new_end: stampEnd, signed_bytes: Buffer.from(bytes).toString("base64url"), signature: Buffer.from(ed25519.sign(bytes, renewerSeed)).toString("base64url") };
  };
  for (const race of ["lapse-during-commit", "revoke-during-commit", "epoch-during-commit"]) {
    Date.now = () => expires.getTime() + 60000;
    identity.renewerEpoch = 1; mode = race; stampEnd = Math.floor((expires.getTime() + 7200000) / 1000); history = [makeStamp()];
    const callsBefore = statusCalls;
    const previousEnsure = wasm.ensureInitialized;
    let fired = false;
    wasm.ensureInitialized = async () => {
      await previousEnsure?.call(wasm);
      if (!fired && statusCalls > callsBefore) {
        fired = true;
        if (race === "lapse-during-commit") Date.now = () => stampEnd * 1000 + 1000;
        if (race === "revoke-during-commit") mode = "revoked";
        if (race === "epoch-during-commit") identity.renewerEpoch = 2;
      }
    };
    const candidate = new TinyCloudNode({ host, wasmBindings: wasm, tinycloudRegistryUrl: registry, autoDiscoverLocalNode: false });
    try {
      await candidate.restoreSessionWithRenewal(proof as never, lease.leaseAuthorization);
      console.log(JSON.stringify({ label: race, status: "restored", raceFired: fired, statusCalls: statusCalls - callsBefore, expiredAtCompletion: Date.now() >= stampEnd * 1000 }));
    } catch (error) { console.log(JSON.stringify({ label: race, status: "restore-failed", raceFired: fired, error: (error as Error).message.split(":")[0] })); }
    wasm.ensureInitialized = previousEnsure;
  }
} finally { Date.now = oldNow; globalThis.fetch = oldFetch; }
process.exit(0);
