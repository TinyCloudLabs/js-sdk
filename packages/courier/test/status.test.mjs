import { test } from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { spawnSync } from 'node:child_process';
import { grantExpiry, ownerGrantStatus, peerExpiryStatus, EXPIRY_WARNING_MS } from '../dist/status.js';

const now = Date.parse('2026-11-11T12:00:00Z');
const at = delta => new Date(now + delta).toISOString();
const peer = (inbound = at(3600000), outbound = at(172800000)) => ({
  handle: 'alice', status: 'paired', pairedAt: at(-86400000),
  inbound: { expiresAt: inbound, delegation: 'PRIVATE_INBOUND', cid: 'PRIVATE_CID' },
  outbound: [{ expiresAt: outbound, issuedAt: at(-3600000), cid: 'PRIVATE_OUTBOUND' }],
});

test('expiry warning boundaries and absent or corrupt dates stay distinct', () => {
  assert.equal(grantExpiry(at(0), now).state, 'expired');
  assert.equal(grantExpiry(at(-1), now).state, 'expired');
  assert.equal(grantExpiry(at(1), now).state, 'expiring');
  assert.equal(grantExpiry(at(EXPIRY_WARNING_MS), now).state, 'expiring');
  assert.equal(grantExpiry(at(EXPIRY_WARNING_MS + 1), now).state, 'current');
  assert.deepEqual(grantExpiry(undefined, now), { state: 'missing', expiresAt: null });
  assert.deepEqual(grantExpiry('not-a-date', now), { state: 'unknown', expiresAt: null });
});

test('sides expire independently; saved expiry never proves readability or automatic renewal', () => {
  const result = peerExpiryStatus(peer(), now);
  assert.equal(result.inbound.state, 'expiring');
  assert.equal(result.outbound.state, 'current');
  assert.equal(result.warnings.length, 1);
  assert.equal(result.remoteReadability, 'not-checked');
  assert.equal(result.renewal.state, 'unknown');
  assert.equal(result.renewal.command, 'courier pair renew alice');
});

test('a lapsed side of an unrevoked pairing is renewed in place, never re-paired; a revoked one never is', () => {
  // TC-4598: an outbound lapse is re-issued by `pair renew` once the node confirms no revocation; an inbound lapse is
  // fixed by the peer's renewal artifact, installed with `pair accept`.
  const inboundLapsed = peerExpiryStatus(peer(at(0)), now);
  assert.equal(inboundLapsed.renewal.command, 'courier pair renew alice');
  assert.match(inboundLapsed.warnings.join(' '), /renewal artifact.*pair accept/);
  assert.doesNotMatch(inboundLapsed.warnings.join(' '), /new pairing is required/);
  const outboundLapsed = peerExpiryStatus(peer(at(1000), at(-1000)), now);
  assert.equal(outboundLapsed.renewal.command, 'courier pair renew alice');
  assert.match(outboundLapsed.warnings.join(' '), /Renew it with `courier pair renew alice`/);
  for (const interim of [{ cleanup: {}, latchedAt: at(-1) }, { cleanup: {}, inboundRefusedAt: at(-1) }, { cleanup: {}, ownerRevoked: true }]) {
    const revoked = peerExpiryStatus({ ...peer(at(0), at(-1000)), interim }, now);
    assert.equal(revoked.renewal.command, null);
    assert.equal(revoked.renewal.state, 'revoked');
    assert.match(revoked.warnings.join(' '), /revoked\. A new pairing is required/);
    assert.doesNotMatch(revoked.warnings.join(' '), /pair renew|renewal artifact/);
  }
});

