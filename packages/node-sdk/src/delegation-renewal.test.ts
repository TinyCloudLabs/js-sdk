import { describe, expect, test } from "bun:test";
import type { AccountDelegationRecord, PermissionEntry } from "@tinycloud/sdk-core";
import type { PortableDelegation } from "./delegation";
import {
  DelegationRenewalError,
  MemoryRenewalStateStore,
  createDelegationRenewal,
  derivedSensitiveApproval,
  type DelegationRenewalHost,
  type RenewalRecord,
  type RenewalStateStore,
} from "./delegation-renewal";

const DAY = 86_400_000;
const NOW = Date.UTC(2026, 10, 16, 12, 0, 0);
const SPACE = "tinycloud:pkh:eip155:1:0x71C7656EC7ab88b098defB751B7401B5f6d8976F:applications";
const NOTES = `${SPACE}/kv/notes/`;
const DELEGATE = "did:key:z6MkDelegate";
const ISSUER = "did:key:z6MkIssuer";

type Resources = AccountDelegationRecord["resources"];

function record(cid: string, over: Partial<AccountDelegationRecord> & { endsInMs?: number; lifetimeMs?: number } = {}): AccountDelegationRecord {
  const lifetime = over.lifetimeMs ?? 30 * DAY;
  const endsAt = NOW + (over.endsInMs ?? 2 * DAY);
  const { endsInMs: _e, lifetimeMs: _l, ...rest } = over;
  return {
    cid,
    direction: "granted",
    delegatorDid: ISSUER,
    delegateDid: DELEGATE,
    resources: [{ resource: NOTES, actions: ["tinycloud.kv/get", "tinycloud.kv/put"], caveats: [] }],
    parents: ["bafy-session"],
    issuedAt: new Date(endsAt - lifetime),
    notBefore: null,
    expiresAt: new Date(endsAt),
    status: "active",
    ...rest,
  };
}

interface Rig {
  host: DelegationRenewalHost;
  clock: { now: number };
  records: AccountDelegationRecord[];
  issued: Array<{ did: string; permissions: PermissionEntry[]; expiry: number; disableSubDelegation: boolean }>;
  revoked: string[];
  lists: { count: number };
  control: {
    parent: { expiresAt: Date | null } | undefined;
    allowsSub: boolean | undefined;
    listError: unknown;
    issueError: unknown;
    revokeError: unknown;
    /** Rewrites what the node lists for a successor, to simulate a mismatch. */
    mutate?: (successor: AccountDelegationRecord) => AccountDelegationRecord;
    /** Runs inside issue, before the successor exists. */
    beforeActivate?: () => Promise<void> | void;
    /** Runs on every listing, with its 1-based number, before it is returned. */
    onList?: (n: number) => void;
  };
}

function rig(initial: AccountDelegationRecord[]): Rig {
  const clock = { now: NOW };
  const records = [...initial];
  const issued: Rig["issued"] = [];
  const revoked: string[] = [];
  const lists = { count: 0 };
  const control: Rig["control"] = {
    parent: { expiresAt: new Date(NOW + 400 * DAY) },
    allowsSub: true,
    listError: undefined,
    issueError: undefined,
    revokeError: undefined,
  };
  const host: DelegationRenewalHost = {
    issuerDid: () => ISSUER,
    now: () => clock.now,
    parent: () => control.parent,
    listIssued: async () => {
      if (control.listError !== undefined) throw control.listError;
      lists.count += 1;
      control.onList?.(lists.count);
      return records.map((item) => ({ ...item }));
    },
    allowsSubDelegation: async () => control.allowsSub,
    issue: async (did, permissions, options) => {
      if (control.issueError !== undefined) throw control.issueError;
      issued.push({ did, permissions, expiry: options.expiry, disableSubDelegation: options.disableSubDelegation });
      const parentEnd = control.parent?.expiresAt;
      const expiry = new Date(Math.min(clock.now + options.expiry, parentEnd ? Math.floor(parentEnd.getTime() / 1000) * 1000 : Infinity));
      const cid = `bafy-successor-${issued.length}`;
      const prepared = { cid, expiry, delegateDID: did } as unknown as PortableDelegation;
      await options.onPrepared(prepared);
      await control.beforeActivate?.();
      const resources: Resources = permissions.map((entry) => ({
        resource: `${entry.space}/${entry.service.replace(/^tinycloud\./, "")}/${entry.path}`,
        actions: [...entry.actions],
        caveats: [],
      }));
      const listed = record(cid, { resources, endsInMs: expiry.getTime() - NOW, lifetimeMs: expiry.getTime() - clock.now, delegateDid: did });
      records.push(control.mutate ? control.mutate(listed) : listed);
      return prepared;
    },
    revoke: async (cid) => {
      if (control.revokeError !== undefined) throw control.revokeError;
      revoked.push(cid);
      const found = records.find((item) => item.cid === cid);
      if (found) found.status = "revoked";
    },
  };
  return { host, clock, records, issued, revoked, lists, control };
}

function engine(r: Rig, store: RenewalStateStore = new MemoryRenewalStateStore()) {
  return { api: createDelegationRenewal(r.host, { store, random: () => 0.5, timers: { setTimeout: () => ({}), clearTimeout: () => undefined } }), store };
}

const keyOf = (cid: string) => `${ISSUER}|${cid}`;

async function codeOf(promise: Promise<unknown>): Promise<DelegationRenewalError> {
  try {
    await promise;
  } catch (error) {
    expect(error).toBeInstanceOf(DelegationRenewalError);
    return error as DelegationRenewalError;
  }
  throw new Error("expected a DelegationRenewalError");
}

