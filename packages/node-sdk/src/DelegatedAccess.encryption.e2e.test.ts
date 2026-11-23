import { mkdtempSync, rmSync } from "node:fs";
import { randomBytes } from "node:crypto";
import { afterAll, beforeAll, describe, expect, test } from "bun:test";
import { secretReadPermissions, type InlineEncryptedEnvelope } from "@tinycloud/sdk-services";
import type { DelegatedAccess } from "./DelegatedAccess";
import { deserializeDelegation, serializeDelegation, type PortableDelegation } from "./delegation";
import { NodeWasmBindings } from "./NodeWasmBindings";
import "./nodeDefaults";
import "./replication/node-loader";
import { TinyCloudNode } from "./TinyCloudNode";
import { startLocalNode, type LocalNode } from "./test-support/local-node";
import { startUnregisteredLocationRegistry, type UnregisteredLocationRegistry } from "./test-support/unregistered-location-registry";

// Never touch a real home: point HOME and tool homes at a throwaway dir first.
const testHome = mkdtempSync("/var/tmp/delegated-encryption.");
if (!testHome.startsWith("/var/tmp/delegated-encryption.")) throw new Error("test home guard failed");
for (const name of ["HOME", "XDG_CONFIG_HOME", "XDG_STATE_HOME", "XDG_DATA_HOME", "COURIER_HOME", "TC_HOME"]) {
  process.env[name] = testHome;
}
afterAll(() => rmSync(testHome, { recursive: true, force: true }));

const nodeBinary = process.env.TC_REPLICATION_E2E_NODE_BIN;

