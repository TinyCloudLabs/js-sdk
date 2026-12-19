import {
  safeBlock,
  safeInline
} from "./chunk-3RSXBCGK.js";

// src/feed/auto-ack.ts
import { readFeedResponseHandling, recordFeedHandling } from "@tinycloud/sdk-services/feed";
function autoAckHandlingId(recipient, responseId) {
  return `auto-ack:${recipient}:${responseId}`;
}
function defaultWarning(line) {
  process.stderr.write(`${line}
`);
}
function responseIdentity(response) {
  return {
    responseId: response.responseId,
    cardId: response.cardId,
    revision: response.revision,
    issuanceId: response.issuanceId
  };
}
async function autoAckFeedResponse(output, recipient, response, options = {}) {
  const now = options.now ?? (() => /* @__PURE__ */ new Date());
  const warn = options.onWarning ?? defaultWarning;
  const identity = responseIdentity(response);
  const handlingId = autoAckHandlingId(recipient, response.responseId);
  try {
    const existing = await readFeedResponseHandling(output, identity);
    if (existing.ok) {
      if (existing.data.acknowledgement !== null || existing.data.outcome !== null) {
        return { status: "already_acknowledged" };
      }
    } else if (existing.error.code !== "NOT_FOUND") {
      warn(`feed watch: auto-ack failed for response ${safeInline(response.responseId)} (${safeInline(existing.error.code)})`);
      return { status: "failed", code: existing.error.code };
    }
    const recorded = await recordFeedHandling(output, {
      ...identity,
      handlingId,
      phase: "acknowledged",
      createdAt: now().toISOString()
    });
    if (recorded.ok) {
      return { status: "acknowledged", handlingId };
    }
    if (recorded.error.code === "INVALID_INPUT") {
      const recheck = await readFeedResponseHandling(output, identity);
      if (recheck.ok && (recheck.data.acknowledgement !== null || recheck.data.outcome !== null)) {
        return { status: "already_acknowledged" };
      }
    }
    warn(`feed watch: auto-ack failed for response ${safeInline(response.responseId)} (${safeInline(recorded.error.code)})`);
    return { status: "failed", code: recorded.error.code };
  } catch {
    warn(`feed watch: auto-ack failed for response ${safeInline(response.responseId)} (unexpected_error)`);
    return { status: "failed", code: "UNEXPECTED_ERROR" };
  }
}
function wrapDeliverWithAutoAck(options) {
  return async (response) => {
    const state = await options.deliver(response);
    if (state !== "delivered") return state;
    await autoAckFeedResponse(options.output, options.recipient, response, {
      now: options.now,
      onWarning: options.onWarning
    });
    return "delivered";
  };
}

// src/feed/card-md.ts
import { chmod, readFile, rename, writeFile } from "fs/promises";
import { join } from "path";
import { readFeedCardMd } from "@tinycloud/sdk-services/feed";

