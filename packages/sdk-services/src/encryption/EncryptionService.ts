/**
 * EncryptionService — TinyCloud one-of-one encryption service.
 *
 * Responsibilities:
 * - Network discovery (`discoverNetwork`).
 * - Local envelope encryption (`encryptToNetwork`).
 * - Node-mediated decrypt with full request/response binding
 *   verification (`decryptEnvelope`).
 *
 * Non-responsibilities:
 * - KV/SQL access. Callers fetch encrypted envelopes from their data
 *   service of choice and pass them in.
 * - Network onboarding/ceremony. Those routes are node-only.
 */

import { BaseService } from "../base/BaseService";
import { type Result } from "../types";
import { routingFailure } from "../resourceRouting";
import {
  base64Decode,
  base64Encode,
  canonicalHashHex,
} from "./canonical";
import {
  discoverNetwork as discoverNetworkFn,
  ensureNetworkUsableForDecrypt,
  type NodeDescriptorFetcher,
  type WellKnownDescriptorFetcher,
} from "./discovery";
import {
  decryptEnvelopeWithKeyAsync,
  encryptToNetworkAsync,
  validateEnvelope,
} from "./envelope";
import {
  buildCanonicalDecryptRequest,
  buildDecryptFacts,
  buildDecryptInvocation,
} from "./invocation";
import {
  DEFAULT_DESCRIPTOR_CACHE_TTL_MS,
  cachedRead,
  descriptorCacheTtl,
  encryptDescriptorCacheTtl,
  type DescriptorCacheEntry,
} from "./descriptorCache";
import { generateRandomHybridReceiverKey } from "./receiverKey";
import { KeyAttestationError, verifyKeyAttestation } from "./keyAttestation";
import {
  openWrappedKey,
  verifyDecryptResponse,
} from "./response";
import { DecryptTransportResponseError } from "@tinycloud/sdk-services/internal/decrypt-transport-response-error";
import {
  DECRYPT_FACT_TYPE,
  encryptionError,
  type DecryptCapabilityProof,
  type DecryptInvocationSigner,
  type DecryptRequestBody,
  type DecryptResponseBody,
  type EncryptionCrypto,
  type EncryptionError,
  type EncryptionErrorInput,
  type InlineEncryptedEnvelope,
  type NetworkDescriptor,
  toError,
} from "./types";
import type {
  EncryptToNetworkOptions,
  DecryptEnvelopeOptions,
  IEncryptionService,
} from "./IEncryptionService";

// Local Result helpers typed to EncryptionError. The shared `ok` / `err`
// from `../types` default the error generic to `ServiceError`, which
// widens our return-type inference here.
function encOk<T>(data: T): Result<T, EncryptionError> {
  return { ok: true, data };
}
function encErr<T = never>(error: EncryptionError): Result<T, EncryptionError> {
  return { ok: false, error };
}

/** Preserve the failing dependency without reclassifying HTTP refusals or cancellation. */
function decryptionError(input: EncryptionErrorInput): EncryptionError {
  const unavailable = input.code === "NODE_NOT_RESPONDING" ||
    (input.code === "TRANSPORT_ERROR" && input.cause.name !== "AbortError");
  return encryptionError(unavailable ? {
    ...input,
    code: "DECRYPTION_DEPENDENCY_UNAVAILABLE",
    message: "The decryption service isn't responding right now. Please try again.",
  } : input);
}

/**
 * Transport for posting decrypt requests to a TinyCloud node.
 *
 * Implementations supply the `Authorization` header (built by the
 * decrypt-invocation signer) and POST the canonical body. The
 * response body is JSON-decoded into a {@link DecryptResponseBody}.
 */
export interface DecryptTransport {
  postDecrypt(input: {
    targetNode: string;
    networkId: string;
    authorization: string;
    canonicalBody: string;
    signal?: AbortSignal;
  }): Promise<DecryptResponseBody>;
}

export { DecryptTransportResponseError } from "@tinycloud/sdk-services/internal/decrypt-transport-response-error";

export interface EncryptionServiceConfig {
  /** Require TCW2 incoming network-key wraps, not signed receiver responses. Disabled by default. */
  requireKeyWrapV2?: boolean;
  crypto: EncryptionCrypto;
  signer: DecryptInvocationSigner;
  transport: DecryptTransport;
  node?: NodeDescriptorFetcher;
  wellKnown?: WellKnownDescriptorFetcher;
  /** Verified registry destination; overrides descriptor order and caller hints. */
  resolveTargetNode?: (networkId: string) => Promise<string>;
  /** Bound by an owning service graph to prevent cross-session authority use. */
  assertActive?: () => void;
  /**
   * How long decrypt can reuse an `active` network descriptor, in milliseconds.
   * Encrypt shares a pending read; `encryptDescriptorCacheTtlMs` sets whether
   * it may reuse a settled descriptor.
   * Default {@link DEFAULT_NETWORK_DESCRIPTOR_CACHE_TTL_MS}; `0` disables it.
   * The cache is never persisted.
   */
  descriptorCacheTtlMs?: number;
  /**
   * How long encrypt can reuse an `active` network descriptor, in
   * milliseconds, at most one minute and never longer than
   * `descriptorCacheTtlMs`. Default `0`: every encrypt reads the network's
   * current descriptor.
   */
  encryptDescriptorCacheTtlMs?: number;
  /** Clock for the descriptor cache; defaults to `Date.now`. */
  now?: () => number;
  [key: string]: unknown;
}

