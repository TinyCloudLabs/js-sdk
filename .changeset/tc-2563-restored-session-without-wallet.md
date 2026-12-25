---
"@tinycloud/web-sdk": minor
---

After `restoreSession()` reports `restored`, `tc.session()` and `tc.chainId()` return the restored session even when no wallet is attached, for example right after a page reload. They used to return `undefined`, so apps showed the user as signed out. After `signOut()` they return `undefined`, as before. The `session` in a `requestPermissions()` result follows the same rule.

What the SDK allows is unchanged. With no wallet attached, `tc.credentials` still refuses with `ACTIVE_SESSION_REQUIRED`, saving a received share still needs an active account session, and the SDK's own panel still shows its signed-out view. If you pass your own client object to `importInto` or `CredentialsService`, return the session from `tc.session()` as it is, or a `{ ...session }` copy. A copy made field by field or through JSON loses the mark that no wallet is attached, and these checks no longer refuse it. With automatic signing set up, the app can then get a credential without a wallet prompt. Apps could already reach the same result by returning `restoreSession().session` from their own client.

Upgrading: if your app treats `tc.session()` as "a wallet is connected", use `tc.isWalletConnected` for that. It says that a wallet is connected, not whose session is active: after restoring account A and connecting a wallet with account B, `isWalletConnected` is `true` while `session()` and `chainId()` still report A. If your app attached a placeholder wallet provider only to make `session()` return a value, it no longer needs it for that. Keep it if your app also uses the features above.

Details: TC-2563
