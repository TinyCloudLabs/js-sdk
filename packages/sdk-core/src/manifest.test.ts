/**
 * Unit tests for the manifest module.
 *
 * Exercises validation, default tiers, prefix inheritance, duration
 * parsing, expiry overrides, and delegation resolution.
 */

import { describe, expect, it } from "bun:test";
import { authorizationVerdictOf } from "@tinycloud/sdk-services";

import {
  DEFAULT_EXPIRY,
  DEFAULT_KNOWLEDGE_ROOT,
  MAX_MANIFEST_DOCS,
  MAX_MANIFEST_DOC_TEXT_LENGTH,
  MAX_MANIFEST_DOC_URL_LENGTH,
  ManifestValidationError,
  applyPrefix,
  composeManifestRequest,
  expandActionShortNames,
  expandPermissionEntries,
  loadManifest,
  normalizeDefaults,
  parseExpiry,
  resolveManifest,
  resolveManifestDocs,
  resolveManifestKnowledgeRoot,
  resolveManifestOwner,
  resourceCapabilitiesToSpaceAbilitiesMap,
  validateManifest,
  type Manifest,
  type PermissionEntry,
  type ResourceCapability,
} from "./manifest";

const HTTP_FAILURES = [
  [401, "", "unauthenticated"],
  [401, "Forbidden", "unauthenticated"],
  [401, "Unauthorized Action: host", "unauthenticated"],
  [401, "session expired", "unauthenticated"],
  [403, "", "forbidden"],
  [403, "Forbidden", "forbidden"],
  [403, "Unauthorized Action: host", "forbidden"],
  [403, "session expired", "forbidden"],
  [404, "session expired", "other"],
  [408, "Forbidden", "other"],
  [429, "Unauthorized Action: host", "other"],
  [500, "session expired", "other"],
] as const;

describe("loadManifest HTTP failures", () => {
  it("preserves the validation error and classifies HTTP status rather than body text", async () => {
    const originalFetch = globalThis.fetch;
    const url = "https://app.example/manifest.json";
    try {
      for (const [status, body, verdict] of HTTP_FAILURES) {
        globalThis.fetch = (async () => new Response(body, { status })) as unknown as typeof fetch;
        const error: unknown = await loadManifest(url).catch((failure: unknown) => failure);
        expect(error).toBeInstanceOf(ManifestValidationError);
        expect(error).toMatchObject({
          message: `Manifest validation failed: failed to fetch manifest from ${url}: HTTP ${status}`,
          status,
        });
        expect(authorizationVerdictOf(error)).toBe(verdict);
      }
    } finally {
      globalThis.fetch = originalFetch;
    }
  });
});

// ---------------------------------------------------------------------------
// parseExpiry
// ---------------------------------------------------------------------------

describe("parseExpiry", () => {
  it("parses ms-format duration strings", () => {
    expect(parseExpiry("30d")).toBe(30 * 24 * 60 * 60 * 1000);
    expect(parseExpiry("2h")).toBe(2 * 60 * 60 * 1000);
    expect(parseExpiry("90m")).toBe(90 * 60 * 1000);
    expect(parseExpiry("45s")).toBe(45 * 1000);
  });

  it("throws on empty string", () => {
    expect(() => parseExpiry("")).toThrow(ManifestValidationError);
  });

  it("throws on garbage input", () => {
    expect(() => parseExpiry("not-a-duration")).toThrow(
      ManifestValidationError,
    );
  });

  it("throws on zero or negative durations", () => {
    expect(() => parseExpiry("0s")).toThrow(ManifestValidationError);
  });
});

// ---------------------------------------------------------------------------
// expandActionShortNames
// ---------------------------------------------------------------------------

describe("expandActionShortNames", () => {
  it("prefixes short names with the service", () => {
    expect(expandActionShortNames("tinycloud.kv", ["get", "put"])).toEqual([
      "tinycloud.kv/get",
      "tinycloud.kv/put",
    ]);
  });

  it("passes already-expanded URNs through unchanged", () => {
    expect(
      expandActionShortNames("tinycloud.kv", ["tinycloud.kv/get", "list"]),
    ).toEqual(["tinycloud.kv/get", "tinycloud.kv/list"]);
  });

  it("handles arbitrary services", () => {
    expect(expandActionShortNames("tinycloud.sql", ["read", "schema"])).toEqual([
      "tinycloud.sql/read",
      "tinycloud.sql/schema",
    ]);
  });

  it("expands delegation revocation for a consolidated sign-in manifest", () => {
    expect(expandActionShortNames("tinycloud.delegation", ["revoke"])).toEqual([
      "tinycloud.delegation/revoke",
    ]);
  });
});

// ---------------------------------------------------------------------------
// expandPermissionEntries
// ---------------------------------------------------------------------------

