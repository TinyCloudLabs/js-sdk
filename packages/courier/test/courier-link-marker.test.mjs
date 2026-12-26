// The visible part of an invite link says which releases read it. It is checked before anything else.
import assert from 'node:assert/strict';
import { readdirSync, readFileSync } from 'node:fs';
import test from 'node:test';
import { LINK_FORMAT, OLD_LINK_MESSAGE, buildInviteLink, compareVersions, linkMarker, linkProblem, newerLinkMessage, parseInviteStub } from '../dist/mls/v2/index.js';
import { issueInvite } from '../dist/mls/v2/invite.js';
import { MANAGER, newDevice, wallet } from './support-v2.mjs';

const repo = new URL('../../../', import.meta.url);
const base = 'https://courier.tinycloud.xyz/join';

async function sampleLink() {
  const w = wallet(), d = await newDevice();
  const { link } = await issueInvite({ seed: Buffer.from(JSON.parse(d.secret).seed, 'base64url'), proof: await w.delegate(d.id, [{ path: 'rooms/', abilities: MANAGER }]), account: w.account, room: 'ch_1', spaceId: w.space, host: 'https://node.example', metaKey: new Uint8Array(32), mode: 'anyone' });
  return buildInviteLink(link);
}

test('the marker sits before the # and says nothing secret', async () => {
  const url = new URL(await sampleLink());
  assert.equal(url.pathname, '/join');
  assert.deepEqual([...url.searchParams.keys()], ['format', 'courier', 'cli']);
  assert.deepEqual(linkMarker(url.href), { ...LINK_FORMAT });
  assert.deepEqual(linkMarker(url.href.split('#')[0]), { ...LINK_FORMAT }, 'readable without the part after the #');
  assert.equal(linkProblem(url.href), undefined);
});

test('a link for a newer release stops with one line and the command to run', () => {
  const line = 'This invite needs @tinycloud/cli 9.1.0 or newer (Courier 8.0.0). Set INVITATION_URL to the invite link, then run: npx --prefix "$HOME" -y -p @tinycloud/cli@9.1.0 tinycloud courier join "$INVITATION_URL" --consent';
  const url = `${base}?format=5&courier=8.0.0&cli=9.1.0#x=1`;
  assert.equal(linkProblem(url, '0.18.0'), line);
  assert.equal(linkProblem(`${base}?format=6&courier=0.18.0&cli=9.1.0#x=1`), newerLinkMessage({ format: 6, courier: '0.18.0', cli: '9.1.0' }));
  assert.throws(() => parseInviteStub(url), { message: line });
  assert.ok(!/sudo|npm i/.test(line) && !line.includes('\n'));
  assert.equal(linkProblem(url, '8.0.0'), undefined);
});

test('a link that names no newer CLI never points at an older release', () => {
  const latest = 'This invite needs a newer Courier. Set INVITATION_URL to the invite link, then run: npx --prefix "$HOME" -y -p @tinycloud/cli@latest tinycloud courier join "$INVITATION_URL" --consent';
  // A newer Courier but an older or equal CLI in the marker: the line names the latest CLI, never cli=1.2.3.
  for (const cli of ['1.2.3', LINK_FORMAT.cli]) {
    const url = `${base}?format=5&courier=8.0.0&cli=${cli}#x=1`;
    assert.equal(linkProblem(url, '0.18.0'), latest);
    assert.equal(linkProblem(url, '0.18.0', '1.40.0'), latest);
    assert.ok(!linkProblem(url, '0.18.0', '1.40.0').includes(`@${cli} `));
  }
  // A CLI newer than the first that reads the format, but not newer than the one running.
  assert.equal(linkProblem(`${base}?format=6&courier=0.18.0&cli=1.31.0#x=1`, '0.18.0', '1.40.0'), latest);
  // Newer than the running CLI: that release is named.
  assert.match(linkProblem(`${base}?format=5&courier=8.0.0&cli=1.41.0#x=1`, '0.18.0', '1.40.0'), /@tinycloud\/cli@1\.41\.0 tinycloud courier join "\$INVITATION_URL" --consent$/);
  // The running CLI is older than the link's: run that one.
  assert.match(linkProblem(`${base}?format=5&courier=0.18.0&cli=1.41.0#x=1`, '0.18.0', '1.40.0'), /@1\.41\.0 /);
  assert.equal(linkProblem(`${base}?format=5&courier=0.18.0&cli=1.39.0#x=1`, '0.18.0', '1.40.0'), undefined);
});

