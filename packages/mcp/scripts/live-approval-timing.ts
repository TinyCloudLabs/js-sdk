/**
 * Timing probe for the hosted approval round trip (TC-3617). Same flow as live-approval-check.ts, but it calls
 * connectStatus every 500 ms after the approval link is printed and prints, with timestamps, each request the store
 * makes (origin and path only, ids masked), each connectStatus result (duration, connected, whether the approval link
 * is the first one or a new one) and the state of the pending-approval files. It shows what a call made seconds after
 * Approve gets, and how long the collect and store take.
 *
 *   bun packages/mcp/scripts/live-approval-timing.ts --owner did:pkh:eip155:<chain>:0x<address>
 */
import { randomBytes } from "node:crypto";
import { mkdtemp, readdir, readFile, rm } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { setTimeout as sleep } from "node:timers/promises";

import { RemoteTenantStore } from "../src/remote-store.js";
import { appOf } from "../src/test-support/mcp-app.js";

const subject = "live-approval-timing";
const started = performance.now();
const stamp = (): string => `${new Date().toISOString()} +${((performance.now() - started) / 1000).toFixed(2)}s`;
const say = (line: string): void => void process.stdout.write(`${stamp()} ${line}\n`);

const upstream = globalThis.fetch;
globalThis.fetch = Object.assign(async (input: string | URL | Request, init?: RequestInit): Promise<Response> => {
  const url = new URL(input instanceof Request ? input.url : String(input));
  const method = init?.method ?? (input instanceof Request ? input.method : "GET");
  const path = url.pathname.replace(/[A-Za-z0-9_-]{20,}/g, ":id");
  const begun = performance.now();
  try {
    const response = await upstream(input, init);
    say(`fetch ${method} ${url.origin}${path} -> ${response.status} ${Math.round(performance.now() - begun)}ms`);
    return response;
  } catch (error) {
    say(`fetch ${method} ${url.origin}${path} -> failed ${Math.round(performance.now() - begun)}ms`);
    throw error;
  }
}, upstream);

async function pendingFiles(root: string): Promise<string> {
  const directory = join(root, ".tinycloud/profiles/agent/pending");
  const names = await readdir(directory).catch(() => [] as string[]);
  const rows: string[] = [];
  for (const name of names.sort()) {
    const text = await readFile(join(directory, name), "utf8").catch(() => "");
    let flags = "unreadable";
    try {
      const body = JSON.parse(text) as { openkey?: { resultRef?: string; storedCid?: string } };
      flags = `openkey=${body.openkey !== undefined} resultRef=${body.openkey?.resultRef !== undefined} stored=${body.openkey?.storedCid !== undefined}`;
    } catch {}
    rows.push(`${name.slice(0, 6)}…${name.endsWith(".processing") ? ".processing" : ".json"} ${flags}`);
  }
  return rows.join(" | ") || "(none)";
}

async function main(): Promise<number> {
  const flag = process.argv.indexOf("--owner");
  const owner = flag === -1 ? undefined : process.argv[flag + 1];
  if (owner === undefined || !/^did:pkh:eip155:[1-9][0-9]*:0x[0-9a-fA-F]{40}$/.test(owner)) {
    process.stderr.write("usage: bun packages/mcp/scripts/live-approval-timing.ts --owner did:pkh:eip155:<chain>:0x<address>\n");
    return 2;
  }
  const stateDir = await mkdtemp(join(tmpdir(), "tinycloud-live-timing-"));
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
    const firstState = new URL(first.approvalUrl).searchParams.get("state")!;
    const link = await store.approvalLink(firstState);
    process.stdout.write(`Open this link in the browser, sign in as ${owner} and press Approve:\n${link}\n`);
    const deadline = Date.now() + 10 * 60_000;
    let connected = false;
    while (!connected && Date.now() < deadline) {
      await sleep(500);
      const begun = performance.now();
      const status = await store.connectStatus(appOf(subject), [owner]);
      const which = status.approvalUrl === undefined
        ? "no-link"
        : new URL(status.approvalUrl).searchParams.get("state") === firstState ? "same-link" : "NEW-LINK";
      say(`connectStatus ${Math.round(performance.now() - begun)}ms connected=${status.connected} ${which} pending: ${await pendingFiles(store.tenantStateRoot(appOf(subject)))}`);
      connected = status.connected;
    }
    say(connected ? "connected" : "not connected in 10 minutes");
    return connected ? 0 : 1;
  } finally {
    await store.close();
    await rm(stateDir, { recursive: true, force: true });
  }
}

process.exitCode = await main();
