// Courier v2 engine (vault v5): wallet-rooted capabilities, multi-writer commit slots (0..15),
// RFC 9420 MLS External Commits for offline async joins, and `room.post` sender attribution.
// Every member verifies commits deterministically against the wallet account (`did:pkh:eip155`).
import * as mls from './mls.js';
import type {
  CommitAuth,
  Device,
  EmailProofVerifier,
  ExternalMemberCommitAuth,
  Group,
  InvitePolicyV3,
  MemberCommitAuth,
} from './mls.js';
import {
  ROOT,
  type CreatedInvite,
  type InviteInfo,
  type InviteMode,
  type Member,
  type Post,
  type Room,
  type Snapshot,
  type Transport,
  type Vault,
  type Workspace,
} from './contract.js';
import {
  INVITES,
  ROOMS,
  STREAM,
  type Connected,
  type Cursor,
  type HooksLike,
  type LogItem,
  type Ticket,
} from './ports.js';
import { EXT } from '../keys.js';
import { importHistoryArchive } from './history.js';
import {
  backedUpVault,
  BackupError,
  freshBackedUpVault,
  SUPERSEDED_MESSAGE,
  type BackupSyncOptions,
} from './backup.js';
import {
  verifyCapabilityProof,
  type CapabilityProof,
  type CourierAbility,
} from './capabilities.js';
import {
  decryptRoomMeta,
  encryptRoomMeta,
  generateMetaKey,
  listPrefixKeys,
  publishCommitSlot,
  readRevocationTombstones,
  readWinningCommit,
  revocationKey,
  roomMetaEncKey,
  roomMetaKey,
  signRevocationTombstone,
  signRoomMeta,
  verifyRoomMeta,
  type CommitSlotRecordV2,
} from './commits.js';
import {
  buildInviteUrl,
  DEFAULT_INVITE_BASE_URL,
  INVITE_LIFETIME_MS,
  invitePolicyKey,
  inviteStatusKey,
  newClaimKeyPair,
  parseVerifiedRecipient,
  readInviteJson,
  resolveLatestGroupInfo,
  signInviteStatusV3,
  validateCommitSlotAuth,
  type AsyncJoinResult,
} from './invites.js';

type Write = { key: string; value: string };
type Task = NonNullable<Post['task']>;

export type ErrorCode =
  | 'invalid-input'
  | 'not-found'
  | 'forbidden'
  | 'exhausted'
  | 'revoked'
  | 'paused'
  | 'closed'
  | 'not-ready'
  | 'conflict'
  | 'corrupt-vault'
  | 'superseded';

export class CourierError extends Error {
  constructor(readonly code: ErrorCode, message: string) {
    super(message);
    this.name = 'CourierError';
  }
}

class Retry extends Error {}
async function net<T>(fn: () => Promise<T>): Promise<T> {
  try {
    return await fn();
  } catch (e) {
    if (e instanceof Retry) throw e;
    throw new Retry('network unavailable');
  }
}

export interface SseTarget {
  hooks: HooksLike;
  spaceId: string;
  pathPrefix: string;
}

export interface Agent {
  id: string;
  invitation(): string;
  snapshot(): Snapshot;
  subscribe(listener: (s: Snapshot) => void): () => void;
  refresh(): Promise<void>;
  send(
    channel: string,
    text: string,
    mentions: string[],
    replyTo?: string,
    task?: Post['task'],
    a2a?: unknown,
  ): Promise<void>;
  takeWakes(): Promise<Post[]>;
  listen?(hint: () => void): () => void;
  tickets?(): Record<string, Ticket>;
  sseTargets?(): Promise<SseTarget[]>;
  close(): Promise<void>;
}

export interface OwnerWorkspace extends Workspace {
  renameRoom(room: string, name: string): Promise<void>;
  createInvite(
    room: string,
    opts?: { mode?: InviteMode; recipient?: string; baseUrl?: string; role?: 'human' | 'agent' },
  ): Promise<CreatedInvite>;
  setAgents(room: string, agents: string[]): Promise<void>;
  listInvites(room?: string): InviteInfo[];
  revokeInvite(inviteId: string): Promise<void>;
  revokeDevice(id: string, cid?: string): Promise<void>;
  importHistory(archive: { rooms: Room[]; messages: Post[] }): Promise<void>;
  takeWakes(): Promise<Post[]>;
}

export interface WorkspaceOptions {
  verifyEmail?: EmailProofVerifier;
  backup?: BackupSyncOptions;
  /** Wallet-rooted CapabilityProof for this device (or callback receiving signerDid). Falls back to `transport.access.capabilityProof?.(signerDid)`. */
  capabilityProof?: CapabilityProof | ((signerDid: string) => CapabilityProof | undefined);
  /** When true and holding `room.post`, messages are signed/attributed to `accountDid` (individual owner). */
  postAsIndividual?: boolean;
  /** Optional 32-byte Ed25519 seed so `mlsDeviceDid === sessionDid` directly (`chain: []`). */
  deviceSeed?: Uint8Array;
  displayName?: string;
  role?: 'human' | 'agent';
  host?: string;
}

// ---- limits & constants ----------------------------------------------------
const V = 5;
const AGENT_PACKAGES = 12;
const LOW_PACKAGES = 6;
const MAX_HELD_PACKAGES = 64;
const MAX_TEXT = 16000;
const MAX_MENTIONS = 32;
const MAX_MESSAGES = 5000;
const MAX_WOKEN = 4000;
const MAX_WAKES = 1000;
const MAX_PENDING = 256;
const MAX_CTL = 4096;
const MAX_COMMIT_RETRIES = 8;
const MAX_A2A_BYTES = 128 * 1024;
const RENEW_BEFORE_MS = 86_400_000;
const EXPIRED_MS = 300_000;
const RENEW_GAP_MS = 60_000;
const CHECK_MS = 900_000;
const CHECK_RETRY_MS = 30_000;
const LOOKAHEAD = 32;
const pairKey = (channel: string, agent: string) => `${channel}\n${agent}`;
const INVITE_KIND = 'courier-agent-invitation';
const DID = /^did:key:z[1-9A-HJ-NP-Za-km-z]{16,128}$/;
const SESSION = /^did:[a-z0-9]{1,16}:[A-Za-z0-9._:%-]{1,256}$/;
const ID = /^[A-Za-z0-9_-]{8,64}$/;
const TASK_ID = /^[A-Za-z0-9_.:-]{1,128}$/;
export const TASK_STATES = [
  'submitted',
  'working',
  'input-required',
  'completed',
  'canceled',
  'failed',
  'rejected',
  'auth-required',
  'unknown',
] as const;

const isStr = (x: unknown): x is string => typeof x === 'string';
const isObj = (x: unknown): x is Record<string, unknown> =>
  typeof x === 'object' && x !== null && !Array.isArray(x);
const clone = <T>(x: T): T => structuredClone(x);
const unique = (xs: string[]) => [...new Set(xs)];
const sameSet = (a: string[], b: string[]) => a.length === b.length && a.every((x) => b.includes(x));
const sleep = (ms: number) => new Promise<void>((r) => setTimeout(r, ms));

function rid(prefix: string): string {
  const b = new Uint8Array(12);
  globalThis.crypto.getRandomValues(b);
  return prefix + Array.from(b, (x) => x.toString(16).padStart(2, '0')).join('');
}

function cleanLabel(x: unknown, what: string): string {
  if (!isStr(x)) throw new CourierError('invalid-input', `${what} must be a string`);
  const v = x.trim();
  if (!v || v.length > 80 || /[\u0000-\u001f\u007f]/.test(v)) {
    throw new CourierError('invalid-input', `${what} must be 1-80 printable characters`);
  }
  return v;
}

function parseJson(s: string): unknown {
  try {
    return JSON.parse(s);
  } catch {
    return undefined;
  }
}

function connectedOf(t: Transport): Connected | undefined {
  const c = t as Partial<Connected>;
  return isObj(c.access) && isObj(c.delivery) ? (t as Connected) : undefined;
}

// ---- control mailbox helpers (for agent invitation discovery & welcome fallback) ----
const inbox = (id: string) => `${ROOT}devices/${id}/in/`;
const outbox = (id: string) => `${ROOT}devices/${id}/out/`;
const seqKey = (n: number) => String(n).padStart(12, '0');
function seqSet(prefix: string, keys: string[]): Set<number> {
  const out = new Set<number>();
  for (const k of keys) {
    if (!k.startsWith(prefix)) continue;
    const rest = k.slice(prefix.length);
    if (/^\d{12}$/.test(rest)) out.add(Number(rest));
  }
  return out;
}

interface Head {
  from: string;
  to: string;
  dir: 'in' | 'out';
  seq: number;
}
function parseTicket(x: unknown, channel: string): Ticket | undefined {
  if (!isObj(x)) return undefined;
  const { cid, subject, expires, wire } = x;
  if (!isStr(cid) || !isStr(subject) || !isStr(wire) || x.channel !== channel || !Number.isSafeInteger(expires)) {
    return undefined;
  }
  if (cid.length > 512 || subject.length > 512 || wire.length > 65536) return undefined;
  return { cid, channel, subject, expires: expires as number, wire };
}
type ControlBody =
  | { kind: 'welcome'; channel: string; welcome: string; auth: MemberCommitAuth; ticket?: Ticket; metaKey?: string }
  | { kind: 'ticket'; channel: string; ticket: Ticket }
  | { kind: 'removed'; channel: string; proof?: CapabilityProof }
  | { kind: 'revoked'; proof?: CapabilityProof }
  | { kind: 'pause'; paused: boolean; proof?: CapabilityProof }
  | { kind: 'packages'; packages: string[] };

async function encodeFrame(me: Device, head: Head, body: ControlBody): Promise<string> {
  const envelope = { v: V, ...head, body };
  return JSON.stringify({ ...envelope, sig: await mls.sign(me, JSON.stringify(envelope)) });
}

async function decodeFrame(raw: string, head: Head): Promise<ControlBody | undefined> {
  const o = parseJson(raw);
  if (!isObj(o) || o.v !== V || o.from !== head.from || o.to !== head.to || o.dir !== head.dir || o.seq !== head.seq) {
    return undefined;
  }
  if (!isStr(o.sig) || !isObj(o.body)) return undefined;
  const { sig, ...rest } = o;
  if (!(await mls.verify(head.from, JSON.stringify(rest), sig))) return undefined;
  return o.body as ControlBody;
}

// ---- post & metadata validation --------------------------------------------
function parseTask(x: unknown): Task | undefined | false {
  if (x === undefined) return undefined;
  if (!isObj(x) || !isStr(x.id) || !TASK_ID.test(x.id) || !isStr(x.contextId) || !TASK_ID.test(x.contextId)) {
    return false;
  }
  if (!(TASK_STATES as readonly unknown[]).includes(x.state)) return false;
  const task: Task = { id: x.id, state: x.state as string, contextId: x.contextId };
  if (x.artifacts !== undefined) {
    if (!Array.isArray(x.artifacts) || x.artifacts.length > 16) return false;
    const arts: { name: string; text: string }[] = [];
    for (const a of x.artifacts) {
      if (!isObj(a) || !isStr(a.name) || a.name.length > 200 || !isStr(a.text) || a.text.length > 64000) return false;
      arts.push({ name: a.name, text: a.text });
    }
    task.artifacts = arts;
  }
  return task;
}

function defaultA2AForPost(
  account: string,
  sender: string,
  role: 'ROLE_USER' | 'ROLE_AGENT',
  channel: string,
  postId: string,
  at: number,
  text: string,
  replyTo?: string,
  task?: Post['task'],
): Record<string, unknown> {
  if (task) {
    const norm = task.state.trim().toUpperCase().replace(/-/g, '_');
    const state = norm.startsWith('TASK_STATE_') ? norm : `TASK_STATE_${norm}`;
    return {
      id: task.id,
      contextId: task.contextId || channel,
      status: {
        state,
        timestamp: new Date(at).toISOString(),
        message: {
          messageId: postId,
          contextId: task.contextId || channel,
          taskId: task.id,
          role,
          parts: [{ text: text || state, mediaType: 'text/plain' }],
        },
      },
      ...(task.artifacts?.length
        ? {
            artifacts: task.artifacts.map((a, idx) => ({
              artifactId: `${task.id}-art-${idx}`,
              name: a.name,
              parts: [{ text: a.text, mediaType: 'text/markdown' }],
            })),
          }
        : {}),
      metadata: { [EXT]: {} },
    };
  }
  return {
    messageId: postId,
    contextId: channel,
    role,
    parts: [{ text, mediaType: 'text/plain' }],
    referenceTaskIds: [],
    metadata: {
      [EXT]: {
        from: { owner: account, agent: sender },
        intent: replyTo ? 'answer' : 'inform',
        inReplyTo: replyTo ?? null,
      },
    },
  };
}

