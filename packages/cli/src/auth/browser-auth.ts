import type { PermissionEntry } from "@tinycloud/node-sdk";
import { publicJwk } from "@tinycloud/sdk-core";
import { createInterface } from "node:readline";
import { DEFAULT_OPENKEY_HOST, DEFAULT_OPENKEY_DEVICE_API_HOST, ExitCode } from "../config/constants.js";
import { CLIError } from "../output/errors.js";
import { assertNoCaveatLimits } from "../lib/caveat-refusal.js";
import { acquireApprovalRequest, approvalCodeOf } from "./approval-request.js";
import { ownerLinkNotice } from "./owner-notice.js";
import type { ApprovalWait } from "./approval-wait.js";
import { ProfileManager } from "../config/profiles.js";
import { dropPendingDelegationFor, pendingDelegationFor, savePendingDelegation } from "./pending-code.js";

/** OpenKey PR #430 response metadata. Readiness never grants authority. */
export interface RequestedSpaceStatus {
  space: string;
  spaceId: string;
  spaceReady: boolean | null;
  spacePending?: true;
  spaceError?: string;
}

export interface DelegationData {
  delegationHeader: { Authorization: string };
  delegationCid: string;
  /** Primary route only; permission resources retain their own spaces. */
  spaceId: string;
  requestedSpaces?: RequestedSpaceStatus[];
  spaceReady?: boolean | null;
  [key: string]: unknown;
}

export interface AuthFlowOptions {
  /**
   * `--paste`: no live wait on the link. Without `--renew`, prints a non-expiring `/delegate?...` link and reads the
   * delegation code OpenKey shows. With `--renew` (when `renewalLeaseSeconds` is set), makes a signed approval request
   * whose page shows an 8-character approval code after Approve, and the code pasted back collects the same result.
   */
  paste?: boolean;
  /** Where a pasted approval code is read from: stdin by default, with a prompt when stdin is a terminal. */
  pasteInput?: { stream: NodeJS.ReadableStream; interactive: boolean };
  /** Profile-owned, durable request/result recovery state. */
  profileName?: string;
  expectedOwner?: string;
  /** Local command identity only; never sent in the signed request or delegation. */
  commandIntent?: string;
  /** `ownerNotice`: for a link that names its owner and no deadline, which account approves it and how to use another; print it with the link. */
  onApprovalRequest?: (request: { approvalUrl: string; requestId: string; expiresAt: string; ownerNotice?: string }) => void | Promise<void>;
  /** Optional preflight for a new request only. Never needed to collect an existing approval. */
  beforeNewApprovalRequest?: () => Promise<void>;
  /** Opt in to per-match pending-approval coordination (used only by `secrets request --with-access`). */
  coordinatePending?: boolean;
  /** Command entry timestamp captured before profile I/O so overlaps and serial retries are distinguished. */
  startedAtMs?: number;
  /** Re-check under fresh profile state whether another concurrent caller already satisfied this request. */
  alreadySatisfied?: () => Promise<boolean>;
  /** Commit and acknowledge a collected approval inside per-match coordination so concurrent collectors do 1 fetch / 1 ACK. */
  onApprovalCollected?: (delegation: DelegationData) => Promise<void>;
  /**
   * Bound the wait for the owner's approval (`--timeout`). A new request then ends the call at once with
   * APPROVAL_PENDING (exit 8), a resumed one waits until the deadline; an approval that has arrived is always collected.
   */
  approvalWait?: ApprovalWait;
  /** This request's place in a run of several (one per space, `auth request --grant`), reported with APPROVAL_PENDING. */
  approvalStep?: { step: number; of: number };
  noPopup?: boolean;
  jwk?: object;
  host?: string;
  permissions?: PermissionEntry[];
  /**
   * User-facing context shown on the OpenKey approval page. Optional at the
   * OpenKey protocol boundary, but TinyCloud CLI permission-grant call sites
   * should always provide it.
   */
  reason?: string;
  /**
   * OpenKey base URL. Resolution order in callers: TC_OPENKEY_HOST env →
   * profile.openkeyHost → DEFAULT_OPENKEY_HOST. Threaded explicitly so this
   * module stays free of profile lookups.
   */
  openkeyHost?: string;
  /** API origin for short-code lookup when OpenKey uses a separate API host. */
  openkeyApiHost?: string;
  /**
   * Requested grant lifetime. Remote approval carries it in the immutable
   * request; the explicit paste flow retains the existing expiry URL parameter.
   * Undefined preserves the caller's existing default.
   */
  expiry?: string | number;
  /**
   * Opt in to a user-chosen lifetime on a PLAIN link (the explicit paste flow). Only `buildAuthUrl` reads it, so the
   * signed approval request, which carries its lifetime in an immutable signed body, never sends it. Callers that set
   * it must verify the signed result with the matching `expiryChangeable` expectation.
   */
  expiryChangeable?: boolean;
  /**
   * Ask the owner for a renewal lease of at most this many seconds with the signed approval request. The result's
   * lease is verified and admitted at the node before the login saves it. Set by `refreshOpenKeySession` on the
   * approval-request path only (see `renewalLeaseFor`), `--paste` included; a device login never carries one.
   */
  renewalLeaseSeconds?: number;
  /**
   * The signed request's `purpose`, sent only with a renewal lease. OpenKey starts its renewal box ticked only for
   * `"standing"` access that needs no sensitive confirm; a request without one is a task and starts unticked.
   * `onboard` (TC-4247) and a leased `tc auth login` without encryption or secrets (TC-4600) set it.
   */
  renewalPurpose?: "standing";
}

