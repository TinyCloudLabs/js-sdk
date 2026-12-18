import {
  loadCommand
} from "./chunks/chunk-R237ZP3B.js";
import {
  ProfileManager
} from "./chunks/chunk-IGVE7NF4.js";
import "./chunks/chunk-RZA2BIBK.js";
import {
  handleError
} from "./chunks/chunk-TI2LCSFB.js";
import {
  isInteractive,
  shouldOutputJson,
  theme
} from "./chunks/chunk-3RSXBCGK.js";
import "./chunks/chunk-W7NC74ZX.js";

// src/output/banner.ts
import { CLI_NAME } from "@tinycloud/operations/cli-name";

// src/output/taglines.ts
var HOLIDAY_TAGLINES = [
  { month: 1, day: 1, range: 1, tagline: "New year, new keys, same cloud." },
  { month: 2, day: 14, tagline: "We love your data as much as you do." },
  { month: 3, day: 14, tagline: "3.14159 reasons to encrypt everything." },
  { month: 5, day: 4, tagline: "May the fourth be with your keys." },
  { month: 10, day: 31, tagline: "Nothing scarier than plaintext secrets." },
  { month: 12, day: 25, range: 2, tagline: "Unwrap your data, not your keys." },
  { month: 12, day: 31, tagline: "Encrypt your resolutions." }
];
var TAGLINES = [
  // Professional
  "Your data, your keys, your cloud.",
  "Self-sovereign storage for the modern web.",
  "The cloud you actually own.",
  "Scoped by default, decentralized by design.",
  "Where your data answers only to you.",
  "Agents get the scopes you approve.",
  "Like S3 but you hold the keys.",
  "Privacy isn't a feature. It's the architecture.",
  "One data layer for your apps and agents.",
  "Your .env is safe here \u2014 we use real cryptography.",
  // Playful / nerdy
  "UCAN do anything.",
  "Keys generated, delegations granted, data liberated.",
  "Decentralized storage, centralized vibes.",
  "Trust nobody, delegate everything.",
  "sudo make me a sandwich, encrypted.",
  "Have you tried turning your keys off and on again?",
  "All your base are belong to you.",
  "In UCAN we trust.",
  "Know the scope before you grant it.",
  "Keeping secrets since 2024."
];
function getHolidayTagline() {
  const now = /* @__PURE__ */ new Date();
  const month = now.getMonth() + 1;
  const day = now.getDate();
  for (const h of HOLIDAY_TAGLINES) {
    const range = h.range ?? 0;
    if (h.month === month && Math.abs(day - h.day) <= range) {
      return h.tagline;
    }
  }
  return null;
}
function pickTagline() {
  const holiday = getHolidayTagline();
  if (holiday) return holiday;
  return TAGLINES[Math.floor(Math.random() * TAGLINES.length)];
}

// src/output/banner.ts
import { execSync } from "child_process";
var bannerEmitted = false;
function resolveCommitHash() {
  try {
    return execSync("git rev-parse --short HEAD", {
      encoding: "utf-8",
      env: process.env,
      stdio: ["pipe", "pipe", "pipe"]
    }).trim() || null;
  } catch {
    return null;
  }
}
function formatBannerLine(version) {
  const commit = resolveCommitHash();
  const tagline = pickTagline();
  const versionPart = `${CLI_NAME} v${version}`;
  const commitPart = commit ? ` (${commit})` : "";
  const separator = " \u2014 ";
  if (!isInteractive()) {
    return `${versionPart}${commitPart}${separator}${tagline}`;
  }
  return [
    theme.brand(`\u2601\uFE0F  ${CLI_NAME}`),
    " ",
    theme.muted(`v${version}`),
    commit ? theme.dim(` (${commit})`) : "",
    theme.dim(separator),
    theme.primary(tagline)
  ].join("");
}
function emitBanner(version) {
  if (bannerEmitted) return;
  if (shouldOutputJson()) return;
  if (process.env.TC_HIDE_BANNER === "1") return;
  bannerEmitted = true;
  process.stderr.write(formatBannerLine(version) + "\n\n");
}
export {
  ProfileManager,
  emitBanner,
  handleError,
  loadCommand
};
//# sourceMappingURL=legacy-entry.js.map