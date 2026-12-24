// `courier` run as a command against rooms on an in-memory node.
import assert from 'node:assert/strict';
import { mkdtempSync, readFileSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { emailProofRequirement } from '@tinycloud/node-sdk/credentials';
import { credentialRequirementDigest } from '@tinycloud/sdk-core';
import { StoredCredentialSource } from '../../dist/credential-source.js';
import { managerPermissions } from '../../dist/mls/agent-grant.js';
import { main } from '../../dist/mls/v2/cli.js';
import { memoryNode, wallet } from '../support-v2.mjs';
import { timedEmailIssuer } from './email-proof.mjs';
import { AGENT, ANYONE, HOST, person, reach, to } from './rooms.mjs';

export const EMAIL = 'qa.guest@example.test';
const DAY = 86_400_000;

/** Account A with one room, and `run`, which runs one command. `more` adds to what the command is given. */
export async function cliRooms(t, more = {}) {
  const home = mkdtempSync(join(tmpdir(), 'courier-cli-'));
  t.after(() => rmSync(home, { recursive: true, force: true }));
  const node = memoryNode(), owner = wallet(), issuer = timedEmailIssuer(), recipients = { ...issuer.recipients, ...more.recipients };
  const a = await person(node, { owner, name: 'A', recipients });
  const room = await a.rooms.createRoom('Team');
  const scopes = [], out = [], err = [];
  /** The nodes at other hosts than HOST. */
  const servers = {};
  let over, space;
  const deps = {
    env: { COURIER_HOME: home }, stdout: (l) => out.push(l), stderr: (l) => err.push(l), readStdin: async () => stdin,
    fetch: async () => { throw new Error('no network in tests'); }, now: () => Date.now(), sleep: async () => {}, inviteAccess: (session, delegation, host) => (servers[host] ?? node).access(session, delegation),
    ...more, recipients, credentialDeps: { verifyStored: issuer.verifyStored, ...more.credentialDeps },
    connectRoom: async (scope) => { scopes.push(scope); const n = servers[scope.host] ?? node; return reach(over ? over(n, scope) : n, scope); },
    nodeFactory: async () => ({
      credentialHolderDid: '', async restoreSession(s) { this.credentialHolderDid = s.verificationMethod.split('#')[0]; },
      getVerifiedSessionSpaces: () => [space], getVerifiedSessionCapabilities: () => managerPermissions().map((p) => ({ ...p, space })),
      kvForSpace: () => ({ get: async () => ({ ok: false, error: { code: 'KV_NOT_FOUND' } }) }),
    }),
  };
  let stdin = '';
  const run = async (...argv) => {
    out.length = 0; err.length = 0; scopes.length = 0;
    const code = await main(argv, { prog: 'courier', deps });
    return { code, out: out.map((l) => JSON.parse(l)), err: err.join('\n'), via: scopes.map((s) => s.via), hosts: [...new Set(scopes.map((s) => s.host))] };
  };
  const dir = (p) => join(home, 'profiles', p);
  const file = (p, f) => JSON.parse(readFileSync(join(dir(p), f), 'utf8'));
  /**
   * Set a profile up as a manager of `w`'s rooms. Returns the link that asked for the approval. With `finish`, the flags for
   * the second step, the approval that was asked for earlier is finished.
   */
  async function manage(p, w, { abilities = AGENT, expiresAt = Date.now() + 7 * DAY, flags = ['--host', HOST], finish } = {}) {
    const asked = finish ? undefined : await run('connect', '--profile', p, ...flags), url = asked?.out[0]?.approvalUrl;
    if (asked) assert.equal(asked.code, 0, asked.err);
    const key = file(p, 'session-key.json'); space = w.space;
    const { root } = await w.delegate(key.did, [{ path: 'rooms/', abilities }], { expiresAt });
    stdin = JSON.stringify({ delegationHeader: { Authorization: root }, delegationCid: 'bafy', spaceId: w.space, address: w.key.address, chainId: 1, siwe: `x\nExpiration Time: ${new Date(expiresAt).toISOString()}`, signature: '0xsig', verificationMethod: `${key.did}#${key.did.slice(8)}`, jwk: { kty: 'OKP', crv: 'Ed25519', x: key.jwk.x } });
    const r = await run('connect', '--profile', p, ...finish ?? [], '--grant', '-');
    assert.equal(r.code, 0, r.err);
    return url;
  }
  async function credential(p) {
    const { did } = file(p, 'session-key.json'), requirement = emailProofRequirement(EMAIL);
    await new StoredCredentialSource(dir(p), issuer.verifyStored).store({ result: await issuer.issueResult(EMAIL, did), requirement, requirementDigest: await credentialRequirementDigest(requirement), holderDid: did, now: new Date() });
  }
  return { node, servers, owner, a, room, run, manage, credential, file, dir, replace: (f) => { over = f; }, join: (url, p, ...more) => run('join', url, '--consent', '--profile', p, ...more), invite: (recipient) => a.rooms.invite(room, recipient ? to(recipient) : ANYONE), joined: async () => { await a.rooms.refresh(); return a.rooms.snapshot().rooms[0].members.length; } };
}
