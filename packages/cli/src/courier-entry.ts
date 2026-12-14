/** Lazy entry for `tc courier` and unified watch's courier source: Courier is bundled here so other commands never load it. */
import {
  isCourierHomeConfigured,
  main,
  projectCourierNotice,
  watchCourierEvents,
  type CourierWatchEvent,
  type CourierWatchEventType,
  type WatchCourierEventsOptions,
} from "@tinycloud/courier";
import { CLI_NAME } from "@tinycloud/operations/cli-name";
import { loadCourierChannelsEntry } from "./lib/courier-channels-loader.js";

/**
 * `tc courier channels ...` is the Courier channels agent. It lives in its own entry (`courier-channels-entry.js`),
 * loaded only when that subcommand runs, so other Courier commands never load or parse it.
 */
export async function runCourier(argv: string[]): Promise<number> {
  if (argv[0] === "channels") {
    return (await loadCourierChannelsEntry(import.meta.url)).runCourierChannels(argv.slice(1));
  }
  return main(argv, { prog: `${CLI_NAME} courier` });
}

export {
  isCourierHomeConfigured,
  projectCourierNotice,
  watchCourierEvents,
  type CourierWatchEvent,
  type CourierWatchEventType,
  type WatchCourierEventsOptions,
};