describe("expandPermissionEntries", () => {
  it("expands tinycloud.vault entries into backing KV permissions", () => {
    expect(
      expandPermissionEntries([
        {
          service: "tinycloud.vault",
          space: "secrets",
          path: "secrets/ANTHROPIC_API_KEY",
          actions: ["read", "write", "delete"],
        },
      ]),
    ).toEqual([
      {
        service: "tinycloud.kv",
        space: "secrets",
        path: "vault/secrets/ANTHROPIC_API_KEY",
        actions: [
          "tinycloud.kv/get",
          "tinycloud.kv/put",
          "tinycloud.kv/del",
        ],
        skipPrefix: true,
      },
    ]);
  });

  it("maps vault list/head/metadata to the encrypted value resource", () => {
    expect(
      expandPermissionEntries([
        {
          service: "tinycloud.vault",
          space: "default",
          path: "profiles/",
          actions: ["list", "head", "metadata"],
        },
      ]),
    ).toEqual([
      {
        service: "tinycloud.kv",
        space: "default",
        path: "vault/profiles/",
        actions: [
          "tinycloud.kv/list",
          "tinycloud.kv/get",
          "tinycloud.kv/metadata",
        ],
        skipPrefix: true,
      },
    ]);
  });
});

// ---------------------------------------------------------------------------
// applyPrefix
// ---------------------------------------------------------------------------

describe("applyPrefix", () => {
  it("joins prefix and path with a slash when path has no leading slash", () => {
    expect(applyPrefix("com.listen.app", "data.sqlite", false)).toBe(
      "com.listen.app/data.sqlite",
    );
  });

  it("keeps the leading slash when path starts with /", () => {
    expect(applyPrefix("com.listen.app", "/", false)).toBe("com.listen.app/");
    expect(applyPrefix("com.listen.app", "/nested/", false)).toBe(
      "com.listen.app/nested/",
    );
  });

  it("returns the path unchanged when skipPrefix is true", () => {
    expect(applyPrefix("com.listen.app", "global/", true)).toBe("global/");
  });

  it("returns the path unchanged when the prefix is empty", () => {
    expect(applyPrefix("", "anything/", false)).toBe("anything/");
  });
});

// ---------------------------------------------------------------------------
// normalizeDefaults
// ---------------------------------------------------------------------------

describe("normalizeDefaults", () => {
  it("defaults undefined to true", () => {
    expect(normalizeDefaults(undefined)).toBe(true);
  });

  it("passes true and false through", () => {
    expect(normalizeDefaults(true)).toBe(true);
    expect(normalizeDefaults(false)).toBe(false);
  });

  it("recognizes admin and all after normalization", () => {
    expect(normalizeDefaults("admin")).toBe("admin");
    expect(normalizeDefaults("ADMIN")).toBe("admin");
    expect(normalizeDefaults("  Admin  ")).toBe("admin");
    expect(normalizeDefaults("all")).toBe("all");
  });

  it("falls back to true on unknown strings", () => {
    expect(normalizeDefaults("super-admin")).toBe(true);
    expect(normalizeDefaults("root")).toBe(true);
    expect(normalizeDefaults("")).toBe(true);
  });
});

// ---------------------------------------------------------------------------
// validateManifest
// ---------------------------------------------------------------------------

describe("validateManifest", () => {
  it("accepts a minimum-shape manifest", () => {
    const m: Manifest = { app_id: "com.listen.app", name: "Listen" };
    expect(() => validateManifest(m)).not.toThrow();
  });

  it("accepts concise knowledge pointers", () => {
    expect(() =>
      validateManifest({
        app_id: "com.listen.app",
        name: "Listen",
        knowledge: true,
      }),
    ).not.toThrow();
    expect(() =>
      validateManifest({
        app_id: "com.listen.app",
        name: "Listen",
        knowledge: "knowledge/app.md",
      }),
    ).not.toThrow();
  });

  it("rejects legacy object-form knowledge pointers", () => {
    expect(() =>
      validateManifest({
        app_id: "com.listen.app",
        name: "Listen",
        knowledge: {
          format: "okf",
          profile: "tinycloud.app.v1",
          root: "knowledge/index.md",
        },
      } as unknown as Manifest),
    ).toThrow(ManifestValidationError);
  });

  it("rejects knowledge paths outside knowledge markdown", () => {
    expect(() =>
      validateManifest({
        app_id: "com.listen.app",
        name: "Listen",
        knowledge: "docs/index.md" as Manifest["knowledge"],
      }),
    ).toThrow(ManifestValidationError);
  });

  it("throws on missing id", () => {
    expect(() => validateManifest({ name: "Listen" })).toThrow(
      ManifestValidationError,
    );
  });

  it("throws on missing name", () => {
    expect(() => validateManifest({ app_id: "com.listen.app" })).toThrow(
      ManifestValidationError,
    );
  });

  it("throws on invalid top-level expiry", () => {
    expect(() =>
      validateManifest({ app_id: "a.b.c", name: "x", expiry: "forever" }),
    ).toThrow(ManifestValidationError);
  });

  it("throws on permission entry with empty actions", () => {
    expect(() =>
      validateManifest({
        app_id: "a.b.c",
        name: "x",
        permissions: [
          { service: "tinycloud.kv", space: "default", path: "/", actions: [] },
        ],
      }),
    ).toThrow(ManifestValidationError);
  });

  it("throws on unsupported manifest version", () => {
    expect(() =>
      validateManifest({
        manifest_version: 2,
        app_id: "a.b.c",
        name: "x",
      } as Manifest),
    ).toThrow(ManifestValidationError);
  });

  it("throws on invalid secret names", () => {
    expect(() =>
      validateManifest({
        app_id: "a.b.c",
        name: "x",
        defaults: false,
        secrets: {
          anthropic_api_key: ["read"],
        },
      }),
    ).toThrow(ManifestValidationError);
  });
});

