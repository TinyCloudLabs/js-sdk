import { join } from "node:path";

import {
  McpServer,
  OAuthError,
  OAuthErrorCode,
  bearerAuthChallengeResponse,
  createMcpHandler,
  fromJsonSchema,
  getOAuthProtectedResourceMetadataUrl,
  hostHeaderValidationResponse,
  oauthMetadataResponse,
  verifyBearerToken,
  type AuthInfo,
  type OAuthMetadata,
} from "@modelcontextprotocol/server";
import { createRegistryVerdictCache } from "@tinycloud/sdk-core/registry-verdict-cache";

import { WEBMCP_SCRIPT_PATH, agentDiscoveryRoutes } from "./agent-discovery.js";
import { createMcpAppConnectionChecker, deriveMcpAppConnectionEndpoint, type McpAppConnectionChecker } from "./mcp-app-connection.js";
import { createTinyCloudEventsExtension, TINYCLOUD_EVENT_NAMES, type TinyCloudEventsOptions } from "./events.js";
import { HostedEventGenerations } from "./event-generation.js";
import { createOpenKeyTokenVerifier } from "./oauth.js";
import { createTokenStatusChecker, type TokenStatusChecker, type TokenStatusConfig } from "./token-status.js";
import { createOAuthGrantPuller, createSessionKeyRequestVerifier, deriveOAuthGrantEndpoint, type OAuthGrantPullConfig, type OAuthGrantPuller, type SessionKeySubject } from "./oauth-grant.js";
import {
  createRateLimits,
  rateLimitedToolResult,
  refuseAddress,
  refundAddress,
  refuseAuthenticated,
  refuseTool,
  type RateLimitConfig,
  type RateLimits,
} from "./rate-limit.js";
import { logToolCall, type McpLogSurface } from "./logging.js";
import {
  ApprovalLinkUnavailableError,
  ApprovalRequestError,
  ConnectionUnavailableError,
  NativeGrantValidationError,
  RemoteTenantStore,
  type ConnectedMcpApp,
  type RemoteStoreConfig,
} from "./remote-store.js";
import {
  MAX_NATIVE_GRANT_BODY_BYTES,
  NATIVE_GRANT_EXPIRED,
  NATIVE_GRANT_MAX_LIFETIME_SECONDS,
  NATIVE_GRANT_REJECTED,
  NATIVE_GRANT_REQUIRED,
  NATIVE_GRANT_VALIDATION_UNAVAILABLE,
  NATIVE_OWNER_DID_HEADER,
  NATIVE_SERVICE_UNAUTHORIZED,
  NATIVE_SERVICE_UNAVAILABLE,
  NATIVE_SERVICE_CREDENTIAL_HEADER,
  serviceCredentialMatches,
} from "./native-auth.js";
import { MCP_SERVER_NAME } from "./server.js";
import { createJsonSchemaValidator, registerTinyCloudTools, selectToolBindings, type McpSurface } from "./tools.js";
import { buildMcpInstructions, parseReadOnlyParam, parseToolsets, type McpToolset } from "./toolsets.js";
import { ERASE_PATH, createEraseHandler, type EraseSurface } from "./erase-account.js";
import { TenantFencedError, tenantFence } from "./tenant-fence.js";
import type { McpOperationInvocation } from "./tools.js";
import { MCP_VERSION } from "./version.js";

const REQUIRED_SCOPE = "tinycloud:mcp";
/**
 * What clients are told to ask for, in the protected-resource metadata and the
 * 401 challenge. OpenKey issues a refresh token only when `offline_access` is
 * granted, and clients take their scope from these two places, so leaving it
 * out signs the user out when the 12-hour access token ends. Not enforced:
 * only `REQUIRED_SCOPE` is, so a token without `offline_access` still works.
 */
const ADVERTISED_SCOPES = [REQUIRED_SCOPE, "offline_access"];
const MCP_CORS_ALLOWED_HEADERS =
  "Authorization, Content-Type, Accept, Mcp-Protocol-Version, Mcp-Session-Id, Last-Event-ID, Mcp-Method, Mcp-Name, Mcp-Param";
const MCP_CORS_EXPOSED_HEADERS = "WWW-Authenticate, Mcp-Session-Id, Mcp-Protocol-Version";
const LOCAL_CLI_PACKAGE = ["@tinycloud", "cli"].join("/");
const LOCAL_MCP_PACKAGE = ["@tinycloud", "mcp"].join("/");
const ENDED_EVENTS = AbortSignal.abort();
const MUSE_CHALLENGE_PREFIX = "muse-challenge=";
const MUSE_CHALLENGE_PATH = "/.well-known/muse-challenge/";
const MUSE_CHALLENGE_TOKEN = /^[A-Za-z0-9_-]{1,256}$/;

export interface HostedMcpConfig extends RemoteStoreConfig {
  readonly oauthMetadata: OAuthMetadata;
  /**
   * OpenKey token introspection client (`TC_MCP_INTROSPECTION_URL` and client
   * credentials). The hosted server always sets this; without it only the
   * signed token claims are checked.
   */
  readonly introspection?: Omit<TokenStatusConfig, "resourceUrl">;
  /** Optional override for pulling pre-approved single-consent OAuth grants (defaults to deriving from `introspection`). */
  readonly oauthGrant?: OAuthGrantPullConfig;
  /**
   * Rate limits for the public connector. Omit to turn limiting off (the default); see `rate-limit.ts`.
   * State is in memory and per process.
   */
  readonly rateLimit?: RateLimitConfig;
  /**
   * OpenSSH `ssh-ed25519` public key of the one operator who may erase an account's connector data
   * (`TC_MCP_ERASE_OPERATOR_KEY`). Omit and the erase endpoint does not exist. See `erase-account.ts`.
   */
  readonly eraseOperatorPublicKey?: string;
  /**
   * The OpenAI plugin portal's domain-verification token (`TC_MCP_OPENAI_APPS_CHALLENGE`), served as plain text at
   * `/.well-known/openai-apps-challenge`. Unset or blank: that path answers 404.
   */
  readonly openaiAppsChallenge?: string;
  /**
   * Meta Muse domain-verification token (`TC_MCP_MUSE_CHALLENGE`), either the
   * bare token or the whole `muse-challenge=<token>` line. When set, the hosted
   * surface serves `GET /.well-known/muse-challenge/<token>`; unset, that path
   * is not found.
   */
  readonly museChallenge?: string;
  /** Optional SEP-3415 MCP Events overrides (webhook sender/store/trustedOrigins/intervals). */
  readonly events?: Pick<
    TinyCloudEventsOptions,
    "webhookSender" | "webhookStore" | "trustedOrigins" | "checkIntervalMs" | "defaultNextPollMs" | "webhookTtlMs" | "now"
  >;
}

export interface HostedMcpApp {
  readonly fetch: (request: Request) => Promise<Response>;
  readonly close: () => Promise<void>;
}

/**
 * Path prefixes of the restricted personal-record addresses: the ChatGPT
 * plugin's, and one for each assistant directory that lists TinyCloud, so a
 * change one directory's review demands does not alter what another lists.
 * Each is its own OAuth resource at `<prefix>/mcp` with its own approval route
 * and tenant state. All register the same tools.
 */
const RESTRICTED_ADDRESS_PREFIXES = ["chatgpt", "claude", "grok", "muse"] as const;

/**
 * Addresses whose tools repeat their title as `annotations.title`. Claude's
 * directory takes each tool's listing name from there and suggests adding it
 * when it is missing. The other directories list the tools as they are.
 */
