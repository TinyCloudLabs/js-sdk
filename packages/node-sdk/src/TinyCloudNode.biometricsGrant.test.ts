// The OpenKey sign-in carries the manifest's `biometrics` block, surfaces the grant OpenKey returns as
// `node.biometricsGrant`, and `node.biometrics()` signs biometrics requests with the real session key.
// Simulated OpenKey: an authorize function that signs the prepared SIWE with a local key. Nothing reaches OpenKey.

import { afterEach, beforeEach, describe, expect, spyOn, test } from "bun:test";
import { createHash } from "node:crypto";

import type { BiometricsGrantResultV1, Manifest } from "@tinycloud/sdk-core";
import { NodeWasmBindings } from "./NodeWasmBindings";
import { TinyCloudNode } from "./TinyCloudNode";
import { PrivateKeySigner } from "./signers/PrivateKeySigner";
import { wireOpenKeyAuthorize } from "./authorization/openKeyBridge";
import type { OpenKeyAuthorizeInput } from "./authorization/NodeUserAuthorization";
import { richResultFor } from "./test-support/openkey-result";
import { unregisteredLocationRegistryResponse } from "./test-support/unregistered-location-registry";

const REGISTRY_ORIGIN = "https://registry.biometrics-grant.test";
const INVOKE_URL = "https://api.openkey.so/api/biometrics/invoke";
const PRIVATE_KEY = "4f3edf983ac636a65a842ce7c78d9aa706d3b113bce036f4d9c5c1b5605dce6f";

interface BioCall { url: string; init: RequestInit }
let bioCalls: BioCall[];
let bioReply: (op: string) => Response;
let originalFetch: typeof globalThis.fetch;

beforeEach(() => {
  bioCalls = [];
  bioReply = (op) => Response.json(op === "match" ? { match: true } : {});
  originalFetch = globalThis.fetch;
  globalThis.fetch = (async (input: RequestInfo | URL, init?: RequestInit) => {
    const metadata = unregisteredLocationRegistryResponse(input, REGISTRY_ORIGIN, init);
    if (metadata) return metadata;
    const url = String(input);
    if (url.startsWith(INVOKE_URL)) {
      bioCalls.push({ url, init: init ?? {} });
      return bioReply(url.slice(INVOKE_URL.length + 1));
    }
    if (url.endsWith("/info")) return Response.json({ protocol: 1, version: "1.0.0", features: [] });
    if (url.endsWith("/delegate") && init?.method === "POST") return Response.json({ activated: ["space"], skipped: [] });
    throw new Error(`Unexpected fetch: ${url}`);
  }) as unknown as typeof globalThis.fetch;
});

afterEach(() => {
  globalThis.fetch = originalFetch;
});

const BIOMETRICS = {
  modality: "voiceprint",
  actions: ["match"],
  purpose: "Confirm it is you when you call support",
  retention: "Until you revoke it",
  exported: false,
  audioStored: false,
} as const;

function manifest(withBiometrics: boolean): Manifest {
  return {
    app_id: "xyz.tinycloud.example.voice",
    name: "Biometrics example",
    defaults: false,
    permissions: [
      { service: "tinycloud.kv", path: "items/", actions: ["tinycloud.kv/get"] },
      ...(withBiometrics
        ? [{ service: "tinycloud.biometrics", space: "biometrics", path: "voiceprint", actions: ["tinycloud.biometrics.voiceprint/enroll"] }]
        : []),
    ],
    ...(withBiometrics ? { biometrics: { ...BIOMETRICS, actions: [...BIOMETRICS.actions] } } : {}),
  };
}

function makeNode(withBiometrics = true, openKeyHost?: string) {
  const signer = new PrivateKeySigner(PRIVATE_KEY);
  const node = new TinyCloudNode({
    tinycloudRegistryUrl: REGISTRY_ORIGIN,
    signer,
    wasmBindings: new NodeWasmBindings(),
    host: "https://tinycloud.test",
    autoCreateSpace: false,
    autoBootstrapAccount: false,
    includeAccountRegistryPermissions: false,
    manifest: manifest(withBiometrics),
    ...(openKeyHost === undefined ? {} : { openKeyHost }),
  } as ConstructorParameters<typeof TinyCloudNode>[0]);
  return { node, signer };
}

async function grantFor(signer: PrivateKeySigner, delegationCid: string): Promise<BiometricsGrantResultV1> {
  const address = await signer.getAddress();
  return {
    status: "granted",
    delegationCid,
    delegation: Buffer.from(JSON.stringify({ siwe: "siwe", signature: "0x00" })).toString("base64url"),
    ownerDid: `did:pkh:eip155:1:${address}`,
    spaceId: `tinycloud:pkh:eip155:1:${address}:biometrics`,
    expiresAt: new Date(Date.now() + 30 * 86_400_000).toISOString(),
    actions: ["match", "enroll"],
    invokeUrl: INVOKE_URL,
    storageHost: null,
  };
}

