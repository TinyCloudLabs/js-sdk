// Courier v2 KV storage layout, encrypted room metadata, multi-writer commit slots (0..15),
// and signed revocation tombstones (browser-safe, zero Node built-ins).
import { base64urlnopad } from '@scure/base';
import { canonicalJson } from '../canonical-json.js';
import { type Member } from './contract.js';
import { REVOCATIONS, ROOMS, STREAM } from './ports.js';
import { verifyCapabilityProof, type CapabilityProof } from './capabilities.js';
import * as mls from './mls.js';
import type { CommitAuth, Device } from './mls.js';

export const MAX_COMMIT_SLOTS = 16;
const MAX_KV_BYTES = 512 * 1024;
const ROOM_ID_RE = /^[A-Za-z0-9_-]{1,128}$/;
const CID_RE = /^[A-Za-z0-9_-]{8,128}$/;
const enc = new TextEncoder();
const dec = new TextDecoder('utf-8', { fatal: true });

function checkRoomId(roomId: string): string {
  if (typeof roomId !== 'string' || !ROOM_ID_RE.test(roomId)) throw Error('Invalid room id');
  return roomId;
}

function checkEpoch(epoch: number): number {
  if (!Number.isSafeInteger(epoch) || epoch < 0 || epoch > 999_999_999_999) throw Error('Invalid epoch');
  return epoch;
}

function checkSlot(slot: number): number {
  if (!Number.isSafeInteger(slot) || slot < 0 || slot >= MAX_COMMIT_SLOTS) throw Error('Invalid commit slot');
  return slot;
}

export function roomMetaKey(roomId: string): string {
  return `${ROOMS}${checkRoomId(roomId)}/meta.json`;
}

export function roomMetaEncKey(roomId: string): string {
  return `${ROOMS}${checkRoomId(roomId)}/meta-enc.json`;
}

export function commitEpochPrefix(roomId: string, epoch: number): string {
  return `${STREAM}${checkRoomId(roomId)}/commits/${checkEpoch(epoch)}/`;
}

export function commitSlotKey(roomId: string, epoch: number, slot: number): string {
  return `${commitEpochPrefix(roomId, epoch)}${checkSlot(slot)}`;
}

export function revocationKey(cid: string): string {
  if (typeof cid !== 'string' || !CID_RE.test(cid)) throw Error('Invalid revocation cid');
  return `${REVOCATIONS}${cid}.json`;
}

// ---------- KV structural helpers ----------
type KvRes<T> = { ok: true; data: T } | { ok: false; error?: { code?: string; meta?: { status?: number | string } } };
export interface SlotsKv {
  get(key: string, o?: Record<string, unknown>): Promise<KvRes<{ data: unknown }>>;
  put(key: string, val: unknown, o?: Record<string, unknown>): Promise<KvRes<unknown>>;
  list?(o: Record<string, unknown>): Promise<KvRes<{ keys: string[]; truncated?: boolean; nextCursor?: string }>>;
}

export function isKvNotFound(r: { ok: false; error?: { code?: string; meta?: { status?: number | string } } }): boolean {
  const code = r.error?.code;
  const status = Number(r.error?.meta?.status);
  return code === 'KV_NOT_FOUND' || code === 'NOT_FOUND' || status === 404;
}

export function isKvConflict(r: { ok: false; error?: { code?: string; meta?: { status?: number | string } } }): boolean {
  const code = r.error?.code;
  const status = Number(r.error?.meta?.status);
  return code === 'KV_PRECONDITION_FAILED' || code === 'CONFLICT' || status === 412;
}

function asKv(x: unknown): SlotsKv {
  const k = x as SlotsKv | null;
  if (!k || typeof k.get !== 'function' || typeof k.put !== 'function') throw Error('KV service unavailable');
  return k;
}

