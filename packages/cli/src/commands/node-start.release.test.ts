import { afterAll, beforeEach, describe, expect, mock, test } from "bun:test";
import { chmodSync, mkdirSync, mkdtempSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import * as realLocalNode from "../lib/local-node.js";
import * as realNodeService from "../lib/node-service.js";

const NODE_DID = "did:key:z6MkNodeStartReleaseTest";
const home = mkdtempSync(join(tmpdir(), "tc-node-start-release-"));
const previousTcHome = process.env.TC_HOME;
process.env.TC_HOME = home;

let reported: string | undefined;
const installs: string[] = [];

mock.module("../lib/node-service.js", () => ({
  ...realNodeService,
  installLocalNodeService: async (input: { binaryPath: string }) => {
    installs.push(input.binaryPath);
    return { serviceManager: "systemd-user" as const, pid: undefined };
  },
  startLocalNodeService: async () => ({ serviceManager: "systemd-user" as const, pid: undefined }),
}));
mock.module("../lib/local-node.js", () => ({
  ...realLocalNode,
  waitForNodeReady: async () => ({ healthy: true, nodeId: NODE_DID, ...(reported ? { version: reported } : {}) }),
}));

const { Command } = await import("commander");
const { registerNodeCommand } = await import("./node.js");
const { readLocalNodeState, resolveLocalNodePaths, writeLocalNodeState } = realLocalNode;

afterAll(() => {
  if (previousTcHome === undefined) delete process.env.TC_HOME;
  else process.env.TC_HOME = previousTcHome;
  rmSync(home, { recursive: true, force: true });
});

function executable(name: string): string {
  const dir = join(home, "bins");
  mkdirSync(dir, { recursive: true });
  const path = join(dir, name);
  writeFileSync(path, "#!/bin/sh\nexit 0\n");
  chmodSync(path, 0o755);
  return path;
}

async function nodeStart(...args: string[]): Promise<void> {
  const program = new Command();
  program.exitOverride();
  registerNodeCommand(program);
  const write = process.stdout.write;
  process.stdout.write = (() => true) as typeof process.stdout.write;
  try {
    await program.parseAsync(["node", "tinycloud", "node", "start", ...args]);
  } finally {
    process.stdout.write = write;
  }
}

describe("tinycloud node start --node-bin", () => {
  const paths = () => resolveLocalNodePaths();
  beforeEach(() => {
    installs.length = 0;
    const p = paths();
    mkdirSync(p.root, { recursive: true });
    writeLocalNodeState(p.stateFile, {
      version: 1,
      host: "127.0.0.1",
      port: 18096,
      url: "http://127.0.0.1:18096",
      dataDir: p.dataDir,
      configFile: p.configFile,
      envFile: p.envFile,
      serviceManager: "systemd-user",
      binaryPath: executable("old-node"),
      nodeDid: NODE_DID,
      nodeVersion: "1.26.41",
      updatedAt: new Date(0).toISOString(),
    });
  });

  test("records only the release the new executable reports", async () => {
    const swapped = executable("new-node");
    reported = "1.26.42";
    await nodeStart("--node-bin", swapped);
    expect(installs).toEqual([swapped]);
    expect(readLocalNodeState(paths().stateFile)).toMatchObject({ binaryPath: swapped, nodeDid: NODE_DID, nodeVersion: "1.26.42" });
  });

  test("keeps no release on record when the new executable reports none", async () => {
    const swapped = executable("dev-node");
    reported = undefined;
    await nodeStart("--node-bin", swapped);
    const state = readLocalNodeState(paths().stateFile);
    expect(state).toMatchObject({ binaryPath: swapped, nodeDid: NODE_DID });
    expect(state?.nodeVersion).toBeUndefined();
  });
});
