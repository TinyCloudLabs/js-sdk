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

/** Run `tc courier ...` using the bundled unified @tinycloud/courier entry. */
export async function runCourier(argv: string[], cliVersion?: string): Promise<number> {
  return main(argv, { prog: `${CLI_NAME} courier`, ...(cliVersion ? { cliVersion } : {}) });
}

export {
  isCourierHomeConfigured,
  projectCourierNotice,
  watchCourierEvents,
  type CourierWatchEvent,
  type CourierWatchEventType,
  type WatchCourierEventsOptions,
};
