import {
  resolveSpaceUri
} from "./chunk-WCTCT5ZR.js";
import {
  ProfileManager,
  resolveProfilePosture
} from "./chunk-IGVE7NF4.js";
import {
  CLIError
} from "./chunk-TI2LCSFB.js";
import {
  ExitCode
} from "./chunk-3RSXBCGK.js";

// src/lib/host.ts
import { CLI_NAME } from "@tinycloud/operations/cli-name";
function profileLocalNodeIdentityStore(profileName) {
  return {
    get: async (url) => {
      const profile = await ProfileManager.getProfile(profileName).catch(
        () => null
      );
      return profile?.pinnedLocalNodeDids?.[url];
    },
    set: async (url, nodeDid) => {
      if (!await ProfileManager.profileExists(profileName)) return;
      await ProfileManager.updateProfile(profileName, (profile) => ({
        ...profile,
        pinnedLocalNodeDids: {
          ...profile.pinnedLocalNodeDids,
          [url]: nodeDid
        }
      }));
    }
  };
}
async function discoverLocalNodeHost(profileName, options) {
  const profile = await ProfileManager.getProfile(profileName).catch(() => null);
  if (profile?.autoDiscoverLocalNode === false) return { host: null, deferred: false };
  if (!profile?.localNodeUrl && !profile?.localLinkName) return { host: null, deferred: false };
  if (options.awaitStoredSession) {
    const { storedSessionVerifiesLocally } = await import("./sdk-REHEFZMG.js");
    if (!await storedSessionVerifiesLocally(profileName)) return { host: null, deferred: true };
  }
  const { discoverLocalTinyCloudNode } = await import("@tinycloud/sdk-core");
  const discovered = await discoverLocalTinyCloudNode({
    localNodeUrl: profile?.localNodeUrl,
    localLinkName: profile?.localLinkName,
    expectedNodeDid: profile?.expectedNodeDid,
    identityStore: profileLocalNodeIdentityStore(profileName)
  });
  return { host: discovered?.url ?? null, deferred: false };
}
async function completeDeferredLocalDiscovery(ctx) {
  const deferred = ctx.localDiscovery;
  if (deferred === void 0) return;
  delete ctx.localDiscovery;
  if (ctx.host !== deferred.deferredFrom) return;
  const discovered = await discoverLocalNodeHost(ctx.profile, { awaitStoredSession: false });
  if (discovered.host !== null) ctx.host = discovered.host;
}
function canonicalizeAddress(address) {
  const trimmed = address.trim();
  return trimmed.startsWith("0x") ? `0x${trimmed.slice(2).toLowerCase()}` : trimmed.toLowerCase();
}
async function resolveLocalAddress(profile, profileName) {
  const session = await ProfileManager.getSession(profileName);
  const sessAddr = session?.address;
  if (typeof sessAddr === "string" && sessAddr.length > 0) {
    return canonicalizeAddress(sessAddr);
  }
  if (profile.address) return canonicalizeAddress(profile.address);
  if (profile.ownerDid) {
    const match = profile.ownerDid.match(/^did:pkh:eip155:\d+:(0x[a-fA-F0-9]{40})$/);
    if (match) return canonicalizeAddress(match[1]);
  }
  return null;
}
function ownerAddressFromSpaceUri(spaceUri) {
  const match = spaceUri.match(/^tinycloud:pkh:eip155:\d+:(0x[a-fA-F0-9]{40}):/);
  return match ? canonicalizeAddress(match[1]) : null;
}
function ownerDidFromSpaceUri(spaceUri) {
  const match = spaceUri.match(/^tinycloud:pkh:eip155:(\d+):(0x[a-fA-F0-9]{40}):/);
  if (!match) return null;
  return `did:pkh:eip155:${match[1]}:${canonicalizeAddress(match[2])}`;
}
async function isRootAuthority(spaceUri, profileName) {
  const profile = await ProfileManager.getProfile(profileName);
  if (resolveProfilePosture(profile) === "delegate-session") return false;
  const ownerAddr = ownerAddressFromSpaceUri(spaceUri);
  if (!ownerAddr) return false;
  const selfAddr = await resolveLocalAddress(profile, profileName);
  return selfAddr !== null && selfAddr === ownerAddr;
}
async function primarySpaceUri(profileName) {
  const session = await ProfileManager.getSession(profileName);
  if (typeof session?.spaceId === "string" && session.spaceId !== "") return session.spaceId;
  const profile = await ProfileManager.getProfile(profileName);
  return typeof profile.spaceId === "string" && profile.spaceId !== "" ? profile.spaceId : void 0;
}
function spaceNameFromUri(spaceUri) {
  return spaceUri.slice(spaceUri.lastIndexOf(":") + 1);
}
async function unhostedSpaceError(error, requestedSpaceUri, profileName) {
  const status = error.meta?.status;
  const isUnhosted = status === 404 && /space not found/i.test(error.message);
  if (!isUnhosted) return null;
  const spaceUri = requestedSpaceUri ?? await primarySpaceUri(profileName);
  if (!spaceUri) return null;
  const spaceName = spaceNameFromUri(spaceUri);
  const owner = await isRootAuthority(spaceUri, profileName);
  const openKeyOwner = owner && resolveProfilePosture(await ProfileManager.getProfile(profileName)) === "owner-openkey";
  const hint = openKeyOwner ? [
    "Host it and approve the request in OpenKey:",
    `  ${CLI_NAME} --profile ${profileName} space host ${spaceName}`,
    "Add --server <url> to host it on a different storage server. Then retry."
  ].join("\n") : owner ? [
    "You are the owner. Host it once:",
    `  ${CLI_NAME} space host ${spaceName}`,
    "Then retry."
  ].join("\n") : [
    "You are a delegate and CANNOT host this space \u2014 only its owner can.",
    "Emit a host request:",
    `  ${CLI_NAME} space host-request ${spaceName} --emit ./host-request.json`,
    `Send it to the owner; they run \`${CLI_NAME} space host\` and confirm. Then retry.`
  ].join("\n");
  const message = owner ? `Space '${spaceName}' (${spaceUri}) is not hosted.` : `Space '${spaceName}' (owner ${ownerDidFromSpaceUri(spaceUri) ?? spaceUri}) is not hosted.`;
  return new CLIError("SPACE_NOT_HOSTED", message, ExitCode.ERROR, { hint });
}
async function resolveHostSpace(name, profileName) {
  const resolved = await resolveSpaceUri(name, profileName);
  if (!resolved) {
    throw new Error(`Could not resolve a space for "${name}".`);
  }
  return resolved;
}

export {
  profileLocalNodeIdentityStore,
  discoverLocalNodeHost,
  completeDeferredLocalDiscovery,
  ownerDidFromSpaceUri,
  isRootAuthority,
  spaceNameFromUri,
  unhostedSpaceError,
  resolveHostSpace
};
//# sourceMappingURL=chunk-Q4IS6MGW.js.map