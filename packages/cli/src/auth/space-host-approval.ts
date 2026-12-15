import { createHash, generateKeyPairSync, randomUUID } from "node:crypto";
import { join } from "node:path";
import { profilePath } from "@tinycloud/operations/state";
import {
  ackApprovalResult,
  buildSpaceHostApprovalSpec,
  checkSpaceHostResultBinding,
  collectApprovalResult,
  createApprovalRequest,
  discoverApprovalResult,
  ed25519KeyProblem,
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
 * The link carries a typed `space-host` request (the space, the server address, the server key) and OpenKey
 * writes the message itself. One temporary key makes the request and collects the answer. The signed
 * delegation comes back encrypted to this computer, which hands it to the server.
 */

const PENDING_FILE = "space-host-pending.json";
const SPACE_HOST_ABILITY = "tinycloud.space/host";
const CLOCK_SKEW_GRACE_MS = 60_000;
/** A request that ended is kept this long: OpenKey holds an answer given just before the end for 10 more minutes. */
const ENDED_REQUEST_KEPT_MS = CLOCK_SKEW_GRACE_MS * 11;
const NODE_REQUEST_TIMEOUT_MS = 15_000;
/** The SIWE domain OpenKey writes into every message it signs for the CLI. */
const OPENKEY_SIWE_DOMAIN = "cli.tinycloud.xyz";
/** A host delegation lasts one calendar year, which is at most 366 days. */
const MAX_HOST_DELEGATION_MS = 366 * 24 * 60 * 60 * 1000;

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
  /** Saved before the approval is first sent to the server, whose reply may be lost. */
  submittedAt?: string;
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
    // Only typed space-host requests can be resumed; any other saved request cannot be collected.
    if (entry.request?.context?.kind !== "space-host") continue;
    // Requests that ended a while ago are dropped the next time the file is read.
    if (entryLiveUntil(entry) + ENDED_REQUEST_KEPT_MS <= now) continue;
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
): Promise<string> {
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
  const key = linkIssuerPublicKey(did);
  if (!key || ed25519KeyProblem(key) !== null) {
    throw serverError(
      "SERVER_IDENTITY_INVALID",
      `This doesn't look like a TinyCloud storage server: ${nodeOrigin} answered with an unexpected key. Check the --server address.`,
    );
  }
  return did;
}

function showApprovalLink(input: HostSpaceWithOpenKeyInput, entry: PendingSpaceHostRequest, isNew: boolean): void {
  input.onApprovalLink?.({ approvalUrl: entry.approvalUrl, requestId: entry.requestId, expiresAt: entry.requestExpiresAt });
  if (input.onApprovalLink) return;
  // The owner has already answered: the run goes on to collect it, so there is nothing to wait for.
  if (entry.resultRef !== undefined) return;
  // With --json and --timeout, the pending result carries the link; any other run prints it here.
  if (shouldOutputJson() && input.approvalWait) return;
  const name = entry.spaceId.slice(entry.spaceId.lastIndexOf(":") + 1);
  process.stderr.write(
    isNew
      ? `\nApprove hosting space "${name}" on ${entry.nodeOrigin} in OpenKey:\n  ${entry.approvalUrl}\nWaiting for your approval...\n`
      : `\nWaiting for your OpenKey approval:\n  ${entry.approvalUrl}\n`,
  );
  if (
    isNew && !input.noBrowser && !shouldOutputJson() && process.stdin.isTTY && process.stderr.isTTY &&
    process.env.TC_AUTH_NO_POPUP !== "1" && process.env.TC_NO_POPUP !== "1"
  ) {
    void tryOpenBrowser(entry.approvalUrl);
  }
}

function invalidResult(message: string): CLIError {
  return new CLIError(
    "APPROVAL_INVALID",
    `${message} Nothing was sent to the storage server. Run the same command again to create a new approval link.`,
    ExitCode.AUTH_REQUIRED,
  );
}

/**
 * Check that the delegation OpenKey returned is the host delegation this command asked for: signed by the owner,
 * addressed to this server's key for this space, and granting nothing but hosting this one space.
 */
