import type { SenderShareRecord } from "./history.js";
import { createNativeShare, type NativeShareResult, type NativeSharingService } from "./native.js";

/**
 * The longest renewal window a share may opt into: 30 days from publication, the longest a
 * bearer link may last (`SHARE_ROOT_LINK_MAX_LIFETIME_MS`, the links service's `share` cap).
 */
export const SHARE_RENEWAL_MAX_MS = 30 * 86_400_000;

/**
 * A share's opt-in renewal, fixed when it is published. Until `renewUntil` its sharer may issue a
 * fresh link to the same content, ending no later than `renewUntil`. Shares publish without one:
 * renewal is off by default.
 */
export interface ShareRenewal {
  readonly renewUntil: string;
}

export type ShareRenewalErrorCode = "invalid-request" | "not-renewable" | "revoked" | "renewal-ended" | "lifetime-exceeds-cap";

export class ShareRenewalError extends Error {
  constructor(readonly code: ShareRenewalErrorCode, message: string) {
    super(message);
    this.name = "ShareRenewalError";
  }
}

/**
 * The renewal window for a share published at `publishedAt` that asks for `renewMs` of renewal.
 * The window counts from publication, is at most {@link SHARE_RENEWAL_MAX_MS}, and must end after
 * the share's first link does (otherwise it adds no time).
 */
export function shareRenewalWindow(input: { readonly publishedAt: Date; readonly expiresAt: Date; readonly renewMs: number }): ShareRenewal {
  const { publishedAt, expiresAt, renewMs } = input;
  if (!Number.isSafeInteger(renewMs) || renewMs <= 0) throw new ShareRenewalError("invalid-request", "share renewal must be a positive duration");
  if (renewMs > SHARE_RENEWAL_MAX_MS) throw new ShareRenewalError("lifetime-exceeds-cap", `share renewal can be at most ${SHARE_RENEWAL_MAX_MS / 86_400_000} days`);
  const renewUntil = publishedAt.getTime() + renewMs;
  if (!Number.isFinite(renewUntil) || !(renewUntil > expiresAt.getTime())) {
    throw new ShareRenewalError("invalid-request", "share renewal must be longer than the share's lifetime: it counts from publication, so a shorter one adds no time");
  }
  return { renewUntil: new Date(renewUntil).toISOString() };
}

function isBearer(record: Pick<SenderShareRecord, "targetKind" | "recipientMatcher">): boolean {
  return (record.targetKind ?? (record.recipientMatcher.kind === "bearer" ? "bearer" : "addressed")) === "bearer";
}

/**
 * When a renewed link for `record` ends: `expiresAt` when given, else the share's first lifetime from `now`, never past
 * the record's renewal window. Only an unrevoked bearer share published with a renewal window renews. Addressed
 * (Policy/v3) shares sign their expiry into the policy, envelope, roots and short link, so they are published again.
 */
export function planShareRenewal(
  record: Pick<SenderShareRecord, "targetKind" | "recipientMatcher" | "revokedAt" | "registeredAt" | "expiresAt" | "renewal">,
  input: { readonly now: Date; readonly expiresAt?: Date },
): Date {
  if (!isBearer(record)) throw new ShareRenewalError("not-renewable", "only link shares renew; publish an addressed share again");
  if (record.renewal === undefined) throw new ShareRenewalError("not-renewable", "this share was published without renewal; publish it again");
  if (record.revokedAt !== undefined) throw new ShareRenewalError("revoked", "this share was revoked");
  const now = input.now.getTime();
  const renewUntil = Date.parse(record.renewal.renewUntil);
  if (!Number.isFinite(renewUntil)) throw new ShareRenewalError("invalid-request", "share renewal window is invalid");
  if (renewUntil <= now) throw new ShareRenewalError("renewal-ended", "this share's renewal window has ended; publish it again");
  let end: number;
  if (input.expiresAt !== undefined) {
    end = input.expiresAt.getTime();
    if (!Number.isFinite(end) || end <= now) throw new ShareRenewalError("invalid-request", "a renewed link must end in the future");
    if (end > renewUntil) throw new ShareRenewalError("lifetime-exceeds-cap", `a renewed link can end no later than ${record.renewal.renewUntil}`);
  } else {
    const lifetime = Date.parse(record.expiresAt) - Date.parse(record.registeredAt);
    end = Math.min(now + (Number.isFinite(lifetime) && lifetime > 0 ? lifetime : SHARE_RENEWAL_MAX_MS), renewUntil);
  }
  if (end - now > SHARE_RENEWAL_MAX_MS) throw new ShareRenewalError("lifetime-exceeds-cap", `a renewed link can last at most ${SHARE_RENEWAL_MAX_MS / 86_400_000} days`);
  return new Date(end);
}

/**
 * Renew a native bearer share as its sharer: issue a fresh terminal link to the same content from the sharer's own
 * authority (`sharing` is the sharer's signed-in SharingService), ending as {@link planShareRenewal} allows. The old
 * link is unchanged and ends at its signed expiry; recipients keep checking each link's signed expiry. The result is a
 * new history record for the new link (its own share id, revocable on its own) carrying the same renewal window.
 *
 * Renewal is the sharer's alone: a recipient holds only a link key whose delegation is terminal and names no
 * `tinycloud.delegation/renew`, so it can neither issue a longer link nor delegate the one it has.
 */
export async function renewNativeShare(
  sharing: NativeSharingService,
  record: SenderShareRecord,
  input: { readonly viewerOrigin: string; readonly now?: Date; readonly expiresAt?: Date },
): Promise<{ readonly share: NativeShareResult; readonly record: SenderShareRecord }> {
  const now = input.now ?? new Date();
  const expiresAt = planShareRenewal(record, { now, ...(input.expiresAt === undefined ? {} : { expiresAt: input.expiresAt }) });
  if (record.resource.kind !== "exact") throw new ShareRenewalError("not-renewable", "only a single-file link share renews");
  const share = await createNativeShare(sharing, { path: record.resource.path, expiresAt, viewerOrigin: input.viewerOrigin });
  if (share.spaceId !== record.target.spaceId) throw new Error("renewed link authority does not match the shared space");
  const { revokedAt: _revoked, deliveredRecipients: _delivered, proofs: _proofs, provenance: _provenance, ...kept } = record;
  return {
    share,
    record: {
      ...kept,
      shareId: share.delegationCid,
      enforcementDelegationCid: share.delegationCid,
      link: share.url,
      registeredAt: now.toISOString(),
      expiresAt: share.expiresAt.toISOString(),
      renewedFrom: record.shareId,
    },
  };
}
