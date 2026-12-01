import { afterEach, beforeEach, expect, spyOn, test } from "bun:test";
import { mkdtemp, rm } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { NodeWasmBindings, PrivateKeySigner, TinyCloudNode } from "@tinycloud/node-sdk";
import { NodeNotFoundError, RegistryUnavailableError, type PermissionEntry } from "@tinycloud/sdk-core";

import { canonicalizeCapabilities, evaluateAuthority } from "./authority.js";
import type { OperationDefinition, RuntimeOperationContext } from "./contract.js";
import { BINDING_NOTES, bindingMigrationPath, inspectStoredDelegation } from "./delegation-binding.js";
import { invokeOperation } from "./invoke.js";
import { createInvocationRuntime } from "./runtime.js";
import {
  additionalDelegationsPath,
  profileConfigPath,
  profilePath,
  readAdditionalDelegations,
  readJson,
  sessionPath,
  upsertProfileRecord,
  withProfileLock,
  writeJsonAtomic,
} from "./state.js";
import { authOperationDefinitions } from "./operations/auth.js";
import {
  createAuthRuntimeFixture,
  persistRuntimeDelegations,
  type AuthRuntimeFixture,
  type StoredRuntimeDelegation,
} from "../test-support/auth-runtime.js";

let home: string;

beforeEach(async () => {
  home = await mkdtemp(`${tmpdir()}/tinycloud-operations-runtime-`);
  process.env.TC_HOME = home;
});

afterEach(async () => {
  delete process.env.TC_HOME;
  await rm(home, { recursive: true, force: true });
});

test("restores the persisted session DID and rereads a real live delegation for every invocation", async () => {
  const fixture = await createAuthRuntimeFixture();
  try {
    const first = await createInvocationRuntime({ profile: fixture.profile });
    expect(first.ok).toBe(true);
    if (!first.ok) throw new Error("expected a runtime");
    expect(first.context.summary).toMatchObject({
      profile: fixture.profile,
      sessionDid: fixture.sessionDid,
      posture: "delegate-session",
    });
    expect(first.context.runtime.granted).toEqual([]);

    const delegation = await fixture.hermetic.mintDelegation();
    await persistRuntimeDelegations(fixture, [delegation]);

    const second = await createInvocationRuntime({ profile: fixture.profile });
    expect(second.ok).toBe(true);
    if (!second.ok) throw new Error("expected a runtime");
    expect(second.context.summary.sessionDid).toBe(fixture.sessionDid);
    expect(second.context.runtime.granted).toEqual(
      canonicalizeCapabilities(fixture.hermetic.permissions),
    );

    const node = second.context.runtime.node as RuntimeNode;
    const installed = node.getRuntimePermissionDelegations();
    expect(installed).toHaveLength(1);
    expect(installed[0]?.cid).toBe(delegation.cid);
    await fixture.hermetic.readAndDecrypt(node, validatedDelegation(
      installed[0]!,
      second.context.runtime.granted,
    ));
    fixture.hermetic.assertNarrowDelegatedReadAndDecrypt(
      validatedDelegation(installed[0]!, second.context.runtime.granted),
      node.sessionDid,
    );
  } finally {
    fixture.hermetic.stop();
  }
});

test("resolves registry URL precedence and keeps the profile host only as a no-entry hint", async () => {
  const fixture = await createAuthRuntimeFixture();
  const key = "vault/secrets/HERMETIC_DELEGATION_CANARY";
  const profileRegistryUrl = "https://profile-registry.test";
  const envRegistryUrl = "https://current-registry.test";
  const originalFetch = globalThis.fetch;
  const previousRegistryUrl = process.env.TC_REGISTRY_URL;
  const allRequests: string[] = [];
  const externalRequests: string[] = [];
  try {
    const registryHelperUrl = new URL(
      "../../node-sdk/src/test-support/unregistered-location-registry.ts", import.meta.url,
    ).href;
    // Match the existing auth fixture's variable-URL import across the strict package root.
    const { unregisteredLocationRegistryResponse } = await import(registryHelperUrl) as {
      unregisteredLocationRegistryResponse(
        input: Parameters<typeof fetch>[0], origin: string, init?: RequestInit,
      ): Response | undefined;
    };
    const delegation = await fixture.hermetic.mintDelegation();
    // The public SDK takes a mutable action array; leave the stored fixture record unchanged.
    const portableDelegation = { ...delegation, actions: [...delegation.actions] };
    delete process.env.TC_REGISTRY_URL;
    const storedProfile = await readJson<Record<string, unknown>>(profileConfigPath(fixture.profile));
    if (storedProfile === null) throw new Error("expected the stored fixture profile");
    await writeJsonAtomic(profileConfigPath(fixture.profile), {
      ...storedProfile,
      tinycloudRegistryUrl: profileRegistryUrl,
    });

    globalThis.fetch = (async (input: Parameters<typeof fetch>[0], init?: RequestInit) => {
      const url = typeof input === "string" || input instanceof URL ? String(input) : input.url;
      allRequests.push(url);
      if (new URL(url).origin === fixture.hermetic.host) return originalFetch(input, init);
      externalRequests.push(url);
      const metadata = unregisteredLocationRegistryResponse(input, profileRegistryUrl, init)
        ?? unregisteredLocationRegistryResponse(input, envRegistryUrl, init);
      if (metadata !== undefined) return metadata;
      throw new Error(`Unexpected registry-precedence fixture transport: ${url}`);
    }) as typeof fetch;

    const fromProfile = await createInvocationRuntime({ profile: fixture.profile });
    expect(fromProfile.ok).toBe(true);
    expect(allRequests).toEqual([]);
    if (!fromProfile.ok) throw new Error("expected a restored runtime");
    const profileNode = fromProfile.context.runtime.node as TinyCloudNode;
    expect(profileNode.hosts).toContain(fixture.hermetic.host);
    await profileNode.useRuntimeDelegation(portableDelegation);
    expect((await profileNode.kv.get(key)).ok).toBe(true);
    expect(externalRequests.length).toBeGreaterThan(0);
    expect(externalRequests.every((url) => url.startsWith(`${profileRegistryUrl}/`))).toBe(true);

    externalRequests.length = 0;
    allRequests.length = 0;
    process.env.TC_REGISTRY_URL = envRegistryUrl;
    const fromEnvironment = await createInvocationRuntime({ profile: fixture.profile });
    expect(fromEnvironment.ok).toBe(true);
    expect(allRequests).toEqual([]);
    if (!fromEnvironment.ok) throw new Error("expected a restored runtime");
    const environmentNode = fromEnvironment.context.runtime.node as TinyCloudNode;
    expect(environmentNode.hosts).toContain(fixture.hermetic.host);
    await environmentNode.useRuntimeDelegation(portableDelegation);
    expect((await environmentNode.kv.get(key)).ok).toBe(true);
    expect(externalRequests.length).toBeGreaterThan(0);
    expect(externalRequests.every((url) => url.startsWith(`${envRegistryUrl}/`))).toBe(true);
  } finally {
    globalThis.fetch = originalFetch;
    if (previousRegistryUrl === undefined) delete process.env.TC_REGISTRY_URL;
    else process.env.TC_REGISTRY_URL = previousRegistryUrl;
    fixture.hermetic.stop();
  }
});

