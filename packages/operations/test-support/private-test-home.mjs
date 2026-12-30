// Preloaded by package bunfig.toml files into every `bun test` started from a package directory. Runs started from the
// repository root get their home from .github/scripts/run-private-tests.sh instead; this file makes a bare package run
// just as private.
//
// - Without a private HOME and TC_HOME already in place, the run gets its own disposable home, removed on process exit
//   (after both passing and failing runs), so no test reads or writes ~/.tinycloud, ~/.courier, node files, or units.
// - The user service manager is out of reach: DBUS_SESSION_BUS_ADDRESS is unset and XDG_RUNTIME_DIR is inside the test
//   home, so `systemctl --user` reaches no running service manager.
// - Values are set in the process environment as well as `process.env` (./process-environment.mjs) so Bun's os.homedir()
//   returns the test home too. Keep this file and its static imports under 4 KB so Bun does not cache HOME first.
import { afterAll } from "bun:test";
import { mkdirSync, mkdtempSync, rmSync } from "node:fs";
import { homedir, tmpdir } from "node:os";
import { join, resolve } from "node:path";
import { assertPrivateTestEnvironment } from "./private-home.mjs";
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
  home = mkdtempSync(join(tmpdir(), "tinycloud-tests-"));
  tcHome = home;
  const created = home;
  let cleaned = false;
  const cleanup = () => {
    if (cleaned) return;
    cleaned = true;
    rmSync(created, { recursive: true, force: true });
  };
  // `afterAll` runs once after the run's last test file (pass or fail); `exit` catches pre-test exits.
  afterAll(cleanup);
  process.on("exit", cleanup);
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
const removed = ["DBUS_SESSION_BUS_ADDRESS", "COURIER_HOME", "COURIER_MLS_HOME"];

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

await import("./test-bootstrap.mjs");
