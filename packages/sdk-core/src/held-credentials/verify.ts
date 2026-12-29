import { recoverEip191Address, verifyEd25519Strict } from "./crypto";
import { parsePkhDid, pkhPrincipalsEqual, type Ed25519PublicJwk } from "./did";
import { asciiBytes, decodeBase64Url, decodeUtf8, hexToBytes, isAscii, isObject, parseStrictJson, type Json } from "./encoding";
import { refuse } from "./errors";
import { HELD_LIMITS, checkHeldCredential, sdHash, toVerifiedCredential, type AcceptedIssuer, type AcceptedProfile, type VerifiedHeldCredential } from "./credential";
import { ISSUER_SET_FORMAT, IssuerSet, parseIssuerSet } from "./issuer-set";
import { ComputeError } from "@tinycloud/sdk-services/compute";
import { receiveEmailDomainCall, type EmailDomainApproval, type EmailDomainCaller } from "./email-domain";
import { publishedComputeEmailIssuers } from "./email-domain-issuers";
import type { AccountKeyPinStore } from "./key-pin-store";
import { isValidSessionAccount, type NonceStore } from "./nonce-store";
import { DEFAULT_ROWS, EMAIL_KEY_HELD_ROW, type ProfileRow } from "./rows";
import { PRESENTATION_STATEMENT, SD_HASH_RESOURCE_PREFIX, assertValidAudience, parseRfc3339, parseStrictSiwe } from "./siwe";

export { HELD_LIMITS, type AcceptedIssuer, type AcceptedProfile, type VerifiedHeldCredential } from "./credential";

export const KB_JWT_TYP = "kb+jwt";
export const KB_JWT_MAX_AGE_SECONDS = 300;
export const KB_JWT_MAX_FUTURE_SKEW_SECONDS = 60;
export const KB_JWT_MAX_PRESENTATION_CHARS = HELD_LIMITS.sdJwtChars;
const NONCE_FORMAT = /^[0-9A-Za-z]{22,}$/;
const SD_HASH_FORMAT = /^[A-Za-z0-9_-]{43}$/;

export interface HeldPresentation {
  sdJwt: string;
  siwe: { message: string; signature: string };
}

export interface VerifyHeldPresentationOptions {
  /** Explicit clock. The verifier never reads one. */
  now: Date;
  issuerSet: IssuerSet;
  /** From the owner-signed policy or the caller's allow-list. Empty is refused. */
  acceptedIssuers: readonly AcceptedIssuer[];
  /** Empty is refused. */
  acceptedProfiles: readonly AcceptedProfile[];
  /** docs/principles.md principle 2. Issuer methods the caller enables, e.g. ["web"]. */
  didMethods: { issuer: readonly string[] };
  /** This verifier's own EIP-4361 domain (an authority). One distinct audience per verifier. */
  audience: string;
  nonceStore: NonceStore;
  /**
   * The authenticated caller's account (`did:pkh:eip155:...`). Nonces are minted bound to it, and
   * `subject` must be principal-equal to it. A presentation is not authentication (spec §4).
   */
  callerAccount: string;
  /** Defaults to the email row. */
  rows?: readonly ProfileRow[];
}

/**
 * Verifies a held-credential presentation (spec §4.4). Fail closed: the first failed check throws a
 * HeldCredentialError. The caller-bound nonce is spent first, on any outcome. No payload claim is read before the issuer signature has verified.
 */
