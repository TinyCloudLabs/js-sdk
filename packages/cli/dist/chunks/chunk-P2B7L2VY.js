// src/auth/approval-cleanup.ts
import { rm } from "fs/promises";
import { join } from "path";
import { profilePath } from "@tinycloud/operations/state";
var APPROVAL_RETIRED_FILE = "approval-retired.json";
var APPROVAL_COORD_DIR = ".approval-coord";
var globalState = globalThis;
var inProcessRetirements = globalState[/* @__PURE__ */ Symbol.for("tinycloud.cli.approvalRetirementsNs.v1")] ?? (globalState[/* @__PURE__ */ Symbol.for("tinycloud.cli.approvalRetirementsNs.v1")] = /* @__PURE__ */ new Map());
async function clearApprovalCoordination(profile) {
  const dir = profilePath(profile);
  await rm(join(dir, APPROVAL_RETIRED_FILE), { force: true });
  await rm(join(dir, APPROVAL_COORD_DIR), { recursive: true, force: true });
  const prefix = `${profile}\0`;
  for (const key of [...inProcessRetirements.keys()]) {
    if (key.startsWith(prefix)) inProcessRetirements.delete(key);
  }
}

export {
  APPROVAL_RETIRED_FILE,
  APPROVAL_COORD_DIR,
  inProcessRetirements,
  clearApprovalCoordination
};
//# sourceMappingURL=chunk-P2B7L2VY.js.map