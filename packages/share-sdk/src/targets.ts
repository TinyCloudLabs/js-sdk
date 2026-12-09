import type { ShareAuthorizationRequired, ShareAuthorizationMethod } from "./authorization.js";
import { authorizationMethodForTarget } from "./authorization.js";
import { DEFAULT_SHARE_LIFETIME_MS, redactPublishedShare, SharePublishError, SHARE_CONTENT_LIMIT, type PublishedShare, type SharePublishOptions, type SharePublishTarget } from "./publish.js";
import { base58btc } from "multiformats/bases/base58";
import { canonicalMailbox, isCanonicalEmailDomain } from "@tinycloud/share-envelope";
import { canonicalShareFilename, hasUnsafeFilenameCodePoint } from "./filename-policy.js";
import { shareRenewalWindow, type ShareRenewal } from "./renewal.js";

export type ShareTarget = SharePublishTarget;

export interface TargetPublishInput {
  readonly source: Uint8Array;
  readonly filename: string;
  readonly mediaType?: string;
  /** Additional files for a prefix resource; source remains the first file for compatibility. */
  readonly files?: readonly { readonly bytes: Uint8Array; readonly filename: string; readonly mediaType?: string }[];
  readonly target: ShareTarget;
  readonly expiresAt: Date;
  readonly expiryWasExplicit?: boolean;
  /** The relative expiry the caller asked for, in milliseconds, when it gave a duration (not a date). Lets a rerun recognise the same choice. */
  readonly expiresInMs?: number;
  readonly origin: string;
  readonly resourceKind?: "exact" | "prefix";
  readonly actions?: readonly ("read" | "list" | "edit")[];
  readonly notify?: boolean;
  readonly credentialDescriptor?: unknown;
  readonly issuerDid?: string;
  readonly issuerKid?: string;
  /** Publish as the next write-once version of this artifact and pin the share to it (TC-1428). */
  readonly artifact?: { readonly id: string; readonly note?: string };
}

export type TargetPublishOutcome = PublishedShare | ShareAuthorizationRequired;

export interface TargetPublishAdapter {
  publish(input: TargetPublishInput): Promise<TargetPublishOutcome>;
}

function validRecipientDid(value: string): boolean {
  if (value.length === 0 || value.length > 2048 || /[\u0000-\u0020\u007f]/.test(value)) return false;
  const parts = value.split(":");
  if (parts.length < 3 || parts[0] !== "did" || !/^[a-z0-9]+$/.test(parts[1] ?? "")) return false;
  const identifier = parts.slice(2);
  if (identifier.some((part) => part.length === 0)) return false;
  if (parts[1] === "web") {
    const host = identifier[0] ?? "";
    if (host.length > 253 || host.split(".").some((label) => !label || label.length > 63 || !/^[A-Za-z0-9-]+$/.test(label) || label.startsWith("-") || label.endsWith("-"))) return false;
    return identifier.slice(1).every((part) => /^[A-Za-z0-9._%-]+$/.test(part));
  }
  if (parts[1] === "pkh") return identifier.length >= 3 && identifier.every((part) => /^[A-Za-z0-9._%-]+$/.test(part));
  if (parts[1] === "key") {
    try {
      const bytes = base58btc.decode(identifier.join(":"));
      return bytes.length === 34 && bytes[0] === 0xed && bytes[1] === 0x01;
    } catch {
      return false;
    }
  }
  return false;
}

export function normalizeShareTarget(target: ShareTarget): ShareTarget {
  if (target.kind === "bearer") return target;
  if (target.kind === "recipientDid") {
    if (!validRecipientDid(target.did)) throw new TypeError("recipient DID is invalid");
    return { kind: target.kind, did: target.did };
  }
  // The credential issuer accepts only the canonical (lowercase) mailbox and
  // domain, and receivers recompute the commitment from this matcher, so the
  // target is canonicalized here rather than kept as typed.
  if (target.kind === "email") {
    const mailbox = canonicalMailbox(target.address);
    if (mailbox === undefined) throw new TypeError("recipient email is invalid");
    return { kind: target.kind, address: mailbox.email };
  }
  const domain = target.domain.toLowerCase();
  if (!isCanonicalEmailDomain(domain)) throw new TypeError("recipient email domain is invalid");
  return { kind: target.kind, domain };
}

export function targetAuthorizationMethod(target: ShareTarget): ShareAuthorizationMethod | undefined {
  return authorizationMethodForTarget(target);
}

/** The share viewer's filename rule, reported as a fixed `invalid-argument` reason. */
function publishFilename(value: string): string {
  try {
    return canonicalShareFilename(value);
  } catch {
    throw new SharePublishError("invalid-argument", hasUnsafeFilenameCodePoint(value)
      ? "filename contains control or invisible characters"
      : "filename must be one safe path segment");
  }
}