/**
 * Default: durable remote approval and automatic result discovery. `--paste` without a renewal lease keeps the
 * non-expiring `/delegate?...` link; `--paste` with a renewal lease (`--renew`) uses the signed approval request,
 * collected with the 8-character approval code the owner pastes back.
 */
export async function startAuthFlow(
  did: string,
  options: AuthFlowOptions = {}
): Promise<DelegationData> {
  assertNoCaveatLimits(options.permissions);
  if (options.paste && options.renewalLeaseSeconds === undefined) {
    return pasteFlow(did, options);
  }

  return acquireApprovalRequest(did, options);
}

export function buildAuthUrl(did: string, options: AuthFlowOptions & { callback?: string } = {}): string {
  assertNoCaveatLimits(options.permissions);
  const params = new URLSearchParams();
  params.set("did", did);
  if (options.callback) {
    params.set("callback", options.callback);
  }
  if (options.jwk) {
    // base64url-encode the JWK
    const jwkB64 = Buffer.from(
      JSON.stringify(publicJwk(options.jwk)),
    ).toString("base64url");
    params.set("jwk", jwkB64);
  }
  if (options.host) {
    params.set("host", options.host);
  }
  const reason = typeof options.reason === "string" ? options.reason.trim() : "";
  if (options.permissions?.length) {
    params.set(
      "permissions",
      Buffer.from(JSON.stringify({
        permissions: options.permissions,
        ...(reason ? { reason } : {}),
      })).toString("base64url"),
    );
  }
  if (reason) {
    params.set("reason", reason);
  }
  if (options.expiry !== undefined) {
    params.set("expiry", String(options.expiry));
  }
  // OpenKey reads exactly the string "true". Without it the plain link is shorter-only: the user can pick no longer
  // than the `expiry` above (or the 7-day default when there is none). With it the picker is uncapped, and the CLI
  // holds the signed result to its own bound (see `expiryChangeable` in SignedSessionExpectations).
  if (options.expiryChangeable === true) {
    params.set("expiryChangeable", "true");
  }
  // Announce the negotiated authorization protocol so OpenKey can pick the
  // right widget copy. Older OpenKey builds ignore unknown params.
  params.set("protocolVersion", "1");
  const base = options.openkeyHost ?? DEFAULT_OPENKEY_HOST;
  return `${base}/delegate?${params.toString()}`;
}

