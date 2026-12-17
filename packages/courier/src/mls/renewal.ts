/**
 * Self-renewing OpenKey grant for a running watcher.
 *
 * Inside the renewal window (seven days before the grant ends, or the last quarter of a shorter grant) the watcher
 * files the standard OpenKey approval request for the same permissions, node and key (the flow `tc onboard` uses).
 * If OpenKey already holds an approved result, it is installed without the owner. Otherwise the watcher emits a
 * `grant-renewal` event with the approval link, keeps watching, and polls OpenKey with backoff. An approved result is
 * decrypted, checked against the request, verified on the node exactly like `connect --grant`, and written to
 * grant.json under the profile lock; the next tick uses it, so no restart is needed.
 *
 * The pending request (including its relay key) lives in `renewal.json` in the profile (0600), so a restarted
 * watcher resumes the same request and link instead of asking the owner again.
 */
import { randomUUID } from 'node:crypto';
import { join } from 'node:path';
import {
  ackApprovalResult, checkApprovalResultBinding, createApprovalRequest, DEFAULT_LINKS_API_ORIGIN, discoverApprovalResult, fetchApprovalResult,
  generateRelayKey, isApprovalClientError, isLinkError, openRelayResult, signerFromJwk,
  type ApprovalRequesterState, type CheckedApprovalResult, type DiscoverResult, type LinkRecord, type LinkSigner,
  type OpenKeyApprovalRequestV1, type RelayKeyPair,
} from '@tinycloud/share-envelope/links';
import { AgentError, readPrivate, writePrivate } from './agent-vault.js';
import {
  agentPermissions, checkOrigin, DEFAULT_GRANT_EXPIRY, durationMs, GRANT_REASON, openKeyApiHost, OWNER_GRANT_REASON, ownerPermissions,
  type InstalledGrant, type SessionKey,
} from './agent-grant.js';

const DAY_MS = 86_400_000;
/** Renew this long before the grant ends (or in its last quarter, for a grant shorter than 28 days). */
export const RENEW_AHEAD_MS = 7 * DAY_MS;
/** The approval link lives a day (the links API maximum); an unapproved link is replaced, and announced again, after that. */
const LINK_LIFETIME_MS = DAY_MS;
/** OpenKey keeps an approved result for ten minutes, so polls never wait longer than four. */
const POLL_FIRST_MS = 15_000;
const POLL_MAX_MS = 240_000;
const RETRY_FIRST_MS = 60_000;
const RETRY_MAX_MS = 30 * 60_000;
const RESULT_RETENTION_MS = 600_000;
const SKEW_MS = 60_000;
const ACK_TIMEOUT_MS = 5_000;
const FILE = 'renewal.json';

/** The OpenKey and links API calls, injectable for tests. */
export interface RenewalLinks {
  signer(key: SessionKey['jwk']): LinkSigner;
  relayKey(): RelayKeyPair;
  create(input: { request: OpenKeyApprovalRequestV1; issuerKey: LinkSigner; apiOrigin: string; openkeyOrigin: string; expiresAt: Date; fetch: typeof fetch }):
    Promise<{ id: string; link: string; expiresAt: string; bodyCid: string; record: LinkRecord }>;
  discover(state: ApprovalRequesterState, options: { fetch: typeof fetch }): Promise<DiscoverResult>;
  fetchResult(state: ApprovalRequesterState, found: { resultRef: string; expiresAt: string }, options: { fetch: typeof fetch }): Promise<unknown>;
  ack(state: ApprovalRequesterState, resultRef: string, ackId: string, options: { fetch: typeof fetch; timeoutMs: number }): Promise<unknown>;
  open(envelope: unknown, requestId: string, relayPrivateKey: string): Promise<Record<string, unknown>>;
  check(opened: Record<string, unknown>, expected: { requestId: string; bodyCid: string; request: OpenKeyApprovalRequestV1 }): CheckedApprovalResult;
}

export const defaultRenewalLinks: RenewalLinks = {
  signer: (jwk) => signerFromJwk(jwk),
  relayKey: () => generateRelayKey(),
  create: (input) => createApprovalRequest(input),
  discover: (state, options) => discoverApprovalResult(state, options),
  fetchResult: (state, found, options) => fetchApprovalResult(state, found, options),
  ack: (state, ref, ackId, options) => ackApprovalResult(state, ref, ackId, options),
  open: (envelope, requestId, key) => openRelayResult(envelope, requestId, key),
  check: (opened, expected) => checkApprovalResultBinding(opened, expected),
};

