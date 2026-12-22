// The short connect link: what it holds, how long it is, and that the OpenKey preset it names is exactly what Courier asks for.
import test from 'node:test';
import assert from 'node:assert/strict';
import { createHash } from 'node:crypto';
import { canonicalJson } from '../dist/canonical-json.js';
import {
  DEFAULT_GRANT_EXPIRY, DEFAULT_HOST, DEFAULT_OPENKEY_HOST, managerApprovalUrl, managerPermissions, MANAGER_GRANT_REASON, MANAGER_PRESET,
  MAX_GRANT_EXPIRY, newSessionKey,
} from '../dist/mls/agent-grant.js';

const key = newSessionKey();
const link = (o = {}) => managerApprovalUrl({ openkeyHost: DEFAULT_OPENKEY_HOST, host: DEFAULT_HOST, key, expiry: DEFAULT_GRANT_EXPIRY, ...o });

test('the preset named by the link is exactly what Courier asks for', () => {
  // OpenKey hashes its own preset entry the same way and holds the same value: a change on either side needs a new preset id.
  const preset = { permissions: managerPermissions(), reason: MANAGER_GRANT_REASON, defaultExpiry: DEFAULT_GRANT_EXPIRY, maxExpiry: MAX_GRANT_EXPIRY };
  assert.equal(MANAGER_PRESET, 'courier-manager.1');
  assert.equal(createHash('sha256').update(canonicalJson(preset)).digest('hex'), '4e8eb516e75b5f9e66702bbfd414db74fea675825e82650e2063cbcc707f9003');
});

test('a connect link holds the preset and the public key, and only what differs from the defaults', () => {
  assert.equal(link(), `https://openkey.so/delegate?preset=courier-manager.1&did=${encodeURIComponent(key.did)}`);
  const custom = new URL(link({ host: 'https://tinycloud.example.com', expiry: '7d' }));
  assert.deepEqual([...custom.searchParams], [['preset', 'courier-manager.1'], ['did', key.did], ['host', 'https://tinycloud.example.com'], ['expiry', '7d']]);
  assert.equal(custom.hash, '');
  assert.ok(!link().includes(key.jwk.d));
});

test('a connect link stays short', () => {
  // A node origin of 26 characters stands for an owner's own node.
  const host = 'https://node.example-12.io';
  assert.equal(host.length, 26);
  assert.deepEqual([link().length, link({ expiry: '14d' }).length, link({ host }).length, link({ host, expiry: '14d' }).length], [117, 128, 155, 166]);
});
