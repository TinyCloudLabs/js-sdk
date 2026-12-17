import {
  resolveSpaceUri
} from "./chunk-XES7LNS3.js";

// src/feed/space.ts
async function resolveFeedSpace(primarySpaceId, requested, profileName) {
  if (/^[A-Za-z0-9_-]+$/.test(requested) && primarySpaceId?.startsWith("tinycloud:") && primarySpaceId.endsWith(`:${requested}`)) return primarySpaceId;
  return resolveSpaceUri(requested, profileName);
}

export {
  resolveFeedSpace
};
//# sourceMappingURL=chunk-MP5WNSZA.js.map