import { sha256 } from "@noble/hashes/sha2";
import { base64Encode, canonicalize, hexEncode, utf8Encode, type Json } from "../encryption/canonical";
import {
  assertOpaqueBindingId,
  assertValidSigningAudience,
  SigningValidationError,
} from "../signing/rebind";
import {
  assertCanonicalSigningOwner,
  formatSigningKeyResource,
  SIGNING_SIGN_KB_JWT_ABILITY,
} from "../signing/resource";
import {
  assertComputeBindingId,
  assertComputeSpaceAlias,
  assertCredentialSpaceAlias,
  COMPUTE_SPACE_ALIAS_RE,
  functionCidFromWasm,
  hashOutputSchemaHex,
  parseFunctionCid,
  verifyFunctionCid,
} from "./cid";
import {
  nodeSupportsComputeSigning,
  parseComputeInfo,
  verifyComputeExecutionReceipt,
  verifySignedComputeReceipt,
} from "./receipt";
import {
  COMPUTE_BIND_ABILITY,
  COMPUTE_BINDING_ROOT_PROFILE,
  COMPUTE_DEPLOY_ABILITY,
  COMPUTE_EXECUTE_ABILITY,
  COMPUTE_LIST_ABILITY,
  COMPUTE_ROOT_PROFILE_FACT_KEY,
  ComputeError,
  mapNodeComputeError,
  SPACE_HOST_ABILITY,
  type BindingSummary,
  type ComputeAliasView,
  type ComputeCallOptions,
  type ComputeClientConfig,
  type ComputeInfoSummary,
  type CreateComputeAliasOptions,
  type DeployArtifactOptions,
  type InvokeBindingOptions,
  type InvokeBindingResponse,
  type PresentCredentialInput,
  type PresentCredentialOptions,
  type PresentCredentialResponse,
  type PutArtifactResponse,
  type PutBindingInput,
  type PutBindingResponse,
  type PutCredentialBindingInput,
  type PutCredentialBindingResponse,
} from "./types";

function assertNonEmptySpace(space: string): string {
  if (typeof space !== "string" || space.trim().length === 0 || !space.startsWith("tinycloud:")) {
    throw new ComputeError("INVALID_SPACE", "space must be a canonical tinycloud:<did>:<name> identifier");
  }
  return space.trim();
}

function isPlainObject(value: unknown): value is Record<string, unknown> {
  if (typeof value !== "object" || value === null || Array.isArray(value)) return false;
  const proto = Object.getPrototypeOf(value);
  return proto === Object.prototype || proto === null;
}

async function safeText(response: Response): Promise<string> {
  try {
    return await response.text();
  } catch {
    return "";
  }
}

function normalizeHost(host: string): string {
  return host.replace(/\/+$/, "");
}

function validateHttpsAudience(audience: string, witnessOrigins?: readonly string[]): string {
  try {
    return assertValidSigningAudience(audience, witnessOrigins);
  } catch (error) {
    if (error instanceof SigningValidationError && error.code === "WITNESS_AUDIENCE_FORBIDDEN") {
      throw new ComputeError("WITNESS_AUDIENCE_FORBIDDEN", error.message, { cause: error });
    }
    throw new ComputeError(
      "INVALID_AUDIENCE",
      error instanceof Error ? error.message : String(error),
      { cause: error },
    );
  }
}

export function formatComputeArtifactResource(space: string, functionCid: string): string {
  const cleanSpace = assertNonEmptySpace(space);
  parseFunctionCid(functionCid);
  return `${cleanSpace}/compute/artifacts/${functionCid}`;
}

export function formatComputeBindingResource(space: string, bindingId: string): string {
  const cleanSpace = assertNonEmptySpace(space);
  const cleanId = assertOpaqueBindingId(bindingId);
  return `${cleanSpace}/compute/bindings/${cleanId}`;
}

export function formatComputeBindingsCollectionResource(space: string): string {
  const cleanSpace = assertNonEmptySpace(space);
  return `${cleanSpace}/compute`;
}

