import { afterAll, afterEach, beforeEach, describe, expect, spyOn, test, type Mock } from "bun:test";
import { chmodSync, existsSync, mkdtempSync } from "node:fs";
import { mkdir, readFile, readdir, rename, rm, stat, symlink, writeFile } from "node:fs/promises";
import { createCipheriv, createECDH, createHmac, createPublicKey, randomBytes, verify } from "node:crypto";
import { join } from "node:path";
import { NodeWasmBindings, PrivateKeySigner } from "@tinycloud/node-sdk";
import { signerFromJwk, type Ed25519PrivateJwk } from "@tinycloud/share-envelope/links";

const environmentKeys = ["HOME", "TC_HOME", "COURIER_HOME", "BUN_INSTALL_CACHE_DIR", "TC_LINKS_API_ORIGIN"] as const;
const snapshotEnvironment = () => Object.fromEntries(environmentKeys.map((key) => [key, process.env[key]]));
function restoreEnvironment(snapshot: Record<string, string | undefined>): void {
  for (const [name, value] of Object.entries(snapshot)) {
    if (value === undefined) delete process.env[name]; else process.env[name] = value;
  }
}

const original = snapshotEnvironment();
const home = mkdtempSync("/var/tmp/TC4910-coord-unit-");
chmodSync(home, 0o700);
const fixtureEnvironment = {
  HOME: home,
  TC_HOME: join(home, "tc"),
  COURIER_HOME: join(home, "courier"),
  BUN_INSTALL_CACHE_DIR: join(home, "bun-cache"),
  TC_LINKS_API_ORIGIN: "https://links.example",
};
Object.assign(process.env, fixtureEnvironment);

const { ProfileManager } = await import("../config/profiles.js");
const { profilePath } = await import("@tinycloud/operations/state");
const { readJson, writeJsonDurable } = await import("../config/storage.js");
const { clearProfileCredentials } = await import("../lib/logout-pending.js");
const {
  acquireApprovalRequest,
  ApprovalAlreadySatisfiedError,
  approvalHoldsKey,
  completeApprovalResult,
  configuredOrigin,
  dropApprovalsHoldingKey,
} = await import("./approval-request.js");
const { startAuthFlow } = await import("./browser-auth.js");
const {
  APPROVAL_COORD_DIR,
  CoordLockTimeoutError,
  APPROVAL_RETIRED_FILE,
  approvalMatchHash,
  MAX_RETIREMENT_ENTRIES,
  readApprovalRetirements,
  recordApprovalRetirement,
  RETIREMENT_TTL_MS,
  withApprovalMatchLock,
} = await import("./approval-coordination.js");
const { relayPublicJwkOf } = await import("./device-auth.js");
const { CLIError } = await import("../output/errors.js");
const { currentCommandEntryMs, recordCommandEntry } = await import("../lib/command-entry.js");
restoreEnvironment(original);
let caseEnvironment = original;

const wasm = new NodeWasmBindings();
const manager = wasm.createSessionManager();
const key = JSON.parse(manager.jwk("default")!) as Ed25519PrivateJwk;
const did = signerFromJwk(key).did;
const wallet = new PrivateKeySigner(randomBytes(32).toString("hex"));
const address = await wallet.getAddress();
const ownerDid = `did:pkh:eip155:1:${address}`;
const host = "https://node.example";
const spaceId = wasm.makeSpaceId(address, 1, "secrets");
const requestedFor = (name: string) => [
  { service: "tinycloud.kv", space: spaceId, path: `vault/secrets/${name}`, actions: ["tinycloud.kv/get"] },
];
const PROFILE = "coord-test";
const pendingPath = () => join(profilePath(PROFILE), "approval-pending.json");
const retiredPath = () => join(profilePath(PROFILE), APPROVAL_RETIRED_FILE);
const coordDir = () => join(profilePath(PROFILE), APPROVAL_COORD_DIR);

interface Pending {
  version: 1;
  request: {
    issuer: string;
    requestVersion: 1;
    targetDid: string;
    targetPublicJwk: { kty: string; crv: string; x: string };
    nodeOrigin: string;
    permissions: Array<{ service: string; space: string; path: string; actions: string[] }>;
    grantLifetimeSeconds: number;
    resultEncryptionPublicJwk: { kty: string; crv: string; x: string; y: string };
  };
  requestId: string;
  bodyCid: string;
  approvalUrl: string;
  requestExpiresAt: string;
  record: { header: unknown; signature: string };
  apiOrigin: string;
  linkApiOrigin: string;
  openkeyOrigin: string;
  relayPrivateKey: string;
  expectedOwner?: string;
  ackId: string;
  resultRef?: string;
  resultExpiresAt?: string;
  resultEnvelope?: unknown;
}

const results = new Map<string, { resultRef: string; expiresAt: string; relay: unknown }>();
const requestStatus = new Map<string, "pending" | "denied" | "expired" | "not_found">();
let linkPosts = 0;
let discoverCalls = 0;
let fetchCalls = 0;
let ackCalls = 0;
let onLinkPost: (() => Promise<void> | void) | undefined;
let onDiscover: ((requestId: string) => Promise<void> | void) | undefined;

