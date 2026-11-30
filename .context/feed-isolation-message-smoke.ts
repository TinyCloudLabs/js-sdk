import { randomUUID } from 'node:crypto';
import { ProfileManager } from '../packages/cli/src/config/profiles';
import { ensureAuthenticated } from '../packages/cli/src/lib/sdk';
import { appendFeedMessage, feedResourceNames, getFeedCardState, listFeedResponses, publishFeedCard, readFeedResponseHandling, recordFeedHandling } from '@tinycloud/sdk-services/feed';
import type { Result } from '@tinycloud/sdk-services';
import type { HookEvent } from '@tinycloud/sdk-services';

function value<T>(result: Result<T>): T {
  if (!result.ok) throw new Error('Synthetic fixture operation refused');
  return result.data;
}
function rejection(result: Result<unknown>) {
  if (result.ok) throw new Error('Synthetic agent unexpectedly acquired forbidden authority');
  return { denied: true, code: result.error.code, status: result.error.meta?.status ?? null };
}
async function authenticated(profile: string) {
  return ensureAuthenticated(await ProfileManager.resolveContext({ profile }));
}
const owner = await authenticated('feed-wallet-owner');
const a = await authenticated('feed-agent');
const b = await authenticated('feed-agent-b');
if (!a.spaceId || !b.spaceId || !owner.spaceId) throw new Error('Synthetic authenticated space missing');
const bSpace = b.spaceId;
const ar = value(feedResourceNames('xyz.tinycloud.tinychat/feed', 'fixture'));
const br = value(feedResourceNames('xyz.tinycloud.tinychat/feed', 'isolation_b_224dd'));
const aSql = a.sqlForSpace(a.spaceId);
const bSql = b.sqlForSpace(b.spaceId);
const ownerSql = owner.sqlForSpace(bSpace);
const output = bSql.db(br.outputResource);
const responses = bSql.db(br.responseResource);
const identity = { cardId: randomUUID(), revision: 1, issuanceId: randomUUID() };
const createdAt = new Date().toISOString();
const card = { ...identity, kind: 'information', title: 'Synthetic isolated information card', body: 'A message must not convert this item into a decision.', needsResponse: false, createdAt };
value(await publishFeedCard(output, card));
value(await output.query('SELECT card_id FROM feed_cards WHERE card_id = ?', [card.cardId]));
value(await responses.query('SELECT response_id FROM feed_responses'));
const denies: Record<string, { denied: boolean; code: string; status: unknown }> = {
  bCannotWriteOwnerResponses: rejection(await responses.execute("UPDATE feed_responses SET response_json = response_json WHERE response_id = '__synthetic_absent__'")),
  bCannotChangeSchema: rejection(await output.execute('CREATE TABLE denied_agent_schema (id TEXT)')),
  bCannotReadAOutput: rejection(await bSql.db(ar.outputResource).query('SELECT card_id FROM feed_cards')),
  bCannotReadAResponses: rejection(await bSql.db(ar.responseResource).query('SELECT response_id FROM feed_responses')),
  bCannotWriteAOutput: rejection(await bSql.db(ar.outputResource).execute("UPDATE feed_cards SET card_json = card_json WHERE card_id = '__synthetic_absent__'")),
  aCannotReadBOutput: rejection(await aSql.db(br.outputResource).query('SELECT card_id FROM feed_cards')),
  aCannotReadBResponses: rejection(await aSql.db(br.responseResource).query('SELECT response_id FROM feed_responses')),
};
async function foreignHook(node: typeof a, spaceId: string, database: string) {
  const controller = new AbortController();
  let timedOut = false;
  let ready = false;
  let failure: unknown;
  const timer = setTimeout(() => { timedOut = true; controller.abort(); }, 10000);
  try {
    for await (const _event of node.hooks.subscribe([{ space: spaceId, service: 'sql', pathPrefix: database, abilities: ['tinycloud.sql/write'] }], { ttlSeconds: 60, signal: controller.signal, onReady: () => { ready = true; controller.abort(); } })) {
      throw new Error('Foreign subscription yielded a write');
    }
  } catch (error) { failure = error; }
  finally { clearTimeout(timer); controller.abort(); }
  if (ready || timedOut || failure === undefined) {
    console.log(JSON.stringify({ stage: 'foreign-hook', ready, timedOut, failurePresent: failure !== undefined, priorSqlDenials: denies }));
    throw new Error('Foreign hook scope was not affirmatively refused');
  }
  const safe = failure as { code?: unknown; meta?: { status?: unknown } };
  return { denied: true, code: typeof safe.code === 'string' ? safe.code : 'UNCLASSIFIED', status: typeof safe.meta?.status === 'number' ? safe.meta.status : null };
}
denies['bCannotSubscribeAResponses'] = await foreignHook(b, b.spaceId, ar.responseResource);
denies['aCannotSubscribeBResponses'] = await foreignHook(a, a.spaceId, br.responseResource);
console.log(JSON.stringify({ stage: 'exact-signed-isolation', denies, ownerTargetIsAuthenticatedAgentSpace: true }));

