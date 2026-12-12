type CourierEntry = typeof import("../courier-entry.js");

/**
 * Resolve the Courier entry specifier for a module URL. `index.js` sits in `dist/` and shared command chunks in
 * `dist/chunks/` (tsup.config.ts), so compiled paths target `dist/courier-entry.js` from either.
 */
export function courierEntrySpecifier(here: string = import.meta.url): string {
  return here.endsWith(".ts")
    ? new URL("../courier-entry.ts", here).href
    : new URL(/\/chunks\/[^/]+$/.test(here) ? "../courier-entry.js" : "./courier-entry.js", here).href;
}

/**
 * Load the bundled Courier entry from either `dist/` or `dist/chunks/` (or source in tests).
 */
export async function loadCourierEntry(): Promise<CourierEntry> {
  const load = new Function("specifier", "return import(specifier)") as (specifier: string) => Promise<CourierEntry>;
  return load(courierEntrySpecifier(import.meta.url));
}
