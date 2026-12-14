// inspectOwnerRegistryRecord / repairOwnerRegistryRecord: completing an existing owner record that
// is missing account spaces or the encryption node, with the owner's signature and add-only rules
// (mirrors OpenKey's operator repair, apps/api/src/services/account-record-repair.ts).
import { expect, test } from "bun:test";
import { privateKeyToAccount, generatePrivateKey } from "viem/accounts";
import { signLocationRecordV2, verifyLocationRecordV2, type LocationRecordV2, type LocationRecordV2Payload } from "@tinycloud/sdk-core";
import { ed25519 } from "@noble/curves/ed25519";
import { base58btc } from "multiformats/bases/base58";
import type { TinyCloudNode } from "@tinycloud/node-sdk";
import { inspectOwnerRegistryRecord, isRepairSuperset, repairOwnerRegistryRecord } from "../src/registry-publish";

const nodeKey = (fill: number) => `did:key:${base58btc.encode(Uint8Array.of(0xed, 0x01, ...ed25519.getPublicKey(new Uint8Array(32).fill(fill))))}`;
const NODE = { did: nodeKey(7), url: "https://node.test.local" };
const OTHER_NODE = { did: nodeKey(9), url: "https://other-node.test.local" };
const THIRD_NODE = { did: nodeKey(11), url: "https://third-node.test.local" };
const REGISTRY_URL = "http://localhost:12345";
const ONE_ORIGIN = "https://tinycloud.one";
const NAMES = ["default", "applications", "account", "secrets", "public", "agents", "credentials", "files-for-you", "messages"] as const;

function makeOwner() {
  const account = privateKeyToAccount(generatePrivateKey());
  const subject = `did:pkh:eip155:1:${account.address}`;
  // Account space URIs as bootstrapSpaceId builds them (checksummed address).
  const space = (name: string) => `tinycloud:pkh:eip155:1:${account.address}:${name}`;
  // The incident record's space came from node.spaceId, which carries the lowercased address.
  const sessionSpace = (name: string) => `tinycloud:pkh:eip155:1:${account.address.toLowerCase()}:${name}`;
  const sign = (payload: Omit<LocationRecordV2Payload, "version" | "subject" | "updated_at"> & { updated_at?: string }) =>
    signLocationRecordV2({ version: 2, subject, updated_at: "2026-11-30T13:33:48.000Z", ...payload },
      { type: "did:pkh", signMessage: (message) => account.signMessage({ message }) });
  return { account, subject, space, sessionSpace, sign };
}
type Owner = ReturnType<typeof makeOwner>;

/** The 2026-11-30 incident record: only `applications`, no encryption node, sequence 0. */
const incidentRecord = (owner: Owner) => owner.sign({
  nodes: [NODE],
  spaces: [{ space: owner.sessionSpace("applications"), nodes: [{ did: NODE.did, mode: "read-write" }] }],
  encryptionNode: null,
  sequence: 0,
});

const completeRecord = (owner: Owner) => owner.sign({
  nodes: [NODE],
  spaces: NAMES.map((name) => ({ space: owner.space(name), nodes: [{ did: NODE.did, mode: "read-write" as const }] })),
  encryptionNode: NODE.did,
  sequence: 0,
});

/** The registry (seeded with `initial`) and the node identity probes the publisher checks. */
function makeRegistry(initial?: LocationRecordV2) {
  const state = { registered: initial as LocationRecordV2 | undefined, puts: [] as LocationRecordV2[] };
  const fetch: typeof globalThis.fetch = async (input, init) => {
    const url = typeof input === "string" ? input : input instanceof URL ? input.href : input.url;
    for (const node of [NODE, OTHER_NODE, THIRD_NODE]) {
      if (url === `${node.url}/info`) return Response.json({ nodeId: node.did });
      if (url === `${node.url}/.well-known/tinycloud/node-keys`) return Response.json({ nodeDid: node.did });
    }
    if (!url.startsWith(REGISTRY_URL)) return new Response(`unexpected URL ${url}`, { status: 599 });
    if (init?.method === "PUT") {
      const record = JSON.parse(String(init.body)) as LocationRecordV2;
      state.puts.push(record);
      state.registered = record;
      return Response.json({ record, status: "updated" }, { status: 200 });
    }
    if (state.registered) return Response.json({ record: state.registered });
    return Response.json({ error: "location record not found" }, { status: 404 });
  };
  return { state, fetch };
}

