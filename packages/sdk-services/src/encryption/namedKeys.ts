/**
 * Named-key client: key admin, descriptor reads, `ensureKey` and key-scoped
 * encrypt / decrypt.
 *
 * Rules enforced here:
 * - Node requests require `encryption-named-keys-v1` in `/info`. Without it the
 *   call throws `NAMED_KEYS_UNSUPPORTED` before sending key abilities or paths.
 *   Encrypting with a pinned descriptor makes no node request.
 * - Every invocation carries exactly ONE capability whose `with` is the EXACT
 *   key URN (a parsed `kind: "key"`; a prefix or bare network is never a
 *   target) and whose `can` is the one ability the call needs.
 * - Admin bodies are hashed and serialized with the same canonical JSON used
 *   by the network-admin invocation (`canonicalHashHex` / `canonicalize`).
 * - Envelope v2 carries `keyPath` and is wrapped to the KEY's public key. It is
 *   decrypted only through `POST /invoke` with a single decrypt capability on
 *   that key. v1 envelopes (no `keyPath`) go to the root-key path unchanged.
 *   A key and the root, or two keys, are never mixed in one invocation.
 * - `key.delete` is not offered. The create body carries `deletable`, which is
 *   `true` exactly for a seeded key: first segment `apps` or `secrets`
 *   (TC-3284); the node refuses it with `deletable_unavailable` while key
 *   deletion is not enabled there.
 */

import {
  base64Decode,
  base64Encode,
  canonicalHashHex,
  canonicalize,
  type Json,
} from "./canonical";
import { parseNetworkId } from "./networkId";
import { generateRandomReceiverKey } from "./receiverKey";
import { openWrappedKey, verifyDecryptResponse } from "./response";
import { validateEnvelopeKeyWrap } from "./envelope";
import { KEY_WRAP_V2_ALG, sealKeyV2 } from "./keyWrap";
import {
  formatKeyResource,
  KEY_BLOCK_ABILITY,
  KEY_CREATE_ABILITY,
  KEY_UNBLOCK_ABILITY,
  nodeSupportsNamedKeys,
  parseEncryptionResource,
  type ParsedKeyResource,
} from "./resource";
import {
  DECRYPT_ACTION,
  DECRYPT_FACT_TYPE,
  DEFAULT_ENCRYPTION_ALG,
  type DecryptInvocationFact,
  type DecryptRequestBody,
  type DecryptResponseBody,
  type EncryptionCrypto,
  type InlineEncryptedEnvelope,
} from "./types";

export const KEY_ADMIN_FACT_TYPE = "tinycloud.encryption.key-admin/v1" as const;
export const KEY_DESCRIBE_FACT_TYPE =
  "tinycloud.encryption.key-describe/v1" as const;
export const NAMED_KEY_ENVELOPE_VERSION = 2 as const;

export type NamedKeyErrorCode =
  | "NAMED_KEYS_UNSUPPORTED"
  | "INVALID_KEY_TARGET"
  | "INVALID_ENVELOPE"
  | "INVALID_RESPONSE"
  | "KEY_BLOCKED"
  | "KEY_NOT_FOUND"
  | "KEY_EXISTS"
  | "NETWORK_NOT_FOUND"
  | "NETWORK_NOT_ACTIVE"
  | "KEY_LIMIT_EXCEEDED"
  | "DELETABLE_UNAVAILABLE"
  /** The key is not deletable (a deterministic key answers 409 `key_not_deletable`). */
  | "KEY_NOT_DELETABLE"
  | "KEY_PATH_INVALID"
  | "KEY_UNWRAP_FAILED"
  /** Key is in a state other than active/blocked; `rawState` holds the node's string. */
  | "KEY_UNAVAILABLE"
  /** `ensureKey` found a key that is not deterministic. */
  | "KEY_KIND_MISMATCH"
  | "DECRYPT_FAILED"
  | "NODE_ERROR"
  /** The node's `/info` DID differs from the identity-checked destination's DID. */
  | "NODE_IDENTITY_MISMATCH"
  /** The node rejected `receiverPublicKey` (400, invocation not consumed). */
  | "RECEIVER_KEY_INVALID"
  /** The node object lacks an invocation hook the node-sdk wiring needs. */
  | "NODE_HOOK_MISSING";

/** Longest untrusted value echoed into an error message. */
const MAX_ECHO_CHARS = 120;

/** Escape every code point outside printable ASCII as `\u{XXXX}`. */
function escapeNonPrintable(value: string): string {
  let out = "";
  for (const ch of value) {
    const cp = ch.codePointAt(0)!;
    out += cp >= 0x20 && cp <= 0x7e ? ch : `\\u{${cp.toString(16).toUpperCase().padStart(4, "0")}}`;
  }
  return out;
}

/**
 * Render an untrusted value (resource, path, node-supplied state, parser or
 * signer text) for an error message: capped at 120 characters, then every
 * character outside printable ASCII escaped, so bidi, zero-width and other
 * format or control characters can never reach a terminal or log through a
 * message. Raw values live only in non-message fields (`input`, `rawState`,
 * `kind`, `detail`, `cause`).
 */
export function safeEcho(value: unknown): string {
  const text = typeof value === "string" ? value : String(value);
  const chars = Array.from(text);
  const clipped = chars.length > MAX_ECHO_CHARS ? `${chars.slice(0, MAX_ECHO_CHARS).join("")}...` : text;
  return escapeNonPrintable(clipped);
}

export interface NamedKeyErrorInit {
  status?: number;
  /** The node's `<code>` prefix, when it sent one. */
  nodeCode?: string;
  /** The node's `<detail>` text. Raw: never in `message`. */
  detail?: string;
  /** Raw state string (KEY_UNAVAILABLE). Raw: never in `message`. */
  rawState?: string;
  kind?: string;
  /** The rejected caller input (resource or path), unescaped. Raw: never in `message`. */
  input?: string;
  cause?: unknown;
}