// ---------------------------------------------------------------------------
// resolveManifestKnowledgeRoot
// ---------------------------------------------------------------------------

describe("resolveManifestKnowledgeRoot", () => {
  it("maps true to the default root", () => {
    expect(resolveManifestKnowledgeRoot(true)).toBe(DEFAULT_KNOWLEDGE_ROOT);
  });

  it("passes explicit knowledge markdown roots through", () => {
    expect(resolveManifestKnowledgeRoot("knowledge/custom.md")).toBe(
      "knowledge/custom.md",
    );
  });

  it("returns undefined when omitted", () => {
    expect(resolveManifestKnowledgeRoot(undefined)).toBeUndefined();
  });
});

// ---------------------------------------------------------------------------
// resolveManifestDocs
// ---------------------------------------------------------------------------

describe("resolveManifestDocs", () => {
  it("accepts public HTTPS doc URL strings and structured entries alongside knowledge", () => {
    const manifest: Manifest = {
      app_id: "xyz.tinycloud.tinychat",
      name: "TinyCloud One",
      knowledge: "knowledge/app.md",
      docs: [
        "https://agents.tinycloud.xyz/skills/chat.md",
        {
          url: "https://agents.tinycloud.xyz/skills/feed.md",
          title: "TinyCloud One Feed skill",
          description: "Read before posting cards or reading responses.",
        },
      ],
    };

    expect(() => validateManifest(manifest)).not.toThrow();
    expect(resolveManifestKnowledgeRoot(manifest.knowledge)).toBe("knowledge/app.md");
    expect(resolveManifestDocs(manifest.docs)).toEqual([
      { url: "https://agents.tinycloud.xyz/skills/chat.md" },
      {
        url: "https://agents.tinycloud.xyz/skills/feed.md",
        title: "TinyCloud One Feed skill",
        description: "Read before posting cards or reading responses.",
      },
    ]);
  });

  it("creates zero capabilities when resolving a manifest with docs", () => {
    const resolved = resolveManifest({
      app_id: "com.example.docs",
      name: "Docs App",
      defaults: false,
      docs: ["https://agents.tinycloud.xyz/skills/feed.md"],
      permissions: [],
    });

    expect(resolved.resources).toEqual([]);
    expect(resolved.additionalDelegates).toEqual([]);
  });

  it("deduplicates repeated URLs while preserving first-seen order", () => {
    expect(
      resolveManifestDocs([
        { url: "https://agents.tinycloud.xyz/skills/feed.md", title: "First" },
        "https://agents.tinycloud.xyz/skills/feed.md",
        "https://agents.tinycloud.xyz/skills/chat.md",
      ]),
    ).toEqual([
      { url: "https://agents.tinycloud.xyz/skills/feed.md", title: "First" },
      { url: "https://agents.tinycloud.xyz/skills/chat.md" },
    ]);
  });

  it("returns empty array when omitted", () => {
    expect(resolveManifestDocs(undefined)).toEqual([]);
  });

  it("keeps in-space knowledge validation restricted to knowledge/*.md", () => {
    expect(() =>
      validateManifest({
        app_id: "com.listen.app",
        name: "Listen",
        knowledge: "https://agents.tinycloud.xyz/skills/feed.md",
      }),
    ).toThrow(ManifestValidationError);
  });

  it("rejects non-array docs, too many entries, and invalid entry shapes", () => {
    expect(() => resolveManifestDocs("https://agents.tinycloud.xyz/skills/feed.md" as unknown as Manifest["docs"])).toThrow(
      ManifestValidationError,
    );
    expect(() => resolveManifestDocs([null] as unknown as Manifest["docs"])).toThrow(ManifestValidationError);
    expect(() =>
      resolveManifestDocs(
        Array.from({ length: MAX_MANIFEST_DOCS + 1 }, (_, i) => `https://example.com/doc-${i}.md`),
      ),
    ).toThrow(ManifestValidationError);
  });

  it("rejects unsafe schemes, embedded credentials, non-public hosts, and control characters", () => {
    const badUrls = [
      "",
      "   https://agents.tinycloud.xyz/skills/feed.md",
      "https://agents.tinycloud.xyz/skills/feed.md\n",
      "http://agents.tinycloud.xyz/skills/feed.md",
      "javascript:alert(1)",
      "file:///etc/passwd",
      "data:text/markdown,hello",
      "https://user:pass@agents.tinycloud.xyz/skills/feed.md",
      "https://user@agents.tinycloud.xyz/skills/feed.md",
      "https://@agents.tinycloud.xyz/skills/feed.md",
      "https://localhost/skills/feed.md",
      "https://sub.localhost/skills/feed.md",
      "https://service.local/skills/feed.md",
      "https://service.internal/skills/feed.md",
      "https://intranet/skills/feed.md",
      "https://127.0.0.1/skills/feed.md",
      "https://169.254.169.254/latest/meta-data",
      "https://2130706433/skills/feed.md",
      "https://0x7f.1/skills/feed.md",
      "https://[::1]/skills/feed.md",
      `https://agents.tinycloud.xyz/${"a".repeat(MAX_MANIFEST_DOC_URL_LENGTH)}`,
    ];
    for (const url of badUrls) {
      expect(() => validateManifest({ app_id: "a.b.c", name: "x", docs: [url] })).toThrow(ManifestValidationError);
      expect(() => validateManifest({ app_id: "a.b.c", name: "x", docs: [{ url }] })).toThrow(ManifestValidationError);
    }

    expect(() =>
      validateManifest({
        app_id: "a.b.c",
        name: "x",
        docs: [{ url: "https://agents.tinycloud.xyz/skills/feed.md", title: "   " }],
      }),
    ).toThrow(ManifestValidationError);
    expect(() =>
      validateManifest({
        app_id: "a.b.c",
        name: "x",
        docs: [{ url: "https://agents.tinycloud.xyz/skills/feed.md", description: "line1\nline2" }],
      }),
    ).toThrow(ManifestValidationError);
    expect(() =>
      validateManifest({
        app_id: "a.b.c",
        name: "x",
        docs: [{ url: "https://agents.tinycloud.xyz/skills/feed.md", description: "a".repeat(MAX_MANIFEST_DOC_TEXT_LENGTH + 1) }],
      }),
    ).toThrow(ManifestValidationError);
  });

  it("rejects {owner} placeholders, braces, and percent-encoded braces in standalone resolveManifestDocs()", () => {
    const badBraceUrls = [
      "https://agents.tinycloud.xyz/{owner}/feed.md",
      "https://agents.tinycloud.xyz/%7Bowner%7D/feed.md",
      "https://agents.tinycloud.xyz/%7bowner%7d/feed.md",
      "https://agents.tinycloud.xyz/skills/{id}.md",
    ];
    for (const url of badBraceUrls) {
      expect(() => resolveManifestDocs([url])).toThrow(ManifestValidationError);
      expect(() => resolveManifestDocs([{ url }])).toThrow(ManifestValidationError);
    }

    const badTexts = ["Docs for {owner}", "Docs %7bowner%7d", "Title } extra", "For %7Bowner%7D", "Note {x}"];
    for (const badText of badTexts) {
      expect(() =>
        resolveManifestDocs([{ url: "https://agents.tinycloud.xyz/skills/feed.md", title: badText }]),
      ).toThrow(ManifestValidationError);
      expect(() =>
        resolveManifestDocs([{ url: "https://agents.tinycloud.xyz/skills/feed.md", description: badText }]),
      ).toThrow(ManifestValidationError);
    }

    expect(() =>
      resolveManifestOwner(
        {
          app_id: "a.b.c",
          name: "x",
          docs: ["https://agents.tinycloud.xyz/{owner}/feed.md"],
        },
        "did:pkh:eip155:1:0x5aAeb6053F3E94C9b9A09f33669435E7Ef1BeAed",
      ),
    ).toThrow(ManifestValidationError);
    expect(() =>
      resolveManifestOwner(
        {
          app_id: "a.b.c",
          name: "x",
          docs: [{ url: "https://agents.tinycloud.xyz/skills/feed.md", description: "For {owner}" }],
        },
        "did:pkh:eip155:1:0x5aAeb6053F3E94C9b9A09f33669435E7Ef1BeAed",
      ),
    ).toThrow(ManifestValidationError);
  });

  it("rejects bidi, zero-width, line/paragraph separator, and C1 control characters across url, title, and description", () => {
    const invisibleChars = [
      "\u202E", // RLO
      "\u2066", // LRI
      "\u200D", // ZWJ
      "\u200B", // ZWSP
      "\u2028", // line separator
      "\u2029", // paragraph separator
      "\u009B", // C1 CSI
    ];
    for (const ch of invisibleChars) {
      expect(() => resolveManifestDocs([`https://agents.tinycloud.xyz/skills/feed${ch}.md`])).toThrow(
        ManifestValidationError,
      );
      expect(() => resolveManifestDocs([`https://agents.${ch}tinycloud.xyz/skills/feed.md`])).toThrow(
        ManifestValidationError,
      );
      expect(() =>
        resolveManifestDocs([{ url: "https://agents.tinycloud.xyz/skills/feed.md", title: `Feed${ch}Skill` }]),
      ).toThrow(ManifestValidationError);
      expect(() =>
        resolveManifestDocs([
          { url: "https://agents.tinycloud.xyz/skills/feed.md", description: `Read${ch}first` },
        ]),
      ).toThrow(ManifestValidationError);
    }
  });

  it("rejects URLs exceeding the max length after percent-encoding and malformed slash or empty-authority forms", () => {
    const encodedTooLong = `https://agents.tinycloud.xyz/${"é".repeat(400)}`;
    expect(encodedTooLong.length).toBeLessThanOrEqual(MAX_MANIFEST_DOC_URL_LENGTH);
    expect(new URL(encodedTooLong).href.length).toBeGreaterThan(MAX_MANIFEST_DOC_URL_LENGTH);
    expect(() => resolveManifestDocs([encodedTooLong])).toThrow(ManifestValidationError);

    const malformedAuthorities = [
      "https:///agents.tinycloud.xyz/skills/feed.md",
      "https:///@agents.tinycloud.xyz/skills/feed.md",
      "https://////agents.tinycloud.xyz/skills/feed.md",
      "https://\\@agents.tinycloud.xyz/skills/feed.md",
      "https://\\agents.tinycloud.xyz/skills/feed.md",
      "https://:@agents.tinycloud.xyz/skills/feed.md",
    ];
    for (const url of malformedAuthorities) {
      expect(() => resolveManifestDocs([url])).toThrow(ManifestValidationError);
      expect(() => resolveManifestDocs([{ url }])).toThrow(ManifestValidationError);
    }
  });
});

