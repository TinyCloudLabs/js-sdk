import "./test-bootstrap.mjs";
import {
  additionalDelegationsPath,
  profileConfigPath,
  sessionPath,
  writeJsonAtomic,
} from "../src/state.js";
import type { PermissionEntry } from "@tinycloud/sdk-core";
import { assertPrivateTestEnvironment } from "./private-home.mjs";

export interface StoredRuntimeDelegation {
  readonly cid: string;
  readonly spaceId: string;
  readonly path: string;
  readonly actions: readonly string[];
  readonly ownerAddress: string;
  readonly chainId: number;
  readonly expiry: Date;
  readonly delegateDID: string;
  readonly delegationHeader: { readonly Authorization: string };
  readonly host?: string;
}

/** One HTTP request the loopback node received; Authorization only as its SHA-256. */
export interface HermeticRequest {
  readonly method: string;
  readonly path: string;
  readonly authorizationSha256?: string;
}

interface HermeticEncryptedNode {
  readonly host: string;
  readonly restorableSession: {
    readonly chainId: number;
    readonly spaceId: string;
    readonly verificationMethod: string;
  } & Record<string, unknown>;
  readonly ownerRestorableSession: HermeticEncryptedNode["restorableSession"];
  readonly ownerPrivateKey: string;
  readonly ownerDid: string;
  readonly accountSpaceId: string;
  readonly applicationsSpaceId: string;
  readonly permissions: readonly PermissionEntry[];
  readonly unrelatedAudience: string;
  /** Every HTTP request the loopback node received, in order. */
  requests(): readonly HermeticRequest[];
  failDelegate(status: number | null): void;
  /** Every capability of every verified `/invoke` invocation, in order. */
  invocations(): readonly { readonly service: string; readonly action: string; readonly space: string; readonly path: string }[];
  createRotatedRestorableSession(): Promise<HermeticEncryptedNode["restorableSession"]>;
  mintDelegation(): Promise<StoredRuntimeDelegation>;
  mintDelegationWithPermissions(permissions: PermissionEntry[]): Promise<StoredRuntimeDelegation>;
  mintDelegationForAudience(audience: string): Promise<StoredRuntimeDelegation>;
  /** A real delegation the loopback node refuses to activate. */
  mintUntrustedDelegation(): Promise<StoredRuntimeDelegation>;
  readAndDecrypt(node: unknown, delegation: unknown): Promise<void>;
  assertNarrowDelegatedReadAndDecrypt(delegation: unknown, expectedSigningIssuer?: string): void;
  assertDelegatedKvResources(resources: readonly string[]): void;
  stop(): void;
}

export interface AuthRuntimeFixtureOptions {
  readonly delegateBasePermissions?: boolean;
  readonly secretPayloadValue?: string;
  readonly secretPresent?: boolean;
  /** Seal the canary secret to its own key; `permissions` then names decrypt on that key. */
  readonly secretSealedToKey?: boolean;
}

export interface AuthRuntimeFixture {
  readonly profile: string;
  readonly ownerProfile: string;
  readonly sessionDid: string;
  readonly hermetic: HermeticEncryptedNode;
}

/**
 * Persists a real node-sdk session so operations tests exercise the same
 * fresh-runtime restore path used after a process restart.
 */
export async function createAuthRuntimeFixture(
  options: AuthRuntimeFixtureOptions = {},
): Promise<AuthRuntimeFixture> {
  assertPrivateTestEnvironment();
  const moduleUrl = new URL(
    "../../node-sdk/src/test-support/hermetic-encrypted-node.ts",
    import.meta.url,
  ).href;
  const module = await import(moduleUrl) as {
    createHermeticEncryptedNode(
      options?: AuthRuntimeFixtureOptions,
    ): Promise<HermeticEncryptedNode>;
  };
  const hermetic = await module.createHermeticEncryptedNode(options);
  const profile = "delegate";
  const ownerProfile = "owner";
  const sessionDid = hermetic.restorableSession.verificationMethod.split("#", 1)[0]!;

  try {
    await writeJsonAtomic(profileConfigPath(profile), {
      name: profile,
      host: hermetic.host,
      tinycloudRegistryUrl: hermetic.host,
      chainId: hermetic.restorableSession.chainId,
      spaceName: "secrets",
      spaceId: hermetic.restorableSession.spaceId,
      did: sessionDid,
      sessionDid,
      posture: "delegate-session",
      operatorType: "agent",
      authMethod: "openkey",
      createdAt: "2026-07-15T00:00:00.000Z",
    });
    await writeJsonAtomic(sessionPath(profile), hermetic.restorableSession);
    await writeJsonAtomic(profileConfigPath(ownerProfile), {
      name: ownerProfile,
      host: hermetic.host,
      tinycloudRegistryUrl: hermetic.host,
      chainId: hermetic.ownerRestorableSession.chainId,
      spaceName: "secrets",
      spaceId: hermetic.ownerRestorableSession.spaceId,
      did: hermetic.ownerDid,
      sessionDid: hermetic.ownerRestorableSession.verificationMethod.split("#", 1)[0],
      posture: "local-owner-key",
      operatorType: "human",
      authMethod: "local",
      privateKey: hermetic.ownerPrivateKey,
      address: hermetic.ownerRestorableSession.address,
      createdAt: "2026-07-15T00:00:00.000Z",
    });
    await writeJsonAtomic(sessionPath(ownerProfile), hermetic.ownerRestorableSession);
  } catch (error) {
    hermetic.stop();
    throw error;
  }

  return { profile, ownerProfile, sessionDid, hermetic };
}

/**
 * Persist real compact delegations as `tinycloud.auth.import` stores them:
 * bound to a request for the fixture's full permission plan. Display metadata
 * is deliberately not authority.
 */
export async function persistRuntimeDelegations(
  fixture: AuthRuntimeFixture,
  delegations: readonly StoredRuntimeDelegation[],
): Promise<void> {
  assertPrivateTestEnvironment();
  await writeJsonAtomic(
    additionalDelegationsPath(fixture.profile),
    delegations.map((delegation) => ({
      delegation,
      permissions: [{
        service: "tinycloud.kv",
        path: "display-only",
        actions: ["tinycloud.kv/*"],
      }],
      authorityRequest: {
        requestId: "req_fixture_plan",
        requested: fixture.hermetic.permissions,
      },
    })),
  );
}
