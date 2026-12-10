/**
 * IEncryptionService - Interface for the TinyCloud encryption service.
 *
 * Provides:
 * - Network discovery
 * - Local encrypt-to-network (no node round-trip)
 * - Node-mediated decrypt (one-of-one or threshold; v1 is one-of-one)
 *
 * The service does NOT own KV/SQL access. Callers fetch encrypted
 * envelopes from their data service of choice and pass them in.
 */

import type { IService, Result } from "../types";
import type {
  DecryptCapabilityProof,
  EncryptionError,
  InlineEncryptedEnvelope,
  NetworkDescriptor,
} from "./types";

export interface EncryptToNetworkOptions {
  /**
   * @deprecated Has no effect: envelopes are written only as key wrap v3 (TC-2518).
   */
  keyWrapV2?: boolean;
  /** Exact named-key path to bind into the returned envelope. */
  keyPath?: string;
  /** Optional associated authenticated data (bytes). */
  aad?: Uint8Array;
  /** Key wrap identifier; when set it must be the v3 identifier, the only one written. */
  alg?: string;
  /** Key version override. Defaults to the network's current key version. */
  keyVersion?: number;
  /** Caller-supplied envelope metadata. */
  metadata?: Record<string, string>;
}

export interface DecryptEnvelopeOptions {
  /**
   * Pre-discovered descriptor for the envelope's network. When omitted
   * the service performs discovery internally.
   */
  descriptor?: NetworkDescriptor;
  /** Optional associated data; must match what was used at encryption time. */
  aad?: Uint8Array;
  /** Override the target node id when the descriptor advertises many. */
  targetNode?: string;
}

export interface IEncryptionService extends IService {
  /**
   * Look up a network's descriptor.
   *
   * `identifier` may be either a full networkId URN
   * (`urn:tinycloud:encryption:did:key:...:default`) or a bare network
   * name. The bare name form requires the owner DID to be supplied via
   * `ownerDid`.
   */
  discoverNetwork(
    identifier: string,
    ownerDid?: string,
  ): Promise<Result<NetworkDescriptor, EncryptionError>>;

  /**
   * Forget the network descriptors `encryptToNetwork` and `decryptEnvelope`
   * keep in memory, so the next call reads the node again.
   */
  clearDescriptorCache?(): void;

  /**
   * Encrypt plaintext to the network's public keys locally, as a key wrap v3
   * envelope. The network's `keyAttestation` must verify against a member
   * node; otherwise nothing is encrypted. The result is an inline envelope
   * ready to persist (KV/SQL).
   */
  encryptToNetwork(
    networkId: string,
    plaintext: Uint8Array,
    options?: EncryptToNetworkOptions,
  ): Promise<Result<InlineEncryptedEnvelope, EncryptionError>>;

  /**
   * Decrypt an inline envelope via the node.
   *
   * Steps: generate per-request receiver key, build & sign the
   * decrypt invocation, POST it to the node, verify the signed
   * response, open `wrappedKey`, and decrypt the payload locally.
   *
   * The capability proof must root at the network owner DID embedded
   * in the envelope's networkId.
   *
   * Unresponsive decrypt transports use DECRYPTION_DEPENDENCY_UNAVAILABLE.
   * HTTP failure, identity, registry and caller-cancellation classifications
   * remain distinct; a failed request never returns partial plaintext.
   */
  decryptEnvelope(
    envelope: InlineEncryptedEnvelope,
    capabilityProof: DecryptCapabilityProof,
    options?: DecryptEnvelopeOptions,
  ): Promise<Result<Uint8Array, EncryptionError>>;
}
