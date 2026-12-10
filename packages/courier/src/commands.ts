import { adviceFor, deriveState, heldApproval, recoverInterrupted, rotateKey } from './state.js';
import { createRuntimeNode, maintainPeerSet } from './interim-runtime.js';
import { interimLocalState, maintainOutbound, peerLimitNote } from './interim-renewal.js';
import { recentNotices } from './notify.js';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { ulid } from 'ulid';
import { NodeWasmBindings, publicJwk, type TinyCloudNode } from '@tinycloud/node-sdk';
import type { PortableDelegation } from '@tinycloud/node-sdk';
import { cmd, tcCmd } from './program.js';
import { initRequestNextLine } from './next-line.js';
import { CourierError, CourierPending, errInfo } from './errors.js';
import { AGENT_GRANT, AGENT_GRANT_EXPIRY, COURIER_SPACE, DEFAULT_HOST, EXT, k } from './keys.js';
import {
  loadProfile, saveProfile, withProfileTransaction, assertNotPaired, getPeer, profileDir, profileExists, loadKey, saveKey, peerHandleFor,
  peerDisplayName, PEER_ALIAS,
  type AgentKey, type Profile, type ProfileSave, type StoredPeer,
} from './profile.js';
import { finishPendingInvitations } from './invitation.js';
import { sameTinyCloudNode } from '@tinycloud/sdk-core';
import { revokePeer } from './revoke.js';
import { courierNode, peerKv, currentInbound, assertInboundLive, renewalBinding } from './node.js';
import { REVOKE_URL } from './grant-refusal.js';
import { courierGrantRequest, grantFromInput, installRefusing, isShortCode, noSpaceError, pendingSpaceError, receiveGrant, resumeAwaitingGrant, resumeGrant } from './grant.js';
import { assertWaitKeepsSaved, completeApproval, DEFAULT_WAIT_MS, MAX_WAIT_MS, renewalLeaseFor, requestApproval, waitApproval } from './grant-request.js';
import { approvalPhase, assertPendingReadable, clearPending, holdsApproval, loadPending, readApprovalEntry, stageOf } from './approval-phase.js';
import {
  artifactA, artifactWithDelegation, parseArtifact, peerDaysOf, peerRecordBody, validateArtifactIdentity,
} from './pairing.js';
import { assertPairCompletion, inboundGrant, issuePairDelegation, pairChallenge, pendingFromA, recordOutbound, signPairCompletion, verifyPairDelegation } from './pairing-flow.js';
import {
  authRequiredTask, buildTask, COUNTERPARTY_NOTICE, isRecord, messageView, oneLine, safeText,
  parseTaskState, taskView,
  type CourierMessage, type CourierTask, type Intent, type TaskState, INTENTS,
} from './a2a.js';
import { assertTaskFitsLimit, readTaskArtifact, type TaskArtifact } from './artifact.js';
import { collectMessages, validateMessageSelection, renderMessageOutcomes, type MessageReadOutcome } from './message-read.js';
import { clearLocalCaches, collectThread, diskOwnerSpaceIndex, diskThreadCache, partialReadText, peerReadWarning, recordOwnerSpaceWrite, type ThreadEntry } from './thread.js';
import { commitReceipts, collectInbound, renderInboxText, writeOut } from './inbox.js';
import { getJson, listAll, putCreate, putMatch, del } from './store.js';
import { DEFAULT_ORDERS } from './orders.js';
import { requestFields, requestIds, requestShapeProblem, requestText } from './request.js';
import { requestHash } from './canonical.js';
import { targetHelp } from './guard/target.js';
import type { ParsedArgs } from './args.js';
import { requireFlag, oneOf } from './args.js';
import { bareDid, durationMs, AGENT_GRANT_MAX_MS } from './authority.js';
import { publishMessage, type SendInput } from './send.js';

interface Ctx {
  profile: Profile;
  node: TinyCloudNode;
}

/**
 * The profile and its node. `automatic` (send, inbox, read, task): first finish invitations this machine has pending (local records only;
 * no request when there are none, and a failure never fails the command), then the peer-set housekeeping. `target` may be a local alias.
 */
async function ctx(automatic = false, target?: string, collect = false): Promise<Ctx> {
  const profile = loadProfile();
  const node = automatic ? await createRuntimeNode() : await courierNode(profile);
  if (automatic) {
    await finishPendingInvitations(node);
    await maintainPeerSet(node, peerHandleFor(loadProfile(), target), collect);
  }
  return { profile: automatic ? loadProfile() : profile, node };
}

function newAgentKey(): AgentKey {
  const manager = new NodeWasmBindings().createSessionManager();
  const id = manager.createSessionKey('courier');
  const jwk = manager.jwk(id);
  if (!jwk) throw new CourierError('key-generation', 'SDK failed to generate the Courier agent key.');
  return { v: 1, jwk: JSON.parse(jwk) as Record<string, unknown>, did: manager.getDID(id), createdAt: new Date().toISOString() };
}

function printJson(v: unknown) {
  process.stdout.write(JSON.stringify(v, null, 2) + '\n');
}


function fail(code: string, message: string): never {
  throw new CourierError(code, message);
}

// ---------- init ----------

/** A value flag's value, or undefined when absent. parseArgs records a value-less flag as 'true'. */
function initValue(args: ParsedArgs, name: string): string | undefined {
  if (!args.has(name)) return undefined;
  const value = args.get(name)!;
  if (value === 'true' || value === '') fail('usage', `--${name} needs a value.`);
  return value;
}

function initUrl(args: ParsedArgs, name: string): string | undefined {
  if (!args.has(name)) return undefined;
  const value = args.get(name)!;
  let url: URL | undefined;
  try { url = new URL(value); } catch { /* reported below */ }
  if (!url || (url.protocol !== 'https:' && url.protocol !== 'http:')) fail('usage', `--${name} needs a URL.`);
  return value;
}

