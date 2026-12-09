// TC-4600: share links default to 7 days with renewal off; renewal is the sharer's opt-in, capped at 30 days, and a
// recipient holding only the link key can neither renew nor delegate the link onward.
import { describe, expect, it } from "bun:test";
import { ed25519 } from "@noble/curves/ed25519";
import { didKeyFromEd25519PublicKey, fromBase64Url, verifyCompactUcanAuthorization } from "@tinycloud/share-envelope";
import { APPLICATIONS, DAY, fakeOwner } from "./support/fake-owner.js";
import {
  DEFAULT_SHARE_LIFETIME_MS,
  SHARE_RENEWAL_MAX_MS,
  ShareRenewalError,
  historyRecordForPublishedShare,
  isTerminalDelegation,
  parseNativeShareUrl,
  planShareRenewal,
  publishTargetShare,
  redactPublishedShare,
  renewNativeShare,
  shareRenewalWindow,
  type PublishedShare,
  type SenderShareRecord,
  type TargetPublishInput,
} from "../src/index.js";
import { ShareRoot, publishRootBearerLink, signShareKeyDelegation } from "../src/share-root-entry.js";

const NOW = Date.parse("2030-01-01T00:00:00Z");
const SPACE = APPLICATIONS;
const b64 = (value: unknown) => Buffer.from(JSON.stringify(value)).toString("base64url");
const terminalToken = (cid: string) => `${b64({ alg: "EdDSA" })}.${b64({ fct: [{ "xyz.tinycloud.policy/delegationMode": "terminal" }], cid })}.c2ln`;

function published(input: TargetPublishInput): PublishedShare {
  const result = {
    protocol: "tinycloud-share" as const,
    version: 1 as const,
    url: "https://share.example/viewer#tc1=secret",
    link: { kind: "native" as const, cid: "bafy-link-1" },
    metadata: {
      protocol: "tinycloud-share" as const,
      version: 1 as const,
      shareId: "bafy-link-1",
      origin: input.origin,
      target: { kind: "bearer" as const, origin: "https://node.example", nodeAudience: "did:key:zNode", spaceId: SPACE },
      resource: { kind: "exact" as const, path: "xyz.tinycloud.share/shares/s1/a.md" },
      actions: ["read"],
      expiresAt: input.expiresAt.toISOString(),
      display: { filename: input.filename },
      recipientMatcher: { kind: "bearer" as const },
      enforcementDelegationCid: "bafy-link-1",
    },
  };
  // As the CLI adapter does: the link is hidden from enumeration and JSON.
  Object.defineProperty(result, "toJSON", { enumerable: false, value: () => redactPublishedShare(result) });
  Object.defineProperty(result, "url", { enumerable: false, value: result.url });
  return result;
}

async function publish(options: { renewMs?: number; target?: TargetPublishInput["target"] } = {}) {
  const inputs: TargetPublishInput[] = [];
  const result = await publishTargetShare({
    source: new TextEncoder().encode("hello"),
    filename: "a.md",
    origin: "https://share.example",
    target: options.target ?? { kind: "bearer" },
    now: () => NOW,
    ...(options.renewMs === undefined ? {} : { renewMs: options.renewMs }),
    targetAdapter: { publish: async (input) => { inputs.push(input); return published(input); } },
  });
  return { result: result as PublishedShare, inputs };
}

function record(overrides: Partial<SenderShareRecord> = {}): SenderShareRecord {
  return {
    ...historyRecordForPublishedShare(published({ source: new Uint8Array(), filename: "a.md", target: { kind: "bearer" }, origin: "https://share.example", expiresAt: new Date(NOW + 7 * DAY) }), new Date(NOW)),
    renewal: { renewUntil: new Date(NOW + 30 * DAY).toISOString() },
    ...overrides,
  };
}

function fakeSharing() {
  const calls: { path: string; expiry: Date; allowSubDelegation?: boolean }[] = [];
  return {
    calls,
    generate: async (params: { path: string; actions: string[]; expiry: Date; allowSubDelegation?: boolean }) => {
      calls.push({ path: params.path, expiry: params.expiry, ...(params.allowSubDelegation === undefined ? {} : { allowSubDelegation: params.allowSubDelegation }) });
      return { ok: true as const, data: { token: "tc1:renewed", delegation: { cid: "bafy-link-2", authHeader: terminalToken("bafy-link-2") }, expiresAt: params.expiry } };
    },
    receive: async () => ({ ok: true }),
    decodeLink: () => ({ spaceId: SPACE, path: "xyz.tinycloud.share/shares/s1/a.md" }),
  };
}

