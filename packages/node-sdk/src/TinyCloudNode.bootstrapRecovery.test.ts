import "../../operations/test-support/test-bootstrap.mjs";
import { afterEach, describe, expect, mock, test } from "bun:test";
import {
  AccountService,
  ErrorCodes,
  KVService,
  authorizationVerdictOf,
  bootstrapSteps,
  submitHostDelegation,
  err,
  serviceError,
  type BootstrapStep,
  type IServiceContext,
} from "@tinycloud/sdk-core";
import {
  BOOTSTRAP_COMPLETION_MARKER_KEY,
  BOOTSTRAP_COMPLETION_MARKER_VERSION,
  TinyCloudNode,
} from "./TinyCloudNode";

const ADDRESS = "0x0000000000000000000000000000000000000001";
const HOST = "https://tinycloud.test";
const MARKER_STEP = "marker:put";

type Fault = {
  boundary: string;
  call?: number;
  beforeCommit?: boolean;
  error?: Error;
};

type FakeSession = {
  spaceId: string;
  delegationHeader: { Authorization: string };
  delegationCid: string;
  verificationMethod: string;
  jwk: object;
};

/**
 * In-memory durable side effects for the complete bootstrap ceremony.  Faults
 * deliberately happen at the boundary after a mutation by default: this is
 * the process-death window TC-393 must recover from.
 */
class FakeCloud {
  readonly hostedSpaces = new Set<string>();
  readonly sessions = new Set<string>();
  readonly activatedSpaces = new Set<string>();
  readonly kv = new Map<string, unknown>();
  readonly markerKey = `tinycloud:pkh:eip155:1:${ADDRESS}:account/${BOOTSTRAP_COMPLETION_MARKER_KEY}`;
  readonly registry = new Map<string, object>();
  readonly appRecords = new Map<string, object>();
  readonly schemasApplied = new Set<string>();
  readonly encryptionAssumeMissing: boolean[] = [];
  networkCreated = false;
  registerBatchCalls = 0;
  registerMissingCalls = 0;
  readonly calls = new Map<string, number>();
  readonly boundaries: string[] = [];
  fault?: Fault;

  callCount(boundary: string): number {
    return this.calls.get(boundary) ?? 0;
  }

  ceremonyCallCount(): number {
    return this.boundaries.filter((boundary) => boundary !== "marker:get").length;
  }

  at(boundary: string, commit: () => void): void {
    this.boundaries.push(boundary);
    const call = this.callCount(boundary) + 1;
    this.calls.set(boundary, call);
    const fault = this.fault;
    const failsHere = fault?.boundary === boundary && (fault.call ?? 1) === call;
    if (failsHere && fault?.beforeCommit) {
      throw fault.error ?? new Error(`killed before ${boundary}`);
    }
    commit();
    if (failsHere) {
      throw fault.error ?? new Error(`killed after ${boundary}`);
    }
  }

  completeArtifacts(steps: BootstrapStep[]): void {
    for (const step of steps) {
      if (step.kind === "host") expect(this.hostedSpaces.has(step.spaceId)).toBe(true);
      if (step.kind === "activate") expect(this.activatedSpaces.has(step.spaceId)).toBe(true);
    }
    expect(this.registry.size).toBe(ACCOUNT_SPACE_NAMES.length);
    expect(this.appRecords.size).toBeGreaterThan(0);
    expect(this.schemasApplied.size).toBe(2);
    expect(this.networkCreated).toBe(true);
  }
}

function makeNode(): TinyCloudNode {
  const node = Reflect.construct(TinyCloudNode, [{
    wasmBindings: {
      makeSpaceId(address: string, chainId: number, name: string) {
        return `tinycloud:pkh:eip155:${chainId}:${address}:${name}`;
      },
      createSessionManager() {
        return {
          createSessionKey: (id: string) => id,
          replaceSessionKey: (_jwk: object, keyId: string) => keyId,
          renameSessionKeyId: () => {},
          getDID: (keyId: string) => `did:key:${keyId}`,
          jwk: () => JSON.stringify({ kty: "OKP", crv: "Ed25519", x: "test" }),
        };
      },
    },
  }]);
  Reflect.set(node, "_address", ADDRESS);
  return node;
}

test("a truncated bootstrap step array cannot write a completion marker", async () => {
  const node = makeNode();
  const put = mock(async () => ({ ok: true, data: { data: undefined } }));
  const scope = { kv: () => ({ put }) };
  const write = Reflect.get(node, "writeBootstrapCompletionMarker");
  const steps = bootstrapSteps(ADDRESS, 1);

  await expect(write.call(node, steps.slice(0, -1))).rejects.toThrow(
    "canonical bootstrap step set",
  );
  expect(put).not.toHaveBeenCalled();

  await write.call(node, steps, scope);
  expect(put).toHaveBeenCalledWith(
    BOOTSTRAP_COMPLETION_MARKER_KEY,
    expect.objectContaining({
      v: BOOTSTRAP_COMPLETION_MARKER_VERSION,
      stepIds: steps.map((step) => step.id),
    }),
  );
});

