// src/config/constants.ts
import {
  profilesPath,
  tinycloudConfigPath,
  tinycloudHomePath
} from "@tinycloud/operations/state";
var CONFIG_DIR = tinycloudHomePath();
var PROFILES_DIR = profilesPath();
var CONFIG_FILE = tinycloudConfigPath();
var DEFAULT_HOST = "https://node.tinycloud.xyz";
var DEFAULT_OPENKEY_HOST = "https://openkey.so";
var DEFAULT_OPENKEY_DEVICE_API_HOST = "https://api.openkey.so";
var DEFAULT_SHARE_ORIGIN = "https://share.tinycloud.xyz";
var DEFAULT_PROFILE = "default";
var DEFAULT_CHAIN_ID = 1;
var CLI_DEFAULT_SESSION_EXPIRY_DAYS = 30;
var CLI_DEFAULT_SESSION_EXPIRY_MS = CLI_DEFAULT_SESSION_EXPIRY_DAYS * 24 * 60 * 60 * 1e3;
var PROFILE_COMMIT_LOCK_TIMEOUT_MS = 45e3;
var ExitCode = {
  SUCCESS: 0,
  ERROR: 1,
  USAGE_ERROR: 2,
  AUTH_REQUIRED: 3,
  NOT_FOUND: 4,
  PERMISSION_DENIED: 5,
  NETWORK_ERROR: 6,
  NODE_ERROR: 7,
  /** `tc secrets wait` only: the deadline passed while a secret was still missing. */
  PENDING: 8,
  /** A write was refused because the owner's TinyCloud storage is full. */
  STORAGE_FULL: 10,
  /** A secrets write was refused because the node has no per-secret keys (`NAMED_KEYS_UNSUPPORTED`); nothing was saved. */
  NAMED_KEYS_UNSUPPORTED: 11,
  /** `tc upgrade` refused before switching anything (`status: "refused"`, with a `reason`). */
  UPGRADE_REFUSED: 12,
  /** `tc upgrade` failed and the previous version is still the one that runs. */
  UPGRADE_FAILED_ROLLED_BACK: 13,
  /** `tc upgrade` failed and the previous version could not be restored; the output names the recovery command. */
  UPGRADE_FAILED_NOT_ROLLED_BACK: 14,
  /** Interrupted by SIGINT/SIGTERM (`CANCELLED`). */
  CANCELLED: 130
};
var OPENKEY_SPACE_SETUP_RETRY_HINT = "Wait a minute and retry; approving again in OpenKey re-runs the setup.";

// src/output/safe-text.ts
var UNSAFE_BLOCK = /[\u0000-\u0008\u000b-\u001f\u007f-\u009f\u061c\u200b-\u200f\u2028\u2029\u202a-\u202e\u2066-\u2069\ufeff]/g;
var UNSAFE_INLINE = /[\u0000-\u001f\u007f-\u009f\u061c\u200b-\u200f\u2028\u2029\u202a-\u202e\u2066-\u2069\ufeff]/g;
function escape(match) {
  return `\\u{${match.codePointAt(0).toString(16)}}`;
}
function safeBlock(text) {
  return text.replace(UNSAFE_BLOCK, escape);
}
function safeInline(text) {
  return text.replace(UNSAFE_INLINE, escape);
}
var ECHO_FIELD_MAX = 80;
var ECHO_LIST_MAX = 5;
function safeClipped(text, max = ECHO_FIELD_MAX) {
  const escaped = Array.from(safeInline(text));
  return escaped.length <= max ? escaped.join("") : `${escaped.slice(0, max).join("")}\u2026`;
}
function safeClippedList(items) {
  const shown = items.slice(0, ECHO_LIST_MAX).map((item) => `"${safeClipped(item)}"`).join(", ");
  return items.length > ECHO_LIST_MAX ? `${shown} \u2026 and ${items.length - ECHO_LIST_MAX} more` : shown;
}
var JSON_UNSAFE = /[\u007f-\u009f\u061c\u200b-\u200f\u2028\u2029\u202a-\u202e\u2066-\u2069\ufeff]/g;
function safeJsonStringify(value, space) {
  const text = JSON.stringify(value, null, space);
  return text === void 0 ? text : text.replace(JSON_UNSAFE, (character) => `\\u${character.charCodeAt(0).toString(16).padStart(4, "0")}`);
}

