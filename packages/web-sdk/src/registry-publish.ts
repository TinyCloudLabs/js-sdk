// Publish the owner's registry location record from TinyCloud One or Home.
//
// Only those first-party origins may ask for the record's owner signature; every other
// host gets `"needs-one"` and sends the person to TinyCloud One to finish setup.
//
// This module is dynamic-import()'d from `tcw.ts` so none of it lands in the
// root web-sdk chunk. Everything the publish needs comes in through
// `EnsureOwnerRegistryRecordOptions` from tcw.ts, which already owns the registry
// URL and the caching stores; this module never reaches into TinyCloudNode privates.

import type {
  LocationRecordSigner,
  LocationRecordV2,
  LocationRecordV2Payload,
  RegistryCacheStore,
  RegistrySequenceStore,
  RegistryVerdictCache,
} from "@tinycloud/sdk-core";
import {
  BOOTSTRAP_SPACE_NAMES,
  bootstrapSpaceId,
  canonicalLocationPayloadV2,
  DEFAULT_TINYCLOUD_LOCATION_REGISTRY_URL,
  lookupOwnerRegistryVerdict,
  parsePkhDid,
} from "@tinycloud/sdk-core";
// publishLocationRecordV2 lives on the registry-publication subpath only; sdk-core's
// root index exports `publishLocationRecord` (the V1 publisher), not V2.
import { clearLocationRecordV2, publishLocationRecordV2 } from "@tinycloud/sdk-core/registry-publication";

import type { TinyCloudNode } from "@tinycloud/node-sdk";

/**
 * Origins that may publish the owner's record: TinyCloud One and Home. OpenKey's
 * registry-record allowlist also signs for secrets.tinycloud.xyz and share.tinycloud.xyz,
 * but the SDK publishes only from these two and returns `"needs-one"` elsewhere without
 * asking for a signature.
 */
export const REGISTRY_PUBLISH_ORIGINS: readonly string[] = [
  "https://tinycloud.one",
  "https://home.tinycloud.xyz",
];

/** Error code OpenKey's API returns when it refuses to sign a registry record for the calling origin. */
const REGISTRY_SIGN_REFUSED_CODE = "registry_record_sign_refused";
/** Message OpenKey's popup and embed return for the same refusal. */
const REGISTRY_SIGN_REFUSED_MESSAGE = "REGISTRY_RECORD_SIGN_REFUSED";

/** True when `error` (or anything in its `cause` chain) is OpenKey's registry-record sign refusal. */
export function isRegistryRecordSignRefusal(error: unknown): boolean {
  let current: unknown = error;
  for (let depth = 0; depth < 5 && current !== null && typeof current === "object"; depth++) {
    const { code, message, cause } = current as { code?: unknown; message?: unknown; cause?: unknown };
    if (code === REGISTRY_SIGN_REFUSED_CODE) return true;
    if (typeof message === "string" && message.includes(REGISTRY_SIGN_REFUSED_MESSAGE)) return true;
    current = cause;
  }
  return false;
}

/**
 * Outcome of the publish attempt. Returned from `tcw.ensureOwnerRegistryRecord` so the
 * host can react.
 */
export type RegistryPublishOutcome =
  | "published"       // Sent to registry, verified, cached.
  | "already-current" // The registry already has the owner's record; nothing to do.
  | "needs-one"       // The owner has no record and this host cannot publish one; send them to TinyCloud One (`AccountSetupRequiredError.setupUrl`).
  | "unavailable";    // Registry unreachable, signer missing, or publish failed.

/** A signer that produces an EIP-191 signature over a canonical location-record message for a specific owner `did:pkh`. */
export interface OwnerMessageSigner {
  readonly subject: string;      // did:pkh:eip155:{chainId}:{address}
  readonly signMessage: (message: string) => Promise<string>;
}

