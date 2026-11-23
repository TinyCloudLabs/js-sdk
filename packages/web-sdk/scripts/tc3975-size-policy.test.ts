import { expect, test } from "bun:test";
import ledger from "./replica-size-ledger.json";
import {
  ancestryPins,
  rootCeilingFor,
  validateLedger,
  validateTc3975SignInWarningsRootTransition,
} from "./replica-size-policy";

const measuredHead = "e11cfa271a872df5e9fed3f978e0d3f3ecb82b67";
const row = ledger.tc3975SignInWarningsRoot;

test("TC-3975 selects the exact root ceilings measured in both canonical CI jobs", () => {
  validateLedger(ledger);
  expect(row.base).toBe("c70e31715dbc62741625dfe2dfc6f30cece6deed");
  expect(row.sourceCommits).toEqual([measuredHead]);
  expect(row.canonicalCI).toEqual({
    run: "45177867274",
    jobs: [
      "https://github.com/TinyCloudLabs/js-sdk/actions/runs/45177867274/job/137703708459",
      "https://github.com/TinyCloudLabs/js-sdk/actions/runs/45177867274/job/137703708160",
    ],
  });
  expect(row.root).toEqual({
    delta: { "index.mjs": 167, "index.cjs": 152 },
    ceiling: { "index.mjs": 1539683, "index.cjs": 1471605 },
  });
  for (const format of ["index.mjs", "index.cjs"] as const) {
    expect(row.root.ceiling[format] - ledger.tc3802SecretKeyCapRoot.root.ceiling[format]).toBe(row.root.delta[format]);
    expect(rootCeilingFor(ledger, format)).toEqual({ row: "tc3975SignInWarningsRoot", ceiling: row.root.ceiling[format] });
  }
  expect(ancestryPins(ledger, false)).toContainEqual({ row: "tc3975SignInWarningsRoot", pin: measuredHead });
});

test("TC-3975 refuses changed bytes, removal, or an absent TC-3802 predecessor", () => {
  validateTc3975SignInWarningsRootTransition(undefined, row);
  validateTc3975SignInWarningsRootTransition(row, structuredClone(row));
  const changed = structuredClone(row);
  changed.root.ceiling["index.mjs"]++;
  expect(() => validateTc3975SignInWarningsRootTransition(undefined, changed)).toThrow("TC-3975");
  expect(() => validateTc3975SignInWarningsRootTransition(row, undefined)).toThrow("TC-3975");
  expect(() => validateLedger({ ...ledger, tc3975SignInWarningsRoot: changed })).toThrow("TC-3975");
  expect(() => validateLedger({ ...ledger, tc3802SecretKeyCapRoot: undefined })).toThrow("TC-3975");
});
