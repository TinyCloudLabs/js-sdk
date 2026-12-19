// Wallet-rooted Courier v2 capabilities (browser-safe, zero Node built-ins).
// The Ethereum wallet (`did:pkh:eip155:<chain>:<lowercase-address>`) is the sole root of authority.
// Owner powers are scoped, time-limited ReCap/UCAN capabilities under service `tinycloud.courier`.
import { ed25519 } from '@noble/curves/ed25519.js';
import { blake3 } from '@noble/hashes/blake3.js';
import { base32nopad, base58, base64urlnopad } from '@scure/base';
import {
  encodeDagCbor,
  parseSignedCompactUcanAttenuation,
  parseSignedSiweCacao,
  SiweMessage,
  TERMINAL_DELEGATION_FACT,
} from '@tinycloud/sdk-core';
import { canonicalJson } from '../canonical-json.js';
import { sameSpace } from './space.js';

export const COURIER_SERVICE = 'tinycloud.courier' as const;
export const COURIER_SHORT_SERVICE = 'courier' as const;

export const COURIER_ABILITIES = [
  'room.create',
  'room.admit',
  'room.remove',
  'invite.issue',
  'agent.add',
  'room.post',
  'room.join',
] as const;

export type CourierAbility = (typeof COURIER_ABILITIES)[number];
export type ManagerAbility = Exclude<CourierAbility, 'room.join'>;

export const MANAGER_ABILITIES: readonly ManagerAbility[] = Object.freeze([
  'room.create',
  'room.admit',
  'room.remove',
  'invite.issue',
  'agent.add',
  'room.post',
]);

export const MAX_ROOT_LIFETIME_MS = 90 * 86_400_000;
export const MAX_DELEGATION_HOPS = 4;
export const CAPABILITY_CLOCK_SKEW_MS = 300_000;

const ACCOUNT_RE = /^did:pkh:eip155:([1-9]\d{0,11}):(0x[0-9a-f]{40})$/;
const ACCOUNT_ANY_CASE_RE = /^did:pkh:eip155:([1-9]\d{0,11}):(0x[0-9a-fA-F]{40})$/;
const DEVICE_RE = /^did:key:z6Mk[1-9A-HJ-NP-Za-km-z]{44}$/;
const ROOM_ID_RE = /^[A-Za-z0-9_-]{1,128}$/;
const ABILITY_SET: ReadonlySet<string> = new Set(COURIER_ABILITIES);
const enc = new TextEncoder();
const dec = new TextDecoder('utf-8', { fatal: true });

export class CapabilityError extends Error {
  constructor(
    readonly code:
      | 'invalid-account'
      | 'invalid-proof'
      | 'expired'
      | 'revoked'
      | 'unauthorized'
      | 'terminal'
      | 'hop-limit'
      | 'audience-mismatch',
    message: string,
  ) {
    super(`capability: ${message}`);
    this.name = 'CapabilityError';
  }
}

function fail(code: CapabilityError['code'], message: string): never {
  throw new CapabilityError(code, message);
}

export interface CapabilityProof {
  v: 2;
  /** Lowercase `did:pkh:eip155:<chain>:<address>`. */
  account: string;
  /** `tinycloud:pkh:eip155:<chain>:<address>:agents`. */
  spaceId: string;
  /** Base64url DAG-CBOR SIWE CACAO Authorization header value. */
  rootCacao: string;
  /** Exact-bytes CIDv1 (raw/blake3) of `rootCacao`. */
  rootCid: string;
  /** 0..4 compact Ed25519 UCAN JWTs attenuating root -> terminal signer. */
  chain: string[];
  /** Ed25519 `did:key` of the terminal holder / MLS signer. */
  terminalDid: string;
}

export interface VerifyCapabilityRequest {
  account: string;
  spaceId?: string;
  /** Room ID for room-scoped checks. Omit (or pass undefined) for `room.create`. */
  room?: string;
  ability: CourierAbility;
  signerDid: string;
  atMs: number;
  revokedCids?: ReadonlySet<string>;
}

