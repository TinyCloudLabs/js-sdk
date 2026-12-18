import { describe, expect, test } from "bun:test";
import { ed25519 } from "@noble/curves/ed25519";
import { blake3 } from "@noble/hashes/blake3";
import { sha256 } from "@noble/hashes/sha2";
import { canonicalize, hexEncode, utf8Encode, type Json } from "../encryption/canonical";
import {
  EMAIL_KEY_HELD_PROFILE_ID,
  EMAIL_CREDENTIAL_VCT,
  encodeBase64UrlBytes,
  signingDidKeyFromPublicKey,
  SIGNING_SIGN_KB_JWT_ABILITY,
} from "../signing";
import {
  buildComputeBindingRootFacts,
  COMPUTE_BIND_ABILITY,
  COMPUTE_BINDING_ROOT_PROFILE,
  COMPUTE_DEPLOY_ABILITY,
  COMPUTE_EXECUTE_ABILITY,
  COMPUTE_FEATURE,
  COMPUTE_LIST_ABILITY,
  COMPUTE_RECEIPT_DOMAIN,
  COMPUTE_RECEIPT_SCHEMA,
  COMPUTE_ROOT_PROFILE_FACT_KEY,
  COMPUTE_SIGNING_FEATURE,
  ComputeClient,
  ComputeError,
  formatComputeArtifactResource,
  formatComputeBindingResource,
  formatComputeBindingsCollectionResource,
  formatSpaceHostResource,
  functionCidFromWasm,
  hashOutputSchemaHex,
  mapNodeComputeError,
  nodeSupportsCompute,
  nodeSupportsComputeSigning,
  parseComputeInfo,
  parseFunctionCid,
  SIGNED_COMPUTE_RECEIPT_DOMAIN,
  SIGNED_COMPUTE_RECEIPT_TYPE,
  SPACE_HOST_ABILITY,
  verifyComputeExecutionReceipt,
  verifyFunctionCid,
  verifySignedComputeReceipt,
  type ComputeInvocationInput,
  type ComputeLimits,
} from "./index";

const NODE_SEED = new Uint8Array(32).fill(0x11);
const RECEIPT_SEED = new Uint8Array(32).fill(0x22);
const ATTACKER_SEED = new Uint8Array(32).fill(0x33);

const NODE_PUB = ed25519.getPublicKey(NODE_SEED);
const NODE_DID = signingDidKeyFromPublicKey(NODE_PUB);

const RECEIPT_PUB = ed25519.getPublicKey(RECEIPT_SEED);
const RECEIPT_SIGNER_DID = signingDidKeyFromPublicKey(RECEIPT_PUB);
const RECEIPT_PUB_B64U = encodeBase64UrlBytes(RECEIPT_PUB);

const OWNER_DID = "did:pkh:eip155:1:0xd559CCd9EB87c530A9a349262669386dE93cf412";
const SPACE_ID = `tinycloud:pkh:eip155:1:0xd559CCd9EB87c530A9a349262669386dE93cf412:default`;
const SPACE_ID_LOWER = `tinycloud:pkh:eip155:1:0xd559ccd9eb87c530a9a349262669386de93cf412:default`;
const SAMPLE_WASM = new Uint8Array([0x00, 0x61, 0x73, 0x6d, 0x01, 0x00, 0x00, 0x00]);
const SAMPLE_WASM_B64 = "AGFzbQEAAAA=";
const OUTPUT_SCHEMA: Json = {
  type: "object",
  required: ["present"],
  properties: { present: { type: "boolean" } },
  additionalProperties: false,
};

const FREE_LIMITS: ComputeLimits = {
  tier: "free",
  dailyCalls: { limited: 1000 },
  maxFuel: { metered: 25_000_000 },
  maxDurationMs: 100,
  maxMemoryBytes: 16 * 1024 * 1024,
  maxTableElements: 10_000,
  maxInputBytes: 64 * 1024,
  maxOutputBytes: 4 * 1024,
  maxArtifactBytes: 512 * 1024,
  maxRandomBytes: 256,
  maxHostCalls: 8,
  maxHostRequestBytes: 4096,
  maxHostResponseBytes: 16 * 1024,
  maxSqlQueries: 4,
  maxSqlRows: 200,
  maxKvGets: 4,
};

