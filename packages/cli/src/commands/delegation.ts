import { Command } from "commander";
import { createInterface } from "node:readline";
import { finishProfileLogout, prepareProfileRemoteLogout, type OpenKeyAcquisition } from "./auth.js";
import { ProfileManager } from "../config/profiles.js";
import { isInteractive, outputJson } from "../output/formatter.js";
import { handleError, CLIError, cliErrorFromService } from "../output/errors.js";
import { ExitCode } from "../config/constants.js";
import { ensureAuthenticated } from "../lib/sdk.js";
import { revokeDelegationOnNode } from "../lib/revoke-delegation.js";
import { parseExpiry } from "../lib/duration.js";
import { CLI_NAME } from "@tinycloud/operations/cli-name";
import { PermissionNotInManifestError, type AccountDelegationRecord, type TinyCloudNode } from "@tinycloud/node-sdk";
import { DelegationRenewalError } from "@tinycloud/node-sdk/delegation-renewal";
import { FileRenewalStateStore, renewalStateDirectory } from "@tinycloud/node-sdk/delegation-renewal-file-store";
import { exitCodeFor, makeDeliver, planRenewal, runRenewOnce, runRenewWatch } from "../lib/delegation-renew.js";
import { leaseCliError, leaseOutput, leaseStatusOutput, leasesOutput, leaseUntil } from "../lib/delegation-lease.js";
import { safeJsonStringify } from "../output/safe-text.js";

type DelegationQueryOptions = { direction: "granted" | "received" | "all"; space?: string };

/** Every page of the account delegation query, stopping early once `until` is seen. */
async function queryDelegations(
  node: TinyCloudNode,
  options: DelegationQueryOptions,
  until?: string,
): Promise<AccountDelegationRecord[]> {
  const found: AccountDelegationRecord[] = [];
  let cursor: string | undefined;
  do {
    const page = await node.account.delegations.query({ ...options, limit: 100, cursor });
    if (!page.ok) {
      if (page.error.code === "PERMISSION_DENIED") {
        throw new CLIError(
          "PERMISSION_DENIED",
          `This session cannot read delegations: it lacks tinycloud.delegation/list. Run \`${CLI_NAME} auth login\` again to grant it.`,
          ExitCode.PERMISSION_DENIED,
        );
      }
      throw cliErrorFromService(page.error);
    }
    found.push(...page.data.items);
    cursor = page.data.nextCursor;
  } while (cursor && !(until && found.some((d) => d.cid === until)));
  return found;
}

function listedDelegation(d: AccountDelegationRecord) {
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
    resources,
  };
}

const ISSUED_ORDER_NOTE = "Sorted by delegation ID, not by date.";

/** Maps the SDK's issued-delegation errors to CLI errors; everything else takes the common mapping. */
function issuedFailure(
  error: { code: string; message: string; meta?: Record<string, unknown> },
  host: string,
): CLIError {
  if (error.code === "UNSUPPORTED_OPERATION") {
    return new CLIError(
      "ISSUED_DELEGATIONS_UNAVAILABLE",
      `${host} can't list the delegations you issued yet.`,
      ExitCode.NODE_ERROR,
    );
  }
  if (error.code === "CHAIN_TOO_DEEP") {
    return new CLIError(
      "CHAIN_TOO_DEEP",
      "The node can't check this delegation chain right now because it's too long. Try again later.",
      ExitCode.NODE_ERROR,
      { status: 503 },
    );
  }
  if (error.code === "INVALID_CURSOR") {
    return new CLIError(
      "INVALID_CURSOR",
      "The node couldn't continue the list. Run the command again.",
      ExitCode.NODE_ERROR,
      { status: 400 },
    );
  }
  return cliErrorFromService(error);
}

/**
 * Revokes a delegation this profile's own key issued, with a revocation signed by that key and no
 * proof. Revoking a delegation that is already revoked succeeds like a first revocation (the node answers 200).
 */
async function revokeIssuedDelegation(node: TinyCloudNode, ctx: { profile: string; host: string }, cid: string) {
  const result = await node.delegationManager.revokeIssued(cid);
  if (result.ok) return { cid: result.data.cid, revoked: true as const };
  if (result.error.code === "PERMISSION_DENIED") {
    throw new CLIError(
      "REVOKE_UNAUTHORIZED",
      `The node refused this revocation: ${result.error.message}.`,
      ExitCode.PERMISSION_DENIED,
      {
        status: result.error.meta?.status,
        hint: `A profile can revoke only the delegations its own key issued. See them with \`${CLI_NAME} --profile ${ctx.profile} delegation list --granted\`.`,
      },
    );
  }
  if (result.error.code === "NOT_FOUND") {
    throw new CLIError("TARGET_NOT_FOUND", `The node has no delegation "${cid}".`, ExitCode.NOT_FOUND);
  }
  throw issuedFailure(result.error, ctx.host);
}

