import { describe, expect, test } from "bun:test";
import type { AccountDelegationRecord, PermissionEntry } from "@tinycloud/sdk-core";
import type { PortableDelegation } from "./delegation";
import {
  DelegationRenewalError,
  MemoryRenewalStateStore,
  createDelegationRenewal,
  type DelegationRenewalHost,
  type RenewalRecord,
  type RenewalStateStore,
} from "./delegation-renewal";

const DAY = 86_400_000;
const NOW = Date.UTC(2026, 10, 16, 12, 0, 0);
const SPACE = "tinycloud:pkh:eip155:1:0x71C7656EC7ab88b098defB751B7401B5f6d8976F:applications";
const NOTES = `${SPACE}/kv/notes/`;
const DELEGATE = "did:key:z6MkDelegate";

type Resources = AccountDelegationRecord["resources"];

function record(cid: string, over: Partial<AccountDelegationRecord> & { endsInMs?: number; lifetimeMs?: number } = {}): AccountDelegationRecord {
  const lifetime = over.lifetimeMs ?? 30 * DAY;
  const endsAt = NOW + (over.endsInMs ?? 2 * DAY);
  const { endsInMs: _e, lifetimeMs: _l, ...rest } = over;
  return {
    cid,
    direction: "granted",
    delegatorDid: "did:key:z6MkIssuer",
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
  };
}

