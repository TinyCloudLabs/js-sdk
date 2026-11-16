import { describe, expect, test } from "bun:test";
import type { AccountDelegationRecord } from "@tinycloud/sdk-core";
import {
  DelegationRenewalError,
  MemoryRenewalStateStore,
  createDelegationLease,
  derivedSensitiveApproval,
  type DelegationLeaseHost,
  type LeaseHttpResponse,
} from "./delegation-renewal";

const DAY = 86_400_000;
const NOW = Date.UTC(2026, 10, 16, 12, 0, 0);
const OWNER = "did:pkh:eip155:1:0x71C7656EC7ab88b098defB751B7401B5f6d8976F";
const SPACE = "tinycloud:pkh:eip155:1:0x71C7656EC7ab88b098defB751B7401B5f6d8976F:applications";
const SECRETS = "tinycloud:pkh:eip155:1:0x71C7656EC7ab88b098defB751B7401B5f6d8976F:secrets/kv/vault/";
const ISSUER = "did:key:z6MkIssuer";
const RENEWER = "did:key:z6MkRenewer";
const NODE = "did:key:z6MkNode";

interface SignedRequest { kind: "lease" | "invocation"; audienceDid: string; attenuation: unknown; notBefore: number; expiresAt: number }
interface Post { path: string; body: unknown; authorization: string; signed: SignedRequest }

function grant(cid: string, over: Partial<AccountDelegationRecord> = {}): AccountDelegationRecord {
  return {
    cid,
    direction: "granted",
    delegatorDid: ISSUER,
    delegateDid: "did:key:z6MkDelegate",
    resources: [{ resource: `${SPACE}/kv/notes/`, actions: ["tinycloud.kv/get"], caveats: [] }],
    parents: ["bafy-session"],
    issuedAt: new Date(NOW - DAY),
    notBefore: new Date(NOW - DAY),
    expiresAt: new Date(NOW + DAY),
    status: "active",
    ...over,
  };
}

/** A node that keeps one lease's state, like POST /delegation/renewal/state does. */
function rig(records: AccountDelegationRecord[]) {
  const clock = { now: NOW };
  const posts: Post[] = [];
  const lease = { state: "active" as "active" | "stopped", generation: 1, end: "2026-12-01T00:00:00Z" };
  const control: {
    delegate: (post: Post) => LeaseHttpResponse | undefined;
    conflictsLeft: number;
    status: (post: Post) => LeaseHttpResponse | undefined;
  } = { delegate: () => undefined, conflictsLeft: 0, status: () => undefined };
  const signed = new Map<string, SignedRequest>();
  let counter = 0;
  const host: DelegationLeaseHost = {
    now: () => clock.now,
    issuerDid: () => ISSUER,
    nodeIdentity: async () => ({ renewerDid: RENEWER, nodeDid: NODE }),
    signUcan: async (input) => {
      counter += 1;
      const token = `ucan-${counter}`;
      signed.set(token, input);
      return token;
    },
    listIssued: async () => records,
    grantStatus: async () => ({ effectiveExpiry: Math.floor((NOW + 2 * DAY) / 1000), renewals: 1 }),
    post: async (path, body, authorization) => {
      const post: Post = { path, body, authorization, signed: signed.get(authorization)! };
      posts.push(post);
      if (path === "/delegate") {
        return control.delegate(post) ?? { status: 200, body: { cid: "lease-cid", activated: [], skipped: [] } };
      }
      const override = control.status(post);
      if (override) return override;
      const ability = Object.keys((post.signed.attenuation as Record<string, Record<string, unknown>>)[`urn:cid:lease-cid`] ?? {})[0];
      if (ability === "tinycloud.delegation/status") return { status: 200, body: { version: 1, originalCid: "child", leaseCid: "lease-cid", ...lease } };
      const wanted = ability === "tinycloud.delegation/stop-renewal" ? "stopped" : "active";
      const expected = (post.body as { expectedGeneration?: number }).expectedGeneration;
      if (control.conflictsLeft > 0) {
        control.conflictsLeft -= 1;
        lease.generation += 1;
        return { status: 409, body: { code: "renewal_state_conflict" } };
      }
      if (expected !== lease.generation) return { status: 409, body: { code: "renewal_state_conflict" } };
      lease.state = wanted;
      lease.generation += 1;
      return { status: 200, body: { version: 1, originalCid: "child", leaseCid: "lease-cid", ...lease } };
    },
  };
  return { host, clock, posts, lease, control, records };
}

