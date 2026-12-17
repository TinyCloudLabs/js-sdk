// Installed service files are owner-only: their argv can carry a webhook URL.
import test from 'node:test';
import assert from 'node:assert/strict';
import { mkdtempSync, rmSync, statSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { applyPlan } from '../dist/service.js';

test('applyPlan writes the unit file 0600, also over an existing 0644 file', () => {
  const dir = mkdtempSync(join(tmpdir(), 'courier-svc-'));
  try {
    const file = join(dir, 'units', 'courier-watch.service');
    const ran = [];
    applyPlan({ file, content: '[Service]\n', commands: [{ argv: ['true'] }] }, (argv) => { ran.push(argv); return { status: 0, stderr: '' }; });
    assert.equal(statSync(file).mode & 0o777, 0o600);
    assert.deepEqual(ran, [['true']]);
    writeFileSync(file, 'old', { mode: 0o644 });
    applyPlan({ file, content: '[Service]\n', commands: [] }, () => ({ status: 0, stderr: '' }));
    assert.equal(statSync(file).mode & 0o777, 0o600);
  } finally {
    rmSync(dir, { recursive: true, force: true });
  }
});
