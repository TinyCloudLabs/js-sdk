/**
 * TinyCloud App Manifest
 *
 * A declarative description of an app's identity and the capabilities it
 * needs. The manifest drives the SIWE recap at sign-in time, enabling a
 * single wallet prompt that covers the app's own permissions plus any
 * pre-declared delegations.
 *
 * The SDK does NOT fetch external manifests. Apps compose their own manifest
 * (optionally including backend or agent addenda) before handing it to the
 * SDK.
 *
 * Canonical spec: `.claude/specs/manifest.md`.
 *
 * @packageDocumentation
 */

import ms from "ms";
import { ACCOUNT_MANIFEST_PERMISSIONS, BIOMETRICS_VOICEPRINT_KEY_PATH } from "@tinycloud/bootstrap";
import { isReservedSecretSpaceKeyPath, resolveSecretPath, SECRET_NAME_RE, parseNetworkId, parseSecretCatalogKey } from "@tinycloud/sdk-services";
import { formatKeyResource, parseEncryptionResource } from "@tinycloud/sdk-services/encryption/resource";
import {
  splitManifestBiometrics,
  type BiometricsGrantRequestV1,
  type ManifestBiometrics,
} from "./biometrics-grant";

// ---------------------------------------------------------------------------
// Public types
// ---------------------------------------------------------------------------

/**
 * A single permission entry inside a manifest. This is the shape apps write
 * in their `manifest.json` and the shape we compare against when performing
 * the capability-subset derivability check in the delegation flow.
 *
 * `service` uses the long form (e.g. `"tinycloud.kv"`, `"tinycloud.sql"`).
 * `"tinycloud.vault"` is an SDK-only shorthand that expands to the KV
 * resources the vault service uses; it is never encoded as a recap service.
 */
export interface PermissionEntry {
  /** Service namespace, e.g. "tinycloud.kv", "tinycloud.sql", "tinycloud.duckdb", "tinycloud.capabilities". */
  service: string;
  /** Space name or full space URI. Defaults to "applications" inside manifests. */
  space?: string;
  /**
   * Service-specific path.
   * - tinycloud.kv: hierarchical prefix. "/" = all, "foo/" = prefix match, "foo" = exact key
   * - tinycloud.sql: database name/file (e.g. "data.sqlite") or "/" for all
   * - tinycloud.duckdb: database name/file
   * - tinycloud.capabilities: capability key URI or "/" for all
   */
  path: string;
  /**
   * Short action names (e.g. "get", "put", "read", "schema"). The SDK expands
   * these to full URNs (e.g. `tinycloud.kv/get`) during resolution.
   * Already-expanded URNs are passed through unchanged.
   */
  actions: string[];
  /** Exact ReCap caveat branches when this authority came from a signed ReCap. */
  caveats?: Record<string, unknown>[];
  /** When true, the manifest prefix is NOT prepended to `path`. Default false. */
  skipPrefix?: boolean;
  /** Per-entry expiry override, ms-format. */
  expiry?: string;
  /** User/agent-facing context for why this permission is requested. */
  description?: string;
}

export type ManifestSecretActions =
  | true
  | string
  | string[]
  | {
      /** Actual vault secret name. Defaults to the manifest object key. */
      name?: string;
      /** Optional scoped secret namespace. Omit for global secrets. */
      scope?: string;
      actions?: string | string[];
      expiry?: string;
      description?: string;
    };

export type ManifestKeyAbility = "key.create" | "decrypt" | "key.block" | "key.unblock";

export type ManifestKeyDeclaration =
  | { path: string; abilities: ManifestKeyAbility[] }
  | { prefix: string; abilities: ManifestKeyAbility[] };

/**
 * The valid values for `Manifest.defaults`.
 *
 * - `false` → no auto-included permissions
 * - `true` → standard tier (KV + SQL read/write + capabilities:read)
 * - `"admin"` → standard + SQL schema
 * - `"all"` → everything the SDK supports (including DuckDB)
 *
 * Unknown string values silently fall back to `true`. Values are normalized
 * (lowercase + trim) before matching.
 */
export type ManifestDefaults = boolean | "admin" | "all";

/**
 * Agent-readable app knowledge bundle pointer.
 *
 * - `true` means the default root: `knowledge/index.md`
 * - string values must point at a markdown root under `knowledge/`
 */
export type ManifestKnowledge = true | string;

/** Default root used when `manifest.knowledge === true`. */
export const DEFAULT_KNOWLEDGE_ROOT = "knowledge/index.md";

/**
 * A recommended public HTTPS doc or agent skill pointer declared in a manifest.
 * Metadata only; never creates capabilities.
 */
export interface ManifestDoc {
  /** Public HTTPS URL to a markdown doc or agent skill. */
  url: string;
  /** Optional short title describing the doc or skill. */
  title?: string;
  /** Optional plain-English note on when an agent should read this doc. */
  description?: string;
}

/** Shorthand URL string or structured entry in `manifest.docs`. */
export type ManifestDocPointer = string | ManifestDoc;

/** Normalized public HTTPS doc or skill pointer returned by {@link resolveManifestDocs}. */
export interface ResolvedManifestDoc {
  url: string;
  title?: string;
  description?: string;
}

export const MAX_MANIFEST_DOCS = 16;
export const MAX_MANIFEST_DOC_URL_LENGTH = 2048;
export const MAX_MANIFEST_DOC_TEXT_LENGTH = 280;

/**
 * The raw manifest shape an app declares. See `.claude/specs/manifest.md`.
 */
export interface Manifest {
  /** Schema version. Optional, defaults to 1. */
  manifest_version?: 1;
  /** Application identifier / namespace prefix. Required. */
  app_id: string;
  /** App key namespace when it differs from app_id. */
  keys_app_id?: string;
  /** Display name. Required. */
  name: string;
  /** Description of what the app or delegate does. Optional. */
  description?: string;
  /** DID of this manifest's delegate target. Optional. Required only for delegation materialization. */
  did?: string;
  /** URL to app icon. Optional. */
  icon?: string;
  /** App version string. Optional. */
  appVersion?: string;
  /** Default expiry for permissions. ms-format ("7d", "2h", "1y"). Default "7d". */
  expiry?: string;
  /** Space name or full space URI. Optional, defaults to "applications". */
  space?: string;
  /**
   * Path prefix auto-prepended to permission paths. Optional, defaults to
   * `app_id`. Set to `""` to disable entirely. Individual permissions can opt
   * out with `skipPrefix: true`.
   */
  prefix?: string;
  /**
   * Default permission set to auto-include. Optional, defaults to `true`.
   * See {@link ManifestDefaults}.
   */
  defaults?: ManifestDefaults | string;
  /** Whether to include the public-space companion delegation. Default `true`. */
  includePublicSpace?: boolean;
  /** Agent-readable knowledge bundle root. `true` means `knowledge/index.md`. */
  knowledge?: ManifestKnowledge;
  /** Public HTTPS agent documentation or skill pointers. Metadata only; never creates capabilities. */
  docs?: ManifestDocPointer[];
  /**
   * Additional permissions beyond the defaults. Use for cross-space access,
   * DuckDB (opt-in), or `skipPrefix: true` entries.
   */
  permissions?: PermissionEntry[];
  /**
   * Secret name shorthand. Entries resolve to encrypted vault KV resources in
   * the `secrets` space.
   */
  secrets?: Record<string, ManifestSecretActions>;
  /** Named keys on the app's default encryption network. */
  keys?: ManifestKeyDeclaration[];
  /**
   * Ask OpenKey for a voiceprint biometrics grant in the sign-in approval.
   * Never part of the sign-in ReCap: biometric permission entries are pulled
   * out of `permissions` and merged into `actions` here. See
   * {@link validateManifestBiometrics}.
   */
  biometrics?: ManifestBiometrics;
}

/**
 * A resolved permission entry with fully-expanded paths and action URNs.
 * This is the shape the delegation flow compares against parsed recap
 * capabilities, and the shape the session-key delegation path actually uses.
 */
export interface ResourceCapability {
  /** Long-form service, e.g. "tinycloud.kv". */
  service: string;
  /** Space name or URI. Short names are resolved to full SpaceIds at sign-in time. */
  space: string;
  /** Path with the manifest prefix applied (or skipped per `skipPrefix`). */
  path: string;
  /** Full-URN actions, e.g. ["tinycloud.kv/get", "tinycloud.kv/put"]. */
  actions: string[];
  /** Per-entry expiry override in milliseconds. */
  expiryMs?: number;
  /** User/agent-facing context copied from the source permission entry. */
  description?: string;
}

/**
 * A resolved delegation entry with fully-expanded permissions.
 */
export interface ResolvedDelegate {
  /** DID of the delegate. */
  did: string;
  /** Informational display name. Optional. */
  name?: string;
  /** Expiry in milliseconds (per-delegation > manifest default > 7 days). */
  expiryMs: number;
  /** Fully resolved permissions. */
  permissions: ResourceCapability[];
}

/**
 * The output of {@link resolveManifest}: a fully-expanded capability set
 * ready to drive the SIWE recap.
 */
