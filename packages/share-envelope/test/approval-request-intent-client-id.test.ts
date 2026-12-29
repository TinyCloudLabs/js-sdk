import { describe, expect, test } from "bun:test";
import { canonicalize } from "../src/jcs.js";
import { fromBase64Url } from "../src/bytes.js";
import {
  buildRegistryPublishApprovalSpec, buildSpaceHostApprovalSpec, createApprovalRequest, isApprovalClientId, linkIssuerPublicKey,
  openLinkRecord, parseApprovalRequest, parseLink, resolveApprovalRequest, signerFromSeed,
  type LinkRecord, type LinkSigner, type OpenKeyApprovalRequestV1,
} from "../src/links/index.js";
import published from "./vectors/approval-requests-1.8.0.json";

const now = Date.parse("2026-12-28T12:00:00.000Z");
const target = signerFromSeed(new Uint8Array(32).fill(17));
const requester = signerFromSeed(new Uint8Array(32).fill(18));
const publicJwk = (did: string) => ({ kty: "OKP" as const, crv: "Ed25519" as const, x: Buffer.from(linkIssuerPublicKey(did)!).toString("base64url") });
const resultEncryptionPublicJwk = { kty: "EC" as const, crv: "P-256" as const,
  x: "0OgHreTz-Zdfp0tyUAPyVrMOo0R-wnEsnksE8logVS0", y: "-H5N_BfD1_AVu1JmXf9P-g1Xw7l6Y9SKCnjUuv99nDs" };
const actions = ["tinycloud.kv/get", "tinycloud.kv/list", "tinycloud.kv/put"];
/** Without `requesterDid`: the target key asks for itself. */
const own: OpenKeyApprovalRequestV1 = {
  issuer: target.did, requestVersion: 1, targetDid: target.did, targetPublicJwk: publicJwk(target.did), nodeOrigin: "https://node.example",
  permissions: ["artifacts/", "xyz.tinycloud.share/shares/"].map((path) => ({ service: "tinycloud.kv", space: "default", path, actions })),
  grantLifetimeSeconds: 2_592_000, resultEncryptionPublicJwk,
};
const request: OpenKeyApprovalRequestV1 = { ...own, issuer: requester.did, requesterDid: requester.did };
const intent = { kind: "public-links" as const, version: 1 as const };
const clientId = "mcp_0123456789abcdef0123456789abcdef";
const registryPublish = { ...buildRegistryPublishApprovalSpec({
  requesterDid: requester.did, targetDid: target.did, targetPublicJwk: publicJwk(target.did), nodeOrigin: "https://node.example",
  payload: { version: 2, subject: "did:pkh:eip155:1:0x00000000000000000000000000000000C0FFEE01", nodes: [], spaces: [],
    encryptionNode: null, updated_at: "2026-12-28T12:00:00.000Z", sequence: 1 },
}), resultEncryptionPublicJwk };

const parse = (value: unknown) => parseApprovalRequest(value, { issuer: (value as OpenKeyApprovalRequestV1).issuer });
const refused = (value: unknown) =>
  expect(() => parse(value)).toThrow(expect.objectContaining({ code: "body_validation_failed" }));

const apiOrigin = "https://api.tinycloud.xyz";
const openkeyOrigin = "https://openkey.example";

/** Sign `value` as a real link and return what a reader gets: the signed bytes and the parsed request. */
async function signAndOpen(value: OpenKeyApprovalRequestV1, issuerKey: LinkSigner) {
  let record: LinkRecord | undefined;
  const fetchStub = Object.assign(async (_url: string | URL | Request, init?: RequestInit) => {
    if (init?.method === "POST") {
      record = JSON.parse(String(init.body)) as LinkRecord;
      return Response.json({ id: "abcdefghijklmnopqrstuvwxyz", expiresAt: record.header.expiresAt }, { status: 201 });
    }
    const { body, ...signed } = record!;
    return new Response(Uint8Array.from(fromBase64Url(body)), { status: 200, headers: {
      "Content-Type": "application/octet-stream", "X-Link-Record": Buffer.from(canonicalize(signed)).toString("base64url") } });
  }, { preconnect: fetch.preconnect }) as typeof fetch;
  const created = await createApprovalRequest({ request: value, issuerKey, apiOrigin, openkeyOrigin, now, fetch: fetchStub });
  const { key } = parseLink(created.link, { trustedOrigins: [openkeyOrigin] });
  const opened = await openLinkRecord(created.record, key, { now });
  const resolved = await resolveApprovalRequest(created.link, { trustedOrigins: [openkeyOrigin], apiOrigin, now, fetch: fetchStub });
  return { bytes: new TextDecoder().decode(opened.plaintext), request: resolved.request };
}

