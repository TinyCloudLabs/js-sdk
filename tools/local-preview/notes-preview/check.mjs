import assert from 'node:assert/strict';
import { createServer } from 'node:http';
import { NodeWasmBindings, TinyCloudNode, ownerFullAccess } from '@tinycloud/node-sdk';
import { registryOwnerKeyV2, verifyLocationRecordV2 } from '@tinycloud/sdk-core';
import { generatePrivateKey } from 'viem/accounts';

const key = 'example-notes/first';
const sample = 'Bring the field notebook.';
const edits = { 1280: 'Bring the field notebook and spare pencils.', 390: 'Bring the field notebook and spare pencils at 9.' };

async function crossUser(host, url, address) {
  const wasm = new NodeWasmBindings();
  const second = new TinyCloudNode({ host, privateKey: generatePrivateKey(), autoCreateSpace: true,
    tinycloudRegistryUrl: new URL(url).origin, ...ownerFullAccess() });
  await second.signIn();
  assert.equal((await second.kv.put(key, 'Second user’s own note')).ok, true);
  assert.equal((await second.kv.get(key)).data.data, 'Second user’s own note');
  const own = new Headers(wasm.invoke(second.restorableSession, 'kv', key, 'tinycloud.kv/get'));
  const authorization = own.get('authorization');
  assert.ok(authorization && /[\w-]+\.[\w-]+\.[\w-]/.test(authorization), 'expected a signed invocation');
  const tampered = new Headers(own);
  tampered.set('authorization', authorization.replace(/([\w-]+\.[\w-]+\.)([\w-])/, (_, prefix, char) =>
    `${prefix}${char === 'A' ? 'B' : 'A'}`));
  assert.equal((await fetch(`${host}/invoke`, { method: 'POST', headers: tampered })).status, 401);
  assert.equal((await fetch(`${host}/invoke`, { method: 'POST', headers: own })).status, 200);
  console.log('Node invocation: damaged signature HTTP 401, original signature HTTP 200');
  const target = { ...second.restorableSession, spaceId: wasm.makeSpaceId(address, 1, 'default') };
  for (const action of ['get', 'put']) {
    const headers = wasm.invoke(target, 'kv', key, `tinycloud.kv/${action}`);
    const request = await fetch(`${host}/invoke`, { method: 'POST', headers, body: action === 'put' ? 'Not authorized' : undefined });
    assert.equal(request.status, 401, `second user ${action} on first user's space`);
    console.log(`Second user ${action} on first space: HTTP ${request.status}`);
  }
}

export async function network(page) {
  let hits = 0;
  const outside = createServer((_req, res) => { hits++; res.writeHead(200, { 'access-control-allow-origin': '*' }).end(); });
  outside.on('upgrade', (_req, socket) => { hits++; socket.destroy(); });
  await new Promise(ok => outside.listen(0, '127.0.0.1', ok));
  try {
    await page.evaluate(async port => {
      await fetch(`http://127.0.0.1:${port}`, { signal: AbortSignal.timeout(1000) }).catch(() => {});
      await new Promise(ok => {
        const socket = new WebSocket(`ws://127.0.0.1:${port}`);
        socket.onclose = ok;
        setTimeout(() => { socket.close(); ok(); }, 1000);
      });
    }, outside.address().port);
    assert.equal(hits, 0, 'browser contacted a port outside the preview');
    console.log('Browser network: outside HTTP and WebSocket blocked');
  } finally { outside.close(); }
}

export default async function check({ page, width, url, host, address, seed, fresh }) {
  if (width === 1280) {
    const ownerKey = registryOwnerKeyV2(`did:pkh:eip155:1:${address}`).toLowerCase();
    const response = await fetch(new URL(`/v2/locations/${ownerKey}`, url));
    const { record } = await response.json();
    assert.equal(await verifyLocationRecordV2(record), true);
    assert.equal(await verifyLocationRecordV2({ ...record, sequence: record.sequence + 1 }), false);
    console.log('Registry: accepted signed record, rejected same record with changed sequence');
    for (const route of ['wallet', 'sign']) {
      const response = await fetch(`${url}/__tinycloud_preview/${route}`, route === 'wallet' ? {} :
        { method: 'POST', headers: { origin: url, 'x-tc-preview-token': 'wrong-run' }, body: '0x01' });
      assert.equal(response.status, 403, 'test wallet requires the run credential');
    }
  }
  await seed(key, sample);
  await page.getByRole('button', { name: 'Sign in as test user' }).click();
  const note = page.getByRole('textbox', { name: 'Your note' });
  await note.waitFor();
  assert.equal(await note.inputValue(), sample);
  await note.fill(edits[width]);
  await page.getByRole('button', { name: 'Save note' }).click();
  await page.getByText('Saved to TinyCloud.', { exact: true }).waitFor();
  await page.reload();
  await note.waitFor();
  const clean = await fresh();
  await clean.getByRole('button', { name: 'Sign in as test user' }).click();
  assert.equal(await clean.getByRole('textbox', { name: 'Your note' }).inputValue(), edits[width], 'fresh context must read the saved edit');
  if (width === 390) await crossUser(host, url, address);
  console.log(`Notes ${width}px: signed in, saved, restored session, read edit in a fresh context`);
}

export async function published({ page }) {
  const signIn = page.getByRole('button', { name: 'Sign in with OpenKey' });
  await signIn.waitFor();
  assert.equal(await page.getByRole('textbox', { name: 'Your note' }).isVisible(), false);
  await signIn.click();
}
