import { NodeNotFoundError, pkhDid, RegistryUnavailableError, resolveRegistryResource, type LookupOwnerRegistryVerdictOptions } from "@tinycloud/sdk-core";
import { firstVerifiedDestination, NodeIdentityMismatchError, NodeNotRespondingError, orderResourceDestinations, type ResourceDestination, type ResourceNodeInfo } from "@tinycloud/sdk-services";
import type { PermissionEntry } from "@tinycloud/node-sdk";
import { ExitCode } from "../config/constants.js";
import { CLIError } from "../output/errors.js";
import { isRawEncryptionPermission } from "../lib/raw-encryption.js";

const PKH_SPACE = /^tinycloud:pkh:eip155:([1-9][0-9]*):(0x[0-9a-fA-F]{40}):([^/?#\s:]+)$/;
const PKH_DID = /^did:pkh:eip155:([1-9][0-9]*):(0x[0-9a-fA-F]{40})$/;

export interface DeviceNodeOriginInput {
  /** The node the profile would use without a registry record (`ctx.host`). */
  readonly host: string;
  /** `--host` was passed: the caller chose the node, so it is used as given. */
  readonly explicitHost: boolean;
  readonly permissions: readonly PermissionEntry[];
  /** `--owner` or the profile's owner, used to place a logical space name. */
  readonly ownerDid?: string;
  readonly registry: LookupOwnerRegistryVerdictOptions;
  /** Test seam; defaults to the SDK's node identity check. */
  readonly verify?: (target: ResourceDestination) => Promise<ResourceNodeInfo | undefined>;
}

/** The owner and full space id device sign-in requests, when they are known before approval. */
export function deviceLoginSpace(
  permissions: readonly PermissionEntry[],
  ownerDid?: string,
): { subject: string; space: string } | undefined {
  const spaces = new Set(permissions
    .filter((permission) => !isRawEncryptionPermission(permission) && typeof permission.space === "string")
    .map((permission) => permission.space!));
  if (spaces.size !== 1) return undefined;
  const [requested] = spaces;
  const full = PKH_SPACE.exec(requested!);
  if (full) {
    return { subject: pkhDid(full[2]!, Number(full[1])), space: requested! };
  }
  const owner = ownerDid === undefined ? null : PKH_DID.exec(ownerDid);
  if (!owner || !/^[A-Za-z0-9_-]+$/.test(requested!)) return undefined;
  const subject = pkhDid(owner[2]!, Number(owner[1]));
  return { subject, space: `tinycloud:pkh:eip155:${owner[1]}:${owner[2]!.toLowerCase()}:${requested}` };
}

function sameOrigin(left: string, right: string): boolean {
  try {
    return new URL(left).origin === new URL(right).origin;
  } catch {
    return false;
  }
}

/**
 * The node device sign-in binds the session to. An explicit `--host` wins.
 * Otherwise, when the space's owner has a signed location record listing the
 * space, the session goes to a node that record lists for writes: the
 * configured host when it is one of them, else the first listed node that
 * answers with its registered identity. Without a record entry for the space
 * (a new owner or space, or an owner not known before approval) the
 * configured host is used as before.
 */
export async function resolveDeviceNodeOrigin(input: DeviceNodeOriginInput): Promise<string> {
  if (input.explicitHost) return input.host;
  const target = deviceLoginSpace(input.permissions, input.ownerDid);
  if (target === undefined) return input.host;
  let hosts;
  try {
    ({ hosts } = await resolveRegistryResource(target.subject, target.space, "write", input.registry));
  } catch (error) {
    if (error instanceof NodeNotFoundError || error instanceof RegistryUnavailableError) return input.host;
    throw error;
  }
  // Only a signed v2 entry names nodes; a legacy v1 owner keeps the configured host.
  const destinations: ResourceDestination[] = hosts.flatMap(({ nodeDid, urls }) => nodeDid === undefined
    ? []
    : urls.map((url) => ({ url: new URL(url).origin, nodeDid })));
  if (destinations.length === 0) return input.host;
  const preferred = destinations.filter(({ url }) => sameOrigin(url, input.host)).map(({ url }) => url);
  try {
    const { target: chosen } = await firstVerifiedDestination(
      orderResourceDestinations(destinations, preferred),
      input.verify,
    );
    return chosen.url;
  } catch (error) {
    if (error instanceof NodeNotRespondingError) {
      throw new CLIError(
        "NETWORK_ERROR",
        "None of the nodes listed for this space responded. Check your connection, or pass --host to choose a node.",
        ExitCode.NETWORK_ERROR,
      );
    }
    if (error instanceof NodeIdentityMismatchError) {
      throw new CLIError(
        "NODE_IDENTITY_MISMATCH",
        "The nodes listed for this space did not answer with their registered identity. Pass --host to choose a node.",
        ExitCode.NODE_ERROR,
      );
    }
    throw error;
  }
}
