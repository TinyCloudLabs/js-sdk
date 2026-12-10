"use strict";
var __defProp = Object.defineProperty;
var __getOwnPropDesc = Object.getOwnPropertyDescriptor;
var __getOwnPropNames = Object.getOwnPropertyNames;
var __hasOwnProp = Object.prototype.hasOwnProperty;
var __export = (target, all) => {
  for (var name in all)
    __defProp(target, name, { get: all[name], enumerable: true });
};
var __copyProps = (to, from, except, desc) => {
  if (from && typeof from === "object" || typeof from === "function") {
    for (let key of __getOwnPropNames(from))
      if (!__hasOwnProp.call(to, key) && key !== except)
        __defProp(to, key, { get: () => from[key], enumerable: !(desc = __getOwnPropDesc(from, key)) || desc.enumerable });
  }
  return to;
};
var __toCommonJS = (mod) => __copyProps(__defProp({}, "__esModule", { value: true }), mod);

// src/index.ts
var index_exports = {};
__export(index_exports, {
  NonceStore: () => NonceStore,
  ServerAuthError: () => ServerAuthError,
  SiwePolicyError: () => SiwePolicyError,
  checkSiwePolicy: () => checkSiwePolicy,
  createServerDelegateClient: () => createServerDelegateClient,
  createServerIdentity: () => createServerIdentity,
  createSiweSession: () => createSiweSession,
  deriveDstackPrivateKey: () => deriveDstackPrivateKey,
  isTinyCloudSessionError: () => isTinyCloudSessionError,
  issueSessionToken: () => issueSessionToken,
  parseDelegation: () => parseDelegation,
  parseEncryptedEnvelope: () => parseEncryptedEnvelope,
  parseSecretPayload: () => parseSecretPayload,
  readDelegatedSecret: () => readDelegatedSecret,
  resolveAllowedOrigins: () => resolveAllowedOrigins,
  serverDidForPrivateKey: () => serverDidForPrivateKey,
  verifySessionToken: () => verifySessionToken,
  verifySiweMessage: () => verifySiweMessage,
  withSessionRefresh: () => withSessionRefresh
});
module.exports = __toCommonJS(index_exports);

