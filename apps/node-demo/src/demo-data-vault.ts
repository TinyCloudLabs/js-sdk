#!/usr/bin/env bun
/**
 * TinyCloud Node.js SDK Demo - Data Vault (E2E Encrypted KV)
 *
 * Demonstrates the Data Vault service from the SDK:
 *
 * 1. Alice signs in; her vault is sealed to her encryption network
 * 2. Alice encrypts and stores medical records
 * 3. Alice reads back and decrypts her data
 * 4. The stored entry is an encryption network envelope
 *
 * Prerequisites:
 * - A running TinyCloud server (default: http://localhost:8000)
 *
 * Usage:
 *   bun run demo:vault
 */

import { TinyCloudNode, ownerFullAccess } from "@tinycloud/node-sdk";
import { Wallet } from "ethers";

// ============================================================================
// Configuration
// ============================================================================

const TINYCLOUD_URL = process.env.TINYCLOUD_URL || "http://localhost:8000";

// ============================================================================
// Helpers
// ============================================================================

function generateKey(): string {
  return Wallet.createRandom().privateKey.slice(2);
}

async function checkServerHealth() {
  console.log("[Health] Checking server...");
  try {
    const response = await fetch(`${TINYCLOUD_URL}/healthz`);
    if (!response.ok) throw new Error(`Server returned ${response.status}`);
    console.log("[Health] Server is running");
  } catch (error) {
    const err = error as Error;
    throw new Error(
      `Server not reachable at ${TINYCLOUD_URL}: ${err.message}`
    );
  }
  console.log();
}

// ============================================================================
// Demo Flow
// ============================================================================

async function runDemo() {
  console.log();
  console.log("TinyCloud Data Vault Demo - E2E Encrypted KV Storage (SDK)");
  console.log("=".repeat(70));
  console.log(`Server: ${TINYCLOUD_URL}`);
  console.log();

  await checkServerHealth();

  // =========================================================================
  // Setup: Create Alice with a wallet and sign in
  // =========================================================================
  const aliceKey = process.env.ALICE_PRIVATE_KEY || generateKey();
  const aliceWallet = new Wallet(`0x${aliceKey}`);
  console.log(`[Setup] Alice: ${aliceWallet.address}`);
  console.log();

  const alice = new TinyCloudNode({
    privateKey: aliceKey,
    host: TINYCLOUD_URL,
    ...ownerFullAccess("applications"),
    autoCreateSpace: true,
  });

  console.log("[Alice] Signing in...");
  await alice.signIn();
  console.log(`[Alice] Space: ${alice.spaceId}`);
  console.log("[Alice] Vault is ready: entries are sealed to her encryption network");
  console.log();

  // =========================================================================
  // PART 1: Alice encrypts and stores sensitive data
  // =========================================================================
  console.log("=".repeat(70));
  console.log("PART 1: Alice encrypts and stores medical records");
  console.log("=".repeat(70));
  console.log();

  const medicalRecord = {
    patient: "Alice",
    bloodPressure: "120/80",
    heartRate: 72,
    notes: "All vitals normal",
    date: new Date().toISOString(),
  };

  console.log(`[Alice] Plaintext: ${JSON.stringify(medicalRecord)}`);
  console.log("[Alice] Encrypting and storing via vault.put()...");
  const putResult = await alice.vault.put("medical/records/2026", medicalRecord);
  if (!putResult.ok) {
    throw new Error(`vault.put failed: ${putResult.error.message}`);
  }
  console.log("[Alice] Stored encrypted.");
  console.log();

  // =========================================================================
  // PART 2: Alice reads back and decrypts her data
  // =========================================================================
  console.log("=".repeat(70));
  console.log("PART 2: Alice reads back and decrypts");
  console.log("=".repeat(70));
  console.log();

  const getResult = await alice.vault.get<typeof medicalRecord>("medical/records/2026");
  if (!getResult.ok) {
    throw new Error(`vault.get failed: ${getResult.error.message}`);
  }
  console.log(`[Alice] Decrypted: ${JSON.stringify(getResult.data.value)}`);
  console.log(`[Alice] Key ID: ${getResult.data.keyId}`);
  console.log(
    `[Alice] Match: ${JSON.stringify(getResult.data.value) === JSON.stringify(medicalRecord)}`
  );
  console.log();

  // =========================================================================
  // PART 3: What the server stores
  // =========================================================================
  console.log("=".repeat(70));
  console.log("PART 3: What the server stores (encryption network envelope)");
  console.log("=".repeat(70));
  console.log();

  const rawResult = await alice.kv.get<string>("vault/medical/records/2026", {
    raw: true,
  });
  if (rawResult.ok) {
    const envelope =
      typeof rawResult.data.data === "string"
        ? JSON.parse(rawResult.data.data)
        : rawResult.data.data;
    console.log(`  network:    ${envelope.networkId}`);
    console.log(`  alg:        ${envelope.alg}`);
    console.log(`  keyVersion: ${envelope.keyVersion}`);
    console.log(
      `  ciphertext (first 60 chars): ${String(envelope.ciphertext).slice(0, 60)}...`
    );
  }
  console.log();

  console.log("=".repeat(70));
  console.log("Demo Complete!");
  console.log("=".repeat(70));
  console.log();
  console.log("What was demonstrated:");
  console.log("  vault.put  - per-entry AES-256-GCM key, sealed to the encryption network");
  console.log("  vault.get  - the encryption network opens the entry key for the owner");
  console.log("  Storage    - the stored value is a self-describing network envelope");
  console.log();
}

runDemo().catch((error) => {
  console.error();
  console.error("Demo Failed!");
  console.error("Error:", error.message || error);
  if (error.stack) console.error("Stack:", error.stack);
  console.error();
  console.error("Make sure the TinyCloud server is running at:", TINYCLOUD_URL);
  console.error("  cd repositories/tinycloud-node && cargo run");
  console.error();
  process.exit(1);
});
