import { isNetworkId } from "@tinycloud/sdk-services";
import { ENCRYPTION_PERMISSION_SERVICE, type PermissionEntry } from "../../../sdk-core/src/manifest.js";
import { ExitCode } from "../config/constants.js";
import { CLIError } from "../output/errors.js";
import { safeClipped } from "../output/safe-text.js";
import { isDeviceDefaultDecrypt } from "./raw-encryption.js";
import { secretKeyPathForVaultPath } from "./secret-keys.js";

export function isSecretsSpace(space: unknown): boolean {
  return typeof space === "string" && (space === "secrets" || space.endsWith(":secrets"));
}

export function parseVaultSecretPath(rawPath: string): { isVaultSecrets: boolean; name?: string; scope?: string } {
  const normalized = rawPath.startsWith("/") ? rawPath.slice(1) : rawPath;
  if (normalized === "vault/secrets") return { isVaultSecrets: true };
  if (!normalized.startsWith("vault/secrets/")) return { isVaultSecrets: false };
  const rest = normalized.slice("vault/secrets/".length);
  if (rest.length === 0 || rest.endsWith("/")) return { isVaultSecrets: true };
  if (rest.startsWith("scoped/")) {
    const parts = rest.slice("scoped/".length).split("/");
    if (parts.length === 2 && parts[0]!.length > 0 && parts[1]!.length > 0) {
      return { isVaultSecrets: true, scope: parts[0], name: parts[1] };
    }
    return { isVaultSecrets: true };
  }
  if (!rest.includes("/")) return { isVaultSecrets: true, name: rest };
  return { isVaultSecrets: true };
}

function namedKeyAdvice(path: string): string {
  const key = secretKeyPathForVaultPath(path.replace(/^\/+/, ""));
  return key === undefined
    ? "For a named read, use decrypt on the secret's own key, not the whole network."
    : `For this read, use decrypt on the secret's own key (\`urn:tinycloud:encryption:<owner DID>:default/${key}\`), not the whole network.`;
}

export function prefixedVaultSecretsError(path: string, effectivePrefix: string, actions?: readonly string[]): CLIError {
  const guidance = 'Set "skipPrefix": true on the entry or "prefix": "" on the manifest.';
  const keyAdvice = !actions?.length || actions.some(isSecretReadAction) ? ` ${namedKeyAdvice(path)}` : "";
  return new CLIError(
    "INVALID_MANIFEST",
    `Manifest permission path ${JSON.stringify(path)} in the secrets space would be prefixed with ${JSON.stringify(`${effectivePrefix}/`)}, which cannot match any secret. ${guidance}${keyAdvice}`,
    ExitCode.USAGE_ERROR,
  );
}

function isSecretReadAction(action: string): boolean {
  if (action === "*" || action.endsWith("/*")) return true;
  const slash = action.lastIndexOf("/");
  const short = slash === -1 ? action : action.slice(slash + 1);
  return short === "get" || short === "read" || short === "head";
}

/** Warn on the combined scope, after manifest filtering and resolving all request inputs. */
export function broadSecretDecryptNotice(permissions: readonly PermissionEntry[]): string | undefined {
  let hasNetworkDecrypt = false;
  let namedRead: string | undefined;

  for (const entry of permissions) {
    const { service, path, actions } = entry;
    if (service === ENCRYPTION_PERMISSION_SERVICE) {
      hasNetworkDecrypt ||= isDeviceDefaultDecrypt(entry) ||
        (isNetworkId(path) && actions.some(action => action === "tinycloud.encryption/decrypt" ||
          action === "tinycloud.encryption/*" || action === "*"));
    } else if (namedRead === undefined && (service === "tinycloud.kv" || service === "tinycloud.vault") &&
      actions.some(isSecretReadAction)) {
      const rawPath = path.replace(/^\/+/, "");
      const vaultPath = service === "tinycloud.vault" && !rawPath.startsWith("vault/") ? `vault/${rawPath}` : rawPath;
      if (parseVaultSecretPath(vaultPath).name !== undefined) namedRead = vaultPath;
    }
    if (hasNetworkDecrypt && namedRead !== undefined) {
      return `This request asks for whole-network decrypt alongside a named read on \`${safeClipped(namedRead)}\`. ${namedKeyAdvice(namedRead)}`;
    }
  }
  return undefined;
}
