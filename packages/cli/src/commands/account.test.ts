import { beforeEach, describe, expect, mock, test } from "bun:test";
import { Command } from "commander";
import * as fsPromises from "node:fs/promises";

const recorded = {
  outputs: [] as unknown[],
  errors: [] as unknown[],
  opened: [] as string[],
  registered: [] as unknown[],
  revoked: [] as unknown[],
  registeredSpaces: [] as unknown[],
  removedSpaces: [] as string[],
};

function resetState(): void {
  recorded.outputs = [];
  recorded.errors = [];
  recorded.opened = [];
  recorded.registered = [];
  recorded.revoked = [];
  recorded.registeredSpaces = [];
  recorded.removedSpaces = [];
  hasAccountAccess = true;
  accountCalls = 0;
  profileAuthMethod = "openkey";
  jsonMode = true;
}

let hasAccountAccess = true;
let accountCalls = 0;
let profileAuthMethod = "openkey";
let jsonMode = true;

const node = {
  hasRuntimePermissions: () => hasAccountAccess,
  account: {
    status: async () => ({
      ok: true,
      data: {
        did: "did:pkh:eip155:1:0xabc",
        host: "https://node.tinycloud.xyz",
        primarySpaceId: "tinycloud:pkh:eip155:1:0xabc:default",
        accountSpaceId: "tinycloud:pkh:eip155:1:0xabc:account",
        applications: 1,
        spaces: 1,
        grantedDelegations: 1,
        receivedDelegations: 1,
      },
    }),
    applications: {
      list: async (options?: { preferIndex?: boolean }) => ({
        ok: true,
        data: options?.preferIndex
          ? [
              {
                appId: "com.indexed.app",
                name: "Indexed",
                manifests: [{ app_id: "com.indexed.app", name: "Indexed" }],
                updatedAt: "2026-06-20T00:00:00.000Z",
              },
            ]
          : [
              {
                appId: "com.listen.app",
                name: "Listen",
                manifests: [{ app_id: "com.listen.app", name: "Listen" }],
                updatedAt: "2026-06-20T00:00:00.000Z",
              },
            ],
      }),
      get: async (appId: string) => ({
        ok: true,
        data: {
          appId,
          name: "Listen",
          manifests: [{ app_id: appId, name: "Listen" }],
        },
      }),
      register: async (manifest: unknown) => {
        recorded.registered.push(manifest);
        return {
          ok: true,
          data: {
            appId: "com.notes.app",
            name: "Notes",
            manifests: [manifest],
          },
        };
      },
      remove: async () => ({ ok: true, data: undefined }),
    },
    spaces: {
      list: async (options?: { preferIndex?: boolean }) => ({
        ok: true,
        data: options?.preferIndex
          ? [
              {
                spaceId: "tinycloud:pkh:eip155:1:0xabc:indexed",
                name: "indexed",
                ownerDid: "did:pkh:eip155:1:0xabc",
                type: "owned",
                permissions: ["*"],
                status: "active",
                updatedAt: "2026-06-20T00:00:00.000Z",
              },
            ]
          : [
              {
                spaceId: "tinycloud:pkh:eip155:1:0xabc:applications",
                name: "applications",
                ownerDid: "did:pkh:eip155:1:0xabc",
                type: "owned",
                permissions: ["*"],
                status: "active",
                updatedAt: "2026-06-20T00:00:00.000Z",
              },
            ],
      }),
      get: async (spaceId: string) => ({
        ok: true,
        data: {
          spaceId,
          name: "applications",
          ownerDid: "did:pkh:eip155:1:0xabc",
          type: "owned",
          permissions: ["*"],
          status: "active",
        },
      }),
      register: async (space: unknown) => {
        recorded.registeredSpaces.push(space);
        return { ok: true, data: space };
      },
      syncAccessible: async () => ({
        ok: true,
        data: [
          {
            spaceId: "tinycloud:pkh:eip155:1:0xabc:default",
            name: "default",
            ownerDid: "did:pkh:eip155:1:0xabc",
            type: "owned",
            permissions: ["*"],
            status: "active",
          },
        ],
      }),
      remove: async (spaceId: string) => {
        recorded.removedSpaces.push(spaceId);
        return { ok: true, data: undefined };
      },
    },
    delegations: {
      list: async (options: { preferIndex?: boolean } = {}) => ({
        ok: true,
        data: options.preferIndex
          ? [
              {
                cid: "bafy-indexed",
                direction: "received",
                spaceId: "tinycloud:pkh:eip155:1:0xabc:applications",
                spaceName: "applications",
                counterpartyDid: "did:key:zgrantor",
                delegateDid: "did:pkh:eip155:1:0xabc",
                delegatorDid: "did:key:zgrantor",
                path: "shared/",
                actions: ["tinycloud.kv/list"],
                expiry: new Date("2026-08-20T00:00:00.000Z"),
                status: "active",
                options,
              },
            ]
          : [
              {
                cid: "bafy-granted",
                direction: "granted",
                spaceId: "tinycloud:pkh:eip155:1:0xabc:applications",
                spaceName: "applications",
                counterpartyDid: "did:key:zdelegate",
                delegateDid: "did:key:zdelegate",
                delegatorDid: "did:pkh:eip155:1:0xabc",
                path: "applications/com.listen.app/",
                actions: ["tinycloud.kv/get"],
                expiry: new Date("2026-07-20T00:00:00.000Z"),
                status: "active",
                options,
              },
            ],
      }),
      revoke: async (input: unknown) => {
        recorded.revoked.push(input);
        return { ok: true, data: undefined };
      },
    },
    index: {
      ensure: async () => ({
        ok: true,
        data: {
          database: "account",
        },
      }),
      rebuild: async () => ({
        ok: true,
        data: {
          database: "account",
          applications: 1,
          spaces: 1,
          delegations: 1,
          syncedAt: "2026-06-20T00:00:00.000Z",
        },
      }),
      applications: {
        list: async () => ({
          ok: true,
          data: [
            {
              appId: "com.indexed.app",
              name: "Indexed",
              manifests: [{ app_id: "com.indexed.app", name: "Indexed" }],
              updatedAt: "2026-06-20T00:00:00.000Z",
            },
          ],
        }),
      },
      spaces: {
        list: async () => ({
          ok: true,
          data: [
            {
              spaceId: "tinycloud:pkh:eip155:1:0xabc:indexed",
              name: "indexed",
              ownerDid: "did:pkh:eip155:1:0xabc",
              type: "owned",
              permissions: ["*"],
              status: "active",
              updatedAt: "2026-06-20T00:00:00.000Z",
            },
          ],
        }),
      },
      delegations: {
        list: async (options: unknown) => ({
          ok: true,
          data: [
            {
              cid: "bafy-indexed",
              direction: "received",
              spaceId: "tinycloud:pkh:eip155:1:0xabc:applications",
              spaceName: "applications",
              counterpartyDid: "did:key:zgrantor",
              delegateDid: "did:pkh:eip155:1:0xabc",
              delegatorDid: "did:key:zgrantor",
              path: "shared/",
              actions: ["tinycloud.kv/list"],
              expiry: new Date("2026-08-20T00:00:00.000Z"),
              status: "active",
              options,
            },
          ],
        }),
      },
      query: async (_sql: string, _params?: unknown[]) => ({
        ok: true,
        data: {
          columns: ["n"],
          rows: [[1]],
          rowCount: 1,
        },
      }),
      status: async () => ({
        ok: true,
        data: {
          database: "account",
          sources: [
            { source: "applications", syncedAt: "2026-06-20T00:00:00.000Z", count: 1 },
            { source: "spaces", syncedAt: "2026-06-20T00:00:00.000Z", count: 1 },
          ],
        },
      }),
    },
  },
};

