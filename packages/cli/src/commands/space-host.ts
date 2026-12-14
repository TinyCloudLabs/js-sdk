import { CLI_NAME } from "@tinycloud/operations/cli-name";
import { parseApprovalTimeout, type ApprovalWait } from "../auth/approval-wait.js";
import { DEFAULT_PROFILE, ExitCode } from "../config/constants.js";
import { ProfileManager } from "../config/profiles.js";
import { resolveProfilePosture } from "../config/types.js";
import type { CLIContext } from "../config/types.js";
import { ownerDidFromSpaceUri, resolveHostSpace, spaceNameFromUri } from "../lib/host.js";
import { CLIError } from "../output/errors.js";

export const SPACE_HOST_TIMEOUT_DESCRIPTION =
  "OpenKey accounts only: wait at most this long for the owner's approval (Ns or Nm, at most 9m; for example 60s). " +
  "When a new approval link is made, or the wait ends before the owner answers, the command exits 8 and prints " +
  '{"pending":{"step","of","approvalUrl","expiresAt"}}: send the owner the link and run the same command again. ' +
  "Without it the command waits until the owner answers.";

export const SPACE_HOST_HELP = `
Hosting a space asks a storage server to keep it, so it can hold data. Only the
space's owner can do this.

Accounts with a local key sign the request themselves. Accounts that sign in
with OpenKey get an approval link instead: the owner opens it, checks the space
and the server, and approves. The CLI then hands the signed approval to the
server. Use --timeout when an agent runs the command, so it can send the link
to the owner and run the same command again later.

Examples:
  ${CLI_NAME} space host photos
  ${CLI_NAME} space host photos --server https://node.example.com --timeout 60s
`;

/** The space names an OpenKey approval request can carry. */
const OPENKEY_SPACE_NAME = /^[A-Za-z0-9][A-Za-z0-9._-]{0,63}$/;

export interface HostSpaceCommandInput {
  readonly globalOpts: Record<string, unknown>;
  readonly name: string;
  readonly server?: string;
  readonly timeout?: string;
  readonly openkeyHost?: string;
  readonly openkeyApiHost?: string;
  readonly linkApiOrigin?: string;
  readonly fetch?: typeof globalThis.fetch;
  readonly now?: () => number;
  readonly sleep?: (ms: number) => Promise<void>;
  readonly pollIntervalMs?: number;
  readonly noBrowser?: boolean;
  readonly onApprovalLink?: (info: { readonly approvalUrl: string; readonly requestId: string; readonly expiresAt: string }) => void;
  /** Hosting with a local key (`TinyCloudNode.hostOwnedSpace`); replaceable in tests. */
  readonly hostWithLocalKey?: (context: CLIContext, name: string) => Promise<string>;
}

export interface HostSpaceCommandResult {
  readonly spaceId: string;
  readonly name: string;
  readonly hosted: true;
  readonly server?: string;
}

async function hostWithLocalKey(context: CLIContext, name: string): Promise<string> {
  const { ensureAuthenticated } = await import("../lib/sdk.js");
  const node = await ensureAuthenticated(context);
  return node.hostOwnedSpace(name);
}

async function serverOrigin(value: string): Promise<string> {
  const { exactHttpOrigin } = await import("@tinycloud/sdk-core");
  try {
    return exactHttpOrigin(value.replace(/\/+$/, ""), "storage server URL");
  } catch {
    throw new CLIError(
      "INVALID_INPUT",
      `The storage server address must be an HTTPS address with no path, such as https://node.example.com (got ${JSON.stringify(value)}).`,
      ExitCode.USAGE_ERROR,
    );
  }
}

/**
 * `tinycloud space host <name> [--server <url>] [--timeout <duration>]`.
 *
 * A local-key profile signs the host delegation itself, as before. An OpenKey owner profile gets the owner's
 * signature through an OpenKey approval link and hands the signed delegation to the server.
 */
