import { expect, test } from "bun:test";
import { findFeedReplySecret } from "./secret-guard.js";

test("allows ordinary prose, normal https links, and non-secret consent/delegation links in replies", () => {
  expect(findFeedReplySecret("Updated options and checked the deploy.")).toBeUndefined();
  expect(findFeedReplySecret("Details at https://github.com/TinyCloudLabs/js-sdk/pull/123 and https://tinycloud.one/feed.")).toBeUndefined();
  expect(findFeedReplySecret("See [the release notes](https://docs.tinycloud.xyz/guides/feed) for context.")).toBeUndefined();
  expect(findFeedReplySecret("Device login at https://openkey.so/device")).toBeUndefined();
  expect(findFeedReplySecret("Delegate at https://openkey.so/delegate")).toBeUndefined();
  expect(findFeedReplySecret("Approve https://openkey.so/delegate?foo=bar")).toBeUndefined();
  expect(findFeedReplySecret("Consent https://openkey.so/oauth/consent?x=1")).toBeUndefined();
  expect(findFeedReplySecret("Secret https://secrets.tinycloud.xyz/request?name=API_KEY")).toBeUndefined();
  expect(findFeedReplySecret("OAuth https://example.com/oauth2/authorize and https://example.com/consent")).toBeUndefined();
  expect(findFeedReplySecret("GitHub device https://github.com/login/device")).toBeUndefined();
});

test("rejects real secrets, bearer URLs, query codes/tokens, OpenKey one-tap links, and Share bearer fragments without echoing secret values", () => {
  const fakeWebhookToken = "Zz9".repeat(8);
  const samples = [
    `Use sk-ant-${"a1B2".repeat(8)} for testing`,
    `Token: ghp_${"A1b2C3d4E5".repeat(3)}`,
    `eyJhbGciOiJIUzI1NiJ9.${"aaaaaaaa".repeat(2)}.${"bbbbbbbb"}`,
    [
      `${"-".repeat(5)}BEGIN `,
      "PRIVATE KEY",
      `${"-".repeat(5)}\nMIIEvQIBADANBgkqhkiG9w0\n${"-".repeat(5)}END `,
      "PRIVATE KEY",
      "-".repeat(5),
    ].join(""),
    ["Bearer", "z".repeat(24)].join(" "),
    ["api", "_key", "=", "secretValue12345"].join(""),
    `Open https://openkey.so/a/${"a".repeat(26)}#v=4&k=${"A".repeat(43)}&c=bafkrei${"a".repeat(52)}`,
    "Share https://share.tinycloud.xyz/s/abc#tc1=secret-key-fragment",
    "Share https://share.tinycloud.xyz/s/abc#v=1&p=secret-key-fragment",
    "Share https://share.tinycloud.xyz/s/abc#v=1&k=secret-key-fragment",
    "Code https://openkey.so/delegate?user_code=ABCD-1234",
    "Callback https://example.org/cb?access_token=secret123",
    `https://hooks.slack.com/services/T0000AAAA/B0000BBBB/${fakeWebhookToken}`,
    `https://discord.com/api/webhooks/123456789012345678/${fakeWebhookToken}`,
    `https://api.telegram.org/bot123456789:${fakeWebhookToken}/sendMessage`,
    `https://storage.googleapis.com/bucket/object?X-Goog-Algorithm=GOOG4-RSA-SHA256&X-Goog-Signature=${"ab".repeat(16)}`,
    "https://user:supersecret@example.org/hook",
  ];
  for (const sample of samples) {
    const finding = findFeedReplySecret(sample);
    expect(typeof finding, sample).toBe("string");
    expect(finding).not.toContain("supersecret");
    expect(finding).not.toContain("secret-key-fragment");
    expect(finding).not.toContain("sk-ant-");
    expect(finding).not.toContain("ABCD-1234");
    expect(finding).not.toContain("secret123");
    expect(finding).not.toContain(fakeWebhookToken);
  }
});

test("rejects percent-encoded and HTML-entity encoded secrets while allowing OAuth/consent links with entity ampersands", () => {
  const fakeWebhookToken = ["Zz9", "Yy8", "Xx7", "Ww6", "Vv5", "Uu4", "Tt3", "Ss2"].join("");
  const tapUrl = `https://openkey.so/a/${"a".repeat(26)}#v=4&k=${"A".repeat(43)}&c=bafkrei${"a".repeat(52)}`;
  const slackUrl = `https://hooks.slack.com/services/T0000AAAA/B0000BBBB/${fakeWebhookToken}`;

  const blocked = [
    `https://example.org/?next=${encodeURIComponent(tapUrl)}`,
    `https://example.org/?next=${encodeURIComponent(slackUrl)}`,
    "https://openkey.so/delegate?next=https%3A%2F%2Fopenkey.so%2Fdevice%3Fuser_code%3DABCD-1234",
    "https://openkey.so/device?x=1&amp;user_code&#61;ABCD-1234",
    `https://ptb.discord.com/api/v10/webhooks/123456789012345678/${fakeWebhookToken}`,
    `https://discordapp.com/api/webhooks/123456789012345678/${fakeWebhookToken}`,
    `https://api.telegram.org/file/bot123456789:${fakeWebhookToken}/doc.txt`,
    `https://storage.googleapis.com/bucket/object?X-Goog-Signature=${"cd".repeat(16)}`,
  ];
  for (const sample of blocked) {
    const finding = findFeedReplySecret(sample);
    expect(typeof finding, sample).toBe("string");
    expect(finding).not.toContain(fakeWebhookToken);
    expect(finding).not.toContain("ABCD-1234");
  }

  expect(findFeedReplySecret("Consent https://openkey.so/oauth/consent?x=1&amp;y=2")).toBeUndefined();
  expect(findFeedReplySecret("OAuth https://example.com/oauth2/authorize?client_id=abc&response_type=code&state=s&code_challenge=c")).toBeUndefined();
});
