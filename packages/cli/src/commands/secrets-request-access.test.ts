import { expect, test } from 'bun:test';
import { mkdtemp, rm } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';

const owner = 'did:pkh:eip155:1:0x1234567890123456789012345678901234567890';

test('new CLI accepts --with-access but emits an old-style save link if the site is old', async () => {
  const server = Bun.serve({ hostname: '127.0.0.1', port: 0, fetch: () => new Response('<html>Old Secret Manager</html>', { headers: { 'Content-Type': 'text/html' } }) });
  const home = await mkdtemp(join(tmpdir(), 'tc-request-compat-'));
  try {
    const env = { PATH: process.env.PATH, HOME: home, TC_HOME: home, TC_SECRET_MANAGER_ORIGIN: server.url.origin };
    async function run(...args: string[]) {
      const child = Bun.spawn([process.execPath, 'run', `${import.meta.dir}/../index.ts`, '--profile', 'test-agent', '--json', ...args], { env, stdout: 'pipe', stderr: 'ignore' });
      const [code, stdout] = await Promise.all([child.exited, child.stdout.text()]);
      return { code, stdout };
    }
    expect((await run('init', '--name', 'test-agent', '--key-only')).code).toBe(0);
    const result = await run('secrets', 'request', 'API_KEY', '--owner', owner, '--with-access');
    expect(result.code).toBe(0);
    const { url } = JSON.parse(result.stdout);
    const parsed = new URL(url);
    expect(parsed.origin).toBe(server.url.origin);
    expect(parsed.pathname).toBe('/request');
    expect(parsed.searchParams.get('name')).toBe('API_KEY');
    expect(parsed.hash).toBe('');
  } finally {
    server.stop(true);
    await rm(home, { recursive: true, force: true });
  }
});
