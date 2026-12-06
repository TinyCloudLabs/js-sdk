import { createHash } from 'node:crypto';
import fs from 'node:fs';
import path from 'node:path';
import { messageView, oneLine, taskView } from './a2a.js';
import type { KV } from './inbox.js';
import { agentId, k, PREFIX } from './keys.js';
import { profileDir, type StoredPeer } from './profile.js';
import { privateChild, privateDir, readPrivateFile, removePrivate, stillPrivate, unlinkPrivateFile, writePrivateFile, type PrivateDir } from './private-dir.js';
import { getJsonMany, listAll } from './store.js';
import { ULID } from './request.js';
import { CourierError, isAuthorizationRefusal, isTransientError } from './errors.js';
import { cmd } from './program.js';

const SAFE_ID = /^[0-9A-Za-z_-]{1,64}$/;
/** All of one agent's cached threads together, in bytes as written. */
const CACHE_MAX_BYTES = 64 * 1024 * 1024;
const CACHE_MAX_AGE_MS = 7 * 24 * 3600_000;
/** How long `courier read` uses its local record of this agent's own writes to a thread before listing them again. */
const OWN_INDEX_TRUST_MS = 3600_000;

/** Bodies of create-only thread entries (messages and meta) already read, by source identity and key. */
export interface ThreadCache {
  get(id: string): unknown;
  set(id: string, body: unknown): void;
}

const READ_CACHE = 'read-cache';
const WATCH_CACHE = 'watch-cache';

let preparedRoot: string | undefined;

/**
 * Once per process: the cache directories are owner-only (0700) even if an earlier run left them looser, and thread
 * files from before the cache was per agent (`read-cache/<thread ULID>.json`) are deleted; nothing else at the root is.
 * Every directory is opened without following a symlink and the chain from the profile down is checked again right
 * before each change, so a component swapped for a link is never followed. Other users' entries are left alone.
 */
function prepareCacheRoot(): void {
  const marker = path.join(profileDir(), READ_CACHE);
  if (preparedRoot === marker) return;
  preparedRoot = marker;
  const root = privateDir([READ_CACHE], false);
  if (!root) return;
  for (const name of fs.readdirSync(root.path)) {
    if (!stillPrivate(root)) return;
    let child: fs.Stats;
    try { child = fs.lstatSync(path.join(root.path, name)); } catch { continue; }
    if (child.uid !== process.getuid?.()) continue;
    // Only our own pre-upgrade thread files, unlinked after the chain and the entry are checked again.
    if (child.isFile() && name.endsWith('.json') && ULID.test(name.slice(0, -5))) unlinkPrivateFile(root, name);
    else if (child.isDirectory()) privateChild(root, name);
  }
}

/** The bounds of one agent's read cache; tests pass smaller ones. */
export interface CacheLimits { now: number; maxBytes: number; maxAgeMs: number }

/** A cached thread file is used only while it is a regular file of this user written within the age bound. */
function fresh(file: string, limits: CacheLimits): boolean {
  try {
    const stat = fs.lstatSync(file);
    return stat.isFile() && stat.uid === process.getuid?.() && limits.now - stat.mtimeMs < limits.maxAgeMs;
  } catch { return false; }
}

/** Keeps the agent's newest thread files within the byte bound and drops any older than the age bound. */
function prune(dir: PrivateDir, limits: CacheLimits): void {
  const files = fs.readdirSync(dir.path).filter(name => name.endsWith('.json')).flatMap(name => {
    try {
      const stat = fs.lstatSync(path.join(dir.path, name));
      return [{ name, mtime: stat.mtimeMs, bytes: stat.size, keep: stat.isFile() && limits.now - stat.mtimeMs < limits.maxAgeMs }];
    } catch { return []; }
  }).sort((a, b) => b.mtime - a.mtime);
  let total = 0;
  for (const entry of files) {
    total += entry.bytes;
    if (!entry.keep || total > limits.maxBytes) unlinkPrivateFile(dir, entry.name);
  }
}

/**
 * `courier read`'s private cache of one thread, per agent (`<COURIER_HOME>/read-cache/<did:key id>/<thread>.json`,
 * owner-only): messages and meta are create-only, so a repeated read fetches only entries it has not read yet. Tasks
 * change and are always fetched. A missing, foreign, expired (7 days) or corrupt file is an empty cache; the agent's
 * files stay within 64 MiB together, oldest dropped first. `full` starts empty: everything is fetched again and kept.
 * Nothing is read or written unless every directory from the profile down is a real, owner-only directory of this user.
 */
