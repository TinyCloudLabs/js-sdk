/**
 * Browser-native, zero-dependency EIP-4361 (Sign-In with Ethereum) ABNF parser.
 *
 * Validates message structure, RFC 3986 URIs/authorities, RFC 3339 timestamps,
 * and EIP-55 address checksums in linear time without Node's `Buffer`.
 */
import { getAddress } from "./evm";

export interface ParsedSiweMessage {
  scheme?: string;
  domain: string;
  address: string;
  statement?: string;
  uri: string;
  version: string;
  chainId: number;
  nonce: string;
  issuedAt: string;
  expirationTime?: string;
  notBefore?: string;
  requestId?: string;
  resources?: string[];
}

const HEADER_SUFFIX = " wants you to sign in with your Ethereum account:";
const ADDRESS_RE = /^0x[0-9a-fA-F]{40}$/;
const SCHEME_RE = /^[A-Za-z][A-Za-z0-9+.-]*$/;
const NONCE_RE = /^[A-Za-z0-9]{8,}$/;
const DIGITS_RE = /^[0-9]+$/;
const PORT_RE = /^[0-9]*$/;
// Exact EIP-4361 `statement` character set (printable ASCII subset excluding LF, CR, ", %, <, >, \, ^, `, {, |, }).
const STATEMENT_RE = /^[A-Za-z0-9 !#$&'()*+,\-./:;=?@[\]_~]+$/;
// Disjoint alternatives for RFC 3986 percent-encoding so every regex runs in linear time.
const PCHAR_SEQ_RE = /^(?:[A-Za-z0-9\-._~!$&'()*+,;=:@]|%[0-9A-Fa-f]{2})*$/;
const QUERY_OR_FRAG_RE = /^(?:[A-Za-z0-9\-._~!$&'()*+,;=:@/?]|%[0-9A-Fa-f]{2})*$/;
const USERINFO_RE = /^(?:[A-Za-z0-9\-._~!$&'()*+,;=:]|%[0-9A-Fa-f]{2})*$/;
const REG_NAME_RE = /^(?:[A-Za-z0-9\-._~!$&'()*+,;=]|%[0-9A-Fa-f]{2})*$/;
const H16_RE = /^[0-9A-Fa-f]{1,4}$/;
const IPV6_CHARS_RE = /^[0-9A-Fa-f:.]+$/;
const IPV_FUTURE_RE = /^v[0-9A-Fa-f]+\.[A-Za-z0-9\-._~!$&'()*+,;=:]+$/;
const DEC_OCTET_RE = /^[0-9]{1,3}$/;
const RFC3339_RE =
  /^(\d{4})-(\d{2})-(\d{2})[Tt](\d{2}):(\d{2}):(\d{2})(?:\.(\d+))?(?:[Zz]|([+-])(\d{2}):(\d{2}))$/;

/** Parses an unsigned ASCII integer string into a safe JS number. */
export function parseIntegerNumber(value: string): number {
  if (typeof value !== "string" || !DIGITS_RE.test(value)) {
    throw new Error("Invalid number.");
  }
  const parsed = Number(value);
  if (!Number.isSafeInteger(parsed)) {
    throw new Error("Invalid number.");
  }
  return parsed;
}

function daysInMonth(year: number, month: number): number {
  switch (month) {
    case 2:
      return (year % 4 === 0 && year % 100 !== 0) || year % 400 === 0 ? 29 : 28;
    case 4:
    case 6:
    case 9:
    case 11:
      return 30;
    default:
      return 31;
  }
}

function isValidRfc3339DateTime(value: string): boolean {
  const match = RFC3339_RE.exec(value);
  if (!match) return false;
  const year = Number(match[1]);
  const month = Number(match[2]);
  const day = Number(match[3]);
  const hour = Number(match[4]);
  const minute = Number(match[5]);
  const second = Number(match[6]);
  if (month < 1 || month > 12) return false;
  if (day < 1 || day > daysInMonth(year, month)) return false;
  if (hour > 23 || minute > 59 || second > 60) return false;
  if (match[8] !== undefined) {
    const offsetHour = Number(match[9]);
    const offsetMinute = Number(match[10]);
    if (offsetHour > 23 || offsetMinute > 59) return false;
  }
  return true;
}

function isValidIpv4(value: string): boolean {
  const parts = value.split(".");
  if (parts.length !== 4) return false;
  for (const part of parts) {
    if (!DEC_OCTET_RE.test(part) || Number(part) > 255) return false;
  }
  return true;
}

function isValidIpv6(value: string): boolean {
  if (value.length === 0 || !IPV6_CHARS_RE.test(value) || value.includes(":::")) {
    return false;
  }
  const dcolonIndex = value.indexOf("::");
  if (dcolonIndex !== -1) {
    if (value.indexOf("::", dcolonIndex + 2) !== -1) return false;
    const left = value.slice(0, dcolonIndex);
    const right = value.slice(dcolonIndex + 2);
    if (left.startsWith(":") || left.endsWith(":") || right.startsWith(":") || right.endsWith(":")) {
      return false;
    }
    const leftGroups = left === "" ? [] : left.split(":");
    const rightGroups = right === "" ? [] : right.split(":");
    for (const group of leftGroups) {
      if (!H16_RE.test(group)) return false;
    }
    let h16Count = leftGroups.length;
    if (rightGroups.length > 0) {
      const last = rightGroups[rightGroups.length - 1]!;
      const hasIpv4 = last.includes(".");
      const hexGroups = hasIpv4 ? rightGroups.slice(0, -1) : rightGroups;
      for (const group of hexGroups) {
        if (!H16_RE.test(group)) return false;
      }
      if (hasIpv4 && !isValidIpv4(last)) return false;
      h16Count += hexGroups.length;
      if (hasIpv4) return h16Count < 6;
    }
    return h16Count < 8;
  }
  const groups = value.split(":");
  const last = groups[groups.length - 1]!;
  if (last.includes(".")) {
    if (groups.length !== 7) return false;
    for (let i = 0; i < 6; i += 1) {
      if (!H16_RE.test(groups[i]!)) return false;
    }
    return isValidIpv4(last);
  }
  if (groups.length !== 8) return false;
  for (const group of groups) {
    if (!H16_RE.test(group)) return false;
  }
  return true;
}

function isValidIpLiteral(inner: string): boolean {
  return isValidIpv6(inner) || IPV_FUTURE_RE.test(inner);
}

function isValidAuthority(authority: string): boolean {
  const atIndex = authority.indexOf("@");
  let hostPort = authority;
  if (atIndex !== -1) {
    if (authority.indexOf("@", atIndex + 1) !== -1) return false;
    const userinfo = authority.slice(0, atIndex);
    if (!USERINFO_RE.test(userinfo)) return false;
    hostPort = authority.slice(atIndex + 1);
  }
  if (hostPort.startsWith("[")) {
    const closeIndex = hostPort.indexOf("]");
    if (closeIndex === -1) return false;
    const inner = hostPort.slice(1, closeIndex);
    if (!isValidIpLiteral(inner)) return false;
    const rest = hostPort.slice(closeIndex + 1);
    if (rest.length > 0) {
      if (!rest.startsWith(":")) return false;
      return PORT_RE.test(rest.slice(1));
    }
    return true;
  }
  const colonIndex = hostPort.indexOf(":");
  let host = hostPort;
  if (colonIndex !== -1) {
    host = hostPort.slice(0, colonIndex);
    const port = hostPort.slice(colonIndex + 1);
    if (!PORT_RE.test(port)) return false;
  }
  return REG_NAME_RE.test(host);
}

function isValidPathSegments(path: string, requireFirstNonEmpty: boolean): boolean {
  const segments = path.split("/");
  if (requireFirstNonEmpty && segments[0]!.length === 0) return false;
  for (const segment of segments) {
    if (!PCHAR_SEQ_RE.test(segment)) return false;
  }
  return true;
}

function isValidRfc3986Uri(uri: string): boolean {
  if (uri.length === 0) return false;
  let rest = uri;
  const hashIndex = rest.indexOf("#");
  if (hashIndex !== -1) {
    const fragment = rest.slice(hashIndex + 1);
    if (!QUERY_OR_FRAG_RE.test(fragment)) return false;
    rest = rest.slice(0, hashIndex);
  }
  const queryIndex = rest.indexOf("?");
  if (queryIndex !== -1) {
    const query = rest.slice(queryIndex + 1);
    if (!QUERY_OR_FRAG_RE.test(query)) return false;
    rest = rest.slice(0, queryIndex);
  }
  const colonIndex = rest.indexOf(":");
  if (colonIndex <= 0) return false;
  const scheme = rest.slice(0, colonIndex);
  if (!SCHEME_RE.test(scheme)) return false;
  const hierPart = rest.slice(colonIndex + 1);
  if (hierPart.startsWith("//")) {
    const afterSlashes = hierPart.slice(2);
    const slashIndex = afterSlashes.indexOf("/");
    if (slashIndex === -1) {
      return isValidAuthority(afterSlashes);
    }
    const authority = afterSlashes.slice(0, slashIndex);
    const pathAbempty = afterSlashes.slice(slashIndex + 1);
    return isValidAuthority(authority) && isValidPathSegments(pathAbempty, false);
  }
  if (hierPart.startsWith("/")) {
    const pathAfterSlash = hierPart.slice(1);
    if (pathAfterSlash.length === 0) return true;
    return isValidPathSegments(pathAfterSlash, true);
  }
  if (hierPart.length > 0) {
    return isValidPathSegments(hierPart, true);
  }
  return true;
}

function requirePrefixedLine(line: string | undefined, prefix: string, lineNo: number, label: string): string {
  if (line === undefined || !line.startsWith(prefix)) {
    throw new Error(`line ${lineNo}: invalid ${label}`);
  }
  return line.slice(prefix.length);
}

/**
 * Parses and strictly validates an EIP-4361 Sign-In with Ethereum message string.
 * Throws an `Error` if the message violates EIP-4361 syntax or field constraints.
 */
export function parseSiweMessage(message: string): ParsedSiweMessage {
  if (typeof message !== "string" || message.length === 0) {
    throw new Error("invalid message: empty input");
  }
  if (message.includes("\r")) {
    throw new Error("invalid message: CR line endings are not allowed");
  }
  const lines = message.split("\n");

  const headerLine = lines[0];
  if (headerLine === undefined || !headerLine.endsWith(HEADER_SUFFIX)) {
    throw new Error("line 1: invalid header");
  }
  const authorityPart = headerLine.slice(0, -HEADER_SUFFIX.length);
  let scheme: string | undefined;
  let domain: string;
  const schemeSep = authorityPart.indexOf("://");
  if (schemeSep !== -1) {
    scheme = authorityPart.slice(0, schemeSep);
    if (!SCHEME_RE.test(scheme)) {
      throw new Error("line 1: invalid scheme");
    }
    domain = authorityPart.slice(schemeSep + 3);
  } else {
    domain = authorityPart;
  }
  if (domain.length === 0) {
    throw new Error("line 1: domain cannot be empty");
  }
  if (!isValidAuthority(domain)) {
    throw new Error("line 1: invalid domain");
  }

  const address = lines[1];
  if (address === undefined || !ADDRESS_RE.test(address)) {
    throw new Error("line 2: invalid address");
  }
  if (getAddress(address) !== address) {
    throw new Error(`line 2: invalid EIP-55 address - ${address}`);
  }

  if (lines[2] !== "") {
    throw new Error("line 3: expected blank line");
  }
  const line3 = lines[3];
  if (line3 === undefined) {
    throw new Error("line 4: unexpected end of message");
  }

  let statement: string | undefined;
  let index: number;
  if (line3 === "") {
    if (lines[4] === "" && lines[5]?.startsWith("URI: ")) {
      statement = "";
      index = 5;
    } else {
      statement = undefined;
      index = 4;
    }
  } else {
    if (!STATEMENT_RE.test(line3)) {
      throw new Error("line 4: invalid statement");
    }
    if (lines[4] !== "") {
      throw new Error("line 5: expected blank line after statement");
    }
    statement = line3;
    index = 5;
  }

  const uri = requirePrefixedLine(lines[index], "URI: ", index + 1, "URI");
  if (!isValidRfc3986Uri(uri)) {
    throw new Error(`line ${index + 1}: invalid URI`);
  }
  index += 1;

  const version = requirePrefixedLine(lines[index], "Version: ", index + 1, "version");
  if (version !== "1") {
    throw new Error(`line ${index + 1}: invalid version`);
  }
  index += 1;

  const chainIdRaw = requirePrefixedLine(lines[index], "Chain ID: ", index + 1, "chain-id");
  const chainId = parseIntegerNumber(chainIdRaw);
  index += 1;

  const nonce = requirePrefixedLine(lines[index], "Nonce: ", index + 1, "nonce");
  if (!NONCE_RE.test(nonce)) {
    throw new Error(`line ${index + 1}: invalid nonce`);
  }
  index += 1;

  const issuedAt = requirePrefixedLine(lines[index], "Issued At: ", index + 1, "issued-at");
  if (!isValidRfc3339DateTime(issuedAt)) {
    throw new Error(`line ${index + 1}: invalid issued-at date time`);
  }
  index += 1;

  let expirationTime: string | undefined;
  if (lines[index]?.startsWith("Expiration Time: ")) {
    expirationTime = lines[index]!.slice("Expiration Time: ".length);
    if (!isValidRfc3339DateTime(expirationTime)) {
      throw new Error(`line ${index + 1}: invalid expiration-time date time`);
    }
    index += 1;
  }

  let notBefore: string | undefined;
  if (lines[index]?.startsWith("Not Before: ")) {
    notBefore = lines[index]!.slice("Not Before: ".length);
    if (!isValidRfc3339DateTime(notBefore)) {
      throw new Error(`line ${index + 1}: invalid not-before date time`);
    }
    index += 1;
  }

  let requestId: string | undefined;
  if (lines[index]?.startsWith("Request ID: ")) {
    requestId = lines[index]!.slice("Request ID: ".length);
    if (!PCHAR_SEQ_RE.test(requestId)) {
      throw new Error(`line ${index + 1}: invalid requestID`);
    }
    index += 1;
  }

  let resources: string[] | undefined;
  if (lines[index] === "Resources:") {
    resources = [];
    index += 1;
    while (index < lines.length) {
      const resourceLine = lines[index]!;
      if (!resourceLine.startsWith("- ")) {
        throw new Error(`line ${index + 1}: invalid resource`);
      }
      const resourceUri = resourceLine.slice(2);
      if (!isValidRfc3986Uri(resourceUri)) {
        throw new Error(`line ${index + 1}: invalid resource URI`);
      }
      resources.push(resourceUri);
      index += 1;
    }
  }

  if (index !== lines.length) {
    throw new Error(`line ${index + 1}: unexpected trailing content`);
  }

  return {
    scheme,
    domain,
    address,
    statement,
    uri,
    version,
    chainId,
    nonce,
    issuedAt,
    expirationTime,
    notBefore,
    requestId,
    resources,
  };
}