export interface VerifiedCapability {
  ok: true;
  account: string;
  spaceId: string;
  /** Every CID along the chain (`[rootCid, ...hopCids]`). */
  cids: string[];
  expiresAt: number;
  grants: Map<string, Set<CourierAbility>>;
}

export function normalizeAccountDid(account: string): string {
  if (typeof account !== 'string') fail('invalid-account', 'account must be a string');
  const m = ACCOUNT_ANY_CASE_RE.exec(account.trim());
  if (!m) fail('invalid-account', 'account must be a did:pkh:eip155 DID');
  const normalized = `did:pkh:eip155:${m[1]}:${m[2].toLowerCase()}`;
  if (!ACCOUNT_RE.test(normalized)) fail('invalid-account', 'account is malformed');
  return normalized;
}

export function agentsSpaceForAccount(account: string): string {
  const m = ACCOUNT_RE.exec(normalizeAccountDid(account))!;
  return `tinycloud:pkh:eip155:${m[1]}:${m[2]}:agents`;
}

export function principalDid(did: string): string {
  return typeof did === 'string' ? did.split('#', 1)[0]! : '';
}

export function isValidCourierPath(path: string): boolean {
  if (path === 'rooms/') return true;
  if (!path.startsWith('rooms/')) return false;
  const roomId = path.slice('rooms/'.length);
  return ROOM_ID_RE.test(roomId);
}

/** Deterministic domain-separated digest over canonical JSON, placed in MLS authenticatedData. */
export async function authDigest(auth: unknown): Promise<Uint8Array> {
  const bytes = enc.encode(canonicalJson(auth));
  return new Uint8Array(await globalThis.crypto.subtle.digest('SHA-256', bytes));
}

function rawBlake3Cid(bytes: Uint8Array): string {
  const hash = blake3(bytes);
  const cidBytes = new Uint8Array(4 + hash.length);
  cidBytes[0] = 0x01; // CIDv1
  cidBytes[1] = 0x55; // raw multicodec
  cidBytes[2] = 0x1e; // blake3-256 multihash code
  cidBytes[3] = hash.length; // 32 bytes
  cidBytes.set(hash, 4);
  return 'b' + base32nopad.encode(cidBytes).toLowerCase();
}

function parseCourierResourceUri(uri: string, expectedSpace: string): string | undefined {
  const slash = uri.indexOf('/');
  if (slash < 0) return undefined;
  const space = uri.slice(0, slash);
  if (!sameSpace(space, expectedSpace)) return undefined;
  const rest = uri.slice(slash + 1);
  const second = rest.indexOf('/');
  if (second < 0) return undefined;
  const shortSvc = rest.slice(0, second);
  if (shortSvc !== COURIER_SHORT_SERVICE) return undefined;
  const path = rest.slice(second + 1);
  if (!isValidCourierPath(path)) return undefined;
  return path;
}

/** Extracts `tinycloud.courier` path -> ability sets from a CACAO or UCAN `att` map for `spaceId`. */
export function extractCourierAttenuations(
  att: Readonly<Record<string, Readonly<Record<string, readonly unknown[]>>>>,
  spaceId: string,
): Map<string, Set<CourierAbility>> {
  const out = new Map<string, Set<CourierAbility>>();
  for (const [uri, abilities] of Object.entries(att)) {
    const path = parseCourierResourceUri(uri, spaceId);
    if (path === undefined || !abilities || typeof abilities !== 'object') continue;
    for (const [fullAbility, caveats] of Object.entries(abilities)) {
      if (!Array.isArray(caveats) || caveats.length === 0) continue;
      if (!fullAbility.startsWith(`${COURIER_SERVICE}/`)) continue;
      const short = fullAbility.slice(`${COURIER_SERVICE}/`.length);
      if (!ABILITY_SET.has(short)) continue;
      // Strict scope: room.create is only valid on `rooms/`; room.join is only valid on `rooms/<roomId>`.
      if (short === 'room.create' && path !== 'rooms/') continue;
      if (short === 'room.join' && path === 'rooms/') continue;
      const set = out.get(path) ?? new Set<CourierAbility>();
      set.add(short as CourierAbility);
      out.set(path, set);
    }
  }
  return out;
}

