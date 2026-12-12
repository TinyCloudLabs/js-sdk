/**
 * Team spaces against a real local Node with a pinned org issuer.
 *
 *   TC_TEST_SERVER=http://127.0.0.1:9000 [TC_TEST_ORG_ISSUER=/path/org-issuer.json] bun test team-space-live.test.ts
 *
 * The org issuer file holds `{ seed, publicKey, did, kid }` (seed: raw 32-byte
 * Ed25519 key, base64url). The Node must pin that issuer for the org-membership
 * rows. Without the file the suite is skipped. No key material is logged.
 *
 * Proves:
 * - the admin creates a team space naming the org issuer;
 * - a member with an org-membership credential joins, writes under
 *   `shared/<its EIP-55 address>/`, and reads and lists all of `shared/`;
 * - a member cannot write into another member's folder;
 * - a credential signed by an unpinned key, or naming another account, is
 *   refused at mint.
 */
import { beforeAll, describe, expect, setDefaultTimeout, test } from "bun:test";
import { existsSync, readFileSync } from "node:fs";
import { ed25519 } from "@noble/curves/ed25519";
import { sha256 } from "@noble/hashes/sha256";
import { PrivateKeySigner, TinyCloudNode, type TeamSpace, type TeamSpaceMembership, type TinyCloudNodeConfig } from "@tinycloud/node-sdk";
import { canonicalDigest, type VerifiedCredential } from "@tinycloud/sdk-core";
import { Wallet } from "ethers";
import { checkServerHealth, SERVER_URL } from "./setup";

setDefaultTimeout(120_000);

const ISSUER_FILE = process.env.TC_TEST_ORG_ISSUER ?? "/tmp/naomi-teamspace-e2e/org-issuer.json";
const ALLOW_INSECURE_LOCALHOST = (() => {
  try {
    const url = new URL(SERVER_URL);
    return url.protocol === "http:" && ["localhost", "127.0.0.1", "[::1]"].includes(url.hostname);
  } catch {
    return false;
  }
})();
const issuerFile = existsSync(ISSUER_FILE) ? (JSON.parse(readFileSync(ISSUER_FILE, "utf8")) as { seed: string; did: string; kid: string }) : undefined;
const PAID = Buffer.from(sha256(new TextEncoder().encode("team-space-live/paid"))).toString("base64url");
const FREE = Buffer.from(sha256(new TextEncoder().encode("team-space-live/free"))).toString("base64url");
const DAY_SECONDS = 86_400;

const config = {
  host: SERVER_URL,
  tinycloudFallbackHosts: [SERVER_URL],
  autoDiscoverLocalNode: false,
  enablePublicSpace: false,
  autoCreateSpace: true,
} satisfies Partial<TinyCloudNodeConfig>;

const b64 = (value: string | Uint8Array) => Buffer.from(value).toString("base64url");
const rfc3339 = (seconds: number) => new Date(seconds * 1000).toISOString().replace(/\.000Z$/, "Z");

/** An org-membership SD-JWT for `accountDid`, signed with `seed`, as the org issuer would issue it. */
async function orgCredential(input: { seed: Uint8Array; issuerDid: string; kid: string; accountDid: string; claims: Record<string, string> }): Promise<VerifiedCredential> {
  const iat = Math.floor(Date.now() / 1000) - 60;
  const exp = iat + 365 * DAY_SECONDS;
  const jti = crypto.randomUUID();
  const disclosures = Object.entries(input.claims).map(([name, value]) => b64(JSON.stringify([b64(crypto.getRandomValues(new Uint8Array(16))), name, value])));
  const header = b64(JSON.stringify({ alg: "EdDSA", typ: "vc+sd-jwt", kid: input.kid }));
  const payload = b64(JSON.stringify({
    iss: input.issuerDid,
    sub: input.accountDid,
    iat,
    nbf: iat,
    exp,
    jti,
    vct: "opencredentials.org-membership/v1",
    profile: "tinycloud.org-membership/v1",
    profileVersion: 1,
    descriptorDigest: PAID,
    holderBinding: { did: input.accountDid, signingDomain: "tinycloud.credentials/org-binding/v1" },
    _sd: disclosures.map((disclosure) => b64(sha256(new TextEncoder().encode(disclosure)))),
    _sd_alg: "sha-256",
  }));
  const signature = b64(ed25519.sign(new TextEncoder().encode(`${header}.${payload}`), input.seed));
  const credential = `${header}.${payload}.${signature}~${disclosures.join("~")}~`;
  const now = new Date().toISOString();
  return {
    type: "OpenCredentialsIssuedCredential",
    version: 1,
    protocol: "tinycloud.credentials/acquisition/v1",
    profile: { id: "tinycloud.org-membership/v1", version: 1 },
    credentialType: { id: "opencredentials.org-membership/v1", version: 1 },
    schema: "opencredentials.org-membership/v1",
    format: "vc+sd-jwt",
    issuerDid: input.issuerDid,
    issuerKid: input.kid,
    subjectDid: input.accountDid,
    holderDid: input.accountDid,
    claims: input.claims,
    claimsDigest: await canonicalDigest(input.claims),
    descriptorDigest: PAID,
    credentialId: jti,
    issuedAt: rfc3339(iat),
    notBefore: rfc3339(iat),
    expiresAt: rfc3339(exp),
    status: { method: "none", freshnessSeconds: DAY_SECONDS },
    credential,
    verifiedAt: now,
    credentialDigest: b64(sha256(new TextEncoder().encode(credential))),
    statusCheckedAt: now,
  };
}

