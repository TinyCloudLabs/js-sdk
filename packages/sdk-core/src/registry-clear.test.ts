import { describe, expect, test } from "bun:test";
import { ed25519 } from "@noble/curves/ed25519";
import { base58btc } from "multiformats/bases/base58";
import { privateKeyToAccount } from "viem/accounts";
import {
  canonicalLocationPayloadV2,
  signLocationRecordV2,
  validateLocationRecordV2,
  type LocationRecordV2,
} from "./location";
import { clearLocationRecordV2, type ClearLocationRecordV2Options } from "./registry-publication";
import { createInMemoryRegistryCacheStore } from "./registry-cache";
import { createInMemoryRegistrySequenceStore } from "./registry-policy";
import { registryOwnerKeyV2 } from "./registry-verdict";

const REGISTRY = "https://registry.example";
const owner = privateKeyToAccount("0x0123456789abcdef0123456789abcdef0123456789abcdef0123456789abcdef");
const other = privateKeyToAccount("0x1123456789abcdef0123456789abcdef0123456789abcdef0123456789abcdef");
const SUBJECT = `did:pkh:eip155:1:${owner.address}`;
const KEY = registryOwnerKeyV2(SUBJECT);
const NODE = `did:key:${base58btc.encode(Uint8Array.of(0xed, 0x01, ...ed25519.getPublicKey(new Uint8Array(32).fill(7))))}`;
const NOW = new Date("2026-11-09T10:00:00.000Z");
const sign = (account: typeof owner) => ({ type: "did:pkh" as const, signMessage: (message: string) => account.signMessage({ message }) });
const signer = sign(owner);

const populated = (sequence = 4) => signLocationRecordV2({
  version: 2, subject: SUBJECT, nodes: [{ did: NODE, url: "https://storage.example" }],
  spaces: [{ space: `tinycloud:pkh:eip155:1:${owner.address.toLowerCase()}:default`, nodes: [{ did: NODE, mode: "read-write" }] }],
  encryptionNode: NODE, sequence, updated_at: "2026-11-08T10:00:00.000Z",
}, signer);
const empty = (sequence = 4) => signLocationRecordV2({
  version: 2, subject: SUBJECT, nodes: [], spaces: [], encryptionNode: null, sequence, updated_at: "2026-11-08T10:00:00.000Z",
}, signer);

type Seen = { method: string; cache?: string; redirect?: string; body?: string };

function fixture(initial: LocationRecordV2 | null) {
  let current = initial;
  let putStatus = 200;
  let readBack: (() => LocationRecordV2 | null) | undefined;
  let reply: ((record: LocationRecordV2) => unknown) | undefined;
  let onPut: (() => void) | undefined;
  let puts = 0;
  const seen: Seen[] = [];
  const fetchFn: NonNullable<ClearLocationRecordV2Options["fetch"]> = async (input, init) => {
    const method = init?.method ?? "GET";
    seen.push({ method, cache: init?.cache, redirect: init?.redirect, ...(typeof init?.body === "string" ? { body: init.body } : {}) });
    if (String(input) !== `${REGISTRY}/v2/locations/${owner.address}`) throw new Error("unexpected endpoint");
    if (method === "PUT") {
      puts++;
      onPut?.();
      if (putStatus !== 200 && putStatus !== 201) return Response.json({ error: "stale record sequence" }, { status: putStatus });
      const record = validateLocationRecordV2(JSON.parse(String(init?.body)));
      current = record;
      return Response.json(reply ? reply(record) : { record, status: "updated" }, { status: putStatus });
    }
    const visible = puts > 0 && readBack ? readBack() : current;
    return visible ? Response.json({ record: visible }) : Response.json({ error: "location record not found" }, { status: 404 });
  };
  const options: ClearLocationRecordV2Options = { registryUrl: REGISTRY, subject: SUBJECT, signer, fetch: fetchFn, now: () => NOW };
  return {
    options, seen, current: () => current, puts: () => puts,
    replace: (record: LocationRecordV2 | null) => { current = record; },
    rejectPut: (status: number) => { putStatus = status; },
    readBack: (fn: () => LocationRecordV2 | null) => { readBack = fn; },
    reply: (fn: (record: LocationRecordV2) => unknown) => { reply = fn; },
    beforePut: (fn: () => void) => { onPut = fn; },
  };
}

