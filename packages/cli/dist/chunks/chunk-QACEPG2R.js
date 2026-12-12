import {
  ProfileManager
} from "./chunk-VE74FHND.js";
import {
  CLIError
} from "./chunk-CGKZ3QXJ.js";
import {
  ExitCode,
  safeClipped
} from "./chunk-QMWSDNPC.js";

// src/lib/space.ts
import { CLI_NAME } from "@tinycloud/operations/cli-name";
function invalidSpaceError(input) {
  return new CLIError(
    "INVALID_SPACE",
    `Invalid space "${safeClipped(input)}". Use a short name ([A-Za-z0-9_-]) or a full tinycloud:... URI.`,
    ExitCode.USAGE_ERROR
  );
}
function canonicalizeAddress(address) {
  const trimmed = address.trim();
  return trimmed.startsWith("0x") ? `0x${trimmed.slice(2).toLowerCase()}` : trimmed.toLowerCase();
}
function normalizePkhIdentifier(identifier) {
  return identifier.replace(
    /(eip155:\d+:)(0x[0-9a-fA-F]{40})(?=[:#]|$)/,
    (_match, prefix, address) => prefix + address.toLowerCase()
  );
}
function parsePkhDid(did) {
  const match = did.match(/^did:pkh:eip155:(\d+):(0x[a-fA-F0-9]{40})$/);
  if (!match) return null;
  return {
    chainId: Number(match[1]),
    address: canonicalizeAddress(match[2])
  };
}
function makePkhSpaceId(address, chainId, name) {
  return `tinycloud:pkh:eip155:${chainId}:${canonicalizeAddress(address)}:${name}`;
}
function parseSpaceUri(input) {
  if (!input.startsWith("tinycloud:")) return null;
  const parts = input.split(":");
  if (parts.length < 3) return null;
  const name = parts.at(-1);
  if (!name) return null;
  return {
    owner: parts.slice(1, -1).join(":"),
    name
  };
}
function buildSpaceUri(owner, name) {
  return `tinycloud:${owner}:${name}`;
}
function resolveAddress(profile, session) {
  const sessAddr = session?.address;
  if (typeof sessAddr === "string" && sessAddr.length > 0) {
    return canonicalizeAddress(sessAddr);
  }
  if (profile.address) return canonicalizeAddress(profile.address);
  if (profile.ownerDid) {
    const pkh = parsePkhDid(profile.ownerDid);
    if (pkh) return pkh.address;
  }
  throw new CLIError(
    "ADDRESS_UNKNOWN",
    `Cannot determine Ethereum address for profile "${profile.name}". Run \`${CLI_NAME} auth login\` to refresh the session.`,
    ExitCode.AUTH_REQUIRED
  );
}
function resolveChainId(profile, session) {
  const sessChain = session?.chainId;
  if (typeof sessChain === "number" && Number.isFinite(sessChain)) return sessChain;
  return profile.chainId;
}
async function resolveSpaceUri(input, profileName, options = {}) {
  const profile = await ProfileManager.getProfile(profileName);
  const useProfileDefault = options.useProfileDefault ?? true;
  const effective = input || (useProfileDefault ? profile.defaultSpace : void 0);
  if (!effective) return void 0;
  if (effective.startsWith("tinycloud:")) {
    const parsed = parseSpaceUri(effective);
    if (!parsed) throw invalidSpaceError(effective);
    return buildSpaceUri(parsed.owner, parsed.name);
  }
  if (!/^[A-Za-z0-9_-]+$/.test(effective)) throw invalidSpaceError(effective);
  const session = await ProfileManager.getSession(profileName);
  const address = resolveAddress(profile, session);
  const chainId = resolveChainId(profile, session);
  return makePkhSpaceId(address, chainId, effective);
}

export {
  invalidSpaceError,
  normalizePkhIdentifier,
  resolveSpaceUri
};
//# sourceMappingURL=chunk-QACEPG2R.js.map