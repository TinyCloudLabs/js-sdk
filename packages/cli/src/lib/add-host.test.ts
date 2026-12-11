import { describe, expect, test } from "bun:test";
import { mkdtempSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { PrivateKeySigner } from "@tinycloud/node-sdk";
import {
  registryOwnerKeyV2,
  signLocationRecordV2,
  type LocationRecordV2,
  type RegistryCacheEntry,
  type RegistryCacheStore,
  type RegistrySequenceStore,
} from "@tinycloud/sdk-core";
import { addHostToAccount } from "./add-host.js";
import { resolveLocalNodePaths } from "./local-node.js";
import { NODE_SERVICE_LOCAL_URL } from "./node-release.js";

const TEST_PRIVATE_KEY = "0x4f3edf983ac636a65a842ce7c78d9aa706d3b113bce036f4d9c5c1b5605dce6f";
const HOSTED_NODE_DID = "did:key:z6MkpTHR8VNsBxYAAWHut2Geadd9jSwuBV8xRoAnwWsdvktH";
const LOCAL_NODE_DID = "did:key:z6MkiTBz1ymuepAQ4HEHYSF1H8quG5GLVVQR3djdX3mDooWp";
const HOSTED_URL = "https://node.tinycloud.xyz";
const LOCAL_REMOTE_URL = "https://my-mac.example.ts.net";
const REGISTRY_URL = "https://registry.tinycloud.test";

function memoryStores(): { cacheStore: RegistryCacheStore; sequenceStore: RegistrySequenceStore } {
  const entries = new Map<string, RegistryCacheEntry>();
  const revisions = new Map<string, number>();
  const sequences = new Map<string, number>();
  return {
    cacheStore: {
      async get(key) {
        return entries.get(key);
      },
      async getRevision(key) {
        return revisions.get(key);
      },
      async update(key, fn) {
        const rev = revisions.get(key) ?? 0;
        const next = await fn(entries.get(key), rev);
        if (next) entries.set(key, next);
        revisions.set(key, rev + 1);
      },
    } as RegistryCacheStore,
    sequenceStore: {
      async get(key) {
        return sequences.get(key);
      },
      async set(key, value) {
        sequences.set(key, value);
      },
      async getRegistration() {
        return undefined;
      },
    } as RegistrySequenceStore,
  };
}

describe("addHostToAccount", () => {
  test("bootstraps hosted + local node together when no location record exists (current === null) and prefers remote.url", async () => {
    const tmpHome = mkdtempSync(join(tmpdir(), "tc-add-host-boot-"));
    try {
      const paths = resolveLocalNodePaths({ homeDir: tmpHome });
      const { mkdirSync } = await import("node:fs");
      mkdirSync(paths.root, { recursive: true });
      writeFileSync(
        paths.stateFile,
        JSON.stringify({
          version: 1,
          binaryPath: "/usr/local/bin/tinycloud-node",
          host: "127.0.0.1",
          port: 8787,
          url: "http://127.0.0.1:8787",
          dataDir: paths.dataDir,
          configFile: paths.configFile,
          envFile: paths.envFile,
          serviceManager: "detached-pid",
          updatedAt: new Date().toISOString(),
          remote: {
            provider: "tailscale",
            mode: "tailscale-serve",
            url: LOCAL_REMOTE_URL,
            target: "http://127.0.0.1:8787",
            enabledAt: new Date().toISOString(),
          },
        }),
      );

      const signer = new PrivateKeySigner(TEST_PRIVATE_KEY);
      const address = await signer.getAddress();
      const subject = `did:pkh:eip155:1:${address}`;
      const secretsSpace = `tinycloud:pkh:eip155:1:${address.toLowerCase()}:secrets`;

      let storedRecord: LocationRecordV2 | null = null;
      const seenUrls: string[] = [];
      const fetchMock: typeof fetch = async (input, init) => {
        const url = typeof input === "string" ? input : input.toString();
        seenUrls.push(url);
        if (url === `${LOCAL_REMOTE_URL}/healthz`) return new Response("ok", { status: 200 });
        if (url === `${LOCAL_REMOTE_URL}/info`) return Response.json({ nodeId: LOCAL_NODE_DID });
        if (url === `${LOCAL_REMOTE_URL}/.well-known/tinycloud/node-keys`) {
          return Response.json({ nodeDid: LOCAL_NODE_DID });
        }
        if (url === `${HOSTED_URL}/healthz`) return new Response("ok", { status: 200 });
        if (url === `${HOSTED_URL}/info`) return Response.json({ nodeId: HOSTED_NODE_DID });
        if (url === `${HOSTED_URL}/.well-known/tinycloud/node-keys`) {
          return Response.json({ nodeDid: HOSTED_NODE_DID });
        }
        if (url === `${HOSTED_URL}/space/list`) {
          return Response.json({
            version: 1,
            hostId: "hosted-prod",
            ownerDid: subject,
            spaces: [secretsSpace],
            nextCursor: null,
            lastPage: true,
          });
        }
        if (url.startsWith(`${REGISTRY_URL}/v2/locations/`)) {
          if ((init?.method ?? "GET") === "GET") {
            if (!storedRecord) {
              return Response.json({ error: "location record not found" }, { status: 404 });
            }
            return Response.json({ record: storedRecord });
          }
          if (init?.method === "PUT") {
            // The registry PUT body is the signed record itself, not `{ record }`.
            storedRecord = JSON.parse(String(init.body)) as LocationRecordV2;
            return Response.json({ record: storedRecord }, { status: 200 });
          }
        }
        return new Response("not found", { status: 404 });
      };

      const { cacheStore, sequenceStore } = memoryStores();
      const result = await addHostToAccount(
        { globalOpts: {}, yes: true },
        {
          fetch: fetchMock,
          paths,
          profileOverride: {
            profileName: "test-local",
            tinycloudRegistryUrl: REGISTRY_URL,
            cacheStore,
            sequenceStore,
            profile: {
              name: "test-local",
              host: HOSTED_URL,
              authMethod: "local",
              privateKey: TEST_PRIVATE_KEY,
              address,
              chainId: 1,
              ownerDid: subject,
              createdAt: new Date().toISOString(),
            },
          },
        },
      );

      expect(result.mode).toBe("bootstrap-with-hosted");
      expect(result.addedNode).toEqual({ did: LOCAL_NODE_DID, url: LOCAL_REMOTE_URL });
      expect(result.hostedNode).toEqual({ did: HOSTED_NODE_DID, url: HOSTED_URL });
      expect(result.spaces).toEqual([secretsSpace]);
      expect(result.record.encryptionNode).toBe(HOSTED_NODE_DID);
      expect(result.record.nodes).toEqual(
        expect.arrayContaining([
          { did: HOSTED_NODE_DID, url: HOSTED_URL },
          { did: LOCAL_NODE_DID, url: LOCAL_REMOTE_URL },
        ]),
      );
      expect(result.record.spaces[0]?.nodes).toEqual(
        expect.arrayContaining([
          { did: HOSTED_NODE_DID, mode: "read-write" },
          { did: LOCAL_NODE_DID, mode: "read-write" },
        ]),
      );
      expect(result.confirmation).toContain("Settings -> Where your data lives");
      expect(seenUrls).toContain(`${LOCAL_REMOTE_URL}/info`);
    } finally {
      rmSync(tmpHome, { recursive: true, force: true });
    }
  });

  test("merges new host additively into existing LocationRecordV2 without removing hosted node or changing encryptionNode", async () => {
    const tmpHome = mkdtempSync(join(tmpdir(), "tc-add-host-merge-"));
    try {
      const paths = resolveLocalNodePaths({ homeDir: tmpHome });
      const signer = new PrivateKeySigner(TEST_PRIVATE_KEY);
      const address = await signer.getAddress();
      const subject = `did:pkh:eip155:1:${address}`;
      const existingSpace = `tinycloud:pkh:eip155:1:${address.toLowerCase()}:notes`;

      let storedRecord: LocationRecordV2 = await signLocationRecordV2(
        {
          version: 2,
          subject,
          sequence: 0,
          updated_at: new Date().toISOString(),
          nodes: [{ did: HOSTED_NODE_DID, url: HOSTED_URL }],
          spaces: [{ space: existingSpace, nodes: [{ did: HOSTED_NODE_DID, mode: "read-write" }] }],
          encryptionNode: HOSTED_NODE_DID,
        },
        { type: "did:pkh", signMessage: (m) => signer.signMessage(m) },
      );

      const fetchMock: typeof fetch = async (input, init) => {
        const url = typeof input === "string" ? input : input.toString();
        if (url === `${LOCAL_REMOTE_URL}/healthz`) return new Response("ok", { status: 200 });
        if (url === `${LOCAL_REMOTE_URL}/info`) return Response.json({ nodeId: LOCAL_NODE_DID });
        if (url === `${LOCAL_REMOTE_URL}/.well-known/tinycloud/node-keys`) {
          return Response.json({ nodeDid: LOCAL_NODE_DID });
        }
        // Simulate hosted node without /space/list (graceful 404).
        if (url === `${HOSTED_URL}/space/list`) return new Response("Not Found", { status: 404 });
        if (url === `${HOSTED_URL}/info`) return Response.json({ nodeId: HOSTED_NODE_DID });
        if (url === `${HOSTED_URL}/.well-known/tinycloud/node-keys`) {
          return Response.json({ nodeDid: HOSTED_NODE_DID });
        }
        if (url.startsWith(`${REGISTRY_URL}/v2/locations/`)) {
          expect(url).toContain(encodeURIComponent(registryOwnerKeyV2(subject)));
          if ((init?.method ?? "GET") === "GET") {
            return Response.json({ record: storedRecord });
          }
          if (init?.method === "PUT") {
            // The registry PUT body is the signed record itself, not `{ record }`.
            storedRecord = JSON.parse(String(init.body)) as LocationRecordV2;
            return Response.json({ record: storedRecord }, { status: 200 });
          }
        }
        return new Response("not found", { status: 404 });
      };

      const { cacheStore, sequenceStore } = memoryStores();
      const result = await addHostToAccount(
        { globalOpts: {}, url: LOCAL_REMOTE_URL, readOnly: true, yes: true },
        {
          fetch: fetchMock,
          paths,
          profileOverride: {
            profileName: "test-local",
            tinycloudRegistryUrl: REGISTRY_URL,
            cacheStore,
            sequenceStore,
            profile: {
              name: "test-local",
              host: HOSTED_URL,
              authMethod: "local",
              privateKey: TEST_PRIVATE_KEY,
              address,
              chainId: 1,
              ownerDid: subject,
              createdAt: new Date().toISOString(),
            },
          },
        },
      );

      expect(result.mode).toBe("merge-existing");
      expect(result.record.sequence).toBe(1);
      expect(result.record.encryptionNode).toBe(HOSTED_NODE_DID);
      expect(result.record.spaces[0]?.nodes).toEqual(
        expect.arrayContaining([
          { did: HOSTED_NODE_DID, mode: "read-write" },
          { did: LOCAL_NODE_DID, mode: "read-only" },
        ]),
      );
    } finally {
      rmSync(tmpHome, { recursive: true, force: true });
    }
  });

  test("falls back to NODE_SERVICE_LOCAL_URL when neither --url nor state.json is present", async () => {
    const tmpHome = mkdtempSync(join(tmpdir(), "tc-add-host-fallback-"));
    try {
      const paths = resolveLocalNodePaths({ homeDir: tmpHome });
      const signer = new PrivateKeySigner(TEST_PRIVATE_KEY);
      const address = await signer.getAddress();
      const subject = `did:pkh:eip155:1:${address}`;
      const existingSpace = `tinycloud:pkh:eip155:1:${address.toLowerCase()}:notes`;

      let storedRecord: LocationRecordV2 = await signLocationRecordV2(
        {
          version: 2,
          subject,
          sequence: 0,
          updated_at: new Date().toISOString(),
          nodes: [{ did: HOSTED_NODE_DID, url: HOSTED_URL }],
          spaces: [{ space: existingSpace, nodes: [{ did: HOSTED_NODE_DID, mode: "read-write" }] }],
          encryptionNode: HOSTED_NODE_DID,
        },
        { type: "did:pkh", signMessage: (m) => signer.signMessage(m) },
      );

      const seenLocalUrls: string[] = [];
      const fetchMock: typeof fetch = async (input, init) => {
        const url = typeof input === "string" ? input : input.toString();
        if (url.startsWith(NODE_SERVICE_LOCAL_URL)) {
          seenLocalUrls.push(url);
        }
        if (url === `${NODE_SERVICE_LOCAL_URL}/healthz`) return new Response("ok", { status: 200 });
        if (url === `${NODE_SERVICE_LOCAL_URL}/info`) return Response.json({ nodeId: LOCAL_NODE_DID });
        if (url === `${NODE_SERVICE_LOCAL_URL}/.well-known/tinycloud/node-keys`) {
          return Response.json({ nodeDid: LOCAL_NODE_DID });
        }
        if (url === `${HOSTED_URL}/info`) return Response.json({ nodeId: HOSTED_NODE_DID });
        if (url === `${HOSTED_URL}/.well-known/tinycloud/node-keys`) {
          return Response.json({ nodeDid: HOSTED_NODE_DID });
        }
        if (url.startsWith(`${REGISTRY_URL}/v2/locations/`)) {
          if ((init?.method ?? "GET") === "GET") return Response.json({ record: storedRecord });
          if (init?.method === "PUT") {
            storedRecord = JSON.parse(String(init.body)) as LocationRecordV2;
            return Response.json({ record: storedRecord }, { status: 200 });
          }
        }
        return new Response("not found", { status: 404 });
      };

      const { cacheStore, sequenceStore } = memoryStores();
      const result = await addHostToAccount(
        { globalOpts: {}, yes: true },
        {
          fetch: fetchMock,
          paths,
          profileOverride: {
            profileName: "test-local",
            tinycloudRegistryUrl: REGISTRY_URL,
            cacheStore,
            sequenceStore,
            profile: {
              name: "test-local",
              host: HOSTED_URL,
              authMethod: "local",
              privateKey: TEST_PRIVATE_KEY,
              address,
              chainId: 1,
              ownerDid: subject,
              createdAt: new Date().toISOString(),
            },
          },
        },
      );

      expect(result.addedNode).toEqual({ did: LOCAL_NODE_DID, url: NODE_SERVICE_LOCAL_URL });
      expect(seenLocalUrls).toContain(`${NODE_SERVICE_LOCAL_URL}/healthz`);
    } finally {
      rmSync(tmpHome, { recursive: true, force: true });
    }
  });

  test("refuses without publishing when local /healthz is unreachable", async () => {
    const tmpHome = mkdtempSync(join(tmpdir(), "tc-add-host-unreach-"));
    try {
      const paths = resolveLocalNodePaths({ homeDir: tmpHome });
      const signer = new PrivateKeySigner(TEST_PRIVATE_KEY);
      const address = await signer.getAddress();
      const subject = `did:pkh:eip155:1:${address}`;
      let registryWrites = 0;

      const fetchMock: typeof fetch = async (input, init) => {
        const url = typeof input === "string" ? input : input.toString();
        if (url.startsWith(`${REGISTRY_URL}/v2/locations/`) && init?.method === "PUT") {
          registryWrites += 1;
        }
        throw new Error("ECONNREFUSED");
      };

      const { cacheStore, sequenceStore } = memoryStores();
      let caught: unknown;
      try {
        await addHostToAccount(
          { globalOpts: {}, url: LOCAL_REMOTE_URL, yes: true },
          {
            fetch: fetchMock,
            paths,
            profileOverride: {
              profileName: "test-local",
              tinycloudRegistryUrl: REGISTRY_URL,
              cacheStore,
              sequenceStore,
              profile: {
                name: "test-local",
                host: HOSTED_URL,
                authMethod: "local",
                privateKey: TEST_PRIVATE_KEY,
                address,
                chainId: 1,
                ownerDid: subject,
                createdAt: new Date().toISOString(),
              },
            },
          },
        );
      } catch (err) {
        caught = err;
      }

      expect(caught).toMatchObject({ code: "SERVER_IDENTITY_UNAVAILABLE" });
      expect(registryWrites).toBe(0);
    } finally {
      rmSync(tmpHome, { recursive: true, force: true });
    }
  });

  test("refuses without publishing when /info returns invalid payload without nodeId", async () => {
    const tmpHome = mkdtempSync(join(tmpdir(), "tc-add-host-badinfo-"));
    try {
      const paths = resolveLocalNodePaths({ homeDir: tmpHome });
      const signer = new PrivateKeySigner(TEST_PRIVATE_KEY);
      const address = await signer.getAddress();
      const subject = `did:pkh:eip155:1:${address}`;
      let registryWrites = 0;

      const fetchMock: typeof fetch = async (input, init) => {
        const url = typeof input === "string" ? input : input.toString();
        if (url === `${LOCAL_REMOTE_URL}/healthz`) return new Response("ok", { status: 200 });
        if (url === `${LOCAL_REMOTE_URL}/info`) return Response.json({ version: "1.0.0" });
        if (url.startsWith(`${REGISTRY_URL}/v2/locations/`) && init?.method === "PUT") {
          registryWrites += 1;
        }
        return new Response("not found", { status: 404 });
      };

      const { cacheStore, sequenceStore } = memoryStores();
      let caught: unknown;
      try {
        await addHostToAccount(
          { globalOpts: {}, url: LOCAL_REMOTE_URL, yes: true },
          {
            fetch: fetchMock,
            paths,
            profileOverride: {
              profileName: "test-local",
              tinycloudRegistryUrl: REGISTRY_URL,
              cacheStore,
              sequenceStore,
              profile: {
                name: "test-local",
                host: HOSTED_URL,
                authMethod: "local",
                privateKey: TEST_PRIVATE_KEY,
                address,
                chainId: 1,
                ownerDid: subject,
                createdAt: new Date().toISOString(),
              },
            },
          },
        );
      } catch (err) {
        caught = err;
      }

      expect(caught).toMatchObject({ code: "SERVER_IDENTITY_INVALID" });
      expect(registryWrites).toBe(0);
    } finally {
      rmSync(tmpHome, { recursive: true, force: true });
    }
  });

  test("refuses non-TTY invocation without --yes before hitting network", async () => {
    const tmpHome = mkdtempSync(join(tmpdir(), "tc-add-host-nontty-"));
    try {
      const paths = resolveLocalNodePaths({ homeDir: tmpHome });
      let fetchCalls = 0;
      const fetchMock: typeof fetch = async () => {
        fetchCalls += 1;
        return new Response("unexpected", { status: 500 });
      };

      let caught: unknown;
      try {
        await addHostToAccount(
          { globalOpts: {}, url: LOCAL_REMOTE_URL, yes: false },
          { fetch: fetchMock, paths, isTTY: false },
        );
      } catch (err) {
        caught = err;
      }

      expect(caught).toMatchObject({ code: "CONFIRMATION_REQUIRED" });
      expect(fetchCalls).toBe(0);
    } finally {
      rmSync(tmpHome, { recursive: true, force: true });
    }
  });
});
