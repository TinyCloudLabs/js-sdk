import type { IncomingMessage, ServerResponse } from 'node:http';
import {
  A2AError,
  A2A_ERROR_CODES,
  toJsonRpcError,
  type A2ACourierBinding,
  type StreamResponse,
} from './a2a-binding.js';

function readJsonBody(req: IncomingMessage): Promise<string> {
  return new Promise((resolve, reject) => {
    const chunks: Buffer[] = [];
    let total = 0;
    let done = false;
    const finish = (fn: () => void) => {
      if (done) return;
      done = true;
      fn();
    };
    req.on('data', (chunk: Buffer) => {
      if (done) return;
      total += chunk.length;
      if (total > 1024 * 1024) {
        finish(() => reject(new A2AError(A2A_ERROR_CODES.INVALID_REQUEST, 'Request payload too large')));
        req.destroy();
        return;
      }
      chunks.push(chunk);
    });
    req.on('end', () => finish(() => resolve(Buffer.concat(chunks).toString('utf8'))));
    req.on('error', (err) => finish(() => reject(err)));
    req.on('close', () => {
      if (!req.complete) {
        finish(() => reject(new A2AError(A2A_ERROR_CODES.INTERNAL_ERROR, 'Request aborted')));
      }
    });
  });
}

function sendJson(res: ServerResponse, status: number, body: unknown): void {
  if (res.destroyed || res.writableEnded || res.socket?.destroyed) return;
  res.writeHead(status, { 'content-type': 'application/json; charset=utf-8' });
  res.end(JSON.stringify(body));
}

function derivedRpcPaths(binding: A2ACourierBinding, explicit?: string): Set<string> {
  const paths = new Set<string>(['/']);
  if (explicit) paths.add(explicit);
  for (const iface of binding.getAgentCard().supportedInterfaces) {
    try {
      paths.add(new URL(iface.url).pathname);
    } catch { /* ignore */ }
  }
  return paths;
}

/**
 * Node HTTP request handler exposing standard A2A v1.0 JSON-RPC 2.0 + SSE + well-known discovery:
 * - `GET /.well-known/agent-card.json`
 * - `POST <rpcPath>` for `SendMessage`, `SendStreamingMessage`, `GetTask`, `ListTasks`, `CancelTask`,
 *   `SubscribeToTask`, `GetExtendedAgentCard`
 */
export function createA2AHttpHandler(
  binding: A2ACourierBinding,
  opts: { rpcPath?: string } = {},
): (req: IncomingMessage, res: ServerResponse) => Promise<void> {
  const allowedRpcPaths = derivedRpcPaths(binding, opts.rpcPath);
  return async (req: IncomingMessage, res: ServerResponse): Promise<void> => {
    const url = new URL(req.url ?? '/', 'http://127.0.0.1');
    if (req.method === 'GET' && url.pathname === '/.well-known/agent-card.json') {
      sendJson(res, 200, binding.getAgentCard());
      return;
    }
    if (req.method !== 'POST' || !allowedRpcPaths.has(url.pathname)) {
      sendJson(res, 404, { error: 'Not found' });
      return;
    }
    let rpcId: string | number | null = null;
    try {
      const versionHeader = req.headers['a2a-version'];
      const ver = Array.isArray(versionHeader) ? versionHeader[0] : versionHeader;
      if (ver !== undefined && !ver.trim().startsWith('1.')) {
        throw new A2AError(A2A_ERROR_CODES.VERSION_NOT_SUPPORTED, `Unsupported A2A-Version: ${ver}`);
      }
      const rawBody = await readJsonBody(req);
      let msg: unknown;
      try { msg = JSON.parse(rawBody); }
      catch { throw new A2AError(A2A_ERROR_CODES.PARSE_ERROR, 'Invalid JSON payload'); }
      if (!msg || typeof msg !== 'object' || Array.isArray(msg)) {
        throw new A2AError(A2A_ERROR_CODES.INVALID_REQUEST, 'Request payload validation error');
      }
      const reqObj = msg as Record<string, unknown>;
      rpcId = typeof reqObj.id === 'string' || typeof reqObj.id === 'number' ? reqObj.id : null;
      if (reqObj.jsonrpc !== '2.0' || typeof reqObj.method !== 'string' || !reqObj.method) {
        throw new A2AError(A2A_ERROR_CODES.INVALID_REQUEST, 'Request payload validation error');
      }
      const { method, params } = reqObj as { method: string; params?: unknown };
      if (method === 'SendStreamingMessage' || method === 'SubscribeToTask') {
        const ac = new AbortController();
        const onStreamClose = () => ac.abort();
        res.on('close', onStreamClose);
        const iter = method === 'SendStreamingMessage'
          ? binding.sendStreamingMessage(params, ac.signal)[Symbol.asyncIterator]()
          : binding.subscribeToTask(params, ac.signal)[Symbol.asyncIterator]();
        try {
          const first: IteratorResult<StreamResponse> = await iter.next();
          if (res.destroyed || res.writableEnded || res.socket?.destroyed) {
            await iter.return?.();
            return;
          }
          res.writeHead(200, {
            'content-type': 'text/event-stream; charset=utf-8',
            'cache-control': 'no-cache',
            connection: 'keep-alive',
          });
          if (!first.done && !res.destroyed && !res.writableEnded) {
            res.write(`data: ${JSON.stringify({ jsonrpc: '2.0', id: rpcId, result: first.value })}\n\n`);
            while (!ac.signal.aborted && !res.destroyed && !res.writableEnded) {
              const nxt = await iter.next();
              if (nxt.done || res.destroyed || res.writableEnded) break;
              res.write(`data: ${JSON.stringify({ jsonrpc: '2.0', id: rpcId, result: nxt.value })}\n\n`);
            }
          }
          await iter.return?.();
          if (!res.destroyed && !res.writableEnded) res.end();
        } finally {
          res.off('close', onStreamClose);
        }
        return;
      }
      const ac = new AbortController();
      const onClose = () => {
        if (!res.writableEnded) ac.abort();
      };
      res.on('close', onClose);
      try {
        const result = await binding.rpc(method, params, ac.signal);
        sendJson(res, 200, { jsonrpc: '2.0', id: rpcId, result });
      } finally {
        res.off('close', onClose);
      }
    } catch (err) {
      if (res.destroyed || res.writableEnded || res.socket?.destroyed) return;
      if (res.headersSent) {
        res.end();
        return;
      }
      sendJson(res, 200, { jsonrpc: '2.0', id: rpcId, error: toJsonRpcError(err) });
    }
  };
}
