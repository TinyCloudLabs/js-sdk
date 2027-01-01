import { afterEach, beforeEach, describe, expect, setSystemTime, test } from "bun:test";
import type { PermissionEntry } from "@tinycloud/sdk-core";
import { NodeIdentityMismatchError, NodeNotRespondingError, PartialNodeWriteError, ResourceNotRoutedError } from "@tinycloud/sdk-services";
import {
  CaveatedDelegationUnsupportedError, PermissionNotInManifestError,
  ownerFullAccess, pkhDid, principalDid, registryOwnerKeyV2, signLocationRecordV2,
} from "@tinycloud/sdk-core";
import { NodeWasmBindings } from "./NodeWasmBindings";
import { TinyCloudNode, type DelegateToOptions } from "./TinyCloudNode";
import type { PortableDelegation } from "./delegation";
import { PrivateKeySigner } from "./signers/PrivateKeySigner";
import { unregisteredLocationRegistryResponse } from "./test-support/unregistered-location-registry";

/**
 * The start `delegateTo` signs by default, read from UCANs made by the real signer. The node is a stub of `fetch`.
 * It is signed only when every node the grant is activated on lists the feature.
 */

const REGISTRY_ORIGIN = "https://registry.default-start.test";
const RECIPIENT = "did:key:z6MkhaXgBZDvotDkL5257faiztiGiC2QtKLGpbnnEGta2doK";
const FEATURE = "delegation-inherited-start-v1";
const ENTRY: PermissionEntry = { service: "tinycloud.kv", space: "default", path: "items/", actions: ["tinycloud.kv/get"] };

type NodeConfig = NonNullable<ConstructorParameters<typeof TinyCloudNode>[0]>;
type LocationNode = { did: string; url: string; mode?: "read-only" };

let originalFetch: typeof globalThis.fetch;
/** What the node's `/info` answers, how often it was asked, and how it answers the next `/delegate` calls (then: accepts). */
let info: (url: string) => Response | Promise<Response>;
let infoReads: number;
let answers: ((init: RequestInit) => Response | Promise<Response>)[];
/** The authorization of every `/delegate` call, refused ones included. */
let sent: string[];
/** Every request, the registry's included, as `METHOD url`. */
let requested: string[];
/** Every status and revoke call the node got: where, for which CID, and the authorization. */
let controls: { url: string; cid: string; authorization: string }[];
/** The location records the registry answers with, by owner key; every other owner is unregistered. */
let records: Map<string, Awaited<ReturnType<typeof signLocationRecordV2>>>;
const NODES = [
  { did: "did:key:z6MkhaXgBZDvotDkL5257faiztiGiC2QtKLGpbnnEGta2doK", url: "https://first-node.test" },
  { did: "did:key:z6MkjkxcrsuBXGxVYAZFC1hPUViiRXLC5Kup4G9aBkFoPimV", url: "https://second-node.test" },
] as const;
const [FIRST, SECOND] = NODES;
// The two production names of one node; `fetch` is a stub, nothing leaves the process.
const PRODUCTION = { did: FIRST.did, url: "https://node.tinycloud.xyz" };
const TEE = { did: FIRST.did, url: "https://tee.node.tinycloud.xyz" };
const lists = (...features: string[]) => () => Response.json({ protocol: 1, version: "1.0.0", features });
beforeEach(() => {
  info = lists(FEATURE);
  infoReads = 0;
  answers = [];
  sent = [];
  requested = [];
  controls = [];
  records = new Map();
  originalFetch = globalThis.fetch;
  globalThis.fetch = (async (input: RequestInfo | URL, init?: RequestInit) => {
    requested.push(`${init?.method ?? "GET"} ${String(input)}`);
    const url = String(input);
    const metadata = unregisteredLocationRegistryResponse(input, REGISTRY_ORIGIN, init);
    if (metadata) {
      const record = url.includes("/v2/") && records.get(decodeURIComponent(url.slice(url.lastIndexOf("/") + 1)).toLowerCase());
      return record ? Response.json({ record }) : metadata;
    }
    const nodeId = [...NODES, PRODUCTION, TEE].find((node) => url.startsWith(node.url))?.did;
    if (url.endsWith("/node-keys")) return Response.json({ nodeDid: nodeId });
    if (url.endsWith("/info")) {
      infoReads += 1;
      const { signal } = init!;
      const answer = await Promise.race([
        info(url), new Promise<never>((_, reject) => signal!.addEventListener("abort", () => reject(signal!.reason))),
      ]);
      const date = answer.headers.get("Date");
      return Response.json({ ...await answer.json(), nodeId }, date === null ? {} : { headers: { Date: date } });
    }
    const authorization = new Headers(init?.headers).get("Authorization")!;
    if (url.endsWith("/delegate") && init?.method === "POST") {
      sent.push(authorization);
      return answers.shift()?.(init) ?? Response.json({ activated: ["space"], skipped: [] });
    }
    if (url.endsWith("/delegation/status")) {
      const { cid } = JSON.parse(String(init!.body)) as { cid: string };
      controls.push({ url, cid, authorization });
      return Response.json({ cid, status: "active", exists: true, active: true, revoked: false, expired: false });
    }
    if (url.endsWith("/revoke")) {
      const cid = /ucan:(b[a-z2-7]{58})/.exec(Buffer.from(authorization, "base64url").toString("latin1"))![1]!;
      controls.push({ url, cid, authorization });
      return Response.json({ revoked: true, cid });
    }
    throw new Error(`Unexpected fetch: ${url}`);
  }) as unknown as typeof globalThis.fetch;
});
afterEach(() => {
  globalThis.fetch = originalFetch;
  setSystemTime();
});

