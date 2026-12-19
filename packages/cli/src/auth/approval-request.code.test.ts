// TC-4774: `--paste` with a renewal lease is the signed approval request, collected with the code OpenKey shows after
// Approve. Synthetic owner, agent key and results only: a local fixture stands in for OpenKey and the links API.
import { afterAll, afterEach, beforeEach, describe, expect, spyOn, test } from "bun:test";
import { chmodSync, mkdtempSync, statSync } from "node:fs";
import { rm } from "node:fs/promises";
import { PassThrough } from "node:stream";
import { createCipheriv, createECDH, createHash, createHmac, createPublicKey, randomBytes, verify } from "node:crypto";
import { join } from "node:path";
import { NodeWasmBindings, PrivateKeySigner } from "@tinycloud/node-sdk";
import { checkLinkRecord, parseApprovalRequest, signerFromJwk, type Ed25519PrivateJwk } from "@tinycloud/share-envelope/links";

const environmentKeys = ["HOME", "TC_HOME", "COURIER_HOME", "TC_LINKS_API_ORIGIN"] as const;
const original = Object.fromEntries(environmentKeys.map((name) => [name, process.env[name]]));
function restoreEnvironment(): void {
  for (const [name, value] of Object.entries(original)) {
    if (value === undefined) delete process.env[name]; else process.env[name] = value;
  }
}
const home = mkdtempSync("/var/tmp/TC4774-code-test-");
chmodSync(home, 0o700);
const fixtureEnvironment = { HOME: home, TC_HOME: join(home, "tc"), COURIER_HOME: join(home, "courier"), TC_LINKS_API_ORIGIN: "https://links.test" };
Object.assign(process.env, fixtureEnvironment);
// Imported after the fixture HOME is set, so no module resolves a real profile directory.
const { ProfileManager } = await import("../config/profiles.js");
const { profilePath } = await import("@tinycloud/operations/state");
const { readJson } = await import("../config/storage.js");
const { acquireApprovalRequest, approvalCodeOf, approvalCodeLine, linkLifeWords } = await import("./approval-request.js");
const { relayPublicJwkOf } = await import("./device-auth.js");
restoreEnvironment();

const PROFILE = "code";
const API = "https://openkey-api.test";
const wasm = new NodeWasmBindings();
const key = JSON.parse(wasm.createSessionManager().jwk("default")!) as Ed25519PrivateJwk;
const did = signerFromJwk(key).did;
const wallet = new PrivateKeySigner(randomBytes(32).toString("hex"));
const address = await wallet.getAddress();
const ownerDid = `did:pkh:eip155:1:${address}`;
const otherOwner = "did:pkh:eip155:1:0x000000000000000000000000000000000000dEaD";
const host = "https://node.test";
const spaceId = wasm.makeSpaceId(address, 1, "applications");
const requested = [{ service: "tinycloud.kv", space: "applications", path: "", actions: ["tinycloud.kv/list", "tinycloud.kv/get"] }];
const sha256 = (value: string) => createHash("sha256").update(value).digest("base64url");

/** OpenKey's side of one request: its result once approved, the code it showed, and who claimed that code. */
interface Approval { resultRef: string; resultExpiresAt: string; relay: unknown; code: string; codeExpiresAt: number; claimHash?: string }
let requests = new Map<string, { bodyCid: string; expiresAt: string; approval?: Approval }>();
let paths: string[] = [];
let redeems: Array<{ id: string; code: string; status: number }> = [];
let acks = 0;