// ---------------------------------------------------------------------------
// resolveManifest — defaults
// ---------------------------------------------------------------------------

describe("resolveManifest — minimum manifest with defaults=true", () => {
  const resolved = resolveManifest({
    app_id: "com.listen.app",
    name: "Listen",
  });

  it("copies the id", () => {
    expect(resolved.app_id).toBe("com.listen.app");
  });

  it("defaults expiry to 30 days", () => {
    expect(resolved.expiryMs).toBe(parseExpiry(DEFAULT_EXPIRY));
  });

  it("defaults includePublicSpace to true", () => {
    expect(resolved.includePublicSpace).toBe(true);
  });

  it("defaults space to applications", () => {
    expect(new Set(resolved.resources.map((r) => r.space))).toEqual(
      new Set(["applications"]),
    );
  });

  it("includes standard defaults plus space-level capabilities read", () => {
    const services = new Set(resolved.resources.map((r) => r.service));
    expect(services.has("tinycloud.kv")).toBe(true);
    expect(services.has("tinycloud.sql")).toBe(true);
    expect(services.has("tinycloud.capabilities")).toBe(true);
    // DuckDB must NOT be included in the standard tier.
    expect(services.has("tinycloud.duckdb")).toBe(false);
  });

  it("applies the id as the default prefix", () => {
    const kv = resolved.resources.find((r) => r.service === "tinycloud.kv");
    expect(kv).toBeDefined();
    expect(kv?.path).toBe("com.listen.app/");
  });

  it("expands action short names to full URNs", () => {
    const kv = resolved.resources.find((r) => r.service === "tinycloud.kv");
    expect(kv?.actions).toEqual([
      "tinycloud.kv/get",
      "tinycloud.kv/put",
      "tinycloud.kv/del",
      "tinycloud.kv/list",
      "tinycloud.kv/metadata",
    ]);
  });

  it("always includes capabilities:read in any non-false default", () => {
    const caps = resolved.resources.find(
      (r) => r.service === "tinycloud.capabilities",
    );
    expect(caps?.actions).toContain("tinycloud.capabilities/read");
    expect(caps?.space).toBe("applications");
    expect(caps?.path).toBe("");
  });
});