/**
 * Runtime validator for a delegation callback payload. Returns null when
 * the payload looks well-formed; otherwise a human-readable reason. Called
 * before the delegation is persisted so a tampered response cannot install
 * a session with unexpected fields.
 *
 * The `permissions` field is optional (older OpenKey builds omit it). When
 * present it must be a strict `{ service, space, path, actions[] }` shape.
 * The stronger subset-vs-requested check lives in
 * `portableFromOpenKeyDelegation` (which has access to the original request);
 * this validator's job is only to refuse a structurally-malformed response
 * before any subset comparison can be made.
 */
export function validateDelegationCallbackPayload(value: unknown): string | null {
  if (!value || typeof value !== "object") return "expected an object";
  const v = value as Record<string, unknown>;
  if (!v.delegationHeader || typeof v.delegationHeader !== "object") {
    return "delegationHeader must be an object";
  }
  const auth = (v.delegationHeader as Record<string, unknown>).Authorization;
  if (typeof auth !== "string" || !auth) {
    return "delegationHeader.Authorization must be a non-empty string";
  }
  if (typeof v.delegationCid !== "string" || !v.delegationCid) {
    return "delegationCid must be a non-empty string";
  }
  if (typeof v.spaceId !== "string" || !v.spaceId) {
    return "spaceId must be a non-empty string";
  }
  if (v.permissions !== undefined) {
    if (!Array.isArray(v.permissions)) {
      return "permissions, when present, must be an array";
    }
    for (let i = 0; i < v.permissions.length; i++) {
      const entry = v.permissions[i];
      if (!entry || typeof entry !== "object") {
        return `permissions[${i}] must be an object`;
      }
      const e = entry as Record<string, unknown>;
      if (typeof e.service !== "string" || !e.service) {
        return `permissions[${i}].service must be a non-empty string`;
      }
      if (typeof e.space !== "string") {
        return `permissions[${i}].space must be a string`;
      }
      if (typeof e.path !== "string") {
        return `permissions[${i}].path must be a string`;
      }
      if (!Array.isArray(e.actions) || e.actions.some((a) => typeof a !== "string" || !a)) {
        return `permissions[${i}].actions must be a non-empty string[]`;
      }
    }
  }
  return null;
}

/** The redeemed delegation must be for this CLI key and carry no private key material. */
function assertBoundToKey(parsed: unknown, did: string, localJwk: Record<string, unknown>): void {
  const delegation = parsed as Record<string, unknown> | null;
  const jwk = delegation?.jwk as Record<string, unknown> | undefined;
  if (
    typeof delegation?.verificationMethod !== "string" ||
    delegation.verificationMethod.split("#")[0] !== did.split("#")[0] ||
    !jwk || typeof jwk !== "object" || Array.isArray(jwk) ||
    jwk.kty !== "OKP" || jwk.crv !== "Ed25519" ||
    typeof jwk.x !== "string" || jwk.x !== localJwk.x ||
    "d" in jwk
  ) {
    throw new Error("Delegation is bound to a different CLI key.");
  }
}

