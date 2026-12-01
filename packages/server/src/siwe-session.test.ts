// TC-4473: createSiweSession accepts a SIWE login only when it is addressed to the server (domain and URI, from a
// required allowlist) and is inside its Expiration Time / Not Before window. A valid signature is not enough.
import { describe, expect, test } from "bun:test";
import { generatePrivateKey, privateKeyToAccount } from "viem/accounts";
import {
  NonceStore,
  ServerAuthError,
  SiwePolicyError,
  checkSiwePolicy,
  createSiweSession,
  resolveAllowedOrigins,
  verifySiweMessage,
  type SiweRejection,
} from "./index.js";

const ACCOUNT = privateKeyToAccount(generatePrivateKey());
const SECRET = "test-secret";
const ORIGIN = "https://app.example.com";
const LOCAL = "http://localhost:5173";

interface Fields {
  domain?: string;
  uri?: string;
  /** `null` leaves the line out. */
  expiration?: string | null;
  notBefore?: string;
  extra?: string[];
}

function build(nonce: string, f: Fields = {}): string {
  return [
    `${f.domain ?? "app.example.com"} wants you to sign in with your Ethereum account:`,
    ACCOUNT.address,
    "",
    "Sign in",
    "",
    `URI: ${f.uri ?? ORIGIN}`,
    "Version: 1",
    "Chain ID: 1",
    `Nonce: ${nonce}`,
    `Issued At: ${new Date().toISOString()}`,
    ...(f.expiration === null ? [] : [`Expiration Time: ${f.expiration ?? new Date(Date.now() + 3_600_000).toISOString()}`]),
    ...(f.notBefore ? [`Not Before: ${f.notBefore}`] : []),
    ...(f.extra ?? []),
  ].join("\n");
}

function setup(allowedOrigins: readonly string[] = [ORIGIN, LOCAL]) {
  const nonceStore = new NonceStore();
  const auth = createSiweSession({ jwtSecret: SECRET, allowedOrigins, nonceStore });
  return { auth, nonceStore };
}

/** Issue a nonce, sign `fields`, and verify. Returns the outcome and whether the nonce is still spendable. */
async function signIn(fields: Fields = {}, origins?: readonly string[]) {
  const { auth, nonceStore } = setup(origins);
  const nonce = auth.issueNonce(ACCOUNT.address);
  const message = build(nonce, fields);
  const signature = await ACCOUNT.signMessage({ message });
  const outcome = await auth.verify(message, signature).then(
    (session) => ({ session, error: undefined as unknown }),
    (error: unknown) => ({ session: undefined, error }),
  );
  return { ...outcome, nonceUnspent: nonceStore.validate(ACCOUNT.address, nonce) };
}

async function expectRefused(fields: Fields, code: SiweRejection, origins?: readonly string[]) {
  const { session, error, nonceUnspent } = await signIn(fields, origins);
  expect(session).toBeUndefined();
  expect(error).toBeInstanceOf(SiwePolicyError);
  expect(error).toBeInstanceOf(ServerAuthError);
  expect((error as SiwePolicyError).code).toBe(code);
  expect(nonceUnspent).toBe(true); // refused before the nonce is spent
}

describe("createSiweSession allowedOrigins is required", () => {
  test.each([
    ["missing", undefined],
    ["empty", []],
  ])("throws at construction when it is %s", (_name, origins) => {
    expect(() => createSiweSession({ jwtSecret: SECRET, allowedOrigins: origins as unknown as string[] })).toThrow(
      /allowedOrigins is required/,
    );
  });

  test.each([
    ["a bare host", "app.example.com"],
    ["a trailing slash", "https://app.example.com/"],
    ["a path", "https://app.example.com/login"],
    ["a wildcard", "https://*.example.com"],
    ["a non-http scheme", "did:key:z6Mkabc"],
  ])("throws at construction for an entry that is %s", (_name, origin) => {
    expect(() => resolveAllowedOrigins([ORIGIN, origin])).toThrow(TypeError);
    expect(() => createSiweSession({ jwtSecret: SECRET, allowedOrigins: [origin] })).toThrow(TypeError);
  });
});