describe("share link defaults", () => {
  it("lasts 7 days and publishes without renewal unless the sharer opts in", async () => {
    expect(DEFAULT_SHARE_LIFETIME_MS).toBe(7 * DAY);
    const { result, inputs } = await publish();
    expect(inputs[0]!.expiresAt.getTime()).toBe(NOW + 7 * DAY);
    expect(result.metadata.renewal).toBeUndefined();
    expect(historyRecordForPublishedShare(result).renewal).toBeUndefined();
    expect(() => planShareRenewal(historyRecordForPublishedShare(result), { now: new Date(NOW + DAY) })).toThrow("without renewal");
  });
});

describe("opt-in share renewal", () => {
  it("records the sharer's renewal window, counted from publication, in the result and in sender history", async () => {
    const { result } = await publish({ renewMs: 30 * DAY });
    const renewUntil = new Date(NOW + 30 * DAY).toISOString();
    expect(result.metadata.renewal).toEqual({ renewUntil });
    expect(JSON.parse(JSON.stringify(result)).metadata.renewal).toEqual({ renewUntil });
    expect(JSON.stringify(result)).not.toContain("secret");
    expect(result.url).toBe("https://share.example/viewer#tc1=secret");
    expect(historyRecordForPublishedShare(result).renewal).toEqual({ renewUntil });
  });

  it("refuses renewal beyond 30 days, renewal that adds no time, and renewal of addressed shares", async () => {
    expect(SHARE_RENEWAL_MAX_MS).toBe(30 * DAY);
    await expect(publish({ renewMs: 31 * DAY })).rejects.toThrow("at most 30 days");
    await expect(publish({ renewMs: 7 * DAY })).rejects.toThrow("longer than the share's lifetime");
    await expect(publish({ renewMs: 30 * DAY, target: { kind: "recipientDid", did: "did:key:z6MkhaXgBZDvotDkL5257faiztiGiC2QtKLGpbnnEGta2doK" } })).rejects.toThrow("only link shares");
    expect(() => shareRenewalWindow({ publishedAt: new Date(NOW), expiresAt: new Date(NOW + DAY), renewMs: 0 })).toThrow(ShareRenewalError);
  });

  it("plans a renewed link within the window and refuses one past it, after it, or on a revoked share", () => {
    const now = new Date(NOW + 20 * DAY);
    // The first lifetime again, clamped to the window.
    expect(planShareRenewal(record(), { now })).toEqual(new Date(NOW + 27 * DAY));
    expect(planShareRenewal(record(), { now: new Date(NOW + 25 * DAY) })).toEqual(new Date(NOW + 30 * DAY));
    expect(planShareRenewal(record(), { now, expiresAt: new Date(NOW + 30 * DAY) })).toEqual(new Date(NOW + 30 * DAY));
    const refused = (change: Partial<SenderShareRecord>, at: Date, expiresAt?: Date) => {
      try { planShareRenewal(record(change), { now: at, ...(expiresAt === undefined ? {} : { expiresAt }) }); }
      catch (error) { return (error as ShareRenewalError).code; }
      return "renewed";
    };
    expect(refused({}, now, new Date(NOW + 30 * DAY + 1000))).toBe("lifetime-exceeds-cap");
    expect(refused({}, new Date(NOW + 30 * DAY))).toBe("renewal-ended");
    expect(refused({ revokedAt: new Date(NOW).toISOString() }, now)).toBe("revoked");
    expect(refused({ renewal: undefined }, now)).toBe("not-renewable");
    expect(refused({ targetKind: "email", recipientMatcher: { kind: "exactEmail", value: "a@b.example" } }, now)).toBe("not-renewable");
    // A forged window longer than the cap still cannot mint a link longer than 30 days.
    expect(refused({ renewal: { renewUntil: new Date(NOW + 90 * DAY).toISOString() } }, now, new Date(NOW + 60 * DAY))).toBe("lifetime-exceeds-cap");
  });

  it("the sharer renews by issuing a fresh terminal link from their own authority, as a new revocable record", async () => {
    const sharing = fakeSharing();
    const old = record();
    const now = new Date(NOW + 6 * DAY);
    const renewed = await renewNativeShare(sharing, old, { viewerOrigin: "https://share.example", now });
    expect(sharing.calls).toEqual([{ path: old.resource.path, expiry: new Date(NOW + 13 * DAY), allowSubDelegation: false }]);
    expect(renewed.record).toMatchObject({
      shareId: "bafy-link-2",
      enforcementDelegationCid: "bafy-link-2",
      renewedFrom: old.shareId,
      renewal: old.renewal,
      expiresAt: new Date(NOW + 13 * DAY).toISOString(),
      registeredAt: now.toISOString(),
    });
    expect(parseNativeShareUrl(renewed.record.link!)).toBe("tc1:renewed");
    // The old link is untouched: it still ends at its own signed expiry.
    expect(old.expiresAt).toBe(new Date(NOW + 7 * DAY).toISOString());
    await expect(renewNativeShare(sharing, record(), { viewerOrigin: "https://share.example", now, expiresAt: new Date(NOW + 31 * DAY) })).rejects.toThrow("no later than");
  });
});

