import { describe, expect, test } from "bun:test";
import { ed25519 } from "@noble/curves/ed25519";
import { secp256k1 } from "@noble/curves/secp256k1";
import { keccak_256 } from "@noble/hashes/sha3";
import { sha256 } from "@noble/hashes/sha256";
import type { IKVService } from "@tinycloud/sdk-services";
import { CredentialError } from "../credentials/errors";
import { canonicalDigest } from "../credentials/digest";
import {
  HELD_READ_MAX_RECORDS,
  HELD_READ_MAX_TOTAL_BYTES,
  HELD_RECORD_MAX_BYTES,
  HELD_REUSE_MARGIN_MS,
  HeldCredentialError,
  HeldListingLimitError,
  InMemoryNonceStore,
  buildHeldPresentationSiwe,
  createHeldCredentialRecord,
  createHeldStorageReceipt,
  deleteHeldCredential,
  findHeldCredential,
  heldAccountOwner,
  heldPrefix,
  heldRecordKey,
  isHeldRecordId,
  listHeldEmailCredentials,
  parseIssuerSet,
  readValidHeldRecords,
  sdHash,
  selectDisclosures,
  selectValidHeldRecords,
  storeHeldCredential,
  toChecksumAddress,
  verifyHeldPresentation,
  verifyHeldStorageReceipt,
  type HeldCredentialRecord,
  type HeldIssuerPolicy,
  type HeldRecordEntry,
  type HeldStoreReader,
} from "./index";
import { asciiBytes, bytesToHex, encodeBase64Url } from "./encoding";
import { HELD_LIMITS } from "./credential";

const enc = (value: unknown) => encodeBase64Url(new TextEncoder().encode(typeof value === "string" ? value : JSON.stringify(value)));
const seed = (n: number) => Uint8Array.from({ length: 32 }, (_, i) => (i + n) & 0xff);

const ISSUER_A = "did:web:issuer.credentials.org";
const KID_A = `${ISSUER_A}#issuing-1`;
const ISSUER_B = "did:web:orgb.credentials.org";
const KID_B = `${ISSUER_B}#issuing-1`;
const SEED_A = seed(1);
const SEED_B = seed(100);
const AUDIENCE = "billing.tinycloud.xyz";
const NOW = new Date("2026-10-20T00:00:00.000Z");
const NOW_S = NOW.getTime() / 1000;
const DAY = 86400;
const PROFILE = "tinycloud.email-held/v1";
const VCT = "opencredentials.email/v1";
const BINDING = "tinycloud.credentials/account-binding/v1";
const METHODS = { issuer: ["web"] };

const addressOf = (priv: Uint8Array) => `0x${bytesToHex(keccak_256(secp256k1.getPublicKey(priv, false).subarray(1)).subarray(12))}`;
const holderKey = secp256k1.utils.randomPrivateKey();
const HOLDER_LOWER = addressOf(holderKey);
const OWNER = `did:pkh:eip155:1:${toChecksumAddress(HOLDER_LOWER)}`;
const OTHER_LOWER = addressOf(secp256k1.utils.randomPrivateKey());
const OTHER = `did:pkh:eip155:1:${toChecksumAddress(OTHER_LOWER)}`;

type Obj = Record<string, unknown>;

function personalSign(message: string, priv: Uint8Array): string {
  const body = new TextEncoder().encode(message);
  const digest = keccak_256(Uint8Array.from([...asciiBytes(`\x19Ethereum Signed Message:\n${body.length}`), ...body]));
  const sig = secp256k1.sign(digest, priv);
  return `0x${bytesToHex(sig.toCompactRawBytes())}${(27 + sig.recovery).toString(16)}`;
}

function disclosure(name: string, value: unknown) {
  const text = enc(JSON.stringify([`salt-${name}`, name, value]));
  return { text, digest: encodeBase64Url(sha256(asciiBytes(text))) };
}

interface CredentialSpec {
  readonly subject?: string;
  readonly issuer?: "A" | "B";
  readonly n?: number;
  readonly email?: string;
  readonly iat?: number;
  readonly exp?: number;
  /** Signs with issuer B's key while naming issuer A's key. */
  readonly foreignKey?: boolean;
}

/** A held email credential signed by issuer A (or B), for `subject` (default: the owner). */
function credential(spec: CredentialSpec = {}): string {
  const subject = spec.subject ?? OWNER;
  const email = spec.email ?? "alice@example.com";
  const disclosures = [disclosure("email", email), disclosure("emailDomain", email.split("@")[1])];
  const iat = spec.iat ?? NOW_S - 1000;
  const jti = `urn:uuid:11111111-1111-4111-8111-${(spec.n ?? 0).toString(16).padStart(12, "0")}`;
  const payload: Obj = {
    iss: spec.issuer === "B" ? ISSUER_B : ISSUER_A, sub: subject, iat, nbf: iat, exp: spec.exp ?? iat + 365 * DAY, jti,
    vct: VCT, profile: PROFILE, profileVersion: 1, holderBinding: { did: subject, signingDomain: BINDING },
    status: { method: "none" }, _sd_alg: "sha-256", _sd: disclosures.map((d) => d.digest),
  };
  const header = { alg: "EdDSA", typ: "vc+sd-jwt", kid: spec.issuer === "B" ? KID_B : KID_A };
  const signingInput = `${enc(header)}.${enc(payload)}`;
  const signature = ed25519.sign(asciiBytes(signingInput), spec.issuer === "B" || spec.foreignKey ? SEED_B : SEED_A);
  return `${[`${signingInput}.${encodeBase64Url(signature)}`, ...disclosures.map((d) => d.text)].join("~")}~`;
}