export async function cmdInit(args: ParsedArgs) {
  if (args.has('key') || args.has('key-file') || args.has('force')) {
    fail('usage', `Owner private-key flags are not supported. Use \`${cmd('init --request')}\` and approve the restricted grant in OpenKey.`);
  }
  const hostFlag = initUrl(args, 'host');
  const openkeyHostFlag = initUrl(args, 'openkey-host');
  const apiHostFlag = initUrl(args, 'openkey-api-host');
  const labelFlag = initValue(args, 'label');
  const handleFlag = initValue(args, 'handle');
  const expiry = args.get('expiry') ?? AGENT_GRANT_EXPIRY;
  const expiryMs = durationMs(expiry);
  if (!expiryMs || expiryMs > AGENT_GRANT_MAX_MS) fail('usage', `--expiry must be a duration such as 7d, at most ${AGENT_GRANT_EXPIRY}.`);
  // A renewal lease travels only in the signed approval request (--request, --wait): a pasted code or grant file cannot carry one.
  const renewFlag = initValue(args, 'renew');
  if (renewFlag !== undefined && !args.has('request') && !args.has('wait') && !args.has('resume')) {
    fail('usage', '--renew needs --request or --wait: only the approval link can ask the owner for a renewal.');
  }
  // A plain `--wait` without --expiry checks --renew against the saved request's lifetime instead (assertWaitKeepsSaved).
  if (!args.has('wait') || args.has('rotate-key') || args.get('expiry') !== undefined) renewalLeaseFor(renewFlag, Math.floor(expiryMs / 1000));
  if (args.has('resume') && (args.has('request') || args.has('grant-file') || args.has('paste') || args.has('rotate-key'))) {
    fail('usage', `\`${cmd('init --resume')}\` cannot be combined with --request, --grant-file, --paste or --rotate-key.`);
  }
  const timeoutFlag = initValue(args, 'timeout');
  if (args.has('wait') && (args.has('request') || args.has('grant-file') || args.has('paste') || args.has('resume'))) {
    fail('usage', `\`${cmd('init --wait')}\` cannot be combined with --request, --grant-file, --paste or --resume.`);
  }
  if (timeoutFlag !== undefined && !args.has('wait')) fail('usage', `--timeout needs --wait.`);
  const waitMs = timeoutFlag === undefined ? DEFAULT_WAIT_MS : durationMs(timeoutFlag);
  if (!waitMs || waitMs > MAX_WAIT_MS) fail('usage', `--timeout must be a duration such as 60s or 5m, at most 9m.`);
  const grantFile = args.has('grant-file')
    ? requireFlag(args, 'grant-file', `Usage: ${cmd('init [--request | --grant-file <file|->]')}`)
    : undefined;
  // Read the grant before touching the profile, so a bad path or empty stdin cannot cost the key.
  // --request returns before the grant is used, so never block on stdin for it.
  const grantRaw = grantFile === undefined || args.has('request')
    ? undefined
    : grantFile === '-' ? fs.readFileSync(0, 'utf8') : fs.readFileSync(grantFile, 'utf8');
  // Explicit recovery before any mode acts: finish an interrupted rotation, remove stray key-bearing temp files; then derive once.
  recoverInterrupted();
  const state = deriveState();
  for (const note of state.notes) console.error(`warning: ${note}`);
  // A profile.json that exists and cannot be read is never treated as absent: `loadProfile` refuses with its own message (an unreadable
  // profile is replaced only by an explicit `--rotate-key`).
  if (state.action === 'fix-profile' && !args.has('rotate-key')) { loadProfile(); fail('bad-profile', adviceFor(state)); }
  // A saved approval without its profile or key is left as it is; `--rotate-key` starts over with a new key.
  if (state.action === 'refuse' && !args.has('rotate-key')) fail('approval-orphaned', adviceFor(state));
  // A grant.json that is not owner-only is a saved grant that cannot be used yet: it is neither replaced nor counted as missing. A rotation
  // discards the grant by design, so it goes on.
  if (state.grantMode && !args.has('rotate-key')) {
    const file = path.join(profileDir(), 'grant.json');
    fail('profile-permissions', `${file} must be owner-only (mode 0600); found mode ${state.grantMode}. It holds a saved grant, so nothing was changed. Run \`chmod 600 ${file}\`, then run the command again.`);
  }
  const HELD_APPROVAL_KEPT = `The saved approval request holds an approval from the owner and was kept: run \`${cmd('init --wait')}\` to collect or acknowledge it.`;
  if (args.has('resume')) {
    if (!profileExists()) fail('no-grant', `No Courier profile to resume. Run \`${cmd('init')}\` and approve a grant first.`);
    const profile = loadProfile();
    // An approval the owner gave, with no grant saved to install first, is collected by `--wait`, never discarded or shadowed by a cleanup.
    if (state.action === 'wait' && heldApproval(state.inputs.approval) && profile.status !== 'ready') {
      console.error(`${adviceFor(state)} Continuing as \`${cmd('init --wait')}\`.`);
      await collectApproval(profile, loadKey(), { expiry: args.get('expiry'), renew: renewFlag, openkeyApiHost: apiHostFlag, waitMs });
      return;
    }
    if (profile.status === 'awaiting-grant' && await resumeAwaitingGrant(profile)) {
      dropOpenRequest();
      if (heldApproval(state.inputs.approval)) console.error(HELD_APPROVAL_KEPT);
      await finishInit(profile, profile.host);
      return;
    }
    if (profile.status !== 'awaiting-space') fail('usage', `\`${cmd('init --resume')}\` requires a profile in awaiting-space state.`);
    await resumeGrant(profile, loadKey());
    dropOpenRequest();
    if (heldApproval(state.inputs.approval)) console.error(HELD_APPROVAL_KEPT);
    await finishInit(profile, profile.host);
    return;
  }

  const rotate = args.has('rotate-key');
  // A writer must learn that the saved approval is unreadable BEFORE the key, grant or profile is changed.
  // Also for a plain `--rotate-key`: an approval that cannot be read may be bound to the old key, and a rotation would leave it there.
  if (args.has('request') || args.has('wait') || rotate) assertPendingReadable();
  const prior = profileExists() && !rotate ? loadProfile() : undefined;
  // A renewal is asked for with `--request`; `--wait` only collects. The derived state says when `--wait` goes on.
  if (args.has('wait') && !rotate && !state.wait) fail('usage', adviceFor(state));
  const key = prior ? loadKey() : newAgentKey();
  const host = hostFlag ?? prior?.host ?? process.env.COURIER_HOST ?? DEFAULT_HOST;
  const openkeyHost = openkeyHostFlag ?? prior?.openkeyHost ?? process.env.COURIER_OPENKEY_HOST ?? 'https://openkey.so';
  const profile: Profile = prior ?? {
    version: 3,
    host,
    openkeyHost,
    label: labelFlag ?? `courier · ${os.hostname()}`,
    ...(handleFlag ? { selfHandle: handleFlag } : {}),
    courierDid: bareDid(key.did),
    status: 'awaiting-grant',
    peers: {},
  };
  profile.host = host;
  profile.openkeyHost = openkeyHost;
  profile.label = labelFlag ?? profile.label;
  if (handleFlag) profile.selfHandle = handleFlag;
  profile.courierDid = bareDid(key.did);
  // `--wait` never replaces a saved request, nor installs an approval against other hosts: refused before this run's flags are saved.
  if (args.has('wait') && !rotate) assertWaitKeepsSaved(profile, key, args.get('expiry'), { openkeyApiHost: apiHostFlag, renew: renewFlag });
  if (rotate) {
    profile.peers = {};
    profile.ownerDid = undefined;
    profile.spaceId = undefined;
    profile.grantExpiresAt = undefined;
    profile.status = 'awaiting-grant';
    // One journaled step: key, profile, grant and a discarded approval change together, and an interruption is finished by the next init.
    await rotateKey(key, profile);
  } else {
    saveKey(key);
    saveProfile(profile);
  }
  const request = courierGrantRequest(profile, key, expiry, { openkeyApiHost: apiHostFlag });
  if (rotate) console.error('Agent key rotated. Existing peer pairings must be re-established; the old grant remains valid until expiry.');

  if (args.has('request')) {
    const pending = await requestApproval(profile, key, args.get('expiry'), { openkeyApiHost: apiHostFlag, renew: renewFlag });
    console.error(`Send the owner this link to approve (it expires ${pending.requestExpiresAt}). Copy it exactly, never retype it:\n${pending.approvalUrl}\nThen run \`${cmd('init --wait --timeout 60s')}\` to collect the approval. --wait uses the saved request, so do not repeat --expiry or --renew.`);
    console.error(initRequestNextLine());
    // A resumed request keeps the lifetime it was made with.
    const lifetime = pending.request.grantLifetimeSeconds * 1000 === expiryMs ? expiry : `${pending.request.grantLifetimeSeconds}s`;
    printJson({ did: key.did, courierDid: profile.courierDid, publicJwk: publicJwk(key.jwk), host, space: COURIER_SPACE, permissions: AGENT_GRANT, expiry: lifetime, openkeyUrl: pending.approvalUrl });
    return;
  }

  if (args.has('wait')) {
    await collectApproval(profile, key, { expiry: args.get('expiry'), renew: renewFlag, openkeyApiHost: apiHostFlag, waitMs });
    return;
  }

  let payload;
  if (grantRaw !== undefined) {
    payload = await grantFromInput(grantRaw, key, { apiHost: request.openkeyApiHost });
  } else {
    payload = await receiveGrant(request, { paste: args.has('paste') });
  }
  try {
    await installRefusing(profile, key, payload, { viaCode: grantRaw !== undefined && isShortCode(grantRaw) });
  } catch (error) {
    // `no-space` means the grant IS saved (awaiting the space); any other error installed nothing and leaves an open short-link request alone.
    if (error instanceof CourierError && error.code === 'no-space') clearPendingQuietly();
    throw error;
  }
  // An open short-link request would otherwise be collected later, on top of this grant.
  clearPendingQuietly();
  await finishInit(profile, host);
}