async function codeOf(promise: Promise<unknown>): Promise<DelegationRenewalError> {
  try {
    await promise;
  } catch (error) {
    if (error instanceof DelegationRenewalError) return error;
    throw error;
  }
  throw new Error("expected a DelegationRenewalError");
}

const UNTIL = new Date(NOW + 30 * DAY);

describe("lease", () => {
  test("signs exactly one renew ability on the grant for the node's renewer, with no proofs and a signed start, and remembers the lease CID", async () => {
    const r = rig([grant("child")]);
    const api = createDelegationLease(r.host, { store: new MemoryRenewalStateStore() });

    const result = await api.lease("child", { until: UNTIL });

    expect(result).toEqual({ grantCid: "child", leaseCid: "lease-cid", leaseEnd: UNTIL });
    expect(r.posts).toHaveLength(1);
    const post = r.posts[0]!;
    expect(post.path).toBe("/delegate");
    expect(post.body).toBeUndefined();
    expect(post.signed).toEqual({
      kind: "lease",
      audienceDid: RENEWER,
      attenuation: { "urn:cid:child": { "tinycloud.delegation/renew": [{}] } },
      notBefore: Math.floor(NOW / 1000) - 5,
      expiresAt: Math.floor(UNTIL.getTime() / 1000),
    });
    expect(await api.leases()).toEqual([{ grantCid: "child", leaseCid: "lease-cid", leaseEnd: UNTIL }]);
  });

  test("a duration works, and a lease longer than 31 days or ending in the past is refused before anything is signed", async () => {
    const r = rig([grant("child")]);
    const api = createDelegationLease(r.host);

    await api.lease("child", { until: "30d" });
    expect(r.posts[0]!.signed.expiresAt).toBe(Math.floor((NOW + 30 * DAY) / 1000));
    expect((await codeOf(api.lease("child", { until: new Date(NOW + 32 * DAY) }))).code).toBe("refused");
    expect((await codeOf(api.lease("child", { until: new Date(NOW - 1) }))).code).toBe("refused");
    expect(r.posts).toHaveLength(1);
  });

  test("refuses a grant this key did not issue, a revoked one and one that is not active, without signing", async () => {
    const r = rig([
      grant("revoked", { status: "revoked" }),
      grant("under-revoked", { status: "ancestor_revoked" }),
      grant("ended", { status: "expired", expiresAt: new Date(NOW - 1) }),
    ]);
    const api = createDelegationLease(r.host);

    expect((await codeOf(api.lease("nobody", { until: UNTIL }))).code).toBe("not-found");
    expect((await codeOf(api.lease("revoked", { until: UNTIL }))).code).toBe("revoked");
    expect((await codeOf(api.lease("under-revoked", { until: UNTIL }))).code).toBe("revoked");
    expect((await codeOf(api.lease("ended", { until: UNTIL }))).code).toBe("refused");
    expect(r.posts).toEqual([]);
  });

  test("a grant with no signed start is reported as needing a notBefore, not as a bare 401", async () => {
    const r = rig([grant("child")]);
    r.control.delegate = () => ({ status: 401, body: "renewal period has no valid signed anchor" });
    const error = await codeOf(createDelegationLease(r.host).lease("child", { until: UNTIL }));
    expect(error.code).toBe("refused");
    expect(error.message).toContain("notBefore");
  });

  test("node and network failures keep their meaning: unreachable is retryable, a refusal is not", async () => {
    const down = rig([grant("child")]);
    down.control.delegate = () => ({ status: 503, body: "" });
    expect((await codeOf(createDelegationLease(down.host).lease("child", { until: UNTIL }))).code).toBe("node-unreachable");

    const refused = rig([grant("child")]);
    refused.control.delegate = () => ({ status: 401, body: "renewal operation is not authorized" });
    const error = await codeOf(createDelegationLease(refused.host).lease("child", { until: UNTIL }));
    expect(error.code).toBe("refused");
    expect(error.retryable).toBe(false);
  });

  test("the node must name the lease it admitted", async () => {
    const r = rig([grant("child")]);
    r.control.delegate = () => ({ status: 200, body: { activated: [] } });
    expect((await codeOf(createDelegationLease(r.host).lease("child", { until: UNTIL }))).code).toBe("unexpected");
  });
});

