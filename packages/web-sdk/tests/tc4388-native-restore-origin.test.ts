import "./support/browserGlobalsShim";
import { afterEach, beforeEach, expect, test } from "bun:test";
import { REGISTRY_NOT_FOUND_BODY } from "@tinycloud/sdk-core";
import { TinyCloudWeb } from "../src/modules/tcw";
import { MemorySessionStorage } from "../../node-sdk/src/storage/MemorySessionStorage";
import { signedRestorableSession } from "../../node-sdk/src/test-support/signed-restorable-session";

// TC-4388 trace (scratch, NOT for commit). What does a NEW owner (no registry record) see on TinyChat's native path:
// restoreSession (read-only provider, stored delegation) -> checkAccountSetup (tcw.kv.get) -> one kv.put,
// with window.location.origin at Capacitor's shipped defaults. Run unchanged on master (3.16.0) and on the
// @tinycloud/web-sdk@3.14.0-beta.20 tag.

const REGISTRY = "https://registry.tc4388.test";
const DEFAULT_NODE = "https://node.tinycloud.xyz"; // DEFAULT_TINYCLOUD_FALLBACK_HOST
const OTHER_NODE = "https://node.other.tc4388.test";
const KEY = "4f3edf983ac636a65a842ce7c78d9aa706d3b113bce036f4d9c5c1b5605dce6f";
const original = globalThis.fetch;
const priorWindow = Object.getOwnPropertyDescriptor(globalThis, "window");

// tinychat frontend/src/lib/accountSetup.ts:34-42 and :53-60, copied.
function isAccountSetupRequired(error: unknown): boolean {
  let current: unknown = error;
  for (let depth = 0; depth < 6 && typeof current === "object" && current !== null; depth += 1) {
    const { code, name, cause, error: inner } = current as { code?: unknown; name?: unknown; cause?: unknown; error?: unknown };
    if (code === "ACCOUNT_SETUP_REQUIRED" || name === "AccountSetupRequiredError") return true;
    current = cause ?? inner;
  }
  return false;
}
async function checkAccountSetup(tcw: { kv: { get: (key: string, options?: { signal?: AbortSignal }) => Promise<any> } }): Promise<string> {
  try {
    const result = await tcw.kv.get("tinychat/threads/.account-check", { signal: AbortSignal.timeout(10_000) });
    if (!result.ok && isAccountSetupRequired(result.error)) return "THROWS AccountSetupRequiredError (setup message shown)";
    return result.ok ? "resolves (read ok)" : `resolves (Result error ${JSON.stringify({ code: result.error?.code, cause: result.error?.cause?.code })})`;
  } catch (error) {
    return isAccountSetupRequired(error) ? "THROWS AccountSetupRequiredError (setup message shown)" : `rejects other: ${String(error)}`;
  }
}

function abilitiesOf(request: Request | undefined, init?: RequestInit): string {
  const raw = new Headers(init?.headers ?? request?.headers).get("authorization") ?? "";
  const parts = raw.replace(/^Bearer /i, "").split(".");
  if (parts.length !== 3) return "?";
  try {
    const att = (JSON.parse(Buffer.from(parts[1]!, "base64url").toString("utf8")) as { att?: Record<string, Record<string, unknown>> }).att ?? {};
    return Object.values(att).flatMap((abilities) => Object.keys(abilities)).join(",");
  } catch {
    return "?";
  }
}

type Shape = "list+get+put" | "get+put (no list)";
const origins = ["https://localhost", "capacitor://localhost"] as const;
const cases: Array<{ shape: Shape; hosted: boolean | null; sessionHost: string }> = [
  { shape: "list+get+put", hosted: true, sessionHost: DEFAULT_NODE },
  { shape: "list+get+put", hosted: false, sessionHost: DEFAULT_NODE },
  { shape: "list+get+put", hosted: true, sessionHost: OTHER_NODE },
  { shape: "get+put (no list)", hosted: null, sessionHost: DEFAULT_NODE },
];

beforeEach(() => undefined);
afterEach(() => {
  globalThis.fetch = original;
  if (priorWindow) Object.defineProperty(globalThis, "window", priorWindow);
  else delete (globalThis as { window?: unknown }).window;
});

