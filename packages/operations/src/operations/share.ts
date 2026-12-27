import { randomUUID } from "node:crypto";
import { z } from "zod";
import {
  extractSiweExpiration,
  type IKVService,
  type PermissionEntry,
  type TinyCloudNode,
} from "@tinycloud/node-sdk";
import {
  parseSignedCompactUcanAttenuation,
  parseSignedSiweCacao,
  revokePolicyRootV3,
} from "@tinycloud/sdk-core";
import { signCompactUcanAuthorization } from "@tinycloud/share-envelope";
import { LINK_MIN_LIFE_SECONDS } from "@tinycloud/share-envelope/links";
import {
  createNativeShare,
  historyRecordForPublishedShare,
  inspectShare,
  listShares,
  parseNativeShareUrl,
  receiveShare,
  renewNativeShare,
  revokeShare,
  SHARE_RENEWAL_MAX_MS,
  ShareReceiveError,
  ShareRenewalError,
  ShareRevocationIncompleteError,
  shareRenewalWindow,
  type NativeShareResult,
  type NativeSharingService,
  type PublishedShare,
  type SenderShareRecord,
  type SenderShareRecordStorage,
  type ShareRevocationAdapter,
} from "@tinycloud/share-sdk";
import {
  ARTIFACT_MANIFEST_NAME,
  ArtifactError,
  artifactVersionFilePath,
  artifactVersionsPrefix,
  assertArtifactId,
  listArtifactVersions,
  newArtifactId,
  parseArtifactVersionPath,
  publishArtifactVersion,
  sha256Hex,
  type ArtifactStore,
  type ArtifactVersionResult,
} from "@tinycloud/share-sdk/artifact";

import type {
  CapabilityRequirement,
  OperationContext,
  OperationDefinition,
  OperationExecutionOutcome,
  OperationExposure,
  OperationSensitivity,
  RuntimeOperationContext,
  TinyCloudPosture,
} from "../contract.js";
import { evaluateOperationAuthority } from "../authority.js";
import { operationError, type OperationErrorCode } from "../errors.js";
import { authorizationFailure, nodeRevocationOf } from "../kv-failure.js";
import { openProfileShareHistory } from "../share-history.js";
import { resolveGenericKvSpace, resolveSpace, runtimeContext } from "./exploration.js";
import { executeShareEmailOperation, type ShareEmailInput, type ShareEmailOutput } from "./share-email.js";

const SHARE_ORIGIN = "https://share.tinycloud.xyz";
const MIN_SECONDS = LINK_MIN_LIFE_SECONDS;
const MAX_SECONDS = SHARE_RENEWAL_MAX_MS / 1000;
const DEFAULT_SECONDS = 7 * 86_400;
const MAX_CONTENT_BYTES = 1_048_576;
const MAX_LIST_PAGES = 1000;
const FILENAME = /^[A-Za-z0-9][A-Za-z0-9._-]{0,99}$/;
const MEDIA_TYPES: Readonly<Record<string, string>> = {
  md: "text/markdown",
  markdown: "text/markdown",
  txt: "text/plain",
  html: "text/html",
  htm: "text/html",
  json: "application/json",
  csv: "text/csv",
  xml: "application/xml",
  svg: "image/svg+xml",
};

function inferMediaType(filename: string, explicit?: string): string {
  if (explicit !== undefined && explicit.trim().length > 0) return explicit.trim();
  const ext = filename.split(".").at(-1)?.toLowerCase() ?? "";
  return MEDIA_TYPES[ext] ?? "text/plain";
}

function kvErrorCode(error: unknown): string | undefined {
  return typeof error === "object" && error !== null && "code" in error && typeof error.code === "string"
    ? error.code
    : undefined;
}

function kvArtifactStore(kv: IKVService): ArtifactStore {
  return {
    async put(key, bytes, options) {
      const written = await kv.put(key, bytes.slice(), {
        ifNoneMatch: options.ifNoneMatch,
        contentType: options.contentType ?? "application/octet-stream",
      });
      if (written.ok) return "created";
      if (kvErrorCode(written.error) === "KV_PRECONDITION_FAILED") return "exists";
      throw new ArtifactError("storage", `could not write ${key}: ${kvErrorCode(written.error) ?? "unknown error"}`, { cause: written.error });
    },
    async get(key) {
      const read = await kv.get<Uint8Array>(key, { binary: true });
      if (read.ok) return new Uint8Array(read.data.data);
      if (kvErrorCode(read.error) === "KV_NOT_FOUND") return undefined;
      throw new ArtifactError("storage", `could not read ${key}: ${kvErrorCode(read.error) ?? "unknown error"}`, { cause: read.error });
    },
    async list(prefix) {
      const keys: string[] = [];
      let cursor: string | undefined;
      for (let page = 0; page < MAX_LIST_PAGES; page += 1) {
        const listed = await kv.list({ prefix, ...(cursor === undefined ? {} : { cursor }) });
        if (!listed.ok) throw new ArtifactError("storage", `could not list ${prefix}: ${kvErrorCode(listed.error) ?? "unknown error"}`, { cause: listed.error });
        keys.push(...listed.data.keys);
        if (listed.data.truncated !== true) return keys;
        if (listed.data.nextCursor === undefined) throw new ArtifactError("storage", `listing ${prefix} was truncated without a cursor`);
        cursor = listed.data.nextCursor;
      }
      throw new ArtifactError("storage", `listing ${prefix} exceeded ${MAX_LIST_PAGES} pages`);
    },
  };
}

function withoutBearer(value: string): string {
  return value.replace(/^Bearer\s+/i, "").trim();
}

function fail<T>(code: OperationErrorCode, message: string, retryable = false): OperationExecutionOutcome<T> {
  return { status: "error", error: operationError(code, message, { retryable }) };
}

function resolveSessionExpiry(node: ShareNode, nowMs: number, requestedSeconds: number | undefined):
  | { readonly ok: true; readonly expiresAt: Date; readonly clamped: boolean }
  | { readonly ok: false; readonly code: OperationErrorCode; readonly message: string } {
  let expiresAtMs = nowMs + (requestedSeconds ?? DEFAULT_SECONDS) * 1000;
  let clamped = false;
  if (node.isSessionOnly && node.restorableSession?.siwe !== undefined) {
    let sessionEnd: Date | undefined;
    try { sessionEnd = extractSiweExpiration(node.restorableSession.siwe); } catch { sessionEnd = undefined; }
    if (sessionEnd === undefined) {
      return { ok: false, code: "AUTH_REQUIRED", message: "This session's expiry cannot be read." };
    }
    if (sessionEnd.getTime() <= nowMs + 60_000) {
      return { ok: false, code: "AUTH_REQUIRED", message: "This session ends too soon to create or renew a share." };
    }
    if (expiresAtMs > sessionEnd.getTime()) {
      if (requestedSeconds !== undefined) {
        return { ok: false, code: "INPUT_INVALID", message: "expiresInSeconds goes beyond the end of this session." };
      }
      expiresAtMs = sessionEnd.getTime();
      clamped = true;
    }
  }
  const expiresAt = new Date(Math.floor(expiresAtMs / 1000) * 1000);
  if ((expiresAt.getTime() - nowMs) / 1000 < MIN_SECONDS) {
    return { ok: false, code: "INPUT_INVALID", message: "The share would last less than two minutes." };
  }
  return { ok: true, expiresAt, clamped };
}

