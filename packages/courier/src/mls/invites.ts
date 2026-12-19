// Courier v3 invite links & offline async join via RFC 9420 MLS External Commits (browser-safe).
// A v3 link carries a room-scoped, sub-delegatable invite ticket and the 32-byte room metaKey in its
// URL fragment so guests can join with nobody else online and immediately decrypt room metadata.
import { ed25519 } from '@noble/curves/ed25519.js';
import { base58, base64urlnopad } from '@scure/base';
import { encode } from 'ts-mls';
import * as mls from './mls.js';
import type {
  Device,
  EmailProofVerifier,
  ExternalInviteCommitAuth,
  Group,
  InvitePolicyV3,
  JoinVerifiedProof,
  VerifiedRecipient,
} from './mls.js';
import type { Member, Room } from './contract.js';
import type { HooksLike, Ticket } from './ports.js';
import { INVITES, ROOMS, STREAM } from './ports.js';
import { commitKey } from './delivery.js';
import {
  decryptRoomMeta,
  listCommitEpochs,
  publishCommitSlot,
  readRevocationTombstones,
  readWinningCommit,
  roomMetaEncKey,
  roomMetaKey,
  verifyRoomMeta,
  type CommitSlotRecordV2,
} from './commits.js';
import {
  verifyCapabilityProof,
  type CapabilityProof,
} from './capabilities.js';

export const DEFAULT_INVITE_BASE_URL = 'https://courier.tinycloud.xyz';
export const INVITE_LIFETIME_MS = 30 * 86_400_000;

const INVITE_ID = /^[A-Za-z0-9_-]{8,128}$/;
const DEVICE = /^did:key:z6Mk[1-9A-HJ-NP-Za-km-z]{44}$/;
const ROOM = /^[A-Za-z0-9_-]{1,128}$/;
const ACCOUNT = /^did:pkh:eip155:(\d{1,12}):(0x[0-9a-f]{40})$/;
const MAX_KV_BYTES = 512 * 1024;
const MAX_EXTERNAL_RETRIES = 8;
const enc = new TextEncoder();
const dec = new TextDecoder('utf-8', { fatal: true });

export interface ClaimKeyPair {
  did: string;
  jwk: { kty: 'OKP'; crv: 'Ed25519'; x: string; d: string };
}

export interface InviteLinkPayloadV3 {
  v: 3;
  inviteId: string;
  room: string;
  account: string;
  spaceId: string;
  host: string;
  inviteKey: ClaimKeyPair;
  inviteTicket: Ticket;
  /** 32-byte room metadata encryption key (base64url). */
  metaKey: string;
}

export type { EmailProofVerifier, JoinVerifiedProof, VerifiedRecipient };
export { walletProofMessage } from './mls.js';

let registeredEmailVerifier: EmailProofVerifier | undefined;
export function setDefaultEmailVerifier(fn: EmailProofVerifier | undefined) {
  registeredEmailVerifier = fn;
}
export function getDefaultEmailVerifier(): EmailProofVerifier | undefined {
  return registeredEmailVerifier;
}

export function parseVerifiedRecipient(raw: string): VerifiedRecipient {
  const trimmed = raw.trim();
  if (DEVICE.test(trimmed)) return { kind: 'did', value: trimmed };
  const wm = /^did:pkh:eip155:(\d{1,12}):(0x[0-9a-fA-F]{40})$/.exec(trimmed);
  if (wm) return { kind: 'wallet', value: `did:pkh:eip155:${wm[1]}:${wm[2].toLowerCase()}` };
  if (trimmed.length <= 254 && /^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(trimmed)) {
    return { kind: 'email', value: trimmed.toLowerCase() };
  }
  throw Error('Invalid recipient identifier (expected did:key, did:pkh:eip155 wallet DID, or email address)');
}

/** Structured error raised when a person-only invite needs an email/wallet proof before joining. */
export class InviteProofRequiredError extends Error {
  constructor(
    readonly kind: 'email' | 'wallet' | 'did',
    readonly identifier: string,
    readonly nextCommand: string,
    message: string,
  ) {
    super(message);
    this.name = 'InviteProofRequiredError';
  }
}