const ANNOTATION_TITLE_PREFIXES: ReadonlySet<string> = new Set(["claude"]);

export function createHostedMcpApp(config: HostedMcpConfig): HostedMcpApp {
  if (config.nativeServiceCredential !== undefined &&
    Buffer.byteLength(config.nativeServiceCredential, "utf8") < 32) {
    throw new Error("TC_MCP_NATIVE_SERVICE_CREDENTIAL must contain at least 32 bytes.");
  }
  const resourceUrl = canonicalResourceUrl(config.publicUrl);
  const museChallenge = museChallengeToken(config.museChallenge);
  const statusFor = (resource: URL): TokenStatusChecker | undefined =>
    config.introspection === undefined
      ? undefined
      : createTokenStatusChecker({ ...config.introspection, resourceUrl: resource.toString() });
  const limits = config.rateLimit === undefined ? undefined : createRateLimits(config.rateLimit);
  const hosted = createHostedSurface({ ...config, museChallenge }, resourceUrl, "hosted", statusFor(resourceUrl), false, limits);
  const surfaces = [hosted];
  const restrictedStores: EraseSurface[] = [];
  const restrictedByPath = new Map<string, HostedMcpApp>();
  for (const prefix of RESTRICTED_ADDRESS_PREFIXES) {
    const restrictedUrl = new URL(`./${prefix}/mcp`, resourceUrl);
    const connectUrl = new URL("./connect", restrictedUrl);
    const restricted = createHostedSurface({
      ...config,
      nativeServiceCredential: undefined,
      museChallenge: undefined,
      stateDir: join(config.stateDir, prefix),
      retireStateDir: config.stateDir,
      approvalPath: connectUrl.pathname,
      requesterLabel: prefix,
    }, restrictedUrl, "public", statusFor(restrictedUrl), ANNOTATION_TITLE_PREFIXES.has(prefix), limits);
    surfaces.push(restricted);
    restrictedStores.push({ label: prefix, store: restricted.store });
    const sessionKeyUrl = new URL("./oauth/session-key", restrictedUrl);
    for (const owned of [
      restrictedUrl,
      connectUrl,
      sessionKeyUrl,
      new URL(getOAuthProtectedResourceMetadataUrl(restrictedUrl)),
    ]) {
      restrictedByPath.set(owned.pathname, restricted);
    }
  }
  const eraseHandler = config.eraseOperatorPublicKey === undefined ? undefined : createEraseHandler({
    operatorPublicKey: config.eraseOperatorPublicKey,
    origin: resourceUrl.origin,
    stateDir: config.stateDir,
    stateSecret: config.stateSecret,
    surfaces: [
      { label: "root", store: hosted.store },
      ...restrictedStores,
    ],
    nativeStore: hosted.store,
    fence: tenantFence,
  });
  return {
    fetch: (request) => {
      const path = new URL(request.url).pathname;
      if (eraseHandler !== undefined && path === ERASE_PATH) {
        return Promise.resolve(hostHeaderValidationResponse(request, [resourceUrl.hostname])).then(
          (refused) => refused ?? eraseHandler(request),
        );
      }
      return (restrictedByPath.get(path) ?? hosted).fetch(request);
    },
    close: async () => {
      await Promise.all(surfaces.map((surface) => surface.close()));
    },
  };
}

interface HostedSurface extends HostedMcpApp {
  readonly store: RemoteTenantStore;
}

/**
 * Accepts `TC_MCP_MUSE_CHALLENGE` as the bare token or as the full
 * `muse-challenge=<token>` line Meta shows; returns the bare token.
 */
function museChallengeToken(value: string | undefined): string | undefined {
  const trimmed = value?.trim();
  if (!trimmed) return undefined;
  const token = trimmed.startsWith(MUSE_CHALLENGE_PREFIX) ? trimmed.slice(MUSE_CHALLENGE_PREFIX.length) : trimmed;
  if (!MUSE_CHALLENGE_TOKEN.test(token)) {
    throw new Error("TC_MCP_MUSE_CHALLENGE must be a token of letters, digits, '-' or '_', optionally prefixed with 'muse-challenge='.");
  }
  return token;
}

