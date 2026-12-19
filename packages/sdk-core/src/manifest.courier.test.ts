/**
 * Manifest tests for Courier room capabilities (`tinycloud.courier`).
 */
import { describe, expect, it } from "bun:test";

import {
  COURIER_ABILITIES,
  COURIER_PERMISSION_SERVICE,
  ManifestValidationError,
  SERVICE_LONG_TO_SHORT,
  SERVICE_SHORT_TO_LONG,
  expandPermissionEntries,
  resourceCapabilitiesToAbilitiesMap,
} from "./manifest";

describe("manifest tinycloud.courier mapping", () => {
  it("registers the short/long service mapping", () => {
    expect(SERVICE_SHORT_TO_LONG.courier).toBe("tinycloud.courier");
    expect(SERVICE_LONG_TO_SHORT["tinycloud.courier"]).toBe("courier");
  });

  it("lists the seven room abilities", () => {
    expect([...COURIER_ABILITIES]).toEqual([
      "room.create", "room.admit", "room.remove", "invite.issue", "agent.add", "room.post", "room.join",
    ]);
  });
});

describe("expandPermissionEntries (courier)", () => {
  it("expands short names on rooms/ and skips the app prefix", () => {
    expect(expandPermissionEntries([
      { service: COURIER_PERMISSION_SERVICE, space: "agents", path: "rooms/", actions: ["room.create", "invite.issue", "tinycloud.courier/room.admit"] },
    ])).toEqual([
      {
        service: COURIER_PERMISSION_SERVICE,
        space: "agents",
        path: "rooms/",
        actions: ["tinycloud.courier/room.create", "tinycloud.courier/invite.issue", "tinycloud.courier/room.admit"],
        skipPrefix: true,
      },
    ]);
  });

  it("accepts one room for room.join and room.post", () => {
    const [entry] = expandPermissionEntries([
      { service: COURIER_PERMISSION_SERVICE, space: "agents", path: "rooms/ch_01JABCDEF", actions: ["room.join", "room.post"] },
    ]);
    expect(entry!.actions).toEqual(["tinycloud.courier/room.join", "tinycloud.courier/room.post"]);
  });

  it("accepts room.join on every room, so a room manager can pass tickets on to guests", () => {
    const [entry] = expandPermissionEntries([
      { service: COURIER_PERMISSION_SERVICE, space: "agents", path: "rooms/", actions: ["invite.issue", "room.join"] },
    ]);
    expect(entry!.actions).toEqual(["tinycloud.courier/invite.issue", "tinycloud.courier/room.join"]);
  });

  it("refuses unknown abilities, bad paths, and misplaced scopes", () => {
    const bad = [
      { path: "rooms/", actions: ["room.delete"] },
      { path: "streams/", actions: ["room.post"] },
      { path: "rooms/a/b", actions: ["room.post"] },
      { path: "rooms/ch_1", actions: ["room.create"] },
      { path: "rooms/", actions: [] },
    ];
    for (const entry of bad) {
      expect(() => expandPermissionEntries([{ service: COURIER_PERMISSION_SERVICE, space: "agents", ...entry }])).toThrow(ManifestValidationError);
    }
  });

  it("encodes into the courier recap namespace", () => {
    const map = resourceCapabilitiesToAbilitiesMap([
      { service: COURIER_PERMISSION_SERVICE, space: "agents", path: "rooms/", actions: ["tinycloud.courier/room.create"] },
    ]);
    expect(map).toEqual({ courier: { "rooms/": ["tinycloud.courier/room.create"] } });
  });
});
