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

**OAuth tenants (one per OpenKey subject, per surface).** The directory name is `HMAC-SHA256(TC_MCP_STATE_SECRET, "tenant:" + subject)` in hex. The same subject gives the same id on every surface; only the parent directory differs:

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

- **Email path.** The OpenKey operator returns every OAuth subject (`sub`) OpenKey has issued for the account to any of the five MCP resources, and every owner DID on the account (the `https://tinycloud.xyz/owner_dids` claim). The TinyCloud One operator adds the owner DID of its transcript path if the account used it. Write each owner DID in canonical form (lowercase address).
- **Wallet path.** The case names the verified owner DID (`did:pkh:eip155:<chain id>:<lowercase address>`) and no subjects. The erase finds OAuth tenants whose `profile.json` or pending approvals record exactly that DID, and the native tenant derived from it. A tenant that records that DID together with another, or whose files cannot be read, is left alone and counted as `ambiguous`. A tenant that never completed an approval records no owner and holds only the connector's own key and session identifiers; a wallet cannot find it. The preview reports how many such tenants exist (`withoutOwnerBinding`) so the ticket says plainly what was not reachable.

Record in the ticket which path was used.

## 3. Ask the requester to disconnect the assistant first

Tell the requester: **disconnect the assistant first, or it can reconnect.** The erase does not revoke, retire or block anything. An assistant that is still authorised starts a fresh, empty tenant on its next request. If the account was on TinyCloud One's MCP transcript path, the TinyCloud One operator removes it from `MCP_CHAT_TEST_ACCOUNTS` (or confirms it was never listed). The erase issues no OpenKey or TinyCloud One writes; disconnecting grants there is a separate step for their operators.

## 4. Preview, then execute

The API is `POST https://mcp.tinycloud.xyz/operator/erase-account`. It exists only when the service is configured with the operator's public key (`TC_MCP_ERASE_OPERATOR_KEY`, an OpenSSH `ssh-ed25519` public key line). It accepts requests signed by that key and no other credential: OAuth and native tokens do not work. Requests carrying an `Origin` header are refused.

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
KEY=<path to the private key matching TC_MCP_ERASE_OPERATOR_KEY>
W=$(mktemp -d)
cat > "$W/erase-account.cjs" <<'JS'
"use strict";
// Hosted MCP account erasure helper. Runs inside the mcp container: node - < erase-account.cjs
// Prints tenant ids, paths and file counts only; never file contents or the state secret.
const { createHmac } = require("node:crypto");
const { existsSync, readdirSync, readFileSync, rmSync } = require("node:fs");
const { join } = require("node:path");

const fail = (message) => { console.error(`STOP: ${message}`); process.exit(1); };
const STATE = process.env.TC_MCP_STATE_DIR || fail("TC_MCP_STATE_DIR is not set");
const SURFACES = ["root", "chatgpt", "claude", "grok", "muse"];
const ID = /^[0-9a-f]{64}$/;
const DID = /^did:pkh:eip155:([1-9][0-9]*):(0x[0-9a-fA-F]{40})$/;
const ADDRESS = /^0x[0-9a-fA-F]{40}$/;
const list = (name) => (process.env[name] || "").split("\n").map((v) => v.trim()).filter(Boolean);
const canonical = (did) => {
  const m = DID.exec(did);
  if (!m) fail(`not an eip155 did:pkh: ${did}`);
  return `did:pkh:eip155:${Number(m[1])}:${m[2].toLowerCase()}`;
};
const addressOf = (did) => (typeof did === "string" ? DID.exec(did.split("#", 1)[0])?.[2].toLowerCase() : undefined);
const tenantsDir = (surface) => (surface === "root" ? join(STATE, "tenants") : join(STATE, surface, "tenants"));
const nativeDir = join(STATE, "native-tenants");
const readJson = (path) => { try { return JSON.parse(readFileSync(path, "utf8")); } catch { return undefined; } };
const children = (dir) => (existsSync(dir) ? readdirSync(dir).filter((name) => ID.test(name)) : []);
const countFiles = (dir) => readdirSync(dir, { withFileTypes: true, recursive: true }).filter((e) => e.isFile()).length;
const ids = (name) => list(name).map((id) => (ID.test(id) ? id : fail(`${name} holds a value that is not a 64-hex id`)));
const targets = () => {
  const dirs = [
    ...ids("ERASE_TENANT_IDS").flatMap((id) => SURFACES.map((s) => join(tenantsDir(s), id))),
    ...ids("ERASE_NATIVE_IDS").map((id) => join(nativeDir, id)),
  ];
  return dirs.length > 0 ? dirs : fail("ERASE_TENANT_IDS and ERASE_NATIVE_IDS are both empty");
};

