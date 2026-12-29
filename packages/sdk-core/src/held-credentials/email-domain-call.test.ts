import { afterEach, beforeEach, expect, setSystemTime, spyOn, test } from "bun:test";
import { ed25519 } from "@noble/curves/ed25519";
import { functionCidFromWasm, verifyComputeExecutionReceipt, COMPUTE_RECEIPT_DOMAIN } from "@tinycloud/sdk-services/compute";
import { canonicalize } from "@tinycloud/sdk-services/encryption";
import { signingDidKeyFromPublicKey } from "@tinycloud/sdk-services/signing/resource";
import { askEmailDomain } from "./verify";
import { emailDomainRequest, type EmailDomainApproval, type EmailDomainCaller } from "./email-domain";
import { sha256 } from "./crypto";
import { asciiBytes, bytesToHex, encodeBase64Url } from "./encoding";
import * as metadata from "./email-domain-issuers";
import { sdHash } from "./credential";
// Exact synthetic node wire contract, tinycloud-node 920657e, never runtime metadata.
import f from "./fixtures/email-domain.fixture.json";

beforeEach(() => setSystemTime(new Date(f.now)));
afterEach(() => setSystemTime());

const signer = {
  did: f.asker.did,
  sign: async (bytes: Uint8Array) => ed25519.sign(bytes, Buffer.from(f.asker.privateKeyHex, "hex")),
};
const info = { nodeId: f.node, features: ["compute-v1", f.infoFeature] };
const terms = { domains: f.approval.content.inputSchema.properties.domain.enum, maxDailyCalls: 10, expiresAt: f.toSite.expiresAt };
const siteOrigin = "https://app.example";
function nonceFor(which: "yes" | "no") {
  const entropy = Buffer.from(f[which].call.payload.nnc.replaceAll("-", ""), "hex");
  return spyOn(crypto, "getRandomValues").mockImplementation(bytes => {
    if (!(bytes instanceof Uint8Array) || bytes.length !== entropy.length) throw Error("unexpected entropy request");
    bytes.set(entropy);
    return bytes;
  });
}

function site(onInvoke: (init: RequestInit) => Response): EmailDomainCaller {
  return { signer, siteOrigin, fetch: async (url, init) => {
    expect(init?.redirect).toBe("error");
    if (url === `${f.toSite.nodeUrl}/info`) return Response.json(info);
    expect(url).toBe(f.toSite.nodeUrl + f.no.call.path);
    expect(init?.method).toBe("POST");
    return onInvoke(init!);
  } };
}

test("only fixed consent terms; exact domain, daily limit and end", () => {
  expect(emailDomainRequest(terms)).toEqual({ templateId: "email-domain.v1", ...terms });
  for (const domain of f.domains.valid) expect(emailDomainRequest({ ...terms, domains: [domain] }).domains).toEqual([domain]);
  for (const domain of [...f.domains.invalid, "acme.1a", "a".repeat(64) + ".example", "acme.org\n"]) {
    expect(() => emailDomainRequest({ ...terms, domains: [domain] })).toThrow();
  }
  for (const domains of [[], ["acme.org", "acme.org"], Array.from({ length: 9 }, (_, i) => `d${i}.example`)]) {
    expect(() => emailDomainRequest({ ...terms, domains })).toThrow();
  }
  for (const maxDailyCalls of [0, 101, 2.5, NaN]) expect(() => emailDomainRequest({ ...terms, maxDailyCalls })).toThrow();
  for (const expiresAt of [f.now, "2027-02-31T00:00:00Z", "2027-02-01T00:10:00Z", "soon"]) {
    expect(() => emailDomainRequest({ ...terms, expiresAt })).toThrow();
  }
});

for (const which of ["yes", "no"] as const) test(`exact ${which} call and signed receipt`, async () => {
  const sample = f[which];
  const nonce = nonceFor(which);
  try {
    const result = askEmailDomain(f.toSite, JSON.parse(sample.call.body).domain, site(init => {
      expect(init.body).toBe(sample.call.body);
      expect(new Headers(init.headers).get("Authorization")).toBe(sample.call.authorization);
      return Response.json(sample.answer);
    }));
    if (which === "no") expect(await result).toEqual({ answer: "no" });
    // No published entry on this release line admits the key-held profile.
    else await expect(result).rejects.toMatchObject({ code: "PRESENTATION_UNAVAILABLE" });
  } finally { nonce.mockRestore(); }
});

