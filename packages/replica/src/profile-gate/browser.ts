import { ReplicaError, ReplicaErrorCode } from "../errors";

export { grantInstallHashOf, identityHashOf, principalHashOf, REPLICA_DENY_FLOOR_FILE } from "./shared";
export type { DeferredEraseToken } from "./gateFile.js";

async function requiresProfileFiles(): Promise<never> {
  throw new ReplicaError(ReplicaErrorCode.RUNTIME_UNSUPPORTED, "Replica profile gate files require Node.js or Bun.");
}

// A web bundle can load this entry, but must never mistake an unsupported file operation for success.
export {
  requiresProfileFiles as advanceInactiveGate,
  requiresProfileFiles as assertGateAccess,
  requiresProfileFiles as clearGateIntent,
  requiresProfileFiles as denyGate,
  requiresProfileFiles as deferredGateToken,
  requiresProfileFiles as establishSessionStamp,
  requiresProfileFiles as readFirstInstall,
  requiresProfileFiles as resumeDeferredGate,
  requiresProfileFiles as readGateSnapshot,
  requiresProfileFiles as readLogoutGate,
  requiresProfileFiles as recordFirstInstall,
  requiresProfileFiles as recordGrantInstall,
  requiresProfileFiles as restoreSessionStamp,
};
