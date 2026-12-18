import {
  sessionStateIsUsable,
  storedSessionState
} from "./chunk-RJR6ABIO.js";
import {
  signInAgainHint
} from "./chunk-GWQ5AJFO.js";
import {
  ProfileManager,
  resolveProfilePosture
} from "./chunk-IGVE7NF4.js";
import "./chunk-RZA2BIBK.js";
import {
  handleError
} from "./chunk-TI2LCSFB.js";
import {
  DEFAULT_HOST,
  formatCheck,
  formatSection,
  outputJson,
  shouldOutputJson,
  theme
} from "./chunk-3RSXBCGK.js";
import "./chunk-W7NC74ZX.js";

// src/commands/doctor.ts
import { CLI_NAME } from "@tinycloud/operations/cli-name";
function registerDoctorCommand(program) {
  program.command("doctor").description("Run diagnostic checks").action(async (_options, cmd) => {
    try {
      const globalOpts = cmd.optsWithGlobals();
      const checks = [];
      const nodeVersion = process.version;
      const nodeOk = parseInt(nodeVersion.slice(1)) >= 18;
      checks.push({ name: "Node.js", ok: nodeOk, detail: nodeVersion });
      let profileName = globalOpts.profile;
      let profileOk = false;
      let profileDetail = "";
      try {
        const config = await ProfileManager.getConfig();
        profileName = profileName || config.defaultProfile;
        const profile = await ProfileManager.getProfile(profileName);
        profileOk = true;
        profileDetail = `"${profileName}" at ${profile.host}`;
      } catch {
        profileDetail = profileName ? `"${profileName}" not found` : "no profiles configured";
      }
      checks.push({ name: "Profile", ok: profileOk, detail: profileDetail });
      let keyOk = false;
      let keyDetail = "";
      if (profileOk && profileName) {
        try {
          const key = await ProfileManager.getKey(profileName);
          keyOk = key !== null;
          if (keyOk) {
            const profile = await ProfileManager.getProfile(profileName);
            keyDetail = profile.did ? `${profile.did.slice(0, 20)}...` : "key found";
          } else {
            keyDetail = `no key \u2014 run ${CLI_NAME} init`;
          }
        } catch {
          keyDetail = "error reading key";
        }
      } else {
        keyDetail = "skipped (no profile)";
      }
      checks.push({ name: "Key", ok: keyOk, detail: keyDetail });
      let sessionOk = false;
      let sessionDetail = "";
      if (profileOk && profileName) {
        try {
          const session = await ProfileManager.getSession(profileName);
          const profile = await ProfileManager.getProfile(profileName);
          const { state, expiresAt } = storedSessionState(session, profile);
          sessionOk = sessionStateIsUsable(state);
          if (state === "expired") {
            sessionDetail = `expired ${expiresAt} \u2014 ${signInAgainHint(profileName, resolveProfilePosture(profile))}`;
          } else if (state === "unverified") {
            sessionDetail = `not usable (no signed OpenKey proof) \u2014 ${signInAgainHint(profileName, resolveProfilePosture(profile))}`;
          } else {
            sessionDetail = sessionOk ? "active" : `no session \u2014 run ${CLI_NAME} auth login`;
          }
        } catch {
          sessionDetail = "error reading session";
        }
      } else {
        sessionDetail = "skipped (no profile)";
      }
      checks.push({ name: "Session", ok: sessionOk, detail: sessionDetail });
      let nodeReachable = false;
      let nodeDetail = "";
      try {
        const host = profileOk && profileName ? (await ProfileManager.getProfile(profileName)).host : globalOpts.host || DEFAULT_HOST;
        const start = Date.now();
        const response = await fetch(`${host}/healthz`);
        const latency = Date.now() - start;
        nodeReachable = response.ok;
        nodeDetail = nodeReachable ? `${host} (${latency}ms)` : `${host} returned ${response.status}`;
      } catch (e) {
        nodeDetail = `unreachable \u2014 ${e instanceof Error ? e.message : "connection failed"}`;
      }
      checks.push({ name: "Node", ok: nodeReachable, detail: nodeDetail });
      let spaceOk = false;
      let spaceDetail = "";
      if (sessionOk && profileName) {
        try {
          const profile = await ProfileManager.getProfile(profileName);
          spaceOk = Boolean(profile.spaceId);
          spaceDetail = spaceOk ? `${profile.spaceId.slice(0, 16)}...` : `no space \u2014 run ${CLI_NAME} space create`;
        } catch {
          spaceDetail = "error checking space";
        }
      } else {
        spaceDetail = "skipped (no active session)";
      }
      checks.push({ name: "Space", ok: spaceOk, detail: spaceDetail });
      const result = {
        checks,
        healthy: checks.every((c) => c.ok)
      };
      if (shouldOutputJson()) {
        outputJson(result);
      } else {
        process.stderr.write(formatSection("Diagnostics") + "\n");
        for (const check of checks) {
          process.stdout.write(formatCheck(check.ok, check.name, check.detail) + "\n");
        }
        process.stdout.write("\n");
        if (result.healthy) {
          process.stdout.write(theme.success("All checks passed.") + "\n");
        } else {
          const failed = checks.filter((c) => !c.ok).length;
          process.stdout.write(theme.warn(`${failed} check${failed > 1 ? "s" : ""} need attention.`) + "\n");
        }
      }
    } catch (error) {
      return handleError(error);
    }
  });
}
export {
  registerDoctorCommand
};
//# sourceMappingURL=doctor-HG6LQBCO.js.map