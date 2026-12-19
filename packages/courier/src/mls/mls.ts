// Real RFC 9420 MLS for Courier v2 rooms, backed by ts-mls 2.0.0.
// - Root of authority is the wallet account (`did:pkh:eip155:<chain>:<lowercase-addr>`).
// - Group IDs bind `(account, roomId)` so rotating/adding owner devices never forks rooms.
// - Every commit (member private commit or external public commit) carries SHA-256(canonicalJson(auth))
//   in MLS authenticatedData and is verified deterministically against wallet-rooted CapabilityProof chains.
// - RFC 9420 External Commits let authorized devices and invited guests join while nobody else is online.
import { ed25519 } from '@noble/curves/ed25519.js';
import { secp256k1 } from '@noble/curves/secp256k1.js';
import { keccak_256 } from '@noble/hashes/sha3.js';
import { base58, base64urlnopad } from '@scure/base';
import {
  clientStateDecoder,
  clientStateEncoder,
  contentTypes,
  createApplicationMessage,
  createCommit,
  createGroup as mlsCreateGroup,
  createGroupInfoWithExternalPubAndRatchetTree,
  decode,
  defaultCredentialTypes,
  defaultProposalTypes,
  encode,
  generateKeyPackageWithKey,
  getCiphersuiteImpl,
  joinGroupExternal,
  joinGroupWithExtensions,
  leafNodeSources,
  makeCustomExtension,
  makeKeyPackageRef,
  mlsMessageDecoder,
  mlsMessageEncoder,
  nodeTypes,
  privateKeyPackageDecoder,
  privateKeyPackageEncoder,
  processKeyPackage,
  processMessage,
  protocolVersions,
  senderTypes,
  wireformats,
  zeroOutUint8Array,
} from 'ts-mls';
import type {
  AuthenticationService,
  CiphersuiteImpl,
  ClientState,
  Credential,
  IncomingMessageCallback,
  KeyPackage,
  MlsContext,
  MlsMessage,
  PrivateKeyPackage,
  RatchetTree,
} from 'ts-mls';
import { canonicalJson } from '../canonical-json.js';
import {
  authDigest,
  normalizeAccountDid,
  verifyCapabilityProof,
  type CapabilityProof,
} from './capabilities.js';

export type Device = { id: string; secret: string; packages: string[] };
export type Group = { state: string; channel: string; members: string[]; epoch: number };

const SUITE = 'MLS_128_DHKEMX25519_AES128GCM_SHA256_Ed25519';
const ATTEST_EXT = 0xf0c1;
const MAX_PACKAGES = 256;
const MIN_REMAINING = 2 * 86400;
const MAX_LIFETIME = 40 * 86400;
const CLOCK_SKEW = 300;
const MAX_SEND_SKIP = 150;
const enc = new TextEncoder();
const dec = new TextDecoder('utf-8', { fatal: true });
const WIRE = {
  keyPackage: 'ckp1.',
  welcome: 'cwl1.',
  commit: 'ccm1.',
  packet: 'cpk1.',
  signature: 'csg1.',
  groupInfo: 'cgi1.',
} as const;
type WireKind = keyof typeof WIRE;

type StoredPackage = { ref: string; pub: string; priv: string };
type DeviceSecret = { v: 1; kind: 'device'; id: string; seed: string; packages: StoredPackage[] };
type GroupSecret = {
  v: 2;
  kind: 'group';
  account: string;
  me: string;
  channel: string;
  client: string;
  used: string[];
  usedInvites?: string[];
  revokedCids?: string[];
};

export interface VerifiedRecipient {
  kind: 'email' | 'did' | 'wallet';
  value: string;
}

export interface JoinVerifiedProof {
  kind: 'email' | 'wallet';
  identifier: string;
  credential?: unknown;
  message?: string;
  sig?: string;
}

export type EmailProofVerifier = (input: {
  record: unknown;
  email: string;
  holderDid: string;
  sessionDid: string;
  now: number;
}) => Promise<boolean>;

export type InvitePolicyMode = 'anyone' | 'person';

export interface InvitePolicyV3 {
  v: 3;
  inviteId: string;
  room: string;
  mode: InvitePolicyMode;
  account: string;
  spaceId: string;
  issuer: string;
  issuerProof: CapabilityProof;
  expiresAt: string;
  recipient?: string;
  recipientIdentifier?: VerifiedRecipient;
  role?: 'human' | 'agent';
  sig: string;
}

export interface CreateCommitAuth {
  v: 2;
  kind: 'create';
  account: string;
  room: string;
  creator: string;
  proof: CapabilityProof;
  at: number;
}

export interface MemberCommitAuth {
  v: 2;
  kind: 'member';
  account: string;
  room: string;
  committer: string;
  action: 'add' | 'remove' | 'update';
  ability?: 'room.admit' | 'agent.add' | 'room.remove';
  proof?: CapabilityProof;
  addedId?: string;
  addedKeyPackageRef?: string;
  removedId?: string;
  at: number;
}

export interface ExternalMemberCommitAuth {
  v: 2;
  kind: 'external-member';
  account: string;
  room: string;
  joiner: string;
  proof: CapabilityProof;
  resync?: boolean;
  at: number;
}

export interface ExternalInviteCommitAuth {
  v: 2;
  kind: 'external-invite';
  account: string;
  room: string;
  joiner: string;
  joinerSession?: string;
  policy: InvitePolicyV3;
  joinProof?: CapabilityProof;
  recipientProof?: JoinVerifiedProof;
  resync?: boolean;
  at: number;
}

export type CommitAuth =
  | CreateCommitAuth
  | MemberCommitAuth
  | ExternalMemberCommitAuth
  | ExternalInviteCommitAuth;

export interface AdvanceOptions {
  now?: number;
  revokedCids?: ReadonlySet<string>;
  verifyEmail?: EmailProofVerifier;
}

export class MlsFailure extends Error {
  constructor(message: string) {
    super(`mls: ${message}`);
    this.name = 'MlsFailure';
  }
}
function fail(message: string): never {
  throw new MlsFailure(message);
}

// ---------- encoding helpers ----------
const b64 = (b: Uint8Array) => base64urlnopad.encode(b);
const unb64 = (s: string) => {
  try {
    return base64urlnopad.decode(s);
  } catch {
    return fail('malformed base64');
  }
};
function eq(a: Uint8Array, b: Uint8Array) {
  if (a.length !== b.length) return false;
  let d = 0;
  for (let i = 0; i < a.length; i++) d |= a[i]! ^ b[i]!;
  return d === 0;
}
function concat(...parts: Uint8Array[]) {
  const out = new Uint8Array(parts.reduce((n, p) => n + p.length, 0));
  let o = 0;
  for (const p of parts) {
    out.set(p, o);
    o += p.length;
  }
  return out;
}
function u64(n: bigint) {
  const b = new Uint8Array(8);
  new DataView(b.buffer).setBigUint64(0, n);
  return b;
}
function lp(b: Uint8Array) {
  const l = new Uint8Array(4);
  new DataView(l.buffer).setUint32(0, b.length);
  return concat(l, b);
}
function wire(kind: WireKind, bytes: Uint8Array) {
  return WIRE[kind] + b64(bytes);
}
function unwire(kind: WireKind, s: unknown) {
  if (typeof s !== 'string' || !s.startsWith(WIRE[kind])) return fail(`expected ${kind}`);
  return unb64(s.slice(WIRE[kind].length));
}
function decodeMessage(kind: WireKind, s: unknown): MlsMessage {
  const m = decode(mlsMessageDecoder, unwire(kind, s));
  if (!m || m.version !== protocolVersions.mls10) return fail(`malformed ${kind}`);
  return m;
}
function parseDeviceJson(s: unknown): DeviceSecret {
  if (typeof s !== 'string') return fail('malformed device');
  let o: unknown;
  try {
    o = JSON.parse(s);
  } catch {
    return fail('malformed device');
  }
  if (!o || typeof o !== 'object' || (o as DeviceSecret).v !== 1 || (o as DeviceSecret).kind !== 'device') {
    return fail('malformed device');
  }
  return o as DeviceSecret;
}
async function digest(s: string) {
  return b64(new Uint8Array(await crypto.subtle.digest('SHA-256', enc.encode(s))));
}

