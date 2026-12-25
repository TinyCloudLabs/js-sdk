import type { ClientSession } from "@tinycloud/sdk-core";

/**
 * On a session restored with no wallet attached. The app may see that session, but the SDK's own sign-in checks do
 * not accept it. A registered, enumerable symbol: a second copy of the SDK reads it, and `{ ...session }` keeps it.
 * JSON and `structuredClone` drop it.
 */
const NO_WALLET = Symbol.for("@tinycloud/web-sdk/session-without-wallet");

export function markWithoutWallet(session: ClientSession): ClientSession {
  return Object.assign(session, { [NO_WALLET]: true });
}

/** What a client's `session()` returned, or `undefined` when the SDK's own sign-in checks do not accept it. */
export function walletSession(session: ClientSession | undefined): ClientSession | undefined {
  return (session as { [NO_WALLET]?: true } | undefined)?.[NO_WALLET] ? undefined : session;
}