async function openKey(request: Request): Promise<Response> {
  const url = new URL(request.url);
  paths.push(url.pathname);
  if (url.pathname === "/v1/links") {
    const checked = await checkLinkRecord(await request.json(), Date.now());
    const id = Array.from(randomBytes(26), (byte) => String.fromCharCode(97 + byte % 26)).join("");
    requests.set(id, { bodyCid: checked.header.bodyCid, expiresAt: checked.header.expiresAt });
    return Response.json({ id, expiresAt: checked.header.expiresAt }, { status: 201 });
  }
  if (url.pathname.startsWith("/api/delegation-codes")) return new Response("the generic code route is never used here", { status: 500 });
  const body = await request.json() as { bodyCid: string; approvalCode?: string; requestId?: string; ackId?: string };
  const discover = /^\/api\/approval-requests\/([a-z]+)\/result$/.exec(url.pathname);
  const id = discover?.[1] ?? body.requestId!;
  const state = requests.get(id);
  if (!state || state.bodyCid !== body.bodyCid) return Response.json({ code: "not_found" }, { status: 404 });
  // The requester proof, as OpenKey checks it: signed by the request's key over the action, request, body and (for a
  // code) the code's and the claim's hashes.
  const [header, payload, signature] = (request.headers.get("OpenKey-Session-Proof") ?? "").split(".");
  if (!header || !payload || !signature || !verify(null, Buffer.from(`${header}.${payload}`),
    createPublicKey({ key: { kty: key.kty, crv: key.crv, x: key.x }, format: "jwk" }), Buffer.from(signature, "base64url"))) return new Response(null, { status: 401 });
  const claims = JSON.parse(Buffer.from(payload, "base64url").toString("utf8")) as Record<string, unknown>;
  const action = discover ? "discover" : url.pathname.endsWith("/fetch") ? "fetch" : "ack";
  const claim = request.headers.get("OpenKey-Delegation-Claim");
  const code = typeof body.approvalCode === "string" ? body.approvalCode.trim().toLowerCase() : "";
  if (body.approvalCode !== undefined && (!claim || !/^[A-Za-z0-9_-]{22,128}$/.test(claim))) return Response.json({ code: "invalid_claim" }, { status: 400 });
  const ref = action === "discover" ? "" : state.approval?.resultRef ?? "";
  const credential = JSON.stringify([action, id, body.bodyCid, ref, action === "ack" ? body.ackId : "",
    ...(body.approvalCode === undefined ? [] : [sha256(code), sha256(claim!)])]);
  if (claims.htu !== request.url || claims.client_id !== "openkey-approval-result-v1" || claims.cred_hash !== sha256(credential)) return new Response(null, { status: 401 });
  const approval = state.approval;
  if (action === "discover") {
    if (body.approvalCode !== undefined) {
      const live = approval && approval.code === code && Date.now() < approval.codeExpiresAt &&
        (approval.claimHash === undefined || approval.claimHash === sha256(claim!));
      redeems.push({ id, code, status: live ? 200 : 404 });
      if (!live) return Response.json({ code: "approval_code_unavailable" }, { status: 404 });
      approval.claimHash = sha256(claim!);
    }
    if (!approval) return new Response(null, { status: 202 });
    return Response.json({ resultRef: approval.resultRef, expiresAt: approval.resultExpiresAt });
  }
  if (action === "fetch") return Response.json({ requestId: id, bodyCid: body.bodyCid, resultRef: approval!.resultRef, expiresAt: approval!.resultExpiresAt, relay: approval!.relay });
  acks++;
  return Response.json({ ackId: body.ackId, status: "acknowledged" });
}

async function signedDelegation(lifetimeSeconds = 3600) {
  const prepared = wasm.prepareSession({ abilities: { kv: { "": ["tinycloud.kv/list", "tinycloud.kv/get"] } }, address, chainId: 1,
    domain: "cli.example", spaceId, jwk: key, issuedAt: new Date(Date.now() - 1000).toISOString(), expirationTime: new Date(Date.now() + lifetimeSeconds * 1000).toISOString() });
  const signature = await wallet.signMessage(prepared.siwe);
  const session = wasm.completeSessionSetup({ ...prepared, signature });
  return { ...session, jwk: { kty: key.kty, crv: key.crv, x: key.x }, verificationMethod: did,
    address, chainId: 1, spaceId, ownerDid, siwe: prepared.siwe, signature } as Record<string, unknown> & { siwe: string };
}

interface SavedEntry { requestId: string; bodyCid: string; request: { resultEncryptionPublicJwk: { x: string; y: string }; resultDelivery?: string }; codeClaim?: string; resultRef?: string; requestExpiresAt: string; approvalUrl: string; expectedOwner?: string }
const PENDING = () => join(profilePath(PROFILE), "approval-pending.json");
const saved = async () => await readJson<SavedEntry[]>(PENDING()) ?? [];

