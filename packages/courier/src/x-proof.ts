/**
 * Proves an X account to the credential issuer with one public post, in two steps that can run in separate processes.
 *
 * `requestXProof` asks for the exact text to post and returns what the second step needs. `completeXProof` hands over the
 * link of that post, signs the holder binding with the profile's own key and returns the credential
 * (`tinycloud.x-verification/v2`). The second step asks the issuer where the request stands first, so it can be run
 * again after it was cut short. Nothing here is saved and no message contains the verifier or the credential.
 */
import {
  canonicalDigest, credentialEndpointPath, encodeBase64Url, jcsCanonicalize, sha256Base64Url, validateCredentialHolderBinding,
} from '@tinycloud/sdk-core';
import type { HolderSigner } from '@tinycloud/node-sdk/credentials';
import { CourierError } from './errors.js';
import { CREDENTIAL_ISSUER, RECIPIENT_VERIFIERS, X_VERIFICATION_PROFILE, type CredentialVerifier } from './mls/v2/proof.js';
import { canonicalXAccountId } from './mls/v2/recipient.js';

const ORIGIN = 'https://witness.credentials.org';
const PROTOCOL = 'tinycloud.credentials/acquisition/v1';
const SIGNING_DOMAIN = 'tinycloud.credentials/holder-binding/v1';
/** Where the request says it comes from. A command line has no page of its own. */
const REQUESTER = { audience: 'tinycloud://credentials', openerOrigin: 'https://localhost', completionOrigin: 'https://localhost', completionContext: 'sdk-acquisition' } as const;
const METHOD = 'public_post';
const TIMEOUT_MS = 60_000;
const OPAQUE = /^[A-Za-z0-9_-]{16,128}$/;
export const X_HANDLE = /^[A-Za-z0-9_]{1,15}$/;

/** What the second step needs. `verifier` is a bearer secret: keep it owner-only and never print it. */
export interface XProofPending {
  readonly handle: string;
  readonly requestId: string;
  readonly verifier: string;
  readonly holderDid: string;
  /** The exact text to post. */
  readonly statement: string;
  readonly createdAt: string;
  readonly expiresAt: string;
}
export interface XProofResult {
  readonly credential: string;
  readonly xAccountId: string;
  readonly handle: string;
}
/** An X credential of a profile, as read from the credential. `credential` is the SD-JWT. */
export interface XCredential {
  readonly xAccountId: string;
  readonly handle: string;
  readonly credentialId: string;
  readonly issuedAt: string;
  readonly expiresAt: string;
  readonly credential: string;
}
type Step = 'request' | 'post' | 'credential';
/** `retry`: the same request can be finished with another try. */
export class XProofError extends CourierError {
  constructor(step: Step, code: string, message: string, readonly retry: boolean, options?: ErrorOptions) {
    super(`credential.${step}.${code}`, message, options);
    this.name = 'XProofError';
  }
}

/** Opens X with the text filled in. */
export const composeLink = (statement: string): string => `https://x.com/intent/tweet?text=${encodeURIComponent(statement)}`;

/** The post's link the way the issuer reads it, or undefined when it is not a link to a post of `handle`. */
export function postLink(raw: string, handle: string): string | undefined {
  let url: URL;
  try { url = new URL(raw.trim()); } catch { return undefined; }
  if (url.protocol !== 'https:' || url.port || url.username || url.password || !/^(www\.|mobile\.)?(x|twitter)\.com$/.test(url.hostname)) return undefined;
  const post = /^\/([A-Za-z0-9_]{1,15})\/status\/([0-9]+)\/?$/.exec(url.pathname);
  return post && post[1]!.toLowerCase() === handle.toLowerCase() ? `https://x.com/${post[1]}/status/${post[2]}` : undefined;
}

type Json = Record<string, unknown>;
const isObject = (value: unknown): value is Json => typeof value === 'object' && value !== null && !Array.isArray(value);
type Endpoint = Parameters<typeof credentialEndpointPath>[0];
type Call = (step: Step, endpoint: Endpoint, request?: { id?: string; verifier?: string; body?: Json; post?: true }) => Promise<Json>;

const unexpected = (step: Step): never => { throw new XProofError(step, 'VERIFICATION_FAILED', 'The credential service gave an unexpected answer.', false); };

function refusal(step: Step, status: number, body: unknown): XProofError {
  const code = isObject(body) && typeof body.code === 'string' && /^[A-Z][A-Z0-9_]{0,63}$/.test(body.code) ? body.code : 'REJECTED';
  const again = isObject(body) && body.recoverable === true;
  switch (code) {
    case 'PROOF_REJECTED':
      return again
        ? new XProofError(step, code, 'X shows no post with exactly that text at this link. Check that it is public and unchanged, then try again.', true)
        : new XProofError(step, code, 'The post did not match after several tries. Start again to get a new text.', false);
    case 'MALFORMED_POST_URL': return new XProofError(step, code, 'That is not a link to a post on X.', true);
    case 'PROOF_IN_PROGRESS': return new XProofError(step, code, 'The post is still being checked. Try again in a moment.', true);
    case 'REQUEST_EXPIRED': case 'CHALLENGE_EXPIRED': return new XProofError(step, code, 'The time to post has ended. Start again to get a new text.', false);
    case 'ISSUER_UNREADY': case 'RATE_LIMITED': return new XProofError(step, code, "X accounts can't be checked right now. Try again in a moment.", true);
    case 'UNSUPPORTED_PROFILE': case 'UNSUPPORTED_VERSION': case 'DESCRIPTOR_MISMATCH':
      return new XProofError(step, code, 'The credential service no longer offers this check in this form. Update Courier and try again.', false);
    default: return new XProofError(step, status >= 500 ? 'ISSUER_UNREADY' : code, 'The credential service refused the request.', status >= 500);
  }
}