// src/identity.ts
var import_viem = require("viem");
var import_accounts = require("viem/accounts");
var import_node_sdk = require("@tinycloud/node-sdk");
var import_sdk_core = require("@tinycloud/sdk-core");
var DEFAULT_HOST = "https://node.tinycloud.xyz";
async function deriveDstackPrivateKey(options) {
  const res = await options.client.getKey(options.path, options.purpose);
  if (!(res.key instanceof Uint8Array) || res.key.length === 0) {
    throw new Error("dstack getKey returned no key material");
  }
  return (0, import_viem.keccak256)(res.key);
}
function serverDidForPrivateKey(privateKey) {
  const account = (0, import_accounts.privateKeyToAccount)(privateKey);
  return `did:pkh:eip155:1:${account.address}`;
}
async function createServerIdentity(options) {
  const host = options.host ?? DEFAULT_HOST;
  const node = new import_node_sdk.TinyCloudNode({
    ...options.nodeConfig,
    privateKey: options.privateKey,
    host,
    prefix: options.prefix,
    manifest: options.manifest,
    autoCreateSpace: options.autoCreateSpace ?? false,
    enablePublicSpace: options.enablePublicSpace ?? false,
    includeAccountRegistryPermissions: options.includeAccountRegistryPermissions ?? false
  });
  await node.signIn();
  return {
    node,
    did: node.did,
    host,
    privateKey: options.privateKey
  };
}
var NAME_CHARACTER_PATTERN = /[\p{L}\p{N}\p{M}_]/u;
function stripQuotedNames(message) {
  let parts;
  let literalStart = 0;
  let noDoubleClose = false;
  let noSingleClose = false;
  let blockedUntilDouble = -1;
  let blockedUntilSingle = -1;
  for (let i = 0; i < message.length; i += 1) {
    const quote = message[i];
    const double = quote === '"';
    if (!double && quote !== "'") continue;
    if (double ? noDoubleClose || i < blockedUntilDouble : noSingleClose || i < blockedUntilSingle) continue;
    if (!double && i > 0) {
      const previousCodeUnit = message.charCodeAt(i - 1);
      const previous = previousCodeUnit >= 56320 && previousCodeUnit <= 57343 && i > 1 && message.charCodeAt(i - 2) >= 55296 && message.charCodeAt(i - 2) <= 56319 ? message.slice(i - 2, i) : message[i - 1];
      if (NAME_CHARACTER_PATTERN.test(previous)) continue;
    }
    let end = i + 1;
    let blockedByLineBreak = false;
    while (end < message.length) {
      if (message[end] === "\\") {
        const next = message[end + 1];
        if (next === "\n" || next === "\r" || next === "\u2028" || next === "\u2029") {
          blockedByLineBreak = true;
          break;
        }
        end += 2;
      } else if (message[end] === quote && (double || end + 1 === message.length || !NAME_CHARACTER_PATTERN.test(String.fromCodePoint(message.codePointAt(end + 1))))) {
        break;
      } else {
        end += 1;
      }
    }
    if (blockedByLineBreak) {
      if (double) blockedUntilDouble = end;
      else blockedUntilSingle = end;
      continue;
    }
    if (end >= message.length) {
      if (double) noDoubleClose = true;
      else noSingleClose = true;
      if (noDoubleClose && noSingleClose) break;
      continue;
    }
    (parts ??= []).push(message.slice(literalStart, i), '""');
    i = end;
    literalStart = end + 1;
  }
  if (!parts) return message;
  parts.push(message.slice(literalStart));
  return parts.join("");
}
var DIAGNOSTIC_STATUS_PATTERN = /:\s(\d{3})(?=\s|$)|\bHTTP\s(\d{3})\b|\breturned\s(\d{3})\b|\brejected\s\((\d{3})\)|\((\d{3})\)\.?$/gi;
var SESSION_ERROR_PATTERN = /\b(session\s+expired|invalid\s+session|token\s+expired|expired\s+credentials?|unauthorized|unauthenticated|sign.?in\s*required)\b/i;
function diagnosticStatusOf(message) {
  const unquoted = stripQuotedNames(message);
  for (const match of unquoted.matchAll(DIAGNOSTIC_STATUS_PATTERN)) {
    const status = Number(match.slice(1).find((group) => group !== void 0));
    if (status >= 400 && status <= 599) return status;
  }
  return void 0;
}
function isTinyCloudSessionError(error) {
  const verdict = (0, import_sdk_core.authorizationVerdictOf)(error);
  if (verdict !== void 0) {
    return verdict === "unauthenticated";
  }
  const message = error instanceof Error ? error.message : String(error);
  const status = diagnosticStatusOf(message);
  if (status !== void 0) {
    return status === 401;
  }
  return SESSION_ERROR_PATTERN.test(message);
}
async function withSessionRefresh(node, fn) {
  try {
    return await fn();
  } catch (error) {
    if (isTinyCloudSessionError(error)) {
      await node.signIn();
      return fn();
    }
    throw error;
  }
}

