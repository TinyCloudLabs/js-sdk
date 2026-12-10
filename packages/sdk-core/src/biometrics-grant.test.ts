import { describe, expect, test } from "bun:test";
import { createHash } from "node:crypto";

import {
  BiometricsGrantValidationError,
  BiometricsRequestError,
  createBiometricsClient,
  encodeFloat32Base64,
  openKeyBiometricsInvokeOrigin,
  parseBiometricsGrantResult,
  parseBiometricsInvokeUrl,
  splitManifestBiometrics,
  validateManifestBiometrics,
  type BiometricsGrant,
} from "./biometrics-grant";
import { composeManifestRequest, resolveManifest, validateManifest, type Manifest } from "./manifest";

const GOOD = {
  modality: "voiceprint",
  actions: ["match"],
  purpose: "  Confirm it is you  ",
  retention: "Until you revoke it",
  exported: false,
  audioStored: false,
};

describe("validateManifestBiometrics", () => {
  test("accepts a good block, trims text and fills the default duration", () => {
    expect(validateManifestBiometrics(GOOD)).toEqual({
      ...GOOD,
      purpose: "Confirm it is you",
      durationSeconds: 2_592_000,
    } as never);
    expect(
      validateManifestBiometrics({ ...GOOD, actions: ["enroll", "match"], durationSeconds: 60, legalEntity: " Acme Inc " }),
    ).toMatchObject({ actions: ["enroll", "match"], durationSeconds: 60, legalEntity: "Acme Inc" });
    expect(validateManifestBiometrics({ ...GOOD, durationSeconds: 31_536_000 }).durationSeconds).toBe(31_536_000);
  });

  const bad: Array<[string, unknown, string]> = [
    ["not an object", "voiceprint", "must be an object"],
    ["an array", [], "must be an object"],
    ["an unknown key", { ...GOOD, extra: 1 }, 'unknown field "extra"'],
    ["another modality", { ...GOOD, modality: "face" }, "modality"],
    ["no modality", { ...GOOD, modality: undefined }, "modality"],
    ["empty actions", { ...GOOD, actions: [] }, "actions"],
    ["actions not an array", { ...GOOD, actions: "match" }, "actions"],
    ["an unknown action", { ...GOOD, actions: ["extract"] }, "unknown action"],
    ["duplicate actions", { ...GOOD, actions: ["match", "match"] }, "duplicates"],
    ["blank purpose", { ...GOOD, purpose: "   " }, "purpose"],
    ["long purpose", { ...GOOD, purpose: "x".repeat(281) }, "purpose"],
    ["purpose not a string", { ...GOOD, purpose: 1 }, "purpose"],
    ["missing retention", { ...GOOD, retention: undefined }, "retention"],
    ["long retention", { ...GOOD, retention: "x".repeat(281) }, "retention"],
    ["exported true", { ...GOOD, exported: true }, "exported"],
    ["exported missing", { ...GOOD, exported: undefined }, "exported"],
    ["audioStored true", { ...GOOD, audioStored: true }, "audioStored"],
    ["duration too short", { ...GOOD, durationSeconds: 59 }, "durationSeconds"],
    ["duration too long", { ...GOOD, durationSeconds: 31_536_001 }, "durationSeconds"],
    ["duration not an integer", { ...GOOD, durationSeconds: 60.5 }, "durationSeconds"],
    ["duration a string", { ...GOOD, durationSeconds: "60" }, "durationSeconds"],
    ["blank legalEntity", { ...GOOD, legalEntity: " " }, "legalEntity"],
    ["long legalEntity", { ...GOOD, legalEntity: "x".repeat(201) }, "legalEntity"],
  ];
  for (const [label, value, message] of bad) {
    test(`refuses ${label}`, () => {
      expect(() => validateManifestBiometrics(value)).toThrow(BiometricsGrantValidationError);
      expect(() => validateManifestBiometrics(value)).toThrow(message);
    });
  }

  const controls = ["\u0000", "\u0007", "\u007f", "\u00ad", "\u200b", "\u200e", "\u200f", "\u202a", "\u202e", "\u2066", "\u2069", "\u2028", "\u2029", "\ufeff", "\n", "\t"];
  for (const field of ["purpose", "retention", "legalEntity"] as const) {
    test(`refuses control and format characters in ${field}`, () => {
      for (const char of controls) {
        const value = { ...GOOD, [field]: `Acme${char}Inc` };
        expect(() => validateManifestBiometrics(value)).toThrow(`${field} must not contain control or format characters`);
      }
      // Leading or trailing ones are refused too, not trimmed away.
      expect(() => validateManifestBiometrics({ ...GOOD, [field]: "\u202eAcme" })).toThrow("control or format");
      expect(() => validateManifestBiometrics({ ...GOOD, [field]: "Acme\ufeff" })).toThrow("control or format");
    });
  }

  test("ordinary non-ASCII text is accepted", () => {
    expect(validateManifestBiometrics({ ...GOOD, purpose: "Vérifier votre voix — 確認", legalEntity: "Ünïcode GmbH" }).purpose).toBe(
      "Vérifier votre voix — 確認",
    );
  });

  test("text at the limits is accepted", () => {
    expect(validateManifestBiometrics({ ...GOOD, purpose: "x".repeat(280), legalEntity: "y".repeat(200) }).purpose).toHaveLength(280);
  });
});

