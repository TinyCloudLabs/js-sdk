// `tinycloud node update`: move the local node to the release pinned in this
// CLI (node-release.json). The new executable is downloaded and checked against
// the pinned SHA-256 values before the running node is touched. The swap keeps
// the previous executable next to it, and a node that does not come back healthy
// with the same node ID and the pinned version is put back on the previous
// executable.
//
// node.env, tinycloud.toml and the data directory are never read or written here.
import { createHash, randomUUID } from "node:crypto";
import { createReadStream, existsSync, realpathSync } from "node:fs";
import { rename, rm } from "node:fs/promises";
import { join, resolve } from "node:path";
import { ExitCode } from "../config/constants.js";
import { CLIError } from "../output/errors.js";
import { acquireInstallLock, HOLDER_MARGIN_MS, LOCK_MAX_AGE_MS, type InstallLock } from "./install-lock.js";
import {
  probeNodeHealthAndInfo,
  readLocalNodeState,
  resolveLocalNodePaths,
  waitForNodeReady,
  writeLocalNodeState,
  type LocalNodePaths,
  type LocalNodeState,
  type NodeHealthAndInfo,
} from "./local-node.js";
import { fetchNodeBinary } from "./node-fetch.js";
import { compareNodeVersions } from "./node-release-pin.js";
import {
  loadNodeRelease,
  NODE_BINARY_NAME,
  resolveNodeTarget,
  type NodeArtifact,
  type NodeRelease,
  type NodeTarget,
} from "./node-release.js";
import {
  getLocalNodeServiceStatus,
  installLocalNodeService,
  startLocalNodeService,
  stopLocalNodeService,
  type NodeServiceActionResult,
  type NodeServiceDeps,
} from "./node-service.js";

/** The executable the update replaced, kept next to the new one. */
export const NODE_PREVIOUS_BINARY_NAME = `${NODE_BINARY_NAME}.previous`;
/** Each run downloads to its own `.tinycloud-node.update-<id>` next to the executable. */
export const NODE_STAGED_BINARY_PREFIX = `.${NODE_BINARY_NAME}.update-`;
const DEFAULT_READY_TIMEOUT_MS = 30_000;

export interface NodeUpdateDeps {
  readonly serviceDeps?: NodeServiceDeps;
  readonly release?: NodeRelease;
  readonly target?: NodeTarget | null;
  readonly fetchNodeImpl?: typeof fetchNodeBinary;
  readonly waitReadyImpl?: typeof waitForNodeReady;
  readonly probeImpl?: (url: string) => Promise<NodeHealthAndInfo>;
  readonly acquireLockImpl?: (root: string) => InstallLock | null;
}

export interface NodeUpdateOptions {
  readonly paths?: LocalNodePaths;
  readonly readyTimeoutMs?: number;
}

/**
 * What the update did: `up-to-date` (the node already ran the pinned release), `started` (the pinned release was
 * installed but stopped), `restarted` (the pinned release was installed but an older one was still running), or
 * `updated` (the pinned release was downloaded and swapped in).
 */
export type NodeUpdateAction = "up-to-date" | "started" | "restarted" | "updated";

export interface NodeUpdateResult {
  readonly action: NodeUpdateAction;
  readonly updated: boolean;
  readonly upToDate: boolean;
  readonly version: string;
  readonly previousVersion: string | null;
  readonly binaryPath: string;
  readonly previousBinaryPath: string | null;
  readonly url: string;
  readonly nodeDid: string;
  readonly serviceManager: string;
}

async function sha256File(path: string): Promise<{ sha256: string; size: number } | null> {
  if (!existsSync(path)) return null;
  const hash = createHash("sha256");
  let size = 0;
  try {
    for await (const chunk of createReadStream(path)) {
      hash.update(chunk as Buffer);
      size += (chunk as Buffer).length;
    }
  } catch {
    return null;
  }
  return { sha256: hash.digest("hex"), size };
}

function matchesPin(file: { sha256: string; size: number } | null, artifact: NodeArtifact): boolean {
  return file !== null && file.sha256 === artifact.binary.sha256 && file.size === artifact.binary.size;
}

/** `1.26.42` out of whatever `/info` reports (`1.26.42`, `v1.26.42`, `tinycloud-node 1.26.42 (abc)`). */
export function releaseVersionOf(reported: string | undefined): string | null {
  const match = reported ? /(\d+\.\d+\.\d+)/.exec(reported) : null;
  return match ? match[1] : null;
}

/** The file a path names once `.`, `..`, doubled separators and symlinks are resolved. */
function canonicalPath(path: string): string {
  try {
    return realpathSync(path);
  } catch {
    return resolve(path);
  }
}

