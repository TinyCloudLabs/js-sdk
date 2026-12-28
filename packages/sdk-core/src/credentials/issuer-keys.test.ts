import { expect, test } from "bun:test";
import { ed25519 } from "@noble/curves/ed25519";
import golden from "../../test-fixtures/opencredentials-v1/golden-descriptor-digests.json";
import { CREDENTIALS_ORG_KEYS as FROM_HELD, parseIssuerSet } from "../held-credentials";
import { CREDENTIALS_ORG_KEYS } from "./credentials-org-keys";
import { canonicalDigest, encodeBase64Url } from "./digest";
import { credentialsOrgKeyAt, issuerKeyAt } from "./issuer-keys";
import type { IssuerVerificationKey } from "./types";

const KID = "did:web:issuer.example#controller";
const CUT = "2027-01-12T15:00:00Z", cut = Date.parse(CUT);
const x = (seed: number) => encodeBase64Url(ed25519.getPublicKey(new Uint8Array(32).fill(seed)));
const key = (seed: number, validFrom: string, validUntil: string, more: object = {}): IssuerVerificationKey =>
  ({ kid: KID, alg: "EdDSA", jwk: { kty: "OKP", crv: "Ed25519", x: x(seed) }, validFrom, validUntil, ...more }) as IssuerVerificationKey;
const first = key(1, "2020-01-01T00:00:00Z", CUT), second = key(2, CUT, "2100-01-01T00:00:00Z");
const at = (instant: number, keys: readonly IssuerVerificationKey[] = [first, second]) => issuerKeyAt(keys, KID, new Date(instant))?.jwk.x;

test("exactly one key counts at any instant, whatever the order of the list", () => {
  for (const keys of [[first, second], [second, first]]) {
    expect(at(cut - 1, keys)).toBe(x(1));
    expect(at(cut, keys)).toBe(x(2));
  }
  expect(at(Date.parse("2019-12-31T23:59:59Z"))).toBeUndefined();
  expect(at(Date.parse("2100-01-01T00:00:00Z"))).toBeUndefined();
  expect(issuerKeyAt([first, second], "did:web:issuer.example#other", new Date(cut))).toBeUndefined();
});

test("the pinned credentials.org keys: one name, whole seconds, no gap, locked", () => {
  expect(credentialsOrgKeyAt(new Date("2026-12-27T00:00:00Z"))?.jwk.x).toBe("eEJI4xEobto4HtQ7Pg9R1vBOwcpfGRTlXDG5QfqLnGQ");
  expect(FROM_HELD).toEqual(CREDENTIALS_ORG_KEYS);
  expect(Object.isFrozen(CREDENTIALS_ORG_KEYS)).toBe(true);
  CREDENTIALS_ORG_KEYS.forEach((pinned, index) => {
    expect(pinned.kid).toBe("did:web:issuer.credentials.org#controller");
    expect(Object.isFrozen(pinned) && Object.isFrozen(pinned.jwk)).toBe(true);
    // A credential's own dates are whole seconds, so a change inside a second would refuse the credentials of that second.
    for (const date of [pinned.validFrom, pinned.validUntil]) expect(date).toMatch(/^\d{4}-\d\d-\d\dT\d\d:\d\d:\d\dZ$/);
    if (index > 0) expect(pinned.validFrom).toBe(CREDENTIALS_ORG_KEYS[index - 1]!.validUntil);
    expect(credentialsOrgKeyAt(new Date(pinned.validFrom))).toBe(pinned);
  });
  // The same list makes an issuer set.
  const issuers = CREDENTIALS_ORG_KEYS.map(({ kid, alg, jwk, validFrom, validUntil }) => ({
    issuerDid: "did:web:issuer.credentials.org", kid, alg, publicKey: jwk.x, vcts: ["opencredentials.email/v1"], profiles: ["tinycloud.email-held/v1"], notBefore: validFrom, retiredAt: null, notAfter: validUntil,
  }));
  expect(() => parseIssuerSet({ format: "tinycloud.credentials-issuers/v1", version: 1, issuers }, { didMethods: { issuer: ["web"] } })).not.toThrow();
});

test("a descriptor names the issuer's key and doesn't hold it, so its digest outlives a key change", async () => {
  expect(golden.vectors.length).toBeGreaterThan(0);
  for (const { descriptor, digest } of golden.vectors) {
    expect(await canonicalDigest(descriptor)).toBe(digest);
    expect(Object.keys(descriptor.issuer).sort()).toEqual(["did", "kid", "origin"]);
    for (const pinned of CREDENTIALS_ORG_KEYS) expect(JSON.stringify(descriptor)).not.toContain(pinned.jwk.x);
  }
});

test("a retired key never counts, and the other key of its name still does", () => {
  const retired = { ...first, retiredAt: "2027-01-12T14:00:00Z" };
  expect(at(cut - 7_200_000, [retired, second])).toBeUndefined();
  expect(at(cut - 1, [retired, second])).toBeUndefined();
  expect(at(cut, [retired, second])).toBe(x(2));
});

test("a list with anything unclear in it is refused as a whole", () => {
  const refused = (...keys: unknown[]) => expect(() => at(cut, keys as IssuerVerificationKey[])).toThrow("Issuer metadata key is invalid");
  refused();
  refused(first, { ...second, validFrom: "2027-01-12T14:59:59Z" }); // overlap
  refused(second, second);
  refused({ ...second, retiredAt: CUT }, { ...second, retiredAt: CUT });
  for (const date of [undefined, null, "", "bad", 2027, "2027-01-12", "2027-01-12T15:00:00", "2027-01-12T15:00:00+00:00", "2027-02-30T00:00:00Z"]) {
    refused(second, { ...first, validFrom: date });
    refused(second, { ...first, validUntil: date });
    if (date !== undefined) refused(second, { ...first, retiredAt: date });
  }
  const { validUntil: _, ...endless } = first;
  refused(second, endless);
  refused(second, { ...first, validUntil: first.validFrom });
  refused(second, { ...first, retiredAt: "2028-01-01T00:00:00Z" });
  refused(second, { ...first, alg: "ES256K" });
  refused(second, { ...first, jwk: { ...first.jwk, crv: "X25519" } });
  refused(second, { ...first, jwk: { ...first.jwk, x: "AQ" } });
  for (const kid of ["controller", "#controller", "foo#bar", "did:web:Issuer.example#controller"]) refused(second, { ...first, kid });
  refused(second, { ...first, note: "" });
  refused(second, null);
  expect(() => at(Number.NaN)).toThrow("verification time");
  expect(() => issuerKeyAt([first], KID, cut as unknown as Date)).toThrow("verification time");
});

test("no example key is pinned", () => {
  // The key that review copies carry. It never signs anything, so a build that pins it isn't for release.
  const EXAMPLE_KEY = "fB73NuFDR0w7yufe-VNOlP5IKdp0lgWhveqwOwS6LSw";
  expect(CREDENTIALS_ORG_KEYS.map((pinned) => pinned.jwk.x)).not.toContain(EXAMPLE_KEY);
});