describe("resolveManifest — defaults tiers", () => {
  it("false produces no default resources", () => {
    const resolved = resolveManifest({
      app_id: "a.b.c",
      name: "x",
      defaults: false,
    });
    expect(resolved.resources).toEqual([]);
  });

  it("admin includes sql/schema and only implicit capabilities/read", () => {
    const resolved = resolveManifest({
      app_id: "a.b.c",
      name: "x",
      defaults: "admin",
    });
    const sql = resolved.resources.find((r) => r.service === "tinycloud.sql");
    expect(sql?.actions).toContain("tinycloud.sql/schema");
    const caps = resolved.resources.find(
      (r) => r.service === "tinycloud.capabilities",
    );
    expect(caps?.actions).toEqual(["tinycloud.capabilities/read"]);
    // DuckDB still opt-in.
    expect(
      resolved.resources.find((r) => r.service === "tinycloud.duckdb"),
    ).toBeUndefined();
  });

  it("all includes DuckDB", () => {
    const resolved = resolveManifest({
      app_id: "a.b.c",
      name: "x",
      defaults: "all",
    });
    const duckdb = resolved.resources.find(
      (r) => r.service === "tinycloud.duckdb",
    );
    expect(duckdb).toBeDefined();
    expect(duckdb?.actions).toEqual([
      "tinycloud.duckdb/read",
      "tinycloud.duckdb/write",
    ]);
  });

  it("unknown defaults string silently falls back to true without throwing", () => {
    const resolved = resolveManifest({
      app_id: "a.b.c",
      name: "x",
      defaults: "super-admin" as unknown as Manifest["defaults"],
    });
    // Standard tier, not admin or all.
    const sql = resolved.resources.find((r) => r.service === "tinycloud.sql");
    expect(sql?.actions).not.toContain("tinycloud.sql/schema");
  });

  it("adds capabilities read for explicit permission spaces", () => {
    const resolved = resolveManifest({
      app_id: "a.b.c",
      name: "x",
      defaults: false,
      permissions: [
        {
          service: "tinycloud.kv",
          space: "applications",
          path: "data/",
          actions: ["get"],
        },
        {
          service: "tinycloud.sql",
          space: "analytics",
          path: "events",
          actions: ["read"],
        },
      ],
    });

    expect(
      resolved.resources.filter(
        (resource) => resource.service === "tinycloud.capabilities",
      ),
    ).toEqual([
      {
        service: "tinycloud.capabilities",
        space: "applications",
        path: "",
        actions: ["tinycloud.capabilities/read"],
      },
      {
        service: "tinycloud.capabilities",
        space: "analytics",
        path: "",
        actions: ["tinycloud.capabilities/read"],
      },
    ]);
  });
});

