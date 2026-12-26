---
"@tinycloud/node-sdk": minor
"@tinycloud/web-sdk": minor
"@tinycloud/courier": patch
"@tinycloud/cli": patch
---

`delegateTo` now signs a start time on session-key delegations, so the node can renew them. This takes effect with a node whose `/info` lists the feature `delegation-inherited-start-v1` (1.26.61 and later). Without the `notBefore` option the start is 60 seconds before now, but never before the signed start of the grant it is delegated from. A `notBefore` you pass is used exactly as before, on every node.

A delegation stays without a start, as before, when:

- the node does not list the feature, or its `/info` cannot be read (when a delegation goes to several nodes: when that is so for any of them);
- the node refuses the default start as not yet valid, because your clock runs ahead of the node's. The delegation is then signed once more without a start. No wallet prompt is involved;
- you pass `onPrepared`. A delegation prepared through it carries no default start, and `onPrepared` runs once in a single `delegateTo` of the node SDK, as before. The web SDK runs the whole `delegateTo` again after registering a missing space through OpenKey, also as before; `onPrepared` then runs for each of the two delegations, and the returned one is the last. Pass `notBefore` as well to sign a start;
- it is signed by the wallet (`forceWalletSign`).

The node renews a session-key delegation only if it carries a start. A wallet-signed one carries `Issued At` instead, which the node accepts for a renewal lease, as before.

With a space on several nodes, a node whose clock is more than 60 seconds behind yours refuses the default start. If another node accepts it, `delegateTo` throws `PartialNodeWriteError`, and the delegation is live on the nodes that accepted it.

If a node is taken back below 1.26.61, it refuses wallet recipients who open delegations made with a default start, and recipients who pass such a delegation on without a start. Sign in again, then delegate again.

The start does not change the expiry, which counts from when the delegation is signed: when `/info` has to be read first, from after that read. A request `delegateTo` refuses itself, such as one the session does not cover, is refused before anything is read. A delegation's signed period is its expiry minus its start, so with the default start it is up to 60 seconds longer than the `expiry` you asked for; pass `notBefore: new Date()` to sign exactly that length.

`createDelegation` and the other helpers that go through `delegateTo` behave the same.

Courier counts renewal timing from when it issued a grant, as before. The setup link that `tinycloud onboard` prints is signed without a start and works as before.

Details: TC-4850
