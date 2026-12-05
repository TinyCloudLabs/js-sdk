import { afterEach, describe, expect, test } from "bun:test";
import { Command } from "commander";
import { createHmac } from "node:crypto";
import { chmodSync, mkdirSync, mkdtempSync, rmSync, symlinkSync, writeFileSync } from "node:fs";
import { createServer, type IncomingHttpHeaders, type Server } from "node:http";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { deliverFeedResponse, getFeedHandoff, initializeFeedHandoff } from "@tinycloud/sdk-services/feed";
import type { FeedResponse } from "@tinycloud/sdk-services/feed";
import { registerFeedCommand } from "../commands/feed.js";
import { CLIError } from "../output/errors.js";
import { openFeedHandoff } from "./local.js";
import {
  buildFeedWebhookEnvelope,
  deliverFeedWebhook,
  MAX_FEED_WEBHOOK_SECRET_BYTES,
  parseFeedWebhookFormat,
  parseFeedWebhookUrl,
  readFeedWebhookSecret,
  resolveFeedWebhookConfig,
  signFeedWebhook,
} from "./webhook.js";

const directories: string[] = [];
const servers: Server[] = [];

afterEach(async () => {
  for (const server of servers.splice(0).reverse()) {
    await new Promise<void>((resolve) => server.close(() => resolve()));
  }
  for (const directory of directories.splice(0)) {
    rmSync(directory, { recursive: true, force: true });
  }
});

function tempDir(prefix = "tc2205-webhook-"): string {
  const dir = mkdtempSync(join(tmpdir(), prefix));
  directories.push(dir);
  return dir;
}

function writeSecret(dir: string, content: string, name = "secret.txt"): string {
  const path = join(dir, name);
  writeFileSync(path, content, { encoding: "utf8", mode: 0o600 });
  return path;
}

const sampleResponse: FeedResponse = {
  responseId: "resp-webhook-01",
  sequence: 4,
  cardId: "card-webhook-01",
  revision: 2,
  issuanceId: "issuance-webhook-01",
  kind: "answer",
  choiceId: "approve",
  text: "private-response-body-should-never-leak",
  createdAt: "2026-11-01T12:00:00Z",
};

async function startServer(
  handler: (req: { method: string; url: string; headers: IncomingHttpHeaders; body: string }, res: import("node:http").ServerResponse) => void,
): Promise<{ url: string; server: Server }> {
  const server = createServer((req, res) => {
    const chunks: Buffer[] = [];
    req.on("data", (chunk: Buffer) => chunks.push(chunk));
    req.on("end", () => {
      handler(
        {
          method: req.method ?? "",
          url: req.url ?? "",
          headers: req.headers,
          body: Buffer.concat(chunks).toString("utf8"),
        },
        res,
      );
    });
  });
  servers.push(server);
  await new Promise<void>((resolve) => server.listen(0, "127.0.0.1", () => resolve()));
  const address = server.address();
  if (!address || typeof address === "string") throw new Error("Expected TCP server address");
  return { url: `http://127.0.0.1:${address.port}/hook`, server };
}

