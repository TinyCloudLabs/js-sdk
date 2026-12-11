// TinyCloudWeb with the real @openkey/sdk `OpenKey` client: one signIn() from one click opens exactly one OpenKey
// window, and the key choice, the approval and the voiceprint screen all happen in it. Only the browser and the
// OpenKey pages are simulated; the OpenKey client is the published class.
import "./support/browserGlobalsShim";
import { afterAll, afterEach, beforeAll, beforeEach, expect, test } from "bun:test";
import { OpenKey } from "@openkey/sdk";
import { extractRecapAttenuations, parseCanonicalRecapResource } from "@tinycloud/sdk-core";
import { privateKeyToAccount } from "viem/accounts";
import { startBrowserLocationRegistry, type BrowserLocationRegistry } from "../../node-sdk/src/test-support/browser-location-registry";

const APP = "https://example.test";
const OPENKEY = "https://openkey.test";
const ownerKey = `0x${"2".padStart(64, "0")}` as const;
const owner = privateKeyToAccount(ownerKey);
const nodeDid = "did:key:z6MktLHQwkV2x8WKZhmyB8qEShgvcMHfJbNjb2k21pVJQvfB";
const biometrics = {
  modality: "voiceprint", actions: ["enroll", "match"], purpose: "Sign in with your voice",
  retention: "Until you revoke access", exported: false, audioStored: false, durationSeconds: 2_592_000,
};
const manifest = { app_id: "xyz.tinycloud.onewindow", name: "One window app", defaults: false,
  permissions: [{ service: "tinycloud.kv", space: "applications", path: "xyz.tinycloud.onewindow/", actions: ["get", "list"] }],
  biometrics };

type Posted = { type: string; [key: string]: unknown };
type Popup = { closed: boolean; location: { href: string }; close(): void; postMessage(data: Posted): void; posted: Posted[]; visited: string[] };
type EmbeddedFrame = { posted: Posted[]; visited: string[] };

let registry: BrowserLocationRegistry;
let saved: Record<string, unknown>;
let activeWeb: { signOut(): Promise<void> } | undefined;
const opened: Popup[] = [];
const frames: EmbeddedFrame[] = [];
const listeners = new Set<(event: MessageEvent) => void>();

beforeAll(async () => {
  registry = startBrowserLocationRegistry();
  await registry.register(ownerKey, "https://node.example.test", nodeDid);
});
afterAll(() => { registry.stop(true); });

async function signedResult(siwe: string) {
  const selectedActionKeys: string[] = [];
  const permissions: Array<{ service: string; space: string; path: string; actions: string[] }> = [];
  for (const [resource, actions] of Object.entries(extractRecapAttenuations(siwe))) {
    const { space, path } = parseCanonicalRecapResource(resource);
    const grouped = new Map<string, string[]>();
    for (const ability of Object.keys(actions)) {
      const service = ability.split("/")[0]!;
      if (ability !== "tinycloud.capabilities/read") selectedActionKeys.push(`${service}\0${space}\0${path}\0${ability}`);
      grouped.set(service, [...(grouped.get(service) ?? []), ability]);
    }
    for (const [service, actions] of grouped) permissions.push({ service, space, path, actions });
  }
  return { signature: await owner.signMessage({ message: siwe }), selectedActionKeys, permissions };
}

/** What the OpenKey page in the window or iframe sends to the app. */
function fromOpenKey(source: unknown, data: Posted) {
  for (const fn of [...listeners]) fn({ origin: OPENKEY, source, data } as unknown as MessageEvent);
}

/** Handle OpenKey auth/sign messages for either a popup window or an embedded iframe contentWindow. */
function handleOpenKeyPost(source: unknown, posted: Posted[], data: Posted) {
  posted.push(data);
  const correlation = data.requestId
    ? { requestId: data.requestId, protocolVersion: data.protocolVersion ?? 1 }
    : {};
  if (data.type === "openkey:auth:request") {
    setTimeout(() => fromOpenKey(source, {
      type: "openkey:auth:response", success: true, address: owner.address, keyId: "key-1", keyType: "MANAGED",
      ...correlation,
    }), 0);
  }
  if (data.type === "openkey:sign:request") {
    if (data.protocolVersion === 2) {
      fromOpenKey(source, {
        type: "openkey:resize", height: 420, requestId: data.requestId, protocolVersion: 2, layoutId: 1,
      });
      fromOpenKey(source, {
        type: "openkey:layout-ready", requestId: data.requestId, protocolVersion: 2, layoutId: 1,
      });
      fromOpenKey(source, {
        type: "openkey:resize", height: 560, requestId: data.requestId, protocolVersion: 2, layoutId: 2, step: "biometrics",
      });
    }
    void signedResult(String(data.message)).then((signed) => fromOpenKey(source, {
      type: "openkey:sign:response", success: true, requestId: data.requestId,
      protocolVersion: data.protocolVersion ?? 1, address: owner.address, signedMessage: data.message,
      ...signed, biometrics: { status: "declined" },
    }));
  }
}

