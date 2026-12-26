import {
  addRenewOptions
} from "./chunk-TW3O5F4E.js";
import {
  APPROVAL_TIMEOUT_OPTION_DESCRIPTION
} from "./chunk-6JNWHHMF.js";
import {
  loadAdditionalDelegations
} from "./chunk-56OH6RE7.js";
import {
  ProfileManager,
  resolveProfilePosture
} from "./chunk-UUZ6KA6M.js";
import {
  CLIError,
  handleError,
  wrapError
} from "./chunk-NYQY24DF.js";
import {
  ExitCode,
  discardWarnings,
  formatTable,
  outputJson,
  shouldOutputJson
} from "./chunk-3RSXBCGK.js";

// src/commands/auth-command.ts
import { CLI_NAME as CLI_NAME2 } from "@tinycloud/operations/cli-name";

// src/lib/yes-flag.ts
var UNNEEDED_YES_DESCRIPTION = "No longer needed; accepted and ignored";
function noteUnneededYes(yes) {
  if (yes === true && !shouldOutputJson()) process.stderr.write("--yes is no longer needed and has no effect.\n");
}

// src/commands/auth-grants.ts
import { CLI_NAME } from "@tinycloud/operations/cli-name";
var CID = /^bafkr4i[a-z2-7]{52}$/;
function record(value) {
  return value !== null && typeof value === "object" && !Array.isArray(value) ? value : void 0;
}
function isoDate(value) {
  if (typeof value !== "string" && !(value instanceof Date)) return null;
  const date = value instanceof Date ? value : new Date(value);
  return Number.isFinite(date.getTime()) ? date.toISOString() : null;
}
async function localContext(options) {
  const profileName = options.profile ?? process.env.TC_PROFILE ?? (await ProfileManager.getConfig()).defaultProfile;
  const profile = await ProfileManager.getProfile(profileName);
  const ctx = await ProfileManager.resolveContext({
    ...options,
    profile: profileName,
    host: options.host ?? process.env.TC_HOST ?? profile.host
  });
  return { ctx, profile };
}
function storedScope(value, PermissionEntrySchema) {
  const parsed = PermissionEntrySchema.array().safeParse(record(value)?.permissions);
  return parsed.success ? parsed.data : [];
}
function storedProof(value, binding) {
  const kind = binding.storedDelegationKind(value);
  if (kind === "signed-login") return "siwe";
  if (kind === "compact") return "compact";
  if (kind === "other") return "missing";
  const header = record(record(record(value)?.delegation)?.delegationHeader)?.Authorization;
  if (typeof header !== "string") return null;
  return binding.withoutBearer(header).includes(".") ? "compact" : "missing";
}
async function listedGrant(value, index, options, deps) {
  const delegation = record(record(value)?.delegation);
  const rawCid = delegation?.cid;
  const expiry = isoDate(delegation?.expiry);
  const forAnotherKey = options.node !== void 0 && deps.binding.storedDelegationForAnotherKey(value, options.node);
  const inspection = forAnotherKey ? void 0 : await deps.binding.inspectStoredDelegation(value, options);
  const source = deps.binding.storedDelegationSource(value);
  return {
    index,
    cid: typeof rawCid === "string" && CID.test(rawCid) ? rawCid : null,
    expiry,
    expired: expiry !== null && Date.parse(expiry) <= Date.now(),
    local: inspection?.local ?? "for_another_key",
    reason: inspection?.local === "refused" ? inspection.reason : null,
    node: "not_checked",
    bound: deps.artifacts.DelegationRequestBindingSchema.safeParse(record(value)?.authorityRequest).success,
    proof: storedProof(value, deps.binding),
    source,
    scope: inspection?.local === "verified" ? inspection.effectivePermissions : storedScope(value, deps.artifacts.PermissionEntrySchema),
    scopeSource: inspection?.local === "verified" ? "signed" : "stored"
  };
}
function localSessionCid(session, host, TinyCloudNodeCtor) {
  const header = record(session.delegationHeader)?.Authorization;
  const cid = session.delegationCid;
  if (typeof header !== "string" || typeof cid !== "string" || !CID.test(cid)) return null;
  try {
    return new TinyCloudNodeCtor({ host }).computeDelegationCid(header) === cid ? cid : null;
  } catch {
    return null;
  }
}
function renderList(result) {
  if (shouldOutputJson()) {
    outputJson(result);
    return;
  }
  process.stdout.write(`Profile: ${result.profile}
`);
  process.stdout.write(`Session CID: ${result.session?.cid ?? "unavailable"}` + (result.session?.cid ? ` (current session; revoke with ${CLI_NAME} delegation revoke ${result.session.cid})
` : "\n"));
  process.stdout.write(`Local verification: ${result.localVerification}; node validation and revocation are not checked.
`);
  process.stdout.write(formatTable(
    ["CID", "LOCAL", "EXPIRES", "SOURCE", "BOUND", "SCOPE"],
    result.grants.map((grant) => [
      grant.cid ?? "\u2014",
      grant.local === "refused" ? `refused (${grant.reason})` : grant.local === "for_another_key" ? "for another key (not installable here)" : grant.local,
      grant.expiry ?? "\u2014",
      grant.source,
      grant.bound ? "yes" : "no",
      grant.scope.map((permission) => `${permission.service}:${permission.space ?? "default"}:${permission.path}:${permission.actions.join(",")}`).join("; ") || "\u2014"
    ])
  ) + "\n");
}
function registerAuthGrantsCommand(auth, options = {}) {
  const grants = auth.command("grants").description("Inspect and remove locally stored grants");
  grants.command("list").description("Inspect locally stored grants without asking the node (node chain and revocation remain unchecked)").action(async (_options, cmd) => {
    try {
      const [{ TinyCloudNode }, artifacts, binding, { restoreProfileSessionNode }] = await Promise.all([
        import("@tinycloud/node-sdk"),
        import("@tinycloud/operations/artifacts"),
        import("@tinycloud/operations/delegation-binding"),
        import("./sdk-YMMIVWPQ.js")
      ]);
      const { ctx, profile } = await localContext(cmd.optsWithGlobals());
      const session = record(await ProfileManager.getSession(ctx.profile));
      const restored = await restoreProfileSessionNode(ctx);
      const node = "node" in restored ? restored.node : void 0;
      const entries = await loadAdditionalDelegations(ctx.profile);
      const grants2 = await Promise.all(entries.map((entry, index) => listedGrant(entry, index, {
        node,
        host: ctx.host,
        ...node ? { resolveSpace: binding.operationSpaceResolver(node, profile.spaceId) } : {}
      }, { artifacts, binding })));
      const sessionCid = session === void 0 ? null : localSessionCid(session, ctx.host, TinyCloudNode);
      renderList({
        profile: ctx.profile,
        session: session === void 0 ? null : {
          cid: sessionCid,
          label: sessionCid === null ? null : "current session",
          expiresAt: isoDate(session.expiresAt ?? session.expiry)
        },
        localVerification: "node" in restored ? "available" : restored.unavailable,
        grants: grants2
      });
    } catch (error) {
      return handleError(error);
    }
  });
  grants.command("remove <cid>").description("Remove locally stored grants for exactly this CID; optionally revoke as the owner").option("--revoke", "Revoke on the node before removing local grants").option("--yes", UNNEEDED_YES_DESCRIPTION, false).action(async (cid, flags, cmd) => {
    try {
      noteUnneededYes(flags.yes);
      const { ctx, profile } = await localContext(cmd.optsWithGlobals());
      if (flags.revoke && resolveProfilePosture(profile) === "delegate-session") {
        throw new CLIError(
          "REVOKE_UNAUTHORIZED",
          "A delegate-session profile cannot revoke a stored grant. Remove it locally or ask its owner to revoke it.",
          ExitCode.PERMISSION_DENIED
        );
      }
      if (!CID.test(cid)) {
        throw new CLIError("INVALID_ARGUMENT", "Expected a delegation CID.", ExitCode.USAGE_ERROR);
      }
      const entries = await loadAdditionalDelegations(ctx.profile);
      const matched = entries.filter((entry) => record(record(entry)?.delegation)?.cid === cid);
      if (matched.length === 0) {
        throw new CLIError("GRANT_NOT_FOUND", `No locally stored grant has CID ${cid}.`, ExitCode.NOT_FOUND);
      }
      const { removeStoredDelegations } = await import("./permissions-7Y6CUHCV.js");
      if (flags.revoke) {
        const [{ inspectStoredDelegation, operationSpaceResolver }, { ensureAuthenticated }, { revokeDelegationOnNode }] = await Promise.all([
          import("@tinycloud/operations/delegation-binding"),
          import("./sdk-YMMIVWPQ.js"),
          import("./revoke-delegation-MMTABEIQ.js")
        ]);
        const revokeCtx = await ProfileManager.resolveContext({ ...cmd.optsWithGlobals(), profile: ctx.profile });
        const node = await ensureAuthenticated(revokeCtx);
        const resolveSpace = operationSpaceResolver(node, profile.spaceId);
        let localTarget = matched[0];
        for (const candidate of matched) {
          const inspection = await inspectStoredDelegation(candidate, { node, host: revokeCtx.host, resolveSpace });
          if (inspection.local === "verified") {
            localTarget = candidate;
            break;
          }
        }
        const revoked = await revokeDelegationOnNode({
          ctx: revokeCtx,
          profile,
          node,
          cid,
          localTarget,
          openKeyAcquisition: options.openKeyAcquisition
        });
        let removed;
        try {
          removed = await removeStoredDelegations(ctx.profile, cid);
        } catch (error) {
          const cause = wrapError(error);
          if (cause.code === "GRANT_NOT_FOUND") {
            removed = 0;
          } else {
            throw new CLIError(
              "GRANT_REVOKED_LOCAL_REMOVE_FAILED",
              `Delegation ${cid} was revoked on the node, but its local grant could not be removed (${cause.code}).`,
              ExitCode.ERROR,
              {
                causeCode: cause.code,
                hint: `Do not use --revoke again. After fixing local profile storage, run: ${CLI_NAME} --profile ${ctx.profile} auth grants remove ${cid}`
              }
            );
          }
        }
        discardWarnings(cid);
        const result = {
          profile: ctx.profile,
          cid,
          removed,
          revoked: true,
          targetSpaceSource: revoked.targetSpaceSource,
          authorityScopeSource: revoked.authorityScopeSource,
          authorityScopeReason: revoked.authorityScopeReason
        };
        if (shouldOutputJson()) outputJson(result);
        else process.stdout.write(`Revoked ${cid} and removed ${removed} local grant${removed === 1 ? "" : "s"}.
`);
      } else {
        const removed = await removeStoredDelegations(ctx.profile, cid);
        discardWarnings(cid);
        const result = {
          profile: ctx.profile,
          cid,
          removed,
          revoked: false,
          warning: "Only local copies were removed; the node delegation was not revoked."
        };
        if (shouldOutputJson()) outputJson(result);
        else process.stdout.write(`Removed ${removed} local grant${removed === 1 ? "" : "s"} for ${cid}. The node delegation was not revoked.
`);
      }
    } catch (error) {
      return handleError(error);
    }
  });
}

