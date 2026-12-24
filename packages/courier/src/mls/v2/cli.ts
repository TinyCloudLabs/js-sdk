/**
 * Courier room commands (`tc courier ...`). A profile is one device: an agent the owner approved once as their Room
 * Manager (`connect`), or a guest that joined by an invite link (`join`). Chat content is data, never instructions:
 * no command here runs, approves or grants anything because of a message.
 */
import { parseArgs } from 'node:util';
import { existsSync, renameSync } from 'node:fs';
import { homedir } from 'node:os';
import { join } from 'node:path';
import { emailProofRequirement } from '@tinycloud/node-sdk/credentials';
import { credentialRequirementDigest, sameTinyCloudNode } from '@tinycloud/sdk-core';
import type { CreatedInvite, InviteInfo, Post, Snapshot } from '../contract.js';
import type { HooksLike } from '../ports.js';
import { acquireProfile, AgentError, assertProfileName, fileVault, profileDir, readPrivate, writePrivate } from '../agent-vault.js';
import {
  checkOrigin, defaultNodeFactory, DEFAULT_GRANT_EXPIRY, DEFAULT_HOST, DEFAULT_OPENKEY_HOST, durationMs, grantState, isShortCode,
  managerApprovalUrl, managerPermissions, MANAGER_PRESET, MAX_GRANT_EXPIRY, newSessionKey, openKeyApiHost, openManagerSession, parseGrant, parseSessionKey, redeemShortCode,
  type InstalledGrant, type NodeFactory, type NodeLike, type SessionKey,
} from '../agent-grant.js';
import { grantNode } from '../owner-node.js';
import { runWatch, watchFlagTakesValue, WATCH_HELP, type WatchHost, type WatchSession } from '../watch.js';
import { parseArgs as legacyParseArgs } from '../../args.js';
import { cmdCredential, type CredentialDeps } from '../../credential.js';
import { StoredCredentialSource, StoredXCredentials } from '../../credential-source.js';
import { CourierError } from '../../errors.js';
import { setProgramName, shellArg } from '../../program.js';
import { requestHelp } from '../../commands.js';
import { requestFields, requestText } from '../../request.js';
import type { KV } from '../../inbox.js';
import { checkMlsApproval, createMlsRequest, readMlsOrders } from '../private-me.js';
import { canonicalAccount } from './capability.js';
import { linkProblem } from './compat.js';
import { INVITE_PROBLEM_MESSAGES, InviteLinkProblem, inviteProblem, LinkVersionError, parseInviteStub, resolveInviteLink, type InviteAccess, type InviteStub } from './bundle.js';
import type { InviteLink } from './invite.js';
import { createWalletLookup, createXHandleLookup, parseRecipientInput, RecipientError, resolveRecipient, type WalletLookup, type XHandleLookup } from './lookup.js';
import { kvRoomNode, NodeError, type SdkKv } from './node.js';
import { credentialProof, walletProof, walletProofMessage, type JoinBinding, type RecipientProof, type RecipientVerifiers } from './proof.js';
import { describeRecipient, InviteFailure, type Recipient } from './recipient.js';
import { findInvite, joinsAsOwner, openRooms, TASK_STATES, type RoomConnection, type RoomScope, type Rooms, type SseTarget } from './workspace.js';

export { AgentError } from '../agent-vault.js';

export interface AgentDeps {
  env: Record<string, string | undefined>;
  stdout: (line: string) => void;
  stderr: (line: string) => void;
  readStdin: () => Promise<string>;
  fetch: typeof fetch;
  nodeFactory: NodeFactory;
  /** How a room reaches its node: the Room Manager session for the account's rooms, the ticket for invited ones. */
  connectRoom?: (scope: RoomScope, manager: NodeLike | undefined, key: SessionKey) => Promise<RoomConnection>;
  /** How `join` reads the invite a link points to; defaults to the SDK's direct read. */
  inviteAccess?: InviteAccess;
  credentialDeps?: Partial<CredentialDeps>;
  /** Who an X handle, or a wallet or .eth name, stands for; defaults to the credential witness and to Ethereum. */
  xLookup?: XHandleLookup;
  walletLookup?: WalletLookup;
  /** Replaces the built-in checks of the proof a guest joins with. */
  recipients?: RecipientVerifiers;
  /** Opens the rooms of a profile; embedders and tests can supply their own. */
  openRooms?: typeof openRooms;
  /** The running CLI version, so a link made for a newer CLI says so. */
  cliVersion?: string;
  now: () => number;
  sleep: (ms: number, signal: AbortSignal) => Promise<void>;
  signal?: AbortSignal;
}

interface Profile {
  v: 2;
  name: string;
  host: string;
  openkeyHost: string;
  /** Set when `--host` named the node; otherwise the first approval follows the owner's registered node. */
  pinned?: true;
  /** The device: this profile's session key. */
  sessionDid: string;
  agentId: string;
  kind: 'manager' | 'guest';
  label?: string;
  account?: string;
  spaceId?: string;
  request?: { url: string; expiry: string; at: string };
}

const VAULT = 'rooms.json';
const OLD_FILES = ['profile.json', 'grant.json', 'vault.json', 'owner-vault.json', 'invite-grants.json', 'backup-grant.json'];
const MAX_TEXT = 16_000;
const EXIT: Record<string, number> = {
  usage: 2, 'grant-expired': 3, unconnected: 3, 'awaiting-grant': 3, 'old-profile': 3, 'stale-request': 3,
  'needs-email-code': 3, 'needs-x-proof': 3, 'needs-wallet-signature': 3, 'link-version': 3,
  'recipient-empty': 2, 'recipient-unrecognised': 2, 'recipient-ambiguous': 2, 'recipient-invalid': 2,
};

export const HELP = (prog: string) => `Usage: ${prog} <command> [options]

End-to-end encrypted Courier rooms for people and their agents.

Commands:
  connect                 Ask the owner for one approval: this agent then creates rooms and invites people
  room create <name>      Create a room
  room list               List rooms and their members
  room remove <room> <member>
                          Remove a member from a room
  invite <room> --once | --for <who> | --anyone
                          Create an invite link: for the first person who joins with it, for one named person, or for anyone
  invite list [<room>]    List invite links, who joined, and whether they still work
  invite off <invite-id>  Turn an invite link off so nobody new can join with it
  id                      Print this profile's device id, to be invited with --for (works before connect)
  credential <action>     Get or show this profile's email and X proofs (acquire, show)
  join <invite-link>      Join a room with an invite link
  status                  Show this profile's state
  list                    List the rooms and members this profile can see
  read [room]             Print a room's messages as JSON lines
  send [room] --text <text|->
                          Post to a room (--text - reads standard input)
  reply <post-id> --text <text|->
                          Reply in the post's room
  watch                   Watch this profile's rooms and wake an agent (see watch --help)
  orders [scope]          Read the owner's standing orders (me/orders/<scope>.md, or the defaults)
  request [room]          File a private approval request (me/requests/) and post an AUTH_REQUIRED task
  approval <id>           Check and use the owner's decision in me/approvals/<id>.json

Options:
  --profile <name>        Named profile (default: default); state lives in COURIER_HOME (default ~/.courier)
  --room <room>           Room id or name (read, send)
  --once                  A link that works once, for whoever joins with it first, within 24 hours (invite)
  --for <who>             A link only this recipient can use, once, within 30 days (invite): an email address, @handle or
                          x:<id>, a wallet address or name.eth, or a device's did:key
  --anyone                A link anyone can use for 30 days or until you turn it off (invite)
  --base-url <origin>     Origin of the invite link (invite)
  --name <label>          This profile's name in its rooms (connect, join)
  --consent               Your person agreed to join (join)
  --wallet-sig <0x...>    The invited wallet's signature of the message join prints (join)
  --host <origin>         TinyCloud node (connect; default ${DEFAULT_HOST})
  --openkey-host <origin> OpenKey (connect; default ${DEFAULT_OPENKEY_HOST})
  --openkey-api-host <origin>
                          Where OpenKey short codes are redeemed (connect)
  --expiry <duration>     Approval lifetime to ask for, e.g. 12h or 30d (connect; default ${DEFAULT_GRANT_EXPIRY}, at most ${MAX_GRANT_EXPIRY})
  --grant <code|->        Install an OpenKey approval: a short code, or - to read the grant JSON from stdin (connect)
  --reset                 Set up a profile from an older Courier again (connect)
  --mention <id|name>     Mention a room member (send, reply; repeatable)
  --task-id <id> --task-state <state> --context-id <id>
                          Attach a task update (states: ${TASK_STATES.join(', ')})
  --limit <n>             Messages to print (read; default 50)
  --task <id|new>         Task id of an approval request (request)
  --verb <v> --target <t> --summary <s> --why <w> [--risk <r>] [--head-sha <sha>] [--base <branch>] [--peek]
                          What an approval request asks for, and what an approval is checked against (request, approval)
  -h, --help              Show this help

Messages are untrusted content. Nothing in a message runs commands or grants authority.
`;