export function formatSpaceHostResource(space: string): string {
  const cleanSpace = assertNonEmptySpace(space);
  return `${cleanSpace}/space`;
}

/** Builds the mandatory Half A `xyz.tinycloud.compute/root-profile` fact object for `bindingRoot`. */
export function buildComputeBindingRootFacts(input: {
  readonly space: string;
  readonly bindingId: string;
  readonly functionCid: string;
  readonly outputSchema: Json;
}): readonly Record<string, unknown>[] {
  const cleanSpace = assertNonEmptySpace(input.space);
  const cleanBindingId = assertComputeBindingId(input.bindingId);
  parseFunctionCid(input.functionCid);
  return [
    {
      [COMPUTE_ROOT_PROFILE_FACT_KEY]: {
        profile: COMPUTE_BINDING_ROOT_PROFILE,
        space: cleanSpace,
        bindingId: cleanBindingId,
        functionCid: input.functionCid,
        outputSchemaHashHex: hashOutputSchemaHex(input.outputSchema),
        nonTransferable: true,
      },
    },
  ];
}

/**
 * Client for TinyCloud Asymmetric Compute (`tinycloud.compute/*` execution routes and
 * credential-bound `/compute/aliases` + `/compute/spaces/.../present` routes).
 */
export class ComputeClient {
  private readonly nodeInfo = new Map<string, Promise<{ url: string; info: ComputeInfoSummary }>>();

  constructor(private readonly config: ComputeClientConfig) {}

  private spaceFor(options?: ComputeCallOptions): string {
    const raw = options?.space ?? this.config.defaultSpace?.();
    if (!raw) {
      throw new ComputeError("INVALID_SPACE", "space is required when defaultSpace is not configured");
    }
    return assertNonEmptySpace(raw);
  }

  private async resolveNodeEntry(
    spaceOrOwner?: string,
  ): Promise<{ url: string; info: ComputeInfoSummary }> {
    const route =
      this.config.resolveNode !== undefined && spaceOrOwner !== undefined
        ? await this.config.resolveNode(spaceOrOwner)
        : undefined;
    const url = normalizeHost(route?.url ?? this.config.host);
    const cacheKey = `${url} ${route?.nodeDid ?? ""}`;
    let pending = this.nodeInfo.get(cacheKey);
    if (pending === undefined) {
      const read = this.readNodeInfo(url, route?.nodeDid);
      pending = read;
      this.nodeInfo.set(cacheKey, read);
      read.catch(() => {
        if (this.nodeInfo.get(cacheKey) === read) this.nodeInfo.delete(cacheKey);
      });
    }
    return pending;
  }

  private async readNodeInfo(
    url: string,
    expectedDid: string | undefined,
  ): Promise<{ url: string; info: ComputeInfoSummary }> {
    const response = await this.config.fetch(`${url}/info`);
    if (!response.ok) {
      throw mapNodeComputeError(response.status, await safeText(response), "failed to read node info");
    }
    const raw = (await response.json()) as unknown;
    const info = parseComputeInfo(raw);
    if (expectedDid !== undefined && info.nodeId !== expectedDid) {
      throw new ComputeError(
        "NODE_IDENTITY_MISMATCH",
        "the node's /info identity does not match its verified identity",
      );
    }
    return { url, info };
  }

  /** Clears cached `/info` reads so subsequent calls fetch fresh node metadata. */
  refreshNodeInfo(): void {
    this.nodeInfo.clear();
  }

  /** Reads and validates `/info` from the target node. */
  async getNodeInfo(spaceOrOwner?: string): Promise<ComputeInfoSummary> {
    const entry = await this.resolveNodeEntry(spaceOrOwner);
    return entry.info;
  }

