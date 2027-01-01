---
"@tinycloud/node-sdk": minor
"@tinycloud/web-sdk": minor
"@tinycloud/sdk-core": minor
"@tinycloud/courier": patch
"@tinycloud/cli": patch
---

`delegateTo` now signs a start time on session-key delegations. The start makes a delegation eligible for renewal; the renewal itself takes a lease from the delegation's issuer. This applies when every node a delegation is sent to lists `delegation-inherited-start-v1` in its `/info` (1.26.61 and later), for signed-in and restored sessions.

The default start is 60 seconds before now, but never before the signed start of the grant the delegation is made from. It does not change the expiry. The signed period (expiry minus start) is up to 60 seconds longer than the `expiry` you asked for; pass `notBefore: new Date()` to sign at most that length.

**Passing on a delegation with a default start:** leave `notBefore` out or use one no earlier than that delegation's start. An earlier one is refused with 401. This is a change if you backdate: delegations made without `notBefore` had no start before, so an earlier `notBefore` was accepted. It also applies to recipients who use an earlier SDK version.

**Clocks:** the start is left out when the SDK can read a node's time and the start would be later than that. Where it cannot, as in most browsers, a node refuses the delegation with 401 if your clock is more than 60 seconds ahead of the node's. Correct the clock and delegate again.

**No default start** is signed when:

- a node does not list the feature, is registered as read-only for the space, does not answer within 2 seconds, or one address is registered under two identities;
- the delegation lasts less than a minute, or the session or grant it is made from ends within about two minutes;
- the start of the grant it is made from is still ahead;
- you pass `onPrepared`. Pass `notBefore` as well to sign a start;
- the wallet signs it (`forceWalletSign`). It carries `Issued At` instead, which the node accepts for a lease.

**A CID in an error message:** when `delegateTo` fails for a session-key delegation and a node may already hold it, the error's message now names its CID. The error keeps its type, and `cause` holds the original error or the node's answer. The CID identifies the delegation and does not contain it; use `onPrepared` to keep the delegation itself. Errors with `forceWalletSign` are unchanged.

A requested `expiry` counts from the call to `delegateTo`. If it is reached before the delegation can be signed, `delegateTo` throws and signs nothing.

If a node is taken back below 1.26.61, it refuses wallet recipients who open delegations made with a default start, and recipients who pass such a delegation on without a start. Sign in again, then delegate again.

`createDelegation` and the other helpers that go through `delegateTo` behave the same. Courier counts renewal timing from when it issued a grant, as before. The setup link that `tinycloud onboard` prints is signed without a start and works as before.

`resolveRegistryResource` in `@tinycloud/sdk-core` now also returns the `mode` (`read-write` or `read-only`) with which a signed v2 record lists each host for a space.

Details: TC-4850