test("a marker-read error runs one repair decision instead of skipping", async () => {
  const node = makeNode();
  Reflect.set(node, "auth", { lastActivationSkippedSpaceIds: [] });
  Reflect.set(node, "hasRuntimePermissions", () => true);
  Reflect.set(node, "readBootstrapCompletionMarker", async () => ({
    ok: false,
    error: { code: "AUTH_UNAUTHORIZED", message: "denied", service: "kv" },
  }));
  const resolve = Reflect.get(node, "resolveBootstrapDecision");

  await expect(resolve.call(node, bootstrapSteps(ADDRESS, 1))).resolves.toEqual({
    action: "run",
    mode: "repair",
  });
});

test("only an accepted marker version permits an already-provisioned skip", async () => {
  const node = makeNode();
  Reflect.set(node, "auth", { lastActivationSkippedSpaceIds: [] });
  Reflect.set(node, "hasRuntimePermissions", () => true);
  Reflect.set(node, "readBootstrapCompletionMarker", async () => ({
    ok: true,
    data: { data: { v: BOOTSTRAP_COMPLETION_MARKER_VERSION, stepIds: canonicalStepIds() } },
  }));
  const resolve = Reflect.get(node, "resolveBootstrapDecision");

  await expect(resolve.call(node, bootstrapSteps(ADDRESS, 1))).resolves.toEqual({
    action: "skip",
  });
});