/** True iff `parentPath` strictly contains `childPath` under Courier's two-level hierarchy. */
export function courierPathContains(parentPath: string, childPath: string): boolean {
  if (!isValidCourierPath(parentPath) || !isValidCourierPath(childPath)) return false;
  if (parentPath === 'rooms/') return true;
  return parentPath === childPath;
}

function hasAbilityOnPath(
  grants: Map<string, Set<CourierAbility>>,
  path: string,
  ability: CourierAbility,
): boolean {
  for (const [parentPath, set] of grants) {
    if (courierPathContains(parentPath, path) && set.has(ability)) return true;
  }
  return false;
}

function grantsContainAll(
  parent: Map<string, Set<CourierAbility>>,
  child: Map<string, Set<CourierAbility>>,
): boolean {
  for (const [childPath, childAbilities] of child) {
    for (const ability of childAbilities) {
      if (!hasAbilityOnPath(parent, childPath, ability)) return false;
    }
  }
  return true;
}

function decodeJwtPayload(jwt: string): Record<string, unknown> {
  const parts = jwt.split('.');
  if (parts.length !== 3 || parts.some((p) => !p)) fail('invalid-proof', 'malformed compact UCAN');
  let raw: unknown;
  try {
    raw = JSON.parse(dec.decode(base64urlnopad.decode(parts[1]!)));
  } catch {
    fail('invalid-proof', 'malformed compact UCAN payload');
  }
  if (!raw || typeof raw !== 'object' || Array.isArray(raw)) fail('invalid-proof', 'invalid compact UCAN payload');
  return raw as Record<string, unknown>;
}

function isTerminalFact(fct: unknown): boolean {
  if (!Array.isArray(fct)) return false;
  for (const entry of fct) {
    if (!entry || typeof entry !== 'object') continue;
    const obj = entry as Record<string, unknown>;
    if (Object.entries(TERMINAL_DELEGATION_FACT).every(([k, v]) => obj[k] === v)) return true;
    if (obj.disableSubDelegation === true) return true;
    if (obj.delegationMode === 'terminal') return true;
  }
  return false;
}

function parseIsoMs(value: string | undefined, label: string): number {
  if (!value) fail('invalid-proof', `missing ${label}`);
  const ms = Date.parse(value);
  if (!Number.isFinite(ms)) fail('invalid-proof', `invalid ${label}`);
  return ms;
}

function isNonEmptyCourierProof(grants: Map<string, Set<CourierAbility>>): boolean {
  for (const set of grants.values()) if (set.size > 0) return true;
  return false;
}

/**
 * Deterministic, offline-verifiable check of a wallet-rooted `CapabilityProof`.
 * Verifies the SIWE CACAO root, 0..4 Ed25519 UCAN attenuation hops, monotonic times,
 * strict path/ability containment, non-terminal parents, revocation CIDs, and terminal signer binding.
 */