/** The owner approves the saved request in OpenKey: the encrypted result is held and a five-minute code is shown. */
async function approve(entry: SavedEntry, code: string, codeLifeMs = 300_000): Promise<void> {
  const recipient = entry.request.resultEncryptionPublicJwk;
  const ephemeral = createECDH("prime256v1"); ephemeral.generateKeys();
  const shared = ephemeral.computeSecret(Buffer.concat([Buffer.from([4]), Buffer.from(recipient.x, "base64url"), Buffer.from(recipient.y, "base64url")]));
  const extracted = createHmac("sha256", Buffer.from(entry.requestId)).update(shared).digest();
  const encryptionKey = createHmac("sha256", extracted).update("openkey-device-relay-v1").update(Buffer.from([1])).digest();
  const nonce = randomBytes(12);
  const cipher = createCipheriv("aes-256-gcm", encryptionKey, nonce);
  cipher.setAAD(Buffer.from(entry.requestId));
  const delegation = await signedDelegation();
  const delegationExpiresAt = new Date(delegation.siwe.match(/^Expiration Time:\s*(.+)$/m)![1]!).toISOString();
  const plaintext = { resultVersion: 1, requestId: entry.requestId, requestDigest: entry.bodyCid, requesterDid: did, ownerDid, targetDid: did, delegationExpiresAt, delegation };
  const ciphertext = Buffer.concat([cipher.update(JSON.stringify(plaintext), "utf8"), cipher.final(), cipher.getAuthTag()]);
  requests.get(entry.requestId)!.approval = { resultRef: `result-${entry.requestId}`, resultExpiresAt: new Date(Date.now() + 600_000).toISOString(),
    relay: { version: 1, algorithm: "ECDH-P256-A256GCM", ephemeralPublicJwk: relayPublicJwkOf(ephemeral), nonce: nonce.toString("base64url"), ciphertext: ciphertext.toString("base64url") },
    code, codeExpiresAt: Date.now() + codeLifeMs };
}

/** stdin as a pipe (no terminal) carrying `text`, then its end. */
function piped(text: string) {
  const stream = new PassThrough();
  stream.end(text);
  return { stream, interactive: false };
}

const shown: Array<{ approvalUrl: string; expiresAt: string }> = [];
const ACQUIRE = { profileName: PROFILE, jwk: key, host, permissions: requested, expectedOwner: ownerDid, expiry: "1h",
  openkeyHost: "https://openkey.example", openkeyApiHost: API, noPopup: true, paste: true,
  onApprovalRequest: (request: { approvalUrl: string; expiresAt: string }) => { shown.push(request); } };
const acquire = (stdin: string, options: Record<string, unknown> = {}) =>
  acquireApprovalRequest(did, { ...ACQUIRE, pasteInput: piped(stdin), ...options } as never);
/** The first run: no code on stdin, so it makes and saves the request and ends pending. */
async function firstRun(options: Record<string, unknown> = {}): Promise<SavedEntry> {
  await expect(acquire("", options)).rejects.toMatchObject({ code: "APPROVAL_PENDING", exitCode: 8 });
  const [entry] = await saved();
  return entry!;
}

let fetchSpy: ReturnType<typeof spyOn>;
beforeEach(async () => {
  Object.assign(process.env, fixtureEnvironment);
  requests = new Map(); paths = []; redeems = []; acks = 0; shown.length = 0;
  fetchSpy = spyOn(globalThis, "fetch").mockImplementation(Object.assign(async (input: Parameters<typeof globalThis.fetch>[0], init?: RequestInit) =>
    openKey(input instanceof Request ? input : new Request(input instanceof URL ? input.href : input, init)), { preconnect: globalThis.fetch.preconnect }));
  await ProfileManager.setProfile(PROFILE, { name: PROFILE, did, sessionDid: did, ownerDid, host, chainId: 1, spaceName: "applications", createdAt: new Date().toISOString(), authMethod: "openkey", posture: "owner-openkey" });
  await ProfileManager.setKey(PROFILE, key);
  await ProfileManager.clearSession(PROFILE);
});
afterEach(async () => {
  fetchSpy.mockRestore();
  await rm(PENDING(), { force: true });
  restoreEnvironment();
});
afterAll(async () => {
  await rm(home, { recursive: true, force: true });
});

