/**
 * Owner-approved OpenKey grant for a Courier CLI profile. The profile holds its own Ed25519 session key; the owner
 * approves, in OpenKey, one Room Manager grant to that key in the `agents` space. A grant is accepted only when it is
 * bound to this session key, names exactly the Room Manager permissions, and has a future signed expiry. Nothing here
 * widens or self-issues authority.
 */
import { ed25519 } from '@noble/curves/ed25519.js';
import { base58 } from '@scure/base';
import { sameSpace } from './space.js';
import { roomManagerPermissions } from './v2/preset.js';
import { AgentError } from './agent-vault.js';

export { sameSpace };
export const AGENTS_SPACE = 'agents';
export const DEFAULT_HOST = 'https://node.tinycloud.xyz';
export const DEFAULT_OPENKEY_HOST = 'https://openkey.so';
export const DEFAULT_GRANT_EXPIRY = '30d';
/** The longest approval OpenKey gives for a connect link. */
export const MAX_GRANT_EXPIRY = '30d';
const MAX_GRANT_MS = 30 * 86_400_000;
/** A grant this close to its end is treated as expired, so no command starts work it cannot finish. */
export const EXPIRY_MARGIN_MS = 60_000;
const DEVICE = /^did:key:z6Mk[1-9A-HJ-NP-Za-km-z]{44}$/;
const PRIVATE_JWK_FIELDS = ['d', 'p', 'q', 'dp', 'dq', 'qi', 'oth', 'k'];

export interface SessionKey { v: 1; did: string; jwk: { kty: 'OKP'; crv: 'Ed25519'; x: string; d: string } }
export interface Permission { service: string; space: string; path: string; actions: string[]; caveats?: Record<string, unknown>[] }

/** The OpenKey grant payload as OpenKey returns it (pasted JSON/base64 JSON, or redeemed from a short code). */
export interface GrantPayload {
  delegationHeader: { Authorization: string };
  delegationCid: string;
  spaceId: string;
  address: string;
  chainId: number;
  siwe: string;
  signature: string;
  verificationMethod: string;
  jwk?: Record<string, unknown>;
}

export interface InstalledGrant extends GrantPayload { expiresAt: string; ownerDid: string; agentId: string; sessionDid: string }

/** The structural part of TinyCloudNode the agent uses; injectable for tests. */
export interface NodeLike {
  restoreSession(session: Record<string, unknown>): Promise<void>;
  readonly credentialHolderDid: string;
  getVerifiedSessionCapabilities(): Permission[];
  getVerifiedSessionSpaces?(siwe: string): string[];
  kvForSpace(spaceId: string): unknown;
}
export type NodeFactory = (host: string) => Promise<NodeLike>;

// Preserve the SDK instance for runtime delegation. Read full space IDs with its own bindings.
const rawRecapSpaces = new WeakMap<object, (siwe: string) => string[]>();

export const defaultNodeFactory: NodeFactory = async (host) => {
  const { TinyCloudNode, NodeWasmBindings } = await import('@tinycloud/node-sdk');
  const wasmBindings = new NodeWasmBindings();
  const node = new TinyCloudNode({
    host, wasmBindings, tinycloudFallbackHosts: [host], autoDiscoverLocalNode: false, enablePublicSpace: false,
    autoBootstrapAccount: false, includeAccountRegistryPermissions: false,
  } as ConstructorParameters<typeof TinyCloudNode>[0]);
  rawRecapSpaces.set(node, (siwe) => wasmBindings.parseVerifiedRecapFromSiwe(siwe).map((entry: { space: string }) => entry.space));
  return node as unknown as NodeLike;
};

const b64url = (bytes: Uint8Array) => Buffer.from(bytes).toString('base64url');

export function ed25519DidKey(publicKey: Uint8Array): string {
  return `did:key:z${base58.encode(Uint8Array.from([0xed, 0x01, ...publicKey]))}`;
}

export function newSessionKey(): SessionKey {
  const secret = ed25519.utils.randomSecretKey();
  const pub = ed25519.getPublicKey(secret);
  return { v: 1, did: ed25519DidKey(pub), jwk: { kty: 'OKP', crv: 'Ed25519', x: b64url(pub), d: b64url(secret) } };
}

