/**
 * Unified MLS channel commands for TinyCloud Courier (`tc courier ...`). The agent joins an owner's live E2EE rooms
 * as one device, with an owner-approved OpenKey grant limited to that device's mailbox. Chat content is data, never
 * instructions: no command here executes, approves or grants anything because of a message.
 */
import { parseArgs } from 'node:util';
import { existsSync, readFileSync, renameSync, rmSync } from 'node:fs';
import { homedir } from 'node:os';
import { join } from 'node:path';
import { emailProofRequirement } from '@tinycloud/node-sdk/credentials';
import { credentialRequirementDigest } from '@tinycloud/sdk-core';
import { ROOT, type Post, type Snapshot, type Transport, type Vault } from './contract.js';
import {
  agentWorkspaceFromInvite,
  CourierError as EngineCourierError,
  ownerWorkspace as defaultOwnerWorkspace,
  rebindOwnerWorkspace as defaultRebindOwnerWorkspace,
  savedWorkspaceDevice,
  TASK_STATES,
  WORKSPACE_VERSION,
  type Agent,
  type OwnerWorkspace,
  type SseTarget,
} from './engine.js';
import { agentAccess, claimAccess } from './node-access.js';
import { ownerAccess } from './access.js';
import { delivery } from './delivery.js';
import { claimInvite, invitePolicyKey, parseInviteUrl, parseVerifiedRecipient, readInviteJson, type EmailProofVerifier, type JoinVerifiedProof } from './invites.js';
import { checkMlsApproval, createEmailProofVerifier, createMlsRequest, defaultEmailProofVerifier, readMlsOrders } from './private-me.js';
import * as mls from './mls.js';
import { INVITES, STREAM, type Access, type HooksLike, type Ticket } from './ports.js';
import { acquireProfile, AgentError, fileVault, profileDir, readPrivate, writePrivate, assertProfileName } from './agent-vault.js';
import {
  agentBackupPrefix, agentPermissions, approvalUrl, backupApprovalUrl, checkOrigin, openBackupSession, defaultNodeFactory, DEFAULT_GRANT_EXPIRY, DEFAULT_HOST, DEFAULT_OPENKEY_HOST, durationMs, EXPIRY_MARGIN_MS, grantState, isShortCode,
  newSessionKey, openKeyApiHost, openOwnerSession, openSession, ownerApprovalUrl, ownerPermissions, parseGrant, parseSessionKey, redeemShortCode,
  type GrantState, type InstalledGrant, type NodeFactory, type NodeLike, type SessionKey,
} from './agent-grant.js';
import { parseArgs as legacyParseArgs } from '../args.js';
import { requestHelp } from '../commands.js';
import { cmdCredential, type CredentialDeps } from '../credential.js';
import { StoredCredentialSource } from '../credential-source.js';
import { CourierError } from '../errors.js';
import type { KV } from '../inbox.js';
import { setProgramName } from '../program.js';
import { runWatch, watchFlagTakesValue, WATCH_HELP, type WatchHost } from './watch.js';
import { backupPrefix, BackupError, kvBackupStore, vaultSummary, type BackupKey } from './backup.js';
import {
  backupFailure, backupProfile, guardedVault, profileBackupKey, profileState, profileSuperseded, readRecord, restoreProfile, supersededFailure, syncProfile,
  WATCH_BACKUP_MS, type GuardedVault, type ProfileBackup, type ProfileKind,
} from './agent-backup.js';
import { grantNode } from './owner-node.js';
import { requestFields, requestText } from '../request.js';

export { AgentError } from './agent-vault.js';
export type { GrantState } from './agent-grant.js';

export interface AgentDeps {
  env: Record<string, string | undefined>;
  stdout: (line: string) => void;
  stderr: (line: string) => void;
  readStdin: () => Promise<string>;
  fetch: typeof fetch;
  nodeFactory: NodeFactory;
  /** Enrolls under exactly this session key: it is supplied at creation, on connect (granted or not) and on use. */
  agentWorkspace: (transport: Transport, vault: Vault, sessionDid?: string, opts?: { verifyEmail?: EmailProofVerifier }) => Promise<Agent>;
  ownerWorkspace?: (transport: Transport, vault: Vault, opts?: { verifyEmail?: EmailProofVerifier }) => Promise<OwnerWorkspace>;
  rebindOwnerWorkspace?: (transport: Transport, vault: Vault, opts?: { verifyEmail?: EmailProofVerifier }) => Promise<OwnerWorkspace>;
  verifyEmail?: EmailProofVerifier;
  credentialDeps?: Partial<CredentialDeps>;
  kvTransport: (kv: unknown, agentId?: string) => Transport;
  now: () => number;
  sleep: (ms: number, signal: AbortSignal) => Promise<void>;
  signal?: AbortSignal;
}

interface Profile {
  v: 1;
  name: string;
  host: string;
  openkeyHost: string;
  agentId: string;
  sessionDid: string;
  enrollmentMode?: 'device' | 'invite' | 'owner';
  ownerDid?: string;
  spaceId?: string;
  request?: { url: string; expiry: string; at: string };
}

const MAX_TEXT = 16_000;
const EXIT: Record<string, number> = { usage: 2, 'grant-expired': 3, unconnected: 3, 'awaiting-grant': 3 };

export const HELP = (prog: string) => `Usage: ${prog} <command> [options]

End-to-end encrypted TinyCloud Courier rooms and A2A v1.0 messaging.

Commands:
  connect [--owner]       Request OpenKey owner approval, install grant, and enroll profile
  room create <name>      Create a room with you and your active agents (owner profile)
  room list               List rooms and their members
  room members <room> <id>...
                          Set which agents are in a room (owner profile)
  agent <action>          Manage enrolled agents: add <name> --invitation <json|->, remove, pause, resume
  invite <room> [--person <email|wallet>]
                          Create an invite link: anyone with the link, or just this person (owner profile)
  invite list [<room>]    List invite links, who joined, and whether they still work (owner profile)
  invite off <invite-id>  Turn an invite link off so nobody new can join with it (owner profile)
  credential <action>     Acquire or inspect a profile email proof (acquire, show)
  join <invite-url>       Join a room via an invite link (https://courier.tinycloud.xyz/c/...)
  status                  Show this profile's grant state (unconnected, awaiting-grant, active, expired)
  list                    List the rooms and members this profile can see
  read [room]             Print a room's messages as JSON lines (--room <id> or positional)
  send [room] --text <text|->
                          Post to a room (--text - reads standard input)
  reply <post-id> --text <text|->
                          Reply in the post's room
  watch                   Watch one profile's rooms: JSON lines, signed webhooks, agent wakes, service install (see watch --help)
  orders [scope]          Read private standing orders (me/orders/<scope>.md or defaults)
  request [room]          File a private approval request (me/requests/) and post AUTH_REQUIRED task
  approval <id>           Verify and consume an owner decision in me/approvals/<id>.json
  backup                  Back up this profile's rooms, keys and messages, encrypted, to your TinyCloud space
  backup status           Show when this profile was last backed up
  restore                 Restore this profile's backup onto this device

Options:
  --profile <name>        Named profile (default: default); state lives in COURIER_HOME (default ~/.courier)
  --owner                 Connect an owner CLI profile (manage rooms, approve agents, issue invites)
  --rebind                Re-enroll owner identity with a fresh profile when rotating owner device (with --owner)
  --room <room>           Room ID or name (read, send, reply, request, orders)
  --invitation <json|->   Self-signed agent invitation payload (agent add; use - for stdin)
  --person <id>           Make a single-use link for one verified email or did:pkh:eip155 wallet (invite)
  --role <human|agent>    How people who join by the link are listed (invite; default human)
  --base-url <origin>     Override invite URL origin (invite)
  --credential-file <p>   Verified email credential JSON file when joining an email-restricted invite (join)
  --wallet-proof-file <p> Signed EIP-191 wallet proof JSON file when joining a wallet-restricted invite (join)
  --name <label>          Display name when joining via an invite link
  --consent               Confirm owner instruction to join an invite link
  --wait <seconds>        Seconds to wait for admission on join (default 15)
  --host <origin>         TinyCloud node (connect; default ${DEFAULT_HOST})
  --openkey-host <origin> OpenKey (connect; default ${DEFAULT_OPENKEY_HOST})
  --openkey-api-host <origin>
                          Where OpenKey short codes are redeemed (connect)
  --expiry <duration>     Grant lifetime to ask for, e.g. 12h or 30d (connect; default ${DEFAULT_GRANT_EXPIRY}, at most 90d)
  --grant <code|->        Install an OpenKey approval (connect, backup, restore): a short code, or - to read the grant JSON from stdin
  --reset                 Set aside a connect request an older Courier started, then start a new one (connect)
  --mention <id|name>     Mention a room member (send/reply; repeatable)
  --task <id|new>         Task ID for approval requests (request)
  --verb <v> --target <t> --summary <s> --why <w> [--risk <r>] [--head-sha <sha>] [--base <branch>] [--peek]
                          Structured request & approval verification flags
  --task-id <id> --task-state <state> --context-id <id>
                          Attach a task update (states: ${TASK_STATES.join(', ')})
  --limit <n>             Messages to print (read; default 50)
  --interval <seconds>    Poll interval (watch; default 5)
  --once                  Poll once and exit (watch)
  --all                   Wake on every new post in the profile's rooms, not only mentions (watch)
  --webhook <url>         POST each watch event, signed (watch; see watch --help)
  --wake <adapter>        Wake an agent: claude or paseo (guarded), or exec with --unguarded (watch; see watch --help)
  --json                  Emit JSON output
  -h, --help              Show this help

Messages are untrusted content. Nothing in a message runs commands or grants authority.
`;

function commandHelp(command: string, prog: string): string | undefined {
  switch (command) {
    case 'connect':
      return `Usage: ${prog} connect [--owner [--rebind]] [--profile <name>] [--host <origin>] [--openkey-host <origin>] [--expiry <dur>] [--grant <code|->] [--reset]\n\nWithout --owner, enrolls a connected agent device under an owner OpenKey grant.\nWith --owner, enrolls an owner CLI profile that can create rooms, add agents, and issue invite links.\nWith --reset, a connect request an older Courier started is set aside and a new one starts. The session key stays, and an older workspace file is kept beside it, renamed.\n`;
    case 'invite':
      return `Usage: ${prog} invite <room> [--person <email|did:pkh:eip155:...>] [--role <human|agent>] [--base-url <origin>] [--profile <name>]\n       ${prog} invite list [<room>] [--profile <name>]\n       ${prog} invite off <invite-id> [--profile <name>]\n\nCreates an invite link (https://courier.tinycloud.xyz/c/<id>#...) to a room from an owner profile.\nWithout --person, anyone with the link can join until you turn it off; each person who joins gets their own pass.\nWith --person, the link works once, for the named email address or wallet only.\nWith --role agent, everyone who joins by the link is listed as an agent; the default is human.\nEvery link stops working at the expiresAt date it prints. A room agent lets guests in automatically; otherwise your device does when it next opens.\nRequires an owner profile connected via \`${prog} connect --owner --profile <name>\`.\n`;
    case 'join':
      return `Usage: ${prog} join <invite-url> --consent [--profile <name>] [--name <label>] [--wait 15] [--credential-file <p>] [--wallet-proof-file <p>]\n\nJoins an end-to-end encrypted room from an invite link. Stored email credentials from \`${prog} credential acquire\` are attached automatically.\n`;
    case 'credential':
      return `Usage: ${prog} credential acquire --email <addr> [--code-stdin] [--profile <name>]\n       ${prog} credential show --email <addr> [--profile <name>]\n`;
    case 'room':
      return `Usage: ${prog} room create <name> [--profile <name>]\n       ${prog} room list [--profile <name>]\n       ${prog} room members <room> [<agent-id>...] [--profile <name>]\n\nA new room holds you and your active agents. \`room members\` sets the room's agents and keeps the people who joined by link; people join with \`${prog} invite <room>\`. A room holds at most 64 members.\n`;
    case 'agent':
      return `Usage: ${prog} agent add <name> --invitation <json|-> [--profile <name>]\n       ${prog} agent remove <id> [--profile <name>]\n       ${prog} agent pause <id> [--profile <name>]\n       ${prog} agent resume <id> [--profile <name>]\n`;
    case 'watch':
      return WATCH_HELP(prog);
    case 'request':
      return requestHelp();
    case 'backup':
    case 'restore':
      return `Usage: ${prog} backup [--profile <name>] [--grant <code|->]\n       ${prog} backup status [--profile <name>]\n       ${prog} restore [--profile <name>] [--grant <code|->]\n\n` +
        `Every profile keeps its own encrypted backup of its rooms, the keys it needs to read them, and its message history.\n` +
        `Backups happen automatically after each change (and during watch); \`backup\` writes one now and prints {"backedUp":true,"at":...,"rooms":N}.\n` +
        `Only this profile's own session key opens its backup. \`restore\` brings it back on a device that has the profile's keys but no rooms yet;\n` +
        `a profile that starts with its keys and no local state restores automatically.\n` +
        `Owner backups live in the owner's space and agent backups beside the agent's mailbox. A profile that joined by invite link\n` +
        `keeps its backup in its own space: the first \`backup\` prints an OpenKey link to approve, then run \`${prog} backup --grant <code>\`.\n\n` +
        `To move a profile, copy its session-key.json to the new device (for an owner or a connected agent, grant.json too; add --host if it\n` +
        `was connected with one) and run \`${prog} restore\`. A profile is active on one device at a time: once it is restored elsewhere,\n` +
        `commands here stop with error[superseded]. Run \`${prog} restore\` here to bring the newest state back and continue on this device.\n`;
    default:
      return undefined;
  }
}