export async function verifyHeldPresentation(presentation: unknown, options: VerifyHeldPresentationOptions): Promise<VerifiedHeldCredential> {
  // 1. shape and inputs (nothing is looked up yet)
  const { now, issuerSet, acceptedIssuers, acceptedProfiles, didMethods, audience, nonceStore, callerAccount } = options;
  const rows = options.rows ?? DEFAULT_ROWS;
  if (!(now instanceof Date) || Number.isNaN(now.getTime())) refuse("bad-config", "now must be a valid Date");
  if (!IssuerSet.is(issuerSet)) refuse("bad-config", "issuerSet must come from parseIssuerSet");
  if (!nonceStore || !didMethods || !Array.isArray(didMethods.issuer)) refuse("bad-config", "issuerSet, nonceStore and didMethods are required");
  if (!Array.isArray(acceptedIssuers) || acceptedIssuers.length === 0) refuse("bad-config", "acceptedIssuers must not be empty");
  if (!Array.isArray(acceptedProfiles) || acceptedProfiles.length === 0) refuse("bad-config", "acceptedProfiles must not be empty");
  assertValidAudience(audience);
  if (parsePkhDid(callerAccount) === null) refuse("bad-config", "callerAccount must be a did:pkh:eip155 account");
  if (!isObject(presentation) || Object.keys(presentation).sort().join() !== "sdJwt,siwe") refuse("bad-presentation", "unexpected shape");
  const { sdJwt, siwe } = presentation as { sdJwt: unknown; siwe: unknown };
  if (typeof sdJwt !== "string" || !isAscii(sdJwt)) refuse("bad-presentation", "sdJwt must be an ASCII string");
  if (!isObject(siwe) || Object.keys(siwe).sort().join() !== "message,signature" || typeof siwe.message !== "string" || typeof siwe.signature !== "string") refuse("bad-presentation", "siwe shape");
  const sdJwtText = sdJwt as string;
  const siweMessage = siwe.message as string;
  const siweSignature = siwe.signature as string;
  // bounded before anything is split, decoded or parsed (a refusal here spends no nonce)
  if (sdJwtText.length > HELD_LIMITS.sdJwtChars) refuse("bad-presentation", "sdJwt is too long");
  if (siweMessage.length > HELD_LIMITS.siweMessageChars) refuse("bad-presentation", "siwe message is too long");
  if (siweSignature.length > HELD_LIMITS.siweSignatureChars) refuse("bad-presentation", "siwe signature is too long");

  // 2. SIWE fields and the nonce. The nonce is consumed first, on any outcome, by one atomic
  // compare-and-delete that includes the authenticated caller's account; each presentation uses its
  // nonce once.
  const message = parseStrictSiwe(siweMessage);
  if (message.domain !== audience) refuse("bad-siwe", "domain is not this verifier's audience");
  if (!/^[0-9A-Za-z]{22,}$/.test(message.nonce)) refuse("bad-nonce", "nonce must be at least 22 base62 characters (or 32 hex)");
  const consumed = await nonceStore.consume(audience, message.nonce, callerAccount);
  if (!consumed.existed) refuse("nonce-replayed", "nonce is unknown, already used, or bound to another account");

  // 3. the signed credential (spec §4.4 steps 2 to 9), shared with verifyHeldEmailCredential
  const checked = checkHeldCredential(sdJwtText, { now, issuerSet, acceptedIssuers, acceptedProfiles, didMethods, rows });
  if (checked.holderKind !== "account-pkh" || !checked.subjectPkh) {
    refuse("profile-mismatch", "SIWE presentations require an account-pkh profile");
  }
  const subject = checked.subject;
  const subjectPkh = checked.subjectPkh;

  // 4. SIWE fields against the credential
  const nowMs = now.getTime();
  let origin: string | undefined;
  try { const url = new URL(message.uri); origin = url.protocol === "https:" && !url.username && !url.password ? url.origin : undefined; } catch { origin = undefined; }
  if (origin !== `https://${audience}`) refuse("bad-siwe", "uri must be an https origin matching the audience");
  if (message.version !== "1") refuse("bad-siwe", "version must be 1");
  if (message.statement !== PRESENTATION_STATEMENT) refuse("bad-siwe", "unexpected statement");
  if (message.chainId !== subjectPkh.chainId) refuse("bad-siwe", "chain id must equal the credential subject's");
  if (!pkhPrincipalsEqual(`did:pkh:eip155:${message.chainId}:${message.address}`, subject)) refuse("bad-siwe", "address is not the credential subject");
  if (message.resources.length !== 1 || message.resources.some((r) => r.toLowerCase().startsWith("urn:recap:")) || message.resources[0] !== `${SD_HASH_RESOURCE_PREFIX}${sdHash(sdJwtText)}`) refuse("bad-siwe", "resources must be exactly the sd_hash of this presentation");
  if (message.expirationTime !== undefined && nowMs >= (parseRfc3339(message.expirationTime) as number)) refuse("bad-siwe", "SIWE has expired");
  if (message.notBefore !== undefined && nowMs < (parseRfc3339(message.notBefore) as number)) refuse("bad-siwe", "SIWE is not yet valid");
  const signatureBytes = hexToBytes(siweSignature.startsWith("0x") ? siweSignature.slice(2) : "zz", "bad-siwe-signature");
  const recovered = recoverEip191Address(siweMessage, signatureBytes);
  if (recovered === null || recovered !== subjectPkh.address) refuse("bad-siwe-signature", "signature does not recover the credential subject");

  // 5. the credential's subject must be the authenticated caller (a presentation is not authentication)
  if (!pkhPrincipalsEqual(callerAccount, subject)) refuse("nonce-account-mismatch", "subject is not the authenticated caller");

  return toVerifiedCredential(checked);
}