export class NamedKeyError extends Error {
  readonly code: NamedKeyErrorCode;
  readonly status?: number;
  readonly nodeCode?: string;
  readonly detail?: string;
  readonly rawState?: string;
  readonly kind?: string;
  readonly input?: string;

  constructor(code: NamedKeyErrorCode, message: string, init: NamedKeyErrorInit = {}) {
    // Backstop: whatever a call site interpolated, the message is printable ASCII.
    super(escapeNonPrintable(message), init.cause === undefined ? undefined : { cause: init.cause });
    this.name = "NamedKeyError";
    this.code = code;
    if (init.status !== undefined) this.status = init.status;
    if (init.nodeCode !== undefined) this.nodeCode = init.nodeCode;
    if (init.detail !== undefined) this.detail = init.detail;
    if (init.rawState !== undefined) this.rawState = init.rawState;
    if (init.kind !== undefined) this.kind = init.kind;
    if (init.input !== undefined) this.input = init.input;
  }
}

/**
 * Null-prototype tables: a node body such as `constructor: x` or `__proto__: x`
 * must never match an inherited property.
 */
const NODE_CODE_MAP: Readonly<Record<string, NamedKeyErrorCode>> = Object.assign(
  Object.create(null) as Record<string, NamedKeyErrorCode>,
  {
    key_blocked: "KEY_BLOCKED",
    key_not_found: "KEY_NOT_FOUND",
    key_exists: "KEY_EXISTS",
    network_not_found: "NETWORK_NOT_FOUND",
    network_not_active: "NETWORK_NOT_ACTIVE",
    key_limit_exceeded: "KEY_LIMIT_EXCEEDED",
    deletable_unavailable: "DELETABLE_UNAVAILABLE",
    key_not_deletable: "KEY_NOT_DELETABLE",
    key_path_invalid: "KEY_PATH_INVALID",
    key_unwrap_failed: "KEY_UNWRAP_FAILED",
    receiver_key_invalid: "RECEIVER_KEY_INVALID",
  } satisfies Record<string, NamedKeyErrorCode>,
);

/**
 * A deleted key answers `key_deleted`. It maps to the generic "unavailable"
 * error carrying the raw code.
 */
const UNAVAILABLE_NODE_CODES: Readonly<Record<string, true>> = Object.assign(
  Object.create(null) as Record<string, true>,
  { key_deleted: true as const },
);

const NODE_ERROR_RE = /^([a-z][a-z0-9_]*):\s?([\s\S]*)$/;

/** Longest node error code kept in `nodeCode` and echoed into a message. */
const MAX_NODE_CODE_CHARS = 64;

/** Map a node plain-text `<code>: <detail>` error response to a typed error. */
export function mapNodeKeyError(
  status: number,
  text: string,
  context: string,
): NamedKeyError {
  const match = NODE_ERROR_RE.exec(text.trim());
  const nodeCode = match?.[1]?.slice(0, MAX_NODE_CODE_CHARS);
  const detail = match?.[2]?.trim();
  const base = {
    status,
    ...(nodeCode === undefined ? {} : { nodeCode }),
    ...(detail === undefined || detail.length === 0 ? {} : { detail }),
  };
  if (nodeCode !== undefined) {
    const mapped = NODE_CODE_MAP[nodeCode];
    if (mapped !== undefined) {
      return new NamedKeyError(mapped, `${context}: ${nodeCode}`, base);
    }
    if (UNAVAILABLE_NODE_CODES[nodeCode] === true) {
      return new NamedKeyError("KEY_UNAVAILABLE", `${context}: key unavailable (${nodeCode})`, {
        ...base,
        rawState: nodeCode,
      });
    }
  }
  return new NamedKeyError("NODE_ERROR", `${context}: node responded ${status}`, base);
}

export interface PublicKeyDescriptor {
  networkId: string;
  keyPath: string;
  alg: string;
  keyVersion: number;
  publicEncryptionKey: string;
}

export interface KeyDescriptor extends PublicKeyDescriptor {
  /** Raw node state string (`active`, `blocked`, ...). */
  state: string;
  /** `deterministic`, or `deletable` (seeded) under `apps/` and `secrets/`; kept as a string so unknown kinds surface. */
  kind: string;
  createdAt?: string;
  updatedAt?: string;
}

/** v2 inline envelope: v1 fields plus `keyPath`, wrapped to the key's public key. */
export interface NamedKeyEnvelope extends Omit<InlineEncryptedEnvelope, "v"> {
  v: typeof NAMED_KEY_ENVELOPE_VERSION;
  keyPath: string;
}

export interface NamedKeyInvocationInput {
  targetNode: string;
  /** The EXACT key URN. This is the single capability's `with`. */
  resource: string;
  /** The single capability's `can`. */
  action: string;
  facts: Record<string, unknown>;
}