function extractNodeRevokeMessage(body: string): string {
  return body.replace(/[\u0000-\u001f\u007f]+/g, " ").trim().slice(0, 200);
}

// ============================================================================
// Schemas
// ============================================================================

export interface SharePublishInput {
  readonly content: string;
  readonly filename: string;
  readonly recipient?: string;
  readonly mediaType?: string;
  readonly expiresInSeconds?: number;
  readonly renewInSeconds?: number;
  readonly artifactId?: string;
  readonly note?: string;
}

export interface SharePublishOutput {
  readonly shared: boolean;
  readonly target: "anyone" | "email";
  readonly shareId: string;
  readonly filename: string;
  readonly mediaType?: string;
  readonly url?: string;
  readonly recipient?: string;
  readonly delivery?: "sent" | "failed";
  readonly revoked?: boolean;
  readonly expiresAt: string;
  readonly renewUntil?: string;
  readonly artifactId?: string;
  readonly version?: number;
  readonly created?: boolean;
  readonly expiryClamped?: boolean;
  readonly message: string;
}

const SharePublishInputSchema: z.ZodType<SharePublishInput, z.ZodTypeDef, SharePublishInput> = z.object({
  content: z.string().min(1).refine((value) => new TextEncoder().encode(value).byteLength <= MAX_CONTENT_BYTES, {
    message: `content is longer than ${MAX_CONTENT_BYTES} bytes`,
  }),
  filename: z.string().regex(FILENAME, "filename must be 1-100 characters of A-Z, a-z, 0-9, '.', '_' or '-', starting with a letter or digit")
    .refine((value) => !value.includes("..") && value !== ARTIFACT_MANIFEST_NAME, {
      message: `filename must not contain '..' or be '${ARTIFACT_MANIFEST_NAME}'`,
    }),
  recipient: z.string().min(3).max(254).optional(),
  mediaType: z.string().min(3).max(120).optional(),
  expiresInSeconds: z.number().int().min(MIN_SECONDS).max(MAX_SECONDS).optional(),
  renewInSeconds: z.number().int().min(MIN_SECONDS).max(MAX_SECONDS).optional(),
  artifactId: z.string().min(3).max(63).optional(),
  note: z.string().max(1024).optional(),
}).strict();

const SharePublishOutputSchema: z.ZodType<SharePublishOutput> = z.object({
  shared: z.boolean(),
  target: z.enum(["anyone", "email"]),
  shareId: z.string(),
  filename: z.string(),
  mediaType: z.string().optional(),
  url: z.string().optional(),
  recipient: z.string().optional(),
  delivery: z.enum(["sent", "failed"]).optional(),
  revoked: z.boolean().optional(),
  expiresAt: z.string(),
  renewUntil: z.string().optional(),
  artifactId: z.string().optional(),
  version: z.number().int().positive().optional(),
  created: z.boolean().optional(),
  expiryClamped: z.boolean().optional(),
  message: z.string(),
}).strict();

export interface ShareOpenInput {
  readonly url?: string;
  readonly artifactId?: string;
  readonly version?: number;
  readonly inspectOnly?: boolean;
  readonly maxBytes?: number;
}

export interface ShareOpenArtifactFile {
  readonly filename: string;
  readonly bytes: number;
  readonly sha256: string;
  readonly content?: string;
}

export interface ShareOpenOutput {
  readonly mode: "link" | "artifact";
  readonly target?: "anyone" | "email" | "email-domain" | "recipient-did";
  readonly shareId?: string;
  readonly filename?: string;
  readonly mediaType?: string;
  readonly bytes?: number;
  readonly content?: string;
  readonly expiresAt?: string;
  readonly canEdit: boolean;
  readonly inspectedOnly?: boolean;
  readonly authorizationRequired?: boolean;
  readonly authorizationMethod?: string;
  readonly continueUrl?: string;
  readonly artifactId?: string;
  readonly version?: number;
  readonly versions?: readonly number[];
  readonly createdAt?: string;
  readonly parent?: number | null;
  readonly note?: string;
  readonly files?: readonly ShareOpenArtifactFile[];
  readonly message?: string;
}

const ShareOpenInputSchema: z.ZodType<ShareOpenInput, z.ZodTypeDef, ShareOpenInput> = z.object({
  url: z.string().min(1).max(32_768).optional(),
  artifactId: z.string().min(3).max(63).optional(),
  version: z.number().int().positive().optional(),
  inspectOnly: z.boolean().optional(),
  maxBytes: z.number().int().min(1).max(MAX_CONTENT_BYTES).optional(),
}).strict();

const ShareOpenArtifactFileSchema: z.ZodType<ShareOpenArtifactFile> = z.object({
  filename: z.string(),
  bytes: z.number().int().nonnegative(),
  sha256: z.string(),
  content: z.string().optional(),
}).strict();

const ShareOpenOutputSchema: z.ZodType<ShareOpenOutput> = z.object({
  mode: z.enum(["link", "artifact"]),
  target: z.enum(["anyone", "email", "email-domain", "recipient-did"]).optional(),
  shareId: z.string().optional(),
  filename: z.string().optional(),
  mediaType: z.string().optional(),
  bytes: z.number().int().nonnegative().optional(),
  content: z.string().optional(),
  expiresAt: z.string().optional(),
  canEdit: z.boolean(),
  inspectedOnly: z.boolean().optional(),
  authorizationRequired: z.boolean().optional(),
  authorizationMethod: z.string().optional(),
  continueUrl: z.string().optional(),
  artifactId: z.string().optional(),
  version: z.number().int().positive().optional(),
  versions: z.array(z.number().int().positive()).optional(),
  createdAt: z.string().optional(),
  parent: z.number().int().positive().nullable().optional(),
  note: z.string().optional(),
  files: z.array(ShareOpenArtifactFileSchema).optional(),
  message: z.string().optional(),
}).strict();

export interface ShareManageInput {
  readonly action: "list" | "versions" | "revoke" | "renew";
  readonly shareId?: string;
  readonly artifactId?: string;
  readonly expiresInSeconds?: number;
}

export interface ShareManageListItem {
  readonly shareId: string;
  readonly target: string;
  readonly recipient?: string;
  readonly filename?: string;
  readonly status: "active" | "expired" | "revoked";
  readonly expiresAt: string;
  readonly renewUntil?: string;
  readonly artifactId?: string;
  readonly version?: number;
}

export interface ShareManageArtifactVersion {
  readonly version: number;
  readonly complete: boolean;
  readonly corrupt?: boolean;
  readonly createdAt?: string;
  readonly parent?: number | null;
  readonly note?: string;
  readonly files?: readonly { readonly path: string; readonly bytes: number; readonly sha256: string }[];
  readonly shares: readonly string[];
}

export interface ShareManageOutput {
  readonly action: "list" | "versions" | "revoke" | "renew";
  readonly shares?: readonly ShareManageListItem[];
  readonly artifactId?: string;
  readonly versions?: readonly ShareManageArtifactVersion[];
  readonly shareId?: string;
  readonly renewedFrom?: string;
  readonly target?: string;
  readonly revoked?: boolean;
  readonly revokedAt?: string;
  readonly delegationCid?: string;
  readonly url?: string;
  readonly expiresAt?: string;
  readonly renewUntil?: string;
  readonly expiryClamped?: boolean;
  readonly message?: string;
}