function createHostedSurface(
  config: HostedMcpConfig,
  resourceUrl: URL,
  surface: "hosted" | "public",
  tokenStatus: TokenStatusChecker | undefined,
  annotationTitles = false,
  limits: RateLimits | undefined = undefined,
): HostedSurface {
  const connectPath = config.approvalPath ?? "/connect";
  const sessionKeyPath = new URL("./oauth/session-key", resourceUrl).pathname;
  const issuer = String(config.oauthMetadata.issuer);
  const jwksUri = String(config.oauthMetadata.jwks_uri);
  const sessionKeyVerifier = createSessionKeyRequestVerifier({
    issuer,
    audience: resourceUrl.toString(),
    jwksUri,
  });
  const oauthGrantPuller: OAuthGrantPuller | undefined = config.oauthGrant !== undefined
    ? createOAuthGrantPuller(config.oauthGrant)
    : config.introspection === undefined
      ? undefined
      : createOAuthGrantPuller({
          endpoint: deriveOAuthGrantEndpoint(config.introspection.endpoint),
          clientId: config.introspection.clientId,
          clientSecret: config.introspection.clientSecret,
          authMethod: config.introspection.authMethod,
          timeoutMs: config.introspection.timeoutMs,
          fetch: config.introspection.fetch,
        });
  const mcpAppConnection: McpAppConnectionChecker | undefined = config.mcpAppConnection ?? (config.introspection === undefined
    ? undefined
    : createMcpAppConnectionChecker({ ...config.introspection, endpoint: deriveMcpAppConnectionEndpoint(config.introspection.endpoint) }));
  const verifier = createOpenKeyTokenVerifier({
    issuer,
    audience: resourceUrl.toString(),
    jwksUri,
    requiredScope: REQUIRED_SCOPE,
    ...(tokenStatus === undefined ? {} : { tokenStatus }),
  });
  const resourceMetadataUrl = getOAuthProtectedResourceMetadataUrl(resourceUrl);
  const authenticate = async (request: Request): Promise<AuthInfo | Response> => {
    const [authorization] = (request.headers.get("authorization") ?? "").split(",");
    try {
      const auth = await verifyBearerToken(authorization || undefined, { verifier, requiredScopes: [REQUIRED_SCOPE] });
      const { app } = oauthIdentity(auth);
      let eventsPrincipal: string | undefined;
      const admission = await store.admitMcpApp(app, auth.token, generations === undefined ? undefined : (consent) => {
        if (consent !== null) eventsPrincipal = generations.admit(store.tenantStateRoot(app), app, consent,
          typeof auth.extra?.sessionId === "string" ? auth.extra.sessionId : undefined, auth.token, auth.expiresAt).principal;
      });
      if (admission === "ended") {
        throw new OAuthError(OAuthErrorCode.InvalidToken, "The OpenKey access token is no longer active.");
      }
      if (admission === "unavailable") {
        throw new OAuthError(OAuthErrorCode.ServerError, "The connection could not be checked. Try again shortly.");
      }
      return eventsPrincipal === undefined ? auth : { ...auth, extra: { ...auth.extra, eventsPrincipal } };
    } catch (error) {
      // The challenge's `scope` is advice for the client, so it comes from
      // ADVERTISED_SCOPES; `requiredScopes` above is the only enforcement.
      return bearerAuthChallengeResponse(error, { requiredScopes: ADVERTISED_SCOPES, resourceMetadataUrl });
    }
  };
  const oauthLogSurface: McpLogSurface = config.requesterLabel === "chatgpt" ||
    config.requesterLabel === "claude" ||
    config.requesterLabel === "grok" ||
    config.requesterLabel === "muse"
    ? config.requesterLabel
    : "hosted";
  const openStreams: OpenStreams = new Map();
  const generations = surface === "hosted" ? new HostedEventGenerations() : undefined;
  const store = new RemoteTenantStore({
    ...config,
    onTenantClosing: (stateRoot) => {
      generations?.end(stateRoot);
      for (const end of [...openStreams.get(stateRoot) ?? []]) end();
    },
    ...(generations === undefined ? {} : { onEventAuthorizationEnded: (root: string) => generations.end(root) }),
    publicUrl: resourceUrl,
    ...(mcpAppConnection === undefined ? {} : { mcpAppConnection }),
  });
  const mayNotify = async (principal: string): Promise<"open" | "ended" | "unknown"> => {
    if (principal.startsWith("native:")) return "open";
    const generation = generations?.get(principal);
    if (generation === undefined) return "ended";
    let standing = await store.mcpAppMayBeNotified(generation.app, generation);
    // A delayed answer about the old consent must not close a replacement on the same root.
    if (generation.signal.aborted) return "ended";
    if (standing === "ended") {
      generations!.end(generation.root);
      return "ended";
    }
    // The consent can still stand because a sibling is signed in. Ask about this session's own token.
    if (standing === "open" && tokenStatus !== undefined) {
      const token = generation.token;
      const status = await tokenStatus.tokenStatusNow(token);
      if (generation.signal.aborted) return "ended";
      if (token !== generation.token) return "unknown";
      standing = status === "inactive" ? "ended" : status === "active" ? "open" : "unknown";
    }
    if (standing === "ended" || (generation.tokenExpiresAt !== undefined && generation.tokenExpiresAt * 1000 <= Date.now())) {
      generations!.endSession(principal);
      return "ended";
    }
    return standing;
  };
  // subscriptions/listen can stay silent indefinitely. Unlike an Events push stream it has no check
  // loop of its own. Share one standing check across any such streams of this generation.
  const listening = new Map<string, { count: number; timer: NodeJS.Timeout }>();
  const watchStream = (principal: string) => {
    const schedule = () => setTimeout(() => {
      void mayNotify(principal).catch(() => "unknown").finally(() => {
        if (listening.get(principal) === entry) entry.timer = schedule();
      });
    }, 60_000).unref();
    const entry = listening.get(principal) ?? { count: 0, timer: schedule() };
    listening.set(principal, entry);
    entry.count++;
    return () => {
      if (--entry.count === 0) {
        clearTimeout(entry.timer);
        listening.delete(principal);
      }
    };
  };
  const registryVerdictCache = createRegistryVerdictCache();
  const eventsExtension = surface === "hosted"
    ? createTinyCloudEventsExtension({
      getPrincipal: (ctx) => {
        const authInfo = ctx.http?.authInfo;
        const nativeOwner = typeof authInfo?.extra?.nativeOwnerDid === "string"
          ? authInfo.extra.nativeOwnerDid
          : undefined;
        if (nativeOwner !== undefined) return `native:${nativeOwner}`;
        return typeof authInfo?.extra?.eventsPrincipal === "string" ? authInfo.extra.eventsPrincipal : null;
      },
      lifetime: (principal) => principal?.startsWith("native:") ? undefined :
        (principal === null ? undefined : generations?.get(principal)?.signal) ?? ENDED_EVENTS,
      mayNotify,
      resolveTarget: async (principal) => {
        if (principal === null || principal.length === 0) return undefined;
        if (principal.startsWith("native:")) {
          const ownerDid = principal.slice("native:".length);
          return { profile: "agent", stateRoot: store.nativeTenantStateRoot(ownerDid) };
        }
        const generation = generations?.get(principal);
        if (generation === undefined || !(await store.hasStoredSession(generation.app)) || generation.signal.aborted) return undefined;
        return { profile: "agent", stateRoot: generation.root };
      },
      ...(store.nodeDestinationCheck === undefined ? {} : { nodeDestinationCheck: store.nodeDestinationCheck }),
      registryVerdictCache,
      enableWebhooks: true,
      onerror: () => writeDiagnostic("MCP events error"),
      ...config.events,
    })
    : undefined;
  const nativeServiceIdentityEnabled = surface === "hosted" && config.nativeServiceCredential !== undefined;
  if (nativeServiceIdentityEnabled) void store.nativeServiceIdentity().catch(() => undefined);
  const handler = createMcpHandler(async ({ authInfo }) => {
    const nativeOwner = typeof authInfo?.extra?.nativeOwnerDid === "string"
      ? authInfo.extra.nativeOwnerDid
      : undefined;
    const identity = nativeOwner === undefined
      ? oauthIdentity(authInfo)
      : { app: { subject: `native:${nativeOwner}`, clientId: "tinycloud-native" }, ownerDids: [nativeOwner] };
    const { app, ownerDids } = identity;
    const stateRoot = nativeOwner === undefined
      ? await store.initializeTenant(app)
      : store.nativeTenantStateRoot(nativeOwner);
    const readOnly = authInfo?.extra?.mcpReadOnly === true;
    const toolsets = Array.isArray(authInfo?.extra?.mcpToolsets)
      ? (authInfo.extra.mcpToolsets as readonly McpToolset[])
      : undefined;
    const includeConnect = nativeOwner === undefined && authInfo?.extra?.mcpIncludeConnect !== false;
    const effectiveSurface: McpSurface = nativeOwner === undefined ? surface : "native";
    const validator = createJsonSchemaValidator();
    const selection = {
      surface: effectiveSurface,
      profile: "agent",
      explicitProfile: true,
      allowOwnerProfile: false,
      stateRoot,
      annotationTitles,
      ...(nativeOwner === undefined ? { registryVerdictCache } : {}),
      readOnly,
      ...(toolsets === undefined ? {} : { toolsets }),
      logSurface: nativeOwner === undefined ? oauthLogSurface : "native" as const,
      ...(store.nodeDestinationCheck === undefined ? {} : { nodeDestinationCheck: store.nodeDestinationCheck }),
      ...(nativeOwner === undefined ? {} : {
        allowedTools: ["tinycloud_sql_query", "tinycloud_kv_get", "tinycloud_read"] as const,
      }),
      beforeOperation: nativeOwner === undefined
        ? () => store.validateTenant(app, ownerDids)
        : () => store.assertNativeGrantActive(nativeOwner),
      ...(nativeOwner === undefined ? {} : {
        dropRefusedGrant: (result: unknown) => store.dropRefusedNativeGrant(nativeOwner, result),
      }),
      ...(nativeOwner === undefined && limits !== undefined ? {
        rateLimit: (tool: { readonly name: string; readonly destructive: boolean }) =>
          refuseTool(limits, app.subject, tool.name, tool.destructive),
      } : {}),
      ...(nativeOwner === undefined ? {
        transformOperationResult: (result: unknown, invocation: McpOperationInvocation, acceptedNodeInvocation: boolean) =>
          store.decorateAuthorityResult(app, ownerDids, result, invocation, acceptedNodeInvocation),
      } : {}),
    };
    const activeBindings = selectToolBindings(selection);
    const connectName = surface === "hosted" ? "connect_account" : "tinycloud_connect";
    const activeNames = new Set<string>(activeBindings.map((binding) => binding.name));
    if (includeConnect) activeNames.add(connectName);
    const server = new McpServer(
      { name: MCP_SERVER_NAME, version: MCP_VERSION },
      {
        jsonSchemaValidator: validator,
        ...(eventsExtension === undefined ? {} : { extensions: [eventsExtension] }),
        instructions: buildMcpInstructions({
          surface,
          native: nativeOwner !== undefined,
          toolNames: activeNames,
        }),
      },
    );
    registerTinyCloudTools(server, selection, validator);
    if (includeConnect) {
      registerConnectTool(server, validator, store, identity, surface, oauthLogSurface, annotationTitles, limits);
    }
    return server;
  }, {
    legacy: "stateless",
    onerror: () => writeDiagnostic("MCP request failed"),
  });

  const metadataOptions = {
    oauthMetadata: config.oauthMetadata,
    resourceServerUrl: resourceUrl,
    serviceDocumentationUrl: new URL("https://docs.tinycloud.xyz/cli/mcp"),
    scopesSupported: ADVERTISED_SCOPES,
    resourceName: surface === "public" ? "TinyCloud personal records" : "TinyCloud hosted MCP",
  };
  const discoveryRoutes = surface === "hosted"
    ? agentDiscoveryRoutes(resourceUrl, issuer, REQUIRED_SCOPE)
    : new Map<string, () => Response>();
  const allowedHosts = [resourceUrl.hostname];

  return {
    store,
    async fetch(request: Request): Promise<Response> {
      const url = new URL(request.url);
      if (url.pathname !== "/healthz") {
        const hostFailure = hostHeaderValidationResponse(request, allowedHosts);
        if (hostFailure !== undefined) return hostFailure;
      }
      if (url.pathname === "/.well-known/oauth-protected-resource" && surface === "hosted") {
        const metadataUrl = new URL(getOAuthProtectedResourceMetadataUrl(resourceUrl));
        const metadataRequest = new Request(metadataUrl.toString(), {
          method: request.method,
          headers: request.headers,
        });
        const response = oauthMetadataResponse(metadataRequest, metadataOptions);
        if (response !== undefined) return withBearerMethodsSupported(response);
      }
      const metadata = oauthMetadataResponse(request, metadataOptions);
      if (metadata !== undefined) {
        return surface === "hosted" ? withBearerMethodsSupported(metadata) : metadata;
      }
      if (url.pathname === "/.well-known/ai-catalog.json" && surface === "hosted") {
        if (request.method === "OPTIONS") {
          return publicMetadataCors(new Response(null, { status: 204 }), request);
        }
        if (request.method !== "GET") return methodNotAllowed("GET");
        return publicMetadataCors(Response.json({
          specVersion: "1.0",
          host: {
            displayName: "TinyCloud, Inc.",
            identifier: "https://mcp.tinycloud.xyz",
            documentationUrl: "https://docs.tinycloud.xyz/cli/mcp",
          },
          entries: [{
            identifier: "urn:air:tinycloud.xyz:mcp:tinycloud-mcp",
            displayName: "TinyCloud MCP",
            type: "application/json",
            description: "Hosted Streamable HTTP MCP server for delegated TinyCloud operations.",
            url: new URL("/.well-known/mcp/server-card.json", resourceUrl).toString(),
            representativeQueries: [
              "How do I connect to TinyCloud's hosted MCP server?",
              "Which endpoint provides TinyCloud's delegated MCP operations?",
              "How can I connect to TinyCloud MCP using local stdio?",
            ],
          }],
        }, {
          headers: {
            "cache-control": "public, max-age=300",
            "content-type": "application/json; charset=utf-8",
          },
        }), request);
      }

      if (url.pathname === "/.well-known/poppy.json" && surface === "hosted") {
        if (request.method === "OPTIONS") {
          return publicMetadataCors(new Response(null, { status: 204 }), request);
        }
        if (request.method !== "GET") return methodNotAllowed("GET");
        return publicMetadataCors(Response.json({
          protocol_version: "0.1",
          organization: {
            name: "TinyCloud, Inc.",
            domain: resourceUrl.hostname,
          },
          web: {},
        }, {
          headers: {
            "cache-control": "public, max-age=300",
            "content-type": "application/json; charset=utf-8",
          },
        }), request);
      }
      if (url.pathname === "/auth.md" && surface === "hosted") {
        if (request.method === "OPTIONS") {
          return publicMetadataCors(new Response(null, { status: 204 }), request);
        }
        if (request.method !== "GET") return methodNotAllowed("GET");
        const issuerUrl = new URL(issuer);
        const authorizationServerMetadataUrl = new URL(
          `/.well-known/oauth-authorization-server${issuerUrl.pathname}`,
          issuerUrl.origin,
        );
        const registrationEndpoint = config.oauthMetadata.registration_endpoint;
        const registrationNote = typeof registrationEndpoint === "string"
          ? `OpenKey's OAuth \`registration_endpoint\` is ${registrationEndpoint}; it registers OAuth clients, not TinyCloud users or agents.`
          : "The authorization server does not advertise an OAuth client registration endpoint.";
        const authDoc = [
          "# TinyCloud MCP auth.md",
          "",
          `Protected resource: ${resourceUrl}.`,
          "",
          "Send an OAuth access token in the `Authorization: Bearer` header.",
          "",
          `Protected Resource Metadata: ${new URL("/.well-known/oauth-protected-resource", resourceUrl)}.`,
          `Authorization server issuer: ${issuer}.`,
          `Authorization server metadata: ${authorizationServerMetadataUrl}.`,
          `Scope: \`${REQUIRED_SCOPE}\` is required. Request \`offline_access\` too, so OpenKey issues a refresh token.`,
          "",
          "Hosted access uses OpenKey OAuth.",
          registrationNote,
          "TinyCloud does not host an Auth.md agent-enrollment or user-registration endpoint for this service.",
          "No `agent_auth` registration block is published because no agent-registration endpoint is available.",
          "",
          `Local stdio is a separate option configured with \`${LOCAL_CLI_PACKAGE}\` and \`${LOCAL_MCP_PACKAGE}\`.`,
          "",
          "Connection steps: https://docs.tinycloud.xyz/cli/mcp",
        ].join("\n") + "\n";
        return publicMetadataCors(publicText(authDoc, "text/markdown; charset=utf-8"), request);
      }
      const discoveryRoute = discoveryRoutes.get(url.pathname);
      if (discoveryRoute !== undefined) {
        if (request.method === "OPTIONS") {
          return publicMetadataCors(new Response(null, { status: 204 }), request);
        }
        if (request.method !== "GET" && request.method !== "HEAD") return methodNotAllowed("GET, HEAD");
        const response = discoveryRoute();
        return publicMetadataCors(
          request.method === "HEAD" ? new Response(null, { status: response.status, headers: response.headers }) : response,
          request,
        );
      }
      if (url.pathname === "/.well-known/openai-apps-challenge" && surface === "hosted") {
        const token = config.openaiAppsChallenge?.trim();
        if (token === undefined || token === "") return new Response("Not found", { status: 404 });
        if (request.method !== "GET" && request.method !== "HEAD") return methodNotAllowed("GET, HEAD");
        const response = publicText(token, "text/plain; charset=utf-8");
        return request.method === "HEAD" ? new Response(null, { status: 200, headers: response.headers }) : response;
      }
      if (url.pathname === "/robots.txt" && surface === "hosted") {
        return request.method === "GET"
          ? publicText(`User-agent: *\nAllow: /\nContent-Signal: search=yes, ai-input=yes, ai-train=no\nSitemap: ${new URL("/sitemap.xml", resourceUrl)}\nAgentmap: ${new URL("/.well-known/ai-catalog.json", resourceUrl)}\n`, "text/plain; charset=utf-8")
          : methodNotAllowed("GET");
      }
      if (config.museChallenge !== undefined && surface === "hosted" &&
        url.pathname === `${MUSE_CHALLENGE_PATH}${config.museChallenge}`) {
        return request.method === "GET"
          ? publicText(`${MUSE_CHALLENGE_PREFIX}${config.museChallenge}`, "text/plain; charset=utf-8")
          : methodNotAllowed("GET");
      }
      if ((url.pathname === "/mcp/server-card" || url.pathname === "/.well-known/mcp/server-card.json") && surface === "hosted") {
        if (request.method === "OPTIONS") {
          return publicMetadataCors(new Response(null, { status: 204 }), request);
        }
        if (request.method !== "GET") return methodNotAllowed("GET");
        const identity = nativeServiceIdentityEnabled
          ? await store.nativeServiceIdentity().catch(() => undefined)
          : undefined;
        const card: Record<string, unknown> = {
          $schema: "https://static.modelcontextprotocol.io/schemas/v1/server-card.schema.json",
          name: `xyz.tinycloud/${MCP_SERVER_NAME}`,
          title: "TinyCloud MCP",
          version: MCP_VERSION,
          description: "MCP server for delegated TinyCloud operations.",
          websiteUrl: "https://docs.tinycloud.xyz/cli/mcp",
          repository: { source: "github", url: "https://github.com/TinyCloudLabs/js-sdk", subfolder: "packages/mcp" },
          remotes: [{ type: "streamable-http", url: resourceUrl.toString() }],
          extensions: {
            "io.modelcontextprotocol/events": {
              deliveryModes: ["poll", "push", "webhook"],
              events: [...TINYCLOUD_EVENT_NAMES],
            },
          },
        };
        if (identity !== undefined) {
          card["x-tinycloud-native-auth"] = {
            serviceDid: identity.serviceDid,
            serviceDidField: "x-tinycloud-native-auth.serviceDid",
            grantEndpoint: {
              method: "POST",
              path: "/native/grant",
              body: { delegation: "serialized PortableDelegation JSON string" },
            },
            serviceCredentialHeader: NATIVE_SERVICE_CREDENTIAL_HEADER,
            serviceCredentialEnv: "TC_MCP_NATIVE_SERVICE_CREDENTIAL",
            ownerDidHeader: NATIVE_OWNER_DID_HEADER,
            maxGrantLifetimeSeconds: NATIVE_GRANT_MAX_LIFETIME_SECONDS,
            acceptedCapabilities: [
              { service: "tinycloud.sql", space: "applications", path: "xyz.tinycloud.tinychat/connectors", actions: ["tinycloud.sql/read"] },
              { service: "tinycloud.kv", space: "applications", path: "xyz.tinycloud.tinychat/connectors/", actions: ["tinycloud.kv/get", "tinycloud.kv/list"] },
            ],
            tools: ["tinycloud_sql_query", "tinycloud_kv_get", "tinycloud_read"],
            errors: {
              required: NATIVE_GRANT_REQUIRED,
              expired: NATIVE_GRANT_EXPIRED,
              rejected: NATIVE_GRANT_REJECTED,
              serviceUnauthorized: NATIVE_SERVICE_UNAUTHORIZED,
              serviceUnavailable: NATIVE_SERVICE_UNAVAILABLE,
              validationUnavailable: NATIVE_GRANT_VALIDATION_UNAVAILABLE,
            },
          };
        }
        return publicMetadataCors(Response.json(card, {
          headers: { "cache-control": "public, max-age=300" },
        }), request);
      }
      if (url.pathname === "/llms.txt" && surface === "hosted") {
        return request.method === "GET"
          ? publicText(`# TinyCloud MCP\n\nHosted Streamable HTTP endpoint: https://mcp.tinycloud.xyz/mcp (OpenKey OAuth).\n\nConnection documentation: https://docs.tinycloud.xyz/cli/mcp\n\nLocal alternative: install ${LOCAL_CLI_PACKAGE} and ${LOCAL_MCP_PACKAGE}, then set up tinycloud-mcp as a stdio server in your MCP client.\n`, "text/plain; charset=utf-8")
          : methodNotAllowed("GET");
      }
      if (url.pathname === "/sitemap.xml" && surface === "hosted") {
        const sitemap = `<?xml version="1.0" encoding="UTF-8"?><urlset xmlns="http://www.sitemaps.org/schemas/sitemap/0.9"><url><loc>${new URL("/", resourceUrl)}</loc></url></urlset>`;
        return request.method === "GET"
          ? publicText(sitemap, "application/xml; charset=utf-8")
          : methodNotAllowed("GET");
      }
      if (url.pathname === "/" && surface === "hosted") {
        if (request.method !== "GET" && request.method !== "HEAD") return methodNotAllowed("GET, HEAD");
        const markdown = request.headers.get("accept")?.includes("text/markdown") ?? false;
        const content = markdown
          ? `# TinyCloud MCP\n\nHosted endpoint: <https://mcp.tinycloud.xyz/mcp> (Streamable HTTP, OpenKey OAuth).\n\n[Connection documentation](https://docs.tinycloud.xyz/cli/mcp).\n\nLocal alternative: install \`${LOCAL_CLI_PACKAGE}\` and \`${LOCAL_MCP_PACKAGE}\` and connect the \`tinycloud-mcp\` stdio server.\n`
          : `<!doctype html><html lang="en"><head><meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1"><link rel="ai-catalog" href="/.well-known/ai-catalog.json"><script src="${WEBMCP_SCRIPT_PATH}" defer></script><title>TinyCloud MCP</title></head><main><h1>TinyCloud MCP</h1><p>Hosted MCP endpoint: <code>https://mcp.tinycloud.xyz/mcp</code> (Streamable HTTP, OpenKey OAuth).</p><p><a href="https://docs.tinycloud.xyz/cli/mcp">Connection documentation</a></p><p>Local alternative: install <code>${LOCAL_CLI_PACKAGE}</code> and <code>${LOCAL_MCP_PACKAGE}</code> and connect the <code>tinycloud-mcp</code> stdio server.</p></main></html>`;
        const headers = new Headers({
          "content-type": markdown ? "text/markdown; charset=utf-8" : "text/html; charset=utf-8",
          "cache-control": "public, max-age=300",
          "content-security-policy": "default-src 'none'; script-src 'self'; base-uri 'none'; frame-ancestors 'none'",
          "x-content-type-options": "nosniff",
          vary: "Accept",
        });
        headers.set(
          "link",
          `<${new URL("/mcp/server-card", resourceUrl)}>; rel="describedby"; type="application/json", <https://docs.tinycloud.xyz/cli/mcp>; rel="service-doc", <${new URL("/.well-known/api-catalog", resourceUrl)}>; rel="api-catalog"`,
        );
        return new Response(request.method === "HEAD" ? null : content, { headers });
      }
      if (url.pathname === "/healthz") {
        return request.method === "GET"
          ? json({ ok: true })
          : methodNotAllowed("GET");
      }
      if (limits !== undefined && url.pathname === connectPath) {
        const blocked = refuseAddress(limits, request, "approval");
        if (blocked !== undefined) return blocked;
      }
      if (url.pathname === sessionKeyPath) {
        if (request.method !== "POST") return methodNotAllowed("POST");
        const rawAuth = request.headers.get("authorization") ?? "";
        const match = /^Bearer\s+(\S+)$/i.exec(rawAuth.trim());
        if (!match) return json({ error: "unauthorized" }, 401);
        let asked: SessionKeySubject;
        try {
          asked = await sessionKeyVerifier.verify(match[1]!);
        } catch {
          return json({ error: "unauthorized" }, 401);
        }
        try {
          const ask = await store.prepareOAuthBootstrap(asked, { includePersonalCatalog: true });
          // OpenKey takes the key only when the answer names whom it is for.
          return json({ ...ask, sub: asked.subject, aud: asked.audience, client_id: asked.clientId }, 200);
        } catch (error) {
          if (error instanceof ConnectionUnavailableError) return json({ error: "temporarily_unavailable" }, 503);
          throw error;
        }
      }
      if (url.pathname === connectPath) {
        if (request.method !== "GET") return methodNotAllowed("GET");
        try {
          const destination = await store.approvalLink(requiredState(url));
          return Response.redirect(destination, 302);
        } catch (error) {
          const unavailable = error instanceof ApprovalLinkUnavailableError;
          const reason = error instanceof ApprovalRequestError
            ? error.detail
            : unavailable ? "openkey_unavailable" : "unknown";
          writeDiagnostic(`connect rejected: reason=${reason} path=${connectPath}`);
          if (request.headers.get("accept")?.includes("text/html")) {
            return new Response(
              unavailable
                ? "<!doctype html><html lang=\"en\"><meta charset=\"utf-8\"><meta name=\"viewport\" content=\"width=device-width,initial-scale=1\"><title>TinyCloud approval unavailable</title><main><h1>The approval page could not be opened</h1><p>TinyCloud could not reach the approval service. Wait a minute, then open this link again.</p><p>Never paste passwords, codes or approval links into support messages.</p></main></html>"
                : "<!doctype html><html lang=\"en\"><meta charset=\"utf-8\"><meta name=\"viewport\" content=\"width=device-width,initial-scale=1\"><title>TinyCloud approval unavailable</title><main><h1>This approval link is unavailable</h1><p>It may have expired or already been used. Go back to the assistant that sent it and ask it to connect TinyCloud again.</p><p>If you declined access, no further approval is required. Never paste passwords, codes or approval links into support messages.</p></main></html>",
              {
                status: unavailable ? 503 : 400,
                headers: {
                  "content-type": "text/html; charset=utf-8",
                  "cache-control": "no-store",
                  "content-security-policy": "default-src 'none'; base-uri 'none'; frame-ancestors 'none'",
                  "referrer-policy": "no-referrer",
                  "x-content-type-options": "nosniff",
                  vary: "Accept",
                },
              },
            );
          }
          return unavailable
            ? json({ error: "The approval service is unavailable. Wait a minute, then open the link again." }, 503)
            : json({ error: "The approval link is invalid or expired." }, 400);
        }
      }
      if (url.pathname === "/native/grant" && surface === "hosted") {
        if (request.method !== "POST") return methodNotAllowed("POST");
        if (request.headers.has("origin")) return json({ error: NATIVE_SERVICE_UNAUTHORIZED }, 403);
        if (config.nativeServiceCredential === undefined) {
          return json({ error: NATIVE_SERVICE_UNAVAILABLE }, 503);
        }
        if (!serviceCredentialMatches(
          request.headers.get(NATIVE_SERVICE_CREDENTIAL_HEADER),
          config.nativeServiceCredential,
        )) return json({ error: NATIVE_SERVICE_UNAUTHORIZED }, 403);
        if (!request.headers.get("content-type")?.toLowerCase().startsWith("application/json")) {
          return json({ error: NATIVE_GRANT_REJECTED }, 401);
        }
        const bodyText = await readBoundedBodyText(request, MAX_NATIVE_GRANT_BODY_BYTES);
        if (bodyText === undefined) return json({ error: NATIVE_GRANT_REJECTED }, 401);
        let body: unknown;
        try {
          body = JSON.parse(bodyText);
        } catch {
          return json({ error: NATIVE_GRANT_REJECTED }, 401);
        }
        if (typeof body !== "object" || body === null || Array.isArray(body) || !("delegation" in body)) {
          return json({ error: NATIVE_GRANT_REJECTED }, 401);
        }
        const grantBody = body as { delegation?: unknown };
        if (Object.keys(body).length !== 1 || typeof grantBody.delegation !== "string") {
          return json({ error: NATIVE_GRANT_REJECTED }, 401);
        }
        try {
          const accepted = await store.acceptNativeGrant(grantBody.delegation);
          return json({
            ownerDid: accepted.ownerDid,
            serviceDid: accepted.serviceDid,
            expiresAt: accepted.expiresAt,
          }, 201);
        } catch (error) {
          return nativeGrantErrorResponse(error);
        }
      }
      if (url.pathname === resourceUrl.pathname && surface === "hosted" &&
        (request.headers.has(NATIVE_SERVICE_CREDENTIAL_HEADER) || request.headers.has(NATIVE_OWNER_DID_HEADER))) {
        if (config.nativeServiceCredential === undefined) {
          return json({ error: NATIVE_SERVICE_UNAVAILABLE }, 503);
        }
        if (!serviceCredentialMatches(
          request.headers.get(NATIVE_SERVICE_CREDENTIAL_HEADER),
          config.nativeServiceCredential,
        )) return json({ error: NATIVE_SERVICE_UNAUTHORIZED }, 403);
        if (request.headers.has("origin")) return json({ error: NATIVE_SERVICE_UNAUTHORIZED }, 403);
        const ownerHeader = request.headers.get(NATIVE_OWNER_DID_HEADER);
        if (ownerHeader === null || ownerHeader.length === 0) {
          return json({ error: NATIVE_GRANT_REQUIRED }, 401);
        }
        const grant = await store.nativeGrantForOwner(ownerHeader);
        if (grant.status !== "ok") {
          const status = grant.status === "unavailable" ? 503 : 401;
          const code = grant.status === "required"
            ? NATIVE_GRANT_REQUIRED
            : grant.status === "expired"
              ? NATIVE_GRANT_EXPIRED
              : grant.status === "unavailable"
                ? NATIVE_GRANT_VALIDATION_UNAVAILABLE
                : NATIVE_GRANT_REJECTED;
          return json({ error: code }, status);
        }
        return withTenantLease(grant.stateRoot, () => handler.fetch(request, {
          authInfo: {
            token: "native-service",
            clientId: "tinycloud-native",
            scopes: [],
            extra: { nativeOwnerDid: grant.ownerDid },
          } as AuthInfo,
        }));
      }
      if (url.pathname !== resourceUrl.pathname) return json({ error: "Not found" }, 404);
      if (request.method === "OPTIONS") return mcpCors(new Response(null, { status: 204 }), request);
      let readOnly = false;
      let toolsets: readonly McpToolset[] | undefined;
      try {
        readOnly = parseReadOnlyParam(url.searchParams.get("read_only"));
        toolsets = parseToolsets(url.searchParams.get("toolsets"));
      } catch (error) {
        return mcpCors(json({ error: error instanceof Error ? error.message : "Invalid query parameters." }, 400), request);
      }
      // Bearer tokens the server must reject cost an OpenKey lookup, so they spend the address's budget. The call is
      // charged BEFORE the lookup and given back for a token that proves valid: a check-then-charge would let any
      // number of concurrent bad tokens through before the first one is counted. A request with no token is a cheap
      // discovery 401 and does not spend: every ChatGPT user shares OpenAI's addresses.
      const presented = request.headers.has("authorization");
      if (limits !== undefined && presented) {
        const blocked = refuseAddress(limits, request, "bad-token");
        if (blocked !== undefined) return mcpCors(blocked, request);
      }
      const auth = await authenticate(request);
      // A valid token is given back its charge, and so is a 5xx: the server failed (OpenKey introspection is
      // unavailable), which is not evidence of a bad token.
      if (limits !== undefined && presented && (!(auth instanceof Response) || auth.status >= 500)) {
        refundAddress(limits, request, "bad-token");
      }
      if (limits !== undefined && !(auth instanceof Response)) {
        const blocked = refuseAuthenticated(limits, auth.clientId, auth.extra?.subject);
        if (blocked !== undefined) return mcpCors(blocked, request);
      }
      let response: Response;
      if (auth instanceof Response) {
        response = auth;
      } else {
        const { app, ownerDids } = oauthIdentity(auth);
        const principal = auth.extra?.eventsPrincipal;
        let connected = await store.hasStoredSession(app);
        if (!connected && oauthGrantPuller !== undefined) {
          connected = await store.claimOAuthGrant(app, ownerDids, oauthGrantPuller, auth.token);
        }
        const connectAllowedByFilter = !readOnly && (toolsets === undefined || toolsets.includes("auth"));
        // Ordinary tool replies may also be SSE. Bind the actual Events/listen method to its
        // authorization, not the content type or an optional transport header.
        const rpc = request.method === "POST" && (generations !== undefined || (connected && connectAllowedByFilter))
          ? await requestMethods(request) : undefined;
        const lifetime = generations === undefined || !rpc?.eventRequest ? undefined :
          (typeof principal === "string" ? generations.get(principal)?.signal : undefined) ?? ENDED_EVENTS;
        const enrichedAuth: AuthInfo = {
          ...auth,
          extra: {
            ...auth.extra,
            mcpReadOnly: readOnly,
            ...(toolsets === undefined ? {} : { mcpToolsets: toolsets }),
            // The assistants' addresses always list it: a directory drops a reviewed tool that goes missing.
            mcpIncludeConnect: connectAllowedByFilter && (surface === "public" || !connected || rpc?.connect === true),
          },
        };
        response = await withTenantLease(
          store.tenantStateRoot(app),
          () => handler.fetch(request, { authInfo: enrichedAuth }),
          openStreams, lifetime,
          typeof principal === "string" && rpc?.listen ? () => watchStream(principal) : undefined,
        );
      }
      return mcpCors(response, request);
    },
    close: async () => {
      generations?.close();
      await store.close();
      await handler.close();
    },
  };
}

