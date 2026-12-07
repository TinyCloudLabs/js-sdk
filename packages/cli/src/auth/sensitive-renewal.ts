import type { PermissionEntry } from "@tinycloud/node-sdk";
import { expandPermissionEntry } from "../../../sdk-core/src/manifest.js";
import { normalizePkhIdentifier } from "../lib/space.js";

// Which sign-ins OpenKey holds to its sensitive-renewal caps (renewal lease at most 30 days, TC-4599). The rule is
// OpenKey's `renewalNeedsSensitiveConfirm` (openkey packages/capability-review/src/renewal-sensitive.ts:51-58, at
// TinyCloudLabs/openkey 08a3fc4c), which its API applies through `leaseNeedsSensitiveConfirm`
// (apps/api/src/services/renewal-lease.ts) before it admits a lease. OpenKey evaluates the signed SIWE message after
// parsing it into its review model; the CLI has only the requested PermissionEntry list, so this file reads the same
// facts from each entry (service, space, path, abilities) and mirrors the same functions, one by one:
//
//   renewalNeedsSensitiveConfirm   renewal-sensitive.ts:51        -> renewalNeedsSensitiveConfirm
//   renewalEntryVerdict            renewal-sensitive.ts:29        -> entryVerdict
//   grantReachesSecretDataOrDecryption  statements.ts:350         -> reachesSecretDataOrDecryption (+ classify.ts family rules)
//   grantIsBroadOnce               statements.ts:424              -> isBroadOnce
//   grantIsOwnShareFolder          statements.ts:400              -> isOwnShareFolder
//
// Where the CLI cannot see what OpenKey sees it fails closed: an entry that cannot be expanded or placed counts as
// sensitive, the share-folder exemption applies only when the owner is known and is the URN's owner, and an ability whose
// service differs from the entry's counts as sensitive. Known differences, all in the stricter direction:
//   - OpenKey exempts kv `vault/secrets` in an `agents` space (classify.ts:243); the CLI does not.
//   - OpenKey judges the final signed resource path; the CLI judges the requested path before an app prefix is applied.

interface Entry {
  service: string;
  space: string;
  path: string;
  actions: readonly string[];
}

const KV_SERVICES = new Set(["tinycloud.kv", "kv"]);
const SQL_SERVICES = new Set(["tinycloud.sql", "sql"]);
const CAPABILITY_SERVICES = new Set(["tinycloud.capabilities", "capabilities"]);
const SECRETS_SERVICES = new Set(["tinycloud.secrets", "secrets"]);
const ENCRYPTION_SERVICES = new Set(["tinycloud.encryption", "encryption"]);

// known-verbs.ts
const MUTATION_VERBS: ReadonlySet<string> = new Set(["put", "post", "write", "delete", "del", "admin", "grant", "revoke", "update", "create"]);
const KV_VERBS: ReadonlySet<string> = new Set(["get", "list", "metadata", "put", "del", "delete", "sync", "retain"]);
const SQL_DATABASE_VERBS: ReadonlySet<string> = new Set(["read", "select", "write", "schema"]);
const SECRETS_KNOWN_VERBS: ReadonlySet<string> = new Set(["read", "get", ...MUTATION_VERBS, "list", "metadata"]);
// statements.ts:222: kv paths that cover every secret.
const WHOLE_VAULT_PATHS = new Set(["", "vault", "vault/", "vault/secrets", "vault/secrets/", "secrets", "secrets/"]);

const verbOf = (action: string): string => (action.includes("/") ? action.slice(action.indexOf("/") + 1) : action);
const allVerbsIn = (actions: readonly string[], allowed: ReadonlySet<string>): boolean =>
  actions.length > 0 && actions.every((action) => allowed.has(verbOf(action)));
/** action-semantics.ts: a non-empty set of list/metadata abilities only. */
const isMetadataOnlyAccess = (actions: readonly string[]): boolean =>
  actions.length > 0 && actions.every((action) => ["list", "metadata"].includes(verbOf(action)));

// ---- encryption resources: encryption-resource.ts, key-resource.ts:11, elevated.ts:39 -----------------------------------

const KEY_RESOURCE_PREFIX = "urn:tinycloud:encryption:";
const OWNER = "did:[a-z0-9]+:[A-Za-z0-9._:-]+";
const NETWORK = "[a-z0-9][a-z0-9-]*";
const SEGMENT = "[a-z0-9][a-z0-9._-]{0,63}";
const BARE_NETWORK_RE = new RegExp(`^(${OWNER}):(${NETWORK})$`);
const KEY_RE = new RegExp(`^(${OWNER}):(${NETWORK})/(${SEGMENT}(?:/${SEGMENT}){0,7})$`);

type EncryptionResource =
  | { kind: "network"; ownerDid: string; network: string }
  | { kind: "key" | "prefix"; ownerDid: string; network: string; keyPath: string };