function parsePost(raw: unknown, ch: Room, sender: string, asAccount?: string): Post | undefined {
  if (!isObj(raw) || raw.t !== 'post' || raw.room !== ch.id) return undefined;
  const { id, text, at, mentions, replyTo } = raw;
  if (!isStr(id) || !ID.test(id) || !isStr(text) || text.length > MAX_TEXT) return undefined;
  if (typeof at !== 'number' || !Number.isSafeInteger(at) || !Number.isFinite(new Date(at).getTime())) return undefined;
  if (!Array.isArray(mentions) || mentions.length > MAX_MENTIONS) return undefined;
  if (!mentions.every((m) => isStr(m) && ch.members.includes(m)) || unique(mentions as string[]).length !== mentions.length) {
    return undefined;
  }
  if (replyTo !== undefined && (!isStr(replyTo) || !ID.test(replyTo))) return undefined;
  const task = parseTask(raw.task);
  if (task === false) return undefined;
  if (!text && !task) return undefined;
  if (raw.a2a !== undefined && (!isObj(raw.a2a) || new TextEncoder().encode(JSON.stringify(raw.a2a)).length > MAX_A2A_BYTES)) {
    return undefined;
  }
  const post: Post = { id, room: ch.id, sender, ...(asAccount ? { asAccount } : {}), text, at, mentions: [...(mentions as string[])] };
  if (replyTo !== undefined) post.replyTo = replyTo;
  if (task) post.task = task;
  if (raw.a2a !== undefined) post.a2a = clone(raw.a2a);
  return post;
}

function parseMember(x: unknown): Member | undefined {
  if (!isObj(x) || !isStr(x.id) || !DID.test(x.id) || !isStr(x.name) || x.name.length > 80) return undefined;
  if ((x.role !== 'human' && x.role !== 'agent') || typeof x.paused !== 'boolean') return undefined;
  return { id: x.id, name: x.name, role: x.role, paused: x.paused };
}

function parseRoom(x: unknown, id: string): Room | undefined {
  if (!isObj(x) || x.id !== id || !isStr(x.name) || x.name.length > 80) return undefined;
  if (!Array.isArray(x.members) || !x.members.every((m) => isStr(m) && DID.test(m))) return undefined;
  return { id, name: x.name, members: unique(x.members as string[]) };
}

// ---- agent invitation ------------------------------------------------------
interface Invitation {
  id: string;
  session: string;
  packages: string[];
}
const inviteCanon = (id: string, session: string, packages: string[]) =>
  JSON.stringify({ v: V, kind: INVITE_KIND, id, session, packages });

export async function parseInvitation(text: string): Promise<Invitation> {
  const o = isStr(text) ? parseJson(text.trim()) : undefined;
  const bad = () => new CourierError('invalid-input', 'invalid agent invitation');
  if (!isObj(o) || o.v !== V || o.kind !== INVITE_KIND || !isStr(o.id) || !DID.test(o.id) || !isStr(o.session) || !SESSION.test(o.session) || !isStr(o.sig)) {
    throw bad();
  }
  if (!/^did:key:z6Mk[1-9A-HJ-NP-Za-km-z]{44}$/.test(o.session)) throw bad();
  const pk = o.packages;
  if (!Array.isArray(pk) || pk.length < 1 || pk.length > MAX_HELD_PACKAGES || !pk.every((p) => isStr(p) && p.length > 0 && p.length < 65536)) {
    throw bad();
  }
  const packages = pk as string[];
  if (unique(packages).length !== packages.length) throw bad();
  if (!(await mls.verify(o.id, inviteCanon(o.id, o.session, packages), o.sig))) throw bad();
  return { id: o.id, session: o.session, packages };
}

// ---- shared core state -----------------------------------------------------
interface Pend {
  channel: string;
  epoch: number;
  seq: number;
  value: string;
  post: string;
}
interface Tail {
  epoch: number;
  cursor: Cursor;
}
interface BaseState {
  v: 5;
  device: Device;
  fault?: string;
  rejected: number;
  pending: Pend[];
  ctl: Write[];
  groups: Record<string, Group>;
  tails: Record<string, Tail>;
  seqs: Record<string, { epoch: number; next: number }>;
  metaKeys: Record<string, string>;
  members: Member[];
  rooms: Room[];
  messages: Post[];
  wakes: Post[];
  woken: string[];
  revokedCids: string[];
  revokedDids: string[];
}

class Serial {
  private tail: Promise<unknown> = Promise.resolve();
  run<T>(fn: () => Promise<T>): Promise<T> {
    const r = this.tail.then(fn, fn);
    this.tail = r.catch(() => undefined);
    return r;
  }
}

function loadState<S>(raw: string | undefined, kind: 'owner' | 'agent'): S | undefined {
  if (raw === undefined) return undefined;
  const o = parseJson(raw);
  if (isObj(o) && Number.isSafeInteger(o.v) && (o.v as number) < V) {
    throw new CourierError(
      'corrupt-vault',
      `This Courier workspace uses an older format (v${o.v}). Start a fresh profile with \`courier connect --profile <name>\`.`,
    );
  }
  if (!isObj(o) || o.v !== V || o.kind !== kind || !isObj(o.device) || !Array.isArray(o.pending) || !Array.isArray(o.ctl)) {
    throw new CourierError('corrupt-vault', `Vault does not hold a v${V} ${kind} workspace.`);
  }
  return o as S;
}

abstract class Core<S extends BaseState> {
  protected closed = false;
  protected online = false;
  protected serial = new Serial();
  protected listeners = new Set<(s: Snapshot) => void>();
  protected saved: string;
  protected committed = false;
  protected verifyEmail?: EmailProofVerifier;
  protected capabilityProof?: CapabilityProof | ((signerDid: string) => CapabilityProof | undefined);
  protected postAsIndividual = false;

  constructor(protected t: Transport, protected vault: Vault, protected s: S) {
    this.saved = JSON.stringify(s);
  }

  setEmailVerifier(fn?: EmailProofVerifier) {
    this.verifyEmail = fn;
  }

  protected get me() {
    return this.s.device.id;
  }

  protected superseded() {
    return this.vault.superseded?.() === true;
  }

  protected async publishable() {
    if (this.superseded()) throw new CourierError('superseded', SUPERSEDED_MESSAGE);
    if (!this.vault.beforePublish) return true;
    try {
      await this.vault.beforePublish(this.committed ? undefined : this.saved);
      return true;
    } catch (e) {
      this.online = false;
      if ((e as { code?: unknown })?.code === 'superseded') {
        throw new CourierError('superseded', SUPERSEDED_MESSAGE);
      }
      return false;
    }
  }

  protected async rollback() {
    const durable = JSON.parse(this.saved) as S;
    for (const [id, g] of Object.entries(durable.groups)) {
      if (g.state !== this.s.groups[id]?.state) await mls.restoreUnpublished(g);
    }
    if (durable.device.secret !== this.s.device.secret) {
      mls.restoreUnpublishedDevice(durable.device, this.s.device);
    }
    this.s = durable;
  }

  protected async persist() {
    const j = JSON.stringify(this.s);
    await this.vault.save(j);
    this.saved = j;
    this.committed = true;
  }

  protected async saveIfChanged(before: string) {
    if (JSON.stringify(this.s) !== before) await this.persist();
  }

  protected conn(): Connected {
    const c = connectedOf(this.t);
    if (!c) throw new CourierError('not-ready', 'not connected');
    return c;
  }

  protected activeProof(): CapabilityProof | undefined {
    const raw = this.capabilityProof;
    if (typeof raw === 'function') return raw(this.me);
    if (raw) return raw;
    return connectedOf(this.t)?.access.capabilityProof?.(this.me);
  }

  protected revokedSet(): Set<string> {
    return new Set(this.s.revokedCids ?? []);
  }

  protected async hasAbility(ability: CourierAbility, room?: string, atMs: number = Date.now()): Promise<boolean> {
    const proof = this.activeProof();
    const account = connectedOf(this.t)?.access.account;
    if (!proof || !account) return false;
    try {
      await verifyCapabilityProof(proof, {
        account,
        room,
        ability,
        signerDid: this.me,
        atMs,
        revokedCids: this.revokedSet(),
      });
      return true;
    } catch {
      return false;
    }
  }

  protected enqueueCtl(key: string, value: string) {
    if (this.s.ctl.length >= MAX_CTL) throw new CourierError('exhausted', 'control queue full');
    this.s.ctl.push({ key, value });
  }

  protected async flushCtl() {
    if (!connectedOf(this.t)) return;
    if (this.s.ctl.length && !this.s.fault && !(await this.publishable())) return;
    while (this.s.ctl.length && !this.s.fault) {
      const w = this.s.ctl[0]!;
      try {
        await this.t.create(w.key, w.value);
      } catch {
        let cur: string | undefined;
        try {
          cur = await this.t.read(w.key);
        } catch {
          this.online = false;
          return;
        }
        if (cur === undefined) {
          this.online = false;
          return;
        }
        if (cur !== w.value) {
          this.s.fault = 'control conflict';
          this.online = false;
          return;
        }
      }
      this.s.ctl.shift();
      this.online = true;
    }
  }

  protected dropStale() {
    const stale = this.s.pending.filter((p) => this.s.groups[p.channel]?.epoch !== p.epoch);
    if (!stale.length) return;
    const ids = new Set(stale.map((p) => `${p.channel}\n${p.post}`));
    this.s.pending = this.s.pending.filter((p) => !stale.includes(p));
    this.s.messages = this.s.messages.filter((m) => !(m.sender === this.me && ids.has(`${m.room}\n${m.id}`)));
    this.s.rejected += stale.length;
  }

  protected async flushPosts() {
    this.dropStale();
    const c = connectedOf(this.t);
    if (!c || this.s.fault) return;
    if (this.s.pending.length && !(await this.publishable())) return;
    for (let i = 0; i < this.s.pending.length; ) {
      const p = this.s.pending[i]!;
      if (!this.canUse(p.channel) || this.s.pending.slice(0, i).some((q) => q.channel === p.channel)) {
        i++;
        continue;
      }
      try {
        await c.delivery.append(p.channel, p.epoch, this.me, p.seq, p.value);
      } catch {
        this.online = false;
        i++;
        continue;
      }
      this.s.pending.splice(i, 1);
      this.online = true;
    }
  }

  protected view(c: string, members: string[]): Room {
    const ch = this.s.rooms.find((x) => x.id === c);
    return ch ? { ...ch, members: [...members] } : { id: c, name: '', members: [...members] };
  }

  protected syncRoomMembers(roomId: string, memberIds: string[]) {
    const idx = this.s.rooms.findIndex((r) => r.id === roomId);
    if (idx < 0) {
      this.s.rooms.push({ id: roomId, name: '', members: [...memberIds] });
    } else {
      this.s.rooms[idx] = { ...this.s.rooms[idx]!, members: [...memberIds] };
    }
    for (const id of memberIds) {
      if (!this.s.members.some((m) => m.id === id)) {
        this.s.members.push({ id, name: id.slice(-8), role: 'agent', paused: false });
      }
    }
  }

  protected async sealRaw(roomId: string, inner: Record<string, unknown>, postToRecord?: Post) {
    if (this.s.pending.length >= MAX_PENDING) throw new CourierError('exhausted', 'too many unsent messages');
    const g = this.s.groups[roomId];
    if (!g) throw new CourierError('not-found', `room ${roomId} not found`);
    const E = g.epoch;
    const body = JSON.stringify({ ...inner, v: V, e: E, sender: this.me });
    const usePostProof =
      postToRecord !== undefined &&
      this.postAsIndividual &&
      (await this.hasAbility('room.post', roomId));
    const r = await mls.seal(g, body, usePostProof ? { postProof: this.activeProof(), revokedCids: this.revokedSet() } : undefined);
    this.s.groups[roomId] = r.group;
    let sq = this.s.seqs[roomId];
    if (!sq || sq.epoch !== E) sq = this.s.seqs[roomId] = { epoch: E, next: 0 };
    const seq = sq.next++;
    const postId = postToRecord?.id ?? rid('ctl_');
    this.s.pending.push({ channel: roomId, epoch: E, seq, value: r.packet, post: postId });
    if (postToRecord) {
      const recorded: Post = usePostProof
        ? { ...postToRecord, asAccount: connectedOf(this.t)?.access.account }
        : postToRecord;
      this.s.messages.push(recorded);
      this.trimMessages(this.s.messages);
    }
  }

  protected async sealPost(ch: Room, post: Post) {
    const { sender: _s, asAccount: _a, ...rest } = post;
    await this.sealRaw(ch.id, { t: 'post', ...rest }, post);
  }

  protected async drain(c: string) {
    const g = this.s.groups[c];
    const conn = connectedOf(this.t);
    if (!g || !conn || !this.canUse(c)) return;
    const E = g.epoch;
    let tail = this.s.tails[c];
    if (!tail || tail.epoch !== E) {
      const token = tail && tail.epoch < E ? tail.cursor.token : undefined;
      tail = { epoch: E, cursor: isStr(token) ? { seen: {}, token } : { seen: {} } };
      this.s.tails[c] = tail;
    }
    const senders = g.members.filter((m) => m !== this.me);
    if (!senders.length) return;
    await net(() => conn.delivery.drain(c, E, senders, tail!.cursor, (item) => this.receive(c, E, item)));
    this.online = true;
  }

