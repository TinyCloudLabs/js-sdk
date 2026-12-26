import { spawn } from 'node:child_process';
import { randomBytes } from 'node:crypto';
import { createServer } from 'node:http';
import { mkdir, realpath, rm, writeFile } from 'node:fs/promises';
import { join } from 'node:path';
import { fileURLToPath, pathToFileURL } from 'node:url';
import { TinyCloudNode, ownerFullAccess } from '@tinycloud/node-sdk';
import { bootstrapSteps, REGISTRY_NOT_FOUND_BODY, registryOwnerKeyV2, signLocationRecordV2 } from '@tinycloud/sdk-core';
import { generatePrivateKey, privateKeyToAccount } from 'viem/accounts';
import { chromium, errors } from 'playwright-core';
import { canonical, inside, listen, serve, snapshot } from './static.mjs';
import { diagnostics, openKeyConnect } from './diagnostics.mjs';

const [scratch, preview, publish, checkPath, captures] = process.argv.slice(2);
const asset = name => fileURLToPath(new URL(name, import.meta.url));
const walletPath = '/__tinycloud_preview/';
const privateKey = generatePrivateKey(), token = randomBytes(32).toString('base64url');
const wallet = privateKeyToAccount(privateKey), subject = `did:pkh:eip155:1:${wallet.address}`;
const ownerKey = registryOwnerKeyV2(subject).toLowerCase();
let origin, host, record, node, browser, stopping;
async function stop(code, message) {
  if (stopping) return;
  stopping = true;
  if (message) console.error(message.replaceAll(privateKey, '[key]').replaceAll(token, '[token]'));
  if (node?.pid && node.exitCode === null && node.signalCode === null) {
    await new Promise(ok => { node.once('exit', ok); node.kill('SIGKILL'); });
  }
  await browser?.close().catch(() => {});
  await rm(scratch, { recursive: true, force: true });
  process.exit(code);
}
process.once('disconnect', () => stop(1));
if (!process.connected) await stop(1);
await writeFile(join(scratch, 'worker.pid'), String(process.pid));

async function walletAndRegistry(req, res, path) {
  if (/^\/v[12]\/locations\//.test(path) && req.method === 'GET') {
    const found = path.toLowerCase() === `/v2/locations/${ownerKey}` && record;
    res.writeHead(found ? 200 : 404, { 'content-type': 'application/json' }).end(found ? JSON.stringify({ record }) : REGISTRY_NOT_FOUND_BODY);
  } else if (path.startsWith(walletPath)) {
    if (req.headers['x-tc-preview-token'] !== token) res.writeHead(403).end();
    else if (path === `${walletPath}wallet` && req.method === 'GET') {
      res.writeHead(200, { 'content-type': 'application/json', 'cache-control': 'no-store' }).end(JSON.stringify({ address: wallet.address, host }));
    } else if (path === `${walletPath}sign` && req.method === 'POST' && req.headers.origin === origin) {
      let raw = '';
      for await (const chunk of req) {
        raw += chunk.toString();
        if (raw.length > 32768) { res.writeHead(413).end(); return true; }
      }
      if (!/^0x(?:[\da-f]{2})+$/i.test(raw)) { res.writeHead(400).end(); return true; }
      res.writeHead(200, { 'content-type': 'application/json' }).end(JSON.stringify(await wallet.signMessage({ message: { raw } })));
    } else res.writeHead(404).end();
  } else return false;
  return true;
}