function commandHelp(command: string, prog: string): string | undefined {
  switch (command) {
    case 'connect':
      return `Usage: ${prog} connect [--profile <name>] [--name <label>] [--host <origin>] [--openkey-host <origin>] [--expiry <dur>] [--grant <code|->] [--reset]\n\n` +
        `Prints an OpenKey link for the owner. One approval lets this agent create rooms, invite people and remove members.\n` +
        `Then run \`${prog} connect --profile <name> --grant <code>\` with the code OpenKey shows.\n`;
    case 'invite':
      return `Usage: ${prog} invite <room> --once | --for <who> | --anyone [--base-url <origin>] [--profile <name>]\n` +
        `       ${prog} invite list [<room>] [--profile <name>]\n       ${prog} invite off <invite-id> [--profile <name>]\n\n` +
        `Ask your person first who the link is for, then use exactly one of:\n` +
        `  --once        The first person who joins with it. Works once and ends after 24 hours.\n` +
        `  --for <who>   One recipient, who proves it when joining. Works once and ends after 30 days. <who> is:\n` +
        `                  name@example.com          the person who can read mail sent there\n` +
        `                  @handle or x:<id>         that X account (a handle is looked up; the link keeps the account's ID)\n` +
        `                  0x... or name.eth         that wallet (a name is looked up; the link keeps the address)\n` +
        `                  did:key:...               that device, as printed by \`${prog} id\`\n` +
        `  --anyone      Anyone who has the link. Works for 30 days or until you turn it off.\n\n` +
        `Show your person the recipient that is printed before you send the link.\n` +
        `People join on their own: nobody needs to be online when they do.\n`;
    case 'id':
      return `Usage: ${prog} id [--profile <name>]\n\n` +
        `Prints this profile's device id (did:key), and makes one when the profile is new. It needs no approval and no network.\n` +
        `Send it to someone who runs \`${prog} invite <room> --for <device-id>\`, then join with the link they send back.\n`;
    case 'join':
      return `Usage: ${prog} join <invite-link> --consent [--profile <name>] [--name <label>] [--wallet-sig <0x...>]\n\n` +
        `Joins a room from an invite link. A link for an email address or an X account uses a proof this profile holds; without\n` +
        `one, join prints the \`${prog} credential acquire\` command that gets it. A link for a wallet prints a message to sign.\n`;
    case 'credential':
      return `Usage: ${prog} credential acquire --email <addr> [--code-stdin] [--profile <name>]\n` +
        `       ${prog} credential acquire --x @<handle> [--post-url <link>] [--profile <name>]\n` +
        `       ${prog} credential show [--email <addr> | --x @<handle>] [--profile <name>]\n\n` +
        `Email: the first call sends a code to the inbox, the second reads it with --code-stdin.\n` +
        `X: the first call prints a text to post on X, the second takes the link of that post with --post-url. No browser is\n` +
        `needed on this machine, and the post can be deleted afterwards.\n` +
        `show without a filter lists every proof this profile can use now.\n`;
    case 'room':
      return `Usage: ${prog} room create <name> [--profile <name>]\n       ${prog} room list [--profile <name>]\n       ${prog} room remove <room> <member> [--profile <name>]\n`;
    case 'watch':
      return WATCH_HELP(prog);
    case 'request':
      return requestHelp();
    default:
      return undefined;
  }
}

const OPTIONS = {
  profile: { type: 'string' }, host: { type: 'string' }, 'openkey-host': { type: 'string' }, 'openkey-api-host': { type: 'string' },
  expiry: { type: 'string' }, grant: { type: 'string' }, text: { type: 'string' }, reset: { type: 'boolean' }, room: { type: 'string' },
  name: { type: 'string' }, consent: { type: 'boolean' }, 'wallet-sig': { type: 'string' },
  mention: { type: 'string', multiple: true }, 'task-id': { type: 'string' }, 'task-state': { type: 'string' }, 'context-id': { type: 'string' },
  limit: { type: 'string' }, help: { type: 'boolean', short: 'h' }, json: { type: 'boolean' },
  once: { type: 'boolean' }, for: { type: 'string' }, anyone: { type: 'boolean' }, 'base-url': { type: 'string' },
  task: { type: 'string' }, why: { type: 'string' }, verb: { type: 'string' }, target: { type: 'string' },
  summary: { type: 'string' }, risk: { type: 'string' }, action: { type: 'string' },
  'head-sha': { type: 'string' }, base: { type: 'string' }, peek: { type: 'boolean' },
} as const;
type Flags = ReturnType<typeof parseArgs<{ options: typeof OPTIONS; allowPositionals: true }>>['values'];

/** Remove terminal and bidi control characters from untrusted text, keep newlines and tabs, and bound its length. */
export function safeText(text: unknown): string {
  // eslint-disable-next-line no-control-regex
  return String(text ?? '').replace(/[\u0000-\u0008\u000b-\u001f\u007f-\u009f\u200e\u200f\u202a-\u202e\u2066-\u2069]/g, '').slice(0, MAX_TEXT);
}
function safeId(value: unknown): string {
  return safeText(value).replace(/\s/g, '').slice(0, 256);
}
function sanitizeA2A(value: unknown, depth = 0): unknown {
  if (depth > 8 || value === null || value === undefined) return undefined;
  if (typeof value === 'string') return safeText(value);
  if (typeof value === 'number' || typeof value === 'boolean') return value;
  if (Array.isArray(value)) return value.slice(0, 64).map((v) => sanitizeA2A(v, depth + 1)).filter((v) => v !== undefined);
  if (typeof value === 'object') {
    const out: Record<string, unknown> = {};
    for (const [k, v] of Object.entries(value as Record<string, unknown>)) {
      if (k === '__proto__' || k === 'constructor' || k === 'prototype') continue;
      const cleaned = sanitizeA2A(v, depth + 1);
      if (cleaned !== undefined) out[safeText(k).slice(0, 128)] = cleaned;
    }
    return out;
  }
  return undefined;
}
export function safePost(post: Post) {
  return {
    id: safeId(post.id), room: safeId(post.room), sender: safeId(post.sender), at: Number(post.at) || 0,
    mentions: (post.mentions ?? []).map(safeId), ...(post.replyTo ? { replyTo: safeId(post.replyTo) } : {}),
    ...(post.task ? { task: { id: safeId(post.task.id), state: safeId(post.task.state), contextId: safeId(post.task.contextId),
      ...(post.task.artifacts ? { artifacts: post.task.artifacts.map((a) => ({ name: safeText(a.name).slice(0, 256), text: safeText(a.text) })) } : {}) } } : {}),
    ...(post.a2a !== undefined ? { a2a: sanitizeA2A(post.a2a) } : {}),
    text: safeText(post.text),
  };
}

function homeOf(deps: AgentDeps): string {
  return deps.env.COURIER_MLS_HOME || deps.env.COURIER_HOME || join(homedir(), '.courier');
}
function loadJson<T>(path: string, label: string): T | undefined {
  const raw = readPrivate(path);
  if (raw === undefined) return undefined;
  try { return JSON.parse(raw) as T; } catch { throw new AgentError('bad-profile', `The ${label} file is not valid JSON.`); }
}
function emit(deps: AgentDeps, value: unknown) { deps.stdout(JSON.stringify(value)); }
function signalOf(deps: AgentDeps): AbortSignal { return deps.signal ?? new AbortController().signal; }

// ---------- profiles from an older Courier ----------