function entry(issuer: "A" | "B"): Obj {
  return {
    issuerDid: issuer === "A" ? ISSUER_A : ISSUER_B, kid: issuer === "A" ? KID_A : KID_B, alg: "EdDSA",
    publicKey: encodeBase64Url(ed25519.getPublicKey(issuer === "A" ? SEED_A : SEED_B)),
    vcts: [VCT], profiles: [PROFILE], notBefore: "2026-10-01T00:00:00Z", retiredAt: null, notAfter: null,
  };
}
const issuerSetOf = (...issuers: ("A" | "B")[]) =>
  parseIssuerSet({ format: "tinycloud.credentials-issuers/v1", version: 1, issuers: issuers.map(entry) }, { didMethods: METHODS });

const POLICY: HeldIssuerPolicy = { issuerSet: issuerSetOf("A"), acceptedIssuers: [{ issuerDid: ISSUER_A }], didMethods: METHODS };

/** A stored record for `sdJwt`, built the way the store builds it, with no verification. */
async function rawRecord(sdJwt: string, owner = OWNER, extra: Obj = {}): Promise<{ key: string; record: HeldCredentialRecord }> {
  const ownerDid = heldAccountOwner(owner);
  const credentialDigest = await canonicalDigest(sdJwt);
  const recordId = await canonicalDigest({ credentialDigest, holderDid: ownerDid });
  const record = { type: "TinyCloudHeldCredential", version: 1, ownerDid, recordId, credentialDigest, credential: sdJwt, storedAt: NOW.toISOString(), ...extra } as HeldCredentialRecord;
  return { key: heldRecordKey(ownerDid, recordId), record };
}

/** `extra` padding that makes the record's JSON exactly `bytes` long. */
async function paddedTo(sdJwt: string, bytes: number): Promise<HeldRecordEntry> {
  const { key, record } = await rawRecord(sdJwt, OWNER, { pad: "" });
  const pad = "x".repeat(bytes - JSON.stringify(record).length);
  const padded = { ...record, pad };
  expect(JSON.stringify(padded).length).toBe(bytes);
  return { key, value: padded };
}

/** `extra` padding with 3-byte UTF-8 characters (`€`) that keeps `.length <= HELD_RECORD_MAX_BYTES` while hitting `utf8Bytes`. */
async function paddedMultiByteTo(sdJwt: string, utf8Bytes: number): Promise<HeldRecordEntry> {
  const { key, record } = await rawRecord(sdJwt, OWNER, { pad: "" });
  const remaining = utf8Bytes - JSON.stringify(record).length;
  const pad = "€".repeat(Math.floor(remaining / 3)) + "x".repeat(remaining % 3);
  const padded = { ...record, pad };
  const serialized = JSON.stringify(padded);
  expect(serialized.length).toBeLessThanOrEqual(HELD_RECORD_MAX_BYTES);
  expect(new TextEncoder().encode(serialized).length).toBe(utf8Bytes);
  return { key, value: padded };
}

interface FakeKv {
  readonly kv: IKVService;
  readonly data: Map<string, unknown>;
  readonly calls: { list: unknown[]; get: string[]; getOptions: unknown[]; put: string[]; delete: string[] };
}

function fakeKv(): FakeKv {
  const data = new Map<string, unknown>();
  const calls = { list: [] as unknown[], get: [] as string[], getOptions: [] as unknown[], put: [] as string[], delete: [] as string[] };
  const kv = {
    async list(options: { prefix: string; limit?: number }) {
      calls.list.push(options);
      const keys = [...data.keys()].filter((key) => key.startsWith(options.prefix)).sort();
      const page = options.limit === undefined ? keys : keys.slice(0, options.limit);
      return { ok: true, data: { keys: page, truncated: page.length < keys.length } };
    },
    async get(key: string, options?: { maxResponseBytes?: number }) {
      calls.get.push(key);
      calls.getOptions.push(options);
      if (!data.has(key)) return { ok: false, error: { code: "KV_NOT_FOUND", message: "not found", service: "kv" } };
      return { ok: true, data: { data: structuredClone(data.get(key)) } };
    },
    async batchPut(items: { key: string; value: unknown }[]) {
      for (const { key, value } of items) {
        calls.put.push(key);
        data.set(key, structuredClone(value));
      }
      return { ok: true, data: undefined };
    },
    async delete(key: string) {
      calls.delete.push(key);
      data.delete(key);
      return { ok: true, data: undefined };
    },
  };
  return { kv: kv as unknown as IKVService, data, calls };
}