describe("a recipient cannot renew or re-delegate a link", () => {
  it("holds only a terminal link key with no renew ability, so any link it signs is refused by the Node's terminal rule", async () => {
    const root = await ShareRoot.create({ owner: fakeOwner(), spaceId: APPLICATIONS, nodeOrigin: "https://node.example", expiresAt: new Date(Date.now() + 37 * DAY) });
    // A Node model: it admits a child only when its parent is known, not terminal, and outlives it.
    const admitted = new Map<string, string>([[root.cid, "owner-signed-root-cacao"]]);
    const refusals: string[] = [];
    const fetch = async (url: URL, init?: RequestInit) => {
      const authorization = new Headers(init?.headers).get("authorization") ?? "";
      const ucan = verifyCompactUcanAuthorization(authorization);
      const parent = admitted.get(ucan.payload.prf[0] ?? "");
      if (parent === undefined) { refusals.push("unknown-parent"); return new Response("unknown parent", { status: 401 }); }
      if (isTerminalDelegation(parent)) { refusals.push("terminal-parent-cannot-redelegate"); return new Response("terminal-parent-cannot-redelegate", { status: 401 }); }
      admitted.set(ucan.cid, authorization);
      return new Response("", { status: 200 });
    };
    const link = await publishRootBearerLink({ root, path: "xyz.tinycloud.share/shares/s1/a.md", expiresAt: new Date(Date.now() + 7 * DAY), viewerOrigin: "https://share.example", fetch: fetch as never });
    const data = JSON.parse(new TextDecoder().decode(fromBase64Url(parseNativeShareUrl(link.url).slice(4))));
    const linkUcan = verifyCompactUcanAuthorization(data.delegation.authHeader, link.delegationCid);
    // The link names only kv/get on its one key: no `tinycloud.delegation/renew`, and it is terminal.
    expect(Object.values(linkUcan.payload.att).flatMap((abilities) => Object.keys(abilities))).toEqual(["tinycloud.kv/get"]);
    expect(isTerminalDelegation(data.delegation.authHeader)).toBe(true);
    expect(data.delegation.allowSubDelegation).toBe(false);

    // The recipient signs a "renewed" link with the only key it holds: a later expiry, the link as its proof.
    const secret = fromBase64Url(data.key.d);
    const recipientKey = { did: data.keyDid, sign: async (bytes: Uint8Array) => ed25519.sign(bytes, secret) };
    const other = didKeyFromEd25519PublicKey(ed25519.getPublicKey(ed25519.utils.randomPrivateKey()));
    const now = Math.floor(Date.now() / 1000);
    for (const [audience, expiresAt] of [[other, now + 30 * 86_400], [data.keyDid.split("#")[0], now + 30 * 86_400], [other, now + 3600]] as const) {
      const child = await signShareKeyDelegation({ key: recipientKey, audienceDid: audience, attenuation: linkUcan.payload.att, proofs: [link.delegationCid], notBefore: now - 30, expiresAt });
      const response = await fetch(new URL("/delegate", "https://node.example"), { headers: { Authorization: child.authorization } });
      expect(response.status).toBe(401);
    }
    expect(refusals).toEqual(["terminal-parent-cannot-redelegate", "terminal-parent-cannot-redelegate", "terminal-parent-cannot-redelegate"]);
  });
});
