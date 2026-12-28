/**
 * Single-approval OAuth helpers for hosted MCP servers (TC-2170):
 *  - `createSessionKeyRequestVerifier`: verifies the 60s JWT OpenKey sends to
 *    `POST <surface>/oauth/session-key`, signed by OpenKey's own JWKS key and scoped to
 *    `typ: "tinycloud-mcp-session-key+jwt"` + exact resource audience.
 *  - `createOAuthGrantPuller`: pulls the signed bootstrap delegation (and optional renewal lease)
 *    from OpenKey's `POST /api/oauth/resource/mcp-grant` using the same confidential resource
 *    server credentials already configured for token introspection.
 */
import { boundedResponseBytes } from "@tinycloud/sdk-core/registry-publication";
import { parseApprovalRenewal, type ApprovalRenewal } from "@tinycloud/share-envelope/links";
import { createRemoteJWKSet, jwtVerify } from "jose";

export const MCP_OAUTH_SESSION_KEY_JWT_TYP = "tinycloud-mcp-session-key+jwt";
const DEFAULT_GRANT_PULL_TIMEOUT_MS = 3_000;
const MAX_GRANT_RESPONSE_BYTES = 256 * 1024;

export interface SessionKeyVerifierConfig {
  readonly issuer: string;
  readonly audience: string;
  readonly jwksUri: string;
}

/** Whom a session key is asked for: one person, one MCP app (its OAuth client), one address. */
export interface SessionKeySubject {
  readonly subject: string;
  readonly clientId: string;
  readonly audience: string;
}

export interface SessionKeyRequestVerifier {
  readonly verify: (token: string) => Promise<SessionKeySubject>;
}

export function createSessionKeyRequestVerifier(config: SessionKeyVerifierConfig): SessionKeyRequestVerifier {
  const jwks = createRemoteJWKSet(new URL(config.jwksUri));
  return {
    async verify(token) {
      const { payload } = await jwtVerify(token, jwks, {
        issuer: config.issuer,
        audience: config.audience,
      });
      if (payload.typ !== MCP_OAUTH_SESSION_KEY_JWT_TYP) {
        throw new Error("Unexpected JWT typ for MCP session-key lookup.");
      }
      if (typeof payload.sub !== "string" || payload.sub.length === 0) {
        throw new Error("The OpenKey session-key JWT is missing a subject.");
      }
      // The same value as `azp` in the MCP app's access tokens: the key belongs to that app's connection.
      if (typeof payload.client_id !== "string" || payload.client_id.length === 0) {
        throw new Error("The OpenKey session-key JWT is missing a client.");
      }
      if (typeof payload.exp !== "number") {
        throw new Error("The OpenKey session-key JWT is missing an expiry.");
      }
      if (payload.aud !== config.audience) throw new Error("The OpenKey session-key JWT must name this address alone.");
      return { subject: payload.sub, clientId: payload.client_id, audience: payload.aud };
    },
  };
}

export interface OAuthGrantPullConfig {
  readonly endpoint: string;
  readonly clientId: string;
  readonly clientSecret: string;
  readonly authMethod: "basic" | "post";
  readonly timeoutMs?: number;
  readonly fetch?: typeof fetch;
}

export interface PulledOAuthGrant {
  /** Whom the grant was approved for: the person, the MCP app and the address, as OpenKey names them. */
  readonly subject: string;
  readonly clientId: string;
  readonly audience: string;
  readonly ownerDid: string;
  readonly delegation: Record<string, unknown>;
  readonly renewal?: ApprovalRenewal;
}

export interface OAuthGrantPuller {
  readonly pull: (accessToken: string, sessionDid: string) => Promise<PulledOAuthGrant | null>;
}

export function deriveOAuthGrantEndpoint(introspectionEndpoint: string): string {
  return new URL("./mcp-grant", introspectionEndpoint).toString();
}

export function createOAuthGrantPuller(config: OAuthGrantPullConfig): OAuthGrantPuller {
  const doFetch = config.fetch ?? fetch;
  const timeoutMs = config.timeoutMs ?? DEFAULT_GRANT_PULL_TIMEOUT_MS;

  return {
    async pull(accessToken: string, sessionDid: string): Promise<PulledOAuthGrant | null> {
      const headers: Record<string, string> = {
        accept: "application/json",
        "content-type": "application/x-www-form-urlencoded",
      };
      const body = new URLSearchParams({ token: accessToken, session_did: sessionDid });
      if (config.authMethod === "basic") {
        const encode = (value: string) => encodeURIComponent(value).replace(/%20/g, "+");
        headers.authorization = `Basic ${Buffer.from(`${encode(config.clientId)}:${encode(config.clientSecret)}`, "utf8").toString("base64")}`;
      } else {
        body.set("client_id", config.clientId);
        body.set("client_secret", config.clientSecret);
      }

      try {
        const response = await doFetch(config.endpoint, {
          method: "POST",
          headers,
          body: body.toString(),
          redirect: "error",
          signal: AbortSignal.timeout(timeoutMs),
        });
        if (!response.ok) return null;
        const bytes = await boundedResponseBytes(response, MAX_GRANT_RESPONSE_BYTES);
        if (bytes === null || bytes.byteLength === 0) return null;
        const parsed = JSON.parse(Buffer.from(bytes).toString("utf8")) as Record<string, unknown>;
        if (parsed.granted !== true) return null;
        if (typeof parsed.ownerDid !== "string" || parsed.ownerDid.length === 0) return null;
        if (typeof parsed.sub !== "string" || typeof parsed.client_id !== "string" || typeof parsed.aud !== "string") return null;
        if (!parsed.delegation || typeof parsed.delegation !== "object" || Array.isArray(parsed.delegation)) {
          return null;
        }
        let renewal: ApprovalRenewal | undefined;
        if (parsed.renewal !== undefined && parsed.renewal !== null) {
          renewal = parseApprovalRenewal(parsed.renewal);
        }
        return {
          subject: parsed.sub,
          clientId: parsed.client_id,
          audience: parsed.aud,
          ownerDid: parsed.ownerDid,
          delegation: parsed.delegation as Record<string, unknown>,
          ...(renewal === undefined ? {} : { renewal }),
        };
      } catch {
        return null;
      }
    },
  };
}