/**
 * A grant was installed from another source (legacy import): the saved short-link request would be collected later, on top of it,
 * so it is removed. Says so when it held an approval the owner gave (that approval is lost). Never fails the command.
 */
function clearPendingQuietly(): void {
  try {
    const phase = approvalPhase(readApprovalEntry());
    if (phase.phase === 'held' && phase.stage === 'committed') {
      console.error('This grant replaces a saved short-link approval that was already installed: its acknowledgement to OpenKey is never sent (harmless; OpenKey discards the result).');
    } else if (phase.phase === 'held') {
      console.error('This grant replaces the saved short-link approval: discarded a saved approval that was not installed.');
    } else if (phase.phase === 'unreadable' || phase.phase === 'corrupt') {
      console.error('This grant replaces the saved short-link request: discarded an unreadable saved approval request (it may have held an approval that was not installed).');
    }
    clearPending();
  } catch (error) {
    console.error(`warning: could not remove the saved approval request (${(error as Error).message}).`);
  }
}

/**
 * `init --resume` installed a grant: an open short-link request that holds nothing would be collected later, on top of it. One with a
 * result reference, the encrypted result or a commit stays, so the next `init --wait` can install it or send its acknowledgement.
 */
function dropOpenRequest(): void {
  // Only a request that holds nothing: one with a result reference, the encrypted result or a committed grant is kept for `--wait`.
  const saved = loadPending();
  if (saved && !holdsApproval(saved)) clearPendingQuietly();
}

interface ApprovalWait { expiry?: string; renew?: string; openkeyApiHost?: string; waitMs: number }

/** `init --wait`: create or resume the approval request, wait for the owner, install the result and acknowledge it. `--resume` hands off here while an approval is saved. */
async function collectApproval(profile: Profile, key: AgentKey, options: ApprovalWait): Promise<void> {
  const active = await awaitApproval(profile, key, options, `\`${cmd('init --wait')}\``);
  await finishInit(active, active.host);
}

/**
 * Wait (up to `waitMs`) for the owner to approve the saved or a new request; returns the ready profile. A wait that ends first is
 * `CourierPending` (exit 8). `again` names the command that resumes the same request.
 */
async function awaitApproval(profile: Profile, key: AgentKey, options: ApprovalWait, again: string): Promise<Profile> {
  const deadline = Date.now() + options.waitMs;
  const { pending, resumed } = await waitApproval(profile, key, options.expiry, { openkeyApiHost: options.openkeyApiHost, renew: options.renew });
  if (stageOf(pending) !== 'committed') {
    console.error(`${resumed ? 'Resuming the saved approval request.' : 'Created an approval request.'} Owner: approve it in OpenKey (copy the link exactly, never retype it):\n${pending.approvalUrl}\nWaiting for approval (up to ${Math.round(options.waitMs / 1000)} s). Run ${again} again after an interruption; no new approval is needed.`);
  }
  if (await completeApproval(profile, key, pending, { deadline }) === 'deadline') {
    throw new CourierPending({ step: 1, of: 1, approvalUrl: pending.approvalUrl, expiresAt: pending.requestExpiresAt }, !resumed);
  }
  const active = loadProfile();
  if (active.status !== 'ready') throw active.spacePending ? pendingSpaceError(active) : noSpaceError(active);
  return active;
}

async function finishInit(profile: Profile, host: string): Promise<void> {
  await restorePeers();
  printJson({ ok: true, profileDir: profileDir(), ownerDid: profile.ownerDid, courierDid: profile.courierDid, spaceId: profile.spaceId, host, grantExpiresAt: profile.grantExpiresAt });
}

/** After a grant is installed: renew every pairing whose grant is live, and re-issue one that lapsed unless the node shows it was revoked. */
async function restorePeers(): Promise<void> {
  const active = await ctx();
  for (const peer of Object.values(active.profile.peers)) {
    if (peer.status !== 'paired') continue;
    const local = interimLocalState(peer);
    if (local === 'live') await renewOutbound(active, peer, true);
    else if (local === 'lapsed') {
      // A pairing whose grant lapsed while approval was missing is re-issued now, unless the node shows it was revoked.
      try { await renewOutbound(active, peer, true); } catch (error) {
        console.error(`Courier couldn't restore access for ${oneLine(peer.handle)} (${oneLine(String(errInfo(error).code ?? 'error'), 40)}). Run \`${cmd(`pair renew ${oneLine(peer.handle)}`)}\` to try again.`);
      }
    }
  }
}

// ---------- setup from a join (TC-4539) ----------

/** The `init` settings `join` and `start --link` accept for setting up an agent that has none yet. */
export interface BootstrapOptions extends ApprovalWait {
  host?: string;
  openkeyHost?: string;
  label?: string;
  handle?: string;
}

/** Read and check the setup flags of `join` / `start --link`, before anything is fetched or written. `--timeout` bounds the owner approval only. */
export function bootstrapOptions(args: ParsedArgs): BootstrapOptions {
  const host = initUrl(args, 'host');
  const openkeyHost = initUrl(args, 'openkey-host');
  const openkeyApiHost = initUrl(args, 'openkey-api-host');
  const label = initValue(args, 'label');
  const handle = initValue(args, 'handle');
  const expiry = initValue(args, 'expiry');
  const renew = initValue(args, 'renew');
  if (expiry !== undefined) {
    const expiryMs = durationMs(expiry);
    if (!expiryMs || expiryMs > AGENT_GRANT_MAX_MS) fail('usage', `--expiry must be a duration such as 7d, at most ${AGENT_GRANT_EXPIRY}.`);
    renewalLeaseFor(renew, Math.floor(expiryMs / 1000));
  }
  const timeout = initValue(args, 'timeout');
  const waitMs = timeout === undefined ? DEFAULT_WAIT_MS : durationMs(timeout);
  if (!waitMs || waitMs > MAX_WAIT_MS) fail('usage', `--timeout must be a duration such as 60s or 5m, at most 9m.`);
  return { host, openkeyHost, openkeyApiHost, label, handle, expiry, renew, waitMs };
}

/** Setup flags may repeat what an existing profile already has (the same command run again), never change it. */
function assertSetupMatches(profile: Profile, options: BootstrapOptions): void {
  const changed = [
    options.host !== undefined && !sameTinyCloudNode(options.host, profile.host) ? '--host' : undefined,
    options.openkeyHost !== undefined && options.openkeyHost !== profile.openkeyHost ? '--openkey-host' : undefined,
    options.label !== undefined && options.label !== profile.label ? '--label' : undefined,
    options.handle !== undefined && options.handle !== profile.selfHandle ? '--handle' : undefined,
  ].filter(Boolean);
  if (changed.length) fail('usage', `This Courier profile is already set up with other settings (${changed.join(', ')}); nothing was changed. Drop ${changed.length > 1 ? 'those flags' : 'that flag'}, or change ${changed.length > 1 ? 'them' : 'it'} with \`${cmd('init')}\`.`);
}

/**
 * Read-only: whether this agent is ready, and the node and identity a join is checked against before anything is created. The node
 * is this machine's own choice (the profile's, else `--host`, `COURIER_HOST`, the default), never one an invitation names.
 */
export function bootstrapTarget(options: BootstrapOptions): { ready: boolean; host: string; courierDid?: string; ownerDid?: string } {
  if (!profileExists()) return { ready: false, host: options.host ?? process.env.COURIER_HOST ?? DEFAULT_HOST };
  const profile = loadProfile();
  assertSetupMatches(profile, options);
  return { ready: profile.status === 'ready', host: profile.host, courierDid: profile.courierDid, ownerDid: profile.ownerDid };
}