const KV = { service: "tinycloud.kv", path: "items/", actions: ["tinycloud.kv/get"] };

describe("splitManifestBiometrics", () => {
  test("removes biometric entries and merges their actions", () => {
    const manifest = {
      permissions: [
        KV,
        { service: "tinycloud.biometrics", space: "biometrics", path: "voiceprint", actions: ["tinycloud.biometrics.voiceprint/enroll"] },
        { service: "tinycloud.biometrics.voiceprint", path: "", actions: ["match"] },
      ],
      biometrics: GOOD,
    } as unknown as Manifest;
    const before = JSON.stringify(manifest);
    const split = splitManifestBiometrics(manifest);
    expect(split.permissions).toEqual([KV]);
    expect(split.biometrics?.actions).toEqual(["match", "enroll"]);
    expect(JSON.stringify(manifest)).toBe(before);
  });

  test("detects entries by space, service or action", () => {
    for (const entry of [
      { service: "tinycloud.kv", space: "biometrics", path: "", actions: ["tinycloud.biometrics.voiceprint/match"] },
      { service: "tinycloud.kv", space: "tinycloud:pkh:eip155:1:0xabc:biometrics", path: "", actions: ["tinycloud.biometrics.voiceprint/match"] },
      { service: "biometrics.voiceprint", path: "", actions: ["tinycloud.biometrics.voiceprint/match"] },
      { service: "tinycloud.kv", path: "", actions: ["tinycloud.biometrics.voiceprint/match"] },
    ]) {
      const split = splitManifestBiometrics({ permissions: [KV, entry], biometrics: GOOD } as unknown as Manifest);
      expect(split.permissions).toEqual([KV]);
    }
  });

  test("keeps a manifest without biometrics unchanged", () => {
    const manifest = { permissions: [KV] } as Manifest;
    expect(splitManifestBiometrics(manifest)).toEqual({ permissions: manifest.permissions });
  });

  test("refuses any other biometric action", () => {
    for (const action of ["tinycloud.biometrics.voiceprint/extract", "tinycloud.biometrics/admin", "biometrics.voiceprint/match"]) {
      const manifest = { permissions: [{ service: "tinycloud.biometrics", path: "", actions: [action] }], biometrics: GOOD };
      expect(() => splitManifestBiometrics(manifest as unknown as Manifest)).toThrow("only tinycloud.biometrics.voiceprint/match");
    }
  });

  test("refuses biometric entries without a biometrics block", () => {
    const manifest = { permissions: [{ service: "tinycloud.biometrics", path: "", actions: ["tinycloud.biometrics.voiceprint/match"] }] };
    expect(() => splitManifestBiometrics(manifest as unknown as Manifest)).toThrow("add a manifest.biometrics block");
  });
});

