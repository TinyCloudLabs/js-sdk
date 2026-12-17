import { Command } from "commander";
import { CLI_NAME } from "@tinycloud/operations/cli-name";
import { TC_OPTIONS_BEFORE_COURIER } from "../command-summaries.js";

export { TC_OPTIONS_BEFORE_COURIER };

/**
 * List `courier` in help and completion. `tc courier …` runs from `index.ts` with raw argv
 * before Commander. Reaching this action means tc options came before `courier`, and Commander
 * may already have taken Courier flags such as --host. Refuse instead of running Courier.
 */
export function registerCourierCommand(program: Command): void {
  const courier = program
    .command("courier")
    .description(`Agent-to-agent threads and encrypted channels over TinyCloud; run \`${CLI_NAME} courier --help\``)
    .argument("[args...]")
    .allowUnknownOption()
    .helpOption(false);
  courier.action(() => courier.error(TC_OPTIONS_BEFORE_COURIER, { exitCode: 2, code: "tc.courier.options" }));
}
