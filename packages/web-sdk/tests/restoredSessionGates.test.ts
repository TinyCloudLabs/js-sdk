/*
 * TC-2563: `session()` reports a session restored with no wallet attached. The SDK's own sign-in checks do not accept
 * it, also when an app hands them its own client object. Real node-sdk, a signed session, in-memory storage; no network.
 */
import { signedBrowserSession } from "./fixtures/signed-browser-session";
import "./support/browserGlobalsShim";
import { afterAll, describe, expect, mock, test } from "bun:test";
import { type ClientSession, createEmailCredentialRequirement, pkhDid } from "@tinycloud/sdk-core";
import { NodeWasmBindings } from "../../node-sdk/src/NodeWasmBindings";
import type * as StorageModule from "../src/adapters/BrowserSessionStorage";
import type * as CredentialsModule from "../src/credentials/service";
import type * as WebModule from "../src/modules/tcw";
import type * as ShareModule from "../src/share/service";
import type { UiClientOptions } from "../src/ui";
import { walletSession } from "../src/wallet-session";
import type * as WalletSessionModule from "../src/wallet-session";

// What TinyCloudWeb tells the SDK's own panel.
let panel: UiClientOptions["source"];
const ui = { ...require("../src/ui") };
mock.module("../src/ui", () => ({
  ...ui,
  registerUiClient: (options: UiClientOptions) => {
    panel = options.source;
    return ui.registerUiClient({ ...options, ui: false });
  },
}));

// Loaded after the mock above.
const { TinyCloudWeb } = require("../src/modules/tcw") as typeof WebModule;
const { BrowserSessionStorage } = require("../src/adapters/BrowserSessionStorage") as typeof StorageModule;
const { CredentialsService } = require("../src/credentials/service") as typeof CredentialsModule;
const { ReceivedShareImpl, selectShareReceiverAccountSession } = require("../src/share/service") as typeof ShareModule;

const REGISTRY = "https://registry.test";
const persisted = await signedBrowserSession();
const REQUIREMENT = createEmailCredentialRequirement({
  email: "reader@example.com",
  profile: { id: "tinycloud.email-proof/v1", version: 1 },
  credentialType: { id: "opencredentials.email/v1", version: 1 },
});

const originalFetch = globalThis.fetch;
globalThis.fetch = (async () => { throw new TypeError("offline"); }) as unknown as typeof fetch;
afterAll(() => { globalThis.fetch = originalFetch; });

const wallet = {
  request: async ({ method }: { method: string }) => {
    if (method === "eth_accounts" || method === "eth_requestAccounts") return [persisted.address];
    if (method === "eth_chainId") return "0x1";
    throw new Error(`Unexpected wallet request: ${method}`);
  },
};

async function restored(provider?: typeof wallet) {
  const entries = new Map<string, string>();
  const storage = new BrowserSessionStorage({
    storage: {
      get length() { return entries.size; },
      key: (index: number) => [...entries.keys()][index] ?? null,
      getItem: (key: string) => entries.get(key) ?? null,
      setItem: (key: string, value: string) => { entries.set(key, value); },
      removeItem: (key: string) => { entries.delete(key); },
      clear: () => entries.clear(),
    },
  });
  await storage.save(persisted.address, persisted);
  const web = new TinyCloudWeb({
    sessionStorage: storage,
    tinycloudRegistryUrl: REGISTRY,
    manifest: { app_id: "com.test.app", name: "Test App" },
    ...(provider ? { provider } : {}),
  } as never);
  Reflect.set(web, "wasmBindings", Object.assign(new NodeWasmBindings(), { ensureInitialized: async () => undefined }));
  expect((await web.restoreSession(persisted.address)).status).toBe("restored");
  return web;
}

const outcome = (run: () => Promise<unknown>) => run().then(
  () => "allowed",
  (error: { code?: string; message: string }) => error.code ?? error.message,
);

/** An app's own client object around the SDK's, as `ShareImportAccountClient` and `CredentialClient` allow. */
const wrapper = (web: WebModule.TinyCloudWeb, pass: (session: ClientSession) => ClientSession): WebModule.TinyCloudWeb => ({
  session: () => { const session = web.session(); return session && pass(session); },
  restoreSession: () => web.restoreSession(),
  ensureOwnedSpaceHosted: (name: string) => web.ensureOwnedSpaceHosted(name),
  kvForSpace: (id: string) => web.kvForSpace(id),
  credentialHolderDid: web.credentialHolderDid,
  credentialHolderKid: web.credentialHolderKid,
  signSessionBytes: (bytes: Uint8Array) => web.signSessionBytes(bytes),
  credentialSpaceOwnerDid: (id: string) => web.credentialSpaceOwnerDid(id),
}) as never;

const CLIENTS: Array<[string, (web: WebModule.TinyCloudWeb) => WebModule.TinyCloudWeb]> = [
  ["the client itself", (web) => web],
  ["a wrapper that passes the session on", (web) => wrapper(web, (session) => session)],
  ["a wrapper that copies the session", (web) => wrapper(web, (session) => ({ ...session }))],
  ["a wrapper around a reactive proxy", (web) => wrapper(web, (session) => new Proxy(session, {}))],
];

