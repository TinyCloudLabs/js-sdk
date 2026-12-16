import { IWasmBindings, ISessionManager, jsVaultFunctions, type PersistedSessionProof } from "@tinycloud/sdk-core";
import { tinycloud, tcwSession, initialized } from "@tinycloud/web-sdk-wasm";
import { invoke, invokeAny, invokeDelegationStatus, prepareSession, completeSessionSetup } from "../modules/Storage/tinycloud/module";

let wasmReady = false;

export class BrowserWasmBindings implements IWasmBindings {
  async ensureInitialized(): Promise<void> {
    if (!wasmReady) {
      await initialized;
      // Set global.tinycloudModule so module.ts helpers (invoke, prepareSession, etc.) work
      (globalThis as any).tinycloudModule = tinycloud;
      wasmReady = true;
    }
  }

  get invoke() { return invoke; }
  get invokeAny() { return invokeAny; }
  get invokeDelegationStatus() {
    return typeof tinycloud.invokeDelegationStatus === "function"
      ? invokeDelegationStatus
      : undefined;
  }
  get prepareSession() { return prepareSession; }
  get completeSessionSetup() { return completeSessionSetup; }
  validatePersistedSession(proof: PersistedSessionProof) {
    return tinycloud.validatePersistedSession(proof);
  }
  validatePersistedSessionForRenewal(proof: PersistedSessionProof) {
    return tinycloud.validatePersistedSessionForRenewal(proof);
  }
  validateSessionGrant(proof: PersistedSessionProof) {
    return tinycloud.validateSessionGrant(proof);
  }
  validateSessionRoot(proof: PersistedSessionProof) {
    return tinycloud.validateSessionRoot(proof);
  }
  computeCid(data: Uint8Array, codec: bigint): string { return tinycloud.computeCid(data, codec); }

  ensureEip55(address: string): string { return tinycloud.ensureEip55(address); }
  makeSpaceId(address: string, chainId: number, prefix: string): string {
    return tinycloud.makeSpaceId(address, chainId, prefix);
  }
  /**
   * Create a multi-resource delegation UCAN.
   *
   * The WASM signature changed from
   *   (session, delegateDID, spaceId, path, actions, expirationSecs, notBeforeSecs)
   * to
   *   (session, delegateDID, spaceId, abilities, expirationSecs, notBeforeSecs)
   * where `abilities` is the same `Record<short service, Record<path,
   * actions[]>>` shape `prepareSession` accepts. One UCAN now covers
   * every (service, path, actions) entry in the abilities map.
   */
  createDelegation(
    session: any,
    delegateDID: string,
    spaceId: string,
    abilities: Record<string, Record<string, string[]>>,
    expirationSecs: number,
    notBeforeSecs?: number
  ) {
    return tinycloud.createDelegation(
      session,
      delegateDID,
      spaceId,
      abilities,
      expirationSecs,
      notBeforeSecs
    );
  }
  parseRecapFromSiwe(siweString: string) {
    // The WASM binding returns a JS array of { service, space, path, actions }.
    return tinycloud.parseRecapFromSiwe(siweString) as {
      service: string;
      space: string;
      path: string;
      actions: string[];
    }[];
  }
  parseVerifiedRecapFromSiwe(siweString: string) {
    return tinycloud.parseVerifiedRecapFromSiwe(siweString) as {
      service: string;
      space: string;
      path: string;
      actions: string[];
      caveats: Record<string, unknown>[];
    }[];
  }
  generateHostSIWEMessage(params: any): string { return tinycloud.generateHostSIWEMessage(params); }
  siweToDelegationHeaders(params: any) { return tinycloud.siweToDelegationHeaders(params); }
  protocolVersion(): number { return tinycloud.protocolVersion(); }

  // Vault crypto: JS (`@noble/*`, already bundled for key wrap), not the WASM `vault_*` exports.
  vault_encrypt = jsVaultFunctions.vault_encrypt;
  vault_decrypt = jsVaultFunctions.vault_decrypt;
  vault_x25519_from_seed = jsVaultFunctions.vault_x25519_from_seed;
  vault_x25519_dh = jsVaultFunctions.vault_x25519_dh;
  vault_random_bytes = jsVaultFunctions.vault_random_bytes;
  vault_sha256 = jsVaultFunctions.vault_sha256;

  createSessionManager(): ISessionManager {
    return new BrowserSessionManager();
  }
}

class BrowserSessionManager implements ISessionManager {
  private inner = new tcwSession.TCWSessionManager();

  createSessionKey(id: string): string { return this.inner.createSessionKey(id); }
  replaceSessionKey(jwk: object, keyId: string): string {
    return this.inner.replaceSessionKey(jwk, keyId);
  }
  renameSessionKeyId(oldId: string, newId: string): void { this.inner.renameSessionKeyId(oldId, newId); }
  getDID(keyId: string): string { return this.inner.getDID(keyId); }
  jwk(keyId: string): string | undefined { return this.inner.jwk(keyId); }
  listSessionKeys(): string[] { return this.inner.listSessionKeys() as string[]; }
}
