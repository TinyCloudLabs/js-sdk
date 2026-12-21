// `courier join` reads the marker in the visible part of the link first: before any network call, before a profile is
// written, and before an email code or any other credential is used. Runs against the compiled package in dist.
import test from 'node:test';
import assert from 'node:assert/strict';
import { existsSync, mkdtempSync, readdirSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join, dirname } from 'node:path';
import { fileURLToPath } from 'node:url';
import { INVITE_OFF_MESSAGE, INVITE_PROBLEM_MESSAGES, LINK_FORMAT, OLD_LINK_MESSAGE, buildInviteLink, inviteBundleKey, inviteStatusKey, issueInvite, parseInviteStub } from '../dist/mls/v2/index.js';
import { MANAGER, memoryNode, newDevice, wallet } from './support-v2.mjs';

const here = dirname(fileURLToPath(import.meta.url));
const { main } = await import(join(here, '..', process.env.COURIER_AGENT_BUILD || 'dist/mls', 'v2', 'cli.js'));
const base = 'https://courier.tinycloud.xyz/join';
const FRAGMENT = '#room=ch_dummy&invite=dummy-not-a-secret';

function harness(more = {}) {
  const home = mkdtempSync(join(tmpdir(), 'join-marker-'));
  const out = [], err = [];
  const calls = { fetch: 0, node: 0, room: 0, stdin: 0, sleep: 0 };
  const deps = {
    env: { COURIER_HOME: home },
    stdout: (l) => out.push(l), stderr: (l) => err.push(l),
    // A one-time code would arrive on stdin: reading it counts as using it.
    readStdin: async () => { calls.stdin++; return '123456'; },
    fetch: async () => { calls.fetch++; throw new Error('network used'); },
    now: () => Date.now(),
    sleep: async () => { calls.sleep++; },
    nodeFactory: async () => { calls.node++; throw new Error('node used'); },
    connectRoom: async () => { calls.room++; throw new Error('room used'); },
    cliVersion: '1.29.0', ...more,
  };
  const run = async (...argv) => { out.length = 0; err.length = 0; const code = await main(argv, { prog: 'courier', deps }); return { code, out: [...out], err: [...err] }; };
  return { home, calls, run };
}

const upgrade = (cli) => `npx --prefix "$HOME" -y -p @tinycloud/cli@${cli} tinycloud courier join "$INVITATION_URL" --consent`;
const cases = [
  ['no marker (older link)', `${base}#v=2&owner=x&claimKey=y`, OLD_LINK_MESSAGE],
  ['marker without a format', `${base}?courier=0.15.0&cli=1.28.0${FRAGMENT}`, OLD_LINK_MESSAGE],
  ['a lower format', `${base}?format=2&courier=0.13.0&cli=1.25.2${FRAGMENT}`, OLD_LINK_MESSAGE],
  ['the format before this one', `${base}?format=3&courier=0.15.0&cli=1.28.0#v=3&owner=x`, OLD_LINK_MESSAGE],
  ['a newer format', `${base}?format=5&courier=0.17.0&cli=1.40.0${FRAGMENT}`, `This invite needs @tinycloud/cli 1.40.0 or newer (Courier 0.17.0). Set INVITATION_URL to the invite link, then run: ${upgrade('1.40.0')}`],
  ['a newer CLI in the same format', `${base}?format=4&courier=0.16.0&cli=1.99.0${FRAGMENT}`, `This invite needs @tinycloud/cli 1.99.0 or newer (Courier 0.16.0). Set INVITATION_URL to the invite link, then run: ${upgrade('1.99.0')}`],
];

for (const [name, link, line] of cases) {
  for (const consent of [true, false]) {
    test(`join stops on one line before any network call or code: ${name}${consent ? '' : ' (no --consent)'}`, async () => {
      const h = harness();
      try {
        const r = await h.run('join', link, ...(consent ? ['--consent'] : []), '--profile', 'guest');
        assert.equal(r.code, 3);
        assert.deepEqual(r.err, [`error[link-version]: ${line}`]);
        assert.deepEqual(r.out, []);
        assert.deepEqual(h.calls, { fetch: 0, node: 0, room: 0, stdin: 0, sleep: 0 }, 'no network, no code read');
        assert.deepEqual(existsSync(join(h.home, 'profiles')) ? readdirSync(join(h.home, 'profiles')) : [], [], 'no profile or key written');
        assert.ok(!/sudo|npm i |npm install|\bv[2-5]\b/i.test(line));
      } finally { rmSync(h.home, { recursive: true, force: true }); }
    });
  }
}

test('a link this release reads goes on to the join itself', async () => {
  const h = harness();
  try {
    const link = `${base}?format=${LINK_FORMAT.format}&courier=${LINK_FORMAT.courier}&cli=${LINK_FORMAT.cli}${FRAGMENT}`;
    const r = await h.run('join', link, '--consent', '--profile', 'guest');
    assert.ok(!r.err.some((l) => l.startsWith('error[link-version]')), 'the marker is accepted; the dummy fragment is what fails');
  } finally { rmSync(h.home, { recursive: true, force: true }); }
});

// ---------- what `join` says about the invite itself ----------
async function invited() {
  const w = wallet(), d = await newDevice();
  const { link } = await issueInvite({ seed: Buffer.from(JSON.parse(d.secret).seed, 'base64url'), proof: await w.delegate(d.id, [{ path: 'rooms/', abilities: MANAGER }]), account: w.account, room: 'ch_1', spaceId: w.space, host: 'https://node.example', metaKey: new Uint8Array(32), mode: 'anyone' });
  const url = buildInviteLink(link);
  return { url, id: parseInviteStub(url).inviteId, cid: parseInviteStub(url).ticketCid, node: memoryNode() };
}
for (const [what, arrange, code, line] of [
  ['an invite that ended', () => {}, 'inactive', INVITE_PROBLEM_MESSAGES.inactive],
  ['an invite that was turned off', (x) => { x.node.known.set(x.cid, Date.now() + 60_000); x.node.raw(inviteStatusKey(x.id), JSON.stringify({ v: 1, status: 'off', at: 1 })); }, 'inactive', INVITE_OFF_MESSAGE],
  ['an invite that is damaged', (x) => { x.node.known.set(x.cid, Date.now() + 60_000); x.node.raw(inviteBundleKey(x.id), '{}'); }, 'damaged', INVITE_PROBLEM_MESSAGES.damaged],
  ['a node that does not answer', (x) => { x.node.access = () => ({ kv: { get: async () => { throw new Error('fetch failed'); } } }); }, 'unreachable', INVITE_PROBLEM_MESSAGES.unreachable],
  ['a link that was cut short', (x) => { x.url = x.url.split('&h=')[0].slice(0, -10); }, 'damaged', INVITE_PROBLEM_MESSAGES.damaged],
]) test(`join says one plain line for ${what}, and starts no profile`, async () => {
  const x = await invited();
  arrange(x);
  const h = harness({ inviteAccess: (...a) => x.node.access(...a) });
  try {
    const r = await h.run('join', x.url, '--consent', '--profile', 'guest');
    assert.notEqual(r.code, 0);
    assert.deepEqual(r.err, [`error[${code}]: ${line}`]);
    assert.deepEqual(r.out, []);
    assert.deepEqual(h.calls, { fetch: 0, node: 0, room: 0, stdin: 0, sleep: 0 });
    assert.ok(!existsSync(join(h.home, 'profiles', 'guest', 'profile.json')));
  } finally { rmSync(h.home, { recursive: true, force: true }); }
});
