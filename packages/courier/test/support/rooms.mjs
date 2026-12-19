// Shared helpers for the v2 room and invite link tests: owner workspace, CLI agents, and offline External Commit joins.
import assert from 'node:assert/strict';
import { mkdtempSync, readFileSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { newSessionKey } from '../../dist/mls/agent-grant.js';
import { main as runAgentCli } from '../../dist/mls/agent.js';
import { ownerWorkspace, mls, joinInviteAsync, parseInviteUrl } from '../../dist/index.js';
import { HOST, makeEthWallet, memoryVault, multiHostSim } from './multi-host-sim.mjs';

export const INVITES = 'xyz.tinycloud.courier/invites/';

export async function owner(t, sim = multiHostSim()) {
  const ctx = sim.createOwner(makeEthWallet());
  const vault = memoryVault();
  const ws = await ownerWorkspace(ctx.transport, vault, { deviceSeed: ctx.ownerKey.secret });
  t.after(() => ws.close());
  return { sim, ctx, vault, ws };
}

/** A guest device joins `url` offline via RFC 9420 MLS External Commit (no owner/admitter needed online). */
export async function claim(sim, url, { dev, key, proof, existingGroup, name = 'Guest', role = 'human', verifyEmail } = {}) {
  const link = parseInviteUrl(url);
  dev ??= await mls.device(4);
  key ??= newSessionKey();
  const kv = sim.kvFor(link.spaceId);
  const result = await joinInviteAsync({
    url,
    guestDevice: dev,
    guestSession: key.did,
    name,
    role,
    inviteAccess: { kv },
    ...(existingGroup ? { existingGroup } : {}),
    ...(proof ? { verifiedProof: proof } : {}),
    ...(verifyEmail ? { verifyEmail } : {}),
  });
  return { dev, key, link, result };
}

/** A courier CLI with its own home on the simulated host. */
export function cli(t, sim) {
  const home = mkdtempSync(join(tmpdir(), 'mls-room-cli-'));
  t.after(() => rmSync(home, { recursive: true, force: true }));
  let stdin = '';
  const out = [];
  const err = [];
  const deps = {
    env: { COURIER_HOME: home },
    stdout: (l) => out.push(l),
    stderr: (l) => err.push(l),
    readStdin: async () => stdin,
    nodeFactory: async () => sim.createNode(),
  };
  const run = async (...argv) => {
    out.length = 0; err.length = 0;
    const code = await runAgentCli(argv, { prog: 'tc courier', deps });
    return { code, out: [...out], err: [...err] };
  };
  return { home, run, setStdin: (v) => { stdin = v; } };
}

/** An agent connected through the CLI and added to the owner's workspace. */
export async function cliAgent(t, sim, ctx, ws, name = 'Bot') {
  const { home, run, setStdin } = cli(t, sim);
  const c1 = await run('connect', '--host', HOST);
  assert.equal(c1.code, 0, c1.err.join('\n'));
  const id = JSON.parse(c1.out[0]).agentId;
  const key = JSON.parse(readFileSync(join(home, 'profiles', 'default', 'session-key.json'), 'utf8'));
  setStdin(JSON.stringify(sim.registerAgentGrant(id, key, ctx)));
  const c2 = await run('connect', '--host', HOST, '--grant', '-');
  assert.equal(c2.code, 0, c2.err.join('\n'));
  await ws.addAgent(name, JSON.parse(c2.out[0]).invitation);
  const say = async (room, text) => { setStdin(text); return run('send', room, '--text', '-'); };
  return { id, run, say };
}

/** An owner CLI profile connected on the simulated host. */
export async function ownerCli(t, sim, ctx) {
  const o = cli(t, sim);
  assert.equal((await o.run('connect', '--owner', '--host', HOST)).code, 0);
  const key = JSON.parse(readFileSync(join(o.home, 'profiles', 'default', 'session-key.json'), 'utf8'));
  o.setStdin(JSON.stringify(sim.registerOwnerGrant(key, ctx)));
  const c2 = await o.run('connect', '--owner', '--host', HOST, '--grant', '-');
  assert.equal(c2.code, 0, c2.err.join('\n'));
  return o;
}

export const keys = (ctx, prefix) => ctx.kv.list({ prefix }).then((r) => r.data.keys);
export const members = (ws, room) => ws.snapshot().rooms.find((r) => r.id === room).members;
export const texts = (ws, room) => ws.snapshot().messages.filter((m) => m.room === room).map((m) => m.text);

/** Runs `fn` with the clock moved forward by `ms`. */
export async function later(ms, fn) {
  const now = Date.now;
  Date.now = () => now() + ms;
  try { return await fn(); } finally { Date.now = now; }
}

/** An owner with room agents, a room holding them and an anyone link. */
export async function roomWithLink(t, agents = 1) {
  const o = await owner(t);
  const bots = [];
  for (let i = 0; i < agents; i++) bots.push(await cliAgent(t, o.sim, o.ctx, o.ws, `Bot${i}`));
  const room = await o.ws.createRoom('Support');
  for (const b of bots) assert.equal((await b.run('list')).code, 0);
  const inv = await o.ws.createInvite(room);
  for (const b of bots) assert.equal((await b.run('list')).code, 0);
  return { ...o, bots, room, inv, link: parseInviteUrl(inv.url) };
}