export function diskThreadCache(agent: string, threadId: string,
  limits: CacheLimits = { now: Date.now(), maxBytes: CACHE_MAX_BYTES, maxAgeMs: CACHE_MAX_AGE_MS }, full = false): ThreadCache & { save(): void } {
  prepareCacheRoot();
  const parts = [READ_CACHE, agentId(agent)];
  const name = `${threadId}.json`;
  let entries: Record<string, unknown> = {};
  const existing = !full && SAFE_ID.test(threadId) ? privateDir(parts, false) : undefined;
  if (existing && fresh(path.join(existing.path, name), limits)) {
    try {
      const parsed: unknown = JSON.parse(readPrivateFile(existing, name) ?? '{}');
      if (parsed && typeof parsed === 'object' && !Array.isArray(parsed)) entries = parsed as Record<string, unknown>;
    } catch { /* an unreadable cache is rebuilt */ }
  }
  let changed = false;
  return {
    get: (id) => Object.hasOwn(entries, id) ? entries[id] : undefined,
    set: (id, body) => { entries[id] = body; changed = true; },
    save() {
      if (!changed || !SAFE_ID.test(threadId)) return;
      const dir = privateDir(parts, true);
      if (!dir) return;
      // The file is pretty JSON and a newline.
      if (Buffer.byteLength(JSON.stringify(entries, null, 2)) + 1 > limits.maxBytes) unlinkPrivateFile(dir, name);
      else writePrivateFile(dir, name, entries);
      prune(dir, limits);
    },
  };
}

/** Only the read cache: every cached counterparty body on this machine, removed through checked directories only. */
export function clearReadCache(): void {
  removePrivate(READ_CACHE);
  preparedRoot = undefined;
}

/**
 * Revocation, refusal, owner revocation or a new agent key: the read cache and the watcher's local knowledge
 * (`watch-cache/`) both go.
 */
export function clearLocalCaches(): void {
  clearReadCache();
  removePrivate(WATCH_CACHE);
}

/**
 * The owner-space index: keys written under this agent's thread roots in the owner's space, which may be by this agent
 * or by another agent of the same owner (same-owner agents are one principal, as the grants are). `courier read`
 * shows them as `authority: 'self'`.
 */
const ownerSpaceParts = (agent: string, threadId: string) => [READ_CACHE, agentId(agent), 'owner-space', threadId];
const ownerSpaceName = (prefix: string, spaceId: string, key: string) => `${prefix}-${createHash('sha256').update(`${spaceId}\n${key}`).digest('hex')}.json`;

/**
 * Records one key this agent created under its thread root in the owner's space, after the write succeeded (`send`,
 * the outbox, a pause inform, a task, a session's meta). One file per entry, so concurrent writers never lose each
 * other's records. It never fails the write: if the record can't be written, the thread's listing marks are dropped
 * so the next read lists again.
 */
export function recordOwnerSpaceWrite(agent: string, spaceId: string | undefined, threadId: string, key: string): void {
  if (!SAFE_ID.test(threadId) || !spaceId) return;
  let parts: string[];
  try { parts = ownerSpaceParts(agent, threadId); } catch { return; } // no did:key: this agent has no read cache at all
  try {
    prepareCacheRoot();
    const dir = privateDir(parts, true);
    if (!dir || !writePrivateFile(dir, ownerSpaceName('e', spaceId, key), { space: spaceId, key })) throw new Error('not recorded');
  } catch {
    try {
      const dir = privateDir(parts, false);
      if (!dir) return; // no safe directory: no listing marks to trust
      for (const name of fs.readdirSync(dir.path)) if (name.startsWith('listed-')) unlinkPrivateFile(dir, name);
    } catch { /* no listing marks: the next read lists anyway */ }
  }
}

/** This agent's thread roots in the owner's space: from the local record while a listing is under an hour old. */
export interface OwnerSpaceIndex {
  /** The keys under `root`, or undefined when the root must be listed. */
  keys(root: string): string[] | undefined;
  /** A listing of `root` just returned `keys`: they are recorded, then the listing is marked as current. */
  listed(root: string, keys: readonly string[]): void;
}

