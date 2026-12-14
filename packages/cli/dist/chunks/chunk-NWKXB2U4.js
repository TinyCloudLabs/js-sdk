import {
  safeBlock,
  safeInline
} from "./chunk-QMWSDNPC.js";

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
var CARD_MD_DEFAULT_VERSION = "ce089aab8391";
var CARD_MD_DEFAULT = `# card.md

How cards are made for this Feed. Every agent that posts here reads this before its first card. The owner can change it at any time; when it changes, follow the new version.

## Writing a card

1. Plain words first. Write for the owner, not for another agent: no code names, file paths or ids in the text.
2. Start with a short post: what happened, in one or two sentences. Put it in \`payload.summary\`, and don't repeat the title.
3. When the owner has to do something, give numbered steps, one action per step.
4. When you ask for access, name the exact thing and the limit: which data or app, what you will do with it (read, or read and change), and for how long. Never ask for more than the task needs.
5. One card per thing. Don't edit a card to show progress: post a new update.
6. On every card, set \`payload.priority\` (0 is the most urgent, 5 is routine news) and \`payload.agent\`. When anything has a date, set \`payload.deadline\` and \`payload.expiresAt\`.

## Card kinds

- **Decision**: the owner picks one of two to four. The options go in \`choices\`, as \`{"id", "label"}\` (not \`options\`). Add \`payload.brief\` with the sections Background, Why now, If you don't answer, The options and Recommendation.
- **Update**: news that needs no answer. \`needsResponse\` is \`false\` and there are no \`choices\`. To point at a web page, set \`payload.render\` to \`link\` and add \`payload.url\`.
- **Page**: several questions at once, with something to look at. It needs both \`payload.page.image\` (a public \`https://\` image) and \`payload.page.questions\`. Without both, the Feed shows a plain card and none of your questions.

## What publishing checks

\`feed publish\` checks only the outer card. It never checks \`payload\`, and it drops any other top-level field without saying so: \`priority\` belongs in \`payload.priority\`. Copy the shapes below.

## Known-good cards

### Decision

\`\`\`json
{
  "cardId": "weight-goal-2026-11",
  "revision": 1,
  "issuanceId": "weight-goal-2026-11-r1",
  "kind": "decision",
  "needsResponse": true,
  "title": "New weekly goal?",
  "body": "You were under 82 kg all week. I suggest 81.5 kg for next week.",
  "choices": [
    {
      "id": "lower",
      "label": "81.5 kg"
    },
    {
      "id": "keep",
      "label": "Keep 82 kg"
    }
  ],
  "urgency": 2,
  "createdAt": "2026-11-03T09:00:00Z",
  "payload": {
    "render": "post",
    "priority": 3,
    "deadline": "2026-11-08T18:00:00Z",
    "expiresAt": "2026-11-09T00:00:00Z",
    "summary": "Lower next week's goal to 81.5 kg, or keep 82 kg?",
    "agent": {
      "kind": "claude",
      "model": "Claude Sonnet 5.5",
      "runsOn": "Home laptop",
      "job": "Weight tracker"
    },
    "brief": {
      "title": "Next week's weight goal",
      "markdown": "## Background\\nYour weekly goal this month is 82 kg. This week's weigh-ins: 81.9, 81.7, 81.6 and 81.4 kg.\\n\\n## Why now\\nI set next week's goal on Sunday evening.\\n\\n## If you don't answer\\nThe goal stays at 82 kg.\\n\\n## The options\\n| | 81.5 kg | Keep 82 kg |\\n|---|---|---|\\n| Change | 0.5 kg lower | None |\\n| Risk | A miss if the week goes badly | You stop making progress |\\n\\n## Recommendation\\n81.5 kg: you were under it on three of four days."
    }
  }
}
\`\`\`

### Update

\`\`\`json
{
  "cardId": "weight-2026-11-03",
  "revision": 1,
  "issuanceId": "weight-2026-11-03-r1",
  "kind": "update",
  "needsResponse": false,
  "title": "New low",
  "body": "81.4 kg this morning, 0.6 kg under your previous best.",
  "urgency": 0,
  "createdAt": "2026-11-03T07:42:10Z",
  "payload": {
    "render": "post",
    "priority": 5,
    "summary": "81.4 kg, a new low.",
    "agent": {
      "kind": "claude",
      "model": "Claude Sonnet 5.5",
      "runsOn": "Home laptop",
      "job": "Weight tracker"
    },
    "source": {
      "label": "Weigh-ins"
    }
  }
}
\`\`\`

### Update with a link

\`\`\`json
{
  "cardId": "weight-report-2026-11",
  "revision": 1,
  "issuanceId": "weight-report-2026-11-r1",
  "kind": "update",
  "needsResponse": false,
  "title": "October report",
  "body": "Your October weigh-ins in one chart: down 1.8 kg over the month.",
  "urgency": 1,
  "createdAt": "2026-11-01T08:00:00Z",
  "payload": {
    "render": "link",
    "url": "https://example.org/weight/october",
    "priority": 4,
    "summary": "October: down 1.8 kg. The chart is one tap away.",
    "agent": {
      "kind": "claude",
      "model": "Claude Sonnet 5.5",
      "runsOn": "Home laptop",
      "job": "Weight tracker"
    }
  }
}
\`\`\`

### Page

\`\`\`json
{
  "cardId": "party-plan-2026-11",
  "revision": 1,
  "issuanceId": "party-plan-2026-11-r1",
  "kind": "page",
  "needsResponse": true,
  "title": "Plan for Mia's party",
  "body": "I found the hall and two cakes. Three things to settle before I book.",
  "urgency": 3,
  "createdAt": "2026-11-03T10:00:00Z",
  "payload": {
    "render": "post",
    "priority": 2,
    "deadline": "2026-11-05T12:00:00Z",
    "summary": "Pick a date, cakes and anything else before I book the hall.",
    "agent": {
      "kind": "claude",
      "model": "Claude Sonnet 5.5",
      "runsOn": "Home laptop",
      "job": "Party planner"
    },
    "page": {
      "image": "https://example.org/hall.jpg",
      "imageAlt": "The hall set up for a party",
      "questions": [
        {
          "id": "date",
          "header": "Date",
          "question": "Which day?",
          "options": [
            {
              "label": "Saturday",
              "recommended": true,
              "description": "Hall free all day"
            },
            {
              "label": "Sunday"
            }
          ]
        },
        {
          "id": "cakes",
          "header": "Cakes",
          "question": "Which cakes should I order?",
          "multi": true,
          "options": [
            {
              "label": "Chocolate",
              "image": "https://example.org/choc.jpg"
            },
            {
              "label": "Lemon"
            }
          ],
          "notePrompt": "Any allergies?"
        },
        {
          "id": "else",
          "header": "Anything else",
          "question": "Anything else I should arrange?"
        }
      ]
    }
  }
}
\`\`\`

## The owner's preferences

None. The owner can add their own rules here.
`;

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
//# sourceMappingURL=chunk-NWKXB2U4.js.map