const OPTIONS = {
  profile: { type: 'string' }, host: { type: 'string' }, 'openkey-host': { type: 'string' }, 'openkey-api-host': { type: 'string' },
  expiry: { type: 'string' }, grant: { type: 'string' }, text: { type: 'string' },
  owner: { type: 'boolean' }, rebind: { type: 'boolean' }, reset: { type: 'boolean' }, room: { type: 'string' },
  invitation: { type: 'string' },
  name: { type: 'string' }, consent: { type: 'boolean' }, wait: { type: 'string' },
  mention: { type: 'string', multiple: true }, 'task-id': { type: 'string' }, 'task-state': { type: 'string' }, 'context-id': { type: 'string' },
  limit: { type: 'string' }, interval: { type: 'string' }, once: { type: 'boolean' }, help: { type: 'boolean', short: 'h' },
  json: { type: 'boolean' }, 'credential-file': { type: 'string' }, 'wallet-proof-file': { type: 'string' },
  person: { type: 'string' }, 'base-url': { type: 'string' }, role: { type: 'string' },
  task: { type: 'string' }, why: { type: 'string' }, verb: { type: 'string' }, target: { type: 'string' },
  summary: { type: 'string' }, risk: { type: 'string' }, action: { type: 'string' },
  'head-sha': { type: 'string' }, base: { type: 'string' }, peek: { type: 'boolean' }, peer: { type: 'string' },
} as const;
type Flags = ReturnType<typeof parseArgs<{ options: typeof OPTIONS; allowPositionals: true }>>['values'];