export interface ResolvedCapabilities {
  /** Application identifier copied from manifest.app_id. */
  app_id: string;
  /** Delegate DID copied from manifest.did, when present. */
  did?: string;
  /** Effective default space for this manifest. */
  space: string;
  /** All session-key resources with paths fully resolved (prefix applied). */
  resources: ResourceCapability[];
  /** Default expiry for the session, in milliseconds. */
  expiryMs: number;
  /** Whether to include the public-space companion. */
  includePublicSpace: boolean;
  /** Delegate targets derived from manifests that declare `did`. */
  additionalDelegates: ResolvedDelegate[];
  /** The validated biometrics grant request, when the manifest asks for one. Never in `resources`. */
  biometrics?: BiometricsGrantRequestV1;
}

export interface ManifestRegistryRecord {
  /** KV key inside the account space. */
  key: string;
  /** App id this record describes. */
  app_id: string;
  /** Latest manifest payloads composed for this app id. */
  manifests: Manifest[];
}

export interface ComposeManifestOptions {
  /** Include implicit space-level capabilities reads. Default true. Explicit entries are always preserved. */
  includeImplicitCapabilitiesRead?: boolean;
  /** Include implicit account-space registry permissions. Default true. */
  includeAccountRegistryPermissions?: boolean;
  /**
   * The signed-in owner (`did:pkh:eip155:<chain>:<address>`). When set, each `secrets` entry that reads its secret
   * also asks decrypt on that secret's own key on the owner's `default` network, so one approval covers the read.
   */
  ownerDid?: string;
}

export interface ComposedManifestRequest {
  /** Validated manifests that were composed. */
  manifests: Manifest[];
  /** Full permission union requested from the user in one SIWE. */
  resources: ResourceCapability[];
  /** Delegations that can be materialized after sign-in. */
  delegationTargets: ResolvedDelegate[];
  /** Account-space registry records to write after successful sign-in. */
  registryRecords: ManifestRegistryRecord[];
  /** Effective session expiry, using the longest composed manifest expiry. */
  expiryMs: number;
  /** Whether to include the public-space companion behavior. */
  includePublicSpace: boolean;
  /** The biometrics grant request sent to OpenKey beside the SIWE, when a manifest asks for one. */
  biometrics?: BiometricsGrantRequestV1;
}

/**
 * Thrown when the manifest fails validation (missing id/name, bad expiry,
 * empty actions on a permission, etc).
 */
export class ManifestValidationError extends Error {
  constructor(message: string) {
    super(`Manifest validation failed: ${message}`);
    this.name = "ManifestValidationError";
  }
}

/**
 * The token an app writes in `permissions[].path` of a manifest it publishes at
 * `/.well-known/openkey-manifest.json` where the path carries the signed-in
 * owner, for example `urn:tinycloud:encryption:{owner}:default`. The digest OpenKey
 * checks covers the manifest with the token in place; the SDK replaces it with the
 * owner's `did:pkh:eip155:<chain>:<EIP-55 address>` only when it composes the request.
 */
export const MANIFEST_OWNER_PLACEHOLDER = "{owner}";

/** Where the token sits when it is in a place that is not a path (a string value or an object key), else undefined. */
function ownerTokenPlace(value: unknown): string | undefined {
  if (typeof value === "string") {
    return value.includes(MANIFEST_OWNER_PLACEHOLDER) ? "a string value" : undefined;
  }
  if (Array.isArray(value)) {
    for (const item of value) {
      const found = ownerTokenPlace(item);
      if (found !== undefined) return found;
    }
    return undefined;
  }
  if (value !== null && typeof value === "object") {
    for (const [key, item] of Object.entries(value)) {
      if (key.includes(MANIFEST_OWNER_PLACEHOLDER)) return "an object key";
      const found = ownerTokenPlace(item);
      if (found !== undefined) return found;
    }
  }
  return undefined;
}

/**
 * True when the manifest holds {@link MANIFEST_OWNER_PLACEHOLDER} anywhere: in a path, a
 * value or an object key. {@link resolveManifestOwner} then decides whether the place is allowed.
 */
export function manifestUsesOwnerPlaceholder(manifest: Manifest): boolean {
  return JSON.stringify(manifest).includes(MANIFEST_OWNER_PLACEHOLDER);
}

/**
 * The manifest with {@link MANIFEST_OWNER_PLACEHOLDER} replaced by `ownerDid` in every
 * `permissions[].path`. A manifest without the token comes back as the same object.
 * The token anywhere else (another value, an object key, an additional delegate's
 * permissions) throws: OpenKey refuses such a manifest too, so the sign-in fails here, early.
 */
export function resolveManifestOwner(manifest: Manifest, ownerDid: string): Manifest {
  const { permissions, ...rest } = manifest;
  const elsewhere = ownerTokenPlace(rest);
  if (elsewhere !== undefined) {
    throw new ManifestValidationError(`${MANIFEST_OWNER_PLACEHOLDER} is only allowed in permissions[].path, found in ${elsewhere}`);
  }
  if (permissions === undefined) return manifest;
  for (const entry of permissions) {
    const found = ownerTokenPlace({ ...entry, path: "" });
    if (found !== undefined) {
      throw new ManifestValidationError(`${MANIFEST_OWNER_PLACEHOLDER} is only allowed in permissions[].path, found in ${found}`);
    }
  }
  if (!permissions.some((entry) => entry.path.includes(MANIFEST_OWNER_PLACEHOLDER))) return manifest;
  return {
    ...manifest,
    permissions: permissions.map((entry) => ({ ...entry, path: entry.path.split(MANIFEST_OWNER_PLACEHOLDER).join(ownerDid) })),
  };
}

// ---------------------------------------------------------------------------
// Constants
// ---------------------------------------------------------------------------

/**
 * Default expiry when neither the manifest, delegation, nor permission
 * specifies one. APP tier — see `expiry.ts`. 7 days.
 *
 * Kept as an ms-format string because the manifest schema stores expiry
 * as a string and the parser is shared between this default and
 * caller-provided values; converting `EXPIRY.APP_MS` back to a string
 * here would duplicate that same `7d` literal in another form.
 */
export const DEFAULT_EXPIRY = "7d";

/**
 * Default `defaults` value when the manifest omits it. Spec: standard tier.
 */
export const DEFAULT_DEFAULTS: ManifestDefaults = true;

/** Default manifest schema version. */
export const DEFAULT_MANIFEST_VERSION = 1;

/** Default space for manifest-declared app data. */
export const DEFAULT_MANIFEST_SPACE = "applications";

/** Account-space name used for installed-application registry records. */
export const ACCOUNT_REGISTRY_SPACE = "account";

/** Account-space KV prefix used for installed-application registry records. */
export const ACCOUNT_REGISTRY_PATH = "applications/";

export const SECRETS_SPACE = "secrets";

/** SDK-only permission service for encrypted vault resources. */
export const VAULT_PERMISSION_SERVICE = "tinycloud.vault";

type VaultKVBase = "vault";

interface VaultActionExpansion {
  bases: readonly VaultKVBase[];
  action: string;
}

/**
 * Known services and their short-form (recap URI) names. The TinyCloud
 * node encodes the recap resource URI with the short service name, while
 * action URNs and manifest entries use the long `tinycloud.<short>` form.
 * This table is the canonical bridge between the two.
 */
export const SERVICE_SHORT_TO_LONG: Readonly<Record<string, string>> =
  Object.freeze({
    kv: "tinycloud.kv",
    space: "tinycloud.space",
    sql: "tinycloud.sql",
    duckdb: "tinycloud.duckdb",
    capabilities: "tinycloud.capabilities",
    hooks: "tinycloud.hooks",
    encryption: "tinycloud.encryption",
    delegation: "tinycloud.delegation",
  });

/**
 * Manifest service identifier for TinyCloud encryption network grants.
 *
 * Encryption permissions live on a network id URN
 * (`urn:tinycloud:encryption:<ownerDid>:<network>`), not on a space.
 * The `path` field is the literal networkId; `actions` are
 * `["decrypt"]` (expanded to `["tinycloud.encryption/decrypt"]`).
 *
 * Apps should omit `space` for encryption permissions. The SDK may emit
 * an internal `"encryption"` compatibility label after expansion so the
 * older `PermissionEntry`/`ResourceCapability` shape can still carry the
 * raw network URN through subset checks.
 */
export const ENCRYPTION_PERMISSION_SERVICE = "tinycloud.encryption";

/** Synthetic space label used by encryption manifest entries. */
export const ENCRYPTION_MANIFEST_SPACE = "encryption";

/**
 * Inverse of {@link SERVICE_SHORT_TO_LONG}.
 */
export const SERVICE_LONG_TO_SHORT: Readonly<Record<string, string>> =
  Object.freeze(
    Object.fromEntries(
      Object.entries(SERVICE_SHORT_TO_LONG).map(([s, l]) => [l, s]),
    ),
  );

/**
 * Default permission entries for the `true` / standard tier.
 *
 * `tinycloud.capabilities/read` is added separately for every requested
 * space, without the app path prefix. That keeps capability introspection
 * space-scoped instead of app-data scoped.
 */
