// From what a person types to who the invite names: handles and names are looked up once, before the invite is signed.
import assert from 'node:assert/strict';
import { createHash } from 'node:crypto';
import test from 'node:test';
import { ed25519 } from '@noble/curves/ed25519.js';
import { RecipientError, X_LOOKUP_ORIGIN, createWalletLookup, createXHandleLookup, didKeyOf, parseRecipientInput, resolveRecipient } from '../dist/mls/v2/index.js';
import { wallet } from './support-v2.mjs';

const code = (c, message) => (e) => { assert.ok(e instanceof RecipientError, String(e)); assert.equal(e.code, c, e.message); if (message) assert.match(e.message, message); return true; };
const ADDRESS = '0x52908400098527886E0F7030069857D2E4169EE7', LOWER = ADDRESS.toLowerCase();

test('what was typed says which kind of recipient it is', () => {
  const device = didKeyOf(ed25519.getPublicKey(ed25519.utils.randomSecretKey()));
  const cases = [
    [' Bob@Example.com ', { kind: 'email', value: 'bob@example.com' }],
    ['@Alice_1', { kind: 'x-handle', handle: 'Alice_1' }], ['x:@alice', { kind: 'x-handle', handle: 'alice' }], ['x:alice', { kind: 'x-handle', handle: 'alice' }],
    ['x:1234567890', { kind: 'x', value: '1234567890' }], ['X:44196397', { kind: 'x', value: '44196397' }],
    [LOWER, { kind: 'wallet', value: `did:pkh:eip155:1:${LOWER}` }], [`did:pkh:eip155:8453:${LOWER}`, { kind: 'wallet', value: `did:pkh:eip155:1:${LOWER}` }],
    ['0x' + ADDRESS.slice(2).toUpperCase(), { kind: 'wallet', value: `did:pkh:eip155:1:${LOWER}` }],
    ['Vitalik.ETH', { kind: 'ens', name: 'vitalik.eth' }], ['pay.alice.eth', { kind: 'ens', name: 'pay.alice.eth' }],
    [device, { kind: 'did', value: device }],
    // Digits after an @ are a handle of digits.
    ['@12345', { kind: 'x-handle', handle: '12345' }],
  ];
  for (const [typed, expected] of cases) assert.deepEqual(parseRecipientInput(typed), expected, typed);
});

test('something that is not clear is asked again, and never guessed', () => {
  const cases = [
    ['', 'recipient-empty'], ['  ', 'recipient-empty'], ['1234567890', 'recipient-ambiguous', /x:1234567890/], ['alice', 'recipient-unrecognised'], ['+15550100', 'recipient-unrecognised'],
    ['@sixteencharacters', 'recipient-invalid'], ['@al-ice', 'recipient-invalid'], ['x:0123', 'recipient-invalid'], ['bob@localhost', 'recipient-invalid'], ['0x1234', 'recipient-invalid'],
    [`did:pkh:solana:mainnet:${LOWER}`, 'recipient-invalid'], ['did:key:zNope', 'recipient-invalid'], ['did:web:example.com', 'recipient-unrecognised'], ['.eth', 'recipient-invalid'],
    [`0x${'0'.repeat(40)}`, 'recipient-invalid'], ['https://x.com/alice', 'recipient-unrecognised'],
  ];
  for (const [typed, c, message] of cases) assert.throws(() => parseRecipientInput(typed), code(c, message), typed);
  const checksummed = '0x5aAeb6053F3E94C9b9A09f33669435E7Ef1BeAed';
  assert.equal(parseRecipientInput(checksummed).value, `did:pkh:eip155:1:${checksummed.toLowerCase()}`);
  assert.throws(() => parseRecipientInput(checksummed.replace('E7Ef', 'e7Ef')), code('recipient-invalid', /typo/));
});

