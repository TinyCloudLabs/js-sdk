import {
  resolveSpaceUri
} from "./chunk-O3H2MBEL.js";

// src/feed/space.ts
async function resolveFeedSpace(primarySpaceId, requested, profileName) {
  if (/^[A-Za-z0-9_-]+$/.test(requested) && primarySpaceId?.startsWith("tinycloud:") && primarySpaceId.endsWith(`:${requested}`)) return primarySpaceId;
  return resolveSpaceUri(requested, profileName);
}

export {
  resolveFeedSpace
};
//# sourceMappingURL=chunk-ZLYKHM37.js.map