async function readRaw(kvObj: unknown, key: string): Promise<string | undefined> {
  const r = await asKv(kvObj).get(key, { prefix: '', source: 'network', timeout: 8000, maxResponseBytes: MAX_KV_BYTES });
  if (!r.ok) {
    if (isKvNotFound(r)) return undefined;
    throw Error(`KV read failed (${r.error?.code ?? r.error?.meta?.status})`);
  }
  const d = r.data.data;
  if (typeof d === 'string') return d;
  if (d === undefined || d === null) return undefined;
  return JSON.stringify(d);
}

export async function listPrefixKeys(kvObj: unknown, prefix: string): Promise<string[]> {
  const kv = asKv(kvObj);
  if (typeof kv.list !== 'function') throw Error('KV listing unavailable');
  const out = new Set<string>();
  const cursors = new Set<string>();
  let cursor: string | undefined;
  for (let page = 0; page < 100; page++) {
    const r = await kv.list({ prefix, limit: 1000, timeout: 8000, ...(cursor ? { cursor } : {}) });
    if (!r.ok) {
      if (isKvNotFound(r)) return [];
      throw Error(`KV list failed (${r.error?.code ?? r.error?.meta?.status})`);
    }
    for (const k of r.data.keys) {
      if (typeof k === 'string') out.add(k.startsWith(prefix) ? k : prefix + k);
    }
    if (!r.data.truncated) return [...out].sort();
    cursor = r.data.nextCursor;
    if (!cursor || cursors.has(cursor)) break;
    cursors.add(cursor);
  }
  throw Error('Incomplete KV listing');
}

// ---------- encrypted room metadata (meta-enc.json) ----------
export interface RoomMetaEncrypted {
  v: 2;
  roomId: string;
  name: string;
  members: Member[];
  updatedAt: number;
}

export function generateMetaKey(): string {
  return base64urlnopad.encode(globalThis.crypto.getRandomValues(new Uint8Array(32)));
}

async function importMetaKey(metaKey: string): Promise<CryptoKey> {
  const bytes = base64urlnopad.decode(metaKey);
  if (bytes.length !== 32) throw Error('Invalid room metaKey length');
  const copy = new ArrayBuffer(32);
  new Uint8Array(copy).set(bytes);
  return globalThis.crypto.subtle.importKey('raw', copy, { name: 'AES-GCM' }, false, ['encrypt', 'decrypt']);
}

export async function encryptRoomMeta(roomId: string, metaKey: string, payload: RoomMetaEncrypted): Promise<string> {
  checkRoomId(roomId);
  const key = await importMetaKey(metaKey);
  const iv = globalThis.crypto.getRandomValues(new Uint8Array(12));
  const aad = enc.encode(`xyz.tinycloud.courier/meta/v2/${roomId}`);
  const plain = enc.encode(JSON.stringify(payload));
  const ct = new Uint8Array(await globalThis.crypto.subtle.encrypt({ name: 'AES-GCM', iv, additionalData: aad }, key, plain));
  return JSON.stringify({
    v: 2,
    alg: 'A256GCM',
    iv: base64urlnopad.encode(iv),
    ct: base64urlnopad.encode(ct),
  });
}

export async function decryptRoomMeta(roomId: string, metaKey: string, raw: string): Promise<RoomMetaEncrypted> {
  checkRoomId(roomId);
  let env: { v?: unknown; alg?: unknown; iv?: unknown; ct?: unknown };
  try {
    env = JSON.parse(raw) as typeof env;
  } catch {
    throw Error('Malformed encrypted room metadata');
  }
  if (env?.v !== 2 || env.alg !== 'A256GCM' || typeof env.iv !== 'string' || typeof env.ct !== 'string') {
    throw Error('Unsupported encrypted room metadata envelope');
  }
  const key = await importMetaKey(metaKey);
  const iv = base64urlnopad.decode(env.iv);
  const ct = base64urlnopad.decode(env.ct);
  const aad = enc.encode(`xyz.tinycloud.courier/meta/v2/${roomId}`);
  const plain = await globalThis.crypto.subtle.decrypt({ name: 'AES-GCM', iv, additionalData: aad }, key, ct);
  const parsed = JSON.parse(dec.decode(plain)) as RoomMetaEncrypted;
  if (!parsed || parsed.v !== 2 || parsed.roomId !== roomId || typeof parsed.name !== 'string' || !Array.isArray(parsed.members)) {
    throw Error('Decrypted room metadata does not match room');
  }
  return parsed;
}

