import {
  ProfileManager,
  resolveProfilePosture
} from "./chunk-VE74FHND.js";
import {
  CLIError,
  handleError
} from "./chunk-CGKZ3QXJ.js";
import {
  ExitCode,
  outputJson,
  shouldOutputJson
} from "./chunk-QMWSDNPC.js";

// src/commands/registry-publish.ts
import { createInterface } from "readline/promises";
var DISCLOSURE = "Anyone who knows your account ID can look up these server addresses and space names.";
var EFFECT = "After this, a space that isn't in your storage settings stops with an error instead of using another server.";
var CONFLICT = "These storage settings changed before they could be published. Run this command again without --yes to review the latest settings.";
async function nodeAt(value, option) {
  const [{ exactHttpOrigin }, { boundedResponseBytes }] = await Promise.all([
    import("@tinycloud/sdk-core"),
    import("@tinycloud/sdk-core/registry-publication")
  ]);
  const url = exactHttpOrigin(value, "storage server URL");
  const unavailable = () => new CLIError("SERVER_IDENTITY_UNAVAILABLE", `Couldn't check this storage server, so nothing was published. Check the ${option} address and try again.`);
  const invalid = () => new CLIError("SERVER_IDENTITY_INVALID", `This doesn't look like a TinyCloud storage server, so nothing was published. Check the ${option} address.`);
  let response;
  try {
    response = await fetch(`${url}/info`, { redirect: "error", signal: AbortSignal.timeout(5e3) });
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
async function publishSpacesToRegistry(input) {
  if (!input.yes && (!process.stdin.isTTY || !process.stderr.isTTY || Boolean(input.globalOpts.json))) {
    throw new CLIError("CONFIRMATION_REQUIRED", "Publishing lets anyone who knows your account ID look up these server addresses and space names. Run this in a terminal to review them, or add --yes to publish without asking.");
  }
  const context = await ProfileManager.resolveContext({ ...input.globalOpts, host: input.serverUrl }, { storedSession: "unused" });
  return ProfileManager.withLock(context.profile, async () => {
    const profile = await ProfileManager.getProfile(context.profile);
    if (resolveProfilePosture(profile) !== "local-owner-key" || profile.authMethod !== "local" || !profile.privateKey || profile.authSignedOut) {
      throw new CLIError("AUTH_REQUIRED", "This profile can't sign storage settings for this account. Use a profile that holds the account's own key (signed in with --method local).", ExitCode.AUTH_REQUIRED);
    }
    const [{ PrivateKeySigner }, sdkCore, { publishLocationRecordV2 }, state] = await Promise.all([
      import("@tinycloud/node-sdk"),
      import("@tinycloud/sdk-core"),
      import("@tinycloud/sdk-core/registry-publication"),
      import("@tinycloud/operations/state")
    ]);
    const {
      DEFAULT_TINYCLOUD_LOCATION_REGISTRY_URL,
      principalDidEquals,
      registryOwnerKeyV2,
      verifyRegistryCacheEntry
    } = sdkCore;
    const { createProfileRegistryCacheStore, createProfileRegistrySequenceStore } = state;
    const signer = new PrivateKeySigner(profile.privateKey);
    const address = await signer.getAddress();
    const subject = `did:pkh:eip155:${profile.chainId}:${address}`;
    if (profile.ownerDid && !principalDidEquals(profile.ownerDid, subject) || profile.address && profile.address.toLowerCase() !== address.toLowerCase()) {
      throw new CLIError("AUTH_REQUIRED", "This profile can't sign storage settings for this account. Use a profile that holds the account's own key (signed in with --method local).", ExitCode.AUTH_REQUIRED);
    }
    const storage = await nodeAt(input.serverUrl, "--server");
    const encryptionNode = input.decryptionServerUrl === void 0 ? void 0 : await nodeAt(input.decryptionServerUrl, "--decryption-server");
    const cache = createProfileRegistryCacheStore(context.profile);
    const sequences = createProfileRegistrySequenceStore(context.profile);
    let previewShown = false;
    const record = await publishLocationRecordV2({
      registryUrl: context.tinycloudRegistryUrl ?? DEFAULT_TINYCLOUD_LOCATION_REGISTRY_URL,
      subject,
      signer: { type: "did:pkh", signMessage: (message) => signer.signMessage(message) },
      memberships: input.spaces.map((name) => ({
        space: name.startsWith("tinycloud:") ? name : `tinycloud:pkh:eip155:${profile.chainId}:${address.toLowerCase()}:${name}`,
        node: storage,
        mode: input.readOnly ? "read-only" : "read-write"
      })),
      ...encryptionNode === void 0 ? {} : { encryptionNode },
      cacheStore: cache,
      sequenceStore: sequences,
      onPrepared: async (payload, current) => {
        preview(payload, current, input.yes === true);
        previewShown = true;
        if (input.yes) return true;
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
  registry.command("publish").description("Sign and publish this account's storage settings, so TinyCloud knows which servers to use for your data.").argument("<space...>", "Spaces to include in these storage settings.").requiredOption("--server <url>", "Storage server to use for these spaces.").option("--read-only", "Use this server only for reading these spaces.").option("--decryption-server <url>", "Decryption service to use with these storage settings.").option("--yes", "Publish without asking. Anyone who knows your account ID can look up the server addresses and space names you list.").action(async (names, options, command) => {
    try {
      const result = await publishSpacesToRegistry({
        globalOpts: command.optsWithGlobals(),
        spaces: names,
        serverUrl: options.server,
        readOnly: options.readOnly,
        decryptionServerUrl: options.decryptionServer,
        yes: options.yes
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
//# sourceMappingURL=chunk-3YLJMYNT.js.map