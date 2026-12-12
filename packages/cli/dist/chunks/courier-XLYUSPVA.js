import {
  assertCleanValue
} from "./chunk-LUWLI6RU.js";
import "./chunk-CGKZ3QXJ.js";
import {
  safeInline
} from "./chunk-QMWSDNPC.js";
import "./chunk-W7NC74ZX.js";

// src/watch/sources/courier.ts
import { existsSync, lstatSync } from "fs";
import { homedir } from "os";
import { join, resolve } from "path";

// src/lib/courier-loader.ts
function courierEntrySpecifier(here = import.meta.url) {
  return here.endsWith(".ts") ? new URL("../courier-entry.ts", here).href : new URL(/\/chunks\/[^/]+$/.test(here) ? "../courier-entry.js" : "./courier-entry.js", here).href;
}
async function loadCourierEntry() {
  const load = new Function("specifier", "return import(specifier)");
  return load(courierEntrySpecifier(import.meta.url));
}

// src/watch/sources/courier.ts
function resolveCourierHomeDir(courierHome, env = process.env) {
  if (courierHome !== void 0) {
    const trimmed = assertCleanValue(courierHome, "--courier-home").trim();
    return trimmed.length > 0 ? resolve(trimmed) : null;
  }
  const fromEnv = env.COURIER_HOME?.trim();
  if (fromEnv) {
    return resolve(assertCleanValue(fromEnv, "COURIER_HOME"));
  }
  const home = env.HOME?.trim() || homedir();
  return home ? resolve(join(home, ".courier")) : null;
}
function defaultCourierConfigured(courierHome) {
  try {
    const profileFile = join(courierHome, "profile.json");
    if (!existsSync(profileFile)) return false;
    const info = lstatSync(profileFile);
    return !info.isSymbolicLink() && info.isFile();
  } catch {
    return false;
  }
}
function createCourierWatchSource(options = {}) {
  const env = options.env ?? process.env;
  const checkConfigured = options.isConfiguredImpl ?? defaultCourierConfigured;
  return {
    name: "courier",
    async preflight() {
      const home = resolveCourierHomeDir(options.courierHome, env);
      if (!home || !checkConfigured(home)) {
        return {
          configured: false,
          reason: `Courier profile is not configured${home ? ` at ${home}` : ""}. Initialize Courier with \`tinycloud courier init\` or pass --courier-home <dir>.`
        };
      }
      return { configured: true, summary: "courier" };
    },
    async start(ctx) {
      const home = resolveCourierHomeDir(options.courierHome, env);
      if (!home) {
        throw new Error("Courier home directory is not configured");
      }
      const watchImpl = options.watchCourierImpl ?? (await loadCourierEntry()).watchCourierEvents;
      await watchImpl({
        courierHome: home,
        once: ctx.once,
        signal: ctx.signal,
        onWarning: (line) => ctx.onWarning(safeInline(line)),
        onEvent: async (ev) => {
          const safePeer = safeInline(ev.peer);
          await ctx.emit({
            id: `courier:${safePeer}:${ev.thread}:${ev.eventId}`,
            type: ev.type,
            data: {
              kind: ev.kind,
              peer: safePeer,
              thread: ev.thread,
              count: ev.count,
              eventId: ev.eventId
            }
          });
        }
      });
    }
  };
}
export {
  createCourierWatchSource,
  resolveCourierHomeDir
};
//# sourceMappingURL=courier-XLYUSPVA.js.map