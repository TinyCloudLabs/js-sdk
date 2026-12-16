import { CourierError } from './errors.js';

/** Deepest nesting `canonicalJson` accepts: a top-level object or array is depth 1. Shared with the browser view. */
export const MAX_CANONICAL_DEPTH = 64;

/**
 * Canonical JSON for hashing: object keys sorted recursively in UTF-16 code-unit order,
 * no whitespace, arrays in order, values as `JSON.stringify` writes them.
 * Refuses non-finite numbers and nesting deeper than {@link MAX_CANONICAL_DEPTH}.
 */
export function canonicalJson(value: unknown): string {
  return canonicalize(value, 1);
}

function canonicalize(value: unknown, depth: number): string {
  if (typeof value === 'number') {
    if (!Number.isFinite(value)) throw new CourierError('canonical-invalid', 'Not hashable: a number is not finite (for example 1e999).');
    return JSON.stringify(value);
  }
  if (value === null || typeof value !== 'object') return JSON.stringify(value) ?? 'null';
  if (depth > MAX_CANONICAL_DEPTH) throw new CourierError('canonical-invalid', `Not hashable: nested deeper than ${MAX_CANONICAL_DEPTH} levels.`);
  if (Array.isArray(value)) return `[${value.map((item) => canonicalize(item, depth + 1)).join(',')}]`;
  const source = value as Record<string, unknown>;
  const entries = Object.keys(source).sort().flatMap((key) => (source[key] === undefined ? [] : [`${JSON.stringify(key)}:${canonicalize(source[key], depth + 1)}`]));
  return `{${entries.join(',')}}`;
}

/** Browser-safe lowercase hex SHA-256 of the UTF-8 bytes of {@link canonicalJson}. */
export async function requestHashAsync(request: unknown): Promise<string> {
  const bytes = new TextEncoder().encode(canonicalJson(request));
  const digest = await globalThis.crypto.subtle.digest('SHA-256', bytes);
  return Array.from(new Uint8Array(digest), (b) => b.toString(16).padStart(2, '0')).join('');
}