const ShareManageInputSchema: z.ZodType<ShareManageInput, z.ZodTypeDef, ShareManageInput> = z.object({
  action: z.enum(["list", "versions", "revoke", "renew"]),
  shareId: z.string().min(1).max(256).optional(),
  artifactId: z.string().min(3).max(63).optional(),
  expiresInSeconds: z.number().int().min(MIN_SECONDS).max(MAX_SECONDS).optional(),
}).strict();

const ShareManageListItemSchema: z.ZodType<ShareManageListItem> = z.object({
  shareId: z.string(),
  target: z.string(),
  recipient: z.string().optional(),
  filename: z.string().optional(),
  status: z.enum(["active", "expired", "revoked"]),
  expiresAt: z.string(),
  renewUntil: z.string().optional(),
  artifactId: z.string().optional(),
  version: z.number().int().positive().optional(),
}).strict();

const ShareManageArtifactVersionSchema: z.ZodType<ShareManageArtifactVersion> = z.object({
  version: z.number().int().positive(),
  complete: z.boolean(),
  corrupt: z.boolean().optional(),
  createdAt: z.string().optional(),
  parent: z.number().int().positive().nullable().optional(),
  note: z.string().optional(),
  files: z.array(z.object({
    path: z.string(),
    bytes: z.number().int().nonnegative(),
    sha256: z.string(),
  }).strict()).optional(),
  shares: z.array(z.string()),
}).strict();

const ShareManageOutputSchema: z.ZodType<ShareManageOutput> = z.object({
  action: z.enum(["list", "versions", "revoke", "renew"]),
  shares: z.array(ShareManageListItemSchema).optional(),
  artifactId: z.string().optional(),
  versions: z.array(ShareManageArtifactVersionSchema).optional(),
  shareId: z.string().optional(),
  renewedFrom: z.string().optional(),
  target: z.string().optional(),
  revoked: z.boolean().optional(),
  revokedAt: z.string().optional(),
  delegationCid: z.string().optional(),
  url: z.string().optional(),
  expiresAt: z.string().optional(),
  renewUntil: z.string().optional(),
  expiryClamped: z.boolean().optional(),
  message: z.string().optional(),
}).strict();

// ============================================================================
// Node surface & injectable ports
// ============================================================================

export interface ShareNativeService extends NativeSharingService {
  preflightGenerate(params: { readonly path: string; readonly actions: string[]; readonly expiry: Date }): "ok" | "caveated" | "not-covered";
  decodeLink(token: string): {
    readonly spaceId: string;
    readonly path: string;
    readonly keyDid?: string;
    readonly delegation?: { readonly cid?: string; readonly authHeader?: string; readonly expiry?: string | Date };
  };
}

export type ShareNode = Pick<TinyCloudNode,
  | "isSessionOnly"
  | "restorableSession"
  | "session"
  | "sessionDid"
  | "credentialHolderDid"
  | "activeNodeIdentity"
  | "kvForSpace"
  | "signSessionBytes"
  | "signOwnerRevocation"
  | "spaceId"
  | "resourceTransport"> & {
  readonly sharing: ShareNativeService;
};

export interface SharePorts {
  readonly shareOrigin: string;
  readonly openHistory: (input: { readonly profile: string; readonly node: ShareNode }) => SenderShareRecordStorage;
  readonly executeShareEmail: (context: OperationContext, input: ShareEmailInput) => Promise<OperationExecutionOutcome<ShareEmailOutput>>;
  readonly fetch: typeof globalThis.fetch;
  readonly now: () => number;
  readonly createNativeShare: typeof createNativeShare;
  readonly renewNativeShare: typeof renewNativeShare;
  readonly inspectShare: typeof inspectShare;
  readonly receiveShare: typeof receiveShare;
  readonly revokePolicyRootV3: typeof revokePolicyRootV3;
}

const DEFAULT_SHARE_PORTS: SharePorts = {
  shareOrigin: SHARE_ORIGIN,
  openHistory: ({ profile, node }) => openProfileShareHistory({ profile, signSessionBytes: (bytes) => node.signSessionBytes(bytes) }),
  executeShareEmail: executeShareEmailOperation,
  fetch: globalThis.fetch.bind(globalThis),
  now: () => Date.now(),
  createNativeShare,
  renewNativeShare,
  inspectShare,
  receiveShare,
  revokePolicyRootV3,
};

// ============================================================================
// Authority planners
// ============================================================================

async function planSharePublish(
  context: RuntimeOperationContext,
  input: SharePublishInput,
): Promise<readonly CapabilityRequirement[]> {
  const space = resolveGenericKvSpace(context, "default");
  if (input.recipient !== undefined) {
    return [{
      service: "tinycloud.kv",
      space,
      path: "shares/",
      actions: ["tinycloud.kv/get", "tinycloud.kv/metadata", "tinycloud.kv/put", "tinycloud.kv/del"],
    }];
  }
  if (input.artifactId !== undefined) {
    return [{
      service: "tinycloud.kv",
      space,
      path: "artifacts/",
      actions: ["tinycloud.kv/get", "tinycloud.kv/list", "tinycloud.kv/metadata", "tinycloud.kv/put"],
    }];
  }
  return [{
    service: "tinycloud.kv",
    space,
    path: "xyz.tinycloud.share/shares/",
    actions: ["tinycloud.kv/get", "tinycloud.kv/metadata", "tinycloud.kv/put"],
  }];
}

async function planShareOpen(
  context: RuntimeOperationContext,
  input: ShareOpenInput,
): Promise<readonly CapabilityRequirement[]> {
  if (input.artifactId !== undefined && input.url === undefined) {
    return [{
      service: "tinycloud.kv",
      space: resolveGenericKvSpace(context, "default"),
      path: "artifacts/",
      actions: ["tinycloud.kv/get", "tinycloud.kv/list", "tinycloud.kv/metadata"],
    }];
  }
  return [];
}

async function planShareManage(
  context: RuntimeOperationContext,
  input: ShareManageInput,
): Promise<readonly CapabilityRequirement[]> {
  if (input.action === "versions") {
    return [{
      service: "tinycloud.kv",
      space: resolveGenericKvSpace(context, "default"),
      path: "artifacts/",
      actions: ["tinycloud.kv/get", "tinycloud.kv/list", "tinycloud.kv/metadata"],
    }];
  }
  return [];
}

/**
 * The space to read an artifact from: the session's own, where publishing stores it. A hosted connection's session is
 * for the account space and cannot list and read artifacts there; it reads the default space, which the authority
 * planners asked for.
 */
function artifactReadSpace(context: OperationContext, node: ShareNode, artifactId: string): string | undefined {
  const own = node.restorableSession?.spaceId;
  if (own?.split(":").at(-1) !== "account") return own;
  const runtime = runtimeContext(context);
  const readable = evaluateOperationAuthority(
    runtime.runtime.granted as unknown as PermissionEntry[],
    [{ service: "tinycloud.kv", space: own, path: artifactVersionsPrefix(artifactId), actions: ["tinycloud.kv/get", "tinycloud.kv/list"] }],
    (space) => resolveSpace(runtime, space),
  ).satisfied;
  return readable ? own : resolveGenericKvSpace(runtime, "default");
}

