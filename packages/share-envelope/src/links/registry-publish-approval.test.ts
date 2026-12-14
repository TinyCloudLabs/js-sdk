import { describe, expect, test } from "bun:test";
import { ed25519 } from "@noble/curves/ed25519";
import {
  buildRegistryPublishApprovalSpec,
  checkRegistryPublishResultBinding,
  generateRelayKey,
  parseApprovalRequest,
  signerFromSeed,
  type RegistryPublishApprovalPayload,
} from "./index.js";

function publicJwkFromSeed(seed: Uint8Array) {
  return {
    kty: "OKP" as const,
    crv: "Ed25519" as const,
    x: Buffer.from(ed25519.getPublicKey(seed)).toString("base64url"),
  };
}

const SUBJECT = "did:pkh:eip155:1:0xd559CcD9eB87C530A9A349262669386dE93cF412";
const NODE_DID = "did:key:z6MkhaXgBZDvotDkL5257faiztiGiC2QtKLGpbnnEGta2doK";
const NODE_URL = "https://node.tinycloud.xyz";

function samplePayload(): RegistryPublishApprovalPayload {
  return {
    version: 2,
    subject: SUBJECT,
    nodes: [{ did: NODE_DID, url: NODE_URL }],
    spaces: [
      {
        space: `tinycloud:pkh:eip155:1:0xd559ccd9eb87c530a9a349262669386de93cf412:credentials`,
        nodes: [{ did: NODE_DID, mode: "read-write" }],
      },
    ],
    encryptionNode: NODE_DID,
    updated_at: "2026-12-09T23:00:00.000Z",
    sequence: 1,
  };
}

describe("registry-publish approval request spec (TC-4651)", () => {
  test("builds and parses a valid registry-publish approval request with zero delegated permissions", () => {
    const seed = new Uint8Array(32).fill(3);
    const signer = signerFromSeed(seed);
    const relay = generateRelayKey();
    const spec = buildRegistryPublishApprovalSpec({
      targetDid: signer.did,
      targetPublicJwk: publicJwkFromSeed(seed),
      nodeOrigin: NODE_URL,
      payload: samplePayload(),
      grantLifetimeSeconds: 600,
    });
    const parsed = parseApprovalRequest(
      { ...spec, resultEncryptionPublicJwk: relay.publicJwk },
      { issuer: signer.did },
    );
    expect(parsed.permissions).toEqual([]);
    expect(parsed.context).toEqual({
      kind: "registry-publish",
      version: 1,
      payload: samplePayload(),
    });
    expect(parsed.grantLifetimeSeconds).toBe(600);
  });

  test("refuses a registry-publish request that also requests delegated permissions", () => {
    const seed = new Uint8Array(32).fill(4);
    const signer = signerFromSeed(seed);
    const relay = generateRelayKey();
    const spec = buildRegistryPublishApprovalSpec({
      targetDid: signer.did,
      targetPublicJwk: publicJwkFromSeed(seed),
      nodeOrigin: NODE_URL,
      payload: samplePayload(),
    });
    expect(() =>
      parseApprovalRequest(
        {
          ...spec,
          resultEncryptionPublicJwk: relay.publicJwk,
          permissions: [{ service: "tinycloud.kv", space: "default", path: "", actions: ["get"] }],
        },
        { issuer: signer.did },
      ),
    ).toThrow();
  });

  test("validates registry-publish result binding and rejects unknown fields or mismatched owner", () => {
    const validSig = `0x${"ab".repeat(65)}`;
    const expected = {
      requestId: "aaaaaaaaaaaaaaaaaaaaaaaaaa",
      bodyCid: "bafkreihdwdcefgh4dqkjv67uzcmw7ojee6xedzdetojuzjevtenxquvyku",
      request: { issuer: "did:key:z6MkRequester", targetDid: "did:key:z6MkRequester" },
      subject: SUBJECT,
    };

    const checked = checkRegistryPublishResultBinding(
      {
        resultVersion: 1,
        kind: "registry-publish",
        requestId: expected.requestId,
        requestDigest: expected.bodyCid,
        requesterDid: expected.request.issuer,
        targetDid: expected.request.targetDid,
        ownerDid: SUBJECT.toLowerCase(),
        signature: validSig,
      },
      expected,
    );
    expect(checked).toEqual({ ownerDid: SUBJECT.toLowerCase(), signature: validSig });

    expect(() =>
      checkRegistryPublishResultBinding(
        {
          resultVersion: 1,
          kind: "registry-publish",
          requestId: expected.requestId,
          requestDigest: expected.bodyCid,
          requesterDid: expected.request.issuer,
          targetDid: expected.request.targetDid,
          ownerDid: "did:pkh:eip155:1:0x0000000000000000000000000000000000000001",
          signature: validSig,
        },
        expected,
      ),
    ).toThrow(/ownerDid/);

    expect(() =>
      checkRegistryPublishResultBinding(
        {
          resultVersion: 1,
          kind: "registry-publish",
          requestId: expected.requestId,
          requestDigest: expected.bodyCid,
          requesterDid: expected.request.issuer,
          targetDid: expected.request.targetDid,
          ownerDid: SUBJECT,
          signature: validSig,
          extraField: true,
        },
        expected,
      ),
    ).toThrow(/unknown fields/);
  });
});
