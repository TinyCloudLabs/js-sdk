import {
  registerRegistryPublishCommand
} from "./chunk-OX5KPLVU.js";
import "./chunk-LRHDLLAJ.js";
import "./chunk-N5HHSLV2.js";
import "./chunk-VO2SELXF.js";
import "./chunk-WKL5HFEG.js";
import "./chunk-DPEB6NTC.js";
import "./chunk-CW7E22B3.js";
import "./chunk-ZCNPPHH7.js";
import "./chunk-TG5UCNGZ.js";
import "./chunk-IGVE7NF4.js";
import "./chunk-RZA2BIBK.js";
import {
  CLIError,
  handleError
} from "./chunk-TI2LCSFB.js";
import {
  outputJson,
  shouldOutputJson
} from "./chunk-3RSXBCGK.js";
import "./chunk-W7NC74ZX.js";

// src/commands/registry.ts
function registerRegistryCommand(program) {
  const registry = program.command("registry").description("See or publish your storage settings.");
  registerRegistryPublishCommand(registry);
  registry.command("show [account-id]").description("Check and show the saved storage settings: account, version, age, spaces, servers and decryption service. Works offline, no sign-in.").action(async (did, _options, command) => {
    try {
      const options = command.optsWithGlobals();
      const { invokeOperation } = await import("./operations-PW23P225.js");
      const result = await invokeOperation("tinycloud.registry.show", 1, {
        ...options.profile ? { profile: options.profile } : {},
        allowOwnerProfile: true
      }, did === void 0 ? {} : { did });
      if (result.status !== "ok") {
        if (result.status === "error") throw new CLIError(result.error.code, result.error.message);
        throw new CLIError("REGISTRY_UNAVAILABLE", "Couldn't read the storage settings saved on this computer.");
      }
      if (shouldOutputJson()) {
        outputJson(result.output);
        return;
      }
      const value = result.output;
      const quote = (text) => JSON.stringify(text);
      const ageDivisor = value.ageMs < 6e4 ? 1e3 : value.ageMs > 72e5 ? 36e5 : 6e4;
      const ageUnit = ageDivisor === 1e3 ? "second" : ageDivisor === 6e4 ? "minute" : "hour";
      const ageCount = Math.floor(value.ageMs / ageDivisor);
      process.stdout.write(`Account: ${quote(value.owner)}
Version: ${value.sequence}
Saved: ${ageCount} ${ageUnit}${ageCount === 1 ? "" : "s"} ago
`);
      const nodes = new Map(value.nodes.map((node) => [node.did, node.url]));
      for (const space of value.spaces) {
        process.stdout.write(`Space: ${quote(space.space)}
`);
        for (const node of space.nodes) process.stdout.write(`  ${quote(nodes.get(node.did))} (${node.mode === "read-write" ? "read and write" : "read only"}), server ID ${quote(node.did)}
`);
      }
      process.stdout.write(`Decryption service: ${value.encryptionNode === null ? "none" : `${quote(nodes.get(value.encryptionNode))}, ID ${quote(value.encryptionNode)}`}
`);
    } catch (error) {
      return handleError(error);
    }
  });
}
export {
  registerRegistryCommand
};
//# sourceMappingURL=registry-HPSQDAEY.js.map