describe("lease: secrets and decryption (renewal policy D7)", () => {
  const NET_A = `urn:tinycloud:encryption:${OWNER}:network-a`;
  const NET_B = `urn:tinycloud:encryption:${OWNER}:network-b`;
  const DECRYPT = "tinycloud.encryption/decrypt";
  const decryptGrant = (cid: string, network: string) =>
    grant(cid, { resources: [{ resource: network, actions: [DECRYPT], caveats: [] }] });
  const secretGrant = (cid: string) =>
    grant(cid, { resources: [{ resource: SECRETS, actions: ["tinycloud.kv/get"], caveats: [] }] });

  test("a secret or decrypt child is refused without the owner's derived approval, and nothing is signed", async () => {
    const r = rig([secretGrant("secret"), decryptGrant("decrypt", NET_A)]);
    const api = createDelegationLease(r.host);

    expect((await codeOf(api.lease("secret", { until: UNTIL }))).code).toBe("sensitive-needs-approval");
    expect((await codeOf(api.lease("decrypt", { until: UNTIL }))).code).toBe("sensitive-needs-approval");
    expect(r.posts).toEqual([]);
  });

  test("the lease path uses the derived rule: the same parent allows network A and refuses network B", async () => {
    const parent = { [NET_A]: { [DECRYPT]: [{}] } };
    const live = async () => (NOW + DAY) / 1000;
    const r = rig([decryptGrant("a", NET_A), decryptGrant("b", NET_B)]);
    r.host.sensitiveApproved = (record) =>
      derivedSensitiveApproval({ record, parentAttenuation: parent, leaseEffectiveEnd: live, leaseNotStopped: async () => true, now: NOW });
    const api = createDelegationLease(r.host);

    await api.lease("a", { until: UNTIL });
    expect((await codeOf(api.lease("b", { until: UNTIL }))).code).toBe("sensitive-needs-approval");
    expect(r.posts).toHaveLength(1);
  });

  test("an ordinary grant is not slowed by the secrets rule", async () => {
    const r = rig([grant("plain")]);
    r.host.sensitiveApproved = () => false;
    await createDelegationLease(r.host).lease("plain", { until: UNTIL });
    expect(r.posts).toHaveLength(1);
  });
});

