import { afterEach, describe, expect, test } from "bun:test";
import { createHash } from "node:crypto";
import { chmodSync, existsSync, mkdirSync, mkdtempSync, readdirSync, readFileSync, rmSync, statSync, symlinkSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { dirname, join } from "node:path";
import { Command } from "commander";
import { parsePositiveInt, registerNodeCommand } from "../commands/node.js";
import { acquireInstallLock, HOLDER_MARGIN_MS, LOCK_MAX_AGE_MS } from "./install-lock.js";
import {
  ensureLocalNodeDirs,
  ensureNodeSecretEnv,
  readLocalNodeState,
  resolveLocalNodePaths,
  writeLocalNodeState,
  writeNodeConfig,
  type LocalNodePaths,
} from "./local-node.js";
import { LOCAL_NODE_SYSTEMD_UNIT, type NodeServiceDeps } from "./node-service.js";
import type { LocalNodeRemoteState, LocalNodeState } from "./local-node.js";
import type { NodeRelease } from "./node-release.js";
import type { CLIError } from "../output/errors.js";
import { NODE_PREVIOUS_BINARY_NAME, NODE_STAGED_BINARY_PREFIX, releaseVersionOf, runNodeUpdate, type NodeUpdateDeps } from "./node-update.js";

const OLD_BINARY = "#!/bin/sh\necho tinycloud-node 1.26.41\n";
const NEW_BINARY = "#!/bin/sh\necho tinycloud-node 1.26.42\n";
const NODE_DID = "did:key:z6MkNodeKeyStaysTheSame";
const TARGET = "x86_64-unknown-linux-gnu";
const sha256 = (text: string) => createHash("sha256").update(text).digest("hex");

const tempDirs: string[] = [];
afterEach(() => {
  while (tempDirs.length > 0) rmSync(tempDirs.pop()!, { recursive: true, force: true });
});

function release(binary = NEW_BINARY): NodeRelease {
  return {
    recommended: "1.26.42",
    targets: {
      [TARGET]: {
        target: TARGET,
        url: `https://github.com/TinyCloudLabs/tinycloud-node/releases/download/v1.26.42/tinycloud-node-${TARGET}.tar.xz`,
        sha256: "a".repeat(64),
        size: 1000,
        binary: { sha256: sha256(binary), size: Buffer.byteLength(binary) },
      },
    },
  } as unknown as NodeRelease;
}

interface Fixture {
  readonly home: string;
  readonly paths: LocalNodePaths;
  readonly systemctl: string[];
  readonly fetched: string[];
  readonly waits: number[];
  readonly envBefore: string;
  readonly dataFile: string;
  readonly deps: NodeUpdateDeps;
  readonly serviceDeps: NodeServiceDeps;
}

function writeExecutable(path: string, content: string): void {
  mkdirSync(dirname(path), { recursive: true });
  writeFileSync(path, content);
  chmodSync(path, 0o755);
}

function setup(options: {
  readonly binaryPath?: (paths: LocalNodePaths, home: string) => string;
  readonly ready?: Array<{ nodeId: string; version?: string } | Error>;
  readonly fetchContent?: string | Error;
  readonly before?: { healthy: boolean; nodeId?: string; version?: string };
  readonly state?: Partial<LocalNodeState>;
  readonly run?: NodeServiceDeps["run"];
} = {}): Fixture {
  const home = mkdtempSync(join(tmpdir(), "tc-node-update-test-"));
  tempDirs.push(home);
  const paths = resolveLocalNodePaths({ homeDir: home });
  ensureLocalNodeDirs(paths);
  ensureNodeSecretEnv(paths.envFile, { stopAt: paths.root });
  writeNodeConfig(paths.configFile, { port: 8081, dataDir: paths.dataDir, stopAt: paths.root });
  const dataFile = join(paths.dataDir, "blocks", "space-1.db");
  mkdirSync(dirname(dataFile), { recursive: true });
  writeFileSync(dataFile, "space data");
  writeExecutable(paths.installedBinary, OLD_BINARY);
  const binaryPath = options.binaryPath?.(paths, home) ?? paths.installedBinary;
  if (binaryPath !== paths.installedBinary) writeExecutable(binaryPath, OLD_BINARY);
  const unitFile = join(home, ".config", "systemd", "user", LOCAL_NODE_SYSTEMD_UNIT);
  mkdirSync(dirname(unitFile), { recursive: true });
  writeFileSync(unitFile, "[Unit]\n");
  writeLocalNodeState(paths.stateFile, {
    version: 1,
    binaryPath,
    host: "127.0.0.1",
    port: 8081,
    url: "http://127.0.0.1:8081",
    dataDir: paths.dataDir,
    configFile: paths.configFile,
    envFile: paths.envFile,
    nodeDid: NODE_DID,
    nodeVersion: "1.26.41",
    serviceManager: "systemd-user",
    serviceUnit: LOCAL_NODE_SYSTEMD_UNIT,
    serviceFile: unitFile,
    updatedAt: "2026-12-01T00:00:00.000Z",
    ...options.state,
  } as LocalNodeState);

  const systemctl: string[] = [];
  const serviceDeps: NodeServiceDeps = {
    platform: "linux",
    homeDir: home,
    run: (argv) => {
      const own = options.run?.(argv);
      if (own) return own;
      if (argv[0] === "systemctl" && argv[2] !== "show" && argv[2] !== "show-environment") {
        systemctl.push(argv.slice(1).join(" "));
      }
      if (argv[2] === "show") return { status: 0, stdout: "ActiveState=active\nMainPID=4242\n", stderr: "" };
      return { status: 0, stdout: "", stderr: "" };
    },
    checkLinger: () => true,
    isPidAlive: () => false,
    readPidCmdline: () => null,
    sendSignal: () => {},
    spawnDetached: (command) => {
      systemctl.push(`spawn ${command}`);
      return { pid: 5151 };
    },
  };
  const fetched: string[] = [];
  const waits: number[] = [];
  const ready = [...(options.ready ?? [{ nodeId: NODE_DID, version: "1.26.42" }])];
  const deps: NodeUpdateDeps = {
    serviceDeps,
    target: TARGET,
    release: release(),
    probeImpl: async () => ({ latencyMs: 1, ...(options.before ?? { healthy: true, nodeId: NODE_DID, version: "1.26.41" }) }),
    fetchNodeImpl: (async ({ destination }: { destination: string }) => {
      fetched.push(destination);
      if (options.fetchContent instanceof Error) throw options.fetchContent;
      writeExecutable(destination, options.fetchContent ?? NEW_BINARY);
      return { destination };
    }) as never,
    waitReadyImpl: (async (_url: string, { timeoutMs }: { timeoutMs: number }) => {
      waits.push(timeoutMs);
      const next = ready.length > 1 ? ready.shift()! : ready[0];
      if (next instanceof Error) throw next;
      return { healthy: true, latencyMs: 1, ...next };
    }) as never,
  };
  return { home, paths, systemctl, fetched, waits, envBefore: readFileSync(paths.envFile, "utf8"), dataFile, deps, serviceDeps };
}

function expectKeyAndDataKept(f: Fixture): void {
  expect(readFileSync(f.paths.envFile, "utf8")).toBe(f.envBefore);
  expect(statSync(f.paths.envFile).mode & 0o777).toBe(0o600);
  expect(readFileSync(f.dataFile, "utf8")).toBe("space data");
}

function leftovers(f: Fixture): string[] {
  return readdirSync(f.paths.binDir).filter((name) => name.startsWith(".tinycloud-node.update"));
}

describe("tinycloud node update", () => {
  test("is registered under `tinycloud node`", () => {
    const program = new Command();
    registerNodeCommand(program);
    const update = program.commands.find((c) => c.name() === "node")?.commands.find((c) => c.name() === "update");
    expect(update).toBeDefined();
    expect(update!.options.map((o) => o.long)).toEqual(["--timeout"]);
  });

  test("--timeout takes whole milliseconds only", () => {
    expect(parsePositiveInt("30000", "--timeout")).toBe(30000);
    for (const raw of ["30s", "1e3", "1.5", "-5", "0", ""]) {
      expect(() => parsePositiveInt(raw, "--timeout")).toThrow("--timeout must be a positive integer");
    }
  });

  test("swaps in the pinned release, keeps the previous one, and keeps the node key and data", async () => {
    const f = setup();
    const result = await runNodeUpdate({}, f.deps);

    expect(result).toMatchObject({
      updated: true,
      upToDate: true,
      version: "1.26.42",
      previousVersion: "1.26.41",
      binaryPath: f.paths.installedBinary,
      previousBinaryPath: join(f.paths.binDir, NODE_PREVIOUS_BINARY_NAME),
      nodeDid: NODE_DID,
    });
    expect(f.fetched).toHaveLength(1);
    expect(f.fetched[0]!.startsWith(join(f.paths.binDir, NODE_STAGED_BINARY_PREFIX))).toBe(true);
    expect(readFileSync(f.paths.installedBinary, "utf8")).toBe(NEW_BINARY);
    expect(statSync(f.paths.installedBinary).mode & 0o777).toBe(0o755);
    expect(readFileSync(join(f.paths.binDir, NODE_PREVIOUS_BINARY_NAME), "utf8")).toBe(OLD_BINARY);
    expect(f.systemctl).toEqual([`--user stop ${LOCAL_NODE_SYSTEMD_UNIT}`, `--user start ${LOCAL_NODE_SYSTEMD_UNIT}`]);
    expect(readLocalNodeState(f.paths.stateFile)).toMatchObject({ binaryPath: f.paths.installedBinary, nodeDid: NODE_DID, nodeVersion: "1.26.42" });
    expectKeyAndDataKept(f);
    expect(leftovers(f)).toEqual([]);
  });

  test("does nothing when the node already runs the pinned release", async () => {
    const f = setup({ before: { healthy: true, nodeId: NODE_DID, version: "1.26.42" } });
    writeExecutable(f.paths.installedBinary, NEW_BINARY);
    const result = await runNodeUpdate({}, f.deps);

    expect(result).toMatchObject({ action: "up-to-date", updated: false, upToDate: true, version: "1.26.42", binaryPath: f.paths.installedBinary });
    expect(f.fetched).toEqual([]);
    expect(f.systemctl).toEqual([]);
    expect(existsSync(join(f.paths.binDir, NODE_PREVIOUS_BINARY_NAME))).toBe(false);
  });

  test("puts the previous release back when the new one does not come up healthy", async () => {
    const f = setup({
      ready: [new Error("Local tinycloud-node at http://127.0.0.1:8081 did not become ready within 30s"), { nodeId: NODE_DID, version: "1.26.41" }],
    });

    await expect(runNodeUpdate({}, f.deps)).rejects.toMatchObject({ code: "NODE_UPDATE_ROLLED_BACK" });
    expect(readFileSync(f.paths.installedBinary, "utf8")).toBe(OLD_BINARY);
    expect(existsSync(join(f.paths.binDir, NODE_PREVIOUS_BINARY_NAME))).toBe(false);
    expect(f.systemctl).toEqual([
      `--user stop ${LOCAL_NODE_SYSTEMD_UNIT}`,
      `--user start ${LOCAL_NODE_SYSTEMD_UNIT}`,
      `--user stop ${LOCAL_NODE_SYSTEMD_UNIT}`,
      `--user start ${LOCAL_NODE_SYSTEMD_UNIT}`,
    ]);
    expect(readLocalNodeState(f.paths.stateFile)).toMatchObject({ binaryPath: f.paths.installedBinary, nodeVersion: "1.26.41" });
    expectKeyAndDataKept(f);
    expect(leftovers(f)).toEqual([]);
  });

  test("gives the previous release the full start-up time, even with a short --timeout", async () => {
    const f = setup({ ready: [new Error("did not become ready"), { nodeId: NODE_DID, version: "1.26.41" }] });

    await expect(runNodeUpdate({ readyTimeoutMs: 1 }, f.deps)).rejects.toMatchObject({ code: "NODE_UPDATE_ROLLED_BACK" });
    expect(f.waits).toEqual([1, 30_000]);
  });

  test("puts the previous release back when the node comes up with another node ID or version", async () => {
    for (const wrong of [{ nodeId: "did:key:z6MkSomeOtherNode", version: "1.26.42" }, { nodeId: NODE_DID, version: "1.26.41" }]) {
      const f = setup({ ready: [wrong, { nodeId: NODE_DID, version: "1.26.41" }] });
      const failure = (await runNodeUpdate({}, f.deps).catch((error: Error) => error)) as Error;
      expect(failure).toMatchObject({ code: "NODE_UPDATE_ROLLED_BACK" });
      expect(failure.message).toContain(wrong.nodeId === NODE_DID ? "reports version 1.26.41" : "node ID did:key:z6MkSomeOtherNode");
      expect(readFileSync(f.paths.installedBinary, "utf8")).toBe(OLD_BINARY);
      expectKeyAndDataKept(f);
    }
  });

  test("leaves the running node alone when the download fails or does not match the pin", async () => {
    for (const fetchContent of [new Error("connection reset"), "#!/bin/sh\necho something else\n"]) {
      const f = setup({ fetchContent });
      await expect(runNodeUpdate({}, f.deps)).rejects.toThrow(
        fetchContent instanceof Error ? "connection reset" : "does not match the pin",
      );
      expect(f.systemctl).toEqual([]);
      expect(readFileSync(f.paths.installedBinary, "utf8")).toBe(OLD_BINARY);
      expect(existsSync(join(f.paths.binDir, NODE_PREVIOUS_BINARY_NAME))).toBe(false);
      expect(leftovers(f)).toEqual([]);
    }
  });

  test("moves a node that runs another executable onto the installed release, and back on failure", async () => {
    const elsewhere = (_paths: LocalNodePaths, home: string) => join(home, "opt", "bin", "tinycloud-node");
    const ok = setup({ binaryPath: elsewhere });
    const result = await runNodeUpdate({}, ok.deps);
    expect(result).toMatchObject({ updated: true, binaryPath: ok.paths.installedBinary, previousBinaryPath: join(ok.home, "opt", "bin", "tinycloud-node") });
    // The node ran the other executable: the managed copy it replaced is not kept as a release to go back to.
    expect(existsSync(join(ok.paths.binDir, NODE_PREVIOUS_BINARY_NAME))).toBe(false);
    expect(readFileSync(join(ok.home, "opt", "bin", "tinycloud-node"), "utf8")).toBe(OLD_BINARY);
    const unit = readFileSync(join(ok.home, ".config", "systemd", "user", LOCAL_NODE_SYSTEMD_UNIT), "utf8");
    expect(unit).toContain(`ExecStart="${ok.paths.installedBinary}" serve`);
    expect(readLocalNodeState(ok.paths.stateFile)?.binaryPath).toBe(ok.paths.installedBinary);

    const bad = setup({ binaryPath: elsewhere, ready: [new Error("exited before becoming ready"), { nodeId: NODE_DID, version: "1.26.41" }] });
    await expect(runNodeUpdate({}, bad.deps)).rejects.toMatchObject({ code: "NODE_UPDATE_ROLLED_BACK" });
    const restored = readFileSync(join(bad.home, ".config", "systemd", "user", LOCAL_NODE_SYSTEMD_UNIT), "utf8");
    expect(restored).toContain(`ExecStart="${join(bad.home, "opt", "bin", "tinycloud-node")}" serve`);
    expect(readLocalNodeState(bad.paths.stateFile)?.binaryPath).toBe(join(bad.home, "opt", "bin", "tinycloud-node"));
    expect(readFileSync(bad.paths.installedBinary, "utf8")).toBe(OLD_BINARY);
    expectKeyAndDataKept(bad);
  });

  test("says where the previous release is when it cannot start it again either", async () => {
    const f = setup({ ready: [new Error("not ready")] });
    const failure = (await runNodeUpdate({}, f.deps).catch((error: CLIError) => error)) as CLIError;
    expect(failure).toMatchObject({ code: "NODE_UPDATE_ROLLBACK_FAILED" });
    expect(failure.metadata?.hint).toContain(f.paths.installedBinary);
    expect(readFileSync(f.paths.installedBinary, "utf8")).toBe(OLD_BINARY);
    expectKeyAndDataKept(f);
  });

  test("refuses to move a node onto an older release than the one it runs or has on record", async () => {
    for (const newer of [
      { before: { healthy: true, nodeId: NODE_DID, version: "1.26.43" } },
      { before: { healthy: false }, state: { nodeVersion: "tinycloud-node 1.27.0" } },
    ]) {
      const f = setup(newer);
      const failure = (await runNodeUpdate({}, f.deps).catch((error: CLIError) => error)) as CLIError;
      expect(failure).toMatchObject({ code: "NODE_NEWER_THAN_PIN" });
      expect(failure.message).toContain("newer than 1.26.42");
      expect(failure.metadata?.hint).toContain("tinycloud upgrade");
      expect(f.fetched).toEqual([]);
      expect(f.systemctl).toEqual([]);
      expect(readFileSync(f.paths.installedBinary, "utf8")).toBe(OLD_BINARY);
    }
  });

  test("starts a stopped node that has the pinned release installed, and checks it comes up on it", async () => {
    const f = setup({ before: { healthy: false } });
    writeExecutable(f.paths.installedBinary, NEW_BINARY);
    const result = await runNodeUpdate({}, f.deps);

    expect(result).toMatchObject({ action: "started", updated: false, upToDate: true, version: "1.26.42", nodeDid: NODE_DID });
    expect(f.fetched).toEqual([]);
    expect(f.systemctl).toEqual([`--user start ${LOCAL_NODE_SYSTEMD_UNIT}`]);
    expect(readLocalNodeState(f.paths.stateFile)).toMatchObject({ nodeVersion: "1.26.42" });
  });

  test("restarts a node still running an older release when the pinned one is already installed", async () => {
    const f = setup({ before: { healthy: true, nodeId: NODE_DID, version: "1.26.41" } });
    writeExecutable(f.paths.installedBinary, NEW_BINARY);
    const result = await runNodeUpdate({}, f.deps);

    expect(result).toMatchObject({ action: "restarted", updated: true, version: "1.26.42" });
    expect(f.fetched).toEqual([]);
    expect(f.systemctl).toEqual([`--user stop ${LOCAL_NODE_SYSTEMD_UNIT}`, `--user start ${LOCAL_NODE_SYSTEMD_UNIT}`]);
  });

  test("reports a pinned release that is installed but does not come up on it", async () => {
    const f = setup({ before: { healthy: false }, ready: [{ nodeId: NODE_DID, version: "1.26.41" }] });
    writeExecutable(f.paths.installedBinary, NEW_BINARY);
    const failure = (await runNodeUpdate({}, f.deps).catch((error: CLIError) => error)) as CLIError;
    expect(failure).toMatchObject({ code: "NODE_UPDATE_START_FAILED" });
    expect(failure.message).toContain("reports version 1.26.41");
  });

  test("keeps a background-process node a background process, and keeps what changed meanwhile on rollback", async () => {
    const elsewhere = (_paths: LocalNodePaths, home: string) => join(home, "opt", "bin", "tinycloud-node");
    const detached = { serviceManager: "detached-pid" as const };
    const ok = setup({ binaryPath: elsewhere, state: detached });
    const unitFile = join(ok.home, ".config", "systemd", "user", LOCAL_NODE_SYSTEMD_UNIT);
    const unitBefore = readFileSync(unitFile, "utf8");
    await expect(runNodeUpdate({}, ok.deps)).resolves.toMatchObject({ updated: true, serviceManager: "detached-pid" });
    expect(ok.systemctl).toEqual([`spawn ${ok.paths.installedBinary}`]);
    expect(readFileSync(unitFile, "utf8")).toBe(unitBefore);
    expect(readLocalNodeState(ok.paths.stateFile)).toMatchObject({ serviceManager: "detached-pid", binaryPath: ok.paths.installedBinary });

    const bad = setup({ binaryPath: elsewhere, state: detached, ready: [new Error("exited before becoming ready"), { nodeId: NODE_DID, version: "1.26.41" }] });
    const remote: LocalNodeRemoteState = {
      provider: "tailscale", mode: "tailscale-serve", url: "https://node.example.test", target: "http://127.0.0.1:8081", enabledAt: "2026-12-15T00:00:00.000Z",
    };
    const waitReady = bad.deps.waitReadyImpl!;
    const deps: NodeUpdateDeps = {
      ...bad.deps,
      // Another command records remote access while the new release is starting.
      waitReadyImpl: (async (url: string, options: { timeoutMs: number }) => {
        const current = readLocalNodeState(bad.paths.stateFile)!;
        writeLocalNodeState(bad.paths.stateFile, { ...current, remote });
        return waitReady(url, options as never);
      }) as never,
    };
    await expect(runNodeUpdate({}, deps)).rejects.toMatchObject({ code: "NODE_UPDATE_ROLLED_BACK" });
    expect(bad.systemctl).toEqual([`spawn ${bad.paths.installedBinary}`, `spawn ${join(bad.home, "opt", "bin", "tinycloud-node")}`]);
    expect(readLocalNodeState(bad.paths.stateFile)).toMatchObject({
      serviceManager: "detached-pid",
      binaryPath: join(bad.home, "opt", "bin", "tinycloud-node"),
      nodeVersion: "1.26.41",
      remote,
    });
    expect(readFileSync(bad.paths.installedBinary, "utf8")).toBe(OLD_BINARY);
  });

  test("reports a failure to stop the node as it is, before anything is swapped", async () => {
    const f = setup({
      run: (argv) => {
        if (argv[0] === "systemctl" && argv[2] === "stop") throw new Error("systemd is not reachable");
        return undefined as never;
      },
    });
    const failure = (await runNodeUpdate({}, f.deps).catch((error: Error) => error)) as Error;
    expect(failure.message).toBe("systemd is not reachable");
    expect(readFileSync(f.paths.installedBinary, "utf8")).toBe(OLD_BINARY);
    expect(existsSync(join(f.paths.binDir, NODE_PREVIOUS_BINARY_NAME))).toBe(false);
    expect(leftovers(f)).toEqual([]);
  });

  test("runs one update at a time", async () => {
    const f = setup();
    const held = acquireInstallLock(f.paths.binDir)!;
    try {
      await expect(runNodeUpdate({}, f.deps)).rejects.toMatchObject({ code: "NODE_UPDATE_IN_PROGRESS" });
      expect(f.fetched).toEqual([]);
    } finally {
      held.release();
    }
    await expect(runNodeUpdate({}, f.deps)).resolves.toMatchObject({ updated: true });
  });

  test("treats a recorded path that resolves to the managed executable as the managed executable", async () => {
    for (const recorded of [
      (paths: LocalNodePaths) => `${paths.binDir}/./${"tinycloud-node"}`,
      (paths: LocalNodePaths, home: string) => {
        const link = join(home, "link-to-node");
        symlinkSync(paths.installedBinary, link);
        return link;
      },
    ]) {
      const f = setup({ binaryPath: recorded });
      const result = await runNodeUpdate({}, f.deps);
      expect(result).toMatchObject({ updated: true, previousBinaryPath: join(f.paths.binDir, NODE_PREVIOUS_BINARY_NAME) });
      // The same executable: the service starts again as it is, not rewritten for another path.
      expect(f.systemctl).toEqual([`--user stop ${LOCAL_NODE_SYSTEMD_UNIT}`, `--user start ${LOCAL_NODE_SYSTEMD_UNIT}`]);
    }
  });

  test("checks the node ID on record before changing anything", async () => {
    const cases: Array<{ options: Parameters<typeof setup>[0]; code: string }> = [
      { options: { state: { nodeDid: undefined } }, code: "NODE_UPDATE_IDENTITY_UNKNOWN" },
      { options: { before: { healthy: true, nodeId: "did:key:z6MkSomeOtherNode", version: "1.26.41" } }, code: "NODE_UPDATE_IDENTITY_CHANGED" },
      { options: { before: { healthy: true, version: "1.26.41" } }, code: "NODE_UPDATE_IDENTITY_CHANGED" },
    ];
    for (const { options, code } of cases) {
      const f = setup(options);
      await expect(runNodeUpdate({}, f.deps)).rejects.toMatchObject({ code });
      expect(f.fetched).toEqual([]);
      expect(f.systemctl).toEqual([]);
    }
  });

  test("puts the previous release back when the new one reports no release version", async () => {
    for (const version of [undefined, "dev"]) {
      const f = setup({ ready: [{ nodeId: NODE_DID, ...(version ? { version } : {}) }, { nodeId: NODE_DID, version: "1.26.41" }] });
      const failure = (await runNodeUpdate({}, f.deps).catch((error: Error) => error)) as Error;
      expect(failure).toMatchObject({ code: "NODE_UPDATE_ROLLED_BACK" });
      expect(failure.message).toContain(version ? "reports version dev instead of 1.26.42" : "reports no release version instead of 1.26.42");
      expect(readFileSync(f.paths.installedBinary, "utf8")).toBe(OLD_BINARY);
    }
  });

  test("refuses a running node that reports no release, without falling back to the release on record", async () => {
    for (const version of [undefined, "dev"]) {
      const f = setup({ before: { healthy: true, nodeId: NODE_DID, ...(version ? { version } : {}) }, state: { nodeVersion: "1.26.41" } });
      const failure = (await runNodeUpdate({}, f.deps).catch((error: CLIError) => error)) as CLIError;
      expect(failure).toMatchObject({ code: "NODE_UPDATE_VERSION_UNKNOWN" });
      expect(failure.message).toContain("The node was not changed");
      expect(failure.metadata?.hint).toContain("tinycloud node status");
      expect(f.fetched).toEqual([]);
      expect(f.systemctl).toEqual([]);
      expect(readFileSync(f.paths.installedBinary, "utf8")).toBe(OLD_BINARY);
    }
    // Even with the pinned executable on disk: the running node may be a newer build.
    const onPin = setup({ before: { healthy: true, nodeId: NODE_DID } });
    writeExecutable(onPin.paths.installedBinary, NEW_BINARY);
    await expect(runNodeUpdate({}, onPin.deps)).rejects.toMatchObject({ code: "NODE_UPDATE_VERSION_UNKNOWN" });
    expect(onPin.systemctl).toEqual([]);
  });

  test("refuses a stopped node with no release on record unless it already has the pinned executable", async () => {
    for (const nodeVersion of [undefined, "dev"]) {
      const f = setup({ before: { healthy: false }, state: { nodeVersion } });
      const failure = (await runNodeUpdate({}, f.deps).catch((error: CLIError) => error)) as CLIError;
      expect(failure).toMatchObject({ code: "NODE_UPDATE_VERSION_UNKNOWN" });
      expect(failure.metadata?.hint).toContain("tinycloud node start");
      expect(f.fetched).toEqual([]);
      expect(f.systemctl).toEqual([]);
      expect(readFileSync(f.paths.installedBinary, "utf8")).toBe(OLD_BINARY);
    }
    // The pinned executable is its own proof of release: a stopped node on it is started.
    const pinned = setup({ before: { healthy: false }, state: { nodeVersion: undefined } });
    writeExecutable(pinned.paths.installedBinary, NEW_BINARY);
    await expect(runNodeUpdate({}, pinned.deps)).resolves.toMatchObject({ action: "started", version: "1.26.42" });
    expect(readLocalNodeState(pinned.paths.stateFile)?.nodeVersion).toBe("1.26.42");
  });

  test("stops before the swap when the lock is no longer this update's", async () => {
    const f = setup();
    const lapsed = { generation: 1, valid: () => false, release: () => {} };
    await expect(runNodeUpdate({}, { ...f.deps, acquireLockImpl: () => lapsed })).rejects.toMatchObject({ code: "NODE_UPDATE_LOCK_EXPIRED" });
    expect(f.systemctl).toEqual([]);
    expect(readFileSync(f.paths.installedBinary, "utf8")).toBe(OLD_BINARY);
    expect(leftovers(f)).toEqual([]);
  });

  test("waits for the new release no longer than the update holds the lock", async () => {
    const f = setup();
    await runNodeUpdate({ readyTimeoutMs: 10 * 60 * 60 * 1000 }, f.deps);
    expect(f.waits).toHaveLength(1);
    expect(f.waits[0]!).toBeLessThanOrEqual(LOCK_MAX_AGE_MS - HOLDER_MARGIN_MS);
    expect(f.waits[0]!).toBeGreaterThan(LOCK_MAX_AGE_MS - HOLDER_MARGIN_MS - 60_000);
  });

  test("a managed copy it cannot remove after a good update leaves the update in place", async () => {
    const f = setup({ binaryPath: (_paths, home) => join(home, "opt", "bin", "tinycloud-node") });
    const previous = join(f.paths.binDir, NODE_PREVIOUS_BINARY_NAME);
    const waitReady = f.deps.waitReadyImpl!;
    const result = await runNodeUpdate({}, {
      ...f.deps,
      // Once the swap is done, the backup becomes a directory with content, which `rm` without recursion refuses.
      waitReadyImpl: (async (...args: Parameters<typeof waitReady>) => {
        rmSync(previous, { force: true });
        mkdirSync(join(previous, "kept"), { recursive: true });
        return waitReady(...args);
      }) as typeof waitReady,
    });
    expect(result).toMatchObject({ action: "updated", binaryPath: f.paths.installedBinary });
    expect(readFileSync(f.paths.installedBinary, "utf8")).toBe(NEW_BINARY);
    expect(readLocalNodeState(f.paths.stateFile)).toMatchObject({ binaryPath: f.paths.installedBinary, nodeVersion: "1.26.42" });
  });

  test("asks for setup when there is no local node", async () => {
    const home = mkdtempSync(join(tmpdir(), "tc-node-update-test-"));
    tempDirs.push(home);
    await expect(runNodeUpdate({}, { serviceDeps: { platform: "linux", homeDir: home }, target: TARGET, release: release() }))
      .rejects.toMatchObject({ code: "LOCAL_NODE_NOT_CONFIGURED" });
  });

  test("reads the release version out of what /info reports", () => {
    expect(releaseVersionOf("1.26.42")).toBe("1.26.42");
    expect(releaseVersionOf("v1.26.42")).toBe("1.26.42");
    expect(releaseVersionOf("tinycloud-node 1.26.42 (abc123)")).toBe("1.26.42");
    expect(releaseVersionOf("dev")).toBeNull();
    expect(releaseVersionOf(undefined)).toBeNull();
  });
});