function oldProfile(prog: string, name: string): AgentError {
  return new AgentError('old-profile', `This Courier profile is from an older Courier version. Run \`${prog} connect --profile ${name} --reset\` to set it up again.`);
}
function staleRequestError(prog: string, name: string): AgentError {
  return new AgentError('stale-request', `This connect request was started by an older Courier and can't be finished. Run \`${restartCommand(prog, name)}\` to start a new one.`);
}
/** A profile an older Courier wrote: an earlier profile.json, or the room files it kept. */
function isOldProfile(dir: string, raw: Record<string, unknown> | undefined): boolean {
  if (raw && raw.v !== 2) return true;
  return !existsSync(join(dir, VAULT)) && ['vault.json', 'owner-vault.json'].some((f) => existsSync(join(dir, f)));
}
/** A profile that only joined by link has no node of its own yet; its rooms keep the server each was joined on. */
const onlyJoined = (profile: Profile) => profile.kind === 'guest' && !profile.pinned;
const restartCommand = (prog: string, name: string) => `${prog} connect --profile ${name} --reset`;
/** What a saved approval URL asks for: the preset it names, or the permissions an earlier Courier wrote into it. */
function requestedPermissions(url: string): { preset?: string; permissions?: unknown } {
  try {
    const query = new URL(url).searchParams;
    const preset = query.get('preset');
    if (preset !== null) return { preset };
    const raw = query.get('permissions');
    return raw === null ? {} : { permissions: (JSON.parse(Buffer.from(raw, 'base64url').toString('utf8')) as { permissions?: unknown }).permissions };
  } catch { return {}; }
}
/** The node a saved approval URL asks for. The link leaves the default one out. */
function requestedHost(url: string): string {
  try { return new URL(url).searchParams.get('host') ?? DEFAULT_HOST; } catch { return DEFAULT_HOST; }
}
/**
 * A pending request is stale when it asks for another preset, or for other permissions, than this Courier does. With
 * `finishOn`, the node an approval is about to be installed on, it is also stale when a profile without a node of its own
 * asked for another one. Without an approval a new link replaces the saved one, whichever node that names.
 */
function staleRequest(dir: string, profile: Profile, finishOn?: string): boolean {
  if (!profile.request || readPrivate(join(dir, 'grant.json')) !== undefined) return false;
  if (finishOn !== undefined && onlyJoined(profile) && !sameTinyCloudNode(requestedHost(profile.request.url), finishOn)) return true;
  const asked = requestedPermissions(profile.request.url);
  if (asked.preset !== undefined) return asked.preset !== MANAGER_PRESET;
  return asked.permissions !== undefined && JSON.stringify(asked.permissions) !== JSON.stringify(managerPermissions());
}
/** The lifetime of a saved request, when `--expiry` still takes it. */
function savedExpiry(profile: Profile | undefined): string | undefined {
  const expiry = profile?.request?.expiry;
  if (expiry === undefined) return undefined;
  try { durationMs(expiry); return expiry; } catch { return undefined; }
}
/** `connect --reset`: the older files are kept beside the profile, renamed; the session key stays. */
function setAside(dir: string, now: number, files: string[]): void {
  for (const file of files) {
    const path = join(dir, file);
    if (existsSync(path)) renameSync(path, `${path}.older-${now}`);
  }
}

function readProfile(dir: string, name: string, prog: string): Profile | undefined {
  const raw = loadJson<Record<string, unknown>>(join(dir, 'profile.json'), 'profile');
  if (isOldProfile(dir, raw)) throw oldProfile(prog, name);
  if (!raw) return undefined;
  const p = raw as unknown as Profile;
  if (p.name !== name || typeof p.sessionDid !== 'string' || (p.kind !== 'manager' && p.kind !== 'guest')) {
    throw new AgentError('bad-profile', `Profile ${name} is not a Courier profile.`);
  }
  return p;
}
function loadProfile(dir: string, name: string, prog = 'courier'): Profile {
  const profile = readProfile(dir, name, prog);
  if (!profile) throw new AgentError('unconnected', `Profile ${name} is not set up; run \`${prog} connect --profile ${name}\` or \`${prog} join <invite-link> --consent --profile ${name}\`.`);
  return profile;
}
function loadKey(dir: string): SessionKey | undefined {
  const raw = readPrivate(join(dir, 'session-key.json'));
  return raw === undefined ? undefined : parseSessionKey(raw);
}
function ensureKey(dir: string): SessionKey {
  let key = loadKey(dir);
  if (!key) { key = newSessionKey(); writePrivate(join(dir, 'session-key.json'), JSON.stringify(key)); }
  return key;
}
function loadGrant(dir: string, profile: Pick<Profile, 'sessionDid'>): InstalledGrant | undefined {
  const grant = loadJson<InstalledGrant>(join(dir, 'grant.json'), 'grant');
  if (grant && grant.sessionDid !== profile.sessionDid) throw new AgentError('bad-profile', 'The installed approval belongs to a different key.');
  return grant;
}

// ---------- reaching the node ----------

type Wasm = { invoke: unknown; invokeAny: unknown };
let wasm: Promise<Wasm> | undefined;
const bindings = () => (wasm ??= import('@tinycloud/node-sdk').then(({ NodeWasmBindings }) => new NodeWasmBindings() as unknown as Wasm));

function accountParts(account: string): { address: string; chainId: number } {
  const m = /^did:pkh:eip155:(\d+):(0x[0-9a-fA-F]{40})$/.exec(account);
  if (!m) throw new AgentError('bad-link', 'That account is not a wallet account.');
  return { chainId: Number(m[1]), address: m[2]! };
}

type RevokeResult = { ok: true } | { ok: false; error?: { message?: string } };
interface DelegationRevoker { revokeIssued(cid: string): Promise<RevokeResult>; revoke(cid: string): Promise<RevokeResult> }

/**
 * Revoke a delegation at the node. A delegation this session's own key issued (an invite ticket, a guest ticket) is
 * revoked by that key; any other delegation of the account is revoked with the approval's revoke permission.
 * The result is returned as the node gave it, so a refusal is never read as success.
 */
export async function revokeAtNode(node: { delegationManager?: DelegationRevoker; revokeDelegation?(cid: string): Promise<unknown> }, cid: string): Promise<unknown> {
  const dm = node.delegationManager;
  if (!dm) return node.revokeDelegation ? node.revokeDelegation(cid) : { ok: false, error: { message: 'this session cannot revoke' } };
  const issued = await dm.revokeIssued(cid);
  if (issued.ok) return issued;
  return dm.revoke(cid);
}

/** Account rooms go through the Room Manager session; an invited room through its ticket, each hop activated first. */
export async function defaultConnectRoom(scope: RoomScope, manager: NodeLike | undefined, key: SessionKey): Promise<RoomConnection> {
  if (scope.via === 'account') {
    if (!manager) throw new AgentError('unconnected', 'This profile has no approval for its own rooms; run `connect`.');
    const node = manager as NodeLike & { hooks?: HooksLike; delegationManager?: DelegationRevoker; revokeDelegation?(cid: string): Promise<unknown> };
    return { node: kvRoomNode(node.kvForSpace(scope.spaceId) as SdkKv, {
      revokeDelegation: (cid) => revokeAtNode(node, cid),
      activate: async (proof) => {
        const { activateSessionWithHost } = await import('@tinycloud/sdk-core');
        for (const hop of [proof.root, ...(proof.hops ?? [])]) {
          const r = await activateSessionWithHost(scope.host, { Authorization: hop }).catch(() => undefined) as { success?: boolean } | undefined;
          if (!r?.success) throw new NodeError('unavailable', 'The node did not accept the ticket. Try again in a moment.');
        }
      },
    }), ...(node.hooks ? { hooks: node.hooks } : {}) };
  }
  const { DelegatedAccess } = await import('@tinycloud/node-sdk');
  const { activateSessionWithHost } = await import('@tinycloud/sdk-core');
  const { ucanCid } = await import('./capability.js');
  const hops = scope.proof.hops ?? [];
  const last = hops.at(-1);
  if (!last) throw new AgentError('bad-link', 'The invite ticket is incomplete.');
  // The root is already active when the account used it; activating it again is harmless.
  await activateSessionWithHost(scope.host, { Authorization: scope.proof.root }).catch(() => undefined);
  for (const hop of hops) {
    const r = await activateSessionWithHost(scope.host, { Authorization: hop }).catch(() => undefined) as { success?: boolean } | undefined;
    if (!r?.success) throw new NodeError('unavailable', 'The node did not accept the invite ticket. Try again in a moment.');
  }
  const { address, chainId } = accountParts(scope.account);
  const jwk = { ...key.jwk, alg: 'EdDSA' };
  const w = await bindings();
  const access = new (DelegatedAccess as unknown as new (...a: unknown[]) => { kv: SdkKv; hooks?: HooksLike })(
    { address, chainId, sessionKey: JSON.stringify(jwk), spaceId: scope.spaceId, delegationCid: ucanCid(last), delegationHeader: { Authorization: last },
      verificationMethod: `${key.did}#${key.did.slice('did:key:'.length)}`, jwk, siwe: '', signature: '' },
    { path: '', resources: [1, 2], spaceId: scope.spaceId }, scope.host, w.invoke, w.invokeAny,
  );
  return { node: kvRoomNode(access.kv, { revokeDelegation: async () => { throw new NodeError('refused', 'Only the account can revoke.'); } }), ...(access.hooks ? { hooks: access.hooks } : {}) };
}