describe("intent", () => {
  test("goes with a requesterDid and permissions, and grants nothing itself", () => {
    const parsed = parse({ ...request, intent });
    expect(parsed).toEqual({ ...request, intent });
    expect(parsed.permissions).toEqual(request.permissions);
  });

  test.each<[string, Partial<OpenKeyApprovalRequestV1>]>([
    ["purpose task", { purpose: "task" }],
    ["a suggested lifetime", { suggestedLifetimeSeconds: 86_400 }],
    ["an approval code", { resultDelivery: "code" }],
    ["a reason", { reason: "Make public links" }],
    ["a clientId", { clientId }],
  ])("is allowed beside %s", (_name, fields) => {
    expect(parse({ ...request, intent, ...fields })).toEqual({ ...request, intent, ...fields });
  });

  test.each<[string, OpenKeyApprovalRequestV1]>([
    ["without a requesterDid", own],
    ["without permissions", { ...request, permissions: [] }],
    ["beside a context", registryPublish],
    ["beside a context with permissions", { ...registryPublish, permissions: request.permissions }],
    ["beside a renewal", { ...request, renewal: { version: 1, leaseLifetimeSeconds: 7_776_000 } }],
    ["beside a standing purpose", { ...request, purpose: "standing" }],
  ])("is refused %s", (_name, value) => {
    refused({ ...value, intent });
  });

  test("changes nothing for a request without it: own key, context, renewal and standing purpose stay valid", () => {
    expect(parse(own)).toEqual(own);
    expect(parse(registryPublish)).toEqual(registryPublish);
    for (const fields of [{ renewal: { version: 1 as const, leaseLifetimeSeconds: 7_776_000 } }, { purpose: "standing" as const }]) {
      expect(parse({ ...request, ...fields })).toEqual({ ...request, ...fields });
    }
  });

  test.each([
    ["another kind", { ...intent, kind: "private-links" }],
    ["another version", { ...intent, version: 2 }],
    ["no version", { kind: "public-links" }],
    ["an extra field", { ...intent, days: 30 }],
    ["a string", "public-links"],
    ["null", null],
  ])("with %s is refused", (_name, value) => {
    refused({ ...request, intent: value });
  });
});

describe("clientId", () => {
  test.each<[string, OpenKeyApprovalRequestV1]>([
    ["a permission request", request],
    ["a renewable request", { ...request, purpose: "standing", renewal: { version: 1, leaseLifetimeSeconds: 7_776_000 } }],
    ["a context request with a requesterDid", registryPublish],
  ])("is allowed on %s", (_name, value) => {
    expect(parse({ ...value, clientId })).toEqual({ ...value, clientId });
  });

  test("is refused without a requesterDid", () => {
    refused({ ...own, clientId });
    const spaceHost = { ...buildSpaceHostApprovalSpec({ requesterDid: target.did, requesterPublicJwk: publicJwk(target.did), payload: {
      spaceId: "tinycloud:pkh:eip155:1:0x00000000000000000000000000000000C0FFEE01:photos", nodeOrigin: "https://node.example", nodeDid: target.did,
    } }), resultEncryptionPublicJwk };
    expect(parse(spaceHost).context?.kind).toBe("space-host");
    refused({ ...spaceHost, clientId });
  });

  test.each([
    ["one character", "a"],
    ["512 characters", "a".repeat(512)],
    ["every allowed punctuation mark", "Az09_.~:/?=&-"],
    ["an address", "https://app.example/oauth/client?id=1&v=2"],
    ["a name set by hand", "tinycloud-one"],
  ])("accepts %s", (_name, value) => {
    expect(isApprovalClientId(value)).toBe(true);
    expect(parse({ ...request, clientId: value }).clientId).toBe(value);
  });

  test.each([
    ["no characters", ""],
    ["513 characters", "a".repeat(513)],
    ["a space", "my app"],
    ["a trailing line break", "app\n"],
    ["a letter outside ASCII", "café"],
    ["a fragment", "https://app.example/#id"],
    ["a percent escape", "app%20one"],
    ["markup", "<b>app</b>"],
  ])("refuses %s", (_name, value) => {
    expect(isApprovalClientId(value)).toBe(false);
    refused({ ...request, clientId: value });
  });

  test.each([["a number", 42], ["null", null], ["a list", [clientId]]])("refuses %s", (_name, value) => {
    refused({ ...request, clientId: value });
  });
});

test("a reader refuses the whole request over a field it does not know, at the top level and inside the intent", () => {
  refused({ ...request, unknownField: clientId });
  refused({ ...request, intent: { ...intent, unknownField: true } });
});

test("both fields are in the signed bytes and reach the reader", async () => {
  const opened = await signAndOpen({ ...request, intent, clientId }, requester);
  expect(opened.request).toEqual({ ...request, intent, clientId });
  expect(JSON.parse(opened.bytes)).toEqual({ ...request, intent, clientId });
});

describe("a request signed by the published 1.8.0", () => {
  test.each([["with the required fields only", published.plain, target], ["with every optional field", published.everyField, requester]] as const)(
    "%s opens here, and signing it here gives the same bytes", async (_name, vector, issuerKey) => {
      const opened = await openLinkRecord(vector.record as LinkRecord, fromBase64Url(vector.key), { now: published.now });
      const parsed = parse(opened.value);
      expect(parsed).toEqual(vector.request as OpenKeyApprovalRequestV1);
      expect("intent" in parsed || "clientId" in parsed).toBe(false);
      expect((await signAndOpen(vector.request as OpenKeyApprovalRequestV1, issuerKey)).bytes).toBe(new TextDecoder().decode(opened.plaintext));
    });
});
