import {
  parseApprovalTimeout
} from "./chunk-VO2SELXF.js";
import {
  isRootAuthority,
  ownerDidFromSpaceUri,
  resolveHostSpace,
  spaceNameFromUri
} from "./chunk-Q4IS6MGW.js";
import "./chunk-WCTCT5ZR.js";
import {
  ProfileManager,
  resolveProfilePosture
} from "./chunk-IGVE7NF4.js";
import "./chunk-RZA2BIBK.js";
import {
  CLIError,
  cliErrorFromService,
  handleError
} from "./chunk-TI2LCSFB.js";
import {
  DEFAULT_PROFILE,
  ExitCode,
  formatTable,
  outputJson,
  shouldOutputJson,
  theme
} from "./chunk-3RSXBCGK.js";
import "./chunk-W7NC74ZX.js";

// src/commands/space.ts
import { CLI_NAME as CLI_NAME2 } from "@tinycloud/operations/cli-name";
import { randomBytes } from "crypto";
import { mkdir, writeFile } from "fs/promises";
import { dirname } from "path";

// src/commands/space-host.ts
import { CLI_NAME } from "@tinycloud/operations/cli-name";
var SPACE_HOST_TIMEOUT_DESCRIPTION = `OpenKey accounts only: wait at most this long for the owner's approval (Ns or Nm, at most 9m; for example 60s). When a new approval link is made, or the wait ends before the owner answers, the command exits 8 and prints {"pending":{"step","of","approvalUrl","expiresAt"}}: send the owner the link and run the same command again. Without it the command waits until the owner answers.`;
var SPACE_HOST_HELP = `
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
var OPENKEY_SPACE_NAME = /^[A-Za-z0-9][A-Za-z0-9._-]{0,63}$/;
async function hostWithLocalKey(context, name) {
  const { ensureAuthenticated: ensureAuthenticated2 } = await import("./sdk-REHEFZMG.js");
  const node = await ensureAuthenticated2(context);
  return node.hostOwnedSpace(name);
}
async function serverOrigin(value) {
  const { exactHttpOrigin } = await import("@tinycloud/sdk-core");
  try {
    return exactHttpOrigin(value.replace(/\/+$/, ""), "storage server URL");
  } catch {
    throw new CLIError(
      "INVALID_INPUT",
      `The storage server address must be an HTTPS address with no path, such as https://node.example.com (got ${JSON.stringify(value)}).`,
      ExitCode.USAGE_ERROR
    );
  }
}
async function hostSpaceCommand(input) {
  const timeoutMs = input.timeout === void 0 ? void 0 : parseApprovalTimeout(input.timeout);
  const explicitServer = input.server === void 0 ? void 0 : await serverOrigin(input.server);
  const globalOpts = explicitServer === void 0 ? input.globalOpts : { ...input.globalOpts, host: explicitServer };
  const profileName = (typeof globalOpts.profile === "string" ? globalOpts.profile : void 0) ?? process.env.TC_PROFILE ?? (await ProfileManager.getConfig()).defaultProfile ?? DEFAULT_PROFILE;
  const profile = await ProfileManager.getProfile(profileName).catch(() => null);
  const openKeyOwner = profile !== null && profile.authMethod === "openkey" && resolveProfilePosture(profile) === "owner-openkey";
  if (!openKeyOwner) {
    const context = await ProfileManager.resolveContext(globalOpts);
    const spaceId = await (input.hostWithLocalKey ?? hostWithLocalKey)(context, input.name);
    return { spaceId, name: input.name, hosted: true };
  }
  if (profile.authSignedOut) {
    throw new CLIError(
      "AUTH_REQUIRED",
      `This profile is signed out. Sign in with OpenKey first: ${CLI_NAME} --profile ${profileName} auth login`,
      ExitCode.AUTH_REQUIRED
    );
  }
  const peek = await ProfileManager.resolveContext(globalOpts, { storedSession: "unused" });
  return ProfileManager.withLock(peek.profile, async () => {
    const { makePkhSpaceId, parsePkhDid, pkhDid } = await import("@tinycloud/sdk-core");
    const owner = profile.ownerDid ? parsePkhDid(profile.ownerDid) : profile.address ? parsePkhDid(pkhDid(profile.address, profile.chainId)) : null;
    if (!owner) {
      throw new CLIError(
        "AUTH_REQUIRED",
        `This OpenKey profile has no account address yet. Sign in first: ${CLI_NAME} --profile ${profileName} auth login`,
        ExitCode.AUTH_REQUIRED
      );
    }
    const ownerDid = pkhDid(owner.address, owner.chainId);
    const requestedSpace = await resolveHostSpace(input.name, peek.profile);
    const spaceOwner = ownerDidFromSpaceUri(requestedSpace);
    if (!spaceOwner || spaceOwner.toLowerCase() !== ownerDid.toLowerCase()) {
      throw new CLIError(
        "NOT_SPACE_OWNER",
        `Only the owner of ${requestedSpace} can host it, and this profile signs in as ${ownerDid}. To ask the owner, run: ${CLI_NAME} --profile ${profileName} space host-request ${spaceNameFromUri(requestedSpace)} --emit ./host-request.json`,
        ExitCode.PERMISSION_DENIED
      );
    }
    const name = spaceNameFromUri(requestedSpace);
    if (!OPENKEY_SPACE_NAME.test(name)) {
      throw new CLIError(
        "INVALID_SPACE",
        'OpenKey can host spaces whose name starts with a letter or a digit and has at most 64 letters, digits, ".", "_" or "-".',
        ExitCode.USAGE_ERROR
      );
    }
    const spaceId = makePkhSpaceId(owner.address, owner.chainId, name);
    const nodeOrigin = explicitServer ?? await serverOrigin(peek.host);
    const nowClock = input.now ?? Date.now;
    const approvalWait = timeoutMs === void 0 ? void 0 : { deadlineMs: nowClock() + timeoutMs, step: 1, of: 1, now: nowClock, ...input.sleep ? { sleep: input.sleep } : {} };
    const { hostSpaceWithOpenKey } = await import("./space-host-approval-Z7ZCEAMO.js");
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
      onApprovalLink: input.onApprovalLink
    });
    return {
      spaceId: result.spaceId,
      name,
      hosted: true,
      server: result.server
    };
  });
}

