import { pkhDid } from "@tinycloud/bootstrap";
import { sha256 } from "@noble/hashes/sha2";
import {
  base64Decode,
  base64Encode,
  canonicalize,
  hexEncode,
  utf8Encode,
  type Json,
} from "../encryption/canonical";
import {
  assertOpaqueBindingId,
  assertValidSigningAudience,
  SigningValidationError,
} from "../signing/rebind";
import {
  assertCanonicalSigningOwner,
  formatSigningKeyResource,
  parseSigningDidKey,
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

const MAX_U64 = 0xffff_ffff_ffff_ffffn;
const SPACE_NAME_RE = /^[A-Za-z0-9._-]+$/;
const STANDARD_BASE64_RE = /^[A-Za-z0-9+/]*={0,2}$/;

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

async function parseJsonResponse(response: Response, context: string): Promise<unknown> {
  const text = await safeText(response);
  try {
    return JSON.parse(text) as unknown;
  } catch (error) {
    throw new ComputeError("INVALID_RESPONSE", `${context}: response body is not valid JSON`, {
      status: response.status,
      cause: error,
    });
  }
}

function normalizeHost(host: string): string {
  return host.replace(/\/+$/, "");
}

function canonicalizeComputeSpace(space: string): string {
  if (typeof space !== "string" || space.length === 0 || space !== space.trim()) {
    throw new ComputeError("INVALID_SPACE", "space must be a non-empty string without leading/trailing whitespace");
  }
  for (let i = 0; i < space.length; i += 1) {
    const code = space.charCodeAt(i);
    if (
      code <= 0x20 ||
      code === 0x7f ||
      space[i] === "/" ||
      space[i] === "?" ||
      space[i] === "#" ||
      space[i] === "\\"
    ) {
      throw new ComputeError("INVALID_SPACE", "space contains disallowed path, query, fragment, or whitespace characters");
    }
  }
  if (!space.startsWith("tinycloud:")) {
    throw new ComputeError("INVALID_SPACE", "space must start with tinycloud:");
  }
  const rest = space.slice("tinycloud:".length);
  const lastColon = rest.lastIndexOf(":");
  if (lastColon <= 0) {
    throw new ComputeError("INVALID_SPACE", "space must have form tinycloud:<did-suffix>:<name>");
  }
  const suffix = rest.slice(0, lastColon);
  const name = rest.slice(lastColon + 1);
  if (
    !SPACE_NAME_RE.test(name) ||
    name === "." ||
    name === ".." ||
    name.toLowerCase() === "secrets" ||
    name.toLowerCase() === "biometrics"
  ) {
    throw new ComputeError("INVALID_SPACE", "space name is invalid or restricted for compute");
  }

  const did = `did:${suffix}`;
  if (did.startsWith("did:pkh:eip155:")) {
    const pkhRest = did.slice("did:pkh:eip155:".length);
    const colon = pkhRest.indexOf(":");
    const chain = colon === -1 ? "" : pkhRest.slice(0, colon);
    const address = colon === -1 ? "" : pkhRest.slice(colon + 1);
    if (!/^\d+$/.test(chain) || !/^0x[0-9a-fA-F]{40}$/.test(address)) {
      throw new ComputeError("INVALID_SPACE", "space contains invalid did:pkh:eip155 owner DID");
    }
    const chainId = BigInt(chain);
    if (chainId === 0n || chainId > MAX_U64) {
      throw new ComputeError("INVALID_SPACE", "did:pkh chain id out of u64 range");
    }
    const checksummed = pkhDid(address, 1).slice("did:pkh:eip155:1:".length);
    return `tinycloud:pkh:eip155:${chainId}:${checksummed}:${name}`;
  }
  if (did.startsWith("did:key:")) {
    if (!parseSigningDidKey(did)) {
      throw new ComputeError("INVALID_SPACE", "space contains invalid Ed25519 did:key owner DID");
    }
    return `tinycloud:${suffix}:${name}`;
  }
  throw new ComputeError("INVALID_SPACE", "space owner DID method is not supported for compute");
}

function wrapInputError<T>(fn: () => T): T {
  try {
    return fn();
  } catch (error) {
    if (error instanceof ComputeError) throw error;
    throw new ComputeError(
      "INVALID_INPUT",
      error instanceof Error ? error.message : String(error),
      { cause: error },
    );
  }
}

function decodeStrictStandardBase64(b64: string): Uint8Array {
  if (
    typeof b64 !== "string" ||
    b64.length === 0 ||
    b64.length % 4 !== 0 ||
    !STANDARD_BASE64_RE.test(b64)
  ) {
    throw new ComputeError("INVALID_INPUT", "wasmBase64 must be non-empty canonical padded base64");
  }
  const bytes = base64Decode(b64);
  if (bytes.length === 0 || base64Encode(bytes) !== b64) {
    throw new ComputeError("INVALID_INPUT", "wasmBase64 must decode cleanly to non-empty bytes");
  }
  return bytes;
}

function bytesEqual(a: Uint8Array, b: Uint8Array): boolean {
  if (a.length !== b.length) return false;
  let diff = 0;
  for (let i = 0; i < a.length; i += 1) {
    diff |= a[i]! ^ b[i]!;
  }
  return diff === 0;
}

/**
 * Canonicalizes a raw JSON text value while preserving exact JSON number lexemes (such as `1.0`)
 * so SHA-256 receipt digest checks match Rust `Schema::clamp` output byte-for-byte.
 */
function canonicalizeRawJson(text: string): string {
  let i = 0;
  const n = text.length;

  const skipWs = (): void => {
    while (i < n && (text[i] === " " || text[i] === "\n" || text[i] === "\r" || text[i] === "\t")) {
      i += 1;
    }
  };

  const readStringToken = (): { raw: string; decoded: string } => {
    const start = i;
    i += 1; // opening quote
    while (i < n) {
      const ch = text[i]!;
      if (ch === "\\") {
        i += 2;
      } else if (ch === '"') {
        i += 1;
        const raw = text.slice(start, i);
        const decoded = JSON.parse(raw) as string;
        return { raw: JSON.stringify(decoded), decoded };
      } else {
        i += 1;
      }
    }
    throw new Error("unterminated JSON string");
  };

  const readValue = (): string => {
    skipWs();
    if (i >= n) throw new Error("unexpected end of JSON");
    const ch = text[i]!;
    if (ch === '"') {
      return readStringToken().raw;
    }
    if (ch === "{") {
      i += 1;
      skipWs();
      const entries: Array<[string, string]> = [];
      if (i < n && text[i] === "}") {
        i += 1;
        return "{}";
      }
      while (i < n) {
        skipWs();
        if (text[i] !== '"') throw new Error("expected object key");
        const key = readStringToken();
        skipWs();
        if (text[i] !== ":") throw new Error("expected ':'");
        i += 1;
        const val = readValue();
        entries.push([key.decoded, `${key.raw}:${val}`]);
        skipWs();
        if (text[i] === ",") {
          i += 1;
          continue;
        }
        if (text[i] === "}") {
          i += 1;
          break;
        }
        throw new Error("expected ',' or '}'");
      }
      entries.sort((a, b) => (a[0] < b[0] ? -1 : a[0] > b[0] ? 1 : 0));
      return `{${entries.map((e) => e[1]).join(",")}}`;
    }
    if (ch === "[") {
      i += 1;
      skipWs();
      const items: string[] = [];
      if (i < n && text[i] === "]") {
        i += 1;
        return "[]";
      }
      while (i < n) {
        items.push(readValue());
        skipWs();
        if (text[i] === ",") {
          i += 1;
          continue;
        }
        if (text[i] === "]") {
          i += 1;
          break;
        }
        throw new Error("expected ',' or ']'");
      }
      return `[${items.join(",")}]`;
    }
    const start = i;
    while (i < n && !",}] \n\r\t".includes(text[i]!)) {
      i += 1;
    }
    return text.slice(start, i);
  };

  return readValue();
}

function extractCanonicalRawOutputHashHex(rawBodyText: string, parsedOutput: Json): string {
  try {
    let i = 0;
    const n = rawBodyText.length;
    const skipWs = (): void => {
      while (
        i < n &&
        (rawBodyText[i] === " " ||
          rawBodyText[i] === "\n" ||
          rawBodyText[i] === "\r" ||
          rawBodyText[i] === "\t")
      ) {
        i += 1;
      }
    };
    const skipString = (): string => {
      const start = i;
      i += 1;
      while (i < n) {
        if (rawBodyText[i] === "\\") i += 2;
        else if (rawBodyText[i] === '"') {
          i += 1;
          return JSON.parse(rawBodyText.slice(start, i)) as string;
        } else i += 1;
      }
      throw new Error("unterminated string");
    };
    const scanValueSlice = (): string => {
      skipWs();
      const start = i;
      const ch = rawBodyText[i];
      if (ch === '"') {
        skipString();
        return rawBodyText.slice(start, i);
      }
      if (ch === "{" || ch === "[") {
        let depth = 0;
        while (i < n) {
          const c = rawBodyText[i];
          if (c === '"') {
            skipString();
          } else if (c === "{" || c === "[") {
            depth += 1;
            i += 1;
          } else if (c === "}" || c === "]") {
            depth -= 1;
            i += 1;
            if (depth === 0) break;
          } else {
            i += 1;
          }
        }
        return rawBodyText.slice(start, i);
      }
      while (i < n && !",}] \n\r\t".includes(rawBodyText[i]!)) {
        i += 1;
      }
      return rawBodyText.slice(start, i);
    };

    skipWs();
    if (rawBodyText[i] === "{") {
      i += 1;
      while (i < n) {
        skipWs();
        if (rawBodyText[i] === "}") break;
        const key = skipString();
        skipWs();
        if (rawBodyText[i] !== ":") break;
        i += 1;
        const valSlice = scanValueSlice();
        if (key === "output") {
          const canonical = canonicalizeRawJson(valSlice);
          return hexEncode(sha256(utf8Encode(canonical)));
        }
        skipWs();
        if (rawBodyText[i] === ",") i += 1;
      }
    }
  } catch {
    // Fall back to parsed JSON canonicalization if raw slicing fails
  }
  return hexEncode(sha256(utf8Encode(canonicalize(parsedOutput))));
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
  const cleanSpace = canonicalizeComputeSpace(space);
  wrapInputError(() => parseFunctionCid(functionCid));
  return `${cleanSpace}/compute/artifacts/${functionCid}`;
}

export function formatComputeBindingResource(space: string, bindingId: string): string {
  const cleanSpace = canonicalizeComputeSpace(space);
  const cleanId = wrapInputError(() => assertOpaqueBindingId(bindingId));
  return `${cleanSpace}/compute/bindings/${cleanId}`;
}

export function formatComputeBindingsCollectionResource(space: string): string {
  const cleanSpace = canonicalizeComputeSpace(space);
  return `${cleanSpace}/compute/bindings/`;
}

export function formatSpaceHostResource(space: string): string {
  const cleanSpace = canonicalizeComputeSpace(space);
  return `${cleanSpace}/space`;
}

/** Builds the mandatory Half A `xyz.tinycloud.compute/root-profile` fact object for `bindingRoot`. */
export function buildComputeBindingRootFacts(input: {
  readonly space: string;
  readonly bindingId: string;
  readonly functionCid: string;
  readonly outputSchema: Json;
}): readonly Record<string, unknown>[] {
  const cleanSpace = canonicalizeComputeSpace(input.space);
  const cleanBindingId = wrapInputError(() => assertComputeBindingId(input.bindingId));
  wrapInputError(() => parseFunctionCid(input.functionCid));
  const outputSchemaHashHex = wrapInputError(() => hashOutputSchemaHex(input.outputSchema));
  return [
    {
      [COMPUTE_ROOT_PROFILE_FACT_KEY]: {
        profile: COMPUTE_BINDING_ROOT_PROFILE,
        space: cleanSpace,
        bindingId: cleanBindingId,
        functionCid: input.functionCid,
        outputSchemaHashHex,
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
    return canonicalizeComputeSpace(raw);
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
    const raw = await parseJsonResponse(response, "failed to read node info");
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
    const computedCid = wrapInputError(() => functionCidFromWasm(wasm));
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
      ...(options?.proofs !== undefined ? { proofs: options.proofs } : {}),
      ...(options?.caveats !== undefined ? { caveats: options.caveats } : {}),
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
    const result = await parseJsonResponse(response, "deployArtifact");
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
    const cleanId = wrapInputError(() => assertComputeBindingId(bindingId));
    const space = this.spaceFor(options);
    if (typeof input.bindingRoot !== "string" || input.bindingRoot.length === 0) {
      throw new ComputeError("INVALID_INPUT", "bindingRoot compact UCAN JWT is required");
    }
    if (input.manifest.space !== undefined) {
      const manifestSpace = canonicalizeComputeSpace(input.manifest.space);
      if (manifestSpace !== space) {
        throw new ComputeError(
          "INVALID_SPACE",
          "input.manifest.space does not match target space",
        );
      }
    }
    if (input.manifest.bindingId !== undefined && input.manifest.bindingId !== cleanId) {
      throw new ComputeError(
        "INVALID_INPUT",
        "input.manifest.bindingId does not match target bindingId",
      );
    }
    wrapInputError(() => parseFunctionCid(input.manifest.functionCid));

    const { url, info } = await this.resolveNodeEntry(space);
    const manifest = {
      space,
      bindingId: cleanId,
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
      ...(input.confirmation !== undefined ? { directOwnerOnly: true } : {}),
      ...(options?.proofs !== undefined ? { proofs: options.proofs } : {}),
      ...(options?.caveats !== undefined ? { caveats: options.caveats } : {}),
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
    const result = await parseJsonResponse(response, "putBinding");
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
      ...(options?.proofs !== undefined ? { proofs: options.proofs } : {}),
      ...(options?.caveats !== undefined ? { caveats: options.caveats } : {}),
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
    const result = await parseJsonResponse(response, "listBindings");
    if (!Array.isArray(result)) {
      throw new ComputeError("INVALID_RESPONSE", "node returned non-array listBindings response");
    }
    return result as BindingSummary[];
  }

  /** Inspects a single compute binding via `GET /<space>/compute/bindings/<bindingId>`. */
  async getBinding(bindingId: string, options?: ComputeCallOptions): Promise<BindingSummary> {
    const cleanId = wrapInputError(() => assertComputeBindingId(bindingId));
    const space = this.spaceFor(options);
    const { url, info } = await this.resolveNodeEntry(space);
    const signed = await this.config.signInvocation({
      targetNode: info.nodeId,
      resource: formatComputeBindingResource(space, cleanId),
      action: COMPUTE_LIST_ABILITY,
      ...(options?.proofs !== undefined ? { proofs: options.proofs } : {}),
      ...(options?.caveats !== undefined ? { caveats: options.caveats } : {}),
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
    const result = await parseJsonResponse(response, "getBinding");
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
    const cleanId = wrapInputError(() => assertComputeBindingId(bindingId));
    if (typeof spaceOrAlias !== "string") {
      throw new ComputeError("INVALID_SPACE", "spaceOrAlias must be a string");
    }
    const isAlias = spaceOrAlias.startsWith("ca_");
    const targetSpaceOrAlias = isAlias
      ? wrapInputError(() => assertComputeSpaceAlias(spaceOrAlias))
      : canonicalizeComputeSpace(spaceOrAlias);
    const capabilityResource =
      options?.capabilityResource ??
      (isAlias
        ? (() => {
            const capSpace = options?.space ?? this.config.defaultSpace?.();
            if (!capSpace) {
              throw new ComputeError(
                "INVALID_INPUT",
                "options.capabilityResource or options.space/defaultSpace is required when invoking via ca_... alias",
              );
            }
            return formatComputeBindingResource(capSpace, cleanId);
          })()
        : formatComputeBindingResource(targetSpaceOrAlias, cleanId));
    const lookupKey = options?.space ? canonicalizeComputeSpace(options.space) : isAlias ? undefined : targetSpaceOrAlias;
    const { url, info } = await this.resolveNodeEntry(lookupKey);

    const signed = await this.config.signInvocation({
      targetNode: info.nodeId,
      resource: capabilityResource,
      action: COMPUTE_EXECUTE_ABILITY,
      ...(options?.proofs !== undefined ? { proofs: options.proofs } : {}),
      ...(options?.caveats !== undefined ? { caveats: options.caveats } : {}),
    });
    const encodedInput = wrapInputError(() => canonicalize(input));
    const expectedInputDigestHex = hexEncode(sha256(utf8Encode(encodedInput)));
    const response = await this.config.fetch(
      `${url}/${encodeURIComponent(targetSpaceOrAlias)}/compute/bindings/${encodeURIComponent(cleanId)}/invoke`,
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
    const rawBodyText = await safeText(response);
    let result: unknown;
    try {
      result = JSON.parse(rawBodyText) as unknown;
    } catch (error) {
      throw new ComputeError("INVALID_RESPONSE", "invokeBinding: response body is not valid JSON", {
        status: response.status,
        cause: error,
      });
    }
    if (!isPlainObject(result) || !("output" in result) || !isPlainObject(result.receipt)) {
      throw new ComputeError("INVALID_RESPONSE", "node returned invalid invokeBinding response");
    }
    if (options?.verifyReceipt !== false) {
      const outputDigestHex = extractCanonicalRawOutputHashHex(rawBodyText, result.output as Json);
      verifyComputeExecutionReceipt(result.receipt, {
        nodeDid: info.nodeId,
        expectedSpaceAlias: isAlias ? targetSpaceOrAlias : undefined,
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
      ...(options?.caveats !== undefined ? { caveats: options.caveats } : {}),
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
    const result = await parseJsonResponse(response, "createAlias");
    if (!isPlainObject(result) || typeof result.alias !== "string" || typeof result.appDid !== "string") {
      throw new ComputeError("INVALID_RESPONSE", "node returned invalid createAlias response");
    }
    try {
      assertCredentialSpaceAlias(result.alias);
    } catch (error) {
      throw new ComputeError("INVALID_RESPONSE", "node returned malformed tcsa_ space alias", {
        cause: error,
      });
    }
    return result as unknown as ComputeAliasView;
  }

  /** Registers a credential-bound WASI function via `PUT /compute/spaces/<space>/bindings/<bindingId>`. */
  async putCredentialBinding(
    bindingId: string,
    input: PutCredentialBindingInput,
    options?: ComputeCallOptions,
  ): Promise<PutCredentialBindingResponse> {
    const cleanId = wrapInputError(() => assertComputeBindingId(bindingId));
    const space = this.spaceFor(options);
    if (!input.wasm && !input.wasmBase64) {
      throw new ComputeError("INVALID_INPUT", "either wasm or wasmBase64 must be provided");
    }
    if (input.wasm !== undefined && (!(input.wasm instanceof Uint8Array) || input.wasm.length === 0)) {
      throw new ComputeError("INVALID_INPUT", "wasm must be a non-empty Uint8Array");
    }

    let resolvedWasm: Uint8Array;
    let wasmBase64: string;
    if (input.wasm && input.wasmBase64 !== undefined) {
      const decoded = decodeStrictStandardBase64(input.wasmBase64);
      if (!bytesEqual(decoded, input.wasm)) {
        throw new ComputeError(
          "INVALID_INPUT",
          "wasmBase64 does not decode to the same bytes as wasm",
        );
      }
      resolvedWasm = input.wasm;
      wasmBase64 = input.wasmBase64;
    } else if (input.wasm) {
      resolvedWasm = input.wasm;
      wasmBase64 = base64Encode(input.wasm);
    } else {
      resolvedWasm = decodeStrictStandardBase64(input.wasmBase64!);
      wasmBase64 = input.wasmBase64!;
    }

    const computedCid = wrapInputError(() => functionCidFromWasm(resolvedWasm));
    if (input.functionCid !== undefined) {
      wrapInputError(() => parseFunctionCid(input.functionCid!));
      if (!verifyFunctionCid(input.functionCid, resolvedWasm)) {
        throw new ComputeError(
          "ARTIFACT_CID_MISMATCH",
          "functionCid does not match WASM bytes digest",
        );
      }
    }
    const functionCid = input.functionCid ?? computedCid;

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
      ...(input.confirmation !== undefined ? { directOwnerOnly: true } : {}),
      ...(options?.proofs !== undefined ? { proofs: options.proofs } : {}),
      ...(options?.caveats !== undefined ? { caveats: options.caveats } : {}),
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
    const result = await parseJsonResponse(response, "putCredentialBinding");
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
    wrapInputError(() => {
      assertCredentialSpaceAlias(spaceAlias);
      assertComputeBindingId(bindingId);
    });
    const cleanAudience = validateHttpsAudience(request.audience, this.config.witnessOrigins);
    if (typeof request.nonce !== "string" || request.nonce.trim().length === 0) {
      throw new ComputeError("INVALID_INPUT", "nonce must be a non-empty string");
    }
    const rawOwnerDid = options.ownerDid ?? this.config.defaultOwnerDid?.();
    if (!rawOwnerDid) {
      throw new ComputeError(
        "INVALID_INPUT",
        "options.ownerDid is required when defaultOwnerDid is not configured",
      );
    }
    const { ownerDid, keyResource } = wrapInputError(() => {
      const canonical = assertCanonicalSigningOwner(rawOwnerDid);
      return {
        ownerDid: canonical,
        keyResource: formatSigningKeyResource(canonical, options.keyPath),
      };
    });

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
      ...(options.caveats !== undefined ? { caveats: options.caveats } : {}),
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
    const rawBodyText = await safeText(response);
    let result: unknown;
    try {
      result = JSON.parse(rawBodyText) as unknown;
    } catch (error) {
      throw new ComputeError(
        "INVALID_RESPONSE",
        "presentCredential: response body is not valid JSON",
        { status: response.status, cause: error },
      );
    }
    if (
      !isPlainObject(result) ||
      !isPlainObject(result.claims) ||
      !("output" in result) ||
      typeof result.outputHash !== "string" ||
      typeof result.presentationJwt !== "string" ||
      typeof result.holderDid !== "string" ||
      !parseSigningDidKey(result.holderDid) ||
      typeof result.issuedAt !== "number" ||
      !Number.isSafeInteger(result.issuedAt) ||
      typeof result.expiresAt !== "number" ||
      !Number.isSafeInteger(result.expiresAt) ||
      result.expiresAt <= result.issuedAt ||
      !isPlainObject(result.receipt)
    ) {
      throw new ComputeError("INVALID_RESPONSE", "node returned invalid presentCredential response");
    }

    if (options.verifyReceipt !== false) {
      const actualOutputHash = extractCanonicalRawOutputHashHex(rawBodyText, result.output as Json);
      if (actualOutputHash !== result.outputHash) {
        throw new ComputeError("RECEIPT_INVALID", "presentCredential outputHash mismatch");
      }
      if (!info.receiptSignerDid) {
        throw new ComputeError(
          "RECEIPT_INVALID",
          "node /info did not publish compute.receiptSignerDid required to verify receipt",
        );
      }
      const verifiedReceipt = verifySignedComputeReceipt(result.receipt, {
        nodeDid: info.nodeId,
        receiptSignerDid: info.receiptSignerDid,
        receiptPublicKey: info.receiptPublicKey,
        expectedSpaceAlias: spaceAlias,
        expectedBindingId: bindingId,
        expectedFunctionCid: options.expectedFunctionCid,
        expectedOutputHash: result.outputHash,
        expectedNonce: request.receiptNonce ?? request.nonce,
      });
      if (verifiedReceipt.payload.issuedAt !== result.issuedAt) {
        throw new ComputeError(
          "RECEIPT_INVALID",
          "presentCredential receipt issuedAt does not match response issuedAt",
        );
      }
    }

    return result as unknown as PresentCredentialResponse<TOutput>;
  }
}
