import { createHash, generateKeyPairSync, randomUUID } from "node:crypto";
import { join } from "node:path";
import { profilePath } from "@tinycloud/operations/state";
import {
  ackApprovalResult,
  checkApprovalResultBinding,
  collectApprovalResult,
  createApprovalRequest,
  generateRelayKey,
  isApprovalClientError,
  linkIssuerPublicKey,
  openRelayResult,
  signerFromJwk,
  type ApprovalRequesterState,
  type Ed25519PrivateJwk,
  type LinkRecord,
  type OpenKeyApprovalRequestV1,
} from "@tinycloud/share-envelope/links";
import { ExitCode } from "../config/constants.js";
import { readJson, writeJsonDurable } from "../config/storage.js";
import { tryOpenBrowser } from "../lib/browser.js";
import { CLIError } from "../output/errors.js";
import { shouldOutputJson } from "../output/formatter.js";
import { APPROVAL_POLL_INTERVAL_MS, approvalPendingError, type ApprovalWait } from "./approval-wait.js";
import { resolveOpenKeyRegistryEndpoints } from "./registry-publish-approval.js";

/**
 * Hosting a space on a new storage server for an account that signs in with OpenKey.
 *
 * The CLI asks the storage server for the key it uses for this space, then asks the owner, through an
 * OpenKey approval link, to sign the same host delegation `TinyCloudNode.hostOwnedSpace` signs with a
 * local key: one `tinycloud.space/host` permission on `<space>/space`, addressed to that server key.
 * The signed delegation comes back encrypted to this computer, which hands it to the server.
 */

const PENDING_FILE = "space-host-pending.json";
const SPACE_HOST_ABILITY = "tinycloud.space/host";
/** How long the approved host delegation stays usable for handing to the server. */
const HOST_GRANT_LIFETIME_SECONDS = 86_400;
const CLOCK_SKEW_GRACE_MS = 60_000;
const NODE_REQUEST_TIMEOUT_MS = 15_000;

export interface PendingSpaceHostRequest {
  readonly version: 1;
  readonly requestInputKey: string;
  readonly spaceId: string;
  readonly nodeOrigin: string;
  readonly nodeDid: string;
  readonly request: OpenKeyApprovalRequestV1;
  readonly requestId: string;
  readonly bodyCid: string;
  readonly approvalUrl: string;
  readonly requestExpiresAt: string;
  readonly record: LinkRecord;
  readonly apiOrigin: string;
  readonly linkApiOrigin: string;
  readonly openkeyOrigin: string;
  readonly signingKey: Ed25519PrivateJwk;
  readonly relayPrivateKey: string;
  readonly ackId: string;
  resultRef?: string;
  resultExpiresAt?: string;
}

interface PendingSpaceHostFile {
  readonly version: 1;
  readonly entries: Record<string, PendingSpaceHostRequest>;
}

export interface HostSpaceWithOpenKeyInput {
  readonly profileName: string;
  /** Full space ID, `tinycloud:pkh:eip155:<chainId>:<address>:<name>`. */
  readonly spaceId: string;
  /** The owner's account DID, `did:pkh:eip155:<chainId>:<address>`. */
  readonly ownerDid: string;
  readonly ownerAddress: string;
  readonly chainId: number;
  /** Storage server origin that should host the space. */
  readonly nodeOrigin: string;
  readonly openkeyHost?: string;
  readonly openkeyApiHost?: string;
  readonly linkApiOrigin?: string;
  readonly approvalWait?: ApprovalWait;
  readonly fetch?: typeof globalThis.fetch;
  readonly now?: () => number;
  readonly sleep?: (ms: number) => Promise<void>;
  readonly pollIntervalMs?: number;
  readonly noBrowser?: boolean;
  readonly onApprovalLink?: (info: { readonly approvalUrl: string; readonly requestId: string; readonly expiresAt: string }) => void;
}

