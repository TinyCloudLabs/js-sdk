// The optional erase operator key (a public key) through the MCP deploy environment: pinned, absent and malformed.
import { spawnSync } from "node:child_process";
import { mkdtemp, readFile, readdir, rm } from "node:fs/promises";
import { tmpdir } from "node:os";
import { dirname, join, resolve } from "node:path";
import { fileURLToPath } from "node:url";

const root = resolve(dirname(fileURLToPath(import.meta.url)), "../..");
const helper = join(root, ".github/scripts/mcp-deploy-env.sh");
const fail = (message) => {
  console.error(`MCP erase key env regression failed: ${message}`);
  process.exit(1);
};
const run = (script, env) => spawnSync("bash", ["-c", script], { encoding: "utf8", env: { PATH: process.env.PATH, ...env } });

const blob = Buffer.concat([Buffer.from([0, 0, 0, 11]), Buffer.from("ssh-ed25519"), Buffer.from([0, 0, 0, 32]), Buffer.alloc(32, 7)]).toString("base64");
const pinned = `ssh-ed25519 ${blob} operator@example`;
const required = {
  TINYCLOUD_MCP_IMAGE: "ghcr.io/tinycloudlabs/tinycloud-mcp:0.0.0",
  CLOUDFLARE_API_TOKEN: "a".repeat(24),
  TC_MCP_STATE_SECRET: "s".repeat(32),
  TC_MCP_INTROSPECTION_CLIENT_ID: "client",
  TC_MCP_INTROSPECTION_CLIENT_SECRET: "b".repeat(24),
  TC_MCP_NATIVE_SERVICE_CREDENTIAL: "d".repeat(40),
  CERTBOT_EMAIL: "ops@tinycloud.xyz",
};
const dir = await mkdtemp(join(tmpdir(), "mcp-erase-key-env-"));
try {
  const script = `set -euo pipefail; source "${helper}"; write_mcp_deploy_env_file; trap - EXIT; printf '%s\\n' "$MCP_DEPLOY_ENV_FILE"`;
  const env = { ...required, RUNNER_TEMP: dir };

  const pinnedRun = run(script, { ...env, TC_MCP_ERASE_OPERATOR_KEY: pinned });
  if (pinnedRun.status !== 0) fail("a valid key blocked the deploy environment file.");
  const file = pinnedRun.stdout.trim().split("\n").at(-1);
  if (!(await readFile(file, "utf8")).split("\n").includes(`TC_MCP_ERASE_OPERATOR_KEY='${pinned}'`)) fail("a valid key was not written to the environment file.");
  await rm(file, { force: true });

  for (const blank of [undefined, ""]) {
    const absent = run(script, { ...env, ...(blank === undefined ? {} : { TC_MCP_ERASE_OPERATOR_KEY: blank }) });
    if (absent.status !== 0) fail("an absent key blocked the deploy.");
    const absentFile = absent.stdout.trim().split("\n").at(-1);
    if ((await readFile(absentFile, "utf8")).includes("TC_MCP_ERASE_OPERATOR_KEY")) fail("an absent key was written to the environment file.");
    await rm(absentFile, { force: true });
  }

  for (const bad of [
    "not a key", `ssh-rsa ${blob}`, `ssh-ed25519 ${blob.slice(1)}`, `${pinned}\nssh-ed25519 ${blob}`, `${pinned}\rX=1`, " ",
    `ssh-ed25519 ${blob.replace(/.$/, "")}`,
  ]) {
    const refused = run(script, { ...env, TC_MCP_ERASE_OPERATOR_KEY: bad });
    if (refused.status === 0 || (await readdir(dir)).length !== 0) fail("a malformed key was accepted or left a partial file.");
    if (refused.stdout.includes(blob) || refused.stderr.includes(blob)) fail("a malformed key was echoed.");
  }

  const { extraEnvKeys, missingRequiredEnvKeys } = await import("./mcp-sync-allowed-envs.mjs");
  if (extraEnvKeys(["TC_MCP_ERASE_OPERATOR_KEY"]).length !== 0) fail("the allowlist check treats the key as an extra name.");
  if (missingRequiredEnvKeys(Object.keys(required)).length !== 0) fail("the allowlist helper requires the optional key.");

  const compose = await readFile(join(root, "packages/mcp/docker-compose.phala.yml"), "utf8");
  if (!/^ {6}- TC_MCP_ERASE_OPERATOR_KEY$/m.test(compose)) fail("the compose file does not pass the key through.");
  const workflow = await readFile(join(root, ".github/workflows/mcp-image.yml"), "utf8");
  if (!workflow.includes("TC_MCP_ERASE_OPERATOR_KEY: ${{ vars.TC_MCP_ERASE_OPERATOR_KEY }}")) fail("the deploy job does not read the repository variable.");
  if (/secrets\.TC_MCP_ERASE_OPERATOR_KEY/.test(workflow)) fail("the key is read as a secret.");
  console.log("MCP erase key env regression passed: pinned key written, absent and blank omitted, malformed refused without echo or partial file, allowlist optional, compose pass-through, variable (not secret).");
} finally {
  await rm(dir, { recursive: true, force: true });
}