// src/output/theme.ts
import chalk from "chalk";
var TC_PALETTE = {
  primary: "#4473b9",
  accent: "#5b9bd5",
  success: "#2fba6a",
  warn: "#e8a838",
  error: "#d94040",
  muted: "#808080",
  dim: "#5a5a5a"
};
var theme = {
  primary: chalk.hex(TC_PALETTE.primary),
  accent: chalk.hex(TC_PALETTE.accent),
  success: chalk.hex(TC_PALETTE.success),
  warn: chalk.hex(TC_PALETTE.warn),
  error: chalk.hex(TC_PALETTE.error),
  muted: chalk.hex(TC_PALETTE.muted),
  dim: chalk.hex(TC_PALETTE.dim),
  heading: chalk.bold.hex(TC_PALETTE.primary),
  command: chalk.hex(TC_PALETTE.accent),
  brand: chalk.bold.hex(TC_PALETTE.primary),
  label: chalk.bold,
  value: chalk.white,
  hint: chalk.italic.hex(TC_PALETTE.muted)
};

// src/output/warnings.ts
var PENDING_WARNINGS = /* @__PURE__ */ Symbol.for("tinycloud.cli.pendingWarnings.v1");
function warningKey(warning) {
  return JSON.stringify([warning.code, warning.reason, warning.grantCid ?? null]);
}
function mergeWarnings(first, second) {
  const merged = [...first];
  const counts = /* @__PURE__ */ new Map();
  for (const warning of first) {
    const key = warningKey(warning);
    counts.set(key, (counts.get(key) ?? 0) + 1);
  }
  const seen = /* @__PURE__ */ new Map();
  for (const warning of second) {
    const key = warningKey(warning);
    const occurrence = (seen.get(key) ?? 0) + 1;
    seen.set(key, occurrence);
    if (occurrence > (counts.get(key) ?? 0)) merged.push(warning);
  }
  return merged;
}
function recordWarnings(warnings) {
  if (warnings.length === 0) return;
  const holder = globalThis;
  holder[PENDING_WARNINGS] = mergeWarnings(holder[PENDING_WARNINGS] ?? [], warnings);
}
function recordRegistryFallbackWarning(_message, reason = "using_default_node") {
  recordWarnings([{ code: "REGISTRY_UNAVAILABLE", reason }]);
}
function drainWarnings() {
  const holder = globalThis;
  const warnings = holder[PENDING_WARNINGS] ?? [];
  delete holder[PENDING_WARNINGS];
  return warnings;
}
function discardWarnings(cid) {
  const holder = globalThis;
  if (holder[PENDING_WARNINGS]) {
    holder[PENDING_WARNINGS] = holder[PENDING_WARNINGS].filter((warning) => warning.grantCid !== cid);
  }
}

