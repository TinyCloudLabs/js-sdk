import { spyOn } from "bun:test";
import { mkdtempSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { Command } from "commander";
import type { Result } from "@tinycloud/sdk-services";
import type { FeedHooks } from "@tinycloud/sdk-services/feed";
import { registerFeedCommand } from "../commands/feed-command.js";
import { ProfileManager } from "../config/profiles.js";
import { openFeedHandoff } from "../feed/local.js";
import * as sdk from "../lib/sdk.js";

export const FEED_SPACE = "tinycloud:pkh:eip155:1:0x1234567890123456789012345678901234567890:applications";

export function unwrap<T>(result: Result<T>): T {
  if (!result.ok) throw new Error(`${result.error.code}: ${result.error.message}`);
  return result.data;
}

/**
 * The real `tc feed` command over one agent's feed databases, held in SQLite, with a temporary profile directory.
 * Only the sign-in and the node are fake.
 */
export async function feedCli(hooks: FeedHooks = { async *subscribe() {} }) {
  const directory = mkdtempSync(join(tmpdir(), "tc-feed-cli-"));
  const output = await openFeedHandoff(join(directory, "output.sqlite"));
  const responses = await openFeedHandoff(join(directory, "responses.sqlite"));
  const db = (name: string) => (name.includes("feed_output_") ? output : responses).handle;

  async function run(...args: string[]): Promise<{ stdout: string; stderr: string; exitCode?: number }> {
    let stdout = "";
    let stderr = "";
    let exitCode: number | undefined;
    const spies = [
      spyOn(ProfileManager, "resolveContext").mockResolvedValue({ profile: "feed-cli-test", host: "https://node.test" } as never),
      spyOn(ProfileManager, "ensureProfileDir").mockResolvedValue(directory),
      spyOn(sdk, "ensureAuthenticated").mockResolvedValue({ spaceId: FEED_SPACE, sqlForSpace: () => ({ db }), hooks } as never),
      spyOn(process.stdout, "write").mockImplementation(((chunk: unknown, done?: () => void) => { stdout += String(chunk); done?.(); return true; }) as never),
      spyOn(process.stderr, "write").mockImplementation(((chunk: unknown) => { stderr += String(chunk); return true; }) as never),
      spyOn(process, "exit").mockImplementation(((code?: number) => { exitCode = code; }) as never),
    ];
    try {
      const program = new Command().option("--json");
      registerFeedCommand(program);
      await program.parseAsync(["--json", "feed", ...args, "--agent", "writer"], { from: "user" });
    } finally {
      for (const spy of spies) spy.mockRestore();
    }
    return { stdout, stderr, exitCode };
  }

  return {
    output: output.handle,
    responses: responses.handle,
    run,
    close() {
      output.close();
      responses.close();
      rmSync(directory, { recursive: true, force: true });
    },
  };
}
