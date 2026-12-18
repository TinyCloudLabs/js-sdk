import {
  renewalLeaseFor
} from "./chunk-SIVNIQZT.js";
import "./chunk-H3LJFYAX.js";
import "./chunk-RJR6ABIO.js";
import "./chunk-RAMPWZXR.js";
import {
  parseDuration
} from "./chunk-GHRMMBVK.js";
import "./chunk-EKW73P7E.js";
import "./chunk-RZFWFI6K.js";
import "./chunk-P5WEZCQP.js";
import "./chunk-ZCNPPHH7.js";
import "./chunk-TG5UCNGZ.js";
import "./chunk-3U543KD5.js";
import "./chunk-WCTCT5ZR.js";
import "./chunk-IGVE7NF4.js";
import "./chunk-RZA2BIBK.js";
import {
  CLIError
} from "./chunk-TI2LCSFB.js";
import {
  ExitCode
} from "./chunk-3RSXBCGK.js";
import "./chunk-W7NC74ZX.js";

// src/auth/onboarding-scope.ts
import { CLI_NAME } from "@tinycloud/operations/cli-name";
var kv = (space, path, actions) => ({ service: "tinycloud.kv", space, path, actions: actions.map((a) => `tinycloud.kv/${a}`) });
var sql = (path, actions = ["read", "write"]) => ({ service: "tinycloud.sql", space: "applications", path, actions: actions.map((a) => `tinycloud.sql/${a}`) });
var ONBOARD_EXPIRY = "7d";
var GRANT_EXPIRY = "30d";
var FEED_GRANT_EXPIRY = "7d";
var COURIER_NEXT_STEP = `${CLI_NAME} courier init --request`;
var MAX_EXPIRY_MS = 30 * 24 * 60 * 60 * 1e3;
function parseOnboardExpiry(raw) {
  if (raw === void 0) return void 0;
  const match = typeof raw === "string" ? /^([1-9]\d*)([mhdw])$/.exec(raw.trim()) : null;
  if (!match) {
    throw new CLIError("INVALID_EXPIRY", `--expiry takes a number and a unit, such as 12h, 7d or 2w (m, h, d or w), not ${JSON.stringify(raw)}.`, ExitCode.USAGE_ERROR);
  }
  const expiry = match[0];
  if (parseDuration(expiry) > MAX_EXPIRY_MS) {
    throw new CLIError("INVALID_EXPIRY", `--expiry can be at most 30 days (30d), the longest an OpenKey approval lasts.`, ExitCode.USAGE_ERROR);
  }
  const unit = { m: "minute", h: "hour", d: "day", w: "week" }[match[2]];
  return { expiry, words: `${match[1]} ${unit}${match[1] === "1" ? "" : "s"}` };
}
function onboardingPermissions(selector = "apps") {
  return onboardingPlan(selector).permissions;
}
function onboardingPlan(selector = "apps", expiryOption) {
  const selected = [...new Set(selector.split(",").map((s) => s.trim()))];
  if (!selected.length || selected.some((task) => task !== "apps" && task !== "feed" && task !== "courier")) {
    throw new CLIError("INVALID_ONBOARD_TASK", "--with accepts apps, feed, courier, or a comma-separated list of them such as apps,feed or apps,courier.", ExitCode.USAGE_ERROR);
  }
  const courier = selected.includes("courier");
  const scoped = selected.filter((task) => task !== "courier");
  const tasks = (scoped.length ? scoped : ["apps"]).sort();
  const feedOnly = tasks.length === 1 && tasks[0] === "feed";
  const requested = parseOnboardExpiry(expiryOption);
  const expiry = requested?.expiry ?? ONBOARD_EXPIRY;
  const lifetime = requested?.words ?? "7 days";
  const grantExpiry = requested?.expiry ?? (tasks.includes("feed") ? FEED_GRANT_EXPIRY : GRANT_EXPIRY);
  const grantLifetime = requested?.words ?? (tasks.includes("feed") ? "7 days" : "30 days");
  const renewalLeaseSeconds = renewalLeaseFor(void 0, Math.floor(parseDuration(expiry) / 1e3));
  const entries = feedOnly ? [] : [kv("account", "spaces/", ["get", "list"]), kv("account", "applications/", ["get", "list"])];
  if (tasks.includes("apps")) entries.push(kv("applications", "", ["get", "list", "put", "del", "metadata"]), sql(""));
  if (tasks.includes("feed")) {
    const actions = tasks.includes("apps") ? ["schema"] : ["read", "write", "schema"];
    entries.push(
      sql("xyz.tinycloud.tinychat/home_feed", actions),
      sql("xyz.tinycloud.tinychat/feed/", actions),
      { service: "tinycloud.hooks", space: "applications", path: "sql/xyz.tinycloud.tinychat/feed/", actions: ["tinycloud.hooks/subscribe"] }
    );
  }
  const what = feedOnly ? "use your Feed" : tasks.includes("feed") ? "use your apps and your Feed, and see your spaces" : "use your apps and see your spaces";
  const line = (words) => `Set up TinyCloud on this computer: ${what}, for ${words}`;
  const renewalDays = renewalLeaseSeconds === void 0 ? void 0 : renewalLeaseSeconds / 86400;
  return {
    permissions: entries.sort((a, b) => `${a.space}\0${a.service}\0${a.path}`.localeCompare(`${b.space}\0${b.service}\0${b.path}`)),
    // Onboarding asks with renewal on; the owner can turn it off in OpenKey, so the reason says so (TC-4247).
    asks: `${line(lifetime)}.${renewalDays === void 0 ? "" : ` It renews for up to ${renewalDays} ${renewalDays === 1 ? "day" : "days"} unless you turn renewal off.`}`,
    finiteAsks: `${line(lifetime)}.`,
    expiry,
    ...renewalLeaseSeconds === void 0 ? {} : { renewalLeaseSeconds },
    grant: { asks: `${line(grantLifetime)}.`, expiry: grantExpiry },
    ...courier ? { next: COURIER_NEXT_STEP } : {}
  };
}
export {
  COURIER_NEXT_STEP,
  ONBOARD_EXPIRY,
  onboardingPermissions,
  onboardingPlan
};
//# sourceMappingURL=onboarding-scope-ZSHYBG3A.js.map