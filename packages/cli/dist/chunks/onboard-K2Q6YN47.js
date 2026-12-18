import {
  APPROVAL_TIMEOUT_OPTION_DESCRIPTION
} from "./chunk-VO2SELXF.js";
import {
  ProfileManager,
  resolveProfilePosture
} from "./chunk-IGVE7NF4.js";
import "./chunk-RZA2BIBK.js";
import {
  CLIError,
  handleError
} from "./chunk-TI2LCSFB.js";
import {
  ExitCode,
  output
} from "./chunk-3RSXBCGK.js";
import "./chunk-W7NC74ZX.js";

// src/commands/onboard.ts
import { CLI_NAME } from "@tinycloud/operations/cli-name";
function registerOnboardCommand(program) {
  program.command("onboard").description("Sets up this computer with its owner's OpenKey approval: a 7-day starting grant that renews for up to 90 days (with --with feed, only what the Feed needs). Prints a short approval link, then collects, checks and saves the result. An interrupted run resumes when the same command runs again.").option("--with <tasks>", "Tasks to authorize: apps (default), feed (the Feed only) or apps,feed (keeps the account listing that apps needs). Add courier (courier, apps,courier or feed,courier) to be shown the next step, courier init --request; it adds no permissions here").option("--expiry <duration>", "How long the approval lasts: a number and m, h, d or w, at most 30d. Default 7d; every lifetime renews for up to 90 days unless the owner approves without renewal").option("--code <code>", "Manual fallback return code only; automatic short-link approvals do not produce a code").option("--timeout <duration>", APPROVAL_TIMEOUT_OPTION_DESCRIPTION).action(async (options, cmd) => {
    try {
      const [
        { startAuthFlow, delegationFromInput },
        { sessionStateIsUsable, storedSessionState },
        { isSessionExpiredError },
        { completeApprovalResult },
        { parseApprovalTimeout, spaceSetupTimeoutMs },
        { onboardingHandoff },
        { onboardingPlan },
        { createSpaceRecheck, ensureSpaceSetup },
        { resolvePermissionSpaces },
        { ensureAuthenticated, jwkHasPrivateParameter },
        { ensureDelegationAuthority, refreshOpenKeySession },
        { createKeyOnlyProfile }
      ] = await Promise.all([
        import("./browser-auth-KSYMYBKF.js"),
        import("./session-state-6WUO7EFP.js"),
        import("./session-expired-BQWS2F7D.js"),
        import("./approval-request-TRISBHXR.js"),
        import("./approval-wait-2EJFMGKN.js"),
        import("./onboarding-handoff-UVSB54YE.js"),
        import("./onboarding-scope-ZSHYBG3A.js"),
        import("./space-setup-IUMZH4RM.js"),
        import("./permissions-UGNQDAJM.js"),
        import("./sdk-REHEFZMG.js"),
        import("./auth-EOBJQXT5.js"),
        import("./init-TYDH67HE.js")
      ]);
      const plan = onboardingPlan(options.with, options.expiry);
      const { permissions } = plan;
      const steps = [{ permissions }];
      const deadlineMs = options.timeout === void 0 ? void 0 : Date.now() + parseApprovalTimeout(options.timeout);
      if (options.timeout !== void 0 && typeof options.code === "string" && options.code.trim() !== "") {
        throw new CLIError(
          "INVALID_OPTIONS",
          "--timeout can't be used with --code.",
          ExitCode.USAGE_ERROR
        );
      }
      const globalOpts = cmd.optsWithGlobals();
      const ctx = await ProfileManager.resolveContext(globalOpts, { storedSession: "unused" });
      const created = await ProfileManager.profileExists(ctx.profile) ? void 0 : await createKeyOnlyProfile(ctx.profile, ctx.host);
      let profile = await ProfileManager.getProfile(ctx.profile);
      if (resolveProfilePosture(profile) !== "owner-openkey") {
        throw new CLIError(
          "PROFILE_NOT_ONBOARDABLE",
          `Profile "${ctx.profile}" doesn't sign in with OpenKey, so onboarding can't use it. Run \`${CLI_NAME} --profile <new name> onboard\` instead.`,
          ExitCode.USAGE_ERROR
        );
      }
      await completeApprovalResult(ctx.profile);
      let code = typeof options.code === "string" && options.code.trim() !== "" ? options.code.trim() : void 0;
      let currentStep = 1;
      let approvalCid;
      const acquire = async (did, flow = {}) => {
        const pasted = code;
        code = void 0;
        const approval = pasted !== void 0 ? await delegationFromInput(pasted, did, flow) : await startAuthFlow(did, {
          ...flow,
          profileName: ctx.profile,
          noPopup: true,
          // Onboarding is standing access, so OpenKey starts the renewal box ticked; the owner can untick it (TC-4247).
          ...flow.renewalLeaseSeconds === void 0 ? {} : { renewalPurpose: "standing" },
          ...deadlineMs === void 0 ? {} : { approvalWait: { deadlineMs, step: currentStep, of: steps.length } },
          // With --timeout the pending exit (8) names the owner before its Next line; without it the link does here.
          onApprovalRequest: ({ approvalUrl, ownerNotice }) => {
            console.error(`Approve in OpenKey (open the complete link):
${approvalUrl}
${ownerNotice === void 0 ? "" : `${ownerNotice}
`}${deadlineMs === void 0 ? "\nWaiting for approval. Re-run this command after an interruption; no code is needed." : ""}`);
          }
        });
        approvalCid = approval.delegationCid;
        return approval;
      };
      const spaceRecheck = createSpaceRecheck();
      let onboardedNode;
      let addedGrant = false;
      for (const [index, step] of steps.entries()) {
        const leaseable = !profile.replication?.prefixes.length;
        currentStep = index + 1;
        const session2 = await ProfileManager.getSession(ctx.profile);
        const refreshSession = async () => {
          const { delegationData } = await refreshOpenKeySession(ctx.profile, ctx.host, {
            permissions: step.permissions,
            reason: leaseable ? plan.asks : plan.finiteAsks,
            expiry: plan.expiry,
            renew: leaseable ? plan.renewalLeaseSeconds ?? false : false,
            persistHost: globalOpts.host !== void 0,
            openKeyAcquisition: acquire,
            ...created === void 0 ? {} : { createdProfile: { previousDefaultProfile: created.previousDefaultProfile } }
          });
          await ensureSpaceSetup(
            { profile: ctx.profile, host: ctx.host },
            delegationData,
            delegationData.permissions,
            deadlineMs === void 0 ? void 0 : spaceSetupTimeoutMs({ deadlineMs, step: currentStep, of: steps.length })
          );
          spaceRecheck.settle();
          profile = await ProfileManager.getProfile(ctx.profile);
        };
        if (!sessionStateIsUsable(storedSessionState(session2, profile).state)) {
          await refreshSession();
          continue;
        }
        await spaceRecheck.check(
          { profile: ctx.profile, host: ctx.host },
          String(session2?.spaceId),
          step.permissions,
          deadlineMs === void 0 ? {} : { timeoutMs: spaceSetupTimeoutMs({ deadlineMs, step: currentStep, of: steps.length }) }
        );
        let node;
        try {
          node = await ensureAuthenticated(ctx);
        } catch (error) {
          const missingKey = error instanceof CLIError && error.code === "AUTH_REQUIRED" && profile.authSignedOut !== true && await ProfileManager.getKey(ctx.profile) === null && !jwkHasPrivateParameter(session2?.jwk);
          if (!isSessionExpiredError(error) && !missingKey) throw error;
          await refreshSession();
          continue;
        }
        const requested = await resolvePermissionSpaces(step.permissions, ctx.profile);
        const needsGrant = !node.hasRuntimePermissions(requested);
        await ensureDelegationAuthority({
          ctx,
          profile,
          node,
          requested,
          expiryOption: plan.grant.expiry,
          reason: plan.grant.asks,
          exactApproval: true,
          ...deadlineMs === void 0 ? {} : { spaceSetupTimeoutMs: () => spaceSetupTimeoutMs({ deadlineMs, step: currentStep, of: steps.length }) },
          openKeyAcquisition: acquire
        });
        addedGrant ||= needsGrant;
        await ensureSpaceSetup(
          ctx,
          {
            requestedSpaces: [...new Set(requested.map((p) => p.space))].map((spaceId) => ({
              space: spaceId,
              spaceId,
              spaceReady: null,
              spacePending: true
            }))
          },
          requested,
          deadlineMs === void 0 ? void 0 : spaceSetupTimeoutMs({ deadlineMs, step: currentStep, of: steps.length }),
          async () => ({ node })
        );
        onboardedNode = node;
      }
      profile = await ProfileManager.getProfile(ctx.profile);
      const session = await ProfileManager.getSession(ctx.profile);
      const asks = addedGrant ? plan.grant.asks : session?.renewal !== void 0 ? plan.asks : plan.finiteAsks;
      const handoff = await onboardingHandoff(permissions, approvalCid, async () => onboardedNode ?? ensureAuthenticated(ctx));
      output({
        onboarded: true,
        profile: ctx.profile,
        ownerDid: profile.ownerDid ?? null,
        host: ctx.host,
        granted: [...new Set(permissions.map((p) => p.space))].map((space) => ({ space, asks })),
        expiresAt: storedSessionState(session, profile).expiresAt,
        handoff,
        ...plan.next === void 0 ? {} : { next: plan.next }
      }, () => `Onboarded: profile ${ctx.profile} acts for ${profile.ownerDid ?? "the owner"}.
  ${asks}
${"url" in handoff ? handoff.url : handoff.message}`);
      if (plan.next !== void 0) process.stderr.write(`Next: run \`${plan.next}\` to ask the owner for Courier's own access.
`);
    } catch (error) {
      return handleError(error);
    }
  });
}
export {
  registerOnboardCommand
};
//# sourceMappingURL=onboard-K2Q6YN47.js.map