import type { FetchFunction, FetchResponse, ServiceHeaders, ServiceSession } from "./types";
import { classifyInvocationRefusal, refusedInvocations } from "./invocationRefusal";

export type ResourceAccess = "read" | "write" | "host" | "encryption";
export interface ResourceDestination { readonly url: string; readonly nodeDid?: string }
export interface ResourceNodeInfo { readonly nodeId: string; readonly features?: unknown }
export interface ResourceRoutingConfig {
  /** `endToEnd`: the request carries vault data or names and may only use an end-to-end origin. */
  resolveResource(resource: string, access: ResourceAccess, dataRead?: boolean, endToEnd?: boolean): Promise<readonly ResourceDestination[]>;
  bindAudience(authorization: string, nodeDid: string): Promise<string>;
  /** Defaults to the raw transport's public node identity checks. */
  verifyDestination?(target: ResourceDestination): Promise<void | ResourceNodeInfo>;
  /**
   * A send to `target` failed in a way that is evidence against that node ({@link failureRetiresNodeIdentity}); a
   * verification cache must drop it so the next use verifies again. Never called for caller cancellation.
   */
  retireDestination?(target: ResourceDestination): void;
  /**
   * Drop cached routing decisions for `resources` after a routed read failure.
   * Returns `true` when a cached route was dropped and one fresh retry should run.
   */
  invalidateRoute?(resources: readonly string[], targets: readonly ResourceDestination[]): boolean;
}

/** An identity-checked destination bound to one live resource-routing decision. */
export interface ResourceTransportTarget {
  readonly url: string;
  readonly nodeDid: string;
  readonly fetch: FetchFunction;
  readonly nodeInfo: ResourceNodeInfo;
  bindAudience(authorization: string): Promise<string>;
}
export interface ResourceTransportOptions {
  /** CID-only controls are node-local and must not choose among several destinations. */
  readonly nodeLocal?: boolean;
  /** An existing node-bound authority must match the resolved destination. */
  readonly nodeDid?: string;
  /** A verified imported grant activates its resources independently, not atomically. */
  readonly independentResources?: boolean;
  /** Captured, verified share-session key for its own locally created invocations. */
  readonly invocationSession?: ServiceSession;
  /** Signed data invocations only: a read may reuse a cached registry absence. */
  readonly dataRead?: boolean;
  /** The invocation touches vault data or names; destinations must be end-to-end origins. */
  readonly endToEnd?: boolean;
}
export type ResourceTransport = (
  resources: readonly { resource: string; access: ResourceAccess }[],
  send: (target: ResourceTransportTarget) => Promise<FetchResponse>,
  options?: ResourceTransportOptions,
) => Promise<FetchResponse>;

/** Compare both public node identity surfaces before sending a capability. */
export async function verifyResourceDestination(target: ResourceDestination, fetchFn: FetchFunction): Promise<ResourceNodeInfo | undefined> {
  if (!target.nodeDid) return;
  let info: unknown;
  let keys: unknown;
  try {
    const signal = AbortSignal.timeout(5_000);
    const responses = await Promise.all([
      fetchFn(`${target.url}/info`, { signal, redirect: "error" }),
      fetchFn(`${target.url}/.well-known/tinycloud/node-keys`, { signal, redirect: "error" }),
    ]);
    if (responses.some((response) => response.status >= 500)) throw new NodeNotRespondingError([target.url]);
    if (responses.some((response) => !response.ok)) throw new NodeIdentityMismatchError(target.url, target.nodeDid);
    try {
      [info, keys] = await Promise.all(responses.map((response) => response.json()));
    } catch {
      throw new NodeIdentityMismatchError(target.url, target.nodeDid);
    }
  } catch (error) {
    if (error instanceof NodeIdentityMismatchError || error instanceof NodeNotRespondingError) throw error;
    throw new NodeNotRespondingError([target.url], error);
  }
  const infoDid = typeof info === "object" && info !== null && "nodeId" in info && typeof info.nodeId === "string" ? info.nodeId : undefined;
  const keysDid = typeof keys === "object" && keys !== null && "nodeDid" in keys && typeof keys.nodeDid === "string" ? keys.nodeDid : undefined;
  if (infoDid !== target.nodeDid || keysDid !== target.nodeDid) {
    throw new NodeIdentityMismatchError(target.url, target.nodeDid, infoDid !== target.nodeDid ? infoDid : keysDid);
  }
  return info as ResourceNodeInfo;
}