function makeRecoveryHarness(fake: FakeCloud): TinyCloudNode {
  const node = Reflect.construct(TinyCloudNode, [{
    host: HOST,
    wasmBindings: {
      makeSpaceId(address: string, chainId: number, name: string) {
        return `tinycloud:pkh:eip155:${chainId}:${address}:${name}`;
      },
      createSessionManager() {
        return {
          createSessionKey: (id: string) => id,
          replaceSessionKey: (_jwk: object, keyId: string) => keyId,
          renameSessionKeyId: () => {},
          getDID: (keyId: string) => `did:key:${keyId}`,
          jwk: () => JSON.stringify({ kty: "OKP", crv: "Ed25519", x: "test" }),
        };
      },
    },
  }]);
  Reflect.set(node, "_address", ADDRESS);
  Reflect.set(node, "_chainId", 1);

  const spaceName = (spaceId: string) => spaceId.split(":").at(-1)!;
  const sessionFor = (spaceId: string): FakeSession => ({
    spaceId,
    delegationHeader: { Authorization: `Bearer ${spaceId}` },
    delegationCid: `cid:${spaceId}`,
    verificationMethod: `did:key:${spaceName(spaceId)}`,
    jwk: { kty: "OKP", crv: "Ed25519", x: spaceName(spaceId) },
  });
  const auth = {
    // Like NodeUserAuthorization before its first sign-in; sign-in reads it.
    address: (): string | undefined => undefined,
    tinyCloudSession: undefined,
    capabilityRequest: undefined,
    lastActivationSkippedSpaceIds: [] as string[],
    hosts: [HOST],
    resolveResourceDestinations: async () => [{ url: HOST }],
    async createBootstrapSession({ spaceId }: { spaceId: string }) {
      const name = spaceName(spaceId);
      fake.at(`session:${name}`, () => fake.sessions.add(spaceId));
      return sessionFor(spaceId);
    },
    async hostOwnedSpaceResult(spaceId: string) {
      fake.at(`host:${spaceName(spaceId)}`, () => fake.hostedSpaces.add(spaceId));
      return { success: true, status: 200 };
    },
  };
  Reflect.set(node, "auth", auth);
  Reflect.set(node, "hasRuntimePermissions", () => true);
  Reflect.set(node, "bootstrapGrant", () => ({ provenance: "bootstrap" }));
  // Bootstrap provisions through its own scope; route it to the fakes below.
  Reflect.set(node, "createBootstrapScope", () => ({
    grants: [],
    account: () => node.account,
    sql: (spaceId: string) => Reflect.get(node, "sqlForSpace")(spaceId),
    close: () => {},
  }));
  Reflect.set(node, "_account", {
    index: {
      async ensure() {
        fake.at("account:index-schema", () => {
          fake.schemasApplied.add("account/account/tinycloud.account.index");
        });
        return { ok: true, data: undefined };
      },
    },
    spaces: {
      async registerBatch(spaces: readonly { spaceId: string; name: string }[]) {
        fake.registerBatchCalls++;
        fake.at("account:seed-spaces", () => {
          for (const space of spaces) fake.registry.set(space.spaceId, { ...space });
        });
        return { ok: true, data: { spaces: [...spaces] } };
      },
      async registerMissing(spaces: readonly { spaceId: string; name: string }[]) {
        fake.registerMissingCalls++;
        fake.at("account:seed-spaces", () => {
          for (const space of spaces) {
            if (!fake.registry.has(space.spaceId)) fake.registry.set(space.spaceId, { ...space });
          }
        });
        return { ok: true, data: spaces.map((space) => fake.registry.get(space.spaceId)) };
      },
      async register() {
        return { ok: true, data: undefined };
      },
    },
    applications: {
      async register(manifests: readonly { app_id?: string }[]) {
        fake.at("account:seed-applications", () => {
          for (const manifest of manifests) {
            fake.appRecords.set(manifest.app_id ?? JSON.stringify(manifest), { ...manifest });
          }
        });
        return { ok: true, data: undefined };
      },
    },
  });
  Reflect.set(node, "sqlForSpace", (spaceId: string) => ({
    db(database: string) {
      return {
        migrations: {
          async apply({ namespace }: { namespace: string }) {
            const boundary = namespace === "tinycloud.secrets.records"
              ? "secrets:secret-records-schema"
              : "account:index-schema";
            fake.at(boundary, () => fake.schemasApplied.add(`${spaceId}/${database}/${namespace}`));
            return { ok: true, data: undefined };
          },
        },
      };
    },
  }));
  Reflect.set(node, "ensureEncryptionNetworkIn", async (_scope: unknown, _networkId: string, options: { assumeMissing: boolean }) => {
    fake.encryptionAssumeMissing.push(options.assumeMissing);
    fake.at("encryption:network-create", () => { fake.networkCreated = true; });
  });
  Reflect.set(node, "readBootstrapCompletionMarker", async () => {
    fake.at("marker:get", () => {});
    const defaultSpaceId = bootstrapSteps(ADDRESS, 1).find(
      (step) => step.id === "host:default",
    );
    if (!defaultSpaceId || defaultSpaceId.kind !== "host") throw new Error("missing default space");
    if (!fake.hostedSpaces.has(defaultSpaceId.spaceId)) {
      return err(serviceError(
        ErrorCodes.KV_NOT_FOUND,
        "Space not found",
        "kv",
        { meta: { status: 404 } },
      ));
    }
    if (!fake.kv.has(fake.markerKey)) {
      return err(serviceError(ErrorCodes.KV_NOT_FOUND, "Key not found", "kv"));
    }
    return { ok: true, data: { data: fake.kv.get(fake.markerKey) } };
  });
  Reflect.set(node, "writeBootstrapCompletionMarker", async (steps: BootstrapStep[]) => {
    const ids = steps.map((step) => step.id);
    fake.at(MARKER_STEP, () => {
      fake.kv.set(fake.markerKey, {
        v: BOOTSTRAP_COMPLETION_MARKER_VERSION,
        stepIds: ids,
        completedAt: "2000-01-01T00:00:00.000Z",
      });
    });
  });
  return node;
}
function installRealAccount(node: TinyCloudNode, fake: FakeCloud): void {
  const kv = {
    async batchGet(keys: string[]) {
      return {
        ok: true as const,
        data: {
          results: keys.map((key) => fake.kv.has(key)
            ? { key, result: { ok: true as const, data: { data: fake.kv.get(key), headers: {} } } }
            : { key, result: err(serviceError(ErrorCodes.KV_NOT_FOUND, "Key not found", "kv")) }),
          count: keys.length,
        },
      };
    },
    async get<T>(key: string) {
      if (!fake.kv.has(key)) return err(serviceError(ErrorCodes.KV_NOT_FOUND, "Key not found", "kv"));
      return { ok: true as const, data: { data: fake.kv.get(key) as T, headers: {} } };
    },
    async put(key: string, value: unknown, options?: { ifNoneMatch?: "*" }) {
      if (options?.ifNoneMatch === "*" && fake.kv.has(key)) {
        return err(serviceError(ErrorCodes.KV_PRECONDITION_FAILED, "Already exists", "kv"));
      }
      fake.at("account:seed-spaces", () => fake.kv.set(key, value));
      return { ok: true as const, data: { data: undefined, headers: {} } };
    },
    async batchPut() {
      throw new Error("repair must not batch-write account spaces");
    },
    async list() {
      return { ok: true as const, data: { keys: [] } };
    },
    async delete() {
      return { ok: true as const, data: undefined };
    },
  };
  const db = {
    migrations: {
      async apply() {
        fake.at("account:index-schema", () => {});
        return {
          ok: true as const,
          data: { database: "account", namespace: "tinycloud.account.index", status: "already_current", applied: [], skipped: [] },
        };
      },
    },
    async batch() {
      return { ok: true as const, data: { results: [] } };
    },
    async query() {
      return { ok: true as const, data: { columns: [], rows: [], rowCount: 0 } };
    },
  };
  const account = new AccountService({
    getDid: () => node.did,
    getHost: () => HOST,
    getPrimarySpaceId: () => bootstrapSpaceId("default"),
    getAccountSpaceId: () => bootstrapSpaceId("account"),
    getSpaces: () => ({ get: () => ({ kv }) }) as never,
    getAccountDb: () => db as never,
  });
  Reflect.set(node, "_account", account);
}
const OLD_SPACE_NAMES = ["default", "applications", "account", "secrets", "public"] as const;

