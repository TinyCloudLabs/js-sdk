import { afterAll, afterEach, beforeEach, describe, expect, mock, spyOn, test } from "bun:test";
import { link, lstat, mkdir, mkdtemp, open, readFile, readdir, rm, stat, symlink, writeFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { TCWSessionManager, completeSessionSetup, makeSpaceId, prepareSession, signEthereumMessage } from "@tinycloud/node-sdk-wasm";
import { Command } from "commander";
import { CLI_NAME } from "@tinycloud/operations/cli-name";
import type { ProfileConfig } from "../config/types.js";
import { readSession, withTinyCloudStateRoot, writeSession } from "@tinycloud/operations/state";
import { buildSecretRequestUrl, secretSetupFor } from "@tinycloud/operations/secret-request";

const SECRETS_OWNER = "did:pkh:eip155:1:0xd559CCd9EB87c530A9a349262669386dE93cf412";
const SECRETS_OWNER_SPACE = "tinycloud:pkh:eip155:1:0xd559ccd9eb87c530a9a349262669386de93cf412:secrets";
const OTHER_SECRET_SPACE = SECRETS_OWNER_SPACE.replace(/:secrets$/, ":other");

/** The operations `setup_required.setup` superset for one name. */
function operationSetupFor(name: string) {
  const setup = secretSetupFor(buildSecretRequestUrl({ owner: SECRETS_OWNER, names: [name] }));
  return {
    kind: "secret_manager",
    ...setup,
    secret: { name, space: SECRETS_OWNER_SPACE },
    message: "Ask the owner to add this secret in Secret Manager, then retry the operation.",
  };
}

const DEFAULT_NETWORK_ID =
  "urn:tinycloud:encryption:did:key:z6MkPrincipal:default";
const DEFAULT_NODE_DID = "did:key:z6MkPrincipal";
const SECRET_VALUE_CANARY = "tc-191-secret-value-canary";

type CLIErrorLike = {
  code: string;
  message: string;
  exitCode: number;
  metadata?: Record<string, unknown>;
};

type SecretResult<T> =
  | { ok: true; data: T }
  | { ok: false; error: { code: string; message: string; service?: string } };

type NetworkDescriptorLike = {
  networkId: string;
  ownerDid: string;
  name: string;
  members: Array<{ nodeId: string; role: "primary" | "share" }>;
  threshold: { n: number; t: number };
  state: "pending" | "generating" | "active" | "rotating" | "revoked" | "failed";
  publicEncryptionKey: string;
  alg: string;
  keyVersion: number;
  keyBackend: "local-one-of-one";
  createdAt: string;
  updatedAt: string;
};

type FakeNode = {
  did: string;
  replication?: { status: () => Promise<unknown> };
  getDefaultEncryptionNetworkId(name?: string): string;
  getEncryptionNetworkIdForSpace(spaceId: string, name?: string): string;
  secretsForSpace(spaceId: string): FakeNode["secrets"];
  readSecret(input: { space: string; name: string; scope?: string }): Promise<
    | { status: "ok"; value: string }
    | { status: "not_found" }
    | { status: "permission_required" }
    | { status: "read_failed" }
  >;
  secrets: {
    list(options?: { scope?: string; source?: "network" }): Promise<{ ok: true; data: string[] } | { ok: false; error: { code: string; message: string; service?: string } }>;
    get(name: string, options?: { scope?: string; source?: "network" }): Promise<{ ok: true; data: string } | { ok: false; error: { code: string; message: string; service?: string } }>;
    put(name: string, value: string, options?: { scope?: string }): Promise<{ ok: true; data: undefined } | { ok: false; error: { code: string; message: string; service?: string } }>;
    delete(name: string, options?: { scope?: string }): Promise<{ ok: true; data: undefined } | { ok: false; error: { code: string; message: string; service?: string } }>;
  };
  encryption: {
    decryptEnvelope(
      envelope: unknown,
      options: { proofs: string[] },
    ): Promise<SecretResult<Uint8Array>>;
  };
  useDelegation(delegation: unknown): Promise<{
    kv: {
      get(
        path: string,
        options: { raw: boolean; prefix: string },
      ): Promise<{ ok: true; data: { data: string } } | { ok: false; error: { code: string; message: string } }>;
    };
  }>;
  getEncryptionNetwork(nameOrNetworkId: string): Promise<NetworkDescriptorLike | null>;
  ensureEncryptionNetwork(name: string): Promise<NetworkDescriptorLike>;
  delegateTo(
    recipientDid: string,
    permissions: Array<{
      service: string;
      path: string;
      actions: string[];
    }>,
  ): Promise<{
    delegation: {
      cid: string;
      path: string;
      actions: string[];
    };
    prompted: boolean;
  }>;
};

const recorded = {
  outputs: [] as unknown[],
  spinners: [] as string[],
  errors: [] as unknown[],
  resolveContexts: [] as unknown[],
  ensureAuthenticated: [] as unknown[],
  listCalls: [] as Array<{ scope?: string } | undefined>,
  getCalls: [] as Array<{ name: string; options?: { scope?: string } }>,
  putCalls: [] as Array<{ name: string; value: string; options?: { scope?: string } }>,
  deleteCalls: [] as Array<{ name: string; options?: { scope?: string } }>,
  secretsForSpaceCalls: [] as string[],
  networkShowCalls: [] as string[],
  networkInitCalls: [] as string[],
  delegateCalls: [] as Array<{
    recipientDid: string;
    permissions: Array<{
      service: string;
      path: string;
      actions: string[];
    }>;
  }>,
  permissionRequests: [] as Array<{
    profile: string;
    requested: Array<{
      service: string;
      space?: string;
      path: string;
      actions: string[];
      skipPrefix?: boolean;
    }>;
  }>,
  sessionRefreshes: [] as Array<{ profile: string; host: string }>,
  signInReasons: [] as Array<string | undefined>,
  approvalReasons: [] as Array<string | undefined>,
  delegatedKvGets: [] as Array<{ path: string; options: { raw: boolean; prefix: string } }>,
  decryptEnvelopeCalls: [] as Array<{ envelope: unknown; options: { proofs: string[] } }>,
  networkReadCalls: [] as string[],
  networkReadSources: [] as Array<"network" | undefined>,
};
let canonicalResultOverride: unknown | null = null;

let currentNode: FakeNode;
let outputJsonRequested = false;
let interactive = true;
const stdinTTY = Object.getOwnPropertyDescriptor(process.stdin, "isTTY");
const stderrTTY = Object.getOwnPropertyDescriptor(process.stderr, "isTTY");
// A live OpenKey owner session; OpenKey always records its signed proof.
let currentSession: object | null = {
  expiresAt: "2099-01-01T00:00:00.000Z",
  address: "0x0000000000000000000000000000000000000001",
  chainId: 1,
  siwe: "siwe-message",
  signature: "0xsignature",
};
let currentProfile: ProfileConfig = {
  name: "default",
  host: "https://tinycloud.test",
  chainId: 1,
  spaceName: "default",
  did: "did:key:z6MkSession",
  createdAt: "2026-06-01T00:00:00.000Z",
  authMethod: "openkey" as const,
  posture: "owner-openkey" as const,
  operatorType: "human" as const,
};
let useStoredSession = false;

function resetRecorded(): void {
  recorded.outputs.length = 0;
  recorded.spinners.length = 0;
  recorded.errors.length = 0;
  recorded.resolveContexts.length = 0;
  recorded.ensureAuthenticated.length = 0;
  recorded.listCalls.length = 0;
  recorded.getCalls.length = 0;
  recorded.putCalls.length = 0;
  recorded.deleteCalls.length = 0;
  recorded.secretsForSpaceCalls.length = 0;
  recorded.networkShowCalls.length = 0;
  recorded.networkInitCalls.length = 0;
  recorded.delegateCalls.length = 0;
  recorded.permissionRequests.length = 0;
  recorded.approvalReasons.length = 0;
  recorded.sessionRefreshes.length = 0;
  recorded.signInReasons.length = 0;
  recorded.delegatedKvGets.length = 0;
  recorded.decryptEnvelopeCalls.length = 0;
  recorded.networkReadCalls.length = 0;
  recorded.networkReadSources.length = 0;
  canonicalResultOverride = null;
}

async function expiredSignedSession() {
  const privateKey = "4f3edf983ac636a65a842ce7c78d9aa706d3b113bce036f4d9c5c1b5605dce6f";
  const address = "0xe8c2ab8468210C4b507C0563A10da60990eaa792";
  const jwk = JSON.parse(new TCWSessionManager().jwk("default")!);
  const prepared = prepareSession({
    abilities: { kv: { "vault/secrets/KEY": ["tinycloud.kv/get"] } },
    address, chainId: 1, domain: "tinycloud.test",
    spaceId: makeSpaceId(address, 1, "secrets"), jwk,
    issuedAt: "2026-06-02T17:00:00.000Z",
    expirationTime: "2026-06-02T17:30:53.120Z",
  });
  const signature = `0x${signEthereumMessage(prepared.siwe, privateKey).replace(/^0x/, "")}`;
  return { ...completeSessionSetup({ ...prepared, signature }), siwe: prepared.siwe, signature, jwk, address, chainId: 1 };
}

function makeDescriptor(
  networkId: string = DEFAULT_NETWORK_ID,
): NetworkDescriptorLike {
  return {
    networkId,
    ownerDid: DEFAULT_NODE_DID,
    name: "default",
    members: [{ nodeId: DEFAULT_NODE_DID, role: "primary" }],
    threshold: { n: 1, t: 1 },
    state: "active",
    publicEncryptionKey: "AQID",
    alg: "x25519-aes256gcm/v1",
    keyVersion: 1,
    keyBackend: "local-one-of-one",
    createdAt: "2026-06-02T00:00:00.000Z",
    updatedAt: "2026-06-02T00:00:00.000Z",
  };
}

function makeFakeNode(overrides: {
  getResult?: SecretResult<string> | SecretResult<string>[];
  listResult?: SecretResult<string[]> | SecretResult<string[]>[];
  listError?: Error | Error[];
  putResult?: SecretResult<undefined> | SecretResult<undefined>[];
  deleteResult?: SecretResult<undefined> | SecretResult<undefined>[];
  networkShowResult?: NetworkDescriptorLike | null;
  networkInitResult?: NetworkDescriptorLike;
  delegateResult?: { delegation: { cid: string; path: string; actions: string[]; expiry?: Date }; prompted: boolean };
  delegatedKvResult?: { ok: true; data: { data: string } } | { ok: false; error: { code: string; message: string; meta?: Record<string, unknown>; keyAbsent?: true } };
  decryptResult?: SecretResult<Uint8Array>;
} = {}): FakeNode {
  const descriptor = overrides.networkInitResult ?? makeDescriptor();
  return {
    did: DEFAULT_NODE_DID,
    getDefaultEncryptionNetworkId(name = "default") {
      return `urn:tinycloud:encryption:${DEFAULT_NODE_DID}:${name}`;
    },
    getEncryptionNetworkIdForSpace(spaceId: string, name = "default") {
      if (spaceId.startsWith("tinycloud:pkh:eip155:1:0x0000000000000000000000000000000000000001:")) {
        return `urn:tinycloud:encryption:did:pkh:eip155:1:0x0000000000000000000000000000000000000001:${name}`;
      }
      return `urn:tinycloud:encryption:${DEFAULT_NODE_DID}:${name}`;
    },
    secretsForSpace(spaceId: string) {
      recorded.secretsForSpaceCalls.push(spaceId);
      return this.secrets;
    },
    secrets: {
      async list(options?: { scope?: string; source?: "network" }) {
        recorded.listCalls.push(options?.scope === undefined ? undefined : { scope: options.scope });
        if (options?.source === "network") recorded.networkReadCalls.push("list");
        const listError = nextError(overrides.listError);
        if (listError) throw listError;
        return nextResult(overrides.listResult, { ok: true as const, data: ["ANTHROPIC_API_KEY"] });
      },
      async get(name: string, options?: { scope?: string; source?: "network" }) {
        recorded.getCalls.push({ name, options: options?.scope === undefined ? undefined : { scope: options.scope } });
        if (options?.source === "network") recorded.networkReadCalls.push(`get:${name}`);
        recorded.networkReadSources.push(options?.source);
        return nextResult(overrides.getResult, { ok: true as const, data: "stored-value" });
      },
      async put(name: string, value: string, options?: { scope?: string }) {
        recorded.putCalls.push({ name, value, options });
        return nextResult(overrides.putResult, { ok: true as const, data: undefined });
      },
      async delete(name: string, options?: { scope?: string }) {
        recorded.deleteCalls.push({ name, options });
        return nextResult(overrides.deleteResult, { ok: true as const, data: undefined });
      },
    },
    async readSecret(input: { space: string; name: string; scope?: string }) {
      const service = input.space === "secrets" ? this.secrets : this.secretsForSpace(input.space);
      const result = await service.get(
        input.name,
        input.scope === undefined ? undefined : { scope: input.scope },
      );
      if (result.ok) return { status: "ok" as const, value: result.data };
      if (result.error.code === "NOT_FOUND" || result.error.code === "KEY_NOT_FOUND") {
        return { status: "not_found" as const };
      }
      if (result.error.code === "PERMISSION_DENIED") {
        return { status: "permission_required" as const };
      }
      return { status: "read_failed" as const };
    },
    encryption: {
      async decryptEnvelope(envelope: unknown, options: { proofs: string[] }) {
        recorded.decryptEnvelopeCalls.push({ envelope, options });
        return overrides.decryptResult ?? {
          ok: true as const,
          data: new TextEncoder().encode(JSON.stringify({ value: "delegated-value" })),
        };
      },
    },
    async useDelegation() {
      return {
        kv: {
          async get(path: string, options: { raw: boolean; prefix: string }) {
            recorded.delegatedKvGets.push({ path, options });
            return overrides.delegatedKvResult ?? {
              ok: true as const,
              data: {
                data: JSON.stringify({ networkId: DEFAULT_NETWORK_ID }),
              },
            };
          },
        },
      };
    },
    async getEncryptionNetwork(nameOrNetworkId: string) {
      recorded.networkShowCalls.push(nameOrNetworkId);
      return Object.hasOwn(overrides, "networkShowResult")
        ? overrides.networkShowResult!
        : descriptor;
    },
    async ensureEncryptionNetwork(name: string) {
      recorded.networkInitCalls.push(name);
      return overrides.networkInitResult ?? descriptor;
    },
    async delegateTo(recipientDid: string, permissions) {
      recorded.delegateCalls.push({ recipientDid, permissions });
      return (
        overrides.delegateResult ?? {
          delegation: {
            cid: "bafy-delegation",
            path: permissions[0]?.path ?? "",
            actions: permissions[0]?.actions ?? [],
          },
          prompted: false,
        }
      );
    },
  };
}

function nextError(error: Error | Error[] | undefined): Error | null {
  if (Array.isArray(error)) {
    return error.shift() ?? null;
  }
  return error ?? null;
}

function nextResult<T>(
  result: SecretResult<T> | SecretResult<T>[] | undefined,
  fallback: SecretResult<T>,
): SecretResult<T> {
  if (Array.isArray(result)) {
    return result.shift() ?? fallback;
  }
  return result ?? fallback;
}

mock.module("@tinycloud/node-sdk", () => ({
  // The fixture owner keeps its real EIP-55 spelling so the operations link builder accepts it.
  canonicalizeAddress: (address: string) =>
    address.toLowerCase() === SECRETS_OWNER.slice(-42).toLowerCase() ? SECRETS_OWNER.slice(-42) : address.toLowerCase(),
  makePkhSpaceId: (address: string, chainId: number, name: string) =>
    `tinycloud:pkh:eip155:${chainId}:${address.toLowerCase()}:${name}`,
  parsePkhDid: (did: string) => {
    const match = /^did:pkh:eip155:(\d+):(0x[0-9a-fA-F]{40})$/.exec(did);
    return match === null
      ? null
      : {
        method: "pkh",
        namespace: "eip155",
        chainId: Number(match[1]),
        address: match[2]!.toLowerCase(),
      };
  },
  parseSpaceUri: (space: string) => {
    const match = /^tinycloud:pkh:eip155:(\d+):(0x[0-9a-fA-F]{40}):(.+)$/.exec(space);
    if (match !== null) {
      return {
        owner: `did:pkh:eip155:${match[1]}:${match[2]!.toLowerCase()}`,
        name: match[3]!,
        chainId: match[1]!,
        address: match[2]!.toLowerCase(),
      };
    }
    return /^[a-zA-Z0-9_-]+$/.test(space) ? { owner: "", name: space } : null;
  },
  NodeWasmBindings: class NodeWasmBindings {
    parseRecapFromSiwe(): unknown[] {
      return [];
    }
  },
  resolveSecretListPrefix: (options?: { scope?: string }) =>
    options?.scope ? `vault/secrets/scoped/${options.scope.toLowerCase().replaceAll(/\s+/g, "-")}/` : "vault/secrets/",
  resolveSecretPath: (name: string, options?: { scope?: string }) => ({
    permissionPaths: {
      vault: options?.scope
        ? `vault/secrets/scoped/${options.scope.toLowerCase().replaceAll(/\s+/g, "-")}/${name}`
        : `vault/secrets/${name}`,
    },
  }),
  signedCompactUcanExpiry: () => undefined,
  principalDidEquals: (a: string, b: string) =>
    a.split("#")[0].toLowerCase() === b.split("#")[0].toLowerCase(),
}));

mock.module("../lib/permissions.js", () => ({
  loadAdditionalDelegations: async () => [],
  permissionsFromDelegation: (delegation: {
    spaceId: string;
    path: string;
    actions: string[];
    resources?: Array<{
      service: string;
      space?: string;
      path: string;
      actions: string[];
    }>;
  }) => {
    if (Array.isArray(delegation.resources) && delegation.resources.length > 0) {
      return delegation.resources.map((resource) => ({
        service: resource.service.startsWith("tinycloud.")
          ? resource.service
          : `tinycloud.${resource.service}`,
        space: resource.space ?? delegation.spaceId,
        path: resource.path,
        actions: [...resource.actions],
      }));
    }

    return [{
      service: "tinycloud.kv",
      space: delegation.spaceId,
      path: delegation.path,
      actions: [...delegation.actions],
    }];
  },
}));

mock.module("../config/profiles.js", () => ({
  ProfileManager: {
    // Login state is normally in memory here; expiry coverage reads the real persisted session.
    withLock: async <T>(_name: string, action: () => Promise<T>) => action(),
    resolveContext: async (globalOpts: { quiet?: boolean }) => {
      recorded.resolveContexts.push(globalOpts);
      return {
        profile: currentProfile.name,
        host: "https://tinycloud.test",
        ...(globalOpts.quiet ? { quiet: true } : {}),
      };
    },
    getProfile: async () => currentProfile,
    getSession: async () => useStoredSession ? readSession("default") : currentSession,
  },
}));

mock.module("../lib/sdk.js", () => ({
  ensureAuthenticated: async (ctx: unknown, options: unknown) => {
    recorded.ensureAuthenticated.push({ ctx, options });
    return currentNode;
  },
}));

mock.module("@tinycloud/operations", () => ({
  invokeOperation: async (
    operationId: string,
    operationVersion: number,
    _target: unknown,
    input: { name: string; scope?: string; space?: string },
  ) => {
    expect(operationId).toBe("tinycloud.secrets.get");
    expect(operationVersion).toBe(1);
    if (canonicalResultOverride !== null) return canonicalResultOverride;
    const targetSpace = input.space ?? "secrets";
    const read = await currentNode.readSecret({
      space: targetSpace,
      name: input.name,
      ...(input.scope === undefined ? {} : { scope: input.scope }),
    });
    if (read.status === "ok") {
      return {
        status: "ok" as const,
        operation: { operationId, operationVersion },
        context: { profile: "default", host: "https://tinycloud.test", posture: "owner-openkey" as const },
        output: { value: read.value },
      };
    }
    if (read.status === "permission_required") {
      const networkId = currentNode.getEncryptionNetworkIdForSpace(targetSpace);
      return {
        status: "authority_required" as const,
        operation: { operationId, operationVersion },
        context: { profile: "default", host: "https://tinycloud.test", posture: currentProfile.posture },
        missing: [
          {
            service: "tinycloud.kv",
            space: targetSpace,
            path: `vault/secrets${input.scope ? `/scoped/${input.scope.toLowerCase().replaceAll(/[^a-z0-9-]/g, "-")}` : ""}/${input.name}`,
            actions: ["tinycloud.kv/get"],
          },
          {
            service: "tinycloud.encryption",
            path: networkId,
            actions: ["tinycloud.encryption/decrypt"],
          },
        ],
        request: { requestId: "request-secret-get" },
        approval: { kind: "openkey" as const, requestId: "request-secret-get", fallback: "tc auth grant" },
        retry: { operationId, operationVersion, inputDigest: "digest", requiresCallerInput: false },
      };
    }
    if (read.status === "not_found") {
      return {
        status: "setup_required" as const,
        operation: { operationId, operationVersion },
        context: { profile: "default", host: "https://tinycloud.test", posture: currentProfile.posture },
        setup: operationSetupFor(input.name),
        retry: { operationId, operationVersion, inputDigest: "digest", requiresCallerInput: true },
      };
    }
    return {
      status: "error" as const,
      operation: { operationId, operationVersion },
      context: { profile: "default", host: "https://tinycloud.test", posture: currentProfile.posture },
      error: { code: "SECRET_READ_FAILED" as const, message: "The secret ciphertext could not be read.", retryable: false },
    };
  },
}));

mock.module("./auth.js", () => ({
  runAuthRequest: async () => { throw new Error("Unexpected auth request in secrets unit test"); },
  refreshOpenKeySession: async (profile: string, host: string, options?: { reason?: string }) => {
    recorded.sessionRefreshes.push({ profile, host });
    recorded.signInReasons.push(options?.reason);
    currentSession = { expiresAt: "2099-01-01T00:00:00.000Z", siwe: "siwe-message", signature: "0xsignature" };
  },
  ensureDelegationAuthority: async (params: {
    ctx: { profile: string };
    requested: Array<{
      service: string;
      space?: string;
      path: string;
      actions: string[];
      skipPrefix?: boolean;
    }>;
    reason?: string;
  }) => {
    recorded.approvalReasons.push(params.reason as string | undefined);
    recorded.permissionRequests.push({
      profile: params.ctx.profile,
      requested: params.requested,
    });
  },
}));

mock.module("../output/formatter.js", () => ({
  // Warning rendering is covered end to end in stored-grant-warnings.test.ts.
  operationWarnings: (value: unknown) => (Array.isArray(value) ? value : []),
  outputWarnings: () => {},
  formatCheck: (ok: boolean | "warn", label: string, detail?: string) =>
    `${String(ok)} ${label}${detail ? ` (${detail})` : ""}`,
  formatSection: (title: string) => title,
  outputJson: (payload: unknown) => {
    recorded.outputs.push(payload);
  },
  shouldOutputJson: () => outputJsonRequested,
  isInteractive: () => interactive,
  withSpinner: async (_message: string, fn: () => unknown) => {
    recorded.spinners.push(_message);
    return await fn();
  },
}));

mock.module("../output/theme.js", () => {
  const passthrough = (value: string) => value;
  return {
    theme: {
      hint: passthrough,
      success: passthrough,
      warn: passthrough,
    },
  };
});

class MockCLIError extends Error implements CLIErrorLike {
  constructor(
    public code: string,
    message: string,
    public exitCode: number,
    public metadata?: Record<string, unknown>,
  ) {
    super(message);
    this.name = "CLIError";
  }
}

mock.module("../output/errors.js", () => ({
  CLIError: MockCLIError,
  cliErrorFromService: (error: { code: string; message: string; meta?: Record<string, unknown> }) =>
    new MockCLIError(error.code, error.message, 1, error.meta),
  // Classification itself is covered by output/errors.test.ts.
  wrapError: (error: unknown) => error instanceof MockCLIError
    ? error
    : new MockCLIError("ERROR", error instanceof Error ? error.message : String(error), 1),
  handleError: (error: unknown) => {
    recorded.errors.push(error);
  },
}));

const { registerSecretsCommand } = await import("./secrets.js");

async function runSecretsCommand(args: string[]): Promise<void> {
  const program = new Command();
  program.option("--json", "Force JSON output");
  program.option("-q, --quiet", "Suppress non-essential output");
  registerSecretsCommand(program);
  outputJsonRequested = args.includes("--json");
  await program.parseAsync(["node", "tc", ...args], { from: "node" });
}

beforeEach(() => {
  resetRecorded();
  outputJsonRequested = false;
  useStoredSession = false;
  interactive = true;
  currentNode = makeFakeNode();
  currentSession = {
    expiresAt: "2099-01-01T00:00:00.000Z",
    address: "0x0000000000000000000000000000000000000001",
    chainId: 1,
    siwe: "siwe-message",
    signature: "0xsignature",
  };
  currentProfile = {
    name: "default",
    host: "https://tinycloud.test",
    chainId: 1,
    spaceName: "default",
    did: "did:key:z6MkSession",
    createdAt: "2026-06-01T00:00:00.000Z",
    authMethod: "openkey",
    posture: "owner-openkey",
    operatorType: "human",
  };
  Object.defineProperty(process.stdin, "isTTY", { configurable: true, get: () => interactive });
  Object.defineProperty(process.stderr, "isTTY", { configurable: true, get: () => interactive });
});
afterEach(() => {
  if (stdinTTY) Object.defineProperty(process.stdin, "isTTY", stdinTTY);
  else Reflect.deleteProperty(process.stdin, "isTTY");
  if (stderrTTY) Object.defineProperty(process.stderr, "isTTY", stderrTTY);
  else Reflect.deleteProperty(process.stderr, "isTTY");
});

// Temp home for this file. This block runs after the static imports, so it sets
// HOME, TC_HOME, COURIER_HOME and BUN_INSTALL_CACHE_DIR to a /var/tmp/tc1901.* dir
// before the code under test reads them; those reads happen lazily, at call time
// (for example `resolveProfilesDir` in secrets.ts), not at import. It does not
// redirect bun's own transpiler cache, which is resolved before this file loads.
const TEST_ROOT = await mkdtemp(join("/var/tmp", "tc1901."));
const TEST_HOME_KEYS = ["HOME", "TC_HOME", "COURIER_HOME", "BUN_INSTALL_CACHE_DIR"] as const;
const homeBefore: Record<(typeof TEST_HOME_KEYS)[number], string | undefined> = {
  HOME: process.env.HOME,
  TC_HOME: process.env.TC_HOME,
  COURIER_HOME: process.env.COURIER_HOME,
  BUN_INSTALL_CACHE_DIR: process.env.BUN_INSTALL_CACHE_DIR,
};
for (const key of TEST_HOME_KEYS) process.env[key] = TEST_ROOT;

function assertTestHome(): void {
  if (!/^\/var\/tmp\/tc1901\.[A-Za-z0-9]+$/.test(TEST_ROOT)) throw new Error(`test root ${TEST_ROOT} is not a tc1901 temp dir`);
  for (const key of TEST_HOME_KEYS) {
    if (process.env[key] !== TEST_ROOT) throw new Error(`${key} is not the test temp home`);
  }
}
assertTestHome();

afterAll(async () => {
  for (const key of TEST_HOME_KEYS) {
    const value = homeBefore[key];
    if (value === undefined) delete process.env[key];
    else process.env[key] = value;
  }
  await rm(TEST_ROOT, { recursive: true, force: true });
});

describe("CLI secrets commands", () => {
  test("preserves canonical auth, network, and Secret Manager compatibility mappings", async () => {
    canonicalResultOverride = {
      status: "error",
      operation: { operationId: "tinycloud.secrets.get", operationVersion: 1 },
      context: { profile: "default", host: "https://tinycloud.test", posture: "unauthenticated" },
      error: { code: "PROFILE_POSTURE_NOT_ALLOWED", message: "Not authenticated.", retryable: false },
    };
    await runSecretsCommand(["secrets", "get", "ANTHROPIC_API_KEY"]);
    const authError = recorded.errors.pop() as CLIErrorLike;
    expect(authError).toMatchObject({ code: "AUTH_REQUIRED", exitCode: 3 });
    expect(authError.metadata?.hint).toContain("auth login");

    canonicalResultOverride = {
      status: "error",
      operation: { operationId: "tinycloud.secrets.get", operationVersion: 1 },
      context: { profile: "default", host: "https://tinycloud.test", posture: "owner-openkey" },
      error: { code: "NODE_UNREACHABLE", message: "The TinyCloud node could not be reached.", retryable: true },
    };
    await runSecretsCommand(["secrets", "get", "ANTHROPIC_API_KEY"]);
    expect(recorded.errors.pop()).toMatchObject({ code: "NETWORK_ERROR", exitCode: 6 });
    canonicalResultOverride = {
      status: "error",
      operation: { operationId: "tinycloud.secrets.get", operationVersion: 1 },
      context: { profile: "default", host: "https://tinycloud.test", posture: "owner-openkey" },
      error: { code: "NODE_NOT_RESPONDING", message: "retry message from service", retryable: true },
    };
    await runSecretsCommand(["secrets", "get", "ANTHROPIC_API_KEY"]);
    expect(recorded.errors.pop()).toMatchObject({
      code: "NODE_NOT_RESPONDING",
      exitCode: 6,
    });

    const setup = operationSetupFor("ANTHROPIC_API_KEY");
    canonicalResultOverride = {
      status: "setup_required",
      operation: { operationId: "tinycloud.secrets.get", operationVersion: 1 },
      context: { profile: "default", host: "https://tinycloud.test", posture: "owner-openkey" },
      setup,
      retry: { operationId: "tinycloud.secrets.get", operationVersion: 1, inputDigest: "digest", requiresCallerInput: true },
    };
    await runSecretsCommand(["secrets", "get", "ANTHROPIC_API_KEY"]);
    // error.setup is exactly the value-free projection; kind/secret/message stay out.
    const notFound = recorded.errors.pop() as CLIErrorLike;
    expect(notFound).toMatchObject({ code: "NOT_FOUND", exitCode: 4 });
    expect(notFound.metadata?.setup).toEqual({
      url: setup.url,
      names: ["ANTHROPIC_API_KEY"],
      owner: SECRETS_OWNER,
      action: "add_secret",
    });
    expect(setup.url).toStartWith("https://secrets.tinycloud.xyz/request?owner=");
    expect(notFound.metadata?.hint).toContain(`${CLI_NAME} secrets request ANTHROPIC_API_KEY --owner '${SECRETS_OWNER}'`);

    // A local identity, or a secret no link can express: KV_NOT_FOUND, a hint, no setup.
    canonicalResultOverride = {
      status: "error",
      operation: { operationId: "tinycloud.secrets.get", operationVersion: 1 },
      context: { profile: "default", host: "https://tinycloud.test", posture: "local-owner-key" },
      error: {
        code: "KV_NOT_FOUND",
        message: "Store it with: tc secrets put ANTHROPIC_API_KEY --stdin",
        retryable: false,
        details: { names: ["ANTHROPIC_API_KEY"], recoveryKind: "put_locally" },
      },
    };
    await runSecretsCommand(["secrets", "get", "ANTHROPIC_API_KEY"]);
    const localNotFound = recorded.errors.pop() as CLIErrorLike;
    expect(localNotFound).toMatchObject({
      code: "NOT_FOUND",
      exitCode: 4,
      metadata: { hint: "Store it with: tc secrets put ANTHROPIC_API_KEY --stdin" },
    });
    expect(localNotFound.metadata).not.toHaveProperty("setup");
  });

  test("a missing secret outside the default secrets space has no add link", async () => {
    for (const [space, shouldLink] of [[OTHER_SECRET_SPACE, false], [SECRETS_OWNER_SPACE, true]] as const) {
      const setup = operationSetupFor("API_KEY");
      canonicalResultOverride = {
        status: "setup_required",
        context: { profile: "default", posture: "delegate-session" },
        setup: { ...setup, scope: "team", secret: { name: "API_KEY", scope: "team", space } },
      };
      await runSecretsCommand(["secrets", "get", "API_KEY", "--scope", "team", "--space", space]);
      const error = recorded.errors.pop() as CLIErrorLike;
      expect(error).toMatchObject({ code: "NOT_FOUND", exitCode: 4 });
      if (shouldLink) {
        expect(error.metadata?.setup).toBeDefined();
      } else {
        expect(error.metadata?.setup).toBeUndefined();
        expect(error.metadata?.hint).toContain(`store API_KEY in ${space} with scope "team"`);
        expect(error.metadata?.hint).not.toMatch(/https:\/\/|secrets request/);
      }
    }
  });

  test("preserves the get help spelling and output aliases", () => {
    const program = new Command();
    registerSecretsCommand(program);
    const secrets = program.commands.find((command) => command.name() === "secrets");
    const get = secrets?.commands.find((command) => command.name() === "get");
    const help = get?.helpInformation() ?? "";

    expect(help).toContain("secrets get [options] <name>");
    expect(help).toContain("--raw");
    expect(help).toContain("--value-only");
    expect(help).toContain("-o, --output <file>");
    expect(help).toContain("--delegation <source>");
  });

  test("routes put/get/list/delete through node.secrets", async () => {
    await runSecretsCommand(["secrets", "list", "--scope", "Food Tracker"]);
    await runSecretsCommand(["secrets", "get", "ANTHROPIC_API_KEY"]);
    await runSecretsCommand(["secrets", "put", "ANTHROPIC_API_KEY", "super-secret"]);
    await runSecretsCommand(["secrets", "delete", "ANTHROPIC_API_KEY"]);

    expect(recorded.listCalls).toEqual([{ scope: "Food Tracker" }]);
    expect(recorded.networkReadCalls).toEqual(["list"]);
    expect(recorded.getCalls).toEqual([
      { name: "ANTHROPIC_API_KEY", options: undefined },
    ]);
    expect(recorded.putCalls).toEqual([
      {
        name: "ANTHROPIC_API_KEY",
        value: "super-secret",
        options: { namedKey: true },
      },
    ]);
    expect(recorded.deleteCalls).toEqual([
      { name: "ANTHROPIC_API_KEY", options: undefined },
    ]);
    expect(recorded.outputs).toEqual([
      { secrets: ["ANTHROPIC_API_KEY"], count: 1, scope: "Food Tracker" },
      { name: "ANTHROPIC_API_KEY", value: "stored-value" },
      { name: "ANTHROPIC_API_KEY", written: true },
      { name: "ANTHROPIC_API_KEY", deleted: true },
    ]);
    expect(recorded.spinners).toEqual([
      "Listing secrets...",
      "Getting secret ANTHROPIC_API_KEY...",
      "Storing secret ANTHROPIC_API_KEY...",
      "Deleting secret ANTHROPIC_API_KEY...",
    ]);
  });

  test("supports ordinary, raw, value-only, and explicit --json success output", async () => {
    await runSecretsCommand(["--json", "secrets", "get", "ANTHROPIC_API_KEY"]);
    expect(recorded.outputs).toEqual([{ name: "ANTHROPIC_API_KEY", value: "stored-value" }]);
    expect(outputJsonRequested).toBe(true);

    const writes: string[] = [];
    const stdout = process.stdout as unknown as { write: (chunk: unknown) => boolean };
    const originalWrite = stdout.write;
    stdout.write = (chunk: unknown) => {
      writes.push(String(chunk));
      return true;
    };
    try {
      await runSecretsCommand(["secrets", "get", "ANTHROPIC_API_KEY", "--raw"]);
      await runSecretsCommand(["secrets", "get", "ANTHROPIC_API_KEY", "--value-only"]);
    } finally {
      stdout.write = originalWrite;
    }

    expect(writes).toEqual(["stored-value", "stored-value"]);
  });

  test("rejects invalid secret names and scopes with usage errors", async () => {
    await runSecretsCommand(["secrets", "get", "not-a-secret"]);
    expect(recorded.errors[0]).toMatchObject({ code: "INVALID_SECRET_NAME", exitCode: 2 });

    resetRecorded();
    await runSecretsCommand(["secrets", "get", "ANTHROPIC_API_KEY", "--scope", "default"]);
    expect(recorded.errors[0]).toMatchObject({ code: "INVALID_SECRET_SCOPE", exitCode: 2 });
  });

  test("emits the exact --json command error and usage exit code", async () => {
    const home = await mkdtemp(join(tmpdir(), "tc-secrets-cli-"));
    try {
      const profileDir = join(home, ".tinycloud", "profiles", "default");
      await mkdir(profileDir, { recursive: true });
      await writeFile(join(profileDir, "profile.json"), JSON.stringify({
        name: "default",
        host: "https://node.tinycloud.test",
        chainId: 1,
        spaceName: "default",
        did: "did:key:z6MkSession",
        createdAt: "2026-07-14T12:00:00.000Z",
        authMethod: "openkey",
        posture: "owner-openkey",
        operatorType: "human",
      }), "utf8");

      const child = Bun.spawn([
        process.execPath,
        join(process.cwd(), "packages/cli/test-support/secrets-json-error.ts"),
        "--quiet",
        "--json",
        "secrets",
        "get",
        "not-a-secret",
      ], {
        cwd: process.cwd(),
        env: { ...process.env, HOME: home, TC_HOME: home },
        stdout: "pipe",
        stderr: "pipe",
      });
      const [stdout, stderr, exitCode] = await Promise.all([
        new Response(child.stdout).text(),
        new Response(child.stderr).text(),
        child.exited,
      ]);

      expect(exitCode, stderr).toBe(2);
      expect(stdout).toBe("");
      expect(stderr).toBe([
        "{",
        '  "error": {',
        '    "code": "INVALID_SECRET_NAME",',
        '    "message": "Invalid secret name \\"not-a-secret\\". Secret names must match ^[A-Z][A-Z0-9_]*$."',
        "  }",
        "}",
        "",
      ].join("\n"));
    } finally {
      await rm(home, { recursive: true, force: true });
    }
  });

  test("maps absent, owner permission, and delegated decrypt failures without treating failures as absence", async () => {
    currentNode = makeFakeNode({
      getResult: { ok: false, error: { code: "NOT_FOUND", message: "missing" } },
    });
    await runSecretsCommand(["secrets", "get", "ANTHROPIC_API_KEY"]);
    expect(recorded.errors[0]).toMatchObject({ code: "NOT_FOUND", exitCode: 4 });

    resetRecorded();
    currentNode = makeFakeNode({
      getResult: { ok: false, error: { code: "PERMISSION_DENIED", message: "permission denied" } },
    });
    await runSecretsCommand(["secrets", "get", "ANTHROPIC_API_KEY"]);
    expect(recorded.errors[0]).toMatchObject({ code: "PERMISSION_DENIED", exitCode: 5 });
    expect(recorded.outputs).toEqual([]);

    resetRecorded();
    const dir = await mkdtemp(join(tmpdir(), "tc-secrets-decrypt-"));
    const source = join(dir, "delegation.json");
    await writeFile(source, JSON.stringify({
      delegation: {
        cid: "bafy-decrypt-failure",
        spaceId: "secrets",
        path: "vault/secrets/ANTHROPIC_API_KEY",
        actions: ["tinycloud.kv/get"],
        delegateDID: "did:key:z6MkDelegate",
        ownerAddress: "0xOwner",
        chainId: 1,
        expiry: "2099-01-01T00:00:00.000Z",
        delegationHeader: { Authorization: "Bearer delegated" },
      },
      permissions: [
        { service: "tinycloud.kv", space: "secrets", path: "vault/secrets/ANTHROPIC_API_KEY", actions: ["tinycloud.kv/get"] },
        { service: "tinycloud.encryption", path: DEFAULT_NETWORK_ID, actions: ["tinycloud.encryption/decrypt"] },
      ],
    }), "utf8");
    currentNode = makeFakeNode({
      delegatedKvResult: {
        ok: true,
        data: { data: JSON.stringify({ networkId: DEFAULT_NETWORK_ID, ciphertext: SECRET_VALUE_CANARY }) },
      },
      decryptResult: { ok: false, error: { code: "DECRYPTION_FAILED", message: "ciphertext could not be decrypted" } },
    });
    try {
      await runSecretsCommand(["secrets", "get", "ANTHROPIC_API_KEY", "--delegation", source]);
    } finally {
      await rm(dir, { recursive: true, force: true });
    }
    expect(recorded.errors[0]).toMatchObject({ code: "DECRYPTION_FAILED", exitCode: 1 });
    expect(recorded.errors[0]).not.toMatchObject({ code: "NOT_FOUND" });
    expect([
      JSON.stringify(recorded.outputs),
      ...(recorded.errors.map((error) => error instanceof Error ? error.message : String(error))),
    ].join("\n")).not.toContain(SECRET_VALUE_CANARY);
  });

  test("maps delegated decrypt PERMISSION_DENIED without requesting owner authority", async () => {
    const dir = await mkdtemp(join(tmpdir(), "tc-secrets-decrypt-permission-"));
    const source = join(dir, "delegation.json");
    await writeFile(source, JSON.stringify({
      delegation: {
        cid: "bafy-decrypt-permission",
        spaceId: "secrets",
        path: "vault/secrets/ANTHROPIC_API_KEY",
        actions: ["tinycloud.kv/get"],
        delegateDID: "did:key:z6MkDelegate",
        ownerAddress: "0xOwner",
        chainId: 1,
        expiry: "2099-01-01T00:00:00.000Z",
        delegationHeader: { Authorization: "Bearer delegated" },
      },
      permissions: [
        { service: "tinycloud.kv", space: "secrets", path: "vault/secrets/ANTHROPIC_API_KEY", actions: ["tinycloud.kv/get"] },
        { service: "tinycloud.encryption", path: DEFAULT_NETWORK_ID, actions: ["tinycloud.encryption/decrypt"] },
      ],
    }), "utf8");
    currentNode = makeFakeNode({
      delegatedKvResult: { ok: true, data: { data: JSON.stringify({ networkId: DEFAULT_NETWORK_ID, ciphertext: SECRET_VALUE_CANARY }) } },
      decryptResult: { ok: false, error: { code: "PERMISSION_DENIED", message: "decrypt capability denied" } },
    });
    try {
      await runSecretsCommand(["secrets", "get", "ANTHROPIC_API_KEY", "--delegation", source]);
    } finally {
      await rm(dir, { recursive: true, force: true });
    }

    expect(recorded.errors[0]).toMatchObject({ code: "PERMISSION_DENIED", exitCode: 5 });
    expect(recorded.permissionRequests).toEqual([]);
    expect([
      JSON.stringify(recorded.outputs),
      ...(recorded.errors.map((error) => error instanceof Error ? error.message : String(error))),
    ].join("\n")).not.toContain(SECRET_VALUE_CANARY);
  });

  test("preserves the shipped generic exit code for delegated transport results without retrying", async () => {
    const dir = await mkdtemp(join(tmpdir(), "tc-secrets-transport-"));
    const source = join(dir, "delegation.json");
    await writeFile(source, JSON.stringify({
      delegation: {
        cid: "bafy-transport-failure",
        spaceId: "secrets",
        path: "vault/secrets/ANTHROPIC_API_KEY",
        actions: ["tinycloud.kv/get"],
        delegateDID: "did:key:z6MkDelegate",
        ownerAddress: "0xOwner",
        chainId: 1,
        expiry: "2099-01-01T00:00:00.000Z",
        delegationHeader: { Authorization: "Bearer delegated" },
      },
      permissions: [
        { service: "tinycloud.kv", space: "secrets", path: "vault/secrets/ANTHROPIC_API_KEY", actions: ["tinycloud.kv/get"] },
        { service: "tinycloud.encryption", path: DEFAULT_NETWORK_ID, actions: ["tinycloud.encryption/decrypt"] },
      ],
    }), "utf8");
    currentNode = makeFakeNode({
      delegatedKvResult: { ok: false, error: { code: "TRANSPORT_ERROR", message: "connection dropped while reading envelope" } },
    });
    try {
      await runSecretsCommand(["secrets", "get", "ANTHROPIC_API_KEY", "--delegation", source]);
    } finally {
      await rm(dir, { recursive: true, force: true });
    }

    expect(recorded.errors[0]).toMatchObject({ code: "TRANSPORT_ERROR", exitCode: 1 });
    expect(recorded.delegatedKvGets).toHaveLength(1);
    expect(recorded.permissionRequests).toEqual([]);
  });

  describe("--delegation missing secrets and refusals (S3-T1)", () => {
    async function delegatedGet(
      delegatedKvResult: { ok: false; error: { code: string; message: string } },
      extraArgs: string[] = [],
      space = SECRETS_OWNER_SPACE,
    ): Promise<CLIErrorLike> {
      const dir = await mkdtemp(join(tmpdir(), "tc-secrets-delegated-missing-"));
      const source = join(dir, "delegation.json");
      await writeFile(source, JSON.stringify({
        delegation: {
          cid: "bafy-delegated-missing",
          spaceId: space,
          path: "vault/secrets/ANTHROPIC_API_KEY",
          actions: ["tinycloud.kv/get"],
          delegateDID: "did:key:z6MkDelegate",
          ownerAddress: "0xd559CCd9EB87c530A9a349262669386dE93cf412",
          chainId: 1,
          expiry: "2099-01-01T00:00:00.000Z",
          delegationHeader: { Authorization: "Bearer delegated" },
        },
        permissions: [
          { service: "tinycloud.kv", space: space === SECRETS_OWNER_SPACE ? "secrets" : space, path: "vault/secrets/ANTHROPIC_API_KEY", actions: ["tinycloud.kv/get"] },
          { service: "tinycloud.encryption", path: DEFAULT_NETWORK_ID, actions: ["tinycloud.encryption/decrypt"] },
        ],
      }), "utf8");
      currentNode = makeFakeNode({ delegatedKvResult });
      resetRecorded();
      try {
        await runSecretsCommand(["secrets", "get", "ANTHROPIC_API_KEY", "--delegation", source, ...extraArgs]);
      } finally {
        await rm(dir, { recursive: true, force: true });
      }
      expect(recorded.errors).toHaveLength(1);
      return recorded.errors[0] as CLIErrorLike;
    }
    const missing = { ok: false as const, error: { code: "KV_NOT_FOUND", message: "Key not found", keyAbsent: true } };

    test("a delegate's missing secret in another space has no add link", async () => {
      currentProfile = { ...currentProfile, posture: "delegate-session" };
      const error = await delegatedGet(missing, ["--space", OTHER_SECRET_SPACE], OTHER_SECRET_SPACE);
      expect(error).toMatchObject({ code: "NOT_FOUND", exitCode: 4 });
      expect(error.metadata?.setup).toBeUndefined();
      expect(error.metadata?.hint).toContain(`store ANTHROPIC_API_KEY in ${OTHER_SECRET_SPACE}`);
    });

    test("a delegate's NOT_FOUND carries the owner's canonical /request setup", async () => {
      currentProfile = { ...currentProfile, posture: "delegate-session" };
      const error = await delegatedGet(missing);
      expect(error).toMatchObject({ code: "NOT_FOUND", exitCode: 4 });
      expect(error.metadata?.setup).toEqual(
        secretSetupFor(buildSecretRequestUrl({ owner: SECRETS_OWNER, names: ["ANTHROPIC_API_KEY"] })),
      );
      expect(error.metadata?.hint).toContain(`${CLI_NAME} secrets request ANTHROPIC_API_KEY --owner '${SECRETS_OWNER}'`);
    });

    test("a local identity never gets a link: persisted local, --private-key, TC_PRIVATE_KEY, hybrid privateKey", async () => {
      const cases: Array<{ label: string; profile?: Record<string, unknown>; args?: string[]; env?: string }> = [
        { label: "persisted local", profile: { authMethod: "local", posture: "local-owner-key" } },
        { label: "--private-key", args: ["--private-key", "0x" + "11".repeat(32)] },
        { label: "TC_PRIVATE_KEY", env: "0x" + "22".repeat(32) },
        { label: "hybrid privateKey", profile: { authMethod: "openkey", posture: "owner-openkey", privateKey: "33".repeat(32) } },
      ];
      const previousKey = process.env.TC_PRIVATE_KEY;
      try {
        for (const entry of cases) {
          currentProfile = { ...currentProfile, posture: "delegate-session", ...entry.profile };
          if (entry.env === undefined) delete process.env.TC_PRIVATE_KEY;
          else process.env.TC_PRIVATE_KEY = entry.env;
          const error = await delegatedGet(missing, entry.args);
          expect({ label: entry.label, code: error.code, exitCode: error.exitCode }).toEqual({
            label: entry.label,
            code: "NOT_FOUND",
            exitCode: 4,
          });
          expect(error.metadata).not.toHaveProperty("setup");
          expect(String(error.metadata?.hint)).toContain("tc secrets put ANTHROPIC_API_KEY --stdin");
        }
      } finally {
        if (previousKey === undefined) delete process.env.TC_PRIVATE_KEY;
        else process.env.TC_PRIVATE_KEY = previousKey;
      }
    });

    test("AUTH_UNAUTHORIZED and PERMISSION_DENIED from the delegated read exit 5", async () => {
      currentProfile = { ...currentProfile, posture: "delegate-session" };
      for (const code of ["AUTH_UNAUTHORIZED", "PERMISSION_DENIED"]) {
        const error = await delegatedGet({ ok: false, error: { code, message: "refused" } });
        expect(error).toMatchObject({ code: "PERMISSION_DENIED", exitCode: 5 });
      }
    });
  });

  test("does not fall back to owner acquisition for delegate-session secrets get", async () => {
    currentProfile = { ...currentProfile, posture: "delegate-session" };
    currentNode = makeFakeNode({
      getResult: {
        ok: false,
        error: { code: "PERMISSION_DENIED", message: "permission denied while reading secret" },
      },
    });

    await runSecretsCommand(["secrets", "get", "ANTHROPIC_API_KEY"]);

    expect(recorded.getCalls).toEqual([{ name: "ANTHROPIC_API_KEY", options: undefined }]);
    expect(recorded.permissionRequests).toEqual([]);
    expect(recorded.errors[0]).toMatchObject({ code: "PERMISSION_DENIED", exitCode: 5 });
  });

  test("routes --space operations and permission requests to the requested TinyCloud space", async () => {
    const targetSpace = "tinycloud:pkh:eip155:1:0x0000000000000000000000000000000000000001:other";
    const targetNetwork = "urn:tinycloud:encryption:did:pkh:eip155:1:0x0000000000000000000000000000000000000001:default";
    currentNode = makeFakeNode({
      getResult: [
        {
          ok: false,
          error: {
            code: "PERMISSION_DENIED",
            service: "secrets",
            message: "Cannot autosign tinycloud.kv/get for ANTHROPIC_API_KEY",
          },
        },
        { ok: true, data: "stored-value" },
      ],
    });

    await runSecretsCommand(["secrets", "get", "ANTHROPIC_API_KEY", "--space", "other"]);

    expect(recorded.secretsForSpaceCalls).toEqual([targetSpace, targetSpace]);
    expect(recorded.getCalls).toEqual([
      { name: "ANTHROPIC_API_KEY", options: undefined },
      { name: "ANTHROPIC_API_KEY", options: undefined },
    ]);
    expect(recorded.permissionRequests).toEqual([
      {
        profile: "default",
        requested: [
          {
            service: "tinycloud.kv",
            space: targetSpace,
            path: "vault/secrets/ANTHROPIC_API_KEY",
            actions: ["tinycloud.kv/get"],
          },
          {
            service: "tinycloud.encryption",
            path: targetNetwork,
            actions: ["tinycloud.encryption/decrypt"],
          },
        ],
      },
    ]);
    expect(recorded.outputs).toEqual([
      { name: "ANTHROPIC_API_KEY", value: "stored-value" },
    ]);
  });

  test("delegated get honors --space when selecting delegation resources", async () => {
    const targetSpace = "tinycloud:pkh:eip155:1:0x0000000000000000000000000000000000000001:other";
    const dir = await mkdtemp(join(tmpdir(), "tc-secrets-"));
    const source = join(dir, "delegation.json");

    await writeFile(source, JSON.stringify({
      delegation: {
        cid: "bafy-delegated-other",
        spaceId: targetSpace,
        path: "vault/secrets/ANTHROPIC_API_KEY",
        actions: ["tinycloud.kv/get"],
        delegateDID: "did:key:z6MkDelegate",
        ownerAddress: "0x0000000000000000000000000000000000000001",
        chainId: 1,
        expiry: "2099-01-01T00:00:00.000Z",
        delegationHeader: { Authorization: "Bearer delegated" },
      },
      permissions: [
        {
          service: "tinycloud.kv",
          space: targetSpace,
          path: "vault/secrets/ANTHROPIC_API_KEY",
          actions: ["tinycloud.kv/get"],
        },
        {
          service: "tinycloud.encryption",
          path: DEFAULT_NETWORK_ID,
          actions: ["tinycloud.encryption/decrypt"],
        },
      ],
    }));

    try {
      await runSecretsCommand([
        "secrets",
        "get",
        "ANTHROPIC_API_KEY",
        "--space",
        "other",
        "--delegation",
        source,
      ]);
    } finally {
      await rm(dir, { recursive: true, force: true });
    }

    expect(recorded.delegatedKvGets).toEqual([
      {
        path: "vault/secrets/ANTHROPIC_API_KEY",
        options: { raw: true, prefix: "" },
      },
    ]);
    expect(recorded.decryptEnvelopeCalls).toEqual([
      {
        envelope: { networkId: DEFAULT_NETWORK_ID },
        options: { proofs: ["bafy-delegated-other"] },
      },
    ]);
    expect(recorded.outputs).toEqual([
      { name: "ANTHROPIC_API_KEY", value: "delegated-value" },
    ]);
  });

  test("refreshes an unverified owner OpenKey session (no signed proof) before listing secrets (TC-1059)", async () => {
    currentSession = { expiresAt: "2099-01-01T00:00:00.000Z" };

    await runSecretsCommand(["secrets", "list"]);

    expect(recorded.sessionRefreshes).toEqual([
      { profile: "default", host: "https://tinycloud.test" },
    ]);
    expect(recorded.outputs).toEqual([
      { secrets: ["ANTHROPIC_API_KEY"], count: 1 },
    ]);
  });

  test("explains the general sign-in when refreshing before listing secrets", async () => {
    currentSession = {
      siwe: [
        "tinycloud.test wants you to sign in",
        "Expiration Time: 2026-06-02T17:30:53.120Z",
      ].join("\n"),
    };

    await runSecretsCommand(["secrets", "list"]);

    expect(recorded.sessionRefreshes).toEqual([
      { profile: "default", host: "https://tinycloud.test" },
    ]);
    expect(recorded.signInReasons).toEqual(["Sign in so your agent can use your TinyCloud."]);
    expect(recorded.ensureAuthenticated).toHaveLength(1);
    expect(recorded.listCalls).toEqual([undefined]);
    expect(recorded.outputs).toEqual([
      { secrets: ["ANTHROPIC_API_KEY"], count: 1 },
    ]);
    expect(recorded.spinners).toEqual([
      "Refreshing TinyCloud session...",
      "Listing secrets...",
    ]);
  });

  const defaultSpace = SECRETS_OWNER_SPACE.replace(/:secrets$/, ":default");
  test.each(["default", defaultSpace])("does not exclude secrets on a sign-in for --space %s", async (space) => {
    currentProfile = { ...currentProfile, ownerDid: SECRETS_OWNER };
    currentSession = { expirationTime: 1 };
    const write = spyOn(process.stderr, "write").mockImplementation(() => true);
    try {
      await runSecretsCommand(["secrets", "put", "DEMO_TOKEN", "test-value", "--space", space]);
      expect(write.mock.calls).toEqual([["Sign in so your agent can use your TinyCloud.\n"]]);
    } finally {
      write.mockRestore();
    }
    expect(recorded.signInReasons).toEqual(["Sign in so your agent can use your TinyCloud."]);
    expect(recorded.secretsForSpaceCalls).toEqual([defaultSpace]);
    expect(recorded.outputs).toEqual([{ name: "DEMO_TOKEN", written: true }]);
  });

  test("quiet secrets sign-in still sends a reason without printing the explanatory line", async () => {
    currentSession = { expirationTime: 1 };
    const write = spyOn(process.stderr, "write").mockImplementation(() => true);
    try {
      await runSecretsCommand(["--quiet", "secrets", "list"]);
      expect(write.mock.calls).toEqual([]);
    } finally {
      write.mockRestore();
    }
    expect(recorded.signInReasons).toEqual(["Sign in so your agent can use your TinyCloud."]);
  });

  test("refreshes an expired owner OpenKey session with numeric seconds expiry", async () => {
    currentSession = {
      expirationTime: 1,
    };

    await runSecretsCommand(["secrets", "list"]);

    expect(recorded.sessionRefreshes).toEqual([
      { profile: "default", host: "https://tinycloud.test" },
    ]);
    expect(recorded.listCalls).toEqual([undefined]);
  });

  test("queries the authoritative encryption network before reporting it", async () => {
    const descriptor = makeDescriptor();
    currentNode = makeFakeNode({ networkShowResult: descriptor });

    await runSecretsCommand(["secrets", "network", "show", "default"]);

    expect(recorded.networkShowCalls).toEqual(["default"]);
    expect(recorded.outputs).toEqual([
      {
        networkId: descriptor.networkId,
        exists: true,
        descriptor,
      },
    ]);
  });

  test("doctor reports an existing encryption network and readable secret", async () => {
    const descriptor = makeDescriptor();
    currentNode = makeFakeNode({ networkShowResult: descriptor });
    currentNode.replication = { status: async () => [{ state: "ready" }] };

    await runSecretsCommand(["--json", "secrets", "doctor", "ANTHROPIC_API_KEY", "--scope", "Food Tracker"]);

    expect(recorded.networkShowCalls).toEqual(["default"]);
    expect(recorded.getCalls).toEqual([
      { name: "ANTHROPIC_API_KEY", options: { scope: "Food Tracker" } },
    ]);
    expect(recorded.networkReadCalls).toEqual(["get:ANTHROPIC_API_KEY"]);
    expect(recorded.networkReadSources).toEqual(["network"]);
    expect(await currentNode.replication.status()).toEqual([{ state: "ready" }]);
    expect(recorded.outputs).toEqual([
      {
        healthy: true,
        network: {
          name: "default",
          networkId: DEFAULT_NETWORK_ID,
          exists: true,
          state: "active",
        },
        secret: {
          name: "ANTHROPIC_API_KEY",
          path: "vault/secrets/scoped/food-tracker/ANTHROPIC_API_KEY",
          scope: "food-tracker",
          exists: true,
          readable: true,
        },
        checks: [
          {
            name: "Encryption network",
            ok: true,
            detail: "default (active)",
          },
          {
            name: "Secret access",
            ok: true,
            detail: "vault/secrets/scoped/food-tracker/ANTHROPIC_API_KEY readable",
          },
        ],
      },
    ]);
  });

  test("doctor distinguishes a denied read from a confirmed missing secret", async () => {
    currentProfile = { ...currentProfile, posture: "delegate-session" };
    for (const [code, exists] of [["PERMISSION_DENIED", null], ["KV_NOT_FOUND", false]] as const) {
      resetRecorded();
      currentNode = makeFakeNode({
        networkShowResult: makeDescriptor(),
        getResult: { ok: false, error: { code, message: code === "PERMISSION_DENIED" ? "Permission denied" : "Key not found" } },
      });

      await runSecretsCommand(["--json", "secrets", "doctor", "API_KEY", "--scope", "team", "--space", OTHER_SECRET_SPACE]);

      expect(recorded.outputs).toEqual([expect.objectContaining({
        secret: expect.objectContaining({ exists, readable: false }),
        checks: expect.arrayContaining([expect.objectContaining({
          name: "Secret access",
          ...(exists === null ? { detail: expect.stringContaining("existence unknown") } : {}),
          hint: expect.stringContaining(`store API_KEY in ${OTHER_SECRET_SPACE} with scope "team"`),
        })]),
      })]);
    }
  });

  test("doctor reports a missing network without initializing it", async () => {
    currentNode = makeFakeNode({ networkShowResult: null });

    await runSecretsCommand(["--json", "secrets", "doctor"]);

    expect(recorded.networkShowCalls).toEqual(["default"]);
    expect(recorded.networkInitCalls).toEqual([]);
    expect(recorded.getCalls).toEqual([]);
    expect(recorded.outputs).toEqual([
      {
        healthy: false,
        network: {
          name: "default",
          networkId: DEFAULT_NETWORK_ID,
          exists: false,
        },
        checks: [
          {
            name: "Encryption network",
            ok: false,
            detail: "default not found",
            hint: "tc secrets network init default",
          },
          {
            name: "Secret access",
            ok: "warn",
            detail: "skipped; pass a secret name to verify read access",
          },
        ],
      },
    ]);
  });

  test("ensures a decryption network and grants tinycloud.encryption/decrypt", async () => {
    currentProfile = { ...currentProfile, authMethod: "local", posture: "local-owner-key" };
    const descriptor = makeDescriptor("urn:tinycloud:encryption:did:key:z6MkPrincipal:shared");
    currentNode = makeFakeNode({ networkInitResult: descriptor });

    await runSecretsCommand([
      "secrets",
      "network",
      "grant",
      "did:key:z6MkRecipient",
      "shared",
    ]);

    expect(recorded.networkInitCalls).toEqual(["shared"]);
    expect(recorded.delegateCalls).toEqual([
      {
        recipientDid: "did:key:z6MkRecipient",
        permissions: [
          {
            service: "tinycloud.encryption",
            path: descriptor.networkId,
            actions: ["decrypt"],
          },
        ],
      },
    ]);
    expect(recorded.outputs).toEqual([
      {
        networkId: descriptor.networkId,
        recipientDid: "did:key:z6MkRecipient",
        cid: "bafy-delegation",
        prompted: false,
        path: descriptor.networkId,
        actions: ["decrypt"],
        scope: "whole-network",
      },
    ]);
  });

  describe("secrets network grant says what it grants", () => {
    async function grantStreams(overrides: Parameters<typeof makeFakeNode>[0]): Promise<string> {
      currentNode = makeFakeNode(overrides);
      let streams = "";
      const stderrSpy = spyOn(process.stderr, "write").mockImplementation((chunk: unknown) => {
        streams += String(chunk);
        return true;
      });
      try {
        currentProfile = { ...currentProfile, authMethod: "local", posture: "local-owner-key" };
        await runSecretsCommand(["secrets", "network", "grant", "did:key:z6MkRecipient", "shared"]);
      } finally {
        stderrSpy.mockRestore();
      }
      return streams;
    }

    test("names the recipient, the whole network and the signed end of the grant", async () => {
      const expiry = new Date("2026-12-21T14:30:00.000Z");
      const descriptor = makeDescriptor("urn:tinycloud:encryption:did:key:z6MkPrincipal:shared");
      const streams = await grantStreams({
        networkInitResult: descriptor,
        delegateResult: { delegation: { cid: "bafy-delegation", path: descriptor.networkId, actions: ["decrypt"], expiry }, prompted: false },
      });

      expect(streams).toContain(
        'did:key:z6MkRecipient can read every secret in the "shared" network, including secrets added later, until 2026-12-21 14:30 UTC.',
      );
      expect(recorded.outputs).toHaveLength(1);
      expect(recorded.outputs[0]).toMatchObject({ scope: "whole-network", networkId: descriptor.networkId });
    });

    test("says the grant lasts as long as it lasts when no end is reported", async () => {
      const streams = await grantStreams({ networkInitResult: makeDescriptor("urn:tinycloud:encryption:did:key:z6MkPrincipal:shared") });

      expect(streams).toContain(
        'did:key:z6MkRecipient can read every secret in the "shared" network, including secrets added later, for as long as this grant lasts.',
      );
    });

    test("prints nothing about access when the grant fails", async () => {
      const node = makeFakeNode({ networkInitResult: makeDescriptor("urn:tinycloud:encryption:did:key:z6MkPrincipal:shared") });
      currentNode = { ...node, delegateTo: async () => { throw new Error("grant refused"); } };
      let streams = "";
      const stderrSpy = spyOn(process.stderr, "write").mockImplementation((chunk: unknown) => {
        streams += String(chunk);
        return true;
      });
      try {
        await runSecretsCommand(["secrets", "network", "grant", "did:key:z6MkRecipient", "shared"]);
      } finally {
        stderrSpy.mockRestore();
      }

      expect(streams).not.toContain("can read every secret");
      expect(recorded.outputs).toEqual([]);
    });
  });

  test("requests list permission and retries when an owner session is expired", async () => {
    currentNode = makeFakeNode({
      listResult: [
        {
          ok: false,
          error: {
            code: "PERMISSION_DENIED",
            service: "secrets",
            message: "Session expired at 2026-06-02T17:30:53.120Z",
          },
        },
        { ok: true, data: ["ANTHROPIC_API_KEY"] },
      ],
    });

    await runSecretsCommand(["secrets", "list"]);

    expect(recorded.listCalls).toEqual([undefined, undefined]);
    expect(recorded.approvalReasons).toEqual(["See the names of your secrets."]);
    expect(recorded.approvalReasons[0]).not.toMatch(/tinycloud\.[a-z0-9_-]+:/i);
    expect(recorded.permissionRequests).toEqual([
      {
        profile: "default",
        requested: [
          {
            service: "tinycloud.kv",
            space: "secrets",
            path: "vault/secrets/",
            actions: ["tinycloud.kv/list"],
            skipPrefix: true,
          },
        ],
      },
    ]);
    expect(recorded.outputs).toEqual([
      { secrets: ["ANTHROPIC_API_KEY"], count: 1 },
    ]);
  });

  test("requests list permission and retries when the SDK throws a permission error", async () => {
    currentNode = makeFakeNode({
      listError: [
        Object.assign(
          new Error("grantRuntimePermissions requires wallet mode with a signer or privateKey."),
          { code: "PERMISSION_DENIED" },
        ),
      ],
    });

    await runSecretsCommand(["secrets", "list"]);

    expect(recorded.permissionRequests).toEqual([
      {
        profile: "default",
        requested: [
          {
            service: "tinycloud.kv",
            space: "secrets",
            path: "vault/secrets/",
            actions: ["tinycloud.kv/list"],
            skipPrefix: true,
          },
        ],
      },
    ]);
    expect(recorded.listCalls).toEqual([undefined, undefined]);
    expect(recorded.outputs).toEqual([
      { secrets: ["ANTHROPIC_API_KEY"], count: 1 },
    ]);
  });

  test("requests secret read and decrypt permissions before retrying get", async () => {
    currentNode = makeFakeNode({
      getResult: [
        {
          ok: false,
          error: {
            code: "PERMISSION_DENIED",
            service: "secrets",
            message: "Cannot autosign tinycloud.kv/get for ANTHROPIC_API_KEY",
          },
        },
        { ok: true, data: "stored-value" },
      ],
    });

    await runSecretsCommand(["secrets", "get", "ANTHROPIC_API_KEY"]);

    expect(recorded.getCalls).toEqual([
      { name: "ANTHROPIC_API_KEY", options: undefined },
      { name: "ANTHROPIC_API_KEY", options: undefined },
    ]);
    expect(recorded.approvalReasons).toEqual(["Read the secret ANTHROPIC_API_KEY."]);
    expect(recorded.approvalReasons[0]).not.toMatch(/tinycloud\.[a-z0-9_-]+:/i);
    expect(recorded.permissionRequests).toEqual([
      {
        profile: "default",
        requested: [
          {
            service: "tinycloud.kv",
            space: "secrets",
            path: "vault/secrets/ANTHROPIC_API_KEY",
            actions: ["tinycloud.kv/get"],
          },
          {
            service: "tinycloud.encryption",
            path: DEFAULT_NETWORK_ID,
            actions: ["tinycloud.encryption/decrypt"],
          },
        ],
      },
    ]);
    expect(recorded.outputs).toEqual([
      { name: "ANTHROPIC_API_KEY", value: "stored-value" },
    ]);
  });

  test("does not request owner permissions for delegate-session profiles", async () => {
    currentProfile = {
      ...currentProfile,
      posture: "delegate-session",
    };
    currentNode = makeFakeNode({
      listResult: {
        ok: false,
        error: {
          code: "PERMISSION_DENIED",
          service: "secrets",
          message: "Permission denied while listing secrets",
        },
      },
    });

    await runSecretsCommand(["secrets", "list"]);

    expect(recorded.permissionRequests).toEqual([]);
    expect(recorded.errors).toHaveLength(1);
    const error = recorded.errors[0] as CLIErrorLike;
    expect(error.code).toBe("PERMISSION_DENIED");
    expect(error.message).toBe("Permission denied while listing secrets");
  });

  test("surfaces permission errors after a retry without exposing secret values", async () => {
    currentNode = makeFakeNode({
      getResult: {
        ok: false,
        error: {
          code: "PERMISSION_DENIED",
          service: "secrets",
          message: "Permission denied while reading secret",
        },
      },
    });

    await runSecretsCommand(["secrets", "get", "ANTHROPIC_API_KEY"]);

    expect(recorded.errors).toHaveLength(1);
    const error = recorded.errors[0] as CLIErrorLike;
    expect(error.code).toBe("PERMISSION_DENIED");
    expect(error.message).toBe("Permission denied while reading secret");
    expect(recorded.outputs).toEqual([]);
    expect(recorded.getCalls).toHaveLength(2);
    expect(recorded.permissionRequests).toHaveLength(1);
  });

  test("writes `get -o` output owner-only, also over an existing world-readable file", async () => {
    const dir = await mkdtemp(join(tmpdir(), "tc-secrets-output-"));
    try {
      const created = join(dir, "created.txt");
      await runSecretsCommand(["secrets", "get", "ANTHROPIC_API_KEY", "-o", created]);
      const existing = join(dir, "existing.txt");
      await writeFile(existing, "old", { mode: 0o644 });
      await runSecretsCommand(["secrets", "get", "ANTHROPIC_API_KEY", "-o", existing]);

      expect(recorded.errors).toEqual([]);
      for (const path of [created, existing]) {
        expect((await stat(path)).mode & 0o777).toBe(0o600);
        expect(await Bun.file(path).text()).toBe("stored-value");
      }
    } finally {
      await rm(dir, { recursive: true, force: true });
    }
  });

  test("syncs secret output and its parent directory on either side of the atomic rename", async () => {
    const dir = await mkdtemp(join(tmpdir(), "tc-secrets-sync-"));
    const destination = join(dir, "key");
    const probe = await open(join(dir, "probe"), "wx");
    const originalSync = probe.sync;
    const stages: string[] = [];
    const sync = spyOn(Object.getPrototypeOf(probe), "sync").mockImplementation(async function (this: typeof probe) {
      const stage = (await this.stat()).isDirectory() ? "directory" : "file";
      stages.push(stage);
      expect(await readFile(destination, "utf8")).toBe(stage === "file" ? "old-value" : "stored-value");
      await originalSync.call(this);
    });
    try {
      await probe.close();
      await writeFile(destination, "old-value");
      await runSecretsCommand(["secrets", "get", "KEY", "-o", destination]);
      expect(recorded.errors).toEqual([]);
      expect(stages).toEqual(["file", "directory"]);
      expect(await readFile(destination, "utf8")).toBe("stored-value");
    } finally {
      sync.mockRestore();
      await probe.close().catch(() => undefined);
      await rm(dir, { recursive: true, force: true });
    }
  });

  test("keeps a successfully replaced secret when directory sync is unsupported", async () => {
    const dir = await mkdtemp(join(tmpdir(), "tc-secrets-dir-sync-"));
    const destination = join(dir, "key");
    const probe = await open(join(dir, "probe"), "wx");
    const originalSync = probe.sync;
    const sync = spyOn(Object.getPrototypeOf(probe), "sync").mockImplementation(async function (this: typeof probe) {
      if ((await this.stat()).isDirectory()) {
        throw Object.assign(new Error("directory sync unsupported"), { code: "ENOTSUP" });
      }
      await originalSync.call(this);
    });
    try {
      await probe.close();
      await runSecretsCommand(["secrets", "get", "KEY", "-o", destination]);
      expect(recorded.errors).toEqual([]);
      expect(await readFile(destination, "utf8")).toBe("stored-value");
    } finally {
      sync.mockRestore();
      await probe.close().catch(() => undefined);
      await rm(dir, { recursive: true, force: true });
    }
  });

  test("reports only the destination and cleans up temporary secret bytes when rename is refused", async () => {
    const dir = await mkdtemp(join(tmpdir(), "tc-secrets-rename-"));
    const destination = join(dir, "key");
    const probe = await open(join(dir, "probe"), "wx");
    const originalSync = probe.sync;
    const sync = spyOn(Object.getPrototypeOf(probe), "sync").mockImplementation(async function (this: typeof probe) {
      await originalSync.call(this);
      if ((await this.stat()).isFile()) {
        await mkdir(destination);
        await writeFile(join(destination, "owner-data"), "unchanged");
      }
    });
    try {
      await probe.close();
      await rm(join(dir, "probe"));
      await runSecretsCommand(["secrets", "get", "KEY", "-o", destination]);
      expect(recorded.errors).toHaveLength(1);
      const error = recorded.errors[0] as CLIErrorLike;
      expect(error.message).toContain(destination);
      expect(error.message).not.toContain(".tmp");
      expect(await readFile(join(destination, "owner-data"), "utf8")).toBe("unchanged");
      expect(await readdir(dir)).toEqual(["key"]);
      expect(recorded.outputs).toEqual([]);
    } finally {
      sync.mockRestore();
      await probe.close().catch(() => undefined);
      await rm(dir, { recursive: true, force: true });
    }
  });

  test("atomically replaces an output inode without exposing secret bytes to existing readers", async () => {
    const dir = await mkdtemp(join(tmpdir(), "tc-secrets-atomic-"));
    try {
      const destination = join(dir, "key");
      const oldReader = join(dir, "old-reader");
      await writeFile(destination, "old-public-value", { mode: 0o644 });
      await link(destination, oldReader);
      const original = await open(destination, "r");
      try {
        await runSecretsCommand(["secrets", "get", "ANTHROPIC_API_KEY", "-o", destination]);
        expect(recorded.errors).toEqual([]);
        expect(await original.readFile({ encoding: "utf8" })).toBe("old-public-value");
        expect(await readFile(oldReader, "utf8")).toBe("old-public-value");
        expect(await readFile(destination, "utf8")).toBe("stored-value");
        expect((await stat(destination)).mode & 0o777).toBe(0o600);
      } finally {
        await original.close();
      }
    } finally {
      await rm(dir, { recursive: true, force: true });
    }
  });

  test("rejects unsafe output before canonical read or delegated decrypt", async () => {
    const dir = await mkdtemp(join(tmpdir(), "tc-secrets-predecrypt-"));
    try {
      const destination = join(dir, "unsafe");
      await symlink(join(dir, "target"), destination);
      await runSecretsCommand(["secrets", "get", "KEY", "-o", destination]);
      expect(recorded.errors).toEqual([expect.objectContaining({ code: "INVALID_ARGUMENT" })]);
      expect(recorded.getCalls).toEqual([]);

      const source = join(dir, "delegation.json");
      await writeFile(source, JSON.stringify({
        delegation: {
          cid: "bafy-delegated-output", spaceId: "secrets", path: "vault/secrets/KEY",
          actions: ["tinycloud.kv/get"], delegateDID: "did:key:z6MkDelegate",
          ownerAddress: "0x0000000000000000000000000000000000000001", chainId: 1,
          expiry: "2099-01-01T00:00:00.000Z",
          delegationHeader: { Authorization: "Bearer delegated" },
        },
        permissions: [
          { service: "tinycloud.kv", space: "secrets", path: "vault/secrets/KEY", actions: ["tinycloud.kv/get"] },
          { service: "tinycloud.encryption", path: DEFAULT_NETWORK_ID, actions: ["tinycloud.encryption/decrypt"] },
        ],
      }));
      resetRecorded();
      await runSecretsCommand(["secrets", "get", "KEY", "--delegation", source, "-o", destination]);
      expect(recorded.errors).toEqual([expect.objectContaining({ code: "INVALID_ARGUMENT" })]);
      expect(recorded.delegatedKvGets).toEqual([]);
      expect(recorded.decryptEnvelopeCalls).toEqual([]);
    } finally {
      await rm(dir, { recursive: true, force: true });
    }
  });

  test("rejects directory and absent parent outputs without leaking temporary paths", async () => {
    const dir = await mkdtemp(join(tmpdir(), "tc-secrets-output-parent-"));
    try {
      for (const destination of [dir, join(dir, "missing", "secret")]) {
        resetRecorded();
        await runSecretsCommand(["secrets", "get", "KEY", "-o", destination]);
        expect(recorded.errors).toEqual([expect.objectContaining({ code: "INVALID_ARGUMENT" })]);
        expect((recorded.errors[0] as Error).message).toContain(destination);
        expect((recorded.errors[0] as Error).message).not.toContain(".tmp");
        expect(recorded.getCalls).toEqual([]);
      }
    } finally {
      await rm(dir, { recursive: true, force: true });
    }
  });

  test("refuses symlink and device outputs without changing their target", async () => {
    const dir = await mkdtemp(join(tmpdir(), "tc-secrets-unsafe-output-"));
    try {
      const target = join(dir, "target");
      const shortcut = join(dir, "shortcut");
      await writeFile(target, "public", { mode: 0o644 });
      await symlink(target, shortcut);
      for (const destination of [shortcut, "/dev/null", "/dev/stdout"]) {
        resetRecorded();
        await runSecretsCommand(["secrets", "get", "ANTHROPIC_API_KEY", "-o", destination]);
        expect(recorded.errors).toEqual([expect.objectContaining({ code: "INVALID_ARGUMENT" })]);
      }
      expect(await readFile(target, "utf8")).toBe("public");
      expect((await stat(target)).mode & 0o777).toBe(0o644);
      expect((await lstat(shortcut)).isSymbolicLink()).toBe(true);
    } finally {
      await rm(dir, { recursive: true, force: true });
    }
  });

  test("a missing or real stored signed expired OpenKey session fails headlessly before canonical invocation", async () => {
    interactive = false;
    const expired = await expiredSignedSession();
    expect(expired.signature).toMatch(/^0x[0-9a-f]+$/i);
    const home = await mkdtemp(join(tmpdir(), "tc-secrets-session-"));
    try {
      await withTinyCloudStateRoot(home, async () => {
        useStoredSession = true;
        for (const session of [null, expired]) {
          if (session) await writeSession("default", session);
          for (const args of [
            ["secrets", "list"],
            ["secrets", "put", "KEY", "value"],
            ["secrets", "delete", "KEY"],
            ["secrets", "get", "KEY", "--raw"],
          ]) {
            resetRecorded();
            await runSecretsCommand(args);
            expect(recorded.sessionRefreshes).toEqual([]);
            expect(recorded.getCalls).toEqual([]);
            expect(recorded.errors).toEqual([expect.objectContaining({
              code: "AUTH_REQUIRED",
              exitCode: 3,
              metadata: { hint: expect.stringContaining("auth login --method openkey --paste --manifest") },
            })]);
          }
        }
      });
    } finally {
      useStoredSession = false;
      await rm(home, { recursive: true, force: true });
    }
  });

  test("interactive canonical get refreshes an expired signed OpenKey session", async () => {
    currentSession = await expiredSignedSession();
    await runSecretsCommand(["secrets", "get", "KEY"]);
    expect(recorded.sessionRefreshes).toEqual([{ profile: "default", host: "https://tinycloud.test" }]);
    expect(recorded.getCalls).toHaveLength(1);
    expect(recorded.outputs).toEqual([{ name: "KEY", value: "stored-value" }]);
  });

  test("interactive canonical get refreshes an unverified owner session (no signed proof) (TC-1059)", async () => {
    currentSession = { expiresAt: "2099-01-01T00:00:00.000Z" };
    await runSecretsCommand(["secrets", "get", "KEY"]);
    expect(recorded.sessionRefreshes).toEqual([{ profile: "default", host: "https://tinycloud.test" }]);
    expect(recorded.getCalls).toHaveLength(1);
    expect(recorded.outputs).toEqual([{ name: "KEY", value: "stored-value" }]);
  });

  test("canonical node failures remain node failures, not expired-session authentication errors", async () => {
    interactive = false;
    canonicalResultOverride = {
      status: "error",
      operation: { operationId: "tinycloud.secrets.get", operationVersion: 1 },
      context: { profile: "default", host: "https://tinycloud.test", posture: "owner-openkey" },
      error: { code: "NODE_ERROR", message: "Unexpected node response", retryable: false },
    };
    await runSecretsCommand(["secrets", "get", "KEY"]);
    expect(recorded.errors).toEqual([expect.objectContaining({ code: "NODE_ERROR", exitCode: 1 })]);
  });

  test("secrets help shows how to ask the owner to add a secret and check for it", () => {
    const program = new Command();
    registerSecretsCommand(program);
    const secrets = program.commands.find(command => command.name() === "secrets")!;
    let output = "";
    secrets.configureOutput({ writeOut: text => { output += text; } });
    secrets.outputHelp();
    expect(output).toContain(`${CLI_NAME} secrets request API_KEY --owner "$OWNER"`);
    expect(output).toContain("OWNER is the owner's did:pkh:");
    expect(output).toContain(`${CLI_NAME} secrets wait API_KEY --timeout 0 --json`);
  });

  test("get and run stop on a legacy envelope even at a terminal with an owner profile", async () => {
    for (const posture of ["owner-openkey", "delegate-session"] as const) {
      currentProfile = { ...currentProfile, posture };
      for (const tty of [true, false]) {
        interactive = tty;
        for (const [args, command] of [
          [["get", "OLD_KEY", "--raw"], "secrets migrate OLD_KEY --dry-run"],
          [["get", "OLD_KEY", "--space", OTHER_SECRET_SPACE, "--raw"], `secrets migrate OLD_KEY --space "${OTHER_SECRET_SPACE}" --dry-run`],
          [["run", "OLD_KEY", "--scope", "team", "--space", OTHER_SECRET_SPACE, "--", "true"], `secrets migrate OLD_KEY --scope "team" --space "${OTHER_SECRET_SPACE}"`],
        ] as const) {
          resetRecorded();
          canonicalResultOverride = {
            status: "error",
            operation: { operationId: "tinycloud.secrets.get", operationVersion: 1 },
            context: { profile: "default", host: "https://tinycloud.test", posture },
            error: {
              code: "SECRET_LEGACY_ENVELOPE",
              message: "OLD_KEY is stored in the older format.",
              retryable: false,
              details: { names: ["OLD_KEY"], scope: "team", decrypt: `urn:tinycloud:encryption:${SECRETS_OWNER}:default` },
            },
          };
          await runSecretsCommand(["secrets", ...args]);
          expect(recorded.permissionRequests).toEqual([]);
          expect(recorded.outputs).toEqual([]);
          expect(recorded.errors).toEqual([expect.objectContaining({
            code: "SECRET_LEGACY_ENVELOPE",
            exitCode: 5,
            message: expect.stringContaining(`\`${CLI_NAME} ${command}\``),
          })]);
          if (command.endsWith("--dry-run")) {
            expect((recorded.errors[0] as CLIErrorLike).message).toContain("only if it selects the intended entry alone");
          }
        }
      }
    }
  });

  test("interactive consent for a named read also points to the add command", async () => {
    currentProfile = { ...currentProfile, name: "my agent", ownerDid: SECRETS_OWNER };
    currentNode = makeFakeNode({
      getResult: [
        { ok: false, error: { code: "PERMISSION_DENIED", message: "Missing read permission" } },
        { ok: true, data: SECRET_VALUE_CANARY },
      ],
    });
    let stderr = "";
    const write = spyOn(process.stderr, "write").mockImplementation((chunk: unknown) => {
      stderr += String(chunk);
      return true;
    });
    try {
      await runSecretsCommand(["secrets", "get", "API_KEY", "--scope", "team"]);
    } finally {
      write.mockRestore();
    }

    expect(recorded.permissionRequests).toHaveLength(1);
    expect(stderr).toContain(`${CLI_NAME} --profile 'my agent' secrets request API_KEY --scope "team" --owner '${SECRETS_OWNER}'`);
  });

  test("a non-interactive OpenKey profile without the grant fails fast instead of opening a browser approval", async () => {
    interactive = false;
    const denied = { ok: false as const, error: { code: "PERMISSION_DENIED", service: "secrets", message: "Cannot autosign tinycloud.kv/get for OTHER_KEY" } };
    currentNode = makeFakeNode({ getResult: denied, listResult: denied, putResult: denied, deleteResult: denied });

    for (const [args, expectedHintParts] of [
      [["secrets", "get", "OTHER_KEY", "--raw"], [`${CLI_NAME} secrets request OTHER_KEY`, "auth request --grant --cap tinycloud.kv:secrets:vault/secrets/OTHER_KEY:get", ":default/secrets/other_key:decrypt"]],
      [["secrets", "list"], ["auth request --grant --cap tinycloud.kv:secrets:vault/secrets/:list"]],
      [["secrets", "put", "OTHER_KEY", "value"], ["auth request --grant --cap tinycloud.kv:secrets:vault/secrets/OTHER_KEY:put,get --cap tinycloud.encryption:encryption:", ":default/secrets/other_key:key.create,decrypt"]],
      [["secrets", "delete", "OTHER_KEY"], ["auth request --grant --cap tinycloud.kv:secrets:vault/secrets/OTHER_KEY:del"]],
    ] as const) {
      resetRecorded();
      await runSecretsCommand([...args]);
      expect(recorded.permissionRequests).toEqual([]);
      expect(recorded.sessionRefreshes).toEqual([]);
      expect(recorded.errors).toEqual([expect.objectContaining({
        code: "PERMISSION_DENIED",
        exitCode: 5,
      })]);
      const hint = (recorded.errors[0] as CLIErrorLike).metadata?.hint ?? "";
      for (const expectedPart of expectedHintParts) {
        expect(hint).toContain(expectedPart);
      }
      expect(hint).not.toContain("auth login --method openkey");
    }
  });
  test("names decrypt only when it is the sole missing headless read capability", async () => {
    interactive = false;
    const denied = { ok: false as const, error: { code: "PERMISSION_DENIED", service: "secrets", message: "Cannot autosign tinycloud.kv/get for KEY" } };
    currentNode = makeFakeNode({ getResult: denied, listResult: denied });

    await runSecretsCommand(["secrets", "get", "KEY", "--scope", "team", "--raw"]);
    const getError = recorded.errors[0] as CLIErrorLike;
    const hint = getError.metadata?.hint;
    expect(getError).toMatchObject({
      code: "PERMISSION_DENIED",
      exitCode: 5,
    });
    expect(hint).toContain(`${CLI_NAME} secrets request KEY --scope "team" --owner "$OWNER"\nSet OWNER to the owner's did:pkh:…`);
    expect(hint).toContain("vault/secrets/scoped/team/KEY:get");
    expect(hint).toContain(":default/secrets/scoped/team/key:decrypt");
    expect(hint).not.toContain("--secrets-only");
    expect(hint).not.toContain("auth login --method openkey");
    expect(getError.message).toContain("read or decrypt grant");
    expect(getError.message).toContain('secret "KEY"');
    expect(getError.message).not.toContain("holds no grant");
    expect(getError.message).not.toContain("lacks the scoped decrypt authority");

    resetRecorded();
    canonicalResultOverride = {
      status: "authority_required",
      context: { posture: "owner-openkey" },
      missing: [{ actions: ["tinycloud.kv/get"] }],
    };
    await runSecretsCommand(["secrets", "get", "KEY", "--raw"]);
    expect((recorded.errors[0] as CLIErrorLike).message).toContain("read or decrypt grant");
    expect((recorded.errors[0] as CLIErrorLike).message).not.toContain("lacks the scoped decrypt authority");

    resetRecorded();
    canonicalResultOverride = {
      status: "authority_required",
      context: { posture: "owner-openkey" },
      missing: [{ service: "tinycloud.encryption", actions: ["tinycloud.encryption/decrypt"] }],
    };
    await runSecretsCommand(["secrets", "get", "KEY", "--raw"]);
    expect((recorded.errors[0] as CLIErrorLike).message).toContain("lacks the scoped decrypt authority (tinycloud.encryption/decrypt)");
    expect((recorded.errors[0] as CLIErrorLike).message).not.toContain("read or decrypt grant");

    resetRecorded();
    await runSecretsCommand(["secrets", "list"]);
    expect((recorded.errors[0] as CLIErrorLike).message).toContain("holds no grant");
  });

  test("requests scoped put permission at secrets/scoped/<scope>/<name>", async () => {
    currentNode = makeFakeNode({
      putResult: [
        {
          ok: false,
          error: {
            code: "PERMISSION_DENIED",
            service: "secrets",
            message: "Cannot autosign tinycloud.kv/put for ANTHROPIC_API_KEY",
          },
        },
        { ok: true, data: undefined },
      ],
    });

    await runSecretsCommand([
      "secrets",
      "put",
      "ANTHROPIC_API_KEY",
      "super-secret",
      "--scope",
      "Food Tracker",
    ]);

    expect(recorded.permissionRequests).toEqual([
      {
        profile: "default",
        requested: [
          {
            service: "tinycloud.kv",
            space: "secrets",
            path: "vault/secrets/scoped/food-tracker/ANTHROPIC_API_KEY",
            actions: ["tinycloud.kv/put", "tinycloud.kv/get"],
            skipPrefix: true,
          },
          {
            service: "tinycloud.encryption",
            path: "urn:tinycloud:encryption:did:key:z6MkPrincipal:default/secrets/scoped/food-tracker/anthropic_api_key",
            actions: ["tinycloud.encryption/key.create", "tinycloud.encryption/decrypt"],
            skipPrefix: true,
          },
        ],
      },
    ]);
  });

  test("--space routes operations and permission requests to the requested space", async () => {
    const targetSpace = "tinycloud:pkh:eip155:1:0x0000000000000000000000000000000000000001:custom-vault";
    currentNode = makeFakeNode({
      listError: [
        Object.assign(
          new Error("grantRuntimePermissions requires wallet mode with a signer or privateKey."),
          { code: "PERMISSION_DENIED" },
        ),
      ],
    });

    await runSecretsCommand(["secrets", "list", "--space", "custom-vault"]);

    expect(recorded.permissionRequests).toEqual([
      {
        profile: "default",
        requested: [
          {
            service: "tinycloud.kv",
            space: targetSpace,
            path: "vault/secrets/",
            actions: ["tinycloud.kv/list"],
            skipPrefix: true,
          },
        ],
      },
    ]);
  });

  test("--space is no longer aliased to --scope", async () => {
    await runSecretsCommand(["secrets", "list", "--space", "custom-vault"]);

    // --space must not silently feed into --scope.
    expect(recorded.listCalls).toEqual([undefined]);
    expect(recorded.outputs).toEqual([
      {
        secrets: ["ANTHROPIC_API_KEY"],
        count: 1,
        space: "tinycloud:pkh:eip155:1:0x0000000000000000000000000000000000000001:custom-vault",
      },
    ]);
  });

  test(
    "tc secrets get pins the permission grant to the 'secrets' space even when the profile defaults to 'default'",
    async () => {
      // Profile defaults to spaceName "default", but the secret-manager web
      // app stores secrets in the literal "secrets" space. The CLI must
      // override the profile's default space when requesting permissions so
      // CLI-issued grants line up with web-app-written secrets at
      // vault/secrets/ASSEMBLYAI_API_KEY in space "secrets".
      currentProfile = { ...currentProfile, spaceName: "default" };
      currentNode = makeFakeNode({
        getResult: [
          {
            ok: false,
            error: {
              code: "PERMISSION_DENIED",
              service: "secrets",
              message: "Cannot autosign tinycloud.kv/get for ASSEMBLYAI_API_KEY",
            },
          },
          { ok: true, data: "secret-value-from-web-app" },
        ],
      });

      await runSecretsCommand(["secrets", "get", "ASSEMBLYAI_API_KEY"]);

      expect(recorded.permissionRequests).toEqual([
        {
          profile: "default",
          requested: [
            {
              service: "tinycloud.kv",
              space: "secrets",
              path: "vault/secrets/ASSEMBLYAI_API_KEY",
              actions: ["tinycloud.kv/get"],
            },
            {
              service: "tinycloud.encryption",
              path: DEFAULT_NETWORK_ID,
              actions: ["tinycloud.encryption/decrypt"],
            },
          ],
        },
      ]);
      expect(recorded.outputs).toEqual([
        { name: "ASSEMBLYAI_API_KEY", value: "secret-value-from-web-app" },
      ]);
    },
  );

  describe("network init and --delegation source refusals", () => {
    const REFUSED_SECRET_PLAINTEXT = "tc-1901-refused-secret-plaintext";
    const DELEGATED_PATH = "vault/secrets/ANTHROPIC_API_KEY";

    function delegationFixture(options: {
      cid: string;
      path?: string;
      host?: string;
      permissions?: Array<{ service: string; space?: string; path: string; actions: string[] }>;
    }) {
      const path = options.path ?? DELEGATED_PATH;
      return {
        delegation: {
          cid: options.cid,
          spaceId: "secrets",
          path,
          actions: ["tinycloud.kv/get"],
          delegateDID: "did:key:z6MkDelegate",
          ownerAddress: "0xOwner",
          chainId: 1,
          expiry: "2099-01-01T00:00:00.000Z",
          delegationHeader: { Authorization: "Bearer delegated" },
          ...(options.host === undefined ? {} : { host: options.host }),
        },
        permissions: options.permissions ?? [
          { service: "tinycloud.kv", space: "secrets", path, actions: ["tinycloud.kv/get"] },
          { service: "tinycloud.encryption", path: DEFAULT_NETWORK_ID, actions: ["tinycloud.encryption/decrypt"] },
        ],
      };
    }

    /** A node whose stored secret decrypts to the sentinel, so any read-and-print leaks it. */
    function nodeStoringSentinel(): FakeNode {
      return makeFakeNode({
        delegatedKvResult: {
          ok: true,
          data: { data: JSON.stringify({ networkId: DEFAULT_NETWORK_ID, ciphertext: REFUSED_SECRET_PLAINTEXT }) },
        },
        decryptResult: {
          ok: true,
          data: new TextEncoder().encode(JSON.stringify({ value: REFUSED_SECRET_PLAINTEXT })),
        },
      });
    }

    /** Runs `secrets get --delegation <source>` capturing stdout and stderr writes. */
    async function getDelegated(source: string, name = "ANTHROPIC_API_KEY"): Promise<{ streams: string }> {
      let streams = "";
      const stdoutSpy = spyOn(process.stdout, "write").mockImplementation((chunk: unknown) => {
        streams += String(chunk);
        return true;
      });
      const stderrSpy = spyOn(process.stderr, "write").mockImplementation((chunk: unknown) => {
        streams += String(chunk);
        return true;
      });
      try {
        await runSecretsCommand(["secrets", "get", name, "--delegation", source]);
      } finally {
        stdoutSpy.mockRestore();
        stderrSpy.mockRestore();
      }
      return { streams };
    }

    /** Every channel a refused read could leak through: outputs, streams, error message, stack and JSON. */
    function expectSentinelAbsent(streams: string): void {
      const errors = recorded.errors.filter((error): error is Error => error instanceof Error);
      const channels = [
        JSON.stringify(recorded.outputs),
        streams,
        ...errors.map((error) => error.message),
        ...errors.map((error) => error.stack ?? ""),
        ...errors.map((error) => JSON.stringify(error, Object.getOwnPropertyNames(error))),
      ];
      for (const channel of channels) expect(channel).not.toContain(REFUSED_SECRET_PLAINTEXT);
    }

    function firstErrorMessage(): string {
      const error = recorded.errors[0];
      if (!(error instanceof MockCLIError)) throw new Error("expected a CLIError to be recorded");
      return error.message;
    }

    function authenticatedHost(): unknown {
      const call = recorded.ensureAuthenticated[0];
      if (typeof call !== "object" || call === null || !("ctx" in call)) throw new Error("expected ensureAuthenticated to be called");
      const ctx = call.ctx;
      if (typeof ctx !== "object" || ctx === null || !("host" in ctx)) throw new Error("expected a host on the auth context");
      return ctx.host;
    }

    async function withDelegationFile<T>(
      artifact: unknown,
      action: (source: string) => Promise<T>,
    ): Promise<T> {
      assertTestHome();
      const dir = await mkdtemp(join(TEST_ROOT, "source-"));
      const source = join(dir, "delegation.json");
      await writeFile(source, typeof artifact === "string" ? artifact : JSON.stringify(artifact), "utf8");
      try {
        return await action(source);
      } finally {
        await rm(dir, { recursive: true, force: true });
      }
    }

    test("secrets network init ensures the default network and reports it active", async () => {
      currentNode = makeFakeNode();

      await runSecretsCommand(["secrets", "network", "init"]);

      expect(recorded.networkInitCalls).toEqual(["default"]);
      expect(recorded.outputs).toHaveLength(1);
      expect(recorded.outputs[0]).toMatchObject({ networkId: DEFAULT_NETWORK_ID, state: "active" });
    });

    test("--delegation authenticates against the delegation's host", async () => {
      const delegationHost = "https://delegation-host.test";
      currentNode = makeFakeNode();

      await withDelegationFile(
        delegationFixture({ cid: "bafy-host-delegation", host: delegationHost }),
        (source) => getDelegated(source),
      );

      expect(recorded.ensureAuthenticated).toHaveLength(1);
      expect(authenticatedHost()).toBe(delegationHost);
      expect(recorded.outputs).toEqual([{ name: "ANTHROPIC_API_KEY", value: "delegated-value" }]);
    });

    test("--delegation <profile-name> reads the imported profile's additional-delegations.json", async () => {
      assertTestHome();
      const profileDir = join(TEST_ROOT, ".tinycloud", "profiles", "owner-profile");
      await mkdir(profileDir, { recursive: true });
      await writeFile(
        join(profileDir, "additional-delegations.json"),
        JSON.stringify([delegationFixture({ cid: "bafy-imported-delegation", host: "https://delegation-owner.test" })]),
        "utf8",
      );
      currentNode = makeFakeNode();

      try {
        await runSecretsCommand(["secrets", "get", "ANTHROPIC_API_KEY", "--delegation", "owner-profile"]);
      } finally {
        await rm(join(TEST_ROOT, ".tinycloud"), { recursive: true, force: true });
      }

      expect(recorded.errors).toEqual([]);
      expect(authenticatedHost()).toBe("https://delegation-owner.test");
      expect(recorded.delegatedKvGets).toEqual([{ path: DELEGATED_PATH, options: { raw: true, prefix: "" } }]);
      expect(recorded.decryptEnvelopeCalls).toEqual([
        { envelope: { networkId: DEFAULT_NETWORK_ID }, options: { proofs: ["bafy-imported-delegation"] } },
      ]);
      expect(recorded.outputs).toEqual([{ name: "ANTHROPIC_API_KEY", value: "delegated-value" }]);
    });

    test("a missing delegated secret is NOT_FOUND and never decrypts", async () => {
      currentNode = makeFakeNode({
        delegatedKvResult: { ok: false, error: { code: "KV_NOT_FOUND", message: "missing", keyAbsent: true } },
      });

      const { streams } = await withDelegationFile(
        delegationFixture({ cid: "bafy-missing-secret" }),
        (source) => getDelegated(source),
      );

      expect(recorded.errors).toHaveLength(1);
      expect(recorded.errors[0]).toMatchObject({ code: "NOT_FOUND", exitCode: 4 });
      expect(firstErrorMessage()).toBe('Secret "ANTHROPIC_API_KEY" not found');
      expect(recorded.outputs).toEqual([]);
      expect(recorded.delegatedKvGets).toEqual([{ path: DELEGATED_PATH, options: { raw: true, prefix: "" } }]);
      expect(recorded.decryptEnvelopeCalls).toEqual([]);
      expect(streams).toBe("");
    });

    test("an unhosted delegated secret does not offer missing-secret recovery", async () => {
      currentNode = makeFakeNode({
        delegatedKvResult: { ok: false, error: { code: "KV_NOT_FOUND", message: "Space not found", meta: { status: 404 } } },
      });

      const { streams } = await withDelegationFile(
        delegationFixture({ cid: "bafy-unhosted-space" }),
        (source) => getDelegated(source),
      );

      expect(recorded.errors).toEqual([expect.objectContaining({ code: "KV_NOT_FOUND", exitCode: 1 })]);
      expect(firstErrorMessage()).toBe("Space not found");
      expect(recorded.decryptEnvelopeCalls).toEqual([]);
      expect(streams).toBe("");
    });

    test("a delegation for a different secret path is PERMISSION_DENIED and reads nothing", async () => {
      currentNode = nodeStoringSentinel();

      const { streams } = await withDelegationFile(
        delegationFixture({ cid: "bafy-wrong-path", path: "vault/secrets/OTHER_SECRET" }),
        (source) => getDelegated(source),
      );

      expect(recorded.errors).toHaveLength(1);
      expect(recorded.errors[0]).toMatchObject({ code: "PERMISSION_DENIED", exitCode: 5 });
      expect(firstErrorMessage()).toContain(DELEGATED_PATH);
      expect(recorded.outputs).toEqual([]);
      expect(recorded.delegatedKvGets).toEqual([]);
      expect(recorded.decryptEnvelopeCalls).toEqual([]);
      expectSentinelAbsent(streams);
    });

    test("a delegation for a different space is PERMISSION_DENIED and reads nothing", async () => {
      currentNode = nodeStoringSentinel();

      const { streams } = await withDelegationFile(
        delegationFixture({
          cid: "bafy-wrong-space",
          permissions: [
            { service: "tinycloud.kv", space: "other-space", path: DELEGATED_PATH, actions: ["tinycloud.kv/get"] },
            { service: "tinycloud.encryption", path: DEFAULT_NETWORK_ID, actions: ["tinycloud.encryption/decrypt"] },
          ],
        }),
        (source) => getDelegated(source),
      );

      expect(recorded.errors).toHaveLength(1);
      expect(recorded.errors[0]).toMatchObject({ code: "PERMISSION_DENIED", exitCode: 5 });
      expect(firstErrorMessage()).toContain("does not target secrets space");
      expect(recorded.outputs).toEqual([]);
      expect(recorded.delegatedKvGets).toEqual([]);
      expect(recorded.decryptEnvelopeCalls).toEqual([]);
      expectSentinelAbsent(streams);
    });

    test("a delegation without decrypt on the secret's network is PERMISSION_DENIED and never decrypts", async () => {
      currentNode = nodeStoringSentinel();

      const { streams } = await withDelegationFile(
        delegationFixture({
          cid: "bafy-no-decrypt",
          permissions: [
            { service: "tinycloud.kv", space: "secrets", path: DELEGATED_PATH, actions: ["tinycloud.kv/get"] },
            {
              service: "tinycloud.encryption",
              path: "urn:tinycloud:encryption:did:pkh:eip155:1:0xowner:alternate",
              actions: ["tinycloud.encryption/decrypt"],
            },
          ],
        }),
        (source) => getDelegated(source),
      );

      expect(recorded.errors).toHaveLength(1);
      expect(recorded.errors[0]).toMatchObject({ code: "PERMISSION_DENIED", exitCode: 5 });
      expect(firstErrorMessage()).toContain("tinycloud.encryption/decrypt");
      expect(recorded.outputs).toEqual([]);
      expect(recorded.decryptEnvelopeCalls).toEqual([]);
      expectSentinelAbsent(streams);
    });

    test("a malformed --delegation file is INVALID_DELEGATION_SOURCE", async () => {
      currentNode = makeFakeNode();

      await withDelegationFile("{ not valid json }\n", (source) => getDelegated(source));

      expect(recorded.errors).toHaveLength(1);
      expect(recorded.errors[0]).toMatchObject({ code: "INVALID_DELEGATION_SOURCE", exitCode: 2 });
      expect(firstErrorMessage()).toContain("must be valid JSON");
      expect(recorded.outputs).toEqual([]);
      expect(recorded.delegatedKvGets).toEqual([]);
    });
  });
});