async function codeOf(run: () => unknown): Promise<string> {
  try {
    await run();
    return "ok";
  } catch (error) {
    if (error instanceof CredentialError || error instanceof HeldCredentialError) return error.code;
    throw error;
  }
}

const select = (entries: readonly HeldRecordEntry[], extra: Partial<HeldIssuerPolicy> = {}) =>
  selectValidHeldRecords({ ...POLICY, ...extra, ownerDid: OWNER, entries, now: NOW });

describe("held store keys", () => {
  test("the prefix is v1/held/<lowercase address>/ for every case variant of the owner", () => {
    expect(heldPrefix(OWNER)).toBe(`v1/held/${HOLDER_LOWER}/`);
    expect(heldPrefix(`did:pkh:eip155:1:${HOLDER_LOWER}`)).toBe(`v1/held/${HOLDER_LOWER}/`);
  });

  test("the record key is the prefix plus the recordId", () => {
    const id = "A".repeat(43);
    expect(heldRecordKey(OWNER, id)).toBe(`v1/held/${HOLDER_LOWER}/${id}`);
    expect(heldRecordKey(`did:pkh:eip155:1:${HOLDER_LOWER}`, id)).toBe(heldRecordKey(OWNER, id));
  });

  test("a recordId that is not a 43-character base64url digest is refused", async () => {
    for (const id of ["", "A".repeat(42), "A".repeat(44), `${"A".repeat(40)}../`, `${"A".repeat(42)}/`, `${"A".repeat(42)}=`, 7 as unknown as string]) {
      expect(isHeldRecordId(id)).toBe(false);
      expect(await codeOf(() => heldRecordKey(OWNER, id))).toBe("DESCRIPTOR_INVALID");
    }
    expect(isHeldRecordId("Az09_-".repeat(7) + "A")).toBe(true);
  });

  test("an owner that is not an Ethereum mainnet did:pkh is refused with CredentialError", () => {
    for (const owner of [`did:pkh:eip155:137:${toChecksumAddress(HOLDER_LOWER)}`, "did:key:z6Mk", "", undefined]) {
      for (const run of [() => heldPrefix(owner), () => heldRecordKey(owner, "A".repeat(43)), () => heldAccountOwner(owner)]) {
        let thrown: unknown;
        try {
          run();
        } catch (error) {
          thrown = error;
        }
        expect(thrown).toBeInstanceOf(CredentialError);
        expect((thrown as CredentialError).code).toBe("ACTIVE_SESSION_REQUIRED");
      }
    }
  });

  test("heldAccountOwner returns the EIP-55 owner DID", () => {
    expect(heldAccountOwner(`did:pkh:eip155:1:${HOLDER_LOWER}`)).toBe(OWNER);
  });
});

describe("held store limits", () => {
  test("constants", () => {
    expect(HELD_REUSE_MARGIN_MS).toBe(600_000);
    expect(HELD_READ_MAX_RECORDS).toBe(16);
    expect(HELD_RECORD_MAX_BYTES).toBe(16_384);
    expect(HELD_READ_MAX_TOTAL_BYTES).toBe(49_152);
  });

  test("the total record bytes of one read fit a 64 KiB response body", () => {
    expect(HELD_READ_MAX_TOTAL_BYTES).toBeLessThan(64 * 1024);
    expect(HELD_RECORD_MAX_BYTES).toBeLessThanOrEqual(HELD_READ_MAX_TOTAL_BYTES);
  });

  test("the largest record the verifier admits is within the per-record limit", async () => {
    const longest =
      HELD_LIMITS.headerSegmentChars + 1 + HELD_LIMITS.payloadSegmentChars + 1 + HELD_LIMITS.signatureSegmentChars +
      HELD_LIMITS.disclosures * (1 + HELD_LIMITS.disclosureChars) + 1;
    expect(longest).toBeLessThanOrEqual(HELD_LIMITS.sdJwtChars);
    const { record } = await rawRecord("A".repeat(longest));
    expect(new TextEncoder().encode(JSON.stringify(record)).length).toBeLessThan(HELD_RECORD_MAX_BYTES);
  });
});

