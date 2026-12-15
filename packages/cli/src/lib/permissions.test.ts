import { beforeEach, describe, expect, mock, test } from "bun:test";
import type { LocalGrantArtifact } from "./permissions.js";
import { mkdir, mkdtemp, rm, writeFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import { dirname, join } from "node:path";
import * as realSdkServices from "@tinycloud/sdk-services";
import { feedResourceNames } from "@tinycloud/sdk-services/feed";
import { isCapabilitySubset } from "@tinycloud/sdk-core";
import { CARD_MD_RESOURCE } from "../feed/card-md.js";
import { FEED_PREFIX, FEED_REGISTRY, feedAgentPermissions } from "../feed/connection.js";

const OWNER_DID = "did:pkh:eip155:1:0xd559CCd9EB87c530A9a349262669386dE93cf412";
const OWNER_ADDRESS = "0xd559ccd9eb87c530a9a349262669386de93cf412";
let activeProfile: Record<string, unknown>;

mock.module("../config/profiles.js", () => ({
  ProfileManager: {
    getProfile: async () => activeProfile,
    getSession: async () => null,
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
      this.name = "CLIError";
    }
  },
  cliErrorFromService: (error: { code: string; message: string; meta?: Record<string, unknown> }) =>
    Object.assign(new Error(error.message), { code: error.code, exitCode: 1, metadata: error.meta }),
  handleError: () => {
    throw new Error("handleError should not be called in permissions tests");
  },
  setActiveProfileName: () => {},
}));

// permissions.ts reaches the real sdk-services through @tinycloud/operations
// (owner resolution); only the secret-path helpers are replaced here.
mock.module("@tinycloud/sdk-services", () => {
  const SECRET_NAME_RE = /^[A-Z][A-Z0-9_]*$/;
  const canonicalizeSecretScope = (scope: string | undefined): string | undefined => {
    if (scope === undefined) return undefined;
    const canonical = scope
      .trim()
      .toLowerCase()
      .replace(/[^a-z0-9-]/g, "-")
      .replace(/-+/g, "-")
      .replace(/^-|-$/g, "");
    if (canonical === "default" || canonical === "global") {
      throw new Error("reserved secret scope");
    }
    return canonical;
  };
  return {
    ...realSdkServices,
    SECRET_NAME_RE,
    resolveSecretPath: (name: string, options: { scope?: string } = {}) => {
      const scope = canonicalizeSecretScope(options.scope);
      const vaultKey = scope
        ? `secrets/scoped/${scope}/${name}`
        : `secrets/${name}`;
      return {
        name,
        ...(scope ? { scope } : {}),
        vaultKey,
        keyPath: scope ? `secrets/scoped/${scope}/${name.toLowerCase()}` : `secrets/${name.toLowerCase()}`,
        permissionPaths: {
          vault: `vault/${vaultKey}`,
        },
      };
    },
  };
});

const {
  diffPermissions,
  isCompatiblePermissionRequestArtifact,
  loadLocalGrantArtifacts,
  localGrantArtifactsPath,
  loadManifestPermissions,
  appManifestPath,
  resolvePermissionSpaces,
} = await import("./permissions.js");

beforeEach(() => {
  activeProfile = {
    name: "default",
    host: "https://node.tinycloud.test",
    chainId: 1,
    spaceName: "default",
    did: "did:key:z6MkSession",
    ownerDid: OWNER_DID,
    createdAt: "2026-06-01T00:00:00.000Z",
  };
});

test("a fresh delegate request preserves a logical space until the owner grants it", async () => {
  activeProfile = {
    name: "delegate",
    host: "https://node.tinycloud.test",
    chainId: 1,
    spaceName: "default",
    did: "did:key:z6MkDelegate",
    posture: "delegate-session",
    createdAt: "2026-06-01T00:00:00.000Z",
  };

  const permissions = await resolvePermissionSpaces([{
    service: "tinycloud.kv",
    space: "applications",
    path: "xyz.tinycloud.listen/transcript/",
    actions: ["list"],
  }], "delegate");

  expect(permissions[0]).toMatchObject({
    space: "applications",
    actions: ["tinycloud.kv/list"],
  });
});
test("a key-only auth request can retain a named space for an OpenKey grant", async () => {
  activeProfile = {
    name: "default",
    host: "https://node.tinycloud.test",
    chainId: 1,
    spaceName: "default",
    did: "did:key:z6MkSession",
    posture: "owner-openkey",
    createdAt: "2026-06-01T00:00:00.000Z",
  };

  const permissions = await resolvePermissionSpaces([{
    service: "tinycloud.kv",
    space: "applications",
    path: "xyz.tinycloud.listen/transcript/",
    actions: ["list"],
  }], "default", { allowLogicalSpaces: true });

  expect(permissions[0]).toMatchObject({
    space: "applications",
    actions: ["tinycloud.kv/list"],
  });
});