mock.module("../config/profiles.js", () => ({
  ProfileManager: {
    resolveContext: async () => ({ profile: "cli-test", host: "https://node.tinycloud.xyz" }),
    getProfile: async () => ({ authMethod: profileAuthMethod }),
  },
}));

// Space resolution reads the profile store; the gate only needs it to be a pass-through.
mock.module("../lib/permissions.js", () => ({
  resolvePermissionSpaces: async (entries: unknown[]) => entries,
}));

mock.module("../lib/sdk.js", () => ({
  ensureAuthenticated: async () => node,
}));

mock.module("../output/formatter.js", () => ({
  outputJson: (payload: unknown) => {
    recorded.outputs.push(payload);
  },
  output: (payload: unknown) => {
    recorded.outputs.push(payload);
  },
  outputError: (code: string, message: string) => {
    recorded.errors.push({ code, message });
  },
  isInteractive: () => false,
  withSpinner: async (_label: string, fn: () => unknown) => await fn(),
  shouldOutputJson: () => jsonMode,
  formatTable: (headers: string[], rows: string[][]) =>
    [headers.join(" | "), ...rows.map((row) => row.join(" | "))].join("\n"),
  formatField: () => "",
  formatBytes: () => "",
  formatTimeAgo: () => "",
  formatCheck: () => "",
  formatSection: () => "",
}));

