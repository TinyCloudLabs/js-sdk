import { ed25519 } from "@noble/curves/ed25519";
import { sha256 } from "@noble/hashes/sha256";
import {
  canonicalize,
  ed25519PublicKeyFromDidKey,
  fromBase64Url,
  signCompactUcanAuthorization,
  toBase64Url,
  verifyCompactUcanAuthorization,
  type ShareEnvelopeV2,
  type ShareEnvelopeV3,
} from "@tinycloud/share-envelope";
import { encryptionNodeOrigin } from "./encryption-origin.js";
import { fetchWithoutRedirect } from "./no-redirect.js";
import { artifactBindingView, assertArtifactBinding } from "./artifact-pin.js";
import type { ShareAuthorizationAdapter, ShareAuthorizedContent, ShareAuthorizationResult } from "./authorization.js";
import { SHARE_V2_PROTOCOL } from "./protocol.js";
import { KEY_WRAP_V3_ALG, generateHybridReceiverKey, openReceiverWrapV3, wipeHybridReceiverKey } from "./receiver-key-v3.js";

export interface ShareNodeTrust {
  readonly invitationKid: string;
  readonly invitationPublicKey: Uint8Array;
}

export interface SharePresentationMaterial {
  readonly holderDid: string;
  readonly credential: string;
  readonly credentialDigest?: string;
  readonly holderBinding: Record<string, unknown>;
  readonly proof: Record<string, unknown>;
  readonly sign?: (bytes: Uint8Array) => Promise<Uint8Array>;
  readonly email?: string;
  /** Exact v3 credential claim returned by the verified holder ceremony. */
  readonly claim?: Record<string, unknown>;
  /** Exact v3 presentation returned by the verified holder ceremony. */
  readonly presentation?: Record<string, unknown>;
  /** Exact verified issuer envelope used by accountless v4 admission. */
  readonly credentialEnvelope?: Record<string, unknown>;
  /** Exact credential requirement committed by the signed policy. */
  readonly requirement?: Record<string, unknown>;
}

export interface SharePolicyChallenge {
  readonly challengeId: string;
  readonly nonce: string;
  readonly expiresAt: string;
  readonly enforcerDid?: string;
  readonly action: string;
  readonly requestBodyDigest: string;
  readonly [key: string]: unknown;
}

export interface ShareRecipientClientOptions {
  readonly nodeOrigin: string;
  /** Required only by the retired v2 response-proof adapter. Policy/v3 trusts its signed attested binding. */
  readonly trustedNode?: ShareNodeTrust;
  readonly holderDid: string;
  readonly envelope: ShareEnvelopeV2 | ShareEnvelopeV3;
  readonly fetchFn?: typeof fetch;
  readonly buildPresentation?: (input: { readonly challenge: SharePolicyChallenge; readonly envelope: ShareEnvelopeV2 | ShareEnvelopeV3; readonly policy: Record<string, unknown> }) => Promise<SharePresentationMaterial>;
  readonly sign?: (bytes: Uint8Array) => Promise<Uint8Array>;
  readonly signal?: AbortSignal;
  readonly onStage?: (stage: "policy-admission" | "delegation-import" | "invocation" | "decryption") => void;
  /**
   * A previously admitted and imported policy session (S0), optionally with
   * the descendants that re-delegate it, in order, down to this holder.
   */
  readonly policyAuthorization?: {
    readonly authorization: string;
    readonly cid: string;
    readonly descendants?: readonly SharePolicyDelegationLink[];
  };
}

/** One signed link of a policy delegation chain, as imported into the Node. */
export interface SharePolicyDelegationLink {
  readonly authorization: string;
  readonly cid: string;
}

export interface SharePolicySession {
  readonly sessionId: string;
  readonly expiresAt: string;
  readonly actions: readonly ("read" | "list" | "edit")[];
  readonly resource: { readonly kind: "exact" | "prefix"; readonly path: string };
}

const DOMAIN = SHARE_V2_PROTOCOL.challengeDomain;
const PRESENTATION_DOMAIN = SHARE_V2_PROTOCOL.sessionDomain;
const SESSION_DOMAIN = SHARE_V2_PROTOCOL.sessionDomain;
const INVOCATION_DOMAIN = SHARE_V2_PROTOCOL.invocationDomain;

function object(value: unknown, label: string): Record<string, unknown> {
  if (typeof value !== "object" || value === null || Array.isArray(value)) throw new Error(`${label} is invalid`);
  return value as Record<string, unknown>;
}

function bytes(value: unknown, label: string): Uint8Array {
  if (typeof value !== "string" || !/^[A-Za-z0-9_-]+$/.test(value)) throw new Error(`${label} is invalid`);
  const decoded = fromBase64Url(value);
  if (decoded.length !== 64 || toBase64Url(decoded) !== value) throw new Error(`${label} is invalid`);
  return decoded;
}

function toBase64(bytes: Uint8Array): string {
  return toBase64Url(bytes).replace(/-/g, "+").replace(/_/g, "/").padEnd(Math.ceil(bytes.length / 3) * 4, "=");
}

