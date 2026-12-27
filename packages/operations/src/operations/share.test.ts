import "../../test-support/test-bootstrap.mjs";
import { describe, expect, test } from "bun:test";
import { ed25519 } from "@noble/curves/ed25519";
import { canonicalize, didKeyFromEd25519PublicKey, toBase64Url } from "@tinycloud/share-envelope";
import { parseSignedCompactUcanAttenuation } from "@tinycloud/sdk-core";
import {
  MemorySenderShareRecordStorage,
  NATIVE_SHARE_FRAGMENT_PARAMETER,
  ShareReceiveError,
  TERMINAL_DELEGATION_FACT,
  createNativeShare,
  renewNativeShare,
  type NativeSharingService,
} from "@tinycloud/share-sdk";

import type { CapabilityRequirement, OperationContext, RuntimeOperationContext } from "../contract.js";
import { withInvocationTransport, withTinyCloudStateRoot } from "../state.js";
import {
  executeShareManage,
  executeShareOpen,
  executeSharePublish,
  shareManageOperationDefinition,
  shareOpenOperationDefinition,
  sharePublishOperationDefinition,
  type ShareNativeService,
  type ShareNode,
  type SharePorts,
} from "./share.js";

const OWNER_ADDRESS = "0x1111111111111111111111111111111111111111";
const OWNER_DID = `did:pkh:eip155:1:${OWNER_ADDRESS}`;
const OWNER_SPACE = `tinycloud:pkh:eip155:1:${OWNER_ADDRESS}:default`;
const NODE_ORIGIN = "https://node.tinycloud.test";
const NODE_DID = "did:key:z6Mknodetest111111111111111111111111111111111111";
const SHARE_ORIGIN = "https://share.tinycloud.xyz";
const REVOKED_CID = "bafkr4idw2yknvcxb2tn5ptmwtapcpluos3rrmgm67ztz5wlls3tzyhgwpu";

interface FakeShareHarness {
  readonly context: OperationContext;
  readonly ports: SharePorts;
  readonly history: MemorySenderShareRecordStorage;
  readonly kvStore: Map<string, Uint8Array>;
  readonly revokedCids: Set<string>;
  readonly policyRevocations: Array<{ rootCid: string; targetRole: string }>;
  setNow(ms: number): void;
}