/** A node refusal naming a revoked approval keeps its details, from which the hosted server offers a new approval. */
function artifactReadFailure(error: unknown, action: string): OperationExecutionOutcome<never> {
  const cause = error instanceof ArtifactError ? error.cause : undefined;
  const revoked = nodeRevocationOf(cause) === undefined ? undefined : authorizationFailure(cause, action);
  return revoked ?? fail("NODE_ERROR", error instanceof Error ? error.message : `Could not ${action}.`, true);
}

// ============================================================================
// Executors
// ============================================================================

export async function executeSharePublish(
  context: OperationContext,
  input: SharePublishInput,
  ports: SharePorts = DEFAULT_SHARE_PORTS,
): Promise<OperationExecutionOutcome<SharePublishOutput>> {
  if (input.recipient !== undefined) {
    if (input.renewInSeconds !== undefined) {
      return fail("INPUT_INVALID", "renewInSeconds is available only for anyone links: email shares sign their expiry into the policy.");
    }
    if (input.artifactId !== undefined) {
      return fail("INPUT_INVALID", "artifactId versioning is only available for anyone links; omit recipient to publish a versioned artifact link.");
    }
    const emailOutcome = await ports.executeShareEmail(context, {
      content: input.content,
      filename: input.filename,
      recipient: input.recipient,
      ...(input.expiresInSeconds === undefined ? {} : { expiresInSeconds: input.expiresInSeconds }),
    });
    if (emailOutcome.status !== "ok") return emailOutcome;
    const out = emailOutcome.output;
    return {
      status: "ok",
      output: {
        shared: out.shared,
        target: "email",
        shareId: out.shareId,
        filename: input.filename,
        mediaType: inferMediaType(input.filename, input.mediaType),
        recipient: out.recipient,
        delivery: out.delivery,
        ...(out.revoked === undefined ? {} : { revoked: out.revoked }),
        expiresAt: out.expiresAt,
        message: out.message,
      },
    };
  }

  const node = context.runtime?.node as ShareNode | undefined;
  if (node === undefined) return fail("INTERNAL_ERROR", "The TinyCloud node is not available to publish this share.");
  const ownerSpaceId = node.restorableSession?.spaceId;
  if (ownerSpaceId === undefined) return fail("AUTH_REQUIRED", "This session has no owner space to share from.");

  const nowMs = ports.now();
  const resolvedExpiry = resolveSessionExpiry(node, nowMs, input.expiresInSeconds);
  if (!resolvedExpiry.ok) return fail(resolvedExpiry.code, resolvedExpiry.message);
  const { expiresAt, clamped: expiryClamped } = resolvedExpiry;

  let renewal: { readonly renewUntil: string } | undefined;
  if (input.renewInSeconds !== undefined) {
    try {
      renewal = shareRenewalWindow({
        publishedAt: new Date(nowMs),
        expiresAt,
        renewMs: input.renewInSeconds * 1000,
      });
    } catch (error) {
      return fail("INPUT_INVALID", error instanceof Error ? error.message : "Invalid renewal window.");
    }
  }

  let resolvedArtifactId: string | undefined;
  if (input.artifactId !== undefined) {
    if (input.artifactId === "new") {
      resolvedArtifactId = newArtifactId();
    } else {
      try {
        resolvedArtifactId = assertArtifactId(input.artifactId);
      } catch (error) {
        return fail("INPUT_INVALID", error instanceof Error ? error.message : "Invalid artifactId.");
      }
    }
  } else if (input.note !== undefined) {
    return fail("INPUT_INVALID", "note requires artifactId.");
  }

  const history = ports.openHistory({ profile: context.summary.profile, node });
  try {
    await history.list();
  } catch {
    return fail("INTERNAL_ERROR", "This profile's share history could not be read, so nothing was shared.");
  }

  const shareId = randomUUID().replace(/-/g, "");
  const preflightPath = resolvedArtifactId === undefined
    ? `xyz.tinycloud.share/shares/${shareId}/${input.filename}`
    : artifactVersionFilePath(resolvedArtifactId, 1, input.filename);

  if (node.isSessionOnly) {
    const authority = node.sharing.preflightGenerate({ path: preflightPath, actions: ["tinycloud.kv/get"], expiry: expiresAt });
    if (authority === "caveated") {
      return fail("PERMISSION_DENIED", "This session's delegation has caveats that cannot mint a share link; re-approve an uncaveated grant.");
    }
    if (authority === "not-covered") {
      return fail("PERMISSION_DENIED", "This session does not hold enough read delegation to mint a share link for this path.");
    }
  }

  const mediaType = inferMediaType(input.filename, input.mediaType);
  const bytes = new TextEncoder().encode(input.content);
  const kv = node.kvForSpace(ownerSpaceId);

  let resourcePath: string;
  let artifactResult: ArtifactVersionResult | undefined;
  if (resolvedArtifactId !== undefined) {
    try {
      artifactResult = await publishArtifactVersion(kvArtifactStore(kv), {
        artifactId: resolvedArtifactId,
        files: [{ filename: input.filename, bytes, contentType: mediaType }],
        ...(input.note === undefined ? {} : { note: input.note }),
        now: ports.now,
      });
      resourcePath = artifactVersionFilePath(resolvedArtifactId, artifactResult.version, input.filename);
    } catch (error) {
      if (error instanceof ArtifactError && error.code === "invalid-argument") return fail("INPUT_INVALID", error.message);
      return fail("NODE_ERROR", error instanceof Error ? error.message : "Could not publish artifact version.", true);
    }
  } else {
    resourcePath = preflightPath;
    const written = await kv.put(resourcePath, bytes.slice(), { contentType: mediaType });
    if (!written.ok) {
      const code = kvErrorCode(written.error);
      if (code === "AUTH_UNAUTHORIZED" || code === "PERMISSION_DENIED") {
        return fail("PERMISSION_DENIED", "TinyCloud refused to store the shared file; check write permission for shares.");
      }
      return fail("NODE_ERROR", `TinyCloud could not store the shared file (${code ?? "unknown error"}).`, true);
    }
  }

  let native: NativeShareResult;
  try {
    native = await ports.createNativeShare(node.sharing, {
      path: resourcePath,
      expiresAt,
      viewerOrigin: ports.shareOrigin,
    });
  } catch (error) {
    const code = kvErrorCode(error);
    if (code === "AUTH_UNAUTHORIZED" || code === "PERMISSION_DENIED") {
      return fail("PERMISSION_DENIED", error instanceof Error ? error.message : "TinyCloud refused share link generation.");
    }
    return fail("NODE_ERROR", error instanceof Error ? error.message : "Could not mint share link.", true);
  }
  if (native.spaceId !== ownerSpaceId) {
    return fail("INTERNAL_ERROR", "Share link delegation space did not match the authenticated owner space.");
  }

  const activeNode = await node.activeNodeIdentity();
  const published: PublishedShare = {
    protocol: "tinycloud-share",
    version: 1,
    url: native.url,
    link: { kind: "native", cid: native.delegationCid },
    metadata: {
      protocol: "tinycloud-share",
      version: 1,
      shareId: native.delegationCid,
      origin: ports.shareOrigin,
      target: { kind: "bearer", origin: activeNode.origin, nodeAudience: activeNode.nodeDid, spaceId: native.spaceId },
      resource: { kind: "exact", path: resourcePath },
      actions: ["read"],
      ...(expiryClamped ? { expiryClamped: true } : {}),
      expiresAt: native.expiresAt.toISOString(),
      display: { filename: input.filename },
      recipientMatcher: { kind: "bearer" },
      enforcementDelegationCid: native.delegationCid,
      ...(artifactResult === undefined ? {} : { artifact: { id: artifactResult.artifactId, version: artifactResult.version, mode: "pinned" } }),
    },
  };
  const record: SenderShareRecord = {
    ...historyRecordForPublishedShare(published, new Date(nowMs)),
    link: native.url,
    ...(renewal === undefined ? {} : { renewal }),
  };
  await history.put(record);

  return {
    status: "ok",
    output: {
      shared: true,
      target: "anyone",
      shareId: native.delegationCid,
      filename: input.filename,
      mediaType,
      url: native.url,
      expiresAt: native.expiresAt.toISOString(),
      ...(renewal === undefined ? {} : { renewUntil: renewal.renewUntil }),
      ...(artifactResult === undefined ? {} : {
        artifactId: artifactResult.artifactId,
        version: artifactResult.version,
        created: artifactResult.created,
      }),
      ...(expiryClamped ? { expiryClamped: true } : {}),
      message: artifactResult === undefined
        ? `Published ${input.filename} as a read-only TinyCloud share link.`
        : `Published artifact ${artifactResult.artifactId} v${artifactResult.version} (${input.filename}) as a pinned read-only share link.`,
    },
  };
}

