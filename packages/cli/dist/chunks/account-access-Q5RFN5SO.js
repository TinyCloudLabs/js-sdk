import {
  resolvePermissionSpaces
} from "./chunk-7RQFDTX7.js";
import "./chunk-7GW32CHO.js";
import "./chunk-2FZ6FRP6.js";
import "./chunk-P5WEZCQP.js";
import "./chunk-ZCNPPHH7.js";
import "./chunk-TG5UCNGZ.js";
import "./chunk-GHRMMBVK.js";
import "./chunk-56OH6RE7.js";
import "./chunk-BOP74OOE.js";
import {
  ProfileManager
} from "./chunk-U5T4FU5G.js";
import "./chunk-RZA2BIBK.js";
import "./chunk-RJR6ABIO.js";
import "./chunk-RAMPWZXR.js";
import "./chunk-3U543KD5.js";
import {
  CLIError
} from "./chunk-TI2LCSFB.js";
import {
  ExitCode
} from "./chunk-3RSXBCGK.js";
import "./chunk-W7NC74ZX.js";

// src/lib/account-access.ts
import { ACCOUNT_MANIFEST_PERMISSIONS } from "@tinycloud/sdk-core";
import { CLI_NAME } from "@tinycloud/operations/cli-name";
var PRIMARY_SPACE = "default";
function accountPermissionEntries(need = "registry") {
  if (need === "liveApplications" || need === "liveSpaces") {
    return [{
      service: "tinycloud.kv",
      space: "account",
      path: need === "liveApplications" ? "applications/" : "spaces/",
      actions: ["tinycloud.kv/get", "tinycloud.kv/list"]
    }];
  }
  const entries = ACCOUNT_MANIFEST_PERMISSIONS.map((resource) => ({
    service: resource.service,
    space: resource.space,
    path: resource.path,
    actions: [...resource.actions]
  }));
  if (need === "remove") {
    for (const path of ["applications/", "spaces/"]) {
      entries.push({ service: "tinycloud.kv", space: "account", path, actions: ["tinycloud.kv/del"] });
    }
  }
  if (need === "spaces" || need === "delegations") {
    entries.push({ service: "tinycloud.space", space: PRIMARY_SPACE, path: "", actions: ["tinycloud.space/list"] });
  }
  if (need === "delegations") {
    entries.push(capabilitiesRead(PRIMARY_SPACE));
  }
  return entries;
}
function capabilitiesRead(space) {
  return { service: "tinycloud.capabilities", space, path: "", actions: ["tinycloud.capabilities/read"] };
}
function capSpecs(entries) {
  return entries.map((entry) => {
    const actions = entry.actions.map((action) => action.slice(action.lastIndexOf("/") + 1));
    return `${entry.service}:${entry.space}:${entry.path}:${actions.join(",")}`;
  });
}
function accountCapSpecs(need = "registry") {
  return capSpecs(accountPermissionEntries(need));
}
function shellWord(value) {
  return /^[A-Za-z0-9._@:+-]+$/.test(value) ? value : `'${value.replace(/'/g, `'\\''`)}'`;
}
function accessRequired(profile, entries, what) {
  const grant = `${CLI_NAME} --profile ${shellWord(profile)} auth request --grant ` + capSpecs(entries).map((spec) => `--cap '${spec}'`).join(" ");
  const approvals = new Set(entries.map((entry) => entry.space)).size;
  return new CLIError(
    "ACCOUNT_ACCESS_REQUIRED",
    `This session lacks account permissions this command needs (${what}). This session was not granted them: a plain OpenKey login grants only the \`default\` space, and \`${CLI_NAME} onboard\` grants the \`account\` space kv get and list on applications/ and spaces/, and capabilities read.`,
    ExitCode.PERMISSION_DENIED,
    {
      hint: `Grant account access (${approvals} OpenKey approval${approvals === 1 ? "" : "s"}), then retry: ${grant}
If the browser cannot reach the CLI, re-run with --paste: ${grant} --paste`
    }
  );
}
async function assertAccountAccess(node, profile, need = "registry", cid) {
  if (need === "revoke") {
    if ((await ProfileManager.getProfile(profile)).authMethod === "local") return;
    throw new CLIError(
      "ACCOUNT_REVOKE_UNSUPPORTED",
      "This profile signs through OpenKey, which cannot sign the raw-CID revocation `account delegations revoke` needs.",
      ExitCode.PERMISSION_DENIED,
      { hint: `Revoke it with: ${CLI_NAME} --profile ${shellWord(profile)} delegation revoke ${cid ?? "<cid>"}` }
    );
  }
  const entries = accountPermissionEntries(need);
  const required = await resolvePermissionSpaces(entries, profile);
  if (node.hasRuntimePermissions(required)) return;
  throw accessRequired(profile, entries, describeNeed(need));
}
function describeNeed(need) {
  switch (need) {
    case "liveApplications":
      return "kv get and list on `account` applications/";
    case "liveSpaces":
      return "kv get and list on `account` spaces/";
    case "registry":
      return "kv applications/ and spaces/, sql account, delegation list, capabilities read on `account`";
    case "remove":
      return "the `account` registry set plus kv del on applications/ and spaces/";
    default:
      return "the `account` registry set plus space list and capabilities read on `default`";
  }
}
export {
  accountCapSpecs,
  accountPermissionEntries,
  assertAccountAccess,
  capSpecs
};
//# sourceMappingURL=account-access-Q5RFN5SO.js.map