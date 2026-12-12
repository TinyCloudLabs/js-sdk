import {
  createCliReplicationConfig
} from "./chunk-WKRHYXPV.js";
import {
  cliRegistryVerdictCache
} from "./chunk-ZEZ2XNH6.js";
import {
  CLI_DEFAULT_SESSION_EXPIRY_MS,
  recordRegistryFallbackWarning
} from "./chunk-QMWSDNPC.js";

// src/auth/local-key.ts
import { createProfileRegistryCacheStore, createProfileRegistrySequenceStore } from "@tinycloud/operations/state";
import { TCWSessionManager, importKey, initPanicHook } from "@tinycloud/node-sdk-wasm";
import { PrivateKeySigner } from "@tinycloud/node-sdk";
import { ownerFullAccess } from "@tinycloud/sdk-core";
import { randomBytes } from "crypto";
var wasmInitialized = false;
function ensureWasm() {
  if (!wasmInitialized) {
    initPanicHook();
    wasmInitialized = true;
  }
}
function generateKey() {
  ensureWasm();
  const mgr = new TCWSessionManager();
  const keyId = mgr.createSessionKey("cli");
  const jwkStr = mgr.jwk(keyId);
  if (!jwkStr) throw new Error("Failed to generate key");
  const jwk = JSON.parse(jwkStr);
  const did = mgr.getDID(keyId);
  return { jwk, did };
}
function keyToDID(jwk) {
  ensureWasm();
  const mgr = new TCWSessionManager();
  const keyId = importKey(mgr, JSON.stringify(jwk), "imported");
  return mgr.getDID(keyId);
}
function generateEthereumPrivateKey() {
  const keyBytes = randomBytes(32);
  return "0x" + keyBytes.toString("hex");
}
async function deriveAddress(privateKey) {
  const signer = new PrivateKeySigner(privateKey);
  return signer.getAddress();
}
function addressToDID(address, chainId = 1) {
  return `did:pkh:eip155:${chainId}:${address}`;
}
async function generateLocalIdentity(chainId = 1) {
  const privateKey = generateEthereumPrivateKey();
  const address = await deriveAddress(privateKey);
  const did = addressToDID(address, chainId);
  return { privateKey, address, did };
}
async function localKeySignIn(options) {
  const { TinyCloudNode } = await import("@tinycloud/node-sdk");
  const profile = options.profile ?? "default";
  const replication = createCliReplicationConfig(
    profile,
    options.replication,
    { debug: false, quiet: true },
    options.replication !== void 0
  );
  const node = new TinyCloudNode({
    registryCacheStore: createProfileRegistryCacheStore(profile),
    registrySequenceStore: createProfileRegistrySequenceStore(profile),
    registryVerdictCache: cliRegistryVerdictCache,
    onRegistryFallback: recordRegistryFallbackWarning,
    tinycloudRegistryUrl: process.env.TC_REGISTRY_URL || options.tinycloudRegistryUrl,
    privateKey: options.privateKey,
    // The local owner key signs for every action on its own default space.
    ...ownerFullAccess(),
    sessionExpirationMs: CLI_DEFAULT_SESSION_EXPIRY_MS,
    host: options.host,
    autoCreateSpace: true,
    ...options.keyAbilities ? { additionalRawAbilities: options.keyAbilities } : {},
    ...replication ? { replication } : {}
  });
  await node.signIn();
  let networkReady;
  if (options.keyAbilities && !node.freshEncryptionNetworkCreated) {
    networkReady = await node.ensureEncryptionNetwork().then(() => true, () => false);
  } else if (options.keyAbilities) {
    networkReady = true;
  }
  const address = await new PrivateKeySigner(options.privateKey).getAddress();
  const session = node.session;
  if (!session) {
    throw new Error("Local key sign-in did not produce a TinyCloud session");
  }
  return {
    spaceId: session.spaceId,
    address,
    chainId: 1,
    delegationHeader: session.delegationHeader,
    delegationCid: session.delegationCid,
    jwk: session.jwk,
    verificationMethod: session.verificationMethod,
    siwe: session.siwe,
    signature: session.signature,
    ...node.replicaStamp === void 0 ? {} : { replicaStamp: node.replicaStamp },
    ...networkReady === void 0 ? {} : { networkReady }
  };
}

export {
  generateKey,
  keyToDID,
  generateEthereumPrivateKey,
  deriveAddress,
  addressToDID,
  generateLocalIdentity,
  localKeySignIn
};
//# sourceMappingURL=chunk-54LKCAZT.js.map