// A test issuer of every credential an invite accepts, with the shapes the real issuer gives them. The checks are the
// shipped ones; only the issuer key is the test's own.
import { createHash, generateKeyPairSync, randomBytes, randomUUID, sign } from 'node:crypto';
import { ed25519 } from '@noble/curves/ed25519.js';
import { base58 } from '@scure/base';
import { buildHeldPresentationSiwe, sdHash, selectDisclosures } from '@tinycloud/sdk-core/held-credentials';
import {
  CREDENTIAL_ISSUER, EMAIL_PROOF_PROFILE, PROOF_HOST, X_VERIFICATION_PROFILE, didKeyOf, heldCredentialVerifier, heldIssuerSet, issuedCredentialVerifier, joinNonce, presentedProof,
} from '../../dist/mls/v2/index.js';

/** The raw Ed25519 public key a did:key names, base64url. */
const keyOfDid = (did) => b64u(base58.decode(did.slice('did:key:z'.length)).subarray(2));
const b64u = (x) => Buffer.from(typeof x === 'string' || x instanceof Uint8Array ? x : JSON.stringify(x)).toString('base64url');
const HELD = {
  'tinycloud.email-key-held/v1': { vct: 'opencredentials.email/v1', domain: 'tinycloud.credentials/key-binding/v1' },
  'tinycloud.email-held/v1': { vct: 'opencredentials.email/v1', domain: 'tinycloud.credentials/account-binding/v1' },
  'tinycloud.x-held/v1': { vct: 'opencredentials.x-account/v1', domain: 'tinycloud.credentials/account-binding/v1' },
};
export const POST = { url: 'https://x.com/alice/status/123' };
/** What the issuer says about an X account it checked: a post it saw, or `null` for a sign-in. */
export const xClaims = (xAccountId, { handle = 'alice', postEvidence = POST } = {}) => ({ postEvidence, verificationMethod: postEvidence ? 'public_post' : 'oauth2', xAccountId, xHandle: handle });
export const emailClaims = (email) => ({ email });
export const didOfSeed = (seed) => didKeyOf(ed25519.getPublicKey(seed));

export function testIssuer() {
  const { privateKey, publicKey: pub } = generateKeyPairSync('ed25519');
  const publicKey = pub.export({ format: 'jwk' }).x, { issuer, kid } = CREDENTIAL_ISSUER;
  const seal = (header, payload, disclosures) => {
    const signing = `${b64u(header)}.${b64u(payload)}`;
    return `${[`${signing}.${b64u(sign(null, Buffer.from(signing), privateKey))}`, ...disclosures].join('~')}~`;
  };
  const make = (claims, holder, base, { over = {}, header = {} } = {}) => {
    const disclosures = Object.entries(claims).map(([name, value]) => b64u([b64u(randomBytes(16)), name, value]));
    const payload = { iss: issuer, sub: holder, ...base, _sd_alg: 'sha-256', _sd: disclosures.map((d) => createHash('sha256').update(d).digest('base64url')).sort(), ...over };
    for (const k of Object.keys(payload)) if (payload[k] === undefined) delete payload[k];
    return seal({ alg: 'EdDSA', typ: 'vc+sd-jwt', kid, ...header }, payload, disclosures);
  };
  const issued = (pin) => (claims, holder, o = {}) => {
    const iat = Math.floor((o.at ?? Date.now()) / 1000);
    return make(claims, holder, {
      iat, nbf: iat, exp: iat + 600, jti: b64u(randomBytes(18)), vct: pin.vct, profile: pin.profile, profileVersion: 1, descriptorDigest: pin.descriptorDigest,
      holderBinding: { did: holder, signingDomain: 'tinycloud.credentials/holder-binding/v1' },
    }, o);
  };
  const held = (profile) => (claims, account, o = {}) => {
    const iat = Math.floor((o.at ?? Date.now()) / 1000), { vct, domain } = HELD[profile];
    return make(claims, account, {
      iat, nbf: iat, exp: iat + 365 * 86_400, jti: `urn:uuid:${randomUUID()}`, vct, profile, profileVersion: 1,
      holderBinding: { did: account, signingDomain: domain }, status: { method: 'none' },
      ...(account.startsWith('did:key:') ? { cnf: { jwk: { crv: 'Ed25519', kty: 'OKP', x: keyOfDid(account) } } } : {}),
    }, o);
  };
  const key = { issuer, kid, publicKey }, set = heldIssuerSet({ publicKey });
  return {
    key, publicKey,
    email: issued(EMAIL_PROOF_PROFILE), x: issued(X_VERIFICATION_PROFILE),
    emailKeyHeld: held('tinycloud.email-key-held/v1'), emailHeld: held('tinycloud.email-held/v1'), xHeld: held('tinycloud.x-held/v1'),
    /** What a room takes as `recipients`: the shipped checks, with this issuer's key. */
    recipients: {
      'tinycloud.email-proof/v1': issuedCredentialVerifier(EMAIL_PROOF_PROFILE, key), 'tinycloud.x-verification/v2': issuedCredentialVerifier(X_VERIFICATION_PROFILE, key),
      'tinycloud.email-key-held/v1': heldCredentialVerifier('tinycloud.email-key-held/v1', set),
      'tinycloud.email-held/v1': heldCredentialVerifier('tinycloud.email-held/v1', set), 'tinycloud.x-held/v1': heldCredentialVerifier('tinycloud.x-held/v1', set),
    },
  };
}

const CLAIM = { email: 'email', x: 'xAccountId' };
/** What OpenKey returns when the account of `w` presents `credential` for the join in `binding`. `shows` names the claims it discloses, and `change` changes the text that is presented. */
export async function present(w, binding, credential, { at = Date.now(), lifetime = 180, audience = PROOF_HOST, nonce = joinNonce(binding), signer = w, shows = [CLAIM[binding.recipient.kind]], change = (s) => s } = {}) {
  const sdJwt = change(selectDisclosures(credential, shows)), from = Math.floor(at / 1000) * 1000;
  const siwe = await buildHeldPresentationSiwe({
    audience, nonce, sdHash: sdHash(sdJwt), account: signer.did, issuedAt: new Date(from), expirationTime: new Date(from + lifetime * 1000), sign: (message) => signer.key.signMessage({ message }),
  });
  return { sdJwt, siwe };
}
export const presented = async (w, binding, credential, o) => presentedProof(binding, await present(w, binding, credential, o));
