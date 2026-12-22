// The six-step acceptance journey, end to end against an in-memory TinyCloud node.
import assert from 'node:assert/strict';
import test from 'node:test';
import { expandPermissionEntry } from '@tinycloud/sdk-core';
import { roomManagerPermissions, webAppPermissions } from '../dist/mls/v2/preset.js';
import { setEmailVerifier } from '../dist/mls/v2/invite.js';
import * as client from '../dist/mls/v2/room.js';
import { wallet, memoryNode, newDevice, emailIssuer, openLink } from './support-v2.mjs';

const courierGrants = (perms) => perms.filter((p) => p.service === 'tinycloud.courier').map((p) => ({ path: p.path, abilities: p.actions }));

test('presets are valid manifest entries and need one approval each', () => {
  for (const preset of [roomManagerPermissions(), webAppPermissions()]) {
    for (const entry of preset) {
      // OpenKey fills {owner} with the signing account before resolving the manifest.
      const resolved = { ...entry, path: entry.path.replace('{owner}', 'did:pkh:eip155:1:0x0000000000000000000000000000000000000001') };
      assert.ok(expandPermissionEntry(resolved).length >= 1, JSON.stringify(entry));
    }
  }
  const courier = roomManagerPermissions().filter((p) => p.service === 'tinycloud.courier');
  assert.equal(courier.length, 1);
  assert.ok(!courier[0].actions.includes('room.post'), 'an agent never posts as the person');
  const web = webAppPermissions();
  assert.ok(web.some((p) => p.service === 'tinycloud.courier' && p.actions.includes('room.post')));
  assert.deepEqual(web.map((p) => p.service), ['tinycloud.courier', 'tinycloud.kv', 'tinycloud.hooks', 'tinycloud.delegation'], 'no encryption or backup entry');
  for (const preset of [roomManagerPermissions(), web]) {
    assert.deepEqual(preset.find((p) => p.service === 'tinycloud.delegation'), { service: 'tinycloud.delegation', space: 'agents', path: '', actions: ['revoke'] });
    assert.deepEqual(expandPermissionEntry(preset.find((p) => p.service === 'tinycloud.delegation')).map((p) => p.actions), [['tinycloud.delegation/revoke']]);
  }
  assert.deepEqual(web.slice(1), roomManagerPermissions().slice(1), 'storage and notifications entries match the manager');
});

test('acceptance: one signature, invite, offline join with an email code, web post as the owner, agents notified', async () => {
  const node = memoryNode();
  const owner = wallet();
  const issuer = emailIssuer();
  setEmailVerifier(issuer.verifier); // the CLI registers the pinned issuer's verifier at start-up

  // 1. A fresh agent asks for one signature (the Room Manager preset) and creates the room.
  const agentA = await newDevice();
  let signatures = 0;
  const sign = async (did, perms) => { signatures++; return owner.delegate(did, courierGrants(perms)); };
  const proofA = await sign(agentA.id, roomManagerPermissions());
  const roomA = await client.createRoom(node, agentA, { account: owner.account, room: 'launch', name: 'Launch', proof: proofA });
  assert.equal(signatures, 1);

  // 2. It asks "a specific person or anyone?" and returns a link for one email address.
  const inv = await client.invite(node, roomA, agentA, { spaceId: owner.space, host: 'https://node.example', mode: 'person', recipient: { kind: 'email', value: 'bea@example.com' } });
  assert.match(inv.url, /^https:\/\/courier\.tinycloud\.xyz\/join\?format=4&courier=0\.16\.0&cli=1\.29\.0#k=[\w-]{43}&t=[\w-]{43}&a=1\.[\w-]{27}&h=/);

  // 4. From here the first agent and the owner's browser are offline: only the guest writes.
  const writesBefore = node.writes.length;

  // 3. The second person's agent redeems the link; for a person-only link it asks for the email code.
  const agentB = await newDevice();
  const link = await openLink(node, inv.url);
  assert.equal(link.room, 'launch');
  const code = '123456'; // the person reads the code from their inbox and gives it to their agent
  const credential = code && issuer.issue('bea@example.com', agentB.id);
  const roomB = await client.joinByLink(node, agentB, link, { recipient: { kind: 'email', identifier: 'bea@example.com', credential }, recipients: { email: issuer.verifier } });
  const guestWrites = node.writes.slice(writesBefore);
  assert.ok(guestWrites.length >= 1 && guestWrites.every((k) => k.includes('/commits/')), 'the join is one External Commit by the guest');

  // 6 (listeners). Both agents listen on the room stream (node SSE hooks) and wake on new messages.
  const woke = { A: [], B: [] };
  const errors = [];
  const pending = [];
  const listen = (name, room, dev) => node.subscribe('xyz.tinycloud.courier/streams/launch/msg/', () => {
    pending.push(client.sync(node, room, { recipients: { email: issuer.verifier } }).then((got) => {
      woke[name].push(...got.map((m) => ({ body: m.body, sender: m.sender, from: m.device === dev.id ? 'self' : 'other' })));
    }, (e) => errors.push(`${name}: ${e.message}`)));
  });
  const stopA = listen('A', roomA, agentA);
  const stopB = listen('B', roomB, agentB);

  // 5. The owner posts from the web app; the message shows the owner as sender.
  const web = await newDevice();
  const webProof = await owner.delegate(web.id, courierGrants(webAppPermissions()));
  const webRoom = await client.joinAsDevice(node, web, { account: owner.account, room: 'launch', metaKey: link.metaKey, proof: webProof, postAs: webProof });
  await client.send(node, webRoom, 'Welcome, Bea');
  await Promise.all(pending);
  stopA(); stopB();
  assert.deepEqual(errors, []);
  for (const name of ['A', 'B']) {
    const msg = woke[name].find((m) => m.body === 'Welcome, Bea');
    assert.ok(msg, `agent ${name} was woken with the message`);
    assert.equal(msg.sender, owner.account, 'the owner is the sender');
  }
  assert.deepEqual([...roomA.state.members].sort(), [...webRoom.state.members].sort());
  assert.equal((await client.details(node, roomB)).name, 'Launch');
});