function makeNode(owner: Owner, active = NODE): TinyCloudNode {
  return {
    spaceId: owner.sessionSpace("applications"),
    did: owner.subject,
    async activeNodeIdentity() { return { nodeDid: active.did, origin: active.url }; },
  } as unknown as TinyCloudNode;
}

function signer(owner: Owner) {
  let calls = 0;
  return {
    get calls() { return calls; },
    resolve: async () => ({ subject: owner.subject, signMessage: (message: string) => { calls++; return owner.account.signMessage({ message }); } }),
  };
}

const noSigner = async () => { throw new Error("the signer must not be resolved"); };

function repair(owner: Owner, fetch: typeof globalThis.fetch, extra: Partial<Parameters<typeof repairOwnerRegistryRecord>[0]> = {}) {
  return repairOwnerRegistryRecord({
    node: makeNode(owner), subject: owner.subject, origin: ONE_ORIGIN, registryUrl: REGISTRY_URL, fetch,
    resolveSigner: noSigner, ...extra,
  });
}

test("inspect: absent, incomplete, complete and unavailable", async () => {
  const owner = makeOwner();
  const inspect = (fetch: typeof globalThis.fetch, subject = owner.subject, registryUrl: string | null = REGISTRY_URL) =>
    inspectOwnerRegistryRecord({ subject, registryUrl, fetch });

  expect(await inspect(makeRegistry().fetch)).toBe("absent");
  expect(await inspect(makeRegistry(await incidentRecord(owner)).fetch)).toBe("incomplete");
  expect(await inspect(makeRegistry(await completeRecord(owner)).fetch)).toBe("complete");

  // Every space listed, but no encryption node.
  const noEncryption = await owner.sign({
    nodes: [NODE],
    spaces: NAMES.map((name) => ({ space: owner.space(name), nodes: [{ did: NODE.did, mode: "read-write" as const }] })),
    encryptionNode: null, sequence: 0,
  });
  expect(await inspect(makeRegistry(noEncryption).fetch)).toBe("incomplete");

  // A space listed on any node (and with the address in any case) counts as present.
  const spread = await owner.sign({
    nodes: [NODE, OTHER_NODE],
    spaces: NAMES.map((name, i) => ({ space: i % 2 ? owner.sessionSpace(name) : owner.space(name), nodes: [{ did: i % 2 ? OTHER_NODE.did : NODE.did, mode: "read-only" as const }] })),
    encryptionNode: OTHER_NODE.did, sequence: 3,
  });
  expect(await inspect(makeRegistry(spread).fetch)).toBe("complete");

  const cold: typeof globalThis.fetch = async () => new Response("cold", { status: 503 });
  let errors = 0;
  expect(await inspectOwnerRegistryRecord({ subject: owner.subject, registryUrl: REGISTRY_URL, fetch: cold, onError: () => { errors++; } })).toBe("unavailable");
  expect(errors).toBeGreaterThan(0);
  expect(await inspect(makeRegistry().fetch, "did:key:z6MkNotAnOwner")).toBe("unavailable");
  expect(await inspect(makeRegistry().fetch, owner.subject, null)).toBe("unavailable");
});

test("repair of the incident record adds the five missing spaces and the encryption node, sequence 1", async () => {
  const owner = makeOwner();
  const incident = await incidentRecord(owner);
  const registry = makeRegistry(incident);
  const sign = signer(owner);

  expect(await repair(owner, registry.fetch, { resolveSigner: sign.resolve })).toBe("repaired");

  expect(sign.calls).toBe(1);
  expect(registry.state.puts).toHaveLength(1);
  const record = registry.state.puts[0]!;
  expect(await verifyLocationRecordV2(record)).toBe(true);
  expect(record.subject).toBe(owner.subject);
  expect(record.sequence).toBe(1);
  expect(record.nodes).toEqual([NODE]);
  // The existing `applications` entry is kept exactly as it was; the other five are added after it.
  expect(record.spaces).toEqual([
    incident.spaces[0]!,
    ...NAMES.filter((name) => name !== "applications").map((name) => ({ space: owner.space(name), nodes: [{ did: NODE.did, mode: "read-write" }] })),
  ]);
  expect(record.encryptionNode).toBe(NODE.did);

  expect(await inspectOwnerRegistryRecord({ subject: owner.subject, registryUrl: REGISTRY_URL, fetch: registry.fetch })).toBe("complete");
  expect(await repair(owner, registry.fetch)).toBe("already-complete");
  expect(registry.state.puts).toHaveLength(1);
});