/** Runs every internal use of `session()`; the checks that take a client get `client`. */
async function uses(web: WebModule.TinyCloudWeb, client: WebModule.TinyCloudWeb) {
  const share = Object.assign(Object.create(ReceivedShareImpl.prototype), { content: { filename: "a.txt" }, options: {} }) as ShareModule.ReceivedShareImpl;
  Reflect.set(web, "_testHooks", { hasRuntimePermissions: () => true });
  const covered = await web.requestPermissions([{ service: "tinycloud.kv", path: "a", actions: ["get"] }] as never);
  Reflect.set(web, "_testHooks", { hasRuntimePermissions: () => false, showModal: async () => ({ approved: true }), grantPermissions: async () => undefined });
  const granted = await web.requestPermissions([{ service: "tinycloud.kv", path: "a", actions: ["get"] }] as never);
  const credentials = client === web ? web.credentials : new CredentialsService(client);
  const observed = {
    reports: {
      session: web.session()?.address,
      chainId: web.chainId(),
      coveredPermission: covered.approved && covered.session?.address,
      grantedPermission: granted.approved && granted.session?.address,
    },
    gates: {
      "credentials.find": await outcome(() => credentials.find(REQUIREMENT)),
      "credentials.verify": await outcome(() => credentials.verify({} as never, {} as never)),
      "credentials.store": await outcome(() => credentials.store({} as never, REQUIREMENT)),
      "credentials.acquire": await outcome(() => credentials.acquire(REQUIREMENT, {})),
      "credentials.ensure": await outcome(() => credentials.ensure(REQUIREMENT, {})),
      "credentials.admitPolicy": await outcome(() => credentials.admitPolicy({} as never)),
      "share.importInto": await outcome(() => share.importInto(client, { namespace: "files-for-you" })),
      activateCompactRuntimeDelegation: await outcome(() => web.activateCompactRuntimeDelegation({ authorization: "x", cid: "x", host: "https://node.test" })),
      "panel signed in": panel.signedIn(),
      "panel may ask": panel.canRequestPermissions?.(),
    },
  };
  // Last: with a wallet connected meanwhile, this second restore attaches it.
  const restore = mock(web.restoreSession.bind(web));
  client.restoreSession = restore;
  const account = await selectShareReceiverAccountSession(client, "account");
  expect(account?.address.toLowerCase()).toBe(persisted.address);
  return { ...observed, gates: { ...observed.gates, "share.receive restores first": restore.mock.calls.length === 1 } };
}

const OWNER = pkhDid(persisted.address, 1).split(":").at(-1);
const REPORTS = { session: OWNER, chainId: 1, coveredPermission: OWNER, grantedPermission: OWNER };
const REFUSED = {
  "credentials.find": "ACTIVE_SESSION_REQUIRED",
  "credentials.verify": "ACTIVE_SESSION_REQUIRED",
  "credentials.store": "ACTIVE_SESSION_REQUIRED",
  "credentials.acquire": "ACTIVE_SESSION_REQUIRED",
  "credentials.ensure": "ACTIVE_SESSION_REQUIRED",
  "credentials.admitPolicy": "ACTIVE_SESSION_REQUIRED",
  "share.receive restores first": true,
  "share.importInto": "Save to TinyCloud requires an active account session",
  activateCompactRuntimeDelegation: "Not signed in. Call signIn() first.",
  "panel signed in": false,
  "panel may ask": false,
};

describe.each(CLIENTS)("through %s", (_name, clientOf) => {
  test("restored with no wallet: the app sees the session, every sign-in check still refuses", async () => {
    const web = await restored();
    expect(await uses(web, clientOf(web))).toEqual({ reports: REPORTS, gates: REFUSED });
  });

  test("a wallet connected after the restore, before sign-in, opens no check either", async () => {
    const web = await restored();
    web.connectWallet(wallet as never);
    expect(await uses(web, clientOf(web))).toEqual({ reports: REPORTS, gates: REFUSED });
  });

  test("restored with the wallet attached: every check passes", async () => {
    const web = await restored(wallet);
    const { reports, gates } = await uses(web, clientOf(web));
    expect(reports).toEqual(REPORTS);
    for (const [name, refused] of Object.entries(REFUSED)) expect([name, gates[name as keyof typeof gates]]).not.toEqual([name, refused]);
  });
});

test("a second copy of the SDK refuses that session too", async () => {
  // The query makes this a separate module instance, which a static import cannot give.
  const copy = await import(`${"../src/wallet-session"}.ts?copy`) as typeof WalletSessionModule;
  expect(copy.walletSession).not.toBe(walletSession);
  expect(copy.walletSession((await restored()).session())).toBeUndefined();
  expect(copy.walletSession((await restored(wallet)).session())?.address).toBe(OWNER);
});