test("includes cryptographically restored base-session ReCap authority in runtime grants", async () => {
  const fixture = await createAuthRuntimeFixture({ delegateBasePermissions: true });
  try {
    const runtime = await createInvocationRuntime({ profile: fixture.profile });
    expect(runtime.ok).toBe(true);
    if (!runtime.ok) throw new Error("expected a runtime");
    expect(runtime.context.runtime.granted).not.toEqual([]);
    expect(evaluateAuthority(
      runtime.context.runtime.granted as unknown as readonly PermissionEntry[],
      fixture.hermetic.permissions,
    )).toEqual({ satisfied: true, missing: [] });
    const capabilities = authOperationDefinitions.find((definition) =>
      definition.id === "tinycloud.auth.capabilities",
    ) as OperationDefinition<{}, { readonly capabilities: readonly PermissionEntry[] }> | undefined;
    if (capabilities === undefined) throw new Error("missing auth capabilities operation");
    const result = await capabilities.execute(runtime.context, {});
    expect(result.status).toBe("ok");
    if (result.status === "ok") {
      expect(evaluateAuthority(result.output.capabilities, fixture.hermetic.permissions))
        .toEqual({ satisfied: true, missing: [] });
    }
  } finally {
    fixture.hermetic.stop();
  }
});

test("replay skips expired and CID-tampered stored records, reporting the invalid one", async () => {
  const fixture = await createAuthRuntimeFixture();
  const processWarnings = spyOn(process, "emitWarning");
  try {
    const delegation = await fixture.hermetic.mintDelegation();
    await persistRuntimeDelegations(fixture, [
      { ...delegation, cid: `${delegation.cid}-tampered` },
      { ...delegation, expiry: new Date(0) },
    ]);

    const runtime = await createInvocationRuntime({ profile: fixture.profile });
    expect(runtime.ok).toBe(true);
    if (!runtime.ok) throw new Error("expected a runtime");
    expect(runtime.context.runtime.granted).toEqual([]);
    expect((runtime.context.runtime.node as RuntimeNode).getRuntimePermissionDelegations()).toEqual([]);
    // Only the record that failed validation is reported, as data; an expired
    // grant is routine. A malformed stored CID is not echoed.
    expect(runtime.context.runtime.warnings).toEqual([{ code: "STORED_GRANT_SKIPPED", reason: "cid_mismatch" }]);
    expect(processWarnings).not.toHaveBeenCalled();
  } finally {
    processWarnings.mockRestore();
    fixture.hermetic.stop();
  }
});

test("skipped-grant warnings publish fixed codes, never a node response or a stored host", async () => {
  const fixture = await createAuthRuntimeFixture();
  // The loopback node answers a refused activation with this body.
  const responseCanary = "delegation chain rejected by loopback transport";
  const userinfoCanary = "tc-grant-userinfo-canary";
  try {
    const refused = await fixture.hermetic.mintUntrustedDelegation();
    const foreignHost = await fixture.hermetic.mintDelegation();
    await persistRuntimeDelegations(fixture, [
      refused,
      { ...foreignHost, host: `https://agent:${userinfoCanary}@evil.example` },
    ]);

    const result = await invokeOperation("tinycloud.secrets.get", 1, { profile: fixture.profile }, { name: "KEY" });

    expect(result.warnings).toEqual([
      { code: "STORED_GRANT_SKIPPED", reason: "activation_rejected", grantCid: refused.cid },
      { code: "STORED_GRANT_SKIPPED", reason: "host_mismatch", grantCid: foreignHost.cid },
    ]);
    const published = JSON.stringify(result);
    expect(published).not.toContain(responseCanary);
    expect(published).not.toContain(userinfoCanary);
    expect(published).not.toContain("evil.example");
  } finally {
    fixture.hermetic.stop();
  }
});

/** Activation of `cid` fails with `error`; every other grant activates for real. */
function failActivation(cid: string, error: () => Error) {
  const original = TinyCloudNode.prototype.useRuntimeDelegation;
  return spyOn(TinyCloudNode.prototype, "useRuntimeDelegation").mockImplementation(
    async function (this: TinyCloudNode, delegation: Parameters<TinyCloudNode["useRuntimeDelegation"]>[0]) {
      if (delegation.cid === cid) throw error();
      return original.call(this, delegation);
    } as TinyCloudNode["useRuntimeDelegation"],
  );
}

const UNROUTED_OWNER = "did:pkh:eip155:1:0x0000000000000000000000000000000000000001";

/** What sdk-core's `denyRoute` throws: the owner's verified record names no server for the space. */
function unroutedByRecord(): Error {
  return new NodeNotFoundError(UNROUTED_OWNER, {
    status: "registered", subject: UNROUTED_OWNER, source: "offchain", sequence: 1, hosts: [],
  } as unknown as ConstructorParameters<typeof NodeNotFoundError>[1]);
}

