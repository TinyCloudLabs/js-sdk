---
"@tinycloud/node-sdk": minor
"@tinycloud/web-sdk": minor
"@tinycloud/courier": patch
"@tinycloud/cli": patch
---

`delegateTo` now signs a start time on session-key delegations, so they can be renewed. This takes effect with a node whose `/info` lists the feature `delegation-inherited-start-v1`. Without the `notBefore` option the start is 60 seconds before now, but never before the signed start of the grant it is delegated from. A `notBefore` you pass is used exactly as before, on every node.

A delegation stays without a start, as before, and so cannot be renewed, when:

- the node does not list the feature, or its `/info` cannot be read (when a delegation goes to several nodes: when that is so for any of them);
- the node refuses the default start as not yet valid, because your clock runs ahead of the node's. The delegation is then signed once more without a start. No wallet prompt is involved. `onPrepared` runs again, and the delegation it receives last is the one returned;
- it is signed by the wallet (`forceWalletSign`).

The start does not change the expiry, which counts from when the delegation is signed: when `/info` has to be read first, from after that read. A request `delegateTo` refuses itself, such as one the session does not cover, is refused before anything is read. A delegation's signed period is its expiry minus its start, so with the default start it is up to 60 seconds longer than the `expiry` you asked for; pass `notBefore: new Date()` to sign exactly that length.

Pass `notBefore: null` for a delegation that must carry no start on any node, for example because the service that reads it limits the signed period. Such a delegation cannot be renewed.

`createDelegation` and the other helpers that go through `delegateTo` behave the same.

Courier counts renewal timing from when it issued a grant, as before. The setup link that `tinycloud onboard` prints is signed without a start and works as before.

Details: TC-4850
