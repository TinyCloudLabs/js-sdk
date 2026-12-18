import {
  writePrivateOutput
} from "./chunk-4UNTJLAW.js";
import {
  unhostedSpaceError
} from "./chunk-Q4IS6MGW.js";
import "./chunk-WCTCT5ZR.js";
import {
  ProfileManager
} from "./chunk-IGVE7NF4.js";
import "./chunk-RZA2BIBK.js";
import {
  CLIError,
  cliErrorFromService,
  handleError
} from "./chunk-TI2LCSFB.js";
import {
  ExitCode,
  formatTable,
  outputJson,
  shouldOutputJson,
  theme,
  withSpinner
} from "./chunk-3RSXBCGK.js";
import "./chunk-W7NC74ZX.js";

// src/commands/kv.ts
import { readFile } from "fs/promises";
var ensureAuthenticated = async (...args) => (await import("./sdk-REHEFZMG.js")).ensureAuthenticated(...args);
var resolveSpaceUri = async (...args) => (await import("./space-7YGSDDUH.js")).resolveSpaceUri(...args);
async function throwKvError(error, spaceUri, profileName) {
  const hosted = await unhostedSpaceError(error, spaceUri, profileName);
  if (hosted) throw hosted;
  throw cliErrorFromService(error);
}
function assertAddressableKey(key) {
  for (let i = 0; i < key.length; i++) {
    const code = key.charCodeAt(i);
    if (code <= 32 || code === 127) {
      throw new CLIError("USAGE_ERROR", "KV keys cannot contain spaces or control characters; use a URL-safe key", ExitCode.USAGE_ERROR);
    }
  }
}
async function readStdin() {
  const chunks = [];
  for await (const chunk of process.stdin) {
    chunks.push(typeof chunk === "string" ? Buffer.from(chunk) : chunk);
  }
  return Buffer.concat(chunks);
}
async function kvHandle(node, spaceInput, profileName) {
  const spaceUri = await resolveSpaceUri(spaceInput, profileName);
  const kv = spaceUri ? node.kvForSpace(spaceUri) : node.kv;
  return { kv, spaceUri };
}
function retryFields(retry) {
  return retry ? { attempts: retry.attempts, backoffMs: retry.backoffMs } : {};
}
function registerKvCommand(program) {
  const kv = program.command("kv").description("Key-value store operations");
  kv.command("get <key>").description("Get a value by key").option("--raw", "Output raw value (no JSON wrapping)").option("-o, --output <file>", "Write value to file").option("--space <name|uri>", "Target a non-primary space (short name or full URI)").action(async (key, options, cmd) => {
    try {
      assertAddressableKey(key);
      const globalOpts = cmd.optsWithGlobals();
      const ctx = await ProfileManager.resolveContext(globalOpts);
      const node = await ensureAuthenticated(ctx);
      const { kv: kv2, spaceUri } = await kvHandle(node, options.space, ctx.profile);
      const wantBytes = !!options.output || !!options.raw;
      const result = await withSpinner(
        `Getting ${key}...`,
        () => kv2.get(key, wantBytes ? { binary: true } : void 0)
      );
      if (!result.ok) {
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
        await writePrivateOutput(options.output, data);
        outputJson({ key, written: options.output });
        return;
      }
      if (options.raw) {
        process.stdout.write(data);
        return;
      }
      if (shouldOutputJson()) {
        outputJson({
          key,
          data,
          metadata,
          ...retryFields(result.data.retry)
        });
      } else {
        const content = typeof data === "string" ? data : JSON.stringify(data);
        process.stdout.write(content + "\n");
      }
    } catch (error) {
      return handleError(error);
    }
  });
  kv.command("put <key> [value]").description("Set a value").option("--file <path>", "Read value from file").option("--stdin", "Read value from stdin").option("--if-none-match <value>", "`--if-none-match '*'`: Write only if the key doesn't exist yet; never overwrite").option("--space <name|uri>", "Target a non-primary space (short name or full URI)").action(async (key, value, options, cmd) => {
    try {
      assertAddressableKey(key);
      if (options.ifNoneMatch !== void 0 && options.ifNoneMatch !== "*") {
        throw new CLIError("USAGE_ERROR", "`--if-none-match` only accepts `'*'`.", ExitCode.USAGE_ERROR);
      }
      const globalOpts = cmd.optsWithGlobals();
      const ctx = await ProfileManager.resolveContext(globalOpts);
      const node = await ensureAuthenticated(ctx);
      let putValue;
      const sources = [value !== void 0, !!options.file, !!options.stdin].filter(Boolean);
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
        try {
          putValue = JSON.parse(value);
        } catch {
          putValue = value;
        }
      }
      const { kv: kv2, spaceUri } = await kvHandle(node, options.space, ctx.profile);
      const result = await withSpinner(`Writing ${key}...`, () => kv2.put(
        key,
        putValue,
        options.ifNoneMatch === "*" ? { ifNoneMatch: "*" } : void 0
      ));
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
  kv.command("delete <key>").description("Delete a key").option("--space <name|uri>", "Target a non-primary space (short name or full URI)").action(async (key, options, cmd) => {
    try {
      assertAddressableKey(key);
      const globalOpts = cmd.optsWithGlobals();
      const ctx = await ProfileManager.resolveContext(globalOpts);
      const node = await ensureAuthenticated(ctx);
      const { kv: kv2, spaceUri } = await kvHandle(node, options.space, ctx.profile);
      const result = await withSpinner(`Deleting ${key}...`, () => kv2.delete(key));
      if (!result.ok) {
        await throwKvError(result.error, spaceUri, ctx.profile);
      }
      outputJson({ key, deleted: true, ...retryFields(result.data?.retry) });
    } catch (error) {
      return handleError(error);
    }
  });
  kv.command("list").description("List keys").option("--prefix <prefix>", "Filter by key prefix").option("--space <name|uri>", "Target a non-primary space (short name or full URI)").option("--limit <n>", "Keys per page, 1-1000 (the node's default otherwise)").option("--cursor <cursor>", "Continue from a previous page's nextCursor").option("--all", "Follow nextCursor until the listing is complete").action(async (options, cmd) => {
    try {
      if (options.prefix) assertAddressableKey(options.prefix);
      const limit = options.limit === void 0 ? void 0 : Number(options.limit);
      if (limit !== void 0 && (!Number.isInteger(limit) || limit < 1 || limit > 1e3)) {
        throw new CLIError("USAGE_ERROR", "--limit must be an integer from 1 through 1000", ExitCode.USAGE_ERROR);
      }
      const globalOpts = cmd.optsWithGlobals();
      const ctx = await ProfileManager.resolveContext(globalOpts);
      const node = await ensureAuthenticated(ctx);
      const { kv: kv2, spaceUri } = await kvHandle(node, options.space, ctx.profile);
      const keyList = [];
      let cursor = options.cursor;
      let truncated;
      const seenCursors = /* @__PURE__ */ new Set();
      for (; ; ) {
        const result = await withSpinner("Listing keys...", () => kv2.list({
          ...options.prefix ? { prefix: options.prefix } : {},
          ...limit === void 0 ? {} : { limit },
          ...cursor === void 0 ? {} : { cursor }
        }));
        if (!result.ok) {
          if (cursor !== void 0 && result.error.meta?.status === 400) {
            throw new CLIError(
              "KV_LIST_CURSOR_INVALID",
              `The node rejected the list cursor (${result.error.message}).`,
              ExitCode.USAGE_ERROR,
              { hint: "Start the listing again without --cursor, or pass a nextCursor from a recent kv list." }
            );
          }
          await throwKvError(result.error, spaceUri, ctx.profile);
          break;
        }
        for (const key of result.data.keys) keyList.push(key);
        truncated = result.data.truncated;
        cursor = truncated === true ? result.data.nextCursor : void 0;
        if (options.all && truncated === true && cursor === void 0) {
          throw new CLIError("KV_LIST_CURSOR_MISSING", "The node reported more keys but no cursor to continue from, so the listing can't be completed.", ExitCode.ERROR);
        }
        if (!options.all || cursor === void 0) break;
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
          nextCursor: cursor ?? null
        });
      } else {
        if (keyList.length === 0) {
          process.stdout.write(theme.muted("No keys found.") + "\n");
        } else {
          const rows = keyList.map((key) => [key, "\u2014", "\u2014"]);
          process.stdout.write(formatTable(["Key", "Size", "Updated"], rows) + "\n");
        }
        if (cursor !== void 0) {
          process.stdout.write(theme.muted(`More keys follow. Run again with --cursor ${cursor}, or use --all.`) + "\n");
        } else if (truncated === true) {
          process.stdout.write(theme.muted("More keys follow, but the node gave no cursor to continue from.") + "\n");
        }
      }
    } catch (error) {
      return handleError(error);
    }
  });
  kv.command("head <key>").description("Get metadata for a key (no body)").option("--space <name|uri>", "Target a non-primary space (short name or full URI)").action(async (key, options, cmd) => {
    try {
      assertAddressableKey(key);
      const globalOpts = cmd.optsWithGlobals();
      const ctx = await ProfileManager.resolveContext(globalOpts);
      const node = await ensureAuthenticated(ctx);
      const { kv: kv2, spaceUri } = await kvHandle(node, options.space, ctx.profile);
      const result = await withSpinner(`Checking ${key}...`, () => kv2.head(key));
      if (!result.ok) {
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
        metadata: result.data.headers ?? {}
      });
    } catch (error) {
      return handleError(error);
    }
  });
}
export {
  registerKvCommand
};
//# sourceMappingURL=kv-IJTEOGRX.js.map