describe("the request and its code line", () => {
  test("a run with no code makes the signed request with code delivery, saves it with its claim (mode 0600) before the link shows, and ends pending", async () => {
    const error = await acquire("").catch((failure: unknown) => failure) as { code: string; exitCode: number; message: string; metadata?: { pending?: Record<string, unknown> } };
    expect(error).toMatchObject({ code: "APPROVAL_PENDING", exitCode: 8 });
    const [entry] = await saved();
    expect(entry!.request.resultDelivery).toBe("code");
    expect(parseApprovalRequest(entry!.request).resultDelivery).toBe("code");
    expect(entry!.codeClaim).toMatch(/^[A-Za-z0-9_-]{43}$/);
    expect(statSync(PENDING()).mode & 0o777).toBe(0o600);
    expect(error.message).toContain(`Open this link within 24 hours to approve: ${entry!.approvalUrl}. After you click Approve, paste the 8-character code back here within 5 minutes.`);
    expect(error.message).not.toMatch(/secret/i);
    expect(error.metadata?.pending).toMatchObject({ approvalUrl: entry!.approvalUrl, expiresAt: entry!.requestExpiresAt });
    expect(shown.map((request) => request.approvalUrl)).toEqual([entry!.approvalUrl]);
    expect(paths.filter((path) => path === "/v1/links")).toHaveLength(1);
  });

  test("the line's lifetime comes from the link's expiry: 24 hours for a named owner, 1 hour without one", async () => {
    const pinned = await firstRun();
    expect(Date.parse(pinned.requestExpiresAt) - Date.now()).toBeGreaterThan(24 * 3600_000 - 60_000);
    await rm(PENDING(), { force: true });
    const unpinned = await firstRun({ expectedOwner: undefined });
    expect(Date.parse(unpinned.requestExpiresAt) - Date.now()).toBeLessThanOrEqual(3600_000);
    const now = Date.parse("2026-12-18T12:00:00.000Z");
    expect(linkLifeWords(new Date(now + 24 * 3600_000 - 1000).toISOString(), now)).toBe("24 hours");
    expect(linkLifeWords(new Date(now + 3600_000 - 1000).toISOString(), now)).toBe("1 hour");
    expect(linkLifeWords(new Date(now + 20 * 60_000).toISOString(), now)).toBe("20 minutes");
    expect(approvalCodeLine("https://openkey.example/a/x", new Date(now + 3600_000).toISOString(), now))
      .toBe("Open this link within 1 hour to approve: https://openkey.example/a/x. After you click Approve, paste the 8-character code back here within 5 minutes.");
  });

  test("a code is 8 characters of OpenKey's alphabet, trimmed and in lower case", () => {
    expect(approvalCodeOf("  ABCD-2345\n")).toBe("abcd-2345");
    for (const text of ["abcd-234", "abcd-2341", "abc!-2345", "abcd-2345-wxyz", ""]) expect(approvalCodeOf(text)).toBeUndefined();
  });

  test("a code typed without its hyphen, or with a space or spaces in it, is the same code", () => {
    for (const text of ["abcd2345", "abcd 2345", "ABCD2345\n", " abcd  2345 ", "ab cd-23 45"]) expect(approvalCodeOf(text)).toBe("abcd-2345");
  });

  test("the request's place in a run of several is the pending object's step and of", async () => {
    await expect(acquire("", { approvalStep: { step: 2, of: 3 } })).rejects.toMatchObject({
      code: "APPROVAL_PENDING", exitCode: 8, metadata: { pending: expect.objectContaining({ step: 2, of: 3 }) } });
  });

  test("a request for a named owner passes the owner notice to the caller's hook with the link", async () => {
    const notices: Array<string | undefined> = [];
    await expect(acquire("", { onApprovalRequest: (request: { ownerNotice?: string }) => { notices.push(request.ownerNotice); } }))
      .rejects.toMatchObject({ code: "APPROVAL_PENDING" });
    expect(notices).toHaveLength(1);
    expect(notices[0]).toContain(address);
  });
});