/** A pasted OpenKey result: a short code (looked up and bound to this key) or the full delegation code. */
export async function delegationFromInput(input: string, did: string, options: AuthFlowOptions): Promise<DelegationData> {
  const trimmed = input.trim();
  let parsed: unknown;
  const shortCode = approvalCodeOf(trimmed);
  if (shortCode !== undefined) {
    if (!options.jwk) throw new Error("A CLI session key is required to retrieve a delegation.");
    const localJwk = publicJwk(options.jwk);
    // OpenKey consumes the code on redeem: a code an interrupted run already redeemed is finished from its local copy.
    const saved = options.profileName === undefined ? undefined : await pendingDelegationFor(options.profileName, shortCode);
    if (saved !== undefined) {
      try {
        assertBoundToKey(saved, did, localJwk);
      } catch (error) {
        await dropPendingDelegationFor(options.profileName!, shortCode);
        throw error;
      }
      return saved;
    }
    const apiHost = process.env.TC_OPENKEY_API_HOST ?? options.openkeyApiHost ??
      (options.openkeyHost && options.openkeyHost !== DEFAULT_OPENKEY_HOST
        ? options.openkeyHost : DEFAULT_OPENKEY_DEVICE_API_HOST);
    const response = await fetch(`${apiHost.replace(/\/$/, "")}/api/delegation-codes/${shortCode}`, {
      redirect: "error",
    });
    if (!response.ok) {
      throw Object.assign(new Error(response.status === 404
        ? "Delegation code not found or expired. A short code works only once and OpenKey no longer has this one (it was already used, it expired, or the CLI refused it). Approve again in OpenKey to get a new code."
        : `Could not retrieve delegation code (HTTP ${response.status}).`), { status: response.status });
    }
    const result = await response.json() as { delegation?: unknown };
    parsed = result.delegation;
    assertBoundToKey(parsed, did, localJwk);
    // Before the caller verifies or activates anything, so a kill from here on cannot lose the owner's approval.
    if (options.profileName !== undefined && validateDelegationCallbackPayload(parsed) === null) {
      // A first sign-in holds its new key only in memory until the login commits; a copy bound to a key that is
      // never saved could not be finished after a kill, so say what to do instead of keeping it.
      const stored = await ProfileManager.getKey(options.profileName) as Record<string, unknown> | null;
      if (stored?.x === localJwk.x) await savePendingDelegation(options.profileName, shortCode, parsed as DelegationData);
      else console.error("Note: this sign-in's key is not saved until the login commits, so an interrupted sign-in cannot be resumed; if this one is interrupted, approve again in OpenKey.");
    }
  } else {
    try {
      parsed = JSON.parse(trimmed);
    } catch {
      try {
        parsed = JSON.parse(Buffer.from(trimmed, "base64").toString("utf-8"));
      } catch {
        throw new Error("Invalid delegation code. Expected JSON, base64-encoded JSON, or XXXX-XXXX.");
      }
    }
  }
  const invalid = validateDelegationCallbackPayload(parsed);
  if (invalid) throw new Error(`Invalid delegation code: ${invalid}`);
  return parsed as DelegationData;
}

function shouldOpenBrowser(options: AuthFlowOptions): boolean {
  if (options.noPopup) return false;
  const env = process.env.TC_AUTH_NO_POPUP ?? process.env.TC_NO_POPUP;
  return env !== "1" && env !== "true";
}


async function pasteFlow(did: string, options: AuthFlowOptions = {}): Promise<DelegationData> {
  const authUrl = buildAuthUrl(did, options);

  console.error(`\nOpen this URL in a browser to authenticate:\n`);
  console.error(`  ${authUrl}\n`);
  if (options.expectedOwner !== undefined) console.error(`${ownerLinkNotice(options.profileName, options.expectedOwner)}\n`);

  const rl = createInterface({
    input: process.stdin,
    output: process.stderr,
  });

  return new Promise((resolve, reject) => {
    let answered = false;
    // `line` also fires for a final line without a newline when stdin ends;
    // `question` would drop it. Blank lines are not a code.
    rl.on("line", (input) => {
      if (answered || input.trim() === "") return;
      answered = true;
      rl.close();
      void delegationFromInput(input, did, options).then(resolve, reject);
    });
    rl.on("close", () => {
      if (answered) return;
      answered = true;
      reject(new CLIError(
        "PASTE_CODE_MISSING",
        `Stdin ended before a delegation code was pasted; no session was saved. Approve at ${authUrl} and pass the returned code on stdin.`,
        ExitCode.AUTH_REQUIRED,
        {
          approvalUrl: authUrl,
          hint: `Open ${authUrl}, approve, then pass the code on stdin followed by a newline.`,
        },
      ));
    });
    // On a TTY, readline takes Ctrl-C itself and would only pause (TC-1062).
    rl.on("SIGINT", () => {
      if (answered) return;
      answered = true;
      rl.close();
      reject(loginCancelled());
    });
    rl.setPrompt("Enter short code or paste full delegation code: ");
    rl.prompt();
  });
}

function loginCancelled(): CLIError {
  return new CLIError("CANCELLED", "Interrupted: tc auth login stopped before approval. No session was saved.", ExitCode.CANCELLED);
}
