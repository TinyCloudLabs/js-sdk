import {
  validatePrivateOutput,
  writePrivateOutput
} from "./chunk-4UNTJLAW.js";
import {
  ProfileManager
} from "./chunk-IGVE7NF4.js";
import "./chunk-RZA2BIBK.js";
import {
  CLIError,
  handleError
} from "./chunk-TI2LCSFB.js";
import {
  ExitCode,
  outputJson,
  withSpinner
} from "./chunk-3RSXBCGK.js";
import "./chunk-W7NC74ZX.js";

// src/commands/keys.ts
import { readFile } from "fs/promises";
import { CLI_NAME } from "@tinycloud/operations/cli-name";
async function readStdin() {
  const chunks = [];
  for await (const chunk of process.stdin) {
    chunks.push(typeof chunk === "string" ? Buffer.from(chunk) : chunk);
  }
  return Buffer.concat(chunks);
}
async function readInput(file) {
  return file === void 0 ? readStdin() : readFile(file);
}
function isNamedKeyError(error) {
  return error instanceof Error && error.name === "NamedKeyError" && "code" in error && typeof error.code === "string";
}
function cliErrorFromNamedKey(error, command, path) {
  if (!isNamedKeyError(error)) return error;
  switch (error.code) {
    case "NAMED_KEYS_UNSUPPORTED":
      return new CLIError("NAMED_KEYS_UNAVAILABLE", "This node doesn't support named keys.", ExitCode.NODE_ERROR);
    case "INVALID_KEY_TARGET":
    case "KEY_PATH_INVALID":
      return new CLIError("INVALID_KEY_PATH", "That key name isn't valid.", ExitCode.USAGE_ERROR);
    case "INVALID_ENVELOPE":
      return new CLIError("INVALID_ENVELOPE", "The envelope is damaged or incomplete.", ExitCode.USAGE_ERROR);
    case "KEY_NOT_FOUND":
      return new CLIError(
        "NOT_FOUND",
        command === "decrypt" ? "The key this envelope needs doesn't exist on this node, so it can't be decrypted here." : `There's no key at ${path} yet. Create it with \`${CLI_NAME} keys ensure ${path}\`.`,
        ExitCode.NOT_FOUND
      );
    case "KEY_BLOCKED":
      return new CLIError("KEY_BLOCKED", `Key ${path} is blocked, so it can't be used.`, ExitCode.PERMISSION_DENIED);
    case "DECRYPT_FAILED":
      return new CLIError("DECRYPT_FAILED", `Couldn't decrypt this envelope with key ${path}.`, ExitCode.ERROR);
  }
  if (error.status === 401 || error.status === 403) {
    return new CLIError("PERMISSION_DENIED", error.message, ExitCode.PERMISSION_DENIED, {
      hint: `Sign in with \`${CLI_NAME} auth login --keys <folder>\` for this key's folder.`
    });
  }
  return new CLIError(error.code, error.message, error.status === void 0 ? ExitCode.ERROR : ExitCode.NODE_ERROR);
}
async function withNetworkSetup(node, call) {
  try {
    return await call();
  } catch (error) {
    if (!isNamedKeyError(error) || error.code !== "NETWORK_NOT_FOUND") throw error;
    await node.ensureEncryptionNetwork();
    return call();
  }
}
async function grantedPrefix(deps, profileName) {
  const profile = await deps.getProfile(profileName);
  const keys = profile.namedKeys;
  if (keys === void 0) {
    throw new CLIError(
      "KEYS_NOT_GRANTED",
      `Profile "${profileName}" can't use named keys yet. Sign in with \`${CLI_NAME} --profile ${profileName} auth login --keys <folder>\`.`,
      ExitCode.PERMISSION_DENIED
    );
  }
  return keys.prefix;
}
async function assertInGrantedPrefix(prefix, path, profileName) {
  const { keyPathInPrefix } = await import("./named-keys-TTMOTN3D.js");
  if (!keyPathInPrefix(prefix, path)) {
    throw new CLIError(
      "KEY_OUTSIDE_GRANTED_PREFIX",
      `Key "${path}" is outside the folder "${prefix}/" this sign-in covers. To use it, sign in with \`${CLI_NAME} --profile ${profileName} auth login --method local --keys <folder>\`.`,
      ExitCode.PERMISSION_DENIED
    );
  }
}
function parseEnvelope(bytes) {
  let parsed;
  try {
    parsed = JSON.parse(bytes.toString("utf8"));
  } catch {
    throw new CLIError("INVALID_ENVELOPE", "The input isn't an envelope (expected JSON).", ExitCode.USAGE_ERROR);
  }
  const envelope = parsed;
  if (typeof envelope !== "object" || envelope === null || envelope.v !== 2 || typeof envelope.keyPath !== "string") {
    throw new CLIError("INVALID_ENVELOPE", 'The input isn\'t a named-key envelope (it needs `"v": 2` and a `keyPath`).', ExitCode.USAGE_ERROR);
  }
  return envelope;
}
var loadedCreateClient;
var defaultDeps = {
  resolveContext: (options) => ProfileManager.resolveContext(options),
  getProfile: (name) => ProfileManager.getProfile(name),
  authenticate: async (ctx) => {
    const [{ ensureAuthenticated }, { createNamedKeyClient: create }] = await Promise.all([
      import("./sdk-REHEFZMG.js"),
      import("@tinycloud/node-sdk/encryption-keys")
    ]);
    loadedCreateClient ??= create;
    return ensureAuthenticated(ctx);
  },
  createClient: (node) => {
    if (!loadedCreateClient) throw new Error("Named key client must be loaded via authenticate()");
    return loadedCreateClient(node);
  },
  outputJson,
  handleError
};
function registerKeysCommand(program, deps = defaultDeps) {
  const { outputJson: outputJson2, handleError: handleError2 } = deps;
  const keys = program.command("keys").description(`Named encryption keys (sign in with \`${CLI_NAME} auth login --keys <folder>\` first)`);
  keys.command("ensure <path>").description("Create the named key if it doesn't exist yet, then show it").action(async (path, _options, cmd) => {
    try {
      const ctx = await deps.resolveContext(cmd.optsWithGlobals());
      await assertInGrantedPrefix(await grantedPrefix(deps, ctx.profile), path, ctx.profile);
      const node = await deps.authenticate(ctx);
      const client = deps.createClient(node);
      const descriptor = await withSpinner(`Getting or creating key ${path}\u2026`, () => withNetworkSetup(node, () => client.ensureKey(path))).catch((error) => {
        throw cliErrorFromNamedKey(error, "ensure", path);
      });
      outputJson2({ ...descriptor });
    } catch (error) {
      await handleError2(error);
    }
  });
  keys.command("encrypt <path>").description("Encrypt data with a named key and output the encrypted envelope as JSON").option("--in <file>", "Read the data to encrypt from a file (default: standard input)").option("--out <file>", "Write the envelope to a file (default: standard output)").action(async (path, options, cmd) => {
    try {
      const ctx = await deps.resolveContext(cmd.optsWithGlobals());
      await assertInGrantedPrefix(await grantedPrefix(deps, ctx.profile), path, ctx.profile);
      if (options.out) await validatePrivateOutput(options.out, "--out");
      const plaintext = await readInput(options.in);
      const node = await deps.authenticate(ctx);
      const client = deps.createClient(node);
      const envelope = await withSpinner(`Encrypting with ${path}\u2026`, () => withNetworkSetup(node, () => client.encrypt(path, plaintext))).catch((error) => {
        throw cliErrorFromNamedKey(error, "encrypt", path);
      });
      const json = JSON.stringify(envelope);
      if (options.out) {
        await writePrivateOutput(options.out, new TextEncoder().encode(json));
        outputJson2({ keyPath: envelope.keyPath, networkId: envelope.networkId, written: options.out });
        return;
      }
      process.stdout.write(json + "\n");
    } catch (error) {
      await handleError2(error);
    }
  });
  keys.command("decrypt").description("Decrypt an envelope made with a named key and output the original data").option("--in <file>", "Read the envelope from a file (default: standard input)").option("--out <file>", "Write the decrypted data to a file (default: standard output)").action(async (options, cmd) => {
    try {
      const ctx = await deps.resolveContext(cmd.optsWithGlobals());
      const prefix = await grantedPrefix(deps, ctx.profile);
      if (options.out) await validatePrivateOutput(options.out, "--out");
      const envelope = parseEnvelope(await readInput(options.in));
      await assertInGrantedPrefix(prefix, envelope.keyPath, ctx.profile);
      const profile = await deps.getProfile(ctx.profile);
      const { namedKeysNetworkId } = await import("./named-keys-TTMOTN3D.js");
      if (profile.ownerDid !== void 0 && envelope.networkId !== namedKeysNetworkId(profile.ownerDid)) {
        throw new CLIError(
          "KEY_OUTSIDE_GRANTED_PREFIX",
          "This envelope was made with a different encryption network than this profile's, so this profile can't decrypt it.",
          ExitCode.PERMISSION_DENIED
        );
      }
      const node = await deps.authenticate(ctx);
      const client = deps.createClient(node);
      const plaintext = await withSpinner("Decrypting\u2026", () => client.decrypt(envelope)).catch((error) => {
        throw cliErrorFromNamedKey(error, "decrypt", envelope.keyPath);
      });
      if (options.out) {
        await writePrivateOutput(options.out, plaintext);
        outputJson2({ keyPath: envelope.keyPath, written: options.out });
        return;
      }
      process.stdout.write(plaintext);
    } catch (error) {
      await handleError2(error);
    }
  });
}
export {
  registerKeysCommand
};
//# sourceMappingURL=keys-HPDDSA2H.js.map