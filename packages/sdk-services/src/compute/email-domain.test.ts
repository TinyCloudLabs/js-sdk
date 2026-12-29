import { afterEach, beforeEach, expect, setSystemTime, spyOn, test } from "bun:test";
import { ed25519 } from "@noble/curves/ed25519";
import { askEmailDomain, emailDomainRequest, verifyComputeExecutionReceipt, type EmailDomainApproval, type EmailDomainCaller } from "./index";
// Exact synthetic node wire contract, tinycloud-node 35a62e1, never runtime metadata.
import f from "./fixtures/email-domain.fixture.json";

beforeEach(() => setSystemTime(new Date(f.now)));
afterEach(() => setSystemTime());

const signer = {
  did: f.asker.did,
  sign: async (bytes: Uint8Array) => ed25519.sign(bytes, Buffer.from(f.asker.privateKeyHex, "hex")),
};
const info = { nodeId: f.node, features: ["compute-v1", f.infoFeature] };
const terms = { domains: f.approval.content.inputSchema.properties.domain.enum, maxDailyCalls: 10, expiresAt: f.toSite.expiresAt };
const nonceFor = (which: "yes" | "no") => spyOn(crypto, "randomUUID").mockReturnValue(
  f[which].call.payload.nnc as `${string}-${string}-${string}-${string}-${string}`,
);

function site(onInvoke: (init: RequestInit) => Response): EmailDomainCaller {
  return { signer, fetch: async (url, init) => {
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
    else await expect(result).rejects.toMatchObject({ code: "PRESENTATION_UNAVAILABLE" });
  } finally { nonce.mockRestore(); }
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
  const caller = { signer, fetch: async () => { requests++; return Response.json(info); } };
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
