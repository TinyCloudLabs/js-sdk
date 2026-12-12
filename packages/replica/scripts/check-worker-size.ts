import { execFileSync } from "node:child_process";
import { createHash } from "node:crypto";
import { readFileSync, readdirSync } from "node:fs";
import { join, resolve } from "node:path";

// TC-858: GitHub #548 measured 820,101 gzip bytes with Bun 1.3.14 / Rust 1.99.0.
// The old 818,196 cap used another toolchain: #550's same-toolchain worker is
// 820,073, and the reviewed grant-policy import adds 29 bytes on the candidate.
// The fix-before-stable worker start-up report (`main().catch(reportError)`, #565
// commit 89b82fc2) measured 820,108 (+7) in GitHub run 39004961403 jobs
// 117315431534 and 117315431611; the ledger's hardeningRatchet row records it.
// TC-1413 (typed node retry errors in sdk-services) measured 820,935 (+827) in
// GitHub run 39099093175 on 20c29611 (the same 820,935 as run 39095466871 on
// 50a9a83c); the ledger's tc1413Ratchet row records it.
// TC-1432 (vault etag, ifMatch and opt-in expectAad in sdk-services) measured 822,044 (+1,109) in
// GitHub run 39144311690 (head 83c9d75a, against master 129c7935 after #578 landed; the same 822,044
// as run 39134457380 on the earlier base); the ledger's tc1432Ratchet row records it.
// TC-1475 (automatic retry of NODE_BUSY / REQUEST_TIMEOUT in sdk-services, re-signing each attempt) measured 822,667 (+623) in
// GitHub run 39292038037 (source 09214408, against master 5317cc78; unchanged by the master merge); the ledger's tc1475Ratchet row records it.
// #606 (security dependency updates) measured 822,753 (+86) in GitHub run 39326132925 (master 54a2408d; #552 inherited it);
// approved by Naomi, 2026-10-19; the ledger's tc606WorkerRatchet row records it.
// #694 (TC-1827: replica workers import only the KV service and its ServiceContext) measured 776,128 (-46,625) in GitHub
// run 39943720009 (head 7a7303a8, merge base 6076581d); approved by Naomi, 2026-10-23; the ledger's tc1827WorkerRatchet row records it.
// Zero additional headroom; independent of the web-sdk ledger, including WASM.
// TC-2096 (#759: capped replica repair backoff) measured 776,468 (+340) in GitHub run 40343675308 (source c6b4703d);
// approved by Naomi; the ledger's tc2096RepairBackoffRatchet row records it. Zero additional headroom.
// TC-2096 (#761: lazy content fetch) measured 776,539 (+71) in GitHub run 40366506455 (source 10470576f); the ledger's
// tc2096LazyContentRatchet row records it; approved by Naomi (replica first import +104/+111, activation +26/+22 at run 40370497109). Zero additional headroom.
// TC-2418 (#844: request signals combined with AbortSignal.any) measured 776,561 (+22) in GitHub run 41589803513 (source
// b817f0d5); the ledger's tc2418AbortListenerCleanup row records it; approved by Naomi, 2026-11-03. Zero additional headroom.
// TC-2481 (#872), after the metadata-preserving error-normalization trim: both pinned SQLite/PostgreSQL jobs in
// run 42410717276 measured 777125 at 8bfeb9ab9. Naomi's conditional exact-byte approval, confirmed by Holden,
// admits only these final worker bytes; tc2481RegistryFreshness records the provenance. Zero additional headroom.
// #873's narrow cold-refusal/offline mapping reaches both workers through
// kvSyncTransport. Run42498701097 at11f3b8a7 measured777149 (+24) in both lanes;
// Naomi8e3df7f3 admits only that exact worker size; tc2481OfflineReplicaTransport records it.
// host SIWE expiry (TC-2691): final pinned source-WASM bytes; Naomi approved zero headroom.
// TC-2872: canonical Replica e2e run 43392230112 measured 780,742 B on SQLite and Postgres, +3,518 B over the prior ceiling; Naomi approved the exact ticket-scoped size.
// TC-2931: canonical run 43430771640 measures 780,903 B (+161); exact named admission, no headroom. Details: TC-2931
// TC-3443: canonical run 45067208416 measures 780,957 B (+54); the ledger's tc3443SessionRetireRoot row records it as worker; no headroom. Details: TC-3443
// TC-3947: canonical run 45102787771 measures 781,191 B (+234); the ledger's tc3947ReplicaRevokeRoot row records it as worker; no headroom. Details: TC-3947
// TC-3522: canonical SQLite/Postgres run 45209040504 measures 781,337 B (+146); no headroom.
// TC-4650: canonical SQLite/Postgres run 48528537683 measures 781,386 B (+49); no headroom.
export const MAX_WORKER_GZIP_BYTES = 781_386;
// TC-1827 follow-up: `replica.worker.js` (the @tinycloud/replica/browser worker) is unhashed and had no ceiling. It
// measured 770,093 in GitHub run 39949887460 (head f2e2f9fc, merge base dc615834); requested by Naomi, 2026-10-23; the
// ledger's tc1827ReplicaWorkerRatchet row records it. Zero additional headroom.
// TC-2096 (#759) measured 770,416 (+323) in the same run 40343675308; the ledger's tc2096RepairBackoffRatchet row
// records it as replicaWorker. Zero additional headroom.
// TC-2096 (#761) measured 770,467 (+51) in run 40366506455; the ledger's tc2096LazyContentRatchet row records it as
// replicaWorker; approved by Naomi. Zero additional headroom.
// TC-2418 (#844) measured 770,494 (+27) in the same run 41589803513; the ledger's tc2418AbortListenerCleanup row records
// it as replicaWorker; approved by Naomi, 2026-11-03. Zero additional headroom.
// TC-2481 measured 771018 in the same pinned jobs; tc2481RegistryFreshness records the +524-byte admission.
// Zero additional headroom; no root, first-import, activation or optional bucket is raised.
// The same pinned #873 lanes measured771051 (+33); the new worker-only row
// preserves every root, initial, activation and gated ceiling.
// host SIWE expiry (TC-2691): final pinned source-WASM bytes; Naomi approved zero headroom.
// TC-2773: canonical run 42939305043 measures 771106 (+34), approved by Naomi with zero headroom.
// TC-2872: canonical Replica e2e run 43392230112 measured 774,411 B, +3,305 B over the prior ceiling; Naomi approved the exact ticket-scoped size.
// TC-2931: the same canonical run measures 774,561 B (+150); exact named admission, no headroom. Details: TC-2931
// TC-3443: the same canonical run measures 774,682 B (+121); the ledger's tc3443SessionRetireRoot row records it as replicaWorker; no headroom. Details: TC-3443
// TC-3947: the same canonical run measures 774,920 B (+238); the ledger's tc3947ReplicaRevokeRoot row records it as replicaWorker; no headroom. Details: TC-3947
// TC-3522: the same canonical jobs measure 775,076 B (+156); no headroom.
export const MAX_REPLICA_WORKER_GZIP_BYTES = 775_076;
const canonicalName = /^kv-storage\.worker\.([0-9a-f]{64})\.js$/;
const replicaWorkerName = "replica.worker.js";

