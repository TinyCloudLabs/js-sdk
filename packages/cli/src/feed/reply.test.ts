import { afterEach, expect, test } from "bun:test";
import {
  appendFeedMessage,
  getFeedCardState,
  initializeFeedDatabases,
  listFeedCards,
  publishFeedCard,
  readFeedResponseHandling,
} from "../../../sdk-services/src/feed";
import type { FeedCard, NewFeedMessage } from "../../../sdk-services/src/feed";
import { sqliteHandle, unwrap } from "../../../sdk-services/src/feed/sqlite.test-helper";
import { CLIError } from "../output/errors.js";
import {
  acknowledgeFeedResponse,
  findUnrepliedCommentHint,
  prepareRevisionInReplyTo,
  replyToFeedComment,
} from "./reply.js";

const closers: Array<() => void> = [];
afterEach(() => { for (const close of closers.splice(0)) close(); });

async function feed() {
  const output = sqliteHandle();
  const responses = sqliteHandle();
  closers.push(output.close, responses.close);
  unwrap(await initializeFeedDatabases({ output: output.handle, responses: responses.handle }));
  return { output: output.handle, responses: responses.handle };
}

const baseCard: FeedCard = {
  cardId: "card-1",
  revision: 1,
  issuanceId: "card-1-r1",
  kind: "decision",
  needsResponse: true,
  title: "Choose a plan?",
  body: "Two options.",
  choices: [{ id: "a", label: "Option A" }, { id: "b", label: "Option B" }],
  urgency: 2,
  createdAt: "2026-12-17T10:00:00.000Z",
  payload: { render: "post", priority: 2 },
};

const commentMsg = (responseId: string, card: FeedCard, text = "Can you add details?"): NewFeedMessage => ({
  responseId,
  cardId: card.cardId,
  revision: card.revision,
  issuanceId: card.issuanceId,
  kind: "message",
  text,
  createdAt: "2026-12-17T10:05:00.000Z",
});

test("replyToFeedComment appends plain-card reply, keeps payload.render unchanged, acknowledges comment, and is idempotent on retry", async () => {
  const { output, responses } = await feed();
  const linkCard: FeedCard = { ...baseCard, cardId: "link-card", issuanceId: "link-card-r1", kind: "update", needsResponse: false, payload: { render: "link", url: "https://example.org" } };
  unwrap(await publishFeedCard(output, linkCard));
  unwrap(await appendFeedMessage(output, responses, commentMsg("resp-1", linkCard)));

  const now = () => new Date("2026-12-17T10:06:00.000Z");
  const first = await replyToFeedComment({
    output,
    responses,
    agent: "writer",
    cardId: "link-card",
    responseId: "resp-1",
    text: "See https://github.com/TinyCloudLabs/js-sdk/pull/123 for details.",
    now,
  });
  expect(first).toMatchObject({
    cardId: "link-card",
    revision: 2,
    replyTo: "resp-1",
    replyId: "reply-resp-1-r2",
    acknowledged: true,
    mode: "plain",
  });

  const stored = unwrap(await listFeedCards(output)).find((c) => c.cardId === "link-card")!;
  expect(stored.payload?.render).toBe("link");
  expect(stored.payload?.replies).toEqual([{
    id: "reply-resp-1-r2",
    text: "See https://github.com/TinyCloudLabs/js-sdk/pull/123 for details.",
    at: "2026-12-17T10:06:00.000Z",
    replyTo: "resp-1",
  }]);

  const handling = unwrap(await readFeedResponseHandling(output, {
    responseId: "resp-1",
    cardId: "link-card",
    revision: 1,
    issuanceId: "link-card-r1",
  }));
  expect(handling.acknowledgement?.handlingId).toBe("ack-resp-1");

  const retry = await replyToFeedComment({
    output,
    responses,
    agent: "writer",
    cardId: "link-card",
    responseId: "resp-1",
    text: "See https://github.com/TinyCloudLabs/js-sdk/pull/123 for details.",
    now,
  });
  expect(retry.alreadyReplied).toBe(true);
  expect(retry.revision).toBe(2);
});