mock.module("../output/theme.js", () => ({
  theme: {
    accent: (value: string) => value,
    brand: (value: string) => value,
    command: (value: string) => value,
    dim: (value: string) => value,
    error: (value: string) => value,
    heading: (value: string) => value,
    hint: (value: string) => value,
    label: (value: string) => value,
    muted: (value: string) => value,
    success: (value: string) => value,
    value: (value: string) => value,
    warn: (value: string) => value,
  },
}));

mock.module("../output/errors.js", () => ({
  CLIError: class CLIError extends Error {
    constructor(
      public code: string,
      message: string,
      public exitCode: number,
    ) {
      super(message);
    }
  },
  cliErrorFromService: (error: { code: string; message: string; meta?: Record<string, unknown> }) =>
    Object.assign(new Error(error.message), { code: error.code, exitCode: 1, metadata: error.meta }),
  handleError: (error: unknown) => {
    recorded.errors.push(error);
  },
  wrapError: (error: unknown) => error,
  setActiveProfileName: () => {},
}));

mock.module("node:fs/promises", () => ({
  // Modules this command loads (the profile store and its lock) import other
  // fs functions; keep them real so the mock only replaces what is asserted.
  ...fsPromises,
  readFile: async () => JSON.stringify({ app_id: "com.notes.app", name: "Notes", defaults: false }),
}));

mock.module("open", () => ({
  default: async (url: string) => {
    recorded.opened.push(url);
  },
}));

// Count every account service call, however deeply nested, so a gated command
// can be shown to have made none.
function countCalls<T extends object>(target: T): T {
  return new Proxy(target, {
    get(obj, key, receiver) {
      const value = Reflect.get(obj, key, receiver);
      if (typeof value === "function") {
        return (...args: unknown[]) => {
          accountCalls += 1;
          return value.apply(obj, args);
        };
      }
      return value !== null && typeof value === "object" ? countCalls(value) : value;
    },
  });
}
node.account = countCalls(node.account);

const { registerAccountCommand } = await import("./account.js");

async function runAccount(args: string[]): Promise<void> {
  const program = new Command();
  registerAccountCommand(program);
  await program.parseAsync(["node", "tc", "account", ...args], { from: "node" });
}

async function runAccountText(args: string[]): Promise<string> {
  jsonMode = false;
  const chunks: string[] = [];
  const originalWrite = process.stdout.write;
  process.stdout.write = ((chunk: unknown) => {
    chunks.push(String(chunk));
    return true;
  }) as typeof originalWrite;
  try {
    await runAccount(args);
  } finally {
    process.stdout.write = originalWrite;
    jsonMode = true;
  }
  return chunks.join("");
}