/** Sign in, letting `biometrics` build the grant the simulated OpenKey returns. */
async function signIn(
  node: TinyCloudNode,
  signer: PrivateKeySigner,
  biometrics?: (request: OpenKeyAuthorizeInput) => Promise<unknown>,
) {
  let sent: OpenKeyAuthorizeInput | undefined;
  await node.signInWithOpenKey(async (request) => {
    sent = request;
    const result = await richResultFor(signer, request.siwe);
    const extra = biometrics === undefined ? undefined : await biometrics(request);
    return extra === undefined ? result : { ...result, biometrics: extra as BiometricsGrantResultV1 };
  });
  return sent!;
}

const decodeJwt = (token: string) =>
  JSON.parse(Buffer.from(token.split(".")[1]!, "base64url").toString()) as {
    iss: string;
    prf: string[];
    fct?: unknown;
    att: Record<string, Record<string, unknown>>;
  };

describe("the request", () => {
  test("carries the validated biometrics block and keeps biometric entries out of the SIWE", async () => {
    const { node, signer } = makeNode();
    const sent = await signIn(node, signer);
    expect(sent.biometrics).toEqual({
      ...BIOMETRICS,
      actions: ["match", "enroll"],
      durationSeconds: 2_592_000,
    });
    expect(sent.siwe).not.toContain(":biometrics");
    expect(sent.siwe).not.toContain("tinycloud.biometrics");
  });

  test("has no biometrics key when the manifest does not ask for it", async () => {
    const { node, signer } = makeNode(false);
    const sent = await signIn(node, signer);
    expect(Object.keys(sent)).not.toContain("biometrics");
  });

  test("the OpenKey bridge forwards biometrics both ways", async () => {
    let received: Record<string, unknown> | undefined;
    const granted = { status: "declined" } as const;
    const authorize = wireOpenKeyAuthorize({
      async authorizeTinyCloud(request) {
        received = request as Record<string, unknown>;
        return {
          protocolVersion: 1,
          address: "0x0000000000000000000000000000000000000001",
          signature: "signature",
          signedMessage: "siwe",
          selectedActionKeys: [],
          permissions: [],
          biometrics: granted,
        };
      },
    });
    const request = { ...BIOMETRICS, actions: ["match" as const], durationSeconds: 60 };
    const result = await authorize({
      protocolVersion: 1,
      siwe: "siwe",
      jwk: { kty: "OKP", crv: "Ed25519", x: "public" },
      verificationMethod: "did:key:test",
      biometrics: request,
    });
    expect(received?.biometrics).toEqual(request);
    expect(result.biometrics).toEqual(granted);
  });
});