for (const requirement of ["authenticated", "restored"] as const) {
  test(`${requirement}: a grant the owner's registry record routes nowhere is skipped and the others still install`, async () => {
    const fixture = await createAuthRuntimeFixture();
    const grants = [
      await fixture.hermetic.mintDelegation(),
      await fixture.hermetic.mintDelegation(),
      await fixture.hermetic.mintDelegation(),
    ];
    expect(new Set(grants.map(({ cid }) => cid)).size).toBe(3);
    const activations = failActivation(grants[1]!.cid, unroutedByRecord);
    try {
      await persistRuntimeDelegations(fixture, grants);
      const runtime = await createInvocationRuntime({ profile: fixture.profile }, requirement);
      if (!runtime.ok) throw new Error(`expected a runtime: ${runtime.error.code}`);
      const context = runtime.context as RuntimeOperationContext;
      expect(installedCids(context)).toEqual([grants[0]!.cid, grants[2]!.cid]);
      expect(context.runtime.replayedGrants).toBe(2);
      expect(context.runtime.warnings).toEqual([
        { code: "STORED_GRANT_SKIPPED", reason: "unrouted", grantCid: grants[1]!.cid },
      ]);
      expect(context.runtime.skippedGrantReasons).toEqual(["unrouted"]);
      expect(context.runtime.granted).toEqual(canonicalizeCapabilities(fixture.hermetic.permissions));
    } finally {
      activations.mockRestore();
      fixture.hermetic.stop();
    }
  });
}

test("a transient or unanswered routing failure still fails the runtime, without the session key as principal", async () => {
  const fixture = await createAuthRuntimeFixture();
  const cases = [
    { label: "registry unavailable", code: "REGISTRY_UNAVAILABLE", retryable: true,
      error: () => new RegistryUnavailableError(UNROUTED_OWNER, undefined, { message: "timed out" }) },
    { label: "unregistered owner with no host", code: "NODE_NOT_FOUND", retryable: false,
      error: () => new NodeNotFoundError(UNROUTED_OWNER, {
        status: "unregistered", subject: UNROUTED_OWNER, source: "offchain", hosts: [],
      } as ConstructorParameters<typeof NodeNotFoundError>[1]) },
  ] as const;
  try {
    const grants = [await fixture.hermetic.mintDelegation(), await fixture.hermetic.mintDelegation()];
    await persistRuntimeDelegations(fixture, grants);
    for (const { label, code, retryable, error } of cases) {
      for (const requirement of ["authenticated", "restored"] as const) {
        const activations = failActivation(grants[1]!.cid, error);
        try {
          const runtime = await createInvocationRuntime({ profile: fixture.profile }, requirement);
          expect(runtime.ok, `${label} ${requirement}`).toBe(false);
          if (runtime.ok) continue;
          expect(runtime.error, `${label} ${requirement}`).toMatchObject({ code, retryable });
          // The fixture's stored `did` is the session key; it is not the principal.
          expect(runtime.context.posture).toBe("delegate-session");
          expect(runtime.context.principalDid, `${label} ${requirement}`).toBeUndefined();
          expect(runtime.context.sessionDid).toBe(fixture.sessionDid);
          expect(JSON.stringify(runtime)).not.toContain(`"principalDid":"${fixture.sessionDid}"`);
        } finally {
          activations.mockRestore();
        }
      }
    }
  } finally {
    fixture.hermetic.stop();
  }
});

test("a failed delegate-session runtime still reports a stored principal that is the owner", async () => {
  const fixture = await createAuthRuntimeFixture();
  try {
    const stored = await readJson<Record<string, unknown>>(profileConfigPath(fixture.profile));
    if (stored === null) throw new Error("expected the stored fixture profile");
    await writeJsonAtomic(profileConfigPath(fixture.profile), {
      ...stored, did: fixture.hermetic.ownerDid, ownerDid: fixture.hermetic.ownerDid,
    });
    await rm(sessionPath(fixture.profile));
    const runtime = await createInvocationRuntime({ profile: fixture.profile });
    if (runtime.ok) throw new Error("expected a failed runtime");
    expect(runtime.error.code).toBe("SESSION_NOT_FOUND");
    expect(runtime.context).toMatchObject({
      posture: "delegate-session",
      principalDid: fixture.hermetic.ownerDid,
      ownerDid: fixture.hermetic.ownerDid,
    });
  } finally {
    fixture.hermetic.stop();
  }
});

test("refuses a compact grant with a corrupted signature and a matching recomputed CID", async () => {
  const fixture = await createAuthRuntimeFixture();
  const activations = spyOn(TinyCloudNode.prototype, "useRuntimeDelegation");
  try {
    const grant = await fixture.hermetic.mintDelegation();
    const parts = grant.delegationHeader.Authorization.split(".");
    const signature = parts[2]!;
    parts[2] = `${signature[0] === "A" ? "B" : "A"}${signature.slice(1)}`;
    const authorization = parts.join(".");
    const tampered = {
      ...grant,
      cid: new TinyCloudNode({ host: fixture.hermetic.host }).computeDelegationCid(authorization),
      delegationHeader: { Authorization: authorization },
    };
    await persistRuntimeDelegations(fixture, [tampered]);
    const runtime = await authenticatedRuntime(fixture.profile);
    expect(installedCids(runtime)).toEqual([]);
    expect(activations).not.toHaveBeenCalled();
    expect(runtime.runtime.warnings).toEqual([
      { code: "STORED_GRANT_SKIPPED", reason: "proof_invalid", grantCid: tampered.cid },
    ]);
  } finally {
    activations.mockRestore();
    fixture.hermetic.stop();
  }
});

