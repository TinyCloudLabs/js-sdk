import { afterEach, beforeEach, describe, expect, test } from "bun:test";
import type { PermissionEntry } from "@tinycloud/sdk-core";
import { ownerFullAccess, principalDid } from "@tinycloud/sdk-core";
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

let originalFetch: typeof globalThis.fetch;
/** What the node's `/info` answers, how often it was asked, and how it answers the next `/delegate` calls (then: accepts). */
let info: () => Response | Promise<Response>;
let infoReads: number;
let answers: (() => Response)[];
/** The authorization of every `/delegate` call, refused ones included. */
let sent: string[];
const lists = (...features: string[]) => () => Response.json({ protocol: 1, version: "1.0.0", features });
beforeEach(() => {
  info = lists(FEATURE);
  infoReads = 0;
  answers = [];
  sent = [];
  originalFetch = globalThis.fetch;
  globalThis.fetch = (async (input: RequestInfo | URL, init?: RequestInit) => {
    const metadata = unregisteredLocationRegistryResponse(input, REGISTRY_ORIGIN, init);
    if (metadata) return metadata;
    const url = String(input);
    if (url.endsWith("/info")) {
      infoReads += 1;
      return info();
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
});

async function signedIn(
  key: string,
  access: Partial<ReturnType<typeof ownerFullAccess>> = ownerFullAccess(),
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
  } as ConstructorParameters<typeof TinyCloudNode>[0]);
  await node.signIn();
  return node;
}

/** `owner`'s session in a node without a signer, as the CLI restores it: it has no node features of its own. */
async function restoredFrom(owner: TinyCloudNode): Promise<TinyCloudNode> {
  const restored = new TinyCloudNode({ tinycloudRegistryUrl: REGISTRY_ORIGIN, wasmBindings: new NodeWasmBindings(), host: "https://tinycloud.test" });
  await restored.restoreSession({ ...owner.restorableSession!, tinycloudHosts: ["https://tinycloud.test"] });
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
    let prepared = 0;
    sent = [];
    const pending = restored.delegateTo(RECIPIENT, [ENTRY], { expiry: "1h", onPrepared: async () => { prepared += 1; } }).catch((error: Error) => error);
    await asked;
    await restored.signOut();
    answer(lists(FEATURE)());
    expect(await pending).toBeInstanceOf(Error);
    expect(prepared).toBe(0);
    expect(sent).toEqual([]);
  });
});

describe("a default start the node refuses as not yet valid", () => {
  /** Both signing paths: the session's own access, and a received grant. */
  const paths = async (): Promise<[string, TinyCloudNode, PermissionEntry, string | undefined][]> => {
    const { holder, received } = await holderOf(new Date(Date.now() - 5_000));
    return [["session", await signedIn("1"), ENTRY, undefined], ["runtime", holder, { ...ENTRY, space: received.spaceId }, received.cid]];
  };

  test("the grant is signed once more without a start, and that one is returned, on both paths", async () => {
    for (const [, node, entry, parent] of await paths()) {
      const prepared: PortableDelegation[] = [];
      sent = [];
      answers = [NOT_YET_VALID];
      const { delegation, prompted } = await node.delegateTo(RECIPIENT, [entry], { expiry: "10m", onPrepared: async (made) => { prepared.push(made); } });
      expect(prompted).toBe(false);
      expect(sent).toHaveLength(2);
      const [refused, accepted] = sent.map(payload);
      expect(refused).toHaveProperty("nbf");
      expect(accepted).not.toHaveProperty("nbf");
      expect(accepted!.exp).toBe(refused!.exp);
      if (parent !== undefined) expect(accepted!.prf).toEqual([parent]);
      expect(prepared).toHaveLength(2);
      expect(prepared[1]).toBe(delegation);
      expect(delegation.cid).not.toBe(prepared[0]!.cid);
      expect(delegation.delegationHeader.Authorization).toBe(sent[1]!);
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
    await expect(owner.delegateTo(RECIPIENT, [ENTRY], { expiry: "10m", onPrepared: async () => { throw new Error("Delegation expired or not yet valid"); } }))
      .rejects.toThrow("Delegation expired or not yet valid");

    info = lists();
    const old = await signedIn("3");
    sent = [];
    answers = [NOT_YET_VALID];
    await expect(old.delegateTo(RECIPIENT, [ENTRY], { expiry: "10m" })).rejects.toThrow(/not yet valid/);
    expect(sent).toHaveLength(1);
  });
});