// src/delegated-secrets.ts
var import_node_sdk2 = require("@tinycloud/node-sdk");
var import_sdk_core2 = require("@tinycloud/sdk-core");
function createServerDelegateClient(options) {
  const delegation = parseDelegation(options.delegation);
  let nodePromise;
  async function getNode() {
    if (!nodePromise) {
      if (options.node) {
        nodePromise = Promise.resolve(options.node);
        return options.node;
      }
      const identityOptions = {
        privateKey: options.privateKey,
        host: options.host,
        prefix: options.prefix,
        enablePublicSpace: false,
        includeAccountRegistryPermissions: false,
        nodeConfig: options.nodeConfig
      };
      const created = options.nodeFactory ? options.nodeFactory(identityOptions) : createServerIdentity(identityOptions).then(
        (identity) => identity.node
      );
      nodePromise = created;
      return created;
    }
    return nodePromise;
  }
  return {
    async getSecret(name, secretOptions) {
      const node = await getNode();
      return readDelegatedSecret(node, delegation, name, secretOptions);
    }
  };
}
async function readDelegatedSecret(node, delegation, name, options) {
  const secretKey = (0, import_sdk_core2.resolveSecretPath)(name, options).permissionPaths.vault;
  const access = await node.useDelegation(delegation);
  const result = await access.kv.get(secretKey, { raw: true, prefix: "" });
  if (!result.ok) {
    const message = result.error?.message ?? `failed to read ${secretKey}`;
    throw Object.assign(new Error(`delegated secret ${name} KV get failed: ${message}`), { cause: result.error });
  }
  const envelope = parseEncryptedEnvelope(
    result.data?.data,
    name
  );
  const proofCid = access.restorable?.delegationCid ?? access.delegation.cid;
  if (!proofCid) {
    throw new Error(`delegated secret ${name} has no decrypt proof`);
  }
  const decrypted = await node.encryption.decryptEnvelope(envelope, { proofs: [proofCid] });
  if (!decrypted.ok) {
    throw new Error(`delegated secret ${name} decrypt failed: ${decrypted.error.message}`);
  }
  return parseSecretPayload(decrypted.data, name);
}
function parseDelegation(delegation) {
  return typeof delegation === "string" ? (0, import_node_sdk2.deserializeDelegation)(delegation) : delegation;
}
function parseEncryptedEnvelope(rawEnvelope, name = "secret") {
  const parsed = typeof rawEnvelope === "string" ? JSON.parse(rawEnvelope) : rawEnvelope;
  if (typeof parsed !== "object" || parsed === null || typeof parsed.v !== "number" || typeof parsed.networkId !== "string" || typeof parsed.ciphertext !== "string" || typeof parsed.encryptedSymmetricKey !== "string") {
    throw new Error(`delegated secret ${name} did not contain an encrypted envelope`);
  }
  return parsed;
}
function parseSecretPayload(plaintext, name = "secret") {
  let parsed;
  try {
    parsed = JSON.parse(new TextDecoder().decode(plaintext));
  } catch {
    throw new Error(`delegated secret ${name} did not contain valid JSON`);
  }
  if (typeof parsed.value !== "string") {
    throw new Error(`delegated secret ${name} did not contain a string value`);
  }
  return parsed.value;
}

