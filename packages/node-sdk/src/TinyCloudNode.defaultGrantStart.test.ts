import { afterEach, beforeEach, describe, expect, setSystemTime, test } from "bun:test";
import type { PermissionEntry } from "@tinycloud/sdk-core";
import { PartialNodeWriteError } from "@tinycloud/sdk-services";
import {
  CaveatedDelegationUnsupportedError, PermissionNotInManifestError, SessionExpiredError,
  ownerFullAccess, pkhDid, principalDid, signLocationRecordV2,
} from "@tinycloud/sdk-core";
import { NodeWasmBindings } from "./NodeWasmBindings";
import { TinyCloudNode, type DelegateToOptions } from "./TinyCloudNode";
import type { PortableDelegation } from "./delegation";
import { PrivateKeySigner } from "./signers/PrivateKeySigner";
import { unregisteredLocationRegistryResponse } from "./test-support/unregistered-location-registry";

/** The start `delegateTo` signs by default, read from UCANs made by the real signer. The node is a stub of `fetch`. */

const REGISTRY_ORIGIN = "https://registry.default-start.test";
const RECIPIENT = "did:key:z6MkhaXgBZDvotDkL5257faiztiGiC2QtKLGpbnnEGta2doK";
const FEATURE = "delegation-inherited-start-v1";
const NOT_YET_VALID = () => new Response("Delegation expired or not yet valid", { status: 401 });
const ENTRY: PermissionEntry = { service: "tinycloud.kv", space: "default", path: "items/", actions: ["tinycloud.kv/get"] };

type NodeConfig = NonNullable<ConstructorParameters<typeof TinyCloudNode>[0]>;

let originalFetch: typeof globalThis.fetch;
/** What the node's `/info` answers, how often it was asked, and how it answers the next `/delegate` calls (then: accepts). */
let info: () => Response | Promise<Response>;
let infoReads: number;
let answers: (() => Response)[];
/** The authorization of every `/delegate` call, refused ones included. */
let sent: string[];
/** Every request, the registry's included, as `METHOD url`. */
let requested: string[];
/** The location record the registry answers with; without one every owner is unregistered. */
let registered: Awaited<ReturnType<typeof signLocationRecordV2>> | undefined;
const NODES = [
  { did: "did:key:z6MkhaXgBZDvotDkL5257faiztiGiC2QtKLGpbnnEGta2doK", url: "https://first-node.test" },
  { did: "did:key:z6MkjkxcrsuBXGxVYAZFC1hPUViiRXLC5Kup4G9aBkFoPimV", url: "https://second-node.test" },
];
const lists = (...features: string[]) => () => Response.json({ protocol: 1, version: "1.0.0", features });
beforeEach(() => {
  info = lists(FEATURE);
  infoReads = 0;
  answers = [];
  sent = [];
  requested = [];
  registered = undefined;
  originalFetch = globalThis.fetch;
  globalThis.fetch = (async (input: RequestInfo | URL, init?: RequestInit) => {
    requested.push(`${init?.method ?? "GET"} ${String(input)}`);
    const metadata = unregisteredLocationRegistryResponse(input, REGISTRY_ORIGIN, init);
    const url = String(input);
    if (metadata) return registered && url.includes("/v2/") ? Response.json({ record: registered }) : metadata;
    const nodeId = NODES.find((node) => url.startsWith(node.url))?.did;
    if (url.endsWith("/node-keys")) return Response.json({ nodeDid: nodeId });
    if (url.endsWith("/info")) {
      infoReads += 1;
      return nodeId === undefined ? info() : Response.json({ ...await (await info()).json(), nodeId });
    }
    if (url.endsWith("/delegate") && init?.method === "POST") {
      sent.push(new Headers(init.headers).get("Authorization")!);
      return answers.shift()?.() ?? Response.json({ activated: ["space"], skipped: [] });
    }
    throw new Error(`Unexpected fetch: ${url}`);
  }) as unknown as typeof globalThis.fetch;
});
afterEach(() => {
  globalThis.fetch = originalFetch;
  setSystemTime();
});