export async function executeShareOpen(
  context: OperationContext,
  input: ShareOpenInput,
  ports: SharePorts = DEFAULT_SHARE_PORTS,
): Promise<OperationExecutionOutcome<ShareOpenOutput>> {
  if ((input.url === undefined) === (input.artifactId === undefined)) {
    return fail("INPUT_INVALID", "Pass exactly one of url (to open a share link) or artifactId (to open an owned artifact).");
  }
  const maxBytes = input.maxBytes ?? MAX_CONTENT_BYTES;
  const node = context.runtime?.node as ShareNode | undefined;
  if (node === undefined) return fail("INTERNAL_ERROR", "The TinyCloud node is not available.");

  if (input.artifactId !== undefined) {
    let artifactId: string;
    try { artifactId = assertArtifactId(input.artifactId); }
    catch (error) { return fail("INPUT_INVALID", error instanceof Error ? error.message : "Invalid artifactId."); }
    const artifactSpaceId = artifactReadSpace(context, node, artifactId);
    if (artifactSpaceId === undefined) return fail("AUTH_REQUIRED", "This session has no owner space to read artifacts from.");
    const store = kvArtifactStore(node.kvForSpace(artifactSpaceId));
    let summaries;
    try {
      summaries = await listArtifactVersions(store, artifactId);
    } catch (error) {
      return artifactReadFailure(error, "list artifact versions");
    }
    const complete = summaries.filter((entry) => entry.complete && entry.manifest !== undefined);
    if (complete.length === 0) {
      return fail("KV_NOT_FOUND", `No complete versions found for artifact ${artifactId}.`);
    }
    const chosen = input.version === undefined
      ? complete.at(-1)!
      : complete.find((entry) => entry.version === input.version);
    if (chosen === undefined || chosen.manifest === undefined) {
      return fail("KV_NOT_FOUND", `Artifact ${artifactId} version ${input.version} was not found.`);
    }
    const manifest = chosen.manifest;
    const versions = complete.map((entry) => entry.version);
    if (input.inspectOnly === true) {
      return {
        status: "ok",
        output: {
          mode: "artifact",
          artifactId,
          version: chosen.version,
          versions,
          createdAt: manifest.createdAt,
          parent: manifest.parent,
          ...(manifest.note === undefined ? {} : { note: manifest.note }),
          canEdit: true,
          inspectedOnly: true,
          files: manifest.files.map((file) => ({ filename: file.path, bytes: file.bytes, sha256: file.sha256 })),
        },
      };
    }

    const decoder = new TextDecoder("utf-8", { fatal: true });
    let totalBytes = 0;
    const files: ShareOpenArtifactFile[] = [];
    for (const file of manifest.files) {
      const key = artifactVersionFilePath(artifactId, chosen.version, file.path);
      let raw: Uint8Array | undefined;
      try { raw = await store.get(key); }
      catch (error) { return artifactReadFailure(error, "read the artifact file"); }
      if (raw === undefined) {
        return fail("KV_NOT_FOUND", `Artifact file ${file.path} is missing from version ${chosen.version}.`);
      }
      if (sha256Hex(raw) !== file.sha256 || raw.byteLength !== file.bytes) {
        return fail("INTERNAL_ERROR", `Artifact integrity check failed for ${file.path} in version ${chosen.version}.`);
      }
      totalBytes += raw.byteLength;
      if (totalBytes > maxBytes) {
        return fail("INPUT_INVALID", `Artifact content exceeds maxBytes (${maxBytes}).`);
      }
      let content: string;
      try { content = decoder.decode(raw); }
      catch { return fail("INPUT_INVALID", `Artifact file ${file.path} is not valid UTF-8 text.`); }
      files.push({ filename: file.path, bytes: raw.byteLength, sha256: file.sha256, content });
    }
    const primary = files[0];
    return {
      status: "ok",
      output: {
        mode: "artifact",
        artifactId,
        version: chosen.version,
        versions,
        createdAt: manifest.createdAt,
        parent: manifest.parent,
        ...(manifest.note === undefined ? {} : { note: manifest.note }),
        ...(primary === undefined ? {} : {
          filename: primary.filename,
          mediaType: inferMediaType(primary.filename),
          bytes: primary.bytes,
          content: primary.content,
        }),
        canEdit: true,
        files,
      },
    };
  }

  // URL branch: strictly trust only canonical SHARE_ORIGIN.
  const rawUrl = input.url!;
  let parsedUrl: URL;
  try { parsedUrl = new URL(rawUrl); }
  catch { return fail("INPUT_INVALID", "url must be a valid TinyCloud Share URL."); }
  if (parsedUrl.origin !== ports.shareOrigin) {
    return fail("INPUT_INVALID", `Share links must use the trusted Share origin (${ports.shareOrigin}).`);
  }

  let nativeToken: string | undefined;
  try { nativeToken = parseNativeShareUrl(rawUrl); } catch { nativeToken = undefined; }

  if (nativeToken !== undefined) {
    let decoded: ReturnType<ShareNativeService["decodeLink"]>;
    try {
      decoded = node.sharing.decodeLink(nativeToken);
    } catch {
      return fail("INPUT_INVALID", "This TinyCloud share link could not be decoded.");
    }
    const expiryValue = decoded.delegation?.expiry;
    const expiryDate = expiryValue instanceof Date
      ? expiryValue
      : typeof expiryValue === "string"
        ? new Date(expiryValue)
        : undefined;
    if (expiryDate !== undefined && !Number.isNaN(expiryDate.getTime()) && expiryDate.getTime() <= ports.now()) {
      return fail("PERMISSION_DENIED", "This share link has expired.");
    }
    const filename = decoded.path.split("/").at(-1) || "share.md";
    const parsedArtifact = parseArtifactVersionPath(decoded.path);
    const shareId = decoded.delegation?.cid;
    const expiresAt = expiryDate !== undefined && !Number.isNaN(expiryDate.getTime()) ? expiryDate.toISOString() : undefined;

    if (input.inspectOnly === true) {
      return {
        status: "ok",
        output: {
          mode: "link",
          target: "anyone",
          ...(shareId === undefined ? {} : { shareId }),
          filename,
          mediaType: inferMediaType(filename),
          ...(expiresAt === undefined ? {} : { expiresAt }),
          canEdit: false,
          inspectedOnly: true,
          ...(parsedArtifact === undefined ? {} : { artifactId: parsedArtifact.artifactId, version: parsedArtifact.version }),
        },
      };
    }

    const received = await node.sharing.receive(nativeToken, { autoSubdelegate: false, useSessionKey: false }) as {
      readonly ok: boolean;
      readonly data?: { readonly path: string; readonly kv: { get<T>(key: string, opts: { binary: true }): Promise<{ ok: boolean; data?: { data: T }; error?: { message?: string; meta?: { status?: number } } }> } };
      readonly error?: { readonly message?: string; readonly meta?: { readonly status?: number } };
    };
    const value = received.ok && received.data !== undefined
      ? await received.data.kv.get<Uint8Array>("", { binary: true })
      : undefined;
    const failure = !received.ok ? received.error : value !== undefined && !value.ok ? value.error : undefined;
    if (failure !== undefined) {
      const msg = failure.message ?? "";
      if (failure.meta?.status === 401 && /delegation-revoked/i.test(msg)) {
        return fail("PERMISSION_DENIED", "This share link has been revoked by its sender.");
      }
      if (failure.meta?.status === 401 || failure.meta?.status === 403 || /expired|revoked|unauthorized/i.test(msg)) {
        return fail("PERMISSION_DENIED", "This share link is expired, revoked, or no longer authorized.");
      }
      return fail("NODE_ERROR", "Could not open this share link.", true);
    }
    if (value === undefined || !value.ok || !(value.data?.data instanceof Uint8Array)) {
      return fail("NODE_ERROR", "Shared content could not be read.", true);
    }
    const rawBytes = value.data.data;
    if (rawBytes.byteLength > maxBytes) {
      return fail("INPUT_INVALID", `Shared content exceeds maxBytes (${maxBytes}).`);
    }
    let content: string;
    try { content = new TextDecoder("utf-8", { fatal: true }).decode(rawBytes); }
    catch { return fail("INPUT_INVALID", "Shared content is binary rather than UTF-8 text."); }
    const resolvedFilename = received.data?.path.split("/").at(-1) || filename;
    const resolvedArtifact = parseArtifactVersionPath(received.data?.path ?? decoded.path);
    return {
      status: "ok",
      output: {
        mode: "link",
        target: "anyone",
        ...(shareId === undefined ? {} : { shareId }),
        filename: resolvedFilename,
        mediaType: inferMediaType(resolvedFilename),
        bytes: rawBytes.byteLength,
        content,
        ...(expiresAt === undefined ? {} : { expiresAt }),
        canEdit: false,
        ...(resolvedArtifact === undefined ? {} : { artifactId: resolvedArtifact.artifactId, version: resolvedArtifact.version }),
      },
    };
  }

  // Policy/v3 share link (short link or full policy link).
  try {
    if (input.inspectOnly === true) {
      const inspected = await ports.inspectShare(rawUrl, {
        expectedOrigin: ports.shareOrigin,
        fetch: ports.fetch,
        now: ports.now,
      });
      const meta = inspected.metadata;
      const target = meta.target.kind === "email" ? "email"
        : meta.target.kind === "emailDomain" ? "email-domain"
          : meta.target.kind === "recipientDid" ? "recipient-did"
            : "anyone";
      return {
        status: "ok",
        output: {
          mode: "link",
          target,
          shareId: meta.shareId,
          ...(meta.display.filename === undefined ? {} : { filename: meta.display.filename, mediaType: inferMediaType(meta.display.filename) }),
          expiresAt: meta.expiresAt,
          canEdit: meta.actions.includes("edit"),
          inspectedOnly: true,
          ...(meta.artifact === undefined ? {} : { artifactId: meta.artifact.id, version: meta.artifact.version }),
        },
      };
    }

    const received = await ports.receiveShare(rawUrl, {
      expectedOrigin: ports.shareOrigin,
      fetch: ports.fetch,
      now: ports.now,
      maxContentBlobBytes: maxBytes,
    });
    if ("state" in received) {
      return {
        status: "ok",
        output: {
          mode: "link",
          canEdit: false,
          authorizationRequired: true,
          authorizationMethod: received.method,
          ...(received.continueUrl === undefined ? {} : { continueUrl: received.continueUrl }),
          message: received.method === "email-claim"
            ? "This share requires recipient email verification. Open the share URL in a web browser to prove your email address."
            : "This share requires recipient authorization before it can be opened.",
        },
      };
    }
    const meta = received.metadata;
    const target = meta.target.kind === "email" ? "email"
      : meta.target.kind === "emailDomain" ? "email-domain"
        : meta.target.kind === "recipientDid" ? "recipient-did"
          : "anyone";
    let content: string;
    try { content = new TextDecoder("utf-8", { fatal: true }).decode(received.bytes); }
    catch { return fail("INPUT_INVALID", "Shared content is binary rather than UTF-8 text."); }
    return {
      status: "ok",
      output: {
        mode: "link",
        target,
        shareId: meta.shareId,
        ...(meta.display.filename === undefined ? {} : { filename: meta.display.filename, mediaType: inferMediaType(meta.display.filename) }),
        bytes: received.bytes.byteLength,
        content,
        expiresAt: meta.expiresAt,
        canEdit: meta.actions.includes("edit"),
        ...(meta.artifact === undefined ? {} : { artifactId: meta.artifact.id, version: meta.artifact.version }),
      },
    };
  } catch (error) {
    if (error instanceof ShareReceiveError) {
      if (error.code === "expired" || error.code === "authorization-denied") {
        return fail("PERMISSION_DENIED", error.message);
      }
      if (error.code === "invalid-link" || error.code === "origin-mismatch" || error.code === "max-bytes-exceeded") {
        return fail("INPUT_INVALID", error.message);
      }
      return fail("NODE_ERROR", error.message, error.code === "fetch-failed");
    }
    return fail("NODE_ERROR", error instanceof Error ? error.message : "Could not open share link.", true);
  }
}

