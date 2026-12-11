import {
  ErrorCodes,
  err,
  ok,
  serviceError,
  type FetchFunction,
  type Result,
  type ServiceError,
} from "../types";

export interface HostedSpaceListPage {
  /** False when the node does not serve `/space/list` (HTTP 404). */
  readonly supported: boolean;
  readonly hostId?: string;
  readonly ownerDid: string;
  readonly spaces: readonly string[];
  readonly nextCursor: string | null;
  readonly lastPage: boolean;
}

export interface HostedSpaceListOptions {
  /** Base origin URL of the TinyCloud storage node. */
  readonly host: string;
  /** Canonical owner DID (`did:pkh:...`). */
  readonly ownerDid: string;
  /** Produce the owner-signed UCAN bearer token (without `Bearer ` prefix unless included). */
  readonly authorize: (params: {
    readonly idempotencyKey: string;
    readonly ownerDid: string;
    readonly hostId?: string;
    readonly cursor?: string;
  }) => Promise<string> | string;
  /** Optional host binding identifier when already known from `/info`. */
  readonly hostId?: string;
  /** Optional pagination cursor from a prior page. */
  readonly cursor?: string;
  /** Optional fetch implementation (defaults to `globalThis.fetch`). */
  readonly fetch?: FetchFunction;
  /** Optional abort signal. */
  readonly signal?: AbortSignal;
}

const MAX_PAGES = 100;

function trimTrailingSlashes(url: string): string {
  return url.replace(/\/+$/, "");
}

function defaultIdempotencyKey(): string {
  if (typeof globalThis.crypto?.randomUUID === "function") {
    return globalThis.crypto.randomUUID();
  }
  return "00000000-0000-4000-8000-000000000001";
}

function asAuthHeader(token: string): string {
  return /^bearer\s+/i.test(token) ? token : `Bearer ${token}`;
}

function isLifecycleNotFoundEnvelope(body: unknown): body is { error: { code: string }; hostId?: string } {
  if (typeof body !== "object" || body === null) return false;
  const record = body as Record<string, unknown>;
  const nested = record.error;
  return (
    typeof nested === "object" &&
    nested !== null &&
    (nested as Record<string, unknown>).code === "not_found"
  );
}

/**
 * Call `POST /space/list` to fetch one page of hosted spaces owned by `ownerDid`.
 * Gracefully handles HTTP 404 (either unsupported endpoint or zero spaces) by
 * returning `ok({ supported: ..., spaces: [], ... })`.
 */
export async function listHostedSpacesPage(
  options: HostedSpaceListOptions,
): Promise<Result<HostedSpaceListPage, ServiceError>> {
  const fetchFn = options.fetch ?? globalThis.fetch.bind(globalThis);
  const host = trimTrailingSlashes(options.host);
  const idempotencyKey = defaultIdempotencyKey();

  try {
    const token = await options.authorize({
      idempotencyKey,
      ownerDid: options.ownerDid,
      hostId: options.hostId,
      cursor: options.cursor,
    });
    const response = await fetchFn(`${host}/space/list`, {
      method: "POST",
      headers: {
        "Content-Type": "application/json",
        Authorization: asAuthHeader(token),
        "Idempotency-Key": idempotencyKey,
      },
      body: JSON.stringify({
        version: 1,
        ownerDid: options.ownerDid,
        ...(options.cursor !== undefined ? { cursor: options.cursor } : {}),
      }),
      redirect: "error",
      ...(options.signal ? { signal: options.signal } : {}),
    });

    const text = await response.text();
    let parsed: unknown = null;
    if (text.trim().length > 0) {
      try {
        parsed = JSON.parse(text);
      } catch {
        parsed = null;
      }
    }

    if (response.status === 404) {
      const hasNotFoundEnvelope = isLifecycleNotFoundEnvelope(parsed);
      const hostId =
        parsed && typeof parsed === "object" && "hostId" in parsed && typeof (parsed as Record<string, unknown>).hostId === "string"
          ? ((parsed as Record<string, unknown>).hostId as string)
          : options.hostId;
      return ok({
        supported: hasNotFoundEnvelope,
        ...(hostId !== undefined ? { hostId } : {}),
        ownerDid: options.ownerDid,
        spaces: [],
        nextCursor: null,
        lastPage: true,
      });
    }

    if (!response.ok) {
      if (response.status === 401 || response.status === 403) {
        return err(
          serviceError(
            ErrorCodes.AUTH_UNAUTHORIZED,
            `Failed to list hosted spaces: ${response.status}`,
            "space",
            { meta: { status: response.status, body: text } },
          ),
        );
      }
      return err(
        serviceError(
          ErrorCodes.NETWORK_ERROR,
          `Failed to list hosted spaces: ${response.status}${text ? ` - ${text}` : ""}`,
          "space",
          // `/space/list` is a read, so a 5xx is safe to retry; 4xx is not.
          { meta: { status: response.status, retryable: response.status >= 500 } },
        ),
      );
    }

    if (typeof parsed !== "object" || parsed === null) {
      return err(
        serviceError(
          ErrorCodes.NETWORK_ERROR,
          "Invalid /space/list JSON response",
          "space",
          { meta: { status: response.status } },
        ),
      );
    }
    const obj = parsed as Record<string, unknown>;
    if (
      obj.version !== 1 ||
      typeof obj.ownerDid !== "string" ||
      !Array.isArray(obj.spaces) ||
      !obj.spaces.every((id) => typeof id === "string")
    ) {
      return err(
        serviceError(
          ErrorCodes.NETWORK_ERROR,
          "Unexpected /space/list response payload",
          "space",
          { meta: { status: response.status } },
        ),
      );
    }

    const hostId = typeof obj.hostId === "string" ? obj.hostId : options.hostId;
    const nextCursor = typeof obj.nextCursor === "string" ? obj.nextCursor : null;
    const lastPage = typeof obj.lastPage === "boolean" ? obj.lastPage : nextCursor === null;

    return ok({
      supported: true,
      ...(hostId !== undefined ? { hostId } : {}),
      ownerDid: obj.ownerDid,
      spaces: obj.spaces,
      nextCursor,
      lastPage,
    });
  } catch (error) {
    return err(
      serviceError(
        ErrorCodes.NETWORK_ERROR,
        error instanceof Error ? error.message : String(error),
        "space",
        { cause: error instanceof Error ? error : undefined },
      ),
    );
  }
}

/**
 * Fetch all pages of `POST /space/list` for `ownerDid`.
 */
export async function listAllHostedSpaces(
  options: Omit<HostedSpaceListOptions, "cursor">,
): Promise<Result<{ readonly supported: boolean; readonly hostId?: string; readonly spaces: readonly string[] }, ServiceError>> {
  const seen = new Set<string>();
  const spaces: string[] = [];
  let cursor: string | undefined;
  let hostId = options.hostId;
  let supported = false;

  for (let page = 0; page < MAX_PAGES; page += 1) {
    const result = await listHostedSpacesPage({ ...options, hostId, cursor });
    if (!result.ok) return result;
    supported = result.data.supported;
    if (result.data.hostId) hostId = result.data.hostId;
    for (const id of result.data.spaces) {
      if (!seen.has(id)) {
        seen.add(id);
        spaces.push(id);
      }
    }
    if (result.data.lastPage || !result.data.nextCursor) {
      break;
    }
    cursor = result.data.nextCursor;
  }

  return ok({
    supported,
    ...(hostId !== undefined ? { hostId } : {}),
    spaces,
  });
}
