// The credential service's X check as a fetch stub: the published endpoints, with a post that is found or not.
import { createHash, randomBytes, verify } from 'node:crypto';
import { canonicalDigest, credentialEndpointPath, decodeBase64Url, jcsCanonicalize } from '@tinycloud/sdk-core';
import { CREDENTIAL_ISSUER, X_VERIFICATION_PROFILE } from '../../dist/mls/v2/index.js';
import { testIssuer, xClaims } from './credentials.mjs';
import { holderPublicKey } from './witness-stub.mjs';

const b64u = (x) => Buffer.from(x).toString('base64url');
const sha = (text) => createHash('sha256').update(text).digest('base64url');
const DOMAIN = 'tinycloud.credentials/holder-binding/v1';

/**
 * `posts`: post link -> the text X shows there. `accounts`: handle -> account ID. `over[step]` replaces an answer:
 * it gets the usual one and returns another body, a Response, or throws. `cut` is a step after which the answer is lost.
 */
export function xWitness({ issuer = testIssuer(), accounts = { alice: '4422' }, over = {} } = {}) {
  const requests = new Map(), calls = [], posts = new Map();
  const w = { issuer, requests, calls, posts, over, cut: undefined, tries: 5, minutes: 10 };
  const reply = (body, status = 200) => new Response(body === undefined ? null : JSON.stringify(body), { status });
  const no = (code, status, recoverable) => reply({ code, message: 'no', recoverable, action: 'none' }, status);
  const steps = {
    request: (_, body) => {
      const same = body.protocol === 'tinycloud.credentials/acquisition/v1' && body.profile === X_VERIFICATION_PROFILE.profile && body.descriptorDigest === X_VERIFICATION_PROFILE.descriptorDigest
        && body.requirementDigest === sha(JSON.stringify({ profile: body.profile, inputs: body.inputs })) && body.completionContext === 'sdk-acquisition';
      if (!same) return no('MALFORMED_REQUEST', 400, false);
      const id = b64u(randomBytes(24));
      requests.set(id, { id, body, state: 'challenge_required', tries: 0, expiresAt: new Date(Date.now() + w.minutes * 60_000).toISOString() });
      return { type: 'tinycloud.credentials/acquisition-request/v1', requestId: id, next: 'challenge', expiresAt: requests.get(id).expiresAt };
    },
    challenge: (r) => {
      r.nonce = b64u(randomBytes(24)); r.state = 'proof_required';
      r.statement = `OpenCredentials X verification v2\nhandle: @${r.body.inputs.handle}\nholder: ${r.body.holderDid}\nnonce: ${r.nonce}`;
      return { type: 'tinycloud.credentials/challenge/v1', step: 'public_post', challengeNonce: r.nonce, statement: r.statement, expiresAt: r.expiresAt };
    },
    state: (r) => ({ type: 'tinycloud.credentials/acquisition-state/v1', requestId: r.id, profile: r.body.profile, state: r.state, expiresAt: r.expiresAt }),
    proof: (r, body) => {
      if (r.state !== 'proof_required' || body.challengeNonce !== r.nonce) return no('INVALID_STATE', 409, false);
      if (posts.get(body.proof.postUrl) !== r.statement) return no('PROOF_REJECTED', 422, ++r.tries < w.tries);
      r.postUrl = body.proof.postUrl; r.state = 'holder_binding_required';
      return { verified: true };
    },
    holder_binding: async (r) => {
      const { body } = r, handle = body.inputs.handle;
      const binding = {
        type: DOMAIN, protocol: body.protocol, requestId: r.id, profile: body.profile, profileVersion: 1, descriptorDigest: body.descriptorDigest, requirementDigest: body.requirementDigest,
        issuer: CREDENTIAL_ISSUER.issuer, issuerKid: CREDENTIAL_ISSUER.kid, holderDid: body.holderDid, normalizedClaimsDigest: await canonicalDigest(body.inputs), challengeNonce: r.nonce,
        audience: body.audience, openerOrigin: body.openerOrigin, completionOrigin: body.completionOrigin, completionContext: body.completionContext,
        issuedAt: new Date().toISOString(), expiresAt: r.expiresAt, jti: b64u(randomBytes(18)),
        x: { accountId: accounts[handle.toLowerCase()], handle, postUrl: r.postUrl, verificationMethod: 'public_post' },
      };
      r.state = 'holder_signature_required';
      return { type: 'tinycloud.credentials/holder-binding-request/v1', signingDomain: DOMAIN, alg: 'EdDSA', canonical: b64u(jcsCanonicalize(binding)), binding };
    },
    holder_signature: (r, body) => {
      const { canonical } = r.last.holder_binding, did = r.body.holderDid;
      const bytes = Buffer.concat([Buffer.from(`${DOMAIN}\0`), decodeBase64Url(canonical)]);
      if (body.kid !== `${did}#${did.slice(8)}` || !verify(null, bytes, holderPublicKey(did), Buffer.from(body.signature, 'base64url'))) return no('HOLDER_SIGNATURE_INVALID', 422, false);
      r.state = 'ready_to_issue';
    },
    issue: (r) => {
      const handle = r.body.inputs.handle;
      r.claims = xClaims(accounts[handle.toLowerCase()], { handle, postEvidence: { url: r.postUrl } });
      r.credential = issuer.x(r.claims, r.body.holderDid); r.state = 'issued';
    },
    result: (r) => r.state === 'issued' ? { credential: r.credential, profile: r.body.profile, subject: r.body.holderDid, claims: { xAccountId: r.claims.xAccountId, xHandle: r.claims.xHandle } } : no('INVALID_STATE', 409, false),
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
    if (step !== 'request' && sha((init.headers.authorization ?? '').replace('Bearer ', '')) !== r?.body.completionVerifierChallenge) return no('NOT_FOUND', 404, false);
    let answer = await steps[step](r, body);
    if (r) (r.last ??= {})[step] = answer;
    if (w.over[step]) answer = await w.over[step](answer, r);
    if (w.cut === step) { w.cut = undefined; throw new TypeError('fetch failed'); }
    return answer instanceof Response ? answer : reply(answer, answer === undefined ? 204 : 200);
  };
  return w;
}
