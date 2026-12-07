/** The node's upload body cap (95 MiB, 99,614,720 bytes) applies to the bytes uploaded; a public share uploads the file unchanged. */
export const SHARE_CONTENT_LIMIT = 95 * 1024 * 1024;
export const SHARE_PUBLISH_RESULT_VERSION = 1 as const;
export const DEFAULT_SHARE_LIFETIME_MS = 7 * 24 * 60 * 60 * 1000;

export type SharePublishTarget =
  | { readonly kind: "bearer" }
  | { readonly kind: "recipientDid"; readonly did: string }
  | { readonly kind: "email"; readonly address: string }
  | { readonly kind: "emailDomain"; readonly domain: string };

/** Input shared by the native bearer and Policy/v3 addressed publishers. */
export interface SharePublishOptions {
  readonly source: Uint8Array | AsyncIterable<Uint8Array>;
  readonly filename: string;
  readonly mediaType?: string;
  readonly allowBinary?: boolean;
  readonly target?: SharePublishTarget;
  readonly expiresAt?: Date;
  readonly expiryWasExplicit?: boolean;
  /** The relative expiry the caller asked for, in milliseconds, when it gave a duration (not a date). */
  readonly expiresInMs?: number;
  readonly origin: string;
  readonly maxBytes?: number;
  readonly now?: () => number;
  /**
   * Opt-in renewal (off by default): for this long after publication, at most 30 days, the sharer may issue fresh
   * links to the same content (`renewNativeShare`). Link (bearer) shares only.
   */
  readonly renewMs?: number;
}

export interface PublishedShareMetadata {
  readonly protocol: "tinycloud-share";
  readonly version: 1;
  readonly shareId: string;
  readonly origin: string;
  readonly target: { readonly kind: "bearer" | "recipientDid" | "email" | "emailDomain"; readonly origin: string; readonly nodeAudience: string; readonly spaceId: string };
  readonly resource: { readonly kind: "exact" | "prefix"; readonly path: string };
  readonly actions: readonly string[];
  readonly expiryClamped?: boolean;
  readonly expiresAt: string;
  readonly display: { readonly filename?: string; readonly senderName?: string };
  readonly recipientMatcher?: { readonly kind: "bearer" | "recipientDid" | "exactEmail" | "emailDomain"; readonly value?: string };
  readonly registrationCid?: string;
  readonly policyCid?: string;
  readonly ownerDelegationCid?: string;
  readonly enforcementDelegationCid?: string;
  readonly ownerDid?: string;
  readonly shareKeyDid?: string;
  readonly enforcerDid?: string;
  readonly envelopeCid?: string;
  readonly shareCid?: string;
  /** Set when the share was published with opt-in renewal: its sharer may issue fresh links until `renewUntil`. */
  readonly renewal?: { readonly renewUntil: string };
  /** Set when the content is a numbered artifact version (TC-1428). Pinned: the share can only ever read this version. */
  readonly artifact?: { readonly id: string; readonly version: number; readonly mode: "pinned" };
}

/** Sender-only Policy/v3 material retained in encrypted history for delivery retries. */
export interface PublishedShareDeliveryMaterial {
  /**
   * The signed plaintext policy envelope. It is retained only in encrypted
   * sender history so a delivery can be retried; it never travels in a URL.
   */
  readonly envelope: Readonly<Record<string, unknown>>;
  /** CIDv1/raw/sha2-256 of `sealedEnvelope`, and the CID in the share URL. */
  readonly shareCid: string;
  /**
   * Canonical `version || nonce || AES-256-GCM ciphertext+tag`, base64url.
   * Node reopens this exact value before authorizing email delivery.
   */
  readonly sealedEnvelope: string;
  /** 32-byte AES-GCM key for `sealedEnvelope`, base64url and fragment-only in the URL. */
  readonly envelopeKey: string;
}

export interface PublishedShare {
  readonly protocol: "tinycloud-share";
  readonly version: typeof SHARE_PUBLISH_RESULT_VERSION;
  /** The complete link is deliberately non-enumerable on production results. */
  readonly url: string;
  readonly link: { readonly kind: "native" | "policy"; readonly cid: string };
  readonly metadata: PublishedShareMetadata;
  /** Non-enumerable Policy/v3 delivery material; never included in command output. */
  readonly deliveryMaterial?: PublishedShareDeliveryMaterial;
}

/** Machine-readable output omits the complete bearer capability and delivery material. */
export function redactPublishedShare(result: PublishedShare): Omit<PublishedShare, "url" | "deliveryMaterial"> {
  return {
    protocol: "tinycloud-share",
    version: SHARE_PUBLISH_RESULT_VERSION,
    link: { ...result.link },
    metadata: {
      protocol: "tinycloud-share",
      version: 1,
      shareId: result.metadata.shareId,
      origin: result.metadata.origin,
      target: { ...result.metadata.target },
      resource: { ...result.metadata.resource },
      actions: [...result.metadata.actions],
      ...(result.metadata.expiryClamped === undefined ? {} : { expiryClamped: result.metadata.expiryClamped }),
      expiresAt: result.metadata.expiresAt,
      ...(result.metadata.renewal === undefined ? {} : { renewal: { ...result.metadata.renewal } }),
      display: { ...result.metadata.display },
    },
  };
}

export type SharePublishErrorCode =
  | "invalid-argument"
  | "authority-required"
  | "max-bytes-exceeded";

export class SharePublishError extends Error {
  readonly code: SharePublishErrorCode;
  constructor(code: SharePublishErrorCode, message: string) {
    super(message);
    this.name = "SharePublishError";
    this.code = code;
  }
}
