import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import { test } from 'node:test';
import { CourierError } from '../dist/errors.js';
import { discoverSessions, isInaccessiblePeerError, selectedSession, sessionKey } from '../dist/guided.js';
import { k, PREFIX } from '../dist/keys.js';
import { createGuidedFixture } from './support/guided-fixture.mjs';

const root = process.env.COURIER_TEST_HOME;
assert.ok(root, 'setup-home.mjs must isolate every Courier profile');

function memoryKv(entries = {}) {
  const map = new Map(Object.entries(entries));
  return {
    async list({ prefix = '' } = {}) {
      return {
        ok: true,
        data: {
          keys: [...map.keys()].filter((key) => key.startsWith(prefix)),
        },
      };
    },
    async get(key) {
      if (!map.has(key)) {
        return { ok: false, error: { code: 'KV_NOT_FOUND', status: 404, message: 'Not found' } };
      }
      return { ok: true, data: { data: map.get(key), metadata: { etag: '"1"' } } };
    },
  };
}

let peerSeq = 1;
function makePeer(handle, overrides = {}) {
  const hexAddr = `0x${String(peerSeq++).padStart(40, '0')}`;
  return {
    handle,
    ownerDid: `did:pkh:eip155:1:${hexAddr}`,
    courierDid: `did:key:zMock${handle}`,
    spaceId: `tinycloud:pkh:eip155:1:${hexAddr}:agents`,
    theirHandleForMe: 'self-agent',
    status: 'paired',
    inbound: {
      delegation: 'stub-delegation',
      cid: `bafy-${handle}`,
      expiresAt: new Date(Date.now() + 7 * 24 * 3600 * 1000).toISOString(),
    },
    ...overrides,
  };
}

function makeProfile(peers) {
  return {
    v: 1,
    host: 'https://node.example.test',
    openkeyHost: 'https://openkey.example.test',
    courierDid: 'did:key:zMockSelf',
    ownerDid: 'did:pkh:eip155:1:0x1111111111111111111111111111111111111111',
    spaceId: 'tinycloud:pkh:eip155:1:0x1111111111111111111111111111111111111111:agents',
    selfHandle: 'self-agent',
    status: 'ready',
    peers: Object.fromEntries(peers.map((p) => [p.handle, p])),
  };
}

test('isInaccessiblePeerError isolates peer access errors and propagates own-profile grant errors', () => {
  for (const err of [
    new CourierError('peer-revoked', 'revoked'),
    new CourierError('peer-expired', 'expired'),
    new CourierError('AUTH_FORBIDDEN', 'forbidden'),
    new CourierError('AUTH_EXPIRED', 'expired'),
    new CourierError('AUTH_UNAUTHORIZED', 'unauthorized'),
    new CourierError('401', 'unauthorized'),
    new CourierError('403', 'forbidden'),
    new CourierError('KV_ERROR', 'denied', { cause: { status: 403 } }),
    Object.assign(new Error('rejected'), { cause: { status: 401, error: '{"code":"delegation_revoked"}' } }),
  ]) {
    assert.equal(isInaccessiblePeerError(err), true);
  }

  for (const err of [
    new CourierError('no-grant', 'missing own grant'),
    new CourierError('grant-expired', 'own grant expired'),
    new CourierError('profile-outdated', 'profile outdated'),
    new CourierError('bad-grant', 'bad grant'),
    new CourierError('no-space', 'no space'),
    new CourierError('NETWORK_ERROR', 'transient network failure'),
    new Error('unexpected failure'),
  ]) {
    assert.equal(isInaccessiblePeerError(err), false);
  }
});

