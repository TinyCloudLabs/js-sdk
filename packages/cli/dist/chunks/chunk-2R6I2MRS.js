// ../courier/dist/stdin.js
import { fstatSync, read } from "fs";
async function* stdinChunks() {
  if (fstatSync(0).isFile()) {
    for (; ; ) {
      const buffer = Buffer.allocUnsafe(64 * 1024);
      const bytesRead = await new Promise((resolve, reject) => {
        read(0, buffer, 0, buffer.length, null, (error, bytesRead2) => {
          if (error)
            reject(error);
          else
            resolve(bytesRead2);
        });
      });
      if (bytesRead === 0)
        return;
      yield buffer.subarray(0, bytesRead);
    }
  }
  for await (const chunk of process.stdin) {
    yield typeof chunk === "string" ? Buffer.from(chunk) : chunk;
  }
}
async function readStdin() {
  const chunks = [];
  for await (const chunk of stdinChunks())
    chunks.push(chunk);
  return chunks.length === 1 ? chunks[0] : Buffer.concat(chunks);
}

export {
  stdinChunks,
  readStdin
};
//# sourceMappingURL=chunk-2R6I2MRS.js.map