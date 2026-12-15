import {
  CLIError
} from "./chunk-TI2LCSFB.js";
import {
  ExitCode
} from "./chunk-3RSXBCGK.js";

// src/lib/named-keys.ts
import { endToEndNodeHost, extractRecapAttenuations } from "@tinycloud/sdk-core";
import {
  EncryptionResourceError,
  KEY_CREATE_ABILITY,
  formatPrefixResource,
  nodeSupportsNamedKeys
} from "@tinycloud/sdk-services/encryption/resource";
import { DECRYPT_ACTION } from "@tinycloud/sdk-services";
var NAMED_KEYS_NETWORK = "default";
function namedKeysNetworkId(ownerDid) {
  return `urn:tinycloud:encryption:${ownerDid}:${NAMED_KEYS_NETWORK}`;
}
function parseKeysPrefix(input, ownerDid) {
  const prefix = input.endsWith("/") ? input.slice(0, -1) : input;
  const invalid = (reason) => new CLIError("INVALID_KEY_PREFIX", `Invalid \`--keys\` folder "${input}": ${reason}`, ExitCode.USAGE_ERROR);
  if (prefix.length === 0) throw invalid("the folder can't be empty.");
  if (prefix === "apps" || prefix.startsWith("apps/")) {
    throw invalid("folders under `apps/` belong to apps and can't be used from the CLI.");
  }
  if (prefix === "secrets" || prefix.startsWith("secrets/")) {
    throw invalid("folders under `secrets/` belong to TinyCloud Secrets and can't be used with `--keys`.");
  }
  if (prefix === "biometrics" || prefix.startsWith("biometrics/")) {
    throw invalid("folders under `biometrics/` belong to Biometrics and can't be used with `--keys`.");
  }
  try {
    return { prefix, resource: formatPrefixResource(namedKeysNetworkId(ownerDid), prefix) };
  } catch (error) {
    if (error instanceof EncryptionResourceError) throw invalid(error.message);
    throw error;
  }
}
function keyAbilitiesFor(keys) {
  return { [keys.resource]: [KEY_CREATE_ABILITY, DECRYPT_ACTION] };
}
function keyPathInPrefix(prefix, path) {
  return path.startsWith(`${prefix}/`) && path.length > prefix.length + 1;
}
async function assertNodeSupportsNamedKeys(host, fetchImpl = fetch) {
  let info = null;
  try {
    const response = await fetchImpl(`${endToEndNodeHost(host)}/info`, { redirect: "error" });
    if (response.ok) info = await response.json();
  } catch {
    info = null;
  }
  if (!nodeSupportsNamedKeys(info)) {
    throw new CLIError(
      "NAMED_KEYS_UNAVAILABLE",
      `${host} doesn't support named keys, so \`--keys\` can't be used there. Nothing was signed.`,
      ExitCode.NODE_ERROR
    );
  }
}
function partialKeysGrantError() {
  return new CLIError(
    "KEYS_PARTIAL_GRANT",
    "Named keys need both permissions (create and use), but only one was approved, so this sign-in wasn't saved. Sign in again and approve both.",
    ExitCode.PERMISSION_DENIED
  );
}
function namedKeysGrantIn(siwe, keys) {
  let recap = {};
  try {
    recap = siwe === void 0 ? {} : extractRecapAttenuations(siwe);
  } catch {
    return "none";
  }
  const row = recap[keys.resource] ?? {};
  const wanted = keyAbilitiesFor(keys)[keys.resource];
  const granted = wanted.filter((ability) => ability in row);
  if (granted.length === 0) return "none";
  return granted.length === wanted.length && Object.keys(row).length === wanted.length ? "both" : "partial";
}
function withVerifiedNamedKeys(profile, session) {
  if (profile.namedKeys === void 0) return profile;
  const siwe = typeof session === "object" && session !== null ? session.siwe : void 0;
  if (typeof siwe === "string" && namedKeysGrantIn(siwe, profile.namedKeys) === "both") return profile;
  const { namedKeys: _dropped, ...rest } = profile;
  return rest;
}

export {
  NAMED_KEYS_NETWORK,
  namedKeysNetworkId,
  parseKeysPrefix,
  keyAbilitiesFor,
  keyPathInPrefix,
  assertNodeSupportsNamedKeys,
  partialKeysGrantError,
  namedKeysGrantIn,
  withVerifiedNamedKeys
};
//# sourceMappingURL=chunk-RAMPWZXR.js.map