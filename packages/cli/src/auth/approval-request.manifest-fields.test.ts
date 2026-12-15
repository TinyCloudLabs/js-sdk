import { afterAll, afterEach, beforeEach, expect, spyOn, test, type Mock } from "bun:test";
import { chmodSync, mkdtempSync } from "node:fs";
import { rm } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { Command } from "commander";
import { NodeWasmBindings, PrivateKeySigner } from "@tinycloud/node-sdk";
import { openLinkRecord, parseApprovalRequest, parseLink, signerFromJwk, type Ed25519PrivateJwk } from "@tinycloud/share-envelope/links";

// TC-4664: a manifest entry's `description` (on a secret or a permission) and its own `expiry` are manifest fields, not
// fields of the signed approval request. These tests run the real `auth request --grant --manifest` down to the signed
// request the CLI posts to the links API, then open that record with the key in the approval link and parse it as OpenKey
// does. Synthetic owner, keys and hosts only: the links API is a fetch stub and every other network call is refused.
// `--timeout` makes the command stop with APPROVAL_PENDING as soon as the request exists, so nobody has to approve anything.
const environmentKeys = ["HOME", "TC_HOME", "COURIER_HOME", "TC_LINKS_API_ORIGIN", "TC_OPENKEY_HOST", "TC_OPENKEY_API_HOST"] as const;
const original = Object.fromEntries(environmentKeys.map((name) => [name, process.env[name]]));
const home = mkdtempSync(join(tmpdir(), "TC4664-manifest-fields-test-"));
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
const { profilePath } = await import("@tinycloud/operations/state");
const { readJson } = await import("../config/storage.js");
const { registerAuthCommand } = await import("../commands/auth.js");
const { requestLifetimeMs } = await import("./scoped-login.js");

const wasm = new NodeWasmBindings();
const wallet = new PrivateKeySigner("6c8f0d4e2b1a39577e2d94c1b0a8f3e6d5c4b3a291807f6e5d4c3b2a19087f6e");
const ownerDid = `did:pkh:eip155:1:${await wallet.getAddress()}`;
/** The only fields a permission of the signed approval request has. */
const REQUEST_PERMISSION_FIELDS = ["actions", "caveats", "path", "service", "space"];

let posted: unknown[] = [];
let stderr = "";
let fetchSpy: Mock<typeof fetch> | undefined;
let exitSpy: Mock<typeof process.exit> | undefined;
let errorSpy: Mock<typeof console.error> | undefined;
let stdoutWrite: typeof process.stdout.write;
let stderrWrite: typeof process.stderr.write;
let profileNumber = 0;

class Exited extends Error {
  constructor(readonly code: number | undefined) { super(`exit ${code}`); }
}

async function linksApi(input: Parameters<typeof fetch>[0], init?: RequestInit): Promise<Response> {
  const url = new URL(input instanceof Request ? input.url : String(input));
  if (url.origin !== LINKS_API || url.pathname !== "/v1/links" || init?.method !== "POST") {
    throw new Error(`Only the links API fixture may be contacted, not ${url.origin}${url.pathname}`);
  }
  const record = JSON.parse(String(init.body)) as { header: { expiresAt: string } };
  posted.push(record);
  const id = Array.from(crypto.getRandomValues(new Uint8Array(26)), (byte) => String.fromCharCode(97 + byte % 26)).join("");
  return Response.json({ id, expiresAt: record.header.expiresAt }, { status: 201 });
}

function manifestSource(manifest: Record<string, unknown>): string {
  return `base64:${Buffer.from(JSON.stringify(manifest)).toString("base64")}`;
}

/** A signed-out OpenKey owner profile that keeps its key: `auth request --grant` asks through an approval link. */
async function ownerProfile(): Promise<string> {
  const profile = `manifest-${++profileNumber}`;
  const key = JSON.parse(wasm.createSessionManager().jwk("default")!) as Ed25519PrivateJwk;
  const did = signerFromJwk(key).did;
  await ProfileManager.setProfile(profile, { name: profile, did, sessionDid: did, ownerDid, host: NODE, chainId: 1, spaceName: "default",
    createdAt: new Date().toISOString(), authMethod: "openkey", posture: "owner-openkey" });
  await ProfileManager.setKey(profile, key);
  return profile;
}