// src/feed/card-md-default.ts
var CARD_MD_DEFAULT_VERSION = "b16bec4f091f";
var CARD_MD_DEFAULT = '# card.md\n\nHow cards are made for this Feed. Every agent that posts here reads this before its first card. The owner can change it at any time; when it changes, follow the new version.\n\n## Writing a card\n\n1. **Follow the Pyramid Principle on every card** (point -> supporting facts -> unfolding detail -> decision):\n   - **Top (the point at a glance):** Plain words first, takeaway at the top. `title` is a short plain-English headline (4 to 10 words). `payload.summary` is one standalone plain sentence explaining what happened or what is needed (never repeat `title`, never assume the owner remembers an earlier card or thread, and never put issue ids `TC-1234`, pull-request numbers `#123`, commit hashes, code names, or file paths in `title` or `payload.summary`).\n   - **Middle (supporting facts):** Keep `body` to 2 to 3 short, scannable bullets (or 1 to 2 plain sentences) with the key facts, impact, and recommendation.\n   - **Unfolding detail:** Put deeper context and technical references (issue ids, pull-request numbers, commit hashes, logs, links) after a `---` line under `**Details**` in `body`, or inside `payload.brief`. TinyCloud One folds them automatically so cards stay simple at a glance and unfold with increasing detail.\n   - **Bottom (the decision):** Put decision options in `choices`, page questions in `payload.page.questions`, or OpenKey approval actions on typed `approval` cards so the owner reads top-to-bottom and decides at the bottom.\n2. Every card stands alone. Write for the owner, not for another agent, so line one makes sense with zero prior context.\n3. Order `payload.brief` top-down using these five `##` sections: `## Recommendation` (what you suggest and why, in 1 to 2 sentences), `## Why now` (supporting facts and dates), `## The options` (each choice, cost, and tradeoff; a small table works well), `## If you don\'t answer` (what happens or stays the same), and `## Background & details` (deeper history and technical references at the bottom).\n4. When the owner has to do something, give numbered steps, one action per step.\n5. When you ask for access, name the exact thing and the limit: which data or app, what you will do with it (read, or read and change), and for how long. Never ask for more than the task needs. Put OpenKey approval links directly on a typed `kind: "approval"` card (`approvalType: "openkey"`, pinned owner, `expiresAt` within 24 hours, no `choices`) so the owner approves in one tap: never post a two-step card asking the owner to tap a button just to receive a link later.\n6. One card per thing. Post a new update for routine progress; publish a new revision of an open card only to reply to a comment or to apply a change the owner asked for in a comment.\n7. On every card, set `payload.priority` (0 is the most urgent, 5 is routine news), `payload.agent`, and `payload.expiresAt`. Transient `kind: "update"` status or wait cards must expire the same day (`payload.expiresAt` within 24 hours, or when the wait ends) so they leave the Feed on time; never set them to 7 days. Decisions with a due date also set `payload.deadline`.\n\n## Replying to comments\n\n1. Answer every comment inline in `payload.replies` as `{"text", "at", "replyTo": "<responseId>"}` (or with `tinycloud feed reply`), using the next `revision`, a new `issuanceId`, and the comment\'s exact `responseId` (never prefixed). Keep every earlier reply unchanged and in order. Write `text` in plain words, up to 2,500 characters. Links are allowed; `**bold**`, headings, and other markdown show as typed. Never include private keys, API tokens, or share links carrying `#` fragments.\n2. Never edit a card silently after a comment. When a comment changes the title, body, brief, or choices, publish the new revision carrying forward every prior `payload.replies` entry and appending a reply with `"replyTo": "<responseId>"` and `"revisedCard": true` (or with `tinycloud feed publish --in-reply-to <responseId> --reply "..."`), explaining in one plain sentence what changed.\n3. Keep `payload.render` unchanged when adding replies (`post`, `page`, and `link` cards all support `payload.replies` directly; `render: "thread"` stays accepted on a post\'s first reply for compatibility with `tinycloud-feed` 0.4.4 section 7 without breaking `link` or `page` cards).\n4. Keep your reply in `payload.replies`, not pasted into the top of `body` or `brief`. The Feed links your update to the comment automatically.\n5. Acknowledge a comment once you have read it, even when the card needs no change, and never reply to owner actions (`Drop`, `Acknowledge`, `Ask me later`).\n\n## Card kinds\n\n- **Decision**: the owner picks one of two to four. The options go in `choices`, as `{"id", "label"}` (not `options`). Add `payload.brief` in Pyramid order: `Recommendation`, `Why now`, `The options`, `If you don\'t answer`, and `Background & details`.\n- **Update**: news that needs no answer. `needsResponse` is `false` and there are no `choices`. Transient status or wait updates set same-day `payload.expiresAt` (within 24 hours, or when the wait ends) so they auto-hide on time without needing manual `Acknowledge`. To point at a web page, set `payload.render` to `link` and add `payload.url`.\n- **Approval (OpenKey)**: one-tap access requests use a typed `kind: "approval"` card (`approvalType: "openkey"`, pinned owner, `expiresAt` within 24 hours, no `choices`) with the OpenKey approval link directly on the card, never a two-step card asking for a link later.\n- **Page**: several questions at once, with something to look at. It needs both `payload.page.image` (a public `https://` image) and `payload.page.questions`. Without both, the Feed shows a plain card and none of your questions.\n\n## What publishing checks\n\n`feed publish` checks only the outer card. It never checks `payload`, and it drops any other top-level field without saying so: `priority` belongs in `payload.priority`. Copy the shapes below.\n\n## Known-good cards\n\n### Decision\n\n```json\n{\n  "cardId": "weight-goal-2026-11",\n  "revision": 1,\n  "issuanceId": "weight-goal-2026-11-r1",\n  "kind": "decision",\n  "needsResponse": true,\n  "title": "Lower next week\'s weight goal?",\n  "body": "- **Recommendation:** Move the weekly target from 82 kg to 81.5 kg.\\n- **Evidence:** Weigh-ins stayed below 82 kg on all four mornings this week.\\n- **If skipped:** The goal stays at 82 kg for next week.\\n\\n---\\n**Details**\\n- Readings: 81.9, 81.7, 81.6, and 81.4 kg.",\n  "choices": [\n    {\n      "id": "lower",\n      "label": "81.5 kg"\n    },\n    {\n      "id": "keep",\n      "label": "Keep 82 kg"\n    }\n  ],\n  "urgency": 2,\n  "createdAt": "2026-11-03T09:00:00Z",\n  "payload": {\n    "render": "post",\n    "priority": 3,\n    "deadline": "2026-11-08T18:00:00Z",\n    "expiresAt": "2026-11-09T00:00:00Z",\n    "summary": "You stayed under 82 kg all week; choose 81.5 kg or keep 82 kg for next week.",\n    "agent": {\n      "kind": "claude",\n      "model": "Claude Sonnet 5.5",\n      "runsOn": "Home laptop",\n      "job": "Weight tracker"\n    },\n    "brief": {\n      "title": "Next week\'s weight goal",\n      "markdown": "## Recommendation\\nLower next week\'s goal to 81.5 kg because weigh-ins stayed under 82 kg on three of four mornings.\\n\\n## Why now\\nNext week\'s goal locks on Sunday evening.\\n\\n## The options\\n| | 81.5 kg | Keep 82 kg |\\n|---|---|---|\\n| Change | 0.5 kg lower | None |\\n| Tradeoff | Tighter margin on a tough week | Slower progress |\\n\\n## If you don\'t answer\\nThe goal stays at 82 kg.\\n\\n## Background & details\\nThis month\'s weekly goal is 82 kg. Morning weigh-ins so far: 81.9, 81.7, 81.6, and 81.4 kg."\n    }\n  }\n}\n```\n\n### Update\n\n```json\n{\n  "cardId": "weight-2026-11-03",\n  "revision": 1,\n  "issuanceId": "weight-2026-11-03-r1",\n  "kind": "update",\n  "needsResponse": false,\n  "title": "New lowest weigh-in",\n  "body": "- **Reading:** 81.4 kg this morning.\\n- **Trend:** 0.6 kg below your previous best.",\n  "urgency": 0,\n  "createdAt": "2026-11-03T07:42:10Z",\n  "payload": {\n    "render": "post",\n    "priority": 5,\n    "expiresAt": "2026-11-03T23:59:59Z",\n    "summary": "This morning hit 81.4 kg, your lowest reading this month.",\n    "agent": {\n      "kind": "claude",\n      "model": "Claude Sonnet 5.5",\n      "runsOn": "Home laptop",\n      "job": "Weight tracker"\n    },\n    "source": {\n      "label": "Weigh-ins"\n    }\n  }\n}\n```\n\n### Update with a link\n\n```json\n{\n  "cardId": "weight-report-2026-11",\n  "revision": 1,\n  "issuanceId": "weight-report-2026-11-r1",\n  "kind": "update",\n  "needsResponse": false,\n  "title": "October weight report",\n  "body": "- **Net change:** Down 1.8 kg across October.\\n- **Link:** Open the chart below for daily readings.",\n  "urgency": 1,\n  "createdAt": "2026-11-01T08:00:00Z",\n  "payload": {\n    "render": "link",\n    "url": "https://example.org/weight/october",\n    "priority": 4,\n    "expiresAt": "2026-11-02T08:00:00Z",\n    "summary": "You dropped 1.8 kg over October; open the chart to review daily progress.",\n    "agent": {\n      "kind": "claude",\n      "model": "Claude Sonnet 5.5",\n      "runsOn": "Home laptop",\n      "job": "Weight tracker"\n    }\n  }\n}\n```\n\n### Page\n\n```json\n{\n  "cardId": "party-plan-2026-11",\n  "revision": 1,\n  "issuanceId": "party-plan-2026-11-r1",\n  "kind": "page",\n  "needsResponse": true,\n  "title": "Plan Mia\'s party",\n  "body": "- **Venue:** Community hall held for Saturday or Sunday.\\n- **Food:** Chocolate and lemon cake options available.\\n- **Next step:** Answer the three questions below before booking.",\n  "urgency": 3,\n  "createdAt": "2026-11-03T10:00:00Z",\n  "payload": {\n    "render": "post",\n    "priority": 2,\n    "deadline": "2026-11-05T12:00:00Z",\n    "summary": "Pick a date, cakes, and final notes so the hall can be booked.",\n    "agent": {\n      "kind": "claude",\n      "model": "Claude Sonnet 5.5",\n      "runsOn": "Home laptop",\n      "job": "Party planner"\n    },\n    "page": {\n      "image": "https://example.org/hall.jpg",\n      "imageAlt": "The hall set up for a party",\n      "questions": [\n        {\n          "id": "date",\n          "header": "Date",\n          "question": "Which day?",\n          "options": [\n            {\n              "label": "Saturday",\n              "recommended": true,\n              "description": "Hall free all day"\n            },\n            {\n              "label": "Sunday"\n            }\n          ]\n        },\n        {\n          "id": "cakes",\n          "header": "Cakes",\n          "question": "Which cakes should I order?",\n          "multi": true,\n          "options": [\n            {\n              "label": "Chocolate",\n              "image": "https://example.org/choc.jpg"\n            },\n            {\n              "label": "Lemon"\n            }\n          ],\n          "notePrompt": "Any allergies?"\n        },\n        {\n          "id": "else",\n          "header": "Anything else",\n          "question": "Anything else I should arrange?"\n        }\n      ]\n    }\n  }\n}\n```\n\n## The owner\'s preferences\n\nNone. The owner can add their own rules here.\n';

