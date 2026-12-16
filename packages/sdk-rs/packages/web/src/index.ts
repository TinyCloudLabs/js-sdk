import init from "../../../web-sdk-wasm/tinycloud_web_sdk_rs.js";
// @ts-ignore
import wasm from "../../../web-sdk-wasm/tinycloud_web_sdk_rs_bg.wasm";

import * as lib from "../../../web-sdk-wasm/tinycloud_web_sdk_rs.js";

export const initialized: Promise<void> = init({ module_or_path: wasm() }).then(() =>
  lib.initPanicHook()
);

export namespace tcwSession {
  export import TCWSessionManager = lib.TCWSessionManager;
  export import SiweConfig = lib.SiweConfig;
  export import ExtraFields = lib.ExtraFields;
}

export namespace tinycloud {
  export import completeSessionSetup = lib.completeSessionSetup;
  export import validatePersistedSession = lib.validatePersistedSession;
  export import validatePersistedSessionForRenewal = lib.validatePersistedSessionForRenewal;
  export import validateSessionGrant = lib.validateSessionGrant;
  export import validateSessionRoot = lib.validateSessionRoot;
  export import generateHostSIWEMessage = lib.generateHostSIWEMessage;
  export import siweToDelegationHeaders = lib.siweToDelegationHeaders;
  export import invoke = lib.invoke;
  export import invokeAny = lib.invokeAny;
  export import invokeDelegationStatus = lib.invokeDelegationStatus;
  export import computeCid = lib.computeCid;
  export import makeSpaceId = lib.makeSpaceId;
  export import prepareSession = lib.prepareSession;
  export import Session = lib.Session;
  export import SessionConfig = lib.SessionConfig;
  export import HostConfig = lib.HostConfig;
  export import ensureEip55 = lib.ensureEip55;
  // Delegation creation
  export import createDelegation = lib.createDelegation;
  // Recap parsing: extract `{ service, space, path, actions }` entries from a
  // signed SIWE string. Used by the capability-chain delegation flow to decide
  // whether a requested delegation is derivable from the current session
  // without a fresh wallet prompt.
  export import parseRecapFromSiwe = lib.parseRecapFromSiwe;
  export import parseVerifiedRecapFromSiwe = lib.parseVerifiedRecapFromSiwe;
  // Protocol version
  export import protocolVersion = lib.protocolVersion;
}

// Note: CreateDelegationWasmParams and CreateDelegationWasmResult types are available
// from @tinycloud/sdk-core for TypeScript consumers
