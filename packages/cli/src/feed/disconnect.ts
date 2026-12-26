import { CAPABILITY_REGISTRY, isCapabilitySubset, parsePkhDid, parseSignedCompactUcanAttenuation, principalDid, spaceIdsEqual } from "@tinycloud/sdk-core";
import { signedCompactUcanExpiry, type AccountDelegationRecord, type TinyCloudNode } from "@tinycloud/node-sdk";
import type { FeedDatabase } from "@tinycloud/sdk-services/feed";
import { ExitCode } from "../config/constants.js";
import { CLIError, cliErrorFromService, wrapError } from "../output/errors.js";
import { safeInline } from "../output/safe-text.js";
import { feedAgentPermissions } from "./connection.js";

const MAX_PAGES = 16;
const MAX_CANCELLATION_ROUNDS = 3;
const RECONNECTING = "A new connection for this agent is being made right now. Stop whatever is running feed connect for it, then run feed disconnect again.";
const USE_CONNECT_PROFILE = "Run feed disconnect with the profile that ran feed connect.";
const REPLACED_KEY_NOTE = "Access given with a replaced sign-in key may not appear in these checks. This key can't cancel it. It can still work until its grant expires; there is no fixed lifetime limit in days.";

interface GrantOutcome {
  cid: string;
  expiresAt: string | null;
  status: "revoked" | "already_revoked" | "expired" | "not_found" | "not_revoked" | "unreadable" | "separate";
  code?: string;
  reason?: string;
}

