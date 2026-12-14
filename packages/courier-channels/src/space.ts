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