function signExecutionReceipt(unsigned: Record<string, Json>, seed = NODE_SEED) {
  const preimage = utf8Encode(`${COMPUTE_RECEIPT_DOMAIN}${canonicalize(unsigned)}`);
  const digest = sha256(preimage);
  const sig = ed25519.sign(digest, seed);
  return {
    ...unsigned,
    signature: {
      suite: "Ed25519" as const,
      signerDid: signingDidKeyFromPublicKey(ed25519.getPublicKey(seed)),
      value: encodeBase64UrlBytes(sig),
    },
  };
}

function signCredentialComputeReceipt(payload: Record<string, Json>, seed = RECEIPT_SEED) {
  const msg = utf8Encode(`${SIGNED_COMPUTE_RECEIPT_DOMAIN}\0${canonicalize(payload)}`);
  const sig = ed25519.sign(msg, seed);
  return {
    domain: SIGNED_COMPUTE_RECEIPT_DOMAIN,
    payload,
    signature: encodeBase64UrlBytes(sig),
  };
}

describe("FunctionCid, Space Validation & Schema Helpers", () => {
  test("functionCidFromWasm matches CIDv1 raw + Blake3-256 and round-trips", () => {
    const cid = functionCidFromWasm(SAMPLE_WASM);
    expect(cid.startsWith("b")).toBe(true);
    const parsed = parseFunctionCid(cid);
    expect(parsed).toEqual(blake3(SAMPLE_WASM));
    expect(verifyFunctionCid(cid, SAMPLE_WASM)).toBe(true);
    expect(verifyFunctionCid(cid, new Uint8Array([0x00, 0x61, 0x73, 0x6d]))).toBe(false);
  });

  test("parseFunctionCid rejects bad prefixes, alphabets, and non-raw codecs", () => {
    const valid = functionCidFromWasm(SAMPLE_WASM);
    expect(() => parseFunctionCid(`z${valid.slice(1)}`)).toThrow();
    expect(() => parseFunctionCid("b000")).toThrow();
    expect(() => parseFunctionCid("bINVALID!")).toThrow();
    expect(verifyFunctionCid("bINVALID!", SAMPLE_WASM)).toBe(false);
  });

  test("hashOutputSchemaHex is stable across object key ordering", () => {
    const a: Json = {
      type: "object",
      additionalProperties: false,
      properties: { present: { type: "boolean" } },
      required: ["present"],
    };
    const b: Json = {
      required: ["present"],
      properties: { present: { type: "boolean" } },
      additionalProperties: false,
      type: "object",
    };
    expect(hashOutputSchemaHex(a)).toBe(hashOutputSchemaHex(b));
    expect(hashOutputSchemaHex(a)).toMatch(/^[0-9a-f]{64}$/);
  });

  test("resource helpers canonicalize lowercase did:pkh and reject path/restricted spaces", () => {
    const cid = functionCidFromWasm(SAMPLE_WASM);
    expect(formatComputeArtifactResource(SPACE_ID_LOWER, cid)).toBe(
      `${SPACE_ID}/compute/artifacts/${cid}`,
    );
    expect(formatComputeBindingResource(SPACE_ID_LOWER, "geofence.v1")).toBe(
      `${SPACE_ID}/compute/bindings/geofence.v1`,
    );
    expect(formatComputeBindingsCollectionResource(SPACE_ID_LOWER)).toBe(
      `${SPACE_ID}/compute/bindings/`,
    );
    expect(formatSpaceHostResource(SPACE_ID)).toBe(`${SPACE_ID}/space`);

    for (const bad of [
      `${SPACE_ID}/../other`,
      `${SPACE_ID}?x=1`,
      `${SPACE_ID}#frag`,
      ` ${SPACE_ID}`,
      `tinycloud:pkh:eip155:1:0xd559CCd9EB87c530A9a349262669386dE93cf412:secrets`,
      `tinycloud:pkh:eip155:1:0xd559CCd9EB87c530A9a349262669386dE93cf412:Biometrics`,
    ]) {
      expect(() => formatComputeBindingsCollectionResource(bad)).toThrow(ComputeError);
    }

    const facts = buildComputeBindingRootFacts({
      space: SPACE_ID_LOWER,
      bindingId: "geofence.v1",
      functionCid: cid,
      outputSchema: OUTPUT_SCHEMA,
    });
    expect(facts).toEqual([
      {
        [COMPUTE_ROOT_PROFILE_FACT_KEY]: {
          profile: COMPUTE_BINDING_ROOT_PROFILE,
          space: SPACE_ID,
          bindingId: "geofence.v1",
          functionCid: cid,
          outputSchemaHashHex: hashOutputSchemaHex(OUTPUT_SCHEMA),
          nonTransferable: true,
        },
      },
    ]);
  });
});

