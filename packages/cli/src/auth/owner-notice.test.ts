import { describe, expect, test } from "bun:test";
import { CLI_NAME } from "@tinycloud/operations/cli-name";
import { anotherAccountSteps, ownerLinkNotice, ownerMismatchNames, ownerWallet } from "./owner-notice.js";
import { approvalPendingError } from "./approval-wait.js";

// TC-3328 / TC-57: a link for a profile that belongs to one wallet says which wallet and profile it is for, and how
// to sign in with another OpenKey account instead, so the CLI user knows what to do when OpenKey shows another account.

const wallet = "0xd559CCd9EB87c530A9a349262669386dE93cf412";
const ownerDid = `did:pkh:eip155:1:${wallet}`;

describe("ownerWallet", () => {
  test("is the address of a did:pkh owner and any other identifier as is", () => {
    expect(ownerWallet(ownerDid)).toBe(wallet);
    expect(ownerWallet("did:pkh:eip155:8453:0xabc")).toBe("0xabc");
    expect(ownerWallet("did:key:z6MkOwner")).toBe("did:key:z6MkOwner");
  });
  test("is the identifier as is when it has no address", () => {
    expect(ownerWallet("did:pkh:eip155:1:")).toBe("did:pkh:eip155:1:");
  });
});

describe("ownerMismatchNames", () => {
  const other = "0x1111111111111111111111111111111111111111";
  test("names two different wallets by address", () => {
    expect(ownerMismatchNames(ownerDid, `did:pkh:eip155:1:${other}`)).toEqual({ expected: `wallet ${wallet}`, actual: `wallet ${other}` });
  });
  test("names the full identifiers when only the chain differs, whatever the address case", () => {
    const base = `did:pkh:eip155:8453:${wallet.toLowerCase()}`;
    expect(ownerMismatchNames(ownerDid, base)).toEqual({ expected: ownerDid, actual: base });
    expect(ownerMismatchNames(base, ownerDid)).toEqual({ expected: base, actual: ownerDid });
  });
  test("names an identifier without an address as is", () => {
    expect(ownerMismatchNames("did:pkh:eip155:1:", ownerDid)).toEqual({ expected: "did:pkh:eip155:1:", actual: `wallet ${wallet}` });
  });
});

describe("ownerLinkNotice", () => {
  test("names the wallet, the profile, and the commands that start again with another profile", () => {
    const notice = ownerLinkNotice("publisher", ownerDid);
    expect(notice).toContain(`wallet ${wallet} (profile "publisher")`);
    expect(notice).toContain(`\`${CLI_NAME} init --name <new-profile> --key-only\``);
    expect(notice).toContain("`--profile <new-profile>`");
    expect(notice).toContain(`\`${CLI_NAME} profile list\``);
    expect(notice.endsWith(anotherAccountSteps())).toBe(true);
  });
  test("leaves the profile out when the command has none", () => {
    expect(ownerLinkNotice(undefined, ownerDid)).not.toContain("profile \"");
    expect(ownerLinkNotice(undefined, ownerDid)).toContain(`wallet ${wallet}.`);
  });
});

describe("the pending error with the owner notice", () => {
  const pending = { step: 1, of: 1, approvalUrl: "https://openkey.example/a/abc#v=4", expiresAt: "2026-11-01T12:00:00.000Z" };

  test("carries the notice once, before the Next line, which stays last", () => {
    const notice = ownerLinkNotice("publisher", ownerDid);
    for (const created of [true, false]) {
      const plain = approvalPendingError(pending, created).message.split("\n");
      const lines = approvalPendingError(pending, created, notice).message.split("\n");
      expect(lines.at(-1)).toBe(plain.at(-1)!);
      expect(lines.at(-1)!.startsWith("Next: ")).toBe(true);
      const start = lines.indexOf(notice.split("\n")[0]!);
      expect(start).toBeGreaterThan(0);
      expect(lines.slice(start, start + 2).join("\n")).toBe(notice);
      expect(lines.filter((line) => line === notice.split("\n")[0]).length).toBe(1);
    }
  });
});