function accountSpaceFixture(name: string, overrides: Record<string, unknown> = {}): Record<string, unknown> {
  return {
    space_id: bootstrapSpaceId(name),
    name: `Custom ${name}`,
    owner_did: `did:pkh:eip155:1:${ADDRESS}`,
    type: "owned",
    permissions: ["custom/read"],
    status: "active",
    registered_at: "2026-01-02T03:04:05.000Z",
    updated_at: "2026-03-01T00:00:00.000Z",
    ...overrides,
  };
}

function seedPopulatedAccount(fake: FakeCloud, withArchivedAgents = false): Map<string, Record<string, unknown>> {
  const fixtures = new Map<string, Record<string, unknown>>();
  for (const name of OLD_SPACE_NAMES) {
    const fixture = accountSpaceFixture(name, name === "secrets" ? { status: "archived" } : {});
    const key = `spaces/${bootstrapSpaceId(name)}`;
    fixtures.set(key, fixture);
    fake.kv.set(key, structuredClone(fixture));
    fake.hostedSpaces.add(bootstrapSpaceId(name));
  }
  if (withArchivedAgents) {
    const fixture = accountSpaceFixture("agents", {
      name: "My agent archive",
      status: "archived",
      registered_at: "2026-01-02T03:04:05.000Z",
      updated_at: "2026-03-01T00:00:00.000Z",
      permissions: ["kv/get"],
    });
    const key = `spaces/${bootstrapSpaceId("agents")}`;
    fixtures.set(key, fixture);
    fake.kv.set(key, structuredClone(fixture));
    fake.hostedSpaces.add(bootstrapSpaceId("agents"));
  }
  fake.kv.set(fake.markerKey, {
    v: BOOTSTRAP_COMPLETION_MARKER_VERSION,
    stepIds: canonicalStepIds().filter((stepId) => !stepId.includes("agents")),
  });
  return fixtures;
}

function installExistingAccountRepair(node: TinyCloudNode, fake: FakeCloud): void {
  installActivationTransport(fake);
  installRealAccount(node, fake);
}

async function bootstrap(node: TinyCloudNode): Promise<void> {
  const run = Reflect.get(node, "bootstrapAccountIfNeeded") as () => Promise<boolean>;
  await run.call(node);
}

function makePublicSignIn(node: TinyCloudNode): void {
  Reflect.set(node, "signer", {
    getAddress: async () => ADDRESS,
    getChainId: async () => 1,
  });
  Reflect.set(node, "tc", {
    signIn: async () => {},
    retireServices: () => {},
  });
  Reflect.set(node, "syncResolvedHostFromAuth", () => {});
  Reflect.set(node, "initializeServices", () => {});
  Reflect.set(node, "ensureRequestedEncryptionNetworks", async () => {});
  Reflect.set(node, "ensureOwnedSpaceHostedById", async () => {});
  Reflect.set(node, "scheduleAccountRegistrySync", () => {});
}

function canonicalStepIds(): string[] {
  return bootstrapSteps(ADDRESS, 1).map((step) => step.id);
}

// Every first-party space the ceremony creates, in BOOTSTRAP_SPACE_NAMES order.
const ACCOUNT_SPACE_NAMES = [
  "default",
  "applications",
  "account",
  "secrets",
  "public",
  "agents",
  "credentials",
  "files-for-you",
  "messages",
] as const;

function bootstrapSpaceId(name: (typeof ACCOUNT_SPACE_NAMES)[number]): string {
  const step = bootstrapSteps(ADDRESS, 1).find(
    (candidate) => candidate.kind === "host" && candidate.space === name,
  );
  if (!step || step.kind !== "host") throw new Error(`missing ${name} bootstrap space`);
  return step.spaceId;
}

const ceremonyFaultPoints = [
  ...ACCOUNT_SPACE_NAMES.map((space) => `session:${space}`),
  ...ACCOUNT_SPACE_NAMES.map((space) => `host:${space}`),
  ...ACCOUNT_SPACE_NAMES.map((space) => `activate:${space}`),
  "account:index-schema",
  "account:seed-spaces",
  "account:seed-applications",
  "encryption:network-create",
  "secrets:secret-records-schema",
] as const;

const originalFetch = globalThis.fetch;
afterEach(() => {
  globalThis.fetch = originalFetch;
});