test('a link without a marker, or with an older one, is from an older Courier', () => {
  for (const url of [`${base}#v=2&owner=x&claimKey=y`, `${base}#claimKey=y`, `${base}?format=2&courier=0.13.0&cli=1.25.2#x=1`, `${base}?format=3&courier=0.15.0&cli=1.28.0#v=3&owner=x`, `${base}?format=4&courier=0.17.1&cli=1.29.4#k=x`, `${base}?format=5&courier=0.18.0;rm&cli=1#x=1`]) {
    assert.equal(linkProblem(url), OLD_LINK_MESSAGE);
    assert.throws(() => parseInviteStub(url), { message: OLD_LINK_MESSAGE });
  }
  assert.equal(OLD_LINK_MESSAGE, 'This link is from an older Courier version. Ask for a new invite.');
});

// The releases named in links are the first ones that read this format. Before a release they are the next versions
// the pending changesets make; after it, the changelogs must show them, and the named CLI must bundle a Courier that
// reads the format (a CLI already published with an older Courier would send people to a release that cannot join).
const pkg = (dir) => JSON.parse(readFileSync(new URL(`packages/${dir}/package.json`, repo), 'utf8'));
const changelog = (dir) => readFileSync(new URL(`packages/${dir}/CHANGELOG.md`, repo), 'utf8');
function nextVersion(name, current) {
  const bumps = readdirSync(new URL('.changeset/', repo)).filter((f) => f.endsWith('.md') && f !== 'README.md')
    .map((f) => new RegExp(`^["']${name}["']:\\s*(major|minor|patch)`, 'm').exec(readFileSync(new URL(`.changeset/${f}`, repo), 'utf8'))?.[1]);
  const [x, y, z] = current.split('.').map(Number);
  return bumps.includes('major') ? `${x + 1}.0.0` : bumps.includes('minor') ? `${x}.${y + 1}.0` : bumps.includes('patch') ? `${x}.${y}.${z + 1}` : current;
}
/** The text of one version's section in a changelog, or undefined when there is none. */
function section(dir, version) {
  const parts = changelog(dir).split(/^## /m);
  return parts.find((p) => p.split('\n', 1)[0].trim() === version);
}

test('links name the @tinycloud/courier release that first reads them', () => {
  const current = pkg('courier').version;
  if (compareVersions(current, LINK_FORMAT.courier) < 0) {
    assert.equal(LINK_FORMAT.courier, nextVersion('@tinycloud/courier', current), 'set LINK_FORMAT.courier to the next @tinycloud/courier release');
  } else {
    assert.ok(section('courier', LINK_FORMAT.courier), `@tinycloud/courier ${LINK_FORMAT.courier} is in the changelog`);
  }
});

test('links name an @tinycloud/cli release that bundles that Courier', () => {
  const cli = pkg('cli');
  assert.equal((cli.dependencies?.['@tinycloud/courier'] ?? cli.devDependencies?.['@tinycloud/courier']), pkg('courier').version, 'the CLI pins the Courier in this repo');
  const courierReleased = compareVersions(pkg('courier').version, LINK_FORMAT.courier) >= 0;
  if (compareVersions(cli.version, LINK_FORMAT.cli) < 0) {
    assert.equal(LINK_FORMAT.cli, nextVersion('@tinycloud/cli', cli.version), 'set LINK_FORMAT.cli to the next @tinycloud/cli release');
    if (!courierReleased) {
      assert.equal(nextVersion('@tinycloud/courier', pkg('courier').version), LINK_FORMAT.courier, 'the next CLI bundles the next Courier');
    }
    return;
  }
  // The named CLI is published: it must be the release whose changelog shows a Courier that reads the format.
  assert.ok(courierReleased, `@tinycloud/cli ${cli.version} is out but @tinycloud/courier ${LINK_FORMAT.courier} is not, so LINK_FORMAT.cli names a CLI that cannot read these links`);
  const notes = section('cli', LINK_FORMAT.cli);
  assert.ok(notes, `@tinycloud/cli ${LINK_FORMAT.cli} is in the changelog`);
  const bundled = /@tinycloud\/courier@(\d+\.\d+\.\d+)/.exec(notes)?.[1];
  assert.ok(bundled && compareVersions(bundled, LINK_FORMAT.courier) >= 0, `@tinycloud/cli ${LINK_FORMAT.cli} bundles @tinycloud/courier ${LINK_FORMAT.courier} or newer`);
});
