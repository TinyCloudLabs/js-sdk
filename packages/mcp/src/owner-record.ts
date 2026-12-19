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
import { isIP } from "node:net";

/**
 * Options for reading owner records. `registryUrl` defaults to {@link ownerRegistryUrl}. A recorded node address is
 * used only when it is a public host ({@link isPublicNodeOrigin}), unless `allowPrivateHosts` is set (local
 * development and tests).
 */
export interface OwnerRecordOptions {
  readonly registryUrl?: string;
  readonly allowPrivateHosts?: boolean;
  /** The server's own node, which is used even when it is not a public host. */
  readonly nodeHost?: string;
  /** Every address a host name resolves to. Defaults to `dns.lookup` on Node and Bun; tests replace it. */
  readonly lookup?: (hostname: string) => Promise<readonly string[]>;
}

/** A node an owner's verified record lists: its origin and the node DID the record names for it. */
export interface RecordedNode {
  readonly origin: string;
  readonly nodeDid: string;
}

/** Where a tenant's key is retired, with the node DIDs already known for some of those hosts. */
export interface RetirementTargets {
  readonly hosts: string[];
  readonly knownNodeIds: Map<string, string>;
}

/** The location registry: `TC_REGISTRY_URL` when set (as the operations runtime reads it), else the SDK default. */
export function ownerRegistryUrl(): string | undefined {
  const configured = process.env.TC_REGISTRY_URL;
  return typeof configured === "string" && configured.length > 0 ? configured : undefined;
}

/**
 * The node an approval for `permissions` should name: the node the owner's verified record lists first for the
 * requested data space (the same choice the SDK makes when it reconciles a grant's host with the registry), or
 * `nodeHost` when the owner has no record or the recorded node is not a public host. Space names are read as the
 * owner's spaces.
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
  if (registered === undefined) return nodeHost;
  const origin = new URL(registered).origin;
  return await usableNodeAddress(origin, nodeHost, options) ? origin : nodeHost;
}

/**
 * Every node the owners' verified records list for `spaces`, in record order and without repeats, with the node DID
 * each record names. `undefined` when no owner of these spaces has a record (or only a legacy one that names no node),
 * so the caller keeps its own node. A space its owner's record does not list adds nothing; a recorded address that is
 * not a public host, or whose name resolves to an address that is not public, is left out. Throws when the registry
 * cannot be read or a recorded name cannot be resolved.
 */
export async function recordedSpaceNodes(
  spaces: readonly string[],
  options: OwnerRecordOptions = {},
): Promise<RecordedNode[] | undefined> {
  const nodes: RecordedNode[] = [];
  let recorded = false;
  for (const space of new Set(spaces)) {
    const hosts = await spaceRecordHosts(space, options);
    if (hosts === undefined || hosts.some((host) => host.nodeDid === undefined)) continue;
    recorded = true;
    for (const host of hosts) {
      for (const url of host.urls) {
        const origin = nodeOrigin(url);
        if (origin === undefined || !(await usableNodeAddress(origin, options.nodeHost, options))) continue;
        if (!nodes.some((node) => node.origin === origin)) nodes.push({ origin, nodeDid: host.nodeDid! });
      }
    }
  }
  return recorded ? nodes : undefined;
}

/**
 * Whether every node the owners' verified records list for `spaces` may be contacted ({@link usableNodeAddress}),
 * whichever of them a request would be routed to. Every address of every listed node is checked, including a record
 * that names no node DID. True when no owner of these spaces has a record. Throws when the registry cannot be read or
 * a recorded name cannot be resolved.
 */
export async function everyRecordedNodeUsable(
  spaces: readonly string[],
  options: OwnerRecordOptions = {},
): Promise<boolean> {
  for (const space of new Set(spaces)) {
    for (const host of await spaceRecordHosts(space, options) ?? []) {
      for (const url of host.urls) {
        if (!(await usableNodeAddress(url, options.nodeHost, options))) return false;
      }
    }
  }
  return true;
}

/**
 * The hosts the space owner's verified record lists for `space`: `[]` when the record does not list the space,
 * `undefined` when the owner has no record or the space is not an owner's space. Throws when the registry cannot be
 * read.
 */
async function spaceRecordHosts(
  space: string,
  options: OwnerRecordOptions,
): Promise<readonly { readonly urls: readonly string[]; readonly nodeDid?: string }[] | undefined> {
  const owner = parseSpaceUri(space)?.owner;
  const pkh = owner === undefined ? null : parsePkhDid(owner);
  if (pkh === null) return undefined;
  let resolved: Awaited<ReturnType<typeof resolveRegistryResource>>;
  try {
    resolved = await resolveRegistryResource(pkhDid(pkh.address, 1), space, "host", {
      registryUrl: options.registryUrl ?? ownerRegistryUrl(),
    });
  } catch (error) {
    if (error instanceof NodeNotFoundError && error.verdict.status === "registered") return [];
    throw error;
  }
  return resolved.verdict.status === "registered" ? resolved.hosts : undefined;
}

