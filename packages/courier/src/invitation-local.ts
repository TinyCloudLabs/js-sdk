import fs from 'node:fs';
import path from 'node:path';
import { isRecord } from './a2a.js';
import { mkdirOwnerOnly, profileDir, writeSecure } from './profile.js';

/**
 * This machine's own record of invitations (TC-4538). Nothing here is authority: every completion re-verifies the signed
 * invitation, claim and answer. The files only say which invitations may still need finishing, so ordinary commands can
 * finish them without a network call when there is nothing to finish.
 *
 * - `invitation-joins/<id>.json` (joiner, 0600): `{ invitationHash, claim, body? , joined? , expired? , stale? , used? }`. `body` (the
 *   invitation, including its relay key) is kept only while the join is pending, and removed once it is joined or ends.
 * - `invitation-issued/<id>.json` (issuer, 0600): `{ v, id, expiresAt, installed?, done? }`, written when the invitation is issued.
 */
export const JOINS_DIR = 'invitation-joins';
export const ISSUED_DIR = 'invitation-issued';
const INVITATION_ID = /^[0-9A-HJKMNP-TV-Z]{26}$/;

/** One local record per invitation id: a join in progress, or finished (`joined`). */
export function joinStateFile(id: string, home = profileDir()): string {
  return path.join(home, JOINS_DIR, `${id}.json`);
}

/** True when this profile already joined the invitation. A join that is only in progress is not "used": it may resume. */
export function joinedAlready(id: string, home = profileDir()): boolean {
  try {
    return (JSON.parse(fs.readFileSync(joinStateFile(id, home), 'utf8')) as { joined?: unknown }).joined === true;
  } catch (error) {
    if ((error as NodeJS.ErrnoException).code === 'ENOENT') return false;
    throw error;
  }
}

/** Invitation ids with a record in `dir` (sorted); none when the directory does not exist. Reads only. */
export function localInvitationIds(dir: string, home = profileDir()): string[] {
  let names: string[];
  try { names = fs.readdirSync(path.join(home, dir)); } catch (error) {
    if ((error as NodeJS.ErrnoException).code === 'ENOENT' || (error as NodeJS.ErrnoException).code === 'ENOTDIR') return [];
    throw error;
  }
  return names.filter((name) => name.endsWith('.json') && INVITATION_ID.test(name.slice(0, -5))).map((name) => name.slice(0, -5)).sort();
}

/** Why an issued invitation needs no more work: paired, expired, issued by another agent of this owner, or its state is gone. */
export type IssuedDone = 'paired' | 'expired' | 'foreign' | 'gone';
export interface IssuedEntry { v: 1; id: string; expiresAt?: string; installed?: true; done?: IssuedDone }

export function issuedFile(id: string, home = profileDir()): string {
  return path.join(home, ISSUED_DIR, `${id}.json`);
}

export function readIssued(id: string, home = profileDir()): IssuedEntry | undefined {
  try {
    const value: unknown = JSON.parse(fs.readFileSync(issuedFile(id, home), 'utf8'));
    return isRecord(value) && value.v === 1 && value.id === id ? value as unknown as IssuedEntry : undefined;
  } catch {
    return undefined;
  }
}

export function writeIssued(entry: IssuedEntry, home = profileDir()): void {
  mkdirOwnerOnly(path.join(home, ISSUED_DIR));
  writeSecure(issuedFile(entry.id, home), entry);
}

export interface LocalJoin { invitationId: string; expiresAt: string; mode: string; sessionId?: string; peer?: string }
export interface LocalIssued { invitationId: string; expiresAt: string | null }

/**
 * Pending invitations as this machine recorded them, for `status`: reads files only (no node, no network, no writes) and never
 * returns a relay key, delegation or link.
 */
export function localPendingInvitations(home = profileDir(), now = Date.now()): { joining: LocalJoin[]; issued: LocalIssued[] } {
  const joining: LocalJoin[] = [];
  for (const id of localInvitationIds(JOINS_DIR, home)) {
    let state: unknown;
    try { state = JSON.parse(fs.readFileSync(joinStateFile(id, home), 'utf8')); } catch { continue; }
    if (!isRecord(state) || state.joined === true || state.expired === true || state.stale === true || state.used === true || !isRecord(state.body)) continue;
    const body = state.body;
    const expiresAt = typeof body.expiresAt === 'string' ? body.expiresAt : '';
    if (!(Date.parse(expiresAt) > now)) continue;
    const session = isRecord(body.session) && typeof body.session.sessionId === 'string' ? body.session.sessionId : undefined;
    const claim = isRecord(state.claim) && isRecord(state.claim.payload) && isRecord(state.claim.payload.artifact) ? state.claim.payload.artifact : undefined;
    joining.push({ invitationId: id, expiresAt, mode: typeof body.mode === 'string' ? body.mode : 'unknown',
      ...(session ? { sessionId: session } : {}), ...(typeof claim?.peer === 'string' ? { peer: claim.peer } : {}) });
  }
  const issued: LocalIssued[] = [];
  for (const id of localInvitationIds(ISSUED_DIR, home)) {
    const entry = readIssued(id, home);
    if (!entry || entry.done) continue;
    if (entry.expiresAt !== undefined && !(Date.parse(entry.expiresAt) > now)) continue;
    issued.push({ invitationId: id, expiresAt: entry.expiresAt ?? null });
  }
  return { joining, issued };
}
