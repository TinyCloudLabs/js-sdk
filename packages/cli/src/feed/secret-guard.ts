/**
 * Real-secret and bearer-link guard for Feed comment replies (`payload.replies[].text` and typed sitrep thread replies).
 * Ordinary HTTPS links and consent/delegation pages without secret query parameters pass through; private keys,
 * API tokens, JWTs, credential assignments, bearer URLs, query secret/code tokens, unslotted OpenKey one-tap links,
 * and Share `#` bearer fragments are refused without echoing any matched token.
 */

const SECRET_PATTERNS: ReadonlyArray<readonly [reason: string, pattern: RegExp]> = [
  ["a JWT", /\beyJ[A-Za-z0-9_-]{8,}\.[A-Za-z0-9_-]{8,}\.[A-Za-z0-9_-]{6,}/],
  ["a private key block", /-----BEGIN [A-Z ]*PRIVATE KEY-----/],
  ["an API key (sk-…)", /\bsk-(?:ant-|proj-|live-)?[A-Za-z0-9_-]{16,}/],
  ["a Stripe key", /\b[rsp]k_(?:live|test)_[A-Za-z0-9]{16,}/],
  ["a GitHub token", /\b(?:gh[pousr]_[A-Za-z0-9]{20,}|github_pat_[A-Za-z0-9_]{20,})/],
  ["a Slack token", /\bxox[abprs]-[A-Za-z0-9-]{10,}/],
  ["an AWS access key", /\b(?:AKIA|ASIA)[0-9A-Z]{16}\b/],
  ["a Google API key", /\bAIza[0-9A-Za-z_-]{35}/],
  ["a Linear API key", /\blin_(?:api|oauth)_[A-Za-z0-9]{20,}/],
  ["a GitLab token", /\bglpat-[A-Za-z0-9_-]{20,}/],
  ["an npm token", /\bnpm_[A-Za-z0-9]{30,}/],
  ["a Tailscale key", /\btskey-[A-Za-z0-9-]{10,}/],
  ["a hex private key", /\b0x[0-9a-fA-F]{64}\b/],
  ["a bearer token", /\bBearer\s+[A-Za-z0-9._~+/=-]{16,}/i],
  ["a credential assignment", /(?:\b|_)(?:api[_-]?key|secret|passw(?:or)?d|token|client[_-]?secret)\s*[:=]\s*["']?[^\s"']{8,}/i],
  ["a URL with an embedded password", /:\/\/[^/\s:@]+:[^/\s@]+@/],
  ["a Slack webhook URL", /\bhooks\.slack\.com\/(?:services|workflows|triggers)\/[A-Za-z0-9_/-]{8,}/i],
  ["a Discord webhook URL", /\b(?:(?:ptb|canary)\.)?discord(?:app)?\.com\/api\/(?:v\d+\/)?webhooks\/\d+\/[A-Za-z0-9_-]{8,}/i],
  ["a Telegram bot token URL", /\bapi\.telegram\.org\/(?:file\/)?bot\d+:[A-Za-z0-9_-]{20,}/i],
  ["a signed storage URL", /[?&#]x-goog-signature=/i],
  ["a URL carrying a code or token", /[?&#](?:code|token|access_token|id_token|refresh_token|client_secret|api_key|apikey|key|password|user_code|sig|signature|x-amz-signature)=/i],
  ["an OpenKey one-tap approval link", /\bopenkey\.so\/a\/[A-Za-z0-9]/i],
  ["a Share link carrying a bearer fragment", /#(?:tc1=|v=\d+&p=|v=\d+&(?:[^#\s&]+&)*k=|k=[^#\s&]+&(?:[^#\s&]+&)*v=\d+)/],
];

const LINK_IN_TEXT = /\bhttps?:[\\/]{2}[^\s<>"'`]+/gi;

function parsedLinks(text: string): string[] {
  const out: string[] = [];
  const add = (candidate: string) => {
    try {
      out.push(new URL(candidate).href);
    } catch {
      // Ignore non-URL strings.
    }
  };
  add(text);
  for (const match of text.matchAll(LINK_IN_TEXT)) {
    add(match[0].replace(/[.,;:!?)\]}]+$/, ""));
  }
  return out;
}

function isOneTapLink(href: string): boolean {
  let url: URL;
  try {
    url = new URL(href);
  } catch {
    return false;
  }
  const host = url.hostname.replace(/\.+$/, "");
  if (host !== "openkey.so" && !host.endsWith(".openkey.so")) return false;
  let path: string;
  try {
    path = decodeURIComponent(url.pathname);
  } catch {
    return true;
  }
  return path.split("/").find((segment) => segment !== "")?.toLowerCase() === "a";
}

function patternReason(text: string): string | undefined {
  for (const [reason, pattern] of SECRET_PATTERNS) {
    if (pattern.test(text)) return reason;
  }
  return undefined;
}

const HTML_NAMED_ENTITIES: Record<string, string> = {
  amp: "&", sol: "/", colon: ":", period: ".", num: "#", quest: "?", equals: "=", percnt: "%", lt: "<", gt: ">", quot: '"', apos: "'",
};
const DECODE_ROUNDS_MAX = 4;

/** One round of the decodings a browser or a redirect applies to a link: HTML character references and %XX escapes. */
function decodeOnce(text: string): string {
  const unentitied = text.replace(/&(?:#x([0-9a-f]{1,6})|#(\d{1,7})|([a-z]{2,8}));?/gi, (whole, hex?: string, dec?: string, name?: string) => {
    if (hex || dec) {
      const code = hex ? Number.parseInt(hex, 16) : Number.parseInt(dec!, 10);
      return code > 0 && code <= 0x10ffff ? String.fromCodePoint(code) : whole;
    }
    return name ? (HTML_NAMED_ENTITIES[name.toLowerCase()] ?? whole) : whole;
  });
  return unentitied.replace(/(?:%[0-9a-f]{2})+/gi, (run) => {
    try {
      return decodeURIComponent(run);
    } catch {
      return run.replace(/%([0-9a-f]{2})/gi, (_m, hex: string) => String.fromCharCode(Number.parseInt(hex, 16)));
    }
  });
}

/**
 * `text` and each distinct decoded form of it, so percent-encoded URLs and HTML character references are scanned in
 * decoded form. Bounded rounds.
 */
function decodedLayers(text: string): string[] {
  const layers = [text];
  let current = text;
  for (let round = 0; round < DECODE_ROUNDS_MAX; round++) {
    const next = decodeOnce(current);
    if (next === current) break;
    layers.push(next);
    current = next;
  }
  return layers;
}

/** Returns a safe category label if `text` appears to contain a real secret or bearer approval link; otherwise undefined. */
export function findFeedReplySecret(text: string): string | undefined {
  for (const layer of decodedLayers(text)) {
    const direct = patternReason(layer);
    if (direct) return direct;
    for (const href of parsedLinks(layer)) {
      const nested = patternReason(href);
      if (nested) return nested;
      if (isOneTapLink(href)) return "an OpenKey one-tap approval link";
    }
  }
  return undefined;
}