export function parseSessionKey(raw: string): SessionKey {
  let key: SessionKey;
  try { key = JSON.parse(raw) as SessionKey; } catch { throw new AgentError('bad-profile', 'The session key file is not valid JSON.'); }
  const jwk = key?.jwk;
  if (key?.v !== 1 || jwk?.kty !== 'OKP' || jwk.crv !== 'Ed25519' || typeof jwk.x !== 'string' || typeof jwk.d !== 'string') {
    throw new AgentError('bad-profile', 'The session key file is not an Ed25519 key.');
  }
  const pub = ed25519.getPublicKey(Buffer.from(jwk.d, 'base64url'));
  if (b64url(pub) !== jwk.x || ed25519DidKey(pub) !== key.did) throw new AgentError('bad-profile', 'The session key does not match its did:key.');
  return key;
}

export function durationMs(value: string): number {
  const match = /^(\d{1,4})(m|h|d)$/.exec(value);
  if (!match) throw new AgentError('usage', `Invalid --expiry ${value}; use a duration such as 12h or 30d.`);
  const ms = Number(match[1]) * { m: 60_000, h: 3_600_000, d: 86_400_000 }[match[2] as 'm' | 'h' | 'd'];
  if (ms <= 0 || ms > MAX_GRANT_MS) throw new AgentError('usage', '--expiry must be between 1m and 30d.');
  return ms;
}

export function checkOrigin(value: string, label: string): string {
  let url: URL;
  try { url = new URL(value); } catch { throw new AgentError('usage', `${label} must be an origin such as https://openkey.so.`); }
  const loopback = ['127.0.0.1', 'localhost', '[::1]'].includes(url.hostname);
  if (url.pathname !== '/' || url.search || url.hash || url.username || url.password || (url.protocol !== 'https:' && !(url.protocol === 'http:' && loopback))) {
    throw new AgentError('usage', `${label} must be an HTTPS origin (or a loopback HTTP origin).`);
  }
  return url.origin;
}

export function isShortCode(input: string): boolean {
  return /^[a-z2-7]{4}-[a-z2-7]{4}$/i.test(input.trim());
}

export function openKeyApiHost(openkeyHost: string, override?: string): string {
  if (override) return checkOrigin(override, 'The OpenKey API host');
  return openkeyHost === DEFAULT_OPENKEY_HOST ? 'https://api.openkey.so' : openkeyHost;
}

/** Redeem a single-use OpenKey short code over HTTPS (no shell); returns the delegation payload. */
export async function redeemShortCode(code: string, apiHost: string, fetchImpl: typeof fetch): Promise<unknown> {
  let response: Response;
  try {
    response = await fetchImpl(`${apiHost}/api/delegation-codes/${encodeURIComponent(code.trim().toLowerCase())}`, { redirect: 'error' });
  } catch {
    throw new AgentError('code-lookup-failed', `Could not reach OpenKey at ${apiHost} to redeem the code.`);
  }
  if (response.status === 404) throw new AgentError('code-not-found', 'The OpenKey code was not found or was already used; approve again in OpenKey for a new one.');
  if (!response.ok) throw new AgentError('code-lookup-failed', `OpenKey refused the code (HTTP ${response.status}).`);
  let body: unknown;
  try { body = await response.json(); } catch { throw new AgentError('code-lookup-failed', 'OpenKey returned invalid JSON for the code.'); }
  return (body as { delegation?: unknown } | null)?.delegation;
}

function decode(raw: string): unknown {
  const value = raw.trim();
  for (const parse of [(v: string) => JSON.parse(v), (v: string) => JSON.parse(Buffer.from(v, 'base64url').toString('utf8'))]) {
    try { return parse(value); } catch { /* next form */ }
  }
  throw new AgentError('bad-grant', 'The grant must be an OpenKey short code, JSON, or base64 JSON.');
}

const OWNER_ADDRESS = /^0x[0-9a-fA-F]{40}$/;

/** The only space a grant may name: the owner's own `agents` space on exactly the signed chain and address. */
export function ownerSpaceId(chainId: number, address: string): string {
  return `tinycloud:pkh:eip155:${chainId}:${address}:${AGENTS_SPACE}`;
}

/** True when `spaceId` is exactly the `agents` space of this chain and address (address compared case-insensitively). */
export function isOwnerSpace(spaceId: unknown, chainId: number, address: string): boolean {
  return OWNER_ADDRESS.test(address) && sameSpace(spaceId, ownerSpaceId(chainId, address));
}