function installActivationTransport(fake: FakeCloud): void {
  globalThis.fetch = async (_url, init) => {
    const headers = init?.headers as Record<string, string> | undefined;
    const spaceId = headers?.Authorization?.replace("Bearer ", "");
    if (!spaceId) throw new Error("missing fake delegation header");
    fake.at(`activate:${spaceId.split(":").at(-1)!}`, () => fake.activatedSpaces.add(spaceId));
    return new Response(JSON.stringify({ activated: [spaceId] }), { status: 200 });
  };
}

describe("TC-393 bootstrap recovery matrix", () => {
  test("reports a network created by fresh bootstrap only for that sign-in", async () => {
    const cloud = new FakeCloud();
    const node = makeRecoveryHarness(cloud);
    installActivationTransport(cloud);

    await bootstrap(node);
    expect(node.freshEncryptionNetworkCreated).toBe(true);
    expect(cloud.encryptionAssumeMissing).toEqual([true]);

    await bootstrap(node);
    expect(node.freshEncryptionNetworkCreated).toBe(false);
    expect(cloud.encryptionAssumeMissing).toEqual([true]);

    const repairCloud = new FakeCloud();
    repairCloud.hostedSpaces.add(bootstrapSpaceId("default"));
    const repairNode = makeRecoveryHarness(repairCloud);
    installActivationTransport(repairCloud);
    await bootstrap(repairNode);
    expect(repairNode.freshEncryptionNetworkCreated).toBe(false);
    expect(repairCloud.encryptionAssumeMissing).toEqual([false]);
  });

  for (const boundary of ceremonyFaultPoints) {
    test(`converges after commit-then-throw at ${boundary}`, async () => {
      const fake = new FakeCloud();
      fake.fault = { boundary };
      const node = makeRecoveryHarness(fake);
      installActivationTransport(fake);
      makePublicSignIn(node);

      await node.signIn();
      expect(node.bootstrapStatus.skipped).toBe(true);
      expect(fake.kv.has(fake.markerKey)).toBe(false);

      fake.fault = undefined;
      const callsBeforeRepair = fake.ceremonyCallCount();
      await node.signIn();
      expect(node.bootstrapStatus).toEqual({ skipped: false });
      expect(fake.ceremonyCallCount()).toBeGreaterThan(callsBeforeRepair);
      fake.completeArtifacts(bootstrapSteps(ADDRESS, 1));
      expect(fake.kv.get(fake.markerKey)).toEqual(expect.objectContaining({
        v: 1,
        stepIds: canonicalStepIds(),
      }));

      const callsBeforeFastPath = fake.ceremonyCallCount();
      const markerGetsBefore = fake.callCount("marker:get");
      await node.signIn();
      expect(node.bootstrapStatus).toEqual({ skipped: true, reason: "already-provisioned" });
      expect(fake.ceremonyCallCount()).toBe(callsBeforeFastPath);
      expect(fake.callCount("marker:get")).toBe(markerGetsBefore + 1);
    });
  }

  for (const boundary of ["host:default", "activate:account", "account:seed-spaces"] as const) {
    test(`converges after fail-before-commit at ${boundary}`, async () => {
      const fake = new FakeCloud();
      fake.fault = { boundary, beforeCommit: true };
      const node = makeRecoveryHarness(fake);
      installActivationTransport(fake);
      makePublicSignIn(node);

      await node.signIn();
      expect(fake.kv.has(fake.markerKey)).toBe(false);
      fake.fault = undefined;
      await node.signIn();
      fake.completeArtifacts(bootstrapSteps(ADDRESS, 1));
    });
  }

  test("converges when death happens between the runner and marker write", async () => {
    const fake = new FakeCloud();
    fake.fault = { boundary: MARKER_STEP, beforeCommit: true };
    const node = makeRecoveryHarness(fake);
    installActivationTransport(fake);
    makePublicSignIn(node);

    await node.signIn();
    expect(node.bootstrapStatus.skipped).toBe(true);
    expect(fake.kv.has(fake.markerKey)).toBe(false);
    fake.fault = undefined;
    await node.signIn();
    expect(node.bootstrapStatus).toEqual({ skipped: false });
    fake.completeArtifacts(bootstrapSteps(ADDRESS, 1));
  });

  test("a committed marker survives a throw and correctly skips the next run", async () => {
    const fake = new FakeCloud();
    fake.fault = { boundary: MARKER_STEP };
    const node = makeRecoveryHarness(fake);
    installActivationTransport(fake);
    makePublicSignIn(node);

    await node.signIn();
    expect(node.bootstrapStatus.skipped).toBe(true);
    expect(fake.kv.has(fake.markerKey)).toBe(true);
    fake.fault = undefined;
    const calls = fake.ceremonyCallCount();
    await node.signIn();
    expect(node.bootstrapStatus.reason).toBe("already-provisioned");
    expect(fake.ceremonyCallCount()).toBe(calls);
  });
  test("repairs an old completion marker once to add agents", async () => {
    const fake = new FakeCloud();
    const node = makeRecoveryHarness(fake);
    fake.hostedSpaces.add(bootstrapSpaceId("default"));
    fake.kv.set(fake.markerKey, {
      v: BOOTSTRAP_COMPLETION_MARKER_VERSION,
      stepIds: canonicalStepIds().filter((stepId) => !stepId.includes("agents")),
    });
    installActivationTransport(fake);

    await bootstrap(node);

    expect(node.bootstrapStatus).toEqual({ skipped: false });
    expect(fake.hostedSpaces.has(bootstrapSpaceId("agents"))).toBe(true);
    expect(fake.registry.has(bootstrapSpaceId("agents"))).toBe(true);
    expect(fake.kv.get(fake.markerKey)).toEqual(expect.objectContaining({
      v: BOOTSTRAP_COMPLETION_MARKER_VERSION,
      stepIds: canonicalStepIds(),
    }));
    fake.completeArtifacts(bootstrapSteps(ADDRESS, 1));

    const callsBeforeSkip = fake.ceremonyCallCount();
    await bootstrap(node);
    expect(node.bootstrapStatus).toEqual({ skipped: true, reason: "already-provisioned" });
    expect(fake.ceremonyCallCount()).toBe(callsBeforeSkip);
  });
});