describe("held store helpers", () => {
  test("storeHeldCredential writes one record under its exact key, and its receipt verifies", async () => {
    const { kv, data, calls } = fakeKv();
    const sdJwt = credential();
    const stored = await storeHeldCredential({ ...POLICY, kv, ownerDid: OWNER, sdJwt, now: NOW });
    const key = heldRecordKey(OWNER, stored.record.recordId);
    expect(calls.put).toEqual([key]);
    expect(data.get(key)).toEqual(stored.record);
    expect(stored.record).toEqual((await rawRecord(sdJwt)).record);
    expect(stored.verified.claims.email).toBe("alice@example.com");
    expect(await verifyHeldStorageReceipt(stored.record, stored.receipt, OWNER)).toBe(true);
    expect(stored.receipt).toEqual(await createHeldStorageReceipt(stored.record));
  });

  test("createHeldCredentialRecord builds the record storeHeldCredential writes, and writes nothing", async () => {
    const { kv, data } = fakeKv();
    const sdJwt = credential();
    const created = await createHeldCredentialRecord({ ...POLICY, ownerDid: OWNER, sdJwt, now: NOW });
    expect(data.size).toBe(0);
    const stored = await storeHeldCredential({ ...POLICY, kv, ownerDid: OWNER, sdJwt, now: NOW });
    expect(created.record).toEqual(stored.record);
    expect(created.key).toBe(heldRecordKey(OWNER, created.record.recordId));
    expect(created.verified).toEqual(stored.verified);
  });

  test("createHeldCredentialRecord refuses another account's credential, one within the reuse margin, and an unknown issuer", async () => {
    const create = (sdJwt: string) => () => createHeldCredentialRecord({ ...POLICY, ownerDid: OWNER, sdJwt, now: NOW });
    expect(await codeOf(create(credential({ subject: OTHER })))).toBe("HOLDER_MISMATCH");
    expect(await codeOf(create(credential({ exp: NOW_S + 300 })))).toBe("VERIFICATION_FAILED");
    expect(await codeOf(create(credential({ issuer: "B" })))).toBe("VERIFICATION_FAILED");
    expect(await codeOf(create(credential({ exp: NOW_S + HELD_REUSE_MARGIN_MS / 1000 + 1 })))).toBe("ok");
  });

  test("find, list and delete read the stored record", async () => {
    const { kv, data, calls } = fakeKv();
    const stored = await storeHeldCredential({ ...POLICY, kv, ownerDid: OWNER, sdJwt: credential(), now: NOW });
    const found = await findHeldCredential({ ...POLICY, kv, ownerDid: OWNER, email: "Alice@Example.com", now: NOW });
    expect(found?.recordId).toBe(stored.record.recordId);
    const listed = await listHeldEmailCredentials({ ...POLICY, kv, ownerDid: OWNER, now: NOW });
    expect(listed.map((match) => match.recordId)).toEqual([stored.record.recordId]);
    expect(await codeOf(() => deleteHeldCredential({ kv, ownerDid: OWNER, recordId: "bad" }))).toBe("DESCRIPTOR_INVALID");
    expect(calls.delete).toEqual([]);
    expect(await deleteHeldCredential({ kv, ownerDid: OWNER, recordId: stored.record.recordId })).toBe(true);
    expect(data.size).toBe(0);
  });

  test("HeldListingLimitError is a CredentialError", () => {
    expect(new HeldListingLimitError("VERIFICATION_FAILED", "limit")).toBeInstanceOf(CredentialError);
  });
});