// ---------- did:key ----------
const ED_PREFIX = new Uint8Array([0xed, 0x01]);
function didFromPublicKey(pub: Uint8Array) {
  if (pub.length !== 32) return fail('bad ed25519 key');
  return 'did:key:z' + base58.encode(concat(ED_PREFIX, pub));
}
export function publicKeyFromDid(did: unknown): Uint8Array | undefined {
  if (typeof did !== 'string' || !did.startsWith('did:key:z') || did.length > 80) return undefined;
  let raw: Uint8Array;
  try {
    raw = base58.decode(did.slice(9));
  } catch {
    return undefined;
  }
  if (raw.length !== 34 || raw[0] !== 0xed || raw[1] !== 0x01) return undefined;
  const pub = raw.slice(2);
  return didFromPublicKey(pub) === did ? pub : undefined;
}
function identityOf(c: Credential): string | undefined {
  if (c.credentialType !== defaultCredentialTypes.basic || !('identity' in c)) return undefined;
  try {
    return dec.decode(c.identity);
  } catch {
    return undefined;
  }
}

// ---------- recipient proof verification helpers ----------
const WALLET_DID = /^did:pkh:eip155:(\d{1,12}):(0x[0-9a-f]{40})$/;
const EMAIL_CANON = /^[^\s@]+@[^\s@]+\.[^\s@]+$/;

export function validVerifiedRecipient(r: unknown): r is VerifiedRecipient {
  if (!r || typeof r !== 'object' || Array.isArray(r)) return false;
  const rec = r as Partial<VerifiedRecipient>;
  if (typeof rec.value !== 'string' || !rec.value || rec.value.length > 256) return false;
  if (rec.kind === 'did') return !!publicKeyFromDid(rec.value);
  if (rec.kind === 'wallet') return WALLET_DID.test(rec.value);
  if (rec.kind === 'email') return rec.value === rec.value.trim().toLowerCase() && EMAIL_CANON.test(rec.value);
  return false;
}

export function walletProofMessage(args: {
  inviteId: string;
  room: string;
  guest: string;
  session: string;
  wallet: string;
}): string {
  return [
    'TinyCloud Courier Invite Wallet Proof v3',
    `inviteId:${args.inviteId}`,
    `room:${args.room}`,
    `guest:${args.guest}`,
    `session:${args.session}`,
    `wallet:${args.wallet.toLowerCase()}`,
  ].join('\n');
}

function normalizeRecoveryBit(v: number): 0 | 1 | undefined {
  if (v === 0 || v === 1) return v;
  if (v === 27) return 0;
  if (v === 28) return 1;
  if (v >= 35) return ((v - 35) % 2) as 0 | 1;
  return undefined;
}

export function verifyEip191Signature(expectedAddress: string, message: string, sigHex: string): boolean {
  if (!/^0x[0-9a-fA-F]{40}$/.test(expectedAddress) || !/^0x[0-9a-fA-F]{130}$/.test(sigHex)) return false;
  try {
    const sigBytes = new Uint8Array(65);
    for (let i = 0; i < 65; i++) sigBytes[i] = Number.parseInt(sigHex.slice(2 + i * 2, 4 + i * 2), 16);
    const recovery = normalizeRecoveryBit(sigBytes[64]!);
    if (recovery === undefined) return false;
    const recoveredSig = Uint8Array.from([recovery, ...sigBytes.subarray(0, 64)]);
    const raw = enc.encode(message);
    const prefix = enc.encode(`\x19Ethereum Signed Message:\n${raw.length}`);
    const prefixed = new Uint8Array(prefix.length + raw.length);
    prefixed.set(prefix, 0);
    prefixed.set(raw, prefix.length);
    const digestBytes = keccak_256(prefixed);
    const rec = secp256k1.recoverPublicKey(recoveredSig, digestBytes, { prehash: false });
    const uncomp = secp256k1.Point.fromBytes(rec).toBytes(false);
    const addrBytes = keccak_256(uncomp.subarray(1)).subarray(12);
    const recoveredAddr = '0x' + Array.from(addrBytes, (b) => b.toString(16).padStart(2, '0')).join('');
    return recoveredAddr === expectedAddress.toLowerCase();
  } catch {
    return false;
  }
}

// ---------- MLS context ----------
const authService: AuthenticationService = {
  batchSize: 64,
  async validateCredentialBatch(batches) {
    for (const batch of batches) {
      for (const item of batch) {
        const id = identityOf(item.credential);
        const pub = id === undefined ? undefined : publicKeyFromDid(id);
        if (!pub || !eq(pub, item.signaturePublicKey)) {
          return { kind: 'error', error: 'credential is not bound to its did:key' };
        }
        if (item.oldCredential && identityOf(item.oldCredential.credential) !== id) {
          return { kind: 'error', error: 'identity change' };
        }
      }
    }
    return { kind: 'ok' };
  },
};
let suite: Promise<CiphersuiteImpl> | undefined;
async function context(): Promise<MlsContext> {
  suite ??= getCiphersuiteImpl(SUITE);
  return { cipherSuite: await suite, authService };
}

/** v2 MLS group ID: binds `(accountDid, roomId)` so rotating owner devices never forks rooms. */
export async function groupIdFor(account: string, channel: string): Promise<Uint8Array> {
  return new Uint8Array(
    await crypto.subtle.digest(
      'SHA-256',
      enc.encode(JSON.stringify(['xyz.tinycloud.courier/mls/v2/group', normalizeAccountDid(account), channel])),
    ),
  );
}

// ---------- spent-state tracking ----------
const MAX_SPENT_STATES = 10000;
const MAX_TRACKED_GROUPS = 10000;
const spentStates = new Set<string>();
const spentPackages = new Set<string>();
const epochFloor = new Map<string, { epoch: bigint; hash: string }>();
const sendHigh = new Map<string, number>();
const committedEpochs = new Set<string>();

function epochKey(state: ClientState) {
  return `${b64(state.groupContext.groupId)}|${state.groupContext.epoch}`;
}
function floorKey(w: GroupSecret, state: ClientState) {
  return `${b64(state.groupContext.groupId)}|${w.me}`;
}
function requireUncommitted(state: ClientState) {
  if (committedEpochs.has(epochKey(state))) fail('stale group state: epoch already committed');
}
function markSpent(hash: string) {
  spentStates.add(hash);
  while (spentStates.size > MAX_SPENT_STATES) {
    const oldest = spentStates.values().next().value;
    if (oldest === undefined) break;
    spentStates.delete(oldest);
  }
}
function setFloor(key: string, epoch: bigint, hash: string) {
  epochFloor.delete(key);
  epochFloor.set(key, { epoch, hash });
  while (epochFloor.size > MAX_TRACKED_GROUPS) {
    const oldest = epochFloor.keys().next().value;
    if (oldest === undefined) break;
    epochFloor.delete(oldest);
  }
}
function requireCurrentEpoch(w: GroupSecret, state: ClientState, hash: string) {
  const floor = epochFloor.get(floorKey(w, state));
  if (!floor) return;
  if (state.groupContext.epoch < floor.epoch) fail('stale group state: superseded epoch');
  if (hash !== floor.hash) fail('stale group state: resync required');
}
function stateDigest(w: GroupSecret) {
  return digest(JSON.stringify([w.account, w.me, w.channel, w.client, w.used, w.usedInvites ?? []]));
}
function mergeRevoked(w: GroupSecret, extra?: ReadonlySet<string>): Set<string> {
  const merged = new Set<string>(w.revokedCids ?? []);
  if (extra) for (const c of extra) merged.add(c);
  return merged;
}

