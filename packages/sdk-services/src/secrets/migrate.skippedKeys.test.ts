import { describe, expect, test } from "bun:test";

import { ServiceContext } from "../context";
import { base64Decode, base64Encode, utf8Encode } from "../encryption";
import { DataVaultService } from "../vault/DataVaultService";
import { migrateSecrets } from "./migrate";
import { SecretsService } from "./SecretsService";

// TC-4404: `migrateSecrets(..., { includeSkippedKeys: true })` lists every skipped secret's name and optional scope
// under its skip reason in both dry-run and real runs, never including secret values. DataVault-shaped `{data, metadata}`
// records stay untouched and are listed under `read_failed`.

const SPACE_ID = "tinycloud:pkh:eip155:1:0xabc:secrets";
const NETWORK_ID = "urn:tinycloud:encryption:did:pkh:eip155:1:0xabc:default";

function networkEnvelope(fields: { v: 1 | 2; key: string; keyPath?: string; value: string }) {
  return {
    v: fields.v,
    networkId: NETWORK_ID,
    ...(fields.keyPath === undefined ? {} : { keyPath: fields.keyPath }),
    alg: "x25519-aes256gcm/v1",
    keyVersion: 1,
    encryptedSymmetricKey: "c3ltbWV0cmlj",
    encryptedSymmetricKeyHash: "00112233445566778899aabbccddeeff",
    ciphertext: base64Encode(utf8Encode(JSON.stringify({ value: fields.value, createdAt: "t", updatedAt: "t" }))),
    aad: base64Encode(utf8Encode(`tinycloud.vault:${SPACE_ID}:${fields.key}`)),
    metadata: { "x-vault-content-type": "application/json" },
  };
}

/** Legacy DataVault `{ data, metadata }` shape — not a network-encrypted envelope. */
function dataVaultRecord(secretValue: string) {
  return {
    data: { value: secretValue, createdAt: "2025-01-01T00:00:00.000Z", updatedAt: "2025-01-01T00:00:00.000Z" },
    metadata: { contentType: "application/json" },
  };
}

function harness() {
  const records = new Map<string, string>();
  const versions = new Map<string, number>();
  const race = { beforeWrite: undefined as ((path: string) => void) | undefined };
  const open = (e: { ciphertext: string }) => base64Decode(e.ciphertext);
  const etag = (path: string) => `"v${versions.get(path) ?? 0}"`;
  const write = (path: string, body: string) => {
    records.set(path, body);
    versions.set(path, (versions.get(path) ?? 0) + 1);
  };
  const kv = {
    get: async (path: string) => records.has(path)
      ? { ok: true, data: { data: records.get(path), headers: { etag: etag(path) } } }
      : { ok: false, error: { code: "KV_NOT_FOUND", message: "missing", service: "kv" } },
    put: async (path: string, body: string, putOptions?: { ifMatch?: string }) => {
      race.beforeWrite?.(path);
      if (putOptions?.ifMatch !== undefined && putOptions.ifMatch !== etag(path)) {
        return { ok: false, error: { code: "KV_PRECONDITION_FAILED", message: "etag moved", service: "kv" } };
      }
      write(path, body);
      return { ok: true, data: undefined };
    },
    list: async (listOptions: { prefix: string }) => ({
      ok: true,
      data: {
        keys: [...records.keys()].filter((path) => path.startsWith(listOptions.prefix)).map((path) => path.slice(listOptions.prefix.length)),
        truncated: false,
      },
    }),
  };
  const context = new ServiceContext({ hosts: ["https://tinycloud.test"], invoke: () => ({}), fetch: (async () => new Response()) as never });
  context.setSession({
    delegationHeader: { Authorization: "a" },
    delegationCid: "bafy-delegation",
    spaceId: SPACE_ID,
    verificationMethod: "did:key:z6MkSession",
    jwk: {},
  });
  const vault = new DataVaultService({
    spaceId: SPACE_ID,
    encryption: {
      networkId: NETWORK_ID,
      service: { decryptEnvelope: async (e: { ciphertext: string }) => ({ ok: true, data: open(e) }) },
      namedKeys: async () => ({
        encrypt: async (keyPath: string, plaintext: Uint8Array, encryptOptions: Record<string, unknown>) => ({
          ...networkEnvelope({ v: 2, key: "", keyPath, value: "" }),
          ciphertext: base64Encode(plaintext),
          aad: base64Encode(encryptOptions.aad as Uint8Array),
        }),
        decrypt: async (e: { ciphertext: string }) => open(e),
      }),
    },
    tc: { kv },
  } as never);
  vault.initialize(context);
  const store = (key: string, value: unknown) => write(`vault/${key}`, JSON.stringify(value));
  const raw = (key: string) => records.get(`vault/${key}`);
  return { secrets: new SecretsService(vault), store, raw, race };
}