function caller(fetcher: typeof fetch): Call {
  return async (step, endpoint, { id, verifier, body, post } = {}) => {
    let response: Response;
    let answer: unknown;
    try {
      response = await fetcher(new URL(credentialEndpointPath(endpoint, id), ORIGIN).href, {
        method: body || post ? 'POST' : 'GET', credentials: 'omit', cache: 'no-store', redirect: 'error', referrerPolicy: 'no-referrer',
        signal: AbortSignal.timeout(TIMEOUT_MS),
        headers: { accept: 'application/json', ...(body ? { 'content-type': 'application/json' } : {}), ...(verifier ? { authorization: `Bearer ${verifier}` } : {}) },
        ...(body ? { body: JSON.stringify(body) } : {}),
      });
      const text = await response.text();
      try { answer = text ? JSON.parse(text) : {}; } catch { answer = undefined; }
    } catch (cause) {
      throw new XProofError(step, 'OFFLINE', 'The credential service cannot be reached. Try again in a moment.', true, { cause });
    }
    if (!response.ok) throw refusal(step, response.status, answer);
    return isObject(answer) ? answer : unexpected(step);
  };
}

const inputsOf = (handle: string) => ({ handle, method: METHOD });
const requirementOf = (handle: string) => sha256Base64Url(JSON.stringify({ profile: X_VERIFICATION_PROFILE.profile, inputs: inputsOf(handle) }));

/** Step 1: the exact text to post for `handle` (without the @). */
export async function requestXProof(input: { handle: string; holderDid: string; fetch?: typeof fetch; now?: () => Date }): Promise<XProofPending> {
  const { handle, holderDid } = input;
  const call = caller(input.fetch ?? fetch);
  const verifier = encodeBase64Url(crypto.getRandomValues(new Uint8Array(32)));
  const created = await call('request', 'request', { body: {
    protocol: PROTOCOL, profile: X_VERIFICATION_PROFILE.profile, profileVersion: X_VERIFICATION_PROFILE.profileVersion,
    descriptorDigest: X_VERIFICATION_PROFILE.descriptorDigest, requirementDigest: await requirementOf(handle), holderDid, inputs: inputsOf(handle),
    ...REQUESTER, completionVerifierChallenge: await sha256Base64Url(verifier),
  } });
  const { requestId } = created;
  if (created.type !== 'tinycloud.credentials/acquisition-request/v1' || created.next !== 'challenge' || typeof requestId !== 'string' || !OPAQUE.test(requestId)) return unexpected('request');
  const challenge = await call('request', 'challenge', { id: requestId, verifier, body: { step: METHOD, stepVersion: 1 } });
  const nonce = challenge.challengeNonce;
  if (challenge.type !== 'tinycloud.credentials/challenge/v1' || challenge.step !== METHOD || typeof nonce !== 'string' || !OPAQUE.test(nonce)) return unexpected('request');
  // The person is asked to publish this, so it has to be the known text and nothing else.
  const statement = `OpenCredentials X verification v2\nhandle: @${handle}\nholder: ${holderDid}\nnonce: ${nonce}`;
  const expires = Math.min(Date.parse(String(created.expiresAt)), Date.parse(String(challenge.expiresAt)));
  if (challenge.statement !== statement || !Number.isFinite(expires)) return unexpected('request');
  return { handle, requestId, verifier, holderDid, statement, createdAt: (input.now?.() ?? new Date()).toISOString(), expiresAt: new Date(expires).toISOString() };
}

