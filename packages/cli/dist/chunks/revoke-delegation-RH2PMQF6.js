import {
  issuedFailure,
  revokeIssuedDelegation
} from "./chunk-ZBXYLOLB.js";
import {
  ensureDelegationAuthority
} from "./chunk-HYT2OBCQ.js";
import "./chunk-JP3A3SOZ.js";
import "./chunk-2R6I2MRS.js";
import "./chunk-NY33NO3Y.js";
import "./chunk-2DNQONOB.js";
import "./chunk-KMR6YHI2.js";
import "./chunk-KLZFPMAF.js";
import "./chunk-K75COWVZ.js";
import "./chunk-PMDVPVJ4.js";
import "./chunk-MEFIW6TW.js";
import "./chunk-TH4XIMG3.js";
import "./chunk-N5HHSLV2.js";
import "./chunk-5YLGRLER.js";
import "./chunk-GHRMMBVK.js";
import "./chunk-RJR6ABIO.js";
import "./chunk-ZJDRWS2J.js";
import "./chunk-4FDUCAHC.js";
import "./chunk-OCVETHDD.js";
import "./chunk-DPEB6NTC.js";
import "./chunk-OHV365Q7.js";
import "./chunk-G5ECNTY4.js";
import "./chunk-HK2UV2GS.js";
import "./chunk-P2B7L2VY.js";
import "./chunk-D2SJFIIY.js";
import "./chunk-6UMZWABG.js";
import "./chunk-ZEZ2XNH6.js";
import "./chunk-GKF5TURW.js";
import "./chunk-CW7E22B3.js";
import {
  loadLocalGrantArtifacts,
  readGrantHistory
} from "./chunk-KHWUWZYT.js";
import "./chunk-56OH6RE7.js";
import "./chunk-EWIR4YUQ.js";
import "./chunk-TAIHU4NL.js";
import "./chunk-P5WEZCQP.js";
import "./chunk-ZCNPPHH7.js";
import "./chunk-TG5UCNGZ.js";
import "./chunk-3U543KD5.js";
import "./chunk-FDB6BESK.js";
import "./chunk-HQLFMLKI.js";
import "./chunk-ZRTTZRKS.js";
import "./chunk-RV3VTREU.js";
import {
  CLIError,
  cliErrorFromService
} from "./chunk-XTT4UTGB.js";
import {
  ExitCode
} from "./chunk-3RSXBCGK.js";
import "./chunk-W7NC74ZX.js";

// src/lib/revoke-delegation.ts
import { CLI_NAME } from "@tinycloud/operations/cli-name";
import { parseSignedCompactUcanAttenuation } from "@tinycloud/sdk-core";
import { inspectStoredDelegation, withoutBearer } from "@tinycloud/operations/delegation-binding";