/**
 * Where a tenant's key is retired: every node the owners' records list for `spaces`, every node the grants were
 * activated on (`activationHosts`), and the server's own `nodeHost`, each once. Node DIDs come from the records.
 * An activation host that is not a public host is left out unless it is `nodeHost`. Throws when the registry cannot
 * be read or a host name cannot be resolved.
 */
export async function retirementTargets(
  input: { readonly nodeHost: string; readonly spaces: readonly string[]; readonly activationHosts: readonly string[] },
  options: OwnerRecordOptions = {},
): Promise<RetirementTargets> {
  const hosts: string[] = [];
  const knownNodeIds = new Map<string, string>();
  for (const node of await recordedSpaceNodes(input.spaces, { ...options, nodeHost: input.nodeHost }) ?? []) {
    if (!hosts.includes(node.origin)) hosts.push(node.origin);
    if (!knownNodeIds.has(node.origin)) knownNodeIds.set(node.origin, node.nodeDid);
  }
  for (const host of input.activationHosts) {
    const origin = nodeOrigin(host);
    if (origin === undefined || !(await usableNodeAddress(origin, input.nodeHost, options))) continue;
    if (!hosts.includes(origin)) hosts.push(origin);
  }
  const own = new URL(input.nodeHost).origin;
  if (!hosts.includes(own)) hosts.push(own);
  return { hosts, knownNodeIds };
}

/** Whether `origin` may be contacted: the server's own node always; any other only when it is a public host. */
export function usableNodeOrigin(origin: string, nodeHost: string | undefined, options: OwnerRecordOptions = {}): boolean {
  const parsed = nodeOrigin(origin);
  if (parsed === undefined) return false;
  if (nodeHost !== undefined && parsed === nodeOrigin(nodeHost)) return true;
  return options.allowPrivateHosts === true || isPublicNodeOrigin(parsed);
}

/**
 * {@link usableNodeOrigin}, and on a server also every address the host name resolves to is public: a name that
 * resolves to a loopback, private, link-local, unspecified, shared (CGNAT) or multicast address, or a mapped or NAT64
 * form of one, is not used. Checked before each request to a node a record or grant names, as the name may change what
 * it resolves to. Browsers cannot resolve names, so there only the name is judged. Throws when the name cannot be
 * resolved.
 */
export async function usableNodeAddress(
  origin: string,
  nodeHost: string | undefined,
  options: OwnerRecordOptions = {},
): Promise<boolean> {
  if (!usableNodeOrigin(origin, nodeHost, options)) return false;
  const parsed = nodeOrigin(origin)!;
  if (options.allowPrivateHosts === true || (nodeHost !== undefined && parsed === nodeOrigin(nodeHost))) return true;
  const host = new URL(parsed).hostname;
  // Address literals were judged above.
  if (isIP(host) !== 0 || host.startsWith("[")) return true;
  const lookup = options.lookup ?? (isServer() ? lookupAll : undefined);
  if (lookup === undefined) return true;
  const addresses = await lookup(host);
  return addresses.length > 0 && addresses.every(isPublicAddress);
}

function isServer(): boolean {
  return typeof process !== "undefined" && typeof process.versions?.node === "string";
}

async function lookupAll(hostname: string): Promise<string[]> {
  const { lookup } = await import("node:dns/promises");
  return (await lookup(hostname, { all: true, verbatim: true })).map((entry) => entry.address);
}

/** Whether a resolved IPv4 or IPv6 address is public, by the rules of {@link isPublicNodeOrigin}. */
function isPublicAddress(address: string): boolean {
  const bare = address.split("%", 1)[0]!; // an IPv6 zone index
  if (isIP(bare) === 4) return publicIpv4(ipv4Octets(bare)!);
  const groups = ipv6Groups(bare);
  return groups !== undefined && publicIpv6(groups);
}

/**
 * Whether an http(s) node address names a public host: not `localhost`, and not a loopback, private (RFC 1918,
 * shared 100.64.0.0/10, IPv6 unique-local), link-local, unspecified, multicast, benchmarking (198.18.0.0/15), IETF
 * protocol (192.0.0.0/24) or reserved address, including the IPv4-mapped, IPv4-compatible, NAT64 and 6to4 IPv6 forms
 * of those; nor an IPv4-translated (::ffff:0:0:0/96), local-use NAT64 (64:ff9b:1::/48) or Teredo (2001::/32) one. Host names are judged by name only; see
 * {@link usableNodeAddress} for the addresses a name resolves to.
 */
