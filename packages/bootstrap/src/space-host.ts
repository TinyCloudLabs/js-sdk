/**
 * The `host` field of an account registry space record
 * (`spaces/<spaceId>` in the account registry space): the base URL of the
 * TinyCloud node that serves the space.
 *
 * A host is an origin only: `https://<hostname>[:port]`. Plain `http` is
 * accepted only for loopback hosts, for local development nodes. Paths,
 * queries, fragments and credentials are not part of a host.
 *
 * A record without `host` was written before this field existed; readers
 * treat it as served by their configured default TinyCloud node.
 */
export const SPACE_RECORD_HOST_FIELD = "host" as const;

const LOOPBACK_HOSTNAMES = new Set(["localhost", "127.0.0.1", "[::1]"]);
const MAX_HOST_LENGTH = 2048;

/**
 * Returns the canonical origin of `value` when it is a valid space host,
 * otherwise `undefined`. `https://Node.Example.com/` becomes
 * `https://node.example.com`.
 */
export function normalizeSpaceHost(value: unknown): string | undefined {
  if (typeof value !== "string" || value.length === 0 || value.length > MAX_HOST_LENGTH) {
    return undefined;
  }
  if (value.trim() !== value) return undefined;
  let url: URL;
  try {
    url = new URL(value);
  } catch {
    return undefined;
  }
  if (url.username !== "" || url.password !== "") return undefined;
  if (url.pathname !== "/" && url.pathname !== "") return undefined;
  if (url.search !== "" || url.hash !== "") return undefined;
  if (value.includes("?") || value.includes("#")) return undefined;
  if (url.hostname === "") return undefined;
  if (url.protocol === "https:") return url.origin;
  if (url.protocol === "http:" && LOOPBACK_HOSTNAMES.has(url.hostname)) return url.origin;
  return undefined;
}

/** True when `value` is already a canonical space host. */
export function isSpaceHost(value: unknown): value is string {
  return typeof value === "string" && normalizeSpaceHost(value) === value;
}