const signerOf = (key: string) => new PrivateKeySigner(key.padStart(64, "0"));

/** Registers every space of `key`'s wallet, and its encryption network, on `nodes`. */
async function register(key: string, nodes: readonly LocationNode[]): Promise<void> {
  const signer = signerOf(key);
  const address = await signer.getAddress();
  const subject = pkhDid(address, 1);
  records.set(registryOwnerKeyV2(subject).toLowerCase(), await signLocationRecordV2({
    version: 2, subject, nodes: nodes.map(({ did, url }) => ({ did, url })),
    spaces: ["default", "account", "applications", "public", "secrets"].map((name) => ({
      space: new NodeWasmBindings().makeSpaceId(address, 1, name).toLowerCase(),
      nodes: nodes.map(({ did, mode = "read-write" as const }) => ({ did, mode })),
    })),
    encryptionNode: nodes[0]!.did, updated_at: "2026-10-18T00:00:00.000Z", sequence: 1,
  }, { type: "did:pkh", signMessage: (message) => signer.signMessage(message) }));
}

/** A fresh wallet sign-in. Its spaces are registered on `nodes`; `null` leaves the wallet unregistered. */
async function signedIn(
  key: string,
  access: Partial<NodeConfig> = ownerFullAccess(),
  nodes: readonly LocationNode[] | null = [FIRST],
): Promise<TinyCloudNode> {
  if (nodes) await register(key, nodes);
  else records.delete(registryOwnerKeyV2(pkhDid(await signerOf(key).getAddress(), 1)).toLowerCase());
  const node = new TinyCloudNode({
    tinycloudRegistryUrl: REGISTRY_ORIGIN,
    signer: signerOf(key),
    wasmBindings: new NodeWasmBindings(),
    host: "https://tinycloud.test",
    autoCreateSpace: false,
    ...access,
  } as NodeConfig);
  await node.signIn();
  await node.waitForAccountRegistrySync();
  sent = [];
  requested = [];
  infoReads = 0;
  return node;
}

/** `owner`'s session in another instance, as the CLI restores it; without a signer unless `config` names one. */
async function restoredFrom(owner: TinyCloudNode, config: Partial<NodeConfig> = {}): Promise<TinyCloudNode> {
  const host = config.host ?? "https://tinycloud.test";
  const restored = new TinyCloudNode({ tinycloudRegistryUrl: REGISTRY_ORIGIN, wasmBindings: new NodeWasmBindings(), ...config, host } as NodeConfig);
  await restored.restoreSession({ ...owner.restorableSession!, tinycloudHosts: [host] });
  return restored;
}

const payload = (authorization: string): { iss: string; nbf?: number; exp: number; prf: string[] } =>
  JSON.parse(Buffer.from(authorization.split(".")[1]!, "base64url").toString());
const signed = (delegation: PortableDelegation) => payload(delegation.delegationHeader.Authorization);

const NARROW: Partial<NodeConfig> = { prefix: "default", defaultActions: { capabilities: { "": ["tinycloud.capabilities/read"] } } };

/** A holder whose own session has no KV access, with `received` installed: it can pass on only what it received. */
async function holderOf(start?: Date): Promise<{ holder: TinyCloudNode; received: PortableDelegation }> {
  const owner = await signedIn("1");
  const holder = await signedIn("2", NARROW);
  const { delegation: received } = await grant(owner, principalDid(holder.sessionDid), ENTRY, start && { notBefore: start });
  await holder.useRuntimeDelegation(received);
  sent = [];
  return { holder, received };
}

async function grant(node: TinyCloudNode, to: string, entry: PermissionEntry, options?: DelegateToOptions) {
  const before = Math.floor(Date.now() / 1000);
  const { delegation } = await node.delegateTo(to, [entry], { expiry: "1h", ...options });
  return { delegation, before, after: Math.floor(Date.now() / 1000) };
}

describe("default grant start, as signed", () => {
  test("a grant carries nbf 60 seconds before it was made; an explicit start replaces it", async () => {
    const owner = await signedIn("1");
    const { delegation, before, after } = await grant(owner, RECIPIENT, ENTRY);
    const { nbf } = signed(delegation);
    expect(Number.isInteger(nbf)).toBe(true);
    expect(nbf!).toBeGreaterThanOrEqual(before - 60);
    expect(nbf!).toBeLessThanOrEqual(after - 60);

    const explicit = await grant(owner, RECIPIENT, ENTRY, { notBefore: new Date((before - 600) * 1000) });
    expect(signed(explicit.delegation).nbf).toBe(before - 600);
  });

  test("a grant passed on does not start before the grant received, unless the caller says so", async () => {
    const start = Math.floor(Date.now() / 1000) - 5;
    const { holder, received } = await holderOf(new Date(start * 1000));
    const entry = { ...ENTRY, space: received.spaceId };
    const passedOn = await grant(holder, RECIPIENT, entry, { expiry: "10m" });
    expect(signed(passedOn.delegation).prf).toEqual([received.cid]);
    expect(signed(passedOn.delegation).nbf).toBe(start);
    // Signed as given, not moved to the received grant's start: the node refuses it.
    const earlier = await grant(holder, RECIPIENT, entry, { expiry: "10m", notBefore: new Date((start - 300) * 1000) });
    expect(signed(earlier.delegation).nbf).toBe(start - 300);
  });
});