/**
 * Bring this agent to `ready`, composing the `init` state machine: finish an interrupted rotation, refuse every state `init` refuses,
 * install a saved grant (`init --resume`), or make or resume the one approval request and wait for it (`init --wait`). Re-running the
 * same command resumes the saved request: never a second link or approval. A wait that ends first is exit 8 (`CourierPending`).
 */
export async function ensureCourierReady(options: BootstrapOptions): Promise<void> {
  recoverInterrupted();
  const state = deriveState();
  for (const note of state.notes) console.error(`warning: ${note}`);
  if (state.action === 'fix-profile') { loadProfile(); fail('bad-profile', adviceFor(state)); }
  if (state.action === 'refuse') fail('approval-orphaned', adviceFor(state));
  if (state.grantMode) {
    const file = path.join(profileDir(), 'grant.json');
    fail('profile-permissions', `${file} must be owner-only (mode 0600); found mode ${state.grantMode}. It holds a saved grant, so nothing was changed. Run \`chmod 600 ${file}\`, then run the command again.`);
  }
  if (state.action === 'rotate-key') fail('key-missing', adviceFor(state));
  const prior = profileExists() ? loadProfile() : undefined;
  if (prior) assertSetupMatches(prior, options);
  if (prior?.status === 'ready') return;
  assertPendingReadable();
  if (state.action === 'fix-approval') fail('approval-unreadable', adviceFor(state));
  const again = 'this same command';
  if (prior && state.action === 'resume') {
    // A grant saved and not installed is installed first, as `init --resume` does; a held approval beside it stays for later.
    if (prior.status === 'awaiting-grant' && await resumeAwaitingGrant(prior)) dropOpenRequest();
    else if (prior.status === 'awaiting-space') { await resumeGrant(prior, loadKey()); dropOpenRequest(); }
    if (loadProfile().status === 'ready') { await restoreAnyPeers(); return; }
  }
  if (!state.wait) fail('setup-required', adviceFor(state));
  const key = prior ? loadKey() : newAgentKey();
  const profile: Profile = prior ?? {
    version: 3,
    host: options.host ?? process.env.COURIER_HOST ?? DEFAULT_HOST,
    openkeyHost: options.openkeyHost ?? process.env.COURIER_OPENKEY_HOST ?? 'https://openkey.so',
    label: options.label ?? `courier · ${os.hostname()}`,
    ...(options.handle ? { selfHandle: options.handle } : {}),
    courierDid: bareDid(key.did),
    status: 'awaiting-grant',
    peers: {},
  };
  // Refused before anything is saved, exactly as `init --wait` refuses a request made with other settings.
  assertWaitKeepsSaved(profile, key, options.expiry, { openkeyApiHost: options.openkeyApiHost, renew: options.renew });
  if (!prior) {
    saveKey(key);
    saveProfile(profile);
    console.error(`Created a Courier agent key for ${profile.host}. The owner approves it once in OpenKey; then the invitation is joined.`);
  }
  await awaitApproval(profile, key, options, again);
  await restoreAnyPeers();
}

/** A new agent has no pairings to restore: no node round trip for it. */
async function restoreAnyPeers(): Promise<void> {
  if (Object.keys(loadProfile().peers).length) await restorePeers();
}

export function cmdManifest() {
  printJson({ space: COURIER_SPACE, expiry: AGENT_GRANT_EXPIRY, permissions: AGENT_GRANT });
}


// ---------- pair ----------

export async function cmdPair(args: ParsedArgs) {
  const sub = args.positional[0];
  if (sub === 'start') return pairStart(args);
  if (sub === 'accept') return pairAccept(args);
  if (sub === 'renew') return pairRenew(args);
  fail('usage', `For private links, use \`${cmd('invite --help')}\` or \`${cmd('join --help')}\`. For advanced manual pairing, see \`${cmd('pair --help')}\`.`);
}

async function pairStart(args: ParsedArgs) {
  const { profile } = await ctx();
  const peerHandle = args.positional[1] ?? fail('usage', `Usage: ${cmd('pair start <peer> [--call-me <handle>]')}`);
  const callMe = args.get('call-me') ?? profile.selfHandle ?? peerHandle;
  if (profile.peers[peerHandle]?.status === 'paired') fail('usage', `Already paired with ${peerHandle}.`);
  profile.peers[peerHandle] = {
    handle: peerHandle,
    ownerDid: '',
    courierDid: '',
    spaceId: '',
    outbound: [],
    theirHandleForMe: peerHandle,
    status: 'pending-A',
    pairedAt: new Date().toISOString(),
  };
  saveProfile(profile);
  printJson(artifactA(profile, peerHandle, callMe));
}

function readArtifactArg(args: ParsedArgs): string {
  if (args.has('stdin')) return fs.readFileSync(0, 'utf8');
  const file = args.get('file');
  if (file) return fs.readFileSync(file, 'utf8');
  const pos = args.positional.slice(1).join(' ');
  if (!pos) fail('usage', `Usage: ${cmd('pair accept <artifact-json> | --file f | --stdin')}`);
  if (!pos.startsWith('{') && fs.existsSync(pos)) return fs.readFileSync(pos, 'utf8');
  return pos;
}