// ---------- device ----------
function deviceSecret(me: Device) {
  const s = parseDeviceJson(me?.secret);
  const seed = unb64(s.seed);
  if (seed.length !== 32) fail('malformed device');
  const pub = ed25519.getPublicKey(seed);
  if (didFromPublicKey(pub) !== s.id || me.id !== s.id) fail('device id does not match its key');
  return { s, seed, pub };
}
function credentialFor(id: string): Credential {
  return { credentialType: defaultCredentialTypes.basic, identity: enc.encode(id) };
}
async function freshPackage(id: string, seed: Uint8Array, pub: Uint8Array) {
  const ctx = await context();
  return generateKeyPackageWithKey({
    credential: credentialFor(id),
    signatureKeyPair: { signKey: seed.slice(), publicKey: pub },
    cipherSuite: ctx.cipherSuite,
  });
}

export async function deviceFromSeed(seedInput: Uint8Array, count: number): Promise<Device> {
  if (!(seedInput instanceof Uint8Array) || seedInput.length !== 32) fail('invalid device seed');
  if (!Number.isInteger(count) || count < 0 || count > MAX_PACKAGES) fail('invalid key package count');
  const ctx = await context();
  const seed = seedInput.slice();
  const pub = ed25519.getPublicKey(seed);
  const id = didFromPublicKey(pub);
  const stored: StoredPackage[] = [];
  for (let i = 0; i < count; i++) {
    const kp = await freshPackage(id, seed, pub);
    const ref = b64(await makeKeyPackageRef(kp.publicPackage, ctx.cipherSuite.hash));
    const pubWire = wire(
      'keyPackage',
      encode(mlsMessageEncoder, { wireformat: wireformats.mls_key_package, version: protocolVersions.mls10, keyPackage: kp.publicPackage }),
    );
    stored.push({ ref, pub: pubWire, priv: b64(encode(privateKeyPackageEncoder, kp.privatePackage)) });
  }
  const secret: DeviceSecret = { v: 1, kind: 'device', id, seed: b64(seed), packages: stored };
  return { id, secret: JSON.stringify(secret), packages: stored.map((p) => p.pub) };
}

export async function device(count: number): Promise<Device> {
  if (!Number.isInteger(count) || count < 0 || count > MAX_PACKAGES) fail('invalid key package count');
  return deviceFromSeed(ed25519.utils.randomSecretKey(), count);
}

// ---------- key package validity ----------
const nowSec = () => Math.floor(Date.now() / 1000);
function mlsVarint(n: number) {
  if (n < 64) return new Uint8Array([n]);
  if (n < 16384) return new Uint8Array([0x40 | (n >> 8), n & 0xff]);
  return new Uint8Array([0x80 | ((n >>> 24) & 0x3f), (n >>> 16) & 0xff, (n >>> 8) & 0xff, n & 0xff]);
}
function keyPackageSignatureOk(bytes: Uint8Array, pub: Uint8Array) {
  const n = bytes.length;
  if (n < 4 + 66 || bytes[n - 66] !== 0x40 || bytes[n - 65] !== 0x40) return false;
  const tbs = bytes.subarray(4, n - 66);
  const sig = bytes.subarray(n - 64);
  const label = enc.encode('MLS 1.0 KeyPackageTBS');
  try {
    return ed25519.verify(sig, concat(mlsVarint(label.length), label, mlsVarint(tbs.length), tbs), pub);
  } catch {
    return false;
  }
}
async function checkPackage(id: string, pkg: unknown, minRemaining: number): Promise<{ kp: KeyPackage; notAfter: number } | undefined> {
  try {
    const pub = publicKeyFromDid(id);
    if (!pub || typeof pkg !== 'string' || pkg.length > 16384) return undefined;
    const bytes = unwire('keyPackage', pkg);
    const m = decode(mlsMessageDecoder, bytes);
    if (!m || m.version !== protocolVersions.mls10 || m.wireformat !== wireformats.mls_key_package) return undefined;
    const kp = m.keyPackage;
    if (!eq(encode(mlsMessageEncoder, m), bytes)) return undefined;
    const ctx = await context();
    if (kp.cipherSuite !== ctx.cipherSuite.id || kp.version !== protocolVersions.mls10) return undefined;
    const leaf = kp.leafNode;
    if (identityOf(leaf.credential) !== id || !eq(leaf.signaturePublicKey, pub)) return undefined;
    if (leaf.leafNodeSource !== leafNodeSources.key_package || !('lifetime' in leaf)) return undefined;
    const nb = Number(leaf.lifetime.notBefore);
    const na = Number(leaf.lifetime.notAfter);
    const now = nowSec();
    if (!Number.isSafeInteger(nb) || !Number.isSafeInteger(na) || na < nb || na - nb > MAX_LIFETIME) return undefined;
    if (nb > now + CLOCK_SKEW || na < now + minRemaining) return undefined;
    if (eq(kp.initKey, leaf.hpkePublicKey)) return undefined;
    if (!keyPackageSignatureOk(bytes, pub)) return undefined;
    return { kp, notAfter: na };
  } catch {
    return undefined;
  }
}
export async function usablePackage(id: string, pkg: string): Promise<boolean> {
  return (await checkPackage(id, pkg, MIN_REMAINING)) !== undefined;
}

export async function replenish(me: Device, count: number): Promise<string[]> {
  if (!Number.isInteger(count) || count < 1 || count > MAX_PACKAGES) fail('invalid key package count');
  const { s, seed, pub } = deviceSecret(me);
  if (!Array.isArray(s.packages)) fail('malformed device');
  const kept: StoredPackage[] = [];
  for (const p of s.packages) {
    if (!p || typeof p.ref !== 'string' || typeof p.pub !== 'string' || typeof p.priv !== 'string') fail('malformed device');
    if (spentPackages.has(p.ref)) continue;
    if (await checkPackage(s.id, p.pub, MIN_REMAINING)) kept.push(p);
  }
  if (kept.length + count > MAX_PACKAGES) fail('too many key packages');
  const ctx = await context();
  const known = new Set(kept.map((p) => p.ref));
  const fresh: StoredPackage[] = [];
  for (let i = 0; i < count; i++) {
    const kp = await freshPackage(s.id, seed, pub);
    const ref = b64(await makeKeyPackageRef(kp.publicPackage, ctx.cipherSuite.hash));
    if (known.has(ref) || spentPackages.has(ref)) fail('key package collision');
    known.add(ref);
    const pubWire = wire(
      'keyPackage',
      encode(mlsMessageEncoder, { wireformat: wireformats.mls_key_package, version: protocolVersions.mls10, keyPackage: kp.publicPackage }),
    );
    if (!(await checkPackage(s.id, pubWire, MIN_REMAINING))) fail('generated key package failed validation');
    fresh.push({ ref, pub: pubWire, priv: b64(encode(privateKeyPackageEncoder, kp.privatePackage)) });
  }
  const next: DeviceSecret = { ...s, packages: [...kept, ...fresh] };
  me.secret = JSON.stringify(next);
  me.packages = next.packages.map((p) => p.pub);
  return fresh.map((p) => p.pub);
}