  protected async receive(c: string, E: number, item: LogItem): Promise<boolean> {
    const g = this.s.groups[c];
    if (!g || g.epoch !== E || !isObj(item) || item.epoch !== E || item.sender === this.me || !g.members.includes(item.sender) || !isStr(item.value)) {
      this.s.rejected++;
      return false;
    }
    let r: { group: Group; sender: string; body: string; asAccount?: string };
    try {
      r = await mls.open(g, item.value, { revokedCids: this.revokedSet() });
    } catch {
      this.s.rejected++;
      return false;
    }
    if (r.sender !== item.sender) {
      await mls.restoreUnpublished(g);
      this.s.rejected++;
      return false;
    }
    this.s.groups[c] = r.group;
    const raw = parseJson(r.body);
    if (!isObj(raw) || raw.v !== V || raw.e !== E || raw.sender !== item.sender) {
      this.s.rejected++;
      return false;
    }

    if (raw.t === 'post') {
      if (raw.room !== c) {
        this.s.rejected++;
        return false;
      }
      const post = parsePost(raw, this.view(c, r.group.members), item.sender, r.asAccount);
      if (!post) {
        this.s.rejected++;
        return false;
      }
      if (this.s.messages.some((m) => m.id === post.id && m.room === c)) return true;
      this.s.messages.push(post);
      this.trimMessages(this.s.messages);
      this.onPost(post);
      return true;
    }

    if (raw.t === 'member-hello' && raw.room === c && isStr(raw.name) && (raw.role === 'human' || raw.role === 'agent')) {
      const role = this.roleForMemberHello(item.sender, raw.role);
      const existing = this.s.members.find((m) => m.id === item.sender);
      if (!existing) {
        this.upsertMember({ id: item.sender, name: raw.name.slice(0, 80), role, paused: false });
      } else if (existing.name === item.sender.slice(-8)) {
        existing.name = raw.name.slice(0, 80);
        existing.role = role;
      }
      return true;
    }

    if (raw.t === 'meta-sync' && raw.room === c) {
      const account = connectedOf(this.t)?.access.account;
      if (!account || !raw.proof) {
        this.s.rejected++;
        return false;
      }
      try {
        await verifyCapabilityProof(raw.proof, {
          account,
          room: c,
          ability: 'room.admit',
          signerDid: item.sender,
          atMs: Date.now(),
          revokedCids: this.revokedSet(),
        });
      } catch {
        this.s.rejected++;
        return false;
      }
      if (isStr(raw.metaKey)) this.s.metaKeys[c] = raw.metaKey;
      if (isStr(raw.name)) {
        const idx = this.s.rooms.findIndex((x) => x.id === c);
        if (idx >= 0) this.s.rooms[idx] = { ...this.s.rooms[idx]!, name: raw.name.slice(0, 80), members: [...r.group.members] };
        else this.s.rooms.push({ id: c, name: raw.name.slice(0, 80), members: [...r.group.members] });
      }
      if (Array.isArray(raw.members)) {
        for (const rm of raw.members) {
          const pm = parseMember(rm);
          if (pm) this.upsertMember(pm, true);
        }
      }
      return true;
    }

    if (raw.t === 'ticket-upgrade' && raw.room === c && raw.recipient === this.me && isObj(raw.ticket)) {
      this.onTicketUpgrade(c, raw.ticket as unknown as Ticket);
      return true;
    }

    return true;
  }

  protected roleForMemberHello(_sender: string, _claimed: 'human' | 'agent'): 'human' | 'agent' {
    return 'agent';
  }

  protected upsertMember(m: Member, applyPaused = false) {
    const idx = this.s.members.findIndex((x) => x.id === m.id);
    if (idx < 0) this.s.members.push(m);
    else {
      this.s.members[idx] = {
        ...this.s.members[idx]!,
        name: m.name,
        role: m.role,
        ...(applyPaused ? { paused: m.paused } : {}),
      };
    }
  }

  protected onPost(post: Post) {
    if (this.s.woken.includes(post.id)) return;
    const meMember = this.s.members.find((m) => m.id === this.me);
    if (meMember?.paused || !post.mentions.includes(this.me)) return;
    // Enforce agent-to-agent mention loop cap (max 6 consecutive agent replies).
    const senderMember = this.s.members.find((m) => m.id === post.sender);
    if (senderMember?.role === 'agent') {
      let agentChain = 1;
      let curReply = post.replyTo;
      const seen = new Set<string>([post.id]);
      while (curReply && !seen.has(curReply) && agentChain < 6) {
        seen.add(curReply);
        const parent = this.s.messages.find((m) => m.id === curReply && m.room === post.room);
        if (!parent) break;
        const pRole = this.s.members.find((m) => m.id === parent.sender)?.role;
        if (pRole !== 'agent') break;
        agentChain++;
        curReply = parent.replyTo;
      }
      if (agentChain >= 6) return;
    }
    this.s.woken.push(post.id);
    if (this.s.woken.length > MAX_WOKEN) this.s.woken.splice(0, this.s.woken.length - MAX_WOKEN);
    this.s.wakes.push(post);
    if (this.s.wakes.length > MAX_WAKES) this.s.wakes.splice(0, this.s.wakes.length - MAX_WAKES);
  }

  protected onTicketUpgrade(_room: string, _ticket: Ticket) {}
  protected async onSelfRemoved(_room: string) {}

  protected async advanceRoomCommits(room: string) {
    const c = connectedOf(this.t);
    if (!c) return;
    let kv: unknown;
    try {
      kv = await c.access.kv(room);
    } catch {
      return;
    }
    for (let steps = 0; steps < 64; steps++) {
      const g = this.s.groups[room];
      if (!g || !g.members.includes(this.me)) return;
      const nextEpoch = g.epoch + 1;
      const revoked = this.revokedSet();
      const winning = await readWinningCommit(kv, room, nextEpoch, async (rec) => {
        if (rec.kind === 'create' || !rec.commit) return false;
        return mls.isValidCommit(g, rec.commit, rec.auth, { revokedCids: revoked, verifyEmail: this.verifyEmail });
      });
      if (!winning) return;

      // Drain remaining old-epoch messages BEFORE advancing epoch keys.
      await this.drain(room).catch(() => undefined);

      const currentG = this.s.groups[room]!;
      const nextG = await mls.advance(currentG, winning.record.commit!, winning.record.auth, {
        revokedCids: revoked,
        verifyEmail: this.verifyEmail,
      });
      const prevMembers = new Set(currentG.members);
      this.s.groups[room] = nextG;
      if (!nextG.members.includes(this.me)) {
        await this.onSelfRemoved(room);
        return;
      }
      this.syncRoomMembers(room, nextG.members);
      const added = nextG.members.filter((m) => !prevMembers.has(m));
      if (added.length) await this.onMembersJoined(room, added, winning.record);
    }
  }

  protected async onMembersJoined(_room: string, _added: string[], _rec: CommitSlotRecordV2) {}

  protected async sweepRevocations(kv: unknown) {
    const account = connectedOf(this.t)?.access.account;
    if (!account) return;
    const { revokedCids, revokedDids } = await readRevocationTombstones(kv, account);
    this.s.revokedCids = unique([...(this.s.revokedCids ?? []), ...revokedCids]);
    this.s.revokedDids = unique([...(this.s.revokedDids ?? []), ...revokedDids]);
  }

  protected async listSeqs(prefix: string): Promise<Set<number>> {
    const keys = await net(() => this.t.list(prefix));
    this.online = true;
    return seqSet(prefix, keys);
  }

  protected trimMessages(list: Post[]) {
    if (list.length > MAX_MESSAGES) list.splice(0, list.length - MAX_MESSAGES);
  }

  protected base() {
    const superseded = this.superseded();
    return {
      me: this.me,
      connected: this.online && !this.s.fault && !this.closed && !superseded,
      pending: this.s.pending.length + this.s.ctl.length,
      ...(superseded ? { superseded } : {}),
    };
  }

  protected emit() {
    const snap = this.snapshot();
    for (const l of [...this.listeners]) {
      try {
        l(snap);
      } catch {
        /* ignore listener errors */
      }
    }
  }

  protected canUse(room: string): boolean {
    const g = this.s.groups[room];
    return !!g && g.members.includes(this.me) && !this.s.fault;
  }

  snapshot(): Snapshot {
    return clone({
      ...this.base(),
      members: this.s.members,
      rooms: this.s.rooms.filter((r) => this.s.groups[r.id]?.members.includes(this.me)),
      messages: this.s.messages,
    });
  }

  subscribe(listener: (s: Snapshot) => void): () => void {
    this.listeners.add(listener);
    return () => {
      this.listeners.delete(listener);
    };
  }

  async takeWakes(): Promise<Post[]> {
    return this.serial.run(async () => {
      const out = clone(this.s.wakes);
      if (out.length) {
        this.s.wakes = [];
        await this.persist();
      }
      return out;
    });
  }

  protected beforeSend(): void {}

  async send(
    room: string,
    text: string,
    mentions: string[],
    replyTo?: string,
    task?: Post['task'],
    a2a?: unknown,
  ): Promise<void> {
    if (this.closed) throw new CourierError('closed', 'workspace is closed');
    if (this.superseded()) throw new CourierError('superseded', SUPERSEDED_MESSAGE);
    if (this.s.fault) throw new CourierError('conflict', this.s.fault);
    this.beforeSend();
    if (!isStr(text) || text.length > MAX_TEXT) throw new CourierError('invalid-input', 'invalid message text');
    if (!text && !task) throw new CourierError('invalid-input', 'empty message');
    if (!Array.isArray(mentions) || mentions.length > MAX_MENTIONS) {
      throw new CourierError('invalid-input', 'invalid mentions');
    }
    if (replyTo !== undefined && (!isStr(replyTo) || !ID.test(replyTo))) {
      throw new CourierError('invalid-input', 'invalid replyTo');
    }
    const cleanTask = parseTask(task);
    if (cleanTask === false) throw new CourierError('invalid-input', 'invalid task');
    await this.serial.run(async () => {
      if (this.s.fault) throw new CourierError('conflict', this.s.fault);
      this.beforeSend();
      const before = JSON.stringify(this.s);
      const g = this.s.groups[room];
      if (!g || !g.members.includes(this.me)) throw new CourierError('not-found', `not a member of room ${room}`);
      const roomView = this.view(room, g.members);
      if (!mentions.every((m) => isStr(m) && roomView.members.includes(m)) || unique(mentions).length !== mentions.length) {
        throw new CourierError('invalid-input', 'mentions must be unique room members');
      }
      const at = Date.now();
      const postId = rid('msg_');
      const account = connectedOf(this.t)?.access.account ?? '';
      const role = this.s.members.find((m) => m.id === this.me)?.role === 'human' ? 'ROLE_USER' : 'ROLE_AGENT';
      const post: Post = {
        id: postId,
        room,
        sender: this.me,
        text,
        at,
        mentions: [...mentions],
        ...(replyTo ? { replyTo } : {}),
        ...(cleanTask ? { task: cleanTask } : {}),
        a2a: a2a ?? defaultA2AForPost(account, this.me, role, room, postId, at, text, replyTo, cleanTask),
      };
      try {
        await this.sealPost(roomView, post);
        await this.persist();
      } catch (e) {
        await this.rollback();
        throw e;
      }
      try {
        await this.flushPosts();
      } catch (e) {
        if (e instanceof CourierError && e.code === 'superseded') {
          await this.rollback();
        }
        throw e;
      }
      await this.saveIfChanged(before);
      this.emit();
    });
  }

  async close() {
    this.closed = true;
    this.listeners.clear();
    await this.vault.close();
  }
}

// ---- unified owner / manager workspace (multi-device, capability-rooted) ----
interface AgentLink {
  session: string;
  packages: string[];
  inSeq: number;
  outCursor: number;
  status: 'active' | 'revoking' | 'revoked';
}

interface OwnerInviteV3 {
  inviteId: string;
  room: string;
  mode: InviteMode;
  recipient?: string;
  createdAt: number;
  expiresAt: string;
  policy: InvitePolicyV3;
  inviteTicket: Ticket;
  off?: boolean;
  joined?: string[];
}

interface Removal {
  channel: string;
  agent: string;
  tickets: Ticket[];
  revokingDevice?: boolean;
}

interface Renewal {
  channel: string;
  agent: string;
  old: Ticket;
  stale?: boolean;
  prepared?: Ticket;
  ticket?: Ticket;
  frame?: string;
}

interface Addition {
  channel: string;
  agent: string;
  prepared?: Ticket;
}

