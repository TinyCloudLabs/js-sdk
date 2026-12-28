# Erasing one account's hosted MCP connector data

Runbook for an emailed request to erase what the hosted MCP server (`https://mcp.tinycloud.xyz`) stores for one account. It covers the connector's own state on the server volume only. The erase runs inside the service, through one operator-signed API; no shell on the host is needed.

**Deadline.** The privacy policy (§14) promises a reply within 30 days. This runbook sets no other deadline.

**Completeness.** Every request covers all five OAuth surfaces (`/mcp`, `/chatgpt/mcp`, `/claude/mcp`, `/grok/mcp`, `/muse/mcp`) and the native tenants. Do this every time, even if the account says it used only one client.

**There is no undo.** An erase deletes the tenant directories. It does not disconnect anything: see step 3.

## Roles

| Role | Does |
|---|---|
| Privacy contact | Receives the email, verifies the requester, owns the ticket, replies to the requester. |
| OpenKey operator | Maps the verified email to the OpenKey account's OAuth subject(s) and owner DIDs. |
| TinyCloud One operator | Confirms whether the account was enabled for TinyCloud One's MCP transcript path, and which owner DID it uses. |
| MCP operator | Holds the pinned erase key and runs the signed requests below. |

Identifiers (email, subject, address) stay in the ticket. Do not paste them into chat, commits or logs.

## What the connector stores

All state lives on the `mcp-state` volume (`TC_MCP_STATE_DIR`).

**OAuth tenants (one per connected MCP app and OpenKey subject, per surface).** The server derives a subject prefix and an MCP app-specific suffix for each directory name. The erase checks active tenants and `closed-tenants/` on every surface, including directories from the earlier layout. Active tenants are under:

```text
<state>/tenants/<id>            /mcp
<state>/chatgpt/tenants/<id>    /chatgpt/mcp
<state>/claude/tenants/<id>     /claude/mcp
<state>/grok/tenants/<id>       /grok/mcp
<state>/muse/tenants/<id>       /muse/mcp
```

Each holds `.tinycloud/profiles/agent/` with `key.json`, `profile.json`, `session.json`, `additional-delegations.json`, `auth-requests.json`, `tc-apps.json` and `pending/<nonce>.json`, plus bookkeeping files.

