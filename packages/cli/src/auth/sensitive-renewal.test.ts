import { describe, expect, test } from "bun:test";
import type { PermissionEntry } from "@tinycloud/node-sdk";
import { renewalNeedsSensitiveConfirm } from "./sensitive-renewal.js";

// Each row's `openKey` is what OpenKey's API answered for the same grant: `leaseNeedsSensitiveConfirm` (a message it
// refuses as unreadable counts as true), run at TinyCloudLabs/openkey 08a3fc4c on a SIWE built with prepareSession for the
// row's resource and abilities (apps/api/src/__tests__/renewal-confirm-union.test.ts builds them the same way).
const ADDRESS = "0x1111111111111111111111111111111111111111";
const OWNER = `did:pkh:eip155:1:${ADDRESS}`;
const OTHER = "did:pkh:eip155:1:0x2222222222222222222222222222222222222222";
const SPACE = `tinycloud:pkh:eip155:1:${ADDRESS}`;
const NETWORK = `urn:tinycloud:encryption:${OWNER}:default`;

const kv = (space: string, path: string, ...verbs: string[]): PermissionEntry => ({ service: "tinycloud.kv", space, path, actions: verbs.map((verb) => `tinycloud.kv/${verb}`) });
const enc = (path: string, ...verbs: string[]): PermissionEntry => ({ service: "tinycloud.encryption", space: "encryption", path, actions: verbs.map((verb) => `tinycloud.encryption/${verb}`) });

const rows: Array<{ name: string; entry: PermissionEntry; openKey: boolean }> = [
  { name: "kv on a secrets space: read one secret", entry: kv(`${SPACE}:secrets`, "DEPLOY_KEY", "get"), openKey: true },
  { name: "kv on a secrets space: write one secret", entry: kv(`${SPACE}:secrets`, "DEPLOY_KEY", "put"), openKey: true },
  { name: "kv on the bare `secrets` space", entry: kv("secrets", "vault/secrets/KEY", "get"), openKey: true },
  { name: "kv on a secrets space: the whole space", entry: kv(`${SPACE}:secrets`, "", "get", "list"), openKey: true },
  { name: "kv on a secrets space: names only (list)", entry: kv(`${SPACE}:secrets`, "", "list"), openKey: false },
  { name: "kv on a secrets space: metadata only", entry: kv(`${SPACE}:secrets`, "DEPLOY_KEY", "metadata"), openKey: false },
  { name: "sql on a secrets space", entry: { service: "tinycloud.sql", space: `${SPACE}:secrets`, path: "catalog", actions: ["tinycloud.sql/read"] }, openKey: true },
  { name: "capabilities/read alone on a secrets space", entry: { service: "tinycloud.capabilities", space: `${SPACE}:secrets`, path: "", actions: ["tinycloud.capabilities/read"] }, openKey: false },
  { name: "kv vault/secrets/<name>, any space", entry: kv(`${SPACE}:default`, "vault/secrets/DEPLOY_KEY", "get"), openKey: true },
  { name: "kv whole vault (once tier)", entry: kv(`${SPACE}:default`, "vault/secrets/", "get"), openKey: true },
  { name: "kv vault/secrets/ names only", entry: kv(`${SPACE}:default`, "vault/secrets/", "list"), openKey: false },
  { name: "tinycloud.secrets service: read", entry: { service: "tinycloud.secrets", space: `${SPACE}:default`, path: "DEPLOY_KEY", actions: ["tinycloud.secrets/get"] }, openKey: true },
  { name: "tinycloud.secrets service: names only", entry: { service: "tinycloud.secrets", space: `${SPACE}:default`, path: "", actions: ["tinycloud.secrets/list"] }, openKey: false },
  { name: "decrypt on a whole network (once tier)", entry: enc(NETWORK, "decrypt"), openKey: true },
  { name: "decrypt on the secrets/ prefix", entry: enc(`${NETWORK}/secrets/`, "decrypt"), openKey: true },
  { name: "decrypt on one secret", entry: enc(`${NETWORK}/secrets/a`, "decrypt"), openKey: true },
  { name: "decrypt on an exact share key", entry: enc(`${NETWORK}/share/x`, "decrypt"), openKey: true },
  { name: "decrypt on an app prefix", entry: enc(`${NETWORK}/apps/xyz.tinycloud.courier/`, "decrypt"), openKey: true },
  { name: "decrypt on a key outside secrets/", entry: enc(`${NETWORK}/notes/a`, "decrypt"), openKey: true },
  { name: "network.create", entry: enc(NETWORK, "network.create"), openKey: false },
  { name: "key.create on the secrets/ prefix", entry: enc(`${NETWORK}/secrets/`, "key.create"), openKey: true },
  { name: "key.describe on one secret", entry: enc(`${NETWORK}/secrets/a`, "key.describe"), openKey: true },
  { name: "decrypt on an unreadable encryption URN (OpenKey refuses)", entry: enc(`urn:tinycloud:encryption:${OWNER}:Default/secrets/a`, "decrypt"), openKey: true },
  { name: "decrypt on another owner's share/ prefix", entry: enc(`urn:tinycloud:encryption:${OTHER}:default/share/`, "decrypt"), openKey: true },
  { name: "plain kv", entry: kv(`${SPACE}:default`, "courier/", "get", "put"), openKey: false },
  { name: "kv on the applications space", entry: kv(`${SPACE}:applications`, "app/", "get", "put", "list", "del", "metadata"), openKey: false },
  { name: "kv on the whole default space", entry: kv(`${SPACE}:default`, "", "get"), openKey: false },
];

