import { principalDidEquals, type AccountDelegationRecord, type TinyCloudNode } from "@tinycloud/node-sdk";
import type { FeedDatabase } from "@tinycloud/sdk-services/feed";
import { ExitCode } from "../config/constants.js";
import { CLIError, cliErrorFromService, wrapError } from "../output/errors.js";
import { safeInline } from "../output/safe-text.js";

interface GrantOutcome {
  cid: string;
  expiresAt: string | null;
  status: "revoked" | "already_revoked" | "expired" | "not_found" | "not_revoked";
  code?: string;
  reason?: string;
}

interface FeedDisconnectResult {
  agentId: string;
  // These fields describe the grant recorded in the registry, not the whole result.
  cid?: string;
  revoked: boolean;
  nodeHadNoGrant?: true;
  removed: boolean;
  complete: boolean;
  grants: GrantOutcome[];
  notes: string[];
}

interface DisconnectOptions {
  space: string;
  query: TinyCloudNode["delegationManager"]["query"];
  accountList: boolean;
  revoke(cid: string): Promise<void>;
}

function readAuthorization(value: string | undefined) {
  try {
    const parsed: unknown = value === undefined ? undefined : JSON.parse(value);
    if (!parsed || typeof parsed !== "object" || !("cid" in parsed) || typeof parsed.cid !== "string" || !parsed.cid) return;
    return {
      cid: parsed.cid,
      issuer: "delegatorDID" in parsed && typeof parsed.delegatorDID === "string" ? parsed.delegatorDID : undefined,
      expiresAt: "expiry" in parsed && typeof parsed.expiry === "string" && Number.isFinite(Date.parse(parsed.expiry))
        ? new Date(parsed.expiry).toISOString() : null,
    };
  } catch {
    return undefined;
  }
}

