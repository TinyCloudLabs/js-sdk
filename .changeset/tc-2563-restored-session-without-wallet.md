---
"@tinycloud/web-sdk": minor
---

After `restoreSession()` reports `restored`, `tc.session()` returns the restored session and `tc.chainId()` returns its chain ID, even when no wallet is attached. An approved `requestPermissions()` result also includes the restored session. Right after a page reload without a wallet, `session()` and `chainId()` used to return `undefined`, so apps showed the user as signed out. After `signOut()` they return `undefined`, as before.

The SDK's own client keeps the same sign-in checks. With no wallet attached, `tc.credentials` still refuses with `ACTIVE_SESSION_REQUIRED`, saving a received share still needs an active account session, and the SDK's own panel still shows its signed-out view. If you pass your own client object to `importInto` or `CredentialsService`, return the session from `tc.session()` as it is, or a `{ ...session }` copy. A copy made field by field or through JSON loses the mark that no wallet is attached, and these checks no longer refuse it. With automatic signing set up, the app can then get a credential without a wallet prompt. Apps could already reach the same result by returning `restoreSession().session` from their own client.

Upgrading: if your app treats `tc.session()` as "a wallet is connected", use `tc.isWalletConnected` for that. It says that a wallet is connected, not whose session is active: after restoring account A and connecting a wallet with account B, `isWalletConnected` is `true` while `session()` and `chainId()` still report A. If your app attached a placeholder wallet provider only to make `session()` return a value, it no longer needs it for that. Keep it if your app also uses the features above.

Details: TC-2563
