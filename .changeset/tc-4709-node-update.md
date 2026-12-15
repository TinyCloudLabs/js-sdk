---
"@tinycloud/cli": minor
---

Add `tinycloud node update`. It downloads the node release this CLI pins, checks it against the pinned SHA-256, swaps it in, restarts the node under the same service manager and checks that it comes back with the same node ID and the pinned version. If it does not, the previous release is put back and started. The node's ID, `node.env` and data stay the same. A node that already runs the pinned release is left as it is; one with the pinned release installed but stopped, or still running an older release, is started or restarted on it. A node on a newer release than the pin is left as it is, and one update runs at a time. The release a node runs is the one it reports, or for a stopped node the one recorded when it last ran; `tinycloud setup`, `node service install` and `node start --node-bin` record a release only from the running node.

`--timeout` on the `tinycloud node` commands takes whole milliseconds only: `30s` is refused instead of read as 30 ms.

A release that versions `@tinycloud/cli` now requires the CLI's node pin to match the latest tinycloud-node release. When a newer node release ships, it says to run `bun run --cwd packages/cli generate:node-release` and commit the result.

Details: TC-4709
