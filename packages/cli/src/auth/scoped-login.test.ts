import { afterAll, beforeEach, describe, expect, setSystemTime, spyOn, test } from "bun:test";
import { mkdtemp, rm, writeFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { NodeWasmBindings, PrivateKeySigner, type PermissionEntry } from "@tinycloud/node-sdk";
import { withRecapCaveat } from "./test-support/recap-caveat.js";
const { mintCompactDelegation } = await import(new URL("../../../node-sdk/src/test-support/compact-delegation.ts", import.meta.url).href) as {
  mintCompactDelegation(options: { audience: string; expSecs: number }): Promise<{
    delegation: { delegationHeader: { Authorization: string }; cid: string };
    spaceId: string;
  }>;
};

const originalTcHome = process.env.TC_HOME;
const home = await mkdtemp(join(tmpdir(), "tc-scoped-login-"));
process.env.TC_HOME = home;
const { ProfileManager } = await import("../config/profiles.js");
const { refreshOpenKeySession } = await import("../commands/auth.js");
const { assertSessionReplaceable, readProfileSnapshot } = await import("./login-commit.js");
const { loadManifestPermissions } = await import("../lib/permissions.js");
const { declinedPermissions, permissionTuples, sessionExpiresAt, validateLoginPermissions, verifySignedSession } = await import("./scoped-login.js");
const host = "https://node.example.test";
const wasm = new NodeWasmBindings();
const signer = new PrivateKeySigner("4f3edf983ac636a65a842ce7c78d9aa706d3b113bce036f4d9c5c1b5605dce6f");
const address = await signer.getAddress();
const ownerDid = `did:pkh:eip155:1:${address}`;
const spaceId = wasm.makeSpaceId(address, 1, "applications");
const manager = wasm.createSessionManager();
const key = JSON.parse(manager.jwk("default")!);
const did = manager.getDID("default");
const requested: PermissionEntry[] = [{ service: "tinycloud.kv", space: "applications", path: "example/", actions: ["tinycloud.kv/get"] }];
const capabilityRead: PermissionEntry = { service: "tinycloud.capabilities", space: "applications", path: "", actions: ["tinycloud.capabilities/read"] };
const secretsSpaceId = wasm.makeSpaceId(address, 1, "secrets");
const network = `urn:tinycloud:encryption:${ownerDid}:default`;
const secretReadManifest = { app_id: "xyz.tinycloud.agent", space: "secrets", secrets: { OPENAI_API_KEY: true } };
const secretsManifest = `base64:${Buffer.from(JSON.stringify(secretReadManifest)).toString("base64")}`;
const networkDecrypt: PermissionEntry = {
  service: "tinycloud.encryption", space: "encryption", path: network, actions: ["tinycloud.encryption/decrypt"],
};
const explicitNetworkManifest = `base64:${Buffer.from(JSON.stringify({
  ...secretReadManifest, permissions: [networkDecrypt],
})).toString("base64")}`;

/** A real owner-signed session for kv `example/`; `caveat` is signed onto every action. */
async function proof(options: { write?: boolean; expired?: boolean; lifetimeMs?: number; caveat?: Record<string, unknown>; spaces?: string[]; jwk?: unknown; did?: string } = {}) {
  const now = Date.now();
  const targetJwk = (options.jwk ?? key) as typeof key;
  const targetDid = options.did ?? did;
  const spaces = options.spaces ?? ["applications"];
  const primarySpace = spaces.includes("applications") ? "applications" : spaces[0]!;
  const spaceId = wasm.makeSpaceId(address, 1, primarySpace);
  const spaceAbilities: Record<string, Record<string, Record<string, string[]>>> = {};
  for (const space of spaces) {
    const abilities: Record<string, Record<string, string[]>> = {
      kv: { "example/": options.write ? ["tinycloud.kv/get", "tinycloud.kv/put"] : ["tinycloud.kv/get"] },
    };
    if (options.spaces) abilities.capabilities = { "": ["tinycloud.capabilities/read"] };
    spaceAbilities[wasm.makeSpaceId(address, 1, space)] = abilities;
  }
  const prepared = wasm.prepareSession({
    abilities: spaceAbilities[spaceId]!,
    spaceAbilities,
    address, chainId: 1, domain: "cli.example.test", spaceId, jwk: targetJwk,
    issuedAt: new Date(now - 60_000).toISOString(),
    expirationTime: new Date(now + (options.expired ? -30_000 : options.lifetimeMs ?? 3600_000)).toISOString(),
  });
  if (options.caveat) prepared.siwe = withRecapCaveat(prepared.siwe, options.caveat);
  const signature = await signer.signMessage(prepared.siwe);
  const session = wasm.completeSessionSetup({ ...prepared, signature });
  return { ...session, jwk: { kty: targetJwk.kty, crv: targetJwk.crv, x: targetJwk.x }, verificationMethod: targetDid,
    address, chainId: 1, spaceId, ownerDid, siwe: prepared.siwe, signature,
    ...(options.spaces ? { requestedSpaces: spaces.map(space => ({ space, spaceId: wasm.makeSpaceId(address, 1, space), spaceReady: true })), spaceReady: true } : {}) };
}

/**
 * A real owner-signed session for a secret read with both an explicitly requested network decrypt and that secret's
 * own key. `decrypt: false` is the owner unticking both.
 */
async function secretsProof(options: { decrypt?: boolean; nestedDecrypt?: boolean; networkId?: string } = {}) {
  const now = Date.now();
  const decryptNetwork = options.networkId ?? network;
  const decrypt = { [decryptNetwork]: ["tinycloud.encryption/decrypt"], [`${decryptNetwork}/secrets/openai_api_key`]: ["tinycloud.encryption/decrypt"] };
  const prepared = wasm.prepareSession({
    abilities: { kv: { "vault/secrets/OPENAI_API_KEY": ["tinycloud.kv/get"] }, capabilities: { "": ["tinycloud.capabilities/read"] },
      ...(options.nestedDecrypt ? { encryption: decrypt } : {}) },
    ...(options.decrypt === false || options.nestedDecrypt ? {} : { rawAbilities: decrypt }),
    address, chainId: 1, domain: "cli.example.test", spaceId: secretsSpaceId, jwk: key,
    issuedAt: new Date(now - 60_000).toISOString(),
    expirationTime: new Date(now + 3600_000).toISOString(),
  });
  const signature = await signer.signMessage(prepared.siwe);
  const session = wasm.completeSessionSetup({ ...prepared, signature });
  return { ...session, jwk: { kty: key.kty, crv: key.crv, x: key.x }, verificationMethod: did,
    address, chainId: 1, spaceId: secretsSpaceId, ownerDid, siwe: prepared.siwe, signature };
}

beforeEach(async () => {
  await ProfileManager.ensureConfigDir();
  await ProfileManager.setKey("scoped", key);
  await ProfileManager.setProfile("scoped", { name: "scoped", host, did, sessionDid: did, chainId: 1, spaceName: "default", createdAt: new Date().toISOString() });
  await ProfileManager.clearSession("scoped");
});
afterAll(async () => {
  if (originalTcHome === undefined) delete process.env.TC_HOME;
  else process.env.TC_HOME = originalTcHome;
  await rm(home, { recursive: true, force: true });
});

describe("scoped first login", () => {
  test("fresh owner profile loads a logical-space manifest without a prior owner login", async () => {
    const path = join(home, "read.manifest.json");
    await writeFile(path, JSON.stringify({ app_id: "example", space: "applications", permissions: [{ service: "kv", path: "", actions: ["get"] }] }));
    expect(await loadManifestPermissions(path, "scoped", { allowLogicalSpaces: true })).toEqual(requested);
  });

  test("declined nonraw permissions preserve the requested checksummed owner space", () => {
    const owner = "did:pkh:eip155:1:0xd559CCd9EB87c530A9a349262669386dE93cf412";
    const requestedSpace = `tinycloud:pkh:eip155:1:${owner.split(":").at(-1)}:secrets`;
    const entry: PermissionEntry = {
      service: "tinycloud.kv", space: requestedSpace,
      path: "vault/secrets/KEY", actions: ["tinycloud.kv/get"],
    };
    expect(declinedPermissions([entry], [], owner)).toEqual([entry]);
  });

  test("sends the scoped request and expiry, persists only verified proof with the local private key", async () => {
    const received: unknown[] = [];
    const response = await proof();
    await refreshOpenKeySession("scoped", host, { permissions: requested, expiry: "1h", expectedOwner: ownerDid.toLowerCase(), openKeyAcquisition: async (_did, options) => { received.push(options); return response; } });
    expect(received[0]).toMatchObject({ permissions: [capabilityRead, ...requested], expiry: "3600s", host });
    const saved = await ProfileManager.getSession("scoped") as any;
    expect(saved.jwk.d).toBe(key.d);
    expect(saved.permissions).toEqual([{ ...requested[0], space: spaceId }]);
    expect((await ProfileManager.getProfile("scoped")).ownerDid).toBe(ownerDid);
  });

  test("refuses a signed write grant even when the unsigned callback permissions claim read-only", async () => {
    const response = { ...await proof({ write: true }), permissions: requested };
    await expect(refreshOpenKeySession("scoped", host, { permissions: requested, openKeyAcquisition: async () => response })).rejects.toMatchObject({ code: "OPENKEY_GRANT_BROADENED" });
    expect(await ProfileManager.getSession("scoped")).toBeNull();
  });

  test("refuses wrong owner, incomplete proof and expired proof before persistence", async () => {
    const valid = await proof();
    await expect(refreshOpenKeySession("scoped", host, { permissions: requested, expectedOwner: "did:pkh:eip155:1:0x1111111111111111111111111111111111111111", openKeyAcquisition: async () => valid })).rejects.toMatchObject({ code: "OPENKEY_OWNER_MISMATCH" });
    await expect(refreshOpenKeySession("scoped", host, { permissions: requested, openKeyAcquisition: async () => ({ ...valid, signature: undefined }) })).rejects.toMatchObject({ code: "OPENKEY_PROOF_INVALID" });
    await expect(refreshOpenKeySession("scoped", host, { permissions: requested, openKeyAcquisition: async () => proof({ expired: true }) })).rejects.toMatchObject({ code: "AUTH_EXPIRED" });
    expect(await ProfileManager.getSession("scoped")).toBeNull();
  });

  test("refuses a signed session that outlives the requested --expiry", async () => {
    const oneHour = await proof();
    for (const expiry of ["1m", 60_000]) {
      await expect(refreshOpenKeySession("scoped", host, { permissions: requested, expiry, openKeyAcquisition: async () => oneHour }))
        .rejects.toMatchObject({ code: "OPENKEY_EXPIRY_EXCEEDED" });
    }
    expect(await ProfileManager.getSession("scoped")).toBeNull();
  });

  test("rejects empty login requests before opening consent", async () => {
    let calls = 0;
    const acquire = async () => { calls++; return proof(); };
    await expect(refreshOpenKeySession("scoped", host, { permissions: [], openKeyAcquisition: acquire }))
      .rejects.toMatchObject({ code: "INVALID_LOGIN_SCOPE" });
    expect(calls).toBe(0);
  });

  test("accepts a signed multi-space scope and preserves each resource space", async () => {
    const multiRequested = [...requested, { ...requested[0]!, space: "default" }];
    const response = await proof({ spaces: ["applications", "default"] });
    await refreshOpenKeySession("scoped", host, { permissions: multiRequested, openKeyAcquisition: async () => response });
    const saved = await ProfileManager.getSession("scoped") as Record<string, unknown>;
    const savedPermissions = saved.permissions as PermissionEntry[];
    const grantedRequestedPermissions = savedPermissions.filter(permission => permission.service !== "tinycloud.capabilities");
    expect([...permissionTuples(grantedRequestedPermissions, ownerDid)].sort()).toEqual([...permissionTuples(multiRequested, ownerDid)].sort());
    expect(new Set(savedPermissions.map(permission => permission.space))).toEqual(new Set([
      wasm.makeSpaceId(address, 1, "applications"),
      wasm.makeSpaceId(address, 1, "default"),
    ]));
  });

  test("refuses a signed space that was not requested before persistence", async () => {
    const multiRequested = [...requested, { ...requested[0]!, space: "default" }];
    const response = await proof({ spaces: ["applications", "default", "secrets"] });
    await expect(refreshOpenKeySession("scoped", host, { permissions: multiRequested, openKeyAcquisition: async () => response }))
      .rejects.toMatchObject({ code: "OPENKEY_SCOPE_MISMATCH" });
    expect(await ProfileManager.getSession("scoped")).toBeNull();
  });

  test("enforces --expiry on unscoped login too", async () => {
    const oneHour = await proof();
    await expect(refreshOpenKeySession("scoped", host, { expiry: "1m", openKeyAcquisition: async () => oneHour }))
      .rejects.toMatchObject({ code: "OPENKEY_EXPIRY_EXCEEDED" });
    expect(await ProfileManager.getSession("scoped")).toBeNull();
    await refreshOpenKeySession("scoped", host, { expiry: "2h", openKeyAcquisition: async () => oneHour });
    expect(await ProfileManager.getSession("scoped")).not.toBeNull();
  });

  test("refuses an ISO --expiry before consent; a duration survives a slow consent", async () => {
    let calls = 0;
    const deadline = new Date(Date.now() + 2 * 3600_000).toISOString();
    await expect(refreshOpenKeySession("scoped", host, { permissions: requested, expiry: deadline, openKeyAcquisition: async () => { calls++; return proof(); } }))
      .rejects.toMatchObject({ code: "INVALID_EXPIRY", message: expect.stringContaining("duration") });
    expect(calls).toBe(0);

    // Consent takes 20 minutes and OpenKey signs 40 minutes from then.
    const t0 = Date.now();
    const delayedConsent = async () => {
      setSystemTime(new Date(t0 + 20 * 60_000));
      return proof({ lifetimeMs: 40 * 60_000 });
    };
    try {
      await refreshOpenKeySession("scoped", host, { permissions: requested, expiry: "45m", openKeyAcquisition: delayedConsent });
    } finally {
      setSystemTime();
    }
    expect(await ProfileManager.getSession("scoped")).not.toBeNull();
  });

  test("pins the owner a profile recorded without authMethod (tc init shape)", async () => {
    const other = "did:pkh:eip155:1:0x1111111111111111111111111111111111111111";
    await ProfileManager.setProfile("scoped", { name: "scoped", host, did, sessionDid: did, chainId: 1, spaceName: "default", createdAt: new Date().toISOString(), ownerDid: other });
    const valid = await proof();
    const steps = expect.stringContaining("init --name <new-profile> --key-only");
    await expect(refreshOpenKeySession("scoped", host, { permissions: requested, openKeyAcquisition: async () => valid })).rejects.toMatchObject({ code: "OPENKEY_OWNER_MISMATCH",
      message: expect.stringMatching(new RegExp(`^OpenKey approved with wallet ${address}, and profile "scoped" belongs to wallet 0x1111111111111111111111111111111111111111\\. .*profile list`)) });
    await expect(refreshOpenKeySession("scoped", host, { permissions: requested, expectedOwner: ownerDid, openKeyAcquisition: async () => valid })).rejects.toMatchObject({ code: "OPENKEY_OWNER_MISMATCH",
      message: expect.stringMatching(new RegExp(`^Profile "scoped" belongs to wallet 0x1111111111111111111111111111111111111111, not wallet ${address}\\. `)) });
    await expect(refreshOpenKeySession("scoped", host, { permissions: requested, expectedOwner: ownerDid, openKeyAcquisition: async () => valid })).rejects.toMatchObject({ message: steps });
    expect(await ProfileManager.getSession("scoped")).toBeNull();
  });

  test("a profile without an owner says what this sign-in expects, not what the profile belongs to (TC-3328)", async () => {
    const other = "did:pkh:eip155:1:0x1111111111111111111111111111111111111111";
    const valid = await proof();
    const refused = refreshOpenKeySession("scoped", host, { permissions: requested, expectedOwner: other, openKeyAcquisition: async () => valid });
    await expect(refused).rejects.toMatchObject({ code: "OPENKEY_OWNER_MISMATCH", exitCode: 5,
      message: expect.stringMatching(new RegExp(`^OpenKey approved with wallet ${address}, and this sign-in expects wallet 0x1111111111111111111111111111111111111111\\. `)) });
    await expect(refused).rejects.toMatchObject({ message: expect.not.stringContaining("belongs to") });
    expect(await ProfileManager.getSession("scoped")).toBeNull();
  });

  test("the same address on another chain is named by its full identifier, never as two equal wallets (TC-3328)", async () => {
    const base = `did:pkh:eip155:8453:${address.toLowerCase()}`;
    await ProfileManager.setProfile("scoped", { name: "scoped", host, did, sessionDid: did, chainId: 8453, spaceName: "default", createdAt: new Date().toISOString(), ownerDid: base });
    const valid = await proof();
    await expect(refreshOpenKeySession("scoped", host, { permissions: requested, openKeyAcquisition: async () => valid })).rejects.toMatchObject({ code: "OPENKEY_OWNER_MISMATCH", exitCode: 5,
      message: expect.stringContaining(`OpenKey approved with ${ownerDid}, and profile "scoped" belongs to ${base}. `) });
    await expect(refreshOpenKeySession("scoped", host, { permissions: requested, expectedOwner: ownerDid, openKeyAcquisition: async () => valid })).rejects.toMatchObject({ code: "OPENKEY_OWNER_MISMATCH", exitCode: 2,
      message: expect.stringContaining(`Profile "scoped" belongs to ${base}, not ${ownerDid}. `) });
    expect(await ProfileManager.getSession("scoped")).toBeNull();
  });

  test("keeps the stored host unless the login chose one explicitly", async () => {
    const valid = await proof();
    await refreshOpenKeySession("scoped", "https://discovered.local.example", { permissions: requested, openKeyAcquisition: async () => valid });
    expect((await ProfileManager.getProfile("scoped")).host).toBe(host);
    await refreshOpenKeySession("scoped", "https://chosen.example", { permissions: requested, persistHost: true, openKeyAcquisition: async () => valid });
    expect((await ProfileManager.getProfile("scoped")).host).toBe("https://chosen.example");
  });

  const baseProfile = () => ({ name: "scoped", host, did, sessionDid: did, chainId: 1, spaceName: "default", createdAt: new Date().toISOString() });
  // A live session another app saved through OpenKey, which always records its signed proof.
  const liveAppSession = () => ({ spaceId: wasm.makeSpaceId(address, 1, "tinychat"), expiresAt: new Date(Date.now() + 86_400_000).toISOString(), siwe: "siwe-message", signature: "0xsignature" });

  async function persistImportedSession(expSecs: number, extras: Record<string, unknown> = {}) {
    const imported = await mintCompactDelegation({
      audience: did.split("#", 1)[0]!,
      expSecs,
    });
    await ProfileManager.setProfile("scoped", {
      ...baseProfile(),
      posture: "delegate-session",
      authMethod: "openkey",
    });
    const session = {
      delegationHeader: imported.delegation.delegationHeader,
      delegationCid: imported.delegation.cid,
      spaceId: imported.spaceId,
      jwk: key,
      verificationMethod: did,
      ...extras,
    };
    await ProfileManager.setSession("scoped", session);
    return session;
  }

  // TC-674 regression: fails before the fix
  test("signed expiry lets hinted paste login replace imported state despite future unsigned expiry", async () => {
    const exp = Math.floor(Date.now() / 1000) - 60;
    const session = await persistImportedSession(exp, { expiresAt: new Date((exp + 3600) * 1000).toISOString() });
    expect(sessionExpiresAt(session)).toBe(new Date(exp * 1000).toISOString());
    let calls = 0;
    await refreshOpenKeySession("scoped", host, {
      permissions: requested,
      openKeyAcquisition: async () => { calls++; return proof(); },
    });
    expect(calls).toBe(1);
    expect(await ProfileManager.getSession("scoped")).toMatchObject({ spaceId });
  });

  // TC-674 control: passes before and after
  test("an unexpired imported session still blocks a scoped paste login", async () => {
    const exp = Math.floor(Date.now() / 1000) + 3600;
    await persistImportedSession(exp);
    const before = await ProfileManager.getSession("scoped");
    let calls = 0;
    await expect(refreshOpenKeySession("scoped", host, {
      permissions: requested,
      openKeyAcquisition: async () => { calls++; return proof(); },
    })).rejects.toMatchObject({ code: "SESSION_IN_USE" });
    expect(calls).toBe(0);
    expect(await ProfileManager.getSession("scoped")).toEqual(before);
  });

  // TC-674 control: passes before and after
  test("proof metadata prevents expiry fallback for imported-shaped sessions", async () => {
    const exp = Math.floor(Date.now() / 1000) - 60;
    for (const extras of [{ signature: "0x00" }, { address, chainId: 1 }]) {
      const session = await persistImportedSession(exp, extras);
      const before = await ProfileManager.getSession("scoped");
      expect(sessionExpiresAt(session)).toBeNull();
      let calls = 0;
      await expect(refreshOpenKeySession("scoped", host, {
        permissions: requested,
        openKeyAcquisition: async () => { calls++; return proof(); },
      })).rejects.toMatchObject({ code: "SESSION_IN_USE" });
      expect(calls).toBe(0);
      expect(await ProfileManager.getSession("scoped")).toEqual(before);
      await ProfileManager.clearSession("scoped");
    }
  });

  test("scoped browser login keeps another app's live session unless --replace-session", async () => {
    const app = liveAppSession();
    await ProfileManager.setSession("scoped", app);
    let calls = 0;
    const acquire = async () => { calls++; return proof(); };
    await expect(refreshOpenKeySession("scoped", host, { permissions: requested, openKeyAcquisition: acquire })).rejects.toMatchObject({ code: "SESSION_IN_USE" });
    expect(calls).toBe(0);
    expect(await ProfileManager.getSession("scoped")).toEqual(app);
    await refreshOpenKeySession("scoped", host, { permissions: requested, replaceSession: true, openKeyAcquisition: acquire });
    expect(await ProfileManager.getSession("scoped")).toMatchObject({ spaceId });
  });

  test("an unverified owner session doesn't block a scoped login (TC-1059)", async () => {
    // No signed proof: commands already refuse it, so there's no authority to protect.
    const { siwe: _siwe, signature: _signature, ...unverified } = liveAppSession();
    await ProfileManager.setSession("scoped", unverified);
    await refreshOpenKeySession("scoped", host, { permissions: requested, openKeyAcquisition: async () => proof() });
    expect(await ProfileManager.getSession("scoped")).toMatchObject({ spaceId });
  });

  test("a stored session whose key.json is missing and session.jwk holds no private key does not trigger SESSION_IN_USE (TC-4507)", async () => {
    await refreshOpenKeySession("scoped", host, { permissions: requested, openKeyAcquisition: async () => proof() });
    await ProfileManager.removeKey("scoped");
    const snapshot = await readProfileSnapshot("scoped");
    expect(() => assertSessionReplaceable("scoped", snapshot, ownerDid, requested)).not.toThrow();
    let calls = 0;
    await refreshOpenKeySession("scoped", host, {
      permissions: requested,
      openKeyAcquisition: async (requestDid, flowOptions) => {
        calls += 1;
        return proof({ did: requestDid, jwk: flowOptions?.jwk });
      },
    });
    expect(calls).toBe(1);
    expect(await ProfileManager.getSession("scoped")).toMatchObject({ spaceId });
  });

  test("scoped browser login refuses a local-owner-key profile before consent", async () => {
    await ProfileManager.setProfile("scoped", { ...baseProfile(), authMethod: "local", privateKey: "0xlocal" });
    let calls = 0;
    await expect(refreshOpenKeySession("scoped", host, { permissions: requested, openKeyAcquisition: async () => { calls++; return proof(); } }))
      .rejects.toMatchObject({ code: "LOCAL_OWNER_PROFILE" });
    expect(calls).toBe(0);
  });

  test("refuses to commit when the profile changed while consent was pending", async () => {
    const app = liveAppSession();
    const concurrentLogin = async () => {
      await ProfileManager.setSession("scoped", app);
      return proof();
    };
    await expect(refreshOpenKeySession("scoped", host, { permissions: requested, openKeyAcquisition: concurrentLogin }))
      .rejects.toMatchObject({ code: "PROFILE_CHANGED_DURING_LOGIN" });
    expect(await ProfileManager.getSession("scoped")).toEqual(app);
  });

  test("unscoped login keeps the recorded owner and records only the signed owner", async () => {
    const valid = await proof();
    await ProfileManager.setProfile("scoped", { ...baseProfile(), ownerDid: "did:pkh:eip155:1:0x1111111111111111111111111111111111111111" });
    await expect(refreshOpenKeySession("scoped", host, { openKeyAcquisition: async () => valid })).rejects.toMatchObject({ code: "OPENKEY_OWNER_MISMATCH" });
    expect(await ProfileManager.getSession("scoped")).toBeNull();

    await ProfileManager.setProfile("scoped", baseProfile());
    const forged = "did:pkh:eip155:1:0x2222222222222222222222222222222222222222";
    await refreshOpenKeySession("scoped", host, { openKeyAcquisition: async () => ({ ...valid, ownerDid: forged }) });
    expect((await ProfileManager.getProfile("scoped")).ownerDid).toBe(ownerDid);
    expect(await ProfileManager.getSession("scoped")).toMatchObject({ ownerDid });
  });

  test("sends --expiry to OpenKey as seconds and refuses less than a minute before consent", async () => {
    const received: Array<{ expiry?: unknown }> = [];
    await refreshOpenKeySession("scoped", host, { permissions: requested, expiry: "2h", openKeyAcquisition: async (_did, options) => { received.push(options ?? {}); return proof(); } });
    expect(received[0]!.expiry).toBe("7200s");
    let calls = 0;
    await expect(refreshOpenKeySession("scoped", host, { permissions: requested, expiry: 30_000, openKeyAcquisition: async () => { calls++; return proof(); } }))
      .rejects.toMatchObject({ code: "INVALID_EXPIRY" });
    expect(calls).toBe(0);
  });

  test("an unscoped callback cannot forge the signed-scope marker, owner or expiry", async () => {
    const valid = await proof();
    const ownerless = await ProfileManager.getProfile("scoped");
    const forged = { permissionsSource: "signed-recap", permissions: [], ownerDid: "did:pkh:eip155:1:0x2222222222222222222222222222222222222222", expiresAt: "2099-01-01T00:00:00.000Z" };
    await refreshOpenKeySession("scoped", host, { openKeyAcquisition: async () => ({ ...valid, ...forged }) });
    const saved = await ProfileManager.getSession("scoped") as Record<string, unknown>;
    expect(saved).toMatchObject({ ownerDid, permissionsSource: "signed-recap", permissions: [{ ...requested[0], space: spaceId }] });
    expect(saved.expiresAt).not.toBe(forged.expiresAt);
    // The saved scope is the verified one, so a scoped login for other data cannot replace it.
    const other = [{ ...requested[0]!, path: "other/" }];
    await expect(refreshOpenKeySession("scoped", host, { permissions: other, openKeyAcquisition: async () => proof() })).rejects.toMatchObject({ code: "SESSION_IN_USE" });

    // A callback without a proof, on a profile with no recorded owner and no
    // --expiry, is refused and saves nothing (TC-1053).
    await ProfileManager.clearSession("scoped");
    await ProfileManager.setProfile("scoped", ownerless);
    const { siwe: _siwe, signature: _signature, ...unproven } = valid;
    await expect(refreshOpenKeySession("scoped", host, { openKeyAcquisition: async () => ({ ...unproven, ...forged }) }))
      .rejects.toMatchObject({ code: "OPENKEY_PROOF_INVALID" });
    expect(await ProfileManager.getSession("scoped")).toBeNull();
    expect(await ProfileManager.getProfile("scoped")).toEqual(ownerless);
  });

  test("restores profile, key and session when a commit write fails", async () => {
    const before = { profile: await ProfileManager.getProfile("scoped"), key: await ProfileManager.getKey("scoped") };
    const failing = spyOn(ProfileManager, "setProfile").mockImplementationOnce(async () => {
      throw Object.assign(new Error("EIO: i/o error, write"), { code: "EIO" });
    });
    try {
      await expect(refreshOpenKeySession("scoped", host, { permissions: requested, openKeyAcquisition: async () => proof() })).rejects.toMatchObject({ code: "EIO" });
    } finally {
      failing.mockRestore();
    }
    expect(await ProfileManager.getSession("scoped")).toBeNull();
    expect(await ProfileManager.getProfile("scoped")).toEqual(before.profile);
    expect(await ProfileManager.getKey("scoped")).toEqual(before.key);
  });

  test("an inconsistent profile left by an interrupted write needs --replace-session", async () => {
    // A live session that belongs to another key (a crash between commit writes).
    const otherManager = wasm.createSessionManager();
    const stray = { ...await proof(), verificationMethod: otherManager.getDID("default"), jwk: JSON.parse(otherManager.jwk("default")!), expiresAt: new Date(Date.now() + 3600_000).toISOString() };
    await ProfileManager.setSession("scoped", stray);
    let calls = 0;
    const acquire = async () => { calls++; return proof(); };
    await expect(refreshOpenKeySession("scoped", host, { permissions: requested, openKeyAcquisition: acquire })).rejects.toMatchObject({ code: "PROFILE_STATE_INCONSISTENT" });
    expect(calls).toBe(0);
    await refreshOpenKeySession("scoped", host, { permissions: requested, replaceSession: true, openKeyAcquisition: acquire });
    expect(await ProfileManager.getSession("scoped")).toMatchObject({ verificationMethod: did });
  });

  test("a renewal that adds a signed caveat narrows the live session and needs --replace-session", async () => {
    await refreshOpenKeySession("scoped", host, { permissions: requested, openKeyAcquisition: async () => proof() });
    const unrestricted = await ProfileManager.getSession("scoped");
    // Same service, space, path and action, but signed only for one tenant.
    const narrowed = async () => proof({ caveat: { tenant: "alpha" } });
    await expect(refreshOpenKeySession("scoped", host, { permissions: requested, openKeyAcquisition: narrowed }))
      .rejects.toMatchObject({ code: "SESSION_IN_USE" });
    expect(await ProfileManager.getSession("scoped")).toEqual(unrestricted);

    await refreshOpenKeySession("scoped", host, { permissions: requested, replaceSession: true, openKeyAcquisition: narrowed });
    const saved = await ProfileManager.getSession("scoped") as Record<string, unknown>;
    expect(saved.permissions).toEqual([{ ...requested[0], space: spaceId, caveats: [{ tenant: "alpha" }] }]);
    // Dropping the caveat keeps everything the restricted session held.
    await refreshOpenKeySession("scoped", host, { permissions: requested, openKeyAcquisition: async () => proof() });
    expect((await ProfileManager.getSession("scoped") as Record<string, unknown>).permissions).toEqual([{ ...requested[0], space: spaceId }]);
  });

  test("reports every failure when restoring after a failed commit also fails", async () => {
    const before = await ProfileManager.getProfile("scoped");
    // The commit publishes key and session, then fails writing the profile;
    // the restore then fails to put the key back but still restores the rest.
    const profileWrite = spyOn(ProfileManager, "setProfile").mockImplementationOnce(async () => {
      throw new Error("EIO: i/o error, write profile.json");
    });
    const realSetKey = ProfileManager.setKey.bind(ProfileManager);
    let keyWrites = 0;
    const keyWrite = spyOn(ProfileManager, "setKey").mockImplementation(async (name, value) => {
      if (++keyWrites === 2) throw new Error("ENOSPC: no space left on device, write key.json");
      await realSetKey(name, value);
    });
    let failure: unknown;
    try {
      await refreshOpenKeySession("scoped", host, { permissions: requested, openKeyAcquisition: async () => proof() }).catch((error: unknown) => { failure = error; });
    } finally {
      profileWrite.mockRestore();
      keyWrite.mockRestore();
    }
    expect(failure).toMatchObject({ code: "PROFILE_STATE_INCONSISTENT" });
    const message = failure instanceof Error ? failure.message : "";
    expect(message).toContain("EIO: i/o error, write profile.json");
    expect(message).toContain("ENOSPC: no space left on device, write key.json");
    expect(message).toContain("--replace-session");
    expect(await ProfileManager.getSession("scoped")).toBeNull();
    expect(await ProfileManager.getProfile("scoped")).toEqual(before);
  });

  test("a callback with a SIWE but no signature is refused and saves nothing (TC-1053)", async () => {
    const { signature: _signature, ...unsigned } = await proof();
    await expect(refreshOpenKeySession("scoped", host, { openKeyAcquisition: async () => unsigned }))
      .rejects.toMatchObject({ code: "OPENKEY_PROOF_INVALID" });
    expect(await ProfileManager.getSession("scoped")).toBeNull();
  });

  test("a session naming an owner beside a profile without one is inconsistent", async () => {
    await refreshOpenKeySession("scoped", host, { permissions: requested, openKeyAcquisition: async () => proof() });
    await ProfileManager.setProfile("scoped", baseProfile());
    let calls = 0;
    await expect(refreshOpenKeySession("scoped", host, { permissions: requested, openKeyAcquisition: async () => { calls++; return proof(); } }))
      .rejects.toMatchObject({ code: "PROFILE_STATE_INCONSISTENT" });
    expect(calls).toBe(0);
  });

  test("adds OpenKey's required capability read to the requested scope once", async () => {
    const received: Array<{ permissions?: unknown }> = [];
    const acquire = async (_did: string, options?: { permissions?: unknown }) => { received.push(options ?? {}); return proof(); };
    await refreshOpenKeySession("scoped", host, { permissions: requested, openKeyAcquisition: acquire });
    await refreshOpenKeySession("scoped", host, { permissions: [...requested, capabilityRead], replaceSession: true, openKeyAcquisition: acquire });
    expect(received.map((options) => options.permissions)).toEqual([
      [capabilityRead, ...requested],
      [...requested, capabilityRead],
    ]);
  });

  test("the secrets shorthand resolves to one vault read and one exact decrypt entry", async () => {
    const permissions = await loadManifestPermissions(secretsManifest, "scoped", { allowLogicalSpaces: true, ownerDid });
    expect(permissions).toEqual([
      { service: "tinycloud.kv", space: "secrets", path: "vault/secrets/OPENAI_API_KEY", actions: ["tinycloud.kv/get"] },
      { service: "tinycloud.encryption", space: "encryption", path: `${network}/secrets/openai_api_key`, actions: ["tinycloud.encryption/decrypt"] },
    ]);
    expect(() => validateLoginPermissions(permissions)).not.toThrow();
    // Raw entries alone are not a login space.
    expect(() => validateLoginPermissions(permissions.slice(1))).toThrow(expect.objectContaining({ code: "INVALID_LOGIN_SCOPE" }));
  });

  test("verifies an explicitly requested network decrypt and reports it declined when the owner unticks it", async () => {
    const permissions = await loadManifestPermissions(explicitNetworkManifest, "scoped", { allowLogicalSpaces: true, ownerDid });
    const sent: unknown[] = [];
    const approved = await refreshOpenKeySession("scoped", host, { permissions, openKeyAcquisition: async (_did, options) => { sent.push(options?.permissions); return secretsProof(); } });
    expect(sent[0]).toEqual([{ ...capabilityRead, space: "secrets" }, ...permissions]);
    expect(approved.declined).toEqual([]);
    const keyEntry = { ...networkDecrypt, path: `${network}/secrets/openai_api_key` };
    expect((await ProfileManager.getSession("scoped") as Record<string, unknown>).permissions).toContainEqual(networkDecrypt);
    expect([...permissionTuples([networkDecrypt], ownerDid)].map((tuple) => JSON.parse(tuple)[1])).toEqual(["encryption"]);

    const unticked = await refreshOpenKeySession("scoped", host, { permissions, replaceSession: true, openKeyAcquisition: async () => secretsProof({ decrypt: false }) });
    expect(unticked.declined).toEqual([networkDecrypt, keyEntry]);
  });

  test("a real nested signed decrypt remains declined, not a raw grant", async () => {
    const permissions = await loadManifestPermissions(explicitNetworkManifest, "scoped", { allowLogicalSpaces: true, ownerDid });
    const result = await refreshOpenKeySession("scoped", host, {
      permissions,
      openKeyAcquisition: async () => secretsProof({ nestedDecrypt: true }),
    });
    const saved = await ProfileManager.getSession("scoped") as Record<string, unknown>;
    expect(result.declined).toContainEqual({ service: "tinycloud.encryption", space: "encryption",
      path: network, actions: ["tinycloud.encryption/decrypt"] });
    expect((saved.permissions as PermissionEntry[]).some((entry) =>
      entry.service === "tinycloud.encryption")).toBe(false);
    expect((result.delegationData.permissions as PermissionEntry[]).some((entry) =>
      entry.service === "tinycloud.encryption")).toBe(false);
    const renewed = await refreshOpenKeySession("scoped", host, {
      permissions,
      openKeyAcquisition: async () => secretsProof(),
    });
    expect(renewed.declined).toEqual([]);
    expect((await ProfileManager.getSession("scoped") as Record<string, unknown>).permissions)
      .toContainEqual({ service: "tinycloud.encryption", space: "encryption", path: network,
        actions: ["tinycloud.encryption/decrypt"] });
  });

  test("a previous CLI's real signed nested session does not block a corrected raw renewal", async () => {
    const permissions = await loadManifestPermissions(explicitNetworkManifest, "scoped", { allowLogicalSpaces: true, ownerDid });
    const nestedProof = await secretsProof({ nestedDecrypt: true });
    await refreshOpenKeySession("scoped", host, { permissions, openKeyAcquisition: async () => nestedProof });
    const saved = await ProfileManager.getSession("scoped") as Record<string, unknown>;
    await ProfileManager.setSession("scoped", {
      ...saved,
      permissions: verifySignedSession(nestedProof, key, did).permissions,
    });
    const renewed = await refreshOpenKeySession("scoped", host, { permissions, openKeyAcquisition: async () => secretsProof() });
    expect(renewed.declined).toEqual([]);
  });

  test("refuses a signed raw decrypt grant naming another owner", async () => {
    const otherNetwork = "urn:tinycloud:encryption:did:pkh:eip155:1:0x1111111111111111111111111111111111111111:default";
    const permissions = (await loadManifestPermissions(explicitNetworkManifest, "scoped", { allowLogicalSpaces: true, ownerDid }))
      .map((entry) => entry.service === "tinycloud.encryption" ? { ...entry, path: otherNetwork } : entry);
    const response = await secretsProof({ networkId: otherNetwork });
    await expect(refreshOpenKeySession("scoped", host, { permissions, openKeyAcquisition: async () => response }))
      .rejects.toMatchObject({ code: "OPENKEY_SCOPE_MISMATCH" });
    expect(await ProfileManager.getSession("scoped")).toBeNull();
  });
});

// TC-2276: the user may now sign a lifetime other than the requested one. The ceiling is the longest lifetime the
// signed request allows (its grantLifetimeSeconds) plus the clock-skew allowance; today that equals `--expiry`.
describe("signed expiry ceiling", () => {
  const HOUR = 3600_000;
  const MARGIN = 30_000;

  test("the ceiling is the lifetime the request carried plus 30 seconds, unchanged from --expiry", async () => {
    const received: unknown[] = [];
    const acquire = (lifetimeMs: number) => async (_did: string, options: unknown) => {
      received.push(options);
      return proof({ lifetimeMs });
    };
    // 1h is sent to OpenKey as 3600s, and the ceiling is that lifetime + 30 s.
    await refreshOpenKeySession("scoped", host, { permissions: requested, expiry: "1h", openKeyAcquisition: acquire(HOUR + MARGIN - 1_000) });
    expect(received[0]).toMatchObject({ expiry: "3600s" });
    expect(await ProfileManager.getSession("scoped")).not.toBeNull();
    await ProfileManager.clearSession("scoped");
    await expect(refreshOpenKeySession("scoped", host, { permissions: requested, expiry: "1h", openKeyAcquisition: acquire(HOUR + MARGIN + 1_000) }))
      .rejects.toMatchObject({ code: "OPENKEY_EXPIRY_EXCEEDED" });
    expect(await ProfileManager.getSession("scoped")).toBeNull();
  });

  test("a shorter lifetime picked in the approval is accepted and saved as signed", async () => {
    const picked = await proof({ lifetimeMs: 10 * 60_000 });
    await refreshOpenKeySession("scoped", host, { permissions: requested, expiry: "1h", openKeyAcquisition: async () => picked });
    const saved = await ProfileManager.getSession("scoped") as { expiresAt?: string };
    expect(saved.expiresAt).toBe(/Expiration Time: (.+)/.exec(picked.siwe)?.[1]);
    expect(Date.parse(saved.expiresAt!) - Date.now()).toBeLessThan(11 * 60_000);
  });

  test("a pick above the maximum is refused and nothing is saved", async () => {
    const tooLong = await proof({ lifetimeMs: 2 * HOUR });
    await expect(refreshOpenKeySession("scoped", host, { permissions: requested, expiry: "1h", openKeyAcquisition: async () => tooLong }))
      .rejects.toMatchObject({ code: "OPENKEY_EXPIRY_EXCEEDED" });
    expect(await ProfileManager.getSession("scoped")).toBeNull();
  });
});

// TC-2276 (PR B): a plain paste link opts in to a user-chosen expiry (`expiryChangeable`), so the CLI accepts the lifetime
// the owner signed as long as it is more than 60 s away (there is no upper bound) instead of `--expiry` + 30 s. Every path
// that did not send the opt-in keeps the `--expiry` ceiling.
describe("paste-link expiry opt-in", () => {
  const DAY = 86_400_000;
  const lastLine = (siwe: string) => /Expiration Time: (.+)/.exec(siwe)![1]!;
  const loginWith = (lifetimeMs: number, options: Record<string, unknown> = {}) =>
    refreshOpenKeySession("scoped", host, {
      permissions: requested, paste: true, ...options,
      openKeyAcquisition: async () => proof({ lifetimeMs }),
    });

  test("plain paste login asks for the opt-in and no renewal lease; --paste --renew and non-paste logins do not opt in", async () => {
    const seen: Array<Record<string, unknown>> = [];
    const acquire = async (_did: string, options: unknown) => { seen.push(options as Record<string, unknown>); return proof(); };
    await refreshOpenKeySession("scoped", host, { permissions: requested, paste: true, expiry: "7d", openKeyAcquisition: acquire });
    await ProfileManager.clearSession("scoped");
    await refreshOpenKeySession("scoped", host, { permissions: requested, expiry: "7d", openKeyAcquisition: acquire });
    await ProfileManager.clearSession("scoped");
    await refreshOpenKeySession("scoped", host, { permissions: requested, paste: true, renew: true, expiry: "7d", openKeyAcquisition: acquire });
    await ProfileManager.clearSession("scoped");
    await refreshOpenKeySession("scoped", host, { permissions: requested, paste: true, renew: 180 * 86_400, expiry: "7d", openKeyAcquisition: acquire });
    expect(seen[0]).toMatchObject({ paste: true, expiry: "604800s", expiryChangeable: true });
    expect(seen[0]!.renewalLeaseSeconds).toBeUndefined();
    expect(seen[1]!.expiryChangeable).toBeUndefined();
    // With `--renew` the paste login is the signed approval link with a code handoff: the grant's length is the one asked.
    expect(seen[2]).toMatchObject({ paste: true, renewalLeaseSeconds: 90 * 86_400 });
    expect(seen[2]!.expiryChangeable).toBeUndefined();
    expect(seen[3]).toMatchObject({ paste: true, renewalLeaseSeconds: 180 * 86_400 });
    expect(seen[3]!.expiryChangeable).toBeUndefined();
  });

  test("a longer pick is accepted and saved as signed: 30 d and 1 y on --expiry 7d, 9 y on 7d, and 9 y with no --expiry", async () => {
    for (const [lifetimeMs, expiry] of [[30 * DAY, "7d"], [365 * DAY, "7d"], [9 * 365 * DAY, "7d"], [9 * 365 * DAY, undefined]] as const) {
      await ProfileManager.clearSession("scoped");
      const picked = await proof({ lifetimeMs });
      await refreshOpenKeySession("scoped", host, { permissions: requested, paste: true, ...(expiry ? { expiry } : {}), openKeyAcquisition: async () => picked });
      const saved = await ProfileManager.getSession("scoped") as { expiresAt?: string };
      expect(saved.expiresAt).toBe(lastLine(picked.siwe));
      expect(Date.parse(saved.expiresAt!) - Date.now()).toBeGreaterThan(lifetimeMs - 60_000);
    }
  });

  test("there is no upper bound: an 11 year and a 30 year pick are accepted and saved as signed", async () => {
    for (const [lifetimeMs, expiry] of [[11 * 365 * DAY, "7d"], [30 * 365 * DAY, "7d"], [3651 * DAY, undefined]] as const) {
      await ProfileManager.clearSession("scoped");
      const picked = await proof({ lifetimeMs });
      await refreshOpenKeySession("scoped", host, { permissions: requested, paste: true, ...(expiry ? { expiry } : {}), openKeyAcquisition: async () => picked });
      const saved = await ProfileManager.getSession("scoped") as { expiresAt?: string };
      expect(saved.expiresAt).toBe(lastLine(picked.siwe));
      expect(Date.parse(saved.expiresAt!) - Date.now()).toBeGreaterThan(lifetimeMs - 60_000);
    }
  });

  test("a signed expiry of 60 seconds or less is refused; a little over is accepted", async () => {
    for (const lifetimeMs of [30_000, 55_000]) {
      await expect(loginWith(lifetimeMs, { expiry: "1h" })).rejects.toMatchObject({
        code: "OPENKEY_EXPIRY_TOO_SHORT",
        message: expect.stringContaining("60 seconds"),
      });
      expect(await ProfileManager.getSession("scoped")).toBeNull();
    }
    await loginWith(90_000, { expiry: "1h" });
    expect(await ProfileManager.getSession("scoped")).not.toBeNull();
  });

  test("an already-expired result is still AUTH_EXPIRED", async () => {
    await expect(refreshOpenKeySession("scoped", host, { permissions: requested, paste: true, openKeyAcquisition: async () => proof({ expired: true }) }))
      .rejects.toMatchObject({ code: "AUTH_EXPIRED" });
  });

  test("an unscoped paste login (no permissions) gets the same rule: a longer pick, even 11 years, is saved as signed; 60 seconds or less is refused", async () => {
    const unscoped = (lifetimeMs: number, options: Record<string, unknown> = {}) =>
      refreshOpenKeySession("scoped", host, { paste: true, expiry: "7d", ...options, openKeyAcquisition: async () => proof({ lifetimeMs }) });
    await unscoped(30 * DAY);
    const saved = await ProfileManager.getSession("scoped") as { expiresAt?: string; siwe: string };
    expect(saved.expiresAt).toBe(lastLine(saved.siwe));
    expect(Date.parse(saved.expiresAt!) - Date.now()).toBeGreaterThan(29 * DAY);
    await ProfileManager.clearSession("scoped");
    await unscoped(11 * 365 * DAY);
    const long = await ProfileManager.getSession("scoped") as { expiresAt?: string; siwe: string };
    expect(long.expiresAt).toBe(lastLine(long.siwe));
    expect(Date.parse(long.expiresAt!) - Date.now()).toBeGreaterThan(11 * 365 * DAY - 60_000);
    await ProfileManager.clearSession("scoped");
    await expect(unscoped(30_000)).rejects.toMatchObject({ code: "OPENKEY_EXPIRY_TOO_SHORT" });
    expect(await ProfileManager.getSession("scoped")).toBeNull();
  });

  test("an unscoped login without --paste still refuses a longer pick", async () => {
    await expect(refreshOpenKeySession("scoped", host, { expiry: "7d", openKeyAcquisition: async () => proof({ lifetimeMs: 30 * DAY }) }))
      .rejects.toMatchObject({ code: "OPENKEY_EXPIRY_EXCEEDED" });
    expect(await ProfileManager.getSession("scoped")).toBeNull();
  });

  test("without the opt-in the --expiry ceiling still refuses a longer pick", async () => {
    for (const lifetimeMs of [30 * DAY, 365 * DAY]) {
      await expect(refreshOpenKeySession("scoped", host, {
        permissions: requested, expiry: "7d", openKeyAcquisition: async () => proof({ lifetimeMs }),
      })).rejects.toMatchObject({ code: "OPENKEY_EXPIRY_EXCEEDED", message: expect.stringContaining("--expiry") });
      expect(await ProfileManager.getSession("scoped")).toBeNull();
    }
  });

  describe("with a live session", () => {
    async function liveThirtyDays() {
      await refreshOpenKeySession("scoped", host, {
        permissions: requested, expiry: "30d", openKeyAcquisition: async () => proof({ lifetimeMs: 30 * DAY }),
      });
      return await ProfileManager.getSession("scoped") as { expiresAt: string };
    }

    test("the pre-consent shorten check does not use --expiry for a paste login, so a longer pick can still be made", async () => {
      const live = await liveThirtyDays();
      let calls = 0;
      const picked = await proof({ lifetimeMs: 60 * DAY });
      await refreshOpenKeySession("scoped", host, {
        permissions: requested, paste: true, expiry: "7d",
        openKeyAcquisition: async () => { calls++; return picked; },
      });
      expect(calls).toBe(1);
      const saved = await ProfileManager.getSession("scoped") as { expiresAt: string };
      expect(saved.expiresAt).toBe(lastLine(picked.siwe));
      expect(Date.parse(saved.expiresAt)).toBeGreaterThan(Date.parse(live.expiresAt));
    });

    test("a paste pick shorter than the live session is still refused at commit, from the signed value, and changes nothing", async () => {
      const live = await liveThirtyDays();
      let calls = 0;
      await expect(refreshOpenKeySession("scoped", host, {
        permissions: requested, paste: true, expiry: "7d",
        openKeyAcquisition: async () => { calls++; return proof({ lifetimeMs: 1 * DAY }); },
      })).rejects.toMatchObject({ code: "SESSION_IN_USE" });
      expect(calls).toBe(1);
      expect(await ProfileManager.getSession("scoped")).toMatchObject({ expiresAt: live.expiresAt });
    });

    test("without --paste the pre-consent check still refuses a login that would shorten the live session", async () => {
      const live = await liveThirtyDays();
      let calls = 0;
      await expect(refreshOpenKeySession("scoped", host, {
        permissions: requested, expiry: "7d",
        openKeyAcquisition: async () => { calls++; return proof({ lifetimeMs: 7 * DAY }); },
      })).rejects.toMatchObject({ code: "SESSION_IN_USE" });
      expect(calls).toBe(0);
      expect(await ProfileManager.getSession("scoped")).toMatchObject({ expiresAt: live.expiresAt });
    });
  });
});