function errorMessage(error: unknown): string {
  return error instanceof Error ? error.message : String(error);
}

function notChanged(code: string, message: string, hint?: string): CLIError {
  return new CLIError(code, message, ExitCode.NODE_ERROR, hint ? { hint } : undefined);
}

export async function runNodeUpdate(options: NodeUpdateOptions = {}, deps: NodeUpdateDeps = {}): Promise<NodeUpdateResult> {
  const serviceDeps = deps.serviceDeps ?? {};
  const paths = options.paths ?? resolveLocalNodePaths({ homeDir: serviceDeps.homeDir });
  if (!readLocalNodeState(paths.stateFile)) {
    throw new CLIError(
      "LOCAL_NODE_NOT_CONFIGURED",
      "There is no local node to update on this machine. Run `tinycloud setup` to install one.",
      ExitCode.NOT_FOUND,
    );
  }
  const target = deps.target !== undefined ? deps.target : resolveNodeTarget();
  if (!target) {
    throw new CLIError(
      "UNSUPPORTED_PLATFORM",
      `No prebuilt tinycloud-node release exists for ${process.platform}/${process.arch}. Build it from source and run \`tinycloud node start --node-bin <path>\`.`,
      ExitCode.ERROR,
    );
  }

  // One update at a time: two runs would share the backup and the service. The lock is ours until `lock.valid()` turns
  // false; taken after `lockRequestedAt`, so it stays valid at least until `lockedUntil`.
  const lockRequestedAt = Date.now();
  const lock = (deps.acquireLockImpl ?? acquireInstallLock)(paths.binDir);
  if (!lock) {
    throw new CLIError(
      "NODE_UPDATE_IN_PROGRESS",
      "Another `tinycloud node update` is updating this node. Run it again once that one has finished.",
      ExitCode.ERROR,
    );
  }
  try {
    // The state is read under the lock, so it is what the previous update left.
    const state = readLocalNodeState(paths.stateFile);
    if (!state) {
      throw new CLIError(
        "LOCAL_NODE_NOT_CONFIGURED",
        "There is no local node to update on this machine. Run `tinycloud setup` to install one.",
        ExitCode.NOT_FOUND,
      );
    }
    const held = { lock, lockedUntil: lockRequestedAt + LOCK_MAX_AGE_MS - HOLDER_MARGIN_MS };
    return await updateNode(state, paths, target, options, deps, held);
  } finally {
    lock.release();
  }
}