// src/commands/space.ts
var ACCOUNT_REGISTRY_SPACE = "account";
var ensureAuthenticated = async (...args) => (await import("./sdk-REHEFZMG.js")).ensureAuthenticated(...args);
function didWithoutFragment(did) {
  const fragment = did.indexOf("#");
  return fragment === -1 ? did : did.slice(0, fragment);
}
function registerSpaceCommand(program) {
  const space = program.command("space").description("Space management");
  space.command("list").description("List spaces").action(async (_options, cmd) => {
    try {
      const globalOpts = cmd.optsWithGlobals();
      const ctx = await ProfileManager.resolveContext(globalOpts);
      const node = await ensureAuthenticated(ctx);
      const accountSpaceId = node.accountSpaceId;
      const sessionCapabilities = node.getVerifiedSessionCapabilities();
      const sessionSpaceId = node.restorableSession?.spaceId;
      const sessionSpace = sessionSpaceId?.slice(sessionSpaceId.lastIndexOf(":") + 1);
      let spaces;
      if (accountSpaceId !== void 0 && node.hasRuntimePermissions([{
        service: "tinycloud.kv",
        space: accountSpaceId,
        path: "spaces/",
        actions: ["tinycloud.kv/get", "tinycloud.kv/list"]
      }])) {
        const result = await node.account.spaces.list();
        if (!result.ok) throw cliErrorFromService(result.error);
        spaces = result.data.map((s) => ({
          id: s.spaceId,
          name: s.name,
          owner: s.ownerDid,
          type: s.type,
          permissions: s.permissions,
          status: s.status,
          registeredAt: s.registeredAt,
          updatedAt: s.updatedAt,
          expiresAt: s.expiresAt
        }));
      } else if (sessionCapabilities.length === 0 || sessionCapabilities.some((capability) => capability.service === "tinycloud.space" && capability.space === sessionSpace && capability.path === "" && capability.actions.includes("tinycloud.space/list"))) {
        const result = await node.spaces.list();
        if (!result.ok) throw cliErrorFromService(result.error);
        spaces = result.data;
      } else {
        const profile = await ProfileManager.getProfile(ctx.profile);
        const cap = "tinycloud.kv:account:spaces/:get,list";
        const hint = resolveProfilePosture(profile) === "delegate-session" ? `Ask the space owner to grant it. Create the request with: ${CLI_NAME2} --profile ${ctx.profile} auth request --cap ${cap} --emit` : `Grant it to this session with: ${CLI_NAME2} --profile ${ctx.profile} auth request --grant --cap ${cap}. The default OpenKey owner sign-in covers only the default space, so it includes neither.`;
        throw new CLIError(
          "PERMISSION_DENIED",
          `Listing spaces needs tinycloud.kv/get and tinycloud.kv/list on the account space's spaces/ registry (${accountSpaceId ?? ACCOUNT_REGISTRY_SPACE}), or tinycloud.space/list. This session holds neither.`,
          ExitCode.PERMISSION_DENIED,
          { hint }
        );
      }
      if (shouldOutputJson()) {
        outputJson({ spaces, count: spaces.length });
      } else {
        if (spaces.length === 0) {
          process.stdout.write(theme.muted("No spaces found.") + "\n");
        } else {
          const rows = spaces.map((s) => [s.id, s.name || "\u2014", s.owner || "\u2014"]);
          process.stdout.write(formatTable(["Space ID", "Name", "Owner"], rows) + "\n");
        }
      }
    } catch (error) {
      return handleError(error);
    }
  });
  space.command("create <name>").alias("host").description("Host one of your own spaces on a storage server, so it can hold data").option("--server <url>", "Storage server to host the space on (default: this profile's server)").option("--timeout <duration>", SPACE_HOST_TIMEOUT_DESCRIPTION).addHelpText("after", SPACE_HOST_HELP).action(async (name, options, cmd) => {
    try {
      const result = await hostSpaceCommand({
        globalOpts: cmd.optsWithGlobals(),
        name,
        server: options.server,
        timeout: options.timeout,
        hostWithLocalKey: async (ctx, spaceName) => (await ensureAuthenticated(ctx)).hostOwnedSpace(spaceName)
      });
      outputJson(result);
    } catch (error) {
      return handleError(error);
    }
  });
  space.command("host-request <name>").description("Emit a request asking the space owner to host it (delegate-only)").option("--emit [file]", "Write the request artifact to file (or stdout when no path)").addHelpText("after", `

A delegate cannot host a space \u2014 only its owner (root authority) can. This
emits a tinycloud.host.request artifact naming the space and its owner so you
can hand it to the owner; they run \`${CLI_NAME2} space host <name>\` and confirm.

If you ARE the owner of the resolved space, this refuses and tells you to host
it directly with \`${CLI_NAME2} space host <name>\` (no request needed).
`).action(async (name, options, cmd) => {
    try {
      const globalOpts = cmd.optsWithGlobals();
      const ctx = await ProfileManager.resolveContext(globalOpts, { storedSession: "unused" });
      const profile = await ProfileManager.getProfile(ctx.profile);
      const spaceId = await resolveHostSpace(name, ctx.profile);
      const spaceName = spaceNameFromUri(spaceId);
      if (await isRootAuthority(spaceId, ctx.profile)) {
        throw new CLIError(
          "ALREADY_ROOT_AUTHORITY",
          `You are the owner of ${spaceId}. Host it directly: ${CLI_NAME2} space host ${spaceName}`,
          ExitCode.USAGE_ERROR
        );
      }
      const requesterDid = didWithoutFragment(profile.sessionDid ?? profile.did);
      const ownerDid = ownerDidFromSpaceUri(spaceId);
      if (!ownerDid) {
        throw new CLIError(
          "UNRESOLVABLE_OWNER",
          `Cannot determine the owner of ${spaceId}; host-request needs a pkh space URI.`,
          ExitCode.USAGE_ERROR
        );
      }
      const artifact = {
        kind: "tinycloud.host.request",
        version: 1,
        requestId: `hostreq_${Date.now().toString(36)}_${randomBytes(4).toString("hex")}`,
        createdAt: (/* @__PURE__ */ new Date()).toISOString(),
        spaceName,
        spaceId,
        ownerDid,
        requesterDid,
        host: ctx.host
      };
      await emitHostRequestArtifact(artifact, options.emit);
    } catch (error) {
      return handleError(error);
    }
  });
  space.command("info [space-id]").description("Get space info").action(async (spaceId, _options, cmd) => {
    try {
      const globalOpts = cmd.optsWithGlobals();
      const ctx = await ProfileManager.resolveContext(globalOpts);
      const node = await ensureAuthenticated(ctx);
      const targetId = spaceId ?? node.spaceId;
      if (!targetId) {
        throw new CLIError("NO_SPACE", "No space ID specified and no active space", ExitCode.ERROR);
      }
      const profile = await ProfileManager.getProfile(ctx.profile);
      outputJson({
        spaceId: targetId,
        name: profile.spaceName,
        owner: node.did,
        host: ctx.host
      });
    } catch (error) {
      return handleError(error);
    }
  });
  space.command("switch <name>").description("Switch active space").action(async (name, _options, cmd) => {
    try {
      const globalOpts = cmd.optsWithGlobals();
      const ctx = await ProfileManager.resolveContext(globalOpts, { storedSession: "unused" });
      await ProfileManager.updateProfile(ctx.profile, (profile) => ({ ...profile, spaceName: name }));
      outputJson({ profile: ctx.profile, spaceName: name, switched: true });
    } catch (error) {
      return handleError(error);
    }
  });
}
async function emitHostRequestArtifact(artifact, emitOption) {
  if (typeof emitOption === "string" && emitOption.length > 0) {
    await mkdir(dirname(emitOption), { recursive: true });
    await writeFile(emitOption, JSON.stringify(artifact, null, 2) + "\n", "utf8");
    outputJson({
      emitted: true,
      path: emitOption,
      requestId: artifact.requestId,
      spaceName: artifact.spaceName,
      spaceId: artifact.spaceId,
      ownerDid: artifact.ownerDid
    });
    return;
  }
  outputJson(artifact);
}
export {
  registerSpaceCommand
};
//# sourceMappingURL=space-SOEEBDXK.js.map