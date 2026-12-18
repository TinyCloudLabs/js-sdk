import {
  pendingRegistryPublishTimestamp,
  signRegistryPublishWithOpenKey
} from "./chunk-LRHDLLAJ.js";
import {
  APPROVAL_TIMEOUT_OPTION_DESCRIPTION,
  parseApprovalTimeout
} from "./chunk-VO2SELXF.js";
import {
  ProfileManager,
  resolveProfilePosture
} from "./chunk-IGVE7NF4.js";
import {
  CLIError,
  handleError
} from "./chunk-TI2LCSFB.js";
import {
  ExitCode,
  outputJson,
  shouldOutputJson
} from "./chunk-3RSXBCGK.js";

// src/commands/registry-publish.ts
import { createHash } from "crypto";
import { createInterface } from "readline/promises";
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
//# sourceMappingURL=chunk-OX5KPLVU.js.map