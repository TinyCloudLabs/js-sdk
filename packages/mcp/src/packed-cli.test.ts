import { afterEach, expect, test } from "bun:test";
import { mkdir, mkdtemp, rm, writeFile } from "node:fs/promises";
import { join } from "node:path";

const packageDirectory = new URL("..", import.meta.url).pathname;
const nodeBinary = process.env.NODE_BINARY ?? "node";
const fixtures: string[] = [];

afterEach(async () => {
  await Promise.all(fixtures.splice(0).map((fixture) =>
    rm(fixture, { recursive: true, force: true })
  ));
});

test("packed ESM and CJS CLI entrypoints print the metadata version directly", async () => {
  const metadata = await Bun.file(new URL("../package.json", import.meta.url)).json() as { version: string };
  for (const entrypoint of ["dist/cli.js", "dist/cli.cjs"]) {
    const result = Bun.spawnSync(["node", `${packageDirectory}/${entrypoint}`, "--version"]);
    expect(result.exitCode).toBe(0);
    expect(new TextDecoder().decode(result.stdout)).toBe(`${metadata.version}\n`);
    expect(new TextDecoder().decode(result.stderr)).toBe("");
  }
});

test("packed ESM and CJS resolve the exact nested operations catalog", async () => {
  const fixture = await mkdtemp(join(packageDirectory, ".packed-layout-"));
  fixtures.push(fixture);
  const mcpDirectory = join(fixture, "node_modules/@tinycloud/mcp");
  const operationsDirectory = new URL("../../operations", import.meta.url).pathname;
  const nestedOperations = join(mcpDirectory, "node_modules/@tinycloud/operations");
  const hoistedOperations = join(fixture, "node_modules/@tinycloud/operations");

  for (const [source, destination] of [
    [packageDirectory, mcpDirectory],
    [operationsDirectory, nestedOperations],
  ]) {
    await mkdir(destination, { recursive: true });
    const packed = Bun.spawnSync([
      "npm", "pack", "--ignore-scripts", "--json", "--pack-destination", fixture,
    ], { cwd: source });
    expect(packed.exitCode).toBe(0);
    const [{ filename }] = JSON.parse(new TextDecoder().decode(packed.stdout)) as Array<{ filename: string }>;
    const extracted = Bun.spawnSync([
      "tar", "-xzf", join(fixture, filename!), "--strip-components=1", "-C", destination,
    ]);
    expect(extracted.exitCode).toBe(0);
  }

  // A valid but empty hoisted catalog must never replace MCP's nested dependency.
  await mkdir(join(hoistedOperations, "generated"), { recursive: true });
  await writeFile(join(hoistedOperations, "package.json"), JSON.stringify({
    name: "@tinycloud/operations",
    type: "module",
    exports: { "./operations.json": "./generated/operations.json" },
  }));
  await writeFile(
    join(hoistedOperations, "generated/operations.json"),
    JSON.stringify({ stableErrors: [], operations: [] }),
  );
  const probe = join(fixture, "probe.mjs");
  await writeFile(probe, `
import { createRequire } from "node:module";
import { pathToFileURL } from "node:url";
const [format, modulePath] = process.argv.slice(2);
const loaded = format === "esm"
  ? await import(pathToFileURL(modulePath).href)
  : createRequire(import.meta.url)(modulePath);
const tools = [];
loaded.registerTinyCloudTools(
  { registerTool(name, definition) { tools.push({ name, title: definition.title }); } },
  { surface: "local", profile: "packed", explicitProfile: true, allowOwnerProfile: false },
  loaded.createJsonSchemaValidator(),
);
process.stdout.write(JSON.stringify(tools));
`);

  const expectedTools = [
    { name: "get_auth_status", title: "Get Auth Status" },
    { name: "request_read_scope", title: "Request Read Scope" },
    { name: "import_auth_grant", title: "Import Auth Grant" },
    { name: "list_account", title: "List Account" },
    { name: "list_kv", title: "List KV Keys" },
    { name: "get_kv", title: "Get KV Value" },
    { name: "put_kv", title: "Put KV Value" },
    { name: "delete_kv", title: "Delete KV Key" },
    { name: "read_page", title: "Read Paged Resource" },
    { name: "list_knowledge", title: "List App Knowledge" },
    { name: "read_knowledge", title: "Read App Knowledge" },
    { name: "query_sql", title: "Query SQL Database" },
    { name: "execute_sql", title: "Execute SQL Statement" },
    { name: "get_secret", title: "Get Secret" },
    { name: "check_secrets_status", title: "Check Secrets Status" },
    { name: "share_email", title: "Share via Email" },
    { name: "publish_share", title: "Publish Share" },
    { name: "open_share", title: "Open Shared Artifact" },
    { name: "manage_shares", title: "Manage Shares" },
    { name: "publish_feed_card", title: "Publish Feed Card" },
    { name: "list_feed_responses", title: "List Feed Responses" },
    { name: "record_feed_handling", title: "Record Feed Handling" },
    { name: "reply_feed_card", title: "Reply on Feed Card" },
  ];
  for (const format of ["esm", "cjs"] as const) {
    const result = Bun.spawnSync([
      nodeBinary, probe, format, join(mcpDirectory, `dist/tools.${format === "esm" ? "js" : "cjs"}`),
    ]);
    expect(new TextDecoder().decode(result.stderr)).toBe("");
    expect(result.exitCode).toBe(0);
    const tools = JSON.parse(new TextDecoder().decode(result.stdout));
    expect(tools).toEqual(expectedTools);
  }
}, 30_000);