export interface InviteStatusRecordV3 {
  v: 3;
  inviteId: string;
  state: 'used' | 'off';
  signer: string;
  sig: string;
}

export interface InviteExternalAccessHandle {
  kv: unknown;
  hooks?: HooksLike;
  subDelegate?: (targetDid: string, expiresMs: number) => Promise<Ticket>;
}

export interface AsyncJoinResult {
  status: 'admitted';
  mode: 'external-commit';
  alreadyJoined?: boolean;
  inviteId: string;
  room: string;
  roomInfo: Room;
  members: Member[];
  account: string;
  spaceId: string;
  host: string;
  metaKey: string;
  policy: InvitePolicyV3;
  group: Group;
  /** Room-scoped ticket for immediate SSE `watch` (invite-derived until upgraded by an online `room.admit` member). */
  ticket: Ticket;
  commitEpoch: number;
  commitSlot: number;
}

/** Legacy fallback Welcome types kept for online `room.admit` fallback paths. */
export interface JoinClaim {
  v: 2;
  inviteId: string;
  room: string;
  guest: string;
  session: string;
  name: string;
  role: 'human' | 'agent';
  keyPackage: string;
  claimedAt: number;
  verifiedProof?: JoinVerifiedProof;
  sig: string;
  sessionSig?: string;
}

export interface MemberUpgradeFrame {
  t: 'ticket-upgrade';
  v: 2;
  channel: string;
  recipient: string;
  ticket: Ticket;
}

type KvRes<T> = { ok: true; data: T } | { ok: false; error?: { code?: string; meta?: { status?: number | string } } };
interface InviteKv {
  get(key: string, o?: Record<string, unknown>): Promise<KvRes<{ data: unknown }>>;
  put(key: string, val: unknown, o?: Record<string, unknown>): Promise<KvRes<unknown>>;
  list?(o: Record<string, unknown>): Promise<KvRes<{ keys: string[]; truncated?: boolean; nextCursor?: string }>>;
}

const isObj = (x: unknown): x is Record<string, unknown> => typeof x === 'object' && x !== null && !Array.isArray(x);
const isStr = (x: unknown): x is string => typeof x === 'string';
function checkId(id: unknown, re: RegExp, what: string): string {
  if (!isStr(id) || !re.test(id)) throw Error(`Invalid ${what}`);
  return id;
}
function checkOrigin(raw: unknown): string {
  if (!isStr(raw)) throw Error('Invalid invite host');
  const u = new URL(raw);
  if (u.protocol !== 'https:' && (u.protocol !== 'http:' || !['localhost', '127.0.0.1'].includes(u.hostname))) {
    throw Error('Invalid invite host');
  }
  return u.origin;
}
function cleanName(name: unknown): string {
  if (!isStr(name)) throw Error('Invalid name');
  const v = name.trim();
  if (!v || v.length > 80 || /[\u0000-\u001f\u007f]/.test(v)) throw Error('Invalid name');
  return v;
}
function asKv(x: unknown): InviteKv {
  const k = x as InviteKv | null;
  if (!k || typeof k.get !== 'function' || typeof k.put !== 'function') throw Error('Invite KV unavailable');
  return k;
}

export function invitePolicyKey(inviteId: string) {
  return `${INVITES}${checkId(inviteId, INVITE_ID, 'inviteId')}/policy.json`;
}
export function inviteStatusKey(inviteId: string) {
  return `${INVITES}${checkId(inviteId, INVITE_ID, 'inviteId')}/status`;
}
export { commitKey };

const statusBodyV3 = (inviteId: string, state: string, signer: string) =>
  JSON.stringify(['xyz.tinycloud.courier/mls/v3/invite-status', 3, inviteId, state, signer]);

