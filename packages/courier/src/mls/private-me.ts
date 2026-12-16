import { ulid } from 'ulid';
import { emailProofRequirement, verifyStoredEmailProof, type StoredEmailProofRecord } from '@tinycloud/node-sdk/credentials';
import { credentialRequirementDigest } from '@tinycloud/sdk-core';
import { k } from '../keys.js';
import { DEFAULT_ORDERS } from '../orders.js';
import { authRequiredTask, isRecord } from '../a2a.js';
import { requestHash } from '../canonical.js';
import { canonicalTarget } from '../guard/target.js';
import { HANDLE, ULID, requestFields, requestShapeProblem, requestText } from '../request.js';
import { approvalIsUsed, consumeApproval, verifyApproval } from '../approval.js';
import { CourierError } from '../errors.js';
import { getJson, putCreate } from '../store.js';
import type { KV } from '../inbox.js';
import type { StoredVerifier } from '../credential-source.js';
import type { EmailProofVerifier } from './invites.js';
import type { Agent } from './engine.js';

/** Builds an email-proof verifier over the pinned production or test-injected StoredVerifier seam. */
export function createEmailProofVerifier(verifyStored: StoredVerifier = verifyStoredEmailProof): EmailProofVerifier {
  return async ({ record, email, holderDid, sessionDid, now }) => {
    if (!isRecord(record) || typeof record.issuedAt !== 'string') return false;
    const req = emailProofRequirement(email);
    const reqDigest = await credentialRequirementDigest(req);
    if (typeof record.requirementDigest === 'string' && record.requirementDigest !== reqDigest) return false;
    const recExpires = Date.parse(String(record.expiresAt ?? ''));
    if (!Number.isFinite(recExpires) || recExpires <= now) return false;
    const rec = record as unknown as StoredEmailProofRecord;
    const candidates = new Set([holderDid, sessionDid].filter((d) => typeof d === 'string' && d.length > 0));
    for (const candidateDid of candidates) {
      try {
        const verified = await verifyStored({
          record: rec,
          requirement: req,
          holderDid: candidateDid,
          now: new Date(now),
        });
        const verifiedEmail = String(verified.claims?.email ?? '').trim().toLowerCase();
        if (verifiedEmail === email.trim().toLowerCase()) return true;
      } catch { /* try alternate holder DID or fail closed */ }
    }
    return false;
  };
}

export const defaultEmailProofVerifier: EmailProofVerifier = createEmailProofVerifier(verifyStoredEmailProof);

export async function readMlsOrders(kv: KV, scope?: string): Promise<{ scope: string; orders: string; source: 'space' | 'default' }> {
  const safeScope = scope ? (HANDLE.test(scope) ? scope : (() => { throw new CourierError('usage', `Invalid orders scope: ${scope}`); })()) : 'default';
  const primary = safeScope !== 'default' ? await getJson<string>(kv, k.orders(safeScope)).catch(() => undefined) : undefined;
  if (typeof primary?.value === 'string') return { scope: safeScope, orders: primary.value, source: 'space' };
  const fallback = await getJson<string>(kv, k.orders('default')).catch(() => undefined);
  if (typeof fallback?.value === 'string') return { scope: safeScope, orders: fallback.value, source: 'space' };
  return { scope: safeScope, orders: DEFAULT_ORDERS, source: 'default' };
}

export async function createMlsRequest(
  kv: KV,
  session: { agent: Agent; ownerDid: string; agentId: string },
  opts: {
    channel: string;
    taskId: string;
    verb?: string;
    target?: string;
    summary?: string;
    why: string;
    risk?: string;
    action?: string;
    headSha?: string;
    base?: string;
  },
): Promise<{ ok: true; requestId: string; requestHash: string; channel: string; taskId: string; roomTaskId: string; state: 'TASK_STATE_AUTH_REQUIRED' }> {
  const reqId = ulid();
  const roomTaskId = opts.taskId === 'new' ? reqId : opts.taskId;
  if (!roomTaskId || !/^[A-Za-z0-9_.:-]{1,128}$/.test(roomTaskId)) {
    throw new CourierError('usage', '--task must be a valid task id (or "new").');
  }
  const fields = requestFields({
    verb: opts.verb,
    target: opts.target,
    summary: opts.summary,
    headSha: opts.headSha,
    base: opts.base,
  });
  const textFields = requestText({ action: opts.action, reason: opts.why, risk: opts.risk }, fields.summary);
  const channelPeer = HANDLE.test(opts.channel) ? opts.channel : 'channel';
  const storedThreadUlid = ULID.test(opts.channel) ? opts.channel : reqId;
  const storedTaskUlid = ULID.test(roomTaskId) ? roomTaskId : ulid();
  const request = {
    id: reqId,
    peer: channelPeer,
    threadId: storedThreadUlid,
    taskId: storedTaskUlid,
    ...fields,
    ...textFields,
    requestedBy: { owner: session.ownerDid, agent: session.agentId },
    createdAt: new Date().toISOString(),
    expiresAt: new Date(Date.now() + 24 * 3600 * 1000).toISOString(),
    status: 'pending',
  };
  const hash = requestHash(request);
  const problem = requestShapeProblem(request);
  if (problem) throw new CourierError('usage', `The request is malformed: ${problem}.`);
  await putCreate(kv, k.request(reqId), request);
  // Only post an opaque A2A TASK_STATE_AUTH_REQUIRED state update to the encrypted channel; private request details remain in me/.
  const a2aTask = authRequiredTask(undefined, opts.channel, roomTaskId);
  await session.agent.send(opts.channel, 'Waiting on approval from my owner.', [], undefined, {
    id: roomTaskId,
    contextId: opts.channel,
    state: 'auth-required',
  }, a2aTask);
  return { ok: true, requestId: reqId, requestHash: hash, channel: opts.channel, taskId: storedTaskUlid, roomTaskId, state: 'TASK_STATE_AUTH_REQUIRED' };
}

export async function checkMlsApproval(
  kv: KV,
  id: string,
  opts: { verb?: string; target?: string; headSha?: string; base?: string; peek?: boolean },
) {
  if (!/^[0-9A-Za-z_-]{1,64}$/.test(id)) throw new CourierError('usage', `"${id}" is not a request id.`);
  if ((opts.verb === undefined) !== (opts.target === undefined)) throw new CourierError('usage', '--verb and --target go together.');
  if (opts.verb === undefined && !opts.peek) throw new CourierError('usage', '--verb and --target are required unless --peek is set.');
  const target = opts.verb !== undefined ? canonicalTarget(opts.verb, opts.target!) : undefined;
  const request = await getJson<unknown>(kv, k.request(id));
  if (!request) throw new CourierError('approval-mismatch', `No request ${id} in me/requests/.`);
  const approval = await getJson<unknown>(kv, k.approval(id));
  if (!approval) throw new CourierError('approval-missing', `No approval for request ${id} yet.`);
  const verified = verifyApproval(id, request.value, approval.value, { verb: opts.verb, target, headSha: opts.headSha, base: opts.base });
  if (verified.decision === 'denied') {
    throw new CourierError('approval-denied', `Your owner denied request ${id}${verified.note ? `: ${verified.note}` : ''}. Do not take the action.`);
  }
  if (await approvalIsUsed(kv, id)) {
    throw new CourierError('approval-used', `Approval ${id} was already used; an approval covers one action.`);
  }
  if (!opts.peek) await consumeApproval(kv, id);
  return { ok: true, consumed: !opts.peek, ...verified };
}
