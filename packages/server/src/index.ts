export {
  createServerIdentity,
  deriveDstackPrivateKey,
  isTinyCloudSessionError,
  serverDidForPrivateKey,
  withSessionRefresh,
  type CreateServerIdentityOptions,
  type DeriveDstackPrivateKeyOptions,
  type DstackKeyClient,
  type ServerIdentity,
} from "./identity.js";

export {
  createServerDelegateClient,
  parseDelegation,
  parseEncryptedEnvelope,
  parseSecretPayload,
  readDelegatedSecret,
  type CreateServerDelegateClientOptions,
  type DelegationInput,
  type ServerDelegateClient,
} from "./delegated-secrets.js";

export {
  NonceStore,
  ServerAuthError,
  SiwePolicyError,
  checkSiwePolicy,
  createSiweSession,
  issueSessionToken,
  resolveAllowedOrigins,
  verifySessionToken,
  verifySiweMessage,
  type CreateSiweSessionOptions,
  type SessionClaims,
  type SessionToken,
  type SiwePolicy,
  type SiweRejection,
  type VerifiedSiwe,
} from "./siwe-session.js";