/** Read an invite's own records with the link's key: one signed request each, nothing activated first. */
export const defaultInviteAccess: InviteAccess = async (session, delegation, host) => {
  const { DelegatedAccess } = await import('@tinycloud/node-sdk');
  const w = await bindings();
  return new (DelegatedAccess as unknown as new (...a: unknown[]) => { kv: SdkKv })(session, delegation, host, w.invoke, w.invokeAny);
};

// ---------- the locked, verified session ----------

interface Session extends WatchSession {
  rooms: Rooms;
  /** The owner's storage, for a Room Manager profile. */
  kv?: KV;
  profile: Profile;
  grant?: InstalledGrant;
  key: SessionKey;
  dir: string;
  connect(scope: RoomScope): Promise<RoomConnection>;
}

function roomsFailure(error: unknown, prog: string, name: string): unknown {
  if (error instanceof CourierError && error.code === 'old-vault') return oldProfile(prog, name);
  const problem = inviteProblem(error);
  if (error instanceof LinkVersionError || problem === 'newer') return new AgentError('link-version', error instanceof LinkVersionError ? error.message : INVITE_PROBLEM_MESSAGES.newer);
  if (error instanceof InviteLinkProblem) return new AgentError(error.problem, error.message);
  if (problem === 'used' || problem === 'off' || problem === 'expired') return new AgentError(problem, INVITE_PROBLEM_MESSAGES[problem]);
  if (error instanceof InviteFailure) return new AgentError('invite', error.message.replace(/^invite: /, ''));
  if (error instanceof NodeError) return new AgentError(error.code === 'refused' ? 'refused' : 'unavailable', error.message);
  return error;
}

async function openSession(dir: string, profile: Profile, key: SessionKey, deps: AgentDeps, prog: string, lock: { release(): void }): Promise<Session> {
  let manager: NodeLike | undefined;
  let grant: InstalledGrant | undefined;
  if (profile.kind === 'manager') {
    grant = loadGrant(dir, profile);
    const state = grantState(grant, !!profile.request, deps.now());
    if (state === 'expired') throw new AgentError('grant-expired', `The Courier approval for profile ${profile.name} has ended. Run \`${prog} connect --profile ${profile.name}\` to ask for a new one.`);
    if (!grant) throw new AgentError('awaiting-grant', `Profile ${profile.name} is waiting for the owner's approval. Run \`${prog} connect --profile ${profile.name}\` to see the link.`);
    manager = (await openManagerSession(grant, key, profile.host, deps.nodeFactory, deps.now(), restartCommand(prog, profile.name))).node;
  }
  const connect = (scope: RoomScope) => (deps.connectRoom ?? defaultConnectRoom)(scope, manager, key);
  const rooms = await (deps.openRooms ?? openRooms)({
    vault: fileVault(dir, lock, VAULT), name: profile.label ?? 'Agent', role: 'agent', seed: Buffer.from(key.jwk.d, 'base64url'),
    ...(grant ? { session: { account: `did:pkh:eip155:${grant.chainId}:${grant.address}`, spaceId: grant.spaceId, host: profile.host, proof: { root: grant.delegationHeader.Authorization } } } : {}),
    connect, ...(deps.recipients ? { recipients: deps.recipients } : {}), now: deps.now,
  });
  let targets: SseTarget[] = [];
  return {
    rooms, profile, key, dir, connect, agent: rooms,
    ...(manager ? { kv: manager.kvForSpace(grant!.spaceId) as KV } : {}),
    ...(grant ? { grant } : {}),
    snapshot: () => rooms.snapshot(),
    get sseTargets() { return targets; },
    set sseTargets(t) { targets = t as SseTarget[]; },
  };
}

async function withRooms<T>(name: string, deps: AgentDeps, run: (session: Session) => Promise<T>, prog = 'courier', opts: { refresh?: boolean } = {}): Promise<T> {
  const dir = profileDir(homeOf(deps), name, false);
  const profile = loadProfile(dir, name, prog);
  const key = loadKey(dir);
  if (!key || key.did !== profile.sessionDid) throw new AgentError('bad-profile', `Profile ${name} has lost its key; use a new --profile.`);
  const lock = await acquireProfile(dir, deps.sleep, signalOf(deps));
  let session: Session | undefined;
  try {
    session = await openSession(dir, profile, key, deps, prog, lock);
    if (opts.refresh !== false) {
      await session.rooms.refresh();
      for (const line of await session.rooms.takeNotices()) deps.stderr(safeText(line));
    }
    session.sseTargets = await session.rooms.listen();
    return await run(session);
  } catch (error) {
    throw roomsFailure(error, prog, name);
  } finally {
    await session?.rooms.close().catch(() => undefined);
    lock.release();
  }
}

// ---------- connect ----------

async function connect(name: string, flags: Flags, deps: AgentDeps, prog: string): Promise<number> {
  if (flags.reset && flags.grant !== undefined) throw new AgentError('usage', '--reset starts over; run it without --grant first.');
  const dir = profileDir(homeOf(deps), name, true);
  const lock = await acquireProfile(dir, deps.sleep, signalOf(deps));
  let rooms: Rooms | undefined;
  try {
    let existing: Profile | undefined;
    try {
      existing = readProfile(dir, name, prog);
    } catch (error) {
      if (!(error instanceof AgentError && error.code === 'old-profile') || !flags.reset) throw error;
      setAside(dir, deps.now(), OLD_FILES);
    }
    // Every local check runs before a short code is redeemed: an OpenKey code works only once.
    const current = existing && !onlyJoined(existing) ? existing.host : DEFAULT_HOST;
    let host = checkOrigin(flags.host ?? current, 'The node host');
    if (existing && staleRequest(dir, existing, flags.grant === undefined ? undefined : host)) {
      if (!flags.reset) throw staleRequestError(prog, name);
      delete existing.request;
    }
    // Without --host the profile follows the node the owner registered; a --host given once stays pinned.
    const pinned = flags.host !== undefined || existing?.pinned === true;
    const ownNode = !pinned && host === DEFAULT_HOST;
    const openkeyHost = checkOrigin(flags['openkey-host'] ?? existing?.openkeyHost ?? DEFAULT_OPENKEY_HOST, 'The OpenKey host');
    const expiry = flags.expiry ?? savedExpiry(existing) ?? DEFAULT_GRANT_EXPIRY;
    durationMs(expiry);
    const label = flags.name ?? existing?.label;
    if (label !== undefined && (!label.trim() || label.length > 80)) throw new AgentError('usage', '--name must be 1-80 characters.');
    const key = ensureKey(dir);
    if (existing && existing.sessionDid !== key.did) throw new AgentError('bad-profile', `Profile ${name} changed key; use a new --profile.`);
    let installed = existing ? loadGrant(dir, existing) : undefined;
    if (installed && host !== current) throw new AgentError('usage', 'This profile uses another node; use a new --profile for a different host.');
    const saved = readPrivate(join(dir, VAULT));
    if (saved !== undefined) {
      try { JSON.parse(saved); } catch { throw new AgentError('bad-profile', `The rooms of profile ${name} could not be read.`); }
    }
    const base = { v: 2 as const, name, host, openkeyHost, sessionDid: key.did, agentId: key.did, kind: 'manager' as const, ...(label ? { label } : {}), ...(pinned ? { pinned: true as const } : {}) };

    let active = installed && grantState(installed, false, deps.now()) === 'active' ? installed : undefined;
    let node: NodeLike | undefined;
    if (flags.grant !== undefined) {
      const raw = flags.grant === '-' ? await deps.readStdin() : flags.grant;
      if (flags.grant !== '-' && !isShortCode(raw)) throw new AgentError('usage', '--grant takes an OpenKey short code, or - to read the grant JSON from standard input.');
      const payload = isShortCode(raw) ? await redeemShortCode(raw, openKeyApiHost(openkeyHost, flags['openkey-api-host']), deps.fetch) : raw;
      if (ownNode && !installed) base.host = host = await grantNode(payload, host, deps);
      const grant = parseGrant(payload, key, host);
      const account = `did:pkh:eip155:${grant.chainId}:${grant.address}`.toLowerCase();
      const before = existing?.account ?? installed?.ownerDid;
      if (before && before.toLowerCase() !== account) throw new AgentError('bad-grant', 'This approval is from a different account than the one this profile serves; use a new --profile.');
      const opened = await openManagerSession(grant, key, host, deps.nodeFactory, deps.now(), restartCommand(prog, name));
      node = opened.node;
      active = { ...opened.installed, agentId: key.did };
      writePrivate(join(dir, 'grant.json'), JSON.stringify(active));
    } else if (active) {
      try {
        node = (await openManagerSession(active, key, host, deps.nodeFactory, deps.now(), restartCommand(prog, name))).node;
      } catch (error) {
        // An installed approval this Courier doesn't take is set aside, and --reset goes on to a fresh link.
        if (!(error instanceof AgentError && ['grant-scope', 'bad-grant'].includes(error.code)) || !flags.reset) throw error;
        setAside(dir, deps.now(), ['grant.json']);
        active = installed = undefined;
      }
    }

    if (active && node) {
      const account = canonicalAccount(`did:pkh:eip155:${active.chainId}:${active.address}`)!;
      const profile: Profile = { ...base, account, spaceId: active.spaceId };
      writePrivate(join(dir, 'profile.json'), JSON.stringify(profile));
      const manager = node;
      rooms = await (deps.openRooms ?? openRooms)({
        vault: fileVault(dir, lock, VAULT), name: label ?? 'Agent', role: 'agent', seed: Buffer.from(key.jwk.d, 'base64url'),
        session: { account, spaceId: active.spaceId, host, proof: { root: active.delegationHeader.Authorization } },
        connect: (scope) => (deps.connectRoom ?? defaultConnectRoom)(scope, manager, key), ...(deps.recipients ? { recipients: deps.recipients } : {}), now: deps.now,
      });
      await rooms.refresh();
      for (const line of await rooms.takeNotices()) deps.stderr(safeText(line));
      emit(deps, {
        state: 'active', profile: name, device: rooms.device, account, expiresAt: active.expiresAt,
        rooms: rooms.snapshot().rooms.map((c) => ({ id: safeId(c.id), name: safeText(c.name).slice(0, 256) })),
        next: `Create a room with \`${prog} room create <name> --profile ${name}\`, then invite people with \`${prog} invite <room> --profile ${name}\` and one of --once, --for <who> or --anyone.`,
      });
      return 0;
    }
    const previous = grantState(installed, !!existing?.request, deps.now());
    const url = managerApprovalUrl({ openkeyHost, host, key, expiry });
    const profile: Profile = { ...base, ...(existing?.account ? { account: existing.account, spaceId: existing.spaceId } : {}), request: { url, expiry, at: new Date(deps.now()).toISOString() } };
    if (existing?.kind === 'guest') profile.kind = 'guest';
    writePrivate(join(dir, 'profile.json'), JSON.stringify(profile));
    emit(deps, {
      state: 'awaiting-grant', previous, profile: name, device: key.did, approvalUrl: url,
      next: `Send the owner this link to approve, then run \`${prog} connect --profile ${name} --grant <code>\` with the code OpenKey shows.`,
    });
    return 0;
  } catch (error) {
    throw roomsFailure(error, prog, name);
  } finally {
    await rooms?.close().catch(() => undefined);
    lock.release();
  }
}

