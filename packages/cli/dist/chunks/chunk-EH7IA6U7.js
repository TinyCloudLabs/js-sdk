import {
  addRenewOptions,
  readRenewOption
} from "./chunk-QGDCIXNH.js";
import {
  ProfileManager
} from "./chunk-AXC3ZFTL.js";
import {
  CLIError,
  handleError
} from "./chunk-QV6LUIT6.js";
import {
  DEFAULT_CHAIN_ID,
  DEFAULT_HOST,
  DEFAULT_PROFILE,
  ExitCode,
  outputJson,
  withSpinner
} from "./chunk-3RSXBCGK.js";

// src/commands/init.ts
import { CLI_NAME } from "@tinycloud/operations/cli-name";
async function createKeyOnlyProfile(profileName, host, defaultSpace) {
  await ProfileManager.ensureConfigDir();
  const { generateKey } = await import("./local-key-WCT3LEJ2.js");
  const { jwk, did } = await generateKey();
  await ProfileManager.setKey(profileName, jwk);
  await ProfileManager.setProfile(profileName, {
    name: profileName,
    host,
    chainId: DEFAULT_CHAIN_ID,
    spaceName: "default",
    did,
    createdAt: (/* @__PURE__ */ new Date()).toISOString(),
    ...defaultSpace ? { defaultSpace } : {}
  });
  const config = await ProfileManager.getConfig();
  if (profileName === "default" || !await ProfileManager.profileExists(config.defaultProfile)) {
    await ProfileManager.setConfig({ ...config, defaultProfile: profileName });
  }
  return { did, previousDefaultProfile: config.defaultProfile };
}
async function unfinishedSignIn(profileName) {
  const profile = await ProfileManager.getProfile(profileName);
  if (profile.ownerDid !== void 0 || profile.authMethod !== void 0 || profile.spaceId !== void 0 || profile.privateKey !== void 0 || profile.posture === "delegate-session") return void 0;
  if (await ProfileManager.getSession(profileName) !== null || await ProfileManager.getKey(profileName) === null) return void 0;
  const { pendingCodeSignIn } = await import("./approval-request-KSQU74VV.js");
  return await pendingCodeSignIn(profileName) ? profile : void 0;
}
async function defaultBefore(profileName) {
  const config = await ProfileManager.getConfig();
  return config.defaultProfile === profileName ? DEFAULT_PROFILE : config.defaultProfile;
}
function registerInitCommand(program) {
  const init = program.command("init").description("Initialize a new TinyCloud profile").option("--name <profile>", "Profile name", "default").option("--key-only", "Only generate key, skip authentication").option("--host <url>", "TinyCloud node URL").option("--paste", "Print a non-expiring approval link and read back the delegation code from stdin (add --renew for a signed approval link with an 8-character code and renewal)").option("--no-popup", "Print the OpenKey URL without opening a browser").option("--default-space <name>", "Default space used when --space is omitted (e.g. applications)");
  addRenewOptions(init, {
    renew: "Ask the owner to let this sign-in renew itself (default 90d, at most 365d). With --paste, uses a signed approval link (24h for a named owner, 1h otherwise) collected with an 8-character code; run again with the code on stdin to resume",
    noRenew: "Ask for a sign-in with no renewal (cannot be combined with --renew)"
  });
  init.action(async (options, cmd) => {
    try {
      const renew = readRenewOption(options, cmd);
      const explicitRenew = renew === true || typeof renew === "number";
      if (options.keyOnly && renew !== void 0) {
        throw new CLIError(
          "INVALID_ARGUMENT",
          "--renew and --no-renew cannot be used with --key-only.",
          ExitCode.USAGE_ERROR
        );
      }
      const globalOpts = cmd.optsWithGlobals();
      const profileName = options.name;
      const defaultSpace = options.defaultSpace;
      if (defaultSpace !== void 0 && !/^[A-Za-z0-9_-]+$/.test(defaultSpace)) {
        throw new CLIError(
          "INVALID_SPACE",
          `Invalid --default-space "${defaultSpace}". Use a short name ([A-Za-z0-9_-]).`,
          ExitCode.USAGE_ERROR
        );
      }
      const exists = await ProfileManager.profileExists(profileName);
      const resumed = exists && options.paste === true && explicitRenew && !options.keyOnly ? await unfinishedSignIn(profileName) : void 0;
      if (exists && resumed === void 0) {
        throw new CLIError(
          "PROFILE_EXISTS",
          `Profile "${profileName}" already exists. Use \`${CLI_NAME} profile delete ${profileName}\` first or choose a different name.`,
          ExitCode.ERROR
        );
      }
      const host = options.host ?? globalOpts.host ?? resumed?.host ?? DEFAULT_HOST;
      const created = resumed === void 0 ? await withSpinner("Generating key...", () => createKeyOnlyProfile(profileName, host, defaultSpace)) : void 0;
      const did = created?.did ?? resumed.did;
      if (resumed !== void 0 && defaultSpace !== void 0 && resumed.defaultSpace !== defaultSpace) {
        await ProfileManager.updateProfile(profileName, (profile) => ({ ...profile, defaultSpace }));
      }
      const createdProfile = created !== void 0 ? { previousDefaultProfile: created.previousDefaultProfile } : resumed !== void 0 ? { previousDefaultProfile: await defaultBefore(profileName) } : void 0;
      if (options.keyOnly) {
        outputJson({
          profile: profileName,
          did,
          host,
          authenticated: false
        });
        return;
      }
      const [{ refreshOpenKeySession }, { ensureSpaceSetup }] = await Promise.all([
        import("./auth-7HKKQFBN.js"),
        import("./space-setup-WKBTTWFV.js")
      ]);
      const { delegationData } = await refreshOpenKeySession(profileName, host, {
        paste: options.paste,
        noPopup: options.popup === false,
        persistHost: true,
        ...renew === void 0 ? {} : { renew },
        ...createdProfile === void 0 ? {} : { createdProfile }
      });
      await ensureSpaceSetup({ profile: profileName, host }, delegationData, delegationData.permissions);
      outputJson({
        profile: profileName,
        did,
        host,
        spaceId: delegationData.spaceId,
        authenticated: true
      });
    } catch (error) {
      return handleError(error);
    }
  });
}

export {
  createKeyOnlyProfile,
  registerInitCommand
};
//# sourceMappingURL=chunk-EH7IA6U7.js.map