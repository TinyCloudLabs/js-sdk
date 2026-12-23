/**
 * Sign-In with Ethereum (EIP-4361) message object.
 *
 * Drop-in replacement for the `siwe` package's `SiweMessage`. That package loads `ethers` at import
 * time (about 150 ms of Node startup and the whole `ethers` library in browser bundles) only to
 * verify signatures. Parsing and validation use the built-in browser-native EIP-4361 parser
 * (`./siwe-parser`) with no Node `Buffer` dependency, and `toMessage()` is the same template, so
 * parsed fields and prepared messages are byte-identical (see `siwe.test.ts`). `verify()` recovers
 * EIP-191 signers with `@noble/curves`.
 */
import { parseSiweMessage, parseIntegerNumber } from "./siwe-parser";
import { keccak_256 } from "@noble/hashes/sha3";
import { secp256k1 } from "@noble/curves/secp256k1";
import { bytesToHex, recoverMessageAddress, type Hex } from "./evm";

const NONCE_ALPHABET = "ABCDEFGHIJKLMNOPQRSTUVWXYZabcdefghijklmnopqrstuvwxyz0123456789";
// 96 bits of entropy over a 62-character alphabet, as `siwe`'s generateNonce().
const NONCE_LENGTH = Math.ceil(96 / Math.log2(NONCE_ALPHABET.length));

/** A random alphanumeric nonce with 96 bits of entropy. */
export function generateNonce(): string {
  let nonce = "";
  const limit = 256 - (256 % NONCE_ALPHABET.length);
  while (nonce.length < NONCE_LENGTH) {
    for (const byte of crypto.getRandomValues(new Uint8Array(NONCE_LENGTH * 2))) {
      if (byte < limit && nonce.length < NONCE_LENGTH) nonce += NONCE_ALPHABET[byte % NONCE_ALPHABET.length];
    }
  }
  return nonce;
}

export interface VerifyParams {
  /** Signature of the message signed by the wallet */
  signature: string;
  /** RFC 3986 URI scheme for the authority that is requesting the signing. */
  scheme?: string;
  /** RFC 4501 dns authority that is requesting the signing. */
  domain?: string;
  /** Randomized token used to prevent replay attacks. */
  nonce?: string;
  /** ISO 8601 datetime string of the current time. */
  time?: string;
}

/** Anything with an ethers-style `call({ to, data })` (ethers v5/v6 providers). */
export interface SiweContractCallProvider {
  call(tx: { to: string; data: string }): Promise<string | { data?: string }>;
}

export interface VerifyOpts {
  /** Provider used for EIP-1271 (contract wallet) validation */
  provider?: SiweContractCallProvider;
  /** If the library should resolve with the failure instead of rejecting, defaults to false */
  suppressExceptions?: boolean;
  /** Custom verification run alongside the EIP-1271 check. */
  verificationFallback?: (
    params: VerifyParams,
    opts: VerifyOpts,
    message: SiweMessage,
    EIP1271Promise: Promise<SiweResponse>,
  ) => Promise<SiweResponse>;
}

export interface SiweResponse {
  success: boolean;
  error?: SiweError;
  data: SiweMessage;
}

export enum SiweErrorType {
  EXPIRED_MESSAGE = "Expired message.",
  INVALID_DOMAIN = "Invalid domain.",
  SCHEME_MISMATCH = "Scheme does not match provided scheme for verification.",
  DOMAIN_MISMATCH = "Domain does not match provided domain for verification.",
  NONCE_MISMATCH = "Nonce does not match provided nonce for verification.",
  INVALID_ADDRESS = "Invalid address.",
  INVALID_URI = "URI does not conform to RFC 3986.",
  INVALID_NONCE = "Nonce size smaller then 8 characters or is not alphanumeric.",
  NOT_YET_VALID_MESSAGE = "Message is not valid yet.",
  INVALID_SIGNATURE = "Signature does not match address of the message.",
  INVALID_TIME_FORMAT = "Invalid time format.",
  INVALID_MESSAGE_VERSION = "Invalid message version.",
  UNABLE_TO_PARSE = "Unable to parse the message.",
}

export class SiweError {
  constructor(
    public type: SiweErrorType | string,
    public expected?: string,
    public received?: string,
  ) {}
}

const VERIFY_PARAMS_KEYS: readonly string[] = ["signature", "scheme", "domain", "nonce", "time"];
const VERIFY_OPTS_KEYS: readonly string[] = ["provider", "suppressExceptions", "verificationFallback"];
const EIP1271_MAGIC_VALUE = "0x1626ba7e";

const invalidKeys = (obj: object, keys: readonly string[]): string[] =>
  Object.keys(obj).filter((key) => !keys.includes(key));

function eip191Hash(message: string): Uint8Array {
  const body = new TextEncoder().encode(message);
  const prefix = new TextEncoder().encode(`\x19Ethereum Signed Message:\n${body.length}`);
  const bytes = new Uint8Array(prefix.length + body.length);
  bytes.set(prefix);
  bytes.set(body, prefix.length);
  return keccak_256(bytes);
}