function rig(initial: AccountDelegationRecord[]): Rig {
  const clock = { now: NOW };
  const records = [...initial];
  const issued: Rig["issued"] = [];
  const revoked: string[] = [];
  const control: Rig["control"] = {
    parent: { expiresAt: new Date(NOW + 400 * DAY) },
    allowsSub: true,
    listError: undefined,
    issueError: undefined,
    revokeError: undefined,
  };
  const host: DelegationRenewalHost = {
    issuerDid: () => "did:key:z6MkIssuer",
    now: () => clock.now,
    parent: () => control.parent,
    listIssued: async () => {
      if (control.listError !== undefined) throw control.listError;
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
  return { host, clock, records, issued, revoked, control };
}

function engine(r: Rig, store: RenewalStateStore = new MemoryRenewalStateStore()) {
  return { api: createDelegationRenewal(r.host, { store, random: () => 0.5, timers: { setTimeout: () => ({}), clearTimeout: () => undefined } }), store };
}

const keyOf = (cid: string) => `did:key:z6MkIssuer|${cid}`;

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
  test("signs a new grant for the same delegate with the same authority, and leaves the old one to expire", async () => {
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
    expect(result.previousRevoked).toBe(false);
  });

  test("remembers the renewal in the store it is given, for renew and renewAll alike, and a second engine over it adopts", async () => {
    const r = rig([
      record("one", { endsInMs: 1 * DAY }),
      record("two", { endsInMs: 1 * DAY, resources: [{ resource: `${SPACE}/kv/other/`, actions: ["tinycloud.kv/get"], caveats: [] }] }),
    ]);
    const mine = new MemoryRenewalStateStore();
    await engine(r).api.renew("one", { store: mine });
    await engine(r).api.renewAll({ store: mine });

    expect((await mine.read(keyOf("one")))?.successor?.cid).toBe("bafy-successor-1");
    expect((await mine.read(keyOf("two")))?.successor?.cid).toBe("bafy-successor-2");
    const later = await engine(r).api.renew("one", { store: mine });
    expect(later.outcome).toBe("adopted-existing");
    expect(r.issued).toHaveLength(2);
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

  test("a second call adopts the successor instead of signing again, also from a new engine over the same store", async () => {
    const r = rig([record("old")]);
    const store = new MemoryRenewalStateStore();
    await engine(r, store).api.renew("old");

    const again = await engine(r, store).api.renew("old");

    expect(r.issued).toHaveLength(1);
    expect(again.outcome).toBe("adopted-existing");
    expect(again.successorCid).toBe("bafy-successor-1");
    expect(again.grant?.cid).toBe("bafy-successor-1");
  });

  test("adopts a successor a crashed run activated without recording it", async () => {
    const r = rig([record("old"), record("sibling", { endsInMs: 30 * DAY, issuedAt: new Date(NOW - 1000) })]);
    const { api } = engine(r);

    const result = await api.renew("old");

    expect(r.issued).toHaveLength(0);
    expect(result.outcome).toBe("adopted-existing");
    expect(result.successorCid).toBe("sibling");
    expect(result.grant).toBeUndefined();
  });

  test("does not adopt a grant with different authority or a different delegate", async () => {
    const r = rig([
      record("old"),
      record("narrower", { endsInMs: 30 * DAY, resources: [{ resource: NOTES, actions: ["tinycloud.kv/get"], caveats: [] }] }),
      record("other-holder", { endsInMs: 30 * DAY, delegateDid: "did:key:z6MkSomeoneElse" }),
    ]);
    const { api } = engine(r);

    const result = await api.renew("old");

    expect(result.outcome).toBe("renewed");
    expect(r.issued).toHaveLength(1);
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
    expect(error.nextStep).toContain("session");
    expect(r.issued).toHaveLength(0);
  });

  test("an expiry that would not extend the grant is refused", async () => {
    const r = rig([record("old", { endsInMs: 10 * DAY })]);
    const { api } = engine(r);
    const error = await codeOf(api.renew("old", { expiry: "1d" }));
    expect(error.code).toBe("refused");
    expect(r.issued).toHaveLength(0);
  });

  test("refuses authority it cannot reproduce exactly: caveats, an unknown terminal marker, encryption", async () => {
    const caveated = rig([record("c", { resources: [{ resource: NOTES, actions: ["tinycloud.kv/get"], caveats: [{ maxSize: 1 }] }] })]);
    expect((await codeOf(engine(caveated).api.renew("c"))).code).toBe("refused");
    expect(caveated.issued).toHaveLength(0);

    const unknown = rig([record("u")]);
    unknown.control.allowsSub = undefined;
    const error = await codeOf(engine(unknown).api.renew("u"));
    expect(error.code).toBe("refused");
    expect(error.message).toContain("disableSubDelegation");
    expect(unknown.issued).toHaveLength(0);

    const secret = rig([record("s", { resources: [{ resource: "urn:tinycloud:encryption:did:pkh:eip155:1:0x71C7656EC7ab88b098defB751B7401B5f6d8976F:default", actions: ["tinycloud.encryption/decrypt"], caveats: [] }] })]);
    expect((await codeOf(engine(secret).api.renew("s"))).code).toBe("refused");
    expect(secret.issued).toHaveLength(0);
  });

  test("the choice made for an unknown marker is remembered for the successor's own renewals, and never guessed otherwise", async () => {
    const r = rig([record("first", { endsInMs: 1 * DAY })]);
    r.control.allowsSub = undefined;
    const { api } = engine(r);

    expect((await codeOf(api.renew("first"))).code).toBe("refused");
    const one = await api.renew("first", { disableSubDelegation: true });
    expect(r.issued[0]!.disableSubDelegation).toBe(true);

    // The node still says nothing about the successor; the SDK remembers what it issued.
    r.clock.now += 20 * DAY;
    r.records.find((item) => item.cid === one.successorCid)!.expiresAt = new Date(r.clock.now + 1 * DAY);
    const two = await api.renew(one.successorCid);
    expect(two.outcome).toBe("renewed");
    expect(r.issued[1]!.disableSubDelegation).toBe(true);

    // A schedule carries the same choice for grants it has never renewed.
    const fresh = rig([record("other", { endsInMs: 1 * DAY })]);
    fresh.control.allowsSub = undefined;
    const schedule = engine(fresh).api.scheduleRenewal({ before: "3d", every: "5m", disableSubDelegation: false });
    expect((await schedule.runOnce()).renewed).toHaveLength(1);
    expect(fresh.issued[0]!.disableSubDelegation).toBe(false);
    await schedule.stop();
  });

  test("a terminal grant is renewed terminal; an explicit choice overrides an unknown marker", async () => {
    const terminal = rig([record("t")]);
    terminal.control.allowsSub = false;
    await engine(terminal).api.renew("t");
    expect(terminal.issued[0]!.disableSubDelegation).toBe(true);

    const unknown = rig([record("u")]);
    unknown.control.allowsSub = undefined;
    await engine(unknown).api.renew("u", { disableSubDelegation: true });
    expect(unknown.issued[0]!.disableSubDelegation).toBe(true);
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

  test("a successor that does not match the old authority is revoked and never returned", async () => {
    const r = rig([record("old")]);
    r.control.mutate = (successor) => ({ ...successor, resources: [{ ...successor.resources[0]!, actions: [...successor.resources[0]!.actions, "tinycloud.kv/del"] }] });
    const { api, store } = engine(r);

    const error = await codeOf(api.renew("old"));

    expect(error.code).toBe("refused");
    expect(r.revoked).toEqual(["bafy-successor-1"]);
    expect((await store.read(keyOf("old")))?.successor).toBeUndefined();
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
});

describe("renewAll", () => {
  test("renews the active grants ending inside the window and says why it skipped the others", async () => {
    const r = rig([
      record("due", { endsInMs: 1 * DAY }),
      record("later", { endsInMs: 20 * DAY }),
      record("expired", { endsInMs: -1 * DAY, status: "expired" }),
      record("filtered", { endsInMs: 1 * DAY, delegateDid: "did:key:z6MkOther" }),
    ]);
    const { api } = engine(r);

    const result = await api.renewAll({ within: "3d", filter: (item) => item.delegateDid === DELEGATE });

    expect(result.renewed.map((item) => item.supersedes)).toEqual(["due"]);
    expect(result.failed).toEqual([]);
    expect(result.skipped).toEqual(expect.arrayContaining([
      { cid: "later", reason: "not-due" },
      { cid: "expired", reason: "inactive" },
      { cid: "filtered", reason: "filtered" },
    ]));
  });

  test("secret grants are never renewed in the background: skipped by renewAll and the schedule, refused by renew", async () => {
    const SECRETS = "tinycloud:pkh:eip155:1:0x71C7656EC7ab88b098defB751B7401B5f6d8976F:secrets/kv/vault/";
    const r = rig([record("secret", { endsInMs: 1 * DAY, resources: [{ resource: SECRETS, actions: ["tinycloud.kv/get"], caveats: [] }] })]);
    const { api } = engine(r);

    const result = await api.renewAll();
    expect(result.skipped).toEqual([{ cid: "secret", reason: "sensitive" }]);
    const schedule = api.scheduleRenewal({ before: "3d", every: "5m" });
    expect((await schedule.runOnce()).checked).toBe(0);
    await schedule.stop();
    const error = await codeOf(api.renew("secret"));
    expect(error.code).toBe("refused");
    expect(error.message).toContain("owner approves");
    expect(r.issued).toHaveLength(0);
  });

  test("one failing grant does not stop the others", async () => {
    const r = rig([
      record("caveated", { endsInMs: 1 * DAY, resources: [{ resource: NOTES, actions: ["tinycloud.kv/get"], caveats: [{ a: 1 }] }] }),
      record("fine", { endsInMs: 1 * DAY }),
    ]);
    const result = await engine(r).api.renewAll();
    expect(result.renewed.map((item) => item.supersedes)).toEqual(["fine"]);
    expect(result.failed.map((item) => [item.cid, item.error.code])).toEqual([["caveated", "refused"]]);
  });
});

describe("scheduleRenewal", () => {
  const SCHEDULE = { before: "3d", every: "5m", backoff: { baseMs: 1000, maxMs: 8000 } } as const;

  test("renews what is due, hands the new grant over once, and does not redeliver or renew again", async () => {
    const r = rig([record("due", { endsInMs: 1 * DAY })]);
    const { api } = engine(r);
    const delivered: string[] = [];
    const schedule = await api.scheduleRenewal({ ...SCHEDULE, onRenewed: (result) => { delivered.push(result.successorCid); } });

    const first = await schedule.runOnce();
    const second = await schedule.runOnce();

    expect(first.renewed).toHaveLength(1);
    expect(second.renewed).toHaveLength(0);
    expect(r.issued).toHaveLength(1);
    expect(delivered).toEqual(["bafy-successor-1"]);
    expect(schedule.status().grants.find((item) => item.cid === "due")?.state).toBe("renewed");
    await schedule.stop();
  });

  test("a delivery that fails keeps the successor, retries delivery without signing again, and revokes nothing", async () => {
    const r = rig([record("due", { endsInMs: 1 * DAY })]);
    const { api } = engine(r);
    let attempts = 0;
    const failures: DelegationRenewalError[] = [];
    const schedule = await api.scheduleRenewal({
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

  test("a restart after the grant was made but before delivery hands the same grant over once more", async () => {
    const r = rig([record("due", { endsInMs: 1 * DAY })]);
    const store = new MemoryRenewalStateStore();
    await engine(r, store).api.renew("due");

    const delivered: Array<string | undefined> = [];
    const schedule = await engine(r, store).api.scheduleRenewal({ ...SCHEDULE, onRenewed: (result) => { delivered.push(result.grant?.cid); } });
    await schedule.runOnce();
    await schedule.runOnce();

    expect(r.issued).toHaveLength(1);
    expect(delivered).toEqual(["bafy-successor-1"]);
    await schedule.stop();
  });

  test("backs off after a retryable failure and surfaces it", async () => {
    const r = rig([record("due", { endsInMs: 1 * DAY })]);
    r.control.issueError = Object.assign(new Error("x"), { status: 503 });
    const { api, store } = engine(r);
    const failures: Array<{ code: string; retryAt?: Date }> = [];
    const schedule = await api.scheduleRenewal({ ...SCHEDULE, onFailure: ({ error, retryAt }) => { failures.push({ code: error.code, ...(retryAt ? { retryAt } : {}) }); } });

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
    const { api } = engine(r);
    const failures: string[] = [];
    const schedule = await api.scheduleRenewal({ ...SCHEDULE, onFailure: ({ error }) => { failures.push(error.code); } });

    await schedule.runOnce();
    r.clock.now += 60 * 60_000;
    await schedule.runOnce();

    expect(failures).toEqual(["refused"]);
    expect(schedule.status().grants[0]?.state).toBe("latched");
    await schedule.stop();
  });

  test("announces once that a grant is at risk, with the last error", async () => {
    const r = rig([record("due", { endsInMs: 12 * 60 * 60_000 })]);
    r.control.issueError = Object.assign(new Error("x"), { status: 503 });
    const { api } = engine(r);
    const atRisk: Array<{ cid: string; code?: string }> = [];
    const schedule = await api.scheduleRenewal({ ...SCHEDULE, onAtRisk: ({ cid, lastError }) => { atRisk.push({ cid, ...(lastError ? { code: lastError.code } : {}) }); } });

    await schedule.runOnce();
    r.clock.now += 5000;
    await schedule.runOnce();

    expect(atRisk).toEqual([{ cid: "due", code: "node-unreachable" }]);
    await schedule.stop();
  });

  test("not-due grants are left alone and listed as ok", async () => {
    const r = rig([record("later", { endsInMs: 20 * DAY })]);
    const { api } = engine(r);
    const schedule = await api.scheduleRenewal(SCHEDULE);
    const report = await schedule.runOnce();
    expect(report.checked).toBe(1);
    expect(report.renewed).toHaveLength(0);
    expect(schedule.status().grants[0]?.state).toBe("ok");
    await schedule.stop();
  });

  test("reports a node that cannot be listed and keeps going", async () => {
    const r = rig([record("due", { endsInMs: 1 * DAY })]);
    r.control.listError = Object.assign(new Error("x"), { status: 502 });
    const { api } = engine(r);
    const failures: Array<string | undefined> = [];
    const schedule = await api.scheduleRenewal({ ...SCHEDULE, onFailure: ({ cid, error }) => { failures.push(cid, error.code); } });

    const report = await schedule.runOnce();
    expect(report.failed[0]?.cid).toBeUndefined();
    expect(failures).toEqual([undefined, "node-unreachable"]);

    r.control.listError = undefined;
    expect((await schedule.runOnce()).renewed).toHaveLength(1);
    await schedule.stop();
  });

  test("refuses a window the schedule could miss, and a handler that throws does not stop it", async () => {
    const r = rig([record("due", { endsInMs: 1 * DAY })]);
    const { api } = engine(r);
    expect(() => api.scheduleRenewal({ before: "5m", every: "5m" })).toThrow("at least twice");

    r.control.issueError = Object.assign(new Error("x"), { status: 503 });
    const schedule = await api.scheduleRenewal({ ...SCHEDULE, onFailure: () => { throw new Error("handler broke"); } });
    await schedule.runOnce();
    r.control.issueError = undefined;
    r.clock.now += 10_000;
    expect((await schedule.runOnce()).renewed).toHaveLength(1);
    await schedule.stop();
  });

  test("stop waits for the check in flight and is safe twice", async () => {
    const r = rig([record("due", { endsInMs: 1 * DAY })]);
    const { api } = engine(r);
    const schedule = await api.scheduleRenewal(SCHEDULE);
    const running = schedule.runOnce();
    await schedule.stop();
    await schedule.stop();
    expect((await running).renewed).toHaveLength(1);
    expect(schedule.status().running).toBe(false);
  });
});
