#!/usr/bin/env bun
/**
 * TinyCloud Node.js SDK Demo - renewing a delegation you issued
 *
 * Alice (wallet mode) delegates read access to Bob (session-only), then renews that delegation three ways:
 *
 * 1. `alice.delegations.renew(cid)`: one call, a NEW delegation with the same authority and a later expiry.
 * 2. Calling it again: the successor already exists, so it is adopted, not signed twice.
 * 3. `alice.delegations.markRenewable(cid)` then `scheduleRenewal(...)`: renews the marked delegations that are
 *    about to end, hands each new one to `onRenewed`, and backs off on failure. The mark has a horizon (30 days
 *    unless you say otherwise) and passes to each new delegation, and the schedule ends itself (30 days
 *    unless you say otherwise), so nothing renews forever. State lives in a file store, so a restart does
 *    not renew a delegation twice.
 *
 * A renewal needs Alice's session alive (her session key signs it, inside what that session was approved for)
 * and never outlives that session. The old delegation stays valid until its own expiry; revoking it is a
 * separate call (`revokePrevious: true` revokes it once the new one is recorded and handed over).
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

  // A file store survives restarts: use a stable, private directory in real use (the CLI uses <profile>/renewal).
  // It holds CIDs, times and codes, never the delegations themselves.
  const store = new FileRenewalStateStore(mkdtempSync(join(tmpdir(), "tc-renewal-")));

  // Alice stores a note, then delegates read access to Bob for an hour. A DID given to delegateTo has no #fragment.
  await alice.kv.put("shared/note", { text: "hello Bob" });
  const { delegation: first } = await alice.delegateTo(
    bob.did.split("#")[0]!,
    [{ service: "tinycloud.kv", space: "default", path: "shared/", actions: ["tinycloud.kv/get"] }],
    { expiry: "1h", requireActivation: true },
  );
  console.log(`[Alice] delegated to Bob: ${first.cid} (ends ${first.expiry.toISOString()})`);

  // 1. One call. `expiry` is the new lifetime; the default is the old delegation's own lifetime. Alice passes the
  // delegation itself (`first`, which carries its signed bytes), so whether Bob may re-delegate it is COPIED from
  // them. With only a `cid` the node does not show that to an ordinary session: the renewed delegation would be
  // terminal (Bob could not pass it on) unless Alice said `allowSubDelegation: true`.
  const renewed = await alice.delegations.renew(first, { expiry: "6h", store });
  console.log(`[Alice] Bob may re-delegate the renewed delegation: ${renewed.subDelegation?.allowed} (${renewed.subDelegation?.source})`);
  console.log(`[Alice] renewed: ${renewed.successorCid} (${renewed.outcome}, ends ${renewed.expiresAt.toISOString()})`);

  // Bob uses the new delegation. The holder has to receive it, over the channel the original used: hand
  // `renewed.grant` over however you like (or pass `onRenewed`, which runs before the renewal counts as done).
  if (renewed.grant) {
    const access = await bob.useDelegation(renewed.grant);
    const read = await access.kv.get("note");
    console.log(`[Bob] reads the note with the renewed delegation: ${read.ok}`);
  }

  // 2. Again: the successor exists on the node and in the state, so nothing new is signed.
  const again = await alice.delegations.renew(first.cid, { expiry: "6h", store });
  console.log(`[Alice] second call: ${again.outcome} ${again.successorCid}`);

  // 3. Mark the chain renewable (default horizon 30 days, here 7 days and at most 4 renewals), then schedule.
  // The mark passes to every new delegation with one renewal fewer. `before` is how long before the end
  // to renew; `every` is how often to look. `until` ends the schedule itself (default 30 days).
  const mark = await alice.delegations.markRenewable(renewed.successorCid, { until: "7d", maxRenewals: 4, store });
  console.log(`[Alice] ${mark.cid} renewable until ${mark.until.toISOString()}`);
  const schedule = await alice.delegations.scheduleRenewal({
    before: "9h",
    every: "1m",
    until: "7d",
    expiry: "6h",
    store,
    onRenewed: async ({ grant, successorCid }) => {
      // Hand the new delegation to its holder. A rejection keeps it in memory and delivery is retried.
      console.log(`[Schedule] new delegation ${successorCid}: deliver ${grant ? "the delegation" : "nothing (found on the node)"}`);
    },
    onFailure: ({ cid, error }) => {
      console.warn(`[Schedule] ${cid ?? "listing"}: ${error.code}. ${error.nextStep}`);
    },
    onAtRisk: ({ cid, expiresAt, code }) => {
      console.warn(`[Schedule] ${cid} ends ${expiresAt.toISOString()} and has no live successor (${code ?? "no error yet"})`);
    },
    onEnded: (reason) => console.log(`[Schedule] ended: ${reason}`),
  });

  // `runOnce()` checks now; a real service just lets the schedule run and calls `stop()` on shutdown.
  const report = await schedule.runOnce();
  console.log(`[Schedule] checked ${report.checked}, unmarked ${report.unmarked}: renewed ${report.renewed.length}, adopted ${report.adopted.length}, failed ${report.failed.length}`);
  for (const grant of schedule.status().grants) console.log(`[Schedule] ${grant.cid}: ${grant.state}`);
  await schedule.stop();
}

main().catch((error) => {
  console.error(error instanceof Error ? error.message : error);
  process.exit(1);
});