function registerConnectTool(
  server: McpServer,
  validator: ReturnType<typeof createJsonSchemaValidator>,
  store: RemoteTenantStore,
  identity: OAuthIdentity,
  surface: "hosted" | "public",
  logSurface: McpLogSurface,
  annotationTitles: boolean,
  limits: RateLimits | undefined,
): void {
  const toolName = surface === "hosted" ? "connect_account" : "tinycloud_connect";
  const title = "Connect TinyCloud";
  const inputSchema = fromJsonSchema({ type: "object", properties: {}, additionalProperties: false }, validator);
  server.registerTool(
    toolName,
    {
      title,
      description: "Check the hosted TinyCloud connection and return a one-time OpenKey approval URL if setup is needed.",
      inputSchema,
      annotations: {
        ...(annotationTitles ? { title } : {}),
        readOnlyHint: false,
        idempotentHint: true,
        destructiveHint: false,
        openWorldHint: false,
      },
    },
    async () => {
      const startedAt = performance.now();
      let code = "INTERNAL_ERROR";
      let text: string;
      try {
        const refused = limits === undefined ? undefined : refuseTool(limits, identity.app.subject, toolName, false);
        if (refused !== undefined) {
          code = "rate_limited";
          return rateLimitedToolResult(refused) as never;
        }
        const status = await store.connectStatus(identity.app, identity.ownerDids);
        if (status.connected) {
          code = "ok";
          text = "TinyCloud is connected.";
        } else if (status.finishing === true) {
          code = "approval_finishing";
          text = status.approvalReceived === true
            ? "TinyCloud has your approval and is still finishing setup with the node. Call this tool again in a few seconds; do not open another link."
            : `TinyCloud is still confirming the session. Call ${toolName} again in a few seconds; do not open another link.`;
        } else if (status.approvalUrl === undefined) {
          code = "unavailable";
          text = "TinyCloud is unavailable. Call this tool again shortly.";
        } else {
          code = "authority_required";
          text = `TinyCloud approval is required. Open ${status.approvalUrl}, then call this tool again. If the owner has already approved, wait a few seconds and call this tool again with the same link; a new one is not needed. This link expires at ${status.expiresAt}.`;
        }
        const { approvalReceived: _cause, ...hostedStatus } = status;
        const visibleStatus = surface === "hosted" ? hostedStatus : {
          connected: status.connected,
          ...(status.approvalUrl === undefined ? {} : { approvalUrl: status.approvalUrl }),
          ...(status.expiresAt === undefined ? {} : { expiresAt: status.expiresAt }),
          ...(status.finishing === undefined ? {} : { finishing: status.finishing }),
        };
        return {
          content: [{ type: "text" as const, text }],
          structuredContent: visibleStatus,
        };
      } finally {
        logToolCall(toolName, code, startedAt, 0, logSurface);
      }
    },
  );
}