describe("renew", () => {
  test("signs a new grant for the same delegate with the same authority, and leaves the old one valid until it expires", async () => {
    const r = rig([record("old")]);
    const { api } = engine(r);

    const result = await api.renew("old");

    expect(result.outcome).toBe("renewed");
    expect(result.supersedes).toBe("old");
    expect(r.issued).toHaveLength(1);
    expect(r.issued[0]!.did).toBe(DELEGATE);
    expect(r.issued[0]!.permissions).toEqual([
      { service: "tinycloud.kv", space: SPACE, path: "notes/", actions: ["tinycloud.kv/get", "tinycloud.kv/put"] },
    ]);
    expect(r.issued[0]!.expiry).toBe(30 * DAY);
    expect(result.expiresAt.getTime()).toBe(NOW + 30 * DAY);
    expect(r.issued[0]!.disableSubDelegation).toBe(false);
    expect(r.revoked).toEqual([]);
    expect(r.records.find((item) => item.cid === "old")?.status).toBe("active");
    expect(result.previousRevoked).toBe(false);
  });

  test("an explicit expiry sets the new lifetime", async () => {
    const r = rig([record("old")]);
    const { api } = engine(r);
    await api.renew({ cid: "old" }, { expiry: "7d" });
    expect(r.issued[0]!.expiry).toBe(7 * DAY);
  });

  test("records the attempt before signing and the prepared successor before activation", async () => {
    const r = rig([record("old")]);
    const { api, store } = engine(r);
    const seen: Array<RenewalRecord | undefined> = [];
    r.control.beforeActivate = async () => { seen.push(await store.read(keyOf("old"))); };

    await api.renew("old");

    expect(seen[0]?.attempt?.id).toBeString();
    expect(seen[0]?.successor?.cid).toBe("bafy-successor-1");
    expect(seen[0]?.successor?.activatedAt).toBeUndefined();
    const done = await store.read(keyOf("old"));
    expect(done?.attempt).toBeUndefined();
    expect(done?.successor?.verified).toBe(true);
  });

  test("the state holds CIDs, times, codes and intent only: no grant, no scope, no message", async () => {
    const r = rig([record("old")]);
    r.control.allowsSub = undefined;
    const { api, store } = engine(r);
    await api.renew("old");

    for (const cid of ["old", "bafy-successor-1"]) {
      const text = JSON.stringify(await store.read(keyOf(cid)));
      expect(text).not.toContain("grant");
      expect(text).not.toContain("kv/get");
      expect(text).not.toContain(NOTES);
      expect(text).not.toContain(DELEGATE);
    }
    const failed = await store.read(keyOf("old"));
    expect(failed?.lastError).toBeUndefined(); // direct renew() does not record schedule failures
    const schedule = api.scheduleRenewal({ before: "3d", every: "5m" });
    const refused = rig([record("c", { endsInMs: 1 * DAY, resources: [{ resource: NOTES, actions: ["tinycloud.kv/get"], caveats: [{ a: 1 }] }] })]);
    const other = engine(refused);
    await other.api.markRenewable("c");
    const second = other.api.scheduleRenewal({ before: "3d", every: "5m" });
    await second.runOnce();
    expect(Object.keys((await other.store.read(keyOf("c")))!.lastError!).sort()).toEqual(["at", "code"]);
    await schedule.stop();
    await second.stop();
  });

  test("when the record cannot be written the successor is not activated", async () => {
    const r = rig([record("old")]);
    const inner = new MemoryRenewalStateStore();
    let writes = 0;
    const store: RenewalStateStore = {
      read: (key) => inner.read(key),
      withLock: (key, fn) => inner.withLock(key, fn),
      write: async (key, value) => {
        writes += 1;
        if (writes === 2) throw new Error("disk full");
        await inner.write(key, value);
      },
    };
    const { api } = engine(r, store);

    const error = await codeOf(api.renew("old"));

    expect(error.code).toBe("unexpected");
    expect(r.records.filter((item) => item.cid.startsWith("bafy-successor"))).toHaveLength(0);
  });

  test("remembers the renewal in the store it is given and a second engine over it adopts without signing again", async () => {
    const r = rig([record("one", { endsInMs: 1 * DAY })]);
    const mine = new MemoryRenewalStateStore();
    await engine(r).api.renew("one", { store: mine });

    expect((await mine.read(keyOf("one")))?.successor?.cid).toBe("bafy-successor-1");
    const later = await engine(r).api.renew("one", { store: mine });
    expect(later.outcome).toBe("adopted-existing");
    expect(later.successorCid).toBe("bafy-successor-1");
    expect(r.issued).toHaveLength(1);
  });

  test("a second call adopts the successor it already handed over; the hand-over is the first result", async () => {
    const r = rig([record("old")]);
    const { api } = engine(r);
    const first = await api.renew("old");
    const again = await api.renew("old");
    expect(first.grant?.cid).toBe("bafy-successor-1");
    expect(again.outcome).toBe("adopted-existing");
    expect(again.grant).toBeUndefined();
    expect(r.issued).toHaveLength(1);
  });

  test("adopts a verified successor a crashed run activated without recording it", async () => {
    const r = rig([record("old"), record("sibling", { endsInMs: 30 * DAY, issuedAt: new Date(NOW - 1000) })]);
    const { api } = engine(r);

    const result = await api.renew("old");

    expect(r.issued).toHaveLength(0);
    expect(result.outcome).toBe("adopted-existing");
    expect(result.successorCid).toBe("sibling");
    expect(result.grant).toBeUndefined();
  });

  test("does not adopt a lookalike: different authority, delegate or issuer; the issuer case is reported by code only", async () => {
    const r = rig([
      record("old"),
      record("narrower", { endsInMs: 30 * DAY, resources: [{ resource: NOTES, actions: ["tinycloud.kv/get"], caveats: [] }] }),
      record("other-holder", { endsInMs: 30 * DAY, delegateDid: "did:key:z6MkSomeoneElse" }),
      record("forged", { endsInMs: 30 * DAY, delegatorDid: "did:key:z6MkAnotherIssuer" }),
    ]);
    const { api } = engine(r);
    const ignored: Array<{ cid: string; reason: string }> = [];

    const result = await api.renew("old", { onIgnored: (info) => { ignored.push(info); } });

    expect(result.outcome).toBe("renewed");
    expect(r.issued).toHaveLength(1);
    expect(ignored).toEqual([{ cid: "forged", reason: "issuer-mismatch" }]);
  });

  test("a grant is renewed again when the existing successor ends well before the requested lifetime", async () => {
    const r = rig([record("old"), record("short", { endsInMs: 5 * DAY })]);
    const { api } = engine(r);
    const result = await api.renew("old", { expiry: "30d" });
    expect(result.outcome).toBe("renewed");
  });

  test("never outlives the issuing session: the lifetime is cut to the session's whole second", async () => {
    const r = rig([record("old")]);
    r.control.parent = { expiresAt: new Date(NOW + 10 * DAY + 987) };
    const { api } = engine(r);

    const result = await api.renew("old");

    expect(result.cappedByParent).toBe(true);
    expect(result.expiresAt.getTime()).toBe(NOW + 10 * DAY);
    expect(r.issued[0]!.expiry).toBe(10 * DAY);
  });

  test("a session that ends no later than the grant cannot renew it: parent-expiring, before anything is signed", async () => {
    const r = rig([record("old", { endsInMs: 2 * DAY })]);
    r.control.parent = { expiresAt: new Date(NOW + 2 * DAY) };
    const { api } = engine(r);

    const error = await codeOf(api.renew("old"));

    expect(error.code).toBe("parent-expiring");
    expect(error.retryable).toBe(true);
    expect(error.nextStep).toContain("Sign in");
    expect(r.issued).toHaveLength(0);
  });

  test("an expiry that would not extend the grant is refused", async () => {
    const r = rig([record("old", { endsInMs: 10 * DAY })]);
    const { api } = engine(r);
    const error = await codeOf(api.renew("old", { expiry: "1d" }));
    expect(error.code).toBe("refused");
    expect(r.issued).toHaveLength(0);
  });

  test("refuses authority it cannot reproduce exactly: caveats and encryption", async () => {
    const caveated = rig([record("c", { resources: [{ resource: NOTES, actions: ["tinycloud.kv/get"], caveats: [{ maxSize: 1 }] }] })]);
    expect((await codeOf(engine(caveated).api.renew("c"))).code).toBe("refused");
    expect(caveated.issued).toHaveLength(0);

    const secret = rig([record("s", { resources: [{ resource: "urn:tinycloud:encryption:did:pkh:eip155:1:0x71C7656EC7ab88b098defB751B7401B5f6d8976F:default", actions: ["tinycloud.encryption/decrypt"], caveats: [] }] })]);
    expect((await codeOf(engine(secret).api.renew("s"))).code).toBe("sensitive-needs-approval");
    expect(secret.issued).toHaveLength(0);
  });

  const TERMINAL = { "xyz.tinycloud.policy/delegationMode": "terminal" };
  const b64 = (value: unknown) => Buffer.from(JSON.stringify(value)).toString("base64url");
  /** A compact UCAN shaped like the SDK's, signature not checked here (the node verified it at activation). */
  const ucan = (payload: Record<string, unknown>) => `${b64({ alg: "EdDSA", typ: "JWT" })}.${b64(payload)}.c2ln`;
  const held = (cid: string, payload: Record<string, unknown>) => ({ cid, delegationHeader: { Authorization: `Bearer ${ucan({ iss: ISSUER, aud: DELEGATE, ...payload })}` } });

  test("how the old grant was issued is copied exactly from its signed bytes, both ways", async () => {
    const terminal = rig([record("t")]);
    const first = await engine(terminal).api.renew(held("t", { fct: [TERMINAL] }));
    expect(terminal.issued[0]!.disableSubDelegation).toBe(true);
    expect(first.subDelegation).toEqual({ allowed: false, source: "signed-bytes" });

    const open = rig([record("o")]);
    const second = await engine(open).api.renew(held("o", { fct: [{ other: "fact" }] }));
    expect(open.issued[0]!.disableSubDelegation).toBe(false);
    expect(second.subDelegation).toEqual({ allowed: true, source: "signed-bytes" });

    const noFacts = rig([record("n")]);
    await engine(noFacts).api.renew(held("n", {}));
    expect(noFacts.issued[0]!.disableSubDelegation).toBe(false);
  });

  test("the bytes win over what the node says, and they must be this grant's: a different audience or issuer is not used", async () => {
    const r = rig([record("t")]);
    r.control.allowsSub = true;
    await engine(r).api.renew(held("t", { fct: [TERMINAL] }));
    expect(r.issued[0]!.disableSubDelegation).toBe(true);

    const foreign = rig([record("f")]);
    foreign.control.allowsSub = undefined;
    const result = await engine(foreign).api.renew({ cid: "f", delegationHeader: { Authorization: ucan({ iss: ISSUER, aud: "did:key:z6MkSomeoneElse", fct: [] }) } });
    expect(foreign.issued[0]!.disableSubDelegation).toBe(true);
    expect(result.subDelegation?.source).toBe("assumed-terminal");
  });

  test("unreadable: the renewed grant is TERMINAL, the first renewal says so and how to allow it, and later ones stay quiet", async () => {
    for (const authorization of [undefined, "", "not-a-token", "a.b.c", ucan({ fct: "not-an-array" }).replace(/\.[^.]+$/, "")]) {
      const r = rig([record("old", { endsInMs: 1 * DAY })]);
      r.control.allowsSub = undefined;
      const { api } = engine(r);
      const first = await api.renew(authorization === undefined ? "old" : { cid: "old", delegationHeader: { Authorization: authorization } });
      expect(r.issued[0]!.disableSubDelegation).toBe(true);
      expect(first.subDelegation?.allowed).toBe(false);
      expect(first.subDelegation?.source).toBe("assumed-terminal");
      expect(first.subDelegation?.note).toContain("cannot pass it on");
      expect(first.subDelegation?.note).toContain("allowSubDelegation: true");
    }

    const r = rig([record("old", { endsInMs: 1 * DAY })]);
    r.control.allowsSub = undefined;
    const { api } = engine(r);
    const one = await api.renew("old");
    r.records.find((item) => item.cid === one.successorCid)!.expiresAt = new Date(NOW + 1 * DAY);
    const two = await api.renew(one.successorCid, { expiry: "30d" });
    expect(r.issued[1]!.disableSubDelegation).toBe(true);
    expect(two.subDelegation).toEqual({ allowed: false, source: "assumed-terminal" });
  });

  test("allowSubDelegation lets an unreadable grant be passed on, and is remembered; it never widens one known to be terminal", async () => {
    const unreadable = rig([record("old", { endsInMs: 1 * DAY })]);
    unreadable.control.allowsSub = undefined;
    const { api } = engine(unreadable);
    const one = await api.renew("old", { allowSubDelegation: true });
    expect(unreadable.issued[0]!.disableSubDelegation).toBe(false);
    expect(one.subDelegation).toEqual({ allowed: true, source: "chosen" });
    unreadable.records.find((item) => item.cid === one.successorCid)!.expiresAt = new Date(NOW + 1 * DAY);
    const two = await api.renew(one.successorCid, { expiry: "30d" });
    expect(unreadable.issued[1]!.disableSubDelegation).toBe(false);
    expect(two.subDelegation?.source).toBe("remembered");

    for (const known of [
      (() => { const r = rig([record("t")]); r.control.allowsSub = false; return { r, target: "t" as unknown as Parameters<typeof api.renew>[0] }; })(),
      (() => { const r = rig([record("t")]); return { r, target: held("t", { fct: [TERMINAL] }) as Parameters<typeof api.renew>[0] }; })(),
    ]) {
      const error = await codeOf(engine(known.r).api.renew(known.target, { allowSubDelegation: true }));
      expect(error.code).toBe("refused");
      expect(error.message).toContain("cannot widen");
      expect(known.r.issued).toHaveLength(0);
    }

    const narrower = rig([record("o")]);
    const result = await engine(narrower).api.renew(held("o", {}), { allowSubDelegation: false });
    expect(narrower.issued[0]!.disableSubDelegation).toBe(true);
    expect(result.subDelegation?.source).toBe("chosen");
  });

  test("the node's answer is used when there are no bytes, and the old option names still work; contradicting ones are an error", async () => {
    const terminal = rig([record("t")]);
    terminal.control.allowsSub = false;
    const first = await engine(terminal).api.renew("t");
    expect(terminal.issued[0]!.disableSubDelegation).toBe(true);
    expect(first.subDelegation).toEqual({ allowed: false, source: "node" });

    const unknown = rig([record("u")]);
    unknown.control.allowsSub = undefined;
    await engine(unknown).api.renew("u", { disableSubDelegation: false });
    expect(unknown.issued[0]!.disableSubDelegation).toBe(false);

    const r = rig([record("c")]);
    await expect(engine(r).api.renew("c", { allowSubDelegation: true, disableSubDelegation: true })).rejects.toThrow("contradict");
  });

  test("a schedule carries the choice for grants it has never renewed", async () => {
    const fresh = rig([record("other", { endsInMs: 1 * DAY })]);
    fresh.control.allowsSub = undefined;
    const { api } = engine(fresh);
    await api.markRenewable("other");
    const schedule = api.scheduleRenewal({ before: "3d", every: "5m", allowSubDelegation: true });
    expect((await schedule.runOnce()).renewed).toHaveLength(1);
    expect(fresh.issued[0]!.disableSubDelegation).toBe(false);
    await schedule.stop();

    const quiet = rig([record("other", { endsInMs: 1 * DAY })]);
    quiet.control.allowsSub = undefined;
    const second = engine(quiet);
    await second.api.markRenewable("other");
    const unattended = second.api.scheduleRenewal({ before: "3d", every: "5m" });
    await unattended.runOnce();
    expect(quiet.issued[0]!.disableSubDelegation).toBe(true);
    await unattended.stop();
  });

  test("names why it cannot renew: no session, an unknown id, a revoked grant", async () => {
    const none = rig([record("old")]);
    none.control.parent = undefined;
    expect((await codeOf(engine(none).api.renew("old"))).code).toBe("signer-required");

    const missing = rig([]);
    const notFound = await codeOf(engine(missing).api.renew("nope"));
    expect(notFound.code).toBe("not-found");
    expect(notFound.retryable).toBe(false);

    const revoked = rig([record("old", { status: "revoked" })]);
    const gone = await codeOf(engine(revoked).api.renew("old"));
    expect(gone.code).toBe("revoked");
    expect(revoked.issued).toHaveLength(0);
  });

  test("never brings back what was withdrawn: a revoked grant, or one under a revoked ancestor, is refused and unmarked", async () => {
    for (const status of ["revoked", "ancestor_revoked"] as const) {
      const r = rig([record("old", { endsInMs: 1 * DAY })]);
      const { api, store } = engine(r);
      await api.markRenewable("old");
      r.records[0]!.status = status;

      const error = await codeOf(api.renew("old"));

      expect(error.code).toBe("revoked");
      expect(r.issued).toHaveLength(0);
      expect((await store.read(keyOf("old")))?.renewable).toBeUndefined();
    }
  });

  test("reads the grant's status right before signing: a revocation between the schedule's look and the signing wins", async () => {
    const r = rig([record("old", { endsInMs: 1 * DAY })]);
    const { api, store } = engine(r);
    await api.markRenewable("old");
    // markRenewable listed once; renewAll lists once to find what is due; the owner revokes before the renewal's own, fresh listing.
    r.control.onList = (n) => { if (n === 3) r.records[0]!.status = "revoked"; };

    const result = await api.renewAll({ within: "3d" });

    expect(result.renewed).toEqual([]);
    expect(result.failed.map((failure) => failure.error.code)).toEqual(["revoked"]);
    expect(r.issued).toHaveLength(0);
    expect((await store.read(keyOf("old")))?.renewable).toBeUndefined();
  });

  test("maps what the host throws onto stable codes without copying its message", async () => {
    const down = rig([record("old")]);
    down.control.issueError = Object.assign(new Error("secret-token-in-url"), { status: 503 });
    const unreachable = await codeOf(engine(down).api.renew("old"));
    expect(unreachable.code).toBe("node-unreachable");
    expect(unreachable.message).not.toContain("secret-token");

    const refused = rig([record("old")]);
    refused.control.issueError = Object.assign(new Error("nope"), { status: 403 });
    expect((await codeOf(engine(refused).api.renew("old"))).code).toBe("refused");

    const odd = rig([record("old")]);
    odd.control.issueError = new Error("details that may carry a payload");
    const unexpected = await codeOf(engine(odd).api.renew("old"));
    expect(unexpected.code).toBe("unexpected");
    expect(unexpected.message).not.toContain("payload");
  });

  test("a successor that does not match the old authority, delegate or issuer is revoked and never returned", async () => {
    for (const mutate of [
      (successor: AccountDelegationRecord) => ({ ...successor, resources: [{ ...successor.resources[0]!, actions: [...successor.resources[0]!.actions, "tinycloud.kv/del"] }] }),
      (successor: AccountDelegationRecord) => ({ ...successor, delegateDid: "did:key:z6MkSomeoneElse" }),
      (successor: AccountDelegationRecord) => ({ ...successor, delegatorDid: "did:key:z6MkAnotherIssuer" }),
    ]) {
      const r = rig([record("old")]);
      r.control.mutate = mutate;
      const { api, store } = engine(r);

      const error = await codeOf(api.renew("old"));

      expect(error.code).toBe("refused");
      expect(r.revoked).toEqual(["bafy-successor-1"]);
      expect((await store.read(keyOf("old")))?.successor).toBeUndefined();
    }
  });

  test("revokePrevious revokes the old grant once the successor is recorded; a refusal does not fail the renewal", async () => {
    const r = rig([record("old")]);
    const { api, store } = engine(r);
    const result = await api.renew("old", { revokePrevious: true });
    expect(result.previousRevoked).toBe(true);
    expect(r.revoked).toEqual(["old"]);
    expect((await store.read(keyOf("old")))?.previousRevokedAt).toBeString();

    const refusing = rig([record("old")]);
    refusing.control.revokeError = new Error("refused");
    const kept = await engine(refusing).api.renew("old", { revokePrevious: true });
    expect(kept.outcome).toBe("renewed");
    expect(kept.previousRevoked).toBe(false);
  });

  test("onRenewed receives the new grant before it counts as handed over; a rejection keeps it in memory for the next try", async () => {
    const r = rig([record("old")]);
    const { api, store } = engine(r);
    let calls = 0;
    const onRenewed = (result: { successorCid: string; grant?: PortableDelegation }) => {
      calls += 1;
      expect(result.grant?.cid).toBe("bafy-successor-1");
      if (calls === 1) throw new Error("backend down");
    };

    expect((await codeOf(api.renew("old", { onRenewed }))).code).toBe("unexpected");
    expect((await store.read(keyOf("old")))?.successor?.deliveredAt).toBeUndefined();

    const retried = await api.renew("old", { onRenewed });
    expect(retried.outcome).toBe("adopted-existing");
    expect(r.issued).toHaveLength(1);
    expect(calls).toBe(2);
    expect((await store.read(keyOf("old")))?.successor?.deliveredAt).toBeString();
  });

  test("a new grant that was never handed over and survives only on the node is withdrawn and replaced, not recovered from disk", async () => {
    const r = rig([record("old")]);
    const store = new MemoryRenewalStateStore();
    await codeOf(engine(r, store).api.renew("old", { onRenewed: () => { throw new Error("down"); } }));

    // A new process: the in-memory copy is gone; the state holds no bytes.
    const delivered: string[] = [];
    const next = await engine(r, store).api.renew("old", { onRenewed: (result) => { delivered.push(result.grant!.cid); } });

    expect(r.revoked).toContain("bafy-successor-1");
    expect(next.outcome).toBe("renewed");
    expect(next.successorCid).toBe("bafy-successor-2");
    expect(delivered).toEqual(["bafy-successor-2"]);
  });
});

