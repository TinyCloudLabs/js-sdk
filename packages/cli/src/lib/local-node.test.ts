import { afterEach, describe, expect, test } from "bun:test";
import {
  chmodSync,
  lstatSync,
  mkdirSync,
  mkdtempSync,
  readFileSync,
  rmSync,
  symlinkSync,
  writeFileSync,
} from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { CLIError } from "../output/errors.js";
import {
  ensureLocalNodeDirs,
  ensureNodeSecretEnv,
  findNodeBinary,
  formatStorageBytes,
  inspectConnectedClients,
  nodeContentDir,
  measureNodeStorage,
  readNodeSecretEnvForSpawn,
  redactSecret,
  renderNodeConfigToml,
  resolveLocalNodePaths,
  waitForNodeReady,
  writeNodeConfig,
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
  test("creates node.env atomically as 0600, never returns secret, and reuses existing secret on re-run", () => {
    const home = makeTempHome();
    const paths = resolveLocalNodePaths({ homeDir: home });
    ensureLocalNodeDirs(paths);

    const first = ensureNodeSecretEnv(paths.envFile, { stopAt: paths.root });
    expect(first.created).toBe(true);
    expect(first.rotated).toBe(false);
    expect(JSON.stringify(first)).not.toContain("TINYCLOUD_KEYS__SECRET");

    const mode = lstatSync(paths.envFile).mode & 0o777;
    expect(mode).toBe(0o600);

    const initialSecret = readNodeSecretEnvForSpawn(paths.envFile).TINYCLOUD_KEYS__SECRET;
    expect(initialSecret).toMatch(/^[A-Za-z0-9_-]{64}$/);

    const second = ensureNodeSecretEnv(paths.envFile, { stopAt: paths.root });
    expect(second.created).toBe(false);
    expect(second.rotated).toBe(false);
    expect(readNodeSecretEnvForSpawn(paths.envFile).TINYCLOUD_KEYS__SECRET).toBe(initialSecret);

    const redacted = redactSecret(`leaked TINYCLOUD_KEYS__SECRET=${initialSecret} and ${initialSecret}`, paths.envFile);
    expect(redacted).not.toContain(initialSecret);
    expect(redacted).toContain("[REDACTED]");
  });

  test("refuses symlinked node.env", () => {
    const home = makeTempHome();
    const paths = resolveLocalNodePaths({ homeDir: home });
    ensureLocalNodeDirs(paths);
    const decoy = join(home, "decoy.env");
    writeFileSync(decoy, "TINYCLOUD_KEYS__TYPE=Static\nTINYCLOUD_KEYS__SECRET=" + "a".repeat(64) + "\n");
    symlinkSync(decoy, paths.envFile);

    expect(() => ensureNodeSecretEnv(paths.envFile, { stopAt: paths.root })).toThrow(CLIError);
  });

  test("writes tinycloud.toml bound strictly to 127.0.0.1 with cors=true and zero secrets", () => {
    const home = makeTempHome();
    const paths = resolveLocalNodePaths({ homeDir: home });
    ensureLocalNodeDirs(paths);
    ensureNodeSecretEnv(paths.envFile, { stopAt: paths.root });
    const secret = readNodeSecretEnvForSpawn(paths.envFile).TINYCLOUD_KEYS__SECRET;

    writeNodeConfig(paths.configFile, { port: 18081, dataDir: paths.dataDir, stopAt: paths.root });
    const toml = readFileSync(paths.configFile, "utf8");
    expect(toml).toContain('address = "127.0.0.1"');
    expect(toml).toContain("port = 18081");
    expect(toml).toContain("cors = true");
    expect(toml).toContain("[global.storage]");
    expect(toml).toContain(`datadir = "${paths.dataDir}"`);
    expect(toml).toContain("[global.storage.blocks]");
    expect(toml).toContain('type = "Local"');
    expect(toml).toContain('type = "Static"');
    expect(toml).not.toContain(secret);
    expect(toml).not.toContain("TINYCLOUD_KEYS__SECRET");

    expect(() => renderNodeConfigToml({ host: "0.0.0.0", port: 8081, dataDir: paths.dataDir })).toThrow(CLIError);
  });

  test("discovers tinycloud-node cleanly in precedence order without matching @tinycloud/cli", () => {
    const home = makeTempHome();
    const paths = resolveLocalNodePaths({ homeDir: home });
    ensureLocalNodeDirs(paths);

    const pathDir = join(home, "path-bin");
    mkdirSync(pathDir, { recursive: true });
    // Put a decoy CLI named `tinycloud` (must NOT be picked!)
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

    // Installed binary beats PATH
    writeFileSync(paths.installedBinary, "#!/bin/sh\necho installed\n");
    chmodSync(paths.installedBinary, 0o755);
    expect(findNodeBinary({ paths, homeDir: home, env: { PATH: pathDir }, fixedCandidates: [] })).toEqual({
      path: paths.installedBinary,
      source: "installed",
    });
  });

  test("measures storage and inspects connected profiles/sqlite safely", async () => {
    const home = makeTempHome();
    const paths = resolveLocalNodePaths({ homeDir: home });
    ensureLocalNodeDirs(paths);
    mkdirSync(join(paths.dataDir, "blocks"), { recursive: true });
    mkdirSync(join(paths.dataDir, "sql"), { recursive: true });
    writeFileSync(join(paths.dataDir, "caps.db"), Buffer.alloc(4096));
    writeFileSync(join(paths.dataDir, "blocks", "obj1"), Buffer.alloc(2048));
    writeFileSync(join(paths.dataDir, "sql", "app.sqlite"), Buffer.alloc(1024));

    const profDir = join(paths.profilesDir, "local-dev");
    mkdirSync(profDir, { recursive: true });
    writeFileSync(
      join(profDir, "profile.json"),
      JSON.stringify({ name: "local-dev", host: "http://127.0.0.1:8081" }),
    );

    const storage = measureNodeStorage(paths.dataDir);
    expect(storage.databaseBytes).toBe(4096);
    expect(storage.blocksBytes).toBe(2048);
    expect(storage.sqlBytes).toBe(1024);
    expect(storage.totalBytes).toBe(7168);
    expect(formatStorageBytes(storage.totalBytes)).toBe("7.0 KB");

    const connected = await inspectConnectedClients(paths.dataDir, { profilesDir: paths.profilesDir, port: 8081 });
    expect(connected.localProfiles).toEqual(["local-dev"]);
  });

  test.each(["linux", "darwin"] as const)(
    "inspectConnectedClients queries real SQLite with timezone-safe expiry check (%s)",
    async (platform) => {
      const home = makeTempHome();
      const paths = resolveLocalNodePaths({ homeDir: home });
      ensureLocalNodeDirs(paths);

      // On macOS the node keeps its content in Storage.noindex (TC-1445).
      const contentDir = nodeContentDir(paths.dataDir, platform);
      expect(contentDir).toBe(platform === "darwin" ? join(paths.dataDir, "Storage.noindex") : paths.dataDir);
      mkdirSync(contentDir, { recursive: true });
      const dbPath = join(contentDir, "caps.db");
      const mod = await import("bun:sqlite");
      const db = new mod.Database(dbPath, { create: true });
      try {
        db.run("CREATE TABLE space (id TEXT PRIMARY KEY);");
        db.run("CREATE TABLE delegation (id TEXT PRIMARY KEY, delegatee TEXT NOT NULL, expiry TEXT);");
        db.run("CREATE TABLE revocation (id TEXT PRIMARY KEY, revoked TEXT NOT NULL);");
        db.run("CREATE TABLE hook_subscription (id TEXT PRIMARY KEY, active INTEGER NOT NULL);");
        db.run("INSERT INTO space (id) VALUES ('s1'), ('s2');");
        // Active with non-UTC offset (+02:00) in the future, NULL expiry, revoked active, and expired.
        db.run(
          "INSERT INTO delegation (id, delegatee, expiry) VALUES ('d1', 'did:key:zActiveTz', '2099-01-01T00:00:00+02:00'), ('d2', 'did:key:zNoExpiry', NULL), ('d3', 'did:key:zRevoked', '2099-01-01T00:00:00Z'), ('d4', 'did:key:zExpired', '2020-01-01T00:00:00Z');",
        );
        db.run("INSERT INTO revocation (id, revoked) VALUES ('r1', 'd3');");
        db.run("INSERT INTO hook_subscription (id, active) VALUES ('h1', 1), ('h2', 0);");
      } finally {
        db.close();
      }

      const connected = await inspectConnectedClients(paths.dataDir, {
        profilesDir: paths.profilesDir,
        port: 8081,
        platform,
      });
      expect(connected.source).toBe("sqlite+profiles");
      expect(connected.spacesCount).toBe(2);
      expect(connected.hooksCount).toBe(1);
      expect(connected.activeDelegatesCount).toBe(2);
      expect(connected.delegates.sort()).toEqual(["did:key:zActiveTz", "did:key:zNoExpiry"]);
    },
  );

  test("waitForNodeReady fails fast with redacted stderr when detached process exits early", async () => {
    const home = makeTempHome();
    const paths = resolveLocalNodePaths({ homeDir: home });
    ensureLocalNodeDirs(paths);
    ensureNodeSecretEnv(paths.envFile, { stopAt: paths.root });
    const secret = readNodeSecretEnvForSpawn(paths.envFile).TINYCLOUD_KEYS__SECRET;
    writeFileSync(
      paths.stderrLog,
      `binding failed: Address already in use (TINYCLOUD_KEYS__SECRET=${secret})\n`,
    );

    const err = await waitForNodeReady("http://127.0.0.1:65432", {
      timeoutMs: 5_000,
      pid: 999_999,
      isPidAlive: () => false,
      stderrLog: paths.stderrLog,
      envFile: paths.envFile,
    }).catch((e) => e);

    expect(err).toBeInstanceOf(CLIError);
    expect((err as CLIError).code).toBe("NODE_START_FAILED");
    expect((err as CLIError).message).toContain("Address already in use");
    expect((err as CLIError).message).not.toContain(secret);
  });
});