describe("TC-393 recovery decisions and convergence", () => {
  test("pre-seed wedge is repaired even when all nine spaces are already hosted", async () => {
    const fake = new FakeCloud();
    const node = makeRecoveryHarness(fake);
    for (const step of bootstrapSteps(ADDRESS, 1)) {
      if (step.kind === "host") fake.hostedSpaces.add(step.spaceId);
    }
    installActivationTransport(fake);

    await bootstrap(node);

    expect(node.bootstrapStatus).toEqual({ skipped: false });
    expect(fake.callCount("account:seed-spaces")).toBe(1);
    fake.completeArtifacts(bootstrapSteps(ADDRESS, 1));
  });

  test("reconciled ambiguous seed batch completes and writes the marker", async () => {
    const fake = new FakeCloud();
    const node = makeRecoveryHarness(fake);
    const account = Reflect.get(node, "_account") as {
      spaces: { registerBatch: (spaces: readonly { spaceId: string }[]) => Promise<unknown> };
    };
    account.spaces.registerBatch = async (spaces) => {
      fake.at("account:seed-spaces", () => {
        for (const space of spaces) fake.registry.set(space.spaceId, { ...space });
      });
      return {
        ok: true as const,
        data: {
          spaces: [...spaces],
          recoveredFromBatchError: serviceError(
            ErrorCodes.KV_WRITE_FAILED,
            "ambiguous batch reconciled",
            "kv",
          ),
        },
      };
    };
    installActivationTransport(fake);

    await bootstrap(node);

    expect(node.bootstrapStatus).toEqual({
      skipped: false,
      warnings: [expect.objectContaining({
        stepId: "account:seed-spaces",
        kind: "batch-write-reconciled",
      })],
    });
    expect(fake.kv.has(fake.markerKey)).toBe(true);
  });

  test("an ambiguous seed batch which surfaces as a failure converges on the next run", async () => {
    const fake = new FakeCloud();
    fake.fault = { boundary: "account:seed-spaces", error: new Error("ambiguous batch unconfirmed") };
    const node = makeRecoveryHarness(fake);
    installActivationTransport(fake);

    await bootstrap(node);
    expect(node.bootstrapStatus.skipped).toBe(true);
    expect(fake.kv.has(fake.markerKey)).toBe(false);
    fake.fault = undefined;
    await bootstrap(node);
    fake.completeArtifacts(bootstrapSteps(ADDRESS, 1));
  });

  test("a second complete ceremony is idempotent modulo timestamps", async () => {
    const fake = new FakeCloud();
    const node = makeRecoveryHarness(fake);
    installActivationTransport(fake);

    await bootstrap(node);
    const first = {
      registry: [...fake.registry.entries()],
      applications: [...fake.appRecords.entries()],
      schemas: [...fake.schemasApplied].sort(),
    };
    fake.kv.delete(fake.markerKey);
    await bootstrap(node);

    expect([...fake.registry.entries()]).toEqual(first.registry);
    expect([...fake.appRecords.entries()]).toEqual(first.applications);
    expect([...fake.schemasApplied].sort()).toEqual(first.schemas);
    expect(fake.registry.size).toBe(ACCOUNT_SPACE_NAMES.length);
    expect(fake.appRecords.size).toBe(first.applications.length);
    expect(fake.encryptionAssumeMissing).toEqual([true, false]);
  });

  test("old, malformed, incomplete, and foreign-step markers repair; complete v1 skips", async () => {
    for (const marker of [
      { v: 0, stepIds: canonicalStepIds() },
      { v: 2, stepIds: canonicalStepIds() },
      { v: 1 },
      { bad: true },
    ]) {
      const fake = new FakeCloud();
      const node = makeRecoveryHarness(fake);
      fake.hostedSpaces.add(bootstrapSpaceId("default"));
      fake.kv.set(fake.markerKey, marker);
      installActivationTransport(fake);
      await bootstrap(node);
      expect(node.bootstrapStatus.skipped).toBe(false);
    }

    const fake = new FakeCloud();
    const node = makeRecoveryHarness(fake);
    fake.hostedSpaces.add(bootstrapSpaceId("default"));
    fake.kv.set(fake.markerKey, { v: 1, stepIds: [...canonicalStepIds(), "future:renamed"] });
    await bootstrap(node);
    expect(node.bootstrapStatus).toEqual({ skipped: true, reason: "already-provisioned" });
  });

  test("interactive signer remains skipped without reading a marker", async () => {
    const fake = new FakeCloud();
    const node = makeRecoveryHarness(fake);
    const config = Reflect.get(node, "config") as { signer?: { signMessage: () => Promise<string> } };
    const signMessage = mock(async () => "0xsig");
    config.signer = { signMessage };

    await bootstrap(node);

    expect(node.bootstrapStatus).toEqual({ skipped: true, reason: "interactive-signer" });
    expect(fake.callCount("marker:get")).toBe(0);
    expect(signMessage).not.toHaveBeenCalled();
  });

  test("generic OpenKey auto-sign uses the marked fast path", async () => {
    const fake = new FakeCloud();
    const node = makeRecoveryHarness(fake);
    fake.hostedSpaces.add(bootstrapSpaceId("default"));
    fake.kv.set(fake.markerKey, { v: 1, stepIds: canonicalStepIds() });
    const config = Reflect.get(node, "config") as { signStrategy?: { openKeyAutoSign: boolean } };
    config.signStrategy = { openKeyAutoSign: true };

    await bootstrap(node);

    expect(node.bootstrapStatus).toEqual({ skipped: true, reason: "already-provisioned" });
    expect(fake.callCount("marker:get")).toBe(1);
    expect(fake.sessions.size).toBe(0);
  });

  test("cold fresh path reads no marker, writes one, and executes every ceremony boundary once", async () => {
    const fake = new FakeCloud();
    const node = makeRecoveryHarness(fake);
    const auth = Reflect.get(node, "auth") as { lastActivationSkippedSpaceIds: string[] };
    auth.lastActivationSkippedSpaceIds = [
      bootstrapSpaceId("default"),
      bootstrapSpaceId("account"),
    ];
    installActivationTransport(fake);

    await bootstrap(node);

    expect(fake.callCount("marker:get")).toBe(0);
    expect(fake.callCount(MARKER_STEP)).toBe(1);
    expect(fake.registerBatchCalls).toBe(1);
    expect(fake.registerMissingCalls).toBe(0);
    for (const boundary of ceremonyFaultPoints) expect(fake.callCount(boundary)).toBe(1);
  });
});