const DEFAULT_STANDARD_ENTRIES: readonly PermissionEntry[] = [
  {
    service: "tinycloud.kv",
    space: DEFAULT_MANIFEST_SPACE,
    path: "/",
    actions: ["get", "put", "del", "list", "metadata"],
  },
  {
    service: "tinycloud.sql",
    space: DEFAULT_MANIFEST_SPACE,
    path: "/",
    actions: ["read", "write"],
  },
];

/**
 * Default permission entries for the `"admin"` tier: standard + sql/schema.
 */
const DEFAULT_ADMIN_ENTRIES: readonly PermissionEntry[] = [
  {
    service: "tinycloud.kv",
    space: DEFAULT_MANIFEST_SPACE,
    path: "/",
    actions: ["get", "put", "del", "list", "metadata"],
  },
  {
    service: "tinycloud.sql",
    space: DEFAULT_MANIFEST_SPACE,
    path: "/",
    actions: ["read", "write", "schema"],
  },
];

/**
 * Default permission entries for the `"all"` tier: admin + DuckDB.
 *
 * DuckDB is opt-in and only appears in this tier or in explicit manifest
 * `permissions` entries.
 */
const DEFAULT_ALL_ENTRIES: readonly PermissionEntry[] = [
  {
    service: "tinycloud.kv",
    space: DEFAULT_MANIFEST_SPACE,
    path: "/",
    actions: ["get", "put", "del", "list", "metadata"],
  },
  {
    service: "tinycloud.sql",
    space: DEFAULT_MANIFEST_SPACE,
    path: "/",
    actions: ["read", "write", "schema"],
  },
  {
    service: "tinycloud.duckdb",
    space: DEFAULT_MANIFEST_SPACE,
    path: "/",
    actions: ["read", "write"],
  },
];

// ---------------------------------------------------------------------------
// Public API
// ---------------------------------------------------------------------------

/**
 * Parse an ms-format duration string (e.g. "30d", "2h", "1y") into
 * milliseconds.
 *
 * @throws {ManifestValidationError} on empty string, non-string input, or
 * any input `ms()` cannot parse.
 */
export function parseExpiry(duration: string): number {
  if (typeof duration !== "string" || duration.length === 0) {
    throw new ManifestValidationError(
      `expiry must be a non-empty duration string (got ${JSON.stringify(duration)})`,
    );
  }
  // `ms` returns `undefined` for unparseable input and can return a number
  // or a string depending on the call signature; cast explicitly.
  const parsed = (ms as unknown as (v: string) => number | undefined)(duration);
  if (typeof parsed !== "number" || !Number.isFinite(parsed) || parsed <= 0) {
    throw new ManifestValidationError(
      `invalid expiry duration: ${JSON.stringify(duration)}`,
    );
  }
  return parsed;
}

/**
 * Expand a list of action short names (or already-expanded URNs) into full
 * ability URNs of the form `<service>/<action>`.
 *
 * Examples:
 *   `expandActionShortNames("tinycloud.kv", ["get", "put"])`
 *     → `["tinycloud.kv/get", "tinycloud.kv/put"]`
 *   `expandActionShortNames("tinycloud.kv", ["tinycloud.kv/get"])`
 *     → `["tinycloud.kv/get"]` (passed through unchanged)
 */
export function expandActionShortNames(
  service: string,
  actions: readonly string[],
): string[] {
  return actions.map((a) => {
    if (a.includes("/")) {
      // Already a full URN — pass through.
      return a;
    }
    return `${service}/${a}`;
  });
}

/**
 * Expand SDK virtual permission services into concrete recap-capable services.
 *
 * Today this handles `"tinycloud.vault"`, which is backed by inline
 * network-encrypted KV records:
 * - read/get: `vault/<path>` with `tinycloud.kv/get`
 * - write/put: `vault/<path>` with `tinycloud.kv/put`
 * - delete/del: `vault/<path>` with `tinycloud.kv/del`
 * - list: `vault/<path>` with `tinycloud.kv/list`
 * - head: `vault/<path>` with `tinycloud.kv/get`
 * - metadata: `vault/<path>` with `tinycloud.kv/metadata`
 */
export function expandPermissionEntry(entry: PermissionEntry): PermissionEntry[] {
  if (entry.service === ENCRYPTION_PERMISSION_SERVICE) {
    return expandEncryptionPermissionEntry(entry);
  }
  if (entry.service !== VAULT_PERMISSION_SERVICE) {
    return [
      {
        ...entry,
        actions: expandActionShortNames(entry.service, entry.actions),
      },
    ];
  }

  return expandVaultPermissionEntry(entry);
}

/**
 * Expand a `tinycloud.encryption` manifest entry.
 *
 * - `path` MUST be a networkId URN (`urn:tinycloud:encryption:...`),
 *   except the default network's `share/` decrypt prefix and the exact
 *   per-secret keys (see {@link expandSecretKeyPermissionEntry}).
 *   The manifest prefix is always skipped — network ids are top-level
 *   owner-scoped resources, not space-scoped paths.
 * - `actions` must be `decrypt`, `network.create`, or `network.revoke`
 *   (or their already-expanded `tinycloud.encryption/*` forms).
 *
 * The returned entry uses an internal `space = "encryption"` compatibility
 * label so old manifest grouping code does not collapse it into the app's
 * data space, and `skipPrefix` is forced to `true` so the prefix application
 * step is a no-op.
 */
function expandEncryptionPermissionEntry(
  entry: PermissionEntry,
): PermissionEntry[] {
  if (
    typeof entry.path !== "string" ||
    !entry.path.startsWith("urn:tinycloud:encryption:")
  ) {
    throw new ManifestValidationError(
      `tinycloud.encryption entries require path to be a networkId URN ` +
        `(got ${JSON.stringify(entry.path)})`,
    );
  }
  const sharePrefix = entry.path.endsWith("/share/");
  const slash = entry.path.indexOf("/");
  if (slash !== -1 && !sharePrefix) {
    return [expandSecretKeyPermissionEntry(entry, entry.path.slice(0, slash), entry.path.slice(slash + 1))];
  }
  try {
    const network = parseNetworkId(sharePrefix ? entry.path.slice(0, -"/share/".length) : entry.path);
    if (sharePrefix && network.name !== "default") throw new Error("share prefix requires default network");
  } catch {
    throw new ManifestValidationError("tinycloud.encryption entries require a valid networkId URN");
  }
  const normalizedActions: string[] = [];
  for (const action of entry.actions) {
    if (action === "decrypt" || action === "tinycloud.encryption/decrypt") {
      normalizedActions.push("tinycloud.encryption/decrypt");
      continue;
    }
    if (
      action === "network.create" ||
      action === "tinycloud.encryption/network.create"
    ) {
      normalizedActions.push("tinycloud.encryption/network.create");
      continue;
    }
    if (
      action === "network.revoke" ||
      action === "tinycloud.encryption/network.revoke"
    ) {
      normalizedActions.push("tinycloud.encryption/network.revoke");
      continue;
    }
    if (action.includes("/")) {
      throw new ManifestValidationError(
        `unknown encryption action ${JSON.stringify(action)}; expected decrypt, network.create, or network.revoke`,
      );
    }
    throw new ManifestValidationError(
      `unknown encryption action ${JSON.stringify(action)}; expected decrypt, network.create, or network.revoke`,
    );
  }
  // Dedupe while preserving order
  const dedupedActions: string[] = [];
  const seen = new Set<string>();
  for (const a of normalizedActions) {
    if (!seen.has(a)) {
      dedupedActions.push(a);
      seen.add(a);
    }
  }
  if (sharePrefix && dedupedActions.some((action) => action !== "tinycloud.encryption/decrypt")) {
    throw new ManifestValidationError("share prefix only supports decrypt");
  }
  // Encryption resources are network-scoped, not space-scoped. We
  // always emit the synthetic "encryption" space label so manifest
  // grouping can deal with it uniformly without collapsing the
  // networkId URN into an app data space.
  return [
    {
      service: ENCRYPTION_PERMISSION_SERVICE,
      space: ENCRYPTION_MANIFEST_SPACE,
      path: entry.path,
      actions: dedupedActions,
      skipPrefix: true,
      ...(entry.expiry !== undefined ? { expiry: entry.expiry } : {}),
      ...(entry.description !== undefined
        ? { description: entry.description }
        : {}),
    },
  ];
}

/** The lower-cased secret name a key path ends in (secret names are at most 64 characters). */
const SECRET_KEY_NAME_SEGMENT = /^[a-z][a-z0-9_]{0,63}$/;

/**
 * Whether `keyPath` is the key of exactly one secret: `secrets/<lower NAME>`
 * or `secrets/scoped/<scope>/<lower NAME>`, the secret's catalog key with its
 * name lower-cased. A name or scope over 64 characters has no key of its own.
 */
