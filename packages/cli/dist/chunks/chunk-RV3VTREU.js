// src/config/storage.ts
import { constants as fsConstants } from "fs";
import { randomUUID } from "crypto";
import { readFile, writeFile, stat, mkdir, rm, readdir, rename, open } from "fs/promises";
import { basename, dirname, join } from "path";
async function readJson(filePath) {
  try {
    const data = await readFile(filePath, "utf-8");
    return JSON.parse(data);
  } catch (err) {
    if (err.code === "ENOENT") {
      return null;
    }
    throw err;
  }
}
var PRIVATE_FILE_MODE = 384;
var PRIVATE_DIR_MODE = 448;
function withPath(error, path) {
  return error instanceof Error && !("path" in error && error.path) ? Object.assign(error, { path }) : error;
}
async function writeJson(filePath, data) {
  const directory = dirname(filePath);
  const tempPath = join(directory, `.${basename(filePath)}.${process.pid}.${randomUUID()}.tmp`);
  await mkdir(directory, { recursive: true, mode: PRIVATE_DIR_MODE });
  try {
    await writeFile(tempPath, JSON.stringify(data, null, 2) + "\n", { encoding: "utf-8", mode: PRIVATE_FILE_MODE });
    await rename(tempPath, filePath);
  } catch (err) {
    await rm(tempPath, { force: true }).catch(() => void 0);
    throw withPath(err, filePath);
  }
}
async function writeJsonDurable(filePath, data) {
  const directory = dirname(filePath);
  const tempPath = join(directory, `.${basename(filePath)}.${process.pid}.${randomUUID()}.tmp`);
  await mkdir(directory, { recursive: true, mode: PRIVATE_DIR_MODE });
  try {
    const file = await open(tempPath, "wx", PRIVATE_FILE_MODE);
    try {
      await file.writeFile(JSON.stringify(data, null, 2) + "\n", "utf8");
      await file.sync();
    } finally {
      await file.close();
    }
    await rename(tempPath, filePath);
    const parent = await open(directory, "r");
    try {
      await parent.sync();
    } finally {
      await parent.close();
    }
  } catch (error) {
    await rm(tempPath, { force: true }).catch(() => void 0);
    throw withPath(error, filePath);
  }
}
async function syncAuthCredentialFiles(directory) {
  for (const name of ["key.json", "session.json"]) {
    const handle = await open(join(directory, name), fsConstants.O_RDONLY | fsConstants.O_NOFOLLOW);
    try {
      if (!(await handle.stat()).isFile()) throw new Error(`${name} is not a regular credential file.`);
      await handle.sync();
    } finally {
      await handle.close();
    }
  }
  const parent = await open(directory, "r");
  try {
    await parent.sync();
  } finally {
    await parent.close();
  }
}
async function fileExists(filePath) {
  try {
    await stat(filePath);
    return true;
  } catch (err) {
    if (err.code === "ENOENT") {
      return false;
    }
    throw err;
  }
}
async function ensureDir(dirPath) {
  await mkdir(dirPath, { recursive: true, mode: PRIVATE_DIR_MODE });
}
async function listDirs(dirPath) {
  try {
    const entries = await readdir(dirPath, { withFileTypes: true });
    return entries.filter((e) => e.isDirectory()).map((e) => e.name);
  } catch (err) {
    if (err.code === "ENOENT") {
      return [];
    }
    throw err;
  }
}

export {
  readJson,
  PRIVATE_FILE_MODE,
  PRIVATE_DIR_MODE,
  writeJson,
  writeJsonDurable,
  syncAuthCredentialFiles,
  fileExists,
  ensureDir,
  listDirs
};
//# sourceMappingURL=chunk-RV3VTREU.js.map