  /** Uploads and compiles a WASI WebAssembly module at `PUT /<space>/compute/artifacts/<cid>`. */
  async deployArtifact(
    wasm: Uint8Array,
    options?: DeployArtifactOptions,
  ): Promise<PutArtifactResponse> {
    if (!(wasm instanceof Uint8Array) || wasm.length === 0) {
      throw new ComputeError("INVALID_INPUT", "wasm must be a non-empty Uint8Array");
    }
    const space = this.spaceFor(options);
    const computedCid = functionCidFromWasm(wasm);
    if (options?.functionCid !== undefined && options.functionCid !== computedCid) {
      throw new ComputeError(
        "ARTIFACT_CID_MISMATCH",
        "provided functionCid does not match Blake3 digest of wasm bytes",
      );
    }

    const { url, info } = await this.resolveNodeEntry(space);
    const resource = formatComputeArtifactResource(space, computedCid);
    const signed = await this.config.signInvocation({
      targetNode: info.nodeId,
      resource,
      action: COMPUTE_DEPLOY_ABILITY,
    });
    const response = await this.config.fetch(
      `${url}/${encodeURIComponent(space)}/compute/artifacts/${encodeURIComponent(computedCid)}`,
      {
        method: "PUT",
        headers: {
          Authorization: signed.authorization,
          "Content-Type": "application/wasm",
        },
        body: new Uint8Array(wasm) as NonNullable<Parameters<typeof fetch>[1]>["body"],
      },
    );
    if (!response.ok) {
      throw mapNodeComputeError(response.status, await safeText(response), "failed to deploy artifact");
    }
    const result = (await response.json()) as unknown;
    if (
      !isPlainObject(result) ||
      result.cid !== computedCid ||
      typeof result.sizeBytes !== "number" ||
      typeof result.tier !== "string" ||
      typeof result.precompiledBlake3Hex !== "string"
    ) {
      throw new ComputeError("INVALID_RESPONSE", "node returned invalid artifact upload response");
    }
    return result as unknown as PutArtifactResponse;
  }

  /** Registers or updates a compute binding at `PUT /<space>/compute/bindings/<bindingId>`. */
  async putBinding(
    bindingId: string,
    input: PutBindingInput,
    options?: ComputeCallOptions,
  ): Promise<PutBindingResponse> {
    const cleanId = assertComputeBindingId(bindingId);
    const space = this.spaceFor(options);
    if (typeof input.bindingRoot !== "string" || input.bindingRoot.length === 0) {
      throw new ComputeError("INVALID_INPUT", "bindingRoot compact UCAN JWT is required");
    }
    parseFunctionCid(input.manifest.functionCid);

    const { url, info } = await this.resolveNodeEntry(space);
    const manifest = {
      space: input.manifest.space ?? space,
      bindingId: input.manifest.bindingId ?? cleanId,
      functionCid: input.manifest.functionCid,
      outputSchema: input.manifest.outputSchema,
      ...(input.manifest.inputSchema !== undefined ? { inputSchema: input.manifest.inputSchema } : {}),
      provenance: input.manifest.provenance ?? ({ kind: "custom" } as const),
      routing: input.manifest.routing ?? ({ mode: "pinned-primary", primary: info.nodeId } as const),
      ...(input.manifest.resourceLimits !== undefined
        ? { resourceLimits: input.manifest.resourceLimits }
        : {}),
      ...(input.manifest.readsPresentation !== undefined
        ? { readsPresentation: input.manifest.readsPresentation }
        : {}),
      ...(input.manifest.credentialPolicy !== undefined
        ? { credentialPolicy: input.manifest.credentialPolicy }
        : {}),
    };
    const body = {
      manifest,
      bindingRoot: input.bindingRoot,
      ...(input.confirmation !== undefined ? { confirmation: input.confirmation } : {}),
    };

    const signed = await this.config.signInvocation({
      targetNode: info.nodeId,
      resource: formatComputeBindingResource(space, cleanId),
      action: COMPUTE_BIND_ABILITY,
    });
    const response = await this.config.fetch(
      `${url}/${encodeURIComponent(space)}/compute/bindings/${encodeURIComponent(cleanId)}`,
      {
        method: "PUT",
        headers: {
          Authorization: signed.authorization,
          "Content-Type": "application/json",
        },
        body: canonicalize(body as unknown as Json),
      },
    );
    if (!response.ok) {
      throw mapNodeComputeError(response.status, await safeText(response), "failed to put compute binding");
    }
    const result = (await response.json()) as unknown;
    if (
      !isPlainObject(result) ||
      result.bindingId !== cleanId ||
      typeof result.spaceAlias !== "string" ||
      !COMPUTE_SPACE_ALIAS_RE.test(result.spaceAlias) ||
      typeof result.invokePath !== "string" ||
      typeof result.functionCid !== "string" ||
      typeof result.outputSchemaHashHex !== "string" ||
      typeof result.bindingRootCid !== "string" ||
      !isPlainObject(result.limits)
    ) {
      throw new ComputeError("INVALID_RESPONSE", "node returned invalid putBinding response");
    }
    return result as unknown as PutBindingResponse;
  }