test("only a verified signed foreign audience is silently excluded from replay", async () => {
  const fixture = await createAuthRuntimeFixture();
  try {
    const sessionGrant = await fixture.hermetic.mintDelegation();
    const foreignGrant = await fixture.hermetic.mintDelegationForAudience(fixture.hermetic.unrelatedAudience);
    const computeCid = (authorization: string) =>
      new TinyCloudNode({ host: fixture.hermetic.host }).computeDelegationCid(authorization);
    const flipped = (authorization: string) => {
      const parts = authorization.split(".");
      parts[2] = `${parts[2]![0] === "A" ? "B" : "A"}${parts[2]!.slice(1)}`;
      return parts.join(".");
    };
    const changedSignature = flipped(sessionGrant.delegationHeader.Authorization);
    const foreignSignature = flipped(foreignGrant.delegationHeader.Authorization);
    const cases = [
      { label: "A1 edited transport audience", grant: { ...sessionGrant, delegateDID: fixture.hermetic.unrelatedAudience }, reason: "audience_mismatch" },
      { label: "A2 malformed transport audience", grant: { ...sessionGrant, delegateDID: "not-a-did" }, reason: "audience_mismatch" },
      { label: "A3 flipped signature and recomputed CID", grant: {
        ...sessionGrant, delegateDID: fixture.hermetic.unrelatedAudience,
        cid: computeCid(changedSignature), delegationHeader: { Authorization: changedSignature },
      }, reason: "proof_invalid" },
      { label: "A4 garbage authorization", grant: {
        ...sessionGrant, delegateDID: fixture.hermetic.unrelatedAudience,
        delegationHeader: { Authorization: "garbage" },
      }, reason: "proof_missing" },
      { label: "A5 CID mismatch", grant: {
        ...sessionGrant, delegateDID: fixture.hermetic.unrelatedAudience, cid: foreignGrant.cid,
      }, reason: "cid_mismatch" },
      { label: "A6 signed foreign audience", grant: foreignGrant, reason: null },
      { label: "A7 corrupted foreign signature", grant: {
        ...foreignGrant, cid: computeCid(foreignSignature), delegationHeader: { Authorization: foreignSignature },
      }, reason: "proof_invalid" },
      { label: "A8 signed foreign audience with session transport DID", grant: {
        ...foreignGrant, delegateDID: fixture.sessionDid,
      }, reason: "audience_mismatch" },
    ] as const;
    for (const { label, grant, reason } of cases) {
      await persistRuntimeDelegations(fixture, [grant]);
      const runtime = await authenticatedRuntime(fixture.profile);
      expect(installedCids(runtime), label).toEqual([]);
      expect(runtime.runtime.warnings, label).toEqual(reason === null ? undefined : [{
        code: "STORED_GRANT_SKIPPED", reason,
        ...(reason === "cid_mismatch" || reason === "proof_missing" ? {} : { grantCid: grant.cid }),
      }]);
    }
  } finally {
    fixture.hermetic.stop();
  }
});

test("a double Bearer prefix is refused without blocking a valid covering grant or its read", async () => {
  const fixture = await createAuthRuntimeFixture();
  try {
    const grant = await fixture.hermetic.mintDelegation();
    await persistRuntimeDelegations(fixture, [{
      ...grant, delegationHeader: { Authorization: `Bearer Bearer ${grant.delegationHeader.Authorization}` },
    }, grant]);
    const runtime = await authenticatedRuntime(fixture.profile);
    expect(runtime.runtime.warnings).toEqual([{ code: "STORED_GRANT_SKIPPED", reason: "cid_mismatch" }]);
    expect(installedCids(runtime)).toEqual([grant.cid]);
    const node = runtime.runtime.node as RuntimeNode;
    const installed = node.getRuntimePermissionDelegations()[0]!;
    expect(installed.delegationHeader.Authorization).toBe(grant.delegationHeader.Authorization);
    await fixture.hermetic.readAndDecrypt(node, validatedDelegation(installed, runtime.runtime.granted));
  } finally {
    fixture.hermetic.stop();
  }
});

test("accepts a bound Bearer-prefixed compact grant and migrates an unbound one", async () => {
  const fixture = await createAuthRuntimeFixture();
  try {
    const grant = await fixture.hermetic.mintDelegation();
    const authorization = `Bearer ${grant.delegationHeader.Authorization}`;
    const bearer = {
      ...grant,
      cid: new TinyCloudNode({ host: fixture.hermetic.host }).computeDelegationCid(authorization),
      delegationHeader: { Authorization: authorization },
    };
    await persistRuntimeDelegations(fixture, [bearer]);
    const first = await authenticatedRuntime(fixture.profile);
    expect(installedCids(first)).toEqual([bearer.cid]);
    expect(first.runtime.warnings).toBeUndefined();
    const firstNode = first.runtime.node as RuntimeNode;
    const firstInstalled = firstNode.getRuntimePermissionDelegations()[0]!;
    expect(firstInstalled.delegationHeader.Authorization).toBe(grant.delegationHeader.Authorization);
    await fixture.hermetic.readAndDecrypt(firstNode, validatedDelegation(
      firstInstalled, first.runtime.granted,
    ));
    await writeJsonAtomic(additionalDelegationsPath(fixture.profile), [{ delegation: bearer, permissions: [] }]);
    await rm(bindingMigrationPath(fixture.profile), { force: true });
    const second = await authenticatedRuntime(fixture.profile);
    expect(installedCids(second)).toEqual([bearer.cid]);
    expect(second.runtime.warnings).toBeUndefined();
    const secondNode = second.runtime.node as RuntimeNode;
    const secondInstalled = secondNode.getRuntimePermissionDelegations()[0]!;
    await fixture.hermetic.readAndDecrypt(secondNode, validatedDelegation(
      secondInstalled, second.runtime.granted,
    ));
    expect(await readJson(bindingMigrationPath(fixture.profile))).toMatchObject({ bound: [bearer.cid] });
  } finally {
    fixture.hermetic.stop();
  }
});

test("local inspection verifies signed bytes and binding without installing a delegation", async () => {
  const fixture = await createAuthRuntimeFixture();
  const activations = spyOn(TinyCloudNode.prototype, "useRuntimeDelegation");
  try {
    const grant = await fixture.hermetic.mintDelegation();
    await persistRuntimeDelegations(fixture, [grant]);
    const context = await authenticatedRuntime(fixture.profile);
    const [entry] = await readAdditionalDelegations(fixture.profile);
    activations.mockClear();
    const inspected = await inspectStoredDelegation(entry, {
      node: context.runtime.node as TinyCloudNode,
      host: fixture.hermetic.host,
      resolveSpace: (space) => space,
    });
    expect(inspected).toMatchObject({
      local: "verified",
      cid: grant.cid,
      effectivePermissions: canonicalizeCapabilities(fixture.hermetic.permissions),
    });
    expect(activations).not.toHaveBeenCalled();
    expect(await inspectStoredDelegation(entry)).toEqual({ local: "not_checked", because: "no_session" });
  } finally {
    activations.mockRestore();
    fixture.hermetic.stop();
  }
});

