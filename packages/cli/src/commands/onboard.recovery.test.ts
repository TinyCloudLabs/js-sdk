import { afterAll, afterEach, beforeEach, expect, spyOn, test, type Mock } from "bun:test";
import { chmodSync, mkdtempSync } from "node:fs";
import { rm } from "node:fs/promises";
import { join } from "node:path";
import { Command } from "commander";
import { NodeWasmBindings, PrivateKeySigner } from "@tinycloud/node-sdk";

const environmentKeys = ["HOME", "TC_HOME", "COURIER_HOME", "TC_LINKS_API_ORIGIN", "TC_OPENKEY_HOST", "TC_OPENKEY_API_HOST"] as const;
const original = Object.fromEntries(environmentKeys.map((name) => [name, process.env[name]]));
const home = mkdtempSync("/var/tmp/TC4507-onboard-recovery-");
chmodSync(home, 0o700);
const LINKS_API = "https://links.example.test";
const OPENKEY = "https://openkey.example.test";
const NODE = "https://node.example.test";
const fixtureEnvironment = {
  HOME: home, TC_HOME: join(home, "tc"), COURIER_HOME: join(home, "courier"),
  TC_LINKS_API_ORIGIN: LINKS_API, TC_OPENKEY_HOST: OPENKEY, TC_OPENKEY_API_HOST: OPENKEY,
};
Object.assign(process.env, fixtureEnvironment);

const { ProfileManager } = await import("../config/profiles.js");
const { profilePath } = await import("@tinycloud/operations/state");
const { writeJsonDurable, readJson } = await import("../config/storage.js");
const { registerOnboardCommand } = await import("./onboard.js");

const wasm = new NodeWasmBindings();
const wallet = new PrivateKeySigner("6c8f0d4e2b1a39577e2d94c1b0a8f3e6d5c4b3a291807f6e5d4c3b2a19087f6e");
const ownerDid = `did:pkh:eip155:1:${await wallet.getAddress()}`;
const spaceId = wasm.makeSpaceId(await wallet.getAddress(), 1, "applications");

let posted: unknown[] = [];
let nodeRequests: string[] = [];
let stderrChunks: string[] = [];
let fetchSpy: Mock<typeof fetch> | undefined;
let exitSpy: Mock<typeof process.exit> | undefined;
let errorSpy: Mock<typeof console.error> | undefined;
let stdoutWrite: typeof process.stdout.write;
let stderrWrite: typeof process.stderr.write;
let profileNumber = 0;

class Exited extends Error {
  constructor(readonly code: number | undefined) { super(`exit ${code}`); }
}

async function mockFetch(input: Parameters<typeof fetch>[0], init?: RequestInit): Promise<Response> {
  const url = new URL(input instanceof Request ? input.url : String(input));
  if (url.origin === LINKS_API && url.pathname === "/v1/links" && init?.method === "POST") {
    const record = JSON.parse(String(init.body)) as { header: { expiresAt: string } };
    posted.push(record);
    const id = Array.from(crypto.getRandomValues(new Uint8Array(26)), (byte) => String.fromCharCode(97 + byte % 26)).join("");
    return Response.json({ id, expiresAt: record.header.expiresAt }, { status: 201 });
  }
  if (url.origin === NODE) {
    nodeRequests.push(`${init?.method ?? "GET"} ${url.pathname}`);
    if (url.pathname.includes("/space") || url.pathname.includes("/spaces")) {
      return Response.json({ ready: true });
    }
    return Response.json({ code: "AUTH_EXPIRED", error: "Session revoked" }, { status: 401 });
  }
  throw new Error(`Unexpected request to ${url.origin}${url.pathname}`);
}

async function runOnboard(profile: string): Promise<Exited> {
  const program = new Command().option("-p, --profile <name>").option("--host <url>");
  registerOnboardCommand(program);
  const failure = await program.parseAsync(["node", "tc", "--profile", profile, "onboard", "--timeout", "5m"], { from: "node" })
    .then(() => undefined, (error: unknown) => error);
  expect(failure).toBeInstanceOf(Exited);
  return failure as Exited;
}