describe("selectValidHeldRecords", () => {
  test("returns a valid record with its verified summary", async () => {
    const { key, record } = await rawRecord(credential());
    const [match, ...rest] = await select([{ key, value: record }]);
    expect(rest).toEqual([]);
    expect(match?.recordId).toBe(record.recordId);
    expect(match?.email).toBe("alice@example.com");
    expect(match?.issuer).toBe(ISSUER_A);
    expect(match?.record).toEqual(record);
    expect(match?.expiresAt).toEqual(new Date((NOW_S - 1000 + 365 * DAY) * 1000));
  });

  test("accepts the record as JSON text", async () => {
    const { key, record } = await rawRecord(credential());
    expect((await select([{ key, value: JSON.stringify(record) }])).map((m) => m.recordId)).toEqual([record.recordId]);
  });

  test("skips a credential held by another account", async () => {
    const theirs = await rawRecord(credential({ subject: OTHER }));
    const theirsUnderOwnKey = await rawRecord(credential({ subject: OTHER }), OTHER);
    const ownUnderTheirKey = await rawRecord(credential());
    const otherKey = heldRecordKey(OTHER, ownUnderTheirKey.record.recordId);
    expect(
      await select([
        { key: theirs.key, value: theirs.record },
        { key: theirsUnderOwnKey.key, value: theirsUnderOwnKey.record },
        { key: otherKey, value: ownUnderTheirKey.record },
      ]),
    ).toEqual([]);
  });

  test("skips an issuer outside the pinned set, a key the set does not pin, and an issuer the caller's accepted list leaves out", async () => {
    const fromB = await rawRecord(credential({ issuer: "B" }));
    expect(await select([{ key: fromB.key, value: fromB.record }])).toEqual([]);
    const foreignKey = await rawRecord(credential({ foreignKey: true }));
    expect(await select([{ key: foreignKey.key, value: foreignKey.record }])).toEqual([]);
    const fromA = await rawRecord(credential());
    expect(await select([{ key: fromA.key, value: fromA.record }], { acceptedIssuers: [{ issuerDid: ISSUER_B }] })).toEqual([]);
    expect((await select([{ key: fromA.key, value: fromA.record }])).map((m) => m.issuer)).toEqual([ISSUER_A]);
  });

  test("skips an expired credential and one that expires within the reuse margin", async () => {
    const expired = await rawRecord(credential({ exp: NOW_S - 10 }));
    const nearExpiry = await rawRecord(credential({ exp: NOW_S + 300 }));
    const atMargin = await rawRecord(credential({ exp: NOW_S + HELD_REUSE_MARGIN_MS / 1000 }));
    const clear = await rawRecord(credential({ exp: NOW_S + HELD_REUSE_MARGIN_MS / 1000 + 1 }));
    const result = await select([expired, nearExpiry, atMargin, clear].map(({ key, record }) => ({ key, value: record })));
    expect(result.map((m) => m.recordId)).toEqual([clear.record.recordId]);
  });

  test("skips malformed and tampered records", async () => {
    const { key, record } = await rawRecord(credential());
    const tamperedCredential = `${record.credential.slice(0, -10)}AAAAAAAAA~`;
    const tampered = await rawRecord(tamperedCredential);
    const wrongKey = heldRecordKey(OWNER, "A".repeat(43));
    const entries: HeldRecordEntry[] = [
      { key, value: "{not json" },
      { key: `${key.slice(0, -1)}B`, value: "" },
      { key: wrongKey, value: record },
      { key: tampered.key, value: tampered.record },
      { key: `${heldPrefix(OWNER)}not-a-record-id`, value: record },
      { key: heldPrefix(OWNER), value: record },
      { key: `${heldPrefix(OWNER)}${record.recordId}/extra`, value: record },
    ];
    for (const value of [null, 7, [], {}, { ...record, version: 2 }, { ...record, credentialDigest: "x" }, { ...record, ownerDid: OTHER }]) {
      entries.push({ key, value });
    }
    for (const entry of entries) expect(await select([entry])).toEqual([]);
  });

  test("considers the first entry for a key only", async () => {
    const { key, record } = await rawRecord(credential());
    expect(await select([{ key, value: "{not json" }, { key, value: record }])).toEqual([]);
    expect((await select([{ key, value: record }, { key, value: record }])).length).toBe(1);
  });

  test("orders newest issuedAt first, then by recordId", async () => {
    const older = await rawRecord(credential({ n: 1, iat: NOW_S - 5000 }));
    const newer = await rawRecord(credential({ n: 2, iat: NOW_S - 100 }));
    const result = await select([older, newer].map(({ key, record }) => ({ key, value: record })));
    expect(result.map((m) => m.recordId)).toEqual([newer.record.recordId, older.record.recordId]);
  });

  test("orders equal issuedAt deterministically by ascending recordId", async () => {
    const sameIat = NOW_S - 1000;
    const first = await rawRecord(credential({ n: 1, iat: sameIat }));
    const second = await rawRecord(credential({ n: 2, iat: sameIat }));
    expect(first.record.recordId).not.toBe(second.record.recordId);
    const [smaller, larger] = first.record.recordId < second.record.recordId ? [first, second] : [second, first];
    const expectedIds = [smaller.record.recordId, larger.record.recordId];
    expect((await select([larger, smaller].map(({ key, record }) => ({ key, value: record })))).map((m) => m.recordId)).toEqual(expectedIds);
    expect((await select([smaller, larger].map(({ key, record }) => ({ key, value: record })))).map((m) => m.recordId)).toEqual(expectedIds);
  });

  test("considers at most HELD_READ_MAX_RECORDS record keys", async () => {
    const entries: HeldRecordEntry[] = [];
    for (let n = 0; n < HELD_READ_MAX_RECORDS + 4; n += 1) {
      const { key, record } = await rawRecord(credential({ n }));
      entries.push({ key, value: record });
    }
    const result = await select(entries);
    expect(result.length).toBe(HELD_READ_MAX_RECORDS);
    const kept = new Set(entries.slice(0, HELD_READ_MAX_RECORDS).map((e) => e.key));
    expect(result.every((m) => kept.has(heldRecordKey(OWNER, m.recordId)))).toBe(true);
  });

  test("skips a record over HELD_RECORD_MAX_BYTES and keeps one at the limit", async () => {
    const over = await paddedTo(credential({ n: 1 }), HELD_RECORD_MAX_BYTES + 1);
    const atLimit = await paddedTo(credential({ n: 2 }), HELD_RECORD_MAX_BYTES);
    expect(await select([over])).toEqual([]);
    expect(await select([{ key: over.key, value: JSON.stringify(over.value) }])).toEqual([]);
    expect((await select([atLimit])).length).toBe(1);
  });

  test("measures multi-byte UTF-8 bytes for HELD_RECORD_MAX_BYTES even when string length is smaller", async () => {
    const over = await paddedMultiByteTo(credential({ n: 1 }), HELD_RECORD_MAX_BYTES + 1);
    const atLimit = await paddedMultiByteTo(credential({ n: 2 }), HELD_RECORD_MAX_BYTES);
    expect(JSON.stringify(over.value).length).toBeLessThanOrEqual(HELD_RECORD_MAX_BYTES);
    expect(await select([over])).toEqual([]);
    expect(await select([{ key: over.key, value: JSON.stringify(over.value) }])).toEqual([]);
    expect((await select([atLimit])).map((m) => m.recordId)).toEqual([(atLimit.value as HeldCredentialRecord).recordId]);
  });

  test("stops once the records would pass HELD_READ_MAX_TOTAL_BYTES", async () => {
    const size = 12_000;
    const entries: HeldRecordEntry[] = [await paddedTo(credential({ n: 99 }), HELD_RECORD_MAX_BYTES + 1)];
    for (let n = 0; n < 5; n += 1) entries.push(await paddedTo(credential({ n }), size));
    const fit = Math.floor(HELD_READ_MAX_TOTAL_BYTES / size);
    expect(fit).toBe(4);
    const result = await select(entries);
    expect(result.length).toBe(fit);
    const kept = new Set(entries.slice(1, 1 + fit).map((e) => e.key));
    expect(result.every((m) => kept.has(heldRecordKey(OWNER, m.recordId)))).toBe(true);
  });

  test("enforces HELD_READ_MAX_TOTAL_BYTES using UTF-8 bytes for multi-byte records", async () => {
    const utf8Size = 14_000;
    const entries: HeldRecordEntry[] = [];
    for (let n = 0; n < 5; n += 1) entries.push(await paddedMultiByteTo(credential({ n }), utf8Size));
    const totalUtf16Length = entries.reduce((sum, entry) => sum + JSON.stringify(entry.value).length, 0);
    expect(totalUtf16Length).toBeLessThan(HELD_READ_MAX_TOTAL_BYTES);
    const fit = Math.floor(HELD_READ_MAX_TOTAL_BYTES / utf8Size);
    expect(fit).toBe(3);
    const result = await select(entries);
    expect(result.length).toBe(fit);
    const kept = new Set(entries.slice(0, fit).map((e) => e.key));
    expect(result.every((m) => kept.has(heldRecordKey(OWNER, m.recordId)))).toBe(true);
  });

  test("throws for the caller's configuration only", async () => {
    const entries = [{ key: "x", value: "y" }];
    expect(await codeOf(() => selectValidHeldRecords({ ...POLICY, ownerDid: "did:key:z6Mk", entries, now: NOW }))).toBe("ACTIVE_SESSION_REQUIRED");
    expect(await codeOf(() => select(entries, { acceptedIssuers: [] }))).toBe("bad-config");
    expect(await codeOf(() => select(entries, { issuerSet: {} as never }))).toBe("bad-config");
    expect(await codeOf(() => selectValidHeldRecords({ ...POLICY, ownerDid: OWNER, entries, now: new Date(Number.NaN) }))).toBe("bad-config");
    expect(await select(null as never)).toEqual([]);
  });

  test("refuses malformed acceptedIssuers entries upfront with bad-config", async () => {
    const entries = [{ key: "x", value: "y" }];
    const malformedAccepted: unknown[] = [
      [null],
      [undefined],
      [{}],
      ["did:web:issuer.credentials.org"],
      [[]],
      [{ issuerDid: "" }],
      [{ issuerDid: "   " }],
      [{ issuerDid: "not-a-did" }],
      [{ issuerDid: "did:web:" }],
      [{ issuerDid: 123 }],
      [{ issuerDid: ISSUER_A }, null],
      [{ issuerDid: ISSUER_A, kid: 123 }],
      [{ issuerDid: ISSUER_A, kid: "" }],
    ];
    for (const acceptedIssuers of malformedAccepted) {
      expect(await codeOf(() => select(entries, { acceptedIssuers: acceptedIssuers as HeldIssuerPolicy["acceptedIssuers"] }))).toBe("bad-config");
    }
  });
});

