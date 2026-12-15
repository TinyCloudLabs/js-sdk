import { afterEach, describe, expect, test } from "bun:test";
import { mkdtempSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { ed25519 } from "@noble/curves/ed25519";
import { p256 } from "@noble/curves/p256";
import { hmac } from "@noble/hashes/hmac";
import { sha256 } from "@noble/hashes/sha256";
import { base58btc } from "multiformats/bases/base58";
import { generatePrivateKey, privateKeyToAccount } from "viem/accounts";
import { NodeWasmBindings } from "@tinycloud/node-sdk";
import { SiweMessage } from "@tinycloud/sdk-core";
import {
  linkIssuerPublicKey,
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

const didKey = (seed: number) =>
  `did:key:${base58btc.encode(Uint8Array.of(0xed, 0x01, ...ed25519.getPublicKey(new Uint8Array(32).fill(seed))))}`;
const NODE_DID = didKey(11);
const OTHER_NODE_DID = didKey(12);
const PRODUCTION_NODE_ORIGIN = "https://node.tinycloud.xyz";
const END_TO_END_NODE_ORIGIN = "https://tee.node.tinycloud.xyz";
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

interface ApproveOptions {
  signer?: Account;
  spaceId?: string;
  nodeDid?: string;
  expirationTime?: string | null;
  domain?: string;
  /** How long before now OpenKey made the request (it signs with the request's creation time). */
  issuedAgoMs?: number;
  notBefore?: string;
  /** Caveats OpenKey adds to the host permission. */
  caveats?: Record<string, unknown>[];
  /** Change the signed text after it is written (and before it is signed). */
  rewrite?: (siwe: string) => string;
  result?: Record<string, unknown>;
}

/** Add caveats to every ability in the message's ReCap resource. */
function withCaveats(message: InstanceType<typeof SiweMessage>, caveats: Record<string, unknown>[]): void {
  message.resources = (message.resources ?? []).map((resource) => {
    if (!resource.startsWith("urn:recap:")) return resource;
    const recap = JSON.parse(Buffer.from(resource.slice("urn:recap:".length), "base64url").toString()) as {
      att: Record<string, Record<string, unknown[]>>;
    };
    for (const abilities of Object.values(recap.att)) {
      for (const ability of Object.keys(abilities)) abilities[ability] = caveats;
    }
    return `urn:recap:${Buffer.from(JSON.stringify(recap)).toString("base64url")}`;
  });
}

/** The JWS OpenKey checks on every result call: signed by `publicKey`, for this URL and exactly this action. */
function proofAccepted(init: RequestInit, publicKey: Uint8Array, url: string, credential: string[]): boolean {
  const proof = (init.headers as Record<string, string>)["OpenKey-Session-Proof"] ?? "";
  const [head, claims, signature] = proof.split(".");
  if (!head || !claims || !signature) return false;
  const read = (part: string) => JSON.parse(Buffer.from(part, "base64url").toString()) as Record<string, unknown>;
  const hash = (text: string) => toBase64Url(sha256(new TextEncoder().encode(text)));
  const { client_id, htm, htu, cred_hash } = read(claims);
  return read(head).kid === hash(JSON.stringify({ crv: "Ed25519", kty: "OKP", x: toBase64Url(publicKey) })) &&
    client_id === "openkey-approval-result-v1" && htm === "POST" && htu === url && cred_hash === hash(JSON.stringify(credential)) &&
    ed25519.verify(fromBase64Url(signature), new TextEncoder().encode(`${head}.${claims}`), publicKey);
}

/** A fake links service, OpenKey approval API and storage server. */
function makeHarness(account: Account, options: {
  receipt?: (spaceId: string) => unknown;
  delegateStatus?: number;
  nodeOrigin?: string;
  /** The key the storage server gives for the space. */
  nodeKey?: string;
} = {}) {
  const links = new Map<string, LinkRecord>();
  // Requests the owner has opened. OpenKey then knows the sealed request, and only its target key can collect the answer.
  const opened = new Map<string, OpenKeyApprovalRequestV1>();
  const approved = new Map<string, { resultRef: string; expiresAt: string; relay: unknown; bodyCid: string }>();
  const declined = new Set<string>();
  const expired = new Set<string>();
  const acked = new Set<string>();
  const delegations: Array<{ url: string; headers: Record<string, string> }> = [];
  const refusedProofs: string[] = [];
  const nodeOrigin = options.nodeOrigin ?? NODE_ORIGIN;
  // `lose` breaks the connection, answers 502, or breaks off the reply AFTER the server has taken the delegation.
  const server: { status: number; down: boolean; lose?: "connection" | "reply" | number } = { status: options.delegateStatus ?? 200, down: false };
  const held = new Set<string>();
  const openkey = { down: false };
  let nextLinkSeq = 0;
  let peerSpace = "";

  async function openLink(approvalUrl: string) {
    const parsed = parseLink(approvalUrl, { trustedOrigins: [OPENKEY_ORIGIN] });
    if (parsed.form !== "short") throw new Error("expected short link");
    const record = links.get(parsed.id)!;
    const link = await openLinkRecord(record, typeof parsed.key === "string" ? fromBase64Url(parsed.key) : parsed.key);
    const request = parseApprovalRequest(link.value, { issuer: link.header.issuer });
    opened.set(parsed.id, request);
    return { id: parsed.id, bodyCid: link.header.bodyCid, request };
  }

  /** What OpenKey does when the owner approves: build the host message from the request's payload and sign it. */
  async function approveLink(approvalUrl: string, changes: ApproveOptions = {}) {
    const signer = changes.signer ?? account;
    const { id, bodyCid, request } = await openLink(approvalUrl);
    if (request.context?.kind !== "space-host") throw new Error("expected a space-host request");
    const { spaceId, nodeDid } = request.context.payload;
    const issuedAt = new Date(Date.now() - (changes.issuedAgoMs ?? 0));
    const message = new SiweMessage(wasm.generateHostSIWEMessage({
      address: signer.address, chainId: 1, domain: changes.domain ?? "cli.tinycloud.xyz", issuedAt: issuedAt.toISOString(),
      spaceId: changes.spaceId ?? spaceId, peerId: changes.nodeDid ?? nodeDid,
    }));
    if (changes.expirationTime !== null) {
      message.expirationTime = changes.expirationTime ?? new Date(issuedAt.getTime() + 365 * 86_400_000).toISOString();
    }
    if (changes.notBefore) message.notBefore = changes.notBefore;
    if (changes.caveats) withCaveats(message, changes.caveats);
    const siwe = (changes.rewrite ?? ((text: string) => text))(message.prepareMessage());
    const relay = await encryptRelayResult(request.resultEncryptionPublicJwk, id, {
      resultVersion: 1,
      kind: "space-host",
      requestId: id,
      requestDigest: bodyCid,
      requesterDid: request.issuer,
      targetDid: request.targetDid,
      ownerDid: `did:pkh:eip155:1:${account.address}`,
      siwe,
      signature: await signer.signMessage({ message: siwe }),
      ...changes.result,
    });
    approved.set(id, { resultRef: `res_${"a".repeat(24)}_${id.slice(-1)}`, expiresAt: new Date(Date.now() + 600_000).toISOString(), relay, bodyCid });
    return request;
  }

  async function declineLink(approvalUrl: string) {
    declined.add((await openLink(approvalUrl)).id);
  }

  /** OpenKey's proof rule: the link's issuer key until the owner opens the link, the request's target key after that. */
  function proofRefusal(id: string, url: string, init: RequestInit, credential: string[]): Response | null {
    const request = opened.get(id);
    const key = request ? fromBase64Url(request.targetPublicJwk.x) : linkIssuerPublicKey(links.get(id)!.header.issuer)!;
    if (proofAccepted(init, key, url, credential)) return null;
    refusedProofs.push(url);
    return Response.json({ code: "invalid_proof", error: "Requester proof is invalid" }, { status: 401 });
  }

  const fetchImpl = (async (input: Parameters<typeof fetch>[0], init?: RequestInit) => {
    const url = typeof input === "string" ? input : input instanceof URL ? input.href : input.url;
    const method = init?.method ?? "GET";

    if (url.startsWith(`${nodeOrigin}/peer/generate/`) && method === "GET") {
      peerSpace = decodeURIComponent(url.slice(`${nodeOrigin}/peer/generate/`.length));
      return new Response(options.nodeKey ?? NODE_DID);
    }
    if (url.endsWith("/delegate") && method === "POST") {
      if (server.down) throw new TypeError("connection refused");
      delegations.push({ url, headers: init!.headers as Record<string, string> });
      if (server.status !== 200) return new Response("not allowed", { status: server.status });
      if (options.receipt) return Response.json(options.receipt(peerSpace));
      // Like a real node: a delegation it already holds is answered with empty lists.
      const { Authorization } = init!.headers as Record<string, string>;
      const known = held.has(Authorization!);
      held.add(Authorization!);
      if (server.lose === "connection") throw new TypeError("connection reset");
      if (server.lose === "reply") return new Response('{"cid":"bafyte');
      if (server.lose !== undefined) return new Response("bad gateway", { status: server.lose });
      return Response.json({ cid: "bafytest", activated: known ? [] : [peerSpace], skipped: [] });
    }

    if (url === `${LINKS_ORIGIN}/v1/links` && method === "POST") {
      const record = JSON.parse(String(init!.body)) as LinkRecord;
      const id = `aaaaaaaaaaaaaaaaaaaaaaaaa${String.fromCharCode(97 + (nextLinkSeq++ % 26))}`;
      links.set(id, record);
      return Response.json({ id, expiresAt: record.header.expiresAt }, { status: 201 });
    }

    const discover = new RegExp(`^${OPENKEY_API_ORIGIN}/api/approval-requests/([a-z2-7]{26})/result$`).exec(url);
    if (discover && method === "POST") {
      if (openkey.down) throw new TypeError("connection refused");
      const id = discover[1]!;
      const { bodyCid } = JSON.parse(String(init!.body)) as { bodyCid: string };
      const refusal = proofRefusal(id, url, init!, ["discover", id, bodyCid, "", ""]);
      if (refusal) return refusal;
      if (declined.has(id)) return Response.json({ code: "expired_request", status: "denied" }, { status: 410 });
      if (expired.has(id)) return Response.json({ code: "expired_request" }, { status: 410 });
      const ready = approved.get(id);
      if (!ready) return Response.json({ status: "pending" }, { status: 202 });
      return Response.json({ resultRef: ready.resultRef, expiresAt: ready.expiresAt });
    }
    const result = new RegExp(`^${OPENKEY_API_ORIGIN}/api/approval-results/([^/]+)/(fetch|ack)$`).exec(url);
    if (result && method === "POST") {
      const entry = [...approved.entries()].find(([, value]) => value.resultRef === result[1]);
      if (!entry) return Response.json({ code: "not_found" }, { status: 404 });
      const [id, { bodyCid, resultRef, expiresAt, relay }] = entry;
      const { ackId } = JSON.parse(String(init!.body)) as { ackId?: string };
      const refusal = proofRefusal(id, url, init!, [result[2]!, id, bodyCid, resultRef, ackId ?? ""]);
      if (refusal) return refusal;
      if (result[2] === "fetch") return Response.json({ requestId: id, bodyCid, resultRef, expiresAt, relay });
      acked.add(resultRef);
      return Response.json({ status: "acknowledged", ackId });
    }
    return new Response(`unexpected ${method} ${url}`, { status: 599 });
  }) as typeof fetch;

  return {
    fetch: fetchImpl,
    openLink,
    approveLink,
    declineLink,
    expireAll: () => { for (const id of links.keys()) expired.add(id); },
    /** OpenKey stops keeping the approved results. */
    dropResults: () => approved.clear(),
    openkey,
    delegations,
    refusedProofs,
    server,
    peerSpace: () => peerSpace,
    linkCount: () => links.size,
    ackCount: () => acked.size,
  };
}

function savedEntries(profileName: string): Record<string, unknown> {
  return (JSON.parse(readFileSync(join(profilePath(profileName), "space-host-pending.json"), "utf8")) as { entries: Record<string, unknown> }).entries;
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
  /** A new OpenKey owner profile, its harness, and a `run` that answers pending at once and remembers the link. */
  async function owner(profile: string, harnessOptions: Parameters<typeof makeHarness>[1] = {}) {
    const account = privateKeyToAccount(generatePrivateKey());
    await setupProfile(profile, account.address);
    const harness = makeHarness(account, harnessOptions);
    const seen = { link: "" };
    const run = (changes: Partial<Parameters<typeof hostSpaceCommand>[0]> = {}) => hostSpaceCommand({
      ...baseInput(profile, harness),
      timeout: "5s",
      sleep: async () => {},
      onApprovalLink: ({ approvalUrl }) => { seen.link = approvalUrl; },
      ...changes,
    });
    /** Make a link, let the owner answer it, and run the command again. */
    const answered = async (changes: ApproveOptions = {}, command: Parameters<typeof run>[0] = {}) => {
      await expectCliError(run(command), "APPROVAL_PENDING", ExitCode.PENDING);
      await harness.approveLink(seen.link, changes);
      return run(command);
    };
    return { account, harness, seen, run, answered, spaceId: `tinycloud:pkh:eip155:1:${account.address}:photos` };
  }

  test("asks the owner through one typed approval link, then hands the signed delegation to the server", async () => {
    const { harness, spaceId } = await owner("ok-owner");
    const links: string[] = [];
    let approval: Promise<OpenKeyApprovalRequestV1> | undefined;

    const result = await hostSpaceCommand({
      ...baseInput("ok-owner", harness),
      onApprovalLink: ({ approvalUrl }) => {
        links.push(approvalUrl);
        approval = harness.approveLink(approvalUrl);
      },
    });

    expect(links).toHaveLength(1);
    const request = await approval!;
    // One temporary key asks and collects; the server key is only named in the payload.
    expect(request.targetDid).toBe(request.issuer);
    expect(request.targetDid).not.toBe(NODE_DID);
    expect(request.requesterDid).toBeUndefined();
    expect(request.permissions).toEqual([]);
    expect(request.nodeOrigin).toBe(NODE_ORIGIN);
    expect(request.context).toEqual({ kind: "space-host", version: 1, payload: { spaceId, nodeOrigin: NODE_ORIGIN, nodeDid: NODE_DID } });
    expect(harness.peerSpace()).toBe(spaceId);
    expect(result).toEqual({ spaceId, name: "photos", hosted: true, server: NODE_ORIGIN });
    expect(harness.delegations.map(({ url }) => url)).toEqual([`${NODE_ORIGIN}/delegate`]);
    expect(harness.delegations[0]!.headers.Authorization).toBeString();
    expect(harness.ackCount()).toBe(1);
    expect(harness.refusedProofs).toEqual([]);
    expect(savedEntries("ok-owner")).toEqual({});
  });

  test("the answer can be collected while waiting before, during and after the owner opens the link", async () => {
    const { harness, spaceId } = await owner("ok-opened");
    let link = "";
    let polls = 0;
    const result = await hostSpaceCommand({
      ...baseInput("ok-opened", harness),
      onApprovalLink: ({ approvalUrl }) => { link = approvalUrl; },
      sleep: async () => {
        polls += 1;
        if (polls === 2) await harness.openLink(link);
        if (polls === 4) await harness.approveLink(link);
      },
    });
    expect(result.spaceId).toBe(spaceId);
    expect(polls).toBe(4);
    expect(harness.refusedProofs).toEqual([]);
  });

  test("with --timeout a new link exits 8 at once; the same command resumes that link and finishes once approved", async () => {
    const { harness, seen, run } = await owner("ok-timeout");
    const created = await expectCliError(run(), "APPROVAL_PENDING", ExitCode.PENDING);
    expect((created.metadata as { pending: { approvalUrl: string } }).pending.approvalUrl).toBe(seen.link);
    expect(harness.delegations).toHaveLength(0);

    // Opened but not approved yet: the re-run waits on the same link and exits 8 again.
    const firstLink = seen.link;
    await harness.openLink(firstLink);
    let clock = Date.now();
    await expectCliError(run({ timeout: "1s", now: () => (clock += 400) }), "APPROVAL_PENDING", ExitCode.PENDING);
    expect(seen.link).toBe(firstLink);
    expect(harness.linkCount()).toBe(1);

    await harness.approveLink(seen.link);
    const result = await run();
    expect(harness.linkCount()).toBe(1);
    expect(result.hosted).toBe(true);
    expect(harness.delegations).toHaveLength(1);
    expect(harness.ackCount()).toBe(1);
    expect(harness.refusedProofs).toEqual([]);
  });

  test("an owner who declines gets exit 5, nothing reaches the server, and the next run makes a new link", async () => {
    const { harness, seen, run } = await owner("ok-declined");
    await expectCliError(run(), "APPROVAL_PENDING", ExitCode.PENDING);
    await harness.declineLink(seen.link);

    const refused = await expectCliError(run(), "APPROVAL_REQUEST_DECLINED", ExitCode.PERMISSION_DENIED);
    expect(refused.message).toContain("declined");
    expect(harness.delegations).toHaveLength(0);

    await expectCliError(run(), "APPROVAL_PENDING", ExitCode.PENDING);
    expect(harness.linkCount()).toBe(2);
  });

  test("an expired link says so, and the next run makes a new link", async () => {
    const { harness, run } = await owner("ok-expired");
    await expectCliError(run(), "APPROVAL_PENDING", ExitCode.PENDING);
    harness.expireAll();
    await expectCliError(run(), "APPROVAL_EXPIRED", ExitCode.AUTH_REQUIRED);
    expect(savedEntries("ok-expired")).toEqual({});
    await expectCliError(run(), "APPROVAL_PENDING", ExitCode.PENDING);
    expect(harness.linkCount()).toBe(2);
    expect(harness.delegations).toHaveLength(0);
  });

  const stranger = privateKeyToAccount(generatePrivateKey());
  const DAY = 86_400_000;
  test.each<[string, (spaceId: string) => ApproveOptions, string]>([
    ["for another space", (spaceId) => ({ spaceId: spaceId.replace(":photos", ":other") }), "not exactly the requested host permission"],
    ["for another server key", () => ({ nodeDid: OTHER_NODE_DID }), "different storage server"],
    ["signed by another account", () => ({ signer: stranger }), "different account"],
    ["whose signature is another account's", () => ({ result: { signature: `0x${"1".repeat(128)}1b` } }), "signature does not match"],
    ["from another account", () => ({ result: { ownerDid: `did:pkh:eip155:1:${stranger.address}` } }), "ownerDid"],
    ["for another request", () => ({ result: { requestDigest: "bafyother" } }), "requestDigest"],
    ["of another kind", () => ({ result: { kind: "registry-publish" } }), "kind"],
    ["without an end date", () => ({ expirationTime: null }), "no end date"],
    ["that has ended", () => ({ expirationTime: new Date(Date.now() - 1000).toISOString() }), "already ended"],
    ["that lasts longer than one year", () => ({ expirationTime: new Date(Date.now() + 367 * DAY).toISOString() }), "longer than one year"],
    ["that starts later", () => ({ notBefore: new Date(Date.now() + DAY).toISOString() }), "does not start now"],
    ["issued in the future", () => ({ issuedAgoMs: -DAY }), "does not start now"],
    ["written for another site", () => ({ domain: "example.com" }), "different site"],
    ["with conditions on the host permission", () => ({ caveats: [{ path: "photos/" }] }), "not exactly the requested host permission"],
    ["whose signed text is not the message it reads as", () => ({ rewrite: (siwe: string) => siwe.replace("\nChain ID: 1\n", "\nChain ID: 01\n") }), "could not be read"],
  ])("an answer %s is refused before anything reaches the server, and the saved link is dropped", async (_label, changes, reason) => {
    const { harness, answered, run, spaceId } = await owner("ok-wrong");
    const error = await expectCliError(answered(changes(spaceId)), "APPROVAL_INVALID", ExitCode.AUTH_REQUIRED);
    expect(error.message).toContain(reason);
    expect(harness.delegations).toHaveLength(0);
    expect(savedEntries("ok-wrong")).toEqual({});
    await expectCliError(run(), "APPROVAL_PENDING", ExitCode.PENDING);
    expect(harness.linkCount()).toBe(2);
  });

  test("an answer made when the request was created a day ago, and one with empty conditions, are accepted", async () => {
    const cases: Array<[string, ApproveOptions]> = [["ok-day-old", { issuedAgoMs: DAY }], ["ok-empty-caveats", { caveats: [{}] }]];
    for (const [profile, changes] of cases) {
      const { answered } = await owner(profile);
      expect((await answered(changes)).hosted).toBe(true);
    }
  });

  test("a storage server that gives a key no one can sign with is refused before OpenKey is asked", async () => {
    // A valid did:key encoding of a small-order Ed25519 point.
    const weak = `did:key:${base58btc.encode(Uint8Array.of(0xed, 0x01, 1, ...new Uint8Array(31)))}`;
    const { harness, run } = await owner("ok-weak-key", { nodeKey: weak });
    await expectCliError(run(), "SERVER_IDENTITY_INVALID", ExitCode.ERROR);
    expect(harness.linkCount()).toBe(0);
  });

  test("with --json and no --timeout the link still goes to stderr, once; a run that already has the answer does not wait", async () => {
    const { harness, run } = await owner("ok-piped");
    const written: string[] = [];
    const write = process.stderr.write.bind(process.stderr);
    process.stderr.write = ((chunk: string | Uint8Array) => { written.push(String(chunk)); return true; }) as typeof process.stderr.write;
    try {
      harness.server.down = true;
      let link = "";
      await expectCliError(run({
        timeout: undefined,
        onApprovalLink: undefined,
        sleep: async () => {
          link ||= /OpenKey:\n  (\S+)/.exec(written.join(""))![1]!;
          await harness.approveLink(link);
        },
      }), "SERVER_UNAVAILABLE", ExitCode.NETWORK_ERROR);
      expect(written.join("")).toContain(`Approve hosting space "photos" on ${NODE_ORIGIN} in OpenKey:\n  ${link}\n`);

      // The saved request already has OpenKey's answer: the retry hands it over without printing a link.
      written.length = 0;
      harness.server.down = false;
      expect((await run({ timeout: undefined, onApprovalLink: undefined })).hosted).toBe(true);
      expect(written.join("")).not.toContain("Waiting for your OpenKey approval");
      expect(harness.linkCount()).toBe(1);
    } finally {
      process.stderr.write = write;
    }
  });

  test("a saved link OpenKey no longer answers for this key is dropped, and the next run makes a new one", async () => {
    const { harness, seen, run } = await owner("ok-dead");
    await expectCliError(run(), "APPROVAL_PENDING", ExitCode.PENDING);
    await harness.openLink(seen.link);
    const file = join(profilePath("ok-dead"), "space-host-pending.json");
    const saved = JSON.parse(readFileSync(file, "utf8")) as { entries: Record<string, { signingKey: { x: string; d: string } }> };
    const otherSeed = new Uint8Array(32).fill(77);
    for (const entry of Object.values(saved.entries)) {
      entry.signingKey.x = toBase64Url(ed25519.getPublicKey(otherSeed));
      entry.signingKey.d = toBase64Url(otherSeed);
    }
    writeFileSync(file, JSON.stringify(saved));

    await expectCliError(run(), "APPROVAL_INVALID", ExitCode.AUTH_REQUIRED);
    expect(harness.refusedProofs).toHaveLength(1);
    expect(savedEntries("ok-dead")).toEqual({});
    await expectCliError(run(), "APPROVAL_PENDING", ExitCode.PENDING);
    expect(harness.linkCount()).toBe(2);
  });

  test("a saved request that is not a typed space-host request is not resumed", async () => {
    const { harness, run } = await owner("ok-old");
    await expectCliError(run(), "APPROVAL_PENDING", ExitCode.PENDING);
    const file = join(profilePath("ok-old"), "space-host-pending.json");
    const saved = JSON.parse(readFileSync(file, "utf8")) as { entries: Record<string, { request: { context?: unknown } }> };
    for (const entry of Object.values(saved.entries)) delete entry.request.context;
    writeFileSync(file, JSON.stringify(saved));
    await expectCliError(run(), "APPROVAL_PENDING", ExitCode.PENDING);
    expect(harness.linkCount()).toBe(2);
    expect(Object.keys(savedEntries("ok-old"))).toHaveLength(1);
  });

  test.each<[string, (spaceId: string) => unknown, string]>([
    ["leaves the space out", (spaceId) => ({ activated: [], skipped: [spaceId] }), "did not host the space"],
    ["names the space nowhere", () => ({ activated: [], skipped: [] }), "did not confirm"],
    ["names only another space", (spaceId) => ({ activated: [`${spaceId}2`], skipped: [] }), "did not confirm"],
    ["is empty", () => ({}), "did not confirm"],
  ])("an error, not hosted, when the server's reply %s", async (_label, receipt, reason) => {
    const { harness, answered, run } = await owner("ok-receipt", { receipt });
    const error = await expectCliError(answered(), "SPACE_HOST_FAILED", ExitCode.ERROR);
    expect(error.message).toContain(reason);
    expect(harness.delegations).toHaveLength(1);
    expect(savedEntries("ok-receipt")).toEqual({});
    await expectCliError(run(), "APPROVAL_PENDING", ExitCode.PENDING);
    expect(harness.linkCount()).toBe(2);
  });

  test("a server that refuses the delegation drops the saved link; one that is down keeps it for a retry", async () => {
    const { harness, answered, run } = await owner("ok-server");
    harness.server.down = true;
    const down = await expectCliError(answered(), "SERVER_UNAVAILABLE", ExitCode.NETWORK_ERROR);
    expect(down.message).toEndWith("did not answer. Run the same command again to retry.");
    harness.server.down = false;
    harness.server.status = 503;
    await expectCliError(run(), "SPACE_HOST_FAILED", ExitCode.ERROR);
    expect(Object.keys(savedEntries("ok-server"))).toHaveLength(1);
    harness.server.status = 403;
    await expectCliError(run(), "SPACE_HOST_FAILED", ExitCode.ERROR);
    expect(savedEntries("ok-server")).toEqual({});
    expect(harness.linkCount()).toBe(1);
  });

  const MINUTE = 60_000;
  const UNCONFIRMED = `Could not confirm whether the storage server at ${NODE_ORIGIN} hosts the space. ` +
    "Run the same command again: it makes a new approval link, and once the owner approves it, the server gives a definite answer.";

  test.each<["connection" | "reply" | number]>([["connection"], ["reply"], [502]])(
    "a server that took the delegation but whose answer was lost (%s): the retry says it could not confirm, and a new approval gets a definite answer",
    async (lose) => {
      const { harness, answered, run, spaceId } = await owner("ok-lost");
      harness.server.lose = lose;
      await expectCliError(
        answered(), lose === 502 ? "SPACE_HOST_FAILED" : "SERVER_UNAVAILABLE", lose === 502 ? ExitCode.ERROR : ExitCode.NETWORK_ERROR,
      );
      expect(Object.keys(savedEntries("ok-lost"))).toHaveLength(1);

      harness.server.lose = undefined;
      const unconfirmed = await expectCliError(run(), "SPACE_HOST_UNCONFIRMED", ExitCode.ERROR);
      expect(unconfirmed.message).toBe(UNCONFIRMED);
      expect(unconfirmed.metadata).toBeUndefined();
      expect(new Set(harness.delegations.map(({ headers }) => headers.Authorization)).size).toBe(1);
      expect(harness.delegations).toHaveLength(2);
      expect(harness.linkCount()).toBe(1);
      expect(savedEntries("ok-lost")).toEqual({});

      expect(await answered()).toEqual({ spaceId, name: "photos", hosted: true, server: NODE_ORIGIN });
      expect(harness.linkCount()).toBe(2);
      expect(savedEntries("ok-lost")).toEqual({});
    },
  );

  test("an approval that was sent without a clear answer and that OpenKey no longer keeps is also not confirmed", async () => {
    const { harness, answered, run } = await owner("ok-gone");
    harness.server.status = 503;
    await expectCliError(answered(), "SPACE_HOST_FAILED", ExitCode.ERROR);
    harness.server.status = 200;
    harness.dropResults();
    expect((await expectCliError(run(), "SPACE_HOST_UNCONFIRMED", ExitCode.ERROR)).message).toBe(UNCONFIRMED);
    expect(savedEntries("ok-gone")).toEqual({});
    expect((await answered()).hosted).toBe(true);
    expect(harness.linkCount()).toBe(2);
  });

  test("the saved request says it was sent before the server gets it, and a server that never got it still hosts on the retry", async () => {
    const { harness, answered, run } = await owner("ok-submitted");
    const atSend: unknown[] = [];
    harness.server.down = true;
    const watching = (async (input: Parameters<typeof fetch>[0], init?: RequestInit) => {
      if (String(input).endsWith("/delegate")) atSend.push(...Object.values(savedEntries("ok-submitted")));
      return harness.fetch(input, init);
    }) as typeof fetch;
    await expectCliError(answered({}, { fetch: watching }), "SERVER_UNAVAILABLE", ExitCode.NETWORK_ERROR);
    expect(atSend).toHaveLength(1);
    expect((atSend[0] as { submittedAt?: string }).submittedAt).toBeString();

    harness.server.down = false;
    expect((await run()).hosted).toBe(true);
    expect(harness.linkCount()).toBe(1);
    expect(savedEntries("ok-submitted")).toEqual({});
  });

  test("a retry that the server answers by leaving the space out is still an error, and the saved link is dropped", async () => {
    const { harness, answered, run } = await owner("ok-left-out", { receipt: (spaceId) => ({ activated: [], skipped: [spaceId] }) });
    harness.server.down = true;
    await expectCliError(answered(), "SERVER_UNAVAILABLE", ExitCode.NETWORK_ERROR);
    harness.server.down = false;
    const error = await expectCliError(run(), "SPACE_HOST_FAILED", ExitCode.ERROR);
    expect(error.message).toContain("did not host the space");
    expect(savedEntries("ok-left-out")).toEqual({});
  });

  /** The clock, five minutes after the saved link ended. */
  const afterEnd = (profile: string) => {
    const [entry] = Object.values(savedEntries(profile)) as Array<{ requestExpiresAt: string }>;
    const at = Date.parse(entry!.requestExpiresAt) + 5 * MINUTE;
    return { now: () => at };
  };

  test("an approval given just before the link ended is still collected by a run minutes later", async () => {
    const { harness, seen, run } = await owner("ok-late");
    await expectCliError(run(), "APPROVAL_PENDING", ExitCode.PENDING);
    await harness.approveLink(seen.link);
    const late = afterEnd("ok-late");

    // OpenKey does not answer: the request is kept, and no new link is made.
    harness.openkey.down = true;
    await expectCliError(run(late), "NETWORK_ERROR", ExitCode.NETWORK_ERROR);
    expect(harness.linkCount()).toBe(1);
    expect(Object.keys(savedEntries("ok-late"))).toHaveLength(1);

    harness.openkey.down = false;
    expect((await run(late)).hosted).toBe(true);
    expect(harness.linkCount()).toBe(1);
    expect(harness.delegations).toHaveLength(1);
    expect(savedEntries("ok-late")).toEqual({});
  });

  test("a link that ended without an answer is replaced in the same run; one the owner declined says so", async () => {
    const unanswered = await owner("ok-late-none");
    await expectCliError(unanswered.run(), "APPROVAL_PENDING", ExitCode.PENDING);
    unanswered.harness.expireAll();
    await expectCliError(unanswered.run(afterEnd("ok-late-none")), "APPROVAL_PENDING", ExitCode.PENDING);
    expect(unanswered.harness.linkCount()).toBe(2);

    const refused = await owner("ok-late-declined");
    await expectCliError(refused.run(), "APPROVAL_PENDING", ExitCode.PENDING);
    await refused.harness.declineLink(refused.seen.link);
    await expectCliError(refused.run(afterEnd("ok-late-declined")), "APPROVAL_REQUEST_DECLINED", ExitCode.PERMISSION_DENIED);
    expect(refused.harness.linkCount()).toBe(1);
    expect(savedEntries("ok-late-declined")).toEqual({});
  });

  test("the secrets space on the TinyCloud node is handed only to the end-to-end origin", async () => {
    const { harness, answered } = await owner("ok-secrets", { nodeOrigin: PRODUCTION_NODE_ORIGIN });
    const result = await answered({}, { name: "secrets", server: PRODUCTION_NODE_ORIGIN });
    expect(result).toMatchObject({ name: "secrets", hosted: true, server: PRODUCTION_NODE_ORIGIN });
    expect(harness.delegations.map(({ url }) => url)).toEqual([`${END_TO_END_NODE_ORIGIN}/delegate`]);
  });

  test("a secrets-space approval that OpenKey no longer keeps names the end-to-end origin as unconfirmed", async () => {
    const { harness, answered, run } = await owner("ok-secrets-gone", { nodeOrigin: PRODUCTION_NODE_ORIGIN });
    const command = { name: "secrets", server: PRODUCTION_NODE_ORIGIN };
    harness.server.status = 503;
    await expectCliError(answered({}, command), "SPACE_HOST_FAILED", ExitCode.ERROR);
    harness.server.status = 200;
    harness.dropResults();
    const error = await expectCliError(run(command), "SPACE_HOST_UNCONFIRMED", ExitCode.ERROR);
    expect(error.message).toStartWith(`Could not confirm whether the storage server at ${END_TO_END_NODE_ORIGIN} hosts the space.`);
  });

  test("the secrets space is not handed to another origin when the end-to-end origin refuses or is down", async () => {
    const { harness, answered, run } = await owner("ok-secrets-refused", { nodeOrigin: PRODUCTION_NODE_ORIGIN });
    const command = { name: "secrets", server: PRODUCTION_NODE_ORIGIN };
    harness.server.down = true;
    await expectCliError(answered({}, command), "SERVER_UNAVAILABLE", ExitCode.NETWORK_ERROR);
    expect(harness.delegations).toHaveLength(0);
    harness.server.down = false;
    harness.server.status = 403;
    await expectCliError(run(command), "SPACE_HOST_FAILED", ExitCode.ERROR);
    expect(harness.delegations.map(({ url }) => url)).toEqual([`${END_TO_END_NODE_ORIGIN}/delegate`]);
  });

  test("another space on the TinyCloud node, and the secrets space on a self-hosted server, use the given address", async () => {
    const production = await owner("ok-production", { nodeOrigin: PRODUCTION_NODE_ORIGIN });
    await production.answered({}, { server: PRODUCTION_NODE_ORIGIN });
    expect(production.harness.delegations.map(({ url }) => url)).toEqual([`${PRODUCTION_NODE_ORIGIN}/delegate`]);
    const selfHosted = await owner("ok-self-hosted");
    await selfHosted.answered({}, { name: "secrets" });
    expect(selfHosted.harness.delegations.map(({ url }) => url)).toEqual([`${NODE_ORIGIN}/delegate`]);
  });

  test("a space name OpenKey cannot host is refused without asking OpenKey", async () => {
    const { harness, run } = await owner("ok-name");
    await expectCliError(run({ name: "_photos" }), "INVALID_SPACE", ExitCode.USAGE_ERROR);
    expect(harness.linkCount()).toBe(0);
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
    expect(error.message).toContain("--profile ok-not-owner space host-request photos");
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