describe("leaseStatus, stopRenewal, enableRenewal", () => {
  async function leased() {
    const r = rig([grant("child")]);
    const api = createDelegationLease(r.host);
    await api.lease("child", { until: UNTIL });
    r.posts.length = 0;
    return { r, api };
  }

  test("status is a one-minute invocation to the node on the lease, with no generation", async () => {
    const { r, api } = await leased();

    const status = await api.leaseStatus("child");

    expect(status).toMatchObject({ grantCid: "child", leaseCid: "lease-cid", state: "active", generation: 1, renewals: 1 });
    expect(status.nodeEffectiveEnd).toEqual(new Date(NOW + 2 * DAY));
    const post = r.posts[0]!;
    expect(post.path).toBe("/delegation/renewal/state");
    expect(post.body).toEqual({ version: 1, leaseCid: "lease-cid" });
    expect(post.signed.kind).toBe("invocation");
    expect(post.signed.audienceDid).toBe(NODE);
    expect(post.signed.attenuation).toEqual({ "urn:cid:lease-cid": { "tinycloud.delegation/status": [{}] } });
    expect(post.signed.expiresAt - post.signed.notBefore).toBe(60);
  });

  test("stop signs the generation it just read, in the invocation and the body, and enable undoes it", async () => {
    const { r, api } = await leased();

    const stopped = await api.stopRenewal("child");

    expect(stopped).toMatchObject({ state: "stopped", generation: 2 });
    const stop = r.posts.find((post) => JSON.stringify(post.signed.attenuation).includes("stop-renewal"))!;
    expect(stop.body).toEqual({ version: 1, leaseCid: "lease-cid", expectedGeneration: 1 });
    expect(stop.signed.attenuation).toEqual({ "urn:cid:lease-cid": { "tinycloud.delegation/stop-renewal": [{ expectedGeneration: 1 }] } });
    expect(stop.signed.audienceDid).toBe(NODE);

    const enabled = await api.enableRenewal("child");
    expect(enabled).toMatchObject({ state: "active", generation: 3 });
    const enable = r.posts.find((post) => JSON.stringify(post.signed.attenuation).includes("enable-renewal"))!;
    expect(enable.body).toEqual({ version: 1, leaseCid: "lease-cid", expectedGeneration: 2 });
  });

  test("stopping a stopped lease (or enabling an active one) changes nothing", async () => {
    const { r, api } = await leased();

    await api.stopRenewal("child");
    r.posts.length = 0;
    const again = await api.stopRenewal("child");

    expect(again.state).toBe("stopped");
    expect(r.posts.map((post) => JSON.stringify(post.signed.attenuation))).toEqual([
      JSON.stringify({ "urn:cid:lease-cid": { "tinycloud.delegation/status": [{}] } }),
    ]);
  });

  test("a conflict is read again and retried once; a second conflict is reported, never looped", async () => {
    const { r, api } = await leased();
    r.control.conflictsLeft = 1;
    expect((await api.stopRenewal("child")).state).toBe("stopped");

    const second = await leased();
    second.r.control.conflictsLeft = 2;
    const error = await codeOf(second.api.stopRenewal("child"));
    expect(error.code).toBe("unexpected");
    expect(error.retryable).toBe(true);
    expect(second.r.posts.filter((post) => JSON.stringify(post.signed.attenuation).includes("stop-renewal"))).toHaveLength(2);
  });

  test("only the signer of a lease can control it: a lease this key does not hold is not-found, the node's 403 is a refusal", async () => {
    const { r, api } = await leased();
    expect((await codeOf(api.stopRenewal("other"))).code).toBe("not-found");
    expect((await codeOf(api.leaseStatus("other"))).code).toBe("not-found");

    r.control.status = () => ({ status: 403, body: { code: "unauthorized_control" } });
    const error = await codeOf(api.leaseStatus("child"));
    expect(error.code).toBe("refused");
    expect(error.message).toContain("signed");
  });

  test("a lease the node says is revoked or expired is reported, not retried", async () => {
    const { r, api } = await leased();
    r.control.status = () => ({ status: 409, body: { code: "lease_revoked" } });
    expect((await codeOf(api.leaseStatus("child"))).code).toBe("revoked");
    r.control.status = () => ({ status: 409, body: { code: "lease_expired" } });
    expect((await codeOf(api.leaseStatus("child"))).code).toBe("refused");
  });

  test("the effective end shown is the node's, and a failed read of it does not hide the lease state", async () => {
    const { r, api } = await leased();
    r.host.grantStatus = async () => { throw new Error("status unavailable"); };
    const status = await api.leaseStatus("child");
    expect(status.state).toBe("active");
    expect(status.nodeEffectiveEnd).toBeUndefined();
  });
});

describe("an unreachable node", () => {
  test("is node-unreachable (retryable) for a lease and for a control call, not a raw network error", async () => {
    const r = rig([grant("child")]);
    const api = createDelegationLease(r.host);
    await api.lease("child", { until: UNTIL });
    r.host.nodeIdentity = async () => { throw new TypeError("fetch failed"); };

    const control = await codeOf(api.leaseStatus("child"));
    expect(control.code).toBe("node-unreachable");
    expect(control.retryable).toBe(true);
    expect((await codeOf(createDelegationLease(r.host).lease("child", { until: UNTIL }))).code).toBe("node-unreachable");
  });
});
