import { afterAll, beforeEach, expect, mock, test } from "bun:test";
import { Command } from "commander";
import type { PermissionEntry, TinyCloudNode } from "@tinycloud/node-sdk";
import { ServiceContext } from "../../../sdk-services/src/context";
import { base64Decode, base64Encode, utf8Encode } from "../../../sdk-services/src/encryption";
import { DataVaultService } from "../../../sdk-services/src/vault/DataVaultService";
import { SecretsService } from "../../../sdk-services/src/secrets/SecretsService";
import { isCapabilitySubset } from "../../../sdk-core/src/capabilities.js";

// TC-4404: `secrets migrate --json` names every skipped secret under its concrete skip reason (never values) in both
// dry-run and real runs, and provides a ready-to-run scoped delete grant + delete commands for `read_failed` records.

const OWNER = "0x7E5F4552091A69125d5DfCb7b8C2659029395Bdf";
const OWNER_DID = `did:pkh:eip155:1:${OWNER}`;
const SPACE_ID = `tinycloud:pkh:eip155:1:${OWNER}:secrets`;
const NETWORK_ID = `urn:tinycloud:encryption:${OWNER_DID}:default`;

let activeProfileName = "default";
let outputs: Record<string, unknown>[] = [];
let errors: unknown[] = [];
let currentSecretsService: SecretsService;

function networkEnvelope(fields: { v: 1 | 2; key: string; keyPath?: string; value: string }) {
  return {
    v: fields.v,
    networkId: NETWORK_ID,
    ...(fields.keyPath === undefined ? {} : { keyPath: fields.keyPath }),
    alg: "x25519-aes256gcm/v1",
    keyVersion: 1,
    encryptedSymmetricKey: "c3ltbWV0cmlj",
    encryptedSymmetricKeyHash: "00112233445566778899aabbccddeeff",
    ciphertext: base64Encode(utf8Encode(JSON.stringify({ value: fields.value, createdAt: "t", updatedAt: "t" }))),
    aad: base64Encode(utf8Encode(`tinycloud.vault:${SPACE_ID}:${fields.key}`)),
    metadata: { "x-vault-content-type": "application/json" },
  };
}

function dataVaultRecord(secretValue: string) {
  return {
    data: { value: secretValue, createdAt: "2025-01-01T00:00:00.000Z", updatedAt: "2025-01-01T00:00:00.000Z" },
    metadata: { contentType: "application/json" },
  };
}

function buildVaultFixture(seed: Record<string, unknown>) {
  const records = new Map<string, string>();
  const versions = new Map<string, number>();
  const open = (e: { ciphertext: string }) => base64Decode(e.ciphertext);
  const etag = (path: string) => `"v${versions.get(path) ?? 0}"`;
  const write = (path: string, body: string) => {
    records.set(path, body);
    versions.set(path, (versions.get(path) ?? 0) + 1);
  };
  for (const [key, value] of Object.entries(seed)) {
    write(`vault/${key}`, JSON.stringify(value));
  }
  const kv = {
    get: async (path: string) => records.has(path)
      ? { ok: true, data: { data: records.get(path), headers: { etag: etag(path) } } }
      : { ok: false, error: { code: "KV_NOT_FOUND", message: "missing", service: "kv" } },
    put: async (path: string, body: string, putOptions?: { ifMatch?: string }) => {
      if (putOptions?.ifMatch !== undefined && putOptions.ifMatch !== etag(path)) {
        return { ok: false, error: { code: "KV_PRECONDITION_FAILED", message: "etag moved", service: "kv" } };
      }
      write(path, body);
      return { ok: true, data: undefined };
    },
    list: async (listOptions: { prefix: string }) => ({
      ok: true,
      data: {
        keys: [...records.keys()].filter((path) => path.startsWith(listOptions.prefix)).map((path) => path.slice(listOptions.prefix.length)),
        truncated: false,
      },
    }),
  };
  const context = new ServiceContext({ hosts: ["https://tinycloud.test"], invoke: () => ({}), fetch: (async () => new Response()) as never });
  context.setSession({
    delegationHeader: { Authorization: "a" },
    delegationCid: "bafy-delegation",
    spaceId: SPACE_ID,
    verificationMethod: "did:key:z6MkSession",
    jwk: {},
  });
  const vault = new DataVaultService({
    spaceId: SPACE_ID,
    encryption: {
      networkId: NETWORK_ID,
      service: { decryptEnvelope: async (e: { ciphertext: string }) => ({ ok: true, data: open(e) }) },
      namedKeys: async () => ({
        encrypt: async (keyPath: string, plaintext: Uint8Array, encryptOptions: Record<string, unknown>) => ({
          ...networkEnvelope({ v: 2, key: "", keyPath, value: "" }),
          ciphertext: base64Encode(plaintext),
          aad: base64Encode(encryptOptions.aad as Uint8Array),
        }),
        decrypt: async (e: { ciphertext: string }) => open(e),
      }),
    },
    tc: { kv },
  } as never);
  vault.initialize(context);
  return {
    secrets: new SecretsService(vault),
    raw: (key: string) => records.get(`vault/${key}`),
  };
}