const HALF_CURVE_ORDER = secp256k1.CURVE.n >> 1n;

/**
 * True when the signature's s value is above n/2 (non-canonical form). Applies to 65-byte
 * signatures and to EIP-2098 64-byte signatures (s taken without its yParity bit).
 */
function hasHighS(signature: string): boolean {
  const sig = signature.startsWith("0x") ? signature.slice(2) : signature;
  if (!/^[0-9a-fA-F]*$/.test(sig)) return false;
  if (sig.length !== 130 && sig.length !== 128) return false;
  let s = BigInt(`0x${sig.slice(64, 128)}`);
  if (sig.length === 128) s &= (1n << 255n) - 1n;
  return s > HALF_CURVE_ORDER;
}

/** `isValidSignature(bytes32,bytes)` on the message address, as `siwe` does with an ethers Contract. */
async function checkContractWalletSignature(
  message: SiweMessage,
  signature: string,
  provider?: SiweContractCallProvider,
): Promise<boolean> {
  if (!provider) return false;
  const sig = signature.startsWith("0x") ? signature.slice(2) : signature;
  if (sig.length % 2 !== 0 || !/^[0-9a-fA-F]*$/.test(sig)) throw new Error("invalid signature bytes");
  const word = (n: number) => n.toString(16).padStart(64, "0");
  const data = "0x1626ba7e"
    + bytesToHex(eip191Hash(message.prepareMessage())).slice(2)
    + word(64)
    + word(sig.length / 2)
    + sig.padEnd(Math.ceil(sig.length / 64) * 64, "0");
  const result = await provider.call({ to: message.address, data });
  const hex = typeof result === "string" ? result : result?.data;
  if (typeof hex !== "string" || hex.length < 66) throw new Error("EIP-1271 call returned no bytes4 result");
  return hex.slice(0, 10).toLowerCase() === EIP1271_MAGIC_VALUE;
}

export class SiweMessage {
  /** RFC 3986 URI scheme for the authority that is requesting the signing. */
  scheme?: string;
  /** RFC 4501 dns authority that is requesting the signing. */
  domain!: string;
  /** EIP-55 checksummed Ethereum address performing the signing. */
  address!: string;
  /** Human-readable ASCII assertion that the user will sign; must not contain `\n`. */
  statement?: string;
  /** RFC 3986 URI referring to the resource that is the subject of the signing. */
  uri!: string;
  /** Current version of the message. */
  version!: string;
  /** EIP-155 Chain ID to which the session is bound. */
  chainId!: number;
  /** Randomized token used to prevent replay attacks, at least 8 alphanumeric characters. */
  nonce!: string;
  /** ISO 8601 datetime string of the current time. */
  issuedAt?: string;
  /** ISO 8601 datetime string after which the message is no longer valid. */
  expirationTime?: string;
  /** ISO 8601 datetime string before which the message is not yet valid. */
  notBefore?: string;
  /** System-specific identifier for the sign-in request. */
  requestId?: string;
  /** RFC 3986 URIs the user wishes to have resolved as part of authentication. */
  resources?: Array<string>;

  /**
   * Parses and validates an EIP-4361 message string, or builds one from fields and validates its
   * prepared text. Throws when the message is not valid EIP-4361.
   */
  constructor(param: string | Partial<SiweMessage>) {
    if (typeof param === "string") {
      const parsed = parseSiweMessage(param);
      this.scheme = parsed.scheme;
      this.domain = parsed.domain;
      this.address = parsed.address;
      this.statement = parsed.statement;
      this.uri = parsed.uri;
      this.version = parsed.version;
      this.nonce = parsed.nonce;
      this.issuedAt = parsed.issuedAt;
      this.expirationTime = parsed.expirationTime;
      this.notBefore = parsed.notBefore;
      this.requestId = parsed.requestId;
      this.chainId = parsed.chainId;
      this.resources = parsed.resources;
      return;
    }
    this.scheme = param?.scheme;
    this.domain = param.domain as string;
    this.address = param.address as string;
    this.statement = param?.statement;
    this.uri = param.uri as string;
    this.version = param.version as string;
    this.chainId = param.chainId as number;
    this.nonce = param.nonce as string;
    this.issuedAt = param?.issuedAt;
    this.expirationTime = param?.expirationTime;
    this.notBefore = param?.notBefore;
    this.requestId = param?.requestId;
    this.resources = param?.resources;
    if (typeof this.chainId === "string") this.chainId = parseIntegerNumber(this.chainId);
    this.nonce = this.nonce || generateNonce();
    // The fields are valid or parsing their prepared message throws.
    parseSiweMessage(this.prepareMessage());
  }

