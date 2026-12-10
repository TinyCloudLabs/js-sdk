// TC-4595 (courier#5): `courier task --artifact` read every file as UTF-8, so a binary file was silently corrupted
// (each invalid byte became U+FFFD) and published as a "completed" text/markdown artifact. Artifacts are now
// validated UTF-8 text within a size cap, typed by extension, and the task is checked against the 8 MiB task value cap
// before any write. Anything else fails closed and points to `tinycloud share`.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { spawnSync } from 'node:child_process';
import { fileURLToPath } from 'node:url';
import { publishTask } from '../dist/commands.js';
import {
  assertTaskFitsLimit, inferTextMediaType, MAX_ARTIFACT_BYTES, readTaskArtifact, validateTextArtifactBuffer,
} from '../dist/artifact.js';
import { CourierError } from '../dist/errors.js';
import { TASK_VALUE_BYTES } from '../dist/store.js';
import { memoryKv } from './memory-kv.mjs';

const CLI = fileURLToPath(new URL('../dist/cli.js', import.meta.url));
const profile = { ownerDid: 'did:pkh:eip155:1:0x01', courierDid: 'did:key:z6MkAgentA', spaceId: 'space-a', label: 'A', peers: {} };
const THREAD = '01J00000000000000000000001';
const COMPLETED = 'TASK_STATE_COMPLETED';

// Miller's repro: a PDF header, eight bytes that are never valid UTF-8 (and not NUL), and an ASCII tail.
const PDF_22 = Buffer.concat([Buffer.from('%PDF-1.4\n%'), Buffer.from([0x80, 0x81, 0xc0, 0xc1, 0xf5, 0xf8, 0xfe, 0xff]), Buffer.from('\n1 0')]);

function scratch(t) {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'courier-artifacts-'));
  t.after(() => fs.rmSync(dir, { recursive: true, force: true }));
  return {
    dir,
    file(name, content) {
      const f = path.join(dir, name);
      fs.writeFileSync(f, content);
      return f;
    },
  };
}

function recordingKv() {
  const kv = memoryKv();
  const puts = [];
  const put = kv.put.bind(kv);
  kv.put = async (key, value, options = {}) => { puts.push({ key, options }); return put(key, value, options); };
  return { kv, puts };
}

function runCli(args, home) {
  return spawnSync(process.execPath, [CLI, ...args], { env: { ...process.env, COURIER_HOME: home }, encoding: 'utf8', timeout: 60_000 });
}

function cliTask(t, ...extra) {
  const home = scratch(t).dir;
  return runCli(['task', 'new', '--peer', 'bob', '--thread', THREAD, '--state', 'completed', ...extra], home);
}

const courierError = (code) => (error) => {
  assert.ok(error instanceof CourierError, `expected CourierError, got ${error}`);
  assert.equal(error.code, code);
  return true;
};
const pointsToShare = (code) => (error) => courierError(code)(error) && /`tinycloud share`/.test(error.message);

async function rejectsWithoutWrites(input, code, kvSetup) {
  const { kv, puts } = recordingKv();
  if (kvSetup) await kvSetup(kv);
  const before = puts.length;
  await assert.rejects(publishTask({ kv }, profile, 'bob', { taskId: 'T1', threadId: THREAD, state: COMPLETED, ...input }), pointsToShare(code));
  assert.equal(puts.length - before, 0, 'no kv.put on a rejected task');
}

test("Miller's 22-byte PDF is rejected as binary, not published as mangled text", async (t) => {
  assert.equal(PDF_22.length, 22);
  assert.ok(!PDF_22.includes(0));
  const lossy = PDF_22.toString('utf8');
  assert.equal(Buffer.byteLength(lossy, 'utf8'), 38);
  assert.equal([...lossy].filter((c) => c === '�').length, 8);

  const pdf = scratch(t).file('report.pdf', PDF_22);
  assert.throws(() => readTaskArtifact(pdf), pointsToShare('binary-artifact'));
  await rejectsWithoutWrites({ artifactPaths: [pdf] }, 'binary-artifact');

  const result = cliTask(t, '--artifact', pdf);
  assert.equal(result.status, 1, result.stderr);
  assert.match(result.stderr, /\[binary-artifact\]/);
  assert.match(result.stderr, /`tinycloud share`/);
  assert.equal(result.stdout, '');
});

test('a NUL byte in otherwise valid UTF-8 is rejected as binary', async (t) => {
  const raw = Buffer.from('hello\0world');
  // The strict decoder alone would accept it: U+0000 is valid UTF-8.
  assert.equal(new TextDecoder('utf-8', { fatal: true }).decode(raw), 'hello\0world');
  assert.throws(() => validateTextArtifactBuffer(raw, 'nul.txt'), pointsToShare('binary-artifact'));
  const f = scratch(t).file('nul.txt', raw);
  assert.throws(() => readTaskArtifact(f), pointsToShare('binary-artifact'));
  await rejectsWithoutWrites({ artifactPaths: [f] }, 'binary-artifact');
});

test('one artifact over MAX_ARTIFACT_BYTES is rejected before it is read', async (t) => {
  assert.ok(MAX_ARTIFACT_BYTES < TASK_VALUE_BYTES);
  const f = scratch(t).file('big.txt', Buffer.alloc(MAX_ARTIFACT_BYTES + 1, 0x61));
  assert.throws(() => readTaskArtifact(f), pointsToShare('too-large'));
  assert.throws(() => validateTextArtifactBuffer(Buffer.alloc(11, 0x61), 'b.txt', 10), pointsToShare('too-large'));
  await rejectsWithoutWrites({ artifactPaths: [f] }, 'too-large');

  const result = cliTask(t, '--artifact', f);
  assert.equal(result.status, 1, result.stderr);
  assert.match(result.stderr, /\[too-large\]/);
  assert.match(result.stderr, /`tinycloud share`/);
});