describe("status and revoke of a grant with a default start", () => {
  test("on a single node, both calls name its CID there", async () => {
    const owner = await signedIn("1");
    const { delegation } = await grant(owner, RECIPIENT, ENTRY);
    expect(signed(delegation)).toHaveProperty("nbf");
    expect(requested.filter((request) => request.startsWith("POST "))).toEqual([`POST ${FIRST.url}/delegate`]);

    const status = await owner.getDelegationStatus(delegation.cid);
    const receipt = await owner.revokeDelegation(delegation.cid);
    expect(status.ok && status.data.status).toBe("active");
    expect(receipt.ok && receipt.data).toEqual({ revoked: true, cid: delegation.cid });
    expect(controls.map(({ url, cid }) => ({ url, cid }))).toEqual([
      { url: `${FIRST.url}/delegation/status`, cid: delegation.cid }, { url: `${FIRST.url}/revoke`, cid: delegation.cid },
    ]);
    // The node answers a status call from the key that issued the grant.
    expect(principalDid(payload(controls[0]!.authorization).iss)).toBe(principalDid(signed(delegation).iss));
  });
});

const encryptionNetwork = (owner: TinyCloudNode): PermissionEntry => {
  const [, , , chain, address] = owner.restorableSession!.spaceId.split(":");
  return { service: "tinycloud.encryption", path: `urn:tinycloud:encryption:did:pkh:eip155:${chain}:${address}:default`, actions: ["tinycloud.encryption/decrypt"] };
};

/** Makes `node` see `destinations` for every resource. */
function routed(node: TinyCloudNode, destinations: { url: string; nodeDid: string }[]): TinyCloudNode {
  (Reflect.get(node, "auth") as { resolveResourceDestinations: () => Promise<unknown> }).resolveResourceDestinations = async () => destinations;
  return node;
}

describe("the nodes a default start depends on", () => {
  const UNREGISTERED = "https://tinycloud.test";
  const cases: [string, () => Promise<[TinyCloudNode, PermissionEntry[]]>, nodes: string[]][] = [
    ["a signed-in session on one registered node", async () => [await signedIn("1"), [ENTRY]], [FIRST.url]],
    ["a restored session without a wallet", async () => [await restoredFrom(await signedIn("1")), [ENTRY]], [FIRST.url]],
    ["a restored session with another wallet", async () => [await restoredFrom(await signedIn("1"), { signer: signerOf("2") }), [ENTRY]], [FIRST.url]],
    ["no registry record", async () => [await signedIn("1", undefined, null), [ENTRY]], [UNREGISTERED]],
    ["a restored session without a registry record", async () => [await restoredFrom(await signedIn("1", undefined, null)), [ENTRY]], [UNREGISTERED]],
    ["several destinations", async () => [await signedIn("1", undefined, NODES), [ENTRY]], [FIRST.url, SECOND.url]],
    ["a vault path, at the other URL of the same node", async () => [await signedIn("1", undefined, [PRODUCTION]), [{ ...ENTRY, path: "vault/items" }]], [TEE.url]],
    ["another space of the wallet", async () => [await signedIn("1"), [{ ...ENTRY, space: "secrets", path: "vault/secrets/" }]], [FIRST.url]],
    ["an encryption network", async () => { const owner = await signedIn("1"); return [owner, [encryptionNetwork(owner)]]; }, [FIRST.url]],
    ["an encryption network on another node than the space", async () => {
      const owner = await signedIn("1", undefined, [PRODUCTION]);
      return [owner, [ENTRY, encryptionNetwork(owner)]];
    }, [PRODUCTION.url, TEE.url]],
    ["a received grant passed on", async () => { const { holder, received } = await holderOf(); return [holder, [{ ...ENTRY, space: received.spaceId }]]; }, [FIRST.url]],
  ];
  for (const [name, make, nodes] of cases) {
    test(name, async () => {
      const [node, entries] = await make();
      const delegate = async (options: DelegateToOptions = {}) => {
        requested = [];
        const { delegation } = await node.delegateTo(RECIPIENT, entries, { expiry: "10m", ...options });
        return signed(delegation);
      };
      const origins = (method: string, path: string) =>
        [...new Set(requested.filter((request) => request.startsWith(`${method} `) && request.endsWith(path)).map((request) => new URL(request.slice(method.length + 1)).origin))];

      // All of them list it: exactly these are asked, and the grant is sent to each of them once.
      info = lists(FEATURE);
      expect(await delegate()).toHaveProperty("nbf");
      expect(origins("GET", "/info")).toEqual(nodes);
      expect(requested.filter((request) => request.startsWith("POST "))).toEqual(nodes.map((url) => `POST ${url}/delegate`));

      // One of them is old, whichever it is.
      for (const old of nodes) {
        info = (url) => (url.startsWith(old) ? lists("encryption") : lists(FEATURE))();
        expect(await delegate()).not.toHaveProperty("nbf");
        expect(origins("POST", "/delegate")).toEqual(nodes);
      }

      // An explicit start does not depend on them.
      const notBefore = new Date(Math.floor(Date.now() / 1000) * 1000);
      expect((await delegate({ notBefore })).nbf).toBe(notBefore.getTime() / 1000);
    });
  }

  test("a node the registry lists as read-only for the space gets no default start, though it lists the feature", async () => {
    const owner = await signedIn("1", undefined, [FIRST, { ...SECOND, mode: "read-only" }]);
    for (const node of [owner, await restoredFrom(owner)]) {
      requested = [];
      const { delegation } = await grant(node, RECIPIENT, ENTRY);
      expect(signed(delegation)).not.toHaveProperty("nbf");
      // It still gets the grant, as before.
      expect(requested.filter((request) => request.startsWith("POST "))).toEqual(NODES.map(({ url }) => `POST ${url}/delegate`));
      expect(signed((await grant(node, RECIPIENT, ENTRY, { notBefore: new Date() })).delegation)).toHaveProperty("nbf");
    }
  });

  test("a node that is read-only, or whose list is missing or cannot be read, gets no default start", async () => {
    for (const nodes of [[FIRST], null]) {
      const owner = await signedIn("1", undefined, nodes);
      for (const answer of [
        () => Response.json({ protocol: 1, version: "1.0.0" }),
        () => Response.json({ protocol: 1, version: "1.0.0", features: { [FEATURE]: true } }),
        () => Response.json({ protocol: 1, version: "1.0.0", features: [FEATURE], mode: "read-only" }),
        () => Response.json(null),
        () => new Response("not JSON"),
        () => Promise.reject(new Error("offline")),
      ]) {
        info = () => {
          // Only the read before signing gets `answer`: a registered node that stays unreadable refuses the activation as well.
          info = lists(FEATURE);
          return answer();
        };
        expect(signed((await grant(owner, RECIPIENT, ENTRY)).delegation)).not.toHaveProperty("nbf");
      }
      info = lists(FEATURE);
      expect(signed((await grant(owner, RECIPIENT, ENTRY)).delegation)).toHaveProperty("nbf");
    }
  });

  test("an unregistered node that speaks another protocol version gets no default start", async () => {
    const owner = await signedIn("1", undefined, null);
    info = () => Response.json({ protocol: 999, version: "9", features: [FEATURE] });
    expect(signed((await grant(owner, RECIPIENT, ENTRY)).delegation)).not.toHaveProperty("nbf");
  });

  test("a registered node that answers under another identity gets no default start, and no grant", async () => {
    const owner = routed(await signedIn("1"), [{ url: FIRST.url, nodeDid: SECOND.did }]);
    await expect(owner.delegateTo(RECIPIENT, [ENTRY])).rejects.toBeInstanceOf(NodeIdentityMismatchError);
    expect(sent).toEqual([]);
  });

  test("one URL under two identities gets no default start", async () => {
    const owner = routed(await signedIn("1"), [{ url: FIRST.url, nodeDid: FIRST.did }, { url: FIRST.url, nodeDid: SECOND.did }]);
    expect(signed((await grant(owner, RECIPIENT, ENTRY)).delegation)).not.toHaveProperty("nbf");
  });

  test("the list from sign-in does not stand in for a node that no longer lists it", async () => {
    for (const nodes of [[FIRST], null]) {
      info = lists(FEATURE);
      const owner = await signedIn("1", undefined, nodes);
      info = lists();
      expect(signed((await grant(owner, RECIPIENT, ENTRY)).delegation)).not.toHaveProperty("nbf");
    }
  });

  test("several nodes are asked at the same time", async () => {
    const owner = await signedIn("1", undefined, NODES);
    const waiting: (() => void)[] = [];
    // Neither answers before both have been asked.
    info = () => new Promise((resolve) => {
      waiting.push(() => resolve(lists(FEATURE)()));
      if (waiting.length === NODES.length) {
        info = lists(FEATURE);
        for (const answer of waiting) answer();
      }
    });
    expect(signed((await grant(owner, RECIPIENT, ENTRY)).delegation)).toHaveProperty("nbf");
  });
});