describe("the grant", () => {
  test("a granted result is surfaced and the client signs with the session key", async () => {
    const { node, signer } = makeNode();
    let cid = "";
    await signIn(node, signer, async () => grantFor(signer, (cid = "bafkreiawgyo2atuc7bupibampytyggb6ewzopynbsrgrwxjs7ic4shd7nu")));
    const grant = node.biometricsGrant;
    expect(grant?.status).toBe("granted");
    expect(grant?.delegationCid).toBe(cid);
    expect(grant?.actions).toEqual(["match", "enroll"]);

    const embedding = new Float32Array([0.5, -1, 2]);
    const matched = await node.biometrics().match({ embedding_fp32_b64: embedding, model_id: "ecapa-v1" });
    expect(matched).toBe(true);

    expect(bioCalls).toHaveLength(1);
    const { url, init } = bioCalls[0]!;
    expect(url).toBe(`${INVOKE_URL}/match`);
    const body = init.body as string;
    expect(JSON.parse(body)).toEqual({
      embedding_fp32_b64: Buffer.from(embedding.buffer).toString("base64"),
      dim: 3,
      model_id: "ecapa-v1",
    });
    const headers = init.headers as Record<string, string>;
    expect(headers["Content-Type"]).toBe("application/json");
    expect(headers.Authorization).not.toMatch(/^Bearer /);

    const payload = decodeJwt(headers.Authorization!);
    expect(payload.prf).toEqual([cid]);
    expect(payload.iss.split("#", 1)[0]).toBe(node.session!.verificationMethod.split("#", 1)[0]);
    expect(JSON.stringify(payload.att)).toContain(`${grant!.spaceId}/biometrics.voiceprint/biometrics/voiceprint/v1`);
    expect(JSON.stringify(payload.att)).toContain("tinycloud.biometrics.voiceprint/match");
    expect(JSON.stringify(payload.fct)).toContain(createHash("sha256").update(body).digest("hex"));
    expect(JSON.stringify(payload.fct)).toContain('"/api/biometrics/invoke/match"');
    expect(bioCalls[0]!.init.redirect).toBe("error");
    expect(JSON.stringify(payload.fct)).toContain('"audience":"https://api.openkey.so"');
  });

  test("status and revoke sign with the first granted action; enroll uses enroll", async () => {
    const { node, signer } = makeNode();
    await signIn(node, signer, async () => grantFor(signer, "bafkreiawgyo2atuc7bupibampytyggb6ewzopynbsrgrwxjs7ic4shd7nu"));
    bioReply = (op) =>
      Response.json(op === "status" ? { enrolled: true, live: false } : op === "revoke" ? { revoked: true } : { enrolled: true });
    const client = node.biometrics();
    expect(await client.status()).toEqual({ enrolled: true, live: false, storageHost: null });
    expect(await client.revoke()).toBeUndefined();
    await client.enroll({ schema: "voiceprint-template/v1", embedding_fp32_b64: "AAAAPw==", dim: 1, model_id: "m" } as never);
    const actions = bioCalls.map(({ init }) => JSON.stringify(decodeJwt((init.headers as Record<string, string>).Authorization!).att));
    expect(actions[0]).toContain("voiceprint/match");
    expect(actions[1]).toContain("voiceprint/match");
    expect(actions[2]).toContain("voiceprint/enroll");
    expect(bioCalls.map(({ init }) => init.body)).toEqual(["{}", "{}", JSON.stringify({ template: { schema: "voiceprint-template/v1", embedding_fp32_b64: "AAAAPw==", dim: 1, model_id: "m" } })]);
  });

  test("a non-2xx response throws with the server error code", async () => {
    const { node, signer } = makeNode();
    await signIn(node, signer, async () => grantFor(signer, "bafkreiawgyo2atuc7bupibampytyggb6ewzopynbsrgrwxjs7ic4shd7nu"));
    bioReply = () => Response.json({ error: "not_enrolled" }, { status: 404 });
    await expect(node.biometrics().status()).rejects.toMatchObject({ status: 404, code: "not_enrolled" });
  });

  test("a declined or absent grant does not fail the sign-in", async () => {
    for (const reply of [async () => ({ status: "declined" }), async () => ({ status: "error", code: "popup_required" }), undefined]) {
      const { node, signer } = makeNode();
      await signIn(node, signer, reply);
      expect(node.session).toBeDefined();
      expect(node.biometricsGrant).toBeUndefined();
      expect(() => node.biometrics()).toThrow("No biometrics grant");
    }
  });

  test("a malformed grant is dropped and the sign-in still succeeds", async () => {
    const warn = spyOn(console, "warn").mockImplementation(() => {});
    try {
      const { node, signer } = makeNode();
      await signIn(node, signer, async () => ({ ...(await grantFor(signer, "bafkreiawgyo2atuc7bupibampytyggb6ewzopynbsrgrwxjs7ic4shd7nu")), invokeUrl: "http://biometrics.test" }));
      expect(node.session).toBeDefined();
      expect(node.biometricsGrant).toBeUndefined();
      expect(warn).toHaveBeenCalled();
    } finally {
      warn.mockRestore();
    }
  });

  test("a grant on another origin than the OpenKey API is dropped", async () => {
    const warn = spyOn(console, "warn").mockImplementation(() => {});
    try {
      const { node, signer } = makeNode();
      await signIn(node, signer, async () => ({ ...(await grantFor(signer, "bafkreiawgyo2atuc7bupibampytyggb6ewzopynbsrgrwxjs7ic4shd7nu")), invokeUrl: "https://elsewhere.test/invoke" }));
      expect(node.session).toBeDefined();
      expect(node.biometricsGrant).toBeUndefined();
      expect(String(warn.mock.calls[0]?.[0])).toContain("invokeUrl must be on https://api.openkey.so");
    } finally {
      warn.mockRestore();
    }
  });

  test("openKeyHost moves the accepted origin, for the grant and the client", async () => {
    const { node, signer } = makeNode(true, "http://localhost:5173");
    const grant = { ...(await grantFor(signer, "bafkreiawgyo2atuc7bupibampytyggb6ewzopynbsrgrwxjs7ic4shd7nu")), invokeUrl: "http://localhost:5173/api/biometrics/invoke" };
    await signIn(node, signer, async () => grant);
    expect(node.biometricsGrant?.invokeUrl).toBe(grant.invokeUrl);
    // A grant passed in for another origin is refused by the client.
    expect(() => node.biometrics({ ...grant, invokeUrl: INVOKE_URL } as never)).toThrow("invokeUrl must be on http://localhost:5173");
  });

  test("a grant is ignored when the manifest did not ask for biometrics", async () => {
    const { node, signer } = makeNode(false);
    await signIn(node, signer, async () => grantFor(signer, "bafkreiawgyo2atuc7bupibampytyggb6ewzopynbsrgrwxjs7ic4shd7nu"));
    expect(node.biometricsGrant).toBeUndefined();
  });

  test("sign-out clears the grant", async () => {
    const { node, signer } = makeNode();
    await signIn(node, signer, async () => grantFor(signer, "bafkreiawgyo2atuc7bupibampytyggb6ewzopynbsrgrwxjs7ic4shd7nu"));
    expect(node.biometricsGrant).toBeDefined();
    await node.signOut();
    expect(node.biometricsGrant).toBeUndefined();
  });
});
