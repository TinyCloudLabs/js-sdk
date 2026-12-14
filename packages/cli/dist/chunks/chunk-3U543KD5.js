// src/share/publishing-manifest.ts
var SHARE_PUBLISHING_MANIFEST_REF = "builtin:share-publishing";
var SHARE_PUBLISHING_MANIFEST = {
  app_id: "xyz.tinycloud.share",
  name: "TinyCloud Share publishing",
  space: "default",
  permissions: [
    {
      service: "tinycloud.capabilities",
      path: "",
      skipPrefix: true,
      actions: ["tinycloud.capabilities/read"]
    },
    {
      service: "tinycloud.kv",
      path: "xyz.tinycloud.share/shares/",
      skipPrefix: true,
      actions: ["tinycloud.kv/get", "tinycloud.kv/put"]
    },
    {
      service: "tinycloud.kv",
      path: "shares/",
      skipPrefix: true,
      actions: ["tinycloud.kv/get", "tinycloud.kv/metadata", "tinycloud.kv/put", "tinycloud.kv/list"]
    },
    {
      service: "tinycloud.kv",
      path: "artifacts/",
      skipPrefix: true,
      actions: ["tinycloud.kv/get", "tinycloud.kv/metadata", "tinycloud.kv/put", "tinycloud.kv/list"]
    },
    {
      service: "tinycloud.encryption",
      path: "share/",
      skipPrefix: true,
      actions: ["tinycloud.encryption/decrypt"]
    }
  ]
};
function sharePublishingPermissions() {
  return SHARE_PUBLISHING_MANIFEST.permissions.filter((permission) => permission.service !== "tinycloud.encryption").map((permission) => ({
    service: permission.service,
    space: SHARE_PUBLISHING_MANIFEST.space,
    path: permission.path,
    actions: [...permission.actions]
  }));
}

export {
  SHARE_PUBLISHING_MANIFEST_REF,
  SHARE_PUBLISHING_MANIFEST,
  sharePublishingPermissions
};
//# sourceMappingURL=chunk-3U543KD5.js.map