export async function signInviteStatusV3(
  signer: Device,
  inviteId: string,
  state: 'used' | 'off',
): Promise<InviteStatusRecordV3> {
  return {
    v: 3,
    inviteId,
    state,
    signer: signer.id,
    sig: await mls.sign(signer, statusBodyV3(inviteId, state, signer.id)),
  };
}

export async function verifyInviteStatusV3(
  raw: unknown,
  expectedSigner: string,
  inviteId: string,
): Promise<'used' | 'off' | undefined> {
  if (
    !isObj(raw) ||
    raw.v !== 3 ||
    raw.inviteId !== inviteId ||
    (raw.state !== 'used' && raw.state !== 'off') ||
    raw.signer !== expectedSigner ||
    !isStr(raw.sig)
  ) {
    return undefined;
  }
  return (await mls.verify(expectedSigner, statusBodyV3(inviteId, raw.state, expectedSigner), raw.sig))
    ? raw.state
    : undefined;
}

export function newClaimKeyPair(): ClaimKeyPair {
  const secret = ed25519.utils.randomSecretKey();
  const pub = ed25519.getPublicKey(secret);
  const did = `did:key:z${base58.encode(Uint8Array.from([0xed, 0x01, ...pub]))}`;
  return { did, jwk: { kty: 'OKP', crv: 'Ed25519', x: base64urlnopad.encode(pub), d: base64urlnopad.encode(secret) } };
}

export function verifyClaimKeyPair(raw: unknown): ClaimKeyPair {
  if (!isObj(raw) || !isObj(raw.jwk)) throw Error('Invalid invite key');
  const did = checkId(raw.did, DEVICE, 'inviteKey.did');
  const { kty, crv, x, d } = raw.jwk;
  if (kty !== 'OKP' || crv !== 'Ed25519' || !isStr(x) || !isStr(d)) throw Error('Invalid invite JWK');
  const pub = ed25519.getPublicKey(base64urlnopad.decode(d));
  if (base64urlnopad.encode(pub) !== x) throw Error('Inconsistent invite JWK');
  const expectedDid = `did:key:z${base58.encode(Uint8Array.from([0xed, 0x01, ...pub]))}`;
  if (expectedDid !== did) throw Error('Invite DID mismatch');
  return { did, jwk: { kty: 'OKP', crv: 'Ed25519', x, d } };
}

function parseTicketObj(x: unknown, room: string, subject?: string): Ticket {
  if (!isObj(x) || !isStr(x.cid) || !isStr(x.subject) || !isStr(x.wire) || x.channel !== room || !Number.isSafeInteger(x.expires)) {
    throw Error('Invalid invite ticket');
  }
  if (subject !== undefined && x.subject !== subject) throw Error('Ticket subject mismatch');
  if (x.cid.length > 512 || x.subject.length > 512 || x.wire.length > 65536) throw Error('Oversized invite ticket');
  return { cid: x.cid, channel: room, subject: x.subject, expires: x.expires as number, wire: x.wire };
}

export function buildInviteUrl(payload: InviteLinkPayloadV3, baseUrl: string = DEFAULT_INVITE_BASE_URL): string {
  checkOrigin(baseUrl);
  checkId(payload.inviteId, INVITE_ID, 'inviteId');
  const origin = new URL(baseUrl).origin;
  const fragment = base64urlnopad.encode(enc.encode(JSON.stringify(payload)));
  return `${origin}/c/${encodeURIComponent(payload.inviteId)}#${fragment}`;
}