// src/lib/revoke-node-record.ts
var PAGE_LIMIT = 100;
var MAX_PAGES = 50;
var MAX_RECORDS = PAGE_LIMIT * MAX_PAGES;
var MAX_CHAIN_DEPTH = 8;
function normalizeDid(input) {
  const fragment = input.indexOf("#");
  return (fragment < 0 ? input : input.slice(0, fragment)).trim().toLowerCase();
}
var SPACE = /^tinycloud:pkh:eip155:([1-9]\d{0,17}):(0x[0-9a-fA-F]{40}):[A-Za-z0-9][A-Za-z0-9._-]{0,63}$/;
function ownerOfSpace(space) {
  const match = SPACE.exec(space);
  return match === null ? void 0 : `did:pkh:eip155:${match[1]}:${match[2].toLowerCase()}`;
}
function ownerSpaceFromNodeRecords(records, cid, ownerDid, sessionDid) {
  if (records.length > MAX_RECORDS) return void 0;
  const matches = records.filter((record) => record.cid === cid);
  const target = matches[0];
  if (!target || new Set(matches.map(({ delegatorDid, delegateDid, resources }) => JSON.stringify([delegatorDid, delegateDid, resources]))).size !== 1) return void 0;
  const owner = normalizeDid(ownerDid);
  if (target.resources.length === 0) return void 0;
  const spaces = /* @__PURE__ */ new Set();
  for (const { resource } of target.resources) {
    const space = /^(tinycloud:[^/]+)\//.exec(resource)?.[1];
    if (!space || ownerOfSpace(space) !== owner) return void 0;
    spaces.add(space);
  }
  if (spaces.size !== 1) return void 0;
  const session = sessionDid === void 0 ? void 0 : normalizeDid(sessionDid);
  const byCid = /* @__PURE__ */ new Map();
  for (const record of records) {
    const sameCid = byCid.get(record.cid);
    if (sameCid === void 0) byCid.set(record.cid, [record]);
    else sameCid.push(record);
  }
  const verdicts = /* @__PURE__ */ new Map();
  const rooted = (record, depth) => {
    const issuer = normalizeDid(record.delegatorDid);
    if (issuer === owner || issuer === session) return true;
    const known = verdicts.get(record.cid);
    if (known !== void 0) return known;
    verdicts.set(record.cid, false);
    const verdict = depth < MAX_CHAIN_DEPTH && record.parents.some((parentCid) => (byCid.get(parentCid) ?? []).some((parent) => normalizeDid(parent.delegateDid) === issuer && rooted(parent, depth + 1)));
    verdicts.set(record.cid, verdict);
    return verdict;
  };
  return rooted(target, 0) ? [...spaces][0] : void 0;
}
async function lookupOwnerSpaceOnNode(node, cid, ownerDid) {
  const records = [];
  let cursor;
  for (let page = 0; page < MAX_PAGES; page += 1) {
    const query = await node.delegationManager.query({
      direction: "all",
      limit: PAGE_LIMIT,
      ...cursor === void 0 ? {} : { cursor }
    });
    if (!query.ok) return void 0;
    if (query.data.items.length > PAGE_LIMIT || records.length + query.data.items.length > MAX_RECORDS) return void 0;
    for (const item of query.data.items) records.push(item);
    cursor = query.data.nextCursor;
    if (cursor === void 0) return ownerSpaceFromNodeRecords(records, cid, ownerDid, node.sessionDid);
  }
  return void 0;
}