interface OwnerState extends BaseState {
  kind: 'owner';
  agents: Record<string, AgentLink>;
  tickets: Record<string, Record<string, Ticket>>;
  invites: OwnerInviteV3[];
  guestSessions?: Record<string, string>;
  inviteRoles?: Record<string, 'human' | 'agent'>;
  additions?: Addition[];
  removals?: Removal[];
  renewals?: Renewal[];
  renewedAt?: Record<string, number>;
}

class OwnerEngine extends Core<OwnerState> implements OwnerWorkspace {
  private unlisten?: () => void;
  private checkAt = 0;
  private retryAt = new Map<string, number>();

  async boot(opts?: WorkspaceOptions) {
    this.capabilityProof = opts?.capabilityProof ?? (connectedOf(this.t)?.access.capabilityProof ? (d) => connectedOf(this.t)?.access.capabilityProof?.(d) : undefined);
    this.postAsIndividual = Boolean(opts?.postAsIndividual);
    this.setEmailVerifier(opts?.verifyEmail);
    const c = connectedOf(this.t);
    if (c) {
      const displayName = opts?.displayName ?? 'Owner';
      const role = opts?.role ?? 'human';
      if (!this.s.members.some((m) => m.id === this.me)) {
        this.s.members.push({ id: this.me, name: displayName, role, paused: false });
      }
      await this.persist();
      await this.refresh().catch(() => {
        this.online = false;
      });
      if (typeof c.delivery.listen === 'function') {
        this.unlisten = c.delivery.listen(
          () => {
            if (!this.closed) void this.refresh().catch(() => undefined);
          },
          () => Object.keys(this.s.groups),
        );
      }
    }
  }

  private async requireProof(ability: CourierAbility, room?: string): Promise<CapabilityProof> {
    const proof = this.activeProof();
    const c = this.conn();
    if (!proof) throw new CourierError('forbidden', `missing wallet-rooted capability proof for ${ability}`);
    try {
      await verifyCapabilityProof(proof, {
        account: c.access.account,
        room,
        ability,
        signerDid: this.me,
        atMs: Date.now(),
        revokedCids: this.revokedSet(),
      });
    } catch (e) {
      throw new CourierError('forbidden', (e as Error).message);
    }
    return proof;
  }

  private async writeRoomMetaEnc(roomId: string) {
    const metaKey = this.s.metaKeys[roomId];
    const r = this.s.rooms.find((x) => x.id === roomId);
    if (!metaKey || !r) return;
    const c = connectedOf(this.t);
    if (!c) return;
    const kv = (await c.access.kv(roomId)) as { put(k: string, v: unknown, o?: Record<string, unknown>): Promise<unknown> };
    const encVal = await encryptRoomMeta(roomId, metaKey, {
      v: 2,
      roomId,
      name: r.name,
      members: this.s.members.filter((m) => r.members.includes(m.id)),
      updatedAt: Date.now(),
    });
    await kv.put(roomMetaEncKey(roomId), encVal, { prefix: '', contentType: 'application/json', timeout: 8000 });
  }

  private async discoverRoomsAndSelfJoin() {
    const c = connectedOf(this.t);
    if (!c) return;
    const kv = await c.access.kv('__discovery__');
    let keys: string[];
    try {
      keys = await listPrefixKeys(kv, ROOMS);
    } catch {
      return;
    }
    for (const key of keys) {
      if (!key.startsWith(ROOMS) || !key.endsWith('/meta.json')) continue;
      const roomId = key.slice(ROOMS.length, -'/meta.json'.length);
      if (!roomId || roomId.includes('/') || this.s.groups[roomId]?.members.includes(this.me)) continue;
      if (!(await this.hasAbility('room.admit', roomId))) continue;

      const metaRaw = await readInviteJson(kv, roomMetaKey(roomId)).catch(() => undefined);
      if (!(await verifyRoomMeta(c.access.account, roomId, metaRaw, { revokedCids: this.revokedSet() }))) continue;

      await this.selfJoinRoomExternal(roomId, kv);
    }
  }

  private async selfJoinRoomExternal(roomId: string, kv: unknown) {
    const c = this.conn();
    const proof = await this.requireProof('room.admit', roomId);
    for (let attempt = 0; attempt < MAX_COMMIT_RETRIES; attempt++) {
      const revoked = this.revokedSet();
      let latest: Awaited<ReturnType<typeof resolveLatestGroupInfo>>;
      try {
        latest = await resolveLatestGroupInfo({
          kv,
          room: roomId,
          account: c.access.account,
          revokedCids: revoked,
          verifyEmail: this.verifyEmail,
        });
      } catch {
        return;
      }
      const bestEpoch = latest.epoch;
      const bestGi = latest.groupInfo;

      const auth: ExternalMemberCommitAuth = {
        v: 2,
        kind: 'external-member',
        account: c.access.account,
        room: roomId,
        joiner: this.me,
        proof,
        at: Date.now() + attempt,
      };
      let joined: Awaited<ReturnType<typeof mls.joinExternal>>;
      try {
        joined = await mls.joinExternal(this.s.device, c.access.account, roomId, bestGi, auth, { revokedCids: revoked });
      } catch {
        return;
      }
      const record: CommitSlotRecordV2 = {
        v: 2,
        room: roomId,
        epoch: bestEpoch + 1,
        kind: 'external',
        commit: joined.commit,
        groupInfo: joined.groupInfo,
        auth: joined.auth,
        at: auth.at,
      };
      const pub = await publishCommitSlot(kv, roomId, bestEpoch + 1, record, async (existing) => {
        return validateCommitSlotAuth(existing, c.access.account, roomId, revoked, this.verifyEmail);
      });
      if (pub.outcome === 'won') {
        this.s.groups[roomId] = joined.group;
        this.syncRoomMembers(roomId, joined.group.members);
        await this.sealRaw(roomId, {
          t: 'member-hello',
          room: roomId,
          name: this.s.members.find((m) => m.id === this.me)?.name ?? 'Owner',
          role: this.s.members.find((m) => m.id === this.me)?.role ?? 'human',
        });
        return;
      }
      await mls.restoreUnpublished(joined.group);
      await sleep(20 + Math.floor(Math.random() * 40 * (attempt + 1)));
    }
  }

  protected override roleForMemberHello(sender: string, claimed: 'human' | 'agent'): 'human' | 'agent' {
    if (sender === this.me) return 'human';
    if (this.s.agents[sender]) return 'agent';
    if (this.s.inviteRoles?.[sender] === 'agent') return 'agent';
    return claimed;
  }

  protected override async onMembersJoined(room: string, added: string[], rec: CommitSlotRecordV2) {
    const c = connectedOf(this.t);
    if (!c) return;
    if (rec.auth.kind === 'external-invite') {
      const joiner = rec.auth.joiner;
      const pinnedRole = (rec.auth as { policy: InvitePolicyV3 }).policy.role;
      if (pinnedRole) {
        (this.s.inviteRoles ??= {})[joiner] = pinnedRole;
        const m = this.s.members.find((x) => x.id === joiner);
        if (m && m.name === joiner.slice(-8) && !this.s.agents[joiner]) {
          m.role = pinnedRole;
        }
      }
    }
    // Share room name/roster/metaKey inside MLS ciphertext with new members (authenticated by capability proof).
    const roomObj = this.s.rooms.find((r) => r.id === room);
    const metaProof = this.activeProof();
    if (roomObj && metaProof && (roomObj.name || this.s.metaKeys[room])) {
      await this.sealRaw(room, {
        t: 'meta-sync',
        room,
        proof: metaProof,
        name: roomObj.name,
        ...(this.s.metaKeys[room] ? { metaKey: this.s.metaKeys[room] } : {}),
        members: this.s.members.filter((m) => this.s.groups[room]?.members.includes(m.id)),
      }).catch(() => undefined);
    }
    // Upgrade external-invite guests to standalone per-guest tickets so retiring an invite never disconnects them.
    if (rec.auth.kind === 'external-invite') {
      const inv = this.s.invites.find((i) => i.inviteId === (rec.auth as { policy: InvitePolicyV3 }).policy.inviteId);
      if (inv) {
        inv.joined = unique([...(inv.joined ?? []), rec.auth.joiner]);
      }
      const guestSession = rec.auth.joinerSession ?? rec.auth.joiner;
      (this.s.guestSessions ??= {})[rec.auth.joiner] = guestSession;
      if (typeof c.access.issue === 'function' && (await this.hasAbility('room.admit', room))) {
        try {
          const standalone = await c.access.issue(room, rec.auth.joiner, guestSession);
          (this.s.tickets[room] ??= {})[rec.auth.joiner] = standalone;
          await this.sealRaw(room, {
            t: 'ticket-upgrade',
            room,
            recipient: rec.auth.joiner,
            ticket: standalone,
          });
        } catch {
          // Ticket upgrade retried later or omitted on unit fixtures without issue().
        }
      }
    }
    void added;
  }

  private async commitWithRetry(
    room: string,
    build: (g: Group) => Promise<{
      group: Group;
      commit: string;
      welcome?: string;
      groupInfo: string;
      auth: MemberCommitAuth;
    }>,
    afterWin?: (res: { group: Group; welcome?: string; auth: MemberCommitAuth }) => Promise<void>,
  ): Promise<void> {
    const c = this.conn();
    const kv = await c.access.kv(room);
    for (let attempt = 0; attempt < MAX_COMMIT_RETRIES; attempt++) {
      await this.advanceRoomCommits(room);
      const current = this.s.groups[room];
      if (!current || !current.members.includes(this.me)) {
        throw new CourierError('not-found', `not an active member of room ${room}`);
      }
      const built = await build(current);
      const nextEpoch = current.epoch + 1;
      const record: CommitSlotRecordV2 = {
        v: 2,
        room,
        epoch: nextEpoch,
        kind: 'member',
        commit: built.commit,
        groupInfo: built.groupInfo,
        auth: built.auth,
        at: built.auth.at,
      };
      const revoked = this.revokedSet();
      const pub = await publishCommitSlot(kv, room, nextEpoch, record, async (existing) => {
        if (existing.kind === 'create' || !existing.commit) return false;
        return mls.isValidCommit(current, existing.commit, existing.auth, {
          revokedCids: revoked,
          verifyEmail: this.verifyEmail,
        });
      });
      if (pub.outcome === 'won') {
        this.s.groups[room] = built.group;
        this.syncRoomMembers(room, built.group.members);
        if (afterWin) await afterWin(built);
        await this.writeRoomMetaEnc(room).catch(() => undefined);
        return;
      }
      // Conflict (412 with competing valid commit): roll back the spent input state, drain old epoch, advance, retry!
      await mls.restoreUnpublished(current);
      await this.drain(room).catch(() => undefined);
      if (pub.winner.commit) {
        const advanced = await mls.advance(current, pub.winner.commit, pub.winner.auth, {
          revokedCids: revoked,
          verifyEmail: this.verifyEmail,
        });
        this.s.groups[room] = advanced;
        this.syncRoomMembers(room, advanced.members);
      }
      await sleep(20 + Math.floor(Math.random() * 40 * (attempt + 1)));
    }
    throw new CourierError('conflict', `Could not commit room ${room} after ${MAX_COMMIT_RETRIES} retries due to concurrent updates.`);
  }

  private get adds(): Addition[] {
    return (this.s.additions ??= []);
  }

  private async enrollAgentInRoom(room: string, target: string, addEntry?: Addition) {
    const c = this.conn();
    const agent = this.s.agents[target];
    if (!agent) throw new CourierError('not-found', `no invitation stored for ${target}`);
    // Issue & persist ticket receipt BEFORE committing MLS Add so interrupted issue never leaves half-joined room.
    let ticket: Ticket | undefined = addEntry?.prepared;
    if (typeof c.access.issue === 'function') {
      ticket = await net(() =>
        c.access.issue(
          room,
          target,
          agent.session,
          async (p) => {
            if (addEntry) {
              addEntry.prepared = p;
              await this.persist();
            }
          },
          addEntry?.prepared,
        ),
      );
      if (addEntry) {
        addEntry.prepared = ticket;
        await this.persist();
      }
      (this.s.tickets[room] ??= {})[target] = ticket;
    }
    let kp: string | undefined;
    while (agent.packages.length) {
      const cand = agent.packages.shift()!;
      if (await mls.usablePackage(target, cand)) {
        kp = cand;
        break;
      }
    }
    if (!kp) throw new CourierError('exhausted', `agent ${target} has no unused key packages`);
    const isAgentAdd = await this.hasAbility('agent.add', room);
    const ability: 'agent.add' | 'room.admit' = isAgentAdd ? 'agent.add' : 'room.admit';
    const proof = await this.requireProof(ability, room);
    await this.commitWithRetry(
      room,
      (cur) => mls.add(cur, target, kp!, proof, { ability, revokedCids: this.revokedSet() }),
      async (res) => {
        if (addEntry) delete addEntry.prepared;
        const seq = agent.inSeq++;
        const frame = await encodeFrame(this.s.device, { from: this.me, to: target, dir: 'in', seq }, {
          kind: 'welcome',
          channel: room,
          welcome: res.welcome!,
          auth: res.auth,
          ...(ticket ? { ticket } : {}),
          ...(this.s.metaKeys[room] ? { metaKey: this.s.metaKeys[room] } : {}),
        });
        this.enqueueCtl(inbox(target) + seqKey(seq), frame);
      },
    );
  }

