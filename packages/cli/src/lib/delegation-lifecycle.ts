import type { AccountDelegationRecord, TinyCloudNode } from "@tinycloud/node-sdk";

/**
 * The node's exact-CID `/delegation/status` answer for a granted query row whose listed state may predate a renewal.
 * `active` carries the node's effective end (`null` when it gave none); `unconfirmed` is a read that failed, was
 * refused, or did not answer for this CID with active, expired or revoked.
 */
export type DelegationLifecycle =
  | { status: "active"; effectiveExpiry: Date | null }
  | { status: "expired" | "revoked" }
  | { status: "unconfirmed"; detail: string };

/** Status reads in flight at once while a listing is confirmed. */
const CONFIRM_CONCURRENCY = 4;

/**
 * A granted row the query lists as expired, or as active with its signed end passed. A renewal keeps a grant live
 * past its signed end, and the query does not reflect it; only the exact-CID status does.
 */
export function needsLifecycleConfirmation(
  record: Pick<AccountDelegationRecord, "direction" | "status" | "expiresAt">,
  now: number,
): boolean {
  if (record.direction !== "granted") return false;
  if (record.status === "expired") return true;
  const end = record.expiresAt?.getTime();
  return record.status === "active" && end !== undefined && !Number.isNaN(end) && end <= now;
}

/** The node's exact-CID status for one delegation. Only a well-formed answer for this CID confirms anything. */
export async function confirmLifecycle(
  node: Pick<TinyCloudNode, "getDelegationStatus">,
  cid: string,
): Promise<DelegationLifecycle> {
  try {
    const result = await node.getDelegationStatus(cid);
    if (!result.ok) return { status: "unconfirmed", detail: `the status read failed: ${result.error.code}` };
    if (result.data.cid !== cid) return { status: "unconfirmed", detail: "the node answered for another CID" };
    switch (result.data.status) {
      case "active": {
        const end = result.data.effective_expiry;
        return {
          status: "active",
          effectiveExpiry: typeof end === "number" && Number.isSafeInteger(end) ? new Date(end * 1000) : null,
        };
      }
      case "expired":
      case "revoked":
        return { status: result.data.status };
      default:
        return { status: "unconfirmed", detail: `the node reports it ${result.data.status}` };
    }
  } catch (error) {
    return { status: "unconfirmed", detail: `the status read failed: ${String(error)}` };
  }
}

/** Exact-CID status for each CID, at most CONFIRM_CONCURRENCY reads at a time. */
export async function confirmLifecycles(
  node: Pick<TinyCloudNode, "getDelegationStatus">,
  cids: readonly string[],
): Promise<Map<string, DelegationLifecycle>> {
  const unique = [...new Set(cids)];
  const confirmed = new Map<string, DelegationLifecycle>();
  let next = 0;
  const worker = async (): Promise<void> => {
    while (next < unique.length) {
      const cid = unique[next++]!;
      confirmed.set(cid, await confirmLifecycle(node, cid));
    }
  };
  await Promise.all(Array.from({ length: Math.min(CONFIRM_CONCURRENCY, unique.length) }, worker));
  return confirmed;
}
