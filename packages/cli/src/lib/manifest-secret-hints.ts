import { readFile } from "node:fs/promises";
import {
  ENCRYPTION_PERMISSION_SERVICE,
  expandActionShortNames,
} from "../../../sdk-core/src/manifest.js";
import { ExitCode } from "../config/constants.js";
import { fileExists } from "../config/storage.js";
import { CLIError } from "../output/errors.js";
import { secretKeyPathForVaultPath } from "./secret-keys.js";
import { SHARE_PUBLISHING_MANIFEST, SHARE_PUBLISHING_MANIFEST_REF } from "../share/publishing-manifest.js";

const DEFAULT_NETWORK_ROOT_RE = /^urn:tinycloud:encryption:did:pkh:eip155:\d+:0x[0-9a-fA-F]{40}:default$/;

function normalizeServiceName(service: string): string {
  if (!service) return "";
  return service.startsWith("tinycloud.") ? service : `tinycloud.${service}`;
}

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

async function readManifestText(source: string): Promise<string> {
  if (source === SHARE_PUBLISHING_MANIFEST_REF) {
    return JSON.stringify(SHARE_PUBLISHING_MANIFEST);
  }
  if (source.startsWith("base64:")) {
    return Buffer.from(source.slice("base64:".length), "base64").toString("utf8");
  }
  if (await fileExists(source)) {
    return readFile(source, "utf8");
  }
  const decoded = Buffer.from(source, "base64").toString("utf8");
  JSON.parse(decoded);
  return decoded;
}

/**
 * Advisory notice when a manifest's explicit `permissions` request decrypt on the default network next to a
 * named-secret read without using the `secrets` shorthand.
 */
export async function manifestBroadSecretDecryptNotice(source: string): Promise<string | undefined> {
  try {
    const manifest = JSON.parse(await readManifestText(source)) as Record<string, unknown>;
    return broadSecretDecryptNoticeFromManifest(manifest);
  } catch {
    return undefined;
  }
}

function isSecretReadAction(action: string): boolean {
  if (action === "*" || action.endsWith("/*")) return true;
  const slash = action.lastIndexOf("/");
  const short = slash === -1 ? action : action.slice(slash + 1);
  return short === "get" || short === "read" || short === "head";
}

export function broadSecretDecryptNoticeFromManifest(manifest: Record<string, unknown>): string | undefined {
  if (!Array.isArray(manifest.permissions)) return undefined;
  const manifestSpace = typeof manifest.space === "string" ? manifest.space : "applications";
  let hasBroadDefaultDecrypt = false;
  let namedSecretRead: string | undefined;

  for (const raw of manifest.permissions) {
    if (raw === null || typeof raw !== "object") continue;
    const entry = raw as Record<string, unknown>;
    const service = normalizeServiceName(String(entry.service ?? ""));
    if (!service) continue;
    const path = String(entry.path ?? "");
    const rawActions = Array.isArray(entry.actions) ? entry.actions.map(String) : [];
    const actions = expandActionShortNames(service, rawActions);

    if (
      service === ENCRYPTION_PERMISSION_SERVICE &&
      actions.some((action) => action.endsWith("/decrypt") || action.endsWith("/*") || action === "*")
    ) {
      const entrySpace = typeof entry.space === "string" ? entry.space : manifestSpace;
      if (DEFAULT_NETWORK_ROOT_RE.test(path) || (path === "" && entrySpace === "default")) {
        hasBroadDefaultDecrypt = true;
      }
      continue;
    }

    if (service === "tinycloud.kv" || service === "tinycloud.vault") {
      const entrySpace = typeof entry.space === "string" ? entry.space : manifestSpace;
      const reads = actions.some(isSecretReadAction);
      if (isSecretsSpace(entrySpace) && reads && namedSecretRead === undefined) {
        const effectivePath = service === "tinycloud.vault" && !path.startsWith("vault/") && !path.startsWith("/vault/")
          ? `vault/${path.replace(/^\/+/, "")}`
          : path;
        const parsed = parseVaultSecretPath(effectivePath);
        if (parsed.name !== undefined) {
          namedSecretRead = effectivePath;
        }
      }
    }
  }

  if (!hasBroadDefaultDecrypt || namedSecretRead === undefined) {
    return undefined;
  }
  return `This manifest requests whole-network decrypt alongside a named read on \`${namedSecretRead}\`. ${namedKeyAdvice(namedSecretRead)}`;
}