export interface HostSpaceWithOpenKeyResult {
  readonly spaceId: string;
  readonly server: string;
  readonly hosted: true;
  /** False when the server already had this delegation (an earlier run or OpenKey handed it over). */
  readonly newlyHosted: boolean;
}

function pendingFilePath(profileName: string): string {
  return join(profilePath(profileName), PENDING_FILE);
}

function generateEphemeralEd25519Jwk(): Ed25519PrivateJwk {
  const { privateKey } = generateKeyPairSync("ed25519");
  const jwk = privateKey.export({ format: "jwk" }) as Record<string, unknown>;
  if (jwk.kty !== "OKP" || jwk.crv !== "Ed25519" || typeof jwk.x !== "string" || typeof jwk.d !== "string") {
    throw new CLIError("INTERNAL_ERROR", "Failed to generate an approval requester key.");
  }
  return { kty: "OKP", crv: "Ed25519", x: jwk.x, d: jwk.d };
}

function entryLiveUntil(entry: PendingSpaceHostRequest): number {
  const requestEnd = Date.parse(entry.requestExpiresAt);
  const resultEnd = entry.resultExpiresAt ? Date.parse(entry.resultExpiresAt) : Number.NaN;
  return Math.max(Number.isFinite(requestEnd) ? requestEnd : 0, Number.isFinite(resultEnd) ? resultEnd : 0);
}

async function readPendingFile(profileName: string, now: number): Promise<Record<string, PendingSpaceHostRequest>> {
  const raw = await readJson<PendingSpaceHostFile>(pendingFilePath(profileName));
  if (!raw || typeof raw !== "object" || raw.version !== 1 || !raw.entries || typeof raw.entries !== "object") return {};
  const entries: Record<string, PendingSpaceHostRequest> = {};
  for (const [key, entry] of Object.entries(raw.entries)) {
    if (!entry || entry.version !== 1 || typeof entry.requestId !== "string" || typeof entry.bodyCid !== "string") continue;
    // Requests that ended a while ago are dropped the next time the file is read.
    if (entryLiveUntil(entry) + CLOCK_SKEW_GRACE_MS * 11 <= now) continue;
    entries[key] = entry;
  }
  return entries;
}

async function updatePending(
  profileName: string,
  now: number,
  change: (entries: Record<string, PendingSpaceHostRequest>) => void,
): Promise<void> {
  const entries = await readPendingFile(profileName, now);
  change(entries);
  await writeJsonDurable(pendingFilePath(profileName), { version: 1, entries } satisfies PendingSpaceHostFile);
}

export async function readPendingSpaceHost(
  profileName: string,
  requestInputKey: string,
  now: number = Date.now(),
): Promise<PendingSpaceHostRequest | null> {
  return (await readPendingFile(profileName, now))[requestInputKey] ?? null;
}

/** One saved request per owner, space, server and server key, so the same command resumes the same link. */
export function spaceHostRequestInputKey(input: {
  readonly ownerDid: string;
  readonly spaceId: string;
  readonly nodeOrigin: string;
  readonly nodeDid: string;
}): string {
  return createHash("sha256")
    .update(JSON.stringify({
      kind: "space-host",
      ownerDid: input.ownerDid.toLowerCase(),
      spaceId: input.spaceId,
      nodeOrigin: input.nodeOrigin,
      nodeDid: input.nodeDid,
    }))
    .digest("hex");
}

/** Lower-case the owner address inside a pkh space ID so checksum and lower-case forms compare equal. */
function normalizeSpaceId(spaceId: string): string {
  return spaceId.replace(/^(tinycloud:pkh:eip155:\d+:)(0x[0-9a-fA-F]{40})(:)/, (_, head: string, address: string, tail: string) =>
    `${head}${address.toLowerCase()}${tail}`);
}

function serverError(code: string, message: string, exitCode: number = ExitCode.ERROR): CLIError {
  return new CLIError(code, message, exitCode);
}