test("pinned signed yes binds the exact presentation bytes, site origin, profile and dated issuer", async () => {
  const nonce = nonceFor("yes");
  const issuers = spyOn(metadata, "publishedComputeEmailIssuers").mockReturnValue([f.issuer.new.entry]);
  const caller = site(() => Response.json(f.yes.answer));
  try {
    expect(await askEmailDomain(f.toSite, "acme.example", caller)).toEqual({ answer: "yes", proof: f.yes.answer.presentation });
    await expect(askEmailDomain(f.toSite, "acme.example", { ...caller, siteOrigin: "https://other.example" }))
      .rejects.toMatchObject({ code: "PRESENTATION_UNAVAILABLE" });
    const { presentationDigestHex: _digest, ...oldReceipt } = f.yes.answer.receipt;
    for (const answer of [
      { ...f.yes.answer, receipt: oldReceipt },
      { ...f.yes.answer, presentation: `${f.yes.answer.presentation}X` },
      { ...f.yes.answer, receipt: { ...f.yes.answer.receipt, presentationDigestHex: _digest.toUpperCase() } },
    ]) {
      await expect(askEmailDomain(f.toSite, "acme.example", site(() => Response.json(answer))))
        .rejects.toMatchObject({ code: "RECEIPT_INVALID" });
    }
    for (const entry of [f.issuer.old.entry, { ...f.issuer.new.entry, notAfter: f.now },
      { ...f.issuer.new.entry, profiles: ["tinycloud.email-held/v1"] }]) {
      issuers.mockReturnValue([entry]);
      await expect(askEmailDomain(f.toSite, "acme.example", caller)).rejects.toMatchObject({ code: "PRESENTATION_UNAVAILABLE" });
    }
  } finally { issuers.mockRestore(); nonce.mockRestore(); }
});

test("a signed receipt cannot move to another invocation or another caller input", async () => {
  const tokens: string[] = [];
  const caller = site(init => { tokens.push(new Headers(init.headers).get("Authorization")!); return Response.json(f.no.answer); });
  for (let i = 0; i < 2; i++) await expect(askEmailDomain(f.toSite, "acme.org", caller)).rejects.toMatchObject({ code: "RECEIPT_INVALID" });
  expect(tokens[0]).not.toBe(tokens[1]);
  const nonce = nonceFor("no");
  try {
    await expect(askEmailDomain(f.toSite, "acme.example", caller)).rejects.toMatchObject({ code: "RECEIPT_INVALID" });
    // The invocation token is identical; only the canonical HTTP body has changed.
    expect(tokens[2]).toBe(f.no.call.authorization);
  } finally { nonce.mockRestore(); }
});

test("invalid receipts, malformed replies, extra disclosures and normal errors are never no", async () => {
  const nonce = nonceFor("no");
  try {
    for (const body of [
      { ...f.no.answer, receipt: { ...f.no.answer.receipt, signature: f.yes.answer.receipt.signature } },
      { ...f.no.answer, receipt: { ...f.no.answer.receipt, nodeDid: f.asker.did } },
      { ...f.no.answer, presentation: f.yes.answer.presentation }, { ...f.no.answer, claims: {} },
      { ...f.no.answer, output: { match: true }, presentation: f.yes.answer.presentation },
      { output: { match: false } }, { output: {} }, null,
    ]) await expect(askEmailDomain(f.toSite, "acme.org", site(() => Response.json(body)))).rejects.toThrow();
    for (const { body, status } of f.errors) {
      await expect(askEmailDomain(f.toSite, "acme.org", site(() => Response.json(body, { status })))).rejects.toMatchObject({ status, message: "email-domain call failed" });
    }
  } finally { nonce.mockRestore(); }
});