/** Validates an RFC 9901 `kb+jwt` verifier audience: canonical `https://host[:port]` origin without userinfo, path, query, fragment, or default `:443`. */
export function assertValidKbAudience(audience: string): void {
  if (typeof audience !== "string" || !audience.startsWith("https://")) {
    refuse("bad-config", "audience must be a canonical https:// origin");
  }
  let url: URL;
  try {
    url = new URL(audience);
  } catch {
    refuse("bad-config", "audience must be a canonical https:// origin");
  }
  if (
    url.protocol !== "https:" ||
    url.username !== "" ||
    url.password !== "" ||
    url.pathname !== "/" ||
    url.search !== "" ||
    url.hash !== "" ||
    url.origin !== audience
  ) {
    refuse("bad-config", "audience must be a canonical https:// origin");
  }
  assertValidAudience(audience.slice("https://".length));
}

export interface VerifyHeldKeyPresentationOptions {
  /** Explicit clock. The verifier never reads one. */
  now: Date;
  issuerSet: IssuerSet;
  /** From the caller's allow-list. Empty is refused. */
  acceptedIssuers: readonly AcceptedIssuer[];
  /** Empty is refused. */
  acceptedProfiles: readonly AcceptedProfile[];
  /** docs/principles.md principle 2. Issuer methods the caller enables, e.g. ["web"]. */
  didMethods: { issuer: readonly string[] };
  /** Verifier canonical https:// origin. */
  audience: string;
  /** Atomic single-use nonce store bound to `sessionId`. */
  nonceStore: NonceStore;
  /** Authenticated ephemeral login session identifier used to bind and consume the single-use challenge nonce. */
  sessionId: string;
  /** Durable verifier account identifier pinned 1:1 to the holder `did:key`. */
  accountId: string;
  /** Atomic 1:1 store pinning each `did:key` to `accountId` on first use. */
  keyPinStore: AccountKeyPinStore;
  /** Defaults to shipped rows. */
  rows?: readonly ProfileRow[];
}

export interface VerifiedHeldKeyCredential {
  issuer: string;
  subject: string;
  holderJwk: Ed25519PublicJwk;
  sessionId: string;
  accountId: string;
  pinStatus: "pinned" | "matched";
  expiresAt: Date;
  credentialId: string;
  profile: string;
  profileVersion: number;
  vct: string;
  claims: Record<string, Json>;
}

/**
 * Verifies an RFC 9901 SD-JWT + `kb+jwt` presentation (`key-did` profile rows such as
 * `tinycloud.email-key-held/v1`). Binds the single-use nonce to `sessionId` and pins the
 * `did:key` to `accountId` on first use.
 */
export async function verifyHeldKeyPresentation(
  presentation: unknown,
  options: VerifyHeldKeyPresentationOptions,
): Promise<VerifiedHeldKeyCredential> {
  // 1. shape and config
  const { now, issuerSet, acceptedIssuers, acceptedProfiles, didMethods, audience, nonceStore, sessionId, accountId, keyPinStore } = options;
  const rows = options.rows ?? DEFAULT_ROWS;
  if (!(now instanceof Date) || Number.isNaN(now.getTime())) refuse("bad-config", "now must be a valid Date");
  if (!IssuerSet.is(issuerSet)) refuse("bad-config", "issuerSet must come from parseIssuerSet");
  if (!nonceStore || typeof nonceStore.consume !== "function") refuse("bad-config", "nonceStore is required");
  if (!keyPinStore || typeof keyPinStore.pinOrVerify !== "function") refuse("bad-config", "keyPinStore is required");
  if (!didMethods || !Array.isArray(didMethods.issuer)) refuse("bad-config", "didMethods is required");
  if (!Array.isArray(acceptedIssuers) || acceptedIssuers.length === 0) refuse("bad-config", "acceptedIssuers must not be empty");
  if (!Array.isArray(acceptedProfiles) || acceptedProfiles.length === 0) refuse("bad-config", "acceptedProfiles must not be empty");
  assertValidKbAudience(audience);
  if (!isValidSessionAccount(sessionId)) refuse("bad-config", "sessionId must be a non-empty printable ASCII identifier");
  if (!isValidSessionAccount(accountId)) refuse("bad-config", "accountId must be a non-empty printable ASCII identifier");

  const kb = readKeyBinding(presentation, audience, now);
  const consumed = await nonceStore.consume(audience, kb.nonce, sessionId);
  if (!consumed.existed) refuse("nonce-replayed", "nonce is unknown, already used, or bound to another session");
  const checked = verifyBoundKeyCredential(kb, { now, issuerSet, acceptedIssuers, acceptedProfiles, didMethods, rows });

  // Pin only after all cryptographic checks. This login verifier always requires the durable pin.
  const pin = await keyPinStore.pinOrVerify(audience, accountId, checked.subjectKey.did);
  if (pin?.status === "conflict") {
    refuse("key-pin-mismatch", `key binding conflict (${pin.reason})`);
  }
  if (pin?.status !== "pinned" && pin?.status !== "matched") {
    refuse("bad-config", "keyPinStore returned an invalid pin outcome");
  }
  return {
    issuer: checked.issuer,
    subject: checked.subjectKey.did,
    holderJwk: checked.subjectKey.jwk,
    sessionId,
    accountId,
    pinStatus: pin.status,
    expiresAt: checked.expiresAt,
    credentialId: checked.credentialId,
    profile: checked.profile,
    profileVersion: checked.profileVersion,
    vct: checked.vct,
    claims: checked.claims,
  };
}