test("replay refuses a compact record broader than its stored binding before activating it", async () => {
  const fixture = await createAuthRuntimeFixture();
  const activations = spyOn(TinyCloudNode.prototype, "useRuntimeDelegation");
  try {
    const kvOnly = fixture.hermetic.permissions.filter((permission) => permission.service === "tinycloud.kv");
    const broader = await fixture.hermetic.mintDelegation();
    const narrow = await fixture.hermetic.mintDelegationWithPermissions([...kvOnly]);
    const binding = { requestId: "req_kv_only", requested: kvOnly };
    await writeJsonAtomic(additionalDelegationsPath(fixture.profile), [
      { delegation: broader, permissions: kvOnly, authorityRequest: binding },
      { delegation: narrow, permissions: kvOnly, authorityRequest: binding },
    ]);

    const runtime = await authenticatedRuntime(fixture.profile);
    expect(runtime.runtime.granted).toEqual(canonicalizeCapabilities(kvOnly));
    expect(installedCids(runtime)).toEqual([narrow.cid]);
    expect(activations.mock.calls.map(([delegation]) => delegation.cid)).toEqual([narrow.cid]);
  } finally {
    activations.mockRestore();
    fixture.hermetic.stop();
  }
});

test("after its migration a profile installs no unbound or malformed-binding compact record", async () => {
  const fixture = await createAuthRuntimeFixture();
  const activations = spyOn(TinyCloudNode.prototype, "useRuntimeDelegation");
  try {
    const delegation = await fixture.hermetic.mintDelegation();
    // A binding that is present but invalid is refused, never migrated.
    const malformed = { delegation, permissions: [], authorityRequest: { requestId: "req_without_requested" } };
    await writeJsonAtomic(additionalDelegationsPath(fixture.profile), [malformed]);
    const first = await authenticatedRuntime(fixture.profile);
    expect(first.runtime.granted).toEqual([]);
    expect(await readAdditionalDelegations(fixture.profile)).toEqual([JSON.parse(JSON.stringify(malformed))]);
    expect(await readJson(bindingMigrationPath(fixture.profile))).toMatchObject({ formatVersion: 1, bound: [] });

    // Planted after the migration, as an unbound `tc auth import` or a pasted record would be.
    await writeJsonAtomic(additionalDelegationsPath(fixture.profile), [{ delegation, permissions: [] }]);
    const second = await authenticatedRuntime(fixture.profile);
    expect(second.runtime.granted).toEqual([]);
    expect(installedCids(second)).toEqual([]);
    expect(activations).not.toHaveBeenCalled();
  } finally {
    activations.mockRestore();
    fixture.hermetic.stop();
  }
});

test("migration binds an existing unbound compact record to its own signed authority and never widens it", async () => {
  const fixture = await createAuthRuntimeFixture();
  try {
    const kvOnly = fixture.hermetic.permissions.filter((permission) => permission.service === "tinycloud.kv");
    const delegation = await fixture.hermetic.mintDelegationWithPermissions([...kvOnly]);
    await writeJsonAtomic(additionalDelegationsPath(fixture.profile), [{
      delegation,
      // Display metadata claiming more is not what migration binds.
      permissions: fixture.hermetic.permissions,
    }]);

    const first = await authenticatedRuntime(fixture.profile);
    expect(first.runtime.granted).toEqual(canonicalizeCapabilities(kvOnly));
    const [migrated] = await readAdditionalDelegations<Record<string, unknown>>(fixture.profile);
    expect(migrated).toMatchObject({
      authorityRequest: { requestId: `migrated:${delegation.cid}`, requested: canonicalizeCapabilities(kvOnly) },
      authorityRequestAudit: { source: "migration", recordedAt: expect.any(String), note: BINDING_NOTES.migration },
    });
    expect(await readJson(bindingMigrationPath(fixture.profile))).toMatchObject({ bound: [delegation.cid] });

    const second = await authenticatedRuntime(fixture.profile);
    expect(second.runtime.granted).toEqual(canonicalizeCapabilities(kvOnly));
    expect(installedCids(second)).toEqual([delegation.cid]);

    // A broader delegation placed under the migrated binding is refused.
    const broader = await fixture.hermetic.mintDelegation();
    await writeJsonAtomic(additionalDelegationsPath(fixture.profile), [{ ...migrated, delegation: broader }]);
    const third = await authenticatedRuntime(fixture.profile);
    expect(third.runtime.granted).toEqual([]);
    expect(installedCids(third)).toEqual([]);
  } finally {
    fixture.hermetic.stop();
  }
});

test("a record a locked writer publishes while migration waits for the lock is bound by the next runtime", async () => {
  const fixture = await createAuthRuntimeFixture();
  const activations = spyOn(TinyCloudNode.prototype, "useRuntimeDelegation");
  try {
    const kvOnly = fixture.hermetic.permissions.filter((permission) => permission.service === "tinycloud.kv");
    const first = await fixture.hermetic.mintDelegationWithPermissions([...kvOnly]);
    const second = await fixture.hermetic.mintDelegation();
    await writeJsonAtomic(additionalDelegationsPath(fixture.profile), [{ delegation: first, permissions: [] }]);

    // A writer holds the profile lock throughout the first runtime, then
    // publishes `second` for the next invocation's migration.
    let locked!: () => void;
    let release!: () => void;
    const holding = new Promise<void>((resolve) => { locked = resolve; });
    const released = new Promise<void>((resolve) => { release = resolve; });
    const writer = withProfileLock(fixture.profile, async () => {
      locked();
      await released;
      await upsertProfileRecord(
        fixture.profile,
        "additional-delegations",
        second.cid,
        { delegation: second, permissions: [] },
        (candidate: { delegation: { cid: string } }) => candidate.delegation.cid,
      );
    });
    await holding;
    // The lock remains held until the migration attempt defers.
    let during!: RuntimeOperationContext;
    try {
      during = await authenticatedRuntime(fixture.profile);
    } finally {
      release();
      await writer;
    }
    expect(installedCids(during)).toEqual([]);
    expect(during.runtime.warnings).toEqual([
      { code: "STORED_GRANT_SKIPPED", reason: "unbound", grantCid: first.cid },
    ]);
    expect(activations).not.toHaveBeenCalled();
    activations.mockRestore();
    const after = await authenticatedRuntime(fixture.profile);
    expect(installedCids(after).sort()).toEqual([first.cid, second.cid].sort());
    expect((await readAdditionalDelegations<Record<string, unknown>>(fixture.profile)).map(
      (record) => (record.authorityRequest as { requestId: string }).requestId,
    )).toEqual([`migrated:${first.cid}`, `migrated:${second.cid}`]);
  } finally {
    activations.mockRestore();
    fixture.hermetic.stop();
  }
});