const node = {
  getEncryptionNetworkIdForSpace: () => NETWORK_ID,
  getDefaultEncryptionNetworkId: () => NETWORK_ID,
  get secrets() {
    return currentSecretsService;
  },
  resolveRegisteredDelegationHost: async () => "https://enc.tinycloud.test",
  getRuntimePermissionDelegations: () => [{ expiry: new Date(Date.now() + 3_600_000) }],
  hasRuntimePermissions: () => true,
};

mock.module("../config/profiles.js", () => ({
  ProfileManager: {
    withLock: async <T>(_name: string, action: () => Promise<T>) => action(),
    resolveContext: async () => ({ profile: activeProfileName, host: "https://tinycloud.test" }),
    getProfile: async () => ({
      name: activeProfileName,
      host: "https://tinycloud.test",
      chainId: 1,
      spaceName: "default",
      ownerDid: OWNER_DID,
      did: "did:key:z6MkSession",
      authMethod: "local",
      posture: "local-owner-key",
    }),
    getSession: async () => null,
  },
}));

const realSdk = await import("../lib/sdk.js");
mock.module("../lib/sdk.js", () => ({ ...realSdk, ensureAuthenticated: async () => node }));

const realAuth = await import("./auth.js");
mock.module("./auth.js", () => ({
  ...realAuth,
  ensureDelegationAuthority: async () => {},
}));

const realFormatter = await import("../output/formatter.js");
mock.module("../output/formatter.js", () => ({
  ...realFormatter,
  outputJson: (payload: Record<string, unknown>) => { outputs.push(payload); },
  shouldOutputJson: () => true,
  withSpinner: async (_label: string, fn: () => unknown) => await fn(),
}));

const realErrors = await import("../output/errors.js");
mock.module("../output/errors.js", () => ({ ...realErrors, handleError: (error: unknown) => { errors.push(error); } }));

const { registerSecretsCommand, secretMigrateCleanup, secretPermissionEntries } = await import("./secrets.js");
const { parseCapSpec, resolvePermissionSpaces } = await import("../lib/permissions.js");

const realFetch = globalThis.fetch;
const realWrite = process.stderr.write.bind(process.stderr);
globalThis.fetch = (async () => new Response("{}", { status: 200 })) as unknown as typeof fetch;
process.stderr.write = (() => true) as typeof process.stderr.write;
afterAll(() => {
  globalThis.fetch = realFetch;
  process.stderr.write = realWrite;
});

async function runMigrate(...args: string[]): Promise<void> {
  const program = new Command();
  program.option("-p, --profile <name>").option("--json");
  registerSecretsCommand(program);
  await program.parseAsync(["node", "tc", "secrets", "migrate", ...args], { from: "node" });
}

function extractCapSpecs(command: string): string[] {
  return [...command.matchAll(/--cap\s+(\S+)/g)].map((match) => match[1]!);
}

beforeEach(() => {
  activeProfileName = "owner";
  outputs = [];
  errors = [];
});