describe("Receipt & Info Verification", () => {
  test("nodeSupportsCompute, nodeSupportsComputeSigning, and parseComputeInfo", () => {
    expect(nodeSupportsCompute({ features: [COMPUTE_FEATURE] })).toBe(true);
    expect(nodeSupportsCompute({ features: [COMPUTE_SIGNING_FEATURE] })).toBe(false);
    expect(
      nodeSupportsComputeSigning({ features: [COMPUTE_FEATURE, COMPUTE_SIGNING_FEATURE] }),
    ).toBe(true);

    const parsed = parseComputeInfo({
      nodeId: NODE_DID,
      features: [COMPUTE_FEATURE, COMPUTE_SIGNING_FEATURE],
      compute: {
        profile: "hosted",
        executionTier: "cranelift",
        networkIsolation: "best-effort",
        credentialBinding: "sd-jwt-kb-v1",
        tiers: [FREE_LIMITS],
        receiptSignerDid: RECEIPT_SIGNER_DID,
        receiptPublicKey: RECEIPT_PUB_B64U,
      },
    });
    expect(parsed.nodeId).toBe(NODE_DID);
    expect(parsed.tiers?.[0]?.dailyCalls).toEqual({ limited: 1000 });
    expect(parsed.receiptSignerDid).toBe(RECEIPT_SIGNER_DID);

    expect(() =>
      parseComputeInfo({
        nodeId: NODE_DID,
        features: [COMPUTE_FEATURE],
        compute: "invalid-non-object",
      }),
    ).toThrow(ComputeError);

    expect(() =>
      parseComputeInfo({
        nodeId: NODE_DID,
        features: [COMPUTE_FEATURE],
        compute: {
          receiptSignerDid: RECEIPT_SIGNER_DID,
          receiptPublicKey: encodeBase64UrlBytes(NODE_PUB),
        },
      }),
    ).toThrow(ComputeError);
  });

  test("verifyComputeExecutionReceipt validates all required fields and rejects tampering or non-JSON values", () => {
    const cid = functionCidFromWasm(SAMPLE_WASM);
    const outputDigest = hexEncode(sha256(utf8Encode(canonicalize({ present: true }))));
    const alias = "ca_0123456789abcdef0123456789abcdef";
    const baseUnsigned = {
      schema: COMPUTE_RECEIPT_SCHEMA,
      space: alias,
      bindingId: "geofence.v1",
      functionCid: cid,
      outputSchemaHashHex: hashOutputSchemaHex(OUTPUT_SCHEMA),
      inputDigestHex: hexEncode(sha256(utf8Encode("{}"))),
      outputDigestHex: outputDigest,
      invokedAt: "2026-12-18T17:00:00Z",
      nodeDid: NODE_DID,
    };
    const receipt = signExecutionReceipt(baseUnsigned);

    const verified = verifyComputeExecutionReceipt(receipt, {
      nodeDid: NODE_DID,
      expectedSpaceAlias: alias,
      expectedBindingId: "geofence.v1",
      expectedFunctionCid: cid,
      expectedOutputDigestHex: outputDigest,
    });
    expect(verified.bindingId).toBe("geofence.v1");

    // Missing required fields must fail even when optional expectations are omitted
    const { invokedAt: _dropped, ...missingInvokedAt } = baseUnsigned;
    expect(() =>
      verifyComputeExecutionReceipt(signExecutionReceipt(missingInvokedAt), { nodeDid: NODE_DID }),
    ).toThrow(ComputeError);

    expect(() =>
      verifyComputeExecutionReceipt(
        { ...receipt, badField: 123n },
        { nodeDid: NODE_DID },
      ),
    ).toThrow(ComputeError);

    expect(() =>
      verifyComputeExecutionReceipt(
        { ...receipt, outputDigestHex: "00".repeat(32) },
        { nodeDid: NODE_DID },
      ),
    ).toThrow(ComputeError);
  });

  test("verifySignedComputeReceipt enforces pinned signer, strict shapes, and throws ComputeError on bad keys", () => {
    const cid = functionCidFromWasm(SAMPLE_WASM);
    const outputHash = hexEncode(sha256(utf8Encode(canonicalize({ present: true }))));
    const spaceAlias = "tcsa_aaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaa";
    const payload = {
      type: SIGNED_COMPUTE_RECEIPT_TYPE,
      space: spaceAlias,
      bindingId: "check-email",
      functionCid: cid,
      outputHash,
      issuedAt: 1797613200,
      nodeDid: NODE_DID,
      signerDid: RECEIPT_SIGNER_DID,
      nonce: "nonce-12345",
    };
    const signed = signCredentialComputeReceipt(payload);

    // Refuses unpinned calls unless explicitly allowed
    expect(() => verifySignedComputeReceipt(signed)).toThrow(ComputeError);

    // Malformed / small-order receiptPublicKey throws ComputeError (never raw TypeError)
    const zeroKeyB64 = encodeBase64UrlBytes(new Uint8Array(32));
    for (const badPub of ["bad", "AAAA", zeroKeyB64]) {
      let err: unknown;
      try {
        verifySignedComputeReceipt(signed, { receiptPublicKey: badPub });
      } catch (e) {
        err = e;
      }
      expect(err).toBeInstanceOf(ComputeError);
      expect((err as ComputeError).code).toBe("RECEIPT_INVALID");
    }

    // Passes when pinned
    const verified = verifySignedComputeReceipt(signed, {
      nodeDid: NODE_DID,
      receiptSignerDid: RECEIPT_SIGNER_DID,
      receiptPublicKey: RECEIPT_PUB_B64U,
      expectedSpaceAlias: spaceAlias,
      expectedBindingId: "check-email",
      expectedFunctionCid: cid,
      expectedOutputHash: outputHash,
      expectedNonce: "nonce-12345",
    });
    expect(verified.payload.signerDid).toBe(RECEIPT_SIGNER_DID);

    // Rejects extra outer or payload fields (deny_unknown_fields parity)
    expect(() =>
      verifySignedComputeReceipt(
        { ...signed, extraOuter: true },
        { receiptSignerDid: RECEIPT_SIGNER_DID },
      ),
    ).toThrow(ComputeError);

    const rogueExtra = signCredentialComputeReceipt({ ...payload, extraField: "oops" });
    expect(() =>
      verifySignedComputeReceipt(rogueExtra, { receiptSignerDid: RECEIPT_SIGNER_DID }),
    ).toThrow(ComputeError);

    // Rejects wrong signer key even if internally self-signed
    const attackerDid = signingDidKeyFromPublicKey(ed25519.getPublicKey(ATTACKER_SEED));
    const attackerSigned = signCredentialComputeReceipt(
      { ...payload, signerDid: attackerDid },
      ATTACKER_SEED,
    );
    expect(() =>
      verifySignedComputeReceipt(attackerSigned, { receiptSignerDid: RECEIPT_SIGNER_DID }),
    ).toThrow(ComputeError);
  });
});

