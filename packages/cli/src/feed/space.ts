import { toChecksumAddress } from "@tinycloud/sdk-core/held-credentials";
import { resolveSpaceUri } from "../lib/space.js";

/** primarySpaceId comes from the authenticated node, never from feed labels or registry metadata. */
export async function resolveFeedSpace(primarySpaceId: string | undefined, requested: string, profileName: string) {
  const space = /^[A-Za-z0-9_-]+$/.test(requested) && primarySpaceId?.startsWith("tinycloud:") &&
    primarySpaceId.endsWith(`:${requested}`) ? primarySpaceId : await resolveSpaceUri(requested, profileName);
  // The node writes a space's owner address in EIP-55 case and compares a watch's space with it exactly.
  return space?.replace(/^(tinycloud:pkh:eip155:\d+:)(0x[0-9a-fA-F]{40})(?=:)/,
    (_match, prefix: string, address: string) => prefix + toChecksumAddress(address));
}
