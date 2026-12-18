// The held store's links to the package root. In the build, `store.ts`'s import of this file names `@tinycloud/sdk-core`
// itself (see tsup.config.ts), so the store throws the root's `CredentialError` class, not a second bundled copy. Source
// and tests keep the relative path.
export { CredentialError } from "../credentials/errors";
export { canonicalDigest } from "../credentials/digest";