// ---------- signed immutable room creation record (meta.json) ----------
export interface RoomMetaRecordV2 {
  v: 2;
  roomId: string;
  account: string;
  spaceId: string;
  creator: string;
  createdAt: number;
  proof: CapabilityProof;
  sig: string;
}

const roomMetaBody = (m: Omit<RoomMetaRecordV2, 'sig'>) =>
  canonicalJson(['xyz.tinycloud.courier/room-meta/v2', m.v, m.roomId, m.account, m.spaceId, m.creator, m.createdAt, m.proof]);

export async function signRoomMeta(
  creatorDevice: Device,
  proof: CapabilityProof,
  fields: { roomId: string; account: string; spaceId: string; createdAt: number },
): Promise<RoomMetaRecordV2> {
  checkRoomId(fields.roomId);
  const body: Omit<RoomMetaRecordV2, 'sig'> = {
    v: 2,
    roomId: fields.roomId,
    account: fields.account,
    spaceId: fields.spaceId,
    creator: creatorDevice.id,
    createdAt: fields.createdAt,
    proof,
  };
  return { ...body, sig: await mls.sign(creatorDevice, roomMetaBody(body)) };
}

export async function verifyRoomMeta(
  account: string,
  roomId: string,
  raw: unknown,
  opts?: { revokedCids?: ReadonlySet<string> },
): Promise<RoomMetaRecordV2 | undefined> {
  if (!raw || typeof raw !== 'object' || Array.isArray(raw)) return undefined;
  const r = raw as Partial<RoomMetaRecordV2>;
  if (
    r.v !== 2 ||
    r.roomId !== roomId ||
    typeof r.account !== 'string' ||
    r.account.toLowerCase() !== account.toLowerCase() ||
    typeof r.spaceId !== 'string' ||
    typeof r.creator !== 'string' ||
    !Number.isSafeInteger(r.createdAt) ||
    !r.proof ||
    typeof r.sig !== 'string'
  ) {
    return undefined;
  }
  try {
    await verifyCapabilityProof(r.proof, {
      account,
      spaceId: r.spaceId,
      ability: 'room.create',
      signerDid: r.creator,
      atMs: r.createdAt as number,
      revokedCids: opts?.revokedCids,
    });
  } catch {
    return undefined;
  }
  const { sig, ...rest } = r as RoomMetaRecordV2;
  if (!(await mls.verify(rest.creator, roomMetaBody(rest), sig))) return undefined;
  return r as RoomMetaRecordV2;
}

// ---------- commit slot records (streams/<room>/commits/<epoch>/<slot>) ----------
export interface CommitSlotRecordV2 {
  v: 2;
  room: string;
  epoch: number;
  kind: 'create' | 'member' | 'external';
  commit?: string;
  groupInfo: string;
  auth: CommitAuth;
  metaEnc?: string;
  at: number;
}

export function parseCommitSlotRecord(raw: string | undefined, room: string, epoch: number): CommitSlotRecordV2 | undefined {
  if (!raw) return undefined;
  let obj: unknown;
  try {
    obj = JSON.parse(raw);
  } catch {
    return undefined;
  }
  if (!obj || typeof obj !== 'object' || Array.isArray(obj)) return undefined;
  const r = obj as Partial<CommitSlotRecordV2>;
  if (r.v !== 2 || r.room !== room || r.epoch !== epoch) return undefined;
  if (r.kind !== 'create' && r.kind !== 'member' && r.kind !== 'external') return undefined;
  if (typeof r.groupInfo !== 'string' || !r.groupInfo) return undefined;
  if (r.kind !== 'create' && (typeof r.commit !== 'string' || !r.commit)) return undefined;
  if (!r.auth || typeof r.auth !== 'object' || !Number.isSafeInteger(r.at)) return undefined;
  return r as CommitSlotRecordV2;
}

