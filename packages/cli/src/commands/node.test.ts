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
        "start",
        "stop",
        "restart",
        "logs",
        "service",
        "remote",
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

    const trayCmd = nodeCmd!.commands.find((c) => c.name() === "tray")!;
    expect(trayCmd.options.map((o) => o.long)).toEqual(
      expect.arrayContaining(["--once", "--watch", "--interval", "--install-autostart", "--uninstall-autostart"]),
    );
  });
});