test('owner grant status: signed end, renewal lease end and days left, from the saved grant only', () => {
  assert.deepEqual(ownerGrantStatus(undefined, now), { grant: 'missing', grantExpiresAt: null, renewsUntil: null, remainingDays: null });
  const finite = { expiresAt: at(10 * 86_400_000) };
  assert.deepEqual(ownerGrantStatus(finite, now), { grant: 'current', grantExpiresAt: at(10 * 86_400_000), renewsUntil: null, remainingDays: 10 });
  assert.equal(ownerGrantStatus({ expiresAt: at(3600_000) }, now).grant, 'expiring');
  assert.equal(ownerGrantStatus({ expiresAt: at(-1) }, now).grant, 'expired');
  // A leased grant whose first signed end has passed still renews until its lease ends.
  const leased = { expiresAt: at(-86_400_000), renewal: { approvedLeaseLifetimeSeconds: 180 * 86_400, receipt: { leaseExpiresAt: at(100 * 86_400_000), leaseAuthorization: 'PRIVATE_LEASE' } } };
  const status = ownerGrantStatus(leased, now);
  assert.deepEqual(status, { grant: 'renewing', grantExpiresAt: at(-86_400_000), renewsUntil: at(100 * 86_400_000), leaseDays: 180, remainingDays: 100 });
  assert.doesNotMatch(JSON.stringify(status), /PRIVATE|Authorization|delegation/i);
  assert.equal(ownerGrantStatus({ ...leased, renewal: { ...leased.renewal, receipt: { leaseExpiresAt: at(-1) } } }, now).grant, 'expired');
});

test('missing, unknown and incomplete pairing cannot be presented as renewal-ready', () => {
  for (const p of [
    { ...peer(), inbound: undefined }, { ...peer(), outbound: [] }, peer('invalid'), { ...peer(), status: 'awaiting-C' },
  ]) assert.equal(peerExpiryStatus(p, now).renewal.command, null);
});

test('CLI status works offline after expiry, excludes authority material and leaves files unchanged', () => {
  const home = fs.mkdtempSync(path.join(os.tmpdir(), 'courier-status-'));
  try {
    const p = peer('2000-01-01T00:00:00Z', '2000-01-02T00:00:00Z');
    const profile = { version: 3, status: 'ready', courierDid: 'did:key:synthetic',
      host: 'https://must-not-contact.invalid', openkeyHost: 'https://must-not-contact.invalid', peers: { alice: p } };
    const file = path.join(home, 'profile.json');
    fs.writeFileSync(file, JSON.stringify(profile), { mode: 0o600 });
    const snapshot = fs.readFileSync(file, 'utf8');
    const entry = new URL('./support/legacy-cli.mjs', import.meta.url).href;
    const script = `globalThis.fetch = () => { throw new Error('NETWORK_FORBIDDEN'); };
      const { legacyMain: main } = await import(${JSON.stringify(entry)});
      process.exitCode = await main(JSON.parse(process.argv[1]));`;
    const run = argv => spawnSync(process.execPath, ['--input-type=module', '-e', script, JSON.stringify(argv)], {
      env: { ...process.env, COURIER_HOME: home }, encoding: 'utf8', timeout: 20000,
    });
    const json = run(['status', '--peer', 'alice', '--json']);
    assert.equal(json.status, 0, json.stderr);
    const result = JSON.parse(json.stdout);
    assert.equal(result.source, 'saved-profile');
    assert.equal(result.peers[0].inbound.state, 'expired');
    assert.equal(result.peers[0].outbound.state, 'expired');
    // Both sides lapsed but nothing was revoked: renewed in place (TC-4598), never presented as a new pairing.
    assert.equal(result.peers[0].renewal.command, 'courier pair renew alice');
    assert.equal(result.owner.grant, 'missing');
    assert.equal(result.owner.renewsUntil, null);
    assert.doesNotMatch(json.stdout, /PRIVATE_|delegation|courierDid|must-not-contact/);
    const text = run(['status']);
    assert.equal(text.status, 0, text.stderr);
    assert.match(text.stdout, /Inbound: your access to the peer/);
    assert.match(text.stdout, /Warning:.*expired/);
    assert.match(text.stdout, /2000-01-01 00:00 UTC/);
    assert.doesNotMatch(text.stdout, /T00:00:00/);
    assert.match(text.stdout, /Owner approval: none installed/);
    assert.match(text.stdout, /run: courier pair renew alice/);
    assert.equal(run(['status', '--peer', 'unknown', '--json']).status, 1);
    assert.equal(run(['status', '--peer=']).status, 2);
    assert.equal(run(['status', '--peer', 'alice', '--peer', 'alice']).status, 2);
    assert.equal(fs.readFileSync(file, 'utf8'), snapshot);
    assert.deepEqual(fs.readdirSync(home), ['profile.json']);
  } finally { fs.rmSync(home, { recursive: true, force: true }); }
});

