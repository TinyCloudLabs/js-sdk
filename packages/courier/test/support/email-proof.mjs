// A test issuer of email credentials with real issue and expiry times. The records are signed SD-JWTs that go through the
// same offline check as in production; only the issuer key is the test's own.
import { createHash, generateKeyPairSync, randomBytes, sign } from 'node:crypto';
import { readFileSync } from 'node:fs';
import { ed25519 } from '@noble/curves/ed25519.js';
import { emailProofRequirement } from '@tinycloud/node-sdk/credentials';
import { canonicalDigest, createStoredCredentialRecord, credentialRequirementDigest, verifyIssuedCredential } from '@tinycloud/sdk-core';
import { EMAIL_PROOF_PROFILE, credentialProof, didKeyOf, issuedCredentialVerifier } from '../../dist/mls/v2/index.js';
import { makeWitnessStoredVerifier } from './witness-stub.mjs';

const { descriptor: DESCRIPTOR, digest: DESCRIPTOR_DIGEST } = JSON.parse(
  readFileSync(new URL('../../../sdk-core/test-fixtures/opencredentials-v1/golden-descriptor-digests.json', import.meta.url), 'utf8'),
).vectors[0];
const b64u = (x) => Buffer.from(x).toString('base64url');
const did = (seed) => didKeyOf(ed25519.getPublicKey(seed));
const sha = (text) => createHash('sha256').update(text).digest('base64url');

/** Credentials that are valid for ten minutes from when they are issued. */
export function timedEmailIssuer({ lifetimeSeconds = 600 } = {}) {
  const key = generateKeyPairSync('ed25519');
  const issuerKeys = [{ kid: DESCRIPTOR.issuer.kid, alg: 'EdDSA', jwk: { kty: 'OKP', crv: 'Ed25519', x: key.publicKey.export({ format: 'jwk' }).x }, validFrom: '2020-01-01T00:00:00Z', validUntil: '2100-01-01T00:00:00Z' }];
  const verifyStored = makeWitnessStoredVerifier(issuerKeys);
  const publicKey = issuerKeys[0].jwk.x;
  async function issue(email, holderDid) {
    const now = Date.now(), iat = Math.floor(now / 1000), exp = iat + lifetimeSeconds, jti = b64u(randomBytes(18));
    const disclosure = b64u(JSON.stringify(['salt', 'email', email]));
    const signing = `${b64u(JSON.stringify({ alg: 'EdDSA', typ: 'vc+sd-jwt', kid: DESCRIPTOR.issuer.kid }))}.${b64u(JSON.stringify({
      iss: DESCRIPTOR.issuer.did, sub: holderDid, iat, nbf: iat, exp, jti, vct: DESCRIPTOR.format.vct, profile: DESCRIPTOR.profile, profileVersion: 1,
      descriptorDigest: DESCRIPTOR_DIGEST, holderBinding: { did: holderDid, signingDomain: 'tinycloud.credentials/holder-binding/v1' }, _sd_alg: 'sha-256', _sd: [sha(disclosure)],
    }))}`;
    const at = (s) => new Date(s * 1000).toISOString(), claims = { email };
    const envelope = {
      type: 'OpenCredentialsIssuedCredential', version: 1, protocol: DESCRIPTOR.protocol, profile: { id: DESCRIPTOR.profile, version: 1 },
      credentialType: { id: DESCRIPTOR.format.vct, version: 1 }, schema: DESCRIPTOR.format.vct, format: 'vc+sd-jwt',
      issuerDid: DESCRIPTOR.issuer.did, issuerKid: DESCRIPTOR.issuer.kid, subjectDid: holderDid, holderDid, claims, claimsDigest: await canonicalDigest(claims),
      descriptorDigest: DESCRIPTOR_DIGEST, credentialId: jti, issuedAt: at(iat), notBefore: at(iat), expiresAt: at(exp),
      status: { method: 'none', freshnessSeconds: DESCRIPTOR.status.freshnessSeconds }, credential: `${signing}.${b64u(sign(null, Buffer.from(signing), key.privateKey))}~${disclosure}~`,
    };
    const requirement = emailProofRequirement(email);
    const verified = await verifyIssuedCredential({
      envelope, descriptor: DESCRIPTOR, descriptorDigest: DESCRIPTOR_DIGEST, requirement, holderDid, now: new Date(now),
      issuerMetadata: { type: 'OpenCredentialsIssuerMetadata', version: 1, origin: DESCRIPTOR.issuer.origin, issuerDid: DESCRIPTOR.issuer.did, keys: issuerKeys, cache: { maxAgeSeconds: 3600, etag: 'pinned' } },
      checkStatus: async () => true,
    });
    const base = await createStoredCredentialRecord({ verified, ownerDid: holderDid, requirement, requirementDigest: await credentialRequirementDigest(requirement), storedAt: new Date(now).toISOString() });
    return { record: { ...base, subjectDid: holderDid, descriptor: DESCRIPTOR }, result: { envelope, verified, descriptor: DESCRIPTOR } };
  }
  const compact = async (email, holderDid) => (await issue(email, holderDid)).result.envelope.credential;
  /** A fresh credential for the device with this seed, bound to its join. `holderSeed` names another key that holds it. */
  const proof = async (email, { inviteId, room, seed, holderSeed = seed }) => credentialProof({ inviteId, room, guest: did(seed), recipient: { kind: 'email', value: email } }, { credential: await compact(email, did(holderSeed)), holderSeed });
  return { compact, proof, issue: async (...a) => (await issue(...a)).record, issueResult: async (...a) => (await issue(...a)).result, verifyStored, publicKey,
    /** What a room takes as `recipients`: the shipped check, with this issuer's key. */
    recipients: { 'tinycloud.email-proof/v1': issuedCredentialVerifier(EMAIL_PROOF_PROFILE, { issuer: DESCRIPTOR.issuer.did, kid: DESCRIPTOR.issuer.kid, publicKey }) } };
}
