/* tslint:disable */
/* eslint-disable */

/**
 * A TinyCloud session.
 */
export type Session = {
    /** The delegation from the user to the session key. */
    delegationHeader: { Authorization: string },
    /** The delegation reference from the user to the session key. */
    delegationCid: string,
    /** The session key. */
    jwk: object,
    /** The space that the session key is permitted to perform actions against. */
    spaceId: string,
    /** The verification method of the session key. */
    verificationMethod: string,
}



/**
 * Configuration object for generating a TinyCloud Space Host Delegation SIWE message.
 */
export type HostConfig = {
    /** Ethereum address. */
    address: string,
    /** Chain ID. */
    chainId: number,
    /** Domain of the webpage. */
    domain: string,
    /** Current time for SIWE message. */
    issuedAt: string,
    /** The space that is the target resource of the delegation. */
    spaceId: string,
    /** The peer that is the target/invoker in the delegation. */
    peerId: string,
}



/**
 * Configuration object for starting a TinyCloud session.
 */
export type SessionConfig = {
    /** Actions that the session key will be permitted to perform, organized by service and path */
    actions: { [service: string]: { [key: string]: string[] }},
    /** Non-space resources to include directly in the ReCap, keyed by raw resource URI */
    rawAbilities?: { [resource: string]: string[] },
    /** Ethereum address. */
    address: string,
    /** Chain ID. */
    chainId: number,
    /** Domain of the webpage. */
    domain: string,
    /** Current time for SIWE message. */
    issuedAt: string,
    /** The space that is the target resource of the delegation. */
    spaceId: string,
    /** The earliest time that the session will be valid from. */
    notBefore?: string,
    /** The latest time that the session will be valid until. */
    expirationTime: string,
    /** Optional parent delegations to inherit and attenuate */
    parents?: string[]
    /** Optional jwk to delegate to */
    jwk?: object
}



export type ExtraFields = {
    /** Any extra fields that are needed for the capability.
     * This object must be serializable with JSON.stringify().
     */
    [key: string]: any
}



export type SiweConfig = {
    /**Ethereum address performing the signing conformant to capitalization
     * encoded checksum specified in EIP-55 where applicable. */
    address: string;
    /**EIP-155 Chain ID to which the session is bound, and the network where
     * Contract Accounts must be resolved. */
    chainId: number;
    /**RFC 4501 dns authority that is requesting the signing. */
    domain: string;
    /**Randomized token used to prevent replay attacks, at least 8 alphanumeric
     * characters. */
    nonce?: string;
    /**ISO 8601 datetime string of the current time. */
    issuedAt: string;
    /**ISO 8601 datetime string that, if present, indicates when the signed
     * authentication message is no longer valid. */
    expirationTime?: string;
    /**ISO 8601 datetime string that, if present, indicates when the signed
     * authentication message will become valid. */
    notBefore?: string;
    /**System-specific identifier that may be used to uniquely refer to the
     * sign-in request. */
    requestId?: string;
    /**List of information or references to information the user wishes to have
     * resolved as part of authentication by the relying party. They are
     * expressed as RFC 3986 URIs separated by `\n- `. */
    resources?: string[];
    /**Human-readable ASCII assertion that the user will sign, and it must not
     * contain `\n`. */
    statement?: string;
}



export class TCWSessionManager {
    free(): void;
    [Symbol.dispose](): void;
    /**
     * Add actions for a specific target to a capability.
     */
    addTargetedActions(target: string, actions: string[]): boolean;
    /**
     * Build a SIWE message for signing.
     */
    build(config: SiweConfig, key_id?: string | null, custom_uri?: string | null): string;
    /**
     * Create a new session key with the given key ID (Defaults to 'default').
     */
    createSessionKey(key_id?: string | null): string;
    /**
     * Get the DID associated with a the session key key_id.
     */
    getDID(key_id?: string | null): string;
    /**
     * Get the full JWK associated with a the session key key_id.
     */
    jwk(key_id?: string | null): string | undefined;
    /**
     * List the available session keys.
     */
    listSessionKeys(): any;
    /**
     * Initialize a new TinyCloudWebSessionManager.
     */
    constructor();
    /**
     * Rename the key_id to retrieve session data.
     */
    renameSessionKeyId(old_key_id: string, new_key_id: string): void;
    /**
     * Replace an existing session key with a persisted private Ed25519 JWK.
     *
     * The manager validates the private JWK before replacing the existing
     * entry. This is intentionally exposed on both the Node and browser WASM
     * builds so restore flows share one key lifecycle.
     */
    replaceSessionKey(js_jwk: any, key_id: string): string;
    /**
     * Reset the SIWE message builder to its initial state.
     */
    resetCapability(): void;
}

