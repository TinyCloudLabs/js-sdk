import {
  acquireApprovalRequest,
  invitationGrantOf,
  invitationKeyFromGrant,
  pendingInvitationContext,
  takeInvitationApproval
} from "./chunk-2KQO3ZX2.js";
import "./chunk-K5MTISDR.js";
import "./chunk-N5HHSLV2.js";
import "./chunk-ZHWQXWOS.js";
import "./chunk-RJR6ABIO.js";
import "./chunk-RAMPWZXR.js";
import "./chunk-FGKLNGAM.js";
import "./chunk-GHRMMBVK.js";
import "./chunk-6ZCXUIV4.js";
import "./chunk-WKL5HFEG.js";
import "./chunk-DPEB6NTC.js";
import "./chunk-MY7CUJXD.js";
import "./chunk-DKEVHDDS.js";
import "./chunk-ZEZ2XNH6.js";
import "./chunk-GKF5TURW.js";
import "./chunk-CW7E22B3.js";
import "./chunk-GDKSHRRE.js";
import "./chunk-EKW73P7E.js";
import "./chunk-RZFWFI6K.js";
import "./chunk-56OH6RE7.js";
import "./chunk-P5WEZCQP.js";
import "./chunk-ZCNPPHH7.js";
import "./chunk-TG5UCNGZ.js";
import "./chunk-3U543KD5.js";
import "./chunk-BO7DXCTW.js";
import {
  ProfileManager
} from "./chunk-AAFPPDJL.js";
import "./chunk-RZA2BIBK.js";
import {
  CLIError
} from "./chunk-TI2LCSFB.js";
import {
  ExitCode
} from "./chunk-3RSXBCGK.js";
import "./chunk-W7NC74ZX.js";

// src/share/invite-approval.ts
import { randomBytes } from "crypto";
import { activateValidatedRuntimeDelegation } from "@tinycloud/node-sdk";
var DAY_MS = 864e5;
var TRANSIENT_ACTIVATION_CODES = /* @__PURE__ */ new Set(["NODE_NOT_RESPONDING", "registry_unavailable", "ACTIVATION_TRANSPORT_FAILED"]);
function activationUnavailable(error) {
  const { reason, code } = error ?? {};
  return reason === "activation_unavailable" || typeof code === "string" && TRANSIENT_ACTIVATION_CODES.has(code);
}
var CROCKFORD = "0123456789ABCDEFGHJKMNPQRSTVWXYZ";
function newInvitationId(now) {
  let id = "";
  let time = now;
  for (let index = 0; index < 10; index += 1) {
    id = CROCKFORD[time % 32] + id;
    time = Math.floor(time / 32);
  }
  for (const byte of randomBytes(16)) id += CROCKFORD[byte % 32];
  return id.slice(0, 26);
}
var approveEmailInviteKey = async (request) => {
  const { node, profile } = request;
  const session = node.restorableSession;
  if (session === void 0 || session.jwk === void 0) throw new Error("the profile session has no signing key");
  const profileConfig = await ProfileManager.getProfile(profile);
  const ownerDid = profileConfig.ownerDid;
  if (typeof ownerDid !== "string" || !/^did:pkh:eip155:\d+:0x[0-9a-fA-F]{40}$/.test(ownerDid)) {
    throw new CLIError("APPROVAL_REQUEST_CONTEXT_REQUIRED", "This profile has no recorded owner account to check an invitation approval against.", ExitCode.USAGE_ERROR);
  }
  const now = Date.now();
  const accessExpiresAt = new Date(Math.floor(request.accessExpiresAt.getTime() / 1e3) * 1e3).toISOString();
  const resumedContext = await pendingInvitationContext(profile, {
    recipientEmail: request.recipientEmail,
    subjectKind: request.subjectKind,
    subjectName: request.subjectName,
    accessExpiresAt,
    contentSha256: request.contentSha256,
    ...request.requestedDurationMs === void 0 ? {} : { requestedDurationMs: request.requestedDurationMs }
  });
  const context = resumedContext ?? {
    kind: "share-invitation",
    version: 1,
    invitationId: newInvitationId(now),
    recipientEmail: request.recipientEmail,
    subjectKind: request.subjectKind,
    subjectName: request.subjectName,
    acceptanceExpiresAt: new Date(Math.floor(Math.min(now + DAY_MS, Date.parse(accessExpiresAt)) / 1e3) * 1e3).toISOString(),
    accessExpiresAt
  };
  const host = (await node.activeNodeIdentity()).origin;
  const key = session.jwk;
  const delegation = await acquireApprovalRequest(node.credentialHolderDid, {
    profileName: profile,
    jwk: session.jwk,
    host,
    invitationContext: context,
    expectedOwner: ownerDid,
    openkeyHost: process.env.TC_OPENKEY_HOST ?? profileConfig.openkeyHost,
    ...request.contentSha256 === void 0 ? {} : { invitationMeta: { contentSha256: request.contentSha256, ...request.requestedDurationMs === void 0 ? {} : { requestedDurationMs: request.requestedDurationMs } } },
    ...request.onApprovalRequest === void 0 ? {} : { onApprovalRequest: request.onApprovalRequest }
  });
  const grant = invitationGrantOf(delegation, key);
  if (resumedContext === void 0 && context.accessExpiresAt !== accessExpiresAt) {
    throw new CLIError("APPROVAL_RESULT_INVALID", "The approval was not signed for this share's expiry; nothing was installed or sent.", ExitCode.PERMISSION_DENIED);
  }
  const entryKey = grant.permissions[0];
  const portable = {
    cid: delegation.delegationCid,
    delegationHeader: { Authorization: delegation.delegationHeader.Authorization },
    spaceId: delegation.spaceId,
    path: entryKey.path,
    actions: [...entryKey.actions],
    resources: [{ service: "encryption", space: "encryption", path: entryKey.path, actions: [...entryKey.actions] }],
    expiry: new Date(grant.expiresAt),
    delegateDID: delegation.verificationMethod,
    ownerAddress: delegation.address,
    chainId: delegation.chainId,
    host,
    siweProof: { siwe: delegation.siwe, signature: delegation.signature }
  };
  try {
    await activateValidatedRuntimeDelegation(node, portable, {
      host,
      // What the node ends up holding must be exactly the one pair, again from the signed bytes it parsed itself.
      authorize: (effective) => {
        try {
          return invitationKeyFromGrant(effective, { ownerDid: grant.ownerDid, issuedAt: grant.issuedAt, expiresAt: grant.expiresAt, acceptanceExpiresAt: context.acceptanceExpiresAt }) === grant.shareId;
        } catch {
          return false;
        }
      }
    });
  } catch (error) {
    if (activationUnavailable(error)) {
      throw new CLIError("UNAVAILABLE", "The TinyCloud host could not be reached to install the invitation approval; nothing was sent. Run the same command again to continue with the same approval.", ExitCode.NETWORK_ERROR);
    }
    throw new CLIError("APPROVAL_RESULT_INVALID", `The invitation approval could not be installed for this profile (${error.reason ?? error.code ?? "refused"}); no invitation was sent.`, ExitCode.PERMISSION_DENIED);
  }
  await takeInvitationApproval(profile, delegation);
  return { shareId: grant.shareId, accessExpiresAt: context.accessExpiresAt, resumed: resumedContext !== void 0 };
};
export {
  approveEmailInviteKey
};
//# sourceMappingURL=invite-approval-RYY26O6O.js.map