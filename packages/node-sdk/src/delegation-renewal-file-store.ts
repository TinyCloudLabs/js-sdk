/**
 * A renewal-state store on the file system, shared by every process that uses the same directory.
 *
 * One JSON file per renewed grant (named by a hash of the key, mode 0600, directory 0700), replaced
 * atomically. `withLock` takes an exclusive lock file for the same key, so two processes (a `--watch` loop and
 * a one-shot `renew`, or two copies of a server) never renew the same grant at once. A lock left behind by a
 * crashed process is taken over once it is older than `staleLockMs`.
 *
 * The files hold the signed successor until it is delivered: keep the directory private.
 *
 * @packageDocumentation
 */

import { createHash, randomBytes } from "node:crypto";
import { mkdir, open, readFile, rename, stat, unlink } from "node:fs/promises";
import { join } from "node:path";
import type { RenewalRecord, RenewalStateStore } from "./delegation-renewal";

export interface FileRenewalStateStoreOptions {
  /** A lock older than this is treated as abandoned. Default 2 minutes. */
  staleLockMs?: number;
  /** How long `withLock` waits for another holder before failing. Default 30 seconds. */
  lockWaitMs?: number;
}

const DEFAULT_STALE_LOCK_MS = 120_000;
const DEFAULT_LOCK_WAIT_MS = 30_000;
const LOCK_POLL_MS = 25;

function sleep(ms: number): Promise<void> {
  return new Promise((resolve) => setTimeout(resolve, ms));
}

export class FileRenewalStateStore implements RenewalStateStore {
  private readonly staleLockMs: number;
  private readonly lockWaitMs: number;

  constructor(private readonly directory: string, options: FileRenewalStateStoreOptions = {}) {
    this.staleLockMs = options.staleLockMs ?? DEFAULT_STALE_LOCK_MS;
    this.lockWaitMs = options.lockWaitMs ?? DEFAULT_LOCK_WAIT_MS;
  }

  private fileFor(key: string): string {
    return join(this.directory, `${createHash("sha256").update(key).digest("hex").slice(0, 40)}.json`);
  }

  async read(key: string): Promise<RenewalRecord | undefined> {
    let text: string;
    try {
      text = await readFile(this.fileFor(key), "utf8");
    } catch (error) {
      if ((error as NodeJS.ErrnoException).code === "ENOENT") return undefined;
      throw error;
    }
    // A damaged record is an error, not "nothing recorded": treating it as empty could sign a second successor.
    const parsed: unknown = JSON.parse(text);
    if (typeof parsed !== "object" || parsed === null || (parsed as { v?: unknown }).v !== 1) {
      throw new Error("Renewal state file is damaged.");
    }
    return parsed as RenewalRecord;
  }

  async write(key: string, record: RenewalRecord): Promise<void> {
    await mkdir(this.directory, { recursive: true, mode: 0o700 });
    const target = this.fileFor(key);
    const scratch = `${target}.${process.pid}.${randomBytes(4).toString("hex")}.tmp`;
    const handle = await open(scratch, "w", 0o600);
    try {
      await handle.writeFile(JSON.stringify(record), "utf8");
      await handle.sync();
    } finally {
      await handle.close();
    }
    try {
      await rename(scratch, target);
    } catch (error) {
      await unlink(scratch).catch(() => undefined);
      throw error;
    }
  }

  async withLock<T>(key: string, fn: () => Promise<T>): Promise<T> {
    await mkdir(this.directory, { recursive: true, mode: 0o700 });
    const lockPath = `${this.fileFor(key)}.lock`;
    const deadline = Date.now() + this.lockWaitMs;
    for (;;) {
      try {
        const handle = await open(lockPath, "wx", 0o600);
        await handle.writeFile(`${process.pid} ${Date.now()}`, "utf8");
        await handle.close();
        break;
      } catch (error) {
        if ((error as NodeJS.ErrnoException).code !== "EEXIST") throw error;
        if (await this.takeOverIfStale(lockPath)) continue;
        if (Date.now() >= deadline) throw new Error("Timed out waiting for another renewal of this grant.");
        await sleep(LOCK_POLL_MS);
      }
    }
    try {
      return await fn();
    } finally {
      await unlink(lockPath).catch(() => undefined);
    }
  }

  private async takeOverIfStale(lockPath: string): Promise<boolean> {
    try {
      const { mtimeMs } = await stat(lockPath);
      if (Date.now() - mtimeMs < this.staleLockMs) return false;
      await unlink(lockPath);
      return true;
    } catch (error) {
      // Released between the check and here: just try again.
      return (error as NodeJS.ErrnoException).code === "ENOENT";
    }
  }
}

/** Convenience for callers that build the state directory from a profile directory. */
export function renewalStateDirectory(profileDirectory: string): string {
  return join(profileDirectory, "renewal");
}
