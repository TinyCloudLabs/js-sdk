export { CourierWatchEvent, CourierWatchEventType, WatchCourierEventsOptions, isCourierHomeConfigured, projectCourierNotice, watchCourierEvents } from '@tinycloud/courier';

/** Lazy entry for `tc courier` and unified watch's courier source: Courier is bundled here so other commands never load it. */

declare function runCourier(argv: string[]): Promise<number>;

export { runCourier };