  private async completeAdditions(): Promise<void> {
    for (let i = 0; i < this.adds.length; ) {
      const a = this.adds[i]!;
      const g = this.s.groups[a.channel];
      const link = this.s.agents[a.agent];
      if (!g || !link || link.status !== 'active' || g.members.includes(a.agent)) {
        this.adds.splice(i, 1);
        await this.persist();
        continue;
      }
      await this.enrollAgentInRoom(a.channel, a.agent, a);
      this.adds.splice(i, 1);
      await this.persist();
    }
  }

  private get removals(): Removal[] {
    return (this.s.removals ??= []);
  }

  private get renews(): Renewal[] {
    return (this.s.renewals ??= []);
  }

  private removing(room: string, agent: string): boolean {
    return this.removals.some((r) => r.channel === room && r.agent === agent);
  }

  private async retire(t: Ticket): Promise<void> {
    const a = this.conn().access;
    if (typeof a.active === 'function') {
      const live = await net(() => a.active(t));
      if (!live) return;
    }
    await net(() => a.revoke(t));
  }

  private queueRemoval(room: string, agent: string, revokingDevice = false) {
    const collected: Ticket[] = [];
    const held = this.s.tickets[room]?.[agent];
    if (held) collected.push(held);
    for (let i = 0; i < this.adds.length; ) {
      const ad = this.adds[i]!;
      if (ad.channel === room && ad.agent === agent) {
        if (ad.prepared) collected.push(ad.prepared);
        this.adds.splice(i, 1);
      } else {
        i++;
      }
    }
    for (let i = 0; i < this.renews.length; ) {
      const rn = this.renews[i]!;
      if (rn.channel === room && rn.agent === agent) {
        if (rn.ticket) collected.push(rn.ticket);
        if (rn.prepared) collected.push(rn.prepared);
        if (!rn.stale) collected.push(rn.old);
        this.renews.splice(i, 1);
      } else {
        i++;
      }
    }
    const existing = this.removals.find((x) => x.channel === room && x.agent === agent);
    if (existing) {
      for (const t of collected) {
        if (!existing.tickets.some((e) => e.cid === t.cid)) existing.tickets.push(t);
      }
      if (revokingDevice) existing.revokingDevice = true;
    } else {
      const dedup: Ticket[] = [];
      for (const t of collected) if (!dedup.some((e) => e.cid === t.cid)) dedup.push(t);
      this.removals.push({ channel: room, agent, tickets: dedup, ...(revokingDevice ? { revokingDevice: true } : {}) });
    }
  }

  private async completeRemovals(): Promise<void> {
    if (!this.removals.length && !Object.values(this.s.agents).some((l) => l.status === 'revoking')) return;
    while (this.removals.length) {
      const r = this.removals[0]!;
      while (r.tickets.length) {
        const t = r.tickets[0]!;
        await this.retire(t);
        r.tickets.shift();
        await this.persist();
      }
      const g = this.s.groups[r.channel];
      if (g?.members.includes(r.agent) && r.agent !== this.me) {
        const roomProof = await this.requireProof('room.remove', r.channel);
        await this.commitWithRetry(r.channel, (cur) =>
          mls.remove(cur, r.agent, roomProof, { revokedCids: this.revokedSet() }),
        );
        const rIdx = this.s.rooms.findIndex((x) => x.id === r.channel);
        if (rIdx >= 0) {
          this.s.rooms[rIdx] = {
            ...this.s.rooms[rIdx]!,
            members: this.s.rooms[rIdx]!.members.filter((m) => m !== r.agent),
          };
        }
        const link = this.s.agents[r.agent];
        if (!r.revokingDevice && link && link.status === 'active') {
          const seq = link.inSeq++;
          const frame = await encodeFrame(this.s.device, { from: this.me, to: r.agent, dir: 'in', seq }, {
            kind: 'removed',
            channel: r.channel,
            proof: roomProof,
          });
          this.enqueueCtl(inbox(r.agent) + seqKey(seq), frame);
        }
      }
      if (this.s.tickets[r.channel]) delete this.s.tickets[r.channel]![r.agent];
      if (this.s.renewedAt) delete this.s.renewedAt[pairKey(r.channel, r.agent)];
      this.removals.shift();
      await this.persist();
    }
    for (const [id, link] of Object.entries(this.s.agents)) {
      if (link.status !== 'revoking') continue;
      const firstRoom = Object.keys(this.s.groups)[0];
      const proof = firstRoom ? await this.requireProof('room.remove', firstRoom) : await this.requireProof('room.create');
      const seq = link.inSeq++;
      const frame = await encodeFrame(this.s.device, { from: this.me, to: id, dir: 'in', seq }, {
        kind: 'revoked',
        proof,
      });
      this.enqueueCtl(inbox(id) + seqKey(seq), frame);
      this.s.agents[id] = { ...link, packages: [], status: 'revoked' };
      this.s.members = this.s.members.filter((m) => m.id !== id);
      await this.persist();
    }
  }

  private async planRenewals(): Promise<void> {
    const now = Date.now();
    const a = this.conn().access;
    const host = now >= this.checkAt && typeof a.active === 'function';
    let failed = false;
    let planned = false;
    for (const room of Object.keys(this.s.groups)) {
      const g = this.s.groups[room]!;
      for (const [agent, t] of Object.entries(this.s.tickets[room] ?? {})) {
        const link = this.s.agents[agent];
        if (!link || link.status !== 'active' || !g.members.includes(agent)) continue;
        if (this.removing(room, agent) || this.renews.some((r) => r.channel === room && r.agent === agent)) continue;
        const lapsed = t.expires <= now + EXPIRED_MS;
        let stale = t.expires <= now;
        let need =
          lapsed ||
          (t.expires - now < RENEW_BEFORE_MS &&
            now - (this.s.renewedAt?.[pairKey(room, agent)] ?? 0) >= RENEW_GAP_MS);
        if (!need && host && !failed) {
          try {
            stale = !(await a.active(t));
            need = stale;
            this.online = true;
          } catch {
            failed = true;
            this.online = false;
          }
        }
        if (!need) continue;
        this.renews.push({ channel: room, agent, old: t, ...(stale ? { stale: true } : {}) });
        planned = true;
      }
    }
    if (host) this.checkAt = Date.now() + (failed ? CHECK_RETRY_MS : CHECK_MS);
    if (planned) await this.persist();
  }

  private async completeRenewals(): Promise<void> {
    for (let i = 0; i < this.renews.length; ) {
      const r = this.renews[i]!;
      const k = pairKey(r.channel, r.agent);
      if ((this.retryAt.get(k) ?? 0) > Date.now()) {
        i++;
        continue;
      }
      let done: boolean;
      try {
        done = await this.renewOne(r);
      } catch (e) {
        if (!(e instanceof Retry) && !(e instanceof CourierError)) throw e;
        if (e instanceof Retry) this.online = false;
        this.retryAt.set(k, Date.now() + CHECK_RETRY_MS);
        i++;
        continue;
      }
      this.retryAt.delete(k);
      if (!done) {
        i++;
        continue;
      }
      const at = this.renews.indexOf(r);
      if (at >= 0) this.renews.splice(at, 1);
      await this.persist();
    }
  }

  private async renewOne(r: Renewal): Promise<boolean> {
    const k = pairKey(r.channel, r.agent);
    const g = this.s.groups[r.channel];
    const link = this.s.agents[r.agent];
    if (!g || !link || link.status !== 'active' || !g.members.includes(r.agent) || this.removing(r.channel, r.agent)) {
      this.queueRemoval(r.channel, r.agent, link?.status === 'revoking');
      return true;
    }
    const a = this.conn().access;
    if (!r.ticket) {
      const t = await net(() =>
        a.issue(
          r.channel,
          r.agent,
          link.session,
          async (p) => {
            r.prepared = p;
            await this.persist();
          },
          r.prepared,
          r.old,
        ),
      );
      const ok = parseTicket(t, r.channel);
      if (!ok || ok.subject !== r.agent || ok.expires <= Date.now() + EXPIRED_MS) {
        throw new CourierError('conflict', 'node issued an invalid or stale replacement grant');
      }
      if (ok.cid === r.old.cid) {
        (this.s.renewedAt ??= {})[k] = Date.now();
        return true;
      }
      r.ticket = ok;
      delete r.prepared;
      await this.persist();
    }
    if (!r.frame) {
      const seq = link.inSeq++;
      const key = inbox(r.agent) + seqKey(seq);
      (this.s.tickets[r.channel] ??= {})[r.agent] = r.ticket;
      const frame = await encodeFrame(this.s.device, { from: this.me, to: r.agent, dir: 'in', seq }, {
        kind: 'ticket',
        channel: r.channel,
        ticket: r.ticket,
      });
      this.enqueueCtl(key, frame);
      r.frame = key;
      (this.s.renewedAt ??= {})[k] = Date.now();
      await this.persist();
    }
    await this.flushCtl();
    if (r.frame && this.s.ctl.some((w) => w.key === r.frame)) return false;
    if (!r.stale && r.old.cid !== r.ticket.cid) {
      await this.retire(r.old);
    }
    return true;
  }

  private async pullPackages(): Promise<void> {
    for (const [id, link] of Object.entries(this.s.agents)) {
      if (link.status !== 'active') continue;
      const prefix = outbox(id);
      let seqs: Set<number>;
      try {
        seqs = await this.listSeqs(prefix);
      } catch {
        continue;
      }
      while (seqs.has(link.outCursor)) {
        const seq = link.outCursor;
        const raw = await net(() => this.t.read(prefix + seqKey(seq)));
        if (!raw) break;
        const env = parseJson(raw);
        const to = isObj(env) && (env.to === '*' || env.to === this.me) ? String(env.to) : undefined;
        const body = to ? await decodeFrame(raw, { from: id, to, dir: 'out', seq }) : undefined;
        link.outCursor++;
        if (body?.kind !== 'packages' || !Array.isArray(body.packages)) continue;
        for (const pkg of body.packages) {
          if (link.packages.length >= MAX_HELD_PACKAGES) break;
          if (!isStr(pkg) || link.packages.includes(pkg)) continue;
          if (await mls.usablePackage(id, pkg)) link.packages.push(pkg);
        }
      }
    }
  }

  private async performRevokeDevice(id: string, cid?: string) {
    const c = this.conn();
    const firstRoom = Object.keys(this.s.groups)[0];
    const proof = firstRoom
      ? await this.requireProof('room.remove', firstRoom)
      : await this.requireProof('room.create');
    // Layer 1: immediate node block + signed revocation tombstone so all peers reject commits offline.
    if (cid) {
      await c.access.revokeDelegation?.(cid).catch(() => undefined);
      const tombstone = await signRevocationTombstone(this.s.device, proof, {
        cid,
        account: c.access.account,
        targetDid: id,
        at: Date.now(),
      });
      const kv = (await c.access.kv('__revocations__')) as {
        put(k: string, v: unknown, o?: Record<string, unknown>): Promise<unknown>;
      };
      await kv.put(revocationKey(cid), JSON.stringify(tombstone), {
        prefix: '',
        contentType: 'application/json',
        timeout: 8000,
      });
      this.s.revokedCids = unique([...(this.s.revokedCids ?? []), cid]);
    }
    this.s.revokedDids = unique([...(this.s.revokedDids ?? []), id]);

    const isAgent = Boolean(this.s.agents[id]);
    if (isAgent) this.s.agents[id]!.status = 'revoking';
    // Layer 2: durably revoke tickets then MLS-Remove from every room containing the revoked device.
    const affectedRooms = unique([
      ...Object.keys(this.s.groups).filter((r) => this.s.groups[r]!.members.includes(id) && id !== this.me),
      ...this.adds.filter((a) => a.agent === id).map((a) => a.channel),
    ]);
    for (const room of affectedRooms) {
      this.queueRemoval(room, id, isAgent);
    }
    await this.persist();
    await this.completeRemovals();
    if (!isAgent) this.s.members = this.s.members.filter((m) => m.id !== id);
  }

