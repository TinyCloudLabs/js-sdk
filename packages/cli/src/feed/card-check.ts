import { FEED_REPLY_TEXT_MAX, feedCardSchema } from "@tinycloud/sdk-services/feed";
import type { FeedCard } from "@tinycloud/sdk-services/feed";
import { ExitCode } from "../config/constants.js";
import { CLIError } from "../output/errors.js";

/** One thing `feed publish` noticed about a card it published. The card is stored either way. */
export interface FeedCardWarning {
  /** The card field the warning is about, e.g. `payload.page.image`. */
  field: string;
  /** A full sentence, starting "published, but". */
  message: string;
}

/** Top-level fields a card keeps; the card schema drops every other one without saying so. */
const CARD_FIELDS: Record<string, true> = {
  cardId: true, revision: true, issuanceId: true, kind: true, needsResponse: true, title: true, body: true,
  choices: true, urgency: true, createdAt: true, payload: true,
};
const CHOICE_FIELDS: Record<string, true> = { id: true, label: true, edit: true };
/** The renders the Feed draws; any other `payload.render` is drawn as a post. */
export const FEED_RENDERS = ["post", "image", "thread", "article", "link"] as const;
const PRIORITY_MIN = 0;
const PRIORITY_MAX = 5;
const BRIEF_TITLE_MAX = 200;
/** What Home keeps of a brief: markdown up to 100,000 characters, or a .md or .html page on its own origin (a path here). */
const BRIEF_MARKDOWN_MAX = 100_000;
const BRIEF_URL_MAX = 2048;
const BRIEF_PAGE_PATH = /^\/(?!\/)[^?#]*\.(md|markdown|html?)(?:[?#].*)?$/i;

/** Fields the Feed reads from `payload`, which authors often put at the top level by mistake. */
const PAYLOAD_FIELDS: Record<string, true> = {
  summary: true, agent: true, brief: true, render: true, url: true, deadline: true, expiresAt: true, page: true,
  image: true, body: true, source: true, report: true, project: true, replies: true,
};
const REPLY_FIELDS: Record<string, true> = {
  id: true, text: true, at: true, replyTo: true, revisedCard: true, revision: true,
};

function record(value: unknown): Record<string, unknown> | undefined {
  return value !== null && typeof value === "object" && !Array.isArray(value) ? value as Record<string, unknown> : undefined;
}

function show(value: unknown): string {
  const text = JSON.stringify(value) ?? String(value);
  return text.length > 40 ? `${text.slice(0, 37)}...` : text;
}

function droppedHint(key: string): string {
  if (key === "priority") return "put it in payload.priority, a whole number from 0 to 5";
  if (key === "options") return "decisions list their options in choices, as {\"id\", \"label\"}";
  if (Object.hasOwn(PAYLOAD_FIELDS, key)) return `put it in payload.${key}`;
  return "put it in payload to keep it";
}

function filled(value: unknown): value is string {
  return typeof value === "string" && value.trim() !== "";
}

function shownMarkdown(value: unknown): boolean {
  return filled(value) && value.length <= BRIEF_MARKDOWN_MAX;
}

function shownBriefPage(value: unknown): boolean {
  return typeof value === "string" && value.length <= BRIEF_URL_MAX && BRIEF_PAGE_PATH.test(value);
}

/**
 * Warnings for a card that parsed and was stored: things the Feed will not draw the way the author probably meant.
 * `raw` is the card as the author wrote it (the schema has already dropped unknown fields from the stored copy).
 * Warnings never change what is published.
 */
export function checkFeedCard(raw: unknown): FeedCardWarning[] {
  const card = record(raw);
  if (!card) return [];
  const warnings: FeedCardWarning[] = [];
  const warn = (field: string, message: string) => warnings.push({ field, message: `published, but ${message}` });

  for (const key of Object.keys(card)) {
    if (!Object.hasOwn(CARD_FIELDS, key)) warn(key, `${key} is not a card field and was dropped: ${droppedHint(key)}`);
  }
  if (Array.isArray(card.choices)) {
    card.choices.forEach((choice, index) => {
      for (const key of Object.keys(record(choice) ?? {})) {
        if (!Object.hasOwn(CHOICE_FIELDS, key)) warn(`choices[${index}].${key}`, `choices[${index}].${key} is not a choice field and was dropped: a choice keeps only id, label and edit`);
      }
    });
  }

  const payload = record(card.payload) ?? {};

  if (payload.priority !== undefined) {
    const { priority } = payload;
    if (typeof priority !== "number" || !Number.isInteger(priority) || priority < PRIORITY_MIN || priority > PRIORITY_MAX) {
      warn("payload.priority", `payload.priority must be a whole number from ${PRIORITY_MIN} to ${PRIORITY_MAX} (got ${show(priority)}); Home ignores it`);
    }
  }

  if (payload.render !== undefined && !(FEED_RENDERS as readonly unknown[]).includes(payload.render)) {
    warn("payload.render", `payload.render ${show(payload.render)} is not a known render (${FEED_RENDERS.join(", ")}); Home shows it as a post`);
  } else if (payload.render === "link" && card.kind !== "update") {
    warn("payload.render", 'payload.render "link" is only for update cards; Home shows it as a post on other kinds');
  }

  if (payload.url !== undefined) {
    let httpsOk = false;
    if (typeof payload.url === "string" && payload.url.trim() !== "") {
      try {
        httpsOk = new URL(payload.url).protocol === "https:";
      } catch {
        httpsOk = false;
      }
    }
    if (!httpsOk) {
      warn("payload.url", "payload.url must be an https:// URL; Home will not open any other");
    }
  }

  if (card.kind === "page" || payload.page !== undefined) {
    const plain = "Home will show this as a plain card:";
    const page = record(payload.page);
    if (!page) {
      warn("payload.page", `${plain} payload.page is ${payload.page === undefined ? "missing" : "not an object"}`);
    } else {
      if (typeof page.image !== "string") {
        warn("payload.page.image", `${plain} payload.page.image is ${page.image === undefined ? "missing" : "not a string"}`);
      } else if (!page.image.startsWith("https://")) {
        warn("payload.page.image", "payload.page.image must be a public https:// image URL; Home cannot load any other");
      }
      if (!Array.isArray(page.questions)) {
        warn("payload.page.questions", `${plain} payload.page.questions is ${page.questions === undefined ? "missing" : "not a list"}`);
      } else {
        page.questions.forEach((question, index) => {
          const entry = record(question);
          if (!entry || !filled(entry.id) || !filled(entry.question)) {
            warn(`payload.page.questions[${index}]`, `Home may not draw this page: payload.page.questions[${index}] needs a text id and a text question`);
          }
        });
      }
    }
  }

  if (card.kind === "decision") {
    const brief = record(payload.brief);
    if (payload.brief === undefined) {
      warn("payload.brief", "this decision has no brief: payload.brief is missing");
    } else if (!brief || !filled(brief.title) || brief.title.length > BRIEF_TITLE_MAX || !(shownMarkdown(brief.markdown) || shownBriefPage(brief.url))) {
      warn("payload.brief", `Home will not show this decision's brief: payload.brief needs a title (at most ${BRIEF_TITLE_MAX} characters) and either markdown (at most ${BRIEF_MARKDOWN_MAX} characters) or a url that is a path on the Feed's own origin ending .md or .html, such as /briefs/x.md`);
    }
  }

  if (payload.replies !== undefined) {
    if (!Array.isArray(payload.replies)) {
      warn("payload.replies", "Home will ignore replies: payload.replies is not a list");
    } else {
      payload.replies.forEach((item, index) => {
        const entry = record(item);
        const prefix = `payload.replies[${index}]`;
        if (!entry) {
          warn(prefix, `Home will skip ${prefix}: each reply must be an object with text`);
          return;
        }
        for (const key of Object.keys(entry)) {
          if (!Object.hasOwn(REPLY_FIELDS, key)) {
            warn(`${prefix}.${key}`, `${prefix}.${key} is ignored by Home (allowed fields: id, text, at, replyTo, revisedCard, revision)`);
          }
        }
        if (typeof entry.text !== "string" || entry.text.trim() === "") {
          warn(`${prefix}.text`, `Home will skip ${prefix}: text must be a non-empty string`);
        } else if (entry.text.trim().length > FEED_REPLY_TEXT_MAX) {
          warn(`${prefix}.text`, `${prefix}.text exceeds ${FEED_REPLY_TEXT_MAX} characters`);
        }
        if (entry.at !== undefined && (typeof entry.at !== "string" || !Number.isFinite(Date.parse(entry.at)))) {
          warn(`${prefix}.at`, `${prefix}.at is not a valid ISO-8601 timestamp`);
        }
        if (entry.replyTo !== undefined) {
          if (typeof entry.replyTo !== "string" || entry.replyTo.trim() === "") {
            warn(`${prefix}.replyTo`, `${prefix}.replyTo must be a non-empty responseId`);
          } else if (entry.replyTo.startsWith("me:")) {
            warn(`${prefix}.replyTo`, `${prefix}.replyTo must be the raw responseId without the 'me:' prefix`);
          }
        }
        if (entry.revisedCard !== undefined && typeof entry.revisedCard !== "boolean") {
          warn(`${prefix}.revisedCard`, `${prefix}.revisedCard must be a boolean`);
        }
        if (entry.revision !== undefined && (typeof entry.revision !== "number" || !Number.isInteger(entry.revision) || entry.revision <= 0)) {
          warn(`${prefix}.revision`, `${prefix}.revision must be a positive whole number`);
        }
      });
    }
  }

  return warnings;
}

/** The failing fields of a card the schema refused, one `field: reason` per issue. */
export function describeCardSchemaError(error: { issues: readonly { path: readonly PropertyKey[]; message: string }[] }): string {
  return error.issues.map((issue) => `${issue.path.length === 0 ? "(card)" : issue.path.map(String).join(".")}: ${issue.message}`).join("; ");
}

/**
 * A card file's text, checked: the card the schema keeps, and the warnings `checkFeedCard` raises for what the author wrote.
 * Throws an INVALID_CARD error that names each failing field and why.
 */
export function prepareFeedCard(text: string): { card: FeedCard; warnings: FeedCardWarning[] } {
  let raw: unknown;
  try {
    raw = JSON.parse(text);
  } catch (error) {
    throw new CLIError("INVALID_CARD", `The card file is not valid JSON: ${error instanceof Error ? error.message : String(error)}`, ExitCode.USAGE_ERROR);
  }
  const parsed = feedCardSchema.safeParse(raw);
  if (!parsed.success) {
    throw new CLIError("INVALID_CARD", `The card is not valid, nothing was published. ${describeCardSchemaError(parsed.error)}`, ExitCode.USAGE_ERROR);
  }
  return { card: parsed.data, warnings: checkFeedCard(raw) };
}