function makeHarness(initialNow = Date.parse("2026-12-23T12:00:00.000Z")): FakeShareHarness {
  let currentNow = initialNow;
  const sessionSecret = ed25519.utils.randomPrivateKey();
  const sessionPub = ed25519.getPublicKey(sessionSecret);
  const sessionDid = didKeyFromEd25519PublicKey(sessionPub);
  const history = new MemorySenderShareRecordStorage();
  const kvStore = new Map<string, Uint8Array>();
  const revokedCids = new Set<string>();
  const policyRevocations: Array<{ rootCid: string; targetRole: string }> = [];

  const signSessionBytes = async (bytes: Uint8Array) => ed25519.sign(bytes, sessionSecret);

  const kv = {
    async put(key: string, value: Uint8Array, options?: { ifNoneMatch?: string }) {
      if (options?.ifNoneMatch === "*" && kvStore.has(key)) {
        return { ok: false as const, error: { code: "KV_PRECONDITION_FAILED", message: "exists" } };
      }
      kvStore.set(key, new Uint8Array(value));
      return { ok: true as const, data: { key } };
    },
    async get<T>(key: string) {
      const found = kvStore.get(key);
      if (found === undefined) {
        return { ok: false as const, error: { code: "KV_NOT_FOUND", message: "not found" } };
      }
      return { ok: true as const, data: { data: new Uint8Array(found) as unknown as T } };
    },
    async list(options?: { prefix?: string }) {
      const prefix = options?.prefix ?? "";
      const keys = [...kvStore.keys()].filter((k) => k.startsWith(prefix)).sort();
      return { ok: true as const, data: { keys, truncated: false } };
    },
    async delete(key: string) {
      kvStore.delete(key);
      return { ok: true as const, data: {} };
    },
  };

  const sharing: ShareNativeService = {
    preflightGenerate() {
      return "ok";
    },
    async generate({ path, actions, expiry, allowSubDelegation }) {
      if (allowSubDelegation !== false) {
        return { ok: false, error: { code: "INVALID_ARGUMENT", message: "expected terminal delegation" } };
      }
      const linkSecret = ed25519.utils.randomPrivateKey();
      const linkPub = ed25519.getPublicKey(linkSecret);
      const linkDid = didKeyFromEd25519PublicKey(linkPub);
      const resource = `${OWNER_SPACE}/kv/${path}`;
      const attActions: Record<string, [Record<string, never>]> = {};
      for (const action of actions) attActions[action] = [{}];
      const header = {
        alg: "EdDSA",
        jwk: { alg: "EdDSA", crv: "Ed25519", kty: "OKP", x: toBase64Url(sessionPub) },
        typ: "JWT",
        ucv: "0.10.0",
      };
      const payload = {
        att: { [resource]: attActions },
        aud: linkDid,
        exp: Math.floor(expiry.getTime() / 1000),
        fct: [TERMINAL_DELEGATION_FACT],
        iss: `${sessionDid}#${sessionDid.slice("did:key:".length)}`,
        nbf: Math.floor(currentNow / 1000),
        nnc: `urn:uuid:${crypto.randomUUID()}`,
        prf: [],
      };
      const hSeg = toBase64Url(new TextEncoder().encode(canonicalize(header)));
      const pSeg = toBase64Url(new TextEncoder().encode(canonicalize(payload)));
      const sig = await signSessionBytes(new TextEncoder().encode(`${hSeg}.${pSeg}`));
      const authorization = `${hSeg}.${pSeg}.${toBase64Url(sig)}`;
      const signed = parseSignedCompactUcanAttenuation(authorization);
      const shareData = {
        key: { kty: "OKP", crv: "Ed25519", x: toBase64Url(linkPub), d: toBase64Url(linkSecret) },
        keyDid: `${linkDid}#${linkDid.slice("did:key:".length)}`,
        delegation: {
          cid: signed.cid,
          delegateDID: linkDid,
          delegatorDID: sessionDid,
          spaceId: OWNER_SPACE,
          path,
          actions,
          expiry: expiry.toISOString(),
          allowSubDelegation: false,
          authHeader: authorization,
        },
        path,
        host: NODE_ORIGIN,
        spaceId: OWNER_SPACE,
        version: 1,
      };
      const token = `tc1:${toBase64Url(new TextEncoder().encode(JSON.stringify(shareData)))}`;
      return {
        ok: true,
        data: {
          token,
          delegation: { cid: signed.cid, authHeader: authorization },
          expiresAt: expiry,
        },
      };
    },
    decodeLink(token: string) {
      if (!token.startsWith("tc1:")) throw new Error("invalid tc1 token");
      const raw = JSON.parse(Buffer.from(token.slice(4), "base64url").toString("utf8")) as {
        spaceId: string;
        path: string;
        keyDid: string;
        delegation: { cid: string; authHeader: string; expiry: string };
      };
      return raw;
    },
    async receive(token: string, options: { readonly autoSubdelegate: false; readonly useSessionKey: false }) {
      if (options.autoSubdelegate !== false || options.useSessionKey !== false) {
        return { ok: false, error: { message: "bad receive options", meta: { status: 400 } } };
      }
      const decoded = sharing.decodeLink(token);
      const cid = decoded.delegation?.cid;
      if (cid !== undefined && revokedCids.has(cid)) {
        return {
          ok: false,
          error: { message: `HTTP 401: 401 - delegation-revoked: ${cid}`, meta: { status: 401 } },
        };
      }
      const rawExp = decoded.delegation?.expiry;
      const exp = rawExp instanceof Date ? rawExp.getTime() : typeof rawExp === "string" ? Date.parse(rawExp) : Number.POSITIVE_INFINITY;
      if (exp <= currentNow) {
        return { ok: false, error: { message: "HTTP 401: delegation expired", meta: { status: 401 } } };
      }
      return {
        ok: true,
        data: {
          path: decoded.path,
          kv: {
            async get<T>() {
              if (cid !== undefined && revokedCids.has(cid)) {
                return { ok: false, error: { message: `HTTP 401: 401 - delegation-revoked: ${cid}`, meta: { status: 401 } } };
              }
              return kv.get<T>(decoded.path);
            },
          },
        },
      };
    },
  };

  const node = {
    isSessionOnly: true,
    restorableSession: {
      spaceId: OWNER_SPACE,
      siwe: [
        "openkey.so wants you to sign in with your Ethereum account:",
        OWNER_ADDRESS,
        "",
        "Sign in to TinyCloud",
        "",
        "URI: https://openkey.so",
        "Version: 1",
        "Chain ID: 1",
        "Nonce: 12345678",
        `Issued At: ${new Date(initialNow).toISOString()}`,
        `Expiration Time: ${new Date(initialNow + 30 * 86_400_000).toISOString()}`,
      ].join("\n"),
    },
    session: { delegationCid: "bafkr4isessiondelegationcid000000000000000000000000000000000" },
    sessionDid,
    credentialHolderDid: sessionDid,
    spaceId: OWNER_SPACE,
    resourceTransport: undefined,
    async activeNodeIdentity() {
      return { origin: NODE_ORIGIN, nodeDid: NODE_DID };
    },
    kvForSpace() {
      return kv as unknown as ReturnType<ShareNode["kvForSpace"]>;
    },
    signSessionBytes,
    async signOwnerRevocation() {
      throw new Error("not a local owner key");
    },
    sharing,
  } as unknown as ShareNode;

  const context: OperationContext = {
    summary: {
      profile: "agent",
      host: NODE_ORIGIN,
      posture: "delegate-session",
      operatorType: "agent",
      sessionDid,
      ownerDid: OWNER_DID,
      space: OWNER_SPACE,
    },
    runtime: { node, granted: [] },
  };

  const fetchMock = (async (input: string | URL | Request, init?: RequestInit) => {
    const url = typeof input === "string" ? input : input instanceof URL ? input.toString() : input.url;
    if (url === `${NODE_ORIGIN}/revoke` && init?.method === "POST") {
      const auth = new Headers(init.headers).get("authorization") ?? "";
      const token = auth.replace(/^Bearer\s+/i, "");
      const payload = JSON.parse(Buffer.from(token.split(".")[1]!, "base64url").toString("utf8")) as {
        att?: Record<string, unknown>;
      };
      const urn = Object.keys(payload.att ?? {})[0] ?? "";
      const cid = urn.replace(/^urn:cid:/, "");
      revokedCids.add(cid);
      return new Response(JSON.stringify({ revoked: true, cid }), {
        status: 200,
        headers: { "content-type": "application/json" },
      });
    }
    return new Response("Not Found", { status: 404 });
  }) as unknown as typeof globalThis.fetch;

  const ports: SharePorts = {
    shareOrigin: SHARE_ORIGIN,
    openHistory: () => history,
    async executeShareEmail(_ctx, input) {
      const shareId = "email-share-001";
      const expiresAt = new Date(currentNow + (input.expiresInSeconds ?? 7 * 86_400) * 1000).toISOString();
      await history.put({
        shareId,
        targetKind: "email",
        recipientMatcher: { kind: "exactEmail", value: input.recipient.toLowerCase() },
        target: { origin: NODE_ORIGIN, nodeAudience: NODE_DID, spaceId: OWNER_SPACE },
        resource: { kind: "exact", path: `shares/${shareId}/${input.filename}` },
        actions: ["tinycloud.kv/get", "tinycloud.kv/metadata"],
        registeredAt: new Date(currentNow).toISOString(),
        expiresAt,
        filename: input.filename,
        ownerDid: OWNER_DID,
        ownerDelegationCid: "bafkr4iownerroot00000000000000000000000000000000000000000001",
        enforcementDelegationCid: "bafkr4ienforceroot000000000000000000000000000000000000000002",
      });
      return {
        status: "ok",
        output: {
          shared: true,
          shareId,
          recipient: input.recipient.toLowerCase(),
          expiresAt,
          delivery: "sent",
          message: `Shared with ${input.recipient.toLowerCase()}; TinyCloud emailed them the invitation.`,
        },
      };
    },
    fetch: fetchMock,
    now: () => currentNow,
    createNativeShare,
    renewNativeShare,
    async inspectShare() {
      throw new ShareReceiveError("expired", "expired");
    },
    async receiveShare() {
      return {
        state: "authorization-required",
        method: "email-claim",
        continueUrl: `${SHARE_ORIGIN}/s/claim-123`,
      };
    },
    async revokePolicyRootV3(req) {
      policyRevocations.push({ rootCid: req.rootCid, targetRole: req.targetRole });
      return { revoked: true, rootCid: req.rootCid } as unknown as Awaited<ReturnType<SharePorts["revokePolicyRootV3"]>>;
    },
  };

  return {
    context,
    ports,
    history,
    kvStore,
    revokedCids,
    policyRevocations,
    setNow(ms: number) {
      currentNow = ms;
    },
  };
}

