/**
 * Lazy entry for `tc courier channels`: the channels agent (MLS, ts-mls, HPKE) is bundled here, apart from
 * `courier-entry.js`, so `tc` and every other `tc courier` command neither load nor parse it.
 */
import { run } from "@tinycloud/courier-channels/agent";
import { CLI_NAME } from "@tinycloud/operations/cli-name";

export function runCourierChannels(argv: string[]): Promise<number> {
  return run(argv, { prog: `${CLI_NAME} courier channels` });
}