async function updateNode(
  state: LocalNodeState,
  paths: LocalNodePaths,
  target: NodeTarget,
  options: NodeUpdateOptions,
  deps: NodeUpdateDeps,
  held: { readonly lock: InstallLock; readonly lockedUntil: number },
): Promise<NodeUpdateResult> {
  const serviceDeps = deps.serviceDeps ?? {};
  const release = deps.release ?? loadNodeRelease();
  const pinned = release.recommended;
  const artifact = release.targets[target];
  const installed = paths.installedBinary;
  const previous = join(paths.binDir, NODE_PREVIOUS_BINARY_NAME);
  const probe = deps.probeImpl ?? ((url: string) => probeNodeHealthAndInfo(url));
  const waitReady = deps.waitReadyImpl ?? waitForNodeReady;
  const readyTimeoutMs = options.readyTimeoutMs ?? DEFAULT_READY_TIMEOUT_MS;
  const runsInstalled = canonicalPath(state.binaryPath) === canonicalPath(installed);
  const runsPinned = matchesPin(await sha256File(state.binaryPath), artifact);

  // 1. Which node this is. The node ID recorded at setup is the one the node must come back with.
  const expectedDid = state.nodeDid;
  if (!expectedDid) {
    throw notChanged(
      "NODE_UPDATE_IDENTITY_UNKNOWN",
      "This machine has no node ID on record for the local node, so the update cannot check that the same node comes back. The node was not changed.",
      "Run `tinycloud node start` to record it, then `tinycloud node update` again.",
    );
  }
  const before = await probe(state.url);
  if (before.healthy && before.nodeId !== expectedDid) {
    throw notChanged(
      "NODE_UPDATE_IDENTITY_CHANGED",
      before.nodeId
        ? `The node at ${state.url} reports node ID ${before.nodeId}, not this machine's node ${expectedDid}. The node was not changed.`
        : `The node at ${state.url} reports no node ID, so it cannot be checked against this machine's node ${expectedDid}. The node was not changed.`,
      "Run `tinycloud node status` to see which node answers there.",
    );
  }

  // 2. Never move a node back to an older release than the one it runs. A running node is asked; a stopped one is
  // checked against the release recorded when it last ran. Without either, only the pinned executable goes ahead.
  const liveVersion = before.healthy ? releaseVersionOf(before.version) : null;
  if (before.healthy && !liveVersion) {
    throw notChanged(
      "NODE_UPDATE_VERSION_UNKNOWN",
      `The node at ${state.url} reports ${before.version ? `version "${before.version}", which names no release` : "no release version"}, so the update cannot check which release it runs. The node was not changed.`,
      "Run `tinycloud node status` to see which node answers there.",
    );
  }
  const previousVersion = liveVersion ?? releaseVersionOf(state.nodeVersion);
  if (!previousVersion && !runsPinned) {
    throw notChanged(
      "NODE_UPDATE_VERSION_UNKNOWN",
      "This machine has no release on record for the local node, so the update cannot check which release it runs. The node was not changed.",
      "Run `tinycloud node start` to record it, then `tinycloud node update` again.",
    );
  }
  if (previousVersion && compareNodeVersions(previousVersion, pinned) > 0) {
    throw new CLIError(
      "NODE_NEWER_THAN_PIN",
      `The local node runs tinycloud-node ${previousVersion}, newer than ${pinned}, the release this CLI installs. The node was not changed.`,
      ExitCode.USAGE_ERROR,
      { hint: "Run `tinycloud upgrade` for a CLI that installs this release or a newer one." },
    );
  }

  const waitHealthy = async (
    started: NodeServiceActionResult,
    wantVersion: string | null,
    timeoutMs: number,
  ): Promise<NodeHealthAndInfo & { nodeId: string }> => {
    const ready = await waitReady(state.url, {
      timeoutMs,
      ...(started.serviceManager === "detached-pid"
        ? { pid: started.pid, isPidAlive: serviceDeps.isPidAlive, stderrLog: paths.stderrLog, envFile: paths.envFile }
        : {}),
    });
    if (ready.nodeId !== expectedDid) {
      throw new CLIError(
        "NODE_UPDATE_IDENTITY_CHANGED",
        `The node came back with node ID ${ready.nodeId} instead of ${expectedDid}.`,
        ExitCode.NODE_ERROR,
      );
    }
    if (wantVersion && releaseVersionOf(ready.version) !== wantVersion) {
      throw new CLIError(
        "NODE_UPDATE_VERSION_MISMATCH",
        `The node reports ${ready.version ? `version ${ready.version}` : "no release version"} instead of ${wantVersion}.`,
        ExitCode.NODE_ERROR,
      );
    }
    return ready;
  };
  const recordRunning = (binaryPath: string, ready: NodeHealthAndInfo & { nodeId: string }): void => {
    const latest = readLocalNodeState(paths.stateFile) ?? state;
    writeLocalNodeState(paths.stateFile, {
      ...latest,
      binaryPath,
      nodeDid: ready.nodeId,
      ...(ready.version ? { nodeVersion: ready.version } : {}),
      updatedAt: new Date().toISOString(),
    });
  };

  // 3. The pinned executable is already in place: make sure it is the one running.
  if (runsPinned) {
    if (before.healthy && liveVersion === pinned) {
      return {
        action: "up-to-date",
        updated: false,
        upToDate: true,
        version: pinned,
        previousVersion,
        binaryPath: state.binaryPath,
        previousBinaryPath: null,
        url: state.url,
        nodeDid: expectedDid,
        serviceManager: getLocalNodeServiceStatus({ paths, deps: serviceDeps }).serviceManager,
      };
    }
    const restart = before.healthy;
    try {
      if (restart) await stopLocalNodeService({ paths, deps: serviceDeps });
      const started = await startLocalNodeService({ paths, binaryPath: state.binaryPath, port: state.port, deps: serviceDeps });
      const ready = await waitHealthy(started, pinned, readyTimeoutMs);
      recordRunning(state.binaryPath, ready);
      return {
        action: restart ? "restarted" : "started",
        updated: restart,
        upToDate: true,
        version: pinned,
        previousVersion,
        binaryPath: state.binaryPath,
        previousBinaryPath: null,
        url: state.url,
        nodeDid: ready.nodeId,
        serviceManager: started.serviceManager,
      };
    } catch (failure) {
      throw new CLIError(
        "NODE_UPDATE_START_FAILED",
        `tinycloud-node ${pinned} is installed, but ${restart ? "restarting" : "starting"} the node on it failed (${errorMessage(failure)}).`,
        ExitCode.NODE_ERROR,
        { hint: "Run `tinycloud node logs` to see why the node did not start." },
      );
    }
  }

  // 4. Download and check the new executable while the node keeps running.
  const staged = join(paths.binDir, `${NODE_STAGED_BINARY_PREFIX}${randomUUID()}`);
  const fetchImpl = deps.fetchNodeImpl ?? fetchNodeBinary;
  try {
    await fetchImpl({ artifact, destination: staged });
    if (!matchesPin(await sha256File(staged), artifact)) {
      throw new CLIError(
        "NODE_ARTIFACT_INTEGRITY",
        `The downloaded node executable does not match the pin for tinycloud-node ${pinned}; the node was not changed.`,
        ExitCode.ERROR,
      );
    }

    // 5. Stop the node. Nothing has been swapped yet, so a failure here is reported as it is. The swap starts only while
    // this run still holds the lock, and every wait after it ends before the lock can pass to another run.
    if (!held.lock.valid()) {
      throw notChanged(
        "NODE_UPDATE_LOCK_EXPIRED",
        "This update ran longer than one update may hold this node, so it stopped before changing anything. The node was not changed.",
        "Run `tinycloud node update` again.",
      );
    }
    await stopLocalNodeService({ paths, deps: serviceDeps });
    const lockLeftMs = (): number => held.lockedUntil - Date.now();

    // 6. Keep the current executable as the backup, move the new one into place, and start it.
    const hadInstalled = existsSync(installed);
    let backedUp = false;
    let swapped = false;
    // A node run by its service manager keeps it; a background process stays a background process.
    const keepsService = (onInstalled: boolean): boolean => onInstalled || state.serviceManager === "detached-pid";
    const bringUp = async (binaryPath: string, onInstalled: boolean): Promise<NodeServiceActionResult> =>
      keepsService(onInstalled)
        ? startLocalNodeService({ paths, binaryPath, port: state.port, deps: serviceDeps })
        : installLocalNodeService({ paths, binaryPath, port: state.port, start: true, deps: serviceDeps });

    try {
      if (hadInstalled) {
        await rename(installed, previous);
        backedUp = true;
      }
      await rename(staged, installed);
      swapped = true;
      const started = await bringUp(installed, runsInstalled);
      const ready = await waitHealthy(started, pinned, Math.max(0, Math.min(readyTimeoutMs, lockLeftMs())));
      recordRunning(installed, ready);
      // A node that ran another executable keeps that one; the managed copy it replaced is not a release to go back to.
      // The update has succeeded by now, so a copy that cannot be removed is left in place.
      if (!runsInstalled && backedUp) await rm(previous, { force: true }).catch(() => undefined);
      return {
        action: "updated",
        updated: true,
        upToDate: true,
        version: pinned,
        previousVersion,
        binaryPath: installed,
        previousBinaryPath: runsInstalled ? (backedUp ? previous : null) : state.binaryPath,
        url: state.url,
        nodeDid: ready.nodeId,
        serviceManager: started.serviceManager,
      };
    } catch (failure) {
      const reason = errorMessage(failure);
      try {
        await stopLocalNodeService({ paths, deps: serviceDeps });
        if (backedUp) {
          await rename(previous, installed);
        } else if (swapped) {
          await rm(installed, { force: true });
        }
        const restarted = await bringUp(state.binaryPath, runsInstalled);
        // The previous release started before, so give it the full default time even after a short --timeout; a longer
        // --timeout is kept only while the lock is still ours.
        const back = await waitHealthy(restarted, null, Math.max(Math.min(readyTimeoutMs, lockLeftMs()), DEFAULT_READY_TIMEOUT_MS));
        // Keep what the service manager and other commands wrote meanwhile; only the executable and release go back,
        // the release as the restarted node reports it.
        const { nodeVersion: _swappedVersion, ...latest } = readLocalNodeState(paths.stateFile) ?? state;
        writeLocalNodeState(paths.stateFile, {
          ...latest,
          binaryPath: state.binaryPath,
          nodeDid: expectedDid,
          ...(back.version ? { nodeVersion: back.version } : {}),
          updatedAt: new Date().toISOString(),
        });
      } catch (rollbackFailure) {
        throw new CLIError(
          "NODE_UPDATE_ROLLBACK_FAILED",
          `Updating the node to ${pinned} failed (${reason}), and starting the previous release again also failed (${errorMessage(rollbackFailure)}).`,
          ExitCode.NODE_ERROR,
          {
            hint: `The previous executable is ${runsInstalled && backedUp && existsSync(previous) ? previous : state.binaryPath}. Run \`tinycloud node start --node-bin <that path>\`, then \`tinycloud node logs\` to see why the node stopped.`,
          },
        );
      }
      throw new CLIError(
        "NODE_UPDATE_ROLLED_BACK",
        `Updating the node to ${pinned} failed (${reason}). The node is running its previous release again.`,
        ExitCode.NODE_ERROR,
        { hint: "Run `tinycloud node logs` to see why the new release did not start." },
      );
    }
  } finally {
    await rm(staged, { force: true });
  }
}