const rows: string[] = [];
for (const origin of origins) for (const spec of cases) {
  test(`${origin} | ${spec.shape} | hosted=${spec.hosted} | session host ${spec.sessionHost.replace("https://", "")}`, async () => {
    const proof = await signedRestorableSession({
      privateKey: KEY,
      abilities: { kv: { "tinychat/": spec.shape === "list+get+put"
        ? ["tinycloud.kv/get", "tinycloud.kv/put", "tinycloud.kv/list"] : ["tinycloud.kv/get", "tinycloud.kv/put"] } },
    });
    const storage = new MemorySessionStorage();
    await storage.save(proof.address, {
      address: proof.address, chainId: proof.chainId, sessionKey: JSON.stringify(proof.jwk),
      siwe: proof.siwe, signature: proof.signature, expiresAt: proof.expiresAt,
      createdAt: new Date().toISOString(), version: "1.0", tinycloudHosts: [spec.sessionHost],
      tinycloudSession: {
        delegationHeader: proof.delegationHeader, delegationCid: proof.delegationCid,
        spaceId: proof.spaceId, verificationMethod: proof.verificationMethod,
      },
    });
    const url = new URL(origin.replace("capacitor://", "http://"));
    Object.defineProperty(globalThis, "window", { configurable: true, writable: true, value: {
      location: { origin, host: url.host, hostname: url.hostname, protocol: origin.split(":")[0] + ":", href: `${origin}/` },
      addEventListener: () => undefined, removeEventListener: () => undefined,
    } });

    const log: string[] = [];
    globalThis.fetch = (async (input: RequestInfo | URL, init?: RequestInit) => {
      const request = input instanceof Request ? input : undefined;
      const target = new URL(request?.url ?? String(input));
      const method = init?.method ?? request?.method ?? "GET";
      if (target.origin === REGISTRY) {
        log.push(`${method} registry${target.pathname.replace(/\/[^/]+$/, "/…")} -> 404`);
        return new Response(REGISTRY_NOT_FOUND_BODY, { status: 404, headers: { "content-type": "application/json" } });
      }
      const host = target.origin.replace("https://", "");
      if (target.pathname === "/info") { log.push(`${method} ${host}/info`); return Response.json({ protocol: 1, version: "1.26.22", features: [] }); }
      if (target.pathname === "/delegate") { log.push(`${method} ${host}/delegate`); return Response.json({ activated: [proof.spaceId], skipped: [] }); }
      if (target.pathname === "/invoke") {
        const abilities = abilitiesOf(request, init);
        const hosted = spec.hosted === true;
        const status = hosted ? (abilities.includes("kv/get") ? 404 : 200) : 404;
        log.push(`${method} ${host}/invoke [${abilities}] -> ${status}`);
        if (status === 200) return abilities.includes("kv/list") ? Response.json({ keys: [] }) : new Response(null, { status: 200 });
        return new Response(hosted ? "Key not found" : "Space not found", { status });
      }
      log.push(`${method} ${host}${target.pathname} -> THROWN(unexpected)`);
      throw new Error(`Unexpected fetch: ${target.origin}${target.pathname}`);
    }) as typeof fetch;

    // As tinychat packages/client/src/tinycloud.ts restoreTinyCloudWebSession builds it.
    const tcw = new TinyCloudWeb({
      tinycloudHosts: [spec.sessionHost, DEFAULT_NODE].filter((host, index, hosts) => hosts.indexOf(host) === index),
      tinycloudRegistryUrl: REGISTRY, newUserHost: null, autoCreateSpace: false, sessionStorage: storage,
      includeAccountRegistryPermissions: false, ui: { button: false, platform: "web" }, autoBootstrapAccount: false,
      autoDiscoverLocalNode: false,
      provider: { request: async ({ method }: { method: string }) => {
        if (method === "eth_accounts" || method === "eth_requestAccounts") return [proof.address];
        if (method === "eth_chainId") return `0x${proof.chainId.toString(16)}`;
        throw new Error(`read-only provider: ${method}`);
      } },
    } as ConstructorParameters<typeof TinyCloudWeb>[0]);

    const restored = await tcw.restoreSession(proof.address);
    const afterRestore = log.length;
    const check = await checkAccountSetup(tcw as never);
    const afterCheck = log.length;
    const put = await tcw.kv.put("tinychat/threads/x", { v: 1 });
    const putOutcome = put.ok ? "ok" : `Result error ${JSON.stringify({ code: put.error?.code, cause: put.error?.cause?.code, message: String(put.error?.message ?? "").slice(0, 80) })}`;
    const stored = await storage.load(proof.address);
    const row = [
      `### origin=${origin} shape="${spec.shape}" hosted=${spec.hosted} sessionHost=${spec.sessionHost}`,
      `restore: ${restored.status}`,
      `restore calls: ${JSON.stringify(log.slice(0, afterRestore))}`,
      `checkAccountSetup (kv.get): ${check}`,
      `  calls: ${JSON.stringify(log.slice(afterRestore, afterCheck))}`,
      `kv.put: ${putOutcome}`,
      `  calls: ${JSON.stringify(log.slice(afterCheck))}`,
      `stored session kept: ${stored !== null}`,
    ].join("\n");
    rows.push(row);
    console.log(row);
    expect(restored.status).toBe("restored");
  });
}