describe("redeeming the code", () => {
  test("the owner's code collects the approval through the request's own redeem, never the generic code route; nothing is ACKed before the save", async () => {
    const entry = await firstRun();
    await approve(entry, "abcd-2345");
    const delegation = await acquire("ABCD-2345\n") as Record<string, unknown>;
    expect(delegation.ownerDid).toBe(ownerDid);
    expect(redeems).toEqual([{ id: entry.requestId, code: "abcd-2345", status: 200 }]);
    expect(paths.some((path) => path.startsWith("/api/delegation-codes"))).toBe(false);
    expect(paths.filter((path) => path === "/v1/links")).toHaveLength(1);
    expect((await saved())[0]!.resultRef).toBe(`result-${entry.requestId}`);
    expect(acks).toBe(0);
  });

  test("a code typed without its hyphen is redeemed as OpenKey shows it, and the redeem is the run's only status check", async () => {
    const entry = await firstRun();
    await approve(entry, "abcd-2345");
    paths = [];
    const delegation = await acquire("abcd 2345\n") as Record<string, unknown>;
    expect(delegation.ownerDid).toBe(ownerDid);
    expect(redeems).toEqual([{ id: entry.requestId, code: "abcd-2345", status: 200 }]);
    expect(paths.filter((path) => path === `/api/approval-requests/${entry.requestId}/result`)).toHaveLength(1);
  });

  test("a saved request with no approval-code claim is refused with APPROVAL_STATE_INVALID before OpenKey is asked", async () => {
    const entry = await firstRun();
    await approve(entry, "abcd-2345");
    const stored = await readJson<Array<Record<string, unknown>>>(PENDING());
    delete stored![0]!.codeClaim;
    await Bun.write(PENDING(), JSON.stringify(stored));
    paths = [];
    await expect(acquire("abcd-2345\n")).rejects.toMatchObject({ code: "APPROVAL_STATE_INVALID", exitCode: 2 });
    expect(redeems).toEqual([]);
  });

  test("a code with no saved request is refused and makes no request", async () => {
    await expect(acquire("abcd-2345\n")).rejects.toMatchObject({ code: "APPROVAL_CODE_NO_REQUEST", exitCode: 2 });
    expect(paths).toEqual([]);
    expect(await saved()).toEqual([]);
  });

  test("another request's code is refused (404 from OpenKey) and nothing is saved; the request stays to resume", async () => {
    const mine = await firstRun();
    // Another requester's request, approved with its own code.
    const otherId = "zyxwvutsrqponmlkjihgfedcba";
    requests.set(otherId, { bodyCid: "other", expiresAt: mine.requestExpiresAt });
    await approve({ ...mine, requestId: otherId, bodyCid: "other" }, "wxyz-7777");
    const error = await acquire("wxyz-7777\n").catch((failure: unknown) => failure) as { code: string; exitCode: number; message: string; metadata?: { hint?: string } };
    expect(error).toMatchObject({ code: "APPROVAL_CODE_INVALID", exitCode: 2 });
    expect(error.message).toBe("That code isn't for this request, so nothing was saved. Open the link above, click Approve, and paste the code OpenKey shows.");
    expect(error.metadata?.hint).toContain(mine.approvalUrl);
    expect(redeems).toEqual([{ id: mine.requestId, code: "wxyz-7777", status: 404 }]);
    const [entry] = await saved();
    expect(entry!.requestId).toBe(mine.requestId);
    expect(entry!.resultRef).toBeUndefined();
    expect(await ProfileManager.getSession(PROFILE)).toBeNull();
    expect(acks).toBe(0);
  });

  test("a code another request already claimed is refused for this one", async () => {
    const mine = await firstRun();
    const otherId = "zyxwvutsrqponmlkjihgfedcba";
    requests.set(otherId, { bodyCid: "other", expiresAt: mine.requestExpiresAt });
    await approve({ ...mine, requestId: otherId, bodyCid: "other" }, "wxyz-7777");
    requests.get(otherId)!.approval!.claimHash = sha256("a-claim-saved-by-another-requester");
    await expect(acquire("wxyz-7777\n")).rejects.toMatchObject({ code: "APPROVAL_CODE_INVALID" });
    expect((await saved())[0]!.resultRef).toBeUndefined();
  });

  test("a code pasted before OpenKey has seen the request (its link never opened) is refused and the request stays", async () => {
    const mine = await firstRun();
    // OpenKey answers a code for a request it does not hold yet with `not_found`, then registers it on the plain check.
    const state = requests.get(mine.requestId)!;
    requests.delete(mine.requestId);
    fetchSpy.mockImplementation(Object.assign(async (input: Parameters<typeof globalThis.fetch>[0], init?: RequestInit) => {
      const request = input instanceof Request ? input : new Request(input instanceof URL ? input.href : input, init);
      if (!requests.has(mine.requestId) && request.headers.has("OpenKey-Delegation-Claim")) {
        paths.push(new URL(request.url).pathname);
        return Response.json({ code: "not_found" }, { status: 404 });
      }
      requests.set(mine.requestId, state);
      return openKey(request);
    }, { preconnect: globalThis.fetch.preconnect }));
    await expect(acquire("abcd-2345\n")).rejects.toMatchObject({ code: "APPROVAL_CODE_INVALID" });
    const [entry] = await saved();
    expect(entry!.requestId).toBe(mine.requestId);
    expect(entry!.resultRef).toBeUndefined();
  });

  test("text that is not a code is refused before OpenKey is asked", async () => {
    await firstRun();
    paths = [];
    await expect(acquire("hello\n")).rejects.toMatchObject({ code: "APPROVAL_CODE_INVALID", exitCode: 2, message: "That isn't an approval code. It has 8 characters, like abcd-2345." });
    expect(paths).toEqual([]);
  });

  test("a code past its 5 minutes is no loss: the saved request picks up the approval without a second approval", async () => {
    const entry = await firstRun();
    await approve(entry, "abcd-2345", -1);
    const delegation = await acquire("abcd-2345\n") as Record<string, unknown>;
    expect(delegation.ownerDid).toBe(ownerDid);
    expect(redeems).toEqual([{ id: entry.requestId, code: "abcd-2345", status: 404 }]);
    expect(paths.filter((path) => path === "/v1/links")).toHaveLength(1);
  });

  test("a re-run with no code after the owner approved picks the approval up without a code", async () => {
    const entry = await firstRun();
    await approve(entry, "abcd-2345");
    const delegation = await acquire("") as Record<string, unknown>;
    expect(delegation.ownerDid).toBe(ownerDid);
    expect(redeems).toEqual([]);
  });

  test("a re-run with no code before the owner approved ends pending again with the same link", async () => {
    const entry = await firstRun();
    const error = await acquire("").catch((failure: unknown) => failure) as { code: string; metadata?: { pending?: { approvalUrl: string } } };
    expect(error).toMatchObject({ code: "APPROVAL_PENDING", metadata: { pending: { approvalUrl: entry.approvalUrl } } });
    expect(paths.filter((path) => path === "/v1/links")).toHaveLength(1);
    expect(await saved()).toHaveLength(1);
  });

  test("a named owner's link approved by another account: OPENKEY_OWNER_MISMATCH, nothing saved, no ACK", async () => {
    const entry = await firstRun({ expectedOwner: otherOwner });
    await approve(entry, "abcd-2345");
    await expect(acquire("abcd-2345\n", { expectedOwner: otherOwner })).rejects.toMatchObject({ code: "OPENKEY_OWNER_MISMATCH" });
    expect(await saved()).toEqual([]);
    expect(await ProfileManager.getSession(PROFILE)).toBeNull();
    expect(acks).toBe(0);
  });

  test("a link without a named owner records the owner who approved it", async () => {
    const entry = await firstRun({ expectedOwner: undefined });
    expect(entry.expectedOwner).toBeUndefined();
    await approve(entry, "abcd-2345");
    const delegation = await acquire("abcd-2345\n", { expectedOwner: undefined }) as Record<string, unknown>;
    expect(delegation.ownerDid).toBe(ownerDid);
  });
});