test("migration binds a record a host-overridden first invocation cannot activate", async () => {
  const fixture = await createAuthRuntimeFixture();
  try {
    const delegation = { ...await fixture.hermetic.mintDelegation(), host: fixture.hermetic.host };
    await writeJsonAtomic(additionalDelegationsPath(fixture.profile), [{ delegation, permissions: [] }]);

    const elsewhere = await createInvocationRuntime({ profile: fixture.profile, host: "http://127.0.0.1:9" });
    if (!elsewhere.ok) throw new Error(`expected a runtime: ${elsewhere.error.code}`);
    expect(elsewhere.context.runtime.granted).toEqual([]);
    expect(await readJson(bindingMigrationPath(fixture.profile))).toMatchObject({ bound: [delegation.cid] });

    const home = await authenticatedRuntime(fixture.profile);
    expect(installedCids(home)).toEqual([delegation.cid]);
  } finally {
    fixture.hermetic.stop();
  }
});

test("a runtime that restores its session while another migrates replays the migrated records", async () => {
  const fixture = await createAuthRuntimeFixture();
  const original = TinyCloudNode.prototype.restoreSession;
  const restores = spyOn(TinyCloudNode.prototype, "restoreSession");
  try {
    const delegation = await fixture.hermetic.mintDelegation();
    await writeJsonAtomic(additionalDelegationsPath(fixture.profile), [{ delegation, permissions: [] }]);

    // The slower runtime is mid-restore when the faster one migrates.
    let faster: RuntimeOperationContext | undefined;
    restores.mockImplementation(async function (this: TinyCloudNode, session) {
      if (faster === undefined) {
        restores.mockImplementation(function (this: TinyCloudNode, inner) {
          return original.call(this, inner);
        });
        faster = await authenticatedRuntime(fixture.profile);
      }
      return original.call(this, session);
    });
    const slower = await authenticatedRuntime(fixture.profile);

    expect(installedCids(faster!)).toEqual([delegation.cid]);
    expect(installedCids(slower)).toEqual([delegation.cid]);
    expect(slower.runtime.granted).toEqual(canonicalizeCapabilities(fixture.hermetic.permissions));
  } finally {
    restores.mockRestore();
    fixture.hermetic.stop();
  }
});

test("migration binds every bindable record when another cannot be bound, and still records the migration", async () => {
  const fixture = await createAuthRuntimeFixture();
  try {
    const good = await fixture.hermetic.mintDelegation();
    // Unsigned bytes suffice: the node checks the signature only on activation.
    const unbindable = await compactDelegationSigning(fixture, { "": [] });
    await writeJsonAtomic(additionalDelegationsPath(fixture.profile), [
      { delegation: unbindable, permissions: [] },
      { delegation: good, permissions: [] },
    ]);

    const first = await authenticatedRuntime(fixture.profile);
    expect(installedCids(first)).toEqual([good.cid]);
    expect(await readJson(bindingMigrationPath(fixture.profile))).toMatchObject({
      bound: [good.cid],
      unbound: [unbindable.cid],
    });
    const records = await readAdditionalDelegations<Record<string, unknown>>(fixture.profile);
    expect(records[0]).not.toHaveProperty("authorityRequest");
    expect(records[1]).toMatchObject({ authorityRequest: { requestId: `migrated:${good.cid}` } });

    const second = await authenticatedRuntime(fixture.profile);
    expect(installedCids(second)).toEqual([good.cid]);
  } finally {
    fixture.hermetic.stop();
  }
});

test("a runtime whose session was rotated after its restore leaves the migration to the new session", async () => {
  const fixture = await createAuthRuntimeFixture();
  const original = TinyCloudNode.prototype.restoreSession;
  const restores = spyOn(TinyCloudNode.prototype, "restoreSession");
  try {
    const rotated = await fixture.hermetic.createRotatedRestorableSession();
    const delegation = await fixture.hermetic.mintDelegationForAudience(
      rotated.verificationMethod.split("#", 1)[0]!,
    );
    // After the stale runtime restores the old session, a writer rotates the
    // session and stores an unbound delegation addressed to the new one.
    let rotatedOnDisk = false;
    restores.mockImplementation(async function (this: TinyCloudNode, session) {
      await original.call(this, session);
      if (rotatedOnDisk) return;
      rotatedOnDisk = true;
      await writeJsonAtomic(sessionPath(fixture.profile), rotated);
      await writeJsonAtomic(additionalDelegationsPath(fixture.profile), [{ delegation, permissions: [] }]);
    });

    await authenticatedRuntime(fixture.profile);
    expect(await readJson(bindingMigrationPath(fixture.profile))).toBeNull();

    const fresh = await authenticatedRuntime(fixture.profile);
    expect(installedCids(fresh)).toEqual([delegation.cid]);
    expect(await readJson(bindingMigrationPath(fixture.profile))).toMatchObject({ bound: [delegation.cid] });
  } finally {
    restores.mockRestore();
    fixture.hermetic.stop();
  }
});

test("stored elements that are not objects install nothing and never block migration or replay", async () => {
  const fixture = await createAuthRuntimeFixture();
  try {
    const delegation = await fixture.hermetic.mintDelegation();
    await writeJsonAtomic(additionalDelegationsPath(fixture.profile), [
      42,
      "not a record",
      null,
      { delegation, permissions: [] },
    ]);

    const first = await authenticatedRuntime(fixture.profile);
    expect(installedCids(first)).toEqual([delegation.cid]);
    expect(await readJson(bindingMigrationPath(fixture.profile))).toMatchObject({ bound: [delegation.cid], unbound: [] });
    const records = await readAdditionalDelegations<unknown>(fixture.profile);
    expect(records.slice(0, 3)).toEqual([42, "not a record", null]);
    expect(records[3]).toMatchObject({ authorityRequest: { requestId: `migrated:${delegation.cid}` } });

    const second = await authenticatedRuntime(fixture.profile);
    expect(installedCids(second)).toEqual([delegation.cid]);
  } finally {
    fixture.hermetic.stop();
  }
});