export function assertWorkerSizeToolchain(bunVersion: string, rustcOutput: string): void {
  const rustcVersion = /^rustc (\d+\.\d+\.\d+)(?:\s|$)/.exec(rustcOutput)?.[1];
  if (bunVersion !== "1.3.14" || rustcVersion !== "1.99.0") {
    throw new Error(`Worker size requires Bun 1.3.14 and Rust 1.99.0; received Bun ${bunVersion} and ${rustcOutput}.`);
  }
}

function measureGzip(label: string, name: string, bytes: Buffer, maxBytes: number): { bytes: number; headroom: number } {
  // Feed the bytes on stdin: gzip -9's file-name header would otherwise
  // charge the 64-character hash as growth despite identical shipped JS/WASM.
  const size = execFileSync("gzip", ["-9", "-c"], { input: bytes, maxBuffer: 16 * 1024 * 1024 }).byteLength;
  const headroom = maxBytes - size;
  console.log(`${name}: ${size} gzip -9 bytes (stdin, filename-independent); threshold=${maxBytes}; headroom=${headroom} bytes`);
  if (headroom < 0) {
    throw new Error(`${label} exceeds reviewed gzip threshold by ${-headroom} bytes; change threshold only after review`);
  }
  return { bytes: size, headroom };
}

function assertThreshold(maxBytes: number): void {
  if (!Number.isSafeInteger(maxBytes) || maxBytes <= 0) {
    throw new Error(`Invalid worker gzip threshold: ${maxBytes}`);
  }
}

export function checkWorkerSize(distDir: string, maxBytes = MAX_WORKER_GZIP_BYTES): { bytes: number; headroom: number } {
  assertThreshold(maxBytes);

  const candidates = readdirSync(distDir).filter((name) => canonicalName.test(name));
  if (candidates.length !== 1) {
    throw new Error(`Expected exactly one canonical hashed kv-storage worker in ${distDir}; found ${candidates.length}`);
  }
  const [name] = candidates;
  const bytes = readFileSync(join(distDir, name));
  const actualHash = createHash("sha256").update(bytes).digest("hex");
  if (name !== `kv-storage.worker.${actualHash}.js`) {
    throw new Error(`Worker SHA-256 filename hash does not match ${name}`);
  }
  const alias = readFileSync(join(distDir, "kv-storage.worker.js"));
  if (!alias.equals(bytes)) {
    throw new Error("Stable kv-storage.worker.js alias differs from the canonical hashed worker");
  }

  return measureGzip("Canonical kv-storage worker", name, bytes, maxBytes);
}

export function checkReplicaWorkerSize(distDir: string, maxBytes = MAX_REPLICA_WORKER_GZIP_BYTES): { bytes: number; headroom: number } {
  assertThreshold(maxBytes);
  return measureGzip("Replica worker", replicaWorkerName, readFileSync(join(distDir, replicaWorkerName)), maxBytes);
}

if (import.meta.main) {
  try {
    assertWorkerSizeToolchain(Bun.version, execFileSync("rustc", ["--version"], { encoding: "utf8" }).trim());
    const dist = resolve(import.meta.dir, "../dist");
    for (const check of [checkWorkerSize, checkReplicaWorkerSize]) {
      try {
        check(dist);
      } catch (error) {
        console.error(error);
        process.exitCode = 1;
      }
    }
  } catch (error) {
    console.error(error);
    process.exitCode = 1;
  }
}