/** Step 2: check the post, sign the holder binding and fetch the credential. `postUrl` is a `postLink`. */
export async function completeXProof(input: { pending: XProofPending; postUrl: string; holder: HolderSigner; fetch?: typeof fetch; verify?: CredentialVerifier }): Promise<XProofResult> {
  const { pending, postUrl, holder } = input;
  const { requestId: id, verifier, handle } = pending;
  const nonce = pending.statement.slice(pending.statement.lastIndexOf(' ') + 1);
  const call = caller(input.fetch ?? fetch);
  const at = await call('post', 'state', { id, verifier });
  if (at.requestId !== id || at.profile !== X_VERIFICATION_PROFILE.profile) return unexpected('post');
  let state = at.state;
  /** The account ID in the binding this call signed. */
  let signedFor: string | undefined;
  if (state === 'proof_required') {
    const proven = await call('post', 'proof', { id, verifier, body: { step: METHOD, stepVersion: 1, challengeNonce: nonce, proof: { postUrl } } });
    if (proven.verified !== true) return unexpected('post');
    state = 'holder_binding_required';
  }
  if (state === 'holder_binding_required' || state === 'holder_signature_required') {
    const request = await call('credential', 'holder_binding', { id, verifier });
    const { bytes, xAccountId } = await bindingBytes(request, { pending, nonce });
    signedFor = xAccountId;
    const signature = encodeBase64Url(await holder.sign(bytes));
    await call('credential', 'holder_signature', { id, verifier, body: { alg: 'EdDSA', kid: `${holder.did}#${holder.did.slice('did:key:'.length)}`, signature } });
    state = 'ready_to_issue';
  }
  if (state === 'ready_to_issue') {
    await call('credential', 'issue', { id, verifier, post: true });
    state = 'issued';
  }
  if (state === 'issuer_unready') throw new XProofError('post', 'ISSUER_UNREADY', 'X could not be reached for this request. Start again to get a new text.', false);
  if (state !== 'issued') return unexpected('credential');
  const result = await call('credential', 'result', { id, verifier });
  if (typeof result.credential !== 'string' || result.profile !== X_VERIFICATION_PROFILE.profile || result.subject !== holder.did) return unexpected('credential');
  // `result.claims` repeats the request. The account and its handle are in the credential, under the issuer's signature.
  let found: XCredential;
  try { found = readXCredential(result.credential, holder.did, input.verify); } catch { return unexpected('credential'); }
  if (found.handle.toLowerCase() !== handle.toLowerCase() || (signedFor !== undefined && found.xAccountId !== signedFor)) return unexpected('credential');
  return { credential: found.credential, xAccountId: found.xAccountId, handle: found.handle };
}

const segment = (raw: string | undefined): unknown => JSON.parse(Buffer.from(raw ?? '', 'base64url').toString('utf8'));

/** What an X credential says, once it verified against the pinned issuer key for `holder`. Throws when it did not. */
export function readXCredential(credential: string, holder: string, verify: CredentialVerifier = RECIPIENT_VERIFIERS['tinycloud.x-verification/v2']): XCredential {
  const [jwt, ...disclosures] = credential.split('~');
  const { iat, exp, jti } = segment(jwt!.split('.')[1]) as { iat: number; exp: number; jti: string };
  // Checked at the time it was issued, so one that has expired since is told apart from one that is not genuine.
  const xAccountId = verify({ credential, holder, at: iat * 1000 });
  const handle = disclosures.filter(Boolean).map((d) => segment(d) as unknown[]).find((d) => d[1] === 'xHandle')?.[2];
  if (typeof handle !== 'string' || !X_HANDLE.test(handle)) throw new Error('no handle');
  return { xAccountId, handle, credentialId: jti, issuedAt: new Date(iat * 1000).toISOString(), expiresAt: new Date(exp * 1000).toISOString(), credential };
}

/** The bytes to sign and the X account they name, once every field of the binding is what this request asked for. */
async function bindingBytes(request: Json, { pending, nonce }: { pending: XProofPending; nonce: string }): Promise<{ bytes: Uint8Array; xAccountId: string }> {
  const no = () => unexpected('credential');
  if (request.type !== 'tinycloud.credentials/holder-binding-request/v1' || request.signingDomain !== SIGNING_DOMAIN || request.alg !== 'EdDSA' || !isObject(request.binding)) return no();
  const { x, ...rest } = request.binding;
  let binding;
  try { binding = validateCredentialHolderBinding({ ...rest }); } catch { return no(); }
  const expected: Json = {
    type: SIGNING_DOMAIN, protocol: PROTOCOL, requestId: pending.requestId, profile: X_VERIFICATION_PROFILE.profile, profileVersion: X_VERIFICATION_PROFILE.profileVersion,
    descriptorDigest: X_VERIFICATION_PROFILE.descriptorDigest, requirementDigest: await requirementOf(pending.handle), issuer: CREDENTIAL_ISSUER.issuer, issuerKid: CREDENTIAL_ISSUER.kid,
    holderDid: pending.holderDid, normalizedClaimsDigest: await canonicalDigest(inputsOf(pending.handle)), challengeNonce: nonce, ...REQUESTER,
  };
  if (Object.entries(expected).some(([key, value]) => (binding as unknown as Json)[key] !== value)) return no();
  const xAccountId = isObject(x) ? canonicalXAccountId(x.accountId) : undefined;
  if (!isObject(x) || Object.keys(x).sort().join() !== 'accountId,handle,postUrl,verificationMethod' || !xAccountId || x.verificationMethod !== METHOD
    || typeof x.handle !== 'string' || x.handle.toLowerCase() !== pending.handle.toLowerCase() || typeof x.postUrl !== 'string') return no();
  const canonical = jcsCanonicalize(request.binding);
  if (encodeBase64Url(new TextEncoder().encode(canonical)) !== request.canonical) return no();
  return { bytes: new TextEncoder().encode(`${SIGNING_DOMAIN}\0${canonical}`), xAccountId };
}
