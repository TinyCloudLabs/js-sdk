import fs from 'node:fs';
import { assertOwnerRenewalIdentity, verifyOwnerRenewal } from './owner-renewal.js';
import { RenewalAuthorityInactiveError, RenewalLeaseExpiredError } from '@tinycloud/sdk-core/delegations/renewal';
import { TinyCloudNode, DelegatedAccess, NodeWasmBindings, RuntimeDelegationRejectedError, activateValidatedRuntimeDelegation, deserializeDelegation, serializeDelegation } from '@tinycloud/node-sdk';
import { createRegistryVerdictCache } from '@tinycloud/sdk-core/registry-verdict-cache';
import { createInMemoryRegistryCacheStore, createInMemoryRegistrySequenceStore, type RegistryCacheStore, type RegistrySequenceStore } from '@tinycloud/sdk-core';
import type { IHooksService, PortableDelegation, TinyCloudSession, ValidatedRuntimeDelegation } from '@tinycloud/node-sdk';
import { cmd } from './program.js';
import { CourierError } from './errors.js';
import { COURIER_SPACE, k } from './keys.js';
import type { AgentKey, OwnerGrant, Profile, StoredPeer } from './profile.js';
import { loadGrant, loadKey, profileDir, saveProfile, withProfileTransaction } from './profile.js';
import { dropPendingQuietly } from './pending.js';
import { canonicalJson } from './canonical.js';
import { getJson } from './store.js';
import { assertAgentGrant, assertPeerDelegation, bareDid, siweTimes } from './authority.js';
import { peerDaysOf } from './pairing.js';
import { verifySpaceReady } from './space-probe.js';

/**
 * One registry verdict cache for every node this process creates (TC-2970), in `absent-reads` mode (TC-2481): only a
 * confirmed absence is kept, for 60 s, and only reads use it. An owner with a registry record is looked up before every
 * call, and every write (send, delivery, informs, tasks, pairing) looks its owner up before it runs. The nodes also share
 * one registry sequence store and one saved-settings store, so every node keeps the same rollback floor and known-owner
 * evidence, and a cached absence is never served to a node that knows the owner as registered.
 */
const registry = {
  registryVerdictCache: createRegistryVerdictCache({ mode: "absent-reads" }),
  registrySequenceStore: createInMemoryRegistrySequenceStore() as RegistrySequenceStore,
  registryCacheStore: createInMemoryRegistryCacheStore() as RegistryCacheStore,
};

export function nodeOpts(host: string) {
  return {
    host,
    tinycloudFallbackHosts: [host],
    autoDiscoverLocalNode: false,
    enablePublicSpace: false,
    autoBootstrapAccount: false,
    includeAccountRegistryPermissions: false,
    ...registry,
  };
}

/**
 * The node each peer's reads go through, and the grant installed on it for that peer. The SDK uses the first installed
 * grant that covers an operation (TC-2938), so a superseded grant must never sit beside its successor: the first grant
 * of a peer is installed on the main node, and any later one on a fresh reader node that holds only it.
 */
const peerReaders = new WeakMap<TinyCloudNode, Map<string, { cid: string; reader: TinyCloudNode; activated: ValidatedRuntimeDelegation }>>();

function readersOf(node: TinyCloudNode) {
  let readers = peerReaders.get(node);
  if (!readers) peerReaders.set(node, readers = new Map());
  return readers;
}

export async function courierNode(profile: Profile, home?: string): Promise<TinyCloudNode> {
  const key = loadKey(home);
  const grant = loadGrant(home);
  if (profile.status === 'awaiting-space') return healAwaitingSpace(profile, key, grant, home);
  return restoreCourierNode(profile, key, grant);
}

function awaitingSpaceError(profile: Profile): CourierError {
  if (profile.spacePending) {
    return new CourierError('no-space', `TinyCloud "${COURIER_SPACE}" space is still being set up by OpenKey; run \`${cmd('init --resume')}\`.`);
  }
  return new CourierError('no-space', `TinyCloud "${COURIER_SPACE}" space is missing; after hosting it, run \`${cmd('init --resume')}\`.`);
}

/**
 * `awaiting-space` is a cached negative answer, asked again on every use: once the node hosts the space the profile is `ready`
 * and the command runs. The profile changes only when the shared probe says the space is hosted. A space that is not hosted
 * (or a profile with no grant to ask with) is the no-space error the profile always gave; a probe that fails propagates its error.
 * Saving the heal can refuse (the profile changed meanwhile); that refusal is not hidden.
 *
 * The heal saves with `saveProfile`, which takes the profile lock for the save alone. A caller must not hold that lock across
 * this call: `withProfileLock` is synchronous and `withProfileTransaction` holds it only while it reads, so neither can, and the
 * transaction's own save is this same merge. `saveProfile` writes the current profile directory only, so a profile read from
 * another `home` is not healed and keeps the no-space error.
 */