describe("manifest integration", () => {
  const manifest = {
    app_id: "xyz.tinycloud.example.voice",
    name: "Voice",
    defaults: false,
    permissions: [KV, { service: "tinycloud.biometrics", space: "biometrics", path: "", actions: ["tinycloud.biometrics.voiceprint/enroll"] }],
    biometrics: GOOD,
  } as unknown as Manifest;

  test("resolveManifest keeps the validated block and leaves biometrics out of the resources", () => {
    const resolved = resolveManifest(manifest);
    expect(resolved.biometrics).toMatchObject({ actions: ["match", "enroll"], purpose: "Confirm it is you", durationSeconds: 2_592_000 });
    expect(JSON.stringify(resolved.resources)).not.toContain("biometrics");
  });

  test("composeManifestRequest carries it once", () => {
    expect(composeManifestRequest([manifest]).biometrics?.actions).toEqual(["match", "enroll"]);
    expect(composeManifestRequest([{ ...manifest, biometrics: undefined, permissions: [KV] }]).biometrics).toBeUndefined();
    expect(() => composeManifestRequest([manifest, { ...manifest, app_id: "xyz.tinycloud.example.other" }])).toThrow("only one");
  });

  test("validateManifest refuses a bad block", () => {
    expect(() => validateManifest({ ...manifest, biometrics: { ...GOOD, exported: true } } as unknown as Manifest)).toThrow("exported");
  });
});

const ADDRESS = "0xe8c2ab8468210C4b507C0563A10da60990eaa792";
const GRANT: BiometricsGrant = {
  status: "granted",
  delegationCid: "bafkreiawgyo2atuc7bupibampytyggb6ewzopynbsrgrwxjs7ic4shd7nu",
  delegation: Buffer.from(JSON.stringify({ siwe: "s", signature: "0x" })).toString("base64url"),
  ownerDid: `did:pkh:eip155:1:${ADDRESS}`,
  spaceId: `tinycloud:pkh:eip155:1:${ADDRESS}:biometrics`,
  expiresAt: "2027-01-08T00:00:00.000Z",
  actions: ["match"],
  invokeUrl: "https://bio.example/v1/voiceprint/",
  storageHost: "https://node.tinycloud.xyz",
};

describe("parseBiometricsGrantResult", () => {
  test("accepts granted and declined results and copies known fields only", () => {
    expect(parseBiometricsGrantResult({ ...GRANT, extra: 1 }, { address: ADDRESS.toLowerCase(), actions: ["match"] })).toEqual(GRANT);
    expect(parseBiometricsGrantResult({ status: "declined" })).toEqual({ status: "declined" });
    expect(parseBiometricsGrantResult({ status: "error", code: "popup_required", extra: 1 })).toEqual({ status: "error", code: "popup_required" });
  });

  test("storageHost may be null, and a missing one reads as null", () => {
    expect(parseBiometricsGrantResult({ ...GRANT, storageHost: null })).toMatchObject({ storageHost: null });
    const { storageHost: _omitted, ...withoutHost } = GRANT;
    expect(parseBiometricsGrantResult(withoutHost)).toMatchObject({ storageHost: null });
  });

  const bad: Array<[string, Record<string, unknown>]> = [
    ["status", { status: "maybe" }],
    ["cid", { delegationCid: "not a cid" }],
    ["delegation", { delegation: "not base64url!" }],
    ["space", { spaceId: `tinycloud:pkh:eip155:1:${ADDRESS}:default` }],
    ["owner", { ownerDid: "did:pkh:eip155:1:0x0000000000000000000000000000000000000001" }],
    ["expiry", { expiresAt: "soon" }],
    ["actions", { actions: ["extract"] }],
    ["duplicate actions", { actions: ["match", "match"] }],
    ["an action not requested", { actions: ["match", "enroll"] }],
    ["invokeUrl", { invokeUrl: "http://bio.example" }],
    ["storageHost", { storageHost: 42 }],
    ["error code", { status: "error", code: "" }],
  ];
  for (const [label, patch] of bad) {
    test(`refuses a bad ${label}`, () => {
      expect(() => parseBiometricsGrantResult({ ...GRANT, ...patch }, { address: ADDRESS, actions: ["match"] })).toThrow(
        BiometricsGrantValidationError,
      );
    });
  }

  test("with invokeOrigin, refuses a grant whose invokeUrl is on another origin", () => {
    expect(parseBiometricsGrantResult(GRANT, { invokeOrigin: "https://bio.example" })).toEqual(GRANT);
    for (const origin of ["https://api.openkey.so", "https://bio.example:8443", "http://bio.example"]) {
      expect(() => parseBiometricsGrantResult(GRANT, { invokeOrigin: origin })).toThrow("invokeUrl must be on");
    }
  });

  test("refuses a grant for another address", () => {
    expect(() => parseBiometricsGrantResult(GRANT, { address: "0x0000000000000000000000000000000000000001" })).toThrow();
  });
});

