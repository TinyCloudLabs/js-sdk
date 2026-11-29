import { createHmac, randomBytes, timingSafeEqual } from "node:crypto";
import { getAddress, recoverMessageAddress, type Hex } from "viem";

const DEFAULT_NONCE_TTL_MS = 5 * 60 * 1000;
const DEFAULT_SESSION_TTL_SECONDS = 24 * 60 * 60;

interface NonceEntry {
  address: string;
  createdAt: number;
}

export class ServerAuthError extends Error {}

export class NonceStore {
  private readonly nonces = new Map<string, NonceEntry>();

  constructor(private readonly ttlMs = DEFAULT_NONCE_TTL_MS) {}

  issue(address: string): string {
    this.sweep();
    const normalized = getAddress(address).toLowerCase();
    const nonce = randomBytes(16).toString("hex");
    this.nonces.set(this.key(normalized, nonce), {
      address: normalized,
      createdAt: Date.now(),
    });
    return nonce;
  }

  validate(address: string, nonce: string): boolean {
    const normalized = getAddress(address).toLowerCase();
    const key = this.key(normalized, nonce);
    const entry = this.nonces.get(key);
    if (!entry) return false;
    this.nonces.delete(key);
    return Date.now() - entry.createdAt <= this.ttlMs;
  }

  private key(address: string, nonce: string): string {
    return `${address}:${nonce}`;
  }

  private sweep(): void {
    const now = Date.now();
    for (const [key, entry] of this.nonces) {
      if (now - entry.createdAt > this.ttlMs) this.nonces.delete(key);
    }
  }
}

export type SiweRejection =
  | "siwe_domain"
  | "siwe_uri"
  | "siwe_expired"
  | "siwe_not_yet_valid"
  | "siwe_malformed";

/** A SIWE message that is not addressed to this server, or is outside its validity window. Same codes as billing. */
export class SiwePolicyError extends ServerAuthError {
  constructor(
    readonly code: SiweRejection,
    message: string,
  ) {
    super(message);
  }
}

export interface SiwePolicy {
  /** Canonical origins, as returned by {@link resolveAllowedOrigins}. */
  allowedOrigins: readonly string[];
}

/** Not Before is allowed this much clock skew between the signer's device and this server. */
const NOT_BEFORE_SKEW_MS = 60_000;

/**
 * Validate a caller-configured origin allowlist and return it. Throws on an empty list or on any entry that is not a
 * canonical http(s) origin, so a typo can never widen or silently narrow what is accepted.
 */
export function resolveAllowedOrigins(origins: readonly string[] | undefined): string[] {
  if (!Array.isArray(origins) || origins.length === 0) {
    throw new TypeError("allowedOrigins is required: list the origins this server signs people in for");
  }
  return origins.map((origin) => {
    let url: URL;
    try {
      url = new URL(origin);
    } catch {
      throw new TypeError(`allowedOrigins entry is not a URL: ${JSON.stringify(origin)}`);
    }
    if ((url.protocol !== "https:" && url.protocol !== "http:") || url.origin !== origin || url.host.includes("*")) {
      throw new TypeError(
        `allowedOrigins entry must be a bare http(s) origin like "https://host[:port]": ${JSON.stringify(origin)}`,
      );
    }
    return origin;
  });
}

function singleField(lines: string[], name: string): string | undefined {
  const found = lines.filter((line) => line.startsWith(`${name}: `));
  if (found.length > 1) throw new SiwePolicyError("siwe_malformed", `SIWE message has more than one ${name}`);
  return found[0]?.slice(name.length + 2);
}

/**
 * Refuse a SIWE message that is not meant for this server. Fail-closed:
 * - line 1's domain must be the host of an allowed origin;
 * - the single `URI:` line must be that origin;
 * - `Expiration Time` must be present, a date, and still in the future;
 * - `Not Before`, when present, must be a date and no more than 60 s ahead.
 * A repeated `URI`, `Expiration Time` or `Not Before` line is refused. Mirrors billing's checkSiwePolicy (TC-4470),
 * except that billing tolerates a missing Expiration Time and this does not. Neither caps the validity window.
 */
export function checkSiwePolicy(message: string, policy: SiwePolicy, now: number = Date.now()): void {
  const allowedOrigins = resolveAllowedOrigins(policy.allowedOrigins);
  const lines = message.split("\n");
  const domain = /^(\S+) wants you to sign in with your Ethereum account:$/.exec(lines[0] ?? "")?.[1]?.toLowerCase();
  const origin = domain === undefined ? undefined : allowedOrigins.find((candidate) => new URL(candidate).host === domain);
  if (origin === undefined) throw new SiwePolicyError("siwe_domain", "SIWE message is not for this service");

  const uri = singleField(lines, "URI");
  let uriOk = false;
  if (uri !== undefined) {
    try {
      uriOk = new URL(uri).origin === origin;
    } catch {
      uriOk = false;
    }
  }
  if (!uriOk) throw new SiwePolicyError("siwe_uri", "SIWE message is not for this service");

  const expiration = singleField(lines, "Expiration Time");
  if (expiration === undefined) throw new SiwePolicyError("siwe_expired", "SIWE message has no Expiration Time");
  const expiresAt = Date.parse(expiration);
  if (!Number.isFinite(expiresAt)) throw new SiwePolicyError("siwe_malformed", "SIWE Expiration Time is not a date");
  if (now >= expiresAt) throw new SiwePolicyError("siwe_expired", "SIWE message has expired");

  const notBefore = singleField(lines, "Not Before");
  if (notBefore !== undefined) {
    const notBeforeAt = Date.parse(notBefore);
    if (!Number.isFinite(notBeforeAt)) throw new SiwePolicyError("siwe_malformed", "SIWE Not Before is not a date");
    if (now + NOT_BEFORE_SKEW_MS < notBeforeAt) {
      throw new SiwePolicyError("siwe_not_yet_valid", "SIWE message is not valid yet");
    }
  }
}

