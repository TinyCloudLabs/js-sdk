import { afterEach, describe, expect, test } from "bun:test";
import { mkdtempSync, readFileSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { ed25519 } from "@noble/curves/ed25519";
import { p256 } from "@noble/curves/p256";
import { hmac } from "@noble/hashes/hmac";
import { sha256 } from "@noble/hashes/sha256";
import { base58btc } from "multiformats/bases/base58";
import { generatePrivateKey, privateKeyToAccount } from "viem/accounts";
import { NodeWasmBindings } from "@tinycloud/node-sdk";
import {
  openLinkRecord,
  parseApprovalRequest,
  parseLink,
  type LinkRecord,
  type OpenKeyApprovalRequestV1,
} from "@tinycloud/share-envelope/links";
import { ProfileManager } from "../config/profiles.js";
import { profilePath } from "@tinycloud/operations/state";
import { CLIError } from "../output/errors.js";
import { ExitCode } from "../config/constants.js";
import { hostSpaceCommand } from "./space-host.js";

const NODE_PUBLIC = ed25519.getPublicKey(new Uint8Array(32).fill(11));
const NODE_DID = `did:key:${base58btc.encode(Uint8Array.of(0xed, 0x01, ...NODE_PUBLIC))}`;
const NODE_ORIGIN = "https://new-node.test.local";
const PROFILE_NODE_ORIGIN = "https://node.test.local";
const LINKS_ORIGIN = "https://links.test.local";
const OPENKEY_ORIGIN = "https://openkey.test.local";
const OPENKEY_API_ORIGIN = "https://api.openkey.test.local";

const wasm = new NodeWasmBindings();
const tempDirs: string[] = [];

afterEach(() => {
  while (tempDirs.length > 0) rmSync(tempDirs.pop()!, { recursive: true, force: true });
});

const fromBase64Url = (value: string) => new Uint8Array(Buffer.from(value, "base64url"));
const toBase64Url = (bytes: Uint8Array) => Buffer.from(bytes).toString("base64url");

async function encryptRelayResult(recipientJwk: { x: string; y: string }, requestId: string, payload: Record<string, unknown>) {
  const ephPriv = p256.utils.randomPrivateKey();
  const ephPub = p256.getPublicKey(ephPriv, false);
  const recipientPoint = new Uint8Array(65);
  recipientPoint[0] = 4;
  recipientPoint.set(fromBase64Url(recipientJwk.x), 1);
  recipientPoint.set(fromBase64Url(recipientJwk.y), 33);
  const secret = p256.getSharedSecret(ephPriv, recipientPoint, true).subarray(1);
  const salt = new TextEncoder().encode(requestId);
  const info = new TextEncoder().encode("openkey-device-relay-v1");
  const key = hmac(sha256, hmac(sha256, salt, secret), Uint8Array.from([...info, 1]));
  const nonce = new Uint8Array(12).fill(5);
  const aes = await globalThis.crypto.subtle.importKey("raw", key as Uint8Array<ArrayBuffer>, "AES-GCM", false, ["encrypt"]);
  const ciphertext = new Uint8Array(await globalThis.crypto.subtle.encrypt(
    { name: "AES-GCM", iv: nonce as Uint8Array<ArrayBuffer>, additionalData: salt as Uint8Array<ArrayBuffer>, tagLength: 128 },
    aes,
    new TextEncoder().encode(JSON.stringify(payload)) as Uint8Array<ArrayBuffer>,
  ));
  return {
    version: 1,
    algorithm: "ECDH-P256-A256GCM",
    ephemeralPublicJwk: { kty: "EC", crv: "P-256", x: toBase64Url(ephPub.subarray(1, 33)), y: toBase64Url(ephPub.subarray(33)) },
    nonce: toBase64Url(nonce),
    ciphertext: toBase64Url(ciphertext),
  };
}

type Account = ReturnType<typeof privateKeyToAccount>;

/** A fake links service, OpenKey approval API and storage server. */
function makeHarness(account: Account, options: { alreadyHosted?: boolean } = {}) {
  const links = new Map<string, LinkRecord>();
  const approved = new Map<string, { resultRef: string; expiresAt: string; relay: unknown; bodyCid: string }>();
  const declined = new Set<string>();
  const acked = new Set<string>();
  const delegations: Array<Record<string, string>> = [];
  let nextLinkSeq = 0;
  // The space named in the last `/peer/generate` call, for the fake `/delegate` receipt.
  let lastPeerSpace = "";

  async function openRequest(approvalUrl: string) {
    const parsed = parseLink(approvalUrl, { trustedOrigins: [OPENKEY_ORIGIN] });
    if (parsed.form !== "short") throw new Error("expected short link");
    const record = links.get(parsed.id)!;
    const opened = await openLinkRecord(record, typeof parsed.key === "string" ? fromBase64Url(parsed.key) : parsed.key);
    return { id: parsed.id, bodyCid: opened.header.bodyCid, request: parseApprovalRequest(opened.value, { issuer: opened.header.issuer }) };
  }

  /** What OpenKey does when the owner approves: sign the host message built from the request's permission. */
  async function approveLink(approvalUrl: string, options: { signer?: Account; spaceOverride?: string } = {}) {
    const signer = options.signer ?? account;
    const { id, bodyCid, request } = await openRequest(approvalUrl);
    const permission = request.permissions[0]!;
    const spaceId = options.spaceOverride ?? permission.space;
    const peerId = request.targetDid;
    const siwe = wasm.generateHostSIWEMessage({
      address: signer.address, chainId: 1, domain: "openkey.test.local", issuedAt: new Date().toISOString(), spaceId, peerId,
    });
    const signature = await signer.signMessage({ message: siwe });
    const relay = await encryptRelayResult(request.resultEncryptionPublicJwk, id, {
      resultVersion: 1,
      requestId: id,
      requestDigest: bodyCid,
      requesterDid: request.issuer,
      targetDid: request.targetDid,
      ownerDid: `did:pkh:eip155:1:${signer.address}`,
      delegationExpiresAt: new Date(Date.now() + 86_400_000).toISOString(),
      delegation: { siwe, signature, delegationHeader: { Authorization: "unused" }, spaceId },
    });
    approved.set(id, { resultRef: `res_${"a".repeat(24)}_${id.slice(-1)}`, expiresAt: new Date(Date.now() + 600_000).toISOString(), relay, bodyCid });
    return request;
  }

  async function declineLink(approvalUrl: string) {
    declined.add((await openRequest(approvalUrl)).id);
  }

  const fetchImpl = (async (input: Parameters<typeof fetch>[0], init?: RequestInit) => {
    const url = typeof input === "string" ? input : input instanceof URL ? input.href : input.url;
    const method = init?.method ?? "GET";

    if (url.startsWith(`${NODE_ORIGIN}/peer/generate/`) && method === "GET") {
      lastPeerSpace = decodeURIComponent(url.slice(`${NODE_ORIGIN}/peer/generate/`.length));
      return new Response(NODE_DID);
    }
    if (url === `${NODE_ORIGIN}/delegate` && method === "POST") {
      delegations.push(init!.headers as Record<string, string>);
      return Response.json({ cid: "bafytest", activated: options.alreadyHosted ? [] : [lastPeerSpace], skipped: [] });
    }

    if (url === `${LINKS_ORIGIN}/v1/links` && method === "POST") {
      const record = JSON.parse(String(init!.body)) as LinkRecord;
      const id = `aaaaaaaaaaaaaaaaaaaaaaaaa${String.fromCharCode(97 + (nextLinkSeq++ % 26))}`;
      links.set(id, record);
      return Response.json({ id, expiresAt: record.header.expiresAt }, { status: 201 });
    }

    const discover = new RegExp(`^${OPENKEY_API_ORIGIN}/api/approval-requests/([a-z2-7]{26})/result$`).exec(url);
    if (discover && method === "POST") {
      const id = discover[1]!;
      if (declined.has(id)) return Response.json({ code: "expired_request", status: "denied" }, { status: 410 });
      const ready = approved.get(id);
      if (!ready) return Response.json({ status: "pending" }, { status: 202 });
      return Response.json({ resultRef: ready.resultRef, expiresAt: ready.expiresAt });
    }
    const fetchResult = new RegExp(`^${OPENKEY_API_ORIGIN}/api/approval-results/([^/]+)/fetch$`).exec(url);
    if (fetchResult && method === "POST") {
      const entry = [...approved.entries()].find(([, value]) => value.resultRef === fetchResult[1]);
      if (!entry) return Response.json({ code: "not_found" }, { status: 404 });
      return Response.json({ requestId: entry[0], bodyCid: entry[1].bodyCid, resultRef: entry[1].resultRef, expiresAt: entry[1].expiresAt, relay: entry[1].relay });
    }
    const ack = new RegExp(`^${OPENKEY_API_ORIGIN}/api/approval-results/([^/]+)/ack$`).exec(url);
    if (ack && method === "POST") {
      acked.add(ack[1]!);
      return Response.json({ status: "acknowledged", ackId: (JSON.parse(String(init!.body)) as { ackId: string }).ackId });
    }
    return new Response(`unexpected ${method} ${url}`, { status: 599 });
  }) as typeof fetch;

  return {
    fetch: fetchImpl,
    approveLink,
    declineLink,
    delegations,
    linkCount: () => links.size,
    ackCount: () => acked.size,
  };
}

async function setupProfile(profileName: string, address: string, authMethod: "openkey" | "local" = "openkey") {
  const dir = mkdtempSync(join(tmpdir(), "tc-space-host-openkey-"));
  tempDirs.push(dir);
  process.env.TC_HOME = dir;
  await ProfileManager.setProfile(profileName, {
    name: profileName,
    host: PROFILE_NODE_ORIGIN,
    spaceName: "default",
    did: `did:pkh:eip155:1:${address}`,
    authMethod,
    chainId: 1,
    address,
    ownerDid: `did:pkh:eip155:1:${address}`,
    openkeyHost: OPENKEY_ORIGIN,
    createdAt: new Date().toISOString(),
  });
}

function baseInput(profile: string, harness: ReturnType<typeof makeHarness>) {
  return {
    globalOpts: { profile },
    name: "photos",
    server: NODE_ORIGIN,
    openkeyHost: OPENKEY_ORIGIN,
    openkeyApiHost: OPENKEY_API_ORIGIN,
    linkApiOrigin: LINKS_ORIGIN,
    fetch: harness.fetch,
    pollIntervalMs: 5,
    noBrowser: true,
    hostWithLocalKey: async () => { throw new Error("a local key must not be used for an OpenKey profile"); },
  };
}

async function expectCliError(promise: Promise<unknown>, code: string, exitCode: number): Promise<CLIError> {
  try {
    await promise;
  } catch (error) {
    expect(error).toBeInstanceOf(CLIError);
    expect((error as CLIError).code).toBe(code);
    expect((error as CLIError).exitCode).toBe(exitCode);
    return error as CLIError;
  }
  throw new Error(`expected ${code}`);
}

describe("tinycloud space host on an OpenKey owner profile", () => {
  test("asks the owner through one approval link for exactly the host permission, then hands the delegation to the server", async () => {
    const account = privateKeyToAccount(generatePrivateKey());
    await setupProfile("ok-owner", account.address);
    const harness = makeHarness(account);
    const links: string[] = [];
    let approval: Promise<OpenKeyApprovalRequestV1> | undefined;

    const result = await hostSpaceCommand({
      ...baseInput("ok-owner", harness),
      onApprovalLink: ({ approvalUrl }) => {
        links.push(approvalUrl);
        approval = harness.approveLink(approvalUrl);
      },
    });

    const spaceId = `tinycloud:pkh:eip155:1:${account.address.toLowerCase()}:photos`;
    expect(links).toHaveLength(1);
    const request = await approval!;
    expect(request.targetDid).toBe(NODE_DID);
    expect(request.requesterDid).toBe(request.issuer);
    expect(request.requesterDid).not.toBe(NODE_DID);
    expect(request.nodeOrigin).toBe(NODE_ORIGIN);
    expect(request.permissions).toEqual([
      { service: "tinycloud.space", space: spaceId, path: "", actions: ["tinycloud.space/host"] },
    ]);
    expect(result).toEqual({ spaceId, name: "photos", hosted: true, server: NODE_ORIGIN, newlyHosted: true });
    expect(harness.delegations).toHaveLength(1);
    expect(harness.delegations[0]!.Authorization).toBeString();
    expect(harness.ackCount()).toBe(1);
    const pending = JSON.parse(readFileSync(join(profilePath("ok-owner"), "space-host-pending.json"), "utf8"));
    expect(pending.entries).toEqual({});
  });

  test("with --timeout a new link exits 8 at once; the same command resumes that link and finishes once approved", async () => {
    const account = privateKeyToAccount(generatePrivateKey());
    await setupProfile("ok-timeout", account.address);
    const harness = makeHarness(account);
    let link = "";
    const run = () => hostSpaceCommand({
      ...baseInput("ok-timeout", harness),
      timeout: "1s",
      sleep: async () => {},
      onApprovalLink: ({ approvalUrl }) => { link = approvalUrl; },
    });

    const created = await expectCliError(run(), "APPROVAL_PENDING", ExitCode.PENDING);
    expect((created.metadata as { pending: { approvalUrl: string } }).pending.approvalUrl).toBe(link);
    expect(harness.delegations).toHaveLength(0);

    // Not approved yet: the re-run waits on the same link and exits 8 again.
    const firstLink = link;
    let clock = Date.now();
    await expectCliError(hostSpaceCommand({
      ...baseInput("ok-timeout", harness),
      timeout: "1s",
      now: () => (clock += 400),
      sleep: async () => {},
      onApprovalLink: ({ approvalUrl }) => { link = approvalUrl; },
    }), "APPROVAL_PENDING", ExitCode.PENDING);
    expect(link).toBe(firstLink);
    expect(harness.linkCount()).toBe(1);

    await harness.approveLink(link);
    const result = await run();
    expect(harness.linkCount()).toBe(1);
    expect(result.hosted).toBe(true);
    expect(result.newlyHosted).toBe(true);
    expect(harness.delegations).toHaveLength(1);
    expect(harness.ackCount()).toBe(1);
  });

  test("a server that already hosts the space still reports it as hosted", async () => {
    const account = privateKeyToAccount(generatePrivateKey());
    await setupProfile("ok-known", account.address);
    const harness = makeHarness(account, { alreadyHosted: true });
    const result = await hostSpaceCommand({
      ...baseInput("ok-known", harness),
      onApprovalLink: ({ approvalUrl }) => { void harness.approveLink(approvalUrl); },
    });
    expect(result).toMatchObject({ hosted: true, newlyHosted: false, server: NODE_ORIGIN });
    expect(harness.delegations).toHaveLength(1);
  });

  test("an owner who declines gets exit 5, nothing reaches the server, and the next run makes a new link", async () => {
    const account = privateKeyToAccount(generatePrivateKey());
    await setupProfile("ok-declined", account.address);
    const harness = makeHarness(account);
    let link = "";
    const run = () => hostSpaceCommand({
      ...baseInput("ok-declined", harness),
      timeout: "5s",
      sleep: async () => {},
      onApprovalLink: ({ approvalUrl }) => { link = approvalUrl; },
    });
    await expectCliError(run(), "APPROVAL_PENDING", ExitCode.PENDING);
    await harness.declineLink(link);

    const refused = await expectCliError(run(), "APPROVAL_REQUEST_DECLINED", ExitCode.PERMISSION_DENIED);
    expect(refused.message).toContain("declined");
    expect(harness.delegations).toHaveLength(0);

    await expectCliError(run(), "APPROVAL_PENDING", ExitCode.PENDING);
    expect(harness.linkCount()).toBe(2);
  });

  test("an answer that is not exactly this host permission is refused before anything reaches the server", async () => {
    const account = privateKeyToAccount(generatePrivateKey());
    await setupProfile("ok-wrong", account.address);
    const harness = makeHarness(account);
    const other = `tinycloud:pkh:eip155:1:${account.address.toLowerCase()}:other`;
    await expectCliError(hostSpaceCommand({
      ...baseInput("ok-wrong", harness),
      onApprovalLink: ({ approvalUrl }) => { void harness.approveLink(approvalUrl, { spaceOverride: other }); },
    }), "APPROVAL_INVALID", ExitCode.AUTH_REQUIRED);
    expect(harness.delegations).toHaveLength(0);
  });

  test("an answer signed by another account is refused before anything reaches the server", async () => {
    const account = privateKeyToAccount(generatePrivateKey());
    const stranger = privateKeyToAccount(generatePrivateKey());
    await setupProfile("ok-stranger", account.address);
    const harness = makeHarness(account);
    await expectCliError(hostSpaceCommand({
      ...baseInput("ok-stranger", harness),
      onApprovalLink: ({ approvalUrl }) => { void harness.approveLink(approvalUrl, { signer: stranger }); },
    }), "APPROVAL_INVALID", ExitCode.AUTH_REQUIRED);
    expect(harness.delegations).toHaveLength(0);
  });

  test("a space owned by another account is refused without asking OpenKey", async () => {
    const account = privateKeyToAccount(generatePrivateKey());
    const stranger = privateKeyToAccount(generatePrivateKey());
    await setupProfile("ok-not-owner", account.address);
    const harness = makeHarness(account);
    const error = await expectCliError(hostSpaceCommand({
      ...baseInput("ok-not-owner", harness),
      name: `tinycloud:pkh:eip155:1:${stranger.address.toLowerCase()}:photos`,
    }), "NOT_SPACE_OWNER", ExitCode.PERMISSION_DENIED);
    expect(error.message).toContain("space host-request photos");
    expect(harness.linkCount()).toBe(0);
  });
});

describe("tinycloud space host on a local-key profile", () => {
  test("still signs with the local key and never contacts OpenKey", async () => {
    const account = privateKeyToAccount(generatePrivateKey());
    await setupProfile("local-owner", account.address, "local");
    const harness = makeHarness(account);
    const calls: Array<{ host: string; name: string }> = [];
    const result = await hostSpaceCommand({
      ...baseInput("local-owner", harness),
      server: undefined,
      hostWithLocalKey: async (context, name) => {
        calls.push({ host: context.host, name });
        return `tinycloud:pkh:eip155:1:${account.address}:${name}`;
      },
    });
    expect(calls).toEqual([{ host: PROFILE_NODE_ORIGIN, name: "photos" }]);
    expect(result).toEqual({ spaceId: `tinycloud:pkh:eip155:1:${account.address}:photos`, name: "photos", hosted: true });
    expect(harness.linkCount()).toBe(0);
  });

  test("--server acts like --host for a local-key profile", async () => {
    const account = privateKeyToAccount(generatePrivateKey());
    await setupProfile("local-server", account.address, "local");
    const harness = makeHarness(account);
    let usedHost = "";
    await hostSpaceCommand({
      ...baseInput("local-server", harness),
      hostWithLocalKey: async (context, name) => { usedHost = context.host; return name; },
    });
    expect(usedHost).toBe(NODE_ORIGIN);
    expect(harness.linkCount()).toBe(0);
  });
});
