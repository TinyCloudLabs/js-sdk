import { Command } from "commander";
import { CLI_NAME } from "@tinycloud/operations/cli-name";
import { ProfileManager } from "../config/profiles.js";
import type { ProfileConfig } from "../config/types.js";
import { outputJson, withSpinner } from "../output/formatter.js";
import { handleError, CLIError } from "../output/errors.js";
import type { PermissionEntry } from "@tinycloud/node-sdk";
import { ExitCode, DEFAULT_HOST, DEFAULT_CHAIN_ID, DEFAULT_PROFILE } from "../config/constants.js";

/**
 * A new profile with a fresh session key and no sign-in, as `init --key-only`
 * makes it. It becomes the default profile when it is named `default` or no
 * default profile exists yet.
 */
export async function createKeyOnlyProfile(profileName: string, host: string, defaultSpace?: string): Promise<{ did: string; previousDefaultProfile: string }> {
  await ProfileManager.ensureConfigDir();
  const { generateKey } = await import("../auth/local-key.js");
  const { jwk, did } = await generateKey();
  await ProfileManager.setKey(profileName, jwk);
  await ProfileManager.setProfile(profileName, {
    name: profileName,
    host,
    chainId: DEFAULT_CHAIN_ID,
    spaceName: "default",
    did,
    createdAt: new Date().toISOString(),
    ...(defaultSpace ? { defaultSpace } : {}),
  });
  const config = await ProfileManager.getConfig();
  if (profileName === "default" || !await ProfileManager.profileExists(config.defaultProfile)) {
    await ProfileManager.setConfig({ ...config, defaultProfile: profileName });
  }
  // What the default profile was before this one: removing the profile again restores it.
  return { did, previousDefaultProfile: config.defaultProfile };
}

/**
 * A profile that `init --paste` or a login created and that was never signed in: it has its key, nothing from an owner, and a saved
 * approval request for that key that waits on the owner's code. `init --paste` ends pending until the code arrives, so the same
 * command run again finishes that sign-in. A profile made with `init --key-only` has no such request.
 */
async function unfinishedSignIn(profileName: string): Promise<ProfileConfig | undefined> {
  const profile = await ProfileManager.getProfile(profileName);
  if (profile.ownerDid !== undefined || profile.authMethod !== undefined || profile.spaceId !== undefined ||
    profile.privateKey !== undefined || profile.posture === "delegate-session") return undefined;
  if (await ProfileManager.getSession(profileName) !== null || await ProfileManager.getKey(profileName) === null) return undefined;
  const { pendingCodeSignIn } = await import("../auth/approval-request.js");
  return await pendingCodeSignIn(profileName) ? profile : undefined;
}

/** The default profile to restore if this profile goes: the current one, or the built-in default when it is this profile. */
async function defaultBefore(profileName: string): Promise<string> {
  const config = await ProfileManager.getConfig();
  return config.defaultProfile === profileName ? DEFAULT_PROFILE : config.defaultProfile;
}

export function registerInitCommand(program: Command): void {
  program
    .command("init")
    .description("Initialize a new TinyCloud profile")
    .option("--name <profile>", "Profile name", "default")
    .option("--key-only", "Only generate key, skip authentication")
    .option("--host <url>", "TinyCloud node URL")
    .option("--paste", "Approve in a browser on any device, then enter the 8-character code OpenKey shows; run again to pick up the saved request")
    .option("--no-popup", "Print the OpenKey URL without opening a browser")
    .option("--default-space <name>", "Default space used when --space is omitted (e.g. applications)")
    .action(async (options, cmd) => {
      try {
        const globalOpts = cmd.optsWithGlobals();
        const profileName: string = options.name;
        const defaultSpace: string | undefined = options.defaultSpace;
        if (defaultSpace !== undefined && !/^[A-Za-z0-9_-]+$/.test(defaultSpace)) {
          throw new CLIError(
            "INVALID_SPACE",
            `Invalid --default-space "${defaultSpace}". Use a short name ([A-Za-z0-9_-]).`,
            ExitCode.USAGE_ERROR,
          );
        }

        const exists = await ProfileManager.profileExists(profileName);
        const resumed = exists && options.paste === true && !options.keyOnly ? await unfinishedSignIn(profileName) : undefined;
        if (exists && resumed === undefined) {
          throw new CLIError(
            "PROFILE_EXISTS",
            `Profile "${profileName}" already exists. Use \`${CLI_NAME} profile delete ${profileName}\` first or choose a different name.`,
            ExitCode.ERROR,
          );
        }

        const host: string = options.host ?? globalOpts.host ?? resumed?.host ?? DEFAULT_HOST;
        const created = resumed === undefined
          ? await withSpinner("Generating key...", () => createKeyOnlyProfile(profileName, host, defaultSpace))
          : undefined;
        const did = created?.did ?? resumed!.did;
        // A re-run takes this run's --default-space.
        if (resumed !== undefined && defaultSpace !== undefined && resumed.defaultSpace !== defaultSpace) {
          await ProfileManager.updateProfile(profileName, (profile) => ({ ...profile, defaultSpace }));
        }
        // The profile is still the one an earlier `--paste` sign-in created: a refusal or a code with no request removes it again.
        const createdProfile = created !== undefined
          ? { previousDefaultProfile: created.previousDefaultProfile }
          : resumed !== undefined ? { previousDefaultProfile: await defaultBefore(profileName) } : undefined;

        if (options.keyOnly) {
          outputJson({
            profile: profileName,
            did,
            host,
            authenticated: false,
          });
          return;
        }

        // Same verified, lock-protected browser login as `tc auth login`: the
        // owner and expiry come only from the signed proof.
        const [{ refreshOpenKeySession }, { ensureSpaceSetup }] = await Promise.all([
          import("./auth.js"),
          import("../auth/space-setup.js"),
        ]);
        const { delegationData } = await refreshOpenKeySession(profileName, host, {
          paste: options.paste,
          noPopup: options.popup === false,
          persistHost: true,
          ...(createdProfile === undefined ? {} : { createdProfile }),
        });
        await ensureSpaceSetup({ profile: profileName, host }, delegationData, delegationData.permissions as PermissionEntry[] | undefined);

        outputJson({
          profile: profileName,
          did,
          host,
          spaceId: delegationData.spaceId,
          authenticated: true,
        });
      } catch (error) {
        return handleError(error);
      }
    });
}
