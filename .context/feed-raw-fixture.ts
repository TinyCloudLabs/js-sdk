import { mkdir, writeFile } from 'node:fs/promises';
import { createHash } from 'node:crypto';
import { ProfileManager } from '../packages/cli/src/config/profiles';
import { ensureAuthenticated } from '../packages/cli/src/lib/sdk';
import type { Result } from '@tinycloud/sdk-services';
function value<T>(result: Result<T>): T { if (!result.ok) throw new Error(`Synthetic raw fixture operation refused (${result.error.code})`); return result.data; }
const context = await ProfileManager.resolveContext({ profile: 'feed-wallet-owner' });
if (context.host !== 'http://127.0.0.1:19404') throw new Error('Raw fixture requires the existing isolated Node');
const node = await ensureAuthenticated(context);
const sourceSpace = node.spaceId;
if (!sourceSpace) throw new Error('Synthetic owner has no authenticated primary space');
const kv = node.kvForSpace(sourceSpace);
const prefix = 'synthetic/feed-migration-224dd/';
const root = '/tmp/tc2204-node-224dd.2tuglJ/raw-export';
await mkdir(root, { recursive: true, mode: 0o700 });
const values = [
  { sourceKey: `${prefix}unknown.json`, bytes: Buffer.from('{"unknown":true,"literal":"SYNTHETIC-RAW-ARCHIVE-CODE"}') },
  { sourceKey: `${prefix}malformed.json`, bytes: Buffer.from('{"unfinished":') },
  { sourceKey: `${prefix}invalid-utf8.bin`, bytes: Buffer.from([0, 255, 254, 128, 10, 65]) },
  { sourceKey: `${prefix}duplicate-keys.json`, bytes: Buffer.from('{"same":1,"same":2}') },
];
for (const entry of values) value(await kv.put(entry.sourceKey, entry.bytes, { prefix: '', contentType: 'application/octet-stream' }));
const deletedKey = `${prefix}deleted.bin`;
value(await kv.put(deletedKey, Buffer.from('owned disposable tombstone'), { prefix: '', contentType: 'application/octet-stream' }));
value(await kv.delete(deletedKey, { prefix: '' }));
const sidecarValues = [
  { sourceKey: 'watch.state.json', sourceArea: 'watch-state', bytes: Buffer.from('{"version":2,"cursor":"synthetic-old-cursor","delivered":{"done":{"synthetic-event":true}}}') },
  { sourceKey: 'thread.state.json', sourceArea: 'thread-watch-state', bytes: Buffer.from('{"version":1,"messages":{"synthetic-message":{"state":"unconfirmed"}}}') },
  { sourceKey: 'expiry.state.json', sourceArea: 'expiry-state', bytes: Buffer.from('{"version":1,"since":"2026-10-29T00:00:00.000Z","firstRun":{},"owed":{}}') },
  { sourceKey: 'hold-actions.state.json', sourceArea: 'watch-state', bytes: Buffer.from('{"version":1,"acted":{},"owed":{"synthetic-notice":{"to":"SyntheticOfficer","line":"synthetic","at":"2026-10-29T00:00:00.000Z","sending":true}}}') },
];
for (const entry of sidecarValues) await writeFile(`${root}/${entry.sourceKey}`, entry.bytes, { mode: 0o600, flag: 'wx' });
await writeFile(`${root}/sidecars.json`, JSON.stringify(sidecarValues.map(({ sourceKey, sourceArea }) => ({ sourceKey, sourceArea, path: sourceKey }))), { mode: 0o600, flag: 'wx' });
const expected = [...values.map(entry => ({ ...entry, sourceArea: 'kv' })), ...sidecarValues].map(({ sourceKey, sourceArea, bytes }) => ({ sourceKey, sourceArea, rawBase64: bytes.toString('base64'), sha256: createHash('sha256').update(bytes).digest('hex') }));
await writeFile(`${root}/expected.json`, JSON.stringify({ sourceSpace, prefix, expected, deletedKey }), { mode: 0o600, flag: 'wx' });
console.log(JSON.stringify({ synthetic: true, host: context.host, sourceSpace, prefix, expectedRows: expected.length, deletedKey, credentialsChanged: false, productionRequests: false }));