/** Inspect a POST once. The MCP handler validates the request and reports any parse error. */
async function requestMethods(request: Request) {
  let connect = false, eventRequest = false, listen = false;
  try {
    const body: unknown = await request.clone().json();
    for (const item of Array.isArray(body) ? body : [body]) {
      if (typeof item !== "object" || item === null) continue;
      const rpc = item as { method?: unknown; params?: { name?: unknown } };
      if (rpc.method === "subscriptions/listen") listen = true;
      if (typeof rpc.method === "string" && rpc.method.startsWith("events/")) eventRequest = true;
      if (rpc.method === "tools/call" &&
        (rpc.params?.name === "connect_account" || rpc.params?.name === "tinycloud_connect")) connect = true;
    }
  } catch { /* Leave protocol errors to the handler. */ }
  return { connect, eventRequest: eventRequest || listen, listen };
}

interface OAuthIdentity {
  readonly app: ConnectedMcpApp;
  readonly ownerDids: string[];
}

function oauthIdentity(authInfo: AuthInfo | undefined): OAuthIdentity {
  const subject = authInfo?.extra?.subject;
  if (typeof subject !== "string" || subject.length === 0) {
    throw new Error("The authenticated MCP request has no OpenKey subject.");
  }
  const ownerDids = authInfo?.extra?.ownerDids;
  if (!Array.isArray(ownerDids) || ownerDids.length === 0 ||
    !ownerDids.every((did) => typeof did === "string")) {
    throw new Error("The authenticated MCP request has no OpenKey owner identity.");
  }
  if (!authInfo?.clientId) throw new Error("The authenticated MCP request has no OAuth client.");
  return { app: { subject, clientId: authInfo.clientId }, ownerDids };
}

