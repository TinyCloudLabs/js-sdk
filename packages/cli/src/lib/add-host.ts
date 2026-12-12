import { createInterface } from "node:readline/promises";
import type { LocationRecordV2, LocationRecordV2Payload, RegistryCacheStore, RegistrySequenceStore } from "@tinycloud/sdk-core";
import { DEFAULT_HOST, ExitCode } from "../config/constants.js";
import { ProfileManager } from "../config/profiles.js";
import { resolveProfilePosture, type ProfileConfig } from "../config/types.js";
import { CLIError } from "../output/errors.js";
import {
  probeNodeHealthAndInfo,
  readLocalNodeState,
  resolveLocalNodePaths,
  type LocalNodePaths,
} from "./local-node.js";
import { NODE_SERVICE_LOCAL_URL } from "./node-release.js";

const DISCLOSURE = "Anyone who knows your account ID can look up these server addresses and space names.";
const HOSTED_LEAVE_GUIDANCE =
  "Leaving TinyCloud hosting later happens in tinycloud.one under Settings -> Where your data lives.";

export interface ResolvedHostEndpoint {
  readonly did: string;
  readonly url: string;
  readonly hostId?: string;
}

export interface AddHostInput {
  readonly globalOpts: Record<string, unknown>;
  readonly url?: string;
  readonly spaces?: readonly string[];
  readonly readOnly?: boolean;
  readonly yes?: boolean;
  readonly hostedUrl?: string;
}

export interface AddHostDeps {
  readonly fetch?: typeof globalThis.fetch;
  readonly paths?: LocalNodePaths;
  readonly isTTY?: boolean;
  readonly confirmPrompt?: (message: string) => Promise<boolean>;
  readonly profileOverride?: {
    readonly profileName: string;
    readonly tinycloudRegistryUrl?: string;
    readonly profile: ProfileConfig;
    readonly cacheStore?: RegistryCacheStore;
    readonly sequenceStore?: RegistrySequenceStore;
  };
}

export interface AddHostResult {
  readonly published: true;
  readonly changed: boolean;
  readonly mode: "bootstrap-with-hosted" | "merge-existing";
  readonly addedNode: ResolvedHostEndpoint;
  readonly hostedNode?: ResolvedHostEndpoint;
  readonly spaces: readonly string[];
  readonly record: LocationRecordV2;
  readonly confirmation: string;
  readonly disclosure: string;
}

async function resolveTargetHostUrl(
  explicitUrl: string | undefined,
  paths: LocalNodePaths,
): Promise<string> {
  const { exactHttpOrigin } = await import("@tinycloud/sdk-core");
  if (explicitUrl) {
    return exactHttpOrigin(explicitUrl, "storage server URL");
  }
  const state = readLocalNodeState(paths.stateFile);
  if (state?.remote?.url) {
    return exactHttpOrigin(state.remote.url, "storage server URL");
  }
  if (state?.url) {
    return exactHttpOrigin(state.url, "storage server URL");
  }
  return exactHttpOrigin(NODE_SERVICE_LOCAL_URL, "storage server URL");
}

async function fetchHostEndpoint(
  rawUrl: string,
  fetchFn: typeof globalThis.fetch,
  label: string,
): Promise<ResolvedHostEndpoint> {
  const [{ exactHttpOrigin }, { boundedResponseBytes }] = await Promise.all([
    import("@tinycloud/sdk-core"),
    import("@tinycloud/sdk-core/registry-publication"),
  ]);
  const url = exactHttpOrigin(rawUrl, `${label} URL`);
  const healthProbe = await probeNodeHealthAndInfo(url, fetchFn);
  if (!healthProbe.healthy) {
    throw new CLIError(
      "SERVER_IDENTITY_UNAVAILABLE",
      `Couldn't reach ${url}/healthz (${healthProbe.error ?? "unhealthy"}), so nothing was published.`,
      ExitCode.NODE_ERROR,
    );
  }
  if (healthProbe.nodeId) {
    return { did: healthProbe.nodeId, url };
  }
  // Fall back to explicit bounded /info read in case probe omitted nodeId.
  let response: Response;
  try {
    response = await fetchFn(`${url}/info`, { redirect: "error", signal: AbortSignal.timeout(5_000) });
  } catch {
    throw new CLIError(
      "SERVER_IDENTITY_UNAVAILABLE",
      `Couldn't read ${url}/info, so nothing was published.`,
      ExitCode.NODE_ERROR,
    );
  }
  if (!response.ok || response.redirected) {
    throw new CLIError(
      "SERVER_IDENTITY_UNAVAILABLE",
      `Couldn't read ${url}/info (HTTP ${response.status}), so nothing was published.`,
      ExitCode.NODE_ERROR,
    );
  }
  const bytes = await boundedResponseBytes(response, 64 * 1024);
  if (bytes === null) {
    throw new CLIError("SERVER_IDENTITY_INVALID", `${url} returned an oversized /info response.`);
  }
  let info: unknown;
  try {
    info = JSON.parse(new TextDecoder("utf-8", { fatal: true }).decode(bytes));
  } catch {
    throw new CLIError("SERVER_IDENTITY_INVALID", `${url}/info did not return valid JSON.`);
  }
  if (!info || typeof info !== "object" || !("nodeId" in info) || typeof info.nodeId !== "string") {
    throw new CLIError("SERVER_IDENTITY_INVALID", `${url}/info did not advertise a nodeId.`);
  }
  return {
    did: info.nodeId,
    url,
    ...("hostId" in info && typeof info.hostId === "string" ? { hostId: info.hostId } : {}),
  };
}

