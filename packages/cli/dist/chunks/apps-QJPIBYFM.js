import {
  ProfileManager
} from "./chunk-IGVE7NF4.js";
import "./chunk-RZA2BIBK.js";
import {
  CLIError,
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

// src/commands/apps.ts
import { CLI_NAME } from "@tinycloud/operations/cli-name";
var APPLICATIONS_SPACE = "applications";
function registerAppsCommand(program) {
  const apps = program.command("apps").description("Install catalog apps into your applications space");
  apps.command("install <app_id>").description("Install a pinned catalog app: verify Share bytes, apply its schema, write its knowledge bundle").addHelpText(
    "after",
    `
Examples:
  $ ${CLI_NAME} apps install xyz.tinycloud.sample.healthlog
`
  ).action(async (appIdInput, _options, cmd) => {
    try {
      const [{ assertKnowledgeAppId }, { pinnedApp }, { installApp }] = await Promise.all([
        import("./knowledge-input-DVYRZK4L.js"),
        import("./apps-install-pin-UCSNX3XL.js"),
        import("./apps-install-D2CFWLMI.js")
      ]);
      const appId = assertKnowledgeAppId(appIdInput);
      const entry = pinnedApp(appId);
      if (!entry) throw new CLIError("UNKNOWN_APP", `No pinned catalog entry for ${appId}`, ExitCode.USAGE_ERROR);
      const ctx = await ProfileManager.resolveContext(cmd.optsWithGlobals());
      const [{ ensureAuthenticated }, { operationSpaceResolver }] = await Promise.all([
        import("./sdk-REHEFZMG.js"),
        import("@tinycloud/operations/delegation-binding")
      ]);
      const node = await ensureAuthenticated(ctx);
      const profile = await ProfileManager.getProfile(ctx.profile);
      const spaceUri = operationSpaceResolver(node, profile.spaceId)(APPLICATIONS_SPACE);
      const io = appsInstallIo(node.kvForSpace(spaceUri), node.sqlForSpace(spaceUri).db(entry.database));
      const result = await withSpinner(`Installing ${appId}...`, () => installApp(appId, io)).catch(async (error) => {
        throw await installFailure(error);
      });
      if (shouldOutputJson()) outputJson(result);
      else printResult(result);
    } catch (error) {
      return handleError(error);
    }
  });
}
function appsInstallIo(kv, db) {
  return {
    async fetchBytes(url) {
      const response = await fetch(url, { redirect: "error" });
      if (!response.ok) throw new Error(`HTTP ${response.status}`);
      return new Uint8Array(await response.arrayBuffer());
    },
    async kvGet(key) {
      const result = await kv.get(key, { binary: true });
      if (result.ok) {
        const bytes = result.data.data;
        if (bytes instanceof Uint8Array) return bytes;
        throw new Error("KV_GET_NOT_BYTES");
      }
      if (result.error.code === "KV_NOT_FOUND") return void 0;
      throw new Error(result.error.code ?? "KV_GET_FAILED");
    },
    async kvCreate(key, bytes) {
      const result = await kv.put(key, bytes, { ifNoneMatch: "*" });
      if (result.ok) return "created";
      if (result.error.code === "KV_PRECONDITION_FAILED") return "exists";
      throw new Error(result.error.code ?? "KV_PUT_FAILED");
    },
    async sqlExecute(statement) {
      const result = await db.execute(statement);
      if (!result.ok) throw new Error(result.error.code ?? "SQL_EXECUTE_FAILED");
    },
    async sqlTableNames() {
      const result = await db.query("SELECT name FROM sqlite_master WHERE type = 'table'");
      if (!result.ok) throw new Error(result.error.code ?? "SQL_QUERY_FAILED");
      return result.data.rows.map(tableName);
    }
  };
}
function tableName(row) {
  if (Array.isArray(row)) return String(row[0]);
  if (row !== null && typeof row === "object" && "name" in row) return String(row.name);
  throw new Error("SQL_ROW_UNEXPECTED");
}
async function installFailure(error) {
  const { AppsInstallError } = await import("./apps-install-D2CFWLMI.js");
  if (!(error instanceof AppsInstallError)) return error;
  return new CLIError(error.code, error.message, ExitCode.ERROR);
}
function printResult(result) {
  const rows = [
    ["App", result.appId],
    ["Status", result.status],
    ["Database", result.database],
    ["Tables created", result.tablesCreated.join(", ") || "none"],
    ["Views recreated", result.viewsRecreated.join(", ") || "none"],
    ["Knowledge written", String(result.filesWritten.length)],
    ["Knowledge unchanged", String(result.filesUnchanged.length)],
    ["Knowledge left as edited", String(result.conflicts.length)]
  ];
  process.stdout.write(formatTable(["Field", "Value"], rows) + "\n");
  if (result.conflicts.length > 0) {
    const count = result.conflicts.length;
    const sentence = count === 1 ? "1 note was left as you edited it" : `${count} notes were left as you edited them`;
    process.stdout.write(theme.muted(`${sentence}: ${result.conflicts.join(", ")}`) + "\n");
  }
  if (result.status === "already") {
    process.stdout.write(theme.muted("Already installed; views refreshed.") + "\n");
  }
}
export {
  appsInstallIo,
  registerAppsCommand
};
//# sourceMappingURL=apps-QJPIBYFM.js.map