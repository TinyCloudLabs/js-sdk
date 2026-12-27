// TC-4774: `tc init --paste` and `tc auth rotate --paste` without a terminal end pending, and the same command run again with
// the owner's code finishes the same request: one link, one approval. Real commands, real ProfileManager and real approval
// request; a local fixture stands in for OpenKey and the links API, and stdin is a stream of the test's own.
import { afterAll, afterEach, beforeEach, describe, expect, mock, setDefaultTimeout, spyOn, test } from "bun:test";
import { existsSync } from "node:fs";
import { mkdtemp, rm, writeFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import { PassThrough } from "node:stream";
import { createCipheriv, createECDH, createHash, createHmac, randomBytes } from "node:crypto";
import { join } from "node:path";
import { Command } from "commander";
import { NodeWasmBindings, PrivateKeySigner } from "@tinycloud/node-sdk";
import { checkLinkRecord } from "@tinycloud/share-envelope/links";

// Each test runs several whole commands.
setDefaultTimeout(30_000);

const originalEnvironment = { TC_HOME: process.env.TC_HOME, TC_LINKS_API_ORIGIN: process.env.TC_LINKS_API_ORIGIN, TC_OPENKEY_API_HOST: process.env.TC_OPENKEY_API_HOST };
const home = await mkdtemp(join(tmpdir(), "tc-paste-resume-"));
Object.assign(process.env, { TC_HOME: home, TC_LINKS_API_ORIGIN: "https://links.test", TC_OPENKEY_API_HOST: "https://openkey-api.test" });

const recordedErrors: Array<{ code?: string; exitCode?: number; message?: string }> = [];
const outputs: Array<Record<string, unknown>> = [];
let stdin = "";
const realBrowserAuth = await import("../auth/browser-auth.js");
const realErrors = await import("../output/errors.js");
const realFormatter = await import("../output/formatter.js");
const realStart = realBrowserAuth.startAuthFlow;
mock.module("../auth/browser-auth.js", () => ({
  ...realBrowserAuth,
  startAuthFlow: (did: string, options: Record<string, unknown>) => {
    const stream = new PassThrough();
    stream.end(stdin);
    return realStart(did, { ...options, pasteInput: { stream, interactive: false }, onApprovalRequest: () => {} } as never);
  },
}));
mock.module("../auth/space-setup.js", () => ({ ensureSpaceSetup: async () => undefined, createSpaceRecheck: () => ({ settle: () => undefined, check: async () => undefined }) }));
mock.module("../output/errors.js", () => ({ ...realErrors, handleError: (error: unknown) => { recordedErrors.push(error as never); } }));
mock.module("../output/formatter.js", () => ({
  ...realFormatter,
  isInteractive: () => false,
  withSpinner: async (_label: string, action: () => Promise<unknown>) => action(),
  outputJson: (value: unknown) => { outputs.push(value as never); },
}));

const { ProfileManager } = await import("../config/profiles.js");
const { readJson } = await import("../config/storage.js");
const { profilePath } = await import("@tinycloud/operations/state");
const { relayPublicJwkOf } = await import("../auth/device-auth.js");
const { registerInitCommand, createKeyOnlyProfile } = await import("./init.js");
const { registerAuthCommand } = await import("./auth.js");

const HOST = "https://node.example.test";
const wasm = new NodeWasmBindings();
const wallet = new PrivateKeySigner(randomBytes(32).toString("hex"));
const address = await wallet.getAddress();
const ownerDid = `did:pkh:eip155:1:${address}`;
const sha256 = (value: string) => createHash("sha256").update(value).digest("base64url");

interface Permission { service: string; space: string; path: string; actions: string[] }
interface Entry {
  requestId: string; bodyCid: string; requestExpiresAt: string; codeClaim?: string; signingKey?: Record<string, unknown>;
  request: { targetDid: string; resultEncryptionPublicJwk: { x: string; y: string }; permissions: Permission[]; grantLifetimeSeconds: number };
}
type Answer = { resultRef: string; expiresAt: string; relay: unknown; code: string };
let requests = new Map<string, { answer?: Answer; end?: { status: number; body: Record<string, unknown> } }>();
let links = 0;
let acks = 0;
let offline = false;

async function openKey(request: Request): Promise<Response> {
  if (offline) throw new TypeError("fetch failed");
  const url = new URL(request.url);
  if (url.pathname === "/v1/links") {
    const { header } = await checkLinkRecord(await request.json(), Date.now());
    const id = Array.from(randomBytes(26), (byte) => String.fromCharCode(97 + byte % 26)).join("");
    requests.set(id, {});
    links++;
    return Response.json({ id, expiresAt: header.expiresAt }, { status: 201 });
  }
  const body = await request.json() as { approvalCode?: string; requestId?: string; bodyCid: string; ackId?: string };
  const discover = /^\/api\/approval-requests\/([a-z]+)\/result$/.exec(url.pathname);
  const id = discover?.[1] ?? body.requestId!;
  const state = requests.get(id);
  if (!state) return Response.json({ code: "not_found" }, { status: 404 });
  if (state.end) return Response.json(state.end.body, { status: state.end.status });
  if (discover) {
    if (body.approvalCode !== undefined && (!state.answer || state.answer.code !== body.approvalCode)) return Response.json({ code: "approval_code_unavailable" }, { status: 404 });
    if (!state.answer) return new Response(null, { status: 202 });
    return Response.json({ resultRef: state.answer.resultRef, expiresAt: state.answer.expiresAt });
  }
  if (url.pathname.endsWith("/fetch")) return Response.json({ requestId: id, bodyCid: body.bodyCid, resultRef: state.answer!.resultRef, expiresAt: state.answer!.expiresAt, relay: state.answer!.relay });
  acks++;
  return Response.json({ ackId: body.ackId, status: "acknowledged" });
}

let profileName = "";
let profileNumber = 0;
const saved = async () => await readJson<Entry[]>(join(profilePath(profileName), "approval-pending.json")) ?? [];

/** The owner approves the one saved request; OpenKey holds the encrypted result and shows `code`. `signer` can be another account. */
async function approve(code: string, signer = wallet): Promise<Entry> {
  const entries = await saved();
  expect(entries).toHaveLength(1);
  const entry = entries[0]!;
  const jwk = entry.signingKey ?? await ProfileManager.getKey(profileName) as Record<string, unknown>;
  const signerAddress = await signer.getAddress();
  const spaceId = wasm.makeSpaceId(signerAddress, 1, "default");
  const abilities: Record<string, Record<string, string[]>> = {};
  for (const permission of entry.request.permissions) (abilities[permission.service.slice("tinycloud.".length)] ??= {})[permission.path] = permission.actions;
  const prepared = wasm.prepareSession({ abilities, address: signerAddress, chainId: 1, domain: "cli.example.test", spaceId, jwk,
    issuedAt: new Date(Date.now() - 1000).toISOString(), expirationTime: new Date(Date.now() + 3_600_000).toISOString() });
  const signature = await signer.signMessage(prepared.siwe);
  const { d: _private, ...publicJwk } = jwk;
  const delegation = { ...wasm.completeSessionSetup({ ...prepared, signature }), jwk: publicJwk, verificationMethod: entry.request.targetDid,
    address: signerAddress, chainId: 1, spaceId, ownerDid: `did:pkh:eip155:1:${signerAddress}`, siwe: prepared.siwe, signature };
  const plaintext = { resultVersion: 1, requestId: entry.requestId, requestDigest: entry.bodyCid, requesterDid: entry.request.targetDid,
    ownerDid: delegation.ownerDid, targetDid: entry.request.targetDid, renewalChoice: "finite", delegation,
    delegationExpiresAt: new Date(/^Expiration Time:\s*(.+)$/m.exec(prepared.siwe)![1]!).toISOString() };
  const recipient = entry.request.resultEncryptionPublicJwk;
  const ephemeral = createECDH("prime256v1"); ephemeral.generateKeys();
  const shared = ephemeral.computeSecret(Buffer.concat([Buffer.from([4]), Buffer.from(recipient.x, "base64url"), Buffer.from(recipient.y, "base64url")]));
  const extracted = createHmac("sha256", Buffer.from(entry.requestId)).update(shared).digest();
  const encryptionKey = createHmac("sha256", extracted).update("openkey-device-relay-v1").update(Buffer.from([1])).digest();
  const nonce = randomBytes(12);
  const cipher = createCipheriv("aes-256-gcm", encryptionKey, nonce);
  cipher.setAAD(Buffer.from(entry.requestId));
  const ciphertext = Buffer.concat([cipher.update(JSON.stringify(plaintext), "utf8"), cipher.final(), cipher.getAuthTag()]);
  requests.get(entry.requestId)!.answer = { code, resultRef: sha256(entry.requestId), expiresAt: new Date(Date.now() + 600_000).toISOString(),
    relay: { version: 1, algorithm: "ECDH-P256-A256GCM", ephemeralPublicJwk: relayPublicJwkOf(ephemeral), nonce: nonce.toString("base64url"), ciphertext: ciphertext.toString("base64url") } };
  return entry;
}

const run = async (register: (program: Command) => void, input: string, ...args: string[]) => {
  stdin = input;
  recordedErrors.length = 0;
  const program = new Command();
  program.option("-p, --profile <name>");
  register(program);
  let printed = "";
  const stderr = spyOn(process.stderr, "write").mockImplementation((chunk: unknown) => {
    printed += String(chunk);
    return true;
  });
  try { await program.parseAsync(["node", "tc", "--profile", profileName, ...args], { from: "node" }); } finally { stderr.mockRestore(); }
  return printed;
};
const init = (input: string, ...extra: string[]) => run(registerInitCommand, input, "init", "--name", profileName, "--host", HOST, "--paste", "--renew", "--no-popup", ...extra);
const rotate = (input: string, ...extra: string[]) => run(registerAuthCommand, input, "auth", "rotate", "--paste", "--renew", "--no-popup", "--force", ...extra);
const login = (input: string, ...extra: string[]) => run(registerAuthCommand, input, "auth", "login", "--method", "openkey", "--paste", "--renew", "--no-popup", ...extra);
const plainPaste = async (register: (program: Command) => void, ...args: string[]) => {
  const originalStdin = Object.getOwnPropertyDescriptor(process, "stdin");
  const printed: string[] = [];
  const log = spyOn(console, "error").mockImplementation((...parts: unknown[]) => { printed.push(parts.join(" ")); });
  const empty = new PassThrough();
  empty.end();
  Object.defineProperty(process, "stdin", { configurable: true, value: empty });
  try {
    await run(register, "", ...args);
  } finally {
    log.mockRestore();
    empty.destroy();
    if (originalStdin) Object.defineProperty(process, "stdin", originalStdin);
  }
  return printed.join("\n");
};
const pendingFile = () => join(profilePath(profileName), "approval-pending.json");
const onDisk = async () => JSON.stringify([await ProfileManager.getKey(profileName), await ProfileManager.getSession(profileName), await ProfileManager.getProfile(profileName)]);

/** The profile's `did:key` without its verification-method fragment, as a request names it. */
const currentDid = async () => (await ProfileManager.getProfile(profileName)).did.split("#")[0];

let fetchSpy: ReturnType<typeof spyOn>;
beforeEach(() => {
  requests = new Map(); links = 0; acks = 0; offline = false; outputs.length = 0;
  profileName = `resume-${++profileNumber}`;
  fetchSpy = spyOn(globalThis, "fetch").mockImplementation(Object.assign(async (input: Parameters<typeof globalThis.fetch>[0], requestInit?: RequestInit) =>
    openKey(input instanceof Request ? input : new Request(input instanceof URL ? input.href : input, requestInit)), { preconnect: globalThis.fetch.preconnect }));
});
afterEach(() => { fetchSpy.mockRestore(); });
afterAll(async () => {
  for (const [name, value] of Object.entries(originalEnvironment)) {
    if (value === undefined) delete process.env[name]; else process.env[name] = value;
  }
  await rm(home, { recursive: true, force: true });
});

describe("tc init --paste --renew", () => {
  test("a run with no code ends pending; the same command with the code signs the profile in with the same key and one link", async () => {
    await init("");
    expect(recordedErrors).toEqual([expect.objectContaining({ code: "APPROVAL_PENDING", exitCode: 8 })]);
    const { did } = await ProfileManager.getProfile(profileName);
    await approve("abcd-2345");
    await init("abcd-2345\n");
    expect(recordedErrors).toEqual([]);
    expect(outputs.at(-1)).toMatchObject({ profile: profileName, did, host: HOST, authenticated: true });
    expect(await ProfileManager.getProfile(profileName)).toMatchObject({ did, ownerDid, authMethod: "openkey", host: HOST });
    expect(links).toBe(1);
    expect(acks).toBe(1);
    expect(await saved()).toEqual([]);
  });

  test("once the link has expired unapproved, the profile it made goes (no ghost entry, no empty pending file) and the same command starts over with a new link", async () => {
    const { defaultProfile } = await ProfileManager.getConfig();
    await init("");
    const [first] = await saved();
    requests.get(first!.requestId)!.end = { status: 410, body: { code: "expired_request" } };
    await init("");
    expect(recordedErrors).toEqual([expect.objectContaining({ code: "APPROVAL_REQUEST_EXPIRED" })]);
    expect(await ProfileManager.profileExists(profileName)).toBe(false);
    expect(await ProfileManager.listProfiles()).not.toContain(profileName);
    expect(existsSync(pendingFile())).toBe(false);
    expect((await ProfileManager.getConfig()).defaultProfile).toBe(defaultProfile);
    await init("");
    expect(recordedErrors).toEqual([expect.objectContaining({ code: "APPROVAL_PENDING" })]);
    expect(links).toBe(2);
    expect((await saved())[0]!.request.targetDid).not.toBe(first!.request.targetDid);
  });

  test("a profile that is signed in is still refused with PROFILE_EXISTS, unchanged", async () => {
    await init("");
    await approve("abcd-2345");
    await init("abcd-2345\n");
    const before = await onDisk();
    await init("");
    expect(recordedErrors).toEqual([expect.objectContaining({ code: "PROFILE_EXISTS" })]);
    expect(await onDisk()).toBe(before);
    expect(links).toBe(1);
  });

  test("a profile made with --key-only (no saved request) is refused with PROFILE_EXISTS and no link is made", async () => {
    await createKeyOnlyProfile(profileName, HOST);
    const before = await onDisk();
    await init("");
    expect(recordedErrors).toEqual([expect.objectContaining({ code: "PROFILE_EXISTS" })]);
    expect(await onDisk()).toBe(before);
    expect(links).toBe(0);
  });

  test("a code with no saved request leaves no profile, ghost entry, or empty pending file behind and keeps the default profile", async () => {
    const { defaultProfile } = await ProfileManager.getConfig();
    await init("abcd-2345\n");
    expect(recordedErrors).toEqual([expect.objectContaining({ code: "APPROVAL_CODE_NO_REQUEST", exitCode: 2 })]);
    expect(await ProfileManager.profileExists(profileName)).toBe(false);
    expect(await ProfileManager.listProfiles()).not.toContain(profileName);
    expect(existsSync(pendingFile())).toBe(false);
    expect((await ProfileManager.getConfig()).defaultProfile).toBe(defaultProfile);
    expect(links).toBe(0);
  });

  test("a re-run takes its --default-space and then finishes the sign-in", async () => {
    await init("");
    await init("", "--default-space", "applications");
    expect(recordedErrors).toEqual([expect.objectContaining({ code: "APPROVAL_PENDING" })]);
    expect((await ProfileManager.getProfile(profileName)).defaultSpace).toBe("applications");
    await approve("abcd-2345");
    await init("abcd2345\n");
    expect(recordedErrors).toEqual([]);
    expect(await ProfileManager.getProfile(profileName)).toMatchObject({ ownerDid, defaultSpace: "applications" });
    expect(links).toBe(1);
  });

  test("an unfinished profile is refused with PROFILE_EXISTS for --key-only and for plain init --paste without --renew", async () => {
    await init("");
    const before = await onDisk();
    await init("", "--key-only");
    expect(recordedErrors).toEqual([expect.objectContaining({ code: "INVALID_ARGUMENT", exitCode: 2 })]);
    await run(registerInitCommand, "", "init", "--name", profileName, "--host", HOST, "--key-only");
    expect(recordedErrors).toEqual([expect.objectContaining({ code: "PROFILE_EXISTS" })]);
    await plainPaste(registerInitCommand, "init", "--name", profileName, "--host", HOST, "--paste", "--no-popup");
    expect(recordedErrors).toEqual([expect.objectContaining({ code: "PROFILE_EXISTS" })]);
    expect(await onDisk()).toBe(before);
    expect(links).toBe(1);
  });
});

describe("tc auth login --paste --renew", () => {
  test("a code with no saved request leaves no profile behind and the default profile as it was", async () => {
    const { defaultProfile } = await ProfileManager.getConfig();
    await login("abcd-2345\n");
    expect(recordedErrors).toEqual([expect.objectContaining({ code: "APPROVAL_CODE_NO_REQUEST", exitCode: 2 })]);
    expect(await ProfileManager.profileExists(profileName)).toBe(false);
    expect((await ProfileManager.getConfig()).defaultProfile).toBe(defaultProfile);
    expect(links).toBe(0);
  });
});

describe("tc auth rotate --paste --renew", () => {
  /** A signed-in profile, and what is on disk for it. */
  const signedIn = async () => {
    await init("");
    await approve("abcd-2345");
    await init("abcd-2345\n");
    expect(recordedErrors).toEqual([]);
    links = 0; acks = 0;
    return { before: await onDisk(), oldDid: (await ProfileManager.getProfile(profileName)).did };
  };

  test("a run with no code ends pending and keeps the old login; the same command with the code rotates to the key of the saved request", async () => {
    const { before, oldDid } = await signedIn();
    await rotate("");
    expect(recordedErrors).toEqual([expect.objectContaining({ code: "APPROVAL_PENDING", exitCode: 8 })]);
    expect(await onDisk()).toBe(before);
    const entry = await approve("wxyz-2345");
    expect(entry.signingKey).toBeDefined();
    await rotate("wxyz-2345\n");
    expect(recordedErrors).toEqual([]);
    expect(outputs.at(-1)).toMatchObject({ rotated: true, oldDid });
    expect(await currentDid()).toBe(entry.request.targetDid);
    expect(entry.request.targetDid).not.toBe(oldDid.split("#")[0]);
    expect((await ProfileManager.getKey(profileName) as { x?: string }).x).toBe(entry.signingKey!.x as string);
    expect(links).toBe(1);
    expect(acks).toBe(1);
    expect(await saved()).toEqual([]);
  });

  test("a wrong code or an unreachable OpenKey keeps the request; a run with no code then picks the approval up", async () => {
    const { before } = await signedIn();
    await rotate("");
    const entry = await approve("wxyz-2345");
    const { answer } = requests.get(entry.requestId)!;
    // The owner has not approved yet when the first code is pasted.
    requests.set(entry.requestId, {});
    await rotate("abcd-7777\n");
    expect(recordedErrors).toEqual([expect.objectContaining({ code: "APPROVAL_CODE_INVALID" })]);
    offline = true;
    await rotate("wxyz-2345\n");
    expect(recordedErrors).toHaveLength(1);
    offline = false;
    expect(await onDisk()).toBe(before);
    expect((await saved()).map((item) => item.requestId)).toEqual([entry.requestId]);
    requests.set(entry.requestId, { answer: answer! });
    await rotate("");
    expect(recordedErrors).toEqual([]);
    expect(await currentDid()).toBe(entry.request.targetDid);
    expect(links).toBe(1);
  });

  test("an approval by another account is refused: the old login stays, the request and its new key are gone, no ACK", async () => {
    const { before } = await signedIn();
    await rotate("");
    await approve("wxyz-2345", new PrivateKeySigner(randomBytes(32).toString("hex")));
    await rotate("wxyz-2345\n");
    expect(recordedErrors).toEqual([expect.objectContaining({ code: "OPENKEY_OWNER_MISMATCH" })]);
    expect(await onDisk()).toBe(before);
    expect(await saved()).toEqual([]);
    expect(acks).toBe(0);
  });

  test("a finished rotation drops the profile's other code requests that hold a key it no longer uses", async () => {
    await signedIn();
    await rotate("");
    const entry = await approve("wxyz-2345");
    const stored = await readJson<Array<Record<string, unknown>>>(pendingFile());
    // An earlier rotation's request, never finished: its own staged key and target.
    const stale = { ...stored![0]!, requestId: "staleabandonedrotation", signingKey: { ...entry.signingKey, x: randomBytes(32).toString("base64url") },
      request: { ...(stored![0]!.request as Record<string, unknown>), targetDid: "did:key:z6MkStaleRotationTargetNeverFinished" } };
    await Bun.write(pendingFile(), JSON.stringify([...stored!, stale]));
    await rotate("wxyz-2345\n");
    expect(recordedErrors).toEqual([]);
    expect(await currentDid()).toBe(entry.request.targetDid);
    expect(await saved()).toEqual([]);
  });

  test("a rotation request that was never answered goes once OpenKey can no longer serve a result for it; the next run makes a new key", async () => {
    const { before } = await signedIn();
    await rotate("");
    const [first] = await saved();
    const stored = await readJson<Array<Record<string, unknown>>>(pendingFile());
    // Expired 11 minutes ago: past OpenKey's 10-minute result retention and the minute of clock skew.
    stored![0]!.requestExpiresAt = new Date(Date.now() - 11 * 60_000 - 1000).toISOString();
    await Bun.write(pendingFile(), JSON.stringify(stored));
    await rotate("");
    expect(recordedErrors).toEqual([expect.objectContaining({ code: "APPROVAL_PENDING" })]);
    expect(await onDisk()).toBe(before);
    const entries = await saved();
    expect(entries).toHaveLength(1);
    expect(entries[0]!.request.targetDid).not.toBe(first!.request.targetDid);
    expect(entries[0]!.signingKey!.x).not.toBe(first!.signingKey!.x);
    expect(links).toBe(2);
  });

  test("after a finished rotation the next one makes its own request with another new key", async () => {
    await signedIn();
    await rotate("");
    const first = await approve("wxyz-2345");
    await rotate("wxyz-2345\n");
    await rotate("");
    expect(recordedErrors).toEqual([expect.objectContaining({ code: "APPROVAL_PENDING" })]);
    expect((await saved())[0]!.request.targetDid).not.toBe(first.request.targetDid);
    expect(links).toBe(2);
  });

  test("plain auth rotate --paste does not consume a pending --paste --renew rotation", async () => {
    await signedIn();
    await rotate("");
    const [pending] = await saved();
    const stderr = await plainPaste(registerAuthCommand, "auth", "rotate", "--paste", "--no-popup", "--force");
    expect(recordedErrors).toEqual([expect.objectContaining({ code: "PASTE_CODE_MISSING", exitCode: 3 })]);
    expect(stderr).toContain("/delegate?");
    expect(stderr).not.toContain("callback=");
    expect((await saved()).map((item) => item.requestId)).toEqual([pending!.requestId]);
    expect(links).toBe(1);
  });
});

describe("plain --paste stays non-expiring by default and --renew conflicts are refused", () => {
  test("init --paste, auth login --paste, auth rotate --paste, and auth request --grant --paste print /delegate with no pending file", async () => {
    const initStderr = await plainPaste(registerInitCommand, "init", "--name", profileName, "--host", HOST, "--paste", "--no-popup");
    expect(recordedErrors).toEqual([expect.objectContaining({ code: "PASTE_CODE_MISSING", exitCode: 3 })]);
    expect(initStderr).toContain("/delegate?");
    expect(initStderr).not.toContain("callback=");
    expect(existsSync(pendingFile())).toBe(false);
    expect(links).toBe(0);

    const loginName = `resume-plain-login-${++profileNumber}`;
    profileName = loginName;
    const loginStderr = await plainPaste(registerAuthCommand, "auth", "login", "--method", "openkey", "--paste", "--no-popup");
    expect(recordedErrors).toEqual([expect.objectContaining({ code: "PASTE_CODE_MISSING", exitCode: 3 })]);
    expect(loginStderr).toContain("/delegate?");
    expect(loginStderr).not.toContain("callback=");
    expect(existsSync(pendingFile())).toBe(false);
    expect(links).toBe(0);

    const rotateName = `resume-plain-rotate-${++profileNumber}`;
    profileName = rotateName;
    await init("");
    await approve("abcd-2345");
    await init("abcd-2345\n");
    links = 0;
    const rotateStderr = await plainPaste(registerAuthCommand, "auth", "rotate", "--paste", "--no-popup", "--force");
    expect(recordedErrors).toEqual([expect.objectContaining({ code: "PASTE_CODE_MISSING", exitCode: 3 })]);
    expect(rotateStderr).toContain("/delegate?");
    expect(rotateStderr).not.toContain("callback=");
    expect(existsSync(pendingFile())).toBe(false);
    expect(links).toBe(0);

    const requestStderr = await plainPaste(registerAuthCommand, "auth", "request", "--cap", "tinycloud.kv:applications::list", "--grant", "--paste", "--no-popup");
    expect(recordedErrors).toEqual([expect.objectContaining({ code: "PASTE_CODE_MISSING", exitCode: 3 })]);
    expect(requestStderr).toContain("/delegate?");
    expect(requestStderr).not.toContain("callback=");
    expect(existsSync(pendingFile())).toBe(false);
    expect(links).toBe(0);
  });

  test("a shorthand request without a recorded owner points to explicit named-key sign-in", async () => {
    await createKeyOnlyProfile(profileName, HOST);
    const manifest = join(home, `unknown-owner-${profileName}.json`);
    await writeFile(manifest, JSON.stringify({ app_id: "demo.agent", secrets: { SANDBOX_KEY: true } }));

    await run(registerAuthCommand, "", "auth", "request", "--manifest", manifest, "--emit");

    expect(recordedErrors).toEqual([expect.objectContaining({
      code: "OWNER_DID_UNKNOWN",
      exitCode: 3,
      message: expect.stringMatching(/vault\/secrets\/<NAME>.*decrypt on that secret's own key.*auth login --method openkey --manifest <file> --owner <did>/),
    })]);
    expect(links).toBe(0);
  });

  test("owner-dependent manifest sign-in still tells the caller to pass --owner", async () => {
    await createKeyOnlyProfile(profileName, HOST);

    await run(registerAuthCommand, "", "auth", "login", "--method", "openkey", "--manifest", "builtin:share-publishing", "--no-popup");

    expect(recordedErrors).toEqual([expect.objectContaining({
      code: "OWNER_DID_UNKNOWN",
      exitCode: 3,
      message: expect.stringContaining("Pass --owner did:pkh:eip155:CHAIN:ADDRESS with --manifest."),
    })]);
    expect(links).toBe(0);
  });

  test("manifest sign-in tells the caller it skips the secrets field even with an explicit owner", async () => {
    await init("");
    await approve("abcd-2345");
    await init("abcd-2345\n");
    const manifestPath = join(home, `secret-login-${profileNumber}.json`);
    await writeFile(manifestPath, JSON.stringify({ app_id: "demo.agent", name: "Demo", secrets: { OPENAI_API_KEY: true } }));

    const stderr = await run(
      registerAuthCommand, "", "auth", "login", "--method", "openkey", "--paste", "--renew", "--no-popup",
      "--manifest", manifestPath, "--owner", ownerDid,
    );

    expect(stderr).toContain("Sign-in skips the secrets field");
    expect(stderr).toContain("explicit vault reads");
    expect(stderr).toContain("each secret's own key");
    expect(stderr).not.toContain("--secrets-only");
  });

  test("auth request --grant --paste --renew uses the signed link with 90d default, named 60d, and 30d for secrets-only", async () => {
    await init("");
    await approve("abcd-2345");
    await init("abcd-2345\n");
    links = 0;
    await run(registerAuthCommand, "", "auth", "request", "--cap", "tinycloud.kv:applications:notes/:get", "--grant", "--paste", "--renew", "--no-popup");
    expect(recordedErrors).toEqual([expect.objectContaining({ code: "APPROVAL_PENDING", exitCode: 8 })]);
    const [defaultReq] = await saved() as Array<Entry & { request: { renewal?: { leaseLifetimeSeconds: number }; resultDelivery?: string } }>;
    expect(defaultReq!.request.resultDelivery).toBe("code");
    expect(defaultReq!.request.renewal?.leaseLifetimeSeconds).toBe(90 * 86_400);
    await rm(pendingFile(), { force: true });

    await run(registerAuthCommand, "", "auth", "request", "--cap", "tinycloud.kv:applications:notes/:get", "--grant", "--paste", "--renew", "60d", "--no-popup");
    expect(recordedErrors).toEqual([expect.objectContaining({ code: "APPROVAL_PENDING", exitCode: 8 })]);
    const [namedReq] = await saved() as Array<Entry & { request: { renewal?: { leaseLifetimeSeconds: number } } }>;
    expect(namedReq!.request.renewal?.leaseLifetimeSeconds).toBe(60 * 86_400);
    await rm(pendingFile(), { force: true });

    const manifestPath = join(home, `secrets-${profileNumber}.json`);
    await writeFile(manifestPath, JSON.stringify({ app_id: "demo.agent", name: "Demo", secrets: { OPENAI_API_KEY: true } }));
    await run(registerAuthCommand, "", "auth", "request", "--grant", "--manifest", manifestPath, "--secrets-only", "--paste", "--renew", "--no-popup");
    expect(recordedErrors).toEqual([expect.objectContaining({ code: "APPROVAL_PENDING", exitCode: 8 })]);
    const [secretReq] = await saved() as Array<Entry & { request: { renewal?: { leaseLifetimeSeconds: number }; resultDelivery?: string } }>;
    expect(secretReq!.request.resultDelivery).toBe("code");
    expect(secretReq!.request.renewal?.leaseLifetimeSeconds).toBe(30 * 86_400);
    expect(secretReq!.request.permissions.filter(({ service }) => service === "tinycloud.encryption")).toEqual([{
      service: "tinycloud.encryption", space: "encryption",
      path: `urn:tinycloud:encryption:${ownerDid}:default/secrets/openai_api_key`, actions: ["tinycloud.encryption/decrypt"],
    }]);
  });

  test("warns when any request input adds whole-network decrypt to a named read", async () => {
    await init("");
    await approve("abcd-2345");
    await init("abcd-2345\n");
    const network = `urn:tinycloud:encryption:${ownerDid}:default`;
    const decrypt = { service: "tinycloud.encryption", space: "encryption", path: network, actions: ["tinycloud.encryption/decrypt"] };
    const manifest = join(home, `mixed-${profileName}.json`);
    const permissions = join(home, `permissions-${profileName}.json`);
    await writeFile(manifest, JSON.stringify({
      app_id: "demo.agent", secrets: { SANDBOX_KEY: true }, permissions: [decrypt],
    }));
    await writeFile(permissions, JSON.stringify({ permissions: [decrypt] }));

    const savedArgv = process.argv;
    try {
      for (const [source, flags] of [
        ["manifest", []],
        ["--cap", ["--secrets-only", "--cap", `tinycloud.encryption:encryption:${network}:decrypt`]],
        ["--permission", ["--secrets-only", "--permission", permissions]],
        ["filtered manifest", ["--secrets-only"]],
      ] as const) {
        const args = ["auth", "request", "--manifest", manifest, "--emit", ...flags];
        // An emitted artifact captures process.argv, not Command's test arguments.
        process.argv = [process.execPath, "tinycloud", ...args];
        const stderr = await run(registerAuthCommand, "", ...args);
        expect(recordedErrors).toEqual([]);
        const requested = outputs.at(-1)?.requested as Permission[];
        const wide = source !== "filtered manifest";
        expect({ source, rootKept: requested.some(row => row.path === network),
          warning: stderr.includes("whole-network decrypt alongside a named read") })
          .toEqual({ source, rootKept: wide, warning: wide });
      }
    } finally {
      process.argv = savedArgv;
    }
  });

  test("combining --renew and --no-renew is refused in either order on init, auth login, and auth rotate", async () => {
    for (const args of [
      ["init", "--name", profileName, "--host", HOST, "--paste", "--renew", "--no-renew"],
      ["init", "--name", profileName, "--host", HOST, "--paste", "--no-renew", "--renew"],
    ]) {
      await run(registerInitCommand, "", ...args);
      expect(recordedErrors).toEqual([expect.objectContaining({ code: "INVALID_ARGUMENT", exitCode: 2 })]);
    }
    for (const args of [
      ["auth", "login", "--method", "openkey", "--paste", "--renew", "--no-renew"],
      ["auth", "login", "--method", "openkey", "--paste", "--no-renew", "--renew"],
      ["auth", "rotate", "--paste", "--renew", "--no-renew"],
      ["auth", "rotate", "--paste", "--no-renew", "--renew"],
    ]) {
      await run(registerAuthCommand, "", ...args);
      expect(recordedErrors).toEqual([expect.objectContaining({ code: "INVALID_ARGUMENT", exitCode: 2 })]);
    }
    expect(links).toBe(0);
  });

  test("auth rotate --renew on a local profile is refused before rotating", async () => {
    await ProfileManager.setProfile(profileName, {
      name: profileName, host: HOST, chainId: 1, spaceName: "default",
      did: "did:pkh:eip155:1:0x1111111111111111111111111111111111111111",
      authMethod: "local", posture: "local-owner-key", privateKey: "0x" + "1".repeat(64),
      createdAt: new Date().toISOString(),
    });
    await run(registerAuthCommand, "", "auth", "rotate", "--renew");
    expect(recordedErrors).toEqual([expect.objectContaining({ code: "INVALID_ARGUMENT", exitCode: 2 })]);
  });

  test("defense-in-depth removes a pre-existing empty approval-pending.json during rolled-back init cleanup", async () => {
    await createKeyOnlyProfile(profileName, HOST);
    await writeFile(pendingFile(), "[]\n");
    const { refusing } = await import("../auth/refused-approval.js");
    const key = await ProfileManager.getKey(profileName) as object;
    const { defaultProfile } = await ProfileManager.getConfig();
    await expect(refusing(
      { profileName, key, storedKey: key, createdProfile: { previousDefaultProfile: defaultProfile } },
      async () => { throw Object.assign(new Error("expired"), { code: "APPROVAL_REQUEST_EXPIRED" }); },
    )).rejects.toThrow("expired");
    expect(await ProfileManager.profileExists(profileName)).toBe(false);
    expect(await ProfileManager.listProfiles()).not.toContain(profileName);
    expect(existsSync(pendingFile())).toBe(false);
  });
});