interface KeyBinding {
  presentation: string;
  nonce: string;
  sdHash: string;
  signingInput: string;
  signature: string;
}

function readKeyBinding(presentation: unknown, audience: string, now: Date): KeyBinding {
  if (typeof presentation !== "string" || !isAscii(presentation)) refuse("bad-presentation", "presentation must be an ASCII SD-JWT+KB string");
  if (presentation.length > KB_JWT_MAX_PRESENTATION_CHARS) refuse("bad-presentation", "presentation is too long");

  const parts = presentation.split("~");
  if (parts.length < 2) refuse("bad-presentation", "presentation must carry disclosures separator and key-binding JWT");
  const kbJwt = parts[parts.length - 1]!;
  if (kbJwt === "") refuse("bad-kb-jwt", "key-binding JWT is required");
  if (kbJwt.length > HELD_LIMITS.kbJwtChars) refuse("bad-kb-jwt", "key-binding JWT is too long");

  const kbSegments = kbJwt.split(".");
  if (kbSegments.length !== 3 || kbSegments.some((s) => s === "")) refuse("bad-kb-jwt", "kb+jwt must have three segments");
  const [kbHeaderB64, kbPayloadB64, kbSigB64] = kbSegments as [string, string, string];
  if (
    kbHeaderB64.length > HELD_LIMITS.headerSegmentChars ||
    kbPayloadB64.length > HELD_LIMITS.payloadSegmentChars ||
    kbSigB64.length > HELD_LIMITS.signatureSegmentChars
  ) {
    refuse("bad-kb-jwt", "kb+jwt segment is too long");
  }

  // Parse and check the challenge before either caller proceeds to the signed credential.
  const kbHeader = parseStrictJson(decodeUtf8(decodeBase64Url(kbHeaderB64, "bad-kb-jwt"), "bad-kb-jwt"), "bad-kb-jwt");
  if (!isObject(kbHeader) || Object.keys(kbHeader).sort().join() !== "alg,typ") {
    refuse("bad-kb-jwt", "kb+jwt header must contain only alg and typ");
  }
  if (kbHeader.alg !== "EdDSA") refuse("bad-kb-jwt", "kb+jwt alg must be EdDSA");
  if (kbHeader.typ !== KB_JWT_TYP) refuse("bad-kb-jwt", "kb+jwt typ must be kb+jwt");

  const kbPayload = parseStrictJson(decodeUtf8(decodeBase64Url(kbPayloadB64, "bad-kb-jwt"), "bad-kb-jwt"), "bad-kb-jwt");
  if (!isObject(kbPayload) || Object.keys(kbPayload).sort().join() !== "aud,iat,nonce,sd_hash") {
    refuse("bad-kb-jwt", "kb+jwt payload must contain only aud, iat, nonce, and sd_hash");
  }
  if (kbPayload.aud !== audience) refuse("bad-kb-jwt", "kb+jwt aud does not match verifier audience");
  const nowSeconds = Math.floor(now.getTime() / 1000);
  if (
    typeof kbPayload.iat !== "number" ||
    !Number.isSafeInteger(kbPayload.iat) ||
    kbPayload.iat <= 0 ||
    kbPayload.iat < nowSeconds - KB_JWT_MAX_AGE_SECONDS ||
    kbPayload.iat > nowSeconds + KB_JWT_MAX_FUTURE_SKEW_SECONDS
  ) {
    refuse("bad-kb-jwt", "kb+jwt iat must be a positive integer within the allowed clock window");
  }
  if (typeof kbPayload.sd_hash !== "string" || !SD_HASH_FORMAT.test(kbPayload.sd_hash)) {
    refuse("bad-kb-jwt", "kb+jwt sd_hash must be a base64url SHA-256 digest");
  }
  if (typeof kbPayload.nonce !== "string" || !NONCE_FORMAT.test(kbPayload.nonce)) {
    refuse("bad-nonce", "nonce must be at least 22 base62 characters (or 32 hex)");
  }

  return { presentation, nonce: kbPayload.nonce, sdHash: kbPayload.sd_hash,
    signingInput: `${kbHeaderB64}.${kbPayloadB64}`, signature: kbSigB64 };
}

