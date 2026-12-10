// Locates the `tinycloud-node` executable, or installs the pinned release into
// `~/.tinycloud/node/bin/tinycloud-node`. A Homebrew, cargo, or PATH install is
// used as is and is updated by its own package manager.
import { spawnSync } from "node:child_process";
import { ExitCode } from "../config/constants.js";
import { CLIError } from "../output/errors.js";
import { findNodeBinary, type LocalNodeBinarySource, type LocalNodePaths } from "./local-node.js";
import { fetchNodeBinary } from "./node-fetch.js";
import { loadNodeRelease, resolveNodeTarget } from "./node-release.js";

export type NodeBinaryOrigin = LocalNodeBinarySource | "downloaded";

export interface EnsureNodeBinaryResult {
  readonly path: string;
  readonly source: NodeBinaryOrigin;
  readonly version: string | null;
  readonly downloaded: boolean;
}

export interface EnsureNodeBinaryOptions {
  readonly paths: LocalNodePaths;
  readonly nodeBin?: string;
  /** Download the pinned release when no binary is found, and refresh a previously downloaded one that is older. */
  readonly download?: boolean;
  /** Ask before downloading when no binary is found (interactive terminals). */
  readonly prompt?: (question: string) => Promise<boolean>;
  readonly env?: Readonly<Record<string, string | undefined>>;
  readonly fetchNodeImpl?: typeof fetchNodeBinary;
  readonly readVersion?: (binary: string) => string | null;
}

/** `tinycloud-node --version` -> `1.26.41`, or null when it cannot be read. */
export function readNodeBinaryVersion(binary: string): string | null {
  const res = spawnSync(binary, ["--version"], { encoding: "utf8", timeout: 10_000, env: { PATH: process.env.PATH ?? "" } });
  if (res.status !== 0) return null;
  const match = /(\d+\.\d+\.\d+)/.exec(res.stdout ?? "");
  return match ? match[1]! : null;
}

/** Package-manager command that updates a node binary the CLI did not install. */
export function externalNodeUpdateHint(path: string): string {
  if (path.includes("/Cellar/") || path.startsWith("/opt/homebrew/") || path.startsWith("/usr/local/")) {
    return "brew upgrade tinycloudlabs/tap/tinycloud-node";
  }
  if (path.includes("/.cargo/")) return "cargo install --locked tinycloud-node";
  return `replace ${path} with tinycloud-node ${loadNodeRelease().recommended}`;
}

async function downloadPinned(options: EnsureNodeBinaryOptions): Promise<EnsureNodeBinaryResult> {
  const target = resolveNodeTarget();
  if (!target) {
    throw new CLIError(
      "UNSUPPORTED_PLATFORM",
      `No prebuilt tinycloud-node release exists for ${process.platform}/${process.arch}. Build from source and pass --node-bin <path>.`,
      ExitCode.ERROR,
    );
  }
  const release = loadNodeRelease();
  const fetchImpl = options.fetchNodeImpl ?? fetchNodeBinary;
  await fetchImpl({ artifact: release.targets[target], destination: options.paths.installedBinary });
  return { path: options.paths.installedBinary, source: "downloaded", version: release.recommended, downloaded: true };
}

export async function ensureNodeBinary(options: EnsureNodeBinaryOptions): Promise<EnsureNodeBinaryResult> {
  const readVersion = options.readVersion ?? readNodeBinaryVersion;
  const found = findNodeBinary({
    explicitPath: options.nodeBin,
    env: options.env,
    paths: options.paths,
    homeDir: options.paths.osHome,
  });

  if (found) {
    const version = readVersion(found.path);
    // Refresh only the copy this CLI downloaded; other installs belong to their package manager.
    if (options.download === true && found.source === "installed" && version !== loadNodeRelease().recommended) {
      return downloadPinned(options);
    }
    return { path: found.path, source: found.source, version, downloaded: false };
  }

  let shouldDownload = options.download === true;
  if (!shouldDownload && options.prompt) {
    shouldDownload = await options.prompt(
      `tinycloud-node was not found. Download the verified ${loadNodeRelease().recommended} release into ${options.paths.installedBinary}? [Y/n] `,
    );
  }
  if (!shouldDownload) {
    throw new CLIError(
      "NODE_BINARY_NOT_FOUND",
      "Could not find a `tinycloud-node` binary on PATH or in the standard install locations.",
      ExitCode.NOT_FOUND,
      {
        hint: "Re-run with `--download`, install with Homebrew (`brew install tinycloudlabs/tap/tinycloud`), or pass `--node-bin <path>`.",
      },
    );
  }
  return downloadPinned(options);
}

/**
 * `tinycloud node update`: bring the CLI-installed binary to the pinned
 * release. A binary installed some other way is reported with the command
 * that updates it.
 */
export async function updateNodeBinary(options: Omit<EnsureNodeBinaryOptions, "download" | "prompt">): Promise<
  EnsureNodeBinaryResult & { readonly previousVersion: string | null; readonly updated: boolean }
> {
  const readVersion = options.readVersion ?? readNodeBinaryVersion;
  const recommended = loadNodeRelease().recommended;
  const found = findNodeBinary({
    explicitPath: options.nodeBin,
    env: options.env,
    paths: options.paths,
    homeDir: options.paths.osHome,
  });
  if (found && found.source !== "installed") {
    const version = readVersion(found.path);
    if (version === recommended) {
      return { path: found.path, source: found.source, version, downloaded: false, previousVersion: version, updated: false };
    }
    throw new CLIError(
      "NODE_BINARY_EXTERNAL",
      `tinycloud-node at ${found.path} (${version ?? "unknown version"}) is managed outside the TinyCloud CLI.`,
      ExitCode.USAGE_ERROR,
      { hint: `Update it with: ${externalNodeUpdateHint(found.path)}` },
    );
  }
  const previousVersion = found ? readVersion(found.path) : null;
  if (found && previousVersion === recommended) {
    return { path: found.path, source: found.source, version: previousVersion, downloaded: false, previousVersion, updated: false };
  }
  const result = await downloadPinned(options);
  return { ...result, previousVersion, updated: true };
}
