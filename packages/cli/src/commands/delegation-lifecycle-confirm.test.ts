import { beforeEach, describe, expect, mock, test } from "bun:test";
import { Command } from "commander";

// TC-4047: `delegation list` and `info` read the account query, which reports a grant's signed end. A renewal keeps a
// grant live past that end; for a granted row listed expired, or active past its signed end, only the node's
// exact-CID status says where it stands.
interface Listed { cid: string; status: string; expiry: string | null; effectiveExpiry?: string | null }
/** `list` prints `{ delegations, count }`; `info` prints one row. */
type Printed = Listed & { delegations: Listed[] };
const outputs: Printed[] = [];
const errors: unknown[] = [];
const ownerDid = "did:pkh:eip155:1:0x1111111111111111111111111111111111111111";
const recipient = "did:key:z6MkrecipientRecipientRecipientRecipientRecipient";
const spaceUri = "tinycloud:pkh:eip155:1:0x1111111111111111111111111111111111111111:default";

let store: Array<Record<string, unknown>>;
let statusAnswer: (cid: string) => unknown;
const statusReads: string[] = [];

const fakeNode = {
  account: {
    delegations: {
      query: async () => ({ ok: true, data: { schemaVersion: 2, items: store } }),
    },
  },
  getDelegationStatus: async (cid: string) => {
    statusReads.push(cid);
    return statusAnswer(cid);
  },
};

mock.module("../config/profiles.js", () => ({
  ProfileManager: { resolveContext: async () => ({ profile: "owner", host: "https://node.example.test" }) },
}));
mock.module("../lib/sdk.js", () => ({ ensureAuthenticated: async () => fakeNode }));
mock.module("./auth.js", () => ({ finishProfileLogout: async () => 0, prepareProfileRemoteLogout: async () => undefined }));
mock.module("../lib/revoke-delegation.js", () => ({ revokeDelegationOnNode: async () => ({}) }));
mock.module("../output/formatter.js", () => ({
  outputJson: (value: Printed) => outputs.push(value),
  isInteractive: () => false,
}));
mock.module("../output/errors.js", () => ({
  CLIError: class CLIError extends Error {
    constructor(public code: string, message: string, public exitCode: number) {
      super(message);
    }
  },
  cliErrorFromService: (error: unknown) => error,
  handleError: (error: unknown) => errors.push(error),
}));

// Imported after mock.module so the command module binds the fakes above.
const { registerDelegationCommand } = await import("./delegation.js");

async function run(...args: string[]): Promise<void> {
  const program = new Command();
  registerDelegationCommand(program);
  await program.parseAsync(["node", "tc", "delegation", ...args]);
}

const signedEnd = new Date(Date.now() - 3_600_000);
const renewedEnd = Math.floor(Date.now() / 1000) + 3_600;

function row(cid: string, overrides: Record<string, unknown> = {}) {
  return {
    cid, direction: "granted", delegatorDid: ownerDid, delegateDid: recipient,
    resources: [{ resource: `${spaceUri}/kv/notes/`, actions: ["tinycloud.kv/get"], caveats: [] }],
    parents: [], issuedAt: null, notBefore: null, expiresAt: signedEnd, status: "expired",
    ...overrides,
  };
}

function lifecycle(cid: string, status: "active" | "expired" | "revoked" | "unavailable" | "not_found", effectiveExpiry?: number) {
  return {
    ok: true,
    data: {
      cid, status, exists: status !== "not_found", active: status === "active", revoked: status === "revoked",
      expired: status === "expired", ...(effectiveExpiry !== undefined ? { effective_expiry: effectiveExpiry } : {}),
    },
  };
}

const listed = (): Listed[] => outputs[0]?.delegations ?? [];
const byCid = (cid: string) => listed().find((d) => d.cid === cid);

beforeEach(() => {
  store = [];
  outputs.length = 0;
  errors.length = 0;
  statusReads.length = 0;
  statusAnswer = (cid) => lifecycle(cid, "active", renewedEnd);
});

