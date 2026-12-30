import { mkdir, mkdtemp, readdir, rm } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join, resolve } from "node:path";
import { assertPrivateTestEnvironment } from "../../operations/test-support/private-home.mjs";

const selectedFiles = process.argv.slice(2);
const testFiles = selectedFiles.length > 0
  ? selectedFiles.map((file) => resolve(file)).sort()
  : (await collectTestFiles(join(process.cwd(), "src"))).sort();
if (testFiles.length === 0) throw new Error("MCP test runner found no test files.");

const bootstrap = new URL("../../operations/test-support/test-bootstrap.mjs", import.meta.url).pathname;

for (const testFile of testFiles) {
  const home = await mkdtemp(join(tmpdir(), "tinycloud-mcp-runner-"));
  const runtimeDir = join(home, ".run");
  await mkdir(runtimeDir, { recursive: true, mode: 0o700 });
  const env: Record<string, string | undefined> = {
    ...process.env,
    HOME: home,
    TC_HOME: home,
    USERPROFILE: home,
    XDG_CONFIG_HOME: join(home, ".config"),
    XDG_DATA_HOME: join(home, ".local/share"),
    XDG_STATE_HOME: join(home, ".local/state"),
    XDG_CACHE_HOME: join(home, ".cache"),
    XDG_RUNTIME_DIR: runtimeDir,
  };
  delete env.DBUS_SESSION_BUS_ADDRESS;
  delete env.COURIER_HOME;
  delete env.COURIER_MLS_HOME;
  assertPrivateTestEnvironment(env);
  let exitCode: number;
  try {
    const child = Bun.spawn([process.execPath, "test", "--preload", bootstrap, testFile], {
      env,
      stdin: "inherit",
      stdout: "inherit",
      stderr: "inherit",
    });
    exitCode = await child.exited;
  } finally {
    await rm(home, { recursive: true, force: true });
  }
  if (exitCode !== 0) process.exit(exitCode);
}

async function collectTestFiles(directory: string): Promise<string[]> {
  const files: string[] = [];
  for (const entry of await readdir(directory, { withFileTypes: true })) {
    const path = join(directory, entry.name);
    if (entry.isDirectory()) files.push(...await collectTestFiles(path));
    else if (entry.isFile() && entry.name.endsWith(".test.ts")) files.push(path);
  }
  return files;
}