export async function executeShareManage(
  context: OperationContext,
  input: ShareManageInput,
  ports: SharePorts = DEFAULT_SHARE_PORTS,
): Promise<OperationExecutionOutcome<ShareManageOutput>> {
  const node = context.runtime?.node as ShareNode | undefined;
  if (node === undefined) return fail("INTERNAL_ERROR", "The TinyCloud node is not available.");
  const history = ports.openHistory({ profile: context.summary.profile, node });

  if (input.action === "list") {
    let rawRecords: readonly SenderShareRecord[];
    let views;
    try {
      rawRecords = await history.list();
      views = await listShares(history);
    } catch {
      return fail("INTERNAL_ERROR", "This profile's share history could not be read.");
    }
    const byId = new Map(rawRecords.map((r) => [r.shareId, r]));
    const nowMs = ports.now();
    const shares: ShareManageListItem[] = views.map((view) => {
      const full = byId.get(view.shareId);
      const artifact = full === undefined ? undefined : parseArtifactVersionPath(full.resource.path);
      const status: "active" | "expired" | "revoked" = view.revoked
        ? "revoked"
        : Date.parse(view.expiresAt) <= nowMs
          ? "expired"
          : "active";
      return {
        shareId: view.shareId,
        target: view.target,
        ...(view.recipient === undefined ? {} : { recipient: view.recipient }),
        ...(full?.filename === undefined ? {} : { filename: full.filename }),
        status,
        expiresAt: view.expiresAt,
        ...(full?.renewal?.renewUntil === undefined ? {} : { renewUntil: full.renewal.renewUntil }),
        ...(artifact === undefined ? {} : { artifactId: artifact.artifactId, version: artifact.version }),
      };
    });
    return { status: "ok", output: { action: "list", shares } };
  }

  if (input.action === "versions") {
    if (input.artifactId === undefined) return fail("INPUT_INVALID", "artifactId is required for action 'versions'.");
    let artifactId: string;
    try { artifactId = assertArtifactId(input.artifactId); }
    catch (error) { return fail("INPUT_INVALID", error instanceof Error ? error.message : "Invalid artifactId."); }
    const artifactSpaceId = artifactReadSpace(context, node, artifactId);
    if (artifactSpaceId === undefined) return fail("AUTH_REQUIRED", "This session has no owner space to list artifacts from.");
    const store = kvArtifactStore(node.kvForSpace(artifactSpaceId));
    let summaries;
    try {
      summaries = await listArtifactVersions(store, artifactId);
    } catch (error) {
      return artifactReadFailure(error, "list artifact versions");
    }
    let records: readonly SenderShareRecord[] = [];
    try { records = await history.list(); } catch { records = []; }
    const sharesByVersion = new Map<number, string[]>();
    for (const rec of records) {
      const parsed = parseArtifactVersionPath(rec.resource.path);
      if (parsed?.artifactId === artifactId) {
        const list = sharesByVersion.get(parsed.version) ?? [];
        list.push(rec.shareId);
        sharesByVersion.set(parsed.version, list);
      }
    }
    const versions: ShareManageArtifactVersion[] = summaries.map((summary) => ({
      version: summary.version,
      complete: summary.complete,
      ...(summary.corrupt ? { corrupt: true } : {}),
      ...(summary.manifest === undefined ? {} : {
        createdAt: summary.manifest.createdAt,
        parent: summary.manifest.parent,
        ...(summary.manifest.note === undefined ? {} : { note: summary.manifest.note }),
        files: summary.manifest.files.map((f) => ({ path: f.path, bytes: f.bytes, sha256: f.sha256 })),
      }),
      shares: sharesByVersion.get(summary.version) ?? [],
    }));
    return { status: "ok", output: { action: "versions", artifactId, versions } };
  }

  if (input.action === "revoke") {
    if (input.shareId === undefined) return fail("INPUT_INVALID", "shareId is required for action 'revoke'.");
    let record: SenderShareRecord | undefined;
    try { record = await history.get(input.shareId); }
    catch { return fail("INTERNAL_ERROR", "This profile's share history could not be read."); }
    if (record === undefined) return fail("KV_NOT_FOUND", `Share ${input.shareId} was not found in this profile's share history.`);

    const adapter: ShareRevocationAdapter = {
      async revokeDelegation({ delegationCid, record: targetRecord }) {
        const activeNode = await node.activeNodeIdentity();
        if (targetRecord.target.origin !== activeNode.origin) {
          throw new Error("Share delegation revocation is not bound to the active owner node.");
        }
        const resource = `${targetRecord.target.spaceId}/kv/${targetRecord.resource.path}`;
        let sessionIssued: boolean;
        try {
          const decoded = node.sharing.decodeLink(parseNativeShareUrl(targetRecord.link ?? ""));
          const linkKey = decoded.keyDid?.split("#", 1)[0];
          const authorization = withoutBearer(decoded.delegation?.authHeader ?? "");
          if (linkKey === undefined || authorization.length === 0) throw new Error("missing link authorization");
          if (authorization.split(".").length === 3) {
            const signed = parseSignedCompactUcanAttenuation(authorization, delegationCid);
            if (signed.payload.aud.split("#", 1)[0] !== linkKey || signed.payload.att[resource] === undefined) {
              throw new Error("link delegation mismatch");
            }
            sessionIssued = signed.payload.iss.split("#", 1)[0] === node.credentialHolderDid;
          } else {
            const signed = await parseSignedSiweCacao(authorization, delegationCid);
            const owner = /^tinycloud:pkh:(eip155:[1-9]\d*:0x[0-9a-fA-F]{40}):/.exec(targetRecord.target.spaceId)?.[1];
            if (owner === undefined || signed.issuer.toLowerCase() !== `did:pkh:${owner}`.toLowerCase() || signed.audience !== linkKey || signed.attenuation[resource] === undefined) {
              throw new Error("link cacao mismatch");
            }
            sessionIssued = false;
          }
        } catch {
          throw new Error("This share's stored link could not be verified; nothing was revoked.");
        }
        if (delegationCid === node.session?.delegationCid) {
          throw new Error("Refusing to revoke the active profile session delegation.");
        }
        let authorization: string;
        if (sessionIssued) {
          const nowSec = Math.floor(ports.now() / 1000);
          authorization = (await signCompactUcanAuthorization({
            issuerDid: node.sessionDid,
            audienceDid: activeNode.nodeDid,
            attenuation: { [`urn:cid:${delegationCid}`]: { "tinycloud.delegation/revoke": [{}] } },
            facts: [{}],
            proofs: [],
            notBefore: nowSec,
            expiresAt: nowSec + 60,
            nonce: `urn:uuid:${randomUUID()}`,
            sign: (bytes) => node.signSessionBytes(bytes),
          })).authorization;
        } else if (!node.isSessionOnly) {
          authorization = await node.signOwnerRevocation(delegationCid);
        } else {
          throw new Error("The key that created this share link is not available to this profile; nothing was revoked.");
        }
        const response = await ports.fetch(`${activeNode.origin}/revoke`, {
          method: "POST",
          headers: { Authorization: authorization },
        });
        const body = await response.text();
        if (response.ok) {
          let receipt: unknown;
          try { receipt = JSON.parse(body); } catch { receipt = undefined; }
          if (typeof receipt === "object" && receipt !== null && "revoked" in receipt && receipt.revoked === true && "cid" in receipt && receipt.cid === delegationCid) {
            return;
          }
          throw new Error(`The node answered revocation with HTTP ${response.status} without a confirmation receipt.`);
        }
        const msg = extractNodeRevokeMessage(body);
        throw new Error(`The node rejected share revocation (HTTP ${response.status}${msg ? `: ${msg}` : ""}).`);
      },
      async revokePolicyRoot({ rootCid, targetRole, ownerDid, nodeOrigin, nodeAudience }) {
        try {
          await ports.revokePolicyRootV3({
            nodeOrigin,
            rootCid,
            targetRole,
            ownerDid,
            issuerDid: node.credentialHolderDid,
            nodeAudience,
            reason: "share revoked",
            sign: (digest: Uint8Array) => node.signSessionBytes(digest),
            spaceId: node.spaceId,
            resourceTransport: node.resourceTransport,
          });
        } catch (error) {
          if (error instanceof Error && "status" in error && error.status === 409 && error.message.endsWith(" - root-revocation-irreversible")) {
            return;
          }
          throw error;
        }
      },
    };

    try {
      const result = await revokeShare({
        record,
        records: history,
        adapter,
        scope: "direct",
        now: () => new Date(ports.now()),
      });
      if (result.state === "unsupported") {
        return fail("INPUT_INVALID", result.reason);
      }
      return {
        status: "ok",
        output: {
          action: "revoke",
          shareId: record.shareId,
          target: result.target,
          revoked: true,
          revokedAt: result.revokedAt,
          delegationCid: result.delegationCid,
          message: `Share ${record.shareId} has been revoked and now fails closed.`,
        },
      };
    } catch (error) {
      if (error instanceof ShareRevocationIncompleteError) {
        return fail("NODE_ERROR", error.message, true);
      }
      return fail("NODE_ERROR", error instanceof Error ? error.message : "Share revocation failed.", true);
    }
  }

  // action === "renew"
  if (input.shareId === undefined) return fail("INPUT_INVALID", "shareId is required for action 'renew'.");
  let record: SenderShareRecord | undefined;
  try { record = await history.get(input.shareId); }
  catch { return fail("INTERNAL_ERROR", "This profile's share history could not be read."); }
  if (record === undefined) return fail("KV_NOT_FOUND", `Share ${input.shareId} was not found in this profile's share history.`);

  const nowMs = ports.now();
  const requestedExpiry = input.expiresInSeconds === undefined ? undefined : new Date(nowMs + input.expiresInSeconds * 1000);
  const ownerSpaceId = node.restorableSession?.spaceId;
  if (ownerSpaceId === undefined || ownerSpaceId !== record.target.spaceId) {
    return fail("AUTH_REQUIRED", "This session does not match the owner space of that share.");
  }

  let effectiveRequested = requestedExpiry;
  let expiryClamped = false;
  if (node.isSessionOnly && node.restorableSession?.siwe !== undefined) {
    let sessionEnd: Date | undefined;
    try { sessionEnd = extractSiweExpiration(node.restorableSession.siwe); } catch { sessionEnd = undefined; }
    if (sessionEnd === undefined) return fail("AUTH_REQUIRED", "This session's expiry cannot be read.");
    if (sessionEnd.getTime() <= nowMs + 60_000) return fail("AUTH_REQUIRED", "This session ends too soon to renew a share.");
    if (effectiveRequested !== undefined && effectiveRequested > sessionEnd) {
      return fail("INPUT_INVALID", "expiresInSeconds goes beyond the end of this session.");
    }
    if (effectiveRequested === undefined) {
      const lifetime = Date.parse(record.expiresAt) - Date.parse(record.registeredAt);
      const renewUntil = record.renewal === undefined ? Number.POSITIVE_INFINITY : Date.parse(record.renewal.renewUntil);
      const natural = Math.min(nowMs + (Number.isFinite(lifetime) && lifetime > 0 ? lifetime : SHARE_RENEWAL_MAX_MS), renewUntil);
      if (natural > sessionEnd.getTime()) {
        effectiveRequested = new Date(Math.floor(sessionEnd.getTime() / 1000) * 1000);
        expiryClamped = true;
      }
    }
  }

  try {
    const renewed = await ports.renewNativeShare(node.sharing, record, {
      viewerOrigin: ports.shareOrigin,
      now: new Date(nowMs),
      ...(effectiveRequested === undefined ? {} : { expiresAt: effectiveRequested }),
    });
    await history.put(renewed.record);
    return {
      status: "ok",
      output: {
        action: "renew",
        shareId: renewed.record.shareId,
        renewedFrom: record.shareId,
        target: "anyone",
        url: renewed.share.url,
        expiresAt: renewed.record.expiresAt,
        ...(renewed.record.renewal === undefined ? {} : { renewUntil: renewed.record.renewal.renewUntil }),
        ...(expiryClamped ? { expiryClamped: true } : {}),
        message: `Renewed share ${record.shareId}; new link expires at ${renewed.record.expiresAt}.`,
      },
    };
  } catch (error) {
    if (error instanceof ShareRenewalError) {
      const code: OperationErrorCode = error.code === "revoked" || error.code === "renewal-ended" || error.code === "not-renewable"
        ? "PERMISSION_DENIED"
        : "INPUT_INVALID";
      return fail(code, error.message);
    }
    return fail("NODE_ERROR", error instanceof Error ? error.message : "Share renewal failed.", true);
  }
}