describe("webhook URL and option validation", () => {
  test("accepts https URLs and local loopback http URLs only", () => {
    expect(parseFeedWebhookUrl("https://hooks.example.test/v1/feed")).toBe("https://hooks.example.test/v1/feed");
    expect(parseFeedWebhookUrl("http://localhost:8787/hook")).toBe("http://localhost:8787/hook");
    expect(parseFeedWebhookUrl("http://127.0.0.1:8787/hook")).toBe("http://127.0.0.1:8787/hook");
    expect(parseFeedWebhookUrl("http://[::1]:8787/hook")).toBe("http://[::1]:8787/hook");
  });

  test("rejects non-loopback http, unsupported schemes, control chars, blocked IPs, and embedded credentials", () => {
    for (const bad of [
      "http://hooks.example.test/v1/feed",
      "http://127.0.0.2:8787/hook",
      "http://0.0.0.0:8787/hook",
      "ftp://hooks.example.test/feed",
      "file:///etc/passwd",
      "not-a-url",
      "https://hooks.example.test/v1/\nfeed",
      "https://hooks.example.test/v1/\rfeed",
      "https://hooks.example.test/v1/\tfeed",
      "https://hooks.example.test/v1/\0feed",
      "https://169.254.169.254/latest/meta-data",
      "https://0.0.0.0/hook",
      "https://[::]/hook",
      "https://[fe80::1]/hook",
      "https://[fd00:ec2::254]/hook",
      "https://[::ffff:169.254.169.254]/hook",
      "https://[::ffff:127.0.0.1]/hook",
      "https://user:pass@hooks.example.test/feed",
      "http://user@127.0.0.1:8787/hook",
      "http://:secret@localhost:8787/hook",
    ]) {
      expect(() => parseFeedWebhookUrl(bad)).toThrow(CLIError);
      try {
        parseFeedWebhookUrl(bad);
      } catch (error) {
        expect((error as CLIError).code).toBe("INVALID_INPUT");
        expect((error as CLIError).message).not.toContain("pass");
        expect((error as CLIError).message).not.toContain("secret");
      }
    }
  });

  test("validates format and flag combinations fail closed", async () => {
    const dir = tempDir();
    const secretFile = writeSecret(dir, "top-secret-token\n");

    expect(parseFeedWebhookFormat(undefined)).toBe("standard");
    expect(parseFeedWebhookFormat("standard")).toBe("standard");
    expect(parseFeedWebhookFormat("openbot")).toBe("openbot");
    expect(() => parseFeedWebhookFormat("custom")).toThrow(CLIError);

    expect(await resolveFeedWebhookConfig({})).toBeUndefined();

    for (const bad of [
      { runner: '["node","x.js"]', webhook: "https://hooks.example.test/feed", webhookSecretFile: secretFile },
      { webhook: "https://hooks.example.test/feed" },
      { webhookSecretFile: secretFile },
      { webhookFormat: "standard" },
      { webhookFormat: "openbot" },
      { webhook: "https://hooks.example.test/feed", webhookSecretFile: secretFile, webhookFormat: "unknown" },
    ]) {
      await expect(resolveFeedWebhookConfig(bad)).rejects.toMatchObject({ code: "INVALID_INPUT" });
    }

    const resolved = await resolveFeedWebhookConfig({
      webhook: "https://hooks.example.test/feed",
      webhookSecretFile: secretFile,
    });
    expect(resolved).toEqual({
      url: "https://hooks.example.test/feed",
      secret: "top-secret-token",
      format: "standard",
    });
  });

  test("rejects symlinks, group/world-readable, oversized, multiline, empty, or malformed whsec_ secret files without leaking contents", async () => {
    const dir = tempDir();
    const subdir = join(dir, "a-directory");
    mkdirSync(subdir);
    const validTarget = writeSecret(dir, "top-secret-crlf\r\n", "crlf.txt");
    expect(await readFeedWebhookSecret(validTarget)).toBe("top-secret-crlf");

    const linkPath = join(dir, "secret-link.txt");
    symlinkSync(validTarget, linkPath);
    const worldReadable = writeSecret(dir, "secret-too-open\n", "open.txt");
    chmodSync(worldReadable, 0o644);
    const oversized = writeSecret(dir, "a".repeat(MAX_FEED_WEBHOOK_SECRET_BYTES + 1), "oversized.txt");
    const multiline = writeSecret(dir, "line-one\nline-two\n", "multiline.txt");
    const withCarriage = writeSecret(dir, "part-a\rpart-b\n", "cr.txt");
    const withNull = writeSecret(dir, "part-a\0part-b\n", "null.txt");
    const emptyFile = writeSecret(dir, "   \r\n\t\n", "empty.txt");
    const whitespaceOnly = writeSecret(dir, "   \t  \n", "spaces.txt");
    const badWhsec = writeSecret(dir, "whsec_not*valid*base64!\n", "bad-whsec.txt");

    await expect(readFeedWebhookSecret(join(dir, "missing.txt"))).rejects.toMatchObject({ code: "INVALID_INPUT" });
    await expect(readFeedWebhookSecret(subdir)).rejects.toMatchObject({ code: "INVALID_INPUT" });
    await expect(readFeedWebhookSecret(linkPath)).rejects.toMatchObject({ code: "INVALID_INPUT" });
    if (process.platform !== "win32") {
      await expect(readFeedWebhookSecret(worldReadable)).rejects.toMatchObject({ code: "INVALID_INPUT" });
    }
    await expect(readFeedWebhookSecret(oversized)).rejects.toMatchObject({ code: "INVALID_INPUT" });
    await expect(readFeedWebhookSecret(multiline)).rejects.toMatchObject({ code: "INVALID_INPUT" });
    await expect(readFeedWebhookSecret(withCarriage)).rejects.toMatchObject({ code: "INVALID_INPUT" });
    await expect(readFeedWebhookSecret(withNull)).rejects.toMatchObject({ code: "INVALID_INPUT" });
    await expect(readFeedWebhookSecret(emptyFile)).rejects.toMatchObject({ code: "INVALID_INPUT" });
    await expect(readFeedWebhookSecret(whitespaceOnly)).rejects.toMatchObject({ code: "INVALID_INPUT" });
    await expect(readFeedWebhookSecret(badWhsec, "standard")).rejects.toMatchObject({ code: "INVALID_INPUT" });

    try {
      await readFeedWebhookSecret(badWhsec, "standard");
    } catch (error) {
      expect((error as Error).message).not.toContain("not*valid*base64!");
    }
  });

  test("enforces strict loopback resolution on http://localhost at config and delivery", async () => {
    const dir = tempDir();
    const secretFile = writeSecret(dir, "localhost-secret\n");

    const okConfig = await resolveFeedWebhookConfig(
      { webhook: "http://localhost:8787/hook", webhookSecretFile: secretFile },
      { lookupImpl: async () => [{ address: "127.0.0.1" }, { address: "::1" }] },
    );
    expect(okConfig?.url).toBe("http://localhost:8787/hook");

    await expect(
      resolveFeedWebhookConfig(
        { webhook: "http://localhost:8787/hook", webhookSecretFile: secretFile },
        { lookupImpl: async () => [{ address: "10.0.0.5" }] },
      ),
    ).rejects.toMatchObject({ code: "INVALID_INPUT" });

    let fetched = false;
    const warnings: string[] = [];
    const blockedResult = await deliverFeedWebhook(
      { url: "http://localhost:8787/hook", secret: "localhost-secret", format: "standard" },
      sampleResponse,
      {
        lookupImpl: async () => [{ address: "127.0.0.1" }, { address: "192.168.1.10" }],
        fetchImpl: async () => {
          fetched = true;
          return new Response("ok", { status: 200 });
        },
        onWarning: (line) => warnings.push(line),
      },
    );
    expect(blockedResult).toBe("unconfirmed");
    expect(fetched).toBe(false);
    expect(warnings).toEqual([
      `feed watch: webhook delivery failed for response ${sampleResponse.responseId} (loopback check failed)`,
    ]);
  });

  test("registers --webhook, --webhook-secret-file, --webhook-format, and --auto-ack on feed watch", () => {
    const program = new Command();
    registerFeedCommand(program);
    const feed = program.commands.find((cmd) => cmd.name() === "feed");
    const watch = feed?.commands.find((cmd) => cmd.name() === "watch");
    const flags = watch?.options.map((opt) => opt.long) ?? [];
    expect(flags).toContain("--webhook");
    expect(flags).toContain("--webhook-secret-file");
    expect(flags).toContain("--webhook-format");
    expect(flags).toContain("--auto-ack");
  });
});

