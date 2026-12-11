import type {
  IDataVaultService,
  IServiceContext,
  Result,
  ServiceSession,
  VaultEntry,
  VaultError,
  VaultGetOptions,
  VaultListOptions,
  VaultNetworkReadResult,
  VaultPutOptions,
} from "@tinycloud/sdk-core";
import {
  DecryptTransportResponseError,
  parsePermissionHint,
  type PermissionHint as ServicePermissionHint,
  type VaultListPage,
} from "@tinycloud/sdk-services";
import { DecryptTransportResponseError as EncryptionDecryptTransportResponseError } from "@tinycloud/sdk-services/encryption";
import type {
  SecretReadInput as NodeSecretReadInput,
  SecretPermissionHint as NodeSecretPermissionHint,
  SecretReadResult as NodeSecretReadResult,
} from "@tinycloud/node-sdk";
import type {
  SecretReadInput as NodeCoreSecretReadInput,
  SecretPermissionHint as NodeCoreSecretPermissionHint,
  SecretReadResult as NodeCoreSecretReadResult,
} from "@tinycloud/node-sdk/core";
import type {
  SecretReadInput as WebSecretReadInput,
  SecretReadResult as WebSecretReadResult,
} from "@tinycloud/web-sdk";

type _InputExports = [
  NodeSecretReadInput,
  NodeCoreSecretReadInput,
  WebSecretReadInput,
];
type _ResultExports = [
  NodeSecretReadResult,
  NodeCoreSecretReadResult,
  WebSecretReadResult,
];
type _HintExports = [
  NodeSecretPermissionHint,
  NodeCoreSecretPermissionHint,
  ServicePermissionHint,
];

void parsePermissionHint;

const success = <T>(data: T): Result<T, VaultError> => ({ ok: true, data });
const transportResponseError: DecryptTransportResponseError =
  new DecryptTransportResponseError(403);
const encryptionTransportResponseError: EncryptionDecryptTransportResponseError =
  transportResponseError;

/** A pre-I3 external vault implementation: no classified-read method. */
class LegacyVault implements IDataVaultService {
  readonly config = {};

  initialize(_context: IServiceContext): void {}
  onSessionChange(_session: ServiceSession | null): void {}
  onSignOut(): void {}
  async put(
    _key: string,
    _value: unknown,
    _options?: VaultPutOptions,
  ): Promise<Result<void, VaultError>> {
    return success(undefined);
  }
  async get<T = unknown>(
    _key: string,
    _options?: VaultGetOptions<T>,
  ): Promise<Result<VaultEntry<T>, VaultError>> {
    return success({ value: undefined as T, metadata: {}, keyId: "legacy" });
  }
  async readNetworkEncrypted<T = unknown>(
    _key: string,
    _options?: VaultGetOptions<T>,
  ): Promise<VaultNetworkReadResult<T>> {
    return { status: "read_failed" };
  }
  async delete(_key: string): Promise<Result<void, VaultError>> {
    return success(undefined);
  }
  async list(_options?: VaultListOptions): Promise<Result<string[], VaultError>> {
    return success([]);
  }
  async listPage(_options?: VaultListOptions): Promise<Result<VaultListPage, VaultError>> {
    return success({ keys: [], truncated: false });
  }
  async head(_key: string): Promise<Result<Record<string, string>, VaultError>> {
    return success({});
  }
  async putMany(
    _entries: Array<{ key: string; value: unknown; options?: VaultPutOptions }>,
  ): Promise<Result<void, VaultError>[]> {
    return [];
  }
  async getMany<T = unknown>(
    _keys: string[],
    _options?: VaultGetOptions<T>,
  ): Promise<Result<VaultEntry<T>, VaultError>[]> {
    return [];
  }
  async getShared<T = unknown>(
    _grantorDid: string,
    _key: string,
    _options?: VaultGetOptions<T>,
  ): Promise<Result<VaultEntry<T>, VaultError>> {
    return success({ value: undefined as T, metadata: {}, keyId: "legacy" });
  }
}

void (new LegacyVault());
void (null as unknown as _InputExports);
void (null as unknown as _ResultExports);
void transportResponseError;
void encryptionTransportResponseError;
