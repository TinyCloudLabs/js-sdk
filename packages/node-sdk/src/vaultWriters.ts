/**
 * Vault writer proofs backed by owner sessions (TC-2944).
 *
 * A writer is a session key the space owner delegated to directly with a
 * signed SIWE (no proof chain) that grants `tinycloud.kv/put` over the entry.
 * Readers verify that delegation and the session key's signature locally, so
 * no node or registry is trusted for who wrote a value.
 */

import { parseSignedSiweCacao, verifyDidKeyEd25519Signature, type SignedSiweCacao } from "@tinycloud/sdk-core";
import type { ServiceSession, VaultVersionStore, VaultWriterAuthority } from "@tinycloud/sdk-services";

const KV_PUT = "tinycloud.kv/put";

const lowerAddresses = (value: string): string =>
  value.replace(/0x[0-9a-fA-F]{40}/g, (address) => address.toLowerCase());

/** `did:pkh:…` owner of a `tinycloud:pkh:eip155:<chain>:<address>:<name>` space; undefined for any other owner. */
function pkhSpaceOwner(spaceId: string): string | undefined {
  const match = /^tinycloud:(pkh:eip155:\d+:0x[0-9a-fA-F]{40}):[^:/]+$/.exec(spaceId);
  return match === null ? undefined : `did:${match[1]}`;
}

/**
 * The delegated key's DID when `delegation` is an owner-direct SIWE, valid at
 * `at` (ms), granting an unconditioned `tinycloud.kv/put` over `vault/<key>`.
 */
async function ownerAuthorizedWriter(
  delegation: string,
  spaceId: string,
  key: string,
  at: number,
): Promise<string | undefined> {
  const owner = pkhSpaceOwner(spaceId);
  if (owner === undefined) return undefined;
  let cacao: SignedSiweCacao;
  try {
    cacao = await parseSignedSiweCacao(delegation);
  } catch {
    return undefined;
  }
  if (cacao.proofs.length !== 0 || lowerAddresses(cacao.issuer) !== lowerAddresses(owner)) return undefined;
  const start = Date.parse(cacao.notBefore ?? cacao.issuedAt);
  const end = cacao.expiresAt === undefined ? Number.POSITIVE_INFINITY : Date.parse(cacao.expiresAt);
  if (!(at >= start && at <= end)) return undefined;
  const target = lowerAddresses(`${spaceId}/kv/vault/${key}`);
  const granted = Object.entries(cacao.attenuation).some(([resource, abilities]) => {
    const scope = lowerAddresses(resource);
    const covers = target === scope || target.startsWith(scope.endsWith("/") ? scope : `${scope}/`);
    return covers && (abilities[KV_PUT] ?? []).some((caveat) =>
      typeof caveat === "object" && caveat !== null && Object.keys(caveat).length === 0);
  });
  if (!granted) return undefined;
  const writer = cacao.audience.split("#")[0]!;
  return writer.startsWith("did:key:z6Mk") ? writer : undefined;
}

export interface VaultWriterOptions {
  /** The session that writes; undefined when signed out. */
  readonly session: () => ServiceSession | undefined;
  readonly sign: (bytes: Uint8Array, jwk: object) => Promise<Uint8Array>;
  readonly versions: VaultVersionStore;
  readonly requireSigned?: boolean;
}

export function createVaultWriterAuthority(options: VaultWriterOptions): VaultWriterAuthority {
  return {
    versions: options.versions,
    ...(options.requireSigned === undefined ? {} : { requireSigned: options.requireSigned }),
    async signer(spaceId, key) {
      const session = options.session();
      if (session === undefined) return undefined;
      const delegation = session.delegationHeader.Authorization;
      // Sign only what readers will accept; other sessions write unsigned values.
      const writer = await ownerAuthorizedWriter(delegation, spaceId, key, Date.now());
      if (writer === undefined || writer !== session.verificationMethod.split("#")[0]) return undefined;
      return { delegation, sign: (payload) => options.sign(payload, session.jwk) };
    },
    async verify(claim) {
      const writer = await ownerAuthorizedWriter(claim.delegation, claim.spaceId, claim.key, claim.version);
      return writer !== undefined && verifyDidKeyEd25519Signature(writer, claim.payload, claim.signature);
    },
  };
}