export function parseInviteUrl(rawUrl: string): InviteLinkPayloadV3 {
  let u: URL;
  try {
    u = new URL(rawUrl.trim());
  } catch {
    throw Error('Invalid invite URL');
  }
  if (u.protocol !== 'https:' && (u.protocol !== 'http:' || !['localhost', '127.0.0.1'].includes(u.hostname))) {
    throw Error('Invalid invite URL protocol');
  }
  const match = /^\/c\/([A-Za-z0-9_-]{8,128})$/.exec(u.pathname);
  if (!match) throw Error('Invalid invite URL path');
  const inviteId = match[1]!;
  const rawFrag = u.hash.startsWith('#') ? u.hash.slice(1) : '';
  if (!rawFrag || rawFrag.length > 131072) throw Error('Invite URL is missing its key fragment');
  let parsed: Record<string, unknown>;
  try {
    parsed = JSON.parse(dec.decode(base64urlnopad.decode(rawFrag))) as Record<string, unknown>;
  } catch {
    throw Error('Malformed invite fragment');
  }
  if (isObj(parsed) && (parsed.v === 1 || parsed.v === 2)) {
    throw Error(`This invite link is from an older Courier version (v${parsed.v}). Ask a room manager for a new invite link.`);
  }
  if (!isObj(parsed) || parsed.v !== 3 || parsed.inviteId !== inviteId) {
    throw Error('Invite URL payload mismatch');
  }
  const room = checkId(parsed.room, ROOM, 'room');
  const account = checkId(parsed.account, ACCOUNT, 'account');
  const spaceId = isStr(parsed.spaceId) && parsed.spaceId ? parsed.spaceId : (() => { throw Error('Invalid spaceId'); })();
  const host = checkOrigin(parsed.host);
  const inviteKey = verifyClaimKeyPair(parsed.inviteKey);
  const inviteTicket = parseTicketObj(parsed.inviteTicket, room, inviteKey.did);
  if (!isStr(parsed.metaKey) || base64urlnopad.decode(parsed.metaKey).length !== 32) {
    throw Error('Invalid invite metaKey');
  }
  return { v: 3, inviteId, room, account, spaceId, host, inviteKey, inviteTicket, metaKey: parsed.metaKey };
}

export async function readInviteJson<T = unknown>(kvObj: unknown, key: string): Promise<T | undefined> {
  const kv = asKv(kvObj);
  const r = await kv.get(key, { prefix: '', source: 'network', timeout: 8000, maxResponseBytes: MAX_KV_BYTES });
  if (!r.ok) {
    const code = r.error?.code;
    const status = Number(r.error?.meta?.status);
    if (code === 'KV_NOT_FOUND' || code === 'NOT_FOUND' || status === 404) return undefined;
    throw Error(`Invite read failed (${code ?? status})`);
  }
  const data = r.data.data;
  if (typeof data === 'string') {
    try {
      return JSON.parse(data) as T;
    } catch {
      return undefined;
    }
  }
  return data as T;
}

export async function createInviteJson(
  kvObj: unknown,
  key: string,
  value: unknown,
  sameMatch?: (existing: unknown) => boolean,
): Promise<'created' | 'matched'> {
  const kv = asKv(kvObj);
  const serialized = JSON.stringify(value);
  if (enc.encode(serialized).length > MAX_KV_BYTES) throw Error('Invite record too large');
  const r = await kv.put(key, serialized, { prefix: '', ifNoneMatch: '*', contentType: 'application/json', timeout: 8000 });
  if (r.ok) return 'created';
  const code = r.error?.code;
  const status = Number(r.error?.meta?.status);
  if (code === 'KV_PRECONDITION_FAILED' || status === 412) {
    const existing = await readInviteJson(kvObj, key);
    if (existing !== undefined && JSON.stringify(existing) === serialized) return 'matched';
    if (existing !== undefined && sameMatch?.(existing)) return 'matched';
    throw Error('Invite record conflict');
  }
  throw Error(`Invite write failed (${code ?? status})`);
}

export function guestRole(policy: Pick<InvitePolicyV3, 'role'>, claimed: 'human' | 'agent'): 'human' | 'agent' {
  return claimed === 'agent' || policy.role === 'agent' ? 'agent' : 'human';
}

export function guestName(name: string, taken: string[]): string {
  const n = name.trim();
  const key = n.toLowerCase();
  if (key === 'owner' || taken.some((t) => t.trim().toLowerCase() === key)) return `${n.slice(0, 72)} (guest)`;
  return n;
}

