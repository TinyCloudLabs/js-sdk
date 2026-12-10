import { readFileSync } from "node:fs";
import { resolve } from "node:path";
import { expect, test } from "@playwright/test";

// The JS vault primitives (sdk-services/src/vault/vaultFunctions.ts) must return the bytes the tinycloud-sdk-wasm
// `vault_*` exports returned. The runner and vectors are shared with the Bun test vaultFunctions.kat.test.ts.
// Built by `bun run build:e2e-vault-kat`. Chromium runs in CI; set PW_WEBKIT=1 to add WebKit locally.
const BUNDLE = readFileSync(resolve("e2e/.build/vault-kat.bundle.js"), "utf8");

interface KatResult {
  secureContext: boolean;
  sync: { passed: number; failures: string[] };
  webCrypto: { passed: number; failures: string[]; unsupported: string[] } | null;
}

async function runAt(page: import("@playwright/test").Page, origin: string): Promise<KatResult> {
  await page.route(`${origin}/**`, (route) =>
    route.fulfill({
      contentType: "text/html",
      body: `<!doctype html><html><body><script>${BUNDLE.replace(/<\/script/gi, "<\\/script")}</script></body></html>`,
    })
  );
  await page.goto(`${origin}/`);
  return page.evaluate(() => (window as unknown as { __vaultKat: () => Promise<KatResult> }).__vaultKat());
}

test("vault primitives match the WASM vectors on a secure origin, and WebCrypto agrees", async ({ page }) => {
  const result = await runAt(page, "https://vault-kat.test");
  expect(result.secureContext).toBe(true);
  expect(result.sync.failures).toEqual([]);
  expect(result.sync.passed).toBeGreaterThan(150);
  expect(result.webCrypto).not.toBeNull();
  expect(result.webCrypto!.failures).toEqual([]);
  // Engines without WebCrypto X25519 report it here instead of failing; the sync path does not depend on it.
  test.info().annotations.push({
    type: "webcrypto",
    description: `passed ${result.webCrypto!.passed}, unsupported ${result.webCrypto!.unsupported.length}`,
  });
});

test("vault primitives work without crypto.subtle (plain-http LAN origin)", async ({ page }) => {
  const result = await runAt(page, "http://192.168.1.20:8000");
  expect(result.secureContext).toBe(false);
  expect(result.webCrypto).toBeNull();
  expect(result.sync.failures).toEqual([]);
  expect(result.sync.passed).toBeGreaterThan(150);
});