describe("resolveManifest — secrets shorthand", () => {
  it("defaults secrets to read permissions in the secrets space", () => {
    const resolved = resolveManifest({
      app_id: "com.listen.app",
      name: "Listen",
      defaults: false,
      secrets: {
        ANTHROPIC_API_KEY: true,
      },
    });

    expect(resolved.resources).toEqual(
      expect.arrayContaining([
        {
          service: "tinycloud.kv",
          space: "secrets",
          path: "vault/secrets/ANTHROPIC_API_KEY",
          actions: ["tinycloud.kv/get"],
        },
        {
          service: "tinycloud.capabilities",
          space: "secrets",
          path: "",
          actions: ["tinycloud.capabilities/read"],
        },
      ]),
    );
  });

  it("supports object form and preserves per-secret metadata", () => {
    const resolved = resolveManifest({
      app_id: "com.listen.app",
      name: "Listen",
      defaults: false,
      secrets: {
        ANTHROPIC_API_KEY: {
          expiry: "7d",
          description: "Call Anthropic.",
        },
      },
    });

    const secretResource = resolved.resources.find(
      (resource) => resource.path === "vault/secrets/ANTHROPIC_API_KEY",
    );
    expect(secretResource?.actions).toEqual(["tinycloud.kv/get"]);
    expect(secretResource?.expiryMs).toBe(parseExpiry("7d"));
    expect(secretResource?.description).toBe("Call Anthropic.");
  });

  it("supports scoped object form and defaults name to the manifest key", () => {
    const resolved = resolveManifest({
      app_id: "com.listen.app",
      name: "Listen",
      defaults: false,
      secrets: {
        ANTHROPIC_API_KEY: {
          scope: "Food Tracker",
        },
      },
    });

    expect(resolved.resources).toEqual(
      expect.arrayContaining([
        {
          service: "tinycloud.kv",
          space: "secrets",
          path: "vault/secrets/scoped/food-tracker/ANTHROPIC_API_KEY",
          actions: ["tinycloud.kv/get"],
        },
      ]),
    );
  });

  it("supports scoped aliases with an explicit vault secret name", () => {
    const resolved = resolveManifest({
      app_id: "com.listen.app",
      name: "Listen",
      defaults: false,
      secrets: {
        FOOD_TRACKER_ANTHROPIC_API_KEY: {
          scope: "food-tracker",
          name: "ANTHROPIC_API_KEY",
          actions: ["read", "write"],
        },
      },
    });

    expect(resourceCapabilitiesToSpaceAbilitiesMap(resolved.resources).secrets.kv).toEqual({
      "vault/secrets/scoped/food-tracker/ANTHROPIC_API_KEY": [
        "tinycloud.kv/get",
        "tinycloud.kv/put",
      ],
    });
  });

  it("rejects reserved explicit secret scopes", () => {
    expect(() =>
      resolveManifest({
        app_id: "com.listen.app",
        name: "Listen",
        defaults: false,
        secrets: {
          ANTHROPIC_API_KEY: {
            scope: "global",
          },
        },
      }),
    ).toThrow(/reserved/);
  });

  it("groups secret capabilities into the secrets space abilities map", () => {
    const resolved = resolveManifest({
      app_id: "com.listen.app",
      name: "Listen",
      defaults: false,
      secrets: {
        ANTHROPIC_API_KEY: ["read", "write", "delete"],
      },
    });

    expect(resourceCapabilitiesToSpaceAbilitiesMap(resolved.resources)).toEqual({
      secrets: {
        capabilities: {
          "": ["tinycloud.capabilities/read"],
        },
        kv: {
          "vault/secrets/ANTHROPIC_API_KEY": [
            "tinycloud.kv/get",
            "tinycloud.kv/put",
            "tinycloud.kv/del",
          ],
        },
      },
    });
  });
});

describe("resolveManifest — vault shorthand", () => {
  it("compiles tinycloud.vault manifest permissions into KV resources", () => {
    const resolved = resolveManifest({
      app_id: "com.listen.app",
      name: "Listen",
      defaults: false,
      permissions: [
        {
          service: "tinycloud.vault",
          space: "secrets",
          path: "secrets/ANTHROPIC_API_KEY",
          actions: ["read", "write"],
          skipPrefix: true,
        },
      ],
    });

    expect(resolved.resources).toEqual(
      expect.arrayContaining([
        {
          service: "tinycloud.kv",
          space: "secrets",
          path: "vault/secrets/ANTHROPIC_API_KEY",
          actions: ["tinycloud.kv/get", "tinycloud.kv/put"],
        },
        {
          service: "tinycloud.capabilities",
          space: "secrets",
          path: "",
          actions: ["tinycloud.capabilities/read"],
        },
      ]),
    );
  });

  it("applies the manifest prefix before expanding vault storage paths", () => {
    const resolved = resolveManifest({
      app_id: "com.listen.app",
      name: "Listen",
      defaults: false,
      permissions: [
        {
          service: "tinycloud.vault",
          path: "profiles/current",
          actions: ["read"],
        },
      ],
    });

    expect(resolved.resources).toEqual(
      expect.arrayContaining([
        expect.objectContaining({
          service: "tinycloud.kv",
          path: "vault/com.listen.app/profiles/current",
          actions: ["tinycloud.kv/get"],
        }),
      ]),
    );
  });
});

// ---------------------------------------------------------------------------
// resolveManifest — prefix semantics
// ---------------------------------------------------------------------------

