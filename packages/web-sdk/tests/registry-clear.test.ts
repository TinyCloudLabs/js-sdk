import { describe, expect, test } from "bun:test";
import { privateKeyToAccount, generatePrivateKey } from "viem/accounts";
import { signLocationRecordV2, type LocationRecordV2 } from "@tinycloud/sdk-core";
import { ed25519 } from "@noble/curves/ed25519";
import { base58btc } from "multiformats/bases/base58";
import type { TinyCloudNode } from "@tinycloud/node-sdk";
import { clearOwnerRegistryRecord, type EnsureOwnerRegistryRecordOptions } from "../src/registry-publish";

const NODE_DID = `did:key:${base58btc.encode(Uint8Array.of(0xed, 0x01, ...ed25519.getPublicKey(new Uint8Array(32).fill(7))))}`;
const REGISTRY_URL = "http://localhost:12345";
const ONE_ORIGIN = "https://tinycloud.one";
const THIRD_PARTY_ORIGIN = "https://chat.example.com";

const account = privateKeyToAccount(generatePrivateKey());
const SUBJECT = `did:pkh:eip155:1:${account.address}`;
const signer = { type: "did:pkh" as const, signMessage: (message: string) => account.signMessage({ message }) };
const ownerSigner = { subject: SUBJECT, signMessage: signer.signMessage };

type Record = LocationRecordV2;

const populated = (sequence: number) => signLocationRecordV2({
  version: 2, subject: SUBJECT, nodes: [{ did: NODE_DID, url: "https://node.test.local" }],
  spaces: [{ space: `tinycloud:pkh:eip155:1:${account.address.toLowerCase()}:default`, nodes: [{ did: NODE_DID, mode: "read-write" }] }],
  encryptionNode: NODE_DID, sequence, updated_at: "2026-11-08T10:00:00.000Z",
}, signer);
const empty = (sequence: number) => signLocationRecordV2({
  version: 2, subject: SUBJECT, nodes: [], spaces: [], encryptionNode: null, sequence, updated_at: "2026-11-08T10:00:00.000Z",
}, signer);

interface Registry {
  fetch: typeof fetch;
  puts: Record[];
  gets: () => number;
  current: () => Record | null;
  /** Runs before the nth GET (1-based) answers. */
  beforeGet: (n: number, run: () => void) => void;
  reply: (transform: (record: Record) => unknown) => void;
  hideWrite: () => void;
  failWith: (status: number) => void;
}

function makeRegistry(initial: Record | null): Registry {
  let current = initial;
  let gets = 0;
  let transform: ((record: Record) => unknown) | undefined;
  let hidden = false;
  let failing: number | undefined;
  const hooks = new Map<number, () => void>();
  const puts: Record[] = [];
  const fetchFn: typeof fetch = async (input, init) => {
    const url = typeof input === "string" ? input : input instanceof URL ? input.href : input.url;
    if (!url.startsWith(REGISTRY_URL)) return new Response(`unexpected URL ${url}`, { status: 599 });
    if (init?.method === "PUT") {
      const record = JSON.parse(String(init.body)) as Record;
      puts.push(record);
      if (!hidden) current = record;
      return Response.json(transform ? transform(record) : { record, status: "updated" });
    }
    gets++;
    hooks.get(gets)?.();
    if (failing !== undefined) return Response.json({ error: "boom" }, { status: failing });
    return current ? Response.json({ record: current }) : Response.json({ error: "location record not found" }, { status: 404 });
  };
  return {
    fetch: fetchFn, puts, gets: () => gets, current: () => current,
    beforeGet: (n, run) => { hooks.set(n, run); },
    reply: (fn) => { transform = fn; },
    hideWrite: () => { hidden = true; },
    failWith: (status) => { failing = status; },
  };
}

function options(registry: Registry, overrides: Partial<EnsureOwnerRegistryRecordOptions> = {}): EnsureOwnerRegistryRecordOptions {
  return {
    node: { did: SUBJECT } as unknown as TinyCloudNode,
    subject: SUBJECT, origin: ONE_ORIGIN, registryUrl: REGISTRY_URL, fetch: registry.fetch,
    now: () => new Date("2026-11-09T10:00:00.000Z"),
    resolveSigner: async () => ownerSigner,
    ...overrides,
  };
}

