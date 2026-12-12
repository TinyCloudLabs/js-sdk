import {
  restoreProfileSessionNode
} from "./chunk-IDCGNWUZ.js";
import {
  normalizePkhIdentifier
} from "./chunk-QACEPG2R.js";
import {
  CLIError
} from "./chunk-CGKZ3QXJ.js";
import {
  ExitCode,
  OPENKEY_SPACE_SETUP_RETRY_HINT
} from "./chunk-QMWSDNPC.js";

// src/auth/space-setup.ts
var SPACE_SETUP_TIMEOUT_MS = 15e4;
var POLL_DELAYS_MS = [2e3, 3e3, 5e3, 8e3, 13e3, 15e3];
var PROGRESS_INTERVAL_MS = 15e3;
var SPACE_ERROR_MAX_LENGTH = 500;
function spaceSetupReport(delegation) {
  const rawError = typeof delegation.spaceError === "string" ? delegation.spaceError : void 0;
  const error = rawError?.replace(/[\u0000-\u001f\u007f-\u009f\s]+/g, " ").trim().slice(0, SPACE_ERROR_MAX_LENGTH);
  const ready = delegation.spaceReady;
  if (ready === true) return void 0;
  const pending = delegation.spacePending === true || ready === null;
  if (!pending && !error && ready !== false) return void 0;
  return {
    ready: ready === false || ready === null ? ready : void 0,
    pending,
    ...error ? { error } : {}
  };
}
async function awaitSpaceSetup(report, deps) {
  const write = deps.write ?? ((line) => {
    process.stderr.write(`${line}
`);
  });
  const sleep = deps.sleep ?? ((ms) => new Promise((resolve) => setTimeout(resolve, ms)));
  const now = deps.now ?? Date.now;
  const timeoutMs = deps.timeoutMs ?? SPACE_SETUP_TIMEOUT_MS;
  const started = now();
  const deadline = started + timeoutMs;
  const probe = async () => deps.probe().catch(() => "transient");
  const unreadable = () => write(
    `Warning: this login cannot read your TinyCloud space to check it${report.error ? `; OpenKey reported: ${report.error}` : report.pending ? "; OpenKey is still setting it up" : ""}. If the first storage command fails with "Space not found", OpenKey is still setting up your space. ${OPENKEY_SPACE_SETUP_RETRY_HINT}`
  );
  let result = await probe();
  if (result === "hosted") {
    if (!report.pending && report.error) write(`Warning: OpenKey reported a problem finishing your account setup: ${report.error}`);
    return;
  }
  if (result === "unreadable") {
    unreadable();
    return;
  }
  if (!report.pending) {
    if (result === "transient") {
      write(`Warning: could not check whether your TinyCloud space is hosted${report.error ? `; OpenKey reported: ${report.error}` : ""}. ${OPENKEY_SPACE_SETUP_RETRY_HINT}`);
      return;
    }
    if (report.error) {
      throw new CLIError(
        "SPACE_SETUP_FAILED",
        `OpenKey could not finish setting up your space: ${report.error} Your login is saved, but storage commands will fail with "Space not found" until the space is hosted.`,
        ExitCode.ERROR,
        { hint: "Approve again in OpenKey to re-run the setup, then retry." }
      );
    }
    write(
      'Warning: OpenKey did not set up your TinyCloud space (spaceReady: false), so storage commands will fail with "Space not found". Turn on Auto-Sign in OpenKey and approve again, or host the space from a wallet profile.'
    );
    return;
  }
  write(
    "Setting up your space\u2026 (OpenKey is hosting it; this can take a minute or two)" + (report.error ? ` OpenKey reported: ${report.error} It is still retrying.` : "")
  );
  let lastProgress = started;
  for (let attempt = 0; ; attempt++) {
    const current = now();
    if (current >= deadline) break;
    await sleep(Math.min(POLL_DELAYS_MS[Math.min(attempt, POLL_DELAYS_MS.length - 1)], deadline - current));
    result = await probe();
    if (result === "hosted") {
      write("Your space is ready.");
      return;
    }
    if (result === "unreadable") {
      unreadable();
      return;
    }
    const elapsed = now();
    if (elapsed < deadline && elapsed - lastProgress >= PROGRESS_INTERVAL_MS) {
      lastProgress = elapsed;
      write(`Still setting up your space\u2026 (${Math.round((elapsed - started) / 1e3)}s)`);
    }
  }
  throw new CLIError(
    "SPACE_SETUP_PENDING",
    `OpenKey is still setting up your space after ${Math.round(timeoutMs / 1e3)} seconds.${report.error ? ` OpenKey's last report: ${report.error}` : ""} Your login is saved, but storage commands will fail with "Space not found" until the space is hosted.`,
    ExitCode.ERROR,
    { hint: OPENKEY_SPACE_SETUP_RETRY_HINT }
  );
}
function hasKvAction(permission, action) {
  return permission.actions.some((entry) => entry === action || entry === `tinycloud.kv/${action}`);
}
function readTarget(permissions) {
  const kv = (permissions ?? []).filter((permission) => permission.service === "tinycloud.kv" || permission.service === "kv");
  const list = kv.find((permission) => hasKvAction(permission, "list"));
  if (list) return { op: "list", prefix: list.path };
  const get = kv.find((permission) => hasKvAction(permission, "get"));
  if (!get) return void 0;
  return { op: "get", key: get.path === "" || get.path.endsWith("/") ? `${get.path}.tinycloud-space-probe` : get.path };
}
var UNHOSTED = /space not found/i;
function kvSpaceProbe(ctx, permissions, restore = restoreProfileSessionNode, spaceId, ownSpaceThroughNode = false) {
  const target = readTarget(permissions);
  const sql = permissions?.find((p) => (p.service === "tinycloud.sql" || p.service === "sql") && p.actions.some((a) => a === "read" || a === "tinycloud.sql/read") && p.path !== "" && !p.path.endsWith("/"));
  let restored;
  return async () => {
    if (!target && !sql) return "unreadable";
    restored ??= await restore(ctx);
    if ("unavailable" in restored) return "unreadable";
    const primary = restored.node.spaceId;
    const scoped = Boolean(spaceId) && (!ownSpaceThroughNode || primary !== void 0 && normalizePkhIdentifier(spaceId) !== normalizePkhIdentifier(primary));
    const kv = scoped ? restored.node.space(spaceId).kv : restored.node.kv;
    const result = target ? target.op === "list" ? await kv.list({ prefix: target.prefix, limit: 1 }) : await kv.get(target.key) : await restored.node.sqlForSpace(spaceId ?? restored.node.spaceId).db(sql.path).query("SELECT 1");
    if (result.ok) return "hosted";
    const status = result.error.meta?.status;
    if (status === 404 && UNHOSTED.test(result.error.message)) return "unhosted";
    if (status === 401 || status === 403) return "unreadable";
    return result.error.code === "KV_NOT_FOUND" || status === 404 ? "hosted" : "transient";
  };
}
async function ensureSpaceSetup(ctx, delegation, permissions, timeoutMs, restore = restoreProfileSessionNode) {
  if (Array.isArray(delegation.requestedSpaces)) {
    const deadline = Date.now() + (timeoutMs ?? SPACE_SETUP_TIMEOUT_MS);
    for (const entry of delegation.requestedSpaces) {
      const report2 = spaceSetupReport(entry);
      if (!report2) continue;
      const id = entry.spaceId;
      const scoped = permissions?.filter((p) => normalizePkhIdentifier(p.space ?? "") === normalizePkhIdentifier(id) || p.space === entry.space);
      await awaitSpaceSetup(report2, {
        probe: kvSpaceProbe(ctx, scoped, restore, id),
        timeoutMs: Math.max(0, deadline - Date.now()),
        write: (line) => process.stderr.write(`${id}: ${line}
`)
      });
    }
    return;
  }
  const report = spaceSetupReport(delegation);
  if (!report) return;
  const spaceId = typeof delegation.spaceId === "string" ? delegation.spaceId : void 0;
  await awaitSpaceSetup(report, { probe: kvSpaceProbe(ctx, permissions, restore, spaceId, true), ...timeoutMs === void 0 ? {} : { timeoutMs } });
}
async function recheckSpaceHosting(ctx, sessionSpaceId, permissions, options) {
  if (options.confirmed.has(sessionSpaceId)) return;
  const probe = kvSpaceProbe(ctx, permissions, options.restore);
  const first = await probe().catch(() => "transient");
  if (first === "hosted") options.confirmed.add(sessionSpaceId);
  if (first !== "unhosted") return;
  await awaitSpaceSetup({ ready: null, pending: true }, {
    probe,
    ...options.timeoutMs === void 0 ? {} : { timeoutMs: options.timeoutMs },
    ...options.sleep === void 0 ? {} : { sleep: options.sleep },
    ...options.now === void 0 ? {} : { now: options.now },
    ...options.write === void 0 ? {} : { write: options.write }
  });
  options.confirmed.add(sessionSpaceId);
}
function createSpaceRecheck() {
  const confirmed = /* @__PURE__ */ new Set();
  let settled = false;
  return {
    settle: () => {
      settled = true;
    },
    check: async (ctx, sessionSpaceId, permissions, options = {}) => {
      if (settled) return;
      await recheckSpaceHosting(ctx, sessionSpaceId, permissions, { ...options, confirmed });
    }
  };
}

export {
  SPACE_SETUP_TIMEOUT_MS,
  spaceSetupReport,
  awaitSpaceSetup,
  kvSpaceProbe,
  ensureSpaceSetup,
  recheckSpaceHosting,
  createSpaceRecheck
};
//# sourceMappingURL=chunk-XHOZRDUB.js.map