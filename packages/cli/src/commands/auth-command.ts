import { Command } from "commander";
import { CLI_NAME } from "@tinycloud/operations/cli-name";
import { UNNEEDED_YES_DESCRIPTION } from "../lib/yes-flag.js";
import { APPROVAL_TIMEOUT_OPTION_DESCRIPTION } from "../auth/approval-wait.js";
import { addRenewOptions } from "../auth/renew-options.js";
import { registerAuthGrantsCommand } from "./auth-grants.js";
import type { OpenKeyAcquisition } from "./auth.js";

const SHARE_PUBLISHING_MANIFEST_REF = "builtin:share-publishing";
const APPS_AGENT_PRESET = "apps-agent";
const APPS_AGENT_EXPIRY_DAYS = 7;

export function registerAuthCommand(program: Command, options?: { openKeyAcquisition?: OpenKeyAcquisition }): void {
  const auth = program.command("auth").description("Authentication management");
  registerAuthGrantsCommand(auth, { openKeyAcquisition: options?.openKeyAcquisition });

  const login = auth
    .command("login")
    .description("Authenticate with TinyCloud")
    .option("--device", "Approve on another device, such as a phone, through OpenKey. Needs a KV-scoped --manifest. It can ask for decrypt on the default network, which covers every encrypted item in it. Secrets and SQL need browser or --paste login.")
    .option("--paste", "Print a non-expiring approval link and read back the delegation code from stdin (five-minute single-use code or full delegation). Add --renew to use a signed approval link (24h for a named owner, 1h otherwise) with an 8-character code and renewal; a run with no code ends pending (exit 8) and a re-run picks up the approval")
    .option("--no-popup", "Print the OpenKey URL without opening a browser")
    .option("--method <method>", "Authentication method: local or openkey")
    .option("--manifest <fileOrBase64>", `Request only this manifest's permissions (one space, plus raw encryption network entries); its \`secrets\` are left out and requested with \`${CLI_NAME} auth request --grant --manifest <m> --secrets-only\`; ${SHARE_PUBLISHING_MANIFEST_REF} covers \`${CLI_NAME} share publish\``)
    .option("--expiry <duration>", `OpenKey session lifetime, e.g. 1h or 7d (with --manifest: default 7d, renewed by the default lease; 1h when the manifest asks for encryption permissions other than ${SHARE_PUBLISHING_MANIFEST_REF}'s; device login: at most 30d, default 30d)`);
  addRenewOptions(login, {
    renew: "Ask the owner to let this sign-in renew itself for up to this long after approval (default 90d, or 30d beside secrets, encryption or other sensitive permissions; at most 365d, or 30d beside sensitive permissions). Must be longer than --expiry. On non-paste sign-in, 90d is the default for non-sensitive permissions; with --paste, --renew opts into renewal with a signed approval link and an 8-character code",
    noRenew: "Ask for a sign-in that ends at its --expiry, with no renewal (cannot be combined with --renew)",
  });
  login
    .option("--owner <did>", "Sign in as this owner (did:pkh:eip155:CHAIN:ADDRESS): OpenKey preselects that key, e.g. one that is not the account's primary key, and an approval by any other identity is refused. With --manifest, also names the secrets owner for a manifest's `secrets` on a profile with no recorded owner")
    .option("--replace-session", "Scoped or device login: replace this profile's live session even though the new scope would narrow, change or shorten it (prefer a new profile)")
    .option("--force", "Replica-enabled OpenKey login: replace the stored session key even when recorded shares could not be checked or hold unexpired shares that need the current key")
    .option("--keys <folder>", "Also let this sign-in create and use encryption keys in this folder (for example `qa`). The node must support named keys. With OpenKey, the first time on a profile also needs `--owner`.")
    .option("--replication-prefix <prefix>", "Add replication get+sync authority for a folder prefix ending in /, or root (repeatable)", (prefix: string, values: string[] = []) => [...values, prefix])
    .option("--replication-allow-secrets", "Allow replication of secret material (network-wide decrypt warning)")
    .action(async (cmdOptions, cmd) => (await import("./auth.js")).runAuthLogin(cmdOptions, cmd));

  auth
    .command("logout")
    .description(`Clear the local session and remove local replicas. An agent (delegate-session) profile with no local replica state keeps its key, so a new grant can be imported for it; other profiles' keys are deleted and the next sign-in creates a new one. With --revoke, revoke owner-controlled node grants and the session CID before deleting local files.`)
    .option("--keep-replicas", "Keep legacy replicas only when this profile has no replica gate or flag-owned state")
    .option("--revoke", "Revoke owner-controlled grants and the session CID on the node before local logout")
    .option("--discard-local-changes", "Approve deletion of the exact local replica paths and identities listed before logout; with --revoke, deletion waits for every node receipt")
    .option("--approve-inventory <token>", "After a refused pending remote logout, confirm the exact changed paths printed by the previous command; requires --discard-local-changes")
    .option("--force", "Log out even when recorded shares could not be checked or hold unexpired shares that need the current session key (no effect when the key is kept)")
    .action(async (cmdOptions, cmd) => (await import("./auth.js")).runAuthLogout(cmdOptions, cmd));

  const rotate = auth
    .command("rotate")
    .description("Rotate the active profile session key")
    .option("--paste", "Print a non-expiring approval link and read back the delegation code from stdin (the new key stays in memory until approved). Add --renew to use a signed approval link (24h for a named owner, 1h otherwise) with an 8-character code and renewal; the request is saved so a run with no code ends pending (exit 8) and a re-run picks up the approval")
    .option("--no-popup", "Print the OpenKey URL without opening a browser")
    .option("--force", "Rotate even when recorded shares could not be checked or hold unexpired shares that need the current session key");
  addRenewOptions(rotate, {
    renew: "Ask the owner to let the rotated sign-in renew itself (default 90d, or 30d beside sensitive permissions; at most 365d, or 30d beside sensitive permissions). On non-paste rotation, 90d is the default for non-sensitive permissions; with --paste, --renew opts into renewal with a signed approval link and an 8-character code",
    noRenew: "Ask for a rotated sign-in with no renewal (cannot be combined with --renew)",
  });
  rotate.action(async (cmdOptions, cmd) => (await import("./auth.js")).runAuthRotate(cmdOptions, cmd));

  auth
    .command("status")
    .description("Show current authentication state")
    .action(async (cmdOptions, cmd) => (await import("./auth.js")).runAuthStatus(cmdOptions, cmd));

  const request = auth
    .command("request")
    .description("Create a TinyCloud permission request artifact")
    .option(
      "--cap <spec>",
      "Capability spec: tinycloud.<service>:<space>:<path>:<actions-csv> (repeatable)",
      (value, previous: string[]) => [...previous, value],
      [],
    )
    .option("--permission <file>", "JSON permission request: { \"permissions\": PermissionEntry[] }")
    .option("--manifest <fileOrBase64>", "Manifest file, base64:<json>, or raw base64 JSON")
    .option(
      "--expiry <duration>",
      "Grant lifetime (e.g. 1h, 7d). Defaults to 30d and never outlasts your session.",
    )
    .option("--emit [file]", "Emit the request artifact to stdout, or write it to file when provided")
    .option("--grant", "Grant the requested permissions immediately with this owner profile")
    .option("--yes", UNNEEDED_YES_DESCRIPTION, false)
    .option("--no-popup", "Print the OpenKey URL without opening a browser when granting with OpenKey")
    .option("--device", "With --grant: approve on another device (e.g. a phone) through OpenKey device authorization (KV-scoped; SQL needs browser login)")
    .option(
      "--preset <name>",
      `Request a named permission set instead of --cap: ${APPS_AGENT_PRESET} is READ-ONLY on the applications space (kv get/list + sql read, ${APPS_AGENT_EXPIRY_DAYS} days); add --write --app <app_id> to also let the agent change that app's data (see --write)`,
    )
    .option(
      "--app <app_id>",
      `With --preset ${APPS_AGENT_PRESET}: limit the grant to this app's <app_id>/ prefix (recommended); repeatable`,
      (value: string, previous: string[]) => [...previous, value],
      [],
    )
    .option("--write", `With --preset ${APPS_AGENT_PRESET}: also let the agent add and change the named --app apps' data: write their knowledge/ and prefs/ files (kv put) and add, change or delete their table rows (sql write). Their code, manifest and install record stay read-only. Creating, changing or dropping tables is granted only for an app's catalog database (today Health Log's healthlog)`)
    .option("--paste", "With --grant on an OpenKey profile: print a non-expiring approval link and read back the delegation code from stdin (five-minute single-use code or full delegation). Add --renew to use a signed approval link (24h for a named owner, 1h otherwise) with an 8-character code and renewal; a run with no code ends pending (exit 8) and a re-run picks up the approval")
    .option("--timeout <duration>", APPROVAL_TIMEOUT_OPTION_DESCRIPTION)
    .option("--fresh", "With --grant on an OpenKey owner profile: ask the owner for a new approval even if the current grants already cover the request. The old grant is kept (not removed, not revoked); the output lists the new CIDs and, from local storage, the stored grants that already covered the request. Revoke is by CID: revoke each to end access")
    .option("--secrets-only", "With --manifest: request only the manifest's secrets (its vault reads and their decrypt), which `auth login --manifest` leaves out. Lasts 1h unless --expiry names longer, at most 7d");
  addRenewOptions(request, {
    renew: "With --grant through an OpenKey approval link: ask the owner to let this grant renew itself for up to this long after approval (default 90d, or 30d beside encryption or secrets; at most 365d, or 30d beside encryption or secrets). Must be longer than --expiry. Off by default",
  });
  request.action(async (cmdOptions, cmd) => (await import("./auth.js")).runAuthRequest(cmdOptions, cmd));

  auth
    .command("import [source]")
    .description("Import a TinyCloud delegation or permission request artifact")
    .option("--stdin", "Read the JSON artifact from stdin")
    .option("--paste", "Read the JSON artifact from stdin")
    .action(async (source: string | undefined, cmdOptions, cmd) =>
      (await import("./auth.js")).runAuthImport(source, cmdOptions, cmd));

  auth
    .command("grant [request]")
    .description("Grant a TinyCloud permission request artifact to its requester")
    .option("--stdin", "Read the JSON request artifact from stdin")
    .option("--paste", "Read the JSON request artifact from stdin")
    .option("--yes", UNNEEDED_YES_DESCRIPTION, false)
    .option("--timeout <duration>", APPROVAL_TIMEOUT_OPTION_DESCRIPTION)
    .action(async (source: string | undefined, cmdOptions, cmd) =>
      (await import("./auth.js")).runAuthGrant(source, cmdOptions, cmd));

  auth
    .command("retry [requestId]")
    .description("Check whether a stored permission request is now satisfied")
    .option("--last", "Use the latest stored permission request for this profile")
    .option("--exec", "Run the captured command when the request is covered")
    .action(async (requestId: string | undefined, cmdOptions, cmd) =>
      (await import("./auth.js")).runAuthRetry(requestId, cmdOptions, cmd));

  auth
    .command("caps")
    .description("Show granted capabilities for the active session")
    .option("--diff <spec>", "Show missing capabilities for a spec")
    .option("--history", "Show recent permission grants")
    .action(async (cmdOptions, cmd) => (await import("./auth.js")).runAuthCaps(cmdOptions, cmd));

  auth
    .command("whoami")
    .description("Show identity information")
    .action(async (cmdOptions, cmd) => (await import("./auth.js")).runAuthWhoami(cmdOptions, cmd));
}