test('CLI status shows the owner grant end and its renewal lease offline, never the grant or lease authority', () => {
  const home = fs.mkdtempSync(path.join(os.tmpdir(), 'courier-status-owner-'));
  try {
    const profile = { version: 3, status: 'ready', courierDid: 'did:key:synthetic',
      host: 'https://must-not-contact.invalid', openkeyHost: 'https://must-not-contact.invalid', peers: {} };
    fs.writeFileSync(path.join(home, 'profile.json'), JSON.stringify(profile), { mode: 0o600 });
    const leaseEnd = new Date(Date.now() + 150 * 86_400_000).toISOString();
    const signedEnd = new Date(Date.now() - 86_400_000).toISOString();
    fs.writeFileSync(path.join(home, 'grant.json'), JSON.stringify({ v: 1, delegationHeader: { Authorization: 'Bearer PRIVATE_GRANT' },
      delegationCid: 'PRIVATE_CID', siwe: 'PRIVATE_SIWE', expiresAt: signedEnd,
      renewal: { version: 1, approvedLeaseLifetimeSeconds: 180 * 86_400, approvedAt: signedEnd,
        receipt: { originalCid: 'PRIVATE_CID', leaseCid: 'PRIVATE_LEASE_CID', leaseAuthorization: 'PRIVATE_LEASE', leaseExpiresAt: leaseEnd } } }), { mode: 0o600 });
    const before = fs.readdirSync(home).sort();
    const grantBytes = fs.readFileSync(path.join(home, 'grant.json'), 'utf8');
    const entry = new URL('./support/legacy-cli.mjs', import.meta.url).href;
    const script = `globalThis.fetch = () => { throw new Error('NETWORK_FORBIDDEN'); };
      const { legacyMain: main } = await import(${JSON.stringify(entry)});
      process.exitCode = await main(JSON.parse(process.argv[1]));`;
    const run = argv => spawnSync(process.execPath, ['--input-type=module', '-e', script, JSON.stringify(argv)], {
      env: { ...process.env, COURIER_HOME: home }, encoding: 'utf8', timeout: 20000,
    });
    const json = run(['status', '--json']);
    assert.equal(json.status, 0, json.stderr);
    const { owner } = JSON.parse(json.stdout);
    assert.equal(owner.grant, 'renewing');
    assert.equal(owner.grantExpiresAt, signedEnd);
    assert.equal(owner.renewsUntil, leaseEnd);
    assert.equal(owner.leaseDays, 180);
    assert.ok(owner.remainingDays >= 149 && owner.remainingDays <= 150);
    assert.doesNotMatch(json.stdout, /PRIVATE_|leaseAuthorization|delegationCid|Authorization/);
    const text = run(['status']);
    assert.equal(text.status, 0, text.stderr);
    assert.match(text.stdout, /Owner approval: renewing \(grant ends .* UTC, renews automatically until .* UTC; 1(49|50)(\.\d)? days left\)/);
    assert.doesNotMatch(text.stdout, /PRIVATE_/);
    assert.deepEqual(fs.readdirSync(home).sort(), before);
    assert.equal(fs.readFileSync(path.join(home, 'grant.json'), 'utf8'), grantBytes);
  } finally { fs.rmSync(home, { recursive: true, force: true }); }
});