export async function verifyCapabilityProof(
  proof: unknown,
  req: VerifyCapabilityRequest,
): Promise<VerifiedCapability> {
  if (!proof || typeof proof !== 'object' || Array.isArray(proof)) {
    fail('invalid-proof', 'proof must be an object');
  }
  const p = proof as Partial<CapabilityProof>;
  if (p.v !== 2) fail('invalid-proof', 'unsupported capability proof version');
  if (!ABILITY_SET.has(req.ability)) fail('unauthorized', `unknown ability ${req.ability}`);
  if (!DEVICE_RE.test(req.signerDid)) fail('audience-mismatch', 'signerDid must be an Ed25519 did:key');
  if (p.terminalDid !== req.signerDid) fail('audience-mismatch', 'proof terminalDid does not match signerDid');
  if (typeof p.rootCacao !== 'string' || !p.rootCacao || typeof p.rootCid !== 'string' || !p.rootCid) {
    fail('invalid-proof', 'missing root CACAO or CID');
  }
  if (!Array.isArray(p.chain)) fail('invalid-proof', 'chain must be an array');
  if (p.chain.length > MAX_DELEGATION_HOPS) fail('hop-limit', `delegation chain exceeds ${MAX_DELEGATION_HOPS} hops`);

  const account = normalizeAccountDid(req.account);
  if (typeof p.account !== 'string' || normalizeAccountDid(p.account) !== account) {
    fail('unauthorized', 'proof account does not match room account');
  }
  const expectedSpace = agentsSpaceForAccount(account);
  if (req.spaceId !== undefined && !sameSpace(req.spaceId, expectedSpace)) {
    fail('unauthorized', 'requested space is not the account agents space');
  }
  if (typeof p.spaceId !== 'string' || !sameSpace(p.spaceId, expectedSpace)) {
    fail('unauthorized', 'proof spaceId does not match account agents space');
  }

  let cacao;
  try {
    cacao = await parseSignedSiweCacao(p.rootCacao, p.rootCid);
  } catch (e) {
    fail('invalid-proof', `root CACAO verification failed: ${(e as Error)?.message ?? e}`);
  }
  if (cacao.issuer.toLowerCase() !== account) fail('unauthorized', 'root CACAO issuer does not match account');
  if (cacao.proofs.length > 0) fail('invalid-proof', 'root CACAO must be wallet-direct with no parent proofs');

  const issuedAtMs = parseIsoMs(cacao.issuedAt, 'CACAO iat');
  const rootExpMs = parseIsoMs(cacao.expiresAt, 'CACAO exp');
  const rootNbfMs = cacao.notBefore ? parseIsoMs(cacao.notBefore, 'CACAO nbf') : issuedAtMs;
  if (rootExpMs <= issuedAtMs) fail('invalid-proof', 'root CACAO expiry must be after issuedAt');
  if (rootExpMs - issuedAtMs > MAX_ROOT_LIFETIME_MS + CAPABILITY_CLOCK_SKEW_MS) {
    fail('invalid-proof', 'root CACAO lifetime exceeds 90 days');
  }
  if (req.atMs > rootExpMs + CAPABILITY_CLOCK_SKEW_MS) fail('expired', 'root CACAO expired');
  if (req.atMs + CAPABILITY_CLOCK_SKEW_MS < rootNbfMs) fail('expired', 'root CACAO is not yet valid');

  if (req.revokedCids?.has(cacao.cid)) fail('revoked', 'root CACAO has been revoked');

  const cids: string[] = [cacao.cid];
  let prevCid = cacao.cid;
  let prevAud = principalDid(cacao.audience);
  let prevExpMs = rootExpMs;
  let prevNbfMs = rootNbfMs;
  let prevTerminal = cacao.delegationMode === 'terminal';
  let currentGrants = extractCourierAttenuations(cacao.attenuation, expectedSpace);

  if (!isNonEmptyCourierProof(currentGrants)) {
    fail('unauthorized', 'root CACAO carries no tinycloud.courier permissions');
  }

  for (let i = 0; i < p.chain.length; i++) {
    const jwt = p.chain[i];
    if (typeof jwt !== 'string' || !jwt) fail('invalid-proof', `hop ${i} must be a compact UCAN string`);
    if (prevTerminal) fail('terminal', `hop ${i - 1 >= 0 ? i - 1 : 'root'} is terminal and cannot be attenuated`);

    let parsed;
    try {
      parsed = parseSignedCompactUcanAttenuation(jwt);
    } catch (e) {
      fail('invalid-proof', `hop ${i} signature verification failed: ${(e as Error)?.message ?? e}`);
    }
    const payload = decodeJwtPayload(jwt);
    const hopCid = parsed.cid;
    if (req.revokedCids?.has(hopCid)) fail('revoked', `delegation hop ${i} has been revoked`);

    const iss = principalDid(parsed.payload.iss);
    if (!iss || iss !== prevAud) fail('audience-mismatch', `hop ${i} issuer does not match parent audience`);

    const prf = payload.prf;
    if (!Array.isArray(prf) || !prf.includes(prevCid)) {
      fail('invalid-proof', `hop ${i} does not link parent CID`);
    }

    const expSec = payload.exp;
    if (typeof expSec !== 'number' || !Number.isFinite(expSec)) fail('invalid-proof', `hop ${i} missing exp`);
    const expMs = expSec * 1000;
    const nbfSec = payload.nbf;
    const nbfMs = typeof nbfSec === 'number' && Number.isFinite(nbfSec) ? nbfSec * 1000 : prevNbfMs;
    if (expMs > prevExpMs) fail('invalid-proof', `hop ${i} expiry exceeds parent expiry`);
    if (nbfMs < prevNbfMs) fail('invalid-proof', `hop ${i} nbf precedes parent nbf`);
    if (expMs <= nbfMs) fail('invalid-proof', `hop ${i} expiry must exceed nbf`);
    if (req.atMs > expMs + CAPABILITY_CLOCK_SKEW_MS) fail('expired', `hop ${i} expired`);
    if (req.atMs + CAPABILITY_CLOCK_SKEW_MS < nbfMs) fail('expired', `hop ${i} is not yet valid`);

    const hopGrants = extractCourierAttenuations(parsed.payload.att, expectedSpace);
    if (!isNonEmptyCourierProof(hopGrants)) {
      fail('unauthorized', `hop ${i} carries no tinycloud.courier permissions`);
    }
    if (!grantsContainAll(currentGrants, hopGrants)) {
      fail('unauthorized', `hop ${i} widens parent tinycloud.courier permissions`);
    }

    cids.push(hopCid);
    prevCid = hopCid;
    prevAud = principalDid(parsed.payload.aud);
    prevExpMs = expMs;
    prevNbfMs = nbfMs;
    prevTerminal = isTerminalFact(payload.fct);
    currentGrants = hopGrants;
  }

  if (prevAud !== req.signerDid) {
    fail('audience-mismatch', 'terminal delegation audience does not match signerDid');
  }

  if (req.ability === 'room.create') {
    if (!hasAbilityOnPath(currentGrants, 'rooms/', 'room.create')) {
      fail('unauthorized', 'proof does not grant tinycloud.courier/room.create on rooms/');
    }
  } else {
    if (typeof req.room !== 'string' || !ROOM_ID_RE.test(req.room)) {
      fail('unauthorized', `room id is required to verify ${req.ability}`);
    }
    const targetPath = `rooms/${req.room}`;
    if (!hasAbilityOnPath(currentGrants, targetPath, req.ability)) {
      fail('unauthorized', `proof does not grant tinycloud.courier/${req.ability} on ${targetPath}`);
    }
  }

  return {
    ok: true,
    account,
    spaceId: expectedSpace,
    cids,
    expiresAt: prevExpMs,
    grants: currentGrants,
  };
}