interface PendingRenewal {
  v: 1;
  /** expiresAt of the grant this request renews; a different installed grant makes the request moot. */
  replaces: string;
  requestId: string;
  bodyCid: string;
  record: LinkRecord;
  approvalUrl: string;
  linkExpiresAt: string;
  apiOrigin: string;
  relayPrivateKey: string;
  ackId: string;
  request: OpenKeyApprovalRequestV1;
  /** The encrypted approved result, kept until the grant it carries is installed. */
  relay?: unknown;
  resultRef?: string;
}

export interface RenewalSubject {
  dir: string;
  profile: { name: string; host: string; openkeyHost: string; agentId: string; enrollmentMode?: string };
  key: SessionKey;
  grant: InstalledGrant;
}

export interface RenewalDeps {
  fetch: typeof fetch;
  now: () => number;
  env: Record<string, string | undefined>;
  links?: RenewalLinks;
  /** The profile, key and installed OpenKey grant as they are on disk now; undefined when there is no OpenKey grant to renew. */
  load(): RenewalSubject | undefined;
  /** Verify an OpenKey delegation payload exactly as `connect --grant` does; returns the grant to install. */
  verify(payload: unknown, subject: RenewalSubject): Promise<InstalledGrant>;
  /** Write grant.json under the profile lock if the installed grant is still the one that expires at `replaces`. */
  install(next: InstalledGrant, replaces: string): Promise<boolean>;
  /** A diagnostic line (stderr). Never contains the approval link, keys or the grant. */
  log(line: string): void;
}

export type RenewalEvent =
  | { type: 'grant-renewal'; profile: string; expiresAt: string; approvalUrl: string; linkExpiresAt: string; next: string }
  | { type: 'grant-renewed'; profile: string; expiresAt: string; previousExpiresAt: string }
  | { type: 'grant-renewal-refused'; profile: string; reason: string; next: string };

/** When renewal starts for this grant. */
export function renewalStartsAt(grant: Pick<InstalledGrant, 'expiresAt' | 'siwe'>): number {
  const end = Date.parse(grant.expiresAt);
  const issued = /^Issued At: (.+)$/m.exec(grant.siwe ?? '')?.[1];
  const start = issued ? Date.parse(issued.trim()) : NaN;
  const ahead = Number.isFinite(start) && end > start ? Math.min(RENEW_AHEAD_MS, (end - start) / 4) : RENEW_AHEAD_MS;
  return end - ahead;
}

export class GrantRenewal {
  private nextAttemptAt = 0;
  private pollDelay = POLL_FIRST_MS;
  private retryDelay = RETRY_FIRST_MS;
  private announced: string | undefined;
  private readonly links: RenewalLinks;

  constructor(private readonly deps: RenewalDeps) {
    this.links = deps.links ?? defaultRenewalLinks;
  }

  /** The approval link waiting for the owner, if any (for the exit message). */
  pendingLink(): string | undefined {
    const subject = this.safeLoad();
    const pending = subject && this.loadPending(subject.dir);
    return pending && Date.parse(pending.linkExpiresAt) > this.deps.now() ? pending.approvalUrl : undefined;
  }