test("replyToFeedComment supports 2,500 chars and refuses >2,500 chars, me: prefix, cross-card IDs, owner actions, and real secrets", async () => {
  const { output, responses } = await feed();
  const card2: FeedCard = { ...baseCard, cardId: "card-2", issuanceId: "card-2-r1" };
  unwrap(await publishFeedCard(output, baseCard));
  unwrap(await publishFeedCard(output, card2));
  unwrap(await appendFeedMessage(output, responses, commentMsg("resp-c1", baseCard)));
  unwrap(await appendFeedMessage(output, responses, commentMsg("resp-c2", card2)));
  unwrap(await appendFeedMessage(output, responses, { ...commentMsg("resp-drop", baseCard, "Dropped") }, { type: "feed.drop", version: 1, data: {} }));

  await expect(replyToFeedComment({ output, responses, agent: "writer", cardId: "card-1", responseId: "me:resp-c1", text: "Hi" }))
    .rejects.toMatchObject({ code: "INVALID_INPUT" });
  await expect(replyToFeedComment({ output, responses, agent: "writer", cardId: "card-1", responseId: "resp-c2", text: "Hi" }))
    .rejects.toMatchObject({ code: "INVALID_INPUT" });
  await expect(replyToFeedComment({ output, responses, agent: "writer", cardId: "card-1", responseId: "resp-drop", text: "Hi" }))
    .rejects.toMatchObject({ code: "INVALID_INPUT" });
  await expect(replyToFeedComment({ output, responses, agent: "writer", cardId: "card-1", responseId: "resp-c1", text: "x".repeat(2501) }))
    .rejects.toMatchObject({ code: "INVALID_INPUT" });
  await expect(replyToFeedComment({ output, responses, agent: "writer", cardId: "card-1", responseId: "resp-c1", text: "Use https://share.tinycloud.xyz/s/x#tc1=secret-key" }))
    .rejects.toMatchObject({ code: "INVALID_INPUT" });
  await expect(replyToFeedComment({ output, responses, agent: "writer", cardId: "card-1", responseId: "missing", text: "Hi" }))
    .rejects.toBeInstanceOf(CLIError);

  const okMax = await replyToFeedComment({ output, responses, agent: "writer", cardId: "card-1", responseId: "resp-c1", text: "a".repeat(2500), noAck: true });
  expect(okMax.acknowledged).toBe(false);
  expect(okMax.revision).toBe(2);
});

test("replyToFeedComment publishes canonical sitrepThread wrapper on typed sitrep cards", async () => {
  const { output, responses } = await feed();
  const typed: FeedCard = {
    ...baseCard,
    cardId: "sitrep-1",
    issuanceId: "sitrep-1-r1",
    kind: "ask",
    payload: {
      sitrep: {
        version: 1,
        record: { kind: "ask", id: "ask-1", from: "OpsAgent", title: "Ship?", body: "Ready?", at: "2026-12-17T09:00:00Z", options: [{ id: "yes", label: "Yes" }] },
      },
    },
  };
  unwrap(await publishFeedCard(output, typed));
  const msgId = "20261217T100500000Z-0123456789abcdef0123456789abcdef";
  unwrap(await appendFeedMessage(
    output,
    responses,
    commentMsg("resp-sitrep-1", typed, "Please clarify option A"),
    { type: "sitrep.thread", version: 1, data: { messageId: msgId } },
  ));

  const res = await replyToFeedComment({
    output,
    responses,
    agent: "roci",
    cardId: "sitrep-1",
    responseId: "resp-sitrep-1",
    text: "Option A rolls out to staging first.",
    now: () => new Date("2026-12-17T10:07:00.123Z"),
  });
  expect(res.mode).toBe("sitrep");
  expect(res.acknowledged).toBe(true);
  const wrapper = unwrap(await listFeedCards(output)).find((c) => c.cardId === res.cardId)!;
  expect(wrapper.needsResponse).toBe(false);
  expect(wrapper.payload?.sitrepThread).toMatchObject({
    version: 1,
    parent: { cardId: "sitrep-1", revision: 1, issuanceId: "sitrep-1-r1" },
    message: {
      side: "officer",
      kind: "ask",
      id: "ask-1",
      from: "OpsAgent",
      text: "Option A rolls out to staging first.",
      replyTo: msgId,
    },
  });
});