test('a looked-up recipient keeps the permanent ID or the address; the handle or name is only a label', async () => {
  const x = { lookup: async (handle) => ({ xAccountId: '1234567890', handle: handle === 'alice' ? 'Alice' : handle }) };
  const walletLookup = { resolve: async (name) => ({ name, address: ADDRESS }), isContract: async () => false };
  assert.deepEqual(await resolveRecipient('@alice', { x }), { recipient: { kind: 'x', value: '1234567890' }, label: '@Alice' });
  assert.deepEqual(await resolveRecipient('alice.eth', { wallet: walletLookup }), { recipient: { kind: 'wallet', value: `did:pkh:eip155:1:${LOWER}` }, label: 'alice.eth' });
  // Nothing is looked up for what is exact already.
  for (const typed of ['bob@example.com', 'x:1234567890']) assert.equal('label' in await resolveRecipient(typed), false);
  await assert.rejects(resolveRecipient('@alice'), code('x-unavailable'));
  await assert.rejects(resolveRecipient('alice.eth'), code('ens-unavailable'));
  await assert.rejects(resolveRecipient('@alice', { x: { lookup: async () => ({ xAccountId: '1', handle: 'mallory' }) } }), code('x-handle-not-found'));
  await assert.rejects(resolveRecipient('@alice', { x: { lookup: async () => ({ xAccountId: 1234567890, handle: 'alice' }) } }), code('x-handle-not-found'));
  await assert.rejects(resolveRecipient(LOWER, { wallet: { ...walletLookup, isContract: async () => true } }), code('wallet-contract', /is a contract/));
  assert.equal((await resolveRecipient(LOWER, { wallet: { ...walletLookup, isContract: async () => { throw new Error('down'); } } })).recipient.kind, 'wallet');
});

// ---------- the lookup service for handles ----------
/** The service as documented: a challenge, a session for the approved device, and lookups with its token. */
function witness(over = {}) {
  const calls = [], w = wallet(), seed = ed25519.utils.randomSecretKey();
  const siwe = [`${over.domain ?? 'cli.tinycloud.xyz'} wants you to sign in with your Ethereum account:`, over.lower ? w.key.address.toLowerCase() : w.key.address, '', 'Sign in', '', 'URI: did:key:z', 'Version: 1', `Chain ID: ${over.chain ?? 1}`, 'Nonce: abc'].join('\n');
  const session = { siwe, signature: '0xsig', seed }, accountDid = `did:pkh:eip155:1:${w.key.address}`;
  let tokens = 0, now = Date.parse('2030-01-01T00:00:00Z');
  const reply = (status, body, headers = {}) => new Response(typeof body === 'string' ? body : JSON.stringify(body), { status, headers });
  const fetch = async (url, init) => {
    const { origin, pathname } = new URL(url), body = JSON.parse(init.body);
    assert.equal(origin, X_LOOKUP_ORIGIN); assert.equal(init.method, 'POST'); assert.equal(init.credentials, 'omit'); assert.equal(init.redirect, 'error');
    calls.push({ path: pathname, body, auth: init.headers.authorization });
    const special = over[pathname]?.(calls.filter((c) => c.path === pathname).length, body);
    if (special) return reply(...special);
    if (pathname === '/v1/x/lookup/challenge') return reply(200, { nonce: 'a'.repeat(32), accountDid, expiresAt: new Date(now + 300_000).toISOString() });
    if (pathname === '/v1/x/lookup/session') return reply(200, { token: `t${++tokens}`, expiresAt: new Date(now + 900_000).toISOString() });
    return reply(200, { xAccountId: '1234567890', handle: 'Alice' });
  };
  return { calls, siwe, seed, accountDid, lookup: createXHandleLookup({ session, fetch, now: () => now }), later: (ms) => { now += ms; }, count: (p) => calls.filter((c) => c.path === p).length };
}
const CHALLENGE = '/v1/x/lookup/challenge', SESSION = '/v1/x/lookup/session', LOOKUP = '/v1/x/lookup';