describe("TC-4047 delegation list / info confirm renewal-affected rows by exact CID", () => {
  test("a renewed grant listed expired, or active past its signed end, shows active with the signed and effective ends", async () => {
    store = [row("bafy-listed-expired"), row("bafy-listed-active", { status: "active" })];
    await run("list");
    expect(errors).toEqual([]);
    for (const cid of ["bafy-listed-expired", "bafy-listed-active"]) {
      expect(byCid(cid)).toMatchObject({
        status: "active",
        expiry: signedEnd.toISOString(),
        effectiveExpiry: new Date(renewedEnd * 1000).toISOString(),
      });
    }
    expect(statusReads.sort()).toEqual(["bafy-listed-active", "bafy-listed-expired"]);
  });

  test("a grant the node confirms expired or revoked shows that, with no effective end", async () => {
    store = [row("bafy-expired"), row("bafy-revoked")];
    statusAnswer = (cid) => lifecycle(cid, cid === "bafy-expired" ? "expired" : "revoked");
    await run("list");
    expect(errors).toEqual([]);
    expect(byCid("bafy-expired")).toMatchObject({ status: "expired", expiry: signedEnd.toISOString() });
    expect(byCid("bafy-revoked")).toMatchObject({ status: "revoked" });
    expect(byCid("bafy-expired")).not.toHaveProperty("effectiveExpiry");
    expect(byCid("bafy-revoked")).not.toHaveProperty("effectiveExpiry");
  });

  test("a failed, refused, mismatched or non-lifecycle status shows unknown, never expired", async () => {
    const answers: Array<(cid: string) => unknown> = [
      () => ({ ok: false, error: { code: "NETWORK_ERROR", message: "node unavailable" } }),
      () => ({ ok: false, error: { code: "PERMISSION_DENIED", message: "refused" } }),
      () => lifecycle("bafy-other", "active", renewedEnd),
      (cid) => lifecycle(cid, "not_found"),
      (cid) => lifecycle(cid, "unavailable"),
      () => { throw new Error("socket closed"); },
    ];
    for (const answer of answers) {
      outputs.length = 0;
      store = [row("bafy-listed")];
      statusAnswer = answer;
      await run("list");
      expect(errors).toEqual([]);
      expect(byCid("bafy-listed")).toMatchObject({ status: "unknown", expiry: signedEnd.toISOString() });
      expect(byCid("bafy-listed")).not.toHaveProperty("effectiveExpiry");
    }
  });

  test("only granted rows listed expired or past their signed end are read; others keep the query's answer", async () => {
    const future = new Date(Date.now() + 3_600_000);
    store = [
      row("bafy-current", { status: "active", expiresAt: future }),
      row("bafy-no-end", { status: "active", expiresAt: null }),
      row("bafy-revoked", { status: "revoked" }),
      row("bafy-inbound", { direction: "received", delegatorDid: "did:pkh:eip155:1:0x2222222222222222222222222222222222222222", delegateDid: ownerDid }),
    ];
    await run("list");
    expect(errors).toEqual([]);
    expect(statusReads).toEqual([]);
    expect(byCid("bafy-current")).toMatchObject({ status: "active", expiry: future.toISOString() });
    expect(byCid("bafy-no-end")).toMatchObject({ status: "active", expiry: null });
    expect(byCid("bafy-revoked")).toMatchObject({ status: "revoked" });
    expect(byCid("bafy-inbound")).toMatchObject({ status: "expired" });
    for (const cid of ["bafy-current", "bafy-no-end", "bafy-revoked", "bafy-inbound"]) {
      expect(byCid(cid)).not.toHaveProperty("effectiveExpiry");
    }
  });

  test("info confirms only the requested row", async () => {
    store = [row("bafy-other"), row("bafy-wanted")];
    await run("info", "bafy-wanted");
    expect(errors).toEqual([]);
    expect(outputs[0]).toMatchObject({
      cid: "bafy-wanted",
      status: "active",
      expiry: signedEnd.toISOString(),
      effectiveExpiry: new Date(renewedEnd * 1000).toISOString(),
    });
    expect(statusReads).toEqual(["bafy-wanted"]);

    outputs.length = 0;
    statusAnswer = () => ({ ok: false, error: { code: "PERMISSION_DENIED", message: "refused" } });
    await run("info", "bafy-wanted");
    expect(outputs[0]).toMatchObject({ cid: "bafy-wanted", status: "unknown" });
  });

  test("a page of candidates is read with at most four status requests in flight", async () => {
    store = Array.from({ length: 12 }, (_, i) => row(`bafy-${i}`));
    let inFlight = 0;
    let peak = 0;
    statusAnswer = async (cid) => {
      inFlight += 1;
      peak = Math.max(peak, inFlight);
      // Yield once so the other workers start their reads before this one settles.
      await Promise.resolve();
      inFlight -= 1;
      return lifecycle(cid, "expired");
    };
    await run("list");
    expect(errors).toEqual([]);
    expect(statusReads).toHaveLength(12);
    expect(peak).toBeLessThanOrEqual(4);
    expect(listed().every((d) => d.status === "expired")).toBe(true);
  });
});