describe("sensitive renewal rule, as OpenKey's API answers it", () => {
  for (const { name, entry, openKey } of rows) {
    test(`${name}: ${openKey ? "sensitive" : "not sensitive"}`, () => {
      expect(renewalNeedsSensitiveConfirm([entry], OWNER)).toBe(openKey);
    });
  }

  test("the owner's own default/share/ folder is the one exemption, and only when the owner is known", () => {
    const share = enc(`${NETWORK}/share/`, "decrypt");
    // OpenKey: not sensitive (probe row "decrypt own share/ prefix").
    expect(renewalNeedsSensitiveConfirm([share], OWNER)).toBe(false);
    expect(renewalNeedsSensitiveConfirm([share], OWNER.replace(ADDRESS, ADDRESS.toUpperCase().replace("0X", "0x")))).toBe(false);
    // Fail closed when the owner is unknown, or is not the URN's owner.
    expect(renewalNeedsSensitiveConfirm([share])).toBe(true);
    expect(renewalNeedsSensitiveConfirm([share], OTHER)).toBe(true);
  });

  test("one sensitive entry makes the whole request sensitive", () => {
    expect(renewalNeedsSensitiveConfirm([kv(`${SPACE}:default`, "courier/", "get"), kv(`${SPACE}:secrets`, "KEY", "get")], OWNER)).toBe(true);
    expect(renewalNeedsSensitiveConfirm([], OWNER)).toBe(false);
  });

  test("fails closed on an entry the manifest rules refuse, and on an ability of another service", () => {
    // OpenKey answers false for key.create on a whole network, but the manifest rules refuse that ability, so no sign-in carries it.
    expect(renewalNeedsSensitiveConfirm([enc(NETWORK, "key.create")], OWNER)).toBe(true);
    expect(renewalNeedsSensitiveConfirm([{ service: "tinycloud.encryption", space: "encryption", path: "not-a-urn", actions: ["decrypt"] }], OWNER)).toBe(true);
    expect(renewalNeedsSensitiveConfirm([{ service: "tinycloud.kv", space: `${SPACE}:default`, path: "courier/", actions: ["tinycloud.sql/read"] }], OWNER)).toBe(true);
  });
});
