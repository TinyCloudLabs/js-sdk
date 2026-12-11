import { describe, expect, test } from "bun:test";
import { SiweMessage as UpstreamSiweMessage } from "siwe";
import { privateKeyToAccount } from "viem/accounts";
import { secp256k1 } from "@noble/curves/secp256k1";
import { recoverMessageAddress } from "./evm";
import { SiweMessage, generateNonce } from "./siwe";

// The local SiweMessage replaces the `siwe` package; `siwe` stays a dev dependency as the oracle here.
const account = privateKeyToAccount(`0x${"4f3edf983ac636a65a842ce7c78d9aa706d3b113bce036f4d9c5c1b5605dce6f"}`);
const RECAP = "urn:recap:eyJhdHQiOnsidGlueWNsb3VkLmt2Oi8vZXhhbXBsZSI6eyJrdi9nZXQiOlt7fV19fSwicHJmIjpbXX0";

const base = {
  domain: "app.tinycloud.xyz",
  address: account.address,
  uri: "did:key:z6MkhaXgBZDvotDkL5257faiztiGiC2QtKLGpbnnEGta2doK",
  version: "1",
  chainId: 1,
  nonce: "Abc123Def456Ghi78",
  issuedAt: "2026-12-09T10:00:00.000Z",
};

const fieldCases: Array<[string, Record<string, unknown>]> = [
  ["minimal", base],
  ["statement", { ...base, statement: "I further authorize the stated URI to perform the following actions on my behalf: (1) 'kv': 'get'." }],
  ["empty statement", { ...base, statement: "" }],
  ["scheme", { ...base, scheme: "https" }],
  ["all optional fields", {
    ...base,
    scheme: "https",
    domain: "localhost:5186",
    statement: "Sign in.",
    expirationTime: "2026-12-10T10:00:00.000Z",
    notBefore: "2026-12-09T09:00:00Z",
    requestId: "request-1",
    chainId: 137,
    resources: ["tinycloud://example/kv", RECAP],
  }],
  ["string chain id", { ...base, chainId: "10" }],
  ["empty resources", { ...base, resources: [] }],
];

const fields = (m: object) => JSON.parse(JSON.stringify(m)) as Record<string, unknown>;

describe("SiweMessage matches the siwe package", () => {
  for (const [name, input] of fieldCases) {
    test(`fields -> message: ${name}`, () => {
      const ours = new SiweMessage(input as Partial<SiweMessage>);
      const upstream = new UpstreamSiweMessage(input as Partial<UpstreamSiweMessage>);
      expect(ours.prepareMessage()).toBe(upstream.prepareMessage());
      expect(fields(ours)).toEqual(fields(upstream));
    });

    test(`message -> fields: ${name}`, () => {
      const text = new UpstreamSiweMessage(input as Partial<UpstreamSiweMessage>).prepareMessage();
      const ours = new SiweMessage(text);
      expect(fields(ours)).toEqual(fields(new UpstreamSiweMessage(text)));
      expect(ours.prepareMessage()).toBe(text);
    });
  }

  test("an omitted issuedAt is filled with the current time, as upstream", () => {
    const { issuedAt: _omit, ...input } = base;
    const ours = new SiweMessage(input);
    expect(typeof ours.issuedAt).toBe("string");
    expect(new UpstreamSiweMessage({ ...input, issuedAt: ours.issuedAt }).prepareMessage()).toBe(ours.prepareMessage());
  });

  const invalid: Array<[string, Record<string, unknown>]> = [
    ["lowercase address", { ...base, address: account.address.toLowerCase() }],
    ["bad checksum", { ...base, address: account.address.slice(0, 2) + account.address.slice(2).split("").map((c) => (c === c.toUpperCase() ? c.toLowerCase() : c.toUpperCase())).join("") }],
    ["short nonce", { ...base, nonce: "abc" }],
    ["non-alphanumeric nonce", { ...base, nonce: "abcdefgh!" }],
    ["statement with newline", { ...base, statement: "a\nb" }],
    ["bad uri", { ...base, uri: "not a uri" }],
    ["bad issuedAt", { ...base, issuedAt: "yesterday" }],
    ["bad resource", { ...base, resources: ["not a uri"] }],
  ];
  for (const [name, input] of invalid) {
    test(`rejects what upstream rejects: ${name}`, () => {
      expect(() => new UpstreamSiweMessage(input as Partial<UpstreamSiweMessage>)).toThrow();
      expect(() => new SiweMessage(input as Partial<SiweMessage>)).toThrow();
    });
  }

  test("rejects the same malformed strings", () => {
    const good = new UpstreamSiweMessage(base).prepareMessage();
    for (const text of [
      "",
      good.replace("wants you", "wants  you"),
      good.replace("Version: 1", "Version: 2"),
      good.replace("Nonce: ", "Nonce:"),
      `${good}\n`,
      good.replace(base.address, base.address.toLowerCase()),
    ]) {
      let upstreamThrew = false;
      try { new UpstreamSiweMessage(text); } catch { upstreamThrew = true; }
      let oursThrew = false;
      try { new SiweMessage(text); } catch { oursThrew = true; }
      expect(oursThrew).toBe(upstreamThrew);
    }
  });

  test("generateNonce returns 17 alphanumeric characters that the parser accepts", () => {
    const nonces = new Set(Array.from({ length: 64 }, () => generateNonce()));
    expect(nonces.size).toBe(64);
    for (const nonce of nonces) expect(nonce).toMatch(/^[A-Za-z0-9]{17}$/);
    const { nonce: _omit, ...input } = base;
    expect(new SiweMessage(input).nonce).toMatch(/^[A-Za-z0-9]{17}$/);
  });
});

