/*
 * TC-3891: TinyCloud One calls `tcw.ensureOwnerRegistryRecord()` after an OpenKey sign-in. The owner's record is
 * created, owner-signed through OpenKey `signMessage`, only when the registry has none; an existing record is untouched.
 */
import "./support/browserGlobalsShim";
import { afterEach, beforeEach, expect, mock, test } from "bun:test";
import { generatePrivateKey, privateKeyToAccount } from "viem/accounts";
import { ed25519 } from "@noble/curves/ed25519";
import { base58btc } from "multiformats/bases/base58";
import { signLocationRecordV2, verifyLocationRecordV2, type LocationRecordV2 } from "@tinycloud/sdk-core";
import type { TinyCloudWeb as TinyCloudWebType } from "../src/modules/tcw";
import { signedBrowserSession } from "./fixtures/signed-browser-session";

const { TinyCloudWeb } = require("../src/modules/tcw") as { TinyCloudWeb: typeof TinyCloudWebType };

const REGISTRY_URL = "https://registry.test.local";
const ONE_ORIGIN = "https://tinycloud.one";
const nodeKey = (fill: number) => {
  const publicKey = ed25519.getPublicKey(new Uint8Array(32).fill(fill));
  return `did:key:${base58btc.encode(Uint8Array.of(0xed, 0x01, ...publicKey))}`;
};
const NODE = { did: nodeKey(7), url: "https://node.test.local" };
const OTHER_NODE = { did: nodeKey(9), url: "https://other-node.test.local" };

// Bun has no `window`; the SDK reads the page origin from `window.location.origin`.
const globals: { window?: unknown } = globalThis;
let oldWindow: unknown;
let oldFetch: typeof globalThis.fetch;
let registered: LocationRecordV2 | undefined;
let puts: LocationRecordV2[];

beforeEach(() => {
  oldWindow = globals.window;
  oldFetch = globalThis.fetch;
  globals.window = { location: { origin: ONE_ORIGIN } };
  registered = undefined;
  puts = [];
  // The location registry and the node identity probes the publish checks.
  globalThis.fetch = (async (input: RequestInfo | URL, init?: RequestInit) => {
    const url = typeof input === "string" ? input : input instanceof URL ? input.href : input.url;
    for (const node of [NODE, OTHER_NODE]) {
      if (url === `${node.url}/info`) return Response.json({ nodeId: node.did });
      if (url === `${node.url}/.well-known/tinycloud/node-keys`) return Response.json({ nodeDid: node.did });
    }
    if (!url.startsWith(REGISTRY_URL)) return new Response(`unexpected URL ${url}`, { status: 599 });
    if (init?.method === "PUT") {
      const record = JSON.parse(String(init.body)) as LocationRecordV2;
      puts.push(record);
      registered = record;
      return Response.json({ record, status: "created" }, { status: 201 });
    }
    if (registered) return Response.json({ record: registered });
    return Response.json({ error: "location record not found" }, { status: 404 });
  }) as typeof globalThis.fetch;
});

afterEach(() => {
  globals.window = oldWindow;
  globalThis.fetch = oldFetch;
});

/** A TinyCloudWeb signed in at TinyCloud One through OpenKey (iframe mode), as TinyChat's sign-in leaves it. */
function signedInAtOne() {
  const account = privateKeyToAccount(generatePrivateKey());
  const subject = `did:pkh:eip155:1:${account.address}`;
  const space = `tinycloud:pkh:eip155:1:${account.address.toLowerCase()}:default`;
  const signMessage = mock(async (request: { message: string; keyId: string }, _opts?: { mode?: string }) =>
    ({ signature: await account.signMessage({ message: request.message }) }));
  const client = { authorizeTinyCloud: mock(), signMessage, lastAuth: { address: account.address, keyId: "key-1" } };
  const node = {
    address: account.address,
    did: subject,
    spaceId: space,
    session: { address: account.address },
    activeNodeIdentity: async () => ({ nodeDid: NODE.did, origin: NODE.url }),
  };
  const tcw = Object.create(TinyCloudWeb.prototype) as TinyCloudWebType;
  Object.assign(tcw, {
    config: { openkey: { client, mode: "iframe" }, tinycloudRegistryUrl: REGISTRY_URL },
    signOutCount: 0,
    signOutInFlight: 0,
    _node: node,
  });
  return { tcw, account, subject, space, signMessage };
}

