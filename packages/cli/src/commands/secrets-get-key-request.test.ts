import { expect, test } from "bun:test";
import { mkdtemp } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import type { TinyCloudNode } from "@tinycloud/node-sdk";

// `tc secrets get` asks the owner, in one approval, for get on that one secret and decrypt on that secret's own key on
// the default network. Never a `secrets/` prefix or a scope folder. Another network has no per-secret keys, so a read
// there decrypts with that network.
process.env.TC_HOME = await mkdtemp(join(tmpdir(), "tc-get-request-"));
const { secretPermissionEntries } = await import("./secrets.js");

const OWNER = "did:pkh:eip155:1:0xe8c2ab8468210C4b507C0563A10da60990eaa792";
const NETWORK = `urn:tinycloud:encryption:${OWNER}:default`;
const nodeOn = (networkId: string) => ({
  getEncryptionNetworkIdForSpace: () => networkId,
  getDefaultEncryptionNetworkId: () => networkId,
}) as unknown as TinyCloudNode;

const get = (name: string, scope?: string, networkId = NETWORK) =>
  secretPermissionEntries({ action: "get", name, options: scope === undefined ? {} : { scope }, node: nodeOn(networkId) });
const encryption = (entries: ReturnType<typeof get>) => entries.filter((entry) => entry.service === "tinycloud.encryption");

test("a read asks get on the one secret and decrypt on its own key, in one request", () => {
  const entries = get("RESEND_API_KEY");
  expect(entries).toEqual([
    expect.objectContaining({ service: "tinycloud.kv", path: "vault/secrets/RESEND_API_KEY", actions: ["tinycloud.kv/get"] }),
    expect.objectContaining({ service: "tinycloud.encryption", path: `${NETWORK}/secrets/resend_api_key`, actions: ["tinycloud.encryption/decrypt"] }),
  ]);
});

test("a scoped read names its own scoped key, never the scope folder or the network", () => {
  expect(encryption(get("TOKEN", "my-app")).map((entry) => entry.path)).toEqual([`${NETWORK}/secrets/scoped/my-app/token`]);
});

test("every read asks exactly one decrypt, on that secret's key", () => {
  for (const [name, scope] of [["A", undefined], ["MY_SECRET", "prod"], ["X1", "a-b-c"]] as const) {
    const entries = encryption(get(name, scope));
    expect(entries).toHaveLength(1);
    expect(entries[0]!.path).toMatch(/^urn:tinycloud:encryption:did:pkh:eip155:1:0x[0-9a-fA-F]{40}:default\/secrets\/(?:scoped\/[a-z0-9-]+\/)?[a-z0-9_]+$/);
    expect(entries[0]!.actions).toEqual(["tinycloud.encryption/decrypt"]);
  }
});

test("a read on another network decrypts with that network", () => {
  const work = `urn:tinycloud:encryption:${OWNER}:work`;
  expect(encryption(get("RESEND_API_KEY", undefined, work)).map((entry) => entry.path)).toEqual([work]);
});

test("a network named with a lowercase owner still yields the canonical key", () => {
  expect(encryption(get("RESEND_API_KEY", undefined, NETWORK.toLowerCase())).map((entry) => entry.path))
    .toEqual([`${NETWORK}/secrets/resend_api_key`]);
});

test("the reserved name SCOPED and an id that is not a network have no key of their own", async () => {
  const { secretKeyResourceForVaultPath } = await import("../lib/secret-keys.js");
  expect(secretKeyResourceForVaultPath(NETWORK, "vault/secrets/SCOPED")).toBeUndefined();
  expect(secretKeyResourceForVaultPath(`${NETWORK}/secrets/other`, "vault/secrets/RESEND_API_KEY")).toBeUndefined();
  expect(secretKeyResourceForVaultPath(NETWORK, "vault/secrets/scoped/my-app/TOKEN")).toBe(`${NETWORK}/secrets/scoped/my-app/token`);
});
