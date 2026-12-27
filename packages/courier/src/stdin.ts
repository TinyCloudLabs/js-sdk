import { fstatSync, read } from 'node:fs';

/** Read fd 0 directly for files: Bun's stdin async iterator can skip their bytes. */
export async function* stdinChunks(): AsyncGenerator<Buffer> {
  if (fstatSync(0).isFile()) {
    // A null position uses the inherited offset; Bun 1.2's file stream starts at byte zero.
    for (;;) {
      const buffer = Buffer.allocUnsafe(64 * 1024);
      const bytesRead = await new Promise<number>((resolve, reject) => {
        read(0, buffer, 0, buffer.length, null, (error, bytesRead) => {
          if (error) reject(error);
          else resolve(bytesRead);
        });
      });
      if (bytesRead === 0) return;
      yield buffer.subarray(0, bytesRead);
    }
  }

  for await (const chunk of process.stdin) {
    yield typeof chunk === 'string' ? Buffer.from(chunk) : chunk;
  }
}

export async function readStdin(): Promise<Buffer> {
  const chunks: Buffer[] = [];
  for await (const chunk of stdinChunks()) chunks.push(chunk);
  return chunks.length === 1 ? chunks[0]! : Buffer.concat(chunks);
}
