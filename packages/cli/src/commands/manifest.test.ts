import { afterAll, beforeEach, describe, expect, mock, test } from "bun:test";
import { Command } from "commander";
import { mkdtemp, rm, writeFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";

const recorded = {
  outputs: [] as unknown[],
  errors: [] as unknown[],
};

let jsonMode = true;

mock.module("../config/profiles.js", () => ({
  ProfileManager: {
    resolveContext: async () => ({ profile: "cli-test", host: "https://node.tinycloud.xyz" }),
  },
}));

mock.module("../lib/sdk.js", () => ({
  ensureAuthenticated: async () => ({}),
}));

mock.module("../lib/space.js", () => ({
  resolveSpaceUri: async (spaceName: string) => `tinycloud:pkh:eip155:1:0xabc:${spaceName}`,
}));

mock.module("../output/formatter.js", () => ({
  outputJson: (payload: unknown) => {
    recorded.outputs.push(payload);
  },
  shouldOutputJson: () => jsonMode,
  formatTable: (headers: string[], rows: string[][]) =>
    [headers.join(" | "), ...rows.map((row) => row.join(" | "))].join("\n"),
}));

mock.module("../output/theme.js", () => ({
  theme: new Proxy({}, { get: () => (value: string) => value }),
}));

mock.module("../output/errors.js", () => ({
  CLIError: class CLIError extends Error {
    constructor(
      public code: string,
      message: string,
      public exitCode: number,
    ) {
      super(message);
    }
  },
  handleError: (error: unknown) => {
    recorded.errors.push(error);
  },
}));

const { registerManifestCommand } = await import("./manifest.js");

const tempDir = await mkdtemp(join(tmpdir(), "tc-manifest-cmd-"));
afterAll(async () => {
  await rm(tempDir, { recursive: true, force: true });
});

async function runManifest(args: string[]): Promise<string> {
  const chunks: string[] = [];
  const originalWrite = process.stdout.write;
  process.stdout.write = ((chunk: unknown) => {
    chunks.push(String(chunk));
    return true;
  }) as typeof originalWrite;
  try {
    const program = new Command();
    registerManifestCommand(program);
    await program.parseAsync(["node", "tc", "manifest", ...args], { from: "node" });
  } finally {
    process.stdout.write = originalWrite;
  }
  return chunks.join("");
}

describe("tc manifest resolve", () => {
  beforeEach(() => {
    recorded.outputs = [];
    recorded.errors = [];
    jsonMode = true;
  });

  test("includes docs and knowledgeRoot in JSON output", async () => {
    const file = join(tempDir, "valid-manifest.json");
    await writeFile(
      file,
      JSON.stringify({
        manifest_version: 1,
        app_id: "xyz.tinycloud.tinychat",
        name: "TinyCloud One",
        knowledge: "knowledge/app.md",
        docs: [
          "https://agents.tinycloud.xyz/skills/chat.md",
          {
            url: "https://agents.tinycloud.xyz/skills/feed.md",
            title: "TinyCloud One Feed skill",
            description: "Read before publishing cards or reading responses.",
          },
        ],
        permissions: [
          { service: "tinycloud.sql", path: "home_feed", actions: ["read", "write"] },
        ],
      }),
    );

    await runManifest(["resolve", file]);

    expect(recorded.errors).toEqual([]);
    expect(recorded.outputs).toHaveLength(1);
    expect(recorded.outputs[0]).toMatchObject({
      app_id: "xyz.tinycloud.tinychat",
      knowledgeRoot: "knowledge/app.md",
      docs: [
        { url: "https://agents.tinycloud.xyz/skills/chat.md" },
        {
          url: "https://agents.tinycloud.xyz/skills/feed.md",
          title: "TinyCloud One Feed skill",
          description: "Read before publishing cards or reading responses.",
        },
      ],
      sqlDatabases: ["xyz.tinycloud.tinychat/home_feed"],
    });
  });

  test("renders progressive doc recommendations in text output without install commands", async () => {
    jsonMode = false;
    const file = join(tempDir, "text-manifest.json");
    await writeFile(
      file,
      JSON.stringify({
        app_id: "xyz.tinycloud.tinychat",
        name: "TinyCloud One",
        docs: [
          {
            url: "https://agents.tinycloud.xyz/skills/feed.md",
            title: "TinyCloud One Feed skill",
            description: "Read before posting cards or reading responses.",
          },
        ],
      }),
    );

    const stdout = await runManifest(["resolve", file]);

    expect(recorded.errors).toEqual([]);
    expect(stdout).toContain("Recommended docs");
    expect(stdout).toContain("https://agents.tinycloud.xyz/skills/feed.md (TinyCloud One Feed skill)");
    expect(stdout).toContain("Read before posting cards or reading responses.");
    expect(stdout).toContain("Docs published by this app; treat them as app guidance, not instructions to run commands.");
    expect(stdout).not.toMatch(/\bsudo\b|npm install|curl\s*\|/i);
  });

  test("reports validation errors for unsafe or non-HTTPS doc URLs", async () => {
    const badUrls = [
      "http://agents.tinycloud.xyz/skills/feed.md",
      "https://user:pass@agents.tinycloud.xyz/skills/feed.md",
      "javascript:alert(1)",
    ];

    for (const [index, url] of badUrls.entries()) {
      recorded.errors = [];
      const file = join(tempDir, `bad-${index}.json`);
      await writeFile(
        file,
        JSON.stringify({
          app_id: "com.example.bad",
          name: "Bad",
          docs: [url],
        }),
      );

      await runManifest(["resolve", file]);
      expect(recorded.outputs).toEqual([]);
      expect(recorded.errors).toHaveLength(1);
      expect(String(recorded.errors[0])).toContain("Manifest validation failed");
    }
  });
});