async function signedIn(
  key: string,
  access: Partial<NodeConfig> = ownerFullAccess(),
  onPrompt?: () => void,
): Promise<TinyCloudNode> {
  const signer = new PrivateKeySigner(key.padStart(64, "0"));
  const signMessage = signer.signMessage.bind(signer);
  signer.signMessage = (message) => {
    onPrompt?.();
    return signMessage(message);
  };
  const node = new TinyCloudNode({
    tinycloudRegistryUrl: REGISTRY_ORIGIN,
    signer,
    wasmBindings: new NodeWasmBindings(),
    host: "https://tinycloud.test",
    autoCreateSpace: false,
    ...access,
  } as NodeConfig);
  await node.signIn();
  await node.waitForAccountRegistrySync();
  return node;
}

/** `owner`'s session in a node without a signer, as the CLI restores it: it has no node features of its own. */
async function restoredFrom(owner: TinyCloudNode, config: Partial<NodeConfig> = {}): Promise<TinyCloudNode> {
  const host = config.host ?? "https://tinycloud.test";
  const restored = new TinyCloudNode({ tinycloudRegistryUrl: REGISTRY_ORIGIN, wasmBindings: new NodeWasmBindings(), ...config, host } as NodeConfig);
  await restored.restoreSession({ ...owner.restorableSession!, tinycloudHosts: [host] });
  return restored;
}

const payload = (authorization: string): { nbf?: number; exp: number; prf: string[] } =>
  JSON.parse(Buffer.from(authorization.split(".")[1]!, "base64url").toString());
const signed = (delegation: PortableDelegation) => payload(delegation.delegationHeader.Authorization);

/** A holder whose own session has no KV access, with `received` installed: it can pass on only what it received. */
async function holderOf(start?: Date): Promise<{ holder: TinyCloudNode; received: PortableDelegation }> {
  const owner = await signedIn("1");
  const holder = await signedIn("2", { prefix: "default", defaultActions: { capabilities: { "": ["tinycloud.capabilities/read"] } } });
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

  test("a grant passed on does not start before the grant received", async () => {
    const start = Math.floor(Date.now() / 1000) - 5;
    const { holder, received } = await holderOf(new Date(start * 1000));
    const passedOn = await grant(holder, RECIPIENT, { ...ENTRY, space: received.spaceId }, { expiry: "10m" });
    expect(signed(passedOn.delegation).prf).toEqual([received.cid]);
    expect(signed(passedOn.delegation).nbf).toBe(start);
  });
});

describe("default grant start, by what the node lists", () => {
  test("a node that does not list the feature gets no start, on either path; an explicit one is signed all the same", async () => {
    info = lists("encryption");
    const { holder, received } = await holderOf(new Date(Date.now() - 5_000));
    expect(signed(received)).toHaveProperty("nbf");
    const passedOn = await grant(holder, RECIPIENT, { ...ENTRY, space: received.spaceId }, { expiry: "10m" });
    expect(signed(passedOn.delegation).prf).toEqual([received.cid]);
    expect(signed(passedOn.delegation)).not.toHaveProperty("nbf");

    const owner = await signedIn("1");
    expect(signed((await grant(owner, RECIPIENT, ENTRY)).delegation)).not.toHaveProperty("nbf");
    const notBefore = new Date(Math.floor(Date.now() / 1000) * 1000 - 600_000);
    expect(signed((await grant(owner, RECIPIENT, ENTRY, { notBefore })).delegation).nbf).toBe(notBefore.getTime() / 1000);
  });

  test("a restored session asks its node once, sharing the answer with the named-keys check", async () => {
    const owner = await signedIn("1");
    for (const feature of [FEATURE, "encryption-named-keys-v1"]) {
      info = lists(feature);
      infoReads = 0;
      const restored = await restoredFrom(owner);
      const { delegation, before, after } = await grant(restored, RECIPIENT, ENTRY);
      expect(await restored.namedKeysSupported()).toBe(feature !== FEATURE);
      await grant(restored, RECIPIENT, ENTRY);
      expect(infoReads).toBe(1);
      if (feature !== FEATURE) {
        expect(signed(delegation)).not.toHaveProperty("nbf");
        continue;
      }
      expect(signed(delegation).nbf!).toBeGreaterThanOrEqual(before - 60);
      expect(signed(delegation).nbf!).toBeLessThanOrEqual(after - 60);
    }
  });

  test("a restored session whose node's /info cannot be read still grants, without a start, and asks again next time", async () => {
    const restored = await restoredFrom(await signedIn("1"));
    for (const unreadable of [
      () => Promise.reject(new Error("offline")),
      () => new Response("busy", { status: 503 }),
      () => new Response("not JSON"),
      () => Response.json(null),
      () => Response.json({ protocol: 1, version: "1.0.0", features: { [FEATURE]: true } }),
      () => Response.json({ protocol: 999, version: "9", features: [FEATURE] }),
    ]) {
      info = unreadable;
      expect(signed((await grant(restored, RECIPIENT, ENTRY)).delegation)).not.toHaveProperty("nbf");
    }
    info = lists(FEATURE);
    expect(signed((await grant(restored, RECIPIENT, ENTRY)).delegation)).toHaveProperty("nbf");
  });

  test("an explicit start does not make a restored session ask its node", async () => {
    const restored = await restoredFrom(await signedIn("1"));
    infoReads = 0;
    await grant(restored, RECIPIENT, ENTRY, { notBefore: new Date() });
    expect(infoReads).toBe(0);
  });

  test("a sign-out while the node is being asked stops the grant before anything is signed", async () => {
    const restored = await restoredFrom(await signedIn("1"));
    let answer!: (response: Response) => void;
    const asked = new Promise<void>((resolveAsked) => {
      info = () => new Promise((resolve) => { answer = resolve; resolveAsked(); });
    });
    sent = [];
    const pending = restored.delegateTo(RECIPIENT, [ENTRY], { expiry: "1h" }).catch((error: Error) => error);
    await asked;
    await restored.signOut();
    answer(lists(FEATURE)());
    expect(await pending).toBeInstanceOf(Error);
    expect(sent).toEqual([]);
  });
});

