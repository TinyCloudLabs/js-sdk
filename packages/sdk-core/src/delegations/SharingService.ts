import type { SharePlacement } from "../share-placement";
/**
 * SharingService - v2 sharing link service with embedded private keys.
 *
 * This service implements the v2 sharing specification, which embeds private keys
 * directly in sharing links. This allows recipients to exercise delegations
 * without requiring prior session setup.
 *
 * Key differences from v1 SharingLinks:
 * - Private keys are embedded in the link (not just tokens)
 * - Recipients can optionally sub-delegate to their own session key
 * - Pre-configured KV service returned for immediate use
 *
 * @packageDocumentation
 */

import type {
  IKVService,
  ServiceSession,
  InvokeFunction,
  FetchFunction,
  ResourceTransport,
  ResourceAccess,
} from "@tinycloud/sdk-services";
import { createResourceTransportInvocationFetch, routingFailure, wrapError } from "@tinycloud/sdk-services";
import type {
  Result,
  DelegationError,
  Delegation,
  KeyInfo,
  KeyProvider,
  GenerateShareParams,
  ShareLink,
  ShareLinkData,
  ShareSchema,
  JWK,
  IngestOptions,
  CreateDelegationParams,
  CreateDelegationWasmParams,
  CreateDelegationWasmResult,
} from "./types";
import { DelegationErrorCodes } from "./types";
import type { DelegationManager } from "./DelegationManager";
import type { ICapabilityKeyRegistry } from "../authorization/CapabilityKeyRegistry";
import { validateEncodedShareData } from "./SharingService.schema.js";
import { SERVICE_LONG_TO_SHORT, type PermissionEntry } from "../manifest";
import { principalDid } from "../identity";
import {
  actionContains,
  CaveatedDelegationUnsupportedError,
  recapCaveatsEqual,
} from "../capabilities";
import { bases } from "multiformats/basics";
import { ed25519 } from "@noble/curves/ed25519";
import { ShareRecipientClient } from "./ShareRecipientClient";
import type { ShareAccessV2, ShareRecipientClientOptions } from "./recipient-types";
import { delegationTouchesVault, spaceIdsEqual, verifiedDelegationRouting } from "./portable";
import { endToEndNodeHost } from "../tinycloud-node";
import { parseSignedSiweCacao } from "./cacao";

// ---------------------------------------------------------------------------
// Local helpers
// ---------------------------------------------------------------------------


/**
 * Infer the short-form service name (`"kv"`, `"sql"`, etc) that all of the
 * given full-URN action strings belong to.
 *
 * SharingService issues single-service delegations (KV-only, SQL-only, …) —
 * the multi-resource WASM `createDelegation` call requires the service
 * segment explicitly because it's keyed separately from the action list.
 * This helper extracts the namespace half (`"tinycloud.kv"`) from each URN,
 * maps it to the short form via {@link SERVICE_LONG_TO_SHORT}, and returns
 * `undefined` if the actions are not all from the same known service.
 *
 * Returning `undefined` is intentional: the caller must surface a clear
 * error rather than guessing.
 */
function inferShortServiceFromActionUrns(
  actions: readonly string[]
): string | undefined {
  let short: string | undefined;
  for (const action of actions) {
    const slash = action.indexOf("/");
    if (slash === -1) return undefined;
    const longService = action.slice(0, slash);
    const candidate = SERVICE_LONG_TO_SHORT[longService];
    if (candidate === undefined) return undefined;
    if (short === undefined) {
      short = candidate;
    } else if (short !== candidate) {
      return undefined;
    }
  }
  return short;
}

/**
 * A share link never carries a `tinycloud.delegation` action (TC-3286): whoever holds the link must not be able
 * to revoke, create, list or renew delegations with it. A holder's own revoke is a separate, explicit grant.
 */
const SHARE_DELEGATION_ACTION_MESSAGE = "A share link can't carry tinycloud.delegation actions";
function includesDelegationAction(actions: readonly string[]): boolean {
  return actions.some((action) => action.startsWith("tinycloud.delegation/"));
}

// =============================================================================
// Constants
// =============================================================================

/**
 * Default actions for read-only sharing links.
 */
const DEFAULT_READ_ACTIONS = ["tinycloud.kv/get", "tinycloud.kv/metadata"];

/**
 * Default expiry for share links — SHARE tier (see ../expiry.ts).
 */
import { EXPIRY } from "../expiry";
const DEFAULT_EXPIRY_MS = EXPIRY.SHARE_MS;

/**
 * Prefix for the base64 schema.
 */
const BASE64_PREFIX = "tc1:";

// =============================================================================
// Helper Functions
// =============================================================================

/**
 * Creates a DelegationError with the given parameters.
 */
function createError(
  code: string,
  message: string,
  cause?: Error,
  meta?: Record<string, unknown>
): DelegationError {
  return {
    code,
    message,
    service: "delegation",
    cause,
    meta,
  };
}

/**
 * Classify a failure thrown by the root-delegation signing callback.
 *
 * The callback drives a wallet / OpenKey signing surface. "The signer never
 * answered" and "the server said you may not do this" both used to collapse
 * into a single `PERMISSION_DENIED` with an authorization-flavoured message,
 * which is wrong for the user (retrying the signature would have worked) and
 * useless for whoever is debugging it.
 */
function rootDelegationSigningError(err: unknown): DelegationError {
  const cause = err instanceof Error ? err : undefined;
  const code =
    err && typeof err === "object" && "code" in err
      ? String((err as { code?: unknown }).code ?? "")
      : "";
  const name = err instanceof Error ? err.name : "";
  const message = err instanceof Error ? err.message : String(err ?? "");

  const aborted =
    code === DelegationErrorCodes.ABORTED ||
    name === "AbortError" ||
    /\bcancell?ed\b|\brejected\b|user denied/i.test(message);
  if (aborted) {
    return createError(
      DelegationErrorCodes.ABORTED,
      "The signature that authorizes this sharing link was cancelled. " +
        "Approve the signing prompt to finish creating the link.",
      cause,
    );
  }

  const timedOut =
    code === DelegationErrorCodes.TIMEOUT ||
    name === "TimeoutError" ||
    /timed out|timeout/i.test(message);
  if (timedOut) {
    return createError(
      DelegationErrorCodes.TIMEOUT,
      "Timed out waiting for the signature that authorizes this sharing link. " +
        "Creating a long-lived link re-opens the signing prompt after sign-in; " +
        "if you did not see one, check for a blocked popup or a hidden signing " +
        "frame, then try again.",
      cause,
    );
  }

  return createError(
    DelegationErrorCodes.PERMISSION_DENIED,
    "The active session ReCap does not authorize this sharing delegation.",
    cause,
  );
}

/**
 * Base64 encode for URLs (URL-safe base64).
 */