test("prepareRevisionInReplyTo carries forward prior replies, tags revisedCard: true, and acknowledges the comment", async () => {
  const { output, responses } = await feed();
  const r1: FeedCard = {
    ...baseCard,
    payload: {
      render: "post",
      replies: [{ id: "reply-0", text: "Initial note", at: "2026-12-17T10:01:00.000Z", replyTo: "resp-0" }],
    },
  };
  unwrap(await publishFeedCard(output, r1));
  unwrap(await appendFeedMessage(output, responses, commentMsg("resp-1", r1, "Add Option C")));

  const r2Input: FeedCard = {
    ...baseCard,
    revision: 2,
    issuanceId: "card-1-r2",
    createdAt: "2026-12-17T10:10:00.000Z",
    choices: [...baseCard.choices!, { id: "c", label: "Option C" }],
    payload: { render: "post" },
  };
  const { card: prepared, response } = await prepareRevisionInReplyTo({
    output,
    responses,
    card: r2Input,
    inReplyTo: "resp-1",
    replyText: "Added Option C as requested.",
  });
  expect(prepared.payload?.replies).toEqual([
    { id: "reply-0", text: "Initial note", at: "2026-12-17T10:01:00.000Z", replyTo: "resp-0" },
    { id: "reply-resp-1-r2", text: "Added Option C as requested.", at: "2026-12-17T10:10:00.000Z", replyTo: "resp-1", revisedCard: true, revision: 2 },
  ]);
  unwrap(await publishFeedCard(output, prepared));
  expect(await acknowledgeFeedResponse(output, response)).toBe(true);
  const state = unwrap(await getFeedCardState(output, responses, prepared, { carryReplyOnlyAnswer: true }));
  expect(state.card.revision).toBe(2);
});

test("findUnrepliedCommentHint surfaces unreplied owner comments on revision > 1", async () => {
  const { output, responses } = await feed();
  unwrap(await publishFeedCard(output, baseCard));
  unwrap(await appendFeedMessage(output, responses, commentMsg("resp-unreplied", baseCard, "Please check")));

  const hint = await findUnrepliedCommentHint(responses, { ...baseCard, revision: 2, issuanceId: "card-1-r2" });
  expect(hint).toContain("resp-unreplied");

  const noHint = await findUnrepliedCommentHint(responses, {
    ...baseCard,
    revision: 2,
    issuanceId: "card-1-r2",
    payload: { replies: [{ text: "Done", at: "2026-12-17T10:06:00Z", replyTo: "resp-unreplied" }] },
  });
  expect(noHint).toBeUndefined();
});

test("replyToFeedComment permits non-secret /device and /delegate links while refusing query codes, one-tap links, and bearer webhooks", async () => {
  const { output, responses } = await feed();
  unwrap(await publishFeedCard(output, baseCard));
  unwrap(await appendFeedMessage(output, responses, commentMsg("resp-links", baseCard, "Where do I approve?")));

  const allowed = await replyToFeedComment({
    output,
    responses,
    agent: "writer",
    cardId: baseCard.cardId,
    responseId: "resp-links",
    text: "Use https://openkey.so/device or https://openkey.so/delegate?req=1 to finish approval.",
    now: () => new Date("2026-12-17T10:15:00.000Z"),
  });
  expect(allowed.revision).toBe(2);

  const fakeWebhookToken = "Zz9".repeat(8);
  const blockedSamples = [
    "Code https://openkey.so/delegate?user_code=ABCD-1234",
    `Tap https://openkey.so/a/${"a".repeat(26)}#v=4&k=${"A".repeat(43)}&c=bafkrei${"a".repeat(52)}`,
    `Webhook https://hooks.slack.com/services/T0000AAAA/B0000BBBB/${fakeWebhookToken}`,
  ];
  for (const text of blockedSamples) {
    await expect(replyToFeedComment({
      output,
      responses,
      agent: "writer",
      cardId: baseCard.cardId,
      responseId: "resp-links",
      text,
    })).rejects.toMatchObject({ code: "INVALID_INPUT" });
  }
});

test("replyToFeedComment measures the 2,500-char limit in UTF-16 code units (.length) on surrogate pairs", async () => {
  const { output, responses } = await feed();
  unwrap(await publishFeedCard(output, baseCard));
  unwrap(await appendFeedMessage(output, responses, commentMsg("resp-emoji", baseCard, "Check emojis")));

  const overEmoji = "😀".repeat(1251);
  expect(overEmoji.length).toBe(2502);
  await expect(replyToFeedComment({
    output,
    responses,
    agent: "writer",
    cardId: baseCard.cardId,
    responseId: "resp-emoji",
    text: overEmoji,
  })).rejects.toMatchObject({ code: "INVALID_INPUT" });

  const fitEmoji = "😀".repeat(1250);
  expect(fitEmoji.length).toBe(2500);
  const ok = await replyToFeedComment({
    output,
    responses,
    agent: "writer",
    cardId: baseCard.cardId,
    responseId: "resp-emoji",
    text: fitEmoji,
    noAck: true,
  });
  expect(ok.revision).toBe(2);
});

