# Authentication and existing accounts

The profile is local session state. The OpenKey signing identity owns the data. Reuse the identity the owner already uses; do not create a different account or reconnect integrations to obtain agent access. Every login below requests an explicit manifest, so the owner sees and approves exactly what this profile may do.

Keep the user's existing profiles: a profile may hold another app's session (for example a TinyCloud One agent's `applications` session), and logging it in again for a different purpose would drop that authority. Reuse the onboarding profile from `tinycloud onboard`; ask for more with `tinycloud auth request --cap SPEC --grant --no-popup` (or `--manifest FILE --grant --no-popup`), and send the owner the approval link it prints with one line on what it allows. The command finishes on its own once they approve.

## Sign in with an approval link (default)

A manifest login prints one OpenKey approval link and waits. The owner opens it on any device and approves; the command then saves the session and exits. There is no code to paste back.

```bash
tinycloud profile list                         # pick a name that is not taken
tinycloud init --name publisher --key-only
tinycloud --profile publisher auth login --manifest builtin:share-publishing --no-popup
tinycloud --profile publisher context --json
```

The command blocks until the owner approves, so as an agent start it in the background with stderr captured, send the owner the link, then wait:

```bash
tinycloud --profile publisher auth login --manifest builtin:share-publishing --no-popup > login.json 2> login.err &
LOGIN_PID=$!
while ! grep -q 'Approve this request in OpenKey' login.err && kill -0 "$LOGIN_PID" 2>/dev/null; do sleep 1; done
grep -A1 'Approve this request in OpenKey' login.err   # send this link to the owner
wait "$LOGIN_PID"; cat login.json
```

`--no-popup` only skips opening a browser on this machine; leave it out where the owner sits at this machine's browser. Without `--expiry`, a manifest login lasts 1 hour, except `builtin:share-publishing`, which lasts 7 days: every Share link it publishes ends when that session ends, and a link's own default is 7 days. An explicit `--expiry` overrides both; pass one only when the owner wants a different lifetime.

## Device login (only when asked)

Use device login only when the owner asks for a code to type on their phone. Add `--device` to the same command:

```bash
tinycloud --profile publisher auth login --device --manifest builtin:share-publishing
```

- `--manifest FILE` (required with `--device`) is an app manifest (`app_id`, `space`, `permissions`) given as a file path or `base64:<json>`. `builtin:share-publishing` is the built-in manifest for `tinycloud share publish`; [REFERENCE.md](REFERENCE.md#context-and-login) lists exactly what it requests, and the owner's consent page shows every capability. One space per login.
- Device login is for KV-scoped manifests. Every scoped login (device, browser, paste) adds `tinycloud.capabilities/read` on the space root (`""`) when the manifest lacks it: OpenKey requires it to sign any delegation and shows it as required. The CLI refuses the `secrets` space and every `tinycloud.encryption` entry except `tinycloud.encryption/decrypt` on the owner's `default` network (space `default`, empty path) before a device request (`DEVICE_AUTH_UNSUPPORTED_SCOPE`); OpenKey also refuses `tinycloud.sql` and other excluded abilities with `SCOPE_REJECTED`. Request those through [browser or paste login with a manifest](#browser-login-with-a-manifest). Device login cannot grant secret reads.
- `--expiry` sets the session lifetime as a duration counted from approval (`1h`, `7d`, or milliseconds; at least `1m`; a manifest login without `--device` defaults to `1h`, or `7d` for `builtin:share-publishing`; device login at most `30d`, default `30d`). OpenKey signs approval time plus the lifetime, so ISO dates are refused up front (`INVALID_EXPIRY`): an absolute deadline cannot survive an approval that takes longer than the 30 s clock-skew allowance. A signed session that would outlive the requested lifetime is refused.
- `--owner did:pkh:eip155:CHAIN:ADDRESS` refuses an approval by any other identity. Every login on a profile that already recorded an owner DID is held to that owner automatically, whatever wrote it (`tinycloud init`, an earlier login, or `profile.json` with any posture), and `--owner` must agree with it. Only a local-owner-key profile is not pinned. Owner addresses compare case-insensitively; chain id and space name compare exactly. The owner, permissions and expiry recorded for a session only ever come from a verified signed proof; callback-supplied values are dropped.
- An OpenKey account can hold several keys. Each key is a separate owner with its own spaces and data, and one of them is the account's **primary key**. OpenKey preselects the primary key unless the request names an owner. OpenKey reports whether the approving key is primary. The profile records that as `ownerKeyPrimary`, and `tinycloud auth status` shows it (`null` when OpenKey did not say). A login approved by another key succeeds, but prints a warning on stderr. To use a key that is not primary on purpose, pass `--owner` with its did:pkh, also on a plain `auth login` without `--manifest`: OpenKey then preselects that key. The flag is unsigned metadata, never authority.
- Scoped and device logins refuse a profile that holds a local owner key (`LOCAL_OWNER_PROFILE`): a local-owner-key posture, `authMethod: "local"`, or a stored private key, whatever the recorded posture. Use a separate profile.
- A live, unexpired session is replaced only by a scope that keeps everything it holds for the same owner and lasts at least as long: renewing the same manifest, or widening a session the owner narrowed earlier. Anything else, including an approval the owner narrowed, one that signs a caveat (a restriction such as a tenant) onto an action the live session holds unrestricted, or a renewal that would end earlier, refuses with `SESSION_IN_USE` and saves nothing. Use a new profile; pass `--replace-session` only when replacing that session is intended. The check runs on the request before consent and again on the approved scope before saving.
- Approval can take minutes. Before saving, the CLI re-reads the profile, key and session under the profile lock; if another login, key rotation or logout changed them meanwhile, it refuses with `PROFILE_CHANGED_DURING_LOGIN` and saves nothing. The CLI's profile, key and session writers take the same lock, and a failed commit write restores all three before the lock is released. If that restore fails too, the login fails with `PROFILE_STATE_INCONSISTENT` naming each failure; a crash between writes surfaces the same code on the next scoped login; check `tinycloud --profile PROFILE context`, then use `--replace-session` or a new profile. The commit waits up to 45 s for the lock (a crashed holder's lock is reclaimed after 30 s), else `PROFILE_LOCK_TIMEOUT`; other commands that time out on the lock report the same code. Wait for the other tc or MCP process and retry.
- A refusal of an approval OpenKey already granted (`OPENKEY_OWNER_MISMATCH`, `OPENKEY_SCOPE_MISMATCH`, `OPENKEY_GRANT_BROADENED`, `OPENKEY_APPROVAL_NARROWER`, `OPENKEY_PROOF_INVALID`, `OPENKEY_EXPIRY_EXCEEDED`, `DEVICE_AUTH_BINDING_MISMATCH`) leaves a live delegation that this CLI never used and cannot revoke (a login's approval carries no revoke ability). The CLI drops the saved copy of a pasted short code and the pending approval request, deletes the profile's key only when this command created it (a profile it created, which is removed again, or a key held in memory; a key that already existed is kept), and prints one notice on stderr: the delegation's CID, until when OpenKey granted it, whether its key was deleted or still exists on this device, and where to revoke it, https://account.tinycloud.xyz/delegations. Refusals that only mean the approval cannot be saved yet (`AUTH_EXPIRED`, an `OPENKEY_EXPIRY_EXCEEDED` that only exceeds the ceiling because this computer's clock is behind OpenKey's, `SESSION_IN_USE`, `PROFILE_CHANGED_DURING_LOGIN`, `REPLICA_GATED`, `PROFILE_LOCK_TIMEOUT`) keep the saved approval so the same command can finish it, and print no notice.
- The other profile writers follow the same discipline. `tinycloud auth rotate` (local or OpenKey) signs in first and replaces the key and session in that compare-and-commit: an OpenKey rotation does not touch `key.json` until the approval is verified (the new key waits in memory with plain `--paste`, or in the pending approval request's file, mode 0600, by default and with `--paste --renew`), so a refused or interrupted rotation, or a change meanwhile (`PROFILE_CHANGED_DURING_LOGIN`), leaves the old key and session as they were. `tinycloud profile delete` waits for the profile lock and removes the profile's files while holding it; a key, session, delegation or permission-request write that was waiting for the lock meanwhile then fails with `PROFILE_NOT_FOUND` instead of recreating the profile (see REFERENCE.md, Profile lock). A name that is not one path segment fails with `INVALID_PROFILE_NAME`. When `tinycloud auth import` bootstraps a delegate profile's first session, the bootstrap reads and writes under the lock and never replaces a session that appeared after the import checked for one (`PROFILE_CHANGED_DURING_IMPORT`); if the bootstrap itself fails, it is rolled back. If a request-bound import (an artifact with a `requestId`) then fails, its bootstrap is rolled back only if the session and the profile's session DID and space still hold exactly what the bootstrap wrote (other profile changes made meanwhile, such as a new default space, are kept); if another login, logout or profile update replaced them, that newer state is kept and the error says so. Other import forms keep a successful bootstrap when a later step fails.
- A rotation does not revoke the sign-in it replaces: this CLI cannot revoke an OpenKey login delegation. After an OpenKey `tinycloud auth rotate` that replaced a live session, it prints one line on stderr (stdout, the JSON and the exit code do not change): `The previous sign-in (<CID>) stays live until <expiry> unless you have already revoked it, because this CLI cannot revoke it; revoke it at https://account.tinycloud.xyz/delegations.` The CID part is left out when the old session does not hold one, `until it expires` stands in for an unknown date, and nothing is printed when there was no previous session, it had already ended, or the rotation was refused or failed.

While waiting, the command writes one approval line to stderr and keeps polling for the whole approval window (about 10 minutes), riding out dropped connections:

```
Approve on your phone: https://openkey.so/device?user_code=ABCD-EFGH (code ABCD-EFGH)
  Or open https://openkey.so/device and enter code ABCD-EFGH.
  Waiting for approval until 2026-10-02T12:10:00Z. Keep this command running.
```

### Relaying the code as an agent

The command blocks until the owner approves, so a tool call that waits for exit never shows the code in time. Start it in the background with stderr captured, relay the approval line, then wait:

```bash
tinycloud --profile publisher auth login --device --manifest builtin:share-publishing > login.json 2> login.err &
LOGIN_PID=$!
sleep 3; grep 'Approve on your phone' login.err   # send this line to the owner
wait "$LOGIN_PID"; cat login.json
```

Send the owner the link and code through the channel they are already using with you, and say what it grants (for example "publish Share links from this agent"). Only ask them to approve a request you just started. The code alone grants nothing; the owner must sign in to OpenKey and approve. Never send private keys, session files or `session.json` contents.

### What the CLI verifies

Before saving anything the CLI checks that the approval is bound to this transaction, session key, node and Share origin; that its expiry is within the requested lifetime; that the signed SIWE proof names this session key and the expected owner; and that OpenKey's approved set, the relayed delegation and the signed recap agree and stay inside the manifest. Any mismatch saves nothing.

The owner may uncheck capabilities. The JSON result lists `permissions` (approved) and `declined` (unchecked); the CLI also prints declined capabilities to stderr. A declined capability makes the commands that need it fail with a permission error.

Errors: `SCOPE_REJECTED` means OpenKey refuses that capability over device login (the message names it); remove it from the manifest. `DEVICE_AUTH_DENIED` means the owner declined. `DEVICE_AUTH_EXPIRED` means nobody approved in time; run the command again. `DEVICE_AUTH_RATE_LIMITED` means OpenKey received 5 device sign-in requests from this network within 10 minutes; wait before retrying. If OpenKey sends `Retry-After`, the CLI includes that wait in the error hint.

## Browser login with a manifest

On a machine with a browser, request the same manifest through the OpenKey browser flow:

```bash
tinycloud --profile PROFILE auth login --method openkey --manifest /absolute/path/to/manifest.json
```

Normal OpenKey login prints a short approval link on stderr and waits for the owner's approval. Send that link to the owner if the CLI is remote or headless. `--no-popup` skips opening a local browser; it still retrieves the encrypted result automatically, verifies the signed proof, saves the session durably and acknowledges delivery. No pasted code or localhost callback is needed, including when stdout is redirected. Re-run the same command after an interruption to resume if the requested access is unchanged. The request link lasts 24 hours when the profile or `--owner` names the owner, otherwise one hour; that is separate from the requested grant lifetime and the result's retention window. Without `--expiry`, a manifest login requests a one-hour session (seven days for `builtin:share-publishing`) and a login without a manifest keeps the seven-day OpenKey grant default; onboarding explicitly requests 30 days.

`--paste` takes the code the owner sends back; pass it exactly as sent (8-character codes also accept no hyphen or spaces, such as `abcd2345` or `abcd 2345`). By default, `--paste` prints a non-expiring `/delegate` approval link and reads the owner's five-minute, single-use delegation code (or full delegation) from stdin; if stdin ends with no code, the command fails with `PASTE_CODE_MISSING` (exit 3), names the approval URL, and saves nothing. With `--paste --renew [duration]` on `auth login`, `init`, `auth rotate`, or `auth request --grant`, it uses the signed approval link instead (default 90d renewal, or 30d beside secrets, encryption or other sensitive permissions) and prints: "Open this link within <24 hours | 1 hour> to approve: <url>. After you click Approve, paste the 8-character code back here within 5 minutes." In a terminal it then prompts for the code; otherwise it reads the first line on stdin. The request is saved (mode 0600) before the link is shown, so a run with no code on stdin ends with exit 8 and a `pending` object. Run the same command with the code on stdin to resume only if the requested access is unchanged. The code works only for that saved request: a code with no saved request is refused and makes no new request (`APPROVAL_CODE_NO_REQUEST`, exit 2), and a code for another request saves nothing (`APPROVAL_CODE_INVALID`, exit 2). If the code runs out, the approval can still be collected from the matching saved request. `tinycloud init --paste --renew` finishes signing in the profile it made, and `tinycloud auth rotate --paste --renew` moves to the key of its saved request (the current login stays until then). Passing `--renew` and `--no-renew` together is refused (`INVALID_ARGUMENT`, exit 2). End the code with a newline; a final line without one is also accepted. The same signed-proof, owner, live-session, local-owner and commit-time checks apply. Older OpenKey responses without a signed proof are rejected for scoped login; do not drop the manifest to bypass that failure. `--expiry` reaches OpenKey as a lifetime; dates and lifetimes under a minute are refused before approval. `--device --manifest` remains available for eligible KV scopes, but cannot approve a secrets or encryption manifest.

## Secret reads for an agent

The sealed OpenKey link must ask for exactly:

- `tinycloud.kv/get` on each `vault/secrets/<NAME>` in the owner's `secrets` space;
- `tinycloud.encryption/decrypt` on each `urn:tinycloud:encryption:<owner DID>:default/secrets/<lowercase NAME>`;
- the required `tinycloud.capabilities/read` on the `secrets` space root.

For a scoped secret, insert `scoped/<scope>/` after `vault/secrets/` and after `:default/secrets/`. Add one read and one key entry per name. Use explicit entries for sign-in, which skips the `secrets` field. No network-wide decrypt or key-prefix grant. Device sign-in cannot grant these entries.

Set `OWNER` to the owner's `did:pkh:…` account ID, not the agent's `did:key`. Use a fresh CLI store for each request. Keep this `TC_HOME` for retries and reads in the same request only.

```bash
umask 077
TC_HOME=$(mktemp -d) || exit 1
export TC_HOME
NAME=OPENAI_API_KEY
KEY_NAME=$(printf '%s' "$NAME" | tr '[:upper:]' '[:lower:]')
cat > agent-secrets.json <<JSON
{
  "app_id": "my.agent",
  "name": "My agent",
  "space": "secrets",
  "permissions": [
    {"service": "tinycloud.kv", "path": "vault/secrets/$NAME", "actions": ["get"], "skipPrefix": true},
    {"service": "tinycloud.encryption", "path": "urn:tinycloud:encryption:$OWNER:default/secrets/$KEY_NAME", "actions": ["decrypt"]}
  ]
}
JSON
tinycloud init --name agent-secrets --key-only
tinycloud --profile agent-secrets auth login --method openkey --manifest agent-secrets.json \
  --owner "$OWNER" --expiry 1h --no-renew --no-popup
```

Keep the sign-in running and send the printed OpenKey link. **Advanced details** shows the named read and key. After the owner selects **Approve**, the CLI collects the result without a code. If the owner declines an entry, don't ask again unless they say so.

When an agent wants to read a secret, decline any request for your master key, whatever its heading says. To move an older secret, start `secrets migrate` yourself on your own machine; only that move may ask for it.

```bash
umask 077
tinycloud --profile agent-secrets secrets run "$NAME" -- sh -c 'printenv "$1" >/dev/null && echo ready' sh "$NAME" \
  </dev/null 2>secrets-run.err
```

Replace the example command with one that uses the value without printing it. Pass `--scope <scope>` before `--` for a scoped secret. Keep stderr private and never relay a link from a read. If the consumer fails, probe the name with `secrets run NAME -- true` using the same scope and space. Only act on a legacy error from the probe, not the consumer. See [the owner move instructions](REFERENCE.md#scoped-secret-reads-for-agents).

`secrets get -o FILE` checks the destination before reading the secret. It refuses symlinks, directories and devices, then atomically writes an owner-only (0600) file. To end an older grant early, on your own machine use `tinycloud account delegations list --granted --live` to locate the grant by the agent's DID, then `tinycloud account delegations revoke <CID> --space <space shown>`. Stop any renewal in OpenKey Settings. Logging out of the agent's profile does not revoke the grant.

### Asking the owner to add a missing secret

Set up the profile first. Send the add link and the narrow approval link in one message if both are needed. The owner enters the value in Secret Manager, never in chat.

```bash
tinycloud --profile agent-secrets secrets request "$NAME" --owner "$OWNER" --json
tinycloud --profile agent-secrets secrets wait "$NAME" --timeout 90s --json
```

Keep the same scope on both commands. `wait` never signs in or prints a value. Exit 8 means the owner hasn't added the secret yet; rerun `wait` without resending the link. After a CLI upgrade, first run a normal command such as `tinycloud --profile agent-secrets auth caps` to update the profile format. See [the full exit table](REFERENCE.md#asking-the-owner-for-a-secret-request-wait-manage). Call the CLI by absolute path in scripts: the bare `tc` can be iproute2's traffic-control tool.

## More spaces after login

Login covers one space. Request further spaces on the logged-in profile:

```bash
tinycloud --profile PROFILE auth request --manifest FILE --grant --paste
```

`auth request --device` defaults to a 7-day lifetime (`--expiry` to change it, at most `30d`). Without `--device`, `--grant` opens the OpenKey browser flow. Each space's request adds `tinycloud.capabilities/read` on that space's root, which OpenKey requires; a request of only raw decrypt is placed in the profile's primary space. Browser grants require a signed proof for the profile's session key and owner. Only the permissions and expiry in that proof can be activated and stored; an older space-nested decrypt proof, missing or foreign-owner proof, broader grant, wrong space, or too-long expiry is refused without storing a delegation.

`auth request --preset apps-agent [--app APP_ID]...` is a named request for an agent that picks up the user's tiny apps. By default it is read-only: `tinycloud.kv` get, list and `tinycloud.sql` read on the `applications` space, up to 7 days. `--app` (repeatable) narrows every entry to `APP_ID/`. `--write` (needs `--app`, never for the whole space) adds `tinycloud.kv` put on each app's `knowledge/` and `prefs/` folders only, and `tinycloud.sql` write for those apps, which adds, changes and deletes rows. Creating, changing and dropping tables also needs `tinycloud.sql/schema`, which the preset adds only for an app's catalog database: `xyz.tinycloud.sample.healthlog` gets `healthlog`, at the exact path `APP_ID/healthlog` (no trailing slash). Other apps get no schema grant, and the scope notice says so. Every other file under `APP_ID/` stays read-only, including the code and the stored `APP_ID/app/manifest.json` and `APP_ID/app/install.json` (the root-level `APP_ID/manifest.json` and `APP_ID/install.json` are refused too). CREATE, ALTER and DROP need `tinycloud.sql/schema`, which SQL write alone does not carry; nodes before 1.21.6 do not enforce that split, so there SQL write can run them too. Neither variant carries KV delete, SQL admin, schema on any database other than the catalog one, any other service or space, or secrets. The scope is printed in plain words to stderr before any approval link or artifact. `auth grant` prints a scope for every request it signs, built from the request file as it will be signed: the preset wording only when the permissions, the owner's own `applications` space and the 7-day lifetime all match; otherwise one line per entry (service, space, path, actions in words; an unknown service or action is printed raw and marked "unrecognised"; delegation abilities in plain words such as "can give other people or agents access on your behalf") and the requested lifetime. The request file is resolved once, the way the signer reads it (an entry with no `space` is in your `applications` space and is described as that; an empty space is refused; entries with the same service, space and path are merged), and that one list is printed and signed. Each entry is printed once. A request that carries the `tinycloud.vault` shorthand (the signer turns it into KV access on `vault/` for the vault actions you listed, which the printed list would not show), a service the signer cannot sign, or more than one space is refused with exit 2 before anything is printed or signed. The request's `sessionDid` and `requestedExpiry` are checked first. Text from the request is escaped, in error messages too (on a terminal every error message and hint is escaped, and JSON output writes control, bidi, zero-width and separator characters as `\uXXXX` escapes, which parse to the same text, so a redirected stdout with a terminal stderr is safe too), and refusal messages show at most 5 items of 80 characters each. When the request touches an `applications` space and holds any entry the preset could never grant, those entries are marked `!` and listed first under "MORE than the apps-agent preset". Nothing is asked on the terminal and `--yes` is not needed (it is still accepted and does nothing): on an OpenKey profile the owner approves the request in OpenKey, which lists every entry under Advanced details, and the grant is signed only from that approval; on a local-key profile the owner's key signs it. The preset replaces `--cap`, `--permission`, `--manifest` and `--expiry` (combining them is a usage error), and `--device` is refused because device approval cannot grant SQL. An empty path in `--cap` (`tinycloud.kv:applications::get,list`) covers the whole service in that space; a path ending in `/` covers the prefix. The agent's key can pass on access inside its own grant, so a grant is as private as the agent's profile. The owner revokes a grant made through the request, grant, import flow with `tinycloud delegation revoke CID`. A profile whose first grant was revoked or expired has a dead session; import the new grant into a new profile. See the `tinycloud-cli` skill, "Pick up a user's apps".

The owner approves in OpenKey.

## Imported delegations and their request bindings

Delegations stored in a profile's `additional-delegations.json` replay only into that profile's restored session. Compact-UCAN and signed-login (CACAO) grants must carry a verifiable proof and a valid `authorityRequest` binding whose `requested` capabilities contain all of their signed authority. The CLI, `tinycloud secrets get`, and MCP tools all apply this rule; expired records and cross-user compact grants with a verified CID, signature, and signed audience matching the stored transport audience are skipped silently, while refused replay candidates produce fixed-code `STORED_GRANT_SKIPPED` warnings. A stored record whose `delegationHeader` is anything but a single string `Authorization` installs nothing.

- **Request-bound import.** `tinycloud auth import` of an artifact with a `requestId` (from `tinycloud auth grant`, or MCP `tinycloud_auth_import`) binds the delegation to the stored request it was checked against. Importing a stored delegation again this way replaces its record and binding.
- **Import without a request.** `tinycloud auth import` of a bare portable delegation, a stored record, or an envelope with no `requestId`, addressed to this profile's session key, verifies it and binds it to exactly its own signed capabilities: request ID `unbound-import:<cid>`, with an `authorityRequestAudit` note. A signed-login grant must carry its SIWE message and signature; an unproved session-addressed grant fails with `INVALID_AUTH_IMPORT`, and one with an invalid proof fails with `DELEGATION_REJECTED` without being saved. No request limits a valid import: the profile gets the delegation's full signed authority, whatever the artifact's `permissions` say. To limit authority, import against a request instead (`tinycloud auth request --emit`, then `tinycloud auth grant` by the owner, then `tinycloud auth import`). This route never replaces or weakens an existing binding for the same CID.
- **Proofless cross-user imports.** A portable grant with no signed proof is refused with `INVALID_AUTH_IMPORT` even when addressed to another key. It is not written to the profile or grant history and cannot produce repeated replay warnings.
- **Import into a delegate-session profile.** A delegation addressed to a delegate-session profile's own key becomes the profile's session, replacing a live, expired or signed-out one, with or without a `requestId`. `auth status` then reports the delegation's expiry, and commands work until it passes.
- **Expired compact delegations.** A compact-UCAN whose signed expiry has passed, or passes while the import is being stored, fails with `DELEGATION_EXPIRED` (exit 1) and leaves no delegation row or grant-history entry. The session the import replaced (or none) is put back too; if another login or logout changed profile state meanwhile, its newer state is kept.
- **One-time migration.** Records stored by earlier releases have no binding. The first command that restores the profile's own session binds each verifiable record to exactly its own signed capabilities (`migrated:<cid>`, audit note `source: "migration"`) and writes `delegation-binding-migration.json`, listing bound and unbound CIDs. Records without proof cannot be migrated. Migration is best-effort and restartable under the profile lock: an interrupted run or a busy lock defers remaining records to the next command. The runtime never installs an unbound record during that wait or afterward; it reports `unbound` (or `proof_missing` for records without proof).
- Older releases ignore the new fields. They do not enforce bindings, and an older `tinycloud auth import` of a CID that is already stored replaces its record with an unbound one, which this release then refuses until it is imported again.
- **CLI grants.** Signed-login grants from `tinycloud auth request --grant` (OpenKey or local key) and secret-read approvals are checked against the request they answer, then stored with their `siweProof` and bound to their signed capabilities (`cli-grant:<cid>`). A local-key grant of only raw decrypt on the owner's network names no space; it is verified like any other grant. A new grant never replaces an existing bound record for the same CID. Earlier CLI releases stored signed-login grants without a proof: these are now refused with `proof_missing` on every replay path, even if a binding was later added. A grant with proof but without a valid binding reports `unbound`; cross-user delegations addressed to the profile's identity rather than its session key remain separate and are not installed by replay.

The binding is local profile data. It stops records written by other paths from granting authority. A request binding limits a stored grant to its signed authority, but it does not prove where the record came from: anyone who can write the profile store and holds a valid grant for this session key can add one. It does not stop someone who can write the profile directory, who already holds the session key and the signed bytes.

## Stored grants

`tinycloud --profile PROFILE auth grants list --json` reads only the local profile; it makes no node request. Its `session` includes the recomputed session CID when available. Each row reports the stored CID (only if CID-shaped), expiry, source, binding, proof kind, effective scope or stored scope, and `local` verification separately from `node: "not_checked"`. `for_another_key` means the stored audience names another key: this session cannot install it, and its displayed scope is stored metadata rather than locally verified authority. For session-targeted grants, local verification checks compact signatures, CIDs, audience, expiry, resources and binding; for CACAO it checks the owner's signature, audience, lifetime, ReCap, CID and binding. The node still checks delegation chains and revocation, so `local: "verified"` alone is not proof of access. Neither host, request ID nor audit note appears in this output.

The `for_another_key` label requires a valid signed compact audience and CID matching the stored Authorization, plus a matching stored `delegateDID`; an edited transport audience or invalid proof is refused with a reason instead. A double `Bearer` prefix is refused; a single prefix is removed before activation.

`tinycloud --profile PROFILE auth grants remove <cid>` removes all local rows with that exact CID, without contacting the node; delegates may do this. An owner can add `--revoke` to discover the verified local node (unless a host was explicitly selected), revoke there, then remove local rows only after successful revocation; no `--yes` is needed (it is still accepted and does nothing). Delegate-session profiles cannot use `--revoke`. If revocation succeeds but local removal fails, `GRANT_REVOKED_LOCAL_REMOVE_FAILED` includes a hint to retry `auth grants remove <cid>` **without** `--revoke`. `tinycloud delegation revoke <cid>` also revokes a CID directly when its target is known. OpenKey cannot sign raw `urn:cid` ReCap authority today: owner OpenKey revocation falls back to command-scoped `delegation/revoke` on an owner-signed CID-bound space, and fails immediately when no verified fallback space exists. The JavaScript SDK cannot currently issue a delegatee self-revocation, although the node accepts one. Local removal is not revocation.

`tinycloud.delegation/revoke` on a space is space-wide: it can revoke any delegation in that space, including other apps' grants and the owner's own sessions. Request it only for the command that needs it, with a short expiry, and don't keep it: the CLI's own fallback asks for 5 minutes and stores nothing. Never put it in a long-lived grant or an app manifest.

If another process already removed the row after the node revoke, `--revoke` succeeds with `removed: 0`. Other post-revoke local removal errors include the underlying `error.meta.causeCode` (for example `PROFILE_LOCK_TIMEOUT`) so automation can distinguish lock contention from a node failure.

To replace an old grant without a proof, approve again with `tinycloud auth request --grant --paste`, then remove the old CID. If the original artifact still includes `siweProof`, importing it again is also possible.

## Unscoped login and sign-out

`tinycloud init` and `tinycloud auth login` without a manifest request broad default-space consent, including writes, and replace the profile's session as before. Prefer `init --key-only` followed by a scoped login. They still verify OpenKey's signed proof whenever it carries one, the profile records an owner, or `--expiry` is given, and they keep the recorded owner. Non-interactive `auth login` never switches to device mode on its own, and never waits on a browser that cannot open: without `--device --manifest`, `--paste` or `--no-popup` it fails fast with `INTERACTIVE_LOGIN_REQUIRED`.

`tinycloud auth login --method openkey` on a profile that does not exist creates a key-only profile first (a local key and no session, as `init --key-only` does), then continues into the login. Nothing is granted until the owner approves; abandoning the login leaves the key-only profile with no session. A `--manifest` or `--device` login still needs the profile to exist (use `tinycloud init --key-only --name X` first).

Only an explicit `--host` becomes the profile's stored host; `TC_HOST` and a discovered local node apply to that command only. A command that uses the stored session verifies it locally before probing a configured local node (`localNodeUrl`, `localLinkName`); an expired or invalid one is refused without contacting it. Login, logout, rotate, status, whoami, context, node, profile, `space host-request|switch`, `enable` and `auth request` without `--grant` probe as before, as does any command given `--private-key` or `TC_PRIVATE_KEY`, or a profile with no stored session.

`tinycloud auth logout` clears the local session. For OpenKey profiles it also replaces the share-history key (see below); a local-owner key is kept. An agent (delegate-session) profile with no local replica state keeps its key and says so (`keyKept: true`, "Signed out. The key is kept, so a new grant can be imported for it. Grants already made for this key stay valid until they expire unless the owner revokes them."); import a new grant for that key with `tinycloud auth import`. Other logouts report `keyKept: false` ("Signed out. The key was deleted; the next sign-in creates a new one."). It is not node revocation, app disconnection, or removal of an agent's conversation history.

`tinycloud auth logout` (when it deletes the key) and `tinycloud auth rotate` replace the profile's share-history key. Before either runs, the CLI checks the sender history: if it holds unexpired shares, or cannot be read, the command refuses with `SHARE_HISTORY_UNEXPIRED` or `SHARE_HISTORY_UNAVAILABLE` (exit 5) and changes nothing. Pass `--force` to proceed anyway; `auth logout --revoke` also skips the check. After a key change, `share revoke <id>` can no longer revoke a bearer link issued under the old key (`SHARE_ISSUER_KEY_UNAVAILABLE`), so revoke those links first. An unreadable history file is moved aside, never deleted, only by `tinycloud share history recover`, which moves it to `share-history-v2.json.unreadable-<timestamp>`. A replica-enabled `tinycloud auth login` that replaces the key runs the same check; pass `--force` to skip it. A plain re-login that keeps the key is not checked. Local-owner profiles are not checked.

## Verify access

`context` and `auth caps` report local state. A real read of the intended resource is the only proof of access. A 403 can mean a missing capability; a missing or unhosted space means checking the intended location, not switching owner. An expired session needs renewed consent only when a read is needed.

Profile files (`key.json`, `session.json`, `profile.json`, grant history) are written owner-only (0600) in owner-only directories (0700); directories created 0775 by older releases are tightened on the next write.