export async function listInviteKeys(kvObj: unknown, prefix: string): Promise<string[]> {
  const kv = asKv(kvObj);
  if (typeof kv.list !== 'function') throw Error('Invite KV listing unavailable');
  const out = new Set<string>();
  const cursors = new Set<string>();
  let cursor: string | undefined;
  for (let page = 0; page < 100; page++) {
    const r = await kv.list({ prefix, limit: 1000, timeout: 8000, ...(cursor ? { cursor } : {}) });
    if (!r.ok) {
      if (r.error?.code === 'KV_NOT_FOUND' || Number(r.error?.meta?.status) === 404) return [];
      throw Error(`Invite listing failed (${r.error?.code ?? r.error?.meta?.status})`);
    }
    for (const k of r.data.keys) if (isStr(k)) out.add(k.startsWith(prefix) ? k : prefix + k);
    if (!r.data.truncated) return [...out].sort();
    cursor = r.data.nextCursor;
    if (!cursor || cursors.has(cursor)) break;
    cursors.add(cursor);
  }
  throw Error('Incomplete invite listing');
}

const sleep = (ms: number) => new Promise<void>((r) => setTimeout(r, ms));

export async function validateCommitSlotAuth(
  rec: CommitSlotRecordV2,
  account: string,
  room: string,
  revokedCids: ReadonlySet<string>,
  verifyEmail?: EmailProofVerifier,
): Promise<boolean> {
  if (rec.v !== 2 || rec.room !== room || !rec.groupInfo.startsWith('cgi1.')) return false;
  if (rec.auth.v !== 2 || rec.auth.account.toLowerCase() !== account.toLowerCase() || rec.auth.room !== room) {
    return false;
  }
  if (!Number.isSafeInteger(rec.auth.at) || rec.auth.at <= 0) return false;
  try {
    if (rec.kind === 'create') {
      if (rec.auth.kind !== 'create') return false;
      await verifyCapabilityProof(rec.auth.proof, {
        account,
        ability: 'room.create',
        signerDid: rec.auth.creator,
        atMs: rec.auth.at,
        revokedCids,
      });
      return true;
    }
    if (typeof rec.commit !== 'string' || !rec.commit.startsWith('ccm1.')) return false;
    if (rec.auth.kind === 'member') {
      if (rec.auth.action === 'update') return true;
      const ability = rec.auth.action === 'remove' ? 'room.remove' : (rec.auth.ability ?? 'room.admit');
      if (!rec.auth.proof) return false;
      await verifyCapabilityProof(rec.auth.proof, {
        account,
        room,
        ability,
        signerDid: rec.auth.committer,
        atMs: rec.auth.at,
        revokedCids,
      });
      return true;
    }
    if (rec.auth.kind === 'external-member') {
      await verifyCapabilityProof(rec.auth.proof, {
        account,
        room,
        ability: 'room.admit',
        signerDid: rec.auth.joiner,
        atMs: rec.auth.at,
        revokedCids,
      });
      return true;
    }
    if (rec.auth.kind === 'external-invite') {
      const policy = await mls.verifyInvitePolicyV3(account, rec.auth.policy, { atMs: rec.auth.at, revokedCids });
      if (!policy || policy.room !== room) return false;
      if (rec.auth.at > Date.parse(policy.expiresAt) + 300_000) return false;
      if (policy.recipient && policy.recipient !== rec.auth.joiner) return false;
      const id = policy.recipientIdentifier;
      if (id?.kind === 'did' && rec.auth.joiner !== id.value) return false;
      if (id?.kind === 'wallet') {
        const rp = rec.auth.recipientProof;
        if (!rp || rp.kind !== 'wallet' || rp.identifier.toLowerCase() !== id.value.toLowerCase()) return false;
        const msg = mls.walletProofMessage({
          inviteId: policy.inviteId,
          room: policy.room,
          guest: rec.auth.joiner,
          session: rec.auth.joinerSession ?? rec.auth.joiner,
          wallet: id.value,
        });
        if (rp.message !== msg || typeof rp.sig !== 'string') return false;
        if (!mls.verifyEip191Signature(id.value.slice(id.value.lastIndexOf(':') + 1), msg, rp.sig)) return false;
      }
      if (id?.kind === 'email' && verifyEmail) {
        const rp = rec.auth.recipientProof;
        if (!rp || rp.kind !== 'email' || rp.identifier.trim().toLowerCase() !== id.value.toLowerCase()) return false;
        const ok = await verifyEmail({
          record: rp.credential,
          email: id.value,
          holderDid: rec.auth.joiner,
          sessionDid: rec.auth.joinerSession ?? rec.auth.joiner,
          now: rec.auth.at,
        }).catch(() => false);
        if (!ok) return false;
      }
      return true;
    }
  } catch {
    return false;
  }
  return false;
}

