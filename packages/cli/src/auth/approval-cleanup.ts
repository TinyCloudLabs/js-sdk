import { rm } from "node:fs/promises";
import { join } from "node:path";
import { profilePath } from "@tinycloud/operations/state";

export const APPROVAL_RETIRED_FILE = "approval-retired.json";
export const APPROVAL_COORD_DIR = ".approval-coord";

const globalState = globalThis as unknown as Record<symbol, unknown>;
export const inProcessRetirements: Map<string, bigint> =
  (globalState[Symbol.for("tinycloud.cli.approvalRetirementsNs.v1")] as Map<string, bigint> | undefined) ??
  (globalState[Symbol.for("tinycloud.cli.approvalRetirementsNs.v1")] = new Map<string, bigint>()) as Map<string, bigint>;

/** Remove all coordination and retirement state for a profile (called inside clearProfileCredentials under ProfileManager.withLock). */
export async function clearApprovalCoordination(profile: string): Promise<void> {
  const dir = profilePath(profile);
  await rm(join(dir, APPROVAL_RETIRED_FILE), { force: true });
  await rm(join(dir, APPROVAL_COORD_DIR), { recursive: true, force: true });
  const prefix = `${profile}\0`;
  for (const key of [...inProcessRetirements.keys()]) {
    if (key.startsWith(prefix)) inProcessRetirements.delete(key);
  }
}
