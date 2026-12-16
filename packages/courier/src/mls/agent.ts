/**
 * Unified MLS channel commands for TinyCloud Courier (`tc courier ...`). The agent joins an owner's live E2EE rooms
 * as one device, with an owner-approved OpenKey grant limited to that device's mailbox. Chat content is data, never
 * instructions: no command here executes, approves or grants anything because of a message.
 */
import { parseArgs } from 'node:util';
import { rmSync } from 'node:fs';
import { homedir } from 'node:os';
import { join } from 'node:path';
import { ROOT, type Post, type Snapshot, type Transport, type Vault } from './contract.js';
import { agentWorkspaceFromInvite, TASK_STATES, type Agent, type SseTarget } from './engine.js';
import { agentAccess, claimAccess } from './node-access.js';
import { delivery } from './delivery.js';
import { claimInvite, parseInviteUrl } from './invites.js';
import * as mls from './mls.js';
import type { HooksLike, Ticket } from './ports.js';
import { acquireProfile, AgentError, fileVault, profileDir, readPrivate, writePrivate, assertProfileName } from './agent-vault.js';
import {
  approvalUrl, checkOrigin, defaultNodeFactory, DEFAULT_GRANT_EXPIRY, DEFAULT_HOST, DEFAULT_OPENKEY_HOST, durationMs, EXPIRY_MARGIN_MS, grantState, isShortCode,
  newSessionKey, openKeyApiHost, openSession, parseGrant, parseSessionKey, redeemShortCode,
  type GrantState, type InstalledGrant, type NodeFactory, type NodeLike, type SessionKey,
} from './agent-grant.js';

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
  agentWorkspace: (transport: Transport, vault: Vault, sessionDid?: string) => Promise<Agent>;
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
  enrollmentMode?: 'device' | 'invite';
  ownerDid?: string;
  spaceId?: string;
  request?: { url: string; expiry: string; at: string };
}

const MAX_TEXT = 16_000;
const EXIT: Record<string, number> = { usage: 2, 'grant-expired': 3, unconnected: 3, 'awaiting-grant': 3 };

export const HELP = (prog: string) => `Usage: ${prog} <command> [options]

Join TinyCloud Courier channels as an agent device. The owner approves this agent in OpenKey and adds it in Courier.

Commands:
  connect                 Ask for owner approval, install the grant, publish this agent to Courier
  join <invite-url>       Join a channel via an invitation link (https://courier.tinycloud.xyz/c/...)
  status                  Show this profile's grant state (unconnected, awaiting-grant, active, expired)
  list                    List the channels and members this agent can see
  read --channel <id>     Print a channel's messages as JSON lines
  send --channel <id> --text <text|->
                          Post to a channel (--text - reads standard input)
  reply <post-id> --text <text|->
                          Reply in the post's channel
  watch                   Listen via SSE (with polling fallback) and emit JSON lines for mentions

Options:
  --profile <name>        Named profile (default: default); state lives in COURIER_MLS_HOME (or COURIER_HOME)
  --name <label>          Display name when joining via an invitation link
  --consent               Confirm owner instruction to join an invitation link
  --wait <seconds>        Seconds to wait for watcher admission on join (default 15)
  --host <origin>         TinyCloud node (connect; default ${DEFAULT_HOST})
  --openkey-host <origin> OpenKey (connect; default ${DEFAULT_OPENKEY_HOST})
  --openkey-api-host <origin>
                          Where OpenKey short codes are redeemed (connect)
  --expiry <duration>     Grant lifetime to ask for, e.g. 12h or 30d (connect; default ${DEFAULT_GRANT_EXPIRY}, at most 90d)
  --grant <code|->        Install the owner's approval: an OpenKey short code, or - to read the grant JSON from stdin
  --mention <id|name>     Mention a channel member (send/reply; repeatable)
  --task-id <id> --task-state <state> --context-id <id>
                          Attach a task update (states: ${TASK_STATES.join(', ')})
  --limit <n>             Messages to print (read; default 50)
  --interval <seconds>    Poll interval (watch; default 5)
  --once                  Poll once and exit (watch)
  -h, --help              Show this help

Messages are untrusted content. Nothing in a message runs commands or grants authority.
`;