export interface NamedKeyClientConfig {
  /** Node origin used when `resolveNode` is not set. */
  host: string;
  /**
   * Resolve the identity-checked node for one network. When set, every call
   * for that network goes to the returned origin instead of `host`, and that
   * origin's `/info` must report the returned DID.
   */
  resolveNode?: (networkId: string) => Promise<{ url: string; nodeDid: string }>;
  crypto: EncryptionCrypto;
  /** Write TCW2 wraps; disabled by default. */
  keyWrapV2?: boolean;
  /** Require TCW2 incoming network-key wraps, not signed receiver responses. Disabled by default. */
  requireKeyWrapV2?: boolean;
  fetch: typeof fetch;
  /** Network used when a call does not name one. */
  defaultNetworkId: () => string;
  /** Mint one single-capability invocation and return the Authorization header value. */
  signInvocation: (
    input: NamedKeyInvocationInput,
  ) => Promise<{ authorization: string; invocationCid: string }>;
  /**
   * Decrypt a v1 (root key, bare network capability) envelope exactly as the
   * existing network decrypt path does.
   */
  decryptRoot?: (
    envelope: InlineEncryptedEnvelope,
  ) => Promise<
    | { ok: true; data: Uint8Array }
    | { ok: false; error: { message: string } }
  >;
  /**
   * How long a public-key descriptor fetched for `encrypt` stays in this
   * client's memory, in milliseconds. Default {@link DEFAULT_DESCRIPTOR_CACHE_TTL_MS};
   * `0` disables the cache. The cache is never persisted.
   */
  descriptorCacheTtlMs?: number;
  /** Clock for the descriptor cache; defaults to `Date.now`. */
  now?: () => number;
}

export interface KeyCallOptions {
  /** Full network id URN. Defaults to the client's default network. */
  networkId?: string;
}

export interface KeyEncryptOptions extends KeyCallOptions {
  keyWrapV2?: boolean;
  aad?: Uint8Array;
  metadata?: Record<string, string>;
  /**
   * Run {@link NamedKeyClient.ensureKey} first and seal to the public key of
   * the descriptor it returns: authenticated, `state: "active"`, expected kind.
   */
  ensureKey?: boolean;
  /**
   * Seal locally to a caller-verified descriptor for the exact network and key.
   * The caller verifies provenance and freshness; no node state is fetched.
   * Seeded keys require an active descriptor of kind `deletable`. For other
   * keys, if supplied, state and kind must be `active` and `deterministic`.
   * Cannot be combined with `ensureKey: true`.
   */
  descriptor?: PublicKeyDescriptor | KeyDescriptor;
}

export interface DecryptManyOptions {
  /**
   * Most decrypts in flight at once. Default {@link DEFAULT_DECRYPT_MANY_CONCURRENCY};
   * values below 1 are treated as 1.
   */
  concurrency?: number;
}

/** Default lifetime of a cached public-key descriptor: five minutes. */
export const DEFAULT_DESCRIPTOR_CACHE_TTL_MS = 5 * 60 * 1000;
/** Default {@link DecryptManyOptions.concurrency}. */
export const DEFAULT_DECRYPT_MANY_CONCURRENCY = 8;

export type DecryptManyResult =
  | { ok: true; data: Uint8Array }
  | { ok: false; error: NamedKeyError };

/** Accept only a parsed `kind: "key"`; a prefix or bare network is never a target. */
export function requireKeyTarget(resource: string): ParsedKeyResource {
  let parsed;
  try {
    parsed = parseEncryptionResource(resource);
  } catch (error) {
    throw new NamedKeyError(
      "INVALID_KEY_TARGET",
      `not a valid encryption key resource: ${safeEcho(error instanceof Error ? error.message : error)}`,
      { cause: error, input: resource },
    );
  }
  if (parsed.kind !== "key") {
    throw new NamedKeyError(
      "INVALID_KEY_TARGET",
      `a ${parsed.kind} resource cannot be an invocation target; an exact key is required`,
      { input: resource },
    );
  }
  return parsed;
}

/** `{type, targetNode, networkId, keyPath, action, bodyHash}` for key admin routes. */
export function buildKeyAdminFacts(input: {
  crypto: EncryptionCrypto;
  targetNode: string;
  keyResource: string;
  action: string;
  body: Json;
}): Record<string, unknown> {
  const key = requireKeyTarget(input.keyResource);
  return {
    type: KEY_ADMIN_FACT_TYPE,
    targetNode: input.targetNode,
    networkId: key.networkId,
    keyPath: key.path,
    action: input.action,
    bodyHash: canonicalHashHex(input.crypto.sha256, input.body),
  };
}

/** `{type, targetNode, networkId, keyPath}`; no body hash. */
export function buildKeyDescribeFacts(input: {
  targetNode: string;
  keyResource: string;
}): Record<string, unknown> {
  const key = requireKeyTarget(input.keyResource);
  return {
    type: KEY_DESCRIBE_FACT_TYPE,
    targetNode: input.targetNode,
    networkId: key.networkId,
    keyPath: key.path,
  };
}

const DESCRIBE_ABILITIES: Record<string, true> = {
  [DECRYPT_ACTION]: true,
  [KEY_CREATE_ABILITY]: true,
  [KEY_BLOCK_ABILITY]: true,
  [KEY_UNBLOCK_ABILITY]: true,
};

function invalidResponse(what: string): NamedKeyError {
  return new NamedKeyError("INVALID_RESPONSE", `node returned an invalid ${what}`);
}

function parsePublicDescriptor(
  raw: unknown,
  networkId: string,
  keyPath: string,
): PublicKeyDescriptor {
  const value = (typeof raw === "object" && raw !== null ? raw : {}) as Record<string, unknown>;
  if (
    typeof value.alg !== "string" ||
    typeof value.keyVersion !== "number" ||
    !Number.isInteger(value.keyVersion) ||
    typeof value.publicEncryptionKey !== "string" ||
    value.publicEncryptionKey.length === 0
  ) {
    throw invalidResponse("key descriptor");
  }
  if (value.networkId !== networkId || value.keyPath !== keyPath) {
    throw new NamedKeyError(
      "INVALID_RESPONSE",
      "node returned a descriptor for a different network or key",
    );
  }
  return {
    networkId,
    keyPath,
    alg: value.alg,
    keyVersion: value.keyVersion,
    publicEncryptionKey: value.publicEncryptionKey,
  };
}