describe("Error Mapping & Structured Payloads", () => {
  test("maps 409, 421, 429, 410, and 403 confirmation errors cleanly", () => {
    const cid = functionCidFromWasm(SAMPLE_WASM);
    const e409 = mapNodeComputeError(
      409,
      JSON.stringify({
        error: "custom_code_confirmation_required",
        message: "confirm custom code",
        functionCid: cid,
        outputSchemaHashHex: "ab".repeat(32),
        reason: "custom-code",
      }),
      "putBinding",
    );
    expect(e409.code).toBe("CONFIRMATION_REQUIRED");
    expect(e409.extra?.functionCid).toBe(cid);
    expect(e409.extra?.reason).toBe("custom-code");

    const e421 = mapNodeComputeError(
      421,
      JSON.stringify({ error: "compute_forward_required", primary: NODE_DID }),
      "invoke",
    );
    expect(e421.code).toBe("NODE_ERROR");
    expect(e421.extra?.primary).toBe(NODE_DID);

    const e429 = mapNodeComputeError(
      429,
      JSON.stringify({
        error: "compute_quota_exhausted",
        message: `quota exhausted for ${OWNER_DID} 0xd559CCd9EB87c530A9a349262669386dE93cf412`,
        retryAfterSecs: 60,
        scope: "binding",
        limit: 1000,
      }),
      "invoke",
    );
    expect(e429.code).toBe("RATE_LIMITED");
    expect(e429.extra?.retryAfterSecs).toBe(60);
    expect(e429.detail).toContain("[redacted-did]");
    expect(e429.detail).toContain("[redacted-address]");

    const e410 = mapNodeComputeError(
      410,
      JSON.stringify({ error: { code: "space_deleted", message: "gone" } }),
      "invoke",
    );
    expect(e410.code).toBe("NOT_FOUND");
    expect(e410.nodeCode).toBe("space_deleted");

    const e403Confirm = mapNodeComputeError(
      403,
      "custom code needs the space owner's confirmation (CustomCode)",
      "putCredentialBinding",
    );
    expect(e403Confirm.code).toBe("CONFIRMATION_REQUIRED");
  });
});

