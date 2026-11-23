/**
 * Secret reads, loaded on the first `readSecret` or `DelegatedAccess.encryption`
 * use: the projection of a vault read onto {@link SecretReadResult}, and the
 * encryption and vault services of a {@link DelegatedAccess}.
 */
import type { KVService, ServiceContext } from "@tinycloud/sdk-core";
import type { EncryptionService, parsePermissionHint, VaultGetOptions, VaultNetworkReadResult } from "@tinycloud/sdk-services";
import type { DelegatedEncryptionFactory } from "./DelegatedAccess";
import type { SecretBindingReadResult, SecretReadResult } from "./TinyCloudNode";

/**
 * A {@link DelegatedAccess}'s decrypt service and its secret read, both signing with the access's session.
 * @internal
 */
export interface DelegatedSecrets {
  encryption: EncryptionService;
  read(vaultKey: string, options: VaultGetOptions<unknown>): Promise<SecretReadResult>;
  readWithBinding(vaultKey: string, options: VaultGetOptions<unknown>): Promise<SecretBindingReadResult>;
}

/**
 * Build the access's encryption (registered on its context) and the vault behind its secret reads. `kv` is a
 * fresh, unprefixed KV service from the root: vault records sit at full space keys, outside the delegation's prefix.
 * @internal
 */
export function delegatedSecrets(
  context: ServiceContext,
  factory: DelegatedEncryptionFactory | undefined,
  kv: KVService,
  parseHint: typeof parsePermissionHint,
): DelegatedSecrets {
  if (!factory) {
    throw new Error("This delegated access was created without encryption.");
  }
  const encryption = factory.encryption();
  encryption.initialize(context);
  context.registerService("encryption", encryption);
  kv.initialize(context);
  const vault = factory.vault(kv, encryption);
  vault.initialize(context);
  return {
    encryption,
    read: async (vaultKey, options) => secretReadResult(await vault.readNetworkEncrypted<unknown>(vaultKey, options), parseHint),
    readWithBinding: async (vaultKey, options) => secretBindingResult(await vault.readNetworkEncrypted<unknown>(vaultKey, options), parseHint),
  };
}

function isSecretPayload(
  value: unknown,
): value is { value: string; createdAt: string; updatedAt: string } {
  return (
    typeof value === "object" &&
    value !== null &&
    "value" in value &&
    typeof value.value === "string" &&
    "createdAt" in value &&
    typeof value.createdAt === "string" &&
    "updatedAt" in value &&
    typeof value.updatedAt === "string"
  );
}

/**
 * Project a network-encrypted vault read of a secret record onto the safe
 * {@link SecretReadResult}: no node response, envelope or key material.
 * `parseHint` is the root's `parsePermissionHint`, so this file carries no copy of sdk-services.
 * @internal
 */
export function secretReadResult(
  result: VaultNetworkReadResult<unknown>,
  parseHint: typeof parsePermissionHint,
): SecretReadResult {
  if (result.status !== "ok") {
    if (result.status === "permission_required") {
      const hint = parseHint(result.hint);
      if (hint === undefined) return { status: "read_failed" };
      return {
        status: "permission_required",
        hint: {
          service: hint.service,
          ...(hint.space === undefined ? {} : { space: hint.space }),
          path: hint.path,
          actions: [...hint.actions],
        },
      };
    }
    // A secret read always sets `expectAad`; a mismatch stays an opaque failure.
    if (result.status === "aad_mismatch") return { status: "read_failed" };
    return { status: result.status };
  }
  if (!isSecretPayload(result.entry.value)) {
    return { status: "invalid_payload" };
  }
  return { status: "ok", value: result.entry.value.value };
}

/**
 * {@link secretReadResult} plus the envelope binding of an `ok` read: `ok` only for an authenticated
 * secret, `legacy_unverified` (value kept) otherwise. Every other status is unchanged.
 * @internal
 */
export function secretBindingResult(
  result: VaultNetworkReadResult<unknown>,
  parseHint: typeof parsePermissionHint,
): SecretBindingReadResult {
  const read = secretReadResult(result, parseHint);
  if (read.status !== "ok") return read;
  // An `ok` projection comes only from an `ok` read; this narrows without a cast.
  if (result.status !== "ok") return { status: "read_failed" };
  const { binding } = result;
  return binding.binding === "authenticated"
    ? { status: "ok", value: read.value, binding: "authenticated" }
    : { status: "legacy_unverified", value: read.value, reason: binding.reason, keyBound: binding.keyBound };
}