// ============================================================================
// Operation definitions
// ============================================================================

const POSTURES: readonly TinyCloudPosture[] = ["delegate-session", "owner-openkey", "local-owner-key"];

const EXPOSURE: OperationExposure = {
  cli: { status: "excluded", reason: "The CLI manages shares through `tinycloud share` subcommands." },
  mcp: { status: "required" },
  skill: { status: "required" },
  docs: { status: "required" },
};

const PUBLISH_SENSITIVITY: OperationSensitivity = { input: ["/content"], output: [] };
const OPEN_SENSITIVITY: OperationSensitivity = { input: [], output: ["/content", "/files"] };
const MANAGE_SENSITIVITY: OperationSensitivity = { input: [], output: [] };

export const sharePublishOperationDefinition: OperationDefinition<SharePublishInput, SharePublishOutput> = {
  id: "tinycloud.share.publish",
  version: 1,
  title: "Publish a TinyCloud share",
  description:
    "Publish a text, Markdown, or HTML file (or a write-once artifact version) as a read-only TinyCloud share link for anyone, or send an encrypted Policy/v3 email share to one recipient.",
  input: SharePublishInputSchema,
  output: SharePublishOutputSchema,
  effects: ["write", "external"],
  runtime: "authenticated",
  postures: POSTURES,
  exposure: EXPOSURE,
  sensitivity: PUBLISH_SENSITIVITY,
  authority: planSharePublish,
  execute: (context, input) => executeSharePublish(context, input, DEFAULT_SHARE_PORTS),
};