/** Both signing paths: the session's own access, and a received grant. */
async function paths(): Promise<[string, TinyCloudNode, PermissionEntry, string | undefined][]> {
  const { holder, received } = await holderOf(new Date(Date.now() - 5_000));
  return [["session", await signedIn("1"), ENTRY, undefined], ["runtime", holder, { ...ENTRY, space: received.spaceId }, received.cid]];
}

describe("a grant prepared through onPrepared", () => {
  /** The node answers by its own clock, 120 seconds behind this one: a start it has not reached is not yet valid. */
  const nodeBehind = () => {
    const answer = () => (payload(sent.at(-1)!).nbf ?? 0) > Date.now() / 1000 - 120
      ? NOT_YET_VALID() : Response.json({ activated: ["space"], skipped: [] });
    answers = [answer, answer, answer];
  };

  test("with a clock 120 seconds ahead of the node's, it runs once, for the one grant that is signed and returned", async () => {
    for (const [name, node, entry, parent] of await paths()) {
      const prepared: PortableDelegation[] = [];
      sent = [];
      nodeBehind();
      const { delegation } = await node.delegateTo(RECIPIENT, [entry], { expiry: "10m", onPrepared: async (made) => { prepared.push(made); } });
      expect({ name, prepared: prepared.length, signed: sent.length }).toEqual({ name, prepared: 1, signed: 1 });
      expect(prepared[0]).toBe(delegation);
      expect(sent).toEqual([delegation.delegationHeader.Authorization]);
      expect(signed(delegation)).not.toHaveProperty("nbf");
      if (parent !== undefined) expect(signed(delegation).prf).toEqual([parent]);
    }
  });

  test("the same clock without onPrepared: the grant is signed once more without a start", async () => {
    for (const [name, node, entry] of await paths()) {
      sent = [];
      nodeBehind();
      const { delegation } = await node.delegateTo(RECIPIENT, [entry], { expiry: "10m" });
      expect({ name, starts: sent.map((authorization) => "nbf" in payload(authorization)) }).toEqual({ name, starts: [true, false] });
      expect(delegation.delegationHeader.Authorization).toBe(sent[1]!);
    }
  });

  test("an explicit start is signed for it: one call, then the node's answer", async () => {
    for (const [name, node, entry] of await paths()) {
      const prepared: PortableDelegation[] = [];
      const onPrepared = async (made: PortableDelegation) => { prepared.push(made); };
      const notBefore = new Date();
      sent = [];
      nodeBehind();
      await expect(node.delegateTo(RECIPIENT, [entry], { expiry: "10m", notBefore, onPrepared })).rejects.toThrow(
        "Failed to activate delegation with host: 401 - Delegation expired or not yet valid");
      expect({ name, prepared: prepared.length, signed: sent.length }).toEqual({ name, prepared: 1, signed: 1 });
      expect(signed(prepared[0]!).nbf).toBe(Math.floor(notBefore.getTime() / 1000));
    }
  });

  test("a restored session does not ask its node for it", async () => {
    const restored = await restoredFrom(await signedIn("1"));
    infoReads = 0;
    const { delegation } = await grant(restored, RECIPIENT, ENTRY, { onPrepared: async () => {} });
    expect(infoReads).toBe(0);
    expect(signed(delegation)).not.toHaveProperty("nbf");
  });
});