// TC-4664: the default-network decrypt entries are rebuilt for OpenKey; the entry's own expiry stays on them, so it
// still bounds the one approval lifetime.
test("a default decrypt entry keeps its own expiry when it is rebuilt", async () => {
  const decrypt = (path: string) => ({
    service: "tinycloud.encryption", space: "default", path, actions: ["tinycloud.encryption/decrypt"], expiryMs: 3_600_000,
  });
  for (const device of [false, true]) {
    const [shareDecrypt, defaultDecrypt] = await resolvePermissionSpaces([decrypt("share/"), decrypt("")], "default",
      { ownerDid: OWNER_DID, device });
    expect(shareDecrypt).toMatchObject({ space: "encryption", expiryMs: 3_600_000 });
    expect(shareDecrypt!.path).toEndWith("/share/");
    expect(defaultDecrypt).toMatchObject({ expiryMs: 3_600_000 });
  }
  const { expiryMs: _entryExpiry, ...withoutExpiry } = decrypt("");
  const [unbounded] = await resolvePermissionSpaces([withoutExpiry], "default", { ownerDid: OWNER_DID });
  expect(unbounded).not.toHaveProperty("expiryMs");
});

test("uses the public SDK capability-subset semantics for exact missing permissions", () => {
  const missing = diffPermissions(
    [{ service: "tinycloud.kv", space: "secrets", path: "vault/secrets/KEY", actions: ["tinycloud.kv/get"] }],
    [{ service: "tinycloud.kv", space: "secrets", path: "vault/secrets/", actions: ["tinycloud.kv/*"] }],
  );

  expect(missing).toEqual([]);
});

test("skips malformed records and tolerates a corrupt local grant artifact store", async () => {
  const profile = `artifact-${Date.now()}-${Math.random().toString(36).slice(2)}`;
  const path = localGrantArtifactsPath(profile);
  await mkdir(dirname(path), { recursive: true });
  const valid = {
    delegationCid: "bafy-valid",
    delegation: { cid: "bafy-valid", delegationHeader: { Authorization: "Bearer signed" } },
  } as unknown as LocalGrantArtifact;
  try {
    await writeFile(path, JSON.stringify([null, { delegationCid: "mismatch", delegation: valid.delegation }, valid]));
    expect(await loadLocalGrantArtifacts(profile)).toEqual([valid]);

    await writeFile(path, "{");
    expect(await loadLocalGrantArtifacts(profile)).toEqual([]);
  } finally {
    await rm(dirname(path), { recursive: true, force: true });
  }
});