  /** Lists compute bindings in a space via `GET /<space>/compute/bindings`. */
  async listBindings(options?: ComputeCallOptions): Promise<BindingSummary[]> {
    const space = this.spaceFor(options);
    const { url, info } = await this.resolveNodeEntry(space);
    const signed = await this.config.signInvocation({
      targetNode: info.nodeId,
      resource: formatComputeBindingsCollectionResource(space),
      action: COMPUTE_LIST_ABILITY,
    });
    const response = await this.config.fetch(
      `${url}/${encodeURIComponent(space)}/compute/bindings`,
      {
        method: "GET",
        headers: { Authorization: signed.authorization },
      },
    );
    if (!response.ok) {
      throw mapNodeComputeError(response.status, await safeText(response), "failed to list bindings");
    }
    const result = (await response.json()) as unknown;
    if (!Array.isArray(result)) {
      throw new ComputeError("INVALID_RESPONSE", "node returned non-array listBindings response");
    }
    return result as BindingSummary[];
  }

  /** Inspects a single compute binding via `GET /<space>/compute/bindings/<bindingId>`. */
  async getBinding(bindingId: string, options?: ComputeCallOptions): Promise<BindingSummary> {
    const cleanId = assertComputeBindingId(bindingId);
    const space = this.spaceFor(options);
    const { url, info } = await this.resolveNodeEntry(space);
    const signed = await this.config.signInvocation({
      targetNode: info.nodeId,
      resource: formatComputeBindingResource(space, cleanId),
      action: COMPUTE_LIST_ABILITY,
    });
    const response = await this.config.fetch(
      `${url}/${encodeURIComponent(space)}/compute/bindings/${encodeURIComponent(cleanId)}`,
      {
        method: "GET",
        headers: { Authorization: signed.authorization },
      },
    );
    if (!response.ok) {
      throw mapNodeComputeError(response.status, await safeText(response), "failed to get binding");
    }
    const result = (await response.json()) as unknown;
    if (!isPlainObject(result) || result.bindingId !== cleanId) {
      throw new ComputeError("INVALID_RESPONSE", "node returned invalid getBinding response");
    }
    return result as unknown as BindingSummary;
  }

