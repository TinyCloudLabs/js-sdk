import {
  PRIVATE_FILE_MODE
} from "./chunk-VE74FHND.js";
import {
  CLIError
} from "./chunk-CGKZ3QXJ.js";
import {
  ExitCode
} from "./chunk-QMWSDNPC.js";

// src/lib/private-output.ts
import { randomUUID } from "crypto";
import { lstat, open, rename, rm } from "fs/promises";
import { basename, dirname, join } from "path";
async function validatePrivateOutput(path, label = "output") {
  try {
    const destination = await lstat(path);
    if (!destination.isFile()) {
      throw new CLIError("INVALID_ARGUMENT", `${label} "${path}" must be a regular file, not a symlink, directory, or device.`, ExitCode.USAGE_ERROR);
    }
  } catch (error) {
    if (error?.code !== "ENOENT") throw error;
  }
  try {
    const parent = await lstat(dirname(path));
    if (!parent.isDirectory()) {
      throw new CLIError("INVALID_ARGUMENT", `${label} "${path}" requires an existing directory parent.`, ExitCode.USAGE_ERROR);
    }
  } catch (error) {
    if (error?.code !== "ENOENT") throw error;
    throw new CLIError("INVALID_ARGUMENT", `${label} "${path}" requires an existing directory parent.`, ExitCode.USAGE_ERROR);
  }
}
async function writePrivateOutput(path, value, label = "output") {
  await validatePrivateOutput(path, label);
  const parentPath = dirname(path);
  const temp = join(parentPath, `.${basename(path)}.${randomUUID()}.tmp`);
  let created = false;
  try {
    const handle = await open(temp, "wx", PRIVATE_FILE_MODE);
    created = true;
    try {
      await handle.writeFile(value);
      await handle.sync();
    } finally {
      await handle.close();
    }
    await rename(temp, path);
  } catch (error) {
    if (created) await rm(temp, { force: true }).catch(() => void 0);
    const code = error instanceof Error && "code" in error && typeof error.code === "string" ? ` (${error.code})` : "";
    throw new CLIError("ERROR", `Could not write ${label.toLowerCase()} "${path}"${code}.`, ExitCode.ERROR);
  }
  try {
    const parent = await open(parentPath, "r");
    try {
      await parent.sync();
    } finally {
      await parent.close();
    }
  } catch {
  }
}

export {
  validatePrivateOutput,
  writePrivateOutput
};
//# sourceMappingURL=chunk-TPDTWOJJ.js.map