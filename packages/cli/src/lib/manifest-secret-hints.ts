import { readFile } from "node:fs/promises";
import { CLI_NAME } from "@tinycloud/operations/cli-name";
import {
  ENCRYPTION_PERMISSION_SERVICE,
  expandActionShortNames,
} from "../../../sdk-core/src/manifest.js";
import { ExitCode } from "../config/constants.js";
import { fileExists } from "../config/storage.js";
import { CLIError } from "../output/errors.js";
import { SHARE_PUBLISHING_MANIFEST, SHARE_PUBLISHING_MANIFEST_REF } from "../share/publishing-manifest.js";

const DEFAULT_NETWORK_ROOT_RE = /^urn:tinycloud:encryption:did:pkh:eip155:\d+:0x[0-9a-fA-F]{40}:default$/;

function normalizeServiceName(service: string): string {
  if (!service) return "";
  return service.startsWith("tinycloud.") ? service : `tinycloud.${service}`;
}

export function isSecretsSpace(space: unknown): boolean {
  return typeof space === "string" && (space === "secrets" || space.endsWith(":secrets"));
}

export function isVaultPath(rawPath: string): boolean {
  const normalized = rawPath.replace(/^\/+/, "");
  return normalized === "vault" || normalized.startsWith("vault/");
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

function shortSecretActions(actions: readonly string[] | undefined): string[] {
  if (!actions || actions.length === 0) return ["get"];
  const mapped: string[] = [];
  for (const action of actions) {
    const normalized = action.startsWith("tinycloud.kv/") ? action.slice("tinycloud.kv/".length) : action;
    const short = normalized === "read" ? "get" : normalized === "write" ? "put" : normalized === "delete" ? "del" : normalized;
    if ((short === "get" || short === "put" || short === "del" || short === "list" || short === "metadata") && !mapped.includes(short)) {
      mapped.push(short);
    }
  }
  return mapped.length > 0 ? mapped : ["get"];
}

export function secretsShorthandSnippet(parsed: { name?: string; scope?: string }, actions?: readonly string[]): string {
  const secretName = parsed.name ?? "<NAME>";
  const spec: Record<string, unknown> = {
    ...(parsed.scope ? { scope: parsed.scope } : {}),
    actions: shortSecretActions(actions),
  };
  return JSON.stringify({ secrets: { [secretName]: spec } });
}

export function prefixedVaultSecretsError(path: string, effectivePrefix: string, actions?: readonly string[]): CLIError {
  const parsed = parseVaultSecretPath(path);
  const guidance = parsed.name !== undefined
    ? `Declare the secret in the manifest "secrets" block instead (${secretsShorthandSnippet(parsed, actions)}) and request it with \`${CLI_NAME} auth request --grant --manifest <manifest.json> --secrets-only\`, ` +
      `or set "skipPrefix": true on the entry if you need an explicit KV permission.`
    : `Set "skipPrefix": true on the entry (or "prefix": "" on the manifest) if you need an explicit secrets prefix permission, ` +
      `or declare named secrets in the manifest "secrets" block and request them with \`${CLI_NAME} auth request --grant --manifest <manifest.json> --secrets-only\`.`;
  return new CLIError(
    "INVALID_MANIFEST",
    `Manifest permission path ${JSON.stringify(path)} in the secrets space would be prefixed with ${JSON.stringify(`${effectivePrefix}/`)}, which cannot match any secret. ${guidance}`,
    ExitCode.USAGE_ERROR,
  );
}

export function doublePrefixedVaultServiceError(
  path: string,
  appliedPrefix: string,
  space?: string,
  actions?: readonly string[],
): CLIError {
  const normalized = path.replace(/^\/+/, "");
  const suggestedPath = normalized === "vault" ? "" : normalized.replace(/^vault\//, "");
  const resultingPath = appliedPrefix ? `vault/${appliedPrefix}/${normalized}` : `vault/${normalized}`;
  if (parseVaultSecretPath(path).isVaultSecrets) {
    const parsed = parseVaultSecretPath(path);
    const spaceNote = space !== undefined && !isSecretsSpace(space)
      ? ` Note: secrets also live in "space": "secrets" (resolved space here is ${JSON.stringify(space)}).`
      : "";
    const advice = parsed.name !== undefined
      ? `Declare the secret in the manifest "secrets" block instead (${secretsShorthandSnippet(parsed, actions)}) and request it with \`${CLI_NAME} auth request --grant --manifest <manifest.json> --secrets-only\`, ` +
        `drop the leading "vault/" on "tinycloud.vault" (use ${JSON.stringify(suggestedPath)} with "skipPrefix": true or manifest "prefix": ""), ` +
        `or switch to "service": "tinycloud.kv" on ${JSON.stringify(normalized)} with "skipPrefix": true (or "prefix": "").`
      : `Drop the leading "vault/" on "tinycloud.vault" (use ${JSON.stringify(suggestedPath)} with "skipPrefix": true or manifest "prefix": ""), ` +
        `switch to "service": "tinycloud.kv" on ${JSON.stringify(normalized)} with "skipPrefix": true (or "prefix": ""), ` +
        `or declare named secrets in the manifest "secrets" block.`;
    return new CLIError(
      "INVALID_MANIFEST",
      `Manifest vault permission path ${JSON.stringify(path)} already starts with "vault/", which "tinycloud.vault" prepends automatically (producing ${JSON.stringify(resultingPath)}). ${advice}${spaceNote}`,
      ExitCode.USAGE_ERROR,
    );
  }
  const fixedVaultTarget = appliedPrefix ? `vault/${appliedPrefix}/${suggestedPath}` : `vault/${suggestedPath}`;
  return new CLIError(
    "INVALID_MANIFEST",
    `Manifest vault permission path ${JSON.stringify(path)} already starts with "vault/", which "tinycloud.vault" prepends automatically (producing ${JSON.stringify(resultingPath)}). ` +
      `Remove the leading "vault/" on "tinycloud.vault" (use ${JSON.stringify(suggestedPath)} for ${JSON.stringify(fixedVaultTarget)}), ` +
      `switch to "service": "tinycloud.kv" with "skipPrefix": true (or "prefix": "") to target top-level ${JSON.stringify(normalized)}, or use the manifest "secrets" block for secrets.`,
    ExitCode.USAGE_ERROR,
  );
}

export function prefixedVaultPathError(
  path: string,
  effectivePrefix: string,
  space?: string,
  actions?: readonly string[],
): CLIError {
  if (parseVaultSecretPath(path).isVaultSecrets) {
    const base = prefixedVaultSecretsError(path, effectivePrefix, actions);
    if (space !== undefined && !isSecretsSpace(space)) {
      return new CLIError(
        base.code,
        `${base.message} Note: secrets also live in "space": "secrets" (resolved space here is ${JSON.stringify(space)}).`,
        base.exitCode,
      );
    }
    return base;
  }
  const normalized = path.replace(/^\/+/, "");
  const prefixed = `${effectivePrefix}/${normalized}`;
  return new CLIError(
    "INVALID_MANIFEST",
    `Manifest KV permission path ${JSON.stringify(path)} would be prefixed with ${JSON.stringify(`${effectivePrefix}/`)}, producing ${JSON.stringify(prefixed)} instead of DataVault's top-level "vault/" namespace. ` +
      `Set "skipPrefix": true on the entry (or "prefix": "" on the manifest) to target top-level "vault/...", use "service": "tinycloud.vault" for an app-prefixed vault path ("vault/${effectivePrefix}/..."), or use the manifest "secrets" block for secrets.`,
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
  let namedSecretRead: { name: string; scope?: string } | undefined;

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
          namedSecretRead = { name: parsed.name, ...(parsed.scope === undefined ? {} : { scope: parsed.scope }) };
        }
      }
    }
  }

  if (!hasBroadDefaultDecrypt || namedSecretRead === undefined) {
    return undefined;
  }
  const example = secretsShorthandSnippet(namedSecretRead, ["get"]);
  return (
    `This manifest explicitly requests decrypt on the default encryption network alongside a named secret read. ` +
    `Use the manifest "secrets" block (${example}) with \`${CLI_NAME} auth request --grant --manifest <manifest.json> --secrets-only\` ` +
    `to declare the secret read and include decrypt on that secret's own key (an SDK \`id\` manifest requests decrypt on that secret's own key only; an \`app_id\` manifest requests both that secret's own key and the \`:default\` network).`
  );
}
