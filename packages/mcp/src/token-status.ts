import { createHash } from "node:crypto";

import { decodeJwt } from "jose";

/** What OpenKey's RFC 7662 token introspection says about one access token. */
export type TokenStatus = "active" | "inactive" | "unknown";

export interface TokenStatusConfig {
  /** OpenKey's resource-server introspection endpoint (`TC_MCP_INTROSPECTION_URL`). */
  readonly endpoint: string;
  /** The resource URL (JWT audience) this checker serves; an active answer must name it. */
  readonly resourceUrl: string;
  readonly clientId: string;
  readonly clientSecret: string;
  /** How the confidential client authenticates: `client_secret_basic` or `client_secret_post`. */
  readonly authMethod: "basic" | "post";
  readonly timeoutMs?: number;
  /**
   * Test seams. `now` is the wall clock, compared with the token's `exp`;
   * `monotonicNow` measures the 30 s and 60 s windows and defaults to
   * `performance.now` (to `now` when only `now` is given).
   */
  readonly fetch?: typeof fetch;
  readonly now?: () => number;
  readonly monotonicNow?: () => number;
  readonly log?: (message: string) => void;
}

export interface TokenStatusChecker {
  /** Ask OpenKey whether `token` is still active. Never throws. */
  readonly tokenStatus: (token: string) => Promise<TokenStatus>;
  /** The same question asked now, whatever was answered before; `unknown` once the token has expired. Never throws. */
  readonly tokenStatusNow: (token: string) => Promise<TokenStatus>;
  /**
   * Whether an `unknown` status may still be accepted for this token: only a
   * token that OpenKey itself answered active to this process, only while the
   * token has not expired, and only for the 60 s after that answer, whatever
   * the token's lifetime. A token never confirmed active, or one answered
   * inactive, is refused, and nothing is tolerated while OpenKey is refusing
   * the client credentials.
   */
  readonly toleratesUnknown: (token: string) => boolean;
}

/** What one introspection call concluded; `credentials` and `mismatch` are not answers about the token. */
type Outcome = TokenStatus | "credentials" | "mismatch";

const ACTIVE_CACHE_MS = 30_000;
/**
 * How long after OpenKey last answered a token active an `unknown` answer is
 * still tolerated. A fixed window, independent of the token's lifetime: a token
 * revoked while introspection is unavailable stops working within this time.
 */
const UNKNOWN_TOLERANCE_MS = 60_000;
const DEFAULT_TOKEN_LIFETIME_SECONDS = 300;
const DEFAULT_TIMEOUT_MS = 3_000;
const MAX_CACHED_TOKENS = 10_000;