function fromBase64(value: string, label: string): Uint8Array {
  if (!/^(?:[A-Za-z0-9+/]{4})*(?:[A-Za-z0-9+/]{2}==|[A-Za-z0-9+/]{3}=)?$/.test(value)) {
    throw new Error(`${label} is invalid`);
  }
  try {
    // The shared strict decoder also rejects nonzero trailing pad bits.
    return fromBase64Url(value.replace(/=+$/, "").replace(/\+/g, "-").replace(/\//g, "_"));
  } catch {
    throw new Error(`${label} is invalid`);
  }
}

async function digest(value: unknown): Promise<string> {
  return toBase64Url(new Uint8Array(await crypto.subtle.digest("SHA-256", new TextEncoder().encode(canonicalize(value)))));
}

async function digestText(value: string): Promise<string> {
  return toBase64Url(new Uint8Array(await crypto.subtle.digest("SHA-256", new TextEncoder().encode(value))));
}

async function digestBytes(value: Uint8Array): Promise<string> {
  return toBase64Url(new Uint8Array(await crypto.subtle.digest("SHA-256", value)));
}

function trustedPublicKey(value: ShareNodeTrust): Uint8Array {
  if (!(value.invitationPublicKey instanceof Uint8Array) || value.invitationPublicKey.length !== 32) {
    throw new Error("share node trust key is invalid");
  }
  return value.invitationPublicKey;
}

async function verifyWrapped(value: unknown, key: "challenge" | "session", domain: string, trust: ShareNodeTrust): Promise<Record<string, unknown>> {
  const wrapper = object(value, `${key} response`);
  if (Object.keys(wrapper).length !== 2 || !Object.hasOwn(wrapper, key) || !Object.hasOwn(wrapper, "proof")) throw new Error(`${key} response is invalid`);
  const artifact = object(wrapper[key], `${key} artifact`);
  const proof = object(wrapper.proof, `${key} proof`);
  if (proof.alg !== "EdDSA" || proof.kid !== trust.invitationKid) throw new Error(`${key} proof is invalid`);
  if (!ed25519.verify(bytes(proof.signature, `${key} signature`), new TextEncoder().encode(`${domain}${canonicalize(artifact)}`), trustedPublicKey(trust))) throw new Error(`${key} proof is invalid`);
  return artifact;
}

function nativeAction(action: string): string {
  return action === "list" ? "tinycloud.kv/list" : action === "edit" ? "tinycloud.kv/put" : "tinycloud.kv/get";
}

function uiAction(action: unknown): "read" | "list" | "edit" {
  return action === "tinycloud.kv/list" ? "list" : action === "tinycloud.kv/put" ? "edit" : "read";
}

function selectedAction(envelope: ShareEnvelopeV2): string {
  return envelope.actions.includes("list") ? "tinycloud.kv/list" : envelope.actions.includes("edit") ? "tinycloud.kv/put" : "tinycloud.kv/get";
}

function policyAttenuationForV3(envelope: ShareEnvelopeV3): Readonly<Record<string, Readonly<Record<string, readonly unknown[]>>>> {
  const policy = object(envelope.policy, "v3 policy");
  if (!Array.isArray(policy.capabilityCeiling)) throw new Error("v3 policy capability ceiling is invalid");
  const attenuation: Record<string, Record<string, readonly unknown[]>> = {};
  for (const raw of policy.capabilityCeiling) {
    const capability = object(raw, "v3 policy capability");
    if (typeof capability.resource !== "string" || attenuation[capability.resource] !== undefined) throw new Error("v3 policy capability is invalid");
    if (capability.kind === "encryption") {
      if (capability.action !== "tinycloud.encryption/decrypt") throw new Error("v3 policy capability is invalid");
      attenuation[capability.resource] = { [capability.action]: [{}] };
      continue;
    }
    if (capability.kind !== "kv"
      || (capability.selector !== "exact" && capability.selector !== "prefix")
      || !Array.isArray(capability.actions)
      || capability.actions.length === 0
      || capability.actions.some((action) => typeof action !== "string")) throw new Error("v3 policy capability is invalid");
    attenuation[capability.resource] = Object.fromEntries(capability.actions.map((action) => [action, [{
      type: "xyz.tinycloud.resource/selector",
      kind: capability.selector,
      value: capability.resource,
    }]]));
  }
  return attenuation;
}

const POLICY_SESSION_FACT_KEYS = [
  "profile", "ownerDid", "policyId", "policyDigestHex", "policyCid",
  "policyDelegationCid", "enforcementDelegationCid", "contentSourceDigestHex",
  "capabilityCeilingHashHex", "nativeProjectionHashHex", "enforcerDid",
  "nodeAudience", "recipientDid", "challengeId", "claimDigestHex", "claimJti",
  "vpDigestHex", "credentialEvidenceDigestHex", "decisionContextDigestHex",
  "issuanceAuditDigestHex", "remainingRedelegationDepth",
] as const;
const POLICY_SESSION_V4_AUDIT_FACT_KEYS = ["credentialIdAuditDigestHex", "presentationJtiAuditDigestHex"] as const;
const POLICY_SESSION_DIGEST_FACT_KEYS = [
  "policyDigestHex", "contentSourceDigestHex", "capabilityCeilingHashHex",
  "nativeProjectionHashHex", "claimDigestHex", "vpDigestHex",
  "credentialEvidenceDigestHex", "decisionContextDigestHex", "issuanceAuditDigestHex",
] as const;
const LOWER_SHA256_HEX = /^[0-9a-f]{64}$/;

function verifyV3PolicyAuthorization(input: {
  readonly authorization: string;
  readonly cid: string;
  readonly envelope: ShareEnvelopeV3;
  readonly holderDid: string;
}): ReturnType<typeof verifyCompactUcanAuthorization> {
  const compact = verifyCompactUcanAuthorization(input.authorization, input.cid);
  const fact = compact.payload.fct[0];
  const factKeys = Object.keys(fact);
  const legacyShape = factKeys.length === POLICY_SESSION_FACT_KEYS.length
    && factKeys.every((key) => POLICY_SESSION_FACT_KEYS.includes(key as never))
    && POLICY_SESSION_FACT_KEYS.every((key) => key in fact);
  const v4Shape = factKeys.length === POLICY_SESSION_FACT_KEYS.length + POLICY_SESSION_V4_AUDIT_FACT_KEYS.length
    && factKeys.every((key) => POLICY_SESSION_FACT_KEYS.includes(key as never) || POLICY_SESSION_V4_AUDIT_FACT_KEYS.includes(key as never))
    && POLICY_SESSION_FACT_KEYS.every((key) => key in fact)
    && POLICY_SESSION_V4_AUDIT_FACT_KEYS.every((key) => key in fact);
  const binding = object(input.envelope.attestedEnforcerBinding, "v3 attested enforcer binding");
  const policy = object(input.envelope.policy, "v3 policy");
  const now = Math.floor(Date.now() / 1000);
  if ((!legacyShape && !v4Shape)
    || POLICY_SESSION_DIGEST_FACT_KEYS.some((key) => !LOWER_SHA256_HEX.test(fact[key] as string))
    || v4Shape && (!LOWER_SHA256_HEX.test(fact.credentialIdAuditDigestHex as string) || !LOWER_SHA256_HEX.test(fact.presentationJtiAuditDigestHex as string))
    || compact.payload.aud !== input.holderDid
    || compact.payload.iss.split("#", 1)[0] !== fact.nodeAudience
    || fact.profile !== "policy-session-ucan/v1"
    || fact.ownerDid !== policy.ownerDid
    || fact.policyId !== policy.policyId
    || fact.policyCid !== input.envelope.policyCid
    || fact.contentSourceDigestHex !== input.envelope.contentSourceDigestHex
    || fact.enforcerDid !== binding.enforcerDid
    || fact.nodeAudience !== binding.nodeAudience
    || fact.recipientDid !== input.holderDid
    || fact.policyDelegationCid !== input.envelope.policyRoot.cid
    || fact.enforcementDelegationCid !== input.envelope.enforcementRoot.cid
    || typeof fact.remainingRedelegationDepth !== "number"
    || !Number.isInteger(fact.remainingRedelegationDepth)
    || fact.remainingRedelegationDepth < 0
    || fact.remainingRedelegationDepth > 8
    || compact.payload.prf.length !== 2
    || compact.payload.prf[0] !== input.envelope.policyRoot.cid
    || compact.payload.prf[1] !== input.envelope.enforcementRoot.cid
    || compact.payload.nbf > now
    || compact.payload.exp <= now
    // A session may last as long as the share, never longer (fails closed
    // when the expiry does not parse).
    || !(compact.payload.exp * 1000 <= Date.parse(input.envelope.expiry))
    || canonicalize(compact.payload.att) !== canonicalize(policyAttenuationForV3(input.envelope))) throw new Error("v3 policy delegation signed binding mismatch");
  return compact;
}

/**
 * Follow re-delegations of a verified session down to this holder. Each link
 * must be signed by its parent's audience, prove exactly its parent, sit
 * strictly inside the parent's window, keep the parent's facts with one less
 * redelegation, and pass the parent's capabilities on unchanged. The Node
 * re-checks the whole chain on every request.
 */
function verifyV3PolicyDescendants(
  session: ReturnType<typeof verifyCompactUcanAuthorization>,
  descendants: readonly SharePolicyDelegationLink[],
  holderDid: string,
): ReturnType<typeof verifyCompactUcanAuthorization> {
  let parent = session;
  for (const link of descendants) {
    const child = verifyCompactUcanAuthorization(link.authorization, link.cid);
    const { remainingRedelegationDepth: parentDepth, ...parentFacts } = parent.payload.fct[0];
    const { remainingRedelegationDepth: depth, ...facts } = child.payload.fct[0];
    if (child.payload.iss.split("#", 1)[0] !== parent.payload.aud
      || child.payload.prf.length !== 1
      || child.payload.prf[0] !== parent.cid
      || child.payload.nbf <= parent.payload.nbf
      || child.payload.exp >= parent.payload.exp
      || typeof parentDepth !== "number"
      || parentDepth <= 0
      || depth !== parentDepth - 1
      || canonicalize(facts) !== canonicalize(parentFacts)
      || canonicalize(child.payload.att) !== canonicalize(parent.payload.att)) throw new Error("v3 policy descendant does not extend its parent");
    parent = child;
  }
  const now = Math.floor(Date.now() / 1000);
  if (parent.payload.aud !== holderDid) throw new Error("v3 policy delegation chain does not end at this holder");
  if (parent.payload.nbf > now || parent.payload.exp <= now) throw new Error("v3 policy delegation chain is not currently valid");
  return parent;
}

/** Whole-second RFC 3339, or undefined when the share ends within a minute. */
function requestedSessionExpiry(expiry: string): string | undefined {
  const seconds = Math.floor(Date.parse(expiry) / 1000);
  if (!Number.isFinite(seconds) || seconds <= Math.floor(Date.now() / 1000) + 60) return undefined;
  return new Date(seconds * 1000).toISOString().replace(/\.\d{3}Z$/, "Z");
}

function hex(value: Uint8Array): string {
  return [...value].map((byte) => byte.toString(16).padStart(2, "0")).join("");
}

/**
 * The signed content source commits to the literal owner-KV representation,
 * not an equivalent parsed JSON value. Compare all digest bytes before any
 * envelope parsing or key-unwrapping work.
 */
function matchesInitialCiphertextDigest(bytes: Uint8Array, expected: unknown): boolean {
  if (typeof expected !== "string" || !LOWER_SHA256_HEX.test(expected)) return false;
  const actual = sha256(bytes);
  let mismatch = 0;
  for (let index = 0; index < actual.length; index += 1) {
    mismatch |= actual[index]! ^ Number.parseInt(expected.slice(index * 2, index * 2 + 2), 16);
  }
  return mismatch === 0;
}

function canonicalHashHex(value: string): string {
  return hex(sha256(new TextEncoder().encode(canonicalize(value))));
}

/**
 * The wrapped-key digest a V3 source registers. A path-bound source (`encryptionKeyPath`) registers the digest of the
 * raw wrapped-key bytes; a legacy no-path source registers the canonical hash of the base64 string, as the node accepts
 * for the no-path case. The key is validated as strict base64 either way.
 */
function registeredWrappedKeyDigest(encryptedSymmetricKey: string, pathBound: boolean): string {
  const rawDigest = hex(sha256(fromBase64(encryptedSymmetricKey, "v3 encrypted symmetric key")));
  return pathBound ? rawDigest : canonicalHashHex(encryptedSymmetricKey);
}

async function aesGcmDecrypt(key: Uint8Array, blob: Uint8Array, aad?: Uint8Array): Promise<Uint8Array> {
  if (key.length !== 32 || blob.length < 28) throw new Error("encrypted content is malformed");
  const cryptoKey = await crypto.subtle.importKey("raw", key as unknown as BufferSource, "AES-GCM", false, ["decrypt"]);
  // These owned bytes are valid WebCrypto inputs; its buffer type is narrower.
  return new Uint8Array(await crypto.subtle.decrypt({ name: "AES-GCM", iv: blob.slice(0, 12) as unknown as BufferSource, ...(aad && { additionalData: aad as unknown as BufferSource }) }, cryptoKey, blob.slice(12) as unknown as BufferSource));
}

async function aesGcmEncrypt(key: Uint8Array, plaintext: Uint8Array, aad?: Uint8Array): Promise<Uint8Array> {
  if (key.length !== 32) throw new Error("encrypted content key is malformed");
  const nonce = crypto.getRandomValues(new Uint8Array(12));
  const cryptoKey = await crypto.subtle.importKey("raw", key as unknown as BufferSource, "AES-GCM", false, ["encrypt"]);
  const ciphertext = new Uint8Array(await crypto.subtle.encrypt({ name: "AES-GCM", iv: nonce as unknown as BufferSource, ...(aad && { additionalData: aad as unknown as BufferSource }) }, cryptoKey, plaintext as unknown as BufferSource));
  const output = new Uint8Array(nonce.length + ciphertext.length);
  output.set(nonce);
  output.set(ciphertext, nonce.length);
  return output;
}

interface V3InlineEncryptedEnvelope {
  readonly v: 1 | 2;
  readonly networkId: string;
  readonly keyPath?: string;
  readonly alg: "x25519-aes256gcm/v1" | typeof KEY_WRAP_V3_ALG;
  readonly keyVersion: number;
  readonly encryptedSymmetricKey: string;
  readonly encryptedSymmetricKeyHash: string;
  readonly ciphertext: string;
  readonly aad?: string;
  readonly metadata?: Readonly<Record<string, string>>;
}

function parseV3InlineEncryptedEnvelope(bytes: Uint8Array, expected: ShareEnvelopeV3): V3InlineEncryptedEnvelope {
  let value: unknown;
  try { value = JSON.parse(new TextDecoder("utf-8", { fatal: true }).decode(bytes)); } catch { throw new Error("encrypted content envelope is malformed"); }
  if (value === null || typeof value !== "object" || Array.isArray(value)) throw new Error("encrypted content envelope is malformed");
  const record = value as Record<string, unknown>;
  const allowed = ["v", "networkId", "keyPath", "alg", "keyVersion", "encryptedSymmetricKey", "encryptedSymmetricKeyHash", "ciphertext", "aad", "metadata"];
  const source = expected.contentSource;
  if (Object.keys(record).some((key) => !allowed.includes(key))
    || record.v !== (source.encryptionKeyPath === undefined ? 1 : 2) || record.networkId !== source.encryptionNetwork
    || record.networkId !== expected.encryptionNetwork
    || record.keyPath !== source.encryptionKeyPath
    || record.keyPath !== undefined && (record.keyPath !== `share/${expected.shareId}`)
    || record.alg !== "x25519-aes256gcm/v1" && record.alg !== KEY_WRAP_V3_ALG || record.keyVersion !== source.keyVersion
    || typeof record.encryptedSymmetricKey !== "string" || typeof record.encryptedSymmetricKeyHash !== "string"
    || registeredWrappedKeyDigest(record.encryptedSymmetricKey, source.encryptionKeyPath !== undefined) !== source.encryptedSymmetricKeyDigestHex
    || record.encryptedSymmetricKeyHash !== canonicalHashHex(record.encryptedSymmetricKey)
    || typeof record.ciphertext !== "string"
    || record.aad !== undefined && typeof record.aad !== "string"
    || record.metadata !== undefined && (record.metadata === null || typeof record.metadata !== "object" || Array.isArray(record.metadata) || Object.values(record.metadata).some((entry) => typeof entry !== "string"))) {
    throw new Error("encrypted content envelope binding is invalid");
  }
  return record as unknown as V3InlineEncryptedEnvelope;
}
async function verifyDetachedResponse(response: Response, trust: ShareNodeTrust): Promise<void> {
  let value: unknown;
  try { value = await response.clone().json(); } catch { throw new Error("share read response is invalid"); }
  const record = object(value, "share read response");
  const proof = object(record.proof, "share read detached proof");
  if (proof.alg !== "EdDSA" || proof.kid !== trust.invitationKid) throw new Error("share read detached proof is invalid");
  const unsigned = { ...record };
  delete unsigned.proof;
  if (!ed25519.verify(bytes(proof.signature, "share read signature"), new TextEncoder().encode(`${SHARE_V2_PROTOCOL.readResponseDomain}${canonicalize(unsigned)}`), trustedPublicKey(trust))) throw new Error("share read detached proof is invalid");
}

/** A refusal must retain its HTTP status even when reading its body fails. */
async function recipientHttpError(response: Response, context: string): Promise<Error & { status: number }> {
  const body = (await response.text().catch(() => "")).trim().slice(0, 512);
  return Object.assign(new Error(`${context} (${response.status})${body ? `: ${body}` : ""}`), { status: response.status });
}

async function post(fetchFn: typeof fetch, origin: string, path: string, body: unknown): Promise<unknown> {
  const response = await fetchWithoutRedirect(fetchFn, new URL(path, origin), { method: "POST", headers: { accept: "application/json", "content-type": "application/json" }, body: JSON.stringify(body) });
  if (!response.ok) throw new Error("share authority rejected the request");
  return response.json();
}

export class ShareRecipientClient {
  private readonly fetchFn: typeof fetch;
  private session: SharePolicySession | undefined;
  private signer: ((bytes: Uint8Array) => Promise<Uint8Array>) | undefined;
  private nativeSigner: ((bytes: Uint8Array) => Promise<Uint8Array>) | undefined;
  private holderProof: Record<string, unknown> | undefined;
  private v3Authorization: string | undefined;
  private v3NodeAudience: string | undefined;
  private v3ContentKey: Uint8Array | undefined;
  private v3ContentEnvelope: V3InlineEncryptedEnvelope | undefined;

  constructor(private readonly options: ShareRecipientClientOptions) {
    this.fetchFn = options.fetchFn ?? globalThis.fetch.bind(globalThis);
    this.signer = options.sign;
    if (options.policyAuthorization !== undefined) {
      if (options.envelope.version !== 3) throw new Error("policy delegation fast path requires a v3 envelope");
      const { authorization, cid, descendants = [] } = options.policyAuthorization;
      // S0 names the recipient it was minted for: this holder, or the first
      // delegator when the session was re-delegated.
      const sessionHolder = descendants.length === 0
        ? options.holderDid
        : verifyCompactUcanAuthorization(authorization, cid).payload.aud;
      const compact = verifyV3PolicyAuthorization({ authorization, cid, envelope: options.envelope, holderDid: sessionHolder });
      const leaf = verifyV3PolicyDescendants(compact, descendants, options.holderDid);
      const nodeAudience = compact.payload.fct[0].nodeAudience as string;
      this.v3Authorization = leaf.authorization;
      this.v3NodeAudience = nodeAudience;
      this.nativeSigner = options.sign;
      this.session = {
        sessionId: leaf.cid,
        expiresAt: new Date(leaf.payload.exp * 1000).toISOString(),
        actions: options.envelope.actions,
        resource: options.envelope.resource,
      };
    }
  }

  async beginChallenge(envelope: ShareEnvelopeV2): Promise<SharePolicyChallenge> {
    void envelope;
    throw new Error("v2 Share recipient transport has been removed; use the embedded policy v3 envelope");
  }

  private async establish(envelope: ShareEnvelopeV2): Promise<SharePolicySession> {
    void envelope;
    throw new Error("v2 Share recipient transport has been removed; use the embedded policy v3 envelope");
  }

  async authorize(envelope: ShareEnvelopeV2): Promise<ShareAuthorizedContent> {
    if (this.session === undefined) await this.establish(envelope);
    const response = await this.nativeInvoke({ action: "get", resource: envelope.resource });
    if (!response.ok) throw new Error("share recipient read was rejected");
    const value = object(await response.json(), "share read response");
    const expectedAction = nativeAction("read");
    if (
      value.type !== "TinyCloudShareInvokeResponse" ||
      value.version !== 2 ||
      value.action !== expectedAction ||
      value.resource !== envelope.resource.path ||
      typeof value.content !== "string" ||
      typeof value.bodyDigest !== "string" ||
      !/^[A-Za-z0-9_-]{43}$/.test(value.bodyDigest) ||
      !Object.hasOwn(value, "proof")
    ) throw new Error("share read response is invalid");
    const content = fromBase64Url(value.content);
    if (await digestBytes(content) !== value.bodyDigest) throw new Error("share read response integrity is invalid");
    return { bytes: content, bodyDigest: value.bodyDigest, contentSourceDigest: envelope.contentSourceDigest, binding: { shareId: envelope.shareId, delegationCid: envelope.delegationCid, authorityMaterialHandle: envelope.authorityMaterialHandle, authorityMaterialDigest: envelope.authorityMaterialDigest, resource: { kind: envelope.resource.kind, path: value.resource }, action: value.action }, proof: { response: value, detached: value.proof } };
  }

  async establishPolicySession(): Promise<SharePolicySession> {
    if (this.session !== undefined) return this.session;
    const envelope = this.options.envelope;
    if (envelope.version === 3) return this.establishV3(envelope);
    return this.establish(envelope);
  }

  private async establishV3(envelope: ShareEnvelopeV3): Promise<SharePolicySession> {
    if (this.options.buildPresentation === undefined) throw new Error("share presentation builder is required");
    const attestedEnforcer = object(envelope.attestedEnforcerBinding, "v3 attested enforcer binding");
    if (attestedEnforcer.enforcerDid !== envelope.target.nodeAudience || typeof attestedEnforcer.nodeAudience !== "string") throw new Error("v3 attested enforcer binding mismatch");
    try { ed25519PublicKeyFromDidKey(attestedEnforcer.nodeAudience); } catch { throw new Error("v3 attested Node audience is invalid"); }
    const challengeResponse = await fetchWithoutRedirect(this.fetchFn, new URL("/policy/v3/challenges", this.options.nodeOrigin), {
      method: "POST",
      headers: { accept: "application/json", "content-type": "application/json" },
      body: JSON.stringify({ policyCid: envelope.policyCid, recipientDid: this.options.holderDid, requestedCapabilities: envelope.policy.capabilityCeiling }),
      ...(this.options.signal === undefined ? {} : { signal: this.options.signal }),
    });
    if (!challengeResponse.ok) throw await recipientHttpError(challengeResponse, "v3 policy challenge rejected");
    const challenge = object(await challengeResponse.json(), "v3 policy challenge");
    if (
      typeof challenge.challengeId !== "string" ||
      typeof challenge.nonce !== "string" ||
      challenge.policyCid !== envelope.policyCid ||
      challenge.recipientDid !== this.options.holderDid ||
      challenge.nodeAudience !== attestedEnforcer.nodeAudience ||
      (challenge.enforcerDid !== undefined && challenge.enforcerDid !== attestedEnforcer.enforcerDid) ||
      typeof challenge.expiresAt !== "string" ||
      !Number.isFinite(Date.parse(challenge.expiresAt)) ||
      Date.parse(challenge.expiresAt) <= Date.now()
    ) throw new Error("v3 policy challenge binding mismatch");
    const material = await this.options.buildPresentation({
      challenge: challenge as unknown as SharePolicyChallenge,
      envelope,
      policy: envelope.policy as unknown as Record<string, unknown>,
    });
    if (material.sign === undefined || material.presentation === undefined) throw new Error("v3 ceremony requires a recipient signer and presentation");
    const accountless = material.presentation.schema === "xyz.tinycloud.policy/presentation/v4";
    if (accountless ? material.credentialEnvelope === undefined || material.requirement === undefined : material.claim === undefined) {
      throw new Error(accountless ? "v4 ceremony requires a verified credential and requirement" : "v3 ceremony requires a claim");
    }
    this.options.onStage?.("policy-admission");
    const mintBody = accountless
      ? { policyCid: envelope.policyCid, challengeId: challenge.challengeId, nonce: challenge.nonce, requirement: material.requirement, credential: material.credentialEnvelope, presentation: material.presentation }
      : { policyCid: envelope.policyCid, challengeId: challenge.challengeId, nonce: challenge.nonce, claim: material.claim, presentation: material.presentation };
    const mint = (body: Readonly<Record<string, unknown>>) => fetchWithoutRedirect(this.fetchFn, new URL("/policy/v3/delegations", this.options.nodeOrigin), {
      method: "POST",
      headers: { accept: "application/json", "content-type": "application/json" },
      body: JSON.stringify(body),
      ...(this.options.signal === undefined ? {} : { signal: this.options.signal }),
    });
    // Ask for a session as long as the share. Nodes before 1.17.3 reject the
    // unknown field with 422 before spending the challenge.
    const requestedExpiresAt = requestedSessionExpiry(envelope.expiry);
    let delegationResponse = await mint(requestedExpiresAt === undefined ? mintBody : { ...mintBody, requestedExpiresAt });
    if (requestedExpiresAt !== undefined && delegationResponse.status === 422) delegationResponse = await mint(mintBody);
    if (!delegationResponse.ok) throw await recipientHttpError(delegationResponse, "v3 policy delegation rejected");
    const delegation = object(await delegationResponse.json(), "v3 policy delegation");
    if (delegation.admitted !== true || typeof delegation.sessionCid !== "string" || typeof delegation.authorization !== "string") throw new Error("v3 policy delegation response is not admitted");
    const compact = verifyV3PolicyAuthorization({ authorization: delegation.authorization, cid: delegation.sessionCid, envelope, holderDid: this.options.holderDid });
    const fact = compact.payload.fct[0];
    this.options.onStage?.("delegation-import");
    const imported = await fetchWithoutRedirect(this.fetchFn, new URL("/delegate", this.options.nodeOrigin), { method: "POST", headers: { Authorization: delegation.authorization }, ...(this.options.signal === undefined ? {} : { signal: this.options.signal }) });
    if (!imported.ok) throw await recipientHttpError(imported, "ordinary delegation import rejected");
    this.signer = material.sign;
    this.v3Authorization = delegation.authorization;
    this.v3NodeAudience = fact.nodeAudience as string;
    this.session = { sessionId: delegation.sessionCid, expiresAt: new Date(compact.payload.exp * 1000).toISOString(), actions: envelope.actions, resource: envelope.resource };
    return this.session;
  }

  /**
   * Decrypt unscoped v1 or path-bound v2 content. The wrapped-key digest is compared by source kind: the raw-byte digest
   * when the source has `encryptionKeyPath`, the canonical hash for a no-path source. The envelope's own canonical hash
   * is checked independently either way.
   */
  async decryptV3Content(bytes: Uint8Array): Promise<{ readonly bytes: Uint8Array; readonly mediaType: string }> {
    const envelope = this.options.envelope;
    const signer = this.nativeSigner ?? this.signer;
    if (envelope.version !== 3 || this.session === undefined || this.v3Authorization === undefined || this.v3NodeAudience === undefined || signer === undefined) throw new Error("v3 policy session signer is required");
    // An artifact share must carry a valid pin for its source. The binding makes the pinned file digest equal to
    // `initialCiphertextDigestHex`, which the next line already enforces on the fetched bytes.
    assertArtifactBinding(artifactBindingView(envelope));
    if (!matchesInitialCiphertextDigest(bytes, envelope.contentSource.initialCiphertextDigestHex)) throw new Error("v3 owner KV ciphertext digest mismatch");
    const encrypted = parseV3InlineEncryptedEnvelope(bytes, envelope);
    const ciphertext = fromBase64(encrypted.ciphertext, "v3 encrypted content");
    if (ciphertext.length < 28) throw new Error("encrypted content is malformed");
    const aad = encrypted.aad === undefined ? undefined : fromBase64(encrypted.aad, "v3 encrypted content AAD");
    // A hybrid (X25519 + ML-KEM-768) receiver key: the node answers with a key wrap v3 bound to both halves (TC-2518).
    const receiverKey = generateHybridReceiverKey();
    try {
      const receiverPublicKey = toBase64(receiverKey.x25519PublicKey);
      const receiverPublicKeyHash = canonicalHashHex(receiverPublicKey);
      const receiverKemPublicKey = toBase64(receiverKey.kemPublicKey);
      const body = { type: "tinycloud.encryption.decrypt/v1", targetNode: this.v3NodeAudience, networkId: encrypted.networkId, ...(encrypted.keyPath === undefined ? {} : { keyPath: encrypted.keyPath }), alg: encrypted.alg, keyVersion: encrypted.keyVersion, encryptedSymmetricKey: encrypted.encryptedSymmetricKey, encryptedSymmetricKeyHash: encrypted.encryptedSymmetricKeyHash, receiverPublicKey, receiverPublicKeyHash, receiverKemPublicKey };
      const bodyHash = hex(sha256(new TextEncoder().encode(canonicalize(body))));
      const session = verifyCompactUcanAuthorization(this.v3Authorization, this.session.sessionId);
      const now = Math.floor(Date.now() / 1000);
      const decryptResource = encrypted.keyPath === undefined ? encrypted.networkId : `${encrypted.networkId}/${encrypted.keyPath}`;
      const invocation = await signCompactUcanAuthorization({
        issuerDid: this.options.holderDid,
        audienceDid: this.v3NodeAudience,
        attenuation: { [decryptResource]: { "tinycloud.encryption/decrypt": [{}] } },
        facts: [{ type: body.type, targetNode: body.targetNode, networkId: body.networkId, ...(encrypted.keyPath === undefined ? {} : { keyPath: encrypted.keyPath }), bodyHash, encryptedSymmetricKeyHash: body.encryptedSymmetricKeyHash, receiverPublicKeyHash, alg: body.alg, keyVersion: body.keyVersion }],
        proofs: [session.cid],
        notBefore: now,
        expiresAt: Math.min(now + 60, session.payload.exp),
        nonce: toBase64Url(crypto.getRandomValues(new Uint8Array(16))),
        sign: signer,
      });
      this.options.onStage?.("decryption");
      const response = await fetchWithoutRedirect(this.fetchFn, new URL("/invoke", encryptionNodeOrigin(this.options.nodeOrigin)), { method: "POST", headers: { accept: "application/json", "content-type": "application/json", Authorization: invocation.authorization }, body: JSON.stringify(body), ...(this.options.signal === undefined ? {} : { signal: this.options.signal }) });
      if (!response.ok) throw await recipientHttpError(response, "v3 decrypt invocation rejected");
      const value = object(await response.json(), "v3 decrypt response");
      const allowed = ["type", "targetNode", "networkId", "invocationCid", "encryptedSymmetricKeyHash", "receiverPublicKeyHash", "receiverKemPublicKeyHash", "wrappedKey", "alg", "keyVersion", "requestHash", "nodeId", "nodeSignature"];
      if (Object.keys(value).length !== allowed.length || Object.keys(value).some((key) => !allowed.includes(key))
        || value.type !== "tinycloud.encryption.decrypt-result/v1" || value.targetNode !== body.targetNode || value.nodeId !== body.targetNode
        || value.networkId !== body.networkId || value.invocationCid !== invocation.cid
        || value.encryptedSymmetricKeyHash !== body.encryptedSymmetricKeyHash || value.receiverPublicKeyHash !== receiverPublicKeyHash
        || value.alg !== KEY_WRAP_V3_ALG || value.receiverKemPublicKeyHash !== canonicalHashHex(receiverKemPublicKey) || value.keyVersion !== body.keyVersion
        || value.requestHash !== hex(sha256(new TextEncoder().encode(`${invocation.cid}${bodyHash}`)))
        || typeof value.wrappedKey !== "string" || typeof value.nodeSignature !== "string") throw new Error("v3 decrypt response binding is invalid");
      const unsigned = { ...value };
      delete unsigned.nodeSignature;
      const signature = fromBase64(value.nodeSignature, "v3 decrypt response signature");
      if (signature.length !== 64 || !ed25519.verify(signature, new TextEncoder().encode(canonicalize(unsigned)), ed25519PublicKeyFromDidKey(body.targetNode), { zip215: false })) throw new Error("v3 decrypt response signature is invalid");
      const wrapped = fromBase64(value.wrappedKey, "v3 wrapped content key");
      const symmetricKey = await openReceiverWrapV3(receiverKey, wrapped, { networkId: body.networkId, keyPath: encrypted.keyPath ?? "", keyVersion: body.keyVersion });
      if (symmetricKey.length !== 32) {
        symmetricKey.fill(0);
        throw new Error("v3 content key is malformed");
      }
      let plaintext: Uint8Array;
      try {
        plaintext = await aesGcmDecrypt(symmetricKey, ciphertext, aad);
      } catch (error) {
        symmetricKey.fill(0);
        throw error;
      }
      this.v3ContentKey?.fill(0);
      this.v3ContentKey = symmetricKey;
      this.v3ContentEnvelope = encrypted;
      return { bytes: plaintext, mediaType: encrypted.metadata?.contentType ?? envelope.metadata.mediaType ?? "application/octet-stream" };
    } finally {
      wipeHybridReceiverKey(receiverKey);
    }
  }

  /** Re-encrypt edited v3 content with the admitted content key. */
  async encryptV3Content(bytes: Uint8Array, mediaType: string): Promise<Uint8Array> {
    if (this.options.envelope.version !== 3 || this.v3ContentKey === undefined || this.v3ContentEnvelope === undefined) throw new Error("v3 content must be decrypted before it can be saved");
    const envelope = this.v3ContentEnvelope;
    const aad = envelope.aad === undefined ? undefined : fromBase64(envelope.aad, "v3 encrypted content AAD");
    return new TextEncoder().encode(canonicalize({ ...envelope, ciphertext: toBase64(await aesGcmEncrypt(this.v3ContentKey, bytes, aad)), metadata: { ...(envelope.metadata ?? {}), contentType: mediaType } }));
  }

  async resumeWithProof(envelope: ShareEnvelopeV2, resumeToken: string, proof: unknown): Promise<ShareAuthorizedContent> {
    void envelope;
    void resumeToken;
    void proof;
    throw new Error("v2 Share recipient transport has been removed; use the embedded policy v3 envelope");
  }

  async nativeInvoke(request: { readonly action: string; readonly resource?: Record<string, unknown>; readonly body?: number[]; readonly bodyDigest?: number[]; readonly ifMatch?: string; readonly contentType?: string }): Promise<Response> {
    if (this.session === undefined) throw new Error("share policy session is required");
    const envelope = this.options.envelope;
    if (envelope.version === 3) return this.nativeInvokeV3(request, envelope);
    throw new Error("v2 Share invocation transport has been removed; use the embedded policy v3 envelope");
  }

  private async nativeInvokeV3(request: { readonly action: string; readonly resource?: Record<string, unknown>; readonly body?: number[]; readonly ifMatch?: string; readonly contentType?: string }, envelope: ShareEnvelopeV3): Promise<Response> {
    const signer = this.nativeSigner ?? this.signer;
    if (this.session === undefined || this.v3Authorization === undefined || this.v3NodeAudience === undefined || signer === undefined) throw new Error("v3 policy session signer is required");
    const session = verifyCompactUcanAuthorization(this.v3Authorization, this.session.sessionId);
    if (session.payload.aud !== this.options.holderDid) throw new Error("v3 session recipient mismatch");
    const action = request.action === "list" ? "tinycloud.kv/list" : request.action === "put" ? "tinycloud.kv/put" : request.action === "metadata" ? "tinycloud.kv/metadata" : "tinycloud.kv/get";
    const path = typeof request.resource?.path === "string" ? request.resource.path.replace(/^\//, "").replace(/\/$/, "") : envelope.resource.path;
    const capability = envelope.policy.capabilityCeiling.find((candidate) => candidate.kind === "kv");
    if (capability === undefined || !capability.actions.includes(action as never)) throw new Error("v3 requested capability is not in the signed policy");
    const marker = "/kv/";
    const split = capability.resource.indexOf(marker);
    if (split < 0) throw new Error("v3 KV resource is invalid");
    const root = capability.resource.slice(split + marker.length).replace(/\/$/, "");
    if (path !== root && !(capability.selector === "prefix" && path.startsWith(`${root}/`))) throw new Error("v3 KV request is outside the signed selector");
    const resource = `${capability.resource.slice(0, split + marker.length)}${path}`;
    const now = Math.floor(Date.now() / 1000);
    const invocation = await signCompactUcanAuthorization({ issuerDid: this.options.holderDid, audienceDid: this.v3NodeAudience, attenuation: { [resource]: { [action]: [{ type: "xyz.tinycloud.resource/selector", kind: capability.selector, value: resource }] } }, facts: [{ type: "tinycloud.policy.invocation/v1", policyCid: envelope.policyCid, sessionCid: session.cid }], proofs: [session.cid], notBefore: now, expiresAt: Math.min(now + 60, session.payload.exp), nonce: toBase64Url(crypto.getRandomValues(new Uint8Array(16))), sign: signer });
    const headers = new Headers({ accept: "application/json", Authorization: invocation.authorization });
    let body: BodyInit | undefined;
    if (action === "tinycloud.kv/put") {
      if (request.body === undefined) throw new Error("v3 KV put requires bytes");
      body = Uint8Array.from(request.body) as BodyInit;
      headers.set("content-type", request.contentType ?? "application/octet-stream");
      if (request.ifMatch !== undefined) headers.set("if-match", request.ifMatch);
    }
    this.options.onStage?.("invocation");
    return fetchWithoutRedirect(this.fetchFn, new URL("/invoke", this.options.nodeOrigin), { method: "POST", headers, ...(body === undefined ? {} : { body }), ...(this.options.signal === undefined ? {} : { signal: this.options.signal }) });
  }
}

export function createAddressedAuthorization(input: Omit<ShareRecipientClientOptions, "envelope" | "buildPresentation"> & { readonly buildPresentation?: (input: { readonly challenge: SharePolicyChallenge; readonly envelope: ShareEnvelopeV2; readonly policy: Record<string, unknown> }) => Promise<SharePresentationMaterial> }): ShareAuthorizationAdapter<ShareAuthorizedContent> {
  const { buildPresentation, ...options } = input;
  const client = (envelope: ShareEnvelopeV2): ShareRecipientClient => new ShareRecipientClient({
    ...options,
    envelope,
    ...(buildPresentation === undefined ? {} : { buildPresentation: ({ challenge, envelope: candidate, policy }) => buildPresentation({ challenge, envelope: candidate as ShareEnvelopeV2, policy }) }),
  });
  return {
    async begin({ envelope, method }): Promise<ShareAuthorizationResult<ShareAuthorizedContent>> {
      const current = client(envelope);
      if (input.buildPresentation !== undefined) return { state: "ready", value: await current.authorize(envelope) };
      const challenge = await current.beginChallenge(envelope);
      return { state: "authorization-required", method, resumeToken: challenge.challengeId };
    },
    async resume({ envelope, method, resumeToken, proof }): Promise<ShareAuthorizationResult<ShareAuthorizedContent>> {
      if (proof === undefined) return { state: "authorization-required", method, resumeToken };
      return { state: "ready", value: await client(envelope).resumeWithProof(envelope, resumeToken, proof) };
    },
    async verifyResult({ envelope, value, proof }) {
      try {
        const wrapper = object(proof, "share read proof");
        const response = object(wrapper.response, "share read response proof");
        const envelopeAction = nativeAction("read");
        if (
          response.type !== "TinyCloudShareInvokeResponse" ||
          response.version !== 2 ||
          response.action !== envelopeAction ||
          response.resource !== envelope.resource.path ||
          typeof response.bodyDigest !== "string" ||
          response.bodyDigest !== value.bodyDigest ||
          response.bodyDigest !== await digestBytes(value.bytes)
        ) return false;
        const detached = object(wrapper.detached, "share read detached proof");
        if (input.trustedNode === undefined || detached.alg !== "EdDSA" || detached.kid !== input.trustedNode.invitationKid) return false;
        const unsigned = { ...response };
        delete unsigned.proof;
        return ed25519.verify(bytes(detached.signature, "share read signature"), new TextEncoder().encode(`${SHARE_V2_PROTOCOL.readResponseDomain}${canonicalize(unsigned)}`), trustedPublicKey(input.trustedNode));
      } catch {
        return false;
      }
    },
  };
}
