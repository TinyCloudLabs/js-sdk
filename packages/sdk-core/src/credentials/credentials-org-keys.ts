import type { IssuerVerificationKey } from "./types";

/**
 * The keys credentials.org signs with, pinned: the one list every check in this SDK uses. Frozen throughout.
 *
 * All entries share one kid, and each counts only from its `validFrom` up to but not including its `validUntil`, a whole second.
 * To check a credential presented now, ask `credentialsOrgKeyAt`. The list itself is for a check that is set up once for several
 * keys, or that replays a past event at the time recorded for it, such as an old join in a room. An ended key stays listed: past
 * events still need it.
 */
export const CREDENTIALS_ORG_KEYS: readonly IssuerVerificationKey[] = Object.freeze(
  [
    { x: "eEJI4xEobto4HtQ7Pg9R1vBOwcpfGRTlXDG5QfqLnGQ", validFrom: "2020-01-01T00:00:00Z", validUntil: "2026-12-29T14:00:00Z" },
    { x: "5HSkr4xlkSPLT-_rmQd472XYMjXcol7uWJtmetjkXhA", validFrom: "2026-12-29T14:00:00Z", validUntil: "2100-01-01T00:00:00Z" },
  ].map(({ x, validFrom, validUntil }) =>
    Object.freeze({
      kid: "did:web:issuer.credentials.org#controller",
      alg: "EdDSA" as const,
      jwk: Object.freeze({ kty: "OKP" as const, crv: "Ed25519" as const, x }),
      validFrom,
      validUntil,
    }),
  ),
);