export function createTokenStatusChecker(config: TokenStatusConfig): TokenStatusChecker {
  const doFetch = config.fetch ?? fetch;
  const clock = config.now ?? Date.now;
  // The windows are measured on a clock a wall-clock step cannot move back; `exp` is compared on the wall clock.
  // `performance.now` does not count a host suspend on Linux, so a suspend can stretch a window in real
  // time; the wall-clock `exp` check still bounds it.
  const monotonic = config.monotonicNow ?? (config.now ?? (() => performance.now()));
  const log = config.log ?? ((message: string) => void process.stderr.write(`[tinycloud-mcp-http] ${message}\n`));
  const timeoutMs = config.timeoutMs ?? DEFAULT_TIMEOUT_MS;
  /** token hash -> expiry (ms) of an inactive token; inactive is final. */
  const inactive = new Map<string, number>();
  /** token hash -> end (ms) of the active window. */
  const active = new Map<string, number>();
  const inFlight = new Map<string, Promise<TokenStatus>>();
  /**
   * token hash -> when the question OpenKey last answered active was asked (monotonic clock),
   * and the token's expiry (wall clock, ms).
   */
  const confirmedActive = new Map<string, { at: number; expiresAt: number }>();
  /** Set while OpenKey refuses the client credentials; cleared by the next answer about a token. */
  let credentialsRefused = false;

  async function introspect(token: string): Promise<Outcome> {
    const headers: Record<string, string> = {
      accept: "application/json",
      "content-type": "application/x-www-form-urlencoded",
    };
    const body = new URLSearchParams({ token, token_type_hint: "access_token" });
    if (config.authMethod === "basic") {
      const encode = (value: string) => encodeURIComponent(value).replace(/%20/g, "+");
      const credentials = `${encode(config.clientId)}:${encode(config.clientSecret)}`;
      headers.authorization = `Basic ${Buffer.from(credentials).toString("base64")}`;
    } else {
      body.set("client_id", config.clientId);
      body.set("client_secret", config.clientSecret);
    }
    try {
      const response = await doFetch(config.endpoint, {
        method: "POST",
        headers,
        body,
        redirect: "error",
        signal: AbortSignal.timeout(timeoutMs),
      });
      if (response.status === 401) return "credentials";
      if (response.status !== 200) return "unknown";
      const result: unknown = await response.json();
      if (typeof result !== "object" || result === null || !("active" in result)) return "unknown";
      if (result.active === false) return "inactive";
      if (result.active !== true) return "unknown";
      return answerMatchesToken(Object.fromEntries(Object.entries(result)), token, config.resourceUrl)
        ? "active"
        : "mismatch";
    } catch {
      return "unknown";
    }
  }

  async function query(key: string, token: string): Promise<TokenStatus> {
    // The confirmation counts from when OpenKey was asked: its decision is no newer than that.
    const askedAt = monotonic();
    const outcome = await introspect(token);
    if (outcome === "credentials") {
      if (!credentialsRefused) {
        log("OpenKey token introspection refused the MCP client credentials (401); token checks fail closed until it accepts them.");
      }
      credentialsRefused = true;
      return "unknown";
    }
    if (outcome === "unknown") return outcome;
    const now = clock();
    prune(now, monotonic());
    if (outcome === "mismatch") {
      // The answer describes some other token: refused like an inactive one, but it
      // is not an answer about this token and confirms nothing.
      inactive.set(key, tokenExpiryMs(token, now));
      confirmedActive.delete(key);
      return "inactive";
    }
    credentialsRefused = false;
    if (outcome === "inactive") {
      inactive.set(key, tokenExpiryMs(token, now));
      confirmedActive.delete(key);
    } else {
      active.set(key, askedAt + ACTIVE_CACHE_MS);
      // Delete first so a re-confirmed token moves to the newest slot of the map.
      confirmedActive.delete(key);
      confirmedActive.set(key, { at: askedAt, expiresAt: tokenExpiryMs(token, now) });
    }
    return outcome;
  }

  /** `now` is the wall clock (compared with `exp`), `elapsed` the monotonic clock (the windows). */
  function prune(now: number, elapsed: number): void {
    for (const [key, until] of active) if (until <= elapsed) active.delete(key);
    for (const [key, until] of inactive) if (until <= now) inactive.delete(key);
    // A confirmation older than the tolerance can never be used again.
    for (const [key, entry] of confirmedActive) {
      if (entry.expiresAt <= now || elapsed - entry.at >= UNKNOWN_TOLERANCE_MS) confirmedActive.delete(key);
    }
    // An evicted entry costs one more introspection for that token; an evicted
    // confirmation means that token is refused while OpenKey cannot answer.
    for (const cache of [active, inactive, confirmedActive]) {
      while (cache.size >= MAX_CACHED_TOKENS) {
        const oldest = cache.keys().next().value;
        if (oldest === undefined) break;
        cache.delete(oldest);
      }
    }
  }

  return {
    async tokenStatusNow(token) {
      if (tokenExpiryMs(token, clock()) <= clock()) return "unknown";
      return query(createHash("sha256").update(token).digest("hex"), token);
    },
    async tokenStatus(token) {
      const key = createHash("sha256").update(token).digest("hex");
      const now = clock();
      const elapsed = monotonic();
      const inactiveUntil = inactive.get(key);
      if (inactiveUntil !== undefined && inactiveUntil > now) return "inactive";
      const activeUntil = active.get(key);
      if (activeUntil !== undefined && activeUntil > elapsed) return "active";
      const pending = inFlight.get(key);
      if (pending !== undefined) return pending;
      const asking = query(key, token).finally(() => inFlight.delete(key));
      inFlight.set(key, asking);
      return asking;
    },
    toleratesUnknown(token) {
      if (credentialsRefused) return false;
      const confirmed = confirmedActive.get(createHash("sha256").update(token).digest("hex"));
      if (confirmed === undefined) return false;
      return confirmed.expiresAt > clock() && monotonic() - confirmed.at < UNKNOWN_TOLERANCE_MS;
    },
  };
}

/**
 * An `active` answer must describe the token that was asked about: `sub` and
 * `client_id` equal `sub` and `azp` of the already verified JWT, and `aud` is a
 * non-empty subset of the JWT's audiences that includes `resourceUrl` (OpenKey
 * answers only with the audiences the resource server may know, while the JWT
 * can carry more, e.g. its userinfo endpoint).
 */
function answerMatchesToken(answer: Record<string, unknown>, token: string, resourceUrl: string): boolean {
  const jwt = claims(token);
  if (typeof jwt.sub === "string" && answer.sub !== jwt.sub) return false;
  if (typeof jwt.azp !== "string" || jwt.azp.length === 0 || answer.client_id !== jwt.azp) return false;
  if (jwt.aud === undefined) return true;
  const answered = audienceList(answer.aud);
  const signed = audienceList(jwt.aud);
  return answered.length > 0 && answered.includes(resourceUrl) && answered.every((entry) => signed.includes(entry));
}

/** An `aud` value (string or array) as a list; a missing or malformed one is empty. */
function audienceList(value: unknown): string[] {
  const list = typeof value === "string" ? [value] : value;
  return Array.isArray(list) && list.every((entry) => typeof entry === "string") ? list : [];
}

function tokenExpiryMs(token: string, now: number): number {
  const exp = claims(token).exp;
  return typeof exp === "number" ? exp * 1000 : now + DEFAULT_TOKEN_LIFETIME_SECONDS * 1000;
}

function claims(token: string): ReturnType<typeof decodeJwt> {
  try {
    return decodeJwt(token);
  } catch {
    return {};
  }
}