  async createRoom(name: string): Promise<string> {
    if (this.closed) throw new CourierError('closed', 'workspace is closed');
    if (this.superseded()) throw new CourierError('superseded', SUPERSEDED_MESSAGE);
    if (this.s.fault) throw new CourierError('conflict', this.s.fault);
    const label = cleanLabel(name, 'room name');
    return this.serial.run(async () => {
      if (this.s.fault) throw new CourierError('conflict', this.s.fault);
      if (!(await this.publishable())) throw new CourierError('conflict', 'backup unavailable; retry when online');
      const c = this.conn();
      const proof = await this.requireProof('room.create');
      const roomId = rid('ch_');
      const metaKey = generateMetaKey();
      const now = Date.now();
      const created = await mls.createGroup(this.s.device, c.access.account, roomId, proof, {
        now,
        revokedCids: this.revokedSet(),
      });
      const spaceId = c.access.spaceId ?? `tinycloud:${c.access.account.slice('did:'.length)}:agents`;
      const metaRecord = await signRoomMeta(this.s.device, proof, {
        roomId,
        account: c.access.account,
        spaceId,
        createdAt: now,
      });
      const kv = (await c.access.kv(roomId)) as {
        put(k: string, v: unknown, o?: Record<string, unknown>): Promise<{ ok: boolean; error?: { code?: string } }>;
      };
      const metaPut = await kv.put(roomMetaKey(roomId), JSON.stringify(metaRecord), {
        prefix: '',
        ifNoneMatch: '*',
        contentType: 'application/json',
        timeout: 8000,
      });
      if (!metaPut.ok) throw new CourierError('conflict', `room meta write failed (${metaPut.error?.code})`);

      const memberObj = this.s.members.find((m) => m.id === this.me) ?? {
        id: this.me,
        name: 'Owner',
        role: 'human' as const,
        paused: false,
      };
      if (!this.s.members.some((m) => m.id === this.me)) this.s.members.push(memberObj);
      const encMeta = await encryptRoomMeta(roomId, metaKey, {
        v: 2,
        roomId,
        name: label,
        members: [memberObj],
        updatedAt: now,
      });
      await kv.put(roomMetaEncKey(roomId), encMeta, {
        prefix: '',
        contentType: 'application/json',
        timeout: 8000,
      });

      const slot0: CommitSlotRecordV2 = {
        v: 2,
        room: roomId,
        epoch: 0,
        kind: 'create',
        groupInfo: created.groupInfo,
        auth: created.auth,
        at: now,
      };
      const pub = await publishCommitSlot(kv, roomId, 0, slot0, async (ex) => ex.kind === 'create');
      if (pub.outcome !== 'won') throw new CourierError('conflict', 'epoch 0 commit slot conflict');

      this.s.groups[roomId] = created.group;
      this.s.metaKeys[roomId] = metaKey;
      this.s.rooms.push({ id: roomId, name: label, members: [this.me] });
      // Auto-add every active, unpaused enrolled agent with unused key packages (persisted durably first).
      const wantAgents = Object.entries(this.s.agents)
        .filter(([id, link]) => link.status === 'active' && link.packages.length > 0 && !this.s.members.find((m) => m.id === id)?.paused)
        .map(([id]) => id);
      for (const agentId of wantAgents) {
        if (!this.adds.some((a) => a.channel === roomId && a.agent === agentId)) {
          this.adds.push({ channel: roomId, agent: agentId });
        }
      }
      await this.persist();
      try {
        await this.completeAdditions();
      } catch (e) {
        if (e instanceof Retry) throw new CourierError('not-ready', e.message);
        throw e;
      }
      await this.flushCtl();
      await this.persist();
      this.online = true;
      this.emit();
      return roomId;
    });
  }

  async renameRoom(room: string, name: string): Promise<void> {
    if (this.s.fault) throw new CourierError('conflict', this.s.fault);
    const label = cleanLabel(name, 'room name');
    await this.serial.run(async () => {
      if (this.s.fault) throw new CourierError('conflict', this.s.fault);
      const idx = this.s.rooms.findIndex((r) => r.id === room);
      if (idx < 0) throw new CourierError('not-found', `room ${room} not found`);
      this.s.rooms[idx] = { ...this.s.rooms[idx]!, name: label };
      await this.writeRoomMetaEnc(room).catch(() => undefined);
      const proof = this.activeProof();
      if (proof) {
        await this.sealRaw(room, { t: 'meta-sync', room, proof, name: label }).catch(() => undefined);
      }
      await this.persist();
      await this.flushPosts();
      this.emit();
    });
  }

  async addAgent(name: string, invitation: string): Promise<void> {
    if (this.s.fault) throw new CourierError('conflict', this.s.fault);
    const label = cleanLabel(name, 'agent name');
    const inv = await parseInvitation(invitation);
    await this.serial.run(async () => {
      if (this.s.fault) throw new CourierError('conflict', this.s.fault);
      if (inv.id === this.me) throw new CourierError('forbidden', 'owner cannot be added as agent');
      if (this.s.agents[inv.id] || this.s.members.some((m) => m.id === inv.id)) {
        throw new CourierError('conflict', 'agent already added or revoked; create a fresh agent identity');
      }
      const usable: string[] = [];
      for (const p of inv.packages) {
        if (await mls.usablePackage(inv.id, p)) usable.push(p);
      }
      const home = this.s.rooms.slice(0, 1);
      if (home.length > usable.length) throw new CourierError('exhausted', 'not enough usable agent key packages');
      this.s.agents[inv.id] = { session: inv.session, packages: usable, inSeq: 0, outCursor: 0, status: 'active' };
      this.upsertMember({ id: inv.id, name: label, role: 'agent', paused: false });
      for (const ch of home) {
        await this.enrollAgentInRoom(ch.id, inv.id);
      }
      await this.persist();
      await this.flushCtl();
      await this.persist();
      this.emit();
    });
  }

  async removeAgent(id: string): Promise<void> {
    if (this.s.fault) throw new CourierError('conflict', this.s.fault);
    await this.serial.run(async () => {
      if (this.s.fault) throw new CourierError('conflict', this.s.fault);
      if (id === this.me) throw new CourierError('forbidden', 'owner cannot be removed');
      const link = this.s.agents[id];
      if (!link || link.status === 'revoked') throw new CourierError('not-found', 'unknown agent');
      await this.performRevokeDevice(id).catch((e) => {
        if (e instanceof Retry) throw new CourierError('not-ready', e.message);
        throw e;
      });
      await this.persist();
      await this.flushCtl();
      await this.persist();
      this.emit();
    });
  }

  async revokeDevice(id: string, cid?: string): Promise<void> {
    if (this.s.fault) throw new CourierError('conflict', this.s.fault);
    await this.serial.run(async () => {
      if (this.s.fault) throw new CourierError('conflict', this.s.fault);
      await this.performRevokeDevice(id, cid).catch((e) => {
        if (e instanceof Retry) throw new CourierError('not-ready', e.message);
        throw e;
      });
      await this.persist();
      await this.flushCtl();
      await this.persist();
      this.emit();
    });
  }

  async pause(id: string, paused: boolean): Promise<void> {
    if (this.s.fault) throw new CourierError('conflict', this.s.fault);
    if (typeof paused !== 'boolean') throw new CourierError('invalid-input', 'paused must be boolean');
    await this.serial.run(async () => {
      if (this.s.fault) throw new CourierError('conflict', this.s.fault);
      const link = this.s.agents[id];
      const m = this.s.members.find((x) => x.id === id);
      if (!m || (link && link.status === 'revoked')) throw new CourierError('not-found', 'member not found');
      m.paused = paused;
      const proof = this.activeProof();
      for (const room of Object.keys(this.s.groups)) {
        const g = this.s.groups[room]!;
        if (!g.members.includes(id)) continue;
        if (proof) {
          await this.sealRaw(room, {
            t: 'meta-sync',
            room,
            proof,
            members: this.s.members.filter((x) => g.members.includes(x.id)),
          }).catch(() => undefined);
        }
      }
      if (link && link.status === 'active') {
        const seq = link.inSeq++;
        const frame = await encodeFrame(this.s.device, { from: this.me, to: id, dir: 'in', seq }, {
          kind: 'pause',
          paused,
          ...(proof ? { proof } : {}),
        });
        this.enqueueCtl(inbox(id) + seqKey(seq), frame);
      }
      await this.persist();
      await this.flushCtl();
      await this.flushPosts();
      await this.persist();
      this.emit();
    });
  }

  async setMembers(room: string, members: string[]): Promise<void> {
    if (this.s.fault) throw new CourierError('conflict', this.s.fault);
    await this.serial.run(async () => {
      if (this.s.fault) throw new CourierError('conflict', this.s.fault);
      this.conn();
      const g = this.s.groups[room];
      if (!g) throw new CourierError('not-found', `room ${room} not found`);
      const initialMembers = [...g.members];
      const desired = new Set([this.me, ...members]);
      for (const target of desired) {
        if (this.s.groups[room]!.members.includes(target)) continue;
        await this.enrollAgentInRoom(room, target);
      }
      // Only remove members that were present when this call began, so concurrent joins are never dropped.
      let queued = false;
      for (const current of initialMembers) {
        if (desired.has(current) || current === this.me) continue;
        if (!this.s.groups[room]?.members.includes(current)) continue;
        this.queueRemoval(room, current, false);
        queued = true;
      }
      await this.persist();
      if (queued || this.removals.length) {
        await this.completeRemovals().catch((e) => {
          if (e instanceof Retry) throw new CourierError('not-ready', e.message);
          throw e;
        });
      }
      await this.flushCtl();
      await this.persist();
      this.emit();
    });
  }

  async setAgents(room: string, agents: string[]): Promise<void> {
    const g = this.s.groups[room];
    if (!g) throw new CourierError('not-found', `room ${room} not found`);
    const humans = g.members.filter((id) => this.s.members.find((m) => m.id === id)?.role === 'human');
    await this.setMembers(room, unique([...humans, ...agents]));
  }

  async createInvite(
    room: string,
    opts?: { mode?: InviteMode; recipient?: string; baseUrl?: string; role?: 'human' | 'agent' },
  ): Promise<CreatedInvite> {
    return this.serial.run(async () => {
      const c = this.conn();
      if (!this.s.groups[room]) throw new CourierError('not-found', `room ${room} not found`);
      const proof = await this.requireProof('invite.issue', room);
      const mode: InviteMode = opts?.mode ?? (opts?.recipient ? 'person' : 'anyone');
      if (mode === 'person' && !opts?.recipient) {
        throw new CourierError('invalid-input', 'person invite requires --person <email|wallet|did>');
      }
      const recipientIdentifier = opts?.recipient ? parseVerifiedRecipient(opts.recipient) : undefined;
      const inviteId = rid('inv_');
      const now = Date.now();
      const expiresAt = new Date(now + INVITE_LIFETIME_MS).toISOString();
      const spaceId = c.access.spaceId ?? `tinycloud:${c.access.account.slice('did:'.length)}:agents`;

      const policy = await mls.signInvitePolicyV3(
        this.s.device,
        proof,
        {
          inviteId,
          room,
          mode,
          account: c.access.account,
          spaceId,
          expiresAt,
          ...(recipientIdentifier?.kind === 'did' ? { recipient: recipientIdentifier.value } : {}),
          ...(recipientIdentifier ? { recipientIdentifier } : {}),
          ...(opts?.role ? { role: opts.role } : {}),
        },
        { now, revokedCids: this.revokedSet() },
      );

      if (!this.s.metaKeys[room]) {
        this.s.metaKeys[room] = generateMetaKey();
        await this.writeRoomMetaEnc(room).catch(() => undefined);
      }
      const metaKey = this.s.metaKeys[room]!;

      const inviteKey = newClaimKeyPair();
      if (typeof c.access.issueInviteExternalGrant !== 'function') {
        throw new CourierError('not-ready', 'access adapter does not support offline invite grants');
      }
      const inviteTicket = await c.access.issueInviteExternalGrant({
        inviteId,
        channel: room,
        expiresAt,
        inviteDid: inviteKey.did,
      });

      const kv = (await c.access.kv(room)) as {
        put(k: string, v: unknown, o?: Record<string, unknown>): Promise<{ ok: boolean; error?: { code?: string } }>;
      };
      const putRes = await kv.put(invitePolicyKey(inviteId), JSON.stringify(policy), {
        prefix: '',
        ifNoneMatch: '*',
        contentType: 'application/json',
        timeout: 8000,
      });
      if (!putRes.ok) throw new CourierError('conflict', `invite policy write failed (${putRes.error?.code})`);

      const baseUrl = opts?.baseUrl ?? DEFAULT_INVITE_BASE_URL;
      const host = isStr((c.access as { host?: unknown }).host) ? String((c.access as { host?: unknown }).host) : 'https://node.tinycloud.xyz';
      const url = buildInviteUrl({ v: 3, inviteId, room, account: c.access.account, spaceId, host, inviteKey, inviteTicket, metaKey }, baseUrl);
      this.s.invites.push({
        inviteId,
        room,
        mode,
        ...(recipientIdentifier ? { recipient: recipientIdentifier.value } : {}),
        createdAt: now,
        expiresAt,
        policy,
        inviteTicket,
        joined: [],
      });
      await this.persist();
      this.emit();
      return {
        inviteId,
        url,
        mode,
        ...(recipientIdentifier ? { recipient: recipientIdentifier.value } : {}),
        expiresAt,
      };
    });
  }

