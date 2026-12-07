---
"@tinycloud/share-sdk": minor
"@tinycloud/sdk-core": minor
"@tinycloud/cli": minor
---

Anyone-with-the-link shares can no longer be passed on by the people who receive them. The delegation inside every native link (`createNativeShare`, `tc share publish --to anyone`) and every share-root link (`ShareRoot.signBearerLink`, `publishRootBearerLink`) now carries the node's terminal marker, so the node refuses any delegation made from the link's key. `createNativeShare` refuses a sharing service that returns a link delegation without it. Links still last 7 days by default and are not renewed.

`SharingService.generate({ allowSubDelegation: false })` no longer fails when the session's own authority does not cover the share (for example a share that outlives the session). It asks `onRootDelegationNeeded` for the owner's root to a one-use key, and that key signs the share key a terminal delegation; the one-use key never goes into the link. Without client-side signing (`createDelegationWasm`) it still fails with `PERMISSION_DENIED`.

A sharer can opt in to renewing a link share. `tc share publish --renew <duration>` (at most `30d`, and longer than the share's lifetime; anyone links only) records a renewal window that counts from publication. `tc share renew <id>` then issues a fresh link to the same file from the sharer's own signed-in authority, ending no later than the window (by default it lasts as long as the first link did; `--expires` picks another end inside the window). The old link is unchanged and still ends at its own expiry; the new link is a separate share in sender history and is revoked on its own. Shares without `--renew`, revoked shares and addressed shares are refused (`SHARE_NOT_RENEWABLE`), and an end past the window is refused (`INVALID_RENEW`, exit 2). In the SDK: `SharePublishOptions.renewMs`, `PublishedShareMetadata.renewal`, `SenderShareRecord.renewal` and `renewedFrom`, `shareRenewalWindow`, `planShareRenewal`, `renewNativeShare`, `ShareRenewalError`, `SHARE_RENEWAL_MAX_MS`, `TERMINAL_DELEGATION_FACT` and `isTerminalDelegation`.

Details: TC-4600
