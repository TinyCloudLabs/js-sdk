import { randomUUID } from "node:crypto";
import { mkdir, writeFile } from "node:fs/promises";
import { ProfileManager } from "../packages/cli/src/config/profiles";
import { ensureAuthenticated } from "../packages/cli/src/lib/sdk";
import {
  appendFeedResponse, feedResourceNames, initializeFeedDatabases, listFeedResponseDeliveries,
  publishFeedCard, readFeedResponsePayload, restoreFeedRecords,
} from "@tinycloud/sdk-services/feed";
import type { Result } from "@tinycloud/sdk-services";
import type { FeedCard, FeedRestoreRecords, FeedRestoreResponse } from "@tinycloud/sdk-services/feed";

const root = "/tmp/tc2204-node-224dd.2tuglJ";
if (process.env.TC_HOME !== `${root}/cli-home`) throw new Error("Use only the existing synthetic profile home");
function take<T>(result: Result<T>, stage: string): T {
  if (!result.ok) throw new Error(`Synthetic ${stage} refused (${result.error.code})`);
  return result.data;
}
const ownerContext = await ProfileManager.resolveContext({ profile: "feed-wallet-owner" });
const agentContext = await ProfileManager.resolveContext({ profile: "feed-agent-b" });
if (ownerContext.host !== "http://127.0.0.1:19404" || agentContext.host !== ownerContext.host) {
  throw new Error("This fixture may access only the existing isolated Node");
}
const owner = await ensureAuthenticated(ownerContext);
const agent = await ensureAuthenticated(agentContext);
const space = agent.spaceId;
if (!space || !owner.spaceId) throw new Error("Synthetic authenticated spaces are missing");
const resources = take(feedResourceNames("xyz.tinycloud.tinychat/feed", "isolation_b_224dd"), "resources");
const ownerSql = owner.sqlForSpace(space);
const ownerPair = { output: ownerSql.db(resources.outputResource), responses: ownerSql.db(resources.responseResource) };
const agentSql = agent.sqlForSpace(space);
const agentPair = { output: agentSql.db(resources.outputResource), responses: agentSql.db(resources.responseResource) };
take(await initializeFeedDatabases(ownerPair), "owner schema");
const beforeRows = take(await ownerPair.responses.query("SELECT COALESCE(MAX(sequence), 0) FROM feed_responses", [], { redactErrors: true }), "starting sequence");
const beforeSequence = Number(beforeRows.rows[0]?.[0] ?? 0);
const runId = randomUUID();
const directory = `${root}/restore-smoke/${runId}`;
await mkdir(directory, { recursive: true, mode: 0o700 });
const recipient = `synthetic-policy-${runId}`;
const createdAt = new Date().toISOString();
const deadline = new Date(Date.now() + 60 * 60 * 1000).toISOString();
const privateMarker = `SYNTHETIC-RESTORE-NODE-PRIVATE-${randomUUID()}`;
const identity = { cardId: randomUUID(), revision: 1, issuanceId: randomUUID() };
const card: FeedCard = {
  ...identity, kind: "information", needsResponse: false,
  title: "Synthetic historical delivery-policy rehearsal", body: "Imported decisions must not replay from a fresh watcher ledger.",
  choices: [{ id: "skip", label: "Skip" }], urgency: 0, createdAt,
};
const states = ["default", "delivered", "unconfirmed", "held", "refused", "expired", "pending"] as const;
const responseIds: Record<string, string> = {};
const records: FeedRestoreRecords = { cards: [card], responses: [] };
for (const state of states) {
  const responseId = randomUUID();
  responseIds[state] = responseId;
  const origin = {
    sourceSpaceId: owner.spaceId, namespace: "synthetic/restore-policy-224dd/", snapshotId: runId,
    sourceKey: `synthetic/restore-policy-224dd/answers/${responseId}.json`, eventKey: `synthetic-answer:${responseId}`,
  };
  const record: FeedRestoreResponse = {
    response: { ...identity, responseId, kind: "answer", choiceId: "skip", createdAt },
    payload: { type: "synthetic.restore.private", version: 1, data: { code: privateMarker } }, origin,
  };
  if (state !== "default") {
    record.deliveries = [{
      recipient, source: origin, resolvedOwnerMapping: true,
      state: state === "expired" ? "pending" : state,
      dispatch: state === "pending" || state === "expired" ? "resolved-pending" : state === "held" ? "held" : "never",
      dispatchBefore: state === "expired" ? "2000-01-01T00:00:00.000Z" : deadline,
    }];
  }
  records.responses.push(record);
}
take(await restoreFeedRecords(ownerPair, records), "first restore");
take(await restoreFeedRecords(ownerPair, records), "identical restore replay");
const count = take(await ownerPair.responses.query(
  `SELECT COUNT(*) FROM feed_responses WHERE response_id IN (${states.map(() => "?").join(",")})`,
  states.map((state) => responseIds[state]), { redactErrors: true },
), "idempotent stored headers");
if (Number(count.rows[0]?.[0]) !== states.length) throw new Error("Restore replay duplicated or lost a header");
let afterSequence = beforeSequence;
const allowed: string[] = [];
let pageCount = 0;
for (;;) {
  const page = take(await listFeedResponseDeliveries(agentPair.responses, { recipient, afterSequence, limit: 3 }), "agent policy page");
  if (JSON.stringify(page).includes(privateMarker)) throw new Error("Private restore data escaped the safe page");
  allowed.push(...page.responses.map((response) => response.responseId));
  afterSequence = page.nextSequence;
  pageCount++;
  if (!page.hasMore) break;
}
if (allowed.length !== 1 || allowed[0] !== responseIds.pending) throw new Error("Historical policy permitted a forbidden replay or lost pending work");
const explicitPayload = take(await readFeedResponsePayload(agentPair.responses, { ...identity, responseId: responseIds.pending }), "explicit private read");
if (JSON.stringify(explicitPayload?.data) !== JSON.stringify({ code: privateMarker })) throw new Error("Explicit private restore payload changed");
const deniedResponseId = randomUUID();
const denied = await restoreFeedRecords(agentPair, {
  cards: [], responses: [{ ...records.responses[0], response: { ...records.responses[0].response, responseId: deniedResponseId },
    origin: { ...records.responses[0].origin, sourceKey: `synthetic/restore-policy-224dd/denied/${deniedResponseId}` } }],
});
if (denied.ok) throw new Error("Read-only agent unexpectedly restored owner answers");
const absent = take(await ownerPair.responses.query("SELECT response_id FROM feed_responses WHERE response_id = ?", [deniedResponseId], { redactErrors: true }), "denied-write readback");
if (absent.rows.length !== 0) throw new Error("Denied agent restore persisted an owner header");
const liveIdentity = { cardId: randomUUID(), revision: 1, issuanceId: randomUUID() };
take(await publishFeedCard(agentPair.output, {
  ...liveIdentity, kind: "decision", needsResponse: true,
  title: "Synthetic live flow after historical restore", body: "Ordinary live responses must remain deliverable.", urgency: 0, createdAt,
}), "agent live card");
const liveResponseId = randomUUID();
take(await appendFeedResponse(ownerPair.output, ownerPair.responses, {
  ...liveIdentity, responseId: liveResponseId, kind: "answer", text: "Synthetic ordinary live response.", createdAt,
}), "owner live answer");
const manifest = { synthetic: true, host: ownerContext.host, directory, recipient, agent: "isolation_b_224dd", profile: "feed-agent-b",
  identity, responseIds, liveIdentity, liveResponseId, deadline, privateMarker, beforeSequence, resources, space };
await writeFile(`${directory}/manifest.json`, JSON.stringify(manifest), { mode: 0o600, flag: "wx" });
await writeFile(`${root}/restore-smoke/latest.json`, JSON.stringify({ directory }), { mode: 0o600 });
console.log(JSON.stringify({ synthetic: true, actualNode: ownerContext.host, runId, directory,
  importedHeaders: states.length, identicalRetryHasNoDuplicates: true, agentReadPages: pageCount,
  eligibleImportedResponses: allowed.length, terminalDefaultHeldExpiredSuppressed: true,
  explicitPayloadExact: true, defaultPagePrivateDataAbsent: true,
  agentResponseRestoreDenied: { code: denied.error.code, status: denied.error.meta?.status ?? null },
  deniedHeaderAbsent: true, ordinaryLiveResponseSaved: true, productionRequests: false }));