test("sign-in on One creates the owner's record when none exists, signed once through OpenKey", async () => {
  const { tcw, account, subject, signMessage } = signedInAtOne();

  expect(await tcw.ensureOwnerRegistryRecord()).toBe("published");

  expect(signMessage).toHaveBeenCalledTimes(1);
  expect(signMessage.mock.calls[0]![0].keyId).toBe("key-1");
  expect(signMessage.mock.calls[0]![1]).toEqual({ mode: "iframe" });
  expect(puts).toHaveLength(1);
  const record = puts[0]!;
  expect(record.version).toBe(2);
  expect(record.subject).toBe(subject);
  expect(record.nodes).toEqual([NODE]);
  // Every account space, not just the session's, so the router can still reach the others.
  expect(record.spaces).toEqual(["default", "applications", "account", "secrets", "public", "agents", "credentials", "files-for-you", "messages"].map((name) => ({
    space: `tinycloud:pkh:eip155:1:${account.address}:${name}`,
    nodes: [{ did: NODE.did, mode: "read-write" }],
  })));
  expect(record.encryptionNode).toBe(NODE.did);
  expect(await verifyLocationRecordV2(record)).toBe(true);

  // A second call (the next sign-in) finds the record and asks for nothing.
  expect(await tcw.ensureOwnerRegistryRecord()).toBe("already-current");
  expect(signMessage).toHaveBeenCalledTimes(1);
  expect(puts).toHaveLength(1);
});

test("an existing record is untouched: no signature, no PUT, the stored record is unchanged", async () => {
  const { tcw, account, subject, space, signMessage } = signedInAtOne();
  const existing = await signLocationRecordV2({
    version: 2,
    subject,
    nodes: [OTHER_NODE],
    spaces: [{ space, nodes: [{ did: OTHER_NODE.did, mode: "read-write" }] }],
    encryptionNode: null,
    updated_at: "2026-11-20T00:00:00.000Z",
    sequence: 0,
  }, { type: "did:pkh", signMessage: (message) => account.signMessage({ message }) });
  registered = existing;

  expect(await tcw.ensureOwnerRegistryRecord()).toBe("already-current");

  expect(signMessage).not.toHaveBeenCalled();
  expect(puts).toHaveLength(0);
  expect(registered).toEqual(existing);
});

/** The 2026-11-30 incident record: the session's `applications` space only, no encryption node. */
async function incidentRecord(account: ReturnType<typeof privateKeyToAccount>, subject: string) {
  return signLocationRecordV2({
    version: 2,
    subject,
    nodes: [NODE],
    spaces: [{ space: `tinycloud:pkh:eip155:1:${account.address.toLowerCase()}:applications`, nodes: [{ did: NODE.did, mode: "read-write" }] }],
    encryptionNode: null,
    updated_at: "2026-11-30T13:33:48.000Z",
    sequence: 0,
  }, { type: "did:pkh", signMessage: (message) => account.signMessage({ message }) });
}

test("an incomplete record is reported, then repaired on One with one OpenKey signature", async () => {
  const { tcw, account, subject, signMessage } = signedInAtOne();
  registered = await incidentRecord(account, subject);

  expect(await tcw.inspectOwnerRegistryRecord()).toBe("incomplete");
  expect(signMessage).not.toHaveBeenCalled();

  expect(await tcw.repairOwnerRegistryRecord()).toBe("repaired");
  expect(signMessage).toHaveBeenCalledTimes(1);
  expect(signMessage.mock.calls[0]![1]).toEqual({ mode: "iframe" });
  expect(puts).toHaveLength(1);
  const record = puts[0]!;
  expect(record.sequence).toBe(1);
  expect(record.spaces.map(({ space }) => space.split(":").pop())).toEqual(["applications", "default", "account", "secrets", "public", "agents", "credentials", "files-for-you", "messages"]);
  expect(record.encryptionNode).toBe(NODE.did);
  expect(await verifyLocationRecordV2(record)).toBe(true);

  expect(await tcw.inspectOwnerRegistryRecord()).toBe("complete");
  expect(await tcw.repairOwnerRegistryRecord()).toBe("already-complete");
  expect(signMessage).toHaveBeenCalledTimes(1);
});