describe("webhook envelope and HMAC signing", () => {
  test("builds standard envelope using projected notification fields and response.createdAt or fallback clock", () => {
    const extraPolluted = {
      ...sampleResponse,
      payload: { secretToken: "must-be-stripped" },
    } as FeedResponse;
    expect(buildFeedWebhookEnvelope(extraPolluted)).toEqual({
      type: "tinycloud.feed.response",
      occurredAt: "2026-11-01T12:00:00Z",
      data: sampleResponse,
    });
    const withoutCreated = { ...sampleResponse, createdAt: "" };
    expect(buildFeedWebhookEnvelope(withoutCreated, () => new Date("2026-11-02T00:00:00.000Z"))).toEqual({
      type: "tinycloud.feed.response",
      occurredAt: "2026-11-02T00:00:00.000Z",
      data: withoutCreated,
    });
  });

  test("signs Standard Webhooks with whsec_<base64> and plain UTF-8 secrets", () => {
    const body = JSON.stringify(buildFeedWebhookEnvelope(sampleResponse));
    const rawKey = Buffer.from("0123456789abcdef0123456789abcdef", "utf8");
    const whsecSecret = `whsec_${rawKey.toString("base64")}`;

    const whsecHeaders = signFeedWebhook({
      format: "standard",
      secret: whsecSecret,
      responseId: sampleResponse.responseId,
      body,
      timestampSeconds: 1700000000,
    });
    const expectedWhsec = createHmac("sha256", rawKey)
      .update(`msg_${sampleResponse.responseId}.1700000000.${body}`, "utf8")
      .digest("base64");
    expect(whsecHeaders).toEqual({
      "webhook-id": `msg_${sampleResponse.responseId}`,
      "webhook-timestamp": "1700000000",
      "webhook-signature": `v1,${expectedWhsec}`,
    });

    const plainSecret = "plain-utf8-signing-key";
    const plainHeaders = signFeedWebhook({
      format: "standard",
      secret: plainSecret,
      responseId: sampleResponse.responseId,
      body,
      timestampSeconds: 1700000000,
    });
    const expectedPlain = createHmac("sha256", Buffer.from(plainSecret, "utf8"))
      .update(`msg_${sampleResponse.responseId}.1700000000.${body}`, "utf8")
      .digest("base64");
    expect(plainHeaders["webhook-signature"]).toBe(`v1,${expectedPlain}`);
  });

  test("signs openbot webhook headers with hex HMAC-SHA256 and sanitizes unsafe ID chars", () => {
    const body = JSON.stringify(buildFeedWebhookEnvelope(sampleResponse));
    const secret = "openbot-hmac-secret";
    const headers = signFeedWebhook({
      format: "openbot",
      secret,
      responseId: "resp/unsafe\r\nid",
      body,
      timestampSeconds: 1700000042,
    });
    const expectedDeliveryId = "feed-resp_unsafe__id";
    const expectedDigest = createHmac("sha256", Buffer.from(secret, "utf8"))
      .update(`1700000042.${expectedDeliveryId}.${body}`, "utf8")
      .digest("hex");
    expect(headers).toEqual({
      "x-openbot-timestamp": "1700000042",
      "x-openbot-delivery-id": expectedDeliveryId,
      "x-openbot-signature": `sha256=${expectedDigest}`,
    });
  });
});

