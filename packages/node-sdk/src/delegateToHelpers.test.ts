import { describe, expect, test } from "bun:test";
import { PartialNodeWriteError } from "@tinycloud/sdk-services";

import {
  extractSiweExpiration,
  isSecretKeyEntry,
  legacyParamsToPermissionEntries,
  refusedAsNotYetValid,
  resolveExpiryMs,
  signedGrantStartSecs,
} from "./delegateToHelpers";

describe("legacyParamsToPermissionEntries", () => {
  test("groups actions by tinycloud.<service> prefix", () => {
    const entries = legacyParamsToPermissionEntries(
      [
        "tinycloud.kv/get",
        "tinycloud.kv/put",
        "tinycloud.sql/read",
      ],
      "items/",
      undefined,
    );
    // One entry per service, preserving the original action list order per
    // service. Iteration order is insertion order on Map.
    expect(entries).toHaveLength(2);
    expect(entries[0]).toEqual({
      service: "tinycloud.kv",
      space: "default",
      path: "items/",
      actions: ["tinycloud.kv/get", "tinycloud.kv/put"],
    });
    expect(entries[1]).toEqual({
      service: "tinycloud.sql",
      space: "default",
      path: "items/",
      actions: ["tinycloud.sql/read"],
    });
  });

  test("uses spaceIdOverride when provided", () => {
    const entries = legacyParamsToPermissionEntries(
      ["tinycloud.kv/get"],
      "/",
      "space://custom",
    );
    expect(entries).toHaveLength(1);
    expect(entries[0].space).toBe("space://custom");
  });

  test("drops action URNs without a slash", () => {
    // Malformed URNs (no /) should be silently dropped to match how the
    // wallet path also ignores unrecognised prefixes.
    const entries = legacyParamsToPermissionEntries(
      ["tinycloud.kv", "tinycloud.kv/get"],
      "/",
      undefined,
    );
    expect(entries).toHaveLength(1);
    expect(entries[0].actions).toEqual(["tinycloud.kv/get"]);
  });

  test("drops action URNs whose prefix is not tinycloud.*", () => {
    const entries = legacyParamsToPermissionEntries(
      ["other.ns/foo", "tinycloud.kv/get"],
      "/",
      undefined,
    );
    expect(entries).toHaveLength(1);
    expect(entries[0].service).toBe("tinycloud.kv");
  });

  test("empty actions returns empty array", () => {
    expect(legacyParamsToPermissionEntries([], "/", undefined)).toEqual([]);
  });
});

describe("resolveExpiryMs", () => {
  test("undefined → 7 day session default", () => {
    expect(resolveExpiryMs(undefined)).toBe(7 * 24 * 60 * 60 * 1000);
  });

  test("positive number passes through unchanged", () => {
    expect(resolveExpiryMs(5000)).toBe(5000);
    expect(resolveExpiryMs(7 * 24 * 60 * 60 * 1000)).toBe(
      7 * 24 * 60 * 60 * 1000,
    );
  });

  test("zero number throws", () => {
    expect(() => resolveExpiryMs(0)).toThrow(/positive finite/);
  });

  test("negative number throws", () => {
    expect(() => resolveExpiryMs(-1)).toThrow(/positive finite/);
  });

  test("NaN throws", () => {
    expect(() => resolveExpiryMs(Number.NaN)).toThrow(/positive finite/);
  });

  test("ms-format string parses correctly", () => {
    expect(resolveExpiryMs("7d")).toBe(7 * 24 * 60 * 60 * 1000);
    expect(resolveExpiryMs("1h")).toBe(60 * 60 * 1000);
    expect(resolveExpiryMs("30m")).toBe(30 * 60 * 1000);
  });

  test("invalid duration string throws", () => {
    expect(() => resolveExpiryMs("not-a-duration")).toThrow();
  });
});

describe("extractSiweExpiration", () => {
  // A minimal valid SIWE message. We build it by hand rather than using
  // the `siwe` library's formatter so the tests don't depend on the
  // formatter's exact output.
  function buildSiwe(expirationTime: string | null): string {
    const lines = [
      "example.com wants you to sign in with your Ethereum account:",
      "0x0000000000000000000000000000000000000001",
      "",
      "Sign-in statement",
      "",
      "URI: https://example.com",
      "Version: 1",
      "Chain ID: 1",
      "Nonce: abcdefghij",
      "Issued At: 2024-01-01T00:00:00.000Z",
    ];
    if (expirationTime !== null) {
      lines.push(`Expiration Time: ${expirationTime}`);
    }
    return lines.join("\n");
  }

  test("returns the expiration as a Date when present", () => {
    const result = extractSiweExpiration(buildSiwe("2025-01-01T00:00:00.000Z"));
    expect(result).toBeInstanceOf(Date);
    expect(result?.toISOString()).toBe("2025-01-01T00:00:00.000Z");
  });

  test("returns undefined when the SIWE has no Expiration Time line", () => {
    const result = extractSiweExpiration(buildSiwe(null));
    expect(result).toBeUndefined();
  });

  test("propagates parse errors for malformed SIWE", () => {
    // A completely unparseable SIWE should throw (from inside SiweMessage)
    // rather than silently returning undefined — a corrupted session is
    // a bug we want to surface.
    expect(() => extractSiweExpiration("garbage not-siwe")).toThrow();
  });
});

