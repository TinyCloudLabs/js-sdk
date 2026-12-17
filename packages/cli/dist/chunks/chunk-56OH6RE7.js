// src/lib/permission-format.ts
import { readAdditionalDelegations } from "@tinycloud/operations/state";
var ENCRYPTION_PERMISSION_SERVICE = "tinycloud.encryption";
var ENCRYPTION_MANIFEST_SPACE = "encryption";
async function loadAdditionalDelegations(profile) {
  return readAdditionalDelegations(profile);
}
function permissionsFromDelegation(delegation) {
  if (delegation.resources?.length) {
    return delegation.resources.map((resource) => ({
      service: resource.service.startsWith("tinycloud.") ? resource.service : `tinycloud.${resource.service}`,
      space: resource.space,
      path: resource.path,
      actions: [...resource.actions],
      ...resource.caveats?.length ? { caveats: resource.caveats.map((caveat) => structuredClone(caveat)) } : {}
    }));
  }
  return [{
    service: serviceFromActions(delegation.actions),
    space: delegation.spaceId,
    path: delegation.path,
    actions: [...delegation.actions]
  }];
}
function compactPermission(permission) {
  const service = permission.service;
  const isRawEncryption = (permission.service === ENCRYPTION_PERMISSION_SERVICE || permission.service === "encryption") && typeof permission.path === "string" && permission.path.startsWith("urn:tinycloud:encryption:");
  const fullSpace = permission.space ?? (isRawEncryption ? ENCRYPTION_MANIFEST_SPACE : "");
  const space = fullSpace.startsWith("tinycloud:") ? fullSpace.slice(fullSpace.lastIndexOf(":") + 1) : fullSpace;
  const actions = permission.actions.map((action) => action.startsWith(`${service}/`) ? action.slice(service.length + 1) : action).join(",");
  return `${service}:${space}:${permission.path}:${actions}`;
}
function serviceFromActions(actions) {
  const first = actions[0] ?? "tinycloud.unknown/read";
  return first.includes("/") ? first.slice(0, first.indexOf("/")) : "tinycloud.unknown";
}

export {
  loadAdditionalDelegations,
  permissionsFromDelegation,
  compactPermission
};
//# sourceMappingURL=chunk-56OH6RE7.js.map