export class NodeNotRespondingError extends Error {
  readonly code = "NODE_NOT_RESPONDING";
  constructor(readonly hosts: readonly string[], readonly cause?: unknown) {
    super("The place your data is stored isn't responding right now. Please try again.");
    this.name = "NodeNotRespondingError";
  }
}
export class NodeIdentityMismatchError extends Error {
  readonly code = "NODE_IDENTITY_MISMATCH";
  constructor(readonly url: string, readonly expectedDid: string, readonly actualDid?: string) {
    super(`TinyCloud node identity does not match the registry at ${url}`);
    this.name = "NodeIdentityMismatchError";
  }
}
export class ResourceNotRoutedError extends Error {
  readonly code = "RESOURCE_NOT_ROUTED";
  constructor(readonly resource: string) {
    super(`No registered destination can serve ${resource}`);
    this.name = "ResourceNotRoutedError";
  }
}
export class PartialNodeWriteError extends Error {
  readonly code = "PARTIAL_NODE_WRITE";
  constructor(readonly succeeded: readonly string[], readonly failed: readonly { url: string; status?: number; cause?: unknown }[]) {
    super("The write did not complete on every registered writable node.");
    this.name = "PartialNodeWriteError";
  }
}

export type RoutingFailureCode =
  | "NODE_NOT_RESPONDING" | "DECRYPTION_DEPENDENCY_UNAVAILABLE" | "PARTIAL_NODE_WRITE" | "NODE_IDENTITY_MISMATCH" | "RESOURCE_NOT_ROUTED"
  | "registry_unavailable" | "node_not_found" | "node_registry_entry_exists" | "node_unreachable";
export interface RoutingFailure {
  code: RoutingFailureCode;
  message: string;
  cause?: Error;
  meta?: Record<string, unknown>;
}
const ROUTING_FAILURE_CODES: Record<RoutingFailureCode, 1> = {
  NODE_NOT_RESPONDING: 1, PARTIAL_NODE_WRITE: 1, NODE_IDENTITY_MISMATCH: 1, RESOURCE_NOT_ROUTED: 1,
  DECRYPTION_DEPENDENCY_UNAVAILABLE: 1,
  registry_unavailable: 1, node_not_found: 1, node_registry_entry_exists: 1, node_unreachable: 1,
};
/** Preserve routing failures through service-specific Result/error adapters. */
export function routingFailure(error: unknown): RoutingFailure | undefined {
  // Normalize the public error shape without retaining transport constructors
  // in single-host consumers that only import generic service error handling.
  const e = error as { code?: unknown; message?: unknown; meta?: unknown; hosts?: unknown; succeeded?: unknown; failed?: unknown } | null;
  if (typeof e != "object" || !e || typeof e.code != "string" || typeof e.message != "string" ||
    !Object.prototype.hasOwnProperty.call(ROUTING_FAILURE_CODES, e.code)) return;
  const code = e.code as RoutingFailureCode;
  const candidate = e.meta;
  let meta = typeof candidate == "object" && candidate && !Array.isArray(candidate) ? candidate as Record<string, unknown> : undefined;
  if ((code == "NODE_NOT_RESPONDING" || code == "node_unreachable") && Array.isArray(e.hosts)) meta = { ...meta, hosts: e.hosts };
  else if (code == "PARTIAL_NODE_WRITE" && Array.isArray(e.succeeded) && Array.isArray(e.failed)) meta = { ...meta, succeeded: e.succeeded, failed: e.failed };
  return { code, message: e.message, ...(error instanceof Error ? { cause: error } : {}), ...(meta ? { meta } : {}) };
}

/**
 * Whether a routed send's failure is evidence against the node it was sent to. Caller cancellation is never evidence
 * and is handled by the callers before this is asked. The recognised failures are exactly the typed ones: the node did
 * not respond (transport failure or timeout), its identity did not match, or the registry refused to authorize it for
 * the resource (`403 registry_hosting_denied:`, surfaced as `node_registry_entry_exists`). Ordinary 401/403 refusals of
 * the caller's own authority, other 4xx and 5xx responses name no node and are not evidence.
 */
