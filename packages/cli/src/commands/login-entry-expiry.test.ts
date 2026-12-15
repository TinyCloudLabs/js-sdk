// TC-4664: `auth login --manifest` with an entry that sets its own `expiry`. The sign-in lasts no longer than its shortest
// entry, a named --renew is measured against that lifetime, and an entry's own expiry gets no default renewal lease.
// Real ProfileManager and real refreshOpenKeySession; only the OpenKey acquisition is replaced, and it stops the login.

import { afterAll, beforeEach, describe, expect, mock, test } from "bun:test";
import { mkdtemp, rm } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { Command } from "commander";

type Acquisition = {
  expiry?: string; paste?: boolean; expiryChangeable?: boolean; permissions?: unknown[];
  renewalLeaseSeconds?: number; renewalPurpose?: string;
};
const acquisitions: Acquisition[] = [];
const recordedErrors: Array<{ code?: string; message?: string }> = [];

const realBrowserAuth = await import("../auth/browser-auth.js");
mock.module("../auth/browser-auth.js", () => ({
  ...realBrowserAuth,
  startAuthFlow: async (_did: string, options: Acquisition) => {
    acquisitions.push({
      expiry: options.expiry, paste: options.paste, expiryChangeable: options.expiryChangeable, permissions: options.permissions,
      renewalLeaseSeconds: options.renewalLeaseSeconds, renewalPurpose: options.renewalPurpose,
    });
    throw Object.assign(new Error("acquisition stopped by the test"), { code: "TEST_STOP" });
  },
}));
mock.module("../output/errors.js", () => ({
  CLIError: class CLIError extends Error {
    constructor(public code: string, message: string, public exitCode: number, public metadata?: Record<string, unknown>) {
      super(message);
    }
  },
  cliErrorFromService: (error: { code: string; message: string }) => Object.assign(new Error(error.message), { code: error.code, exitCode: 1 }),
  handleError: (error: unknown) => { recordedErrors.push(error as never); },
  wrapError: (error: unknown) => error,
  setActiveProfileName: () => {},
}));

const originalHome = process.env.TC_HOME;
// Imported after mock.module and TC_HOME are set, so the CLI modules load the mocks and this test's home.
const home = await mkdtemp(join(tmpdir(), "tc-login-entry-expiry-"));
process.env.TC_HOME = home;
const { ProfileManager } = await import("../config/profiles.js");
const { createKeyOnlyProfile } = await import("./init.js");
const { registerAuthCommand } = await import("./auth.js");
const { grantLifetimeSeconds } = await import("../auth/approval-request.js");

const HOST = "https://node.example.test";
const HOUR = 3600;
const DAY = 86_400;
const manifest = (expiry?: string) => `base64:${Buffer.from(JSON.stringify({
  app_id: "xyz.example.notes", name: "Notes", space: "default",
  permissions: [{ service: "tinycloud.kv", path: "notes/", actions: ["tinycloud.kv/get"], ...(expiry ? { expiry } : {}) }],
})).toString("base64")}`;
let profileNumber = 0;
let profileName = "";

beforeEach(async () => {
  acquisitions.length = 0;
  recordedErrors.length = 0;
  profileName = `entry-expiry-${++profileNumber}`;
  await ProfileManager.ensureConfigDir();
  await createKeyOnlyProfile(profileName, HOST);
});
afterAll(async () => {
  if (originalHome === undefined) delete process.env.TC_HOME;
  else process.env.TC_HOME = originalHome;
  await rm(home, { recursive: true, force: true });
});

async function login(...args: string[]): Promise<Acquisition> {
  const program = new Command();
  program.option("-p, --profile <name>");
  registerAuthCommand(program);
  await program.parseAsync(["node", "tc", "--profile", profileName, "auth", "login", "--no-popup", ...args], { from: "node" });
  expect(recordedErrors.map((error) => error.code)).toEqual(["TEST_STOP"]);
  expect(acquisitions).toHaveLength(1);
  return acquisitions[0]!;
}

/** The lifetime the signed approval request carries for this acquisition. */
const signedLifetime = (request: Acquisition) => grantLifetimeSeconds(request.expiry, request.permissions as never);

describe("auth login --manifest with an entry's own expiry", () => {
  test("an entry's own expiry gets no default renewal lease", async () => {
    const request = await login("--manifest", manifest("1d"));
    expect(signedLifetime(request)).toBe(DAY);
    expect(request.renewalLeaseSeconds).toBeUndefined();
    expect(request.renewalPurpose).toBeUndefined();
  });

  test("the same manifest without an entry expiry keeps the default 90-day standing lease", async () => {
    const request = await login("--manifest", manifest());
    expect(signedLifetime(request)).toBe(7 * DAY);
    expect(request.renewalLeaseSeconds).toBe(90 * DAY);
    expect(request.renewalPurpose).toBe("standing");
  });

  test("a named --renew is measured against the entry's lifetime, not the seven-day default", async () => {
    const request = await login("--manifest", manifest("1h"), "--renew", "2d");
    expect(signedLifetime(request)).toBe(HOUR);
    expect(request.renewalLeaseSeconds).toBe(2 * DAY);
    expect(request.renewalPurpose).toBe("standing");
  });

  test("--expiry 100d with a 1d entry signs one day, with no lease and no error", async () => {
    const request = await login("--manifest", manifest("1d"), "--expiry", "100d");
    expect(signedLifetime(request)).toBe(DAY);
    expect(request.renewalLeaseSeconds).toBeUndefined();
  });

  test("--paste with an entry's own expiry asks for the entry's lifetime and offers no longer pick", async () => {
    const request = await login("--manifest", manifest("1d"), "--paste");
    expect(request.paste).toBe(true);
    expect(request.expiryChangeable).toBeUndefined();
    expect(signedLifetime(request)).toBe(DAY);
  });
});