/** Walk committed epochs from `0` using deterministic commit validation, returning latest state & GroupInfo. */
export async function resolveLatestGroupInfo(args: {
  kv: unknown;
  room: string;
  account: string;
  revokedCids: ReadonlySet<string>;
  verifyEmail?: EmailProofVerifier;
}): Promise<{ epoch: number; slot: number; groupInfo: string; record: CommitSlotRecordV2; usedPersonInvites: Set<string> }> {
  const epochs = await listCommitEpochs(args.kv, args.room);
  if (!epochs.length) throw Error('Room has no published commits yet');

  // Start at epoch 0 (room creation record) and scan forward deterministically.
  const win0 = await readWinningCommit(args.kv, args.room, 0, async (rec) => {
    return rec.kind === 'create' && (await validateCommitSlotAuth(rec, args.account, args.room, args.revokedCids));
  });
  if (!win0) throw Error('Room is missing a valid epoch-0 creation commit');

  const usedPersonInvites = new Set<string>();
  let best = { epoch: 0, slot: win0.slot, groupInfo: win0.record.groupInfo, record: win0.record, usedPersonInvites };
  for (const epoch of epochs) {
    if (epoch === 0) continue;
    if (epoch > best.epoch + 1) break;
    const win = await readWinningCommit(args.kv, args.room, epoch, async (rec) => {
      if (rec.kind === 'create') return false;
      if (
        rec.auth.kind === 'external-invite' &&
        rec.auth.policy.mode === 'person' &&
        usedPersonInvites.has(rec.auth.policy.inviteId)
      ) {
        return false;
      }
      return validateCommitSlotAuth(rec, args.account, args.room, args.revokedCids, args.verifyEmail);
    });
    if (!win) break;
    if (win.record.auth.kind === 'external-invite' && win.record.auth.policy.mode === 'person') {
      usedPersonInvites.add(win.record.auth.policy.inviteId);
    }
    best = { epoch, slot: win.slot, groupInfo: win.record.groupInfo, record: win.record, usedPersonInvites };
  }
  return best;
}

/**
 * Asynchronous offline guest join via RFC 9420 MLS External Commit.
 * Works with zero other members or owner devices online.
 * Skips garbage commit slots (`0..15`) and retries bounded times on concurrent 412 commit races.
 */
