import { approvalRenewalRequestSchema } from "./approval-renewal.js";
import { p256 } from "@noble/curves/p256";
import { z } from "zod";
import { didKeyFromEd25519PublicKey } from "../didkey.js";
import { ed25519KeyProblem } from "./ed25519-strict.js";
import { decodeStrictBase64Url, linkIssuerPublicKey } from "./header.js";
import { LinkError } from "./errors.js";

const bytes32 = z.string().refine((value) => decodeStrictBase64Url(value)?.length === 32);
const ed25519Jwk = z.object({ kty: z.literal("OKP"), crv: z.literal("Ed25519"), x: bytes32 }).strict();
const p256Jwk = z.object({ kty: z.literal("EC"), crv: z.literal("P-256"), x: bytes32, y: bytes32 }).strict()
  .refine((key) => {
    try {
      const point = new Uint8Array(65);
      point[0] = 4;
      point.set(decodeStrictBase64Url(key.x)!, 1);
      point.set(decodeStrictBase64Url(key.y)!, 33);
      p256.ProjectivePoint.fromHex(point).assertValidity();
      return true;
    } catch { return false; }
  });
const origin = z.string().refine((value) => {
  try {
    const url = new URL(value);
    return url.origin === value && (url.protocol === "https:" ||
      (url.protocol === "http:" && ["127.0.0.1", "localhost", "[::1]"].includes(url.hostname)));
  } catch { return false; }
});
const permission = z.object({
  service: z.string().min(1), space: z.string().min(1), path: z.string(),
  actions: z.array(z.string().min(1)).min(1), caveats: z.array(z.unknown()).optional(),
}).strict();
const isoUtc = z.string().regex(/^\d{4}-\d{2}-\d{2}T\d{2}:\d{2}:\d{2}\.\d{3}Z$/).refine((value) => new Date(value).toISOString() === value);
/**
 * A share-invitation intent, sealed into the signed request body. It names NO key: the approver's service chooses the
 * random share key id while preparing the request and returns it in the signed result. The request carries no
 * permissions of its own; the grant that comes back is exactly one key.create + decrypt pair on that one key.
 */
const invitationContext = z.object({
  kind: z.literal("share-invitation"), version: z.literal(1),
  invitationId: z.string().regex(/^[0-9A-HJKMNP-TV-Z]{26}$/),
  recipientEmail: z.string().min(3).max(254),
  subjectKind: z.enum(["session", "file"]), subjectName: z.string().min(1).max(120),
  acceptanceExpiresAt: isoUtc, accessExpiresAt: isoUtc,
 }).strict();
const registryPublishNode = z.object({
  did: z.string().min(1).max(256),
  url: origin,
}).strict();
const registryPublishSpaceNode = z.object({
  did: z.string().min(1).max(256),
  mode: z.enum(["read-write", "read-only"]),
}).strict();
const registryPublishSpace = z.object({
  space: z.string().min(1).max(256),
  nodes: z.array(registryPublishSpaceNode).min(1).max(16),
}).strict();
const registryPublishPayload = z.object({
  version: z.literal(2),
  subject: z.string().regex(/^did:pkh:eip155:[1-9]\d*:0x[0-9a-fA-F]{40}$/),
  nodes: z.array(registryPublishNode).max(32),
  spaces: z.array(registryPublishSpace).max(64),
  encryptionNode: z.string().min(1).max(256).nullable(),
  updated_at: z.string().min(1).max(64),
  sequence: z.number().int().nonnegative(),
}).strict();
/**
 * A location-registry publication intent (TC-4651), sealed into the signed approval request body.
 * It carries no delegated permissions: the owner reviews the plain-English storage settings in
 * OpenKey and returns a single owner signature over the canonical v2 location record payload.
 */
const registryPublishContext = z.object({
  kind: z.literal("registry-publish"),
  version: z.literal(1),
  payload: registryPublishPayload,
}).strict();
const spaceHostPayload = z.object({
  /** The space to host, `tinycloud:pkh:eip155:<chainId>:<address>:<name>`, the address in EIP-55 form. */
  spaceId: z.string().regex(/^tinycloud:pkh:eip155:[1-9]\d{0,15}:0x[0-9a-fA-F]{40}:[A-Za-z0-9][A-Za-z0-9._-]{0,63}$/),
  /** The storage server's origin; always the request's `nodeOrigin`. */
  nodeOrigin: origin,
  /** The storage server's key for this space (`GET /peer/generate/<space>`). */
  nodeDid: z.string().refine((value) => {
    const key = linkIssuerPublicKey(value);
    return key !== null && ed25519KeyProblem(key) === null;
  }),
}).strict();
/**
 * A request to host ONE of the owner's spaces on ONE storage server (TC-4651). It carries no delegated permissions:
 * OpenKey builds the host message from these three values, the owner reviews that message, and the result is the
 * owner's signature over it.
 */
