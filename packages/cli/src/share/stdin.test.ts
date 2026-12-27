import { expect, test } from "bun:test";
import { spawnSync } from "node:child_process";
import { closeSync, mkdtempSync, openSync, readSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";

const io = new URL("./io.ts", import.meta.url).href;
const readInput = `import { readBoundedStdin } from ${JSON.stringify(io)};
process.stdout.write(await readBoundedStdin());`;

test.each([
  ["binary data", Buffer.from([0x20, 0x00, 0xff, 0x0d, 0x0a])],
  ["multiple chunks", Buffer.alloc(128 * 1024 + 1, 0xab)],
  ["an empty file", Buffer.alloc(0)],
  ["a partly consumed file", Buffer.from("12345 then λ\r\n"), 5],
] as const)("reads %s from a redirected regular file without changing bytes", (_name, input, consumed = 0) => {
  const dir = mkdtempSync(join(tmpdir(), "tinycloud-stdin-"));
  const path = join(dir, "input");
  writeFileSync(path, input);
  const fd = openSync(path, "r");
  try {
    if (consumed > 0) {
      expect(readSync(fd, Buffer.alloc(consumed), 0, consumed, null)).toBe(consumed);
    }
    const expected = input.subarray(consumed);
    const child = spawnSync(process.execPath, ["-e", readInput], {
      stdio: [fd, "pipe", "pipe"],
      timeout: 5_000,
    });
    expect(child.status, child.stderr?.toString()).toBe(0);
    expect(child.stdout.length).toBe(expected.length);
    expect(child.stdout.equals(expected)).toBe(true);
  } finally {
    closeSync(fd);
    rmSync(dir, { recursive: true, force: true });
  }
});
