import {
  shouldOutputJson,
  theme
} from "./chunk-3RSXBCGK.js";

// src/lib/browser.ts
import open from "open";
var LAUNCH_CHECK_MS = 1e3;
async function tryOpenBrowser(url) {
  let launcher;
  try {
    launcher = await open(url);
  } catch {
    return false;
  }
  return new Promise((resolve) => {
    const timer = setTimeout(() => resolve(true), LAUNCH_CHECK_MS);
    launcher.once("error", () => {
      clearTimeout(timer);
      resolve(false);
    });
    launcher.once("exit", (code) => {
      clearTimeout(timer);
      resolve(code === 0);
    });
  });
}
function warnBrowserNotOpened() {
  process.stderr.write(shouldOutputJson() ? `${JSON.stringify({ warnings: [{ code: "BROWSER_OPEN_FAILED", reason: "open_failed" }] })}
` : `${theme.warn("!")} Could not open a browser. Open the URL above yourself.
`);
}

export {
  tryOpenBrowser,
  warnBrowserNotOpened
};
//# sourceMappingURL=chunk-N5HHSLV2.js.map