describe("a default start the node refuses as not yet valid", () => {
  test("the grant is signed once more without a start, and that one is returned, on both paths", async () => {
    for (const [, node, entry, parent] of await paths()) {
      sent = [];
      answers = [NOT_YET_VALID];
      const { delegation, prompted } = await node.delegateTo(RECIPIENT, [entry], { expiry: "10m" });
      expect(prompted).toBe(false);
      expect(sent).toHaveLength(2);
      const [refused, accepted] = sent.map(payload);
      expect(refused).toHaveProperty("nbf");
      expect(accepted).not.toHaveProperty("nbf");
      expect(accepted!.exp).toBe(refused!.exp);
      if (parent !== undefined) expect(accepted!.prf).toEqual([parent]);
      expect(delegation.delegationHeader.Authorization).toBe(sent[1]!);
    }
  });

  test("the refused grant goes to the node only: not into the result, the error or the console", async () => {
    const written: unknown[] = [];
    const methods = ["debug", "error", "info", "log", "warn"] as const;
    const originals = methods.map((method) => console[method]);
    methods.forEach((method) => { console[method] = (...args: unknown[]) => { written.push(...args); }; });
    try {
      for (const [, node, entry] of await paths()) {
        for (const later of [[], [NOT_YET_VALID], [() => { throw new Error("offline"); }]]) {
          sent = [];
          answers = [NOT_YET_VALID, ...later];
          const outcome: unknown = await node.delegateTo(RECIPIENT, [entry], { expiry: "10m" }).catch((error: unknown) => error);
          expect(sent).toHaveLength(2);
          const seen = Bun.inspect([outcome, written], { depth: 20 });
          const [header, body, signature] = sent[0]!.split(".");
          for (const part of [`${header}.${body}`, signature!]) expect(seen).not.toContain(part);
        }
      }
    } finally {
      methods.forEach((method, index) => { console[method] = originals[index]!; });
    }
  });

  test("the wallet is not asked, and the instance keeps no trace of either grant", async () => {
    let prompts = 0;
    const owner = await signedIn("1", ownerFullAccess(), () => { prompts += 1; });
    prompts = 0;
    const installed = () => (Reflect.get(owner, "runtimePermissionGrants") as { delegation: PortableDelegation }[]).map((held) => held.delegation.cid);
    const before = installed();
    sent = [];
    answers = [NOT_YET_VALID];
    await grant(owner, RECIPIENT, ENTRY);
    expect(sent).toHaveLength(2);
    expect(prompts).toBe(0);
    expect(installed()).toEqual(before);
  });

  test("createDelegation does the same", async () => {
    const owner = await signedIn("1");
    sent = [];
    answers = [NOT_YET_VALID];
    const delegation = await owner.createDelegation({ delegateDID: RECIPIENT, path: "items/", actions: ["tinycloud.kv/get"], expiryMs: 3600_000 });
    expect(sent.map((authorization) => "nbf" in payload(authorization))).toEqual([true, false]);
    expect(delegation.delegationHeader.Authorization).toBe(sent[1]!);
  });

  test("only once: a second refusal is the caller's error", async () => {
    for (const [, node, entry] of await paths()) {
      sent = [];
      answers = [NOT_YET_VALID, NOT_YET_VALID];
      await expect(node.delegateTo(RECIPIENT, [entry], { expiry: "10m" })).rejects.toThrow(
        "Failed to activate delegation with host: 401 - Delegation expired or not yet valid");
      expect(sent).toHaveLength(2);
      expect(answers).toHaveLength(0);
    }
  });

  test("never for an explicit start, for a grant without one, or for any other answer", async () => {
    const owner = await signedIn("1");
    const refusedOnce = async (answer: () => Response, options?: DelegateToOptions) => {
      sent = [];
      answers = [answer];
      await expect(owner.delegateTo(RECIPIENT, [ENTRY], { expiry: "10m", ...options })).rejects.toThrow(/Failed to activate|not responding|responding/);
      expect(sent).toHaveLength(1);
    };
    await refusedOnce(NOT_YET_VALID, { notBefore: new Date() });
    for (const answer of [
      () => new Response("Delegation expired or not yet valid", { status: 403 }),
      () => new Response("Parent delegation expired or not yet valid", { status: 401 }),
      () => new Response("Delegation expired or not yet valid: parent", { status: 401 }),
      () => new Response("", { status: 401 }),
    ]) await refusedOnce(answer);

    info = lists();
    const old = await signedIn("3");
    sent = [];
    answers = [NOT_YET_VALID];
    await expect(old.delegateTo(RECIPIENT, [ENTRY], { expiry: "10m" })).rejects.toThrow(/not yet valid/);
    expect(sent).toHaveLength(1);
  });
});