// An embedded app runs a session-only node (no wallet, no SIWE session of its
// own) and receives one delegation per space from the host's session. Its
// DelegatedAccess decrypts and reads secrets under that delegation alone.
describe.skipIf(!nodeBinary)(
  "DelegatedAccess decrypts under the delegation on a real node",
  () => {
    let node: LocalNode | undefined;
    let host: string;
    let registry: UnregisteredLocationRegistry;
    let owner: TinyCloudNode;
    let secretsSpace: string;
    let primarySpace: string;
    let networkId: string;
    let envelope: InlineEncryptedEnvelope;

    const plaintext = new TextEncoder().encode("delegated plaintext");

    const sessionOnlyChild = () =>
      new TinyCloudNode({
        host,
        tinycloudRegistryUrl: registry.url.origin,
        wasmBindings: new NodeWasmBindings(),
        autoBootstrapAccount: false,
      });

    // The host side: `delegateTo` the child's bare session DID, then the wire
    // round trip an iframe sees.
    async function grant(
      recipient: TinyCloudNode,
      entries: Parameters<TinyCloudNode["delegateTo"]>[1],
      expiry: string | number = "1h",
    ): Promise<{ delegation: PortableDelegation; access: DelegatedAccess }> {
      const issued = await owner.delegateTo(recipient.did.split("#")[0]!, entries, {
        expiry,
        disableSubDelegation: true,
      });
      const delegation = deserializeDelegation(serializeDelegation(issued.delegation));
      return { delegation, access: await recipient.useDelegation(delegation) };
    }

    // Decrypt on the secret's own key (TC-3284), derived from the KV path. A
    // child can't hold the `secrets/` key prefix (TC-2140), so the
    // all-secrets grant names API_KEY's key: the one secret those tests read.
    const secretsEntries = (path = "vault/secrets/") => [
      { service: "tinycloud.kv", space: secretsSpace, path, actions: ["get"] },
      secretReadPermissions(networkId, path.slice("vault/secrets/".length) || "API_KEY")[1],
    ];

    const decrypt = (access: DelegatedAccess) =>
      access.encryption.decryptEnvelope(envelope, { proofs: [access.restorable.delegationCid] });

    beforeAll(async () => {
      registry = startUnregisteredLocationRegistry();
      node = await startLocalNode(nodeBinary!, "/var/tmp/delegated-encryption-node-");
      host = node.host;

      // Delegating a secret's own key needs it in the owner's signed session,
      // asked for explicitly as Secret Manager does (TC-3284): the plain
      // defaults plus the `secrets/` keys. Imported in place: the TC-3801
      // test ruling confines this edit to the sign-in lines.
      const privateKey = randomBytes(32).toString("hex");
      const { PrivateKeySigner } = await import("./signers/PrivateKeySigner");
      const { composeManifestRequest } = await import("@tinycloud/sdk-core");
      const ownerNetwork = `urn:tinycloud:encryption:did:pkh:eip155:1:${await new PrivateKeySigner(privateKey).getAddress()}:default`;
      const capabilityRequest = composeManifestRequest([{
        app_id: "delegated-encryption.test", name: "Delegated encryption e2e", prefix: "", space: "default", defaults: "all",
        permissions: [
          { service: "tinycloud.kv", space: "secrets", path: "vault/secrets/", actions: ["get", "put", "del", "list", "metadata"] },
          { service: "tinycloud.kv", space: "applications", path: "vault/secrets/", actions: ["get", "put", "del", "list", "metadata"] },
        ],
      }]);
      capabilityRequest.resources.push(
        { service: "tinycloud.encryption", space: "encryption", path: ownerNetwork, actions: ["tinycloud.encryption/decrypt"], skipPrefix: true },
        { service: "tinycloud.encryption", space: "encryption", path: `${ownerNetwork}/secrets/`, actions: ["tinycloud.encryption/decrypt", "tinycloud.encryption/key.create"], skipPrefix: true },
      );
      owner = new TinyCloudNode({
        host,
        tinycloudRegistryUrl: registry.url.origin,
        privateKey,
        wasmBindings: new NodeWasmBindings(),
        domain: "delegated-encryption.test",
        autoCreateSpace: true,
        capabilityRequest,
      });
      await owner.signIn();
      await owner.waitForAccountRegistrySync();
      primarySpace = owner.spaceId!;
      secretsSpace = await owner.ensureOwnedSpaceHosted("secrets");
      const network = await owner.ensureEncryptionNetwork();
      networkId = network.networkId;
      for (const [space, name, value] of [
        [secretsSpace, "API_KEY", "secrets-space-value"],
        [secretsSpace, "OTHER_KEY", "other-value"],
        [primarySpace, "PRIMARY_KEY", "primary-space-value"],
      ] as const) {
        const put = await owner.secretsForSpace(space).put(name, value, { namedKey: true });
        expect(put.ok, JSON.stringify(put.ok ? undefined : put.error)).toBe(true);
      }
      const encrypted = await owner.encryption.encryptToNetwork(networkId, plaintext);
      if (!encrypted.ok) throw new Error(JSON.stringify(encrypted.error));
      envelope = encrypted.data;
    }, 120_000);

    afterAll(async () => {
      await node?.stop();
      registry?.stop(true);
    });

    test("a session-only child decrypts a secret on its own key with only the delegation, and is refused a raw network decrypt", async () => {
      const recipient = sessionOnlyChild();
      expect(recipient.isSessionOnly).toBe(true);
      const { access } = await grant(recipient, secretsEntries());

      // The stored record is sealed to API_KEY's own key, never to the network.
      const record = await access.kv.get<unknown>("vault/secrets/API_KEY");
      if (!record.ok) throw new Error(JSON.stringify(record.error));
      const raw = record.data.data;
      const stored = (typeof raw === "string" ? JSON.parse(raw) : raw) as Record<string, unknown>;
      expect({ v: stored.v, keyPath: stored.keyPath, networkId: stored.networkId }).toEqual({
        v: 2,
        keyPath: "secrets/api_key",
        networkId,
      });

      // Opening it is one decrypt on exactly that key, under the delegation.
      expect(await access.readSecret({ name: "API_KEY" })).toEqual({
        status: "ok",
        value: "secrets-space-value",
      });

      // The writer stores the AAD but does not authenticate it, so this record reads as legacy_unverified,
      // still readable on its own key under namedKeyOnly.
      expect(await access.readSecretWithBinding({ name: "API_KEY" })).toEqual({
        status: "legacy_unverified",
        value: "secrets-space-value",
        reason: "aad_unbound",
        keyBound: true,
      });

      // The delegation names one secret's key, not the network: the node
      // refuses a raw network decrypt.
      const decrypted = await decrypt(access);
      expect(decrypted.ok ? undefined : decrypted.error).toMatchObject({
        code: "DECRYPT_DENIED",
        permissionHint: { service: "tinycloud.encryption", path: networkId, actions: ["tinycloud.encryption/decrypt"] },
      });
      // The child never became signed in: nothing outside the access gained authority.
      expect(recipient.isSessionOnly).toBe(true);
      expect(recipient.restorableSession).toBeUndefined();
    }, 120_000);

    test("without a decrypt grant the secret read is refused at decrypt", async () => {
      const { access } = await grant(sessionOnlyChild(), [secretsEntries()[0]!]);
      const result = await access.readSecret({ name: "API_KEY" });
      expect(result.status).toBe("permission_required");
      expect(result.status === "permission_required" && result.hint.service).toBe("tinycloud.encryption");
    }, 120_000);

    test("after the owner revokes the delegation, decrypt and secret reads fail", async () => {
      const { delegation, access } = await grant(sessionOnlyChild(), secretsEntries());
      expect((await access.readSecret({ name: "API_KEY" })).status).toBe("ok");

      const receipt = await owner.revokeDelegation(delegation.cid);
      expect(receipt.ok, JSON.stringify(receipt.ok ? undefined : receipt.error)).toBe(true);

      expect((await access.readSecret({ name: "API_KEY" })).status).not.toBe("ok");
    }, 120_000);

    test("a delegation for one space cannot read another space's secret", async () => {
      const recipient = sessionOnlyChild();
      const { delegation, access } = await grant(recipient, secretsEntries());
      // The other space's record is not in this space.
      expect(await access.readSecret({ name: "PRIMARY_KEY" })).toEqual({ status: "not_found" });

      // Point the same signed chain at the owner's primary space: the node
      // binds it to the space it was issued for.
      const retargeted = await recipient.useDelegation({ ...delegation, spaceId: primarySpace });
      const result = await retargeted.readSecret({ name: "PRIMARY_KEY" });
      expect(result).not.toHaveProperty("value");
      expect(["permission_required", "read_failed"]).toContain(result.status);
      const record = await retargeted.kv.get("vault/secrets/PRIMARY_KEY");
      expect(record.ok ? undefined : record.error.code).toBe("AUTH_UNAUTHORIZED");
    }, 120_000);

    test("a delegation for one secret cannot read another secret", async () => {
      const { access } = await grant(sessionOnlyChild(), secretsEntries("vault/secrets/API_KEY"));
      expect(await access.readSecret({ name: "API_KEY" })).toEqual({
        status: "ok",
        value: "secrets-space-value",
      });
      const other = await access.readSecret({ name: "OTHER_KEY" });
      expect(other).not.toHaveProperty("value");
      expect(["permission_required", "read_failed"]).toContain(other.status);
      const record = await access.kv.get("vault/secrets/OTHER_KEY");
      expect(record.ok ? undefined : record.error.code).toBe("AUTH_UNAUTHORIZED");
    }, 120_000);

    test("a named-key grant for secret A decrypts A and is refused on B", async () => {
      const { access } = await grant(sessionOnlyChild(), [
        { service: "tinycloud.kv", space: secretsSpace, path: "vault/secrets/", actions: ["get"] },
        secretReadPermissions(networkId, "API_KEY")[1],
      ]);
      expect(await access.readSecret({ name: "API_KEY" })).toEqual({ status: "ok", value: "secrets-space-value" });
      // B's record is readable under the KV grant; its key is not.
      expect(await access.readSecret({ name: "OTHER_KEY" })).toEqual({
        status: "permission_required",
        hint: {
          service: "tinycloud.encryption",
          path: `${networkId}/secrets/other_key`,
          actions: ["tinycloud.encryption/decrypt"],
        },
      });
    }, 120_000);

    test("an exact-key grant refuses a network-sealed secret without a network decrypt; the wallet owner reads both", async () => {
      // A record an older client sealed to the network key. `getBaseVault` is
      // private; only a vault write without a key path can make one now.
      const ownerVaults = owner as unknown as {
        getBaseVault(space: string): { put(key: string, value: unknown): Promise<{ ok: boolean }> };
      };
      const legacy = await ownerVaults.getBaseVault(secretsSpace).put("secrets/LEGACY_KEY", {
        value: "legacy-value", createdAt: "2026-01-01T00:00:00.000Z", updatedAt: "2026-01-01T00:00:00.000Z",
      });
      expect(legacy.ok).toBe(true);
      const { access } = await grant(sessionOnlyChild(), [
        { service: "tinycloud.kv", space: secretsSpace, path: "vault/secrets/LEGACY_KEY", actions: ["get"] },
        secretReadPermissions(networkId, "LEGACY_KEY")[1],
      ]);
      expect(await access.readSecret({ name: "LEGACY_KEY" })).toEqual({ status: "legacy_envelope" });

      // The wallet owner's get asks for API_KEY's own key; the network one opens LEGACY_KEY.
      for (const [name, value] of [["API_KEY", "secrets-space-value"], ["LEGACY_KEY", "legacy-value"]] as const) {
        expect(await owner.secretsForSpace(secretsSpace).get(name)).toEqual({ ok: true, data: value });
      }
    }, 120_000);

    test("an owner without a secret's own key: reads ask for exactly that key, and only an opted-in get signs", async () => {
      const hint = { service: "tinycloud.encryption", path: `${networkId}/secrets/other_key`, actions: ["tinycloud.encryption/decrypt"] };
      const signer = (owner as unknown as { signer: NonNullable<ConstructorParameters<typeof TinyCloudNode>[0]["signer"]> }).signer;
      // The same wallet signed in with the owner defaults: the network decrypt only, never a
      // secrets/ key (that comes only from an explicit capability request).
      const { ownerFullAccess } = await import("@tinycloud/sdk-core");
      const plain = new TinyCloudNode({
        host,
        tinycloudRegistryUrl: registry.url.origin,
        signer,
        wasmBindings: new NodeWasmBindings(),
        domain: "delegated-encryption.test",
        ...ownerFullAccess(),
      });
      await plain.signIn();
      expect(await plain.readSecret({ space: secretsSpace, name: "OTHER_KEY" })).toEqual({ status: "permission_required", hint });

      // A background get (no opt-in) never signs: DECRYPT_DENIED naming the key, from the wallet node too.
      const signMessage = signer.signMessage;
      let signatures = 0;
      signer.signMessage = (message) => {
        signatures++;
        return signMessage.call(signer, message);
      };
      try {
        const background = await plain.secretsForSpace(secretsSpace).get("OTHER_KEY");
        expect(background.ok ? undefined : background.error).toMatchObject({ code: "DECRYPT_DENIED", key: "secrets/OTHER_KEY", permissionHint: hint });
        expect(signatures).toBe(0);

        // The same session restored without a signer cannot ask for more.
        const restored = sessionOnlyChild();
        await restored.restoreSession({ ...plain.restorableSession!, tinycloudHosts: [host] });
        expect(restored.isSessionOnly).toBe(true);
        const denied = await restored.secretsForSpace(secretsSpace).get("OTHER_KEY", { requestPermission: true });
        expect(denied.ok ? undefined : denied.error).toMatchObject({ code: "DECRYPT_DENIED", key: "secrets/OTHER_KEY", permissionHint: hint });
        const put = await restored.secretsForSpace(secretsSpace).put("OTHER_KEY", "overwritten", { namedKey: true });
        expect(put.ok ? undefined : put.error.code).toBe("PERMISSION_DENIED");
        expect(signatures).toBe(0);

        // An opted-in get asks the wallet for the key and reads it; the value was never overwritten.
        expect(await plain.secretsForSpace(secretsSpace).get("OTHER_KEY", { requestPermission: true })).toEqual({ ok: true, data: "other-value" });
        expect(signatures).toBeGreaterThan(0);
      } finally {
        signer.signMessage = signMessage;
      }
    }, 120_000);

    test("each access decrypts only with its own delegation", async () => {
      const recipient = sessionOnlyChild();
      // X carries decrypt; Y reads the record but has no decrypt of its own.
      await grant(recipient, secretsEntries("vault/secrets/API_KEY"));
      const { access: accessY } = await grant(recipient, [secretsEntries("vault/secrets/OTHER_KEY")[0]!]);
      const result = await accessY.readSecret({ name: "OTHER_KEY" });
      expect(result.status).toBe("permission_required");
      expect(result.status === "permission_required" && result.hint.service).toBe("tinycloud.encryption");
    }, 120_000);

    test("an access with its own decrypt keeps working after another delegation is revoked", async () => {
      const recipient = sessionOnlyChild();
      const { delegation: x } = await grant(recipient, secretsEntries("vault/secrets/API_KEY"));
      const { access: accessY } = await grant(recipient, secretsEntries("vault/secrets/OTHER_KEY"));
      const receipt = await owner.revokeDelegation(x.cid);
      expect(receipt.ok, JSON.stringify(receipt.ok ? undefined : receipt.error)).toBe(true);
      expect(await accessY.readSecret({ name: "OTHER_KEY" })).toEqual({ status: "ok", value: "other-value" });
    }, 120_000);

    test("an expired delegation no longer decrypts", async () => {
      const { access } = await grant(sessionOnlyChild(), secretsEntries(), 5_000);
      expect((await access.readSecret({ name: "API_KEY" })).status).toBe("ok");

      // A real wait: the node checks expiry against its own wall clock, in
      // whole seconds, which fake timers in this process cannot move.
      await Bun.sleep(access.delegation.expiry.getTime() - Date.now() + 2_000);
      expect((await access.readSecret({ name: "API_KEY" })).status).not.toBe("ok");
    }, 120_000);

    // Non-secret data still opens on the network itself (TC-3801): a delegation
    // naming the network decrypts, and stops at revoke and at expiry. It also
    // carries the secrets kv get the owner holds, as the pre-TC-3801 grant did:
    // this node refuses to revoke an encryption-only delegation (403
    // Unauthorized Revoker). The kv get reads only ciphertext.
    const networkDecrypt = () => [
      secretsEntries()[0]!,
      { service: "tinycloud.encryption", path: networkId, actions: ["tinycloud.encryption/decrypt"] },
    ];
    const expectDecrypts = async (access: DelegatedAccess) => {
      const opened = await decrypt(access);
      if (!opened.ok) throw new Error(JSON.stringify(opened.error));
      expect(new TextDecoder().decode(opened.data)).toBe("delegated plaintext");
    };

    test("a network decrypt delegation opens non-secret network data, and stops once revoked", async () => {
      const { delegation, access } = await grant(sessionOnlyChild(), networkDecrypt());
      await expectDecrypts(access);

      const receipt = await owner.revokeDelegation(delegation.cid);
      expect(receipt.ok, JSON.stringify(receipt.ok ? undefined : receipt.error)).toBe(true);

      expect((await decrypt(access)).ok).toBe(false);
    }, 120_000);

    test("a network decrypt delegation stops decrypting once it expires", async () => {
      const { access } = await grant(sessionOnlyChild(), networkDecrypt(), 5_000);
      await expectDecrypts(access);

      // A real wait, as above: the node checks expiry on its own clock.
      await Bun.sleep(access.delegation.expiry.getTime() - Date.now() + 2_000);
      expect((await decrypt(access)).ok).toBe(false);
    }, 120_000);

    // Naomi 13:35:53Z: the 64-byte cap is inclusive. A 64-byte name in a
    // 64-byte scope is sealed to and read from its own key on the real node;
    // 65 is refused before anything is asked, written or read through the root.
    test("a 64-byte name in a 64-byte scope writes and reads on its own key; 65 is refused with nothing written", async () => {
      const name = `A${"B".repeat(63)}`;
      const scope = "s".repeat(64);
      const secrets = owner.secretsForSpace(secretsSpace);

      const put = await secrets.put(name, "longest-value", { scope, namedKey: true });
      expect(put.ok, JSON.stringify(put.ok ? undefined : put.error)).toBe(true);
      const record = await owner.kvForSpace(secretsSpace).get<unknown>(`vault/secrets/scoped/${scope}/${name}`);
      if (!record.ok) throw new Error(JSON.stringify(record.error));
      const raw = record.data.data;
      const stored = (typeof raw === "string" ? JSON.parse(raw) : raw) as Record<string, unknown>;
      expect({ v: stored.v, keyPath: stored.keyPath }).toEqual({ v: 2, keyPath: `secrets/scoped/${scope}/${name.toLowerCase()}` });
      expect(await secrets.get(name, { scope, requestPermission: true })).toEqual({ ok: true, data: "longest-value" });

      // Naomi 14:56:25Z (TC-3801): a put of a name over 64 is refused with Monica's words; the gets, the scope row and
      // "nothing written" are unchanged.
      const tooLongPut = `This secret wasn't saved: its name is ${name.length + 1} characters, and names can be at most 64. Choose a shorter name.`;
      const refusals = [
        [`${name}C`, {}, `Secret name "${name}C" is longer than 64 characters.`, tooLongPut],
        [name, { scope: `${scope}s` }, `Secret scope "${scope}s" is longer than 64 characters.`, `Secret scope "${scope}s" is longer than 64 characters.`],
      ] as const;
      for (const [refusedName, options, message, putMessage] of refusals) {
        const put = await secrets.put(refusedName, "x", options);
        expect(put.ok ? undefined : { code: put.error.code, message: put.error.message })
          .toEqual({ code: "INVALID_INPUT", message: putMessage });
        for (const result of [
          await secrets.get(refusedName, { ...options, requestPermission: true }),
          await secrets.get(refusedName, options),
        ]) {
          expect(result.ok ? undefined : { code: result.error.code, message: result.error.message })
            .toEqual({ code: "INVALID_INPUT", message });
        }
      }
      const listed = await secrets.vault.list({ prefix: "secrets/", removePrefix: true, source: "network" });
      if (!listed.ok) throw new Error(JSON.stringify(listed.error));
      expect(listed.data.filter((key) => key.endsWith(`${name}C`) || key.includes(`${scope}s/`))).toEqual([]);
    }, 120_000);
  },
);
