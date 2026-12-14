import { describe, expect, test } from "bun:test";
import { courierEntrySpecifier } from "./courier-loader.js";

describe("courierEntrySpecifier", () => {
  test("resolves courier entry across src/lib, dist/, dist/chunks/, Windows URLs, and ancestor chunks dirs", () => {
    expect(courierEntrySpecifier("file:///repo/packages/cli/src/lib/courier-loader.ts")).toBe(
      "file:///repo/packages/cli/src/courier-entry.ts",
    );
    expect(courierEntrySpecifier("file:///repo/packages/cli/dist/index.js")).toBe(
      "file:///repo/packages/cli/dist/courier-entry.js",
    );
    expect(courierEntrySpecifier("file:///repo/packages/cli/dist/chunks/chunk-ABC123.js")).toBe(
      "file:///repo/packages/cli/dist/courier-entry.js",
    );
    expect(
      courierEntrySpecifier("file:///C:/Users/sam/node_modules/@tinycloud/cli/dist/chunks/chunk-ABC123.js"),
    ).toBe("file:///C:/Users/sam/node_modules/@tinycloud/cli/dist/courier-entry.js");
    expect(courierEntrySpecifier("file:///tmp/chunks/node_modules/@tinycloud/cli/dist/index.js")).toBe(
      "file:///tmp/chunks/node_modules/@tinycloud/cli/dist/courier-entry.js",
    );
  });
});