// src/output/formatter.ts
import { CLI_NAME } from "@tinycloud/operations/cli-name";
function outputJson(data) {
  process.stdout.write(safeJsonStringify(data, 2) + "\n");
}
function warningLine(warnings) {
  const cached = warnings.some(({ code, reason }) => code === "REGISTRY_UNAVAILABLE" && reason === "using_cached_settings");
  const skipped = warnings.filter(({ code }) => code !== "REGISTRY_UNAVAILABLE");
  const parts = [];
  if (cached) parts.push("Couldn't reach your storage settings, so this used the copy saved on this computer in the last hour.");
  if (skipped.length > 0) {
    const which = skipped.map((warning) => `${warning.grantCid ?? "unidentified"}: ${warning.reason}`).join(", ");
    const subject = skipped.length === 1 ? "A stored grant was" : `${skipped.length} stored grants were`;
    parts.push(`${subject} not used (${which}). Approve access again when a command needs it; remove the old grant with ${CLI_NAME} auth grants remove <cid>.`);
  }
  return parts.join(" ");
}
function outputError(code, message, hint, details = {}) {
  const { meta, warnings = [], setup, recovery, progress } = details;
  if (!shouldOutputJson()) {
    process.stderr.write(
      `${theme.error("\u2717")} ${theme.label(safeInline(code))}: ${safeBlock(message)}
`
    );
    if (hint) {
      for (const line of hint.split("\n")) {
        process.stderr.write(`  ${theme.hint(safeBlock(line))}
`);
      }
    }
    if (warnings.length > 0) process.stderr.write(`  ${theme.warn("!")} ${warningLine(warnings)}
`);
  } else {
    const payload = {
      error: { code, message }
    };
    if (hint) payload.error.hint = hint;
    if (recovery) payload.error.recovery = recovery;
    if (setup) payload.error.setup = setup;
    if (progress) payload.error.progress = progress;
    if (meta) payload.error.meta = meta;
    if (warnings.length > 0) payload.error.warnings = warnings;
    process.stderr.write(safeJsonStringify(payload, 2) + "\n");
  }
}
function outputWarnings(warnings) {
  const combined = mergeWarnings(drainWarnings(), operationWarnings(warnings));
  if (combined.length === 0) return;
  process.stderr.write(shouldOutputJson() ? `${safeJsonStringify({ warnings: combined })}
` : `${theme.warn("!")} ${warningLine(combined)}
`);
}
var WARNING_CODE = /^[A-Z][A-Z_]{0,63}$/;
var WARNING_REASON = /^[a-z][a-z_]{0,63}$/;
var DELEGATION_CID = /^bafkr4i[a-z2-7]{52}$/;
function operationWarnings(value) {
  if (!Array.isArray(value)) return [];
  return value.flatMap((warning) => {
    if (warning === null || typeof warning !== "object") return [];
    const { code, reason, grantCid } = warning;
    if (typeof code !== "string" || !WARNING_CODE.test(code) || typeof reason !== "string" || !WARNING_REASON.test(reason)) {
      return [];
    }
    return [{ code, reason, ...typeof grantCid === "string" && DELEGATION_CID.test(grantCid) ? { grantCid } : {} }];
  });
}
function isInteractive() {
  return Boolean(process.stdout.isTTY);
}
async function withSpinner(label, fn) {
  if (shouldOutputJson()) {
    return fn();
  }
  if (process.stdout.columns === 0 || process.stderr.columns === 0) {
    try {
      const result = await fn();
      process.stderr.write(`${label}
`);
      return result;
    } catch (error) {
      process.stderr.write(`${label} failed
`);
      throw error;
    }
  }
  const { default: ora } = await import("ora");
  const spinner = ora(label).start();
  try {
    const result = await fn();
    spinner.succeed(label);
    return result;
  } catch (error) {
    spinner.fail(label);
    throw error;
  }
}
var JSON_REQUESTED = /* @__PURE__ */ Symbol.for("tinycloud.cli.jsonOutputRequested");
function shouldOutputJson() {
  return !isInteractive() || (globalThis[JSON_REQUESTED] ?? process.argv.includes("--json"));
}
function formatField(label, value) {
  if (value === null || value === void 0) return `  ${theme.label(label + ":")} ${theme.muted("\u2014")}`;
  if (typeof value === "boolean") {
    return `  ${theme.label(label + ":")} ${value ? theme.success("yes") : theme.muted("no")}`;
  }
  return `  ${theme.label(label + ":")} ${theme.value(String(value))}`;
}
function formatTable(headers, rows) {
  const widths = headers.map(
    (h, i) => Math.max(h.length, ...rows.map((r) => (r[i] || "").length))
  );
  const headerLine = headers.map((h, i) => theme.label(h.padEnd(widths[i]))).join("  ");
  const separator = widths.map((w) => theme.dim("\u2500".repeat(w))).join("  ");
  const dataLines = rows.map(
    (row) => row.map((cell, i) => (cell || "").padEnd(widths[i])).join("  ")
  );
  return [headerLine, separator, ...dataLines].join("\n");
}
function output(data, humanFormatter) {
  if (shouldOutputJson() || !humanFormatter) {
    outputJson(data);
  } else {
    process.stdout.write(humanFormatter() + "\n");
  }
}
function formatCheck(ok, label, detail) {
  const icon = ok === "warn" ? theme.warn("\u26A0") : ok ? theme.success("\u2713") : theme.error("\u2717");
  const detailStr = detail ? ` ${theme.muted(`(${detail})`)}` : "";
  return `${icon} ${label}${detailStr}`;
}
function formatSection(title) {
  return `
${theme.heading(title)}`;
}
function formatBytes(bytes) {
  if (bytes < 1024) return `${bytes} B`;
  if (bytes < 1024 * 1024) return `${(bytes / 1024).toFixed(1)} KB`;
  return `${(bytes / (1024 * 1024)).toFixed(1)} MB`;
}

export {
  CONFIG_DIR,
  PROFILES_DIR,
  CONFIG_FILE,
  DEFAULT_HOST,
  DEFAULT_OPENKEY_HOST,
  DEFAULT_OPENKEY_DEVICE_API_HOST,
  DEFAULT_SHARE_ORIGIN,
  DEFAULT_PROFILE,
  DEFAULT_CHAIN_ID,
  CLI_DEFAULT_SESSION_EXPIRY_DAYS,
  CLI_DEFAULT_SESSION_EXPIRY_MS,
  PROFILE_COMMIT_LOCK_TIMEOUT_MS,
  ExitCode,
  OPENKEY_SPACE_SETUP_RETRY_HINT,
  safeBlock,
  safeInline,
  ECHO_LIST_MAX,
  safeClipped,
  safeClippedList,
  theme,
  mergeWarnings,
  recordWarnings,
  recordRegistryFallbackWarning,
  drainWarnings,
  discardWarnings,
  outputJson,
  outputError,
  outputWarnings,
  operationWarnings,
  isInteractive,
  withSpinner,
  shouldOutputJson,
  formatField,
  formatTable,
  output,
  formatCheck,
  formatSection,
  formatBytes
};
//# sourceMappingURL=chunk-QMWSDNPC.js.map