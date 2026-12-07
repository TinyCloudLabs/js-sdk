import { describe, expect, test } from "bun:test";
import { privateKeyToAccount, generatePrivateKey } from "viem/accounts";
import { SiweMessage, generateNonce } from "./siwe";

describe("sdk-core siwe", () => {
  test("constructs, prepares, and parses messages with and without statement", () => {
    const nonce = generateNonce();
    expect(nonce).toMatch(/^[0-9a-zA-Z]{8,}$/);

    const account = privateKeyToAccount(generatePrivateKey());
    const withStatement = new SiweMessage({
      domain: "tinycloud.xyz",
      address: account.address,
      statement: "Sign in to TinyCloud",
      uri: "did:key:z6MkpTHR8VNsBxYAAWHut2Geadd9jSwuBV8xRoAnwWsdvktH",
      version: "1",
      chainId: 1,
      nonce,
      issuedAt: "2026-12-01T00:00:00.000Z",
      expirationTime: "2026-12-02T00:00:00.000Z",
      resources: ["urn:recap:eyJhdHQiOnt9fQ=="],
    });
    const preparedWith = withStatement.prepareMessage();
    expect(new SiweMessage(preparedWith).prepareMessage()).toBe(preparedWith);

    const withoutStatement = new SiweMessage({
      domain: "tinycloud.xyz",
      address: account.address,
      uri: "did:key:z6MkpTHR8VNsBxYAAWHut2Geadd9jSwuBV8xRoAnwWsdvktH",
      version: "1",
      chainId: "1" as unknown as number,
      nonce,
      issuedAt: "2026-12-01T00:00:00.000Z",
    });
    expect(withoutStatement.chainId).toBe(1);
    const preparedWithout = withoutStatement.prepareMessage();
    expect(new SiweMessage(preparedWithout).prepareMessage()).toBe(preparedWithout);
  });

  test("verify validates signature, domain, nonce, and expiry with viem", async () => {
    const account = privateKeyToAccount(generatePrivateKey());
    const other = privateKeyToAccount(generatePrivateKey());
    const msg = new SiweMessage({
      domain: "tinycloud.xyz",
      address: account.address,
      statement: "Authorize session",
      uri: "did:key:z6MkpTHR8VNsBxYAAWHut2Geadd9jSwuBV8xRoAnwWsdvktH",
      version: "1",
      chainId: 1,
      nonce: generateNonce(),
      issuedAt: "2026-12-01T00:00:00.000Z",
      expirationTime: "2026-12-02T00:00:00.000Z",
    });
    const prepared = msg.prepareMessage();
    const sig = await account.signMessage({ message: prepared });
    const badSig = await other.signMessage({ message: prepared });

    const ok = await msg.verify({ signature: sig, domain: "tinycloud.xyz", time: "2026-12-01T12:00:00.000Z" });
    expect(ok.success).toBe(true);

    const wrongSigner = await msg.verify(
      { signature: badSig, time: "2026-12-01T12:00:00.000Z" },
      { suppressExceptions: true },
    );
    expect(wrongSigner.success).toBe(false);

    const expired = await msg.verify(
      { signature: sig, time: "2026-12-03T00:00:00.000Z" },
      { suppressExceptions: true },
    );
    expect(expired.success).toBe(false);

    await expect(
      msg.verify({ signature: sig, domain: "evil.example", time: "2026-12-01T12:00:00.000Z" }),
    ).rejects.toMatchObject({ success: false });
  });
});
