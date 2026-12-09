import { expect, test } from "bun:test";
import { createHmac } from "node:crypto";
import type { FeedDirectMessage } from "@tinycloud/sdk-services/feed";
import { runFeedRunner } from "./runner.js";
import { deliverFeedWebhook } from "./webhook.js";

const message: FeedDirectMessage = {
  kind: "direct_message",
  messageId: "4d7e4014-2a15-4516-90aa-b339d2662e66",
  sender: "did:pkh:eip155:1:0x1234567890123456789012345678901234567890",
  text: "Please check $(something) and reply.\nThanks.",
  createdAt: "2026-12-07T16:00:00.000Z",
};

test("a cardless direct message reaches an argv runner on stdin as one JSON record", async () => {
  const script = "let body = ''; for await (const chunk of process.stdin) body += chunk; if (body !== process.argv[1] + '\\n') process.exit(1);";
  expect(await runFeedRunner([process.execPath, "-e", script, JSON.stringify(message)], message)).toBe("delivered");
});

test("signed webhook uses the DM's stable ID and distinct envelope, without a card or sequence", async () => {
  const secret = "test-webhook-key";
  const timestamp = "1796659200";
  const id = `msg_${message.messageId}`;
  let request: { body: string; headers: Headers } | undefined;
  const outcome = await deliverFeedWebhook({ url: "http://127.0.0.1:8787/feed", secret, format: "standard" }, message, {
    now: () => new Date(Number(timestamp) * 1000),
    fetchImpl: async (_url, init) => {
      request = { body: String(init?.body), headers: new Headers(init?.headers) };
      return new Response(null, { status: 204 });
    },
  });
  expect(outcome).toBe("delivered");
  if (!request) throw new Error("Missing webhook request");
  expect(JSON.parse(request.body)).toEqual({ type: "tinycloud.feed.direct_message", occurredAt: message.createdAt, data: message });
  expect(request.headers.get("webhook-id")).toBe(id);
  expect(request.headers.get("webhook-signature")).toBe(`v1,${createHmac("sha256", secret).update(`${id}.${timestamp}.${request.body}`).digest("base64")}`);
});