function readyPayloadForUrl(url: string): Posted {
  const parsed = new URL(url);
  const requestId = parsed.searchParams.get("requestId");
  const protocolVersion = Number(parsed.searchParams.get("protocolVersion") ?? "0");
  return requestId
    ? { type: "openkey:ready", requestId, ...(protocolVersion ? { protocolVersion } : {}) }
    : { type: "openkey:ready" };
}

/** A popup whose OpenKey pages sign in with `owner`, approve the request and decline the voiceprint. */
function openPopup(): Popup {
  let href = "about:blank";
  const popup: Popup = {
    closed: false, posted: [], visited: [],
    location: {
      get href() { return href; },
      set href(url: string) {
        href = url;
        popup.visited.push(url);
        setTimeout(() => fromOpenKey(popup, readyPayloadForUrl(url)), 0);
      },
    },
    close() { this.closed = true; },
    postMessage(data) { handleOpenKeyPost(popup, this.posted, data); },
  };
  return popup;
}

/** Minimal DOM element mock sufficient for `@openkey/sdk`'s `IframeModal`. */
function mockElement(tagName: string): Record<string, unknown> {
  const posted: Posted[] = [];
  const visited: string[] = [];
  let href = "about:blank";
  const contentWindow = {
    postMessage(data: Posted) { handleOpenKeyPost(contentWindow, posted, data); },
  };
  const element: Record<string, unknown> = {
    tagName, style: {}, className: "", textContent: "", innerHTML: "", inert: false,
    classList: { add: () => {}, remove: () => {} },
    setAttribute: () => {},
    addEventListener: () => {},
    removeEventListener: () => {},
    appendChild: (child: unknown) => child,
    remove: () => {},
    querySelector: () => mockElement("div"),
    attachShadow: () => mockElement("shadow"),
  };
  if (tagName.toLowerCase() === "iframe") {
    frames.push({ posted, visited });
    element.contentWindow = contentWindow;
    Object.defineProperty(element, "src", {
      get: () => href,
      set: (url: string) => {
        href = url;
        visited.push(url);
        setTimeout(() => fromOpenKey(contentWindow, readyPayloadForUrl(url)), 0);
      },
    });
  }
  return element;
}

beforeEach(() => {
  saved = { window: globalThis.window, location: globalThis.location, fetch: globalThis.fetch, document: (globalThis as any).document };
  opened.length = 0;
  frames.length = 0;
  listeners.clear();
  globalThis.window = {
    location: { host: "example.test", hostname: "example.test", origin: APP, href: `${APP}/` },
    navigator: { userAgent: "Mozilla/5.0 (X11; Linux x86_64) Chrome/140.0" },
    screenX: 0, screenY: 0, outerWidth: 1024, outerHeight: 768, innerHeight: 800,
    matchMedia: () => ({ matches: false }),
    addEventListener: (type: string, fn: (event: MessageEvent) => void) => { if (type === "message") listeners.add(fn); },
    removeEventListener: (type: string, fn: (event: MessageEvent) => void) => { if (type === "message") listeners.delete(fn); },
    dispatchEvent: () => true,
    open: () => { const popup = openPopup(); opened.push(popup); return popup; },
  } as unknown as Window & typeof globalThis;
  globalThis.location = window.location;
  (globalThis as any).document = {
    createElement: (tag: string) => mockElement(tag),
    body: { appendChild: (child: unknown) => child },
  };
  const realFetch = saved.fetch as typeof fetch;
  globalThis.fetch = async (input, init) => {
    const url = input instanceof Request ? input.url : String(input);
    if (url.startsWith(`${registry.url.origin}/`)) return realFetch(input, init);
    if (url.endsWith("/info")) return Response.json({ nodeId: nodeDid, protocol: 1, version: "1.0.0", features: [] });
    if (url.endsWith("/.well-known/tinycloud/node-keys")) return Response.json({ nodeDid });
    if (url.endsWith("/delegate") && init?.method === "POST") return Response.json({ activated: ["space"], skipped: [] });
    throw new Error(`Unexpected fetch: ${url}`);
  };
});
afterEach(async () => {
  await activeWeb?.signOut();
  activeWeb = undefined;
  for (const [key, value] of Object.entries(saved)) {
    if (value === undefined) delete (globalThis as any)[key]; else (globalThis as any)[key] = value;
  }
});

