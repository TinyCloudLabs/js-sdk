import assert from 'node:assert/strict';
import fs from 'node:fs';
import { ulid } from 'ulid';
import { canonicalize } from '@tinycloud/share-envelope';
import { buildShortLink, prepareLinkRecord, signerFromJwk } from '@tinycloud/share-envelope/links';
import { legacyMain as main } from './support/legacy-cli.mjs';
import { loadProfile } from '../dist/profile.js';
import { captureStdout, homeFile, readySpace, scenario, stubSpaceProbe } from './support/approval-fixture.mjs';
import { OWNER, SPACE, identity } from './support/email-invitation-fixture.mjs';

// TC-4539: `courier join <link> --consent` sets up a fresh agent first. The node is this machine's own choice (`--host`,
// COURIER_HOST, the default), never the one the unauthenticated link names; a link that cannot be joined from here is refused
// before any key, profile or approval request exists; and re-running the same command after exit 8 resumes the one request.

const NODE = 'https://node.fixture.test';
const COURIER_LINKS = 'https://courier-links.fixture.test';

/** A signed Courier link for a synthetic invitation, served by a links API stub chained in front of the fake OpenKey. */
async function invitationLink(t, over = {}) {
  const issuer = identity(`bootstrap-issuer-${ulid()}`);
  const relay = identity(`bootstrap-relay-${ulid()}`);
  const id = ulid();
  const body = {
    type: 'courier-invitation', v: 1, id, issuer: issuer.did, host: NODE, mode: 'anyone',
    session: { sessionId: ulid(), subject: 'plan', createdAt: new Date().toISOString() },
    expiresAt: new Date(Math.floor(Date.now() / 1000) * 1000 + 3_600_000).toISOString(),
    artifact: { type: 'courier-pair', v: 0, step: 'A', from: { owner: OWNER, courier: issuer.did }, spaceId: SPACE, peer: `chat-${id}-recipient`, callMe: `chat-${id}-issuer`, issuedAt: new Date().toISOString() },
    relay: { key: { v: 1, did: relay.did, jwk: relay.jwk }, delegation: 'x' },
    ...over,
  };
  for (const [key, value] of Object.entries(body)) if (value === undefined) delete body[key];
  const prepared = await prepareLinkRecord({ type: 'courier', issuerKey: signerFromJwk(issuer.jwk), apiOrigin: COURIER_LINKS,
    expiresAt: new Date(body.expiresAt), plaintext: new TextEncoder().encode(JSON.stringify(body)) });
  const linkId = 'd'.repeat(26);
  const previous = { api: process.env.COURIER_LINKS_API_ORIGIN, origin: process.env.COURIER_LINK_ORIGIN };
  process.env.COURIER_LINKS_API_ORIGIN = COURIER_LINKS;
  process.env.COURIER_LINK_ORIGIN = COURIER_LINKS;
  const inner = globalThis.fetch;
  const nodeCalls = [];
  globalThis.fetch = async (input, init) => {
    const url = new URL(input instanceof Request ? input.url : String(input));
    if (url.origin === COURIER_LINKS && url.pathname === `/v1/links/${linkId}`) {
      return new Response(Buffer.from(prepared.record.body, 'base64url'), { status: 200, headers: {
        'content-type': 'application/octet-stream',
        'x-link-record': Buffer.from(canonicalize({ header: prepared.record.header, signature: prepared.record.signature })).toString('base64url'),
      } });
    }
    if (url.origin === NODE || url.origin === new URL(body.host).origin) {
      nodeCalls.push(url.pathname);
      throw new Error(`node contacted: ${url.origin}`);
    }
    return inner(input, init);
  };
  t.after(() => {
    globalThis.fetch = inner;
    for (const [name, value] of [['COURIER_LINKS_API_ORIGIN', previous.api], ['COURIER_LINK_ORIGIN', previous.origin]]) {
      if (value === undefined) delete process.env[name]; else process.env[name] = value;
    }
  });
  return { link: buildShortLink({ origin: COURIER_LINKS, type: 'courier', id: linkId, key: prepared.key, bodyCid: prepared.bodyCid }), body, nodeCalls };
}

const secretOf = (link) => new URLSearchParams(new URL(link).hash.slice(1)).get('k');
const nothingCreated = () => ['key.json', 'profile.json', 'approval-pending.json'].every((name) => !fs.existsSync(homeFile(name)));

