import { isSpaceHost } from "@tinycloud/bootstrap";
import { assertComputeSpaceAlias, COMPUTE_EXECUTE_ABILITY, COMPUTE_RECEIPT_SCHEMA, ComputeError, functionCidFromWasm, parseComputeInfo, parseFunctionCid } from "@tinycloud/sdk-services/compute";
import { verifyNodeReceiptSignature } from "@tinycloud/sdk-services/internal/compute-receipt-signature";
import { asciiBytes, bytesToHex, encodeBase64Url, isAscii, isObject, parseStrictJson } from "./encoding";
import { sha256, verifyEd25519Strict } from "./crypto";
import { parseEd25519DidKey } from "./did";
import { HELD_LIMITS } from "./credential";
import { randomNonce } from "./nonce-store";
import { parseRfc3339 } from "./siwe";

export interface EmailDomainTerms {
  readonly domains: readonly string[];
  readonly maxDailyCalls: number;
  readonly expiresAt: string;
}

export interface EmailDomainApproval {
  readonly nodeUrl: string;
  readonly spaceAlias: string;
  readonly bindingId: string;
  readonly approvalCid: string;
  readonly expiresAt: string;
}

export interface EmailDomainCaller {
  /** The site's approval-recipient did:key and its byte signer. No owner session or space. */
  readonly signer: { readonly did: string; sign(bytes: Uint8Array): Promise<Uint8Array> };
  readonly fetch?: (url: string, init?: RequestInit) => Promise<Response>;
  /** Server-side: this site's canonical HTTPS origin, set by deployment, never from a request. */
  readonly siteOrigin?: string;
}

function exactKeys<K extends string>(value: unknown, keys: readonly K[]): value is Record<K, unknown> {
  return value !== null && typeof value === "object" && !Array.isArray(value) &&
    Object.keys(value).length === keys.length && keys.every(key => Object.prototype.hasOwnProperty.call(value, key));
}

async function readJson(response: Response): Promise<unknown> {
  try {
    return await response.json();
  } catch {
    throw new ComputeError("INVALID_RESPONSE", "expected a JSON response");
  }
}

function checkDomain(domain: string): void {
  if (typeof domain !== "string" || domain.length > 253 || /[^a-z0-9.-]/.test(domain) ||
      !/\.[a-z][a-z0-9-]+$/.test(domain) || !domain.split(".").every(label =>
        label.length > 0 && label.length <= 63 && !label.startsWith("-") && !label.endsWith("-"))) {
    throw new ComputeError("INVALID_INPUT", "expected an exact lowercase ASCII domain");
  }
}

function checkEnd(value: string): number {
  const end = typeof value === "string" ? parseRfc3339(value) : null;
  const now = Date.now();
  if (end === null || end <= now || end - now > 30 * 86400_000) {
    throw new ComputeError("INVALID_INPUT", "approval end must be in the next 30 days");
  }
  return end;
}

/** Fixed terms to send to OpenKey, not binding content or a grant. */
export function emailDomainRequest({ domains, maxDailyCalls, expiresAt }: EmailDomainTerms) {
  if (!Array.isArray(domains) || domains.length < 1 || domains.length > 8 || new Set(domains).size !== domains.length ||
      !Number.isInteger(maxDailyCalls) || maxDailyCalls < 1 || maxDailyCalls > 100) {
    throw new ComputeError("INVALID_INPUT", "expected 1–8 distinct domains and 1–100 daily calls");
  }
  for (const domain of domains) checkDomain(domain);
  checkEnd(expiresAt);
  return { templateId: "email-domain.v1" as const, domains: [...domains], maxDailyCalls, expiresAt };
}

const FUNCTION_CID = "bafkr4iae7kksbfmmtzxp63g72xtmsaljbtdj62qzilbf77rbz4mcqbbqym";
const SCHEMA_HASH = "8823b24d06286eebb14d10cc7db714169918cbc57efe732aa999895f3d437e7f";

const RECEIPT_KEYS = ["schema", "nodeDid", "space", "bindingId", "functionCid", "outputSchemaHashHex",
  "inputDigestHex", "outputDigestHex", "invocationCid", "invokedAt", "signature"] as const;

function digestAscii(text: string): string {
  return bytesToHex(sha256(asciiBytes(text)));
}

