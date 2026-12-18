import {
  compactPermission
} from "./chunk-56OH6RE7.js";
import {
  withSignInHint
} from "./chunk-GWQ5AJFO.js";
import {
  ProfileManager
} from "./chunk-IGVE7NF4.js";
import "./chunk-RZA2BIBK.js";
import {
  CLIError,
  cliErrorFromService,
  handleError
} from "./chunk-TI2LCSFB.js";
import {
  ExitCode,
  formatTable,
  outputJson,
  safeBlock,
  safeInline,
  shouldOutputJson,
  theme,
  withSpinner
} from "./chunk-3RSXBCGK.js";
import "./chunk-W7NC74ZX.js";

// src/commands/knowledge.ts
import { CLI_NAME } from "@tinycloud/operations/cli-name";

// src/lib/knowledge-render.ts
function knowledgeListRows(apps) {
  return apps.map((app) => [
    safeInline(app.app_id),
    app.name === void 0 ? "\u2014" : safeInline(app.name),
    safeInline(app.has_index ? app.root : `${app.root} (no index)`),
    String(app.concepts.length)
  ]);
}
function knowledgeReadParts(output) {
  const body = safeBlock(output.body);
  return {
    heading: safeInline(output.key),
    ...output.frontmatter === null ? {} : { meta: safeInline(JSON.stringify(output.frontmatter)) },
    body: body.endsWith("\n") ? body : `${body}
`
  };
}

