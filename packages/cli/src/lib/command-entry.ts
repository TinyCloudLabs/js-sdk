/**
 * Process/command entry clock captured before profile I/O so overlapping
 * approval invocations can be distinguished from later serial retries.
 */
let entryMs: number | undefined;

export function recordCommandEntry(now = Date.now()): number {
  entryMs = now;
  return now;
}

export function currentCommandEntryMs(): number | undefined {
  return entryMs;
}
