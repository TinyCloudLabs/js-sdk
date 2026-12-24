---
"@tinycloud/node-sdk": minor
"@tinycloud/web-sdk": minor
"@tinycloud/courier": patch
---

`delegateTo` now signs a start time on every session-key delegation, so the delegation can be renewed. Without the `notBefore` option the start is 60 seconds before now, but never before the signed start of the grant it is delegated from. A `notBefore` you pass is used exactly as before.

The expiry does not move. A delegation's signed period is its expiry minus its start, so by default it is up to 60 seconds longer than the `expiry` you asked for; pass `notBefore: new Date()` to sign exactly that length.

`createDelegation` and the other helpers that go through `delegateTo` get the same default. Wallet-signed delegations (`forceWalletSign`) are unchanged.

Use this with a TinyCloud node that accepts a delegation without a start under one that has a start. An earlier node refuses it, which affects a recipient who opens the grant with its own wallet session, or who passes it on with an older SDK.

Courier counts renewal timing from when it issued a grant, as before.

Details: TC-4850
