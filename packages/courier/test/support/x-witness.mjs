// The credential service's X check as a fetch stub: the published endpoints, with a post that is found or not.
import { createHash, randomBytes, verify } from 'node:crypto';
import { canonicalDigest, credentialEndpointPath, jcsCanonicalize } from '@tinycloud/sdk-core';
import { CREDENTIAL_ISSUER, X_VERIFICATION_PROFILE } from '../../dist/mls/v2/index.js';
import { testIssuer, xClaims } from './credentials.mjs';
import { holderPublicKey } from './witness-stub.mjs';

const b64u = (x) => Buffer.from(x).toString('base64url');
const sha = (text) => createHash('sha256').update(text).digest('base64url');
const DOMAIN = 'tinycloud.credentials/holder-binding/v1', PROTOCOL = 'tinycloud.credentials/acquisition/v1';
const ATTEMPTS = 5, REQUEST_MS = 10 * 60_000, CHALLENGE_MS = 5 * 60_000;
/** The service writes whole seconds. */
const time = (ms) => new Date(ms).toISOString().replace(/\.\d+Z$/, 'Z');
const keysOf = (body) => Object.keys(body ?? {}).sort().join();
const REQUEST_KEYS = ['protocol', 'profile', 'profileVersion', 'descriptorDigest', 'requirementDigest', 'holderDid', 'inputs', 'audience', 'openerOrigin', 'completionOrigin', 'completionContext', 'completionVerifierChallenge'].sort().join();

/**
 * Every answer has the fields of the service's own (`credentials/mod.rs` of opencredentials_witness). In `result`,
 * `claims` is what was asked for; what X said about the account is only in the signed credential.
 * `posts`: post link -> the text X shows there. `accounts`: handle -> account ID. `spelling`: handle -> how X writes it.
 * `over[step]` replaces an answer: it gets the usual one and returns another body, a Response, or throws. `cut` is a step
 * after which the answer is lost.
 */
