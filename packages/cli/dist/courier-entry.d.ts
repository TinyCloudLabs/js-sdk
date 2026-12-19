export { CourierWatchEvent, CourierWatchEventType, WatchCourierEventsOptions, isCourierHomeConfigured, projectCourierNotice, watchCourierEvents } from '@tinycloud/courier';

/** Lazy entry for `tc courier` and unified watch's courier source: Courier is bundled here so other commands never load it. */

/** Run `tc courier ...` using the bundled unified @tinycloud/courier entry. */
declare function runCourier(argv: string[], cliVersion?: string): Promise<number>;

export { runCourier };
