import { afterAll, afterEach, beforeEach, expect, mock, setSystemTime, spyOn, test } from "bun:test";
import { mkdtemp, rm } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import {
  NodeWasmBindings,
  PrivateKeySigner,
  siweRuntimeDelegation,
  type PortableDelegation,
  type RuntimeDelegationActivator,
  type TinyCloudNode,
} from "@tinycloud/node-sdk";
import { parseSignedSiweCacao, signLocationRecordV2, type PermissionEntry } from "@tinycloud/sdk-core";
import { SiweMessage } from "@tinycloud/sdk-core";
import { privateKeyToAccount } from "viem/accounts";
import { z } from "zod";

import { canonicalizeCapabilities } from "../authority.js";
import type {
  OperationDefinition,
  RuntimeOperationContext,
} from "../contract.js";
import { createInvocationRuntime } from "../runtime.js";
import { operationSpaceResolver, replayStoredDelegation } from "../delegation-binding.js";
import { invokeOperation } from "../invoke.js";
import { createSafeOperationDiagnostic } from "../redaction.js";
import * as registry from "../registry.js";
import {
  additionalDelegationsPath,
  authRequestsPath,
  profileConfigPath,
  profileStoreMetadataPath,
  readJson,
  readAdditionalDelegations,
  sessionPath,
  withProfileLock,
  writeJsonAtomic,
} from "../state.js";
import * as state from "../state.js";
import {
  createAuthRuntimeFixture,
  type AuthRuntimeFixture,
  type StoredRuntimeDelegation,
} from "../../test-support/auth-runtime.js";
import { lockChildEnv } from "../test-support/lock-children.js";
import { waitForProfileLockProtocol } from "../test-support/profile-lock-protocol.js";

let definitions: readonly OperationDefinition<unknown, unknown>[] = [];

import { authOperationDefinitions } from "./auth.js";

spyOn(registry, "lookupOperation").mockImplementation((operationId, operationVersion) => {
  const matching = definitions.filter((definition) => definition.id === operationId);
  if (matching.length === 0) return { status: "operation_not_found" };
  const definition = matching.find((candidate) => candidate.version === operationVersion);
  return definition === undefined
    ? { status: "operation_version_unsupported", supportedVersions: matching.map((item) => item.version) }
    : { status: "found", definition };
});

let home: string;
let handlerRuns = 0;

beforeEach(async () => {
  home = await mkdtemp(`${tmpdir()}/tinycloud-operations-auth-`);
  process.env.TC_HOME = home;
  definitions = [];
  handlerRuns = 0;
});

afterEach(async () => {
  delete process.env.TC_HOME;
  await rm(home, { recursive: true, force: true });
});

afterAll(() => {
  mock.restore();
});

test("defines exactly the three internal v1 auth operations", () => {
  expect(authOperationDefinitions.map((definition) => [definition.id, definition.version])).toEqual([
    ["tinycloud.auth.capabilities", 1],
    ["tinycloud.auth.request", 1],
    ["tinycloud.auth.import", 1],
  ]);
});

test("auth request accepts no free-form capabilities and calls only a registered planner", async () => {
  const request = requestDefinition();
  expect(request.input.safeParse({ permissions: [capability] }).success).toBe(false);
  expect(request.input.safeParse({ operationId: "tinycloud.test.get", operationVersion: 1 }).success).toBe(false);
  expect(request.input.safeParse({ ...targetInput(), replace: true }).success).toBe(false);

  definitions = [targetDefinition()];
  const outcome = await request.execute(context(), targetInput());

  expect(outcome).toMatchObject({ status: "ok", output: { missing: [capability] } });
  expect(handlerRuns).toBe(0);
});

test("auth request rejects prefix, caveated, and non-array planner hints", async () => {
  const request = requestDefinition();
  for (const planned of [
    [{ ...capability, path: "/" }],
    [{ ...capability, path: "vault/secrets/" }],
    [{ ...capability, caveats: [{ tenant: "one" }] }],
    { not: "an array" },
  ]) {
    definitions = [targetDefinition(planned)];
    const result = await request.execute(context(), targetInput());
    expect(result).toMatchObject({ status: "error", error: { code: "PERMISSION_HINT_INVALID" } });
  }
});

test("auth request reuses equivalent exact requests and persists nothing when authority is satisfied", async () => {
  definitions = [targetDefinition()];
  const request = requestDefinition();
  const first = await request.execute(context(), targetInput());
  const second = await request.execute(context(), targetInput());

  expect(first.status).toBe("ok");
  expect(second.status).toBe("ok");
  if (first.status !== "ok" || second.status !== "ok") throw new Error("expected requests");
  expect(first.output.request?.requestId).toBe(second.output.request?.requestId);

  const satisfied = await request.execute(context([capability]), targetInput());
  expect(satisfied).toEqual({ status: "ok", output: { missing: [] } });
});

test("a stored request is bound to the active profile host and session", async () => {
  definitions = [targetDefinition()];
  const request = requestDefinition();
  const created = await request.execute(context(), targetInput());
  if (created.status !== "ok" || created.output.request === undefined) throw new Error("expected request");

  const oldSession = await request.execute(context([], "did:key:rotated"), {
    requestId: created.output.request.requestId,
  });
  expect(oldSession).toMatchObject({ status: "error", error: { code: "INPUT_INVALID" } });

  const oldHost = await request.execute(context([], "did:key:session", "https://other.example"), {
    requestId: created.output.request.requestId,
  });
  expect(oldHost).toMatchObject({ status: "error", error: { code: "INPUT_INVALID" } });
});

test("a covered stored request is reevaluated and returns no artifact", async () => {
  definitions = [targetDefinition()];
  const request = requestDefinition();
  const created = await request.execute(context(), targetInput());
  if (created.status !== "ok" || created.output.request === undefined) {
    throw new Error("expected a stored request");
  }

  const covered = await request.execute(context([capability]), {
    requestId: created.output.request.requestId,
  });

  expect(covered).toEqual({ status: "ok", output: { missing: [] } });
});

test("a partially covered stored request returns and persists only its exact missing subset", async () => {
  const put = { ...capability, actions: ["tinycloud.kv/put"] };
  definitions = [targetDefinition([capability, put])];
  const request = requestDefinition();
  const created = await request.execute(context(), targetInput());
  if (created.status !== "ok" || created.output.request === undefined) {
    throw new Error("expected a stored request");
  }

  const reevaluated = await request.execute(
    context([capability]),
    { requestId: created.output.request.requestId },
  );

  expect(reevaluated).toMatchObject({
    status: "ok",
    output: { missing: [put], request: { requested: [put] } },
  });
  expect(created.output.request.requested).toEqual([capability, put]);
  const stored = await readAuthRequestRecords("delegate");
  expect(stored.map((entry) => entry.requested)).toEqual([[put]]);
});

test("maps malformed import input through canonical invocation to DELEGATION_ARTIFACT_INVALID", async () => {
  definitions = [importDefinition()];

  const result = await invokeOperation("tinycloud.auth.import", 1, {}, {
    kind: "tinycloud.auth.delegation",
    version: 1,
    requestId: "request-1",
    delegation: { cid: "malformed" },
  });

  expect(result).toMatchObject({
    status: "error",
    error: { code: "DELEGATION_ARTIFACT_INVALID" },
  });
});

