import { describe, expect, test } from "bun:test";
import type { PermissionEntry } from "@tinycloud/node-sdk";
import { DEFAULT_RENEWAL_LEASE_SECONDS, MAX_RENEWAL_LEASE_SECONDS, SENSITIVE_MAX_RENEWAL_LEASE_SECONDS, renewalChoiceFor, renewalLeaseFor } from "./renewal-lease.js";

const DAY = 86_400;
const OWNER = "did:pkh:eip155:1:0x1111111111111111111111111111111111111111";
const plain: PermissionEntry = { service: "tinycloud.kv", space: "default", path: "courier/", actions: ["tinycloud.kv/get", "tinycloud.kv/put"] };
// The three shapes OpenKey holds to the 30-day cap that the CLI used to miss or only half see.
const sensitive: Array<[string, PermissionEntry]> = [
  ["kv on a secrets space", { service: "tinycloud.kv", space: `tinycloud:pkh:eip155:1:${OWNER.slice(-42)}:secrets`, path: "DEPLOY_KEY", actions: ["tinycloud.kv/get"] }],
  ["a share key", { service: "tinycloud.encryption", space: "encryption", path: `urn:tinycloud:encryption:${OWNER}:default/share/x`, actions: ["tinycloud.encryption/decrypt"] }],
  ["the once tier (decrypt on a whole network)", { service: "tinycloud.encryption", space: "encryption", path: `urn:tinycloud:encryption:${OWNER}:default`, actions: ["tinycloud.encryption/decrypt"] }],
];

test("the sensitive lease cap is OpenKey's 30 days", () => {
  expect(SENSITIVE_MAX_RENEWAL_LEASE_SECONDS).toBe(30 * DAY);
});

describe("lease for a sensitive sign-in", () => {
  for (const [name, entry] of sensitive) {
    test(`${name}: no lease by default, a lease up to 30 days as named, over 30 days refused`, () => {
      // The default asks for none (nothing over 30 days), and a grant shorter than the lease still gets what was named.
      expect(renewalLeaseFor(renewalChoiceFor(undefined, [entry], OWNER), DAY)).toBeUndefined();
      expect(renewalLeaseFor(renewalChoiceFor(30 * DAY, [entry], OWNER), 7 * DAY)).toBe(30 * DAY);
      for (const days of [31, 90, 365]) {
        expect(() => renewalChoiceFor(days * DAY, [entry], OWNER)).toThrow(expect.objectContaining({ code: "INVALID_RENEW", exitCode: 2 }));
      }
    });
  }

  test("a grant window shorter than a 30-day lease still renews", () => {
    expect(renewalLeaseFor(renewalChoiceFor(30 * DAY, [sensitive[0]![1]], OWNER), 7 * DAY)! > 7 * DAY).toBe(true);
  });
});

// Entries OpenKey's rule lets through (or that the CLI cannot judge as OpenKey does) that the CLI has always asked no default
// lease for: the CLI is only ever stricter than OpenKey, never looser than it was.
const stricterThanOpenKey: Array<[string, PermissionEntry]> = [
  ["network.create only (creating a network, no key read)", { service: "tinycloud.encryption", space: "encryption", path: `urn:tinycloud:encryption:${OWNER}:default`, actions: ["tinycloud.encryption/network.create"] }],
  ["decrypt on the owner's own default/share/ prefix", { service: "tinycloud.encryption", space: "encryption", path: `urn:tinycloud:encryption:${OWNER}:default/share/`, actions: ["tinycloud.encryption/decrypt"] }],
  ["capabilities/read only, in a secrets space", { service: "tinycloud.capabilities", space: `tinycloud:pkh:eip155:1:${OWNER.slice(-42)}:secrets`, path: "", actions: ["tinycloud.capabilities/read"] }],
];

describe("lease where the CLI is stricter than OpenKey", () => {
  for (const [name, entry] of stricterThanOpenKey) {
    test(`${name}: no default lease, over 30 days refused`, () => {
      expect(renewalLeaseFor(renewalChoiceFor(undefined, [entry], OWNER), DAY)).toBeUndefined();
      expect(() => renewalChoiceFor(90 * DAY, [entry], OWNER)).toThrow(expect.objectContaining({ code: "INVALID_RENEW", exitCode: 2 }));
      expect(renewalChoiceFor(30 * DAY, [entry], OWNER)).toBe(30 * DAY);
    });
  }
});

describe("lease for a request that is not sensitive: unchanged", () => {
  test("the default is 90 days beside a shorter grant, a named lease up to 365 days passes", () => {
    expect(renewalLeaseFor(renewalChoiceFor(undefined, [plain], OWNER), 30 * DAY)).toBe(DEFAULT_RENEWAL_LEASE_SECONDS);
    expect(renewalLeaseFor(renewalChoiceFor(true, [plain], OWNER), 30 * DAY)).toBe(DEFAULT_RENEWAL_LEASE_SECONDS);
    expect(renewalLeaseFor(renewalChoiceFor(MAX_RENEWAL_LEASE_SECONDS, [plain], OWNER), 30 * DAY)).toBe(MAX_RENEWAL_LEASE_SECONDS);
    expect(renewalLeaseFor(renewalChoiceFor(false, [plain], OWNER), 30 * DAY)).toBeUndefined();
  });

  test("bare --renew clamps to 30 days beside sensitive permissions", () => {
    expect(renewalChoiceFor(true, [sensitive[0]![1]], OWNER)).toBe(SENSITIVE_MAX_RENEWAL_LEASE_SECONDS);
  });
});