test("repair on a third-party origin: needs-one, nothing signed; signed out: unavailable", async () => {
  const { tcw, account, subject, signMessage } = signedInAtOne();
  registered = await incidentRecord(account, subject);
  globals.window = { location: { origin: "https://chat.example.com" } };

  expect(await tcw.inspectOwnerRegistryRecord()).toBe("incomplete");
  expect(await tcw.repairOwnerRegistryRecord()).toBe("needs-one");
  expect(signMessage).not.toHaveBeenCalled();
  expect(puts).toHaveLength(0);

  (tcw as unknown as { _node: unknown })._node = undefined;
  expect(await tcw.inspectOwnerRegistryRecord()).toBe("unavailable");
  expect(await tcw.repairOwnerRegistryRecord()).toBe("unavailable");
});

async function restoredAtOne() {
  const privateKey = generatePrivateKey();
  const account = privateKeyToAccount(privateKey);
  const persisted = await signedBrowserSession(undefined, privateKey.slice(2));
  const request = mock(async ({ method }: { method: string }) => {
    if (method === "eth_accounts") return [account.address];
    if (method === "eth_chainId") return "0x1";
    throw Object.assign(new Error(`Read-only provider: ${method}`), { code: 4200 });
  });
  const onRegistryPublishError = mock((_error: unknown) => {});
  const save = mock(async () => {});
  const tcw = new TinyCloudWeb({
    ui: false,
    provider: { request },
    autoDiscoverLocalNode: false,
    tinycloudHosts: [NODE.url],
    tinycloudRegistryUrl: REGISTRY_URL,
    sessionStorage: {
      load: async () => ({ ...persisted, tinycloudHosts: [NODE.url] }),
      save,
      clear: async () => {},
    },
    onRegistryPublishError,
  });
  expect(await tcw.restoreSession(account.address)).toMatchObject({ status: "restored" });
  request.mockClear();
  return { tcw, account, request, onRegistryPublishError, save };
}

test("a restored owner can publish with a signer for this call and keep the same session", async () => {
  const { tcw, account, request, save } = await restoredAtOne();
  const session = tcw.session();
  const cid = tcw.accountAuthorizationCid();
  const signer = mock((message: string) => account.signMessage({ message }));

  expect(await tcw.ensureOwnerRegistryRecord({ signer })).toBe("published");
  expect(signer).toHaveBeenCalledTimes(1);
  expect(request).not.toHaveBeenCalled();
  expect(puts).toHaveLength(1);
  expect(puts[0]!.subject).toBe(`did:pkh:eip155:1:${account.address}`);
  expect(await verifyLocationRecordV2(puts[0]!)).toBe(true);
  expect(tcw.session()).toEqual(session);
  expect(tcw.accountAuthorizationCid()).toBe(cid);
  expect(save).not.toHaveBeenCalled();
});

test("a refused publish does not retry or fall back to the wallet; a new call can publish", async () => {
  const { tcw, account, request } = await restoredAtOne();
  const signer = mock((message: string) => account.signMessage({ message })).mockRejectedValueOnce(
    Object.assign(new Error("User rejected the request"), { code: 4001 }),
  );

  expect(await tcw.ensureOwnerRegistryRecord({ signer })).toBe("unavailable");
  expect(signer).toHaveBeenCalledTimes(1);
  expect(request).not.toHaveBeenCalled();
  expect(puts).toHaveLength(0);

  expect(await tcw.ensureOwnerRegistryRecord({ signer })).toBe("published");
  expect(signer).toHaveBeenCalledTimes(2);
  expect(puts).toHaveLength(1);
});