describe("marking grants renewable", () => {
  test("a mark carries a date (default 30 days) and an optional renewal count, and can be taken back", async () => {
    const r = rig([record("a")]);
    const { api, store } = engine(r);

    const mark = await api.markRenewable("a");
    expect(mark.until.getTime()).toBe(NOW + 30 * DAY);
    expect(mark.remaining).toBeUndefined();
    const counted = await api.markRenewable({ cid: "a" }, { until: "7d", maxRenewals: 2 });
    expect(counted.until.getTime()).toBe(NOW + 7 * DAY);
    expect(counted.remaining).toBe(2);
    expect((await store.read(keyOf("a")))?.renewable).toEqual({ until: new Date(NOW + 7 * DAY).toISOString(), remaining: 2 });

    await api.stopRenewing("a");
    expect((await store.read(keyOf("a")))?.renewable).toBeUndefined();
    await api.stopRenewing("a");
  });

  test("refuses to mark what cannot be renewed, and bad arguments", async () => {
    const r = rig([
      record("revoked", { status: "revoked" }),
      record("secret", { resources: [{ resource: `${SPACE.replace(":applications", ":secrets")}/kv/vault/`, actions: ["tinycloud.kv/get"], caveats: [] }] }),
    ]);
    const { api } = engine(r);
    expect((await codeOf(api.markRenewable("revoked"))).code).toBe("revoked");
    expect((await codeOf(api.markRenewable("secret"))).code).toBe("sensitive-needs-approval");
    expect((await codeOf(api.markRenewable("nope"))).code).toBe("not-found");
    await expect(api.markRenewable("revoked", { maxRenewals: 0 })).rejects.toThrow("maxRenewals");
    await expect(api.markRenewable("revoked", { until: new Date(NOW - 1000) })).rejects.toThrow("past");
  });

  test("the mark passes to each successor with one renewal fewer and ends at zero", async () => {
    const r = rig([record("a", { endsInMs: 1 * DAY })]);
    const { api, store } = engine(r);
    await api.markRenewable("a", { maxRenewals: 2, until: "60d" });

    const one = await api.renew("a");
    expect((await store.read(keyOf(one.successorCid)))?.renewable?.remaining).toBe(1);
    r.records.find((item) => item.cid === one.successorCid)!.expiresAt = new Date(NOW + 1 * DAY);
    const two = await api.renew(one.successorCid, { expiry: "30d" });
    expect((await store.read(keyOf(two.successorCid)))?.renewable).toBeUndefined();
  });

  test("a date-only mark passes to the successor unchanged", async () => {
    const r = rig([record("a", { endsInMs: 1 * DAY })]);
    const { api, store } = engine(r);
    const mark = await api.markRenewable("a", { until: "20d" });
    const one = await api.renew("a");
    expect((await store.read(keyOf(one.successorCid)))?.renewable).toEqual({ until: mark.until.toISOString() });
  });

  test("a hand-made renewal of an unmarked grant leaves no mark behind", async () => {
    const r = rig([record("a")]);
    const { api, store } = engine(r);
    const one = await api.renew("a");
    expect((await store.read(keyOf(one.successorCid)))?.renewable).toBeUndefined();
  });
});

