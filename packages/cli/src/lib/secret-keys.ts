import { BOT_HISTORY_KEY_PATH, MAX_SECRET_SCOPE_LENGTH, parseSecretCatalogKey, SECRET_SCOPE_RE, secretKeyPath } from "@tinycloud/sdk-services";
import { formatKeyResource, parseEncryptionResource } from "@tinycloud/sdk-services/encryption/resource";

/**
 * Whether `scope` (canonical) is TinyChat's bot-history scope: its key and its data are reserved and no secrets
 * command lists, deletes or migrates them. Derived from the SDK's key path, never a copied string.
 */
export function isBotHistoryScope(scope: string): boolean {
  return BOT_HISTORY_KEY_PATH.startsWith(`secrets/scoped/${scope}/`);
}

const VAULT_PREFIX = "vault/secrets/";

/**
 * The canonical key path (`secrets/<lower>` or `secrets/scoped/<scope>/<lower>`) for a vault secret path, or
 * undefined for a path that is not one secret, a reserved name (`SCOPED`), or an overlong name/scope.
 */
export function secretKeyPathForVaultPath(vaultPath: string): string | undefined {
  if (!vaultPath.startsWith(VAULT_PREFIX)) return undefined;
  const parsed = parseSecretCatalogKey(vaultPath.slice(VAULT_PREFIX.length));
  if (parsed === undefined) return undefined;
  try {
    return secretKeyPath(parsed.name, parsed.scope);
  } catch {
    return undefined;
  }
}

/**
 * The exact key resource of the secret at a vault path (`vault/secrets/…`) on `networkId`, with the owner in its
 * canonical form. Undefined for a path that is not one secret, and for a name with no key of its own (the reserved
 * `SCOPED`); `parseSecretCatalogKey` already refuses a name or scope over 64 characters.
 */
export function secretKeyResourceForVaultPath(networkId: string, vaultPath: string): string | undefined {
  const keyPath = secretKeyPathForVaultPath(vaultPath);
  if (keyPath === undefined) return undefined;
  try {
    const network = parseEncryptionResource(networkId);
    if (network.kind !== "network") return undefined;
    return formatKeyResource(network.networkId, keyPath);
  } catch {
    // A reserved name, or an id that is not a network, has no key of its own.
    return undefined;
  }
}

/** The exact key resource of one secret key path (`secrets/…`) on `networkId`. */
export function secretKeyResource(networkId: string, keyPath: string): string {
  return formatKeyResource(networkId, keyPath);
}

/**
 * The last CLI release that can still read or delete a secret whose name or scope is over 64 characters (TC-3801 caps
 * both). Shown in the list note below. MUST equal the last published CLI before the release that carries the cap:
 * re-check it at publish.
 */
export const LAST_CLI_WITHOUT_NAME_CAP = "1.8.0";

/** Monica's S1l lines, for a listed secret this version can't read or delete. */
export function unreadableSecretNote(flags: { nameTooLong: boolean; scopeTooLong: boolean }): string | undefined {
  const cli = `CLI version ${LAST_CLI_WITHOUT_NAME_CAP} or earlier.`;
  const cannot = "so this version can't read or delete it.";
  if (flags.nameTooLong && flags.scopeTooLong) {
    return `Name and scope are longer than 64 characters, ${cannot} Rename it and move it to a shorter scope with ${cli}`;
  }
  if (flags.nameTooLong) return `Name is longer than 64 characters, ${cannot} Rename it with ${cli}`;
  if (flags.scopeTooLong) return `Scope is longer than 64 characters, ${cannot} Move it to a shorter scope with ${cli}`;
  return undefined;
}

/**
 * Whether the scope a `secrets list` asks for is one stored before the 64-character cap, by the test the SDK's own
 * `list` makes: the trimmed text is already canonical and over the cap. Any other text is canonicalized first (spaces
 * and case fold, so padded or mixed-case input that comes to 64 or fewer characters is an ordinary scope).
 */
export function isOverlongStoredScope(rawScope: string | undefined): boolean {
  const trimmed = rawScope?.trim();
  return trimmed !== undefined && trimmed.length > MAX_SECRET_SCOPE_LENGTH && SECRET_SCOPE_RE.test(trimmed);
}