async function fetchCurrentLocationRecord(
  registryUrl: string,
  subject: string,
  fetchFn: typeof globalThis.fetch,
): Promise<LocationRecordV2 | null> {
  const { exactHttpOrigin, registryOwnerKeyV2, validateLocationRecordV2, verifyLocationRecordV2 } =
    await import("@tinycloud/sdk-core");
  const { boundedResponseBytes } = await import("@tinycloud/sdk-core/registry-publication");
  const origin = exactHttpOrigin(registryUrl, "registry URL");
  const key = registryOwnerKeyV2(subject);
  const response = await fetchFn(`${origin}/v2/locations/${encodeURIComponent(key)}`, {
    headers: { accept: "application/json" },
    redirect: "error",
    signal: AbortSignal.timeout(5_000),
  });
  if (response.status === 404) {
    return null;
  }
  if (!response.ok || response.redirected) {
    throw new CLIError(
      "REGISTRY_UNAVAILABLE",
      `Failed to read current storage settings from registry (HTTP ${response.status}).`,
      ExitCode.NETWORK_ERROR,
    );
  }
  const bytes = await boundedResponseBytes(response, 64 * 1024);
  if (bytes === null) {
    throw new CLIError("REGISTRY_UNAVAILABLE", "Registry response exceeds 64 KiB.");
  }
  const body = JSON.parse(new TextDecoder("utf-8", { fatal: true }).decode(bytes)) as {
    record?: unknown;
  };
  if (!body || typeof body !== "object" || !body.record) {
    return null;
  }
  const record = validateLocationRecordV2(body.record);
  if (!(await verifyLocationRecordV2(record))) {
    throw new CLIError("REGISTRY_UNAVAILABLE", "Existing registry record failed verification.");
  }
  return record;
}

function previewAddHost(
  payload: Readonly<LocationRecordV2Payload>,
  current: Readonly<LocationRecordV2> | null,
  includeDisclosure: boolean,
): void {
  const nodes = new Map(payload.nodes.map((node) => [node.did, node.url]));
  process.stderr.write(`Account: ${JSON.stringify(payload.subject)}\nStorage servers:\n`);
  for (const node of payload.nodes) {
    process.stderr.write(`  ${JSON.stringify(node.url)}, server ID ${JSON.stringify(node.did)}\n`);
  }
  process.stderr.write("Spaces:\n");
  for (const entry of payload.spaces) {
    const previous = current?.spaces.find(({ space }) => space === entry.space);
    const changed = !previous ||
      JSON.stringify([...previous.nodes].sort((a, b) => a.did.localeCompare(b.did))) !==
        JSON.stringify([...entry.nodes].sort((a, b) => a.did.localeCompare(b.did)));
    process.stderr.write(`  ${JSON.stringify(entry.space)}${changed ? " *" : ""}\n`);
    for (const node of entry.nodes) {
      process.stderr.write(
        `    ${JSON.stringify(nodes.get(node.did) ?? node.did)} (${node.mode === "read-write" ? "read and write" : "read only"})\n`,
      );
    }
  }
  process.stderr.write(
    `Decryption service: ${payload.encryptionNode === null ? "none" : JSON.stringify(nodes.get(payload.encryptionNode) ?? payload.encryptionNode)}\n`,
  );
  if (includeDisclosure) {
    process.stderr.write(`${DISCLOSURE}\n`);
  }
}

