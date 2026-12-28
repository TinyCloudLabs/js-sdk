import { expect, test } from "bun:test";
import { tcAppsApprovalReason } from "./tc-apps.js";

const space = "tinycloud:pkh:eip155:1:0x1111111111111111111111111111111111111111:applications";
const root = "xyz.tinycloud.tinyapps.books/";
const bookRead = { service: "tinycloud.kv", space, path: root, actions: ["tinycloud.kv/get", "tinycloud.kv/list"] };
const bookMarkers = { ...bookRead, path: `${root}index-stale/`, actions: ["tinycloud.kv/list", "tinycloud.kv/put", "tinycloud.kv/del"] };
const tagged = <T>(...permissions: T[]) => permissions.map((permission) => ({ ...permission, description: "Search TinyCloud app records" }));

test.each([["put", "add or change"], ["del", "delete"]])("search copy cannot hide record %s authority", (action, ordinaryText) => {
  // The write right can arrive as a second entry for the same folder.
  const scopes = tagged(bookRead, bookMarkers, { ...bookRead, actions: [`tinycloud.kv/${action}`] });
  const reason = tcAppsApprovalReason(scopes);
  expect(reason).toContain(`${ordinaryText} your personal records for books`);
  expect(reason).not.toContain("doesn't let it change or delete");
});

test.each([
  ["apps", { ...bookRead, path: "xyz.tinycloud.tinyapps.films/" }, "read, list your personal records for films"],
  ["layouts", { ...bookRead, space: space.replace(/:applications$/, ":default"), path: "xyz.tinycloud.agent-data/books/" }, "xyz.tinycloud.agent-data/books/"],
  ["owner spaces", { ...bookRead, space: space.replace("0x1", "0x2") }, "status markers for the searchable copy"],
])("search copy does not describe mixed %s", (_kind, otherScope, detail) => {
  const reason = tcAppsApprovalReason(tagged(bookRead, bookMarkers, otherScope));
  expect(reason).toContain(detail);
  expect(reason).not.toContain("doesn't let it change or delete");
});

test("search copy leaves a different service to the generic approval", () => {
  expect(tcAppsApprovalReason(tagged(bookRead, bookMarkers, { ...bookRead, service: "tinycloud.fs" }))).toBeUndefined();
});

test("search copy falls back for an additional marker right", () => {
  const markerGet = { ...bookMarkers, actions: ["tinycloud.kv/get"] };
  expect(tcAppsApprovalReason(tagged(bookRead, bookMarkers, markerGet))).toContain("read, list, add or change, delete status markers");
});

test("standalone SQL read consent cannot claim the right to change the copy", () => {
  const readOnly = { service: "tinycloud.sql", space, path: `${root}index`, actions: ["tinycloud.sql/read"] };
  const reason = tcAppsApprovalReason(tagged(readOnly));
  expect(reason).toContain("read the searchable copy");
  expect(reason).not.toContain("read and change");
});