const config = (openkey: OpenKey, mode?: "iframe" | "popup") => ({
  openkey: { client: openkey, ...(mode ? { mode } : {}) }, manifest, tinycloudHosts: ["https://node.example.test"],
  tinycloudRegistryUrl: registry.url.origin, autoDiscoverLocalNode: false,
  persistSession: false, autoCreateSpace: false, autoBootstrapAccount: false, ui: false,
});

test.each([
  ["new TinyCloudWeb()", (openkey: OpenKey) => new (require("../dist/index.cjs").TinyCloudWeb)(config(openkey))],
  ["TinyCloudWeb.create()", (openkey: OpenKey) => require("../dist/index.cjs").TinyCloudWeb.create(config(openkey))],
])("%s: signIn() with the real OpenKey client defaults to popup and opens exactly one window for key choice, approval and voiceprint", async (_, make) => {
  const openkey = new OpenKey({ host: OPENKEY, appName: "One window app" });
  const web = await make(openkey);
  activeWeb = web;

  const signing = web.signIn();
  // The window opens in the click, before anything is awaited.
  expect(opened).toHaveLength(1);
  const result = await signing;

  expect(result.address.toLowerCase()).toBe(owner.address.toLowerCase());
  expect(opened).toHaveLength(1);
  expect(frames).toHaveLength(0);
  const [popup] = opened;
  const origin = encodeURIComponent(APP);
  expect(popup!.visited).toEqual([
    expect.stringMatching(new RegExp(`^${OPENKEY}/widget/connect\\?origin=${origin}`)),
    expect.stringMatching(new RegExp(`^${OPENKEY}/widget/sign\\?origin=${origin}`)),
  ]);
  const sign = popup!.posted.find((message) => message.type === "openkey:sign:request")!;
  expect(sign.keyId).toBe("key-1");
  // The voiceprint screen is asked for in the same approval.
  expect(sign.biometrics).toMatchObject({ modality: "voiceprint", actions: ["enroll", "match"] });
  expect(popup!.closed).toBe(true);
  expect(web.biometricsGrant).toBeUndefined();
});

test.each([
  ["new TinyCloudWeb()", (openkey: OpenKey) => new (require("../dist/index.cjs").TinyCloudWeb)(config(openkey, "iframe"))],
  ["TinyCloudWeb.create()", (openkey: OpenKey) => require("../dist/index.cjs").TinyCloudWeb.create(config(openkey, "iframe"))],
])("%s: explicit mode \"iframe\" with the real OpenKey client runs embedded without opening a popup", async (_, make) => {
  const openkey = new OpenKey({ host: OPENKEY, appName: "Embedded app" });
  const web = await make(openkey);
  activeWeb = web;

  const result = await web.signIn();

  expect(result.address.toLowerCase()).toBe(owner.address.toLowerCase());
  expect(opened).toHaveLength(0);
  expect(frames.flatMap((frame) => frame.visited)).toEqual([
    expect.stringMatching(new RegExp(`^${OPENKEY}/widget/embed/connect\\?`)),
    expect.stringMatching(new RegExp(`^${OPENKEY}/widget/embed/sign\\?`)),
  ]);
  const sign = frames.flatMap((frame) => frame.posted).find((message) => message.type === "openkey:sign:request")!;
  expect(sign.keyId).toBe("key-1");
  expect(sign.biometrics).toMatchObject({ modality: "voiceprint", actions: ["enroll", "match"] });
  expect(web.biometricsGrant).toBeUndefined();
});
