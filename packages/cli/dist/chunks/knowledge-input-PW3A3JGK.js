import {
  APP_ID_RULE,
  isAppId
} from "./chunk-XJBMIZJH.js";
import "./chunk-TAIHU4NL.js";
import "./chunk-P5WEZCQP.js";
import "./chunk-ZCNPPHH7.js";
import "./chunk-TG5UCNGZ.js";
import "./chunk-GHCTBYRN.js";
import "./chunk-THXHYZYF.js";
import "./chunk-RV3VTREU.js";
import {
  CLIError
} from "./chunk-XTT4UTGB.js";
import {
  ExitCode,
  safeClipped
} from "./chunk-3RSXBCGK.js";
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
//# sourceMappingURL=knowledge-input-PW3A3JGK.js.map