describe("ComputeClient", () => {
  test("executes all 8 routes end-to-end with verified receipts, float preservation, and validation", async () => {
    const cid = functionCidFromWasm(SAMPLE_WASM);
    const schemaHash = hashOutputSchemaHex(OUTPUT_SCHEMA);
    const caAlias = "ca_0123456789abcdef0123456789abcdef";
    const tcsaAlias = "tcsa_aaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaa";
    const invocations: ComputeInvocationInput[] = [];

    const mockFetch = (async (
      input: string | URL | Request,
      init?: Parameters<typeof fetch>[1],
    ) => {
      const url = typeof input === "string" ? input : input instanceof URL ? input.toString() : input.url;
      const method = init?.method ?? "GET";

      if (url === "https://tee.node.tinycloud.xyz/info" && method === "GET") {
        return new Response(
          JSON.stringify({
            nodeId: NODE_DID,
            features: [COMPUTE_FEATURE, COMPUTE_SIGNING_FEATURE],
            compute: {
              profile: "hosted",
              executionTier: "cranelift",
              networkIsolation: "best-effort",
              credentialBinding: "sd-jwt-kb-v1",
              tiers: [FREE_LIMITS],
              receiptSignerDid: RECEIPT_SIGNER_DID,
              receiptPublicKey: RECEIPT_PUB_B64U,
            },
          }),
          { status: 200 },
        );
      }

      if (url.endsWith(`/compute/artifacts/${encodeURIComponent(cid)}`) && method === "PUT") {
        return new Response(
          JSON.stringify({
            cid,
            sizeBytes: SAMPLE_WASM.length,
            tier: "cranelift",
            precompiledBlake3Hex: "ab".repeat(32),
          }),
          { status: 200 },
        );
      }

      if (url.endsWith(`/compute/bindings/geofence.v1`) && method === "PUT") {
        return new Response(
          JSON.stringify({
            bindingId: "geofence.v1",
            spaceAlias: caAlias,
            invokePath: `/${caAlias}/compute/bindings/geofence.v1/invoke`,
            functionCid: cid,
            outputSchemaHashHex: schemaHash,
            bindingRootCid: "bafkroot1",
            limits: FREE_LIMITS,
          }),
          { status: 200 },
        );
      }

      if (url.endsWith(`/compute/bindings`) && method === "GET") {
        return new Response(
          JSON.stringify([
            {
              bindingId: "geofence.v1",
              spaceAlias: caAlias,
              invokePath: `/${caAlias}/compute/bindings/geofence.v1/invoke`,
              functionCid: cid,
              outputSchemaHashHex: schemaHash,
              bindingRootCid: "bafkroot1",
              manifest: {},
              createdAt: "2026-12-18T17:00:00Z",
              updatedAt: "2026-12-18T17:00:00Z",
            },
          ]),
          { status: 200 },
        );
      }

      if (url.endsWith(`/compute/bindings/geofence.v1`) && method === "GET") {
        return new Response(
          JSON.stringify({
            bindingId: "geofence.v1",
            spaceAlias: caAlias,
            invokePath: `/${caAlias}/compute/bindings/geofence.v1/invoke`,
            functionCid: cid,
            outputSchemaHashHex: schemaHash,
            bindingRootCid: "bafkroot1",
            manifest: {},
            createdAt: "2026-12-18T17:00:00Z",
            updatedAt: "2026-12-18T17:00:00Z",
          }),
          { status: 200 },
        );
      }

      // Raw response with `.0` integer float to verify byte-for-byte digest parity
      if (url.endsWith(`/${caAlias}/compute/bindings/geofence.v1/invoke`) && method === "POST") {
        const rawInput = String(init?.body ?? "{}");
        const rawOutput = '{"present":true,"score":1.0}';
        const receipt = signExecutionReceipt({
          schema: COMPUTE_RECEIPT_SCHEMA,
          space: caAlias,
          bindingId: "geofence.v1",
          functionCid: cid,
          outputSchemaHashHex: schemaHash,
          inputDigestHex: hexEncode(sha256(utf8Encode(rawInput))),
          outputDigestHex: hexEncode(sha256(utf8Encode(rawOutput))),
          invokedAt: "2026-12-18T17:00:01Z",
          nodeDid: NODE_DID,
        });
        return new Response(`{"output":${rawOutput},"receipt":${JSON.stringify(receipt)}}`, {
          status: 200,
        });
      }

      if (url === "https://tee.node.tinycloud.xyz/compute/aliases" && method === "POST") {
        return new Response(
          JSON.stringify({ alias: tcsaAlias, appDid: "did:web:app.example" }),
          { status: 200 },
        );
      }

      if (url.endsWith(`/compute/spaces/${encodeURIComponent(SPACE_ID)}/bindings/check-email`) && method === "PUT") {
        return new Response(
          JSON.stringify({
            space: SPACE_ID,
            bindingId: "check-email",
            ownerDid: OWNER_DID,
            keyPath: "apps/demo",
            credentialKvPath: "credentials/apps/demo",
            functionCid: cid,
            outputSchemaHashHex: schemaHash,
            limits: FREE_LIMITS,
            createdAt: "2026-12-18T17:00:00Z",
            updatedAt: "2026-12-18T17:00:00Z",
          }),
          { status: 200 },
        );
      }

      if (url.endsWith(`/compute/spaces/${tcsaAlias}/bindings/check-email/present`) && method === "POST") {
        const output = { present: true };
        const outputHash = hexEncode(sha256(utf8Encode(canonicalize(output))));
        const receipt = signCredentialComputeReceipt({
          type: SIGNED_COMPUTE_RECEIPT_TYPE,
          space: tcsaAlias,
          bindingId: "check-email",
          functionCid: cid,
          outputHash,
          issuedAt: 1797613205,
          nodeDid: NODE_DID,
          signerDid: RECEIPT_SIGNER_DID,
          nonce: "n-1234567890",
        });
        return new Response(
          JSON.stringify({
            claims: { emailDomain: "tinycloud.xyz" },
            output,
            outputHash,
            presentationJwt: "eyJ...~...",
            holderDid: NODE_DID,
            issuedAt: 1797613205,
            expiresAt: 1797613265,
            receipt,
          }),
          { status: 200 },
        );
      }

      return new Response("unexpected route", { status: 404 });
    }) as unknown as typeof fetch;

    const client = new ComputeClient({
      host: "https://tee.node.tinycloud.xyz/",
      fetch: mockFetch,
      defaultSpace: () => SPACE_ID_LOWER,
      defaultOwnerDid: () => OWNER_DID,
      signInvocation: async (input) => {
        invocations.push(input);
        return { authorization: "Bearer mock-ucan" };
      },
    });

    const artifact = await client.deployArtifact(SAMPLE_WASM);
    expect(artifact.cid).toBe(cid);

    const confirmation = {
      functionCid: cid,
      outputSchemaHashHex: schemaHash,
      confirmedBy: OWNER_DID,
    };
    const bound = await client.putBinding("geofence.v1", {
      manifest: { functionCid: cid, outputSchema: OUTPUT_SCHEMA },
      bindingRoot: "eyJ.eyJ.sig",
      confirmation,
    });
    expect(bound.spaceAlias).toBe(caAlias);
    expect(bound.limits.dailyCalls).toEqual({ limited: 1000 });

    const listed = await client.listBindings();
    expect(listed.length).toBe(1);
    const fetched = await client.getBinding("geofence.v1");
    expect(fetched.bindingId).toBe("geofence.v1");

    const invoked = await client.invokeBinding<{ present: boolean; score: number }>(
      caAlias,
      "geofence.v1",
      { lat: 37.7 },
    );
    expect(invoked.output.present).toBe(true);
    expect(invoked.output.score).toBe(1);

    const alias = await client.createAlias();
    expect(alias.alias).toBe(tcsaAlias);

    const credBound = await client.putCredentialBinding("check-email", {
      keyPath: "apps/demo",
      wasmBase64: SAMPLE_WASM_B64,
      outputSchema: OUTPUT_SCHEMA,
      credentialPolicy: {
        allowedDisclosures: ["/emailDomain"],
        allowedAudiences: ["https://app.example"],
        credentialProfile: EMAIL_KEY_HELD_PROFILE_ID,
        credentialType: EMAIL_CREDENTIAL_VCT,
        maxTtlSeconds: 120,
        maxInvocations: 5,
      },
      confirmation,
    });
    expect(credBound.functionCid).toBe(cid);

    const presented = await client.presentCredential<{ present: boolean }>(
      tcsaAlias,
      "check-email",
      {
        audience: "https://app.example",
        nonce: "n-1234567890",
        requestedDisclosures: ["/emailDomain"],
        ttlSecs: 60,
      },
      { keyPath: "apps/demo", expectedFunctionCid: cid },
    );
    expect(presented.output.present).toBe(true);

    // Exact action, collection resource, and directOwnerOnly verification
    expect(invocations.map((i) => i.action)).toEqual([
      COMPUTE_DEPLOY_ABILITY,
      COMPUTE_BIND_ABILITY,
      COMPUTE_LIST_ABILITY,
      COMPUTE_LIST_ABILITY,
      COMPUTE_EXECUTE_ABILITY,
      SPACE_HOST_ABILITY,
      SPACE_HOST_ABILITY,
      SIGNING_SIGN_KB_JWT_ABILITY,
    ]);
    expect(invocations[2]?.resource).toBe(`${SPACE_ID}/compute/bindings/`);
    expect(invocations[1]?.directOwnerOnly).toBe(true);
    expect(invocations[6]?.directOwnerOnly).toBe(true);

    // Manifest mismatches, wasm/wasmBase64 mismatches, and missing ca_ alias space are rejected
    await expect(
      client.putBinding("geofence.v1", {
        manifest: {
          space: "tinycloud:key:z6MkkqBH46z6YPeE7bKvL3aJtEontGauErpUeVEe4aqVdW3i:other",
          functionCid: cid,
          outputSchema: OUTPUT_SCHEMA,
        },
        bindingRoot: "eyJ.eyJ.sig",
      }),
    ).rejects.toMatchObject({ code: "INVALID_SPACE" });

    await expect(
      client.putCredentialBinding("check-email", {
        keyPath: "apps/demo",
        wasm: SAMPLE_WASM,
        wasmBase64: "AAAA",
        outputSchema: OUTPUT_SCHEMA,
        credentialPolicy: {
          allowedDisclosures: ["/emailDomain"],
          allowedAudiences: ["https://app.example"],
          credentialProfile: EMAIL_KEY_HELD_PROFILE_ID,
          credentialType: EMAIL_CREDENTIAL_VCT,
          maxTtlSeconds: 120,
          maxInvocations: 5,
        },
      }),
    ).rejects.toMatchObject({ code: "INVALID_INPUT" });

    const unconfiguredClient = new ComputeClient({
      host: "https://tee.node.tinycloud.xyz",
      fetch: mockFetch,
      signInvocation: async () => ({ authorization: "Bearer x" }),
    });
    await expect(
      unconfiguredClient.invokeBinding(caAlias, "geofence.v1", {}),
    ).rejects.toMatchObject({ code: "INVALID_INPUT" });

    await expect(
      client.presentCredential(
        tcsaAlias,
        "check-email",
        { audience: "https://witness.credentials.org", nonce: "n-1" },
        { ownerDid: OWNER_DID, keyPath: "apps/demo" },
      ),
    ).rejects.toMatchObject({ code: "WITNESS_AUDIENCE_FORBIDDEN" });
  });
});