describe("in a terminal", () => {
  test("the link and its line are shown by the prompt; a wrong code is explained and the prompt asks again", async () => {
    const entry = await firstRun();
    shown.length = 0;
    const stream = new PassThrough();
    const errors: string[] = [];
    const log = spyOn(console, "error").mockImplementation((...parts: unknown[]) => { errors.push(parts.join(" ")); });
    const stderr = spyOn(process.stderr, "write").mockImplementation((() => true) as never);
    try {
      const pending = acquireApprovalRequest(did, { ...ACQUIRE, pasteInput: { stream, interactive: true } } as never);
      stream.write("nope\n");
      await Bun.sleep(20);
      stream.write("wxyz-7777\n");
      await Bun.sleep(50);
      await approve(entry, "abcd-2345");
      stream.write("abcd-2345\n");
      const delegation = await pending as Record<string, unknown>;
      expect(delegation.ownerDid).toBe(ownerDid);
    } finally {
      log.mockRestore();
      stderr.mockRestore();
      stream.destroy();
    }
    expect(shown.map((request) => request.approvalUrl)).toEqual([entry.approvalUrl]);
    expect(errors).toContain("That isn't an approval code. It has 8 characters, like abcd-2345.");
    expect(errors).toContain("That code isn't for this request, so nothing was saved. Open the link above, click Approve, and paste the code OpenKey shows.");
    expect(redeems.map((redeem) => redeem.status)).toEqual([404, 200]);
  });
});
