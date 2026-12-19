// The visible part of an invite link says which releases read it. It is checked before anything else.
import assert from 'node:assert/strict';
import { readdirSync, readFileSync } from 'node:fs';
import test from 'node:test';
import { LINK_FORMAT, OLD_LINK_MESSAGE, buildInviteLink, compareVersions, linkMarker, linkProblem, newerLinkMessage, parseInviteLink } from '../dist/mls/v2/index.js';

const repo = new URL('../../../', import.meta.url);
const base = 'https://courier.tinycloud.xyz/join';

test('the marker sits before the # and says nothing secret', () => {
  const url = new URL(buildInviteLink({ v: 3, account: 'did:pkh:eip155:1:0x' + '1'.repeat(40), room: 'ch_1', spaceId: 's', host: 'https://node.example', inviteKey: new Uint8Array(32), metaKey: new Uint8Array(32), inviteTicket: { root: 'r' } }));
  assert.equal(url.pathname, '/join');
  assert.deepEqual([...url.searchParams.keys()], ['format', 'courier', 'cli']);
  assert.deepEqual(linkMarker(url.href), { ...LINK_FORMAT });
  assert.deepEqual(linkMarker(url.href.split('#')[0]), { ...LINK_FORMAT }, 'readable without the part after the #');
  assert.equal(linkProblem(url.href), undefined);
});

test('a link for a newer release stops with one line and the command to run', () => {
  const line = 'This invite needs @tinycloud/cli 9.1.0 or newer (Courier 8.0.0). Run: npx -y -p @tinycloud/cli@9.1.0 tinycloud courier join "<link>" --consent';
  const url = `${base}?format=3&courier=8.0.0&cli=9.1.0#v=3`;
  assert.equal(linkProblem(url, '0.15.0'), line);
  assert.equal(linkProblem(`${base}?format=4&courier=0.15.0&cli=9.1.0#v=4`), newerLinkMessage({ format: 4, courier: '0.15.0', cli: '9.1.0' }));
  assert.throws(() => parseInviteLink(url), { message: line });
  assert.ok(!/sudo|npm i/.test(line) && !line.includes('\n'));
  assert.equal(linkProblem(url, '8.0.0'), undefined);
});

test('a link without a marker, or with an older one, is from an older Courier', () => {
  for (const url of [`${base}#v=2&owner=x&claimKey=y`, `${base}#claimKey=y`, `${base}?format=2&courier=0.13.0&cli=1.25.2#x=1`, `${base}?format=3&courier=0.15.0;rm&cli=1#x=1`]) {
    assert.equal(linkProblem(url), OLD_LINK_MESSAGE);
    assert.throws(() => parseInviteLink(url), { message: OLD_LINK_MESSAGE });
  }
  assert.equal(OLD_LINK_MESSAGE, 'This link is from an older Courier version, please ask for a new invite.');
});

// The releases named in links are the ones this format first ships in, so they follow the pending changesets.
for (const [name, dir, version] of [['@tinycloud/courier', 'courier', LINK_FORMAT.courier], ['@tinycloud/cli', 'cli', LINK_FORMAT.cli]]) {
  test(`links name a ${name} release that reads them`, () => {
    const current = JSON.parse(readFileSync(new URL(`packages/${dir}/package.json`, repo), 'utf8')).version;
    if (compareVersions(current, version) >= 0) return;
    const bumps = readdirSync(new URL('.changeset/', repo)).filter((f) => f.endsWith('.md') && f !== 'README.md')
      .map((f) => new RegExp(`^["']${name}["']:\\s*(major|minor|patch)`, 'm').exec(readFileSync(new URL(`.changeset/${f}`, repo), 'utf8'))?.[1]);
    const [x, y, z] = current.split('.').map(Number);
    const next = bumps.includes('major') ? `${x + 1}.0.0` : bumps.includes('minor') ? `${x}.${y + 1}.0` : bumps.includes('patch') ? `${x}.${y}.${z + 1}` : current;
    assert.equal(version, next, `set LINK_FORMAT to the next ${name} release`);
  });
}