test("snapshots the shipped session, delegation, and request writer layouts", async () => {
  const home = await mkdtemp(join(tmpdir(), "tc-layout-"));
  const permissionsUrl = new URL("./permissions.ts", import.meta.url).href;
  const profilesUrl = new URL("../config/profiles.ts", import.meta.url).href;
  const script = `
    const { ProfileManager } = await import(${JSON.stringify(profilesUrl)});
    const {
      appendAdditionalDelegation,
      appendPermissionRequestArtifact,
    } = await import(${JSON.stringify(permissionsUrl)});
    await ProfileManager.setSession("snapshot", {
      authMethod: "openkey",
      address: "0xOwner",
      chainId: 1,
      spaceId: "tinycloud:pkh:eip155:1:0xOwner:secrets",
      delegationCid: "bafy-session",
      verificationMethod: "did:key:session",
    });
    await appendAdditionalDelegation("snapshot", {
      delegation: {
        cid: "bafy-additional",
        spaceId: "tinycloud:pkh:eip155:1:0xOwner:secrets",
        path: "vault/secrets/KEY",
        actions: ["tinycloud.kv/get"],
        delegateDID: "did:key:session",
        ownerAddress: "0xOwner",
        chainId: 1,
        expiry: new Date("2099-01-01T00:00:00.000Z"),
        delegationHeader: { Authorization: "encoded" },
      },
      permissions: [{
        service: "tinycloud.kv",
        space: "secrets",
        path: "vault/secrets/KEY",
        actions: ["tinycloud.kv/get"],
      }],
    });
    await appendPermissionRequestArtifact("snapshot", {
      kind: "tinycloud.auth.request",
      version: 1,
      requestId: "req_snapshot",
      createdAt: "2026-07-14T12:00:00.000Z",
      profile: "snapshot",
      posture: "delegate-session",
      operatorType: "agent",
      host: "https://node.tinycloud.test",
      sessionDid: "did:key:session",
      requested: [{
        service: "tinycloud.kv",
        space: "secrets",
        path: "vault/secrets/KEY",
        actions: ["tinycloud.kv/get"],
      }],
    });
    const fs = await import("node:fs/promises");
    const result = {};
    for (const name of ["session.json", "additional-delegations.json", "auth-requests.json"]) {
      result[name] = await fs.readFile(${JSON.stringify(join(home, ".tinycloud", "profiles", "snapshot"))} + "/" + name, "utf8");
    }
    process.stdout.write(JSON.stringify(result));
  `;

  try {
    const child = Bun.spawn([process.execPath, "-e", script], {
      env: { ...process.env, HOME: home, TC_HOME: home },
      stdout: "pipe",
      stderr: "pipe",
    });
    const [stdout, stderr, exitCode] = await Promise.all([
      new Response(child.stdout).text(),
      new Response(child.stderr).text(),
      child.exited,
    ]);
    expect(exitCode, stderr).toBe(0);
    const layout = JSON.parse(stdout) as Record<string, string>;
    expect(layout).toEqual({
      "session.json": '{\n  "authMethod": "openkey",\n  "address": "0xOwner",\n  "chainId": 1,\n  "spaceId": "tinycloud:pkh:eip155:1:0xOwner:secrets",\n  "delegationCid": "bafy-session",\n  "verificationMethod": "did:key:session"\n}\n',
      "additional-delegations.json": '[\n  {\n    "delegation": {\n      "cid": "bafy-additional",\n      "spaceId": "tinycloud:pkh:eip155:1:0xOwner:secrets",\n      "path": "vault/secrets/KEY",\n      "actions": [\n        "tinycloud.kv/get"\n      ],\n      "delegateDID": "did:key:session",\n      "ownerAddress": "0xOwner",\n      "chainId": 1,\n      "expiry": "2099-01-01T00:00:00.000Z",\n      "delegationHeader": {\n        "Authorization": "encoded"\n      }\n    },\n    "permissions": [\n      {\n        "service": "tinycloud.kv",\n        "space": "secrets",\n        "path": "vault/secrets/KEY",\n        "actions": [\n          "tinycloud.kv/get"\n        ]\n      }\n    ]\n  }\n]\n',
      "auth-requests.json": '[\n  {\n    "kind": "tinycloud.auth.request",\n    "version": 1,\n    "requestId": "req_snapshot",\n    "createdAt": "2026-07-14T12:00:00.000Z",\n    "profile": "snapshot",\n    "posture": "delegate-session",\n    "operatorType": "agent",\n    "host": "https://node.tinycloud.test",\n    "sessionDid": "did:key:session",\n    "requested": [\n      {\n        "service": "tinycloud.kv",\n        "space": "secrets",\n        "path": "vault/secrets/KEY",\n        "actions": [\n          "tinycloud.kv/get"\n        ]\n      }\n    ]\n  }\n]\n',
    });
  } finally {
    await rm(home, { recursive: true, force: true });
  }
});

test("reads the minimal public node-sdk auth request artifact from the request store", async () => {
  const home = await mkdtemp(join(tmpdir(), "tc-minimal-request-store-"));
  const permissionsUrl = new URL("./permissions.ts", import.meta.url).href;
  const script = `
    const {
      appendPermissionRequestArtifact,
      loadPermissionRequestArtifacts,
    } = await import(${JSON.stringify(permissionsUrl)});
    const request = {
      kind: "tinycloud.auth.request",
      version: 1,
      requestId: "req_minimal_store",
      sessionDid: "did:key:z6MkSession",
      requested: [{
        service: "tinycloud.kv",
        space: "secrets",
        path: "vault/secrets/KEY",
        actions: ["tinycloud.kv/get"],
      }],
    };
    await appendPermissionRequestArtifact("snapshot", request);
    process.stdout.write(JSON.stringify(await loadPermissionRequestArtifacts("snapshot")));
  `;

  try {
    const child = Bun.spawn([process.execPath, "-e", script], {
      env: { ...process.env, HOME: home, TC_HOME: home },
      stdout: "pipe",
      stderr: "pipe",
    });
    const [stdout, stderr, exitCode] = await Promise.all([
      new Response(child.stdout).text(),
      new Response(child.stderr).text(),
      child.exited,
    ]);
    expect(exitCode, stderr).toBe(0);
    expect(JSON.parse(stdout)).toEqual([{
      kind: "tinycloud.auth.request",
      version: 1,
      requestId: "req_minimal_store",
      sessionDid: "did:key:z6MkSession",
      requested: [{
        service: "tinycloud.kv",
        space: "secrets",
        path: "vault/secrets/KEY",
        actions: ["tinycloud.kv/get"],
      }],
    }]);
  } finally {
    await rm(home, { recursive: true, force: true });
  }
});

