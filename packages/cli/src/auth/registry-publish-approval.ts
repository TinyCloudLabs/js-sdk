import { generateKeyPairSync, randomUUID } from "node:crypto";
import { rm } from "node:fs/promises";
import { join } from "node:path";
import type { LocationRecordV2Payload } from "@tinycloud/sdk-core";
import { profilePath } from "@tinycloud/operations/state";
import {
  ackApprovalResult,
  buildRegistryPublishApprovalSpec,
  checkRegistryPublishResultBinding,
  collectApprovalResult,
  createApprovalRequest,
  DEFAULT_LINKS_API_ORIGIN,
  generateRelayKey,
  isApprovalClientError,
  openRelayResult,
  signerFromJwk,
  type ApprovalRequesterState,
  type Ed25519PrivateJwk,
  type LinkRecord,
  type OpenKeyApprovalRequestV1,
  type RegistryPublishApprovalPayload,
} from "@tinycloud/share-envelope/links";
import { DEFAULT_OPENKEY_DEVICE_API_HOST, DEFAULT_OPENKEY_HOST, ExitCode } from "../config/constants.js";
import { readJson, writeJsonDurable } from "../config/storage.js";
import { tryOpenBrowser } from "../lib/browser.js";
import { CLIError } from "../output/errors.js";
import { shouldOutputJson } from "../output/formatter.js";
import { APPROVAL_POLL_INTERVAL_MS, approvalPendingError, type ApprovalWait } from "./approval-wait.js";

const PENDING_FILE = "registry-publish-pending.json";
const DEFAULT_REGISTRY_APPROVAL_TTL_SECONDS = 600;
const CLOCK_SKEW_GRACE_MS = 60_000;

export interface PendingRegistryPublishRequest {
  readonly version: 1;
  readonly requestInputKey: string;
  readonly payload: RegistryPublishApprovalPayload;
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

export interface OpenKeyRegistryPublishOptions {
  readonly profileName: string;
  readonly requestInputKey: string;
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

export interface SignedRegistryPublishOutcome {
  readonly signature: string;
  readonly acknowledge: () => Promise<void>;
  readonly clearPending: () => Promise<void>;
}

function configuredOrigin(value: string, label: string): string {
  let url: URL;
  try {
    url = new URL(value);
  } catch {
    throw new CLIError("INVALID_INPUT", `${label} must be a valid URL.`, ExitCode.USAGE_ERROR);
  }
  const isLoopback = url.protocol === "http:" && ["127.0.0.1", "localhost", "[::1]"].includes(url.hostname);
  if (url.origin !== value.replace(/\/+$/, "") || (url.protocol !== "https:" && !isLoopback)) {
    throw new CLIError("INVALID_INPUT", `${label} must be an HTTPS origin (or loopback HTTP for local testing).`, ExitCode.USAGE_ERROR);
  }
  return url.origin;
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

export async function readPendingRegistryPublish(profileName: string): Promise<PendingRegistryPublishRequest | null> {
  const raw = await readJson<PendingRegistryPublishRequest>(pendingFilePath(profileName));
  if (!raw || typeof raw !== "object" || raw.version !== 1 || typeof raw.requestId !== "string" || typeof raw.bodyCid !== "string") {
    return null;
  }
  return raw;
}

export async function clearPendingRegistryPublish(profileName: string): Promise<void> {
  await rm(pendingFilePath(profileName), { force: true }).catch(() => {});
}

async function savePendingRegistryPublish(profileName: string, entry: PendingRegistryPublishRequest): Promise<void> {
  await writeJsonDurable(pendingFilePath(profileName), entry, 0o600);
}

/**
 * If a non-expired pending registry-publish request matches the same command input, return its
 * original `updated_at` timestamp so `publishLocationRecordV2` computes the exact same payload
 * when the live registry record has not changed.
 */
export async function pendingRegistryPublishTimestamp(
  profileName: string,
  requestInputKey: string,
  now: () => number = Date.now,
): Promise<Date | undefined> {
  const pending = await readPendingRegistryPublish(profileName);
  if (!pending || pending.requestInputKey !== requestInputKey) return undefined;
  const expiresAtMs = Date.parse(pending.requestExpiresAt);
  const updatedAtMs = Date.parse(pending.payload.updated_at);
  if (!Number.isFinite(expiresAtMs) || !Number.isFinite(updatedAtMs) || expiresAtMs <= now()) {
    return undefined;
  }
  return new Date(updatedAtMs);
}

export function resolveOpenKeyRegistryEndpoints(options: Pick<OpenKeyRegistryPublishOptions, "openkeyHost" | "openkeyApiHost" | "linkApiOrigin">) {
  const openkeyOrigin = configuredOrigin(options.openkeyHost ?? process.env.TC_OPENKEY_HOST ?? DEFAULT_OPENKEY_HOST, "OpenKey");
  const apiOrigin = configuredOrigin(
    options.openkeyApiHost ?? process.env.TC_OPENKEY_API_HOST ??
      (openkeyOrigin === DEFAULT_OPENKEY_HOST ? DEFAULT_OPENKEY_DEVICE_API_HOST : openkeyOrigin),
    "OpenKey API",
  );
  const linkApiOrigin = configuredOrigin(
    options.linkApiOrigin ?? process.env.TC_LINKS_API_ORIGIN ?? DEFAULT_LINKS_API_ORIGIN,
    "Links API",
  );
  return { openkeyOrigin, apiOrigin, linkApiOrigin };
}

function showApprovalLink(
  options: OpenKeyRegistryPublishOptions,
  entry: PendingRegistryPublishRequest,
  isNew: boolean,
): void {
  options.onApprovalLink?.({
    approvalUrl: entry.approvalUrl,
    requestId: entry.requestId,
    expiresAt: entry.requestExpiresAt,
  });
  if (options.onApprovalLink) return;
  if (!shouldOutputJson()) {
    process.stderr.write(
      isNew
        ? `\nSign these storage settings in OpenKey:\n  ${entry.approvalUrl}\nWaiting for your approval...\n`
        : `\nWaiting for your OpenKey approval:\n  ${entry.approvalUrl}\n`,
    );
    if (isNew && !options.noBrowser && process.stdin.isTTY && process.stderr.isTTY) {
      void tryOpenBrowser(entry.approvalUrl);
    }
  }
}

/**
 * Request an owner signature over a prepared v2 location record via an OpenKey approval link
 * (`https://openkey.so/a/<id>#...`). Works identically on local terminals, SSH sessions, and
 * remote agent hosts; supports `--timeout` and pending-request resumption.
 */
export async function signRegistryPublishWithOpenKey(
  payload: Readonly<LocationRecordV2Payload>,
  canonicalPayload: string,
  options: OpenKeyRegistryPublishOptions,
): Promise<SignedRegistryPublishOutcome> {
  const now = options.now ?? Date.now;
  const { openkeyOrigin, apiOrigin, linkApiOrigin } = resolveOpenKeyRegistryEndpoints(options);
  const { canonicalLocationPayloadV2 } = await import("@tinycloud/sdk-core");

  const existing = await readPendingRegistryPublish(options.profileName);
  const existingMatches =
    existing !== null &&
    existing.requestInputKey === options.requestInputKey &&
    existing.openkeyOrigin === openkeyOrigin &&
    existing.apiOrigin === apiOrigin &&
    existing.linkApiOrigin === linkApiOrigin &&
    Date.parse(existing.requestExpiresAt) + CLOCK_SKEW_GRACE_MS > now() &&
    canonicalLocationPayloadV2(existing.payload) === canonicalPayload;

  let entry: PendingRegistryPublishRequest;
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
      payload: payload as RegistryPublishApprovalPayload,
      grantLifetimeSeconds: DEFAULT_REGISTRY_APPROVAL_TTL_SECONDS,
    });
    const request: OpenKeyApprovalRequestV1 = {
      ...spec,
      resultEncryptionPublicJwk: relay.publicJwk,
    };
    const created = await createApprovalRequest({
      request,
      issuerKey: signer,
      apiOrigin: linkApiOrigin,
      openkeyOrigin,
      ttlSeconds: DEFAULT_REGISTRY_APPROVAL_TTL_SECONDS,
      ...(options.fetch ? { fetch: options.fetch } : {}),
    });
    entry = {
      version: 1,
      requestInputKey: options.requestInputKey,
      payload: payload as RegistryPublishApprovalPayload,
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
    await savePendingRegistryPublish(options.profileName, entry);
  }