beforeEach(() => {
  Object.assign(process.env, fixtureEnvironment);
  posted = [];
  nodeRequests = [];
  stderrChunks = [];
  fetchSpy = spyOn(globalThis, "fetch").mockImplementation(Object.assign(mockFetch, { preconnect: globalThis.fetch.preconnect }));
  exitSpy = spyOn(process, "exit").mockImplementation(((code?: number) => { throw new Exited(code); }) as never);
  errorSpy = spyOn(console, "error").mockImplementation((...args: unknown[]) => {
    stderrChunks.push(args.map((arg) => (typeof arg === "string" ? arg : String(arg))).join(" "));
  });
  stdoutWrite = process.stdout.write;
  stderrWrite = process.stderr.write;
  process.stdout.write = (() => true) as never;
  process.stderr.write = ((chunk: string | Uint8Array) => {
    stderrChunks.push(typeof chunk === "string" ? chunk : Buffer.from(chunk).toString("utf8"));
    return true;
  }) as never;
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

test("onboard recovers through a new OpenKey approval when session.json is unexpired but key.json is missing", async () => {
  const profileName = `missing-key-${++profileNumber}`;
  const tempManager = wasm.createSessionManager();
  const fullJwk = JSON.parse(tempManager.jwk("default")!) as { kty: string; crv: string; x: string; d: string };
  const sessionDid = tempManager.getDID("default");
  const prepared = wasm.prepareSession({
    abilities: { kv: { "": ["tinycloud.kv/list"] } },
    address: await wallet.getAddress(),
    chainId: 1,
    domain: "cli.example",
    spaceId,
    jwk: fullJwk,
    issuedAt: new Date(Date.now() - 1000).toISOString(),
    expirationTime: new Date(Date.now() + 3600_000).toISOString(),
  });
  const signature = await wallet.signMessage(prepared.siwe);
  const delegation = wasm.completeSessionSetup({ ...prepared, signature });

  await ProfileManager.setProfile(profileName, {
    name: profileName,
    did: sessionDid,
    sessionDid,
    ownerDid,
    host: NODE,
    chainId: 1,
    spaceId,
    spaceName: "applications",
    createdAt: new Date().toISOString(),
    authMethod: "openkey",
    posture: "owner-openkey",
  });
  // Persist a session with a public-only JWK and omit key.json entirely.
  await writeJsonDurable(join(profilePath(profileName), "session.json"), {
    ...delegation,
    jwk: { kty: fullJwk.kty, crv: fullJwk.crv, x: fullJwk.x },
    verificationMethod: sessionDid,
    address: await wallet.getAddress(),
    chainId: 1,
    spaceId,
    ownerDid,
    siwe: prepared.siwe,
    signature,
    expiresAt: new Date(Date.now() + 3600_000).toISOString(),
  });

  const result = await runOnboard(profileName);
  expect(result.code).toBe(8);
  expect(posted).toHaveLength(1);
  const pending = await readJson<Array<{ approvalUrl: string }>>(join(profilePath(profileName), "approval-pending.json")) ?? [];
  expect(pending).toHaveLength(1);
});

test("onboard recovers through a new OpenKey approval when stored session is expired or unaccepted (AUTH_EXPIRED)", async () => {
  const profileName = `expired-lease-${++profileNumber}`;
  const tempManager = wasm.createSessionManager();
  const fullJwk = JSON.parse(tempManager.jwk("default")!) as { kty: string; crv: string; x: string; d: string };
  const sessionDid = tempManager.getDID("default");
  // Signed SIWE already expired while local renewal metadata keeps sessionStateIsUsable() true ("renewed").
  const pastIssued = new Date(Date.now() - 7200_000).toISOString();
  const pastExp = new Date(Date.now() - 3600_000).toISOString();
  const prepared = wasm.prepareSession({
    abilities: { kv: { "": ["tinycloud.kv/list"] } },
    address: await wallet.getAddress(),
    chainId: 1,
    domain: "cli.example",
    spaceId,
    jwk: fullJwk,
    issuedAt: pastIssued,
    expirationTime: pastExp,
  });
  const signature = await wallet.signMessage(prepared.siwe);
  const delegation = wasm.completeSessionSetup({ ...prepared, signature });

  await ProfileManager.setProfile(profileName, {
    name: profileName,
    did: sessionDid,
    sessionDid,
    ownerDid,
    host: NODE,
    chainId: 1,
    spaceId,
    spaceName: "applications",
    createdAt: new Date().toISOString(),
    authMethod: "openkey",
    posture: "owner-openkey",
  });
  await ProfileManager.setKey(profileName, fullJwk);
  await ProfileManager.setSession(profileName, {
    ...delegation,
    jwk: { kty: fullJwk.kty, crv: fullJwk.crv, x: fullJwk.x },
    verificationMethod: sessionDid,
    address: await wallet.getAddress(),
    chainId: 1,
    spaceId,
    ownerDid,
    siwe: prepared.siwe,
    signature,
    expiresAt: pastExp,
    renewal: {
      version: 1,
      expiresAt: new Date(Date.now() + 7 * 86400_000).toISOString(),
      renewerDid: "did:key:z6MkRenewer",
    },
  });

  const result = await runOnboard(profileName);
  expect(result.code).toBe(8);
  expect(posted).toHaveLength(1);
  const pending = await readJson<Array<{ approvalUrl: string }>>(join(profilePath(profileName), "approval-pending.json")) ?? [];
  expect(pending).toHaveLength(1);
});

test("onboard refuses replacement and preserves session.json when session key mismatches profile (PROFILE_STATE_INCONSISTENT)", async () => {
  const profileName = `mismatched-key-${++profileNumber}`;
  const keyManager = wasm.createSessionManager();
  const keyJwk = JSON.parse(keyManager.jwk("default")!) as { kty: string; crv: string; x: string; d: string };
  const keyDid = keyManager.getDID("default");

  const otherManager = wasm.createSessionManager();
  const otherJwk = JSON.parse(otherManager.jwk("default")!) as { kty: string; crv: string; x: string; d: string };
  const otherDid = otherManager.getDID("default");

  const futureIssued = new Date(Date.now() - 60_000).toISOString();
  const futureExp = new Date(Date.now() + 3600_000).toISOString();
  const prepared = wasm.prepareSession({
    abilities: { kv: { "": ["tinycloud.kv/list"] } },
    address: await wallet.getAddress(),
    chainId: 1,
    domain: "cli.example",
    spaceId,
    jwk: otherJwk,
    issuedAt: futureIssued,
    expirationTime: futureExp,
  });
  const signature = await wallet.signMessage(prepared.siwe);
  const delegation = wasm.completeSessionSetup({ ...prepared, signature });

  await ProfileManager.setProfile(profileName, {
    name: profileName,
    did: keyDid,
    sessionDid: keyDid,
    ownerDid,
    host: NODE,
    chainId: 1,
    spaceId,
    spaceName: "applications",
    createdAt: new Date().toISOString(),
    authMethod: "openkey",
    posture: "owner-openkey",
  });
  await ProfileManager.setKey(profileName, keyJwk);
  const storedSession = {
    ...delegation,
    jwk: { kty: otherJwk.kty, crv: otherJwk.crv, x: otherJwk.x },
    verificationMethod: otherDid,
    address: await wallet.getAddress(),
    chainId: 1,
    spaceId,
    ownerDid,
    siwe: prepared.siwe,
    signature,
    expiresAt: futureExp,
  };
  await ProfileManager.setSession(profileName, storedSession);

  const result = await runOnboard(profileName);
  expect(result.code).toBe(1);
  expect(stderrChunks.join("")).toContain("PROFILE_STATE_INCONSISTENT");
  expect(posted).toHaveLength(0);
  const persisted = await readJson<{ verificationMethod: string }>(join(profilePath(profileName), "session.json"));
  expect(persisted?.verificationMethod).toBe(otherDid);
});
