export const COMPUTE_ERROR_REDACT_PKH_RE = /did:pkh:eip155:\d+:0x[0-9a-fA-F]{40}/g;
export const COMPUTE_ERROR_REDACT_ADDR_RE = /0x[0-9a-fA-F]{40}/g;
const TEXT_NODE_ERROR_RE = /^([a-z][a-z0-9_]*):\s?([\s\S]*)$/;
const MAX_NODE_CODE_CHARS = 64;
const MAX_ECHO_CHARS = 180;

export type ComputeErrorCode =
  | "COMPUTE_UNSUPPORTED"
  | "SIGNING_KEYS_UNSUPPORTED"
  | "NODE_IDENTITY_MISMATCH"
  | "INVALID_INPUT"
  | "INVALID_SPACE"
  | "INVALID_AUDIENCE"
  | "WITNESS_AUDIENCE_FORBIDDEN"
  | "INVALID_RESPONSE"
  | "RECEIPT_INVALID"
  | "ARTIFACT_CID_MISMATCH"
  | "CONFIRMATION_REQUIRED"
  | "RATE_LIMITED"
  | "PERMISSION_DENIED"
  | "NOT_FOUND"
  | "PRESENTATION_UNAVAILABLE"
  | "NODE_ERROR";

export interface ComputeErrorExtra {
  readonly functionCid?: string;
  readonly outputSchemaHashHex?: string;
  readonly reason?: string;
  readonly primary?: string;
  readonly retryAfterSecs?: number;
  readonly scope?: string;
  readonly limit?: number;
}

export interface ComputeErrorInit {
  status?: number;
  nodeCode?: string;
  detail?: string;
  extra?: ComputeErrorExtra;
  cause?: unknown;
}

function redactSensitive(text: string): string {
  return text
    .replace(COMPUTE_ERROR_REDACT_PKH_RE, "[redacted-did]")
    .replace(COMPUTE_ERROR_REDACT_ADDR_RE, "[redacted-address]");
}

function escapeNonPrintable(text: string): string {
  let out = "";
  for (const ch of text) {
    const code = ch.codePointAt(0)!;
    out += code >= 0x20 && code <= 0x7e ? ch : `\\u${code.toString(16).padStart(4, "0")}`;
  }
  return out;
}

function safeEcho(value: unknown): string {
  const clean = redactSensitive(String(value));
  const chars = Array.from(clean);
  const clipped =
    chars.length > MAX_ECHO_CHARS ? `${chars.slice(0, MAX_ECHO_CHARS).join("")}...` : clean;
  return escapeNonPrintable(clipped);
}

function pickExtra(parsed: Record<string, unknown>): ComputeErrorExtra | undefined {
  const out: {
    functionCid?: string;
    outputSchemaHashHex?: string;
    reason?: string;
    primary?: string;
    retryAfterSecs?: number;
    scope?: string;
    limit?: number;
  } = {};
  if (typeof parsed.functionCid === "string" && parsed.functionCid.length > 0) {
    out.functionCid = parsed.functionCid;
  }
  if (
    typeof parsed.outputSchemaHashHex === "string" &&
    parsed.outputSchemaHashHex.length > 0
  ) {
    out.outputSchemaHashHex = parsed.outputSchemaHashHex;
  }
  if (typeof parsed.reason === "string" && parsed.reason.length > 0) {
    out.reason = safeEcho(parsed.reason);
  }
  if (typeof parsed.primary === "string" && parsed.primary.length > 0) {
    out.primary = safeEcho(parsed.primary);
  }
  if (
    typeof parsed.retryAfterSecs === "number" &&
    Number.isSafeInteger(parsed.retryAfterSecs) &&
    parsed.retryAfterSecs >= 0
  ) {
    out.retryAfterSecs = parsed.retryAfterSecs;
  }
  if (typeof parsed.scope === "string" && parsed.scope.length > 0) {
    out.scope = safeEcho(parsed.scope);
  }
  if (
    typeof parsed.limit === "number" &&
    Number.isSafeInteger(parsed.limit) &&
    parsed.limit >= 0
  ) {
    out.limit = parsed.limit;
  }
  return Object.keys(out).length > 0 ? out : undefined;
}

export class ComputeError extends Error {
  readonly code: ComputeErrorCode;
  readonly status?: number;
  readonly nodeCode?: string;
  readonly detail?: string;
  readonly extra?: ComputeErrorExtra;