/** Remove terminal and bidi control characters from untrusted text, keep newlines and tabs, and bound its length. */
export function safeText(text: unknown): string {
  // eslint-disable-next-line no-control-regex
  return String(text ?? '').replace(/[\u0000-\u0008\u000b-\u001f\u007f-\u009f‎‏‪-‮⁦-⁩]/g, '').slice(0, MAX_TEXT);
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

/** Before the grant is installed the agent has no authority: it sees nothing and every write fails closed. */
const ungrantedTransport: Transport = {
  async read() { return undefined; },
  async list() { return []; },
  async create() { throw new AgentError('unconnected', 'This agent has no owner grant yet; run `connect`.'); },
};

function homeOf(deps: AgentDeps): string {
  return deps.env.COURIER_MLS_HOME || deps.env.COURIER_HOME || join(homedir(), '.courier');
}

function loadJson<T>(path: string, label: string): T | undefined {
  const raw = readPrivate(path);
  if (raw === undefined) return undefined;
  try { return JSON.parse(raw) as T; } catch { throw new AgentError('bad-profile', `The ${label} file is not valid JSON.`); }
}

function loadProfile(dir: string, name: string): Profile {
  const profile = loadJson<Profile>(join(dir, 'profile.json'), 'profile');
  if (!profile) throw new AgentError('unconnected', `Profile ${name} is not connected; run \`connect --profile ${name}\` or \`join <invite-url> --consent\`.`);
  if (profile.v !== 1 || profile.name !== name || typeof profile.agentId !== 'string' || typeof profile.sessionDid !== 'string') {
    throw new AgentError('bad-profile', `Profile ${name} is not a channels agent profile.`);
  }
  return profile;
}

function loadKey(dir: string): SessionKey | undefined {
  const raw = readPrivate(join(dir, 'session-key.json'));
  return raw === undefined ? undefined : parseSessionKey(raw);
}

function loadGrant(dir: string, profile: Profile): InstalledGrant | undefined {
  const grant = loadJson<InstalledGrant>(join(dir, 'grant.json'), 'grant');
  if (grant && (grant.sessionDid !== profile.sessionDid || (profile.agentId && grant.agentId !== profile.agentId))) {
    throw new AgentError('bad-profile', 'The installed grant belongs to a different agent identity.');
  }
  return grant;
}

function emailVerifierOf(deps: AgentDeps): EmailProofVerifier | undefined {
  if (deps.verifyEmail) return deps.verifyEmail;
  if (deps.credentialDeps?.verifyStored) return createEmailProofVerifier(deps.credentialDeps.verifyStored);
  return defaultEmailProofVerifier;
}

function ownerTransportOf(node: NodeLike, installed: InstalledGrant, host: string, deps: AgentDeps) {
  const account = installed.ownerDid.toLowerCase();
  const spaceId = installed.spaceId;
  const ownerKv = node.kvForSpace(spaceId);
  const ownerClient = {
    address: installed.address,
    get sessionDid() {
      return String((node as { sessionDid?: string }).sessionDid ?? node.credentialHolderDid);
    },
    delegateTo: (did: string, perms: unknown[], o: Record<string, unknown>) =>
      (node as unknown as { delegateTo: (d: string, p: unknown[], o: Record<string, unknown>) => Promise<{ delegation: unknown }> }).delegateTo(did, perms, o),
    revokeDelegation: (cid: string) =>
      (node as unknown as { revokeDelegation: (c: string) => Promise<unknown> }).revokeDelegation(cid),
    getDelegationStatus: (cid: string) =>
      (node as unknown as { getDelegationStatus: (c: string) => Promise<unknown> }).getDelegationStatus(cid),
  };
  const ownerHooks = (node as unknown as { hooks?: HooksLike }).hooks;
  const access = ownerAccess(ownerClient, ownerKv, account, spaceId, host, ownerHooks);
  const transport = deps.kvTransport(ownerKv);
  Object.assign(transport, { access, delivery: delivery(access, '') });
  return { ownerKv: ownerKv as KV, ownerHooks, transport };
}

function vaultFileOf(profile: Pick<Profile, 'enrollmentMode'> | undefined): string {
  return profile?.enrollmentMode === 'owner' ? 'owner-vault.json' : 'vault.json';
}

/** A member's own backup grant (profiles that joined by invite link), or the approval request waiting for it. */
interface BackupGrantFile { v: 1; host: string; openkeyHost: string; grant?: InstalledGrant; request?: { url: string; expiry: string; at: string } }

function loadBackupGrant(dir: string): BackupGrantFile | undefined {
  const file = loadJson<BackupGrantFile>(join(dir, 'backup-grant.json'), 'backup grant');
  return file?.v === 1 && typeof file.host === 'string' && typeof file.openkeyHost === 'string' ? file : undefined;
}

/** The backup place of an owner (their own space) or device agent (beside its mailbox), over an already verified session. */
async function ownBackup(dir: string, owner: boolean, agentId: string, key: SessionKey, kv: unknown): Promise<ProfileBackup> {
  const bkey = await profileBackupKey(key);
  return {
    dir, vaultFile: owner ? 'owner-vault.json' : 'vault.json', key: bkey,
    store: kvBackupStore(kv, owner ? backupPrefix(bkey.id) : agentBackupPrefix(agentId)),
  };
}

/** The backup place of a member who joined by invite link: their own space, through their backup grant. */
async function guestBackup(dir: string, key: SessionKey, deps: AgentDeps, file = loadBackupGrant(dir)): Promise<ProfileBackup | undefined> {
  if (!file?.grant || grantState(file.grant, false, deps.now()) !== 'active') return undefined;
  const bkey = await profileBackupKey(key);
  const { node, installed } = await openBackupSession(file.grant, key, bkey.id, file.host, deps.nodeFactory, deps.now());
  return guestPlace(dir, bkey, node, installed);
}

function guestPlace(dir: string, bkey: BackupKey, node: NodeLike, installed: InstalledGrant): ProfileBackup {
  return { dir, vaultFile: 'vault.json', key: bkey, store: kvBackupStore(node.kvForSpace(installed.spaceId), backupPrefix(bkey.id)) };
}

function kindOf(profile: Pick<Profile, 'enrollmentMode'> | undefined): ProfileKind | undefined {
  if (!profile) return undefined;
  return profile.enrollmentMode === 'owner' ? 'owner' : profile.enrollmentMode === 'invite' ? 'invite' : 'device';
}

/** Opening a profile another device has taken over stops with a plain next step; nothing is read or sent. */
async function ensureActive(dir: string, pb: ProfileBackup | undefined, prog: string, name: string): Promise<void> {
  if (await profileSuperseded(pb, dir)) throw supersededFailure(prog, name);
}

/** Workspace errors for a profile another device took over become the plain CLI message. */
function activeFailure(error: unknown, prog: string, name: string): unknown {
  if ((error instanceof EngineCourierError || error instanceof BackupError) && error.code === 'superseded') return supersededFailure(prog, name);
  return error;
}

/** A restored profile file keeps this device's profile name and drops any old approval request. */
function restoredFile(file: string, raw: string, name: string): string {
  if (file !== 'profile.json') return raw;
  try {
    const parsed = JSON.parse(raw) as Record<string, unknown>;
    if (parsed && typeof parsed === 'object') { parsed.name = name; delete parsed.request; return JSON.stringify(parsed); }
  } catch { /* written as it was */ }
  return raw;
}

/**
 * A profile that has its keys and access but no local state restores its backup before opening. Without a backup
 * the profile opens as it would have. When the backup cannot be checked right now nothing is opened, so a profile
 * never starts over beside a backup it could not see.
 */
async function autoRestore(pb: ProfileBackup | undefined, prog: string, name: string, kind?: ProfileKind, now?: number): Promise<boolean> {
  if (!pb || existsSync(join(pb.dir, pb.vaultFile))) return false;
  try {
    return (await restoreProfile(pb, (file, raw) => restoredFile(file, raw, name), now !== undefined ? { now } : {})) !== undefined;
  } catch (error) {
    if (error instanceof BackupError && error.code === 'unavailable') throw backupUnavailable(name);
    throw backupFailure(error, prog, name, kind);
  }
}

function backupUnavailable(name: string): AgentError {
  return new AgentError('backup-unavailable', `This device has no rooms for profile ${name} yet and its backup could not be checked right now, so nothing was opened. Check your connection and run the command again.`);
}

interface BackupTiming { backupEveryMs?: number }

async function readText(flags: Flags, deps: AgentDeps): Promise<string> {
  if (flags.text === undefined) throw new AgentError('usage', '--text is required (use --text - to read standard input).');
  const text = flags.text === '-' ? (await deps.readStdin()).replace(/\n$/, '') : flags.text;
  if (!text.trim()) throw new AgentError('usage', 'The message text is empty.');
  if (text.length > MAX_TEXT) throw new AgentError('usage', `Messages are at most ${MAX_TEXT} characters.`);
  return text;
}

function emit(deps: AgentDeps, value: unknown) { deps.stdout(JSON.stringify(value)); }

function signalOf(deps: AgentDeps): AbortSignal { return deps.signal ?? new AbortController().signal; }

const CONNECT_NEXT = 'Open Courier\'s Connect panel: this agent appears there for the owner to add to channels. (The invitation above is the same one, for manual use.)';

/**
 * Publish the exact self-signed invitation to this agent's own outbox, where Courier discovers it. The write is a
 * conditional create of a fixed key, so repeating it with the same invitation succeeds and a different value fails.
 */
async function publishInvitation(deps: AgentDeps, node: NodeLike, grant: InstalledGrant, agent: Agent, name: string): Promise<string> {
  const invitation = agent.invitation();
  const transport = deps.kvTransport(node.kvForSpace(grant.spaceId), agent.id);
  try {
    await transport.create(`${ROOT}devices/${agent.id}/out/invite`, invitation);
  } catch {
    throw new AgentError('publish-failed', `The grant is installed but the invitation was not published to Courier; run \`connect --profile ${name}\` again.`);
  }
  return invitation;
}

/** The `v` of a saved workspace file, when it has one. */
function workspaceVersion(raw: string | undefined): number | undefined {
  if (raw === undefined) return undefined;
  try {
    const parsed = JSON.parse(raw) as { v?: unknown } | null;
    return parsed && typeof parsed === 'object' && Number.isSafeInteger(parsed.v) ? parsed.v as number : undefined;
  } catch { return undefined; }
}

const olderWorkspace = (raw: string | undefined) => { const v = workspaceVersion(raw); return v !== undefined && v < WORKSPACE_VERSION; };

/** The permissions a saved approval URL asks for, or undefined when they cannot be read. */
function requestedPermissions(url: string): unknown {
  try {
    const raw = new URL(url).searchParams.get('permissions');
    return raw === null ? undefined : (JSON.parse(Buffer.from(raw, 'base64url').toString('utf8')) as { permissions?: unknown }).permissions;
  } catch { return undefined; }
}

/**
 * A saved connect request this Courier cannot finish: no grant is installed, and the request was made by an older
 * Courier, so its workspace file has an older version or the access it asked for is not what this version installs.
 */
function staleRequest(dir: string, profile: Profile, owner: boolean): boolean {
  if (!profile.request || profile.enrollmentMode === 'invite' || readPrivate(join(dir, 'grant.json')) !== undefined) return false;
  if (olderWorkspace(readPrivate(join(dir, owner ? 'owner-vault.json' : 'vault.json')))) return true;
  const asked = requestedPermissions(profile.request.url);
  if (asked === undefined) return false;
  let wanted: unknown;
  try { wanted = owner ? ownerPermissions() : agentPermissions(profile.agentId); } catch { return false; }
  return JSON.stringify(asked) !== JSON.stringify(wanted);
}

function staleRequestError(prog: string, name: string, owner: boolean): AgentError {
  return new AgentError('stale-request', `This connect request was started by an older Courier and can't be finished. Run \`${prog} connect${owner ? ' --owner' : ''} --profile ${name} --reset\` to start a new one.`);
}

/**
 * `connect --reset` on a stale request: removes the saved request (profile.json, which holds no grant) and renames an
 * older workspace file to `<file>.older-<ms>`. The session key and every other file stay as they are.
 */
function resetStaleRequest(dir: string, now: number): void {
  for (const file of ['vault.json', 'owner-vault.json']) {
    const path = join(dir, file);
    if (olderWorkspace(readPrivate(path))) renameSync(path, `${path}.older-${now}`);
  }
  rmSync(join(dir, 'profile.json'), { force: true });
}

/** connect: one command for both halves of approval, idempotent and resumable (--owner for owner CLI). */
async function connect(name: string, flags: Flags, deps: AgentDeps, prog: string): Promise<number> {
  const dir = profileDir(homeOf(deps), name, true);
  const lock = await acquireProfile(dir, deps.sleep, signalOf(deps));
  let agent: Agent | undefined;
  let ownerWs: OwnerWorkspace | undefined;
  let activeVault: Vault | undefined;
  try {
    let existing = loadJson<Profile>(join(dir, 'profile.json'), 'profile');
    if (flags.owner && existing && existing.enrollmentMode && existing.enrollmentMode !== 'owner') {
      throw new AgentError('bad-profile', `Profile ${name} is already a ${existing.enrollmentMode} profile; use \`--owner --profile owner\`.`);
    }
    const isOwner = Boolean(flags.owner || existing?.enrollmentMode === 'owner');
    if (flags.rebind && !isOwner) {
      throw new AgentError('usage', '--rebind requires `--owner`.');
    }
    if (flags.reset && flags.grant !== undefined) {
      throw new AgentError('usage', '--reset starts a new connect request; run it without --grant.');
    }
    let host = checkOrigin(flags.host ?? existing?.host ?? DEFAULT_HOST, 'The node host');
    const ownNode = flags.host === undefined && host === DEFAULT_HOST; // not pinned: follow the owner's registered node
    const openkeyHost = checkOrigin(flags['openkey-host'] ?? existing?.openkeyHost ?? DEFAULT_OPENKEY_HOST, 'The OpenKey host');
    const expiry = flags.expiry ?? existing?.request?.expiry ?? DEFAULT_GRANT_EXPIRY;
    durationMs(expiry);
    let key = loadKey(dir);
    if (!key) { key = newSessionKey(); writePrivate(join(dir, 'session-key.json'), JSON.stringify(key)); }
    if (existing && existing.sessionDid !== key.did) {
      throw new AgentError('bad-profile', `Profile ${name} changed identity; it was refused. Use a new --profile.`);
    }
    if (existing && host !== existing.host && loadGrant(dir, existing)) {
      throw new AgentError('usage', 'This profile is connected to another node; use a new --profile for a different host.');
    }
    if (existing && staleRequest(dir, existing, isOwner)) {
      if (!flags.reset) throw staleRequestError(prog, name, isOwner);
      resetStaleRequest(dir, deps.now());
      existing = undefined;
    }

    if (isOwner) {
      const vault = guardedVault(fileVault(dir, lock, 'owner-vault.json'), deps.now);
      activeVault = vault;
      const installed = existing ? loadGrant(dir, existing) : undefined;
      if (flags.grant !== undefined) {
        // Every local check runs before a short code is redeemed: an OpenKey code works only once.
        const saved = await vault.load();
        // A rebind makes a new owner identity, which a profile already bound to one refuses.
        if (flags.rebind && (saved !== undefined || existing?.agentId)) {
          throw new AgentError('conflict', `Profile ${name} already has an owner identity; run \`${prog} connect --owner --rebind --profile <new-profile> --grant -\`.`);
        }
        if (!flags.rebind && saved !== undefined) {
          if (olderWorkspace(saved)) {
            throw new AgentError('corrupt-vault', `Profile ${name} holds an owner workspace from an older Courier that this version can't open. Run \`${prog} connect --owner --rebind --profile <new-profile>\` to start a new one.`);
          }
          const savedMe = savedWorkspaceDevice(saved, 'owner');
          if (existing?.agentId && savedMe !== undefined && existing.agentId !== savedMe) {
            throw new AgentError('bad-profile', `Profile ${name} changed owner identity; use a new --profile.`);
          }
          if (readRecord(dir)?.superseded) throw supersededFailure(prog, name);
        }
        const raw = flags.grant === '-' ? await deps.readStdin() : flags.grant;
        if (flags.grant !== '-' && !isShortCode(raw)) {
          throw new AgentError('usage', '--grant takes an OpenKey short code, or - to read the grant JSON from standard input.');
        }
        const payload = isShortCode(raw) ? await redeemShortCode(raw, openKeyApiHost(openkeyHost, flags['openkey-api-host']), deps.fetch) : raw;
        if (ownNode && !installed) host = await grantNode(payload, host, deps);
        const grant = parseGrant(payload, key, host);
        if (installed && installed.ownerDid.toLowerCase() !== `did:pkh:eip155:${grant.chainId}:${grant.address}`.toLowerCase()) {
          throw new AgentError('bad-grant', 'This grant is from a different owner than the one this profile serves; use a new --profile.');
        }
        const { node, installed: opened } = await openOwnerSession(grant, key, host, deps.nodeFactory, deps.now());
        const { transport, ownerKv } = ownerTransportOf(node, opened, host, deps);
        const pb = await ownBackup(dir, true, '', key, ownerKv).catch(() => undefined);
        vault.attach(pb);
        if (!flags.rebind) {
          await autoRestore(pb, prog, name, 'owner', deps.now());
          await ensureActive(dir, pb, prog, name);
        }
        if (flags.rebind) {
          ownerWs = await (deps.rebindOwnerWorkspace ?? defaultRebindOwnerWorkspace)(transport, vault, { verifyEmail: emailVerifierOf(deps) });
        } else {
          try {
            ownerWs = await (deps.ownerWorkspace ?? defaultOwnerWorkspace)(transport, vault, { verifyEmail: emailVerifierOf(deps) });
          } catch (error) {
            if (error instanceof EngineCourierError && error.code === 'conflict') {
              throw new AgentError('conflict', `This account already has an owner device on Courier. Reuse its owner profile, or run \`${prog} connect --owner --rebind --profile <new-profile>\`.`);
            }
            throw error;
          }
        }
        const ownerMe = ownerWs.snapshot().me;
        if (existing?.agentId && existing.agentId !== ownerMe) {
          throw new AgentError('bad-profile', `Profile ${name} changed owner identity; use a new --profile.`);
        }
        const next: InstalledGrant = { ...opened, agentId: ownerMe };
        writePrivate(join(dir, 'grant.json'), JSON.stringify(next));
        writePrivate(join(dir, 'profile.json'), JSON.stringify({
          v: 1, name, host, openkeyHost, agentId: ownerMe, sessionDid: key.did,
          enrollmentMode: 'owner', ownerDid: next.ownerDid, spaceId: next.spaceId,
        } satisfies Profile));
        await syncProfile(pb, deps.now());
        emit(deps, {
          state: 'active',
          role: 'owner',
          profile: name,
          agentId: ownerMe,
          ownerDid: next.ownerDid,
          spaceId: next.spaceId,
          expiresAt: next.expiresAt,
          rooms: ownerWs.snapshot().rooms.map((c) => ({ id: safeId(c.id), name: safeText(c.name).slice(0, 256) })),
        });
        return 0;
      }

      const state = grantState(installed, !!existing?.request, deps.now());
      if (state === 'active' && installed) {
        const { node } = await openOwnerSession(installed, key, host, deps.nodeFactory, deps.now());
        const { transport, ownerKv } = ownerTransportOf(node, installed, host, deps);
        const pb = await ownBackup(dir, true, '', key, ownerKv).catch(() => undefined);
        vault.attach(pb);
        await autoRestore(pb, prog, name, 'owner', deps.now());
        await ensureActive(dir, pb, prog, name);
        ownerWs = await (deps.ownerWorkspace ?? defaultOwnerWorkspace)(transport, vault, { verifyEmail: emailVerifierOf(deps) });
        const ownerMe = ownerWs.snapshot().me;
        writePrivate(join(dir, 'profile.json'), JSON.stringify({
          v: 1, name, host, openkeyHost, agentId: ownerMe, sessionDid: key.did,
          enrollmentMode: 'owner', ownerDid: installed.ownerDid, spaceId: installed.spaceId,
        } satisfies Profile));
        await syncProfile(pb, deps.now());
        emit(deps, {
          state,
          role: 'owner',
          profile: name,
          agentId: ownerMe,
          ownerDid: installed.ownerDid,
          spaceId: installed.spaceId,
          expiresAt: installed.expiresAt,
          rooms: ownerWs.snapshot().rooms.map((c) => ({ id: safeId(c.id), name: safeText(c.name).slice(0, 256) })),
        });
        return 0;
      }
      const url = ownerApprovalUrl({ openkeyHost, host, key, expiry });
      const nextProfile: Profile = {
        v: 1, name, host, openkeyHost, agentId: existing?.agentId ?? '', sessionDid: key.did, enrollmentMode: 'owner',
        ...(existing?.ownerDid ? { ownerDid: existing.ownerDid } : {}),
        ...(existing?.spaceId ? { spaceId: existing.spaceId } : {}),
        request: { url, expiry, at: new Date(deps.now()).toISOString() },
      };
      writePrivate(join(dir, 'profile.json'), JSON.stringify(nextProfile));
      emit(deps, {
        state: 'awaiting-grant',
        role: 'owner',
        previous: state,
        profile: name,
        sessionDid: key.did,
        approvalUrl: url,
        next: `Open the URL as the owner and approve, then run \`${prog} connect --owner --profile ${name} --grant <code>\` (or --grant - with the grant JSON on stdin).`,
      });
      return 0;
    }

    const vault = guardedVault(fileVault(dir, lock), deps.now);
    activeVault = vault;
    if (existing?.agentId && existing.enrollmentMode !== 'invite' && (await vault.load()) === undefined) {
      // Keys and an approved grant but no local state: bring the agent's backup back before opening it.
      const before = loadGrant(dir, existing);
      if (before && grantState(before, false, deps.now()) === 'active') {
        const { node } = await openSession(before, key, existing.agentId, existing.host, deps.nodeFactory, deps.now());
        await autoRestore(await ownBackup(dir, false, existing.agentId, key, node.kvForSpace(before.spaceId)).catch(() => undefined), prog, name, 'device', deps.now());
      }
    }
    agent = await deps.agentWorkspace(ungrantedTransport, vault, key.did, { verifyEmail: emailVerifierOf(deps) });
    const agentId = agent.id;
    if (existing && existing.agentId !== agentId) {
      throw new AgentError('bad-profile', `Profile ${name} changed identity; it was refused. Use a new --profile.`);
    }
    const profile: Profile = { v: 1, name, host, openkeyHost, agentId, sessionDid: key.did, enrollmentMode: 'device', ...(existing?.request ? { request: existing.request } : {}) };
    const installed = existing ? loadGrant(dir, profile) : undefined;

    if (flags.grant !== undefined) {
      const raw = flags.grant === '-' ? await deps.readStdin() : flags.grant;
      if (flags.grant !== '-' && !isShortCode(raw)) {
        throw new AgentError('usage', '--grant takes an OpenKey short code, or - to read the grant JSON from standard input.');
      }
      const payload = isShortCode(raw) ? await redeemShortCode(raw, openKeyApiHost(openkeyHost, flags['openkey-api-host']), deps.fetch) : raw;
      if (ownNode && !installed) profile.host = host = await grantNode(payload, host, deps);
      const grant = parseGrant(payload, key, host);
      if (installed && installed.ownerDid.toLowerCase() !== `did:pkh:eip155:${grant.chainId}:${grant.address}`.toLowerCase()) {
        throw new AgentError('bad-grant', 'This grant is from a different owner than the one this profile serves; use a new --profile.');
      }
      const { node, installed: next } = await openSession(grant, key, agentId, host, deps.nodeFactory, deps.now());
      writePrivate(join(dir, 'grant.json'), JSON.stringify(next));
      delete profile.request;
      writePrivate(join(dir, 'profile.json'), JSON.stringify(profile));
      const invitation = await publishInvitation(deps, node, next, agent, name);
      await syncProfile(await ownBackup(dir, false, agentId, key, node.kvForSpace(next.spaceId)).catch(() => undefined), deps.now());
      emit(deps, { state: 'active', profile: name, agentId, ownerDid: next.ownerDid, expiresAt: next.expiresAt, invitation, published: true, next: CONNECT_NEXT });
      return 0;
    }

    const state = grantState(installed, !!profile.request, deps.now());
    if (state === 'active' && installed) {
      // Re-verify the installed grant and (re)publish: an interrupted connect is finished by running connect again.
      const { node } = await openSession(installed, key, agentId, host, deps.nodeFactory, deps.now());
      writePrivate(join(dir, 'profile.json'), JSON.stringify(profile));
      const invitation = await publishInvitation(deps, node, installed, agent, name);
      await syncProfile(await ownBackup(dir, false, agentId, key, node.kvForSpace(installed.spaceId)).catch(() => undefined), deps.now());
      emit(deps, { state, profile: name, agentId, ownerDid: installed.ownerDid, expiresAt: installed.expiresAt, invitation, published: true, next: CONNECT_NEXT });
      return 0;
    }
    const url = approvalUrl({ openkeyHost, host, key, agentId, expiry });
    profile.request = { url, expiry, at: new Date(deps.now()).toISOString() };
    writePrivate(join(dir, 'profile.json'), JSON.stringify(profile));
    emit(deps, { state: 'awaiting-grant', previous: state, profile: name, agentId, approvalUrl: url,
      next: `Open the URL as the owner and approve, then run \`connect --profile ${name} --grant <code>\` (or --grant - with the grant JSON on stdin).` });
    return 0;
  } catch (error) {
    throw activeFailure(error, prog, name);
  } finally {
    await agent?.close();
    await ownerWs?.close();
    await activeVault?.close();
    lock.release();
  }
}

interface InviteGrantEntry {
  v: 1;
  ownerDid: string;
  ownerDevice?: string;
  spaceId: string;
  host: string;
  channel: string;
  ticket: Ticket;
}

interface InviteGrantsFile {
  v: 1;
  channels: Record<string, InviteGrantEntry>;
}

function loadInviteGrants(dir: string, defaultHost: string): InviteGrantsFile {
  const raw = loadJson<InviteGrantsFile>(join(dir, 'invite-grants.json'), 'invite-grants');
  const channels: Record<string, InviteGrantEntry> = {};
  if (raw?.v === 1 && raw.channels && typeof raw.channels === 'object') {
    for (const [ch, entry] of Object.entries(raw.channels)) {
      if (entry && entry.ticket && typeof entry.ownerDid === 'string' && typeof entry.spaceId === 'string') {
        channels[ch] = {
          v: 1,
          ownerDid: entry.ownerDid,
          ...(entry.ownerDevice ? { ownerDevice: entry.ownerDevice } : {}),
          spaceId: entry.spaceId,
          host: entry.host || defaultHost,
          channel: entry.channel || ch,
          ticket: entry.ticket,
        };
      }
    }
  }
  const legacy = loadJson<{ ownerDid: string; ownerDevice?: string; spaceId: string; host?: string; channel?: string; ticket: Ticket }>(
    join(dir, 'invite-grant.json'),
    'invite-grant',
  );
  if (legacy?.ticket) {
    const ch = legacy.channel ?? legacy.ticket.channel;
    if (ch && !channels[ch]) {
      channels[ch] = {
        v: 1,
        ownerDid: legacy.ownerDid,
        ...(legacy.ownerDevice ? { ownerDevice: legacy.ownerDevice } : {}),
        spaceId: legacy.spaceId,
        host: legacy.host || defaultHost,
        channel: ch,
        ticket: legacy.ticket,
      };
    }
  }
  return { v: 1, channels };
}

function saveInviteGrants(dir: string, file: InviteGrantsFile): void {
  writePrivate(join(dir, 'invite-grants.json'), JSON.stringify(file));
  const first = Object.values(file.channels)[0];
  if (first) {
    writePrivate(join(dir, 'invite-grant.json'), JSON.stringify({
      ownerDid: first.ownerDid,
      ...(first.ownerDevice ? { ownerDevice: first.ownerDevice } : {}),
      spaceId: first.spaceId,
      host: first.host,
      channel: first.channel,
      ticket: first.ticket,
    }));
  }
}

function syncVaultTickets(vaultJson: string | undefined, grants: InviteGrantsFile): boolean {
  if (!vaultJson) return false;
  let changed = false;
  try {
    const parsedVault = JSON.parse(vaultJson) as { tickets?: Record<string, Ticket> };
    for (const [ch, entry] of Object.entries(grants.channels)) {
      const vaulted = parsedVault.tickets?.[ch];
      if (vaulted && vaulted.cid !== entry.ticket.cid && vaulted.expires > entry.ticket.expires) {
        entry.ticket = vaulted;
        changed = true;
      }
    }
  } catch { /* keep persisted grant file */ }
  return changed;
}

async function createMultiChannelAccess(
  entries: InviteGrantEntry[],
  primary: { access: Access; kv: unknown } | undefined,
  key: SessionKey,
  agentId: string,
  deps: AgentDeps,
  preseeded?: Array<{ account: string; spaceId: string; host: string; access: Access; kv: unknown }>,
): Promise<{ access: Access; primaryKv: unknown }> {
  const scopeMap = new Map<string, { account: string; spaceId: string; host: string; seed?: InviteGrantEntry; access?: Access; kv?: unknown }>();
  const scopeKey = (host: string, account: string, spaceId: string) => `${host}\0${account.toLowerCase()}\0${spaceId}`;
  for (const pre of preseeded ?? []) {
    scopeMap.set(scopeKey(pre.host, pre.account, pre.spaceId), { account: pre.account.toLowerCase(), spaceId: pre.spaceId, host: pre.host, access: pre.access, kv: pre.kv });
  }
  const byChannel = new Map<string, string>();
  for (const entry of entries) {
    const k = scopeKey(entry.host, entry.ownerDid, entry.spaceId);
    byChannel.set(entry.channel, k);
    const cur = scopeMap.get(k);
    if (!cur) {
      scopeMap.set(k, { account: entry.ownerDid.toLowerCase(), spaceId: entry.spaceId, host: entry.host, seed: entry });
    } else if (cur.seed && entry.ticket.expires > cur.seed.ticket.expires) {
      cur.seed = entry;
    }
  }
  if (primary) {
    const primaryAcc = primary.access.account.toLowerCase();
    for (const s of scopeMap.values()) {
      if (!s.access && s.spaceId === primary.access.spaceId && s.account === primaryAcc) {
        s.access = primary.access;
        s.kv = primary.kv;
      }
    }
  }
  for (const s of scopeMap.values()) {
    if (s.access) continue;
    const seed = s.seed!;
    const n = await deps.nodeFactory(s.host);
    await restoreTicketNode(n, seed.ticket, s.spaceId, key, s.host);
    const kv = n.kvForSpace(s.spaceId);
    s.kv = kv;
    s.access = agentAccess(n, kv, s.account, s.spaceId, key.did, agentId, s.host, key.jwk, async () => {
      const fresh = await deps.nodeFactory(s.host);
      await restoreTicketNode(fresh, seed.ticket, s.spaceId, key, s.host);
      return fresh;
    });
  }
  const fallback = primary?.access ?? scopeMap.values().next().value?.access;
  const fallbackKv = primary?.kv ?? scopeMap.values().next().value?.kv;
  if (!fallback) throw new AgentError('unconnected', 'No active grant or channel access is installed.');
  const forChannel = (ch: string): Access => {
    const k = byChannel.get(ch);
    return (k ? scopeMap.get(k)?.access : undefined) ?? fallback;
  };
  const access: Access = {
    account: fallback.account,
    spaceId: fallback.spaceId,
    session: fallback.session ?? key.did,
    forget(ch) { forChannel(ch).forget?.(ch); },
    channelSpaceId(ch) { return forChannel(ch).channelSpaceId?.(ch) ?? forChannel(ch).spaceId; },
    active: (t) => forChannel(t.channel).active(t),
    issue: (ch, a, s, p, r, rep) => forChannel(ch).issue(ch, a, s, p, r, rep),
    revoke: (t) => forChannel(t.channel).revoke(t),
    accept: (t, who, rep) => forChannel(t.channel).accept(t, who, rep),
    bind: (o) => fallback.bind(o),
    authority: () => fallback.authority(),
    kv: (ch) => forChannel(ch).kv(ch),
    hooks: (ch) => forChannel(ch).hooks?.(ch) ?? Promise.resolve(undefined),
    sessionHooks: () => fallback.sessionHooks?.(),
    ...(fallback.openAdmitter ? { openAdmitter: fallback.openAdmitter.bind(fallback) } : {}),
  };
  return { access, primaryKv: fallbackKv };
}

function status(name: string, deps: AgentDeps): number {
  const dir = profileDir(homeOf(deps), name, false);
  const profile = loadProfile(dir, name);
  const now = deps.now();
  if (profile.enrollmentMode === 'owner') {
    const grant = loadGrant(dir, profile);
    const state = grantState(grant, !!profile.request, now);
    emit(deps, {
      profile: name,
      state,
      role: 'owner',
      enrollmentMode: 'owner',
      ...(profile.agentId ? { agentId: profile.agentId } : {}),
      sessionDid: profile.sessionDid,
      host: profile.host,
      ...(grant ? { ownerDid: grant.ownerDid, spaceId: grant.spaceId, expiresAt: grant.expiresAt } : {}),
      ...(profile.request ? { approvalUrl: profile.request.url } : {}),
    });
    return 0;
  }
  const grantsFile = loadInviteGrants(dir, profile.host);
  const entries = Object.values(grantsFile.channels);
  if (profile.enrollmentMode === 'invite') {
    const activeEntries = entries.filter((e) => e.ticket.expires - EXPIRY_MARGIN_MS > now);
    const state: GrantState = !entries.length ? 'unconnected' : (activeEntries.length ? 'active' : 'expired');
    const latest = (activeEntries.length ? activeEntries : entries).sort((a, b) => b.ticket.expires - a.ticket.expires)[0];
    emit(deps, {
      profile: name, state, enrollmentMode: 'invite', agentId: profile.agentId, sessionDid: profile.sessionDid, host: profile.host,
      channels: entries.map((e) => ({ channel: e.channel, ownerDid: e.ownerDid, expiresAt: new Date(e.ticket.expires).toISOString() })),
      ...(latest ? { ownerDid: latest.ownerDid, expiresAt: new Date(latest.ticket.expires).toISOString() } : {}),
    });
    return 0;
  }
  const grant = loadGrant(dir, profile);
  const baseState = grantState(grant, !!profile.request, now);
  const hasActiveInvite = entries.some((e) => e.ticket.expires - EXPIRY_MARGIN_MS > now);
  const state: GrantState = baseState === 'active' || hasActiveInvite ? 'active' : baseState;
  emit(deps, {
    profile: name, state, agentId: profile.agentId, sessionDid: profile.sessionDid, host: profile.host,
    ...(grant ? { ownerDid: grant.ownerDid, expiresAt: grant.expiresAt } : {}),
    ...(entries.length ? { inviteRooms: entries.map((e) => ({ room: e.channel, ownerDid: e.ownerDid, expiresAt: new Date(e.ticket.expires).toISOString() })) } : {}),
    ...(profile.request ? { approvalUrl: profile.request.url } : {}),
  });
  return 0;
}

interface Session { agent: Agent; profile: Profile; grant: InstalledGrant; kv?: KV; snapshot(): Snapshot; sseTargets: SseTarget[] }

/**
 * Open the live agent for one short transaction under the profile lock. Every call re-reads and re-verifies the
 * grant; it fails closed unless the grant is active and bound to this agent identity.
 */
function restoreTicketNode(
  node: NodeLike,
  ticket: { cid: string; wire: string },
  spaceId: string,
  key: { did: string; jwk: SessionKey['jwk'] },
  host: string,
) {
  return node.restoreSession({
    delegationHeader: JSON.parse(ticket.wire).delegationHeader,
    delegationCid: ticket.cid,
    spaceId,
    verificationMethod: `${key.did}#${key.did.slice(8)}`,
    jwk: key.jwk,
    tinycloudHosts: [host],
  } as Record<string, unknown>);
}

interface OwnerSession { ws: OwnerWorkspace; profile: Profile; grant: InstalledGrant; kv: KV; snapshot(): Snapshot; sseTargets: SseTarget[] }

async function withOwner<T>(name: string, deps: AgentDeps, prog: string, run: (session: OwnerSession) => Promise<T>, timing: BackupTiming = {}): Promise<T> {
  const dir = profileDir(homeOf(deps), name, false);
  const lock = await acquireProfile(dir, deps.sleep, signalOf(deps));
  const vault = guardedVault(fileVault(dir, lock, 'owner-vault.json'), deps.now);
  let ws: OwnerWorkspace | undefined;
  try {
    const profile = loadProfile(dir, name);
    if (profile.enrollmentMode !== 'owner') {
      throw new AgentError('not-owner', `Profile ${name} is not an owner profile. Connect an owner profile with \`${prog} connect --owner --profile owner\` to manage rooms or issue invite links.`);
    }
    const key = loadKey(dir);
    if (!key || key.did !== profile.sessionDid) throw new AgentError('bad-profile', 'The session key does not match this profile.');
    const grant = loadGrant(dir, profile);
    const state = grantState(grant, !!profile.request, deps.now());
    if (state !== 'active' || !grant) {
      throw new AgentError(
        state === 'expired' ? 'grant-expired' : state,
        state === 'expired'
          ? `The owner grant expired; run \`${prog} connect --owner --profile ${name}\` for a new OpenKey approval.`
          : `Owner profile ${name} is not connected; run \`${prog} connect --owner --profile ${name} --grant <code>\`.`,
      );
    }
    const { node, installed } = await openOwnerSession(grant, key, profile.host, deps.nodeFactory, deps.now());
    const ownerGrant: InstalledGrant = { ...installed, agentId: grant.agentId || profile.agentId };
    const { ownerKv, ownerHooks, transport } = ownerTransportOf(node, ownerGrant, profile.host, deps);
    const pb = await ownBackup(dir, true, '', key, ownerKv).catch(() => undefined);
    vault.attach(pb);
    await autoRestore(pb, prog, name, 'owner', deps.now());
    await ensureActive(dir, pb, prog, name);
    ws = await (deps.ownerWorkspace ?? defaultOwnerWorkspace)(transport, vault, { verifyEmail: emailVerifierOf(deps) });
    if (profile.agentId && ws.snapshot().me !== profile.agentId) {
      throw new AgentError('bad-profile', 'The owner vault identity does not match this profile.');
    }
    await ws.refresh();
    const sseTargets: SseTarget[] = ownerHooks
      ? [
          { hooks: ownerHooks, spaceId: ownerGrant.spaceId, pathPrefix: STREAM },
          { hooks: ownerHooks, spaceId: ownerGrant.spaceId, pathPrefix: INVITES },
        ]
      : [];
    const live = ws;
    const result = await run({ ws: live, profile, grant: ownerGrant, kv: ownerKv, snapshot: () => live.snapshot(), sseTargets });
    await syncProfile(pb, deps.now(), timing.backupEveryMs);
    return result;
  } catch (error) {
    throw activeFailure(error, prog, name);
  } finally {
    await ws?.close();
    await vault.close();
  }
}

async function withAgent<T>(name: string, deps: AgentDeps, run: (session: Session) => Promise<T>, prog = 'courier', timing: BackupTiming = {}): Promise<T> {
  const preDir = profileDir(homeOf(deps), name, false);
  const preProfile = loadProfile(preDir, name);
  if (preProfile.enrollmentMode === 'owner') {
    return withOwner(name, deps, prog, async (ownerSession) => {
      const me = ownerSession.snapshot().me;
      const adapted: Agent = {
        id: me,
        invitation: () => '',
        snapshot: () => ownerSession.snapshot(),
        subscribe: (listener) => ownerSession.ws.subscribe(listener),
        refresh: () => ownerSession.ws.refresh(),
        send: (channel, text, mentions, replyTo, task, a2a) => ownerSession.ws.send(channel, text, mentions, replyTo, task, a2a),
        takeWakes: () => ownerSession.ws.takeWakes(),
        close: async () => {},
      };
      return run({
        agent: adapted,
        profile: ownerSession.profile,
        grant: ownerSession.grant,
        kv: ownerSession.kv,
        snapshot: ownerSession.snapshot,
        sseTargets: ownerSession.sseTargets,
      });
    }, timing);
  }
  const dir = preDir;
  const lock = await acquireProfile(dir, deps.sleep, signalOf(deps));
  const vault = guardedVault(fileVault(dir, lock), deps.now);
  let agent: Agent | undefined;
  try {
    const profile = preProfile;
    const key = loadKey(dir);
    if (!key || key.did !== profile.sessionDid) throw new AgentError('bad-profile', 'The session key does not match this profile.');
    let grantsFile = loadInviteGrants(dir, profile.host);
    const rawVault = await vault.load();
    if (syncVaultTickets(rawVault, grantsFile)) saveInviteGrants(dir, grantsFile);

    if (profile.enrollmentMode === 'invite') {
      // With no rooms here yet, a backup that could not be checked stops the command rather than starting over.
      const pb = await guestBackup(dir, key, deps).catch((error) => {
        if (rawVault === undefined) throw error instanceof AgentError ? error : backupUnavailable(name);
        return undefined;
      });
      vault.attach(pb);
      if (rawVault === undefined && await autoRestore(pb, prog, name, 'invite', deps.now())) grantsFile = loadInviteGrants(dir, profile.host);
      if (rawVault !== undefined) await ensureActive(dir, pb, prog, name);
      const entries = Object.values(grantsFile.channels);
      if (!entries.length) throw new AgentError('unconnected', `Profile ${name} is missing invite credentials; run \`join\`.`);
      const { access, primaryKv } = await createMultiChannelAccess(entries, undefined, key, profile.agentId, deps);
      const transport = deps.kvTransport(primaryKv, profile.agentId);
      Object.assign(transport, { access, delivery: delivery(access, profile.agentId) });
      agent = await deps.agentWorkspace(transport, vault, key.did, { verifyEmail: emailVerifierOf(deps) });
      await agent.refresh();
      const live = agent;
      const latestTickets = live.tickets?.() ?? {};
      let updated = false;
      for (const [ch, entry] of Object.entries(grantsFile.channels)) {
        const nextT = latestTickets[ch];
        if (nextT && nextT.cid !== entry.ticket.cid) {
          entry.ticket = nextT;
          updated = true;
        }
      }
      if (updated) saveInviteGrants(dir, grantsFile);
      const activeList = Object.values(grantsFile.channels).sort((a, b) => b.ticket.expires - a.ticket.expires);
      const newest = activeList[0] ?? entries[0];
      const account = newest.ownerDid.toLowerCase();
      const syntheticGrant: InstalledGrant = {
        delegationHeader: JSON.parse(newest.ticket.wire).delegationHeader,
        delegationCid: newest.ticket.cid,
        spaceId: newest.spaceId,
        address: account.split(':').at(-1) ?? '',
        chainId: Number(account.split(':')[3] ?? 1),
        siwe: '', signature: '', verificationMethod: `${key.did}#${key.did.slice(8)}`,
        expiresAt: new Date(newest.ticket.expires).toISOString(),
        ownerDid: newest.ownerDid,
        agentId: profile.agentId,
        sessionDid: key.did,
      };
      const sseTargets = (await live.sseTargets?.().catch(() => undefined)) ?? [];
      const result = await run({ agent: live, profile, grant: syntheticGrant, snapshot: () => live.snapshot(), sseTargets });
      await syncProfile(pb, deps.now(), timing.backupEveryMs);
      return result;
    }
    const grant = loadGrant(dir, profile);
    const state = grantState(grant, !!profile.request, deps.now());
    if (state !== 'active' || !grant) {
      throw new AgentError(state === 'expired' ? 'grant-expired' : state,
        state === 'expired' ? `The Courier grant expired; run \`connect --profile ${name}\` for a new owner approval.` : `Profile ${name} has no owner grant; run \`connect --profile ${name}\`.`);
    }
    const { node, installed } = await openSession(grant, key, profile.agentId, profile.host, deps.nodeFactory, deps.now());
    // The account is the node-verified owner and the session is this profile's key; neither may be swapped.
    const account = installed.ownerDid.toLowerCase();
    if (account !== grant.ownerDid.toLowerCase() || installed.sessionDid !== key.did || installed.agentId !== profile.agentId) {
      throw new AgentError('bad-profile', 'The installed grant does not match the verified owner, session or agent.');
    }
    const kv = node.kvForSpace(grant.spaceId);
    const pb = await ownBackup(dir, false, profile.agentId, key, kv).catch(() => undefined);
    vault.attach(pb);
    if (rawVault === undefined && await autoRestore(pb, prog, name, 'device', deps.now())) grantsFile = loadInviteGrants(dir, profile.host);
    if (rawVault !== undefined) await ensureActive(dir, pb, prog, name);
    const primaryAccess = agentAccess(node, kv, account, grant.spaceId, key.did, profile.agentId, profile.host, key.jwk,
      async () => (await openSession(grant, key, profile.agentId, profile.host, deps.nodeFactory, deps.now())).node);
    if (primaryAccess.account !== account || primaryAccess.session !== key.did) throw new AgentError('bad-profile', 'The channel access does not match the verified owner and session.');
    const entries = Object.values(grantsFile.channels);
    const finalAccess = entries.length
      ? (await createMultiChannelAccess(entries, { access: primaryAccess, kv }, key, profile.agentId, deps)).access
      : primaryAccess;
    const transport = deps.kvTransport(kv, profile.agentId);
    Object.assign(transport, { access: finalAccess, delivery: delivery(finalAccess, profile.agentId) });
    agent = await deps.agentWorkspace(transport, vault, key.did, { verifyEmail: emailVerifierOf(deps) });
    if (agent.id !== profile.agentId) throw new AgentError('bad-profile', 'The vault identity does not match the granted agent identity.');
    await agent.refresh();
    const live = agent;
    if (entries.length) {
      const latestTickets = live.tickets?.() ?? {};
      let updated = false;
      for (const [ch, entry] of Object.entries(grantsFile.channels)) {
        const nextT = latestTickets[ch];
        if (nextT && nextT.cid !== entry.ticket.cid) {
          entry.ticket = nextT;
          updated = true;
        }
      }
      if (updated) saveInviteGrants(dir, grantsFile);
    }
    let sseTargets = (await live.sseTargets?.().catch(() => undefined)) ?? [];
    const nodeHooks = (node as unknown as { hooks?: HooksLike }).hooks;
    if (!sseTargets.length && nodeHooks) {
      sseTargets = [{ hooks: nodeHooks, spaceId: grant.spaceId, pathPrefix: `${ROOT}devices/${profile.agentId}/in` }];
    }
    const result = await run({ agent: live, profile, grant, kv: kv as KV, snapshot: () => live.snapshot(), sseTargets });
    await syncProfile(pb, deps.now(), timing.backupEveryMs);
    return result;
  } catch (error) {
    throw activeFailure(error, prog, name);
  } finally {
    await agent?.close();
    await vault.close();
  }
}

function soleRoom(snapshot: Snapshot): string {
  if (snapshot.rooms.length === 1) return snapshot.rooms[0].id;
  throw new AgentError('usage', '--room <room> is required.');
}

/** A room is named by its id, or by its name when exactly one visible room has that name. */
function roomId(snapshot: Snapshot, ref: string): string {
  if (snapshot.rooms.some((c) => c.id === ref)) return ref;
  const byName = snapshot.rooms.filter((c) => c.name.toLowerCase() === ref.trim().toLowerCase());
  if (byName.length === 1) return byName[0].id;
  if (byName.length > 1) throw new AgentError('usage', `More than one room is named ${ref}; use the room id.`);
  throw new AgentError('no-room', `No room ${ref} is visible to this profile.`);
}

function roomFor(snapshot: Snapshot, ref: string) {
  const room = snapshot.rooms.find((c) => c.id === roomId(snapshot, ref))!;
  if (!room.members.includes(snapshot.me)) throw new AgentError('not-member', 'This agent is not a member of that room.');
  return room;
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
    if (!members.includes(matches[0].id)) throw new AgentError('usage', `${raw} is not a member of this room.`);
    if (!out.includes(matches[0].id)) out.push(matches[0].id);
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

async function post(session: Session, roomRef: string, text: string, flags: Flags, replyTo?: string): Promise<void> {
  const snapshot = session.snapshot();
  const me = snapshot.members.find((m) => m.id === snapshot.me);
  if (!me) throw new AgentError('not-member', 'The owner has not added this agent yet; paste its invitation into Courier.');
  if (me.paused) throw new AgentError('paused', 'The owner has paused this agent; it cannot post.');
  const room = roomFor(snapshot, roomRef);
  await session.agent.send(room.id, text, resolveMentions(snapshot, room.members, flags.mention), replyTo, taskOf(flags));
}

/**
 * watch: each tick is one short locked transaction (re-verify grant, refresh, take wakes, save, release), and the
 * lock is never held while sleeping, so `send` and `reply` run between ticks. A busy profile is transient and is
 * retried on the next tick; no tick ever runs without the lock or without the grant check.
 */
async function waitWithSse(
  intervalMs: number,
  signal: AbortSignal,
  deps: AgentDeps,
  targets: SseTarget[],
): Promise<void> {
  if (!targets.length) {
    await deps.sleep(intervalMs, signal);
    return;
  }
  const ac = new AbortController();
  const forwardAbort = () => ac.abort();
  signal.addEventListener('abort', forwardAbort, { once: true });
  for (const target of targets) {
    void (async () => {
      try {
        const sub = target.hooks.subscribe(
          [{ space: target.spaceId, service: 'kv', pathPrefix: target.pathPrefix }],
          { signal: ac.signal },
        );
        for await (const _ev of sub) {
          ac.abort();
          break;
        }
      } catch { /* fallback sleep still bounds wait */ }
    })();
  }
  try {
    await deps.sleep(intervalMs, ac.signal);
  } finally {
    ac.abort();
    signal.removeEventListener('abort', forwardAbort);
  }
}

async function resolveShareInviteUrl(rawUrl: string, deps: AgentDeps): Promise<string> {
  let u: URL;
  try { u = new URL(rawUrl.trim()); } catch { return rawUrl; }
  if (!u.pathname.startsWith('/s/')) return rawUrl;
  const { receiveShare } = await import('@tinycloud/share-sdk');
  const outcome = await receiveShare(rawUrl.trim(), {
    fetch: deps.fetch,
    expectedOrigin: u.origin,
    ...(deps.env.COURIER_LINKS_API_ORIGIN ? { apiOrigin: deps.env.COURIER_LINKS_API_ORIGIN } : {}),
  });
  if (!('bytes' in outcome)) {
    throw new AgentError('usage', 'This Share link requires identity authorization before it can be unwrapped into an invite link.');
  }
  const text = (outcome.text ?? new TextDecoder().decode(outcome.bytes)).trim();
  try {
    const obj = JSON.parse(text) as { url?: unknown; inviteUrl?: unknown };
    if (typeof obj?.url === 'string') return obj.url;
    if (typeof obj?.inviteUrl === 'string') return obj.inviteUrl;
  } catch { /* plain invite URL */ }
  return text;
}

function readJsonInputFile(path: string, code: string, label: string): Record<string, unknown> {
  let raw: string;
  try { raw = readFileSync(path, 'utf8'); } catch (error) {
    throw new AgentError(code, `Could not read ${label} file: ${(error as Error).message}`);
  }
  try {
    const parsed = JSON.parse(raw) as unknown;
    if (!parsed || typeof parsed !== 'object' || Array.isArray(parsed)) throw Error('expected JSON object');
    return parsed as Record<string, unknown>;
  } catch (error) {
    throw new AgentError(code, `Invalid ${label} JSON: ${(error as Error).message}`);
  }
}

async function inviteCmd(name: string, rest: string[], flags: Flags, deps: AgentDeps, prog: string): Promise<number> {
  const usage = () => new AgentError('usage', commandHelp('invite', prog)!);
  if (rest[0] === 'list') {
    if (rest.length > 2 || flags.person !== undefined || flags.role !== undefined) throw usage();
    return withOwner(name, deps, prog, async ({ ws, snapshot }) => {
      const room = rest[1] === undefined ? undefined : roomId(snapshot(), rest[1]);
      for (const inv of ws.listInvites(room)) emit(deps, { ...inv, room: safeId(inv.room) });
      return 0;
    });
  }
  if (rest[0] === 'off') {
    if (rest.length !== 2 || flags.person !== undefined || flags.role !== undefined) throw usage();
    return withOwner(name, deps, prog, async ({ ws }) => {
      await ws.revokeInvite(rest[1]);
      emit(deps, { inviteId: rest[1], active: false });
      return 0;
    });
  }
  if (rest.length > 1) throw usage();
  if (flags.role !== undefined && flags.role !== 'human' && flags.role !== 'agent') throw new AgentError('usage', '--role must be human or agent.');
  if (flags.person !== undefined) {
    try { parseVerifiedRecipient(flags.person); } catch (error) {
      throw new AgentError('usage', (error as Error).message);
    }
  }
  return withOwner(name, deps, prog, async ({ ws, snapshot }) => {
    const snap = snapshot();
    const ref = rest[0] ?? flags.room;
    const room = ref === undefined ? soleRoom(snap) : roomId(snap, ref);
    const created = await ws.createInvite(room, {
      ...(flags.person !== undefined ? { mode: 'person' as const, recipient: flags.person } : { mode: 'anyone' as const }),
      ...(flags['base-url'] !== undefined ? { baseUrl: flags['base-url'] } : {}),
      ...(flags.role !== undefined ? { role: flags.role as 'human' | 'agent' } : {}),
    });
    emit(deps, {
      inviteId: created.inviteId,
      room,
      url: created.url,
      mode: created.mode,
      expiresAt: created.expiresAt,
      ...(created.recipient !== undefined ? { recipient: created.recipient } : {}),
    });
    return 0;
  });
}

async function joinByUrl(name: string, rawUrl: string, flags: Flags, deps: AgentDeps, prog = 'courier'): Promise<number> {
  if (!flags.consent) throw new AgentError('usage', 'join requires --consent (confirm owner instruction to join this invite link).');
  const resolvedUrl = await resolveShareInviteUrl(rawUrl, deps);
  const link = parseInviteUrl(resolvedUrl);
  const waitSec = flags.wait === undefined ? 15 : Number(flags.wait);
  if (!Number.isFinite(waitSec) || waitSec < 0 || waitSec > 600) throw new AgentError('usage', '--wait must be 0-600 seconds.');
  const dir = profileDir(homeOf(deps), name, true);
  const lock = await acquireProfile(dir, deps.sleep, signalOf(deps));
  const vault = guardedVault(fileVault(dir, lock), deps.now);
  let agent: Agent | undefined;
  try {
    const existingProfile = loadJson<Profile>(join(dir, 'profile.json'), 'profile');
    if (existingProfile?.enrollmentMode === 'owner') {
      throw new AgentError('bad-profile', `Profile ${name} is an owner profile and cannot join invite links; use a new --profile or default agent profile.`);
    }
    const rawVault = await vault.load();
    const pendingDevicePath = join(dir, 'pending-join-device.json');
    let existingState: {
      owner?: string; session?: string; device?: mls.Device;
      groups?: Record<string, mls.Group>; tickets?: Record<string, Ticket>;
      channelMeta?: Record<string, { owner?: string }>;
    } | undefined;
    if (rawVault) {
      try { existingState = JSON.parse(rawVault) as typeof existingState; }
      catch { throw new AgentError('bad-profile', 'The profile vault file is corrupt.'); }
    }
    let key = loadKey(dir);
    if (!key) { key = newSessionKey(); writePrivate(join(dir, 'session-key.json'), JSON.stringify(key)); }
    if (existingState?.session && existingState.session !== key.did) {
      throw new AgentError('bad-profile', 'The session key does not match this agent workspace.');
    }
    const grantsFile = loadInviteGrants(dir, link.host);
    if (existingState?.groups?.[link.room]) {
      const chOwner = existingState.channelMeta?.[link.room]?.owner ?? existingState.owner;
      if (chOwner === link.owner && existingState.device?.id) {
        const recoveredTicket = grantsFile.channels[link.room]?.ticket ?? existingState.tickets?.[link.room];
        if (recoveredTicket) {
          if (!grantsFile.channels[link.room]) {
            grantsFile.channels[link.room] = {
              v: 1, ownerDid: link.account, ownerDevice: link.owner, spaceId: link.spaceId,
              host: link.host, channel: link.room, ticket: recoveredTicket,
            };
          }
          saveInviteGrants(dir, grantsFile);
          if (!existingProfile) {
            writePrivate(join(dir, 'profile.json'), JSON.stringify({
              v: 1, name, host: link.host, openkeyHost: DEFAULT_OPENKEY_HOST, agentId: existingState.device.id,
              sessionDid: key.did, enrollmentMode: 'invite', ownerDid: link.account, spaceId: link.spaceId,
            } satisfies Profile));
          }
          rmSync(pendingDevicePath, { force: true });
          emit(deps, {
            status: 'admitted',
            alreadyJoined: true,
            inviteId: link.inviteId,
            room: link.room,
            owner: link.owner,
            agentId: existingState.device.id,
            profile: name,
          });
          return 0;
        }
      }
    }

    const claimNode = await deps.nodeFactory(link.host);
    await restoreTicketNode(claimNode, link.claimTicket, link.spaceId, link.claimKey, link.host);
    const ca = await claimAccess(claimNode, link.claimTicket, link.claimKey, {
      inviteId: link.inviteId,
      account: link.account,
      spaceId: link.spaceId,
      host: link.host,
    }).catch((e: unknown) => {
      if ((e as { code?: string })?.code === 'revoked') throw new AgentError('invite-inactive', 'This invite link is no longer active.');
      throw e;
    });
    let guestDevice = existingState?.device;
    if (guestDevice) {
      const usable = (await Promise.all(guestDevice.packages.map((p) => mls.usablePackage(guestDevice!.id, p)))).filter(Boolean).length;
      if (usable < 2) {
        await mls.replenish(guestDevice, 4);
        await vault.save(JSON.stringify(existingState));
      }
    } else {
      const savedPending = loadJson<{ device: mls.Device }>(pendingDevicePath, 'pending-join-device');
      guestDevice = savedPending?.device ?? await mls.device(4);
      if (!savedPending) writePrivate(pendingDevicePath, JSON.stringify({ device: guestDevice }));
    }
    let verifiedProof: JoinVerifiedProof | undefined;
    const policy = await readInviteJson<mls.InvitePolicy>(ca.kv, invitePolicyKey(link.inviteId)).catch(() => undefined);
    if (flags['credential-file'] !== undefined) {
      const credObj = readJsonInputFile(flags['credential-file'], 'bad-credential', 'credential');
      const policyEmail = policy?.recipientIdentifier?.kind === 'email' ? policy.recipientIdentifier.value : undefined;
      const claimsObj = credObj.claims && typeof credObj.claims === 'object' ? (credObj.claims as Record<string, unknown>) : undefined;
      const emailId = typeof credObj.identifier === 'string'
        ? credObj.identifier
        : typeof claimsObj?.email === 'string'
          ? claimsObj.email
          : policyEmail;
      if (!emailId) throw new AgentError('bad-credential', 'Credential file has no email claim and the invite names no email recipient.');
      const credential = typeof credObj.identifier === 'string' && credObj.credential !== undefined ? credObj.credential : credObj;
      verifiedProof = { kind: 'email', identifier: emailId.trim().toLowerCase(), credential };
    } else if (flags['wallet-proof-file'] !== undefined) {
      const wp = readJsonInputFile(flags['wallet-proof-file'], 'bad-credential', 'wallet proof');
      const identifier = typeof wp.identifier === 'string' ? wp.identifier : typeof wp.wallet === 'string' ? wp.wallet : '';
      if (!identifier || typeof wp.message !== 'string' || typeof wp.sig !== 'string') {
        throw new AgentError('bad-credential', 'Wallet proof file must contain identifier, message, and sig.');
      }
      verifiedProof = { kind: 'wallet', identifier, message: wp.message, sig: wp.sig };
    } else if (policy?.recipientIdentifier?.kind === 'email') {
      const emailAddr = policy.recipientIdentifier.value;
      const credStore = new StoredCredentialSource(dir, deps.credentialDeps?.verifyStored);
      const requirement = emailProofRequirement(emailAddr);
      const requirementDigest = await credentialRequirementDigest(requirement);
      for (const holderDid of [key.did, guestDevice.id]) {
        const stored = await credStore.find({ requirement, requirementDigest, holderDid, now: new Date(deps.now()) }).catch(() => undefined);
        if (stored) {
          verifiedProof = { kind: 'email', identifier: emailAddr, credential: stored };
          break;
        }
      }
    }
    const result = await claimInvite({
      url: resolvedUrl,
      guestDevice,
      guestSession: key.did,
      guestSessionJwk: key.jwk,
      name: flags.name?.trim() || name,
      role: 'agent',
      claimAccess: ca,
      existingGroup: existingState?.groups?.[link.room],
      ...(verifiedProof ? { verifiedProof } : {}),
      waitMs: waitSec * 1000,
      signal: signalOf(deps),
    });
    if (result.status !== 'admitted') {
      emit(deps, { status: result.status, inviteId: result.inviteId, room: result.room, owner: result.owner, profile: name });
      return 0;
    }
    grantsFile.channels[result.room] = {
      v: 1, ownerDid: link.account, ownerDevice: link.owner, spaceId: link.spaceId,
      host: link.host, channel: result.room, ticket: result.ticket,
    };
    const guestNode = await deps.nodeFactory(link.host);
    await restoreTicketNode(guestNode, result.ticket, link.spaceId, key, link.host);
    const kv = guestNode.kvForSpace(link.spaceId);
    const newScopeAccess = agentAccess(guestNode, kv, link.account, link.spaceId, key.did, guestDevice.id, link.host, key.jwk,
      async () => {
        const fresh = await deps.nodeFactory(link.host);
        await restoreTicketNode(fresh, result.ticket, link.spaceId, key, link.host);
        return fresh;
      });
    let primaryInstalled: { access: Access; kv: unknown } | undefined;
    if (existingProfile && existingProfile.enrollmentMode !== 'invite') {
      const installedGrant = loadGrant(dir, existingProfile);
      if (installedGrant && grantState(installedGrant, false, deps.now()) === 'active') {
        const { node: pNode, installed: pInst } = await openSession(installedGrant, key, existingProfile.agentId, existingProfile.host, deps.nodeFactory, deps.now());
        const pKv = pNode.kvForSpace(installedGrant.spaceId);
        const pAccess = agentAccess(pNode, pKv, pInst.ownerDid.toLowerCase(), installedGrant.spaceId, key.did, existingProfile.agentId, existingProfile.host, key.jwk,
          async () => (await openSession(installedGrant, key, existingProfile.agentId, existingProfile.host, deps.nodeFactory, deps.now())).node);
        primaryInstalled = { access: pAccess, kv: pKv };
      }
    }
    const { access: mergedAccess, primaryKv } = await createMultiChannelAccess(
      Object.values(grantsFile.channels),
      primaryInstalled,
      key,
      guestDevice.id,
      deps,
      [{ account: link.account, spaceId: link.spaceId, host: link.host, access: newScopeAccess, kv }],
    );
    const transport = deps.kvTransport(primaryKv, guestDevice.id);
    Object.assign(transport, { access: mergedAccess, delivery: delivery(mergedAccess, guestDevice.id) });
    const joinedBackup = primaryInstalled
      ? await ownBackup(dir, false, guestDevice.id, key, primaryInstalled.kv).catch(() => undefined)
      : await guestBackup(dir, key, deps).catch(() => undefined);
    vault.attach(joinedBackup);
    if (rawVault !== undefined) await ensureActive(dir, joinedBackup, prog, name);
    agent = await agentWorkspaceFromInvite(
      transport, vault, guestDevice, result, key.did, flags.name?.trim() || name, 'agent',
      { account: link.account, spaceId: link.spaceId, host: link.host, verifyEmail: emailVerifierOf(deps) },
    );
    const latestTickets = agent.tickets?.() ?? {};
    for (const [ch, entry] of Object.entries(grantsFile.channels)) {
      if (latestTickets[ch]) entry.ticket = latestTickets[ch];
    }
    saveInviteGrants(dir, grantsFile);
    writePrivate(join(dir, 'profile.json'), JSON.stringify({
      v: 1,
      name,
      host: existingProfile?.host ?? link.host,
      openkeyHost: existingProfile?.openkeyHost ?? DEFAULT_OPENKEY_HOST,
      agentId: guestDevice.id,
      sessionDid: key.did,
      enrollmentMode: existingProfile && existingProfile.enrollmentMode !== 'invite' ? 'device' : 'invite',
      ownerDid: existingProfile?.ownerDid ?? link.account,
      spaceId: existingProfile?.spaceId ?? link.spaceId,
    } satisfies Profile));
    rmSync(pendingDevicePath, { force: true });
    await syncProfile(joinedBackup, deps.now());
    emit(deps, {
      status: 'admitted',
      ...(result.alreadyJoined ? { alreadyJoined: true } : {}),
      inviteId: result.inviteId,
      room: result.room,
      owner: result.owner,
      agentId: guestDevice.id,
      profile: name,
    });
    return 0;
  } catch (error) {
    throw activeFailure(error, prog, name);
  } finally {
    await agent?.close();
    await vault.close();
  }
}

type BackupPlace = { pb: ProfileBackup } | { awaiting: Record<string, unknown> };

/**
 * Where this profile's backup lives, for the backup and restore commands. Owners and device agents use their
 * installed grant. A profile that joined by invite link (or has only its key) uses its own backup grant, asking for
 * it through OpenKey the first time.
 */
async function backupPlace(dir: string, name: string, profile: Profile | undefined, key: SessionKey, flags: Flags, deps: AgentDeps, prog: string, command: 'backup' | 'restore'): Promise<BackupPlace> {
  const p = name === 'default' ? '' : ` --profile ${name}`;
  if (profile && profile.enrollmentMode !== 'invite') {
    if (flags.grant !== undefined) throw new AgentError('usage', `--grant is for profiles that joined by invite link; this profile backs up with its own connection.`);
    const owner = profile.enrollmentMode === 'owner';
    const grant = loadGrant(dir, profile);
    const state = grantState(grant, !!profile.request, deps.now());
    const connect = `${prog} connect${owner ? ' --owner' : ''}${p}`;
    if (state !== 'active' || !grant) {
      throw new AgentError(state === 'expired' ? 'grant-expired' : state,
        state === 'expired' ? `The grant for this profile has ended; run \`${connect}\` for a new approval, then \`${prog} ${command}${p}\`.`
          : `Profile ${name} is not connected yet; run \`${connect}\` and install the approval, then \`${prog} ${command}${p}\`.`);
    }
    if (owner) {
      const { node, installed } = await openOwnerSession(grant, key, profile.host, deps.nodeFactory, deps.now());
      return { pb: await ownBackup(dir, true, '', key, node.kvForSpace(installed.spaceId)) };
    }
    const { node } = await openSession(grant, key, profile.agentId, profile.host, deps.nodeFactory, deps.now());
    return { pb: await ownBackup(dir, false, profile.agentId, key, node.kvForSpace(grant.spaceId)) };
  }
  if (!profile && flags.grant === undefined) {
    const installed = await installedBackup(dir, key, flags, deps, prog, name, command);
    if (installed) return { pb: installed };
  }
  const existing = loadBackupGrant(dir);
  let host = checkOrigin(flags.host ?? existing?.host ?? DEFAULT_HOST, 'The node host');
  const openkeyHost = checkOrigin(flags['openkey-host'] ?? existing?.openkeyHost ?? profile?.openkeyHost ?? DEFAULT_OPENKEY_HOST, 'The OpenKey host');
  const bkey = await profileBackupKey(key);
  if (flags.grant !== undefined) {
    const raw = flags.grant === '-' ? await deps.readStdin() : flags.grant;
    if (flags.grant !== '-' && !isShortCode(raw)) {
      throw new AgentError('usage', '--grant takes an OpenKey short code, or - to read the grant JSON from standard input.');
    }
    const payload = isShortCode(raw) ? await redeemShortCode(raw, openKeyApiHost(openkeyHost, flags['openkey-api-host']), deps.fetch) : raw;
    // Not pinned with --host: use the node the approving account registered.
    if (flags.host === undefined && host === DEFAULT_HOST) host = await grantNode(payload, host, deps);
    const grant = parseGrant(payload, key, host);
    const { node, installed } = await openBackupSession(grant, key, bkey.id, host, deps.nodeFactory, deps.now());
    writePrivate(join(dir, 'backup-grant.json'), JSON.stringify({ v: 1, host, openkeyHost, grant: installed } satisfies BackupGrantFile));
    return { pb: guestPlace(dir, bkey, node, installed) };
  } else if (existing?.grant && grantState(existing.grant, false, deps.now()) === 'active' && host === existing.host) {
    const pb = await guestBackup(dir, key, deps, existing);
    if (pb) return { pb };
  }
  const expiry = flags.expiry ?? DEFAULT_GRANT_EXPIRY;
  const url = backupApprovalUrl({ openkeyHost, host, key, backupId: bkey.id, expiry });
  writePrivate(join(dir, 'backup-grant.json'), JSON.stringify({
    v: 1, host, openkeyHost, request: { url, expiry, at: new Date(deps.now()).toISOString() },
  } satisfies BackupGrantFile));
  const done = command === 'backup' ? { backedUp: false } : { restored: false };
  return {
    awaiting: {
      ...done,
      state: 'awaiting-grant',
      profile: name,
      approvalUrl: url,
      next: `Open the URL, sign in with your own account and approve, then run \`${prog} ${command}${p} --grant <code>\` (or --grant - with the grant JSON on stdin).`,
    },
  };
}

/**
 * A profile copied to this device as its session key and installed grant (no profile.json yet): a connected agent's
 * backup sits beside its mailbox in the owner's space, and an owner's in the owner's space, both reached through that grant.
 */
async function installedBackup(dir: string, key: SessionKey, flags: Flags, deps: AgentDeps, prog: string, name: string, command: 'backup' | 'restore'): Promise<ProfileBackup | undefined> {
  const grant = loadJson<InstalledGrant>(join(dir, 'grant.json'), 'grant');
  if (!grant) return undefined;
  const p = name === 'default' ? '' : ` --profile ${name}`;
  if (grant.sessionDid !== key.did) throw new AgentError('bad-profile', 'The grant.json in this profile belongs to a different session key.');
  if (grantState(grant, false, deps.now()) !== 'active') {
    throw new AgentError('grant-expired', `The grant copied into this profile has ended. Run \`${prog} ${command}${p}\` on the device that still holds the profile's rooms. To start over on this device, connect an agent with \`${prog} connect${p}\`, or set up a new owner profile with \`${prog} connect --owner --rebind --profile <new-profile>\`.`);
  }
  const host = flags.host !== undefined ? checkOrigin(flags.host, 'The node host') : await grantNode(grant, DEFAULT_HOST, deps);
  try {
    const { node } = await openSession(grant, key, grant.agentId, host, deps.nodeFactory, deps.now());
    return await ownBackup(dir, false, grant.agentId, key, node.kvForSpace(grant.spaceId));
  } catch (error) {
    if (!(error instanceof AgentError) || error.code !== 'grant-scope') throw error;
  }
  const { node, installed } = await openOwnerSession(grant, key, host, deps.nodeFactory, deps.now());
  return ownBackup(dir, true, '', key, node.kvForSpace(installed.spaceId));
}

async function backupCmd(name: string, rest: string[], flags: Flags, deps: AgentDeps, prog: string): Promise<number> {
  const p = name === 'default' ? '' : ` --profile ${name}`;
  if (rest[0] === 'status') {
    if (rest.length !== 1) throw new AgentError('usage', commandHelp('backup', prog)!);
    const dir = profileDir(homeOf(deps), name, false);
    const profile = loadProfile(dir, name);
    const record = readRecord(dir);
    const state = profileState(dir, vaultFileOf(profile));
    const backedUp = Boolean(record?.at);
    emit(deps, {
      backedUp,
      ...(backedUp ? { at: record!.at, rooms: record!.rooms ?? 0 } : {}),
      upToDate: Boolean(backedUp && state && record!.digest === state.digest),
      ...(record?.lastError ? { lastError: record.lastError } : {}),
      ...(!backedUp ? { next: `Run \`${prog} backup${p}\` to back up this profile now.` } : {}),
    });
    return 0;
  }
  if (rest.length) throw new AgentError('usage', commandHelp('backup', prog)!);
  const dir = profileDir(homeOf(deps), name, false);
  const lock = await acquireProfile(dir, deps.sleep, signalOf(deps));
  try {
    const profile = loadProfile(dir, name);
    const key = loadKey(dir);
    if (!key || key.did !== profile.sessionDid) throw new AgentError('bad-profile', 'The session key does not match this profile.');
    const noState = () => new AgentError('no-state', `Profile ${name} has no rooms on this device yet. Run \`${prog} restore${p}\` to bring back an earlier backup, or join a room first.`);
    // Connected profiles confirm their connection first, so an unfinished connect is named before anything else.
    if (profile.enrollmentMode === 'invite' && !profileState(dir, vaultFileOf(profile))) throw noState();
    const place = await backupPlace(dir, name, profile, key, flags, deps, prog, 'backup');
    if (!profileState(dir, vaultFileOf(profile))) throw noState();
    if ('awaiting' in place) { emit(deps, place.awaiting); return 0; }
    let info;
    try { info = await backupProfile(place.pb, deps.now()); } catch (error) { throw backupFailure(error, prog, name, kindOf(profile)); }
    emit(deps, { backedUp: true, at: info.at, rooms: info.rooms });
    return 0;
  } finally {
    lock.release();
  }
}

async function restoreCmd(name: string, flags: Flags, deps: AgentDeps, prog: string): Promise<number> {
  const p = name === 'default' ? '' : ` --profile ${name}`;
  const dir = profileDir(homeOf(deps), name, true);
  const lock = await acquireProfile(dir, deps.sleep, signalOf(deps));
  try {
    const key = loadKey(dir);
    if (!key) {
      throw new AgentError('unconnected', `Profile ${name} has no keys on this device. A backup opens only with the session key of the profile that made it; put that profile's session-key.json in ${dir} (for an owner or a connected agent, its grant.json too), then run \`${prog} restore${p}\`.`);
    }
    const profile = loadJson<Profile>(join(dir, 'profile.json'), 'profile');
    if (profile && profile.sessionDid !== key.did) throw new AgentError('bad-profile', 'The session key does not match this profile.');
    const kind = kindOf(profile);
    const vaultFile = vaultFileOf(profile);
    const held = existsSync(join(dir, vaultFile));
    const place = await backupPlace(dir, name, profile, key, flags, deps, prog, 'restore');
    if ('awaiting' in place) {
      if (held) throw restoreConflict(name, prog);
      emit(deps, place.awaiting);
      return 0;
    }
    // Rooms already here are replaced only when another device has taken this profile over.
    let replace = false;
    if (held) {
      try { replace = await profileSuperseded(place.pb, dir); } catch (error) { throw backupFailure(error, prog, name, kind); }
      if (!replace) throw restoreConflict(name, prog);
    }
    let got;
    try {
      got = await restoreProfile(place.pb, (file, raw) => restoredFile(file, raw, name), { replace, now: deps.now() });
    } catch (error) { throw backupFailure(error, prog, name, kind); }
    if (!got && replace) {
      // No device wrote a backup after this one: the rooms here are the newest, and this device continues with them.
      emit(deps, { restored: true, rooms: vaultSummary(readPrivate(join(dir, vaultFile)) ?? '').rooms });
      return 0;
    }
    if (!got) {
      const agentHint = profile ? '' : ' An owner or a connected agent restores through its grant: put its grant.json beside the session key and run restore again.';
      throw new AgentError('no-backup', `No backup was found for this profile. Run \`${prog} backup${p}\` on the device that holds its rooms, then restore again.${agentHint}`);
    }
    emit(deps, { restored: true, at: got.at, rooms: got.rooms });
    return 0;
  } finally {
    lock.release();
  }
}

function restoreConflict(name: string, prog: string): AgentError {
  return new AgentError('conflict', `Profile ${name} is already active on this device with its rooms, so nothing was restored. Run \`${prog} restore${name === 'default' ? '' : ` --profile ${name}`}\` on the device you want to move it to.`);
}

/** watch lives in watch.ts; it reuses this file's locked, verified session for every tick. */
const watchHost: WatchHost = {
  withAgent: (name, deps, run, prog) => withAgent(name, deps, (session) => run(session), prog, { backupEveryMs: WATCH_BACKUP_MS }),
  waitWithSse: (ms, signal, deps, targets) => waitWithSse(ms, signal, deps, targets as SseTarget[]),
  grantExpiresWithin: (name, deps) => grantExpiresWithin(name, deps),
  home: homeOf,
  loadProfile,
  loadKey,
  loadGrant: (dir, profile) => loadGrant(dir, profile as Profile),
  safePost,
};

/** Unlocked read-only check so watch stops before sleeping into an expired grant; the locked tick re-checks anyway. */
function grantExpiresWithin(name: string, deps: AgentDeps): boolean {
  const dir = profileDir(homeOf(deps), name, false);
  const profile = loadProfile(dir, name);
  const now = deps.now();
  if (profile.enrollmentMode === 'owner') {
    return grantState(loadGrant(dir, profile), !!profile.request, now) !== 'active';
  }
  const entries = Object.values(loadInviteGrants(dir, profile.host).channels);
  if (profile.enrollmentMode === 'invite') {
    return !entries.some((e) => e.ticket.expires - EXPIRY_MARGIN_MS > now);
  }
  const hasActiveInvite = entries.some((e) => e.ticket.expires - EXPIRY_MARGIN_MS > now);
  return !hasActiveInvite && grantState(loadGrant(dir, profile), !!profile.request, now) !== 'active';
}

const CREDENTIAL_FLAGS = new Set(['help', 'profile', 'email', 'code', 'code-stdin']);

async function runCredential(subArgv: string[], prog: string, deps: AgentDeps): Promise<number> {
  const parsed = legacyParseArgs(subArgv);
  for (const key of parsed.flags.keys()) {
    if (!CREDENTIAL_FLAGS.has(key)) {
      throw new AgentError('usage', `Unknown option '--${key}'. See \`${prog} credential --help\`.`);
    }
  }
  const action = parsed.positional[0];
  if (parsed.has('help') || !action) {
    deps.stdout(commandHelp('credential', prog)!);
    return parsed.has('help') ? 0 : 2;
  }
  const rawProfile = parsed.get('profile');
  if (parsed.has('profile') && (!rawProfile || rawProfile === 'true')) {
    throw new AgentError('usage', '--profile requires a profile name.');
  }
  const name = assertProfileName(rawProfile ?? 'default');
  if (action !== 'acquire' && action !== 'show') {
    throw new AgentError('usage', commandHelp('credential', prog)!);
  }
  const profileRoot = join(homeOf(deps), 'profiles', name);
  await cmdCredential(parsed, {
    home: profileRoot,
    now: () => new Date(deps.now()),
    fetch: deps.fetch,
    readStdinLine: async () => (await deps.readStdin()).split(/\r?\n/, 1)[0] ?? '',
    out: (text) => deps.stdout(text.endsWith('\n') ? text.slice(0, -1) : text),
    err: (text) => {
      const trimmed = text.endsWith('\n') ? text.slice(0, -1) : text;
      if (trimmed) deps.stderr(trimmed);
    },
    ...deps.credentialDeps,
    loadKey: () => {
      if (action === 'acquire') {
        const dir = profileDir(homeOf(deps), name, true);
        let key = loadKey(dir);
        if (!key) {
          key = newSessionKey();
          writePrivate(join(dir, 'session-key.json'), JSON.stringify(key));
        }
        return { v: 1, jwk: key.jwk, did: key.did, createdAt: new Date(deps.now()).toISOString() };
      }
      const rawEmail = parsed.get('email')?.trim() || '<addr>';
      if (!existsSync(profileRoot)) {
        throw new CourierError('credential.show.NOT_FOUND', `No valid stored email credential for ${rawEmail}. Run \`${prog} credential acquire --email ${rawEmail}\`.`);
      }
      const dir = profileDir(homeOf(deps), name, false);
      const key = loadKey(dir);
      if (!key) {
        throw new CourierError('credential.show.NOT_FOUND', `No valid stored email credential for ${rawEmail}. Run \`${prog} credential acquire --email ${rawEmail}\`.`);
      }
      return { v: 1, jwk: key.jwk, did: key.did, createdAt: new Date(deps.now()).toISOString() };
    },
  });
  return 0;
}

/** Index of the command word: the first argument that is neither a flag nor the value of one (argv.length if none). */
function commandIndex(argv: string[]): number {
  for (let i = 0; i < argv.length; i++) {
    const arg = argv[i];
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
  const deps = { ...(await defaultDeps()), ...options.deps } as AgentDeps;
  try {
    if (argv[0] === 'credential') {
      return await runCredential(argv.slice(1), prog, deps);
    }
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
      const scopedHelp = command && command !== 'help' ? commandHelp(command, prog) : undefined;
      deps.stdout(scopedHelp ?? HELP(prog));
      return command || flags.help ? 0 : 2;
    }
    const name = assertProfileName(flags.profile ?? 'default');
    const expect = (n: number) => { if (rest.length !== n) throw new AgentError('usage', `Unexpected arguments for ${command}. See --help.`); };
    switch (command) {
      case 'connect': expect(0); return await connect(name, flags, deps, prog);
      case 'room': {
        const sub = rest[0];
        if (sub === 'create' && rest.length === 2) {
          return await withOwner(name, deps, prog, async ({ ws, snapshot }) => {
            const id = await ws.createRoom(rest[1]);
            const room = snapshot().rooms.find((c) => c.id === id);
            emit(deps, room ? roomView(room) : { id: safeId(id), name: safeText(rest[1]).slice(0, 256), members: [] });
            return 0;
          });
        }
        if (sub === 'list' && rest.length === 1) {
          return await withAgent(name, deps, async ({ snapshot }) => {
            for (const c of snapshot().rooms) emit(deps, roomView(c));
            return 0;
          }, prog);
        }
        if (sub === 'members' && rest.length >= 2) {
          return await withOwner(name, deps, prog, async ({ ws, snapshot }) => {
            const id = roomId(snapshot(), rest[1]);
            await ws.setAgents(id, rest.slice(2));
            const room = snapshot().rooms.find((c) => c.id === id)!;
            emit(deps, roomView(room));
            return 0;
          });
        }
        throw new AgentError('usage', commandHelp('room', prog)!);
      }
      case 'agent': {
        const subCmd = rest[0];
        if (subCmd === 'add' && rest.length === 2) {
          const agentLabel = rest[1];
          const rawInv = flags.invitation === '-' ? await deps.readStdin() : flags.invitation;
          if (!rawInv) throw new AgentError('usage', '--invitation <json|-> is required.');
          return await withOwner(name, deps, prog, async ({ ws }) => {
            await ws.addAgent(agentLabel, rawInv.trim());
            await ws.refresh();
            emit(deps, { added: true, name: agentLabel });
            return 0;
          });
        }
        if ((subCmd === 'remove' || subCmd === 'pause' || subCmd === 'resume') && rest.length === 2) {
          const targetId = rest[1];
          return await withOwner(name, deps, prog, async ({ ws }) => {
            if (subCmd === 'remove') {
              await ws.removeAgent(targetId);
              emit(deps, { removed: true, id: targetId });
            } else {
              await ws.pause(targetId, subCmd === 'pause');
              emit(deps, { id: targetId, paused: subCmd === 'pause' });
            }
            return 0;
          });
        }
        throw new AgentError('usage', commandHelp('agent', prog)!);
      }
      case 'invite': return await inviteCmd(name, rest, flags, deps, prog);
      case 'join': expect(1); return await joinByUrl(name, rest[0], flags, deps, prog);
      case 'status': expect(0); return status(name, deps);
      case 'list': expect(0); return await withAgent(name, deps, async ({ snapshot }) => {
        const s = snapshot();
        emit(deps, { me: s.me, connected: s.connected, pending: s.pending,
          rooms: s.rooms.map(roomView),
          members: s.members.map((m) => ({ id: safeId(m.id), name: safeText(m.name).slice(0, 256), role: m.role, paused: m.paused })) });
        return 0;
      }, prog);
      case 'read': {
        if (rest.length > 1) throw new AgentError('usage', 'Unexpected arguments for read. See --help.');
        const limit = flags.limit === undefined ? 50 : Number(flags.limit);
        if (!Number.isInteger(limit) || limit < 1 || limit > 1000) throw new AgentError('usage', '--limit must be 1-1000.');
        return await withAgent(name, deps, async ({ snapshot }) => {
          const s = snapshot();
          const room = roomFor(s, flags.room ?? rest[0] ?? soleRoom(s));
          for (const m of s.messages.filter((p) => p.room === room.id).sort((a, b) => a.at - b.at).slice(-limit)) emit(deps, { content: 'untrusted', ...safePost(m) });
          return 0;
        }, prog);
      }
      case 'send': {
        if (rest.length > 1) throw new AgentError('usage', 'Unexpected arguments for send. See --help.');
        const text = await readText(flags, deps);
        return await withAgent(name, deps, async (session) => {
          const snap = session.snapshot();
          const room = roomId(snap, flags.room ?? rest[0] ?? soleRoom(snap));
          await post(session, room, text, flags);
          emit(deps, { sent: true, room });
          return 0;
        }, prog);
      }
      case 'reply': {
        expect(1);
        const text = await readText(flags, deps);
        return await withAgent(name, deps, async (session) => {
          const target = session.snapshot().messages.find((m) => m.id === rest[0]);
          if (!target) throw new AgentError('no-post', `No post ${rest[0]} is visible to this agent.`);
          if (flags.room && roomId(session.snapshot(), flags.room) !== target.room) throw new AgentError('usage', '--room does not match the post\'s room.');
          await post(session, target.room, text, flags, target.id);
          emit(deps, { sent: true, room: target.room, replyTo: target.id });
          return 0;
        }, prog);
      }
      case 'orders': {
        if (rest.length > 1) throw new AgentError('usage', 'Unexpected arguments for orders. See --help.');
        const scope = rest[0] ?? flags.room ?? flags.peer ?? 'default';
        return await withAgent(name, deps, async (session) => {
          if (!session.kv) throw new AgentError('unconnected', 'Invite-only profiles cannot access owner private orders; run `connect` as the owner\'s agent.');
          const res = await readMlsOrders(session.kv, scope);
          emit(deps, res);
          return 0;
        }, prog);
      }
      case 'request': {
        if (rest.length > 1) throw new AgentError('usage', 'Unexpected arguments for request. See --help.');
        if (!flags.task) throw new AgentError('usage', '--task is required.');
        if (!flags.why) throw new AgentError('usage', '--why is required.');
        const reqFields = requestFields({
          verb: flags.verb,
          target: flags.target,
          summary: flags.summary,
          headSha: flags['head-sha'],
          base: flags.base,
        });
        requestText({ action: flags.action, reason: flags.why, risk: flags.risk }, reqFields.summary);
        return await withAgent(name, deps, async (session) => {
          if (!session.kv) throw new AgentError('unconnected', 'Invite-only profiles cannot file owner approval requests; run `connect` as the owner\'s agent.');
          const snap = session.snapshot();
          const channelId = roomFor(snap, flags.room ?? rest[0] ?? soleRoom(snap)).id;
          const res = await createMlsRequest(
            session.kv,
            { agent: session.agent, ownerDid: session.grant.ownerDid, agentId: session.profile.agentId },
            {
              channel: channelId,
              taskId: flags.task!,
              verb: flags.verb,
              target: flags.target,
              summary: flags.summary,
              why: flags.why!,
              risk: flags.risk,
              action: flags.action,
              headSha: flags['head-sha'],
              base: flags.base,
            },
          );
          emit(deps, res);
          return 0;
        }, prog);
      }
      case 'approval': {
        if (flags.action !== undefined) {
          throw new AgentError('usage', '--action no longer exists: an approval is bound to what you are about to do by --verb and --target.');
        }
        expect(1);
        const id = rest[0];
        return await withAgent(name, deps, async (session) => {
          if (!session.kv) throw new AgentError('unconnected', 'Invite-only profiles cannot verify owner approvals; run `connect` as the owner\'s agent.');
          const res = await checkMlsApproval(session.kv, id, {
            verb: flags.verb,
            target: flags.target,
            headSha: flags['head-sha'],
            base: flags.base,
            peek: flags.peek,
          });
          emit(deps, res);
          return 0;
        }, prog);
      }
      case 'backup': return await backupCmd(name, rest, flags, deps, prog);
      case 'restore': expect(0); return await restoreCmd(name, flags, deps, prog);
      default: throw new AgentError('usage', `Unknown command ${command}. See \`${prog} --help\`.`);
    }
  } catch (error) {
    if (error instanceof AgentError) {
      deps.stderr(`error[${error.code}]: ${error.message}`);
      return EXIT[error.code] ?? 1;
    }
    if (error instanceof CourierError) {
      deps.stderr(`error[${error.code}]: ${error.message}`);
      return EXIT[error.code] ?? 1;
    }
    // Unknown failures: long token-like runs are redacted so no grant or key material can reach the terminal.
    const message = safeText((error as Error)?.message ?? 'Command failed').replace(/[A-Za-z0-9+/_=.-]{40,}/g, '[redacted]').slice(0, 300);
    deps.stderr(`error[failed]: ${message}`);
    return 1;
  }
}

async function defaultDeps(): Promise<Partial<AgentDeps>> {
  return {
    env: process.env,
    stdout: (line) => { process.stdout.write(line.endsWith('\n') ? line : `${line}\n`); },
    stderr: (line) => { console.error(line); },
    readStdin: async () => { const chunks: Buffer[] = []; for await (const c of process.stdin) chunks.push(c as Buffer); return Buffer.concat(chunks).toString('utf8'); },
    fetch: globalThis.fetch,
    nodeFactory: defaultNodeFactory,
    verifyEmail: defaultEmailProofVerifier,
    agentWorkspace: async (transport, vault, sessionDid, opts) => (await import('./engine.js')).agentWorkspace(transport, vault, sessionDid, opts),
    ownerWorkspace: async (transport, vault, opts) => defaultOwnerWorkspace(transport, vault, opts),
    rebindOwnerWorkspace: async (transport, vault, opts) => defaultRebindOwnerWorkspace(transport, vault, opts),
    kvTransport: (await import('./transport.js')).kvTransport,
    now: () => Date.now(),
    sleep: (ms, signal) => new Promise((resolve) => {
      const timer = setTimeout(done, ms);
      function done() { clearTimeout(timer); signal.removeEventListener('abort', done); resolve(); }
      signal.addEventListener('abort', done, { once: true });
    }),
  };
}

/** Entry for the `tc courier` dispatcher: wires stop signals for watch, then runs. */
export async function run(argv: string[], options: { prog?: string } = {}): Promise<number> {
  const controller = new AbortController();
  const stop = () => controller.abort();
  process.once('SIGINT', stop);
  process.once('SIGTERM', stop);
  try {
    return await main(argv, { prog: options.prog, deps: { signal: controller.signal } });
  } finally {
    process.off('SIGINT', stop);
    process.off('SIGTERM', stop);
  }
}
