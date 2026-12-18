import { afterEach, describe, expect, test } from "bun:test";
import { mkdirSync, mkdtempSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { dirname, join } from "node:path";
import { Command } from "commander";

import { registerNodeCommand } from "./node.js";
import { getNodeSyncStatus, resolveNodeSyncTarget, triggerNodeSyncNow } from "../lib/node-sync.js";
import { resolveLocalNodePaths } from "../lib/local-node.js";

const dirs: string[] = [];
const originalFetch = globalThis.fetch;

afterEach(() => {
  globalThis.fetch = originalFetch;
  for (const d of dirs.splice(0)) rmSync(d, { recursive: true, force: true });
});

function emptyPaths() {
  const root = mkdtempSync(join(tmpdir(), "tc-node-sync-target-"));
  dirs.push(root);
  return resolveLocalNodePaths({ tinycloudDir: join(root, ".tinycloud"), env: {} });
}

const LOCAL_URL = "http://127.0.0.1:8799";

function localNode(adminSecret?: string) {
  const paths = emptyPaths();
  mkdirSync(dirname(paths.stateFile), { recursive: true });
  writeFileSync(paths.stateFile, JSON.stringify({ version: 1, port: 8799, url: LOCAL_URL, envFile: paths.envFile }), "utf8");
  if (adminSecret !== undefined) writeFileSync(paths.envFile, `TINYCLOUD_ADMIN_SECRET=${adminSecret}\n`, { mode: 0o600 });
  return paths;
}

describe("node sync target", () => {
  test("needs --host or a local node; it does not fall back to another node", () => {
    expect(() => resolveNodeSyncTarget({ paths: emptyPaths(), env: { TINYCLOUD_ADMIN_SECRET: "admin" } }))
      .toThrow(expect.objectContaining({ code: "MISSING_CONFIG", message: expect.stringContaining("--host") }));
  });

  test("uses the local node's recorded URL when no host is given", () => {
    const paths = emptyPaths();
    mkdirSync(dirname(paths.stateFile), { recursive: true });
    writeFileSync(paths.stateFile, JSON.stringify({ version: 1, port: 8799, url: "http://127.0.0.1:8799", envFile: paths.envFile }), "utf8");
    expect(resolveNodeSyncTarget({ paths, env: { TINYCLOUD_ADMIN_SECRET: "admin" } }).baseUrl).toBe("http://127.0.0.1:8799");
  });

  test("refuses a host that is not an http(s) URL", () => {
    expect(() => resolveNodeSyncTarget({ host: "file:///tmp/node", paths: emptyPaths(), env: { TINYCLOUD_ADMIN_SECRET: "admin" } }))
      .toThrow(expect.objectContaining({ code: "INVALID_INPUT" }));
  });

  test("the missing-secret hint names the env file and a line the local node accepts", () => {
    const paths = localNode();
    expect(() => resolveNodeSyncTarget({ host: "http://127.0.0.1:8799", paths, env: {} }))
      .toThrow(expect.objectContaining({ code: "MISSING_CONFIG", message: expect.stringContaining(paths.envFile) }));
  });

  test("a node that does not answer in time is a network error", async () => {
    const fetchImpl = ((_url: string, init?: RequestInit) => new Promise<Response>((_resolve, reject) => {
      init?.signal?.addEventListener("abort", () => reject(init.signal!.reason));
    })) as typeof fetch;
    await expect(getNodeSyncStatus({
      host: "http://127.0.0.1:8799", adminSecret: "admin", env: {}, paths: emptyPaths(), fetchImpl, timeoutMs: 20,
    })).rejects.toMatchObject({ code: "NETWORK_ERROR" });
  });

  test("an unreachable node is a network error that does not repeat the request details", async () => {
    const fetchImpl = (async () => { throw new TypeError("fetch failed"); }) as typeof fetch;
    const error = await triggerNodeSyncNow({
      host: "http://127.0.0.1:8799", space: "tinycloud:key:z6Mk:notes", adminSecret: "admin-value", env: {}, paths: emptyPaths(), fetchImpl,
    }).catch((caught: unknown) => caught);
    expect(error).toMatchObject({ code: "NETWORK_ERROR" });
    expect(String((error as Error).message)).not.toContain("admin-value");
  });

  test("the admin request does not follow redirects", async () => {
    let redirect: RequestRedirect | undefined;
    const fetchImpl = (async (_url: string, init?: RequestInit) => {
      redirect = init?.redirect;
      return Response.json({ nodeDid: "did:key:z6MkNode", enabled: true, localHeads: [], peerCursors: [] });
    }) as typeof fetch;
    await getNodeSyncStatus({ host: "http://127.0.0.1:8799", adminSecret: "admin", env: {}, paths: emptyPaths(), fetchImpl });
    expect(redirect).toBe("error");
  });

  test("`node sync status` without --host or a local node sends nothing", async () => {
    const requests: string[] = [];
    globalThis.fetch = (async (input: string | URL | Request) => {
      requests.push(String(input instanceof Request ? input.url : input));
      return Response.json({});
    }) as typeof fetch;
    const program = new Command().exitOverride();
    program.option("--host <url>").option("--profile <name>");
    registerNodeCommand(program);
    const originalExit = process.exit;
    const originalStderr = process.stderr.write.bind(process.stderr);
    const originalSecret = process.env.TINYCLOUD_ADMIN_SECRET;
    const originalHost = process.env.TINYCLOUD_HOST;
    let exitCode: number | undefined;
    let stderr = "";
    process.exit = ((code?: number) => { exitCode = code; throw new Error("exit"); }) as typeof process.exit;
    process.stderr.write = ((chunk: string | Uint8Array) => { stderr += String(chunk); return true; }) as typeof process.stderr.write;
    process.env.TINYCLOUD_ADMIN_SECRET = "admin";
    process.env.TINYCLOUD_HOST = "https://node.example";
    try {
      await program.parseAsync(["node", "tc", "node", "sync", "status"]).catch(() => undefined);
    } finally {
      process.exit = originalExit;
      process.stderr.write = originalStderr;
      if (originalSecret === undefined) delete process.env.TINYCLOUD_ADMIN_SECRET;
      else process.env.TINYCLOUD_ADMIN_SECRET = originalSecret;
      if (originalHost === undefined) delete process.env.TINYCLOUD_HOST;
      else process.env.TINYCLOUD_HOST = originalHost;
    }
    expect(requests).toEqual([]);
    expect(exitCode).not.toBe(0);
    expect(stderr).toContain("MISSING_CONFIG");
  });

  test("TINYCLOUD_HOST does not choose the node", () => {
    expect(() => resolveNodeSyncTarget({
      paths: emptyPaths(), env: { TINYCLOUD_HOST: "https://node.example", TINYCLOUD_ADMIN_SECRET: "admin" },
    })).toThrow(expect.objectContaining({ code: "MISSING_CONFIG" }));
  });

  test("the local node's env-file secret is used for the local node", () => {
    const paths = localNode("local-admin");
    expect(resolveNodeSyncTarget({ paths, env: {} })).toEqual({ baseUrl: LOCAL_URL, adminSecret: "local-admin" });
    expect(resolveNodeSyncTarget({ host: `${LOCAL_URL}/`, paths, env: {} }).adminSecret).toBe("local-admin");
  });

  for (const host of ["https://node.example", "http://127.0.0.1:8800", "http://localhost:8799"]) {
    test(`the local node's env-file secret is not used for ${host}`, async () => {
      const paths = localNode("local-admin");
      const requests: string[] = [];
      const fetchImpl = (async (url: string) => {
        requests.push(url);
        return Response.json({});
      }) as typeof fetch;
      const error = await getNodeSyncStatus({ host, paths, env: {}, fetchImpl }).catch((caught: unknown) => caught);
      expect(error).toMatchObject({ code: "MISSING_CONFIG" });
      expect(String((error as Error).message)).not.toContain(paths.envFile);
      expect(requests).toEqual([]);
    });
  }

  test("an explicit admin secret still reaches another node", () => {
    const paths = localNode("local-admin");
    expect(resolveNodeSyncTarget({ host: "https://node.example", paths, env: { TINYCLOUD_ADMIN_SECRET: "remote-admin" } }).adminSecret)
      .toBe("remote-admin");
  });

  for (const host of ["http://node.example", "http://192.168.1.20:8000", "http://10.0.0.5", "http://[fe80::1]:8000"]) {
    test(`refuses plain http to ${host}`, () => {
      expect(() => resolveNodeSyncTarget({ host, paths: emptyPaths(), env: { TINYCLOUD_ADMIN_SECRET: "admin" } }))
        .toThrow(expect.objectContaining({ code: "INVALID_INPUT" }));
    });
  }

  for (const host of ["https://node.example", "http://127.0.0.1:8799", "http://localhost:8799", "http://[::1]:8799"]) {
    test(`accepts ${host}`, () => {
      expect(resolveNodeSyncTarget({ host, paths: emptyPaths(), env: { TINYCLOUD_ADMIN_SECRET: "admin" } }).baseUrl).toBe(host);
    });
  }
});