test('discoverSessions skips locally revoked peers and isolates per-peer access errors while keeping draft and active sessions', async () => {
  const draftId = '01K00000000000000000000001';
  const activeId = '01K00000000000000000000002';
  const revokedLocalThreadId = '01K00000000000000000000003';
  const revokedRemoteThreadId = '01K00000000000000000000004';

  const selfKv = memoryKv({
    [sessionKey(draftId)]: {
      sessionId: draftId,
      subject: 'Draft session',
      createdAt: '2026-12-01T00:00:00.000Z',
    },
    // Outbound threads that still live in own KV for peers later revoked locally or remotely
    [k.threadMeta('peer-latched', revokedLocalThreadId)]: {
      threadId: revokedLocalThreadId,
      subject: 'Locally revoked thread',
      createdAt: '2026-12-01T01:00:00.000Z',
    },
    [k.threadMeta('peer-forbidden', revokedRemoteThreadId)]: {
      threadId: revokedRemoteThreadId,
      subject: 'Remotely revoked thread',
      createdAt: '2026-12-01T02:00:00.000Z',
    },
  });

  const activePeerKv = memoryKv({
    [k.threadMeta('self-agent', activeId)]: {
      threadId: activeId,
      subject: 'Active peer session',
      createdAt: '2026-12-01T03:00:00.000Z',
    },
  });

  const profile = makeProfile([
    makePeer('peer-latched', { interim: { latchedAt: '2026-12-01T00:00:00.000Z' } }),
    makePeer('peer-inbound-refused', { interim: { inboundRefusedAt: '2026-12-01T00:00:00.000Z' } }),
    makePeer('peer-revoked-throw'),
    makePeer('peer-expired-throw'),
    makePeer('peer-forbidden'),
    makePeer('peer-auth-expired'),
    makePeer('peer-http-401'),
    makePeer('peer-http-403'),
    makePeer('peer-active'),
  ]);

  const queriedPeers = [];
  const kvFor = async (peer) => {
    queriedPeers.push(peer.handle);
    switch (peer.handle) {
      case 'peer-revoked-throw':
        throw new CourierError('peer-revoked', 'revoked');
      case 'peer-expired-throw':
        throw new CourierError('peer-expired', 'expired');
      case 'peer-forbidden':
        throw new CourierError('AUTH_FORBIDDEN', 'forbidden');
      case 'peer-auth-expired':
        throw new CourierError('AUTH_EXPIRED', 'auth expired');
      case 'peer-http-401':
        throw new CourierError('KV_ERROR', 'unauthorized', { cause: { status: 401 } });
      case 'peer-http-403':
        throw new CourierError('KV_ERROR', 'forbidden', { cause: { meta: { status: 403 } } });
      case 'peer-active':
        return activePeerKv;
      default:
        throw new Error(`unexpected kvFor call for ${peer.handle}`);
    }
  };

  const node = { kv: selfKv };
  const sessions = await discoverSessions(node, profile, { kvFor });

  // Locally revoked peers must be skipped without calling kvFor
  assert.equal(queriedPeers.includes('peer-latched'), false);
  assert.equal(queriedPeers.includes('peer-inbound-refused'), false);

  // Only active and draft sessions survive; revoked peers' threads are excluded
  assert.deepEqual(
    sessions.map((s) => ({ sessionId: s.sessionId, peer: s.peer, subject: s.subject })),
    [
      { sessionId: activeId, peer: 'peer-active', subject: 'Active peer session' },
      { sessionId: draftId, peer: undefined, subject: 'Draft session' },
    ],
  );

  // selectedSession succeeds for valid draft and active paired sessions
  const pickedDraft = await selectedSession(node, profile, draftId, undefined, { kvFor });
  assert.equal(pickedDraft.sessionId, draftId);
  const pickedActive = await selectedSession(node, profile, activeId, 'peer-active', { kvFor });
  assert.equal(pickedActive.sessionId, activeId);
  assert.equal(pickedActive.peer, 'peer-active');

  // selectedSession fails closed (session-not-found) when explicitly targeting a revoked peer
  await assert.rejects(
    () => selectedSession(node, profile, revokedLocalThreadId, 'peer-latched', { kvFor }),
    (err) => err instanceof CourierError && err.code === 'session-not-found',
  );
  await assert.rejects(
    () => selectedSession(node, profile, revokedRemoteThreadId, 'peer-forbidden', { kvFor }),
    (err) => err instanceof CourierError && err.code === 'session-not-found',
  );
});

