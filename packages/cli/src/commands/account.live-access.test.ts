import { afterEach, beforeEach, describe, expect, mock, spyOn, test } from "bun:test";
import { Command } from "commander";
import { isCapabilitySubset } from "../../../sdk-core/src/capabilities.js";
import { onboardingPlan } from "../auth/onboarding-scope.js";
import { ProfileManager } from "../config/profiles.js";
import { resolvePermissionSpaces } from "../lib/permissions.js";
import * as realErrors from "../output/errors.js";
import * as realFormatter from "../output/formatter.js";

// TC-4437: `account apps|spaces list --live` read only kv get and list on the
// account space's `applications/` or `spaces/`. A session onboarded with
// `tinycloud onboard` holds exactly that, so the gate must not ask for more.

const ADDRESS = "0x1111111111111111111111111111111111111111";
const ACCOUNT_SPACE = `tinycloud:pkh:eip155:1:${ADDRESS}:account`;

type Entry = { service: string; space: string; path: string; actions: string[] };

const recorded = { outputs: [] as unknown[], errors: [] as unknown[], accountCalls: 0, asked: [] as Entry[][] };
let granted: Entry[] = [];

const node = {
  hasRuntimePermissions: (entries: Entry[]) => {
    recorded.asked.push(entries);
    return isCapabilitySubset(entries as never, granted as never).subset;
  },
  account: {
    applications: {
      list: async (options?: { preferIndex?: boolean }) => {
        recorded.accountCalls += 1;
        return { ok: true, data: [{ appId: options?.preferIndex ? "indexed" : "live", manifests: [] }] };
      },
    },
    spaces: {
      list: async (options?: { preferIndex?: boolean }) => {
        recorded.accountCalls += 1;
        return { ok: true, data: [{ spaceId: ACCOUNT_SPACE, name: options?.preferIndex ? "indexed" : "live", ownerDid: "did", type: "owned", permissions: [], status: "active" }] };
      },
    },
  },
};

mock.module("../lib/sdk.js", () => ({ ensureAuthenticated: async () => node }));
mock.module("../output/errors.js", () => ({
  ...realErrors,
  handleError: (error: unknown) => {
    recorded.errors.push(error);
  },
}));
mock.module("../output/formatter.js", () => ({
  ...realFormatter,
  outputJson: (payload: unknown) => {
    recorded.outputs.push(payload);
  },
  shouldOutputJson: () => true,
}));

// Dynamic: account.js must load after the module mocks above.
const { registerAccountCommand } = await import("./account.js");

async function runAccount(args: string[]): Promise<void> {
  const program = new Command();
  registerAccountCommand(program);
  await program.parseAsync(["node", "tc", "account", ...args], { from: "node" });
}

/** What a session signed in by `tinycloud onboard` holds, resolved to the owner's space URIs. */
async function onboardedGrant(): Promise<Entry[]> {
  return (await resolvePermissionSpaces(onboardingPlan().permissions, "work")) as unknown as Entry[];
}

describe("tc account apps|spaces list --live access", () => {
  beforeEach(() => {
    recorded.outputs = [];
    recorded.errors = [];
    recorded.accountCalls = 0;
    recorded.asked = [];
    spyOn(ProfileManager, "getSession").mockResolvedValue(null as never);
    spyOn(ProfileManager, "resolveContext").mockResolvedValue({ profile: "work", host: "https://node.tinycloud.xyz" } as never);
    spyOn(ProfileManager, "getProfile").mockResolvedValue({ name: "work", address: ADDRESS, chainId: 1, authMethod: "openkey" } as never);
  });
  afterEach(() => {
    spyOn(ProfileManager, "getProfile").mockRestore();
  });

  test.each([
    [["apps", "list", "--live"], "applications/", "live"],
    [["spaces", "list", "--live"], "spaces/", "live"],
  ] as const)("an onboarded session passes %p and reads the live registry", async (args, prefix, name) => {
    granted = await onboardedGrant();
    await runAccount([...args]);

    expect(recorded.errors).toEqual([]);
    expect(recorded.accountCalls).toBe(1);
    expect(recorded.outputs).toHaveLength(1);
    expect(JSON.stringify(recorded.outputs[0])).toContain(name);
    // The gate asked only for kv get and list on that prefix of the account space.
    expect(recorded.asked).toEqual([[{ service: "tinycloud.kv", space: ACCOUNT_SPACE, path: prefix, actions: ["tinycloud.kv/get", "tinycloud.kv/list"] }]]);
  });

  test.each([
    [["apps", "list", "--live"], "applications/"],
    [["spaces", "list", "--live"], "spaces/"],
  ] as const)("%p refuses a session whose kv list on %s is missing, before any account call", async (args, prefix) => {
    granted = (await onboardedGrant()).map((entry) =>
      entry.space === ACCOUNT_SPACE && entry.path === prefix ? { ...entry, actions: ["tinycloud.kv/get"] } : entry);
    await runAccount([...args]);

    expect(recorded.accountCalls).toBe(0);
    expect(recorded.outputs).toEqual([]);
    expect(recorded.errors).toHaveLength(1);
    const error = recorded.errors[0] as realErrors.CLIError;
    expect(error.code).toBe("ACCOUNT_ACCESS_REQUIRED");
    expect(error.message).toContain(`kv get and list on \`account\` ${prefix}`);
    // The old text blamed a plain login; an onboarded session is told what onboarding does grant.
    expect(error.message).toContain("onboard");
  });

  test("the index paths keep their full account gate: an onboarded session is still refused", async () => {
    granted = await onboardedGrant();
    await runAccount(["apps", "list"]);
    await runAccount(["spaces", "list"]);

    expect(recorded.accountCalls).toBe(0);
    expect(recorded.errors.map((error) => (error as realErrors.CLIError).code)).toEqual(["ACCOUNT_ACCESS_REQUIRED", "ACCOUNT_ACCESS_REQUIRED"]);
  });
});