/** The storage server's key for this space (`GET /peer/generate/<space>`), as a did:key. */
export async function fetchServerSpaceKey(
  nodeOrigin: string,
  spaceId: string,
  fetchFn: typeof globalThis.fetch,
): Promise<{ readonly did: string; readonly publicJwk: OpenKeyApprovalRequestV1["targetPublicJwk"] }> {
  let response: Response;
  try {
    response = await fetchFn(`${nodeOrigin}/peer/generate/${encodeURIComponent(spaceId)}`, {
      redirect: "error",
      signal: AbortSignal.timeout(NODE_REQUEST_TIMEOUT_MS),
    });
  } catch {
    throw serverError(
      "SERVER_UNAVAILABLE",
      `Couldn't reach the storage server at ${nodeOrigin}, so nothing was asked of OpenKey. Check the --server address and try again.`,
      ExitCode.NETWORK_ERROR,
    );
  }
  if (!response.ok) {
    throw serverError(
      "SERVER_UNAVAILABLE",
      `The storage server at ${nodeOrigin} didn't give its key for this space (HTTP ${response.status}), so nothing was asked of OpenKey. Check the --server address and try again.`,
      ExitCode.NETWORK_ERROR,
    );
  }
  const did = (await response.text().catch(() => "")).trim();
  const publicKey = linkIssuerPublicKey(did);
  if (!publicKey) {
    throw serverError(
      "SERVER_IDENTITY_INVALID",
      `This doesn't look like a TinyCloud storage server: ${nodeOrigin} answered with an unexpected key. Check the --server address.`,
    );
  }
  return { did, publicJwk: { kty: "OKP", crv: "Ed25519", x: Buffer.from(publicKey).toString("base64url") } };
}

function showApprovalLink(input: HostSpaceWithOpenKeyInput, entry: PendingSpaceHostRequest, isNew: boolean): void {
  input.onApprovalLink?.({ approvalUrl: entry.approvalUrl, requestId: entry.requestId, expiresAt: entry.requestExpiresAt });
  if (input.onApprovalLink || shouldOutputJson()) return;
  const name = entry.spaceId.slice(entry.spaceId.lastIndexOf(":") + 1);
  process.stderr.write(
    isNew
      ? `\nApprove hosting space "${name}" on ${entry.nodeOrigin} in OpenKey:\n  ${entry.approvalUrl}\nWaiting for your approval...\n`
      : `\nWaiting for your OpenKey approval:\n  ${entry.approvalUrl}\n`,
  );
  if (isNew && !input.noBrowser && process.stdin.isTTY && process.stderr.isTTY) {
    void tryOpenBrowser(entry.approvalUrl);
  }
}

function invalidResult(message: string): CLIError {
  return new CLIError("APPROVAL_INVALID", `${message} Nothing was sent to the storage server.`, ExitCode.AUTH_REQUIRED);
}

/**
 * Check that the delegation OpenKey returned is the host delegation this command asked for: signed by the owner,
 * addressed to this server's key for this space, and granting nothing but hosting this one space.
 */
