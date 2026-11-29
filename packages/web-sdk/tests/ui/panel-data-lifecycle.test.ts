import { afterEach, beforeEach, describe, expect, test } from "bun:test";

import type { DelegationRow, PanelDataHost } from "../../src/ui/data";
import { createRealPanelData } from "../../src/ui/data/real";
import type { PanelClient } from "../../src/ui/slots";

// TC-4047: the account query reports a grant's signed end. A renewal keeps the grant live past it; the real source
// confirms granted rows listed expired, or active past their signed end, through the exact-CID status.
const SESSION = "did:key:session";
const realNow = Date.now;
let now = 0;

beforeEach(() => {
  now = Date.UTC(2025, 0, 1);
  Date.now = () => now;
});

afterEach(() => {
  Date.now = realNow;
});

function delegation(cid: string, overrides: Record<string, unknown> = {}) {
  return {
    cid,
    direction: "granted",
    status: "expired",
    delegatorDid: SESSION,
    delegateDid: "did:key:other",
    resources: [{ resource: "tinycloud:x", actions: ["read"] }],
    parents: [],
    issuedAt: new Date(now - 7_200_000),
    notBefore: null,
    expiresAt: new Date(now - 3_600_000),
    ...overrides,
  };
}

function lifecycle(cid: string, status: "active" | "expired" | "revoked" | "unavailable" | "not_found", effectiveExpiry?: number) {
  return {
    ok: true,
    data: {
      cid, status, exists: status !== "not_found", active: status === "active", revoked: status === "revoked",
      expired: status === "expired", ...(effectiveExpiry !== undefined ? { effective_expiry: effectiveExpiry } : {}),
    },
  };
}

interface Fakes {
  host: PanelDataHost;
  client: PanelClient & { reset(): void };
  statusReads: string[];
  setItems(items: unknown[], nextCursor?: string): void;
  setStatus(answer: (cid: string) => unknown): void;
}

function makeFakes(): Fakes {
  let items: unknown[] = [];
  let cursor: string | undefined;
  let answer: (cid: string) => unknown = (cid) => lifecycle(cid, "active", Math.floor(now / 1000) + 86_400 * 3);
  const statusReads: string[] = [];
  let resetCb: (() => void) | undefined;
  const host = {
    did: "did:key:account",
    sessionDid: SESSION,
    hosts: ["https://node.example"],
    account: { index: { spaces: { list: async () => ({ ok: true, data: [] }) }, applications: { list: async () => ({ ok: true, data: [] }) } } },
    delegations: {
      query: async () => ({ ok: true, data: { schemaVersion: 2, items, ...(cursor ? { nextCursor: cursor } : {}) } }),
      status: async (cid: string) => {
        statusReads.push(cid);
        return answer(cid);
      },
      revoke: async (cid: string) => ({ ok: true, data: { revoked: true, cid } }),
    },
    storage: { status: async () => ({ ok: true, data: { state: "ready" } }) },
    activeNodeIdentity: async () => undefined,
  } as unknown as PanelDataHost;
  const client = {
    onReset(cb: () => void) {
      resetCb = cb;
      return () => {};
    },
    reset() {
      resetCb?.();
    },
  } as unknown as PanelClient & { reset(): void };
  return {
    host,
    client,
    statusReads,
    setItems: (next, nextCursor) => {
      items = next;
      cursor = nextCursor;
    },
    setStatus: (next) => {
      answer = next;
    },
  };
}

async function rows(f: Fakes, cursor?: string): Promise<readonly DelegationRow[]> {
  const data = createRealPanelData(f.host, f.client, "app");
  if (cursor !== undefined) await data.delegations();
  const view = await data.delegations(cursor);
  if (view.state !== "ready") throw new Error(`delegations read ${view.state}`);
  return view.data.rows;
}

