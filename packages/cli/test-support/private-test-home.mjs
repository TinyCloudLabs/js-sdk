// Preloaded by packages/cli/bunfig.toml into every `bun test` started from this package. Runs started from the
// repository root get their home from .github/scripts/run-private-tests.sh instead; this file makes a run started here
// just as private.
//
// - Without a private HOME and TC_HOME already in place, the run gets its own disposable home, removed after the run's
//   last test file, so no test reads or writes the account's ~/.tinycloud, its node files or its service units.
// - The user service manager is out of reach: there is no session bus address and XDG_RUNTIME_DIR is inside the test
//   home, so `systemctl --user` reaches no running service manager and cannot stop, start or replace the account's node.
// - The values are set in the process environment as well as in `process.env` (./process-environment.mjs): Bun's
//   os.homedir() reads the process environment, so it returns the test home too. Bun 1.3 gives synchronous child
//   processes the environment the run started with unless `env` is passed, so CLI code passes `env: process.env`
//   (src/lib/test-home-isolation.test.ts).
// - The shared test bootstrap then refuses the real home, and arms the production origin guard, before any test loads.
import { afterAll } from "bun:test";
import { mkdirSync, mkdtempSync, rmSync } from "node:fs";
import { homedir, tmpdir } from "node:os";
import { join, resolve } from "node:path";
import { assertPrivateTestEnvironment } from "../../operations/test-support/private-home.mjs";
import { loadProcessEnvironment } from "./process-environment.mjs";

function hasPrivateHome() {
  try {
    assertPrivateTestEnvironment();
    return true;
  } catch {
    return false;
  }
}

let home = process.env.HOME;
let tcHome = process.env.TC_HOME;
if (!hasPrivateHome()) {
  home = mkdtempSync(join(tmpdir(), "tinycloud-cli-tests-"));
  tcHome = home;
  const created = home;
  // Runs once, after the last test file of the run.
  afterAll(() => rmSync(created, { recursive: true, force: true }));
}

const runtimeDir = join(home, ".run");
mkdirSync(runtimeDir, { recursive: true, mode: 0o700 });
const values = {
  HOME: home,
  TC_HOME: tcHome,
  USERPROFILE: home,
  XDG_CONFIG_HOME: join(home, ".config"),
  XDG_DATA_HOME: join(home, ".local/share"),
  XDG_STATE_HOME: join(home, ".local/state"),
  XDG_CACHE_HOME: join(home, ".cache"),
  XDG_RUNTIME_DIR: runtimeDir,
};
const removed = ["DBUS_SESSION_BUS_ADDRESS"];

const environment = await loadProcessEnvironment();
for (const [key, value] of Object.entries(values)) {
  process.env[key] = value;
  environment?.set(key, value);
}
for (const key of removed) {
  delete process.env[key];
  environment?.unset(key);
}

if (resolve(homedir()) !== resolve(home)) {
  throw new Error(
    `os.homedir() is ${homedir()}, not the test home. Run the tests through .github/scripts/run-private-tests.sh.`,
  );
}

await import("../../operations/test-support/test-bootstrap.mjs");
