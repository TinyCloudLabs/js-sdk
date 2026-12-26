// `courier credential acquire --x`: the text to post, the check of the post, and the credential this profile keeps.
import assert from 'node:assert/strict';
import { mkdtempSync, readdirSync, readFileSync, rmSync, statSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import test, { mock } from 'node:test';
import { selectDisclosures } from '@tinycloud/sdk-core/held-credentials';
import { parseArgs } from '../dist/args.js';
import { cmdCredential } from '../dist/credential.js';
import { StoredXCredentials } from '../dist/credential-source.js';
import { shellArg } from '../dist/program.js';
import { composeLink, postLink } from '../dist/x-proof.js';
import { generateHolderKey } from './support/witness-stub.mjs';
import { xClaims } from './support/credentials.mjs';
import { xWitness } from './support/x-witness.mjs';

const POST = 'https://x.com/alice/status/1879000000000000001';

function setup(t, w = xWitness()) {
  const home = mkdtempSync(join(tmpdir(), 'courier-x-'));
  t.after(() => rmSync(home, { recursive: true, force: true }));
  const holder = generateHolderKey(), key = { v: 1, jwk: holder.jwk, did: holder.bare, createdAt: '2026-10-20T10:00:00Z' };
  const verifyX = w.issuer.recipients['tinycloud.x-verification/v2'];
  const run = async (...argv) => {
    const out = [], err = [];
    await cmdCredential(parseArgs(argv), { home, profile: 'me', loadKey: () => key, fetch: w.fetch, verifyX, out: (s) => out.push(s), err: (s) => err.push(s) });
    return { out: JSON.parse(out.join('')), err: err.join(''), raw: out.join('') + err.join('') };
  };
  const dir = join(home, 'credentials'), files = (p) => { try { return readdirSync(dir).filter((f) => f.startsWith(p)); } catch { return []; } };
  const store = new StoredXCredentials(home, verifyX);
  return { w, home, dir, key, did: holder.bare, run, files, store, acquire: (...more) => run('acquire', '--x', '@alice', ...more) };
}
const code = (c) => (e) => { assert.equal(e.code, c, e.message); return true; };
/** Ask for the text and publish it. */
async function posted(x, url = POST) { const step = await x.acquire(); x.w.posts.set(url, step.out.text); return step; }

test('the first step prints the exact text, a link that fills it in, and the command that finishes it', async (t) => {
  const x = setup(t), { out, err, raw } = await x.acquire();
  assert.deepEqual(Object.keys(out).sort(), ['composeUrl', 'expiresAt', 'handle', 'next', 'ok', 'status', 'text']);
  assert.match(out.text, /^OpenCredentials X verification v2\nhandle: @alice\nholder: did:key:z\w+\nnonce: [\w-]+$/);
  assert.ok(out.text.includes(x.did));
  assert.equal(new URL(out.composeUrl).searchParams.get('text'), out.text);
  assert.equal(out.composeUrl, composeLink(out.text));
  assert.match(out.next, /credential acquire --x @alice --post-url <link-to-your-post> --profile me$/);
  assert.ok(err.includes(out.text) && err.includes(out.next));
  assert.equal(out.status, 'post-needed');
  const [file] = x.files('x-pending-'), saved = JSON.parse(readFileSync(join(x.dir, file), 'utf8'));
  assert.equal(statSync(join(x.dir, file)).mode & 0o777, 0o600);
  for (const secret of [saved.verifier, saved.requestId]) assert.ok(!raw.includes(secret));
});

test('asking again shows the same text while it can be used, so a post stays good', async (t) => {
  mock.timers.enable({ apis: ['Date'], now: Date.now() });
  t.after(() => mock.timers.reset());
  const x = setup(t), one = await x.acquire();
  assert.equal((await x.acquire()).out.text, one.out.text);
  assert.equal(x.w.requests.size, 1);
  mock.timers.tick(11 * 60_000);
  assert.notEqual((await x.acquire()).out.text, one.out.text);
  assert.equal(x.files('x-pending-').length, 1);
});

test('the second step keeps the credential in this profile and prints the account, not the credential', async (t) => {
  const x = setup(t);
  await posted(x);
  const { out, raw } = await x.acquire('--post-url', `${POST.replace('x.com', 'twitter.com')}?s=20`);
  assert.deepEqual([out.status, out.handle, out.xAccountId], ['acquired', 'alice', '4422']);
  assert.match(out.next, /join <invite-link> --consent --profile me$/);
  assert.deepEqual([x.files('x-pending-').length, x.files('x-credential-').length], [0, 1]);
  assert.equal(statSync(join(x.dir, x.files('x-credential-')[0])).mode & 0o777, 0o600);
  const found = x.store.find({ holderDid: x.did, xAccountId: '4422' });
  assert.equal(found.handle, 'alice');
  assert.ok(!raw.includes(found.credential.split('~')[0]));
});

test('a step that was cut short goes on from where the service stands, whichever answer was lost', async (t) => {
  for (const step of ['proof', 'holder_binding', 'holder_signature', 'issue', 'result']) {
    const x = setup(t);
    await posted(x);
    x.w.cut = step;
    await assert.rejects(x.acquire('--post-url', POST), (e) => /^credential\.(post|credential)\.OFFLINE$/.test(e.code));
    assert.equal(x.files('x-pending-').length, 1, step);
    assert.equal((await x.acquire('--post-url', POST)).out.xAccountId, '4422', step);
    assert.equal(x.w.calls.filter((c) => c === 'proof').length, 1, `the post is checked once (${step})`);
    assert.equal(x.w.calls.filter((c) => c === 'issue').length, 1, step);
  }
});

test('a post that does not match can be tried again until the service ends the request', async (t) => {
  const x = setup(t);
  x.w.tries = 2;
  await x.acquire();
  await assert.rejects(x.acquire('--post-url', POST), (e) => code('credential.post.PROOF_REJECTED')(e) && e.retry && /exactly that text/.test(e.message));
  assert.equal(x.files('x-pending-').length, 1);
  await assert.rejects(x.acquire('--post-url', POST), (e) => code('credential.post.PROOF_REJECTED')(e) && !e.retry && /Start again/.test(e.message));
  assert.equal(x.files('x-pending-').length, 0);
  await assert.rejects(x.acquire('--post-url', POST), code('credential-request-missing'));
});

test('only the link of a post by that account is sent', async (t) => {
  const x = setup(t);
  await x.acquire();
  const before = x.w.calls.length;
  for (const link of ['https://x.com/mallory/status/1', 'https://x.com/alice', 'http://x.com/alice/status/1', 'https://x.com.example/alice/status/1', 'https://user@x.com/alice/status/1', 'https://x.com:8443/alice/status/1', 'alice'])
    await assert.rejects(x.acquire('--post-url', link), code('credential.post.MALFORMED_POST_URL'), link);
  assert.equal(x.w.calls.length, before);
  assert.equal(postLink('https://mobile.twitter.com/Alice/status/12/', 'alice'), 'https://x.com/Alice/status/12');
});

test('a request that belongs to another key of this profile is not used', async (t) => {
  const x = setup(t);
  await posted(x);
  const other = generateHolderKey();
  x.key.did = other.bare; x.key.jwk = other.jwk;
  await assert.rejects(x.acquire('--post-url', POST), code('credential.session.SESSION_INVALID'));
  assert.equal(x.files('x-pending-').length, 0);
});

test('an answer that is not what was asked for is refused, and nothing is signed or kept', async (t) => {
  const change = (fn) => (a) => { const b = structuredClone(a); fn(b); return b; };
  const first = {
    challenge: change((a) => { a.statement = a.statement.replace('@alice', '@mallory'); }),
    request: change((a) => { a.next = 'proof'; }),
  };
  for (const [step, fn] of Object.entries(first)) {
    const x = setup(t, xWitness({ over: { [step]: fn } }));
    await assert.rejects(x.acquire(), code('credential.request.VERIFICATION_FAILED'), step);
    assert.equal(x.files('x-pending-').length, 0);
  }
  const bindings = {
    holder: (a) => { a.binding.holderDid = generateHolderKey().bare; },
    audience: (a) => { a.binding.audience = 'https://other.example'; },
    nonce: (a) => { a.binding.challengeNonce = 'A'.repeat(32); },
    issuer: (a) => { a.binding.issuer = 'did:web:other.example'; },
    handle: (a) => { a.binding.x.handle = 'mallory'; },
    method: (a) => { a.binding.x.verificationMethod = 'oauth2'; },
    'more fields': (a) => { a.binding.x.extra = 1; },
    bytes: (a) => { a.canonical = Buffer.from('{}').toString('base64url'); },
    domain: (a) => { a.signingDomain = 'other'; },
  };
  for (const [name, fn] of Object.entries(bindings)) {
    const x = setup(t);
    await posted(x);
    x.w.over.holder_binding = change(fn);
    await assert.rejects(x.acquire('--post-url', POST), code('credential.credential.VERIFICATION_FAILED'), name);
    assert.ok(!x.w.calls.includes('holder_signature'), name);
    assert.equal(x.files('x-credential-').length, 0);
  }
  // The credential is checked as a room checks it, and it has to be for the account and handle of this request.
  const signed = (id, claims) => (x) => x.w.issuer.x(xClaims(id, claims), x.did), another = xWitness().issuer;
  const answers = {
    subject: change((a) => { a.subject = generateHolderKey().bare; }), profile: change((a) => { a.profile = 'tinycloud.email-proof/v1'; }), 'no credential': change((a) => { delete a.credential; }),
  };
  const credentials = {
    'another account than the one signed for': signed('99'), 'another handle': signed('4422', { handle: 'mallory' }), 'an ID that is not one': signed('01'),
    'another holder': (x) => x.w.issuer.x(xClaims('4422'), generateHolderKey().bare), 'another issuer': (x) => another.x(xClaims('4422'), x.did),
    'fewer claims': (x) => selectDisclosures(x.w.issuer.x(xClaims('4422'), x.did), ['xAccountId']),
  };
  for (const [name, fn] of [...Object.entries(answers).map(([n, f]) => [n, () => f]), ...Object.entries(credentials).map(([n, f]) => [n, (x) => change((a) => { a.credential = f(x); })])]) {
    const x = setup(t);
    await posted(x);
    x.w.over.result = fn(x);
    await assert.rejects(x.acquire('--post-url', POST), code('credential.credential.VERIFICATION_FAILED'), name);
    assert.deepEqual([x.files('x-credential-').length, x.files('x-pending-').length], [0, 0], name);
  }
});

test('the account and the handle come from the signed credential, with the handle as X writes it', async (t) => {
  const x = setup(t, xWitness({ spelling: { alice: 'Alice' } }));
  let answer;
  x.w.over.result = (a) => { answer = a; return { ...a, claims: { handle: 'mallory', xAccountId: '99', xHandle: 'mallory' } }; };
  await posted(x);
  const { out } = await x.acquire('--post-url', POST);
  assert.deepEqual(answer.claims, { handle: 'alice', method: 'public_post' });
  assert.deepEqual([out.handle, out.xAccountId], ['Alice', '4422']);
  assert.equal(x.store.find({ holderDid: x.did, xAccountId: '4422' }).handle, 'Alice');
});

test('a refusal of the service says what to do, without the words of the service', async (t) => {
  const answer = (body, status) => () => new Response(JSON.stringify(body), { status });
  for (const [reply, want, words] of [
    [answer({ code: 'RATE_LIMITED', recoverable: true }, 429), 'RATE_LIMITED', /right now/],
    [answer({ code: 'UNSUPPORTED_PROFILE', recoverable: false }, 400), 'UNSUPPORTED_PROFILE', /Update Courier/],
    [answer({ code: '<b>loud</b>', message: 'secret words' }, 500), 'ISSUER_UNREADY', /refused/],
    [() => new Response('not json', { status: 200 }), 'VERIFICATION_FAILED', /unexpected/],
  ]) {
    const x = setup(t, xWitness({ over: { request: reply } }));
    await assert.rejects(x.acquire(), (e) => code(`credential.request.${want}`)(e) && words.test(e.message) && !/loud|secret/.test(e.message));
  }
});

test('an ID, something that is not a handle, or two kinds at once are usage errors', async (t) => {
  const x = setup(t);
  await assert.rejects(x.run('acquire', '--x', 'x:4422'), code('usage'));
  await assert.rejects(x.run('acquire', '--x', 'not a handle'), code('usage'));
  await assert.rejects(x.acquire('--email', 'a@example.test'), code('usage'));
  assert.deepEqual(x.w.calls, []);
});

test('show lists what this profile can use now, by handle or by ID', async (t) => {
  mock.timers.enable({ apis: ['Date'], now: Date.now() });
  t.after(() => mock.timers.reset());
  const x = setup(t);
  assert.deepEqual((await x.run('show')).out.credentials, []);
  await posted(x);
  await x.acquire('--post-url', POST);
  const all = await x.run('show');
  assert.deepEqual(all.out.credentials.map((c) => [c.kind, c.xAccountId, c.handle]), [['x', '4422', 'alice']]);
  assert.ok(!all.raw.includes('~'));
  for (const who of ['@Alice', 'x:4422']) {
    const { out, raw } = await x.run('show', '--x', who);
    assert.deepEqual([out.xAccountId, out.handle], ['4422', 'alice']);
    assert.ok(!raw.includes('~'));
  }
  await assert.rejects(x.run('show', '--x', '@bob'), (e) => /NOT_FOUND/.test(e.code));
  mock.timers.tick(11 * 60_000);
  assert.deepEqual((await x.run('show')).out.credentials, []);
  assert.equal(x.files('x-credential-').length, 0, 'one that ended is not kept');
});

test('a stored credential that was changed, or moved from another account or key, is not used', async (t) => {
  const x = setup(t);
  await posted(x);
  await x.acquire('--post-url', POST);
  const file = join(x.dir, x.files('x-credential-')[0]), good = readFileSync(file, 'utf8');
  const { credential } = JSON.parse(good), at = { holderDid: x.did };
  writeFileSync(file, JSON.stringify({ ...JSON.parse(good), credential: x.w.issuer.x(xClaims('99'), x.did) }));
  assert.throws(() => x.store.find({ ...at, xAccountId: '4422' }), code('credential-record-invalid'));
  assert.deepEqual(x.store.list(at), []);
  writeFileSync(file, JSON.stringify({ ...JSON.parse(good), credential: credential.replace(/^([^.]+\.[^.]+\.)(.)/, (_, a, b) => a + (b === 'A' ? 'B' : 'A')) }));
  assert.throws(() => x.store.find({ ...at, xAccountId: '4422' }), code('credential-record-invalid'));
  writeFileSync(file, good);
  assert.equal(x.store.list(at).length, 1);
  assert.deepEqual(x.store.list({ holderDid: generateHolderKey().bare }), []);
});

test('an argument in a printed command is quoted when a shell would read it otherwise', () => {
  for (const plain of ['qa.owner@example.test', '@alice', 'x:4422', 'a+b@example.test']) assert.equal(shellArg(plain), plain);
  assert.equal(shellArg('a b'), "'a b'");
  assert.equal(shellArg("a'$(id)`x`;b"), `'a'\\''$(id)\`x\`;b'`);
});