function parseFullDescriptor(
  value: unknown,
  networkId: string,
  keyPath: string,
): KeyDescriptor {
  const base = parsePublicDescriptor(value, networkId, keyPath);
  const record = value as Record<string, unknown>;
  if (typeof record.state !== "string" || typeof record.kind !== "string") {
    throw invalidResponse("key descriptor (state/kind missing)");
  }
  return {
    ...base,
    state: record.state,
    kind: record.kind,
    ...(typeof record.createdAt === "string" ? { createdAt: record.createdAt } : {}),
    ...(typeof record.updatedAt === "string" ? { updatedAt: record.updatedAt } : {}),
  };
}

/** Success only for `state: "active"` AND the expected `kind`. */
function assertEnsuredDescriptor(descriptor: KeyDescriptor, expectedKind: string): KeyDescriptor {
  if (descriptor.state === "blocked") {
    throw new NamedKeyError("KEY_BLOCKED", `key ${safeEcho(descriptor.keyPath)} is blocked`, {
      rawState: descriptor.state,
    });
  }
  if (descriptor.state !== "active") {
    throw new NamedKeyError(
      "KEY_UNAVAILABLE",
      `key ${safeEcho(descriptor.keyPath)} is unavailable (state ${safeEcho(descriptor.state)})`,
      { rawState: descriptor.state },
    );
  }
  if (descriptor.kind !== expectedKind) {
    throw new NamedKeyError(
      "KEY_KIND_MISMATCH",
      `key ${safeEcho(descriptor.keyPath)} exists with kind ${safeEcho(descriptor.kind)}, not ${expectedKind}`,
      { kind: descriptor.kind },
    );
  }
  return descriptor;
}

/**
 * Seeded (deletable) keys: first segment `apps` or `secrets`, as the node's
 * `KeyKind::for_path`. Everything else is deterministic.
 */
function isSeededKeyPath(path: string): boolean {
  return /^(?:apps|secrets)(?:\/|$)/.test(path);
}

const REQUIRED_ENVELOPE_STRINGS = [
  "alg",
  "encryptedSymmetricKey",
  "encryptedSymmetricKeyHash",
  "ciphertext",
] as const;

interface DescriptorCacheEntry {
  networkId: string;
  keyPath: string;
  /** Came from `ensureKey`: authenticated, active and the expected kind. */
  ensured: boolean;
  promise: Promise<PublicKeyDescriptor>;
  /** Set once the fetch resolves. */
  value?: PublicKeyDescriptor;
  /** Absent while in flight. */
  expiresAt?: number;
}

export class NamedKeyClient {
  /** One `/info` read per destination (origin and expected DID): the node DID once the feature is confirmed. */
  private readonly nodeInfo = new Map<string, Promise<string>>();
  /**
   * Memory-only public-key descriptors used by `encrypt`, keyed by node
   * origin, node DID, network, key path and whether `ensureKey` produced it.
   * Concurrent misses share one fetch.
   */
  private readonly descriptors = new Map<string, DescriptorCacheEntry>();

  constructor(private readonly config: NamedKeyClientConfig) {}

  private networkFor(options?: KeyCallOptions): string {
    return options?.networkId ?? this.config.defaultNetworkId();
  }

  private keyUrn(networkId: string, path: string): string {
    try {
      return formatKeyResource(networkId, path);
    } catch (error) {
      throw new NamedKeyError(
        "INVALID_KEY_TARGET",
        safeEcho(error instanceof Error ? error.message : error),
        { cause: error, input: `${networkId}/${path}` },
      );
    }
  }

  /**
   * Resolve the network's node and require the named-keys feature there,
   * returning its origin and DID. The first call per destination reads
   * `/info`; a positive answer is cached for that destination, so later calls
   * make no `/info` request. A node without the feature is NOT cached: the
   * typed `NAMED_KEYS_UNSUPPORTED` error is thrown and the next call re-reads
   * (so a retry sees an upgraded node). No key request is made before the
   * gate passes.
   */
  private async requireNode(networkId: string): Promise<{ url: string; nodeDid: string }> {
    const route = this.config.resolveNode === undefined ? undefined : await this.config.resolveNode(networkId);
    const url = route?.url ?? this.config.host;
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
    return { url, nodeDid: await pending };
  }

  /** Clear the cached `/info` answers and key descriptors; the next call reads them again. */
  refreshNodeInfo(): void {
    this.nodeInfo.clear();
    this.descriptors.clear();
  }

  /**
   * Drop every cached public-key descriptor (for example on sign-out). The
   * next `encrypt` without a pinned descriptor reads the key from the node.
   */
  clearDescriptorCache(): void {
    this.descriptors.clear();
  }

  /** Drop cached descriptors for one key, or for every key in a network when `keyPath` is omitted. */
  private invalidateDescriptors(networkId: string, keyPath?: string): void {
    for (const [cacheKey, entry] of this.descriptors) {
      if (entry.networkId === networkId && (keyPath === undefined || entry.keyPath === keyPath)) {
        this.descriptors.delete(cacheKey);
      }
    }
  }

  /** Invalidate after a failed key operation. Network-level failures drop the whole network. */
  private invalidateAfterError(networkId: string, keyPath: string | undefined, error: unknown): void {
    const code = error instanceof NamedKeyError ? error.code : undefined;
    const networkWide = keyPath === undefined || code === "NETWORK_NOT_FOUND" || code === "NETWORK_NOT_ACTIVE";
    this.invalidateDescriptors(networkId, networkWide ? undefined : keyPath);
  }

  private descriptorTtl(): number {
    const ttl = this.config.descriptorCacheTtlMs ?? DEFAULT_DESCRIPTOR_CACHE_TTL_MS;
    return Number.isFinite(ttl) && ttl > 0 ? ttl : 0;
  }