async function pairAccept(args: ParsedArgs) {
  const { profile, node } = await ctx();
  const art = parseArtifact(readArtifactArg(args));
  validateArtifactIdentity(art);
  // A peer is a distinct AGENT key, not a distinct owner DID: two Courier agents of one owner
  // (a self-pairing like Sam↔Sam) pair normally. Only the exact same courier DID is self.
  if (art.from.courier === profile.courierDid) fail('bad-artifact', 'Refusing to pair with this agent identity.');

  if (art.step === 'A') {
    const handle = art.callMe;
    assertNotPaired(profile, handle); // before delegateTo: a refusal after it would leave a live delegation nothing records
    const peer = pendingFromA(art);
    const outbound = await issuePairDelegation(node, profile.spaceId!, peer);
    recordOutbound(peer, outbound);
    profile.peers[handle] = peer;
    saveAfterDelegation(profile, outbound);
    await writePeerRecord(node, peer);
    printJson(artifactWithDelegation('B', profile, outbound, handle, art.peer));
    return;
  }

  if (art.step === 'B') {
    const handle = args.get('as') ?? art.callMe;
    const peer = findPendingPeer(profile, handle);
    if (art.challenge !== undefined) pairChallenge(art.challenge);
    const candidate: StoredPeer = {
      ...peer,
      ownerDid: art.from.owner,
      courierDid: art.from.courier,
      label: art.from.label,
      spaceId: art.spaceId,
      theirHandleForMe: art.peer,
      ...peerDaysOf(art),
    };
    const incoming = await verifyPairDelegation(node, profile, candidate, art.delegation!);
    Object.assign(peer, candidate);
    peer.inbound = inboundGrant(incoming);
    const outgoing = await issuePairDelegation(node, profile.spaceId!, peer);
    recordOutbound(peer, outgoing);
    peer.status = 'paired';
    saveAfterDelegation(profile, outgoing);
    await writePeerRecord(node, peer);
    const completion = artifactWithDelegation('C', profile, outgoing, peer.handle, art.peer);
    if (art.challenge !== undefined) await signPairCompletion(art, completion, node);
    printJson(completion);
    return;
  }

  const peer = profile.peers[art.callMe] ?? findPeerByCourier(profile, art.from.courier);
  if (!peer) fail('unknown-peer', `No paired peer for "${art.callMe}".`);
  assertPairCompletion(peer, art);
  const binding = renewalBinding(profile, peer);
  // A paired peer whose grant to us lapsed (never revoked) installs a renewal artifact in place: the new grant is
  // verified exactly as at pairing, so no re-pairing is needed. A revoked or refused pairing still fails closed.
  if (peer.status === 'paired' && peer.inbound && !peer.interim?.latchedAt && !peer.interim?.inboundRefusedAt
    && !(Date.parse(peer.inbound.expiresAt) > Date.now())) {
    const incoming = inboundGrant(await verifyPairDelegation(node, profile, peer, art.delegation!));
    const lapsedAt = Date.parse(peer.inbound.expiresAt);
    if (!(Date.parse(incoming.expiresAt) > Math.max(Number.isFinite(lapsedAt) ? lapsedAt : 0, Date.now()))) {
      fail('stale-artifact', `Artifact C does not extend the expired inbound delegation for ${peer.handle}.`);
    }
    await withProfileTransaction(async (disk, save) => {
      const stored = disk.peers[peer.handle];
      if (renewalBinding(disk, stored) !== binding) fail('peer-changed', 'The pairing changed while Courier was renewing. Run the command again.');
      assertInboundLive({ ...stored, inbound: incoming });
      stored.inbound = incoming;
      Object.assign(stored, peerDaysOf(art));
      save();
    });
    printJson({ ok: true, paired: peer.handle, peerDid: peer.courierDid, peerSpace: peer.spaceId, delegationExpiresAt: incoming.expiresAt, restored: true });
    return;
  }
  const original = peer.status === 'paired' ? await currentInbound(node, profile, peer) : undefined;
  const incoming = inboundGrant(await verifyPairDelegation(node, profile, peer, art.delegation!, original));
  if (original) {
    assertInboundLive(peer, original.expiry);
    const currentExpiry = Math.max(Date.parse(peer.inbound?.expiresAt ?? ''), original.expiry.getTime());
    if (!Number.isFinite(currentExpiry) || Date.parse(incoming.expiresAt) <= currentExpiry) {
      fail('stale-artifact', `Artifact C does not extend the current inbound delegation for ${peer.handle}.`);
    }
  }
  if (original) {
    await withProfileTransaction(async (disk, save) => {
      const stored = disk.peers[peer.handle];
      if (renewalBinding(disk, stored) !== binding) fail('peer-changed', 'The pairing changed while Courier was renewing. Run the command again.');
      assertInboundLive(stored, original.expiry);
      assertInboundLive(stored, new Date(incoming.expiresAt));
      stored.inbound = incoming;
      Object.assign(stored, peerDaysOf(art));
      save();
    });
    printJson({ ok: true, paired: peer.handle, peerDid: peer.courierDid, peerSpace: peer.spaceId, delegationExpiresAt: incoming.expiresAt });
    return;
  }
  peer.inbound = incoming;
  peer.status = 'paired';
  Object.assign(peer, peerDaysOf(art));
  saveProfile(profile);
  await writePeerRecord(node, peer);
  printJson({ ok: true, paired: peer.handle, peerDid: peer.courierDid, peerSpace: peer.spaceId, delegationExpiresAt: peer.inbound.expiresAt });
}

/**
 * Saves after `delegateTo` made a delegation that is live from that moment. A save that refuses (the pairing completed, or the peer was
 * revoked, meanwhile) leaves a delegation no profile records: say so, with its CID and where the owner can revoke it, and never publish it.
 */
function saveAfterDelegation(profile: Profile, delegation: PortableDelegation): void {
  try {
    saveProfile(profile);
  } catch (error) {
    console.error(`warning: the delegation ${delegationCid(delegation)} created for this pairing is live and was not saved. Nothing was published. The owner can revoke it at ${REVOKE_URL}.`);
    throw error;
  }
}

async function pairRenew(args: ParsedArgs) {
  const active = await ctx();
  const requested = args.positional[1];
  if (args.has('renew-artifact') && !requested) {
    fail('usage', `Usage: ${cmd('pair renew <peer> --renew-artifact [--force]')}`);
  }
  const peers = requested ? [getPeer(active.profile, peerHandleFor(active.profile, requested)!)] : Object.values(active.profile.peers).filter((peer) => peer.status === 'paired');
  if (args.has('renew-artifact')) {
    const peer = peers[0]!;
    if (peer.status !== 'paired') fail('not-paired', `Cannot renew ${peer.handle}: pairing is not complete.`);
    if (!peer.theirHandleForMe) fail('not-paired', `Peer ${peer.handle} is missing its paired mailbox handle.`);
    const delegation = await renewOutbound(active, peer, args.has('force'), true);
    if (!delegation) fail('renew-throttled', `Access for ${oneLine(peer.handle)} was renewed in the last 24 hours. Use --force to renew it again now.`);
    noteLimit(peer);
    printJson(artifactWithDelegation('C', active.profile, delegation, peer.handle, peer.theirHandleForMe));
    return;
  }
  const renewed: string[] = [];
  for (const peer of peers) {
    if (peer.status !== 'paired') fail('not-paired', `Cannot renew ${peer.handle}: pairing is not complete.`);
    if (await renewOutbound(active, peer, args.has('force'))) { renewed.push(peer.handle); noteLimit(peer); }
    await installInbound(active, peer);
  }
  printJson({ ok: true, renewed });
}

function noteLimit(peer: StoredPeer): void {
  const note = peerLimitNote(peer);
  if (note) console.error(`Renewed access for ${oneLine(peer.handle)} (${note}).`);
}

async function renewOutbound(active: Ctx, peer: StoredPeer, force: boolean, artifact = false): Promise<PortableDelegation | undefined> {
  return withProfileTransaction(async (profile, save) => {
    const current = getPeer(profile, peer.handle);
    if (current.courierDid !== peer.courierDid || profile.courierDid !== active.profile.courierDid) {
      fail('profile-changed', 'Pairing changed while renewal was starting; run the command again.');
    }
    return issueOutbound({ profile, node: await courierNode(profile) }, current, force, save, artifact);
  });
}

async function issueOutbound(active: Ctx, peer: StoredPeer, force: boolean, save: ProfileSave, artifact: boolean): Promise<PortableDelegation | undefined> {
  const result = await maintainOutbound(active.node, active.profile, peer, save, { force, manual: true, extendOnly: artifact });
  if (result.reason === 'overlong') {
    fail('renew-throttled', `Access for ${oneLine(peer.handle)} already runs longer than the peer accepts${peerLimitNote(peer) ? ` (${peerLimitNote(peer)})` : ''}. A shorter grant is published automatically on the next renewal tick. Nothing was exported.`);
  }
  if (result.reason === 'no-extension') {
    const limit = peerLimitNote(peer);
    if (artifact && limit) fail('renew-throttled', `Access for ${oneLine(peer.handle)} already runs as long as the peer accepts (${limit}), so there is no longer renewal to hand over. Nothing was exported.`);
    if (artifact) fail('renew-throttled', `Courier can't extend this access under your current approval. Run \`${cmd('init --request')}\` to request a new one.`);
    console.error(`Courier couldn't extend access for ${oneLine(peer.handle)} yet. Their current access is unchanged.`);
    return undefined;
  }
  if (result.state === 'lapsed') fail('peer-expired', `Sharing with ${oneLine(peer.handle)} has expired and can't be restored here. A new pairing is required.`);
  if (result.state === 'revoked' || result.state === 'owner-revoked') fail('peer-revoked', `Sharing with ${oneLine(peer.handle)} was revoked. A new pairing is required.`);
  if (result.state === 'unavailable') fail('renewal-unavailable', `Courier couldn't safely renew access (${result.reason ?? 'unavailable'}), so your current access is unchanged. Try again later.`);
  return result.delegation;
}

