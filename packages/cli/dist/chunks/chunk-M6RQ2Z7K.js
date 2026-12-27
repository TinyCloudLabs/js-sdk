import {
  resolveSpaceUri
} from "./chunk-JVDL3FQE.js";

// src/feed/space.ts
import { toChecksumAddress } from "@tinycloud/sdk-core/held-credentials";
async function resolveFeedSpace(primarySpaceId, requested, profileName) {
  const space = /^[A-Za-z0-9_-]+$/.test(requested) && primarySpaceId?.startsWith("tinycloud:") && primarySpaceId.endsWith(`:${requested}`) ? primarySpaceId : await resolveSpaceUri(requested, profileName);
  return space?.replace(
    /^(tinycloud:pkh:eip155:\d+:)(0x[0-9a-fA-F]{40})(?=:)/,
    (_match, prefix, address) => prefix + toChecksumAddress(address)
  );
}

export {
  resolveFeedSpace
};
//# sourceMappingURL=chunk-M6RQ2Z7K.js.map