export async function readWinningCommit(
  kvObj: unknown,
  room: string,
  epoch: number,
  validate: (record: CommitSlotRecordV2) => Promise<boolean>,
): Promise<{ slot: number; record: CommitSlotRecordV2 } | undefined> {
  for (let slot = 0; slot < MAX_COMMIT_SLOTS; slot++) {
    const raw = await readRaw(kvObj, commitSlotKey(room, epoch, slot));
    if (raw === undefined) {
      // Writers always fill slots sequentially from 0 on HTTP 412 conflicts.
      // Check no remaining slot exists only if we already skipped garbage; otherwise stop at 0.
      return undefined;
    }
    const parsed = parseCommitSlotRecord(raw, room, epoch);
    if (!parsed) continue; // corrupt/garbage slot: skip deterministically
    if (await validate(parsed)) return { slot, record: parsed };
  }
  return undefined;
}

export type PublishCommitResult =
  | { outcome: 'won'; slot: number; record: CommitSlotRecordV2 }
  | { outcome: 'conflict'; slot: number; winner: CommitSlotRecordV2 };

/**
 * Atomic create-once write to `commits/<epoch>/<slot>` (slot 0..15).
 * Identical bytes mean lost ACK (`won`). A competing valid record means `conflict`.
 * Deterministically invalid/garbage slots are skipped to slot + 1 so rogue writes never wedge a room.
 */
export async function publishCommitSlot(
  kvObj: unknown,
  room: string,
  epoch: number,
  record: CommitSlotRecordV2,
  validate: (existing: CommitSlotRecordV2) => Promise<boolean>,
): Promise<PublishCommitResult> {
  const kv = asKv(kvObj);
  const serialized = canonicalJson(record);
  if (enc.encode(serialized).length > MAX_KV_BYTES) throw Error('Commit slot record too large');

  for (let slot = 0; slot < MAX_COMMIT_SLOTS; slot++) {
    const key = commitSlotKey(room, epoch, slot);
    const putRes = await kv.put(key, serialized, {
      prefix: '',
      ifNoneMatch: '*',
      contentType: 'application/json',
      timeout: 8000,
    });
    if (putRes.ok) return { outcome: 'won', slot, record };
    if (!isKvConflict(putRes)) {
      throw Error(`Commit write failed (${putRes.error?.code ?? putRes.error?.meta?.status})`);
    }
    const existingRaw = await readRaw(kvObj, key);
    if (existingRaw === undefined) continue;
    const existing = parseCommitSlotRecord(existingRaw, room, epoch);
    if (existing && canonicalJson(existing) === serialized) {
      return { outcome: 'won', slot, record };
    }
    if (existing && (await validate(existing))) {
      return { outcome: 'conflict', slot, winner: existing };
    }
    // Garbage or invalid commit slot: skip and try next slot.
  }
  throw Error(`All ${MAX_COMMIT_SLOTS} commit slots for room ${room} epoch ${epoch} are occupied by invalid records`);
}

/** Return sorted epoch numbers currently present under `streams/<room>/commits/`. */
export async function listCommitEpochs(kvObj: unknown, room: string): Promise<number[]> {
  const prefix = `${STREAM}${checkRoomId(room)}/commits/`;
  const keys = await listPrefixKeys(kvObj, prefix);
  const epochs = new Set<number>();
  for (const k of keys) {
    if (!k.startsWith(prefix)) continue;
    const parts = k.slice(prefix.length).split('/');
    if (parts.length !== 2 || !/^\d+$/.test(parts[0]!) || !/^\d+$/.test(parts[1]!)) continue;
    const epoch = Number(parts[0]);
    const slot = Number(parts[1]);
    if (Number.isSafeInteger(epoch) && slot >= 0 && slot < MAX_COMMIT_SLOTS) epochs.add(epoch);
  }
  return [...epochs].sort((a, b) => a - b);
}