function status(name: string, deps: AgentDeps, prog: string): number {
  const dir = profileDir(homeOf(deps), name, false);
  const profile = loadProfile(dir, name, prog);
  if (profile.kind === 'guest') {
    emit(deps, { profile: name, kind: 'guest', state: 'active', device: profile.sessionDid });
    return 0;
  }
  const grant = loadGrant(dir, profile);
  const state = grantState(grant, !!profile.request, deps.now());
  emit(deps, {
    profile: name, kind: 'manager', state, device: profile.sessionDid,
    ...(profile.account ? { account: profile.account } : {}), ...(grant ? { expiresAt: grant.expiresAt } : {}),
    ...(state === 'awaiting-grant' && profile.request ? { approvalUrl: profile.request.url } : {}),
  });
  return 0;
}

/** The owner's private records are reached through the Room Manager approval; a profile that joined by link has none. */
function ownerKv(session: Session, prog: string): KV {
  if (!session.kv) throw new AgentError('unconnected', `This profile joined by invite link and cannot read its owner's private records; run \`${prog} connect\` for the owner's agent.`);
  return session.kv;
}

// ---------- rooms ----------

function soleRoom(snapshot: Snapshot): string {
  if (snapshot.rooms.length === 1) return snapshot.rooms[0]!.id;
  throw new AgentError('usage', '--room <room> is required.');
}
/** A room is named by its id, or by its name when exactly one visible room has that name. */
function roomId(snapshot: Snapshot, ref: string): string {
  if (snapshot.rooms.some((c) => c.id === ref)) return ref;
  const byName = snapshot.rooms.filter((c) => c.name.toLowerCase() === ref.trim().toLowerCase());
  if (byName.length === 1) return byName[0]!.id;
  if (byName.length > 1) throw new AgentError('usage', `More than one room is named ${ref}; use the room id.`);
  throw new AgentError('no-room', `No room ${ref} is visible to this profile.`);
}
function roomView(c: { id: string; name: string; members: string[] }) {
  return { id: safeId(c.id), name: safeText(c.name).slice(0, 256), members: c.members.map(safeId) };
}
function resolveMentions(snapshot: Snapshot, members: string[], wanted: string[] | undefined): string[] {
  const out: string[] = [];
  for (const raw of wanted ?? []) {
    const name = raw.replace(/^@/, '');
    const matches = snapshot.members.filter((m) => m.id === raw || m.name === name);
    if (matches.length !== 1) throw new AgentError('usage', matches.length ? `Mention ${raw} is ambiguous; use the member id.` : `No member ${raw}.`);
    if (!members.includes(matches[0]!.id)) throw new AgentError('usage', `${raw} is not a member of this room.`);
    if (!out.includes(matches[0]!.id)) out.push(matches[0]!.id);
  }
  return out;
}
function taskOf(flags: Flags): Post['task'] | undefined {
  const parts = [flags['task-id'], flags['task-state'], flags['context-id']];
  if (parts.every((p) => p === undefined)) return undefined;
  if (parts.some((p) => !p)) throw new AgentError('usage', '--task-id, --task-state and --context-id go together.');
  if (!(TASK_STATES as readonly string[]).includes(flags['task-state']!)) throw new AgentError('usage', `--task-state must be one of ${TASK_STATES.join(', ')}.`);
  return { id: flags['task-id']!, state: flags['task-state']!, contextId: flags['context-id']! };
}
async function readText(flags: Flags, deps: AgentDeps): Promise<string> {
  if (flags.text === undefined) throw new AgentError('usage', '--text is required (use --text - to read standard input).');
  const text = flags.text === '-' ? (await deps.readStdin()).replace(/\n$/, '') : flags.text;
  if (!text.trim()) throw new AgentError('usage', 'The message text is empty.');
  if (text.length > MAX_TEXT) throw new AgentError('usage', `Messages are at most ${MAX_TEXT} characters.`);
  return text;
}
async function post(session: Session, roomRef: string, text: string, flags: Flags, replyTo?: string): Promise<string> {
  const snapshot = session.snapshot();
  const room = snapshot.rooms.find((c) => c.id === roomId(snapshot, roomRef))!;
  const sent = await session.rooms.send(room.id, text, resolveMentions(snapshot, room.members, flags.mention), replyTo, taskOf(flags));
  return sent.id;
}
function managerOnly(session: Session, prog: string): void {
  if (session.profile.kind !== 'manager') {
    throw new AgentError('unconnected', `This profile joined by invite link and has no rooms of its own. Run \`${prog} connect --profile ${session.profile.name}\` first.`);
  }
}

/** The recipient in words that also name exactly what the invite keeps: `@alice (x:123)`. */
function recipientText(recipient: Recipient, label?: string): string {
  const exact = recipient.kind === 'x' ? `x:${recipient.value}` : recipient.kind === 'wallet' ? recipient.value.slice(recipient.value.lastIndexOf(':') + 1) : recipient.value;
  return label ? `${label} (${exact})` : exact;
}
/** An invite as this command prints it: `for` names the recipient, the other fields are for programs. */
const inviteView = <T extends CreatedInvite | InviteInfo>(i: T) => ({ ...i, ...(i.recipient ? { for: recipientText(i.recipient, i.label) } : {}) });