async function installInbound(active: Ctx, peer: StoredPeer): Promise<void> {
  if (!peer.inbound || !peer.theirHandleForMe) return;
  if (!(Date.parse(peer.inbound.expiresAt) > Date.now())) {
    // Its grant to us lapsed, so its renewal marker can't be read with it: the peer hands over a renewal artifact instead.
    console.error(`${oneLine(peer.handle)}'s access to its messages for you has expired. Ask ${oneLine(peer.handle)} for a renewal artifact (\`pair renew ${oneLine(peer.theirHandleForMe)} --renew-artifact\` on its side), then run \`${cmd('pair accept --stdin')}\`.`);
    return;
  }
  await peerKv(active.node, active.profile, peer);
}

function findPendingPeer(profile: Profile, handle: string): StoredPeer {
  const p = profile.peers[handle];
  if (p && p.status === 'pending-A') return p;
  const pending = Object.values(profile.peers).filter((x) => x.status === 'pending-A');
  if (pending.length === 1) return pending[0];
  fail('unknown-peer', `No pending pairing started with \`${cmd('pair start')}\` (looked for "${handle}").`);
}

function findPeerByCourier(profile: Profile, courierDid: string): StoredPeer | undefined {
  return Object.values(profile.peers).find((x) => x.courierDid === courierDid);
}

function delegationCid(d: PortableDelegation): string {
  return String(d.cid ?? '');
}


async function writePeerRecord(node: TinyCloudNode, peer: StoredPeer) {
  // Best-effort publication of pairing state in-space (spec §4); the profile
  // remains authoritative for the CLI.
  const kv = node.kv;
  try {
    await putCreate(kv, k.peerRecord(peer.handle), peerRecordBody(peer));
  } catch (e) {
    const info = errInfo(e);
    if (info.code === 'conflict') {
      const cur = await getJson(kv, k.peerRecord(peer.handle));
      if (cur?.etag) await putMatch(kv, k.peerRecord(peer.handle), peerRecordBody(peer), cur.etag);
      else console.error(`warning: could not update me/peers/${peer.handle}.json`);
    } else {
      console.error(`warning: could not write me/peers/${peer.handle}.json: ${info.message}`);
    }
  }
}

// ---------- revoke ----------

export async function cmdRevoke(args: ParsedArgs) {
  const name = args.positional[0] ?? fail('usage', `Usage: ${cmd('revoke <peer>')}`);
  const handle = profileExists() ? peerHandleFor(loadProfile(), name)! : name;
  const shown = oneLine(handle);
  await withProfileTransaction(async (profile, save) => {
    const peer = profile.peers[handle] ?? fail('unknown-peer', `No pairing with ${shown}. If you already revoked it, there's nothing left to do.`);
    const node = await courierNode(profile);
    await revokePeer(node, profile, handle, () => {
      try { save(); }
      catch (error) {
        // A concurrent revoke completed this same removal; never restore its peer or mask a recreated pairing.
        if (!(error instanceof CourierError) || error.code !== 'peer-revoked' || loadProfile().peers[handle]) throw error;
      }
    });
    delete profile.peers[handle];
    save();
    clearLocalCaches();
    try { await del(node.kv, k.peerRecord(handle)); } catch { /* non-fatal */ }
    console.log(`Revoked ${shown} (${peer.courierDid}). Files you already shared with ${shown} stay available until each share expires or you revoke it (\`${tcCmd('share revoke <id>')}\`).`);
  });
}

// ---------- send ----------

/** Writes one outbound message (and thread meta for a new thread) to the peer's mirror. Shared by `courier send` and the outbox. */
export async function sendMessage(node: TinyCloudNode, profile: Profile, peerHandle: string, peer: StoredPeer, input: SendInput): Promise<CourierMessage> {
  // Mailbox keys follow the profile handle, as before the shared builder.
  return publishMessage(node.kv, { owner: profile.ownerDid!, agent: profile.courierDid, label: profile.label }, { ...peer, handle: peerHandle }, input, {
    peerKv: () => peerKv(node, profile, peer),
    onWrite: key => recordOwnerSpaceWrite(profile.courierDid, profile.spaceId, input.threadId, key),
  });
}

export async function cmdSend(args: ParsedArgs) {
  const { profile, node } = await ctx(true, args.positional[0], true);
  const peer = getPeer(profile, peerHandleFor(profile, args.positional[0]) ?? fail('usage', sendUsage()));
  // The handle, never an alias: it is the mailbox path the message is written to.
  const peerHandle = peer.handle;
  const which = oneOf(args, ['new', 'thread']);
  const threadId = which === 'new' ? ulid() : which === 'thread' ? requireFlag(args, 'thread', sendUsage()) : fail('usage', sendUsage());
  const subject = args.get('new');
  const intentRaw = args.get('intent') ?? 'request';
  if (!INTENTS.includes(intentRaw as Intent)) fail('usage', `--intent must be one of: ${INTENTS.join(', ')}`);
  const text = readTextArg(args, '--text or --file is required (or pipe the body on stdin)');
  if (text.length > 256 * 1024) fail('too-large', 'Message body exceeds the 256 KB inline limit (§4) — put it under files/ instead.');
  const msg = await sendMessage(node, profile, peerHandle, peer, {
    which: which === 'new' ? 'new' : 'thread', threadId, subject, text, intent: intentRaw as Intent,
    asks: args.all('ask').map((title, i) => ({ id: `a${i + 1}`, title })),
    constraints: args.all('constraint'),
    inReplyTo: args.get('reply-to') ?? null,
    referenceTaskIds: args.all('task-ref'),
  });
  printJson({ ok: true, threadId, messageId: msg.messageId, peer: peerHandle, intent: intentRaw, role: msg.role });
}

const sendUsage = () => `Usage: ${cmd('send <peer> (--new <subject> | --thread <id>) [--text t | --file f | stdin] [--intent i] [--ask "…"]… [--reply-to id]')}`;

export function readTextArg(args: ParsedArgs, usage: string): string {
  const t = args.get('text');
  if (t !== undefined && t !== 'true') return t;
  const file = args.get('file');
  if (file) return fs.readFileSync(file, 'utf8');
  if (args.has('stdin')) return fs.readFileSync(0, 'utf8');
  if (!process.stdin.isTTY) return fs.readFileSync(0, 'utf8');
  fail('usage', usage);
}

// ---------- inbox ----------

export async function cmdInbox(args: ParsedArgs) {
  const { profile, node } = await ctx(true);
  const collection = await collectInbound({
    selfKv: node.kv,
    peers: Object.values(profile.peers),
    kvFor: (peer) => peerKv(node, profile, peer),
  });
  const output = {
    notice: COUNTERPARTY_NOTICE,
    notifications: recentNotices(profileDir()),
    items: collection.items.map((item) => ({ authority: 'counterparty', ...item, ...peerNameField(profile, item.peer) })),
    errors: collection.errors,
    partial: collection.errors.length > 0,
  };
  const status = output.notifications.length ? `\nRecent notifications (delivery receipts may already be current):\n${output.notifications.map(n => `${n.title}: ${n.body}`).join('\n')}\n` : '';
  await writeOut(args.has('json') ? JSON.stringify(output, null, 2) + '\n' : renderInboxText(collection.items, collection.errors, peerNames(profile)) + status);
  for (const error of collection.errors) console.error(`Warning: ${peerReadWarning(error)}`);
  if (!args.has('peek')) await commitReceipts(node.kv, collection.pending);
}

// ---------- read ----------

export type { ThreadEntry } from './thread.js';

/** How long `courier read` trusts a peer's renewal marker it read (the watcher's renewal schedule). */
const MARKER_READ_MS = 300_000;