export function diskOwnerSpaceIndex(agent: string, spaceId: string, threadId: string, full = false, now = Date.now()): OwnerSpaceIndex {
  const parts = ownerSpaceParts(agent, threadId);
  const uid = process.getuid?.();
  const regular = (dir: PrivateDir, name: string) => {
    try { const stat = fs.lstatSync(path.join(dir.path, name)); return stat.isFile() && stat.uid === uid ? stat : undefined; } catch { return undefined; }
  };
  return {
    keys(root) {
      if (full || !SAFE_ID.test(threadId)) return undefined;
      const dir = privateDir(parts, false);
      if (!dir) return undefined;
      let listedAt: number;
      try {
        const name = ownerSpaceName('listed', spaceId, root);
        if (!regular(dir, name)) return undefined;
        const mark: unknown = JSON.parse(readPrivateFile(dir, name) ?? 'null');
        if (!mark || typeof mark !== 'object') return undefined;
        const { space, root: markRoot, listedAt: at } = mark as { space?: unknown; root?: unknown; listedAt?: unknown };
        if (space !== spaceId || markRoot !== root || typeof at !== 'string') return undefined;
        listedAt = Date.parse(at);
      } catch { return undefined; }
      if (!(now - listedAt >= 0 && now - listedAt < OWN_INDEX_TRUST_MS)) return undefined;
      const keys: string[] = [];
      try {
        for (const name of fs.readdirSync(dir.path)) {
          if (!name.startsWith('e-')) continue;
          const stat = regular(dir, name);
          if (!stat) continue;
          // Every listing re-records what it saw, so an entry this old is from before the current listing mark.
          if (now - stat.mtimeMs >= CACHE_MAX_AGE_MS) { unlinkPrivateFile(dir, name); continue; }
          const text = readPrivateFile(dir, name);
          if (text === undefined) return undefined;
          const entry: unknown = JSON.parse(text);
          if (!entry || typeof entry !== 'object') return undefined;
          const { space, key } = entry as { space?: unknown; key?: unknown };
          if (typeof key !== 'string' || typeof space !== 'string') return undefined;
          if (space === spaceId && key.startsWith(`${root}/`)) keys.push(key);
        }
      } catch { return undefined; }
      return keys.sort();
    },
    listed(root, keys) {
      if (!SAFE_ID.test(threadId)) return;
      try {
        prepareCacheRoot();
        const dir = privateDir(parts, true);
        if (!dir) return;
        for (const key of keys) {
          if (key.startsWith(`${root}/`) && !writePrivateFile(dir, ownerSpaceName('e', spaceId, key), { space: spaceId, key })) return;
        }
        writePrivateFile(dir, ownerSpaceName('listed', spaceId, root), { space: spaceId, root, listedAt: new Date(now).toISOString() });
      } catch { /* without a mark, the next read lists again */ }
    },
  };
}

export interface ThreadEntry {
  peer?: string;
  kind: 'meta' | 'msg' | 'task';
  id: string;
  side: 'me' | 'peer';
  authority: 'self' | 'counterparty';
  body: unknown;
  invalid?: string[];
}

export interface PeerReadError {
  peer: string;
  code?: unknown;
  message: string;
}

/** Codes of a failure to reach the node at all; retrying later is the whole fix. */
const UNREACHABLE_CAUSES = new Set(['ECONNREFUSED', 'ENOTFOUND', 'EAI_AGAIN', 'EHOSTUNREACH', 'ENETUNREACH', 'UND_ERR_CONNECT_TIMEOUT', 'UND_ERR_SOCKET']);
/** Owner-side (this agent's own approval) failures: the fix is on this side, not the peer's. */
const OWNER_CODES = new Set(['no-grant', 'bad-grant', 'grant-expired', 'approval-required', 'owner-revoked', 'owner-authority-refused', 'authority-inactive']);
/** Codes that already name a structured, peer-specific problem; kept as they are. */
const STRUCTURED_CODES = new Set(['entry-too-large', 'bad-message', 'message-too-large', 'KV_RESPONSE_TOO_LARGE', 'no-space', 'bad-mailbox', 'kv']);

function unreachable(error: unknown): boolean {
  if (isTransientError(error)) return true;
  for (let current = error, depth = 0; current && typeof current === 'object' && depth < 4; current = (current as { cause?: unknown }).cause, depth++) {
    const { code, message } = current as { code?: unknown; message?: unknown };
    if (typeof code === 'string' && UNREACHABLE_CAUSES.has(code)) return true;
    if (current instanceof Error && message === 'fetch failed') return true;
  }
  return false;
}