  /** The EIP-4361 formatted message, ready for EIP-191 signing. */
  toMessage(): string {
    const headerPrefix = this.scheme ? `${this.scheme}://${this.domain}` : this.domain;
    const header = `${headerPrefix} wants you to sign in with your Ethereum account:`;
    let prefix = [header, this.address].join("\n");
    if (!this.nonce) this.nonce = generateNonce();
    // Same precedence as `siwe`: the concatenation is always truthy, so this never falls back to "1".
    const chainField = `Chain ID: ` + this.chainId || "1";
    const suffixArray = [`URI: ${this.uri}`, `Version: ${this.version}`, chainField, `Nonce: ${this.nonce}`];
    this.issuedAt = this.issuedAt || new Date().toISOString();
    suffixArray.push(`Issued At: ${this.issuedAt}`);
    if (this.expirationTime) suffixArray.push(`Expiration Time: ${this.expirationTime}`);
    if (this.notBefore) suffixArray.push(`Not Before: ${this.notBefore}`);
    if (this.requestId) suffixArray.push(`Request ID: ${this.requestId}`);
    if (this.resources) suffixArray.push([`Resources:`, ...this.resources.map((x) => `- ${x}`)].join("\n"));
    const suffix = suffixArray.join("\n");
    prefix = [prefix, this.statement].join("\n\n");
    if (this.statement !== undefined) prefix += "\n";
    return [prefix, suffix].join("\n");
  }

  /** The EIP-4361 formatted message, ready for EIP-191 signing. */
  prepareMessage(): string {
    return this.toMessage();
  }

  /** Verifies the message's bindings, validity window, and signature (EOA, then EIP-1271). */
  verify(params: VerifyParams, opts: VerifyOpts = { suppressExceptions: false }): Promise<SiweResponse> {
    return new Promise((resolve, reject) => {
      const fail = (result: SiweResponse) => (opts.suppressExceptions ? resolve(result) : reject(result));
      const badParams = invalidKeys(params, VERIFY_PARAMS_KEYS);
      if (badParams.length > 0) {
        fail({ success: false, data: this, error: new Error(`${badParams.join(", ")} is/are not valid key(s) for VerifyParams.`) as unknown as SiweError });
      }
      const badOpts = invalidKeys(opts, VERIFY_OPTS_KEYS);
      if (badOpts.length > 0) {
        fail({ success: false, data: this, error: new Error(`${badOpts.join(", ")} is/are not valid key(s) for VerifyOpts.`) as unknown as SiweError });
      }
      const { signature, scheme, domain, nonce, time } = params;
      if (scheme && scheme !== this.scheme) {
        fail({ success: false, data: this, error: new SiweError(SiweErrorType.SCHEME_MISMATCH, scheme, this.scheme) });
      }
      if (domain && domain !== this.domain) {
        fail({ success: false, data: this, error: new SiweError(SiweErrorType.DOMAIN_MISMATCH, domain, this.domain) });
      }
      if (nonce && nonce !== this.nonce) {
        fail({ success: false, data: this, error: new SiweError(SiweErrorType.NONCE_MISMATCH, nonce, this.nonce) });
      }
      const checkTime = new Date(time || new Date());
      if (this.expirationTime) {
        const expirationDate = new Date(this.expirationTime);
        if (checkTime.getTime() >= expirationDate.getTime()) {
          fail({
            success: false,
            data: this,
            error: new SiweError(
              SiweErrorType.EXPIRED_MESSAGE,
              `${checkTime.toISOString()} < ${expirationDate.toISOString()}`,
              `${checkTime.toISOString()} >= ${expirationDate.toISOString()}`,
            ),
          });
        }
      }
      if (this.notBefore) {
        const notBefore = new Date(this.notBefore);
        if (checkTime.getTime() < notBefore.getTime()) {
          fail({
            success: false,
            data: this,
            error: new SiweError(
              SiweErrorType.NOT_YET_VALID_MESSAGE,
              `${checkTime.toISOString()} >= ${notBefore.toISOString()}`,
              `${checkTime.toISOString()} < ${notBefore.toISOString()}`,
            ),
          });
        }
      }
      let message: string;
      try {
        message = this.prepareMessage();
      } catch (e) {
        fail({ success: false, data: this, error: e as SiweError });
        return;
      }
      // Only canonical (low-s) signatures count for the EOA check.
      const recovered: Promise<Hex | undefined> = hasHighS(signature)
        ? Promise.resolve(undefined)
        : recoverMessageAddress({ message, signature: signature as Hex });
      void recovered
        .catch((e: unknown) => {
          console.error(e);
          return undefined;
        })
        .then((addr) => {
          if (addr === this.address) return resolve({ success: true, data: this });
          const eip1271: Promise<SiweResponse> = checkContractWalletSignature(this, signature, opts.provider)
            .then((valid): SiweResponse => valid
              ? { success: true, data: this }
              : { success: false, data: this, error: new SiweError(SiweErrorType.INVALID_SIGNATURE, addr, `Resolved address to be ${this.address}`) })
            .catch((error: SiweError): SiweResponse => ({ success: false, data: this, error }));
          void Promise.all([
            eip1271,
            opts.verificationFallback?.(params, opts, this, eip1271)?.then((res) => res)?.catch((res: SiweResponse) => res),
          ]).then(([eip1271Response, fallbackResponse]) => {
            const response = fallbackResponse ?? eip1271Response;
            if (response.success) resolve(response);
            else fail(response);
          });
        });
    });
  }
}
