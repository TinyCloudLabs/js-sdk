import {
  TC_OPTIONS_BEFORE_COURIER
} from "./chunk-BAEV5CFU.js";
import "./chunk-W7NC74ZX.js";

// src/commands/courier.ts
import { CLI_NAME } from "@tinycloud/operations/cli-name";
function registerCourierCommand(program) {
  const courier = program.command("courier").description(`Agent-to-agent threads and encrypted channels over TinyCloud; run \`${CLI_NAME} courier --help\``).argument("[args...]").allowUnknownOption().helpOption(false);
  courier.action(() => courier.error(TC_OPTIONS_BEFORE_COURIER, { exitCode: 2, code: "tc.courier.options" }));
}
export {
  TC_OPTIONS_BEFORE_COURIER,
  registerCourierCommand
};
//# sourceMappingURL=courier-R7PZPSEW.js.map