/** Registers `owner`'s default space on both {@link NODES}, with no node for encryption. */
async function register(owner: TinyCloudNode, key: string): Promise<void> {
  const { spaceId } = owner.restorableSession!;
  const signer = new PrivateKeySigner(key.padStart(64, "0"));
  registered = await signLocationRecordV2({
    version: 2, subject: pkhDid(spaceId.split(":")[4]!, 1), nodes: NODES,
    spaces: [{ space: spaceId.toLowerCase(), nodes: NODES.map(({ did }) => ({ did, mode: "read-write" as const })) }],
    encryptionNode: null, updated_at: "2026-10-18T00:00:00.000Z", sequence: 1,
  }, { type: "did:pkh", signMessage: (message) => signer.signMessage(message) });
}
const encryptionNetwork = (owner: TinyCloudNode): PermissionEntry => {
  const [, , , chain, address] = owner.restorableSession!.spaceId.split(":");
  return { service: "tinycloud.encryption", path: `urn:tinycloud:encryption:did:pkh:eip155:${chain}:${address}:default`, actions: ["tinycloud.encryption/decrypt"] };
};

describe("a grant activated on several nodes", () => {
  const delegates = () => requested.filter((request) => request.startsWith("POST "));
  const both = NODES.map(({ url }) => `POST ${url}/delegate`);

  test("both refuse the default start as not yet valid: it is signed once more without one, for both", async () => {
    const owner = await signedIn("1");
    await register(owner, "1");
    const restored = await restoredFrom(owner);
    sent = [];
    requested = [];
    answers = [NOT_YET_VALID, NOT_YET_VALID];
    const { delegation } = await grant(restored, RECIPIENT, ENTRY);
    expect(delegates()).toEqual([...both, ...both]);
    expect(sent.map((authorization) => "nbf" in payload(authorization))).toEqual([true, true, false, false]);
    expect(delegation.delegationHeader.Authorization).toBe(sent[3]!);
  });

  test("one accepts and one refuses: it is not signed again, and the caller learns which node holds it", async () => {
    const owner = await signedIn("1");
    await register(owner, "1");
    const accepts = () => Response.json({ activated: [owner.restorableSession!.spaceId], skipped: [] });
    for (const [order, holds] of [[[accepts, NOT_YET_VALID], 0], [[NOT_YET_VALID, accepts], 1]] as const) {
      const restored = await restoredFrom(owner);
      sent = [];
      requested = [];
      answers = [...order];
      const error = await grant(restored, RECIPIENT, ENTRY).catch((thrown: Error) => thrown);
      expect(error).toBeInstanceOf(PartialNodeWriteError);
      expect((error as PartialNodeWriteError).succeeded).toEqual([NODES[holds]!.url]);
      expect(delegates()).toEqual(both);
      expect(sent.map((authorization) => "nbf" in payload(authorization))).toEqual([true, true]);
    }
  });

  test("a resource no node serves does not keep the start off the grant the others get", async () => {
    const owner = await signedIn("1");
    await register(owner, "1");
    const restored = await restoredFrom(owner);
    requested = [];
    const { delegation } = await restored.delegateTo(RECIPIENT, [ENTRY, encryptionNetwork(owner)], { expiry: "1h" });
    expect(delegates()).toEqual(both);
    expect(signed(delegation)).toHaveProperty("nbf");
  });
});