test("a restored read-only provider still cannot publish without an explicit signer", async () => {
  const { tcw, onRegistryPublishError } = await restoredAtOne();

  expect(await tcw.ensureOwnerRegistryRecord()).toBe("unavailable");
  expect(onRegistryPublishError.mock.calls[0]?.[0]).toMatchObject({ code: 4200 });
  expect(puts).toHaveLength(0);
});

test("a signer supplied by a third-party origin is not called", async () => {
  const { tcw, account } = await restoredAtOne();
  globals.window = { location: { origin: "https://chat.example.com" } };
  const signer = mock((message: string) => account.signMessage({ message }));

  expect(await tcw.ensureOwnerRegistryRecord({ signer })).toBe("needs-one");
  expect(signer).not.toHaveBeenCalled();
  expect(puts).toHaveLength(0);
});

/** The two calls that replace an existing record, each on the record it acts on: an incomplete one. */
const REPLACING_CALLS = [
  { name: "repair", call: "repairOwnerRegistryRecord", done: "repaired", spaces: 9 },
  { name: "clear", call: "clearOwnerRegistryRecord", done: "cleared", spaces: 0 },
] as const;

for (const { name, call, done, spaces } of REPLACING_CALLS) {
  test(`${name}: a restored owner signs with a signer for this call and keeps the same session`, async () => {
    const { tcw, account, request, save } = await restoredAtOne();
    registered = await incidentRecord(account, `did:pkh:eip155:1:${account.address}`);
    const session = tcw.session();
    const signer = mock((message: string) => account.signMessage({ message }));

    expect(await tcw[call]({ signer })).toBe(done);
    expect(signer).toHaveBeenCalledTimes(1);
    expect(request).not.toHaveBeenCalled();
    expect(puts).toHaveLength(1);
    expect(puts[0]!.sequence).toBe(1);
    expect(puts[0]!.spaces).toHaveLength(spaces);
    expect(await verifyLocationRecordV2(puts[0]!)).toBe(true);
    expect(tcw.session()).toEqual(session);
    expect(save).not.toHaveBeenCalled();
  });

  test(`${name}: a refused signature writes nothing and does not fall back to the wallet; a new call can write`, async () => {
    const { tcw, account, request, onRegistryPublishError } = await restoredAtOne();
    registered = await incidentRecord(account, `did:pkh:eip155:1:${account.address}`);
    const refused = Object.assign(new Error("User rejected the request"), { code: 4001 });
    const signer = mock((message: string) => account.signMessage({ message })).mockRejectedValueOnce(refused);

    expect(await tcw[call]({ signer })).toBe("unavailable");
    expect(onRegistryPublishError.mock.calls[0]?.[0]).toBe(refused);
    expect(request).not.toHaveBeenCalled();
    expect(puts).toHaveLength(0);

    expect(await tcw[call]({ signer })).toBe(done);
    expect(signer).toHaveBeenCalledTimes(2);
    expect(puts).toHaveLength(1);
  });

  test(`${name}: without a signer the restored read-only provider is asked, and nothing is written`, async () => {
    const { tcw, account, onRegistryPublishError } = await restoredAtOne();
    registered = await incidentRecord(account, `did:pkh:eip155:1:${account.address}`);

    expect(await tcw[call]()).toBe("unavailable");
    expect(onRegistryPublishError.mock.calls[0]?.[0]).toMatchObject({ code: 4200 });
    expect(puts).toHaveLength(0);
  });

  test(`${name}: a signer supplied by a third-party origin is not called`, async () => {
    const { tcw, account } = await restoredAtOne();
    registered = await incidentRecord(account, `did:pkh:eip155:1:${account.address}`);
    globals.window = { location: { origin: "https://chat.example.com" } };
    const signer = mock((message: string) => account.signMessage({ message }));

    expect(await tcw[call]({ signer })).toBe("needs-one");
    expect(signer).not.toHaveBeenCalled();
    expect(puts).toHaveLength(0);
  });
}
