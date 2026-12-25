import {
  resolveOpenKeyRegistryEndpoints
} from "./chunk-PUB4L776.js";
import {
  tryOpenBrowser
} from "./chunk-N5HHSLV2.js";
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
  signerFromJwk
} from "./chunk-N3VA72MA.js";
import "./chunk-DPEB6NTC.js";
import {
  APPROVAL_POLL_INTERVAL_MS,
  approvalPendingError
} from "./chunk-6JNWHHMF.js";
import "./chunk-CW7E22B3.js";
import "./chunk-ZCNPPHH7.js";
import "./chunk-TG5UCNGZ.js";
import {
  readJson,
  writeJsonDurable
} from "./chunk-RV3VTREU.js";
import {
  CLIError
} from "./chunk-NYQY24DF.js";
import {
  ExitCode,
  shouldOutputJson
} from "./chunk-3RSXBCGK.js";
import "./chunk-W7NC74ZX.js";

// src/auth/space-host-approval.ts
import { createHash, generateKeyPairSync, randomUUID } from "crypto";
import { join } from "path";
import { profilePath } from "@tinycloud/operations/state";
var PENDING_FILE = "space-host-pending.json";
var SPACE_HOST_ABILITY = "tinycloud.space/host";
var CLOCK_SKEW_GRACE_MS = 6e4;
var ENDED_REQUEST_KEPT_MS = CLOCK_SKEW_GRACE_MS * 11;
var NODE_REQUEST_TIMEOUT_MS = 15e3;
var OPENKEY_SIWE_DOMAIN = "cli.tinycloud.xyz";
var MAX_HOST_DELEGATION_MS = 366 * 24 * 60 * 60 * 1e3;
function pendingFilePath(profileName) {
  return join(profilePath(profileName), PENDING_FILE);
}
function generateEphemeralEd25519Jwk() {
  const { privateKey } = generateKeyPairSync("ed25519");
  const jwk = privateKey.export({ format: "jwk" });
  if (jwk.kty !== "OKP" || jwk.crv !== "Ed25519" || typeof jwk.x !== "string" || typeof jwk.d !== "string") {
    throw new CLIError("INTERNAL_ERROR", "Failed to generate an approval requester key.");
  }
  return { kty: "OKP", crv: "Ed25519", x: jwk.x, d: jwk.d };
}
function entryLiveUntil(entry) {
  const requestEnd = Date.parse(entry.requestExpiresAt);
  const resultEnd = entry.resultExpiresAt ? Date.parse(entry.resultExpiresAt) : Number.NaN;
  return Math.max(Number.isFinite(requestEnd) ? requestEnd : 0, Number.isFinite(resultEnd) ? resultEnd : 0);
}
async function readPendingFile(profileName, now) {
  const raw = await readJson(pendingFilePath(profileName));
  if (!raw || typeof raw !== "object" || raw.version !== 1 || !raw.entries || typeof raw.entries !== "object") return {};
  const entries = {};
  for (const [key, entry] of Object.entries(raw.entries)) {
    if (!entry || entry.version !== 1 || typeof entry.requestId !== "string" || typeof entry.bodyCid !== "string") continue;
    if (entry.request?.context?.kind !== "space-host") continue;
    if (entryLiveUntil(entry) + ENDED_REQUEST_KEPT_MS <= now) continue;
    entries[key] = entry;
  }
  return entries;
}
async function updatePending(profileName, now, change) {
  const entries = await readPendingFile(profileName, now);
  change(entries);
  await writeJsonDurable(pendingFilePath(profileName), { version: 1, entries });
}
async function readPendingSpaceHost(profileName, requestInputKey, now = Date.now()) {
  return (await readPendingFile(profileName, now))[requestInputKey] ?? null;
}
function spaceHostRequestInputKey(input) {
  return createHash("sha256").update(JSON.stringify({
    kind: "space-host",
    ownerDid: input.ownerDid.toLowerCase(),
    spaceId: input.spaceId,
    nodeOrigin: input.nodeOrigin,
    nodeDid: input.nodeDid
  })).digest("hex");
}
function normalizeSpaceId(spaceId) {
  return spaceId.replace(/^(tinycloud:pkh:eip155:\d+:)(0x[0-9a-fA-F]{40})(:)/, (_, head, address, tail) => `${head}${address.toLowerCase()}${tail}`);
}
function serverError(code, message, exitCode = ExitCode.ERROR) {
  return new CLIError(code, message, exitCode);
}
async function fetchServerSpaceKey(nodeOrigin, spaceId, fetchFn) {
  let response;
  try {
    response = await fetchFn(`${nodeOrigin}/peer/generate/${encodeURIComponent(spaceId)}`, {
      redirect: "error",
      signal: AbortSignal.timeout(NODE_REQUEST_TIMEOUT_MS)
    });
  } catch {
    throw serverError(
      "SERVER_UNAVAILABLE",
      `Couldn't reach the storage server at ${nodeOrigin}, so nothing was asked of OpenKey. Check the --server address and try again.`,
      ExitCode.NETWORK_ERROR
    );
  }
  if (!response.ok) {
    throw serverError(
      "SERVER_UNAVAILABLE",
      `The storage server at ${nodeOrigin} didn't give its key for this space (HTTP ${response.status}), so nothing was asked of OpenKey. Check the --server address and try again.`,
      ExitCode.NETWORK_ERROR
    );
  }
  const did = (await response.text().catch(() => "")).trim();
  const key = linkIssuerPublicKey(did);
  if (!key || ed25519KeyProblem(key) !== null) {
    throw serverError(
      "SERVER_IDENTITY_INVALID",
      `This doesn't look like a TinyCloud storage server: ${nodeOrigin} answered with an unexpected key. Check the --server address.`
    );
  }
  return did;
}
function showApprovalLink(input, entry, isNew) {
  input.onApprovalLink?.({ approvalUrl: entry.approvalUrl, requestId: entry.requestId, expiresAt: entry.requestExpiresAt });
  if (input.onApprovalLink) return;
  if (entry.resultRef !== void 0) return;
  if (shouldOutputJson() && input.approvalWait) return;
  const name = entry.spaceId.slice(entry.spaceId.lastIndexOf(":") + 1);
  process.stderr.write(
    isNew ? `
Approve hosting space "${name}" on ${entry.nodeOrigin} in OpenKey:
  ${entry.approvalUrl}
Waiting for your approval...
` : `
Waiting for your OpenKey approval:
  ${entry.approvalUrl}
`
  );
  if (isNew && !input.noBrowser && !shouldOutputJson() && process.stdin.isTTY && process.stderr.isTTY && process.env.TC_AUTH_NO_POPUP !== "1" && process.env.TC_NO_POPUP !== "1") {
    void tryOpenBrowser(entry.approvalUrl);
  }
}
function invalidResult(message) {
  return new CLIError(
    "APPROVAL_INVALID",
    `${message} Nothing was sent to the storage server. Run the same command again to create a new approval link.`,
    ExitCode.AUTH_REQUIRED
  );
}
async function checkHostDelegation(delegation, expected) {
  const { siwe, signature } = delegation;
  const [{ SiweMessage, extractRecapAttenuations, recapCaveatsEqual, verifyEip191MessageSignature }, { NodeWasmBindings }] = await Promise.all([
    import("@tinycloud/sdk-core"),
    import("@tinycloud/node-sdk")
  ]);
  let message;
  try {
    message = new SiweMessage(siwe);
  } catch {
    throw invalidResult("OpenKey returned a host delegation that could not be read.");
  }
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
  const notBefore = message.notBefore === void 0 ? void 0 : Date.parse(message.notBefore);
  const expiresAt = Date.parse(message.expirationTime ?? "");
  if (!Number.isFinite(expiresAt) || !(expiresAt > expected.now)) {
    throw invalidResult("OpenKey returned a host delegation that has no end date or has already ended.");
  }
  if (!Number.isFinite(issuedAt) || issuedAt > expected.now + CLOCK_SKEW_GRACE_MS || notBefore !== void 0 && !(Number.isFinite(notBefore) && notBefore <= expected.now + CLOCK_SKEW_GRACE_MS)) {
    throw invalidResult("OpenKey returned a host delegation that does not start now.");
  }
  if (expiresAt > issuedAt + MAX_HOST_DELEGATION_MS || expiresAt > expected.now + MAX_HOST_DELEGATION_MS) {
    throw invalidResult("OpenKey returned a host delegation that lasts longer than one year.");
  }
  let entries;
  try {
    entries = new NodeWasmBindings().parseRecapFromSiwe(siwe);
  } catch {
    throw invalidResult("OpenKey returned a host delegation whose permissions could not be read.");
  }
  const expectedSpace = normalizeSpaceId(expected.spaceId);
  let unconstrained = false;
  try {
    unconstrained = Object.values(extractRecapAttenuations(siwe)).every((abilities) => Object.values(abilities).every((caveats) => recapCaveatsEqual(caveats, void 0)));
  } catch {
    unconstrained = false;
  }
  const onlyHost = Array.isArray(entries) && entries.length === 1 && entries.every((entry) => {
    if (!entry || typeof entry !== "object") return false;
    const { service, space, path, actions } = entry;
    return unconstrained && (service === "space" || service === "tinycloud.space") && typeof space === "string" && normalizeSpaceId(space) === expectedSpace && (path === "" || path === void 0 || path === null) && Array.isArray(actions) && actions.length === 1 && actions[0] === SPACE_HOST_ABILITY;
  });
  if (!onlyHost) {
    throw invalidResult("OpenKey returned a delegation that is not exactly the requested host permission.");
  }
  if (!await verifyEip191MessageSignature(siwe, signature, expected.ownerAddress)) {
    throw invalidResult("OpenKey returned a host delegation whose signature does not match the account.");
  }
}
function unconfirmedError(nodeOrigin) {
  return new CLIError(
    "SPACE_HOST_UNCONFIRMED",
    `Could not confirm whether the storage server at ${nodeOrigin} hosts the space. Run the same command again: it makes a new approval link, and once the owner approves it, the server gives a definite answer.`,
    ExitCode.ERROR
  );
}
async function submitToServer(nodeOrigin, headers, fetchFn, onRefused) {
  const noAnswer = () => serverError(
    "SERVER_UNAVAILABLE",
    `The owner approved, but the storage server at ${nodeOrigin} did not answer. Run the same command again to retry.`,
    ExitCode.NETWORK_ERROR
  );
  let response;
  try {
    response = await fetchFn(`${nodeOrigin}/delegate`, {
      method: "POST",
      headers,
      redirect: "error",
      signal: AbortSignal.timeout(NODE_REQUEST_TIMEOUT_MS)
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
      `The storage server at ${nodeOrigin} did not accept the host delegation (HTTP ${response.status}${detail ? `: ${detail}` : ""}). ` + (refused ? "Run the same command again to ask for a new approval." : "Run the same command again to retry.")
    );
  }
  const body = await response.json().catch(() => {
    throw noAnswer();
  });
  const list = (value) => Array.isArray(value) ? value.filter((item) => typeof item === "string") : [];
  const isEmpty = (value) => Array.isArray(value) && value.length === 0;
  return { activated: list(body?.activated), skipped: list(body?.skipped), empty: isEmpty(body?.activated) && isEmpty(body?.skipped) };
}
function requesterStateOf(entry) {
  return {
    requestId: entry.requestId,
    bodyCid: entry.bodyCid,
    record: entry.record,
    apiOrigin: entry.apiOrigin,
    signingKey: entry.signingKey
  };
}
async function hostSpaceWithOpenKey(input) {
  const now = input.now ?? Date.now;
  const baseFetch = input.fetch ?? globalThis.fetch;
  const { openkeyOrigin, apiOrigin, linkApiOrigin } = resolveOpenKeyRegistryEndpoints(input);
  const nodeDid = await fetchServerSpaceKey(input.nodeOrigin, input.spaceId, baseFetch);
  const requestInputKey = spaceHostRequestInputKey({
    ownerDid: input.ownerDid,
    spaceId: input.spaceId,
    nodeOrigin: input.nodeOrigin,
    nodeDid
  });
  const existing = await readPendingSpaceHost(input.profileName, requestInputKey, now());
  const reusable = existing !== null && existing.openkeyOrigin === openkeyOrigin && existing.apiOrigin === apiOrigin && existing.linkApiOrigin === linkApiOrigin ? existing : null;
  const live = reusable !== null && (Date.parse(reusable.requestExpiresAt) + CLOCK_SKEW_GRACE_MS > now() || reusable.resultExpiresAt !== void 0 && Date.parse(reusable.resultExpiresAt) > now() || // An approval already sent to the server may have been taken, so the run says so before a new request is made.
  reusable.submittedAt !== void 0);
  const clearPending = () => updatePending(input.profileName, now(), (entries) => {
    delete entries[requestInputKey];
  });
  const savePending = (saved) => updatePending(input.profileName, now(), (entries) => {
    entries[requestInputKey] = saved;
  });
  let declined = false;
  const observingFetch = (async (resource, init) => {
    const response = await baseFetch(resource, init);
    if (response.status === 410) {
      const body = await response.clone().json().catch(() => null);
      if (body?.code === "expired_request" && body.status === "denied") declined = true;
    }
    return response;
  });
  const declinedError = async () => {
    await clearPending();
    return new CLIError(
      "APPROVAL_REQUEST_DECLINED",
      "The owner declined hosting this space in OpenKey. Nothing was sent to the storage server.",
      ExitCode.PERMISSION_DENIED,
      { hint: "If the owner changes their mind, run the same command again to create a new approval link." }
    );
  };
  let resumed = live ? reusable : null;
  if (reusable && !live && reusable.resultRef === void 0) {
    try {
      const found = await discoverApprovalResult(requesterStateOf(reusable), { fetch: observingFetch });
      if (found.status === "ready") {
        resumed = { ...reusable, resultRef: found.resultRef, resultExpiresAt: found.expiresAt };
        await savePending(resumed);
      }
    } catch (error) {
      if (declined) throw await declinedError();
      if (!isApprovalClientError(error)) throw error;
      if (error.code === "network" || error.code === "unavailable") {
        throw new CLIError("NETWORK_ERROR", error.message, ExitCode.NETWORK_ERROR);
      }
    }
  }
  let entry;
  let isNew = false;
  if (resumed) {
    entry = resumed;
  } else {
    isNew = true;
    const signingKey = generateEphemeralEd25519Jwk();
    const signer = signerFromJwk(signingKey);
    const relay = generateRelayKey();
    const request = {
      ...buildSpaceHostApprovalSpec({
        requesterDid: signer.did,
        requesterPublicJwk: { kty: signingKey.kty, crv: signingKey.crv, x: signingKey.x },
        payload: { spaceId: input.spaceId, nodeOrigin: input.nodeOrigin, nodeDid }
      }),
      resultEncryptionPublicJwk: relay.publicJwk
    };
    const created = await createApprovalRequest({
      request,
      issuerKey: signer,
      apiOrigin: linkApiOrigin,
      openkeyOrigin,
      now: now(),
      fetch: baseFetch
    }).catch((error) => {
      throw new CLIError(
        "NETWORK_ERROR",
        `Couldn't create the OpenKey approval link: ${error instanceof Error ? error.message : String(error)}`,
        ExitCode.NETWORK_ERROR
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
      ackId: randomUUID()
    };
    await savePending(entry);
  }
  showApprovalLink(input, entry, isNew);
  if (isNew && input.approvalWait) {
    throw approvalPendingError(
      { step: input.approvalWait.step, of: input.approvalWait.of, approvalUrl: entry.approvalUrl, expiresAt: entry.requestExpiresAt },
      true
    );
  }
  const requesterState = requesterStateOf(entry);
  const [{ NodeWasmBindings }, { endToEndNodeHost }, { isVaultResourceUri }] = await Promise.all([
    import("@tinycloud/node-sdk"),
    import("@tinycloud/sdk-core"),
    import("@tinycloud/sdk-services")
  ]);
  const destination = isVaultResourceUri(input.spaceId) ? endToEndNodeHost(input.nodeOrigin) : input.nodeOrigin;
  let collected;
  try {
    collected = await collectApprovalResult(requesterState, {
      fetch: observingFetch,
      ...input.approvalWait ? { deadline: input.approvalWait.deadlineMs } : {},
      now,
      ...input.sleep ? { sleep: input.sleep } : {},
      intervalMs: input.pollIntervalMs ?? APPROVAL_POLL_INTERVAL_MS,
      ...entry.resultRef && entry.resultExpiresAt ? { known: { resultRef: entry.resultRef, expiresAt: entry.resultExpiresAt } } : {},
      onDiscovered: async (found) => {
        entry = { ...entry, resultRef: found.resultRef, resultExpiresAt: found.expiresAt };
        await savePending(entry);
      }
    });
  } catch (error) {
    if (declined) throw await declinedError();
    if (isApprovalClientError(error)) {
      if (error.code === "network" || error.code === "unavailable") {
        throw new CLIError("NETWORK_ERROR", error.message, ExitCode.NETWORK_ERROR);
      }
      await clearPending();
      if (entry.submittedAt !== void 0) throw unconfirmedError(destination);
      if (error.code === "request_expired" || error.code === "result_expired" || error.code === "acknowledged" || error.code === "not_found") {
        throw new CLIError(
          "APPROVAL_EXPIRED",
          "This OpenKey approval link expired before it was used. Run the same command again to create a new link.",
          ExitCode.AUTH_REQUIRED
        );
      }
      throw new CLIError(
        "APPROVAL_INVALID",
        `${error.message} Nothing was sent to the storage server. Run the same command again to create a new approval link.`,
        ExitCode.AUTH_REQUIRED
      );
    }
    throw error;
  }
  if (collected.status === "deadline") {
    throw approvalPendingError(
      { step: input.approvalWait?.step ?? 1, of: input.approvalWait?.of ?? 1, approvalUrl: entry.approvalUrl, expiresAt: entry.requestExpiresAt },
      false
    );
  }
  let delegation;
  try {
    const opened = await openRelayResult(collected.relay, entry.requestId, entry.relayPrivateKey);
    const { siwe, signature } = checkSpaceHostResultBinding(opened, {
      requestId: entry.requestId,
      bodyCid: entry.bodyCid,
      request: entry.request,
      ownerDid: input.ownerDid
    });
    delegation = { siwe, signature };
    await checkHostDelegation(delegation, {
      spaceId: input.spaceId,
      ownerAddress: input.ownerAddress,
      chainId: input.chainId,
      nodeDid,
      now: now()
    });
  } catch (error) {
    await clearPending();
    if (error instanceof CLIError) throw error;
    throw invalidResult(error instanceof Error ? error.message : "OpenKey returned an invalid answer.");
  }
  const headers = new NodeWasmBindings().siweToDelegationHeaders(delegation);
  const sentBefore = entry.submittedAt !== void 0;
  if (!sentBefore) {
    entry = { ...entry, submittedAt: new Date(now()).toISOString() };
    await savePending(entry);
  }
  const submitted = await submitToServer(destination, headers, baseFetch, clearPending);
  const names = (spaces) => spaces.some((space) => normalizeSpaceId(space) === normalizeSpaceId(input.spaceId));
  if (sentBefore && submitted.empty) {
    await clearPending();
    throw unconfirmedError(destination);
  }
  if (!names(submitted.activated)) {
    await clearPending();
    throw serverError(
      "SPACE_HOST_FAILED",
      names(submitted.skipped) ? `The storage server at ${destination} accepted the delegation but did not host the space.` : `The storage server at ${destination} accepted the delegation but did not confirm that it hosts the space. Run the same command again to ask for a new approval and a clear answer.`
    );
  }
  await clearPending();
  await ackApprovalResult(requesterState, collected.resultRef, entry.ackId, { fetch: baseFetch }).catch(() => {
  });
  return { spaceId: input.spaceId, server: input.nodeOrigin, hosted: true };
}
export {
  fetchServerSpaceKey,
  hostSpaceWithOpenKey,
  readPendingSpaceHost,
  spaceHostRequestInputKey
};
//# sourceMappingURL=space-host-approval-DTFYF4JB.js.map