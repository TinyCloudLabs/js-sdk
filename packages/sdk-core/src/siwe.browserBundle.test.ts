import { describe, expect, test } from "bun:test";
import { execFileSync } from "node:child_process";
import { existsSync, mkdtempSync, readdirSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join, resolve } from "node:path";
import vm from "node:vm";
import { privateKeyToAccount } from "viem/accounts";

const PKG_DIR = resolve(import.meta.dir, "..");
const DIST_DIR = join(PKG_DIR, "dist");
const FORBIDDEN_PACKAGES = new Set(["@spruceid/siwe-parser", "apg-js", "siwe", "buffer"]);
const NODE_BUILTINS = new Set([
  "assert",
  "buffer",
  "child_process",
  "crypto",
  "events",
  "fs",
  "http",
  "https",
  "net",
  "os",
  "path",
  "process",
  "stream",
  "tls",
  "url",
  "util",
  "vm",
  "zlib",
]);

function walkJsFiles(dir: string): string[] {
  const out: string[] = [];
  for (const entry of readdirSync(dir, { withFileTypes: true })) {
    const full = join(dir, entry.name);
    if (entry.isDirectory()) out.push(...walkJsFiles(full));
    else if (entry.name.endsWith(".js")) out.push(full);
  }
  return out;
}