test("auth diagnostic policies redact delegation transport and nested target inputs", () => {
  const importCanary = "delegation-proof-token-jwk-canary";
  const requestCanary = "nested-target-input-canary";
  const importer = importDefinition();
  const requester = requestDefinition();
  const importDiagnostic = createSafeOperationDiagnostic(importer, {
    operation: { operationId: importer.id, operationVersion: importer.version },
    context: context().summary,
    input: {
      kind: "tinycloud.auth.delegation",
      delegation: { proof: importCanary, token: importCanary, jwk: importCanary },
    },
  });
  const requestDiagnostic = createSafeOperationDiagnostic(requester, {
    operation: { operationId: requester.id, operationVersion: requester.version },
    context: context().summary,
    input: {
      operationId: "tinycloud.test.get",
      operationVersion: 1,
      input: { credentials: { token: requestCanary } },
    },
  });

  expect(JSON.stringify({ importDiagnostic, requestDiagnostic })).not.toContain(importCanary);
  expect(JSON.stringify({ importDiagnostic, requestDiagnostic })).not.toContain(requestCanary);
});

test("import rejects malformed, host, audience, expiry, session-rotation, and CID-invalid artifacts before persistence", async () => {
  const fixture = await createAuthRuntimeFixture();
  try {
    const runtime = await runtimeContext(fixture.profile);
    const importer = importDefinition();
    const delegation = await fixture.hermetic.mintDelegation();

    expect(importer.input.safeParse({
      ...importArtifact("missing-request", delegation),
      delegation: {},
    }).success).toBe(false);

    const noRequest = await importer.execute(runtime, importArtifact("missing-request", delegation));
    expect(noRequest).toMatchObject({ status: "error", error: { code: "DELEGATION_ARTIFACT_INVALID" } });

    const requestId = await createBoundRequest(runtime, fixture.hermetic.permissions);

    const badHost = await importer.execute(runtime, importArtifact(requestId, {
      ...delegation,
      host: "https://other.example",
    }));
    expect(badHost).toMatchObject({ status: "error", error: { code: "DELEGATION_HOST_MISMATCH" } });

    const badAudience = await importer.execute(runtime, importArtifact(requestId, {
      ...delegation,
      delegateDID: fixture.hermetic.unrelatedAudience,
    }));
    expect(badAudience).toMatchObject({ status: "error", error: { code: "DELEGATION_AUDIENCE_MISMATCH" } });

    const expired = await importer.execute(runtime, importArtifact(requestId, {
      ...delegation,
      expiry: new Date(0),
    }));
    expect(expired).toMatchObject({ status: "error", error: { code: "DELEGATION_EXPIRED" } });

    const rotated = await importer.execute({
      ...runtime,
      summary: { ...runtime.summary, sessionDid: fixture.hermetic.unrelatedAudience },
    }, importArtifact(requestId, delegation));
    expect(rotated).toMatchObject({ status: "error", error: { code: "DELEGATION_AUDIENCE_MISMATCH" } });

    const sdkInvalid = await importer.execute(runtime, importArtifact(requestId, {
      ...delegation,
      cid: `${delegation.cid}-tampered`,
    }));
    expect(sdkInvalid).toMatchObject({ status: "error", error: { code: "DELEGATION_REJECTED" } });
    expect(await readAdditionalDelegations(fixture.profile)).toEqual([]);
  } finally {
    fixture.hermetic.stop();
  }
});
test("request-bound import rejects signed expiry during node activation", async () => {
  const fixture = await createAuthRuntimeFixture();
  try {
    const runtime = await runtimeContext(fixture.profile);
    const requestId = await createBoundRequest(runtime, fixture.hermetic.permissions);
    const delegation = await fixture.hermetic.mintDelegation();
    const signedExpiry = new Date(delegation.expiry).getTime();
    setSystemTime(signedExpiry);
    const result = await importDefinition().execute(
      runtime,
      importArtifact(requestId, {
        ...delegation,
        expiry: new Date(signedExpiry + 60 * 60 * 1000),
      }),
    );

    expect(result).toMatchObject({
      status: "error",
      error: { code: "DELEGATION_EXPIRED" },
    });
    expect(await readAdditionalDelegations(fixture.profile)).toEqual([]);
  } finally {
    setSystemTime();
    fixture.hermetic.stop();
  }
});

test("request-bound import carries the node activation rejection reason", async () => {
  const fixture = await createAuthRuntimeFixture();
  try {
    const runtime = await runtimeContext(fixture.profile);
    const requestId = await createBoundRequest(runtime, fixture.hermetic.permissions);
    const upstreamCanary = "node-activation-response-canary";
    const node = runtime.runtime.node as {
      useRuntimeDelegation(delegation: unknown): Promise<void>;
    };
    // The node's `/delegate` re-activation answers 403, as TinyCloud does when it refuses a delegation.
    node.useRuntimeDelegation = async () => {
      throw Object.assign(
        new Error(`Failed to activate runtime permission delegation: 403 ${upstreamCanary}`),
        { cause: { success: false, status: 403, error: upstreamCanary } },
      );
    };

    const delegation = await fixture.hermetic.mintDelegation();
    const result = await importDefinition().execute(runtime, importArtifact(requestId, delegation));

    expect(result).toMatchObject({
      status: "error",
      error: { code: "DELEGATION_REJECTED", details: { reason: "activation_rejected" } },
    });
    expect(JSON.stringify(result)).not.toContain(upstreamCanary);
    expect(await readAdditionalDelegations(fixture.profile)).toEqual([]);
  } finally {
    fixture.hermetic.stop();
  }
});


test("imports a real signed hostless delegation idempotently and a fresh runtime replays only its signed authority", async () => {
  const fixture = await createAuthRuntimeFixture();
  try {
    const runtime = await runtimeContext(fixture.profile);
    const requestId = await createBoundRequest(runtime, fixture.hermetic.permissions);
    const delegation = await fixture.hermetic.mintDelegation();
    const hostlessDelegation = withoutDelegationHost(delegation);
    expect(hostlessDelegation.host).toBeUndefined();
    const importer = importDefinition();
    const artifact = {
      ...importArtifact(requestId, delegation),
      permissions: [{
        service: "tinycloud.kv",
        path: "display-only",
        actions: ["tinycloud.kv/*"],
      }],
    };

    const hostlessArtifact = {
      ...artifact,
      delegation: hostlessDelegation,
    };
    const first = await importer.execute(runtime, hostlessArtifact);
    const second = await importer.execute(runtime, hostlessArtifact);
    expect(first).toMatchObject({
      status: "ok",
      output: {
        cid: delegation.cid,
        effectivePermissions: canonicalizeCapabilities(fixture.hermetic.permissions),
        host: fixture.hermetic.host,
        activated: true,
        alreadyPresent: false,
      },
    });
    expect(second).toMatchObject({
      status: "ok",
      output: { cid: delegation.cid, activated: true, alreadyPresent: true },
    });
    expect(JSON.stringify(first)).not.toContain(delegation.delegationHeader.Authorization);
    expect(await readAdditionalDelegations(fixture.profile)).toHaveLength(1);

    const fresh = await createInvocationRuntime({ profile: fixture.profile });
    expect(fresh.ok).toBe(true);
    if (!fresh.ok) throw new Error("expected a fresh runtime");
    expect(fresh.context.runtime.granted).toEqual(
      canonicalizeCapabilities(fixture.hermetic.permissions),
    );
  } finally {
    fixture.hermetic.stop();
  }
});

