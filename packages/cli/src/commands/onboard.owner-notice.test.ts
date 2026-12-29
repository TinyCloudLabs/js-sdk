import { afterAll, afterEach, beforeEach, expect, spyOn, test, type Mock } from "bun:test";
import { chmodSync, mkdtempSync } from "node:fs";
import { rm } from "node:fs/promises";
import { join } from "node:path";
import { Command } from "commander";
import { NodeWasmBindings } from "@tinycloud/node-sdk";
import { signerFromJwk, type Ed25519PrivateJwk } from "@tinycloud/share-envelope/links";

// TC-3328: `onboard` prints its own approval link. For a profile that belongs to a wallet, the link names that wallet
// and the profile, and how to use another OpenKey account. Without `--timeout` the lines follow the link; with it the
// pending exit (8) carries them once, before its final Next line. The real `onboard` command runs down to the signed
// request it posts to the links API (a fetch stub); every other network call is refused and nobody approves anything.
const environmentKeys = ["HOME", "TC_HOME", "COURIER_HOME", "TC_LINKS_API_ORIGIN", "TC_OPENKEY_HOST", "TC_OPENKEY_API_HOST"] as const;
const original = Object.fromEntries(environmentKeys.map((name) => [name, process.env[name]]));
const home = mkdtempSync("/var/tmp/TC3328-onboard-owner-notice-");
chmodSync(home, 0o700);
const LINKS_API = "https://links.example.test";
const OPENKEY = "https://openkey.example.test";
const NODE = "https://node.example.test";
const fixtureEnvironment = {
  HOME: home, TC_HOME: join(home, "tc"), COURIER_HOME: join(home, "courier"),
  TC_LINKS_API_ORIGIN: LINKS_API, TC_OPENKEY_HOST: OPENKEY, TC_OPENKEY_API_HOST: OPENKEY,
};
Object.assign(process.env, fixtureEnvironment);
// Imported after the fixture HOME is set, so no module resolves a real profile directory.
const { ProfileManager } = await import("../config/profiles.js");
const { registerOnboardCommand } = await import("./onboard.js");
const { ownerLinkNotice } = await import("../auth/owner-notice.js");

const WALLET = "0xd559CCd9EB87c530A9a349262669386dE93cf412";
const ownerDid = `did:pkh:eip155:1:${WALLET}`;
const wasm = new NodeWasmBindings();

let fetchSpy: Mock<typeof fetch> | undefined;
let exitSpy: Mock<typeof process.exit> | undefined;
let errorSpy: Mock<typeof console.error> | undefined;
let stdoutWrite: typeof process.stdout.write;
let stderrWrite: typeof process.stderr.write;
let stderr: string[] = [];
let profileNumber = 0;

class Exited extends Error {
  constructor(readonly code: number | undefined) { super(`exit ${code}`); }
}
/** Ends an interactive run once its link is printed: without `--timeout` it would wait for an approval. */
class LinkShown extends Error {}

async function linksApi(input: Parameters<typeof fetch>[0], init?: RequestInit): Promise<Response> {
  const url = new URL(input instanceof Request ? input.url : String(input));
  if (url.origin !== LINKS_API || url.pathname !== "/v1/links" || init?.method !== "POST") {
    throw new Error(`Only the links API fixture may be contacted, not ${url.origin}${url.pathname}`);
  }
  const record = JSON.parse(String(init.body)) as { header: { expiresAt: string } };
  const id = Array.from(crypto.getRandomValues(new Uint8Array(26)), (byte) => String.fromCharCode(97 + byte % 26)).join("");
  return Response.json({ id, expiresAt: record.header.expiresAt }, { status: 201 });
}

