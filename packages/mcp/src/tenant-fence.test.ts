import { expect, test } from "bun:test";
import { setTimeout as sleep } from "node:timers/promises";

import { TenantFence, TenantFencedError } from "./tenant-fence.js";

const root = (name: string) => `/state/tenants/${name.padEnd(64, "0")}`;

test("an erase waits for a scope already writing to the tenant, which may finish its writes", async () => {
  const fence = new TenantFence();
  const target = root("a");
  const release = Promise.withResolvers<void>();
  const writing = fence.scope(async () => {
    fence.touch(target);
    await release.promise;
    fence.touch(target);
    return "finished";
  });
  let drained = false;
  const fenced = fence.fence([target], 5_000).then((ok) => {
    drained = ok;
    return ok;
  });
  await sleep(50);
  expect(drained).toBe(false);
  release.resolve();
  expect(await writing).toBe("finished");
  expect(await fenced).toBe(true);
  fence.release([target]);
});

test("a scope that had not written yet is refused while the tenant is fenced and after the erase", async () => {
  const fence = new TenantFence();
  const target = root("b");
  const gate = Promise.withResolvers<void>();
  const late = fence.scope(async () => {
    await gate.promise;
    fence.touch(target);
  });
  expect(await fence.fence([target], 1_000)).toBe(true);
  gate.resolve();
  await expect(late).rejects.toBeInstanceOf(TenantFencedError);
  fence.release([target]);

  // Started before the erase finished, written after it: its reads may predate the delete.
  const stale = Promise.withResolvers<void>();
  const earlier = fence.scope(async () => {
    await stale.promise;
    fence.touch(target);
  });
  expect(await fence.fence([target], 1_000)).toBe(true);
  fence.release([target]);
  stale.resolve();
  await expect(earlier).rejects.toBeInstanceOf(TenantFencedError);

  // A scope that starts after the erase writes freely: no block is left behind.
  await fence.scope(async () => fence.touch(target));
  // Other tenants were never affected.
  await fence.scope(async () => fence.touch(root("other")));
});

test("a timer's own scope dates from when it was scheduled, not from the scope that scheduled it", async () => {
  const fence = new TenantFence();
  const target = root("c");
  let since = 0;
  await fence.scope(async () => {
    since = fence.generation;
  });
  expect(await fence.fence([target], 1_000)).toBe(true);
  fence.release([target]);
  await expect(fence.scope(async () => fence.touch(target), { fresh: true, since })).rejects.toBeInstanceOf(TenantFencedError);
  await fence.scope(async () => fence.touch(target), { fresh: true });
});

test("a fence that cannot drain in time lifts itself and reports it", async () => {
  const fence = new TenantFence();
  const target = root("d");
  const stuck = Promise.withResolvers<void>();
  const holder = fence.scope(async () => {
    fence.touch(target);
    await stuck.promise;
  });
  expect(await fence.fence([target], 50)).toBe(false);
  // The failed drain lifted the fence: a scope that starts now writes freely.
  await fence.scope(async () => fence.touch(target));
  stuck.resolve();
  await holder;
});

test("only paths inside a tenant directory are guarded", async () => {
  const fence = new TenantFence();
  const target = root("e");
  expect(await fence.fence([target], 1_000)).toBe(true);
  expect(() => fence.touchPath(`${target}/.tinycloud/profiles/agent/key.json`)).toThrow(TenantFencedError);
  expect(() => fence.touchPath("/state/.tinycloud/native-service-key.json")).not.toThrow();
  expect(() => fence.touchPath(`/state/tenants/${"f".repeat(64)}/x`)).not.toThrow();
  fence.release([target]);
});

test("a closed request scope never holds a tenant again, so a later erase is not blocked", async () => {
  const fence = new TenantFence();
  const target = root("g");
  const lease = fence.open();
  const late = Promise.withResolvers<void>();
  // A background continuation of the request that touches only after the response ended.
  const straggler = lease.run(async () => {
    await late.promise;
    fence.touch(target);
  });
  lease.close();
  late.resolve();
  await expect(straggler).rejects.toBeInstanceOf(TenantFencedError);
  expect(await fence.fence([target], 100)).toBe(true);
  fence.release([target]);
  await fence.scope(async () => fence.touch(target));
});

test("shared work with its own scope outlives the request lease and the erase waits for it, then succeeds", async () => {
  const fence = new TenantFence();
  const target = root("h");
  const lease = fence.open();
  const finish = Promise.withResolvers<void>();
  let shared!: Promise<string>;
  await lease.run(async () => {
    fence.touch(target);
    // Started inside the request, like a single-flight approval collection another caller may join.
    shared = fence.detach(async () => {
      fence.touch(target);
      await finish.promise;
      fence.touch(target);
      return "stored";
    });
  });
  lease.close();
  let drained = false;
  const fenced = fence.fence([target], 5_000).then((ok) => {
    drained = ok;
    return ok;
  });
  await sleep(50);
  expect(drained).toBe(false);
  finish.resolve();
  expect(await shared).toBe("stored");
  expect(await fenced).toBe(true);
  fence.release([target]);
  // Nothing is left holding the tenant: the next erase drains at once.
  expect(await fence.fence([target], 100)).toBe(true);
  fence.release([target]);
});