export function isPublicNodeOrigin(value: string): boolean {
  let url: URL;
  try {
    url = new URL(value);
  } catch {
    return false;
  }
  if (url.protocol !== "https:" && url.protocol !== "http:") return false;
  const host = url.hostname.toLowerCase().replace(/\.$/, "");
  if (host === "" || host === "localhost" || host.endsWith(".localhost")) return false;
  if (isIP(host) === 4) return publicIpv4(ipv4Octets(host)!);
  if (host.startsWith("[") && host.endsWith("]")) {
    const groups = ipv6Groups(host.slice(1, -1));
    return groups !== undefined && publicIpv6(groups);
  }
  return true;
}

function nodeOrigin(value: string): string | undefined {
  try {
    const url = new URL(value);
    return url.protocol === "https:" || url.protocol === "http:" ? url.origin : undefined;
  } catch {
    return undefined;
  }
}

function ipv4Octets(value: string): number[] | undefined {
  const octets = value.split(".").map(Number);
  return octets.length === 4 && octets.every((octet) => Number.isInteger(octet) && octet >= 0 && octet <= 255)
    ? octets
    : undefined;
}

function publicIpv4([a, b, c]: readonly number[]): boolean {
  if (a === 0 || a === 10 || a === 127) return false; // unspecified ("this network"), private, loopback
  if (a === 100 && b! >= 64 && b! < 128) return false; // shared address space (CGNAT)
  if (a === 169 && b === 254) return false; // link-local
  if (a === 172 && b! >= 16 && b! < 32) return false; // private
  if (a === 192 && b === 168) return false; // private
  if (a === 192 && b === 0 && c === 0) return false; // IETF protocol assignments 192.0.0.0/24
  if (a === 198 && (b === 18 || b === 19)) return false; // benchmarking 198.18.0.0/15
  return a! < 224; // multicast, reserved and broadcast
}

/** The eight 16-bit groups of an IPv6 address, or `undefined` when it is not one. */
function ipv6Groups(value: string): number[] | undefined {
  if (isIP(value) !== 6) return undefined;
  const [head, tail] = value.includes("::") ? value.split("::") as [string, string] : [value, undefined];
  const parse = (part: string): number[] => {
    if (part === "") return [];
    const groups: number[] = [];
    for (const piece of part.split(":")) {
      if (piece.includes(".")) {
        const octets = ipv4Octets(piece)!;
        groups.push((octets[0]! << 8) | octets[1]!, (octets[2]! << 8) | octets[3]!);
      } else {
        groups.push(Number.parseInt(piece, 16));
      }
    }
    return groups;
  };
  const left = parse(head);
  if (tail === undefined) return left;
  const right = parse(tail);
  return [...left, ...Array(8 - left.length - right.length).fill(0), ...right];
}

function publicIpv6(groups: readonly number[]): boolean {
  const embedded = (high: number, low: number) => publicIpv4([high >> 8, high & 0xff, low >> 8, low & 0xff]);
  const [g0, g1, g2, g3, g4, g5, g6, g7] = groups as [number, number, number, number, number, number, number, number];
  // ::/96 (unspecified, loopback, IPv4-compatible) and ::ffff:0:0/96 (IPv4-mapped): judged by the IPv4 address.
  if (g0 === 0 && g1 === 0 && g2 === 0 && g3 === 0 && g4 === 0 && (g5 === 0 || g5 === 0xffff)) return embedded(g6, g7);
  // ::ffff:0:0:0/96 (IPv4-translated, SIIT) and 64:ff9b:1::/48 (local-use NAT64): translated into a local network.
  if (g0 === 0 && g1 === 0 && g2 === 0 && g3 === 0 && g4 === 0xffff && g5 === 0) return false;
  if (g0 === 0x64 && g1 === 0xff9b && g2 === 1) return false;
  if (g0 === 0x64 && g1 === 0xff9b && g2 === 0 && g3 === 0 && g4 === 0 && g5 === 0) return embedded(g6, g7); // NAT64
  if (g0 === 0x2002) return embedded(g1, g2); // 6to4
  if (g0 === 0x2001 && g1 === 0) return false; // Teredo 2001::/32: the embedded IPv4 server and client are obscured
  if ((g0 & 0xfe00) === 0xfc00) return false; // unique local fc00::/7
  if ((g0 & 0xffc0) === 0xfe80 || (g0 & 0xffc0) === 0xfec0) return false; // link-local, site-local
  if ((g0 & 0xff00) === 0xff00) return false; // multicast
  return true;
}
