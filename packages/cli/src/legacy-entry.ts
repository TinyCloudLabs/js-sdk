/** Lazy entry for the non-startup CLI command graph and runtime helpers. */
export { registerTinyCloudCommands } from "./command-registry.js";
export { loadCommand } from "./command-summaries.js";
export { emitBanner } from "./output/banner.js";
export { handleError } from "./output/errors.js";
export { ProfileManager } from "./config/profiles.js";
export {
  autoUpdateCovers,
  autoUpdateOffReason,
  pendingSwitch,
  readGlobalConfig,
  startAutoUpdateIfDue,
  startBackgroundUpdate,
  takeAutoUpdateNotices,
} from "./lib/self-update.js";