test("a compact import persists its request binding, which replay re-checks", async () => {
  const fixture = await createAuthRuntimeFixture();
  try {
    const runtime = await runtimeContext(fixture.profile);
    const requestId = await createBoundRequest(runtime, fixture.hermetic.permissions);
    const request = (await readAuthRequestRecords(fixture.profile)).find((item) => item.requestId === requestId);
    const delegation = await fixture.hermetic.mintDelegation();
    expect(await importDefinition().execute(runtime, importArtifact(requestId, delegation))).toMatchObject({
      status: "ok",
      output: { alreadyPresent: false },
    });
    const [record] = await readAdditionalDelegations<Record<string, unknown>>(fixture.profile);
    expect(record?.authorityRequest).toEqual({ requestId, requested: request?.requested });
    expect((await runtimeContext(fixture.profile)).runtime.granted)
      .toEqual(canonicalizeCapabilities(fixture.hermetic.permissions));

    const kvOnly = fixture.hermetic.permissions.filter((permission) => permission.service === "tinycloud.kv");
    await writeJsonAtomic(additionalDelegationsPath(fixture.profile), [
      { ...record, authorityRequest: { requestId, requested: kvOnly } },
    ]);
    expect((await runtimeContext(fixture.profile)).runtime.granted).toEqual([]);
  } finally {
    fixture.hermetic.stop();
  }
});

test("a request-bound re-import binds a compact delegation stored without its request", async () => {
  const fixture = await createAuthRuntimeFixture();
  try {
    // The first runtime runs the (empty) profile's binding migration.
    const runtime = await runtimeContext(fixture.profile);
    const requestId = await createBoundRequest(runtime, fixture.hermetic.permissions);
    const delegation = await fixture.hermetic.mintDelegation();
    // As the unbound `tc auth import` route stores it: no request binding.
    await writeJsonAtomic(additionalDelegationsPath(fixture.profile), [{
      delegation,
      permissions: fixture.hermetic.permissions,
    }]);
    expect((await runtimeContext(fixture.profile)).runtime.granted).toEqual([]);

    expect(await importDefinition().execute(runtime, importArtifact(requestId, delegation))).toMatchObject({
      status: "ok",
      output: { cid: delegation.cid, alreadyPresent: true },
    });
    const records = await readAdditionalDelegations<Record<string, unknown>>(fixture.profile);
    expect(records).toHaveLength(1);
    expect(records[0]).toMatchObject({ authorityRequest: { requestId } });
    expect((await runtimeContext(fixture.profile)).runtime.granted)
      .toEqual(canonicalizeCapabilities(fixture.hermetic.permissions));
  } finally {
    fixture.hermetic.stop();
  }
});

test("a request-bound re-import replaces a stored binding replay cannot use and collapses duplicate rows", async () => {
  const fixture = await createAuthRuntimeFixture();
  try {
    const runtime = await runtimeContext(fixture.profile);
    const requestId = await createBoundRequest(runtime, fixture.hermetic.permissions);
    const delegation = await fixture.hermetic.mintDelegation();
    const other = { delegation: { cid: "bafy-unrelated" }, permissions: [] };
    // A binding that parses but grants nothing, and a second row for the CID.
    await writeJsonAtomic(additionalDelegationsPath(fixture.profile), [
      { delegation, permissions: [], authorityRequest: { requestId: "req_empty", requested: [] } },
      other,
      { delegation, permissions: [] },
    ]);
    expect((await runtimeContext(fixture.profile)).runtime.granted).toEqual([]);

    expect(await importDefinition().execute(runtime, importArtifact(requestId, delegation))).toMatchObject({
      status: "ok",
      output: { cid: delegation.cid, alreadyPresent: true },
    });
    const records = await readAdditionalDelegations<Record<string, unknown>>(fixture.profile);
    expect(records).toEqual([
      expect.objectContaining({ authorityRequest: expect.objectContaining({ requestId }) }),
      other,
    ]);
    expect((await runtimeContext(fixture.profile)).runtime.granted)
      .toEqual(canonicalizeCapabilities(fixture.hermetic.permissions));
  } finally {
    fixture.hermetic.stop();
  }
});

test("imports a real signed delegation with an explicit selected profile host", async () => {
  const fixture = await createAuthRuntimeFixture();
  try {
    const runtime = await runtimeContext(fixture.profile);
    const requestId = await createBoundRequest(runtime, fixture.hermetic.permissions);
    const delegation = await fixture.hermetic.mintDelegation();
    const explicitHostDelegation = { ...delegation, host: fixture.hermetic.host };

    const result = await importDefinition().execute(
      runtime,
      importArtifact(requestId, explicitHostDelegation),
    );

    expect(result).toMatchObject({
      status: "ok",
      output: {
        cid: delegation.cid,
        host: fixture.hermetic.host,
        activated: true,
        alreadyPresent: false,
      },
    });
    expect(await readAdditionalDelegations(fixture.profile)).toHaveLength(1);
  } finally {
    fixture.hermetic.stop();
  }
});

test("rejects a real hostless delegation when the stored request substitutes localhost for 127.0.0.1", async () => {
  const fixture = await createAuthRuntimeFixture();
  try {
    const runtime = await runtimeContext(fixture.profile);
    const requestId = await createBoundRequest(runtime, fixture.hermetic.permissions);
    const substitutedHost = fixture.hermetic.host.replace("127.0.0.1", "localhost");
    const requests = await readAuthRequestRecords(fixture.profile);
    await writeJsonAtomic(authRequestsPath(fixture.profile), requests.map((request) =>
      request.requestId === requestId ? { ...request, host: substitutedHost } : request,
    ));

    const node = runtime.runtime.node as {
      useRuntimeDelegation(delegation: unknown): Promise<void>;
    };
    const activate = node.useRuntimeDelegation.bind(node);
    let activationCalls = 0;
    node.useRuntimeDelegation = async (delegation) => {
      activationCalls += 1;
      await activate(delegation);
    };

    const delegation = await fixture.hermetic.mintDelegation();
    const result = await importDefinition().execute(
      runtime,
      importArtifact(requestId, withoutDelegationHost(delegation)),
    );

    expect(result).toMatchObject({
      status: "error",
      error: {
        code: "DELEGATION_HOST_MISMATCH",
        details: { expectedHost: fixture.hermetic.host, artifactHost: substitutedHost },
      },
    });
    expect(activationCalls).toBe(0);
    expect(await readAdditionalDelegations(fixture.profile)).toEqual([]);
  } finally {
    fixture.hermetic.stop();
  }
});

test("imports a real delegation against a minimal public node-sdk request record", async () => {
  const fixture = await createAuthRuntimeFixture();
  try {
    const runtime = await runtimeContext(fixture.profile);
    const requestId = "req_public_shape";
    await writeJsonAtomic(authRequestsPath(fixture.profile), [{
      kind: "tinycloud.auth.request",
      version: 1,
      requestId,
      sessionDid: fixture.sessionDid,
      requested: fixture.hermetic.permissions,
    }]);

    const result = await importDefinition().execute(
      runtime,
      importArtifact(requestId, await fixture.hermetic.mintDelegation()),
    );

    expect(result).toMatchObject({
      status: "ok",
      output: { cid: expect.any(String), activated: true },
    });
  } finally {
    fixture.hermetic.stop();
  }
});

