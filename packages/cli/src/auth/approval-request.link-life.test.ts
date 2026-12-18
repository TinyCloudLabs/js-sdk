import { expect, spyOn, test } from "bun:test";
import { NodeWasmBindings } from "@tinycloud/node-sdk";
import { ProfileManager } from "../config/profiles.js";
import { acquireApprovalRequest } from "./approval-request.js";
import { scopedLoginPermissions } from "./scoped-login.js";
import { onboardingPermissions } from "./onboarding-scope.js";

const HOUR_MS = 3600_000;

/** Starts one sign-in through an approval link and returns the life of the link it created, in milliseconds. */
async function linkLife(profileName: string, expectedOwner: string | undefined): Promise<number> {
  const manager = new NodeWasmBindings().createSessionManager();
  const key = JSON.parse(manager.jwk("default")!);
  const did = manager.getDID("default");
  await ProfileManager.setProfile(profileName, { name: profileName, host: "https://node.test", did, sessionDid: did, authMethod: "openkey", chainId: 1, spaceName: "applications", createdAt: new Date().toISOString() });
  await ProfileManager.setKey(profileName, key);
  const headers: Array<{ issuedAt: string; expiresAt: string }> = [];
  const fetch = spyOn(globalThis, "fetch").mockImplementation(Object.assign(async (input: Parameters<typeof globalThis.fetch>[0], init?: RequestInit) => {
    const url = new URL(typeof input === "string" ? input : input instanceof URL ? input.href : input.url);
    if (url.pathname === "/v1/links") {
      const record = JSON.parse(init!.body as string);
      headers.push(record.header);
      return Response.json({ id: "bbbbbbbbbbbbbbbbbbbbbbbbbb", expiresAt: record.header.expiresAt }, { status: 201 });
    }
    if (url.pathname === "/api/approval-requests/bbbbbbbbbbbbbbbbbbbbbbbbbb/result") return new Response(null, { status: 202 });
    throw new Error(`Unexpected fetch ${url.href}`);
  }, { preconnect: globalThis.fetch.preconnect }));
  const shown: string[] = [];
  try {
    await expect(acquireApprovalRequest(did, {
      profileName, jwk: key, host: "https://node.test", permissions: scopedLoginPermissions(onboardingPermissions("apps")),
      expiry: "7d", noPopup: true, approvalWait: { deadlineMs: Date.now() + 1000, step: 1, of: 1 },
      ...(expectedOwner === undefined ? {} : { expectedOwner }),
      onApprovalRequest: ({ expiresAt }: { expiresAt: string }) => { shown.push(expiresAt); },
    })).rejects.toMatchObject({ code: "APPROVAL_PENDING" });
  } finally { fetch.mockRestore(); }
  expect(headers).toHaveLength(1);
  expect(shown).toEqual([headers[0]!.expiresAt]);
  return Date.parse(headers[0]!.expiresAt) - Date.parse(headers[0]!.issuedAt);
}

// The header keeps whole seconds, so each life is the full window less at most one second.
test("a link for a named owner stays open for 24 hours", async () => {
  const life = await linkLife("link-life-named", "did:pkh:eip155:1:0x000000000000000000000000000000000000dEaD");
  expect(life).toBeGreaterThan(24 * HOUR_MS - 1000);
  expect(life).toBeLessThanOrEqual(24 * HOUR_MS);
});

test("a link without a named owner stays open for one hour", async () => {
  const life = await linkLife("link-life-unnamed", undefined);
  expect(life).toBeGreaterThan(HOUR_MS - 1000);
  expect(life).toBeLessThanOrEqual(HOUR_MS);
});