describe("what is asked before a grant is signed", () => {
  test("submission uses the pinned plan without resolving acceptDestination again", async () => {
    let allowed = true;
    const accepted: string[] = [];
    const owner = await signedIn("1", { ...ownerFullAccess(), acceptDestination: (url) => {
      accepted.push(url);
      return allowed;
    } });
    accepted.length = 0;
    info = () => {
      allowed = false;
      return lists(FEATURE)();
    };
    const { delegation } = await grant(owner, RECIPIENT, ENTRY);
    // Not again after the node was asked.
    expect(accepted).toEqual([FIRST.url]);
    expect(requested.filter((request) => request.startsWith("POST "))).toEqual([`POST ${FIRST.url}/delegate`]);
    expect(signed(delegation)).toHaveProperty("nbf");
  });

  test("an explicit start does not make the node be asked for its features first", async () => {
    const owner = await signedIn("1");
    await grant(owner, RECIPIENT, ENTRY, { notBefore: new Date() });
    // The identity check of the activation itself.
    expect(infoReads).toBe(1);
  });

  test("a sign-out while the node is being asked stops the grant before anything is signed", async () => {
    const owner = await signedIn("1");
    let answer!: (response: Response) => void;
    const asked = new Promise<void>((resolveAsked) => {
      info = () => new Promise((resolve) => { answer = resolve; resolveAsked(); });
    });
    const pending = owner.delegateTo(RECIPIENT, [ENTRY], { expiry: "1h" }).catch((error: Error) => error);
    await asked;
    await owner.signOut();
    answer(lists(FEATURE)());
    expect(await pending).toBeInstanceOf(Error);
    expect(sent).toEqual([]);
  });

  test("a new sign-in asks again", async () => {
    const node = await signedIn("1");
    const probes = () => Reflect.get(node, "_nodeFeatureProbes") as Map<string, unknown>;
    probes().set("https://other-node.test", Promise.resolve([]));
    await node.signIn();
    expect([...probes().keys()]).toEqual([]);
  });
});