describe("renewAll", () => {
  test("renews the marked active grants ending inside the window and says why it skipped the others", async () => {
    const r = rig([
      record("due", { endsInMs: 1 * DAY }),
      record("later", { endsInMs: 20 * DAY }),
      record("expired", { endsInMs: -1 * DAY, status: "expired" }),
      record("filtered", { endsInMs: 1 * DAY, delegateDid: "did:key:z6MkOther" }),
      record("unmarked", { endsInMs: 1 * DAY, resources: [{ resource: `${SPACE}/kv/other/`, actions: ["tinycloud.kv/get"], caveats: [] }] }),
    ]);
    const { api } = engine(r);
    await api.markRenewable("due");
    await api.markRenewable("later");

    const result = await api.renewAll({ within: "3d", filter: (item) => item.delegateDid === DELEGATE });

    expect(result.renewed.map((item) => item.supersedes)).toEqual(["due"]);
    expect(result.failed).toEqual([]);
    expect(result.skipped).toEqual(expect.arrayContaining([
      { cid: "later", reason: "not-due" },
      { cid: "expired", reason: "inactive" },
      { cid: "filtered", reason: "filtered" },
      { cid: "unmarked", reason: "not-marked" },
    ]));
  });

  test("never every issued grant: with no mark, nothing is renewed", async () => {
    const r = rig([record("a", { endsInMs: 1 * DAY })]);
    const result = await engine(r).api.renewAll();
    expect(result.renewed).toEqual([]);
    expect(result.skipped).toEqual([{ cid: "a", reason: "not-marked" }]);
    expect(r.issued).toHaveLength(0);
  });

  test("a mark past its date or out of renewals no longer renews", async () => {
    const r = rig([record("a", { endsInMs: 1 * DAY })]);
    const { api } = engine(r);
    await api.markRenewable("a", { until: "2d" });
    r.clock.now += 3 * DAY;
    r.records[0]!.expiresAt = new Date(r.clock.now + 1 * DAY);
    expect((await api.renewAll()).skipped).toEqual([{ cid: "a", reason: "not-marked" }]);
  });

  test("one failing grant does not stop the others", async () => {
    const r = rig([
      record("caveated", { endsInMs: 1 * DAY, resources: [{ resource: NOTES, actions: ["tinycloud.kv/get"], caveats: [{ a: 1 }] }] }),
      record("fine", { endsInMs: 1 * DAY, resources: [{ resource: `${SPACE}/kv/fine/`, actions: ["tinycloud.kv/get"], caveats: [] }] }),
    ]);
    const { api } = engine(r);
    await api.markRenewable("caveated");
    await api.markRenewable("fine");
    const result = await api.renewAll();
    expect(result.renewed.map((item) => item.supersedes)).toEqual(["fine"]);
    expect(result.failed.map((item) => [item.cid, item.error.code])).toEqual([["caveated", "refused"]]);
  });

  const SECRETS = "tinycloud:pkh:eip155:1:0x71C7656EC7ab88b098defB751B7401B5f6d8976F:secrets/kv/vault/";
  const secretGrant = (cid: string, over: Parameters<typeof record>[1] = {}) =>
    record(cid, { endsInMs: 1 * DAY, resources: [{ resource: SECRETS, actions: ["tinycloud.kv/get"], caveats: [] }], ...over });
  const decryptGrant = (cid: string) => record(cid, {
    endsInMs: 1 * DAY,
    resources: [{ resource: "urn:tinycloud:encryption:did:pkh:eip155:1:0x71C7656EC7ab88b098defB751B7401B5f6d8976F:default", actions: ["tinycloud.encryption/decrypt"], caveats: [] }],
  });

  test("a grant that reaches secrets or decryption is reported sensitive-needs-approval, never renewed: renew, markRenewable, renewAll and the schedule", async () => {
    const r = rig([secretGrant("secret"), decryptGrant("decrypt")]);
    const { api } = engine(r);

    for (const cid of ["secret", "decrypt"]) {
      const renewError = await codeOf(api.renew(cid));
      expect(renewError.code).toBe("sensitive-needs-approval");
      expect(renewError.retryable).toBe(false);
      expect(renewError.nextStep).toContain("owner");
      expect((await codeOf(api.markRenewable(cid))).code).toBe("sensitive-needs-approval");
    }
    const result = await api.renewAll();
    expect(result.skipped).toEqual([
      { cid: "secret", reason: "sensitive-needs-approval" },
      { cid: "decrypt", reason: "sensitive-needs-approval" },
    ]);
    expect(result.renewed).toEqual([]);
    const schedule = api.scheduleRenewal({ before: "3d", every: "5m" });
    const report = await schedule.runOnce();
    expect(report).toMatchObject({ checked: 0, sensitive: 2, renewed: [], failed: [] });
    await schedule.stop();
    expect(r.issued).toHaveLength(0);
  });

  test("a mark that should not exist on a secret grant (the state file is writable) is refused once, loudly, and cleared", async () => {
    const r = rig([secretGrant("secret")]);
    const { api, store } = engine(r);
    await store.write(keyOf("secret"), { v: 1, cid: "secret", failures: 0, renewable: { until: new Date(NOW + 30 * DAY).toISOString() } });
    const failures: string[] = [];
    const schedule = api.scheduleRenewal({ before: "3d", every: "5m", onFailure: ({ error }) => { failures.push(error.code); } });

    await schedule.runOnce();
    await schedule.runOnce();

    expect(failures).toEqual(["sensitive-needs-approval"]);
    expect(r.issued).toHaveLength(0);
    expect((await store.read(keyOf("secret")))?.renewable).toBeUndefined();
    await schedule.stop();
  });

  test("only the owner's recorded approval through the sensitive-access warning lets a sensitive grant be marked and renewed", async () => {
    const r = rig([secretGrant("secret")]);
    r.host.sensitiveApproved = (item) => item.cid === "secret";
    const { api } = engine(r);

    await api.markRenewable("secret");
    const result = await api.renewAll();
    expect(result.renewed.map((item) => item.supersedes)).toEqual(["secret"]);
    expect(r.issued).toHaveLength(1);

    const other = rig([secretGrant("other-secret")]);
    other.host.sensitiveApproved = () => false;
    expect((await codeOf(engine(other).api.markRenewable("other-secret"))).code).toBe("sensitive-needs-approval");
  });
});

