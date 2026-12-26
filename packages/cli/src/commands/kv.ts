import { Command } from "commander";
import { readFile } from "node:fs/promises";
import { writePrivateOutput } from "../lib/private-output.js";
import { ProfileManager } from "../config/profiles.js";
import { outputJson, withSpinner, shouldOutputJson, formatTable, formatBytes, formatTimeAgo } from "../output/formatter.js";
import { handleError, CLIError, cliErrorFromService } from "../output/errors.js";
import { ExitCode } from "../config/constants.js";
import { unhostedSpaceError } from "../lib/host.js";
import { theme } from "../output/theme.js";
import type { TinyCloudNode } from "@tinycloud/node-sdk";

const ensureAuthenticated: typeof import("../lib/sdk.js").ensureAuthenticated = async (...args) =>
  (await import("../lib/sdk.js")).ensureAuthenticated(...args);

const resolveSpaceUri: typeof import("../lib/space.js").resolveSpaceUri = async (...args) =>
  (await import("../lib/space.js")).resolveSpaceUri(...args);

/**
 * Throw the kv/sql service error, normalized to SPACE_NOT_HOSTED with an
 * identity-aware hint when (and only when) the failure is the exact
 * unhosted-space condition. Keeps the single error path consistent across kv.
 */
async function throwKvError(
  error: { code: string; message: string; meta?: Record<string, unknown> },
  spaceUri: string | undefined,
  profileName: string,
): Promise<never> {
  const hosted = await unhostedSpaceError(error, spaceUri, profileName);
  if (hosted) throw hosted;
  throw cliErrorFromService(error);
}

/**
 * The SDK puts KV keys unescaped into the Node resource URI, and the Node
 * refuses a space or control character there with a 401. Fail before
 * authenticating instead of reporting that as a permission problem.
 */
function assertAddressableKey(key: string): void {
  for (let i = 0; i < key.length; i++) {
    const code = key.charCodeAt(i);
    if (code <= 0x20 || code === 0x7f) {
      throw new CLIError("USAGE_ERROR", "KV keys cannot contain spaces or control characters; use a URL-safe key", ExitCode.USAGE_ERROR);
    }
  }
}

/**
 * Read all data from stdin.
 */
async function readStdin(): Promise<Buffer> {
  const chunks: Buffer[] = [];
  for await (const chunk of process.stdin) {
    chunks.push(typeof chunk === "string" ? Buffer.from(chunk) : chunk);
  }
  return Buffer.concat(chunks);
}

/**
 * Pick a KV service for the requested space.
 *
 * `--space` is optional; when omitted, ops route through the node's primary
 * space (preserves prior behavior). When present, we use
 * TinyCloudNode.kvForSpace, which clones the active service context with a
 * session whose spaceId points at the target space — e.g. to read a manifest
 * app's data kept under the owner's `applications` space.
 */
async function kvHandle(
  node: TinyCloudNode,
  spaceInput: string | undefined,
  profileName: string,
) {
  const spaceUri = await resolveSpaceUri(spaceInput, profileName);
  const kv = spaceUri ? node.kvForSpace(spaceUri) : node.kv;
  return { kv, spaceUri };
}

/** `attempts` and `backoffMs` for `--json`, so latency can be split from retry backoff. */
function retryFields(retry?: { attempts: number; backoffMs: number }) {
  return retry ? { attempts: retry.attempts, backoffMs: retry.backoffMs } : {};
}

