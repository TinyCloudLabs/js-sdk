import {
  CLIError
} from "./chunk-CGKZ3QXJ.js";
import {
  ExitCode
} from "./chunk-QMWSDNPC.js";

// src/auth/session-expired.ts
import { signInRecovery } from "@tinycloud/operations/recovery";
import { CLI_NAME } from "@tinycloud/operations/cli-name";
var SESSION_EXPIRED_REASON = "session_expired";
function signInAgainHint(profileName, posture) {
  const delegate = posture === "delegate-session";
  const { command } = signInRecovery(
    profileName,
    delegate ? "delegate-session" : posture === "local-owner-key" ? "local-owner-key" : "owner-openkey"
  );
  if (command === void 0) {
    return delegate ? `Have the owner approve a new scoped login for profile ${JSON.stringify(profileName)} with ${CLI_NAME} auth login --method openkey --paste --manifest <manifest.json>.` : `Sign in again to profile ${JSON.stringify(profileName)} with ${CLI_NAME} auth login.`;
  }
  return delegate ? `Have the owner approve a new scoped login: ${command}. Pass the owner's code on stdin, newline-terminated.` : `Sign in again with: ${command}`;
}
function sessionExpiredError(profileName, posture) {
  return new CLIError(
    "AUTH_REQUIRED",
    `The session for profile "${profileName}" has expired or is no longer valid.`,
    ExitCode.AUTH_REQUIRED,
    { hint: signInAgainHint(profileName, posture), reason: SESSION_EXPIRED_REASON }
  );
}
function withSignInHint(error, profileName, posture) {
  if (error.code !== "AUTH_REQUIRED") return error;
  return new CLIError(error.code, error.message, error.exitCode, {
    ...error.metadata,
    hint: signInAgainHint(profileName, posture)
  });
}
function isSessionExpiredError(error) {
  return error instanceof CLIError && error.metadata?.reason === SESSION_EXPIRED_REASON;
}

export {
  signInAgainHint,
  sessionExpiredError,
  withSignInHint,
  isSessionExpiredError
};
//# sourceMappingURL=chunk-AETH4Y6N.js.map