/** Sign a compact Ed25519 UCAN attenuation hop compatible with `parseSignedCompactUcanAttenuation`. */
export function signCapabilityHop(input: {
  issuerDid: string;
  issuerSecret: Uint8Array;
  audienceDid: string;
  parentCid: string;
  spaceId: string;
  att?: Record<string, Record<string, unknown[]>>;
  grants?: Array<{ path: string; abilities: CourierAbility[] }>;
  expSec: number;
  nbfSec?: number;
  terminal?: boolean;
  nonce?: string;
}): { jwt: string; cid: string } {
  if (!DEVICE_RE.test(input.issuerDid)) fail('invalid-proof', 'issuerDid must be an Ed25519 did:key');
  const pub = ed25519.getPublicKey(input.issuerSecret);
  const expectedDid = `did:key:z${base58.encode(Uint8Array.from([0xed, 0x01, ...pub]))}`;
  if (expectedDid !== input.issuerDid) fail('invalid-proof', 'issuerSecret does not match issuerDid');

  const att: Record<string, Record<string, unknown[]>> = input.att ? { ...input.att } : {};
  for (const g of input.grants ?? []) {
    if (!isValidCourierPath(g.path)) fail('invalid-proof', `invalid Courier path ${g.path}`);
    const uri = `${input.spaceId}/${COURIER_SHORT_SERVICE}/${g.path}`;
    const map = (att[uri] ??= {});
    for (const ab of g.abilities) map[`${COURIER_SERVICE}/${ab}`] = [{}];
  }

  const header = {
    alg: 'EdDSA',
    typ: 'JWT',
    ucv: '0.10.0',
    jwk: { kty: 'OKP', crv: 'Ed25519', x: base64urlnopad.encode(pub) },
  };
  const payload: Record<string, unknown> = {
    iss: input.issuerDid,
    aud: input.audienceDid,
    exp: Math.floor(input.expSec),
    ...(input.nbfSec !== undefined ? { nbf: Math.floor(input.nbfSec) } : {}),
    nnc: input.nonce ?? base64urlnopad.encode(globalThis.crypto.getRandomValues(new Uint8Array(12))),
    att,
    prf: [input.parentCid],
    ...(input.terminal ? { fct: [{ ...TERMINAL_DELEGATION_FACT, disableSubDelegation: true }] } : {}),
  };

  const hSeg = base64urlnopad.encode(enc.encode(JSON.stringify(header)));
  const pSeg = base64urlnopad.encode(enc.encode(JSON.stringify(payload)));
  const sig = ed25519.sign(enc.encode(`${hSeg}.${pSeg}`), input.issuerSecret);
  const jwt = `${hSeg}.${pSeg}.${base64urlnopad.encode(sig)}`;
  const cid = rawBlake3Cid(enc.encode(jwt));
  return { jwt, cid };
}