export interface VerifiedSiwe {
  address: string;
  nonce: string;
}

/**
 * Signature and nonce extraction only. Not a login check: use createSiweSession, or call checkSiwePolicy first.
 * The nonce is the message's own `Nonce: ` line of a `\n` split; a repeated one is malformed.
 */
export async function verifySiweMessage(
  message: string,
  signature: string,
): Promise<VerifiedSiwe> {
  const lines = message.split("\n");
  let claimed: string;
  try {
    claimed = getAddress((lines[1] ?? "").trim());
  } catch {
    throw new ServerAuthError("SIWE message is missing a valid address on line 2");
  }

  const nonce = singleField(lines, "Nonce")?.trim();
  if (!nonce) {
    throw new ServerAuthError("SIWE message is missing a Nonce line");
  }

  let recovered: string;
  try {
    recovered = await recoverMessageAddress({ message, signature: signature as Hex });
  } catch (error) {
    throw new ServerAuthError(
      `SIWE signature recovery failed: ${error instanceof Error ? error.message : String(error)}`,
    );
  }
  if (getAddress(recovered) !== claimed) {
    throw new ServerAuthError(
      `SIWE signature does not match message address (recovered ${recovered}, expected ${claimed})`,
    );
  }

  return { address: claimed, nonce };
}

export interface SessionToken {
  token: string;
  expiresIn: number;
}

export interface SessionClaims {
  sub: string;
  address: string;
  iat: number;
  exp: number;
}

export function issueSessionToken(
  address: string,
  secret: string,
  ttlSeconds = DEFAULT_SESSION_TTL_SECONDS,
): SessionToken {
  const normalized = getAddress(address);
  const now = Math.floor(Date.now() / 1000);
  const claims: SessionClaims = {
    sub: normalized,
    address: normalized,
    iat: now,
    exp: now + ttlSeconds,
  };
  return {
    token: signJwt({ alg: "HS256", typ: "JWT" }, claims, secret),
    expiresIn: ttlSeconds,
  };
}

export function verifySessionToken(token: string, secret: string): { address: string } {
  const claims = verifyJwt(token, secret);
  if (typeof claims.sub !== "string" || claims.sub === "") {
    throw new ServerAuthError("session token missing 'sub' claim");
  }
  return { address: claims.sub };
}

export interface CreateSiweSessionOptions {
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

export function createSiweSession(options: CreateSiweSessionOptions) {
  const nonceStore = options.nonceStore ?? new NonceStore();
  const sessionTtlSeconds = options.sessionTtlSeconds ?? DEFAULT_SESSION_TTL_SECONDS;
  // Resolved once, so a bad allowlist fails at construction, never at the first sign-in.
  const policy: SiwePolicy = { allowedOrigins: resolveAllowedOrigins(options.allowedOrigins) };

  return {
    issueNonce(address: string): string {
      return nonceStore.issue(address);
    },
    async verify(message: string, signature: string): Promise<SessionToken> {
      // Policy first: a message for another site or outside its validity window never spends a nonce.
      checkSiwePolicy(message, policy);
      const verified = await verifySiweMessage(message, signature);
      if (!nonceStore.validate(verified.address, verified.nonce)) {
        throw new ServerAuthError("nonce is invalid, expired, or already used");
      }
      return issueSessionToken(verified.address, options.jwtSecret, sessionTtlSeconds);
    },
    verifyToken(token: string): { address: string } {
      return verifySessionToken(token, options.jwtSecret);
    },
  };
}

function signJwt(header: object, payload: object, secret: string): string {
  const encodedHeader = base64UrlEncode(JSON.stringify(header));
  const encodedPayload = base64UrlEncode(JSON.stringify(payload));
  const signingInput = `${encodedHeader}.${encodedPayload}`;
  const signature = createHmac("sha256", secret).update(signingInput).digest();
  return `${signingInput}.${base64UrlEncode(signature)}`;
}

function verifyJwt(token: string, secret: string): SessionClaims {
  const parts = token.split(".");
  if (parts.length !== 3 || !parts[0] || !parts[1] || !parts[2]) {
    throw new ServerAuthError("session token is not a valid JWT");
  }

  const signingInput = `${parts[0]}.${parts[1]}`;
  const expected = createHmac("sha256", secret).update(signingInput).digest();
  const actual = base64UrlDecode(parts[2]);
  if (actual.length !== expected.length || !timingSafeEqual(actual, expected)) {
    throw new ServerAuthError("session token signature verification failed");
  }

  const claims = JSON.parse(base64UrlDecode(parts[1]).toString("utf8")) as SessionClaims;
  if (typeof claims.exp !== "number" || claims.exp <= Math.floor(Date.now() / 1000)) {
    throw new ServerAuthError("session token expired");
  }
  return claims;
}

function base64UrlEncode(value: string | Buffer): string {
  const buffer = typeof value === "string" ? Buffer.from(value, "utf8") : value;
  return buffer.toString("base64url");
}

function base64UrlDecode(value: string): Buffer {
  return Buffer.from(value, "base64url");
}