// ---------- group state ----------
type Loaded = { w: GroupSecret; state: ClientState; hash: string };
function parseGroupSecret(g: Group): GroupSecret {
  if (!g || typeof g.state !== 'string') fail('malformed group');
  let o: unknown;
  try {
    o = JSON.parse(g.state);
  } catch {
    return fail('malformed group');
  }
  if (o && typeof o === 'object' && (o as { v?: unknown }).v === 1) {
    fail('group state is from an older Courier version (v1); start a new workspace');
  }
  const w = o as Partial<GroupSecret>;
  if (!w || w.v !== 2 || w.kind !== 'group' || typeof w.account !== 'string' || typeof w.me !== 'string' || typeof w.client !== 'string' || !Array.isArray(w.used)) {
    fail('malformed group');
  }
  return w as GroupSecret;
}
async function decodeGroup(g: Group, w: GroupSecret): Promise<ClientState> {
  if (w.channel !== g.channel) fail('group channel mismatch');
  const state = decode(clientStateDecoder, unb64(w.client));
  if (!state) return fail('malformed group state');
  if (!eq(state.groupContext.groupId, await groupIdFor(w.account, w.channel))) fail('group binding mismatch');
  return state;
}
async function load(g: Group): Promise<Loaded> {
  const w = parseGroupSecret(g);
  const hash = await stateDigest(w);
  if (spentStates.has(hash)) fail('stale group state');
  const state = await decodeGroup(g, w);
  requireCurrentEpoch(w, state, hash);
  return { w, state, hash };
}
function leaves(tree: RatchetTree) {
  const out: { index: number; id: string; key: Uint8Array }[] = [];
  for (let n = 0; n < tree.length; n += 2) {
    const node = tree[n];
    if (!node || node.nodeType !== nodeTypes.leaf) continue;
    const id = identityOf(node.leaf.credential);
    const pub = id === undefined ? undefined : publicKeyFromDid(id);
    if (id === undefined || !pub || !eq(pub, node.leaf.signaturePublicKey)) fail('unauthenticated leaf in tree');
    out.push({ index: n / 2, id: id!, key: node.leaf.signaturePublicKey });
  }
  return out;
}
function leafOf(tree: RatchetTree, id: string) {
  return leaves(tree).find((l) => l.id === id);
}
async function save(w: GroupSecret, state: ClientState, spent?: string): Promise<Group> {
  const members = state.groupActiveState.kind === 'active' ? leaves(state.ratchetTree).map((l) => l.id) : [];
  const next: GroupSecret = { ...w, client: b64(encode(clientStateEncoder, state)) };
  const hash = await stateDigest(next);
  if (spent) markSpent(spent);
  setFloor(floorKey(w, state), state.groupContext.epoch, hash);
  return { state: JSON.stringify(next), channel: w.channel, members, epoch: Number(state.groupContext.epoch) };
}
function requireActive(state: ClientState) {
  if (state.groupActiveState.kind !== 'active') fail('not an active member of this group');
}
const wipe = (xs: Uint8Array[]) => xs.forEach(zeroOutUint8Array);
function validChannel(channel: unknown): channel is string {
  return typeof channel === 'string' && channel.length > 0 && channel.length <= 256;
}

function deviceLeafSeed(w: GroupSecret, state: ClientState) {
  const own = state.signaturePrivateKey;
  const seed = own.length === 32 ? own : fail('unsupported key encoding');
  if (didFromPublicKey(ed25519.getPublicKey(seed)) !== w.me) fail('device key mismatch');
  return seed;
}

function attestation(groupId: Uint8Array, epoch: bigint, ref: Uint8Array) {
  return concat(enc.encode('xyz.tinycloud.courier/mls/v2/welcome'), lp(groupId), u64(epoch), lp(ref));
}

async function encodeGroupInfoWire(state: ClientState): Promise<string> {
  const ctx = await context();
  const gi = await createGroupInfoWithExternalPubAndRatchetTree(state, [], ctx.cipherSuite);
  return wire(
    'groupInfo',
    encode(mlsMessageEncoder, { wireformat: wireformats.mls_group_info, version: protocolVersions.mls10, groupInfo: gi }),
  );
}

export async function exportGroupInfo(group: Group): Promise<string> {
  const w = parseGroupSecret(group);
  const state = await decodeGroup(group, w);
  requireActive(state);
  return encodeGroupInfoWire(state);
}

// ---------- invite policy v3 (wallet-rooted via invite.issue) ----------
export const inviteUseKey = (p: Pick<InvitePolicyV3, 'inviteId' | 'mode'>, guest: string) =>
  p.mode === 'person' ? p.inviteId : `${p.inviteId}\n${guest}`;

function invitePolicyBytesV3(p: Omit<InvitePolicyV3, 'sig'>) {
  return enc.encode(
    canonicalJson([
      'xyz.tinycloud.courier/mls/v3/invite-policy',
      p.v,
      p.inviteId,
      p.room,
      p.mode,
      p.account,
      p.spaceId,
      p.issuer,
      p.issuerProof,
      p.expiresAt,
      p.recipient ?? null,
      p.recipientIdentifier ?? null,
      ...(p.role !== undefined ? [p.role] : []),
    ]),
  );
}

export async function signInvitePolicyV3(
  issuerDevice: Device,
  issuerProof: CapabilityProof,
  fields: Omit<InvitePolicyV3, 'v' | 'issuer' | 'issuerProof' | 'sig'>,
  opts?: { now?: number; revokedCids?: ReadonlySet<string> },
): Promise<InvitePolicyV3> {
  const { s, seed } = deviceSecret(issuerDevice);
  const account = normalizeAccountDid(fields.account);
  if (!validChannel(fields.room)) fail('invalid room');
  if (fields.mode !== 'anyone' && fields.mode !== 'person') fail('invalid invite mode');
  if (fields.mode === 'person' && !fields.recipient && !fields.recipientIdentifier) fail('person invite needs a recipient');
  if (fields.mode === 'anyone' && (fields.recipient || fields.recipientIdentifier)) fail('anyone invite cannot name a recipient');
  if (!fields.inviteId || typeof fields.inviteId !== 'string' || fields.inviteId.length > 128) fail('invalid inviteId');
  const expMs = Date.parse(fields.expiresAt);
  if (!Number.isFinite(expMs)) fail('invalid invite expiry');
  if (fields.recipient !== undefined && !publicKeyFromDid(fields.recipient)) fail('invalid recipient id');
  if (fields.recipientIdentifier !== undefined && !validVerifiedRecipient(fields.recipientIdentifier)) fail('invalid recipient identifier');
  if (fields.role !== undefined && fields.role !== 'human' && fields.role !== 'agent') fail('invalid invite role');

  await verifyCapabilityProof(issuerProof, {
    account,
    spaceId: fields.spaceId,
    room: fields.room,
    ability: 'invite.issue',
    signerDid: s.id,
    atMs: opts?.now ?? Date.now(),
    revokedCids: opts?.revokedCids,
  });

  const body: Omit<InvitePolicyV3, 'sig'> = {
    v: 3,
    ...fields,
    account,
    issuer: s.id,
    issuerProof,
  };
  return { ...body, sig: wire('signature', ed25519.sign(invitePolicyBytesV3(body), seed)) };
}

export async function verifyInvitePolicyV3(
  accountRaw: string,
  raw: unknown,
  opts?: { atMs?: number; revokedCids?: ReadonlySet<string> },
): Promise<InvitePolicyV3 | undefined> {
  if (!raw || typeof raw !== 'object' || Array.isArray(raw)) return undefined;
  let account: string;
  try {
    account = normalizeAccountDid(accountRaw);
  } catch {
    return undefined;
  }
  const p = raw as Partial<InvitePolicyV3>;
  if (p.v !== 3 || typeof p.account !== 'string' || p.account.toLowerCase() !== account) return undefined;
  if (p.mode === 'person' ? !p.recipient && !p.recipientIdentifier : p.mode !== 'anyone' || p.recipient !== undefined || p.recipientIdentifier !== undefined) {
    return undefined;
  }
  if (!validChannel(p.room) || typeof p.inviteId !== 'string' || !p.inviteId || p.inviteId.length > 128) return undefined;
  if (typeof p.spaceId !== 'string' || !p.spaceId) return undefined;
  if (typeof p.expiresAt !== 'string' || !Number.isFinite(Date.parse(p.expiresAt))) return undefined;
  if (typeof p.issuer !== 'string' || !publicKeyFromDid(p.issuer)) return undefined;
  if (p.recipient !== undefined && !publicKeyFromDid(p.recipient)) return undefined;
  if (p.recipientIdentifier !== undefined && !validVerifiedRecipient(p.recipientIdentifier)) return undefined;
  if (p.role !== undefined && p.role !== 'human' && p.role !== 'agent') return undefined;
  if (!p.issuerProof || typeof p.sig !== 'string') return undefined;

  const pub = publicKeyFromDid(p.issuer)!;
  try {
    const sig = unwire('signature', p.sig);
    const { sig: _drop, ...rest } = p as InvitePolicyV3;
    if (sig.length !== 64 || !ed25519.verify(sig, invitePolicyBytesV3(rest), pub)) return undefined;
  } catch {
    return undefined;
  }
  try {
    await verifyCapabilityProof(p.issuerProof, {
      account,
      spaceId: p.spaceId,
      room: p.room,
      ability: 'invite.issue',
      signerDid: p.issuer,
      atMs: opts?.atMs ?? Date.now(),
      revokedCids: opts?.revokedCids,
    });
  } catch {
    return undefined;
  }
  return p as InvitePolicyV3;
}