describe("resolveManifest — prefix semantics", () => {
  it("skipPrefix: true leaves the path untouched", () => {
    const resolved = resolveManifest({
      app_id: "com.listen.app",
      name: "x",
      defaults: false,
      permissions: [
        {
          service: "tinycloud.kv",
          space: "default",
          path: "shared/images/",
          actions: ["get"],
          skipPrefix: true,
        },
      ],
    });
    expect(resolved.resources[0]?.path).toBe("shared/images/");
  });

  it('prefix: "" disables prefix application globally', () => {
    const resolved = resolveManifest({
      app_id: "com.listen.app",
      name: "x",
      prefix: "",
      defaults: false,
      permissions: [
        {
          service: "tinycloud.kv",
          space: "default",
          path: "foo/",
          actions: ["get"],
        },
      ],
    });
    expect(resolved.resources[0]?.path).toBe("foo/");
  });

  it("explicit prefix overrides the id", () => {
    const resolved = resolveManifest({
      app_id: "com.listen.app",
      name: "x",
      prefix: "other.prefix",
      defaults: false,
      permissions: [
        {
          service: "tinycloud.kv",
          space: "default",
          path: "data/",
          actions: ["get"],
        },
      ],
    });
    expect(resolved.resources[0]?.path).toBe("other.prefix/data/");
  });

  it("a manifest with did becomes a materializable delegate target", () => {
    const resolved = resolveManifest({
      app_id: "com.listen.app",
      name: "x",
      did: "did:pkh:eip155:1:0x0000000000000000000000000000000000000001",
      defaults: false,
      permissions: [
        {
          service: "tinycloud.sql",
          path: "data.sqlite",
          actions: ["read"],
        },
      ],
    });
    expect(resolved.additionalDelegates).toHaveLength(1);
    const delegate = resolved.additionalDelegates[0]!;
    expect(delegate.permissions[0]?.path).toBe("com.listen.app/data.sqlite");
    expect(delegate.permissions[0]?.space).toBe("applications");
  });

  it("permissions honor skipPrefix on individual entries", () => {
    const resolved = resolveManifest({
      app_id: "com.listen.app",
      name: "x",
      defaults: false,
      permissions: [
        {
          service: "tinycloud.kv",
          path: "shared/",
          actions: ["get"],
          skipPrefix: true,
        },
      ],
    });
    expect(resolved.resources[0]?.path).toBe("shared/");
  });

  it("preserves per-permission descriptions on resolved resources and delegates", () => {
    const resolved = resolveManifest({
      app_id: "com.listen.app",
      name: "x",
      did: "did:pkh:eip155:1:0x0000000000000000000000000000000000000001",
      defaults: false,
      permissions: [
        {
          service: "tinycloud.sql",
          path: "data.sqlite",
          actions: ["read"],
          description: "Read conversation rows for transcript sync.",
        },
      ],
    });

    expect(resolved.resources[0]?.description).toBe(
      "Read conversation rows for transcript sync.",
    );
    expect(resolved.additionalDelegates[0]?.permissions[0]?.description).toBe(
      "Read conversation rows for transcript sync.",
    );
  });
});

// ---------------------------------------------------------------------------
// resolveManifest — expiry inheritance
// ---------------------------------------------------------------------------

describe("resolveManifest — expiry inheritance", () => {
  it("uses manifest expiry as the session default", () => {
    const resolved = resolveManifest({
      app_id: "a.b.c",
      name: "x",
      expiry: "7d",
      defaults: false,
    });
    expect(resolved.expiryMs).toBe(parseExpiry("7d"));
  });

  it("per-permission expiry overrides manifest expiry", () => {
    const resolved = resolveManifest({
      app_id: "a.b.c",
      name: "x",
      expiry: "7d",
      defaults: false,
      permissions: [
        {
          service: "tinycloud.kv",
          space: "default",
          path: "/",
          actions: ["get"],
          expiry: "1h",
        },
      ],
    });
    expect(resolved.resources[0]?.expiryMs).toBe(parseExpiry("1h"));
  });

  it("manifest expiry is inherited by its delegate target", () => {
    const resolved = resolveManifest({
      app_id: "a.b.c",
      name: "x",
      did: "did:pkh:eip155:1:0x0000000000000000000000000000000000000001",
      expiry: "1h",
      defaults: false,
      permissions: [
        {
          service: "tinycloud.kv",
          path: "/",
          actions: ["get"],
        },
      ],
    });
    const delegate = resolved.additionalDelegates[0]!;
    expect(delegate.expiryMs).toBe(parseExpiry("1h"));
  });
});

// ---------------------------------------------------------------------------
// Composition example — backend addendum
// ---------------------------------------------------------------------------