/** Both signing paths: the session's own access, and a received grant. */
async function paths(): Promise<[string, TinyCloudNode, PermissionEntry, string | undefined][]> {
  const { holder, received } = await holderOf(new Date(Date.now() - 5_000));
  return [["session", await signedIn("1"), ENTRY, undefined], ["runtime", holder, { ...ENTRY, space: received.spaceId }, received.cid]];
}

describe("a grant prepared through onPrepared", () => {
  test("it runs once for the exact grant submitted and returned, on both paths", async () => {
    for (const [name, node, entry, parent] of await paths()) {
      const prepared: PortableDelegation[] = [];
      sent = [];
      const { delegation } = await node.delegateTo(RECIPIENT, [entry], { expiry: "10m", onPrepared: async (made) => { prepared.push(made); } });
      expect({ name, prepared: prepared.length, submitted: sent.length }).toEqual({ name, prepared: 1, submitted: 1 });
      expect(prepared[0]).toBe(delegation);
      expect(sent).toEqual([delegation.delegationHeader.Authorization]);
      expect(signed(delegation)).not.toHaveProperty("nbf");
      if (parent !== undefined) expect(signed(delegation).prf).toEqual([parent]);
    }
  });

  test("an explicit start survives preparation and submission", async () => {
    for (const [, node, entry] of await paths()) {
      let prepared: PortableDelegation | undefined;
      const notBefore = new Date();
      sent = [];
      const { delegation } = await node.delegateTo(RECIPIENT, [entry], {
        expiry: "10m", notBefore, onPrepared: async (made) => { prepared = made; },
      });
      expect(prepared).toBe(delegation);
      expect(sent).toEqual([delegation.delegationHeader.Authorization]);
      expect(signed(delegation).nbf).toBe(Math.floor(notBefore.getTime() / 1000));
    }
  });

  test("the node is not asked before preparing", async () => {
    const owner = await signedIn("1");
    let readsAtPrepare: number | undefined;
    const { delegation } = await grant(owner, RECIPIENT, ENTRY, { onPrepared: async () => { readsAtPrepare = infoReads; } });
    expect(readsAtPrepare).toBe(0);
    expect(signed(delegation)).not.toHaveProperty("nbf");
  });
});