export async function addHostToAccount(
  input: AddHostInput,
  deps: AddHostDeps = {},
): Promise<AddHostResult> {
  const fetchFn = deps.fetch ?? globalThis.fetch.bind(globalThis);
  const paths = deps.paths ?? resolveLocalNodePaths();
  const isTTY = deps.isTTY ?? (Boolean(process.stdin.isTTY) && Boolean(process.stderr.isTTY));
  if (!input.yes && (!isTTY || Boolean(input.globalOpts.json))) {
    throw new CLIError(
      "CONFIRMATION_REQUIRED",
      "Adding a host publishes updated storage settings to your public location record. Run this in a terminal to review or pass --yes.",
      ExitCode.USAGE_ERROR,
    );
  }

  const targetUrl = await resolveTargetHostUrl(input.url, paths);
  const addedNode = await fetchHostEndpoint(targetUrl, fetchFn, "storage server");

  const context = deps.profileOverride
    ? {
        profile: deps.profileOverride.profileName,
        host: addedNode.url,
        tinycloudRegistryUrl: deps.profileOverride.tinycloudRegistryUrl,
      }
    : await ProfileManager.resolveContext(
        { ...input.globalOpts, host: addedNode.url },
        { storedSession: "unused" },
      );

  const runWithProfile = async (): Promise<AddHostResult> => {
    const profile = deps.profileOverride
      ? deps.profileOverride.profile
      : await ProfileManager.getProfile(context.profile);
    if (
      resolveProfilePosture(profile) !== "local-owner-key" ||
      profile.authMethod !== "local" ||
      !profile.privateKey ||
      profile.authSignedOut
    ) {
      throw new CLIError(
        "AUTH_REQUIRED",
        "This profile can't sign storage settings for this account. Use a profile that holds the account's own key (signed in with --method local).",
        ExitCode.AUTH_REQUIRED,
      );
    }

    const [
      { PrivateKeySigner, createPkhSpaceListAuthorizer, listAllHostedSpaces },
      sdkCore,
      { publishLocationRecordV2 },
      state,
    ] = await Promise.all([
      import("@tinycloud/node-sdk"),
      import("@tinycloud/sdk-core"),
      import("@tinycloud/sdk-core/registry-publication"),
      import("@tinycloud/operations/state"),
    ]);

    const {
      DEFAULT_TINYCLOUD_LOCATION_REGISTRY_URL,
      exactHttpOrigin,
      principalDidEquals,
      registryOwnerKeyV2,
      verifyRegistryCacheEntry,
    } = sdkCore;
    const { createProfileRegistryCacheStore, createProfileRegistrySequenceStore } = state;

    const signer = new PrivateKeySigner(profile.privateKey);
    const address = await signer.getAddress();
    const subject = `did:pkh:eip155:${profile.chainId}:${address}`;
    if (
      (profile.ownerDid && !principalDidEquals(profile.ownerDid, subject)) ||
      (profile.address && profile.address.toLowerCase() !== address.toLowerCase())
    ) {
      throw new CLIError(
        "AUTH_REQUIRED",
        "This profile can't sign storage settings for this account. Use a profile that holds the account's own key (signed in with --method local).",
        ExitCode.AUTH_REQUIRED,
      );
    }

    const registryUrl = context.tinycloudRegistryUrl ?? DEFAULT_TINYCLOUD_LOCATION_REGISTRY_URL;
    const current = await fetchCurrentLocationRecord(registryUrl, subject, fetchFn);
    const normalizeSpace = (name: string): string =>
      name.startsWith("tinycloud:")
        ? name
        : `tinycloud:pkh:eip155:${profile.chainId}:${address.toLowerCase()}:${name}`;

    const profileHostOrigin =
      profile.host && exactHttpOrigin(profile.host, "hosted server URL") !== addedNode.url
        ? exactHttpOrigin(profile.host, "hosted server URL")
        : DEFAULT_HOST;
    const hostedCandidateUrl = exactHttpOrigin(
      input.hostedUrl ?? profileHostOrigin,
      "hosted server URL",
    );

    let hostedNode: ResolvedHostEndpoint | undefined;
    if (current === null) {
      hostedNode = await fetchHostEndpoint(hostedCandidateUrl, fetchFn, "TinyCloud Hosted server");
    }

    const discoveredSpaces = new Set<string>();
    if (input.spaces && input.spaces.length > 0) {
      for (const s of input.spaces) {
        discoveredSpaces.add(normalizeSpace(s));
      }
    } else {
      if (current) {
        for (const entry of current.spaces) {
          discoveredSpaces.add(entry.space);
        }
      }
      const listHosts = new Set<string>();
      if (current) {
        for (const node of current.nodes) {
          if (node.did !== addedNode.did) listHosts.add(node.url);
        }
      } else {
        listHosts.add(hostedCandidateUrl);
      }
      const authorizer = createPkhSpaceListAuthorizer(profile.privateKey);
      for (const hostUrl of listHosts) {
        const listed = await listAllHostedSpaces({
          host: hostUrl,
          ownerDid: subject,
          authorize: authorizer,
          fetch: fetchFn,
        });
        if (listed.ok) {
          for (const space of listed.data.spaces) {
            discoveredSpaces.add(normalizeSpace(space));
          }
        }
      }
      if (discoveredSpaces.size === 0) {
        discoveredSpaces.add(normalizeSpace("default"));
      }
    }

    const spaces = [...discoveredSpaces];
    const addedMode = input.readOnly ? ("read-only" as const) : ("read-write" as const);
    const memberships =
      current === null && hostedNode
        ? spaces.flatMap((space) => [
            { space, node: { did: hostedNode.did, url: hostedNode.url }, mode: "read-write" as const },
            { space, node: { did: addedNode.did, url: addedNode.url }, mode: addedMode },
          ])
        : spaces.map((space) => ({
            space,
            node: { did: addedNode.did, url: addedNode.url },
            mode: addedMode,
          }));

    const cache = deps.profileOverride?.cacheStore ?? createProfileRegistryCacheStore(context.profile);
    const sequences = deps.profileOverride?.sequenceStore ?? createProfileRegistrySequenceStore(context.profile);
    let previewShown = false;

    const record = await publishLocationRecordV2({
      registryUrl,
      subject,
      signer: { type: "did:pkh", signMessage: (message) => signer.signMessage(message) },
      memberships,
      ...(current === null && hostedNode ? { encryptionNode: { did: hostedNode.did, url: hostedNode.url } } : {}),
      cacheStore: cache,
      sequenceStore: sequences,
      fetch: fetchFn,
      onPrepared: async (payload, prev) => {
        previewAddHost(payload, prev, input.yes === true);
        previewShown = true;
        if (input.yes) return true;
        if (deps.confirmPrompt) {
          const accepted = await deps.confirmPrompt(
            `${DISCLOSURE} Publish these storage settings for this account?`,
          );
          if (!accepted) throw new CLIError("PUBLICATION_CANCELLED", "Nothing was published.");
          return true;
        }
        const terminal = createInterface({ input: process.stdin, output: process.stderr });
        try {
          const answer = await terminal.question(
            `${DISCLOSURE} Publish these storage settings for this account? [y/N] `,
          );
          if (answer.trim().toLowerCase() !== "y") {
            throw new CLIError("PUBLICATION_CANCELLED", "Nothing was published.");
          }
          return true;
        } finally {
          terminal.close();
        }
      },
    });

    const ownerKey = registryOwnerKeyV2(subject);
    try {
      await cache.update(ownerKey, async (previous, revision) => {
        if (previous) {
          const accepted = await verifyRegistryCacheEntry(subject, ownerKey, previous);
          if (accepted.sequence > record.sequence) return previous;
        }
        await sequences.set(ownerKey, record.sequence);
        return {
          ownerKey,
          responseBody: JSON.stringify({ record }),
          fetchedAt: Date.now(),
          sequence: record.sequence,
          revision,
        };
      });
    } catch {
      throw new CLIError(
        "REGISTRY_CACHE_WRITE_FAILED",
        "Storage settings were published, but this computer couldn't save its copy. Run this command again to save it.",
      );
    }

    const confirmation =
      `Added ${addedNode.url} (${addedNode.did}) for ${spaces.length} space(s). ` +
      `Your data will now replicate to this host. ${HOSTED_LEAVE_GUIDANCE}`;

    return {
      published: true,
      changed: previewShown,
      mode: current === null ? "bootstrap-with-hosted" : "merge-existing",
      addedNode,
      ...(hostedNode ? { hostedNode } : {}),
      spaces,
      record,
      confirmation,
      disclosure: DISCLOSURE,
    };
  };

  return deps.profileOverride
    ? runWithProfile()
    : ProfileManager.withLock(context.profile, runWithProfile);
}