test("a complete record: already-complete, nothing signed or written, on any origin", async () => {
  const owner = makeOwner();
  const registry = makeRegistry(await completeRecord(owner));
  for (const origin of [ONE_ORIGIN, "https://chat.example.com", undefined]) {
    expect(await repair(owner, registry.fetch, { origin })).toBe("already-complete");
  }
  expect(registry.state.puts).toHaveLength(0);
});

test("no record: absent, nothing signed or written (ensureOwnerRegistryRecord publishes the first one)", async () => {
  const owner = makeOwner();
  const registry = makeRegistry();
  expect(await repair(owner, registry.fetch)).toBe("absent");
  expect(registry.state.puts).toHaveLength(0);
});

test("any other origin: needs-one before a signer is resolved; OpenKey's refusal is needs-one too", async () => {
  const owner = makeOwner();
  const registry = makeRegistry(await incidentRecord(owner));
  for (const origin of ["https://chat.example.com", "https://tinycloud.one.evil.example", "http://tinycloud.one", undefined]) {
    expect(await repair(owner, registry.fetch, { origin })).toBe("needs-one");
  }
  let errors = 0;
  const refused = await repair(owner, registry.fetch, {
    resolveSigner: async () => ({ subject: owner.subject, signMessage: async () => { throw Object.assign(new Error("refused"), { code: "registry_record_sign_refused" }); } }),
    onError: () => { errors++; },
  });
  expect(refused).toBe("needs-one");
  expect(errors).toBe(0);
  expect(registry.state.puts).toHaveLength(0);
});

test("the record changes between inspection and the signature: aborted, nothing signed or written", async () => {
  const owner = makeOwner();
  const registry = makeRegistry(await incidentRecord(owner));
  // Another client adds a space (sequence 1) while the signer is being resolved.
  const changed = await owner.sign({
    nodes: [NODE],
    spaces: [
      { space: owner.sessionSpace("applications"), nodes: [{ did: NODE.did, mode: "read-write" }] },
      { space: owner.space("photos"), nodes: [{ did: NODE.did, mode: "read-write" }] },
    ],
    encryptionNode: null, sequence: 1,
  });
  const sign = signer(owner);
  let errors = 0;
  const outcome = await repair(owner, registry.fetch, {
    resolveSigner: async () => { registry.state.registered = changed; return sign.resolve(); },
    onError: () => { errors++; },
  });
  expect(outcome).toBe("unavailable");
  expect(errors).toBe(1);
  expect(sign.calls).toBe(0);
  expect(registry.state.puts).toHaveLength(0);
  expect(registry.state.registered).toEqual(changed);
});

test("existing memberships, other nodes and the encryption node are kept exactly as they are", async () => {
  const owner = makeOwner();
  // `default` read-only on NODE and also on OTHER_NODE; `secrets` only on OTHER_NODE; encryption on OTHER_NODE.
  const existing = await owner.sign({
    nodes: [NODE, OTHER_NODE],
    spaces: [
      { space: owner.space("default"), nodes: [{ did: NODE.did, mode: "read-only" }, { did: OTHER_NODE.did, mode: "read-write" }] },
      { space: owner.space("secrets"), nodes: [{ did: OTHER_NODE.did, mode: "read-write" }] },
    ],
    encryptionNode: OTHER_NODE.did, sequence: 4,
  });
  const registry = makeRegistry(existing);
  const sign = signer(owner);
  // Two nodes: the active node must be one of them.
  const outcome = await repair(owner, registry.fetch, { node: makeNode(owner, NODE), resolveSigner: sign.resolve });
  expect(outcome).toBe("repaired");
  const record = registry.state.puts[0]!;
  expect(record.sequence).toBe(5);
  expect(record.nodes).toEqual([NODE, OTHER_NODE]);
  expect(record.encryptionNode).toBe(OTHER_NODE.did);
  expect(record.spaces.slice(0, 2)).toEqual(existing.spaces);
  expect(record.spaces.slice(2)).toEqual(["applications", "account", "public", "agents", "credentials", "files-for-you", "messages"].map((name) => ({ space: owner.space(name), nodes: [{ did: NODE.did, mode: "read-write" }] })));
});

