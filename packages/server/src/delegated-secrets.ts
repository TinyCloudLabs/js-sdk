import {
  TinyCloudNode,
  deserializeDelegation,
  type InlineEncryptedEnvelope,
  type PortableDelegation,
  type SecretScopeOptions,
} from "@tinycloud/node-sdk";
import { resolveSecretPath } from "@tinycloud/sdk-core";
import type { CreateServerIdentityOptions } from "./identity.js";
import { createServerIdentity } from "./identity.js";

type KvLike = {
  get<T = unknown>(
    key: string,
    options: { raw: true; prefix: string },
  ): Promise<{ ok: true; data: T | unknown } | { ok: false; error?: { message?: string; meta?: Record<string, unknown> } }>;
};

type DelegatedAccessLike = {
  kv: KvLike;
  delegation: Pick<PortableDelegation, "cid">;
  restorable?: { delegationCid?: string };
};

type DecryptResult =
  | { ok: true; data: Uint8Array }
  | { ok: false; error: { code?: string; message: string } };

type EncryptionLike = {
  decryptEnvelope(
    envelope: InlineEncryptedEnvelope,
    capabilityProof: { proofs: string[] },
  ): Promise<DecryptResult>;
};

type TinyCloudNodeLike = {
  signIn(): Promise<unknown>;
  useDelegation(delegation: PortableDelegation): Promise<DelegatedAccessLike>;
  encryption: EncryptionLike;
  /** A TinyCloudNode checks each value's writer proof here; a custom node without it decrypts unchecked. */
  openVaultValue?: TinyCloudNode["openVaultValue"];
};

export type DelegationInput = PortableDelegation | string;

/** A read secret; `unverified` when the stored value carries no writer proof. */
export interface DelegatedSecretEntry {
  value: string;
  unverified?: true;
}

export interface ServerDelegateClient {
  getSecret(name: string, options?: SecretScopeOptions): Promise<string>;
  /** Like `getSecret`, and reports whether the value carries a writer proof. */
  readSecret(name: string, options?: SecretScopeOptions): Promise<DelegatedSecretEntry>;
}

export interface CreateServerDelegateClientOptions {
  privateKey: string;
  host?: string;
  delegation: DelegationInput;
  prefix?: string;
  nodeConfig?: CreateServerIdentityOptions["nodeConfig"];
  node?: TinyCloudNodeLike;
  nodeFactory?: (options: CreateServerIdentityOptions) => Promise<TinyCloudNodeLike>;
}

export function createServerDelegateClient(
  options: CreateServerDelegateClientOptions,
): ServerDelegateClient {
  const delegation = parseDelegation(options.delegation);
  let nodePromise: Promise<TinyCloudNodeLike> | undefined;

  async function getNode(): Promise<TinyCloudNodeLike> {
    if (!nodePromise) {
      if (options.node) {
        nodePromise = Promise.resolve(options.node);
        return options.node;
      }
      const identityOptions: CreateServerIdentityOptions = {
        privateKey: options.privateKey,
        host: options.host,
        prefix: options.prefix,
        enablePublicSpace: false,
        includeAccountRegistryPermissions: false,
        nodeConfig: options.nodeConfig,
      };
      const created = options.nodeFactory
        ? options.nodeFactory(identityOptions)
        : createServerIdentity(identityOptions).then(
            (identity) => identity.node as unknown as TinyCloudNodeLike,
          );
      nodePromise = created;
      return created;
    }
    return nodePromise;
  }

  return {
    async getSecret(name: string, secretOptions?: SecretScopeOptions): Promise<string> {
      const node = await getNode();
      return readDelegatedSecret(node, delegation, name, secretOptions);
    },
    async readSecret(name: string, secretOptions?: SecretScopeOptions): Promise<DelegatedSecretEntry> {
      const node = await getNode();
      return readDelegatedSecretEntry(node, delegation, name, secretOptions);
    },
  };
}

export async function readDelegatedSecret(
  node: TinyCloudNodeLike | TinyCloudNode,
  delegation: PortableDelegation,
  name: string,
  options?: SecretScopeOptions,
): Promise<string> {
  return (await readDelegatedSecretEntry(node, delegation, name, options)).value;
}

export async function readDelegatedSecretEntry(
  node: TinyCloudNodeLike | TinyCloudNode,
  delegation: PortableDelegation,
  name: string,
  options?: SecretScopeOptions,
): Promise<DelegatedSecretEntry> {
  const secretKey = resolveSecretPath(name, options).permissionPaths.vault;

  const access = await node.useDelegation(delegation);
  const result = await access.kv.get<unknown>(secretKey, { raw: true, prefix: "" });
  if (!result.ok) {
    const message = result.error?.message ?? `failed to read ${secretKey}`;
    throw Object.assign(new Error(`delegated secret ${name} KV get failed: ${message}`), { cause: result.error });
  }

  const envelope = parseEncryptedEnvelope(
    (result.data as { data?: unknown } | undefined)?.data,
    name,
  );
  const proofCid = access.restorable?.delegationCid ?? access.delegation.cid;
  if (!proofCid) {
    throw new Error(`delegated secret ${name} has no decrypt proof`);
  }

  const open = async (checked: InlineEncryptedEnvelope): Promise<string> => {
    const decrypted = await node.encryption.decryptEnvelope(checked, { proofs: [proofCid] });
    if (!decrypted.ok) {
      throw new Error(`delegated secret ${name} decrypt failed: ${decrypted.error.message}`);
    }
    return parseSecretPayload(decrypted.data, name);
  };
  if (node.openVaultValue === undefined) return { value: await open(envelope) };

  // The value's writer proof is checked before it is decrypted.
  const opened = await node.openVaultValue(delegation.spaceId, secretKey.slice("vault/".length), envelope, open);
  if (!opened.ok) {
    throw new Error(`delegated secret ${name} was refused: it could not be verified as written by an authorized writer (${opened.refusal})`);
  }
  return { value: opened.value, ...(opened.unverified ? { unverified: true as const } : {}) };
}

export function parseDelegation(delegation: DelegationInput): PortableDelegation {
  return typeof delegation === "string" ? deserializeDelegation(delegation) : delegation;
}

export function parseEncryptedEnvelope(
  rawEnvelope: unknown,
  name = "secret",
): InlineEncryptedEnvelope {
  const parsed = typeof rawEnvelope === "string" ? JSON.parse(rawEnvelope) : rawEnvelope;
  if (
    typeof parsed !== "object" ||
    parsed === null ||
    typeof (parsed as Partial<InlineEncryptedEnvelope>).v !== "number" ||
    typeof (parsed as Partial<InlineEncryptedEnvelope>).networkId !== "string" ||
    typeof (parsed as Partial<InlineEncryptedEnvelope>).ciphertext !== "string" ||
    typeof (parsed as Partial<InlineEncryptedEnvelope>).encryptedSymmetricKey !== "string"
  ) {
    throw new Error(`delegated secret ${name} did not contain an encrypted envelope`);
  }
  return parsed as InlineEncryptedEnvelope;
}

export function parseSecretPayload(plaintext: Uint8Array, name = "secret"): string {
  let parsed: { value?: unknown };
  try {
    parsed = JSON.parse(new TextDecoder().decode(plaintext)) as { value?: unknown };
  } catch {
    throw new Error(`delegated secret ${name} did not contain valid JSON`);
  }
  if (typeof parsed.value !== "string") {
    throw new Error(`delegated secret ${name} did not contain a string value`);
  }
  return parsed.value;
}