function canonicalResourceUrl(url: URL): URL {
  const resource = new URL(url);
  resource.hash = "";
  resource.search = "";
  resource.pathname = resource.pathname.replace(/\/+$/, "") || "/mcp";
  if (resource.pathname === "/") resource.pathname = "/mcp";
  return resource;
}

function requiredState(url: URL): string {
  const state = url.searchParams.get("state");
  if (state === null) throw new ApprovalRequestError("state_missing", "Missing approval state.");
  if (state.length > 512) throw new ApprovalRequestError("state_invalid", "Approval state is invalid.");
  return state;
}

/**
 * Any browser Origin may call the MCP endpoint: it is authenticated by the
 * `Authorization: Bearer` header alone (no cookies or other ambient
 * credentials), so the Origin carries no authority. The wildcard origin can
 * never be combined with credentials, so `Access-Control-Allow-Credentials`
 * is not set. The bearer challenge and the MCP session and protocol-version
 * headers are exposed to scripts (a browser client cannot read any other
 * response header), and a
 * preflight allows a fixed list of the headers MCP clients send; the native
 * service headers are not in it. A request without an Origin header (not a
 * browser cross-origin call) gets no CORS headers. `Vary: Origin` is appended
 * to every answer because the CORS headers depend on the request's Origin.
 */
