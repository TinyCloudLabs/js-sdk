// Regenerates src/lib/node-release.json, the SHA-256 pins for the node tarballs
// (and for the executable inside each) the CLI installs, from an upstream
// tinycloud-node release. It downloads and unpacks every archive, so it needs
// `xz` at a fixed location (see XZ_LOCATIONS) and about 45 MB of bandwidth.
//
//   bun scripts/generate-node-release.ts                    # pin the latest tinycloud-node release
//   bun scripts/generate-node-release.ts --version 1.22.0   # pin a given version
//   bun scripts/generate-node-release.ts --check            # CI: fail if the file disagrees with upstream
//   bun scripts/generate-node-release.ts --check --latest   # release: also fail if a newer node release exists
//
// Optional GITHUB_TOKEN raises the API rate limit; it is sent only to api.github.com.
// Optional NODE_RELEASE_CACHE_DIR keeps the release metadata, checksum file and archives of the
// pinned version on disk; with a warm cache a run makes no request to GitHub. Everything read from
// the cache is still compared with the pin and the archives are still checked against it.
import { readFile, writeFile } from "node:fs/promises";
import { setTimeout as sleep } from "node:timers/promises";
import { fileURLToPath } from "node:url";

import { NODE_RELEASE_REPO, parseNodeRelease } from "../src/lib/node-release.js";
import { measureNodeBinary } from "../src/lib/node-fetch.js";
import {
  buildNodeRelease,
  compareNodeVersions,
  serializeNodeRelease,
  versionFromReleaseTag,
  type UpstreamRelease,
} from "../src/lib/node-release-pin.js";
import { cachingFetch } from "../src/lib/release-cache-fetch.js";
import type { FetchLike } from "../src/lib/node-fetch.js";

const PIN_PATH = fileURLToPath(new URL("../src/lib/node-release.json", import.meta.url));
const ATTEMPTS = 3;
let upstreamFetch: FetchLike = (url, init) => fetch(url, init);

async function getText(url: string, accept: string): Promise<string> {
  const headers: Record<string, string> = { accept, "user-agent": "tinycloud-cli-node-release" };
  const token = process.env.GITHUB_TOKEN;
  if (token && new URL(url).hostname === "api.github.com") headers.authorization = `Bearer ${token}`;
  let lastError: unknown;
  for (let attempt = 1; attempt <= ATTEMPTS; attempt++) {
    if (attempt > 1) await sleep((attempt - 1) * 2_000);
    let response: Response;
    try {
      response = await upstreamFetch(url, { headers, signal: AbortSignal.timeout(30_000) });
    } catch (error) {
      lastError = error;
      continue;
    }
    if (response.ok) return await response.text();
    lastError = new Error(`GET ${url} -> ${response.status}`);
    // Only server errors and rate limiting can change on retry.
    if (response.status < 500 && response.status !== 403 && response.status !== 429) break;
  }
  throw lastError;
}

const REGENERATE = "bun run --cwd packages/cli generate:node-release";
const args = process.argv.slice(2);
const check = args.includes("--check");
const latestFlag = args.includes("--latest");
const versionFlag = args.indexOf("--version");
const requested = versionFlag === -1 ? undefined : args[versionFlag + 1];
if (args.some((arg, i) => arg !== "--check" && arg !== "--latest" && arg !== "--version" && i !== versionFlag + 1)) {
  console.error("usage: generate-node-release.ts [--version X.Y.Z] [--check [--latest]]");
  process.exit(2);
}
if (versionFlag !== -1 && !requested) {
  console.error("--version needs a value");
  process.exit(2);
}
if (latestFlag && (!check || requested)) {
  console.error("--latest goes with --check, without --version");
  process.exit(2);
}

/** Version of the newest published (not draft, not prerelease) tinycloud-node release. */
async function latestReleaseVersion(): Promise<string> {
  const latest = JSON.parse(
    await getText(`https://api.github.com/repos/${NODE_RELEASE_REPO}/releases/latest`, "application/vnd.github+json"),
  ) as { tag_name?: unknown };
  return versionFromReleaseTag(latest.tag_name);
}

const current = await readFile(PIN_PATH, "utf8").catch(() => undefined);
const pinned = current ? parseNodeRelease(JSON.parse(current)).recommended : undefined;
if (check && !pinned) {
  console.error("src/lib/node-release.json is missing or has no version");
  process.exit(1);
}
if (latestFlag && pinned) {
  const latest = await latestReleaseVersion();
  if (compareNodeVersions(pinned, latest) < 0) {
    console.error(`src/lib/node-release.json pins tinycloud-node v${pinned}, and v${latest} is the latest release.`);
    console.error(`Run \`${REGENERATE}\` and commit the result.`);
    process.exit(1);
  }
}
const version = requested ?? (check ? pinned : await latestReleaseVersion());
if (!version) {
  console.error("no version to pin; pass --version X.Y.Z");
  process.exit(2);
}

const base = `https://github.com/${NODE_RELEASE_REPO}/releases/download/v${version}`;
const cacheDir = process.env.NODE_RELEASE_CACHE_DIR;
if (cacheDir) {
  const cached = [`${base}/`, `https://api.github.com/repos/${NODE_RELEASE_REPO}/releases/tags/v${version}`];
  upstreamFetch = cachingFetch({ dir: cacheDir, shouldCache: (url) => cached.some((prefix) => url.startsWith(prefix)) });
}
const release = JSON.parse(
  await getText(`https://api.github.com/repos/${NODE_RELEASE_REPO}/releases/tags/v${version}`, "application/vnd.github+json"),
) as UpstreamRelease;
const sumText = await getText(`${base}/sha256.sum`, "text/plain");
const expected = serializeNodeRelease(
  await buildNodeRelease(version, release, sumText, (archive) => measureNodeBinary({ artifact: archive, fetchImpl: upstreamFetch })),
);

if (check) {
  if (current !== expected) {
    console.error(`src/lib/node-release.json does not match upstream tinycloud-node v${version}.`);
    console.error(`Run \`${REGENERATE} -- --version ${version}\` and commit the result.`);
    process.exit(1);
  }
  console.log(`node-release.json matches upstream tinycloud-node v${version}${latestFlag ? ", the latest release" : ""}`);
} else {
  await writeFile(PIN_PATH, expected);
  console.log(`wrote src/lib/node-release.json for tinycloud-node v${version}`);
}