test("reads empty requests and prior legacy request shapes from the request store", async () => {
  const home = await mkdtemp(join(tmpdir(), "tc-legacy-request-store-"));
  const permissionsUrl = new URL("./permissions.ts", import.meta.url).href;
  const script = `
    const {
      appendPermissionRequestArtifact,
      loadPermissionRequestArtifacts,
    } = await import(${JSON.stringify(permissionsUrl)});
    const requests = [
      {
        kind: "tinycloud.auth.request",
        version: 1,
        requestId: "req_empty_legacy",
        requested: [],
      },
      {
        kind: "tinycloud.auth.request",
        version: 1,
        requestId: "req_prior_cli",
        did: "did:key:z6MkLegacyRequester",
        requested: [],
        requestedExpiry: 3600,
      },
    ];
    for (const request of requests) {
      await appendPermissionRequestArtifact("snapshot", request);
    }
    process.stdout.write(JSON.stringify(await loadPermissionRequestArtifacts("snapshot")));
  `;

  try {
    const child = Bun.spawn([process.execPath, "-e", script], {
      env: { ...process.env, HOME: home, TC_HOME: home },
      stdout: "pipe",
      stderr: "pipe",
    });
    const [stdout, stderr, exitCode] = await Promise.all([
      new Response(child.stdout).text(),
      new Response(child.stderr).text(),
      child.exited,
    ]);
    expect(exitCode, stderr).toBe(0);
    expect(JSON.parse(stdout)).toEqual([
      {
        kind: "tinycloud.auth.request",
        version: 1,
        requestId: "req_empty_legacy",
        requested: [],
      },
      {
        kind: "tinycloud.auth.request",
        version: 1,
        requestId: "req_prior_cli",
        did: "did:key:z6MkLegacyRequester",
        requested: [],
        requestedExpiry: 3600,
      },
    ]);
  } finally {
    await rm(home, { recursive: true, force: true });
  }
});

test("keeps the legacy request discriminator independent of optional metadata", () => {
  expect(isCompatiblePermissionRequestArtifact({
    kind: "tinycloud.auth.request",
    version: 1,
    requestId: "",
    requested: [],
  })).toBe(true);
  expect(isCompatiblePermissionRequestArtifact({
    kind: "tinycloud.auth.request",
    version: 1,
    requestId: "req_prior_cli",
    did: "did:key:z6MkLegacyRequester",
    requested: [],
  })).toBe(true);
});

function manifestSource(manifest: Record<string, unknown>): string {
  return `base64:${Buffer.from(JSON.stringify(manifest)).toString("base64")}`;
}