// src/siwe-session.ts
var import_node_crypto = require("crypto");
var import_viem2 = require("viem");
var DEFAULT_NONCE_TTL_MS = 5 * 60 * 1e3;
var DEFAULT_SESSION_TTL_SECONDS = 24 * 60 * 60;
var ServerAuthError = class extends Error {
};
var NonceStore = class {
  constructor(ttlMs = DEFAULT_NONCE_TTL_MS) {
    this.ttlMs = ttlMs;
  }
  nonces = /* @__PURE__ */ new Map();
  issue(address) {
    this.sweep();
    const normalized = (0, import_viem2.getAddress)(address).toLowerCase();
    const nonce = (0, import_node_crypto.randomBytes)(16).toString("hex");
    this.nonces.set(this.key(normalized, nonce), {
      address: normalized,
      createdAt: Date.now()
    });
    return nonce;
  }
  validate(address, nonce) {
    const normalized = (0, import_viem2.getAddress)(address).toLowerCase();
    const key = this.key(normalized, nonce);
    const entry = this.nonces.get(key);
    if (!entry) return false;
    this.nonces.delete(key);
    return Date.now() - entry.createdAt <= this.ttlMs;
  }
  key(address, nonce) {
    return `${address}:${nonce}`;
  }
  sweep() {
    const now = Date.now();
    for (const [key, entry] of this.nonces) {
      if (now - entry.createdAt > this.ttlMs) this.nonces.delete(key);
    }
  }
};
var SiwePolicyError = class extends ServerAuthError {
  constructor(code, message) {
    super(message);
    this.code = code;
  }
};
var NOT_BEFORE_SKEW_MS = 6e4;
function resolveAllowedOrigins(origins) {
  if (!Array.isArray(origins) || origins.length === 0) {
    throw new TypeError("allowedOrigins is required: list the origins this server signs people in for");
  }
  return origins.map((origin) => {
    let url;
    try {
      url = new URL(origin);
    } catch {
      throw new TypeError(`allowedOrigins entry is not a URL: ${JSON.stringify(origin)}`);
    }
    if (url.protocol !== "https:" && url.protocol !== "http:" || url.origin !== origin || url.host.includes("*")) {
      throw new TypeError(
        `allowedOrigins entry must be a bare http(s) origin like "https://host[:port]": ${JSON.stringify(origin)}`
      );
    }
    return origin;
  });
}
function singleField(lines, name) {
  const found = lines.filter((line) => line.startsWith(`${name}: `));
  if (found.length > 1) throw new SiwePolicyError("siwe_malformed", `SIWE message has more than one ${name}`);
  return found[0]?.slice(name.length + 2);
}
function checkSiwePolicy(message, policy, now = Date.now()) {
  const allowedOrigins = resolveAllowedOrigins(policy.allowedOrigins);
  const lines = message.split("\n");
  const domain = /^(\S+) wants you to sign in with your Ethereum account:$/.exec(lines[0] ?? "")?.[1]?.toLowerCase();
  const origin = domain === void 0 ? void 0 : allowedOrigins.find((candidate) => new URL(candidate).host === domain);
  if (origin === void 0) throw new SiwePolicyError("siwe_domain", "SIWE message is not for this service");
  const uri = singleField(lines, "URI");
  let uriOk = false;
  if (uri !== void 0) {
    try {
      uriOk = new URL(uri).origin === origin;
    } catch {
      uriOk = false;
    }
  }
  if (!uriOk) throw new SiwePolicyError("siwe_uri", "SIWE message is not for this service");
  const expiration = singleField(lines, "Expiration Time");
  if (expiration === void 0) throw new SiwePolicyError("siwe_expired", "SIWE message has no Expiration Time");
  const expiresAt = Date.parse(expiration);
  if (!Number.isFinite(expiresAt)) throw new SiwePolicyError("siwe_malformed", "SIWE Expiration Time is not a date");
  if (now >= expiresAt) throw new SiwePolicyError("siwe_expired", "SIWE message has expired");
  const notBefore = singleField(lines, "Not Before");
  if (notBefore !== void 0) {
    const notBeforeAt = Date.parse(notBefore);
    if (!Number.isFinite(notBeforeAt)) throw new SiwePolicyError("siwe_malformed", "SIWE Not Before is not a date");
    if (now + NOT_BEFORE_SKEW_MS < notBeforeAt) {
      throw new SiwePolicyError("siwe_not_yet_valid", "SIWE message is not valid yet");
    }
  }
}
async function verifySiweMessage(message, signature) {
  const lines = message.split("\n");
  let claimed;
  try {
    claimed = (0, import_viem2.getAddress)((lines[1] ?? "").trim());
  } catch {
    throw new ServerAuthError("SIWE message is missing a valid address on line 2");
  }
  const nonce = singleField(lines, "Nonce")?.trim();
  if (!nonce) {
    throw new ServerAuthError("SIWE message is missing a Nonce line");
  }
  let recovered;
  try {
    recovered = await (0, import_viem2.recoverMessageAddress)({ message, signature });
  } catch (error) {
    throw new ServerAuthError(
      `SIWE signature recovery failed: ${error instanceof Error ? error.message : String(error)}`
    );
  }
  if ((0, import_viem2.getAddress)(recovered) !== claimed) {
    throw new ServerAuthError(
      `SIWE signature does not match message address (recovered ${recovered}, expected ${claimed})`
    );
  }
  return { address: claimed, nonce };
}
function issueSessionToken(address, secret, ttlSeconds = DEFAULT_SESSION_TTL_SECONDS) {
  const normalized = (0, import_viem2.getAddress)(address);
  const now = Math.floor(Date.now() / 1e3);
  const claims = {
    sub: normalized,
    address: normalized,
    iat: now,
    exp: now + ttlSeconds
  };
  return {
    token: signJwt({ alg: "HS256", typ: "JWT" }, claims, secret),
    expiresIn: ttlSeconds
  };
}
function verifySessionToken(token, secret) {
  const claims = verifyJwt(token, secret);
  if (typeof claims.sub !== "string" || claims.sub === "") {
    throw new ServerAuthError("session token missing 'sub' claim");
  }
  return { address: claims.sub };
}
function createSiweSession(options) {
  const nonceStore = options.nonceStore ?? new NonceStore();
  const sessionTtlSeconds = options.sessionTtlSeconds ?? DEFAULT_SESSION_TTL_SECONDS;
  const policy = { allowedOrigins: resolveAllowedOrigins(options.allowedOrigins) };
  return {
    issueNonce(address) {
      return nonceStore.issue(address);
    },
    async verify(message, signature) {
      checkSiwePolicy(message, policy);
      const verified = await verifySiweMessage(message, signature);
      if (!nonceStore.validate(verified.address, verified.nonce)) {
        throw new ServerAuthError("nonce is invalid, expired, or already used");
      }
      return issueSessionToken(verified.address, options.jwtSecret, sessionTtlSeconds);
    },
    verifyToken(token) {
      return verifySessionToken(token, options.jwtSecret);
    }
  };
}
function signJwt(header, payload, secret) {
  const encodedHeader = base64UrlEncode(JSON.stringify(header));
  const encodedPayload = base64UrlEncode(JSON.stringify(payload));
  const signingInput = `${encodedHeader}.${encodedPayload}`;
  const signature = (0, import_node_crypto.createHmac)("sha256", secret).update(signingInput).digest();
  return `${signingInput}.${base64UrlEncode(signature)}`;
}
function verifyJwt(token, secret) {
  const parts = token.split(".");
  if (parts.length !== 3 || !parts[0] || !parts[1] || !parts[2]) {
    throw new ServerAuthError("session token is not a valid JWT");
  }
  const signingInput = `${parts[0]}.${parts[1]}`;
  const expected = (0, import_node_crypto.createHmac)("sha256", secret).update(signingInput).digest();
  const actual = base64UrlDecode(parts[2]);
  if (actual.length !== expected.length || !(0, import_node_crypto.timingSafeEqual)(actual, expected)) {
    throw new ServerAuthError("session token signature verification failed");
  }
  const claims = JSON.parse(base64UrlDecode(parts[1]).toString("utf8"));
  if (typeof claims.exp !== "number" || claims.exp <= Math.floor(Date.now() / 1e3)) {
    throw new ServerAuthError("session token expired");
  }
  return claims;
}
function base64UrlEncode(value) {
  const buffer = typeof value === "string" ? Buffer.from(value, "utf8") : value;
  return buffer.toString("base64url");
}
function base64UrlDecode(value) {
  return Buffer.from(value, "base64url");
}
// Annotate the CommonJS export names for ESM import in node:
0 && (module.exports = {
  NonceStore,
  ServerAuthError,
  SiwePolicyError,
  checkSiwePolicy,
  createServerDelegateClient,
  createServerIdentity,
  createSiweSession,
  deriveDstackPrivateKey,
  isTinyCloudSessionError,
  issueSessionToken,
  parseDelegation,
  parseEncryptedEnvelope,
  parseSecretPayload,
  readDelegatedSecret,
  resolveAllowedOrigins,
  serverDidForPrivateKey,
  verifySessionToken,
  verifySiweMessage,
  withSessionRefresh
});
//# sourceMappingURL=index.cjs.map