const server = Bun.serve({
  hostname: "127.0.0.1",
  port: 0,
  async fetch(request) {
    const path = new URL(request.url).pathname;
    if (path === "/v1/links") {
      linkPosts++;
      await onLinkPost?.();
      const record = await request.json() as { header: { expiresAt: string } };
      const id = Array.from(randomBytes(26), (byte) => String.fromCharCode(97 + byte % 26)).join("");
      requestStatus.set(id, "pending");
      return Response.json({ id, expiresAt: record.header.expiresAt }, { status: 201 });
    }
    const body = await request.json() as { requestId?: string; bodyCid: string; ackId?: string };
    const [header, payload, signature] = (request.headers.get("OpenKey-Session-Proof") ?? "").split(".");
    if (!header || !payload || !signature || !verify(
      null,
      Buffer.from(`${header}.${payload}`),
      createPublicKey({ key: { kty: key.kty, crv: key.crv, x: key.x }, format: "jwk" }),
      Buffer.from(signature, "base64url"),
    )) {
      return new Response(null, { status: 401 });
    }
    const discover = path.match(/^\/api\/approval-requests\/([a-z]{26})\/result$/);
    if (discover) {
      discoverCalls++;
      const reqId = discover[1]!;
      await onDiscover?.(reqId);
      const st = requestStatus.get(reqId);
      if (st === "denied") return Response.json({ code: "expired_request", status: "denied" }, { status: 410 });
      if (st === "expired") return Response.json({ code: "expired_request" }, { status: 410 });
      if (st === "not_found") return Response.json({ code: "not_found" }, { status: 404 });
      const result = results.get(reqId);
      if (!result) return new Response(null, { status: 202 });
      return Response.json({ resultRef: result.resultRef, expiresAt: result.expiresAt });
    }
    const delivery = path.match(/^\/api\/approval-results\/([A-Za-z0-9_-]+)\/(fetch|ack)$/);
    const found = delivery ? [...results.entries()].find(([, value]) => value.resultRef === delivery[1]) : undefined;
    if (!delivery || !found) return new Response(null, { status: 404 });
    const [requestId, result] = found;
    if (delivery[2] === "fetch") {
      fetchCalls++;
      return Response.json({ requestId, bodyCid: body.bodyCid, resultRef: result.resultRef, expiresAt: result.expiresAt, relay: result.relay });
    }
    ackCalls++;
    return Response.json({ ackId: body.ackId, status: "acknowledged" });
  },
});

async function signedDelegation(name = "API_KEY") {
  const prepared = wasm.prepareSession({
    abilities: { kv: { [`vault/secrets/${name}`]: ["tinycloud.kv/get"] } },
    address,
    chainId: 1,
    domain: "cli.example",
    spaceId,
    jwk: key,
    issuedAt: new Date(Date.now() - 1000).toISOString(),
    expirationTime: new Date(Date.now() + 3_590_000).toISOString(),
  });
  const signature = await wallet.signMessage(prepared.siwe);
  const session = wasm.completeSessionSetup({ ...prepared, signature });
  return {
    ...session,
    jwk: { kty: key.kty, crv: key.crv, x: key.x },
    verificationMethod: did,
    address,
    chainId: 1,
    spaceId,
    ownerDid,
    siwe: prepared.siwe,
    signature,
  };
}

async function approveEntry(entry: Pending, name = "API_KEY"): Promise<void> {
  const delegation = await signedDelegation(name);
  const recipient = entry.request.resultEncryptionPublicJwk;
  const ephemeral = createECDH("prime256v1");
  ephemeral.generateKeys();
  const shared = ephemeral.computeSecret(
    Buffer.concat([Buffer.from([4]), Buffer.from(recipient.x, "base64url"), Buffer.from(recipient.y, "base64url")]),
  );
  const extracted = createHmac("sha256", Buffer.from(entry.requestId)).update(shared).digest();
  const encryptionKey = createHmac("sha256", extracted).update("openkey-device-relay-v1").update(Buffer.from([1])).digest();
  const nonce = randomBytes(12);
  const cipher = createCipheriv("aes-256-gcm", encryptionKey, nonce);
  cipher.setAAD(Buffer.from(entry.requestId));
  const delegationExpiresAt = new Date((delegation.siwe as string).match(/^Expiration Time:\s*(.+)$/m)![1]!).toISOString();
  const plaintext = {
    resultVersion: 1,
    requestId: entry.requestId,
    requestDigest: entry.bodyCid,
    requesterDid: did,
    ownerDid,
    targetDid: did,
    delegationExpiresAt,
    delegation,
  };
  const ciphertext = Buffer.concat([cipher.update(JSON.stringify(plaintext), "utf8"), cipher.final(), cipher.getAuthTag()]);
  results.set(entry.requestId, {
    resultRef: randomBytes(24).toString("base64url"),
    expiresAt: new Date(Date.now() + 600_000).toISOString(),
    relay: {
      version: 1,
      algorithm: "ECDH-P256-A256GCM",
      ephemeralPublicJwk: relayPublicJwkOf(ephemeral),
      nonce: nonce.toString("base64url"),
      ciphertext: ciphertext.toString("base64url"),
    },
  });
}

const send = globalThis.fetch;
let fetchSpy: Mock<typeof fetch> | undefined;
async function route(input: Parameters<typeof fetch>[0], init?: RequestInit): Promise<Response> {
  const url = new URL(input instanceof Request ? input.url : String(input));
  if (url.origin === "https://links.example" && url.pathname === "/v1/links") {
    return send(server.url.origin + url.pathname, init);
  }
  if (url.origin !== server.url.origin) throw new Error(`Unexpected external request: ${url.href}`);
  return send(input, init);
}
const routed = Object.assign(route, { preconnect: send.preconnect });

function baseOptions(overrides: Record<string, unknown> = {}) {
  return {
    profileName: PROFILE,
    jwk: key,
    host,
    permissions: requestedFor("API_KEY"),
    expectedOwner: ownerDid,
    expiry: "1h",
    openkeyHost: "https://openkey.example",
    openkeyApiHost: server.url.origin,
    noPopup: true,
    coordinatePending: true,
    ...overrides,
  };
}

async function catchCliError(run: () => Promise<unknown>): Promise<InstanceType<typeof CLIError>> {
  try {
    await run();
  } catch (error) {
    if (error instanceof CLIError) return error;
    throw error;
  }
  throw new Error("Expected CLIError but promise resolved");
}

beforeEach(async () => {
  caseEnvironment = snapshotEnvironment();
  Object.assign(process.env, fixtureEnvironment);
  results.clear();
  requestStatus.clear();
  linkPosts = 0;
  discoverCalls = 0;
  fetchCalls = 0;
  ackCalls = 0;
  onLinkPost = undefined;
  onDiscover = undefined;
  await rm(profilePath(PROFILE), { recursive: true, force: true });
  await ProfileManager.setProfile(PROFILE, {
    name: PROFILE,
    did,
    sessionDid: did,
    ownerDid,
    host,
    chainId: 1,
    spaceName: "secrets",
    createdAt: new Date().toISOString(),
    authMethod: "openkey",
    posture: "owner-openkey",
  });
  await ProfileManager.setKey(PROFILE, key);
  await ProfileManager.clearSession(PROFILE);
  fetchSpy = spyOn(globalThis, "fetch").mockImplementation(routed);
});

