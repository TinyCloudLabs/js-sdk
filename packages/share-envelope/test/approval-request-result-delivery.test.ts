import { expect, test } from 'bun:test';
import { approvalResultDelivery, buildSpaceHostApprovalSpec, generateRelayKey, linkIssuerPublicKey, parseApprovalRequest, signerFromSeed } from '../src/links/index.js';
const signer = signerFromSeed(new Uint8Array(32).fill(41));
const request = { issuer: signer.did, requestVersion: 1 as const, targetDid: signer.did,
  targetPublicJwk: { kty: 'OKP' as const, crv: 'Ed25519' as const, x: Buffer.from(linkIssuerPublicKey(signer.did)!).toString('base64url') },
  nodeOrigin: 'https://node.example', permissions: [{ service: 'tinycloud.kv', space: 'agents', path: '', actions: ['tinycloud.kv/get'] }],
  grantLifetimeSeconds: 2592000, resultEncryptionPublicJwk: generateRelayKey().publicJwk };
test('missing result delivery means poll and keeps the signed request unchanged', () => {
  const parsed = parseApprovalRequest(request);
  expect(approvalResultDelivery(parsed)).toBe('poll');
  expect(parsed).toEqual(request);
});
test('a code handoff is the only other delivery', () => {
  expect(approvalResultDelivery(parseApprovalRequest({ ...request, resultDelivery: 'code' }))).toBe('code');
  expect(approvalResultDelivery(parseApprovalRequest({ ...request, resultDelivery: 'code', renewal: { version: 1, leaseLifetimeSeconds: 7776000 } }))).toBe('code');
  for (const resultDelivery of ['Code', 'poll', '', null, true, { kind: 'code' }]) expect(() => parseApprovalRequest({ ...request, resultDelivery })).toThrow();
});
test('a code handoff carries permissions, never a context request', () => {
  const address = '0x00000000000000000000000000000000C0FFEE01';
  const spec = buildSpaceHostApprovalSpec({ requesterDid: signer.did, requesterPublicJwk: request.targetPublicJwk, payload: {
    spaceId: `tinycloud:pkh:eip155:1:${address}:photos`, nodeOrigin: 'https://node.example.com',
    nodeDid: signer.did } });
  const spaceHost = { ...spec, resultEncryptionPublicJwk: request.resultEncryptionPublicJwk };
  expect(parseApprovalRequest(spaceHost).context?.kind).toBe('space-host');
  expect(() => parseApprovalRequest({ ...spaceHost, resultDelivery: 'code' })).toThrow();
});