function runStatus(home) {
  const entry = new URL('../dist/main.js', import.meta.url).href;
  const script = `globalThis.fetch = () => { throw new Error('NETWORK_FORBIDDEN'); };
    const { main } = await import(${JSON.stringify(entry)});
    process.exitCode = await main(['status']);`;
  return spawnSync(process.execPath, ['--input-type=module', '-e', script], {
    env: { ...process.env, COURIER_HOME: home }, encoding: 'utf8', timeout: 20000,
  });
}
const ACCOUNT = 'did:pkh:eip155:1:0x1111111111111111111111111111111111111111';
const SPACE = 'tinycloud:pkh:eip155:1:0x1111111111111111111111111111111111111111:agents';
function grantFile(profDir) {
  fs.writeFileSync(path.join(profDir, 'grant.json'), JSON.stringify({
    delegationHeader: { Authorization: 'Bearer PRIVATE_GRANT' }, delegationCid: 'PRIVATE_CID', spaceId: SPACE,
    address: '0x1111111111111111111111111111111111111111', chainId: 1, siwe: 'x', signature: '0xsig',
    verificationMethod: 'did:key:z6MkmSyntheticSession#z6MkmSyntheticSession',
    expiresAt: new Date(Date.now() + 86_400_000).toISOString(), ownerDid: ACCOUNT,
    agentId: 'did:key:z6MkmSyntheticSession', sessionDid: 'did:key:z6MkmSyntheticSession',
  }), { mode: 0o600 });
}

test('Courier status works offline through main() without touching network', () => {
  const home = fs.mkdtempSync(path.join(os.tmpdir(), 'courier-mls-status-'));
  try {
    const profDir = path.join(home, 'profiles', 'default');
    fs.mkdirSync(profDir, { recursive: true, mode: 0o700 });
    fs.writeFileSync(path.join(profDir, 'profile.json'), JSON.stringify({
      v: 2, name: 'default', host: 'https://must-not-contact.invalid', openkeyHost: 'https://must-not-contact.invalid',
      agentId: 'did:key:z6MkmSyntheticSession', sessionDid: 'did:key:z6MkmSyntheticSession', kind: 'manager',
      account: ACCOUNT, spaceId: SPACE,
    }), { mode: 0o600 });
    grantFile(profDir);
    const res = runStatus(home);
    assert.equal(res.status, 0, res.stderr);
    const out = JSON.parse(res.stdout);
    assert.equal(out.state, 'active');
    assert.equal(out.kind, 'manager');
    assert.equal(out.account, ACCOUNT);
    assert.doesNotMatch(res.stdout, /PRIVATE_GRANT/);
  } finally { fs.rmSync(home, { recursive: true, force: true }); }
});

test('a profile from an older Courier gets one line that resets it', () => {
  const home = fs.mkdtempSync(path.join(os.tmpdir(), 'courier-mls-status-'));
  try {
    const profDir = path.join(home, 'profiles', 'default');
    fs.mkdirSync(profDir, { recursive: true, mode: 0o700 });
    fs.writeFileSync(path.join(profDir, 'profile.json'), JSON.stringify({
      v: 1, name: 'default', host: 'https://must-not-contact.invalid', openkeyHost: 'https://must-not-contact.invalid',
      agentId: 'did:key:z6MkmSyntheticDevice', sessionDid: 'did:key:z6MkmSyntheticSession', enrollmentMode: 'owner', ownerDid: ACCOUNT, spaceId: SPACE,
    }), { mode: 0o600 });
    grantFile(profDir);
    const res = runStatus(home);
    assert.equal(res.status, 3, res.stderr);
    const lines = res.stderr.trim().split('\n');
    assert.equal(lines.length, 1, res.stderr);
    assert.match(lines[0], /older Courier version/);
    assert.match(lines[0], /connect --profile default --reset/);
    assert.doesNotMatch(res.stderr + res.stdout, /PRIVATE_GRANT|rebind|conflict/);
  } finally { fs.rmSync(home, { recursive: true, force: true }); }
});
