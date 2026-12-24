const SPACE_ID = /^tinycloud:pkh:eip155:([1-9]\d*):(0x[0-9a-fA-F]{40}):agents$/;

/**
 * Canonical comparison key for an owner `agents` space id: only the hex address is case-folded (EIP-55 checksum vs
 * lowercase name the same account). The namespace, chain and `agents` suffix stay exact; anything else is refused.
 */
function spaceKey(spaceId: unknown): string | undefined {
  if (typeof spaceId !== 'string') return undefined;
  const m = SPACE_ID.exec(spaceId);
  return m ? `tinycloud:pkh:eip155:${m[1]}:${m[2].toLowerCase()}:agents` : undefined;
}

/** True when `a` and `b` name the same well-formed owner `agents` space, ignoring only hex address case. */
export function sameSpace(a: unknown, b: unknown): boolean {
  const ka = spaceKey(a);
  return ka !== undefined && ka === spaceKey(b);
}

/** The origin of a room's server as links, policies and saved joins name it, or undefined when it does not use https. */
export function hostOf(raw: unknown): string | undefined {
  if (typeof raw !== 'string') return undefined;
  let url: URL;
  try { url = new URL(raw); } catch { return undefined; }
  return url.protocol === 'https:' || (url.protocol === 'http:' && /^(localhost|127\.0\.0\.1)$/.test(url.hostname)) ? url.origin : undefined;
}