  private now(): number {
    return (this.config.now ?? Date.now)();
  }

  /**
   * The descriptor `encrypt` seals to when no descriptor is pinned. Served
   * from memory while fresh; an `ensureKey` request is satisfied only by an
   * entry `ensureKey` produced, while a plain request accepts either.
   */
  private async encryptDescriptor(
    path: string,
    options: KeyEncryptOptions | undefined,
  ): Promise<PublicKeyDescriptor> {
    const ensure = options?.ensureKey === true;
    const load = (): Promise<PublicKeyDescriptor> =>
      ensure
        ? this.ensureKey(path, options)
        : isSeededKeyPath(path)
          ? this.describePublic(path, options)
          : this.getPublicKey(path, options);
    const ttl = this.descriptorTtl();
    if (ttl === 0) return load();

    const networkId = this.networkFor(options);
    this.keyUrn(networkId, path);
    const node = await this.requireNode(networkId);
    const base = `${node.url} ${node.nodeDid} ${networkId} ${path}`;
    const now = this.now();
    const lookups = ensure ? [`${base} ensured`] : [`${base} ensured`, `${base} public`];
    for (const cacheKey of lookups) {
      const entry = this.descriptors.get(cacheKey);
      if (entry === undefined) continue;
      // A plain read never joins an in-flight `ensureKey`, whose stricter checks could fail it.
      if (!ensure && entry.ensured && entry.value === undefined) continue;
      if (entry.expiresAt !== undefined && entry.expiresAt <= now) {
        this.descriptors.delete(cacheKey);
        continue;
      }
      return entry.promise;
    }

    const cacheKey = `${base} ${ensure ? "ensured" : "public"}`;
    const promise = load();
    const entry: DescriptorCacheEntry = { networkId, keyPath: path, ensured: ensure, promise };
    this.descriptors.set(cacheKey, entry);
    promise.then(
      (value) => {
        entry.value = value;
        entry.expiresAt = this.now() + ttl;
      },
      () => {
        if (this.descriptors.get(cacheKey) === entry) this.descriptors.delete(cacheKey);
      },
    );
    return promise;
  }

  private async readNodeInfo(url: string, expectedDid: string | undefined): Promise<string> {
    const response = await this.config.fetch(`${url}/info`);
    if (!response.ok) {
      throw mapNodeKeyError(response.status, await safeText(response), "failed to read node info");
    }
    const info = (await response.json()) as { nodeId?: unknown; features?: unknown };
    if (!nodeSupportsNamedKeys(info)) {
      throw new NamedKeyError(
        "NAMED_KEYS_UNSUPPORTED",
        "this node does not support named encryption keys",
      );
    }
    if (typeof info.nodeId !== "string" || info.nodeId.length === 0) {
      throw invalidResponse("/info response (nodeId missing)");
    }
    if (expectedDid !== undefined && info.nodeId !== expectedDid) {
      throw new NamedKeyError("NODE_IDENTITY_MISMATCH", "the node's /info identity does not match its verified identity");
    }
    return info.nodeId;
  }

  private keysUrl(origin: string, networkId: string, path: string): string {
    // The network id is validated by `keyUrn` (strict grammar) before any URL is
    // built; every character it can hold (`A-Za-z0-9._:-`) is an RFC 3986 pchar
    // and the node refuses `%`, so it goes into the path raw. keyPath segments
    // are raw too: the grammar excludes `%`.
    return `${origin}/encryption/networks/${networkId}/keys/${path}`;
  }

  /** Public GET: the key's public key. Derive-only (no 404) for a deterministic key; a seeded key answers 404. */
  async getPublicKey(path: string, options?: KeyCallOptions): Promise<PublicKeyDescriptor> {
    const networkId = this.networkFor(options);
    this.keyUrn(networkId, path);
    const node = await this.requireNode(networkId);
    const response = await this.config.fetch(this.keysUrl(node.url, networkId, path), { method: "GET" });
    if (!response.ok) {
      throw mapNodeKeyError(response.status, await safeText(response), "failed to read key");
    }
    return parsePublicDescriptor(await response.json(), networkId, path);
  }

  /**
   * Authenticated GET: the full descriptor, or `null` on `key_not_found`.
   * `ability` is the one capability the invocation carries (default decrypt).
   */
  async describeKey(
    path: string,
    options?: KeyCallOptions & { ability?: string },
  ): Promise<KeyDescriptor | null> {
    const networkId = this.networkFor(options);
    const body = await this.describeBody(path, options);
    return body === null ? null : parseFullDescriptor(body, networkId, path);
  }

  /** Public fields of an authenticated describe (decrypt ability); `key_not_found` throws. */
  private async describePublic(path: string, options?: KeyCallOptions): Promise<PublicKeyDescriptor> {
    const networkId = this.networkFor(options);
    const body = await this.describeBody(path, options);
    if (body === null) {
      throw new NamedKeyError("KEY_NOT_FOUND", `key ${safeEcho(path)} does not exist`, { status: 404 });
    }
    return parsePublicDescriptor(body, networkId, path);
  }