describe("one prepared grant on activation failure", () => {
  const unavailable = (url: string) => new NodeNotRespondingError([url], new Error("offline"));
  /** The error `delegateTo` rejects with when sending its grant throws `failure`, and the tokens it sent. */
  async function failWith(node: TinyCloudNode, entry: PermissionEntry, failure: Error) {
    const submitted: string[] = [];
    const submit = Reflect.get(node, "submitActivationPlan");
    Reflect.set(node, "submitActivationPlan", async ({ Authorization }: { Authorization: string }) => {
      submitted.push(Authorization);
      throw failure;
    });
    try {
      const error = await node.delegateTo(RECIPIENT, [entry], { expiry: "10m" }).catch((thrown: Error) => thrown) as Error;
      return { error, submitted };
    } finally {
      Reflect.set(node, "submitActivationPlan", submit);
    }
  }

  test("an uncertain outcome names the CID in a new error of the same type and leaves the thrown one alone", async () => {
    for (const [, node, entry] of await paths()) {
      for (const failure of [
        unavailable(FIRST.url),
        new PartialNodeWriteError([FIRST.url], [{ url: SECOND.url, cause: unavailable(SECOND.url) }]),
        new ResourceNotRoutedError(entry.space!),
        new DOMException("The operation was aborted.", "AbortError"),
      ]) {
        const { message } = failure;
        const { error, submitted } = await failWith(node, entry, failure);
        expect(submitted).toHaveLength(1);
        expect(error).not.toBe(failure);
        expect(error.constructor).toBe(failure.constructor);
        expect(error.name).toBe(failure.name);
        expect((error as { cause?: unknown }).cause).toBe(failure);
        expect(error.message).toStartWith(message);
        expect(error.message).toContain(`${node.computeDelegationCid(submitted[0]!)} may already be active`);
        expect(failure.message).toBe(message);
        expect(Bun.inspect(error, { depth: 20 })).not.toContain(submitted[0]!);
        if (failure instanceof PartialNodeWriteError) {
          expect((error as PartialNodeWriteError).succeeded).toBe(failure.succeeded);
          expect((error as PartialNodeWriteError).failed).toBe(failure.failed);
        }
        if (failure instanceof ResourceNotRoutedError) expect((error as ResourceNotRoutedError).resource).toBe(failure.resource);
        if (failure instanceof NodeNotRespondingError) expect((error as NodeNotRespondingError).hosts).toBe(failure.hosts);
      }
    }
  });

  test("any other failure is the caller's, unchanged", async () => {
    const owner = await signedIn("1");
    for (const failure of [new NodeIdentityMismatchError(FIRST.url, FIRST.did, SECOND.did), new TypeError("unrelated")]) {
      const { message } = failure;
      const { error } = await failWith(owner, ENTRY, failure);
      expect(error).toBe(failure);
      expect(error.message).toBe(message);
    }
    answers = [() => new Response("no", { status: 403 })];
    const refused = await owner.delegateTo(RECIPIENT, [ENTRY]).catch((error: Error) => error) as Error;
    expect(refused.message).toBe("Failed to activate delegation with host: 403 - no");
  });

  test("a server error, after which the node may hold the grant, names its CID", async () => {
    const owner = await signedIn("1");
    answers = [() => new Response("busy", { status: 503 })];
    const error = await owner.delegateTo(RECIPIENT, [ENTRY]).catch((thrown: Error) => thrown) as Error;
    expect(error.message).toStartWith("Failed to activate delegation with host: 503 - busy");
    expect(error.message).toContain(owner.computeDelegationCid(sent[0]!));
    expect(sent).toHaveLength(1);
  });

  test("a node that accepts the grant but skips a space of it: the error names the CID", async () => {
    // With a registry record the skip is a routing fault; without one `requireActivation` reports it.
    for (const nodes of [[FIRST], null]) {
      const owner = await signedIn("1", undefined, nodes);
      const { spaceId } = owner.restorableSession!;
      answers = [() => Response.json({ activated: [], skipped: [spaceId] })];
      const error = await owner.delegateTo(RECIPIENT, [ENTRY], { requireActivation: true }).catch((thrown: Error) => thrown) as Error;
      expect(error.message).toContain(owner.computeDelegationCid(sent[0]!));
      expect(sent).toHaveLength(1);
      if (nodes) {
        expect(error).toBeInstanceOf(ResourceNotRoutedError);
        expect((error as { cause?: unknown }).cause).toBeInstanceOf(ResourceNotRoutedError);
      } else {
        expect(error.message).toStartWith(`Failed to activate delegation with host: the node skipped ${spaceId}`);
        expect((error as { cause?: { skipped?: string[] } }).cause?.skipped).toEqual([spaceId]);
      }
    }
  });

  test("a failure before anything was sent names no grant", async () => {
    let allowed = true;
    const owner = await signedIn("1", { ...ownerFullAccess(), acceptDestination: () => allowed });
    allowed = false;
    for (const options of [{}, { notBefore: new Date() }]) {
      const error = await owner.delegateTo(RECIPIENT, [ENTRY], options).catch((thrown: Error) => thrown) as Error;
      expect(error).toBeInstanceOf(ResourceNotRoutedError);
      expect(error.message).not.toContain("may already be active");
    }
    expect(sent).toEqual([]);
  });

  test("a sign-out while the grant is being submitted is still an AbortError, and names the CID", async () => {
    const owner = await signedIn("1");
    let signOut: Promise<void> | undefined;
    answers = [(init) => new Promise((_, reject) => {
      init.signal!.addEventListener("abort", () => reject(init.signal!.reason));
      signOut = owner.signOut();
    })];
    const error = await owner.delegateTo(RECIPIENT, [ENTRY]).catch((thrown: Error) => thrown) as Error;
    await signOut;
    expect(error.name).toBe("AbortError");
    expect((error as { cause?: Error }).cause?.name).toBe("AbortError");
    expect(error.message).toContain(owner.computeDelegationCid(sent[0]!));
  });

  test("a sign-out after a node accepted the grant, or answered with a server error, keeps that outcome", async () => {
    for (const [nodes, status] of [[[FIRST], 200], [[FIRST], 503], [NODES, 200]] as const) {
      const owner = await signedIn("1", undefined, nodes);
      let signOut: Promise<void> | undefined;
      answers = [async () => {
        const aborted = new Promise((resolve) => (Reflect.get(owner, "_serviceGraph") as { signal: AbortSignal }).signal.addEventListener("abort", resolve));
        signOut = owner.signOut();
        await aborted;
        return Response.json({ activated: [], skipped: [] }, { status });
      }];
      const error = await owner.delegateTo(RECIPIENT, [ENTRY]).catch((thrown: Error) => thrown) as Error;
      await signOut;
      expect(error.message).toContain(owner.computeDelegationCid(sent[0]!));
      if (nodes.length === 1) {
        expect(error.message).toContain("Service graph has been retired");
        continue;
      }
      expect(error).toBeInstanceOf(PartialNodeWriteError);
      expect((error as PartialNodeWriteError).succeeded).toEqual([FIRST.url]);
      expect((error as PartialNodeWriteError).failed.map(({ url, cause }) => [url, (cause as Error).name])).toEqual([[SECOND.url, "AbortError"]]);
    }
  });

  test("a partial failure keeps both destinations and the one prepared grant", async () => {
    const owner = await signedIn("1", undefined, NODES);
    const accepts = () => Response.json({ activated: [], skipped: [] });
    const fails = () => { throw new Error("offline"); };
    for (const [order, holds] of [[[accepts, fails], 0], [[fails, accepts], 1]] as const) {
      let prepared: PortableDelegation | undefined;
      sent = [];
      answers = [...order];
      const error = await owner.delegateTo(RECIPIENT, [ENTRY], {
        expiry: "1h", notBefore: new Date(), onPrepared: async (made) => { prepared = made; },
      }).catch((thrown: Error) => thrown) as PartialNodeWriteError;
      expect(error).toBeInstanceOf(PartialNodeWriteError);
      expect(error.succeeded).toEqual([NODES[holds].url]);
      expect(error.failed.map(({ url }) => url)).toEqual([NODES[1 - holds]!.url]);
      expect(error.message).toContain(prepared!.cid);
      expect(sent).toEqual([prepared!.delegationHeader.Authorization, prepared!.delegationHeader.Authorization]);
    }
  });

  test("createDelegation submits only one grant", async () => {
    const owner = await signedIn("1");
    answers = [() => { throw new Error("offline"); }];
    await expect(owner.createDelegation({
      delegateDID: RECIPIENT, path: "items/", actions: ["tinycloud.kv/get"], expiryMs: 3600_000,
    })).rejects.toBeInstanceOf(NodeNotRespondingError);
    expect(sent).toHaveLength(1);
  });
});