test("bad five-field handoffs never reach the network; plain receipt ID rules stay unchanged", async () => {
  let requests = 0;
  const caller = { signer, siteOrigin, fetch: async () => { requests++; return Response.json(info); } };
  for (const change of [{ nodeUrl: "http://node.example" }, { nodeUrl: "https://node.example/path" },
    { spaceAlias: f.approval.space }, { bindingId: "ordinary" }, { approvalCid: "bad" },
    { expiresAt: f.now }, { space: f.approval.space }, { approvalCid: undefined }]) {
    await expect(askEmailDomain({ ...f.toSite, ...change } as EmailDomainApproval, "acme.org", caller)).rejects.toThrow();
  }
  const { approvalCid: _cid, ...short } = f.toSite;
  await expect(askEmailDomain(short as EmailDomainApproval, "acme.org", caller)).rejects.toThrow();
  await expect(askEmailDomain(f.toSite, "*.example", caller)).rejects.toThrow();
  expect(requests).toBe(0);
  expect(() => verifyComputeExecutionReceipt(f.no.answer.receipt, { nodeDid: f.node })).toThrow();
});

// Independent synthetic node for signed receipt variants; the shared node's private key is not needed.
const nodeSeed = new Uint8Array(32).fill(0x35);
const nodeId = signingDidKeyFromPublicKey(ed25519.getPublicKey(nodeSeed));
function signedNo(overrides: Record<string, string>, signatureExtra = false): EmailDomainCaller {
  return { signer, siteOrigin, fetch: async (url, init) => {
    if (url.endsWith("/info")) return Response.json({ ...info, nodeId });
    const jwt = new Headers(init?.headers).get("Authorization")!;
    const { signature: _sig, ...fields } = f.no.answer.receipt;
    const unsigned = { ...fields, invocationCid: functionCidFromWasm(asciiBytes(jwt)), nodeDid: nodeId, ...overrides };
    const value = encodeBase64Url(ed25519.sign(sha256(asciiBytes(COMPUTE_RECEIPT_DOMAIN + canonicalize(unsigned))), nodeSeed));
    return Response.json({ output: { match: false }, receipt: { ...unsigned, signature: {
      signerDid: nodeId, suite: "Ed25519", value, ...(signatureExtra ? { extra: true } : {}),
    } } });
  } };
}

test("a signed digest does not replace verifying the disclosure, holder signature, call nonce or freshness", async () => {
  const issuers = spyOn(metadata, "publishedComputeEmailIssuers").mockReturnValue([f.issuer.new.entry]);
  try {
    for (const mismatch of ["none", "nonce", "domain", "age", "future", "holder", "disclosures"] as const) {
      const domain = mismatch === "domain" ? "acme.org" : "acme.example";
      const caller: EmailDomainCaller = { signer, siteOrigin, fetch: async (url, init) => {
        if (url.endsWith("/info")) return Response.json({ ...info, nodeId });
        const invocationCid = functionCidFromWasm(asciiBytes(new Headers(init?.headers).get("Authorization")!));
        const sd = mismatch === "disclosures" ? f.credential.issued : f.credential.copy;
        const iat = Math.floor(Date.now() / 1000) + (mismatch === "age" ? -301 : mismatch === "future" ? 61 : 0);
        const kb = `${encodeBase64Url(asciiBytes(JSON.stringify({ alg: "EdDSA", typ: "kb+jwt" })))}.${encodeBase64Url(asciiBytes(JSON.stringify({
          aud: siteOrigin, iat, nonce: mismatch === "nonce" ? f.yes.call.invocationCid : invocationCid, sd_hash: sdHash(sd),
        })))}`;
        const seed = mismatch === "holder" ? nodeSeed : Buffer.from(f.credential.holder.privateKeyHex, "hex");
        const presentation = `${sd}${kb}.${encodeBase64Url(ed25519.sign(asciiBytes(kb), seed))}`;
        const { signature: _sig, ...fields } = f.yes.answer.receipt;
        const unsigned = { ...fields, invocationCid, nodeDid: nodeId,
          presentationDigestHex: bytesToHex(sha256(asciiBytes(presentation))),
          inputDigestHex: bytesToHex(sha256(asciiBytes(JSON.stringify({ domain })))) };
        const value = encodeBase64Url(ed25519.sign(sha256(asciiBytes(COMPUTE_RECEIPT_DOMAIN + canonicalize(unsigned))), nodeSeed));
        return Response.json({ output: { match: true }, presentation, receipt: { ...unsigned, signature: { signerDid: nodeId, suite: "Ed25519", value } } });
      } };
      const result = askEmailDomain(f.toSite, domain, caller);
      if (mismatch === "none") expect((await result).answer).toBe("yes");
      else await expect(result).rejects.toMatchObject({ code: "PRESENTATION_UNAVAILABLE" });
    }
  } finally { issuers.mockRestore(); }
});

