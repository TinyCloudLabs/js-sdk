import fs from 'node:fs';
import path from 'node:path';
import { oneLine, type CourierTask, type MessagePart } from './a2a.js';
import { CourierError } from './errors.js';
import { TASK_VALUE_BYTES } from './store.js';

/**
 * Raw cap per `--artifact` file. Task values are capped at TASK_VALUE_BYTES (8 MiB); half of that leaves room for
 * JSON string escaping, task metadata and other artifacts on the same task.
 */
export const MAX_ARTIFACT_BYTES = 4 * 1024 * 1024;

const CHUNK_BYTES = 64 * 1024;
const SHARE_HINT = 'Share it with `tinycloud share` and send the link instead.';

export interface TaskArtifact {
  artifactId: string;
  name: string;
  parts: MessagePart[];
}

const TEXT_MEDIA_TYPES: Record<string, string> = {
  '.md': 'text/markdown', '.markdown': 'text/markdown', '.mdx': 'text/markdown',
  '.txt': 'text/plain', '.log': 'text/plain',
  '.json': 'application/json',
  '.jsonl': 'application/x-ndjson', '.ndjson': 'application/x-ndjson',
  '.csv': 'text/csv',
  '.tsv': 'text/tab-separated-values',
  '.html': 'text/html', '.htm': 'text/html',
  '.css': 'text/css',
  '.xml': 'application/xml',
  '.svg': 'image/svg+xml',
  '.yaml': 'application/yaml', '.yml': 'application/yaml',
  '.toml': 'application/toml',
  '.js': 'text/javascript', '.mjs': 'text/javascript', '.cjs': 'text/javascript',
  '.jsx': 'text/jsx',
  '.ts': 'text/typescript', '.mts': 'text/typescript', '.cts': 'text/typescript',
  '.tsx': 'text/tsx',
  '.sql': 'application/sql',
  '.sh': 'text/x-shellscript',
  '.diff': 'text/x-diff', '.patch': 'text/x-diff',
};

/** Media type for a text artifact, by extension. Unknown extensions are text/plain: only validated UTF-8 is accepted. */
export function inferTextMediaType(filePath: string): string {
  const ext = path.extname(path.basename(filePath)).toLowerCase();
  return Object.hasOwn(TEXT_MEDIA_TYPES, ext) ? TEXT_MEDIA_TYPES[ext] : 'text/plain';
}

function tooLarge(shown: string, maxBytes: number): CourierError {
  return new CourierError('too-large', `Artifact "${shown}" is over the ${maxBytes}-byte inline artifact limit (Courier tasks are capped at 8 MiB). ${SHARE_HINT}`);
}

function binary(shown: string, why: string): CourierError {
  return new CourierError('binary-artifact', `Artifact "${shown}" ${why}. Courier task artifacts are UTF-8 text only; binary files are not supported. ${SHARE_HINT}`);
}

/** The artifact's text: within the size cap, free of NUL bytes and valid UTF-8, or a fail-closed CourierError. */
export function validateTextArtifactBuffer(raw: Uint8Array, name: string, maxBytes = MAX_ARTIFACT_BYTES): string {
  const shown = oneLine(name, 80);
  if (raw.byteLength > maxBytes) throw tooLarge(shown, maxBytes);
  if (raw.includes(0)) throw binary(shown, 'contains NUL bytes');
  try {
    return new TextDecoder('utf-8', { fatal: true }).decode(raw);
  } catch {
    throw binary(shown, 'is binary (not valid UTF-8)');
  }
}

/** Reads at most maxBytes + 1 bytes, so a file that grows (or a pipe) can't be read into memory past the cap. */
function readBounded(fd: number, shown: string, maxBytes: number): Buffer {
  const chunks: Buffer[] = [];
  let total = 0;
  for (;;) {
    const chunk = Buffer.alloc(CHUNK_BYTES);
    const n = fs.readSync(fd, chunk, 0, CHUNK_BYTES, null);
    if (n === 0) return Buffer.concat(chunks, total);
    total += n;
    if (total > maxBytes) throw tooLarge(shown, maxBytes);
    chunks.push(chunk.subarray(0, n));
  }
}

/** One `--artifact` file as a task artifact. Rejects directories, oversized files and anything but UTF-8 text. */
export function readTaskArtifact(filePath: string, opts: { maxBytes?: number } = {}): TaskArtifact {
  if (!filePath) throw new CourierError('usage', '--artifact needs a file path.');
  const maxBytes = opts.maxBytes ?? MAX_ARTIFACT_BYTES;
  const name = path.basename(filePath) || 'artifact';
  const shown = oneLine(name, 80);
  let raw: Buffer;
  const fd = fs.openSync(filePath, 'r');
  try {
    const st = fs.fstatSync(fd);
    if (st.isDirectory()) throw new CourierError('usage', `Artifact "${shown}" is a directory, not a file.`);
    if (st.isFile() && st.size > maxBytes) throw tooLarge(shown, maxBytes);
    raw = readBounded(fd, shown, maxBytes);
  } finally {
    fs.closeSync(fd);
  }
  const text = validateTextArtifactBuffer(raw, name, maxBytes);
  const artifactId = /\w/.test(name) ? name.replace(/\W+/g, '-') : 'artifact';
  return { artifactId, name, parts: [{ text, mediaType: inferTextMediaType(name) }] };
}

/** Fails closed when the serialized task would exceed the task value cap the readers enforce. */
export function assertTaskFitsLimit(task: CourierTask, maxBytes = TASK_VALUE_BYTES): void {
  const bytes = Buffer.byteLength(JSON.stringify(task), 'utf8');
  if (bytes <= maxBytes) return;
  throw new CourierError('too-large', `Task ${oneLine(task.id, 80)} would be ${bytes} bytes, over the 8 MiB Courier task limit. ${SHARE_HINT}`);
}