describe("SiweMessage.verify matches the siwe package", () => {
  const message = new SiweMessage({ ...base, expirationTime: "2026-12-10T10:00:00.000Z", notBefore: "2026-12-09T09:00:00.000Z" });
  const text = message.prepareMessage();
  const time = "2026-12-09T12:00:00.000Z";

  const outcome = async (params: Record<string, unknown>) => {
    const ours = await new SiweMessage(text).verify(params as never, { suppressExceptions: true });
    const upstream = await new UpstreamSiweMessage(text).verify(params as never, { suppressExceptions: true });
    return { ours: [ours.success, ours.error?.type], upstream: [upstream.success, upstream.error?.type] };
  };

  test("valid signatures (65-byte, recovery id 0/1, and EIP-2098 compact)", async () => {
    const signature = await account.signMessage({ message: text });
    const v = parseInt(signature.slice(-2), 16);
    const s = BigInt(`0x${signature.slice(66, 130)}`) | (v === 28 ? 1n << 255n : 0n);
    for (const sig of [signature, signature.slice(0, -2) + (v - 27).toString(16).padStart(2, "0"), signature.slice(0, 66) + s.toString(16).padStart(64, "0")]) {
      const { ours, upstream } = await outcome({ signature: sig, time });
      expect(ours).toEqual(upstream);
      expect(ours[0]).toBe(true);
    }
  });

  test("failures resolve the same error types", async () => {
    const signature = await account.signMessage({ message: text });
    const other = await privateKeyToAccount(`0x${"11".repeat(32)}`).signMessage({ message: text });
    const cases: Record<string, unknown>[] = [
      { signature: other, time },
      { signature: "0x1234", time },
      { signature, time: "2026-12-11T00:00:00.000Z" },
      { signature, time: "2026-12-09T08:00:00.000Z" },
      { signature, time, domain: "evil.example" },
      { signature, time, nonce: "differentNonce1" },
      { signature, time, scheme: "https" },
    ];
    const quiet = console.error;
    console.error = () => {};
    try {
      for (const params of cases) {
        const { ours, upstream } = await outcome(params);
        expect(ours).toEqual(upstream);
        expect(ours[0]).toBe(false);
      }
    } finally {
      console.error = quiet;
    }
  });

  test("rejects unless suppressExceptions is set", async () => {
    const other = await privateKeyToAccount(`0x${"11".repeat(32)}`).signMessage({ message: text });
    await expect(new SiweMessage(text).verify({ signature: other, time })).rejects.toMatchObject({ success: false });
  });
});

describe("SiweMessage.verify signature forms", () => {
  const message = new SiweMessage({ ...base });
  const text = message.prepareMessage();
  const time = "2026-12-09T12:00:00.000Z";

  const withQuietConsole = async <T>(fn: () => Promise<T>): Promise<T> => {
    const quiet = console.error;
    console.error = () => {};
    try {
      return await fn();
    } finally {
      console.error = quiet;
    }
  };

  test("accepts only the low-s form of a 65-byte signature", async () => {
    const signature = await account.signMessage({ message: text });
    const r = signature.slice(2, 66);
    const s = BigInt(`0x${signature.slice(66, 130)}`);
    const v = parseInt(signature.slice(130, 132), 16);
    expect(s <= secp256k1.CURVE.n >> 1n).toBe(true);
    const highS = (secp256k1.CURVE.n - s).toString(16).padStart(64, "0");
    const flipped = `0x${r}${highS}${(v === 27 ? 28 : 27).toString(16)}` as const;
    expect(parseInt(highS.slice(0, 2), 16) & 0x80).toBe(0x80);
    // The high-s variant still recovers the same address, so only the s check rejects it.
    expect(await recoverMessageAddress({ message: text, signature: flipped })).toBe(account.address);

    expect((await new SiweMessage(text).verify({ signature, time }, { suppressExceptions: true })).success).toBe(true);
    const result = await withQuietConsole(() => new SiweMessage(text).verify({ signature: flipped, time }, { suppressExceptions: true }));
    expect(result.success).toBe(false);
    expect(result.error?.type).toBe("Signature does not match address of the message.");
  });

  describe("EIP-1271 contract wallets", () => {
    const contract = "0x5FbDB2315678afecb367f032d93F642f64180aa3";
    const contractText = new SiweMessage({ ...base, address: contract }).prepareMessage();
    const word = (hex: string) => `0x${hex}${"0".repeat(64 - hex.length)}`;

    const verifyWith = async (result: string | { data?: string }) => {
      const calls: Array<{ to: string; data: string }> = [];
      const provider = { call: async (tx: { to: string; data: string }) => { calls.push(tx); return result; } };
      const signature = await account.signMessage({ message: contractText });
      const response = await withQuietConsole(() =>
        new SiweMessage(contractText).verify({ signature, time }, { provider, suppressExceptions: true }));
      return { response, calls };
    };

    test("passes when isValidSignature returns the magic value", async () => {
      const { response, calls } = await verifyWith(word("1626ba7e"));
      expect(response.success).toBe(true);
      expect(calls).toHaveLength(1);
      expect(calls[0]!.to).toBe(contract);
      expect(calls[0]!.data.startsWith("0x1626ba7e")).toBe(true);
    });

    test("passes when the provider returns an object with the magic value", async () => {
      const { response } = await verifyWith({ data: word("1626ba7e") });
      expect(response.success).toBe(true);
    });

    test("fails when isValidSignature returns another value", async () => {
      const { response } = await verifyWith(word("ffffffff"));
      expect(response.success).toBe(false);
      expect(response.error?.type).toBe("Signature does not match address of the message.");
    });

    test("fails when the call returns empty bytes", async () => {
      const { response } = await verifyWith("0x");
      expect(response.success).toBe(false);
    });
  });
});
