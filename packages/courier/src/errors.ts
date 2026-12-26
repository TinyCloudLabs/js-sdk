/** Courier CLI error with a stable machine-readable code. */
export class CourierError extends Error {
  readonly code: string;

  constructor(code: string, message: string, options?: ErrorOptions) {
    super(message, options);
    this.name = 'CourierError';
    this.code = code;
  }
}

/** Exit code of a bounded wait that ended before the owner approved (the same value as `tc`'s PENDING). */
export const EXIT_PENDING = 8;

/**
 * Not a failure: a wait with a deadline ended while the request is still open. `main` prints `{"pending": …}` on
 * stdout and exits with EXIT_PENDING; the saved request resumes on the next run.
 */
export class CourierPending extends Error {
  readonly pending: { step: number; of: number; approvalUrl: string; expiresAt: string };
  /** The link was made in this run (not a resumed request); only the agent-directed Next line on stderr reads it. */
  readonly created: boolean;

  constructor(pending: { step: number; of: number; approvalUrl: string; expiresAt: string }, created = false) {
    super('The approval is still pending.');
    this.name = 'CourierPending';
    this.pending = pending;
    this.created = created;
  }
}

/** Shape of SDK Result objects and thrown errors, normalised for output. */
export function errInfo(e: unknown): { name?: string; code?: unknown; message: string } {
  if (!e) return { message: 'unknown error' };
  if (e instanceof CourierError) return { name: e.name, code: e.code, message: e.message };
  const anyE = e as Record<string, unknown>;
  return {
    name: typeof anyE.name === 'string' ? anyE.name : undefined,
    code: anyE.code ?? anyE.status,
    message: String(anyE.message ?? e).slice(0, 400),
  };
}

export interface ResultLike<T> {
  ok: boolean;
  data?: T;
  error?: { code?: unknown; message?: string; status?: unknown; meta?: { status?: unknown } };
}

const TRANSIENT_CODES = ['NETWORK_ERROR', 'ECONNRESET', 'ETIMEDOUT', 'NODE_NOT_RESPONDING'];

/** Reads one structured field. Message text is never parsed: keys and messages can contain any digits. */
function fieldOf(source: unknown, name: string): unknown {
  return typeof source === 'object' && source !== null ? Reflect.get(source, name) : undefined;
}

function asStatus(value: unknown): number | undefined {
  const n = typeof value === 'string' && /^\d{3}$/.test(value) ? Number(value) : value;
  return typeof n === 'number' && Number.isInteger(n) ? n : undefined;
}

/** HTTP statuses from the `status`, `meta.status` and numeric `code` fields. Each field is checked on its own. */
function httpStatuses(error: unknown): number[] {
  return [fieldOf(error, 'status'), fieldOf(fieldOf(error, 'meta'), 'status'), fieldOf(error, 'code')]
    .map(asStatus)
    .filter((s): s is number => s !== undefined);
}

/** Conditional write rejected by the store (HTTP 412 or KV_PRECONDITION_FAILED). */
export function isPreconditionError(error: unknown): boolean {
  return fieldOf(error, 'code') === 'KV_PRECONDITION_FAILED' || httpStatuses(error).includes(412);
}

/** Key or space missing (HTTP 404 or KV_NOT_FOUND). */
export function isNotFoundError(error: unknown): boolean {
  return fieldOf(error, 'code') === 'KV_NOT_FOUND' || httpStatuses(error).includes(404);
}

/** Node-side or network failure worth a bounded retry on an idempotent read: any 5xx except 501, or a network or node reachability code. */
export function isTransientError(error: unknown): boolean {
  if (httpStatuses(error).some((s) => s >= 500 && s <= 599 && s !== 501)) return true;
  const code = fieldOf(error, 'code');
  const causeCode = fieldOf(fieldOf(error, 'cause'), 'code');
  return TRANSIENT_CODES.some((c) => c === code || c === causeCode);
}

/** Local metadata on a 401/403 from a routed KV request or hook ticket mint. */
export function isInvocationTimeRefusal(error: unknown): boolean {
  return fieldOf(fieldOf(error instanceof CourierError ? error.cause : error, 'meta'), 'invocationTimeRefused') === true;
}

/** A timestamp denial precedes execution, so one re-sign is safe even for a conditional put. */
export async function retryInvocationTime<T>(invoke: () => Promise<T>): Promise<T> {
  try { return await invoke(); }
  catch (error) {
    if (!isInvocationTimeRefusal(error)) throw error;
    return invoke();
  }
}

export function refusedInvocationCid(error: unknown): string | undefined {
  const cid = fieldOf(fieldOf(error instanceof CourierError ? error.cause : error, 'meta'), 'invocationProofCid');
  return typeof cid === 'string' && cid.length > 0 ? cid : undefined;
}

const isByteCount = (value: unknown): value is number => typeof value === 'number' && Number.isSafeInteger(value) && value >= 0;

/** 389777359 → "371.7 MiB", 104857600 → "100 MiB", as the CLI prints them. */
function formatBytes(bytes: number): string {
  if (bytes < 1024) return `${bytes} B`;
  const units = ['KiB', 'MiB', 'GiB', 'TiB'];
  let value = bytes / 1024;
  let unit = 0;
  for (; value >= 1024 && unit < units.length - 1; unit++) value /= 1024;
  return `${value.toFixed(1).replace(/\.0$/, '')} ${units[unit]}`;
}

/**
 * A write refused for full storage, with the account's usage, limit and storage page added to its message in the CLI's words
 * (`describeStorageRejection`). Any other error, and one without the account's numbers, is returned as it is.
 */
export function withStorageTotals<E extends ResultLike<unknown>['error']>(error: E): E {
  const code = fieldOf(error, 'code');
  if (code !== 'STORAGE_QUOTA_EXCEEDED' && code !== 'STORAGE_LIMIT_REACHED') return error;
  const account = fieldOf(fieldOf(error, 'meta'), 'account');
  const [used, limit, plan] = [fieldOf(account, 'usedBytes'), fieldOf(account, 'limitBytes'), fieldOf(account, 'plan')];
  if (!isByteCount(used) || !isByteCount(limit) || limit === 0) return error;
  const planned = typeof plan === 'string' && /^[A-Za-z0-9][A-Za-z0-9 _.-]{0,31}$/.test(plan) ? ` (${plan} plan)` : '';
  return { ...error, message: `${error?.message}\n${formatBytes(used)} used of ${formatBytes(limit)}${planned}.\nFree up space or upgrade: https://account.tinycloud.xyz/storage` };
}

/** Unwrap an SDK Result, throwing a CourierError on failure. */
export function unwrap<T>(r: ResultLike<T> | T, what: string): T {
  if (r && typeof r === 'object' && 'ok' in (r as ResultLike<T>)) {
    const res = r as ResultLike<T>;
    if (!res.ok) {
      const code = String(res.error?.code ?? res.error?.status ?? res.error?.meta?.status ?? 'sdk-error');
      throw new CourierError(code, `${what}: ${res.error?.message ?? 'failed'}`, { cause: res.error });
    }
    return res.data as T;
  }
  return r as T;
}

/** Authorization refusals are terminal; never infer them from an untrusted message string. */
export function isAuthorizationRefusal(error: unknown): boolean {
  return httpStatuses(error).some(status => status === 401 || status === 403)
    || ['AUTH_UNAUTHORIZED', 'AUTH_FORBIDDEN', 'PERMISSION_DENIED', 'AUTH_DELEGATION_REVOKED', 'AUTH_DELEGATION_ANCESTOR_REVOKED'].includes(String(fieldOf(error, 'code')));
}
