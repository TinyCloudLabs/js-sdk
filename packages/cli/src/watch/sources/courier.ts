import { existsSync, lstatSync } from "node:fs";
import { homedir } from "node:os";
import { join, resolve } from "node:path";
import type { CourierWatchEvent, WatchCourierEventsOptions } from "../../courier-entry.js";
import { loadCourierEntry } from "../../lib/courier-loader.js";
import { assertCleanValue } from "../../lib/watch-service.js";
import { safeInline } from "../../output/safe-text.js";
import type { WatchSource, WatchSourceRunContext } from "../types.js";

export interface CreateCourierWatchSourceOptions {
  readonly courierHome?: string;
  readonly env?: Readonly<Record<string, string | undefined>>;
  readonly isConfiguredImpl?: (courierHome: string) => boolean;
  readonly watchCourierImpl?: (options: WatchCourierEventsOptions) => Promise<void>;
}

export function resolveCourierHomeDir(
  courierHome?: string,
  env: Readonly<Record<string, string | undefined>> = process.env,
): string | null {
  if (courierHome !== undefined) {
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

function defaultCourierConfigured(courierHome: string): boolean {
  try {
    const profileFile = join(courierHome, "profile.json");
    if (!existsSync(profileFile)) return false;
    const info = lstatSync(profileFile);
    return !info.isSymbolicLink() && info.isFile();
  } catch {
    return false;
  }
}

/**
 * Isolated Courier watch adapter (`$COURIER_HOME` / `~/.courier` or `--courier-home`).
 * Lazily loads `@tinycloud/courier` in programmatic event-emitter mode (suppressing nested
 * agent wake spawns), never merges `$TC_HOME` credentials, and emits strict allowlisted metadata only.
 */
export function createCourierWatchSource(options: CreateCourierWatchSourceOptions = {}): WatchSource {
  const env = options.env ?? process.env;
  const checkConfigured = options.isConfiguredImpl ?? defaultCourierConfigured;

  return {
    name: "courier",
    async preflight() {
      const home = resolveCourierHomeDir(options.courierHome, env);
      if (!home || !checkConfigured(home)) {
        return {
          configured: false,
          reason: `Courier profile is not configured${home ? ` at ${home}` : ""}. Initialize Courier with \`tinycloud courier init\` or pass --courier-home <dir>.`,
        };
      }
      return { configured: true, summary: "courier" };
    },
    async start(ctx: WatchSourceRunContext) {
      const home = resolveCourierHomeDir(options.courierHome, env);
      if (!home) {
        throw new Error("Courier home directory is not configured");
      }
      const watchImpl = options.watchCourierImpl
        ?? (await loadCourierEntry()).watchCourierEvents;

      await watchImpl({
        courierHome: home,
        once: ctx.once,
        signal: ctx.signal,
        onWarning: (line) => ctx.onWarning(safeInline(line)),
        onEvent: async (ev: CourierWatchEvent) => {
          const safePeer = safeInline(ev.peer);
          // Strict metadata-only projection: never forward message bodies, delegations, or signatures.
          await ctx.emit({
            id: `courier:${safePeer}:${ev.thread}:${ev.eventId}`,
            type: ev.type,
            data: {
              kind: ev.kind,
              peer: safePeer,
              thread: ev.thread,
              count: ev.count,
              eventId: ev.eventId,
            },
          });
        },
      });
    },
  };
}