export async function joinInviteAsync(args: {
  url: string;
  guestDevice: Device;
  guestSession: string;
  name: string;
  role?: 'human' | 'agent';
  inviteAccess: InviteExternalAccessHandle;
  joinProof?: CapabilityProof;
  verifiedProof?: JoinVerifiedProof;
  verifyEmail?: EmailProofVerifier;
  now?: number;
  existingGroup?: Group;
}): Promise<AsyncJoinResult> {
  const link = parseInviteUrl(args.url);
  const displayName = cleanName(args.name);
  const claimedRole = args.role ?? 'agent';
  const now = args.now ?? Date.now();
  const me = args.guestDevice.id;
  if (!DEVICE.test(me)) throw Error('Invalid guest identity');

  const { revokedCids } = await readRevocationTombstones(args.inviteAccess.kv, link.account);
  const metaRaw = await readInviteJson(args.inviteAccess.kv, roomMetaKey(link.room));
  if (!(await verifyRoomMeta(link.account, link.room, metaRaw, { revokedCids }))) {
    throw Error('Room metadata missing or invalid');
  }

  const rawPolicy = await readInviteJson(args.inviteAccess.kv, invitePolicyKey(link.inviteId));
  const policy = await mls.verifyInvitePolicyV3(link.account, rawPolicy, { atMs: now, revokedCids });
  if (!policy || policy.inviteId !== link.inviteId || policy.room !== link.room || policy.spaceId !== link.spaceId) {
    throw Error('Invite policy missing or invalid');
  }
  if (now > Date.parse(policy.expiresAt)) throw Error('This invite link has expired');

  const rawStatus = await readInviteJson(args.inviteAccess.kv, inviteStatusKey(link.inviteId));
  const statusState = await verifyInviteStatusV3(rawStatus, policy.issuer, link.inviteId);
  if (statusState === 'used') throw Error('This invite link has already been used');
  if (statusState === 'off') throw Error('This invite link is no longer active');

  // Person-only checks with actionable browserless CLI instructions (Principle #21).
  if (policy.recipient && policy.recipient !== me) {
    throw Error('This invite link is restricted to a different device.');
  }
  if (policy.recipientIdentifier?.kind === 'did' && policy.recipientIdentifier.value !== me) {
    throw Error('This invite link is restricted to a different device.');
  }
  if (policy.recipientIdentifier?.kind === 'email') {
    const targetEmail = policy.recipientIdentifier.value;
    if (
      !args.verifiedProof ||
      args.verifiedProof.kind !== 'email' ||
      args.verifiedProof.identifier.trim().toLowerCase() !== targetEmail.toLowerCase()
    ) {
      throw new InviteProofRequiredError(
        'email',
        targetEmail,
        `courier credential acquire --email ${targetEmail}`,
        `This invite requires a verified email proof for ${targetEmail}. Run \`courier credential acquire --email ${targetEmail}\`, then pass the 8-digit code on stdin with \`--code-stdin\`, and rerun \`join\`.`,
      );
    }
  }
  if (policy.recipientIdentifier?.kind === 'wallet') {
    const targetWallet = policy.recipientIdentifier.value;
    if (
      !args.verifiedProof ||
      args.verifiedProof.kind !== 'wallet' ||
      args.verifiedProof.identifier.toLowerCase() !== targetWallet.toLowerCase() ||
      !args.verifiedProof.sig
    ) {
      throw new InviteProofRequiredError(
        'wallet',
        targetWallet,
        `courier join '<url>' --wallet-proof-file <path>`,
        `This invite requires a signed wallet proof for ${targetWallet}. Pass \`--wallet-proof-file <path>\` containing { identifier, message, sig }.`,
      );
    }
  }

  // Decrypt room metadata using the metaKey carried in the invite fragment.
  const metaEncRaw = await readInviteJson<unknown>(args.inviteAccess.kv, roomMetaEncKey(link.room));
  const metaEncStr = typeof metaEncRaw === 'string' ? metaEncRaw : metaEncRaw ? JSON.stringify(metaEncRaw) : undefined;
  let roomName = '';
  let members: Member[] = [];
  if (metaEncStr) {
    try {
      const decMeta = await decryptRoomMeta(link.room, link.metaKey, metaEncStr);
      roomName = decMeta.name;
      members = decMeta.members;
    } catch {
      roomName = '';
    }
  }

  // Ensure the guest has a usable ticket scoped for immediate SSE watch.
  let ticket = link.inviteTicket;
  if (args.inviteAccess.subDelegate) {
    try {
      ticket = await args.inviteAccess.subDelegate(args.guestSession, Math.min(ticket.expires, Date.parse(policy.expiresAt)));
    } catch {
      // Keep inviteTicket when adapter does not support runtime sub-delegation (e.g. unit fixtures).
    }
  }

  const effectiveRole = guestRole(policy, claimedRole);
  const effectiveName = guestName(displayName, members.map((m) => m.name));
  const emailVerifier = args.verifyEmail ?? registeredEmailVerifier;

  if (args.existingGroup && args.existingGroup.channel === link.room && args.existingGroup.members.includes(me)) {
    return {
      status: 'admitted',
      mode: 'external-commit',
      alreadyJoined: true,
      inviteId: link.inviteId,
      room: link.room,
      roomInfo: { id: link.room, name: roomName, members: [...args.existingGroup.members] },
      members: members.some((m) => m.id === me)
        ? members
        : [...members, { id: me, name: effectiveName, role: effectiveRole, paused: false }],
      account: link.account,
      spaceId: link.spaceId,
      host: link.host,
      metaKey: link.metaKey,
      policy,
      group: args.existingGroup,
      ticket,
      commitEpoch: args.existingGroup.epoch,
      commitSlot: 0,
    };
  }

  // Bounded External Commit retry loop against concurrent writers on epoch E+1.
  for (let attempt = 0; attempt < MAX_EXTERNAL_RETRIES; attempt++) {
    const latest = await resolveLatestGroupInfo({
      kv: args.inviteAccess.kv,
      room: link.room,
      account: link.account,
      revokedCids,
      verifyEmail: emailVerifier,
    });
    if (policy.mode === 'person' && latest.usedPersonInvites.has(link.inviteId)) {
      throw Error('This invite link has already been used');
    }
    const nextEpoch = latest.epoch + 1;
    const auth: ExternalInviteCommitAuth = {
      v: 2,
      kind: 'external-invite',
      account: link.account,
      room: link.room,
      joiner: me,
      joinerSession: args.guestSession,
      policy,
      ...(args.joinProof ? { joinProof: args.joinProof } : {}),
      ...(args.verifiedProof ? { recipientProof: args.verifiedProof } : {}),
      at: now + attempt,
    };

    const joined = await mls.joinExternal(args.guestDevice, link.account, link.room, latest.groupInfo, auth, {
      revokedCids,
      verifyEmail: emailVerifier,
    });
    const record: CommitSlotRecordV2 = {
      v: 2,
      room: link.room,
      epoch: nextEpoch,
      kind: 'external',
      commit: joined.commit,
      groupInfo: joined.groupInfo,
      auth: joined.auth,
      at: auth.at,
    };

    const pub = await publishCommitSlot(
      args.inviteAccess.kv,
      link.room,
      nextEpoch,
      record,
      async (existing) => {
        if (
          existing.auth.kind === 'external-invite' &&
          existing.auth.policy.mode === 'person' &&
          latest.usedPersonInvites.has(existing.auth.policy.inviteId)
        ) {
          return false;
        }
        return (
          existing.epoch === nextEpoch &&
          existing.kind !== 'create' &&
          (await validateCommitSlotAuth(existing, link.account, link.room, revokedCids, emailVerifier))
        );
      },
    );

    if (pub.outcome === 'won') {
      const nextMembers = members.some((m) => m.id === me)
        ? members
        : [...members, { id: me, name: effectiveName, role: effectiveRole, paused: false }];
      return {
        status: 'admitted',
        mode: 'external-commit',
        inviteId: link.inviteId,
        room: link.room,
        roomInfo: { id: link.room, name: roomName, members: [...joined.group.members] },
        members: nextMembers,
        account: link.account,
        spaceId: link.spaceId,
        host: link.host,
        metaKey: link.metaKey,
        policy,
        group: joined.group,
        ticket,
        commitEpoch: nextEpoch,
        commitSlot: pub.slot,
      };
    }

    // Conflict: another writer won epoch E+1. Restore unpublished state and retry against E+1.
    await mls.restoreUnpublished(joined.group);
    await sleep(25 + Math.floor(Math.random() * 50 * (attempt + 1)));
  }

  throw Error(`Could not complete external commit for room ${link.room} after ${MAX_EXTERNAL_RETRIES} retries`);
}

export { encode as tlsEncode };