export function xWitness({ issuer = testIssuer(), accounts = { alice: '4422' }, spelling = {}, over = {} } = {}) {
  const requests = new Map(), calls = [], posts = new Map();
  const w = { issuer, requests, calls, posts, over, cut: undefined, tries: ATTEMPTS };
  const reply = (body, status = 200) => new Response(JSON.stringify(body), { status, headers: { 'content-type': 'application/json' } });
  const no = (code, status, state, recoverable = false) => reply({ type: 'tinycloud.credentials/error/v1', code, recoverable: recoverable || ['REQUEST_EXPIRED', 'ISSUER_UNREADY', 'UNSUPPORTED_PROFILE', 'SIGNATURE_REJECTED'].includes(code), state, correlationId: b64u(randomBytes(12)) }, status);
  const stateOf = (r) => r.credential ? 'issued' : r.signed ? 'ready_to_issue' : r.binding ? 'holder_signature_required' : r.proven ? 'holder_binding_required' : r.challengeEnds ? 'proof_required' : 'challenge_required';
  const steps = {
    request: (_, body) => {
      const same = keysOf(body) === REQUEST_KEYS && body.protocol === PROTOCOL && body.profile === X_VERIFICATION_PROFILE.profile && body.profileVersion === 1 && body.descriptorDigest === X_VERIFICATION_PROFILE.descriptorDigest
        && body.requirementDigest === sha(JSON.stringify({ profile: body.profile, inputs: body.inputs })) && body.completionContext === 'sdk-acquisition';
      if (!same) return no('MALFORMED_REQUEST', 400, 'request_rejected');
      const id = b64u(randomBytes(24)), createdAt = Date.now();
      const r = { id, body, createdAt, expiresAt: createdAt + REQUEST_MS, nonce: b64u(randomBytes(24)), jti: b64u(randomBytes(24)), tries: 0 };
      requests.set(id, r);
      return { type: 'tinycloud.credentials/acquisition-request/v1', protocol: PROTOCOL, requestId: id, expiresAt: time(r.expiresAt), next: 'challenge', endpoint: 'challenge' };
    },
    challenge: (r, body) => {
      if (keysOf(body) !== 'step,stepVersion' || body.step !== r.body.inputs.method) return no('MALFORMED_REQUEST', 400, 'request_rejected');
      if (r.challengeEnds) return no('CHALLENGE_REPLAYED', 409, 'challenge_replayed');
      r.challengeEnds = Date.now() + CHALLENGE_MS;
      r.statement = `OpenCredentials X verification v2\nhandle: @${r.body.inputs.handle}\nholder: ${r.body.holderDid}\nnonce: ${r.nonce}`;
      return { type: 'tinycloud.credentials/challenge/v1', step: 'public_post', stepVersion: 1, challengeNonce: r.nonce, expiresAt: time(r.challengeEnds), attemptsRemaining: ATTEMPTS, statement: r.statement };
    },
    state: (r) => ({
      type: 'tinycloud.credentials/acquisition-state/v1', requestId: r.id, state: stateOf(r), profile: r.body.profile, profileVersion: 1, openerOrigin: r.body.openerOrigin,
      challengeNonce: r.challengeEnds ? r.nonce : null, expiresAt: time(r.expiresAt), resultAvailable: !!r.credential, resultPreviouslyRead: !!r.read, method: r.body.inputs.method,
    }),
    proof: (r, body) => {
      if (keysOf(body) !== 'challengeNonce,proof,step,stepVersion' || keysOf(body.proof) !== 'postUrl' || body.step !== 'public_post' || (r.challengeEnds && body.challengeNonce !== r.nonce)) return no('MALFORMED_REQUEST', 400, 'request_rejected');
      if (r.proven || r.tries >= w.tries) return no('CHALLENGE_REPLAYED', 409, 'challenge_replayed');
      if (!r.challengeEnds) return no('INVALID_STATE', 400, 'challenge_required');
      if (Date.now() >= r.challengeEnds) return no('CHALLENGE_EXPIRED', 409, 'challenge_expired');
      if (posts.get(body.proof.postUrl) !== r.statement) return no('PROOF_REJECTED', 422, 'proof_rejected', ++r.tries < w.tries);
      const { handle } = r.body.inputs;
      r.account = { id: accounts[handle.toLowerCase()], handle: spelling[handle.toLowerCase()] ?? handle, postUrl: body.proof.postUrl };
      r.proven = true;
      return { type: 'tinycloud.credentials/proof-result/v1', verified: true, next: 'holder_binding' };
    },
    holder_binding: async (r) => {
      if (!r.proven) return no('INVALID_STATE', 400, 'proof_required');
      const { body, account } = r;
      r.binding = {
        type: DOMAIN, protocol: PROTOCOL, requestId: r.id, profile: body.profile, profileVersion: 1, descriptorDigest: body.descriptorDigest, requirementDigest: body.requirementDigest,
        issuer: CREDENTIAL_ISSUER.issuer, issuerKid: CREDENTIAL_ISSUER.kid, holderDid: body.holderDid, normalizedClaimsDigest: await canonicalDigest(body.inputs), challengeNonce: r.nonce,
        audience: body.audience, openerOrigin: body.openerOrigin, completionOrigin: body.completionOrigin, completionContext: body.completionContext,
        jti: r.jti, issuedAt: time(r.createdAt), expiresAt: time(r.expiresAt),
        x: { accountId: account.id, handle: account.handle, verificationMethod: 'public_post', postUrl: account.postUrl },
      };
      return { type: 'tinycloud.credentials/holder-binding-request/v1', signingDomain: DOMAIN, alg: 'EdDSA', binding: r.binding, canonical: b64u(jcsCanonicalize(r.binding)) };
    },
    holder_signature: (r, body) => {
      if (keysOf(body) !== 'alg,kid,signature') return no('MALFORMED_REQUEST', 400, 'request_rejected');
      if (r.signed) return no('SIGNATURE_REPLAYED', 409, 'signature_replayed');
      if (!r.binding) return no('INVALID_STATE', 400, 'holder_binding_required');
      const did = r.body.holderDid, bytes = Buffer.from(`${DOMAIN}\0${jcsCanonicalize(r.binding)}`);
      if (body.alg !== 'EdDSA' || body.kid !== `${did}#${did.slice(8)}` || !verify(null, bytes, holderPublicKey(did), Buffer.from(body.signature, 'base64url'))) return no('SIGNATURE_REJECTED', 400, 'signature_rejected');
      r.signed = true;
      return { type: 'tinycloud.credentials/holder-signature-result/v1', verified: true, next: 'issue' };
    },
    issue: (r) => {
      if (!r.signed) return no('INVALID_STATE', 400, 'holder_signature_required');
      // The credential lives as long as the request, and its header names only the algorithm.
      r.claims = xClaims(r.account.id, { handle: r.account.handle, postEvidence: { url: r.account.postUrl } });
      r.credential ??= issuer.x(r.claims, r.body.holderDid, { at: r.createdAt, over: { jti: r.jti }, header: { typ: undefined, kid: undefined } });
      return { type: 'tinycloud.credentials/issuance-result/v1', format: 'vc+sd-jwt', credentialDigest: sha(r.credential), status: 'issued', next: 'result' };
    },
    result: (r) => {
      if (!r.credential) return no('INVALID_STATE', 400, 'issuance_required');
      r.read = true;
      const { body } = r;
      return {
        type: 'tinycloud.credentials/result/v1', protocol: PROTOCOL, profile: body.profile, profileVersion: 1, format: 'vc+sd-jwt', descriptorDigest: body.descriptorDigest,
        issuer: CREDENTIAL_ISSUER.issuer, issuerKid: CREDENTIAL_ISSUER.kid, subject: body.holderDid, holderBinding: { did: body.holderDid, signingDomain: DOMAIN },
        claims: body.inputs, validity: { issuedAt: time(r.createdAt), expiresAt: time(r.expiresAt) }, status: { type: 'none', freshnessSeconds: 300 },
        credential: r.credential, credentialDigest: sha(r.credential),
      };
    },
  };
  const route = (method, path) => {
    for (const step of Object.keys(steps)) {
      const at = credentialEndpointPath(step, 'ID').split('ID'), id = path.slice(at[0].length, at[1] ? -at[1].length : undefined);
      if (step === 'request' ? path === at[0] && method === 'POST' : at.length === 2 && path === `${at[0]}${id}${at[1]}` && !id.includes('/') && (method === 'GET') === ['state', 'holder_binding', 'result'].includes(step)) return [step, id];
    }
    throw new Error(`no such endpoint: ${method} ${path}`);
  };
  w.fetch = async (input, init = {}) => {
    const url = new URL(input);
    if (url.origin !== 'https://witness.credentials.org') throw new Error(`unexpected origin ${url.origin}`);
    const body = init.body === undefined ? undefined : JSON.parse(init.body);
    const [step, id] = route(init.method ?? 'GET', url.pathname);
    calls.push(step);
    const r = requests.get(id);
    if (step !== 'request') {
      if (sha((init.headers.authorization ?? '').replace('Bearer ', '')) !== r?.body.completionVerifierChallenge) return no('AUTHENTICATION_REQUIRED', 401, 'authentication_required', true);
      if (Date.now() >= r.expiresAt) return no('REQUEST_EXPIRED', 410, 'expired');
    }
    let answer = await steps[step](r, body);
    if (w.over[step]) answer = await w.over[step](answer, r);
    if (w.cut === step) { w.cut = undefined; throw new TypeError('fetch failed'); }
    return answer instanceof Response ? answer : reply(answer, step === 'request' ? 201 : 200);
  };
  return w;
}
