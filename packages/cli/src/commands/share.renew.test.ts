// TC-4600: share links last 7 days with renewal off unless the sharer opts in with `--renew` (at most 30 days);
// `share renew` issues a fresh link from the sharer's own authority and records it as its own share.
import { afterEach, describe, expect, test } from "bun:test";
import { mkdtemp, writeFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { MemorySenderShareRecordStorage, type PublishedShare, type SenderShareRecord, type TargetPublishInput } from "@tinycloud/share-sdk";
import { configureShareCommandServices } from "./share.js";
import { runShareCaptured as captured } from "./share.integration-harness.js";

const DAY = 86_400_000;

function published(input: TargetPublishInput): PublishedShare {
  return {
    protocol: "tinycloud-share", version: 1, url: "https://share.example/viewer#tc1=secret",
    link: { kind: "native", cid: "bafy-link-1" },
    metadata: {
      protocol: "tinycloud-share", version: 1, shareId: "bafy-link-1", origin: input.origin,
      target: { kind: "bearer", origin: "https://node.example", nodeAudience: "did:key:zNode", spaceId: "tinycloud:space" },
      resource: { kind: "exact", path: "xyz.tinycloud.share/shares/s/note.md" }, actions: ["read"],
      expiresAt: input.expiresAt.toISOString(), display: { filename: input.filename }, recipientMatcher: { kind: "bearer" },
      enforcementDelegationCid: "bafy-link-1",
    },
  };
}

async function note(): Promise<string> {
  const directory = await mkdtemp(join(tmpdir(), "tc-share-renew-"));
  const file = join(directory, "note.md");
  await writeFile(file, "hello");
  return file;
}

afterEach(() => configureShareCommandServices({}));

/** Run a share command; a refusal calls `process.exit`, which is recorded here instead. */
async function runShareCaptured(args: readonly string[]) {
  const originalExit = process.exit;
  let exited: number | undefined;
  process.exit = ((code?: number) => { exited ??= code ?? 0; }) as typeof process.exit;
  try {
    const output = await captured(args);
    return { ...output, exitCode: exited ?? output.exitCode };
  } finally {
    process.exit = originalExit;
  }
}

describe("tc share publish --renew", () => {
  test("publishes for 7 days with no renewal by default", async () => {
    const records = new MemorySenderShareRecordStorage();
    const inputs: TargetPublishInput[] = [];
    configureShareCommandServices({ records, targetAdapter: { async publish(input) { inputs.push(input); return published(input); } } });
    const output = await runShareCaptured(["share", "publish", await note(), "--json"]);
    expect(output.exitCode).toBe(0);
    expect(Math.round((inputs[0]!.expiresAt.getTime() - Date.now()) / DAY)).toBe(7);
    expect(JSON.parse(output.stdout).metadata.renewal).toBeUndefined();
    expect((await records.get("bafy-link-1"))?.renewal).toBeUndefined();
  });

  test("records the sharer's renewal window with the share", async () => {
    const records = new MemorySenderShareRecordStorage();
    configureShareCommandServices({ records, targetAdapter: { async publish(input) { return published(input); } } });
    const before = Date.now();
    const output = await runShareCaptured(["share", "publish", await note(), "--renew", "30d", "--json"]);
    expect(output.exitCode).toBe(0);
    const renewUntil = Date.parse((await records.get("bafy-link-1"))!.renewal!.renewUntil);
    expect(renewUntil).toBeGreaterThanOrEqual(before + 30 * DAY);
    expect(renewUntil).toBeLessThanOrEqual(Date.now() + 30 * DAY);
    expect(JSON.parse(output.stdout).metadata.renewal.renewUntil).toBe(new Date(renewUntil).toISOString());
  });

  test("refuses renewal over 30 days, renewal that adds no time, and renewal of an addressed share, before publishing", async () => {
    let publishes = 0;
    configureShareCommandServices({ records: new MemorySenderShareRecordStorage(), targetAdapter: { async publish(input) { publishes++; return published(input); } } });
    const file = await note();
    for (const [args, code] of [
      [["--renew", "31d"], "INVALID_RENEW"],
      [["--renew", "soon"], "INVALID_RENEW"],
      [["--renew", "7d"], "INVALID_ARGUMENT"],
      [["--expires", "10d", "--renew", "10d"], "INVALID_ARGUMENT"],
      [["--renew", "30d", "--to", "did:key:z6MkhaXgBZDvotDkL5257faiztiGiC2QtKLGpbnnEGta2doK"], "INVALID_RENEW"],
    ] as const) {
      const output = await runShareCaptured(["share", "publish", file, ...args, "--json"]);
      expect(output.exitCode).toBe(2);
      expect(output.stdout + output.stderr).toContain(code);
    }
    expect(publishes).toBe(0);
  });

  test("refuses renewal matching lifetime even if wall clock ticks between expiry and publish calculation", async () => {
    let publishes = 0;
    configureShareCommandServices({ records: new MemorySenderShareRecordStorage(), targetAdapter: { async publish(input) { publishes++; return published(input); } } });
    const file = await note();
    const realDateNow = Date.now;
    let fakeNow = realDateNow();
    Date.now = () => {
      fakeNow += 5;
      return fakeNow;
    };
    try {
      const output = await runShareCaptured(["share", "publish", file, "--renew", "7d", "--json"]);
      expect(output.exitCode).toBe(2);
      expect(output.stdout + output.stderr).toContain("INVALID_ARGUMENT");
    } finally {
      Date.now = realDateNow;
    }
    expect(publishes).toBe(0);
  });
});

describe("tc share renew", () => {
  const record = (change: Partial<SenderShareRecord> = {}): SenderShareRecord => ({
    shareId: "bafy-link-1",
    target: { origin: "https://node.example", nodeAudience: "did:key:zNode", spaceId: "tinycloud:space" },
    resource: { kind: "exact", path: "xyz.tinycloud.share/shares/s/note.md" },
    actions: ["tinycloud.kv/get"], recipientMatcher: { kind: "bearer" }, targetKind: "bearer",
    registeredAt: new Date(Date.now() - DAY).toISOString(), expiresAt: new Date(Date.now() + 6 * DAY).toISOString(),
    renewal: { renewUntil: new Date(Date.now() + 29 * DAY).toISOString() },
    link: "https://share.example/viewer#tc1=old",
    ...change,
  });

  test("records the sharer's fresh link as its own share and prints it", async () => {
    const records = new MemorySenderShareRecordStorage();
    await records.put(record());
    const calls: (Date | undefined)[] = [];
    configureShareCommandServices({
      records,
      renewBearer: async (old, expiresAt) => {
        calls.push(expiresAt);
        return { record: { ...old, shareId: "bafy-link-2", renewedFrom: old.shareId, link: "https://share.example/viewer#tc1=new", expiresAt: new Date(Date.now() + 7 * DAY).toISOString() }, expiryClamped: false };
      },
    });
    const human = await runShareCaptured(["share", "renew", "bafy-link-1"]);
    expect(human.exitCode).toBe(0);
    expect(human.stdout).toContain("https://share.example/viewer#tc1=new");
    expect(calls).toEqual([undefined]);
    expect((await records.get("bafy-link-2"))?.renewedFrom).toBe("bafy-link-1");
    // The old link's record stays, so it can still be revoked on its own.
    expect((await records.get("bafy-link-1"))?.link).toBe("https://share.example/viewer#tc1=old");
    const json = await runShareCaptured(["share", "renew", "bafy-link-1", "--expires", "3d", "--json"]);
    expect(JSON.parse(json.stdout)).toMatchObject({ shareId: "bafy-link-2", renewedFrom: "bafy-link-1", history: { recorded: true } });
    expect(json.stdout).not.toContain("tc1=");
    expect(Math.round((calls[1]!.getTime() - Date.now()) / DAY)).toBe(3);
  });

  test("refuses a share without a renewal window or past it, with the reason", async () => {
    const records = new MemorySenderShareRecordStorage();
    await records.put(record({ shareId: "plain", renewal: undefined }));
    await records.put(record({ shareId: "ended", renewal: { renewUntil: new Date(Date.now() - 1000).toISOString() } }));
    configureShareCommandServices({
      records,
      // The real adapter checks the record before signing in; this one stands in for it.
      renewBearer: async (old, expiresAt) => {
        const { planShareRenewal } = await import("@tinycloud/share-sdk");
        planShareRenewal(old, { now: new Date(), ...(expiresAt === undefined ? {} : { expiresAt }) });
        throw new Error("must not renew");
      },
    });
    for (const id of ["plain", "ended"]) {
      const output = await runShareCaptured(["share", "renew", id, "--json"]);
      expect(output.exitCode).toBe(1);
      expect(output.stdout + output.stderr).toContain("SHARE_NOT_RENEWABLE");
    }
    await records.put(record({ shareId: "window" }));
    const tooLong = await runShareCaptured(["share", "renew", "window", "--expires", "40d", "--json"]);
    expect(tooLong.exitCode).toBe(2);
    expect(tooLong.stdout + tooLong.stderr).toContain("INVALID_RENEW");
    const missing = await runShareCaptured(["share", "renew", "nope", "--json"]);
    expect(missing.exitCode).toBe(1);
  });
});
