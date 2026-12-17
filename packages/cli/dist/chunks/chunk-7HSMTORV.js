// src/lib/registry-verdict-cache.ts
import { setTimeout } from "timers/promises";
import { createRegistryVerdictCache } from "@tinycloud/sdk-core/registry-verdict-cache";
function createCliRegistryVerdictCache(sleep = setTimeout) {
  const cache = createRegistryVerdictCache();
  return {
    get(scope, lookup) {
      return cache.get(scope, async () => {
        for (let attempt = 0; ; attempt++) {
          try {
            const verdict = await lookup();
            if (attempt === 2 || verdict.status !== "unregistered" || !verdict.offline) return verdict;
          } catch (error) {
            const failure = error;
            if (attempt === 2 || failure?.code !== "registry_unavailable" || failure.meta?.reason !== "no-saved-settings") throw error;
          }
          await sleep(attempt === 0 ? 250 : 750);
        }
      });
    },
    invalidate(registryUrl, subject) {
      cache.invalidate(registryUrl, subject);
    },
    clear() {
      cache.clear();
    }
  };
}
var cliRegistryVerdictCache = createCliRegistryVerdictCache();

export {
  cliRegistryVerdictCache
};
//# sourceMappingURL=chunk-7HSMTORV.js.map