test("replyToFeedComment retries a sitrep reply idempotently across distinct timestamps", async () => {
  const { output, responses } = await feed();
  const typed: FeedCard = {
    ...baseCard,
    cardId: "sitrep-retry",
    issuanceId: "sitrep-retry-r1",
    kind: "ask",
    payload: {
      sitrep: {
        version: 1,
        record: { kind: "ask", id: "ask-retry", from: "OpsAgent", title: "Ship?", body: "Ready?", at: "2026-12-17T09:00:00Z", options: [{ id: "yes", label: "Yes" }] },
      },
    },
  };
  unwrap(await publishFeedCard(output, typed));
  const msgId = "20261217T100500000Z-abcdef0123456789abcdef0123456789";
  unwrap(await appendFeedMessage(
    output,
    responses,
    commentMsg("resp-sitrep-retry", typed, "Confirm staging first"),
    { type: "sitrep.thread", version: 1, data: { messageId: msgId } },
  ));

  const first = await replyToFeedComment({
    output,
    responses,
    agent: "roci",
    cardId: "sitrep-retry",
    responseId: "resp-sitrep-retry",
    text: "Staging passed before production.",
    now: () => new Date("2026-12-17T10:07:00.123Z"),
  });
  expect(first.mode).toBe("sitrep");
  expect(first.alreadyReplied).toBeUndefined();

  const retry = await replyToFeedComment({
    output,
    responses,
    agent: "roci",
    cardId: "sitrep-retry",
    responseId: "resp-sitrep-retry",
    text: "Staging passed before production.",
    now: () => new Date("2026-12-17T10:08:05.789Z"),
  });
  expect(retry).toEqual({
    cardId: first.cardId,
    revision: first.revision,
    issuanceId: first.issuanceId,
    replyTo: "resp-sitrep-retry",
    replyId: first.replyId,
    acknowledged: true,
    mode: "sitrep",
    alreadyReplied: true,
  });

  const wrappers = unwrap(await listFeedCards(output)).filter((c) => c.cardId === first.cardId);
  expect(wrappers).toHaveLength(1);
});

test("prepareRevisionInReplyTo rejects typed sitrep cards cleanly and directs to tinycloud feed reply", async () => {
  const { output, responses } = await feed();
  const typedR1: FeedCard = {
    ...baseCard,
    cardId: "sitrep-rev",
    issuanceId: "sitrep-rev-r1",
    kind: "ask",
    payload: {
      sitrep: {
        version: 1,
        record: { kind: "ask", id: "ask-rev", from: "OpsAgent", title: "Deploy?", body: "Ready?", at: "2026-12-17T09:00:00Z", options: [{ id: "yes", label: "Yes" }] },
      },
    },
  };
  unwrap(await publishFeedCard(output, typedR1));
  unwrap(await appendFeedMessage(output, responses, commentMsg("resp-sr", typedR1, "Explain option")));

  const typedR2: FeedCard = {
    ...typedR1,
    revision: 2,
    issuanceId: "sitrep-rev-r2",
    createdAt: "2026-12-17T10:15:00.000Z",
  };
  let caughtFromInput: unknown;
  try {
    await prepareRevisionInReplyTo({
      output,
      responses,
      card: typedR2,
      inReplyTo: "resp-sr",
      replyText: "Clarified",
    });
  } catch (err) {
    caughtFromInput = err;
  }
  expect(caughtFromInput).toBeInstanceOf(CLIError);
  expect((caughtFromInput as CLIError).code).toBe("INVALID_INPUT");
  expect((caughtFromInput as CLIError).message).toContain("tinycloud feed reply");

  const untypedR2ButLatestSitrep: FeedCard = {
    ...baseCard,
    cardId: "sitrep-rev",
    revision: 2,
    issuanceId: "sitrep-rev-r2",
    createdAt: "2026-12-17T10:15:00.000Z",
    payload: { render: "post" },
  };
  let caughtFromLatest: unknown;
  try {
    await prepareRevisionInReplyTo({
      output,
      responses,
      card: untypedR2ButLatestSitrep,
      inReplyTo: "resp-sr",
      replyText: "Clarified",
    });
  } catch (err) {
    caughtFromLatest = err;
  }
  expect(caughtFromLatest).toBeInstanceOf(CLIError);
  expect((caughtFromLatest as CLIError).code).toBe("INVALID_INPUT");
  expect((caughtFromLatest as CLIError).message).toContain("tinycloud feed reply");
});

