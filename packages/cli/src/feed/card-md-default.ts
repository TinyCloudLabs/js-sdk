/**
 * The card.md the Feed gives every agent until its owner changes it. The text is byte for byte the Feed's own default,
 * and card-md-default.test.ts pins its version, which the Feed pins too: change both together.
 */
export const CARD_MD_DEFAULT_VERSION = "edd58e7f7603";

export const CARD_MD_DEFAULT = `# card.md

How cards are made for this Feed. Every agent that posts here reads this before its first card. The owner can change it at any time; when it changes, follow the new version.

## Writing a card

1. Plain words first, takeaway at the top. Write for the owner, not for another agent: never put issue ids (\`TC-1234\`), pull-request numbers (\`#123\`), commit hashes, code names, or file paths in the title or opening line (for example: \`"Agent sandbox optimization updates are rebased and pending build"\`). Put technical references at the bottom or in the brief.
2. Every card stands alone. Start with one plain sentence in \`payload.summary\` explaining what this is and why it matters without assuming the owner remembers an earlier card or thread, and don't repeat the title.
3. When the owner has to do something, give numbered steps, one action per step.
4. When you ask for access, name the exact thing and the limit: which data or app, what you will do with it (read, or read and change), and for how long. Never ask for more than the task needs. Put OpenKey approval links directly on a typed \`kind: "approval"\` card (\`approvalType: "openkey"\`, pinned owner, \`expiresAt\` within 24 hours, no \`choices\`) so the owner approves in one tap: never post a two-step card asking the owner to tap a button just to receive a link later.
5. One card per thing. Post a new update for routine progress; publish a new revision of an open card only to reply to a comment or to apply a change the owner asked for in a comment.
6. On every card, set \`payload.priority\` (0 is the most urgent, 5 is routine news), \`payload.agent\`, and \`payload.expiresAt\`. Transient \`kind: "update"\` status or wait cards must expire the same day (\`payload.expiresAt\` within 24 hours, or when the wait ends) so they leave the Feed on time; never set them to 7 days. Decisions with a due date also set \`payload.deadline\`.

## Replying to comments

1. Answer every comment inline in \`payload.replies\` as \`{"text", "at", "replyTo": "<responseId>"}\` (or with \`tinycloud feed reply\`), using the next \`revision\`, a new \`issuanceId\`, and the comment's exact \`responseId\` (never prefixed). Keep every earlier reply unchanged and in order. Write \`text\` in plain words, up to 2,500 characters. Links are allowed; \`**bold**\`, headings, and other markdown show as typed. Never include private keys, API tokens, or share links carrying \`#\` fragments.
2. Never edit a card silently after a comment. When a comment changes the title, body, brief, or choices, publish the new revision carrying forward every prior \`payload.replies\` entry and appending a reply with \`"replyTo": "<responseId>"\` and \`"revisedCard": true\` (or with \`tinycloud feed publish --in-reply-to <responseId> --reply "..."\`), explaining in one plain sentence what changed.
3. Keep \`payload.render\` unchanged when adding replies (\`post\`, \`page\`, and \`link\` cards all support \`payload.replies\` directly; \`render: "thread"\` stays accepted on a post's first reply for compatibility with \`tinycloud-feed\` 0.4.4 section 7 without breaking \`link\` or \`page\` cards).
4. Keep your reply in \`payload.replies\`, not pasted into the top of \`body\` or \`brief\`. The Feed links your update to the comment automatically.
5. Acknowledge a comment once you have read it, even when the card needs no change, and never reply to owner actions (\`Drop\`, \`Acknowledge\`, \`Ask me later\`).

## Card kinds

- **Decision**: the owner picks one of two to four. The options go in \`choices\`, as \`{"id", "label"}\` (not \`options\`). Add \`payload.brief\` with the sections Background, Why now, If you don't answer, The options and Recommendation.
- **Update**: news that needs no answer. \`needsResponse\` is \`false\` and there are no \`choices\`. Transient status or wait updates set same-day \`payload.expiresAt\` (within 24 hours, or when the wait ends) so they auto-hide on time without needing manual \`Acknowledge\`. To point at a web page, set \`payload.render\` to \`link\` and add \`payload.url\`.
- **Approval (OpenKey)**: one-tap access requests use a typed \`kind: "approval"\` card (\`approvalType: "openkey"\`, pinned owner, \`expiresAt\` within 24 hours, no \`choices\`) with the OpenKey approval link directly on the card, never a two-step card asking for a link later.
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
    "expiresAt": "2026-11-03T23:59:59Z",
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
    "expiresAt": "2026-11-02T08:00:00Z",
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