describe("readValidHeldRecords", () => {
  const read = (kv: IKVService, ownerDid: unknown = OWNER) => readValidHeldRecords({ ...POLICY, kv, ownerDid, now: NOW });

  test("lists the owner's prefix once and reads each record key once", async () => {
    const { kv, data, calls } = fakeKv();
    const stored = await storeHeldCredential({ ...POLICY, kv, ownerDid: OWNER, sdJwt: credential(), now: NOW });
    const other = await rawRecord(credential({ subject: OTHER }), OTHER);
    data.set(other.key, other.record);
    data.set(`${heldPrefix(OWNER)}not-a-record-id`, stored.record);
    calls.get.length = 0;
    const result = await read(kv);
    expect(result.map((m) => m.recordId)).toEqual([stored.record.recordId]);
    expect(calls.list).toEqual([{ prefix: heldPrefix(OWNER), limit: HELD_READ_MAX_RECORDS }]);
    expect(calls.get).toEqual([heldRecordKey(OWNER, stored.record.recordId)]);
  });

  test("reads at most HELD_READ_MAX_RECORDS records", async () => {
    const { kv, data, calls } = fakeKv();
    for (let n = 0; n < HELD_READ_MAX_RECORDS + 4; n += 1) {
      const { key, record } = await rawRecord(credential({ n }));
      data.set(key, record);
    }
    const result = await read(kv);
    expect(result.length).toBe(HELD_READ_MAX_RECORDS);
    expect(calls.list.length).toBe(1);
    expect(calls.get.length).toBe(HELD_READ_MAX_RECORDS);
  });

  test("skips records it cannot read and returns the rest", async () => {
    const { kv, data } = fakeKv();
    const good = await rawRecord(credential({ n: 1 }));
    const unreadable = await rawRecord(credential({ n: 2 }));
    const failing = await rawRecord(credential({ n: 3 }));
    const malformed = await rawRecord(credential({ n: 4 }));
    for (const { key, record } of [good, unreadable, failing]) data.set(key, record);
    data.set(malformed.key, "{not json");
    const get = kv.get.bind(kv);
    (kv as { get: unknown }).get = async (key: string) => {
      if (key === unreadable.key) throw new Error("network");
      if (key === failing.key) return { ok: false, error: { code: "NETWORK_ERROR", message: "down", service: "kv" } };
      return get(key);
    };
    expect((await read(kv)).map((m) => m.recordId)).toEqual([good.record.recordId]);
  });

  test("a listing that fails or throws reads as no records", async () => {
    const failing = { list: async () => ({ ok: false, error: { code: "AUTH_UNAUTHORIZED", message: "no", service: "kv", status: 401 } }), get: async () => { throw new Error("unused"); } };
    const throwing = { list: async () => { throw new Error("network"); }, get: async () => { throw new Error("unused"); } };
    const shapeless = { list: async () => ({ ok: true, data: {} }), get: async () => { throw new Error("unused"); } };
    for (const kv of [failing, throwing, shapeless]) expect(await read(kv as unknown as IKVService)).toEqual([]);
  });

  test("refuses the caller's configuration before any KV call", async () => {
    const { kv, calls } = fakeKv();
    expect(await codeOf(() => read(kv, `did:pkh:eip155:137:${toChecksumAddress(HOLDER_LOWER)}`))).toBe("ACTIVE_SESSION_REQUIRED");
    expect(await codeOf(() => readValidHeldRecords({ ...POLICY, acceptedIssuers: [], kv, ownerDid: OWNER, now: NOW }))).toBe("bad-config");
    expect(calls.list).toEqual([]);
    expect(calls.get).toEqual([]);
  });

  test("passes maxResponseBytes: HELD_RECORD_MAX_BYTES to kv.get and accepts a 1-arg HeldStoreReader", async () => {
    const { kv, data, calls } = fakeKv();
    const first = await storeHeldCredential({ ...POLICY, kv, ownerDid: OWNER, sdJwt: credential({ n: 1 }), now: NOW });
    const second = await storeHeldCredential({ ...POLICY, kv, ownerDid: OWNER, sdJwt: credential({ n: 2 }), now: NOW });
    calls.get.length = 0;
    calls.getOptions.length = 0;

    const result = await read(kv);
    expect(result.length).toBe(2);
    expect(calls.get.length).toBe(2);
    expect(calls.getOptions).toEqual([
      { maxResponseBytes: HELD_RECORD_MAX_BYTES },
      { maxResponseBytes: HELD_RECORD_MAX_BYTES },
    ]);

    const oneArgGetCalls: string[] = [];
    const oneArgReader: HeldStoreReader = {
      async list(options) {
        return kv.list(options);
      },
      async get(key: string) {
        oneArgGetCalls.push(key);
        if (!data.has(key)) return { ok: false, error: { code: "KV_NOT_FOUND" } };
        return { ok: true, data: { data: structuredClone(data.get(key)) } };
      },
    };
    const viaOneArg = await readValidHeldRecords({ ...POLICY, kv: oneArgReader, ownerDid: OWNER, now: NOW });
    expect(viaOneArg.map((m) => m.recordId).sort()).toEqual([first.record.recordId, second.record.recordId].sort());
    expect(oneArgGetCalls.length).toBe(2);
  });

  test("stops issuing trailing kv.get calls once HELD_READ_MAX_TOTAL_BYTES is reached", async () => {
    const { kv, data, calls } = fakeKv();
    for (let n = 0; n < 8; n += 1) {
      const entry = await paddedTo(credential({ n }), 12_000);
      data.set(entry.key, entry.value);
    }
    const result = await read(kv);
    expect(result.length).toBe(4);
    expect(calls.get.length).toBe(5);
    expect(calls.get.length).toBeLessThan(8);
  });

  test("stops immediately without an extra kv.get when exact HELD_READ_MAX_TOTAL_BYTES is reached", async () => {
    const { kv, data, calls } = fakeKv();
    for (let n = 0; n < 6; n += 1) {
      const entry = await paddedTo(credential({ n }), HELD_RECORD_MAX_BYTES);
      data.set(entry.key, entry.value);
    }
    expect(3 * HELD_RECORD_MAX_BYTES).toBe(HELD_READ_MAX_TOTAL_BYTES);
    const result = await read(kv);
    expect(result.length).toBe(3);
    expect(calls.get.length).toBe(3);
    expect(calls.get.length).toBeLessThan(6);
  });

  test("skips an oversize leading record without consuming budget and still stops at HELD_READ_MAX_TOTAL_BYTES", async () => {
    const oversize = await paddedTo(credential({ n: 99 }), HELD_RECORD_MAX_BYTES + 1);
    const sized: HeldRecordEntry[] = [];
    for (let n = 0; n < 7; n += 1) sized.push(await paddedTo(credential({ n }), 12_000));
    const byKey = new Map<string, unknown>([[oversize.key, oversize.value], ...sized.map((e) => [e.key, e.value] as const)]);
    const getCalls: string[] = [];
    const reader: HeldStoreReader = {
      async list() {
        return { ok: true, data: { keys: [oversize.key, ...sized.map((e) => e.key)] } };
      },
      async get(key) {
        getCalls.push(key);
        return { ok: true, data: { data: structuredClone(byKey.get(key)) } };
      },
    };
    const result = await readValidHeldRecords({ ...POLICY, kv: reader, ownerDid: OWNER, now: NOW });
    expect(result.length).toBe(4);
    expect(getCalls.length).toBe(6);
    expect(getCalls.length).toBeLessThan(byKey.size);
    expect(getCalls[0]).toBe(oversize.key);
  });

  test("stops issuing trailing kv.get calls on multi-byte UTF-8 cumulative cap", async () => {
    const { kv, data, calls } = fakeKv();
    for (let n = 0; n < 5; n += 1) {
      const entry = await paddedMultiByteTo(credential({ n }), 14_000);
      data.set(entry.key, entry.value);
    }
    const result = await read(kv);
    expect(result.length).toBe(3);
    expect(calls.get.length).toBe(4);
    expect(calls.get.length).toBeLessThan(5);
  });

  test("refuses malformed acceptedIssuers and invalid kv before any KV call", async () => {
    const { kv, calls } = fakeKv();
    const malformedAccepted: unknown[] = [
      [null],
      [undefined],
      [{}],
      ["did:web:issuer.credentials.org"],
      [[]],
      [{ issuerDid: "" }],
      [{ issuerDid: "   " }],
      [{ issuerDid: "not-a-did" }],
      [{ issuerDid: "did:web:" }],
      [{ issuerDid: 123 }],
      [{ issuerDid: ISSUER_A }, null],
      [{ issuerDid: ISSUER_A, kid: 123 }],
      [{ issuerDid: ISSUER_A, kid: "" }],
    ];
    for (const acceptedIssuers of malformedAccepted) {
      expect(await codeOf(() => readValidHeldRecords({ ...POLICY, acceptedIssuers: acceptedIssuers as HeldIssuerPolicy["acceptedIssuers"], kv, ownerDid: OWNER, now: NOW }))).toBe("bad-config");
    }
    expect(calls.list).toEqual([]);
    expect(calls.get).toEqual([]);

    let spyListCalls = 0;
    let spyGetCalls = 0;
    const spyList = async () => {
      spyListCalls += 1;
      return { ok: true as const, data: { keys: [] } };
    };
    const spyGet = async () => {
      spyGetCalls += 1;
      return { ok: false as const, error: { code: "KV_NOT_FOUND" } };
    };
    for (const badKv of [null, undefined, "kv", {}, { list: spyList }, { get: spyGet }, { list: "nope", get: spyGet }, { list: spyList, get: null }]) {
      expect(await codeOf(() => readValidHeldRecords({ ...POLICY, kv: badKv as unknown as HeldStoreReader, ownerDid: OWNER, now: NOW }))).toBe("bad-config");
    }
    expect(spyListCalls).toBe(0);
    expect(spyGetCalls).toBe(0);
  });
});

