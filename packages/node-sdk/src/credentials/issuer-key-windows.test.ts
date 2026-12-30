import { expect, test } from "bun:test";
import { createPrivateKey, sign } from "node:crypto";
import type { IssuerVerificationKey } from "@tinycloud/sdk-core";
import { createStoredCredentialRecord, credentialRequirementDigest } from "@tinycloud/sdk-core";
import { acquireEmailProofWithIssuerKeys, completeEmailProofWithIssuerKeys, createEd25519HolderSigner, emailProofRequirement, requestEmailProofCode, verifyStoredWithIssuerKeys } from "./email-proof";
import { createHeldWitness, testAccountHolder } from "./test-support/held-witness";
import { generateHolderKey, makeWitness } from "./test-support/witness-stub.mjs";

// An issuer may replace its key and keep the name (kid). Each key then counts only inside its own window.
const ADDRESS = "alice@example.com";
const CODE = "12345678";
const iso = (at: number) => new Date(at).toISOString();
const other = (key: IssuerVerificationKey): IssuerVerificationKey => ({ ...(makeWitness().issuerKeys[0] as IssuerVerificationKey), kid: key.kid });
/** `a` counts until `cut`, `b` from then on. */
const change = (a: IssuerVerificationKey, b: IssuerVerificationKey, cut: number): readonly IssuerVerificationKey[] =>
  [{ ...a, validUntil: iso(cut) }, { ...b, validFrom: iso(cut), validUntil: "2100-01-01T00:00:00Z" }];

function ticketHolder() {
  const holderKey = generateHolderKey();
  const privateKey = createPrivateKey({ key: holderKey.jwk, format: "jwk" });
  return createEd25519HolderSigner(holderKey.bare, async (bytes) => new Uint8Array(sign(null, bytes, privateKey)));
}

test("ticket credential: the first key before the change, only the second from then on", async () => {
  const holder = ticketHolder(), witness = makeWitness({ code: CODE });
  const signer: IssuerVerificationKey = witness.issuerKeys[0];
  const acquire = (keys: readonly IssuerVerificationKey[]) =>
    acquireEmailProofWithIssuerKeys({ address: ADDRESS, holder, fetch: witness.fetch as typeof globalThis.fetch, getCode: async () => CODE }, keys);
  const later = Date.now() + 3_600_000, earlier = Date.now() - 60_000;
  expect((await acquire(change(signer, other(signer), later))).status).toBe("issued");
  expect((await acquire(change(other(signer), signer, earlier))).status).toBe("issued");
  await expect(acquire(change(signer, other(signer), earlier))).rejects.toMatchObject({ code: "CREDENTIAL_INVALID" });
  await expect(acquire(change(other(signer), signer, later))).rejects.toMatchObject({ code: "CREDENTIAL_INVALID" });
});

test("a stored ticket credential is judged by the key that counts at the time asked about", async () => {
  const holder = ticketHolder(), witness = makeWitness({ code: CODE });
  const signer: IssuerVerificationKey = witness.issuerKeys[0];
  const acquisition = await acquireEmailProofWithIssuerKeys({ address: ADDRESS, holder, fetch: witness.fetch as typeof globalThis.fetch, getCode: async () => CODE }, [signer]);
  if (acquisition.status !== "issued") throw new Error("not issued");
  const { result } = acquisition, requirement = emailProofRequirement(ADDRESS);
  const base = await createStoredCredentialRecord({ verified: result.verified as never, ownerDid: holder.did, requirement, requirementDigest: await credentialRequirementDigest(requirement), storedAt: iso(Date.now()) });
  const record = { ...base, subjectDid: result.envelope.subjectDid, descriptor: result.descriptor };
  const cut = Date.parse(record.issuedAt) + 60_000;
  const verify = (at: number) => verifyStoredWithIssuerKeys({ record, requirement, holderDid: holder.did, now: new Date(at) }, change(signer, other(signer), cut));
  expect((await verify(cut - 1)).credentialId).toBe(record.credentialId);
  await expect(verify(cut)).rejects.toMatchObject({ code: "VERIFICATION_FAILED" });
});

test("saved account credential: the first key before the change, only the second from then on, and nothing unclear", async () => {
  const T0 = Date.parse("2026-10-30T06:53:00Z");
  const holder = testAccountHolder("0xac0974bec39a17e36ba4a6b4d238ff944bacb478cbed5efcae784d7bf4f2ff80");
  const complete = async (pins: (signer: IssuerVerificationKey) => readonly IssuerVerificationKey[]) => {
    const witness = createHeldWitness({ serverClock: () => T0 });
    const options = { fetch: witness.fetch, now: () => new Date(T0), allowHeldProfile: true as const };
    const pending = await requestEmailProofCode({ address: ADDRESS, holder, profile: "tinycloud.email-held/v1", ...options });
    return completeEmailProofWithIssuerKeys({ pending, code: CODE, holder, ...options }, pins(witness.issuerKeys[0]!));
  };
  const invalid = { code: "CREDENTIAL_INVALID" };
  expect((await complete((k) => change(k, other(k), T0 + 60_000))).verified.claims.email).toBe(ADDRESS);
  expect((await complete((k) => change(other(k), k, T0))).verified.claims.email).toBe(ADDRESS);
  await expect(complete((k) => change(k, other(k), T0))).rejects.toMatchObject(invalid);
  await expect(complete((k) => change(other(k), k, T0 + 60_000))).rejects.toMatchObject(invalid);
  await expect(complete((k) => [{ ...k, validUntil: "bad" }])).rejects.toMatchObject(invalid);
  await expect(complete((k) => [{ ...k, retiredAt: iso(T0) }])).rejects.toMatchObject(invalid);
  await expect(complete((k) => [k, { ...other(k), validFrom: iso(T0) }])).rejects.toMatchObject(invalid);
});