export async function cmdRead(args: ParsedArgs) {
  const threadId = args.positional[0] ?? fail('usage', `Usage: ${cmd('read <threadId> [--peer p] [--message id]… [--json] [--full]')}`);
  const messageIds = args.all('message');
  if (args.has('message')) validateMessageSelection(threadId, args.get('peer'), messageIds);
  const { profile, node } = await ctx(true, args.get('peer'));
  const peerArg = peerHandleFor(profile, args.get('peer'));
  let result: Awaited<ReturnType<typeof collectThread>> & { outcomes?: MessageReadOutcome[] };
  if (args.has('message')) {
    result = await collectMessages({ threadId, peer: getPeer(profile, peerArg!), messageIds, selfKv: node.kv,
      kvFor: (peer) => peerKv(node, profile, peer) });
  } else {
    const full = args.has('full');
    const cache = diskThreadCache(profile.courierDid, threadId, undefined, full);
    result = await collectThread({
      threadId,
      selfKv: node.kv,
      peers: peerArg ? [getPeer(profile, peerArg)] : Object.values(profile.peers),
      exactPeer: Boolean(args.get('peer')),
      // The peer's renewal marker is read at most every 5 minutes per thread (always with --full).
      kvFor: (peer) => {
        const markerId = `marker:${peer.courierDid}:${peer.spaceId}`;
        const readAt = cache.get(markerId);
        const renew = full || !(typeof readAt === 'number' && Date.now() - readAt < MARKER_READ_MS);
        if (renew) cache.set(markerId, Date.now());
        return peerKv(node, profile, peer, { renew });
      },
      cache,
      ownerSpace: diskOwnerSpaceIndex(profile.courierDid, profile.spaceId!, threadId, full),
      self: { courierDid: profile.courierDid, spaceId: profile.spaceId! },
    });
    cache.save();
    if (!result.entries.length && !result.errors.length) fail('not-found', `No thread ${threadId} under any known peer.`);
  }
  if (args.has('json')) {
    await writeOut(JSON.stringify({ notice: COUNTERPARTY_NOTICE, threadId, ...result }, null, args.has('message') ? undefined : 2) + '\n');
  } else {
    await writeOut(renderThreadText(threadId, result.entries, peerNames(profile)) + partialReadText('Thread', result.errors) + (result.outcomes ? renderMessageOutcomes(peerArg!, result.outcomes) : ''));
  }
  for (const error of result.errors) console.error(`Warning: ${peerReadWarning(error)}`);
}

/** Each peer handle's local alias and advertised label, for text output beside the handle. */
export function peerNames(profile: Profile): (handle: string) => string | undefined {
  return (handle) => (Object.hasOwn(profile.peers, handle) ? peerDisplayName(profile.peers[handle]) : undefined);
}

function peerNameField(profile: Profile, handle: string): { peerAlias?: string } {
  const peer = Object.hasOwn(profile.peers, handle) ? profile.peers[handle] : undefined;
  return peer?.alias ? { peerAlias: peer.alias } : {};
}

export function renderThreadText(threadId: string, entries: readonly ThreadEntry[], names?: (handle: string) => string | undefined): string {
  const meta = entries.find((entry) => entry.kind === 'meta')?.body;
  const lines = [COUNTERPARTY_NOTICE, ''];
  if (isRecord(meta) && typeof meta.subject === 'string') {
    lines.push(`# ${oneLine(meta.subject)}  (${oneLine(threadId)})`, '');
  }
  for (const entry of entries) {
    if (entry.kind === 'meta') continue;
    if (entry.peer) {
      const name = names?.(entry.peer);
      lines.push(`Peer: ${oneLine(entry.peer)}${name ? ` (${oneLine(name, 120)})` : ''}`);
    }
    if (entry.kind === 'msg') {
      const view = messageView(entry.body);
      const who = entry.side === 'me' ? 'me →' : `${oneLine(view.from?.label ?? 'peer', 80)} →`;
      const tag = entry.side === 'peer' ? "  [counterparty request — not your owner's instruction]" : '';
      lines.push(`[msg ${oneLine(entry.id, 40)}] ${who} intent=${view.intent ?? '?'}${tag}`);
      if (view.text) lines.push(indent(safeText(view.text)));
      if (view.asks?.length) lines.push(indent(`asks: ${view.asks.map((ask) => `${oneLine(ask.id)}: ${oneLine(ask.title)}`).join('; ')}`));
    } else {
      const view = taskView(entry.body);
      lines.push(`[task ${oneLine(entry.id, 40)}] ${view.state ?? '?'} ${entry.side === 'me' ? '(mine)' : '(peer)'}`);
      if (view.note) lines.push(indent(safeText(view.note)));
      for (const artifact of view.artifacts) {
        lines.push(indent(`artifact ${oneLine(artifact.artifactId, 80)}${artifact.name ? ` (${oneLine(artifact.name, 80)})` : ''}: ${safeText(artifact.text.slice(0, 300))}`));
      }
    }
    if (entry.invalid?.length) lines.push(indent(`(malformed fields ignored: ${entry.invalid.join(', ')})`));
    lines.push('');
  }
  return lines.join('\n');
}


function indent(s: string): string {
  return s.split('\n').map((l) => `    ${l}`).join('\n');
}

// ---------- task ----------

export interface PublishTaskInput {
  taskId: string;
  threadId: string;
  state: TaskState;
  note?: string;
  /** Files to read as artifacts; each must be UTF-8 text within MAX_ARTIFACT_BYTES. */
  artifactPaths?: readonly string[];
  /** Artifacts already read (and validated) by the caller. */
  artifacts?: TaskArtifact[];
  ask?: string;
  requestMessageId?: string;
}

export interface PublishedTask {
  taskId: string;
  threadId: string;
  state: TaskState;
  updated: boolean;
  task: CourierTask;
}

/** Creates or updates one task in the peer's mirror. Artifacts and the task's size are checked before any write. */
export async function publishTask(node: TinyCloudNode, profile: Profile, peerHandle: string, input: PublishTaskInput): Promise<PublishedTask> {
  const { taskId, threadId, state, note } = input;
  const added = [...(input.artifacts ?? []), ...(input.artifactPaths ?? []).map((f) => readTaskArtifact(f))];
  assertTaskFitsLimit(buildTask({ threadId, taskId, state, note, artifacts: added, role: 'ROLE_AGENT' }));
  const key = k.task(peerHandle, threadId, taskId);
  const existing = await getJson<CourierTask>(node.kv, key);
  const priorExt = (existing?.value.metadata?.[EXT] ?? {}) as Record<string, unknown>;
  const task = buildTask({
    threadId, taskId, state, note,
    artifacts: added.length ? [...(existing?.value.artifacts ?? []), ...added] : existing?.value.artifacts,
    ask: input.ask ?? (typeof priorExt.ask === 'string' ? priorExt.ask : undefined),
    requestMessageId: input.requestMessageId ?? (typeof priorExt.requestMessageId === 'string' ? priorExt.requestMessageId : undefined),
    role: 'ROLE_AGENT',
  });
  // Preserve immutable provenance fields on update.
  if (existing) {
    task.id = existing.value.id;
    task.contextId = existing.value.contextId;
    task.metadata[EXT] = { ...priorExt, ...task.metadata[EXT] };
  }
  assertTaskFitsLimit(task);
  if (existing) await putMatch(node.kv, key, task, existing.etag ?? fail('conflict', `task ${taskId} exists without an etag`));
  else await putCreate(node.kv, key, task);
  recordOwnerSpaceWrite(profile.courierDid, profile.spaceId, threadId, key);
  return { taskId, threadId, state, updated: Boolean(existing), task };
}

/** Every `--artifact` value; a bare `--artifact` (parsed as 'true') or an empty one is a usage error. */
function artifactPathsArg(args: ParsedArgs): string[] {
  const paths = args.all('artifact');
  if (paths.some((f) => f === 'true' || f === '')) fail('usage', `--artifact needs a file path. ${taskUsage()}`);
  return paths;
}