  constructor(code: ComputeErrorCode, message: string, init: ComputeErrorInit = {}) {
    super(
      escapeNonPrintable(redactSensitive(message)),
      init.cause === undefined ? undefined : { cause: init.cause },
    );
    this.name = "ComputeError";
    this.code = code;
    if (init.status !== undefined) this.status = init.status;
    if (init.nodeCode !== undefined) {
      this.nodeCode = escapeNonPrintable(redactSensitive(init.nodeCode)).slice(
        0,
        MAX_NODE_CODE_CHARS,
      );
    }
    if (init.detail !== undefined) this.detail = safeEcho(init.detail);
    if (init.extra !== undefined) this.extra = init.extra;
  }
}

const NODE_CODE_MAP: Readonly<Record<string, ComputeErrorCode>> = Object.assign(
  Object.create(null) as Record<string, ComputeErrorCode>,
  {
    artifact_cid_mismatch: "ARTIFACT_CID_MISMATCH",
    custom_code_confirmation_required: "CONFIRMATION_REQUIRED",
    presentation_unavailable: "PRESENTATION_UNAVAILABLE",
    daily_quota_exceeded: "RATE_LIMITED",
    compute_quota_exhausted: "RATE_LIMITED",
    quota_exceeded: "RATE_LIMITED",
    witness_audience_forbidden: "WITNESS_AUDIENCE_FORBIDDEN",
    owner_required: "PERMISSION_DENIED",
    invalid_input: "INVALID_INPUT",
    invalid_space: "INVALID_SPACE",
    compute_forward_required: "NODE_ERROR",
  },
);

/** Maps JSON `{ error, message }` or `<code>: <detail>` node errors to {@link ComputeError}. */
export function mapNodeComputeError(status: number, bodyText: string, context: string): ComputeError {
  const trimmed = bodyText.trim();
  let rawCode: string | undefined;
  let rawMessage: string | undefined;
  let extra: ComputeErrorExtra | undefined;

  if (trimmed.startsWith("{")) {
    try {
      const parsed = JSON.parse(trimmed) as Record<string, unknown>;
      if (typeof parsed.error === "string" && parsed.error.length > 0) {
        rawCode = parsed.error;
      } else if (typeof parsed.error === "object" && parsed.error !== null && !Array.isArray(parsed.error)) {
        const nested = parsed.error as { code?: unknown; message?: unknown };
        if (typeof nested.code === "string" && nested.code.length > 0) {
          rawCode = nested.code;
        }
        if (typeof nested.message === "string" && nested.message.length > 0) {
          rawMessage = nested.message;
        }
      }
      if (rawMessage === undefined && typeof parsed.message === "string" && parsed.message.length > 0) {
        rawMessage = parsed.message;
      }
      extra = pickExtra(parsed);
      if (rawMessage === undefined && extra?.primary) {
        rawMessage = `primary=${extra.primary}`;
      }
    } catch {
      // Fall through to text parser
    }
  }
  if (rawCode === undefined) {
    const match = TEXT_NODE_ERROR_RE.exec(trimmed);
    if (match) {
      rawCode = match[1];
      rawMessage = match[2];
    } else if (trimmed.length > 0 && rawMessage === undefined) {
      rawMessage = trimmed;
    }
  }

  const nodeCode = rawCode
    ? escapeNonPrintable(redactSensitive(rawCode)).slice(0, MAX_NODE_CODE_CHARS)
    : undefined;
  const detail = rawMessage && rawMessage.length > 0 ? safeEcho(rawMessage) : undefined;
  const init: ComputeErrorInit = {
    status,
    ...(nodeCode !== undefined ? { nodeCode } : {}),
    ...(detail !== undefined ? { detail } : {}),
    ...(extra !== undefined ? { extra } : {}),
  };

  if (nodeCode && NODE_CODE_MAP[nodeCode]) {
    return new ComputeError(NODE_CODE_MAP[nodeCode]!, `${context}: ${nodeCode}`, init);
  }
  if (
    status === 403 &&
    rawMessage &&
    rawMessage.toLowerCase().includes("space owner's confirmation")
  ) {
    return new ComputeError("CONFIRMATION_REQUIRED", `${context}: confirmation required`, init);
  }
  if (status === 404 || status === 410) {
    return new ComputeError("NOT_FOUND", `${context}: not found`, init);
  }
  if (status === 429) {
    return new ComputeError("RATE_LIMITED", `${context}: rate limit exceeded`, init);
  }
  if (status === 401 || status === 403) {
    return new ComputeError("PERMISSION_DENIED", `${context}: permission denied (${status})`, init);
  }
  if (status === 400 || status === 422) {
    return new ComputeError("INVALID_INPUT", `${context}: invalid request (${status})`, init);
  }
  return new ComputeError("NODE_ERROR", `${context}: node responded ${status}`, init);
}