// ---------- revocation tombstones (revocations/<cid>.json) ----------
export interface RevocationTombstoneV2 {
  v: 2;
  cid: string;
  account: string;
  targetDid?: string;
  revokedBy: string;
  room?: string;
  proof: CapabilityProof;
  at: number;
  sig: string;
}

const revocationBody = (t: Omit<RevocationTombstoneV2, 'sig'>) =>
  canonicalJson(['xyz.tinycloud.courier/revocation/v2', t.v, t.cid, t.account, t.targetDid ?? null, t.revokedBy, t.room ?? null, t.proof, t.at]);

export async function signRevocationTombstone(
  signer: Device,
  proof: CapabilityProof,
  fields: { cid: string; account: string; targetDid?: string; room?: string; at: number },
): Promise<RevocationTombstoneV2> {
  const body: Omit<RevocationTombstoneV2, 'sig'> = {
    v: 2,
    cid: fields.cid,
    account: fields.account,
    ...(fields.targetDid ? { targetDid: fields.targetDid } : {}),
    revokedBy: signer.id,
    ...(fields.room ? { room: fields.room } : {}),
    proof,
    at: fields.at,
  };
  return { ...body, sig: await mls.sign(signer, revocationBody(body)) };
}

export async function verifyRevocationTombstone(
  account: string,
  raw: unknown,
  roomForCheck?: string,
): Promise<RevocationTombstoneV2 | undefined> {
  if (!raw || typeof raw !== 'object' || Array.isArray(raw)) return undefined;
  const t = raw as Partial<RevocationTombstoneV2>;
  if (
    t.v !== 2 ||
    typeof t.cid !== 'string' ||
    !CID_RE.test(t.cid) ||
    typeof t.account !== 'string' ||
    t.account.toLowerCase() !== account.toLowerCase() ||
    typeof t.revokedBy !== 'string' ||
    !t.proof ||
    !Number.isSafeInteger(t.at) ||
    typeof t.sig !== 'string'
  ) {
    return undefined;
  }
  const { sig, ...rest } = t as RevocationTombstoneV2;
  if (!(await mls.verify(rest.revokedBy, revocationBody(rest), sig))) return undefined;
  // Require `room.remove` authority (either on the named room or a wildcard check using a synthetic valid room).
  try {
    await verifyCapabilityProof(rest.proof, {
      account,
      room: rest.room ?? roomForCheck ?? '__global__',
      ability: 'room.remove',
      signerDid: rest.revokedBy,
      atMs: rest.at,
    });
  } catch {
    return undefined;
  }
  return t as RevocationTombstoneV2;
}

export async function readRevocationTombstones(
  kvObj: unknown,
  account: string,
): Promise<{ revokedCids: Set<string>; revokedDids: Set<string>; tombstones: RevocationTombstoneV2[] }> {
  const revokedCids = new Set<string>();
  const revokedDids = new Set<string>();
  const tombstones: RevocationTombstoneV2[] = [];
  let keys: string[];
  try {
    keys = await listPrefixKeys(kvObj, REVOCATIONS);
  } catch {
    return { revokedCids, revokedDids, tombstones };
  }
  for (const key of keys) {
    if (!key.startsWith(REVOCATIONS) || !key.endsWith('.json')) continue;
    const raw = await readRaw(kvObj, key).catch(() => undefined);
    if (!raw) continue;
    let parsed: unknown;
    try {
      parsed = JSON.parse(raw);
    } catch {
      continue;
    }
    const verified = await verifyRevocationTombstone(account, parsed);
    if (!verified) continue;
    revokedCids.add(verified.cid);
    if (verified.targetDid) revokedDids.add(verified.targetDid);
    tombstones.push(verified);
  }
  return { revokedCids, revokedDids, tombstones };
}