// Internal to sdk-core. Only askEmailDomain consumes this; a receipt alone is not a yes.
export async function receiveEmailDomainCall(approval: EmailDomainApproval, domain: string, caller: EmailDomainCaller) {
  if (!exactKeys(approval, ["nodeUrl", "spaceAlias", "bindingId", "approvalCid", "expiresAt"])) {
    throw new ComputeError("INVALID_INPUT", "expected the five-field Compute approval");
  }
  const { nodeUrl, spaceAlias, bindingId, approvalCid, expiresAt } = approval;
  if (!isSpaceHost(nodeUrl) || typeof bindingId !== "string" || !/^C1\.[0-9a-f]{64}$/.test(bindingId)) {
    throw new ComputeError("INVALID_INPUT", "invalid approval node or binding");
  }
  assertComputeSpaceAlias(spaceAlias);
  parseFunctionCid(approvalCid); // Approvals use the same raw BLAKE3 CID codec.
  const end = checkEnd(expiresAt);
  checkDomain(domain);
  const key = parseEd25519DidKey(caller.signer.did);
  if (!key) throw new ComputeError("INVALID_INPUT", "expected an Ed25519 asking DID");
  const send = caller.fetch ?? globalThis.fetch;
  const infoResponse = await send(`${nodeUrl}/info`, { redirect: "error" });
  if (!infoResponse.ok) throw new ComputeError("NODE_ERROR", "could not read Compute node info", { status: infoResponse.status });
  const info = parseComputeInfo(await readJson(infoResponse));
  if (!parseEd25519DidKey(info.nodeId)) throw new ComputeError("NODE_IDENTITY_MISMATCH", "invalid Compute node identity");
  if (!info.features.includes("compute-credential-approval-v1")) throw new ComputeError("COMPUTE_UNSUPPORTED", "node does not offer email-domain checks");

  const now = Math.floor(Date.now() / 1000);
  const exp = Math.min(now + 60, Math.floor(end / 1000));
  if (exp <= now) throw new ComputeError("INVALID_INPUT", "approval ended");
  const resource = `urn:tinycloud:compute:${spaceAlias}/bindings/${bindingId}`;
  const header = { alg: "EdDSA", jwk: { alg: "EdDSA", kty: "OKP", crv: "Ed25519", x: key.jwk.x }, typ: "JWT", ucv: "0.10.0" };
  // The wire examples use grouped hex. Preserve all 128 random bits (no UUID version/variant masks).
  const nonce = randomNonce().replace(/^(........)(....)(....)(....)(............)$/, "$1-$2-$3-$4-$5");
  const payload = { iss: `${key.did}#${key.did.slice(8)}`, aud: info.nodeId, nbf: now - 1, exp, nnc: nonce,
    fct: [], prf: [approvalCid], att: { [resource]: { [COMPUTE_EXECUTE_ABILITY]: [{}] } } };
  const segment = (obj: object) => encodeBase64Url(asciiBytes(JSON.stringify(obj)));
  const signingInput = `${segment(header)}.${segment(payload)}`;
  const bytes = asciiBytes(signingInput);
  const signature = await caller.signer.sign(bytes);
  if (!verifyEd25519Strict(signature, bytes, key.publicKey)) {
    throw new ComputeError("INVALID_INPUT", "signer did not sign for the asking DID");
  }
  const authorization = `${signingInput}.${encodeBase64Url(signature)}`;
  const invocationCid = functionCidFromWasm(asciiBytes(authorization));
  const body = JSON.stringify({ domain });
  const validUntil = exp * 1000; // clamped to the fixed approval end
  if (Date.now() >= validUntil) throw new ComputeError("INVALID_INPUT", "email-domain call expired before sending");
  const response = await send(`${nodeUrl}/${spaceAlias}/compute/bindings/${bindingId}/invoke`, {
    method: "POST", redirect: "error", headers: { Authorization: authorization, "Content-Type": "application/json" }, body,
  });
  if (response.status !== 200) throw new ComputeError("NODE_ERROR", "email-domain call failed", { status: response.status });
  let result;
  try {
    result = parseStrictJson(await response.text(), "bad-presentation");
  } catch {
    throw new ComputeError("INVALID_RESPONSE", "expected a strict JSON answer");
  }
  if (!(exactKeys(result, ["output", "receipt"]) || exactKeys(result, ["output", "receipt", "presentation"])) ||
      !exactKeys(result.output, ["match"]) || typeof result.output.match !== "boolean" ||
      (result.output.match ? !("presentation" in result && typeof result.presentation === "string") : "presentation" in result)) {
    throw new ComputeError("INVALID_RESPONSE", "invalid email-domain answer");
  }
  const proof = "presentation" in result ? result.presentation : undefined;
  const receipt = result.receipt;
  const expectedKeys = proof === undefined ? RECEIPT_KEYS : [...RECEIPT_KEYS, "presentationDigestHex"];
  if (!isObject(receipt) || !exactKeys(receipt, expectedKeys) ||
      !exactKeys(receipt.signature, ["suite", "signerDid", "value"]) ||
      receipt.schema !== COMPUTE_RECEIPT_SCHEMA || receipt.space !== spaceAlias || receipt.bindingId !== bindingId ||
      receipt.functionCid !== FUNCTION_CID || receipt.outputSchemaHashHex !== SCHEMA_HASH ||
      receipt.invocationCid !== invocationCid || receipt.inputDigestHex !== digestAscii(body) ||
      receipt.outputDigestHex !== digestAscii(JSON.stringify({ match: result.output.match })) ||
      typeof receipt.invokedAt !== "string" ||
      (proof !== undefined && (typeof proof !== "string" || proof.length > HELD_LIMITS.sdJwtChars ||
        !isAscii(proof) || receipt.presentationDigestHex !== digestAscii(proof)))) {
    throw new ComputeError("RECEIPT_INVALID", "invalid email-domain receipt");
  }
  try {
    verifyNodeReceiptSignature(receipt, info.nodeId);
  } catch {
    throw new ComputeError("RECEIPT_INVALID", "invalid email-domain receipt signature");
  }
  const invokedAt = parseRfc3339(receipt.invokedAt);
  if (invokedAt === null) throw new ComputeError("RECEIPT_INVALID", "invalid receipt time");
  return { invocationCid, invokedAt, validUntil, proof };
}
