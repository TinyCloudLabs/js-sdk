import { expect, test } from "bun:test";
import { HostedEventGenerations } from "./event-generation.js";

const app = { subject: "person", clientId: "app" };

test("a new consent or a root reset closes every session on that root only", () => {
  const generations = new HostedEventGenerations();
  const first = generations.admit("root", app, "approval-A", "first", "token-1");
  const sibling = generations.admit("root", app, "approval-A", "second", "token-2");
  const other = generations.admit("other", { ...app, clientId: "other" }, "approval-A", undefined, "other-token");
  expect(first.signal.aborted).toBe(false);
  const next = generations.admit("root", app, "approval-B", "first", "token-3");
  expect(sibling.signal.aborted).toBe(true);
  expect(first.signal.aborted).toBe(true);
  expect(generations.get(first.principal)).toBeUndefined();
  expect(next.principal).not.toBe(first.principal);
  expect(other.signal.aborted).toBe(false);
  const another = generations.admit("root", app, "approval-B", "second", "token-4");
  generations.end("root");
  expect(next.signal.aborted).toBe(true);
  expect(another.signal.aborted).toBe(true);
  expect(generations.admit("root", app, "approval-B", "first", "token-5").principal).not.toBe(next.principal);
});

test("same-consent sessions refresh and end independently", () => {
  const generations = new HostedEventGenerations();
  const first = generations.admit("root", app, "approval-A", "session-A", "token-1");
  const second = generations.admit("root", app, "approval-A", "session-B", "token-2");
  expect(generations.admit("root", app, "approval-A", "session-A", "refresh")).toBe(first);
  expect(first.token).toBe("refresh");
  expect(first.principal).not.toBe(second.principal);
  generations.endSession(first.principal);
  expect(first.signal.aborted).toBe(true);
  expect(generations.get(first.principal)).toBeUndefined();
  expect(second.signal.aborted).toBe(false);
  expect(generations.get(second.principal)).toBe(second);
});

test("without a signed session identifier only the exact token can reuse a principal", () => {
  const generations = new HostedEventGenerations();
  const first = generations.admit("root", app, "approval", undefined, "token-1");
  const second = generations.admit("root", app, "approval", undefined, "token-2");
  expect(second.principal).not.toBe(first.principal);
  expect(generations.admit("root", app, "approval", undefined, "token-1")).toBe(first);
  expect(first.signal.aborted).toBe(false);
});
