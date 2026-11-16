import { afterEach, beforeEach, describe, expect, test } from "bun:test";
import { mkdtemp, readFile, readdir, rm, stat, utimes, writeFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import type { RenewalRecord } from "./delegation-renewal";
import { FileRenewalStateStore, renewalStateDirectory } from "./delegation-renewal-file-store";

let dir: string;

beforeEach(async () => {
  dir = await mkdtemp(join(tmpdir(), "tc-renewal-store-"));
});

afterEach(async () => {
  await rm(dir, { recursive: true, force: true });
});

const sample = (cid: string): RenewalRecord => ({ v: 1, cid, failures: 2, lastError: { code: "node-unreachable", message: "m", at: "2026-11-16T12:00:00.000Z" } });

describe("FileRenewalStateStore", () => {
  test("keeps a record across a new store over the same directory, privately", async () => {
    await new FileRenewalStateStore(dir).write("issuer|cid-1", sample("cid-1"));

    const again = new FileRenewalStateStore(dir);
    expect(await again.read("issuer|cid-1")).toEqual(sample("cid-1"));
    expect(await again.read("issuer|other")).toBeUndefined();

    const files = await readdir(dir);
    expect(files).toHaveLength(1);
    expect(files[0]).toMatch(/^[0-9a-f]{40}\.json$/);
    expect((await stat(join(dir, files[0]!))).mode & 0o777).toBe(0o600);
  });

  test("a damaged record is an error, never an empty one", async () => {
    const store = new FileRenewalStateStore(dir);
    await store.write("k", sample("c"));
    const [file] = await readdir(dir);
    await writeFile(join(dir, file!), "{not json");
    await expect(store.read("k")).rejects.toThrow();
    await writeFile(join(dir, file!), JSON.stringify({ v: 2 }));
    await expect(store.read("k")).rejects.toThrow("damaged");
  });

  test("leaves no scratch or lock files behind", async () => {
    const store = new FileRenewalStateStore(dir);
    await store.withLock("k", async () => { await store.write("k", sample("c")); });
    expect(await readdir(dir)).toHaveLength(1);
  });

  test("holders of the same key exclude each other across store instances: no lost updates", async () => {
    const stores = [new FileRenewalStateStore(dir), new FileRenewalStateStore(dir)];
    await stores[0]!.write("k", { v: 1, cid: "c", failures: 0 });
    const bump = (store: FileRenewalStateStore) => store.withLock("k", async () => {
      const current = await store.read("k");
      await Promise.resolve();
      await store.write("k", { v: 1, cid: "c", failures: (current?.failures ?? 0) + 1 });
    });

    await Promise.all(Array.from({ length: 24 }, (_, index) => bump(stores[index % 2]!)));

    expect((await stores[0]!.read("k"))?.failures).toBe(24);
  });

  test("different keys do not wait for each other", async () => {
    const store = new FileRenewalStateStore(dir);
    let finishB!: () => void;
    const bDone = new Promise<void>((resolve) => { finishB = resolve; });
    // A's work cannot finish until B's has: they would deadlock if the keys shared a lock.
    await Promise.all([
      store.withLock("a", async () => { await bDone; }),
      store.withLock("b", async () => { finishB(); }),
    ]);
  });

  test("releases the lock when the work throws", async () => {
    const store = new FileRenewalStateStore(dir);
    await expect(store.withLock("k", async () => { throw new Error("boom"); })).rejects.toThrow("boom");
    expect(await store.withLock("k", async () => "again")).toBe("again");
  });

  test("takes over a lock a crashed process left behind, but not a fresh one", async () => {
    const store = new FileRenewalStateStore(dir, { staleLockMs: 1000, lockWaitMs: 60 });
    await store.write("k", sample("c"));
    const [file] = await readdir(dir);
    const lock = join(dir, `${file}.lock`);

    await writeFile(lock, "999999 0");
    await expect(store.withLock("k", async () => "x")).rejects.toThrow("Timed out");

    const old = new Date(Date.now() - 60_000);
    await utimes(lock, old, old);
    expect(await store.withLock("k", async () => "recovered")).toBe("recovered");
    expect(await readFile(join(dir, file!), "utf8")).toContain("\"cid\":\"c\"");
  });

  test("the state directory sits under a profile directory", () => {
    expect(renewalStateDirectory("/home/u/.tinycloud/profiles/p")).toBe("/home/u/.tinycloud/profiles/p/renewal");
  });
});
