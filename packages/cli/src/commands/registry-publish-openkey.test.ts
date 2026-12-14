import { afterEach, describe, expect, test } from "bun:test";
import { mkdtempSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { ed25519 } from "@noble/curves/ed25519";
import { p256 } from "@noble/curves/p256";
import { hmac } from "@noble/hashes/hmac";
import { sha256 } from "@noble/hashes/sha256";
import { base58btc } from "multiformats/bases/base58";
import { generatePrivateKey, privateKeyToAccount } from "viem/accounts";
import {
  canonicalLocationPayloadV2,
  signLocationRecordV2,
  type LocationRecordV2,
} from "@tinycloud/sdk-core";
import {
  openLinkRecord,
  parseApprovalRequest,
  parseLink,
  type LinkRecord,
  type OpenKeyApprovalRequestV1,
} from "@tinycloud/share-envelope/links";
import { ProfileManager } from "../config/profiles.js";
import { CLIError } from "../output/errors.js";
import { ExitCode } from "../config/constants.js";
import { publishSpacesToRegistry } from "./registry-publish.js";

const NODE_PUBLIC = ed25519.getPublicKey(new Uint8Array(32).fill(11));
const NODE_DID = `did:key:${base58btc.encode(Uint8Array.of(0xed, 0x01, ...NODE_PUBLIC))}`;
const NODE_ORIGIN = "https://node.test.local";
const REGISTRY_ORIGIN = "https://registry.test.local";
const LINKS_ORIGIN = "https://links.test.local";
const OPENKEY_ORIGIN = "https://openkey.test.local";
const OPENKEY_API_ORIGIN = "https://api.openkey.test.local";

const tempDirs: string[] = [];

afterEach(() => {
  while (tempDirs.length > 0) {
    const dir = tempDirs.pop()!;
    rmSync(dir, { recursive: true, force: true });
  }
});

function toBase64Url(bytes: Uint8Array): string {
  return Buffer.from(bytes).toString("base64url");
}

function fromBase64Url(value: string): Uint8Array {
  return new Uint8Array(Buffer.from(value, "base64url"));
}

async function encryptRelayResult(
  recipientJwk: { x: string; y: string },
  requestId: string,
  payload: Record<string, unknown>,
) {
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
  const aes = await globalThis.crypto.subtle.importKey("raw", key as BufferSource, "AES-GCM", false, ["encrypt"]);
  const plaintext = new TextEncoder().encode(JSON.stringify(payload));
  const ciphertext = new Uint8Array(
    await globalThis.crypto.subtle.encrypt(
      { name: "AES-GCM", iv: nonce as BufferSource, additionalData: salt as BufferSource, tagLength: 128 },
      aes,
      plaintext as BufferSource,
    ),
  );
  return {
    version: 1,
    algorithm: "ECDH-P256-A256GCM",
    ephemeralPublicJwk: {
      kty: "EC",
      crv: "P-256",
      x: toBase64Url(ephPub.subarray(1, 33)),
      y: toBase64Url(ephPub.subarray(33)),
    },
    nonce: toBase64Url(nonce),
    ciphertext: toBase64Url(ciphertext),
  };
}

function makeHarness(account: ReturnType<typeof privateKeyToAccount>, initialRecord?: LocationRecordV2) {
  let registered: LocationRecordV2 | undefined = initialRecord;
  const links = new Map<string, LinkRecord>();
  const approved = new Map<string, { resultRef: string; expiresAt: string; relay: unknown; bodyCid: string }>();
  const acked = new Set<string>();
  let nextLinkSeq = 0;

  async function approveLink(approvalUrl: string, signer = account) {
    const parsed = parseLink(approvalUrl, { trustedOrigins: [OPENKEY_ORIGIN] });
    if (parsed.form !== "short") throw new Error("expected short link");
    const record = links.get(parsed.id);
    if (!record) throw new Error(`missing link ${parsed.id}`);
    const keyBytes = typeof parsed.key === "string" ? fromBase64Url(parsed.key) : parsed.key;
    const opened = await openLinkRecord(record, keyBytes);
    const req: OpenKeyApprovalRequestV1 = parseApprovalRequest(opened.value, { issuer: opened.header.issuer });
    if (req.context?.kind !== "registry-publish") throw new Error("expected registry-publish context");
    const canonical = canonicalLocationPayloadV2(req.context.payload);
    const signature = await signer.signMessage({ message: canonical });
    const relay = await encryptRelayResult(req.resultEncryptionPublicJwk, parsed.id, {
      resultVersion: 1,
      kind: "registry-publish",
      requestId: parsed.id,
      requestDigest: opened.header.bodyCid,
      requesterDid: req.issuer,
      targetDid: req.targetDid,
      ownerDid: `did:pkh:eip155:1:${signer.address}`,
      signature,
    });
    const resultRef = `res_${"a".repeat(24)}_${nextLinkSeq}`;
    approved.set(parsed.id, {
      resultRef,
      expiresAt: new Date(Date.now() + 600_000).toISOString(),
      relay,
      bodyCid: opened.header.bodyCid,
    });
    return req;
  }

  const fetchImpl: typeof globalThis.fetch = async (input, init) => {
    const url = typeof input === "string" ? input : input instanceof URL ? input.href : input.url;
    if (url === `${NODE_ORIGIN}/info`) return Response.json({ nodeId: NODE_DID });
    if (url === `${NODE_ORIGIN}/.well-known/tinycloud/node-keys`) return Response.json({ nodeDid: NODE_DID });

    if (url === `${LINKS_ORIGIN}/v1/links` && init?.method === "POST") {
      const record = JSON.parse(String(init.body)) as LinkRecord;
      const id = `aaaaaaaaaaaaaaaaaaaaaaaaa${String.fromCharCode(97 + (nextLinkSeq++ % 26))}`;
      links.set(id, record);
      return Response.json({ id, expiresAt: record.header.expiresAt }, { status: 201 });
    }

    const discoverMatch = new RegExp(`^${OPENKEY_API_ORIGIN}/api/approval-requests/([a-z2-7]{26})/result$`).exec(url);
    if (discoverMatch && init?.method === "POST") {
      const id = discoverMatch[1]!;
      const ready = approved.get(id);
      if (!ready) return Response.json({ status: "pending" }, { status: 202 });
      return Response.json({ resultRef: ready.resultRef, expiresAt: ready.expiresAt }, { status: 200 });
    }

    const fetchMatch = new RegExp(`^${OPENKEY_API_ORIGIN}/api/approval-results/([^/]+)/fetch$`).exec(url);
    if (fetchMatch && init?.method === "POST") {
      const ref = fetchMatch[1]!;
      const entry = [...approved.entries()].find(([, value]) => value.resultRef === ref);
      if (!entry) return Response.json({ code: "not_found" }, { status: 404 });
      return Response.json({
        requestId: entry[0],
        bodyCid: entry[1].bodyCid,
        resultRef: ref,
        expiresAt: entry[1].expiresAt,
        relay: entry[1].relay,
      });
    }

    const ackMatch = new RegExp(`^${OPENKEY_API_ORIGIN}/api/approval-results/([^/]+)/ack$`).exec(url);
    if (ackMatch && init?.method === "POST") {
      const ref = ackMatch[1]!;
      const body = JSON.parse(String(init.body)) as { ackId: string };
      acked.add(ref);
      return Response.json({ status: "acknowledged", ackId: body.ackId });
    }

    if (url.startsWith(REGISTRY_ORIGIN)) {
      if (!init?.method || init.method === "GET") {
        if (!registered) return Response.json({ error: "location record not found" }, { status: 404 });
        return Response.json({ record: registered }, { status: 200 });
      }
      if (init.method === "PUT") {
        registered = JSON.parse(String(init.body)) as LocationRecordV2;
        return Response.json({ record: registered, status: "updated" }, { status: 200 });
      }
    }

    return new Response(`unexpected ${init?.method ?? "GET"} ${url}`, { status: 599 });
  };

  return {
    fetchImpl,
    approveLink,
    getRegistered: () => registered,
    getLinkCount: () => links.size,
    getAckCount: () => acked.size,
  };
}

async function setupOpenKeyProfile(profileName: string, address: string) {
  const dir = mkdtempSync(join(tmpdir(), "tc-reg-openkey-"));
  tempDirs.push(dir);
  process.env.TC_HOME = dir;
  await ProfileManager.setProfile(profileName, {
    name: profileName,
    host: NODE_ORIGIN,
    authMethod: "openkey",
    chainId: 1,
    address,
    ownerDid: `did:pkh:eip155:1:${address}`,
    openkeyHost: OPENKEY_ORIGIN,
    tinycloudRegistryUrl: REGISTRY_ORIGIN,
    createdAt: new Date().toISOString(),
  });
}

describe("CLI registry publish with OpenKey approval link (TC-4651)", () => {
  test("merges new spaces into an existing v2 record via OpenKey approval link and acknowledges result", async () => {
    const account = privateKeyToAccount(generatePrivateKey());
    const subject = `did:pkh:eip155:1:${account.address}`;
    const existing = await signLocationRecordV2(
      {
        version: 2,
        subject,
        nodes: [{ did: NODE_DID, url: NODE_ORIGIN }],
        spaces: [
          { space: `tinycloud:pkh:eip155:1:${account.address.toLowerCase()}:default`, nodes: [{ did: NODE_DID, mode: "read-write" }] },
        ],
        encryptionNode: NODE_DID,
        updated_at: "2026-12-09T20:00:00.000Z",
        sequence: 0,
      },
      { type: "did:pkh", signMessage: (m) => account.signMessage({ message: m }) },
    );

    const profileName = "openkey-owner";
    await setupOpenKeyProfile(profileName, account.address);
    const harness = makeHarness(account, existing);

    const seenLinks: string[] = [];
    const result = await publishSpacesToRegistry({
      globalOpts: { profile: profileName },
      spaces: ["credentials", "files-for-you", "messages"],
      serverUrl: NODE_ORIGIN,
      openkeyHost: OPENKEY_ORIGIN,
      openkeyApiHost: OPENKEY_API_ORIGIN,
      linkApiOrigin: LINKS_ORIGIN,
      fetch: harness.fetchImpl,
      pollIntervalMs: 5,
      noBrowser: true,
      onApprovalLink: ({ approvalUrl }) => {
        seenLinks.push(approvalUrl);
        void harness.approveLink(approvalUrl);
      },
    });

    expect(seenLinks).toHaveLength(1);
    expect(result.published).toBe(true);
    expect(result.changed).toBe(true);
    expect(result.record.sequence).toBe(1);
    expect(result.record.spaces.map((s) => s.space.split(":").at(-1)).sort()).toEqual([
      "credentials",
      "default",
      "files-for-you",
      "messages",
    ]);
    expect(harness.getAckCount()).toBe(1);
  });

  test("with --timeout returns exit 8 pending link on first run, then resumes the same link once approved", async () => {
    const account = privateKeyToAccount(generatePrivateKey());
    const profileName = "openkey-timeout";
    await setupOpenKeyProfile(profileName, account.address);
    const harness = makeHarness(account);

    let pendingUrl = "";
    try {
      await publishSpacesToRegistry({
        globalOpts: { profile: profileName },
        spaces: ["default", "credentials"],
        serverUrl: NODE_ORIGIN,
        decryptionServerUrl: NODE_ORIGIN,
        timeout: "30s",
        openkeyHost: OPENKEY_ORIGIN,
        openkeyApiHost: OPENKEY_API_ORIGIN,
        linkApiOrigin: LINKS_ORIGIN,
        fetch: harness.fetchImpl,
        pollIntervalMs: 5,
        noBrowser: true,
        onApprovalLink: ({ approvalUrl }) => { pendingUrl = approvalUrl; },
      });
      throw new Error("expected pending error");
    } catch (error) {
      expect(error).toBeInstanceOf(CLIError);
      const cliErr = error as CLIError;
      expect(cliErr.code).toBe("APPROVAL_PENDING");
      expect(cliErr.exitCode).toBe(ExitCode.PENDING);
      expect(pendingUrl).toContain(OPENKEY_ORIGIN);
    }

    expect(harness.getLinkCount()).toBe(1);
    await harness.approveLink(pendingUrl);

    const resumed = await publishSpacesToRegistry({
      globalOpts: { profile: profileName },
      spaces: ["default", "credentials"],
      serverUrl: NODE_ORIGIN,
      decryptionServerUrl: NODE_ORIGIN,
      timeout: "30s",
      openkeyHost: OPENKEY_ORIGIN,
      openkeyApiHost: OPENKEY_API_ORIGIN,
      linkApiOrigin: LINKS_ORIGIN,
      fetch: harness.fetchImpl,
      pollIntervalMs: 5,
      noBrowser: true,
      onApprovalLink: () => {},
    });

    // Reused the exact same approval link instead of creating a second one.
    expect(harness.getLinkCount()).toBe(1);
    expect(resumed.published).toBe(true);
    expect(resumed.changed).toBe(true);
    expect(resumed.record.sequence).toBe(0);
    expect(resumed.record.encryptionNode).toBe(NODE_DID);
    expect(harness.getAckCount()).toBe(1);
  });

  test("does not open an OpenKey approval request when spaces are already published unchanged", async () => {
    const account = privateKeyToAccount(generatePrivateKey());
    const subject = `did:pkh:eip155:1:${account.address}`;
    const existing = await signLocationRecordV2(
      {
        version: 2,
        subject,
        nodes: [{ did: NODE_DID, url: NODE_ORIGIN }],
        spaces: [
          { space: `tinycloud:pkh:eip155:1:${account.address.toLowerCase()}:credentials`, nodes: [{ did: NODE_DID, mode: "read-write" }] },
        ],
        encryptionNode: NODE_DID,
        updated_at: "2026-12-09T20:00:00.000Z",
        sequence: 0,
      },
      { type: "did:pkh", signMessage: (m) => account.signMessage({ message: m }) },
    );

    const profileName = "openkey-unchanged";
    await setupOpenKeyProfile(profileName, account.address);
    const harness = makeHarness(account, existing);

    const result = await publishSpacesToRegistry({
      globalOpts: { profile: profileName },
      spaces: ["credentials"],
      serverUrl: NODE_ORIGIN,
      decryptionServerUrl: NODE_ORIGIN,
      openkeyHost: OPENKEY_ORIGIN,
      openkeyApiHost: OPENKEY_API_ORIGIN,
      linkApiOrigin: LINKS_ORIGIN,
      fetch: harness.fetchImpl,
      noBrowser: true,
      onApprovalLink: () => { throw new Error("should not request approval when unchanged"); },
    });

    expect(result.published).toBe(true);
    expect(result.changed).toBe(false);
    expect(harness.getLinkCount()).toBe(0);
  });

  test("refuses a signature returned for a different owner address", async () => {
    const owner = privateKeyToAccount(generatePrivateKey());
    const imposter = privateKeyToAccount(generatePrivateKey());
    const profileName = "openkey-imposter";
    await setupOpenKeyProfile(profileName, owner.address);
    const harness = makeHarness(owner);

    await expect(
      publishSpacesToRegistry({
        globalOpts: { profile: profileName },
        spaces: ["credentials"],
        serverUrl: NODE_ORIGIN,
        openkeyHost: OPENKEY_ORIGIN,
        openkeyApiHost: OPENKEY_API_ORIGIN,
        linkApiOrigin: LINKS_ORIGIN,
        fetch: harness.fetchImpl,
        pollIntervalMs: 5,
        noBrowser: true,
        onApprovalLink: ({ approvalUrl }) => {
          void harness.approveLink(approvalUrl, imposter);
        },
      }),
    ).rejects.toMatchObject({ code: "APPROVAL_INVALID" });
    expect(harness.getRegistered()).toBeUndefined();
  });
});
