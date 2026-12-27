import {
  CLIError
} from "./chunk-XTT4UTGB.js";
import {
  ExitCode
} from "./chunk-3RSXBCGK.js";

// src/auth/next-line.ts
import { CLI_NAME } from "@tinycloud/operations/cli-name";
var shellWord = (arg) => /^[A-Za-z0-9_@%+=:,./-]+$/.test(arg) ? arg : `'${arg.replace(/'/g, `'\\''`)}'`;
var WORDS = { onboard: true, auth: true, grant: true };
var VALUE_FLAGS = {
  "--timeout": true,
  "--with": true,
  "--expiry": true,
  "--profile": true,
  "-p": true,
  "--host": true,
  "-H": true
};
var BOOLEAN_FLAGS = {
  "--json": true,
  "--yes": true,
  "--quiet": true,
  "-q": true,
  "--verbose": true,
  "-v": true,
  "--no-cache": true,
  "--no-retry": true,
  "--replication": true,
  "--no-replication": true
};
var isKnown = (table, name) => Object.hasOwn(table, name);
var SOURCE_FILE = /^[A-Za-z0-9._/-]{1,64}\.json$/;
var PLAIN_VALUE = /^[A-Za-z0-9._:@/+, -]{1,64}$/;
var LONG_TOKEN = /^[A-Za-z0-9+/_-]{24,}={0,2}$/;
var JWT_LIKE = /^[A-Za-z0-9_-]{8,}\.[A-Za-z0-9_-]{8,}\.[A-Za-z0-9_-]*$/;
var safeValue = (value) => PLAIN_VALUE.test(value) && !LONG_TOKEN.test(value) && !JWT_LIKE.test(value);
function safeToEcho(argv) {
  for (let index = 0; index < argv.length; index += 1) {
    const arg = argv[index];
    if (isKnown(BOOLEAN_FLAGS, arg)) continue;
    if (isKnown(VALUE_FLAGS, arg)) {
      const value = argv[index += 1];
      if (value === void 0 || !safeValue(value)) return false;
      continue;
    }
    if (arg.startsWith("-")) return false;
    if (!isKnown(WORDS, arg) && !SOURCE_FILE.test(arg)) return false;
  }
  return true;
}
function readsStdin(argv) {
  if (argv.includes("--stdin") || argv.includes("--paste") || argv.includes("-")) return true;
  const grant = argv.findIndex((arg, index) => arg === "auth" && argv[index + 1] === "grant");
  if (grant === -1) return false;
  for (let index = grant + 2; index < argv.length; index += 1) {
    if (isKnown(VALUE_FLAGS, argv[index])) index += 1;
    else if (!argv[index].startsWith("-")) return false;
  }
  return true;
}
function safeRerunPhrase(argv = process.argv.slice(2)) {
  const stdin = readsStdin(argv);
  const command = !stdin && argv.length > 0 && safeToEcho(argv) ? `\`${[CLI_NAME, ...argv.map(shellWord)].join(" ")}\`` : "this same command";
  const again = stdin ? "again with the same input" : "again";
  return `${command} ${again}`;
}
function approvalNextLine(created, argv = process.argv.slice(2)) {
  const rerun = safeRerunPhrase(argv);
  return created ? `Next: send the owner the link above in your reply now. When the owner next writes to you, run ${rerun}.` : `Next: if you have not sent the owner the link above yet, send it in your reply now. When the owner next writes to you, run ${rerun}.`;
}

