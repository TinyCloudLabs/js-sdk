import { Command } from 'commander';
import { ProfileLockOptions } from '@tinycloud/operations/state';

/** Register the complete Commander projection without parsing argv. */
declare function registerTinyCloudCommands(program: Command): void;

/**
 * Dynamically import and register only the requested top-level command,
 * replacing its stub in place to preserve help/command ordering.
 */
declare function loadCommand(name: string, program: Command): Promise<boolean>;

declare function emitBanner(version: string): void;

declare function handleError(error: unknown): Promise<never>;

interface GlobalConfig {
    defaultProfile: string;
    version: number;
    /** `false` turns off automatic updates; the update notice and `tc upgrade` still work (TC-4276). */
    autoUpdate?: boolean;
}
type AuthMethod = "openkey" | "local";
declare const CLI_PROFILE_POSTURES: readonly ["owner-openkey", "delegate-session", "local-owner-key"];
type CLIProfilePosture = typeof CLI_PROFILE_POSTURES[number];
declare const CLI_OPERATOR_TYPES: readonly ["human", "agent"];
type CLIOperatorType = typeof CLI_OPERATOR_TYPES[number];
interface ProfileConfig {
    name: string;
    /** Stored registry override; TC_REGISTRY_URL takes precedence at invocation time. */
    tinycloudRegistryUrl?: string;
    host: string;
    chainId: number;
    spaceName: string;
    did: string;
    sessionDid?: string;
    ownerDid?: string;
    /**
     * Whether `ownerDid` is the OpenKey account's primary key, as OpenKey last
     * reported at login. Absent when OpenKey did not say (older deployments,
     * local keys). Unsigned metadata: never authority.
     */
    ownerKeyPrimary?: boolean;
    spaceId?: string;
    /**
     * Default space NAME (e.g. "applications") applied when a kv/sql command
     * omits `--space`. Resolved per-profile at command time to a full URI.
     * Precedence: explicit `--space` flag > profile `defaultSpace` > primary space.
     */
    defaultSpace?: string;
    createdAt: string;
    posture?: CLIProfilePosture;
    operatorType?: CLIOperatorType;
    authMethod?: AuthMethod;
    /** Hex-encoded Ethereum private key (only present when authMethod is "local") */
    privateKey?: string;
    /** Explicit logout fences profile-key auto-login until a verified explicit login commits. */
    authSignedOut?: boolean;
    /**
     * Set with `authSignedOut` by a logout that keeps the profile key (TC-3434); crash recovery keeps `key.json` only
     * when this is set, so an interrupted logout that meant to delete the key still deletes it.
     */
    authKeyRetained?: boolean;
    /**
     * Another account's logout removed both credentials but not yet the profile's legacy
     * `replicas/` mirror; startup (or the next logout) finishes that erase.
     */
    legacyReplicaCleanup?: boolean;
    /** Ethereum address derived from privateKey (only present when authMethod is "local") */
    address?: string;
    /**
     * Optional OpenKey host override. Used for testing accounts or running
     * against a self-hosted OpenKey (e.g. https://openkey.localhost). Falls
     * back to DEFAULT_OPENKEY_HOST when unset. Edit profile.json directly
     * to change.
     */
    openkeyHost?: string;
    /**
     * Probe configured/registered local nodes before using the profile's
     * stored host. Default: true. Set false to restore the pre-TC-106
     * resolution order (--host > TC_HOST > profile.host > default).
     */
    autoDiscoverLocalNode?: boolean;
    /** Local loopback node URL to probe. Omit to avoid probing loopback. */
    localNodeUrl?: string;
    /** Known `*.local.tinycloud.link` subdomain name, probed directly. */
    localLinkName?: string;
    /** Expected local node DID. A locally-discovered node whose DID differs is rejected. */
    expectedNodeDid?: string;
    /**
     * Trust-on-first-use pins for locally-discovered node identities, keyed by
     * node URL. Written automatically the first time a local node is discovered;
     * a later DID change for the same URL rejects the node. Delete an entry to
     * re-pin (e.g. after intentionally re-keying a local node).
     */
    pinnedLocalNodeDids?: Record<string, string>;
    /** Named-key prefix the current session was signed for (`auth login --keys`). Unsigned metadata: never authority. */
    namedKeys?: {
        prefix: string;
        resource: string;
    };
    /** Prefixes explicitly opted into the read-through replication flag at login. */
    replication?: {
        prefixes: string[];
        allowSecrets?: boolean;
    };
}
interface CLIContext {
    profile: string;
    host: string;
    /** Effective registry URL from TC_REGISTRY_URL or the selected profile; absent for SDK default. */
    tinycloudRegistryUrl?: string;
    verbose: boolean;
    noCache: boolean;
    quiet: boolean;
    replication: boolean;
    replicationDebug: boolean;
    /** Set when local-node discovery waited for a stored session that did not verify; `host` is then `deferredFrom`. */
    localDiscovery?: {
        readonly deferredFrom: string;
    };
    /** The resolved profile's posture; absent when the profile does not exist yet. */
    posture?: CLIProfilePosture;
}