describe("webhook HTTP delivery integration", () => {
  test("delivers signed Standard Webhooks POST over loopback and confirms on HTTP 200", async () => {
    const rawKey = Buffer.from("test-standard-key-bytes", "utf8");
    const secret = `whsec_${rawKey.toString("base64")}`;
    let received: { method: string; headers: IncomingHttpHeaders; body: string } | undefined;
    const { url } = await startServer((req, res) => {
      received = req;
      res.writeHead(200, { "content-type": "application/json" });
      res.end('{"ok":true}');
    });

    const warnings: string[] = [];
    const fixedNow = () => new Date("2026-11-01T12:00:05.000Z");
    const result = await deliverFeedWebhook(
      { url, secret, format: "standard" },
      sampleResponse,
      { now: fixedNow, onWarning: (line) => warnings.push(line) },
    );

    expect(result).toBe("delivered");
    expect(warnings).toEqual([]);
    expect(received?.method).toBe("POST");
    expect(received?.headers["content-type"]).toBe("application/json");
    const id = String(received?.headers["webhook-id"]);
    const ts = String(received?.headers["webhook-timestamp"]);
    const sig = String(received?.headers["webhook-signature"]);
    const expected = createHmac("sha256", rawKey).update(`${id}.${ts}.${received?.body}`, "utf8").digest("base64");
    expect(sig).toBe(`v1,${expected}`);
    expect(JSON.parse(received!.body)).toEqual({
      type: "tinycloud.feed.response",
      occurredAt: "2026-11-01T12:00:00Z",
      data: sampleResponse,
    });
  });

  test("delivers signed openbot POST over loopback and confirms on HTTP 202", async () => {
    const secret = "openbot-test-secret-value";
    let received: { headers: IncomingHttpHeaders; body: string } | undefined;
    const { url } = await startServer((req, res) => {
      received = req;
      res.writeHead(202);
      res.end();
    });

    const warnings: string[] = [];
    const result = await deliverFeedWebhook(
      { url, secret, format: "openbot" },
      sampleResponse,
      { now: () => new Date("2026-11-01T12:00:05.000Z"), onWarning: (line) => warnings.push(line) },
    );

    expect(result).toBe("delivered");
    expect(warnings).toEqual([]);
    const ts = String(received?.headers["x-openbot-timestamp"]);
    const deliveryId = String(received?.headers["x-openbot-delivery-id"]);
    const sig = String(received?.headers["x-openbot-signature"]);
    const expected = createHmac("sha256", Buffer.from(secret, "utf8"))
      .update(`${ts}.${deliveryId}.${received?.body}`, "utf8")
      .digest("hex");
    expect(deliveryId).toBe(`feed-${sampleResponse.responseId}`);
    expect(sig).toBe(`sha256=${expected}`);
  });

  test("non-2xx returns unconfirmed with metadata-only warning and preserves at-most-once handoff", async () => {
    const secret = "never-log-this-secret";
    let requests = 0;
    const { url } = await startServer((_req, res) => {
      requests += 1;
      res.writeHead(500, { "content-type": "text/plain" });
      res.end("server-error-body-must-not-appear-in-logs");
    });

    const dir = tempDir();
    const handoff = await openFeedHandoff(join(dir, "handoff.sqlite"));
    const warnings: string[] = [];
    try {
      expect((await initializeFeedHandoff(handoff.handle)).ok).toBe(true);
      const first = await deliverFeedResponse({
        handoff: handoff.handle,
        recipient: "webhook-recipient",
        response: sampleResponse,
        deliver: (item) => deliverFeedWebhook(
          { url, secret, format: "standard" },
          item,
          { onWarning: (line) => warnings.push(line) },
        ),
      });
      expect(first).toMatchObject({ ok: true, data: { state: "unconfirmed" } });
      expect(requests).toBe(1);
      expect(warnings).toHaveLength(1);
      expect(warnings[0]).toContain("status 500");
      expect(warnings[0]).toContain(sampleResponse.responseId);
      expect(warnings[0]).not.toContain(secret);
      expect(warnings[0]).not.toContain("server-error-body-must-not-appear-in-logs");
      expect(warnings[0]).not.toContain(sampleResponse.text!);

      // Second attempt on the durable ledger must not auto-resend an unconfirmed delivery.
      const second = await deliverFeedResponse({
        handoff: handoff.handle,
        recipient: "webhook-recipient",
        response: sampleResponse,
        deliver: (item) => deliverFeedWebhook({ url, secret, format: "standard" }, item),
      });
      expect(second).toMatchObject({ ok: true, data: { state: "unconfirmed" } });
      expect(requests).toBe(1);
      expect(await getFeedHandoff(handoff.handle, sampleResponse.responseId, "webhook-recipient"))
        .toMatchObject({ ok: true, data: { state: "unconfirmed" } });
    } finally {
      handoff.close();
    }
  });

  test("rejects HTTP redirects without following them", async () => {
    let redirectedTargetHits = 0;
    const { url } = await startServer((req, res) => {
      if (req.url === "/redirected") {
        redirectedTargetHits += 1;
        res.writeHead(200);
        res.end("ok");
        return;
      }
      res.writeHead(302, { location: "/redirected" });
      res.end();
    });

    const warnings: string[] = [];
    const result = await deliverFeedWebhook(
      { url, secret: "redirect-secret", format: "standard" },
      sampleResponse,
      { onWarning: (line) => warnings.push(line) },
    );

    expect(result).toBe("unconfirmed");
    expect(redirectedTargetHits).toBe(0);
    expect(warnings).toHaveLength(1);
    expect(warnings[0]).not.toContain("redirect-secret");
    expect(warnings[0]).not.toContain(sampleResponse.text!);
  });

  test("rejects invalid or out-of-range timeoutMs bounds", async () => {
    for (const timeoutMs of [0, -1, Number.NaN, Number.POSITIVE_INFINITY, 500, 60_001, 1_500.5]) {
      await expect(
        deliverFeedWebhook(
          { url: "https://hooks.example.test/feed", secret: "timeout-secret", format: "standard" },
          sampleResponse,
          { timeoutMs, fetchImpl: async () => new Response("ok", { status: 200 }) },
        ),
      ).rejects.toMatchObject({ code: "INVALID_INPUT" });
    }
  });

  test("returns unconfirmed on request timeout and caller abort", async () => {
    const openResponses: import("node:http").ServerResponse[] = [];
    const { url } = await startServer((_req, res) => {
      openResponses.push(res);
    });

    const warnings: string[] = [];
    try {
      const timedOut = await deliverFeedWebhook(
        { url, secret: "timeout-secret", format: "standard" },
        sampleResponse,
        { timeoutMs: 1_000, onWarning: (line) => warnings.push(line) },
      );
      expect(timedOut).toBe("unconfirmed");
      expect(warnings).toEqual([`feed watch: webhook delivery failed for response ${sampleResponse.responseId} (timeout)`]);

      const aborted = new AbortController();
      aborted.abort();
      const preAborted = await deliverFeedWebhook(
        { url, secret: "timeout-secret", format: "standard" },
        sampleResponse,
        { signal: aborted.signal, onWarning: (line) => warnings.push(line) },
      );
      expect(preAborted).toBe("unconfirmed");
    } finally {
      for (const res of openResponses) {
        try { res.destroy(); } catch { /* ignore */ }
      }
    }
  });
});