export interface EnsureOwnerRegistryRecordOptions {
  node: TinyCloudNode;
  /** Owner's did:pkh, taken from `node.did` in tcw.ts (only computed for wallet / OpenKey owners). */
  subject: string;
  /** The page's origin. Only `REGISTRY_PUBLISH_ORIGINS` may publish. */
  origin: string | undefined;
  /** Registry endpoint. Defaults to `DEFAULT_TINYCLOUD_LOCATION_REGISTRY_URL` when undefined; `null` from host config means the registry is explicitly disabled and the publish is skipped. */
  registryUrl?: string | null;
  /** Optional: SDK-side registry stores, so publication uses the same sequences / cache as everything else. */
  registryChainId?: number;
  registrySequenceStore?: RegistrySequenceStore;
  registryCacheStore?: RegistryCacheStore;
  registryVerdictCache?: RegistryVerdictCache;
  /** Resolves the owner signer. Returning `undefined` means we have no way to sign (skip). */
  resolveSigner: () => Promise<OwnerMessageSigner | undefined>;
  /** Host-supplied error hook. Called for every failure before we map the outcome. Never throws. */
  onError?: (error: unknown) => void;
  /**
   * Called after every await the helper issues. Throws when the signed-in session has
   * changed under the helper (sign-out, account switch). Fail-closed: the helper catches
   * the throw, reports via `onError`, and returns `"unavailable"` without writing anything,
   * so a stale call after a sign-out never reaches the registry.
   */
  assertCurrent?: () => void;
  /** Overridable for tests. */
  now?: () => Date;
  /** Overridable for tests; defaults to the globalThis fetch used elsewhere in the SDK. */
  fetch?: typeof fetch;
}

/** The owner's verdict with the caller's registry stores, or `undefined` (reported) when the lookup throws. */
function lookupVerdict(options: InspectOwnerRegistryRecordOptions, registryUrl: string) {
  return lookupOwnerRegistryVerdict(options.subject, {
    registryUrl,
    ...(options.registryChainId !== undefined ? { registryChainId: options.registryChainId } : {}),
    ...(options.registrySequenceStore ? { sequenceStore: options.registrySequenceStore } : {}),
    ...(options.registryCacheStore ? { cacheStore: options.registryCacheStore } : {}),
    ...(options.registryVerdictCache ? { verdictCache: options.registryVerdictCache } : {}),
    ...(options.fetch ? { fetch: options.fetch } : {}),
    dataRead: true,
  }).catch((error) => {
    options.onError?.(error);
    return undefined;
  });
}

/**
 * Called by `tcw.ensureOwnerRegistryRecord` for a `did:pkh` owner. Guards:
 *
 * 1. The registry verdict is read first. Anything but `unregistered` returns
 *    `"already-current"`, and an `offline` verdict returns `"unavailable"` because a cold
 *    registry cannot prove the owner is absent.
 * 2. An unregistered owner on an origin outside `REGISTRY_PUBLISH_ORIGINS` returns
 *    `"needs-one"` before anything is signed.
 * 3. The record's node identity comes only from `node.activeNodeIdentity()`, never from
 *    caller input: a signed record pointing at the wrong node is the real attacker gain.
 *    The record lists every account space (`BOOTSTRAP_SPACE_NAMES`, as OpenKey's account
 *    setup does) plus `node.spaceId`, all on that node, and names it as the encryption
 *    node. The router treats a record as complete: a space it leaves out, or a null
 *    encryption node, stops routing for that owner.
 * 4. An existing record is never overwritten or merged. `publishLocationRecordV2`'s
 *    pre-sign re-read refuses the publish if a record has appeared since the verdict.
 * 5. `assertCurrent` runs after each await here and last in `onPrepared`, before the
 *    signature prompt. A sign-out or account switch by then throws: nothing is signed or
 *    PUT, and the call returns `"unavailable"`. One during the signature prompt or the PUT
 *    is not stopped; the PUT goes ahead and the check after it returns `"unavailable"`.
 * 6. OpenKey's registry-record sign refusal maps to `"needs-one"`. Every other error is
 *    swallowed and funnelled through `onError`; this never throws.
 */