declare class ProfileManager {
    /**
     * Runs `action` holding the profile's store lock (shared with operations
     * and MCP). Reentrant, so the writers below can be called inside it; hold
     * it around a whole read-modify-write, not just each write.
     */
    static withLock<T>(name: string, action: () => Promise<T>, options?: ProfileLockOptions): Promise<T>;
    /**
     * Read-modify-write of profile.json under the profile lock, so concurrent
     * updates (another command, a login commit) are never erased.
     */
    static updateProfile(name: string, update: (profile: ProfileConfig) => ProfileConfig): Promise<ProfileConfig>;
    /**
     * Creates ~/.tinycloud/ and ~/.tinycloud/profiles/ if they don't exist and
     * (re)sets both to 0700: older releases created them 0775.
     */
    static ensureConfigDir(): Promise<void>;
    /** Owner-only profile directory (0700), created or tightened before any write into it. */
    static ensureProfileDir(name: string): Promise<string>;
    /**
     * Reads config.json. Returns a default config if the file is missing.
     */
    static getConfig(): Promise<GlobalConfig>;
    /**
     * Writes the global config to config.json.
     */
    static setConfig(config: GlobalConfig): Promise<void>;
    /**
     * Returns the profile config for the given name.
     * Throws CLIError if the profile doesn't exist.
     */
    static getProfile(name: string): Promise<ProfileConfig>;
    /**
     * Saves a profile config under the profile lock, creating the profile
     * directory if needed. Use `updateProfile` to change an existing profile.
     */
    static setProfile(name: string, data: ProfileConfig): Promise<void>;
    /** Publish explicit logout provenance (or its verified-login clear) durably under the profile lock. */
    static setProfileDurable(name: string, data: ProfileConfig): Promise<void>;
    /** Removes profile.json under the profile lock (rollback of a profile a failed login created). */
    static removeProfileConfig(name: string): Promise<void>;
    /**
     * Returns true if a profile directory exists.
     */
    static profileExists(name: string): Promise<boolean>;
    /**
     * Returns an array of profile directory names.
     */
    static listProfiles(): Promise<string[]>;
    /**
     * Deletes a profile. Its key, session, settings, stores and cache are
     * removed while holding the profile lock, so another writer's critical
     * section never sees them vanish midway: session and key first, settings
     * last, so a crash midway never leaves a session or key without its
     * profile. The deletion is then recorded, so a store write that waited for
     * the lock meanwhile refuses rather than recreating a profile with only a
     * session in it. `.lock` itself is left to the lock's release; the
     * then-empty directory is removed afterwards unless another writer took
     * the lock (or wrote) meanwhile. A profile directory that is a symlink is
     * unlinked, its target left alone.
     * Throws if the name is not one path segment or names the default profile.
     */
    static deleteProfile(name: string): Promise<void>;
    /**
     * Returns the parsed JWK for a profile, or null if no key exists or the
     * profile is signed out.
     */
    static getKey(name: string): Promise<object | null>;
    /**
     * Returns the parsed JWK for a profile even while it is signed out, or null
     * if no key exists. Logout keeps the key; only sign-in reads it this way, so
     * the next sign-in keeps the key that the profile's grants are bound to.
     */
    static getStoredKey(name: string): Promise<object | null>;
    /**
     * Saves a JWK key under the profile lock (0600, in an owner-only profile
     * directory). Refused (PROFILE_NOT_FOUND) if the profile was deleted while
     * this waited for the lock, rather than leaving a key-only profile.
     */
    static setKey(name: string, jwk: object): Promise<void>;
    /** Removes key.json under the profile lock (rollback of a key a failed login created). */
    static removeKey(name: string): Promise<void>;
    /**
     * Returns the parsed session for a profile, or null if none exists.
     */
    static getSession(name: string): Promise<object | null>;
    /**
     * Saves session data for a profile.
     */
    static setSession(name: string, session: object): Promise<void>;
    /**
     * Removes the session file for a profile.
     */
    static clearSession(name: string): Promise<void>;
    /**
     * Returns the profile's cache directory (share history lives here),
     * created or tightened to 0700.
     */
    static getCacheDir(name: string): Promise<string>;
    /**
     * Resolves the full CLI context from flags, env vars, and config.
     *
     * Profile resolution: options.profile > TC_PROFILE env > config.defaultProfile > "default"
     * Host resolution:    options.host    > TC_HOST env    > discovered local node > profile.host > DEFAULT_HOST
     * Registry URL:       TC_REGISTRY_URL env > profile.tinycloudRegistryUrl > SDK default
     *
     * Local-node discovery (TC-106) only runs when no explicit host was given
     * (`--host` / `TC_HOST`); it probes configured or registered local nodes and,
     * after DID verification against the profile's pinned identity, prefers one
     * over the stored/default host. For session-using commands, it verifies the
     * stored session locally before probing. Loopback requires an explicit
     * `localNodeUrl`; disable discovery with `autoDiscoverLocalNode: false`.
     */
    static resolveContext(options: {
        profile?: string;
        host?: string;
        verbose?: boolean;
        noCache?: boolean;
        quiet?: boolean;
        replication?: boolean;
        noReplication?: boolean;
        replicationDebug?: boolean;
        privateKey?: string;
    }, settings?: {
        readonly storedSession?: "unused";
    }): Promise<CLIContext>;
}