describe("tc account", () => {
  beforeEach(resetState);

  test("prints account status", async () => {
    await runAccount(["status"]);

    expect(recorded.errors).toEqual([]);
    expect(recorded.outputs[0]).toMatchObject({
      did: "did:pkh:eip155:1:0xabc",
      applications: 1,
      spaces: 1,
      grantedDelegations: 1,
      receivedDelegations: 1,
    });
  });

  test("lists account applications", async () => {
    await runAccount(["apps", "list"]);

    expect(recorded.errors).toEqual([]);
    expect(recorded.outputs[0]).toMatchObject({
      count: 1,
      applications: [{ appId: "com.indexed.app", name: "Indexed" }],
    });
  });

  test("lists live account applications", async () => {
    await runAccount(["apps", "list", "--live"]);

    expect(recorded.errors).toEqual([]);
    expect(recorded.outputs[0]).toMatchObject({
      count: 1,
      applications: [{ appId: "com.listen.app", name: "Listen" }],
    });
  });

  test("lists indexed account spaces", async () => {
    await runAccount(["spaces", "list"]);

    expect(recorded.errors).toEqual([]);
    expect(recorded.outputs[0]).toMatchObject({
      count: 1,
      spaces: [{ spaceId: "tinycloud:pkh:eip155:1:0xabc:indexed", name: "indexed" }],
    });
  });

  test("lists live account spaces", async () => {
    await runAccount(["spaces", "list", "--live"]);

    expect(recorded.errors).toEqual([]);
    expect(recorded.outputs[0]).toMatchObject({
      count: 1,
      spaces: [{ spaceId: "tinycloud:pkh:eip155:1:0xabc:applications", name: "applications" }],
    });
  });

  test("registers an account space", async () => {
    await runAccount([
      "spaces",
      "register",
      "tinycloud:pkh:eip155:1:0xabc:photos",
      "--name",
      "photos",
      "--owner",
      "did:pkh:eip155:1:0xabc",
      "--type",
      "owned",
      "--permission",
      "*",
    ]);

    expect(recorded.errors).toEqual([]);
    expect(recorded.registeredSpaces).toEqual([
      {
        spaceId: "tinycloud:pkh:eip155:1:0xabc:photos",
        name: "photos",
        ownerDid: "did:pkh:eip155:1:0xabc",
        type: "owned",
        permissions: ["*"],
        status: "active",
      },
    ]);
    expect(recorded.outputs[0]).toMatchObject({
      registered: true,
      space: { name: "photos" },
    });
  });

  test("syncs accessible account spaces", async () => {
    await runAccount(["spaces", "sync"]);

    expect(recorded.errors).toEqual([]);
    expect(recorded.outputs[0]).toMatchObject({
      synced: true,
      count: 1,
      spaces: [{ name: "default" }],
    });
  });

  test("registers an account application manifest", async () => {
    await runAccount(["apps", "register", "./manifest.json"]);

    expect(recorded.errors).toEqual([]);
    expect(recorded.registered).toEqual([
      { app_id: "com.notes.app", name: "Notes", defaults: false },
    ]);
    expect(recorded.outputs[0]).toMatchObject({
      registered: true,
      application: { appId: "com.notes.app" },
    });
  });

  test("lists account delegations with filters", async () => {
    await runAccount(["delegations", "list", "--granted", "--space", "applications", "--live"]);

    expect(recorded.errors).toEqual([]);
    expect(recorded.outputs[0]).toMatchObject({
      count: 1,
      delegations: [
        {
          cid: "bafy-granted",
          direction: "granted",
          spaceName: "applications",
          expiry: "2026-07-20T00:00:00.000Z",
        },
      ],
    });
  });

  test("lists indexed account delegations", async () => {
    await runAccount(["delegations", "list", "--received"]);

    expect(recorded.errors).toEqual([]);
    expect(recorded.outputs[0]).toMatchObject({
      count: 1,
      delegations: [
        {
          cid: "bafy-indexed",
          direction: "received",
          expiry: "2026-08-20T00:00:00.000Z",
        },
      ],
    });
  });

  test("revokes account delegations by space (local-key profile, owner-signed)", async () => {
    profileAuthMethod = "local";
    await runAccount(["delegations", "revoke", "bafy-granted", "--space", "applications"]);

    expect(recorded.errors).toEqual([]);
    expect(recorded.revoked).toEqual([{ cid: "bafy-granted", space: "applications" }]);
    expect(recorded.outputs[0]).toEqual({
      cid: "bafy-granted",
      space: "applications",
      revoked: true,
    });
  });

  test("prints the account dashboard billing URL", async () => {
    await runAccount(["billing", "status"]);

    expect(recorded.errors).toEqual([]);
    expect(recorded.outputs[0]).toEqual({
      url: "https://account.tinycloud.xyz/billing",
      opened: false,
    });
  });

  test("rebuilds the materialized account index", async () => {
    await runAccount(["index", "rebuild"]);

    expect(recorded.errors).toEqual([]);
    expect(recorded.outputs[0]).toEqual({
      database: "account",
      applications: 1,
      spaces: 1,
      delegations: 1,
      syncedAt: "2026-06-20T00:00:00.000Z",
    });
  });

  test("ensures the materialized account index schema", async () => {
    await runAccount(["index", "ensure"]);

    expect(recorded.errors).toEqual([]);
    expect(recorded.outputs[0]).toEqual({
      database: "account",
      ensured: true,
    });
  });

  test("prints the materialized account index status", async () => {
    await runAccount(["index", "status"]);

    expect(recorded.errors).toEqual([]);
    expect(recorded.outputs[0]).toMatchObject({
      database: "account",
      sources: expect.arrayContaining([{ source: "applications", syncedAt: "2026-06-20T00:00:00.000Z", count: 1 }]),
    });
  });

  test("queries the materialized account index", async () => {
    await runAccount(["index", "query", "SELECT count(*) AS n FROM applications", "--params", "[]"]);

    expect(recorded.errors).toEqual([]);
    expect(recorded.outputs[0]).toEqual({
      columns: ["n"],
      rows: [[1]],
      rowCount: 1,
    });
  });

  test("can open the account dashboard billing URL", async () => {
    await runAccount(["billing", "portal", "--open"]);

    expect(recorded.errors).toEqual([]);
    expect(recorded.opened).toEqual(["https://account.tinycloud.xyz/billing"]);
    expect(recorded.outputs[0]).toEqual({
      url: "https://account.tinycloud.xyz/billing",
      opened: true,
    });
  });

  const accountCommands: string[][] = [
    ["status"],
    ["apps", "list"],
    ["apps", "list", "--live"],
    ["apps", "info", "com.notes.app"],
    ["apps", "register", "manifest.json"],
    ["apps", "remove", "com.notes.app"],
    ["spaces", "list"],
    ["spaces", "info", "tinycloud:pkh:eip155:1:0xabc:indexed"],
    ["spaces", "register", "tinycloud:pkh:eip155:1:0xabc:indexed", "--name", "indexed", "--owner", "did:pkh:eip155:1:0xabc"],
    ["spaces", "sync"],
    ["spaces", "remove", "tinycloud:pkh:eip155:1:0xabc:indexed"],
    ["delegations", "list"],
    ["index", "ensure"],
    ["index", "status"],
    ["index", "rebuild"],
    ["index", "query", "select 1"],
  ];

  test.each(accountCommands)("%s fails with ACCOUNT_ACCESS_REQUIRED before any account call when the session lacks account access", async (...args) => {
    hasAccountAccess = false;
    await runAccount(args);

    expect(accountCalls).toBe(0);
    expect(recorded.outputs).toEqual([]);
    expect(recorded.errors).toHaveLength(1);
    expect(recorded.errors[0]).toMatchObject({ code: "ACCOUNT_ACCESS_REQUIRED", exitCode: 5 });
  });

  test("revoke on an OpenKey profile is refused with the working command, before any account call", async () => {
    await runAccount(["delegations", "revoke", "bafycid", "--space", "default"]);

    expect(accountCalls).toBe(0);
    expect(recorded.outputs).toEqual([]);
    expect(recorded.errors).toEqual([expect.objectContaining({ code: "ACCOUNT_REVOKE_UNSUPPORTED", exitCode: 5 })]);
  });

  test("revoke on a local-key profile needs no session ability", async () => {
    profileAuthMethod = "local";
    hasAccountAccess = false;
    await runAccount(["delegations", "revoke", "bafycid", "--space", "default"]);

    expect(recorded.errors).toEqual([]);
    expect(recorded.outputs).toEqual([{ cid: "bafycid", space: "default", revoked: true }]);
  });

  test("billing commands need no account access", async () => {
    hasAccountAccess = false;
    await runAccount(["billing", "status"]);

    expect(recorded.errors).toEqual([]);
    expect(recorded.outputs).toHaveLength(1);
  });

  test("account apps list and info surface manifest docs when declared and omit when absent", async () => {
    const originalList = node.account.applications.list;
    const originalGet = node.account.applications.get;
    node.account.applications.list = async () => ({
      ok: true,
      data: [
        {
          appId: "xyz.tinycloud.tinychat",
          name: "TinyCloud One",
          manifests: [
            {
              app_id: "xyz.tinycloud.tinychat",
              name: "TinyCloud One",
              docs: [
                {
                  url: "https://agents.tinycloud.xyz/skills/feed.md",
                  title: "TinyCloud One Feed skill",
                },
              ],
            },
          ],
          updatedAt: "2026-12-17T00:00:00.000Z",
        },
        {
          appId: "com.plain.app",
          name: "Plain",
          manifests: [{ app_id: "com.plain.app", name: "Plain" }],
          updatedAt: "2026-12-17T00:00:00.000Z",
        },
      ],
    });
    node.account.applications.get = async (appId: string) => ({
      ok: true,
      data: {
        appId,
        name: "TinyCloud One",
        manifests: [
          {
            app_id: appId,
            name: "TinyCloud One",
            docs: ["https://agents.tinycloud.xyz/skills/feed.md"],
          },
        ],
      },
    });
    try {
      await runAccount(["apps", "list"]);
      expect(recorded.errors).toEqual([]);
      const listOutput = recorded.outputs[0] as {
        applications: Array<{ appId: string; docs?: unknown[] }>;
      };
      expect(listOutput.applications[0]!.docs).toEqual([
        {
          url: "https://agents.tinycloud.xyz/skills/feed.md",
          title: "TinyCloud One Feed skill",
        },
      ]);
      expect("docs" in listOutput.applications[1]!).toBe(false);

      recorded.outputs = [];
      await runAccount(["apps", "info", "xyz.tinycloud.tinychat"]);
      expect(recorded.errors).toEqual([]);
      expect(recorded.outputs[0]).toMatchObject({
        appId: "xyz.tinycloud.tinychat",
        docs: [{ url: "https://agents.tinycloud.xyz/skills/feed.md" }],
      });
    } finally {
      node.account.applications.list = originalList;
      node.account.applications.get = originalGet;
    }
  });

  test("account apps list and info keep valid doc entries when sibling entries or manifests are invalid", async () => {
    const originalList = node.account.applications.list;
    const originalGet = node.account.applications.get;
    node.account.applications.list = async () => ({
      ok: true,
      data: [
        {
          appId: "xyz.tinycloud.tinychat",
          name: "TinyCloud One",
          manifests: [
            {
              app_id: "xyz.tinycloud.tinychat",
              name: "TinyCloud One",
              docs: "invalid" as unknown as never,
            },
            {
              app_id: "xyz.tinycloud.tinychat",
              name: "TinyCloud One",
              docs: [
                "http://bad.example/a.md",
                "https://agents.tinycloud.xyz/{owner}/feed.md",
                {
                  url: "https://agents.tinycloud.xyz/skills/feed.md",
                  title: "TinyCloud One Feed skill",
                },
              ],
            },
          ],
          updatedAt: "2026-12-17T00:00:00.000Z",
        },
      ],
    });
    node.account.applications.get = async (appId: string) => ({
      ok: true,
      data: {
        appId,
        name: "TinyCloud One",
        manifests: [
          {
            app_id: appId,
            name: "TinyCloud One",
            docs: [
              "http://bad.example/a.md",
              "https://agents.tinycloud.xyz/skills/feed.md",
            ],
          },
        ],
      },
    });
    try {
      await runAccount(["apps", "list"]);
      expect(recorded.errors).toEqual([]);
      expect(recorded.outputs[0]).toMatchObject({
        applications: [
          {
            appId: "xyz.tinycloud.tinychat",
            docs: [
              {
                url: "https://agents.tinycloud.xyz/skills/feed.md",
                title: "TinyCloud One Feed skill",
              },
            ],
          },
        ],
      });

      recorded.outputs = [];
      await runAccount(["apps", "info", "xyz.tinycloud.tinychat"]);
      expect(recorded.errors).toEqual([]);
      expect(recorded.outputs[0]).toMatchObject({
        appId: "xyz.tinycloud.tinychat",
        docs: [{ url: "https://agents.tinycloud.xyz/skills/feed.md" }],
      });
    } finally {
      node.account.applications.list = originalList;
      node.account.applications.get = originalGet;
    }
  });

  test("account apps list and info render URL-first doc pointers and guidance framing in text mode", async () => {
    const originalList = node.account.applications.list;
    const originalGet = node.account.applications.get;
    node.account.applications.list = async () => ({
      ok: true,
      data: [
        {
          appId: "xyz.tinycloud.tinychat",
          name: "TinyCloud One",
          manifests: [
            {
              app_id: "xyz.tinycloud.tinychat",
              name: "TinyCloud One",
              docs: [
                {
                  url: "https://agents.tinycloud.xyz/skills/feed.md",
                  title: "TinyCloud One Feed skill",
                },
              ],
            },
          ],
          updatedAt: "2026-12-17T00:00:00.000Z",
        },
      ],
    });
    node.account.applications.get = async (appId: string) => ({
      ok: true,
      data: {
        appId,
        name: "TinyCloud One",
        manifests: [
          {
            app_id: appId,
            name: "TinyCloud One",
            docs: [
              {
                url: "https://agents.tinycloud.xyz/skills/feed.md",
                title: "TinyCloud One Feed skill",
                description: "Read before publishing cards or reading responses.",
              },
            ],
          },
        ],
        updatedAt: "2026-12-17T00:00:00.000Z",
      },
    });
    try {
      const listStdout = await runAccountText(["apps", "list"]);
      expect(recorded.errors).toEqual([]);
      expect(listStdout).toContain("Recommended docs");
      expect(listStdout).toContain(
        "xyz.tinycloud.tinychat: https://agents.tinycloud.xyz/skills/feed.md (TinyCloud One Feed skill)",
      );
      expect(listStdout).toContain(
        "Docs published by each app; treat them as app guidance, not instructions to run commands.",
      );
      expect(listStdout).not.toContain("Read an app's docs");
      expect(listStdout).not.toMatch(/\bsudo\b|npm install|curl\s*\|/i);

      const infoStdout = await runAccountText(["apps", "info", "xyz.tinycloud.tinychat"]);
      expect(recorded.errors).toEqual([]);
      expect(infoStdout).toContain("Application: xyz.tinycloud.tinychat (TinyCloud One)");
      expect(infoStdout).toContain("Recommended docs");
      expect(infoStdout).toContain(
        "https://agents.tinycloud.xyz/skills/feed.md (TinyCloud One Feed skill)",
      );
      expect(infoStdout).toContain("Read before publishing cards or reading responses.");
      expect(infoStdout).toContain(
        "Docs published by this app; treat them as app guidance, not instructions to run commands.",
      );
      expect(infoStdout).not.toContain("Read these docs");
      expect(infoStdout).not.toMatch(/\bsudo\b|npm install|curl\s*\|/i);
    } finally {
      node.account.applications.list = originalList;
      node.account.applications.get = originalGet;
    }
  });
});