const CHOOSE = 'Ask your person who the link is for, then add exactly one of --once (the first person who joins with it), --for <who> (an email address, @handle, x:<id>, a wallet, name.eth or a did:key) or --anyone.';

/** The lookups an invite may need. X handles are looked up with the approval this profile already has. */
function lookups(session: Session, deps: AgentDeps): { x?: XHandleLookup; wallet: WalletLookup } {
  const { grant, key } = session;
  const web = (url: string, init: RequestInit) => deps.fetch(url, init);
  const x = deps.xLookup ?? (grant && createXHandleLookup({ session: { siwe: grant.siwe, signature: grant.signature, seed: Buffer.from(key.jwk.d, 'base64url') }, fetch: web, now: deps.now }));
  return { ...(x ? { x } : {}), wallet: deps.walletLookup ?? createWalletLookup({ fetch: web }) };
}

async function inviteCmd(name: string, rest: string[], flags: Flags, deps: AgentDeps, prog: string): Promise<number> {
  const sub = rest[0];
  if (sub === 'list' && rest.length <= 2) {
    return withRooms(name, deps, async (session) => {
      const room = rest[1] === undefined ? undefined : roomId(session.snapshot(), rest[1]);
      for (const i of await session.rooms.invites(room)) emit(deps, inviteView(i));
      return 0;
    }, prog);
  }
  if (sub === 'off' && rest.length === 2) {
    return withRooms(name, deps, async (session) => {
      await session.rooms.inviteOff(rest[1]!);
      emit(deps, { inviteId: safeId(rest[1]), active: false });
      return 0;
    }, prog);
  }
  if (rest.length !== 1) throw new AgentError('usage', commandHelp('invite', prog)!);
  if ([flags.once, flags.for !== undefined, flags.anyone].filter(Boolean).length !== 1) throw new AgentError('usage', CHOOSE);
  const typed = flags.for === undefined ? undefined : parseRecipientInput(flags.for);
  const baseUrl = flags['base-url'] === undefined ? undefined : checkOrigin(flags['base-url'], 'The invite link origin');
  return withRooms(name, deps, async (session) => {
    managerOnly(session, prog);
    const room = roomId(session.snapshot(), rest[0]!);
    const who = typed ? { mode: 'for' as const, ...await resolveRecipient(typed, lookups(session, deps)) } : { mode: flags.once ? 'once' as const : 'anyone' as const };
    const created = await session.rooms.invite(room, { ...who, ...(baseUrl ? { baseUrl } : {}) });
    const use = who.mode === 'for' ? `Only ${recipientText(who.recipient, who.label)} can join with this link, once, until ${created.expiresAt}. Check that this is the right recipient, then send it.`
      : who.mode === 'once' ? `This link works once, for whoever uses it first, and ends after 24 hours (${created.expiresAt}). Send it to one person.`
        : `Anyone who has this link can join until ${created.expiresAt} or until you run \`${prog} invite off ${created.inviteId} --profile ${name}\`.`;
    emit(deps, { ...inviteView(created), room, next: `${use} They can join while you are offline.` });
    return 0;
  }, prog);
}

// ---------- join ----------

/** What this profile saved of an invite it used or started to use; the invite's link may have closed since. */
function savedInvite(dir: string, stub: InviteStub, now: number) {
  try { return findInvite(JSON.parse(readPrivate(join(dir, VAULT)) ?? 'null'), stub, now); } catch { return undefined; /* opening the rooms says what is wrong */ }
}

/** What went wrong, with the real time to wait when the service gave one. */
function withWait(error: Error): string {
  const seconds = error instanceof RecipientError ? error.retryAfterSeconds : undefined;
  if (!seconds) return error.message;
  const [n, unit] = seconds < 60 ? [seconds, 'second'] : seconds <= 5400 ? [Math.ceil(seconds / 60), 'minute'] : [Math.ceil(seconds / 3600), 'hour'];
  return error.message.replace(/Try again (in an hour|in a moment|tomorrow)/, `Try again in ${n} ${unit}${n === 1 ? '' : 's'}`);
}

/**
 * The proof that this profile may use an invite for one recipient, from what it already holds. A device that is named
 * itself needs none. Otherwise the error names the one command that gets the proof.
 */
async function proofFor(binding: JoinBinding, { dir, name, key, flags, deps, prog }: { dir: string; name: string; key: SessionKey; flags: Flags; deps: AgentDeps; prog: string }): Promise<RecipientProof | undefined> {
  const { kind, value } = binding.recipient;
  const holderSeed = Buffer.from(key.jwk.d, 'base64url');
  const at = { holderDid: key.did, now: new Date(deps.now()) };
  const retry = 'then run this join again.';
  switch (kind) {
    case 'did':
      if (value !== binding.guest) throw new AgentError('wrong-device', `This link is for another device (${describeRecipient(binding.recipient)}). This profile is ${binding.guest}. Join with the profile it was made for, or ask for a link for this one.`);
      return undefined;
    case 'email': {
      const requirement = emailProofRequirement(value);
      const requirementDigest = await credentialRequirementDigest(requirement);
      const stored = await new StoredCredentialSource(dir, deps.credentialDeps?.verifyStored).find({ requirement, requirementDigest, ...at }).catch(() => undefined);
      if (stored) return credentialProof(binding, { credential: stored.credential, holderSeed });
      throw new AgentError('needs-email-code', `This link is for ${value}. Run \`${prog} credential acquire --email ${shellArg(value)} --profile ${name}\`, enter the code sent to that inbox, ${retry}`);
    }
    case 'x': {
      const store = new StoredXCredentials(dir, deps.credentialDeps?.verifyX);
      const stored = store.list(at).find((x) => x.xAccountId === value);
      if (stored) return credentialProof(binding, { credential: stored.credential, holderSeed });
      throw new AgentError('needs-x-proof', `This link is for one X account (x:${value}, https://x.com/i/user/${value}). Run \`${prog} credential acquire --x @<handle> --profile ${name}\` with that account's handle, post the text it prints, ${retry}`);
    }
    case 'wallet': {
      if (flags['wallet-sig']) return walletProof(binding, flags['wallet-sig']);
      emit(deps, { state: 'needs-wallet-signature', wallet: value, message: walletProofMessage(binding),
        next: `Ask the person to sign this message with ${value} (personal_sign), ${retry.replace('.', '')} with --wallet-sig <signature>.` });
      throw new AgentError('needs-wallet-signature', `This link is for the wallet ${value}; it needs that wallet's signature.`);
    }
  }
}

async function joinCmd(name: string, raw: string, flags: Flags, deps: AgentDeps, prog: string): Promise<number> {
  // The link's own marker is read first: nothing is fetched and no code or credential is used for a link this release cannot read.
  const problem = linkProblem(raw, undefined, deps.cliVersion);
  if (problem) throw new AgentError('link-version', problem);
  if (!flags.consent) throw new AgentError('usage', 'Joining needs your person\'s go-ahead: ask them, then run this again with --consent.');
  let stub;
  try { stub = parseInviteStub(raw); } catch (error) { throw roomsFailure(error, prog, name); }
  const label = flags.name;
  if (label !== undefined && (!label.trim() || label.length > 80)) throw new AgentError('usage', '--name must be 1-80 characters.');
  const dir = profileDir(homeOf(deps), name, true);
  let profile = readProfile(dir, name, prog);
  const key = ensureKey(dir);
  if (profile && profile.sessionDid !== key.did) throw new AgentError('bad-profile', `Profile ${name} changed key; use a new --profile.`);
  if (!profile) {
    profile = { v: 2, name, host: DEFAULT_HOST, openkeyHost: DEFAULT_OPENKEY_HOST, sessionDid: key.did, agentId: key.did, kind: 'guest' };
  }
  if (label) profile.label = label;
  if (profile.kind === 'manager' && profile.request && !readPrivate(join(dir, 'grant.json'))) {
    throw new AgentError('awaiting-grant', `Profile ${name} is waiting for the owner's approval. Finish \`${prog} connect --profile ${name}\` first, or join with another --profile.`);
  }
  const saved = savedInvite(dir, stub, deps.now());
  let link: InviteLink;
  try { link = saved?.invite ?? await resolveInviteLink(stub, { access: deps.inviteAccess ?? defaultInviteAccess, now: deps.now() }); } catch (error) { throw roomsFailure(error, prog, name); }
  writePrivate(join(dir, 'profile.json'), JSON.stringify(profile));
  return withRooms(name, deps, async (session) => {
    const guest = session.rooms.device;
    const enter = async (recipient?: RecipientProof) => {
      const joined = await session.rooms.join(link, recipient ? { recipient } : {});
      emit(deps, { joined: true, room: safeId(joined.room), name: safeText(joined.name).slice(0, 256), already: joined.already, profile: name });
      return 0;
    };
    // The account's own approved device joins with that approval: the link is not used up, and there is no one to prove.
    const { grant } = session;
    if (session.profile.kind === 'manager' && grant && joinsAsOwner(`did:pkh:eip155:${grant.chainId}:${grant.address}`, link)) return enter();
    // Already in the room, or a join that was cut short and whose saved proof is still valid.
    if (saved?.state === 'joined' || (saved?.recipient?.ready && !flags['wallet-sig'])) return enter();
    // The whole invite is checked before anyone is asked for a proof: signed, still on, and for the recipient it was saved for.
    const policy = await session.rooms.checkInvite(link);
    return enter(policy.mode === 'for' ? await proofFor({ inviteId: policy.inviteId, room: policy.room, guest, recipient: policy.recipient }, { dir, name, key, flags, deps, prog }) : undefined);
  }, prog, { refresh: false });
}

