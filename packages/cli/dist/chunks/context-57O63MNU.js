import {
  storedSessionState
} from "./chunk-RJR6ABIO.js";
import {
  resolveSpaceUri
} from "./chunk-WCTCT5ZR.js";
import {
  ProfileManager
} from "./chunk-IGVE7NF4.js";
import "./chunk-RZA2BIBK.js";
import {
  handleError
} from "./chunk-TI2LCSFB.js";
import {
  outputJson
} from "./chunk-3RSXBCGK.js";
import "./chunk-W7NC74ZX.js";

// src/commands/context.ts
function registerContextCommand(program) {
  program.command("context").description("Report selected identity, host, space and local session state as JSON (does not test access)").option("--space <name|uri>", "Resolve this space in the selected profile").action(async (options, cmd) => {
    try {
      const ctx = await ProfileManager.resolveContext(cmd.optsWithGlobals(), { storedSession: "unused" });
      const profile = await ProfileManager.getProfile(ctx.profile);
      const session = await ProfileManager.getSession(ctx.profile);
      const spaceId = await resolveSpaceUri(options.space, ctx.profile) ?? (typeof session?.spaceId === "string" ? session.spaceId : profile.spaceId ?? null);
      let root = cmd;
      while (root.parent) root = root.parent;
      outputJson({
        schemaVersion: 1,
        cliVersion: root.version() ?? null,
        profile: ctx.profile,
        ownerDid: profile.ownerDid ?? null,
        sessionDid: profile.sessionDid ?? profile.did,
        host: ctx.host,
        spaceId,
        session: {
          ...storedSessionState(session, profile),
          evidence: "local-metadata"
        },
        access: "not-tested"
      });
    } catch (error) {
      return handleError(error);
    }
  });
}
export {
  registerContextCommand
};
//# sourceMappingURL=context-57O63MNU.js.map