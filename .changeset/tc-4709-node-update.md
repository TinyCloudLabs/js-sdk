---
"@tinycloud/cli": minor
---

Add `tinycloud node update`. It downloads the node release this CLI pins, checks it against the pinned SHA-256, swaps it in, restarts the node and checks its health. If the new release does not come up healthy, it puts the previous one back. The node's ID, `node.env` and data stay the same. Running it on a node that already runs the pinned release changes nothing.

The release check now requires the CLI's node pin to match the latest tinycloud-node release. When a newer node release ships, it says to run `bun run --cwd packages/cli generate:node-release` and commit the result.

Details: TC-4709
