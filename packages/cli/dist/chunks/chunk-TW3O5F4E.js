import {
  parseRenewFlag
} from "./chunk-H5G6VHO6.js";
import {
  CLIError
} from "./chunk-NYQY24DF.js";
import {
  ExitCode
} from "./chunk-3RSXBCGK.js";

// src/auth/renew-options.ts
var renewFlagState = /* @__PURE__ */ new WeakMap();
function addRenewOptions(command, descriptions) {
  const state = { renew: false, noRenew: false };
  renewFlagState.set(command, state);
  command.option("--renew [duration]", descriptions.renew);
  command.on("option:renew", () => {
    state.renew = true;
  });
  if (descriptions.noRenew !== void 0) {
    command.option("--no-renew", descriptions.noRenew);
    command.on("option:no-renew", () => {
      state.noRenew = true;
    });
  }
  return command;
}
function readRenewOption(options, cmd) {
  const state = cmd ? renewFlagState.get(cmd) : void 0;
  try {
    if (state !== void 0) {
      if (state.renew && state.noRenew) {
        throw new CLIError(
          "INVALID_ARGUMENT",
          "--renew and --no-renew cannot be used together.",
          ExitCode.USAGE_ERROR
        );
      }
      if (state.noRenew) return false;
      if (state.renew) return options.renew === true ? true : parseRenewFlag(options.renew);
      return void 0;
    }
    return parseRenewFlag(options.renew);
  } finally {
    if (state !== void 0) {
      state.renew = false;
      state.noRenew = false;
    }
  }
}

export {
  addRenewOptions,
  readRenewOption
};
//# sourceMappingURL=chunk-TW3O5F4E.js.map