  /** The authenticated GET response body, or `null` on `key_not_found`. */
  private async describeBody(
    path: string,
    options?: KeyCallOptions & { ability?: string },
  ): Promise<unknown> {
    const networkId = this.networkFor(options);
    const keyResource = this.keyUrn(networkId, path);
    const ability = options?.ability ?? DECRYPT_ACTION;
    if (DESCRIBE_ABILITIES[ability] !== true) {
      throw new NamedKeyError("INVALID_KEY_TARGET", `${safeEcho(ability)} cannot describe a key`, { input: ability });
    }
    const { url, nodeDid: targetNode } = await this.requireNode(networkId);
    const signed = await this.config.signInvocation({
      targetNode,
      resource: keyResource,
      action: ability,
      facts: buildKeyDescribeFacts({ targetNode, keyResource }),
    });
    const response = await this.config.fetch(this.keysUrl(url, networkId, path), {
      method: "GET",
      headers: { Authorization: signed.authorization },
    });
    if (response.status === 404) {
      const error = mapNodeKeyError(404, await safeText(response), "failed to describe key");
      if (error.code === "KEY_NOT_FOUND") return null;
      throw error;
    }
    if (!response.ok) {
      throw mapNodeKeyError(response.status, await safeText(response), "failed to describe key");
    }
    return response.json();
  }

  private async admin(
    route: "keys" | "key-actions/block" | "key-actions/unblock",
    action: string,
    path: string,
    options?: KeyCallOptions,
    invalidate = true,
  ): Promise<KeyDescriptor> {
    const networkId = this.networkFor(options);
    const keyResource = this.keyUrn(networkId, path);
    if (!invalidate) return this.adminRequest(route, action, path, networkId, keyResource);
    // Any change to the key's state voids what this client remembers about it,
    // both now and once the change lands.
    this.invalidateDescriptors(networkId, path);
    try {
      return await this.adminRequest(route, action, path, networkId, keyResource);
    } finally {
      this.invalidateDescriptors(networkId, path);
    }
  }

  private async adminRequest(
    route: "keys" | "key-actions/block" | "key-actions/unblock",
    action: string,
    path: string,
    networkId: string,
    keyResource: string,
  ): Promise<KeyDescriptor> {
    const body: Json =
      route === "keys" ? { keyPath: path, deletable: isSeededKeyPath(path) } : { keyPath: path };
    const { url, nodeDid: targetNode } = await this.requireNode(networkId);
    const signed = await this.config.signInvocation({
      targetNode,
      resource: keyResource,
      action,
      facts: buildKeyAdminFacts({
        crypto: this.config.crypto,
        targetNode,
        keyResource,
        action,
        body,
      }),
    });
    const response = await this.config.fetch(
      `${url}/encryption/networks/${networkId}/${route}`,
      {
        method: "POST",
        headers: {
          Authorization: signed.authorization,
          "Content-Type": "application/json",
        },
        body: canonicalize(body),
      },
    );
    if (!response.ok) {
      throw mapNodeKeyError(response.status, await safeText(response), `failed to ${action}`);
    }
    return parseFullDescriptor(unwrapDescriptor(await response.json()), networkId, path);
  }

  /** `key.create`: `deletable` is `true` exactly for a seeded path, else a deterministic key. */
  createKey(path: string, options?: KeyCallOptions): Promise<KeyDescriptor> {
    return this.admin("keys", KEY_CREATE_ABILITY, path, options);
  }

  blockKey(path: string, options?: KeyCallOptions): Promise<KeyDescriptor> {
    return this.admin("key-actions/block", KEY_BLOCK_ABILITY, path, options);
  }

  unblockKey(path: string, options?: KeyCallOptions): Promise<KeyDescriptor> {
    return this.admin("key-actions/unblock", KEY_UNBLOCK_ABILITY, path, options);
  }

  /**
   * Make sure a key exists and is usable: authenticated GET; on
   * `key_not_found` create it; on 409 `key_exists` read it again. Succeeds only
   * for `state: "active"` and the kind the path implies: `deletable` under
   * a seeded path (`apps/`, `secrets/`), `deterministic` elsewhere.
   */
  async ensureKey(path: string, options?: KeyCallOptions): Promise<KeyDescriptor> {
    const describe = () =>
      this.describeKey(path, { ...options, ability: KEY_CREATE_ABILITY });
    let descriptor = await describe();
    if (descriptor === null) {
      try {
        // Creating a missing key changes no public key this client could have
        // cached, and must not drop the in-flight `encrypt` entry this call fills.
        descriptor = await this.admin("keys", KEY_CREATE_ABILITY, path, options, false);
      } catch (error) {
        if (!(error instanceof NamedKeyError) || error.code !== "KEY_EXISTS") throw error;
        descriptor = await describe();
        if (descriptor === null) {
          throw new NamedKeyError(
            "KEY_NOT_FOUND",
            `key ${safeEcho(path)} reported as existing but could not be read back`,
          );
        }
      }
    }
    return assertEnsuredDescriptor(descriptor, isSeededKeyPath(path) ? "deletable" : "deterministic");
  }

