import "../../operations/test-support/test-bootstrap.mjs";
import { expect, test } from "bun:test";
import { spawn } from "node:child_process";
import { once } from "node:events";
import { mkdir, mkdtemp, rm, writeFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join, resolve } from "node:path";
import { ed25519 } from "@noble/curves/ed25519";
import { base58btc } from "multiformats/bases/base58";
import { privateKeyToAccount } from "viem/accounts";
import { verifyLocationRecordV2, type LocationRecordV2 } from "../../sdk-core/src/location";

const PRIVATE_KEY = "0x0123456789abcdef0123456789abcdef0123456789abcdef0123456789abcdef";
const NOW = Date.parse("2026-11-23T10:00:00.000Z");
const WINDOW = 10 * 60_000;
const DELAY = WINDOW + 60_000;
const REFUSAL_MESSAGE = "Your node location wasn't updated, because the signed update was too old when it arrived. Nothing changed. Try again, and approve within 10 minutes; if it happens again, check that this device's clock is right.";
const cli = resolve(import.meta.dir, "../dist/index.js");
const bootstrap = resolve(import.meta.dir, "../../operations/test-support/test-bootstrap.mjs");
const quote = (value: string) => `'${value.replaceAll("'", "'\\''")}'`;

async function publish(interactive: boolean) {
  const home = await mkdtemp(join(tmpdir(), "tc3872-registry-"));
  const account = privateKeyToAccount(PRIVATE_KEY);
  const subject = `did:pkh:eip155:1:${account.address}`;
  const nodeDid = `did:key:${base58btc.encode(Uint8Array.of(0xed, 0x01, ...ed25519.getPublicKey(new Uint8Array(32).fill(7))))}`;
  let approved = false;
  let record: LocationRecordV2 | undefined;
  const attempts: LocationRecordV2[] = [];
  const server = Bun.serve({ hostname: "127.0.0.1", port: 0, async fetch(request) {
    const path = new URL(request.url).pathname;
    if (path === "/info") return Response.json({ nodeId: nodeDid });
    if (path === "/.well-known/tinycloud/node-keys") return Response.json({ nodeDid });
    if (path !== `/v2/locations/${account.address}`) return new Response(null, { status: 404 });
    if (request.method === "GET") return record ? Response.json({ record })
      : Response.json({ error: "location record not found" }, { status: 404 });
    if (request.method !== "PUT") return new Response(null, { status: 405 });
    const proposed = await request.json() as LocationRecordV2;
    attempts.push(proposed);
    if (!(await verifyLocationRecordV2(proposed))) return new Response(null, { status: 401 });
    if (Math.abs(Date.parse(proposed.updated_at) - (NOW + DELAY)) > WINDOW) {
      return Response.json({ code: "updated_at_out_of_window", error: REFUSAL_MESSAGE }, { status: 400 });
    }
    record = proposed;
    return Response.json({ record, status: "created" }, { status: 201 });
  } });
  try {
    const directory = join(home, ".tinycloud", "profiles", "owner");
    await mkdir(directory, { recursive: true, mode: 0o700 });
    await writeFile(join(directory, "profile.json"), JSON.stringify({ name: "owner", host: server.url.origin,
      chainId: 1, spaceName: "default", did: subject, ownerDid: subject, address: account.address,
      privateKey: PRIVATE_KEY, authMethod: "local", posture: "local-owner-key", createdAt: new Date(NOW).toISOString(),
      tinycloudRegistryUrl: server.url.origin,
    }), { mode: 0o600 });
    const preload = join(home, "clock-and-fetch.mjs");
    await writeFile(preload, `
      import ${JSON.stringify(bootstrap)};
      import { mock } from "node:test";
      mock.timers.enable({ apis: ["Date"], now: ${NOW} });
      if (${interactive}) process.stdin.prependOnceListener("data", () => mock.timers.tick(${DELAY}));
      const origin = ${JSON.stringify(server.url.origin)};
      const native = fetch.bind(globalThis);
      globalThis.fetch = (input, init) => {
        const url = new URL(input instanceof Request ? input.url : input);
        if (url.origin !== origin) throw new Error("Fixture refuses external fetch");
        return native(input, init);
      };
    `, { mode: 0o600 });
    const argv = ["node", "--import", preload, cli, "--profile", "owner",
      ...(interactive ? [] : ["--json"]), "registry", "publish", "default", "--server", server.url.origin,
      ...(interactive ? [] : ["--yes"])];
    const inherited = Object.fromEntries(Object.entries(process.env).filter(([name]) => !/^(TC_|TINYCLOUD|NODE_OPTIONS|NODE_EXTRA_CA_CERTS)/.test(name)));
    const env = { ...inherited, HOME: home, TC_HOME: home, NODE_ENV: "test", NO_COLOR: "1", TC_REGISTRY_URL: server.url.origin };
    const child = interactive ? spawn("script", ["-qefc", argv.map(quote).join(" "), "/dev/null"], { env, timeout: 10_000 })
      : spawn(argv[0]!, argv.slice(1), { env, timeout: 10_000 });
    let stdout = "", stderr = "";
    let wroteBeforeConsent = false;
    child.stdout.setEncoding("utf8").on("data", (value: string) => {
      stdout += value;
      if (interactive && !approved && stdout.includes("Publish these storage settings for this account? [y/N]")) {
        wroteBeforeConsent = attempts.length !== 0;
        approved = true;
        child.stdin.write("y\n");
      }
    });
    child.stderr.setEncoding("utf8").on("data", (value: string) => { stderr += value; });
    const [exitCode] = await once(child, "close") as [number | null];
    return { exitCode, stdout, stderr, approved, wroteBeforeConsent, record, attempts };
  } finally {
    await server.stop(true);
    await rm(home, { recursive: true, force: true });
  }
}

test.skipIf(Bun.which("script") === null)("registry publish signs after the owner's delayed terminal consent", async () => {
  const result = await publish(true);
  expect(result.stdout).toContain("Publish these storage settings for this account?");
  expect(result.approved).toBe(true);
  expect(result.wroteBeforeConsent).toBe(false);
  expect(result.exitCode, result.stdout + result.stderr).toBe(0);
  expect(result.attempts).toEqual([result.record!]);
  expect(result.record?.updated_at).toBe(new Date(NOW + DELAY).toISOString());
  expect(result.stdout).toContain("Published this account's storage settings.");
}, 15_000);

test("registry publish returns the timestamp refusal to the caller without a second PUT", async () => {
  const result = await publish(false);
  expect(result.exitCode, result.stderr).toBe(1);
  expect(result.attempts).toHaveLength(1);
  expect(result.record).toBeUndefined();
  const json = result.stderr.slice(result.stderr.indexOf("\n{\n") + 1);
  expect(JSON.parse(json)).toMatchObject({ error: { code: "REGISTRY_TIMESTAMP_OUT_OF_WINDOW", message: REFUSAL_MESSAGE } });
}, 15_000);