async function healAwaitingSpace(profile: Profile, key: AgentKey, grant: OwnerGrant | undefined, home: string | undefined): Promise<TinyCloudNode> {
  if (!grant || !isCurrentHome(home)) throw awaitingSpaceError(profile);
  const node = await restoreCourierNode(profile, key, grant);
  if (!(await verifySpaceReady(node))) throw awaitingSpaceError(profile);
  profile.status = 'ready';
  delete profile.spacePending;
  saveProfile(profile);
  dropPendingQuietly(grant.delegationCid);
  return node;
}

/** Whether `home` is the directory `saveProfile` writes. */
function isCurrentHome(home: string | undefined): boolean {
  if (home === undefined) return true;
  try { return fs.realpathSync(home) === fs.realpathSync(profileDir()); } catch { return false; }
}

async function restoreCourierNode(profile: Profile, key: AgentKey, grant: OwnerGrant | undefined): Promise<TinyCloudNode> {
  if (!grant || profile.status === 'awaiting-grant') {
    throw new CourierError('no-grant', `No OpenKey owner grant is installed. Run \`${cmd('init')}\` and approve the request in OpenKey.`);
  }
  if (!grant.spaceId.toLowerCase().endsWith(`:${COURIER_SPACE}`)) {
    throw new CourierError('profile-outdated', `Courier grant space is not ${COURIER_SPACE}. With owner approval, run \`${cmd('init --rotate-key --request')}\` and collect the new grant with \`${cmd('init --wait')}\`, then re-pair with fresh private links (\`${cmd('invite --help')}\`).`);
  }
  const expiry = Date.parse(grant.expiresAt);
  if (!Number.isFinite(expiry) || (!grant.renewal && Date.now() >= expiry)) {
    throw new CourierError('grant-expired', `The Courier grant expired; run \`${cmd('init')}\` to renew (the OpenKey owner must approve).`);
  }
  // A leased grant lasts until its lease ends (the node renews it until then), so that end is the one to warn about.
  const leaseEnd = grant.renewal ? Date.parse(grant.renewal.receipt.leaseExpiresAt) : undefined;
  const authorityEnd = leaseEnd !== undefined && Number.isFinite(leaseEnd) ? leaseEnd : expiry;
  if (authorityEnd - Date.now() < 3 * 24 * 3600 * 1000) {
    console.error(grant.renewal
      ? `warning: Courier's automatic renewal ends ${new Date(authorityEnd).toISOString()}; approve its renewal request, or run [1m${cmd('init --request')}[0m for owner approval.`
      : `warning: Courier grant expires ${new Date(expiry).toISOString()}; renew with [1m${cmd('init')}[0m and owner approval.`);
  }
  const node = new TinyCloudNode(nodeOpts(profile.host));
  const sessionData = {
    delegationHeader: grant.delegationHeader,
    delegationCid: grant.delegationCid,
    spaceId: grant.spaceId,
    jwk: key.jwk,
    verificationMethod: grant.verificationMethod,
    address: grant.address,
    chainId: grant.chainId,
    siwe: grant.siwe,
    signature: grant.signature,
    expiresAt: grant.expiresAt,
    tinycloudHosts: [profile.host],
  };
  if (grant.renewal) {
    await verifyOwnerRenewal(grant, grant.ownerDid, grant.renewal);
    // Restore through the lease whenever the node has renewed the grant, so delegations to peers can reach past its
    // signed end before they lapse. Until the node's first renewal there is nothing to restore through, and the grant
    // holds to its signed end. A revoked grant or a stopped lease is refused, never restored without the lease.
    try {
      await node.restoreSessionWithRenewal(sessionData, grant.renewal.receipt.leaseAuthorization);
    } catch (error) {
      if (Date.now() >= expiry || error instanceof RenewalAuthorityInactiveError || error instanceof RenewalLeaseExpiredError) throw error;
      await node.restoreSession(sessionData);
    }
    assertOwnerRenewalIdentity(grant.renewal, await node.renewalNodeIdentity());
  } else {
    await node.restoreSession(sessionData);
  }
  if (node.credentialHolderDid !== profile.courierDid) {
    throw new CourierError('bad-grant', `Grant holder ${node.credentialHolderDid} does not match courier key ${profile.courierDid}.`);
  }
  const times = siweTimes(grant.siwe);
  // SDK renewal restore proved present liveness; retain the original signed scope and duration ceiling.
  assertAgentGrant(node.getVerifiedSessionCapabilities(), times, grant.renewal && times.expiresAt ? Math.min(Date.now(), times.expiresAt.getTime() - 1) : Date.now());
  const restored = node.restorableSession;
  const owner = restored ? `did:pkh:eip155:${restored.chainId}:${restored.address}` : '';
  if (profile.ownerDid?.toLowerCase() !== owner.toLowerCase() || profile.spaceId?.toLowerCase() !== restored?.spaceId.toLowerCase()) {
    throw new CourierError('bad-grant', 'Profile owner or space does not match the verified Courier grant.');
  }
  return node;
}