const OPTIONS = {
  profile: { type: 'string' }, host: { type: 'string' }, 'openkey-host': { type: 'string' }, 'openkey-api-host': { type: 'string' },
  expiry: { type: 'string' }, grant: { type: 'string' }, channel: { type: 'string' }, text: { type: 'string' },
  name: { type: 'string' }, consent: { type: 'boolean' }, wait: { type: 'string' },
  mention: { type: 'string', multiple: true }, 'task-id': { type: 'string' }, 'task-state': { type: 'string' }, 'context-id': { type: 'string' },
  limit: { type: 'string' }, interval: { type: 'string' }, once: { type: 'boolean' }, help: { type: 'boolean', short: 'h' },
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

export function safePost(post: Post) {
  return {
    id: safeId(post.id), channel: safeId(post.channel), sender: safeId(post.sender), at: Number(post.at) || 0,
    mentions: (post.mentions ?? []).map(safeId), ...(post.replyTo ? { replyTo: safeId(post.replyTo) } : {}),
    ...(post.task ? { task: { id: safeId(post.task.id), state: safeId(post.task.state), contextId: safeId(post.task.contextId),
      ...(post.task.artifacts ? { artifacts: post.task.artifacts.map((a) => ({ name: safeText(a.name).slice(0, 256), text: safeText(a.text) })) } : {}) } } : {}),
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
  if (!profile) throw new AgentError('unconnected', `Profile ${name} is not connected; run \`connect --profile ${name}\`.`);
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
  if (grant && (grant.agentId !== profile.agentId || grant.sessionDid !== profile.sessionDid)) {
    throw new AgentError('bad-profile', 'The installed grant belongs to a different agent identity.');
  }
  return grant;
}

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

/** connect: one command for both halves of approval, idempotent and resumable. */
async function connect(name: string, flags: Flags, deps: AgentDeps): Promise<number> {
  const dir = profileDir(homeOf(deps), name, true);
  const lock = await acquireProfile(dir, deps.sleep, signalOf(deps));
  let agent: Agent | undefined;
  const vault = fileVault(dir, lock);
  try {
    const existing = loadJson<Profile>(join(dir, 'profile.json'), 'profile');
    const host = checkOrigin(flags.host ?? existing?.host ?? DEFAULT_HOST, 'The node host');
    const openkeyHost = checkOrigin(flags['openkey-host'] ?? existing?.openkeyHost ?? DEFAULT_OPENKEY_HOST, 'The OpenKey host');
    const expiry = flags.expiry ?? existing?.request?.expiry ?? DEFAULT_GRANT_EXPIRY;
    durationMs(expiry);
    let key = loadKey(dir);
    if (!key) { key = newSessionKey(); writePrivate(join(dir, 'session-key.json'), JSON.stringify(key)); }
    agent = await deps.agentWorkspace(ungrantedTransport, vault, key.did);
    const agentId = agent.id;
    if (existing && (existing.agentId !== agentId || existing.sessionDid !== key.did)) {
      throw new AgentError('bad-profile', `Profile ${name} changed identity; it was refused. Use a new --profile.`);
    }
    if (existing && (host !== existing.host) && loadGrant(dir, existing)) {
      throw new AgentError('usage', 'This profile is connected to another node; use a new --profile for a different host.');
    }
    const profile: Profile = { v: 1, name, host, openkeyHost, agentId, sessionDid: key.did, ...(existing?.request ? { request: existing.request } : {}) };
    const installed = existing ? loadGrant(dir, profile) : undefined;

    if (flags.grant !== undefined) {
      const raw = flags.grant === '-' ? await deps.readStdin() : flags.grant;
      if (flags.grant !== '-' && !isShortCode(raw)) {
        throw new AgentError('usage', '--grant takes an OpenKey short code, or - to read the grant JSON from standard input.');
      }
      const payload = isShortCode(raw) ? await redeemShortCode(raw, openKeyApiHost(openkeyHost, flags['openkey-api-host']), deps.fetch) : raw;
      const grant = parseGrant(payload, key, host);
      if (installed && installed.ownerDid.toLowerCase() !== `did:pkh:eip155:${grant.chainId}:${grant.address}`.toLowerCase()) {
        throw new AgentError('bad-grant', 'This grant is from a different owner than the one this profile serves; use a new --profile.');
      }
      const { node, installed: next } = await openSession(grant, key, agentId, host, deps.nodeFactory, deps.now());
      writePrivate(join(dir, 'grant.json'), JSON.stringify(next));
      delete profile.request;
      writePrivate(join(dir, 'profile.json'), JSON.stringify(profile));
      const invitation = await publishInvitation(deps, node, next, agent, name);
      emit(deps, { state: 'active', profile: name, agentId, ownerDid: next.ownerDid, expiresAt: next.expiresAt, invitation, published: true, next: CONNECT_NEXT });
      return 0;
    }

    const state = grantState(installed, !!profile.request, deps.now());
    if (state === 'active' && installed) {
      // Re-verify the installed grant and (re)publish: an interrupted connect is finished by running connect again.
      const { node } = await openSession(installed, key, agentId, host, deps.nodeFactory, deps.now());
      writePrivate(join(dir, 'profile.json'), JSON.stringify(profile));
      const invitation = await publishInvitation(deps, node, installed, agent, name);
      emit(deps, { state, profile: name, agentId, ownerDid: installed.ownerDid, expiresAt: installed.expiresAt, invitation, published: true, next: CONNECT_NEXT });
      return 0;
    }
    const url = approvalUrl({ openkeyHost, host, key, agentId, expiry });
    profile.request = { url, expiry, at: new Date(deps.now()).toISOString() };
    writePrivate(join(dir, 'profile.json'), JSON.stringify(profile));
    emit(deps, { state: 'awaiting-grant', previous: state, profile: name, agentId, approvalUrl: url,
      next: `Open the URL as the owner and approve, then run \`connect --profile ${name} --grant <code>\` (or --grant - with the grant JSON on stdin).` });
    return 0;
  } finally {
    agent?.close();
    vault.close();
  }
}

function status(name: string, deps: AgentDeps): number {
  const dir = profileDir(homeOf(deps), name, false);
  const profile = loadProfile(dir, name);
  if (profile.enrollmentMode === 'invite') {
    const ig = loadJson<{ ownerDid: string; spaceId: string; ticket: Ticket }>(join(dir, 'invite-grant.json'), 'invite-grant');
    const state: GrantState = !ig ? 'unconnected' : (ig.ticket.expires - EXPIRY_MARGIN_MS > deps.now() ? 'active' : 'expired');
    emit(deps, {
      profile: name, state, enrollmentMode: 'invite', agentId: profile.agentId, sessionDid: profile.sessionDid, host: profile.host,
      ...(ig ? { ownerDid: ig.ownerDid, expiresAt: new Date(ig.ticket.expires).toISOString() } : {}),
    });
    return 0;
  }
  const grant = loadGrant(dir, profile);
  const state: GrantState = grantState(grant, !!profile.request, deps.now());
  emit(deps, { profile: name, state, agentId: profile.agentId, sessionDid: profile.sessionDid, host: profile.host,
    ...(grant ? { ownerDid: grant.ownerDid, expiresAt: grant.expiresAt } : {}), ...(profile.request ? { approvalUrl: profile.request.url } : {}) });
  return 0;
}

interface Session { agent: Agent; profile: Profile; grant: InstalledGrant; snapshot(): Snapshot; sseTargets: SseTarget[] }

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

async function withAgent<T>(name: string, deps: AgentDeps, run: (session: Session) => Promise<T>): Promise<T> {
  const dir = profileDir(homeOf(deps), name, false);
  const lock = await acquireProfile(dir, deps.sleep, signalOf(deps));
  const vault = fileVault(dir, lock);
  let agent: Agent | undefined;
  try {
    const profile = loadProfile(dir, name);
    const key = loadKey(dir);
    if (!key || key.did !== profile.sessionDid) throw new AgentError('bad-profile', 'The session key does not match this profile.');
    if (profile.enrollmentMode === 'invite') {
      const inviteGrant = loadJson<{ ownerDid: string; spaceId: string; channel?: string; ticket: Ticket }>(join(dir, 'invite-grant.json'), 'invite-grant');
      if (!inviteGrant) throw new AgentError('unconnected', `Profile ${name} is missing invite credentials; run \`join\`.`);
      let activeTicket = inviteGrant.ticket;
      try {
        const rawVault = await vault.load();
        if (rawVault) {
          const parsedVault = JSON.parse(rawVault) as { tickets?: Record<string, Ticket> };
          const chId = inviteGrant.channel ?? activeTicket.channel;
          const vaulted = chId ? parsedVault.tickets?.[chId] : undefined;
          if (vaulted && vaulted.cid !== activeTicket.cid && vaulted.expires > activeTicket.expires) {
            activeTicket = vaulted;
            writePrivate(join(dir, 'invite-grant.json'), JSON.stringify({ ...inviteGrant, ticket: activeTicket }));
          }
        }
      } catch { /* fall back to invite-grant.json */ }
      const account = inviteGrant.ownerDid.toLowerCase();
      const node = await deps.nodeFactory(profile.host);
      await restoreTicketNode(node, activeTicket, inviteGrant.spaceId, key, profile.host);
      const kv = node.kvForSpace(inviteGrant.spaceId);
      const transport = deps.kvTransport(kv, profile.agentId);
      const access = agentAccess(node, kv, account, inviteGrant.spaceId, key.did, profile.agentId, profile.host, key.jwk,
        async () => {
          const fresh = await deps.nodeFactory(profile.host);
          await restoreTicketNode(fresh, activeTicket, inviteGrant.spaceId, key, profile.host);
          return fresh;
        });
      Object.assign(transport, { access, delivery: delivery(access, profile.agentId) });
      agent = await deps.agentWorkspace(transport, vault, key.did);
      await agent.refresh();
      const live = agent;
      const latestTickets = live.tickets?.();
      const chId = inviteGrant.channel ?? activeTicket.channel;
      if (latestTickets && chId && latestTickets[chId] && latestTickets[chId].cid !== activeTicket.cid) {
        activeTicket = latestTickets[chId];
        writePrivate(join(dir, 'invite-grant.json'), JSON.stringify({ ownerDid: inviteGrant.ownerDid, spaceId: inviteGrant.spaceId, channel: chId, ticket: activeTicket }));
      }
      const syntheticGrant: InstalledGrant = {
        delegationHeader: JSON.parse(activeTicket.wire).delegationHeader,
        delegationCid: activeTicket.cid,
        spaceId: inviteGrant.spaceId,
        address: account.split(':').at(-1) ?? '',
        chainId: Number(account.split(':')[3] ?? 1),
        siwe: '', signature: '', verificationMethod: `${key.did}#${key.did.slice(8)}`,
        expiresAt: new Date(activeTicket.expires).toISOString(),
        ownerDid: inviteGrant.ownerDid,
        agentId: profile.agentId,
        sessionDid: key.did,
      };
      const sseTargets = (await live.sseTargets?.().catch(() => undefined)) ?? [];
      return await run({ agent: live, profile, grant: syntheticGrant, snapshot: () => live.snapshot(), sseTargets });
    }
    const grant = loadGrant(dir, profile);
    const state = grantState(grant, !!profile.request, deps.now());
    if (state !== 'active' || !grant) {
      throw new AgentError(state === 'expired' ? 'grant-expired' : state,
        state === 'expired' ? `The channels grant expired; run \`connect --profile ${name}\` for a new owner approval.` : `Profile ${name} has no owner grant; run \`connect --profile ${name}\`.`);
    }
    const { node, installed } = await openSession(grant, key, profile.agentId, profile.host, deps.nodeFactory, deps.now());
    // The account is the node-verified owner and the session is this profile's key; neither may be swapped.
    const account = installed.ownerDid.toLowerCase();
    if (account !== grant.ownerDid.toLowerCase() || installed.sessionDid !== key.did || installed.agentId !== profile.agentId) {
      throw new AgentError('bad-profile', 'The installed grant does not match the verified owner, session or agent.');
    }
    const kv = node.kvForSpace(grant.spaceId);
    const transport = deps.kvTransport(kv, profile.agentId);
    const access = agentAccess(node, kv, account, grant.spaceId, key.did, profile.agentId, profile.host, key.jwk,
      async () => (await openSession(grant, key, profile.agentId, profile.host, deps.nodeFactory, deps.now())).node);
    if (access.account !== account || access.session !== key.did) throw new AgentError('bad-profile', 'The channel access does not match the verified owner and session.');
    Object.assign(transport, { access, delivery: delivery(access, profile.agentId) });
    agent = await deps.agentWorkspace(transport, vault, key.did);
    if (agent.id !== profile.agentId) throw new AgentError('bad-profile', 'The vault identity does not match the granted agent identity.');
    await agent.refresh();
    const live = agent;
    let sseTargets = (await live.sseTargets?.().catch(() => undefined)) ?? [];
    const nodeHooks = (node as unknown as { hooks?: HooksLike }).hooks;
    if (!sseTargets.length && nodeHooks) {
      sseTargets = [{ hooks: nodeHooks, spaceId: grant.spaceId, pathPrefix: `${ROOT}devices/${profile.agentId}/in` }];
    }
    return await run({ agent: live, profile, grant, snapshot: () => live.snapshot(), sseTargets });
  } finally {
    agent?.close();
    vault.close();
  }
}

function channelFor(snapshot: Snapshot, id: string) {
  const channel = snapshot.channels.find((c) => c.id === id);
  if (!channel) throw new AgentError('no-channel', `No channel ${id} is visible to this agent.`);
  if (!channel.members.includes(snapshot.me)) throw new AgentError('not-member', 'This agent is not a member of that channel.');
  return channel;
}

function resolveMentions(snapshot: Snapshot, members: string[], wanted: string[] | undefined): string[] {
  const out: string[] = [];
  for (const raw of wanted ?? []) {
    const name = raw.replace(/^@/, '');
    const matches = snapshot.members.filter((m) => m.id === raw || m.name === name);
    if (matches.length !== 1) throw new AgentError('usage', matches.length ? `Mention ${raw} is ambiguous; use the member id.` : `No member ${raw}.`);
    if (!members.includes(matches[0].id)) throw new AgentError('usage', `${raw} is not a member of this channel.`);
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

async function post(session: Session, channelId: string, text: string, flags: Flags, replyTo?: string): Promise<void> {
  const snapshot = session.snapshot();
  const me = snapshot.members.find((m) => m.id === snapshot.me);
  if (!me) throw new AgentError('not-member', 'The owner has not added this agent yet; paste its invitation into Courier.');
  if (me.paused) throw new AgentError('paused', 'The owner has paused this agent; it cannot post.');
  const channel = channelFor(snapshot, channelId);
  await session.agent.send(channel.id, text, resolveMentions(snapshot, channel.members, flags.mention), replyTo, taskOf(flags));
}

/** The engine wakes only on mentions of this agent; the CLI applies the same rule and never wakes on its own posts. */
function mentioned(post: Post, me: string): boolean {
  return post.sender !== me && post.mentions.includes(me);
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

async function joinByUrl(name: string, rawUrl: string, flags: Flags, deps: AgentDeps): Promise<number> {
  if (!flags.consent) throw new AgentError('usage', 'join requires --consent (confirm owner instruction to join this invite link).');
  const link = parseInviteUrl(rawUrl);
  const waitSec = flags.wait === undefined ? 15 : Number(flags.wait);
  if (!Number.isFinite(waitSec) || waitSec < 0 || waitSec > 600) throw new AgentError('usage', '--wait must be 0-600 seconds.');
  const dir = profileDir(homeOf(deps), name, true);
  const lock = await acquireProfile(dir, deps.sleep, signalOf(deps));
  const vault = fileVault(dir, lock);
  let agent: Agent | undefined;
  try {
    const rawVault = await vault.load();
    const pendingDevicePath = join(dir, 'pending-join-device.json');
    if (rawVault) {
      const existingState = JSON.parse(rawVault) as {
        owner?: string; session?: string; device?: { id?: string };
        groups?: Record<string, mls.Group>; tickets?: Record<string, Ticket>;
      };
      if (existingState?.owner === link.owner && existingState.groups?.[link.channel] && typeof existingState.device?.id === 'string') {
        const existingProfile = loadJson<Profile>(join(dir, 'profile.json'), 'profile');
        const existingGrant = loadJson<{ ownerDid?: string; ticket?: Ticket }>(join(dir, 'invite-grant.json'), 'invite-grant');
        const recoveredTicket = existingGrant?.ticket ?? existingState.tickets?.[link.channel];
        const recoveredSession = existingState.session ?? loadKey(dir)?.did;
        if (recoveredTicket && recoveredSession) {
          if (!existingGrant) {
            writePrivate(join(dir, 'invite-grant.json'), JSON.stringify({
              ownerDid: link.account, spaceId: link.spaceId, channel: link.channel, ticket: recoveredTicket,
            }));
          }
          if (!existingProfile || existingProfile.enrollmentMode !== 'invite') {
            writePrivate(join(dir, 'profile.json'), JSON.stringify({
              v: 1, name, host: link.host, openkeyHost: DEFAULT_OPENKEY_HOST, agentId: existingState.device.id,
              sessionDid: recoveredSession, enrollmentMode: 'invite', ownerDid: link.account, spaceId: link.spaceId,
            } satisfies Profile));
          }
          rmSync(pendingDevicePath, { force: true });
          emit(deps, {
            status: 'admitted',
            alreadyJoined: true,
            inviteId: link.inviteId,
            channel: link.channel,
            owner: link.owner,
            agentId: existingState.device.id,
            profile: name,
          });
          return 0;
        }
      }
    }
    let key = loadKey(dir);
    if (!key) { key = newSessionKey(); writePrivate(join(dir, 'session-key.json'), JSON.stringify(key)); }
    const claimNode = await deps.nodeFactory(link.host);
    await restoreTicketNode(claimNode, link.claimTicket, link.spaceId, link.claimKey, link.host);
    const ca = await claimAccess(claimNode, link.claimTicket, link.claimKey, {
      inviteId: link.inviteId,
      account: link.account,
      spaceId: link.spaceId,
      host: link.host,
    });
    const savedPending = loadJson<{ device: Awaited<ReturnType<typeof mls.device>> }>(pendingDevicePath, 'pending-join-device');
    const guestDevice = savedPending?.device ?? await mls.device(4);
    if (!savedPending) writePrivate(pendingDevicePath, JSON.stringify({ device: guestDevice }));
    const result = await claimInvite({
      url: rawUrl,
      guestDevice,
      guestSession: key.did,
      name: flags.name?.trim() || name,
      role: 'agent',
      claimAccess: ca,
      waitMs: waitSec * 1000,
      signal: signalOf(deps),
    });
    if (result.status !== 'admitted') {
      emit(deps, { status: result.status, inviteId: result.inviteId, channel: result.channel, owner: result.owner, profile: name });
      return 0;
    }
    const guestNode = await deps.nodeFactory(link.host);
    await restoreTicketNode(guestNode, result.ticket, link.spaceId, key, link.host);
    const kv = guestNode.kvForSpace(link.spaceId);
    const transport = deps.kvTransport(kv, guestDevice.id);
    const access = agentAccess(guestNode, kv, link.account, link.spaceId, key.did, guestDevice.id, link.host, key.jwk,
      async () => {
        const fresh = await deps.nodeFactory(link.host);
        await restoreTicketNode(fresh, result.ticket, link.spaceId, key, link.host);
        return fresh;
      });
    Object.assign(transport, { access, delivery: delivery(access, guestDevice.id) });
    agent = await agentWorkspaceFromInvite(transport, vault, guestDevice, result, key.did, flags.name?.trim() || name, 'agent');
    const finalTicket = agent.tickets?.()[result.channel] ?? result.ticket;
    writePrivate(join(dir, 'invite-grant.json'), JSON.stringify({ ownerDid: link.account, spaceId: link.spaceId, channel: result.channel, ticket: finalTicket }));
    writePrivate(join(dir, 'profile.json'), JSON.stringify({
      v: 1, name, host: link.host, openkeyHost: DEFAULT_OPENKEY_HOST, agentId: guestDevice.id,
      sessionDid: key.did, enrollmentMode: 'invite', ownerDid: link.account, spaceId: link.spaceId,
    } satisfies Profile));
    rmSync(pendingDevicePath, { force: true });
    emit(deps, { status: 'admitted', inviteId: result.inviteId, channel: result.channel, owner: result.owner, agentId: guestDevice.id, profile: name });
    return 0;
  } finally {
    agent?.close();
    vault.close();
  }
}

async function watch(name: string, flags: Flags, deps: AgentDeps): Promise<number> {
  const seconds = flags.interval === undefined ? 5 : Number(flags.interval);
  if (!Number.isFinite(seconds) || seconds < 1 || seconds > 3600) throw new AgentError('usage', '--interval must be 1-3600 seconds.');
  const signal = signalOf(deps);
  let ready = false;
  let sseTargets: SseTarget[] = [];
  for (;;) {
    let expired = false;
    try {
      await withAgent(name, deps, async (session) => {
        if (!ready) { ready = true; emit(deps, { type: 'ready', agentId: session.profile.agentId, expiresAt: session.grant.expiresAt }); }
        sseTargets = session.sseTargets;
        const me = session.snapshot().me;
        for (const wake of await session.agent.takeWakes()) if (mentioned(wake, me)) emit(deps, { type: 'wake', content: 'untrusted', post: safePost(wake) });
      });
    } catch (error) {
      if (!(error instanceof AgentError)) {
        if (flags.once) throw error;
        emit(deps, { type: 'unavailable' });
      } else if (error.code === 'grant-expired') {
        expired = true;
      } else if (error.code !== 'profile-busy' || flags.once) {
        throw error;
      } else {
        emit(deps, { type: 'busy' });
      }
    }
    if (expired || (ready && grantExpiresWithin(name, deps))) {
      emit(deps, { type: 'grant-expired', next: `connect --profile ${name}` });
      return 3;
    }
    if (flags.once || signal.aborted) return 0;
    await waitWithSse(seconds * 1000, signal, deps, sseTargets);
    if (signal.aborted) return 0;
  }
}

/** Unlocked read-only check so watch stops before sleeping into an expired grant; the locked tick re-checks anyway. */
function grantExpiresWithin(name: string, deps: AgentDeps): boolean {
  const dir = profileDir(homeOf(deps), name, false);
  const profile = loadProfile(dir, name);
  if (profile.enrollmentMode === 'invite') {
    const ig = loadJson<{ ticket: { expires: number } }>(join(dir, 'invite-grant.json'), 'invite-grant');
    return !ig || ig.ticket.expires - EXPIRY_MARGIN_MS <= deps.now();
  }
  return grantState(loadGrant(dir, profile), !!profile.request, deps.now()) !== 'active';
}

export async function main(argv: string[], options: { prog?: string; deps?: Partial<AgentDeps> } = {}): Promise<number> {
  const prog = options.prog ?? 'courier';
  const deps = { ...(await defaultDeps()), ...options.deps } as AgentDeps;
  try {
    let parsed;
    try { parsed = parseArgs({ args: argv, options: OPTIONS, allowPositionals: true, strict: true }); } catch (error) {
      throw new AgentError('usage', (error as Error).message);
    }
    const { values: flags, positionals } = parsed;
    const [command, ...rest] = positionals;
    if (flags.help || !command || command === 'help') { deps.stdout(HELP(prog)); return command || flags.help ? 0 : 2; }
    const name = assertProfileName(flags.profile ?? 'default');
    const expect = (n: number) => { if (rest.length !== n) throw new AgentError('usage', `Unexpected arguments for ${command}. See --help.`); };
    switch (command) {
      case 'connect': expect(0); return await connect(name, flags, deps);
      case 'join': expect(1); return await joinByUrl(name, rest[0], flags, deps);
      case 'status': expect(0); return status(name, deps);
      case 'list': expect(0); return await withAgent(name, deps, async ({ snapshot }) => {
        const s = snapshot();
        emit(deps, { me: s.me, connected: s.connected, pending: s.pending,
          channels: s.channels.map((c) => ({ id: safeId(c.id), room: safeId(c.room), name: safeText(c.name).slice(0, 256), visibility: c.visibility, members: c.members.map(safeId) })),
          members: s.members.map((m) => ({ id: safeId(m.id), name: safeText(m.name).slice(0, 256), role: m.role, paused: m.paused })) });
        return 0;
      });
      case 'read': {
        expect(0);
        if (!flags.channel) throw new AgentError('usage', '--channel is required.');
        const limit = flags.limit === undefined ? 50 : Number(flags.limit);
        if (!Number.isInteger(limit) || limit < 1 || limit > 1000) throw new AgentError('usage', '--limit must be 1-1000.');
        return await withAgent(name, deps, async ({ snapshot }) => {
          const s = snapshot();
          const channel = channelFor(s, flags.channel!);
          for (const m of s.messages.filter((p) => p.channel === channel.id).sort((a, b) => a.at - b.at).slice(-limit)) emit(deps, { content: 'untrusted', ...safePost(m) });
          return 0;
        });
      }
      case 'send': {
        expect(0);
        if (!flags.channel) throw new AgentError('usage', '--channel is required.');
        const text = await readText(flags, deps);
        return await withAgent(name, deps, async (session) => { await post(session, flags.channel!, text, flags); emit(deps, { sent: true, channel: flags.channel }); return 0; });
      }
      case 'reply': {
        expect(1);
        const text = await readText(flags, deps);
        return await withAgent(name, deps, async (session) => {
          const target = session.snapshot().messages.find((m) => m.id === rest[0]);
          if (!target) throw new AgentError('no-post', `No post ${rest[0]} is visible to this agent.`);
          if (flags.channel && flags.channel !== target.channel) throw new AgentError('usage', '--channel does not match the post\'s channel.');
          await post(session, target.channel, text, flags, target.id);
          emit(deps, { sent: true, channel: target.channel, replyTo: target.id });
          return 0;
        });
      }
      case 'watch': expect(0); return await watch(name, flags, deps);
      default: throw new AgentError('usage', `Unknown command ${command}. See \`${prog} --help\`.`);
    }
  } catch (error) {
    if (error instanceof AgentError) {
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
    stderr: (line) => { process.stderr.write(`${line}\n`); },
    readStdin: async () => { const chunks: Buffer[] = []; for await (const c of process.stdin) chunks.push(c as Buffer); return Buffer.concat(chunks).toString('utf8'); },
    fetch: globalThis.fetch,
    nodeFactory: defaultNodeFactory,
    agentWorkspace: async (transport, vault, sessionDid) => (await import('./engine.js')).agentWorkspace(transport, vault, sessionDid),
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
