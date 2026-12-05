import { expect, test } from "bun:test";

import { spawnSync } from "node:child_process";
import { fileURLToPath } from "node:url";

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

// The release workflow's `print_requester_dids` mode runs this script with the production secret, so what OpenKey
// is told to list comes from it: it must print the server's own DIDs and nothing else.
test("the workflow script prints exactly the server's DIDs, trimmed as the server trims the secret", () => {
  const script = fileURLToPath(new URL("../../../.github/scripts/print-requester-dids.mjs", import.meta.url));
  const run = (secret: string) =>
    spawnSync(process.execPath, [script], { env: { PATH: process.env.PATH ?? "", TC_MCP_STATE_SECRET: secret }, encoding: "utf8" });
  for (const secret of [SECRET, `${SECRET}\n`, ` ${SECRET} `]) {
    const result = run(secret);
    expect(result.status).toBe(0);
    expect(result.stderr).toBe("");
    expect(result.stdout).toBe(`${requesterDidLines(SECRET).join("\n")}\n`);
  }
  const short = run("too-short");
  expect(short.status).toBe(1);
  expect(short.stdout).toBe("");
  expect(short.stderr).not.toContain("too-short");
  expect(run("").status).toBe(1);
});