describe("scheduleRenewal", () => {
  const SCHEDULE = { before: "3d", every: "5m", backoff: { baseMs: 1000, maxMs: 8000 } } as const;

  async function marked(r: Rig, cid = "due", store?: RenewalStateStore) {
    const e = engine(r, store);
    await e.api.markRenewable(cid);
    return e;
  }

  test("renews what is marked and due, hands the new grant over once, and does not redeliver or renew again", async () => {
    const r = rig([record("due", { endsInMs: 1 * DAY })]);
    const { api } = await marked(r);
    const delivered: string[] = [];
    const schedule = api.scheduleRenewal({ ...SCHEDULE, onRenewed: (result) => { delivered.push(result.successorCid); } });

    const first = await schedule.runOnce();
    const second = await schedule.runOnce();

    expect(first.renewed).toHaveLength(1);
    expect(second.renewed).toHaveLength(0);
    expect(r.issued).toHaveLength(1);
    expect(delivered).toEqual(["bafy-successor-1"]);
    expect(schedule.status().grants.find((item) => item.cid === "due")?.state).toBe("renewed");
    await schedule.stop();
  });

  test("grants the issuer never marked are left alone and counted", async () => {
    const r = rig([record("a", { endsInMs: 1 * DAY })]);
    const schedule = engine(r).api.scheduleRenewal(SCHEDULE);
    const report = await schedule.runOnce();
    expect(report.unmarked).toBe(1);
    expect(report.checked).toBe(0);
    expect(r.issued).toHaveLength(0);
    await schedule.stop();
  });

  test("a delivery that fails keeps the successor, retries delivery without signing again, and revokes nothing until delivered", async () => {
    const r = rig([record("due", { endsInMs: 1 * DAY })]);
    const { api } = await marked(r);
    let attempts = 0;
    const failures: DelegationRenewalError[] = [];
    const schedule = api.scheduleRenewal({
      ...SCHEDULE,
      revokePrevious: true,
      onRenewed: () => { attempts += 1; if (attempts === 1) throw new Error("backend down"); },
      onFailure: ({ error }) => { failures.push(error); },
    });

    const first = await schedule.runOnce();
    expect(first.failed).toHaveLength(1);
    expect(failures[0]?.retryable).toBe(true);
    expect(r.revoked).toEqual([]);

    r.clock.now += 10 * 60_000;
    const second = await schedule.runOnce();

    expect(r.issued).toHaveLength(1);
    expect(attempts).toBe(2);
    expect(second.adopted).toHaveLength(1);
    expect(r.revoked).toEqual(["due"]);
    await schedule.stop();
  });

  test("after a restart a grant that was made but never handed over is withdrawn and replaced, then handed over", async () => {
    const r = rig([record("due", { endsInMs: 1 * DAY })]);
    const store = new MemoryRenewalStateStore();
    const before = await marked(r, "due", store);
    const first = before.api.scheduleRenewal({ ...SCHEDULE, onRenewed: () => { throw new Error("down"); } });
    await first.runOnce();
    await first.stop();

    const delivered: string[] = [];
    const after = engine(r, store);
    const second = after.api.scheduleRenewal({ ...SCHEDULE, onRenewed: (result) => { delivered.push(result.successorCid); } });
    r.clock.now += 10 * 60_000;
    await second.runOnce();

    expect(r.revoked).toContain("bafy-successor-1");
    expect(delivered).toEqual(["bafy-successor-2"]);
    await second.stop();
  });

  test("backs off after a retryable failure and surfaces it", async () => {
    const r = rig([record("due", { endsInMs: 1 * DAY })]);
    r.control.issueError = Object.assign(new Error("x"), { status: 503 });
    const { api, store } = await marked(r);
    const failures: Array<{ code: string; retryAt?: Date }> = [];
    const schedule = api.scheduleRenewal({ ...SCHEDULE, onFailure: ({ error, retryAt }) => { failures.push({ code: error.code, ...(retryAt ? { retryAt } : {}) }); } });

    await schedule.runOnce();
    await schedule.runOnce();
    expect(r.issued).toHaveLength(0);
    expect(failures).toHaveLength(1);
    expect(failures[0]!.code).toBe("node-unreachable");
    expect(failures[0]!.retryAt!.getTime()).toBe(NOW + 1000);
    expect(schedule.status().grants[0]?.state).toBe("backoff");

    r.clock.now += 1500;
    await schedule.runOnce();
    expect(failures).toHaveLength(2);
    expect(failures[1]!.retryAt!.getTime()).toBe(NOW + 1500 + 2000);
    expect((await store.read(keyOf("due")))?.failures).toBe(2);

    r.control.issueError = undefined;
    r.clock.now += 3000;
    const done = await schedule.runOnce();
    expect(done.renewed).toHaveLength(1);
    expect((await store.read(keyOf("due")))?.failures).toBe(0);
    await schedule.stop();
  });

  test("stops retrying a grant that cannot change, until someone renews it by hand", async () => {
    const r = rig([record("due", { endsInMs: 1 * DAY, resources: [{ resource: NOTES, actions: ["tinycloud.kv/get"], caveats: [{ a: 1 }] }] })]);
    const { api } = await marked(r);
    const failures: string[] = [];
    const schedule = api.scheduleRenewal({ ...SCHEDULE, onFailure: ({ error }) => { failures.push(error.code); } });

    await schedule.runOnce();
    r.clock.now += 60 * 60_000;
    await schedule.runOnce();

    expect(failures).toEqual(["refused"]);
    expect(schedule.status().grants[0]?.state).toBe("latched");
    await schedule.stop();
  });

  test("a grant revoked while scheduled is unmarked and never renewed again", async () => {
    const r = rig([record("due", { endsInMs: 1 * DAY })]);
    const { api, store } = await marked(r);
    r.control.onList = (n) => { if (n === 3) r.records[0]!.status = "revoked"; };
    const failures: string[] = [];
    const schedule = api.scheduleRenewal({ ...SCHEDULE, onFailure: ({ error }) => { failures.push(error.code); } });

    await schedule.runOnce();
    await schedule.runOnce();

    expect(failures).toEqual(["revoked"]);
    expect(r.issued).toHaveLength(0);
    expect((await store.read(keyOf("due")))?.renewable).toBeUndefined();
    await schedule.stop();
  });

  test("announces once that a grant is at risk, with its CID, expiry and the last error code only", async () => {
    const r = rig([record("due", { endsInMs: 12 * 60 * 60_000 })]);
    r.control.issueError = Object.assign(new Error("x"), { status: 503 });
    const { api } = await marked(r);
    const atRisk: Array<Record<string, unknown>> = [];
    const schedule = api.scheduleRenewal({ ...SCHEDULE, onAtRisk: (info) => { atRisk.push({ ...info }); } });

    await schedule.runOnce();
    r.clock.now += 5000;
    await schedule.runOnce();

    expect(atRisk).toHaveLength(1);
    expect(Object.keys(atRisk[0]!).sort()).toEqual(["cid", "code", "expiresAt"]);
    expect(atRisk[0]).toMatchObject({ cid: "due", code: "node-unreachable" });
    await schedule.stop();
  });

  test("a marked grant that is not due yet is left alone and listed as ok", async () => {
    const r = rig([record("later", { endsInMs: 20 * DAY })]);
    const { api } = await marked(r, "later");
    const schedule = api.scheduleRenewal(SCHEDULE);
    const report = await schedule.runOnce();
    expect(report.checked).toBe(1);
    expect(report.renewed).toHaveLength(0);
    expect(schedule.status().grants[0]?.state).toBe("ok");
    await schedule.stop();
  });

  test("reports a node that cannot be listed and keeps going", async () => {
    const r = rig([record("due", { endsInMs: 1 * DAY })]);
    const { api } = await marked(r);
    r.control.listError = Object.assign(new Error("x"), { status: 502 });
    const failures: Array<string | undefined> = [];
    const schedule = api.scheduleRenewal({ ...SCHEDULE, onFailure: ({ cid, error }) => { failures.push(cid, error.code); } });

    const report = await schedule.runOnce();
    expect(report.failed[0]?.cid).toBeUndefined();
    expect(failures).toEqual([undefined, "node-unreachable"]);

    r.control.listError = undefined;
    expect((await schedule.runOnce()).renewed).toHaveLength(1);
    await schedule.stop();
  });

  test("refuses a window the schedule could miss, a horizon already past, and a bad count; a handler that throws does not stop it", async () => {
    const r = rig([record("due", { endsInMs: 1 * DAY })]);
    const { api } = await marked(r);
    expect(() => api.scheduleRenewal({ before: "5m", every: "5m" })).toThrow("at least twice");
    expect(() => api.scheduleRenewal({ until: new Date(NOW - 1) })).toThrow("past");
    expect(() => api.scheduleRenewal({ maxRenewals: 0 })).toThrow("maxRenewals");

    r.control.issueError = Object.assign(new Error("x"), { status: 503 });
    const schedule = api.scheduleRenewal({ ...SCHEDULE, onFailure: () => { throw new Error("handler broke"); } });
    await schedule.runOnce();
    r.control.issueError = undefined;
    r.clock.now += 10_000;
    expect((await schedule.runOnce()).renewed).toHaveLength(1);
    await schedule.stop();
  });

  test("there is no unbounded schedule: it ends itself at `until` (default 30 days)", async () => {
    const r = rig([record("due", { endsInMs: 1 * DAY })]);
    const { api } = await marked(r);
    const ended: string[] = [];
    const schedule = api.scheduleRenewal({ ...SCHEDULE, onEnded: (reason) => { ended.push(reason); } });

    r.clock.now += 29 * DAY;
    await schedule.runOnce();
    expect(schedule.status().running).toBe(true);
    r.clock.now += 2 * DAY;
    const report = await schedule.runOnce();

    expect(ended).toEqual(["until"]);
    expect(schedule.status()).toMatchObject({ running: false, endedBy: "until" });
    expect(report.renewed).toHaveLength(0);
    await schedule.stop();
  });

  test("an explicit `until` is honoured, and `maxRenewals` ends the schedule after that many renewals", async () => {
    const r = rig([
      record("a", { endsInMs: 1 * DAY }),
      record("b", { endsInMs: 1 * DAY, resources: [{ resource: `${SPACE}/kv/b/`, actions: ["tinycloud.kv/get"], caveats: [] }] }),
    ]);
    const { api } = engine(r);
    await api.markRenewable("a");
    await api.markRenewable("b");
    const ended: string[] = [];
    const schedule = api.scheduleRenewal({ ...SCHEDULE, maxRenewals: 1, until: "7d", onEnded: (reason) => { ended.push(reason); } });

    const report = await schedule.runOnce();

    expect(report.renewed).toHaveLength(1);
    expect(r.issued).toHaveLength(1);
    expect(ended).toEqual(["max-renewals"]);
    expect(schedule.status()).toMatchObject({ running: false, endedBy: "max-renewals", renewals: 1 });
    await schedule.stop();
  });

  test("stop waits for the check in flight and is safe twice", async () => {
    const r = rig([record("due", { endsInMs: 1 * DAY })]);
    const { api } = await marked(r);
    const schedule = api.scheduleRenewal(SCHEDULE);
    const running = schedule.runOnce();
    await schedule.stop();
    await schedule.stop();
    expect((await running).renewed).toHaveLength(1);
    expect(schedule.status().running).toBe(false);
  });
});

