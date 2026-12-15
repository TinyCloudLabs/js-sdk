// `tinycloud node update`: move the local node to the release pinned in this
// CLI (node-release.json). The new executable is downloaded and checked against
// the pinned SHA-256 values before the running node is touched. The swap keeps
// the previous executable next to it, and a node that does not come back healthy
// with the same node ID is put back on the previous executable.
//
// node.env, tinycloud.toml and the data directory are never read or written here.
import { createHash } from "node:crypto";
import { createReadStream, existsSync } from "node:fs";
import { rename, rm } from "node:fs/promises";
import { join } from "node:path";
import { ExitCode } from "../config/constants.js";
import { CLIError } from "../output/errors.js";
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
const NODE_STAGED_BINARY_NAME = `.${NODE_BINARY_NAME}.update`;
const DEFAULT_READY_TIMEOUT_MS = 30_000;

export interface NodeUpdateDeps {
  readonly serviceDeps?: NodeServiceDeps;
  readonly release?: NodeRelease;
  readonly target?: NodeTarget | null;
  readonly fetchNodeImpl?: typeof fetchNodeBinary;
  readonly waitReadyImpl?: typeof waitForNodeReady;
  readonly probeImpl?: (url: string) => Promise<NodeHealthAndInfo>;
}

export interface NodeUpdateOptions {
  readonly paths?: LocalNodePaths;
  readonly readyTimeoutMs?: number;
}

export interface NodeUpdateResult {
  readonly updated: boolean;
  readonly upToDate: boolean;
  readonly version: string;
  readonly previousVersion: string | null;
  readonly binaryPath: string;
  readonly previousBinaryPath: string | null;
  readonly url: string;
  readonly nodeDid: string | null;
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

function errorMessage(error: unknown): string {
  return error instanceof Error ? error.message : String(error);
}

export async function runNodeUpdate(options: NodeUpdateOptions = {}, deps: NodeUpdateDeps = {}): Promise<NodeUpdateResult> {
  const serviceDeps = deps.serviceDeps ?? {};
  const paths = options.paths ?? resolveLocalNodePaths({ homeDir: serviceDeps.homeDir });
  const state = readLocalNodeState(paths.stateFile);
  if (!state) {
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
  const release = deps.release ?? loadNodeRelease();
  const artifact = release.targets[target];
  const installed = paths.installedBinary;
  const previous = join(paths.binDir, NODE_PREVIOUS_BINARY_NAME);
  const staged = join(paths.binDir, NODE_STAGED_BINARY_NAME);
  const probe = deps.probeImpl ?? ((url: string) => probeNodeHealthAndInfo(url));
  const waitReady = deps.waitReadyImpl ?? waitForNodeReady;
  const readyTimeoutMs = options.readyTimeoutMs ?? DEFAULT_READY_TIMEOUT_MS;

  const before = await probe(state.url);
  const previousVersion = releaseVersionOf(before.version) ?? releaseVersionOf(state.nodeVersion) ?? null;
  const expectedDid = (before.healthy ? before.nodeId : undefined) ?? state.nodeDid ?? null;

  // 1. Already on the pinned executable: nothing to download or restart.
  if (matchesPin(await sha256File(state.binaryPath), artifact)) {
    const status = getLocalNodeServiceStatus({ paths, deps: serviceDeps });
    return {
      updated: false,
      upToDate: true,
      version: release.recommended,
      previousVersion,
      binaryPath: state.binaryPath,
      previousBinaryPath: null,
      url: state.url,
      nodeDid: expectedDid,
      serviceManager: status.serviceManager,
    };
  }

  // 2. Download and check the new executable while the node keeps running.
  const fetchImpl = deps.fetchNodeImpl ?? fetchNodeBinary;
  try {
    await fetchImpl({ artifact, destination: staged });
    if (!matchesPin(await sha256File(staged), artifact)) {
      throw new CLIError(
        "NODE_ARTIFACT_INTEGRITY",
        `The downloaded node executable does not match the pin for tinycloud-node ${release.recommended}; the node was not changed.`,
        ExitCode.ERROR,
      );
    }
  } catch (error) {
    await rm(staged, { force: true });
    throw error;
  }

  // 3. Stop, keep the current executable as the backup, and move the new one into place.
  const runsInstalled = state.binaryPath === installed;
  const hadInstalled = existsSync(installed);
  let backedUp = false;
  let swapped = false;
  const bringUp = async (binaryPath: string, onInstalled: boolean): Promise<NodeServiceActionResult> =>
    onInstalled
      ? startLocalNodeService({ paths, binaryPath, port: state.port, deps: serviceDeps })
      : installLocalNodeService({ paths, binaryPath, port: state.port, start: true, deps: serviceDeps });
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
    if (expectedDid && ready.nodeId !== expectedDid) {
      throw new CLIError(
        "NODE_UPDATE_IDENTITY_CHANGED",
        `The node came back with node ID ${ready.nodeId} instead of ${expectedDid}.`,
        ExitCode.NODE_ERROR,
      );
    }
    const reported = releaseVersionOf(ready.version);
    if (wantVersion && reported && reported !== wantVersion) {
      throw new CLIError(
        "NODE_UPDATE_VERSION_MISMATCH",
        `The node reports version ${reported} instead of ${wantVersion}.`,
        ExitCode.NODE_ERROR,
      );
    }
    return ready;
  };

  try {
    await stopLocalNodeService({ paths, deps: serviceDeps });
    if (hadInstalled) {
      await rename(installed, previous);
      backedUp = true;
    }
    await rename(staged, installed);
    swapped = true;
    const started = await bringUp(installed, runsInstalled);
    const ready = await waitHealthy(started, release.recommended, readyTimeoutMs);

    const latest = readLocalNodeState(paths.stateFile) ?? state;
    const nextState: LocalNodeState = {
      ...latest,
      binaryPath: installed,
      nodeDid: ready.nodeId,
      ...(ready.version ? { nodeVersion: ready.version } : {}),
      updatedAt: new Date().toISOString(),
    };
    writeLocalNodeState(paths.stateFile, nextState);
    return {
      updated: true,
      upToDate: true,
      version: release.recommended,
      previousVersion,
      binaryPath: installed,
      previousBinaryPath: runsInstalled ? (hadInstalled ? previous : null) : state.binaryPath,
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
      await rm(staged, { force: true });
      const restarted = await bringUp(state.binaryPath, runsInstalled);
      // The previous release started before, so give it the full default time even after a short --timeout.
      await waitHealthy(restarted, null, Math.max(readyTimeoutMs, DEFAULT_READY_TIMEOUT_MS));
      writeLocalNodeState(paths.stateFile, { ...state, updatedAt: new Date().toISOString() });
    } catch (rollbackFailure) {
      throw new CLIError(
        "NODE_UPDATE_ROLLBACK_FAILED",
        `Updating the node to ${release.recommended} failed (${reason}), and starting the previous release again also failed (${errorMessage(rollbackFailure)}).`,
        ExitCode.NODE_ERROR,
        {
          hint: `The previous executable is ${backedUp && existsSync(previous) ? previous : state.binaryPath}. Run \`tinycloud node start --node-bin <that path>\`, then \`tinycloud node logs\` to see why the node stopped.`,
        },
      );
    }
    throw new CLIError(
      "NODE_UPDATE_ROLLED_BACK",
      `Updating the node to ${release.recommended} failed (${reason}). The node is running its previous release again.`,
      ExitCode.NODE_ERROR,
      { hint: "Run `tinycloud node logs` to see why the new release did not start." },
    );
  }
}