/** encryption-resource.ts:50 `parseEncryptionResource`: null for anything outside the grammar. */
function parseEncryptionResource(uri: string): EncryptionResource | null {
  if (!uri.startsWith(KEY_RESOURCE_PREFIX)) return null;
  const body = uri.slice(KEY_RESOURCE_PREFIX.length);
  if (!body.includes("/")) {
    const bare = BARE_NETWORK_RE.exec(body);
    return bare === null ? null : { kind: "network", ownerDid: bare[1]!, network: bare[2]! };
  }
  const isPrefix = body.endsWith("/");
  const keyed = KEY_RE.exec(isPrefix ? body.slice(0, -1) : body);
  if (keyed === null || keyed[3]!.length > 255) return null;
  return { kind: isPrefix ? "prefix" : "key", ownerDid: keyed[1]!, network: keyed[2]!, keyPath: isPrefix ? `${keyed[3]}/` : keyed[3]! };
}

/** elevated.ts:39 `encryptionResourceOfEntry`. */
function encryptionResourceOfEntry(entry: Entry): string | null {
  const candidates = entry.path.length > 0 ? [entry.path, `${entry.space}/${entry.path}`] : [entry.space];
  return candidates.find((value) => value.slice(0, KEY_RESOURCE_PREFIX.length).toLowerCase() === KEY_RESOURCE_PREFIX) ?? null;
}

// ---- renewalEntryVerdict: renewal-sensitive.ts:29 ---------------------------------------------------------------------

/** `confirm`, or `unreadable` (an encryption permission whose resource is not a valid URN: OpenKey refuses the lease outright). */
function entryVerdict(entry: Entry): "none" | "confirm" | "unreadable" {
  const resource = encryptionResourceOfEntry(entry);
  const encryption = resource !== null || ENCRYPTION_SERVICES.has(entry.service) ||
    entry.actions.some((action) => action.toLowerCase().startsWith("tinycloud.encryption/"));
  if (!encryption) return "none";
  const parsed = resource === null ? null : parseEncryptionResource(resource);
  if (parsed === null) return "unreadable";
  if (parsed.kind === "network") return entry.actions.some((action) => ["decrypt", "*"].includes(verbOf(action).toLowerCase())) ? "confirm" : "none";
  return parsed.keyPath.startsWith("secrets/") ? "confirm" : "none";
}

// ---- grantReachesSecretDataOrDecryption: statements.ts:350, with the family rules of classify.ts:243-330 and 540-570 --------

/** app-scope.ts:108 `isSecretsSpace`. */
const isSecretsSpace = (space: string): boolean => space === "secrets" || /:secrets(?:\/|$)/.test(space) || /:secrets:/.test(space);
const isSecretsPath = (path: string): boolean => path.startsWith("vault/secrets/") || path.startsWith("secrets/") || path === "vault/secrets" || path === "secrets";

function reachesSecretDataOrDecryption(entry: Entry): boolean {
  const { service, space, path, actions } = entry;
  const mutating = actions.some((action) => MUTATION_VERBS.has(verbOf(action)) || verbOf(action) === "schema");
  const metadataOnly = isMetadataOnlyAccess(actions);
  // classify.ts:253: kv and sql in a secrets space are secret-mutation (an unknown or mutating verb) or secret-read /
  // secret-namespace-list, which reach secret data unless they only list or read metadata.
  if (isSecretsSpace(space) && (KV_SERVICES.has(service) || SQL_SERVICES.has(service))) {
    const known = allVerbsIn(actions, KV_SERVICES.has(service) ? KV_VERBS : SQL_DATABASE_VERBS);
    return !known || mutating || !metadataOnly;
  }
  // classify.ts:292: kv on a secret path, in any space.
  if (KV_SERVICES.has(service) && allVerbsIn(actions, KV_VERBS) && isSecretsPath(path)) {
    return mutating || !metadataOnly;
  }
  // classify.ts:540: the named-secrets service. An unknown verb is a mutation.
  if (SECRETS_SERVICES.has(service)) {
    return mutating || actions.some((action) => !SECRETS_KNOWN_VERBS.has(verbOf(action))) || !metadataOnly;
  }
  // statements.ts:362: decrypt or unwrap on the encryption service.
  if (ENCRYPTION_SERVICES.has(service)) return actions.some((action) => ["decrypt", "unwrap"].includes(verbOf(action).toLowerCase()));
  // statements.ts:379: any other ability in a secrets space reaches secret bytes, except capabilities/read alone.
  if (isSecretsSpace(space)) {
    return !(CAPABILITY_SERVICES.has(service) && actions.length > 0 && actions.every((action) => ["tinycloud.capabilities/read", "capabilities/read"].includes(action)));
  }
  return false;
}

// ---- grantIsOwnShareFolder / grantIsBroadOnce: statements.ts:400, 424 -------------------------------------------------