export function failureRetiresNodeIdentity(error: unknown): boolean {
  const code = routingFailure(error)?.code;
  return code === "NODE_NOT_RESPONDING" || code === "NODE_IDENTITY_MISMATCH" || code === "node_registry_entry_exists";
}

/**
 * Whether an HTTP response from a routed node indicates a redirect/misdirect,
 * audience refusal, or registry hosting denial that should evict the cached
 * node identity for that origin.
 */
export async function responseRetiresNodeIdentity(response: FetchResponse): Promise<boolean> {
  if (response.ok) return false;
  if (response.status === 421 || (response.status >= 300 && response.status < 400)) return true;
  if ((response.status === 401 || response.status === 403) && typeof response.clone === "function") {
    try {
      const text = await response.clone().text();
      return /audience/i.test(text) || (response.status === 403 && text.startsWith("registry_hosting_denied:"));
    } catch {
      return false;
    }
  }
  return false;
}

async function isStaleRouteReadResponse(response: FetchResponse): Promise<boolean> {
  if (response.ok) return false;
  if (
    response.status === 401 ||
    response.status === 403 ||
    response.status === 421 ||
    (response.status >= 300 && response.status < 400)
  ) {
    return true;
  }
  if (typeof response.clone === "function") {
    try {
      return /not hosted|space not found|audience/i.test(await response.clone().text());
    } catch {
      return false;
    }
  }
  return false;
}

function isStaleRouteReadError(error: unknown): boolean {
  const code = routingFailure(error)?.code;
  return code === "NODE_IDENTITY_MISMATCH" || code === "NODE_NOT_RESPONDING" ||
    code === "node_registry_entry_exists" || code === "RESOURCE_NOT_ROUTED";
}

function authorizationOf(headers: ServiceHeaders | undefined): string | undefined {
  if (headers === undefined) return undefined;
  return (Array.isArray(headers) ? headers : Object.entries(headers)).find(([name]) => name.toLowerCase() === "authorization")?.[1];
}

/** Extract the signed resource without inferring an account for node-local names. */
export function routingResourceOf(uri: string): string {
  if (uri.startsWith("tinycloud://")) {
    const resource = uri.slice("tinycloud://".length).split("/", 1)[0];
    if (resource) return resource;
  } else if (uri.startsWith("urn:tinycloud:encryption:")) {
    return uri;
  } else if (uri.startsWith("tinycloud:")) {
    return uri.split("/", 1)[0]!;
  }
  throw new ResourceNotRoutedError(uri);
}

/**
 * Vault values and their names: the vault namespaces in any space and the whole
 * `secrets` space (its root listing names every secret). A path whose reach
 * cannot be decided (`.`/`..` or empty segments, percent escapes) counts as
 * naming vault data. A bare space id names vault data only for `secrets`.
 *
 * Reaching vault data from above is a second kind: the `kv` root of any space,
 * and a space root carrying any ability other than the known space and
 * capability ones. Listing or reading through such a resource returns vault
 * entries, but a grant of it names none.
 *
 * Not vault: node requests (node-local names and the encryption network) and
 * every other service of a space.
 */
const VAULT_KV_NAMESPACES: ReadonlySet<string> = new Set(["vault", "keys", "grants"]);
const NON_KV_ABILITY = /^tinycloud\.(?:space|capabilities)\//;

function abilityNamesOf(abilities: unknown): readonly string[] {
  if (Array.isArray(abilities)) return abilities.map((ability) => typeof ability === "string" ? ability : "");
  if (typeof abilities === "object" && abilities !== null) return Object.keys(abilities);
  return [""];
}