export async function ensureOwnerRegistryRecord(options: EnsureOwnerRegistryRecordOptions): Promise<RegistryPublishOutcome> {
  const { node, subject, onError, resolveSigner, assertCurrent } = options;
  const registryUrl = options.registryUrl === undefined ? DEFAULT_TINYCLOUD_LOCATION_REGISTRY_URL : options.registryUrl;
  if (registryUrl === null) return "unavailable";
  try {
    const verdict = await lookupVerdict(options, registryUrl);
    assertCurrent?.();
    if (!verdict) return "unavailable";
    if (verdict.status !== "unregistered") return "already-current";
    if ((verdict as { offline?: boolean }).offline === true) return "unavailable";
    if (!options.origin || !REGISTRY_PUBLISH_ORIGINS.includes(options.origin)) return "needs-one";

    const activeNode = await node.activeNodeIdentity();
    assertCurrent?.();
    const space = node.spaceId;
    if (typeof space !== "string" || !space.startsWith("tinycloud:")) return "unavailable";
    const owner = parsePkhDid(subject);
    if (!owner) return "unavailable";
    const spaces: string[] = BOOTSTRAP_SPACE_NAMES.map((name) => bootstrapSpaceId(owner.address, owner.chainId, name));
    if (!spaces.some((listed) => listed.toLowerCase() === space.toLowerCase())) spaces.push(space);
    const recordNode = { did: activeNode.nodeDid, url: activeNode.origin };

    const signer = await resolveSigner().catch((error) => {
      onError?.(error);
      return undefined;
    });
    assertCurrent?.();
    if (!signer) return "unavailable";
    // The signer's subject and `subject` both come from `node.did` in tcw.ts. The real
    // guards are `signLocationRecordV2`'s type/subject enforcement and the registry's
    // EIP-191 recover against the record's subject, which rejects any mismatch.
    const recordSigner: LocationRecordSigner = {
      type: "did:pkh",
      signMessage: (message) => signer.signMessage(message),
    };

    try {
      await publishLocationRecordV2({
        registryUrl,
        subject,
        signer: recordSigner,
        memberships: spaces.map((listed) => ({ space: listed, node: recordNode, mode: "read-write" as const })),
        encryptionNode: recordNode,
        // Authoritative no-overwrite guarantee: the live pre-sign read must still be empty.
        // The session check sits here so the only remaining window is the signature prompt.
        onPrepared: async (_prepared, current) => {
          assertCurrent?.();
          return current === null;
        },
        ...(options.fetch ? { fetch: options.fetch } : {}),
        ...(options.now ? { now: options.now } : {}),
      });
      assertCurrent?.();
      options.registryVerdictCache?.invalidate(registryUrl, subject);
      return "published";
    } catch (error) {
      if (isRegistryRecordSignRefusal(error)) return "needs-one";
      onError?.(error);
      return "unavailable";
    }
  } catch (error) {
    onError?.(error);
    return "unavailable";
  }
}

// Repair of an existing record that is missing account spaces or the encryption node.
//
// `ensureOwnerRegistryRecord` is create-only. Before it listed every account space, it published
// first records with only the session's space and no encryption node; the router treats a
// registered record as complete, so the other spaces and encryption stopped routing. The repair
// below completes such a record with the owner's own signature, under the same rules as OpenKey's
// operator repair (apps/api/src/services/account-record-repair.ts): it only adds.

/** What the owner's verified v2 record holds. Returned by `tcw.inspectOwnerRegistryRecord`. */
export type OwnerRegistryRecordState =
  | "complete"     // Every account space is listed (on any node) and an encryption node is named.
  | "incomplete"   // An account space is not listed at all, or the encryption node is null.
  | "absent"       // The registry has no record for the owner.
  | "unavailable"; // Registry unreachable or disabled, no verified v2 record, or the owner is not a did:pkh.

/** Outcome of `tcw.repairOwnerRegistryRecord`. */
export type RegistryRepairOutcome =
  | "repaired"         // The missing spaces and/or encryption node were added; the registry accepted the record.
  | "already-complete" // Nothing is missing; nothing was signed.
  | "absent"           // No record to repair; `ensureOwnerRegistryRecord` publishes the first one.
  | "needs-one"        // This host cannot sign the repair (not TinyCloud One or Home, or OpenKey refused).
  | "unavailable";     // Registry unreachable, no single node to add to, signer missing, record changed, or publish failed.

