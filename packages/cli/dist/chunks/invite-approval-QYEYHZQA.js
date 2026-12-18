import {
  tryOpenBrowser
} from "./chunk-N5HHSLV2.js";
import {
  APPROVAL_POLL_INTERVAL_MS
} from "./chunk-VO2SELXF.js";
import {
  ProfileManager
} from "./chunk-IGVE7NF4.js";
import "./chunk-RZA2BIBK.js";
import {
  CLIError
} from "./chunk-TI2LCSFB.js";
import {
  ExitCode
} from "./chunk-3RSXBCGK.js";
import "./chunk-W7NC74ZX.js";

// src/share/invite-approval.ts
import { setTimeout as wait } from "timers/promises";
import { requestInvitationApproval } from "@tinycloud/operations/invitation-approval";
var MAX_CONSECUTIVE_UNAVAILABLE = 5;
var CLI_ERRORS = {
  APPROVAL_RESULT_INVALID: { code: "APPROVAL_RESULT_INVALID", exitCode: ExitCode.PERMISSION_DENIED },
  APPROVAL_REQUEST_EXPIRED: { code: "APPROVAL_REQUEST_EXPIRED", exitCode: ExitCode.AUTH_REQUIRED },
  APPROVAL_RESULT_EXPIRED: { code: "APPROVAL_RESULT_EXPIRED", exitCode: ExitCode.AUTH_REQUIRED },
  APPROVAL_UNAVAILABLE: { code: "APPROVAL_REQUEST_UNAVAILABLE", exitCode: ExitCode.PENDING },
  NODE_UNREACHABLE: { code: "UNAVAILABLE", exitCode: ExitCode.NETWORK_ERROR },
  AUTH_REQUIRED: { code: "AUTH_REQUIRED", exitCode: ExitCode.AUTH_REQUIRED },
  INPUT_INVALID: { code: "APPROVAL_REQUEST_CONTEXT_REQUIRED", exitCode: ExitCode.USAGE_ERROR },
  PROFILE_NOT_FOUND: { code: "PROFILE_NOT_FOUND", exitCode: ExitCode.NOT_FOUND }
};
function operationFailure(error) {
  if (!(error instanceof Error) || error.name !== "OperationInvocationError" || !("operationError" in error)) return void 0;
  const { operationError } = error;
  if (typeof operationError !== "object" || operationError === null || !("code" in operationError) || !("message" in operationError)) return void 0;
  const { code, message } = operationError;
  return typeof code === "string" && typeof message === "string" ? { code, message } : void 0;
}
function cliError(failure) {
  const mapped = CLI_ERRORS[failure.code];
  return new CLIError(mapped?.code ?? failure.code, failure.message, mapped?.exitCode ?? ExitCode.ERROR);
}
async function showApprovalLink(request, link) {
  if (request.onApprovalRequest) {
    request.onApprovalRequest(link);
    return;
  }
  console.error(`Approve this request in OpenKey (open the complete link):
${link.approvalUrl}
The link is valid until ${link.expiresAt}.
`);
  if (process.env.TC_AUTH_NO_POPUP !== "1" && process.env.TC_NO_POPUP !== "1") await tryOpenBrowser(link.approvalUrl);
}
function createEmailInviteApprover(deps = {}) {
  const ask = deps.requestApproval ?? requestInvitationApproval;
  const pause = deps.sleep ?? ((ms) => wait(ms));
  const readProfile = deps.getProfile ?? ((name) => ProfileManager.getProfile(name));
  return async (request) => {
    const { node, profile } = request;
    const profileConfig = await readProfile(profile);
    const ownerDid = profileConfig.ownerDid;
    if (typeof ownerDid !== "string" || !/^did:pkh:eip155:\d+:0x[0-9a-fA-F]{40}$/.test(ownerDid)) {
      throw new CLIError("APPROVAL_REQUEST_CONTEXT_REQUIRED", "This profile has no recorded owner account to check an invitation approval against.", ExitCode.USAGE_ERROR);
    }
    let requestId;
    let unavailable = 0;
    for (; ; ) {
      let outcome;
      try {
        outcome = await ask({
          profile,
          node,
          ownerDid,
          recipientEmail: request.recipientEmail,
          subjectName: request.subjectName,
          subjectKind: request.subjectKind,
          accessExpiresAt: request.accessExpiresAt,
          ...request.contentSha256 === void 0 ? {} : { contentSha256: request.contentSha256 },
          ...request.requestedDurationMs === void 0 ? {} : { requestedDurationMs: request.requestedDurationMs },
          openkeyHost: process.env.TC_OPENKEY_HOST ?? profileConfig.openkeyHost
        });
      } catch (error) {
        const failure = operationFailure(error);
        if (failure === void 0) throw error;
        if (failure.code === "APPROVAL_UNAVAILABLE" && requestId !== void 0) unavailable += 1;
        if (failure.code === "APPROVAL_UNAVAILABLE" && requestId !== void 0 && unavailable < MAX_CONSECUTIVE_UNAVAILABLE) {
          await pause(APPROVAL_POLL_INTERVAL_MS);
          continue;
        }
        throw cliError(failure);
      }
      unavailable = 0;
      if (outcome.status === "approved") return { shareId: outcome.shareId, accessExpiresAt: outcome.accessExpiresAt, resumed: outcome.resumed };
      if (requestId === void 0) {
        requestId = outcome.requestId;
        await showApprovalLink(request, outcome);
      } else if (outcome.requestId !== requestId) {
        throw new CLIError(
          "APPROVAL_REQUEST_EXPIRED",
          "This approval request expired before it was approved. Run the command again: the next run makes a new request with a new link.",
          ExitCode.AUTH_REQUIRED
        );
      }
      await pause(APPROVAL_POLL_INTERVAL_MS);
    }
  };
}
var approveEmailInviteKey = createEmailInviteApprover();
export {
  approveEmailInviteKey,
  createEmailInviteApprover
};
//# sourceMappingURL=invite-approval-QYEYHZQA.js.map