// src/commands/knowledge.ts
var APPS_AGENT_PRESET = "apps-agent";
var APPS_AGENT_SPACE = "applications";
function writeKnowledgeListOutput(output, writeStdout = (chunk) => process.stdout.write(chunk), writeStderr = (chunk) => process.stderr.write(chunk)) {
  if (output.apps.length === 0) {
    writeStdout(theme.muted("No installed apps with a knowledge bundle found.") + "\n");
  } else {
    writeStdout(
      formatTable(["App ID", "Name", "Root", "Concepts"], knowledgeListRows(output.apps)) + "\n"
    );
  }
  if (output.truncated) {
    writeStderr(
      theme.warn(
        `The applications space has more keys than one listing covers; some apps may be missing. Run \`${CLI_NAME} knowledge list --app <app_id>\` to check a specific app.`
      ) + "\n"
    );
  }
}
function registerKnowledgeCommand(program) {
  const knowledge = program.command("knowledge").description("Read the knowledge bundles of apps installed in a user's TinyCloud");
  knowledge.command("list").description("List installed apps that carry a knowledge bundle (`<app_id>/knowledge/index.md` in the applications space)").option("--app <app_id>", "Only this app; works with a grant scoped to that app").action(async (options, cmd) => {
    try {
      const { assertKnowledgeAppId } = await import("./knowledge-input-DVYRZK4L.js");
      const appId = options.app === void 0 ? void 0 : assertKnowledgeAppId(options.app);
      const ctx = await ProfileManager.resolveContext(cmd.optsWithGlobals());
      const result = await withSpinner("Listing installed apps...", async () => {
        const { invokeOperation } = await import("./operations-PW23P225.js");
        return invokeOperation(
          "tinycloud.knowledge.list",
          1,
          { profile: ctx.profile, host: ctx.host, allowOwnerProfile: true },
          appId === void 0 ? {} : { app_id: appId }
        );
      });
      if (result.status !== "ok") throw knowledgeFailure(result, ctx.profile, appId);
      const output = result.output;
      if (shouldOutputJson()) {
        outputJson(result.output);
        return;
      }
      writeKnowledgeListOutput(output);
    } catch (error) {
      return handleError(error);
    }
  });
  knowledge.command("read <app_id> [concept]").description("Read an app's knowledge index, or one concept (for example tables/meal.md), with frontmatter parsed").action(async (appIdArgument, conceptArgument, _options, cmd) => {
    try {
      const { assertKnowledgeAppId, assertKnowledgeConcept } = await import("./knowledge-input-DVYRZK4L.js");
      const appId = assertKnowledgeAppId(appIdArgument);
      const concept = conceptArgument === void 0 ? void 0 : assertKnowledgeConcept(conceptArgument);
      const ctx = await ProfileManager.resolveContext(cmd.optsWithGlobals());
      const result = await withSpinner("Reading knowledge...", async () => {
        const { invokeOperation } = await import("./operations-PW23P225.js");
        return invokeOperation(
          "tinycloud.knowledge.read",
          1,
          { profile: ctx.profile, host: ctx.host, allowOwnerProfile: true },
          { app_id: appId, ...concept === void 0 ? {} : { concept } }
        );
      });
      if (result.status !== "ok") throw knowledgeFailure(result, ctx.profile, appId);
      const output = result.output;
      if (shouldOutputJson()) {
        outputJson(result.output);
        return;
      }
      const parts = knowledgeReadParts(output);
      process.stdout.write(`${theme.heading(parts.heading)}
`);
      if (parts.meta !== void 0) process.stdout.write(`${parts.meta}
`);
      process.stdout.write(`
${parts.body}`);
    } catch (error) {
      return handleError(error);
    }
  });
}
function knowledgeFailure(result, profile, appId) {
  switch (result.status) {
    case "authority_required": {
      return new CLIError(
        "PERMISSION_DENIED",
        `This profile has no grant for that. Missing: ${result.missing.map((entry) => compactPermission(entry)).join("; ")}`,
        ExitCode.PERMISSION_DENIED,
        { hint: missingGrantHint(profile, appId) }
      );
    }
    case "setup_required":
      return new CLIError("SETUP_REQUIRED", "The operation needs setup before it can run.", ExitCode.ERROR);
    case "error": {
      if (result.error.code === "SESSION_NOT_FOUND" || result.error.code === "PROFILE_POSTURE_NOT_ALLOWED" && result.context.posture === "unauthenticated") {
        return new CLIError("AUTH_REQUIRED", "Not signed in to TinyCloud.", ExitCode.AUTH_REQUIRED, {
          hint: `Sign in with: ${CLI_NAME} --profile ${result.context.profile} auth login`
        });
      }
      if (result.error.code === "NODE_UNREACHABLE") {
        return new CLIError("NETWORK_ERROR", result.error.message, ExitCode.NETWORK_ERROR);
      }
      if (result.error.code === "KV_NOT_FOUND") {
        return new CLIError(
          "NOT_FOUND",
          "No such knowledge file. Run `knowledge list` for the installed apps, then `knowledge read <app_id>` for the index.",
          ExitCode.NOT_FOUND
        );
      }
      if (result.error.code === "PERMISSION_DENIED") {
        return new CLIError("PERMISSION_DENIED", result.error.message, ExitCode.PERMISSION_DENIED, {
          hint: missingGrantHint(profile, appId)
        });
      }
      if (result.error.code === "INPUT_INVALID") {
        return new CLIError(
          "INVALID_ARGUMENT",
          "The app id or concept is not valid. An app id looks like xyz.example.app; a concept is a path inside the app's knowledge folder, such as app or tables/meal.md.",
          ExitCode.USAGE_ERROR
        );
      }
      return withSignInHint(cliErrorFromService(result.error), result.context.profile, result.context.posture);
    }
  }
}
function missingGrantHint(profile, appId) {
  const request = `${CLI_NAME} --profile ${profile} auth request`;
  const lines = appId === void 0 ? [
    `  ${request} --preset ${APPS_AGENT_PRESET} --emit req.json   (read-only, all installed apps)`,
    `  ${request} --cap tinycloud.kv:${APPS_AGENT_SPACE}::get,list --emit req.json   (all files, no table access)`,
    "To limit the grant to one app, add `--app` and that app's id to the first command (repeat `--app` for more apps)."
  ] : [
    `  ${request} --preset ${APPS_AGENT_PRESET} --app ${appId} --emit req.json   (read-only: files and tables of ${appId})`,
    `  ${request} --cap tinycloud.kv:${APPS_AGENT_SPACE}:${appId}/knowledge/:get,list --emit req.json   (only ${appId}'s knowledge)`,
    `To change the app's data, ask for write access: ${request} --preset ${APPS_AGENT_PRESET} --write --app ${appId} --emit req.json`
  ];
  return [
    "Ask the owner for a grant, narrowest first. Create the request:",
    ...lines,
    `The owner runs \`${CLI_NAME} auth grant req.json > grant.json\`; then import the result with \`${CLI_NAME} --profile ${profile} auth import grant.json\`.`
  ].join("\n");
}
export {
  registerKnowledgeCommand,
  writeKnowledgeListOutput
};
//# sourceMappingURL=knowledge-YGRPZTO3.js.map