async function confirmCurrentSessionRevoke(yes: boolean): Promise<void> {
  if (yes) return;
  const warning = "This is your current sign-in session; revoking it signs you out";
  if (!isInteractive() || !process.stdin.isTTY) {
    throw new CLIError("CONFIRMATION_REQUIRED", `${warning}. Re-run with --yes to confirm.`, ExitCode.USAGE_ERROR);
  }
  process.stderr.write(`${warning}.\n`);
  const prompt = createInterface({ input: process.stdin, output: process.stderr });
  try {
    const answer = await new Promise<string>((resolve) => prompt.question("Revoke this session? [y/N] ", resolve));
    if (!/^y(es)?$/i.test(answer.trim())) {
      throw new CLIError("REQUEST_CANCELLED", "Current session revocation cancelled.", ExitCode.ERROR);
    }
  } finally {
    prompt.close();
  }
}

export function registerDelegationCommand(
  program: Command,
  configuration: { openKeyAcquisition?: OpenKeyAcquisition } = {},
): void {
  const delegation = program.command("delegation").description("Manage delegations");

  delegation
    .command("create")
    .description("Create a delegation")
    .requiredOption("--to <did>", "Recipient DID")
    .requiredOption("--path <path>", "KV path scope")
    .requiredOption("--actions <actions>", "Comma-separated actions (e.g., kv/get,kv/list)")
    .option("--expiry <duration>", "Expiry duration (e.g., 1h, 7d, ISO date)", "1h")
    .option("--leasable", "Sign a start time so the node can later renew it with `delegation lease`")
    .action(async (options, cmd) => {
      try {
        const globalOpts = cmd.optsWithGlobals();
        const ctx = await ProfileManager.resolveContext(globalOpts);
        const node = await ensureAuthenticated(ctx);

        const actions: string[] = options.actions.split(",").map((a: string) => {
          const trimmed = a.trim();
          return trimmed.startsWith("tinycloud.") ? trimmed : `tinycloud.${trimmed}`;
        });
        const byService: Record<string, string[]> = {};
        for (const action of actions) {
          const slash = action.indexOf("/");
          if (slash <= "tinycloud.".length || slash === action.length - 1) {
            throw new CLIError("USAGE_ERROR", `Invalid action "${action}"; use service/action, e.g. kv/get`, ExitCode.USAGE_ERROR);
          }
          (byService[action.slice(0, slash)] ??= []).push(action);
        }

        const expiry = parseExpiry(options.expiry);
        // `tc profile show` prints a did:key with a #fragment; the node wants the bare DID.
        const recipient = options.to.split("#")[0];

        // delegateTo signs the delegation and activates it with the node
        // (POST /delegate); the node does not serve tinycloud.delegation/create.
        // The space must be explicit: an entry without one targets the
        // "applications" space, not the session's default space.
        const { delegation: created } = await node.delegateTo(
          recipient,
          Object.entries(byService).map(([service, serviceActions]) => ({
            service,
            space: "default",
            path: options.path,
            actions: serviceActions,
          })),
          { expiry: expiry.getTime() - Date.now(), requireActivation: true, ...(options.leasable ? { leasable: true } : {}) },
        ).catch((error: unknown) => {
          if (error instanceof PermissionNotInManifestError) {
            const needed = error.missing
              .map((m) => `${m.actions.join(", ")} on space "${m.space ?? "default"}" path "${m.path}"`)
              .join("; ");
            throw new CLIError(
              "PERMISSION_DENIED",
              `This session cannot delegate what was requested. Missing: ${needed}. Sign in again with these permissions.`,
              ExitCode.PERMISSION_DENIED,
            );
          }
          throw error;
        });

        // Read back through the node before reporting success.
        const confirmed = (await queryDelegations(node, { direction: "granted" }, created.cid)).find((d) => d.cid === created.cid);
        if (confirmed?.status !== "active") {
          throw new CLIError(
            "DELEGATION_NOT_CONFIRMED",
            confirmed
              ? `The node lists delegation ${created.cid} as ${confirmed.status}, not active; treat it as not created.`
              : `The node accepted delegation ${created.cid} but does not list it; treat it as not created.`,
            ExitCode.ERROR,
          );
        }

        outputJson({
          cid: created.cid,
          delegateDid: recipient,
          delegatorDid: confirmed.delegatorDid,
          path: options.path,
          actions,
          expiry: created.expiry.toISOString(),
          status: confirmed.status,
        });
      } catch (error) {
        return handleError(error);
      }
    });

  delegation
    .command("list")
    .description("List delegations")
    .option("--granted", "Show only delegations I've granted")
    .option("--received", "Show only delegations I've received")
    .option("--space <space>", "Filter by space name or ID")
    .action(async (options, cmd) => {
      try {
        const globalOpts = cmd.optsWithGlobals();
        const ctx = await ProfileManager.resolveContext(globalOpts);
        const node = await ensureAuthenticated(ctx);

        if (options.granted && options.received) {
          throw new CLIError("USAGE_ERROR", "Use only one of --granted or --received.", ExitCode.USAGE_ERROR);
        }
        // The delegate path needs both the profile's posture and a restored session with no owner
        // (wallet or OpenKey) authority: the posture is unsigned metadata and a verified owner sign-in
        // overrides it.
        if (options.granted && ctx.posture === "delegate-session" && node.address === undefined) {
          // A delegate's `--granted` is what its own key issued: the node answers it for that key alone.
          const issued = await node.delegationManager.queryAllIssued({ space: options.space });
          if (!issued.ok) throw issuedFailure(issued.error, ctx.host);
          outputJson({
            delegations: issued.data.map(listedDelegation),
            count: issued.data.length,
            note: ISSUED_ORDER_NOTE,
          });
          return;
        }
        // The node's account delegation query (POST /delegation/query). Unlike
        // `account delegations list`, it includes delegations signed by a session key.
        const delegations = await queryDelegations(node, {
          direction: options.granted ? "granted" : options.received ? "received" : "all",
          space: options.space,
        });

        outputJson({
          delegations: delegations.map(listedDelegation),
          count: delegations.length,
        });
      } catch (error) {
        return handleError(error);
      }
    });

  delegation
    .command("info <cid>")
    .description("Get delegation details")
    .option("--space <space>", "Filter by space name or ID")
    .action(async (cid: string, options, cmd) => {
      try {
        const globalOpts = cmd.optsWithGlobals();
        const ctx = await ProfileManager.resolveContext(globalOpts);
        const node = await ensureAuthenticated(ctx);

        // The node has no per-CID read; look the CID up in the account delegation query.
        const found = (await queryDelegations(node, { direction: "all", space: options.space })).find((d) => d.cid === cid);
        if (!found) {
          throw new CLIError("NOT_FOUND", `Delegation "${cid}" not found in this account's delegations`, ExitCode.NOT_FOUND);
        }

        outputJson(listedDelegation(found));
      } catch (error) {
        return handleError(error);
      }
    });

  delegation
    .command("renew [cid]")
    .description("Re-issue delegations this profile issued, with a later expiry")
    .option("--keep", "Mark <cid> renewable (no renewal now) so --all and --watch renew it and its successors")
    .option("--stop", "Take the renewable mark off <cid>")
    .option("--all", "Renew the delegations marked renewable that end within --within, once")
    .option("--watch", "Keep running and renew the marked delegations ahead of expiry, until interrupted or --until")
    .option("--within <duration>", "Renew delegations that end within this long (--all, --watch)", "3d")
    .option("--every <duration>", "How often --watch checks", "5m")
    .option("--until <duration>", "With --keep or --watch: how long the mark or the watch lasts (default 30d)")
    .option("--max-renewals <n>", "With --keep or --watch: stop after this many renewals")
    .option("--expiry <duration>", "Lifetime of each new delegation (default: the old one's own lifetime)")
    .option("--revoke-previous", "Revoke the old delegation once the new one is recorded (default: let it expire)")
    .option("--disable-sub-delegation", "Make the new delegation terminal: its holder may not re-delegate it")
    .option("--allow-sub-delegation", "Let the holder re-delegate the new delegation. Without a flag the old delegation's own setting is copied; when it cannot be read the new one is terminal")
    .option("--deliver-to <dir>", "Write each new delegation to <dir>/<cid>.json (private file)")
    .option("--exec <command>", "Run a command for each new delegation with it on stdin ($TC_RENEWED_CID, $TC_SUPERSEDES_CID are set); a non-zero exit counts as not delivered")
    .action(async (cid: string | undefined, options, cmd) => {
      try {
        const plan = planRenewal({ ...options, ...(cid === undefined ? {} : { cid }) });
        const globalOpts = cmd.optsWithGlobals();
        const ctx = await ProfileManager.resolveContext(globalOpts);
        const node = await ensureAuthenticated(ctx);
        const profileDir = await ProfileManager.ensureProfileDir(ctx.profile);
        const store = new FileRenewalStateStore(renewalStateDirectory(profileDir));
        const deliver = makeDeliver(plan);
        if (plan.mode === "watch") {
          const controller = new AbortController();
          const stop = () => controller.abort();
          process.once("SIGINT", stop);
          process.once("SIGTERM", stop);
          await runRenewWatch(
            node.delegations,
            plan,
            store,
            (line) => { process.stdout.write(`${safeJsonStringify(line)}\n`); },
            controller.signal,
            deliver,
          );
          return;
        }
        const { output, failed } = await runRenewOnce(node.delegations, plan, store, deliver);
        outputJson(output);
        if (failed) process.exitCode = ExitCode.ERROR;
      } catch (error) {
        if (error instanceof DelegationRenewalError) {
          return handleError(new CLIError(error.code.toUpperCase().replaceAll("-", "_"), error.message, exitCodeFor(error.code), { hint: error.nextStep }));
        }
        return handleError(error);
      }
    });

  /** The node-side renewal lease: this profile's key signs it, the node renews the delegation by itself. */
  const withLeases = async (cmd: Command, run: (api: TinyCloudNode["delegations"], store: FileRenewalStateStore) => Promise<unknown>) => {
    try {
      const ctx = await ProfileManager.resolveContext(cmd.optsWithGlobals());
      const node = await ensureAuthenticated(ctx);
      const profileDir = await ProfileManager.ensureProfileDir(ctx.profile);
      outputJson(await run(node.delegations, new FileRenewalStateStore(renewalStateDirectory(profileDir))));
    } catch (error) {
      return handleError(leaseCliError(error) ?? error);
    }
  };

  delegation
    .command("lease <cid>")
    .description("Have the node renew a delegation this profile issued, by itself, until --until (signed with this profile's session key)")
    .requiredOption("--until <duration>", "How long the lease lasts (for example 7d; at most 31d)")
    .action(async (cid: string, options, cmd) => withLeases(cmd, async (api, store) =>
      leaseOutput(await api.lease(cid, { until: leaseUntil(options.until), store }))));

  delegation
    .command("lease-status <cid>")
    .description("Ask the node for the state of a lease this profile signed")
    .action(async (cid: string, _options, cmd) => withLeases(cmd, async (api, store) =>
      leaseStatusOutput(await api.leaseStatus(cid, { store }))));

  delegation
    .command("leases")
    .description("List the leases this profile signed")
    .action(async (_options, cmd) => withLeases(cmd, async (api, store) =>
      leasesOutput(await api.leases({ store }))));

  delegation
    .command("stop-renewal <cid>")
    .description("Stop the node renewing a delegation this profile leased (enable it again with enable-renewal)")
    .action(async (cid: string, _options, cmd) => withLeases(cmd, async (api, store) =>
      leaseStatusOutput(await api.stopRenewal(cid, { store }))));

  delegation
    .command("enable-renewal <cid>")
    .description("Let the node renew a stopped lease again")
    .action(async (cid: string, _options, cmd) => withLeases(cmd, async (api, store) =>
      leaseStatusOutput(await api.enableRenewal(cid, { store }))));

  delegation
    .command("revoke <cid>")
    .description("Revoke a delegation")
    .option("--yes", "Confirm revoking the current sign-in session", false)
    .action(async (cid: string, options, cmd) => {
      try {
        const globalOpts = cmd.optsWithGlobals();
        const ctx = await ProfileManager.resolveContext(globalOpts);
        // As for `list`: a delegate-posture profile takes the session-key path only while its restored
        // session carries no owner authority; an owner sign-in under that posture takes the owner path.
        const delegateCandidate = ctx.posture === "delegate-session" ? await ensureAuthenticated(ctx) : undefined;
        if (delegateCandidate !== undefined && delegateCandidate.address === undefined) {
          // A delegate revokes what its own key issued; it never asks its owner for revoke authority.
          outputJson(await revokeIssuedDelegation(delegateCandidate, ctx, cid));
          return;
        }
        const session = await ProfileManager.getSession(ctx.profile);
        const currentSession = session && "delegationCid" in session && session.delegationCid === cid;
        if (currentSession) await confirmCurrentSessionRevoke(options.yes === true);
        const prepared = currentSession ? await prepareProfileRemoteLogout(ctx, cid) : undefined;
        // The prepared node restored the exact retained session without a
        // replica runtime; ordinary SDK creation must not bypass the marker.
        const node = prepared?.node ?? delegateCandidate ?? await ensureAuthenticated(ctx);
        const profile = prepared?.profile ?? await ProfileManager.getProfile(ctx.profile);
        const revoked = await revokeDelegationOnNode({
          ctx, node, profile, cid,
          openKeyAcquisition: configuration.openKeyAcquisition,
        });
        const replicasRemoved = prepared
          ? await finishProfileLogout(ctx, { online: prepared, expectedSessionCid: cid })
          : undefined;
        outputJson({
          ...revoked,
          ...(replicasRemoved === undefined ? {} : { signedOut: true, replicasRemoved }),
        });
      } catch (error) {
        return handleError(error);
      }
    });
}