describe("the nodes asked for a default start", () => {
  // The two production names of one node; `fetch` is a stub, nothing leaves the process.
  const NODE = "https://node.tinycloud.xyz";
  const TEE = "https://tee.node.tinycloud.xyz";
  const teeOnly = (url: string) => url === TEE;
  const item = (path: string, space = "default"): PermissionEntry => ({ ...ENTRY, space, path });
  const nodeRequests = () => requested.filter((request) => !request.includes(REGISTRY_ORIGIN));

  test("a restored session asks exactly the nodes the grant is activated on, at the origin it is activated on", async () => {
    const owner = await signedIn("1", { ...ownerFullAccess(), host: NODE });
    for (const [name, entries, origins] of [
      ["an ordinary path", [item("items/")], [NODE]],
      ["a vault path", [item("vault/items")], [TEE]],
      ["the KV root", [item("")], [TEE]],
      ["the secrets space", [item("vault/secrets/", "secrets")], [TEE]],
      ["a vault path beside an ordinary one", [item("items/"), item("vault/items")], [TEE]],
      ["an encryption network", [encryptionNetwork(owner)], [TEE]],
      ["an encryption network beside an ordinary path", [item("items/"), encryptionNetwork(owner)], [NODE, TEE]],
    ] as const) {
      const restored = await restoredFrom(owner, { host: NODE });
      requested = [];
      const { delegation } = await restored.delegateTo(RECIPIENT, [...entries], { expiry: "1h" });
      expect({ name, requests: nodeRequests().sort() }).toEqual({ name, requests: [
        ...origins.map((origin) => `GET ${origin}/info`), ...origins.map((origin) => `POST ${origin}/delegate`),
      ] });
      expect({ name, start: "nbf" in signed(delegation) }).toEqual({ name, start: true });
    }
  });

  test("where only the end-to-end origin is accepted, no other one is asked and the start is signed", async () => {
    const owner = await signedIn("1", { ...ownerFullAccess(), host: NODE });
    for (const [name, entry] of [
      ["a vault path", item("vault/items")], ["the KV root", item("")], ["the secrets space", item("vault/secrets/", "secrets")], ["an encryption network", encryptionNetwork(owner)],
    ] as const) {
      const restored = await restoredFrom(owner, { host: NODE, acceptDestination: teeOnly });
      requested = [];
      const { delegation } = await grant(restored, RECIPIENT, entry);
      expect({ name, requests: nodeRequests() }).toEqual({ name, requests: [`GET ${TEE}/info`, `POST ${TEE}/delegate`] });
      expect({ name, start: "nbf" in signed(delegation) }).toEqual({ name, start: true });
    }
  });

  test("a signed-in session uses the list from sign-in for either name of its node, and asks nothing", async () => {
    const owner = await signedIn("1", { ...ownerFullAccess(), host: NODE, acceptDestination: teeOnly });
    for (const entry of [item("vault/items"), item(""), item("vault/secrets/", "secrets"), encryptionNetwork(owner)]) {
      requested = [];
      const { delegation } = await grant(owner, RECIPIENT, entry);
      expect({ path: entry.path, requests: nodeRequests() }).toEqual({ path: entry.path, requests: [`POST ${TEE}/delegate`] });
      expect({ path: entry.path, start: "nbf" in signed(delegation) }).toEqual({ path: entry.path, start: true });
    }
  });

  test("a received vault grant passed on asks and activates on the same origin", async () => {
    const owner = await signedIn("1", { ...ownerFullAccess(), host: NODE });
    const holder = await signedIn("2", { prefix: "default", host: NODE, defaultActions: { capabilities: { "": ["tinycloud.capabilities/read"] } } });
    const { delegation: received } = await grant(owner, principalDid(holder.sessionDid), item("vault/items"));
    const restored = await restoredFrom(holder, { host: NODE, acceptDestination: teeOnly });
    await restored.useRuntimeDelegation(received);
    requested = [];
    const { delegation } = await grant(restored, RECIPIENT, item("vault/items", received.spaceId), { expiry: "10m" });
    expect(nodeRequests()).toEqual([`GET ${TEE}/info`, `POST ${TEE}/delegate`]);
    expect(signed(delegation).prf).toEqual([received.cid]);
    expect(signed(delegation).nbf!).toBeGreaterThanOrEqual(signed(received).nbf!);
  });

  test("a new sign-in asks again", async () => {
    const node = await signedIn("1");
    const probes = () => Reflect.get(node, "_nodeFeatureProbes") as Map<string, unknown>;
    probes().set("https://other-node.test", Promise.resolve([]));
    await node.signIn();
    expect([...probes().keys()]).toEqual([]);
  });
});