async function verifyExternalInviteRecipient(
  auth: ExternalInviteCommitAuth,
  opts?: { verifyEmail?: EmailProofVerifier },
): Promise<boolean> {
  const { policy, joiner, joinerSession, recipientProof } = auth;
  if (policy.recipient && policy.recipient !== joiner) return false;
  const id = policy.recipientIdentifier;
  if (!id) return true;
  if (id.kind === 'did') return joiner === id.value;
  if (id.kind === 'wallet') {
    if (!recipientProof || recipientProof.kind !== 'wallet') return false;
    if (recipientProof.identifier.toLowerCase() !== id.value.toLowerCase()) return false;
    const expectedMsg = walletProofMessage({
      inviteId: policy.inviteId,
      room: policy.room,
      guest: joiner,
      session: joinerSession ?? joiner,
      wallet: id.value,
    });
    if (recipientProof.message !== expectedMsg || typeof recipientProof.sig !== 'string') return false;
    const addr = id.value.slice(id.value.lastIndexOf(':') + 1);
    return verifyEip191Signature(addr, expectedMsg, recipientProof.sig);
  }
  if (id.kind === 'email') {
    if (!recipientProof || recipientProof.kind !== 'email') return false;
    if (recipientProof.identifier.trim().toLowerCase() !== id.value.toLowerCase()) return false;
    const verifier = opts?.verifyEmail;
    if (!verifier) return false;
    return verifier({
      record: recipientProof.credential,
      email: id.value,
      holderDid: joiner,
      sessionDid: joinerSession ?? joiner,
      now: auth.at,
    }).catch(() => false);
  }
  return false;
}

// ---------- group creation & membership commits ----------
export async function createGroup(
  me: Device,
  accountRaw: string,
  channel: string,
  proof: CapabilityProof,
  opts?: { now?: number; revokedCids?: ReadonlySet<string> },
): Promise<{ group: Group; groupInfo: string; auth: CreateCommitAuth }> {
  if (!validChannel(channel)) fail('invalid channel');
  const account = normalizeAccountDid(accountRaw);
  const { s, seed, pub } = deviceSecret(me);
  const at = opts?.now ?? Date.now();
  await verifyCapabilityProof(proof, {
    account,
    ability: 'room.create',
    signerDid: s.id,
    atMs: at,
    revokedCids: opts?.revokedCids,
  });
  const ctx = await context();
  const kp = await freshPackage(s.id, seed, pub);
  const state = await mlsCreateGroup({
    context: ctx,
    groupId: await groupIdFor(account, channel),
    keyPackage: kp.publicPackage,
    privateKeyPackage: kp.privatePackage,
  });
  const auth: CreateCommitAuth = { v: 2, kind: 'create', account, room: channel, creator: s.id, proof, at };
  const groupInfo = await encodeGroupInfoWire(state);
  const group = await save({ v: 2, kind: 'group', account, me: s.id, channel, client: '', used: [] }, state);
  return { group, groupInfo, auth };
}

export async function add(
  group: Group,
  id: string,
  keyPackage: string,
  proof: CapabilityProof,
  opts?: { now?: number; ability?: 'room.admit' | 'agent.add'; revokedCids?: ReadonlySet<string> },
): Promise<{ group: Group; commit: string; welcome: string; groupInfo: string; auth: MemberCommitAuth }> {
  const { w, state, hash } = await load(group);
  requireActive(state);
  requireUncommitted(state);
  const ability = opts?.ability ?? 'room.admit';
  const at = opts?.now ?? Date.now();
  await verifyCapabilityProof(proof, {
    account: w.account,
    room: w.channel,
    ability,
    signerDid: w.me,
    atMs: at,
    revokedCids: mergeRevoked(w, opts?.revokedCids),
  });
  if (!publicKeyFromDid(id)) fail('invalid member id');
  if (leafOf(state.ratchetTree, id)) fail('already a member');
  const m = decodeMessage('keyPackage', keyPackage);
  if (m.wireformat !== wireformats.mls_key_package) return fail('expected key package');
  const kp: KeyPackage = m.keyPackage;
  if (identityOf(kp.leafNode.credential) !== id) fail('key package is not bound to this id');
  const ctx = await context();
  const ref = await makeKeyPackageRef(kp, ctx.cipherSuite.hash);
  const refB64 = b64(ref);
  if (w.used.includes(refB64)) fail('key package already used');
  const proposal = await processKeyPackage({ context: ctx, state, keyPackage: kp });
  const epoch = state.groupContext.epoch + 1n;
  const auth: MemberCommitAuth = {
    v: 2,
    kind: 'member',
    account: w.account,
    room: w.channel,
    committer: w.me,
    action: 'add',
    ability,
    proof,
    addedId: id,
    addedKeyPackageRef: refB64,
    at,
  };
  const sig = ed25519.sign(attestation(state.groupContext.groupId, epoch, ref), deviceLeafSeed(w, state));
  const r = await createCommit({
    context: ctx,
    state,
    extraProposals: [proposal],
    ratchetTreeExtension: true,
    groupInfoExtensions: [makeCustomExtension({ extensionType: ATTEST_EXT, extensionData: sig })],
    authenticatedData: await authDigest(auth),
  });
  if (!r.welcome) fail('no welcome produced');
  if (r.newState.groupContext.epoch !== epoch) fail('unexpected epoch');
  wipe(r.consumed);
  committedEpochs.add(epochKey(state));
  const groupInfo = await encodeGroupInfoWire(r.newState);
  const out = await save({ ...w, used: [...w.used, refB64] }, r.newState, hash);
  return {
    group: out,
    commit: wire('commit', encode(mlsMessageEncoder, r.commit)),
    welcome: wire('welcome', encode(mlsMessageEncoder, r.welcome!)),
    groupInfo,
    auth,
  };
}

export async function remove(
  group: Group,
  id: string,
  proof: CapabilityProof,
  opts?: { now?: number; revokedCids?: ReadonlySet<string> },
): Promise<{ group: Group; commit: string; groupInfo: string; auth: MemberCommitAuth }> {
  const { w, state, hash } = await load(group);
  requireActive(state);
  requireUncommitted(state);
  if (id === w.me) fail('member cannot remove itself');
  const at = opts?.now ?? Date.now();
  await verifyCapabilityProof(proof, {
    account: w.account,
    room: w.channel,
    ability: 'room.remove',
    signerDid: w.me,
    atMs: at,
    revokedCids: mergeRevoked(w, opts?.revokedCids),
  });
  const leaf = leafOf(state.ratchetTree, id) ?? fail('not a member');
  const ctx = await context();
  const auth: MemberCommitAuth = {
    v: 2,
    kind: 'member',
    account: w.account,
    room: w.channel,
    committer: w.me,
    action: 'remove',
    ability: 'room.remove',
    proof,
    removedId: id,
    at,
  };
  const r = await createCommit({
    context: ctx,
    state,
    extraProposals: [{ proposalType: defaultProposalTypes.remove, remove: { removed: leaf.index } } as never],
    authenticatedData: await authDigest(auth),
  });
  wipe(r.consumed);
  committedEpochs.add(epochKey(state));
  const groupInfo = await encodeGroupInfoWire(r.newState);
  return {
    group: await save(w, r.newState, hash),
    commit: wire('commit', encode(mlsMessageEncoder, r.commit)),
    groupInfo,
    auth,
  };
}

export async function update(
  group: Group,
  opts?: { now?: number },
): Promise<{ group: Group; commit: string; groupInfo: string; auth: MemberCommitAuth }> {
  const { w, state, hash } = await load(group);
  requireActive(state);
  requireUncommitted(state);
  const ctx = await context();
  const auth: MemberCommitAuth = {
    v: 2,
    kind: 'member',
    account: w.account,
    room: w.channel,
    committer: w.me,
    action: 'update',
    at: opts?.now ?? Date.now(),
  };
  const r = await createCommit({
    context: ctx,
    state,
    extraProposals: [],
    authenticatedData: await authDigest(auth),
  });
  wipe(r.consumed);
  committedEpochs.add(epochKey(state));
  const groupInfo = await encodeGroupInfoWire(r.newState);
  return {
    group: await save(w, r.newState, hash),
    commit: wire('commit', encode(mlsMessageEncoder, r.commit)),
    groupInfo,
    auth,
  };
}