test("imports only delegation authority contained by the exact stored request, including a valid subset", async () => {
  const fixture = await createAuthRuntimeFixture();
  try {
    const runtime = await runtimeContext(fixture.profile);
    const importer = importDefinition();
    const kvOnly = fixture.hermetic.permissions.filter((permission) =>
      permission.service === "tinycloud.kv",
    );
    const narrowRequest = await createBoundRequest(runtime, kvOnly);
    const broaderDelegation = await fixture.hermetic.mintDelegation();

    const broader = await importer.execute(runtime, importArtifact(narrowRequest, broaderDelegation));
    expect(broader).toMatchObject({ status: "error", error: { code: "DELEGATION_REJECTED" } });
    expect(await readAdditionalDelegations(fixture.profile)).toEqual([]);

    const fullRequest = await createBoundRequest(runtime, fixture.hermetic.permissions);
    const subsetDelegation = await fixture.hermetic.mintDelegationWithPermissions([...kvOnly]);
    const subset = await importer.execute(runtime, importArtifact(fullRequest, subsetDelegation));
    expect(subset).toMatchObject({
      status: "ok",
      output: {
        cid: subsetDelegation.cid,
        effectivePermissions: canonicalizeCapabilities(kvOnly),
        host: fixture.hermetic.host,
      },
    });
  } finally {
    fixture.hermetic.stop();
  }
});

test("expired signed-login import is refused before contacting the node", async () => {
  const fixture = ownerAuthFixture(await createAuthRuntimeFixture());
  try {
    const runtime = await runtimeContext(fixture.profile);
    const delegation = await signedLoginDelegation(fixture, runtime);
    const requestId = await storeLegacyRequest(fixture, [{
      service: "tinycloud.kv",
      space: fixture.hermetic.ownerRestorableSession.spaceId,
      path: "agents/demo/settings",
      actions: ["tinycloud.kv/get"],
    }]);
    const install = spyOn(runtime.runtime.node as RuntimeDelegationActivator, "useRuntimeDelegation");
    try {
      setSystemTime(delegation.expiry.getTime() + 1);
      const result = await importDefinition().execute(runtime, importArtifact(requestId, delegation));
      expect(result).toMatchObject({ status: "error", error: { code: "DELEGATION_EXPIRED" } });
      expect(install).not.toHaveBeenCalled();
      expect(await readAdditionalDelegations(fixture.profile)).toEqual([]);
    } finally {
      install.mockRestore();
    }
  } finally {
    setSystemTime();
    fixture.hermetic.stop();
  }
});

test("a SIWE delegation replays under every request binding import accepts", async () => {
  const source = await createAuthRuntimeFixture();
  const fixture = ownerAuthFixture(source);
  try {
    const runtime = await runtimeContext(fixture.profile);
    const space = fixture.hermetic.ownerRestorableSession.spaceId;
    const delegation = await signedLoginDelegation(fixture, runtime);
    for (const requested of [
      { path: "agents/", actions: ["tinycloud.kv/get"] },
      { path: "agents/demo/settings", actions: ["tinycloud.kv/*"] },
      { path: "agents/demo/settings", actions: ["tinycloud.kv/get"] },
      { path: "agents/", actions: ["tinycloud.kv/get", "tinycloud.kv/list"] },
    ]) {
      await writeJsonAtomic(additionalDelegationsPath(fixture.profile), []);
      const requestId = await storeLegacyRequest(fixture, [{ service: "tinycloud.kv", space, ...requested }]);
      expect(await importDefinition().execute(runtime, importArtifact(requestId, delegation))).toMatchObject({
        status: "ok",
        output: { alreadyPresent: false },
      });
      // What import persisted, the next runtime installs.
      expect((await runtimeContext(fixture.profile)).runtime.granted).toContainEqual(SIGNED_LOGIN_GRANT);
    }
  } finally {
    fixture.hermetic.stop();
  }
});

test("a request-bound re-import binds a SIWE delegation stored without its request", async () => {
  const source = await createAuthRuntimeFixture();
  const fixture = ownerAuthFixture(source);
  try {
    const runtime = await runtimeContext(fixture.profile);
    const space = fixture.hermetic.ownerRestorableSession.spaceId;
    const delegation = await signedLoginDelegation(fixture, runtime);
    // As the legacy `tc auth import` route stores it: no request binding.
    await writeJsonAtomic(additionalDelegationsPath(fixture.profile), [{
      delegation: JSON.parse(JSON.stringify(delegation)),
      permissions: [SIGNED_LOGIN_GRANT],
    }]);
    expect((await runtimeContext(fixture.profile)).runtime.granted).not.toContainEqual(SIGNED_LOGIN_GRANT);

    const requestId = await storeLegacyRequest(fixture, [{
      service: "tinycloud.kv",
      space,
      path: "agents/demo/settings",
      actions: ["tinycloud.kv/get"],
    }]);
    expect(await importDefinition().execute(runtime, importArtifact(requestId, delegation))).toMatchObject({
      status: "ok",
      output: { cid: delegation.cid, alreadyPresent: true },
    });
    const records = await readAdditionalDelegations<Record<string, unknown>>(fixture.profile);
    expect(records).toHaveLength(1);
    expect(records[0]).toMatchObject({ authorityRequest: { requestId } });
    expect((await runtimeContext(fixture.profile)).runtime.granted).toContainEqual(SIGNED_LOGIN_GRANT);
  } finally {
    fixture.hermetic.stop();
  }
});

/** Canonical DAG-CBOR for the strings, small integers, byte strings, arrays and maps a CACAO holds. */
function canonicalCbor(value: unknown): Buffer {
  const head = (major: number, length: number): Buffer => {
    if (length < 24) return Buffer.from([(major << 5) | length]);
    if (length < 0x100) return Buffer.from([(major << 5) | 24, length]);
    const bytes = Buffer.alloc(length < 0x10000 ? 3 : 5);
    bytes[0] = (major << 5) | (length < 0x10000 ? 25 : 26);
    if (length < 0x10000) bytes.writeUInt16BE(length, 1); else bytes.writeUInt32BE(length, 1);
    return bytes;
  };
  if (typeof value === "number") return head(0, value);
  if (typeof value === "string") {
    const bytes = Buffer.from(value, "utf8");
    return Buffer.concat([head(3, bytes.length), bytes]);
  }
  if (value instanceof Uint8Array) return Buffer.concat([head(2, value.length), value]);
  if (Array.isArray(value)) return Buffer.concat([head(4, value.length), ...value.map(canonicalCbor)]);
  if (typeof value !== "object" || value === null) throw new Error("Unsupported CBOR value.");
  const entries = Object.entries(value).sort(([left], [right]) =>
    left.length - right.length || (left < right ? -1 : left > right ? 1 : 0));
  return Buffer.concat([head(5, entries.length), ...entries.flatMap(([key, item]) => [canonicalCbor(key), canonicalCbor(item)])]);
}