describe("loadManifestPermissions", () => {
  test("adds secret read and default decrypt permissions for app manifests", async () => {
    const permissions = await loadManifestPermissions(
      manifestSource({
        app_id: "xyz.tinycloud.listen",
        name: "Listen",
        permissions: [
          {
            service: "tinycloud.sql",
            space: "listen",
            path: "transcripts.sqlite",
            actions: ["read"],
            skipPrefix: true,
          },
        ],
        secrets: {
          ASSEMBLYAI_API_KEY: {
            scope: "listen",
          },
        },
      }),
      "default",
    );

    expect(permissions).toEqual(
      expect.arrayContaining([
        {
          service: "tinycloud.kv",
          space: `tinycloud:pkh:eip155:1:${OWNER_ADDRESS}:secrets`,
          path: "vault/secrets/scoped/listen/ASSEMBLYAI_API_KEY",
          actions: ["tinycloud.kv/get"],
        },
        {
          service: "tinycloud.encryption",
          space: "encryption",
          path: `urn:tinycloud:encryption:${OWNER_DID}:default`,
          actions: ["tinycloud.encryption/decrypt"],
        },
      ]),
    );
  });
  const caveatedEntry = (caveats: unknown) => ({
    service: "tinycloud.kv",
    path: "notes",
    skipPrefix: true,
    actions: ["tinycloud.kv/get"],
    caveats,
  });

  test.each([
    ["string id", { id: "tc1856-id", app_id: "tc1856-id", name: "Limited" }],
    ["app_id only", { app_id: "tc1856-app" }],
  ])("refuses a %s manifest whose permission carries a limit", async (_name, base) => {
    for (const caveats of [[{ tenant: "alpha" }], [{}, { tenant: "alpha" }], [{}, {}], [null], ["x"], [[]], "tenant", null]) {
      await expect(loadManifestPermissions(
        manifestSource({ ...base, space: "default", permissions: [caveatedEntry(caveats)] }),
        "default",
        { allowLogicalSpaces: true },
      )).rejects.toMatchObject({ code: "CAVEATS_UNSUPPORTED", exitCode: 2 });
    }
  });

  test.each([
    ["string id", { id: "tc1856-id", app_id: "tc1856-id", name: "Open" }, false],
    ["app_id only", { app_id: "tc1856-app" }, true],
  ])("still loads a %s manifest whose caveats are absent, [] or [{}]", async (_name, base, keepsCaveats) => {
    for (const caveats of [undefined, [], [{}]]) {
      const permissions = await loadManifestPermissions(
        manifestSource({ ...base, space: "default", permissions: [caveatedEntry(caveats)] }),
        "default",
        { allowLogicalSpaces: true },
      );
      expect(permissions).toContainEqual({
        service: "tinycloud.kv",
        space: `tinycloud:pkh:eip155:1:${OWNER_ADDRESS}:default`,
        path: "notes",
        actions: ["tinycloud.kv/get"],
        ...(keepsCaveats && caveats !== undefined ? { caveats } : {}),
      });
    }
  });

  test("checksums recorded and explicit lowercase owners in the default secrets network", async () => {
    const source = manifestSource({
      app_id: "xyz.tinycloud.agent",
      secrets: { OPENAI_API_KEY: true },
    });
    activeProfile.ownerDid = `did:pkh:eip155:1:${OWNER_ADDRESS}`;
    const recorded = await loadManifestPermissions(source, "default", { allowLogicalSpaces: true });
    expect(recorded.find((permission) => permission.service === "tinycloud.encryption")?.path)
      .toBe(`urn:tinycloud:encryption:${OWNER_DID}:default`);

    delete activeProfile.ownerDid;
    const explicit = await loadManifestPermissions(source, "default", {
      allowLogicalSpaces: true,
      ownerDid: `did:pkh:eip155:1:${OWNER_ADDRESS}`,
    });
    expect(explicit.find((permission) => permission.service === "tinycloud.encryption")?.path)
      .toBe(`urn:tinycloud:encryption:${OWNER_DID}:default`);
  });

  test("device manifest with secrets is rejected before resolving an unknown owner", async () => {
    activeProfile = {
      name: "agent", host: "https://node.tinycloud.test", chainId: 1,
      spaceName: "default", did: "did:key:z6MkSession", createdAt: "2026-06-01T00:00:00.000Z",
    };
    const source = manifestSource({ app_id: "xyz.tinycloud.agent", space: "secrets", secrets: { OPENAI_API_KEY: true } });
    await expect(loadManifestPermissions(source, "agent", { allowLogicalSpaces: true, device: true }))
      .rejects.toMatchObject({ code: "DEVICE_AUTH_UNSUPPORTED_SCOPE" });
  });

  test("a device manifest keeps decrypt on the owner's default network as OpenKey's device flow takes it", async () => {
    activeProfile = {
      name: "agent", host: "https://node.tinycloud.test", chainId: 1,
      spaceName: "default", did: "did:key:z6MkSession", createdAt: "2026-06-01T00:00:00.000Z",
    };
    const kv = { service: "tinycloud.kv", path: "notes/", skipPrefix: true, actions: ["get"] };
    const decrypt = { service: "tinycloud.encryption", path: "", skipPrefix: true, actions: ["decrypt"] };
    const permissions = await loadManifestPermissions(
      manifestSource({ app_id: "xyz.tinycloud.agent", space: "default", permissions: [kv, decrypt] }),
      "agent", { allowLogicalSpaces: true, device: true },
    );
    expect(permissions.filter((permission) => permission.service === "tinycloud.encryption")).toEqual([
      { service: "tinycloud.encryption", space: "default", path: "", actions: ["tinycloud.encryption/decrypt"] },
    ]);
  });

  // The app prefix never applies to an encryption entry (as in sdk-core resolveManifest), and its network is its own
  // `space`, else the manifest's. TC-2550: the first manifest from the #880 live QA, verbatim, was refused before.
  test.each([
    ["the #880 live-QA manifest verbatim (no skipPrefix, entry space default)",
      { app_id: "qa.p17.device", space: "default", permissions: [{ service: "tinycloud.encryption", space: "default", path: "", actions: ["tinycloud.encryption/decrypt"] }] }],
    ["no path and no skipPrefix", { app_id: "xyz.tinycloud.agent", space: "default", permissions: [{ service: "tinycloud.encryption", actions: ["decrypt"] }] }],
    ["the entry's own space default under a manifest space applications",
      { app_id: "xyz.tinycloud.agent", space: "applications", permissions: [{ service: "tinycloud.encryption", space: "default", path: "", actions: ["decrypt"] }] }],
    ["short service and action names, skipPrefix", { app_id: "xyz.tinycloud.agent", space: "default", permissions: [{ service: "encryption", path: "", skipPrefix: true, actions: ["decrypt"] }] }],
  ])("--device accepts %s and sends OpenKey the one entry it takes", async (_name, manifest) => {
    activeProfile = {
      name: "agent", host: "https://node.tinycloud.test", chainId: 1,
      spaceName: "default", did: "did:key:z6MkSession", createdAt: "2026-06-01T00:00:00.000Z",
    };
    const permissions = await loadManifestPermissions(manifestSource(manifest), "agent", { allowLogicalSpaces: true, device: true });
    expect(permissions.filter((permission) => permission.service === "tinycloud.encryption")).toEqual([
      { service: "tinycloud.encryption", space: "default", path: "", actions: ["tinycloud.encryption/decrypt"] },
    ]);
  });

  test.each([
    ["the manifest's space is another network", { space: "other", permissions: [{ path: "" }] }],
    ["the entry names another network under a default manifest (was silently sent as default)", { space: "default", permissions: [{ space: "other", path: "", skipPrefix: true }] }],
    ["the entry names the owner's full default space id", { space: "default", permissions: [{ space: `tinycloud:pkh:eip155:1:${OWNER_ADDRESS}:default`, path: "" }] }],
    ["path \"/\"", { space: "default", permissions: [{ path: "/" }] }],
    ["a nested path", { space: "default", permissions: [{ path: "share/" }] }],
    ["encrypt", { space: "default", permissions: [{ path: "", actions: ["encrypt"] }] }],
    ["decrypt and encrypt", { space: "default", permissions: [{ path: "", actions: ["decrypt", "encrypt"] }] }],
    ["the network URN", { space: "default", permissions: [{ path: `urn:tinycloud:encryption:${OWNER_DID}:default` }] }],
    ["the secrets space", { space: "secrets", permissions: [{ path: "" }] }],
  ])("--device refuses an encryption entry when %s", async (_name, { space, permissions }) => {
    activeProfile = {
      name: "agent", host: "https://node.tinycloud.test", chainId: 1,
      spaceName: "default", did: "did:key:z6MkSession", createdAt: "2026-06-01T00:00:00.000Z",
    };
    const entries = permissions.map((entry) => ({ service: "tinycloud.encryption", actions: ["decrypt"], ...entry }));
    await expect(loadManifestPermissions(manifestSource({ app_id: "xyz.tinycloud.agent", space, permissions: entries }), "agent", { allowLogicalSpaces: true, device: true }))
      .rejects.toMatchObject({ code: "DEVICE_AUTH_UNSUPPORTED_SCOPE" });
  });

  test("the --device refusal says what is allowed and what the manifest asked for", async () => {
    activeProfile = {
      name: "agent", host: "https://node.tinycloud.test", chainId: 1,
      spaceName: "default", did: "did:key:z6MkSession", createdAt: "2026-06-01T00:00:00.000Z",
    };
    const source = manifestSource({ app_id: "xyz.tinycloud.agent", space: "default", permissions: [{ service: "tinycloud.encryption", path: "share/", actions: ["decrypt"] }] });
    const error = await loadManifestPermissions(source, "agent", { allowLogicalSpaces: true, device: true }).catch((caught: Error) => caught);
    expect((error as Error).message).toContain("can't ask for tinycloud.encryption/decrypt on space \"default\", path \"share/\".");
    expect((error as Error).message).toContain("The only encryption permission --device can ask for is tinycloud.encryption/decrypt on the default network (space \"default\", path \"\").");
  });

  test("outside --device an unprefixed app-manifest decrypt resolves to the owner's default network, not a path under the app", async () => {
    activeProfile.ownerDid = `did:pkh:eip155:1:${OWNER_ADDRESS}`;
    const permissions = await loadManifestPermissions(
      manifestSource({ app_id: "qa.p17.device", space: "default", permissions: [{ service: "tinycloud.encryption", space: "default", path: "", actions: ["tinycloud.encryption/decrypt"] }] }),
      "default", { allowLogicalSpaces: true },
    );
    expect(permissions.filter((permission) => permission.service === "tinycloud.encryption")).toEqual([
      expect.objectContaining({ path: `urn:tinycloud:encryption:${OWNER_DID}:default`, actions: ["tinycloud.encryption/decrypt"] }),
    ]);
    delete activeProfile.ownerDid;
  });

  test("does not add decrypt permission for write-only secrets", async () => {
    const permissions = await loadManifestPermissions(
      manifestSource({
        app_id: "xyz.tinycloud.listen",
        name: "Listen",
        secrets: {
          ASSEMBLYAI_API_KEY: ["write"],
        },
      }),
      "default",
    );

    expect(permissions.some((permission) => permission.service === "tinycloud.encryption")).toBe(false);
    expect(permissions).toEqual(
      expect.arrayContaining([
        expect.objectContaining({
          service: "tinycloud.kv",
          path: "vault/secrets/ASSEMBLYAI_API_KEY",
          actions: ["tinycloud.kv/put"],
        }),
      ]),
    );
  });

  test("keeps an app manifest's raw decrypt entry out of the manifest space", async () => {
    const network = `urn:tinycloud:encryption:${OWNER_DID}:default`;
    const permissions = await loadManifestPermissions(
      manifestSource({
        app_id: "xyz.tinycloud.agent",
        space: "secrets",
        permissions: [
          { service: "tinycloud.kv", path: "vault/secrets/OPENAI_API_KEY", actions: ["get"], skipPrefix: true },
          { service: "tinycloud.encryption", path: network, actions: ["decrypt"] },
        ],
      }),
      "default",
    );

    expect(permissions).toEqual([
      {
        service: "tinycloud.kv",
        space: `tinycloud:pkh:eip155:1:${OWNER_ADDRESS}:secrets`,
        path: "vault/secrets/OPENAI_API_KEY",
        actions: ["tinycloud.kv/get"],
      },
      {
        service: "tinycloud.encryption",
        space: "encryption",
        path: network,
        actions: ["tinycloud.encryption/decrypt"],
      },
    ]);
  });

  test("derives the secrets decrypt network from --owner on a key-only profile, never its session did:key", async () => {
    activeProfile = {
      name: "agent",
      host: "https://node.tinycloud.test",
      chainId: 1,
      spaceName: "default",
      did: "did:key:z6MkSession",
      createdAt: "2026-06-01T00:00:00.000Z",
    };
    const source = manifestSource({ app_id: "xyz.tinycloud.agent", space: "secrets", secrets: { OPENAI_API_KEY: true } });

    await expect(loadManifestPermissions(source, "agent", { allowLogicalSpaces: true }))
      .rejects.toMatchObject({ code: "OWNER_DID_UNKNOWN" });

    const permissions = await loadManifestPermissions(source, "agent", {
      allowLogicalSpaces: true,
      ownerDid: OWNER_DID,
    });
    expect(permissions.find((permission) => permission.service === "tinycloud.encryption")).toEqual({
      service: "tinycloud.encryption",
      space: "encryption",
      path: `urn:tinycloud:encryption:${OWNER_DID}:default`,
      actions: ["tinycloud.encryption/decrypt"],
    });
  });
});

