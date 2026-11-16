#!/usr/bin/env bun
/**
 * TinyCloud Node.js SDK Demo - renewing a delegation you issued
 *
 * Alice (wallet mode) delegates read access to Bob (session-only), then renews that delegation three ways:
 *
 * 1. `alice.delegations.renew(cid)`: one call, a NEW delegation with the same authority and a later expiry.
 * 2. Calling it again: the successor already exists, so it is adopted, not signed twice.
 * 3. `alice.delegations.scheduleRenewal(...)`: renews everything that is about to end, hands each new
 *    grant to `onRenewed`, and backs off on failure. State lives in a file store, so a restart does not
 *    renew a grant twice.
 *
 * A renewal needs Alice's session alive (her session key signs it) and never outlives that session. The old
 * delegation is left to expire; pass `revokePrevious: true` to revoke it once the new one is recorded.
 *
 * Prerequisites:
 * - A running TinyCloud server (default: http://localhost:8000)
 *
 * Environment Variables:
 *   TINYCLOUD_URL         - TinyCloud server URL (default: http://localhost:8000)
 *   ALICE_PRIVATE_KEY     - Alice's Ethereum private key (optional, auto-generated)
 *
 * Usage:
 *   bun run demo:renew
 */

import { TinyCloudNode } from "@tinycloud/node-sdk";
import { FileRenewalStateStore } from "@tinycloud/node-sdk/delegation-renewal-file-store";
import { Wallet } from "ethers";
import { mkdtempSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";

const TINYCLOUD_URL = process.env.TINYCLOUD_URL || "http://localhost:8000";

async function main() {
  const health = await fetch(`${TINYCLOUD_URL}/healthz`).catch(() => undefined);
  if (!health?.ok) throw new Error(`Server not reachable at ${TINYCLOUD_URL}`);

  const aliceKey = process.env.ALICE_PRIVATE_KEY ?? Wallet.createRandom().privateKey.slice(2);
  const alice = new TinyCloudNode({ privateKey: aliceKey, host: TINYCLOUD_URL, autoCreateSpace: true });
  const bob = new TinyCloudNode();
  await alice.signIn();
  console.log(`[Alice] ${alice.did}`);

  // Alice stores a note, then delegates read access to Bob for an hour. A delegation id or DID has no #fragment here.
  await alice.kv.put("shared/note", { text: "hello Bob" });
  const { delegation: first } = await alice.delegateTo(
    bob.did.split("#")[0]!,
    [{ service: "tinycloud.kv", space: "default", path: "shared/", actions: ["tinycloud.kv/get"] }],
    { expiry: "1h", requireActivation: true },
  );
  console.log(`[Alice] delegated to Bob: ${first.cid} (ends ${first.expiry.toISOString()})`);

  // 1. One call. `expiry` is the new lifetime; the default is the old grant's own lifetime. The node does not
  // say whether Alice issued the old grant as "the holder may not re-delegate", so the first renewal of a
  // grant says it (`false`: Bob may re-delegate, as issued above); renewals of its successors remember it.
  const renewed = await alice.delegations.renew(first.cid, { expiry: "6h", disableSubDelegation: false });
  console.log(`[Alice] renewed: ${renewed.successorCid} (${renewed.outcome}, ends ${renewed.expiresAt.toISOString()})`);

  // Bob uses the new grant: the holder has to receive it, so deliver `renewed.grant` however you like.
  if (renewed.grant) {
    const access = await bob.useDelegation(renewed.grant);
    const read = await access.kv.get("note");
    console.log(`[Bob] reads the note with the renewed grant: ${read.ok}`);
  }

  // 2. Again: the successor exists on the node and in the state, so nothing new is signed.
  const again = await alice.delegations.renew(first.cid, { expiry: "6h", disableSubDelegation: false });
  console.log(`[Alice] second call: ${again.outcome} ${again.successorCid}`);

  // 3. Schedule it. `before` is how long before the end to renew; `every` is how often to look.
  // A file store survives restarts: use a stable directory in real use (the CLI uses <profile>/renewal).
  const store = new FileRenewalStateStore(mkdtempSync(join(tmpdir(), "tc-renewal-")));
  const schedule = await alice.delegations.scheduleRenewal({
    before: "2h",
    every: "1m",
    expiry: "6h",
    store,
    disableSubDelegation: false, // for grants the schedule has not renewed before; see above
    onRenewed: async ({ grant, successorCid }) => {
      // Called at least once per new grant (again after a restart if this did not finish): be idempotent.
      console.log(`[Schedule] new grant ${successorCid}: deliver ${grant ? "the grant" : "nothing (found on the node)"}`);
    },
    onFailure: ({ cid, error }) => {
      console.warn(`[Schedule] ${cid ?? "listing"}: ${error.code}. ${error.nextStep}`);
    },
    onAtRisk: ({ cid, expiresAt }) => {
      console.warn(`[Schedule] ${cid} ends ${expiresAt.toISOString()} and has no live successor`);
    },
  });

  // `runOnce()` checks now; a real service just lets the schedule run and calls `stop()` on shutdown.
  const report = await schedule.runOnce();
  console.log(`[Schedule] checked ${report.checked}: renewed ${report.renewed.length}, adopted ${report.adopted.length}, failed ${report.failed.length}`);
  for (const grant of schedule.status().grants) console.log(`[Schedule] ${grant.cid}: ${grant.state}`);
  await schedule.stop();
}

main().catch((error) => {
  console.error(error instanceof Error ? error.message : error);
  process.exit(1);
});
