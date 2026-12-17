/**
 * The owner's own TinyCloud node.
 *
 * A profile connected without `--host` starts on the default hosted node. Owners who run their own node publish it in
 * the TinyCloud location registry (a record signed by the owner's wallet), and OpenKey approves grants for that node.
 * When such a grant arrives, connect looks the owner up in the registry and moves the profile to the owner's node,
 * but only to a node the owner's signed record lists. A profile given `--host` keeps exactly that node.
 */
import {
  DEFAULT_TINYCLOUD_LOCATION_REGISTRY_URL, registryOwnerSubjectV1, resolveOwnerHosts, type RegistryVerdict,
} from '@tinycloud/sdk-core';
import { checkOrigin } from './agent-grant.js';

export interface OwnerNodeDeps {
  fetch: typeof fetch;
  env: Record<string, string | undefined>;
}

const OWNER_ADDRESS = /^0x[0-9a-fA-F]{40}$/;
const LOOKUP_TIMEOUT_MS = 10_000;

function grantObject(raw: unknown): Record<string, unknown> | undefined {
  if (raw && typeof raw === 'object') return raw as Record<string, unknown>;
  if (typeof raw !== 'string') return undefined;
  for (const parse of [(v: string) => JSON.parse(v), (v: string) => JSON.parse(Buffer.from(v, 'base64url').toString('utf8'))]) {
    try {
      const value = parse(raw.trim());
      if (value && typeof value === 'object') return value as Record<string, unknown>;
    } catch { /* next form */ }
  }
  return undefined;
}

function origin(value: unknown): string | undefined {
  if (typeof value !== 'string') return undefined;
  try { return checkOrigin(value, 'node'); } catch { return undefined; }
}

/** The node the grant was approved for, when it names exactly one valid node. */
function namedNode(grant: Record<string, unknown>): string | undefined | null {
  const named = (['host', 'tinycloudHost'] as const).filter((f) => grant[f] !== undefined).map((f) => origin(grant[f]));
  if (named.length === 0) return undefined;
  if (named.some((n) => n === undefined) || new Set(named).size !== 1) return null; // invalid or conflicting: parseGrant refuses it
  return named[0];
}

/** Nodes listed in the owner's signed registry record (HTTPS, or loopback HTTP), in record order. */
export async function ownerRegistryNodes(address: string, deps: OwnerNodeDeps): Promise<{ status: RegistryVerdict['status']; nodes: string[] }> {
  let verdict: RegistryVerdict;
  try {
    verdict = await resolveOwnerHosts(registryOwnerSubjectV1(address), {
      registryUrl: deps.env.TC_REGISTRY_URL || DEFAULT_TINYCLOUD_LOCATION_REGISTRY_URL,
      fetch: deps.fetch,
      timeoutMs: LOOKUP_TIMEOUT_MS,
    });
  } catch {
    return { status: 'unavailable', nodes: [] };
  }
  if (verdict.status !== 'registered') return { status: verdict.status, nodes: [] };
  const nodes: string[] = [];
  for (const host of verdict.hosts) {
    for (const url of host.urls) {
      const o = origin(url);
      if (o && !nodes.includes(o)) nodes.push(o);
    }
  }
  return { status: verdict.status, nodes };
}

/**
 * The node to install `raw` (an OpenKey grant) on, for a profile currently on `current` and not pinned by `--host`.
 * - The grant names `current`: keep it.
 * - The grant names another node: use it when the owner's registry record lists it; otherwise keep `current` (the
 *   grant is then refused as approved for a different node).
 * - The grant names no node: the owner's registered node when `current` is not among them, else `current`.
 * Lookup failures keep `current`.
 */
export async function grantNode(raw: unknown, current: string, deps: OwnerNodeDeps): Promise<string> {
  const grant = grantObject(raw);
  if (!grant || typeof grant.address !== 'string' || !OWNER_ADDRESS.test(grant.address)) return current;
  const named = namedNode(grant);
  if (named === null || named === current) return current;
  const { nodes } = await ownerRegistryNodes(grant.address, deps);
  if (named !== undefined) return nodes.includes(named) ? named : current;
  if (nodes.length === 0 || nodes.includes(current)) return current;
  return nodes.find((n) => n.startsWith('https://')) ?? current;
}