/** Build a canonical EIP-4361 ReCap statement matching `cacao.ts` verification rules. */
export function buildReCapStatement(att: Record<string, Record<string, readonly unknown[]>>): string {
  let index = 0;
  let lines = '';
  for (const resource of Object.keys(att).sort()) {
    const namespaces: Record<string, string[]> = Object.create(null);
    for (const ability of Object.keys(att[resource]!).sort()) {
      const slash = ability.indexOf('/');
      (namespaces[ability.slice(0, slash)] ??= []).push(ability.slice(slash + 1));
    }
    for (const namespace of Object.keys(namespaces).sort()) {
      lines += ` (${++index}) '${namespace}': ${namespaces[namespace]!.map((name) => `'${name}'`).join(', ')} for '${resource}'.`;
    }
  }
  return `I further authorize the stated URI to perform the following actions on my behalf:${lines}`;
}

/** Encode a signed SIWE CACAO envelope into base64url DAG-CBOR and compute its exact-bytes CID. */
export function encodeSiweCacao(input: {
  domain: string;
  account: string;
  audience: string;
  nonce: string;
  issuedAt: string;
  expiresAt: string;
  notBefore?: string;
  requestId?: string;
  statement?: string;
  resources: string[];
  signature: Uint8Array;
}): { rootCacao: string; rootCid: string } {
  const payload: Record<string, unknown> = {
    domain: input.domain,
    iss: input.account.trim(),
    aud: input.audience,
    version: 1,
    nonce: input.nonce,
    iat: input.issuedAt,
    exp: input.expiresAt,
    ...(input.notBefore ? { nbf: input.notBefore } : {}),
    ...(input.statement ? { statement: input.statement } : {}),
    ...(input.requestId ? { requestId: input.requestId } : {}),
    resources: input.resources,
  };
  const bytes = encodeDagCbor({
    h: { t: 'eip4361' },
    p: payload,
    s: { t: 'eip191', s: input.signature },
  });
  return {
    rootCacao: base64urlnopad.encode(bytes),
    rootCid: rawBlake3Cid(bytes),
  };
}

/** Construct a `CapabilityProof` from an OpenKey grant payload (`delegationHeader.Authorization`). */
export function proofFromGrant(
  grant: {
    delegationHeader: { Authorization: string };
    delegationCid: string;
    spaceId: string;
    ownerDid?: string;
    address?: string;
    chainId?: number;
    sessionDid: string;
  },
  chain: string[] = [],
  terminalDid?: string,
): CapabilityProof {
  const account = normalizeAccountDid(
    grant.ownerDid ?? `did:pkh:eip155:${grant.chainId}:${grant.address}`,
  );
  const spaceId = agentsSpaceForAccount(account);
  if (!sameSpace(grant.spaceId, spaceId)) {
    fail('unauthorized', 'grant space does not match account agents space');
  }
  return {
    v: 2,
    account,
    spaceId,
    rootCacao: grant.delegationHeader.Authorization.replace(/^Bearer\s+/i, '').trim(),
    rootCid: grant.delegationCid,
    chain: [...chain],
    terminalDid: principalDid(terminalDid ?? grant.sessionDid),
  };
}