/** Run `tc --profile <profile> auth request --grant --manifest <manifest> <args> --no-popup --timeout 5m`; it ends pending. */
async function requestGrant(profile: string, manifest: Record<string, unknown>, ...args: string[]): Promise<void> {
  expect(await requestGrantExit(profile, manifest, ...args), stderr).toBe(8);
}

/** Run the same command and return the code it ends with. */
async function requestGrantExit(profile: string, manifest: Record<string, unknown>, ...args: string[]): Promise<number | undefined> {
  const program = new Command().option("-p, --profile <name>").option("--host <url>");
  registerAuthCommand(program);
  const failure = await program.parseAsync(["node", "tc", "--profile", profile, "--host", NODE, "auth", "request", "--grant",
    "--manifest", manifestSource(manifest), ...args, "--no-popup", "--timeout", "5m"], { from: "node" })
    .then(() => undefined, (error: unknown) => error);
  expect(failure, stderr).toBeInstanceOf(Exited);
  return (failure as Exited).code;
}

/**
 * The signed request OpenKey opens: the one record posted to the links API, opened with the key in the approval link this
 * run saved and parsed by the approval request contract. It must also be the request the profile saved for resuming.
 */
async function signedRequest(profile: string): Promise<ReturnType<typeof parseApprovalRequest>> {
  const saved = await readJson<Array<{ approvalUrl: string; request: Record<string, unknown> }>>(join(profilePath(profile), "approval-pending.json")) ?? [];
  expect(saved).toHaveLength(1);
  expect(posted).toHaveLength(1);
  const link = parseLink(saved[0]!.approvalUrl, { trustedOrigins: [OPENKEY] });
  const opened = await openLinkRecord(posted[0], link.key);
  expect(opened.type).toBe("openkey-approval-request");
  expect(opened.value).toEqual(saved[0]!.request);
  const request = parseApprovalRequest(opened.value);
  for (const permission of request.permissions) {
    expect(Object.keys(permission).every((field) => REQUEST_PERMISSION_FIELDS.includes(field))).toBe(true);
  }
  return request;
}

const vaultPaths = (request: ReturnType<typeof parseApprovalRequest>) =>
  request.permissions.filter((permission) => permission.path.startsWith("vault/secrets/")).map((permission) => permission.path).sort();