describe("createRealPanelData confirms renewal-affected rows by exact CID", () => {
  test("a granted row listed expired, or active past its signed end, that the node confirms active carries its effective end", async () => {
    const f = makeFakes();
    const end = Math.floor(now / 1000) + 3_600;
    f.setItems([delegation("listed-expired"), delegation("listed-active", { status: "active" })]);
    f.setStatus((cid) => lifecycle(cid, "active", end));
    const [expired, active] = await rows(f);
    for (const row of [expired, active]) {
      expect(row?.confirmation).toEqual({ state: "active", effectiveExpiresAt: new Date(end * 1000) });
      // The signed end is kept; the effective one drives Expiring soon.
      expect(row?.expiresAt).toEqual(new Date(now - 3_600_000));
      expect(row?.expiringSoon).toBe(true);
    }
    expect(expired?.status).toBe("expired");
    expect([...f.statusReads].sort()).toEqual(["listed-active", "listed-expired"]);
  });

  test("an active confirmation without an effective end has none", async () => {
    const f = makeFakes();
    f.setItems([delegation("open")]);
    f.setStatus((cid) => lifecycle(cid, "active"));
    const [open] = await rows(f);
    expect(open?.confirmation).toEqual({ state: "active", effectiveExpiresAt: null });
    expect(open?.expiringSoon).toBe(false);
  });

  test("the node's expired or revoked answer is kept as the confirmation", async () => {
    const f = makeFakes();
    f.setItems([delegation("expired"), delegation("revoked")]);
    f.setStatus((cid) => lifecycle(cid, cid === "expired" ? "expired" : "revoked"));
    const [expired, revoked] = await rows(f);
    expect(expired?.confirmation).toEqual({ state: "expired" });
    expect(revoked?.confirmation).toEqual({ state: "revoked" });
  });

  test("a failed, refused, thrown, mismatched or non-lifecycle answer is unconfirmed", async () => {
    const answers: Array<(cid: string) => unknown> = [
      () => ({ ok: false, error: { code: "NETWORK_ERROR", message: "down" } }),
      () => ({ ok: false, error: { code: "PERMISSION_DENIED", message: "refused" } }),
      () => {
        throw new Error("socket closed");
      },
      () => lifecycle("another-cid", "active", Math.floor(now / 1000) + 3_600),
      (cid) => lifecycle(cid, "not_found"),
      (cid) => lifecycle(cid, "unavailable"),
    ];
    for (const answer of answers) {
      const f = makeFakes();
      f.setItems([delegation("listed")]);
      f.setStatus(answer);
      const [listed] = await rows(f);
      expect(listed?.confirmation).toEqual({ state: "unconfirmed" });
      expect(listed?.expiringSoon).toBe(false);
    }
  });

  test("current, revoked, pending, endless and received rows are not read and carry no confirmation", async () => {
    const f = makeFakes();
    f.setItems([
      delegation("current", { status: "active", expiresAt: new Date(now + 3_600_000) }),
      delegation("endless", { status: "active", expiresAt: null }),
      delegation("revoked", { status: "revoked" }),
      delegation("ancestor", { status: "ancestor_revoked" }),
      delegation("pending", { status: "pending", expiresAt: new Date(now + 3_600_000) }),
      delegation("received", { direction: "received", delegateDid: SESSION, delegatorDid: "did:key:other" }),
    ]);
    const listed = await rows(f);
    expect(f.statusReads).toEqual([]);
    for (const row of listed) expect(row.confirmation).toBeUndefined();
  });

  test("a later page confirms its own candidates", async () => {
    const f = makeFakes();
    f.setItems([delegation("first")], "c2");
    const data = createRealPanelData(f.host, f.client, "app");
    await data.delegations();
    f.setItems([delegation("second")]);
    const view = await data.delegations("c2");
    expect(view.state).toBe("ready");
    if (view.state !== "ready") return;
    expect(view.data.rows[0]?.confirmation?.state).toBe("active");
    expect(f.statusReads).toEqual(["first", "second"]);
  });

  test("a page's candidates are read once each, at most four at a time", async () => {
    const f = makeFakes();
    f.setItems([...Array.from({ length: 12 }, (_, i) => delegation(`c${i}`)), delegation("c0")]);
    let inFlight = 0;
    let peak = 0;
    f.setStatus(async (cid) => {
      inFlight += 1;
      peak = Math.max(peak, inFlight);
      // Yield once so the other workers start their reads before this one settles.
      await Promise.resolve();
      inFlight -= 1;
      return lifecycle(cid, "expired");
    });
    const listed = await rows(f);
    expect(listed).toHaveLength(13);
    expect(f.statusReads).toHaveLength(12);
    expect(new Set(f.statusReads).size).toBe(12);
    expect(peak).toBeGreaterThan(1);
    expect(peak).toBeLessThanOrEqual(4);
  });

  test("an account reset during confirmation stops further reads and answers stale, never the old account's rows", async () => {
    const f = makeFakes();
    f.setItems(Array.from({ length: 8 }, (_, i) => delegation(`c${i}`)));
    const data = createRealPanelData(f.host, f.client, "app");
    let reset = false;
    f.setStatus(async (cid) => {
      if (!reset) {
        reset = true;
        f.client.reset();
      }
      await Promise.resolve();
      return lifecycle(cid, "active", Math.floor(now / 1000) + 3_600);
    });
    const view = await data.delegations();
    expect(view.state).not.toBe("ready");
    // The four workers had started their first read before the reset; none starts another after it.
    expect(f.statusReads.length).toBeLessThanOrEqual(4);
  });
});