export function completeSessionSetup(config: any): any;

/**
 * Compute a CID from data bytes using Blake3_256 hash.
 *
 * This uses the same hashing algorithm as the TinyCloud server,
 * ensuring CID consistency between client and server.
 *
 * # Arguments
 * * `data` - The bytes to hash
 * * `codec` - The multicodec code (e.g., 0x55 for raw)
 *
 * # Returns
 * The CID as a string (base32 multibase encoded)
 */
export function computeCid(data: Uint8Array, codec: bigint): string;

/**
 * Create a multi-resource delegation UCAN from a session to another DID.
 *
 * Produces a **single** UCAN JWT that encodes every `(service, path, actions)`
 * entry in `abilities`, scoped to `spaceId`. This lets a session key
 * re-delegate exactly the capabilities it holds (or a strict subset) in one
 * signed blob, regardless of how many services or paths the delegation
 * covers.
 *
 * # Arguments
 * * `session` - The current session (with JWK and delegation info).
 * * `delegateDID` - The recipient DID (audience of the UCAN).
 * * `spaceId` - The TinyCloud user space the delegation targets
 *   (e.g., `"tinycloud:pkh:eip155:1:0x....:default"`).
 * * `abilities` - JS object shape `{ [service]: { [path]: [action, ...] } }`
 *   matching the shape `prepareSession` already accepts. Actions are
 *   full-URN strings (e.g., `"tinycloud.kv/get"`). An empty map is an error.
 * * `expirationSecs` - UCAN expiration timestamp (seconds since epoch).
 * * `notBeforeSecs` - Optional UCAN not-before timestamp.
 *
 * # Returns
 * A [`session::DelegationResult`] containing:
 * * `delegation` - Base64url-encoded UCAN JWT.
 * * `cid` - CID of the delegation (for proof chains).
 * * `delegateDid` - The delegate's DID.
 * * `expiry` - Expiration timestamp.
 * * `resources` - Deterministic list of `{ service, space, path, actions }`
 *   entries describing what the UCAN grants. Sorted by `(service, path)`.
 */
export function createDelegation(session: any, delegateDID: string, spaceId: string, abilities: any, expirationSecs: number, notBeforeSecs: any): any;

export function ensureEip55(address: string): string;

/**
 * Export a private key as a JWK JSON string.
 *
 * # Arguments
 * * `manager` - The session manager containing the key
 * * `key_id` - Optional key ID (defaults to "default")
 *
 * # Returns
 * JWK as a JSON string
 */
export function exportKey(manager: TCWSessionManager, key_id?: string | null): string;

export function generateHostSIWEMessage(config: any): string;

/**
 * Import a private key from a JWK JSON string.
 *
 * # Arguments
 * * `manager` - The session manager to import the key into
 * * `jwk_json` - JWK as a JSON string
 * * `key_id` - Optional key ID (defaults to "default")
 *
 * # Returns
 * The key ID of the imported key
 */
export function importKey(manager: TCWSessionManager, jwk_json: string, key_id?: string | null): string;

/**
 * Import a key from an environment variable value (JWK JSON string).
 * Note: The actual environment variable reading happens in JavaScript.
 * This function receives the already-read value.
 *
 * # Arguments
 * * `manager` - The session manager to import the key into
 * * `env_value` - The JWK JSON value from the environment variable
 * * `key_id` - Optional key ID (defaults to "default")
 *
 * # Returns
 * The key ID of the imported key
 */
export function importKeyFromEnvValue(manager: TCWSessionManager, env_value: string, key_id?: string | null): string;

/**
 * Initialise console-error-panic-hook to improve debug output for panics.
 *
 * Run once on initialisation.
 */
export function initPanicHook(): void;

export function invoke(session: any, service: string, path: string, action: string, facts: any): any;

export function invokeAny(session: any, entries: any, facts: any): any;

export function makeSpaceId(address: string, chainId: number, name: string): string;

/**
 * Parse a signed SIWE message and extract its recap capabilities.
 *
 * This is the inverse of what `prepareSession` + `completeSessionSetup`
 * produce: given the SIWE string that a session was signed over, return the
 * list of `{ service, space, path, actions }` entries that were granted.
 *
 * Used by the SDK layer to decide whether a requested delegation is derivable
 * from the current session (capability subset check). When the caps are a
 * subset, the SDK can issue the delegation via `createDelegation` without any
 * wallet prompt.
 *
 * # Arguments
 * * `siweString` - The signed SIWE message as a string (exactly as returned
 *   by `PreparedSession.siwe.toString()`, before or after signing).
 *
 * # Returns
 * An array of `{ service, space, path, actions }` objects. Returns an empty
 * array (not an error) when the SIWE has no recap resource.
 */