/** RFC 9420 External Commit join: works with nobody else online using published GroupInfo. */
export async function joinExternal(
  me: Device,
  accountRaw: string,
  channel: string,
  groupInfoWire: string,
  auth: ExternalMemberCommitAuth | ExternalInviteCommitAuth,
  opts?: { resync?: boolean; revokedCids?: ReadonlySet<string>; verifyEmail?: EmailProofVerifier },
): Promise<{ group: Group; commit: string; groupInfo: string; auth: ExternalMemberCommitAuth | ExternalInviteCommitAuth }> {
  if (!validChannel(channel)) fail('invalid channel');
  const account = normalizeAccountDid(accountRaw);
  const { s, seed, pub } = deviceSecret(me);
  if (auth.v !== 2 || auth.account.toLowerCase() !== account || auth.room !== channel || auth.joiner !== s.id) {
    fail('external join auth mismatch');
  }
  const giMsg = decodeMessage('groupInfo', groupInfoWire);
  if (giMsg.wireformat !== wireformats.mls_group_info) return fail('expected group info');
  const gi = giMsg.groupInfo;
  if (!eq(gi.groupContext.groupId, await groupIdFor(account, channel))) fail('group info is for a different group');

  let usedInvites: string[] = [];
  if (auth.kind === 'external-member') {
    await verifyCapabilityProof(auth.proof, {
      account,
      room: channel,
      ability: 'room.admit',
      signerDid: s.id,
      atMs: auth.at,
      revokedCids: opts?.revokedCids,
    });
  } else if (auth.kind === 'external-invite') {
    const verifiedPolicy = await verifyInvitePolicyV3(account, auth.policy, {
      atMs: auth.at,
      revokedCids: opts?.revokedCids,
    });
    if (!verifiedPolicy || verifiedPolicy.room !== channel) fail('invalid invite policy');
    if (auth.at > Date.parse(verifiedPolicy.expiresAt) + CLOCK_SKEW * 1000) fail('invite expired');
    if (auth.joinProof) {
      await verifyCapabilityProof(auth.joinProof, {
        account,
        spaceId: verifiedPolicy.spaceId,
        room: channel,
        ability: 'room.join',
        signerDid: auth.joinerSession ?? auth.joiner,
        atMs: auth.at,
        revokedCids: opts?.revokedCids,
      });
    }
    if (!(await verifyExternalInviteRecipient({ ...auth, policy: verifiedPolicy }, { verifyEmail: opts?.verifyEmail }))) {
      fail('invite recipient verification failed');
    }
    usedInvites = [inviteUseKey(verifiedPolicy, s.id)];
  } else {
    fail('unsupported external join auth');
  }

  const ctx = await context();
  const kp = await freshPackage(s.id, seed, pub);
  const resync = Boolean(opts?.resync ?? auth.resync);
  const normalizedAuth = resync ? { ...auth, resync: true } : { ...auth };
  const aad = await authDigest(normalizedAuth);
  const { commit, newState } = await joinGroupExternal({
    context: ctx,
    groupInfo: gi,
    keyPackage: kp.publicPackage,
    privateKeys: kp.privatePackage,
    resync,
    authenticatedData: aad,
  });
  const nextGroupInfo = await encodeGroupInfoWire(newState);
  const group = await save(
    {
      v: 2,
      kind: 'group',
      account,
      me: s.id,
      channel,
      client: '',
      used: [],
      ...(usedInvites.length ? { usedInvites } : {}),
    },
    newState,
  );
  return {
    group,
    commit: wire('commit', encode(mlsMessageEncoder, commit)),
    groupInfo: nextGroupInfo,
    auth: normalizedAuth,
  };
}

/** Fallback Welcome join (no leaf-0 owner pin; verifies committer's wallet-rooted capability). */
export async function join(
  me: Device,
  accountRaw: string,
  channel: string,
  welcome: string,
  auth: MemberCommitAuth,
  opts?: { now?: number; revokedCids?: ReadonlySet<string> },
): Promise<Group> {
  if (!validChannel(channel)) fail('invalid channel');
  const account = normalizeAccountDid(accountRaw);
  const { s } = deviceSecret(me);
  if (auth.v !== 2 || auth.kind !== 'member' || auth.action !== 'add' || !auth.proof) {
    fail('welcome requires a valid member add auth proof');
  }
  if (auth.account.toLowerCase() !== account || auth.room !== channel) fail('welcome auth mismatch');
  const ability = auth.ability ?? 'room.admit';
  if (ability !== 'room.admit' && ability !== 'agent.add') fail('welcome requires room.admit or agent.add');
  await verifyCapabilityProof(auth.proof, {
    account,
    room: channel,
    ability,
    signerDid: auth.committer,
    atMs: auth.at,
    revokedCids: opts?.revokedCids,
  });
  const m = decodeMessage('welcome', welcome);
  if (m.wireformat !== wireformats.mls_welcome) return fail('expected welcome');
  const ctx = await context();
  if (m.welcome.cipherSuite !== ctx.cipherSuite.id) fail('unexpected ciphersuite');
  const targets = m.welcome.secrets.map((x) => b64(x.newMember));
  const pkg = s.packages.find((p) => targets.includes(p.ref)) ?? fail('welcome is not for any unused key package of this device');
  if (spentPackages.has(pkg.ref)) fail('key package already used');
  const pm = decodeMessage('keyPackage', pkg.pub);
  if (pm.wireformat !== wireformats.mls_key_package) return fail('malformed device package');
  const priv: PrivateKeyPackage | undefined = decode(privateKeyPackageDecoder, unb64(pkg.priv));
  if (!priv) return fail('malformed device package');
  const { state, groupInfoExtensions } = await joinGroupWithExtensions({
    context: ctx,
    welcome: m.welcome,
    keyPackage: pm.keyPackage,
    privateKeys: priv,
  });
  if (!eq(state.groupContext.groupId, await groupIdFor(account, channel))) fail('welcome is for a different group');
  const tree = leaves(state.ratchetTree);
  const committerLeaf = tree.find((l) => l.id === auth.committer);
  if (!committerLeaf) fail('welcome committer is not an active member');
  if (!tree.some((l) => l.id === s.id)) fail('device is not in the welcomed group');
  const ext = groupInfoExtensions.find((e) => e.extensionType === ATTEST_EXT);
  if (!ext) fail('welcome is missing committer attestation');
  const ok = ed25519.verify(
    ext.extensionData as Uint8Array,
    attestation(state.groupContext.groupId, state.groupContext.epoch, unb64(pkg.ref)),
    committerLeaf.key,
  );
  if (!ok) fail('welcome attestation signature invalid');
  spentPackages.add(pkg.ref);
  const rest: DeviceSecret = { ...s, packages: s.packages.filter((p) => p.ref !== pkg.ref) };
  me.secret = JSON.stringify(rest);
  me.packages = rest.packages.map((p) => p.pub);
  return save({ v: 2, kind: 'group', account, me: s.id, channel, client: '', used: [pkg.ref] }, state);
}