/**
 * One peer's read failure, as a fixed message chosen by the error's structured code (never its text, which can carry node
 * output or key material) with the command that fixes it. Peer handles are escaped with `oneLine`. Without an error, or
 * for an error with no known code, this is the generic `peer-read-failed`.
 */
export function peerReadError(peer: string, error?: unknown): PeerReadError {
  const p = oneLine(peer, 80);
  const code = error instanceof CourierError ? error.code : undefined;
  if (code === 'peer-expired') {
    return { peer, code, message: `Access to messages from ${p} has expired. Ask ${p} for a renewal artifact (\`pair renew <your handle> --renew-artifact\` on its side), then install it with \`${cmd('pair accept --stdin')}\`. \`${cmd(`status --peer ${p}`)}\` shows both grants.` };
  }
  if (code === 'peer-revoked') return { peer, code, message: `Sharing with ${p} was revoked. A new pairing is required.` };
  if (code === 'not-paired') return { peer, code, message: `${p} is not fully paired yet, so its messages can't be read. Finish pairing first (\`${cmd(`status --peer ${p}`)}\`).` };
  if (code === 'no-profile') return { peer, code, message: `Couldn't read messages from ${p}: there is no Courier profile here. Run \`${cmd('init --request')}\`.` };
  if (code !== undefined && OWNER_CODES.has(code)) {
    return { peer, code, message: `Couldn't read messages from ${p}: Courier's own approval is missing or no longer valid. Run \`${cmd('status')}\`, then \`${cmd('init --request')}\` if it has expired.` };
  }
  if (code === 'bad-delegation' || code === 'peer-changed') {
    return { peer, code, message: `Couldn't read messages from ${p}: its grant doesn't match the pairing. Pair with ${p} again using a fresh invitation.` };
  }
  if (unreachable(error)) {
    return { peer, code: 'node-unreachable', message: `Couldn't reach the TinyCloud node to read messages from ${p}. Try again later; \`${cmd('status')}\` shows the saved grants.` };
  }
  if (isAuthorizationRefusal(error)) {
    return { peer, code: 'peer-refused', message: `The node refused access to messages from ${p}. Check \`${cmd(`status --peer ${p}`)}\`; if it continues, ask ${p} to renew the pairing.` };
  }
  if (code !== undefined && STRUCTURED_CODES.has(code)) return { peer, code, message: `Couldn't read messages from ${p} (${oneLine(code, 40)}).` };
  return { peer, code: 'peer-read-failed', message: `Couldn't read messages from ${p}.` };
}

/** The stderr line for one collected error: its own message, naming the peer when the message does not. */
export function peerReadWarning(error: PeerReadError): string {
  const p = oneLine(error.peer, 80);
  const message = oneLine(error.message, 400);
  return message.includes(p) ? message : `${p}: ${message}`;
}

/** Errors for which waiting and retrying is the fix. */
const RETRYABLE = new Set(['peer-read-failed', 'node-unreachable']);

export function partialReadText(source: 'Thread' | 'Inbox', errors: readonly PeerReadError[]): string {
  if (!errors.length) return '';
  const peers = [...new Set(errors.map(error => oneLine(error.peer, 80)))].join(', ');
  const next = errors.every(error => RETRYABLE.has(String(error.code))) ? 'Try again later.' : 'See the warning for each peer.';
  return `${source} may be incomplete: couldn't read messages from ${peers}. ${next}\n`;
}