/** Default lifetime of a cached network descriptor: five minutes. */
export const DEFAULT_NETWORK_DESCRIPTOR_CACHE_TTL_MS = DEFAULT_DESCRIPTOR_CACHE_TTL_MS;

type DiscoverResult = Result<NetworkDescriptor, EncryptionError>;

export class EncryptionService
  extends BaseService
  implements IEncryptionService
{
  // A getter, not a static field: the field compiles to an assignment after
  // the class, which keeps an otherwise unused class (for example in the
  // `/encryption` subpath bundle) from being tree-shaken.
  static get serviceName(): "encryption" {
    return "encryption";
  }

  declare protected _config: EncryptionServiceConfig;

  /**
   * Memory-only network descriptors keyed by network id. One service talks to
   * one node fetcher, so the instance is the node half of the key. Only
   * `active` descriptors are kept; concurrent misses share one read.
   */
  private readonly descriptors = new Map<string, DescriptorCacheEntry<DiscoverResult>>();

  constructor(config: EncryptionServiceConfig) {
    super();
    this._config = config;
  }

  get config(): EncryptionServiceConfig {
    return this._config;
  }

  private get crypto(): EncryptionCrypto {
    return this._config.crypto;
  }

  async discoverNetwork(
    identifier: string,
    ownerDid?: string,
  ): Promise<Result<NetworkDescriptor, EncryptionError>> {
    this.assertActive();
    const result = await discoverNetworkFn({
      identifier,
      ...(ownerDid !== undefined ? { ownerDid } : {}),
      ...(this._config.node !== undefined ? { node: this._config.node } : {}),
      ...(this._config.wellKnown !== undefined
        ? { wellKnown: this._config.wellKnown }
        : {}),
    });
    this.assertActive();
    if (!result.ok) return result;
    return encOk(result.data.descriptor);
  }

  /** Drop every cached network descriptor (for example on sign-out). */
  clearDescriptorCache(): void {
    this.descriptors.clear();
  }

  /**
   * Decrypt can reuse an `active` descriptor until it expires or its key
   * version is too old. Encrypt (`fresh`) can join a pending read; it reuses a
   * completed one only within `encryptDescriptorCacheTtlMs`.
   */
  private async cachedDiscoverNetwork(networkId: string, minKeyVersion = 0, fresh = false): Promise<DiscoverResult> {
    const ttl = descriptorCacheTtl(this._config.descriptorCacheTtlMs);
    if (!ttl) return this.discoverNetwork(networkId);
    const now = this._config.now ?? Date.now;
    const encryptTtl = encryptDescriptorCacheTtl(this._config.encryptDescriptorCacheTtlMs);
    const result = await cachedRead<DiscoverResult, DescriptorCacheEntry<DiscoverResult>>(
      this.descriptors, networkId, ttl, now,
      () => ({ promise: this.discoverNetwork(networkId) }),
      (read) => read.ok && read.data.state === "active",
      (entry) => entry.value === undefined || (fresh
        ? now() < entry.expiresAt! - ttl + encryptTtl
        : !entry.value.ok || entry.value.data.keyVersion >= minKeyVersion),
    );
    // A shared read may have started before the owning graph was retired.
    this.assertActive();
    return result;
  }

  /** A failed call drops the network's cached descriptor. */
  private async dropOnError<T>(networkId: unknown, pending: Promise<Result<T, EncryptionError>>) {
    const result = await pending;
    if (!result.ok && typeof networkId === "string") this.descriptors.delete(networkId);
    return result;
  }

  async encryptToNetwork(
    networkId: string,
    plaintext: Uint8Array,
    options?: EncryptToNetworkOptions,
  ): Promise<Result<InlineEncryptedEnvelope, EncryptionError>> {
    return this.dropOnError(networkId, this.encryptToNetworkOnce(networkId, plaintext, options));
  }

  private async encryptToNetworkOnce(
    networkId: string,
    plaintext: Uint8Array,
    options?: EncryptToNetworkOptions,
  ): Promise<Result<InlineEncryptedEnvelope, EncryptionError>> {
    try {
      this.assertActive();
      if ((options as { keyPath?: unknown } | undefined)?.keyPath !== undefined) {
        return encErr(
          encryptionError({
            code: "INVALID_INPUT",
            message: "encryptToNetwork encrypts only to the network root key; use NamedKeyClient for named keys",
          }),
        );
      }
      const discovered = await this.cachedDiscoverNetwork(networkId, 0, true);
      if (!discovered.ok) return discovered;
      const usable = ensureNetworkUsableForDecrypt(discovered.data);
      // For encryption we tolerate "rotating" but reject revoked/failed/pending —
      // ensureNetworkUsableForDecrypt enforces exactly that constraint.
      if (!usable.ok) return usable;

      const descriptor = usable.data;
      let trustedNodeIds: string[];
      if (this._config.resolveTargetNode) {
        const targetNode = await this._config.resolveTargetNode(descriptor.networkId);
        this.assertActive();
        if (!descriptor.members.some((member) => member.nodeId === targetNode)) {
          return encErr(
            encryptionError({
              code: "INVALID_RESPONSE",
              message: "Encryption destination does not match the registry",
            }),
          );
        }
        trustedNodeIds = [targetNode];
      } else {
        trustedNodeIds = descriptor.members.map((member) => member.nodeId);
      }
      // Only an attested key is used; there is no classical fallback.
      let recipient;
      try {
        recipient = verifyKeyAttestation({
          crypto: this.crypto,
          key: descriptor,
          networkId: descriptor.networkId,
          keyVersion: descriptor.keyVersion,
          trustedNodeIds,
        });
      } catch (error) {
        if (!(error instanceof KeyAttestationError)) throw error;
        return encErr(encryptionError({ code: "INVALID_RESPONSE", message: `Network key cannot be used: ${error.message}` }));
      }
      if (options?.keyVersion !== undefined && options.keyVersion !== descriptor.keyVersion) {
        return encErr(
          encryptionError({
            code: "INVALID_INPUT",
            message: "keyVersion does not match the attested network key version",
          }),
        );
      }
      const result = await encryptToNetworkAsync(this.crypto, {
        // Discovery returns the node's canonical network identifier. Persist
        // that spelling in the envelope so a later response can be compared
        // byte-for-byte (notably for checksummed did:pkh principals).
        networkId: descriptor.networkId,
        recipient,
        plaintext,
        ...(options?.aad !== undefined ? { aad: options.aad } : {}),
        ...(options?.alg !== undefined ? { alg: options.alg } : {}),
        keyVersion: descriptor.keyVersion,
        ...(options?.metadata !== undefined ? { metadata: options.metadata } : {}),
      });
      try {
        return encOk(result.envelope);
      } finally {
        result.symmetricKey.fill(0);
      }
    } catch (error) {
      const routing = routingFailure(error);
      if (routing) return encErr(encryptionError(routing));
      return encErr(
        encryptionError({
          code: "TRANSPORT_ERROR",
          cause: toError(error),
        }),
      );
    }
  }

  async decryptEnvelope(
    envelope: InlineEncryptedEnvelope,
    capabilityProof: DecryptCapabilityProof,
    options?: DecryptEnvelopeOptions,
  ): Promise<Result<Uint8Array, EncryptionError>> {
    return this.dropOnError(envelope?.networkId, this.decryptEnvelopeOnce(envelope, capabilityProof, options));
  }

  private async decryptEnvelopeOnce(
    envelope: InlineEncryptedEnvelope,
    capabilityProof: DecryptCapabilityProof,
    options?: DecryptEnvelopeOptions,
  ): Promise<Result<Uint8Array, EncryptionError>> {
    try {
      this.assertActive();
      const validated = validateEnvelope(this.crypto, envelope, this._config.requireKeyWrapV2 ?? false);
      if (!validated.ok) return validated;
      if (
        options?.aad !== undefined &&
        validated.data.aad !== base64Encode(options.aad)
      ) {
        return encErr(
          encryptionError({
            code: "INVALID_INPUT",
            message: "decryptEnvelope aad does not match the envelope",
          }),
        );
      }

      let descriptor: NetworkDescriptor;
      if (options?.descriptor !== undefined) {
        descriptor = options.descriptor;
      } else {
        const discovered = await this.cachedDiscoverNetwork(envelope.networkId, envelope.keyVersion);
        if (!discovered.ok) return encErr(decryptionError(discovered.error));
        descriptor = discovered.data;
      }
      const usable = ensureNetworkUsableForDecrypt(descriptor);
      if (!usable.ok) return usable;

      const targetNode =
        this._config.resolveTargetNode
          ? await this._config.resolveTargetNode(envelope.networkId)
          :
        options?.targetNode ?? descriptor.members[0]?.nodeId;
      if (targetNode === undefined) {
        return encErr(
          encryptionError({
            code: "INVALID_INPUT",
            message: "no target node available from descriptor",
          }),
        );
      }

      if (this._config.resolveTargetNode &&
        ((options?.targetNode !== undefined && options.targetNode !== targetNode) ||
          !descriptor.members.some((member) => member.nodeId === targetNode))) {
        return encErr(encryptionError({ code: "INVALID_INPUT", message: "Encryption destination does not match the registry" }));
      }
      // A fresh hybrid receiver key per request: the node returns a v3
      // wrap to both halves.
      const receiverKey = generateRandomHybridReceiverKey({ crypto: this.crypto });
      try {
        const receiverPublicKey = base64Encode(receiverKey.publicKey);
        const receiverPublicKeyHash = canonicalHashHex(
          this.crypto.sha256,
          receiverPublicKey,
        );

        const body: DecryptRequestBody = {
          type: DECRYPT_FACT_TYPE,
          targetNode,
          networkId: envelope.networkId,
          ...(envelope.keyPath !== undefined
            ? { keyPath: envelope.keyPath }
            : {}),
          alg: envelope.alg,
          keyVersion: envelope.keyVersion,
          encryptedSymmetricKey: envelope.encryptedSymmetricKey,
          encryptedSymmetricKeyHash: envelope.encryptedSymmetricKeyHash,
          receiverPublicKey,
          receiverPublicKeyHash,
          receiverKemPublicKey: base64Encode(receiverKey.kemPublicKey),
        };
        const canonicalRequest = buildCanonicalDecryptRequest({
          crypto: this.crypto,
          body,
          receiverPublicKey: receiverKey.publicKey,
        });
        const facts = buildDecryptFacts({
          crypto: this.crypto,
          body,
          encryptedSymmetricKeyHash: envelope.encryptedSymmetricKeyHash,
          receiverPublicKey: receiverKey.publicKey,
          canonicalBody: canonicalRequest.canonicalBody,
        });

        const built = await buildDecryptInvocation(this.crypto, this._config.signer, {
          targetNode,
          networkId: envelope.networkId,
          body,
          facts,
          proof: capabilityProof,
        });
        this.assertActive();
        if (!built.ok) {
          if (built.error.code !== "TRANSPORT_ERROR") return built;
          return encErr(
            encryptionError({
              code: "INVALID_INPUT",
              message: "Unable to build decrypt request",
            }),
          );
        }

        let response: DecryptResponseBody;
        try {
          response = await this._config.transport.postDecrypt({
            targetNode,
            networkId: envelope.networkId,
            authorization: built.data.authorization,
            canonicalBody: built.data.canonicalBody,
            signal: this.abortSignal,
          });
          this.assertActive();
        } catch (error) {
          const routing = routingFailure(error);
          if (routing) return encErr(decryptionError(routing));
          if (error instanceof DecryptTransportResponseError) {
            return encErr(
              encryptionError(
                error.status === 404
                  ? {
                    code: "NETWORK_NOT_FOUND",
                    networkId: envelope.networkId,
                    message: error.notFoundMessage,
                  }
                  : error.status === 401 || error.status === 403
                  ? {
                    code: "DECRYPT_DENIED",
                    message: "Node denied decrypt request",
                    ...(error.permissionHint === undefined
                      ? {}
                      : { permissionHint: error.permissionHint }),
                  }
                  : { code: "INVALID_RESPONSE", message: "Node decrypt request failed" },
              ),
            );
          }
          return encErr(
            decryptionError({
              code: "TRANSPORT_ERROR",
              cause: toError(error),
            }),
          );
        }

        const verified = verifyDecryptResponse({
          crypto: this.crypto,
          request: body,
          facts,
          invocationCid: built.data.invocationCid,
          requestBodyHash: facts.bodyHash,
          response,
        });
        if (!verified.ok) return verified;

        const symmetricKey = openWrappedKey(
          this.crypto,
          receiverKey.privateKey,
          verified.data,
          { purpose: "receiver-key", networkId: body.networkId, keyPath: body.keyPath ?? "", keyVersion: body.keyVersion, metadata: {} },
          receiverKey.kemSeed,
        );
        let plaintext: Uint8Array;
        try {
          plaintext = await decryptEnvelopeWithKeyAsync(
            this.crypto,
            envelope,
            symmetricKey,
          );
        } finally {
          symmetricKey.fill(0);
        }
        this.assertActive();
        return encOk(plaintext);
      } finally {
        receiverKey.privateKey.fill(0);
        receiverKey.kemSeed.fill(0);
      }
    } catch (error) {
      const routing = routingFailure(error);
      if (routing) return encErr(decryptionError(routing));
      return encErr(
        encryptionError({
          code: "INVALID_RESPONSE",
          message: "Local decryption failed",
        }),
      );
    }
  }

  private assertActive(): void {
    this._config.assertActive?.();
  }
}