async function checkHostDelegation(
  delegation: Record<string, unknown>,
  expected: { spaceId: string; ownerAddress: string; chainId: number; nodeDid: string },
): Promise<{ siwe: string; signature: string }> {
  const { siwe, signature } = delegation;
  if (typeof siwe !== "string" || siwe.length === 0 || typeof signature !== "string" || signature.length === 0) {
    throw invalidResult("OpenKey's answer did not include a signed host delegation.");
  }
  const [{ SiweMessage, verifyEip191MessageSignature }, { NodeWasmBindings }] = await Promise.all([
    import("@tinycloud/sdk-core"),
    import("@tinycloud/node-sdk"),
  ]);
  let message: InstanceType<typeof SiweMessage>;
  try {
    message = new SiweMessage(siwe);
  } catch {
    throw invalidResult("OpenKey returned a host delegation that could not be read.");
  }
  if (message.address.toLowerCase() !== expected.ownerAddress.toLowerCase() || Number(message.chainId) !== expected.chainId) {
    throw invalidResult("OpenKey returned a host delegation signed for a different account.");
  }
  const audience = message.uri.split("#")[0];
  if (audience !== expected.nodeDid) {
    throw invalidResult("OpenKey returned a host delegation for a different storage server.");
  }
  let entries: unknown;
  try {
    entries = new NodeWasmBindings().parseRecapFromSiwe(siwe);
  } catch {
    throw invalidResult("OpenKey returned a host delegation whose permissions could not be read.");
  }
  const expectedSpace = normalizeSpaceId(expected.spaceId);
  const onlyHost = Array.isArray(entries) && entries.length === 1 && entries.every((entry: unknown) => {
    if (!entry || typeof entry !== "object") return false;
    const { service, space, path, actions } = entry as Record<string, unknown>;
    return (service === "space" || service === "tinycloud.space") &&
      typeof space === "string" && normalizeSpaceId(space) === expectedSpace &&
      (path === "" || path === undefined || path === null) &&
      Array.isArray(actions) && actions.length === 1 && actions[0] === SPACE_HOST_ABILITY;
  });
  if (!onlyHost) {
    throw invalidResult("OpenKey returned a delegation that is not exactly the requested host permission.");
  }
  if (!(await verifyEip191MessageSignature(siwe, signature, expected.ownerAddress))) {
    throw invalidResult("OpenKey returned a host delegation whose signature does not match the account.");
  }
  return { siwe, signature };
}

async function submitToServer(
  nodeOrigin: string,
  headers: Record<string, string>,
  fetchFn: typeof globalThis.fetch,
): Promise<{ status: number; activated: string[]; skipped: string[] }> {
  let response: Response;
  try {
    response = await fetchFn(`${nodeOrigin}/delegate`, {
      method: "POST",
      headers,
      redirect: "error",
      signal: AbortSignal.timeout(NODE_REQUEST_TIMEOUT_MS),
    });
  } catch {
    throw serverError(
      "SERVER_UNAVAILABLE",
      `The owner approved, but the storage server at ${nodeOrigin} could not be reached. Run the same command again to retry; no new approval is needed while the approval is still valid.`,
      ExitCode.NETWORK_ERROR,
    );
  }
  if (!response.ok) {
    const detail = (await response.text().catch(() => "")).slice(0, 300).trim();
    throw serverError(
      "SPACE_HOST_FAILED",
      `The storage server at ${nodeOrigin} did not accept the host delegation (HTTP ${response.status}${detail ? `: ${detail}` : ""}).`,
    );
  }
  const body = await response.json().catch(() => ({})) as { activated?: unknown; skipped?: unknown };
  const list = (value: unknown) => Array.isArray(value) ? value.filter((item): item is string => typeof item === "string") : [];
  return { status: response.status, activated: list(body.activated), skipped: list(body.skipped) };
}

/**
 * Host one of the owner's spaces on `nodeOrigin`, with the owner's signature collected through an OpenKey approval link.
 * The first run prints the link (and, with `approvalWait`, exits 8 at once); running the same command again resumes the
 * same request until the owner approves, declines, or the link expires.
 */
