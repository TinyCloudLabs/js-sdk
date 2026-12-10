/**
 * NodeWasmBindings - Default IWasmBindings implementation for Node.js.
 *
 * Wraps @tinycloud/node-sdk-wasm functions into the IWasmBindings interface.
 * This is used as the default when no custom wasmBindings is provided in config.
 *
 * @packageDocumentation
 */

import {
  invoke,
  invokeAny,
  invokeDelegationStatus,
  computeCid,
  prepareSession,
  completeSessionSetup,
  validatePersistedSession,
  validatePersistedSessionForRenewal,
  validateSessionGrant,
  validateSessionRoot,
  ensureEip55,
  makeSpaceId,
  createDelegation,
  parseRecapFromSiwe,
  parseVerifiedRecapFromSiwe,
  generateHostSIWEMessage,
  siweToDelegationHeaders,
  protocolVersion,
  TCWSessionManager,
  initPanicHook,
} from "@tinycloud/node-sdk-wasm";
import {
  jsVaultFunctions,
  type IWasmBindings,
  type ISessionManager,
  type PersistedSessionProof,
} from "@tinycloud/sdk-core";

/**
 * Node.js WASM bindings using @tinycloud/node-sdk-wasm.
 *
 * This is the default IWasmBindings implementation for Node.js environments.
 * Browser environments provide their own BrowserWasmBindings via config.wasmBindings.
 */
export class NodeWasmBindings implements IWasmBindings {
  private static panicHookInitialized = false;

  constructor() {
    // Initialize WASM panic hook once (improves error messages from WASM)
    if (!NodeWasmBindings.panicHookInitialized) {
      initPanicHook();
      NodeWasmBindings.panicHookInitialized = true;
    }
  }

  invoke = invoke;
  invokeAny = invokeAny;
  invokeDelegationStatus = invokeDelegationStatus;
  computeCid = computeCid;
  prepareSession = prepareSession;
  completeSessionSetup = completeSessionSetup;
  validatePersistedSession(proof: PersistedSessionProof) {
    return validatePersistedSession(proof);
  }
  validatePersistedSessionForRenewal(proof: PersistedSessionProof) {
    return validatePersistedSessionForRenewal(proof);
  }
  validateSessionGrant(proof: PersistedSessionProof) {
    return validateSessionGrant(proof);
  }
  validateSessionRoot(proof: PersistedSessionProof) {
    return validateSessionRoot(proof);
  }
  ensureEip55 = ensureEip55;
  makeSpaceId = makeSpaceId;
  createDelegation = createDelegation;
  parseRecapFromSiwe = parseRecapFromSiwe;
  parseVerifiedRecapFromSiwe = parseVerifiedRecapFromSiwe;
  generateHostSIWEMessage = generateHostSIWEMessage;
  siweToDelegationHeaders = siweToDelegationHeaders;
  protocolVersion = protocolVersion;

  // Vault crypto: JS (`@noble/*`), not the WASM `vault_*` exports.
  vault_encrypt = jsVaultFunctions.vault_encrypt;
  vault_decrypt = jsVaultFunctions.vault_decrypt;
  vault_derive_key = jsVaultFunctions.vault_derive_key;
  vault_x25519_from_seed = jsVaultFunctions.vault_x25519_from_seed;
  vault_x25519_dh = jsVaultFunctions.vault_x25519_dh;
  vault_random_bytes = jsVaultFunctions.vault_random_bytes;
  vault_sha256 = jsVaultFunctions.vault_sha256;

  createSessionManager(): ISessionManager {
    return new TCWSessionManager();
  }

  // No ensureInitialized needed — Node WASM is synchronous
}