describe("createSiweSession.verify", () => {
  test("accepts a message for an allowed origin that expires in the future, and spends the nonce", async () => {
    const { session, error, nonceUnspent } = await signIn();
    expect(error).toBeUndefined();
    expect(session?.token).toBeString();
    expect(nonceUnspent).toBe(false);
  });

  test("accepts each allowed origin, including a non-default port", async () => {
    expect((await signIn({ domain: "localhost:5173", uri: LOCAL })).session?.token).toBeString();
  });

  test("accepts a Not Before that has passed, and one inside the 60 s clock-skew allowance", async () => {
    expect((await signIn({ notBefore: new Date(Date.now() - 1000).toISOString() })).error).toBeUndefined();
    expect((await signIn({ notBefore: new Date(Date.now() + 30_000).toISOString() })).error).toBeUndefined();
  });

  test.each([
    ["a foreign domain", { domain: "evil.example", uri: "https://evil.example" }],
    ["a foreign domain whose URI is allowed", { domain: "evil.example" }],
    ["a domain that only starts with an allowed host", { domain: "app.example.com.evil.example" }],
    ["an allowed host on another port", { domain: "app.example.com:8443", uri: "https://app.example.com:8443" }],
    ["localhost on another port", { domain: "localhost:3000", uri: "http://localhost:3000" }],
  ])("refuses a domain that is %s, even though the signature is valid", async (_name, fields) => {
    await expectRefused(fields, "siwe_domain");
  });

  test.each([
    ["another site's origin", "https://evil.example"],
    ["the allowed host over http", "http://app.example.com"],
    ["the allowed host on another port", "https://app.example.com:8443"],
    ["a different allowed origin than the domain's", LOCAL],
    ["a non-URL", "not a uri"],
    ["a did:key", "did:key:z6MkubTZbeoiX4KDCVP9723MqeRwNXSzqFAeYuQKjK67B2o5"],
  ])("refuses a URI that is %s", async (_name, uri) => {
    await expectRefused({ uri }, "siwe_uri");
  });

  test("refuses a message with no URI line", async () => {
    const { auth } = setup();
    const message = build(auth.issueNonce(ACCOUNT.address)).replace(`URI: ${ORIGIN}\n`, "");
    await expect(auth.verify(message, await ACCOUNT.signMessage({ message }))).rejects.toMatchObject({ code: "siwe_uri" });
  });

  test("refuses a message with two URI lines, one of them allowed", async () => {
    await expectRefused({ uri: "https://evil.example", extra: [`URI: ${ORIGIN}`] }, "siwe_malformed");
  });

  test("refuses a message whose Expiration Time has passed", async () => {
    await expectRefused({ expiration: new Date(Date.now() - 1000).toISOString() }, "siwe_expired");
  });

  test("refuses a message with no Expiration Time", async () => {
    await expectRefused({ expiration: null }, "siwe_expired");
  });

  test("refuses an Expiration Time that is not a date, and a repeated one", async () => {
    await expectRefused({ expiration: "tomorrow" }, "siwe_malformed");
    await expectRefused({ extra: [`Expiration Time: ${new Date(Date.now() + 1000).toISOString()}`] }, "siwe_malformed");
  });

  test("refuses a Not Before in the future, beyond the clock-skew allowance", async () => {
    await expectRefused({ notBefore: new Date(Date.now() + 10 * 60_000).toISOString() }, "siwe_not_yet_valid");
  });

  test("refuses a Not Before that is not a date", async () => {
    await expectRefused({ notBefore: "soon" }, "siwe_malformed");
  });
});

describe("checkSiwePolicy", () => {
  const policy = { allowedOrigins: [ORIGIN] };

  test("judges Expiration Time against the supplied clock: the expiry instant itself is refused", () => {
    const exp = "2030-01-01T00:00:00.000Z";
    const message = build("abc", { expiration: exp });
    expect(() => checkSiwePolicy(message, policy, Date.parse(exp) - 1)).not.toThrow();
    expect(() => checkSiwePolicy(message, policy, Date.parse(exp))).toThrow("expired");
  });

  test("judges Not Before against the supplied clock, with 60 s of skew", () => {
    const nb = "2030-01-01T00:00:00.000Z";
    const message = build("abc", { expiration: "2031-01-01T00:00:00.000Z", notBefore: nb });
    expect(() => checkSiwePolicy(message, policy, Date.parse(nb) - 60_000)).not.toThrow();
    expect(() => checkSiwePolicy(message, policy, Date.parse(nb) - 60_001)).toThrow("not valid yet");
  });

  test("refuses everything when the allowlist is empty", () => {
    expect(() => checkSiwePolicy(build("abc"), { allowedOrigins: [] })).toThrow(/allowedOrigins is required/);
  });

  test("does not cap the validity window, like billing's checkSiwePolicy", () => {
    const message = build("abc", { expiration: "2999-01-01T00:00:00.000Z" });
    expect(() => checkSiwePolicy(message, policy)).not.toThrow();
  });
});

describe("verifySiweMessage nonce", () => {
  const signed = async (message: string) => ACCOUNT.signMessage({ message });

  test.each([
    ["a carriage return", "\r"],
    ["a line separator (U+2028)", "\u2028"],
    ["a paragraph separator (U+2029)", "\u2029"],
  ])("takes the real Nonce line when the Statement holds an earlier \"Nonce:\" after %s", async (_name, separator) => {
    const message = build("real-nonce").replace("Sign in", `Sign in${separator}Nonce: evil`);
    expect(message).toContain(`${separator}Nonce: evil`);
    await expect(verifySiweMessage(message, await signed(message))).resolves.toEqual({
      address: ACCOUNT.address,
      nonce: "real-nonce",
    });
  });

  test("refuses a message with two Nonce lines", async () => {
    const message = build("first", { extra: ["Nonce: second"] });
    await expect(verifySiweMessage(message, await signed(message))).rejects.toMatchObject({ code: "siwe_malformed" });
  });

  test("refuses a message whose only Nonce is not on its own line", async () => {
    const message = build("real-nonce").replace("Nonce: real-nonce", "Sign in\rNonce: evil");
    await expect(verifySiweMessage(message, await signed(message))).rejects.toThrow("missing a Nonce line");
  });

  test("refuses a Nonce line with no value", async () => {
    const message = build("").replace("Nonce: ", "Nonce:  ");
    await expect(verifySiweMessage(message, await signed(message))).rejects.toThrow("missing a Nonce line");
  });
});
