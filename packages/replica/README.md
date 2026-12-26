# @tinycloud/replica

A durable, read-only local replica of one TinyCloud KV prefix. Sync while online; read the latest locally observed values while offline. Replicas do not support offline writes or SQL data.

**Status: beta feature.** Local replicas are new. Before 1.0, the API and on-disk format may change in a minor release; pin an exact version.

## Requirements

- The TinyCloud node must advertise `kv-sync-v1` in its `/info` response.
- Node.js 22.13 or later, or Bun, for SQLite storage.
- Browser: IndexedDB for durable storage and Web Locks for `sync()`; without Web Locks, local reads remain available but sync is unsupported.
- A device grant covering the configured prefix with both `get` and `sync` abilities.

Install and pin an exact version:

```sh
npm install @tinycloud/replica@0.1.0
```

## Browser

Import the browser API from `@tinycloud/replica/browser`. Open a replica with the signed-in user's identity DID as `principal`, install a device UCAN grant, sync, then read locally:

```ts
import { openReplica, ReplicaError } from "@tinycloud/replica/browser";

declare const spaceId: string;
declare const signedInUserDid: string;
declare const deviceGrant: string;

const replica = await openReplica({
  host: "https://tee.node.tinycloud.xyz",
  space: spaceId,
  prefix: "notes/",
  principal: signedInUserDid,
});

try {
  // Supply the compact UCAN issued to this replica's device DID.
  await replica.installGrant(deviceGrant);
  const report = await replica.sync();
  if (report.status === "busy") {
    console.log("Another tab is syncing.");
  } else {
    // get() and list() only read local storage; neither falls back to the network.
    const result = await replica.get("notes/today.txt");
    if (result.status === "present") {
      const text = new TextDecoder().decode(result.value);
      console.log(text);
    }
    const keys = await replica.list({ prefix: "notes/" });
    console.log(keys.entries.map(({ key }) => key));
  }
} catch (error) {
  if (error instanceof ReplicaError) {
    switch (error.code) {
      case "GRANT_MISSING":
      case "GRANT_EXPIRED":
      case "GRANT_REVOKED":
        // Install or renew authority before syncing/reading.
        break;
      case "SECRETS_OPT_IN_REQUIRED":
      case "NOT_COVERED":
      case "RUNTIME_UNSUPPORTED":
      case "NETWORK_ERROR":
        console.error(error.code, error.message);
        break;
    }
  }
  throw error;
} finally {
  await replica.close();
}
```

`openReplica()` requires `host`, native-form `space`, `prefix`, and `principal`. The principal partitions replicas for signed-in users sharing an origin; it is not an authorization check. The node authorizes each sync. `deviceGrant` above is the compact delegation string (for example `issued.delegation.delegationHeader.Authorization`) for `replica.deviceDid`; the owner must authorize `get` and `sync` on the prefix.

`get()` may return `present`, `content_missing`, `deleted`, `absent`, `coverage_incomplete`, or `not_covered`. Check its status before using a value. `sync()` returns `synced` with a report or `busy` when another tab holds the sync lock. Errors are `ReplicaError` instances with a stable `code`; browser exports `ReplicaError` and `ReplicaErrorCode` from its entry point. Local reads never make network requests, but they remain subject to grant and retention authority.

### KV storage worker assets

`@tinycloud/replica/kv-storage` starts its own module worker on first use unless
`indexedDbReplicaStorage({ worker })` supplies a Worker, URL, string, or factory.
The published ESM client uses a static `new URL("./kv-storage.worker.<sha256>.js", import.meta.url)`
reference. The package build emits that SHA-256-named file alongside the client;
it includes the inlined WASM and requires no separate network fetch or runtime
manifest. Deploy the client and worker together, preserving their relative paths.
Bundlers such as Vite resolve this literal URL into their own emitted worker
asset and may transform its bytes and append a separate bundle fingerprint.

With esbuild (`--bundle --format=esm`), copy `node_modules/@tinycloud/replica/dist/kv-storage.worker.*.js`
beside the emitted JavaScript that references it, preserving the hashed filename.
For a different layout, pass the deployed URL to `indexedDbReplicaStorage({ worker })`.

The package also exports `@tinycloud/replica/kv-storage/worker` as the stable
`kv-storage.worker.js` path for explicit `?url` imports/custom worker layouts.
Its bytes match the SHA-256-named file, but its URL is **not** immutable. Hosts
must serve the hashed worker with `Cache-Control: public, max-age=31536000, immutable`
and must not apply that policy to `kv-storage.worker.js` or any other stable
worker URL. Keep old hashed worker assets available while clients referencing
them may still be cached.

In the separate web SDK integration, the first local open loads the optional
first-import chunk (51,925/67,141 gzip bytes ESM/CJS), deferred IndexedDB
activation chunk (23,117/24,700), and kv-storage worker budget (776,128). That is
approximately 851,170/867,969 gzip bytes beyond the mandatory root on first
use; subsequent opens reuse cacheable hashed assets when the host honors the
immutable cache policy above. These optional costs do not waive the separate
mandatory-root bundle budget. The `@tinycloud/replica/browser` worker
(`replica.worker.js`) has its own 770,093 B gzip ceiling. Both worker ceilings
have zero headroom against the GitHub Bun 1.3.14 / Rust 1.99.0 measurement;
their checker rejects other toolchains before comparing bytes.

## Node and SQLite

The SQLite store API is exported directly from `@tinycloud/replica/sqlite`:

```ts
import { SqliteReplicaStore, loadSqlite } from "@tinycloud/replica/sqlite";

const store = await SqliteReplicaStore.open("./replica-data", { create: true });
// Pass `store` to `new Replica({ store, transport })` from `@tinycloud/replica`.
```

`SqliteReplicaStore.open()` defaults to the runtime's built-in SQLite driver: `node:sqlite` on Node 22.13+ or `bun:sqlite` on Bun. For a managed CLI workflow, use `tc replica` from `@tinycloud/cli`.

For a standalone transport, use `kvSyncTransport(kv, { host })` when the KV client does not expose its node host. Root sync always fetches `/info` and requires `kv-sync-root`; it fails clearly before calling `changes()` when no host is available. An SDK KV service that exposes `host` can use the one-argument `kvSyncTransport(kv)` form. Folder sync does not need feature discovery.

## Security and storage

- A replica stores only the configured KV prefix. The grant may be broader, but keys and values outside the replica prefix are not stored.
- Reads stop when the sync grant expires. A separate node-attested retention grant can allow already-synced reads for a bounded period after expiry; it does not authorize more syncs. A learned revocation blocks reads.
- Replicating the secrets space or a prefix overlapping the `vault` namespace (including bare `vault`) requires explicit `allowSecrets: true` opt-in. This copies encrypted secret material; it does not grant decryption. Decrypt authority is network-wide, not limited to a secret name (TC-755).
- SQLite replica files are mode `0600`; replica data directories are mode `0700`. Browser storage is scoped to the origin; same-origin scripts can access that origin's IndexedDB.

See the [full local replicas guide](https://docs.tinycloud.xyz/guides/local-replicas) for grant setup, CLI usage, retention, error handling, and limitations.
