import {
  isSecretKeyPath
} from "./chunk-URQ3F5QW.js";
import {
  CLIError
} from "./chunk-CGKZ3QXJ.js";
import {
  ExitCode
} from "./chunk-QMWSDNPC.js";

// src/lib/owner-did.ts
import { ensureEip55 } from "@tinycloud/node-sdk-wasm";
function canonicalOwnerDid(did, label = "--owner") {
  const match = /^did:pkh:eip155:([1-9]\d*):(0x[0-9a-fA-F]{40})$/.exec(did);
  if (!match) {
    throw new CLIError("INVALID_ARGUMENT", `${label} "${did}" is not a did:pkh:eip155:CHAIN:ADDRESS identity.`, ExitCode.USAGE_ERROR);
  }
  return `did:pkh:eip155:${match[1]}:${ensureEip55(match[2])}`;
}
function canonicalNetworkUrn(path) {
  const match = /^urn:tinycloud:encryption:(did:pkh:eip155:[1-9]\d*:0x[0-9a-fA-F]{40}):([^:]*)$/.exec(path);
  return match ? `urn:tinycloud:encryption:${canonicalOwnerDid(match[1])}:${match[2]}` : path;
}
function rawEncryptionOwnerMatches(path, ownerDid) {
  const match = /^urn:tinycloud:encryption:(did:pkh:eip155:[1-9]\d*:0x[0-9a-fA-F]{40}):([a-z0-9][a-z0-9-]*)(?:\/(.*))?$/.exec(path);
  if (!match) return false;
  const rest = match[3];
  if (rest !== void 0 && !/^share\/(?:[0-9a-f]{32})?$/.test(rest) && !(match[2] === "default" && isSecretKeyPath(rest))) {
    return false;
  }
  try {
    return canonicalOwnerDid(match[1]) === canonicalOwnerDid(ownerDid);
  } catch {
    return false;
  }
}

// src/lib/caveat-refusal.ts
import { recapCaveatsEqual } from "@tinycloud/sdk-core";
var CAVEATS_UNSUPPORTED_CODE = "CAVEATS_UNSUPPORTED";
var CAVEATS_UNSUPPORTED_MESSAGE = "A requested permission carries a limit (caveats), and OpenKey approval does not apply limits. Nothing was requested. Remove the limit from the permission and retry.";
function hasCaveatLimit(caveats) {
  if (caveats === void 0) return false;
  if (!Array.isArray(caveats)) return true;
  try {
    return !recapCaveatsEqual(caveats, void 0);
  } catch {
    return true;
  }
}
function assertNoCaveatLimits(permissions) {
  if (permissions === void 0) return;
  for (const permission of permissions) {
    if (permission === null || typeof permission !== "object" || !("caveats" in permission)) continue;
    if (hasCaveatLimit(permission.caveats)) {
      throw new CLIError(CAVEATS_UNSUPPORTED_CODE, CAVEATS_UNSUPPORTED_MESSAGE, ExitCode.USAGE_ERROR);
    }
  }
}

export {
  canonicalOwnerDid,
  canonicalNetworkUrn,
  rawEncryptionOwnerMatches,
  assertNoCaveatLimits
};
//# sourceMappingURL=chunk-LR7VEO2H.js.map