  showApprovalLink(options, entry, isNew);

  if (isNew && options.approvalWait) {
    throw approvalPendingError(
      {
        step: options.approvalWait.step,
        of: options.approvalWait.of,
        approvalUrl: entry.approvalUrl,
        expiresAt: entry.requestExpiresAt,
      },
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

  let collected: Awaited<ReturnType<typeof collectApprovalResult>>;
  try {
    collected = await collectApprovalResult(requesterState, {
      ...(options.fetch ? { fetch: options.fetch } : {}),
      ...(options.approvalWait ? { deadline: options.approvalWait.deadlineMs } : {}),
      now,
      ...(options.sleep ? { sleep: options.sleep } : {}),
      intervalMs: options.pollIntervalMs ?? APPROVAL_POLL_INTERVAL_MS,
      ...(entry.resultRef && entry.resultExpiresAt
        ? { known: { resultRef: entry.resultRef, expiresAt: entry.resultExpiresAt } }
        : {}),
      onDiscovered: async (found) => {
        entry = { ...entry, resultRef: found.resultRef, resultExpiresAt: found.expiresAt };
        await savePendingRegistryPublish(options.profileName, entry);
      },
    });
  } catch (error) {
    if (isApprovalClientError(error)) {
      if (error.code === "request_expired" || error.code === "result_expired" || error.code === "acknowledged" || error.code === "not_found") {
        await clearPendingRegistryPublish(options.profileName);
        throw new CLIError(
          "APPROVAL_EXPIRED",
          "This OpenKey signing request expired or was declined. Run the command again to create a new link.",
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
      {
        step: options.approvalWait?.step ?? 1,
        of: options.approvalWait?.of ?? 1,
        approvalUrl: entry.approvalUrl,
        expiresAt: entry.requestExpiresAt,
      },
      false,
    );
  }

  let checked: ReturnType<typeof checkRegistryPublishResultBinding>;
  try {
    const opened = await openRelayResult(collected.relay, entry.requestId, entry.relayPrivateKey);
    checked = checkRegistryPublishResultBinding(opened, {
      requestId: entry.requestId,
      bodyCid: entry.bodyCid,
      request: entry.request,
      subject: payload.subject,
    });
  } catch (error) {
    throw new CLIError(
      "APPROVAL_INVALID",
      error instanceof Error ? error.message : "OpenKey returned an invalid registry signature.",
      ExitCode.AUTH_REQUIRED,
    );
  }

  const resultRef = collected.resultRef;
  return {
    signature: checked.signature,
    clearPending: () => clearPendingRegistryPublish(options.profileName),
    acknowledge: async () => {
      await ackApprovalResult(requesterState, resultRef, entry.ackId, {
        ...(options.fetch ? { fetch: options.fetch } : {}),
      }).catch(() => {});
    },
  };
}