describe("clearOwnerRegistryRecord", () => {
  test("TinyCloud One and Home: a populated record is replaced by an empty one at the next sequence", async () => {
    for (const origin of ["https://tinycloud.one", "https://home.tinycloud.xyz"]) {
      const registry = makeRegistry(await populated(2));
      expect(await clearOwnerRegistryRecord(options(registry, { origin }))).toBe("cleared");
      expect(registry.puts).toHaveLength(1);
      expect(registry.puts[0]).toMatchObject({ subject: SUBJECT, version: 2, nodes: [], spaces: [], encryptionNode: null, sequence: 3 });
      expect(registry.current()).toEqual(registry.puts[0]!);
    }
  });

  test("an absent owner is reported from any origin with no signer and no write", async () => {
    for (const origin of [ONE_ORIGIN, THIRD_PARTY_ORIGIN, undefined]) {
      const registry = makeRegistry(null);
      const outcome = await clearOwnerRegistryRecord(options(registry, {
        origin, resolveSigner: async () => { throw new Error("no signer needed"); },
      }));
      expect(outcome).toBe("absent");
      expect(registry.puts).toHaveLength(0);
    }
  });

  test("an already-empty record is a no-op distinct from a clear: no signer, no write", async () => {
    const registry = makeRegistry(await empty(5));
    const outcome = await clearOwnerRegistryRecord(options(registry, {
      origin: THIRD_PARTY_ORIGIN, resolveSigner: async () => { throw new Error("no signer needed"); },
    }));
    expect(outcome).toBe("already-empty");
    expect(registry.puts).toHaveLength(0);
  });

  test("any other origin: a record that needs clearing gets needs-one before a signer is resolved or anything is written", async () => {
    for (const origin of [THIRD_PARTY_ORIGIN, "https://tinycloud.one.evil.example", "http://tinycloud.one", undefined]) {
      const registry = makeRegistry(await populated(2));
      const outcome = await clearOwnerRegistryRecord(options(registry, {
        origin, resolveSigner: async () => { throw new Error("signer must not be resolved"); },
      }));
      expect(outcome).toBe("needs-one");
      expect(registry.puts).toHaveLength(0);
    }
  });

  test("OpenKey's registry-record sign refusal is needs-one with no write", async () => {
    const registry = makeRegistry(await populated(2));
    const errors: unknown[] = [];
    const outcome = await clearOwnerRegistryRecord(options(registry, {
      onError: (e) => errors.push(e),
      resolveSigner: async () => ({ subject: SUBJECT, signMessage: async () => { throw Object.assign(new Error("refused"), { code: "registry_record_sign_refused" }); } }),
    }));
    expect(outcome).toBe("needs-one");
    expect(registry.puts).toHaveLength(0);
    expect(errors).toHaveLength(0);
  });

  test("no signer, a disabled registry and registry errors are unavailable; errors reach onError", async () => {
    const none = makeRegistry(await populated(2));
    expect(await clearOwnerRegistryRecord(options(none, { resolveSigner: async () => undefined }))).toBe("unavailable");
    expect(none.puts).toHaveLength(0);

    const disabled = makeRegistry(await populated(2));
    expect(await clearOwnerRegistryRecord(options(disabled, { registryUrl: null }))).toBe("unavailable");
    expect(disabled.gets()).toBe(0);

    const down = makeRegistry(await populated(2));
    down.failWith(503);
    const errors: unknown[] = [];
    expect(await clearOwnerRegistryRecord(options(down, { onError: (e) => errors.push(e) }))).toBe("unavailable");
    expect(errors).toHaveLength(1);
    expect(down.puts).toHaveLength(0);
  });

  test("a sign-out while the signer is being resolved or the signature is pending is refused before the PUT", async () => {
    for (const phase of ["resolve", "signature"] as const) {
      const registry = makeRegistry(await populated(2));
      let signedIn = true;
      const assertCurrent = () => { if (!signedIn) throw new Error("signed out"); };
      const outcome = await clearOwnerRegistryRecord(options(registry, {
        assertCurrent,
        resolveSigner: async () => {
          if (phase === "resolve") signedIn = false;
          return { subject: SUBJECT, signMessage: async (message) => { if (phase === "signature") signedIn = false; return signer.signMessage(message); } };
        },
      }));
      expect(outcome).toBe("unavailable");
      expect(registry.puts).toHaveLength(0);
    }
  });

  test("a sign-out between review and the signature is refused with nothing signed", async () => {
    const registry = makeRegistry(await populated(2));
    let signedIn = true;
    let resolved = 0;
    // The second GET is the pre-sign re-read that follows onPrepared.
    registry.beforeGet(2, () => { signedIn = false; });
    const outcome = await clearOwnerRegistryRecord(options(registry, {
      assertCurrent: () => { if (!signedIn) throw new Error("signed out"); },
      resolveSigner: async () => { resolved++; return ownerSigner; },
    }));
    expect(outcome).toBe("unavailable");
    expect(resolved).toBe(1);
    expect(registry.puts).toHaveLength(0);
  });

  test("a live record that changes after it was read is not overwritten and not retried", async () => {
    const registry = makeRegistry(await populated(2));
    const newer = await populated(3);
    const base = registry.fetch;
    let gets = 0;
    const racing: typeof fetch = async (input, init) => {
      if (init?.method !== "PUT" && ++gets === 2) {

        return Response.json({ record: newer });
      }
      return base(input, init);
    };
    const outcome = await clearOwnerRegistryRecord(options(registry, { fetch: racing }));
    expect(outcome).toBe("unavailable");
    expect(registry.puts).toHaveLength(0);
  });

  test("a PUT answer that is not the signed record is unavailable, not cleared", async () => {
    const registry = makeRegistry(await populated(2));
    registry.reply(() => ({ record: undefined }));
    expect(await clearOwnerRegistryRecord(options(registry))).toBe("unavailable");
    expect(registry.puts).toHaveLength(1);
  });

  test("an independent read that does not return the written record is unavailable", async () => {
    const registry = makeRegistry(await populated(2));
    registry.hideWrite();
    expect(await clearOwnerRegistryRecord(options(registry))).toBe("unavailable");
    expect(registry.puts).toHaveLength(1);
  });
});
