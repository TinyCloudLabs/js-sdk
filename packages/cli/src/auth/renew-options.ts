import type { Command } from "commander";
import { ExitCode } from "../config/constants.js";
import { CLIError } from "../output/errors.js";
import { parseRenewFlag, type RenewChoice } from "./renewal-lease.js";

interface RenewFlagState {
  renew: boolean;
  noRenew: boolean;
}

const renewFlagState = new WeakMap<Command, RenewFlagState>();

/**
 * Register `--renew [duration]` (and optionally `--no-renew`) on a command while tracking
 * both flags explicitly so `--renew` combined with `--no-renew` is refused instead of
 * letting the last flag silently win.
 */
export function addRenewOptions(
  command: Command,
  descriptions: { renew: string; noRenew?: string },
): Command {
  const state: RenewFlagState = { renew: false, noRenew: false };
  renewFlagState.set(command, state);
  command.option("--renew [duration]", descriptions.renew);
  command.on("option:renew", () => {
    state.renew = true;
  });
  if (descriptions.noRenew !== undefined) {
    command.option("--no-renew", descriptions.noRenew);
    command.on("option:no-renew", () => {
      state.noRenew = true;
    });
  }
  return command;
}

/**
 * Read the parsed renewal choice for `cmd` and reset its tracked flag state.
 * Throws `INVALID_ARGUMENT` (exit 2) if both `--renew` and `--no-renew` were passed.
 */
export function readRenewOption(options: Record<string, unknown>, cmd?: Command): RenewChoice {
  const state = cmd ? renewFlagState.get(cmd) : undefined;
  try {
    if (state !== undefined) {
      if (state.renew && state.noRenew) {
        throw new CLIError(
          "INVALID_ARGUMENT",
          "--renew and --no-renew cannot be used together.",
          ExitCode.USAGE_ERROR,
        );
      }
      if (state.noRenew) return false;
      if (state.renew) return options.renew === true ? true : parseRenewFlag(options.renew);
      return undefined;
    }
    return parseRenewFlag(options.renew);
  } finally {
    if (state !== undefined) {
      state.renew = false;
      state.noRenew = false;
    }
  }
}