// A manifest with a string `id` resolves through sdk-core: each secret it reads also asks decrypt on that secret's own
// key, so the owner approves the read once and the read asks nothing more.
describe("an id manifest that reads secrets asks decrypt on each secret's own key", () => {
  const idManifest = (secrets: Record<string, unknown>) =>
    manifestSource({ id: "xyz.tinycloud.reader", app_id: "xyz.tinycloud.reader", name: "Reader", space: "default", secrets });
  const encryption = (permissions: Awaited<ReturnType<typeof loadManifestPermissions>>) =>
    permissions.filter((permission) => permission.service === "tinycloud.encryption");

  test("one exact key per read secret, global and scoped, never the network or a prefix", async () => {
    const permissions = await loadManifestPermissions(
      idManifest({ OPENAI_API_KEY: true, ASSEMBLYAI_API_KEY: { scope: "listen" } }),
      "default",
      { allowLogicalSpaces: true },
    );
    expect(encryption(permissions).map((permission) => [permission.path, permission.actions])).toEqual([
      [`urn:tinycloud:encryption:${OWNER_DID}:default/secrets/openai_api_key`, ["tinycloud.encryption/decrypt"]],
      [`urn:tinycloud:encryption:${OWNER_DID}:default/secrets/scoped/listen/assemblyai_api_key`, ["tinycloud.encryption/decrypt"]],
    ]);
  });

  test("a write-only secret asks no decrypt", async () => {
    const permissions = await loadManifestPermissions(idManifest({ OPENAI_API_KEY: ["write"] }), "default", { allowLogicalSpaces: true });
    expect(encryption(permissions)).toEqual([]);
  });

  test("on a key-only profile the key is the --owner's, never the session did:key", async () => {
    activeProfile = {
      name: "agent", host: "https://node.tinycloud.test", chainId: 1,
      spaceName: "default", did: "did:key:z6MkSession", createdAt: "2026-06-01T00:00:00.000Z",
    };
    const source = idManifest({ OPENAI_API_KEY: true });
    await expect(loadManifestPermissions(source, "agent", { allowLogicalSpaces: true }))
      .rejects.toMatchObject({ code: "OWNER_DID_UNKNOWN" });
    const permissions = await loadManifestPermissions(source, "agent", { allowLogicalSpaces: true, ownerDid: OWNER_DID });
    expect(encryption(permissions).map((permission) => permission.path))
      .toEqual([`urn:tinycloud:encryption:${OWNER_DID}:default/secrets/openai_api_key`]);
  });

  test("leaving the secrets block out needs no owner, even on a key-only profile", async () => {
    activeProfile = {
      name: "agent", host: "https://node.tinycloud.test", chainId: 1,
      spaceName: "default", did: "did:key:z6MkSession", createdAt: "2026-06-01T00:00:00.000Z",
    };
    const permissions = await loadManifestPermissions(idManifest({ OPENAI_API_KEY: true }), "agent", {
      allowLogicalSpaces: true,
      secrets: "exclude",
    });
    expect(encryption(permissions)).toEqual([]);
    expect(permissions.some((permission) => permission.path.includes("openai_api_key"))).toBe(false);
  });

  test("the secrets block alone keeps each secret's record and its own key together", async () => {
    const permissions = await loadManifestPermissions(idManifest({ OPENAI_API_KEY: true }), "default", {
      allowLogicalSpaces: true,
      secrets: "only",
    });
    expect(permissions).toContainEqual(expect.objectContaining({
      service: "tinycloud.kv",
      path: "vault/secrets/OPENAI_API_KEY",
      actions: ["tinycloud.kv/get"],
    }));
    expect(encryption(permissions)).toEqual([{
      service: "tinycloud.encryption",
      space: "encryption",
      path: `urn:tinycloud:encryption:${OWNER_DID}:default/secrets/openai_api_key`,
      actions: ["tinycloud.encryption/decrypt"],
    }]);
  });
});

