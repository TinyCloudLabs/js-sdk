import type { FetchFunction, ServiceHeaders } from "@tinycloud/sdk-services";

function authorization(headers: ServiceHeaders | undefined): string | undefined {
  return (Array.isArray(headers) ? headers : Object.entries(headers ?? {}))
    .find(([name]) => name.toLowerCase() === "authorization")?.[1];
}

export function delegationTiming(token: string): { issuedAt?: number; notBefore?: number } | undefined {
  const payload = token.split(".")[1];
  if (!payload) return;
  try {
    const { iat, nbf } = JSON.parse(new TextDecoder().decode(Uint8Array.from(atob(payload.replace(/-/g, "+").replace(/_/g, "/")), char => char.charCodeAt(0))));
    return { issuedAt: Number.isFinite(iat) ? iat : undefined, notBefore: Number.isFinite(nbf) ? nbf : undefined };
  } catch { return undefined; }
}

function confirmsRevocation(body: unknown, cid: string): boolean {
  if (!body || typeof body !== "object" || !("code" in body) || !("error" in body) || typeof body.error !== "string") return false;
  const { code, error } = body;
  if (code === "delegation_revoked") return error === `delegation-revoked: ${cid}`;
  return (code === "parent_revoked" || code === "ancestor_revoked") &&
    error.startsWith("delegation-ancestor-revoked: ancestor=") && error.endsWith(` invoked=${cid}`);
}

/** A graph owns these short-lived builders; each retry mints the same operation with a different installed proof. */
export class DelegationFallback {
  private readonly pending = new Map<string, { cid: string; remint(): ServiceHeaders | undefined }>();

  constructor(private readonly forget: (cid: string) => void) {}

  track(headers: ServiceHeaders, cid: string, remint: () => ServiceHeaders | undefined): ServiceHeaders {
    const key = authorization(headers);
    if (key !== undefined) {
      // A caller can mint without sending. Keep unsent builders bounded.
      if (this.pending.size >= 128) this.pending.delete(this.pending.keys().next().value!);
      this.pending.set(key, { cid, remint });
    }
    return headers;
  }

  wrap(fetch: FetchFunction): FetchFunction {
    return async (url, init) => {
      const key = authorization(init?.headers);
      const tracked = key === undefined ? undefined : this.pending.get(key);
      if (!tracked) return fetch(url, init);
      this.pending.delete(key!);
      const response = await fetch(url, init);
      if (response.status !== 401 || !response.clone || init?.signal?.aborted || init?.method !== "POST" ||
        typeof init.body !== "string" || !/\/(?:invoke|hooks\/tickets)\/?$/.test(new URL(url).pathname) ||
        !confirmsRevocation(await response.clone().json().catch(() => undefined), tracked.cid) || init.signal?.aborted) return response;
      this.forget(tracked.cid);
      let fresh: string | undefined;
      try { fresh = authorization(tracked.remint()); } catch { return response; }
      if (!fresh) return response;
      const headers = (Array.isArray(init.headers) ? init.headers : Object.entries(init.headers ?? {}))
        .map(([name, value]): [string, string] => [name, name.toLowerCase() === "authorization" ? fresh : value]);
      if (response.body instanceof ReadableStream) void response.body.cancel().catch(() => {});
      return fetch(url, { ...init, headers });
    };
  }
}
