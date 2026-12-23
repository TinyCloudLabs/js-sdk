import test from 'node:test';
import assert from 'node:assert/strict';
import { spawnSync } from 'node:child_process';
import { existsSync, mkdtempSync, readFileSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { fileURLToPath } from 'node:url';

const COURIER_CLI = fileURLToPath(new URL('../dist/cli.js', import.meta.url));
const TC_CLI = fileURLToPath(new URL('../../cli/dist/index.js', import.meta.url));

const DOC_FILES = [
  '../README.md',
  '../skills/courier/SKILL.md',
  '../skills/courier/start.md',
  '../../cli/README.md',
  '../../cli/skills/courier/SKILL.md',
  '../../cli/skills/courier/start.md',
];

const FORBIDDEN_REMOVED_COMMANDS = [
  /\bchannel create\b/,
  /--visibility\b/,
  /--admitter\b/,
  /\binvite\b[^\n]*--recipient\b/,
  /--ttl\b/,
  /pending-owner/,
  /\binvite --session\b/,
  /\binvite serve\b/,
  /\bsend --thread\b/,
  /\bsend <peer> --new\b/,
  /\bstart --link\b/,
  /create-and-serve/,
  /connect --owner\b/,
  /--rebind\b/,
  /\bagent add\b/,
  /\bagent (?:pause|resume)\b/,
  /\broom members\b/,
  /\bcourier (?:backup|restore)\b/,
  /\bjoin\b[^\n]*--wait\b/,
  /--credential-file\b/,
  /--person\b/,
  /--role\b/,
  /format=4\b/,
  /--wallet-proof-file\b/,
];

function runBin(binPath, args, home) {
  const {
    NODE_OPTIONS: _no,
    TC_PROFILE: _tp,
    TC_HOST: _th,
    TC_PRIVATE_KEY: _tk,
    ...ambient
  } = process.env;
  const res = spawnSync(process.execPath, [binPath, ...args], {
    encoding: 'utf8',
    timeout: 30_000,
    env: {
      ...ambient,
      CI: '1',
      TC_NO_AUTO_UPDATE: '1',
      NO_COLOR: '1',
      HOME: home,
      TC_HOME: join(home, '.tinycloud'),
      COURIER_HOME: join(home, '.courier'),
    },
  });
  return { code: res.status ?? 1, stdout: res.stdout ?? '', stderr: res.stderr ?? '' };
}

test('shipped README, CLI README, and skill guides contain zero removed commands and stay synced', () => {
  for (const rel of DOC_FILES) {
    const abs = fileURLToPath(new URL(rel, import.meta.url));
    const text = readFileSync(abs, 'utf8');
    for (const pat of FORBIDDEN_REMOVED_COMMANDS) {
      assert.equal(pat.test(text), false, `${rel} must not contain removed command matching ${pat}`);
    }
  }

  for (const file of ['SKILL.md', 'start.md']) {
    const src = readFileSync(fileURLToPath(new URL(`../skills/courier/${file}`, import.meta.url)), 'utf8');
    const mirrored = readFileSync(fileURLToPath(new URL(`../../cli/skills/courier/${file}`, import.meta.url)), 'utf8');
    assert.equal(mirrored, src, `packages/cli/skills/courier/${file} must match packages/courier/skills/courier/${file}`);
  }

  for (const rel of ['../README.md', '../skills/courier/SKILL.md', '../../cli/README.md']) {
    const text = readFileSync(fileURLToPath(new URL(rel, import.meta.url)), 'utf8');
    assert.match(text, /connect --profile owner/, `${rel} must show the owner's agent connect`);
    assert.match(text, /invite \S+ --once/, `${rel} must show a one-time link`);
    assert.match(text, /invite \S+ --for /, `${rel} must show a link for one recipient`);
    assert.match(text, /invite \S+ --anyone/, `${rel} must show a link for anyone`);
    assert.match(text, /join .*--profile guest/, `${rel} must show distinct guest profile join`);
  }

  for (const rel of ['../README.md', '../skills/courier/SKILL.md']) {
    const text = readFileSync(fileURLToPath(new URL(rel, import.meta.url)), 'utf8');
    assert.match(text, /watch --once --profile owner/, `${rel} must show watch --once --profile owner`);
    assert.match(text, /--interval/, `${rel} must document watch --interval`);
    assert.match(text, /\bready\b/, `${rel} must document watch ready event`);
    assert.match(text, /\bwake\b/, `${rel} must document watch wake event`);
    assert.match(text, /\bgrant-expired\b/, `${rel} must document watch grant-expired event`);
  }
});

test('documented unified MLS CLI guide examples work on both standalone courier and bundled tinycloud courier', (t) => {
  assert.equal(existsSync(COURIER_CLI), true, `Missing standalone CLI build at ${COURIER_CLI}`);
  assert.equal(existsSync(TC_CLI), true, `Missing bundled CLI build at ${TC_CLI}`);

  const baseRoot = process.env.COURIER_TEST_HOME || tmpdir();
  const root = mkdtempSync(join(baseRoot, 'guide-cli-'));
  t.after(() => rmSync(root, { recursive: true, force: true }));

  for (const [label, binPath, prefix] of [
    ['standalone courier', COURIER_CLI, []],
    ['bundled tinycloud courier', TC_CLI, ['courier']],
  ]) {
    const home = mkdtempSync(join(root, label.replace(/\s+/g, '-') + '-'));

    for (const helpArgs of [
      ['--help'],
      ['connect', '--help'],
      ['room', '--help'],
      ['invite', '--help'],
      ['id', '--help'],
      ['join', '--help'],
      ['credential', '--help'],
      ['send', '--help'],
      ['read', '--help'],
      ['watch', '--help'],
    ]) {
      const r = runBin(binPath, [...prefix, ...helpArgs], home);
      assert.equal(r.code, 0, `${label} ${helpArgs.join(' ')} failed: ${r.stderr}`);
      if (helpArgs[0] === 'watch') {
        assert.match(r.stdout, /--profile/);
        assert.match(r.stdout, /--interval/);
        assert.match(r.stdout, /--once/);
        assert.match(r.stdout, /ready/);
        assert.match(r.stdout, /wake/);
        assert.match(r.stdout, /grant-expired/);
      }
    }

    // The owner's agent: one approval link, then offline status
    const ownerConn = runBin(binPath, [...prefix, 'connect', '--profile', 'owner', '--host', 'https://node.example'], home);
    assert.equal(ownerConn.code, 0, `${label} owner connect failed: ${ownerConn.stderr}`);
    const ownerConnJson = JSON.parse(ownerConn.stdout.trim());
    assert.equal(ownerConnJson.state, 'awaiting-grant');
    assert.equal(ownerConnJson.profile, 'owner');
    assert.match(ownerConnJson.approvalUrl, /^https:\/\/openkey\.so\//);

    const ownerStatus = runBin(binPath, [...prefix, 'status', '--profile', 'owner'], home);
    assert.equal(ownerStatus.code, 0, ownerStatus.stderr);
    const ownerStatusJson = JSON.parse(ownerStatus.stdout.trim());
    assert.equal(ownerStatusJson.kind, 'manager');
    assert.equal(ownerStatusJson.state, 'awaiting-grant');

    // A link that no Courier version reads asks for a new invite, before anything else
    const badLink = runBin(binPath, [...prefix, 'join', 'https://courier.tinycloud.xyz/c/invalid#not-an-invite', '--consent', '--profile', 'guest'], home);
    assert.equal(badLink.code, 3);
    assert.match(badLink.stderr, /Ask for a new invite/);

    // invite needs the person's answer: who is the link for
    const noKind = runBin(binPath, [...prefix, 'invite', 'Ops', '--profile', 'owner'], home);
    assert.equal(noKind.code, 2, `${label} invite without --once/--for/--anyone must exit 2: ${noKind.stderr}`);

    // The device id is there before connect, and stays the same
    const ids = [0, 1].map(() => runBin(binPath, [...prefix, 'id', '--profile', 'device'], home));
    for (const id of ids) assert.equal(id.code, 0, `${label} id failed: ${id.stderr}`);
    assert.match(JSON.parse(ids[0].stdout).device, /^did:key:z6Mk/);
    assert.equal(ids[1].stdout, ids[0].stdout);

    // Guest credential show on fresh profile fails cleanly pointing to credential acquire
    const credShow = runBin(binPath, [...prefix, 'credential', 'show', '--email', 'alice@example.com', '--profile', 'guest'], home);
    assert.equal(credShow.code, 1);
    assert.match(credShow.stderr, /credential\.show\.NOT_FOUND/);
    assert.match(credShow.stderr, /credential acquire/);

    // Supported profile-based watch commands parse cleanly (exit 3 awaiting-grant on unconnected profiles, not exit 2 usage)
    for (const watchArgs of [
      ['watch', '--once', '--profile', 'owner'],
      ['watch', '--once', '--interval', '5', '--profile', 'owner'],
      ['watch', '--once', '--all', '--profile', 'owner'],
      ['watch', '--once', '--wake', 'none', '--notify', 'none', '--profile', 'owner'],
    ]) {
      const w = runBin(binPath, [...prefix, ...watchArgs], home);
      assert.equal(w.code, 3, `${label} ${watchArgs.join(' ')} must exit 3 awaiting-grant, got ${w.code}: ${w.stderr}`);
    }

    // Removed legacy flags/subcommands and malformed watch flags exit 2 cleanly instead of misleading users
    for (const removed of [
      ['invite', '--session', 's1'],
      ['invite', 'serve', 'inv_1'],
      ['send', '--thread', 't1', '--text', 'hi'],
      ['send', '--channel', 'c1', '--text', 'hi'],
      ['channel', 'create', 'ops'],
      ['invite', 'c1', '--admitter', 'a1'],
      ['invite', 'c1', '--ttl', '1h'],
      ['invite', 'c1', '--recipient', 'bob@example.com'],
      ['invite', 'c1', '--person', 'bob@example.com'],
      ['invite', 'c1', '--anyone', '--role', 'agent'],
      ['invite', 'c1', '--once', '--anyone'],
      ['connect', '--owner', '--profile', 'owner'],
      ['connect', '--rebind', '--profile', 'owner'],
      ['join', 'https://courier.tinycloud.xyz/c/x#y', '--consent', '--wait', '60'],
      ['agent', 'add', 'Bot'],
      ['room', 'members', 'Ops', 'a1'],
      ['backup'],
      ['restore'],
      ['watch', '--thread', 't1'],
      ['watch', '--wake', 'sometimes', '--profile', 'bot'],
      ['watch', '--notify', 'exec', '--profile', 'bot'],
      ['watch', '--install-systemd', '--install-launchd', '--profile', 'bot'],
      ['watch', '--webhook', 'http://hooks.example.com/x', '--profile', 'bot'],
    ]) {
      const bad = runBin(binPath, [...prefix, ...removed], home);
      assert.equal(bad.code, 2, `${label} ${removed.join(' ')} must exit 2, got ${bad.code}: ${bad.stderr}`);
    }
  }
});
