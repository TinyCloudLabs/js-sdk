import { createHash, createHmac, randomBytes, timingSafeEqual } from "node:crypto";
import { spawn } from "node:child_process";
import { lstat, mkdtemp, readFile, readdir, realpath, rm, writeFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import { basename, join, relative } from "node:path";

import { canonicalOwnerDid } from "./native-auth.js";
import type { RemoteTenantStore } from "./remote-store.js";
import type { TenantFence } from "./tenant-fence.js";

/**
 * Operator-only erasure of one verified person's hosted MCP connector state, in the running service.
 *
 * One endpoint: `POST /operator/erase-account`. It exists only when `TC_MCP_ERASE_OPERATOR_KEY` pins an OpenSSH
 * Ed25519 public key, and answers only a request signed by that key (OpenSSH SSHSIG, namespace
 * `ERASE_NAMESPACE`) over a message binding the service origin, the mode, the case, a short-lived one-use
 * challenge and the SHA-256 of the exact request body. `preview` reads and reports; `execute` needs a fresh
 * challenge and the digest of a preview, re-reads the same plan with every target fenced, deletes, and returns
 * `erased` only after every target is verified absent.
 */
export const ERASE_PATH = "/operator/erase-account";
export const ERASE_NAMESPACE = "tinycloud-mcp-erase-account@tinycloud.xyz";
export const ERASE_CHALLENGE_HEADER = "X-Erase-Challenge";
export const ERASE_SIGNATURE_HEADER = "X-Erase-Signature";

const PRINCIPAL = "operator";
const MAX_BODY_BYTES = 4096;
const MAX_SIGNATURE_BYTES = 1024;
const MAX_IDENTIFIERS = 8;
const MAX_SUBJECT_LENGTH = 256;
const CHALLENGE_TTL_MS = 120_000;
const MAX_USED_CHALLENGES = 512;
const MAX_VERIFICATIONS = 2;
const VERIFY_TIMEOUT_MS = 5_000;
const DEFAULT_DRAIN_MS = 20_000;
const DEFAULT_EXECUTE_MS = 60_000;
const MAX_SCAN_TENANTS = 20_000;
const MAX_TENANT_FILES = 5_000;
const MAX_TREE_DEPTH = 12;
const MAX_BINDING_FILE_BYTES = 256 * 1024;
/** A native tenant, or an OAuth tenant in the layout of versions up to 0.21. */
const TENANT_ID = /^[0-9a-f]{64}$/;
/** A connected MCP app's tenant: the person, then the connection. */
const MCP_APP_TENANT_ID = /^[0-9a-f]{128}$/;
/** Either OAuth tenant after it was closed: its name, when it was closed, and a random suffix. */
const CLOSED_TENANT = /^[0-9a-f]{64}(?:[0-9a-f]{64})?\.[0-9]{13}\.[0-9a-f]{8}$/;
/** The person's part of a connected MCP app's tenant name, open or closed. */
const PERSON = /^([0-9a-f]{64})[0-9a-f]{64}(?:\.|$)/;
const CASE_REF = /^[A-Za-z0-9._-]{1,64}$/;
const CHALLENGE = /^v1\.([0-9]{13})\.([0-9a-f]{32})\.([0-9a-f]{64})$/;
const AGENT_DIRECTORY = ".tinycloud/profiles/agent";

export type EraseSurfaceLabel = "root" | "chatgpt" | "claude" | "grok" | "muse";

export interface EraseSurface {
  readonly label: EraseSurfaceLabel;
  readonly store: RemoteTenantStore;
}

export interface EraseConfig {
  /** The pinned operator public key, as given in `TC_MCP_ERASE_OPERATOR_KEY`. */
  readonly operatorPublicKey: string;
  /** The configured service origin; it is bound into every signature. */
  readonly origin: string;
  readonly stateDir: string;
  readonly stateSecret: string;
  readonly surfaces: readonly EraseSurface[];
  /** The hosted `/mcp` surface: the only one with native tenants. */
  readonly nativeStore: RemoteTenantStore;
  readonly fence: TenantFence;
  /** `ssh-keygen` binary; defaults to the one on PATH. */
  readonly sshKeygen?: string;
  readonly drainMs?: number;
  readonly executeMs?: number;
}

type Identity = "openkey" | "wallet";

interface EraseRequest {
  readonly mode: "preview" | "execute";
  readonly caseRef: string;
  readonly identity: Identity;
  readonly subjects: string[];
  readonly ownerDids: string[];
  readonly planDigest?: string;
}

interface Target {
  readonly surface: EraseSurfaceLabel | "native";
  readonly kind: "oauth" | "native";
  readonly root: string;
  readonly parent: string;
}

interface Context extends EraseConfig {
  /** Random per handler instance; binds a preview to the process that made it. */
  readonly epoch: string;
}

interface TargetState {
  readonly target: Target;
  readonly present: boolean;
  readonly files: string[];
  /** Hash of each entry's device, inode, size, mode and change times: no contents, no identifiers. */
  readonly fingerprint: string;
}

interface Unresolved {
  /** Tenants a binding could belong to but that were not touched: conflicting or unreadable bindings. */
  ambiguous: number;
  /** Wallet path only: tenants holding no owner binding at all, which a wallet DID cannot find. */
  withoutOwnerBinding: number;
}

interface Plan {
  readonly states: TargetState[];
  readonly unresolved: Unresolved;
  readonly digest: string;
}

class UnsafePathError extends Error {
  constructor() {
    super("A tenant path leaves its fixed root.");
  }
}

class RequestError extends Error {}

/** The base64 key blob of a pinned `ssh-ed25519` public key line. Throws when the line is anything else. */
export function parseOperatorPublicKey(line: string): string {
  const match = /^ssh-ed25519 ([A-Za-z0-9+/]{68})(?: [^\r\n]{0,128})?$/.exec(line.trim());
  const blob = match === null ? undefined : Buffer.from(match[1]!, "base64");
  if (blob === undefined || blob.length !== 51 || blob.readUInt32BE(0) !== 11 ||
    blob.subarray(4, 15).toString("latin1") !== "ssh-ed25519" || blob.readUInt32BE(15) !== 32) {
    throw new Error("TC_MCP_ERASE_OPERATOR_KEY must be one OpenSSH ssh-ed25519 public key line.");
  }
  return match![1]!;
}

/** The text the operator signs. `bodySha256` is the hex SHA-256 of the exact request body bytes. */
export function eraseSigningMessage(parts: {
  readonly origin: string;
  readonly mode: string;
  readonly caseRef: string;
  readonly challenge: string;
  readonly bodySha256: string;
}): string {
  return [
    "tinycloud-mcp-erase-account v1",
    `origin: ${parts.origin}`,
    `path: ${ERASE_PATH}`,
    `mode: ${parts.mode}`,
    `case: ${parts.caseRef}`,
    `challenge: ${parts.challenge}`,
    `body-sha256: ${parts.bodySha256}`,
    "",
  ].join("\n");
}

export function createEraseHandler(config: EraseConfig): (request: Request) => Promise<Response> {
  const keyBlob = parseOperatorPublicKey(config.operatorPublicKey);
  const used = new Map<string, number>();
  let verifying = 0;
  let executing = false;
  // Per handler instance and random: a challenge or preview from an earlier process is refused after a restart.
  const challengeKey = randomBytes(32);
  const context: Context = { ...config, epoch: randomBytes(16).toString("hex") };

  const mac = (expires: string, nonce: string): string =>
    createHmac("sha256", challengeKey).update(`erase-challenge:v1:${config.origin}:${expires}:${nonce}`).digest("hex");

  const issueChallenge = (): { challenge: string; expiresAt: string } => {
    const expires = String(Date.now() + CHALLENGE_TTL_MS).padStart(13, "0");
    const nonce = randomBytes(16).toString("hex");
    return { challenge: `v1.${expires}.${nonce}.${mac(expires, nonce)}`, expiresAt: new Date(Number(expires)).toISOString() };
  };

  /** The challenge's nonce when it is ours and unexpired; it is not yet used up. */
  const challengeNonce = (challenge: string | null): string | undefined => {
    const match = challenge === null ? null : CHALLENGE.exec(challenge);
    if (match === null || Number(match[1]) <= Date.now()) return undefined;
    const expected = Buffer.from(mac(match[1]!, match[2]!), "hex");
    const supplied = Buffer.from(match[3]!, "hex");
    return expected.length === supplied.length && timingSafeEqual(expected, supplied) ? match[2]! : undefined;
  };

  return async (request) => {
    if (request.method !== "POST") return failure(405, "method_not_allowed", { allow: "POST" });
    // Not a browser endpoint: no CORS, and no page may call it.
    if (request.headers.has("origin")) return failure(403, "erase_forbidden");
    if (!request.headers.get("content-type")?.toLowerCase().startsWith("application/json")) {
      return failure(415, "erase_request_invalid");
    }
    const raw = await readBoundedBody(request, MAX_BODY_BYTES);
    if (raw === undefined) return failure(413, "erase_request_invalid");
    let body: unknown;
    try {
      body = JSON.parse(raw.toString("utf8"));
    } catch {
      return failure(401, "erase_unauthorized");
    }
    if (!isObject(body)) return failure(401, "erase_unauthorized");

    if (body.mode === "challenge") {
      if (Object.keys(body).length !== 1) return failure(400, "erase_request_invalid");
      return reply(200, { ...issueChallenge(), origin: config.origin, namespace: ERASE_NAMESPACE });
    }

    // Everything before a verified signature answers the same 401: nothing about the request is confirmed.
    const mode = body.mode;
    const caseRef = body.caseRef;
    const challenge = request.headers.get(ERASE_CHALLENGE_HEADER);
    const signature = decodeSignature(request.headers.get(ERASE_SIGNATURE_HEADER));
    const nonce = challengeNonce(challenge);
    if ((mode !== "preview" && mode !== "execute") || typeof caseRef !== "string" || !CASE_REF.test(caseRef) ||
      signature === undefined || nonce === undefined || challenge === null) {
      return failure(401, "erase_unauthorized");
    }
    if (used.has(nonce)) return failure(401, "erase_unauthorized");
    if (verifying >= MAX_VERIFICATIONS) return failure(429, "erase_busy");
    verifying++;
    let verdict: "valid" | "invalid" | "unavailable";
    try {
      verdict = await sshVerify(config.sshKeygen ?? "ssh-keygen", keyBlob, eraseSigningMessage({
        origin: config.origin,
        mode,
        caseRef,
        challenge,
        bodySha256: createHash("sha256").update(raw).digest("hex"),
      }), signature);
    } finally {
      verifying--;
    }
    if (verdict === "unavailable") return failure(503, "erase_unavailable");
    if (verdict !== "valid") return failure(401, "erase_unauthorized");
    // One use: checked and set with no await between, so two copies of one signed request cannot both pass.
    const now = Date.now();
    const expiresAt = Number(CHALLENGE.exec(challenge)![1]);
    // Verification takes time: the challenge must still be alive once the signature is known good.
    if (expiresAt <= now) return failure(401, "erase_unauthorized");
    for (const [spent, expires] of used) if (expires <= now) used.delete(spent);
    if (used.has(nonce)) return failure(401, "erase_unauthorized");
    if (used.size >= MAX_USED_CHALLENGES) return failure(429, "erase_busy");
    used.set(nonce, expiresAt);

    let parsed: EraseRequest;
    try {
      parsed = parseRequest(body, mode);
    } catch (error) {
      return failure(400, error instanceof RequestError ? error.message : "erase_request_invalid");
    }

    try {
      const plan = await buildPlan(context, parsed);
      if (parsed.mode === "preview") return reply(200, describe(parsed, plan));
      if (parsed.planDigest !== plan.digest) return failure(409, "erase_plan_stale");
      if (executing) return failure(409, "erase_busy");
      executing = true;
      try {
        return await execute(context, parsed, plan);
      } finally {
        executing = false;
      }
    } catch (error) {
      if (error instanceof UnsafePathError) return failure(409, "erase_path_unsafe");
      writeDiagnostic("erase failed before any deletion completed");
      return failure(500, "erase_failed");
    }
  };
}

function parseRequest(body: Record<string, unknown>, mode: "preview" | "execute"): EraseRequest {
  const allowed = new Set(["mode", "caseRef", "identity", "subjects", "ownerDids", ...(mode === "execute" ? ["planDigest"] : [])]);
  if (Object.keys(body).some((key) => !allowed.has(key))) throw new RequestError("erase_request_invalid");
  const identity = body.identity;
  if (identity !== "openkey" && identity !== "wallet") throw new RequestError("erase_request_invalid");
  const subjects = identifierList(body.subjects, (value) =>
    value.length >= 1 && value.length <= MAX_SUBJECT_LENGTH && !/[\u0000-\u001f]/.test(value));
  const ownerDids = identifierList(body.ownerDids, (value) => canonicalOwnerDid(value) === value);
  // Native state is per owner DID, so both routes need at least one verified canonical DID; otherwise the native tenant would go unchecked.
  if (ownerDids.length === 0 || (identity === "openkey" ? subjects.length === 0 : subjects.length !== 0)) {
    throw new RequestError("erase_request_invalid");
  }
  let planDigest: string | undefined;
  if (mode === "execute") {
    if (typeof body.planDigest !== "string" || !/^[0-9a-f]{64}$/.test(body.planDigest)) {
      throw new RequestError("erase_request_invalid");
    }
    planDigest = body.planDigest;
  }
  return {
    mode,
    caseRef: body.caseRef as string,
    identity,
    subjects: [...new Set(subjects)],
    ownerDids: [...new Set(ownerDids)],
    ...(planDigest === undefined ? {} : { planDigest }),
  };
}

function identifierList(value: unknown, valid: (value: string) => boolean): string[] {
  if (!Array.isArray(value) || value.length > MAX_IDENTIFIERS ||
    !value.every((item): item is string => typeof item === "string" && valid(item))) {
    throw new RequestError("erase_request_invalid");
  }
  return value;
}

async function buildPlan(config: Context, request: EraseRequest): Promise<Plan> {
  const { targets, unresolved } = await resolveTargets(config, request);
  const states: TargetState[] = [];
  for (const target of targets) states.push(await inspect(config, target));
  // Names, presence and each entry's identity and change times: a directory or file replaced by a same-named one,
  // or a tenant recreated, no longer matches the preview. The epoch ties a preview to this running process.
  const digest = createHash("sha256").update(JSON.stringify({
    v: 2,
    epoch: config.epoch,
    case: request.caseRef,
    identity: request.identity,
    targets: states.map(({ target, present, files, fingerprint }) => [target.surface, target.kind, basename(target.root), present, [...files].sort(), fingerprint]),
    unresolved,
  })).digest("hex");
  return { states, unresolved, digest };
}

/** Every OAuth tenant directory of one surface: open ones in either layout, and closed ones. */
async function oauthTenants(store: RemoteTenantStore): Promise<Array<{ name: string; root: string; parent: string }>> {
  const tenants: Array<{ name: string; root: string; parent: string }> = [];
  for (const parent of [store.tenantsDirectory, store.closedTenantsDirectory]) {
    const names = await readdir(parent).catch((error: unknown) => {
      if (isErrno(error, "ENOENT")) return [];
      throw error;
    });
    for (const name of names) {
      const known = parent === store.closedTenantsDirectory
        ? CLOSED_TENANT.test(name)
        : TENANT_ID.test(name) || MCP_APP_TENANT_ID.test(name);
      if (known) tenants.push({ name, root: join(parent, name), parent });
    }
  }
  if (tenants.length > MAX_SCAN_TENANTS) throw new Error("scan_limit");
  return tenants.sort((left, right) => (left.root < right.root ? -1 : 1));
}

/** Tenant roots from the stores' own derivations; a wallet case also scans recorded owner bindings. */
async function resolveTargets(
  config: EraseConfig,
  request: EraseRequest,
): Promise<{ targets: Target[]; unresolved: Unresolved }> {
  const targets: Target[] = [];
  const unresolved: Unresolved = { ambiguous: 0, withoutOwnerBinding: 0 };
  const owners = new Set(request.ownerDids);
  if (request.identity === "openkey") {
    for (const { label, store } of config.surfaces) {
      // The names start with the person, so no MCP app has to be known.
      const prefixes = request.subjects.flatMap((subject) => store.tenantNamePrefixes(subject));
      for (const { name, root, parent } of await oauthTenants(store)) {
        if (!prefixes.some((prefix) => name.startsWith(prefix))) continue;
        const bindings = await readBindings(root);
        // The case names the subject's owner DIDs; a tenant bound to another account is not this person's.
        if (owners.size > 0 && (bindings.unreadable || [...bindings.dids].some((did) => !owners.has(did)))) {
          unresolved.ambiguous++;
          continue;
        }
        targets.push({ surface: label, kind: "oauth", root, parent });
      }
    }
  } else {
    for (const { label, store } of config.surfaces) {
      const tenants = await Promise.all((await oauthTenants(store)).map(async (tenant) => ({
        ...tenant, person: PERSON.exec(tenant.name)?.[1], bindings: await readBindings(tenant.root),
      })));
      // An MCP app that never completed an approval records no owner itself; another one of the same person does.
      const ownersOf = new Map<string, Set<string>>();
      for (const { person, bindings } of tenants) {
        if (person === undefined) continue;
        const dids = ownersOf.get(person) ?? new Set();
        for (const did of bindings.dids) dids.add(did);
        ownersOf.set(person, dids);
      }
      for (const { person, bindings, root, parent } of tenants) {
        const dids = bindings.dids.size > 0 || person === undefined ? bindings.dids : ownersOf.get(person)!;
        if (bindings.unreadable) {
          unresolved.ambiguous++;
        } else if (dids.size === 0) {
          unresolved.withoutOwnerBinding++;
        } else if ([...dids].every((did) => owners.has(did))) {
          targets.push({ surface: label, kind: "oauth", root, parent });
        } else if ([...dids].some((did) => owners.has(did))) {
          unresolved.ambiguous++;
        }
      }
    }
  }
  for (const did of request.ownerDids) {
    const root = config.nativeStore.nativeTenantStateRoot(did);
    const grant = await readJsonFile(join(root, ".tinycloud", "native-grant.json"));
    const bound = isObject(grant) && typeof grant.ownerDid === "string" ? canonicalOwnerDid(grant.ownerDid) : undefined;
    if (grant !== undefined && bound !== did) {
      unresolved.ambiguous++;
      continue;
    }
    targets.push({ surface: "native", kind: "native", root, parent: config.nativeStore.nativeTenantsDirectory });
  }
  return { targets, unresolved };
}

/** Owner DIDs a tenant records: its profile's owner and every pending approval's owners. */
async function readBindings(root: string): Promise<{ dids: Set<string>; unreadable: boolean }> {
  const dids = new Set<string>();
  let unreadable = false;
  const take = (value: unknown): void => {
    const canonical = typeof value === "string" ? canonicalOwnerDid(value.split("#", 1)[0]!) : undefined;
    if (canonical === undefined) unreadable = true;
    else dids.add(canonical);
  };
  const agent = join(root, AGENT_DIRECTORY);
  const profile = await readJsonFile(join(agent, "profile.json"));
  if (profile === null) {
    unreadable = true;
  } else if (isObject(profile) && profile.ownerDid !== undefined) {
    take(profile.ownerDid);
  }
  const pendingDirectory = join(agent, "pending");
  const names = await readdir(pendingDirectory).catch((error: unknown) => {
    if (isErrno(error, "ENOENT") || isErrno(error, "ENOTDIR")) return [];
    throw error;
  });
  for (const name of names) {
    if (!/\.json(\.processing)?$/.test(name)) continue;
    const pending = await readJsonFile(join(pendingDirectory, name));
    if (!isObject(pending) || !Array.isArray(pending.ownerDids)) {
      unreadable = true;
      continue;
    }
    for (const did of pending.ownerDids) take(did);
  }
  return { dids, unreadable };
}

/** Parsed JSON; `undefined` when absent; `null` when unreadable or not JSON. */
async function readJsonFile(path: string): Promise<unknown> {
  try {
    const info = await lstat(path);
    if (!info.isFile() || info.size > MAX_BINDING_FILE_BYTES) return null;
    return JSON.parse(await readFile(path, "utf8")) as unknown;
  } catch (error) {
    return isErrno(error, "ENOENT") || isErrno(error, "ENOTDIR") ? undefined : null;
  }
}

/**
 * What one target holds, refusing anything that is not a plain directory tree inside its fixed parent: a symlink
 * anywhere, a parent that resolves elsewhere, or a special file.
 */
async function inspect(config: Context, target: Target): Promise<TargetState> {
  let info;
  try {
    info = await lstat(target.root, { bigint: true });
  } catch (error) {
    if (isErrno(error, "ENOENT")) return { target, present: false, files: [], fingerprint: "absent" };
    throw error;
  }
  const name = basename(target.root);
  if (!info.isDirectory() || info.isSymbolicLink() ||
    !(TENANT_ID.test(name) || MCP_APP_TENANT_ID.test(name) || CLOSED_TENANT.test(name))) throw new UnsafePathError();
  const stateReal = await realpath(config.stateDir);
  const parentReal = await realpath(target.parent);
  if (parentReal !== join(stateReal, relative(config.stateDir, target.parent)) ||
    await realpath(target.root) !== join(parentReal, basename(target.root))) {
    throw new UnsafePathError();
  }
  const files: string[] = [];
  const identities: string[] = [];
  const identify = (name: string, stat: { dev: bigint; ino: bigint; size: bigint; mode: bigint; mtimeNs: bigint; ctimeNs: bigint }): void => {
    identities.push(`${name}:${stat.dev}:${stat.ino}:${stat.size}:${stat.mode}:${stat.mtimeNs}:${stat.ctimeNs}`);
  };
  identify(".", info);
  const walk = async (directory: string, depth: number): Promise<void> => {
    if (depth > MAX_TREE_DEPTH) throw new UnsafePathError();
    for (const entry of await readdir(directory, { withFileTypes: true })) {
      const path = join(directory, entry.name);
      const name = relative(target.root, path).split("\\").join("/");
      if (entry.isDirectory()) {
        identify(name, await lstat(path, { bigint: true }));
        await walk(path, depth + 1);
      } else if (entry.isFile()) {
        if (files.length >= MAX_TENANT_FILES) throw new UnsafePathError();
        files.push(name);
        identify(name, await lstat(path, { bigint: true }));
      } else {
        throw new UnsafePathError();
      }
    }
  };
  await walk(target.root, 0);
  const fingerprint = createHash("sha256").update(identities.sort().join("\n")).digest("hex");
  return { target, present: true, files, fingerprint };
}

function categoryOf(file: string): string {
  const inAgent = file.startsWith(`${AGENT_DIRECTORY}/`) ? file.slice(AGENT_DIRECTORY.length + 1) : undefined;
  if (inAgent !== undefined) {
    if (inAgent.startsWith("pending/")) return "pending";
    const known: Record<string, string> = {
      "key.json": "key",
      "profile.json": "profile",
      "session.json": "session",
      "additional-delegations.json": "additional-delegations",
      "auth-requests.json": "auth-requests",
      "tc-apps.json": "tc-apps",
    };
    return known[inAgent] ?? "other";
  }
  if (file === ".tinycloud/connection.json") return "connection";
  return file === ".tinycloud/native-grant.json" ? "native-grant" : "other";
}

/** Existence, file categories and counts only: no contents and no identifiers. */
function describe(request: EraseRequest, plan: Plan): Record<string, unknown> {
  return {
    mode: "preview",
    caseRef: request.caseRef,
    planDigest: plan.digest,
    targets: plan.states.map(summarize),
    totals: totals(plan.states),
    unresolved: plan.unresolved,
    ...(request.identity === "wallet" ? {
      note: "A wallet DID finds only tenants whose files record that owner. A tenant that never completed an approval records no owner and holds only the connector's own key and session identifiers. A closed tenant can also have no recorded owner and hold only a saved timezone. Such a tenant cannot be attributed from a wallet.",
    } : {}),
  };
}

function summarize({ target, present, files }: TargetState): Record<string, unknown> {
  const categories: Record<string, number> = {};
  for (const file of files) categories[categoryOf(file)] = (categories[categoryOf(file)] ?? 0) + 1;
  return { surface: target.surface, kind: target.kind, present, files: files.length, categories };
}

function totals(states: readonly TargetState[]): { present: number; files: number } {
  return {
    present: states.filter((state) => state.present).length,
    files: states.reduce((sum, state) => sum + state.files.length, 0),
  };
}

async function execute(config: Context, request: EraseRequest, plan: Plan): Promise<Response> {
  const deadline = Date.now() + (config.executeMs ?? DEFAULT_EXECUTE_MS);
  const roots = plan.states.map(({ target }) => target.root);
  if (!await config.fence.fence(roots, config.drainMs ?? DEFAULT_DRAIN_MS)) return failure(503, "erase_busy");
  try {
    // The same plan, read again with new writers refused and the old ones finished.
    const fenced = await buildPlan(config, request);
    if (fenced.digest !== plan.digest) return failure(409, "erase_plan_stale");
    let interrupted = false;
    for (const state of fenced.states) {
      if (!state.present) continue;
      if (Date.now() > deadline) break;
      try {
        // Checked again immediately before deleting: nothing between the read and the delete may have moved.
        await inspect(config, state.target);
        await rm(state.target.root, { recursive: true, force: false });
      } catch {
        // Other targets still go ahead; what is left is read back below, never assumed.
        interrupted = true;
      }
    }
    for (const { store } of config.surfaces) for (const { target } of fenced.states) store.forgetTenant(target.root);
    const remaining: Record<string, unknown>[] = [];
    for (const { target } of fenced.states) {
      const left = await lstat(target.root).then(() => true, (error: unknown) => !isErrno(error, "ENOENT"));
      if (left) remaining.push({ surface: target.surface, kind: target.kind });
    }
    if (remaining.length > 0) {
      writeDiagnostic(`erase incomplete: remaining=${remaining.length}`);
      return reply(500, { status: "partial", caseRef: request.caseRef, remaining, interrupted, unresolved: fenced.unresolved });
    }
    writeDiagnostic(`erase complete: targets=${fenced.states.length} files=${totals(fenced.states).files}`);
    // Targets that were found and verified absent are reported as such; a case with tenants that could not be
    // attributed is not reported as satisfied.
    const complete = fenced.unresolved.ambiguous === 0 && fenced.unresolved.withoutOwnerBinding === 0;
    return reply(200, {
      status: complete ? "erased" : "targets_erased",
      caseRef: request.caseRef,
      complete,
      verifiedAbsent: fenced.states.map(({ target }) => ({ surface: target.surface, kind: target.kind })),
      erased: totals(fenced.states),
      unresolved: fenced.unresolved,
    });
  } finally {
    config.fence.release(roots);
  }
}

function decodeSignature(header: string | null): string | undefined {
  if (header === null || header.length === 0 || header.length > Math.ceil(MAX_SIGNATURE_BYTES / 3) * 4 ||
    !/^[A-Za-z0-9+/]+={0,2}$/.test(header)) return undefined;
  const armored = Buffer.from(header, "base64").toString("latin1");
  return /^-----BEGIN SSH SIGNATURE-----\n[A-Za-z0-9+/=\n]+-----END SSH SIGNATURE-----\n?$/.test(armored) ? armored : undefined;
}

/** `ssh-keygen -Y verify` against an allowed-signers file built here from the pinned key alone. */
async function sshVerify(
  keygen: string,
  keyBlob: string,
  message: string,
  armoredSignature: string,
): Promise<"valid" | "invalid" | "unavailable"> {
  let directory: string | undefined;
  try {
    directory = await mkdtemp(join(tmpdir(), "tc-erase-"));
    const allowed = join(directory, "allowed_signers");
    const signature = join(directory, "signature");
    await writeFile(allowed, `${PRINCIPAL} namespaces="${ERASE_NAMESPACE}" ssh-ed25519 ${keyBlob}\n`, { mode: 0o600 });
    await writeFile(signature, armoredSignature, { mode: 0o600 });
    return await new Promise((resolve) => {
      const child = spawn(
        keygen,
        ["-Y", "verify", "-f", allowed, "-I", PRINCIPAL, "-n", ERASE_NAMESPACE, "-s", signature],
        { stdio: ["pipe", "ignore", "ignore"], env: { PATH: process.env.PATH ?? "/usr/bin:/bin" } },
      );
      const timer = setTimeout(() => {
        child.kill("SIGKILL");
        resolve("unavailable");
      }, VERIFY_TIMEOUT_MS);
      child.once("error", () => {
        clearTimeout(timer);
        resolve("unavailable");
      });
      child.once("close", (code) => {
        clearTimeout(timer);
        resolve(code === 0 ? "valid" : "invalid");
      });
      child.stdin.on("error", () => undefined);
      child.stdin.end(message);
    });
  } catch {
    return "unavailable";
  } finally {
    if (directory !== undefined) await rm(directory, { recursive: true, force: true }).catch(() => undefined);
  }
}

async function readBoundedBody(request: Request, maxBytes: number): Promise<Buffer | undefined> {
  const declared = Number(request.headers.get("content-length"));
  if (Number.isFinite(declared) && declared > maxBytes) return undefined;
  if (request.body === null) return Buffer.alloc(0);
  const reader = request.body.getReader();
  const chunks: Buffer[] = [];
  let total = 0;
  try {
    for (;;) {
      const { done, value } = await reader.read();
      if (done) break;
      total += value.byteLength;
      if (total > maxBytes) {
        await reader.cancel();
        return undefined;
      }
      chunks.push(Buffer.from(value));
    }
  } finally {
    reader.releaseLock();
  }
  return Buffer.concat(chunks);
}

function reply(status: number, value: unknown): Response {
  return Response.json(value, { status, headers: { "cache-control": "no-store" } });
}

function failure(status: number, error: string, headers: Record<string, string> = {}): Response {
  return Response.json({ error }, { status, headers: { "cache-control": "no-store", ...headers } });
}

function isObject(value: unknown): value is Record<string, unknown> {
  return typeof value === "object" && value !== null && !Array.isArray(value);
}

function isErrno(error: unknown, code: string): boolean {
  return isObject(error) && error.code === code;
}

function writeDiagnostic(message: string): void {
  process.stderr.write(`[tinycloud-mcp-http] ${message}\n`);
}