/** Match the host response, never the SDK's human-readable error message. */
function isRevokedInboundActivation(error: unknown): error is RuntimeDelegationRejectedError {
  if (!(error instanceof RuntimeDelegationRejectedError)) return false;
  const response = error.cause;
  if (!response || typeof response !== 'object' || !('status' in response) || !('error' in response) || typeof response.error !== 'string') return false;
  if (response.status === 403) return response.error === 'policy-session-root-status-invalid';
  if (response.status !== 401) return false;
  try {
    const body: unknown = JSON.parse(response.error);
    return !!body && typeof body === 'object' && 'code' in body && typeof body.code === 'string'
      && ['delegation_revoked', 'parent_revoked', 'ancestor_revoked'].includes(body.code);
  } catch {
    return false;
  }
}

export async function currentInbound(node: TinyCloudNode, profile: Profile, peer: StoredPeer): Promise<ValidatedRuntimeDelegation> {
  if (!peer.inbound) {
    throw new CourierError('not-paired', `No delegation from ${peer.handle} yet (status ${peer.status}). Finish pairing first.`);
  }
  if (!peer.theirHandleForMe) {
    throw new CourierError('not-paired', `Peer ${peer.handle} is missing its mailbox handle; finish pairing first.`);
  }
  if (peer.interim?.latchedAt || peer.interim?.inboundRefusedAt) throw new CourierError('peer-revoked', `Sharing with ${peer.handle} was revoked. A new pairing is required.`);
  assertInboundLive(peer);
  const readers = readersOf(node);
  const known = readers.get(peer.handle);
  if (known?.cid !== peer.inbound.cid) {
    const delegation: PortableDelegation = deserializeDelegation(peer.inbound.delegation);
    // A peer whose earlier grant is installed on the main node gets a reader of its own for the new one.
    const reader = known ? await courierNode(profile) : node;
    let activated: ValidatedRuntimeDelegation;
    try {
      activated = await activateValidatedRuntimeDelegation(reader, delegation, { host: profile.host });
    } catch (error) {
      if (!isRevokedInboundActivation(error)) throw error;
      throw new CourierError('AUTH_FORBIDDEN', error.message, {
        // The node's own revocation code: a confirmed revocation, which `recordAuthorityRefusal` may latch.
        cause: { cause: error, meta: { invocationProofCid: delegation.cid, inboundRevoked: true } },
      });
    }
    assertPeerDelegation(activated, {
      issuer: peer.courierDid,
      audience: profile.courierDid,
      spaceId: peer.spaceId,
      mailbox: peer.theirHandleForMe,
      sessionId: peer.sessionId,
    });
    if (activated.cid !== peer.inbound.cid) {
      throw new CourierError('bad-delegation', `Peer delegation CID does not match the stored CID for ${peer.handle}.`);
    }
    readers.set(peer.handle, { cid: activated.cid, reader, activated });
  }
  const current = readers.get(peer.handle)!.activated;
  assertInboundLive(peer, current.expiry);
  return current;
}

/** The node holding only this peer's current grant (after `currentInbound`). */
function peerReader(node: TinyCloudNode, peer: StoredPeer): TinyCloudNode {
  return readersOf(node).get(peer.handle)!.reader;
}