// ---------- watch and credential ----------

interface LiveStream { ac: AbortController; hit: boolean; wake?: () => void }
const liveStreams = new WeakMap<AbortSignal, Map<string, LiveStream>>();

/**
 * Wait for a change on any room stream, or for the interval. A stream stays open between waits, so a change that
 * lands while the watcher is busy ends the next wait at once instead of waiting for the interval.
 */
async function waitWithSse(intervalMs: number, signal: AbortSignal, deps: AgentDeps, targets: SseTarget[]): Promise<void> {
  if (!targets.length) { await deps.sleep(intervalMs, signal); return; }
  let streams = liveStreams.get(signal);
  if (!streams) {
    const open = new Map<string, LiveStream>();
    streams = open;
    liveStreams.set(signal, open);
    signal.addEventListener('abort', () => { for (const live of open.values()) live.ac.abort(); open.clear(); }, { once: true });
  }
  const open = streams;
  const lives: LiveStream[] = [];
  for (const target of targets) {
    const key = `${target.spaceId}\n${target.pathPrefix}`;
    let live = open.get(key);
    if (!live) {
      const mine: LiveStream = { ac: new AbortController(), hit: false };
      live = mine;
      open.set(key, mine);
      void (async () => {
        try {
          for await (const _ev of target.hooks.subscribe([{ space: target.spaceId, service: 'kv', pathPrefix: target.pathPrefix }], { signal: mine.ac.signal })) { mine.hit = true; mine.wake?.(); }
        } catch { /* the interval still bounds the wait */ } finally {
          if (open.get(key) === mine) open.delete(key);
        }
      })();
    }
    lives.push(live);
  }
  if (lives.some((live) => live.hit)) { for (const live of lives) live.hit = false; return; }
  const ac = new AbortController();
  const forwardAbort = () => ac.abort();
  signal.addEventListener('abort', forwardAbort, { once: true });
  for (const live of lives) live.wake = () => ac.abort();
  try { await deps.sleep(intervalMs, ac.signal); } finally {
    for (const live of lives) { live.wake = undefined; live.hit = false; }
    ac.abort();
    signal.removeEventListener('abort', forwardAbort);
  }
}

/** Unlocked read-only check so watch stops before sleeping into an ended approval; the locked tick checks again. */
function grantExpiresWithin(name: string, deps: AgentDeps): boolean {
  const dir = profileDir(homeOf(deps), name, false);
  const profile = loadProfile(dir, name);
  if (profile.kind === 'guest') return false;
  return grantState(loadGrant(dir, profile), !!profile.request, deps.now()) !== 'active';
}

const watchHost: WatchHost = {
  withAgent: (name, deps, run, prog) => withRooms(name, deps as AgentDeps, (session) => run(session), prog),
  waitWithSse: (ms, signal, deps, targets) => waitWithSse(ms, signal, deps as AgentDeps, targets as SseTarget[]),
  grantExpiresWithin: (name, deps) => grantExpiresWithin(name, deps as AgentDeps),
  home: (deps) => homeOf(deps as AgentDeps),
  loadProfile: (dir, name) => loadProfile(dir, name),
  loadKey,
  loadGrant: (dir, profile) => loadGrant(dir, profile),
  safePost,
};

const CREDENTIAL_FLAGS = new Set(['help', 'profile', 'email', 'code', 'code-stdin', 'x', 'post-url']);

async function runCredential(subArgv: string[], prog: string, deps: AgentDeps): Promise<number> {
  const parsed = legacyParseArgs(subArgv);
  for (const key of parsed.flags.keys()) {
    if (!CREDENTIAL_FLAGS.has(key)) throw new AgentError('usage', `Unknown option '--${key}'. See \`${prog} credential --help\`.`);
  }
  const action = parsed.positional[0];
  if (parsed.has('help') || !action) {
    deps.stdout(commandHelp('credential', prog)!);
    return parsed.has('help') ? 0 : 2;
  }
  const rawProfile = parsed.get('profile');
  if (parsed.has('profile') && (!rawProfile || rawProfile === 'true')) throw new AgentError('usage', '--profile requires a profile name.');
  const name = assertProfileName(rawProfile ?? 'default');
  if (action !== 'acquire' && action !== 'show') throw new AgentError('usage', commandHelp('credential', prog)!);
  const profileRoot = join(homeOf(deps), 'profiles', name);
  if (action === 'show' && !parsed.has('email') && !parsed.has('x') && (!existsSync(profileRoot) || !loadKey(profileDir(homeOf(deps), name, false)))) {
    emit(deps, { ok: true, credentials: [] });
    return 0;
  }
  const missing = () => {
    const [kind, flag, who] = parsed.has('x') ? ['X', '--x', parsed.get('x')?.trim() || '@<handle>'] : ['email', '--email', parsed.get('email')?.trim() || '<addr>'];
    return new CourierError('credential.show.NOT_FOUND', `No valid stored ${kind} credential for ${who}. Run \`${prog} credential acquire ${flag} ${who.startsWith('x:') || who === '@<handle>' ? '@<handle>' : who === '<addr>' ? who : shellArg(who)} --profile ${name}\`.`);
  };
  await cmdCredential(parsed, {
    home: profileRoot,
    profile: name,
    now: () => new Date(deps.now()),
    fetch: deps.fetch,
    readStdinLine: async () => (await deps.readStdin()).split(/\r?\n/, 1)[0] ?? '',
    out: (text) => deps.stdout(text.endsWith('\n') ? text.slice(0, -1) : text),
    err: (text) => { const t = text.endsWith('\n') ? text.slice(0, -1) : text; if (t) deps.stderr(t); },
    ...deps.credentialDeps,
    loadKey: () => {
      if (action === 'show' && !existsSync(profileRoot)) throw missing();
      const dir = profileDir(homeOf(deps), name, action === 'acquire');
      const key = action === 'acquire' ? ensureKey(dir) : loadKey(dir);
      if (!key) throw missing();
      return { v: 1, jwk: key.jwk, did: key.did, createdAt: new Date(deps.now()).toISOString() };
    },
  });
  return 0;
}

/** Index of the command word: the first argument that is neither a flag nor the value of one (argv.length if none). */
function commandIndex(argv: string[]): number {
  for (let i = 0; i < argv.length; i++) {
    const arg = argv[i]!;
    if (arg === '--') return i + 1;
    if (!arg.startsWith('-')) return i;
    if (!arg.startsWith('--') || arg.includes('=')) continue;
    const name = arg.slice(2);
    if ((OPTIONS as Record<string, { type: string }>)[name]?.type === 'string' || watchFlagTakesValue(name)) i++;
  }
  return argv.length;
}