function mcpCors(response: Response, request: Request): Response {
  const headers = new Headers(response.headers);
  headers.append("vary", "Origin");
  if (request.headers.has("origin")) {
    headers.set("access-control-allow-origin", "*");
    headers.set("access-control-allow-methods", "GET, POST, DELETE, OPTIONS");
    headers.set("access-control-expose-headers", MCP_CORS_EXPOSED_HEADERS);
    if (request.method === "OPTIONS") headers.set("access-control-allow-headers", MCP_CORS_ALLOWED_HEADERS);
  }
  return new Response(response.body, { status: response.status, statusText: response.statusText, headers });
}

async function readBoundedBodyText(request: Request, maxBytes: number): Promise<string | undefined> {
  const contentLength = request.headers.get("content-length");
  if (contentLength !== null) {
    const parsedLength = Number(contentLength);
    if (Number.isFinite(parsedLength) && parsedLength > maxBytes) return undefined;
  }
  if (request.body === null) return "";
  const reader = request.body.getReader();
  const chunks: Uint8Array[] = [];
  let total = 0;
  try {
    while (true) {
      const { done, value } = await reader.read();
      if (done) break;
      total += value.byteLength;
      if (total > maxBytes) {
        await reader.cancel();
        return undefined;
      }
      chunks.push(value);
    }
  } finally {
    reader.releaseLock();
  }
  return Buffer.concat(chunks.map((chunk) => Buffer.from(chunk))).toString("utf8");
}