switch (process.env.ERASE_MODE) {
  case "ids": {
    const secret = process.env.TC_MCP_STATE_SECRET;
    if (!secret || Buffer.byteLength(secret) < 32) fail("TC_MCP_STATE_SECRET is not set in this container");
    const hmac = (value) => createHmac("sha256", secret).update(value).digest("hex");
    if (list("ERASE_SUBJECTS").length + list("ERASE_DIDS").length === 0) fail("ERASE_SUBJECTS and ERASE_DIDS are both empty");
    for (const subject of list("ERASE_SUBJECTS")) console.log(`tenant ${hmac(`tenant:${subject}`)}`);
    for (const did of list("ERASE_DIDS")) console.log(`native ${hmac(`native-tenant:${canonical(did)}`)}`);
    break;
  }
  case "find": {
    const wanted = new Set(list("ERASE_ADDRESSES").map((a) => (ADDRESS.test(a) ? a.toLowerCase() : fail(`not a 0x address: ${a}`))));
    if (wanted.size === 0) fail("ERASE_ADDRESSES is empty");
    let scanned = 0;
    for (const surface of SURFACES) {
      for (const id of children(tenantsDir(surface))) {
        scanned++;
        const agent = join(tenantsDir(surface), id, ".tinycloud", "profiles", "agent");
        const owners = [readJson(join(agent, "profile.json"))?.ownerDid];
        const pending = join(agent, "pending");
        if (existsSync(pending)) {
          for (const file of readdirSync(pending)) {
            if (file.endsWith(".json")) owners.push(...[readJson(join(pending, file))?.ownerDids].flat());
          }
        }
        if (owners.some((did) => wanted.has(addressOf(did)))) console.log(`tenant ${id} (found on ${surface})`);
      }
    }
    for (const id of children(nativeDir)) {
      scanned++;
      const grant = readJson(join(nativeDir, id, ".tinycloud", "native-grant.json"));
      if (wanted.has(addressOf(grant?.ownerDid))) console.log(`native ${id}`);
    }
    console.log(`scanned ${scanned} tenant directories`);
    break;
  }
  case "plan":
  case "verify": {
    let present = 0;
    for (const dir of targets()) {
      if (existsSync(dir)) { present++; console.log(`PRESENT files=${countFiles(dir)} ${dir}`); }
      else console.log(`absent ${dir}`);
    }
    for (const surface of SURFACES) console.log(`count ${surface} tenants=${children(tenantsDir(surface)).length}`);
    console.log(`count native-tenants=${children(nativeDir).length}`);
    if (process.env.ERASE_MODE === "verify" && present > 0) fail(`${present} target directories still exist`);
    break;
  }
  case "delete": {
    if (process.env.ERASE_CONFIRM !== "delete") fail("set ERASE_CONFIRM=delete to delete");
    for (const dir of targets()) {
      if (!existsSync(dir)) { console.log(`absent ${dir}`); continue; }
      rmSync(dir, { recursive: true, force: true });
      console.log(`deleted ${dir}`);
    }
    break;
  }
  default:
    fail("set ERASE_MODE to ids, find, plan, delete or verify");
}
```

**Preview.** Body:

```json
{"mode":"preview","caseRef":"<case ref>","identity":"openkey","subjects":["<sub>"],"ownerDids":["did:pkh:eip155:1:0x…"]}
```

For the wallet path use `"identity":"wallet"`, `"subjects":[]` and the verified DID in `ownerDids`. The reply lists, per surface and native tenant, whether it exists, how many files it holds and how many of each kind (`key`, `profile`, `session`, `additional-delegations`, `auth-requests`, `tc-apps`, `pending`, `native-grant`, `other`). It holds no contents and no identifiers. Check the totals against what the case should hold, put the reply in the ticket, and note `unresolved`.

**Execute.** Send the same body with `"mode":"execute"` and `"planDigest":"<the preview's planDigest>"`, signed with a fresh challenge. The service:

```bash
# Email path: ids from OpenKey's subjects and owner DIDs.
export ERASE_SUBJECTS='<sub 1>
<sub 2>' ERASE_DIDS='did:pkh:eip155:1:0x…'
erase ids

Work that started before the erase (an approval collection, an approval poll, idle cleanup, a native grant being verified, a request in flight) cannot write after it. A request that arrives while the tenant is being erased gets `503` and can retry; the service keeps no record of the erased person and blocks no authorisation.

When the reply is `erased`, put it in the ticket, delete the temporary directory (`rm -r -- "$W"`) and the privacy contact replies to the requester.

## What the erase does not touch

- Parent directories (`tenants/`, `native-tenants/`, the surface directories) and the `mcp-state` volume.
- `<state>/.tinycloud/native-service-key.json`, the connector's shared service identity.
- Other people's tenants.
- Logs. The log shipper forwards only allowlisted event names and codes, with no subject, address or path. The erase writes its outcome as counts only.
- Data outside this server: the account's TinyCloud spaces on the node, its OpenKey account, and TinyCloud One's own records.

## Open points

- Whether Phala keeps snapshots or backups of the `mcp-state` volume.
- Whether OpenKey issues one subject per account or one per OAuth client; the email path needs all of them.

Details: TC-4420