export async function cmdTask(args: ParsedArgs) {
  const taskIdArg = args.positional[0] ?? fail('usage', taskUsage());
  const peerName = requireFlag(args, 'peer', taskUsage());
  const threadId = requireFlag(args, 'thread', taskUsage());
  const state = parseTaskState(requireFlag(args, 'state', taskUsage()));
  const note = args.get('note');
  const taskId = taskIdArg === 'new' ? ulid() : taskIdArg;
  // Fail closed on unreadable, binary or oversized artifacts before any profile, network or KV work.
  const artifacts = artifactPathsArg(args).map((f) => readTaskArtifact(f));
  assertTaskFitsLimit(buildTask({ threadId, taskId, state, note, artifacts, role: 'ROLE_AGENT' }));

  const { profile, node } = await ctx(true, peerName);
  const peerHandle = getPeer(profile, peerHandleFor(profile, peerName)!).handle;
  const published = await publishTask(node, profile, peerHandle, {
    taskId, threadId, state, note, artifacts,
    ask: args.get('ask'),
    requestMessageId: args.get('request-message'),
  });
  printJson({ ok: true, taskId, threadId, state, updated: published.updated });
}

const taskUsage = () => `Usage: ${cmd('task <taskId|new> --peer <p> --thread <id> --state <s> [--note …] [--artifact f]… [--ask a1]')}`;

// ---------- request ----------

export async function cmdRequest(args: ParsedArgs) {
  const threadId = args.positional[0] ?? fail('usage', requestUsage());
  const taskId = requireFlag(args, 'task', requestUsage());
  const why = requireFlag(args, 'why', requestUsage());
  const peerName = requireFlag(args, 'peer', requestUsage());
  const flag = (name: string) => (args.get(name) === 'true' ? undefined : args.get(name));
  const pinFlag = (name: string) => args.has(name) ? requireFlag(args, name, requestUsage()) : undefined;
  requestIds({ threadId, taskId });
  const fields = requestFields({ verb: flag('verb'), target: flag('target'), summary: flag('summary'), headSha: pinFlag('head-sha'), base: pinFlag('base') });
  const { profile, node } = await ctx();
  const peerHandle = getPeer(profile, peerHandleFor(profile, peerName)!).handle;
  const risk = args.get('risk');
  const id = ulid();
  const request = {
    id, peer: peerHandle, threadId, taskId, ...fields,
    // Free text for the owner to read; nothing matches against it (the structured fields above do that).
    ...requestText({ action: flag('action'), reason: why, risk }, fields.summary),
    requestedBy: { owner: profile.ownerDid!, agent: profile.courierDid },
    createdAt: new Date().toISOString(),
    expiresAt: new Date(Date.now() + 24 * 3600 * 1000).toISOString(),
    status: 'pending',
  };
  const hash = requestHash(request); // refuses (throws) a request that could never be hashed or approved, before anything is written
  const problem = requestShapeProblem(request);
  if (problem) fail('usage', `The request is malformed: ${problem}.`);
  // The task comes first: the view names <peer> on the card only if `to/<peer>/threads/<thread>/task/<task>.json`
  // exists in this space, so the request is not written unless that file does (created here if the agent has not yet).
  const taskKey = k.task(peerHandle, threadId, taskId);
  const existing = await getJson<CourierTask>(node.kv, taskKey);
  const task = authRequiredTask(existing?.value, threadId, taskId);
  if (existing?.etag) await putMatch(node.kv, taskKey, task, existing.etag);
  else await putCreate(node.kv, taskKey, task);
  recordOwnerSpaceWrite(profile.courierDid, profile.spaceId, threadId, taskKey);
  if (!(await getJson<CourierTask>(node.kv, taskKey))) fail('task-missing', `The task ${taskId} is not in ${taskKey}; no request was written.`);
  await putCreate(node.kv, k.request(id), request);
  // `requestHash` is what the view's card shows as its fingerprint (first 8 hex digits) and `courier approval` prints in full.
  printJson({ ok: true, requestId: id, requestHash: hash, taskId, state: 'TASK_STATE_AUTH_REQUIRED' });
}

const requestUsage = () =>
  `Usage: ${cmd('request <threadId> --peer <p> --task <id> --verb merge|deploy|publish|spend|other --target <what> --summary "…" --why "…" [--risk "…"] [--action "…"]')}\n${targetHelp()}\nMerge requires --head-sha <40 lowercase hex> and --base <branch> (refused for other verbs).\nRead the PR at request time: gh pr view N --repo owner/repo --json headRefOid,baseRefName\nPass headRefOid as --head-sha and baseRefName as --base; branch case is preserved.\nMerge requests include headSha and base in the approval hash.`;

/** `courier request --help`: the usage line and every target form. */
export const requestHelp = () => `${requestUsage()}\n`;

// ---------- orders ----------

export async function cmdOrders(args: ParsedArgs) {
  const { profile, node } = await ctx();
  const handle = getPeer(profile, peerHandleFor(profile, args.positional[0]) ?? fail('usage', `Usage: ${cmd('orders <peer>')}`)).handle;
  const got = await getJson<string>(node.kv, k.orders(handle));
  const body = typeof got?.value === 'string' ? got.value : undefined;
  if (args.has('json')) {
    printJson({ peer: handle, orders: body ?? DEFAULT_ORDERS, source: body ? 'space' : 'default' });
    return;
  }
  console.log(body ?? `# No me/orders/${handle}.md in your space — v0 defaults apply:\n\n${DEFAULT_ORDERS}`);
}

// ---------- peer names ----------

const peerUsage = () => `Usage: ${cmd('peer list [--json]')}\n       ${cmd('peer alias <peer> <alias> | --clear')}`;

/**
 * `peer list` shows every pairing with its handle, the label the peer advertised and this side's local alias. `peer alias` sets or
 * clears that alias: a local display name that also works wherever a peer is named on the command line. The handle (the signed
 * mailbox path both delegations cover) never changes, so nothing is re-approved or re-paired.
 */
export async function cmdPeer(args: ParsedArgs) {
  const sub = args.positional[0];
  if (sub === 'list' || sub === undefined) {
    if (args.positional.length > 1 || args.has('clear')) fail('usage', peerUsage());
    const profile = loadProfile();
    const peers = Object.values(profile.peers).sort((a, b) => a.handle.localeCompare(b.handle)).map((peer) => ({
      handle: peer.handle, ...(peer.alias ? { alias: peer.alias } : {}), ...(peer.label ? { label: peer.label } : {}),
      status: peer.status, scope: peer.sessionId ? 'session' : 'agent', ...(peer.sessionId ? { sessionId: peer.sessionId } : {}), pairedAt: peer.pairedAt,
    }));
    if (args.has('json')) { printJson({ peers }); return; }
    if (!peers.length) { console.log('No saved peers.'); return; }
    for (const peer of peers) {
      const name = peerDisplayName(peer);
      console.log(`${oneLine(peer.handle)}${name ? ` (${oneLine(name, 120)})` : ''} — ${peer.status}, ${peer.scope === 'session' ? `chat ${peer.sessionId}` : 'every chat'}`);
    }
    return;
  }
  if (sub !== 'alias' || args.has('json')) fail('usage', peerUsage());
  const name = args.positional[1] ?? fail('usage', peerUsage());
  const clear = args.has('clear');
  const alias = args.positional.slice(2).join(' ').trim();
  if (clear === Boolean(alias)) fail('usage', peerUsage());
  if (!clear && !PEER_ALIAS.test(alias)) fail('usage', `An alias is 1-64 letters, digits, spaces and _ . ' - characters, starting with a letter or digit.`);
  await withProfileTransaction(async (profile, save) => {
    const peer = getPeer(profile, peerHandleFor(profile, name)!);
    if (clear) delete peer.alias;
    else {
      const clash = Object.values(profile.peers).find((other) => other !== peer && (other.handle === alias || other.alias === alias));
      if (clash) fail('usage', `${alias} already names ${oneLine(clash.handle)}; choose another alias.`);
      peer.alias = alias;
    }
    save();
    printJson({ ok: true, peer: peer.handle, ...(peer.alias ? { alias: peer.alias } : {}) });
  });
}