beforeEach(() => {
  Object.assign(process.env, fixtureEnvironment);
  posted = [];
  stderr = "";
  fetchSpy = spyOn(globalThis, "fetch").mockImplementation(Object.assign(linksApi, { preconnect: globalThis.fetch.preconnect }));
  exitSpy = spyOn(process, "exit").mockImplementation(((code?: number) => { throw new Exited(code); }) as never);
  errorSpy = spyOn(console, "error").mockImplementation((...values: unknown[]) => { stderr += `${values.join(" ")}\n`; });
  stdoutWrite = process.stdout.write;
  stderrWrite = process.stderr.write;
  process.stdout.write = (() => true) as never;
  process.stderr.write = ((chunk: unknown) => { stderr += String(chunk); return true; }) as never;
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

const secrets = {
  OPENAI_API_KEY: { actions: ["get"], description: "Calls the model provider" },
  ELEVENLABS_API_KEY: true,
};

for (const kind of ["app_id", "id"] as const) {
  const identity = kind === "app_id"
    ? { app_id: "xyz.tinycloud.describer", name: "Describer" }
    : { id: "xyz.tinycloud.describer", app_id: "xyz.tinycloud.describer", name: "Describer", defaults: false };

  test(`${kind} manifest: secrets with and without a description are requested; the description stays out of the signed request`, async () => {
    const profile = await ownerProfile();
    await requestGrant(profile, { ...identity, space: "default", secrets }, "--secrets-only");
    const request = await signedRequest(profile);
    expect(vaultPaths(request)).toEqual(["vault/secrets/ELEVENLABS_API_KEY", "vault/secrets/OPENAI_API_KEY"]);
    // Secrets last 1 hour unless --expiry names longer.
    expect(request.grantLifetimeSeconds).toBe(3600);
  });

  test(`${kind} manifest: a permission with a description is requested; the description stays out of the signed request`, async () => {
    const profile = await ownerProfile();
    await requestGrant(profile, { ...identity, space: "default",
      permissions: [{ service: "tinycloud.kv", path: "notes/", actions: ["get"], description: "Reads the notes it summarises" }] });
    const request = await signedRequest(profile);
    expect(request.permissions.map((permission) => permission.path)).toContain("xyz.tinycloud.describer/notes/");
    expect(request.grantLifetimeSeconds).toBe(7 * 86_400);
  });

  test(`${kind} manifest: an entry's own expiry shortens the one approval lifetime, never lengthens it`, async () => {
    const shortSecret = await ownerProfile();
    await requestGrant(shortSecret, { ...identity, space: "default", secrets: {
      ...secrets, OPENAI_API_KEY: { ...secrets.OPENAI_API_KEY, expiry: "30m" },
    } }, "--secrets-only");
    expect((await signedRequest(shortSecret)).grantLifetimeSeconds).toBe(30 * 60);

    posted = [];
    const shortPermission = await ownerProfile();
    await requestGrant(shortPermission, { ...identity, space: "default",
      permissions: [{ service: "tinycloud.kv", path: "notes/", actions: ["get"], expiry: "2h", description: "Reads the notes" }] }, "--expiry", "1d");
    expect((await signedRequest(shortPermission)).grantLifetimeSeconds).toBe(2 * 3600);

    posted = [];
    const longPermission = await ownerProfile();
    await requestGrant(longPermission, { ...identity, space: "default",
      permissions: [{ service: "tinycloud.kv", path: "notes/", actions: ["get"], expiry: "30d" }] }, "--expiry", "1d");
    expect((await signedRequest(longPermission)).grantLifetimeSeconds).toBe(86_400);
  });

  test(`${kind} manifest: --renew is measured against the lifetime an entry's expiry sets`, async () => {
    const profile = await ownerProfile();
    await requestGrant(profile, { ...identity, space: "default",
      permissions: [{ service: "tinycloud.kv", path: "notes/", actions: ["get"], expiry: "1h" }] }, "--renew", "2d");
    const request = await signedRequest(profile);
    expect(request.grantLifetimeSeconds).toBe(3600);
    expect(request.renewal).toEqual({ version: 1, leaseLifetimeSeconds: 2 * 86_400 });
  });

  test(`${kind} manifest: an entry under 1 minute is refused before any approval link exists`, async () => {
    const profile = await ownerProfile();
    const code = await requestGrantExit(profile, { ...identity, space: "default",
      permissions: [{ service: "tinycloud.kv", path: "notes/", actions: ["get"] }],
      secrets: { ...secrets, OPENAI_API_KEY: { ...secrets.OPENAI_API_KEY, expiry: "30s" } } });
    expect(code, stderr).toBe(2);
    expect(stderr).toContain("at least 1 minute");
    expect(posted).toHaveLength(0);
    expect(await readJson(join(profilePath(profile), "approval-pending.json"))).toBeNull();
  });
}

test("an approval's lifetime is the shortest an entry asks for; under a minute is refused", () => {
  const entry = (expiryMs?: number) => ({ service: "tinycloud.kv", space: "default", path: "a", actions: ["tinycloud.kv/get"],
    ...(expiryMs === undefined ? {} : { expiryMs }) });
  expect(requestLifetimeMs(86_400_000, [entry()])).toBe(86_400_000);
  expect(requestLifetimeMs(86_400_000, [entry(7_200_000), entry(3_600_000), entry()])).toBe(3_600_000);
  expect(requestLifetimeMs(3_600_000, [entry(7_200_000)])).toBe(3_600_000);
  expect(() => requestLifetimeMs(3_600_000, [entry(59_000)])).toThrow("at least 1 minute");
});
