import { Hex } from 'viem';
import { Manifest, TinyCloudNodeConfig, TinyCloudNode, PortableDelegation, InlineEncryptedEnvelope, SecretScopeOptions } from '@tinycloud/node-sdk';

interface DstackKeyClient {
    getKey(path: string, purpose: string): Promise<{
        key: Uint8Array;
    }>;
}
interface DeriveDstackPrivateKeyOptions {
    client: DstackKeyClient;
    path: string;
    purpose: string;
}
declare function deriveDstackPrivateKey(options: DeriveDstackPrivateKeyOptions): Promise<Hex>;
declare function serverDidForPrivateKey(privateKey: string): string;
interface CreateServerIdentityOptions {
    privateKey: string;
    host?: string;
    prefix?: string;
    manifest?: Manifest | Manifest[];
    autoCreateSpace?: boolean;
    enablePublicSpace?: boolean;
    includeAccountRegistryPermissions?: boolean;
    nodeConfig?: Omit<TinyCloudNodeConfig, "privateKey" | "host" | "prefix" | "manifest" | "autoCreateSpace" | "enablePublicSpace" | "includeAccountRegistryPermissions">;
}
interface ServerIdentity {
    node: TinyCloudNode;
    did: string;
    host: string;
    privateKey: string;
}
declare function createServerIdentity(options: CreateServerIdentityOptions): Promise<ServerIdentity>;
/**
 * Whether re-signing in can fix `error`. Typed errors (HTTP `status`,
 * `statusCode` or `meta.status`, or `AUTH_UNAUTHORIZED`, including through the
 * `cause` chain) decide from their structure: only a 401 refreshes, so a 403
 * never does whatever its body says. Untyped errors fall back to the message.
 */
declare function isTinyCloudSessionError(error: unknown): boolean;
/**
 * Run `fn`, re-signing in and retrying once when it fails with a session
 * error (see {@link isTinyCloudSessionError}). To keep the typed status when
 * unwrapping a `Result`, throw the `ServiceError` itself or an `Error` whose
 * `cause` is the `ServiceError`.
 */
declare function withSessionRefresh<T>(node: TinyCloudNode, fn: () => Promise<T>): Promise<T>;

type KvLike = {
    get<T = unknown>(key: string, options: {
        raw: true;
        prefix: string;
    }): Promise<{
        ok: true;
        data: T | unknown;
    } | {
        ok: false;
        error?: {
            message?: string;
            meta?: Record<string, unknown>;
        };
    }>;
};
type DelegatedAccessLike = {
    kv: KvLike;
    delegation: Pick<PortableDelegation, "cid">;
    restorable?: {
        delegationCid?: string;
    };
};
type DecryptResult = {
    ok: true;
    data: Uint8Array;
} | {
    ok: false;
    error: {
        code?: string;
        message: string;
    };
};
type EncryptionLike = {
    decryptEnvelope(envelope: InlineEncryptedEnvelope, capabilityProof: {
        proofs: string[];
    }): Promise<DecryptResult>;
};
type TinyCloudNodeLike = {
    signIn(): Promise<unknown>;
    useDelegation(delegation: PortableDelegation): Promise<DelegatedAccessLike>;
    encryption: EncryptionLike;
};
type DelegationInput = PortableDelegation | string;
interface ServerDelegateClient {
    getSecret(name: string, options?: SecretScopeOptions): Promise<string>;
}
interface CreateServerDelegateClientOptions {
    privateKey: string;
    host?: string;
    delegation: DelegationInput;
    prefix?: string;
    nodeConfig?: CreateServerIdentityOptions["nodeConfig"];
    node?: TinyCloudNodeLike;
    nodeFactory?: (options: CreateServerIdentityOptions) => Promise<TinyCloudNodeLike>;
}
declare function createServerDelegateClient(options: CreateServerDelegateClientOptions): ServerDelegateClient;
declare function readDelegatedSecret(node: TinyCloudNodeLike | TinyCloudNode, delegation: PortableDelegation, name: string, options?: SecretScopeOptions): Promise<string>;
declare function parseDelegation(delegation: DelegationInput): PortableDelegation;
declare function parseEncryptedEnvelope(rawEnvelope: unknown, name?: string): InlineEncryptedEnvelope;
declare function parseSecretPayload(plaintext: Uint8Array, name?: string): string;

