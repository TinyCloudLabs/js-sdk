import { describe, expect, test } from "bun:test";
import { Command } from "commander";
import { registerNodeCommand } from "./node.js";

describe("tinycloud node command tree", () => {
  test("preserves existing subcommands and registers lifecycle, service, remote, and tray", () => {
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
        "install",
        "update",
        "start",
        "stop",
        "restart",
        "logs",
        "doctor",
        "key",
        "service",
        "remote",
        "link",
        "tray",
      ]),
    );

    const startCmd = nodeCmd!.commands.find((c) => c.name() === "start")!;
    expect(startCmd.options.map((o) => o.long)).not.toContain("--port");

    const keyCmd = nodeCmd!.commands.find((c) => c.name() === "key")!;
    expect(keyCmd.commands.map((c) => c.name())).toEqual(expect.arrayContaining(["backup", "export"]));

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
      expect.arrayContaining(["--link-name", "--link-service-url", "--link-bind", "--node-bin"]),
    );

    const linkCmd = nodeCmd!.commands.find((c) => c.name() === "link")!;
    expect(linkCmd).toBeDefined();
    expect(linkCmd.commands.map((c) => c.name())).toEqual(
      expect.arrayContaining(["enable", "disable", "status", "renew"]),
    );
    const linkEnableCmd = linkCmd.commands.find((c) => c.name() === "enable")!;
    expect(linkEnableCmd.options.map((o) => o.long)).toEqual(
      expect.arrayContaining(["--service-url", "--bind", "--node-bin"]),
    );

    const trayCmd = nodeCmd!.commands.find((c) => c.name() === "tray")!;
    expect(trayCmd.options.map((o) => o.long)).toEqual(
      expect.arrayContaining(["--once", "--watch", "--interval", "--install-autostart", "--uninstall-autostart"]),
    );
  });
});