export async function hostSpaceCommand(input: HostSpaceCommandInput): Promise<HostSpaceCommandResult> {
  const timeoutMs = input.timeout === undefined ? undefined : parseApprovalTimeout(input.timeout);
  const explicitServer = input.server === undefined ? undefined : await serverOrigin(input.server);
  const globalOpts = explicitServer === undefined ? input.globalOpts : { ...input.globalOpts, host: explicitServer };
  // The same profile choice as `ProfileManager.resolveContext`, read before anything contacts a server.
  const profileName = (typeof globalOpts.profile === "string" ? globalOpts.profile : undefined) ??
    process.env.TC_PROFILE ?? (await ProfileManager.getConfig()).defaultProfile ?? DEFAULT_PROFILE;
  const profile = await ProfileManager.getProfile(profileName).catch(() => null);
  const openKeyOwner = profile !== null && profile.authMethod === "openkey" && resolveProfilePosture(profile) === "owner-openkey";

  if (!openKeyOwner) {
    // Unchanged: a local key signs the host delegation itself. `--server` acts like `--host`.
    const context = await ProfileManager.resolveContext(globalOpts);
    const spaceId = await (input.hostWithLocalKey ?? hostWithLocalKey)(context, input.name);
    return { spaceId, name: input.name, hosted: true };
  }

  if (profile.authSignedOut) {
    throw new CLIError(
      "AUTH_REQUIRED",
      `This profile is signed out. Sign in with OpenKey first: ${CLI_NAME} --profile ${profileName} auth login`,
      ExitCode.AUTH_REQUIRED,
    );
  }

  // No session is needed: the owner signs in OpenKey, and only the profile's account address is read here.
  const peek = await ProfileManager.resolveContext(globalOpts, { storedSession: "unused" });
  return ProfileManager.withLock(peek.profile, async () => {
    const { makePkhSpaceId, parsePkhDid, pkhDid } = await import("@tinycloud/sdk-core");
    const owner = profile.ownerDid ? parsePkhDid(profile.ownerDid) : profile.address ? parsePkhDid(pkhDid(profile.address, profile.chainId)) : null;
    if (!owner) {
      throw new CLIError(
        "AUTH_REQUIRED",
        `This OpenKey profile has no account address yet. Sign in first: ${CLI_NAME} --profile ${profileName} auth login`,
        ExitCode.AUTH_REQUIRED,
      );
    }
    const ownerDid = pkhDid(owner.address, owner.chainId);
    const requestedSpace = await resolveHostSpace(input.name, peek.profile);
    const spaceOwner = ownerDidFromSpaceUri(requestedSpace);
    if (!spaceOwner || spaceOwner.toLowerCase() !== ownerDid.toLowerCase()) {
      throw new CLIError(
        "NOT_SPACE_OWNER",
        `Only the owner of ${requestedSpace} can host it, and this profile signs in as ${ownerDid}. ` +
          `To ask the owner, run: ${CLI_NAME} --profile ${profileName} space host-request ${spaceNameFromUri(requestedSpace)} --emit ./host-request.json`,
        ExitCode.PERMISSION_DENIED,
      );
    }
    const name = spaceNameFromUri(requestedSpace);
    if (!OPENKEY_SPACE_NAME.test(name)) {
      throw new CLIError(
        "INVALID_SPACE",
        "OpenKey can host spaces whose name starts with a letter or a digit and has at most 64 letters, digits, \".\", \"_\" or \"-\".",
        ExitCode.USAGE_ERROR,
      );
    }
    // The spelling the SDK signs with a local key (EIP-55 address), so the server key and the message name the same space.
    const spaceId = makePkhSpaceId(owner.address, owner.chainId, name);
    const nodeOrigin = explicitServer ?? await serverOrigin(peek.host);
    const nowClock = input.now ?? Date.now;
    const approvalWait: ApprovalWait | undefined = timeoutMs === undefined
      ? undefined
      : { deadlineMs: nowClock() + timeoutMs, step: 1, of: 1, now: nowClock, ...(input.sleep ? { sleep: input.sleep } : {}) };

    const { hostSpaceWithOpenKey } = await import("../auth/space-host-approval.js");
    const result = await hostSpaceWithOpenKey({
      profileName: peek.profile,
      spaceId,
      ownerDid,
      ownerAddress: owner.address,
      chainId: owner.chainId,
      nodeOrigin,
      openkeyHost: input.openkeyHost ?? profile.openkeyHost,
      openkeyApiHost: input.openkeyApiHost,
      linkApiOrigin: input.linkApiOrigin,
      approvalWait,
      fetch: input.fetch,
      now: nowClock,
      sleep: input.sleep,
      pollIntervalMs: input.pollIntervalMs,
      noBrowser: input.noBrowser,
      onApprovalLink: input.onApprovalLink,
    });
    return {
      spaceId: result.spaceId,
      name,
      hosted: true,
      server: result.server,
    };
  });
}
