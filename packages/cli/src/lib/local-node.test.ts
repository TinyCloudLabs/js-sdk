import { afterEach, describe, expect, test } from "bun:test";
import { createServer } from "node:http";
import type { AddressInfo } from "node:net";
import {
  chmodSync,
  lstatSync,
  mkdirSync,
  mkdtempSync,
  rmSync,
  statSync,
  symlinkSync,
  writeFileSync,
} from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { CLIError } from "../output/errors.js";
import {
  MACOS_CONTENT_DIR,
  ensureLocalNodeDirs,
  findNodeBinary,
  formatStorageBytes,
  inspectConnectedClients,
  measureNodeStorage,
  probeControlPlane,
  readLocalNodeRemoteState,
  resolveLocalNodePaths,
  resolveNodeContentDir,
  waitForNodeReady,
  writeLocalNodeRemoteState,
} from "./local-node.js";

const tempDirs: string[] = [];

function makeTempHome(): string {
  const dir = mkdtempSync(join(tmpdir(), "tc-local-node-test-"));
  tempDirs.push(dir);
  return dir;
}

afterEach(() => {
  while (tempDirs.length > 0) {
    rmSync(tempDirs.pop()!, { recursive: true, force: true });
  }
});

describe("local-node core helpers", () => {
  test("persists remote.json atomically at 0600, refuses symlinks, and clears on null", () => {
    const home = makeTempHome();
    const paths = resolveLocalNodePaths({ homeDir: home });
    ensureLocalNodeDirs(paths);

    writeLocalNodeRemoteState(paths, {
      provider: "tailscale",
      mode: "tailscale-serve",
      url: "https://my-mac.tail123.ts.net",
      target: "http://127.0.0.1:8081",
      enabledAt: "2026-12-10T00:00:00Z",
    });

    const mode = lstatSync(paths.remoteStateFile).mode & 0o777;
    expect(mode).toBe(0o600);
    expect(readLocalNodeRemoteState(paths)?.url).toBe("https://my-mac.tail123.ts.net");

    writeLocalNodeRemoteState(paths, null);
    expect(readLocalNodeRemoteState(paths)).toBeNull();

    const decoy = join(home, "decoy.json");
    writeFileSync(decoy, "{}");
    symlinkSync(decoy, paths.remoteStateFile);
    expect(readLocalNodeRemoteState(paths)).toBeNull();
    expect(() =>
      writeLocalNodeRemoteState(paths, {
        provider: "tailscale",
        mode: "tailscale-serve",
        url: "https://x.ts.net",
        target: "http://127.0.0.1:8081",
        enabledAt: "2026-12-10T00:00:00Z",
      }),
    ).toThrow(CLIError);
  });

  test("discovers tinycloud-node cleanly in precedence order without matching @tinycloud/cli", () => {
    const home = makeTempHome();
    const paths = resolveLocalNodePaths({ homeDir: home });
    ensureLocalNodeDirs(paths);

    const pathDir = join(home, "path-bin");
    mkdirSync(pathDir, { recursive: true });
    const cliDecoy = join(pathDir, "tinycloud");
    writeFileSync(cliDecoy, "#!/bin/sh\necho cli\n");
    chmodSync(cliDecoy, 0o755);

    expect(findNodeBinary({ paths, homeDir: home, env: { PATH: pathDir }, fixedCandidates: [] })).toBeNull();

    const pathNode = join(pathDir, "tinycloud-node");
    writeFileSync(pathNode, "#!/bin/sh\necho node\n");
    chmodSync(pathNode, 0o755);
    expect(findNodeBinary({ paths, homeDir: home, env: { PATH: pathDir }, fixedCandidates: [] })).toEqual({
      path: pathNode,
      source: "path",
    });

    writeFileSync(paths.installedBinary, "#!/bin/sh\necho installed\n");
    chmodSync(paths.installedBinary, 0o755);
    expect(findNodeBinary({ paths, homeDir: home, env: { PATH: pathDir }, fixedCandidates: [] })).toEqual({
      path: paths.installedBinary,
      source: "installed",
    });

    const envNode = join(home, "env-node");
    writeFileSync(envNode, "#!/bin/sh\necho env\n");
    chmodSync(envNode, 0o755);
    expect(findNodeBinary({ paths, homeDir: home, env: { PATH: pathDir, TINYCLOUD_NODE_BIN: envNode }, fixedCandidates: [] })).toEqual({
      path: envNode,
      source: "env",
    });

    const explicitNode = join(home, "explicit-node");
    writeFileSync(explicitNode, "#!/bin/sh\necho explicit\n");
    chmodSync(explicitNode, 0o755);
    expect(
      findNodeBinary({
        explicitPath: explicitNode,
        paths,
        homeDir: home,
        env: { PATH: pathDir, TINYCLOUD_NODE_BIN: envNode },
        fixedCandidates: [],
      }),
    ).toEqual({
      path: explicitNode,
      source: "explicit",
    });
  });

  test("probeControlPlane queries host, port, and tokenPath from control.json", async () => {
    const home = makeTempHome();
    const dataDir = join(home, "node-data");
    mkdirSync(join(dataDir, "runtime"), { recursive: true });
    const tokenPath = join(dataDir, "runtime", "control.token");
    writeFileSync(tokenPath, "secret-control-token\n", { mode: 0o600 });

    let seenAuth: string | undefined;
    const server = createServer((req, res) => {
      if (req.url === "/v1/status") {
        seenAuth = req.headers.authorization;
        res.writeHead(200, { "content-type": "application/json" });
        res.end(JSON.stringify({ state: "running", pid: 4242 }));
        return;
      }
      res.writeHead(404).end();
    });
    await new Promise<void>((resolve) => server.listen(0, "127.0.0.1", resolve));
    try {
      const port = (server.address() as AddressInfo).port;
      writeFileSync(
        join(dataDir, "runtime", "control.json"),
        JSON.stringify({ host: "127.0.0.1", port, tokenPath }),
      );
      const probed = await probeControlPlane(dataDir);
      expect(probed.available).toBe(true);
      expect(probed.status).toEqual({ state: "running", pid: 4242 });
      expect(seenAuth).toBe("Bearer secret-control-token");
    } finally {
      await new Promise<void>((resolve) => server.close(() => resolve()));
    }
  });

  test("measures storage and resolves Storage.noindex on macOS without sweeping config files", async () => {
    const home = makeTempHome();
    const paths = resolveLocalNodePaths({ homeDir: home });
    ensureLocalNodeDirs(paths);
    const dataDir = join(home, "mac-node");
    const contentDir = join(dataDir, MACOS_CONTENT_DIR);
    mkdirSync(join(contentDir, "blocks"), { recursive: true });
    mkdirSync(join(contentDir, "sql"), { recursive: true });
    writeFileSync(join(dataDir, "tinycloud.toml"), "# config outside Storage.noindex\n");
    writeFileSync(join(dataDir, "service.json"), "{}");
    writeFileSync(join(contentDir, "blocks", "obj1"), Buffer.alloc(2048));
    writeFileSync(join(contentDir, "sql", "app.sqlite"), Buffer.alloc(1024));

    const capsDbPath = join(contentDir, "caps.db");
    const mod = await import("bun:sqlite");
    const db = new mod.Database(capsDbPath, { create: true });
    try {
      db.run("CREATE TABLE space (id TEXT PRIMARY KEY);");
      db.run("INSERT INTO space (id) VALUES ('s-mac');");
    } finally {
      db.close();
    }
    const dbSize = statSync(capsDbPath).size;

    const profDir = join(paths.profilesDir, "local-dev");
    mkdirSync(profDir, { recursive: true });
    writeFileSync(
      join(profDir, "profile.json"),
      JSON.stringify({ name: "local-dev", host: "http://127.0.0.1:8081" }),
    );

    expect(resolveNodeContentDir(dataDir, "darwin")).toBe(contentDir);
    expect(resolveNodeContentDir(dataDir, "linux")).toBe(dataDir);

    const storage = measureNodeStorage(dataDir, { platform: "darwin" });
    expect(storage.databaseBytes).toBe(dbSize);
    expect(storage.blocksBytes).toBe(2048);
    expect(storage.sqlBytes).toBe(1024);
    expect(storage.otherBytes).toBe(0);
    expect(storage.totalBytes).toBe(dbSize + 3072);
    expect(formatStorageBytes(storage.totalBytes)).toContain("KB");

    const connected = await inspectConnectedClients(dataDir, {
      profilesDir: paths.profilesDir,
      port: 8081,
      platform: "darwin",
    });
    expect(connected.localProfiles).toEqual(["local-dev"]);
    expect(connected.spacesCount).toBe(1);
    expect(connected.source).toBe("sqlite+profiles");
  });

  test("inspectConnectedClients queries real SQLite with timezone-safe expiry check", async () => {
    const home = makeTempHome();
    const paths = resolveLocalNodePaths({ homeDir: home });
    ensureLocalNodeDirs(paths);
    const dataDir = join(home, "node-data");
    mkdirSync(dataDir, { recursive: true });

    const dbPath = join(dataDir, "caps.db");
    const mod = await import("bun:sqlite");
    const db = new mod.Database(dbPath, { create: true });
    try {
      db.run("CREATE TABLE space (id TEXT PRIMARY KEY);");
      db.run("CREATE TABLE delegation (id TEXT PRIMARY KEY, delegatee TEXT NOT NULL, expiry TEXT);");
      db.run("CREATE TABLE revocation (id TEXT PRIMARY KEY, revoked TEXT NOT NULL);");
      db.run("CREATE TABLE hook_subscription (id TEXT PRIMARY KEY, active INTEGER NOT NULL);");
      db.run("INSERT INTO space (id) VALUES ('s1'), ('s2');");
      db.run(
        "INSERT INTO delegation (id, delegatee, expiry) VALUES ('d1', 'did:key:zActiveTz', '2099-01-01T00:00:00+02:00'), ('d2', 'did:key:zNoExpiry', NULL), ('d3', 'did:key:zRevoked', '2099-01-01T00:00:00Z'), ('d4', 'did:key:zExpired', '2020-01-01T00:00:00Z');",
      );
      db.run("INSERT INTO revocation (id, revoked) VALUES ('r1', 'd3');");
      db.run("INSERT INTO hook_subscription (id, active) VALUES ('h1', 1), ('h2', 0);");
    } finally {
      db.close();
    }

    const connected = await inspectConnectedClients(dataDir, {
      profilesDir: paths.profilesDir,
      port: 8081,
      platform: "linux",
    });
    expect(connected.source).toBe("sqlite+profiles");
    expect(connected.spacesCount).toBe(2);
    expect(connected.hooksCount).toBe(1);
    expect(connected.activeDelegatesCount).toBe(2);
    expect(connected.delegates.sort()).toEqual(["did:key:zActiveTz", "did:key:zNoExpiry"]);
  });

  test("waitForNodeReady rejects with NODE_START_TIMEOUT when node never answers", async () => {
    const err = await waitForNodeReady("http://127.0.0.1:65432", {
      timeoutMs: 60,
      intervalMs: 15,
      fetchImpl: (async () => {
        throw new Error("connection refused");
      }) as typeof fetch,
    }).catch((e) => e);

    expect(err).toBeInstanceOf(CLIError);
    expect((err as CLIError).code).toBe("NODE_START_TIMEOUT");
    expect((err as CLIError).message).toContain("connection refused");
  });
});