function decodeEip191Hex(sig: string): Uint8Array {
  const hex = sig.startsWith('0x') || sig.startsWith('0X') ? sig.slice(2) : sig;
  if (!/^[0-9a-fA-F]{130}$/.test(hex)) {
    fail('invalid-proof', 'session signature must be a 65-byte hex string');
  }
  const out = new Uint8Array(65);
  for (let i = 0; i < 65; i++) out[i] = parseInt(hex.slice(i * 2, i * 2 + 2), 16);
  return out;
}

/** Build a `CapabilityProof` directly from a signed TinyCloud web SIWE session (0-hop or 1-hop). */
export function proofFromSiweSession(input: {
  siwe: string;
  signature: string;
  sessionKey: string | { kty: 'OKP'; crv: 'Ed25519'; x: string; d: string };
  account: string;
  spaceId: string;
  signerDid: string;
  expectedCid?: string;
}): CapabilityProof {
  const parsed = new SiweMessage(input.siwe);
  if (!parsed.issuedAt || !parsed.expirationTime) {
    fail('invalid-proof', 'session SIWE must include issuedAt and expirationTime');
  }
  const account = normalizeAccountDid(input.account);
  const spaceId = agentsSpaceForAccount(account);
  if (!sameSpace(input.spaceId, spaceId)) {
    fail('unauthorized', 'session spaceId does not match account agents space');
  }
  const sigBytes = decodeEip191Hex(input.signature);
  const { rootCacao, rootCid } = encodeSiweCacao({
    domain: parsed.domain,
    account: `did:pkh:eip155:${parsed.chainId}:${parsed.address}`,
    audience: parsed.uri,
    nonce: parsed.nonce,
    issuedAt: parsed.issuedAt,
    expiresAt: parsed.expirationTime,
    ...(parsed.notBefore ? { notBefore: parsed.notBefore } : {}),
    ...(parsed.requestId ? { requestId: parsed.requestId } : {}),
    ...(parsed.statement ? { statement: parsed.statement } : {}),
    resources: parsed.resources ?? [],
    signature: sigBytes,
  });
  if (input.expectedCid && input.expectedCid !== rootCid) {
    fail('invalid-proof', 'session CACAO CID mismatch');
  }
  const sessionDid = principalDid(parsed.uri);
  const targetDid = principalDid(input.signerDid);
  if (targetDid === sessionDid) {
    return {
      v: 2,
      account,
      spaceId,
      rootCacao,
      rootCid,
      chain: [],
      terminalDid: sessionDid,
    };
  }
  const jwk = typeof input.sessionKey === 'string'
    ? (JSON.parse(input.sessionKey) as { kty?: string; crv?: string; x?: string; d?: string })
    : input.sessionKey;
  if (jwk?.kty !== 'OKP' || jwk.crv !== 'Ed25519' || typeof jwk.d !== 'string') {
    fail('invalid-proof', 'sessionKey must be an Ed25519 private JWK');
  }
  const issuerSecret = base64urlnopad.decode(jwk.d);
  const expSec = Math.floor(Date.parse(parsed.expirationTime) / 1000);
  if (!Number.isFinite(expSec)) {
    fail('invalid-proof', 'session SIWE expirationTime is invalid');
  }
  const hop = signCapabilityHop({
    issuerDid: sessionDid,
    issuerSecret,
    audienceDid: targetDid,
    parentCid: rootCid,
    spaceId,
    grants: [{ path: 'rooms/', abilities: [...MANAGER_ABILITIES] }],
    expSec,
    terminal: true,
  });
  return {
    v: 2,
    account,
    spaceId,
    rootCacao,
    rootCid,
    chain: [hop.jwt],
    terminalDid: targetDid,
  };
}

/** Extract a compact `CapabilityProof` chain holder DIDs without verifying signatures (for display/audit). */
export function proofRootCid(proof: CapabilityProof): string {
  return proof.rootCid;
}
