type CourierEntry = typeof import("../courier-entry.js");

/**
 * Load the bundled Courier entry. `index.js` sits in `dist/` and the shared command chunks in `dist/chunks/`
 * (tsup.config.ts), so the specifier names `dist/courier-entry.js` from either.
 */
export async function loadCourierEntry(): Promise<CourierEntry> {
  const load = new Function("specifier", "return import(specifier)") as (specifier: string) => Promise<CourierEntry>;
  const here = import.meta.url;
  const specifier = here.endsWith(".ts")
    ? new URL("../courier-entry.ts", here).href
    : new URL(/\/chunks\/[^/]+$/.test(here) ? "../courier-entry.js" : "./courier-entry.js", here).href;
  return load(specifier);
}