  /** Encrypt to a named key: envelope v2, symmetric key wrapped to the key's public key. */
  async encrypt(
    path: string,
    plaintext: Uint8Array,
    options?: KeyEncryptOptions,
  ): Promise<NamedKeyEnvelope> {
    let descriptor: PublicKeyDescriptor;
    const pinned = options?.descriptor;
    if (pinned !== undefined) {
      if (options?.ensureKey === true) {
        throw new NamedKeyError("INVALID_KEY_TARGET", "a pinned descriptor cannot be combined with ensureKey");
      }
      const networkId = this.networkFor(options);
      this.keyUrn(networkId, path);
      const seeded = isSeededKeyPath(path);
      descriptor = seeded || (typeof pinned === "object" && pinned !== null && ("state" in pinned || "kind" in pinned))
        ? assertEnsuredDescriptor(parseFullDescriptor(pinned, networkId, path), seeded ? "deletable" : "deterministic")
        : parsePublicDescriptor(pinned, networkId, path);
      const key = descriptor.publicEncryptionKey;
      // Standard base64 of 32 bytes: one pad and two zero padding bits.
      if (!descriptor.alg || !Number.isSafeInteger(descriptor.keyVersion) || descriptor.keyVersion < 1 ||
          key.length !== 44 || !/^[A-Za-z0-9+/]{42}[AEIMQUYcgkosw048]=$/.test(key)) {
        throw new NamedKeyError("INVALID_RESPONSE", "invalid pinned key descriptor");
      }
    } else {
      // Seeded public keys need authenticated describe rather than a public GET.
      // Served from the in-memory descriptor cache while fresh.
      descriptor = await this.encryptDescriptor(path, options);
    }
    const { crypto } = this.config;
    const keyWrapV2 = options?.keyWrapV2 ?? this.config.keyWrapV2 ?? false;
    let ciphertext: Uint8Array;
    let wrapped: Uint8Array;
    try {
      const symmetricKey = crypto.randomBytes(32);
      ciphertext = crypto.authEncrypt(symmetricKey, plaintext, options?.aad);
      const publicKey = base64Decode(descriptor.publicEncryptionKey);
      wrapped = keyWrapV2
        ? sealKeyV2(publicKey, symmetricKey, {
          purpose: "network-key", networkId: descriptor.networkId, keyPath: descriptor.keyPath,
          keyVersion: descriptor.keyVersion, metadata: options?.metadata ?? {},
        })
        : crypto.sealToNetworkKey(publicKey, symmetricKey);
    } catch (error) {
      if (pinned === undefined) this.invalidateDescriptors(descriptor.networkId, descriptor.keyPath);
      throw error;
    }
    const encryptedSymmetricKey = base64Encode(wrapped);
    return {
      v: NAMED_KEY_ENVELOPE_VERSION,
      networkId: descriptor.networkId,
      keyPath: descriptor.keyPath,
      alg: keyWrapV2 ? KEY_WRAP_V2_ALG : DEFAULT_ENCRYPTION_ALG,
      keyVersion: descriptor.keyVersion,
      encryptedSymmetricKey,
      encryptedSymmetricKeyHash: canonicalHashHex(crypto.sha256, encryptedSymmetricKey),
      ciphertext: base64Encode(ciphertext),
      ...(options?.aad !== undefined ? { aad: base64Encode(options.aad) } : {}),
      ...(options?.metadata !== undefined ? { metadata: options.metadata } : {}),
    };
  }

  /**
   * Decrypt one envelope. v1 (no `keyPath`) uses the root-key path exactly as
   * before; v2 uses one decrypt capability on the exact key via `/invoke`.
   */
  async decrypt(envelope: InlineEncryptedEnvelope | NamedKeyEnvelope): Promise<Uint8Array> {
    const candidate = (typeof envelope === "object" && envelope !== null ? envelope : {}) as unknown as Record<string, unknown>;
    if (candidate.v === 1 && candidate.keyPath === undefined) {
      try {
        return await this.decryptRoot(candidate as unknown as InlineEncryptedEnvelope);
      } catch (error) {
        if (typeof candidate.networkId === "string") this.invalidateDescriptors(candidate.networkId);
        throw error;
      }
    }
    if (candidate.v === NAMED_KEY_ENVELOPE_VERSION && typeof candidate.keyPath === "string") {
      const validated = this.validateKeyEnvelope(candidate);
      this.invalidateOlderKeyVersions(validated);
      try {
        return await this.decryptKey(validated);
      } catch (error) {
        this.invalidateAfterError(validated.networkId, validated.keyPath, error);
        throw error;
      }
    }
    throw new NamedKeyError(
      "INVALID_ENVELOPE",
      "envelope must be v1 without keyPath or v2 with keyPath",
    );
  }

  /** An envelope sealed under a newer key version than a cached descriptor means the key rotated. */
  private invalidateOlderKeyVersions(envelope: NamedKeyEnvelope): void {
    for (const entry of this.descriptors.values()) {
      if (
        entry.networkId === envelope.networkId &&
        entry.keyPath === envelope.keyPath &&
        entry.value !== undefined &&
        entry.value.keyVersion < envelope.keyVersion
      ) {
        this.invalidateDescriptors(envelope.networkId, envelope.keyPath);
        return;
      }
    }
  }

  /**
   * Decrypt a batch. Each envelope is its own invocation with its own single
   * capability, so v1 and v2 (or two different keys) are never combined.
   * Up to `options.concurrency` decrypts (default 8) run at once; result `i`
   * always belongs to envelope `i`, and one failure never stops the others.
   */
  async decryptMany(
    envelopes: ReadonlyArray<InlineEncryptedEnvelope | NamedKeyEnvelope>,
    options?: DecryptManyOptions,
  ): Promise<DecryptManyResult[]> {
    const requested = options?.concurrency ?? DEFAULT_DECRYPT_MANY_CONCURRENCY;
    const limit = Number.isNaN(requested) ? DEFAULT_DECRYPT_MANY_CONCURRENCY : Math.max(1, Math.floor(requested));
    const results = new Array<DecryptManyResult>(envelopes.length);
    let next = 0;
    const worker = async (): Promise<void> => {
      while (next < envelopes.length) {
        const index = next++;
        try {
          results[index] = { ok: true, data: await this.decrypt(envelopes[index]!) };
        } catch (error) {
          results[index] = {
            ok: false,
            error:
              error instanceof NamedKeyError
                ? error
                : new NamedKeyError("DECRYPT_FAILED", "decrypt failed", { cause: error }),
          };
        }
      }
    };
    await Promise.all(Array.from({ length: Math.min(limit, envelopes.length) }, worker));
    return results;
  }

