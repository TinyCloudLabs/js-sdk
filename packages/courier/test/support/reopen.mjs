// A device in a process of its own: it opens what was saved, reads its room and sends one message. Used by tests.
import { memoryNode } from '../support-v2.mjs';
import { memoryVault, person } from './rooms.mjs';

let raw = '';
for await (const part of process.stdin) raw += part;
const x = JSON.parse(raw), node = memoryNode();
for (const [k, v] of x.store) node.store.set(k, v);
for (const [k, v] of x.known) node.known.set(k, v);
for (const cid of x.revoked) node.revoked.add(cid);
const p = await person(node, { name: 'G', key: { did: x.did, seed: Uint8Array.from(x.seed) }, vault: memoryVault(x.vault) });
await p.rooms.refresh();
await p.rooms.send(x.room, x.text);
process.stdout.write(JSON.stringify({ vault: p.vault.value, store: [...node.store], texts: p.texts(), problems: p.rooms.problems() }));