function vaultReach(uri: string, abilities: unknown): "names" | "reaches" | undefined {
  if (uri.startsWith("urn:tinycloud:encryption:")) return undefined;
  // The node reads only lowercase `tinycloud:` and `urn:tinycloud:`; the same text in another case is unreadable here, so assume the worst.
  if (/^(?:tinycloud:|urn:tinycloud:)/i.test(uri) && !/^(?:tinycloud:|urn:tinycloud:)/.test(uri)) return "names";
  let resource: string;
  try {
    resource = routingResourceOf(uri);
  } catch {
    return undefined;
  }
  if (!resource.startsWith("tinycloud:")) return undefined;
  if (resource.endsWith(":secrets")) return "names";
  // What follows the space id, without query or fragment: "/kv/vault/x", "/kv", "".
  const rest = uri.slice(uri.indexOf(resource) + resource.length).split(/[?#]/, 1)[0]!;
  if (rest === "" || rest === "/") {
    return abilities !== undefined && abilityNamesOf(abilities).some((ability) => !NON_KV_ABILITY.test(ability)) ? "reaches" : undefined;
  }
  const segments = rest.replace(/^\//, "").split("/");
  // `a//b`, `.`, `..` and escapes may be read differently by the node: assume the worst.
  if (rest.startsWith("//") || rest.includes("%") || segments.some((segment, index) => segment === "." || segment === ".." || (segment === "" && index < segments.length - 1))) return "names";
  if (segments[0] !== "kv") return undefined;
  if (segments.length === 1 || (segments.length === 2 && segments[1] === "")) return "reaches";
  return VAULT_KV_NAMESPACES.has(segments[1]!) ? "names" : undefined;
}

/**
 * Whether a resource names or reaches vault data. Requests and grants that do
 * either may only use origins whose TLS terminates inside the node (TC-2944).
 * `abilities` (the names or the ability map attached to the URI) is read only
 * for a space root, where the ability decides whether the grant reaches `kv`.
 */
export function isVaultResourceUri(uri: string, abilities?: unknown): boolean {
  return vaultReach(uri, abilities) !== undefined;
}

/**
 * Whether a resource names vault data. A session's own grant is classified by
 * this: it is audienced to the session key, carries no vault data, and a broad
 * `kv` root grant names no entry.
 */
export function namesVaultResourceUri(uri: string): boolean {
  return vaultReach(uri, undefined) === "names";
}

function invocationResources(authorization: string): { resources: Array<{ resource: string; access: ResourceAccess }>; endToEnd: boolean } {
  const encoded = authorization.split(".")[1];
  if (!encoded) throw new ResourceNotRoutedError("invalid invocation");
  const payload: unknown = JSON.parse(atob(encoded.replace(/-/g, "+").replace(/_/g, "/")));
  if (typeof payload !== "object" || payload === null || !("att" in payload) || typeof payload.att !== "object" || payload.att === null || Array.isArray(payload.att)) {
    throw new ResourceNotRoutedError("invalid invocation attenuation");
  }
  const resources: Array<{ resource: string; access: ResourceAccess }> = [];
  let endToEnd = false;
  for (const [uri, abilities] of Object.entries(payload.att)) {
    if (typeof abilities !== "object" || abilities === null || Array.isArray(abilities)) throw new ResourceNotRoutedError(uri);
    for (const action of Object.keys(abilities)) {
      const resource = routingResourceOf(uri);
      endToEnd ||= isVaultResourceUri(uri, abilities);
      // Only named, known read abilities are reads. Unknown abilities must not broaden a read-only membership.
      const read = /^(tinycloud\.(kv\/(get|list|metadata|head|sync)|sql\/(read|export)|duckdb\/(read|describe|export)|capabilities\/read|space\/(list|info)|hooks\/list))$/.test(action);
      const access: ResourceAccess = resource.startsWith("urn:tinycloud:encryption:") ? "encryption" : action === "tinycloud.space/host" ? "host" : read ? "read" : "write";
      if (!resources.some((entry) => entry.resource === resource && entry.access === access)) resources.push({ resource, access });
    }
  }
  if (resources.length === 0) throw new ResourceNotRoutedError("empty invocation");
  return { resources, endToEnd };
}

/** Share target selection and read/write outcomes with resource-specific adapters. */
export async function routeResourceRequest(
  resources: readonly { resource: string; access: ResourceAccess }[],
  routing: Pick<ResourceRoutingConfig, "resolveResource" | "invalidateRoute">,
  send: (target: ResourceDestination) => Promise<FetchResponse>,
  options?: ResourceTransportOptions,
): Promise<FetchResponse> {
  if (resources.length === 0) throw new ResourceNotRoutedError("empty request");
  const write = options?.independentResources === true || resources.some(({ access }) => access === "write" || access === "host");
  let resolvedDestinations: ResourceDestination[] = [];
  const resolveTargets = async (): Promise<readonly ResourceDestination[]> => {
    resolvedDestinations = [];
    const routes = await Promise.all(resources.map(({ resource, access }) => routing.resolveResource(resource, access, options?.dataRead, options?.endToEnd)));
    resolvedDestinations = routes.flat();
    if (routes.some((route) => route.length === 0)) throw new ResourceNotRoutedError(resources[routes.findIndex((route) => route.length === 0)].resource);
    let targets: readonly ResourceDestination[];
    if (options?.independentResources) {
      targets = routes.flat();
      const identities = new Map<string, string | undefined>();
      for (const target of targets) {
        if (identities.has(target.url) && identities.get(target.url) !== target.nodeDid) throw new ResourceNotRoutedError(target.url);
        identities.set(target.url, target.nodeDid);
      }
    } else {
      targets = routes[0].filter((target) => routes.every((route) => route.some((other) => other.url === target.url && other.nodeDid === target.nodeDid)));
      // A single atomic operation cannot be split across different destination sets.
      if (targets.length === 0 || (write && routes.some((route) => route.length !== targets.length))) throw new ResourceNotRoutedError(resources.map(({ resource }) => resource).join(", "));
    }
    targets = targets.filter((target, index) => targets.findIndex((other) => other.url === target.url) === index);
    if (options?.nodeDid) targets = targets.filter((target) => target.nodeDid === options.nodeDid || target.nodeDid === undefined);
    if (targets.length === 0 || (options?.nodeLocal && targets.length !== 1)) throw new ResourceNotRoutedError(resources.map(({ resource }) => resource).join(", "));
    return targets;
  };
  if (!write) {
    const resourceNames = resources.map(({ resource }) => resource);
    for (let attempt = 0; ; attempt++) {
      let targets: readonly ResourceDestination[];
      try {
        targets = await resolveTargets();
      } catch (error) {
        if (attempt === 0 && error instanceof ResourceNotRoutedError && routing.invalidateRoute) {
          const dropped = routing.invalidateRoute(resourceNames, resolvedDestinations);
          if (dropped) continue;
        }
        throw error;
      }
      let response: FetchResponse | undefined;
      let failure: unknown;
      let terminalError: unknown;
      for (const target of targets) {
        try {
          response = await send(target);
          if (response.ok) return response;
          if (response.status !== 404) {
            failure = undefined;
            break;
          }
        } catch (error) {
          if (!(error instanceof NodeNotRespondingError)) {
            terminalError = error;
            break;
          }
          failure = error;
        }
      }
      const failedError = terminalError ?? failure;
      const retryableError = failedError !== undefined && isStaleRouteReadError(failedError);
      const failedResponse = failedError === undefined && response !== undefined && await isStaleRouteReadResponse(response);
      if ((failedResponse || retryableError) && routing.invalidateRoute) {
        const dropped = routing.invalidateRoute(resourceNames, targets);
        if (attempt === 0 && dropped) continue;
      }
      if (terminalError !== undefined) throw terminalError;
      if (failure !== undefined) throw new NodeNotRespondingError(targets.map(({ url }) => url), failure);
      if (response !== undefined) return response;
      throw new NodeNotRespondingError(targets.map(({ url }) => url), failure);
    }
  }
  const targets = await resolveTargets();
  const succeeded: string[] = [];
  const failed: Array<{ url: string; status?: number; cause?: unknown }> = [];
  let response: FetchResponse | undefined;
  let failureResponse: FetchResponse | undefined;
  for (const target of targets) {
    try {
      const result = await send(target);
      if (result.ok) { succeeded.push(target.url); response ??= result; }
      else { failed.push({ url: target.url, status: result.status }); failureResponse ??= result; }
    } catch (error) {
      if (!routingFailure(error) && succeeded.length === 0) throw error;
      failed.push({ url: target.url, cause: error });
    }
  }
  if (failed.length > 0) {
    if (succeeded.length > 0 || targets.length > 1) throw new PartialNodeWriteError(succeeded, failed);
    if (failureResponse) return failureResponse;
    if (failed[0]?.cause && !(failed[0].cause instanceof NodeNotRespondingError)) throw failed[0].cause;
    throw new NodeNotRespondingError(targets.map(({ url }) => url), failed[0]?.cause);
  }
  return response!;
}

/** Route only locally generated data invocations through a captured share session. */
export function createResourceTransportInvocationFetch(transport: ResourceTransport, session: ServiceSession): FetchFunction {
  return async (url, init) => {
    const parsed = new URL(url);
    if (parsed.pathname !== "/invoke") throw new ResourceNotRoutedError(parsed.pathname);
    const authorization = authorizationOf(init?.headers);
    if (!authorization) throw new ResourceNotRoutedError("unsigned invocation");
    const { resources, endToEnd } = invocationResources(authorization);
    return transport(resources, async (target) => {
      const signed = await target.bindAudience(authorization);
      const headers = (Array.isArray(init?.headers) ? init.headers : Object.entries(init?.headers ?? {}))
        .filter(([name]) => name.toLowerCase() !== "authorization");
      headers.push(["Authorization", signed]);
      return target.fetch(`${target.url}${parsed.pathname}${parsed.search}`, { ...init, headers });
    }, { invocationSession: session, dataRead: true, endToEnd });
  };
}

/** Route signed /invoke traffic. Non-invocation endpoints retain their own resource-specific adapters. */
export function createResourceRoutingFetch(fetchFn: FetchFunction, routing: ResourceRoutingConfig): FetchFunction {
  return async (url, init) => {
    const parsed = new URL(url);
    if (parsed.pathname !== "/invoke") return fetchFn(url, init);
    const authorization = authorizationOf(init?.headers);
    if (!authorization) throw new ResourceNotRoutedError("unsigned invocation");
    const { resources, endToEnd } = invocationResources(authorization);
    const send = async (target: ResourceDestination): Promise<FetchResponse> => {
      init?.signal?.throwIfAborted();
      try {
        if (routing.verifyDestination) await routing.verifyDestination(target);
        else await verifyResourceDestination(target, fetchFn);
        const signed = target.nodeDid ? await routing.bindAudience(authorization, target.nodeDid) : authorization;
        const headers = (Array.isArray(init?.headers) ? init.headers : Object.entries(init?.headers ?? {})).filter(([name]) => name.toLowerCase() !== "authorization");
        headers.push(["Authorization", signed]);
        const headerController = init?.headersTimeoutMs === undefined ? undefined : new AbortController();
        const headerTimer = headerController ? setTimeout(
          () => headerController.abort(new DOMException("SQL export headers timeout", "TimeoutError")),
          init!.headersTimeoutMs,
        ) : undefined;
        const timeout = headerController?.signal ?? AbortSignal.timeout(5_000);
        // node-floor-ok: Node 20.3+; floor raise tracked in TC-4280
        const signal = init?.signal ? AbortSignal.any([init.signal, timeout]) : timeout;
        try {
          const { headersTimeoutMs: _headersTimeoutMs, ...requestInit } = init ?? {};
          const response = await fetchFn(`${target.url}${parsed.pathname}${parsed.search}`, { ...requestInit, headers, signal, redirect: "error" });
          const refusal = classifyInvocationRefusal(response.status, signed);
          if (refusal !== undefined) refusedInvocations.set(response, refusal);
          if (!init?.signal?.aborted && await responseRetiresNodeIdentity(response)) routing.retireDestination?.(target);
          return response;
        } catch (error) {
          if (headerController?.signal.aborted) throw headerController.signal.reason;
          if (init?.signal?.aborted) throw error;
          if (routingFailure(error)) throw error;
          throw new NodeNotRespondingError([target.url], error);
        } finally {
          clearTimeout(headerTimer);
        }
      } catch (error) {
        if (!init?.signal?.aborted && failureRetiresNodeIdentity(error)) routing.retireDestination?.(target);
        throw error;
      }
    };
    return routeResourceRequest(resources, routing, send, { dataRead: true, endToEnd });
  };
}