**Native tenants (TinyCloud One's transcript grant, `/mcp` only).** The directory name is `HMAC-SHA256(TC_MCP_STATE_SECRET, "native-tenant:" + ownerDid)` in hex, with `ownerDid` the canonical `did:pkh:eip155:<chain id>:<lowercase address>`. It holds `.tinycloud/native-grant.json` plus the profile, key and session files.

The erase uses the server's own derivations; no operator computes an id.

## 1. Verify the requester

The privacy contact confirms the request came from the account holder, using one of these and recording which in the ticket:

- **Reply from the verified OpenKey email.** The OpenKey operator confirms the address the request came from is the email on file for the account.
- **One-time code sent there.** The privacy contact sends a random one-time code to that address. The request is verified when the requester replies from that address with the code.
- **A dated, case-named wallet-signed text.** For a requester who cannot use the email. The privacy contact sends the exact text to sign: `Erase my TinyCloud hosted MCP connector data. Case: <case ref>. Date: <YYYY-MM-DD>. Address: <0x address>`. The requester signs it with that address (an EIP-191 personal message) and sends back the signature. The privacy contact checks it on their own machine:

  ```bash
  ERASE_ADDRESS='0x…' ERASE_MESSAGE='<the exact text>' ERASE_SIGNATURE='0x…' sh -c 'cd "$(mktemp -d)" && npm i -s --no-audit --no-fund viem@2.58.8 && node --input-type=module -e '"'"'import { verifyMessage } from "viem"; const { ERASE_ADDRESS: address, ERASE_MESSAGE: message, ERASE_SIGNATURE: signature } = process.env; console.log((await verifyMessage({ address, message, signature })) ? "VALID" : "INVALID")'"'"''
  ```

  Act only on `VALID`, and only if the case ref and date in the text match this request. A smart-contract wallet prints `INVALID`; escalate that case and do not act on it.

## 2. Map the person

- **Email path.** The OpenKey operator returns every OAuth subject (`sub`) OpenKey has issued for the account to any of the five MCP resources, and every owner DID on the account (the `https://tinycloud.xyz/owner_dids` claim). The TinyCloud One operator adds the owner DID of its transcript path if the account used it. Write each owner DID in canonical form (lowercase address). **Every case needs at least one verified owner DID, because the native tenant is found by it: if no DID can be established, stop and resolve it with the OpenKey and TinyCloud One operators first. The service refuses a case without one (`400 erase_request_invalid`), so a case is never reported complete on subjects alone.**
- **Wallet path.** The case names the verified owner DID (`did:pkh:eip155:<chain id>:<lowercase address>`) and no subjects. The erase finds OAuth tenants whose `profile.json` or pending approvals record that DID, and the native tenant derived from it. For an OAuth tenant with no recorded owner, the erase uses owner bindings from other tenants with the same subject prefix on the same surface. A tenant with conflicting or unreadable bindings is left alone and counted as `ambiguous`. If no binding is available, the tenant is counted as `withoutOwnerBinding`. This can include a closed tenant that holds only a saved timezone.

Record in the ticket which path was used.

## 3. Ask the requester to disconnect the assistant first

Tell the requester: **disconnect the assistant first, or it can reconnect.** The erase does not revoke, retire or block anything. An assistant that is still authorised starts a fresh, empty tenant on its next request. The erase issues no OpenKey or TinyCloud One writes and needs no change there: disconnecting grants, or removing an account from a TinyCloud One allowlist, is a separate step owned by their operators, and the mapping in step 2 is read-only.

## 4. Preview, then execute

The API is `POST https://mcp.tinycloud.xyz/operator/erase-account`. It exists only when the service is configured with the operator's public key. To enable it, set the production GitHub environment variable `TC_MCP_ERASE_OPERATOR_KEY` (a variable, not a secret) to one OpenSSH `ssh-ed25519` public key line and run the normal MCP image deploy: the deploy checks the value, passes it to the container, and leaves the endpoint disabled when the variable is blank. A malformed value stops the deploy and is never printed. It accepts requests signed by that key and no other credential: OAuth and native tokens do not work. Requests carrying an `Origin` header are refused.

A request is a JSON body, a one-use challenge and an OpenSSH signature:

1. Ask for a challenge with `{"mode":"challenge"}`. It expires after two minutes and works once.
2. Sign this text (`ssh-keygen -Y sign`, namespace `tinycloud-mcp-erase-account@tinycloud.xyz`):

   ```text
   tinycloud-mcp-erase-account v1
   origin: https://mcp.tinycloud.xyz
   path: /operator/erase-account
   mode: <preview|execute>
   case: <case ref>
   challenge: <the challenge>
   body-sha256: <hex SHA-256 of the exact body bytes>
   ```

3. Send the body with `X-Erase-Challenge: <challenge>` and `X-Erase-Signature: <base64 of the armored signature, one line>`.

Any change to the body, mode, case, challenge or origin invalidates the signature.

```bash
ORIGIN=https://mcp.tinycloud.xyz
ENDPOINT="$ORIGIN/operator/erase-account"
KEY=<path to the private key matching TC_MCP_ERASE_OPERATOR_KEY>
erase_call() (  # $1 = body file with exactly the bytes to send; each call signs in its own scratch directory
  S=$(mktemp -d) || exit 1
  trap 'rm -rf -- "$S"' EXIT
  CH=$(curl -fsS -H 'content-type: application/json' -d '{"mode":"challenge"}' "$ENDPOINT" | jq -er .challenge) || exit 1
  printf 'tinycloud-mcp-erase-account v1\norigin: %s\npath: /operator/erase-account\nmode: %s\ncase: %s\nchallenge: %s\nbody-sha256: %s\n' \
    "$ORIGIN" "$(jq -r .mode "$1")" "$(jq -r .caseRef "$1")" "$CH" "$(sha256sum "$1" | cut -d' ' -f1)" > "$S/message"
  ssh-keygen -Y sign -q -f "$KEY" -n tinycloud-mcp-erase-account@tinycloud.xyz "$S/message" || exit 1
  curl -sS -H 'content-type: application/json' -H "X-Erase-Challenge: $CH" \
    -H "X-Erase-Signature: $(base64 -w0 "$S/message.sig")" --data-binary @"$1" "$ENDPOINT"
)
```

**Preview.** Body:

```json
{"mode":"preview","caseRef":"<case ref>","identity":"openkey","subjects":["<sub>"],"ownerDids":["did:pkh:eip155:1:0x…"]}
```

For the wallet path use `"identity":"wallet"`, `"subjects":[]` and the verified DID in `ownerDids`. The reply lists, per surface and native tenant, whether it exists, how many files it holds and how many of each kind (`key`, `profile`, `session`, `additional-delegations`, `auth-requests`, `tc-apps`, `pending`, `native-grant`, `other`). It holds no contents and no identifiers. Check the totals against what the case should hold, put the reply in the ticket, and note `unresolved`.

**Deployment precondition.** The erase is correct for one service process per `mcp-state` volume, which is how the hosted compose runs (one `mcp` service, one process). The ordering it enforces and the in-memory state it clears live inside that process: do not run a second replica or process on the same volume while erasing.

**Execute.** Send the same body with `"mode":"execute"` and `"planDigest":"<the preview's planDigest>"`, signed with a fresh challenge. The service:

1. checks the plan is still the previewed one: tenant names, files, and each file's identity and change time, from this running service (`409 erase_plan_stale` if anything differs, including a tenant recreated or a file rewritten, or a restart since the preview: preview again);
2. stops new writers to those tenants and waits for work already writing to them (`503 erase_busy` if it does not finish in time: nothing was deleted, try again);
3. reads the plan again and refuses to go on if it moved, or if any path is a symlink or leaves its fixed root (`409 erase_path_unsafe`);
4. deletes each tenant directory (never a parent directory, the shared native service key, logs or any other person's tenant);
5. forgets what the process held in memory for those tenants, and
6. answers `200 {"status":"erased","complete":true}` only after every target is read back as absent and no tenant was left unattributed. If tenants were left alone as `ambiguous` or without an owner binding, the answer is `200 {"status":"targets_erased","complete":false}`: the named targets are gone, the case is not finished, and the ticket stays open. If any target remains, or any step failed after deleting began, the answer is `500 {"status":"partial"}` naming the surfaces left (`interrupted: true` when a step failed); do not tell the requester it is done. Run `preview` again to see what is left.

Work that started before the erase (an approval collection, an approval poll, idle cleanup, a native grant being verified, a request in flight) cannot write after it. A request that arrives while the tenant is being erased gets `503` and can retry; the service keeps no record of the erased person and blocks no authorisation.

When the reply is `erased`, put it in the ticket, and the privacy contact replies to the requester.

## What the erase does not touch

- Parent directories (`tenants/`, `closed-tenants/`, `native-tenants/`, the surface directories) and the `mcp-state` volume.
- `<state>/.tinycloud/native-service-key.json`, the connector's shared service identity.
- Other people's tenants.
- Logs. The log shipper forwards only allowlisted event names and codes, with no subject, address or path. The erase writes its outcome as counts only.
- Data outside this server: the account's TinyCloud spaces on the node, its OpenKey account, and TinyCloud One's own records.

## Open points

- Whether Phala keeps snapshots or backups of the `mcp-state` volume.
- Whether OpenKey issues one subject per account or one per OAuth client; the email path needs all of them.

Details: TC-4420