  /**
   * One step: start, poll or finish the renewal when it is due. `force` polls now regardless of backoff (used once the
   * grant has run out, before the watcher gives up). Never throws for network trouble; returns events to emit.
   */
  async tick(options: { force?: boolean } = {}): Promise<RenewalEvent[]> {
    const now = this.deps.now();
    const subject = this.safeLoad();
    if (!subject) return [];
    const { grant, dir } = subject;
    let pending = this.loadPending(dir);
    if (pending && pending.replaces !== grant.expiresAt) {
      // The grant was replaced meanwhile (another watcher, or `connect --grant`): this request is moot.
      this.clear(dir);
      pending = undefined;
    }
    if (!pending && now < renewalStartsAt(grant)) return [];
    if (!options.force && now < this.nextAttemptAt) return [];
    const events: RenewalEvent[] = [];
    try {
      if (pending && !pending.relay && now > Date.parse(pending.linkExpiresAt) + RESULT_RETENTION_MS + SKEW_MS) {
        this.clear(dir); // the link lapsed unapproved: ask again with a fresh one
        pending = undefined;
      }
      if (!pending) {
        if (Date.parse(grant.expiresAt) <= now) return []; // too late to ask: an expired grant is renewed with `connect`
        pending = await this.create(subject, now);
      }
      if (!pending.relay) {
        const state = this.requester(pending, subject.key);
        const found = await this.links.discover(state, { fetch: this.deps.fetch });
        if (found.status === 'pending') {
          if (this.announced !== pending.requestId) {
            this.announced = pending.requestId;
            events.push({
              type: 'grant-renewal', profile: subject.profile.name, expiresAt: grant.expiresAt, approvalUrl: pending.approvalUrl, linkExpiresAt: pending.linkExpiresAt,
              next: 'The owner opens approvalUrl and approves. The watcher installs the renewed grant by itself; no restart is needed.',
            });
          }
          this.backoff('poll');
          return events;
        }
        pending.resultRef = found.resultRef;
        pending.relay = await this.links.fetchResult(state, found, { fetch: this.deps.fetch });
        this.save(dir, pending); // the encrypted result is on disk before any install work
      }
      const next = await this.verified(subject, pending);
      if (!(await this.deps.install(next, grant.expiresAt))) {
        this.nextAttemptAt = now + 5_000; // profile busy, or replaced meanwhile: the next tick sorts it out
        return events;
      }
      await this.acknowledge(pending, subject.key);
      this.clear(dir);
      this.reset();
      events.push({ type: 'grant-renewed', profile: subject.profile.name, expiresAt: next.expiresAt, previousExpiresAt: grant.expiresAt });
      return events;
    } catch (error) {
      return [...events, ...this.failed(error, subject, pending)];
    }
  }

  private safeLoad(): RenewalSubject | undefined {
    try { return this.deps.load(); } catch { return undefined; }
  }

  private async create(subject: RenewalSubject, now: number): Promise<PendingRenewal> {
    const { profile, key } = subject;
    const signer = this.links.signer(key.jwk);
    if (signer.did !== key.did) throw new AgentError('bad-profile', 'The session key does not match its did:key.');
    const openkeyOrigin = checkOrigin(profile.openkeyHost, 'The OpenKey host');
    const apiOrigin = openKeyApiHost(openkeyOrigin, this.deps.env.COURIER_OPENKEY_API_HOST);
    const linkApiOrigin = checkOrigin(this.deps.env.TC_LINKS_API_ORIGIN ?? DEFAULT_LINKS_API_ORIGIN, 'The links API origin');
    const owner = profile.enrollmentMode === 'owner';
    const relay = this.links.relayKey();
    const request: OpenKeyApprovalRequestV1 = {
      issuer: signer.did, requestVersion: 1, targetDid: signer.did,
      targetPublicJwk: { kty: 'OKP', crv: 'Ed25519', x: key.jwk.x },
      nodeOrigin: profile.host,
      permissions: (owner ? ownerPermissions() : agentPermissions(profile.agentId)).map((p) => ({ service: p.service, space: p.space, path: p.path, actions: [...p.actions] })),
      reason: owner ? OWNER_GRANT_REASON : GRANT_REASON,
      grantLifetimeSeconds: Math.floor(durationMs(DEFAULT_GRANT_EXPIRY) / 1000),
      resultEncryptionPublicJwk: relay.publicJwk,
    };
    const created = await this.links.create({
      request, issuerKey: signer, apiOrigin: linkApiOrigin, openkeyOrigin, expiresAt: new Date(now + LINK_LIFETIME_MS), fetch: this.deps.fetch,
    });
    const pending: PendingRenewal = {
      v: 1, replaces: subject.grant.expiresAt, requestId: created.id, bodyCid: created.bodyCid, record: created.record, approvalUrl: created.link,
      linkExpiresAt: created.expiresAt, apiOrigin, relayPrivateKey: relay.privateKey, ackId: randomUUID(), request,
    };
    this.save(subject.dir, pending); // saved before the link is shown, so a restarted watcher resumes this same link
    this.pollDelay = POLL_FIRST_MS;
    return pending;
  }

  private requester(pending: PendingRenewal, key: SessionKey): ApprovalRequesterState {
    return { requestId: pending.requestId, bodyCid: pending.bodyCid, record: pending.record, apiOrigin: pending.apiOrigin, signingKey: { ...key.jwk } };
  }

