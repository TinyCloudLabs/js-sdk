import { createHash } from 'node:crypto';
import { MAX_CANONICAL_DEPTH, canonicalJson, requestHashAsync } from './canonical-json.js';

export { MAX_CANONICAL_DEPTH, canonicalJson, requestHashAsync };

/** Lowercase hex SHA-256 of the UTF-8 bytes of {@link canonicalJson}. Throws like it. */
export function requestHash(request: unknown): string {
  return createHash('sha256').update(canonicalJson(request), 'utf8').digest('hex');
}
