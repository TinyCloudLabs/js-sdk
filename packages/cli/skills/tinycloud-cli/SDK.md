# Programmatic Usage — @tinycloud/node-sdk

KV and sharing calls return a `Result`: `{ ok: true, data }` or `{ ok: false, error }`. Check `ok` before reading `data`.

## Setup

```typescript
import { TinyCloudNode, ownerFullAccess } from "@tinycloud/node-sdk";

const tc = new TinyCloudNode({ host: "https://node.tinycloud.xyz", privateKey, ...ownerFullAccess("default") });
await tc.signIn();
```

## Key-Value

```typescript
// put() already returns the committed headers.etag — skip redundant post-put get()
const written = await tc.kv.put("key", "value");
const etag = written.ok ? written.data.headers.etag : undefined;

const entry = await tc.kv.get("key");     // entry.data: { data, headers: { etag, ... } }
const keys = await tc.kv.list();          // keys.data: { keys, truncated?, nextCursor? }
// Names starting with a partial segment: list() only matches whole segments
// (node >= 1.19.0), so this standalone helper lists the folder and filters
// client-side. Reads the whole folder: use for type-ahead over small folders.
// import { listMatching } from "@tinycloud/sdk-core/kv-list-matching";
// (TypeScript needs moduleResolution node16/nodenext/bundler to see its types;
// "node" gives TS2307, though the runtime import works.)
const starting = await listMatching(tc.kv, "qa/b");  // Result: keys qa/b00, qa/b01, ...
const meta = await tc.kv.head("key");      // metadata only
await tc.kv.delete("key");

// Bounded batch hydration / metadata checks (max 100 keys/call; never in polling loops)
const batch = await tc.kv.batchGet(["key1", "key2"]);
const heads = await tc.kv.batchHead(["key1", "key2"]);
await tc.kv.batchPut([{ key: "key1", value: { ok: true } }, { key: "key2", value: "v2" }]);

// Incremental delta sync (requires explicit tinycloud.kv/sync; "*" never implies it)
let cursor: string | undefined;
let more = true;
while (more) {
  const page = await tc.kv.changes({ prefix: "notes/", cursor, limit: 100 });
  if (!page.ok) {
    if (page.error.code === "KV_SYNC_RESET_REQUIRED") {
      cursor = undefined;
      continue;
    }
    break;
  }
  cursor = page.data.cursor;
  more = page.data.more;
}
```

### Read-Through Replicas and ETag Caching

Enable SDK read-through caching so repeated `kv.get()` and `kv.list()` calls stay local. Reserve `{ source: "network" }` strictly for existence checks or conflict resolution, never hot paths:

```typescript
import { TinyCloudNode, sqliteReplicaStorage } from "@tinycloud/node-sdk";

const replicated = new TinyCloudNode({
  host: "https://node.tinycloud.xyz",
  privateKey,
  manifest: {
    app_id: "com.example.notes",
    name: "Notes",
    space: "notes",
    prefix: "",
    defaults: false,
    permissions: [{ service: "tinycloud.kv", path: "notes/", actions: ["get", "put"] }],
  },
  replication: {
    enabled: true,
    prefixes: ["notes/"],
    storage: sqliteReplicaStorage({ dir: "./.tinycloud-replicas" }),
  },
});
```

For browser apps, call `registerBrowserReplica(browserReplicaPlugin)` from `@tinycloud/web-sdk/replica` before constructing `TinyCloudWeb` with `replication: { enabled: true, prefixes: ["notes/"] }`.

## Write Hooks (Push over Polling)

Use `tc.hooks.subscribe()` (with `onReady` calling `tc.kv.changes()` initially and on reconnect) or `tc.hooks.register()` webhooks on backends instead of polling timers. Requires explicit `tinycloud.hooks` (`subscribe` / `register`) and `tinycloud.kv` (`sync`) permissions:

```typescript
const stream = tc.hooks.subscribe(
  [{ space: tc.spaceId!, service: "kv", pathPrefix: "notes", abilities: ["tinycloud.kv/put", "tinycloud.kv/del"] }],
  { onReady: () => { void syncDelta(); } },
);
for await (const event of stream) {
  await syncDelta();
}
```

When push is unavailable and fallback polling is required, keep intervals `>= 5` minutes, pause when hidden (`document.visibilityState`), and apply exponential backoff on errors or empty diffs.

## SQLite vs. KV & Session Reuse

- Put structured or queryable collections (>10–20 items) in SQLite (`tc.sql.db("main")`) so filters and sorts run in one query instead of `kv.list()` + *N* `kv.get()` calls; reserve KV for blobs, documents, and checkpoints.
- Reuse `tc.restorableSession` + `tc.restoreSession(...)` (Node) / `persistSession: true` (web) and reuse `tc.useDelegation(...)` handles across requests instead of calling `signIn()` or minting throwaway keys per request.
- Guide: https://docs.tinycloud.xyz/guides/data-access-best-practices

## Sharing

```typescript
const share = await tc.sharing.generate({
  path: "kv/key",
  actions: ["tinycloud.kv/get"],
  expiry: new Date(Date.now() + 7 * 86400000),
});
if (!share.ok) throw new Error(share.error.message);
// share.data.url — the bare `tc1:` token, or `${baseUrl}/share/tc1:...` when you pass `baseUrl`; anyone holding it can read, so keep it out of logs
// share.data.delegation.cid — revocation handle

const received = await tc.sharing.receive(share.data.url);
if (!received.ok) throw new Error(received.error.message);
const shared = await received.data.kv.get("");   // "" is the shared key itself; "x" reads kv/key/x
const value = shared.ok ? shared.data.data : undefined;

await tc.revokeDelegation(share.data.delegation.cid);
```

## Delegations

```typescript
// Mint and activate a delegation (signs with the session, POST /delegate)
const { delegation } = await tc.delegateTo("did:pkh:eip155:1:0x...", [
  { service: "tinycloud.kv", space: "default", path: "kv/shared", actions: ["tinycloud.kv/get"] },
], { expiry: "1h" });

// Account delegation query, POST /delegation/query (what `tinycloud delegation list` uses). It includes
// delegations signed by the session key; account.delegations.list() reads the SQL index and does not.
await tc.account.delegations.query({ direction: "all" });
await tc.delegationManager.revoke(cid);
```

`tinycloud.delegation/revoke` on a space is space-wide: it can revoke any delegation in that space, including other apps' grants and the owner's own sessions. Request it only for the command that needs it, with a short expiry, and don't keep it: the CLI's own fallback asks for 5 minutes and stores nothing. Never put it in a long-lived grant or an app manifest.

## Properties

```typescript
tc.did       // Session key DID (before auth) or primary DID (after auth)
tc.spaceId   // Current space ID
```
