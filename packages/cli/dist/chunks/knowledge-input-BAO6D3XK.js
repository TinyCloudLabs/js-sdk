import {
  APP_ID_RULE,
  isAppId
} from "./chunk-X2645X4C.js";
import "./chunk-FJZDC7DS.js";
import "./chunk-P5WEZCQP.js";
import "./chunk-ZCNPPHH7.js";
import "./chunk-TG5UCNGZ.js";
import "./chunk-3J5CSQ2T.js";
import "./chunk-FR4VQNIF.js";
import {
  CLIError
} from "./chunk-CGKZ3QXJ.js";
import {
  ExitCode,
  safeClipped
} from "./chunk-QMWSDNPC.js";
import "./chunk-W7NC74ZX.js";

// src/lib/knowledge-input.ts
function usage(message) {
  return new CLIError("INVALID_ARGUMENT", message, ExitCode.USAGE_ERROR);
}
function assertKnowledgeAppId(value) {
  if (!isAppId(value)) throw usage(`Invalid app id "${safeClipped(value)}": ${APP_ID_RULE}.`);
  return value;
}
function assertKnowledgeConcept(value) {
  const reason = value.length > 300 ? "it is longer than 300 characters" : value.startsWith("/") ? "it starts with a slash" : /[*\\]/.test(value) ? "it contains a wildcard or backslash" : /%(?:2e|2f|5c)/i.test(value) ? "it contains an encoded dot, slash or backslash" : value.split("/").some((segment) => segment === "" || segment === "." || segment === "..") ? "it has an empty, `.` or `..` segment" : void 0;
  if (reason !== void 0) {
    throw usage(
      `Invalid concept "${safeClipped(value)}": ${reason}. Use a path inside the app's knowledge folder, such as app or tables/meal.md.`
    );
  }
  return value;
}
export {
  assertKnowledgeAppId,
  assertKnowledgeConcept
};
//# sourceMappingURL=knowledge-input-BAO6D3XK.js.map