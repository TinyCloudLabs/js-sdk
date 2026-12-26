import { afterEach, beforeEach, expect, test } from "bun:test";
import { NodeWasmBindings, PrivateKeySigner, TinyCloudNode } from "@tinycloud/node-sdk";
import { principalDid, REGISTRY_NOT_FOUND_BODY } from "@tinycloud/sdk-core";
import { generateKey } from "./local-key.js";
import { onboardingHandoff } from "./onboarding-handoff.js";
import { onboardingPlan } from "./onboarding-scope.js";

const HOST = "https://node.handoff.test";
const REGISTRY = "https://registry.handoff.test";
const CROCKFORD = "0123456789ABCDEFGHJKMNPQRSTVWXYZ";

const originalFetch = globalThis.fetch;
/** The authorization of every delegation sent to the node. */
let sent: string[];
beforeEach(() => {
  sent = [];
  // A node that lists the feature under which the SDK signs a start by default.
  globalThis.fetch = (async (input: string | URL | Request, init?: RequestInit) => {
    const url = String(input);
    if (url.startsWith(`${REGISTRY}/`)) return new Response(REGISTRY_NOT_FOUND_BODY, { status: 404, headers: { "content-type": "application/json" } });
    if (url === `${HOST}/info`) return Response.json({ protocol: 1, version: "1.26.61", features: ["delegation-inherited-start-v1"] });
    if (url === `${HOST}/delegate`) {
      sent.push(new Headers(init?.headers).get("Authorization")!);
      return Response.json({ activated: ["space"], skipped: [] });
    }
    throw new Error(`Unexpected request: ${url}`);
  }) as typeof fetch;
});
afterEach(() => { globalThis.fetch = originalFetch; });

/** The session `tinycloud onboard` holds after the owner approved it for 30 days. */
async function onboardedNode() {
  const wasm = new NodeWasmBindings();
  const signer = new PrivateKeySigner("1".padStart(64, "0"));
  const address = await signer.getAddress();
  const { permissions } = onboardingPlan();
  const { did, jwk } = generateKey();
  const spaceId = wasm.makeSpaceId(address, 1, "applications");
  const spaceAbilities: Record<string, Record<string, Record<string, string[]>>> = {};
  for (const { space, service, path, actions } of permissions) {
    const byService = spaceAbilities[wasm.makeSpaceId(address, 1, space!)] ??= { capabilities: { "": ["tinycloud.capabilities/read"] } };
    (byService[service.slice("tinycloud.".length)] ??= {})[path] = actions;
  }
  const now = Date.now();
  const prepared = wasm.prepareSession({
    abilities: spaceAbilities[spaceId], spaceAbilities, address, chainId: 1, domain: "cli.tinycloud.xyz",
    spaceId, jwk, issuedAt: new Date(now).toISOString(), expirationTime: new Date(now + 30 * 86_400_000).toISOString(),
  });
  const signature = await signer.signMessage(prepared.siwe);
  const session = wasm.completeSessionSetup({ ...prepared, signature });
  const node = new TinyCloudNode({ host: HOST, tinycloudRegistryUrl: REGISTRY, autoBootstrapAccount: false });
  await node.restoreSession({ ...session, address, chainId: 1, spaceId, jwk, verificationMethod: did,
    siwe: prepared.siwe, signature, tinycloudHosts: [HOST] });
  const empty = { ok: true, data: { keys: [], truncated: false } };
  Object.assign(node, { kvForSpace: () => ({ list: async () => empty, put: async () => ({ ok: true }) }) });
  sent = [];
  return { node, permissions, spaceId, approvalCid: session.delegationCid };
}

const signed = (ucan: string): { nbf?: number; exp: number } => JSON.parse(Buffer.from(ucan.split(".")[1]!, "base64url").toString());

/** The delegation a setup link carries, after its 32-byte key. */
function linkUcan(url: string): string {
  const bytes: number[] = [];
  let bits = 0;
  let pending = 0;
  for (const char of url.slice(url.indexOf("#tch1") + 5)) {
    pending = ((pending << 5) | CROCKFORD.indexOf(char)) & 0xffff;
    bits += 5;
    if (bits >= 8) bytes.push((pending >>> (bits -= 8)) & 255);
  }
  return Buffer.from(bytes.slice(32)).toString("ascii");
}

test("the setup link carries no start and lasts at most 24 hours, on a node where the SDK signs a start by default", async () => {
  const { node, permissions, spaceId, approvalCid } = await onboardedNode();
  const handoff = await onboardingHandoff(permissions, approvalCid, async () => node);
  if (!("url" in handoff)) throw new Error(`no setup link: ${handoff.message}`);
  const ucan = linkUcan(handoff.url);
  expect(sent).toEqual([ucan]);
  expect(signed(ucan)).not.toHaveProperty("nbf");
  expect(signed(ucan).exp).toBeLessThanOrEqual(Math.floor(Date.now() / 1000) + 86_400);

  // The same session on the same node: any other delegation does get the default start.
  const { delegation } = await node.delegateTo(principalDid(generateKey().did),
    [{ service: "tinycloud.kv", space: spaceId, path: "xyz.tinycloud.one/", actions: ["tinycloud.kv/get"] }], { expiry: "1h" });
  expect(signed(delegation.delegationHeader.Authorization)).toHaveProperty("nbf");
});