test("prepareRevisionInReplyTo preserves retry idempotency when --reply is omitted across inline and prior replies", async () => {
  const { output, responses } = await feed();
  const r1: FeedCard = {
    ...baseCard,
    cardId: "rev-idem",
    issuanceId: "rev-idem-r1",
    payload: {
      render: "post",
      replies: [{ id: "reply-0", text: "Initial note", at: "2026-12-17T10:01:00.000Z", replyTo: "resp-0" }],
    },
  };
  unwrap(await publishFeedCard(output, r1));
  unwrap(await appendFeedMessage(output, responses, commentMsg("resp-1", r1, "Add C")));
  unwrap(await appendFeedMessage(output, responses, commentMsg("resp-2", r1, "Add D")));

  // Sub-case A: inline payload.replies entry without id/revisedCard/revision
  const r2InlineNoId: FeedCard = {
    ...baseCard,
    cardId: "rev-idem",
    revision: 2,
    issuanceId: "rev-idem-r2",
    createdAt: "2026-12-17T10:10:00.000Z",
    payload: {
      render: "post",
      replies: [{ text: "Added Option C.", at: "2026-12-17T10:10:00.000Z", replyTo: "resp-1" }],
    },
  };
  const firstA = await prepareRevisionInReplyTo({ output, responses, card: r2InlineNoId, inReplyTo: "resp-1" });
  unwrap(await publishFeedCard(output, firstA.card));
  const retryA = await prepareRevisionInReplyTo({ output, responses, card: r2InlineNoId, inReplyTo: "resp-1" });
  expect(retryA.card.payload?.replies).toEqual(firstA.card.payload?.replies);
  expect(retryA.card.payload?.replies).toHaveLength(2);
  unwrap(await publishFeedCard(output, retryA.card));

  // Sub-case B: inline payload.replies entry with explicit id
  const r3InlineWithId: FeedCard = {
    ...baseCard,
    cardId: "rev-idem",
    revision: 3,
    issuanceId: "rev-idem-r3",
    createdAt: "2026-12-17T10:20:00.000Z",
    payload: {
      render: "post",
      replies: [{ id: "custom-r3", text: "Added Option D.", at: "2026-12-17T10:20:00.000Z", replyTo: "resp-2" }],
    },
  };
  const firstB = await prepareRevisionInReplyTo({ output, responses, card: r3InlineWithId, inReplyTo: "resp-2" });
  unwrap(await publishFeedCard(output, firstB.card));
  const retryB = await prepareRevisionInReplyTo({ output, responses, card: r3InlineWithId, inReplyTo: "resp-2" });
  expect(retryB.card.payload?.replies).toEqual(firstB.card.payload?.replies);
  expect(retryB.card.payload?.replies).toHaveLength(3);
  unwrap(await publishFeedCard(output, retryB.card));

  // Sub-case C: prior reply stored on same (revision, issuanceId) via replyText, retried without replyText or inline replies
  const r4Base: FeedCard = {
    ...baseCard,
    cardId: "rev-idem",
    revision: 4,
    issuanceId: "rev-idem-r4",
    createdAt: "2026-12-17T10:30:00.000Z",
    payload: { render: "post" },
  };
  unwrap(await appendFeedMessage(output, responses, commentMsg("resp-3", { ...r3InlineWithId }, "Add E")));
  const firstC = await prepareRevisionInReplyTo({
    output,
    responses,
    card: r4Base,
    inReplyTo: "resp-3",
    replyText: "Added Option E.",
  });
  unwrap(await publishFeedCard(output, firstC.card));
  const retryC = await prepareRevisionInReplyTo({ output, responses, card: r4Base, inReplyTo: "resp-3" });
  expect(retryC.card.payload?.replies).toEqual(firstC.card.payload?.replies);
  unwrap(await publishFeedCard(output, retryC.card));

  // Sub-case D: new revision without replyText and without new payload.replies still fails
  await expect(prepareRevisionInReplyTo({
    output,
    responses,
    card: { ...r4Base, revision: 5, issuanceId: "rev-idem-r5" },
    inReplyTo: "resp-3",
  })).rejects.toMatchObject({ code: "INVALID_INPUT" });
});