describe("sdk-core browser bundle hygiene (no Buffer or Node built-ins)", () => {
  test("package dependencies and built ESM entrypoints avoid Node/SIWE-parser deps", () => {
    const pkg = JSON.parse(readFileSync(join(PKG_DIR, "package.json"), "utf8")) as {
      dependencies?: Record<string, string>;
    };
    const deps = Object.keys(pkg.dependencies ?? {});
    for (const forbidden of FORBIDDEN_PACKAGES) {
      expect(deps).not.toContain(forbidden);
    }

    expect(existsSync(join(DIST_DIR, "index.js"))).toBe(true);
    for (const file of walkJsFiles(DIST_DIR)) {
      const source = readFileSync(file, "utf8");
      const specifiers = [
        ...[...source.matchAll(/^(?:import|export)\s+[\s\S]*?from\s+["']([^"']+)["']/gm)].map((m) => m[1]!),
        ...[...source.matchAll(/\bimport\(\s*["']([^"']+)["']\s*\)/g)].map((m) => m[1]!),
      ];
      for (const spec of specifiers) {
        expect(FORBIDDEN_PACKAGES.has(spec)).toBe(false);
        expect(spec.startsWith("node:")).toBe(false);
        expect(NODE_BUILTINS.has(spec)).toBe(false);
      }
    }
  });

  test("Vite 8 browser build runs SIWE sign-in and recap decode with zero Buffer polyfill", async () => {
    const workDir = mkdtempSync(join(tmpdir(), "sdk-core-vite-nobuffer-"));
    try {
      const indexEntry = join(DIST_DIR, "index.js");
      const delegationsEntry = join(DIST_DIR, "delegations", "index.js");
      const renewalEntry = join(DIST_DIR, "delegations", "renewal.js");
      expect(existsSync(indexEntry)).toBe(true);
      expect(existsSync(delegationsEntry)).toBe(true);
      expect(existsSync(renewalEntry)).toBe(true);

      const entryFile = join(workDir, "entry.js");
      writeFileSync(
        entryFile,
        [
          `export { SiweMessage, generateNonce, extractRecapAttenuations } from ${JSON.stringify(indexEntry)};`,
          `export { inspectShareToken } from ${JSON.stringify(delegationsEntry)};`,
          `export { verifyRenewalHistory } from ${JSON.stringify(renewalEntry)};`,
        ].join("\n"),
      );

      const outDir = join(workDir, "out");
      const buildScript = `
        import { build } from "vite";
        const warnings = [];
        await build({
          configFile: false,
          logLevel: "silent",
          build: {
            outDir: ${JSON.stringify(outDir)},
            emptyOutDir: true,
            minify: false,
            target: "es2022",
            lib: {
              entry: ${JSON.stringify(entryFile)},
              formats: ["iife"],
              name: "SdkCoreBrowserCheck",
              fileName: () => "bundle.js",
            },
            rollupOptions: {
              onwarn(warning) {
                warnings.push({ code: warning.code, message: warning.message });
              },
            },
            rolldownOptions: {
              onwarn(warning) {
                warnings.push({ code: warning.code, message: warning.message });
              },
            },
          },
        });
        console.log(JSON.stringify({ warnings }));
      `;

      // Invoke Vite 8 via Node so the test behaves identically under Bun 1.2.0 and Bun 1.3.14 CI runners.
      const stdout = execFileSync(process.env.NODE ?? "node", ["--input-type=module", "-e", buildScript], {
        cwd: PKG_DIR,
        encoding: "utf8",
      });
      const { warnings } = JSON.parse(stdout.trim().split("\n").at(-1)!) as {
        warnings: Array<{ code?: string; message?: string }>;
      };
      const externalizationWarnings = warnings.filter((w) =>
        /externalized for browser compatibility|buffer|node:/i.test(w.message ?? ""),
      );
      expect(externalizationWarnings).toEqual([]);

      const bundleCode = readFileSync(join(outDir, "bundle.js"), "utf8");
      expect(bundleCode).not.toContain("__vite-browser-external");
      expect(bundleCode).not.toMatch(/require\(\s*["'](?:node:)?buffer["']\s*\)/);
      expect(bundleCode).not.toMatch(/from\s+["'](?:node:)?buffer["']/);

      // Prepare real signature outside the sandbox.
      const account = privateKeyToAccount(`0x${"4f3edf983ac636a65a842ce7c78d9aa706d3b113bce036f4d9c5c1b5605dce6f"}`);
      const att = { "tinycloud:space/kv/données-é-日本": { "tinycloud.kv/get": [{}] } };
      const encodedRecap = Buffer.from(JSON.stringify({ att }), "utf8").toString("base64url");
      const recapUri = `urn:recap:${encodedRecap}`;
      const baseFields = {
        domain: "app.tinycloud.xyz",
        address: account.address,
        statement: "Sign in via browser bundle.",
        uri: "did:key:z6MkhaXgBZDvotDkL5257faiztiGiC2QtKLGpbnnEGta2doK",
        version: "1",
        chainId: 1,
        nonce: "Abc123Def456Ghi78",
        issuedAt: "2026-12-09T10:00:00.000Z",
        expirationTime: "2026-12-10T10:00:00.000Z",
        resources: [recapUri],
      };

      // Clean browser-only VM context: explicitly no Buffer, process, require, or global.
      const context = vm.createContext({
        crypto: globalThis.crypto,
        TextEncoder,
        TextDecoder,
        atob,
        btoa,
        URL,
        console,
        setTimeout,
        clearTimeout,
        structuredClone,
        Uint8Array,
        ArrayBuffer,
        DataView,
        BigInt,
        Promise,
        Date,
        Error,
        TypeError,
        Object,
        Array,
        JSON,
        Math,
        RegExp,
        Map,
        Set,
        Symbol,
      });

      vm.runInContext(bundleCode, context);
      const bufferType = vm.runInContext("typeof Buffer", context);
      expect(bufferType).toBe("undefined");

      const api = vm.runInContext("SdkCoreBrowserCheck", context) as {
        SiweMessage: new (arg: unknown) => {
          prepareMessage(): string;
          verify(
            params: { signature: string; domain?: string; nonce?: string; time?: string },
            opts?: { suppressExceptions?: boolean },
          ): Promise<{ success: boolean; error?: { type: string } }>;
          domain: string;
          address: string;
          nonce: string;
          chainId: number;
          resources?: string[];
        };
        generateNonce: () => string;
        extractRecapAttenuations: (siwe: string) => unknown;
      };

      const nonce = api.generateNonce();
      expect(nonce).toMatch(/^[A-Za-z0-9]{17}$/);

      const prepared = new api.SiweMessage(baseFields).prepareMessage();
      const signature = await account.signMessage({ message: prepared });
      const parsed = new api.SiweMessage(prepared);
      expect(parsed.domain).toBe(baseFields.domain);
      expect(parsed.address).toBe(baseFields.address);
      expect(parsed.nonce).toBe(baseFields.nonce);
      expect(parsed.chainId).toBe(baseFields.chainId);
      expect(parsed.resources).toEqual([recapUri]);

      const verified = await parsed.verify({
        signature,
        domain: baseFields.domain,
        nonce: baseFields.nonce,
        time: "2026-12-09T12:00:00.000Z",
      });
      expect(verified.success).toBe(true);

      const wrongDomain = await parsed.verify(
        { signature, domain: "evil.example", nonce: baseFields.nonce, time: "2026-12-09T12:00:00.000Z" },
        { suppressExceptions: true },
      );
      expect(wrongDomain.success).toBe(false);

      const badSignature = await parsed.verify(
        { signature: `0x${"11".repeat(65)}`, domain: baseFields.domain, nonce: baseFields.nonce, time: "2026-12-09T12:00:00.000Z" },
        { suppressExceptions: true },
      );
      expect(badSignature.success).toBe(false);

      const expired = await parsed.verify(
        { signature, domain: baseFields.domain, nonce: baseFields.nonce, time: "2026-12-11T00:00:00.000Z" },
        { suppressExceptions: true },
      );
      expect(expired.success).toBe(false);

      const decoded = api.extractRecapAttenuations(prepared);
      expect(decoded).toEqual(att);

      const badChecksum = prepared.replace(account.address, account.address.toLowerCase());
      expect(() => new api.SiweMessage(badChecksum)).toThrow();
    } finally {
      rmSync(workDir, { recursive: true, force: true });
    }
  });
});
