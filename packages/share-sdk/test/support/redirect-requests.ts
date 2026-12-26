// Runs the same share requests in any runtime (Bun directly, workerd as a bundled Worker) through that runtime's own
// fetch, against the plain-HTTP test server at `base`.
import { generateKey, seal, toBase64Url } from "@tinycloud/share-envelope";
import { buildShortLink } from "@tinycloud/share-envelope/links";
import { deliverCredentialInvitation, inspectShare } from "../../src/index.js";
import { openNativeShareLink, publishNativeShareLink } from "../../src/native-link.js";
import { lookupShareNetwork } from "../../src/share-network.js";

const API = "https://api.example";
const APP = "https://app.example";
export const LINK_ID = "lqdw5iopqq2tkkvjj6gbbi5vbv";
export const NETWORK = "urn:tinycloud:encryption:did:pkh:eip155:1:0x0000000000000000000000000000000000000001:share-0123456789abcdef";

const outcome = async (run: () => Promise<string>): Promise<string> => {
  try {
    return await run();
  } catch (error) {
    // A failed fetch is a TypeError in every runtime; only Bun adds a code of its own.
    if (error instanceof TypeError) return "TypeError";
    return error instanceof Error && "code" in error ? `${error.name}: ${String(error.code)}` : String(error);
  }
};

export async function sendShareRequests(base: string): Promise<Record<string, string>> {
  // The SDK accepts only https origins for these two services, so the caller's fetch sends them to the test server.
  const local = ((input: string | URL, init?: RequestInit) => fetch(String(input).replace(API, base), init)) as typeof fetch;
  const key = generateKey();
  const sealed = await seal(new TextEncoder().encode("signed envelope"), key);
  let link = buildShortLink({ origin: APP, type: "share", id: LINK_ID, key, bodyCid: sealed.cid });
  const token = `tc1:${toBase64Url(new TextEncoder().encode(JSON.stringify({ spaceId: "tinycloud:pkh:eip155:1:0x00000000000000000000000000000000000000aa:default", key: { d: "secret" }, version: 1 })))}`;
  return {
    network: await outcome(async () => (await lookupShareNetwork(base, NETWORK, fetch)).state),
    invitation: await outcome(async () => (await deliverCredentialInvitation({
      credentialsOrigin: API, receipt: { request: { returnLink: link }, admission: {}, proof: {} }, shareUrl: link, fetchFn: local,
    })).status),
    publish: await outcome(async () => {
      const created = await publishNativeShareLink({ token, kind: "recording", display: {}, linkOrigin: APP, apiOrigin: API, expiresAt: new Date(Date.now() + 86_400_000), fetch: local });
      link = created.link;
      return "published";
    }),
    open: await outcome(async () => (await openNativeShareLink(link, { trustedOrigins: [APP], apiOrigin: API, fetch: local })).kind),
    // The published body is not an addressed share, so a read that arrives fails on its contents.
    inspect: await outcome(async () => { await inspectShare(link, { apiOrigin: API, fetch: local }); return "inspected"; }),
  };
}
