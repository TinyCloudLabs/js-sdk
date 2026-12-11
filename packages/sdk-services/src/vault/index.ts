/**
 * Vault Service Exports
 *
 * Encrypted key-value storage service for TinyCloud SDK.
 */

// Interface
export type { IDataVaultService } from "./IDataVaultService";

// Implementation
export { DataVaultService } from "./DataVaultService";

// Types
export {
  VaultHeaders,
  type DataVaultConfig,
  type VaultPutOptions,
  type VaultGetOptions,
  type VaultListOptions,
  type VaultListPage,
  type VaultEntry,
  type VaultNetworkReadResult,
  type VaultResealResult,
  type VaultError,
} from "./types";

export { jsVaultFunctions, type VaultX25519KeyPair } from "./vaultFunctions";