export async function disconnectFeedAgent(
  registry: FeedDatabase, agentId: string, signerDid: string, { space, query, accountList, revoke }: DisconnectOptions,
): Promise<{ result: FeedDisconnectResult; failure?: CLIError }> {
  const found = await registry.query<string>(
    "SELECT agent_did, output_resource, response_resource, authorization_json FROM feed_agents WHERE agent_id = ?", [agentId],
  );
  if (!found.ok && !/no such table/i.test(found.error.message)) throw cliErrorFromService(found.error);
  const row = found.ok ? found.data.rows[0] : undefined;
  const authorization = row?.[3];
  let binding = row;
  if (!binding) {
    // The binding outlives the registry row and keeps retries scoped to the same DID and resources.
    const reserved = await registry.query<string>(
      "SELECT agent_did, output_resource, response_resource FROM feed_agent_bindings WHERE agent_id = ?", [agentId],
    );
    if (!reserved.ok && !/no such table/i.test(reserved.error.message)) throw cliErrorFromService(reserved.error);
    binding = reserved.ok ? reserved.data.rows[0] : undefined;
  }
  if (!binding) {
    throw new CLIError("FEED_AGENT_NOT_FOUND", `No agent is connected under the feed token "${agentId}". Nothing was changed.`, ExitCode.NOT_FOUND);
  }

  const [did, output, responses] = binding;
  const feedResources = new Set([`${space}/sql/${output}`, `${space}/sql/${responses}`, `${space}/hooks/sql/${responses}`]);
  const latest = readAuthorization(authorization);
  const candidates = new Map<string, AccountDelegationRecord | undefined>();
  if (latest) candidates.set(latest.cid, undefined);
  const notes: string[] = [];
  let failure: CLIError | undefined;

  // Listing this key's grants needs no additional authority. Account listing is supplementary:
  // it can expose grants from other sign-in keys only where existing account permissions and indexing allow it.
  for (const direction of accountList ? ["issued", "granted"] as const : ["issued"] as const) {
    const seen = new Set<string>();
    let cursor: string | undefined;
    do {
      const page = await query({ direction, space, limit: 100, cursor });
      if (!page.ok || (page.data.nextCursor !== undefined && seen.has(page.data.nextCursor))) {
        const source = direction === "issued" ? "this sign-in key's" : "the account's";
        const reason = !page.ok ? page.error.code : "INVALID_CURSOR";
        notes.push(`Could not finish listing ${source} grants (${reason}). Other grants may remain.`);
        failure ??= new CLIError("FEED_GRANT_LIST_INCOMPLETE", `Could not finish listing ${source} grants. Run feed disconnect again.`,
          !page.ok && page.error.code !== "UNSUPPORTED_OPERATION" ? cliErrorFromService(page.error).exitCode : ExitCode.NODE_ERROR);
        break;
      }
      for (const grant of page.data.items) {
        if (grant.cid === latest?.cid || (principalDidEquals(grant.delegateDid, did) && grant.resources.length > 0 &&
          grant.resources.every(({ resource }) => feedResources.has(resource)))) {
          candidates.set(grant.cid, grant);
        }
      }
      cursor = page.data.nextCursor;
      if (cursor !== undefined) seen.add(cursor);
    } while (cursor !== undefined);
  }
  notes.push("Grants issued with other sign-in keys may not be visible. Separate permissions are not changed.");
  if (row && !latest) {
    const message = "The Feed registry entry has no readable grant ID. Its access and expiry could not be confirmed.";
    notes.push(message);
    failure ??= new CLIError("FEED_GRANT_UNREADABLE", message);
  }

  const grants: GrantOutcome[] = [];
  for (const [cid, grant] of candidates) {
    const recorded = cid === latest?.cid ? latest : undefined;
    const expiresAt = grant ? grant.expiresAt?.toISOString() ?? null : recorded?.expiresAt ?? null;
    const outcome = { cid, expiresAt };
    if (grant?.status === "revoked" || grant?.status === "ancestor_revoked" || grant?.status === "expired") {
      grants.push({ ...outcome, status: grant.status === "expired" ? "expired" : "already_revoked" });
      continue;
    }
    try {
      await revoke(cid);
      grants.push({ ...outcome, status: "revoked" });
    } catch (error) {
      const cause = wrapError(error);
      if (cause.code === "TARGET_NOT_FOUND" && grant === undefined) {
        grants.push({ ...outcome, status: "not_found" });
        continue;
      }
      const issuer = grant?.delegatorDid ?? recorded?.issuer;
      const reason = cause.code === "REVOKE_UNAUTHORIZED"
        ? issuer && !principalDidEquals(issuer, signerDid) ? "Issued with a different sign-in key." : "The node refused cancellation with this sign-in key."
        : `The node did not confirm cancellation (${cause.code}).`;
      grants.push({ ...outcome, status: "not_revoked", code: cause.code, reason });
      failure ??= new CLIError(cause.code, reason, cause.exitCode);
    }
  }

  let removed = !row;
  if (row && !failure) {
    // Don't remove a connection that was replaced after this command read it.
    const deletion = await registry.execute("DELETE FROM feed_agents WHERE agent_id = ? AND authorization_json = ?", [agentId, authorization!]);
    if (!deletion.ok) {
      failure = cliErrorFromService(deletion.error);
    } else if (deletion.data.changes === 1) {
      removed = true;
    } else {
      const current = await registry.query<string>("SELECT authorization_json FROM feed_agents WHERE agent_id = ?", [agentId]);
      if (!current.ok) failure = cliErrorFromService(current.error);
      else if (current.data.rows.length === 0) removed = true;
      else {
        const message = "The Feed connection changed during disconnect. Run feed disconnect again.";
        failure = new CLIError("FEED_CONNECTION_CHANGED", message);
        const replacement = readAuthorization(current.data.rows[0]?.[0]);
        if (replacement) grants.push({ cid: replacement.cid, expiresAt: replacement.expiresAt, status: "not_revoked", code: failure.code, reason: message });
      }
    }
    if (failure) notes.push(failure.code === "FEED_CONNECTION_CHANGED" ? failure.message : "Could not confirm removal of the Feed registry entry.");
  }
  if (grants.some(({ status }) => status === "revoked" || status === "already_revoked")) {
    notes.push("Already-open notification streams can signal until their tickets expire (at most the node's configured limit, 5 minutes by default). These streams do not grant Feed reads or writes.");
  }
  const latestStatus = latest && grants.find(({ cid }) => cid === latest.cid)?.status;
  return {
    result: {
      agentId, ...(latest ? { cid: latest.cid } : {}), revoked: latestStatus === "revoked" || latestStatus === "already_revoked",
      ...(latestStatus === "not_found" ? { nodeHadNoGrant: true } : {}), removed, complete: failure === undefined, grants, notes,
    },
    failure,
  };
}

export function formatFeedDisconnect({ agentId, complete, removed, grants, notes }: FeedDisconnectResult): string {
  const labels = { revoked: "Cancelled", already_revoked: "Already cancelled", expired: "Expired", not_found: "Not on this node" };
  return [
    complete ? `Disconnected ${agentId}. No known Feed grants remain.` : `Disconnect incomplete for ${agentId}.`,
    ...grants.map(({ cid, status, expiresAt, reason }) => status === "not_revoked"
      ? `${safeInline(cid)}: Not cancelled. ${reason} Access may remain ${expiresAt ? `until ${expiresAt}` : "(expiry unknown)"}.`
      : `${safeInline(cid)}: ${labels[status]}${status === "expired" && expiresAt ? ` at ${expiresAt}` : ""}.`),
    removed ? "Feed registry entry is absent." : "Feed registry entry was kept.",
    ...notes,
  ].join("\n");
}