scenario('join on a fresh agent sets it up on the configured node, resumes the same approval after exit 8, then joins', async ({ t, fx, errors }) => {
  const { link, nodeCalls } = await invitationLink(t);
  const join = async () => {
    const { result, stdout } = await captureStdout(() => main(['join', link, '--consent', '--host', NODE, '--timeout', '1s', '--label', 'reader']));
    return { code: result, stdout, stderr: errors.join('\n') };
  };
  const first = await join();
  assert.equal(first.code, 8, first.stderr);
  const pending = JSON.parse(first.stdout).pending;
  assert.match(pending.approvalUrl, /^https:\/\//);
  assert.equal(fx.created.length, 1);
  const profile = loadProfile();
  assert.equal(profile.host, NODE, 'the node is the configured one');
  assert.equal(profile.status, 'awaiting-grant');
  assert.equal(profile.label, 'reader');
  assert.ok(!first.stderr.includes(secretOf(link)), 'the link secret never reaches stderr');
  assert.match(first.stderr.split('\n').filter((line) => line.startsWith('Next: ')).at(-1), /this same command/);

  const second = await join();
  assert.equal(second.code, 8, second.stderr);
  assert.equal(JSON.parse(second.stdout).pending.approvalUrl, pending.approvalUrl, 'the same request resumes');
  assert.equal(fx.created.length, 1, 'no second approval request or link');
  assert.match(second.stderr, /Resuming the saved approval request/);
  assert.deepEqual(nodeCalls, [], 'no node is contacted before the agent is ready');

  stubSpaceProbe(t, readySpace);
  await fx.approve(pending.approvalUrl);
  const third = await join();
  assert.equal(fx.created.length, 1);
  assert.equal(fx.acks.length, 1, 'the approval was collected once');
  assert.equal(loadProfile().status, 'ready');
  assert.ok(!third.stdout.includes('"pending"'), third.stdout);
  // Ready: the join itself went on to the configured node (this fixture has none, so it stops there).
  assert.notEqual(third.code, 8, third.stderr);
  assert.doesNotMatch(third.stderr, /\[(?:no-profile|no-grant|no-space|setup-required)\]/, 'setup finished before the join went on');
  assert.ok(!third.stderr.includes(secretOf(link)));
});

scenario('a link naming another node is refused before any key, profile or approval request is made', async ({ t, fx, errors }) => {
  const { link } = await invitationLink(t, { host: 'https://evil.fixture.test' });
  const { result } = await captureStdout(() => main(['join', link, '--consent', '--host', NODE]));
  assert.equal(result, 1);
  assert.match(errors.join('\n'), /\[bad-invitation\].*another node/);
  assert.ok(nothingCreated());
  assert.equal(fx.created.length, 0);
});

scenario('a named invitation is refused on a fresh agent before keys or approval links are made', async ({ t, fx, errors }) => {
  const { link } = await invitationLink(t, { mode: 'named', recipient: identity(`someone-else-${ulid()}`).did });
  const { result } = await captureStdout(() => main(['start', '--link', link, '--consent', '--host', NODE]));
  assert.equal(result, 1);
  assert.match(errors.join('\n'), /\[bad-invitation\].*another agent key/);
  assert.ok(nothingCreated());
  assert.equal(fx.created.length, 0);
});

scenario('an expired link is refused before setup', async ({ t, fx, errors }) => {
  const { link } = await invitationLink(t);
  t.mock.timers.enable({ apis: ['Date'], now: Date.now() + 2 * 3_600_000 });
  const { result } = await captureStdout(() => main(['join', link, '--consent', '--host', NODE]));
  t.mock.timers.reset();
  assert.equal(result, 1);
  assert.match(errors.join('\n'), /\[(?:invite-expired|expired|gone)\]/);
  assert.ok(nothingCreated());
  assert.equal(fx.created.length, 0);
});

scenario('setup flags may repeat an existing profile but never change it; start without --link refuses them', async ({ t, errors }) => {
  const { link } = await invitationLink(t);
  const { result: pending } = await captureStdout(() => main(['join', link, '--consent', '--host', NODE, '--timeout', '1s']));
  assert.equal(pending, 8);
  const before = fs.readFileSync(homeFile('profile.json'), 'utf8');
  const { result: changed } = await captureStdout(() => main(['join', link, '--consent', '--host', 'https://other-node.fixture.test']));
  assert.equal(changed, 2);
  assert.match(errors.join('\n'), /already set up with other settings \(--host\)/);
  assert.equal(fs.readFileSync(homeFile('profile.json'), 'utf8'), before);
  const { result: start } = await captureStdout(() => main(['start', '--host', NODE]));
  assert.equal(start, 2);
  assert.match(errors.join('\n'), /--host applies only with --link/);
});