/** An owner-signed renewal lease on `cid` for a renewer, in the shape OpenKey returns with an approval (TC-4600). */
async function ownerRenewal(ownerPrivateKey: string, cid: string) {
  const owner = privateKeyToAccount(`0x${ownerPrivateKey.replace(/^0x/, "")}`);
  const renewerDid = "did:key:z6MkhaXgBZDvotDkL5257faiztiGiC2QtKLGpbnnEGta2doK";
  const target = `urn:cid:${cid}`;
  const recap = JSON.stringify({ att: { [target]: { "tinycloud.delegation/renew": [{}] } }, prf: [] });
  const issuedAt = new Date(Date.now() - 1000).toISOString();
  const expirationTime = new Date(Math.floor((Date.now() + 30 * 86_400_000) / 1000) * 1000).toISOString();
  const statement = `I further authorize the stated URI to perform the following actions on my behalf: (1) 'tinycloud.delegation': 'renew' for '${target}'.`;
  const resources = [`urn:recap:${Buffer.from(recap).toString("base64url")}`];
  const message = new SiweMessage({ domain: "openkey.test", address: owner.address, uri: renewerDid, version: "1", chainId: 1,
    nonce: "tc4600lease", issuedAt, expirationTime, statement, resources }).prepareMessage();
  const signature = await owner.signMessage({ message });
  const leaseAuthorization = canonicalCbor({
    h: { t: "eip4361" },
    p: { domain: "openkey.test", iss: `did:pkh:eip155:1:${owner.address}`, aud: renewerDid, version: 1, nonce: "tc4600lease",
      iat: issuedAt, exp: expirationTime, statement, resources },
    s: { t: "eip191", s: new Uint8Array(Buffer.from(signature.slice(2), "hex")) },
  }).toString("base64url");
  const lease = await parseSignedSiweCacao(leaseAuthorization);
  return {
    version: 1 as const,
    approvedLeaseLifetimeSeconds: 30 * 86_400,
    approvedAt: new Date().toISOString(),
    receipt: {
      originalCid: cid,
      leaseCid: lease.cid,
      leaseAuthorization,
      leaseExpiresAt: new Date(lease.expiresAt!).toISOString(),
      leaseGeneration: 1,
      nodeIdentity: { nodeDid: renewerDid, renewerDid, renewerPublicKey: "A".repeat(43), renewerEpoch: 0 },
    },
  };
}

test("import stores an owner renewal lease on exactly the imported grant, and refuses a lease on another grant", async () => {
  const fixture = ownerAuthFixture(await createAuthRuntimeFixture());
  try {
    const runtime = await runtimeContext(fixture.profile);
    const delegation = await signedLoginDelegation(fixture, runtime);
    const other = await signedLoginDelegation(fixture, runtime);
    const requested = [{
      service: "tinycloud.kv",
      space: fixture.hermetic.ownerRestorableSession.spaceId,
      path: "agents/demo/settings",
      actions: ["tinycloud.kv/get"],
    }];
    const foreign = await ownerRenewal(fixture.hermetic.ownerPrivateKey, other.cid);
    const refused = await importDefinition().execute(runtime, {
      ...importArtifact(await storeLegacyRequest(fixture, requested), delegation),
      renewal: { ...foreign, receipt: { ...foreign.receipt, originalCid: delegation.cid } },
    });
    expect(refused).toMatchObject({ status: "error", error: { code: "DELEGATION_ARTIFACT_INVALID" } });
    expect(await readAdditionalDelegations(fixture.profile)).toEqual([]);

    const renewal = await ownerRenewal(fixture.hermetic.ownerPrivateKey, delegation.cid);
    const imported = await importDefinition().execute(runtime, {
      ...importArtifact(await storeLegacyRequest(fixture, requested), delegation),
      renewal,
    });
    expect(imported).toMatchObject({ status: "ok", output: { cid: delegation.cid } });
    const records = await readAdditionalDelegations<Record<string, unknown>>(fixture.profile);
    expect(records).toHaveLength(1);
    expect(records[0]!.renewal).toEqual(renewal);
    // While the grant's signed term lasts, the lease changes nothing: the next runtime installs it as usual.
    expect((await runtimeContext(fixture.profile)).runtime.granted).toContainEqual(SIGNED_LOGIN_GRANT);
    // Past it, the grant is installed only through a node-verified renewal; a runtime that cannot verify one leaves it
    // expired, without reporting the stored grant as broken.
    const install = spyOn(runtime.runtime.node as RuntimeDelegationActivator, "useRuntimeDelegation");
    try {
      setSystemTime(delegation.expiry.getTime() + 1000);
      expect(await replayStoredDelegation(runtime.runtime.node as RuntimeDelegationActivator, records[0], {
        host: fixture.hermetic.host,
        resolveSpace: operationSpaceResolver(runtime.runtime.node, runtime.summary.space),
      })).toEqual({ status: "not-replayed" });
      expect(install).not.toHaveBeenCalled();
    } finally {
      install.mockRestore();
    }
  } finally {
    setSystemTime();
    fixture.hermetic.stop();
  }
});

test("rejects a stored request whose profile does not match the selected profile", async () => {
  const fixture = await createAuthRuntimeFixture();
  try {
    const runtime = await runtimeContext(fixture.profile);
    const requestId = await createBoundRequest(runtime, fixture.hermetic.permissions);
    const requests = await readAuthRequestRecords(fixture.profile);
    await writeJsonAtomic(authRequestsPath(fixture.profile), requests.map((request) =>
      request.requestId === requestId ? { ...request, profile: "other-profile" } : request,
    ));

    const result = await importDefinition().execute(
      runtime,
      importArtifact(requestId, await fixture.hermetic.mintDelegation()),
    );
    expect(result).toMatchObject({ status: "error", error: { code: "DELEGATION_ARTIFACT_INVALID" } });
    expect(await readAdditionalDelegations(fixture.profile)).toEqual([]);
  } finally {
    fixture.hermetic.stop();
  }
});

test("rechecks real on-disk session rotation before reporting import success", async () => {
  const fixture = await createAuthRuntimeFixture();
  try {
    const runtime = await runtimeContext(fixture.profile);
    const requestId = await createBoundRequest(runtime, fixture.hermetic.permissions);
    const node = runtime.runtime.node as {
      useRuntimeDelegation(delegation: unknown): Promise<void>;
    };
    const activate = node.useRuntimeDelegation.bind(node);
    node.useRuntimeDelegation = async (delegation) => {
      await activate(delegation);
      await writeJsonAtomic(sessionPath(fixture.profile), {
        ...fixture.hermetic.restorableSession,
        verificationMethod: fixture.hermetic.unrelatedAudience,
      });
    };

    const result = await importDefinition().execute(
      runtime,
      importArtifact(requestId, await fixture.hermetic.mintDelegation()),
    );

    expect(result).toMatchObject({
      status: "error",
      error: { code: "DELEGATION_AUDIENCE_MISMATCH" },
    });
    expect(await readAdditionalDelegations(fixture.profile)).toEqual([]);
  } finally {
    fixture.hermetic.stop();
  }
});