describe("resolveManifest — end-to-end composition", () => {
  it("matches the spec composition example", () => {
    const appManifest: Manifest = {
      app_id: "com.listen.app",
      name: "Listen",
      defaults: false,
      permissions: [
        {
          service: "tinycloud.sql",
          path: "data.sqlite",
          actions: ["read", "write"],
          description: "Read and write app conversation data.",
        },
      ],
    };
    const backendManifest: Manifest = {
      app_id: "com.listen.app",
      name: "backend",
      did: "did:pkh:eip155:1:0x000000000000000000000000000000000000dead",
      expiry: "7d",
      defaults: false,
      permissions: [
        {
          service: "tinycloud.sql",
          path: "data.sqlite",
          actions: ["read", "write"],
          description: "Read and write app conversation data.",
        },
      ],
    };

    const request = composeManifestRequest([appManifest, backendManifest]);
    expect(request.resources).toEqual(
      expect.arrayContaining([
        expect.objectContaining({
          service: "tinycloud.sql",
          space: "applications",
          path: "com.listen.app/data.sqlite",
          actions: ["tinycloud.sql/read", "tinycloud.sql/write"],
          description: "Read and write app conversation data.",
        }),
        expect.objectContaining({
          service: "tinycloud.kv",
          space: "account",
          path: "applications/",
          actions: [
            "tinycloud.kv/get",
            "tinycloud.kv/put",
            "tinycloud.kv/list",
          ],
        }),
        expect.objectContaining({
          service: "tinycloud.kv",
          space: "account",
          path: "spaces/",
          actions: [
            "tinycloud.kv/get",
            "tinycloud.kv/put",
            "tinycloud.kv/list",
          ],
        }),
        expect.objectContaining({
          service: "tinycloud.sql",
          space: "account",
          path: "account",
          actions: ["tinycloud.sql/read", "tinycloud.sql/write", "tinycloud.sql/schema"],
        }),
        expect.objectContaining({
          service: "tinycloud.capabilities",
          space: "applications",
          path: "",
          actions: ["tinycloud.capabilities/read"],
        }),
        expect.objectContaining({
          service: "tinycloud.capabilities",
          space: "account",
          path: "",
          actions: ["tinycloud.capabilities/read"],
        }),
      ]),
    );

    expect(request.delegationTargets).toHaveLength(1);
    const delegate = request.delegationTargets[0]!;
    expect(delegate.did).toBe(
      "did:pkh:eip155:1:0x000000000000000000000000000000000000dead",
    );
    expect(delegate.expiryMs).toBe(parseExpiry("7d"));
    expect(delegate.permissions[0]?.path).toBe("com.listen.app/data.sqlite");
    expect(delegate.permissions[0]?.space).toBe("applications");
    expect(delegate.permissions[0]?.actions).toEqual([
      "tinycloud.sql/read",
      "tinycloud.sql/write",
    ]);
    expect(delegate.permissions[0]?.description).toBe(
      "Read and write app conversation data.",
    );
    expect(request.registryRecords).toEqual([
      {
        key: "applications/com.listen.app",
        app_id: "com.listen.app",
        manifests: [appManifest, backendManifest],
      },
    ]);
  });

  it("adds exact bootstrap marker coverage to implicit account permissions", () => {
    const request = composeManifestRequest([
      { app_id: "com.listen.app", name: "Listen", defaults: false },
    ]);

    expect(request.resources).toContainEqual({
      service: "tinycloud.kv",
      space: "account",
      path: "system/bootstrap/complete",
      actions: ["tinycloud.kv/get", "tinycloud.kv/put"],
    });
    expect(request.resources.some((resource) => resource.path === "system/bootstrap/")).toBe(false);
  });

  it("can omit implicit account registry permissions", () => {
    const request = composeManifestRequest(
      [{ app_id: "com.listen.app", name: "Listen", defaults: false }],
      { includeAccountRegistryPermissions: false },
    );

    expect(request.resources.some((r) => r.space === "account")).toBe(false);
    expect(request.registryRecords).toEqual([]);
  });

  it("preserves explicit account resources when implicit permissions are disabled", () => {
    const request = composeManifestRequest(
      [{
        app_id: "com.listen.app",
        name: "Listen",
        defaults: false,
        prefix: "",
        space: "account",
        permissions: [{
          service: "tinycloud.kv",
          path: "caller-owned",
          actions: ["get"],
        }],
      }],
      { includeAccountRegistryPermissions: false },
    );

    expect(request.resources).toContainEqual({
      service: "tinycloud.kv",
      space: "account",
      path: "caller-owned",
      actions: ["tinycloud.kv/get"],
    });
    expect(request.resources.some((resource) =>
      resource.space === "account" &&
      ["applications/", "spaces/", "system/bootstrap/complete", "account"].includes(resource.path)
    )).toBe(false);
    expect(request.resources).toContainEqual({
      service: "tinycloud.capabilities",
      space: "account",
      path: "",
      actions: ["tinycloud.capabilities/read"],
    });
  });

  it("encodes an account-scoped space list permission without granting other space actions", () => {
    const resolved = resolveManifest({
      app_id: "xyz.tinycloud.account",
      name: "TinyCloud Account",
      defaults: false,
      includePublicSpace: false,
      permissions: [{
        service: "tinycloud.space",
        space: "account",
        path: "",
        actions: ["list"],
        skipPrefix: true,
      }],
    });

    expect(resourceCapabilitiesToSpaceAbilitiesMap(resolved.resources)).toEqual({
      account: {
        capabilities: { "": ["tinycloud.capabilities/read"] },
        space: { "": ["tinycloud.space/list"] },
      },
    });
  });

  it("includes delegation revocation in the consolidated session request", () => {
    const resolved = resolveManifest({
      app_id: "com.feed.app",
      name: "Feed",
      defaults: false,
      space: "feed-space",
      prefix: "",
      permissions: [{
        service: "tinycloud.delegation",
        path: "",
        actions: ["revoke", "status"],
      }],
    });

    expect(resourceCapabilitiesToSpaceAbilitiesMap(resolved.resources)).toEqual({
      "feed-space": {
        capabilities: { "": ["tinycloud.capabilities/read"] },
        delegation: { "": [
          "tinycloud.delegation/revoke",
          "tinycloud.delegation/status",
        ] },
      },
    });
  });
});
