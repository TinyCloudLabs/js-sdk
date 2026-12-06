/**
 * The UCAN fact a TinyCloud node reads when admitting a child delegation: a
 * parent carrying it is refused with `terminal-parent-cannot-redelegate`.
 * Exactly sdk-core's `TERMINAL_DELEGATION_FACT` (share-sdk does not depend
 * on sdk-core). Every bearer link carries it, so whoever holds the link key
 * can use the link but never delegate it onward (TC-4600).
 */
export const TERMINAL_DELEGATION_FACT: Readonly<Record<string, string>> = Object.freeze({
  "xyz.tinycloud.policy/delegationMode": "terminal",
});

/**
 * Whether a compact UCAN Authorization carries {@link TERMINAL_DELEGATION_FACT}.
 * Reads the payload only; the node checks the signature and enforces the fact.
 * A wallet-signed login (not a compact UCAN) carries no facts, so it is never terminal.
 */
export function isTerminalDelegation(authorization: string): boolean {
  const parts = authorization.replace(/^Bearer\s+/i, "").split(".");
  if (parts.length !== 3) return false;
  try {
    const payload: unknown = JSON.parse(new TextDecoder().decode(Uint8Array.from(atob(parts[1]!.replace(/-/g, "+").replace(/_/g, "/")), (char) => char.charCodeAt(0))));
    const facts = typeof payload === "object" && payload !== null ? (payload as { fct?: unknown }).fct : undefined;
    return Array.isArray(facts) && facts.some((fact) => typeof fact === "object" && fact !== null
      && (fact as Record<string, unknown>)["xyz.tinycloud.policy/delegationMode"] === "terminal");
  } catch {
    return false;
  }
}
