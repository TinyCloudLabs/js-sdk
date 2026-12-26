import { createHash } from 'node:crypto';
import { createReadStream } from 'node:fs';
import { lstat, readlink, readdir, realpath } from 'node:fs/promises';
import { createServer } from 'node:http';
import { basename, dirname, extname, join, relative, resolve, sep } from 'node:path';

const mime = {
  '.html': 'text/html; charset=utf-8', '.js': 'text/javascript', '.mjs': 'text/javascript', '.css': 'text/css',
  '.json': 'application/json', '.wasm': 'application/wasm', '.svg': 'image/svg+xml', '.png': 'image/png',
  '.jpg': 'image/jpeg', '.jpeg': 'image/jpeg', '.webp': 'image/webp', '.ico': 'image/x-icon', '.woff2': 'font/woff2',
  '.avif': 'image/avif', '.gif': 'image/gif', '.woff': 'font/woff', '.txt': 'text/plain', '.webmanifest': 'application/manifest+json',
};
const missing = error => { if (!['ENOENT', 'ENOTDIR'].includes(error.code)) throw error; };
export const inside = (parent, path) => path === parent || path.startsWith(parent.endsWith(sep) ? parent : parent + sep);
export async function canonical(path, depth = 0) {
  if (depth > 40) throw new Error('Too many links in screenshot path');
  const actual = await realpath(path).catch(missing);
  if (actual) return actual;
  const parent = await canonical(dirname(path), depth + 1);
  const next = join(parent, basename(path));
  if (!(await lstat(next).catch(missing))?.isSymbolicLink()) return next;
  return canonical(resolve(parent, await readlink(next)), depth + 1);
}

export async function snapshot(dir) {
  const hash = createHash('sha256');
  async function walk(parent) {
    for (const name of (await readdir(parent)).sort()) {
      const path = join(parent, name);
      const info = await lstat(path);
      const directory = info.isDirectory();
      if (!directory && !info.isFile()) throw new Error(`Not a plain static file: ${path}`);
      hash.update(JSON.stringify([relative(dir, path), directory ? null : info.size]));
      if (directory) await walk(path);
      else for await (const chunk of createReadStream(path)) hash.update(chunk);
    }
  }
  await walk(dir);
  return hash.digest('hex');
}

export async function listen(server) {
  await new Promise((ok, fail) => server.once('error', fail).listen(0, '127.0.0.1', ok));
  return `http://127.0.0.1:${server.address().port}`;
}
export async function serve(dir, middleware) {
  if (!(await lstat(join(dir, 'index.html')).catch(missing))?.isFile()) throw new Error(`Expected index.html in ${dir}`);
  return listen(createServer(async (req, res) => {
    try {
      const path = decodeURIComponent(new URL(req.url, 'http://127.0.0.1').pathname);
      if (middleware && await middleware(req, res, path)) return;
      if (!['GET', 'HEAD'].includes(req.method)) { res.writeHead(405).end(); return; }
      let file = await realpath(resolve(dir, `.${path}`)).catch(missing);
      if (!file || !inside(dir, file)) { res.writeHead(404).end(); return; }
      const info = await lstat(file);
      if (info.isDirectory()) file = await realpath(join(file, 'index.html')).catch(missing);
      if (!file || !inside(dir, file) || !(await lstat(file)).isFile()) { res.writeHead(404).end(); return; }
      res.writeHead(200, { 'content-type': mime[extname(file)] ?? 'application/octet-stream' });
      if (req.method === 'HEAD') res.end();
      else createReadStream(file).on('error', () => res.destroy()).pipe(res);
    } catch { if (!res.headersSent) res.writeHead(400); res.end(); }
  }));
}