export function isSecretKeyPath(keyPath: string): boolean {
  const segments = keyPath.split("/");
  const name = segments[segments.length - 1]!;
  if (segments.length < 2 || segments[0] !== "secrets" || !SECRET_KEY_NAME_SEGMENT.test(name)) return false;
  if (segments.some((segment) => segment.length > 64)) return false;
  return parseSecretCatalogKey([...segments.slice(1, -1), name.toUpperCase()].join("/")) !== undefined;
}

/**
 * Expand decrypt and/or key.create on exactly one secret's key, the reserved
 * bot-history key, or the reserved biometrics voiceprint key on the owner's
 * `default` network. Every other named key or prefix is refused. The resource
 * uses the owner's EIP-55 spelling required for a key ID.
 */
function expandSecretKeyPermissionEntry(
  entry: PermissionEntry,
  networkUrn: string,
  keyPath: string,
): PermissionEntry {
  if (
    !isReservedSecretSpaceKeyPath(keyPath) &&
    !isSecretKeyPath(keyPath) &&
    keyPath !== BIOMETRICS_VOICEPRINT_KEY_PATH
  ) {
    if (keyPath === "secrets" || keyPath.startsWith("secrets/")) {
      throw new ManifestValidationError(
        "secret keys must be exact: secrets/<name> or secrets/scoped/<scope>/<name>, with the name in lower case",
      );
    }
    if (keyPath === "biometrics" || keyPath.startsWith("biometrics/")) {
      throw new ManifestValidationError(
        `biometrics key must be exact: ${BIOMETRICS_VOICEPRINT_KEY_PATH}`,
      );
    }
    throw new ManifestValidationError("named keys go in manifest.keys");
  }
  let resource: string;
  try {
    const network = parseEncryptionResource(networkUrn);
    if (network.kind !== "network" || network.network !== "default") throw new Error("not the default network");
    resource = formatKeyResource(network.networkId, keyPath);
  } catch {
    throw new ManifestValidationError("secret key entries require the owner's default network");
  }
  const actions: string[] = [];
  for (const action of entry.actions) {
    const full = action.startsWith("tinycloud.encryption/") ? action : `tinycloud.encryption/${action}`;
    if (full !== "tinycloud.encryption/decrypt" && full !== "tinycloud.encryption/key.create") {
      throw new ManifestValidationError(
        `unknown secret key action ${JSON.stringify(action)}; expected decrypt or key.create`,
      );
    }
    if (!actions.includes(full)) actions.push(full);
  }
  if (actions.length === 0) {
    throw new ManifestValidationError("secret key entries need decrypt or key.create");
  }
  return {
    service: ENCRYPTION_PERMISSION_SERVICE,
    space: ENCRYPTION_MANIFEST_SPACE,
    path: resource,
    actions,
    skipPrefix: true,
    ...(entry.expiry !== undefined ? { expiry: entry.expiry } : {}),
    ...(entry.description !== undefined ? { description: entry.description } : {}),
  };
}

/**
 * Expand a list of permission entries using {@link expandPermissionEntry}.
 */
export function expandPermissionEntries(
  entries: readonly PermissionEntry[],
): PermissionEntry[] {
  return entries.flatMap(expandPermissionEntry);
}

/** Expand exact named-key decrypt entries for child delegations only. */
export function expandDelegationPermissionEntries(
  entries: readonly PermissionEntry[],
): PermissionEntry[] {
  return entries.flatMap((entry) => {
    if (entry.service !== ENCRYPTION_PERMISSION_SERVICE ||
      typeof entry.path !== "string" || !entry.path.includes("/")) {
      return expandPermissionEntry(entry);
    }
    let resource;
    try {
      resource = parseEncryptionResource(entry.path);
    } catch {
      throw new ManifestValidationError("delegation requires a canonical exact named-key resource");
    }
    if (resource.kind !== "key" || !Array.isArray(entry.actions) || entry.actions.length === 0 ||
      entry.actions.some((action) => action !== "decrypt" && action !== "tinycloud.encryption/decrypt")) {
      throw new ManifestValidationError("named-key delegation requires an exact key and decrypt only");
    }
    // Under `secrets`, only one secret's own key: never the bare `secrets` key,
    // which screens read as every secret (TC-3801).
    if ((resource.path === "secrets" || resource.path.startsWith("secrets/")) && !isSecretKeyPath(resource.path)) {
      throw new ManifestValidationError(
        "secret keys must be exact: secrets/<name> or secrets/scoped/<scope>/<name>, with the name in lower case",
      );
    }
    if (resource.path === "biometrics" || resource.path.startsWith("biometrics/")) {
      if (resource.network !== "default") {
        throw new ManifestValidationError(
          "biometrics key entries require the owner's default network",
        );
      }
      if (resource.path !== BIOMETRICS_VOICEPRINT_KEY_PATH) {
        throw new ManifestValidationError(
          `biometrics key must be exact: ${BIOMETRICS_VOICEPRINT_KEY_PATH}`,
        );
      }
    }
    return [{
      ...entry,
      space: ENCRYPTION_MANIFEST_SPACE,
      path: `${resource.networkId}/${resource.path}`,
      actions: ["tinycloud.encryption/decrypt"],
      skipPrefix: true,
    }];
  });
}

/**
 * Apply the manifest prefix to a permission path per the spec rules.
 *
 * - `skipPrefix: true` → path is returned as-is
 * - `prefix === ""` → path is returned as-is
 * - path starts with "/" → `prefix + path`  (e.g. "com.listen.app" + "/" → "com.listen.app/")
 * - otherwise → `prefix + "/" + path`  (e.g. "com.listen.app" + "data.sqlite" → "com.listen.app/data.sqlite")
 */
export function applyPrefix(
  prefix: string,
  path: string,
  skipPrefix: boolean,
): string {
  if (skipPrefix) {
    return path;
  }
  if (prefix === "") {
    return path;
  }
  if (path.startsWith("/")) {
    return `${prefix}${path}`;
  }
  return `${prefix}/${path}`;
}

/**
 * Fetch and parse a manifest from a URL (browser) or file path (node).
 * The runtime decides the fetch strategy via `globalThis.fetch`; this is
 * platform-agnostic. Callers that want custom loading should JSON.parse a
 * Manifest themselves and skip this helper.
 *
 * @throws if the fetch fails, the JSON is invalid, or the manifest fails
 * validation.
 */
export async function loadManifest(url: string): Promise<Manifest> {
  const fetchFn: typeof fetch | undefined = (
    globalThis as { fetch?: typeof fetch }
  ).fetch;
  if (typeof fetchFn !== "function") {
    throw new ManifestValidationError(
      "loadManifest requires a global fetch; pass the manifest object directly on runtimes without fetch",
    );
  }
  const res = await fetchFn(url);
  if (!res.ok) {
    throw Object.assign(
      new ManifestValidationError(`failed to fetch manifest from ${url}: HTTP ${res.status}`),
      { status: res.status },
    );
  }
  const json = (await res.json()) as unknown;
  return validateManifest(json);
}

/**
 * Validate a manifest-shaped object and return it strongly-typed.
 * Throws {@link ManifestValidationError} on any hard failure.
 */
export function validateManifest(input: unknown): Manifest {
  if (input === null || typeof input !== "object") {
    throw new ManifestValidationError("manifest must be an object");
  }
  const m = input as Manifest;
  if (
    m.manifest_version !== undefined &&
    m.manifest_version !== DEFAULT_MANIFEST_VERSION
  ) {
    throw new ManifestValidationError(
      `manifest.manifest_version must be ${DEFAULT_MANIFEST_VERSION}`,
    );
  }
  if (typeof m.app_id !== "string" || m.app_id.length === 0) {
    throw new ManifestValidationError(
      "manifest.app_id is required and must be a non-empty string",
    );
  }
  if (typeof m.name !== "string" || m.name.length === 0) {
    throw new ManifestValidationError(
      "manifest.name is required and must be a non-empty string",
    );
  }
  if (
    m.did !== undefined &&
    (typeof m.did !== "string" || m.did.length === 0)
  ) {
    throw new ManifestValidationError(
      "manifest.did must be a non-empty DID string",
    );
  }
  if (
    m.space !== undefined &&
    (typeof m.space !== "string" || m.space.length === 0)
  ) {
    throw new ManifestValidationError(
      "manifest.space must be a non-empty string",
    );
  }
  if (m.expiry !== undefined) {
    // Will throw with a clear error if invalid.
    parseExpiry(m.expiry);
  }
  if (m.knowledge !== undefined) {
    resolveManifestKnowledgeRoot(m.knowledge);
  }
  if (m.docs !== undefined) {
    resolveManifestDocs(m.docs);
  }
  if (m.permissions !== undefined) {
    if (!Array.isArray(m.permissions)) {
      throw new ManifestValidationError(
        "manifest.permissions must be an array",
      );
    }
    m.permissions.forEach((p, i) =>
      validatePermissionEntry(p, `permissions[${i}]`),
    );
  }
  if (m.secrets !== undefined) {
    validateManifestSecrets(m.secrets);
  }
  if (Object.prototype.hasOwnProperty.call(m, "keys_app_id") &&
      (typeof m.keys_app_id !== "string" || !KEY_APP_ID.test(m.keys_app_id))) {
    throw new ManifestValidationError("manifest.keys_app_id is invalid");
  }
  validateManifestKeys(m.keys_app_id ?? m.app_id, m.keys);
  manifestBiometricsSplit(m);
  return m;
}