/**
 * A member account. Its sign-in covers its own `credentials` space (kv on
 * `v1/`): the Node admits a credential only for the account whose root
 * authorization controls the space the credential is kept in.
 */
async function signedIn(): Promise<TinyCloudNode> {
  const node = new TinyCloudNode({
    ...config,
    signer: new PrivateKeySigner(Wallet.createRandom().privateKey.slice(2)),
    manifest: {
      app_id: "xyz.tinycloud.team-space-live",
      name: "team space live test",
      space: "default",
      prefix: "",
      defaults: false,
      includePublicSpace: false,
      permissions: [
        { service: "tinycloud.capabilities", path: "", skipPrefix: true, actions: ["tinycloud.capabilities/read"] },
        { service: "tinycloud.kv", path: "", skipPrefix: true, actions: ["tinycloud.kv/get", "tinycloud.kv/put", "tinycloud.kv/list", "tinycloud.kv/metadata"] },
        { service: "tinycloud.kv", space: "credentials", path: "v1/", skipPrefix: true, actions: ["tinycloud.kv/get", "tinycloud.kv/put", "tinycloud.kv/list", "tinycloud.kv/metadata"] },
      ],
    },
  });
  await node.signIn();
  return node;
}

/**
 * A team-space admin: full kv on `space`, plus decrypt on its own default
 * network's `share/` prefix (the team key is a named key there, and a policy
 * owner must hold every capability its ceiling grants). Its default
 * encryption network exists, as account setup leaves it.
 */
async function signedInOwner(space: string): Promise<TinyCloudNode> {
  const wallet = Wallet.createRandom();
  const network = `urn:tinycloud:encryption:did:pkh:eip155:1:${wallet.address}:default`;
  const node = new TinyCloudNode({
    ...config,
    signer: new PrivateKeySigner(wallet.privateKey.slice(2)),
    manifest: {
      app_id: "xyz.tinycloud.team-space-live",
      name: "team space live test",
      space,
      prefix: "",
      defaults: false,
      includePublicSpace: false,
      permissions: [
        { service: "tinycloud.capabilities", path: "", skipPrefix: true, actions: ["tinycloud.capabilities/read"] },
        { service: "tinycloud.kv", path: "", skipPrefix: true, actions: ["tinycloud.kv/get", "tinycloud.kv/put", "tinycloud.kv/del", "tinycloud.kv/list", "tinycloud.kv/metadata"] },
        { service: "tinycloud.encryption", path: `${network}/share/`, skipPrefix: true, actions: ["tinycloud.encryption/decrypt"] },
        { service: "tinycloud.encryption", path: network, skipPrefix: true, actions: ["tinycloud.encryption/network.create"] },
      ],
    },
  });
  await node.signIn();
  expect(node.getDefaultEncryptionNetworkId()).toBe(network);
  await node.ensureEncryptionNetwork(network);
  return node;
}

/** The refusal code the Node sent (`policy delegation rejected: ... <code>`). */
async function refusal(run: () => Promise<unknown>): Promise<string> {
  try {
    await run();
  } catch (error) {
    return error instanceof Error ? error.message : String(error);
  }
  return "admitted";
}