const controller = new AbortController();
let announceReady: () => void;
let rejectReady: (error: unknown) => void;
const ready = new Promise<void>((resolve, reject) => { announceReady = resolve; rejectReady = reject; });
let observed: HookEvent | undefined;
let timedOut = false;
const timer = setTimeout(() => { timedOut = true; controller.abort(); rejectReady(new Error('Own hook readiness deadline')); }, 15000);
const stream = (async () => {
  try {
    for await (const event of b.hooks.subscribe([{ space: bSpace, service: 'sql', pathPrefix: br.responseResource, abilities: ['tinycloud.sql/write'] }], { ttlSeconds: 60, signal: controller.signal, onReady: () => announceReady() })) {
      observed = event;
      controller.abort();
      break;
    }
  } catch (error) { rejectReady(error); throw error; }
})();
await ready;
const message = { ...identity, responseId: randomUUID(), kind: 'message' as const, text: 'Explicit synthetic message to the connected agent; not an answer.', createdAt: new Date().toISOString() };
const saved = value(await appendFeedMessage(ownerSql.db(br.outputResource), ownerSql.db(br.responseResource), message));
await stream;
clearTimeout(timer);
if (timedOut || !observed || observed.databasePath !== br.responseResource) throw new Error('Actual own response SQL write did not wake its hook stream');
const durable = value(await listFeedResponses(responses));
const persisted = durable.find((response) => response.responseId === message.responseId);
if (!persisted || persisted.kind !== 'message' || persisted.text !== message.text || persisted.cardId !== identity.cardId || persisted.revision !== identity.revision || persisted.issuanceId !== identity.issuanceId) throw new Error('Own full-identity message did not persist');
const acknowledgement = { ...identity, responseId: message.responseId, handlingId: `${message.responseId}:ack`, phase: 'acknowledged' as const, createdAt: new Date().toISOString() };
value(await recordFeedHandling(output, acknowledgement));
const outcome = { ...acknowledgement, handlingId: `${message.responseId}:outcome`, phase: 'succeeded' as const, createdAt: new Date().toISOString(), detail: { synthetic: true, messageRead: true, externalAction: false } };
value(await recordFeedHandling(output, outcome));
const history = value(await readFeedResponseHandling(output, message));
const state = value(await getFeedCardState(output, responses, identity));
if (history.acknowledgement?.handlingId !== acknowledgement.handlingId || history.outcome?.handlingId !== outcome.handlingId || state.response !== null || state.card.needsResponse !== false) throw new Error('Message handling changed answer semantics');
console.log(JSON.stringify({ synthetic: true, node: 'http://127.0.0.1:19404', agentBProfile: 'feed-agent-b', ownOutputWriteAndRead: true, ownResponsesRead: true, ownHookReadyThenSqlWrite: true, denies, message: { ...identity, responseId: saved.responseId, kind: saved.kind }, fullIdentityHandlingRead: true, informationCardStillNotActionable: true, messageDidNotBecomeAnswer: true, runtimeProof: 'actual scoped SDK service consumer; no external-agent effect claimed here' }));
