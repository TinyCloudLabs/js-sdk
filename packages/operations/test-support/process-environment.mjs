// libc setenv/unsetenv through bun:ffi, for test-support/private-test-home.mjs.
//
// Bun reads HOME once and keeps it for os.homedir(). Loading a source file of 4 KB or more reads it (for Bun's
// transpiler cache), so the preload and every module it imports statically stay under 4 KB
// (packages/cli/src/lib/test-home-isolation.test.ts checks this).

/** setenv/unsetenv from the C library, or null where it is not found. Both throw on a non-zero return. */
export async function loadProcessEnvironment() {
  if (process.platform !== "linux" && process.platform !== "darwin") return null;
  const { dlopen } = await import("bun:ffi");
  const candidates = process.platform === "darwin"
    ? ["libc.dylib", "/usr/lib/libSystem.B.dylib"]
    : ["libc.so.6", "libc.so", "libc.musl-x86_64.so.1", "libc.musl-aarch64.so.1"];
  for (const name of candidates) {
    let symbols;
    try {
      ({ symbols } = dlopen(name, {
        setenv: { args: ["buffer", "buffer", "i32"], returns: "i32" },
        unsetenv: { args: ["buffer"], returns: "i32" },
      }));
    } catch {
      continue;
    }
    // NUL-terminated copies, passed as buffers so each stays referenced until the call returns.
    const cString = (value) => Buffer.from(`${value}\0`, "utf8");
    return {
      set(key, value) {
        const keyBuffer = cString(key);
        const valueBuffer = cString(value);
        const status = symbols.setenv(keyBuffer, valueBuffer, 1);
        if (status !== 0) throw new Error(`setenv(${key}) returned ${status}.`);
      },
      unset(key) {
        const keyBuffer = cString(key);
        const status = symbols.unsetenv(keyBuffer);
        if (status !== 0) throw new Error(`unsetenv(${key}) returned ${status}.`);
      },
    };
  }
  return null;
}
