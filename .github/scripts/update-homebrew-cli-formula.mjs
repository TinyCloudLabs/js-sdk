#!/usr/bin/env node
// Points the Homebrew tap's `tinycloud` formula at a @tinycloud/cli version a
// Release run published.
//
//   node .github/scripts/update-homebrew-cli-formula.mjs version <publish-log>
//       Prints the stable @tinycloud/cli version the run published, or nothing.
//   node .github/scripts/update-homebrew-cli-formula.mjs sha256 <version>
//       Downloads https://registry.npmjs.org/@tinycloud/cli/-/cli-<version>.tgz,
//       checks it against the registry's sha512 integrity for that version, and
//       prints the tarball's SHA-256 for the formula.
//   node .github/scripts/update-homebrew-cli-formula.mjs update <formula.rb> <version> <sha256>
//       Rewrites the formula's npm tarball `url` and the `sha256` that follows
//       it, and drops a top-level `revision`.

import { createHash } from "node:crypto";
import { readFileSync, writeFileSync } from "node:fs";
import { fileURLToPath } from "node:url";
import { publishedFromLog } from "./github-releases.mjs";

export const CLI_PACKAGE = "@tinycloud/cli";
const STABLE_VERSION = /^\d+\.\d+\.\d+$/;
const SHA256 = /^[0-9a-f]{64}$/;
const TARBALL_URL_LINE = /^(\s*)url\s+"https:\/\/registry\.npmjs\.org\/@tinycloud\/cli\/-\/cli-[^"]+\.tgz"\s*$/m;
const SHA256_LINE = /^(\s*)sha256\s+"[0-9a-f]{64}"\s*$/m;
const REVISION_LINE = /^\s{2}revision\s+\d+\s*\n/m;

export const tarballUrl = (version) => `https://registry.npmjs.org/${CLI_PACKAGE}/-/cli-${version}.tgz`;

/** The stable @tinycloud/cli version in a `changeset publish` log, or null. */
export function cliVersionFromLog(log) {
  const hit = publishedFromLog(log).find((entry) => entry.name === CLI_PACKAGE);
  return hit && STABLE_VERSION.test(hit.version) ? hit.version : null;
}

/** Whether `bytes` match an npm `dist.integrity` (`sha512-<base64>`). */
export function matchesIntegrity(bytes, integrity) {
  const match = /^sha512-([A-Za-z0-9+/=]+)$/.exec(String(integrity ?? "").trim());
  if (!match) return false;
  return createHash("sha512").update(bytes).digest("base64") === match[1];
}

export const sha256Hex = (bytes) => createHash("sha256").update(bytes).digest("hex");

/** Download the published tarball, verify it against the registry integrity, and return its SHA-256. */
export async function verifiedTarballSha256(version, fetchImpl = fetch) {
  if (!STABLE_VERSION.test(version)) throw new Error(`not a stable version: ${version}`);
  const metaRes = await fetchImpl(`https://registry.npmjs.org/${CLI_PACKAGE}/${version}`, {
    headers: { accept: "application/json" },
  });
  if (!metaRes.ok) throw new Error(`registry metadata for ${CLI_PACKAGE}@${version}: HTTP ${metaRes.status}`);
  const meta = await metaRes.json();
  if (meta?.dist?.tarball !== tarballUrl(version)) {
    throw new Error(`registry tarball for ${CLI_PACKAGE}@${version} is ${meta?.dist?.tarball}, expected ${tarballUrl(version)}`);
  }
  const tgzRes = await fetchImpl(tarballUrl(version));
  if (!tgzRes.ok) throw new Error(`tarball ${tarballUrl(version)}: HTTP ${tgzRes.status}`);
  const bytes = Buffer.from(await tgzRes.arrayBuffer());
  if (!matchesIntegrity(bytes, meta.dist.integrity)) {
    throw new Error(`tarball for ${CLI_PACKAGE}@${version} does not match the registry integrity`);
  }
  return sha256Hex(bytes);
}

/** Formula text pointed at `version` / `sha256`. Throws if the formula has no npm tarball url + sha256 pair. */
export function updateFormula(text, version, sha256) {
  if (!STABLE_VERSION.test(version)) throw new Error(`not a stable version: ${version}`);
  if (!SHA256.test(sha256)) throw new Error("sha256 must be 64 lowercase hex characters");
  const urlMatch = TARBALL_URL_LINE.exec(text);
  if (!urlMatch) throw new Error("formula has no @tinycloud/cli npm tarball url line");
  const afterUrl = urlMatch.index + urlMatch[0].length;
  const shaMatch = SHA256_LINE.exec(text.slice(afterUrl));
  if (!shaMatch) throw new Error("formula has no sha256 line after its url");
  const shaStart = afterUrl + shaMatch.index;

  let out =
    text.slice(0, urlMatch.index) +
    `${urlMatch[1]}url "${tarballUrl(version)}"` +
    text.slice(afterUrl, shaStart) +
    `${shaMatch[1]}sha256 "${sha256}"` +
    text.slice(shaStart + shaMatch[0].length);
  out = out.replace(REVISION_LINE, "");
  return out;
}

async function main(argv) {
  const [command, ...rest] = argv;
  if (command === "version" && rest.length === 1) {
    const version = cliVersionFromLog(readFileSync(rest[0], "utf8"));
    if (version) process.stdout.write(`${version}\n`);
    return 0;
  }
  if (command === "sha256" && rest.length === 1) {
    process.stdout.write(`${await verifiedTarballSha256(rest[0])}\n`);
    return 0;
  }
  if (command === "update" && rest.length === 3) {
    const [formula, version, sha256] = rest;
    writeFileSync(formula, updateFormula(readFileSync(formula, "utf8"), version, sha256));
    return 0;
  }
  process.stderr.write(
    "usage: update-homebrew-cli-formula.mjs version <publish-log> | sha256 <version> | update <formula.rb> <version> <sha256>\n",
  );
  return 2;
}

if (process.argv[1] && fileURLToPath(import.meta.url) === process.argv[1]) {
  main(process.argv.slice(2)).then(
    (code) => process.exit(code),
    (error) => {
      process.stderr.write(`${error instanceof Error ? error.message : String(error)}\n`);
      process.exit(1);
    },
  );
}