  listInvites(room?: string): InviteInfo[] {
    return this.s.invites
      .filter((i) => !room || i.room === room)
      .map((i) => ({
        inviteId: i.inviteId,
        room: i.room,
        mode: i.mode,
        ...(i.recipient ? { recipient: i.recipient } : {}),
        createdAt: new Date(i.createdAt).toISOString(),
        expiresAt: i.expiresAt,
        joined: i.joined?.length ?? 0,
        active: !i.off && Date.parse(i.expiresAt) > Date.now(),
      }));
  }

  async revokeInvite(inviteId: string): Promise<void> {
    await this.serial.run(async () => {
      const c = this.conn();
      const inv = this.s.invites.find((i) => i.inviteId === inviteId);
      if (!inv) throw new CourierError('not-found', `invite ${inviteId} not found`);
      inv.off = true;
      const statusRec = await signInviteStatusV3(this.s.device, inviteId, 'off');
      const kv = (await c.access.kv(inv.room)) as {
        put(k: string, v: unknown, o?: Record<string, unknown>): Promise<unknown>;
      };
      await kv.put(inviteStatusKey(inviteId), JSON.stringify(statusRec), {
        prefix: '',
        contentType: 'application/json',
        timeout: 8000,
      });
      await c.access.revokeDelegation?.(inv.inviteTicket.cid).catch(() => undefined);
      await this.persist();
      this.emit();
    });
  }

  async importHistory(archive: { rooms: Room[]; messages: Post[] }): Promise<void> {
    await this.serial.run(async () => {
      const account = connectedOf(this.t)?.access.account ?? '';
      const imported = Array.isArray(archive?.rooms) && Array.isArray(archive?.messages) && !('v' in archive)
        ? archive
        : importHistoryArchive(archive, account);
      for (const room of imported.rooms) {
        if (!this.s.rooms.some((r) => r.id === room.id)) this.s.rooms.push(clone(room));
      }
      for (const msg of imported.messages) {
        if (!this.s.messages.some((m) => m.id === msg.id && m.room === msg.room)) {
          this.s.messages.push(clone(msg));
        }
      }
      this.trimMessages(this.s.messages);
      await this.persist();
      this.emit();
    });
  }

  async refresh(): Promise<void> {
    if (this.closed) return;
    await this.serial.run(async () => {
      const before = JSON.stringify(this.s);
      const c = connectedOf(this.t);
      if (!c) return;
      try {
        const kv = await c.access.kv('__revocations__').catch(() => undefined);
        if (kv) await this.sweepRevocations(kv);
        await this.completeRemovals();
        await this.completeAdditions();
        await this.discoverRoomsAndSelfJoin();
        await this.pullPackages();
        for (const room of Object.keys(this.s.groups)) {
          await this.advanceRoomCommits(room);
          await this.drain(room);
        }
        await this.planRenewals();
        await this.completeRenewals();
        await this.flushCtl();
        await this.flushPosts();
        this.online = true;
      } catch (e) {
        if (e instanceof Retry) this.online = false;
        else throw e;
      }
      await this.saveIfChanged(before);
      this.emit();
    });
  }

  override async close() {
    this.unlisten?.();
    await super.close();
  }
}

async function withBackup(vault: Vault, backup: BackupSyncOptions, fresh = false): Promise<Vault> {
  try {
    return await (fresh ? freshBackedUpVault(vault, backup) : backedUpVault(vault, backup));
  } catch (e) {
    if (e instanceof BackupError && e.code === 'superseded') {
      throw new CourierError('superseded', SUPERSEDED_MESSAGE);
    }
    throw e;
  }
}

/**
 * Open or initialize a v5 wallet-rooted Owner / Room Manager workspace.
 * Zero single-owner device pinning, zero `conflict` for multiple devices of the same wallet.
 */
export async function ownerWorkspace(
  transport: Transport,
  vault: Vault,
  opts?: WorkspaceOptions,
): Promise<OwnerWorkspace> {
  if (!connectedOf(transport)) throw new CourierError('not-ready', 'owner workspace requires a connected transport');
  if (opts?.backup) vault = await withBackup(vault, opts.backup);
  let s = loadState<OwnerState>(await vault.load(), 'owner');
  if (!s) {
    const device = opts?.deviceSeed ? await mls.deviceFromSeed(opts.deviceSeed, 1) : await mls.device(1);
    s = {
      v: V,
      kind: 'owner',
      device,
      pending: [],
      ctl: [],
      rejected: 0,
      groups: {},
      tails: {},
      seqs: {},
      metaKeys: {},
      members: [{ id: device.id, name: opts?.displayName ?? 'Owner', role: opts?.role ?? 'human', paused: false }],
      rooms: [],
      messages: [],
      wakes: [],
      woken: [],
      revokedCids: [],
      revokedDids: [],
      agents: {},
      tickets: {},
      invites: [],
    };
  }
  const ws = new OwnerEngine(transport, vault, s);
  try {
    await ws.boot(opts);
  } catch (e) {
    await ws.close();
    throw e;
  }
  return ws;
}

/** Removed in v2 (Principle #14): rotating/adding devices no longer resets rooms or breaks agents. */
export async function rebindOwnerWorkspace(
  _transport: Transport,
  _vault: Vault,
  _opts?: WorkspaceOptions,
): Promise<OwnerWorkspace> {
  throw new CourierError(
    'invalid-input',
    'Device rebind was replaced by wallet-rooted multi-device rooms. Connect another device directly without resetting rooms.',
  );
}

// ---- agent / guest workspace -----------------------------------------------
interface ChannelMeta {
  account?: string;
  spaceId?: string;
  host?: string;
  enrollmentMode?: 'device' | 'invite';
}

interface AgentState extends BaseState {
  kind: 'agent';
  invitation: string;
  session: string;
  account?: string;
  status: 'unpinned' | 'active' | 'revoked';
  enrollmentMode: 'device' | 'invite';
  channelMeta: Record<string, ChannelMeta>;
  inCursor: number;
  outSeq: number;
  tickets: Record<string, Ticket>;
  replacements?: Record<string, Ticket>;
}

class AgentEngine extends Core<AgentState> implements Agent {
  get id() {
    return this.me;
  }
  invitation() {
    return this.s.invitation;
  }
  tickets() {
    return clone(this.s.tickets);
  }

  protected override beforeSend(): void {
    if (this.s.status === 'revoked') throw new CourierError('revoked', 'agent has been revoked');
    if (this.s.status === 'unpinned') throw new CourierError('not-ready', 'agent is not enrolled yet');
    if (this.s.members.find((m) => m.id === this.me)?.paused) throw new CourierError('paused', 'agent is paused');
  }

  private async dropRoom(room: string) {
    delete this.s.groups[room];
    delete this.s.tickets[room];
    delete this.s.tails[room];
    delete this.s.seqs[room];
    delete this.s.metaKeys[room];
    this.s.rooms = this.s.rooms.filter((r) => r.id !== room);
    this.s.messages = this.s.messages.filter((m) => m.room !== room);
    connectedOf(this.t)?.access.forget?.(room);
  }

  protected override async onSelfRemoved(room: string) {
    await this.dropRoom(room);
  }

  protected override onTicketUpgrade(room: string, ticket: Ticket) {
    if (ticket.channel === room && ticket.subject === this.me) {
      this.s.tickets[room] = ticket;
    }
  }

  async sseTargets(): Promise<SseTarget[]> {
    const c = connectedOf(this.t);
    if (!c || this.closed) return [];
    const out: SseTarget[] = [];
    const sessionH = c.access.sessionHooks?.();
    if (sessionH && c.access.spaceId && this.s.enrollmentMode !== 'invite') {
      out.push({ hooks: sessionH, spaceId: c.access.spaceId, pathPrefix: `${ROOT}devices/${this.me}/in` });
    }
    if (typeof c.access.hooks === 'function') {
      for (const room of Object.keys(this.s.groups)) {
        const space = this.s.channelMeta[room]?.spaceId ?? c.access.spaceId;
        if (!space) continue;
        const h = await c.access.hooks(room).catch(() => undefined);
        if (h) out.push({ hooks: h, spaceId: space, pathPrefix: `${STREAM}${room}` });
      }
    }
    return out;
  }

  protected override base() {
    return { ...super.base(), connected: super.base().connected && this.s.status === 'active' };
  }

  async refresh(): Promise<void> {
    if (this.closed) return;
    await this.serial.run(async () => {
      if (this.s.fault || this.s.status === 'revoked') {
        this.online = false;
        this.emit();
        return;
      }
      const before = JSON.stringify(this.s);
      const c = connectedOf(this.t);
      if (!c) return;
      try {
        // Retry any pending replacement ticket candidates first (e.g. after transient accept failure or restart).
        for (const [room, cand] of Object.entries(this.s.replacements ?? {})) {
          const prev = this.s.tickets[room];
          try {
            await c.access.accept(cand, this.me, prev);
            this.s.tickets[room] = cand;
            delete this.s.replacements![room];
          } catch {
            /* keep held ticket and retry replacement next refresh */
          }
        }
        // Re-install held channel tickets on the access adapter (needed after restart).
        for (const [room, ticket] of Object.entries(this.s.tickets)) {
          try {
            await c.access.accept(ticket, this.me);
          } catch {
            if (this.s.enrollmentMode !== 'invite') await this.recoverTicketFromInbox(room, ticket);
          }
        }
        const syncRooms = async () => {
          for (const room of Object.keys(this.s.groups)) {
            const kv = await c.access.kv(room).catch(async () => {
              const held = this.s.tickets[room];
              if (held && this.s.enrollmentMode !== 'invite') {
                await this.recoverTicketFromInbox(room, held);
                return c.access.kv(room).catch(() => undefined);
              }
              return undefined;
            });
            if (kv) await this.sweepRevocations(kv);
            await this.advanceRoomCommits(room);
            await this.drain(room).catch(() => undefined);
          }
        };
        await syncRooms();
        const prevJoined = Object.keys(this.s.groups).length;
        let inboxOk = true;
        if (this.s.enrollmentMode !== 'invite') {
          inboxOk = await this.pollInbox();
        }
        if (!this.s.fault && (this.s.status as AgentState['status']) !== 'revoked') {
          if (Object.keys(this.s.groups).length > prevJoined) {
            await syncRooms();
          }
          await this.replenish();
          await this.flushCtl();
          await this.flushPosts();
          if (inboxOk) this.online = true;
        }
      } catch (e) {
        if (e instanceof Retry) this.online = false;
        else throw e;
      }
      await this.saveIfChanged(before);
      this.emit();
    });
  }

  private async recoverTicketFromInbox(room: string, prev: Ticket): Promise<boolean> {
    const c = connectedOf(this.t);
    if (!c) return false;
    const prefix = inbox(this.me);
    let seqs: Set<number>;
    try {
      seqs = await this.listSeqs(prefix);
    } catch {
      return false;
    }
    let found: Ticket | undefined;
    for (let i = 0; i < LOOKAHEAD; i++) {
      const seq = this.s.inCursor + i;
      if (!seqs.has(seq)) break;
      const raw = await net(() => this.t.read(prefix + seqKey(seq)));
      if (!raw) break;
      const env = parseJson(raw);
      const from = isObj(env) && isStr(env.from) ? env.from : '';
      const body = from ? await decodeFrame(raw, { from, to: this.me, dir: 'in', seq }) : undefined;
      if (!body) break;
      if (body.kind === 'revoked' || (body.kind === 'removed' && body.channel === room)) return false;
      if (body.kind === 'ticket' && body.channel === room) {
        const tk = parseTicket(body.ticket, room);
        if (tk && tk.subject === this.me && tk.expires > Date.now() + EXPIRED_MS) found = tk;
      }
    }
    if (!found) return false;
    try {
      await c.access.accept(found, this.me, prev);
      this.s.tickets[room] = found;
      return true;
    } catch {
      return false;
    }
  }

  private async replenish(): Promise<void> {
    if (this.s.status !== 'active' || this.s.enrollmentMode === 'invite' || !this.s.inCursor) return;
    if (this.s.device.packages.length >= LOW_PACKAGES) return;
    if (this.s.ctl.some((w) => w.key.startsWith(outbox(this.me)))) return;
    const usable = (await Promise.all(this.s.device.packages.map((p) => mls.usablePackage(this.me, p)))).filter(Boolean).length;
    if (usable >= LOW_PACKAGES) return;
    const fresh = await mls.replenish(this.s.device, AGENT_PACKAGES - usable);
    if (!fresh.length) return;
    const seq = this.s.outSeq++;
    const frame = await encodeFrame(this.s.device, { from: this.me, to: '*', dir: 'out', seq }, {
      kind: 'packages',
      packages: fresh,
    });
    this.enqueueCtl(outbox(this.me) + seqKey(seq), frame);
    await this.persist();
  }

