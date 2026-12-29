import { isSpaceHost } from "@tinycloud/bootstrap";
import { sha256 } from "@noble/hashes/sha2";
import { canonicalize, hexEncode, utf8Encode } from "../encryption/canonical";
import { parseRfc3339Seconds } from "../signing/rebind";
import { encodeBase64UrlBytes, parseSigningDidKey, verifyStrictEd25519 } from "../signing/resource";
import { assertComputeSpaceAlias, functionCidFromWasm, parseFunctionCid } from "./cid";
import { parseComputeInfo, verifyEmailDomainCallReceipt } from "./receipt";
import { COMPUTE_EXECUTE_ABILITY, ComputeError } from "./types";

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
  parseRfc3339Seconds(value, "expiresAt");
  const end = Date.parse(value);
  const now = Date.now();
  if (!Number.isFinite(end) || end <= now || end - now > 30 * 86400_000) {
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

/** A no refers only to the owner's chosen credential. Until proof verification is available, a yes throws. */
export async function askEmailDomain(approval: EmailDomainApproval, domain: string, caller: EmailDomainCaller): Promise<{ answer: "no" }> {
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
  const key = parseSigningDidKey(caller.signer.did);
  if (!key) throw new ComputeError("INVALID_INPUT", "expected an Ed25519 asking DID");
  const send = caller.fetch ?? globalThis.fetch;
  const infoResponse = await send(`${nodeUrl}/info`, { redirect: "error" });
  if (!infoResponse.ok) throw new ComputeError("NODE_ERROR", "could not read Compute node info", { status: infoResponse.status });
  const info = parseComputeInfo(await readJson(infoResponse));
  if (!parseSigningDidKey(info.nodeId)) throw new ComputeError("NODE_IDENTITY_MISMATCH", "invalid Compute node identity");
  if (!info.features.includes("compute-credential-approval-v1")) throw new ComputeError("COMPUTE_UNSUPPORTED", "node does not offer email-domain checks");

  const now = Math.floor(Date.now() / 1000);
  const exp = Math.min(now + 60, Math.floor(end / 1000));
  if (exp <= now) throw new ComputeError("INVALID_INPUT", "approval ended");
  const resource = `urn:tinycloud:compute:${spaceAlias}/bindings/${bindingId}`;
  const header = { alg: "EdDSA", jwk: { alg: "EdDSA", ...key.jwk }, typ: "JWT", ucv: "0.10.0" };
  const payload = { iss: `${key.did}#${key.did.slice(8)}`, aud: info.nodeId, nbf: now - 1, exp, nnc: crypto.randomUUID(),
    fct: [], prf: [approvalCid], att: { [resource]: { [COMPUTE_EXECUTE_ABILITY]: [{}] } } };
  const segment = (obj: object) => encodeBase64UrlBytes(utf8Encode(JSON.stringify(obj)));
  const signingInput = `${segment(header)}.${segment(payload)}`;
  const bytes = utf8Encode(signingInput);
  const signature = await caller.signer.sign(bytes);
  if (!verifyStrictEd25519(signature, bytes, key.publicKey)) {
    throw new ComputeError("INVALID_INPUT", "signer did not sign for the asking DID");
  }
  const authorization = `${signingInput}.${encodeBase64UrlBytes(signature)}`;
  const invocationCid = functionCidFromWasm(utf8Encode(authorization));
  const body = canonicalize({ domain });
  const response = await send(`${nodeUrl}/${spaceAlias}/compute/bindings/${bindingId}/invoke`, {
    method: "POST", redirect: "error", headers: { Authorization: authorization, "Content-Type": "application/json" }, body,
  });
  if (response.status !== 200) throw new ComputeError("NODE_ERROR", "email-domain call failed", { status: response.status });
  const result = await readJson(response);
  if (!(exactKeys(result, ["output", "receipt"]) || exactKeys(result, ["output", "receipt", "presentation"])) ||
      !exactKeys(result.output, ["match"]) || typeof result.output.match !== "boolean" ||
      (result.output.match ? !("presentation" in result && typeof result.presentation === "string") : "presentation" in result)) {
    throw new ComputeError("INVALID_RESPONSE", "invalid email-domain answer");
  }
  verifyEmailDomainCallReceipt(result.receipt, {
    nodeDid: info.nodeId, expectedSpaceAlias: spaceAlias, expectedBindingId: bindingId, expectedFunctionCid: FUNCTION_CID,
    expectedOutputSchemaHashHex: SCHEMA_HASH, expectedInputDigestHex: hexEncode(sha256(utf8Encode(body))),
    expectedOutputDigestHex: hexEncode(sha256(utf8Encode(canonicalize({ match: result.output.match })))),
  }, invocationCid);
  if (Date.now() >= exp * 1000) throw new ComputeError("INVALID_RESPONSE", "email-domain call expired");
  if (result.output.match) throw new ComputeError("PRESENTATION_UNAVAILABLE", "email-domain presentation has not been verified");
  return { answer: "no" };
}