  private async verified(subject: RenewalSubject, pending: PendingRenewal): Promise<InstalledGrant> {
    const opened = await this.links.open(pending.relay, pending.requestId, pending.relayPrivateKey);
    const checked = this.links.check(opened, { requestId: pending.requestId, bodyCid: pending.bodyCid, request: pending.request });
    const owner = subject.grant.ownerDid.toLowerCase();
    // A renewal stays with the owner that holds the grant, whoever opened the link.
    if (checked.ownerDid.toLowerCase() !== owner) throw new AgentError('bad-grant', 'The renewal was approved by a different owner than the one this profile serves.');
    const next = await this.deps.verify(checked.delegation, subject);
    if (next.ownerDid.toLowerCase() !== owner || next.spaceId !== subject.grant.spaceId) {
      throw new AgentError('bad-grant', 'The renewed grant is for a different owner or space than the one this profile serves.');
    }
    if (next.expiresAt !== checked.delegationExpiresAt) throw new AgentError('bad-grant', 'The approved result expiry differs from the signed delegation expiry.');
    if (Date.parse(next.expiresAt) <= Date.parse(subject.grant.expiresAt)) {
      throw new AgentError('bad-grant', 'The approved renewal ends no later than the current grant.');
    }
    return next;
  }

  private async acknowledge(pending: PendingRenewal, key: SessionKey): Promise<void> {
    if (!pending.resultRef) return;
    try {
      await this.links.ack(this.requester(pending, key), pending.resultRef, pending.ackId, { fetch: this.deps.fetch, timeoutMs: ACK_TIMEOUT_MS });
    } catch {
      // Harmless: the grant is installed, and OpenKey discards the result within ten minutes anyway.
    }
  }

  private failed(error: unknown, subject: RenewalSubject, pending: PendingRenewal | undefined): RenewalEvent[] {
    if (isApprovalClientError(error)) {
      switch (error.code) {
        case 'request_expired': case 'not_found': case 'result_expired': case 'acknowledged':
          // Nothing left to collect for this request: the next due tick asks again with a fresh link.
          this.clear(subject.dir);
          this.backoff('poll');
          return [];
        case 'network': case 'unavailable': case 'request_binding':
          this.deps.log(`grant renewal: OpenKey could not be reached (${error.code}); retrying.`);
          this.backoff('poll');
          return [];
        default:
          return this.refused(subject, 'OpenKey returned an approval result that does not match this request.');
      }
    }
    if (isLinkError(error)) {
      this.deps.log(`grant renewal: the approval link could not be created (${error.code}); retrying.`);
      this.backoff('retry');
      return [];
    }
    if (error instanceof AgentError && ['bad-grant', 'grant-scope', 'grant-expired'].includes(error.code)) {
      return this.refused(subject, error.message);
    }
    // Anything else (the node could not be reached to verify the grant, for example) keeps the saved result.
    this.deps.log(`grant renewal: ${pending?.relay ? 'the approved grant could not be verified yet' : 'renewal step failed'}; retrying.`);
    this.backoff('retry');
    return [];
  }

  private refused(subject: RenewalSubject, reason: string): RenewalEvent[] {
    this.clear(subject.dir);
    this.backoff('retry');
    return [{ type: 'grant-renewal-refused', profile: subject.profile.name, reason, next: 'Nothing was installed. The watcher asks for a fresh approval shortly; send the new link only to the owner.' }];
  }

  private backoff(kind: 'poll' | 'retry'): void {
    const now = this.deps.now();
    if (kind === 'poll') {
      this.nextAttemptAt = now + this.pollDelay;
      this.pollDelay = Math.min(POLL_MAX_MS, this.pollDelay * 2);
    } else {
      this.nextAttemptAt = now + this.retryDelay;
      this.retryDelay = Math.min(RETRY_MAX_MS, this.retryDelay * 2);
    }
  }

  private reset(): void {
    this.nextAttemptAt = 0;
    this.pollDelay = POLL_FIRST_MS;
    this.retryDelay = RETRY_FIRST_MS;
    this.announced = undefined;
  }

  private loadPending(dir: string): PendingRenewal | undefined {
    const raw = readPrivate(join(dir, FILE));
    if (raw === undefined) return undefined;
    try {
      const value = JSON.parse(raw) as PendingRenewal;
      return value?.v === 1 && typeof value.requestId === 'string' && typeof value.replaces === 'string' ? value : undefined;
    } catch {
      return undefined;
    }
  }

  private save(dir: string, pending: PendingRenewal): void {
    writePrivate(join(dir, FILE), JSON.stringify(pending));
  }

  private clear(dir: string): void {
    writePrivate(join(dir, FILE), JSON.stringify({ v: 0 }));
  }
}