function realKv404(body: string): KVService {
  const service = new KVService();
  const abortController = new AbortController();
  const context: IServiceContext = {
    session: {
      delegationHeader: { Authorization: "Bearer test" },
      delegationCid: "cid:test",
      spaceId: "tinycloud:pkh:eip155:1:test:default",
      verificationMethod: "did:key:test",
      jwk: { kty: "OKP" },
    },
    isAuthenticated: true,
    invoke: () => ({}),
    fetch: async () => new Response(body, { status: 404, statusText: "Not Found" }),
    hosts: [HOST],
    getService: () => undefined,
    emit: () => {},
    on: () => () => {},
    abortSignal: abortController.signal,
    retryPolicy: {
      maxAttempts: 1,
      backoff: "none",
      baseDelayMs: 0,
      maxDelayMs: 0,
      retryableErrors: [],
    },
  };
  service.initialize(context);
  return service;
}

test("real KVService 404 classification distinguishes unhosted default from missing marker", async () => {
  for (const [body, expected] of [
    ["Space not found", { action: "run", mode: "fresh" }],
    ["Key not found", { action: "run", mode: "repair" }],
  ] as const) {
    const node = makeNode();
    Reflect.set(node, "auth", { lastActivationSkippedSpaceIds: [] });
    Reflect.set(node, "hasRuntimePermissions", () => true);
    Reflect.set(node, "kvForSpace", () => realKv404(body));
    const resolve = Reflect.get(node, "resolveBootstrapDecision") as (
      steps: BootstrapStep[],
    ) => Promise<unknown>;

    await expect(resolve.call(node, bootstrapSteps(ADDRESS, 1))).resolves.toEqual(expected);
  }
});