/** {@link splitManifestBiometrics} with its errors as {@link ManifestValidationError}. */
function manifestBiometricsSplit(manifest: Manifest): ReturnType<typeof splitManifestBiometrics> {
  try {
    return splitManifestBiometrics(manifest);
  } catch (error) {
    throw new ManifestValidationError(error instanceof Error ? error.message : String(error));
  }
}

const KEY_SEGMENT = "[a-z0-9][a-z0-9._-]{0,63}";
const KEY_APP_ID = new RegExp(`^${KEY_SEGMENT}$`);
const KEY_PATH = new RegExp(`^${KEY_SEGMENT}(?:/${KEY_SEGMENT}){2,7}$`);
const KEY_ABILITIES: readonly string[] = ["key.create", "decrypt", "key.block", "key.unblock"];

/** Match OpenKey's manifest key declaration grammar without echoing input. */
function validateManifestKeys(appId: string, keys: unknown): void {
  if (keys === undefined) return;
  if (!Array.isArray(keys) || keys.length > 32) {
    throw new ManifestValidationError("manifest.keys must contain at most 32 entries");
  }
  if (keys.length === 0) return;
  if (!KEY_APP_ID.test(appId)) {
    throw new ManifestValidationError("manifest.keys requires a valid app_id");
  }
  const paths = new Set<string>();
  let prefixSeen = false;
  for (const [index, value] of keys.entries()) {
    const label = `manifest.keys[${index}]`;
    if (value === null || typeof value !== "object" || Array.isArray(value)) {
      throw new ManifestValidationError(`${label} must be an object`);
    }
    const entry = value as Record<string, unknown>;
    const fields = Object.keys(entry);
    const hasPath = Object.prototype.hasOwnProperty.call(entry, "path");
    const hasPrefix = Object.prototype.hasOwnProperty.call(entry, "prefix");
    if (hasPath === hasPrefix || fields.some((field) => !["path", "prefix", "abilities"].includes(field))) {
      throw new ManifestValidationError(`${label} must have one path or prefix and abilities`);
    }
    if (!Array.isArray(entry.abilities) || entry.abilities.length === 0 ||
        new Set(entry.abilities).size !== entry.abilities.length ||
        entry.abilities.some((ability) => typeof ability !== "string" || !KEY_ABILITIES.includes(ability))) {
      throw new ManifestValidationError(`${label}.abilities is invalid`);
    }
    if (hasPath) {
      const path = entry.path;
      if (typeof path !== "string" || path.length > 255 || !KEY_PATH.test(path) ||
          !path.startsWith(`apps/${appId}/`) || paths.has(path)) {
        throw new ManifestValidationError(`${label}.path is invalid`);
      }
      paths.add(path);
    } else {
      if (entry.prefix !== `apps/${appId}/` || prefixSeen) {
        throw new ManifestValidationError(`${label}.prefix is invalid`);
      }
      prefixSeen = true;
    }
  }
}

/**
 * Resolve a manifest knowledge pointer to its root markdown file.
 *
 * This is metadata only; app knowledge does not create capabilities.
 */
export function resolveManifestKnowledgeRoot(
  knowledge: Manifest["knowledge"] | undefined,
): string | undefined {
  if (knowledge === undefined) {
    return undefined;
  }
  if (knowledge === true) {
    return DEFAULT_KNOWLEDGE_ROOT;
  }
  if (typeof knowledge !== "string" || knowledge.length === 0) {
    throw new ManifestValidationError(
      "manifest.knowledge must be true or a knowledge/*.md root path",
    );
  }
  if (!/^knowledge\/.+\.md$/.test(knowledge)) {
    throw new ManifestValidationError(
      "manifest.knowledge must be true or a knowledge/*.md root path",
    );
  }
  return knowledge;
}

const MANIFEST_DOC_FORBIDDEN_CHARS_RE =
  /[\u0000-\u001F\u007F-\u009F\u200B-\u200F\u202A-\u202E\u2028\u2029\u2060-\u2069\uFEFF]/;
const MANIFEST_DOC_FORBIDDEN_TEMPLATE_RE = /[{}]|%7[bd]/i;