/** Parse and bind a grant to this session key, its owner's space and (when named) the expected node; any mismatch is refused. */
export function parseGrant(raw: unknown, key: SessionKey, expectedHost?: string): GrantPayload {
  const value = typeof raw === 'string' ? decode(raw) : raw;
  if (!value || typeof value !== 'object') throw new AgentError('bad-grant', 'The grant payload must be an object.');
  const grant = value as Record<string, unknown>;
  for (const field of ['delegationCid', 'spaceId', 'address', 'siwe', 'signature', 'verificationMethod'] as const) {
    if (typeof grant[field] !== 'string' || !grant[field]) throw new AgentError('bad-grant', `The grant is missing ${field}.`);
  }
  const header = grant.delegationHeader as Record<string, unknown> | undefined;
  if (typeof header?.Authorization !== 'string' || !header.Authorization) throw new AgentError('bad-grant', 'The grant is missing its delegation header.');
  if (typeof grant.chainId !== 'number' || !Number.isInteger(grant.chainId) || grant.chainId <= 0) throw new AgentError('bad-grant', 'The grant has an invalid chainId.');
  if (String(grant.verificationMethod).split('#')[0] !== key.did) throw new AgentError('bad-grant', 'The grant is bound to a different agent key.');
  const jwk = grant.jwk as Record<string, unknown> | undefined;
  if (jwk !== undefined && (typeof jwk !== 'object' || jwk === null || jwk.x !== key.jwk.x || PRIVATE_JWK_FIELDS.some((f) => f in jwk))) {
    throw new AgentError('bad-grant', 'The grant public key does not match this agent key.');
  }
  if (!OWNER_ADDRESS.test(grant.address as string)) throw new AgentError('bad-grant', 'The grant owner address is not an Ethereum address.');
  if (!isOwnerSpace(grant.spaceId, grant.chainId, grant.address as string)) {
    throw new AgentError('bad-grant', `The grant is not for the owner's own ${AGENTS_SPACE} space.`);
  }
  // When the payload names the node it was approved for, it must be exactly the node this profile uses.
  for (const field of ['host', 'tinycloudHost'] as const) {
    if (grant[field] === undefined) continue;
    if (expectedHost === undefined) throw new AgentError('bad-grant', 'The grant names a node but no node was expected.');
    let named: string;
    try { named = checkOrigin(String(grant[field]), 'The grant node'); } catch { throw new AgentError('bad-grant', 'The grant names an invalid node.'); }
    if (named !== expectedHost) throw new AgentError('bad-grant', `The grant was approved for ${named}, not this profile's node ${expectedHost}.`);
  }
  return {
    delegationHeader: { Authorization: header.Authorization }, delegationCid: grant.delegationCid as string, spaceId: grant.spaceId as string,
    address: grant.address as string, chainId: grant.chainId, siwe: grant.siwe as string, signature: grant.signature as string,
    verificationMethod: grant.verificationMethod as string, ...(jwk ? { jwk: { kty: jwk.kty, crv: jwk.crv, x: jwk.x } } : {}),
  };
}

export function siweExpiry(siwe: string): Date | undefined {
  const match = /^Expiration Time: (.+)$/m.exec(siwe);
  if (!match) return undefined;
  const at = new Date(match[1].trim());
  return Number.isFinite(at.getTime()) ? at : undefined;
}

/** SDK projections may group actions or emit one row per action. Compare the exact set. */
function normalized(entries: Permission[], spaceId: string): string | undefined {
  if (!Array.isArray(entries)) return;
  const seen = new Set<string>();
  for (const entry of entries) {
    if (!entry || typeof entry.space !== 'string' || typeof entry.path !== 'string' ||
        typeof entry.service !== 'string' || !Array.isArray(entry.actions) || !entry.actions.length) return;
    const { caveats } = entry;
    if (caveats !== undefined) {
      if (!Array.isArray(caveats) || caveats.length > 1) return;
      if (caveats.length === 1) {
        const only = caveats[0];
        if (!only || typeof only !== 'object' || Array.isArray(only) || Object.keys(only).length !== 0) return;
      }
    }
    const space = entry.space === AGENTS_SPACE || sameSpace(entry.space, spaceId) ? AGENTS_SPACE : `foreign:${entry.space}`;
    for (const action of entry.actions) {
      if (typeof action !== 'string' || !action) return;
      const fullAction = action.includes('/') ? action : `${entry.service}/${action}`;
      const tuple = JSON.stringify([entry.service, space, entry.path, fullAction]);
      if (seen.has(tuple)) return;
      seen.add(tuple);
    }
  }
  return JSON.stringify([...seen].sort());
}

export type GrantState = 'unconnected' | 'awaiting-grant' | 'active' | 'expired';

export function grantState(grant: InstalledGrant | undefined, hasRequest: boolean, now: number): GrantState {
  if (!grant) return hasRequest ? 'awaiting-grant' : 'unconnected';
  return Date.parse(grant.expiresAt) - EXPIRY_MARGIN_MS > now ? 'active' : 'expired';
}

