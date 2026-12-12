import {
  parseExpiry
} from "./chunk-GHRMMBVK.js";
import {
  ProfileManager
} from "./chunk-VE74FHND.js";
import {
  CLIError,
  cliErrorFromService,
  handleError
} from "./chunk-CGKZ3QXJ.js";
import {
  ExitCode,
  isInteractive,
  outputJson
} from "./chunk-QMWSDNPC.js";

// src/commands/delegation.ts
import { createInterface } from "readline";
import { CLI_NAME } from "@tinycloud/operations/cli-name";
var ensureAuthenticated = async (...args) => (await import("./sdk-32FWLGAH.js")).ensureAuthenticated(...args);
var finishProfileLogout = async (...args) => (await import("./auth-E7TQO535.js")).finishProfileLogout(...args);
var prepareProfileRemoteLogout = async (...args) => (await import("./auth-E7TQO535.js")).prepareProfileRemoteLogout(...args);
var revokeDelegationOnNode = async (...args) => (await import("./revoke-delegation-PCZTMX5I.js")).revokeDelegationOnNode(...args);
async function queryDelegations(node, options, until) {
  const found = [];
  let cursor;
  do {
    const page = await node.account.delegations.query({ ...options, limit: 100, cursor });
    if (!page.ok) {
      if (page.error.code === "PERMISSION_DENIED") {
        throw new CLIError(
          "PERMISSION_DENIED",
          `This session cannot read delegations: it lacks tinycloud.delegation/list. Run \`${CLI_NAME} auth login\` again to grant it.`,
          ExitCode.PERMISSION_DENIED
        );
      }
      throw cliErrorFromService(page.error);
    }
    found.push(...page.data.items);
    cursor = page.data.nextCursor;
  } while (cursor && !(until && found.some((d) => d.cid === until)));
  return found;
}
function listedDelegation(d) {
  const resources = d.resources.map((r) => {
    const [space, service, ...path] = r.resource.split("/");
    return { space, service, path: path.join("/"), actions: r.actions };
  });
  return {
    cid: d.cid,
    delegatee: d.delegateDid,
    delegator: d.delegatorDid,
    direction: d.direction,
    status: d.status,
    expiry: d.expiresAt?.toISOString() ?? null,
    resources
  };
}
var ISSUED_ORDER_NOTE = "Sorted by delegation ID, not by date.";
function issuedFailure(error, host) {
  if (error.code === "UNSUPPORTED_OPERATION") {
    return new CLIError(
      "ISSUED_DELEGATIONS_UNAVAILABLE",
      `${host} can't list the delegations you issued yet.`,
      ExitCode.NODE_ERROR
    );
  }
  if (error.code === "CHAIN_TOO_DEEP") {
    return new CLIError(
      "CHAIN_TOO_DEEP",
      "The node can't check this delegation chain right now because it's too long. Try again later.",
      ExitCode.NODE_ERROR,
      { status: 503 }
    );
  }
  if (error.code === "INVALID_CURSOR") {
    return new CLIError(
      "INVALID_CURSOR",
      "The node couldn't continue the list. Run the command again.",
      ExitCode.NODE_ERROR,
      { status: 400 }
    );
  }
  return cliErrorFromService(error);
}
async function revokeIssuedDelegation(node, ctx, cid) {
  const result = await node.delegationManager.revokeIssued(cid);
  if (result.ok) return { cid: result.data.cid, revoked: true };
  if (result.error.code === "PERMISSION_DENIED") {
    throw new CLIError(
      "REVOKE_UNAUTHORIZED",
      `The node refused this revocation: ${result.error.message}.`,
      ExitCode.PERMISSION_DENIED,
      {
        status: result.error.meta?.status,
        hint: `A profile can revoke only the delegations its own key issued. See them with \`${CLI_NAME} --profile ${ctx.profile} delegation list --granted\`.`
      }
    );
  }
  if (result.error.code === "NOT_FOUND") {
    throw new CLIError("TARGET_NOT_FOUND", `The node has no delegation "${cid}".`, ExitCode.NOT_FOUND);
  }
  throw issuedFailure(result.error, ctx.host);
}
async function confirmCurrentSessionRevoke(yes) {
  if (yes) return;
  const warning = "This is your current sign-in session; revoking it signs you out";
  if (!isInteractive() || !process.stdin.isTTY) {
    throw new CLIError("CONFIRMATION_REQUIRED", `${warning}. Re-run with --yes to confirm.`, ExitCode.USAGE_ERROR);
  }
  process.stderr.write(`${warning}.
`);
  const prompt = createInterface({ input: process.stdin, output: process.stderr });
  try {
    const answer = await new Promise((resolve) => prompt.question("Revoke this session? [y/N] ", resolve));
    if (!/^y(es)?$/i.test(answer.trim())) {
      throw new CLIError("REQUEST_CANCELLED", "Current session revocation cancelled.", ExitCode.ERROR);
    }
  } finally {
    prompt.close();
  }
}
function registerDelegationCommand(program, configuration = {}) {
  const delegation = program.command("delegation").description("Manage delegations");
  delegation.command("create").description("Create a delegation").requiredOption("--to <did>", "Recipient DID").requiredOption("--path <path>", "KV path scope").requiredOption("--actions <actions>", "Comma-separated actions (e.g., kv/get,kv/list)").option("--expiry <duration>", "Expiry duration (e.g., 1h, 7d, ISO date)", "1h").action(async (options, cmd) => {
    try {
      const globalOpts = cmd.optsWithGlobals();
      const ctx = await ProfileManager.resolveContext(globalOpts);
      const node = await ensureAuthenticated(ctx);
      const actions = options.actions.split(",").map((a) => {
        const trimmed = a.trim();
        return trimmed.startsWith("tinycloud.") ? trimmed : `tinycloud.${trimmed}`;
      });
      const byService = {};
      for (const action of actions) {
        const slash = action.indexOf("/");
        if (slash <= "tinycloud.".length || slash === action.length - 1) {
          throw new CLIError("USAGE_ERROR", `Invalid action "${action}"; use service/action, e.g. kv/get`, ExitCode.USAGE_ERROR);
        }
        (byService[action.slice(0, slash)] ??= []).push(action);
      }
      const expiry = parseExpiry(options.expiry);
      const recipient = options.to.split("#")[0];
      const { delegation: created } = await node.delegateTo(
        recipient,
        Object.entries(byService).map(([service, serviceActions]) => ({
          service,
          space: "default",
          path: options.path,
          actions: serviceActions
        })),
        { expiry: expiry.getTime() - Date.now(), requireActivation: true }
      ).catch(async (error) => {
        const { PermissionNotInManifestError } = await import("@tinycloud/node-sdk");
        if (error instanceof PermissionNotInManifestError) {
          const needed = error.missing.map((m) => `${m.actions.join(", ")} on space "${m.space ?? "default"}" path "${m.path}"`).join("; ");
          throw new CLIError(
            "PERMISSION_DENIED",
            `This session cannot delegate what was requested. Missing: ${needed}. Sign in again with these permissions.`,
            ExitCode.PERMISSION_DENIED
          );
        }
        throw error;
      });
      const confirmed = (await queryDelegations(node, { direction: "granted" }, created.cid)).find((d) => d.cid === created.cid);
      if (confirmed?.status !== "active") {
        throw new CLIError(
          "DELEGATION_NOT_CONFIRMED",
          confirmed ? `The node lists delegation ${created.cid} as ${confirmed.status}, not active; treat it as not created.` : `The node accepted delegation ${created.cid} but does not list it; treat it as not created.`,
          ExitCode.ERROR
        );
      }
      outputJson({
        cid: created.cid,
        delegateDid: recipient,
        delegatorDid: confirmed.delegatorDid,
        path: options.path,
        actions,
        expiry: created.expiry.toISOString(),
        status: confirmed.status
      });
    } catch (error) {
      return handleError(error);
    }
  });
  delegation.command("list").description("List delegations").option("--granted", "Show only delegations I've granted").option("--received", "Show only delegations I've received").option("--space <space>", "Filter by space name or ID").action(async (options, cmd) => {
    try {
      const globalOpts = cmd.optsWithGlobals();
      const ctx = await ProfileManager.resolveContext(globalOpts);
      const node = await ensureAuthenticated(ctx);
      if (options.granted && options.received) {
        throw new CLIError("USAGE_ERROR", "Use only one of --granted or --received.", ExitCode.USAGE_ERROR);
      }
      if (options.granted && ctx.posture === "delegate-session" && node.address === void 0) {
        const issued = await node.delegationManager.queryAllIssued({ space: options.space });
        if (!issued.ok) throw issuedFailure(issued.error, ctx.host);
        outputJson({
          delegations: issued.data.map(listedDelegation),
          count: issued.data.length,
          note: ISSUED_ORDER_NOTE
        });
        return;
      }
      const delegations = await queryDelegations(node, {
        direction: options.granted ? "granted" : options.received ? "received" : "all",
        space: options.space
      });
      outputJson({
        delegations: delegations.map(listedDelegation),
        count: delegations.length
      });
    } catch (error) {
      return handleError(error);
    }
  });
  delegation.command("info <cid>").description("Get delegation details").option("--space <space>", "Filter by space name or ID").action(async (cid, options, cmd) => {
    try {
      const globalOpts = cmd.optsWithGlobals();
      const ctx = await ProfileManager.resolveContext(globalOpts);
      const node = await ensureAuthenticated(ctx);
      const found = (await queryDelegations(node, { direction: "all", space: options.space })).find((d) => d.cid === cid);
      if (!found) {
        throw new CLIError("NOT_FOUND", `Delegation "${cid}" not found in this account's delegations`, ExitCode.NOT_FOUND);
      }
      outputJson(listedDelegation(found));
    } catch (error) {
      return handleError(error);
    }
  });
  delegation.command("revoke <cid>").description("Revoke a delegation").option("--yes", "Confirm revoking the current sign-in session", false).action(async (cid, options, cmd) => {
    try {
      const globalOpts = cmd.optsWithGlobals();
      const ctx = await ProfileManager.resolveContext(globalOpts);
      const delegateCandidate = ctx.posture === "delegate-session" ? await ensureAuthenticated(ctx) : void 0;
      if (delegateCandidate !== void 0 && delegateCandidate.address === void 0) {
        outputJson(await revokeIssuedDelegation(delegateCandidate, ctx, cid));
        return;
      }
      const session = await ProfileManager.getSession(ctx.profile);
      const currentSession = session && "delegationCid" in session && session.delegationCid === cid;
      if (currentSession) await confirmCurrentSessionRevoke(options.yes === true);
      const prepared = currentSession ? await prepareProfileRemoteLogout(ctx, cid) : void 0;
      const node = prepared?.node ?? delegateCandidate ?? await ensureAuthenticated(ctx);
      const profile = prepared?.profile ?? await ProfileManager.getProfile(ctx.profile);
      const revoked = await revokeDelegationOnNode({
        ctx,
        node,
        profile,
        cid,
        openKeyAcquisition: configuration.openKeyAcquisition
      });
      const replicasRemoved = prepared ? await finishProfileLogout(ctx, { online: prepared, expectedSessionCid: cid }) : void 0;
      outputJson({
        ...revoked,
        ...replicasRemoved === void 0 ? {} : { signedOut: true, replicasRemoved }
      });
    } catch (error) {
      return handleError(error);
    }
  });
}

export {
  issuedFailure,
  revokeIssuedDelegation,
  registerDelegationCommand
};
//# sourceMappingURL=chunk-JGVEY42F.js.map