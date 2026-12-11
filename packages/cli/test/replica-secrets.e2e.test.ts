import "../../operations/test-support/test-bootstrap.mjs";
import { afterAll, beforeAll, describe, expect, test } from "bun:test";
import { Database } from "bun:sqlite";
import { TinyCloudNode, NodeWasmBindings, PrivateKeySigner } from "@tinycloud/node-sdk";
import { spawn, type ChildProcess } from "node:child_process";
import { randomBytes } from "node:crypto";
import { chmod, mkdir, mkdtemp, readFile, readdir, rm, stat, writeFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import { createServer } from "node:net";
import { join, resolve } from "node:path";
import { startUnregisteredLocationRegistry } from "../../node-sdk/src/test-support/unregistered-location-registry";
import type { UnregisteredLocationRegistry } from "../../node-sdk/src/test-support/unregistered-location-registry";

const NODE_BIN = process.env.TC_REPLICA_E2E_NODE_BIN;
const CLI = resolve(import.meta.dir, "../dist/index.js");
const NO_NETWORK = resolve(import.meta.dir, "../test-support/no-network.cjs");
const BOOTSTRAP = resolve(import.meta.dir, "../../operations/test-support/test-bootstrap.mjs");
const ambient = Object.fromEntries(Object.entries(process.env).filter(([key]) => !key.startsWith("TC_")));
const cliEnvBase = ambient;

type Profile = { privateKey: string; did: string; spaceId: string };
type Run = { code: number; stdout: Buffer; stderr: string };

const childProcesses = new Set<ChildProcess>();
const childClose = new WeakMap<ChildProcess, Promise<void>>();

function trackChild(child: ChildProcess): ChildProcess {
  let markClosed!: () => void;
  const closed = new Promise<void>((resolveClosed) => { markClosed = resolveClosed; });
  childClose.set(child, closed);
  childProcesses.add(child);
  child.on("error", () => {});
  child.once("close", () => {
    childProcesses.delete(child);
    markClosed();
  });
  return child;
}

async function stopChild(child: ChildProcess): Promise<void> {
  const closed = childClose.get(child);
  if (!closed) return;
  if (child.exitCode === null && child.signalCode === null) {
    try {
      child.kill("SIGTERM");
    } catch {
      // Cleanup continues to SIGKILL after the grace period.
    }
  }
  let timer!: ReturnType<typeof setTimeout>;
  const exited = await Promise.race([
    closed.then(() => true),
    new Promise<boolean>((resolveTimeout) => {
      timer = setTimeout(() => resolveTimeout(false), 2_000);
    }),
  ]);
  clearTimeout(timer);
  if (!exited) {
    try {
      child.kill("SIGKILL");
    } catch {
      // Await the close event even if the process already exited.
    }
    await closed;
  }
}

async function stopAllChildren(): Promise<void> {
  const results = await Promise.allSettled([...childProcesses].map(stopChild));
  if (results.some((result) => result.status === "rejected")) {
    throw new Error("test child process cleanup failed");
  }
}

function parseJson<T>(source: string, diagnostic: string): T {
  try {
    return JSON.parse(source) as T;
  } catch {
    throw new Error(diagnostic);
  }
}


async function freePort(): Promise<number> {
  const { promise, resolve: done, reject: fail } = Promise.withResolvers<number>();
  const server = createServer();
  server.once("error", fail);
  server.listen(0, "127.0.0.1", () => {
    const { port } = server.address() as { port: number };
    server.close(() => done(port));
  });
  return promise;
}
function secretValue(): string {
  return `tc733-${randomBytes(48).toString("base64url")}`;
}

describe.skipIf(!NODE_BIN)("tc replica Secrets against a real local SQLite node", () => {
  const originalHome = process.env.HOME;
  const originalTcHome = process.env.TC_HOME;
  let home: string;
  let temp: string;
  let nodeData: string;
  let host: string;
  let port: number;
  let registry: UnregisteredLocationRegistry;
  let node: ChildProcess | undefined;
  let secretsSpace: string;
  let syncGrantCid: string;
  let deviceDid: string;
  let encrypted: string;
  let encryptionNetworkId: string;
  let outOfScope: string;
  let secretsDir: string;
  const nodeSecret = randomBytes(48).toString("base64url");
  const ownerName = `TC733_${randomBytes(8).toString("hex").toUpperCase()}`;
  const legacyName = `${ownerName}_LEGACY`;
  const secretMarker = secretValue();
  const scopedMarker = secretValue();
  const outsideMarker = secretValue();
  const shortName = "secret-values";
  const catalogMarker = secretValue();

  async function startNode(): Promise<void> {
    let child: ChildProcess;
    try {
      child = trackChild(spawn(NODE_BIN!, [], {
        cwd: nodeData,
        env: {
          ...ambient,
          HOME: home,
          TC_HOME: home,
          USERPROFILE: home,
          TMPDIR: temp,
          TINYCLOUD_STORAGE__DATADIR: join(nodeData, "data"),
          TINYCLOUD_PORT: String(port),
          TINYCLOUD_ADDRESS: "127.0.0.1",
          ROCKET_PORT: String(port),
          ROCKET_ADDRESS: "127.0.0.1",
          TINYCLOUD_KEYS__TYPE: "Static",
          TINYCLOUD_KEYS__SECRET: nodeSecret,
        },
        stdio: ["ignore", "pipe", "pipe"],
      }));
    } catch {
      throw new Error("local node process could not start");
    }
    node = child;
    const launched = Promise.withResolvers<void>();
    let sawLaunch = false;
    let launchWindow = "";
    const fail = (message: string) => launched.reject(new Error(message));
    const onData = (chunk: Buffer) => {
      if (!sawLaunch) {
        launchWindow = (launchWindow + chunk.toString()).slice(-64);
        if (launchWindow.includes("Rocket has launched")) {
          sawLaunch = true;
          launched.resolve();
        }
      }
    };
    child.once("error", () => fail("local node process failed to start"));
    child.stdout?.on("data", onData);
    child.stderr?.on("data", onData);
    child.stdout?.on("error", () => fail("local node output stream failed"));
    child.stderr?.on("error", () => fail("local node output stream failed"));
    child.once("close", (code) => {
      if (!sawLaunch) fail(`local node exited before launch (${code ?? -1})`);
    });
    await launched.promise;
  }

  async function stopNode(): Promise<void> {
    const child = node;
    node = undefined;
    if (child) await stopChild(child);
  }

  async function tc(args: string[], profile: string, offline = false, stdin?: string): Promise<Run> {
    let child: ChildProcess;
    try {
      child = trackChild(spawn("node", [
        "--import", BOOTSTRAP,
        ...(offline ? ["--require", NO_NETWORK] : []), CLI, "-q", "--json", "--profile", profile, ...args,
      ], {
        cwd: home,
        env: {
          ...cliEnvBase,
          TMPDIR: temp, TC_HOME: home, HOME: home, TC_NO_NETWORK_LOG: join(home, "network.log"),
        },
        stdio: ["pipe", "pipe", "pipe"],
      }));
    } catch {
      throw new Error("local tc process could not start");
    }
    const stdout: Buffer[] = [];
    const stderr: Buffer[] = [];
    let failure: string | undefined;
    let closed = false;
    const fail = (message: string) => {
      if (failure !== undefined || closed) return;
      failure = message;
      void stopChild(child).catch(() => {});
    };
    child.once("error", () => fail("local tc process failed to start"));
    child.stdout?.on("data", (chunk: Buffer) => stdout.push(chunk));
    child.stderr?.on("data", (chunk: Buffer) => stderr.push(chunk));
    child.stdin?.on("error", () => fail("local tc input stream failed"));
    child.stdout?.on("error", () => fail("local tc output stream failed"));
    child.stderr?.on("error", () => fail("local tc output stream failed"));
    const result = new Promise<Run>((resolveRun, rejectRun) => {
      child.once("close", (code) => {
        closed = true;
        if (failure !== undefined) {
          rejectRun(new Error(failure));
          return;
        }
        resolveRun({
          code: code ?? -1,
          stdout: Buffer.concat(stdout),
          stderr: Buffer.concat(stderr).toString(),
        });
      });
    });
    try {
      child.stdin?.end(stdin ?? "");
    } catch {
      fail("local tc input stream failed");
    }
    return result;
  }

  async function ok<T = unknown>(args: string[], profile: string, stdin?: string): Promise<T> {
    const result = await tc(args, profile, false, stdin);
    if (result.code !== 0) throw new Error(`local tc command failed with exit ${result.code}`);
    return parseJson<T>(result.stdout.toString(), "local tc output unreadable");
  }

  async function readProfile(profile: string): Promise<Profile> {
    let source: string;
    try {
      source = await readFile(join(home, ".tinycloud", "profiles", profile, "profile.json"), "utf8");
    } catch {
      throw new Error("profile JSON unreadable: profile.json");
    }
    return parseJson<Profile>(source, "profile JSON unreadable: profile.json");
  }

  function expectedEnvelope(bytes: Buffer): boolean {
    try {
      const value = parseJson<Record<string, unknown>>(bytes.toString(), "replica envelope JSON unreadable");
      const metadata = value.metadata as Record<string, unknown> | undefined;
      return value.v === 2 &&
        value.alg === "x25519-mlkem768-hkdf-aes256gcm/v3" &&
        value.keyPath === `secrets/${ownerName.toLowerCase()}` &&
        value.networkId === encryptionNetworkId &&
        typeof value.keyVersion === "number" &&
        typeof value.encryptedSymmetricKey === "string" &&
        typeof value.encryptedSymmetricKeyHash === "string" &&
        typeof value.ciphertext === "string" &&
        metadata?.["x-vault-content-type"] === "application/json" &&
        !("symmetricKey" in value) &&
        !("plaintextKey" in value);
    } catch {
      return false;
    }
  }

  function secretReadMatches(bytes: Buffer, expected: string): boolean {
    try {
      const value = parseJson<{ value?: unknown }>(bytes.toString(), "Secrets result JSON unreadable");
      return value.value === expected;
    } catch {
      return false;
    }
  }

  function scopedSecretCountIsOne(bytes: Buffer): boolean {
    try {
      const value = parseJson<{ keys?: { key?: unknown }[] }>(bytes.toString(), "replica list JSON unreadable");
      return value.keys?.filter(({ key }) =>
        typeof key === "string" && key.startsWith("vault/secrets/scoped/"),
      ).length === 1;
    } catch {
      return false;
    }
  }

  function expiredGrantClassification(result: Run): boolean {
    if (result.code !== 5) return false;
    try {
      const value = parseJson<{ error?: { code?: unknown } }>(result.stderr, "expiry response JSON unreadable");
      return value.error?.code === "GRANT_EXPIRED";
    } catch {
      return false;
    }
  }

  function replicaStatusIsRevoked(result: Run): boolean {
    if (result.code !== 0) return false;
    try {
      const value = parseJson<{
        authority?: { state?: unknown };
        counts?: { keys?: unknown; contentMissing?: unknown; tombstones?: unknown };
      }>(result.stdout.toString(), "replica status JSON unreadable");
      return value.authority?.state === "revoked" &&
        value.counts?.keys === 0 &&
        value.counts.contentMissing === 0 &&
        value.counts.tombstones === 0;
    } catch {
      return false;
    }
  }

  async function walk(path: string): Promise<string[]> {
    const files: string[] = [];
    for (const entry of await readdir(path, { withFileTypes: true })) {
      const child = join(path, entry.name);
      if (entry.isDirectory()) files.push(...await walk(child));
      else files.push(child);
    }
    return files;
  }

  async function replicaBytes(): Promise<Buffer[]> {
    return Promise.all((await walk(secretsDir)).map((path) => readFile(path)));
  }

  async function secretRead(profile: string): Promise<Run> {
    return tc(["secrets", "get", ownerName], profile);
  }

  beforeAll(async () => {
    home = await mkdtemp(join(tmpdir(), "tc733-secrets-home-"));
    process.env.HOME = home;
    process.env.TC_HOME = home;
    registry = startUnregisteredLocationRegistry();
    temp = join(home, "tmp");
    await mkdir(temp, { mode: 0o700 });
    nodeData = await mkdtemp(join(temp, "node-"));
    port = await freePort();
    host = `http://127.0.0.1:${port}`;
    await startNode();
    const features = await (await fetch(`${host}/info`)).json() as { features?: string[] };
    expect(Array.isArray(features.features) && features.features.includes("kv-sync-v1")).toBe(true);

    await ok(["--host", host, "init", "--name", "owner", "--key-only"], "owner");
    const { profileConfigPath, withTinyCloudStateRoot, writeJsonAtomic } = await import("@tinycloud/operations/state");
    await withTinyCloudStateRoot(home, async () => {
      const path = profileConfigPath("owner");
      const profile = JSON.parse(await readFile(path, "utf8"));
      await writeJsonAtomic(path, { ...profile, tinycloudRegistryUrl: registry.url.origin });
    });
    await ok(["--host", host, "auth", "login", "--method", "local"], "owner");
    const network = await ok<{ networkId: string }>(["--host", host, "secrets", "network", "init"], "owner");
    encryptionNetworkId = network.networkId;
    // An older-format record, sealed to the network, as writers stored secrets before each had its own key.
    const { createSDKInstance } = await import("../src/lib/sdk.js");
    await withTinyCloudStateRoot(home, async () => {
      const writer = await createSDKInstance({
        profile: "owner", host, tinycloudRegistryUrl: registry.url.origin,
        verbose: false, noCache: false, quiet: true, replication: false, replicationDebug: false,
      });
      const stored = await writer.secrets.put(legacyName, secretMarker, { namedKey: false });
      expect(stored.ok).toBe(true);
    });
    await ok(["--host", host, "secrets", "put", ownerName, "--stdin"], "owner", secretMarker);
    outOfScope = `vault/private/${ownerName}`;
    // A random secret name and random bytes are test fixtures only.
    await ok(["--host", host, "secrets", "put", ownerName, "--scope", "TC733", "--stdin"], "owner", scopedMarker);
    const ownerProfile = await readProfile("owner");
    const ownerSigner = new PrivateKeySigner(ownerProfile.privateKey);
    const wasm = new NodeWasmBindings();
    const ownerAddress = await ownerSigner.getAddress();
    secretsSpace = wasm.makeSpaceId(ownerAddress, 1, "secrets");
    const ownerSdk = new TinyCloudNode({
      host,
      tinycloudRegistryUrl: registry.url.origin,
      privateKey: ownerProfile.privateKey,
      autoBootstrapAccount: false,
      autoCreateSpace: true,
      includeAccountRegistryPermissions: false,
      manifest: {
        app_id: "tc733-secrets-fixture",
        name: "TC-733 local fixture",
        defaults: false,
        includePublicSpace: false,
        prefix: "",
        space: "default",
        permissions: [
          { service: "tinycloud.kv", space: "secrets", path: "vault/private/", actions: ["put"] },
          { service: "tinycloud.kv", space: "secrets", path: "variables/", actions: ["put"] },
          { service: "tinycloud.sql", space: "secrets", path: "default", actions: ["schema", "write", "read"] },
        ],
      },
    });
    await ownerSdk.signIn();
    const privateWrite = await ownerSdk.kvForSpace(secretsSpace).put(outOfScope, outsideMarker);
    const variableWrite = await ownerSdk.kvForSpace(secretsSpace).put("variables/TC733", outsideMarker);
    expect(privateWrite.ok && variableWrite.ok).toBe(true);
    const catalog = ownerSdk.sqlForSpace(secretsSpace).db("default");
    const schema = await catalog.execute(`CREATE TABLE IF NOT EXISTS secret_records (
      scope TEXT NOT NULL, name TEXT NOT NULL, provider_id TEXT, custom_note TEXT,
      created_at TEXT NOT NULL, updated_at TEXT NOT NULL, last_tested TEXT,
      test_status TEXT, test_message TEXT, PRIMARY KEY(scope, name)
    )`);
    expect(schema.ok).toBe(true);
    const now = new Date().toISOString();
    const catalogWrite = await catalog.execute(
      "INSERT OR REPLACE INTO secret_records (scope, name, custom_note, created_at, updated_at) VALUES (?, ?, ?, ?, ?)",
      ["TC733", ownerName, catalogMarker, now, now],
    );
    expect(catalogWrite.ok).toBe(true);
    const sourceCatalog = await catalog.query(
      "SELECT custom_note FROM secret_records WHERE scope = ? AND name = ?",
      ["TC733", ownerName],
    );
    expect(sourceCatalog.ok && sourceCatalog.data.rows.length === 1 &&
      sourceCatalog.data.rows[0]?.[0] === catalogMarker).toBe(true);
    await ok(["profile", "create", "device", "--posture", "delegate-session", "--host", host, "--registry-url", registry.url.origin], "device");
    const deviceProfile = await readProfile("device");
    deviceDid = deviceProfile.did.split("#", 1)[0]!;
    await ok(["auth", "request", "--cap", `tinycloud.kv:${secretsSpace}:vault/secrets/:get,list,metadata,sync`, "--expiry", "7d", "--emit", "req.json"], "device");
    const grant = await tc(["auth", "grant", "req.json", "--yes"], "owner");
    if (grant.code !== 0) throw new Error("local owner could not issue replica grant");
    await writeFile(join(home, "grant.json"), grant.stdout);
    syncGrantCid = (await ok<{ delegationCid: string }>(["auth", "import", "grant.json"], "device")).delegationCid;
    const sync = await ok<{ sync: unknown }>(["replica", "sync", "--replica", shortName, "--space", secretsSpace, "--prefix", "vault/secrets/", "--allow-secrets"], "device");
    expect(sync.sync !== undefined).toBe(true);
    encrypted = `vault/secrets/${ownerName}`;
    secretsDir = join(home, ".tinycloud", "profiles", "device", "replicas", shortName);
  }, 180_000);
  afterAll(async () => {
    const stopped = await Promise.allSettled([
      stopAllChildren(),
      Promise.resolve().then(() => registry?.stop(true)),
    ]);
    try {
      for (const result of stopped) if (result.status === "rejected") throw result.reason;
    } finally {
      try {
        if (home) await rm(home, { recursive: true, force: true });
      } finally {
        if (originalHome === undefined) delete process.env.HOME;
        else process.env.HOME = originalHome;
        if (originalTcHome === undefined) delete process.env.TC_HOME;
        else process.env.TC_HOME = originalTcHome;
      }
    }
  });

  test("replicates_wrapped_keys_and_ciphertext_not_plaintext", async () => {
    const files = await replicaBytes();
    expect(files.some((bytes) => bytes.includes(Buffer.from(secretMarker)))).toBe(false);
    expect(files.some((bytes) => bytes.includes(Buffer.from(scopedMarker)))).toBe(false);
    const envelope = await tc(["replica", "get", encrypted, "--replica", shortName, "--raw"], "device");
    expect(envelope.code === 0 && expectedEnvelope(envelope.stdout)).toBe(true);
  });
  test("store_files_are_owner_only", async () => {
    const inspect = async (directory: string): Promise<void> => {
      expect((await stat(directory)).mode & 0o777).toBe(0o700);
      for (const entry of await readdir(directory, { withFileTypes: true })) {
        const path = join(directory, entry.name);
        if (entry.isDirectory()) await inspect(path);
        else expect((await stat(path)).mode & 0o777).toBe(0o600);
      }
    };
    await inspect(secretsDir);
  });


  test("decrypt_grant_is_independent", async () => {
    const legacy = await tc(["replica", "get", `vault/secrets/${legacyName}`, "--replica", shortName, "--raw"], "device");
    expect(legacy.code).toBe(0);
    expect(parseJson<{ v: number }>(legacy.stdout.toString(), "legacy envelope JSON unreadable").v).toBe(1);

    const denied = await secretRead("device");
    expect(denied.code !== 0).toBe(true);
    const ownerProfile = await readProfile("owner");
    const namedDecrypt = {
      service: "tinycloud.encryption",
      space: "encryption",
      path: `${encryptionNetworkId}/secrets/${ownerName.toLowerCase()}`,
      actions: ["decrypt"],
    };
    const readKv = {
      service: "tinycloud.kv",
      space: secretsSpace,
      path: encrypted,
      actions: ["get"],
    };
    const grantor = new TinyCloudNode({
      host,
      tinycloudRegistryUrl: registry.url.origin,
      privateKey: ownerProfile.privateKey,
      autoBootstrapAccount: false,
      autoCreateSpace: true,
      includeAccountRegistryPermissions: false,
      manifest: {
        app_id: "tc733-decrypt-grant",
        name: "TC-733 local decrypt grant",
        defaults: false,
        includePublicSpace: false,
        prefix: "",
        space: "default",
        permissions: [{
          service: "tinycloud.encryption",
          space: "encryption",
          path: encryptionNetworkId,
          actions: ["decrypt"],
        }, namedDecrypt, readKv],
      },
    });
    await grantor.signIn();
    const issued = await grantor.delegateTo(deviceDid, [{
      service: "tinycloud.encryption",
      space: "encryption",
      path: encryptionNetworkId,
      actions: ["decrypt"],
    }]);
    await writeFile(join(home, "decrypt-grant.json"), JSON.stringify(issued.delegation));
    await ok(["auth", "import", "decrypt-grant.json"], "device");
    const bareDenied = await secretRead("device");
    expect(bareDenied.code).toBe(5);
    expect(parseJson<{ error: { code: string }; value?: unknown }>(bareDenied.stderr, "refusal JSON unreadable")).toMatchObject({
      error: { code: "PERMISSION_DENIED" },
    });
    expect(!bareDenied.stdout.includes(Buffer.from(secretMarker)) && !bareDenied.stderr.includes(secretMarker)).toBe(true);

    const allowed = await tc(["secrets", "get", legacyName], "device");
    expect(allowed.code === 0 && secretReadMatches(allowed.stdout, secretMarker)).toBe(true);

    await ok(["profile", "create", "exact-device", "--posture", "delegate-session", "--host", host, "--registry-url", registry.url.origin], "exact-device");
    const exactDeviceDid = (await readProfile("exact-device")).did.split("#", 1)[0]!;
    const exact = await grantor.delegateTo(exactDeviceDid, [readKv, namedDecrypt]);
    await writeFile(join(home, "exact-decrypt-grant.json"), JSON.stringify(exact.delegation));
    await ok(["auth", "import", "exact-decrypt-grant.json"], "exact-device");
    const named = await secretRead("exact-device");
    expect(named.code === 0 && secretReadMatches(named.stdout, secretMarker)).toBe(true);
  }, 30_000);

  test("secrets_cli_fails_offline_without_local_plaintext", async () => {
    await stopNode();
    const cached = await tc(["replica", "get", encrypted, "--replica", shortName, "--raw"], "device", true);
    expect(cached.code === 0 && expectedEnvelope(cached.stdout)).toBe(true);
    const result = await tc(["secrets", "get", ownerName], "device", true);
    expect(result.code !== 0).toBe(true);
    expect(!result.stdout.includes(Buffer.from(secretMarker)) && !result.stderr.includes(secretMarker)).toBe(true);
    const files = await replicaBytes();
    expect(files.some((bytes) => bytes.includes(Buffer.from(secretMarker)))).toBe(false);
    // Proves offline CLI failure and absence of plaintext fixtures, not that node-side key release was reached.
  });
  test("excludes_sibling_prefix_and_sql_catalog", async () => {
    const files = await replicaBytes();
    for (const bytes of files) {
      expect(bytes.includes(Buffer.from(outOfScope))).toBe(false);
      expect(bytes.includes(Buffer.from("variables/"))).toBe(false);
      expect(bytes.includes(Buffer.from("secret_records"))).toBe(false);
      expect(bytes.includes(Buffer.from(outsideMarker))).toBe(false);
      expect(bytes.includes(Buffer.from(catalogMarker))).toBe(false);
    }
    const outside = await tc(["replica", "get", outOfScope, "--replica", shortName], "device");
    expect(outside.code === 2).toBe(true);
    const db = new Database(join(secretsDir, "replica.db"), { readonly: true });
    const tables = db.query("SELECT name FROM sqlite_master WHERE type = 'table'").all() as { name: string }[];
    db.close();
    expect(tables.some(({ name }) => name === "secret_records")).toBe(false);
    const listed = await tc(["replica", "list", "--replica", shortName], "device");
    expect(listed.code === 0 && scopedSecretCountIsOne(listed.stdout)).toBe(true);
  });

  test("secrets_sync_requires_opt_in", async () => {
    for (const [index, selector] of [
      ["--space", secretsSpace, "--prefix", "unrelated/"],
      ["--space", secretsSpace, "--prefix", "vault/secrets/"],
      ["--prefix", "vault"],
      ["--prefix", "vault/"],
    ].entries()) {
      const denied = await tc(["replica", "sync", "--replica", `denied-${index}`, ...selector], "device", true);
      expect(denied.code).toBe(2);
      expect(denied.stderr.includes(index === 2 ? "INVALID_REPLICATION_PREFIX" : "SECRETS_OPT_IN_REQUIRED")).toBe(true);
      // A refused sync creates no replica directory, so no replica.db or blobs exist either.
      await expect(stat(join(home, ".tinycloud", "profiles", "device", "replicas", `denied-${index}`)))
        .rejects.toMatchObject({ code: "ENOENT" });
    }
  });

  test("expiry_and_learned_revocation_survive_restart", async () => {
    if (node === undefined || node.exitCode !== null) await startNode();
    await ok(["profile", "create", "expiry-device", "--posture", "delegate-session", "--host", host, "--registry-url", registry.url.origin], "expiry-device");
    const expiryDevice = await readProfile("expiry-device");
    const expiryDid = expiryDevice.did.split("#", 1)[0]!;
    const ownerProfile = await readProfile("owner");
    const grantor = new TinyCloudNode({
      host,
      tinycloudRegistryUrl: registry.url.origin,
      privateKey: ownerProfile.privateKey,
      autoBootstrapAccount: false,
      autoCreateSpace: true,
      includeAccountRegistryPermissions: false,
      manifest: {
        app_id: "tc733-expiry-grant",
        name: "TC-733 expiring replica grant",
        defaults: false,
        includePublicSpace: false,
        prefix: "",
        space: "default",
        permissions: [{
          service: "tinycloud.kv",
          space: "secrets",
          path: "vault/secrets/",
          actions: ["get", "list", "metadata", "sync"],
        }],
      },
    });
    await grantor.signIn();
    const issued = await grantor.delegateTo(expiryDid, [{
      service: "tinycloud.kv",
      space: secretsSpace,
      path: "vault/secrets/",
      actions: ["get", "list", "metadata", "sync"],
    }], { expiry: "75s" });
    await writeFile(join(home, "expiry-grant.json"), JSON.stringify(issued.delegation));
    await ok(["auth", "import", "expiry-grant.json"], "expiry-device");
    await ok(["replica", "sync", "--replica", "expiry", "--space", secretsSpace, "--prefix", "vault/secrets/", "--allow-secrets"], "expiry-device");
    const expiryDir = join(home, ".tinycloud", "profiles", "expiry-device", "replicas", "expiry");
    const snapshotExpiryBlobs = async (): Promise<readonly (readonly [string, Buffer])[]> => {
      const blobRoot = `${join(expiryDir, "blobs")}/`;
      const paths = (await walk(expiryDir)).filter((path) => path.startsWith(blobRoot)).sort();
      return Promise.all(paths.map(async (path) => [path, await readFile(path)] as const));
    };
    const beforeExpiry = await snapshotExpiryBlobs();
    expect(beforeExpiry.length > 0).toBe(true);
    // The signed expiry is enforced by the node and CLI wall clocks; fake timers cannot advance either authority check.
    await Bun.sleep(77_000);
    const expired = await tc(["replica", "get", encrypted, "--replica", "expiry"], "expiry-device", true);
    expect(expiredGrantClassification(expired)).toBe(true);
    const afterExpiry = await snapshotExpiryBlobs();
    expect(afterExpiry.length === beforeExpiry.length).toBe(true);
    expect(afterExpiry.every(([path, bytes], index) =>
      path === beforeExpiry[index]![0] && bytes.equals(beforeExpiry[index]![1])
    )).toBe(true);

    const owner = new TinyCloudNode({
      host,
      tinycloudRegistryUrl: registry.url.origin,
      privateKey: ownerProfile.privateKey,
      autoBootstrapAccount: false,
      autoCreateSpace: true,
      includeAccountRegistryPermissions: false,
      manifest: {
        app_id: "tc733-secrets-e2e",
        name: "TC-733 local test owner",
        defaults: false,
        includePublicSpace: false,
        prefix: "",
        space: "default",
        permissions: [{ service: "tinycloud.delegation", space: "default", path: "", actions: ["revoke"] }],
      },
    });
    await owner.signIn();
    const revoked = await owner.revokeDelegation(syncGrantCid);
    if (!revoked.ok) throw new Error("local owner could not revoke replica grant");
    const sync = await tc(["replica", "sync", "--replica", shortName, "--allow-secrets"], "device");
    expect(sync.code === 5).toBe(true);
    const files = await walk(secretsDir);
    const blobs = files.filter((path) => path.includes(`${join(secretsDir, "blobs")}/`));
    expect(blobs.length === 0).toBe(true);
    const storedBytes = await Promise.all(files.map((path) => readFile(path)));
    expect(storedBytes.some((bytes) => bytes.includes(Buffer.from(encrypted)))).toBe(false);
    await stopNode();
    for (const args of [["replica", "get", encrypted, "--replica", shortName], ["replica", "list", "--replica", shortName]]) {
      expect((await tc(args, "device", true)).code === 5).toBe(true);
    }
    const status = await tc(["replica", "status", "--replica", shortName], "device", true);
    expect(replicaStatusIsRevoked(status)).toBe(true);
  }, 180_000);

});
