// TC-4600: which requests count as secrets (short, 7-day-capped grants) and which as sensitive (no default renewal, a
// named lease of at most 30 days, never standing access).
import { expect, test } from "bun:test";
import { reachesSecrets, renewalChoiceFor, SECRET_GRANT_DEFAULT_EXPIRY, withoutDefaultRenewal } from "./renewal-lease.js";

const NETWORK = "urn:tinycloud:encryption:did:pkh:eip155:1:0x0000000000000000000000000000000000000001:default";
const kv = { service: "tinycloud.kv", space: "applications", path: "notes/", actions: ["tinycloud.kv/get"] };

test("secrets are a secrets-space entry or any decrypt other than a Share prefix; Share decrypt is sensitive but not secrets", () => {
  expect(SECRET_GRANT_DEFAULT_EXPIRY).toBe("1h");
  expect(reachesSecrets([kv])).toBe(false);
  expect(reachesSecrets([{ ...kv, space: "secrets" }])).toBe(true);
  expect(reachesSecrets([{ ...kv, space: "tinycloud:pkh:eip155:1:0xabc:secrets" }])).toBe(true);
  for (const path of [NETWORK, `${NETWORK}/secrets/openai_api_key`]) {
    expect(reachesSecrets([{ service: "tinycloud.encryption", space: "encryption", path, actions: ["tinycloud.encryption/decrypt"] }])).toBe(true);
  }
  const share = { service: "tinycloud.encryption", space: "encryption", path: `${NETWORK}/share/`, actions: ["tinycloud.encryption/decrypt"] };
  expect(reachesSecrets([share])).toBe(false);
  expect(withoutDefaultRenewal([share])).toBe(true);
});

test("a lease beside secrets is off by default and at most 30 days", () => {
  const secrets = [{ ...kv, space: "secrets" }];
  expect(renewalChoiceFor(undefined, secrets)).toBe(false);
  expect(renewalChoiceFor(30 * 86_400, secrets)).toBe(30 * 86_400);
  expect(() => renewalChoiceFor(31 * 86_400, secrets)).toThrow("at most 30 days");
  expect(renewalChoiceFor(undefined, [kv])).toBeUndefined();
});