describe("migrateSecrets skippedKeys reporting (TC-4404)", () => {
  test("lists 4 DataVault-shaped {data, metadata} records under skippedKeys.read_failed in both dry-run and real runs without modifying them or leaking values", async () => {
    const h = harness();
    const CANARY_PREFIX = "TOP_SECRET_VALUE_NEVER_PRINT_";
    h.store("secrets/LIVE_KEY", networkEnvelope({ v: 1, key: "secrets/LIVE_KEY", value: `${CANARY_PREFIX}LIVE` }));
    h.store("secrets/DONE_KEY", networkEnvelope({ v: 2, key: "secrets/DONE_KEY", keyPath: "secrets/done_key", value: `${CANARY_PREFIX}DONE` }));

    const dataVaultEntries = [
      { key: "secrets/OLD_ALPHA", expected: { name: "OLD_ALPHA" }, canary: `${CANARY_PREFIX}DV_0` },
      { key: "secrets/OLD_BETA", expected: { name: "OLD_BETA" }, canary: `${CANARY_PREFIX}DV_1` },
      { key: "secrets/scoped/billing/OLD_GAMMA", expected: { name: "OLD_GAMMA", scope: "billing" }, canary: `${CANARY_PREFIX}DV_2` },
      { key: "secrets/scoped/team-ops/OLD_DELTA", expected: { name: "OLD_DELTA", scope: "team-ops" }, canary: `${CANARY_PREFIX}DV_3` },
    ];
    for (const entry of dataVaultEntries) {
      h.store(entry.key, dataVaultRecord(entry.canary));
    }
    const rawBefore = dataVaultEntries.map((entry) => h.raw(entry.key));

    const dry = await migrateSecrets(h.secrets, { dryRun: true, includeSkippedKeys: true });
    expect(dry).toEqual({
      ok: true,
      data: {
        dryRun: true,
        total: 6,
        moved: 1,
        already: 1,
        staysOnNetwork: 0,
        skipped: { read_failed: 4 },
        skippedKeys: {
          read_failed: dataVaultEntries.map((entry) => entry.expected),
        },
      },
    });
    expect(JSON.stringify(dry)).not.toContain(CANARY_PREFIX);
    expect(dataVaultEntries.map((entry) => h.raw(entry.key))).toEqual(rawBefore);

    const asked: (readonly string[])[] = [];
    const real = await migrateSecrets(h.secrets, {
      dryRun: false,
      includeSkippedKeys: true,
      authorizeKeys: async (keyPaths) => { asked.push(keyPaths); },
    });
    expect(asked).toEqual([["secrets/live_key"]]);
    expect(real).toEqual({
      ok: true,
      data: {
        dryRun: false,
        total: 6,
        moved: 1,
        already: 1,
        staysOnNetwork: 0,
        skipped: { read_failed: 4 },
        skippedKeys: {
          read_failed: dataVaultEntries.map((entry) => entry.expected),
        },
      },
    });
    expect(JSON.stringify(real)).not.toContain(CANARY_PREFIX);
    expect(dataVaultEntries.map((entry) => h.raw(entry.key))).toEqual(rawBefore);
  });

  test("groups read_failed, not_found, and conflict separately and keeps default reports counts-only", async () => {
    const h = harness();
    h.store("secrets/scoped/app-a/OLD_DV", dataVaultRecord("SECRET_DV"));
    h.store("secrets/scoped/app-a/RACING", networkEnvelope({ v: 1, key: "secrets/scoped/app-a/RACING", value: "SECRET_RACE" }));
    h.store("secrets/scoped/app-a/OK_KEY", networkEnvelope({ v: 1, key: "secrets/scoped/app-a/OK_KEY", value: "SECRET_OK" }));

    h.race.beforeWrite = (path) => {
      if (path === "vault/secrets/scoped/app-a/RACING") {
        h.store("secrets/scoped/app-a/RACING", networkEnvelope({ v: 1, key: "secrets/scoped/app-a/RACING", value: "SECRET_RACE_2" }));
      }
    };

    const withKeys = await migrateSecrets(h.secrets, {
      names: ["OLD_DV", "RACING", "OK_KEY", "MISSING_KEY"],
      scope: "app-a",
      includeSkippedKeys: true,
      authorizeKeys: async () => {},
    });
    expect(withKeys).toEqual({
      ok: true,
      data: {
        dryRun: false,
        total: 4,
        moved: 1,
        already: 0,
        staysOnNetwork: 0,
        skipped: { not_found: 1, read_failed: 1, conflict: 1 },
        skippedKeys: {
          not_found: [{ name: "MISSING_KEY", scope: "app-a" }],
          read_failed: [{ name: "OLD_DV", scope: "app-a" }],
          conflict: [{ name: "RACING", scope: "app-a" }],
        },
      },
    });
    expect(JSON.stringify(withKeys)).not.toContain("SECRET_");

    // Without includeSkippedKeys, the SDK report remains counts-only.
    const countsOnly = await migrateSecrets(h.secrets, {
      names: ["OLD_DV", "MISSING_KEY"],
      scope: "app-a",
      dryRun: true,
    });
    expect(countsOnly).toEqual({
      ok: true,
      data: {
        dryRun: true,
        total: 2,
        moved: 0,
        already: 0,
        staysOnNetwork: 0,
        skipped: { not_found: 1, read_failed: 1 },
      },
    });
  });
});
