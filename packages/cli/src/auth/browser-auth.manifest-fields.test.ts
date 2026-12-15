import { describe, expect, test } from "bun:test";
import { buildAuthUrl } from "./browser-auth.js";

// TC-4664: the paste link carries a manifest entry the same way the signed approval request does. `description` and the
// entry's own `expiry` stay out of the link's permissions, the entry's expiry shortens the link's one lifetime, and such a
// link never lets the user pick a longer one.

const did = "did:key:z6MkhaXgBZDvotDkL5257faiztiGiC2QtKLGpbnnEGta2doK";
const base = { openkeyHost: "https://openkey.example", host: "https://node.example" };
const HOUR_MS = 3_600_000;
const entry = (extra: Record<string, unknown> = {}) => ({
  service: "tinycloud.kv", space: "default", path: "xyz.example.notes/notes/", actions: ["tinycloud.kv/get"], ...extra,
});

function linkPermissions(url: string): Array<Record<string, unknown>> {
  const encoded = new URL(url).searchParams.get("permissions")!;
  return (JSON.parse(Buffer.from(encoded, "base64url").toString()) as { permissions: Array<Record<string, unknown>> }).permissions;
}

describe("buildAuthUrl with manifest entries", () => {
  test("a permission's description and own expiry stay out of the link", () => {
    const url = buildAuthUrl(did, { ...base, expiry: "604800s",
      permissions: [entry({ description: "Reads the notes", expiryMs: 2 * HOUR_MS }) as never] });
    const [permission] = linkPermissions(url);
    expect(Object.keys(permission!).sort()).toEqual(["actions", "path", "service", "space"]);
  });

  test("the shortest entry expiry shortens the link's lifetime and turns the longer pick off", () => {
    const params = new URL(buildAuthUrl(did, { ...base, expiry: "8640000s", expiryChangeable: true,
      permissions: [entry({ expiryMs: 24 * HOUR_MS }) as never, entry({ path: "b/", expiryMs: 2 * HOUR_MS }) as never] })).searchParams;
    expect(params.get("expiry")).toBe(`${2 * 3600}s`);
    expect(params.has("expiryChangeable")).toBe(false);
  });

  test("an entry asks for its own lifetime when the link names none", () => {
    const params = new URL(buildAuthUrl(did, { ...base, permissions: [entry({ expiryMs: HOUR_MS }) as never] })).searchParams;
    expect(params.get("expiry")).toBe("3600s");
  });

  test("an entry never lengthens a shorter --expiry", () => {
    const params = new URL(buildAuthUrl(did, { ...base, expiry: "1800s",
      permissions: [entry({ expiryMs: 24 * HOUR_MS }) as never] })).searchParams;
    expect(params.get("expiry")).toBe("1800s");
  });

  test("entries without an expiry keep the link as it was", () => {
    const params = new URL(buildAuthUrl(did, { ...base, expiry: "604800s", expiryChangeable: true,
      permissions: [entry() as never] })).searchParams;
    expect(params.get("expiry")).toBe("604800s");
    expect(params.get("expiryChangeable")).toBe("true");
  });

  test("an entry under 1 minute is refused, so no link is made", () => {
    expect(() => buildAuthUrl(did, { ...base, permissions: [entry({ expiryMs: 30_000 }) as never] })).toThrow("at least 1 minute");
  });
});