  private async decryptRoot(envelope: InlineEncryptedEnvelope): Promise<Uint8Array> {
    if (this.config.requireKeyWrapV2) {
      try {
        validateEnvelopeKeyWrap(envelope, true);
      } catch (error) {
        throw new NamedKeyError("INVALID_ENVELOPE", "Envelope key wrap context is invalid", { cause: error });
      }
    }
    if (this.config.decryptRoot === undefined) {
      throw new NamedKeyError("DECRYPT_FAILED", "no root-key decrypt path is configured");
    }
    const result = await this.config.decryptRoot(envelope);
    if (!result.ok) {
      throw new NamedKeyError("DECRYPT_FAILED", safeEcho(result.error.message), { cause: result.error });
    }
    return result.data;
  }

  private validateKeyEnvelope(e: Record<string, unknown>): NamedKeyEnvelope {
    for (const field of REQUIRED_ENVELOPE_STRINGS) {
      if (typeof e[field] !== "string" || (e[field] as string).length === 0) {
        throw new NamedKeyError("INVALID_ENVELOPE", `envelope.${field} must be a non-empty string`);
      }
    }
    if (typeof e.keyVersion !== "number" || !Number.isInteger(e.keyVersion)) {
      throw new NamedKeyError("INVALID_ENVELOPE", "envelope.keyVersion must be an integer");
    }
    if (typeof e.networkId !== "string") {
      throw new NamedKeyError("INVALID_ENVELOPE", "envelope.networkId must be a string");
    }
    try {
      parseNetworkId(e.networkId);
    } catch (error) {
      throw new NamedKeyError("INVALID_ENVELOPE", "envelope.networkId is malformed", { cause: error });
    }
    const expectedHash = canonicalHashHex(
      this.config.crypto.sha256,
      e.encryptedSymmetricKey as string,
    );
    if (expectedHash !== e.encryptedSymmetricKeyHash) {
      throw new NamedKeyError(
        "INVALID_ENVELOPE",
        "envelope.encryptedSymmetricKeyHash does not match encryptedSymmetricKey",
      );
    }
    try {
      validateEnvelopeKeyWrap(e as unknown as NamedKeyEnvelope, this.config.requireKeyWrapV2 ?? false);
    } catch (error) {
      throw new NamedKeyError("INVALID_ENVELOPE", "Envelope key wrap context is invalid", { cause: error });
    }
    return e as unknown as NamedKeyEnvelope;
  }

  private async decryptKey(envelope: NamedKeyEnvelope): Promise<Uint8Array> {
    const { crypto } = this.config;
    const keyResource = this.keyUrn(envelope.networkId, envelope.keyPath);
    const { url, nodeDid: targetNode } = await this.requireNode(envelope.networkId);

    const receiverKey = generateRandomReceiverKey({ crypto });
    const receiverPublicKey = base64Encode(receiverKey.publicKey);
    const receiverPublicKeyHash = canonicalHashHex(crypto.sha256, receiverPublicKey);
    const body: DecryptRequestBody & { keyPath: string } = {
      type: DECRYPT_FACT_TYPE,
      targetNode,
      networkId: envelope.networkId,
      keyPath: envelope.keyPath,
      alg: envelope.alg,
      keyVersion: envelope.keyVersion,
      encryptedSymmetricKey: envelope.encryptedSymmetricKey,
      encryptedSymmetricKeyHash: envelope.encryptedSymmetricKeyHash,
      receiverPublicKey,
      receiverPublicKeyHash,
    };
    const canonicalBody = canonicalize(body as unknown as Json);
    const facts: DecryptInvocationFact & { keyPath: string } = {
      type: DECRYPT_FACT_TYPE,
      targetNode,
      networkId: envelope.networkId,
      keyPath: envelope.keyPath,
      bodyHash: canonicalHashHex(crypto.sha256, body as unknown as Json),
      encryptedSymmetricKeyHash: envelope.encryptedSymmetricKeyHash,
      receiverPublicKeyHash,
      alg: envelope.alg,
      keyVersion: envelope.keyVersion,
    };
    const signed = await this.config.signInvocation({
      targetNode,
      resource: keyResource,
      action: DECRYPT_ACTION,
      facts: facts as unknown as Record<string, unknown>,
    });
    const response = await this.config.fetch(`${url}/invoke`, {
      method: "POST",
      headers: {
        Authorization: signed.authorization,
        "Content-Type": "application/json",
      },
      body: canonicalBody,
    });
    if (!response.ok) {
      throw mapNodeKeyError(response.status, await safeText(response), "failed to decrypt");
    }
    const verified = verifyDecryptResponse({
      crypto,
      request: body,
      facts,
      invocationCid: signed.invocationCid,
      requestBodyHash: facts.bodyHash,
      response: (await response.json()) as DecryptResponseBody,
    });
    if (!verified.ok) {
      throw new NamedKeyError("INVALID_RESPONSE", safeEcho(verified.error.message), { cause: verified.error });
    }
    const symmetricKey = openWrappedKey(crypto, receiverKey.privateKey, verified.data, {
      purpose: "receiver-key", networkId: body.networkId, keyPath: body.keyPath,
      keyVersion: body.keyVersion, metadata: {},
    });
    try {
      return crypto.authDecrypt(
        symmetricKey,
        base64Decode(envelope.ciphertext),
        envelope.aad !== undefined ? base64Decode(envelope.aad) : undefined,
      );
    } catch (error) {
      throw new NamedKeyError("DECRYPT_FAILED", "local decryption failed", { cause: error });
    }
  }
}

function unwrapDescriptor(body: unknown): unknown {
  const outer = (typeof body === "object" && body !== null ? body : {}) as { descriptor?: unknown };
  return typeof outer.descriptor === "object" && outer.descriptor !== null ? outer.descriptor : body;
}

async function safeText(response: Response): Promise<string> {
  try {
    return await response.text();
  } catch {
    return "";
  }
}