describe("parseBiometricsInvokeUrl", () => {
  test("allows https and localhost http only", () => {
    expect(parseBiometricsInvokeUrl("https://bio.example/x").href).toBe("https://bio.example/x");
    for (const url of ["http://localhost:8787/v1", "http://127.0.0.1/v1", "http://[::1]/v1"]) {
      expect(parseBiometricsInvokeUrl(url).protocol).toBe("http:");
    }
    for (const url of ["http://bio.example", "ftp://bio.example", "https://u:p@bio.example", "https://bio.example/?q=1", "https://bio.example/#h", "nope"]) {
      expect(() => parseBiometricsInvokeUrl(url)).toThrow();
    }
  });
});

describe("openKeyBiometricsInvokeOrigin", () => {
  test("is the API origin of the OpenKey host", () => {
    expect(openKeyBiometricsInvokeOrigin()).toBe("https://api.openkey.so");
    expect(openKeyBiometricsInvokeOrigin("https://openkey.so/")).toBe("https://api.openkey.so");
    expect(openKeyBiometricsInvokeOrigin("https://staging.openkey.so")).toBe("https://api.staging.openkey.so");
    expect(openKeyBiometricsInvokeOrigin("http://localhost:5173")).toBe("http://localhost:5173");
    expect(() => openKeyBiometricsInvokeOrigin("not a url")).toThrow();
  });
});

describe("encodeFloat32Base64", () => {
  test("encodes little-endian float32", () => {
    const values = new Float32Array([1, -2.5, 0.125]);
    const expected = Buffer.alloc(12);
    values.forEach((v, i) => expected.writeFloatLE(v, i * 4));
    expect(encodeFloat32Base64(values)).toBe(expected.toString("base64"));
  });
});

