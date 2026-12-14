import { afterEach, describe, expect, spyOn, test } from "bun:test";
import { chmodSync, mkdtempSync, rmSync, writeFileSync } from "node:fs";
import { createServer } from "node:http";
import { tmpdir } from "node:os";
import { dirname, join } from "node:path";
import { Command } from "commander";
import { CONFIG_DIR } from "../config/constants.js";
import { ensureLocalNodeDirs, resolveLocalNodePaths, writeLocalNodeState } from "../lib/local-node.js";
import { setJsonOutputRequested } from "../output/formatter.js";
import { registerNodeCommand } from "./node.js";

const cleanupDirs: string[] = [];

afterEach(() => {
  while (cleanupDirs.length > 0) {
    rmSync(cleanupDirs.pop()!, { recursive: true, force: true });
  }
});

describe("tinycloud node command tree", () => {
  test("preserves existing subcommands and registers lifecycle, service, remote, link auth/revoke, and tray", () => {
    const program = new Command();
    registerNodeCommand(program);
    const nodeCmd = program.commands.find((c) => c.name() === "node");
    expect(nodeCmd).toBeDefined();

    const subNames = nodeCmd!.commands.map((c) => c.name());
    expect(subNames).toEqual(
      expect.arrayContaining([
        "health",
        "version",
        "status",
        "start",
        "stop",
        "restart",
        "logs",
        "service",
        "remote",
        "link",
        "tray",
      ]),
    );

    const serviceCmd = nodeCmd!.commands.find((c) => c.name() === "service")!;
    expect(serviceCmd.commands.map((c) => c.name())).toEqual(
      expect.arrayContaining(["install", "uninstall", "status", "start", "stop", "restart"]),
    );

    const remoteCmd = nodeCmd!.commands.find((c) => c.name() === "remote")!;
    expect(remoteCmd.aliases()).toContain("expose");
    expect(remoteCmd.commands.map((c) => c.name())).toEqual(
      expect.arrayContaining(["enable", "disable", "status"]),
    );
    const remoteEnableCmd = remoteCmd.commands.find((c) => c.name() === "enable")!;
    expect(remoteEnableCmd.options.map((o) => o.long)).toEqual(
      expect.arrayContaining([
        "--link-name",
        "--link-service-url",
        "--link-bind",
        "--link-days",
        "--no-open",
        "--node-bin",
      ]),
    );

    const remoteLinkDaysOpt = remoteEnableCmd.options.find((o) => o.long === "--link-days");
    expect(remoteLinkDaysOpt?.description).toContain("1-3650");
    expect(remoteLinkDaysOpt?.description).toContain("default: 365");

    const linkCmd = nodeCmd!.commands.find((c) => c.name() === "link")!;
    expect(linkCmd).toBeDefined();
    expect(linkCmd.commands.map((c) => c.name())).toEqual(
      expect.arrayContaining(["auth", "revoke", "enable", "disable", "status", "renew"]),
    );
    const linkAuthCmd = linkCmd.commands.find((c) => c.name() === "auth")!;
    expect(linkAuthCmd.options.map((o) => o.long)).toEqual(
      expect.arrayContaining([
        "--name",
        "--days",
        "--renew",
        "--service-url",
        "--open",
        "--no-open",
        "--timeout",
        "--node-bin",
      ]),
    );
    const linkAuthDaysOpt = linkAuthCmd.options.find((o) => o.long === "--days");
    expect(linkAuthDaysOpt?.description).toContain("1-3650");
    expect(linkAuthDaysOpt?.description).toContain("default: 365");
    const linkRevokeCmd = linkCmd.commands.find((c) => c.name() === "revoke")!;
    expect(linkRevokeCmd.options.map((o) => o.long)).toEqual(
      expect.arrayContaining(["--service-url", "--node-bin"]),
    );
    const linkEnableCmd = linkCmd.commands.find((c) => c.name() === "enable")!;
    expect(linkEnableCmd.options.map((o) => o.long)).toEqual(
      expect.arrayContaining(["--service-url", "--bind", "--link-days", "--no-open", "--node-bin"]),
    );
    const linkEnableDaysOpt = linkEnableCmd.options.find((o) => o.long === "--link-days");
    expect(linkEnableDaysOpt?.description).toContain("1-3650");
    expect(linkEnableDaysOpt?.description).toContain("default: 365");

    const trayCmd = nodeCmd!.commands.find((c) => c.name() === "tray")!;
    expect(trayCmd.options.map((o) => o.long)).toEqual(
      expect.arrayContaining(["--once", "--watch", "--interval", "--install-autostart", "--uninstall-autostart"]),
    );
  });

  test("node status reports delegation fields and renewalCommand when link approval is expiring-soon or expired", async () => {
    const testHome = dirname(CONFIG_DIR);
    const paths = resolveLocalNodePaths({ homeDir: testHome });
    ensureLocalNodeDirs(paths);
    cleanupDirs.push(paths.root);

    const binDir = mkdtempSync(join(tmpdir(), "tc-node-cmd-bin-"));
    cleanupDirs.push(binDir);
    const mockNodeBin = join(binDir, "tinycloud-node");
    const expiringIso = new Date(Date.now() + 5 * 86_400_000).toISOString();

    writeFileSync(
      mockNodeBin,
      `#!/bin/sh
if [ "$1" = "node" ] && [ "$2" = "link" ] && [ "$3" = "status" ]; then
  echo '{"enabled":true,"linkName":"my-node","localUrl":"https://my-node.local.tinycloud.link:8443","delegationCid":"bafyStatusCid","ownerDid":"did:pkh:eip155:1:0xabc","delegationExpiresAt":"${expiringIso}","delegationStatus":"expiring-soon","nodeCode":"ABCD-1234-EFGH","linkListener":"running"}'
  exit 0
fi
if [ "$1" = "node" ] && [ "$2" = "tunnel" ] && [ "$3" = "status" ]; then
  echo '{"tunnelEnabled":true,"connected":true,"remoteUrl":"https://my-node.tinycloud.link"}'
  exit 0
fi
echo "unexpected args: $@" >&2
exit 1
`,
    );
    chmodSync(mockNodeBin, 0o755);
    writeFileSync(paths.configFile, "");
    writeFileSync(
      paths.envFile,
      "TINYCLOUD_KEYS__TYPE=Static\nTINYCLOUD_KEYS__SECRET=0x9999999999999999999999999999999999999999999999999999999999999999\n",
      { mode: 0o600 },
    );

    const server = createServer((req, res) => {
      if (req.url === "/healthz") {
        res.writeHead(200);
        res.end("ok");
        return;
      }
      if (req.url === "/info") {
        res.writeHead(200, { "content-type": "application/json" });
        res.end(JSON.stringify({ nodeId: "did:key:z6MkCmdStatus", version: "1.26.32" }));
        return;
      }
      res.writeHead(404);
      res.end();
    });
    await new Promise<void>((resolve) => server.listen(0, "127.0.0.1", resolve));
    const addr = server.address() as { port: number };
    const hostUrl = `http://127.0.0.1:${addr.port}`;

    writeLocalNodeState(paths.stateFile, {
      version: 1,
      binaryPath: mockNodeBin,
      host: "127.0.0.1",
      port: addr.port,
      url: hostUrl,
      dataDir: paths.dataDir,
      configFile: paths.configFile,
      envFile: paths.envFile,
      serviceManager: "detached-pid",
      remote: {
        provider: "tinycloud-link",
        mode: "tinycloud-link",
        url: "https://my-node.tinycloud.link",
        target: hostUrl,
        enabledAt: new Date().toISOString(),
      },
      updatedAt: new Date().toISOString(),
    });

    const stdoutChunks: string[] = [];
    const stdoutSpy = spyOn(process.stdout, "write").mockImplementation(((chunk: string | Uint8Array) => {
      stdoutChunks.push(typeof chunk === "string" ? chunk : Buffer.from(chunk).toString("utf8"));
      return true;
    }) as typeof process.stdout.write);

    try {
      const program = new Command();
      program.option("-H, --host <url>").option("--json");
      registerNodeCommand(program);
      await program.parseAsync(["node", "tinycloud", "--host", hostUrl, "--json", "node", "status"]);

      const parsed = JSON.parse(stdoutChunks.join("")) as {
        localNode: {
          link: {
            delegationStatus: string;
            delegationExpiresAt: string;
            delegationDaysRemaining: number;
            nodeCode: string;
            renewalCommand?: string;
          };
        };
      };
      expect(parsed.localNode.link.delegationStatus).toBe("expiring-soon");
      expect(parsed.localNode.link.delegationExpiresAt).toBe(expiringIso);
      expect(parsed.localNode.link.delegationDaysRemaining).toBe(5);
      expect(parsed.localNode.link.nodeCode).toBe("ABCD-1234-EFGH");
      expect(parsed.localNode.link.renewalCommand).toBe("tinycloud node link auth --renew");
    } finally {
      stdoutSpy.mockRestore();
      await new Promise<void>((resolve) => server.close(() => resolve()));
    }
  });

  test("node link auth and node link revoke execute end-to-end with --no-open and --json", async () => {
    const testHome = dirname(CONFIG_DIR);
    const paths = resolveLocalNodePaths({ homeDir: testHome });
    ensureLocalNodeDirs(paths);
    cleanupDirs.push(paths.root);

    const binDir = mkdtempSync(join(tmpdir(), "tc-link-cmd-bin-"));
    cleanupDirs.push(binDir);
    const mockNodeBin = join(binDir, "tinycloud-node");
    const expiryIso = new Date(Date.now() + 365 * 86_400_000).toISOString();
    const issuedIso = new Date().toISOString();

    writeFileSync(
      mockNodeBin,
      `#!/bin/sh
if [ "$1" = "node" ] && [ "$2" = "link" ] && [ "$3" = "start-url" ]; then
  echo '{"startUrl":"https://openkey.so/link/approve?s=cli1","nodeDid":"did:key:z6MkfCliNode","nodeCode":"CLI1-2222-3333","serviceUrl":"https://api.tinycloud.link","name":"cli-node","days":365,"renew":false,"expiresInSecs":900,"alreadyApproved":false,"delegationStatus":"missing"}'
  exit 0
fi
if [ "$1" = "node" ] && [ "$2" = "link" ] && [ "$3" = "wait-auth" ]; then
  echo '{"authorized":true,"serviceUrl":"https://api.tinycloud.link","nodeDid":"did:key:z6MkfCliNode","nodeCode":"CLI1-2222-3333","delegationCid":"bafyCliAuthCid","ownerDid":"did:pkh:eip155:1:0xdef","issuedAt":"${issuedIso}","delegationExpiresAt":"${expiryIso}","tosVersion":"2026-01-01","delegationStatus":"active"}'
  exit 0
fi
if [ "$1" = "node" ] && [ "$2" = "link" ] && [ "$3" = "revoke" ]; then
  echo '{"revoked":true,"enabled":false,"serviceUrl":"https://api.tinycloud.link","nodeDid":"did:key:z6MkfCliNode","nodeCode":"CLI1-2222-3333","delegationCid":"bafyCliAuthCid","delegationStatus":"missing"}'
  exit 0
fi
echo "unexpected args: $@" >&2
exit 1
`,
    );
    chmodSync(mockNodeBin, 0o755);
    writeFileSync(paths.configFile, "");
    writeFileSync(
      paths.envFile,
      "TINYCLOUD_KEYS__TYPE=Static\nTINYCLOUD_KEYS__SECRET=0xaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaa\n",
      { mode: 0o600 },
    );

    const stdoutChunks: string[] = [];
    const stdoutSpy = spyOn(process.stdout, "write").mockImplementation(((chunk: string | Uint8Array) => {
      stdoutChunks.push(typeof chunk === "string" ? chunk : Buffer.from(chunk).toString("utf8"));
      return true;
    }) as typeof process.stdout.write);
    const stderrSpy = spyOn(process.stderr, "write").mockImplementation((() => true) as typeof process.stderr.write);

    try {
      const program = new Command();
      program.option("--json");
      program.hook("preAction", (hooked) => {
        setJsonOutputRequested(hooked.optsWithGlobals().json === true);
      });
      registerNodeCommand(program);

      await program.parseAsync([
        "node",
        "tinycloud",
        "--json",
        "node",
        "link",
        "auth",
        "--name",
        "cli-node",
        "--days",
        "365",
        "--no-open",
        "--node-bin",
        mockNodeBin,
      ]);
      const authPayload = JSON.parse(stdoutChunks.join("")) as {
        authorized: boolean;
        linkName: string | null;
        delegationCid: string;
        delegationDaysRemaining: number;
      };
      expect(authPayload.authorized).toBe(true);
      expect(authPayload.linkName).toBe("cli-node");
      expect(authPayload.delegationCid).toBe("bafyCliAuthCid");
      expect(authPayload.delegationDaysRemaining).toBe(365);

      stdoutChunks.length = 0;
      await program.parseAsync([
        "node",
        "tinycloud",
        "--json",
        "node",
        "link",
        "revoke",
        "--node-bin",
        mockNodeBin,
      ]);
      const revokePayload = JSON.parse(stdoutChunks.join("")) as {
        revoked: boolean;
        enabled: boolean;
        delegationStatus: string;
        delegationCid: string | null;
        nodeDid: string | null;
      };
      expect(revokePayload.delegationCid).toBe("bafyCliAuthCid");
      expect(revokePayload.nodeDid).toBe("did:key:z6MkfCliNode");
      expect(revokePayload.revoked).toBe(true);
      expect(revokePayload.enabled).toBe(false);
      expect(revokePayload.delegationStatus).toBe("missing");
    } finally {
      setJsonOutputRequested(false);
      stdoutSpy.mockRestore();
      stderrSpy.mockRestore();
    }
  });
});