/** Route every share through the authenticated TinyCloud authority adapter. */
export async function publishTargetShare(input: SharePublishOptions & {
  readonly target: ShareTarget;
  readonly notify?: boolean;
  readonly targetAdapter?: TargetPublishAdapter;
  readonly files?: readonly { readonly bytes: Uint8Array; readonly filename: string; readonly mediaType?: string }[];
  readonly resourceKind?: "exact" | "prefix";
  readonly actions?: readonly ("read" | "list" | "edit")[];
  readonly credentialDescriptor?: unknown;
  readonly issuerDid?: string;
  readonly issuerKid?: string;
}): Promise<TargetPublishOutcome> {
  const target = normalizeShareTarget(input.target);
  const filename = publishFilename(input.filename);
  const files = input.files?.map((file) => ({ ...file, filename: publishFilename(file.filename) }));
  if (input.targetAdapter === undefined) {
    if (target.kind === "bearer") throw new SharePublishError("authority-required", "native bearer publication requires an authenticated TinyCloud node");
    return {
      state: "authorization-required",
      method: targetAuthorizationMethod(target)!,
    };
  }
  const source = input.source instanceof Uint8Array ? input.source.slice() : await (async () => {
    const chunks: Uint8Array[] = [];
    let size = 0;
    for await (const chunk of input.source as AsyncIterable<Uint8Array>) {
      if (!(chunk instanceof Uint8Array)) throw new TypeError("share publication source yielded invalid bytes");
      size += chunk.byteLength;
      if (size > (input.maxBytes ?? SHARE_CONTENT_LIMIT)) throw new SharePublishError("max-bytes-exceeded", "share publication exceeds maxBytes");
      chunks.push(chunk.slice());
    }
    const bytes = new Uint8Array(size);
    let offset = 0;
    for (const chunk of chunks) { bytes.set(chunk, offset); offset += chunk.byteLength; }
    return bytes;
  })();
  if (source.byteLength === 0) throw new SharePublishError("invalid-argument", "share content is empty");
  if (target.kind === "bearer" && input.allowBinary !== true) {
    try { new TextDecoder("utf-8", { fatal: true }).decode(source); }
    catch { throw new SharePublishError("invalid-argument", "Markdown input must be valid UTF-8"); }
  }
  const publishFiles = files === undefined || files.length === 0
    ? [{ bytes: source }]
    : files;
  const limit = input.maxBytes ?? SHARE_CONTENT_LIMIT;
  let totalBytes = 0;
  for (const file of publishFiles) {
    totalBytes += file.bytes.byteLength;
    if (!Number.isSafeInteger(totalBytes) || totalBytes > limit) {
      throw new SharePublishError("max-bytes-exceeded", "share publication exceeds the combined byte limit");
    }
  }
  const nowMs = input.now?.() ?? Date.now();
  const expiresAt = input.expiresAt ?? new Date(nowMs + DEFAULT_SHARE_LIFETIME_MS);
  if (!Number.isFinite(expiresAt.getTime()) || expiresAt.getTime() <= nowMs) throw new SharePublishError("invalid-argument", "expiresAt must be a valid future time");
  let renewal: ShareRenewal | undefined;
  if (input.renewMs !== undefined) {
    // Addressed shares sign their expiry into the policy, envelope, roots and short link: they cannot renew.
    if (target.kind !== "bearer") throw new SharePublishError("invalid-argument", "only link shares can renew");
    try { renewal = shareRenewalWindow({ publishedAt: new Date(nowMs), expiresAt, renewMs: input.renewMs }); }
    catch (error) { throw new SharePublishError("invalid-argument", error instanceof Error ? error.message : "share renewal is invalid"); }
  }
  const published = await input.targetAdapter.publish({
    source,
    filename,
    ...(files === undefined ? {} : { files }),
    ...(input.mediaType === undefined ? {} : { mediaType: input.mediaType }),
    ...(input.resourceKind === undefined ? {} : { resourceKind: input.resourceKind }),
    ...(input.actions === undefined ? {} : { actions: input.actions }),
    target,
    expiresAt,
    expiryWasExplicit: input.expiryWasExplicit ?? input.expiresAt !== undefined,
    ...(input.expiresInMs === undefined ? {} : { expiresInMs: input.expiresInMs }),
    origin: input.origin,
    ...(input.notify === undefined ? {} : { notify: input.notify }),
    ...(input.credentialDescriptor === undefined ? {} : { credentialDescriptor: input.credentialDescriptor }),
    ...(input.issuerDid === undefined ? {} : { issuerDid: input.issuerDid }),
    ...(input.issuerKid === undefined ? {} : { issuerKid: input.issuerKid }),
  });
  if (renewal === undefined || "state" in published) return published;
  return withMetadata(published, { ...published.metadata, renewal });
}

/** The same published share with other metadata; the hidden link and `toJSON` stay as the adapter defined them. */
function withMetadata(published: PublishedShare, metadata: PublishedShare["metadata"]): PublishedShare {
  const { toJSON, ...descriptors } = Object.getOwnPropertyDescriptors(published) as Record<string, PropertyDescriptor>;
  const copy = Object.create(Object.getPrototypeOf(published), { ...descriptors, metadata: { value: metadata, enumerable: true } }) as PublishedShare;
  if (toJSON !== undefined) Object.defineProperty(copy, "toJSON", { enumerable: false, value: () => redactPublishedShare(copy) });
  return copy;
}