test("serializes an independently queued session writer after import and refuses the rotated replay", async () => {
  const fixture = await createAuthRuntimeFixture();
  let releaseActivation!: () => void;
  const gate = new Promise<void>((resolve) => { releaseActivation = resolve; });
  let importing: Promise<unknown> | undefined;
  let writerFinished: Promise<[number, string, string]> | undefined;
  try {
    const runtime = await runtimeContext(fixture.profile);
    const requestId = await createBoundRequest(runtime, fixture.hermetic.permissions);
    const delegation = await fixture.hermetic.mintDelegation();
    const node = runtime.runtime.node as TinyCloudNode;
    const activate = node.useRuntimeDelegation.bind(node);
    let activationStarted!: () => void;
    const started = new Promise<void>((resolve) => { activationStarted = resolve; });
    node.useRuntimeDelegation = async (...args: Parameters<TinyCloudNode["useRuntimeDelegation"]>) => {
      activationStarted();
      await gate;
      await activate(...args);
    };
    importing = importDefinition().execute(runtime, importArtifact(requestId, delegation));
    await started;

    const contended = join(home, "import-writer-contended");
    const writer = Bun.spawn([
      process.execPath,
      "--preload", new URL("../../test-support/test-bootstrap.mjs", import.meta.url).pathname,
      "--eval", `
        import { exitWithParent } from ${JSON.stringify(new URL("../test-support/parent-watch.mjs", import.meta.url).href)};
        import { PROFILE_LOCK_HELPER_DEADLINE_MS } from ${JSON.stringify(new URL("../test-support/profile-lock-protocol.ts", import.meta.url).href)};
        import { withProfileLock, readAdditionalDelegations, sessionPath, writeJsonAtomic }
          from ${JSON.stringify(new URL("../state.ts", import.meta.url).href)};
        globalThis.fetch = () => { throw new Error("The local profile writer cannot use the network"); };
        exitWithParent(PROFILE_LOCK_HELPER_DEADLINE_MS);
        const profile = process.env.TC_TEST_WRITER_PROFILE;
        await withProfileLock(profile, async () => {
          const records = await readAdditionalDelegations(profile);
          await writeJsonAtomic(sessionPath(profile), JSON.parse(process.env.TC_TEST_WRITER_SESSION));
          process.stdout.write(JSON.stringify(records.map((record) => record.delegation.cid)) + "\\n");
        });
      `,
    ], {
      env: {
        ...lockChildEnv(home),
        HOME: home,
        USERPROFILE: home,
        TC_TEST_PROFILE_LOCK_CONTENTION_SIGNAL_PATH: contended,
        TC_TEST_WRITER_PROFILE: fixture.profile,
        TC_TEST_WRITER_SESSION: JSON.stringify({
          ...fixture.hermetic.restorableSession,
          verificationMethod: fixture.hermetic.unrelatedAudience,
        }),
      },
      stdin: "ignore", stdout: "pipe", stderr: "pipe",
    });
    writerFinished = Promise.all([
      writer.exited, new Response(writer.stdout).text(), new Response(writer.stderr).text(),
    ]);
    const writerExited = new AbortController();
    void writer.exited.then(() => writerExited.abort());
    try {
      await waitForProfileLockProtocol(
        contended, "the independent session writer reaching the held import lock", undefined, writerExited.signal,
      );
    } catch (error) {
      releaseActivation();
      const [exit, stdout, stderr] = await writerFinished;
      throw new Error(`Profile writer exited ${exit} before contention: ${stderr || stdout}`, { cause: error });
    }
    releaseActivation();

    expect(await importing).toMatchObject({
      status: "ok", output: { cid: delegation.cid, activated: true },
    });
    const [exit, stdout, stderr] = await writerFinished;
    expect(exit, stderr).toBe(0);
    expect(JSON.parse(stdout)).toContain(delegation.cid);
    expect(node.getRuntimePermissionDelegations()).toContainEqual(expect.objectContaining({ cid: delegation.cid }));
    const stored = await readAdditionalDelegations(fixture.profile);
    const beforeReplay = fixture.hermetic.requests();
    expect(await importDefinition().execute(runtime, importArtifact(requestId, delegation))).toMatchObject({
      status: "error", error: { code: "DELEGATION_AUDIENCE_MISMATCH" },
    });
    expect(await readAdditionalDelegations(fixture.profile)).toEqual(stored);
    expect(fixture.hermetic.requests()).toEqual(beforeReplay);
  } finally {
    releaseActivation();
    await Promise.allSettled([importing, writerFinished]);
    fixture.hermetic.stop();
  }
});

test("serializes concurrent same-CID imports and reports accurate idempotency", async () => {
  const fixture = await createAuthRuntimeFixture();
  try {
    const runtime = await runtimeContext(fixture.profile);
    const requestId = await createBoundRequest(runtime, fixture.hermetic.permissions);
    const artifact = importArtifact(requestId, await fixture.hermetic.mintDelegation());
    const [first, second] = await Promise.all([
      importDefinition().execute(runtime, artifact),
      importDefinition().execute(runtime, artifact),
    ]);

    expect([first, second].map((result) => result.status)).toEqual(["ok", "ok"]);
    const alreadyPresent = [first, second].map((result) =>
      result.status === "ok" ? result.output.alreadyPresent : undefined,
    ).sort();
    expect(alreadyPresent).toEqual([false, true]);
    expect(await readAdditionalDelegations(fixture.profile)).toHaveLength(1);
  } finally {
    fixture.hermetic.stop();
  }
});

test("does not report a persistence failure as a delegation rejection", async () => {
  const fixture = await createAuthRuntimeFixture();
  try {
    const runtime = await runtimeContext(fixture.profile);
    const requestId = await createBoundRequest(runtime, fixture.hermetic.permissions);
    await writeJsonAtomic(
      profileStoreMetadataPath(fixture.profile, "additional-delegations"),
      { formatVersion: 2 },
    );

    const result = await importDefinition().execute(
      runtime,
      importArtifact(requestId, await fixture.hermetic.mintDelegation()),
    );

    expect(result).toMatchObject({ status: "error", error: { code: "INTERNAL_ERROR" } });
  } finally {
    fixture.hermetic.stop();
  }
});

const capability = {
  service: "tinycloud.kv",
  space: "secrets",
  path: "vault/secrets/API_KEY",
  actions: ["tinycloud.kv/get"],
};

function context(
  granted: readonly typeof capability[] = [],
  sessionDid = "did:key:session",
  host = "https://node.example",
): RuntimeOperationContext {
  return {
    summary: {
      profile: "delegate",
      host,
      posture: "delegate-session",
      operatorType: "agent",
      sessionDid,
      ownerDid: "did:key:owner",
    },
    runtime: { node: {}, granted },
  };
}

function targetInput() {
  return { operationId: "tinycloud.test.get", operationVersion: 1, input: { name: "API_KEY" } };
}

function targetDefinition(
  planned: unknown = [capability],
): OperationDefinition<unknown, unknown> {
  return {
    id: "tinycloud.test.get",
    version: 1,
    title: "Test operation",
    description: "Test operation",
    input: z.object({ name: z.string() }),
    output: z.object({ value: z.string() }),
    effects: ["read"],
    runtime: "authenticated",
    postures: ["delegate-session"],
    exposure: {
      cli: { status: "required" },
      mcp: { status: "required" },
      skill: { status: "required" },
      docs: { status: "required" },
    },
    sensitivity: { input: [], output: [] },
    authority: async () => planned as never,
    execute: async () => {
      handlerRuns += 1;
      return { status: "ok", output: { value: "unreachable" } };
    },
  };
}

async function runtimeContext(profile: string): Promise<RuntimeOperationContext> {
  const runtime = await createInvocationRuntime({ profile });
  if (!runtime.ok) throw new Error(`expected runtime: ${runtime.error.code}`);
  return runtime.context;
}

async function createBoundRequest(
  runtime: RuntimeOperationContext,
  permissions: readonly PermissionEntry[],
): Promise<string> {
  definitions = [targetDefinition(permissions)];
  const result = await requestDefinition().execute(runtime, targetInput());
  if (result.status !== "ok" || result.output.request === undefined) {
    throw new Error("expected a request-bound delegation artifact");
  }
  return result.output.request.requestId;
}

function requestDefinition(): OperationDefinition<any, any> {
  const definition = authOperationDefinitions.find((item) => item.id === "tinycloud.auth.request");
  if (definition === undefined) throw new Error("auth request definition missing");
  return definition;
}