type InstallKind = "npm-global" | "bun-global" | "npx" | "homebrew" | "project" | "unknown";

/** The CLI config (`config.json`), for its `autoUpdate` setting; undefined when missing or unreadable. */
declare function readGlobalConfig(): unknown;
/** Why automatic updates are off, or null when they are on. The notice and manual `upgrade` work either way. */
declare function autoUpdateOffReason(env: NodeJS.ProcessEnv, config: unknown, home?: string): "env" | "ci" | "config" | "sandbox" | null;
/**
 * Whether the background updater installs `available` itself, so the "update available" notice is left out
 * (Naomi, TC-4276): a patch or minor on the install's channel, for an npm or bun global install with auto-update
 * on, npm on PATH, and no pin. Majors, other channels, other installs and auto-update off keep the notice.
 */
declare function autoUpdateCovers(input: {
    installKind: InstallKind;
    current: string;
    available: string;
    offReason: string | null;
    npmOnPath: boolean;
    pinned: boolean;
}): boolean;
/**
 * Called after a foreground command: start the background updater if a check is due. A claim written first keeps
 * parallel commands from starting more than one; the updater's lock covers the rest.
 */
declare function startAutoUpdateIfDue(root: string, now: number, startJob: () => void): boolean;
/**
 * Start the one detached background child of this run (TC-4276 on top of #1054's G1): #1054's update-check entry,
 * which with `--self-update` refreshes the notice cache and then runs one auto-update pass (`runBackgroundUpdate`).
 * `entryPath` is the global install's entry, so the pass belongs to that install, not to a versioned one.
 */
declare function startBackgroundUpdate(entryPath: string, currentVersion: string, cachePath: string): void;
/** A verified version waiting only for Courier to stop, for the foreground notice. */
declare function pendingSwitch(root: string, active: string): string | null;
/**
 * The automatic-update lines a terminal run of `running` shows, each once: the first-run notice (only where automatic
 * updates are on for a verified install; the caller checks), then the line for an automatic switch to `running`.
 * Marks them shown.
 */
declare function takeAutoUpdateNotices(root: string, running: string, autoUpdating: boolean, configPath?: string, home?: string): string[];

export { ProfileManager, autoUpdateCovers, autoUpdateOffReason, emitBanner, handleError, loadCommand, pendingSwitch, readGlobalConfig, registerTinyCloudCommands, startAutoUpdateIfDue, startBackgroundUpdate, takeAutoUpdateNotices };