test('a handle lookup signs in with the approval this device already has', async () => {
  const x = witness();
  assert.deepEqual(await x.lookup.lookup('alice'), { xAccountId: '1234567890', handle: 'Alice' });
  assert.deepEqual(x.calls.map((c) => c.path), [CHALLENGE, SESSION, LOOKUP]);
  assert.deepEqual(x.calls[0].body, { accountDid: x.accountDid });
  const { sessionKeySignature, ...rest } = x.calls[1].body;
  assert.deepEqual(rest, { accountDid: x.accountDid, nonce: 'a'.repeat(32), siwe: x.siwe, siweSignature: '0xsig' });
  const message = `opencredentials.x-lookup-session/v1\ndomain: cli.tinycloud.xyz\naccount: ${x.accountDid}\nnonce: ${'a'.repeat(32)}\nsiwe-sha256: ${createHash('sha256').update(x.siwe).digest('hex')}`;
  assert.ok(ed25519.verify(new Uint8Array(Buffer.from(sessionKeySignature, 'base64url')), new TextEncoder().encode(message), ed25519.getPublicKey(x.seed)));
  assert.deepEqual(x.calls[2], { path: LOOKUP, body: { handle: '@alice' }, auth: 'Bearer t1' });
});

test('the account is named in its checksummed form, however the approval wrote it', async () => {
  const x = witness({ lower: true });
  assert.equal((await x.lookup.lookup('alice')).xAccountId, '1234567890');
  assert.deepEqual(x.calls.slice(0, 2).map((c) => c.body.accountDid), [x.accountDid, x.accountDid]);
});

test('one sign-in serves several lookups until it ends', async () => {
  const x = witness();
  await Promise.all([x.lookup.lookup('alice'), x.lookup.lookup('Alice')]);
  await x.lookup.lookup('alice');
  assert.equal(x.count(SESSION), 1);
  x.later(900_000);
  await x.lookup.lookup('alice');
  assert.equal(x.count(SESSION), 2);
  assert.equal(x.calls.at(-1).auth, 'Bearer t2');
});

test('a token or a challenge that ended early is replaced once', async () => {
  const token = witness({ [LOOKUP]: (n) => n === 1 && [401, { error: 'unauthenticated' }] });
  assert.equal((await token.lookup.lookup('alice')).xAccountId, '1234567890');
  assert.equal(token.count(SESSION), 2);
  const challenge = witness({ [SESSION]: (n) => n === 1 && [401, { error: 'challenge_expired' }] });
  assert.equal((await challenge.lookup.lookup('alice')).xAccountId, '1234567890');
  const never = witness({ [LOOKUP]: () => [401, { error: 'unauthenticated' }] });
  await assert.rejects(never.lookup.lookup('alice'), code('x-sign-in'));
  assert.equal(never.count(LOOKUP), 2);
  const closed = witness({ [SESSION]: () => [401, { error: 'challenge_expired' }] });
  await assert.rejects(closed.lookup.lookup('alice'), code('x-unavailable'));
  assert.equal(closed.count(SESSION), 2);
});

test('each answer of the lookup service has its own error', async () => {
  const cases = [
    [{ [LOOKUP]: () => [404, { error: 'x_handle_not_found' }] }, 'x-handle-not-found'], [{ [LOOKUP]: () => [400, { error: 'invalid_handle' }] }, 'recipient-invalid'],
    [{ [LOOKUP]: () => [429, { error: 'account_limit_reached' }, { 'retry-after': '1200' }] }, 'x-account-limit', 1200],
    [{ [LOOKUP]: () => [429, { error: 'daily_limit_reached' }, { 'retry-after': '3600' }] }, 'x-daily-limit', 3600],
    [{ [LOOKUP]: () => [503, { error: 'lookup_unavailable' }] }, 'x-unavailable'], [{ [LOOKUP]: () => [502, 'bad gateway'] }, 'x-unavailable'],
    [{ [LOOKUP]: () => [200, { xAccountId: 1234567890, handle: 'alice' }] }, 'x-unavailable'], [{ [LOOKUP]: () => [200, { xAccountId: '1', handle: 'mallory' }] }, 'x-handle-not-found'],
    [{ [SESSION]: () => [401, { error: 'unauthenticated' }] }, 'x-sign-in'], [{ [SESSION]: () => [200, { token: '' }] }, 'x-unavailable'],
    [{ [CHALLENGE]: () => [200, { nonce: 'short', accountDid: 'did:pkh:eip155:1:0x' }] }, 'x-unavailable'], [{ chain: 8453 }, 'x-sign-in'],
  ];
  for (const [over, c, wait] of cases) await assert.rejects(witness(over).lookup.lookup('alice'), (e) => code(c)(e) && assert.equal(e.retryAfterSeconds, wait) === undefined, c);
  const offline = createXHandleLookup({ session: { siwe: witness().siwe, signature: '0x', seed: ed25519.utils.randomSecretKey() }, fetch: async () => { throw new TypeError('fetch failed'); } });
  await assert.rejects(offline.lookup('alice'), code('x-unavailable'));
});

