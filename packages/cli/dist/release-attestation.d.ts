/** Resolves when npm's `name@version` is `integrity` and carries provenance from the Release workflow; throws `VerificationError`. */
declare function releaseAttestationVerifier(tufCachePath: string): (name: string, version: string, integrity: string) => Promise<void>;

export { releaseAttestationVerifier };