const methods = (f: { seen: Seen[] }) => f.seen.map((s) => s.method);

describe("clearLocationRecordV2", () => {
  test("writes an all-empty record at the next sequence and returns the independently read record", async () => {
    const f = fixture(await populated(4));
    const record = await clearLocationRecordV2(f.options);
    expect(record).toMatchObject({ subject: SUBJECT, version: 2, nodes: [], spaces: [], encryptionNode: null, sequence: 5, updated_at: NOW.toISOString() });
    expect(f.current()).toEqual(record!);
    expect(methods(f)).toEqual(["GET", "GET", "PUT", "GET"]);
    expect(f.seen.at(-1)).toMatchObject({ method: "GET", cache: "no-store", redirect: "error" });
    expect(f.seen.filter((s) => s.method === "GET").every((s) => s.cache === "no-store")).toBe(true);
    expect(f.seen.filter((s) => s.method === "PUT")).toHaveLength(1);
  });

  test("a canonical 404 with no remembered registration is absence: nothing signed or written", async () => {
    const f = fixture(null);
    let signed = 0;
    const result = await clearLocationRecordV2({ ...f.options, signer: { ...signer, signMessage: (m) => { signed++; return signer.signMessage(m); } } });
    expect(result).toBeNull();
    expect(signed).toBe(0);
    expect(methods(f)).toEqual(["GET"]);
  });

  test("a 404 for a remembered registration is refused, not treated as absence", async () => {
    const f = fixture(null);
    const sequenceStore = createInMemoryRegistrySequenceStore();
    sequenceStore.set(KEY, 3, "signed-v2");
    await expect(clearLocationRecordV2({ ...f.options, sequenceStore })).rejects.toThrow("known registration is absent");
    expect(f.puts()).toBe(0);
  });

  test("an already-empty record is returned unchanged without signing or writing", async () => {
    const existing = await empty(4);
    const f = fixture(existing);
    let signed = 0;
    let prepared = 0;
    const result = await clearLocationRecordV2({
      ...f.options, onPrepared: () => { prepared++; return true; },
      signer: { ...signer, signMessage: (m) => { signed++; return signer.signMessage(m); } },
    });
    expect(result).toEqual(existing);
    expect([signed, prepared, f.puts()]).toEqual([0, 0, 0]);
  });

  test("onPrepared sees the exact empty payload and false cancels before signing", async () => {
    const f = fixture(await populated(4));
    let seenPayload: unknown;
    await expect(clearLocationRecordV2({ ...f.options, onPrepared: (payload) => { seenPayload = payload; return false; } }))
      .rejects.toMatchObject({ name: "AbortError" });
    expect(seenPayload).toEqual({ version: 2, subject: SUBJECT, nodes: [], spaces: [], encryptionNode: null, updated_at: NOW.toISOString(), sequence: 5 });
    expect(f.puts()).toBe(0);
  });

  test("a registry record that changes during review is a 409 guard: no signature, no write, no retry", async () => {
    const f = fixture(await populated(4));
    const newer = await populated(5);
    let signed = 0;
    await expect(clearLocationRecordV2({
      ...f.options,
      onPrepared: () => { f.replace(newer); return true; },
      signer: { ...signer, signMessage: (m) => { signed++; return signer.signMessage(m); } },
    })).rejects.toMatchObject({ status: 409 });
    expect([signed, f.puts()]).toEqual([0, 0]);
  });

  test("a changed remembered sequence or cache revision after signing is a 409 guard without a write", async () => {
    const current = await populated(4);
    const sequenceStore = createInMemoryRegistrySequenceStore();
    const f = fixture(current);
    await expect(clearLocationRecordV2({
      ...f.options, sequenceStore,
      signer: { ...signer, signMessage: (m) => { sequenceStore.set(KEY, 9, "signed-v2"); return signer.signMessage(m); } },
    })).rejects.toMatchObject({ status: 409 });
    expect(f.puts()).toBe(0);

    const cacheStore = createInMemoryRegistryCacheStore();
    const g = fixture(current);
    await expect(clearLocationRecordV2({
      ...g.options, cacheStore,
      signer: { ...signer, signMessage: async (m) => { await cacheStore.delete(KEY); return signer.signMessage(m); } },
    })).rejects.toMatchObject({ status: 409 });
    expect(g.puts()).toBe(0);
  });

  test("a registry that returns 409 to the PUT fails once with no retry and no success", async () => {
    const f = fixture(await populated(4));
    f.rejectPut(409);
    await expect(clearLocationRecordV2(f.options)).rejects.toMatchObject({ status: 409 });
    expect(f.puts()).toBe(1);
  });

  test("a PUT reply that differs from the signed record is not success", async () => {
    const f = fixture(await populated(4));
    f.reply((record) => ({ record: { ...record, updated_at: "2026-11-09T10:00:00.001Z" } }));
    await expect(clearLocationRecordV2(f.options)).rejects.toThrow();
    const g = fixture(await populated(4));
    g.reply(async () => ({ record: await populated(5) }));
    await expect(clearLocationRecordV2(g.options)).rejects.toThrow();
  });

  test("a read-back that is stale, missing, a different signature or another payload is not success", async () => {
    const before = await populated(4);
    for (const view of [
      () => before,
      () => null,
      () => populated(6) as unknown as LocationRecordV2,
    ]) {
      const f = fixture(before);
      f.readBack(view);
      await expect(clearLocationRecordV2(f.options)).rejects.toThrow();
    }
  });

  test("a read-back with the same payload under another signature is not success", async () => {
    const f = fixture(await populated(4));
    let written: LocationRecordV2 | undefined;
    f.beforePut(() => undefined);
    f.reply((record) => { written = record; return { record, status: "updated" }; });
    // Same canonical payload, but signed by the owner at a different time of signing: EIP-191 is deterministic,
    // so a foreign signature can only come from another key and fails verification.
    f.readBack(() => ({ ...written!, signature: "0x" + "11".repeat(65) }));
    await expect(clearLocationRecordV2(f.options)).rejects.toThrow();
  });

  test("an abort after the write is reported as failure, not success", async () => {
    const f = fixture(await populated(4));
    const controller = new AbortController();
    f.beforePut(() => controller.abort());
    await expect(clearLocationRecordV2({ ...f.options, signal: controller.signal })).rejects.toThrow();
  });

  test("a current record older than the remembered sequence or not signed by the owner is refused before any write", async () => {
    const sequenceStore = createInMemoryRegistrySequenceStore();
    sequenceStore.set(KEY, 7, "signed-v2");
    const old = fixture(await populated(4));
    await expect(clearLocationRecordV2({ ...old.options, sequenceStore })).rejects.toThrow("older than remembered");
    expect(old.puts()).toBe(0);

    const forged = fixture({ ...(await populated(4)), signature: await other.signMessage({ message: "forged" }) });
    await expect(clearLocationRecordV2(forged.options)).rejects.toThrow("does not verify");
    expect(forged.puts()).toBe(0);
  });

  test("the payload and signature are exactly what the registry stores", async () => {
    const f = fixture(await populated(4));
    const record = await clearLocationRecordV2(f.options);
    const put = JSON.parse(f.seen.find((s) => s.method === "PUT")!.body!);
    expect(canonicalLocationPayloadV2(put)).toBe(canonicalLocationPayloadV2(record!));
    expect(put.signature).toBe(record!.signature);
  });
});
