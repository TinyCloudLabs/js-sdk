import { describe, expect, test } from "bun:test";
import { Command } from "commander";
import { registerOnboardCommand } from "./onboard.js";

describe("onboard --help", () => {
  const program = new Command();
  registerOnboardCommand(program);
  const help = program.commands.find((command) => command.name() === "onboard")!.helpInformation().replace(/\s+/g, " ");

  test("says apps,feed keeps the account listing that apps needs", () => {
    expect(help).toContain("apps,feed (keeps the account listing that apps needs)");
  });

  test("says the default lifetime and the 30-day cap, and that every lifetime renews for up to 90 days", () => {
    expect(help).toContain("at most 30d. Default 7d; every lifetime renews for up to 90 days unless the owner approves without renewal");
    expect(help).toContain("a 7-day starting grant that renews for up to 90 days");
  });

  test("names courier as a selection that adds no permissions and points at courier init --request", () => {
    expect(help).toContain("Add courier (courier, apps,courier or feed,courier) to be shown the next step, courier init --request; it adds no permissions here");
  });
});
