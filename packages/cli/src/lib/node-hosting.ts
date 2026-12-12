import { spawnSync } from "node:child_process";
import { existsSync } from "node:fs";
import { ExitCode } from "../config/constants.js";
import { CLIError } from "../output/errors.js";
import { findNodeBinary, resolveLocalNodePaths, type LocalNodePaths } from "./local-node.js";

export interface NodeHostingDeps {
  readonly paths?: LocalNodePaths;
  readonly binaryPath?: string;
  readonly spawn?: typeof spawnSync;
  readonly exists?: (path: string) => boolean;
}

export function runNodeHostingCli(
  subcommandArgs: readonly string[],
  configPathOverride?: string,
  deps: NodeHostingDeps = {},
): unknown {
  const paths = deps.paths ?? resolveLocalNodePaths();
  const exists = deps.exists ?? existsSync;
  const binaryPath = deps.binaryPath ?? findNodeBinary({ paths })?.path;
  if (!binaryPath) {
    throw new CLIError(
      "NODE_BINARY_NOT_FOUND",
      "No tinycloud-node binary found. Install it or run `tinycloud setup --download`.",
      ExitCode.NOT_FOUND,
    );
  }

  const args = ["node", "hosting", ...subcommandArgs];
  if (configPathOverride) {
    args.push("--config", configPathOverride);
  } else if (exists(paths.configFile)) {
    args.push("--config", paths.configFile);
  }
  args.push("--json");

  const execSync = deps.spawn ?? spawnSync;
  const result = execSync(binaryPath, args, {
    encoding: "utf8",
    stdio: ["ignore", "pipe", "pipe"],
  });

  if (result.error) {
    throw new CLIError("NODE_ERROR", result.error.message, ExitCode.NODE_ERROR);
  }
  if (result.status !== 0) {
    const detail = (result.stderr || result.stdout || "").trim() || `exit code ${String(result.status)}`;
    throw new CLIError("NODE_ERROR", detail, ExitCode.NODE_ERROR);
  }

  const raw = (result.stdout || "").trim();
  if (!raw) return {};
  try {
    return JSON.parse(raw) as unknown;
  } catch {
    return { output: raw };
  }
}