export const shareOpenOperationDefinition: OperationDefinition<ShareOpenInput, ShareOpenOutput> = {
  id: "tinycloud.share.open",
  version: 1,
  title: "Open a TinyCloud share or artifact",
  description:
    "Verify and open a TinyCloud share link (failing closed when revoked or expired), or read a complete version of an owned artifact by artifactId to inspect or edit it.",
  input: ShareOpenInputSchema,
  output: ShareOpenOutputSchema,
  effects: ["read", "external"],
  runtime: "authenticated",
  postures: POSTURES,
  exposure: EXPOSURE,
  sensitivity: OPEN_SENSITIVITY,
  authority: planShareOpen,
  execute: (context, input) => executeShareOpen(context, input, DEFAULT_SHARE_PORTS),
};

export const shareManageOperationDefinition: OperationDefinition<ShareManageInput, ShareManageOutput> = {
  id: "tinycloud.share.manage",
  version: 1,
  title: "List, revoke, or renew TinyCloud shares",
  description:
    "List your redacted share history, list write-once versions of an artifact, revoke a share so it fails closed, or renew a renewable link share within its renewal window.",
  input: ShareManageInputSchema,
  output: ShareManageOutputSchema,
  effects: ["write", "destructive", "external"],
  runtime: "authenticated",
  postures: POSTURES,
  exposure: EXPOSURE,
  sensitivity: MANAGE_SENSITIVITY,
  authority: planShareManage,
  execute: (context, input) => executeShareManage(context, input, DEFAULT_SHARE_PORTS),
};

export const shareOperationDefinitions = [
  sharePublishOperationDefinition,
  shareOpenOperationDefinition,
  shareManageOperationDefinition,
] as const;