test("only the encryption node missing: it is set, the spaces are unchanged", async () => {
  const owner = makeOwner();
  const existing = await owner.sign({
    nodes: [NODE],
    spaces: NAMES.map((name) => ({ space: owner.space(name), nodes: [{ did: NODE.did, mode: name === "public" ? "read-only" as const : "read-write" as const }] })),
    encryptionNode: null, sequence: 0,
  });
  const registry = makeRegistry(existing);
  expect(await repair(owner, registry.fetch, { resolveSigner: signer(owner).resolve })).toBe("repaired");
  const record = registry.state.puts[0]!;
  expect(record.spaces).toEqual(existing.spaces);
  expect(record.encryptionNode).toBe(NODE.did);
  expect(record.sequence).toBe(1);
});

test("several nodes and the active node is not one of them (or moved): unavailable, no signer", async () => {
  const owner = makeOwner();
  const existing = await owner.sign({
    nodes: [NODE, OTHER_NODE],
    spaces: [{ space: owner.space("applications"), nodes: [{ did: NODE.did, mode: "read-write" }, { did: OTHER_NODE.did, mode: "read-write" }] }],
    encryptionNode: null, sequence: 0,
  });
  const registry = makeRegistry(existing);
  expect(await repair(owner, registry.fetch, { node: makeNode(owner, THIRD_NODE) })).toBe("unavailable");
  expect(await repair(owner, registry.fetch, { node: makeNode(owner, { did: NODE.did, url: "https://moved.test.local" }) })).toBe("unavailable");
  expect(registry.state.puts).toHaveLength(0);
});

test("isRepairSuperset accepts only the current record plus the planned additions", async () => {
  const owner = makeOwner();
  const current = await owner.sign({
    nodes: [NODE, OTHER_NODE],
    spaces: [{ space: owner.space("default"), nodes: [{ did: OTHER_NODE.did, mode: "read-only" }] }],
    encryptionNode: null, sequence: 2,
  });
  const added = [owner.space("account")];
  const good: LocationRecordV2Payload = {
    version: 2, subject: owner.subject, nodes: [NODE, OTHER_NODE],
    spaces: [...current.spaces, { space: added[0]!, nodes: [{ did: NODE.did, mode: "read-write" }] }],
    encryptionNode: NODE.did, updated_at: "2026-11-30T20:00:00.000Z", sequence: 3,
  };
  expect(isRepairSuperset(good, current, NODE, added)).toBe(true);
  const bad: Array<Partial<LocationRecordV2Payload>> = [
    { sequence: 4 },
    { subject: "did:pkh:eip155:1:0x0000000000000000000000000000000000000001" },
    { nodes: [NODE] },
    { nodes: [NODE, { did: OTHER_NODE.did, url: "https://moved.test.local" }] },
    { nodes: [NODE, OTHER_NODE, THIRD_NODE] },
    { spaces: [{ space: owner.space("default"), nodes: [{ did: OTHER_NODE.did, mode: "read-write" }] }, good.spaces[1]!] },
    { spaces: [good.spaces[1]!] },
    { spaces: [...good.spaces, { space: owner.space("photos"), nodes: [{ did: NODE.did, mode: "read-write" }] }] },
    { spaces: [current.spaces[0]!, { space: added[0]!, nodes: [{ did: NODE.did, mode: "read-only" }] }] },
    { spaces: [current.spaces[0]!, { space: added[0]!, nodes: [{ did: NODE.did, mode: "read-write" }, { did: OTHER_NODE.did, mode: "read-write" }] }] },
    { encryptionNode: OTHER_NODE.did },
    { encryptionNode: null },
  ];
  for (const change of bad) expect(isRepairSuperset({ ...good, ...change }, current, NODE, added)).toBe(false);
  // An existing encryption node may not be replaced.
  const withEncryption = { ...current, encryptionNode: OTHER_NODE.did };
  expect(isRepairSuperset({ ...good, encryptionNode: OTHER_NODE.did }, withEncryption, NODE, added)).toBe(true);
  expect(isRepairSuperset(good, withEncryption, NODE, added)).toBe(false);
});
