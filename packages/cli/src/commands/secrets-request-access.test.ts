import { expect, test } from 'bun:test';
import { mkdtemp, readdir, readFile, rm, writeFile } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { createCipheriv, createECDH, createHmac, randomBytes } from 'node:crypto';
import { NodeWasmBindings, PrivateKeySigner } from '@tinycloud/node-sdk';
import { openLinkRecord, parseLink, type LinkRecord, type OpenKeyApprovalRequestV1 } from '@tinycloud/share-envelope/links';
import { relayPublicJwkOf } from '../auth/device-auth.js';
import { REGISTRY_NOT_FOUND_BODY } from '@tinycloud/sdk-core';

const manager = 'https://secrets.tinycloud.xyz';
const requestId = 'a'.repeat(26);
const resultRef = 'r'.repeat(32);

test('starts, waits for, and collects one owner-signed approval without probing again', async () => {
  const wallet = new PrivateKeySigner(randomBytes(32).toString('hex'));
  const address = await wallet.getAddress();
  const owner = `did:pkh:eip155:1:${address}`;
  let marker: { secretRequestAccess: number; nodeOrigin: string };
  let mediaType = 'application/json';
  let record: LinkRecord | undefined;
  let delivery: { expiresAt: string; relay: object } | undefined;
  let acknowledged = false;
  let probes = 0;
  let starts = 0;
  let resumptions = 0;
  let storedLegacy = false;
  let invokeMode: 'missing' | 'legacy' | 'denied' | 'failed' = 'missing';
  const server = Bun.serve({ hostname: '127.0.0.1', port: 0, async fetch(request) {
    const path = new URL(request.url).pathname;
    if (/^\/v[12]\/locations\//.test(path)) {
      return new Response(REGISTRY_NOT_FOUND_BODY, { status: 404, headers: { 'Content-Type': 'application/json' } });
    }
    switch (path) {
      case '/request/access.json': probes++; return Response.json(marker, { headers: { 'Content-Type': mediaType } });
      case '/invoke':
        if (invokeMode === 'denied') {
          return Response.json(
            { error: 'Permission denied', resource: `tinycloud:pkh:eip155:1:${address.toLowerCase()}:secrets/kv/vault/secrets/API_KEY`, requiredAction: 'tinycloud.kv/get' },
            { status: 403 },
          );
        }
        if (invokeMode === 'failed') {
          return new Response('Internal error', { status: 500 });
        }
        return storedLegacy || invokeMode === 'legacy'
          ? Response.json({ v: 1, networkId: `urn:tinycloud:encryption:${owner}:default`, alg: 'x25519-aes256gcm/v1',
              keyVersion: 1, encryptedSymmetricKey: 'a2V5', encryptedSymmetricKeyHash: 'test-hash', ciphertext: 'dGVzdA==' })
          : new Response('Key not found', { status: 404 });
      case '/v1/links': {
        starts++;
        record = await request.json() as LinkRecord;
        return Response.json({ id: requestId, expiresAt: record.header.expiresAt }, { status: 201 });
      }
      case `/api/approval-requests/${requestId}/result`:
        resumptions++;
        return delivery ? Response.json({ resultRef, expiresAt: delivery.expiresAt }) : new Response(null, { status: 202 });
      case `/api/approval-results/${resultRef}/fetch`:
        return Response.json({ requestId, resultRef, bodyCid: record!.header.bodyCid, ...delivery });
      case `/api/approval-results/${resultRef}/ack`: {
        const { ackId } = await request.json() as { ackId: string };
        acknowledged = true;
        return Response.json({ ackId, status: 'acknowledged' });
      }
      default: return new Response(null, { status: 404 });
    }
  } });
  const nodeOrigin = `http://localhost:${server.port}`;
  marker = { secretRequestAccess: 1, nodeOrigin };
  const home = await mkdtemp(join(tmpdir(), 'tc-request-compat-'));
  try {
    const preload = join(home, 'redirect.mjs');
    await writeFile(preload, `const send=fetch; globalThis.fetch=Object.assign((input,init)=>{
      const url=new URL(input instanceof Request ? input.url : input);
      if(url.origin===${JSON.stringify(manager)}||url.origin==='https://links.example')return send(new URL(url.pathname,process.env.TEST_SITE),init);
      if(url.origin===process.env.TEST_NODE)return send(new URL(url.pathname+url.search,process.env.TEST_SITE),init);
      if(url.hostname==='127.0.0.1')return send(input,init);
      throw new Error('test network is loopback-only');
    },{preconnect:()=>{}});`);
    const env = { PATH: process.env.PATH, HOME: home, TC_HOME: home, TEST_SITE: server.url.origin, TEST_NODE: nodeOrigin,
      TC_OPENKEY_API_HOST: server.url.origin, TC_LINKS_API_ORIGIN: 'https://links.example', TC_REGISTRY_URL: server.url.origin };
    async function run(...args: string[]) {
      const child = Bun.spawn([process.execPath, '--preload', preload, `${import.meta.dir}/../index.ts`, '--profile', 'test-agent', '--host', nodeOrigin, '--json', ...args], { env, stdout: 'pipe', stderr: 'pipe' });
      const [code, stdout, stderr] = await Promise.all([child.exited, child.stdout.text(), child.stderr.text()]);
      return { code, body: JSON.parse(stdout || 'null'), stderr };
    }
    expect((await run('init', '--name', 'test-agent', '--key-only')).code).toBe(0);
    const args = ['secrets', 'request', 'API_KEY', '--owner', owner, '--requester', 'Test Agent', '--with-access', '--timeout', '1s'];
    const capitals = nodeOrigin.replace('localhost', 'LOCALHOST');
    const first = await run(...args, '--host', `${nodeOrigin}/`);
    expect(first.code).toBe(8);
    const link = new URL(first.body.pending.approvalUrl);
    expect(link.origin).toBe(manager);
    expect(new URLSearchParams(link.hash.slice(1)).get('approval')).toMatch(/^\/a\//);
    marker = { secretRequestAccess: 0, nodeOrigin };
    const resumed = await run(...args, '--host', capitals);
    expect(resumed.code).toBe(8);
    expect(resumed.body.pending.approvalUrl).toBe(link.href);
    expect({ probes, starts }).toEqual({ probes: 1, starts: 1 });
    expect(resumptions).toBeGreaterThan(0);
    for (const alternate of [marker, { secretRequestAccess: 1, nodeOrigin: 'https://other.example' }]) {
      marker = alternate;
      const fallback = await run('secrets', 'request', 'ANOTHER_KEY', '--owner', owner, '--with-access');
      expect(fallback.code).toBe(2);
      expect(fallback.body.accessRequested).toBe(false);
      expect(new URL(fallback.body.url).hash).toBe('');
    }
    const plain = await run('secrets', 'request', 'PLAIN_KEY', '--owner', owner, '--requester', 'Test Agent');
    expect(plain.code).toBe(0);
    expect(plain.body).toEqual({ url: `${manager}/request?owner=${encodeURIComponent(owner)}&name=PLAIN_KEY&requester=Test%20Agent&v=1`, names: ['PLAIN_KEY'], owner });
    expect({ probes, starts }).toEqual({ probes: 3, starts: 1 });

    const reference = new URLSearchParams(link.hash.slice(1)).get('approval')!;
    const parsed = parseLink(`https://openkey.so${reference}`, { trustedOrigins: ['https://openkey.so'] });
    if (parsed.form !== 'short' || !record) throw new Error('test expected one signed approval link');
    const opened = await openLinkRecord(record, parsed.key);
    const requested = opened.value as unknown as OpenKeyApprovalRequestV1;
    expect(requested.nodeOrigin).toBe(nodeOrigin);
    const wasm = new NodeWasmBindings();
    const spaceId = wasm.makeSpaceId(address, 1, 'secrets');
    const keyResource = `urn:tinycloud:encryption:${owner}:default/secrets/api_key`;
    const now = Date.now();
    const delegationExpiresAt = new Date(now + 3_590_000).toISOString();
    const prepared = wasm.prepareSession({
      address, chainId: 1, spaceId, domain: 'cli.example', jwk: requested.targetPublicJwk,
      issuedAt: new Date(now - 1000).toISOString(), expirationTime: delegationExpiresAt,
      abilities: { kv: { 'vault/secrets/API_KEY': ['tinycloud.kv/get'] }, capabilities: { '': ['tinycloud.capabilities/read'] } },
      rawAbilities: { [keyResource]: ['tinycloud.encryption/decrypt'] },
    });
    const signature = await wallet.signMessage(prepared.siwe);
    const session = wasm.completeSessionSetup({ ...prepared, signature });
    const delegation = { ...session, address, chainId: 1, spaceId, ownerDid: owner,
      verificationMethod: requested.targetDid, siwe: prepared.siwe, signature };
    const ephemeral = createECDH('prime256v1');
    ephemeral.generateKeys();
    const recipient = requested.resultEncryptionPublicJwk;
    const shared = ephemeral.computeSecret(Buffer.concat([Buffer.from([4]), Buffer.from(recipient.x, 'base64url'), Buffer.from(recipient.y, 'base64url')]));
    const derived = createHmac('sha256', Buffer.from(requestId)).update(shared).digest();
    const encryptionKey = createHmac('sha256', derived).update('openkey-device-relay-v1').update(Buffer.from([1])).digest();
    const nonce = randomBytes(12);
    const cipher = createCipheriv('aes-256-gcm', encryptionKey, nonce);
    cipher.setAAD(Buffer.from(requestId));
    const result = JSON.stringify({ resultVersion: 1, requestId, requestDigest: opened.header.bodyCid, requesterDid: requested.issuer,
      ownerDid: owner, targetDid: requested.targetDid, delegationExpiresAt, delegation });
    const ciphertext = Buffer.concat([cipher.update(result), cipher.final(), cipher.getAuthTag()]).toString('base64url');
    delivery = { expiresAt: new Date(Date.now() + 600_000).toISOString(),
      relay: { version: 1, algorithm: 'ECDH-P256-A256GCM', ephemeralPublicJwk: relayPublicJwkOf(ephemeral), nonce: nonce.toString('base64url'), ciphertext } };
    const collected = await run(...args, '--host', `${capitals}/`);
    expect(collected.code).toBe(0);
    expect(collected.body.added).toEqual(expect.arrayContaining([
      expect.objectContaining({ path: 'vault/secrets/API_KEY', actions: ['tinycloud.kv/get'] }),
      expect.objectContaining({ path: keyResource, actions: ['tinycloud.encryption/decrypt'] }),
    ]));
    expect(acknowledged).toBe(true);
    const saveUrl = `${manager}/request?owner=${encodeURIComponent(owner)}&name=API_KEY&requester=Test%20Agent&v=1`;
    expect(collected.body).toMatchObject({ accessGranted: true, secretStatus: 'missing', url: saveUrl });
    const covered = await run(...args);
    expect(covered.code).toBe(0);
    expect(covered.body).toMatchObject({ changed: false, accessGranted: true, secretStatus: 'missing', url: saveUrl });
    storedLegacy = true;
    const legacy = await run(...args);
    expect(legacy.code).toBe(5);
    expect(legacy.body).toMatchObject({
      accessGranted: true,
      secretStatus: 'legacy_format',
      message: expect.stringMatching(/secrets migrate API_KEY --dry-run`.*exactly one entry.*same approval/),
    });
    expect(legacy.body.url).toBeUndefined();
    storedLegacy = false;
    invokeMode = 'denied';
    const denied = await run(...args);
    expect(denied.code).toBe(1);
    expect(denied.body).toMatchObject({
      accessGranted: false,
      secretStatus: 'unreadable',
    });
    expect(denied.body.message).not.toMatch(/Access was (?:already )?granted/i);
    expect(denied.body.url).toBeUndefined();

    invokeMode = 'failed';
    const failedRead = await run(...args);
    expect(failedRead.code).toBe(1);
    expect(failedRead.body).toMatchObject({
      accessGranted: false,
      secretStatus: 'unreadable',
    });
    expect(failedRead.body.message).not.toMatch(/Access was (?:already )?granted/i);
    invokeMode = 'missing';
    expect({ probes, starts }).toEqual({ probes: 3, starts: 1 });

    const zero = await run(...args.slice(0, -1), '0s');
    expect(zero.code).toBe(2);
    expect(zero.stderr).toContain('30s');
    expect(zero.stderr).not.toContain('wait until the approval is answered');
    const authZero = await run('auth', 'request', '--grant', '--timeout', '0s');
    expect(authZero.code).toBe(2);
    expect(authZero.stderr).toContain('wait until the approval is answered');

    marker = { secretRequestAccess: 1, nodeOrigin: nodeOrigin.replace('localhost', 'LOCALHOST') + '/' };
    const normalized = await run('secrets', 'request', 'NORMALIZED_NODE', '--owner', owner, '--with-access');
    expect(normalized.code).toBe(8);
    expect(normalized.body.pending.approvalUrl).toContain('#approval=');

    marker = { secretRequestAccess: 1, nodeOrigin };
    mediaType = 'Application/JSON; Charset=UTF-8';
    const mixedCase = await run('secrets', 'request', 'MIXED_MEDIA', '--owner', owner, '--with-access');
    expect(mixedCase.code).toBe(8);
    expect(mixedCase.body.pending.approvalUrl).toContain('#approval=');

    mediaType = 'application/jsonp';
    const nonJson = await run('secrets', 'request', 'WRONG_MEDIA', '--owner', owner, '--with-access');
    expect(nonJson.code).toBe(2);
    expect(nonJson.body.accessRequested).toBe(false);

    mediaType = 'application/json';
    for (const [name, host] of [['CAPITALS', capitals], ['BOTH', `${capitals}/`]] as const) {
      const firstWithHost = await run('secrets', 'request', name, '--owner', owner, '--with-access', '--host', host);
      expect(firstWithHost.code).toBe(8);
      expect(firstWithHost.body.pending.approvalUrl).toContain('#approval=');
    }
    const beforeInvalidHosts = { probes, starts };
    for (const host of [
      `${nodeOrigin}/proxy`,
      `${nodeOrigin}/.`,
      `${nodeOrigin}?mode=proxy`,
      `${nodeOrigin}#proxy`,
      nodeOrigin.replace('://', '://user@'),
    ]) {
      const refused = await run('secrets', 'request', 'NOT_AN_ORIGIN', '--owner', owner, '--with-access', '--host', host);
      expect(refused.code).toBe(2);
      expect(refused.body.accessRequested).toBe(false);
      expect(new URL(refused.body.url).hash).toBe('');
    }
    expect({ probes, starts }).toEqual(beforeInvalidHosts);
  } finally {
    server.stop(true);
    await rm(home, { recursive: true, force: true });
  }
}, 40_000);

test('TC-4910: plain auth request does not create coordination files while concurrent secrets request --with-access coalesces', async () => {
  const wallet = new PrivateKeySigner(randomBytes(32).toString('hex'));
  const address = await wallet.getAddress();
  const owner = `did:pkh:eip155:1:${address}`;
  let starts = 0;
  let requestCounter = 0;
  const statuses = new Map<string, 'pending' | 'denied'>();
  let delayNextLinkPost = false;
  let nodeOrigin = '';
  const server = Bun.serve({ hostname: '127.0.0.1', port: 0, async fetch(request) {
    const path = new URL(request.url).pathname;
    if (/^\/v[12]\/locations\//.test(path)) {
      return new Response(REGISTRY_NOT_FOUND_BODY, { status: 404, headers: { 'Content-Type': 'application/json' } });
    }
    if (path === '/request/access.json') {
      return Response.json({ secretRequestAccess: 1, nodeOrigin });
    }
    if (path === '/v1/links') {
      starts++;
      if (delayNextLinkPost) await new Promise((resolve) => setTimeout(resolve, 150));
      const record = await request.json() as LinkRecord;
      const id = String.fromCharCode(97 + (requestCounter++ % 26)).repeat(26);
      statuses.set(id, 'pending');
      return Response.json({ id, expiresAt: record.header.expiresAt }, { status: 201 });
    }
    const discover = path.match(/^\/api\/approval-requests\/([a-z]{26})\/result$/);
    if (discover) {
      const st = statuses.get(discover[1]!);
      if (st === 'denied') return Response.json({ code: 'expired_request', status: 'denied' }, { status: 410 });
      return new Response(null, { status: 202 });
    }
    return new Response(null, { status: 404 });
  } });
  nodeOrigin = `http://localhost:${server.port}`;
  const home = await mkdtemp(join(tmpdir(), 'tc-request-narrow-'));
  try {
    const preload = join(home, 'redirect.mjs');
    await writeFile(preload, `const send=fetch; globalThis.fetch=Object.assign((input,init)=>{
      const url=new URL(input instanceof Request ? input.url : input);
      if(url.origin===${JSON.stringify(manager)}||url.origin==='https://links.example')return send(new URL(url.pathname,process.env.TEST_SITE),init);
      if(url.origin===process.env.TEST_NODE)return send(new URL(url.pathname+url.search,process.env.TEST_SITE),init);
      if(url.hostname==='127.0.0.1')return send(input,init);
      throw new Error('test network is loopback-only');
    },{preconnect:()=>{}});`);
    const env = { PATH: process.env.PATH, HOME: home, TC_HOME: home, TEST_SITE: server.url.origin, TEST_NODE: nodeOrigin,
      TC_OPENKEY_API_HOST: server.url.origin, TC_LINKS_API_ORIGIN: 'https://links.example', TC_REGISTRY_URL: server.url.origin };
    async function run(...args: string[]) {
      const child = Bun.spawn([process.execPath, '--preload', preload, `${import.meta.dir}/../index.ts`, '--profile', 'narrow-agent', '--host', nodeOrigin, '--json', ...args], { env, stdout: 'pipe', stderr: 'pipe' });
      const [code, stdout, stderr] = await Promise.all([child.exited, child.stdout.text(), child.stderr.text()]);
      return { code, body: JSON.parse(stdout || 'null'), stderr };
    }
    expect((await run('init', '--name', 'narrow-agent', '--key-only')).code).toBe(0);
    const profileDir = join(home, '.tinycloud', 'profiles', 'narrow-agent');

    // 1. Plain `auth request --grant --timeout` creates pending and declines WITHOUT creating `.approval-coord` or `approval-retired.json`.
    const authPending = await run('auth', 'request', '--cap', 'tinycloud.kv:applications:notes/:get', '--grant', '--timeout', '1s', '--no-popup');
    expect(authPending.code).toBe(8);
    expect(starts).toBe(1);
    let entries = await readdir(profileDir);
    expect(entries).not.toContain('.approval-coord');
    expect(entries).not.toContain('approval-retired.json');

    statuses.set('a'.repeat(26), 'denied');
    const authDeclined = await run('auth', 'request', '--cap', 'tinycloud.kv:applications:notes/:get', '--grant', '--timeout', '1s', '--no-popup');
    expect(authDeclined.code).toBe(5);
    entries = await readdir(profileDir);
    expect(entries).not.toContain('.approval-coord');
    expect(entries).not.toContain('approval-retired.json');

    // 2. Concurrent `secrets request --with-access` invocations coalesce to 1 POST /v1/links and share 1 approval URL.
    starts = 0;
    delayNextLinkPost = true;
    const secretArgs = ['secrets', 'request', 'COALESCED_KEY', '--owner', owner, '--requester', 'Test Agent', '--with-access', '--timeout', '1s'];
    const [first, second, third] = await Promise.all([run(...secretArgs), run(...secretArgs), run(...secretArgs)]);
    expect([first.code, second.code, third.code]).toEqual([8, 8, 8]);
    expect(starts).toBe(1);
    expect(new Set([
      first.body.pending.approvalUrl,
      second.body.pending.approvalUrl,
      third.body.pending.approvalUrl,
    ]).size).toBe(1);

    // A previous resume saved discovery but stopped before fetching the approved result.
    const pendingPath = join(profileDir, 'approval-pending.json');
    const [pending] = JSON.parse(await readFile(pendingPath, 'utf8'));
    expect(Date.parse(pending.requestExpiresAt)).toBeGreaterThan(Date.now());
    await writeFile(pendingPath, JSON.stringify([{
      ...pending, resultRef: 'r'.repeat(40), resultExpiresAt: new Date(Date.now() - 1000).toISOString(),
    }]));
    starts = 0;
    const expired = await run(...secretArgs);
    expect(expired.code).toBe(3);
    expect(expired.stderr).toContain('APPROVAL_REQUEST_EXPIRED');
    expect(starts).toBe(0);
    expect(await readdir(profileDir)).not.toContain('approval-pending.json');
    const retry = await run(...secretArgs);
    expect(retry.code).toBe(8);
    expect(starts).toBe(1);
    expect(retry.body.pending.approvalUrl).not.toBe(first.body.pending.approvalUrl);
  } finally {
    server.stop(true);
    await rm(home, { recursive: true, force: true });
  }
}, 40_000);
