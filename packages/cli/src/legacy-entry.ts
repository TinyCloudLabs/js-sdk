import type { Command } from "commander";
import { registerTinyCloudCommands as registerAllTinyCloudCommands } from "./command-registry.js";
import { configureShareServices } from "./share-entry.js";

/** Lazy entry for the full command graph (used for root help, unknown commands, and `help`). */
export function registerTinyCloudCommands(program: Command): void {
  configureShareServices();
  registerAllTinyCloudCommands(program);
}