// ---------- commit verification & state advance ----------
async function verifyAndProcessCommit(
  w: GroupSecret,
  state: ClientState,
  commitWire: string,
  auth: CommitAuth,
  opts?: AdvanceOptions,
): Promise<{ nextState: ClientState; used: string[]; usedInvites: string[] }> {
  if (!auth || auth.v !== 2 || auth.account.toLowerCase() !== w.account.toLowerCase() || auth.room !== w.channel) {
    fail('commit auth mismatch');
  }
  if (!Number.isSafeInteger(auth.at) || auth.at <= 0) fail('commit auth missing timestamp');
  const revoked = mergeRevoked(w, opts?.revokedCids);
  const expectedAad = await authDigest(auth);
  const ctx = await context();
  const m = decodeMessage('commit', commitWire);

  if (m.wireformat === wireformats.mls_private_message) {
    if (auth.kind !== 'member') fail('private commit requires member auth');
    const pm = m.privateMessage;
    if (!eq(pm.groupId, state.groupContext.groupId)) fail('commit is for a different group');
    if (pm.contentType !== contentTypes.commit) fail('expected commit content');
    if (pm.epoch !== state.groupContext.epoch) fail(pm.epoch < state.groupContext.epoch ? 'stale commit' : 'commit from a future epoch');
    const committerLeaf = leafOf(state.ratchetTree, auth.committer) ?? fail('committer is not an active member');
    if (committerLeaf.id === w.me) fail('member applies its own commits locally');

    let addedKp: KeyPackage | undefined;
    let addedId: string | undefined;
    let removedId: string | undefined;
    let rejectReason: string | undefined;
    const callback: IncomingMessageCallback = (incoming) => {
      if (incoming.kind !== 'commit' || incoming.senderLeafIndex !== committerLeaf.index) {
        rejectReason = 'unexpected commit sender';
        return 'reject';
      }
      if (auth.action === 'update') {
        if (incoming.proposals.length === 0) return 'accept';
        for (const p of incoming.proposals) {
          if (p.senderLeafIndex !== committerLeaf.index || p.proposal.proposalType !== defaultProposalTypes.update) {
            rejectReason = 'update commit carries unauthorized proposal';
            return 'reject';
          }
        }
        return 'accept';
      }
      if (incoming.proposals.length !== 1) {
        rejectReason = 'expected single proposal';
        return 'reject';
      }
      const p = incoming.proposals[0]!;
      if (p.senderLeafIndex !== committerLeaf.index) {
        rejectReason = 'proposal sender mismatch';
        return 'reject';
      }
      if (auth.action === 'add') {
        if (p.proposal.proposalType !== defaultProposalTypes.add) {
          rejectReason = 'expected add proposal';
          return 'reject';
        }
        const kp = (p.proposal as { add: { keyPackage: KeyPackage } }).add.keyPackage;
        addedKp = kp;
        addedId = identityOf(kp.leafNode.credential);
        if (!addedId || (auth.addedId && addedId !== auth.addedId)) {
          rejectReason = 'added identity mismatch';
          return 'reject';
        }
        return 'accept';
      }
      if (auth.action === 'remove') {
        if (p.proposal.proposalType !== defaultProposalTypes.remove) {
          rejectReason = 'expected remove proposal';
          return 'reject';
        }
        const targetIdx = (p.proposal as { remove: { removed: number } }).remove.removed;
        const targetLeaf = leaves(state.ratchetTree).find((l) => l.index === targetIdx);
        removedId = targetLeaf?.id;
        if (!removedId || (auth.removedId && removedId !== auth.removedId)) {
          rejectReason = 'removed identity mismatch';
          return 'reject';
        }
        return 'accept';
      }
      rejectReason = 'unknown commit action';
      return 'reject';
    };

    if (auth.action === 'add') {
      const ability = auth.ability ?? 'room.admit';
      if (ability !== 'room.admit' && ability !== 'agent.add') fail('add commit requires room.admit or agent.add');
      if (!auth.proof) fail('add commit requires capability proof');
      await verifyCapabilityProof(auth.proof, {
        account: w.account,
        room: w.channel,
        ability,
        signerDid: auth.committer,
        atMs: auth.at,
        revokedCids: revoked,
      });
    } else if (auth.action === 'remove') {
      if (!auth.proof) fail('remove commit requires capability proof');
      await verifyCapabilityProof(auth.proof, {
        account: w.account,
        room: w.channel,
        ability: 'room.remove',
        signerDid: auth.committer,
        atMs: auth.at,
        revokedCids: revoked,
      });
    }

    const r = await processMessage({ context: ctx, state, message: m, callback });
    if (r.kind !== 'newState' || r.actionTaken !== 'accept') {
      fail(rejectReason ?? 'unexpected commit rejected');
    }
    if (!eq(r.aad, expectedAad)) fail('commit authenticatedData does not match auth proof');
    if (r.senderLeafIndex !== committerLeaf.index) fail('commit sender mismatch');
    const removed = r.newState.groupActiveState.kind === 'removedFromGroup';
    if (!removed && r.newState.groupContext.epoch !== state.groupContext.epoch + 1n) fail('unexpected epoch');
    wipe(r.consumed);

    const nextUsed = [...w.used];
    if (addedKp) {
      const refB64 = b64(await makeKeyPackageRef(addedKp, ctx.cipherSuite.hash));
      if (auth.addedKeyPackageRef && auth.addedKeyPackageRef !== refB64) fail('key package ref mismatch');
      if (w.used.includes(refB64)) fail('key package already used');
      nextUsed.push(refB64);
    }
    return { nextState: r.newState, used: nextUsed, usedInvites: [...(w.usedInvites ?? [])] };
  }

  if (m.wireformat === wireformats.mls_public_message) {
    if (auth.kind !== 'external-member' && auth.kind !== 'external-invite') {
      fail('public commit requires external join auth');
    }
    const pubMsg = m.publicMessage;
    if (!eq(pubMsg.content.groupId, state.groupContext.groupId)) fail('external commit is for a different group');
    if (pubMsg.content.contentType !== contentTypes.commit) return fail('expected external commit content');
    if (pubMsg.content.epoch !== state.groupContext.epoch) {
      fail(pubMsg.content.epoch < state.groupContext.epoch ? 'stale external commit' : 'external commit from future epoch');
    }
    if (pubMsg.content.sender.senderType !== senderTypes.new_member_commit) {
      fail('public commit must use new_member_commit sender');
    }
    const joinerLeafNode = pubMsg.content.commit.path?.leafNode;
    if (!joinerLeafNode) fail('external commit missing update path leaf');
    const joinerDid = identityOf(joinerLeafNode.credential);
    if (!joinerDid || joinerDid !== auth.joiner) fail('external commit joiner identity mismatch');
    if (joinerDid === w.me && !auth.resync) fail('device already in group');

    let nextUsedInvites = [...(w.usedInvites ?? [])];
    if (auth.kind === 'external-member') {
      await verifyCapabilityProof(auth.proof, {
        account: w.account,
        room: w.channel,
        ability: 'room.admit',
        signerDid: auth.joiner,
        atMs: auth.at,
        revokedCids: revoked,
      });
    } else {
      const policy = await verifyInvitePolicyV3(w.account, auth.policy, { atMs: auth.at, revokedCids: revoked });
      if (!policy || policy.room !== w.channel) fail('external invite policy invalid');
      if (auth.at > Date.parse(policy.expiresAt) + CLOCK_SKEW * 1000) fail('external invite expired');
      const useKey = inviteUseKey(policy, auth.joiner);
      if (nextUsedInvites.includes(useKey)) fail('invite already used');
      if (auth.joinProof) {
        await verifyCapabilityProof(auth.joinProof, {
          account: w.account,
          spaceId: policy.spaceId,
          room: w.channel,
          ability: 'room.join',
          signerDid: auth.joinerSession ?? auth.joiner,
          atMs: auth.at,
          revokedCids: revoked,
        });
      }
      if (!(await verifyExternalInviteRecipient({ ...auth, policy }, { verifyEmail: opts?.verifyEmail }))) {
        fail('external invite recipient proof invalid');
      }
      nextUsedInvites = [...nextUsedInvites, useKey];
    }

    let rejectReason: string | undefined;
    const callback: IncomingMessageCallback = (incoming) => {
      if (incoming.kind !== 'commit' || incoming.senderLeafIndex !== undefined) {
        rejectReason = 'external commit must be from new_member_commit';
        return 'reject';
      }
      let externalInits = 0;
      let removes = 0;
      for (const p of incoming.proposals) {
        const pt = p.proposal.proposalType;
        if (pt === defaultProposalTypes.external_init) {
          externalInits++;
        } else if (pt === defaultProposalTypes.remove) {
          if (!auth.resync || removes > 0) {
            rejectReason = 'external commit contains unauthorized remove';
            return 'reject';
          }
          const idx = (p.proposal as { remove: { removed: number } }).remove.removed;
          const prior = leaves(state.ratchetTree).find((l) => l.index === idx);
          if (!prior || prior.id !== auth.joiner) {
            rejectReason = 'external commit resync remove must target the joining device itself';
            return 'reject';
          }
          removes++;
        } else {
          rejectReason = 'external commit contains forbidden proposal type';
          return 'reject';
        }
      }
      if (externalInits !== 1) {
        rejectReason = 'external commit must include exactly one external_init proposal';
        return 'reject';
      }
      return 'accept';
    };

    const r = await processMessage({ context: ctx, state, message: m, callback });
    if (r.kind !== 'newState' || r.actionTaken !== 'accept') {
      fail(rejectReason ?? 'unexpected external commit rejected');
    }
    if (!eq(r.aad, expectedAad)) fail('external commit authenticatedData does not match auth proof');
    if (r.newState.groupContext.epoch !== state.groupContext.epoch + 1n) fail('unexpected epoch');
    wipe(r.consumed);
    return { nextState: r.newState, used: [...w.used], usedInvites: nextUsedInvites };
  }

  return fail('expected commit message');
}