// src/lib/revoke-delegation.ts
var REVOKE_AUTHORITY_EXPIRY = "5m";
function normalizeDid2(input) {
  const trimmed = input.trim();
  const fragment = trimmed.indexOf("#");
  return (fragment < 0 ? trimmed : trimmed.slice(0, fragment)).toLowerCase();
}
function ownerDidFromSpace(spaceId) {
  const owner = /^tinycloud:((?:did:)?pkh:eip155:[1-9]\d*:0x[0-9a-fA-F]{40})(?::|\/|$)/.exec(spaceId ?? "")?.[1];
  if (!owner) return void 0;
  return owner.startsWith("did:") ? owner : `did:${owner}`;
}
async function cidBoundOwnerSpace(record, ownerDid, node, host) {
  const { delegation } = record;
  const authorization = delegation.delegationHeader?.Authorization;
  if (typeof authorization !== "string" || typeof delegation.cid !== "string") return void 0;
  if (!delegation.siweProof && withoutBearer(authorization).split(".").length === 3) {
    try {
      const signed = parseSignedCompactUcanAttenuation(withoutBearer(authorization), delegation.cid);
      for (const resource of Object.keys(signed.payload.att)) {
        const space = /^(tinycloud:[^/]+)\/[^/]+(?:\/.*)?$/.exec(resource)?.[1];
        if (space && ownerDidFromSpace(space) && normalizeDid2(ownerDidFromSpace(space)) === normalizeDid2(ownerDid)) {
          return space;
        }
      }
    } catch {
      return void 0;
    }
    return void 0;
  }
  if (!node || !delegation.siweProof) return void 0;
  const inspected = await inspectStoredDelegation(record, { node, host: host ?? delegation.host });
  if (inspected.local !== "verified" || inspected.cid !== delegation.cid) return void 0;
  for (const permission of inspected.effectivePermissions) {
    const space = permission.space;
    if (space && ownerDidFromSpace(space) && normalizeDid2(ownerDidFromSpace(space)) === normalizeDid2(ownerDid)) {
      return space;
    }
  }
  return void 0;
}
async function resolveCidBoundTargetSpace(params) {
  if (!params.ownerDid) return void 0;
  if (params.localTarget?.delegation?.cid === params.cid) {
    const space = await cidBoundOwnerSpace(params.localTarget, params.ownerDid, params.node, params.host);
    if (space) return { space, source: "local-stored-grant" };
  }
  for (const artifact of await loadLocalGrantArtifacts(params.profileName)) {
    if (artifact.delegationCid !== params.cid || artifact.delegation.cid !== params.cid) continue;
    const space = await cidBoundOwnerSpace(artifact, params.ownerDid, params.node, params.host);
    if (space) return { space, source: "local-signed-grant-artifact" };
  }
  return void 0;
}
async function revokeDelegationOnNode(params) {
  const { ctx, node, profile, cid } = params;
  const revokePermission = {
    service: "tinycloud.delegation",
    space: `urn:cid:${cid}`,
    path: "",
    actions: ["tinycloud.delegation/revoke"]
  };
  const rawAuthorityCovered = node.hasRuntimePermissions([revokePermission]);
  let targetFound = params.localTarget?.delegation?.cid === cid;
  let targetSpaceSource = targetFound ? "local-stored-grant" : "node";
  let boundSpace;
  if (!targetFound) {
    const accountSpaceId = node.accountSpaceId;
    if (!accountSpaceId) {
      throw new CLIError("DELEGATION_QUERY_AUTHORITY_UNAVAILABLE", "Cannot determine the account space needed to query delegation records.", ExitCode.AUTH_REQUIRED);
    }
    let queryDenied = false;
    let cursor;
    do {
      const query = await node.delegationManager.query({
        direction: "all",
        limit: 100,
        ...cursor === void 0 ? {} : { cursor }
      });
      if (!query.ok) {
        if (query.error.meta?.status === 403) {
          queryDenied = true;
          break;
        }
        throw cliErrorFromService(query.error);
      }
      targetFound = query.data.items.some((delegation) => delegation.cid === cid);
      cursor = targetFound ? void 0 : query.data.nextCursor;
    } while (cursor !== void 0);
    if (!targetFound) {
      const recordedGrant = [...await readGrantHistory(ctx.profile)].reverse().find((entry) => entry.delegationCid === cid);
      if (recordedGrant) {
        targetSpaceSource = "local-grant-history";
      } else if (queryDenied) {
        boundSpace = await resolveCidBoundTargetSpace({
          profileName: ctx.profile,
          ownerDid: profile.ownerDid ?? ownerDidFromSpace(node.accountSpaceId) ?? ownerDidFromSpace(profile.spaceId),
          cid,
          node,
          host: ctx.host
        });
        if (!boundSpace) {
          const issued = await node.delegationManager.queryAllIssued({ untilCid: cid });
          if (issued.ok && issued.data.some((delegation) => delegation.cid === cid)) {
            await revokeIssuedDelegation(node, ctx, cid);
            return {
              cid,
              revoked: true,
              targetSpaceSource: "node-issued-list",
              authorityScopeSource: "own-session-key",
              authorityScopeReason: "The node lists this delegation as issued by this profile's own key, so that key revoked it."
            };
          }
          if (!issued.ok && issued.error.code !== "UNSUPPORTED_OPERATION") throw issuedFailure(issued.error, ctx.host);
          throw new CLIError(
            "TARGET_NOT_FOUND",
            `This profile can't look up "${cid}": it has no local record of that grant, and the node doesn't list it among the delegations this profile's key issued.`,
            ExitCode.NOT_FOUND
          );
        }
        targetSpaceSource = boundSpace.source;
      } else {
        throw new CLIError("TARGET_NOT_FOUND", `Delegation "${cid}" was not found by the node or local grant history.`, ExitCode.NOT_FOUND);
      }
    }
  }
  let authorityScopeSource = "cid-resource";
  let authorityScopeReason = "The revoke authority is scoped to the exact delegation CID.";
  let fallbackSpaceId;
  let commandAuthorityCid;
  if (!rawAuthorityCovered) {
    try {
      const acquired = await ensureDelegationAuthority({
        ctx,
        profile,
        node,
        requested: [revokePermission],
        expiryOption: REVOKE_AUTHORITY_EXPIRY,
        reason: `Revoke the access grant ${cid}.`,
        persist: false,
        openKeyAcquisition: params.openKeyAcquisition
      });
      commandAuthorityCid = acquired?.cid;
    } catch (error) {
      if (error === null || typeof error !== "object" || !("code" in error) || error.code !== "RAW_RECAP_RESOURCE_UNSUPPORTED") {
        throw error;
      }
      const ownerDid = profile.ownerDid ?? ownerDidFromSpace(node.accountSpaceId) ?? ownerDidFromSpace(profile.spaceId);
      let fallback = boundSpace ?? await resolveCidBoundTargetSpace({
        profileName: ctx.profile,
        ownerDid,
        cid,
        node,
        host: ctx.host,
        localTarget: params.localTarget
      });
      if (!fallback && ownerDid) {
        const space = await lookupOwnerSpaceOnNode(node, cid, ownerDid);
        if (space) fallback = { space, source: "node-delegation-record" };
      }
      if (!fallback) {
        throw new CLIError(
          "RAW_RECAP_RESOURCE_UNSUPPORTED",
          `Cannot revoke "${cid}": this CLI profile has no record of this grant and the node's record does not match the signed-in owner.`,
          ExitCode.PERMISSION_DENIED,
          profile.authMethod === "openkey" ? { hint: "This permission can't be revoked from the CLI yet. Revoke it at https://account.tinycloud.xyz/delegations." } : void 0
        );
      }
      fallbackSpaceId = fallback.space;
      authorityScopeSource = fallback.source;
      authorityScopeReason = fallback.source === "local-signed-grant-artifact" ? "Raw-CID revoke authority could not be issued; the fallback space came from an owner-signed local grant whose Authorization recomputes to this CID." : fallback.source === "node-delegation-record" ? "Raw-CID revoke authority could not be issued; the fallback space came from the node's delegation record, whose issuer chains to the signed-in owner and whose space the owner holds." : "Raw-CID revoke authority could not be issued; the fallback space came from a locally verified owner-signed stored grant bound to this CID.";
      targetSpaceSource = fallback.source;
      const acquired = await ensureDelegationAuthority({
        ctx,
        profile,
        node,
        requested: [{
          service: "tinycloud.delegation",
          space: profile.authMethod !== "openkey" && fallback.space === node.accountSpaceId ? "default" : fallback.space,
          path: "",
          actions: ["tinycloud.delegation/revoke"]
        }],
        expiryOption: REVOKE_AUTHORITY_EXPIRY,
        reason: `Revoke the access grant ${cid}.`,
        persist: false,
        openKeyAcquisition: params.openKeyAcquisition
      });
      commandAuthorityCid = acquired?.cid;
    }
  }
  const result = fallbackSpaceId ? await node.delegationManager.revoke(cid, {
    targetSpaceId: fallbackSpaceId,
    ...commandAuthorityCid === void 0 ? {} : { authorityCid: commandAuthorityCid }
  }) : commandAuthorityCid === void 0 ? await node.revokeDelegation(cid) : await node.delegationManager.revoke(cid, { authorityCid: commandAuthorityCid });
  if (!result.ok) {
    if (result.error.meta?.status === 403 && result.error.message === "Failed to revoke delegation: 403 - Unauthorized Revoker") {
      const profileDid = profile.ownerDid ?? ownerDidFromSpace(node.accountSpaceId) ?? ownerDidFromSpace(profile.spaceId) ?? "unknown";
      throw new CLIError(
        "REVOKE_UNAUTHORIZED",
        "The node rejected this revocation: Unauthorized Revoker.",
        ExitCode.PERMISSION_DENIED,
        { status: 403, hint: `Use a different profile belonging to the delegation's grantor, its recipient, or the owner of a space it covers; the rejected profile was "${ctx.profile}" (DID ${profileDid}). Retry with \`${CLI_NAME} --profile <profile-name> delegation revoke ${cid}\`.` }
      );
    }
    throw cliErrorFromService(result.error);
  }
  return { cid, revoked: true, targetSpaceSource, authorityScopeSource, authorityScopeReason };
}
export {
  REVOKE_AUTHORITY_EXPIRY,
  cidBoundOwnerSpace,
  revokeDelegationOnNode
};
//# sourceMappingURL=revoke-delegation-RH2PMQF6.js.map