interface FeedDisconnectResult {
  agentId: string;
  // These fields describe the grant recorded in the registry, not the whole result.
  cid?: string;
  revoked: boolean;
  nodeHadNoGrant?: true;
  /** Null when the final registry read did not return a result. */
  removed: boolean | null;
  /** All grants within the scope of the completed checks have ended. */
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

function readableDid(did: string): string | undefined {
  if (typeof did !== "string" || /\s|\p{C}/u.test(did)) return;
  try {
    const principal = principalDid(did);
    if (principal.startsWith("did:pkh:eip155:") && !parsePkhDid(principal)) return;
    return principal;
  } catch { return undefined; }
}

/** Verified proof, not a transport field, identifies the signing key of a portable Feed grant. */
export function readFeedGrantIssuer(cid: string, authorization: string) {
  const { payload } = parseSignedCompactUcanAttenuation(authorization, cid);
  const issuer = readableDid(payload.iss);
  const audience = readableDid(payload.aud);
  if (!issuer || !audience) throw new Error("Unreadable Feed grant identity");
  return { issuer, audience, attenuation: payload.att };
}

interface GrantRecord {
  cid: string;
  expiresAt: string | null;
  issuer?: string;
  audience?: string;
  attenuation?: Record<string, Record<string, unknown>>;
  status?: AccountDelegationRecord["status"];
}

function readAuthorization(value: string): GrantRecord | undefined {
  try {
    const parsed: unknown = JSON.parse(value);
    if (!parsed || typeof parsed !== "object" || !("cid" in parsed) || typeof parsed.cid !== "string" || !parsed.cid) return;
    if ("delegationHeader" in parsed) {
      const header = parsed.delegationHeader;
      if (!header || typeof header !== "object" || !("Authorization" in header) || typeof header.Authorization !== "string") return;
      return { cid: parsed.cid, ...readFeedGrantIssuer(parsed.cid, header.Authorization),
        expiresAt: signedCompactUcanExpiry(header.Authorization)?.toISOString() ?? null };
    }
    const expires = "expiry" in parsed && typeof parsed.expiry === "string" ? Date.parse(parsed.expiry) : NaN;
    return { cid: parsed.cid, expiresAt: Number.isFinite(expires) ? new Date(expires).toISOString() : null };
  } catch { return undefined; }
}

async function readRow(registry: FeedDatabase, table: "feed_agents" | "feed_agent_bindings", agentId: string) {
  const columns = table === "feed_agents" ? ", authorization_json" : "";
  const found = await registry.query<string>(`SELECT agent_did, output_resource, response_resource${columns} FROM ${table} WHERE agent_id = ?`, [agentId]);
  if (found.ok) return found.data.rows[0];
  if (!/no such table/i.test(found.error.message)) throw cliErrorFromService(found.error);
  return undefined;
}

export async function disconnectFeedAgent(
  registry: FeedDatabase, agentId: string, signerDid: string, { space, query, accountList, revoke }: DisconnectOptions,
): Promise<{ result: FeedDisconnectResult; failure?: CLIError }> {
  let row = await readRow(registry, "feed_agents", agentId);
  const binding = row ?? await readRow(registry, "feed_agent_bindings", agentId);
  if (!binding) {
    throw new CLIError("FEED_AGENT_NOT_FOUND", `No agent is connected under the feed token "${safeInline(agentId)}". Nothing was changed.`, ExitCode.NOT_FOUND);
  }
  const did = readableDid(binding[0]);
  const signer = readableDid(signerDid);
  const resources = feedAgentPermissions(space, { outputResource: binding[1], responseResource: binding[2] });
  const expected = new Map(resources.map(({ service, path, actions }) => [`${service.slice("tinycloud.".length)}/${path}`, new Set(actions)]));
  const feedOperations = [...resources, { service: "tinycloud.hooks", path: `sql/${binding[1]}` }].flatMap(({ service, path }) =>
    CAPABILITY_REGISTRY.filter(entry => entry.service === service && !entry.urn.endsWith("/*"))
      .map(({ urn }) => ({ service, path, actions: [urn] })));
  const relativeResource = (resource: string) => {
    const slash = resource.indexOf("/");
    return slash >= 0 && spaceIdsEqual(space, resource.slice(0, slash)) ? resource.slice(slash + 1) : undefined;
  };
  const outcomes = new Map<string, GrantOutcome>();
  const unreadableListings = new Map<string, GrantOutcome>();
  const candidates = new Map<string, GrantRecord>();
  const recorded = new Map<string, GrantRecord>();
  const separate = new Map<string, GrantOutcome>();
  const notes = new Set([REPLACED_KEY_NOTE, "Separate grants are not changed."]);
  const matchesBundle = (permissions: readonly { resource: string; actions: readonly string[] }[]) => {
    if (permissions.length !== expected.size) return false;
    const seen = new Set<string>();
    for (const { resource, actions } of permissions) {
      const relative = relativeResource(resource);
      if (relative === undefined || seen.has(relative)) return false;
      const allowed = expected.get(relative);
      if (allowed === undefined || allowed.size !== new Set(actions).size || !actions.every(action => allowed.has(action))) return false;
      seen.add(relative);
    }
    return true;
  };
  const coversFeed = (grant: AccountDelegationRecord) => grant.resources.some(({ resource, actions }) => {
    // A grant on a fragment does not cover the whole resource. The node ignores URI queries for scope matching.
    const relative = resource.includes("#") ? undefined : relativeResource(resource.split("?", 1)[0]!);
    if (relative === undefined) return false;
    const slash = relative.indexOf("/");
    const service = `tinycloud.${slash < 0 ? relative : relative.slice(0, slash)}`;
    const path = slash < 0 ? "" : relative.slice(slash + 1);
    // The node distinguishes a pathless service from an explicit empty or "/" path.
    if (slash >= 0 && (path === "" || path === "/")) return false;
    const grantActions = service === "tinycloud.hooks" ? actions.filter(action => action !== "tinycloud.hooks/*") : actions;
    return feedOperations.some(operation => operation.service === service && isCapabilitySubset([operation], [{
      service, actions: grantActions,
      // Hook capability paths can name a whole segment (for example `hooks/sql`).
      path: service === "tinycloud.hooks" && path && path !== operation.path && !path.endsWith("/") ? `${path}/` : path,
    }]).subset);
  });
  let failure: CLIError | undefined;
  let latest: string | undefined;
  let removed: boolean | null = !row;

  const unreadable = (cid?: string) => {
    const message = cid ? `Grant ${safeInline(cid)} couldn't be read.` : "The Feed registry entry couldn't be read.";
    notes.add(message);
    failure ??= new CLIError("FEED_GRANT_UNREADABLE", message);
    if (cid) unreadableListings.set(cid, { cid, expiresAt: null, status: "unreadable", reason: message });
  };
  let lastAuthorization: string | undefined;
  let lastRegistryCid: string | undefined;
  const rememberRegistryGrant = (current: string[] | undefined) => {
    if (!current) return;
    if (current[3] === lastAuthorization && current[0] === binding[0] && current[1] === binding[1] && current[2] === binding[2]) return lastRegistryCid;
    lastAuthorization = current[3];
    lastRegistryCid = undefined;
    const grant = readAuthorization(current[3]);
    if (!did || readableDid(current[0]) !== did || current[1] !== binding[1] || current[2] !== binding[2] ||
      !grant || (grant.audience !== undefined && grant.audience !== did) ||
      (grant.attenuation && !matchesBundle(Object.entries(grant.attenuation).map(([resource, actions]) => ({ resource, actions: Object.keys(actions) }))))) {
      unreadable(grant?.cid);
      return;
    }
    latest ??= grant.cid;
    recorded.set(grant.cid, grant);
    candidates.set(grant.cid, grant);
    separate.delete(grant.cid);
    lastRegistryCid = grant.cid;
    return grant.cid;
  };
  rememberRegistryGrant(row);
  if (!did || !signer) unreadable();

  const directions = accountList ? ["issued", "granted"] as const : ["issued"] as const;
  let listingBoundReached = false;
  for (let round = 0; ; round++) {
    const pages: AccountDelegationRecord[][] = [];
    // Account visibility is supplementary; the issuing key's list includes grants from other devices using that key.
    for (const direction of listingBoundReached ? [] : directions) {
      const seen = new Set<string>();
      let cursor: string | undefined;
      for (let pageNumber = 1; ; pageNumber++) {
        const page = await query({ direction, space, limit: 100, cursor });
        if (page.ok) {
          pages.push(page.data.items);
          cursor = page.data.nextCursor;
          if (cursor === undefined) break;
          if (pageNumber < MAX_PAGES && !seen.has(cursor)) { seen.add(cursor); continue; }
          listingBoundReached = true;
        }
        const source = direction === "issued" ? "this sign-in key's" : "the account's";
        const reason = !page.ok ? page.error.code : seen.has(cursor!) ? "INVALID_CURSOR" : "PAGE_LIMIT";
        notes.add(`Couldn't finish checking ${source} grants (${reason}). Other grants may remain.`);
        failure ??= new CLIError("FEED_GRANT_LIST_INCOMPLETE", `Couldn't finish checking ${source} grants.`,
          !page.ok && page.error.code !== "UNSUPPORTED_OPERATION" ? cliErrorFromService(page.error).exitCode : ExitCode.NODE_ERROR);
        break;
      }
    }

    // Read after listing: connect activates a grant before writing its registry entry.
    try {
      row = await readRow(registry, "feed_agents", agentId);
      removed = !row;
    } catch (error) {
      row = undefined;
      removed = null;
      failure ??= wrapError(error);
      notes.add("Couldn't read the final Feed registry entry.");
    }
    const currentCid = rememberRegistryGrant(row);
    for (const page of pages) {
      for (const grant of page) {
        const { cid, status } = grant;
        const registryGrant = recorded.get(cid);
        const issuer = readableDid(grant.delegatorDid);
        const audience = readableDid(grant.delegateDid);
        const expiresAt = grant.expiresAt?.toISOString() ?? null;
        const feedBundle = audience === did && matchesBundle(grant.resources);
        if (!issuer || !audience ||
          (registryGrant && (!feedBundle ||
            (registryGrant.issuer !== undefined && registryGrant.issuer !== issuer)))) {
          unreadable(cid);
          continue;
        }
        if (feedBundle) {
          candidates.set(cid, { cid, issuer, status, expiresAt: registryGrant?.issuer ? registryGrant.expiresAt : expiresAt });
        } else if (audience === did && status !== "revoked" && status !== "ancestor_revoked" &&
          !(status === "expired" && grant.expiresAt !== null && grant.expiresAt.getTime() <= Date.now()) && coversFeed(grant)) {
          // Keep this observation even if another listing entry says the grant ended.
          const reason = "This grant also gives Feed access but is not a Feed connection grant. It wasn't changed.";
          separate.set(cid, { cid, expiresAt, status: "separate", reason });
        }
      }
    }
    const pending = [...candidates.values()].filter(({ cid }) =>
      !outcomes.has(cid) && (recorded.has(cid) || !unreadableListings.has(cid)));
    if (round > 0 && pending.length === 0 && (!row || failure || separate.size > 0)) break;
    if (round === MAX_CANCELLATION_ROUNDS) {
      failure ??= new CLIError("FEED_CONNECTION_CHANGED", RECONNECTING);
      notes.add(RECONNECTING);
      for (const { cid, expiresAt } of pending) {
        outcomes.set(cid, { cid, expiresAt, status: "not_revoked", code: "FEED_CONNECTION_CHANGED", reason: "The connection changed during disconnect." });
      }
      break;
    }

    // Start with the grant named by the registry where present, preserving the per-grant receipt on partial failure.
    if (currentCid) pending.sort((a, b) => Number(b.cid === currentCid) - Number(a.cid === currentCid));
    for (const candidate of pending) {
      const { cid } = candidate;
      const registryGrant = recorded.get(cid);
      const { issuer, expiresAt } = registryGrant?.issuer ? registryGrant : candidate;
      const status = unreadableListings.has(cid) ? undefined : candidate.status;
      const pastExpiry = expiresAt !== null && Date.parse(expiresAt) <= Date.now();
      const replacedKeyExpired = pastExpiry && registryGrant?.issuer !== undefined && signer !== undefined && registryGrant.issuer !== signer;
      const elapsed = replacedKeyExpired || (status === "expired" && pastExpiry);
      const ended = elapsed ? "expired" : status === "revoked" || status === "ancestor_revoked" ? "already_revoked" : undefined;
      const outcome = { cid, expiresAt };
      if (!registryGrant && ended && issuer !== undefined && issuer !== signer) {
        outcomes.set(cid, { ...outcome, status: ended });
        continue;
      }
      try {
        await revoke(cid);
        outcomes.set(cid, { ...outcome, status: ended ?? "revoked" });
      } catch (error) {
        const cause = wrapError(error);
        if (cause.code === "REVOKE_UNAUTHORIZED" && issuer !== undefined && issuer !== signer && ended) {
          outcomes.set(cid, { ...outcome, status: ended });
          continue;
        }
        if (cause.code === "TARGET_NOT_FOUND" && (replacedKeyExpired || (candidate.status === undefined && !unreadableListings.has(cid)))) {
          outcomes.set(cid, { ...outcome, status: replacedKeyExpired ? "expired" : "not_found" });
          continue;
        }
        const reason = cause.code === "REVOKE_UNAUTHORIZED"
          ? issuer && issuer !== signer ? "Issued with a different sign-in key." : "This sign-in key couldn't cancel the grant."
          : `The node didn't confirm cancellation (${cause.code}).`;
        outcomes.set(cid, { ...outcome, status: "not_revoked", code: cause.code, reason });
        failure ??= new CLIError(cause.code, reason, cause.exitCode, { hint: cause.code === "REVOKE_UNAUTHORIZED"
          ? issuer && issuer !== signer ? "Use the issuing profile if it still has that key. Otherwise the grant ends at its expiry." : USE_CONNECT_PROFILE
          : "Run feed disconnect again with the same profile." });
      }
    }
    if (row && !failure && separate.size === 0) {
      const deleted = await registry.execute("DELETE FROM feed_agents WHERE agent_id = ? AND authorization_json = ?", [agentId, row[3]]);
      if (!deleted.ok) {
        failure = cliErrorFromService(deleted.error);
        notes.add("Couldn't remove the Feed registry entry.");
      }
    }
  }

  if (separate.size > 0) failure ??= new CLIError("FEED_SEPARATE_ACCESS", "A separate grant still gives Feed access. It wasn't changed.");
  const grants = [...outcomes.values(), ...[...unreadableListings.values()].filter(({ cid }) => !outcomes.has(cid) && !separate.has(cid)), ...separate.values()];
  if (grants.some(({ status }) => status === "revoked" || status === "already_revoked")) {
    notes.add("Already-open notifications may signal until their tickets expire (at most the node's limit, five minutes by default). They don't carry Feed data or allow writes.");
  }
  const latestStatus = latest && outcomes.get(latest)?.status;
  return {
    result: {
      agentId, ...(latest ? { cid: latest } : {}), revoked: latestStatus === "revoked" || latestStatus === "already_revoked",
      ...(latestStatus === "not_found" ? { nodeHadNoGrant: true } : {}), removed, complete: failure === undefined, grants, notes: [...notes],
    },
    failure,
  };
}

export function formatFeedDisconnect({ agentId, complete, removed, grants, notes }: FeedDisconnectResult): string {
  const labels = { revoked: "Cancelled", already_revoked: "Cancellation confirmed", expired: "Expired", not_found: "Not on this node" };
  const remaining = grants.filter(grant => grant.status === "not_revoked" || grant.status === "unreadable" || grant.status === "separate");
  const reconnecting = notes.includes(RECONNECTING);
  const differentKey = remaining.some(grant => grant.reason === "Issued with a different sign-in key.");
  const useConnectProfile = remaining.some(grant => grant.reason === "This sign-in key couldn't cancel the grant.");
  const reviewSeparate = remaining.some(grant => grant.status === "separate");
  const retry = notes.some(note => note.startsWith("Couldn't ") || note.endsWith("couldn't be read.")) ||
    remaining.some(grant => grant.status === "not_revoked" && grant.code !== "FEED_CONNECTION_CHANGED" && grant.code !== "REVOKE_UNAUTHORIZED");
  return [
    complete ? `Known Feed access ended for ${safeInline(agentId)}.` : `Disconnect is incomplete for ${safeInline(agentId)}.`,
    complete ? "No grant found by these checks still gives access." : "Some Feed access may still work.",
    ...new Set(remaining.map(({ expiresAt, reason }) => `${expiresAt ? `Access may continue until ${expiresAt}.` : "An expiry date couldn't be confirmed."}${reason ? ` ${reason}` : ""}`)),
    ...notes,
    complete ? "No action is needed for the grants checked." : null,
    differentKey ? "Use the issuing profile if it still has that key. Otherwise wait for the grant to expire." : null,
    useConnectProfile ? USE_CONNECT_PROFILE : null,
    reviewSeparate ? "Review the separate grant before cancelling it." : null,
    !complete && (retry || !(reconnecting || differentKey || useConnectProfile || reviewSeparate))
      ? "Run feed disconnect again with the same profile." : null,
    removed === null ? "The registry entry couldn't be checked." : removed ? "The registry entry is absent." : "The registry entry is still present.",
    ...(grants.length === 0 ? [] : ["Grants:", ...grants.map(({ cid, status, expiresAt }) =>
      `  ${safeInline(cid)}: ${status === "unreadable" ? "Couldn't be read" : status === "not_revoked" ? "Cancellation not confirmed" : status === "separate" ? "Separate grant, not changed" : labels[status]}` +
      (expiresAt && (status === "expired" || status === "not_revoked" || status === "separate") ? ` (${expiresAt})` : "") + ".")]),
  ].filter(line => line !== null).join("\n");
}