describe("the authority chosen for a grant, while a node is asked", () => {
  /** Holds the next `/info` back until `release`; later ones answer at once. */
  const holdInfo = () => {
    const asked = Promise.withResolvers<void>();
    const answer = Promise.withResolvers<void>();
    info = async () => {
      info = lists(FEATURE);
      asked.resolve();
      await answer.promise;
      return lists(FEATURE)();
    };
    return { asked: asked.promise, release: answer.resolve };
  };
  const outcomeOf = (node: TinyCloudNode, entry: PermissionEntry) =>
    grant(node, RECIPIENT, entry).then(({ delegation }) => delegation, (thrown: Error) => thrown);
  const REPLACED = "Service graph has been retired: its session was replaced or signed out.";

  test("a second sign-in: nothing is signed or sent once its session is the current one", async () => {
    const owner = await signedIn("1");
    const first = owner.session;
    const { asked, release } = holdInfo();
    const outcome = outcomeOf(owner, ENTRY);
    await asked;
    // The second sign-in activates its session before it retires what belongs to the first.
    let inWindow: { replaced: boolean; graph: boolean; sent: number } | undefined;
    const graph = Reflect.get(owner, "_serviceGraph");
    answers = [async () => {
      release();
      await outcome;
      inWindow = { replaced: owner.session !== first, graph: Reflect.get(owner, "_serviceGraph") === graph, sent: sent.length };
      return Response.json({ activated: [owner.session!.spaceId], skipped: [] });
    }];
    await owner.signIn();
    // Only the second sign-in's own activation.
    expect(inWindow).toEqual({ replaced: true, graph: true, sent: 1 });
    expect(((await outcome) as Error).message).toBe(REPLACED);
    // The next call uses the new session.
    const { delegation } = await grant(owner, RECIPIENT, ENTRY);
    expect(signed(delegation).prf).toEqual([owner.session!.delegationCid]);
  });

  test("the received grant removed: nothing is signed or sent, though the session is still the same", async () => {
    const { holder, received } = await holderOf();
    const session = holder.session;
    const { asked, release } = holdInfo();
    const outcome = outcomeOf(holder, { ...ENTRY, space: received.spaceId });
    await asked;
    // A sign-in that waits for its wallet has removed the grants and not yet replaced the session.
    const signer = Reflect.get(holder, "signer") as PrivateKeySigner;
    const signMessage = signer.signMessage.bind(signer);
    let inWindow: { same: boolean; sent: number } | undefined;
    signer.signMessage = async (message) => {
      release();
      await outcome;
      inWindow ??= { same: holder.session === session, sent: sent.length };
      return signMessage(message);
    };
    await holder.signIn();
    expect(inWindow).toEqual({ same: true, sent: 0 });
    expect(((await outcome) as Error).message).toBe(REPLACED);
  });

  test("unchanged, or the same received grant installed again: signed with a start", async () => {
    const owner = await signedIn("1");
    const { holder, received } = await holderOf();
    for (const [node, entry, parent, meanwhile] of [
      [owner, ENTRY, owner.session!.delegationCid, async () => {}],
      [holder, { ...ENTRY, space: received.spaceId }, received.cid, async () => {}],
      [holder, { ...ENTRY, space: received.spaceId }, received.cid, () => holder.useRuntimeDelegation(received)],
    ] as const) {
      const { asked, release } = holdInfo();
      const outcome = outcomeOf(node, entry);
      await asked;
      await meanwhile();
      release();
      const delegation = await outcome as PortableDelegation;
      expect(signed(delegation).prf).toEqual([parent]);
      expect(signed(delegation)).toHaveProperty("nbf");
    }
  });
});

