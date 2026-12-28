/**
 * Runs the hosted MCP's approval path against the REAL OpenKey API with a throwaway account: make a signed request,
 * wait for the owner to approve it in the OpenKey page, collect the result, and make one data call with the stored
 * session. It uses the same `RemoteTenantStore` the hosted server does, with a requester key made from a random
 * secret held in memory only, so OpenKey's page says "Not verified" (its verified-requester list does not know the
 * key). That is expected; this checks collection, not the badge.
 *
 *   bun packages/mcp/scripts/live-approval-check.ts --owner did:pkh:eip155:<chain>:0x<address>
 *
 * Exit 0 only when the account ended up connected and the data call answered `ok`. Nothing is written outside a
 * temporary directory that is removed at the end. The grant the approval creates is the standing 30-day one: it stays
 * live at OpenKey and the node until it expires or the owner revokes it, and its delegate key is deleted with the
 * directory, so nothing can use it.
 */
import { randomBytes } from "node:crypto";
import { mkdtemp, rm } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { setTimeout as sleep } from "node:timers/promises";

import { invokeOperation } from "@tinycloud/operations";

import { RemoteTenantStore } from "../src/remote-store.js";
import { appOf } from "../src/test-support/mcp-app.js";

const subject = "live-approval-check";
const waitMs = 10 * 60_000;

async function main(): Promise<number> {
  const flag = process.argv.indexOf("--owner");
  const owner = flag === -1 ? undefined : process.argv[flag + 1];
  if (owner === undefined || !/^did:pkh:eip155:[1-9][0-9]*:0x[0-9a-fA-F]{40}$/.test(owner)) {
    process.stderr.write("usage: bun packages/mcp/scripts/live-approval-check.ts --owner did:pkh:eip155:<chain>:0x<address>\n");
    return 2;
  }
  const stateDir = await mkdtemp(join(tmpdir(), "tinycloud-live-approval-"));
  const store = new RemoteTenantStore({
    stateDir,
    stateSecret: randomBytes(32).toString("hex"),
    publicUrl: new URL("http://localhost:3000/mcp"),
    nodeHost: process.env.TC_HOST ?? "https://node.tinycloud.xyz",
    openkeyHost: process.env.TC_OPENKEY_HOST ?? "https://openkey.so",
    ...(process.env.TC_OPENKEY_API_HOST === undefined ? {} : { openkeyApiHost: process.env.TC_OPENKEY_API_HOST }),
    ...(process.env.TC_LINKS_API_ORIGIN === undefined ? {} : { linksApiOrigin: process.env.TC_LINKS_API_ORIGIN }),
    approvalTtlSeconds: 600,
    delegationExpiry: "1h",
  });
  try {
    const first = await store.connectStatus(appOf(subject), [owner]);
    if (first.connected || first.approvalUrl === undefined) throw new Error("A new account should need an approval.");
    const state = new URL(first.approvalUrl).searchParams.get("state");
    if (state === null) throw new Error("The approval link has no state.");
    const link = await store.approvalLink(state);
    process.stdout.write(`Open this link in the browser, sign in as ${owner} and press Approve:\n${link}\n`);
    const deadline = Date.now() + waitMs;
    let connected = false;
    while (!connected && Date.now() < deadline) {
      await sleep(3_000);
      connected = (await store.connectStatus(appOf(subject), [owner])).connected;
    }
    process.stdout.write(connected ? "connected: true\n" : "connected: false (no approval was collected in 10 minutes)\n");
    if (!connected) return 1;
    const listed = await invokeOperation(
      "tinycloud.account.spaces.list", 1, { profile: "agent", stateRoot: store.tenantStateRoot(appOf(subject)) }, {},
    );
    const status = typeof listed === "object" && listed !== null ? Reflect.get(listed, "status") : undefined;
    process.stdout.write(`spaces_list: status=${String(status)}\n`);
    return status === "ok" ? 0 : 1;
  } finally {
    await store.close();
    await rm(stateDir, { recursive: true, force: true });
  }
}

process.exitCode = await main();