describe("derivedSensitiveApproval (D7: the parent's signed recap carries it AND the parent has a live node-verified lease)", () => {
  const OWNER = "did:pkh:eip155:1:0x71C7656EC7ab88b098defB751B7401B5f6d8976F";
  const NET_A = `urn:tinycloud:encryption:${OWNER}:network-a`;
  const NET_B = `urn:tinycloud:encryption:${OWNER}:network-b`;
  const VAULT = "tinycloud:pkh:eip155:1:0x71C7656EC7ab88b098defB751B7401B5f6d8976F:secrets/kv/vault/";
  const DECRYPT = "tinycloud.encryption/decrypt";
  const grantOn = (resource: string, actions: string[]) =>
    record("child", { resources: [{ resource, actions, caveats: [] }] });
  const liveLease = async (): Promise<number | undefined> => (NOW + DAY) / 1000;
  const approve = (
    child: AccountDelegationRecord,
    parent: Record<string, Record<string, unknown[]>> | undefined,
    lease: () => Promise<number | undefined> = liveLease,
    notStopped: () => Promise<boolean | undefined> = async () => true,
  ) => derivedSensitiveApproval({ record: child, parentAttenuation: parent, leaseEffectiveEnd: lease, leaseNotStopped: notStopped, now: NOW });

  test("a parent with decrypt on network A and a live lease approves a child decrypting on network A", async () => {
    expect(await approve(grantOn(NET_A, [DECRYPT]), { [NET_A]: { [DECRYPT]: [{}] } })).toBe(true);
  });

  test("a parent with decrypt on network A refuses a child that asks for network B", async () => {
    expect(await approve(grantOn(NET_B, [DECRYPT]), { [NET_A]: { [DECRYPT]: [{}] } })).toBe(false);
  });

  test("a child may not carry an action the parent's signed recap does not", async () => {
    expect(await approve(grantOn(NET_A, [DECRYPT, "tinycloud.encryption/encrypt"]), { [NET_A]: { [DECRYPT]: [{}] } })).toBe(false);
    expect(await approve(grantOn(VAULT, ["tinycloud.kv/get", "tinycloud.kv/put"]), { [VAULT]: { "tinycloud.kv/get": [{}] } })).toBe(false);
  });

  test("a secrets path is covered by the parent's path above it, never by a sibling prefix", async () => {
    const parent = { [VAULT]: { "tinycloud.kv/get": [{}] } };
    expect(await approve(grantOn(`${VAULT}db/`, ["tinycloud.kv/get"]), parent)).toBe(true);
    expect(await approve(grantOn(VAULT.replace("vault/", "vault2/"), ["tinycloud.kv/get"]), parent)).toBe(false);
    expect(await approve(grantOn(VAULT.replace("vault/", ""), ["tinycloud.kv/get"]), parent)).toBe(false);
    const bare = { [VAULT.slice(0, -1)]: { "tinycloud.kv/get": [{}] } };
    expect(await approve(grantOn(`${VAULT}db/`, ["tinycloud.kv/get"]), bare)).toBe(true);
    expect(await approve(grantOn(VAULT.replace("vault/", "vault2/"), ["tinycloud.kv/get"]), bare)).toBe(false);
  });

  test("without a live, node-verified lease nothing is approved, however much the recap carries", async () => {
    const child = grantOn(NET_A, [DECRYPT]);
    const parent = { [NET_A]: { [DECRYPT]: [{}] } };
    expect(await approve(child, parent, async () => { throw new Error("lease revoked"); })).toBe(false);
    expect(await approve(child, parent, async () => undefined)).toBe(false);
    expect(await approve(child, parent, async () => (NOW - 1000) / 1000)).toBe(false);
    expect(await approve(child, undefined)).toBe(false);
  });

  test("lease state unconfirmable fails closed: a stopped lease, a read that cannot tell, and a failed read all refuse", async () => {
    const child = grantOn(NET_A, [DECRYPT]);
    const parent = { [NET_A]: { [DECRYPT]: [{}] } };
    expect(await approve(child, parent, liveLease, async () => false)).toBe(false);
    expect(await approve(child, parent, liveLease, async () => undefined)).toBe(false);
    expect(await approve(child, parent, liveLease, async () => { throw new Error("status unavailable"); })).toBe(false);
    expect(await approve(child, parent, liveLease, async () => true)).toBe(true);
  });

  test("an approving host still cannot make the SDK reproduce a decrypt grant it cannot rebuild", async () => {
    const r = rig([grantOn(NET_A, [DECRYPT])]);
    r.host.sensitiveApproved = () => true;
    const error = await codeOf(engine(r).api.renew("child"));
    expect(error.code).toBe("refused");
    expect(r.issued).toHaveLength(0);
  });
});