  private async verifyControlProof(proof: unknown, from: string, ability: CourierAbility, room?: string): Promise<boolean> {
    const account = connectedOf(this.t)?.access.account;
    if (!account || !proof) return false;
    try {
      await verifyCapabilityProof(proof, {
        account,
        ...(room !== undefined ? { room } : {}),
        ability,
        signerDid: from,
        atMs: Date.now(),
        revokedCids: this.revokedSet(),
      });
      return true;
    } catch {
      return false;
    }
  }

  private async pollInbox(): Promise<boolean> {
    const c = connectedOf(this.t);
    if (!c) return true;
    const prefix = inbox(this.me);
    const seqs = await this.listSeqs(prefix);
    while (seqs.has(this.s.inCursor) && !this.s.fault && this.s.status !== 'revoked') {
      const seq = this.s.inCursor;
      const raw = await net(() => this.t.read(prefix + seqKey(seq)));
      if (!raw) break;
      const env = parseJson(raw);
      const from = isObj(env) && isStr(env.from) ? env.from : '';
      const body = from ? await decodeFrame(raw, { from, to: this.me, dir: 'in', seq }) : undefined;
      if (!body) {
        this.online = false;
        return false;
      }
      this.s.inCursor++;
      if (body.kind === 'welcome' && body.ticket && c.access.account) {
        if (body.auth?.committer !== from) {
          this.s.fault = 'welcome committer mismatch';
          this.online = false;
          return false;
        }
        if (body.metaKey) this.s.metaKeys[body.channel] = body.metaKey;
        let welcomeTicket = body.ticket;
        try {
          await c.access.accept(welcomeTicket, this.me);
          this.s.tickets[body.channel] = welcomeTicket;
        } catch {
          // If the initial welcome ticket was revoked while offline, look ahead for a replacement ticket frame.
          let recovered: Ticket | undefined;
          for (let i = 0; i < LOOKAHEAD; i++) {
            const aheadSeq = this.s.inCursor + i;
            if (!seqs.has(aheadSeq)) break;
            const aRaw = await net(() => this.t.read(prefix + seqKey(aheadSeq)));
            if (!aRaw) break;
            const aEnv = parseJson(aRaw);
            const aFrom = isObj(aEnv) && isStr(aEnv.from) ? aEnv.from : '';
            const aBody = aFrom ? await decodeFrame(aRaw, { from: aFrom, to: this.me, dir: 'in', seq: aheadSeq }) : undefined;
            if (!aBody) break;
            if (aBody.kind === 'revoked' || (aBody.kind === 'removed' && aBody.channel === body.channel)) break;
            if (aBody.kind === 'ticket' && aBody.channel === body.channel) {
              const laterTk = parseTicket(aBody.ticket, body.channel);
              if (laterTk && laterTk.subject === this.me && laterTk.expires > Date.now() + EXPIRED_MS) {
                recovered = laterTk;
              }
            }
          }
          if (!recovered) continue;
          try {
            await c.access.accept(recovered, this.me);
            welcomeTicket = recovered;
            this.s.tickets[body.channel] = recovered;
          } catch {
            continue;
          }
        }
        const g = await mls.join(this.s.device, c.access.account, body.channel, body.welcome, body.auth, {
          revokedCids: this.revokedSet(),
        });
        this.s.groups[body.channel] = g;
        this.syncRoomMembers(body.channel, g.members);
        if (body.metaKey) {
          this.s.metaKeys[body.channel] = body.metaKey;
          try {
            const roomKv = await c.access.kv(body.channel);
            const encMeta = await readInviteJson(roomKv, roomMetaEncKey(body.channel));
            if (encMeta !== undefined) {
              const decMeta = await decryptRoomMeta(
                body.channel,
                body.metaKey,
                typeof encMeta === 'string' ? encMeta : JSON.stringify(encMeta),
              );
              if (decMeta?.name) {
                const idx = this.s.rooms.findIndex((r) => r.id === body.channel);
                if (idx >= 0) this.s.rooms[idx] = { ...this.s.rooms[idx]!, name: decMeta.name };
              }
              if (Array.isArray(decMeta?.members)) {
                for (const m of decMeta.members) {
                  const pm = parseMember(m);
                  if (pm) this.upsertMember(pm, true);
                }
              }
            }
          } catch {
            /* metadata will refresh on next sync */
          }
        }
        this.s.status = 'active';
      } else if (body.kind === 'ticket' && body.ticket) {
        // Look ahead to skip stale/superseded intermediate tickets or tickets overtaken by removal/revocation.
        let supersededByLater = false;
        for (let i = 0; i < LOOKAHEAD; i++) {
          const aheadSeq = this.s.inCursor + i;
          if (!seqs.has(aheadSeq)) break;
          const aRaw = await net(() => this.t.read(prefix + seqKey(aheadSeq)));
          if (!aRaw) break;
          const aEnv = parseJson(aRaw);
          const aFrom = isObj(aEnv) && isStr(aEnv.from) ? aEnv.from : '';
          const aBody = aFrom ? await decodeFrame(aRaw, { from: aFrom, to: this.me, dir: 'in', seq: aheadSeq }) : undefined;
          if (!aBody) break;
          if (aBody.kind === 'revoked' || (aBody.kind === 'removed' && aBody.channel === body.channel)) {
            supersededByLater = true;
            break;
          }
          if (aBody.kind === 'ticket' && aBody.channel === body.channel) {
            const laterTk = parseTicket(aBody.ticket, body.channel);
            if (laterTk && laterTk.subject === this.me && laterTk.expires > Date.now() + EXPIRED_MS) {
              supersededByLater = true;
              break;
            }
          }
        }
        if (supersededByLater || body.ticket.expires <= Date.now() + EXPIRED_MS) continue;
        const prev = this.s.tickets[body.channel];
        try {
          await c.access.accept(body.ticket, this.me, prev);
          this.s.tickets[body.channel] = body.ticket;
          if (this.s.replacements) delete this.s.replacements[body.channel];
        } catch {
          (this.s.replacements ??= {})[body.channel] = body.ticket;
        }
      } else if (body.kind === 'removed') {
        const ok = await this.verifyControlProof(body.proof, from, 'room.remove', body.channel);
        if (!ok) {
          this.s.fault = 'unauthorized removed control frame';
          this.online = false;
          return false;
        }
        await this.dropRoom(body.channel);
      } else if (body.kind === 'revoked') {
        const anyRoom = Object.keys(this.s.groups)[0];
        const ok = anyRoom
          ? await this.verifyControlProof(body.proof, from, 'room.remove', anyRoom)
          : await this.verifyControlProof(body.proof, from, 'room.create');
        if (!ok) {
          this.s.fault = 'unauthorized revoked control frame';
          this.online = false;
          return false;
        }
        for (const r of Object.keys(this.s.groups)) connectedOf(this.t)?.access.forget?.(r);
        this.s.groups = {};
        this.s.rooms = [];
        this.s.messages = [];
        this.s.tickets = {};
        this.s.tails = {};
        this.s.seqs = {};
        this.s.metaKeys = {};
        this.s.status = 'revoked';
        this.online = false;
        return false;
      } else if (body.kind === 'pause' && typeof body.paused === 'boolean') {
        const anyRoom = Object.keys(this.s.groups)[0];
        const ok = anyRoom
          ? await this.verifyControlProof(body.proof, from, 'room.admit', anyRoom)
          : await this.verifyControlProof(body.proof, from, 'room.create');
        if (ok) {
          const meM = this.s.members.find((m) => m.id === this.me);
          if (meM) meM.paused = body.paused;
        }
      }
    }
    return true;
  }
}

export async function agentWorkspace(
  transport: Transport,
  vault: Vault,
  sessionDid?: string,
  opts?: WorkspaceOptions,
): Promise<Agent> {
  if (opts?.backup) vault = await withBackup(vault, opts.backup);
  let s = loadState<AgentState>(await vault.load(), 'agent');
  const session = sessionDid ?? connectedOf(transport)?.access.session;
  if (session !== undefined && (!isStr(session) || !SESSION.test(session))) {
    throw new CourierError('invalid-input', 'invalid session DID');
  }
  if (s) {
    if (session !== undefined && session !== s.session) {
      throw new CourierError('conflict', 'session DID does not match this agent identity');
    }
  } else {
    if (session === undefined) throw new CourierError('invalid-input', 'sessionDid is required for agent enrollment');
    const device = await mls.device(AGENT_PACKAGES);
    const sig = await mls.sign(device, inviteCanon(device.id, session, device.packages));
    const invitation = JSON.stringify({ v: V, kind: INVITE_KIND, id: device.id, session, packages: device.packages, sig });
    s = {
      v: V,
      kind: 'agent',
      device,
      invitation,
      session,
      status: 'unpinned',
      enrollmentMode: 'device',
      channelMeta: {},
      pending: [],
      ctl: [],
      rejected: 0,
      inCursor: 0,
      outSeq: 0,
      groups: {},
      tails: {},
      seqs: {},
      tickets: {},
      metaKeys: {},
      rooms: [],
      members: [],
      messages: [],
      wakes: [],
      woken: [],
      revokedCids: [],
      revokedDids: [],
    };
    await vault.save(JSON.stringify(s));
  }
  const agent = new AgentEngine(transport, vault, s);
  agent.setEmailVerifier(opts?.verifyEmail);
  return agent;
}

/**
 * Initialize or merge an Agent/Guest workspace directly from an offline v3 External Commit join (`AsyncJoinResult`).
 * Works with nobody else online and preserves all previously joined rooms.
 */
export async function agentWorkspaceFromInvite(
  transport: Transport,
  vault: Vault,
  guestDevice: Device,
  admitted: AsyncJoinResult,
  sessionDid: string,
  name: string,
  role: 'human' | 'agent' = 'agent',
  meta?: { account?: string; spaceId?: string; host?: string; verifyEmail?: EmailProofVerifier; backup?: BackupSyncOptions },
): Promise<Agent> {
  if (!connectedOf(transport)) throw new CourierError('not-ready', 'invite workspace requires a connected transport');
  if (meta?.backup) vault = await withBackup(vault, meta.backup);
  if (!SESSION.test(sessionDid)) throw new CourierError('invalid-input', 'invalid session DID');
  const existing = loadState<AgentState>(await vault.load(), 'agent');
  const chId = admitted.room;
  const sig = await mls.sign(guestDevice, inviteCanon(guestDevice.id, sessionDid, guestDevice.packages));
  const invitation = JSON.stringify({ v: V, kind: INVITE_KIND, id: guestDevice.id, session: sessionDid, packages: guestDevice.packages, sig });
  const channelMeta: ChannelMeta = {
    account: meta?.account ?? admitted.account,
    spaceId: meta?.spaceId ?? admitted.spaceId,
    host: meta?.host ?? admitted.host,
    enrollmentMode: 'invite',
  };

  let s: AgentState;
  if (existing) {
    if (existing.session !== sessionDid || existing.device.id !== guestDevice.id) {
      throw new CourierError('conflict', 'invite join identity does not match existing agent workspace');
    }
    s = existing;
    s.device = guestDevice;
    s.invitation = invitation;
    s.account ??= admitted.account;
    s.status = 'active';
    s.channelMeta[chId] = channelMeta;
    s.metaKeys[chId] = admitted.metaKey;
    s.groups[chId] = admitted.group;
    s.tickets[chId] = admitted.ticket;
    const rIdx = s.rooms.findIndex((r) => r.id === chId);
    if (rIdx < 0) s.rooms.push(admitted.roomInfo);
    else s.rooms[rIdx] = admitted.roomInfo;
    for (const m of admitted.members) {
      const mIdx = s.members.findIndex((x) => x.id === m.id);
      if (mIdx < 0) s.members.push(m);
      else s.members[mIdx] = m;
    }
  } else {
    s = {
      v: V,
      kind: 'agent',
      device: guestDevice,
      invitation,
      session: sessionDid,
      account: admitted.account,
      status: 'active',
      enrollmentMode: 'invite',
      channelMeta: { [chId]: channelMeta },
      pending: [],
      ctl: [],
      rejected: 0,
      inCursor: 0,
      outSeq: 0,
      groups: { [chId]: admitted.group },
      tails: {},
      seqs: {},
      tickets: { [chId]: admitted.ticket },
      metaKeys: { [chId]: admitted.metaKey },
      rooms: [admitted.roomInfo],
      members: admitted.members,
      messages: [],
      wakes: [],
      woken: [],
      revokedCids: [],
      revokedDids: [],
    };
  }
  await vault.save(JSON.stringify(s));
  const agent = new AgentEngine(transport, vault, s);
  agent.setEmailVerifier(meta?.verifyEmail);
  // Announce display name and role inside encrypted MLS stream so online members update roster.
  await (agent as unknown as { sealRaw(r: string, i: Record<string, unknown>): Promise<void> }).sealRaw(chId, {
    t: 'member-hello',
    room: chId,
    name: cleanLabel(name, 'name'),
    role,
  }).catch(() => undefined);
  try {
    await agent.refresh();
  } catch (e) {
    await agent.close();
    throw e;
  }
  return agent;
}
