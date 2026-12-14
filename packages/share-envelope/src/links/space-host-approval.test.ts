import { describe, expect, test } from "bun:test";
import { ed25519 } from "@noble/curves/ed25519";
import {
  buildSpaceHostApprovalSpec,
  checkSpaceHostResultBinding,
  generateRelayKey,
  parseApprovalRequest,
  signerFromSeed,
  type SpaceHostApprovalPayload,
} from "./index.js";

const ADDRESS = "0xd559CcD9eB87C530A9A349262669386dE93cF412";
const OWNER_DID = `did:pkh:eip155:1:${ADDRESS}`;
const PAYLOAD: SpaceHostApprovalPayload = {
  spaceId: `tinycloud:pkh:eip155:1:${ADDRESS}:photos`,
  nodeOrigin: "https://node.example.com",
  nodeDid: "did:key:z6MkhaXgBZDvotDkL5257faiztiGiC2QtKLGpbnnEGta2doK",
};

const seed = new Uint8Array(32).fill(6);
const signer = signerFromSeed(seed);
const relay = generateRelayKey();

function request(overrides: Record<string, unknown> = {}, payload: Record<string, unknown> = PAYLOAD) {
  const spec = buildSpaceHostApprovalSpec({
    requesterDid: signer.did,
    requesterPublicJwk: { kty: "OKP", crv: "Ed25519", x: Buffer.from(ed25519.getPublicKey(seed)).toString("base64url") },
    payload: PAYLOAD,
  });
  return {
    ...spec,
    resultEncryptionPublicJwk: relay.publicJwk,
    context: { kind: "space-host", version: 1, payload },
    ...overrides,
  };
}
const parse = (value: unknown) => parseApprovalRequest(value, { issuer: signer.did });

describe("space-host approval request spec (TC-4651)", () => {
  test("one key is issuer and target, and the request carries no permissions", () => {
    const parsed = parse(request());
    expect(parsed.issuer).toBe(signer.did);
    expect(parsed.targetDid).toBe(signer.did);
    expect(parsed.requesterDid).toBeUndefined();
    expect(parsed.permissions).toEqual([]);
    expect(parsed.nodeOrigin).toBe(PAYLOAD.nodeOrigin);
    expect(parsed.context).toEqual({ kind: "space-host", version: 1, payload: PAYLOAD });
  });

  test.each([
    ["permissions", request({ permissions: [{ service: "tinycloud.kv", space: "default", path: "", actions: ["tinycloud.kv/get"] }] })],
    ["its own words", request({ reason: "Host it" })],
    ["another server address", request({ nodeOrigin: "https://other.example.com" })],
    ["an unknown payload field", request({}, { ...PAYLOAD, note: "x" })],
    ["a missing payload field", request({}, { spaceId: PAYLOAD.spaceId, nodeOrigin: PAYLOAD.nodeOrigin })],
    ["a server address with a path", request({ nodeOrigin: "https://node.example.com/x" }, { ...PAYLOAD, nodeOrigin: "https://node.example.com/x" })],
    ["a space id with a path", request({}, { ...PAYLOAD, spaceId: `${PAYLOAD.spaceId}/kv` })],
    ["a server key that is not a did:key", request({}, { ...PAYLOAD, nodeDid: "did:web:node.example.com" })],
    ["an unknown version", request({ context: { kind: "space-host", version: 2, payload: PAYLOAD } })],
  ])("refuses a request with %s", (_label, value) => {
    expect(() => parse(value)).toThrow();
  });

  test("the builder refuses an invalid payload", () => {
    expect(() => buildSpaceHostApprovalSpec({
      requesterDid: signer.did,
      requesterPublicJwk: { kty: "OKP", crv: "Ed25519", x: "x" },
      payload: { ...PAYLOAD, spaceId: "photos" },
    })).toThrow("invalid space host payload");
  });
});

describe("space-host approval result binding (TC-4651)", () => {
  const expected = { requestId: "a".repeat(26), bodyCid: "bafybody", request: { issuer: signer.did, targetDid: signer.did }, ownerDid: OWNER_DID };
  const result = {
    resultVersion: 1, kind: "space-host", requestId: expected.requestId, requestDigest: "bafybody",
    requesterDid: signer.did, targetDid: signer.did, ownerDid: OWNER_DID, siwe: "message", signature: `0x${"a".repeat(130)}`,
  };

  test("accepts the answer to this request", () => {
    expect(checkSpaceHostResultBinding(result, expected)).toEqual({ ownerDid: OWNER_DID, siwe: "message", signature: result.signature });
  });

  test.each([
    ["kind", "registry-publish"],
    ["requestId", "b".repeat(26)],
    ["requestDigest", "bafyother"],
    ["requesterDid", "did:key:other"],
    ["targetDid", "did:key:other"],
    ["ownerDid", `did:pkh:eip155:1:0x${"1".repeat(40)}`],
    ["siwe", ""],
    ["signature", "0x12"],
  ])("refuses another %s", (field, value) => {
    expect(() => checkSpaceHostResultBinding({ ...result, [field]: value }, expected)).toThrow(field);
  });

  test("refuses unknown fields", () => {
    expect(() => checkSpaceHostResultBinding({ ...result, delegation: {} }, expected)).toThrow("unknown fields");
  });
});