test("bootstrap host and activation failures retain the HTTP verdict", async () => {
  const node = makeNode();
  const spaceId = bootstrapSpaceId("default");
  const session = {
    spaceId,
    delegationHeader: { Authorization: `Bearer ${spaceId}` },
  };
  Reflect.set(node, "auth", {
    tinyCloudSession: undefined,
    capabilityRequest: undefined,
    resolveResourceDestinations: async () => [{ url: HOST }],
    createBootstrapSession: async () => session,
    hostOwnedSpaceResult: async () => submitHostDelegation(HOST, {}),
  });
  const steps = bootstrapSteps(ADDRESS, 1);
  const run = Reflect.get(node, "runAccountBootstrap");
  const hostStep = steps.find((step) => step.kind === "host" && step.spaceId === spaceId)!;
  globalThis.fetch = async () => new Response("Forbidden", { status: 403 });
  try {
    await run.call(node, [hostStep]);
    throw new Error("expected bootstrap host to fail");
  } catch (error) {
    expect(error).toMatchObject({ cause: { success: false, status: 403 } });
    expect(authorizationVerdictOf(error)).toBe("forbidden");
  }

  globalThis.fetch = async () => new Response("session expired", { status: 401 });
  const sessionStep = steps.find((step) => step.kind === "session" && step.spaceId === spaceId)!;
  const activationStep = steps.find((step) => step.kind === "activate" && step.spaceId === spaceId)!;
  try {
    await run.call(node, [sessionStep, activationStep]);
    throw new Error("expected bootstrap activation to fail");
  } catch (error) {
    expect(error).toMatchObject({ cause: { success: false, status: 401 } });
    expect(authorizationVerdictOf(error)).toBe("unauthenticated");
  }
});
describe("TC-800 repair preserves the account registry", () => {
  test("adds missing agents to an old populated account and skips after repair", async () => {
    const fake = new FakeCloud();
    const fixtures = seedPopulatedAccount(fake);
    const node = makeRecoveryHarness(fake);
    installExistingAccountRepair(node, fake);

    await bootstrap(node);

    expect(node.bootstrapStatus).toEqual({ skipped: false });
    for (const [key, fixture] of fixtures) expect(fake.kv.get(key)).toEqual(fixture);
    expect(fake.kv.get(`spaces/${bootstrapSpaceId("agents")}`)).toMatchObject({
      name: "agents",
      status: "active",
    });
    expect(fake.kv.get(fake.markerKey)).toEqual(expect.objectContaining({
      stepIds: canonicalStepIds(),
    }));

    const callsBeforeSkip = fake.ceremonyCallCount();
    await bootstrap(node);
    expect(node.bootstrapStatus).toEqual({ skipped: true, reason: "already-provisioned" });
    expect(fake.ceremonyCallCount()).toBe(callsBeforeSkip);
  });

  test("keeps a customized archived agents record and every previous record", async () => {
    const fake = new FakeCloud();
    const fixtures = seedPopulatedAccount(fake, true);
    const node = makeRecoveryHarness(fake);
    installExistingAccountRepair(node, fake);

    await bootstrap(node);

    expect(node.bootstrapStatus).toEqual({ skipped: false });
    for (const [key, fixture] of fixtures) expect(fake.kv.get(key)).toEqual(fixture);
    expect(fake.kv.get(`spaces/${bootstrapSpaceId("agents")}`)).toEqual(
      fixtures.get(`spaces/${bootstrapSpaceId("agents")}`),
    );
    expect(fake.kv.get(fake.markerKey)).toEqual(expect.objectContaining({
      stepIds: canonicalStepIds(),
    }));

    const callsBeforeSkip = fake.ceremonyCallCount();
    await bootstrap(node);
    expect(node.bootstrapStatus).toEqual({ skipped: true, reason: "already-provisioned" });
    expect(fake.ceremonyCallCount()).toBe(callsBeforeSkip);
  });

  test("a skipped agents activation selects repair rather than fresh seeding", async () => {
    const fake = new FakeCloud();
    const fixtures = seedPopulatedAccount(fake);
    const node = makeRecoveryHarness(fake);
    const auth = Reflect.get(node, "auth") as { lastActivationSkippedSpaceIds: string[] };
    auth.lastActivationSkippedSpaceIds = [bootstrapSpaceId("agents")];
    installExistingAccountRepair(node, fake);

    await bootstrap(node);

    expect(node.bootstrapStatus).toEqual({ skipped: false });
    expect(fake.encryptionAssumeMissing).toEqual([false]);
    for (const [key, fixture] of fixtures) expect(fake.kv.get(key)).toEqual(fixture);
    expect(fake.kv.get(`spaces/${bootstrapSpaceId("agents")}`)).toMatchObject({
      name: "agents",
      status: "active",
    });
  });
});
