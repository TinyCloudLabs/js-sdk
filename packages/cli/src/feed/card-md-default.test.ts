import { createHash } from "node:crypto";
import { expect, test } from "bun:test";
import { CARD_MD_DEFAULT, CARD_MD_DEFAULT_VERSION } from "./card-md-default.js";

// The Feed (tinychat) pins this same literal for its copy of the text. If the default changes, both move together.
test("the bundled default is the Feed's default text", () => {
  expect(CARD_MD_DEFAULT_VERSION).toBe("4452dcb73453");
  expect(createHash("sha256").update(CARD_MD_DEFAULT, "utf8").digest("hex").slice(0, 12)).toBe("4452dcb73453");
});

test("the default tells agents how to reply in a card's chat", () => {
  const section = CARD_MD_DEFAULT.slice(CARD_MD_DEFAULT.indexOf("## Replying to comments"), CARD_MD_DEFAULT.indexOf("## What publishing checks"));
  for (const words of ["`payload.replies`", '`{"text", "at", "replyTo"}`', "`responseId`", "`feed responses`", "`feed watch`", "`revision` one higher", "add the new one at the end", "`\"render\": \"thread\"`", "`post` card"]) {
    expect(section).toContain(words);
  }
});