test('artifacts that together exceed the 8 MiB task cap are rejected', async (t) => {
  const s = scratch(t);
  const three = Buffer.alloc(3 * 1024 * 1024, 0x62);
  const paths = ['a.txt', 'b.txt', 'c.txt'].map((n) => s.file(n, three));
  await rejectsWithoutWrites({ artifactPaths: paths }, 'too-large');

  const result = cliTask(t, ...paths.flatMap((p) => ['--artifact', p]));
  assert.equal(result.status, 1, result.stderr);
  assert.match(result.stderr, /\[too-large\]/);
  assert.match(result.stderr, /`tinycloud share`/);
});

test('appending to an existing task that would pass 8 MiB is rejected and leaves it unchanged', async (t) => {
  const f = scratch(t).file('more.md', Buffer.alloc(3 * 1024 * 1024, 0x63));
  const { kv } = recordingKv();
  const first = await publishTask({ kv }, profile, 'bob', {
    taskId: 'T1', threadId: THREAD, state: 'TASK_STATE_WORKING',
    artifacts: [{ artifactId: 'base', name: 'base.txt', parts: [{ text: 'x'.repeat(6 * 1024 * 1024), mediaType: 'text/plain' }] }],
  });
  assert.equal(first.updated, false);
  const [key] = kv.rows.keys();
  const stored = kv.rows.get(key);
  await rejectsWithoutWrites({ artifactPaths: [f] }, 'too-large', async (target) => { target.rows.set(key, structuredClone(stored)); });
  // The task fits without the appended artifact.
  assert.doesNotThrow(() => assertTaskFitsLimit(stored.value));
  assert.throws(() => assertTaskFitsLimit(stored.value, 1024), pointsToShare('too-large'));
});

test('mediaType is inferred from the extension, defaulting to text/plain', () => {
  const cases = {
    'a.md': 'text/markdown', 'a.markdown': 'text/markdown', 'a.txt': 'text/plain', 'a.json': 'application/json',
    'a.csv': 'text/csv', 'a.html': 'text/html', 'a.yaml': 'application/yaml', 'a.yml': 'application/yaml',
    'a.ts': 'text/typescript', 'a.js': 'text/javascript', 'a.xml': 'application/xml', 'a.svg': 'image/svg+xml',
    'DATA.JSON': 'application/json', 'dir/README': 'text/plain', 'script.py': 'text/plain',
    '.md': 'text/plain', 'a.constructor': 'text/plain',
  };
  for (const [file, type] of Object.entries(cases)) assert.equal(inferTextMediaType(file), type, file);
});

test('valid UTF-8 text artifacts publish intact with their inferred mediaType', async (t) => {
  const s = scratch(t);
  const unicode = 'café 日本語 🚀 naïve\n';
  const replacementChar = Buffer.from([0x61, 0xef, 0xbf, 0xbd, 0x62]); // a literal U+FFFD is valid UTF-8
  const files = [s.file('notes.md', unicode), s.file('empty.json', ''), s.file('fffd.txt', replacementChar)];
  const { kv, puts } = recordingKv();
  const out = await publishTask({ kv }, profile, 'bob', { taskId: 'T1', threadId: THREAD, state: COMPLETED, artifactPaths: files });
  assert.equal(puts.length, 1);
  assert.equal(puts[0].options.ifNoneMatch, '*');
  const stored = kv.rows.get(puts[0].key).value;
  assert.deepEqual(stored, out.task);
  assert.deepEqual(stored.artifacts, [
    { artifactId: 'notes-md', name: 'notes.md', parts: [{ text: unicode, mediaType: 'text/markdown' }] },
    { artifactId: 'empty-json', name: 'empty.json', parts: [{ text: '', mediaType: 'application/json' }] },
    { artifactId: 'fffd-txt', name: 'fffd.txt', parts: [{ text: 'a�b', mediaType: 'text/plain' }] },
  ]);
  assert.equal(stored.status.state, COMPLETED);

  // An update appends and keeps provenance.
  const again = await publishTask({ kv }, profile, 'bob', { taskId: 'T1', threadId: THREAD, state: COMPLETED, artifactPaths: [s.file('more.txt', 'more')] });
  assert.equal(again.updated, true);
  assert.equal(kv.rows.get(puts[0].key).value.artifacts.length, 4);
  assert.equal(puts[1].options.ifMatch, 'e1');
});

test('a punctuation-only artifact name gets a safe artifactId', (t) => {
  const f = scratch(t).file('...', 'x');
  assert.equal(readTaskArtifact(f).artifactId, 'artifact');
});

test('a directory or a missing --artifact value is a usage error', async (t) => {
  const s = scratch(t);
  assert.throws(() => readTaskArtifact(s.dir), courierError('usage'));
  assert.throws(() => readTaskArtifact(''), courierError('usage'));

  const dir = cliTask(t, '--artifact', s.dir);
  assert.equal(dir.status, 2, dir.stderr);
  assert.match(dir.stderr, /is a directory, not a file/);

  const missing = cliTask(t, '--artifact');
  assert.equal(missing.status, 2, missing.stderr);
  assert.match(missing.stderr, /--artifact needs a file path/);
});