describe("createBiometricsClient", () => {
  function harness(grant: BiometricsGrant, reply: (op: string) => Response, invokeOrigin: string | null = new URL(grant.invokeUrl).origin) {
    const invokes: unknown[][] = [];
    const fetches: Array<{ url: string; init: RequestInit }> = [];
    const client = createBiometricsClient({
      grant,
      ...(invokeOrigin === null ? {} : { invokeOrigin }),
      session: {
        jwk: { kty: "OKP" },
        verificationMethod: "did:key:z6Mk#z6Mk",
        delegationHeader: { Authorization: "session" },
        spaceId: "tinycloud:pkh:eip155:1:x:default",
        delegationCid: "bafysession",
      },
      invoke: ((...args: unknown[]) => {
        invokes.push(args);
        return { Authorization: "header.payload.signature" };
      }) as never,
      fetch: (async (url: string, init: RequestInit) => {
        fetches.push({ url, init });
        return reply(new URL(url).pathname.split("/").at(-1)!);
      }) as never,
    });
    return { client, invokes, fetches };
  }

  test("match posts the probe with a UCAN for the grant", async () => {
    const { client, invokes, fetches } = harness(GRANT, () => Response.json({ match: false }));
    const embedding = new Float32Array([0.5, 1]);
    expect(await client.match({ embedding_fp32_b64: embedding, model_id: "m1" })).toBe(false);
    const body = JSON.stringify({ embedding_fp32_b64: encodeFloat32Base64(embedding), dim: 2, model_id: "m1" });
    expect(fetches).toEqual([{
      url: "https://bio.example/v1/voiceprint/match",
      init: { method: "POST", headers: { "Content-Type": "application/json", Authorization: "header.payload.signature" }, body, redirect: "error" },
    }]);
    const [session, service, path, action, facts] = invokes[0]!;
    expect(session).toMatchObject({ spaceId: GRANT.spaceId, delegationCid: GRANT.delegationCid, delegationHeader: { Authorization: "session" } });
    expect([service, path, action]).toEqual(["biometrics.voiceprint", "biometrics/voiceprint/v1", "tinycloud.biometrics.voiceprint/match"]);
    expect(facts).toEqual([{
      method: "POST",
      path: "/v1/voiceprint/match",
      bodySha256: createHash("sha256").update(body).digest("hex"),
      audience: "https://bio.example",
    }]);
  });

  test("status and revoke post {} under the first granted action; enroll posts {template}", async () => {
    const grant = { ...GRANT, actions: ["enroll", "match"] } as BiometricsGrant;
    const { client, invokes, fetches } = harness(grant, (op) =>
      Response.json({ status: { enrolled: false, live: true, storageHost: "https://node.tinycloud.xyz" }, revoke: { revoked: true }, enroll: { enrolled: true } }[op]),
    );
    expect(await client.status()).toEqual({ enrolled: false, live: true, storageHost: "https://node.tinycloud.xyz" });
    await client.revoke();
    const template = { schema: "voiceprint-template/v1", embedding_fp32_b64: "AAAAAA==", dim: 1, model_id: "m" } as never;
    await client.enroll(template);
    expect(fetches.map((f) => [f.url, f.init.body])).toEqual([
      ["https://bio.example/v1/voiceprint/status", "{}"],
      ["https://bio.example/v1/voiceprint/revoke", "{}"],
      ["https://bio.example/v1/voiceprint/enroll", JSON.stringify({ template })],
    ]);
    expect(invokes.map((i) => i[3])).toEqual([
      "tinycloud.biometrics.voiceprint/enroll",
      "tinycloud.biometrics.voiceprint/enroll",
      "tinycloud.biometrics.voiceprint/enroll",
    ]);
  });

  test("refuses an action that was not granted", async () => {
    const { client, fetches } = harness(GRANT, () => Response.json({ enrolled: true }));
    await expect(client.enroll({ embedding_fp32_b64: "AAAAAA==", dim: 1, model_id: "m" } as never)).rejects.toThrow('does not include "enroll"');
    expect(fetches).toHaveLength(0);
  });

  test("a non-2xx response throws a typed error with the server code", async () => {
    const { client } = harness(GRANT, () => Response.json({ error: "rate_limited" }, { status: 429 }));
    const error = await client.status().catch((e: unknown) => e);
    expect(error).toBeInstanceOf(BiometricsRequestError);
    expect(error).toMatchObject({ status: 429, code: "rate_limited" });
    const { client: other } = harness(GRANT, () => new Response("oops", { status: 500 }));
    await expect(other.status()).rejects.toMatchObject({ code: "http_500" });
  });

  test("an unexpected 2xx body is an invalid_response error", async () => {
    const { client } = harness(GRANT, () => Response.json({ match: "yes" }));
    await expect(client.match({ embedding_fp32_b64: "AAAAAA==", dim: 1, model_id: "m" })).rejects.toMatchObject({ code: "invalid_response" });
  });

  test("every call refuses redirects", async () => {
    const grant = { ...GRANT, actions: ["enroll", "match"] } as BiometricsGrant;
    const { client, fetches } = harness(grant, (op) =>
      Response.json({ status: { enrolled: true, live: true }, revoke: { revoked: true }, enroll: { enrolled: true }, match: { match: true } }[op]),
    );
    await client.status();
    await client.revoke();
    await client.match({ embedding_fp32_b64: "AAAAAA==", dim: 1, model_id: "m" });
    await client.enroll({ embedding_fp32_b64: "AAAAAA==", dim: 1, model_id: "m" } as never);
    expect(fetches.map((f) => f.init.redirect)).toEqual(["error", "error", "error", "error"]);
  });

  test("the invokeUrl must be on the OpenKey origin", () => {
    // Default: the default OpenKey host's API origin.
    expect(() => harness(GRANT, () => Response.json({}), null)).toThrow("invokeUrl must be on https://api.openkey.so");
    const openKeyGrant = { ...GRANT, invokeUrl: "https://api.openkey.so/api/biometrics/invoke" };
    expect(() => harness(openKeyGrant, () => Response.json({}), null)).not.toThrow();
    expect(() => harness(GRANT, () => Response.json({}), "https://other.example")).toThrow("invokeUrl must be on https://other.example");
  });

  test("refuses a non-https invokeUrl", () => {
    expect(() => harness({ ...GRANT, invokeUrl: "http://bio.example" }, () => Response.json({}))).toThrow();
    expect(() => harness({ ...GRANT, invokeUrl: "http://localhost:8787/v1" }, () => Response.json({}))).not.toThrow();
  });

  test("a Float32Array with a different dim is refused", async () => {
    const { client } = harness(GRANT, () => Response.json({ match: true }));
    await expect(client.match({ embedding_fp32_b64: new Float32Array(3), dim: 4, model_id: "m" })).rejects.toThrow("does not match");
  });
});
