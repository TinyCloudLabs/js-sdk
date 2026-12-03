# Hosted MCP: the requester DIDs OpenKey must list (TC-3617)

OpenKey names the hosted MCP ("TinyCloud MCP", "ChatGPT via TinyCloud", ...) only when the approval request is signed by a key listed in `apps/web/src/lib/delegate-link-policy.ts` (`TINYCLOUD_MCP_REQUESTER_DIDS`). Those keys are derived from `TC_MCP_STATE_SECRET` (`packages/mcp/src/requester-keys.ts`), so the DIDs are public values that only someone with the secret can compute. They are not secret and need no new credential.

## Get the DIDs without the secret leaving the CVM

The running image may be older than 0.12.1 and have no `--print-requester-dids`, so run the derivation inside the `mcp` container with its own Node. It prints `label did` lines only.

```bash
phala cvms get tinycloud-mcp --json | jq '.os.is_dev'   # false: no SSH, stop and escalate
phala ssh tinycloud-mcp
unset HISTFILE; command set +o history 2>/dev/null
C=$(docker ps --filter label=com.docker.compose.service=mcp --format '{{.Names}}')
echo "$C"   # exactly one name; stop if empty or more than one
docker exec -i "$C" node - <<'JS'
const { createHmac, createPrivateKey, createPublicKey } = require("node:crypto");
const secret = process.env.TC_MCP_STATE_SECRET;
if (!secret || Buffer.byteLength(secret) < 32) throw new Error("TC_MCP_STATE_SECRET is not set in this container");
const A = "123456789ABCDEFGHJKLMNPQRSTUVWXYZabcdefghijkmnopqrstuvwxyz";
const b58 = (b) => { let n = BigInt("0x" + b.toString("hex")), s = ""; while (n > 0n) { s = A[Number(n % 58n)] + s; n /= 58n; } for (const x of b) { if (x) break; s = "1" + s; } return s; };
for (const label of ["hosted", "chatgpt", "claude", "grok", "muse"]) {
  const seed = createHmac("sha256", secret).update(`openkey-requester:v1:${label}`).digest();
  const key = createPrivateKey({ key: Buffer.concat([Buffer.from("302e020100300506032b657004220420", "hex"), seed]), format: "der", type: "pkcs8" });
  const pub = Buffer.from(createPublicKey(key).export({ format: "jwk" }).x, "base64url");
  console.log(label, "did:key:z" + b58(Buffer.concat([Buffer.from([0xed, 0x01]), pub])));
}
JS
```

Once 0.12.1 is the running image, `docker exec "$C" tinycloud-mcp-http --print-requester-dids` prints the same lines and starts no server. For the test secret `test-secret-that-is-at-least-thirty-two-bytes` both print `hosted did:key:z6MksBJXNyUpE9XueJfoi6vqJroFN59QxbMdS7MwzZxbG1Fq` and the four other lines pinned in `requester-keys.test.ts`.

Do not print `TC_MCP_STATE_SECRET`, and no `env`, `printenv` or `docker inspect` of the container config.

## When the DIDs change

Rotating `TC_MCP_STATE_SECRET`, or changing a label in `requester-keys.ts`, changes the DIDs. OpenKey then shows "Not verified" for new approvals until `TINYCLOUD_MCP_REQUESTER_DIDS` is updated and the web is published. Existing connected accounts are not affected.