declare class ServerAuthError extends Error {
}
declare class NonceStore {
    private readonly ttlMs;
    private readonly nonces;
    constructor(ttlMs?: number);
    issue(address: string): string;
    validate(address: string, nonce: string): boolean;
    private key;
    private sweep;
}
type SiweRejection = "siwe_domain" | "siwe_uri" | "siwe_expired" | "siwe_not_yet_valid" | "siwe_malformed";
/** A SIWE message that is not addressed to this server, or is outside its validity window. Same codes as billing. */
declare class SiwePolicyError extends ServerAuthError {
    readonly code: SiweRejection;
    constructor(code: SiweRejection, message: string);
}
interface SiwePolicy {
    /** Canonical origins, as returned by {@link resolveAllowedOrigins}. */
    allowedOrigins: readonly string[];
}
/**
 * Validate a caller-configured origin allowlist and return it. Throws on an empty list or on any entry that is not a
 * canonical http(s) origin, so a typo can never widen or silently narrow what is accepted.
 */
declare function resolveAllowedOrigins(origins: readonly string[] | undefined): string[];
/**
 * Refuse a SIWE message that is not meant for this server. Fail-closed:
 * - line 1's domain must be the host of an allowed origin;
 * - the single `URI:` line must be that origin;
 * - `Expiration Time` must be present, a date, and still in the future;
 * - `Not Before`, when present, must be a date and no more than 60 s ahead.
 * A repeated `URI`, `Expiration Time` or `Not Before` line is refused. Mirrors billing's checkSiwePolicy (TC-4470),
 * except that billing tolerates a missing Expiration Time and this does not. Neither caps the validity window.
 */
declare function checkSiwePolicy(message: string, policy: SiwePolicy, now?: number): void;
interface VerifiedSiwe {
    address: string;
    nonce: string;
}
/**
 * Signature and nonce extraction only. Not a login check: use createSiweSession, or call checkSiwePolicy first.
 * The nonce is the message's own `Nonce: ` line of a `\n` split; a repeated one is malformed.
 */
declare function verifySiweMessage(message: string, signature: string): Promise<VerifiedSiwe>;
interface SessionToken {
    token: string;
    expiresIn: number;
}
interface SessionClaims {
    sub: string;
    address: string;
    iat: number;
    exp: number;
}
declare function issueSessionToken(address: string, secret: string, ttlSeconds?: number): SessionToken;
declare function verifySessionToken(token: string, secret: string): {
    address: string;
};
interface CreateSiweSessionOptions {
    jwtSecret: string;
    /**
     * Origins this server signs people in for, e.g. `["https://app.example.com"]`. Required and non-empty: there is no
     * default that accepts anything. Each entry is a bare origin in canonical form (`https://host[:port]`, no path,
     * no trailing slash). A SIWE message is accepted only when its domain is the host of one of these origins and its
     * `URI:` line is that same origin. See {@link checkSiwePolicy}.
     */
    allowedOrigins: readonly string[];
    nonceStore?: NonceStore;
    sessionTtlSeconds?: number;
}
declare function createSiweSession(options: CreateSiweSessionOptions): {
    issueNonce(address: string): string;
    verify(message: string, signature: string): Promise<SessionToken>;
    verifyToken(token: string): {
        address: string;
    };
};

export { type CreateServerDelegateClientOptions, type CreateServerIdentityOptions, type CreateSiweSessionOptions, type DelegationInput, type DeriveDstackPrivateKeyOptions, type DstackKeyClient, NonceStore, ServerAuthError, type ServerDelegateClient, type ServerIdentity, type SessionClaims, type SessionToken, type SiwePolicy, SiwePolicyError, type SiweRejection, type VerifiedSiwe, checkSiwePolicy, createServerDelegateClient, createServerIdentity, createSiweSession, deriveDstackPrivateKey, isTinyCloudSessionError, issueSessionToken, parseDelegation, parseEncryptedEnvelope, parseSecretPayload, readDelegatedSecret, resolveAllowedOrigins, serverDidForPrivateKey, verifySessionToken, verifySiweMessage, withSessionRefresh };
