import { test } from 'node:test';
import assert from 'node:assert/strict';
import { spawnSync } from 'node:child_process';
import { fileURLToPath } from 'node:url';

const cli = fileURLToPath(new URL('../dist/cli.js', import.meta.url));
const run = (...args) => spawnSync(process.execPath, [cli, ...args], { encoding: 'utf8' });

test('invite and join help explain the Courier invite handoff', () => {
  for (const [args, instruction, forbidden] of [
    [['invite'], /--person <email\|did:pkh:eip155:\.\.\.>[\s\S]*--anyone[\s\S]*Ask your person first/, /invite serve|--session|--mode\b|--owner|--rebind/],
    [['join'], /credential acquire/, /invite complete|--timeout 60s/],
    [['credential'], /credential acquire --email/, /init\b/],
  ]) {
    const { status, stdout, stderr } = run(...args, '--help');
    assert.equal(status, 0, stderr);
    assert.match(stdout, instruction);
    assert.doesNotMatch(stdout, forbidden);
  }
});

test('a broken private link fails closed cleanly and never emits secrets or manual pairing hints', () => {
  const broken = 'https://courier.tinycloud.xyz/c/invalid#not-an-invite';
  const rJoin = run('join', broken, '--consent');
  assert.equal(rJoin.status, 3, rJoin.stderr);
  assert.equal(rJoin.stdout, '');
  assert.match(rJoin.stderr, /^error\[link-version\]: This link is from an older Courier version, please ask for a new invite\.\n$/);
  assert.doesNotMatch(rJoin.stderr, /not-an-invite|pair start|pair accept/);

  const rGarbage = run('join', 'not a link at all', '--consent');
  assert.notEqual(rGarbage.status, 0, rGarbage.stderr);
  assert.equal(rGarbage.stdout, '');
  assert.doesNotMatch(rGarbage.stderr, /pair start|pair accept/);

  const brokenLegacyStart = 'https://courier.tinycloud.xyz/join#not-an-invite';
  const rStart = run('start', '--link', brokenLegacyStart, '--consent');
  assert.equal(rStart.status, 1, rStart.stderr);
  assert.equal(rStart.stdout, '');
  assert.match(rStart.stderr, /\[path_grammar\]/);
  assert.doesNotMatch(rStart.stderr, /not-an-invite|pair start|pair accept/);
});
