export { CourierWatchEvent, CourierWatchEventType, WatchCourierEventsOptions, isCourierHomeConfigured, projectCourierNotice, watchCourierEvents } from '@tinycloud/courier';

/** Lazy entry for `tc courier` and unified watch's courier source: Courier is bundled here so other commands never load it. */

/**
 * `tc courier channels ...` is the Courier channels agent. It lives in its own entry (`courier-channels-entry.js`),
 * loaded only when that subcommand runs, so other Courier commands never load or parse it.
 */
declare function runCourier(argv: string[]): Promise<number>;

export { runCourier };