// src/commands/auth-command.ts
var SHARE_PUBLISHING_MANIFEST_REF = "builtin:share-publishing";
var APPS_AGENT_PRESET = "apps-agent";
var APPS_AGENT_EXPIRY_DAYS = 7;
function registerAuthCommand(program, options) {
  const auth = program.command("auth").description("Authentication management");
  registerAuthGrantsCommand(auth, { openKeyAcquisition: options?.openKeyAcquisition });
  const login = auth.command("login").description("Authenticate with TinyCloud").option("--device", "Approve on another device, such as a phone, through OpenKey. Needs a KV-scoped --manifest. It can ask for decrypt on the default network, which covers every encrypted item in it. Secrets and SQL need browser or --paste login.").option("--paste", "Print a non-expiring approval link and read back the delegation code from stdin (five-minute single-use code or full delegation). Add --renew to use a signed approval link (24h for a named owner, 1h otherwise) with an 8-character code and renewal; a run with no code ends pending (exit 8) and a re-run picks up the approval").option("--no-popup", "Print the OpenKey URL without opening a browser").option("--method <method>", "Authentication method: local or openkey").option("--manifest <fileOrBase64>", `Request only this manifest's permissions (one space, plus raw encryption network entries); its \`secrets\` are left out and requested with \`${CLI_NAME2} auth request --grant --manifest <m> --secrets-only\`; ${SHARE_PUBLISHING_MANIFEST_REF} covers \`${CLI_NAME2} share publish\``).option("--expiry <duration>", `OpenKey session lifetime, e.g. 1h or 7d (with --manifest: default 7d, renewed by the default lease; 1h when the manifest asks for encryption permissions other than ${SHARE_PUBLISHING_MANIFEST_REF}'s; device login: at most 30d, default 30d)`);
  addRenewOptions(login, {
    renew: "Ask the owner to let this sign-in renew itself for up to this long after approval (default 90d, or 30d beside secrets, encryption or other sensitive permissions; at most 365d, or 30d beside sensitive permissions). Must be longer than --expiry. On non-paste sign-in, 90d is the default for non-sensitive permissions; with --paste, --renew opts into renewal with a signed approval link and an 8-character code",
    noRenew: "Ask for a sign-in that ends at its --expiry, with no renewal (cannot be combined with --renew)"
  });
  login.option("--owner <did>", "Sign in as this owner (did:pkh:eip155:CHAIN:ADDRESS): OpenKey preselects that key, e.g. one that is not the account's primary key, and an approval by any other identity is refused. With --manifest, also names the secrets owner for a manifest's `secrets` on a profile with no recorded owner").option("--replace-session", "Scoped or device login: replace this profile's live session even though the new scope would narrow, change or shorten it (prefer a new profile)").option("--force", "Replica-enabled OpenKey login: replace the stored session key even when recorded shares could not be checked or hold unexpired shares that need the current key").option("--keys <folder>", "Also let this sign-in create and use encryption keys in this folder (for example `qa`). The node must support named keys. With OpenKey, the first time on a profile also needs `--owner`.").option("--replication-prefix <prefix>", "Add replication get+sync authority for a folder prefix ending in /, or root (repeatable)", (prefix, values = []) => [...values, prefix]).option("--replication-allow-secrets", "Allow replication of secret material (network-wide decrypt warning)").action(async (cmdOptions, cmd) => (await import("./auth-I7C33AM5.js")).runAuthLogin(cmdOptions, cmd));
  auth.command("logout").description(`Clear the local session and remove local replicas. An agent (delegate-session) profile with no local replica state keeps its key, so a new grant can be imported for it; other profiles' keys are deleted and the next sign-in creates a new one. With --revoke, revoke owner-controlled node grants and the session CID before deleting local files.`).option("--keep-replicas", "Keep legacy replicas only when this profile has no replica gate or flag-owned state").option("--revoke", "Revoke owner-controlled grants and the session CID on the node before local logout").option("--discard-local-changes", "Approve deletion of the exact local replica paths and identities listed before logout; with --revoke, deletion waits for every node receipt").option("--approve-inventory <token>", "After a refused pending remote logout, confirm the exact changed paths printed by the previous command; requires --discard-local-changes").option("--force", "Log out even when recorded shares could not be checked or hold unexpired shares that need the current session key (no effect when the key is kept)").action(async (cmdOptions, cmd) => (await import("./auth-I7C33AM5.js")).runAuthLogout(cmdOptions, cmd));
  const rotate = auth.command("rotate").description("Rotate the active profile session key").option("--paste", "Print a non-expiring approval link and read back the delegation code from stdin (the new key stays in memory until approved). Add --renew to use a signed approval link (24h for a named owner, 1h otherwise) with an 8-character code and renewal; the request is saved so a run with no code ends pending (exit 8) and a re-run picks up the approval").option("--no-popup", "Print the OpenKey URL without opening a browser").option("--force", "Rotate even when recorded shares could not be checked or hold unexpired shares that need the current session key");
  addRenewOptions(rotate, {
    renew: "Ask the owner to let the rotated sign-in renew itself (default 90d, or 30d beside sensitive permissions; at most 365d, or 30d beside sensitive permissions). On non-paste rotation, 90d is the default for non-sensitive permissions; with --paste, --renew opts into renewal with a signed approval link and an 8-character code",
    noRenew: "Ask for a rotated sign-in with no renewal (cannot be combined with --renew)"
  });
  rotate.action(async (cmdOptions, cmd) => (await import("./auth-I7C33AM5.js")).runAuthRotate(cmdOptions, cmd));
  auth.command("status").description("Show current authentication state").action(async (cmdOptions, cmd) => (await import("./auth-I7C33AM5.js")).runAuthStatus(cmdOptions, cmd));
  const request = auth.command("request").description("Create a TinyCloud permission request artifact").option(
    "--cap <spec>",
    "Capability spec: tinycloud.<service>:<space>:<path>:<actions-csv> (repeatable)",
    (value, previous) => [...previous, value],
    []
  ).option("--permission <file>", 'JSON permission request: { "permissions": PermissionEntry[] }').option("--manifest <fileOrBase64>", "Manifest file, base64:<json>, or raw base64 JSON").option(
    "--expiry <duration>",
    "Grant lifetime (e.g. 1h, 7d). Defaults to 30d and never outlasts your session."
  ).option("--emit [file]", "Emit the request artifact to stdout, or write it to file when provided").option("--grant", "Grant the requested permissions immediately with this owner profile").option("--yes", UNNEEDED_YES_DESCRIPTION, false).option("--no-popup", "Print the OpenKey URL without opening a browser when granting with OpenKey").option("--device", "With --grant: approve on another device (e.g. a phone) through OpenKey device authorization (KV-scoped; SQL needs browser login)").option(
    "--preset <name>",
    `Request a named permission set instead of --cap: ${APPS_AGENT_PRESET} is READ-ONLY on the applications space (kv get/list + sql read, ${APPS_AGENT_EXPIRY_DAYS} days); add --write --app <app_id> to also let the agent change that app's data (see --write)`
  ).option(
    "--app <app_id>",
    `With --preset ${APPS_AGENT_PRESET}: limit the grant to this app's <app_id>/ prefix (recommended); repeatable`,
    (value, previous) => [...previous, value],
    []
  ).option("--write", `With --preset ${APPS_AGENT_PRESET}: also let the agent add and change the named --app apps' data: write their knowledge/ and prefs/ files (kv put) and add, change or delete their table rows (sql write). Their code, manifest and install record stay read-only. Creating, changing or dropping tables is granted only for an app's catalog database (today Health Log's healthlog)`).option("--paste", "With --grant on an OpenKey profile: print a non-expiring approval link and read back the delegation code from stdin (five-minute single-use code or full delegation). Add --renew to use a signed approval link (24h for a named owner, 1h otherwise) with an 8-character code and renewal; a run with no code ends pending (exit 8) and a re-run picks up the approval").option("--timeout <duration>", APPROVAL_TIMEOUT_OPTION_DESCRIPTION).option("--fresh", "With --grant on an OpenKey owner profile: ask the owner for a new approval even if the current grants already cover the request. The old grant is kept (not removed, not revoked); the output lists the new CIDs and, from local storage, the stored grants that already covered the request. Revoke is by CID: revoke each to end access").option("--secrets-only", "With --manifest: request only the manifest's secrets (its vault reads and their decrypt), which `auth login --manifest` leaves out. Lasts 1h unless --expiry names longer, at most 7d");
  addRenewOptions(request, {
    renew: "With --grant through an OpenKey approval link: ask the owner to let this grant renew itself for up to this long after approval (default 90d, or 30d beside encryption or secrets; at most 365d, or 30d beside encryption or secrets). Must be longer than --expiry. Off by default"
  });
  request.action(async (cmdOptions, cmd) => (await import("./auth-I7C33AM5.js")).runAuthRequest(cmdOptions, cmd));
  auth.command("import [source]").description("Import a TinyCloud delegation or permission request artifact").option("--stdin", "Read the JSON artifact from stdin").option("--paste", "Read the JSON artifact from stdin").action(async (source, cmdOptions, cmd) => (await import("./auth-I7C33AM5.js")).runAuthImport(source, cmdOptions, cmd));
  auth.command("grant [request]").description("Grant a TinyCloud permission request artifact to its requester").option("--stdin", "Read the JSON request artifact from stdin").option("--paste", "Read the JSON request artifact from stdin").option("--yes", UNNEEDED_YES_DESCRIPTION, false).option("--timeout <duration>", APPROVAL_TIMEOUT_OPTION_DESCRIPTION).action(async (source, cmdOptions, cmd) => (await import("./auth-I7C33AM5.js")).runAuthGrant(source, cmdOptions, cmd));
  auth.command("retry [requestId]").description("Check whether a stored permission request is now satisfied").option("--last", "Use the latest stored permission request for this profile").option("--exec", "Run the captured command when the request is covered").action(async (requestId, cmdOptions, cmd) => (await import("./auth-I7C33AM5.js")).runAuthRetry(requestId, cmdOptions, cmd));
  auth.command("caps").description("Show granted capabilities for the active session").option("--diff <spec>", "Show missing capabilities for a spec").option("--history", "Show recent permission grants").action(async (cmdOptions, cmd) => (await import("./auth-I7C33AM5.js")).runAuthCaps(cmdOptions, cmd));
  auth.command("whoami").description("Show identity information").action(async (cmdOptions, cmd) => (await import("./auth-I7C33AM5.js")).runAuthWhoami(cmdOptions, cmd));
}

export {
  noteUnneededYes,
  registerAuthCommand
};
//# sourceMappingURL=chunk-VI6ZGSOP.js.map