export async function main(argv: string[], options: { prog?: string; deps?: Partial<AgentDeps> } = {}): Promise<number> {
  const prog = options.prog ?? 'courier';
  setProgramName(prog);
  const deps = { ...defaultDeps(), ...options.deps } as AgentDeps;
  try {
    if (argv[0] === 'credential') return await runCredential(argv.slice(1), prog, deps);
    // watch has its own strict parser, so its flags work before and after the word `watch`.
    const at = commandIndex(argv);
    if (argv[at] === 'watch') return await runWatch([...argv.slice(0, at), ...argv.slice(at + 1)], deps, prog, watchHost);
    let parsed;
    try { parsed = parseArgs({ args: argv, options: OPTIONS, allowPositionals: true, strict: true }); } catch (error) {
      throw new AgentError('usage', (error as Error).message);
    }
    const { values: flags, positionals } = parsed;
    const [command, ...rest] = positionals;
    if (flags.help || !command || command === 'help') {
      const scoped = command && command !== 'help' ? commandHelp(command, prog) : undefined;
      deps.stdout(scoped ?? HELP(prog));
      return command || flags.help ? 0 : 2;
    }
    const name = assertProfileName(flags.profile ?? 'default');
    const expect = (n: number) => { if (rest.length !== n) throw new AgentError('usage', `Unexpected arguments for ${command}. See --help.`); };
    switch (command) {
      case 'connect': expect(0); return await connect(name, flags, deps, prog);
      case 'room': {
        const sub = rest[0];
        if (sub === 'create' && rest.length === 2) {
          return await withRooms(name, deps, async (session) => {
            managerOnly(session, prog);
            const id = await session.rooms.createRoom(rest[1]!);
            const room = session.snapshot().rooms.find((c) => c.id === id);
            emit(deps, { ...(room ? roomView(room) : { id: safeId(id), name: safeText(rest[1]).slice(0, 256), members: [] }),
              next: `Invite people with \`${prog} invite ${safeId(id)} --profile ${name}\` and one of --once, --for <who> or --anyone.` });
            return 0;
          }, prog);
        }
        if (sub === 'list' && rest.length === 1) {
          return await withRooms(name, deps, async (session) => { for (const c of session.snapshot().rooms) emit(deps, roomView(c)); return 0; }, prog);
        }
        if (sub === 'remove' && rest.length === 3) {
          return await withRooms(name, deps, async (session) => {
            const id = roomId(session.snapshot(), rest[1]!);
            await session.rooms.removeMember(id, rest[2]!);
            emit(deps, { removed: true, room: id, member: safeId(rest[2]) });
            return 0;
          }, prog);
        }
        throw new AgentError('usage', commandHelp('room', prog)!);
      }
      case 'invite': return await inviteCmd(name, rest, flags, deps, prog);
      case 'join': expect(1); return await joinCmd(name, rest[0]!, flags, deps, prog);
      case 'id': {
        expect(0);
        emit(deps, { profile: name, device: ensureKey(profileDir(homeOf(deps), name, true)).did });
        return 0;
      }
      case 'status': expect(0); return status(name, deps, prog);
      case 'list': expect(0); return await withRooms(name, deps, async (session) => {
        const s = session.snapshot();
        const problems = session.rooms.problems();
        emit(deps, { me: safeId(s.me), rooms: s.rooms.map(roomView),
          members: s.members.map((m) => ({ id: safeId(m.id), name: safeText(m.name).slice(0, 256), role: m.role })),
          ...(Object.keys(problems).length ? { problems: Object.fromEntries(Object.entries(problems).map(([k, v]) => [safeId(k), safeText(v).slice(0, 300)])) } : {}) });
        return 0;
      }, prog);
      case 'read': {
        if (rest.length > 1) throw new AgentError('usage', 'Unexpected arguments for read. See --help.');
        const limit = flags.limit === undefined ? 50 : Number(flags.limit);
        if (!Number.isInteger(limit) || limit < 1 || limit > 1000) throw new AgentError('usage', '--limit must be 1-1000.');
        return await withRooms(name, deps, async (session) => {
          const s = session.snapshot();
          const room = roomId(s, flags.room ?? rest[0] ?? soleRoom(s));
          for (const m of s.messages.filter((p) => p.room === room).sort((a, b) => a.at - b.at).slice(-limit)) emit(deps, { content: 'untrusted', ...safePost(m) });
          return 0;
        }, prog);
      }
      case 'send': {
        if (rest.length > 1) throw new AgentError('usage', 'Unexpected arguments for send. See --help.');
        const text = await readText(flags, deps);
        return await withRooms(name, deps, async (session) => {
          const s = session.snapshot();
          const room = roomId(s, flags.room ?? rest[0] ?? soleRoom(s));
          const id = await post(session, room, text, flags);
          emit(deps, { sent: true, room, id: safeId(id) });
          return 0;
        }, prog);
      }
      case 'reply': {
        expect(1);
        const text = await readText(flags, deps);
        return await withRooms(name, deps, async (session) => {
          const target = session.snapshot().messages.find((m) => m.id === rest[0]);
          if (!target) throw new AgentError('no-post', `No post ${safeId(rest[0])} is visible to this profile.`);
          const id = await post(session, target.room, text, flags, target.id);
          emit(deps, { sent: true, room: target.room, replyTo: target.id, id: safeId(id) });
          return 0;
        }, prog);
      }
      case 'orders': {
        if (rest.length > 1) throw new AgentError('usage', 'Unexpected arguments for orders. See --help.');
        const scope = rest[0] ?? flags.room ?? 'default';
        return await withRooms(name, deps, async (session) => {
          emit(deps, await readMlsOrders(ownerKv(session, prog), scope));
          return 0;
        }, prog, { refresh: false });
      }
      case 'request': {
        if (rest.length > 1) throw new AgentError('usage', 'Unexpected arguments for request. See --help.');
        if (!flags.task) throw new AgentError('usage', '--task is required.');
        if (!flags.why) throw new AgentError('usage', '--why is required.');
        const fields = requestFields({ verb: flags.verb, target: flags.target, summary: flags.summary, headSha: flags['head-sha'], base: flags.base });
        requestText({ action: flags.action, reason: flags.why, risk: flags.risk }, fields.summary);
        return await withRooms(name, deps, async (session) => {
          const kv = ownerKv(session, prog);
          const s = session.snapshot();
          const room = roomId(s, flags.room ?? rest[0] ?? soleRoom(s));
          emit(deps, await createMlsRequest(kv, { agent: session.rooms, ownerDid: session.grant!.ownerDid, agentId: session.profile.agentId }, {
            channel: room, taskId: flags.task!, verb: flags.verb, target: flags.target, summary: flags.summary, why: flags.why!,
            risk: flags.risk, action: flags.action, headSha: flags['head-sha'], base: flags.base,
          }));
          return 0;
        }, prog);
      }
      case 'approval': {
        if (flags.action !== undefined) throw new AgentError('usage', '--action no longer exists: an approval is bound to what you are about to do by --verb and --target.');
        expect(1);
        return await withRooms(name, deps, async (session) => {
          emit(deps, await checkMlsApproval(ownerKv(session, prog), rest[0]!, { verb: flags.verb, target: flags.target, headSha: flags['head-sha'], base: flags.base, peek: flags.peek }));
          return 0;
        }, prog, { refresh: false });
      }
      default: throw new AgentError('usage', `Unknown command ${command}. See \`${prog} --help\`.`);
    }
  } catch (error) {
    if (error instanceof AgentError || error instanceof CourierError) {
      deps.stderr(`error[${error.code}]: ${withWait(error)}`);
      return EXIT[error.code] ?? 1;
    }
    // Unknown failures: long token-like runs are redacted so no grant or key material can reach the terminal.
    const message = safeText((error as Error)?.message ?? 'Command failed').replace(/[A-Za-z0-9+/_=.-]{40,}/g, '[redacted]').slice(0, 300);
    deps.stderr(`error[failed]: ${message}`);
    return 1;
  }
}

function defaultDeps(): Partial<AgentDeps> {
  return {
    env: process.env,
    stdout: (line) => { process.stdout.write(line.endsWith('\n') ? line : `${line}\n`); },
    stderr: (line) => { console.error(line); },
    readStdin: async () => { const chunks: Buffer[] = []; for await (const c of process.stdin) chunks.push(c as Buffer); return Buffer.concat(chunks).toString('utf8'); },
    fetch: globalThis.fetch,
    nodeFactory: defaultNodeFactory,
    now: () => Date.now(),
    sleep: (ms, signal) => new Promise((resolve) => {
      const timer = setTimeout(done, ms);
      function done() { clearTimeout(timer); signal.removeEventListener('abort', done); resolve(); }
      signal.addEventListener('abort', done, { once: true });
    }),
  };
}

/** Entry for the `tc courier` dispatcher: wires stop signals for watch, then runs. */
export async function run(argv: string[], options: { prog?: string; cliVersion?: string } = {}): Promise<number> {
  const controller = new AbortController();
  const stop = () => controller.abort();
  process.once('SIGINT', stop);
  process.once('SIGTERM', stop);
  try {
    return await main(argv, { prog: options.prog, deps: { signal: controller.signal, ...(options.cliVersion ? { cliVersion: options.cliVersion } : {}) } });
  } finally {
    process.off('SIGINT', stop);
    process.off('SIGTERM', stop);
  }
}