const spaceHostContext = z.object({
  kind: z.literal("space-host"), version: z.literal(1), payload: spaceHostPayload,
}).strict();
const approvalContext = z.discriminatedUnion("kind", [invitationContext, registryPublishContext, spaceHostContext]);
/**
 * What the approval is for, sealed into the signed request body. It chooses the words on OpenKey's page and grants
 * nothing: `public-links` means the requester will make links anyone can open to what `permissions` covers.
 */
const approvalIntent = z.object({ kind: z.literal("public-links"), version: z.literal(1) }).strict();
/** The characters OpenKey accepts in an OAuth client ID. */
const clientIdSchema = z.string().min(1).max(512).regex(/^[\w.~:/?=&-]+$/);
const requestSchema = z.object({
  issuer: z.string(), requestVersion: z.literal(1), targetDid: z.string(),
  requesterDid: z.string().optional(),
  targetPublicJwk: ed25519Jwk, nodeOrigin: origin,
  permissions: z.array(permission), reason: z.string().optional(),
  grantLifetimeSeconds: z.number().int().positive(), resultEncryptionPublicJwk: p256Jwk,
  context: approvalContext.optional(),
  /** D11: absence means task; keep absent bytes unchanged for signed request compatibility. */
  purpose: z.enum(["task", "standing"]).optional(),
  renewal: approvalRenewalRequestSchema.optional(),
  /**
   * The lifetime the requester suggests approving, in seconds. Absent means the maximum, `grantLifetimeSeconds`. When present it is at most that
   * maximum; it has no upper bound of its own, and the approver may still choose less.
   */
  suggestedLifetimeSeconds: z.number().int().positive().optional(),
  /**
   * How the requester collects the answer. Absent: it polls with the request id. `"code"`: it has no live wait, so the
   * approver's page shows a short approval code that the requester's user pastes back to collect the same answer.
   */
  resultDelivery: z.literal("code").optional(),
  intent: approvalIntent.optional(),
  /** The OAuth client ID of the app the requester asks for, from its verified access token. It names the app; it proves nothing. */
  clientId: clientIdSchema.optional(),
}).strict().refine((request) => request.suggestedLifetimeSeconds === undefined || request.suggestedLifetimeSeconds <= request.grantLifetimeSeconds)
  .refine((request) => request.context === undefined ? request.permissions.length > 0 : request.permissions.length === 0)
  // One temporary key makes a space-host request and collects its answer, and the request has no words of its own.
  .refine((request) => request.context?.kind !== "space-host" || (request.context.payload.nodeOrigin === request.nodeOrigin &&
    request.requesterDid === undefined && request.reason === undefined && request.suggestedLifetimeSeconds === undefined))
  // A code handoff collects a permission grant; the context requests are answered on their own pages.
  .refine((request) => request.resultDelivery === undefined || request.context === undefined)
  .refine((request) => request.clientId === undefined || request.requesterDid !== undefined)
  // A request without a context always has permissions, so an intent does too.
  .refine((request) => request.intent === undefined || (request.requesterDid !== undefined && request.context === undefined &&
    request.renewal === undefined && request.purpose !== "standing"));

export type OpenKeyApprovalRequestV1 = z.infer<typeof requestSchema>;
export type ShareInvitationApprovalContext = z.infer<typeof invitationContext>;
export type RegistryPublishApprovalPayload = z.infer<typeof registryPublishPayload>;
export type RegistryPublishApprovalContext = z.infer<typeof registryPublishContext>;
export type SpaceHostApprovalPayload = z.infer<typeof spaceHostPayload>;
export type SpaceHostApprovalContext = z.infer<typeof spaceHostContext>;

const DAY_SECONDS = 86_400;
const DEFAULT_REGISTRY_PUBLISH_LIFETIME_SECONDS = 600;
const SPACE_HOST_REQUEST_LIFETIME_SECONDS = 600;

/**
 * The intent request for ONE v2 location-registry publication: no delegated permissions.
 * OpenKey verifies the payload against the signed-in owner key and returns an owner signature
 * over its canonical JSON.
 */
export function buildRegistryPublishApprovalSpec(input: {
  readonly targetDid: string;
  readonly targetPublicJwk: OpenKeyApprovalRequestV1["targetPublicJwk"];
  readonly nodeOrigin: string;
  readonly payload: RegistryPublishApprovalPayload;
  readonly grantLifetimeSeconds?: number;
  readonly requesterDid?: string;
  readonly reason?: string;
}): Omit<OpenKeyApprovalRequestV1, "resultEncryptionPublicJwk"> {
  const lifetime = input.grantLifetimeSeconds ?? DEFAULT_REGISTRY_PUBLISH_LIFETIME_SECONDS;
  if (!Number.isSafeInteger(lifetime) || lifetime <= 0 || lifetime > DAY_SECONDS) {
    throw new LinkError("body_validation_failed", "approval must expire within 24 hours");
  }
  const parsedPayload = registryPublishPayload.safeParse(input.payload);
  if (!parsedPayload.success) {
    throw new LinkError("body_validation_failed", "invalid registry publish payload");
  }
  return {
    issuer: input.requesterDid ?? input.targetDid,
    ...(input.requesterDid === undefined ? null : { requesterDid: input.requesterDid }),
    requestVersion: 1,
    targetDid: input.targetDid,
    targetPublicJwk: input.targetPublicJwk,
    nodeOrigin: input.nodeOrigin,
    permissions: [],
    ...(input.reason === undefined ? null : { reason: input.reason }),
    grantLifetimeSeconds: lifetime,
    suggestedLifetimeSeconds: lifetime,
    context: {
      kind: "registry-publish",
      version: 1,
      payload: parsedPayload.data,
    },
  };
}