function base64UrlEncode(data: string): string {
  // Use btoa for browser, Buffer for Node.js
  let base64: string;
  if (typeof btoa !== "undefined") {
    base64 = btoa(unescape(encodeURIComponent(data)));
  } else if (typeof Buffer !== "undefined") {
    base64 = Buffer.from(data, "utf-8").toString("base64");
  } else {
    throw new Error("No base64 encoding available");
  }
  // Make URL-safe
  return base64.replace(/\+/g, "-").replace(/\//g, "_").replace(/=+$/, "");
}

/**
 * Base64 decode for URLs (URL-safe base64).
 */
function base64UrlDecode(encoded: string): string {
  // Restore standard base64
  let base64 = encoded.replace(/-/g, "+").replace(/_/g, "/");
  // Add padding if needed
  while (base64.length % 4) {
    base64 += "=";
  }
  // Decode
  if (typeof atob !== "undefined") {
    return decodeURIComponent(escape(atob(base64)));
  } else if (typeof Buffer !== "undefined") {
    return Buffer.from(base64, "base64").toString("utf-8");
  } else {
    throw new Error("No base64 decoding available");
  }
}

// =============================================================================
// Types
// =============================================================================

/**
 * One resource of a share: a full path and the actions granted on it. The node treats a KV path without a
 * trailing slash as covering its subkeys too (`a/b` covers `a/b/…`), so do not share a key that is also used as
 * a prefix of other data.
 */
export interface ShareResource {
  path: string;
  actions: string[];
}

/** A share token as its owner signed it: what `inspectShareToken` returns. */
export interface InspectedShareToken {
  /** The account that signed the share's root delegation. */
  owner: { address: string; chainId: number; spaceId: string };
  /** Every shared resource with its actions, exactly as the root grants them. */
  resources: ShareResource[];
  /** When the root delegation ends: anyone holding the token can claim it until then. */
  accessExpiresAt: Date;
  /** The root delegation's CID, checked against its signed bytes: one share has one, whichever link carries it. */
  rootCid: string;
}

/** Most resources one share may carry (the owner-delegation bound). */
export const MAX_SHARE_RESOURCES = 16;

/**
 * Data encoded in a sharing link.
 */
export interface EncodedShareData {
  /** Private key in JWK format (includes d parameter) */
  key: JWK;
  /** DID of the key */
  keyDid: string;
  /** The delegation granting access */
  delegation: Delegation;
  /** Resource path this link grants access to (the first resource when there are several) */
  path: string;
  /**
   * Every resource of a share that carries more than one, `path` first.
   * Absent on a single-resource share.
   */
  resources?: ShareResource[];
  /** TinyCloud host URL */
  host: string;
  /** Space ID */
  spaceId: string;
  /** Schema version */
  version: 1 | 2;
  placement?: SharePlacement;
}

/**
 * Options for receiving a sharing link.
 */
export interface ReceiveOptions {
  /**
   * Whether to automatically create a sub-delegation to the current session key.
   * Default: true
   */
  autoSubdelegate?: boolean;
  /**
   * Whether to use the current session key for operations (requires autoSubdelegate).
   * Default: true
   */
  useSessionKey?: boolean;
  /**
   * Ingestion options passed to CapabilityKeyRegistry.
   */
  ingestOptions?: IngestOptions;
}

/**
 * Result of receiving a sharing link.
 */
export interface ShareAccess {
  /** Transport verified for this received share, including private placement when present. */
  resourceTransport?: ResourceTransport;
  /** The delegation that was received/created */
  delegation: Delegation;
  /** Key info for the received key */
  key: KeyInfo;
  /** Pre-configured KV service for the shared path */
  kv: IKVService;
  /** The space ID */
  spaceId: string;
  /** The path prefix for this share (the first resource when there are several) */
  path: string;
  /** Every resource, `path` first, when the share carries more than one. */
  resources?: ShareResource[];
}

/**
 * Parameters for attenuating a received share to another principal.
 *
 * Omitted path/actions/expiry inherit the received share's exact values. Any
 * supplied value must be equal to or an attenuated subset of the parent.
 */
export interface DelegateReceivedShareParams {
  /** DID that may exercise the child delegation. */
  delegateDID: string;
  /** Equal to or below the shared path. Defaults to the shared path. */
  path?: string;
  /** Subset of the shared actions. Defaults to all shared actions. */
  actions?: string[];
  /** No later than the sharing-link expiry. Defaults to the parent expiry. */
  expiry?: Date;
  /** Optional node origin that further narrows the configured-host allowlist. */
  expectedHost?: string;
}

/**
 * A transport-ready child delegation with non-secret source lineage.
 *
 * `delegation.delegationHeader` is a live bearer credential. Treat it like a
 * secret: do not log it or persist it outside secure credential storage.
 * Only `source` is safe to retain as non-secret lineage metadata.
 */
export interface DelegatedShareAccess {
  delegation: Delegation & {
    delegationHeader: { Authorization: string };
    ownerAddress: string;
    chainId: number;
    host: string;
    resources: Array<{ service: string; space: string; path: string; actions: string[] }>;
    disableSubDelegation: boolean;
  };
  source: {
    parentCid: string;
    spaceId: string;
    path: string;
    host: string;
    expiresAt: Date;
  };
}

/**
 * Configuration for SharingService.
 */
export interface SharingServiceConfig {
  createPlacement?: (share: EncodedShareData) => Promise<SharePlacement>;
  receivedPlacementTransport?: (share: EncodedShareData) => Promise<ResourceTransport>;
  /**
   * Transport for a v1 share that routes by the owner's registry record and
   * uses the link's own host only when the owner has no record. Return
   * undefined for a host that is not a known node. Consulted only when the
   * share key signs the invocation.
   */
  receivedHostHintTransport?: (host: string) => ResourceTransport | undefined;
  /** TinyCloud host URLs */
  hosts: string[];
  /**
   * Active session for authentication.
   * Required for generate(), optional for receive().
   */
  session?: ServiceSession;
  /** Platform-specific invoke function */
  invoke: InvokeFunction;
  /** Optional custom fetch implementation */
  fetch?: FetchFunction;
  /** Resource-specific transport supplied by the owning platform graph. */
  resourceTransport?: ResourceTransport;
  /** Key provider for cryptographic operations */
  keyProvider: KeyProvider;
  /** Capability key registry for key/delegation management */
  registry: ICapabilityKeyRegistry;
  /** Factory for creating KV service instances */
  createKVService: (config: {
    hosts: string[];
    session: ServiceSession;
    invoke: InvokeFunction;
    fetch?: FetchFunction;
    pathPrefix?: string;
  }) => IKVService;
  /** Base URL for sharing links (e.g., "https://share.myapp.com") */
  baseUrl?: string;
  /**
   * Custom delegation creation function. Used when no WASM creation function is
   * available. This allows platforms to use their own
   * delegation creation logic (e.g., SIWE-based /delegate endpoint).
   */
  createDelegation?: (params: CreateDelegationParams) => Promise<Result<Delegation, DelegationError>>;
  /**
   * WASM function for client-side delegation creation.
   * When provided, this is preferred over server-side creation (createDelegation/delegationManager).
   * Creates UCAN delegations directly without requiring server roundtrip.
   */
  createDelegationWasm?: (params: CreateDelegationWasmParams) => CreateDelegationWasmResult;
  /** Compute a CID for serialized delegation bytes. Required for share attenuation. */
  computeCid?: (data: Uint8Array, codec: bigint) => string;
  /**
   * Path prefix for KV operations.
   * When set, paths passed to generate() are prefixed with this value.
   * This ensures the share path matches the session's authorized paths.
   */
  pathPrefix?: string;
  /**
   * Session expiry time.
   * When set, sharing link expiry is clamped to not exceed this value
   * unless onRootDelegationNeeded is provided and returns a new delegation.
   */
  sessionExpiry?: Date;
  /**
   * Callback to create a DIRECT delegation from the root (wallet) to a share key.
   * This bypasses the session delegation chain, allowing share links with
   * expiry longer than the current session.
   *
   * When provided and share expiry > session expiry:
   * 1. SharingService creates the ephemeral share key
   * 2. This callback is invoked with the share key DID
   * 3. The callback signs a direct PKH -> share key delegation with the wallet
   * 4. The returned delegation is used for the share link
   *
   * This is the CORRECT solution for long-lived share links because:
   * - It creates a fresh delegation chain: PKH -> share key
   * - Not constrained by session expiry (no sub-delegation from session key)
   *
   * @param params - Parameters for creating the root delegation
   * @returns The delegation from wallet to share key, or undefined to fall back to session extension
   */
  onRootDelegationNeeded?: (params: {
    /** DID of the share key to delegate to */
    onPrepared?: (delegation: Delegation) => Promise<void>;
    shareKeyDID: string;
    /** Space ID */
    spaceId: string;
    /** Path to grant access to (the first resource) */
    path: string;
    /** Actions to grant on `path` */
    actions: string[];
    /** Every resource to grant, `path` first. One entry for a single-resource share. */
    resources: ShareResource[];
    /** Requested expiry time */
    requestedExpiry: Date;
  }) => Promise<Delegation | undefined>;
  /** Reject operations after the host session/service graph has been retired. */
  assertActive?: () => void;
}

/**
 * Whether a session can issue a sharing delegation from its own authority:
 * `"ok"` (an uncaveated entry covers it), `"caveated"` (only caveated entries
 * cover it; their caveats cannot be carried into a child delegation) or
 * `"not-covered"` (no entry covers it, or it asks for a `tinycloud.delegation`
 * action, which no share link carries).
 */
export type ShareDelegationPreflight = "ok" | "caveated" | "not-covered";

/**
 * Interface for the SharingService.
 */
export interface ISharingService {
  /**
   * Generate a sharing link with an embedded private key.
   *
   * This creates a new session key, delegates to it, and encodes
   * the key and delegation into a shareable link.
   */
  generate(params: GenerateShareParams): Promise<Result<ShareLink, DelegationError>>;

  /**
   * Report, without side effects, whether the session's own authority can
   * issue the delegation {@link generate} would create for these parameters.
   * Does not consult `onRootDelegationNeeded`.
   */
  preflightGenerate(params: Pick<GenerateShareParams, "path" | "actions" | "expiry">): ShareDelegationPreflight;

  /**
   * Receive and activate a sharing link.
   *
   * Decodes the link, ingests the key into the registry, and optionally
   * creates a sub-delegation to the current session key.
   */
  receive(link: string, options?: ReceiveOptions): Promise<Result<ShareAccess, DelegationError>>;

  /** Receive a signed v2 envelope/link without changing the legacy tc1 API. */
  receiveV2(
    link: string,
    options?: Omit<ShareRecipientClientOptions, "trustedOrigins" | "fetch" | "invoke" | "createKVService">,
  ): Promise<ShareAccessV2>;

  /**
   * Consume a sharing link locally and create an attenuated child delegation.
   * The raw link and embedded private JWK are never returned. The returned
   * child delegation is itself a sensitive bearer credential.
   */
  delegateReceivedShare(
    link: string,
    params: DelegateReceivedShareParams
  ): Promise<Result<DelegatedShareAccess, DelegationError>>;

  /**
   * Encode sharing data into a link string.
   */
  encodeLink(data: EncodedShareData, schema?: ShareSchema): string;

  /**
   * Decode a link string into sharing data.
   */
  decodeLink(link: string): EncodedShareData;
}

// =============================================================================
// Implementation
// =============================================================================

/**
 * SharingService - v2 sharing link service with embedded private keys.
 *
 * @example
 * ```typescript
 * import { SharingService } from "@tinycloud/sdk-core/delegations";
 *
 * const sharing = new SharingService({
 *   hosts: ["https://node.tinycloud.xyz"],
 *   session,
 *   invoke,
 *   keyProvider,
 *   registry,
 *   createKVService,
 *   baseUrl: "https://share.myapp.com"
 * });
 *
 * // Generate a sharing link
 * const result = await sharing.generate({
 *   path: "/kv/documents/report.pdf",
 *   actions: ["tinycloud.kv/get"],
 *   expiry: new Date("2024-12-31")
 * });
 *
 * if (result.ok) {
 *   console.log("Share this URL:", result.data.url);
 * }
 *
 * // Receive a sharing link
 * const receiveResult = await sharing.receive(shareUrl);
 * if (receiveResult.ok) {
 *   // Use the pre-configured KV service
 *   const data = await receiveResult.data.kv.get("report.pdf");
 * }
 * ```
 */
export class SharingService implements ISharingService {
  private hosts: string[];
  private session?: ServiceSession;
  private invoke: InvokeFunction;
  private fetchFn: FetchFunction;
  private keyProvider: KeyProvider;
  private registry: ICapabilityKeyRegistry;
  private createKVService: SharingServiceConfig["createKVService"];
  private baseUrl: string;
  private createDelegationFn?: SharingServiceConfig["createDelegation"];
  private createDelegationWasmFn?: SharingServiceConfig["createDelegationWasm"];
  private computeCidFn?: SharingServiceConfig["computeCid"];
  private pathPrefix: string;
  private sessionExpiry?: Date;
  private onRootDelegationNeeded?: SharingServiceConfig["onRootDelegationNeeded"];
  private assertActiveFn?: SharingServiceConfig["assertActive"];
  private readonly resourceTransport?: ResourceTransport;
  private readonly createPlacement?: SharingServiceConfig["createPlacement"];
  private readonly receivedPlacementTransport?: SharingServiceConfig["receivedPlacementTransport"];
  private readonly receivedHostHintTransport?: SharingServiceConfig["receivedHostHintTransport"];

  /**
   * Creates a new SharingService instance.
   * Standalone explicit-host calls do not consult the registry.
   * Use Node/Web objects for registry routing; received-share paths require a resource transport.
   */
  constructor(config: SharingServiceConfig) {
    this.hosts = config.hosts;
    this.session = config.session;
    this.invoke = config.invoke;
    this.fetchFn = config.fetch ?? globalThis.fetch.bind(globalThis);
    this.keyProvider = config.keyProvider;
    this.registry = config.registry;
    this.createKVService = config.createKVService;
    this.baseUrl = (config.baseUrl ?? "").replace(/\/$/, ""); // Remove trailing slash
    this.createDelegationFn = config.createDelegation;
    this.createDelegationWasmFn = config.createDelegationWasm;
    this.computeCidFn = config.computeCid;
    this.pathPrefix = config.pathPrefix ?? "";
    this.sessionExpiry = config.sessionExpiry;
    this.onRootDelegationNeeded = config.onRootDelegationNeeded;
    this.assertActiveFn = config.assertActive;
    this.resourceTransport = config.resourceTransport;
    this.createPlacement = config.createPlacement;
    this.receivedPlacementTransport = config.receivedPlacementTransport;
    this.receivedHostHintTransport = config.receivedHostHintTransport;
  }

  /**
   * Gets the primary host URL.
   */
  private get host(): string {
    return this.hosts[0];
  }

  /**
   * Updates the session (e.g., after re-authentication).
   */
  public updateSession(session: ServiceSession): void {
    this.assertActiveFn?.();
    this.session = session;
  }

  /**
   * Updates the service configuration.
   * Used to add full capabilities (session, createDelegation, createDelegationWasm) after signIn.
   */
  public updateConfig(config: Partial<Pick<SharingServiceConfig, "session" | "createDelegation" | "createDelegationWasm" | "sessionExpiry" | "onRootDelegationNeeded" | "assertActive">>): void {
    this.assertActiveFn?.();
    if (config.session !== undefined) {
      this.session = config.session;
    }
    if (config.createDelegation !== undefined) {
      this.createDelegationFn = config.createDelegation;
    }
    if (config.createDelegationWasm !== undefined) {
      this.createDelegationWasmFn = config.createDelegationWasm;
    }
    if (config.sessionExpiry !== undefined) {
      this.sessionExpiry = config.sessionExpiry;
    }
    if (config.onRootDelegationNeeded !== undefined) {
      this.onRootDelegationNeeded = config.onRootDelegationNeeded;
    }
    if (config.assertActive !== undefined) {
      this.assertActiveFn = config.assertActive;
    }
  }

  /**
   * Generate a sharing link with an embedded private key.
   *
   * Flow:
   * 1. Spawn new session key (unique per share)
   * 2. Create delegation from current session to spawned key
   * 3. Package: { key (with private!), delegation, path, host }
   * 4. Encode based on schema (base64 for now)
   * 5. Return link string
   */
  async generate(params: GenerateShareParams): Promise<Result<ShareLink, DelegationError>> {
    const activeError = this.retiredGraphError();
    if (activeError) return { ok: false, error: activeError };

    // Require session for generating (not for receiving)
    if (!this.session) {
      return {
        ok: false,
        error: createError(
          DelegationErrorCodes.NOT_INITIALIZED,
          "Session required for generating sharing links. Call signIn() first."
        ),
      };
    }

    // Require delegation capability
    if (!this.createDelegationWasmFn && !this.createDelegationFn) {
      return {
        ok: false,
        error: createError(
          DelegationErrorCodes.NOT_INITIALIZED,
          "createDelegation or createDelegationWasm function required for generating sharing links."
        ),
      };
    }

    if (params.includePlacement && !this.createPlacement) {
      return { ok: false, error: createError(DelegationErrorCodes.PERMISSION_DENIED,
        "Share placement requires an explicit wallet owner signer") };
    }

    const resolvedResources = this.resolveShareResources(params);
    if (!resolvedResources.ok) return resolvedResources;
    const resources = resolvedResources.data;
    // The first resource is the share's `path`; a single-resource share behaves exactly as before.
    const { path: fullPath, actions } = resources[0];
    if (resources.length > 1 && params.includePlacement) {
      return { ok: false, error: createError(DelegationErrorCodes.INVALID_INPUT, "Share placement supports one resource") };
    }
    const requestedExpiry = params.expiry ?? new Date(Date.now() + DEFAULT_EXPIRY_MS);
    let expiry = requestedExpiry;

    const schema: ShareSchema = params.schema ?? "base64";

    // Only base64 schema is implemented in v1
    if (schema !== "base64") {
      return {
        ok: false,
        error: createError(
          DelegationErrorCodes.INVALID_INPUT,
          `Schema '${schema}' not implemented. Only 'base64' is supported.`
        ),
      };
    }

    // Step 1: Spawn a new session key unique to this share
    // We create this FIRST so we can pass its DID to onRootDelegationNeeded if needed
    let keyId: string;
    let keyDid: string;
    let keyJwk: JWK;

    try {
      const shareKeyName = `share:${Date.now()}:${Math.random().toString(36).substring(2, 10)}`;
      keyId = await this.keyProvider.createSessionKey(shareKeyName);
      const keyCreationActiveError = this.retiredGraphError();
      if (keyCreationActiveError) return { ok: false, error: keyCreationActiveError };
      keyDid = await this.keyProvider.getDID(keyId);
      const keyDidActiveError = this.retiredGraphError();
      if (keyDidActiveError) return { ok: false, error: keyDidActiveError };
      keyJwk = this.keyProvider.getJWK(keyId) as JWK;

      // Ensure the private key is included
      if (!keyJwk.d) {
        return {
          ok: false,
          error: createError(
            DelegationErrorCodes.CREATION_FAILED,
            "KeyProvider did not return private key (d parameter) in JWK"
          ),
        };
      }
    } catch (err) {
      return {
        ok: false,
        error: createError(
          DelegationErrorCodes.CREATION_FAILED,
          `Failed to generate session key for share: ${err instanceof Error ? err.message : String(err)}`,
          err instanceof Error ? err : undefined
        ),
      };
    }

    // Step 2: Check if any existing key can satisfy this delegation
    // Only prompt for root delegation if NO existing key in the registry can handle it
    let preparedPlacement: SharePlacement | undefined;
    const preparePlacement = async (parent: Delegation) => {
      if (!this.createPlacement) throw new Error("Share placement requires an explicit wallet owner signer");
      preparedPlacement = await this.createPlacement({ key: keyJwk, keyDid, delegation: parent, path: fullPath, host: this.host, spaceId: this.session!.spaceId, version: 1 });
      this.assertActiveFn?.();
    };
    let delegation: Delegation;
    // Strip fragment from DID URL to get plain DID for UCAN audience
    // getDID() returns "did:key:z6Mk...#z6Mk..." but audience needs "did:key:z6Mk..."
    const plainDID = keyDid.split('#')[0];

    // Helper to handle delegation result (returns early on error)
    const handleDelegationResult = (
      result: Awaited<ReturnType<typeof this.createSessionDelegation>>
    ): Delegation | { ok: false; error: DelegationError } => {
      if (result && typeof result === 'object' && 'ok' in result) {
        return result as { ok: false; error: DelegationError };
      }
      return result as Delegation;
    };

    // Check if any key in the registry can satisfy this delegation request
    // A key can satisfy the request if it has a delegation that:
    // 1. Covers the required path and actions
    // 2. Has sufficient expiry (delegation.expiry >= requestedExpiry)
    // 3. Allows sub-delegation
    const canSatisfyFromRegistry = resources.every((resource) => this.classifyDelegationAuthority(
      resource.path,
      resource.actions,
      requestedExpiry
    ) === "ok");

    if (canSatisfyFromRegistry) {
      // An existing key can satisfy this request - use session delegation (no prompt)
      const delegationResult = await this.createSessionDelegation(plainDID, resources, expiry, params.allowSubDelegation !== false, params.includePlacement === true);
      if ('ok' in delegationResult && !delegationResult.ok && routingFailure(delegationResult.error)) return delegationResult;
      const childDelegationActiveError = this.retiredGraphError();
      if (childDelegationActiveError) return { ok: false, error: childDelegationActiveError };
      const parsed = handleDelegationResult(delegationResult);
      if ('ok' in parsed && parsed.ok === false) {
        return parsed;
      }
      delegation = parsed as Delegation;
    } else if (this.onRootDelegationNeeded && (params.allowSubDelegation !== false || this.createDelegationWasmFn)) {
      // No existing key can satisfy the request - try root delegation.
      // A terminal share cannot rest on a wallet root alone: a signed login carries no UCAN facts, so the share key
      // could re-delegate it. The root then goes to a one-use intermediate key, which signs the share key a terminal
      // child and is never put in the link.
      const terminal = params.allowSubDelegation === false;
      try {
        let intermediate: { did: string; jwk: object } | undefined;
        if (terminal) {
          const id = await this.keyProvider.createSessionKey(`root:${keyId}`);
          intermediate = { did: await this.keyProvider.getDID(id), jwk: this.keyProvider.getJWK(id) };
        }
        const rootDelegation = await this.onRootDelegationNeeded({
          ...(params.includePlacement && !terminal ? { onPrepared: preparePlacement } : {}),
          shareKeyDID: intermediate ? intermediate.did.split("#")[0] : plainDID,
          spaceId: this.session.spaceId,
          path: fullPath,
          actions,
          resources: resources.map((resource) => ({ path: resource.path, actions: [...resource.actions] })),
          requestedExpiry,
        });
        const rootDelegationActiveError = this.retiredGraphError();
        if (rootDelegationActiveError) return { ok: false, error: rootDelegationActiveError };

        if (rootDelegation) {
          // A share of several resources must be backed, resource by resource, by the root the callback signed.
          if (resources.length > 1 && (await verifyShareRoot(rootDelegation, this.session.spaceId, intermediate?.did ?? keyDid, resources)) === null) {
            return {
              ok: false,
              error: createError(
                DelegationErrorCodes.PERMISSION_DENIED,
                "The signed root delegation does not grant every shared resource",
              ),
            };
          }
          if (intermediate) {
            const child = handleDelegationResult(await this.createSessionDelegation(plainDID, resources, requestedExpiry, false, params.includePlacement === true, {
              delegationHeader: { Authorization: rootDelegation.authHeader! },
              delegationCid: rootDelegation.cid,
              spaceId: this.session.spaceId,
              verificationMethod: intermediate.did,
              jwk: intermediate.jwk,
            }));
            if ('ok' in child && child.ok === false) return child;
            delegation = { ...(child as Delegation), parentCid: rootDelegation.cid };
            expiry = delegation.expiry;
          } else {
            delegation = rootDelegation;
            expiry = requestedExpiry;
          }
        } else {
          return {
            ok: false,
            error: createError(
              DelegationErrorCodes.PERMISSION_DENIED,
              "The active session ReCap does not authorize this sharing delegation.",
            ),
          };
        }
      } catch (err) {
        if (routingFailure(err)) return { ok: false, error: { ...wrapError("delegation", err), service: "delegation" } };
        // `onRootDelegationNeeded` re-opens the wallet/OpenKey signing surface
        // mid-compose, long after sign-in. An unanswered or cancelled signature
        // is a completely different problem from "you are not authorized", and
        // must not be reported as the same thing.
        return { ok: false, error: rootDelegationSigningError(err) };
      }
    } else {
      return {
        ok: false,
        error: createError(
          DelegationErrorCodes.PERMISSION_DENIED,
          "The active session ReCap does not authorize this sharing delegation.",
        ),
      };
    }

    const finalActiveError = this.retiredGraphError();
    if (finalActiveError) return { ok: false, error: finalActiveError };

    // Step 3: Package the share data
    const shareData: EncodedShareData = {
      key: keyJwk,
      keyDid,
      delegation,
      path: fullPath,
      ...(resources.length > 1 ? { resources } : {}),
      host: this.host,
      spaceId: this.session.spaceId,
      version: 1,
    };

    if (params.includePlacement) {
      if (!preparedPlacement) await preparePlacement(delegation);
      shareData.placement = preparedPlacement;
      this.assertActiveFn?.();
      shareData.version = 2;
    }
    // Step 4: Encode the link
    const encodedData = this.encodeLink(shareData, schema);

    // Step 5: Build the full URL
    const baseUrl = params.baseUrl ?? this.baseUrl;
    const url = baseUrl ? `${baseUrl}/share/${encodedData}` : encodedData;

    const shareLink: ShareLink = {
      token: encodedData,
      url,
      delegation,
      schema,
      expiresAt: expiry,
      description: params.description,
    };

    return { ok: true, data: shareLink };
  }

  /**
   * The share's resources as full paths with their actions: `path`/`actions`
   * as one resource, or `resources`. Several resources must have distinct
   * paths and actions of one known service each.
   * @internal
   */
  private resolveShareResources(params: GenerateShareParams): Result<ShareResource[], DelegationError> {
    const invalid = (message: string): Result<never, DelegationError> => ({
      ok: false,
      error: createError(DelegationErrorCodes.INVALID_INPUT, message),
    });
    const fullPath = (path: string) => this.pathPrefix
      ? `${this.pathPrefix}/${path}`.replace(/\/+/g, "/") // Normalize slashes
      : path;
    if (params.resources === undefined) {
      if (!params.path) return invalid("path is required");
      // Build full path with prefix (matches how KVService stores data)
      // If pathPrefix is "demo-app" and path is "hello", fullPath is "demo-app/hello"
      const actions = params.actions ?? DEFAULT_READ_ACTIONS;
      if (includesDelegationAction(actions)) return invalid(SHARE_DELEGATION_ACTION_MESSAGE);
      return { ok: true, data: [{ path: fullPath(params.path), actions }] };
    }
    if (params.path !== undefined || params.actions !== undefined) return invalid("Give either path and actions, or resources");
    if (params.resources.length === 0 || params.resources.length > MAX_SHARE_RESOURCES) {
      return invalid(`A share carries 1 to ${MAX_SHARE_RESOURCES} resources`);
    }
    const resources: ShareResource[] = [];
    for (const resource of params.resources) {
      if (!resource.path) return invalid("path is required");
      const actions = resource.actions ?? DEFAULT_READ_ACTIONS;
      if (includesDelegationAction(actions)) return invalid(SHARE_DELEGATION_ACTION_MESSAGE);
      const path = fullPath(resource.path);
      if (params.resources.length > 1) {
        if (canonicalCapabilityPath(path) === null || path.includes("*")) return invalid("Each shared resource needs a canonical path");
        if (actions.length === 0 || new Set(actions).size !== actions.length || inferShortServiceFromActionUrns(actions) === undefined) {
          return invalid("Each shared resource needs distinct actions of one known TinyCloud service");
        }
        if (resources.some((existing) => existing.path === path)) return invalid("Shared resources must have distinct paths");
      }
      resources.push({ path, actions: [...actions] });
    }
    return { ok: true, data: resources };
  }

  /**
   * Report, without side effects, whether this session's registry authority
   * can issue the child delegation {@link generate} would create for the same
   * `path`, `actions` and `expiry` (defaults and `pathPrefix` applied the
   * same way):
   *
   * - `"ok"`: an uncaveated entry covers it.
   * - `"caveated"`: only caveated entries cover it. SharingService cannot
   *   carry signed ReCap caveats into a child delegation.
   * - `"not-covered"`: no entry covers it, or there is no session.
   *
   * It does not consult `onRootDelegationNeeded`, so a signer-backed session
   * may still generate when this is not `"ok"`. A `tinycloud.delegation` action
   * is always `"not-covered"`: {@link generate} refuses it whatever the authority.
   */
  preflightGenerate(params: Pick<GenerateShareParams, "path" | "actions" | "expiry">): ShareDelegationPreflight {
    if (!this.session || !params.path || includesDelegationAction(params.actions ?? DEFAULT_READ_ACTIONS)) return "not-covered";
    const fullPath = this.pathPrefix
      ? `${this.pathPrefix}/${params.path}`.replace(/\/+/g, "/")
      : params.path;
    return this.classifyDelegationAuthority(
      fullPath,
      params.actions ?? DEFAULT_READ_ACTIONS,
      params.expiry ?? new Date(Date.now() + DEFAULT_EXPIRY_MS),
    );
  }

  /**
   * Classify the registry's authority for a child delegation. An entry
   * satisfies it when it is in the session space, valid, lasts at least until
   * `requestedExpiry`, allows sub-delegation, covers `path` (exact or parent)
   * and grants every action. Satisfying entries with caveats are unusable.
   * @internal
   */
  private classifyDelegationAuthority(
    path: string,
    actions: string[],
    requestedExpiry: Date
  ): ShareDelegationPreflight {
    let coveredOnlyByCaveated = false;
    for (const key of this.registry.getAllKeys()) {
      for (const delegation of this.registry.getDelegationsForKey(key.id)) {
        // A registry can contain capabilities for several spaces. A share
        // created by this service may only spend authority for its own
        // session space.
        if (delegation.spaceId === undefined || !spaceIdsEqual(delegation.spaceId, this.session?.spaceId ?? "")) {
          continue;
        }
        if (!this.registry.isDelegationValid(delegation)) continue;
        if (delegation.expiry < requestedExpiry) continue;
        if (delegation.allowSubDelegation === false) continue;
        if (!this.pathMatches(delegation.path || '', path)) continue;
        const delegationActions = delegation.actions || [];
        if (!actions.every((action) =>
          delegationActions.some((granted) => actionContains(granted, action))
        )) {
          continue;
        }
        // SharingService cannot reproduce arbitrary signed ReCap caveats when
        // issuing a child delegation.  Treat caveated authority as unusable
        // here rather than minting a broader child capability.
        if ((delegation.caveats?.length ?? 0) > 0) {
          coveredOnlyByCaveated = true;
          continue;
        }
        return "ok";
      }
    }
    return coveredOnlyByCaveated ? "caveated" : "not-covered";
  }

  private retiredGraphError(): DelegationError | undefined {
    try {
      this.assertActiveFn?.();
      return undefined;
    } catch (err) {
      return createError(
        DelegationErrorCodes.NOT_INITIALIZED,
        "The session service graph has been retired.",
        err instanceof Error ? err : undefined,
      );
    }
  }

  /**
   * Check if a delegation path matches/covers the requested path.
   * A delegation path covers the request if:
   * - It's an exact match
   * - It's a parent path (e.g., delegation for "" covers "foo/bar")
   * - It uses wildcards that match
   * @internal
   */
  private pathMatches(delegationPath: string, requestedPath: string): boolean {
    // Empty delegation path covers everything
    if (delegationPath === '' || delegationPath === '*') {
      return true;
    }

    // Exact match
    if (delegationPath === requestedPath) {
      return true;
    }

    // Check if delegation path is a parent of requested path
    const normalizedDelegation = delegationPath.replace(/\/$/, '');
    const normalizedRequest = requestedPath.replace(/\/$/, '');

    if (normalizedRequest.startsWith(normalizedDelegation + '/')) {
      return true;
    }

    return false;
  }

  /**
   * Create a delegation from the current session to a share key.
   * This is the fallback path when root delegation is not available.
   * @internal
   */
  private async createSessionDelegation(
    delegateDID: string,
    resources: ShareResource[],
    expiry: Date,
    allowSubDelegation: boolean,
    deferActivation = false,
    issuer: ServiceSession | undefined = this.session,
  ): Promise<Delegation | Result<never, DelegationError>> {
    const { path, actions } = resources[0];
    const activeError = this.retiredGraphError();
    if (activeError) return { ok: false, error: activeError };

    if (!issuer) {
      return {
        ok: false,
        error: createError(
          DelegationErrorCodes.NOT_INITIALIZED,
          "Session required for creating delegation"
        ),
      };
    }

    if (this.createDelegationWasmFn) {
      // Client-side delegation creation via WASM.
      //
      // The multi-resource WASM API takes an `abilities` map shaped
      // `Record<shortService, Record<path, actions[]>>`. Each resource's
      // short service is inferred from its action URNs (every action of
      // one resource shares the same service namespace by construction —
      // KV-only, SQL-only, etc).
      //
      // The result comes back with a `resources` array; the first share
      // resource's entry is mirrored back into the flat Delegation shape
      // that the rest of SharingService works with.
      try {
        const abilities: Record<string, Record<string, string[]>> = {};
        for (const resource of resources) {
          if (resource.actions.length === 0) {
            return {
              ok: false,
              error: createError(
                DelegationErrorCodes.VALIDATION_ERROR,
                "createDelegation requires at least one action"
              ),
            };
          }
          const shortService = inferShortServiceFromActionUrns(resource.actions);
          if (shortService === undefined) {
            return {
              ok: false,
              error: createError(
                DelegationErrorCodes.VALIDATION_ERROR,
                `createDelegation: cannot infer service from actions ${JSON.stringify(resource.actions)} — expected full URNs like "tinycloud.kv/get"`
              ),
            };
          }
          (abilities[shortService] ??= {})[resource.path] = [...resource.actions];
        }

        const wasmResult = this.createDelegationWasmFn({
          session: issuer,
          delegateDID,
          spaceId: issuer.spaceId,
          abilities,
          expirationSecs: Math.floor(expiry.getTime() / 1000),
          disableSubDelegation: !allowSubDelegation,
        });
        const childSigningActiveError = this.retiredGraphError();
        if (childSigningActiveError) return { ok: false, error: childSigningActiveError };

        if (!deferActivation) {
          // Register the delegation with the server
          const register = (fetchFn: FetchFunction, host: string) => fetchFn(`${host}/delegate`, {
            method: "POST",
            headers: { Authorization: wasmResult.delegation },
            redirect: "error",
          });
          const endToEnd = await delegationTouchesVault(wasmResult.delegation);
          const registerRes = this.resourceTransport
            ? await this.resourceTransport([{ resource: issuer.spaceId, access: "write" }], (target) => register(target.fetch, target.url), { endToEnd })
            : await register(this.fetchFn, endToEnd ? endToEndNodeHost(this.host) : this.host);
          const registrationActiveError = this.retiredGraphError();
          if (registrationActiveError) return { ok: false, error: registrationActiveError };

          if (!registerRes.ok) {
            const errorText = await registerRes.text();
            const registrationTextActiveError = this.retiredGraphError();
            if (registrationTextActiveError) return { ok: false, error: registrationTextActiveError };
            const message = `Failed to register delegation with server: ${registerRes.status} ${errorText}`;
            if (registerRes.status === 401 || registerRes.status === 403) {
              return {
                ok: false,
                error: createError(
                  DelegationErrorCodes.AUTH_UNAUTHORIZED,
                  message,
                  undefined,
                  { status: registerRes.status },
                ),
              };
            }
            return {
              ok: false,
              error: createError(
                DelegationErrorCodes.CREATION_FAILED,
                message,
              ),
            };
          }

        }

        // The first share resource is authoritative for the flat
        // Delegation shape. A missing entry would mean the Rust side
        // dropped our input — that's a protocol bug, not a runtime
        // condition to silently coerce.
        const primary = wasmResult.resources.find((resource) => resource.path === path) ?? wasmResult.resources[0];
        if (!primary) {
          return {
            ok: false,
            error: createError(
              DelegationErrorCodes.CREATION_FAILED,
              "createDelegation WASM returned empty resources array for a single-entry request"
            ),
          };
        }
        return {
          cid: wasmResult.cid,
          delegateDID: wasmResult.delegateDID,
          spaceId: issuer.spaceId,
          path: primary.path,
          actions: primary.actions,
          expiry: wasmResult.expiry,
          isRevoked: false,
          authHeader: wasmResult.delegation,
          allowSubDelegation,
          createdAt: new Date(),
        };
      } catch (err) {
        if (routingFailure(err)) return { ok: false, error: { ...wrapError("delegation", err), service: "delegation" } };
        return {
          ok: false,
          error: createError(
            DelegationErrorCodes.CREATION_FAILED,
            `Failed to create delegation via WASM: ${err instanceof Error ? err.message : String(err)}`,
            err instanceof Error ? err : undefined
          ),
        };
      }
    } else {
      // Server-side delegation creation (fallback): one path per call.
      if (resources.length > 1) {
        return {
          ok: false,
          error: createError(
            DelegationErrorCodes.NOT_INITIALIZED,
            "A share of several resources requires client-side delegation creation"
          ),
        };
      }
      const delegationParams: CreateDelegationParams = {
        delegateDID,
        path,
        actions,
        expiry,
        disableSubDelegation: !allowSubDelegation,
      };

      const delegationResult = await this.createDelegationFn!(delegationParams);
      if (!delegationResult.ok && routingFailure(delegationResult.error)) return delegationResult;
      const delegationCreationActiveError = this.retiredGraphError();
      if (delegationCreationActiveError) return { ok: false, error: delegationCreationActiveError };

      if (!delegationResult.ok) {
        return {
          ok: false,
          error: createError(
            DelegationErrorCodes.CREATION_FAILED,
            `Failed to create delegation for share: ${delegationResult.error.message}`,
            delegationResult.error.cause,
            delegationResult.error.meta
          ),
        };
      }

      return delegationResult.data;
    }
  }

  private async verifiedReceivedShareResource(shareData: EncodedShareData): Promise<{ resource: string; access: ResourceAccess }> {
    if (!shareData.delegation.authHeader
      || shareData.delegation.spaceId !== shareData.spaceId
      || principalDid(shareData.delegation.delegateDID) !== principalDid(shareData.keyDid)
      || !shareKeyMatchesDid(shareData.key, shareData.keyDid)) {
      throw new Error("Sharing-link metadata does not match its parent delegation");
    }
    const verified = await verifiedDelegationRouting(shareData.delegation.authHeader, shareData.delegation.cid);
    const resource = verified.resources.find(({ resource }) => spaceIdsEqual(resource, shareData.spaceId));
    if (!resource || verified.audienceDid !== principalDid(shareData.keyDid)) {
      throw new Error("Sharing-link metadata does not match its signed parent");
    }
    return resource;
  }

  /**
   * Receive and activate a sharing link.
   *
   * Flow:
   * 1. Decode link -> extract { key, delegation, path, host }
   * 2. Ingest key into CapabilityKeyRegistry
   * 3. If autoSubdelegate (default true) + useSessionKey:
   *    - Create sub-delegation from ingested key -> current session
   *    - Register sub-delegation capabilities
   * 4. Return ShareAccess with pre-configured KV service
   */
  async receive(
    link: string,
    options: ReceiveOptions = {}
  ): Promise<Result<ShareAccess, DelegationError>> {
    const activeError = this.retiredGraphError();
    if (activeError) return { ok: false, error: activeError };

    const {
      autoSubdelegate = true,
      useSessionKey = true,
      ingestOptions,
    } = options;

    // Step 1: Decode and validate the link
    const decodeResult = this.decodeLinkWithValidation(link);
    if (!decodeResult.ok) {
      return decodeResult;
    }
    const shareData = decodeResult.data;

    // Schema validation ensures key.d and delegation exist, but we need
    // to check business rules (expiry, revocation) separately

    // Check delegation expiry
    const delegationExpiry = new Date(shareData.delegation.expiry);
    if (delegationExpiry < new Date()) {
      return {
        ok: false,
        error: createError(
          DelegationErrorCodes.AUTH_EXPIRED,
          "Sharing link has expired"
        ),
      };
    }

    // Check delegation revocation
    if (shareData.delegation.isRevoked) {
      return {
        ok: false,
        error: createError(
          DelegationErrorCodes.REVOKED,
          "Sharing link has been revoked"
        ),
      };
    }
    let resourceTransport = this.resourceTransport;
    if (!resourceTransport) return {
      ok: false,
      error: createError(DelegationErrorCodes.NOT_INITIALIZED, "A resource transport is required for received shares"),
    };
    if (!autoSubdelegate || !useSessionKey || !this.session) {
      try {
        await this.verifiedReceivedShareResource(shareData);
      } catch {
        return { ok: false, error: createError(DelegationErrorCodes.INVALID_TOKEN, "Sharing-link metadata does not match its parent delegation") };
      }
    }

    if (shareData.version === 2) {
      if (!this.receivedPlacementTransport || !shareData.placement) throw new Error("Unsupported share placement envelope; update the receiver SDK");
      await this.verifiedReceivedShareResource(shareData);
      resourceTransport = await this.receivedPlacementTransport(shareData);
    } else if (!(autoSubdelegate && useSessionKey && this.session) && this.receivedHostHintTransport) {
      resourceTransport = this.receivedHostHintTransport(shareData.host) ?? resourceTransport;
    }

    // Step 2: Create KeyInfo and ingest into registry
    const keyInfo: KeyInfo = {
      id: `ingested:${shareData.keyDid}`,
      did: shareData.keyDid,
      type: "ingested",
      jwk: shareData.key,
      priority: 2, // Ingested keys have lowest priority
    };


    // The delegation and key to use for operations
    let activeDelegation = shareData.delegation;
    let activeKey = keyInfo;

    // Step 3: Auto-subdelegate if requested
    if (autoSubdelegate && useSessionKey && this.session) {
      const child = await this.delegateReceivedShare(link, {
        delegateDID: this.session.verificationMethod,
        expectedHost: shareData.host,
      });
      if (!child.ok) return child;
      activeDelegation = child.data.delegation;
      activeKey = {
        id: `session:${principalDid(this.session.verificationMethod)}`,
        did: this.session.verificationMethod,
        type: "session",
        priority: 0,
      };
    }
    this.registry.ingestKey(keyInfo, shareData.delegation, ingestOptions);

    // Step 4: Create pre-configured KV service for the shared path
    // Construct session from share data - no need for existing session
    const portableAuthorization = (activeDelegation as Delegation & {
      delegationHeader?: { Authorization?: string };
    }).delegationHeader?.Authorization;
    const authHeader = portableAuthorization ?? activeDelegation.authHeader!;
    const activeSession = activeKey.type === "session" && this.session
      ? this.session
      : undefined;
    const shareSession: ServiceSession = {
      delegationHeader: { Authorization: authHeader },
      delegationCid: activeDelegation.cid,
      spaceId: shareData.spaceId,
      verificationMethod: activeSession?.verificationMethod ?? shareData.keyDid,
      jwk: activeSession?.jwk ?? shareData.key,
    };

    const kvService = this.createKVService({
      hosts: [shareData.host],
      session: shareSession,
      invoke: this.invoke,
      fetch: createResourceTransportInvocationFetch(resourceTransport, shareSession),
      // A share of several resources has no one prefix: its KV takes full keys.
      ...(shareData.resources ? {} : { pathPrefix: shareData.path }),
    });

    const shareAccess: ShareAccess = {
      resourceTransport,
      delegation: activeDelegation,
      key: activeKey,
      kv: kvService,
      spaceId: shareData.spaceId,
      path: shareData.path,
      ...(shareData.resources ? { resources: shareData.resources.map((resource) => ({ path: resource.path, actions: [...resource.actions] })) } : {}),
    };

    return { ok: true, data: shareAccess };
  }

  async receiveV2(
    link: string,
    options: Omit<ShareRecipientClientOptions, "trustedOrigins" | "fetch" | "invoke" | "createKVService" | "resourceTransport"> = {},
  ): Promise<ShareAccessV2> {
    const client = new ShareRecipientClient({
      ...options,
      trustedOrigins: this.hosts,
      fetch: this.fetchFn,
      resourceTransport: this.resourceTransport,
      invoke: this.invoke,
      createKVService: this.createKVService,
    });
    return client.open(link);
  }

  /**
   * Create a constrained child delegation from a received sharing link.
   *
   * This is the safe handoff for a browser delegating shared input to an
   * agent or service: the bearer link is decoded and used only in this SDK
   * instance, while the recipient receives a child UCAN without the embedded
   * private key. The child UCAN is a sensitive bearer credential and must not
   * be logged or stored insecurely.
   */
  async delegateReceivedShare(
    link: string,
    params: DelegateReceivedShareParams
  ): Promise<Result<DelegatedShareAccess, DelegationError>> {
    const activeError = this.retiredGraphError();
    if (activeError) return { ok: false, error: activeError };

    const decoded = this.decodeLinkWithValidation(link);
    if (!decoded.ok) return decoded;
    const shareData = decoded.data;
    this.assertDelegationCaveatsPreservable(shareData.delegation);

    const parentExpiry = new Date(shareData.delegation.expiry);
    const now = new Date();
    if (parentExpiry <= now) {
      return {
        ok: false,
        error: createError(DelegationErrorCodes.AUTH_EXPIRED, "Sharing link has expired"),
      };
    }
    if (shareData.delegation.isRevoked) {
      return {
        ok: false,
        error: createError(DelegationErrorCodes.REVOKED, "Sharing link has been revoked"),
      };
    }
    if (shareData.delegation.allowSubDelegation === false) {
      return {
        ok: false,
        error: createError(
          DelegationErrorCodes.PERMISSION_DENIED,
          "Sharing link does not allow delegation"
        ),
      };
    }
    const delegateDID = principalDid(params.delegateDID?.trim() ?? "");
    if (!/^did:(?:key|pkh):[^\s]+$/.test(delegateDID)) {
      return {
        ok: false,
        error: createError(DelegationErrorCodes.INVALID_INPUT, "A valid delegateDID is required"),
      };
    }
    const trustedHost = trustedNodeOrigin(shareData.host, this.hosts, params.expectedHost);
    if (!trustedHost) {
      return {
        ok: false,
        error: createError(
          DelegationErrorCodes.PERMISSION_DENIED,
          "Sharing-link host is not a configured TinyCloud host"
        ),
      };
    }
    if (
      shareData.delegation.spaceId !== shareData.spaceId ||
      principalDid(shareData.delegation.delegateDID) !== principalDid(shareData.keyDid) ||
      !shareKeyMatchesDid(shareData.key, shareData.keyDid) ||
      !capabilityPathContains(shareData.delegation.path, shareData.path)
    ) {
      return {
        ok: false,
        error: createError(
          DelegationErrorCodes.INVALID_TOKEN,
          "Sharing-link metadata does not match its parent delegation"
        ),
      };
    }
    if (!shareData.delegation.authHeader) {
      return {
        ok: false,
        error: createError(
          DelegationErrorCodes.INVALID_TOKEN,
          "Sharing link is missing its signed parent delegation"
        ),
      };
    }
    if (!this.createDelegationWasmFn || !this.computeCidFn) {
      return {
        ok: false,
        error: createError(
          DelegationErrorCodes.NOT_INITIALIZED,
          "Client-side delegation and CID support are required"
        ),
      };
    }
    const resourceTransport = shareData.version === 2 && this.receivedPlacementTransport
      ? await this.receivedPlacementTransport(shareData) : this.resourceTransport;
    if (!resourceTransport) return {
      ok: false,
      error: createError(DelegationErrorCodes.NOT_INITIALIZED, "A resource transport is required for received shares"),
    };

    // The share's resources: the token's list, or its one `path` with the
    // parent delegation's actions. The child covers all of them unless
    // `params.path` narrows it to one.
    const shareResources: ShareResource[] = shareData.resources
      ?? [{ path: shareData.path, actions: [...shareData.delegation.actions] }];
    const requestedPath = params.path;
    const parents = requestedPath === undefined
      ? shareResources
      : shareResources.filter((resource) => capabilityPathContains(resource.path, requestedPath)).slice(0, 1);
    if (parents.length === 0) {
      return {
        ok: false,
        error: createError(
          DelegationErrorCodes.PERMISSION_DENIED,
          "Requested path exceeds the sharing-link capability"
        ),
      };
    }

    const childResources: Array<{ service: string; path: string; actions: string[] }> = [];
    for (const parent of parents) {
      const actions = params.actions ?? [...parent.actions];
      if (
        actions.length === 0 ||
        new Set(actions).size !== actions.length ||
        actions.includes("*") ||
        actions.some((action) => !parent.actions.some((parentAction) => actionContains(parentAction, action)))
      ) {
        return {
          ok: false,
          error: createError(
            DelegationErrorCodes.PERMISSION_DENIED,
            "Requested actions exceed the sharing-link capability"
          ),
        };
      }
      if (includesDelegationAction(actions)) {
        return {
          ok: false,
          error: createError(DelegationErrorCodes.INVALID_INPUT, SHARE_DELEGATION_ACTION_MESSAGE),
        };
      }
      const service = inferShortServiceFromActionUrns(actions);
      if (!service) {
        return {
          ok: false,
          error: createError(
            DelegationErrorCodes.INVALID_INPUT,
            "Sharing-link actions must belong to one known TinyCloud service"
          ),
        };
      }
      childResources.push({ service, path: requestedPath ?? parent.path, actions });
    }

    const expiry = params.expiry ?? parentExpiry;
    if (expiry <= now || expiry > parentExpiry) {
      return {
        ok: false,
        error: createError(
          DelegationErrorCodes.PERMISSION_DENIED,
          "Child delegation expiry must be active and no later than the sharing link"
        ),
      };
    }
    const abilities: Record<string, Record<string, string[]>> = {};
    for (const resource of childResources) (abilities[resource.service] ??= {})[resource.path] = resource.actions;

    const owner = ownerFromSpaceId(shareData.spaceId);
    if (!owner) {
      return {
        ok: false,
        error: createError(
          DelegationErrorCodes.INVALID_TOKEN,
          "Sharing link has an unsupported owner space"
        ),
      };
    }

    try {
      const parentResource = await this.verifiedReceivedShareResource(shareData);
      const parentSession: ServiceSession = {
        delegationHeader: { Authorization: shareData.delegation.authHeader },
        delegationCid: shareData.delegation.cid,
        spaceId: shareData.spaceId,
        verificationMethod: shareData.keyDid,
        jwk: shareData.key,
      };
      const result = this.createDelegationWasmFn({
        session: parentSession,
        delegateDID,
        spaceId: shareData.spaceId,
        abilities,
        expirationSecs: Math.floor(expiry.getTime() / 1000),
      });
      const childSigningActiveError = this.retiredGraphError();
      if (childSigningActiveError) return { ok: false, error: childSigningActiveError };
      const verifiedChild = verifySignedChild(result, {
        delegateDID,
        issuerDID: principalDid(shareData.keyDid),
        parentCid: shareData.delegation.cid,
        spaceId: shareData.spaceId,
        resources: childResources,
        expiresAt: expiry,
        parentExpiresAt: parentExpiry,
      }, this.computeCidFn);
      if (!verifiedChild) {
        return {
          ok: false,
          error: createError(
            DelegationErrorCodes.CREATION_FAILED,
            "Delegation signer returned a child outside the requested capability"
          ),
        };
      }

      const registrationInit = {
        method: "POST",
        headers: { Authorization: result.delegation },
        redirect: "error" as const,
      };
      let registeredHost: string | undefined;
      const registration = await resourceTransport([parentResource], async (target) => {
        const response = await target.fetch(`${target.url}/delegate`, registrationInit);
        if (response.ok) registeredHost ??= target.url;
        return response;
      }, { endToEnd: await delegationTouchesVault(result.delegation) });
      const registrationActiveError = this.retiredGraphError();
      if (registrationActiveError) return { ok: false, error: registrationActiveError };
      if (!registration.ok) {
        return { ok: false, error: childRegistrationRefusal(registration.status, await registration.text().catch(() => "")) };
      }

      const primary = verifiedChild.resources.find((resource) => resource.path === childResources[0].path)!;
      return {
        ok: true,
        data: {
          delegation: {
            cid: result.cid,
            delegateDID: verifiedChild.delegateDID,
            delegatorDID: shareData.keyDid.split("#")[0],
            spaceId: shareData.spaceId,
            path: primary.path,
            actions: primary.actions,
            expiry: verifiedChild.expiresAt,
            isRevoked: false,
            allowSubDelegation: false,
            parentCid: shareData.delegation.cid,
            createdAt: now,
            delegationHeader: { Authorization: result.delegation },
            ownerAddress: owner.address,
            chainId: owner.chainId,
            host: registeredHost!,
            resources: result.resources,
            disableSubDelegation: true,
          },
          source: {
            parentCid: shareData.delegation.cid,
            spaceId: shareData.spaceId,
            path: primary.path,
            host: registeredHost!,
            expiresAt: verifiedChild.expiresAt,
          },
        },
      };
    } catch (err) {
      if (routingFailure(err)) return { ok: false, error: { ...wrapError("delegation", err), service: "delegation" } };
      const retired = this.retiredGraphError();
      if (retired) return { ok: false, error: retired };
      return {
        ok: false,
        error: createError(
          DelegationErrorCodes.CREATION_FAILED,
          "Failed to create or register the child delegation"
        ),
      };
    }
  }

  /**
   * The child-delegation WASM boundary accepts action-only abilities. Reject
   * every constrained parent branch before that boundary can broaden it.
   */
  private assertDelegationCaveatsPreservable(delegation: Delegation): void {
    if (recapCaveatsEqual(delegation.caveats, undefined)) return;
    const service = delegation.actions[0]?.split("/", 1)[0] ?? "tinycloud.unknown";
    const entry: PermissionEntry = {
      service,
      space: delegation.spaceId,
      path: delegation.path,
      actions: [...delegation.actions],
      caveats: delegation.caveats ?? [],
    };
    throw new CaveatedDelegationUnsupportedError([entry]);
  }

  /**
   * Encode sharing data into a link string.
   *
   * @param data - The share data to encode
   * @param schema - The encoding schema (default: "base64")
   * @returns Encoded link string
   */
  encodeLink(data: EncodedShareData, schema: ShareSchema = "base64"): string {
    if (schema !== "base64") {
      throw new Error(`Schema '${schema}' not implemented. Only 'base64' is supported.`);
    }

    const jsonString = JSON.stringify(data);
    const encoded = base64UrlEncode(jsonString);
    return `${BASE64_PREFIX}${encoded}`;
  }

  /**
   * Decode a link string into sharing data.
   *
   * @param link - The encoded link string (may include URL prefix)
   * @returns Decoded share data
   * @throws Error if link format is invalid or data fails validation
   */
  decodeLink(link: string): EncodedShareData {
    const result = this.decodeLinkWithValidation(link);
    if (!result.ok) {
      throw new Error(result.error.message);
    }
    return result.data;
  }

  /** Decode and validate a link string into sharing data, as a Result (used by receive()). */
  private decodeLinkWithValidation(link: string): Result<EncodedShareData, DelegationError> {
    return decodeShareToken(link);
  }
}

/**
 * Create a new SharingService instance.
 */
export function createSharingService(config: SharingServiceConfig): ISharingService {
  return new SharingService(config);
}

/**
 * Decode and validate a link string (a `tc1:` token, or a URL carrying one) into sharing data.
 *
 * @param link - The encoded link string (may include URL prefix)
 * @returns Result with decoded share data or validation error
 */
function decodeShareToken(link: string): Result<EncodedShareData, DelegationError> {
  const invalidLink = (message = "Invalid sharing link data"): Result<EncodedShareData, DelegationError> => ({
    ok: false, error: { code: DelegationErrorCodes.INVALID_TOKEN, message, service: "delegation" },
  });
  // Extract the encoded data from the link
  let encoded = link;

  // Handle full URL format: https://share.example.com/share/tc1:...
  if (link.includes("/share/")) {
    const parts = link.split("/share/");
    encoded = parts[parts.length - 1];
  }

  // Handle query parameter format: ?share=tc1:...
  if (link.includes("?share=")) {
    try {
      const url = new URL(link);
      encoded = url.searchParams.get("share") ?? encoded;
    } catch {
      return invalidLink("Invalid URL format in sharing link");
    }
  }

  // Remove the schema prefix
  if (!encoded.startsWith(BASE64_PREFIX)) {
    return invalidLink(`Invalid sharing link format. Expected prefix '${BASE64_PREFIX}'`);
  }

  const base64Data = encoded.slice(BASE64_PREFIX.length);

  let jsonString: string;
  try {
    jsonString = base64UrlDecode(base64Data);
  } catch {
    return invalidLink();
  }

  let parsed: unknown;
  try {
    parsed = JSON.parse(jsonString);
  } catch {
    return invalidLink();
  }

  // Convert delegation expiry to Date before validation if it's a string
  // This is needed because JSON.parse doesn't restore Date objects
  if (
    parsed &&
    typeof parsed === "object" &&
    "delegation" in parsed &&
    parsed.delegation &&
    typeof parsed.delegation === "object" &&
    "expiry" in parsed.delegation &&
    typeof parsed.delegation.expiry === "string"
  ) {
    (parsed.delegation as { expiry: Date }).expiry = new Date(parsed.delegation.expiry);
  }

  if (parsed && typeof parsed === "object" && "version" in parsed && parsed.version !== 1 && parsed.version !== 2) {
    return invalidLink("Unsupported sharing envelope version; update the receiver SDK");
  }
  // Validate against schema
  const validationResult = validateEncodedShareData(parsed);
  if (!validationResult.ok) return invalidLink();
  const data = validationResult.data;
  // A share of several resources lists `path` first, with the root's flat actions,
  // and every other path once, in canonical form.
  if (data.resources) {
    const [first] = data.resources;
    const paths = new Set(data.resources.map((resource) => resource.path));
    if (
      first.path !== data.path ||
      !sortedEqual(first.actions, data.delegation.actions) ||
      paths.size !== data.resources.length ||
      data.resources.some((resource) => canonicalCapabilityPath(resource.path) === null || resource.path.includes("*"))
    ) return invalidLink("Sharing-link resources do not match its parent delegation");
  }

  return { ok: true, data };
}

/**
 * Check a share's root delegation against what the share claims: a wallet-signed SIWE CACAO (verified signature
 * and CID) by the owner of `spaceId`, to the share key, granting exactly `resources` with exactly their actions.
 * Returns the owner and the root's end, or `null`. A root signed by a session key (a compact UCAN) cannot be
 * tied to its owner without the session's own proof, so it is `null` too.
 */
async function verifyShareRoot(
  delegation: Delegation,
  spaceId: string,
  keyDid: string,
  resources: readonly ShareResource[],
): Promise<{ chainId: number; address: string; expiresAt: Date; notBefore: Date | null } | null> {
  const owner = ownerFromSpaceId(spaceId);
  const authorization = delegation.authHeader;
  if (!owner || !authorization || authorization.includes(".")) return null;
  let root: Awaited<ReturnType<typeof parseSignedSiweCacao>>;
  try {
    root = await parseSignedSiweCacao(authorization, delegation.cid);
  } catch {
    return null;
  }
  if (root.issuer.toLowerCase() !== `did:pkh:eip155:${owner.chainId}:${owner.address}`.toLowerCase()) return null;
  if (!samePrincipal(root.audience, keyDid)) return null;
  const expiresAt = root.expiresAt === undefined ? null : new Date(root.expiresAt);
  if (!expiresAt || Number.isNaN(expiresAt.getTime())) return null;
  const notBefore = root.notBefore === undefined ? null : new Date(root.notBefore);
  if (notBefore && Number.isNaN(notBefore.getTime())) return null;
  const entries = Object.entries(root.attenuation);
  if (entries.length !== resources.length) return null;
  const matched = new Set<ShareResource>();
  for (const [uri, abilities] of entries) {
    if (uri.length <= spaceId.length || !spaceIdsEqual(uri.slice(0, spaceId.length), spaceId)) return null;
    const wanted = resources.find((resource) => !matched.has(resource)
      && uri.slice(spaceId.length) === `/${inferShortServiceFromActionUrns(resource.actions)}/${resource.path}`);
    if (!wanted || !sortedEqual(Object.keys(abilities), wanted.actions)) return null;
    matched.add(wanted);
  }
  return { chainId: owner.chainId, address: owner.address, expiresAt, notBefore };
}

/** Whether two strings name the same principal: `false`, never a throw, when either is not a DID. */
function samePrincipal(a: string, b: string): boolean {
  try {
    return principalDid(a) === principalDid(b);
  } catch {
    return false;
  }
}

/**
 * Read a share token (a `tc1:` token, as a sharing link or a native share link carries it) and check it against
 * the owner's signature, offline: the root delegation must be signed by the wallet that owns the shared space,
 * to the token's share key, and grant exactly the token's resources. Use the result, not the token's own fields,
 * for anything shown to a person before they claim the share. The node still decides every claim and read.
 *
 * Refuses (`INVALID_TOKEN`) a malformed token, one whose root does not match, one whose root was signed by a
 * session key rather than the owner's wallet (it cannot be checked offline), one whose root is not valid yet, and
 * (`AUTH_EXPIRED`) an ended root.
 */
export async function inspectShareToken(
  token: string,
  options: { now?: Date } = {},
): Promise<Result<InspectedShareToken, DelegationError>> {
  const decoded = decodeShareToken(token);
  if (!decoded.ok) return decoded;
  const data = decoded.data;
  const invalid = (): Result<never, DelegationError> => ({
    ok: false,
    error: createError(DelegationErrorCodes.INVALID_TOKEN, "The share token is not backed by its owner's signature"),
  });
  if (!spaceIdsEqual(data.delegation.spaceId, data.spaceId)
    || !samePrincipal(data.delegation.delegateDID, data.keyDid)
    || !shareKeyMatchesDid(data.key, data.keyDid)) return invalid();
  const resources = data.resources ?? [{ path: data.path, actions: data.delegation.actions }];
  const root = await verifyShareRoot(data.delegation, data.spaceId, data.keyDid, resources);
  if (!root) return invalid();
  const now = options.now ?? new Date();
  if (root.notBefore && root.notBefore > now) {
    return { ok: false, error: createError(DelegationErrorCodes.INVALID_TOKEN, "The share is not valid yet") };
  }
  if (root.expiresAt <= now) {
    return { ok: false, error: createError(DelegationErrorCodes.AUTH_EXPIRED, "The share has expired") };
  }
  return {
    ok: true,
    data: {
      owner: { address: root.address, chainId: root.chainId, spaceId: data.spaceId },
      resources: resources.map((resource) => ({ path: resource.path, actions: [...resource.actions] })),
      accessExpiresAt: root.expiresAt,
      rootCid: data.delegation.cid,
    },
  };
}

/** The owner a space id names, read the way the node reads it: `tinycloud:pkh:eip155:<chain>:<address>:<name>`. */
function ownerFromSpaceId(spaceId: string): { chainId: number; address: string } | null {
  const match = spaceId.match(/^tinycloud:pkh:eip155:([1-9]\d*):(0x[0-9a-fA-F]{40}):([^:/?#]+)$/);
  if (!match) return null;
  const chainId = Number(match[1]);
  if (!Number.isSafeInteger(chainId)) return null;
  return { chainId, address: match[2] };
}

function parseTrustedNodeOrigin(value: string): string | null {
  try {
    const url = new URL(value);
    if (
      !["http:", "https:"].includes(url.protocol) ||
      url.username ||
      url.password ||
      (url.pathname !== "" && url.pathname !== "/") ||
      url.search ||
      url.hash
    ) return null;
    return url.origin.toLowerCase();
  } catch {
    return null;
  }
}

function trustedNodeOrigin(candidate: string, configured: string[], expected?: string): string | null {
  const origin = parseTrustedNodeOrigin(candidate);
  if (!origin) return null;
  const allowed = new Set(configured.map(parseTrustedNodeOrigin).filter((value): value is string => Boolean(value)));
  if (!allowed.has(origin)) return null;
  if (expected && parseTrustedNodeOrigin(expected) !== origin) return null;
  return origin;
}

function canonicalCapabilityPath(path: string): string | null {
  if (
    /[\u0000-\u001f\\]/.test(path) ||
    /%(?:2e|2f|5c)/i.test(path) ||
    path.includes("//")
  ) return null;
  const wildcardIndex = path.indexOf("*");
  if (wildcardIndex !== -1 && !path.endsWith("/*") && !path.endsWith("/**")) return null;
  if (path.slice(0, -3).includes("*") || (path.endsWith("/*") && path.slice(0, -2).includes("*"))) return null;
  const segments = path.split("/");
  if (segments.some((segment) => segment === "." || segment === "..")) return null;
  return path;
}

function capabilityPathContains(parent: string, child: string): boolean {
  const canonicalParent = canonicalCapabilityPath(parent);
  const canonicalChild = canonicalCapabilityPath(child);
  if (canonicalParent === null || canonicalChild === null) return false;
  if (canonicalParent === "" || canonicalParent === "/") return true;
  if (canonicalParent === canonicalChild) return true;
  if (canonicalParent.endsWith("/**")) {
    return canonicalChild.startsWith(canonicalParent.slice(0, -2));
  }
  if (canonicalParent.endsWith("/*")) {
    const prefix = canonicalParent.slice(0, -1);
    if (!canonicalChild.startsWith(prefix)) return false;
    const remainder = canonicalChild.slice(prefix.length);
    return remainder.length > 0 && !remainder.includes("/");
  }
  return canonicalParent.endsWith("/") && canonicalChild.startsWith(canonicalParent);
}

function shareKeyMatchesDid(key: JWK, didUrl: string): boolean {
  if (
    key.kty !== "OKP" ||
    key.crv !== "Ed25519" ||
    typeof key.x !== "string" ||
    typeof key.d !== "string"
  ) return false;
  try {
    const didBytes = bases.base58btc.decode(principalDid(didUrl).slice("did:key:".length));
    const publicKey = didBytes.length === 34 && didBytes[0] === 0xed && didBytes[1] === 0x01
      ? didBytes.slice(2)
      : null;
    if (!publicKey) return false;
    const jwkBytes = decodeBase64UrlBytes(key.x);
    const privateKey = decodeBase64UrlBytes(key.d);
    const derivedPublicKey = ed25519.getPublicKey(privateKey);
    return (
      privateKey.length === 32 &&
      publicKey.length === jwkBytes.length &&
      publicKey.every((byte, index) => byte === jwkBytes[index]) &&
      derivedPublicKey.length === jwkBytes.length &&
      derivedPublicKey.every((byte, index) => byte === jwkBytes[index])
    );
  } catch {
    return false;
  }
}

function decodeBase64UrlBytes(value: string): Uint8Array {
  let encoded = value.replace(/-/g, "+").replace(/_/g, "/");
  while (encoded.length % 4) encoded += "=";
  if (typeof atob !== "undefined") {
    return Uint8Array.from(atob(encoded), (character) => character.charCodeAt(0));
  }
  return Uint8Array.from(Buffer.from(encoded, "base64"));
}

/**
 * The node's refusal of a child registration as a share error: a revoked or
 * expired parent chain gets its own code, so a recipient can tell "the owner
 * stopped sharing" from a failure.
 */
function childRegistrationRefusal(status: number, body: string): DelegationError {
  let code = "";
  try {
    const parsed = JSON.parse(body) as { code?: unknown };
    if (typeof parsed.code === "string") code = parsed.code;
  } catch {
    // Not a JSON refusal: no code to read.
  }
  if (status === 401 || status === 403) {
    if (/^(delegation|parent|ancestor)_revoked$/.test(code)) {
      return createError(DelegationErrorCodes.REVOKED, "The owner stopped sharing this", undefined, { status });
    }
    // The node refuses an ended (or not yet valid) chain with this plain-text reason.
    if (body.startsWith("Delegation expired or not yet valid")) {
      return createError(DelegationErrorCodes.AUTH_EXPIRED, "The share has expired", undefined, { status });
    }
  }
  return createError(DelegationErrorCodes.CREATION_FAILED, "Failed to create or register the child delegation", undefined, { status });
}

function sortedEqual(left: readonly string[], right: readonly string[]): boolean {
  const a = [...left].sort();
  const b = [...right].sort();
  return a.length === b.length && a.every((value, index) => value === b[index]);
}

function verifySignedChild(
  result: CreateDelegationWasmResult,
  expected: {
    delegateDID: string;
    issuerDID: string;
    parentCid: string;
    spaceId: string;
    /** Every resource the child must carry, and nothing else. `service` is the short form. */
    resources: ReadonlyArray<{ service: string; path: string; actions: string[] }>;
    expiresAt: Date;
    parentExpiresAt: Date;
  },
  computeCid: NonNullable<SharingServiceConfig["computeCid"]>,
): { delegateDID: string; expiresAt: Date; resources: CreateDelegationWasmResult["resources"] } | null {
  const parts = result.delegation.split(".");
  if (parts.length !== 3) return null;
  let payload: Record<string, unknown>;
  try {
    payload = JSON.parse(new TextDecoder().decode(decodeBase64UrlBytes(parts[1]))) as Record<string, unknown>;
  } catch {
    return null;
  }
  const delegateDID = typeof payload.aud === "string" ? principalDid(payload.aud) : "";
  const issuerDID = typeof payload.iss === "string" ? principalDid(payload.iss) : "";
  const proofs = Array.isArray(payload.prf) ? payload.prf : [];
  const expirationSecs = typeof payload.exp === "number" && Number.isInteger(payload.exp) ? payload.exp : 0;
  const expiresAt = new Date(expirationSecs * 1000);
  if (
    delegateDID !== expected.delegateDID ||
    issuerDID !== expected.issuerDID ||
    proofs.length !== 1 ||
    proofs[0] !== expected.parentCid ||
    expiresAt <= new Date() ||
    expiresAt > expected.expiresAt ||
    expiresAt > expected.parentExpiresAt ||
    computeCid(new TextEncoder().encode(result.delegation), 0x55n) !== result.cid
  ) return null;

  const att = payload.att;
  if (!att || typeof att !== "object" || Array.isArray(att)) return null;
  const entries = Object.entries(att as Record<string, unknown>);
  if (entries.length !== expected.resources.length) return null;
  for (const [resourceUri, abilityValue] of entries) {
    const wanted = expected.resources.find((resource) => resourceUri === `${expected.spaceId}/${resource.service}/${resource.path}`);
    if (!wanted) return null;
    if (!abilityValue || typeof abilityValue !== "object" || Array.isArray(abilityValue)) return null;
    if (!sortedEqual(Object.keys(abilityValue as Record<string, unknown>), wanted.actions)) return null;
  }

  if (principalDid(result.delegateDID) !== delegateDID || result.resources.length !== expected.resources.length) return null;
  if (result.expiry.getTime() !== expiresAt.getTime()) return null;
  for (const wanted of expected.resources) {
    const matches = result.resources.filter((resource) =>
      resource.service === wanted.service &&
      resource.space === expected.spaceId &&
      resource.path === wanted.path,
    );
    if (matches.length !== 1 || !sortedEqual(matches[0].actions, wanted.actions)) return null;
  }
  return { delegateDID, expiresAt, resources: result.resources };
}
