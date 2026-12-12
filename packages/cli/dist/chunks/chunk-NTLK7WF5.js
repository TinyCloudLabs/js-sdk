import {
  ProfileManager
} from "./chunk-VE74FHND.js";
import {
  CLIError,
  handleError
} from "./chunk-CGKZ3QXJ.js";
import {
  DEFAULT_CHAIN_ID,
  DEFAULT_HOST,
  ExitCode,
  outputJson,
  withSpinner
} from "./chunk-QMWSDNPC.js";

// src/commands/init.ts
import { CLI_NAME } from "@tinycloud/operations/cli-name";
async function createKeyOnlyProfile(profileName, host, defaultSpace) {
  await ProfileManager.ensureConfigDir();
  const { generateKey } = await import("./local-key-3AAALL7C.js");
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
function registerInitCommand(program) {
  program.command("init").description("Initialize a new TinyCloud profile").option("--name <profile>", "Profile name", "default").option("--key-only", "Only generate key, skip authentication").option("--host <url>", "TinyCloud node URL").option("--paste", "Use manual paste mode for authentication").option("--no-popup", "Print the OpenKey URL without opening a browser").option("--default-space <name>", "Default space used when --space is omitted (e.g. applications)").action(async (options, cmd) => {
    try {
      const globalOpts = cmd.optsWithGlobals();
      const profileName = options.name;
      const host = options.host ?? globalOpts.host ?? DEFAULT_HOST;
      const defaultSpace = options.defaultSpace;
      if (defaultSpace !== void 0 && !/^[A-Za-z0-9_-]+$/.test(defaultSpace)) {
        throw new CLIError(
          "INVALID_SPACE",
          `Invalid --default-space "${defaultSpace}". Use a short name ([A-Za-z0-9_-]).`,
          ExitCode.USAGE_ERROR
        );
      }
      if (await ProfileManager.profileExists(profileName)) {
        throw new CLIError(
          "PROFILE_EXISTS",
          `Profile "${profileName}" already exists. Use \`${CLI_NAME} profile delete ${profileName}\` first or choose a different name.`,
          ExitCode.ERROR
        );
      }
      const { did, previousDefaultProfile } = await withSpinner("Generating key...", () => createKeyOnlyProfile(profileName, host, defaultSpace));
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
        import("./auth-E7TQO535.js"),
        import("./space-setup-2HYTHYVR.js")
      ]);
      const { delegationData } = await refreshOpenKeySession(profileName, host, {
        paste: options.paste,
        noPopup: options.popup === false,
        persistHost: true,
        createdProfile: { previousDefaultProfile }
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
//# sourceMappingURL=chunk-NTLK7WF5.js.map