/** statements.ts:793 `canonicalEncryptionUrn`, for an entry the CLI writes (no resource service). */
function encryptionUrn(entry: Entry): { kind: "none" } | { kind: "invalid" } | { kind: "urn"; parsed: EncryptionResource } {
  if (!ENCRYPTION_SERVICES.has(entry.service)) return { kind: "none" };
  const inSpace = entry.space.startsWith(KEY_RESOURCE_PREFIX);
  const inPath = entry.path.startsWith(KEY_RESOURCE_PREFIX);
  if (!inSpace && !inPath) return { kind: "none" };
  const shapeOk = (inSpace && !inPath) || (inPath && !inSpace && entry.space === "encryption");
  const parsed = shapeOk ? parseEncryptionResource(inSpace ? entry.space : entry.path) : null;
  if (parsed === null) return { kind: "invalid" };
  if (inSpace && entry.path !== "" && parsed.kind !== "network") return { kind: "invalid" };
  return { kind: "urn", parsed };
}

/** The signer's own `default/share/` folder or a prefix under it. Applies only when the owner is known and is the URN's owner. */
function isOwnShareFolder(entry: Entry, ownerDid: string | undefined): boolean {
  if (ownerDid === undefined) return false;
  const view = encryptionUrn(entry);
  if (view.kind !== "urn" || view.parsed.kind !== "prefix") return false;
  const { parsed } = view;
  return normalizePkhIdentifier(parsed.ownerDid) === normalizePkhIdentifier(ownerDid) && parsed.network === "default" && parsed.keyPath.startsWith("share/");
}

/** secret-keys.ts:32 `coversManySecrets`. */
const coversManySecrets = (parsed: { kind: "key" | "prefix"; network: string; keyPath: string }): boolean =>
  parsed.network === "default" && (parsed.kind === "prefix" ? parsed.keyPath.toLowerCase().startsWith("secrets/") : parsed.keyPath.toLowerCase() === "secrets");

function isBroadOnce(entry: Entry, ownerDid: string | undefined, serviceMismatch: boolean): boolean {
  if (!reachesSecretDataOrDecryption(entry)) return false;
  if (serviceMismatch) return true;
  if (ENCRYPTION_SERVICES.has(entry.service)) {
    const view = encryptionUrn(entry);
    if (view.kind !== "urn") return true;
    const { parsed } = view;
    if (parsed.kind === "network") return true;
    if (parsed.kind === "key") return coversManySecrets(parsed);
    if (isOwnShareFolder(entry, ownerDid)) return false;
    const segments = parsed.keyPath.slice(0, -1).split("/");
    return segments.length < 2 || segments[0] !== "apps";
  }
  const known = SQL_SERVICES.has(entry.service) ? SQL_DATABASE_VERBS : KV_SERVICES.has(entry.service) ? KV_VERBS : SECRETS_SERVICES.has(entry.service) ? SECRETS_KNOWN_VERBS : null;
  if (known === null) return true;
  if (entry.actions.some((action) => !known.has(verbOf(action)))) return true;
  return !SQL_SERVICES.has(entry.service) && WHOLE_VAULT_PATHS.has(entry.path);
}

/** An ability of another service than the entry's (`tinycloud.kv` entry, `tinycloud.sql/read` ability): OpenKey's `serviceMismatch`. */
function hasServiceMismatch(entry: Entry): boolean {
  const bare = (service: string) => service.replace(/^tinycloud\./, "");
  return entry.actions.some((action) => action.includes("/") && bare(action.slice(0, action.indexOf("/"))) !== bare(entry.service));
}

/**
 * Whether OpenKey holds a lease on this sign-in to its sensitive caps (30 days). `ownerDid`: the owner the sign-in is for,
 * when known, so the owner's own `default/share/` folder is recognised. Fails closed: an entry that cannot be expanded
 * (the manifest rules refuse it) or that has mismatched services counts as sensitive.
 */
export function renewalNeedsSensitiveConfirm(permissions: readonly PermissionEntry[], ownerDid?: string): boolean {
  for (const permission of permissions) {
    let expanded: PermissionEntry[];
    try {
      expanded = expandPermissionEntry(permission);
    } catch {
      return true;
    }
    for (const { service, space, path, actions } of expanded) {
      const entry: Entry = { service, space: space ?? "", path, actions };
      const mismatch = hasServiceMismatch(entry);
      // renewal-sensitive.ts:52: the one-hour tier, or any entry outside the owner's own share folder that reaches secret
      // data or decryption or whose verdict is not `none` (`unreadable` included).
      if (mismatch || isBroadOnce(entry, ownerDid, mismatch)) return true;
      if (!isOwnShareFolder(entry, ownerDid) && (reachesSecretDataOrDecryption(entry) || entryVerdict(entry) !== "none")) return true;
    }
  }
  return false;
}