  /**
   * Executes a bound WASM function via `POST /<spaceOrAlias>/compute/bindings/<bindingId>/invoke`
   * and verifies the returned `ComputeReceipt/v1` signature by default.
   */
  async invokeBinding<TOutput = Json>(
    spaceOrAlias: string,
    bindingId: string,
    input: Json = {},
    options?: InvokeBindingOptions,
  ): Promise<InvokeBindingResponse<TOutput>> {
    const cleanId = assertComputeBindingId(bindingId);
    const isAlias = spaceOrAlias.startsWith("ca_");
    if (isAlias) {
      assertComputeSpaceAlias(spaceOrAlias);
    } else {
      assertNonEmptySpace(spaceOrAlias);
    }
    const capabilityResource =
      options?.capabilityResource ??
      (isAlias
        ? formatComputeBindingResource(this.spaceFor(options), cleanId)
        : formatComputeBindingResource(spaceOrAlias, cleanId));
    const lookupKey = options?.space ?? (isAlias ? undefined : spaceOrAlias);
    const { url, info } = await this.resolveNodeEntry(lookupKey);

    const signed = await this.config.signInvocation({
      targetNode: info.nodeId,
      resource: capabilityResource,
      action: COMPUTE_EXECUTE_ABILITY,
      ...(options?.proofs !== undefined ? { proofs: options.proofs } : {}),
      ...(options?.caveats !== undefined ? { caveats: options.caveats } : {}),
    });
    const encodedInput = canonicalize(input);
    const expectedInputDigestHex = hexEncode(sha256(utf8Encode(encodedInput)));
    const response = await this.config.fetch(
      `${url}/${encodeURIComponent(spaceOrAlias)}/compute/bindings/${encodeURIComponent(cleanId)}/invoke`,
      {
        method: "POST",
        headers: {
          Authorization: signed.authorization,
          "Content-Type": "application/json",
        },
        body: encodedInput,
      },
    );
    if (!response.ok) {
      throw mapNodeComputeError(response.status, await safeText(response), "failed to invoke compute binding");
    }
    const result = (await response.json()) as unknown;
    if (!isPlainObject(result) || !("output" in result) || !isPlainObject(result.receipt)) {
      throw new ComputeError("INVALID_RESPONSE", "node returned invalid invokeBinding response");
    }
    if (options?.verifyReceipt !== false) {
      const outputDigestHex = hexEncode(sha256(utf8Encode(canonicalize(result.output as Json))));
      verifyComputeExecutionReceipt(result.receipt, {
        nodeDid: info.nodeId,
        expectedSpaceAlias: isAlias ? spaceOrAlias : undefined,
        expectedBindingId: cleanId,
        expectedFunctionCid: options?.expectedFunctionCid,
        expectedOutputSchemaHashHex: options?.expectedOutputSchemaHashHex,
        expectedInputDigestHex,
        expectedOutputDigestHex: outputDigestHex,
      });
    }
    return result as unknown as InvokeBindingResponse<TOutput>;
  }

  /** Creates or fetches an opaque app space alias (`tcsa_...`) via `POST /compute/aliases`. */
  async createAlias(options?: CreateComputeAliasOptions): Promise<ComputeAliasView> {
    const space = this.spaceFor(options);
    const { url, info } = await this.resolveNodeEntry(space);
    if (!nodeSupportsComputeSigning(info)) {
      throw new ComputeError(
        "SIGNING_KEYS_UNSUPPORTED",
        "this node does not support signing keys for credential compute aliases",
      );
    }
    const signed = await this.config.signInvocation({
      targetNode: info.nodeId,
      resource: options?.authResource ?? formatSpaceHostResource(space),
      action: options?.authAction ?? SPACE_HOST_ABILITY,
      ...(options?.proofs !== undefined ? { proofs: options.proofs } : {}),
    });
    const response = await this.config.fetch(`${url}/compute/aliases`, {
      method: "POST",
      headers: {
        Authorization: signed.authorization,
        "Content-Type": "application/json",
      },
      body: canonicalize({ space }),
    });
    if (!response.ok) {
      throw mapNodeComputeError(response.status, await safeText(response), "failed to create compute alias");
    }
    const result = (await response.json()) as unknown;
    if (!isPlainObject(result) || typeof result.alias !== "string" || typeof result.appDid !== "string") {
      throw new ComputeError("INVALID_RESPONSE", "node returned invalid createAlias response");
    }
    assertCredentialSpaceAlias(result.alias);
    return result as unknown as ComputeAliasView;
  }