test("lists all 4 DataVault-shaped records under skippedKeys.read_failed in dry-run and real runs with ready-to-run scoped delete commands", async () => {
  const CANARY = "DO_NOT_LEAK_THIS_SECRET_";
  const fixture = buildVaultFixture({
    "secrets/LIVE_KEY": networkEnvelope({ v: 1, key: "secrets/LIVE_KEY", value: `${CANARY}LIVE` }),
    "secrets/DV_ONE": dataVaultRecord(`${CANARY}1`),
    "secrets/DV_TWO": dataVaultRecord(`${CANARY}2`),
    "secrets/scoped/billing/DV_THREE": dataVaultRecord(`${CANARY}3`),
    "secrets/scoped/team-ops/DV_FOUR": dataVaultRecord(`${CANARY}4`),
  });
  currentSecretsService = fixture.secrets;
  const dvKeys = ["secrets/DV_ONE", "secrets/DV_TWO", "secrets/scoped/billing/DV_THREE", "secrets/scoped/team-ops/DV_FOUR"];
  const dvBefore = dvKeys.map(fixture.raw);

  const expectedSkipped = [
    { name: "DV_ONE" },
    { name: "DV_TWO" },
    { name: "DV_THREE", scope: "billing" },
    { name: "DV_FOUR", scope: "team-ops" },
  ];

  await runMigrate("--dry-run", "--json");
  expect(errors).toEqual([]);
  expect(outputs).toHaveLength(1);
  expect(outputs[0]).toMatchObject({
    dryRun: true,
    total: 5,
    moved: 1,
    already: 0,
    staysOnNetwork: 0,
    skipped: { read_failed: 4 },
    skippedKeys: { read_failed: expectedSkipped },
  });
  expect(JSON.stringify(outputs[0])).not.toContain(CANARY);
  expect(dvKeys.map(fixture.raw)).toEqual(dvBefore);

  outputs = [];
  await runMigrate("--json");
  expect(errors).toEqual([]);
  expect(outputs).toHaveLength(1);
  expect(outputs[0]).toMatchObject({
    dryRun: false,
    total: 5,
    moved: 1,
    already: 0,
    staysOnNetwork: 0,
    skipped: { read_failed: 4 },
    skippedKeys: { read_failed: expectedSkipped },
  });
  expect(JSON.stringify(outputs[0])).not.toContain(CANARY);
  expect(dvKeys.map(fixture.raw)).toEqual(dvBefore);

  // Verify the emitted cleanup.grantCommand actually satisfies `secrets delete` for every skipped read_failed entry.
  const cleanup = outputs[0]!.cleanup as { grantCommand: string; deleteCommands: string[] };
  expect(cleanup).toBeDefined();
  expect(cleanup.deleteCommands).toEqual([
    "tc --profile owner secrets delete DV_ONE",
    "tc --profile owner secrets delete DV_TWO",
    "tc --profile owner secrets delete DV_THREE --scope billing",
    "tc --profile owner secrets delete DV_FOUR --scope team-ops",
  ]);
  const caps = extractCapSpecs(cleanup.grantCommand);
  expect(caps).toEqual([
    "tinycloud.kv:secrets:vault/secrets/DV_ONE:del",
    "tinycloud.kv:secrets:vault/secrets/DV_TWO:del",
    "tinycloud.kv:secrets:vault/secrets/scoped/billing/DV_THREE:del",
    "tinycloud.kv:secrets:vault/secrets/scoped/team-ops/DV_FOUR:del",
  ]);
  const granted = await Promise.all(caps.map((spec) => parseCapSpec(spec, "owner", { allowLogicalSpaces: true })));
  for (const entry of expectedSkipped) {
    const required = await resolvePermissionSpaces(
      secretPermissionEntries({
        action: "del",
        name: entry.name,
        ...(entry.scope === undefined ? {} : { options: { scope: entry.scope } }),
        node: node as unknown as TinyCloudNode,
      }),
      "owner",
      { allowLogicalSpaces: true },
    );
    expect(isCapabilitySubset(required, granted)).toEqual({ subset: true, missing: [] });
  }
});

test("omits cleanup when no read_failed skips occur and respects custom spaces and shell-safety", async () => {
  const fixture = buildVaultFixture({
    "secrets/LIVE_KEY": networkEnvelope({ v: 1, key: "secrets/LIVE_KEY", value: "v" }),
  });
  currentSecretsService = fixture.secrets;

  await runMigrate("LIVE_KEY", "MISSING_KEY", "--dry-run", "--json");
  expect(errors).toEqual([]);
  expect(outputs[0]).toMatchObject({
    skipped: { not_found: 1 },
    skippedKeys: { not_found: [{ name: "MISSING_KEY" }] },
  });
  expect(outputs[0]!.cleanup).toBeUndefined();

  // Custom space propagates cleanly to both grantCommand and deleteCommands.
  const customSpace = `tinycloud:pkh:eip155:1:${OWNER}:custom-secrets`;
  const withSpace = secretMigrateCleanup({
    profileName: "owner",
    space: customSpace,
    readFailed: [{ name: "OLD_KEY", scope: "team" }],
  });
  expect(withSpace).toEqual({
    grantCommand: `tc --profile owner auth request --grant --cap tinycloud.kv:${customSpace}:vault/secrets/scoped/team/OLD_KEY:del`,
    deleteCommands: [`tc --profile owner secrets delete OLD_KEY --scope team --space ${customSpace}`],
  });
  const parsed = await parseCapSpec(extractCapSpecs(withSpace!.grantCommand)[0]!, "owner", { allowLogicalSpaces: true });
  expect(parsed).toMatchObject({
    service: "tinycloud.kv",
    space: customSpace,
    path: "vault/secrets/scoped/team/OLD_KEY",
    actions: ["tinycloud.kv/del"],
  });

  // Unsafe profile or space tokens never emit commands.
  expect(secretMigrateCleanup({ profileName: "bad profile; rm -rf /", readFailed: [{ name: "OLD_KEY" }] })).toBeUndefined();
  expect(secretMigrateCleanup({ profileName: "owner", space: "secrets; echo pwn", readFailed: [{ name: "OLD_KEY" }] })).toBeUndefined();
});
