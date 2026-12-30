/**
 * Process/command entry clock captured once at process startup before async
 * imports or profile I/O so overlapping approval invocations can be
 * distinguished from later serial retries.
 *
 * Stored via a process-wide Symbol on `globalThis` because `tsup` bundles
 * `dist/index.js` and `dist/legacy-entry.js` as separate entry points.
 */
const COMMAND_ENTRY_KEY = Symbol.for("tinycloud.cli.commandEntryMs.v1");
const globalRecord = globalThis as unknown as Record<symbol, number | undefined>;

export function recordCommandEntry(now?: number): number {
  const existing = globalRecord[COMMAND_ENTRY_KEY];
  if (existing !== undefined) return existing;
  const recorded = now ?? Math.round(Date.now() - process.uptime() * 1000);
  globalRecord[COMMAND_ENTRY_KEY] = recorded;
  return recorded;
}

export function currentCommandEntryMs(): number | undefined {
  return globalRecord[COMMAND_ENTRY_KEY];
}