function validateManifestDocUrl(raw: unknown, label: string): string {
  if (typeof raw !== "string" || raw.length === 0) {
    throw new ManifestValidationError(`${label} must be a non-empty https:// URL`);
  }
  if (raw.length > MAX_MANIFEST_DOC_URL_LENGTH) {
    throw new ManifestValidationError(
      `${label} must be at most ${MAX_MANIFEST_DOC_URL_LENGTH} characters`,
    );
  }
  if (MANIFEST_DOC_FORBIDDEN_CHARS_RE.test(raw)) {
    throw new ManifestValidationError(
      `${label} must not contain control or invisible formatting characters`,
    );
  }
  if (MANIFEST_DOC_FORBIDDEN_TEMPLATE_RE.test(raw)) {
    throw new ManifestValidationError(
      `${label} must not contain template placeholders or braces`,
    );
  }
  if (raw !== raw.trim() || /\s/.test(raw) || !/^https:\/\//i.test(raw)) {
    throw new ManifestValidationError(`${label} must be a valid https:// URL without whitespace`);
  }
  const afterScheme = raw.slice("https://".length);
  const authority = afterScheme.split(/[/?#\\]/, 1)[0] ?? "";
  if (afterScheme.startsWith("/") || afterScheme.startsWith("\\") || authority.length === 0) {
    throw new ManifestValidationError(`${label} must have a valid https:// host`);
  }
  let parsed: URL;
  try {
    parsed = new URL(raw);
  } catch {
    throw new ManifestValidationError(`${label} must be a valid https:// URL`);
  }
  if (parsed.protocol !== "https:") {
    throw new ManifestValidationError(`${label} must use https://`);
  }
  if (parsed.href.length > MAX_MANIFEST_DOC_URL_LENGTH) {
    throw new ManifestValidationError(
      `${label} must be at most ${MAX_MANIFEST_DOC_URL_LENGTH} characters`,
    );
  }
  if (MANIFEST_DOC_FORBIDDEN_TEMPLATE_RE.test(parsed.href)) {
    throw new ManifestValidationError(
      `${label} must not contain template placeholders or braces`,
    );
  }
  if (parsed.username !== "" || parsed.password !== "" || authority.includes("@")) {
    throw new ManifestValidationError(`${label} must not contain embedded credentials`);
  }
  const rawHostname = parsed.hostname.toLowerCase();
  const hostname = rawHostname.endsWith(".") ? rawHostname.slice(0, -1) : rawHostname;
  const labels = hostname.split(".");
  const lastLabel = labels[labels.length - 1] ?? "";
  if (
    hostname.length === 0 ||
    !hostname.includes(".") ||
    hostname === "localhost" ||
    hostname.endsWith(".localhost") ||
    hostname.endsWith(".local") ||
    hostname.endsWith(".internal") ||
    hostname.startsWith("[") ||
    hostname.includes(":") ||
    labels.some((part) => part.length === 0) ||
    /^\d{1,3}(?:\.\d{1,3}){3}$/.test(hostname) ||
    /^\d+$/.test(lastLabel)
  ) {
    throw new ManifestValidationError(`${label} must target a public HTTPS host`);
  }
  return parsed.href;
}

function validateManifestDocText(value: unknown, label: string): string | undefined {
  if (value === undefined) return undefined;
  if (typeof value !== "string") {
    throw new ManifestValidationError(`${label} must be a non-empty string`);
  }
  if (MANIFEST_DOC_FORBIDDEN_CHARS_RE.test(value)) {
    throw new ManifestValidationError(
      `${label} must not contain control or invisible formatting characters`,
    );
  }
  if (MANIFEST_DOC_FORBIDDEN_TEMPLATE_RE.test(value)) {
    throw new ManifestValidationError(
      `${label} must not contain template placeholders or braces`,
    );
  }
  const trimmed = value.trim();
  if (trimmed.length === 0 || value.length > MAX_MANIFEST_DOC_TEXT_LENGTH) {
    throw new ManifestValidationError(
      `${label} must be between 1 and ${MAX_MANIFEST_DOC_TEXT_LENGTH} characters`,
    );
  }
  return trimmed;
}

/**
 * Resolve a manifest's public HTTPS agent documentation or skill pointers.
 *
 * This is metadata only; manifest docs never create capabilities.
 */
export function resolveManifestDocs(
  docs: Manifest["docs"] | undefined,
): ResolvedManifestDoc[] {
  if (docs === undefined) {
    return [];
  }
  if (!Array.isArray(docs)) {
    throw new ManifestValidationError("manifest.docs must be an array");
  }
  if (docs.length > MAX_MANIFEST_DOCS) {
    throw new ManifestValidationError(
      `manifest.docs must contain at most ${MAX_MANIFEST_DOCS} entries`,
    );
  }
  const resolved: ResolvedManifestDoc[] = [];
  const seen = new Set<string>();
  for (const [index, entry] of docs.entries()) {
    const label = `manifest.docs[${index}]`;
    let url: string;
    let title: string | undefined;
    let description: string | undefined;
    if (typeof entry === "string") {
      url = validateManifestDocUrl(entry, label);
    } else if (entry !== null && typeof entry === "object" && !Array.isArray(entry)) {
      const candidate = entry as { url?: unknown; title?: unknown; description?: unknown };
      url = validateManifestDocUrl(candidate.url, `${label}.url`);
      title = validateManifestDocText(candidate.title, `${label}.title`);
      description = validateManifestDocText(candidate.description, `${label}.description`);
    } else {
      throw new ManifestValidationError(
        `${label} must be an https:// URL string or { url, title?, description? }`,
      );
    }
    if (seen.has(url)) continue;
    seen.add(url);
    resolved.push({
      url,
      ...(title !== undefined ? { title } : {}),
      ...(description !== undefined ? { description } : {}),
    });
  }
  return resolved;
}

function validateManifestSecrets(secrets: unknown): void {
  if (secrets === null || typeof secrets !== "object" || Array.isArray(secrets)) {
    throw new ManifestValidationError("manifest.secrets must be an object");
  }

  for (const [name, spec] of Object.entries(secrets)) {
    if (!SECRET_NAME_RE.test(name)) {
      throw new ManifestValidationError(
        `manifest.secrets.${name} must match ${SECRET_NAME_RE.source}`,
      );
    }
    try {
      resolveSecretPath(
        secretNameFromSpec(name, spec as ManifestSecretActions),
        { scope: secretScopeFromSpec(spec as ManifestSecretActions) },
      );
    } catch (error) {
      throw new ManifestValidationError(
        `manifest.secrets.${name}: ${error instanceof Error ? error.message : String(error)}`,
      );
    }
    const actions = secretActionsFromSpec(name, spec as ManifestSecretActions);
    if (actions.length === 0) {
      throw new ManifestValidationError(
        `manifest.secrets.${name} actions must be non-empty`,
      );
    }
    for (const action of actions) {
      if (typeof action !== "string" || action.length === 0) {
        throw new ManifestValidationError(
          `manifest.secrets.${name} actions must be non-empty strings`,
        );
      }
    }
    if (
      spec !== null &&
      typeof spec === "object" &&
      !Array.isArray(spec) &&
      (spec as { expiry?: unknown }).expiry !== undefined
    ) {
      parseExpiry((spec as { expiry: string }).expiry);
    }
  }
}

function validatePermissionEntry(p: unknown, path: string): void {
  if (p === null || typeof p !== "object") {
    throw new ManifestValidationError(`${path} must be an object`);
  }
  const entry = p as PermissionEntry;
  if (typeof entry.service !== "string" || entry.service.length === 0) {
    throw new ManifestValidationError(`${path}.service is required`);
  }
  if (
    entry.space !== undefined &&
    (typeof entry.space !== "string" || entry.space.length === 0)
  ) {
    throw new ManifestValidationError(
      `${path}.space must be a non-empty string`,
    );
  }
  if (typeof entry.path !== "string") {
    throw new ManifestValidationError(
      `${path}.path is required (use "" or "/" for root)`,
    );
  }
  if (!Array.isArray(entry.actions) || entry.actions.length === 0) {
    throw new ManifestValidationError(
      `${path}.actions must be a non-empty array`,
    );
  }
  for (const action of entry.actions) {
    if (typeof action !== "string" || action.length === 0) {
      throw new ManifestValidationError(
        `${path}.actions must contain non-empty strings`,
      );
    }
    if (entry.service === VAULT_PERMISSION_SERVICE) {
      vaultActionExpansion(action);
    }
  }
  if (entry.caveats !== undefined &&
    (!Array.isArray(entry.caveats) || entry.caveats.some((caveat) =>
      caveat === null || typeof caveat !== "object" || Array.isArray(caveat)
    ))
  ) {
    throw new ManifestValidationError(`${path}.caveats must be an array of objects`);
  }
  if (entry.expiry !== undefined) {
    parseExpiry(entry.expiry);
  }
}

/**
 * Normalize a `defaults` value: lowercase + trim, then match against known
 * tiers. Unknown string values silently fall back to `true` (standard).
 * Boolean values pass through.
 */
export function normalizeDefaults(
  value: Manifest["defaults"] | undefined,
): ManifestDefaults {
  if (value === undefined) {
    return DEFAULT_DEFAULTS;
  }
  if (typeof value === "boolean") {
    return value;
  }
  if (typeof value !== "string") {
    // Spec says unknown values silently fall back to `true`.
    return true;
  }
  const normalized = value.trim().toLowerCase();
  if (normalized === "admin" || normalized === "all") {
    return normalized;
  }
  // Anything else, including "true"/"false"/"standard"/garbage, falls back
  // to the standard tier per spec.
  return true;
}

/**
 * Return the default permission entries for the given tier. Entries are
 * deep-cloned so callers can mutate them without affecting the constants.
 */
function defaultEntriesForTier(tier: ManifestDefaults): PermissionEntry[] {
  if (tier === false) {
    return [];
  }
  const source =
    tier === "admin"
      ? DEFAULT_ADMIN_ENTRIES
      : tier === "all"
        ? DEFAULT_ALL_ENTRIES
        : DEFAULT_STANDARD_ENTRIES;
  return source.map((e) => ({
    service: e.service,
    space: e.space,
    path: e.path,
    actions: [...e.actions],
    ...(e.skipPrefix !== undefined ? { skipPrefix: e.skipPrefix } : {}),
  }));
}

/**
 * Resolve a raw manifest into a {@link ResolvedCapabilities} object: expand
 * shortform actions, apply the prefix, merge defaults, and compute effective
 * expiries. Pure function — does no I/O.
 *
 * Resolution semantics (spec):
 * - `prefix` defaults to `app_id`; set to `""` to disable prefix application entirely.
 * - `space` defaults to `applications`; per-permission `space` overrides it.
 * - `defaults` defaults to `true` (standard tier); unknown string values fall back to `true`.
 * - Per-entry expiry overrides per-delegation overrides manifest > `DEFAULT_EXPIRY`.
 * - Default entries use `skipPrefix: false` so they inherit the manifest prefix.
 */
export function resolveManifest(
  input: Manifest,
  options: Pick<ComposeManifestOptions, "includeImplicitCapabilitiesRead" | "ownerDid"> = {},
): ResolvedCapabilities {
  const manifest = validateManifest(input);

  const prefix =
    manifest.prefix !== undefined ? manifest.prefix : manifest.app_id;
  const space = manifest.space ?? DEFAULT_MANIFEST_SPACE;
  const expiryMs = parseExpiry(manifest.expiry ?? DEFAULT_EXPIRY);
  const includePublicSpace = manifest.includePublicSpace ?? true;
  const tier = normalizeDefaults(manifest.defaults);

  const defaultEntries = defaultEntriesForTier(tier);
  // Biometric entries never go into the recap; they become the grant request.
  const { permissions: recapPermissions, biometrics } = manifestBiometricsSplit(manifest);
  const explicitEntries = recapPermissions ?? [];
  const secretEntries = secretEntriesForManifest(manifest.secrets, options.ownerDid);

  // Merge order: defaults first, then explicit entries, so explicit entries
  // for the same (service, space, path) tuple override defaults.
  const allEntries: PermissionEntry[] = [
    ...defaultEntries,
    ...explicitEntries,
    ...secretEntries,
  ];

  const entries = allEntries.flatMap((entry) => resolveEntry(entry, prefix, expiryMs, space));
  const resources: ResourceCapability[] = options.includeImplicitCapabilitiesRead === false
    ? dedupeResources(entries) : withCapabilitiesReadForSpaces(entries);

  const additionalDelegates: ResolvedDelegate[] =
    manifest.did === undefined
      ? []
      : [
          {
            did: manifest.did,
            name: manifest.name,
            expiryMs,
            permissions: resources.map(cloneResourceCapability),
          },
        ];

  return {
    app_id: manifest.app_id,
    ...(manifest.did !== undefined ? { did: manifest.did } : {}),
    space,
    resources,
    expiryMs,
    includePublicSpace,
    additionalDelegates,
    ...(biometrics === undefined ? {} : { biometrics }),
  };
}

function normalizeSecretActions(actions: readonly string[]): string[] {
  const out: string[] = [];
  const seen = new Set<string>();
  const add = (action: string) => {
    if (!seen.has(action)) {
      out.push(action);
      seen.add(action);
    }
  };

  for (const action of actions) {
    if (action === "read") {
      add("get");
      continue;
    }
    if (action === "write") {
      add("put");
      continue;
    }
    if (action === "delete") {
      add("del");
      continue;
    }
    if (
      action === "get" ||
      action === "put" ||
      action === "del" ||
      action === "list" ||
      action === "metadata"
    ) {
      add(action);
      continue;
    }
    if (
      action === "tinycloud.kv/get" ||
      action === "tinycloud.kv/put" ||
      action === "tinycloud.kv/del" ||
      action === "tinycloud.kv/list" ||
      action === "tinycloud.kv/metadata"
    ) {
      add(action);
      continue;
    }
    throw new ManifestValidationError(
      `unknown secret action ${JSON.stringify(action)}; expected read, write, delete, list, or metadata`,
    );
  }

  return out;
}

function secretNameFromSpec(
  fallbackName: string,
  spec: ManifestSecretActions,
): string {
  if (spec !== null && typeof spec === "object" && !Array.isArray(spec)) {
    return spec.name ?? fallbackName;
  }
  return fallbackName;
}

function secretScopeFromSpec(
  spec: ManifestSecretActions,
): string | undefined {
  if (spec !== null && typeof spec === "object" && !Array.isArray(spec)) {
    return spec.scope;
  }
  return undefined;
}

function secretActionsFromSpec(
  name: string,
  spec: ManifestSecretActions,
): string[] {
  if (spec === true) {
    return ["read"];
  }
  if (typeof spec === "string") {
    return [spec];
  }
  if (Array.isArray(spec)) {
    return spec;
  }
  if (spec === null || typeof spec !== "object") {
    throw new ManifestValidationError(
      `manifest.secrets.${name} must be true, a string action, an actions array, or an object`,
    );
  }
  if (spec.actions === undefined) {
    return ["read"];
  }
  if (typeof spec.actions === "string") {
    return [spec.actions];
  }
  if (Array.isArray(spec.actions)) {
    return spec.actions;
  }
  throw new ManifestValidationError(
    `manifest.secrets.${name}.actions must be a string or array`,
  );
}

/**
 * The vault entry of each manifest secret and, when the owner is known, decrypt on the own key of each secret it reads
 * (`urn:tinycloud:encryption:<owner>:default/secrets/<name>`). Only the named secrets, never the network or a prefix.
 */
function secretEntriesForManifest(
  secrets: Manifest["secrets"] | undefined,
  ownerDid?: string,
): PermissionEntry[] {
  if (secrets === undefined) {
    return [];
  }

  const entries: PermissionEntry[] = [];
  for (const [name, spec] of Object.entries(secrets)) {
    const actions = secretActionsFromSpec(name, spec);
    const secretPath = resolveSecretPath(
      secretNameFromSpec(name, spec),
      { scope: secretScopeFromSpec(spec) },
    );
    const extra: { expiry?: string; description?: string } =
      spec !== true && typeof spec === "object" && !Array.isArray(spec)
        ? spec
        : {};
    const vaultActions = normalizeSecretActions(actions);
    entries.push({
      service: VAULT_PERMISSION_SERVICE,
      space: SECRETS_SPACE,
      path: secretPath.vaultKey,
      actions: vaultActions,
      skipPrefix: true,
      ...(extra.expiry !== undefined ? { expiry: extra.expiry } : {}),
      ...(extra.description !== undefined
        ? { description: extra.description }
        : {}),
    });
    if (ownerDid !== undefined && vaultActions.some((action) => action === "get" || action === "tinycloud.kv/get")) {
      entries.push({
        service: ENCRYPTION_PERMISSION_SERVICE,
        space: ENCRYPTION_MANIFEST_SPACE,
        path: `urn:tinycloud:encryption:${ownerDid}:default/${secretPath.keyPath}`,
        actions: ["decrypt"],
        skipPrefix: true,
        ...(extra.expiry !== undefined ? { expiry: extra.expiry } : {}),
      });
    }
  }
  return entries;
}

/**
 * Expand a single permission entry into a {@link ResourceCapability}:
 * apply the prefix to the path and expand short actions into full URNs.
 * Caveats are not carried into a `ResourceCapability`; sign-in callers check
 * the original manifests.
 */
function resolveEntry(
  entry: PermissionEntry,
  prefix: string,
  _inheritedExpiryMs: number,
  inheritedSpace: string,
): ResourceCapability[] {
  // Encryption permissions reference a networkId URN as their resource
  // — the manifest prefix is meaningless against a top-level
  // owner-scoped resource and would corrupt the URN. Always skip.
  const skipPrefixForEntry =
    entry.skipPrefix === true ||
    entry.service === ENCRYPTION_PERMISSION_SERVICE;
  const resolvedPath = applyPrefix(prefix, entry.path, skipPrefixForEntry);
  const entryExpiryMs =
    entry.expiry !== undefined ? parseExpiry(entry.expiry) : undefined;
  return expandPermissionEntry({
    ...entry,
    space: entry.space ?? inheritedSpace,
    path: resolvedPath,
    skipPrefix: true,
  }).map((expanded) => ({
    service: expanded.service,
    space: expanded.space ?? inheritedSpace,
    path: expanded.path,
    actions: expanded.actions,
    // Only populate `expiryMs` when the entry had its own expiry override.
    // When absent, callers use the parent (delegation or manifest) expiry
    // which is carried on ResolvedDelegate.expiryMs / ResolvedCapabilities.expiryMs.
    ...(entryExpiryMs !== undefined ? { expiryMs: entryExpiryMs } : {}),
    ...(entry.description !== undefined
      ? { description: entry.description }
      : {}),
  }));
}

function expandVaultPermissionEntry(entry: PermissionEntry): PermissionEntry[] {
  const byBase = new Map<VaultKVBase, string[]>();

  for (const action of entry.actions) {
    const expansion = vaultActionExpansion(action);
    for (const base of expansion.bases) {
      const actions = byBase.get(base) ?? [];
      if (!actions.includes(expansion.action)) {
        actions.push(expansion.action);
      }
      byBase.set(base, actions);
    }
  }

  return [...byBase.entries()].map(([base, actions]) => ({
    ...entry,
    service: "tinycloud.kv",
    path: vaultKVPath(base, entry.path),
    actions,
    skipPrefix: true,
  }));
}

function vaultActionExpansion(action: string): VaultActionExpansion {
  const normalized = normalizeVaultAction(action);
  if (normalized === "read" || normalized === "get") {
    return { bases: ["vault"], action: "tinycloud.kv/get" };
  }
  if (normalized === "write" || normalized === "put") {
    return { bases: ["vault"], action: "tinycloud.kv/put" };
  }
  if (normalized === "delete" || normalized === "del") {
    return { bases: ["vault"], action: "tinycloud.kv/del" };
  }
  if (normalized === "list") {
    return { bases: ["vault"], action: "tinycloud.kv/list" };
  }
  if (normalized === "head") {
    return { bases: ["vault"], action: "tinycloud.kv/get" };
  }
  if (normalized === "metadata") {
    return { bases: ["vault"], action: "tinycloud.kv/metadata" };
  }

  throw new ManifestValidationError(
    `unknown vault action ${JSON.stringify(action)}; expected read, write, delete, get, put, del, list, head, or metadata`,
  );
}

function normalizeVaultAction(action: string): string {
  if (action.startsWith(`${VAULT_PERMISSION_SERVICE}/`)) {
    return action.slice(`${VAULT_PERMISSION_SERVICE}/`.length);
  }
  if (action.startsWith("tinycloud.kv/")) {
    return action.slice("tinycloud.kv/".length);
  }
  if (action.includes("/")) {
    throw new ManifestValidationError(
      `unknown vault action ${JSON.stringify(action)}; expected a tinycloud.vault or tinycloud.kv action`,
    );
  }
  return action;
}

function vaultKVPath(base: VaultKVBase, path: string): string {
  const normalized = path.startsWith("/") ? path.slice(1) : path;
  return `${base}/${normalized}`;
}

function cloneResourceCapability(
  entry: ResourceCapability,
): ResourceCapability {
  return {
    service: entry.service,
    space: entry.space,
    path: entry.path,
    actions: [...entry.actions],
    ...(entry.expiryMs !== undefined ? { expiryMs: entry.expiryMs } : {}),
    ...(entry.description !== undefined
      ? { description: entry.description }
      : {}),
  };
}

function clonePermissionEntry(entry: PermissionEntry): PermissionEntry {
  return {
    service: entry.service,
    ...(entry.space !== undefined ? { space: entry.space } : {}),
    path: entry.path,
    actions: [...entry.actions],
    ...(entry.caveats !== undefined
      ? { caveats: JSON.parse(JSON.stringify(entry.caveats)) as Record<string, unknown>[] }
      : {}),
    ...(entry.skipPrefix !== undefined ? { skipPrefix: entry.skipPrefix } : {}),
    ...(entry.expiry !== undefined ? { expiry: entry.expiry } : {}),
    ...(entry.description !== undefined
      ? { description: entry.description }
      : {}),
  };
}

function dedupeResources(
  resources: readonly ResourceCapability[],
): ResourceCapability[] {
  const byKey = new Map<string, ResourceCapability>();

  for (const resource of resources) {
    const key = `${resource.service}\u0000${resource.space}\u0000${resource.path}\u0000${resource.expiryMs ?? ""}`;
    const existing = byKey.get(key);
    if (existing === undefined) {
      byKey.set(key, cloneResourceCapability(resource));
      continue;
    }

    const seen = new Set(existing.actions);
    for (const action of resource.actions) {
      if (!seen.has(action)) {
        existing.actions.push(action);
        seen.add(action);
      }
    }
    if (
      existing.description === undefined &&
      resource.description !== undefined
    ) {
      existing.description = resource.description;
    }
  }

  return [...byKey.values()];
}

function capabilitiesReadPermission(space: string): ResourceCapability {
  return {
    service: "tinycloud.capabilities",
    space,
    path: "",
    actions: ["tinycloud.capabilities/read"],
  };
}

function withCapabilitiesReadForSpaces(
  resources: readonly ResourceCapability[],
): ResourceCapability[] {
  if (resources.length === 0) {
    return [];
  }

  const spaces = new Set(
    resources
      .filter((resource) => resource.service !== ENCRYPTION_PERMISSION_SERVICE)
      .map((resource) => resource.space),
  );
  return dedupeResources([
    ...resources,
    ...[...spaces].map(capabilitiesReadPermission),
  ]);
}

/**
 * Compose one or more manifests into the single capability request that should
 * be signed. Fetching manifests is intentionally out of band; callers pass the
 * already-loaded manifest objects.
 */
export function composeManifestRequest(
  inputs: readonly Manifest[],
  options: ComposeManifestOptions = {},
): ComposedManifestRequest {
  if (!Array.isArray(inputs) || inputs.length === 0) {
    throw new ManifestValidationError(
      "composeManifestRequest requires at least one manifest",
    );
  }

  const includeAccountRegistryPermissions =
    options.includeAccountRegistryPermissions ?? true;
  const manifests = inputs.map(validateManifest);
  const resolved = manifests.map((manifest) => resolveManifest(manifest, options));
  const biometricsRequests = resolved.flatMap((entry) => entry.biometrics === undefined ? [] : [entry.biometrics]);
  if (biometricsRequests.length > 1) {
    throw new ManifestValidationError("only one composed manifest may ask for biometrics");
  }
  const resources = resolved.flatMap((entry) => entry.resources);
  const delegationTargets = resolved.flatMap((entry) =>
    entry.additionalDelegates.map((delegate) => ({
      ...delegate,
      permissions: dedupeResources(delegate.permissions),
    })),
  );

  if (includeAccountRegistryPermissions) {
    resources.push(
      ...ACCOUNT_MANIFEST_PERMISSIONS.map((resource) => ({
        ...resource,
        actions: [...resource.actions],
      })),
    );
  }
  const resourcesWithImplicitCapabilities = options.includeImplicitCapabilitiesRead === false
    ? dedupeResources(resources) : withCapabilitiesReadForSpaces(resources);

  const manifestsByAppId = new Map<string, Manifest[]>();
  for (const manifest of manifests) {
    const current = manifestsByAppId.get(manifest.app_id);
    if (current === undefined) {
      manifestsByAppId.set(manifest.app_id, [manifest]);
    } else {
      current.push(manifest);
    }
  }

  const registryRecords: ManifestRegistryRecord[] =
    includeAccountRegistryPermissions
      ? [...manifestsByAppId.entries()].map(([app_id, appManifests]) => ({
          key: `${ACCOUNT_REGISTRY_PATH}${app_id}`,
          app_id,
          manifests: appManifests.map((manifest) => ({
            ...manifest,
            ...(manifest.docs !== undefined
              ? { docs: manifest.docs.map((entry) => (typeof entry === "string" ? entry : { ...entry })) }
              : {}),
            permissions: manifest.permissions?.map(clonePermissionEntry),
          })),
        }))
      : [];

  return {
    manifests,
    resources: resourcesWithImplicitCapabilities,
    delegationTargets,
    registryRecords,
    expiryMs: Math.max(...resolved.map((entry) => entry.expiryMs)),
    includePublicSpace: resolved.some((entry) => entry.includePublicSpace),
    ...(biometricsRequests.length === 1 ? { biometrics: biometricsRequests[0] } : {}),
  };
}

// ---------------------------------------------------------------------------
// Abilities map construction (bridge to WASM prepareSession / createDelegation)
// ---------------------------------------------------------------------------

/**
 * The shape `prepareSession` and the multi-resource `createDelegation` WASM
 * export both accept:
 *
 * ```
 * { [shortService]: { [path]: [fullUrnAction, ...] } }
 * ```
 *
 * - `shortService` is the recap-level service segment (`"kv"`, `"sql"`,
 *   `"duckdb"`, `"capabilities"`, `"hooks"`) — not the manifest long form.
 * - `path` is the fully-resolved path (prefix already applied). An empty
 *   string means "no path segment" on the resource URI.
 * - Action strings are full URNs like `"tinycloud.kv/get"`.
 *
 * This is a single source of truth for both the session's own recap (at
 * sign-in) and the delegations it can derive (post sign-in). We re-use it
 * for both so one manifest drives both sides.
 */
export type AbilitiesMap = Record<string, Record<string, string[]>>;

/**
 * Per-space abilities map accepted by the newer WASM session config:
 *
 * ```
 * { [spaceIdOrName]: { [shortService]: { [path]: [fullUrnAction, ...] } } }
 * ```
 */
export type SpaceAbilitiesMap = Record<string, AbilitiesMap>;

/**
 * Convert a list of {@link ResourceCapability} entries (manifest
 * long-form service, full-URN actions) into the {@link AbilitiesMap}
 * shape the WASM layer expects.
 *
 * When multiple entries target the same `(service, path)` pair, their
 * action lists are merged and deduped. Entries whose service has no
 * short-form mapping in {@link SERVICE_LONG_TO_SHORT} are rejected with
 * a {@link ManifestValidationError} — the SDK does not silently drop
 * unknown services because the recap encoding would lose them.
 *
 * Paths are kept verbatim: this function does NOT collapse
 * `"com.listen.app/"` and `"com.listen.app"` or reinterpret empty /
 * slash strings. Callers that care about path canonicalization should
 * normalize before calling.
 */
export function resourceCapabilitiesToAbilitiesMap(
  resources: readonly ResourceCapability[],
): AbilitiesMap {
  const out: AbilitiesMap = {};
  for (const r of resources) {
    const shortService = SERVICE_LONG_TO_SHORT[r.service];
    if (shortService === undefined) {
      throw new ManifestValidationError(
        `unknown service '${r.service}' — no short-form mapping. Known services: ${Object.keys(SERVICE_LONG_TO_SHORT).join(", ")}`,
      );
    }
    if (out[shortService] === undefined) {
      out[shortService] = {};
    }
    const pathsMap = out[shortService];
    const existing = pathsMap[r.path];
    if (existing === undefined) {
      // Copy so downstream mutation can't leak back into the input.
      pathsMap[r.path] = [...r.actions];
    } else {
      // Merge + dedupe while preserving first-seen order.
      const seen = new Set(existing);
      for (const action of r.actions) {
        if (!seen.has(action)) {
          existing.push(action);
          seen.add(action);
        }
      }
    }
  }
  return out;
}

/**
 * Group resolved capabilities by `space`, then convert each group into a WASM
 * abilities map. Short space names are left as-is here; platform layers that
 * know the wallet address and chain id turn them into full SpaceIds.
 */
export function resourceCapabilitiesToSpaceAbilitiesMap(
  resources: readonly ResourceCapability[],
): SpaceAbilitiesMap {
  const grouped = new Map<string, ResourceCapability[]>();
  for (const resource of resources) {
    const entries = grouped.get(resource.space);
    if (entries === undefined) {
      grouped.set(resource.space, [resource]);
    } else {
      entries.push(resource);
    }
  }

  const out: SpaceAbilitiesMap = {};
  for (const [space, entries] of grouped.entries()) {
    out[space] = resourceCapabilitiesToAbilitiesMap(entries);
  }
  return out;
}

/**
 * Build the {@link AbilitiesMap} that a session should be signed with,
 * given a {@link ResolvedCapabilities} (i.e. the output of
 * {@link resolveManifest}).
 *
 * The resulting map is the **union** of:
 * 1. the app's own resources (`resolved.resources`), and
 * 2. every permission declared in every `additionalDelegates[*]` entry.
 *
 * The union is what makes the manifest's delegations ergonomic: at
 * sign-in, the session key acquires recap coverage for both the app's
 * runtime needs and every downstream delegation target. Post sign-in,
 * `delegateTo(backendDID, backendPermissions)` can then issue the
 * sub-delegation via the session key (no wallet prompt) because the
 * caps are already part of the granted set.
 *
 * Duplicate `(service, path, action)` triples across resources and
 * delegations are merged and deduped — the session SIWE doesn't need
 * them repeated.
 */
export function manifestAbilitiesUnion(
  resolved: ResolvedCapabilities,
): AbilitiesMap {
  const all: ResourceCapability[] = [...resolved.resources];
  for (const delegate of resolved.additionalDelegates) {
    for (const perm of delegate.permissions) {
      all.push(perm);
    }
  }
  return resourceCapabilitiesToAbilitiesMap(all);
}
