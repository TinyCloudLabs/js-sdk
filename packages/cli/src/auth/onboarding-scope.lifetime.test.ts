import { describe, expect, test } from "bun:test";
import { onboardingPlan } from "./onboarding-scope.js";

describe("onboard --with feed", () => {
  test("asks for the Feed's databases and answer notifications only: no account listing, no kv, no whole-space sql", () => {
    const { permissions } = onboardingPlan("feed");
    expect(permissions.map(({ service, space, path, actions }) => [service, space, path, actions])).toEqual([
      ["tinycloud.sql", "applications", "xyz.tinycloud.tinychat/feed/", ["tinycloud.sql/read", "tinycloud.sql/write", "tinycloud.sql/schema"]],
      ["tinycloud.sql", "applications", "xyz.tinycloud.tinychat/home_feed", ["tinycloud.sql/read", "tinycloud.sql/write", "tinycloud.sql/schema"]],
      ["tinycloud.hooks", "applications", "sql/xyz.tinycloud.tinychat/feed/", ["tinycloud.hooks/subscribe"]],
    ].sort((a, b) => `${a[1]}\0${a[0]}\0${a[2]}`.localeCompare(`${b[1]}\0${b[0]}\0${b[2]}`)));
    expect(permissions.some(p => p.space === "account")).toBe(false);
    expect(permissions.some(p => p.service === "tinycloud.kv")).toBe(false);
  });

  test("lasts 7 days unless --expiry says otherwise, and says so in the owner's words", () => {
    expect(onboardingPlan("feed")).toMatchObject({ expiry: "7d", renewalLeaseSeconds: 7776000, asks: "Set up TinyCloud on this computer: use your Feed, for 7 days. It renews for up to 90 days unless you turn renewal off." });
    expect(onboardingPlan("feed", "12h")).toMatchObject({ expiry: "12h", asks: "Set up TinyCloud on this computer: use your Feed, for 12 hours. It renews for up to 90 days unless you turn renewal off." });
    expect(onboardingPlan("feed", "1d").asks).toBe("Set up TinyCloud on this computer: use your Feed, for 1 day. It renews for up to 90 days unless you turn renewal off.");
    expect(onboardingPlan("feed", "2w")).toMatchObject({ expiry: "2w" });
    expect(onboardingPlan("feed", "30d")).toMatchObject({ expiry: "30d" });
  });
});

describe("the other selections keep the account listing", () => {
  test("apps and apps,feed last 7 days, and renew for up to 90 days unless the owner turns renewal off", () => {
    const apps = onboardingPlan("apps");
    expect(apps).toMatchObject({ expiry: "7d", asks: "Set up TinyCloud on this computer: use your apps and see your spaces, for 7 days. It renews for up to 90 days unless you turn renewal off." });
    for (const selector of ["apps,feed", "feed,apps"]) {
      expect(onboardingPlan(selector)).toMatchObject({ expiry: "7d", asks: "Set up TinyCloud on this computer: use your apps and your Feed, and see your spaces, for 7 days. It renews for up to 90 days unless you turn renewal off." });
    }
    for (const selector of ["apps", "apps,feed", "feed,apps"]) {
      expect(onboardingPlan(selector).permissions.some(p => p.space === "account" && p.path === "spaces/")).toBe(true);
    }
  });

  test("--expiry changes the lifetime in the approval line for every selection, up to 30 days", () => {
    expect(onboardingPlan("apps", "7d")).toMatchObject({ expiry: "7d", asks: "Set up TinyCloud on this computer: use your apps and see your spaces, for 7 days. It renews for up to 90 days unless you turn renewal off." });
    expect(onboardingPlan("apps,feed", "30d")).toMatchObject({ expiry: "30d", asks: "Set up TinyCloud on this computer: use your apps and your Feed, and see your spaces, for 30 days. It renews for up to 90 days unless you turn renewal off." });
  });

  test("at 30d the 90-day lease is still asked (TC-4513); a grant added to an existing sign-in keeps its non-renewing 30 days (7 with the Feed)", () => {
    expect(onboardingPlan("apps", "30d")).toMatchObject({ renewalLeaseSeconds: 90 * 86_400, finiteAsks: "Set up TinyCloud on this computer: use your apps and see your spaces, for 30 days." });
    expect(onboardingPlan("apps")).toMatchObject({
      finiteAsks: "Set up TinyCloud on this computer: use your apps and see your spaces, for 7 days.",
      grant: { expiry: "30d", asks: "Set up TinyCloud on this computer: use your apps and see your spaces, for 30 days." },
    });
    expect(onboardingPlan("apps,feed").grant).toEqual({ expiry: "7d", asks: "Set up TinyCloud on this computer: use your apps and your Feed, and see your spaces, for 7 days." });
    expect(onboardingPlan("feed", "12h").grant).toEqual({ expiry: "12h", asks: "Set up TinyCloud on this computer: use your Feed, for 12 hours." });
  });
});

describe("--expiry is checked before anything is created", () => {
  test("a lifetime over OpenKey's 30 days, or not a number and a unit, is refused", () => {
    for (const bad of ["31d", "5w", "721h", "0d", "-1d", "7", "d", "1.5d", "tomorrow", "2026-12-01", ""]) {
      expect(() => onboardingPlan("feed", bad)).toThrow(/--expiry/);
    }
    expect(() => onboardingPlan("apps", "31d")).toThrow("--expiry can be at most 30 days (30d), the longest an OpenKey approval lasts.");
    expect(() => onboardingPlan("apps", "tomorrow")).toThrow(/--expiry takes a number and a unit/);
  });
});

describe("onboard --with courier (TC-4598)", () => {
  test("adds no permissions: courier alone is the default apps scope, and beside apps or feed it is that selection", () => {
    const { next: _apps, ...apps } = onboardingPlan("courier");
    expect(apps).toEqual(onboardingPlan("apps"));
    for (const [withCourier, without] of [["apps,courier", "apps"], ["courier,feed", "feed"], ["feed,courier,apps", "apps,feed"]] as const) {
      const { next, ...plan } = onboardingPlan(withCourier, "12h");
      expect(plan).toEqual(onboardingPlan(without, "12h"));
      expect(next).toMatch(/ courier init --request$/);
    }
  });

  test("names the next step, courier init --request, only when courier is selected", () => {
    expect(onboardingPlan("courier").next).toMatch(/^(tc|tinycloud) courier init --request$/);
    for (const selector of ["apps", "feed", "apps,feed"]) expect(onboardingPlan(selector)).not.toHaveProperty("next");
  });

  test("anything else is still refused", () => {
    for (const bad of ["couriers", "apps,mail", ","]) {
      expect(() => onboardingPlan(bad)).toThrow(expect.objectContaining({ code: "INVALID_ONBOARD_TASK" }));
    }
  });
});