// ---------- names and contracts ----------
const RESOLVER = '0x4976fb03c32e5b8cfe2b6ccb31c09ba78ebaba41', word = (address) => `0x${'0'.repeat(24)}${address.slice(2).toLowerCase()}`, ZERO = `0x${'0'.repeat(64)}`;
// namehash('vitalik.eth'), from EIP-137's method.
const VITALIK = 'ee6c4522aab0003e8d14cd40a6af439055fd2577951148c14b6cea9a53475835';
function ethereum({ chain = '0x1', resolver = word(RESOLVER), address = word(ADDRESS), code: bytes = '0x', error } = {}) {
  const calls = [];
  const fetch = async (_url, init) => {
    const { id, method, params } = JSON.parse(init.body);
    calls.push([method, params]);
    const answer = (result) => new Response(JSON.stringify(result && typeof result === 'object' ? { jsonrpc: '2.0', id, error: result } : { jsonrpc: '2.0', id, result }));
    if (method === 'eth_chainId') return answer(chain);
    if (error) return answer(error);
    if (method === 'eth_getCode') return answer(bytes);
    return answer(params[0].data.startsWith('0x0178b8bf') ? resolver : address);
  };
  return { calls, lookup: createWalletLookup({ fetch }) };
}

test('a .eth name is read from Ethereum once', async () => {
  const e = ethereum();
  assert.deepEqual(await e.lookup.resolve('vitalik.eth'), { address: LOWER, name: 'vitalik.eth' });
  assert.deepEqual(e.calls, [['eth_chainId', []],
    ['eth_call', [{ to: '0x00000000000c2e074ec69a0dfb2997ba6c7d2e1e', data: `0x0178b8bf${VITALIK}` }, 'latest']],
    ['eth_call', [{ to: RESOLVER, data: `0x3b3b57de${VITALIK}` }, 'latest']], ['eth_getCode', [LOWER, 'latest']]]);
});

test('a name without a wallet, and a service that does not answer, are told apart', async () => {
  for (const o of [{ resolver: ZERO }, { address: ZERO }, { address: '0x' }, { error: { code: 3, message: 'execution reverted' } }]) await assert.rejects(ethereum(o).lookup.resolve('alice.eth'), code('ens-no-wallet'));
  for (const o of [{ chain: '0x2105' }, { address: '0x1234' }, { error: { code: -32005, message: 'limit exceeded' } }]) await assert.rejects(ethereum(o).lookup.resolve('alice.eth'), code('ens-unavailable'));
  await assert.rejects(createWalletLookup({ fetch: async () => { throw new TypeError('fetch failed'); } }).resolve('alice.eth'), code('ens-unavailable'));
});

test('a contract cannot be invited; a wallet that delegates to code can', async () => {
  const contract = ethereum({ code: '0x60806040' }), delegated = ethereum({ code: `0xef0100${'ab'.repeat(20)}` });
  await assert.rejects(contract.lookup.resolve('safe.eth'), code('wallet-contract'));
  await assert.rejects(resolveRecipient(LOWER, { wallet: contract.lookup }), code('wallet-contract'));
  assert.equal((await delegated.lookup.resolve('alice.eth')).address, LOWER);
  assert.equal(await delegated.lookup.isContract(LOWER), false);
  assert.equal(await ethereum({ code: `0xef0100${'ab'.repeat(20)}00` }).lookup.isContract(LOWER), true);
});