function startNode() {
  node = spawn('setpriv', ['--pdeathsig', 'KILL', '/bin/sh', '-c', '[ "$PPID" = "$1" ] || exit 1; shift; exec "$@"', 'node', String(process.pid), asset('tinycloud-node')], {
    cwd: scratch, stdio: ['ignore', 'pipe', 'pipe'], env: { ...process.env,
      TINYCLOUD_ADDRESS: '127.0.0.1', ROCKET_ADDRESS: '127.0.0.1', TINYCLOUD_PORT: '0', ROCKET_PORT: '0', TINYCLOUD_CORS: 'true',
      TINYCLOUD_STORAGE__DATADIR: join(scratch, 'data'), TOKIO_WORKER_THREADS: '4', RAYON_NUM_THREADS: '4',
      TINYCLOUD_KEYS__TYPE: 'Static', TINYCLOUD_KEYS__SECRET: randomBytes(48).toString('base64url'),
    },
  });
  return new Promise((ok, fail) => {
    let tail = '';
    node.stdout.on('data', chunk => {
      tail = (tail + chunk).slice(-4096);
      const address = tail.match(/Rocket has launched.*?(http:\/\/127\.0\.0\.1:[1-9]\d*)/);
      if (address) ok(address[1]);
    });
    node.stderr.resume();
    node.once('error', fail);
    node.once('exit', () => stop(1, 'TinyCloud node stopped'));
  });
}

async function launchBrowser(allowed) {
  const deny = createServer((_req, res) => res.writeHead(403).end());
  for (const event of ['connect', 'upgrade']) deny.on(event, (_req, socket) => socket.end('HTTP/1.1 403 Forbidden\r\nConnection: close\r\n\r\n'));
  const proxy = await listen(deny);
  const options = { executablePath: asset('chromium.sh'), timeout: 10000, env: { ...process.env, TC_WORKER_PID: String(process.pid) }, args: [
    `--proxy-server=${proxy}`, `--proxy-bypass-list=<-loopback>;${allowed.map(url => new URL(url).host).join(';')}`,
    '--host-resolver-rules=MAP * ~NOTFOUND, EXCLUDE 127.0.0.1', '--dns-prefetch-disable', '--disable-quic',
    '--force-webrtc-ip-handling-policy=disable_non_proxied_udp', '--disable-gpu',
  ] };
  try { return await chromium.launch({ ...options, chromiumSandbox: true }); }
  catch (error) {
    if (!/No usable sandbox|Failed to move to new namespace|Running as root without --no-sandbox|SUID sandbox helper|InitializeSandbox\(\).*Operation not permitted/i.test(error.message)) throw error;
    console.log('Chromium sandbox unavailable; using Chromium without its sandbox.');
    return chromium.launch(options);
  }
}

async function run() {
  const [previewDir, publishDir] = await Promise.all([realpath(preview), realpath(publish)]);
  if (inside(publishDir, previewDir) || inside(previewDir, publishDir)) throw new Error('Use separate preview and publish folders');
  const safeCapturePath = async (target = captures) => {
    const path = await canonical(target);
    if (inside(publishDir, path)) throw new Error('Screenshot path leads into the publish folder');
    return path;
  };
  if (captures) {
    await safeCapturePath();
    for (const name of ['preview-1280', 'preview-390', 'published']) await safeCapturePath(join(captures, `${name}.png`));
  }
  const before = await snapshot(publishDir);
  try { await exercise(previewDir, publishDir, safeCapturePath); }
  finally { if (before !== await snapshot(publishDir)) throw new Error('Publish folder changed during the run'); }
  console.log('Publish: files unchanged; signed-out check passed; OpenKey connect requested (blocked).');
}