async function checkHostDelegation(
  delegation: { readonly siwe: string; readonly signature: string },
  expected: { spaceId: string; ownerAddress: string; chainId: number; nodeDid: string; now: number },
): Promise<void> {
  const { siwe, signature } = delegation;
  const [{ SiweMessage, extractRecapAttenuations, recapCaveatsEqual, verifyEip191MessageSignature }, { NodeWasmBindings }] = await Promise.all([
    import("@tinycloud/sdk-core"),
    import("@tinycloud/node-sdk"),
  ]);
  let message: InstanceType<typeof SiweMessage>;
  try {
    message = new SiweMessage(siwe);
  } catch {
    throw invalidResult("OpenKey returned a host delegation that could not be read.");
  }
  // The signature covers `siwe`, so every field checked below must be read from exactly those bytes.
  if (message.prepareMessage() !== siwe) {
    throw invalidResult("OpenKey returned a host delegation that could not be read.");
  }
  if (message.domain !== OPENKEY_SIWE_DOMAIN) {
    throw invalidResult("OpenKey returned a host delegation written for a different site.");
  }
  if (message.address.toLowerCase() !== expected.ownerAddress.toLowerCase() || Number(message.chainId) !== expected.chainId) {
    throw invalidResult("OpenKey returned a host delegation signed for a different account.");
  }
  if (message.uri !== expected.nodeDid) {
    throw invalidResult("OpenKey returned a host delegation for a different storage server.");
  }
  const issuedAt = Date.parse(message.issuedAt ?? "");
  const notBefore = message.notBefore === undefined ? undefined : Date.parse(message.notBefore);
  const expiresAt = Date.parse(message.expirationTime ?? "");
  if (!Number.isFinite(expiresAt) || !(expiresAt > expected.now)) {
    throw invalidResult("OpenKey returned a host delegation that has no end date or has already ended.");
  }
  if (
    !Number.isFinite(issuedAt) || issuedAt > expected.now + CLOCK_SKEW_GRACE_MS ||
    (notBefore !== undefined && !(Number.isFinite(notBefore) && notBefore <= expected.now + CLOCK_SKEW_GRACE_MS))
  ) {
    throw invalidResult("OpenKey returned a host delegation that does not start now.");
  }
  if (expiresAt > issuedAt + MAX_HOST_DELEGATION_MS || expiresAt > expected.now + MAX_HOST_DELEGATION_MS) {
    throw invalidResult("OpenKey returned a host delegation that lasts longer than one year.");
  }
  let entries: unknown;
  try {
    entries = new NodeWasmBindings().parseRecapFromSiwe(siwe);
  } catch {
    throw invalidResult("OpenKey returned a host delegation whose permissions could not be read.");
  }
  const expectedSpace = normalizeSpaceId(expected.spaceId);
  // A host delegation carries no conditions: the server hosts the whole space or nothing.
  let unconstrained = false;
  try {
    unconstrained = Object.values(extractRecapAttenuations(siwe)).every((abilities) =>
      Object.values(abilities).every((caveats) => recapCaveatsEqual(caveats as Record<string, unknown>[], undefined)));
  } catch {
    unconstrained = false;
  }
  const onlyHost = Array.isArray(entries) && entries.length === 1 && entries.every((entry: unknown) => {
    if (!entry || typeof entry !== "object") return false;
    const { service, space, path, actions } = entry as Record<string, unknown>;
    return unconstrained && (service === "space" || service === "tinycloud.space") &&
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
}

/**
 * The approval was sent in an earlier run that got no clear answer, and sending it again cannot give one: the server
 * answers a delegation it already holds with empty lists, or OpenKey no longer keeps the approval. A new approval is a
 * new delegation, which the server answers by naming the space as hosted or left out.
 */
function unconfirmedError(nodeOrigin: string): CLIError {
  return new CLIError(
    "SPACE_HOST_UNCONFIRMED",
    `Could not confirm whether the storage server at ${nodeOrigin} hosts the space. ` +
      "Run the same command again: it makes a new approval link, and once the owner approves it, the server gives a definite answer.",
    ExitCode.ERROR,
  );
}

/** The server's answer to the delegation: the spaces it now hosts, and the ones it left out. */
async function submitToServer(
  nodeOrigin: string,
  headers: Record<string, string>,
  fetchFn: typeof globalThis.fetch,
  /** Called before the error when the server refused this delegation, so sending it again would not help. */
  onRefused: () => Promise<void>,
): Promise<{ activated: string[]; skipped: string[]; /** Both lists are there and empty. */ empty: boolean }> {
  const noAnswer = () => serverError(
    "SERVER_UNAVAILABLE",
    `The owner approved, but the storage server at ${nodeOrigin} did not answer. Run the same command again to retry.`,
    ExitCode.NETWORK_ERROR,
  );
  let response: Response;
  try {
    response = await fetchFn(`${nodeOrigin}/delegate`, {
      method: "POST",
      headers,
      redirect: "error",
      signal: AbortSignal.timeout(NODE_REQUEST_TIMEOUT_MS),
    });
  } catch {
    throw noAnswer();
  }
  if (!response.ok) {
    const detail = (await response.text().catch(() => "")).slice(0, 300).trim();
    const refused = response.status < 500 && response.status !== 408 && response.status !== 429;
    if (refused) await onRefused();
    throw serverError(
      "SPACE_HOST_FAILED",
      `The storage server at ${nodeOrigin} did not accept the host delegation (HTTP ${response.status}${detail ? `: ${detail}` : ""}). ` +
        (refused
          ? "Run the same command again to ask for a new approval."
          : "Run the same command again to retry."),
    );
  }
  // A reply that breaks off is a lost reply: the server may have taken the delegation.
  const body = await response.json().catch(() => { throw noAnswer(); }) as { activated?: unknown; skipped?: unknown } | null;
  const list = (value: unknown) => Array.isArray(value) ? value.filter((item): item is string => typeof item === "string") : [];
  const isEmpty = (value: unknown) => Array.isArray(value) && value.length === 0;
  return { activated: list(body?.activated), skipped: list(body?.skipped), empty: isEmpty(body?.activated) && isEmpty(body?.skipped) };
}

function requesterStateOf(entry: PendingSpaceHostRequest): ApprovalRequesterState {
  return {
    requestId: entry.requestId,
    bodyCid: entry.bodyCid,
    record: entry.record,
    apiOrigin: entry.apiOrigin,
    signingKey: entry.signingKey,
  };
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

  const nodeDid = await fetchServerSpaceKey(input.nodeOrigin, input.spaceId, baseFetch);
  const requestInputKey = spaceHostRequestInputKey({
    ownerDid: input.ownerDid,
    spaceId: input.spaceId,
    nodeOrigin: input.nodeOrigin,
    nodeDid,
  });

  const existing = await readPendingSpaceHost(input.profileName, requestInputKey, now());
  const reusable =
    existing !== null &&
    existing.openkeyOrigin === openkeyOrigin &&
    existing.apiOrigin === apiOrigin &&
    existing.linkApiOrigin === linkApiOrigin
      ? existing
      : null;
  const live = reusable !== null &&
    (Date.parse(reusable.requestExpiresAt) + CLOCK_SKEW_GRACE_MS > now() ||
      (reusable.resultExpiresAt !== undefined && Date.parse(reusable.resultExpiresAt) > now()) ||
      // An approval already sent to the server may have been taken, so the run says so before a new request is made.
      reusable.submittedAt !== undefined);

  const clearPending = () => updatePending(input.profileName, now(), (entries) => { delete entries[requestInputKey]; });
  const savePending = (saved: PendingSpaceHostRequest) =>
    updatePending(input.profileName, now(), (entries) => { entries[requestInputKey] = saved; });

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
  const declinedError = async () => {
    await clearPending();
    return new CLIError(
      "APPROVAL_REQUEST_DECLINED",
      "The owner declined hosting this space in OpenKey. Nothing was sent to the storage server.",
      ExitCode.PERMISSION_DENIED,
      { hint: "If the owner changes their mind, run the same command again to create a new approval link." },
    );
  };

  let resumed = live ? reusable : null;
  if (reusable && !live && reusable.resultRef === undefined) {
    // The request ended, but the owner may have answered just before that: ask OpenKey once before making a new one.
    try {
      const found = await discoverApprovalResult(requesterStateOf(reusable), { fetch: observingFetch });
      if (found.status === "ready") {
        resumed = { ...reusable, resultRef: found.resultRef, resultExpiresAt: found.expiresAt };
        await savePending(resumed);
      }
    } catch (error) {
      if (declined) throw await declinedError();
      if (!isApprovalClientError(error)) throw error;
      // No answer from OpenKey says nothing about the request, so it is kept for the next run.
      if (error.code === "network" || error.code === "unavailable") {
        throw new CLIError("NETWORK_ERROR", error.message, ExitCode.NETWORK_ERROR);
      }
    }
  }

  let entry: PendingSpaceHostRequest;
  let isNew = false;
  if (resumed) {
    entry = resumed;
  } else {
    isNew = true;
    const signingKey = generateEphemeralEd25519Jwk();
    const signer = signerFromJwk(signingKey);
    const relay = generateRelayKey();
    const request: OpenKeyApprovalRequestV1 = {
      ...buildSpaceHostApprovalSpec({
        requesterDid: signer.did,
        requesterPublicJwk: { kty: signingKey.kty, crv: signingKey.crv, x: signingKey.x },
        payload: { spaceId: input.spaceId, nodeOrigin: input.nodeOrigin, nodeDid },
      }),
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
      nodeDid,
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
    await savePending(entry);
  }

  showApprovalLink(input, entry, isNew);

  if (isNew && input.approvalWait) {
    throw approvalPendingError(
      { step: input.approvalWait.step, of: input.approvalWait.of, approvalUrl: entry.approvalUrl, expiresAt: entry.requestExpiresAt },
      true,
    );
  }

  const requesterState = requesterStateOf(entry);
  const [{ NodeWasmBindings }, { endToEndNodeHost }, { isVaultResourceUri }] = await Promise.all([
    import("@tinycloud/node-sdk"),
    import("@tinycloud/sdk-core"),
    import("@tinycloud/sdk-services"),
  ]);
  // The same destination as hosting with a local key (`NodeUserAuthorization.hostSpace`): the secrets space goes only
  // to the end-to-end origin, with no fallback. A server that is not a TinyCloud production node has one origin.
  const destination = isVaultResourceUri(input.spaceId) ? endToEndNodeHost(input.nodeOrigin) : input.nodeOrigin;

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
        await savePending(entry);
      },
    });
  } catch (error) {
    if (declined) throw await declinedError();
    if (isApprovalClientError(error)) {
      if (error.code === "network" || error.code === "unavailable") {
        throw new CLIError("NETWORK_ERROR", error.message, ExitCode.NETWORK_ERROR);
      }
      // OpenKey will not give this answer to this request, so keeping it would only repeat the same error.
      await clearPending();
      if (entry.submittedAt !== undefined) throw unconfirmedError(destination);
      if (error.code === "request_expired" || error.code === "result_expired" || error.code === "acknowledged" || error.code === "not_found") {
        throw new CLIError(
          "APPROVAL_EXPIRED",
          "This OpenKey approval link expired before it was used. Run the same command again to create a new link.",
          ExitCode.AUTH_REQUIRED,
        );
      }
      throw new CLIError(
        "APPROVAL_INVALID",
        `${error.message} Nothing was sent to the storage server. Run the same command again to create a new approval link.`,
        ExitCode.AUTH_REQUIRED,
      );
    }
    throw error;
  }

  if (collected.status === "deadline") {
    throw approvalPendingError(
      { step: input.approvalWait?.step ?? 1, of: input.approvalWait?.of ?? 1, approvalUrl: entry.approvalUrl, expiresAt: entry.requestExpiresAt },
      false,
    );
  }

  let delegation: { readonly siwe: string; readonly signature: string };
  try {
    const opened = await openRelayResult(collected.relay, entry.requestId, entry.relayPrivateKey);
    const { siwe, signature } = checkSpaceHostResultBinding(opened, {
      requestId: entry.requestId,
      bodyCid: entry.bodyCid,
      request: entry.request,
      ownerDid: input.ownerDid,
    });
    delegation = { siwe, signature };
    await checkHostDelegation(delegation, {
      spaceId: input.spaceId,
      ownerAddress: input.ownerAddress,
      chainId: input.chainId,
      nodeDid,
      now: now(),
    });
  } catch (error) {
    // The saved answer never changes, so a re-run needs a new link.
    await clearPending();
    if (error instanceof CLIError) throw error;
    throw invalidResult(error instanceof Error ? error.message : "OpenKey returned an invalid answer.");
  }

  const headers = new NodeWasmBindings().siweToDelegationHeaders(delegation) as Record<string, string>;
  // Saved before sending: if the reply is lost, the next run must know that the server may already have the approval.
  const sentBefore = entry.submittedAt !== undefined;
  if (!sentBefore) {
    entry = { ...entry, submittedAt: new Date(now()).toISOString() };
    await savePending(entry);
  }
  const submitted = await submitToServer(destination, headers, baseFetch, clearPending);
  const names = (spaces: readonly string[]) => spaces.some((space) => normalizeSpaceId(space) === normalizeSpaceId(input.spaceId));
  if (sentBefore && submitted.empty) {
    // What a server answers for a delegation it already holds. It says nothing about hosting.
    await clearPending();
    throw unconfirmedError(destination);
  }
  if (!names(submitted.activated)) {
    // The server has answered, so the same approval would get the same answer: a re-run asks for a new one.
    await clearPending();
    throw serverError(
      "SPACE_HOST_FAILED",
      names(submitted.skipped)
        ? `The storage server at ${destination} accepted the delegation but did not host the space.`
        : `The storage server at ${destination} accepted the delegation but did not confirm that it hosts the space. ` +
          "Run the same command again to ask for a new approval and a clear answer.",
    );
  }

  await clearPending();
  await ackApprovalResult(requesterState, collected.resultRef, entry.ackId, { fetch: baseFetch }).catch(() => {});
  return { spaceId: input.spaceId, server: input.nodeOrigin, hosted: true };
}