test('discoverSessions excludes superseded paired drafts identically for locally latched and remotely revoked peers while keeping unpaired drafts', async () => {
  const unpairedDraftId = '01K00000000000000000000010';
  const localPairedDraftId = '01K00000000000000000000011';
  const remotePairedDraftId = '01K00000000000000000000012';
  const invalidMetaDraftId = '01K00000000000000000000013';

  const selfKv = memoryKv({
    [sessionKey(unpairedDraftId)]: {
      sessionId: unpairedDraftId,
      subject: 'Genuine unpaired draft',
      createdAt: '2026-12-01T00:00:00.000Z',
    },
    [sessionKey(localPairedDraftId)]: {
      sessionId: localPairedDraftId,
      subject: 'Draft superseded by locally latched peer thread',
      createdAt: '2026-12-01T01:00:00.000Z',
    },
    [k.threadMeta('peer-latched', localPairedDraftId)]: {
      threadId: localPairedDraftId,
      subject: 'Draft superseded by locally latched peer thread',
      createdAt: '2026-12-01T01:05:00.000Z',
    },
    [sessionKey(remotePairedDraftId)]: {
      sessionId: remotePairedDraftId,
      subject: 'Draft superseded by remotely revoked peer thread',
      createdAt: '2026-12-01T02:00:00.000Z',
    },
    [k.threadMeta('peer-revoked-remote', remotePairedDraftId)]: {
      threadId: remotePairedDraftId,
      subject: 'Draft superseded by remotely revoked peer thread',
      createdAt: '2026-12-01T02:05:00.000Z',
    },
    [sessionKey(invalidMetaDraftId)]: {
      sessionId: invalidMetaDraftId,
      subject: 'Draft with invalid peer meta must remain intact',
      createdAt: '2026-12-01T03:00:00.000Z',
    },
    // Corrupted/mismatched meta.json must NOT delete the valid draft
    [k.threadMeta('peer-latched', invalidMetaDraftId)]: {
      threadId: 'WRONG-ID',
      subject: 'Invalid meta',
      createdAt: '2026-12-01T03:05:00.000Z',
    },
  });

  const profile = makeProfile([
    makePeer('peer-latched', { interim: { latchedAt: '2026-12-01T00:00:00.000Z' } }),
    makePeer('peer-revoked-remote'),
  ]);

  const kvFor = async (peer) => {
    if (peer.handle === 'peer-revoked-remote') {
      throw new CourierError('peer-revoked', 'revoked remotely');
    }
    throw new Error(`unexpected kvFor call for ${peer.handle}`);
  };

  const node = { kv: selfKv };
  const sessions = await discoverSessions(node, profile, { kvFor });

  // Both superseded paired drafts (locally latched and remotely revoked) are excluded identically;
  // genuine unpaired drafts and drafts with invalid peer meta remain visible.
  assert.deepEqual(
    sessions.map((s) => ({ sessionId: s.sessionId, peer: s.peer, subject: s.subject })),
    [
      { sessionId: invalidMetaDraftId, peer: undefined, subject: 'Draft with invalid peer meta must remain intact' },
      { sessionId: unpairedDraftId, peer: undefined, subject: 'Genuine unpaired draft' },
    ],
  );
});

test('discoverSessions propagates own-profile and own-grant failures', async () => {
  const selfKv = memoryKv({});
  const profile = makeProfile([makePeer('peer-alpha')]);
  const node = { kv: selfKv };

  for (const code of ['no-grant', 'grant-expired', 'profile-outdated']) {
    await assert.rejects(
      () => discoverSessions(node, profile, {
        kvFor: async () => {
          throw new CourierError(code, `own profile error: ${code}`);
        },
      }),
      (err) => err instanceof CourierError && err.code === code,
    );
  }
});

