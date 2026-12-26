import { describe, expect, test } from "bun:test";
import { mkdtempSync, realpathSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { describeStateFolderError } from "./state-permission.js";

// TC-3278: the owner name comes from the passwd file, so a control character in it must not split the one-line
// error into two lines.
describe("names in the folder-not-writable error", () => {
  test.skipIf(process.platform === "win32")("a control character in the owner name is replaced, so the error stays one line", () => {
    const folder = realpathSync(mkdtempSync(join(tmpdir(), "tc-state-owner-")));
    try {
      // A caller who does not own the directory cannot chmod it, even if it is writable.
      const error = Object.assign(new Error("EPERM: injected"), { code: "EPERM", syscall: "chmod", path: folder });
      const result = describeStateFolderError(error, {
        configDir: folder, platform: "linux", uid: -1, ownerOf: () => "other\nforged line",
      });
      expect(result?.message).toContain(`its folder ${folder} (EPERM): it belongs to another user (owner other?forged line, mode `);
      expect(result?.message).not.toMatch(/[\u0000-\u001f\u007f]/);
    } finally {
      rmSync(folder, { recursive: true, force: true });
    }
  });
});