export type InspectOwnerRegistryRecordOptions = Pick<EnsureOwnerRegistryRecordOptions,
  "subject" | "registryUrl" | "registryChainId" | "registrySequenceStore" | "registryCacheStore" |
  "registryVerdictCache" | "onError" | "assertCurrent" | "fetch">;

type RecordNode = { did: string; url: string };

interface RecordInspection {
  state: OwnerRegistryRecordState;
  record?: LocationRecordV2;
  /** Account space URIs the record does not list, in BOOTSTRAP_SPACE_NAMES order. */
  missing: string[];
}

/** Same space, with the owner address compared case-insensitively (as the router does). */
function sameSpace(a: string, b: string): boolean {
  const re = /^(tinycloud:pkh:eip155:[1-9][0-9]*:)(0x[a-fA-F0-9]{40})(:[^/?#\s]+)$/;
  const x = re.exec(a);
  const y = re.exec(b);
  if (!x || !y) return a === b;
  return x[1] === y[1] && x[2]!.toLowerCase() === y[2]!.toLowerCase() && x[3] === y[3];
}

async function inspectRecord(options: InspectOwnerRegistryRecordOptions): Promise<RecordInspection> {
  const unavailable: RecordInspection = { state: "unavailable", missing: [] };
  const registryUrl = options.registryUrl === undefined ? DEFAULT_TINYCLOUD_LOCATION_REGISTRY_URL : options.registryUrl;
  const owner = parsePkhDid(options.subject);
  if (registryUrl === null || !owner) return unavailable;
  const verdict = await lookupVerdict(options, registryUrl);
  options.assertCurrent?.();
  if (!verdict || verdict.status === "unavailable" || (verdict as { offline?: boolean }).offline === true) return unavailable;
  if (verdict.status === "unregistered") return { state: "absent", missing: [] };
  const record = verdict.record;
  if (!record) return unavailable;
  const missing = BOOTSTRAP_SPACE_NAMES.map((name) => bootstrapSpaceId(owner.address, owner.chainId, name))
    .filter((space) => !record.spaces.some((listed) => sameSpace(listed.space, space)));
  return { state: missing.length > 0 || record.encryptionNode === null ? "incomplete" : "complete", record, missing };
}

/**
 * Read-only: the state of the owner's verified v2 record. Never signs or writes. Errors are
 * reported through `onError` and return `"unavailable"`; this never throws.
 */
export async function inspectOwnerRegistryRecord(options: InspectOwnerRegistryRecordOptions): Promise<OwnerRegistryRecordState> {
  try {
    return (await inspectRecord(options)).state;
  } catch (error) {
    options.onError?.(error);
    return "unavailable";
  }
}

const membershipKey = (nodes: ReadonlyArray<{ did: string; mode: string }>) =>
  nodes.map((n) => `${n.did} ${n.mode}`).sort().join("\n");

/**
 * True when `proposed` is exactly `current` plus the planned additions: every node, space
 * membership and the encryption node of `current` unchanged; the only new things are `node`
 * (if the record did not name it), the `added` spaces read-write on `node` only, and the
 * encryption node when `current` had none; the sequence is the next one.
 */
export function isRepairSuperset(
  proposed: Readonly<LocationRecordV2Payload>, current: Readonly<LocationRecordV2Payload>,
  node: RecordNode, added: readonly string[],
): boolean {
  if (proposed.version !== 2 || proposed.subject !== current.subject || proposed.sequence !== current.sequence + 1) return false;
  const nodes = new Map(proposed.nodes.map((n) => [n.did, n.url]));
  if (nodes.size !== proposed.nodes.length || nodes.get(node.did) !== node.url) return false;
  if (current.nodes.some((n) => nodes.get(n.did) !== n.url)) return false;
  if (nodes.size !== new Set([...current.nodes.map((n) => n.did), node.did]).size) return false;
  const spaces = new Map(proposed.spaces.map((s) => [s.space, s.nodes]));
  if (spaces.size !== proposed.spaces.length) return false;
  for (const s of current.spaces) {
    const after = spaces.get(s.space);
    if (!after || membershipKey(after) !== membershipKey(s.nodes)) return false;
  }
  const extra = [...spaces.keys()].filter((space) => !current.spaces.some((s) => s.space === space));
  if (extra.sort().join("\n") !== [...added].sort().join("\n")) return false;
  const planned = membershipKey([{ did: node.did, mode: "read-write" }]);
  if (extra.some((space) => membershipKey(spaces.get(space)!) !== planned)) return false;
  if (proposed.encryptionNode !== (current.encryptionNode ?? node.did)) return false;
  return extra.length > 0 || current.encryptionNode === null;
}

/**
 * Called by `tcw.repairOwnerRegistryRecord`. Completes an existing record; never creates one.
 *
 * 1. The record is inspected first: `"absent"`, `"already-complete"` or `"unavailable"` return
 *    without a signature.
 * 2. An origin outside `REGISTRY_PUBLISH_ORIGINS` returns `"needs-one"` before anything is
 *    signed; OpenKey's sign refusal also maps to `"needs-one"`.
 * 3. The node added to is the record's only node, or the active node when the record already
 *    names it with the same URL. Anything else is ambiguous: `"unavailable"`.
 * 4. Only additions: each missing account space read-write on that node, and that node as the
 *    encryption node when the record has none. Existing memberships, nodes and the encryption
 *    node are never removed or changed.
 * 5. `onPrepared` checks that the registry's live record is the one inspected and that the
 *    merged record is exactly it plus the planned additions with the next sequence; otherwise
 *    nothing is signed and the call returns `"unavailable"`.
 * 6. `assertCurrent` guards as in `ensureOwnerRegistryRecord`. Never throws.
 */
export async function repairOwnerRegistryRecord(options: EnsureOwnerRegistryRecordOptions): Promise<RegistryRepairOutcome> {
  const { node, subject, onError, assertCurrent } = options;
  try {
    const inspection = await inspectRecord(options);
    const current = inspection.record;
    if (inspection.state === "absent") return "absent";
    if (inspection.state === "complete") return "already-complete";
    if (inspection.state !== "incomplete" || !current) return "unavailable";
    if (!options.origin || !REGISTRY_PUBLISH_ORIGINS.includes(options.origin)) return "needs-one";
    const registryUrl = options.registryUrl ?? DEFAULT_TINYCLOUD_LOCATION_REGISTRY_URL;

    let target: RecordNode | undefined;
    if (current.nodes.length === 1) {
      target = { ...current.nodes[0]! };
    } else {
      const active = await node.activeNodeIdentity();
      assertCurrent?.();
      const named = current.nodes.find((n) => n.did === active.nodeDid && n.url === active.origin);
      if (named) target = { ...named };
    }
    if (!target) return "unavailable";
    const recordNode = target;

    const added = inspection.missing;
    const setsEncryption = current.encryptionNode === null;
    // The publisher needs one membership. With no space missing (only the encryption node), the
    // node's existing membership of a listed space is passed as it stands; merging it changes nothing.
    const memberships: Array<{ space: string; node: RecordNode; mode: "read-write" | "read-only" }> =
      added.map((space) => ({ space, node: recordNode, mode: "read-write" }));
    if (memberships.length === 0) {
      const anchor = current.spaces.find((s) => s.nodes.some((m) => m.did === recordNode.did));
      const mode = anchor?.nodes.find((m) => m.did === recordNode.did)?.mode;
      if (!anchor || !mode) return "unavailable";
      memberships.push({ space: anchor.space, node: recordNode, mode });
    }

    const signer = await options.resolveSigner().catch((error) => {
      onError?.(error);
      return undefined;
    });
    assertCurrent?.();
    if (!signer) return "unavailable";
    const recordSigner: LocationRecordSigner = {
      type: "did:pkh",
      signMessage: (message) => signer.signMessage(message),
    };

    try {
      let prepared = false;
      await publishLocationRecordV2({
        registryUrl,
        subject,
        signer: recordSigner,
        memberships,
        ...(setsEncryption ? { encryptionNode: recordNode } : {}),
        onPrepared: async (payload, latest) => {
          assertCurrent?.();
          prepared = true;
          return latest !== null
            && canonicalLocationPayloadV2(latest) === canonicalLocationPayloadV2(current)
            && isRepairSuperset(payload, current, recordNode, added);
        },
        ...(options.fetch ? { fetch: options.fetch } : {}),
        ...(options.now ? { now: options.now } : {}),
      });
      assertCurrent?.();
      options.registryVerdictCache?.invalidate(registryUrl, subject);
      return prepared ? "repaired" : "already-complete";
    } catch (error) {
      if (isRegistryRecordSignRefusal(error)) return "needs-one";
      onError?.(error);
      return "unavailable";
    }
  } catch (error) {
    onError?.(error);
    return "unavailable";
  }
}

/** Outcome of `tcw.clearOwnerRegistryRecord`. */
export type RegistryClearOutcome =
  | "cleared"       // The registry accepted an empty signed record and an independent read returned it.
  | "already-empty" // The verified record already lists no node, space or encryption node; nothing was signed.
  | "absent"        // The registry has no v2 record for the owner; nothing was signed.
  | "needs-one"     // This host cannot sign the clear (not TinyCloud One or Home, or OpenKey refused).
  | "unavailable";  // Registry unreachable or disabled, signer missing, session or record changed, or the write could not be confirmed.

/**
 * Called by `tcw.clearOwnerRegistryRecord`. Replaces the owner's v2 record with an empty one
 * signed by the owner; never merges and never contacts a storage node.
 *
 * 1. `"absent"` and `"already-empty"` return without a signature, from any origin.
 * 2. When a write would follow, an origin outside `REGISTRY_PUBLISH_ORIGINS` returns
 *    `"needs-one"` before anything is signed or written; OpenKey's sign refusal also maps to
 *    `"needs-one"`.
 * 3. The signer is resolved only once a write is due. `assertCurrent` runs in `onPrepared`,
 *    after the signature and immediately before the PUT, so a sign-out or account switch during
 *    the signature prompt is refused before anything is written.
 * 4. A live record that is not the one inspected, a changed remembered sequence, a rejected
 *    PUT or a read-back that differs from the signed record returns `"unavailable"`. Nothing is
 *    retried. Never throws.
 */
export async function clearOwnerRegistryRecord(options: EnsureOwnerRegistryRecordOptions): Promise<RegistryClearOutcome> {
  const { subject, onError, assertCurrent } = options;
  const registryUrl = options.registryUrl === undefined ? DEFAULT_TINYCLOUD_LOCATION_REGISTRY_URL : options.registryUrl;
  if (registryUrl === null || !parsePkhDid(subject)) return "unavailable";
  const baseFetch = options.fetch ?? globalThis.fetch.bind(globalThis);
  let prepared = false;
  let originRefused = false;
  const recordSigner: LocationRecordSigner = {
    type: "did:pkh",
    signMessage: async (message) => {
      const signer = await options.resolveSigner();
      assertCurrent?.();
      if (!signer) throw new Error("No owner signer is available to clear the registry record.");
      const signature = await signer.signMessage(message);
      assertCurrent?.();
      return signature;
    },
  };
  try {
    const cleared = await clearLocationRecordV2({
      registryUrl,
      subject,
      signer: recordSigner,
      ...(options.registrySequenceStore ? { sequenceStore: options.registrySequenceStore } : {}),
      ...(options.registryCacheStore ? { cacheStore: options.registryCacheStore } : {}),
      onPrepared: () => {
        assertCurrent?.();
        if (!options.origin || !REGISTRY_PUBLISH_ORIGINS.includes(options.origin)) {
          originRefused = true;
          return false;
        }
        prepared = true;
        return true;
      },
      fetch: (input, init) => {
        if (init?.method === "PUT") assertCurrent?.();
        return baseFetch(input, init);
      },
      ...(options.now ? { now: options.now } : {}),
    });
    assertCurrent?.();
    if (cleared === null) return "absent";
    if (!prepared) return "already-empty";
    options.registryVerdictCache?.invalidate(registryUrl, subject);
    return "cleared";
  } catch (error) {
    if (originRefused || isRegistryRecordSignRefusal(error)) return "needs-one";
    onError?.(error);
    return "unavailable";
  }
}

// Re-exports so tcw.ts callers can see the types without importing sdk-core directly.
export type { LocationRecordV2, LocationRecordV2Payload };