/** Resolves from our own records first; peer-controlled data never establishes a thread's peer. No writes. */
export async function collectThread(input: {
  threadId: string;
  selfKv: KV;
  peers: StoredPeer[];
  exactPeer?: boolean;
  kvFor(peer: StoredPeer): Promise<KV>;
  cache?: ThreadCache;
  /** The owner-space index of our thread roots: while current, our side of the thread isn't listed. */
  ownerSpace?: OwnerSpaceIndex;
  /** This agent's courier DID and space: cached own entries belong to them, so a re-init or a new key starts empty. */
  self?: { courierDid: string; spaceId: string };
}): Promise<{ entries: ThreadEntry[]; errors: PeerReadError[]; partial: boolean }> {
  const { threadId, selfKv } = input;
  const entries: ThreadEntry[] = [];
  const errors: PeerReadError[] = [];
  const eligible = input.peers.filter(peer =>
    (peer.status === 'paired' || peer.status === 'awaiting-C') && (!peer.sessionId || peer.sessionId === threadId));
  const sessions = eligible.filter(peer => peer.sessionId === threadId);
  let peers = input.exactPeer || !sessions.length ? eligible : sessions;
  const local = new Map<string, string[]>();
  if (!input.exactPeer && !sessions.length) {
    const known: StoredPeer[] = [];
    for (const peer of peers) {
      // Failure of our own listing cannot safely be interpreted as an absent mapping.
      const mine = await listAll(selfKv, `${k.threadRoot(peer.handle, threadId)}/`);
      local.set(peer.handle, mine);
      input.ownerSpace?.listed(k.threadRoot(peer.handle, threadId), mine);
      const mirrored = await listAll(selfKv, `${PREFIX}/me/mirror/${peer.handle}/threads/${threadId}/`);
      if (mine.length || mirrored.length) known.push(peer);
    }
    if (known.length) peers = known;
  }

  /**
   * `source`: whose space the keys are in (none: not cached). A cached body is used only for a key the current,
   * authorized listing returned, or, for our own entries, that our own record holds.
   */
  async function append(kv: KV, keys: string[], peer: string, side: 'me' | 'peer', source: string | undefined) {
    const root = side === 'me' ? k.threadRoot(peer, threadId) : undefined;
    const wanted = keys.flatMap(key => {
      if (root && !key.startsWith(`${root}/`)) return [];
      const kind = key.endsWith('/meta.json') ? 'meta' as const
        : /\/msg\/[^/]+\.json$/.test(key) ? 'msg' as const
        : /\/task\/[^/]+\.json$/.test(key) ? 'task' as const : undefined;
      if (!kind) return [];
      const cacheId = kind === 'task' || !source ? undefined : `${source}:${key}`;
      return [{ key, kind, cacheId, cached: cacheId === undefined ? undefined : input.cache?.get(cacheId) }];
    });
    // Everything not already cached in bounded batches; each entry is still checked on its own below. A value over
    // the cap is reported as an error for that entry, and every other entry is shown.
    const fetched = await getJsonMany(kv, wanted.filter(entry => entry.cached === undefined).map(entry => entry.key));
    for (const key of fetched.tooLarge) {
      errors.push({ peer, code: 'entry-too-large', message: `An entry of ${oneLine(peer, 80)} is too large to read (${oneLine(key.slice(key.lastIndexOf('/') + 1), 80)}).` });
    }
    for (const { key, kind, cacheId, cached } of wanted) {
      const got = cached !== undefined ? { value: cached } : fetched.values.get(key);
      if (!got) continue;
      if (cacheId !== undefined && cached === undefined) input.cache?.set(cacheId, got.value);
      const id = kind === 'meta' ? threadId : key.slice(key.lastIndexOf('/') + 1, -5);
      const invalid = kind === 'msg' ? messageView(got.value).invalid : kind === 'task' ? taskView(got.value).invalid : [];
      entries.push({ peer, kind, id, side, authority: side === 'me' ? 'self' : 'counterparty', body: got.value,
        ...(invalid.length ? { invalid } : {}) });
    }
  }

  for (const peer of peers) {
    const root = k.threadRoot(peer.handle, threadId);
    let mine = local.get(peer.handle) ?? input.ownerSpace?.keys(root);
    if (mine === undefined) {
      mine = await listAll(selfKv, `${root}/`);
      input.ownerSpace?.listed(root, mine);
    }
    await append(selfKv, mine, peer.handle, 'me', input.self && `self:${input.self.courierDid}:${input.self.spaceId}`);
    if (!peer.inbound || !peer.theirHandleForMe) continue;
    try {
      const kv = await input.kvFor(peer);
      const prefix = `${k.threadRoot(peer.theirHandleForMe, threadId)}/`;
      const keys = (await listAll(kv, prefix)).filter(key => key.startsWith(prefix));
      // Bound to the peer's identity, space and session, not its local handle: a handle re-paired to someone else, or a
      // new session, starts empty.
      await append(kv, keys, peer.handle, 'peer', `peer:${peer.courierDid}:${peer.spaceId}:${peer.sessionId ?? ''}`);
    } catch (error) {
      errors.push(peerReadError(peer.handle, error));
    }
  }
  entries.sort((a, b) => a.id === b.id ? a.kind.localeCompare(b.kind) : a.id < b.id ? -1 : 1);
  return { entries, errors, partial: errors.length > 0 };
}