describe("TC-1469 MCP share operations", () => {
  test("authority planners request exact minimal scopes per mode", async () => {
    const runtimeCtx = {
      summary: { profile: "agent", host: NODE_ORIGIN, posture: "delegate-session", ownerDid: OWNER_DID, space: OWNER_SPACE },
      runtime: { node: {}, granted: [] },
    } as unknown as RuntimeOperationContext;

    const anyoneAuth = await sharePublishOperationDefinition.authority(runtimeCtx, { content: "hi", filename: "a.md" });
    expect(anyoneAuth[0]?.path).toBe("xyz.tinycloud.share/shares/");

    const artifactAuth = await sharePublishOperationDefinition.authority(runtimeCtx, { content: "hi", filename: "a.md", artifactId: "new" });
    expect(artifactAuth[0]?.path).toBe("artifacts/");

    const emailAuth = await sharePublishOperationDefinition.authority(runtimeCtx, { content: "hi", filename: "a.md", recipient: "alice@example.com" });
    expect(emailAuth[0]?.path).toBe("shares/");

    const openLinkAuth = await shareOpenOperationDefinition.authority(runtimeCtx, { url: `${SHARE_ORIGIN}/viewer#${NATIVE_SHARE_FRAGMENT_PARAMETER}=abc` });
    expect(openLinkAuth).toEqual([]);

    const openArtifactAuth = await shareOpenOperationDefinition.authority(runtimeCtx, { artifactId: "art_1234567890abcdef" });
    expect(openArtifactAuth[0]?.path).toBe("artifacts/");

    const listAuth = await shareManageOperationDefinition.authority(runtimeCtx, { action: "list" });
    expect(listAuth).toEqual([]);

    const versionsAuth = await shareManageOperationDefinition.authority(runtimeCtx, { action: "versions", artifactId: "art_1234567890abcdef" });
    expect(versionsAuth[0]?.path).toBe("artifacts/");
  });

  test("publish anyone share (Markdown & HTML), open, inspect, and revoke fails closed", async () => {
    const h = makeHarness();

    // Publish Markdown + HTML page
    const mdPub = await executeSharePublish(h.context, {
      content: "# Hello\n\nShared markdown.",
      filename: "notes.md",
      expiresInSeconds: 3600,
    }, h.ports);
    expect(mdPub).toMatchObject({ status: "ok" });
    if (mdPub.status !== "ok") return;
    expect(mdPub.output.target).toBe("anyone");
    expect(mdPub.output.mediaType).toBe("text/markdown");
    expect(mdPub.output.url).toMatch(/^https:\/\/share\.tinycloud\.xyz\/viewer#tc1=/);

    const htmlPub = await executeSharePublish(h.context, {
      content: "<!doctype html><html><body><h1>Demo</h1></body></html>",
      filename: "page.html",
      expiresInSeconds: 3600,
    }, h.ports);
    expect(htmlPub.status).toBe("ok");
    if (htmlPub.status !== "ok") return;
    expect(htmlPub.output.mediaType).toBe("text/html");

    // Open both links
    const mdOpen = await executeShareOpen(h.context, { url: mdPub.output.url }, h.ports);
    expect(mdOpen.status).toBe("ok");
    if (mdOpen.status !== "ok") return;
    expect(mdOpen.output.content).toBe("# Hello\n\nShared markdown.");
    expect(mdOpen.output.canEdit).toBe(false);
    expect(mdOpen.output.filename).toBe("notes.md");

    const htmlOpen = await executeShareOpen(h.context, { url: htmlPub.output.url }, h.ports);
    expect(htmlOpen.status).toBe("ok");
    if (htmlOpen.status !== "ok") return;
    expect(htmlOpen.output.content).toContain("<h1>Demo</h1>");
    expect(htmlOpen.output.mediaType).toBe("text/html");

    // Untrusted origin refused
    const badOrigin = await executeShareOpen(h.context, { url: "https://evil.example/viewer#tc1=abc" }, h.ports);
    expect(badOrigin.status).toBe("error");
    if (badOrigin.status === "error") expect(badOrigin.error.code).toBe("INPUT_INVALID");

    // List shares: redacted (no bearer link leaked) and active
    const listed = await executeShareManage(h.context, { action: "list" }, h.ports);
    expect(listed.status).toBe("ok");
    if (listed.status !== "ok") return;
    expect(listed.output.shares).toHaveLength(2);
    expect(JSON.stringify(listed.output)).not.toContain("tc1:");
    expect(listed.output.shares?.every((s) => s.status === "active")).toBe(true);

    // Revoke markdown share -> node receives signed /revoke and subsequent open fails closed
    const revoked = await executeShareManage(h.context, { action: "revoke", shareId: mdPub.output.shareId }, h.ports);
    expect(revoked.status).toBe("ok");
    if (revoked.status !== "ok") return;
    expect(revoked.output.revoked).toBe(true);
    expect(h.revokedCids.has(mdPub.output.shareId)).toBe(true);

    const openAfterRevoke = await executeShareOpen(h.context, { url: mdPub.output.url }, h.ports);
    expect(openAfterRevoke.status).toBe("error");
    if (openAfterRevoke.status === "error") {
      expect(openAfterRevoke.error.code).toBe("PERMISSION_DENIED");
      expect(openAfterRevoke.error.message).toMatch(/revoked/i);
    }

    const listedAfter = await executeShareManage(h.context, { action: "list" }, h.ports);
    expect(listedAfter.status).toBe("ok");
    if (listedAfter.status === "ok") {
      const mdItem = listedAfter.output.shares?.find((s) => s.shareId === mdPub.output.shareId);
      expect(mdItem?.status).toBe("revoked");
    }
  });

  test("versioned artifact lifecycle: create, list versions, open for edit, save v2, verify immutability and tamper failure", async () => {
    const h = makeHarness();

    // Publish v1 of a Markdown artifact
    const v1 = await executeSharePublish(h.context, {
      content: "# Roadmap v1",
      filename: "roadmap.md",
      artifactId: "new",
      note: "Initial draft",
    }, h.ports);
    expect(v1.status).toBe("ok");
    if (v1.status !== "ok") return;
    expect(v1.output.artifactId).toMatch(/^art_[0-9a-f]{16}$/);
    expect(v1.output.version).toBe(1);
    expect(v1.output.created).toBe(true);

    const artifactId = v1.output.artifactId!;

    // Open owned artifact to edit (canEdit: true)
    const openedV1 = await executeShareOpen(h.context, { artifactId }, h.ports);
    expect(openedV1.status).toBe("ok");
    if (openedV1.status !== "ok") return;
    expect(openedV1.output.mode).toBe("artifact");
    expect(openedV1.output.version).toBe(1);
    expect(openedV1.output.canEdit).toBe(true);
    expect(openedV1.output.content).toBe("# Roadmap v1");

    // Edit & save v2
    const v2 = await executeSharePublish(h.context, {
      content: "# Roadmap v2\n\nUpdated milestones.",
      filename: "roadmap.md",
      artifactId,
      note: "Added milestones",
    }, h.ports);
    expect(v2.status).toBe("ok");
    if (v2.status !== "ok") return;
    expect(v2.output.artifactId).toBe(artifactId);
    expect(v2.output.version).toBe(2);

    // List versions cross-references pinned shares
    const versions = await executeShareManage(h.context, { action: "versions", artifactId }, h.ports);
    expect(versions.status).toBe("ok");
    if (versions.status !== "ok") return;
    expect(versions.output.versions).toHaveLength(2);
    expect(versions.output.versions?.[0]?.shares).toContain(v1.output.shareId);
    expect(versions.output.versions?.[1]?.shares).toContain(v2.output.shareId);

    // Latest open returns v2; v1 link still opens immutable v1 (read-only)
    const latest = await executeShareOpen(h.context, { artifactId }, h.ports);
    expect(latest.status).toBe("ok");
    if (latest.status === "ok") {
      expect(latest.output.version).toBe(2);
      expect(latest.output.content).toContain("Updated milestones.");
    }
    const v1ViaLink = await executeShareOpen(h.context, { url: v1.output.url }, h.ports);
    expect(v1ViaLink.status).toBe("ok");
    if (v1ViaLink.status === "ok") {
      expect(v1ViaLink.output.content).toBe("# Roadmap v1");
      expect(v1ViaLink.output.canEdit).toBe(false);
      expect(v1ViaLink.output.artifactId).toBe(artifactId);
      expect(v1ViaLink.output.version).toBe(1);
    }

    // Tampering with stored bytes fails closed on SHA-256 verification
    h.kvStore.set(`artifacts/${artifactId}/versions/2/roadmap.md`, new TextEncoder().encode("tampered"));
    const tampered = await executeShareOpen(h.context, { artifactId, version: 2 }, h.ports);
    expect(tampered.status).toBe("error");
    if (tampered.status === "error") {
      expect(tampered.error.code).toBe("INTERNAL_ERROR");
      expect(tampered.error.message).toMatch(/integrity/i);
    }
  });

  const approvedDefault: CapabilityRequirement = {
    service: "tinycloud.kv", space: OWNER_SPACE, path: "artifacts/", actions: ["tinycloud.kv/get", "tinycloud.kv/list", "tinycloud.kv/metadata"],
  };

  const read = {
    open_share: (context: OperationContext, artifactId: string, ports: SharePorts) => executeShareOpen(context, { artifactId }, ports),
    "manage_shares versions": (context: OperationContext, artifactId: string, ports: SharePorts) =>
      executeShareManage(context, { action: "versions", artifactId }, ports),
  };
  const readOutput = {
    open_share: { mode: "artifact", version: 1, content: "# Plan" },
    "manage_shares versions": { versions: [{ version: 1, complete: true }] },
  };

  describe.each(["open_share", "manage_shares versions"] as const)("%s", (tool) => {
    test.each([
      { who: "a hosted connection", hosted: true, stateRoot: "/tenants/one", session: "account", stored: "default" },
      { who: "a local account session", hosted: false, stateRoot: undefined, session: "account", stored: "account" },
      { who: "a local session with its own state root", hosted: false, stateRoot: "/tenants/one", session: "applications", stored: "applications" },
    ])("$who with the default space approved reads artifacts in the $stored space", async ({ hosted, stateRoot, session, stored }) => {
      const h = makeHarness();
      const published = await executeSharePublish(h.context, { content: "# Plan", filename: "plan.md", artifactId: "new" }, h.ports);
      if (published.status !== "ok") throw new Error("publish failed");
      const artifactId = published.output.artifactId!;

      const sessionSpace = OWNER_SPACE.replace(/:default$/, `:${session}`);
      const node = h.context.runtime!.node as ShareNode;
      const spacesRead = new Set<string>();
      const context: OperationContext = {
        summary: { ...h.context.summary, space: sessionSpace },
        runtime: {
          granted: [approvedDefault],
          node: {
            ...node,
            spaceId: sessionSpace,
            restorableSession: { ...node.restorableSession!, spaceId: sessionSpace },
            kvForSpace(space: string) {
              spacesRead.add(space.split(":").at(-1)!);
              return node.kvForSpace(space);
            },
          } as unknown as ShareNode,
        },
      };

      const call = () => withTinyCloudStateRoot<unknown>(stateRoot, () => read[tool](context, artifactId, h.ports));
      expect(await (hosted ? withInvocationTransport("hosted", call) : call()))
        .toMatchObject({ status: "ok", output: { artifactId, ...readOutput[tool] } });
      expect([...spacesRead]).toEqual([stored]);
    });

    test("a delegated session without a signed owner session still reads no space", async () => {
      const h = makeHarness();
      const context: OperationContext = {
        ...h.context,
        runtime: { granted: [approvedDefault], node: { ...(h.context.runtime!.node as ShareNode), restorableSession: undefined } as ShareNode },
      };
      expect(await read[tool](context, "art_0123456789abcdef", h.ports)).toMatchObject({ status: "error", error: { code: "AUTH_REQUIRED" } });
    });

    const revoked = `Failed to list keys: 401 - delegation-revoked: ${REVOKED_CID}`;
    const refused = "Failed to list keys: 401 - Unauthorized Action: default/kv/artifacts/ / tinycloud.kv/list";
    test.each([
      { who: "a hosted call", hosted: true, refusal: "a revoked approval", message: revoked, error: { code: "AUTH_REQUIRED", details: { reason: "delegation_revoked", revokedCid: REVOKED_CID } } },
      { who: "a hosted call", hosted: true, refusal: "any other refusal", message: refused, error: { code: "NODE_ERROR", retryable: true } },
      { who: "a local call", hosted: false, refusal: "a revoked approval", message: revoked, error: { code: "NODE_ERROR", retryable: true } },
      { who: "a local call", hosted: false, refusal: "any other refusal", message: refused, error: { code: "NODE_ERROR", retryable: true } },
    ])("$who reports $refusal while listing versions as $error.code", async ({ hosted, message, error }) => {
      const h = makeHarness();
      const node = {
        ...(h.context.runtime!.node as ShareNode),
        kvForSpace: () => ({ list: async () => ({ ok: false, error: { service: "kv", code: "AUTH_UNAUTHORIZED", message, meta: { status: 401 } } }) }),
      } as unknown as ShareNode;
      const call = () => withTinyCloudStateRoot<unknown>("/tenants/one", () =>
        read[tool]({ ...h.context, runtime: { node, granted: [] } }, "art_0123456789abcdef", h.ports));
      expect(await (hosted ? withInvocationTransport("hosted", call) : call())).toMatchObject({ status: "error", error });
    });
  });

  test.each([
    { refusal: "a revoked approval", code: "AUTH_UNAUTHORIZED", status: 401, message: `Failed to get key: 401 - delegation-revoked: ${REVOKED_CID}`, error: { code: "AUTH_REQUIRED", retryable: false, details: { reason: "delegation_revoked", revokedCid: REVOKED_CID } } },
    { refusal: "an unavailable node", code: "KV_READ_FAILED", status: 503, message: "Failed to get key: 503 - Service Unavailable", error: { code: "NODE_ERROR", retryable: true } },
  ])("open_share reports $refusal at the file read, after the manifest was read, as $error.code when hosted and throws it when local", async ({ code, status, message, error }) => {
    const h = makeHarness();
    const published = await executeSharePublish(h.context, { content: "# Plan", filename: "plan.md", artifactId: "new" }, h.ports);
    if (published.status !== "ok") throw new Error("publish failed");
    const node = h.context.runtime!.node as ShareNode;
    const kv = node.kvForSpace(OWNER_SPACE);
    const readKeys: string[] = [];
    const context: OperationContext = { ...h.context, runtime: { granted: [], node: { ...node, kvForSpace: () => ({
      ...kv,
      get: async (key: string) => {
        readKeys.push(key.split("/").at(-1)!);
        return key.endsWith("/plan.md") ? { ok: false, error: { service: "kv", code, message, meta: { status } } } : kv.get(key);
      },
    }) } as unknown as ShareNode } };
    const open = () => executeShareOpen(context, { artifactId: published.output.artifactId }, h.ports);
    expect(await withInvocationTransport("hosted", open)).toMatchObject({ status: "error", error });
    expect(readKeys).toEqual(["manifest.json", "plan.md"]);
    await expect(withTinyCloudStateRoot("/tenants/one", open)).rejects.toMatchObject({ name: "ArtifactError", code: "storage" });
  });

  test("open_share does not turn an unexpected failure at the file read into a node error", async () => {
    const h = makeHarness();
    const published = await executeSharePublish(h.context, { content: "# Plan", filename: "plan.md", artifactId: "new" }, h.ports);
    if (published.status !== "ok") throw new Error("publish failed");
    const node = h.context.runtime!.node as ShareNode;
    const kv = node.kvForSpace(OWNER_SPACE);
    const failure = new TypeError("private detail");
    const context: OperationContext = { ...h.context, runtime: { granted: [], node: { ...node, kvForSpace: () => ({
      ...kv,
      get: async (key: string) => { if (key.endsWith("/plan.md")) throw failure; return kv.get(key); },
    }) } as unknown as ShareNode } };
    await expect(withInvocationTransport("hosted", () => executeShareOpen(context, { artifactId: published.output.artifactId }, h.ports))).rejects.toBe(failure);
  });

  test("email share publishes without leaking link, opens with email-claim notice, and revokes both policy roots", async () => {
    const h = makeHarness();

    const pub = await executeSharePublish(h.context, {
      content: "Confidential brief",
      filename: "brief.md",
      recipient: "alice@example.com",
    }, h.ports);
    expect(pub.status).toBe("ok");
    if (pub.status !== "ok") return;
    expect(pub.output.target).toBe("email");
    expect(pub.output.delivery).toBe("sent");
    expect(pub.output.url).toBeUndefined();

    // Opening a Policy/v3 email short link signals email-claim requirement cleanly
    const openEmail = await executeShareOpen(h.context, { url: `${SHARE_ORIGIN}/s/short-123#k=abc` }, h.ports);
    expect(openEmail.status).toBe("ok");
    if (openEmail.status === "ok") {
      expect(openEmail.output.authorizationRequired).toBe(true);
      expect(openEmail.output.authorizationMethod).toBe("email-claim");
    }

    // Revoking revokes both policy roots
    const rev = await executeShareManage(h.context, { action: "revoke", shareId: pub.output.shareId }, h.ports);
    expect(rev.status).toBe("ok");
    if (rev.status === "ok") {
      expect(rev.output.revoked).toBe(true);
      expect(h.policyRevocations.map((r) => r.targetRole).sort()).toEqual(["policy-authority", "policy-enforcement"]);
    }
  });

  test("renewal works within renewUntil and fails closed after expiry or renewal window end", async () => {
    const baseNow = Date.parse("2026-12-23T12:00:00.000Z");
    const h = makeHarness(baseNow);

    // Publish with 1h expiry and 24h renewal window
    const pub = await executeSharePublish(h.context, {
      content: "Renewable memo",
      filename: "memo.md",
      expiresInSeconds: 3600,
      renewInSeconds: 86_400,
    }, h.ports);
    expect(pub.status).toBe("ok");
    if (pub.status !== "ok") return;
    expect(pub.output.renewUntil).toBe(new Date(baseNow + 86_400_000).toISOString());

    // Advance 2 hours: original link is expired and fails closed
    h.setNow(baseNow + 2 * 3600_000);
    const expiredOpen = await executeShareOpen(h.context, { url: pub.output.url }, h.ports);
    expect(expiredOpen.status).toBe("error");
    if (expiredOpen.status === "error") {
      expect(expiredOpen.error.code).toBe("PERMISSION_DENIED");
      expect(expiredOpen.error.message).toMatch(/expired/i);
    }

    // Renew within the 24h window -> fresh working link opens cleanly
    const renewed = await executeShareManage(h.context, { action: "renew", shareId: pub.output.shareId }, h.ports);
    expect(renewed.status).toBe("ok");
    if (renewed.status !== "ok") return;
    expect(renewed.output.renewedFrom).toBe(pub.output.shareId);
    expect(renewed.output.url).toMatch(/^https:\/\/share\.tinycloud\.xyz\/viewer#tc1=/);

    const renewedOpen = await executeShareOpen(h.context, { url: renewed.output.url }, h.ports);
    expect(renewedOpen.status).toBe("ok");
    if (renewedOpen.status === "ok") {
      expect(renewedOpen.output.content).toBe("Renewable memo");
    }

    // Advance past renewUntil (25 hours): renewal fails closed
    h.setNow(baseNow + 25 * 3600_000);
    const lateRenew = await executeShareManage(h.context, { action: "renew", shareId: pub.output.shareId }, h.ports);
    expect(lateRenew.status).toBe("error");
    if (lateRenew.status === "error") {
      expect(lateRenew.error.code).toBe("PERMISSION_DENIED");
      expect(lateRenew.error.message).toMatch(/renewal window has ended/i);
    }
  });
});