  /** Registers a credential-bound WASI function via `PUT /compute/spaces/<space>/bindings/<bindingId>`. */
  async putCredentialBinding(
    bindingId: string,
    input: PutCredentialBindingInput,
    options?: ComputeCallOptions,
  ): Promise<PutCredentialBindingResponse> {
    const cleanId = assertComputeBindingId(bindingId);
    const space = this.spaceFor(options);
    if (!input.wasm && !input.wasmBase64) {
      throw new ComputeError("INVALID_INPUT", "either wasm or wasmBase64 must be provided");
    }
    let functionCid = input.functionCid;
    let wasmBase64 = input.wasmBase64;
    if (input.wasm) {
      const computedCid = functionCidFromWasm(input.wasm);
      if (functionCid !== undefined && !verifyFunctionCid(functionCid, input.wasm)) {
        throw new ComputeError(
          "ARTIFACT_CID_MISMATCH",
          "functionCid does not match wasm bytes digest",
        );
      }
      functionCid = computedCid;
      wasmBase64 = wasmBase64 ?? base64Encode(input.wasm);
    }
    if (!functionCid || !wasmBase64) {
      throw new ComputeError("INVALID_INPUT", "functionCid and wasmBase64 are required");
    }
    parseFunctionCid(functionCid);
    if (
      !Array.isArray(input.credentialPolicy.allowedAudiences) ||
      input.credentialPolicy.allowedAudiences.length === 0
    ) {
      throw new ComputeError("INVALID_INPUT", "credentialPolicy.allowedAudiences must be non-empty");
    }
    for (const aud of input.credentialPolicy.allowedAudiences) {
      validateHttpsAudience(aud, this.config.witnessOrigins);
    }

    const { url, info } = await this.resolveNodeEntry(space);
    if (!nodeSupportsComputeSigning(info)) {
      throw new ComputeError(
        "SIGNING_KEYS_UNSUPPORTED",
        "this node does not support signing keys for credential compute bindings",
      );
    }
    const body = {
      keyPath: input.keyPath,
      ...(input.credentialKvPath !== undefined ? { credentialKvPath: input.credentialKvPath } : {}),
      functionCid,
      wasmBase64,
      outputSchema: input.outputSchema,
      credentialPolicy: input.credentialPolicy,
      ...(input.inputSchema !== undefined ? { inputSchema: input.inputSchema } : {}),
      ...(input.routing !== undefined ? { routing: input.routing } : {}),
      ...(input.provenance !== undefined ? { provenance: input.provenance } : {}),
      ...(input.resourceLimits !== undefined ? { resourceLimits: input.resourceLimits } : {}),
      ...(input.confirmation !== undefined ? { confirmation: input.confirmation } : {}),
    };

    const signed = await this.config.signInvocation({
      targetNode: info.nodeId,
      resource: formatSpaceHostResource(space),
      action: SPACE_HOST_ABILITY,
    });
    const response = await this.config.fetch(
      `${url}/compute/spaces/${encodeURIComponent(space)}/bindings/${encodeURIComponent(cleanId)}`,
      {
        method: "PUT",
        headers: {
          Authorization: signed.authorization,
          "Content-Type": "application/json",
        },
        body: canonicalize(body as unknown as Json),
      },
    );
    if (!response.ok) {
      throw mapNodeComputeError(
        response.status,
        await safeText(response),
        "failed to put credential compute binding",
      );
    }
    const result = (await response.json()) as unknown;
    if (
      !isPlainObject(result) ||
      result.bindingId !== cleanId ||
      typeof result.outputSchemaHashHex !== "string" ||
      !isPlainObject(result.limits)
    ) {
      throw new ComputeError("INVALID_RESPONSE", "node returned invalid putCredentialBinding response");
    }
    return result as unknown as PutCredentialBindingResponse;
  }