/** A profile that already belongs to the owner's wallet. */
async function pinnedProfile(): Promise<string> {
  const name = `pinned-${++profileNumber}`;
  const key = JSON.parse(wasm.createSessionManager().jwk("default")!) as Ed25519PrivateJwk;
  const did = signerFromJwk(key).did;
  await ProfileManager.setProfile(name, {
    name, did, sessionDid: did, ownerDid, host: NODE, chainId: 1, spaceName: "applications",
    createdAt: new Date().toISOString(), authMethod: "openkey", posture: "owner-openkey",
  });
  await ProfileManager.setKey(name, key);
  return name;
}

async function onboard(profile: string, ...args: string[]): Promise<unknown> {
  const program = new Command().option("-p, --profile <name>").option("--host <url>");
  registerOnboardCommand(program);
  return program.parseAsync(["node", "tc", "--profile", profile, "onboard", ...args], { from: "node" })
    .then(() => undefined, (error: unknown) => error);
}

beforeEach(() => {
  Object.assign(process.env, fixtureEnvironment);
  stderr = [];
  fetchSpy = spyOn(globalThis, "fetch").mockImplementation(Object.assign(linksApi, { preconnect: globalThis.fetch.preconnect }));
  exitSpy = spyOn(process, "exit").mockImplementation(((code?: number) => { throw new Exited(code); }) as never);
  errorSpy = spyOn(console, "error").mockImplementation(((...args: unknown[]) => {
    const line = args.join(" ");
    stderr.push(`${line}\n`);
    if (line.startsWith("Approve in OpenKey") && line.includes("Waiting for approval.")) throw new LinkShown();
  }) as never);
  stdoutWrite = process.stdout.write;
  stderrWrite = process.stderr.write;
  process.stdout.write = (() => true) as never;
  process.stderr.write = ((chunk: string | Uint8Array) => { stderr.push(String(chunk)); return true; }) as never;
});
afterEach(() => {
  process.stdout.write = stdoutWrite;
  process.stderr.write = stderrWrite;
  fetchSpy?.mockRestore();
  exitSpy?.mockRestore();
  errorSpy?.mockRestore();
});
afterAll(async () => {
  for (const [name, value] of Object.entries(original)) {
    if (value === undefined) delete process.env[name]; else process.env[name] = value;
  }
  await rm(home, { recursive: true, force: true });
});

test("interactive onboard (no --timeout) prints the wallet, profile and next steps with the link", async () => {
  const profile = await pinnedProfile();
  await onboard(profile);
  const text = stderr.join("");
  const notice = ownerLinkNotice(profile, ownerDid);
  expect(notice).toContain(`wallet ${WALLET} (profile "${profile}")`);
  const shown = stderr.find((chunk) => chunk.startsWith("Approve in OpenKey"))!;
  expect(shown).toBeDefined();
  const lines = shown.split("\n");
  expect(lines[1]).toMatch(/^https:\/\/openkey\.example\.test\//);
  expect(shown.indexOf(notice)).toBeGreaterThan(shown.indexOf(lines[1]!));
  expect(shown.indexOf(notice)).toBeLessThan(shown.indexOf("Waiting for approval."));
  expect(text.split(notice).length).toBe(2);
});

test("onboard --timeout names the owner once, in the pending exit, before its final Next line", async () => {
  const profile = await pinnedProfile();
  const failure = await onboard(profile, "--timeout", "5m");
  expect(failure).toBeInstanceOf(Exited);
  expect((failure as Exited).code).toBe(8);
  const text = stderr.join("");
  const notice = ownerLinkNotice(profile, ownerDid);
  expect(text.split(notice).length).toBe(2);
  const shown = stderr.find((chunk) => chunk.startsWith("Approve in OpenKey"))!;
  expect(shown).not.toContain(notice);
  const ours = text.split("\n").filter((line) => line !== "" && !/^\(node:\d+\) /.test(line) && !/^\s+at /.test(line));
  expect(ours.at(-1)!.startsWith("Next: ")).toBe(true);
  expect(text).not.toContain("skill save");
  expect(text.indexOf(notice)).toBeLessThan(text.lastIndexOf("Next: "));
});
