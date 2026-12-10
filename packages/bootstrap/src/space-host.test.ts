import { describe, expect, test } from "bun:test";
import { isSpaceHost, normalizeSpaceHost } from "./space-host.js";

describe("space record host", () => {
  test("normalizes https origins", () => {
    expect(normalizeSpaceHost("https://node.tinycloud.xyz")).toBe("https://node.tinycloud.xyz");
    expect(normalizeSpaceHost("https://Node.Example.com/")).toBe("https://node.example.com");
    expect(normalizeSpaceHost("https://node.example.com:8443")).toBe("https://node.example.com:8443");
    expect(normalizeSpaceHost("https://node.example.com:443")).toBe("https://node.example.com");
  });

  test("accepts http only for loopback development nodes", () => {
    expect(normalizeSpaceHost("http://localhost:8000")).toBe("http://localhost:8000");
    expect(normalizeSpaceHost("http://127.0.0.1:8000/")).toBe("http://127.0.0.1:8000");
    expect(normalizeSpaceHost("http://node.example.com")).toBeUndefined();
  });

  test("rejects values that are not a bare origin", () => {
    for (const value of [
      undefined,
      null,
      42,
      "",
      " https://node.example.com",
      "node.example.com",
      "https://node.example.com/api",
      "https://node.example.com/?x=1",
      "https://node.example.com/#x",
      "https://user:pass@node.example.com",
      "ftp://node.example.com",
      "file:///etc/hosts",
      `https://${"a".repeat(2050)}.com`,
    ]) {
      expect(normalizeSpaceHost(value)).toBeUndefined();
    }
  });

  test("isSpaceHost accepts only canonical hosts", () => {
    expect(isSpaceHost("https://node.example.com")).toBe(true);
    expect(isSpaceHost("https://node.example.com/")).toBe(false);
    expect(isSpaceHost("https://NODE.example.com")).toBe(false);
  });
});