export async function advance(group: Group, commit: string, auth: CommitAuth, opts?: AdvanceOptions): Promise<Group> {
  const { w, state, hash } = await load(group);
  requireActive(state);
  const { nextState, used, usedInvites } = await verifyAndProcessCommit(w, state, commit, auth, opts);
  return save({ ...w, used, usedInvites }, nextState, hash);
}

/** Deterministic dry-run validator that never spends the input `Group` (used for commit-slot scanning). */
export async function isValidCommit(group: Group, commit: string, auth: CommitAuth, opts?: AdvanceOptions): Promise<boolean> {
  try {
    const w = parseGroupSecret(group);
    const state = await decodeGroup(group, w);
    if (state.groupActiveState.kind !== 'active') return false;
    await verifyAndProcessCommit(w, state, commit, auth, opts);
    return true;
  } catch {
    return false;
  }
}

// ---------- application messaging (with optional room.post "post as individual") ----------
export async function seal(
  group: Group,
  body: string,
  opts?: { postProof?: CapabilityProof; now?: number; revokedCids?: ReadonlySet<string> },
): Promise<{ group: Group; packet: string }> {
  if (typeof body !== 'string') fail('body must be a string');
  const { w, state: loaded, hash } = await load(group);
  let state = loaded;
  requireActive(state);
  let payload = body;
  if (opts?.postProof) {
    await verifyCapabilityProof(opts.postProof, {
      account: w.account,
      room: w.channel,
      ability: 'room.post',
      signerDid: w.me,
      atMs: opts.now ?? Date.now(),
      revokedCids: mergeRevoked(w, opts.revokedCids),
    });
    payload = JSON.stringify({ __courierPost: 2, body, postProof: opts.postProof });
  }
  const ctx = await context();
  const key = sendKey(state);
  const high = sendHigh.get(key);
  if (high !== undefined) {
    const gap = high - sendGeneration(state);
    if (gap > MAX_SEND_SKIP) fail('restored group state is too far behind; resync');
    for (let i = 0; i < gap; i++) {
      const d = await createApplicationMessage({ context: ctx, state, message: new Uint8Array(0) });
      wipe(d.consumed);
      state = d.newState;
    }
    if (sendGeneration(state) < high) fail('cannot advance send ratchet');
  }
  const r = await createApplicationMessage({ context: ctx, state, message: enc.encode(payload) });
  wipe(r.consumed);
  sendHigh.set(key, Math.max(high ?? 0, sendGeneration(r.newState)));
  return { group: await save(w, r.newState, hash), packet: wire('packet', encode(mlsMessageEncoder, r.message)) };
}

function ownLeafIndex(state: ClientState) {
  return state.privatePath.leafIndex;
}
function sendGeneration(state: ClientState) {
  return state.secretTree.leafNodes[ownLeafIndex(state) * 2]?.application.generation ?? 0;
}
function sendKey(state: ClientState) {
  return `${b64(state.groupContext.groupId)}|${state.groupContext.epoch}|${ownLeafIndex(state)}`;
}
const rejectAllHandshakes: IncomingMessageCallback = () => 'reject';

export async function open(
  group: Group,
  packet: string,
  opts?: { now?: number; revokedCids?: ReadonlySet<string> },
): Promise<{ group: Group; sender: string; body: string; asAccount?: string }> {
  const { w, state, hash } = await load(group);
  requireActive(state);
  const m = decodeMessage('packet', packet);
  if (m.wireformat !== wireformats.mls_private_message) return fail('expected encrypted application packet');
  const pm = m.privateMessage;
  if (!eq(pm.groupId, state.groupContext.groupId)) fail('packet is for a different group');
  if (pm.contentType !== contentTypes.application) fail('expected application content');
  if (pm.epoch !== state.groupContext.epoch) fail('packet outside current epoch');
  const tree = state.ratchetTree;
  const r = await processMessage({ context: await context(), state, message: m, callback: rejectAllHandshakes });
  if (r.kind !== 'applicationMessage') return fail('expected application message');
  wipe(r.consumed);
  const node = tree![r.senderLeafIndex * 2];
  if (!node || node.nodeType !== nodeTypes.leaf) return fail('unknown sender');
  const sender = identityOf(node.leaf.credential);
  const key = sender === undefined ? undefined : publicKeyFromDid(sender);
  if (!sender || !key || !eq(key, node.leaf.signaturePublicKey)) return fail('unauthenticated sender');
  let rawBody: string;
  try {
    rawBody = dec.decode(r.message);
  } catch {
    return fail('body is not utf-8');
  }
  let body = rawBody;
  let asAccount: string | undefined;
  if (rawBody.startsWith('{"__courierPost":2,')) {
    let parsed: { __courierPost?: unknown; body?: unknown; postProof?: unknown };
    try {
      parsed = JSON.parse(rawBody) as typeof parsed;
    } catch {
      return fail('malformed post envelope');
    }
    if (parsed.__courierPost !== 2 || typeof parsed.body !== 'string' || !parsed.postProof) {
      return fail('malformed post envelope');
    }
    await verifyCapabilityProof(parsed.postProof, {
      account: w.account,
      room: w.channel,
      ability: 'room.post',
      signerDid: sender,
      atMs: opts?.now ?? Date.now(),
      revokedCids: mergeRevoked(w, opts?.revokedCids),
    });
    body = parsed.body;
    asAccount = w.account;
  }
  return { group: await save(w, r.newState, hash), sender, body, ...(asAccount ? { asAccount } : {}) };
}

// ---------- detached signatures ----------
const SIGN_LABEL = enc.encode('xyz.tinycloud.courier/sign/v1\n');
export async function sign(me: Device, body: string): Promise<string> {
  if (typeof body !== 'string') fail('body must be a string');
  const { seed } = deviceSecret(me);
  return wire('signature', ed25519.sign(concat(SIGN_LABEL, enc.encode(body)), seed));
}
export async function verify(id: string, body: string, signature: string): Promise<boolean> {
  try {
    const pub = publicKeyFromDid(id);
    if (!pub || typeof body !== 'string') return false;
    const sig = unwire('signature', signature);
    return sig.length === 64 && ed25519.verify(sig, concat(SIGN_LABEL, enc.encode(body)), pub);
  } catch {
    return false;
  }
}

export async function restoreUnpublished(group: Group) {
  let w: GroupSecret;
  try {
    w = parseGroupSecret(group);
  } catch {
    return;
  }
  const hash = await stateDigest(w);
  if (!spentStates.delete(hash)) return;
  const state = await decodeGroup(group, w);
  committedEpochs.delete(epochKey(state));
  setFloor(floorKey(w, state), state.groupContext.epoch, hash);
}
export function restoreUnpublishedDevice(before: Device, after: Device) {
  if (before.id !== after.id) fail('device mismatch');
  const { s } = deviceSecret(before);
  const keep = new Set(deviceSecret(after).s.packages.map((p) => p.ref));
  for (const p of s.packages) if (!keep.has(p.ref)) spentPackages.delete(p.ref);
}
