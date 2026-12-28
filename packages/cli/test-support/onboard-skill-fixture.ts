// Exercise the real CLI with an already-authorized synthetic profile. Nothing signs in or contacts a server.
import { spyOn } from "bun:test";
import type { TinyCloudNode } from "@tinycloud/node-sdk";
import * as fs from "node:fs";
import { ProfileManager } from "../src/config/profiles.js";
import * as sdk from "../src/lib/sdk.js";

const owner = "0x0000000000000000000000000000000000000011";
const ownerDid = `did:pkh:eip155:1:${owner}`;
const spaceId = `tinycloud:pkh:eip155:1:${owner}:applications`;
await ProfileManager.setProfile("default", {
  name: "default", did: ownerDid, ownerDid, host: "https://node.example.test", chainId: 1,
  spaceName: "applications", spaceId, createdAt: new Date().toISOString(), authMethod: "openkey", posture: "owner-openkey",
});
await ProfileManager.setSession("default", { spaceId, siwe: "fixture", signature: "fixture" });
const ready = { sql: { db: () => ({ query: async () => ({ ok: true }) }) }, kv: { list: async () => ({ ok: true }) } };
const node = {
  spaceId,
  space: () => ready,
  sqlForSpace: () => ready.sql,
  kv: ready.kv,
  hasRuntimePermissions: () => true,
};
spyOn(sdk, "ensureAuthenticated").mockResolvedValue(node as unknown as TinyCloudNode);
globalThis.fetch = Object.assign(() => { throw new Error("This test must stay offline"); }, { preconnect: fetch.preconnect });

// Fail loudly and slowly if an agent invocation accidentally attempts to save.
if (process.env.SLOW_SAVE === "1") {
  const open = fs.openSync;
  spyOn(fs, "openSync").mockImplementation((path, flags, mode) => {
    if (String(path).endsWith("/tinycloud/SKILL.md") && flags === "wx") {
      Bun.sleepSync(15_000);
      throw new Error("An agent did not authorize a save");
    }
    return open(path, flags, mode);
  });
}
