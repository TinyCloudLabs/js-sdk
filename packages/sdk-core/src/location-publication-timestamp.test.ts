import { expect, test } from "bun:test";
import { privateKeyToAccount } from "viem/accounts";
import {
  canonicalLocationPayload,
  canonicalLocationPayloadV2,
  LocationRegistryHttpError,
  locationPayloadForRecord,
  publishLocationRecord,
  verifyLocationRecord,
  verifyLocationRecordV2,
  type LocationRecord,
  type LocationRecordV2,
} from "./location";
import { publishLocationRecordV2 } from "./registry-publication";

const REGISTRY = "https://registry.example";
const STORAGE = "https://storage.example";
const STORAGE_DID = "did:key:z6MkiTBz1ymuepAQ4HEHYSF1H8quG5GLVVQR3djdX3mDooWp";
const owner = privateKeyToAccount("0x0123456789abcdef0123456789abcdef0123456789abcdef0123456789abcdef");
const SUBJECT = `did:pkh:eip155:1:${owner.address}`;
const SPACE = `tinycloud:pkh:eip155:1:${owner.address.toLowerCase()}:default`;
const NOW = Date.parse("2026-11-23T10:00:00.000Z");
const WINDOW = 10 * 60_000;
const REFUSAL = {
  code: "updated_at_out_of_window",
  error: "Your node location wasn't updated, because the signed update was too old when it arrived. Nothing changed. Try again, and approve within 10 minutes; if it happens again, check that this device's clock is right.",
};

function fixture(version: 1 | 2) {
  let now = NOW;
  let signedMessage: string | undefined;
  let onLookup: (() => void) | undefined;
  const attempts: Array<LocationRecord | LocationRecordV2> = [];
  const signer = { type: "did:pkh" as const, signMessage(message: string) {
    signedMessage = message;
    return owner.signMessage({ message });
  } };
  const fetchFn = async (input: Parameters<typeof fetch>[0], init?: RequestInit) => {
    const url = String(input);
    if (url === `${STORAGE}/info`) return Response.json({ nodeId: STORAGE_DID });
    if (url === `${STORAGE}/.well-known/tinycloud/node-keys`) return Response.json({ nodeDid: STORAGE_DID });
    const key = version === 1 ? encodeURIComponent(SUBJECT) : owner.address;
    expect(url).toBe(`${REGISTRY}/v${version}/locations/${key}`);
    if (init?.method !== "PUT") {
      onLookup?.();
      return Response.json({ error: "location record not found" }, { status: 404 });
    }
    const record = JSON.parse(String(init.body)) as LocationRecord | LocationRecordV2;
    attempts.push(record);
    expect(record.version).toBe(version);
    expect(await (record.version === 1 ? verifyLocationRecord(record) : verifyLocationRecordV2(record))).toBe(true);
    if (Math.abs(Date.parse(record.updated_at) - now) > WINDOW) return Response.json(REFUSAL, { status: 400 });
    return Response.json({ record, status: "created" }, { status: 201 });
  };
  return {
    options: { registryUrl: REGISTRY, subject: SUBJECT, signer, fetch: fetchFn, now: () => new Date(now) },
    memberships: [{ space: SPACE, node: { did: STORAGE_DID, url: STORAGE }, mode: "read-write" as const }],
    advance: () => { now += WINDOW + 60_000; },
    signedMessage: () => signedMessage,
    onLookup: (callback: () => void) => { onLookup = callback; },
    attempts,
  };
}

test("v1 stamps the session's location after waiting for the current registry record", async () => {
  const f = fixture(1);
  f.onLookup(f.advance);
  const published = await publishLocationRecord({ ...f.options, nodeOrigin: STORAGE });
  expect(published.updated_at).toBe(f.options.now().toISOString());
  expect(f.signedMessage()).toBe(canonicalLocationPayload(locationPayloadForRecord(published)));
  expect(f.attempts).toEqual([published]);
});

test("v2 signs the approved owner placement with a fresh timestamp after delayed consent", async () => {
  const f = fixture(2);
  let approved: string | undefined;
  const published = await publishLocationRecordV2({ ...f.options, memberships: f.memberships,
    onPrepared: async (preview) => {
      expect(preview).toMatchObject({ subject: SUBJECT, spaces: [{ space: SPACE, nodes: [{ did: STORAGE_DID, mode: "read-write" }] }] });
      approved = canonicalLocationPayloadV2({ ...preview, updated_at: "" });
      expect(f.signedMessage()).toBeUndefined();
      await Promise.resolve();
      f.advance();
      return true;
    },
  });
  expect(published.updated_at).toBe(f.options.now().toISOString());
  expect(f.signedMessage()).toBe(canonicalLocationPayloadV2(published));
  expect(canonicalLocationPayloadV2({ ...published, updated_at: "" })).toBe(approved);
  expect(f.attempts).toEqual([published]);
});

test("a change to the approved v2 destinations while rechecking the registry cannot reach the signer", async () => {
  const f = fixture(2);
  await expect(publishLocationRecordV2({ ...f.options, memberships: f.memberships,
    onPrepared: (preview) => {
      f.onLookup(() => { preview.nodes[0]!.url = "https://unapproved.example"; });
      return true;
    },
  })).rejects.toThrow("publication payload changed after preview");
  expect(f.signedMessage()).toBeUndefined();
  expect(f.attempts).toEqual([]);
});

for (const version of [1, 2] as const) {
  test(`v${version} surfaces the registry timing refusal and never re-signs or retries`, async () => {
    const f = fixture(version);
    let signatures = 0;
    const options = { ...f.options, signer: { ...f.options.signer, async signMessage(message: string) {
      signatures++;
      // The signed bytes are already fixed when a wallet displays its own prompt.
      f.advance();
      return f.options.signer.signMessage(message);
    } } };
    const publish = version === 1
      ? publishLocationRecord({ ...options, nodeOrigin: STORAGE })
      : publishLocationRecordV2({ ...options, memberships: f.memberships });
    const failure = await publish.catch((error: unknown) => error);
    expect(failure).toBeInstanceOf(LocationRegistryHttpError);
    expect(failure).toMatchObject({ status: 400, code: REFUSAL.code, message: REFUSAL.error });
    expect(signatures).toBe(1);
    expect(f.attempts).toHaveLength(1);
  });
}
