import { afterEach, expect, test } from "bun:test";
import { mkdtempSync, readFileSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { feedCardSchema } from "@tinycloud/sdk-services/feed";
import type { FeedResponse } from "@tinycloud/sdk-services/feed";
import { runFeedRunner } from "./runner.js";
import { buildFeedWebhookEnvelope } from "./webhook.js";

const directories: string[] = [];
afterEach(() => { for (const dir of directories.splice(0)) rmSync(dir, { recursive: true, force: true }); });

// An answer to a "Request edits" choice: the choice and the owner's edited words.
const edited: FeedResponse = {
  responseId: "resp-edited-01", sequence: 7, cardId: "card-edited-01", revision: 1, issuanceId: "issuance-edited-01",
  kind: "answer", choiceId: "request-edits", text: "Shipped the sync engine.\nThanks, everyone.", createdAt: "2026-12-03T12:00:00Z",
};

test("feed publish keeps an editable choice's edit settings on the card", () => {
  const card = feedCardSchema.parse({
    cardId: "card-edited-01", revision: 1, issuanceId: "issuance-edited-01", kind: "decision", needsResponse: true,
    title: "Post this?", body: "Draft post", urgency: 1, createdAt: "2026-12-03T11:00:00Z",
    choices: [{ id: "post", label: "Post it" }, { id: "request-edits", label: "Request edits", edit: { prefill: "Draft post", maxLength: 280 } }],
  });
  expect(card.choices?.[1]?.edit).toEqual({ prefill: "Draft post", maxLength: 280 });
});

test("the runner receives the edited text with the choice on stdin", async () => {
  const dir = mkdtempSync(join(tmpdir(), "tc2205-edited-runner-"));
  directories.push(dir);
  const out = join(dir, "stdin.json");
  const script = `let d="";process.stdin.on("data",(c)=>d+=c);process.stdin.on("end",()=>{require("node:fs").writeFileSync(${JSON.stringify(out)},d)});`;
  expect(await runFeedRunner([process.execPath, "-e", script], edited)).toBe("delivered");
  expect(JSON.parse(readFileSync(out, "utf8"))).toMatchObject({ choiceId: "request-edits", text: edited.text });
});

test("the webhook envelope carries the edited text with the choice", () => {
  expect(buildFeedWebhookEnvelope(edited).data).toMatchObject({ choiceId: "request-edits", text: edited.text });
});