describe.skipIf(issuerFile === undefined)("team space (live)", () => {
  const issuer = issuerFile!;
  const seed = issuer === undefined ? new Uint8Array(32) : new Uint8Array(Buffer.from(issuer.seed, "base64url"));
  let admin: TinyCloudNode;
  let teamSpace: TeamSpace;
  let alice: TinyCloudNode;
  let bob: TinyCloudNode;
  let aliceIn: TeamSpaceMembership;
  let bobIn: TeamSpaceMembership;

  beforeAll(checkServerHealth);

  test("the admin creates a team space naming the org issuer", async () => {
    admin = await signedInOwner("team");
    teamSpace = await admin.createTeamSpace({ name: "team", org: { issuerDid: issuer.did, descriptorDigests: { paid: PAID, free: FREE } } });
    expect(teamSpace.sharedResource).toBe(`${teamSpace.spaceId}/kv/shared`);
    expect(teamSpace.policy.credentialRequirement.issuerDid).toBe(issuer.did);
    expect(teamSpace.requirement.admittedRows?.map((row) => row.descriptorDigest)).toEqual([PAID, FREE]);
  });

  test("members join with their org credential and write under their own folder", async () => {
    // The handle carries no secret and is handed over as JSON.
    const handle = JSON.parse(JSON.stringify(teamSpace)) as TeamSpace;
    alice = await signedIn();
    bob = await signedIn();
    aliceIn = await alice.joinTeamSpace({ teamSpace: handle, allowInsecureLocalhost: ALLOW_INSECURE_LOCALHOST, credential: await orgCredential({ seed, issuerDid: issuer.did, kid: issuer.kid, accountDid: alice.did, claims: { role: "member", membershipType: "staff" } }) });
    bobIn = await bob.joinTeamSpace({ teamSpace: handle, allowInsecureLocalhost: ALLOW_INSECURE_LOCALHOST, credential: await orgCredential({ seed, issuerDid: issuer.did, kid: issuer.kid, accountDid: bob.did, claims: { role: "admin", membershipType: "staff" } }) });
    expect(aliceIn.writerFolder).toMatch(/^shared\/0x[0-9a-fA-F]{40}$/);
    expect(aliceIn.writerFolder).not.toBe(bobIn.writerFolder);

    const put = await aliceIn.kv.put(`${aliceIn.writerFolder}/hello.txt`, "hello from alice");
    expect(put).toMatchObject({ ok: true });
    const got = await aliceIn.kv.get<string>(`${aliceIn.writerFolder}/hello.txt`);
    expect(got).toMatchObject({ ok: true });
    if (got.ok) expect(got.data.data).toBe("hello from alice");
    expect((await bobIn.kv.put(`${bobIn.writerFolder}/hello.txt`, "hello from bob")).ok).toBe(true);
  });

  test("members read and list all of shared/", async () => {
    const read = await bobIn.kv.get<string>(`${aliceIn.writerFolder}/hello.txt`);
    expect(read.ok).toBe(true);
    if (read.ok) expect(read.data.data).toBe("hello from alice");
    const listed = await aliceIn.kv.list({ prefix: "shared/" });
    expect(listed.ok).toBe(true);
    if (listed.ok) {
      const keys = JSON.stringify(listed.data);
      expect(keys).toContain(`${aliceIn.writerFolder}/hello.txt`);
      expect(keys).toContain(`${bobIn.writerFolder}/hello.txt`);
    }
  });

  test("a member cannot write into another member's folder or outside shared/", async () => {
    expect((await bobIn.kv.put(`${aliceIn.writerFolder}/hello.txt`, "overwrite")).ok).toBe(false);
    expect((await bobIn.kv.put(`${aliceIn.writerFolder}/new.txt`, "intrude")).ok).toBe(false);
    expect((await aliceIn.kv.put("other/hello.txt", "outside")).ok).toBe(false);
    const still = await aliceIn.kv.get<string>(`${aliceIn.writerFolder}/hello.txt`);
    expect(still.ok && still.data.data).toBe("hello from alice");
  });

  test("a non-member is refused at mint", async () => {
    const handle = JSON.parse(JSON.stringify(teamSpace)) as TeamSpace;
    const carol = await signedIn();
    // Signed by a key the Node does not pin for the org.
    const unpinned = await orgCredential({ seed: ed25519.utils.randomPrivateKey(), issuerDid: issuer.did, kid: issuer.kid, accountDid: carol.did, claims: { role: "member" } });
    const unpinnedRefusal = await refusal(() => carol.joinTeamSpace({ teamSpace: handle, allowInsecureLocalhost: ALLOW_INSECURE_LOCALHOST, credential: unpinned }));
    expect(unpinnedRefusal).toContain("credential-signature-invalid");
    // A real member's credential presented by another account.
    const borrowed = await orgCredential({ seed, issuerDid: issuer.did, kid: issuer.kid, accountDid: alice.did, claims: { role: "member" } });
    expect(await refusal(() => carol.joinTeamSpace({ teamSpace: handle, allowInsecureLocalhost: ALLOW_INSECURE_LOCALHOST, credential: borrowed }))).not.toBe("admitted");
  });
});