// src/auth/approval-wait.ts
var MAX_APPROVAL_TIMEOUT_MS = 9 * 6e4;
var APPROVAL_POLL_INTERVAL_MS = 2e3;
var APPROVAL_COLLECT_GRACE_MS = 3e4;
var APPROVAL_TIMEOUT = /^(\d+)([sm])$/;
function parseApprovalTimeout(value) {
  const match = APPROVAL_TIMEOUT.exec(value);
  if (!match && value !== "0") {
    throw new CLIError("INVALID_TIMEOUT", `Invalid --timeout ${JSON.stringify(value)}: use Ns or Nm (for example 60s or 5m), at most 9m.`, ExitCode.USAGE_ERROR);
  }
  const ms = match ? Number(match[1]) * (match[2] === "m" ? 6e4 : 1e3) : 0;
  if (ms === 0) {
    throw new CLIError("INVALID_TIMEOUT", `Invalid --timeout ${JSON.stringify(value)}: the wait must be longer than zero. Use Ns or Nm (for example 60s or 5m), at most 9m, or leave --timeout off to wait until the approval is answered.`, ExitCode.USAGE_ERROR);
  }
  if (ms > MAX_APPROVAL_TIMEOUT_MS) {
    throw new CLIError("INVALID_TIMEOUT", `--timeout may be at most 9m. Use a shorter wait (for example 60s); when the command exits with code 8 the approval is still pending, so run it again to keep waiting.`, ExitCode.USAGE_ERROR);
  }
  return ms;
}
var REQUEST_TIMEOUT_MS = 1e4;
var MIN_REQUEST_TIMEOUT_MS = 1e3;
function approvalLimitMs(wait, approved) {
  return wait.deadlineMs + (approved ? wait.graceMs ?? APPROVAL_COLLECT_GRACE_MS : 0);
}
var MIN_SPACE_SETUP_MS = 15e3;
function spaceSetupTimeoutMs(wait) {
  return Math.max(MIN_SPACE_SETUP_MS, approvalLimitMs(wait, true) - (wait.now ?? Date.now)());
}
function approvalRequestTimeoutMs(wait, approved) {
  if (!wait) return REQUEST_TIMEOUT_MS;
  const left = approvalLimitMs(wait, approved) - (wait.now ?? Date.now)();
  return Math.min(REQUEST_TIMEOUT_MS, Math.max(MIN_REQUEST_TIMEOUT_MS, left));
}
function firstCheckTimeoutMs(wait) {
  return wait.requestTimeoutMs ?? REQUEST_TIMEOUT_MS;
}
function approvalPendingError(pending, created = false, ownerNotice) {
  return new CLIError(
    "APPROVAL_PENDING",
    `Still waiting for the owner to approve in OpenKey. Run the same command again to keep waiting; the link stays valid until ${pending.expiresAt}.
${ownerNotice === void 0 ? "" : `${ownerNotice}
`}${approvalNextLine(created)}`,
    ExitCode.PENDING,
    { pending }
  );
}
var APPROVAL_TIMEOUT_OPTION_DESCRIPTION = `Wait at most this long for the owner's OpenKey approval (Ns or Nm, more than 0, at most 9m; for example 60s). Exits 8 with {"pending":{"step","of","approvalUrl","expiresAt"}} on stdout as soon as a new approval link exists, and again if the wait ends while the approval is still pending: that is not a failure. Send the owner the link, then run the same command with unchanged requested access to resume. A link that expired ends as exit 3 and its saved request is dropped once OpenKey says it is expired (or 11 minutes after its expiry); until then the next run asks OpenKey once more, so exit 3 can repeat once before a new request is made. An approval already given is still collected after the timeout, for at most 30 s more (plus up to 3 s). A resumed approval completes one status check of OpenKey whatever the --timeout, even a very short one (a new link exits 8 at once, with no check): the command can take up to about 10 s longer than the timeout; if OpenKey does not answer that check at all, the command exits 6 instead of reporting the approval as pending. On a new account onboard also waits for OpenKey to host each requested space, for the time left of timeout + 30 s grace (at least 15 s; about 90 s in all for 60s, at worst a little under 2 minutes); if one is not ready, exit 1 SPACE_SETUP_PENDING: wait a minute and run it again (the re-run checks the spaces again without a new approval; if a storage command later says Space not found, wait and retry). Without it the command waits until the approval is answered.`;

export {
  safeRerunPhrase,
  MAX_APPROVAL_TIMEOUT_MS,
  APPROVAL_POLL_INTERVAL_MS,
  APPROVAL_COLLECT_GRACE_MS,
  parseApprovalTimeout,
  approvalLimitMs,
  spaceSetupTimeoutMs,
  approvalRequestTimeoutMs,
  firstCheckTimeoutMs,
  approvalPendingError,
  APPROVAL_TIMEOUT_OPTION_DESCRIPTION
};
//# sourceMappingURL=chunk-OHV365Q7.js.map