/**
 * The intent request for hosting ONE space on ONE storage server: no delegated permissions. The requester's own
 * temporary key is both the issuer and the target, so the same key asks for the approval and collects the answer.
 */
export function buildSpaceHostApprovalSpec(input: {
  readonly requesterDid: string;
  readonly requesterPublicJwk: OpenKeyApprovalRequestV1["targetPublicJwk"];
  readonly payload: SpaceHostApprovalPayload;
}): Omit<OpenKeyApprovalRequestV1, "resultEncryptionPublicJwk"> {
  const payload = spaceHostPayload.safeParse(input.payload);
  if (!payload.success) throw new LinkError("body_validation_failed", "invalid space host payload");
  return {
    issuer: input.requesterDid,
    requestVersion: 1,
    targetDid: input.requesterDid,
    targetPublicJwk: input.requesterPublicJwk,
    nodeOrigin: payload.data.nodeOrigin,
    permissions: [],
    grantLifetimeSeconds: SPACE_HOST_REQUEST_LIFETIME_SECONDS,
    context: { kind: "space-host", version: 1, payload: payload.data },
  };
}

/**
 * The intent request for ONE invitation: no permissions and no key id. The approver's service picks the key id and the
 * approval is valid until `context.acceptanceExpiresAt` (at most 24 hours from `now`).
 */
export function buildShareInvitationApprovalSpec(input: {
  readonly targetDid: string; readonly targetPublicJwk: OpenKeyApprovalRequestV1["targetPublicJwk"];
  readonly nodeOrigin: string; readonly context: ShareInvitationApprovalContext; readonly now: number;
  readonly requesterDid?: string;
}): Omit<OpenKeyApprovalRequestV1, "resultEncryptionPublicJwk"> {
  const { context } = input;
  const lifetime = Math.floor((Date.parse(context.acceptanceExpiresAt) - input.now) / 1000);
  if (!(lifetime > 0) || lifetime > DAY_SECONDS) throw new LinkError("body_validation_failed", "approval must expire within 24 hours");
  return {
    issuer: input.requesterDid ?? input.targetDid, ...(input.requesterDid === undefined ? null : { requesterDid: input.requesterDid }),
    requestVersion: 1, targetDid: input.targetDid, targetPublicJwk: input.targetPublicJwk, nodeOrigin: input.nodeOrigin,
    permissions: [], grantLifetimeSeconds: lifetime, suggestedLifetimeSeconds: lifetime, context,
  };
}

/** The target key is the grant audience; an optional distinct requester must match the signed header issuer. No private JWK fields are accepted. */
export function parseApprovalRequest(value: unknown, options: { readonly issuer?: string } = {}): OpenKeyApprovalRequestV1 {
  const parsed = requestSchema.safeParse(value);
  if (!parsed.success) throw new LinkError("body_validation_failed", "invalid approval request");
  const request = parsed.data;
  const publicKey = decodeStrictBase64Url(request.targetPublicJwk.x)!;
  if (ed25519KeyProblem(publicKey) !== null || didKeyFromEd25519PublicKey(publicKey) !== request.targetDid) {
    throw new LinkError("issuer_binding_mismatch");
  }
  if (request.requesterDid === undefined) {
    if (request.issuer !== request.targetDid || (options.issuer !== undefined && request.issuer !== options.issuer)) {
      throw new LinkError("issuer_binding_mismatch");
    }
  } else {
    const requesterKey = linkIssuerPublicKey(request.requesterDid);
    if (requesterKey === null || ed25519KeyProblem(requesterKey) !== null ||
        request.requesterDid !== request.issuer || request.requesterDid === request.targetDid ||
        options.issuer !== request.requesterDid) {
      throw new LinkError("issuer_binding_mismatch");
    }
  }
  return request;
}


/** Whether an OAuth client ID may be sent as `clientId`. A requester leaves out one that may not; it never shortens it. */
export function isApprovalClientId(value: string): boolean {
  return clientIdSchema.safeParse(value).success;
}

/** Absence means the requester polls for the answer; `"code"` means the approver's page shows an approval code to paste back. */
export function approvalResultDelivery(request: Pick<OpenKeyApprovalRequestV1, "resultDelivery">): "poll" | "code" {
  return request.resultDelivery ?? "poll";
}

/** Purpose is explicit when supplied; a legacy request is always task, never inferred as standing. */
export function approvalRequestPurpose(request: Pick<OpenKeyApprovalRequestV1, "purpose">): "task" | "standing" {
  return request.purpose ?? "task";
}
