/**
 * Renewed authority of an additional (runtime) delegation past its signed end (TC-4600).
 *
 * Loaded only when a stored delegation carries an owner renewal lease and its signed expiry has passed, so the web
 * bundle never ships it on the normal path. Mirrors the session's renewal restore: the owner-signed lease must renew
 * exactly this proofless owner-signed grant, the node's live status must report it active, and every admitted renewal
 * stamp is verified independently. Node-reported expiry only ever shortens the result.
 */
import { parseSignedSiweCacao, principalDidEquals } from "@tinycloud/sdk-core";
import type { RenewalNodeIdentity, RenewalStampHistoryEntry, VerifiedRenewalHistory } from "@tinycloud/sdk-core/delegations/renewal";

/** The node calls renewal verification needs; `TinyCloudNode` provides both. */
export interface RuntimeRenewalSource {
  renewalNodeIdentity(): Promise<RenewalNodeIdentity>;
  /** Drops identities verified before a renewal key or signature failed to verify. */
  retireNodeDiscovery?(): void;
  getDelegationStatus(cid: string): Promise<
    | { ok: true; data: {
      exists?: boolean; active?: boolean; revoked?: boolean; expired?: boolean;
      effective_expiry?: number | null; renewal_history?: readonly RenewalStampHistoryEntry[];
    } }
    | { ok: false; error: unknown }
  >;
}

export interface RenewedRuntimeDelegation {
  /** The grant's CID, bound to `authorization` by the caller. */
  readonly cid: string;
  /** The grant's signed CACAO bytes (no `Bearer ` prefix). */
  readonly authorization: string;
  /** The owner that signed the grant (`did:pkh:...`). */
  readonly ownerDid: string;
}

/**
 * The node-verified end of a renewed runtime delegation, as a Date strictly in the future. Throws the typed renewal
 * refusals (`RENEWAL_LEASE_EXPIRED`, `RENEWAL_AUTHORITY_INACTIVE`, `RENEWAL_RENEWER_CHANGED`) when the lease ended, was
 * stopped or names another renewer, and a plain error when the lease does not renew exactly this grant.
 */
export async function renewedRuntimeDelegationExpiry(
  node: RuntimeRenewalSource,
  grant: RenewedRuntimeDelegation,
  leaseAuthorization: string,
): Promise<Date> {
  const { verifyRenewalHistory, RenewalLeaseExpiredError, RenewalAuthorityInactiveError, RenewalRenewerChangedError } =
    await import("@tinycloud/sdk-core/delegations/renewal");
  const original = await parseSignedSiweCacao(grant.authorization.replace(/^Bearer\s+/i, ""), grant.cid);
  const lease = await parseSignedSiweCacao(leaseAuthorization.replace(/^Bearer\s+/i, ""));
  const resource = lease.attenuation[`urn:cid:${original.cid}`];
  const caveats = resource?.["tinycloud.delegation/renew"];
  if (
    !principalDidEquals(original.issuer, grant.ownerDid)
    || !principalDidEquals(lease.issuer, original.issuer)
    || original.proofs.length !== 0 || lease.proofs.length !== 0
    || original.expiresAt === undefined || lease.expiresAt === undefined
    || Object.keys(lease.attenuation).length !== 1
    || !resource || Object.keys(resource).length !== 1
    || !Array.isArray(caveats) || caveats.length !== 1
    || typeof caveats[0] !== "object" || caveats[0] === null
    || Array.isArray(caveats[0]) || Object.keys(caveats[0]).length !== 0
  ) {
    throw new Error("Renewal lease does not authorize only this delegation");
  }
  const identity = await node.renewalNodeIdentity();
  if (lease.audience !== identity.renewerDid) {
    node.retireNodeDiscovery?.();
    throw new RenewalRenewerChangedError();
  }
  const now = Math.floor(Date.now() / 1000);
  const leaseExpiresAt = Math.floor(Date.parse(lease.expiresAt) / 1000);
  if (!Number.isSafeInteger(leaseExpiresAt) || leaseExpiresAt <= now) throw new RenewalLeaseExpiredError();
  const status = await node.getDelegationStatus(original.cid);
  if (!status.ok) throw status.error;
  const data = status.data;
  if (
    !data.exists || !data.active || data.revoked || data.expired
    || typeof data.effective_expiry !== "number" || !Number.isSafeInteger(data.effective_expiry)
  ) {
    throw new RenewalAuthorityInactiveError();
  }
  let verified: VerifiedRenewalHistory;
  try {
    verified = verifyRenewalHistory({
      originalCid: original.cid,
      leaseCid: lease.cid,
      leaseExpiresAt,
      ancestorEffectiveExpiry: data.effective_expiry,
      nodeIdentity: identity,
      history: data.renewal_history ?? [],
      now,
    });
  } catch (error) {
    node.retireNodeDiscovery?.();
    throw error;
  }
  const end = new Date(verified.effectiveExpiry * 1000);
  if (!Number.isFinite(end.getTime()) || end.getTime() <= Date.now()) throw new RenewalAuthorityInactiveError();
  return end;
}
