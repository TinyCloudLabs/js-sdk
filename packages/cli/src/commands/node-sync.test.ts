import { afterEach, describe, expect, test } from "bun:test";
import { mkdirSync, mkdtempSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { dirname, join } from "node:path";
import { Command } from "commander";
import { createServer, type Server } from "node:http";

import { registerNodeCommand } from "./node.js";
import { getNodeSyncStatus, resolveNodeSyncTarget, triggerNodeSyncNow } from "../lib/node-sync.js";
import { resolveLocalNodePaths } from "../lib/local-node.js";

const dirs: string[] = [];
const servers: Server[] = [];

afterEach(async () => {
  for (const s of servers.splice(0)) {
    await new Promise<void>((resolve) => s.close(() => resolve()));
  }
  for (const d of dirs.splice(0)) {
    rmSync(d, { recursive: true, force: true });
  }
});

describe("tinycloud node sync", () => {
  test("resolves host and TINYCLOUD_ADMIN_SECRET from local node env file", () => {
    const root = mkdtempSync(join(tmpdir(), "tc-node-sync-env-"));
    dirs.push(root);
    const paths = resolveLocalNodePaths({ tinycloudDir: join(root, ".tinycloud"), env: {} });
    mkdirSync(dirname(paths.envFile), { recursive: true });
    writeFileSync(
      paths.envFile,
      "TINYCLOUD_KEYS__TYPE=Static\nTINYCLOUD_KEYS__SECRET=secret\nTINYCLOUD_ADMIN_SECRET=\"env-admin-secret\"\n",
      "utf8",
    );
    writeFileSync(
      paths.stateFile,
      JSON.stringify({ version: 1, port: 8799, url: "http://127.0.0.1:8799", envFile: paths.envFile }),
      "utf8",
    );

    const resolved = resolveNodeSyncTarget({
      host: "http://127.0.0.1:8799/",
      paths,
      env: {},
    });
    expect(resolved).toEqual({
      baseUrl: "http://127.0.0.1:8799",
      adminSecret: "env-admin-secret",
    });
  });

  test("fails cleanly when TINYCLOUD_ADMIN_SECRET is missing", () => {
    const root = mkdtempSync(join(tmpdir(), "tc-node-sync-missing-"));
    dirs.push(root);
    const paths = resolveLocalNodePaths({ tinycloudDir: join(root, ".tinycloud"), env: {} });

    expect(() =>
      resolveNodeSyncTarget({
        host: "http://127.0.0.1:8799",
        paths,
        env: {},
      }),
    ).toThrow(/TINYCLOUD_ADMIN_SECRET/);
  });

  test("calls GET /admin/replication/status and POST /admin/replication/sync/<space> with Bearer auth", async () => {
    const seen: Array<{ method: string; url: string; auth: string | undefined }> = [];
    const space = "tinycloud:key:z6MkpSpace:notes";
    const statusPayload = {
      nodeDid: "did:key:z6MkNodeA",
      enabled: true,
      localHeads: [
        {
          space,
          hostDid: "did:key:z6MkNodeA",
          hostSeq: 4,
          headHash: "ab".repeat(32),
          stamp: { l: 1730000000000, c: 1, h: "cd".repeat(32) },
          sig: "ef".repeat(64),
        },
      ],
      peerCursors: [
        {
          space,
          peerDid: "did:key:z6MkNodeB",
          peerUrl: "http://127.0.0.1:9002",
          lastHostSeq: 3,
          updatedAtUnix: 1730000001,
        },
      ],
    };
    const syncPayload = {
      space,
      peers: [
        {
          peerDid: "did:key:z6MkNodeB",
          peerUrl: "http://127.0.0.1:9002",
          fetched: 2,
          applied: 2,
          deferred: 0,
          lastHostSeq: 5,
        },
      ],
    };

    const server = createServer((req, res) => {
      seen.push({
        method: req.method ?? "",
        url: req.url ?? "",
        auth: req.headers.authorization,
      });
      res.setHeader("content-type", "application/json");
      if (req.method === "GET" && req.url === `/admin/replication/status?space=${encodeURIComponent(space)}`) {
        res.end(JSON.stringify(statusPayload));
        return;
      }
      if (req.method === "POST" && req.url === `/admin/replication/sync/${encodeURIComponent(space)}`) {
        res.end(JSON.stringify(syncPayload));
        return;
      }
      res.statusCode = 404;
      res.end("not found");
    });
    servers.push(server);
    await new Promise<void>((resolve) => server.listen(0, "127.0.0.1", () => resolve()));
    const addr = server.address();
    if (!addr || typeof addr === "string") throw new Error("unexpected address");
    const host = `http://127.0.0.1:${addr.port}`;

    const status = await getNodeSyncStatus({
      host,
      space,
      adminSecret: "test-admin-secret",
      env: {},
    });
    expect(status).toEqual(statusPayload);
    expect(status.localHeads[0]?.headHash.slice(0, 12)).toBe("ab".repeat(6));

    const synced = await triggerNodeSyncNow({
      host,
      space,
      adminSecret: "test-admin-secret",
      env: {},
    });
    expect(synced).toEqual(syncPayload);

    expect(seen).toEqual([
      {
        method: "GET",
        url: `/admin/replication/status?space=${encodeURIComponent(space)}`,
        auth: "Bearer test-admin-secret",
      },
      {
        method: "POST",
        url: `/admin/replication/sync/${encodeURIComponent(space)}`,
        auth: "Bearer test-admin-secret",
      },
    ]);
  });

  test("registers node sync status and node sync now in Commander tree", () => {
    const program = new Command();
    registerNodeCommand(program);
    const nodeCmd = program.commands.find((c) => c.name() === "node")!;
    const syncCmd = nodeCmd.commands.find((c) => c.name() === "sync")!;
    expect(syncCmd).toBeDefined();
    expect(syncCmd.commands.map((c) => c.name())).toEqual(expect.arrayContaining(["status", "now"]));
    const statusCmd = syncCmd.commands.find((c) => c.name() === "status")!;
    expect(statusCmd.options.map((o) => o.long)).toEqual(expect.arrayContaining(["--space", "--host"]));
    const nowCmd = syncCmd.commands.find((c) => c.name() === "now")!;
    expect(nowCmd.options.map((o) => o.long)).toEqual(expect.arrayContaining(["--space", "--host"]));
  });
});