test("a local sign-in without the profile's stored session never runs the migration", async () => {
  const fixture = await createAuthRuntimeFixture();
  try {
    const delegation = await fixture.hermetic.mintDelegation();
    await rm(sessionPath(fixture.ownerProfile), { force: true });
    await writeJsonAtomic(additionalDelegationsPath(fixture.ownerProfile), [{ delegation, permissions: [] }]);

    const runtime = await createInvocationRuntime({ profile: fixture.ownerProfile });
    if (!runtime.ok) throw new Error(`expected a runtime: ${runtime.error.code}`);
    expect(installedCids(runtime.context)).not.toContain(delegation.cid);
    expect(runtime.context.runtime.warnings).toBeUndefined();
    expect(await readJson(bindingMigrationPath(fixture.ownerProfile))).toBeNull();
    expect(await readAdditionalDelegations(fixture.ownerProfile)).toEqual([JSON.parse(JSON.stringify({
      delegation,
      permissions: [],
    }))]);
  } finally {
    fixture.hermetic.stop();
  }
});

test("a stored CID is published only when it is the CID of the stored authorization", async () => {
  const fixture = await createAuthRuntimeFixture();
  const cidCanary = "TCGRANTCIDSECRETCANARY";
  try {
    const first = await fixture.hermetic.mintDelegation();
    const second = await fixture.hermetic.mintDelegationWithPermissions(
      fixture.hermetic.permissions.filter((permission) => permission.service === "tinycloud.kv"),
    );
    await persistRuntimeDelegations(fixture, [
      // Free text in the CID field, and a well-formed CID of other bytes.
      { ...first, cid: cidCanary, host: "https://elsewhere.example" },
      { ...second, cid: first.cid, host: "https://elsewhere.example" },
    ]);

    const result = await invokeOperation("tinycloud.secrets.get", 1, { profile: fixture.profile }, { name: "KEY" });

    expect(result.status).toBe("authority_required");
    expect(JSON.stringify(result)).not.toContain(first.cid);
    expect(JSON.stringify(result)).not.toContain(cidCanary);
  } finally {
    fixture.hermetic.stop();
  }
});

test("never falls back to a configured profile when the pinned profile disappears", async () => {
  await writeJsonAtomic(profileConfigPath("fallback"), {
    name: "fallback",
    host: "https://node.example",
    chainId: 1,
    spaceName: "secrets",
    did: "did:key:fallback",
    createdAt: "2026-07-14T12:00:00.000Z",
  });
  await writeJsonAtomic(`${home}/.tinycloud/config.json`, { defaultProfile: "fallback" });

  const result = await createInvocationRuntime({ profile: "deleted" });
  expect(result).toEqual({
    ok: false,
    context: {
      profile: "deleted",
      host: "unresolved",
      posture: "unauthenticated",
    },
    error: {
      code: "PROFILE_NOT_FOUND",
      message: 'Profile "deleted" is not available.',
      retryable: false,
    },
  });
});

test("rejects a delegate profile with local owner material before sign-in or runtime execution", async () => {
  await writeJsonAtomic(profileConfigPath("incoherent"), {
    name: "incoherent",
    host: "https://node.example",
    chainId: 1,
    spaceName: "secrets",
    did: "did:key:delegate",
    sessionDid: "did:key:delegate",
    posture: "delegate-session",
    authMethod: "local",
    privateKey: "1".padStart(64, "0"),
    createdAt: "2026-07-14T12:00:00.000Z",
  });
  const signIn = spyOn(TinyCloudNode.prototype, "signIn").mockImplementation(async () => {
    throw new Error("owner sign-in must not be reached");
  });

  try {
    const result = await createInvocationRuntime({ profile: "incoherent" });

    expect(result).toEqual({
      ok: false,
      context: {
        profile: "incoherent",
        host: "unresolved",
        posture: "unauthenticated",
      },
      error: {
        code: "PROFILE_NOT_FOUND",
        message: 'Profile "incoherent" is not available.',
        retryable: false,
      },
    });
    expect(signIn).not.toHaveBeenCalled();
  } finally {
    signIn.mockRestore();
  }
});

async function persistImportedSession(profile: string, expSecs: number): Promise<string> {
  const wasm = new NodeWasmBindings();
  const manager = wasm.createSessionManager();
  const sessionDid = manager.getDID("default");
  const module = await import(new URL("../../node-sdk/src/test-support/compact-delegation.ts", import.meta.url).href) as {
    mintCompactDelegation(options: { audience: string; expSecs: number }): Promise<{
      delegation: { delegationHeader: { Authorization: string }; cid: string };
      ownerDid: string;
      spaceId: string;
    }>;
  };
  const imported = await module.mintCompactDelegation({ audience: sessionDid.split("#", 1)[0]!, expSecs });
  await writeJsonAtomic(profileConfigPath(profile), {
    name: profile,
    host: "https://node.example",
    chainId: 1,
    spaceName: "secrets",
    did: sessionDid,
    sessionDid,
    ownerDid: imported.ownerDid,
    spaceId: imported.spaceId,
    posture: "delegate-session",
    operatorType: "agent",
    authMethod: "openkey",
    createdAt: new Date().toISOString(),
  });
  await writeJsonAtomic(join(profilePath(profile), "key.json"), JSON.parse(manager.jwk("default")!));
  await writeJsonAtomic(sessionPath(profile), {
    delegationHeader: imported.delegation.delegationHeader,
    delegationCid: imported.delegation.cid,
    spaceId: imported.spaceId,
    jwk: JSON.parse(manager.jwk("default")!),
    verificationMethod: sessionDid,
  });
  return sessionDid.split("#", 1)[0]!;
}
test("an expired owner-signed delegate session is a non-retryable AUTH_REQUIRED before any node request", async () => {
  await persistExpiredSignedSession("expired-agent");
  const fetchSpy = spyOn(globalThis, "fetch").mockImplementation(Object.assign(async (): Promise<Response> => {
    throw new Error("an expired session must not reach the node");
  }, { preconnect: globalThis.fetch.preconnect }));
  const expired = {
    code: "AUTH_REQUIRED",
    retryable: false,
  };

  try {
    const runtime = await createInvocationRuntime({ profile: "expired-agent" });
    expect(runtime).toMatchObject({
      ok: false,
      context: { profile: "expired-agent", posture: "delegate-session" },
      error: expired,
    });

    const read = await invokeOperation("tinycloud.secrets.get", 1, { profile: "expired-agent" }, { name: "KEY" });
    expect(read).toMatchObject({ status: "error", error: expired });
    expect(fetchSpy).not.toHaveBeenCalled();
  } finally {
    fetchSpy.mockRestore();
  }
});

