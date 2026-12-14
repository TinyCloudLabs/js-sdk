type CourierChannelsEntry = typeof import("../courier-channels-entry.js");

/**
 * Resolve the Courier channels entry specifier for a module URL. It is a sibling of `courier-entry` in `dist/`
 * (tsup.config.ts), or `src/` when running from source.
 */
export function courierChannelsEntrySpecifier(here: string): string {
  return new URL(here.endsWith(".ts") ? "./courier-channels-entry.ts" : "./courier-channels-entry.js", here).href;
}

/**
 * Load the channels entry at run time. The specifier is opaque to the bundler, so `courier-entry.js` never
 * inlines the channels agent and its MLS dependencies.
 */
export async function loadCourierChannelsEntry(here: string): Promise<CourierChannelsEntry> {
  const load = new Function("specifier", "return import(specifier)") as (
    specifier: string,
  ) => Promise<CourierChannelsEntry>;
  return load(courierChannelsEntrySpecifier(here));
}