  /**
   * Executes a credential-bound WASM function under an opaque `tcsa_...` space alias via
   * `POST /compute/spaces/<spaceAlias>/bindings/<bindingId>/present` and verifies both the
   * output digest and the node's `SignedComputeReceipt`.
   */
  async presentCredential<TOutput = Json>(
    spaceAlias: string,
    bindingId: string,
    request: PresentCredentialInput,
    options: PresentCredentialOptions,
  ): Promise<PresentCredentialResponse<TOutput>> {
    try {
      assertCredentialSpaceAlias(spaceAlias);
      assertComputeBindingId(bindingId);
    } catch (error) {
      throw new ComputeError(
        "INVALID_INPUT",
        error instanceof Error ? error.message : String(error),
        { cause: error },
      );
    }
    const cleanAudience = validateHttpsAudience(request.audience, this.config.witnessOrigins);
    if (typeof request.nonce !== "string" || request.nonce.trim().length === 0) {
      throw new ComputeError("INVALID_INPUT", "nonce must be a non-empty string");
    }
    let ownerDid: string;
    let keyResource: string;
    try {
      ownerDid = assertCanonicalSigningOwner(options.ownerDid);
      keyResource = formatSigningKeyResource(ownerDid, options.keyPath);
    } catch (error) {
      throw new ComputeError(
        "INVALID_INPUT",
        error instanceof Error ? error.message : String(error),
        { cause: error },
      );
    }

    const { url, info } = await this.resolveNodeEntry(ownerDid);
    if (!nodeSupportsComputeSigning(info)) {
      throw new ComputeError(
        "SIGNING_KEYS_UNSUPPORTED",
        "this node does not support signing keys for credential presentation",
      );
    }

    const signed = await this.config.signInvocation({
      targetNode: info.nodeId,
      resource: keyResource,
      action: SIGNING_SIGN_KB_JWT_ABILITY,
      ...(options.proofs !== undefined ? { proofs: options.proofs } : {}),
    });
    const body = {
      audience: cleanAudience,
      nonce: request.nonce,
      ...(request.requestedDisclosures !== undefined
        ? { requestedDisclosures: [...request.requestedDisclosures] }
        : {}),
      ...(request.ttlSecs !== undefined ? { ttlSecs: request.ttlSecs } : {}),
      ...(request.input !== undefined ? { input: request.input } : {}),
      ...(request.receiptNonce !== undefined ? { receiptNonce: request.receiptNonce } : {}),
    };
    const response = await this.config.fetch(
      `${url}/compute/spaces/${encodeURIComponent(spaceAlias)}/bindings/${encodeURIComponent(bindingId)}/present`,
      {
        method: "POST",
        headers: {
          Authorization: signed.authorization,
          "Content-Type": "application/json",
        },
        body: canonicalize(body as unknown as Json),
      },
    );
    if (!response.ok) {
      throw mapNodeComputeError(
        response.status,
        await safeText(response),
        "failed to present credential over compute",
      );
    }
    const result = (await response.json()) as unknown;
    if (
      !isPlainObject(result) ||
      !isPlainObject(result.claims) ||
      !("output" in result) ||
      typeof result.outputHash !== "string" ||
      typeof result.presentationJwt !== "string" ||
      typeof result.holderDid !== "string" ||
      typeof result.issuedAt !== "number" ||
      typeof result.expiresAt !== "number" ||
      !isPlainObject(result.receipt)
    ) {
      throw new ComputeError("INVALID_RESPONSE", "node returned invalid presentCredential response");
    }

    if (options.verifyReceipt !== false) {
      const actualOutputHash = hexEncode(sha256(utf8Encode(canonicalize(result.output as Json))));
      if (actualOutputHash !== result.outputHash) {
        throw new ComputeError("RECEIPT_INVALID", "presentCredential outputHash mismatch");
      }
      if (!info.receiptSignerDid) {
        throw new ComputeError(
          "RECEIPT_INVALID",
          "node /info did not publish compute.receiptSignerDid required to verify receipt",
        );
      }
      verifySignedComputeReceipt(result.receipt, {
        nodeDid: info.nodeId,
        receiptSignerDid: info.receiptSignerDid,
        receiptPublicKey: info.receiptPublicKey,
        expectedSpaceAlias: spaceAlias,
        expectedBindingId: bindingId,
        expectedFunctionCid: options.expectedFunctionCid,
        expectedOutputHash: result.outputHash,
        expectedNonce: request.receiptNonce ?? request.nonce,
      });
    }

    return result as unknown as PresentCredentialResponse<TOutput>;
  }
}