test('CLI start --new, start, and invite --session succeed with revoked peers and fail closed on --peer <revokedPeer>', async () => {
  const fixture = await createGuidedFixture(path.join(root, 'guided-revoked-peer-cli'), process.env.COURIER_CLI);
  try {
    const agent = await fixture.home('agent-one');

    // Inject two broken peers into the profile: one locally latched, one with expired inbound delegation
    const profilePath = path.join(agent.home, 'profile.json');
    const saved = JSON.parse(fs.readFileSync(profilePath, 'utf8'));
    saved.peers['peer-revoked-local'] = makePeer('peer-revoked-local', {
      interim: { latchedAt: '2026-12-01T00:00:00.000Z' },
    });
    saved.peers['peer-expired-remote'] = makePeer('peer-expired-remote', {
      inbound: {
        delegation: 'invalid-expired-delegation',
        cid: 'bafy-expired',
        expiresAt: '2020-01-01T00:00:00.000Z',
      },
    });
    fs.writeFileSync(profilePath, JSON.stringify(saved, null, 2), { mode: 0o600 });

    // 1. `courier start --new <subject>` creates a new draft session directly without scanning remote peers
    const reqCountBeforeNew = fixture.requests.length;
    const created = await fixture.run(agent, ['start', '--new', 'Fresh subject with revoked peer']);
    assert.equal(created.status, 'active');
    assert.equal(created.session.subject, 'Fresh subject with revoked peer');
    const draftId = created.session.sessionId;
    const requestsDuringNew = fixture.requests.slice(reqCountBeforeNew);
    // Must not issue any /delegate activation or list call on a peer space
    assert.equal(requestsDuringNew.some((r) => r.route === 'delegate'), false);
    assert.equal(
      requestsDuringNew.some((r) => {
        const keys = Object.keys(r.payload?.att ?? {});
        return keys.some((resource) => !resource.startsWith(agent.profile.spaceId));
      }),
      false,
    );

    // 2. `courier start` (no flags) discovers the valid draft session despite revoked/expired peers
    const discovered = await fixture.run(agent, ['start']);
    assert.equal(discovered.status, 'choose-session');
    assert.equal(discovered.sessions.length, 1);
    assert.equal(discovered.sessions[0].sessionId, draftId);

    // 3. `courier start --session <draftId>` succeeds cleanly despite revoked/expired peers
    const resumed = await fixture.run(agent, ['start', '--session', draftId]);
    assert.equal(resumed.status, 'active');
    assert.equal(resumed.session.sessionId, draftId);

    // 4. `courier invite --session <draftId> --mode anyone --consent --wait 1` prints link + [invite-pending] despite revoked/expired peers
    const invited = await fixture.launch(agent, ['invite', '--session', draftId, '--mode', 'anyone', '--consent', '--wait', '1']).done;
    assert.equal(invited.code, 1, `expected invite --wait 1 to exit 1 with [invite-pending], stderr: ${invited.stderr}`);
    assert.match(invited.stderr, /\[invite-pending\]/);
    const inviteOut = JSON.parse(invited.stdout);
    assert.ok(inviteOut.link && inviteOut.invitationId, 'expected invitation link and ID');

    // 5. Explicitly targeting `--peer <revokedPeer>` fails closed with session-not-found
    const targetedRevoked = await fixture.launch(agent, [
      'invite',
      '--session',
      draftId,
      '--peer',
      'peer-revoked-local',
      '--mode',
      'anyone',
      '--consent',
      '--wait',
      '1',
    ]).done;
    assert.notEqual(targetedRevoked.code, 0);
    assert.match(targetedRevoked.stderr, /\[session-not-found\]/);
  } finally {
    await fixture.close();
  }
});