export function registerKvCommand(program: Command): void {
  const kv = program.command("kv").description("Key-value store operations");

  // tc kv get <key>
  kv
    .command("get <key>")
    .description("Get a value by key")
    .option("--raw", "Output raw value (no JSON wrapping)")
    .option("-o, --output <file>", "Write value to file")
    .option("--space <name|uri>", "Target a non-primary space (short name or full URI)")
    .action(async (key: string, options, cmd) => {
      try {
        assertAddressableKey(key);
        const globalOpts = cmd.optsWithGlobals();
        const ctx = await ProfileManager.resolveContext(globalOpts);
        const node = await ensureAuthenticated(ctx);

        const { kv, spaceUri } = await kvHandle(node, options.space, ctx.profile);
        // For raw / file output, read the value as raw bytes so binary values
        // (e.g. images) round-trip byte-identically. The default (parsed/JSON)
        // path is unchanged.
        const wantBytes = !!options.output || !!options.raw;
        const result = await withSpinner(
          `Getting ${key}...`,
          () => kv.get(key, wantBytes ? { binary: true } : undefined),
        ) as any;

        if (!result.ok) {
          // SPACE_NOT_HOSTED (unhosted-space 404) takes precedence over the
          // generic "key not found"; only a true missing key falls through.
          const hosted = await unhostedSpaceError(result.error, spaceUri, ctx.profile);
          if (hosted) throw hosted;
          if (result.error.code === "KV_NOT_FOUND" || result.error.code === "NOT_FOUND") {
            throw new CLIError("NOT_FOUND", `Key "${key}" not found`, ExitCode.NOT_FOUND);
          }
          await throwKvError(result.error, spaceUri, ctx.profile);
        }

        const data = result.data.data;
        const metadata = result.data.headers ?? {};

        if (options.output) {
          // Write raw bytes to file (data is a Uint8Array when wantBytes).
          await writePrivateOutput(options.output, data as Uint8Array);
          outputJson({ key, written: options.output });
          return;
        }

        if (options.raw) {
          // Raw output - write bytes directly to stdout.
          process.stdout.write(data as Uint8Array);
          return;
        }

        // Output value
        if (shouldOutputJson()) {
          outputJson({
            key,
            data,
            metadata,
            ...retryFields(result.data.retry),
          });
        } else {
          // Just output the raw value for get - useful for piping
          const content = typeof data === "string" ? data : JSON.stringify(data);
          process.stdout.write(content + "\n");
        }
      } catch (error) {
        return handleError(error);
      }
    });

  // tc kv put <key> [value]
  kv
    .command("put <key> [value]")
    .description("Set a value")
    .option("--file <path>", "Read value from file")
    .option("--stdin", "Read value from stdin")
    .option("--if-none-match <value>", "`--if-none-match '*'`: Write only if the key doesn't exist yet; never overwrite")
    .option("--space <name|uri>", "Target a non-primary space (short name or full URI)")
    .action(async (key: string, value: string | undefined, options, cmd) => {
      try {
        assertAddressableKey(key);
        if (options.ifNoneMatch !== undefined && options.ifNoneMatch !== "*") {
          throw new CLIError("USAGE_ERROR", "`--if-none-match` only accepts `'*'`.", ExitCode.USAGE_ERROR);
        }
        const globalOpts = cmd.optsWithGlobals();
        const ctx = await ProfileManager.resolveContext(globalOpts);
        const node = await ensureAuthenticated(ctx);

        // Determine value source
        let putValue: string | Buffer;
        const sources = [value !== undefined, !!options.file, !!options.stdin].filter(Boolean);

        if (sources.length === 0) {
          throw new CLIError("USAGE_ERROR", "Must provide a value, --file, or --stdin", ExitCode.USAGE_ERROR);
        }
        if (sources.length > 1) {
          throw new CLIError("USAGE_ERROR", "Provide only one of: value argument, --file, or --stdin", ExitCode.USAGE_ERROR);
        }

        if (options.file) {
          putValue = await readFile(options.file);
        } else if (options.stdin) {
          putValue = await readStdin();
        } else {
          // Try to parse as JSON, fall back to string
          try {
            putValue = JSON.parse(value!);
          } catch {
            putValue = value!;
          }
        }

        const { kv, spaceUri } = await kvHandle(node, options.space, ctx.profile);
        const result = await withSpinner(`Writing ${key}...`, () => kv.put(key, putValue,
          options.ifNoneMatch === "*" ? { ifNoneMatch: "*" } : undefined)) as any;

        if (!result.ok) {
          if (options.ifNoneMatch === "*" && result.error.code === "KV_PRECONDITION_FAILED") {
            throw new CLIError("KV_ALREADY_EXISTS", `Key "${key}" already exists, so nothing was written.`, ExitCode.PERMISSION_DENIED);
          }
          await throwKvError(result.error, spaceUri, ctx.profile);
        }

        outputJson({ key, written: true, ...retryFields(result.data?.retry) });
      } catch (error) {
        return handleError(error);
      }
    });

  // tc kv delete <key>
  kv
    .command("delete <key>")
    .description("Delete a key")
    .option("--space <name|uri>", "Target a non-primary space (short name or full URI)")
    .action(async (key: string, options, cmd) => {
      try {
        assertAddressableKey(key);
        const globalOpts = cmd.optsWithGlobals();
        const ctx = await ProfileManager.resolveContext(globalOpts);
        const node = await ensureAuthenticated(ctx);

        const { kv, spaceUri } = await kvHandle(node, options.space, ctx.profile);
        const result = await withSpinner(`Deleting ${key}...`, () => kv.delete(key)) as any;

        if (!result.ok) {
          await throwKvError(result.error, spaceUri, ctx.profile);
        }

        outputJson({ key, deleted: true, ...retryFields(result.data?.retry) });
      } catch (error) {
        return handleError(error);
      }
    });

  // tc kv list
  kv
    .command("list")
    .description("List keys")
    .option("--prefix <prefix>", "Filter by key prefix")
    .option("--space <name|uri>", "Target a non-primary space (short name or full URI)")
    .option("--limit <n>", "Keys per page, 1-1000 (the node's default otherwise)")
    .option("--cursor <cursor>", "Continue from a previous page's nextCursor")
    .option("--all", "Follow nextCursor until the listing is complete")
    .action(async (options, cmd) => {
      try {
        if (options.prefix) assertAddressableKey(options.prefix);
        const limit = options.limit === undefined ? undefined : Number(options.limit);
        if (limit !== undefined && (!Number.isInteger(limit) || limit < 1 || limit > 1000)) {
          throw new CLIError("USAGE_ERROR", "--limit must be an integer from 1 through 1000", ExitCode.USAGE_ERROR);
        }
        const globalOpts = cmd.optsWithGlobals();
        const ctx = await ProfileManager.resolveContext(globalOpts);
        const node = await ensureAuthenticated(ctx);

        const { kv, spaceUri } = await kvHandle(node, options.space, ctx.profile);
        // The table shows each key's size and modified time; JSON output stays keys only.
        const table = !shouldOutputJson();
        const keyList: string[] = [];
        const details = new Map<string, { size?: number; updatedAt?: string }>();
        let cursor: string | undefined = options.cursor;
        let truncated: boolean | undefined;
        const seenCursors = new Set<string>();
        for (;;) {
          const result = await withSpinner("Listing keys...", () => kv.list({
            ...(options.prefix ? { prefix: options.prefix } : {}),
            ...(limit === undefined ? {} : { limit }),
            ...(cursor === undefined ? {} : { cursor }),
            ...(table ? { entries: true } : {}),
          }));
          if (!result.ok) {
            // The SDK labels every non-auth HTTP failure NETWORK_ERROR; a 400 for a request that
            // carried a cursor is the node refusing that cursor, not the network.
            if (cursor !== undefined && result.error.meta?.status === 400) {
              throw new CLIError(
                "KV_LIST_CURSOR_INVALID",
                `The node rejected the list cursor (${result.error.message}).`,
                ExitCode.USAGE_ERROR,
                { hint: "Start the listing again without --cursor, or pass a nextCursor from a recent kv list." },
              );
            }
            await throwKvError(result.error, spaceUri, ctx.profile);
            break;
          }
          // One push per key: spreading a very large page overflows the call stack.
          for (const key of result.data.keys) keyList.push(key);
          for (const entry of result.data.entries ?? []) details.set(entry.key, entry);
          truncated = result.data.truncated;
          cursor = truncated === true ? result.data.nextCursor : undefined;
          if (options.all && truncated === true && cursor === undefined) {
            throw new CLIError("KV_LIST_CURSOR_MISSING", "The node reported more keys but no cursor to continue from, so the listing can't be completed.", ExitCode.ERROR);
          }
          if (!options.all || cursor === undefined) break;
          // A node that hands back a cursor it already gave would loop forever (TC-719).
          if (seenCursors.has(cursor)) {
            throw new CLIError("KV_LIST_CURSOR_STALLED", "The node returned a list cursor it had already returned, so the listing can't be completed.", ExitCode.ERROR);
          }
          seenCursors.add(cursor);
        }

        if (shouldOutputJson()) {
          outputJson({
            keys: keyList,
            count: keyList.length,
            prefix: options.prefix ?? null,
            // null when the node doesn't report truncation.
            truncated: truncated ?? null,
            nextCursor: cursor ?? null,
          });
        } else {
          if (keyList.length === 0) {
            process.stdout.write(theme.muted("No keys found.") + "\n");
          } else {
            const rows = keyList.map((key) => {
              const entry = details.get(key);
              return [
                key,
                entry?.size === undefined ? "—" : formatBytes(entry.size),
                entry?.updatedAt === undefined ? "—" : formatTimeAgo(entry.updatedAt),
              ];
            });
            process.stdout.write(formatTable(["Key", "Size", "Updated"], rows) + "\n");
          }
          if (cursor !== undefined) {
            process.stdout.write(theme.muted(`More keys follow. Run again with --cursor ${cursor}, or use --all.`) + "\n");
          } else if (truncated === true) {
            process.stdout.write(theme.muted("More keys follow, but the node gave no cursor to continue from.") + "\n");
          }
        }
      } catch (error) {
        return handleError(error);
      }
    });

  // tc kv head <key>
  kv
    .command("head <key>")
    .description("Get metadata for a key (no body)")
    .option("--space <name|uri>", "Target a non-primary space (short name or full URI)")
    .action(async (key: string, options, cmd) => {
      try {
        assertAddressableKey(key);
        const globalOpts = cmd.optsWithGlobals();
        const ctx = await ProfileManager.resolveContext(globalOpts);
        const node = await ensureAuthenticated(ctx);

        const { kv, spaceUri } = await kvHandle(node, options.space, ctx.profile);
        const result = await withSpinner(`Checking ${key}...`, () => kv.head(key)) as any;

        if (!result.ok) {
          // An unhosted space must not be reported as a benign "key absent".
          const hosted = await unhostedSpaceError(result.error, spaceUri, ctx.profile);
          if (hosted) throw hosted;
          if (result.error.code === "KV_NOT_FOUND" || result.error.code === "NOT_FOUND") {
            outputJson({ key, exists: false, metadata: {} });
            return;
          }
          await throwKvError(result.error, spaceUri, ctx.profile);
        }

        outputJson({
          key,
          exists: true,
          metadata: result.data.headers ?? {},
        });
      } catch (error) {
        return handleError(error);
      }
    });
}