describe("isSecretKeyEntry", () => {
  const OWNER = "did:pkh:eip155:1:0x5aAeb6053F3E94C9b9A09f33669435E7Ef1BeAed";
  const NETWORK = `urn:tinycloud:encryption:${OWNER}:default`;
  const BOT_HISTORY = `${NETWORK}/secrets/scoped/tinychat-bot-history/bot-history`;
  const encryption = (path: string, actions: string[]) => ({
    service: "tinycloud.encryption",
    path,
    actions,
  });

  test("exempts only the exact reserved bot-history key with decrypt and/or key.create", () => {
    for (const actions of [
      ["decrypt"],
      ["key.create"],
      ["decrypt", "key.create"],
      ["tinycloud.encryption/decrypt"],
      ["tinycloud.encryption/key.create"],
      ["tinycloud.encryption/decrypt", "tinycloud.encryption/key.create"],
      ["decrypt", "tinycloud.encryption/key.create"],
    ]) {
      expect(isSecretKeyEntry(encryption(BOT_HISTORY, actions))).toBe(false);
      expect(isSecretKeyEntry(encryption(BOT_HISTORY.replace(OWNER, OWNER.toLowerCase()), actions))).toBe(false);
      expect(isSecretKeyEntry(encryption(BOT_HISTORY.replace(":eip155:1:", ":eip155:8453:"), actions))).toBe(false);
    }
  });

  test("keeps the secret-key cap for disallowed verbs, empty actions, spoofed paths, and other keys", () => {
    for (const actions of [
      [],
      ["key.delete"],
      ["*"],
      ["decrypt", "key.delete"],
      ["tinycloud.encryption/decrypt", "tinycloud.encryption/key.delete"],
      [" decrypt"],
      ["decrypt "],
    ]) {
      expect(isSecretKeyEntry(encryption(BOT_HISTORY, actions))).toBe(true);
    }

    for (const path of [
      `${NETWORK}/secrets/scoped/tinychat-bot-history/\u202Eyrotsih-tob`,
      `${NETWORK}/secrets/scoped/tinychat-bot-history/`,
      `${NETWORK}/secrets/scoped/tinychat-bot-history/other`,
      `${NETWORK}/secrets/scoped/tinychat-bot-history/bot-history-2`,
      `${NETWORK}/secrets/bot-history`,
      `${NETWORK}/secrets/scoped/other-scope/bot-history`,
      `${NETWORK.replace(/:default$/, ":other")}/secrets/scoped/tinychat-bot-history/bot-history`,
      "urn:tinycloud:encryption:did:key:z6MkPrincipal:default/secrets/scoped/tinychat-bot-history/bot-history",
      `${NETWORK}/secrets/api_key`,
      `${NETWORK}/secrets/scoped/my-app/api_key`,
      `${NETWORK}/secrets`,
      `${NETWORK}/secrets/`,
    ]) {
      expect(isSecretKeyEntry(encryption(path, ["decrypt", "key.create"]))).toBe(true);
    }
  });

  test("returns false for non-encryption services", () => {
    expect(isSecretKeyEntry({ service: "tinycloud.kv", space: "secrets", path: "vault/", actions: ["get"] })).toBe(false);
  });
});

describe("signedGrantStartSecs", () => {
  const siwe = (line: string) => `tinycloud.test wants you to sign in with your Ethereum account:
0x71C7656EC7ab88b098defB751B7401B5f6d8976F

Sign in.

URI: https://tinycloud.test
Version: 1
Chain ID: 1
Nonce: 32891756
Issued At: 2026-05-05T00:00:00.000Z
Expiration Time: 2026-05-06T00:00:00.000Z${line}`;
  const ucan = (payload: string) => `e30.${Buffer.from(payload).toString("base64url")}.c2ln`;

  test("reads a UCAN's nbf, keeping a fraction, whatever other text the payload holds", () => {
    expect(signedGrantStartSecs(ucan('{"nbf":1780000000.25,"fct":["zażółć ~~~???"]}'))).toBe(1780000000.25);
    expect(signedGrantStartSecs(`Bearer ${ucan('{"nbf":1780000000}')}`)).toBe(1780000000);
  });

  test("reads the Not Before of a wallet-signed grant's message, not its Issued At", () => {
    expect(signedGrantStartSecs("cacao", siwe("\nNot Before: 2026-05-05T00:00:01.500Z"))).toBe(Date.parse("2026-05-05T00:00:01.500Z") / 1000);
    expect(signedGrantStartSecs("cacao", siwe(""))).toBeUndefined();
  });

  test("a grant that carries no start, or cannot be read, has none", () => {
    for (const authorization of ["", "cacao", "a.b.c", ucan("null"), ucan("{}"), ucan('{"nbf":"1780000000"}'), ucan('{"nbf":null}')]) {
      expect(signedGrantStartSecs(authorization)).toBeUndefined();
    }
    expect(signedGrantStartSecs("cacao", "not a siwe message")).toBeUndefined();
  });
});

describe("refusedAsNotYetValid", () => {
  const refusal = { success: false, status: 401, error: "Delegation expired or not yet valid\n" };
  const several = (succeeded: string[], ...causes: unknown[]) =>
    new PartialNodeWriteError(succeeded, causes.map((cause, index) => ({ url: `https://${index}.test`, cause })));

  test("one node, or every node of several, gave exactly that answer", () => {
    expect(refusedAsNotYetValid(Object.assign(new Error("x"), { cause: refusal }))).toBe(true);
    expect(refusedAsNotYetValid(several([], refusal, refusal))).toBe(true);
  });

  test("not when a node accepted the grant, a node answered something else, or the text is only in the message", () => {
    for (const error of [
      several(["https://ok.test"], refusal),
      several([], refusal, { ...refusal, status: 403 }),
      several([], refusal, new Error("offline")),
      several([]),
      new Error("401 - Delegation expired or not yet valid"),
      Object.assign(new Error("x"), { cause: { ...refusal, error: "Child delegation not_before precedes parent not_before" } }),
      refusal,
      undefined,
    ]) expect(refusedAsNotYetValid(error)).toBe(false);
  });
});