function nativeGrantErrorResponse(error: unknown): Response {
  if (!(error instanceof NativeGrantValidationError)) {
    return json({ error: NATIVE_SERVICE_UNAVAILABLE }, 503);
  }
  const unavailable = error.code === NATIVE_GRANT_VALIDATION_UNAVAILABLE ||
    error.code === NATIVE_SERVICE_UNAVAILABLE;
  return json({ error: error.code }, unavailable ? 503 : 401);
}

function json(value: unknown, status = 200): Response {
  return Response.json(value, { status, headers: { "cache-control": "no-store" } });
}


async function withBearerMethodsSupported(response: Response): Promise<Response> {
  if (response.status === 204 || response.body === null) return response;
  const metadata = await response.json() as Record<string, unknown>;
  const headers = new Headers(response.headers);
  headers.delete("content-length");
  headers.delete("content-encoding");
  return new Response(JSON.stringify({ ...metadata, bearer_methods_supported: ["header"] }), {
    status: response.status,
    statusText: response.statusText,
    headers,
  });
}

function publicMetadataCors(response: Response, request: Request): Response {
  const headers = new Headers(response.headers);
  headers.set("access-control-allow-origin", "*");
  headers.set("access-control-allow-methods", "GET, OPTIONS");
  const requestedHeaders = request.method === "OPTIONS"
    ? request.headers.get("access-control-request-headers")
    : null;
  if (requestedHeaders !== null) {
    headers.set("access-control-allow-headers", requestedHeaders);
  }
  headers.set(
    "vary",
    requestedHeaders === null ? "Origin" : "Origin, Access-Control-Request-Headers",
  );
  return new Response(response.body, { status: response.status, headers });
}

function publicText(text: string, contentType: string): Response {
  return new Response(text, {
    headers: {
      "content-type": contentType,
      "cache-control": "public, max-age=300",
      "x-content-type-options": "nosniff",
    },
  });
}

function methodNotAllowed(allow: string): Response {
  return new Response("Method not allowed", { status: 405, headers: { allow } });
}


function writeDiagnostic(message: string): void {
  process.stderr.write(`[tinycloud-mcp-http] ${message}\n`);
}

/** tenant state root -> how to end each response still streaming for it. */
type OpenStreams = Map<string, Set<() => void>>;

/**
 * Run an authenticated request as a tenant-fenced scope that lasts until its response body ends, so an account
 * erase waits for it, and a request that arrives while the tenant is being erased is turned away to retry.
 * A body that is still streaming is listed in `streams`, so closing the tenant can end it.
 */
async function withTenantLease(
  root: string,
  run: () => Promise<Response>,
  streams: OpenStreams = new Map(),
  lifetime?: AbortSignal,
  watch?: () => () => void,
): Promise<Response> {
  const lease = tenantFence.open();
  let handedOver = false;
  try {
    return await lease.run(async () => {
      try {
        tenantFence.touch(root);
      } catch (error) {
        if (error instanceof TenantFencedError) return json({ error: "This account is being erased. Try again shortly." }, 503);
        throw error;
      }
      if (lifetime?.aborted) return json({ error: "This connection has ended." }, 401);
      const response = await run();
      if (response.body === null) return response;
      const streaming = response.headers.get("content-type")?.startsWith("text/event-stream");
      let unwatch = streaming && !lifetime?.aborted ? watch?.() : undefined;
      handedOver = true;
      const reader = response.body.getReader();
      const open = streams.get(root) ?? new Set();
      const finish = (): void => {
        unwatch?.();
        unwatch = undefined;
        lease.close();
        open.delete(end);
        lifetime?.removeEventListener("abort", end);
        if (open.size === 0 && streams.get(root) === open) streams.delete(root);
      };
      // Ending the source ends the pending read below, which closes the response like any other end.
      const end = (): void => {
        finish();
        void reader.cancel().catch(() => undefined);
      };
      open.add(end);
      streams.set(root, open);
      if (lifetime?.aborted) end();
      else lifetime?.addEventListener("abort", end, { once: true });
      const body = new ReadableStream<Uint8Array>({
        async pull(controller) {
          try {
            const { done, value } = await reader.read();
            if (done || lifetime?.aborted) {
              controller.close();
              finish();
            } else {
              controller.enqueue(value);
            }
          } catch (error) {
            if (lifetime?.aborted) controller.close();
            else controller.error(error);
            finish();
          }
        },
        async cancel(reason) {
          finish();
          await reader.cancel(reason);
        },
      }, lifetime === undefined ? undefined : { highWaterMark: 0 });
      return new Response(body, { status: response.status, statusText: response.statusText, headers: response.headers });
    });
  } finally {
    if (!handedOver) lease.close();
  }
}
