import { expect, test } from "bun:test";
import { CredentialError, canonicalDigest, type CredentialFlowDescriptor, type CredentialRequirement } from "@tinycloud/sdk-core";
import { CredentialsService } from "../src/credentials/service";
import { OpenCredentialsHttpTransport } from "../src/credentials/transport";
import type { CredentialAcquisitionTransport, CredentialRedirectResumeState, CredentialRedirectStore, CredentialRequestState } from "../src/credentials/types";

const HOLDER = "did:key:z6MkActive";
const REQUEST = "R".repeat(32);
const ORIGIN = "https://app.test";
const fixture = await Bun.file(new URL("../../sdk-core/test-fixtures/opencredentials-v1/golden-descriptor-digests.json", import.meta.url)).json() as { vectors: { descriptor: CredentialFlowDescriptor }[] };
const email = fixture.vectors[0]!.descriptor;
const requirement: CredentialRequirement = { type: "TinyCloudCredentialRequirement", version: 1, profile: { id: email.profile, version: 1 }, credentialType: { id: email.format.vct, version: 1 }, claims: { email: "reader@example.com" } };

const client = {
  credentialHolderDid: HOLDER,
  credentialHolderKid: `${HOLDER}#${HOLDER.slice("did:key:".length)}`,
  session: () => ({}) as never,
} as never;

class MemoryStore implements CredentialRedirectStore {
  constructor(public value: CredentialRedirectResumeState | undefined) {}
  async load() { return this.value; }
  async save(state: CredentialRedirectResumeState) { this.value = state; }
  async clear() { this.value = undefined; }
}

class BrokenClearStore extends MemoryStore {
  override async clear(): Promise<void> { throw new Error("storage is unavailable"); }
}

async function seededState(): Promise<CredentialRedirectResumeState> {
  return { type: "TinyCloudCredentialRedirectResume", version: 1, requestId: REQUEST, locator: REQUEST, verifier: "V".repeat(43), expiresAt: new Date(Date.now() + 600_000).toISOString(), correlationId: REQUEST, holderDid: HOLDER, descriptorDigest: await canonicalDigest(email), requirementDigest: await canonicalDigest(requirement), openerOrigin: ORIGIN };
}

function resume(store: MemoryStore, transport: CredentialAcquisitionTransport) {
  return new CredentialsService(client).acquire(requirement, { descriptor: email, interaction: "redirect", redirectStore: store, transport, openerOrigin: ORIGIN } as never);
}

const typedExpired = () => new Response(JSON.stringify({ type: "tinycloud.credentials/error/v1", code: "REQUEST_EXPIRED", recoverable: false, state: "expired", correlationId: "C".repeat(16) }), { status: 410 });

test("a typed expired answer to a request-scoped call clears the stored request", async () => {
  const store = new MemoryStore(await seededState());
  const transport = new OpenCredentialsHttpTransport(email, async () => typedExpired());
  await expect(resume(store, transport)).rejects.toMatchObject({ code: "REQUEST_EXPIRED", details: { state: "expired" } });
  expect(store.value).toBeUndefined();
});

test("a typed expired answer from issuer metadata does not clear the stored request", async () => {
  const store = new MemoryStore(await seededState());
  const before = store.value;
  const complete: CredentialRequestState = { type: "OpenCredentialsAcquisitionState", version: 1, requestId: REQUEST, transitionId: "complete", state: "complete", correlationId: REQUEST };
  const metadataExpired = new OpenCredentialsHttpTransport(email, async () => typedExpired());
  const transport = { state: async () => complete, result: async () => ({}), issuerMetadata: (signal?: AbortSignal) => metadataExpired.issuerMetadata(signal) } as unknown as CredentialAcquisitionTransport;
  await expect(resume(store, transport)).rejects.toMatchObject({ code: "REQUEST_EXPIRED" });
  expect(store.value).toEqual(before);
});

test("a storage failure while clearing a terminal request does not replace the issuer's failure", async () => {
  const store = new BrokenClearStore(await seededState());
  const exhausted = new CredentialError("VERIFICATION_FAILED", "The proof attempt limit was reached", { state: "proof_attempts_exhausted" });
  const transport = { state: async () => { throw exhausted; }, create: async () => { throw new Error("a resumed request must not be created again"); } } as unknown as CredentialAcquisitionTransport;
  await expect(resume(store, transport)).rejects.toMatchObject({ code: "VERIFICATION_FAILED", details: { state: "proof_attempts_exhausted" } });
});