/** `renew: false` skips reading the peer's renewal marker; the watcher reads it on its renewal schedule instead. */
export async function peerKv(node: TinyCloudNode, profile: Profile, peer: StoredPeer, options: { renew?: boolean; onRenewed?: (peer: StoredPeer) => void } = {}) {
  const original = renewalBinding(profile, peer);
  const current = await currentInbound(node, profile, peer);
  const kv = peerReader(node, peer).kvForSpace(peer.spaceId);
  // Awaiting-C still needs the explicit pairing acknowledgement, not a renewal.
  if (peer.status !== 'paired' || options.renew === false) return kv;
  const update = await getJson<{ delegation?: string; peerDelegationDays?: unknown }>(kv, k.peerDelegation(peer.theirHandleForMe!, peer.sessionId));
  assertInboundLive(peer, current.expiry);
  if (!update?.value.delegation) return kv;
  const delegation = deserializeDelegation(update.value.delegation);
  if (delegation.cid === peer.inbound!.cid || delegation.expiry.getTime() <= Math.max(current.expiry.getTime(), Date.parse(peer.inbound!.expiresAt))) return kv;
  if (delegation.spaceId !== peer.spaceId || delegation.ownerAddress.toLowerCase() !== peer.ownerDid.split(':').at(-1)?.toLowerCase()) {
    throw new CourierError('bad-delegation', 'Peer renewal owner or space does not match the pairing.');
  }
  // The successor goes on a fresh reader: installed next to the current grant it would never be used.
  const reader = await courierNode(profile);
  const renewed = await activateValidatedRuntimeDelegation(reader, delegation, {
    host: profile.host,
    // Preserve signed caveats as well as the mailbox/session abilities.
    authorize: permissions => canonicalJson(permissions.map(entry => canonicalJson(entry)).sort()) === canonicalJson(current.effectivePermissions.map(entry => canonicalJson(entry)).sort()),
  });
  assertPeerDelegation(renewed, {
    issuer: peer.courierDid, audience: profile.courierDid, spaceId: peer.spaceId,
    mailbox: peer.theirHandleForMe!, sessionId: peer.sessionId,
  });
  assertInboundLive(peer, current.expiry);
  await withProfileTransaction(async (disk, save) => {
    if (renewalBinding(disk, disk.peers[peer.handle]) !== original || bareDid(loadKey().did) !== disk.courierDid) {
      throw new CourierError('peer-changed', 'The pairing changed while Courier was renewing. Run the command again.');
    }
    const stored = disk.peers[peer.handle];
    assertInboundLive(stored, current.expiry);
    assertInboundLive(stored, renewed.expiry);
    const inbound = { delegation: serializeDelegation(renewed.delegation), cid: renewed.cid, expiresAt: renewed.expiry.toISOString() };
    stored.inbound = inbound;
    // The marker says how long a grant the peer accepts (Courier 0.11+), so an older pairing can move to the full period.
    Object.assign(stored, peerDaysOf(update.value));
    save();
    peer.inbound = inbound;
    if (profile.peers[peer.handle]) profile.peers[peer.handle].inbound = inbound;
  });
  readersOf(node).set(peer.handle, { cid: renewed.cid, reader, activated: renewed });
  options.onRenewed?.(peer);
  return reader.kvForSpace(peer.spaceId);
}


/** Ignore outbound issuance, display labels and local aliases; compare identity, both mailbox handles and the original grant. */
export function renewalBinding(profile: Profile, peer: StoredPeer | undefined): string {
  return canonicalJson({
    host: profile.host, courierDid: profile.courierDid, ownerDid: profile.ownerDid,
    spaceId: profile.spaceId, selfHandle: profile.selfHandle, status: profile.status,
    peer: peer ? { ...peer, outbound: undefined, label: undefined, alias: undefined, peerDelegationDays: undefined, interim: peer.interim?.latchedAt || peer.interim?.inboundRefusedAt || peer.interim?.ownerRevoked
      ? { latchedAt: peer.interim.latchedAt, inboundRefusedAt: peer.interim.inboundRefusedAt, ownerRevoked: peer.interim.ownerRevoked, ownerRevokedCid: peer.interim.ownerRevokedCid } : undefined } : undefined,
  });
}

export function assertInboundLive(peer: StoredPeer, signedExpiry?: Date): void {
  const expiry = Date.parse(peer.inbound?.expiresAt ?? '');
  if (!Number.isFinite(expiry) || expiry <= Date.now() || (signedExpiry && signedExpiry.getTime() <= Date.now())) {
    throw new CourierError('peer-expired', `Access from ${peer.handle} has expired. A new pairing is required.`);
  }
}

let wasm: NodeWasmBindings | undefined;

/**
 * Hook subscriptions on a peer's mailbox. The courier node cannot `useDelegation` (its holder is the owner's
 * did:pkh), and a hook ticket minted from the node's own session is refused for a peer's space (401), so the
 * stream runs on a `DelegatedAccess` whose session is the peer delegation, signed by the courier key (spec §8).
 */
export async function peerHooks(node: TinyCloudNode, profile: Profile, peer: StoredPeer, onRenewed?: (peer: StoredPeer) => void): Promise<IHooksService> {
  await peerKv(node, profile, peer, onRenewed ? { onRenewed } : undefined); // validates the delegation against the pairing record
  const delegation = deserializeDelegation(peer.inbound!.delegation);
  const key = loadKey();
  wasm ??= new NodeWasmBindings();
  const session: TinyCloudSession = {
    address: delegation.ownerAddress,
    chainId: delegation.chainId,
    sessionKey: JSON.stringify(key.jwk),
    spaceId: delegation.spaceId,
    delegationCid: delegation.cid,
    delegationHeader: delegation.delegationHeader,
    verificationMethod: node.sessionDid,
    jwk: key.jwk as never,
    siwe: '',
    signature: '',
  };
  return new DelegatedAccess(session, delegation, profile.host, wasm.invoke, wasm.invokeAny).hooks;
}