function importDefinition(): OperationDefinition<any, any> {
  const definition = authOperationDefinitions.find((item) => item.id === "tinycloud.auth.import");
  if (definition === undefined) throw new Error("auth import definition missing");
  return definition;
}

function importArtifact(requestId: string, delegation: StoredRuntimeDelegation) {
  return {
    kind: "tinycloud.auth.delegation" as const,
    version: 1 as const,
    requestId,
    delegation,
  };
}

function withoutDelegationHost(delegation: StoredRuntimeDelegation): StoredRuntimeDelegation {
  const hostless = { ...delegation };
  delete (hostless as { host?: string }).host;
  return hostless;
}

async function readAuthRequestRecords(profile: string): Promise<Record<string, unknown>[]> {
  const records = await readJson<unknown>(authRequestsPath(profile));
  if (!Array.isArray(records)) throw new Error("expected authority request records");
  return records as Record<string, unknown>[];
}

const SIGNED_LOGIN_GRANT = expect.objectContaining({
  service: "tinycloud.kv",
  path: "agents/demo/settings",
  actions: ["tinycloud.kv/get"],
});

/** Use the signer and session belonging to the same owner, as hosted approval does. */
function ownerAuthFixture(fixture: AuthRuntimeFixture): AuthRuntimeFixture {
  return {
    ...fixture,
    profile: fixture.ownerProfile,
    sessionDid: fixture.hermetic.ownerRestorableSession.verificationMethod.split("#", 1)[0]!,
  };
}

/** An OpenKey-style signed-login (CACAO) delegation of `get` on agents/demo/settings. */
async function signedLoginDelegation(
  fixture: AuthRuntimeFixture,
  runtime: RuntimeOperationContext,
): Promise<PortableDelegation> {
  const wasm = new NodeWasmBindings();
  const signer = new PrivateKeySigner(fixture.hermetic.ownerPrivateKey);
  const address = await signer.getAddress();
  const issuedAt = new Date();
  const prepared = wasm.prepareSession({
    abilities: { kv: { "agents/demo/settings": ["tinycloud.kv/get"] } },
    address,
    chainId: 1,
    domain: "openkey.test",
    issuedAt: issuedAt.toISOString(),
    expirationTime: new Date(issuedAt.getTime() + 60 * 60_000).toISOString(),
    spaceId: fixture.hermetic.ownerRestorableSession.spaceId,
    jwk: fixture.hermetic.ownerRestorableSession.jwk as object,
  });
  const signature = await signer.signMessage(prepared.siwe);
  const session = wasm.completeSessionSetup({ ...prepared, signature });
  return siweRuntimeDelegation(runtime.runtime.node as RuntimeDelegationActivator, {
    authorization: session.delegationHeader.Authorization,
    cid: session.delegationCid,
    spaceId: prepared.spaceId,
    ownerAddress: address,
    chainId: 1,
    siwe: prepared.siwe,
    signature,
    host: fixture.hermetic.host,
  });
}

/** Store a request record in the minimal public shape import also accepts. */
async function storeLegacyRequest(
  fixture: AuthRuntimeFixture,
  requested: PermissionEntry[],
): Promise<string> {
  const requestId = `req_${requested.map((entry) => entry.path + entry.actions.join("+")).join("_")}`;
  await writeJsonAtomic(authRequestsPath(fixture.profile), [{
    kind: "tinycloud.auth.request",
    version: 1,
    requestId,
    sessionDid: fixture.sessionDid,
    requested,
  }]);
  return requestId;
}

test("a verified full-resource registry accepts a grant's current data host while preserving the original request/profile hint", async () => {
  const fixture = await createAuthRuntimeFixture({ secretPayloadValue: "tc2481-host-cutover-dummy" });
  let proxy: ReturnType<typeof Bun.serve> | undefined;
  let registryServer: ReturnType<typeof Bun.serve> | undefined;
  try {
    const { nodeId } = await (await fetch(`${fixture.hermetic.host}/info`)).json() as { nodeId: string };
    proxy = Bun.serve({ hostname: "127.0.0.1", port: 0, fetch(request) {
      const url = new URL(request.url);
      if (url.pathname === "/.well-known/tinycloud/node-keys") {
        return Response.json({ nodeDid: nodeId, shareInvitationPublicKey: "A".repeat(43) });
      }
      return fetch(new Request(`${fixture.hermetic.host}${url.pathname}${url.search}`, request));
    } });
    const signer = new PrivateKeySigner(fixture.hermetic.ownerPrivateKey);
    let record = await signLocationRecordV2({
      version: 2, subject: fixture.hermetic.ownerDid,
      nodes: [{ did: nodeId, url: proxy.url.origin }],
      spaces: [{ space: fixture.hermetic.restorableSession.spaceId, nodes: [{ did: nodeId, mode: "read-write" }] }],
      encryptionNode: nodeId, updated_at: new Date().toISOString(), sequence: 0,
    }, { type: "did:pkh", signMessage: (message) => signer.signMessage(message) });
    registryServer = Bun.serve({ hostname: "127.0.0.1", port: 0, fetch: () => Response.json({ record }) });
    const profile = await readJson<Record<string, unknown>>(profileConfigPath(fixture.profile));
    await writeJsonAtomic(profileConfigPath(fixture.profile), {
      ...profile, tinycloudRegistryUrl: registryServer.url.origin,
    });
    const runtime = await runtimeContext(fixture.profile);
    const requestId = await createBoundRequest(runtime, fixture.hermetic.permissions);
    const delegation = { ...await fixture.hermetic.mintDelegation(), host: proxy.url.origin };
    const result = await importDefinition().execute(runtime, importArtifact(requestId, delegation));
    expect(result).toMatchObject({ status: "ok", output: { cid: delegation.cid, activated: true } });
    expect(await (runtime.runtime.node as TinyCloudNode).readSecret({ space: fixture.hermetic.restorableSession.spaceId, name: "HERMETIC_DELEGATION_CANARY" })).toMatchObject({
      status: "ok", value: "tc2481-host-cutover-dummy",
    });
    expect((await readJson<Record<string, unknown>>(profileConfigPath(fixture.profile)))?.host).toBe(fixture.hermetic.host);
    expect((await readAuthRequestRecords(fixture.profile)).find((entry) => entry.requestId === requestId)?.host).toBe(fixture.hermetic.host);
    // A registered owner/encryption node alone cannot substitute for data membership.
    const stored = await readAdditionalDelegations(fixture.profile);
    record = await signLocationRecordV2({
      version: 2, subject: record.subject, nodes: record.nodes, spaces: [],
      encryptionNode: record.encryptionNode, sequence: 1, updated_at: new Date().toISOString(),
    }, { type: "did:pkh", signMessage: (message) => signer.signMessage(message) });
    expect(await importDefinition().execute(runtime, importArtifact(requestId, delegation))).toMatchObject({
      status: "error", error: { code: "NODE_NOT_FOUND" },
    });
    expect(await readAdditionalDelegations(fixture.profile)).toEqual(stored);
  } finally {
    registryServer?.stop(true);
    proxy?.stop(true);
    fixture.hermetic.stop();
  }
});