function verifyBoundKeyCredential(kb: KeyBinding, policy: Pick<VerifyHeldKeyPresentationOptions,
  "now" | "issuerSet" | "acceptedIssuers" | "acceptedProfiles" | "didMethods"> & { rows: readonly ProfileRow[] }) {
  const checked = checkHeldCredential(kb.presentation, { ...policy, allowKbJwt: true });
  if (checked.holderKind !== "key-did" || !checked.subjectKey) {
    refuse("profile-mismatch", "kb+jwt presentations require a key-did profile");
  }

  // 4. bind sd_hash and verify strict Ed25519 kb+jwt signature against cnf.jwk / sub
  if (kb.sdHash !== sdHash(checked.sdJwtWithoutKb)) {
    refuse("bad-kb-jwt", "kb+jwt sd_hash does not match presentation");
  }
  const kbSig = decodeBase64Url(kb.signature, "bad-kb-signature");
  if (!verifyEd25519Strict(kbSig, asciiBytes(kb.signingInput), checked.subjectKey.publicKey)) {
    refuse("bad-kb-signature", "kb+jwt signature did not verify");
  }

  return checked as typeof checked & { subjectKey: NonNullable<typeof checked.subjectKey> };
}

/** A no concerns the chosen credential. A yes proves domain possession for this signed call, not account identity. */
export async function askEmailDomain(approval: EmailDomainApproval, domain: string, caller: EmailDomainCaller):
Promise<{ answer: "no" } | { answer: "yes"; proof: string }> {
  const location: unknown = Reflect.get(globalThis, "location");
  const browserOrigin = location && typeof location === "object" && "origin" in location ? location.origin : undefined;
  const audience = browserOrigin ?? caller.siteOrigin;
  if (typeof audience !== "string" || (caller.siteOrigin !== undefined && caller.siteOrigin !== audience)) {
    throw new ComputeError("INVALID_AUDIENCE", "expected this site's canonical HTTPS origin");
  }
  assertValidKbAudience(audience);
  const call = await receiveEmailDomainCall(approval, domain, caller);
  const now = new Date();
  const ms = now.getTime();
  if (ms >= call.validUntil || call.invokedAt < ms - KB_JWT_MAX_AGE_SECONDS * 1000 ||
      call.invokedAt > ms + KB_JWT_MAX_FUTURE_SKEW_SECONDS * 1000) {
    throw new ComputeError("RECEIPT_INVALID", "email-domain receipt is outside the call window");
  }
  if (call.proof === undefined) return { answer: "no" };
  try {
    const row = EMAIL_KEY_HELD_ROW;
    const didMethods = { issuer: ["web"] };
    const issuerSet = parseIssuerSet({ format: ISSUER_SET_FORMAT, version: 1, issuers: publishedComputeEmailIssuers() }, { didMethods });
    const kb = readKeyBinding(call.proof, audience, now);
    if (kb.nonce !== call.invocationCid) refuse("bad-nonce", "presentation does not identify this call");
    const { claims } = verifyBoundKeyCredential(kb, { now, issuerSet, didMethods, rows: [row],
      acceptedIssuers: [{ issuerDid: "did:web:issuer.credentials.org" }],
      acceptedProfiles: [{ profile: row.profile, profileVersion: row.profileVersion }] });
    if (Object.keys(claims).join() !== "emailDomain" || claims.emailDomain !== domain || Date.now() >= call.validUntil) {
      refuse("bad-presentation", "presentation does not prove this domain for this call");
    }
    return { answer: "yes", proof: kb.presentation };
  } catch {
    throw new ComputeError("PRESENTATION_UNAVAILABLE", "email-domain presentation has not been verified");
  }
}