test("even signed receipts must contain exactly the nonmatch fields and a fresh strict RFC3339 time", async () => {
  const refused: Record<string, string>[] = [
    { presentationDigestHex: "0".repeat(64) }, { other: "extra" }, { invokedAt: "January 1, 2027" },
    { invokedAt: "2027-02-31T00:10:00Z" }, { invokedAt: "2027-01-01T00:04:59.999Z" },
    { invokedAt: "2027-01-01T00:11:00.001Z" },
  ];
  for (const change of refused) {
    await expect(askEmailDomain(f.toSite, "acme.org", signedNo(change))).rejects.toMatchObject({ code: "RECEIPT_INVALID" });
  }
  await expect(askEmailDomain(f.toSite, "acme.org", signedNo({}, true))).rejects.toThrow();
  for (const invokedAt of ["2027-01-01T00:05:00Z", "2027-01-01T01:11:00+01:00"]) {
    expect(await askEmailDomain(f.toSite, "acme.org", signedNo({ invokedAt }))).toEqual({ answer: "no" });
  }
});

test("approval end is checked after signing before POST and on receipt of the response", async () => {
  const end = new Date(Date.parse(f.now) + 10_000);
  const approval = { ...f.toSite, expiresAt: end.toISOString() };
  let posts = 0;
  const delayedSigner = { ...signer, sign: async (bytes: Uint8Array) => {
    setSystemTime(end);
    return signer.sign(bytes);
  } };
  await expect(askEmailDomain(approval, "acme.org", { ...site(() => { posts++; return Response.json(f.no.answer); }), signer: delayedSigner })).rejects.toThrow();
  expect(posts).toBe(0);
  setSystemTime(new Date(f.now));
  const caller = signedNo({});
  const send = caller.fetch!;
  await expect(askEmailDomain(approval, "acme.org", { ...caller, fetch: async (url, init) => {
    const reply = await send(url, init);
    if (init?.method === "POST") setSystemTime(end);
    return reply;
  } })).rejects.toMatchObject({ code: "RECEIPT_INVALID" });
});

test("server-side site identity is required outside the handoff; invalid origins never send", async () => {
  let requests = 0;
  for (const origin of [undefined, "http://app.example", "https://app.example/", "https://user@app.example"]) {
    await expect(askEmailDomain(f.toSite, "acme.org", { signer, siteOrigin: origin,
      fetch: async () => { requests++; return Response.json(info); } })).rejects.toThrow();
  }
  expect(requests).toBe(0);
});

test("browser origin cannot be replaced by service configuration", async () => {
  const location = Object.getOwnPropertyDescriptor(globalThis, "location");
  Object.defineProperty(globalThis, "location", { configurable: true, value: new URL(siteOrigin) });
  try {
    await expect(askEmailDomain(f.toSite, "acme.org", { ...signedNo({}), siteOrigin: "https://other.example" }))
      .rejects.toMatchObject({ code: "INVALID_AUDIENCE" });
    expect(await askEmailDomain(f.toSite, "acme.org", { ...signedNo({}), siteOrigin: undefined })).toEqual({ answer: "no" });
  } finally {
    if (location) Object.defineProperty(globalThis, "location", location);
    else Reflect.deleteProperty(globalThis, "location");
  }
});