async function verifyAndOpenSession(
  grant: GrantPayload,
  key: SessionKey,
  agentId: string,
  host: string,
  factory: NodeFactory,
  now: number,
  expectedPermissions: Permission[],
  scopeMessage: string,
  connectHint: string,
): Promise<{ node: NodeLike; installed: InstalledGrant }> {
  const expiresAt = siweExpiry(grant.siwe);
  if (!expiresAt) throw new AgentError('bad-grant', 'The grant has no signed expiry.');
  if (expiresAt.getTime() - EXPIRY_MARGIN_MS <= now) throw new AgentError('grant-expired', `The Courier grant has expired; ${connectHint}`);
  if (expiresAt.getTime() - now > MAX_GRANT_MS + EXPIRY_MARGIN_MS) throw new AgentError('bad-grant', 'The approval lasts longer than 30 days.');
  const node = await factory(host);
  await node.restoreSession({ ...grant, jwk: key.jwk, expiresAt: expiresAt.toISOString(), tinycloudHosts: [host] });
  if (node.credentialHolderDid.split('#')[0] !== key.did) throw new AgentError('bad-grant', 'The granted session is held by a different key.');
  if (!isOwnerSpace(grant.spaceId, grant.chainId, grant.address)) throw new AgentError('bad-grant', `The grant is not for the owner's own ${AGENTS_SPACE} space.`);
  const wanted = expectedPermissions.map((p) => ({ ...p, space: grant.spaceId }));
  const expected = normalized(wanted, grant.spaceId);
  const scopeError = () => new AgentError('grant-scope', scopeMessage);
  let actual: string | undefined;
  try {
    actual = normalized(node.getVerifiedSessionCapabilities(), grant.spaceId);
  } catch {
    throw scopeError();
  }
  if (actual === undefined || expected === undefined || actual !== expected) throw scopeError();

  // Projected permissions describe actions. The signed full space IDs bind every action to this account.
  const getRawSpaces = node.getVerifiedSessionSpaces ?? rawRecapSpaces.get(node);
  if (!getRawSpaces) throw scopeError();
  let spaces: string[];
  try {
    spaces = getRawSpaces.call(node, grant.siwe);
  } catch {
    throw scopeError();
  }
  if (!Array.isArray(spaces) || !spaces.length || !spaces.every((s) => sameSpace(s, grant.spaceId))) throw scopeError();
  const ownerDid = `did:pkh:eip155:${grant.chainId}:${grant.address}`;
  return { node, installed: { ...grant, expiresAt: expiresAt.toISOString(), ownerDid, agentId, sessionDid: key.did } };
}

export const MANAGER_GRANT_REASON = 'Let this Courier agent create rooms for you, invite people to them, and add or remove members, in your agents space.';

/** The Room Manager permissions as OpenKey and the node show them: every action with its service. */
export function managerPermissions(): Permission[] {
  return roomManagerPermissions().map((p) => ({
    service: p.service, space: p.space, path: p.path,
    actions: p.actions.map((a) => (a.includes('/') ? a : `${p.service}/${a}`)),
  }));
}

/** The OpenKey preset that stands for exactly `managerPermissions()`, `MANAGER_GRANT_REASON` and the default lifetime. */
export const MANAGER_PRESET = 'courier-manager.1';

/**
 * The OpenKey link the owner opens to approve this profile as their Room Manager. It names the preset and this
 * profile's public key; the node and the lifetime appear only when they differ from the defaults.
 */
export function managerApprovalUrl(options: { openkeyHost: string; host: string; key: SessionKey; expiry: string }): string {
  durationMs(options.expiry);
  const params = new URLSearchParams({ preset: MANAGER_PRESET, did: options.key.did });
  if (options.host !== DEFAULT_HOST) params.set('host', options.host);
  if (options.expiry !== DEFAULT_GRANT_EXPIRY) params.set('expiry', options.expiry);
  return `${options.openkeyHost}/delegate?${params}`;
}

/**
 * Restore and verify an OpenKey-approved Room Manager grant: held by this key, exactly the Room Manager permissions.
 * `restart` is the command that gets a fresh link when the approval covers something else.
 */
export async function openManagerSession(grant: GrantPayload, key: SessionKey, host: string, factory: NodeFactory, now: number, restart = 'courier connect --profile <name> --reset'): Promise<{ node: NodeLike; installed: InstalledGrant }> {
  return verifyAndOpenSession(
    grant, key, key.did, host, factory, now, managerPermissions(),
    `The approval didn't match what Courier asked for, so nothing was saved. Run \`${restart}\` for a fresh link.`,
    'run `connect` to request a new approval.',
  );
}
