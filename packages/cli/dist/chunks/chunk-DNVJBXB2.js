import {
  resolveSpaceUri
} from "./chunk-4IBV72IJ.js";

// src/feed/space.ts
async function resolveFeedSpace(primarySpaceId, requested, profileName) {
  if (/^[A-Za-z0-9_-]+$/.test(requested) && primarySpaceId?.startsWith("tinycloud:") && primarySpaceId.endsWith(`:${requested}`)) return primarySpaceId;
  return resolveSpaceUri(requested, profileName);
}

export {
  resolveFeedSpace
};
//# sourceMappingURL=chunk-DNVJBXB2.js.map