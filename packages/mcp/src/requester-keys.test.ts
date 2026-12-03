import { expect, test } from "bun:test";

import { signerFromJwk } from "@tinycloud/share-envelope/links";

import { REQUESTER_LABELS, deriveRequesterKey, requesterDidLines } from "./requester-keys.js";

const SECRET = "test-secret-that-is-at-least-thirty-two-bytes";

test("a requester key is the same on every start for one secret and address", () => {
  const first = deriveRequesterKey(SECRET, "hosted");
  expect(deriveRequesterKey(SECRET, "hosted")).toEqual(first);
  expect(first.did).toMatch(/^did:key:z6Mk[1-9A-HJ-NP-Za-km-z]{44}$/);
  // The JWK is a well-formed Ed25519 key whose public part is the DID.
  expect(signerFromJwk(first.jwk).did).toBe(first.did);
});

test("every address has its own requester key, and another secret has none of them", () => {
  const dids = REQUESTER_LABELS.map((label) => deriveRequesterKey(SECRET, label).did);
  expect(new Set(dids).size).toBe(REQUESTER_LABELS.length);
  const other = REQUESTER_LABELS.map((label) => deriveRequesterKey(`${SECRET}-rotated`, label).did);
  expect(other.some((did) => dids.includes(did))).toBe(false);
});

test("the printed lines hold public DIDs only", () => {
  const lines = requesterDidLines(SECRET);
  expect(lines).toEqual(REQUESTER_LABELS.map((label) => `${label} ${deriveRequesterKey(SECRET, label).did}`));
  for (const label of REQUESTER_LABELS) {
    const { jwk } = deriveRequesterKey(SECRET, label);
    expect(lines.join("\n")).not.toContain(jwk.d);
    expect(lines.join("\n")).not.toContain(SECRET);
  }
});