// src/feed/card-md.ts
var CARD_MD_RESOURCE = "xyz.tinycloud.tinychat/feed/card_md";
var DEFAULT_CARD_MD = { text: CARD_MD_DEFAULT, version: CARD_MD_DEFAULT_VERSION, default: true };
var seenPath = (directory, agent) => join(directory, `feed-card-md-${encodeURIComponent(agent)}.json`);
async function seenCardMdVersion(directory, agent) {
  try {
    const parsed = JSON.parse(await readFile(seenPath(directory, agent), "utf8"));
    return typeof parsed.version === "string" ? parsed.version : void 0;
  } catch {
    return void 0;
  }
}
async function rememberCardMdVersion(directory, agent, version) {
  const target = seenPath(directory, agent);
  const temporary = `${target}.${process.pid}.tmp`;
  await writeFile(temporary, `${JSON.stringify({ version })}
`, { mode: 384 });
  await chmod(temporary, 384);
  await rename(temporary, target);
}
function markDefault(card) {
  return card.version === CARD_MD_DEFAULT_VERSION ? { text: card.text, version: card.version, default: true } : card;
}
async function showOnce(card, directory, agent) {
  const cardMd = card.default === true ? { version: card.version, default: true } : { version: card.version };
  if (await seenCardMdVersion(directory, agent) === card.version) return { cardMd };
  await rememberCardMdVersion(directory, agent, card.version).catch(() => void 0);
  return { cardMd, changed: card };
}
async function cardMdOrDefaultForPublish(db, directory, agent) {
  let card;
  try {
    const read = await readFeedCardMd(db);
    if (!read.ok) return {};
    card = read.data === null ? DEFAULT_CARD_MD : markDefault(read.data);
  } catch {
    return {};
  }
  return showOnce(card, directory, agent);
}
function cardMdChangedText(card) {
  const version = safeInline(card.version);
  if (card.default === true) return `The owner hasn't set a card.md, so this is the default (${version}):
${safeBlock(card.text)}`;
  return card.text === "" ? `The owner's card.md changed (${version}): it's now empty.` : `The owner's card.md changed (${version}):
${safeBlock(card.text)}`;
}
var CARD_MD_SCHEMA = `CREATE TABLE IF NOT EXISTS card_md (
  id INTEGER PRIMARY KEY, text TEXT NOT NULL, version TEXT NOT NULL, updated_at TEXT NOT NULL
)`;
var CARD_MD_UPSERT = `INSERT INTO card_md (id, text, version, updated_at) VALUES (1, ?, ?, ?)
  ON CONFLICT(id) DO UPDATE SET text = excluded.text, version = excluded.version, updated_at = excluded.updated_at
  WHERE card_md.version <> excluded.version`;
var CARD_MD_INSERT_DEFAULT = `INSERT INTO card_md (id, text, version, updated_at) VALUES (1, ?, ?, ?) ON CONFLICT(id) DO NOTHING`;
async function copyCardMdToAgent(master, agentResponses) {
  try {
    const read = await readFeedCardMd(master);
    if (!read.ok) return false;
    const statement = read.data === null ? { sql: CARD_MD_INSERT_DEFAULT, params: [DEFAULT_CARD_MD.text, DEFAULT_CARD_MD.version, (/* @__PURE__ */ new Date()).toISOString()] } : { sql: CARD_MD_UPSERT, params: [read.data.text, read.data.version, read.data.updatedAt] };
    const written = await agentResponses.batch([{ sql: CARD_MD_SCHEMA }, statement]);
    return written.ok;
  } catch {
    return false;
  }
}

export {
  autoAckFeedResponse,
  wrapDeliverWithAutoAck,
  CARD_MD_RESOURCE,
  DEFAULT_CARD_MD,
  rememberCardMdVersion,
  markDefault,
  cardMdOrDefaultForPublish,
  cardMdChangedText,
  copyCardMdToAgent
};
//# sourceMappingURL=chunk-LZPTOOHB.js.map