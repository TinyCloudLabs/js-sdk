import {
  tryOpenBrowser
} from "./chunk-N5HHSLV2.js";
import {
  DEFAULT_LINKS_API_ORIGIN,
  ackApprovalResult,
  buildRegistryPublishApprovalSpec,
  checkRegistryPublishResultBinding,
  collectApprovalResult,
  createApprovalRequest,
  generateRelayKey,
  isApprovalClientError,
  openRelayResult,
  signerFromJwk
} from "./chunk-N3VA72MA.js";
import {
  APPROVAL_POLL_INTERVAL_MS,
  approvalPendingError
} from "./chunk-6JNWHHMF.js";
import {
  readJson,
  writeJsonDurable
} from "./chunk-RV3VTREU.js";
import {
  CLIError
} from "./chunk-NYQY24DF.js";
import {
  DEFAULT_OPENKEY_DEVICE_API_HOST,
  DEFAULT_OPENKEY_HOST,
  ExitCode,
  shouldOutputJson
} from "./chunk-3RSXBCGK.js";

// src/auth/registry-publish-approval.ts
import { generateKeyPairSync, randomUUID } from "crypto";
import { rm } from "fs/promises";
import { join } from "path";
import { profilePath } from "@tinycloud/operations/state";
var PENDING_FILE = "registry-publish-pending.json";
var DEFAULT_REGISTRY_APPROVAL_TTL_SECONDS = 600;
var CLOCK_SKEW_GRACE_MS = 6e4;
function configuredOrigin(value, label) {
  let url;
  try {
    url = new URL(value);
  } catch {
    throw new CLIError("INVALID_INPUT", `${label} must be a valid URL.`, ExitCode.USAGE_ERROR);
  }
  const isLoopback = url.protocol === "http:" && ["127.0.0.1", "localhost", "[::1]"].includes(url.hostname);
  if (url.origin !== value.replace(/\/+$/, "") || url.protocol !== "https:" && !isLoopback) {
    throw new CLIError("INVALID_INPUT", `${label} must be an HTTPS origin (or loopback HTTP for local testing).`, ExitCode.USAGE_ERROR);
  }
  return url.origin;
}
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
async function readPendingRegistryPublish(profileName) {
  const raw = await readJson(pendingFilePath(profileName));
  if (!raw || typeof raw !== "object" || raw.version !== 1 || typeof raw.requestId !== "string" || typeof raw.bodyCid !== "string") {
    return null;
  }
  return raw;
}
async function clearPendingRegistryPublish(profileName) {
  await rm(pendingFilePath(profileName), { force: true }).catch(() => {
  });
}
async function savePendingRegistryPublish(profileName, entry) {
  await writeJsonDurable(pendingFilePath(profileName), entry, 384);
}
async function pendingRegistryPublishTimestamp(profileName, requestInputKey, now = Date.now) {
  const pending = await readPendingRegistryPublish(profileName);
  if (!pending || pending.requestInputKey !== requestInputKey) return void 0;
  const expiresAtMs = Date.parse(pending.requestExpiresAt);
  const updatedAtMs = Date.parse(pending.payload.updated_at);
  if (!Number.isFinite(expiresAtMs) || !Number.isFinite(updatedAtMs) || expiresAtMs <= now()) {
    return void 0;
  }
  return new Date(updatedAtMs);
}
function resolveOpenKeyRegistryEndpoints(options) {
  const openkeyOrigin = configuredOrigin(options.openkeyHost ?? process.env.TC_OPENKEY_HOST ?? DEFAULT_OPENKEY_HOST, "OpenKey");
  const apiOrigin = configuredOrigin(
    options.openkeyApiHost ?? process.env.TC_OPENKEY_API_HOST ?? (openkeyOrigin === DEFAULT_OPENKEY_HOST ? DEFAULT_OPENKEY_DEVICE_API_HOST : openkeyOrigin),
    "OpenKey API"
  );
  const linkApiOrigin = configuredOrigin(
    options.linkApiOrigin ?? process.env.TC_LINKS_API_ORIGIN ?? DEFAULT_LINKS_API_ORIGIN,
    "Links API"
  );
  return { openkeyOrigin, apiOrigin, linkApiOrigin };
}
function showApprovalLink(options, entry, isNew) {
  options.onApprovalLink?.({
    approvalUrl: entry.approvalUrl,
    requestId: entry.requestId,
    expiresAt: entry.requestExpiresAt
  });
  if (options.onApprovalLink) return;
  if (!shouldOutputJson()) {
    process.stderr.write(
      isNew ? `
Sign these storage settings in OpenKey:
  ${entry.approvalUrl}
Waiting for your approval...
` : `
Waiting for your OpenKey approval:
  ${entry.approvalUrl}
`
    );
    if (isNew && !options.noBrowser && process.stdin.isTTY && process.stderr.isTTY) {
      void tryOpenBrowser(entry.approvalUrl);
    }
  }
}
async function signRegistryPublishWithOpenKey(payload, canonicalPayload, options) {
  const now = options.now ?? Date.now;
  const { openkeyOrigin, apiOrigin, linkApiOrigin } = resolveOpenKeyRegistryEndpoints(options);
  const { canonicalLocationPayloadV2 } = await import("@tinycloud/sdk-core");
  const existing = await readPendingRegistryPublish(options.profileName);
  const existingMatches = existing !== null && existing.requestInputKey === options.requestInputKey && existing.openkeyOrigin === openkeyOrigin && existing.apiOrigin === apiOrigin && existing.linkApiOrigin === linkApiOrigin && Date.parse(existing.requestExpiresAt) + CLOCK_SKEW_GRACE_MS > now() && canonicalLocationPayloadV2(existing.payload) === canonicalPayload;
  let entry;
  let isNew = false;
  if (existingMatches && existing) {
    entry = existing;
  } else {
    isNew = true;
    const signingKey = generateEphemeralEd25519Jwk();
    const signer = signerFromJwk(signingKey);
    const relay = generateRelayKey();
    const spec = buildRegistryPublishApprovalSpec({
      targetDid: signer.did,
      targetPublicJwk: { kty: signingKey.kty, crv: signingKey.crv, x: signingKey.x },
      nodeOrigin: options.nodeOrigin,
      payload,
      grantLifetimeSeconds: DEFAULT_REGISTRY_APPROVAL_TTL_SECONDS
    });
    const request = {
      ...spec,
      resultEncryptionPublicJwk: relay.publicJwk
    };
    const created = await createApprovalRequest({
      request,
      issuerKey: signer,
      apiOrigin: linkApiOrigin,
      openkeyOrigin,
      ttlSeconds: DEFAULT_REGISTRY_APPROVAL_TTL_SECONDS,
      ...options.fetch ? { fetch: options.fetch } : {}
    });
    entry = {
      version: 1,
      requestInputKey: options.requestInputKey,
      payload,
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
    await savePendingRegistryPublish(options.profileName, entry);
  }
  showApprovalLink(options, entry, isNew);
  if (isNew && options.approvalWait) {
    throw approvalPendingError(
      {
        step: options.approvalWait.step,
        of: options.approvalWait.of,
        approvalUrl: entry.approvalUrl,
        expiresAt: entry.requestExpiresAt
      },
      true
    );
  }
  const requesterState = {
    requestId: entry.requestId,
    bodyCid: entry.bodyCid,
    record: entry.record,
    apiOrigin: entry.apiOrigin,
    signingKey: entry.signingKey
  };
  let collected;
  try {
    collected = await collectApprovalResult(requesterState, {
      ...options.fetch ? { fetch: options.fetch } : {},
      ...options.approvalWait ? { deadline: options.approvalWait.deadlineMs } : {},
      now,
      ...options.sleep ? { sleep: options.sleep } : {},
      intervalMs: options.pollIntervalMs ?? APPROVAL_POLL_INTERVAL_MS,
      ...entry.resultRef && entry.resultExpiresAt ? { known: { resultRef: entry.resultRef, expiresAt: entry.resultExpiresAt } } : {},
      onDiscovered: async (found) => {
        entry = { ...entry, resultRef: found.resultRef, resultExpiresAt: found.expiresAt };
        await savePendingRegistryPublish(options.profileName, entry);
      }
    });
  } catch (error) {
    if (isApprovalClientError(error)) {
      if (error.code === "request_expired" || error.code === "result_expired" || error.code === "acknowledged" || error.code === "not_found") {
        await clearPendingRegistryPublish(options.profileName);
        throw new CLIError(
          "APPROVAL_EXPIRED",
          "This OpenKey signing request expired or was declined. Run the command again to create a new link.",
          ExitCode.AUTH_REQUIRED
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
      {
        step: options.approvalWait?.step ?? 1,
        of: options.approvalWait?.of ?? 1,
        approvalUrl: entry.approvalUrl,
        expiresAt: entry.requestExpiresAt
      },
      false
    );
  }
  let checked;
  try {
    const opened = await openRelayResult(collected.relay, entry.requestId, entry.relayPrivateKey);
    checked = checkRegistryPublishResultBinding(opened, {
      requestId: entry.requestId,
      bodyCid: entry.bodyCid,
      request: entry.request,
      subject: payload.subject
    });
  } catch (error) {
    throw new CLIError(
      "APPROVAL_INVALID",
      error instanceof Error ? error.message : "OpenKey returned an invalid registry signature.",
      ExitCode.AUTH_REQUIRED
    );
  }
  const resultRef = collected.resultRef;
  return {
    signature: checked.signature,
    clearPending: () => clearPendingRegistryPublish(options.profileName),
    acknowledge: async () => {
      await ackApprovalResult(requesterState, resultRef, entry.ackId, {
        ...options.fetch ? { fetch: options.fetch } : {}
      }).catch(() => {
      });
    }
  };
}

export {
  pendingRegistryPublishTimestamp,
  resolveOpenKeyRegistryEndpoints,
  signRegistryPublishWithOpenKey
};
//# sourceMappingURL=chunk-PUB4L776.js.map