test("a held-lock import uses its captured signed-login proof despite caller mutation during local reads", async () => {
  const fixture = ownerAuthFixture(await createAuthRuntimeFixture());
  let releaseRead!: () => void;
  const released = new Promise<void>((resolve) => { releaseRead = resolve; });
  let announceRead!: () => void;
  const entered = new Promise<void>((resolve) => { announceRead = resolve; });
  let readSession: { mockRestore(): void } | undefined;
  let proxy: ReturnType<typeof Bun.serve> | undefined;
  let registryServer: ReturnType<typeof Bun.serve> | undefined;
  let importing: Promise<unknown> | undefined;
  try {
    const profile = await readJson<Record<string, unknown>>(profileConfigPath(fixture.profile));
    if (!profile) throw new Error("The signed-login session profile is missing");
    delete profile.privateKey;
    const { nodeId } = await (await fetch(`${fixture.hermetic.host}/info`)).json() as { nodeId: string };
    proxy = Bun.serve({ hostname: "127.0.0.1", port: 0, fetch(request) {
      const url = new URL(request.url);
      if (url.pathname === "/.well-known/tinycloud/node-keys") {
        return Response.json({ nodeDid: nodeId, shareInvitationPublicKey: "A".repeat(43) });
      }
      return fetch(new Request(`${fixture.hermetic.host}${url.pathname}${url.search}`, request));
    } });
    const signer = new PrivateKeySigner(fixture.hermetic.ownerPrivateKey);
    const ownerAddress = await signer.getAddress();
    const record = await signLocationRecordV2({
      version: 2, subject: fixture.hermetic.ownerDid,
      nodes: [{ did: nodeId, url: proxy.url.origin }],
      spaces: [{ space: fixture.hermetic.ownerRestorableSession.spaceId, nodes: [{ did: nodeId, mode: "read-write" }] }],
      encryptionNode: nodeId, updated_at: new Date().toISOString(), sequence: 0,
    }, { type: "did:pkh", signMessage: (message) => signer.signMessage(message) });
    registryServer = Bun.serve({ hostname: "127.0.0.1", port: 0, fetch: () => Response.json({ record }) });
    await writeJsonAtomic(profileConfigPath(fixture.profile), {
      ...profile, posture: "delegate-session", operatorType: "agent", authMethod: "openkey",
      tinycloudRegistryUrl: registryServer.url.origin,
    });
    const runtime = await runtimeContext(fixture.profile);
    const requested: PermissionEntry = {
      service: "tinycloud.kv",
      space: fixture.hermetic.ownerRestorableSession.spaceId,
      path: "agents/demo/settings",
      actions: ["tinycloud.kv/get"],
    };
    const requestId = await createBoundRequest(runtime, [requested]);
    const delegation = await signedLoginDelegation(fixture, runtime);
    const authorization = delegation.delegationHeader.Authorization;
    const expiry = delegation.expiry.getTime();
    const proof = { ...delegation.siweProof! };
    const originalReadSession = state.readSession;
    let paused = false;
    readSession = spyOn(state, "readSession").mockImplementation(async <T extends object = Record<string, unknown>>(profile: string) => {
      const session = await originalReadSession<T>(profile);
      if (!paused) {
        paused = true;
        announceRead();
        await released;
      }
      return session;
    });
    importing = withProfileLock(fixture.profile, async () => {
      const result = await importDefinition().execute(runtime, importArtifact(requestId, delegation));
      expect(await state.createProfileRegistryCacheStore(fixture.profile).get(ownerAddress)).toMatchObject({
        ownerKey: ownerAddress, sequence: record.sequence,
      });
      return result;
    });
    await entered;
    delegation.expiry.setTime(0);
    delegation.delegationHeader.Authorization = "caller-mutated-authorization";
    delegation.siweProof!.siwe = "caller-mutated-siwe";
    delegation.siweProof!.signature = "0x00";
    releaseRead();

    expect(await importing).toMatchObject({
      status: "ok",
      output: { cid: delegation.cid, activated: true, expiry: new Date(expiry).toISOString() },
    });
    expect(await readAdditionalDelegations(fixture.profile)).toMatchObject([{
      delegation: {
        cid: delegation.cid,
        delegationHeader: { Authorization: authorization },
        siweProof: proof,
        expiry: new Date(expiry).toISOString(),
      },
      permissions: [requested],
    }]);
    expect((runtime.runtime.node as TinyCloudNode).getRuntimePermissionDelegations()).toMatchObject([{
      cid: delegation.cid,
      delegationHeader: { Authorization: authorization },
      expiry: new Date(expiry),
    }]);
  } finally {
    releaseRead();
    await Promise.allSettled([importing]);
    readSession?.mockRestore();
    registryServer?.stop(true);
    proxy?.stop(true);
    fixture.hermetic.stop();
  }
});

test("a native activation refusal restores the prior same-CID binding and audit metadata", async () => {
  const fixture = await createAuthRuntimeFixture();
  try {
    const runtime = await runtimeContext(fixture.profile);
    const requestId = await createBoundRequest(runtime, fixture.hermetic.permissions);
    const delegation = await fixture.hermetic.mintDelegation();
    const previous = [{
      delegation: JSON.parse(JSON.stringify(delegation)),
      permissions: fixture.hermetic.permissions,
      authorityRequest: { requestId: "req_previous_binding", requested: fixture.hermetic.permissions },
      audit: { source: "previous-import" },
    }];
    await writeJsonAtomic(additionalDelegationsPath(fixture.profile), previous);
    const before = fixture.hermetic.requests().length;
    fixture.hermetic.failDelegate(503);
    const result = await importDefinition().execute(runtime, importArtifact(requestId, delegation));
    expect(result).toMatchObject({
      status: "error",
      error: { code: "DELEGATION_REJECTED", details: { reason: "activation_unavailable" } },
    });
    expect(fixture.hermetic.requests().slice(before).some((request) =>
      request.method === "POST" && request.path === "/delegate")).toBe(true);
    expect(await readAdditionalDelegations(fixture.profile)).toEqual(previous);
    expect((runtime.runtime.node as TinyCloudNode).getRuntimePermissionDelegations()).toEqual([]);
  } finally {
    fixture.hermetic.stop();
  }
});

test("activation completion at signed expiry refuses success and restores the stored grant rows", async () => {
  const fixture = await createAuthRuntimeFixture();
  let completion: { mockRestore(): void } | undefined;
  try {
    const runtime = await runtimeContext(fixture.profile);
    const requestId = await createBoundRequest(runtime, fixture.hermetic.permissions);
    const delegation = await fixture.hermetic.mintDelegation();
    const node = runtime.runtime.node as TinyCloudNode;
    const refresh = node.refreshRegistryForCapabilities.bind(node);
    completion = spyOn(node, "refreshRegistryForCapabilities").mockImplementation((permissions) => {
      expect(node.getRuntimePermissionDelegations()).toContainEqual(expect.objectContaining({
        cid: delegation.cid,
      }));
      refresh(permissions);
      setSystemTime(delegation.expiry);
    });
    const previous = await readAdditionalDelegations(fixture.profile);
    const before = fixture.hermetic.requests().length;
    const result = await importDefinition().execute(runtime, importArtifact(requestId, delegation));

    expect(result).toMatchObject({ status: "error", error: { code: "DELEGATION_EXPIRED" } });
    expect(await readAdditionalDelegations(fixture.profile)).toEqual(previous);
    expect(fixture.hermetic.requests().slice(before).some((request) =>
      request.method === "POST" && request.path === "/delegate")).toBe(true);
    expect(node.getRuntimePermissionDelegations()).toEqual([]);
  } finally {
    completion?.mockRestore();
    setSystemTime();
    fixture.hermetic.stop();
  }
});
