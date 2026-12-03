// Prints the hosted MCP's five OpenKey requester DIDs, one `label did` line each, for the TC_MCP_STATE_SECRET in the
// environment. Nothing else is printed: not the secret, not a seed, not a private key, not a path. It is the same
// derivation as packages/mcp/src/requester-keys.ts (a test holds the two equal), written with node:crypto only so the
// workflow needs no install. It trims the secret as the server does (http-cli.ts requiredString).
import { createHmac, createPrivateKey, createPublicKey } from "node:crypto";

const LABELS = ["hosted", "chatgpt", "claude", "grok", "muse"];
const PKCS8_ED25519_PREFIX = Buffer.from("302e020100300506032b657004220420", "hex");
const BASE58 = "123456789ABCDEFGHJKLMNPQRSTUVWXYZabcdefghijkmnopqrstuvwxyz";

function base58(bytes) {
  let n = BigInt(`0x${bytes.toString("hex")}`);
  let out = "";
  while (n > 0n) {
    out = BASE58[Number(n % 58n)] + out;
    n /= 58n;
  }
  for (const byte of bytes) {
    if (byte !== 0) break;
    out = `1${out}`;
  }
  return out;
}

const secret = process.env.TC_MCP_STATE_SECRET?.trim();
if (secret === undefined || Buffer.byteLength(secret) < 32) {
  console.error("TC_MCP_STATE_SECRET must be set and contain at least 32 bytes.");
  process.exit(1);
}

const lines = LABELS.map((label) => {
  const seed = createHmac("sha256", secret).update(`openkey-requester:v1:${label}`).digest();
  const key = createPrivateKey({ key: Buffer.concat([PKCS8_ED25519_PREFIX, seed]), format: "der", type: "pkcs8" });
  const publicKey = Buffer.from(createPublicKey(key).export({ format: "jwk" }).x, "base64url");
  return `${label} did:key:z${base58(Buffer.concat([Buffer.from([0xed, 0x01]), publicKey]))}`;
});
process.stdout.write(`${lines.join("\n")}\n`);
