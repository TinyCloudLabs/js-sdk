import {
  tryOpenBrowser
} from "./chunk-HZQOPFYJ.js";
import {
  APPROVAL_POLL_INTERVAL_MS,
  APPROVAL_TIMEOUT_OPTION_DESCRIPTION,
  approvalPendingError,
  parseApprovalTimeout
} from "./chunk-QM6N4F2M.js";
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
} from "./chunk-HSFUJ7DM.js";
import {
  ProfileManager,
  readJson,
  resolveProfilePosture,
  writeJsonDurable
} from "./chunk-OMWRCPOG.js";
import {
  CLIError,
  handleError
} from "./chunk-CGKZ3QXJ.js";
import {
  DEFAULT_OPENKEY_DEVICE_API_HOST,
  DEFAULT_OPENKEY_HOST,
  ExitCode,
  outputJson,
  shouldOutputJson
} from "./chunk-QMWSDNPC.js";

// src/commands/registry-publish.ts
import { createHash } from "crypto";
import { createInterface } from "readline/promises";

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

// src/commands/registry-publish.ts
var DISCLOSURE = "Anyone who knows your account ID can look up these server addresses and space names.";
var EFFECT = "After this, a space that isn't in your storage settings stops with an error instead of using another server.";
var CONFLICT = "These storage settings changed before they could be published. Run this command again without --yes to review the latest settings.";
async function nodeAt(value, option, fetchFn = globalThis.fetch) {
  const [{ exactHttpOrigin }, { boundedResponseBytes }] = await Promise.all([
    import("@tinycloud/sdk-core"),
    import("@tinycloud/sdk-core/registry-publication")
  ]);
  const url = exactHttpOrigin(value, "storage server URL");
  const unavailable = () => new CLIError("SERVER_IDENTITY_UNAVAILABLE", `Couldn't check this storage server, so nothing was published. Check the ${option} address and try again.`);
  const invalid = () => new CLIError("SERVER_IDENTITY_INVALID", `This doesn't look like a TinyCloud storage server, so nothing was published. Check the ${option} address.`);
  let response;
  try {
    response = await fetchFn(`${url}/info`, { redirect: "error", signal: AbortSignal.timeout(5e3) });
  } catch {
    throw unavailable();
  }
  if (!response.ok || response.redirected) throw unavailable();
  const bytes = await boundedResponseBytes(response, 64 * 1024);
  if (bytes === null) throw invalid();
  let info;
  try {
    info = JSON.parse(new TextDecoder("utf-8", { fatal: true }).decode(bytes));
  } catch {
    throw invalid();
  }
  if (!info || typeof info !== "object" || !("nodeId" in info) || typeof info.nodeId !== "string") throw invalid();
  return { did: info.nodeId, url };
}
function preview(payload, current, includeDisclosure) {
  const quote = (value) => JSON.stringify(value);
  const nodes = new Map(payload.nodes.map((node) => [node.did, node.url]));
  process.stderr.write(`Account: ${quote(payload.subject)}
Storage servers:
`);
  for (const node of payload.nodes) process.stderr.write(`  ${quote(node.url)}, server ID ${quote(node.did)}
`);
  process.stderr.write("Spaces:\n");
  let hasChanges = false;
  for (const entry of payload.spaces) {
    const previous = current?.spaces.find(({ space }) => space === entry.space);
    const changed = !previous || JSON.stringify([...previous.nodes].sort((a, b) => a.did.localeCompare(b.did))) !== JSON.stringify([...entry.nodes].sort((a, b) => a.did.localeCompare(b.did)));
    hasChanges ||= changed;
    process.stderr.write(`  ${quote(entry.space)}${changed ? " *" : ""}
`);
    for (const node of entry.nodes) process.stderr.write(`    ${quote(nodes.get(node.did))} (${node.mode === "read-write" ? "read and write" : "read only"})
`);
  }
  if (hasChanges) process.stderr.write("* new or changed\n");
  process.stderr.write(`Decryption service: ${payload.encryptionNode === null ? "none" : quote(nodes.get(payload.encryptionNode))}
${EFFECT}
`);
  if (includeDisclosure) process.stderr.write(`${DISCLOSURE}
`);
}
function registryRequestInputKey(input) {
  return createHash("sha256").update(JSON.stringify({
    subject: input.subject.toLowerCase(),
    spaces: [...input.spaces].sort(),
    serverUrl: input.serverUrl,
    readOnly: input.readOnly,
    decryptionServerUrl: input.decryptionServerUrl ?? null
  })).digest("hex");
}
async function publishSpacesToRegistry(input) {
  const timeoutMs = input.timeout === void 0 ? void 0 : parseApprovalTimeout(input.timeout);
  const fetchFn = input.fetch ?? globalThis.fetch;
  const context = await ProfileManager.resolveContext({ ...input.globalOpts, host: input.serverUrl }, { storedSession: "unused" });
  return ProfileManager.withLock(context.profile, async () => {
    const profile = await ProfileManager.getProfile(context.profile);
    const posture = resolveProfilePosture(profile);
    const isLocalOwner = posture === "local-owner-key" && profile.authMethod === "local" && Boolean(profile.privateKey) && !profile.authSignedOut;
    const isOpenKey = profile.authMethod === "openkey" && !profile.authSignedOut;
    if (!isLocalOwner && !isOpenKey) {
      throw new CLIError("AUTH_REQUIRED", "This profile can't sign storage settings for this account. Sign in with OpenKey (`tinycloud auth login`) or use a local owner-key profile.", ExitCode.AUTH_REQUIRED);
    }
    if (isLocalOwner && !input.yes && (!process.stdin.isTTY || !process.stderr.isTTY || Boolean(input.globalOpts.json))) {
      throw new CLIError("CONFIRMATION_REQUIRED", "Publishing lets anyone who knows your account ID look up these server addresses and space names. Run this in a terminal to review them, or add --yes to publish without asking.");
    }
    const [sdkCore, { publishLocationRecordV2 }, state] = await Promise.all([
      import("@tinycloud/sdk-core"),
      import("@tinycloud/sdk-core/registry-publication"),
      import("@tinycloud/operations/state")
    ]);
    const {
      DEFAULT_TINYCLOUD_LOCATION_REGISTRY_URL,
      canonicalLocationPayloadV2,
      parsePkhDid,
      pkhDid,
      principalDidEquals,
      registryOwnerKeyV2,
      verifyRegistryCacheEntry
    } = sdkCore;
    const { createProfileRegistryCacheStore, createProfileRegistrySequenceStore } = state;
    let address;
    let chainId = profile.chainId;
    let subject;
    let localSigner;
    if (isLocalOwner) {
      const { PrivateKeySigner } = await import("@tinycloud/node-sdk");
      const signer = new PrivateKeySigner(profile.privateKey);
      address = await signer.getAddress();
      subject = pkhDid(address, chainId);
      if (profile.ownerDid && !principalDidEquals(profile.ownerDid, subject) || profile.address && profile.address.toLowerCase() !== address.toLowerCase()) {
        throw new CLIError("AUTH_REQUIRED", "This profile can't sign storage settings for this account. Use a profile that holds the account's own key (signed in with --method local).", ExitCode.AUTH_REQUIRED);
      }
      localSigner = signer;
    } else {
      const parsedOwner = profile.ownerDid ? parsePkhDid(profile.ownerDid) : null;
      if (parsedOwner) {
        address = parsedOwner.address;
        chainId = parsedOwner.chainId;
        subject = pkhDid(address, chainId);
      } else if (profile.address) {
        subject = pkhDid(profile.address, chainId);
        address = parsePkhDid(subject).address;
      } else {
        throw new CLIError("AUTH_REQUIRED", "This OpenKey profile has no account address yet. Run `tinycloud auth login` first.", ExitCode.AUTH_REQUIRED);
      }
    }
    const storage = await nodeAt(input.serverUrl, "--server", fetchFn);
    const encryptionNode = input.decryptionServerUrl === void 0 ? void 0 : await nodeAt(input.decryptionServerUrl, "--decryption-server", fetchFn);
    const cache = createProfileRegistryCacheStore(context.profile);
    const sequences = createProfileRegistrySequenceStore(context.profile);
    const nowClock = input.now ?? Date.now;
    const requestInputKey = registryRequestInputKey({
      subject,
      spaces: input.spaces,
      serverUrl: storage.url,
      readOnly: input.readOnly === true,
      decryptionServerUrl: encryptionNode?.url
    });
    const resumedTimestamp = isOpenKey ? await pendingRegistryPublishTimestamp(context.profile, requestInputKey, nowClock) : void 0;
    let previewShown = false;
    let preparedPayload = null;
    const openKeyOutcome = { current: null };
    const approvalWait = timeoutMs === void 0 ? void 0 : {
      deadlineMs: nowClock() + timeoutMs,
      step: 1,
      of: 1,
      now: nowClock,
      ...input.sleep ? { sleep: input.sleep } : {}
    };
    const record = await publishLocationRecordV2({
      registryUrl: context.tinycloudRegistryUrl ?? DEFAULT_TINYCLOUD_LOCATION_REGISTRY_URL,
      subject,
      fetch: fetchFn,
      now: () => resumedTimestamp ?? new Date(nowClock()),
      signer: localSigner ? { type: "did:pkh", signMessage: (message) => localSigner.signMessage(message) } : {
        type: "did:pkh",
        signMessage: async (canonicalMessage) => {
          if (!preparedPayload || canonicalLocationPayloadV2(preparedPayload) !== canonicalMessage) {
            throw new CLIError("INTERNAL_ERROR", "Prepared registry payload did not match canonical signing payload.");
          }
          openKeyOutcome.current = await signRegistryPublishWithOpenKey(preparedPayload, canonicalMessage, {
            profileName: context.profile,
            requestInputKey,
            nodeOrigin: storage.url,
            openkeyHost: input.openkeyHost ?? profile.openkeyHost,
            openkeyApiHost: input.openkeyApiHost,
            linkApiOrigin: input.linkApiOrigin,
            approvalWait,
            fetch: fetchFn,
            now: nowClock,
            sleep: input.sleep,
            pollIntervalMs: input.pollIntervalMs,
            noBrowser: input.noBrowser,
            onApprovalLink: input.onApprovalLink
          });
          return openKeyOutcome.current.signature;
        }
      },
      memberships: input.spaces.map((name) => ({
        space: name.startsWith("tinycloud:") ? name : `tinycloud:pkh:eip155:${chainId}:${address.toLowerCase()}:${name}`,
        node: storage,
        mode: input.readOnly ? "read-only" : "read-write"
      })),
      ...encryptionNode === void 0 ? {} : { encryptionNode },
      cacheStore: cache,
      sequenceStore: sequences,
      onPrepared: async (payload, current) => {
        preparedPayload = payload;
        preview(payload, current, input.yes === true || isOpenKey);
        previewShown = true;
        if (isOpenKey || input.yes) return true;
        const terminal = createInterface({ input: process.stdin, output: process.stderr });
        try {
          const answer = await terminal.question(`${DISCLOSURE} Publish these storage settings for this account? [y/N] `);
          if (answer.trim().toLowerCase() !== "y") throw new CLIError("PUBLICATION_CANCELLED", "Nothing was published.");
          return true;
        } finally {
          terminal.close();
        }
      }
    });
    if (!previewShown) preview(record, record, true);
    if (openKeyOutcome.current) {
      await openKeyOutcome.current.clearPending();
      await openKeyOutcome.current.acknowledge();
    }
    const ownerKey = registryOwnerKeyV2(subject);
    try {
      await cache.update(ownerKey, async (previous, revision) => {
        if (previous) {
          const accepted = await verifyRegistryCacheEntry(subject, ownerKey, previous);
          if (accepted.sequence > record.sequence) return previous;
        }
        await sequences.set(ownerKey, record.sequence);
        return { ownerKey, responseBody: JSON.stringify({ record }), fetchedAt: Date.now(), sequence: record.sequence, revision };
      });
    } catch {
      throw new CLIError("REGISTRY_CACHE_WRITE_FAILED", "Storage settings were published, but this computer couldn't save its copy. Run this command again to save it.");
    }
    return { published: true, changed: previewShown, record, disclosure: DISCLOSURE, effect: EFFECT };
  });
}
function registerRegistryPublishCommand(registry) {
  registry.command("publish").description("Sign and publish this account's storage settings, so TinyCloud knows which servers to use for your data.").argument("<space...>", "Spaces to include in these storage settings.").requiredOption("--server <url>", "Storage server to use for these spaces.").option("--read-only", "Use this server only for reading these spaces.").option("--decryption-server <url>", "Decryption service to use with these storage settings.").option("--yes", "Publish without asking. Anyone who knows your account ID can look up the server addresses and space names you list.").option("--timeout <duration>", APPROVAL_TIMEOUT_OPTION_DESCRIPTION).action(async (names, options, command) => {
    try {
      const result = await publishSpacesToRegistry({
        globalOpts: command.optsWithGlobals(),
        spaces: names,
        serverUrl: options.server,
        readOnly: options.readOnly,
        decryptionServerUrl: options.decryptionServer,
        yes: options.yes,
        timeout: options.timeout
      });
      if (shouldOutputJson()) outputJson(result);
      else process.stdout.write(result.changed ? "Published this account's storage settings.\n" : "These storage settings are already published. Nothing changed.\n");
    } catch (error) {
      if (error && typeof error === "object" && "status" in error && error.status === 409) return handleError(new CLIError("REGISTRY_CONFLICT", CONFLICT));
      return handleError(error);
    }
  });
}

export {
  publishSpacesToRegistry,
  registerRegistryPublishCommand
};
//# sourceMappingURL=chunk-KVPRASHM.js.map