describe("time and clocks", () => {
  const SLOW_MS = 5_000;
  /** The next `/info` answers `answer` after {@link SLOW_MS} on a clock that otherwise stands still; later ones answer at once. */
  const slowly = (answer: () => Response | Promise<Response>) => () => {
    setSystemTime(new Date(Date.now() + SLOW_MS));
    info = lists(FEATURE);
    return answer();
  };
  const freeze = () => {
    const ms = Math.ceil(Date.now() / 1000) * 1000;
    setSystemTime(new Date(ms));
    return ms / 1000;
  };
  const OFFLINE = () => Promise.reject(new Error("offline"));
  const never = () => new Promise<Response>(() => {});

  test("asking never moves the expiry, whatever the node answers", async () => {
    const owner = await signedIn("1");
    for (const [answer, starts] of [[lists(FEATURE), true], [lists(), false], [OFFLINE, false]] as const) {
      const asked = freeze();
      info = slowly(answer);
      const { delegation } = await owner.delegateTo(RECIPIENT, [ENTRY], { expiry: "10m" });
      expect(signed(delegation).exp).toBe(asked + 600);
      expect(signed(delegation).nbf).toBe(starts ? asked + SLOW_MS / 1000 - 60 : undefined);
      setSystemTime();
    }
  });

  test("a node that does not answer in time does not hold up the grant: it is sent without a start", async () => {
    // A registered node answers the identity check that comes with sending; one without a record is not asked again.
    for (const nodes of [[FIRST], null]) {
      const owner = await signedIn("1", undefined, nodes);
      info = nodes === null ? never : () => { info = lists(FEATURE); return never(); };
      const begun = performance.now();
      const { delegation } = await grant(owner, RECIPIENT, ENTRY);
      expect(performance.now() - begun).toBeLessThan(4_000);
      expect(signed(delegation)).not.toHaveProperty("nbf");
      expect(sent).toEqual([delegation.delegationHeader.Authorization]);
    }
  }, 15_000);

  test("with less than a minute to its end, a grant is sent without asking", async () => {
    const owner = await signedIn("1", undefined, null);
    info = never;
    for (const expiry of [1_000, 30_000, 59_000]) {
      const { delegation } = await owner.delegateTo(RECIPIENT, [ENTRY], { expiry });
      expect(signed(delegation)).not.toHaveProperty("nbf");
    }
    expect(infoReads).toBe(0);
    expect(sent).toHaveLength(3);
  });

  test("near the end of the session or of the grant it is under, a grant is sent without asking", async () => {
    const short = await signedIn("3", { ...ownerFullAccess(), sessionExpirationMs: 10 * 60_000 }, null);
    const { holder, received } = await holderOf();
    for (const [node, entry, end] of [
      [short, ENTRY, short.sessionEnd!.getTime()], [holder, { ...ENTRY, space: received.spaceId }, received.expiry.getTime()],
    ] as const) {
      sent = [];
      setSystemTime(new Date(end - 90_000));
      const reads = infoReads;
      const { delegation } = await node.delegateTo(RECIPIENT, [entry], { expiry: "10m" });
      expect(signed(delegation)).not.toHaveProperty("nbf");
      expect(sent).toHaveLength(1);
      // Only the identity check that comes with sending to a registered node.
      expect(infoReads - reads).toBe(node === holder ? 1 : 0);
      setSystemTime();
    }
  });

  test("finding the nodes slowly refuses a grant only once its own end is reached", async () => {
    let delay = 0;
    const owner = await signedIn("1", { ...ownerFullAccess(), sessionExpirationMs: 10 * 60_000, acceptDestination: () => {
      if (delay > 0) setSystemTime(new Date(Date.now() + delay));
      delay = 0;
      return true;
    } }, null);
    // Within the last minute of the session by the time the nodes are known.
    setSystemTime(new Date(owner.sessionEnd!.getTime() - 62_000));
    delay = SLOW_MS;
    await owner.delegateTo(RECIPIENT, [ENTRY], { expiry: 30_000 });
    expect(sent).toHaveLength(1);
    setSystemTime();
    delay = SLOW_MS;
    await expect(owner.delegateTo(RECIPIENT, [ENTRY], { expiry: 3_000 })).rejects.toThrow(/expiry was reached/);
    expect(sent).toHaveLength(1);
  });

  test("a start later than the time a node answers with is left out", async () => {
    const at = (offsetMs: number) => new Date(Date.now() + offsetMs).toUTCString();
    const dated = (date: string) => () => Response.json({ protocol: 1, features: [FEATURE] }, { headers: { Date: date } });
    for (const nodes of [NODES, null]) {
      const owner = await signedIn("1", undefined, nodes);
      for (const [date, starts] of [[at(0), true], [at(-30_000), true], [at(-120_000), false], [at(120_000), true], ["not a date", true]] as const) {
        // With several nodes, the one that is furthest behind counts.
        info = (url) => (url.startsWith(FIRST.url) ? dated(at(0)) : dated(date))();
        const { delegation } = await grant(owner, RECIPIENT, ENTRY);
        expect({ date, start: "nbf" in signed(delegation) }).toEqual({ date, start: starts });
      }
    }
  });
});

describe("a grant refused here", () => {
  test("makes no request, on a signed-in and on a restored session", async () => {
    const owner = await signedIn("1");
    const { holder, received } = await holderOf();
    const secrets = `${owner.restorableSession!.spaceId.split(":").slice(0, -1).join(":")}:secrets`;
    const asked: { name: string; restored: boolean; requested: string[] }[] = [];
    for (const [name, node, entries, options, refusal] of [
      ["not covered", owner, [{ ...ENTRY, space: "another-space" }], {}, PermissionNotInManifestError],
      ["not covered by the received grant", holder, [{ ...ENTRY, space: received.spaceId, path: "other/" }], {}, PermissionNotInManifestError],
      ["caveated", owner, [{ ...ENTRY, caveats: [{ only: "items/a" }] }], {}, CaveatedDelegationUnsupportedError],
      ["several spaces", owner, [ENTRY, { ...ENTRY, space: secrets, path: "vault/secrets/" }], {}, /must target the same space/],
      ["an expiry that is none", owner, [ENTRY], { expiry: -1 }, /positive finite number/],
      ["an explicit start ahead", owner, [ENTRY], { notBefore: new Date(Date.now() + 600_000) }, /in the future/],
    ] as [string, TinyCloudNode, PermissionEntry[], DelegateToOptions, (new (...args: never[]) => Error) | RegExp][]) {
      for (const session of [node, await restoredFrom(node)]) {
        if (node === holder && session !== holder) await session.useRuntimeDelegation(received);
        requested = [];
        const error = await session.delegateTo(RECIPIENT, entries, options).then(() => undefined, (thrown: Error) => thrown);
        if (refusal instanceof RegExp) expect(error?.message).toMatch(refusal);
        else expect(error).toBeInstanceOf(refusal);
        if (requested.length > 0) asked.push({ name, restored: session !== node, requested });
      }
    }
    expect(asked).toEqual([]);
  });
});