describe("held record presentation", () => {
  test("a stored credential, read back and presented, verifies with verifyHeldPresentation", async () => {
    const { kv } = fakeKv();
    await storeHeldCredential({ ...POLICY, kv, ownerDid: OWNER, sdJwt: credential(), now: NOW });
    const [match] = await readValidHeldRecords({ ...POLICY, kv, ownerDid: OWNER, now: NOW });
    expect(match).toBeDefined();
    const nonceStore = new InMemoryNonceStore();
    const nonce = nonceStore.issue(AUDIENCE, OWNER);
    const sdJwt = selectDisclosures(match!.record.credential, ["email"]);
    const siwe = await buildHeldPresentationSiwe({
      audience: AUDIENCE, nonce, sdHash: sdHash(sdJwt), account: OWNER, issuedAt: new Date(NOW.getTime() - 60_000),
      sign: async (message) => personalSign(message, holderKey),
    });
    const verified = await verifyHeldPresentation(
      { sdJwt, siwe },
      {
        now: NOW, issuerSet: POLICY.issuerSet, acceptedIssuers: POLICY.acceptedIssuers, didMethods: METHODS,
        acceptedProfiles: [{ profile: PROFILE, profileVersion: 1 }], audience: AUDIENCE, nonceStore, callerAccount: OWNER,
      },
    );
    expect(verified.subject).toBe(OWNER);
    expect(verified.issuer).toBe(ISSUER_A);
    expect(verified.claims).toEqual({ email: "alice@example.com" });
    expect(verified.expiresAt).toEqual(match!.expiresAt);
  });
});