// `feed connect` writes under FEED_PREFIX and FEED_REGISTRY and delegates feedAgentPermissions. The owner's sign-in
// manifest is how it gets authority for those paths, so what the manifest resolves to has to cover every one of them.
describe("an app manifest grants the paths `feed connect` writes", () => {
  const feedManifest = (permissions: Record<string, unknown>[]) => manifestSource({
    app_id: "xyz.tinycloud.tinychat", space: "applications", permissions,
  });
  const sqlActions = ["tinycloud.sql/read", "tinycloud.sql/write", "tinycloud.sql/schema"];
  const connectNeeds = () => {
    const resources = feedResourceNames(FEED_PREFIX, "writer");
    if (!resources.ok) throw new Error("feedResourceNames refused the fixture token");
    return [
      ...[FEED_REGISTRY, resources.data.outputResource, resources.data.responseResource, CARD_MD_RESOURCE]
        .map((path) => ({ service: "tinycloud.sql", space: "applications", path, actions: sqlActions })),
      ...feedAgentPermissions("applications", resources.data),
    ];
  };

  const feedEntries = [
    { service: "tinycloud.sql", path: "home_feed", actions: sqlActions },
    { service: "tinycloud.sql", path: "feed/", actions: sqlActions },
    { service: "tinycloud.hooks", path: `sql/${FEED_PREFIX}/`, skipPrefix: true, actions: ["tinycloud.hooks/subscribe"] },
  ];

  test("the manifest spelling `feed/` resolves to the namespace connect writes, not `feed/<app id>/`", async () => {
    const permissions = await loadManifestPermissions(feedManifest(feedEntries), "default", { allowLogicalSpaces: true });
    expect(permissions.filter((permission) => permission.service === "tinycloud.sql").map((permission) => permission.path))
      .toEqual([FEED_REGISTRY, `${FEED_PREFIX}/`]);
    expect(isCapabilitySubset(connectNeeds(), permissions)).toMatchObject({ subset: true, missing: [] });
  });

  // `tinycloud manifest resolve` prints appManifestPath, so it must be the path the sign-in requests.
  test("the path `manifest resolve` prints is the path the sign-in requests", async () => {
    const permissions = await loadManifestPermissions(feedManifest(feedEntries), "default", { allowLogicalSpaces: true });
    const printed = feedEntries.map((entry) => appManifestPath(entry, "xyz.tinycloud.tinychat"));
    expect(permissions.filter((permission) => permission.service !== "tinycloud.capabilities").map((permission) => permission.path))
      .toEqual(printed);
  });

  test("an empty app_id is refused instead of requesting the path outside the app's folder", async () => {
    await expect(loadManifestPermissions(
      manifestSource({ app_id: "", space: "applications", permissions: feedEntries }), "default", { allowLogicalSpaces: true },
    )).rejects.toMatchObject({ code: "INVALID_MANIFEST" });
  });
});