export async function hostSpaceWithOpenKey(input: HostSpaceWithOpenKeyInput): Promise<HostSpaceWithOpenKeyResult> {
  const now = input.now ?? Date.now;
  const baseFetch = input.fetch ?? globalThis.fetch;
  const { openkeyOrigin, apiOrigin, linkApiOrigin } = resolveOpenKeyRegistryEndpoints(input);

  const server = await fetchServerSpaceKey(input.nodeOrigin, input.spaceId, baseFetch);
  const requestInputKey = spaceHostRequestInputKey({
    ownerDid: input.ownerDid,
    spaceId: input.spaceId,
    nodeOrigin: input.nodeOrigin,
    nodeDid: server.did,
  });

  const existing = await readPendingSpaceHost(input.profileName, requestInputKey, now());
  const existingMatches =
    existing !== null &&
    existing.openkeyOrigin === openkeyOrigin &&
    existing.apiOrigin === apiOrigin &&
    existing.linkApiOrigin === linkApiOrigin &&
    (Date.parse(existing.requestExpiresAt) + CLOCK_SKEW_GRACE_MS > now() ||
      (existing.resultExpiresAt !== undefined && Date.parse(existing.resultExpiresAt) > now()));

  let entry: PendingSpaceHostRequest;
  let isNew = false;
  if (existingMatches && existing) {
    entry = existing;
  } else {
    isNew = true;
    const signingKey = generateEphemeralEd25519Jwk();
    const signer = signerFromJwk(signingKey);
    const relay = generateRelayKey();
    const spaceName = input.spaceId.slice(input.spaceId.lastIndexOf(":") + 1);
    const request: OpenKeyApprovalRequestV1 = {
      issuer: signer.did,
      requesterDid: signer.did,
      requestVersion: 1,
      targetDid: server.did,
      targetPublicJwk: server.publicJwk,
      nodeOrigin: input.nodeOrigin,
      permissions: [{ service: "tinycloud.space", space: input.spaceId, path: "", actions: [SPACE_HOST_ABILITY] }],
      reason: `Host your space "${spaceName}" on the storage server ${input.nodeOrigin}.`,
      grantLifetimeSeconds: HOST_GRANT_LIFETIME_SECONDS,
      suggestedLifetimeSeconds: HOST_GRANT_LIFETIME_SECONDS,
      resultEncryptionPublicJwk: relay.publicJwk,
    };
    const created = await createApprovalRequest({
      request,
      issuerKey: signer,
      apiOrigin: linkApiOrigin,
      openkeyOrigin,
      now: now(),
      fetch: baseFetch,
    }).catch((error: unknown) => {
      throw new CLIError(
        "NETWORK_ERROR",
        `Couldn't create the OpenKey approval link: ${error instanceof Error ? error.message : String(error)}`,
        ExitCode.NETWORK_ERROR,
      );
    });
    entry = {
      version: 1,
      requestInputKey,
      spaceId: input.spaceId,
      nodeOrigin: input.nodeOrigin,
      nodeDid: server.did,
      request,
      requestId: created.id,
      bodyCid: created.bodyCid,
      approvalUrl: created.link,
      requestExpiresAt: created.expiresAt,
      record: created.record,
      apiOrigin,
      linkApiOrigin,
      openkeyOrigin,
      signingKey,
      relayPrivateKey: relay.privateKey,
      ackId: randomUUID(),
    };
    const saved = entry;
    await updatePending(input.profileName, now(), (entries) => { entries[requestInputKey] = saved; });
  }

  showApprovalLink(input, entry, isNew);

  if (isNew && input.approvalWait) {
    throw approvalPendingError(
      { step: input.approvalWait.step, of: input.approvalWait.of, approvalUrl: entry.approvalUrl, expiresAt: entry.requestExpiresAt },
      true,
    );
  }

  const requesterState: ApprovalRequesterState = {
    requestId: entry.requestId,
    bodyCid: entry.bodyCid,
    record: entry.record,
    apiOrigin: entry.apiOrigin,
    signingKey: entry.signingKey,
  };
  const clearPending = () => updatePending(input.profileName, now(), (entries) => { delete entries[requestInputKey]; });

  // OpenKey answers a declined request like an expired one (HTTP 410 `expired_request`) and adds `status: "denied"`.
  let declined = false;
  const observingFetch = (async (resource: Parameters<typeof globalThis.fetch>[0], init?: Parameters<typeof globalThis.fetch>[1]) => {
    const response = await baseFetch(resource, init);
    if (response.status === 410) {
      const body = await response.clone().json().catch(() => null) as { code?: unknown; status?: unknown } | null;
      if (body?.code === "expired_request" && body.status === "denied") declined = true;
    }
    return response;
  }) as typeof globalThis.fetch;

  let collected: Awaited<ReturnType<typeof collectApprovalResult>>;
  try {
    collected = await collectApprovalResult(requesterState, {
      fetch: observingFetch,
      ...(input.approvalWait ? { deadline: input.approvalWait.deadlineMs } : {}),
      now,
      ...(input.sleep ? { sleep: input.sleep } : {}),
      intervalMs: input.pollIntervalMs ?? APPROVAL_POLL_INTERVAL_MS,
      ...(entry.resultRef && entry.resultExpiresAt ? { known: { resultRef: entry.resultRef, expiresAt: entry.resultExpiresAt } } : {}),
      onDiscovered: async (found) => {
        entry = { ...entry, resultRef: found.resultRef, resultExpiresAt: found.expiresAt };
        const saved = entry;
        await updatePending(input.profileName, now(), (entries) => { entries[requestInputKey] = saved; });
      },
    });
  } catch (error) {
    if (declined) {
      await clearPending();
      throw new CLIError(
        "APPROVAL_REQUEST_DECLINED",
        "The owner declined hosting this space in OpenKey. Nothing was sent to the storage server.",
        ExitCode.PERMISSION_DENIED,
        { hint: "If the owner changes their mind, run the same command again to create a new approval link." },
      );
    }
    if (isApprovalClientError(error)) {
      if (error.code === "request_expired" || error.code === "result_expired" || error.code === "acknowledged" || error.code === "not_found") {
        await clearPending();
        throw new CLIError(
          "APPROVAL_EXPIRED",
          "This OpenKey approval link expired before it was used. Run the same command again to create a new link.",
          ExitCode.AUTH_REQUIRED,
        );
      }
      if (error.code === "network" || error.code === "unavailable") {
        throw new CLIError("NETWORK_ERROR", error.message, ExitCode.NETWORK_ERROR);
      }
      throw new CLIError("APPROVAL_INVALID", error.message, ExitCode.AUTH_REQUIRED);
    }
    throw error;
  }

  if (collected.status === "deadline") {
    throw approvalPendingError(
      { step: input.approvalWait?.step ?? 1, of: input.approvalWait?.of ?? 1, approvalUrl: entry.approvalUrl, expiresAt: entry.requestExpiresAt },
      false,
    );
  }

  let delegation: Record<string, unknown>;
  try {
    const opened = await openRelayResult(collected.relay, entry.requestId, entry.relayPrivateKey);
    const checked = checkApprovalResultBinding(opened, {
      requestId: entry.requestId,
      bodyCid: entry.bodyCid,
      request: entry.request,
      now: now(),
    });
    if (checked.ownerDid.toLowerCase() !== input.ownerDid.toLowerCase()) {
      throw new Error("OpenKey answered for a different account.");
    }
    delegation = checked.delegation;
  } catch (error) {
    if (error instanceof CLIError) throw error;
    throw invalidResult(error instanceof Error ? error.message : "OpenKey returned an invalid answer.");
  }

  const signed = await checkHostDelegation(delegation, {
    spaceId: input.spaceId,
    ownerAddress: input.ownerAddress,
    chainId: input.chainId,
    nodeDid: server.did,
  });
  const { NodeWasmBindings } = await import("@tinycloud/node-sdk");
  const headers = new NodeWasmBindings().siweToDelegationHeaders(signed) as Record<string, string>;
  const submitted = await submitToServer(input.nodeOrigin, headers, baseFetch);
  const hostedNow = submitted.activated.some((space) => normalizeSpaceId(space) === normalizeSpaceId(input.spaceId));
  if (submitted.skipped.some((space) => normalizeSpaceId(space) === normalizeSpaceId(input.spaceId))) {
    throw serverError(
      "SPACE_HOST_FAILED",
      `The storage server at ${input.nodeOrigin} accepted the delegation but did not host the space.`,
    );
  }

  await clearPending();
  await ackApprovalResult(requesterState, collected.resultRef, entry.ackId, { fetch: baseFetch }).catch(() => {});
  return { spaceId: input.spaceId, server: input.nodeOrigin, hosted: true, newlyHosted: hostedNow };
}
