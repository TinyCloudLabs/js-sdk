/**
 * Where an owner's space is hosted. The owner's signed location record (registry v2) names the TinyCloud nodes
 * that hold each space; a space may be on more than one read-write node, which sync. The hosted server's own node
 * (`TC_HOST`) is used only for an owner who has no record.
 */
import {
  NodeNotFoundError,
  makePkhSpaceId,
  parsePkhDid,
  parseSpaceUri,
  pkhDid,
  resolveRegistryResource,
} from "@tinycloud/sdk-core";
import { TinyCloudNode, type PermissionEntry } from "@tinycloud/node-sdk";

/** Options for reading owner records. `registryUrl` defaults to {@link ownerRegistryUrl}. */
export interface OwnerRecordOptions {
  readonly registryUrl?: string;
}

/** The location registry: `TC_REGISTRY_URL` when set (as the operations runtime reads it), else the SDK default. */
export function ownerRegistryUrl(): string | undefined {
  const configured = process.env.TC_REGISTRY_URL;
  return typeof configured === "string" && configured.length > 0 ? configured : undefined;
}

/**
 * The node an approval for `permissions` should name: the node the owner's verified record lists first for the
 * requested data space (the same choice the SDK makes when it reconciles a grant's host with the registry), or
 * `nodeHost` when the owner has no record. Space names are read as the owner's spaces.
 */
export async function approvalNodeHost(
  nodeHost: string,
  ownerDids: readonly string[],
  permissions: readonly PermissionEntry[],
  options: OwnerRecordOptions = {},
): Promise<string> {
  // An approval is signed by the one account that asked; with several possible owners no record can be chosen.
  if (ownerDids.length !== 1 || permissions.length === 0) return nodeHost;
  const owner = parsePkhDid(ownerDids[0]!.split("#", 1)[0]!);
  if (owner === null) return nodeHost;
  if (permissions.some((permission) => typeof permission.space !== "string" || permission.space === "")) return nodeHost;
  const scoped = permissions.map((permission) => ({
    ...permission,
    space: permission.space!.startsWith("tinycloud:")
      ? permission.space!
      : makePkhSpaceId(owner.address, owner.chainId, permission.space!),
  }));
  const registryUrl = options.registryUrl ?? ownerRegistryUrl();
  const node = new TinyCloudNode({
    host: nodeHost,
    autoDiscoverLocalNode: false,
    ...(registryUrl === undefined ? {} : { tinycloudRegistryUrl: registryUrl }),
  });
  const registered = await node.resolveRegisteredDelegationHost(scoped, nodeHost);
  return registered === undefined ? nodeHost : new URL(registered).origin;
}

/**
 * Every node the owners' verified records list for `spaces`, in record order and without repeats. `undefined` when
 * no owner of these spaces has a record (or only a legacy one that names no node), so the caller keeps its own node.
 * A space its owner's record does not list adds nothing. Throws when the registry cannot be read.
 */
export async function recordedSpaceHosts(
  spaces: readonly string[],
  options: OwnerRecordOptions = {},
): Promise<string[] | undefined> {
  const hosts: string[] = [];
  let recorded = false;
  for (const space of new Set(spaces)) {
    const owner = parseSpaceUri(space)?.owner;
    const pkh = owner === undefined ? null : parsePkhDid(owner);
    if (pkh === null) continue;
    let resolved: Awaited<ReturnType<typeof resolveRegistryResource>>;
    try {
      resolved = await resolveRegistryResource(pkhDid(pkh.address, 1), space, "host", {
        registryUrl: options.registryUrl ?? ownerRegistryUrl(),
      });
    } catch (error) {
      if (error instanceof NodeNotFoundError && error.verdict.status === "registered") {
        recorded = true;
        continue;
      }
      throw error;
    }
    if (resolved.verdict.status !== "registered" || resolved.hosts.some((host) => host.nodeDid === undefined)) continue;
    recorded = true;
    for (const host of resolved.hosts) {
      for (const url of host.urls) {
        const origin = new URL(url).origin;
        if (!hosts.includes(origin)) hosts.push(origin);
      }
    }
  }
  return recorded ? hosts : undefined;
}