export function parseRecapFromSiwe(siweString: string): any;

/**
 * Parse a ReCap into exact action/caveat scopes. This is deliberately a new
 * export: the upstream `parseRecapFromSiwe` remains available for old custom
 * bindings, while first-party bindings can opt into the verifier v2 witness.
 */
export function parseVerifiedRecapFromSiwe(siwe_string: string): any;

export function prepareSession(config: any): any;

export function protocolVersion(): number;

/**
 * Sign an Ethereum message with the standard prefix and return the signature with recovery ID.
 *
 * This applies the Ethereum message prefix: "\x19Ethereum Signed Message:\n{length}{message}"
 * and returns the signature as a hex string with the recovery byte appended (65 bytes total).
 *
 * # Arguments
 * * `message` - The message string to sign
 * * `private_key_hex` - Hex-encoded 32-byte private key (with or without 0x prefix)
 *
 * # Returns
 * Hex-encoded signature (130 characters = 65 bytes: r || s || v)
 */
export function signEthereumMessage(message: string, private_key_hex: string): string;

/**
 * Sign a message with a secp256k1 private key (Ethereum-style).
 *
 * # Arguments
 * * `message` - The message bytes to sign
 * * `private_key_hex` - Hex-encoded 32-byte private key (with or without 0x prefix)
 *
 * # Returns
 * The signature as bytes (64 bytes: r || s)
 */
export function signSecp256k1(message: Uint8Array, private_key_hex: string): Uint8Array;

export function siweToDelegationHeaders(signedSIWEMessage: any): any;

/**
 * Verify and reconstruct persisted session authority as a single operation.
 *
 * This deliberately uses the TinyCloud SDK's SIWE parser, EIP-191 verifier,
 * ReCap verifier, and Cacao constructor. TypeScript callers never parse a
 * persisted SIWE to decide whether its permissions or expiry are trustworthy.
 */
export function validatePersistedSession(proof: any): any;

/**
 * Verify a wallet-signed session grant (a runtime permission CACAO) with the
 * same signature, signer, audience, lifetime, ReCap and CID checks as
 * [`validatePersistedSession`]. A grant may carry only raw encryption-network
 * authority, which names no space; only such a grant is exempt from the
 * primary-space check, and a grant with no ReCap authority is refused.
 * Restoring a session must keep using `validatePersistedSession`.
 */
export function validateSessionGrant(proof: any): any;

/**
 * AES-256-GCM decrypt.
 * Expects input as [12-byte nonce || ciphertext || 16-byte tag].
 */
export function vault_decrypt(key: Uint8Array, blob: Uint8Array): Uint8Array;

/**
 * HKDF-SHA256 key derivation.
 * Returns a 32-byte derived key.
 */
export function vault_derive_key(salt: Uint8Array, signature: Uint8Array, info: Uint8Array): Uint8Array;

/**
 * Convert an Ed25519 public key (32 bytes, compressed Edwards Y) to X25519 public key.
 *
 * Uses the birational Edwards-to-Montgomery map: u = (1 + y) / (1 - y)
 * This lets us resolve X25519 public keys from did:key DIDs (which encode Ed25519 public keys).
 */
export function vault_ed25519_pub_to_x25519(ed25519_pub: Uint8Array): Uint8Array;

/**
 * Convert an Ed25519 seed (32 bytes) to an X25519 key pair.
 *
 * Uses the standard Ed25519-to-X25519 conversion:
 * 1. SHA-512(seed) → take first 32 bytes → X25519 private scalar (clamped by StaticSecret)
 * 2. Derive X25519 public key from private scalar
 *
 * This allows session keys (Ed25519) to participate in vault encryption
 * without requiring a wallet signature.
 */
export function vault_ed25519_seed_to_x25519(ed25519_seed: Uint8Array): any;

/**
 * AES-256-GCM encrypt.
 * Returns [12-byte nonce || ciphertext || 16-byte tag].
 */
export function vault_encrypt(key: Uint8Array, plaintext: Uint8Array): Uint8Array;

/**
 * Generate cryptographically secure random bytes.
 */
export function vault_random_bytes(length: number): Uint8Array;

/**
 * SHA-256 hash of the input data.
 */
export function vault_sha256(data: Uint8Array): Uint8Array;

/**
 * X25519 Diffie-Hellman shared secret computation.
 * Both private_key and public_key must be 32 bytes.
 */
export function vault_x25519_dh(private_key: Uint8Array, public_key: Uint8Array): Uint8Array;

/**
 * Generate an X25519 keypair from a 32-byte seed.
 * Returns a JS object with `publicKey` and `privateKey` as Uint8Array.
 */
export function vault_x25519_from_seed(seed: Uint8Array): any;