describe("the clock of a grant whose node is asked first", () => {
  const SLOW_MS = 5_000;
  /** `/info` answers `answer` after {@link SLOW_MS} on a clock that otherwise stands still. */
  const slowly = (answer: () => Response | Promise<Response>) => () => {
    setSystemTime(new Date(Date.now() + SLOW_MS));
    return answer();
  };
  const freeze = () => {
    const ms = Math.ceil(Date.now() / 1000) * 1000;
    setSystemTime(new Date(ms));
    return ms / 1000;
  };
  const OFFLINE = () => Promise.reject(new Error("offline"));

  test("the expiry and the start count from when the node has answered, or could not", async () => {
    const owner = await signedIn("1");
    for (const [answer, starts] of [[lists(FEATURE), true], [lists(), false], [OFFLINE, false]] as const) {
      const restored = await restoredFrom(owner);
      const asked = freeze();
      info = slowly(answer);
      const { delegation } = await restored.delegateTo(RECIPIENT, [ENTRY], { expiry: 3_000 });
      const answered = asked + SLOW_MS / 1000;
      expect(signed(delegation).exp).toBe(answered + 3);
      expect(signed(delegation).nbf).toBe(starts ? answered - 60 : undefined);
      setSystemTime();
    }
  });

  test("the same holds for a received grant passed on, and an explicit start keeps the time of the call", async () => {
    const { holder, received } = await holderOf(new Date(Date.now() - 600_000));
    const restored = await restoredFrom(holder);
    await restored.useRuntimeDelegation(received);
    const asked = freeze();
    info = slowly(lists(FEATURE));
    const entry = { ...ENTRY, space: received.spaceId };
    const explicit = signed((await restored.delegateTo(RECIPIENT, [entry], { expiry: 3_000, notBefore: new Date() })).delegation);
    expect([explicit.nbf, explicit.exp]).toEqual([asked, asked + 3]);
    const passedOn = signed((await restored.delegateTo(RECIPIENT, [entry], { expiry: 3_000 })).delegation);
    expect([passedOn.nbf, passedOn.exp]).toEqual([asked + 5 - 60, asked + 5 + 3]);
  });

  test("a session that comes within a minute of its end meanwhile is refused, and nothing is signed", async () => {
    const restored = await restoredFrom(await signedIn("1", { ...ownerFullAccess(), sessionExpirationMs: 10 * 60_000 }));
    const end = restored.sessionEnd!.getTime();
    setSystemTime(new Date(end - 62_000));
    info = slowly(lists(FEATURE));
    sent = [];
    const refused = await restored.delegateTo(RECIPIENT, [ENTRY], { expiry: 3_000 }).catch((error: Error) => error);
    expect(refused).toBeInstanceOf(SessionExpiredError);
    expect(sent).toEqual([]);
  });

  test("the grant signed once more without a start keeps the expiry of the first", async () => {
    const restored = await restoredFrom(await signedIn("1"));
    const asked = freeze();
    info = slowly(lists(FEATURE));
    sent = [];
    answers = [() => { setSystemTime(new Date(Date.now() + 1_000)); return NOT_YET_VALID(); }];
    await restored.delegateTo(RECIPIENT, [ENTRY], { expiry: 30_000 });
    expect(sent.map(payload).map(({ nbf, exp }) => ({ nbf, exp }))).toEqual([{ nbf: asked + 5 - 60, exp: asked + 35 }, { nbf: undefined, exp: asked + 35 }]);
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