afterEach(async () => {
  fetchSpy?.mockRestore();
  restoreEnvironment(caseEnvironment);
});

afterAll(async () => {
  server.stop(true);
  await rm(home, { recursive: true, force: true });
});

describe("TC-4910 approval coordination", () => {
  test.each(["symlink", "file"])("rejects a %s in place of the coordination directory", async (kind) => {
    const target = join(home, "target");
    await mkdir(target, { recursive: true });
    chmodSync(target, 0o755);
    if (kind === "symlink") await symlink(target, coordDir());
    else await writeFile(coordDir(), "");
    await expect(acquireApprovalRequest(did, baseOptions())).rejects.toThrow("must be a real directory");
    expect(linkPosts).toBe(0);
    expect(await readdir(target)).toEqual([]);
    expect((await stat(target)).mode & 0o777).toBe(0o755);
  });

  test("repairs an existing coordination directory before using it", async () => {
    await mkdir(coordDir());
    chmodSync(coordDir(), 0o755);
    await withApprovalMatchLock(PROFILE, "a".repeat(64), async () => {
      expect((await stat(coordDir())).mode & 0o777).toBe(0o700);
    });
  });

  test("a replacement key cannot become the baseline for a captured request", async () => {
    const options = baseOptions();
    await ProfileManager.setKey(PROFILE, JSON.parse(wasm.createSessionManager().jwk("default")!));
    await expect(acquireApprovalRequest(did, options)).rejects.toMatchObject({ code: "AUTH_REQUIRED" });
    expect(linkPosts).toBe(0);
    expect(await readJson(pendingPath())).toBeNull();
  });

  test("release unlinks the lock before a local contender can see an inactive token", async () => {
    const tokens = (globalThis as unknown as Record<symbol, Set<string>>)[Symbol.for("tinycloud.cli.approvalCoordTokens.v1")]!;
    const remove = tokens.delete.bind(tokens);
    const path = join(coordDir(), `${"a".repeat(32)}.lock`);
    let existedAtDeletion: boolean | undefined;
    const deletion = spyOn(tokens, "delete").mockImplementation((token) => {
      existedAtDeletion = existsSync(path);
      return remove(token);
    });
    try { await withApprovalMatchLock(PROFILE, "a".repeat(64), async () => { expect(existsSync(path)).toBe(true); }); }
    finally { deletion.mockRestore(); }
    expect(existedAtDeletion).toBe(false);
  });

  test.each(["empty", "malformed", "different token", "different inode"])(
    "release leaves a lock with %s in place", async (change) => {
      const hash = "b".repeat(64);
      const path = join(coordDir(), `${hash.slice(0, 32)}.lock`);
      const replacement = await withApprovalMatchLock(PROFILE, hash, async () => {
        const owner = await readFile(path, "utf8");
        let replacement = owner;
        if (change === "empty") replacement = "";
        if (change === "malformed") replacement = "{";
        if (change === "different token") replacement = JSON.stringify({ ...JSON.parse(owner), token: "other" });
        if (change === "different inode") await rename(path, `${path}.old`);
        await writeFile(path, replacement);
        return replacement;
      });
      expect(await readFile(path, "utf8").catch(() => undefined)).toBe(replacement);
    },
  );

  test("release leaves the lock in place when acquisition did not capture its identity", async () => {
    const hash = "b".repeat(64);
    const path = join(coordDir(), `${hash.slice(0, 32)}.lock`);
    const displaced = `${path}.saved`;
    let moved = false;
    await withApprovalMatchLock(PROFILE, hash, async () => {
      await rename(displaced, path);
    }, { assertLive: async () => {
      if (!moved && existsSync(path)) {
        await rename(path, displaced);
        moved = true;
      }
    } });
    expect(existsSync(path)).toBe(true);
  });

  test("dead-owner recovery bounds profile lock contention by the caller deadline", async () => {
    await mkdir(coordDir());
    await writeFile(join(coordDir(), `${"c".repeat(32)}.lock`), JSON.stringify({
      pid: 999_999_999, instanceId: "dead", token: "dead", createdAtMs: Date.now(),
    }));
    let clock = 0;
    const lock = spyOn(ProfileManager, "withLock").mockImplementation(async () => {
      clock = 50;
      throw Object.assign(new Error("busy"), { code: "PROFILE_LOCK_TIMEOUT" });
    });
    try {
      await expect(withApprovalMatchLock(PROFILE, "c".repeat(64), async () => {}, {
        deadlineMs: 50, now: () => clock,
      })).rejects.toBeInstanceOf(CoordLockTimeoutError);
      expect(lock).toHaveBeenCalledTimes(1);
      expect(lock.mock.calls[0]![2]?.timeoutMs).toBe(50);
    } finally { lock.mockRestore(); }
  });

  test("stale signed-out cleanup preserves a new sign-in's coordination entries", async () => {
    const profile = await ProfileManager.getProfile(PROFILE);
    const other = join(coordDir(), "new.lock");
    let stale = false;
    await withApprovalMatchLock(PROFILE, "d".repeat(64), async () => {
      await clearProfileCredentials(PROFILE);
      stale = true;
    }, { assertLive: async () => {
      if (!stale) return;
      // Another invocation has started populating the directory during the transition.
      await mkdir(coordDir());
      await writeFile(other, "new owner");
      throw new Error("signed out");
    } });
    await ProfileManager.setProfile(PROFILE, profile);
    expect(await Bun.file(other).text()).toBe("new owner");
  });

  test("1. N=10 concurrent identical starts coalesce to 1 POST /v1/links with 0 profile lock timeouts and do not block ProfileManager.withLock", async () => {
    let releaseLinkPost!: () => void;
    const linkStarted = new Promise<void>((resolve) => {
      onLinkPost = async () => {
        resolve();
        await new Promise<void>((done) => { releaseLinkPost = done; });
      };
    });

    const deadline = Date.now() + 250;
    const burst = Array.from({ length: 10 }, () =>
      catchCliError(() => acquireApprovalRequest(did, baseOptions({
        approvalWait: { deadlineMs: deadline, step: 1, of: 1 },
      }))),
    );

    await linkStarted;
    // Unrelated ProfileManager.withLock must NOT block while /v1/links is in flight.
    const lockStart = Date.now();
    const lockRan = await ProfileManager.withLock(PROFILE, async () => "unblocked", { timeoutMs: 500 });
    expect(lockRan).toBe("unblocked");
    expect(Date.now() - lockStart).toBeLessThan(400);

    releaseLinkPost();
    const errors = await Promise.all(burst);
    expect(linkPosts).toBe(1);
    const urls = new Set(errors.map((err) => {
      expect(err.code).toBe("APPROVAL_PENDING");
      expect(err.exitCode).toBe(8);
      return (err.metadata?.pending as { approvalUrl: string }).approvalUrl;
    }));
    expect(urls.size).toBe(1);
    const saved = await readJson<Pending[]>(pendingPath());
    expect(saved?.length).toBe(1);
  });

  test("2. Canonical origin normalization coalesces case and trailing-slash variants to one match hash and one POST", async () => {
    const spec = {
      issuer: did,
      requestVersion: 1 as const,
      targetDid: did,
      targetPublicJwk: { kty: key.kty, crv: key.crv, x: key.x },
      nodeOrigin: host,
      permissions: requestedFor("API_KEY"),
      grantLifetimeSeconds: 3600,
    };
    const h1 = approvalMatchHash({
      spec,
      openkeyOrigin: configuredOrigin("https://openkey.example", "OpenKey"),
      apiOrigin: configuredOrigin("https://api.openkey.example", "OpenKey API"),
      linkApiOrigin: configuredOrigin("https://links.example", "Links API"),
      expectedOwner: ownerDid,
    });
    const h2 = approvalMatchHash({
      spec,
      openkeyOrigin: configuredOrigin("HTTPS://OPENKEY.EXAMPLE/", "OpenKey"),
      apiOrigin: configuredOrigin("HTTPS://API.OPENKEY.EXAMPLE/", "OpenKey API"),
      linkApiOrigin: configuredOrigin("HTTPS://LINKS.EXAMPLE/", "Links API"),
      expectedOwner: ownerDid.toLowerCase(),
    });
    expect(h1).toBe(h2);

    // Concurrent calls with different origin spellings coalesce to 1 POST /v1/links.
    let release!: () => void;
    const started = new Promise<void>((resolve) => {
      onLinkPost = async () => {
        resolve();
        await new Promise<void>((done) => { release = done; });
      };
    });
    const deadline = Date.now() + 250;
    process.env.TC_LINKS_API_ORIGIN = "HTTPS://LINKS.EXAMPLE/";
    const p1 = catchCliError(() => acquireApprovalRequest(did, baseOptions({
      openkeyHost: "HTTPS://OPENKEY.EXAMPLE/",
      openkeyApiHost: `${server.url.origin.toUpperCase()}/`,
      approvalWait: { deadlineMs: deadline, step: 1, of: 1 },
    })));
    await started;
    process.env.TC_LINKS_API_ORIGIN = "https://links.example";
    const p2 = catchCliError(() => acquireApprovalRequest(did, baseOptions({
      openkeyHost: "https://openkey.example",
      openkeyApiHost: server.url.origin,
      approvalWait: { deadlineMs: deadline, step: 1, of: 1 },
    })));
    release();
    const [e1, e2] = await Promise.all([p1, p2]);
    expect(linkPosts).toBe(1);
    expect((e1.metadata?.pending as { approvalUrl: string }).approvalUrl)
      .toBe((e2.metadata?.pending as { approvalUrl: string }).approvalUrl);
  });

  test("3. Concurrent collection runs 1 fetch / 1 commit and stale-snapshot waiter sees alreadySatisfied without second POST", async () => {
    await catchCliError(() => acquireApprovalRequest(did, baseOptions({
      approvalWait: { deadlineMs: Date.now() + 1000, step: 1, of: 1 },
    })));
    const entry = (await readJson<Pending[]>(pendingPath()))![0]!;
    await approveEntry(entry);

    let satisfied = false;
    let commits = 0;
    const runCollector = () => acquireApprovalRequest(did, baseOptions({
      alreadySatisfied: async () => satisfied,
      onApprovalCollected: async () => {
        commits++;
        // Simulate durable commit + pending removal before releasing per-match lock.
        await rm(pendingPath(), { force: true });
        satisfied = true;
      },
    }));

    const settled = await Promise.allSettled([runCollector(), runCollector()]);
    const fulfilled = settled.filter((r) => r.status === "fulfilled");
    const alreadySat = settled.filter(
      (r) => r.status === "rejected" && r.reason instanceof ApprovalAlreadySatisfiedError,
    );
    expect(fulfilled.length).toBe(1);
    expect(alreadySat.length).toBe(1);
    expect(fetchCalls).toBe(1);
    expect(commits).toBe(1);
    expect(linkPosts).toBe(1);

    // A waiter that started earlier (stale snapshot) and now enters coordination observes alreadySatisfied with 0 new POSTs.
    await expect(acquireApprovalRequest(did, baseOptions({
      alreadySatisfied: async () => satisfied,
    }))).rejects.toBeInstanceOf(ApprovalAlreadySatisfiedError);
    expect(linkPosts).toBe(1);
  });

  test("4a. Compact non-secret bounded retirement preserves overlapping decline/expiry without new link, while later serial retry creates new link", async () => {
    for (const [remoteState, expectedCode, expectedExit] of [
      ["denied", "APPROVAL_REQUEST_DECLINED", 5],
      ["expired", "APPROVAL_REQUEST_EXPIRED", 3],
    ] as const) {
      await rm(pendingPath(), { force: true });
      await rm(retiredPath(), { force: true });
      linkPosts = 0;

      // Create initial pending link.
      await catchCliError(() => acquireApprovalRequest(did, baseOptions({
        approvalWait: { deadlineMs: Date.now() + 1000, step: 1, of: 1 },
      })));
      const entry = (await readJson<Pending[]>(pendingPath()))![0]!;
      expect(linkPosts).toBe(1);

      // Mark declined/expired on OpenKey and capture an overlapping caller's startedAt BEFORE retirement completes.
      const overlapStartedAt = Date.now() - 50;
      requestStatus.set(entry.requestId, remoteState);

      const leaderErr = await catchCliError(() => acquireApprovalRequest(did, baseOptions({
        startedAtMs: overlapStartedAt,
        approvalWait: { deadlineMs: Date.now() + 1000, step: 1, of: 1 },
      })));
      expect(leaderErr.code).toBe(expectedCode);
      expect(leaderErr.exitCode).toBe(expectedExit);

      // Inspect retirement file on disk: strictly 5 compact non-secret fields, mode 0600, NO approvalUrl/metadata/message.
      const rawRetired = await readJson<Record<string, unknown>[]>(retiredPath());
      expect(rawRetired?.length).toBe(1);
      expect(Object.keys(rawRetired![0]!).sort()).toEqual(["code", "completedAtMs", "exitCode", "matchHash", "requestId"]);
      expect(JSON.stringify(rawRetired)).not.toContain("approvalUrl");
      expect(JSON.stringify(rawRetired)).not.toContain("openkey.example");
      expect((await stat(retiredPath())).mode & 0o777).toBe(0o600);

      // Overlapping caller (startedAt <= completedAtMs) observes terminal outcome WITHOUT creating a new link.
      const overlapErr = await catchCliError(() => acquireApprovalRequest(did, baseOptions({
        startedAtMs: overlapStartedAt,
        approvalWait: { deadlineMs: Date.now() + 1000, step: 1, of: 1 },
      })));
      expect(overlapErr.code).toBe(expectedCode);
      expect(overlapErr.exitCode).toBe(expectedExit);
      expect(linkPosts).toBe(1);

      // Later deliberate serial retry (startedAt > completedAtMs) evicts stale retirement and creates a fresh link.
      const completedAtMs = rawRetired![0]!.completedAtMs as number;
      const serialErr = await catchCliError(() => acquireApprovalRequest(did, baseOptions({
        startedAtMs: completedAtMs + 10,
        approvalWait: { deadlineMs: Date.now() + 1000, step: 1, of: 1 },
      })));
      expect(serialErr.code).toBe("APPROVAL_PENDING");
      expect(serialErr.exitCode).toBe(8);
      expect(linkPosts).toBe(2);
      expect(await readJson(retiredPath())).toBeNull();
    }
  });

  test("interrupted collection retires an expired result after unrelated ordinary recovery and coordinated polling", async () => {
    const resume = (startedAtMs = Date.now()) => catchCliError(() => acquireApprovalRequest(did, baseOptions({
      startedAtMs, approvalWait: { deadlineMs: Date.now() + 1000, step: 1, of: 1 },
    })));
    expect((await resume()).code).toBe("APPROVAL_PENDING");
    const pollOther = () => catchCliError(() => acquireApprovalRequest(did, baseOptions({
      permissions: requestedFor("OTHER_KEY"), approvalWait: { deadlineMs: Date.now(), step: 1, of: 1 },
    })));
    expect((await pollOther()).code).toBe("APPROVAL_PENDING");
    const [entry, other] = (await readJson<Pending[]>(pendingPath()))!;
    expect(Date.parse(entry!.requestExpiresAt)).toBeGreaterThan(Date.now());
    await writeJsonDurable(pendingPath(), [{
      ...entry, resultRef: "r".repeat(40), resultExpiresAt: new Date(Date.now() - 1).toISOString(),
    }, other]);
    linkPosts = 0;

    await completeApprovalResult(PROFILE);
    const beforePoll = discoverCalls;
    expect((await pollOther()).code).toBe("APPROVAL_PENDING");
    expect(discoverCalls).toBe(beforePoll + 1);
    expect(await readJson(retiredPath())).toBeNull();

    const overlap = Date.now();
    expect(await resume()).toMatchObject({ code: "APPROVAL_REQUEST_EXPIRED", exitCode: 3 });
    expect((await readJson<Pending[]>(pendingPath()))?.map((item) => item.requestId)).toEqual([other!.requestId]);
    const [record] = await readApprovalRetirements(PROFILE);
    expect(record).toMatchObject({ requestId: entry!.requestId, code: "APPROVAL_REQUEST_EXPIRED", exitCode: 3 });
    expect((await resume(overlap)).code).toBe("APPROVAL_REQUEST_EXPIRED");
    expect(linkPosts).toBe(0);
    expect((await resume(record!.completedAtMs + 1)).code).toBe("APPROVAL_PENDING");
    expect(linkPosts).toBe(1);
  });

  test("ordinary recovery ignores expired results and prunes them once their links expire", async () => {
    const direct = () => catchCliError(() => acquireApprovalRequest(did, baseOptions({
      coordinatePending: false, approvalWait: { deadlineMs: Date.now() + 1_000, step: 1, of: 1 },
    })));
    expect(await direct()).toMatchObject({ code: "APPROVAL_PENDING", exitCode: 8 });
    const [entry] = (await readJson<Pending[]>(pendingPath()))!;
    const expired = {
      ...entry!, resultRef: "r".repeat(40), resultExpiresAt: new Date(Date.now() - 1).toISOString(), resultEnvelope: {},
    };
    await writeJsonDurable(pendingPath(), [expired]);

    await completeApprovalResult(PROFILE);
    expect((await readJson<Pending[]>(pendingPath()))?.map((item) => item.requestId)).toEqual([entry!.requestId]);
    expect(await direct()).toMatchObject({ code: "APPROVAL_PENDING", exitCode: 8 });
    expect(linkPosts).toBe(2);

    const [, fresh] = (await readJson<Pending[]>(pendingPath()))!;
    expect(fresh!.requestId).not.toBe(entry!.requestId);
    await writeJsonDurable(pendingPath(), [{ ...expired, requestExpiresAt: new Date().toISOString() }, fresh]);
    await completeApprovalResult(PROFILE);
    expect((await readJson<Pending[]>(pendingPath()))?.map((item) => item.requestId)).toEqual([fresh!.requestId]);
    expect([discoverCalls, fetchCalls, ackCalls]).toEqual([0, 0, 0]);
    const files = await readdir(profilePath(PROFILE));
    expect(files).not.toContain(APPROVAL_COORD_DIR);
    expect(files).not.toContain(APPROVAL_RETIRED_FILE);
  });

  test("cleanup prunes expired results with staged keys or legacy invitation context before their links expire", async () => {
    const pending = await catchCliError(() => acquireApprovalRequest(did, baseOptions({
      coordinatePending: false, approvalWait: { deadlineMs: Date.now() + 1_000, step: 1, of: 1 },
    })));
    expect(pending.code).toBe("APPROVAL_PENDING");
    const [entry] = (await readJson<Pending[]>(pendingPath()))!;
    const signingKey = JSON.parse(wasm.createSessionManager().jwk("default")!) as Ed25519PrivateJwk;
    const now = Date.now();
    expect(Date.parse(entry!.requestExpiresAt)).toBeGreaterThan(now);
    const expired = { ...entry!, resultRef: "r".repeat(40), resultExpiresAt: new Date(now - 1).toISOString() };
    const context = {
      kind: "share-invitation", version: 1, invitationId: "01HZX3Z3Z3Z3Z3Z3Z3Z3Z3Z3Z3",
      recipientEmail: "reader@example.com", subjectKind: "session", subjectName: "plan",
      acceptanceExpiresAt: entry!.requestExpiresAt, accessExpiresAt: entry!.requestExpiresAt,
    };
    await writeJsonDurable(pendingPath(), [
      { ...expired, signingKey },
      { ...expired, requestId: "i".repeat(26), request: { ...expired.request, permissions: [], context } },
    ]);

    await dropApprovalsHoldingKey(PROFILE, signingKey.x);
    expect(existsSync(pendingPath())).toBe(false);
    expect(await approvalHoldsKey(PROFILE, signingKey.x)).toBe(false);
  });

  test("4b. Retirement table is bounded to MAX_RETIREMENT_ENTRIES and prunes expired TTL entries on access", async () => {
    const baseNow = 1_700_000_000_000;
    for (let i = 0; i < MAX_RETIREMENT_ENTRIES + 5; i++) {
      await recordApprovalRetirement(PROFILE, {
        matchHash: `${i.toString(16).padStart(64, "0")}`,
        requestId: `req-${i}`,
        completedAtMs: baseNow + i * 1000,
        code: "APPROVAL_REQUEST_DECLINED",
        exitCode: 5,
      }, baseNow + i * 1000);
    }
    const stored = await readApprovalRetirements(PROFILE, baseNow + (MAX_RETIREMENT_ENTRIES + 5) * 1000);
    expect(stored.length).toBe(MAX_RETIREMENT_ENTRIES);
    expect(stored[0]!.requestId).toBe(`req-${MAX_RETIREMENT_ENTRIES + 4}`);

    // Past TTL -> pruned to empty on read.
    const expired = await readApprovalRetirements(PROFILE, baseNow + (MAX_RETIREMENT_ENTRIES + 5) * 1000 + RETIREMENT_TTL_MS + 1);
    expect(expired).toEqual([]);
  });

  test("4c. Recovers pre-existing duplicate pending records without creating new approvals or deleting live duplicates", async () => {
    // Seed two matching pending records directly (simulating pre-TC-4910 duplicate state).
    await catchCliError(() => acquireApprovalRequest(did, baseOptions({
      approvalWait: { deadlineMs: Date.now() + 1000, step: 1, of: 1 },
    })));
    const first = (await readJson<Pending[]>(pendingPath()))![0]!;
    await rm(pendingPath(), { force: true });
    await catchCliError(() => acquireApprovalRequest(did, baseOptions({
      approvalWait: { deadlineMs: Date.now() + 1000, step: 1, of: 1 },
    })));
    const second = (await readJson<Pending[]>(pendingPath()))![0]!;
    await writeJsonDurable(pendingPath(), [first, second]);
    expect(linkPosts).toBe(2);

    // Case A: both duplicates are still live pending (202) -> preserves both on disk, exits 8, 0 new POSTs.
    const pendingBoth = await catchCliError(() => acquireApprovalRequest(did, baseOptions({
      approvalWait: { deadlineMs: Date.now() + 100, step: 1, of: 1 },
    })));
    expect(pendingBoth.code).toBe("APPROVAL_PENDING");
    expect(pendingBoth.exitCode).toBe(8);
    expect(linkPosts).toBe(2);
    expect((await readJson<Pending[]>(pendingPath()))?.length).toBe(2);

    // Case B: owner approves the second duplicate -> recovers and collects it with 0 new POSTs!
    await approveEntry(second);
    const recovered = await acquireApprovalRequest(did, baseOptions({
      approvalWait: { deadlineMs: Date.now() + 2000, step: 1, of: 1 },
    }));
    expect(recovered.delegationCid).toBeTruthy();
    expect(linkPosts).toBe(2);
  });

  test("5. Independent per-caller deadlines and verified pending status before presenting URL", async () => {
    await catchCliError(() => acquireApprovalRequest(did, baseOptions({
      approvalWait: { deadlineMs: Date.now() + 1000, step: 1, of: 1 },
    })));
    const entry = (await readJson<Pending[]>(pendingPath()))![0]!;

    // Leader polls with long deadline (3s), follower joins with short deadline (150ms).
    let leaderDone = false;
    let followerOpened = 0;
    const leaderStart = Date.now();
    const leader = catchCliError(() => acquireApprovalRequest(did, baseOptions({
      approvalWait: { deadlineMs: leaderStart + 2500, step: 1, of: 1 },
    }))).then((err) => { leaderDone = true; return err; });

    const followerStart = Date.now();
    const followerErr = await catchCliError(() => acquireApprovalRequest(did, baseOptions({
      approvalWait: { deadlineMs: followerStart + 150, step: 1, of: 1 },
      onApprovalRequest: () => { followerOpened++; },
    })));
    const followerElapsed = Date.now() - followerStart;
    expect(followerErr.code).toBe("APPROVAL_PENDING");
    expect(followerErr.exitCode).toBe(8);
    expect(followerElapsed).toBeLessThan(1200);
    expect(leaderDone).toBe(false);
    expect(followerOpened).toBe(1);

    // Now decline the request while leader is still polling -> leader observes decline cleanly!
    requestStatus.set(entry.requestId, "denied");
    const leaderErr = await leader;
    expect(leaderErr.code).toBe("APPROVAL_REQUEST_DECLINED");
    expect(leaderErr.exitCode).toBe(5);

    // Verify link is NOT presented when resumed request is already declined (no 202).
    let offeredAfterDecline = 0;
    const declinedErr = await catchCliError(() => acquireApprovalRequest(did, baseOptions({
      startedAtMs: leaderStart,
      onApprovalRequest: () => { offeredAfterDecline++; },
      approvalWait: { deadlineMs: Date.now() + 500, step: 1, of: 1 },
    })));
    expect(declinedErr.code).toBe("APPROVAL_REQUEST_DECLINED");
    expect(offeredAfterDecline).toBe(0);
  });

  test("6. Logout fence clears coordination/retirement files and stops in-flight link creation and polling", async () => {
    // Seed pending + retired + coord dir, then run clearProfileCredentials.
    await recordApprovalRetirement(PROFILE, {
      matchHash: "a".repeat(64),
      requestId: "req-logout",
      completedAtMs: Date.now(),
      code: "APPROVAL_REQUEST_DECLINED",
      exitCode: 5,
    });
    await mkdir(coordDir(), { recursive: true });
    await writeFile(join(coordDir(), "stale.lock"), "{}");

    await clearProfileCredentials(PROFILE, true, false, true);
    expect(await readJson(retiredPath())).toBeNull();
    expect(await readdir(coordDir()).catch(() => null)).toBeNull();

    // Restore signed-in profile and verify in-flight logout during /v1/links aborts cleanly without writing pending.
    await ProfileManager.setProfile(PROFILE, {
      name: PROFILE, did, sessionDid: did, ownerDid, host, chainId: 1, spaceName: "secrets",
      createdAt: new Date().toISOString(), authMethod: "openkey", posture: "owner-openkey",
    });
    await ProfileManager.setKey(PROFILE, key);

    onLinkPost = async () => {
      await clearProfileCredentials(PROFILE, true, false, false);
    };
    const err = await catchCliError(() => acquireApprovalRequest(did, baseOptions({
      approvalWait: { deadlineMs: Date.now() + 1000, step: 1, of: 1 },
    })));
    expect(err.code).toBe("AUTH_REQUIRED");
    expect(err.exitCode).toBe(3);
    expect(await readJson(pendingPath())).toBeNull();
    expect(await readJson(retiredPath())).toBeNull();
  });

  test("7. Dead leader lock is reclaimed cleanly without CANCELLED", async () => {
    const hash = "b".repeat(64);
    await mkdir(coordDir(), { recursive: true, mode: 0o700 });
    const lockPath = join(coordDir(), `${hash.slice(0, 32)}.lock`);
    // Write a lock owned by a provably non-existent PID (dead leader).
    await writeFile(lockPath, JSON.stringify({
      pid: 999_999_999,
      instanceId: "dead-leader",
      token: "dead-token",
      createdAtMs: Date.now() - 1000,
    }), { mode: 0o600 });

    const ran = await withApprovalMatchLock(PROFILE, hash, async () => "reclaimed", {
      deadlineMs: Date.now() + 2000,
    });
    expect(ran).toBe("reclaimed");
  });

  test("8. recordCommandEntry captures earliest startup timestamp once and never overwrites it", () => {
    const first = recordCommandEntry(1_700_000_001_000);
    const second = recordCommandEntry(first + 500);
    expect(second).toBe(first);
    expect(currentCommandEntryMs()).toBe(first);
  });

  test("9. Logout during Phase 1 match-lock contention aborts leader and follower with AUTH_REQUIRED and leaves no .approval-coord", async () => {
    let releaseLinkPost!: () => void;
    const linkStarted = new Promise<void>((resolve) => {
      onLinkPost = async () => {
        resolve();
        await new Promise<void>((done) => { releaseLinkPost = done; });
      };
    });

    const leader = catchCliError(() => acquireApprovalRequest(did, baseOptions({
      approvalWait: { deadlineMs: Date.now() + 5_000, step: 1, of: 1 },
    })));
    await linkStarted;

    // Follower spins waiting on the per-match coordination lock while leader is stalled in /v1/links.
    const follower = catchCliError(() => acquireApprovalRequest(did, baseOptions({
      approvalWait: { deadlineMs: Date.now() + 5_000, step: 1, of: 1 },
    })));
    await new Promise((r) => setTimeout(r, 80));

    // Logout runs while both leader and follower are active!
    await clearProfileCredentials(PROFILE, true, false, false);
    // Give follower a couple retry ticks to observe logout before releasing leader.
    const followerErr = await follower;
    expect(followerErr.code).toBe("AUTH_REQUIRED");
    expect(followerErr.exitCode).toBe(3);

    releaseLinkPost();
    const leaderErr = await leader;
    expect(leaderErr.code).toBe("AUTH_REQUIRED");
    expect(leaderErr.exitCode).toBe(3);

    const files = await readdir(profilePath(PROFILE));
    expect(files).not.toContain(APPROVAL_COORD_DIR);
    expect(files).not.toContain("approval-pending.json");
    expect(files).not.toContain(APPROVAL_RETIRED_FILE);
  });

  test("10. updatePending TOCTOU fence refuses to write approval-pending.json if logout lands before ProfileManager.withLock", async () => {
    let signOutAndRelease!: () => void;
    let outerDoneResolve!: () => void;
    const outerDone = new Promise<void>((r) => { outerDoneResolve = r; });
    const profileLockAcquired = new Promise<void>((resolve) => {
      void ProfileManager.withLock(PROFILE, async () => {
        resolve();
        await new Promise<void>((go) => { signOutAndRelease = go; });
        const profile = await ProfileManager.getProfile(PROFILE);
        await ProfileManager.setProfileDurable(PROFILE, { ...profile, authSignedOut: true });
        await ProfileManager.removeKey(PROFILE);
        outerDoneResolve();
      }, { requireProfile: true, timeoutMs: 5_000 });
    });
    await profileLockAcquired;

    // /v1/links completes and the lock-free assertApprovalProfileLive() passes while profile is still signed in;
    // updatePending then waits on ProfileManager.withLock, where logout lands first and updatePending must abort.
    onLinkPost = () => {
      setTimeout(() => signOutAndRelease(), 60);
    };

    const err = await catchCliError(() => acquireApprovalRequest(did, baseOptions({
      approvalWait: { deadlineMs: Date.now() + 5_000, step: 1, of: 1 },
    })));
    await outerDone;
    expect(err.code).toBe("AUTH_REQUIRED");
    expect(err.exitCode).toBe(3);
    expect(await readJson(pendingPath())).toBeNull();
  });

  test("11. retireEntry persists retirement and clears approval-pending.json even when 410 arrives after approvalWait.deadlineMs", async () => {
    await catchCliError(() => acquireApprovalRequest(did, baseOptions({
      approvalWait: { deadlineMs: Date.now() + 1_000, step: 1, of: 1 },
    })));
    const entry = (await readJson<Pending[]>(pendingPath()))![0]!;
    requestStatus.set(entry.requestId, "denied");

    // Advance synthetic clock past deadlineMs during discover so 0ms remain on approvalWait when retireEntry runs!
    const baseNow = Date.now();
    let syntheticNow = baseNow;
    onDiscover = () => {
      syntheticNow = baseNow + 10_000;
    };

    const err = await catchCliError(() => acquireApprovalRequest(did, baseOptions({
      approvalWait: {
        deadlineMs: baseNow + 1_000,
        step: 1,
        of: 1,
        now: () => syntheticNow,
        sleep: async () => undefined,
      },
    })));
    expect(err.code).toBe("APPROVAL_REQUEST_DECLINED");
    expect(err.exitCode).toBe(5);
    expect(await readJson(pendingPath())).toBeNull();
    const retired = await readApprovalRetirements(PROFILE, syntheticNow);
    expect(retired.length).toBe(1);
    expect(retired[0]!.requestId).toBe(entry.requestId);
    expect(retired[0]!.code).toBe("APPROVAL_REQUEST_DECLINED");
  });

  test("12. Uncoordinated flows (auth login / onboard / plain auth request without coordinatePending) never create .approval-coord or approval-retired.json and preserve pre-TC-4910 behavior", async () => {
    const directOptions = (overrides: Record<string, unknown> = {}) => {
      const { coordinatePending: _omit, ...rest } = baseOptions(overrides);
      return rest;
    };

    // Pending creation via startAuthFlow (as used by auth login / onboard / session refresh / plain auth request).
    const pendingErr = await catchCliError(() => startAuthFlow(did, directOptions({
      approvalWait: { deadlineMs: Date.now() + 1_000, step: 1, of: 1 },
    })));
    expect(pendingErr.code).toBe("APPROVAL_PENDING");
    expect(pendingErr.exitCode).toBe(8);
    expect(linkPosts).toBe(1);

    let files = await readdir(profilePath(PROFILE));
    expect(files).not.toContain(APPROVAL_COORD_DIR);
    expect(files).not.toContain(APPROVAL_RETIRED_FILE);

    // Decline clears approval-pending.json WITHOUT creating .approval-coord or approval-retired.json.
    const entry = (await readJson<Pending[]>(pendingPath()))![0]!;
    requestStatus.set(entry.requestId, "denied");
    const declinedErr = await catchCliError(() => acquireApprovalRequest(did, directOptions({
      approvalWait: { deadlineMs: Date.now() + 1_000, step: 1, of: 1 },
    })));
    expect(declinedErr.code).toBe("APPROVAL_REQUEST_DECLINED");
    expect(declinedErr.exitCode).toBe(5);
    expect(await readJson(pendingPath())).toBeNull();
    files = await readdir(profilePath(PROFILE));
    expect(files).not.toContain(APPROVAL_COORD_DIR);
    expect(files).not.toContain(APPROVAL_RETIRED_FILE);

    // Expiry clears approval-pending.json WITHOUT creating .approval-coord or approval-retired.json.
    await catchCliError(() => acquireApprovalRequest(did, directOptions({
      approvalWait: { deadlineMs: Date.now() + 1_000, step: 1, of: 1 },
    })));
    const second = (await readJson<Pending[]>(pendingPath()))![0]!;
    requestStatus.set(second.requestId, "expired");
    const expiredErr = await catchCliError(() => acquireApprovalRequest(did, directOptions({
      approvalWait: { deadlineMs: Date.now() + 1_000, step: 1, of: 1 },
    })));
    expect(expiredErr.code).toBe("APPROVAL_REQUEST_EXPIRED");
    expect(expiredErr.exitCode).toBe(3);
    files = await readdir(profilePath(PROFILE));
    expect(files).not.toContain(APPROVAL_COORD_DIR);
    expect(files).not.toContain(APPROVAL_RETIRED_FILE);

    // Approval collection succeeds WITHOUT creating .approval-coord or approval-retired.json.
    await catchCliError(() => acquireApprovalRequest(did, directOptions({
      approvalWait: { deadlineMs: Date.now() + 1_000, step: 1, of: 1 },
    })));
    const third = (await readJson<Pending[]>(pendingPath()))![0]!;
    await approveEntry(third);
    const collected = await acquireApprovalRequest(did, directOptions({
      approvalWait: { deadlineMs: Date.now() + 2_000, step: 1, of: 1 },
    }));
    expect(collected.delegationCid).toBeTruthy();
    files = await readdir(profilePath(PROFILE));
    expect(files).not.toContain(APPROVAL_COORD_DIR);
    expect(files).not.toContain(APPROVAL_RETIRED_FILE);

    // Pre-existing duplicate pending entries preserve exact pre-TC-4910 refusal without coordinatePending.
    await writeJsonDurable(pendingPath(), [entry, second]);
    const dupErr = await catchCliError(() => acquireApprovalRequest(did, directOptions({
      approvalWait: { deadlineMs: Date.now() + 1_000, step: 1, of: 1 },
    })));
    expect(dupErr.code).toBe("APPROVAL_RESULT_INVALID");
    expect(dupErr.message).toContain("Multiple approvals match this command");
    files = await readdir(profilePath(PROFILE));
    expect(files).not.toContain(APPROVAL_COORD_DIR);
    expect(files).not.toContain(APPROVAL_RETIRED_FILE);
  });
});
