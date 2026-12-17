import "../../operations/test-support/test-bootstrap.mjs";
import { afterEach, expect, test } from "bun:test";
import { ed25519 } from "@noble/curves/ed25519";
import { base58btc } from "multiformats/bases/base58";
import {
  ownerFullAccess,
  pkhDid,
  registryOwnerKeyV2,
  signLocationRecordV2,
  type LocationRecordV2Payload,
} from "@tinycloud/sdk-core";
import { TinyCloudNode } from "./TinyCloudNode";
import { NodeWasmBindings } from "./NodeWasmBindings";
import { PrivateKeySigner } from "./signers/PrivateKeySigner";
import { PROOF_PRIVATE_KEY, signedRestorableSession } from "./test-support/signed-restorable-session";

// A space listed on two read-write nodes, the first of which this client cannot reach
// (for example a tailnet-only personal node seen from the public internet).
const REGISTRY = "https://registry.test";
const STALE = "https://stale-node.test";
const UNREACHABLE = "https://personal-node.test";
const REACHABLE = "https://hosted-node.test";
const didOf = (fill: number) => `did:key:${base58btc.encode(Uint8Array.from([0xed, 0x01, ...ed25519.getPublicKey(new Uint8Array(32).fill(fill))]))}`;
const UNREACHABLE_DID = didOf(11);
const REACHABLE_DID = didOf(12);
const owner = new PrivateKeySigner(PROOF_PRIVATE_KEY);
const originalFetch = globalThis.fetch;

afterEach(() => {
  globalThis.fetch = originalFetch;
});

async function fixture() {
  const proof = await signedRestorableSession({ abilities: { kv: { "": ["tinycloud.kv/get"] } } });
  const payload: LocationRecordV2Payload = {
    version: 2,
    subject: pkhDid(proof.address, 1),
    nodes: [{ did: UNREACHABLE_DID, url: UNREACHABLE }, { did: REACHABLE_DID, url: REACHABLE }],
    spaces: [{
      space: proof.spaceId.toLowerCase(),
      nodes: [{ did: UNREACHABLE_DID, mode: "read-write" }, { did: REACHABLE_DID, mode: "read-write" }],
    }],
    encryptionNode: REACHABLE_DID,
    updated_at: "2026-12-01T00:00:00.000Z",
    sequence: 1,
  };
  const record = await signLocationRecordV2(payload, { type: "did:pkh", signMessage: (message) => owner.signMessage(message) });
  const key = registryOwnerKeyV2(payload.subject).toLowerCase();
  const attempts: string[] = [];
  globalThis.fetch = (async (input: string | URL | Request) => {
    const url = new URL(input instanceof Request ? input.url : String(input));
    if (url.origin === REGISTRY) {
      const requested = decodeURIComponent(url.pathname.slice(url.pathname.lastIndexOf("/") + 1)).toLowerCase();
      return requested === key ? Response.json({ record }) : Response.json({ error: "location record not found" }, { status: 404 });
    }
    attempts.push(`${url.origin}${url.pathname}`);
    if (url.origin === UNREACHABLE) throw new TypeError("fetch failed");
    if (url.origin !== REACHABLE) throw new Error(`Unexpected fixture origin ${url.origin}`);
    if (url.pathname === "/info") return Response.json({ protocol: 1, version: "1.0.0", features: [], nodeId: REACHABLE_DID });
    if (url.pathname === "/.well-known/tinycloud/node-keys") return Response.json({ nodeDid: REACHABLE_DID });
    if (url.pathname === "/invoke") return new Response("value", { status: 200, headers: { "content-type": "text/plain" } });
    throw new Error(`Unexpected fixture endpoint ${url.pathname}`);
  }) as typeof fetch;
  const node = new TinyCloudNode({
    signer: owner, wasmBindings: new NodeWasmBindings(), tinycloudRegistryUrl: REGISTRY,
    ...ownerFullAccess(), autoDiscoverLocalNode: false,
  });
  await node.restoreSession({ ...proof, tinycloudHosts: [STALE] });
  return { node, attempts };
}

test("node identity uses the next listed node when the first does not respond", async () => {
  const { node, attempts } = await fixture();
  expect(await node.activeNodeIdentity()).toEqual({ origin: REACHABLE, nodeDid: REACHABLE_DID });
  expect(attempts.some((attempt) => attempt.startsWith(UNREACHABLE))).toBe(true);
  expect(attempts.some((attempt) => attempt.startsWith(STALE))).toBe(false);

  // The unresponsive node is remembered for a short while and tried after the reachable one.
  attempts.length = 0;
  expect(await node.activeNodeIdentity()).toEqual({ origin: REACHABLE, nodeDid: REACHABLE_DID });
  expect(attempts.some((attempt) => attempt.startsWith(UNREACHABLE))).toBe(false);
});

test("routed reads skip a node that recently did not respond", async () => {
  const { node, attempts } = await fixture();
  await node.kv.get("probe");
  const firstInvoke = attempts.filter((attempt) => attempt.endsWith("/invoke") || attempt.endsWith("/info"));
  expect(firstInvoke[0]).toBe(`${UNREACHABLE}/info`);
  expect(attempts).toContain(`${REACHABLE}/invoke`);

  attempts.length = 0;
  await node.kv.get("probe");
  expect(attempts.some((attempt) => attempt.startsWith(UNREACHABLE))).toBe(false);
  expect(attempts).toContain(`${REACHABLE}/invoke`);
});
