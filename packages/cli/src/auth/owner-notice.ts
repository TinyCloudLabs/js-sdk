import { CLI_NAME } from "@tinycloud/operations/cli-name";

/** The wallet address of a `did:pkh:eip155:CHAIN:ADDRESS` owner; any other identifier (or one without an address) as is. */
export function ownerWallet(ownerDid: string): string {
  const parts = ownerDid.split(":");
  return parts.length === 5 && parts[0] === "did" && parts[1] === "pkh" && parts[4] !== "" ? parts[4]! : ownerDid;
}

/**
 * Two different owners as an error names them: `wallet ADDRESS` each, or both full identifiers when the address is the
 * same and only the chain differs, so the two never read alike.
 */
export function ownerMismatchNames(expected: string, actual: string): { expected: string; actual: string } {
  const named = (owner: string) => ownerWallet(owner) === owner ? owner : `wallet ${ownerWallet(owner)}`;
  return ownerWallet(expected).toLowerCase() === ownerWallet(actual).toLowerCase()
    ? { expected, actual }
    : { expected: named(expected), actual: named(actual) };
}

/** How to sign in with an OpenKey account other than the one a profile belongs to: a new profile, or one already made. */
export function anotherAccountSteps(): string {
  return `To use another OpenKey account, make a new profile for it with \`${CLI_NAME} init --name <new-profile> --key-only\`, ` +
    `then run this command again with \`--profile <new-profile>\`. \`${CLI_NAME} profile list\` shows the profiles you already have.`;
}

/**
 * Shown with an approval link that names its owner (a profile that already belongs to an account, or `--owner`). OpenKey
 * approves such a link only from the account that holds that wallet; signed in to any other account it stops at "This
 * request is for a wallet this account doesn't have". So say up front which wallet and profile the link is for, and how
 * to use another account instead (TC-3328, TC-57).
 */
export function ownerLinkNotice(profileName: string | undefined, ownerDid: string): string {
  const profile = profileName === undefined ? "" : ` (profile "${profileName}")`;
  return `This link is for the OpenKey account that holds wallet ${ownerWallet(ownerDid)}${profile}. Approve it while signed in to that account.\n` +
    anotherAccountSteps();
}