// TC-674 regression: fails before the fix
test("an expired imported session returns AUTH_REQUIRED through runtime and operation without a fetch", async () => {
  await persistImportedSession("expired-import", Math.floor(Date.now() / 1000) - 60);
  const fetchSpy = spyOn(globalThis, "fetch").mockImplementation(Object.assign(async (): Promise<Response> => {
    throw new Error("an expired imported session must not reach the node");
  }, { preconnect: globalThis.fetch.preconnect }));
  const expired = {
    code: "AUTH_REQUIRED",
    retryable: false,
  };
  try {
    const runtime = await createInvocationRuntime({ profile: "expired-import" });
    expect(runtime).toMatchObject({ ok: false, error: expired });
    const read = await invokeOperation("tinycloud.secrets.get", 1, { profile: "expired-import" }, { name: "KEY" });
    expect(read).toMatchObject({ status: "error", error: expired });
    expect(fetchSpy).not.toHaveBeenCalled();
  } finally {
    fetchSpy.mockRestore();
  }
});


/** A delegate-session profile whose stored session is a real owner-signed SIWE that has expired. */
async function persistExpiredSignedSession(profile: string): Promise<void> {
  const wasm = new NodeWasmBindings();
  const signer = new PrivateKeySigner("4f3edf983ac636a65a842ce7c78d9aa706d3b113bce036f4d9c5c1b5605dce6f");
  const address = await signer.getAddress();
  const ownerDid = `did:pkh:eip155:1:${address}`;
  const spaceId = wasm.makeSpaceId(address, 1, "secrets");
  const manager = wasm.createSessionManager();
  const jwk = JSON.parse(manager.jwk("default")!);
  const sessionDid = manager.getDID("default");
  const expiresAt = new Date(Date.now() - 3_600_000).toISOString();
  const prepared = wasm.prepareSession({
    abilities: {
      capabilities: { "": ["tinycloud.capabilities/read"] },
      kv: { "vault/secrets/KEY": ["tinycloud.kv/get"] },
    },
    rawAbilities: { [`urn:tinycloud:encryption:${ownerDid}:default`]: ["tinycloud.encryption/decrypt"] },
    address, chainId: 1, domain: "cli.example.test", spaceId, jwk,
    issuedAt: new Date(Date.now() - 7_200_000).toISOString(),
    expirationTime: expiresAt,
  });
  const signature = await signer.signMessage(prepared.siwe);
  await writeJsonAtomic(profileConfigPath(profile), {
    name: profile,
    host: "https://node.example",
    chainId: 1,
    spaceName: "secrets",
    did: sessionDid,
    sessionDid,
    ownerDid,
    spaceId,
    authMethod: "openkey",
    posture: "delegate-session",
    createdAt: "2026-07-14T12:00:00.000Z",
  });
  await writeJsonAtomic(`${profilePath(profile)}/key.json`, jwk);
  await writeJsonAtomic(sessionPath(profile), {
    ...wasm.completeSessionSetup({ ...prepared, signature }),
    jwk, address, chainId: 1, spaceId, verificationMethod: sessionDid,
    siwe: prepared.siwe, signature, ownerDid, expiresAt,
  });
}

function validatedDelegation(
  delegation: StoredRuntimeDelegation,
  effectivePermissions: readonly unknown[],
): Record<string, unknown> {
  if (delegation.host === undefined) throw new Error("expected a validated delegation host");
  return {
    cid: delegation.cid,
    delegation,
    effectivePermissions,
    expiry: delegation.expiry,
    audience: delegation.delegateDID,
    host: delegation.host,
  };
}

async function authenticatedRuntime(profile: string): Promise<RuntimeOperationContext> {
  const runtime = await createInvocationRuntime({ profile });
  if (!runtime.ok) throw new Error(`expected a runtime: ${runtime.error.code}`);
  return runtime.context;
}

function installedCids(context: RuntimeOperationContext): string[] {
  return (context.runtime.node as RuntimeNode).getRuntimePermissionDelegations().map(({ cid }) => cid);
}

/**
 * A compact UCAN for the fixture's session key on `notes` in its space, with
 * the given signed abilities and a placeholder signature.
 */
async function compactDelegationSigning(
  fixture: AuthRuntimeFixture,
  abilities: Record<string, unknown[]>,
): Promise<StoredRuntimeDelegation & { resources: unknown[] }> {
  const encode = (value: unknown) => Buffer.from(JSON.stringify(value)).toString("base64url");
  const space = fixture.hermetic.restorableSession.spaceId;
  const exp = Math.floor(Date.now() / 1000) + 3_600;
  const authorization = [
    encode({ alg: "EdDSA", typ: "JWT" }),
    encode({
      iss: fixture.hermetic.ownerDid,
      aud: fixture.sessionDid,
      exp,
      prf: [],
      att: { [`${space}/kv/notes`]: abilities },
    }),
    "c2lnbmF0dXJl",
  ].join(".");
  const actions = Object.keys(abilities).sort();
  return {
    cid: new TinyCloudNode({ host: fixture.hermetic.host }).computeDelegationCid(authorization),
    delegationHeader: { Authorization: authorization },
    spaceId: space,
    path: "notes",
    actions,
    resources: [{ service: "kv", space, path: "notes", actions }],
    ownerAddress: fixture.hermetic.restorableSession.address as string,
    chainId: fixture.hermetic.restorableSession.chainId as number,
    expiry: new Date(exp * 1000),
    delegateDID: fixture.sessionDid,
  };
}

interface RuntimeNode {
  readonly sessionDid: string;
  getRuntimePermissionDelegations(): readonly StoredRuntimeDelegation[];
}
