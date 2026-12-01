import { describe, expect, test } from "bun:test";

import { writeKnowledgeListOutput } from "./knowledge.js";

describe("knowledge list human output", () => {
  test("prints truncation warning with --app guidance on stderr even when zero bundles are found", () => {
    const out: string[] = [];
    const err: string[] = [];
    writeKnowledgeListOutput(
      { apps: [], truncated: true },
      (chunk) => out.push(chunk),
      (chunk) => err.push(chunk),
    );
    expect(out.join("")).toContain("No installed apps with a knowledge bundle found.");
    expect(err.join("")).toContain("some apps may be missing");
    expect(err.join("")).toContain("knowledge list --app <app_id>");
  });

  test("omits truncation warning when truncated is false", () => {
    const out: string[] = [];
    const err: string[] = [];
    writeKnowledgeListOutput(
      { apps: [], truncated: false },
      (chunk) => out.push(chunk),
      (chunk) => err.push(chunk),
    );
    expect(out.join("")).toContain("No installed apps with a knowledge bundle found.");
    expect(err).toEqual([]);
  });

  test("prints table and truncation warning when apps are present and truncated is true", () => {
    const out: string[] = [];
    const err: string[] = [];
    writeKnowledgeListOutput(
      {
        apps: [{ app_id: "xyz.tinycloud.health", name: "TinyHealth", root: "xyz.tinycloud.health/knowledge/", has_index: true, concepts: ["app.md"] }],
        truncated: true,
      },
      (chunk) => out.push(chunk),
      (chunk) => err.push(chunk),
    );
    expect(out.join("")).toContain("xyz.tinycloud.health");
    expect(err.join("")).toContain("knowledge list --app <app_id>");
  });
});