async function exercise(previewDir, publishDir, safeCapturePath) {
  const { default: check, published, network } = await import(pathToFileURL(checkPath));
  origin = await serve(previewDir, walletAndRegistry);
  const publishUrl = await serve(publishDir);
  host = await startNode();
  const owners = new Map();
  async function ownerFor(space) {
    if (!owners.has(space)) {
      const owner = new TinyCloudNode({ privateKey, host, tinycloudRegistryUrl: origin, autoCreateSpace: true, ...ownerFullAccess(space) });
      owners.set(space, owner.signIn().then(() => owner));
    }
    return owners.get(space);
  }
  const { nodeDid } = await (await ownerFor('default')).activeNodeIdentity();
  const spaces = [...new Set(bootstrapSteps(wallet.address, 1).filter(step => step.kind === 'host').map(step => step.spaceId.toLowerCase()))];
  record = await signLocationRecordV2({ version: 2, subject, sequence: 0, updated_at: new Date().toISOString(),
    nodes: [{ did: nodeDid, url: host }], spaces: spaces.map(space => ({ space, nodes: [{ did: nodeDid, mode: 'read-write' }] })), encryptionNode: nodeDid,
  }, { type: 'did:pkh', signMessage: message => wallet.signMessage({ message }) });

  browser = await launchBrowser([origin, host, publishUrl]);
  browser.on('disconnected', () => stop(1, 'Chromium stopped'));
  async function screenshot(page, name) {
    if (!captures) return;
    const dir = await safeCapturePath();
    try {
      await mkdir(dir, { recursive: true });
      await safeCapturePath(join(dir, `${name}.png`));
      await writeFile(join(dir, `${name}.png`), await page.screenshot({ timeout: 3000 }), { flag: 'wx' });
    } catch (error) {
      if (error.message.includes('Screenshot path leads')) throw error;
      console.warn(`Could not save ${name} screenshot; test result unchanged.`);
    }
  }
  async function seed(key, value, space = 'default') {
    const result = await (await ownerFor(space)).kv.put(key, value);
    if (!result.ok) throw new Error(`Could not seed sample (${result.error.code})`);
  }
  async function open(url, width, notes, expected, ignoreOpenKey) {
    const context = await browser.newContext({ viewport: { width, height: 800 }, serviceWorkers: 'block' });
    await context.route('**/*', route => {
      const request = route.request(), path = new URL(request.url());
      if (path.origin !== url && !(url === origin && path.origin === host)) return route.abort('blockedbyclient');
      if (path.origin === origin && path.pathname.startsWith(walletPath)) {
        return route.continue({ headers: { ...request.headers(), 'x-tc-preview-token': token } });
      }
      return route.continue();
    });
    await context.routeWebSocket('**/*', socket => {
      const dest = new URL(socket.url());
      if ([url, ...(url === origin ? [host] : [])].includes(`http://${dest.host}`)) socket.connectToServer();
      else socket.close();
    });
    const observed = diagnostics(context, notes, host, expected, ignoreOpenKey);
    const page = await context.newPage();
    page.setDefaultTimeout(5000);
    await page.goto(url, { timeout: 8000 });
    return { context, page, observed };
  }
  console.log(`Preview: ${origin} · node: ${host} · test wallet: ${wallet.address}`);
  if (network) {
    const probe = await open(origin, 1280, 'Network');
    try { await network(probe.page); } finally { await probe.context.close(); }
  }
  const failures = [];
  for (const width of [1280, 390]) {
    const views = [], expected = new Set(), before = failures.length;
    async function fresh() {
      const view = await open(origin, width, `${width}px preview`, expected);
      views.push(view);
      return view.page;
    }
    try {
      await check({ page: await fresh(), width, url: origin, host, address: wallet.address, seed, fresh,
        expectFailure(path, status) { expected.add(`${status} ${new URL(path, origin).href}`); } });
      await screenshot(views.at(-1).page, `preview-${width}`);
    } catch (error) { failures.push(`${width}px check: ${error.message}`); }
    for (const { page, context, observed } of views) {
      try { await observed.layout(page); await context.close(); observed.assert(); }
      catch (error) { failures.push(error.message); }
    }
    if (before === failures.length) console.log(`${width}px preview: PASS`);
  }
  if (failures.length) throw new Error(failures.join('\n'));
  for (const width of [1280, 390]) {
    const label = `${width}px publish`;
    let checkingSignIn = false;
    const { context, page, observed } = await open(publishUrl, width, label, undefined, () => checkingSignIn);
    let request;
    try {
      if (width === 1280) await screenshot(page, 'published');
      checkingSignIn = true;
      [request] = await Promise.all([
        context.waitForEvent('request', {
          predicate: req => req.isNavigationRequest() && openKeyConnect(req.url()), timeout: 20000,
        }).catch(error => { if (!(error instanceof errors.TimeoutError)) throw error; }),
        published({ page, url: publishUrl }),
      ]);
    } catch (error) { throw new Error(`${label}: ${error.message}`); }
    finally { await context.close(); }
    observed.assert();
    if (!request) throw new Error(`${label}: sign-in did not request the OpenKey connect widget within 20 seconds`);
    console.log(`${label}: PASS`);
  }
}
run().then(() => stop(0), error => stop(1, error.message));
