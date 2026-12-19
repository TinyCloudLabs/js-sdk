import { execFileSync } from "node:child_process";
import { resolve } from "node:path";
import type { LoadedSizes } from "./measure-replica-optional";
import { ancestryPins, approvedCiToolchainCorrection, approvedFixRequiredRatchet, approvedHardeningRatchet, approvedTc1413Ratchet, approvedTc1432Ratchet, approvedMasterDriftRatchet, approvedTc1475Ratchet, approvedTc1789Ratchet, approvedTc2043SyncScopeRatchet, approvedTc1888PurgeLocalCopyRatchet, approvedTc2096RepairBackoffRatchet, approvedTc2096LazyContentRatchet, pinLandedOn, validateGatedOnlyRatchet, type GatedOnlyRatchet, type Ledger } from "./replica-size-policy";
import { approvedTc2481RegistryFreshness, approvedTc2481WebRouting, approvedTc2481OfflineReplicaTransport, validateLedger, hasTc2481WebEvidence, isTc2481ZeroRootEntry, type Tc2481WebRouting } from "./replica-size-policy";
export type OptionalWebRoutingRatchet = Pick<Tc2481WebRouting,
  "label" | "ruling" | "base" | "sourceCommits" | "firstImport" | "reason"> & {
  canonicalCI: Tc2481WebRouting["canonicalCI"] & { before: LoadedSizes; after: LoadedSizes; delta: LoadedSizes };
  baselineAlignment: { format: "replica.cjs"; before: number; controlledBase: number; alignment: number };
};
export type CompactFixRequired = {
  sourceCommit: string;
  integratedCommit: string;
  ruling: string;
  controlledAB: {
    before: Pick<LoadedSizes, "replica.mjs" | "replica.cjs">;
    after: Pick<LoadedSizes, "replica.mjs" | "replica.cjs">;
    delta: Pick<LoadedSizes, "replica.mjs" | "replica.cjs">;
  };
  measuredPaths: Record<string, string>;
  canonicalCI: {
    run: string;
    jobs: string[];
    before: Pick<LoadedSizes, "replica.mjs" | "replica.cjs">;
    after: Pick<LoadedSizes, "replica.mjs" | "replica.cjs">;
    delta: Pick<LoadedSizes, "replica.mjs" | "replica.cjs">;
    source: string;
  };
  status: string;
};

export type OptionalEntry = LoadedSizes & { pr: string; ticket: string; note: string };
export type OptionalLedger = {
  allowance: LoadedSizes;
  entries: OptionalEntry[];
  relocations?: unknown;
  measurementCorrection?: unknown;
  gatedOnlyRatchet?: GatedOnlyRatchet;
  fixRequired?: CompactFixRequired[];
  tc2481WebRouting?: OptionalWebRoutingRatchet;
  tc2931?: OptionalTc2931Ratchet;
  tc3947?: OptionalTc2931Ratchet;
  tc4650?: OptionalTc2931Ratchet;
  tc503?: OptionalTc2931Ratchet;
  tc503Pr1386?: OptionalTc2931Ratchet;
};
export type OptionalTc2931Ratchet = Pick<OptionalWebRoutingRatchet, "label" | "ruling" | "base" | "sourceCommits" | "canonicalCI" | "firstImport" | "reason"> & {
  activation: { delta: Pick<LoadedSizes, "activation.mjs" | "activation.cjs">; ceiling: Pick<LoadedSizes, "activation.mjs" | "activation.cjs"> };
};
export const optionalFormats = ["replica.mjs", "replica.cjs", "activation.mjs", "activation.cjs"] as const;
export const relocationCommit = "2578c6a7624a3408b4584ed2331723694b8afb4b";
export const priorOptionalAllowance: LoadedSizes = {
  "replica.mjs": 45507, "replica.cjs": 65006, "activation.mjs": 23081, "activation.cjs": 24886,
};
export const relocatedOptionalAllowance: LoadedSizes = {
  ...priorOptionalAllowance, "replica.mjs": 45657, "replica.cjs": 65176,
};
/** The CI Bun 1.3.14 output differs from Bun 1.4.3 for the same ce52494d source. */
export const correctedOptionalAllowance: LoadedSizes = {
  ...relocatedOptionalAllowance, "replica.mjs": 51201, "replica.cjs": 66132,
};
export const fixRequiredOptionalAllowance: LoadedSizes = {
  ...correctedOptionalAllowance, ...approvedFixRequiredRatchet.firstImportCeiling,
};
export const ciOptionalAllowance: LoadedSizes = {
  ...approvedCiToolchainCorrection.measured.firstImportCeiling,
  ...approvedCiToolchainCorrection.measured.activationCeiling,
};
/** Only the exact approved compact grant source blob may change; CI bytes are final. */
export const approvedCompactFixRequired: CompactFixRequired = {
  sourceCommit: "a5b1ae1fc61ff352d6ea6940a1791d6cf01f1492",
  integratedCommit: "b796dc52894524ee01a4458f640ecf45906b3040",
  ruling: "Naomi TC-858 compact delegate §3:646, 2026-10-16",
  controlledAB: {
    before: { "replica.mjs": 52355, "replica.cjs": 67328 },
    after: { "replica.mjs": 52362, "replica.cjs": 67332 },
    delta: { "replica.mjs": 7, "replica.cjs": 4 },
  },
  measuredPaths: {
    "packages/node-sdk/src/replication/authority.ts": "0990eecad96ebaa25a615fafe7558ec124b62c7f",
  },
  canonicalCI: {
    run: "https://github.com/TinyCloudLabs/js-sdk/actions/runs/38977256904",
    jobs: [
      "https://github.com/TinyCloudLabs/js-sdk/actions/runs/38977256904/job/117229580745",
      "https://github.com/TinyCloudLabs/js-sdk/actions/runs/38977256904/job/117229580982",
    ],
    before: { "replica.mjs": 51785, "replica.cjs": 66995 },
    after: { "replica.mjs": 51791, "replica.cjs": 67009 },
    delta: { "replica.mjs": 6, "replica.cjs": 14 },
    source: "Only measured-input change: approved authority.ts blob 0990eecad96ebaa25a615fafe7558ec124b62c7f",
  },
  status: "final: GitHub CI canonical, zero headroom",
};
export const compactFixOptionalAllowance: LoadedSizes = {
  ...ciOptionalAllowance, "replica.mjs": 51791, "replica.cjs": 67009,
};
/** The #565 hardening ratchet's exact canonical first-import and activation ceilings. */
export const hardeningOptionalAllowance: LoadedSizes = {
  ...approvedHardeningRatchet.firstImport.ceiling, ...approvedHardeningRatchet.activation.ceiling,
};
/** The TC-1413 ratchet's exact canonical first-import and activation ceilings. */
export const tc1413OptionalAllowance: LoadedSizes = {
  ...approvedTc1413Ratchet.firstImport.ceiling, ...approvedTc1413Ratchet.activation.ceiling,
};
/** The TC-1432 ratchet's exact canonical first-import and activation ceilings. */
export const tc1432OptionalAllowance: LoadedSizes = {
  ...approvedTc1432Ratchet.firstImport.ceiling, ...approvedTc1432Ratchet.activation.ceiling,
};
/** The TC-1475 ratchet's exact canonical first-import and activation ceilings. */
export const tc1475OptionalAllowance: LoadedSizes = {
  ...approvedTc1475Ratchet.firstImport.ceiling, ...approvedTc1475Ratchet.activation.ceiling,
};
/** The master-drift ratchet's exact canonical first-import and activation ceilings. */
export const masterDriftOptionalAllowance: LoadedSizes = {
  ...approvedMasterDriftRatchet.firstImport.ceiling, ...approvedMasterDriftRatchet.activation.ceiling,
};
/** The sdk-services 3.3.1 pin ratchet's exact canonical first-import and activation ceilings. */
export const tc1789OptionalAllowance: LoadedSizes = {
  ...approvedTc1789Ratchet.firstImport.ceiling, ...approvedTc1789Ratchet.activation.ceiling,
};
/** The TC-2043 replication syncScope ratchet's cumulative optional ledger caps. */
export const tc2043OptionalAllowance: LoadedSizes = {
  ...approvedTc2043SyncScopeRatchet.firstImport.ceiling, ...approvedTc2043SyncScopeRatchet.activation.ceiling,
};
/** The TC-1888 sign-out local copy ratchet's cumulative optional ledger caps. */
export const tc1888OptionalAllowance: LoadedSizes = {
  ...approvedTc1888PurgeLocalCopyRatchet.firstImport.ceiling, ...approvedTc1888PurgeLocalCopyRatchet.activation.ceiling,
};
/** The TC-2096 capped replica repair backoff ratchet's cumulative optional ledger caps. */
export const tc2096OptionalAllowance: LoadedSizes = {
  ...approvedTc2096RepairBackoffRatchet.firstImport.ceiling, ...approvedTc2096RepairBackoffRatchet.activation.ceiling,
};
/** The TC-2096 lazy content fetch ratchet's cumulative optional ledger caps: the repair-backoff caps plus this row's first-import and activation deltas. */
export const tc2096LazyOptionalAllowance: LoadedSizes = {
  ...approvedTc2096LazyContentRatchet.firstImport.ceiling, ...approvedTc2096LazyContentRatchet.activation.ceiling,
};
/** The optional record carries the same final source, CI and investigation evidence as the root row. */
export const approvedTc2481WebOptional: OptionalWebRoutingRatchet = {
  label: approvedTc2481WebRouting.label,
  ruling: approvedTc2481WebRouting.ruling,
  base: approvedTc2481WebRouting.base,
  sourceCommits: approvedTc2481WebRouting.sourceCommits,
  canonicalCI: {
    ...approvedTc2481WebRouting.canonicalCI,
    before: { "replica.mjs": 52757, "replica.cjs": 67953, "activation.mjs": 23405, "activation.cjs": 24977 },
    after: { "replica.mjs": 53131, "replica.cjs": 68370, "activation.mjs": 19143, "activation.cjs": 20114 },
    delta: { "replica.mjs": 374, "replica.cjs": 417, "activation.mjs": -4262, "activation.cjs": -4863 },
  },
  firstImport: approvedTc2481WebRouting.firstImport,
  baselineAlignment: { format: "replica.cjs", before: 67957, controlledBase: 67953, alignment: -4 },
  reason: approvedTc2481WebRouting.reason,
};
export const tc2481WebOptionalAllowance: LoadedSizes = {
  ...tc2096LazyOptionalAllowance,
  ...approvedTc2481WebRouting.firstImport.ceiling,
};

export const tc2481OfflineOptionalAllowance: LoadedSizes = {
  ...tc2481WebOptionalAllowance,
  ...approvedTc2481OfflineReplicaTransport.firstImport.ceiling,
};
const tc2481OfflineOptionalDelta: LoadedSizes = {
  "replica.mjs": -2, "replica.cjs": 31, "activation.mjs": 0, "activation.cjs": 1,
};
function hasTc2481OfflineOptionalEntry(value: OptionalLedger): boolean {
  const entries = value.entries.filter((entry) => entry.pr === "#873");
  return entries.length === 1 && entries[0].ticket === "TC-2481" &&
    optionalFormats.every((format) => entries[0][format] === tc2481OfflineOptionalDelta[format]);
}
export const approvedMeasurementCorrection = {
  commit: "ce52494d0cb1ea236578bc6b709e9e6e016f8c78",
  ciRun: "38958197518",
  ciJob: "117166290134",
  reproduce: "At detached ce52494d, PATH=<Bun-1.3.14-bin>:$PATH bun install --frozen-lockfile && PATH=<Bun-1.3.14-bin>:$PATH bunx turbo build --filter=@tinycloud/web-sdk... --force && PATH=<Bun-1.3.14-bin>:$PATH bun packages/web-sdk/scripts/measure-replica-optional.ts; repeat the measurement with Bun 1.4.3 on the same built dist.",
  previousToolchain: "Bun 1.4.3",
  canonicalToolchain: "Bun 1.3.14",
  previousFirstImport: { "replica.mjs": 45538, "replica.cjs": 65096 },
  canonicalFirstImport: { "replica.mjs": 51201, "replica.cjs": 66132 },
  reason: "CI-pinned Bun.build emits a different minified graph from Bun 1.4.3 for the same 25 modules. This corrects the ce52494d first-import measurement with zero headroom; no new adapter bytes or activation/root allowance.",
};
export const approvedRelocations = [
  { commit: relocationCommit, bucket: "web-core", "index.mjs": -143, "index.cjs": -130 },
  { commit: relocationCommit, bucket: "web-optional:first-import", "replica.mjs": 150, "replica.cjs": 170 },
];


export const approvedTc2931Optional: OptionalTc2931Ratchet = {
  "label": "first-party bootstrap scope optional admission (TC-2931)",
  "ruling": "size-ruling: TC-2931: Naomi approves exact canonical first-import deltas up to +150 B each over the new base, and measured activation deltas. Details: TC-2931",
  "base": "41daf1c4717e15d6f95564f7246030877221f24a",
  "sourceCommits": [
    "6c748d4959f46acb3ed8031fca182326fcd0e0a2"
  ],
  "canonicalCI": {
    "run": "https://github.com/TinyCloudLabs/js-sdk/actions/runs/43438140206",
    "jobs": [
      "https://github.com/TinyCloudLabs/js-sdk/actions/runs/43438140206/job/131928463539"
    ],
    "before": {
      "replica.mjs": 53125,
      "replica.cjs": 68395,
      "activation.mjs": 19145,
      "activation.cjs": 20116
    },
    "after": {
      "replica.mjs": 53241,
      "replica.cjs": 68504,
      "activation.mjs": 19146,
      "activation.cjs": 20117
    },
    "delta": {
      "replica.mjs": 116,
      "replica.cjs": 109,
      "activation.mjs": 1,
      "activation.cjs": 1
    }
  },
  "firstImport": {
    "delta": {
      "replica.mjs": 116,
      "replica.cjs": 109
    },
    "ceiling": {
      "replica.mjs": 53241,
      "replica.cjs": 68504
    }
  },
  "activation": {
    "delta": {
      "activation.mjs": 1,
      "activation.cjs": 1
    },
    "ceiling": {
      "activation.mjs": 23412,
      "activation.cjs": 24981
    }
  },
  "reason": "Canonical combined-head artifact bytes at the cited run. The prior TC-2936 canonical run43428324560/job131895190481 measured the recorded before values; the final checker also rebuilds the PR merge base and verifies every optional delta. Activation keeps its prior allowance. Earlier rows, mandatory direct checks and the fixed TC-2481 four-byte CJS baseline retirement remain intact. Details: TC-2931"
};
export const tc2931OptionalAllowance: LoadedSizes = { ...approvedTc2931Optional.firstImport.ceiling, ...approvedTc2931Optional.activation.ceiling };

export const approvedTc3947Optional: OptionalTc2931Ratchet = {
  "label": "a revoked grant in the node's JSON refusal is read as a revocation, optional admission (TC-3947)",
  "ruling": "size-ruling: TC-3947 (2026-11-23): exact canonical first-import delta +146 B on replica.cjs and the measured activation delta. Details: TC-3947",
  "base": "3ad8bb80e3b3b1f2342f4663cfe72f0ecd881093",
  "sourceCommits": [
    "d79271d35eefa9471209446e506284b3ecbb704e"
  ],
  "canonicalCI": {
    "run": "https://github.com/TinyCloudLabs/js-sdk/actions/runs/45102787771",
    "jobs": [
      "https://github.com/TinyCloudLabs/js-sdk/actions/runs/45102787771/job/137457227215",
      "https://github.com/TinyCloudLabs/js-sdk/actions/runs/45102787771/job/137457227567"
    ],
    "before": {
      "replica.mjs": 53235,
      "replica.cjs": 68504,
      "activation.mjs": 19144,
      "activation.cjs": 20116
    },
    "after": {
      "replica.mjs": 53235,
      "replica.cjs": 68650,
      "activation.mjs": 19145,
      "activation.cjs": 20116
    },
    "delta": {
      "replica.mjs": 0,
      "replica.cjs": 146,
      "activation.mjs": 1,
      "activation.cjs": 0
    }
  },
  "firstImport": {
    "delta": {
      "replica.mjs": 0,
      "replica.cjs": 146
    },
    "ceiling": {
      "replica.mjs": 53241,
      "replica.cjs": 68650
    }
  },
  "activation": {
    "delta": {
      "activation.mjs": 1,
      "activation.cjs": 0
    },
    "ceiling": {
      "activation.mjs": 23412,
      "activation.cjs": 24981
    }
  },
  "reason": "The replica transport reads the node's JSON revocation refusal, which adds 146 B to the replica.cjs first import. Canonical combined-head artifact bytes at the cited run: the merge-base build measured the recorded before values and the checker verifies every optional delta. replica.mjs and the activation chunks keep their prior allowance. Earlier rows, mandatory direct checks and the fixed TC-2481 four-byte CJS baseline retirement remain intact. Details: TC-3947"
};
export const tc3947OptionalAllowance: LoadedSizes = { ...approvedTc3947Optional.firstImport.ceiling, ...approvedTc3947Optional.activation.ceiling };

/** The exact TC-4650 first-import admission, paired with the root ledger's tc4650BootstrapSpacesKvWorker row. */
export const approvedTc4650Optional: OptionalTc2931Ratchet = {
  "label": "first-party credentials, files-for-you and messages bootstrap spaces, optional admission (TC-4650)",
  "ruling": "size-ruling: Sam 12-10 20:35Z: admit only the exact replica.mjs 53424 (+183), replica.cjs 68809 (+159) and kv-storage worker 781386 (+49) gzip bytes reproduced by SQLite and PostgreSQL (run 48528537683, jobs 149089577716 and 149089576923), with zero headroom; Sam 12-14 17:06Z raised replica.mjs ceiling by +1 B to 53425 (+184, reproduced in run 48849080495). Root, activation, gated and replica worker ceilings are unchanged. Details: TC-4650",
  "base": "24352c8f507e383112c34a4c31d11b1ddbd9fbec",
  "sourceCommits": [
    "03d401f02a9707cebc49815e2923299de0c46eb5"
  ],
  "canonicalCI": {
    "run": "https://github.com/TinyCloudLabs/js-sdk/actions/runs/48528537683",
    "jobs": [
      "https://github.com/TinyCloudLabs/js-sdk/actions/runs/48528537683/job/149089577716",
      "https://github.com/TinyCloudLabs/js-sdk/actions/runs/48528537683/job/149089576923"
    ],
    "before": {
      "replica.mjs": 53236,
      "replica.cjs": 68650,
      "activation.mjs": 19142,
      "activation.cjs": 20113
    },
    "after": {
      "replica.mjs": 53425,
      "replica.cjs": 68809,
      "activation.mjs": 19145,
      "activation.cjs": 20117
    },
    "delta": {
      "replica.mjs": 189,
      "replica.cjs": 159,
      "activation.mjs": 3,
      "activation.cjs": 4
    }
  },
  "firstImport": {
    "delta": {
      "replica.mjs": 189,
      "replica.cjs": 159
    },
    "ceiling": {
      "replica.mjs": 53425,
      "replica.cjs": 68809
    }
  },
  "activation": {
    "delta": {
      "activation.mjs": 3,
      "activation.cjs": 4
    },
    "ceiling": {
      "activation.mjs": 23412,
      "activation.cjs": 24981
    }
  },
  "reason": "@tinycloud/bootstrap's BOOTSTRAP_SPACE_NAMES adds the credentials, files-for-you and messages first-party spaces with their space manifests, and the replica first import carries that list. The before values are master 24352c8f in run 48496117592 (jobs 148978725862 and 148978726102); the after values reflect the cited run and Sam's 12-14 +1 B replica.mjs approval (run 48849080495). The first-import ceilings become the measured bytes, 184 and 159 above the TC-3947 ceilings of 53241 and 68650; the activation chunks stay under their 23412 and 24981 ceilings and keep them. This is a non-replica PR, so entries[] is unchanged. Details: TC-4650"
};
export const tc4650OptionalAllowance: LoadedSizes = { ...approvedTc4650Optional.firstImport.ceiling, ...approvedTc4650Optional.activation.ceiling };

/** The exact TC-503 first-import admission for #1332's measured optional entry; no root or worker row is paired. */
export const approvedTc503Optional: OptionalTc2931Ratchet = {
  "label": "multi-host KV sync and replica write failover, optional admission (TC-503)",
  "ruling": "size-ruling: Sam 2026-12-17 (OpenBot channel \"Secrets Replication to Multiple Nodes\"), asked \"Approve a TC-503 size ruling for these exact numbers?\" (replica.mjs +324 B, replica.cjs +600 B gzip over the recorded limit), answered \"Approve ruling\": admit only the exact first-import allowance replica.mjs 53749 (+324) and replica.cjs 69409 (+600) gzip bytes over the TC-4650 caps of 53425 and 68809, the cumulative optional ledger totals with the #1332 row as measured by SQLite and PostgreSQL (run 50119601819, jobs 154537921266 and 154537921556), with zero headroom. Root, activation, gated and worker ceilings are unchanged. Details: TC-503",
  "base": "6a531d07a6f729f8901593af0595a53e4a31e597",
  "sourceCommits": [
    "26314131a2a0973024ffb0abe16ab647a1642344"
  ],
  "canonicalCI": {
    "run": "https://github.com/TinyCloudLabs/js-sdk/actions/runs/50119601819",
    "jobs": [
      "https://github.com/TinyCloudLabs/js-sdk/actions/runs/50119601819/job/154537921266",
      "https://github.com/TinyCloudLabs/js-sdk/actions/runs/50119601819/job/154537921556"
    ],
    "before": {
      "replica.mjs": 50492,
      "replica.cjs": 65867,
      "activation.mjs": 19145,
      "activation.cjs": 20117
    },
    "after": {
      "replica.mjs": 51001,
      "replica.cjs": 66626,
      "activation.mjs": 19144,
      "activation.cjs": 20115
    },
    "delta": {
      "replica.mjs": 509,
      "replica.cjs": 759,
      "activation.mjs": -1,
      "activation.cjs": -2
    }
  },
  "firstImport": {
    "delta": {
      "replica.mjs": 509,
      "replica.cjs": 759
    },
    "ceiling": {
      "replica.mjs": 53749,
      "replica.cjs": 69409
    }
  },
  "activation": {
    "delta": {
      "activation.mjs": -1,
      "activation.cjs": -2
    },
    "ceiling": {
      "activation.mjs": 23412,
      "activation.cjs": 24981
    }
  },
  "reason": "#1332 adds multi-host KV sync and replica write failover; its replica first import grows by the measured 509 B (replica.mjs) and 759 B (replica.cjs) gzip against merge base 6a531d07 (#1332's entries[] row). The cumulative optional ledger then totals RAW 53749 (replica.mjs) and EFFECTIVE 69409 (replica.cjs, after the fixed TC-2481 four-byte CJS retirement), 324 B and 600 B above the TC-4650 caps of 53425 and 68809, because earlier rows never subtracted later shrinkage; the direct first-import bytes are 51001 and 66626, well under those caps. The first-import ceilings become those exact totals; the activation chunks shrink by 1 B and 2 B and keep their 23412 and 24981 ceilings. Details: TC-503"
};
export const tc503OptionalAllowance: LoadedSizes = { ...approvedTc503Optional.firstImport.ceiling, ...approvedTc503Optional.activation.ceiling };

/** The exact TC-503 first-import admission for #1386's measured optional entry; no root or worker row is paired. */
export const approvedTc503Pr1386Optional: OptionalTc2931Ratchet = {
  "label": "multi-host sync skips unstamped changes that lose to stamped entries, optional admission (TC-503, #1386)",
  "ruling": "size-ruling: Sam 2026-12-19 (OpenBot channel \"Secrets Replication to Multiple Nodes\"), asked \"PR #1386 size: approve the extra ~80 bytes and I'll merge it\" (replica.mjs +79 B, replica.cjs +82 B gzip over the recorded limit), answered \"approve extra bytes and all of the above\": admit only the exact first-import allowance replica.mjs 53828 (+79) and replica.cjs 69491 (+82) gzip bytes over the TC-503 caps of 53749 and 69409, the cumulative optional ledger totals with the #1386 row as measured by SQLite and PostgreSQL (run 50233795392, jobs 154929824848 and 154929825156), with zero headroom. Root, activation, gated and worker ceilings are unchanged. Details: TC-503",
  "base": "6c1eac2dbe370f918a0f420d0341bff441897b54",
  "sourceCommits": [
    "0f1012c33c78c8cc9f676aefbd4cffffc2016c1b"
  ],
  "canonicalCI": {
    "run": "https://github.com/TinyCloudLabs/js-sdk/actions/runs/50233795392",
    "jobs": [
      "https://github.com/TinyCloudLabs/js-sdk/actions/runs/50233795392/job/154929824848",
      "https://github.com/TinyCloudLabs/js-sdk/actions/runs/50233795392/job/154929825156"
    ],
    "before": {
      "replica.mjs": 51000,
      "replica.cjs": 66625,
      "activation.mjs": 19143,
      "activation.cjs": 20113
    },
    "after": {
      "replica.mjs": 51079,
      "replica.cjs": 66707,
      "activation.mjs": 19145,
      "activation.cjs": 20116
    },
    "delta": {
      "replica.mjs": 79,
      "replica.cjs": 82,
      "activation.mjs": 2,
      "activation.cjs": 3
    }
  },
  "firstImport": {
    "delta": {
      "replica.mjs": 79,
      "replica.cjs": 82
    },
    "ceiling": {
      "replica.mjs": 53828,
      "replica.cjs": 69491
    }
  },
  "activation": {
    "delta": {
      "activation.mjs": 2,
      "activation.cjs": 3
    },
    "ceiling": {
      "activation.mjs": 23412,
      "activation.cjs": 24981
    }
  },
  "reason": "#1386 makes multi-host sync skip unstamped changes that lose to stamped entries instead of stopping; its replica first import grows by the measured 79 B (replica.mjs) and 82 B (replica.cjs) gzip against merge base 6c1eac2d (#1386's entries[] row). The cumulative optional ledger then totals RAW 53828 (replica.mjs) and EFFECTIVE 69491 (replica.cjs, after the fixed TC-2481 four-byte CJS retirement), 79 B and 82 B above the TC-503 caps of 53749 and 69409; the direct first-import bytes are 51079 and 66707, well under those caps. The first-import ceilings become those exact totals; the activation chunks grow by 2 B and 3 B and keep their 23412 and 24981 ceilings. Details: TC-503"
};
export const tc503Pr1386OptionalAllowance: LoadedSizes = { ...approvedTc503Pr1386Optional.firstImport.ceiling, ...approvedTc503Pr1386Optional.activation.ceiling };

/** Validate the actual ledger before comparing its immutable prefix or built artifacts. */
export function validateOptionalLedger(
  value: OptionalLedger, fixRequired = false, ciToolchainCorrection = false, hardening = false, tc1413 = false, tc1432 = false, tc1475 = false, masterDrift = false, tc1789 = false, tc2043 = false, tc1888 = false, tc2096 = false, tc2096Lazy = false, tc2481Web = false, tc2481OfflineReplicaTransport?: Ledger["tc2481OfflineReplicaTransport"], tc2931BootstrapScope?: Ledger["tc2931BootstrapScope"], tc3947ReplicaRevokeRoot?: Ledger["tc3947ReplicaRevokeRoot"], tc4650BootstrapSpacesKvWorker?: Ledger["tc4650BootstrapSpacesKvWorker"],
): void {
  const path = "packages/web-sdk/scripts/replica-optional-size-ledger.json";
  if (!value || !value.allowance || !Array.isArray(value.entries) ||
      Object.keys(value).some((key) => key !== "allowance" && key !== "entries" && key !== "relocations" && key !== "measurementCorrection" && key !== "gatedOnlyRatchet" && key !== "fixRequired" && key !== "tc2481WebRouting" && key !== "tc2931" && key !== "tc3947" && key !== "tc4650" && key !== "tc503" && key !== "tc503Pr1386") ||
      Object.keys(value.allowance).some((key) => !optionalFormats.includes(key as typeof optionalFormats[number])) ||
      optionalFormats.some((format) => !Number.isSafeInteger(value.allowance[format]) || value.allowance[format] < 0)) {
    throw new Error(`Invalid ${path} shape or allowance`);
  }
  for (const entry of value.entries) {
    if (!entry || Object.keys(entry).some((key) =>
      key !== "pr" && key !== "ticket" && key !== "note" && !optionalFormats.includes(key as typeof optionalFormats[number])) ||
        typeof entry.pr !== "string" || typeof entry.ticket !== "string" || typeof entry.note !== "string" ||
        optionalFormats.some((format) => !Number.isSafeInteger(entry[format]))) {
      throw new Error(`Invalid ${path} entries[] item`);
    }
  }
  const relocated = value.relocations !== undefined;
  const corrected = value.measurementCorrection !== undefined;
  const hasCompactFix = value.fixRequired !== undefined;
  const hasWebRouting = value.tc2481WebRouting !== undefined;
  const finalTransport = tc2481OfflineReplicaTransport !== undefined;
  const hasTc2931 = value.tc2931 !== undefined;
  const hasTc3947 = value.tc3947 !== undefined;
  const hasTc4650 = value.tc4650 !== undefined;
  const hasTc503 = value.tc503 !== undefined;
  const hasTc503Pr1386 = value.tc503Pr1386 !== undefined;
  const ceiling = hasTc503Pr1386 ? tc503Pr1386OptionalAllowance : hasTc503 ? tc503OptionalAllowance : hasTc4650 ? tc4650OptionalAllowance : hasTc3947 ? tc3947OptionalAllowance : hasTc2931 ? tc2931OptionalAllowance : finalTransport ? tc2481OfflineOptionalAllowance : tc2481Web ? tc2481WebOptionalAllowance : tc2096Lazy ? tc2096LazyOptionalAllowance : tc2096 ? tc2096OptionalAllowance : tc1888 ? tc1888OptionalAllowance : tc2043 ? tc2043OptionalAllowance : tc1789 ? tc1789OptionalAllowance : masterDrift ? masterDriftOptionalAllowance : tc1475 ? tc1475OptionalAllowance : tc1432 ? tc1432OptionalAllowance : tc1413 ? tc1413OptionalAllowance : hardening ? hardeningOptionalAllowance : hasCompactFix ? compactFixOptionalAllowance
    : ciToolchainCorrection ? ciOptionalAllowance : fixRequired ? fixRequiredOptionalAllowance
      : corrected ? correctedOptionalAllowance : relocated ? relocatedOptionalAllowance : priorOptionalAllowance;
  if (hasTc2931 !== (tc2931BootstrapScope !== undefined) ||
      (hasTc2931 && (!finalTransport || !tc2931BootstrapScope || JSON.stringify(value.tc2931) !== JSON.stringify(approvedTc2931Optional) || !hasTc2931OptionalEntry(value))) ||
      hasTc3947 !== (tc3947ReplicaRevokeRoot !== undefined) ||
      (hasTc3947 && (!hasTc2931 || JSON.stringify(value.tc3947) !== JSON.stringify(approvedTc3947Optional) || !hasTc3947OptionalEntry(value))) ||
      hasTc4650 !== (tc4650BootstrapSpacesKvWorker !== undefined) ||
      (hasTc4650 && (!hasTc3947 || JSON.stringify(value.tc4650) !== JSON.stringify(approvedTc4650Optional))) ||
      (hasTc503 && (!hasTc4650 || JSON.stringify(value.tc503) !== JSON.stringify(approvedTc503Optional) || !hasTc503OptionalEntry(value))) ||
      (hasTc503Pr1386 && (!hasTc503 || JSON.stringify(value.tc503Pr1386) !== JSON.stringify(approvedTc503Pr1386Optional) || !hasTc503Pr1386OptionalEntry(value))) ||
      optionalFormats.some((format) => value.allowance[format] !== ceiling[format]) ||
      (relocated && JSON.stringify(value.relocations) !== JSON.stringify(approvedRelocations)) ||
      (corrected && (!relocated || JSON.stringify(value.measurementCorrection) !== JSON.stringify(approvedMeasurementCorrection))) ||
      (fixRequired && !corrected) || (ciToolchainCorrection && !fixRequired) || (hardening && !hasCompactFix) || (tc1413 && !hardening) || (tc1432 && !tc1413) || (tc1475 && !tc1432) || (masterDrift && !tc1475) || (tc1789 && !masterDrift) || (tc2043 && !tc1789) || (tc1888 && !tc2043) ||
      (tc2096 && !tc1888) ||
      (tc2096Lazy && !tc2096) ||
      (hasWebRouting !== tc2481Web) ||
      (tc2481Web && (!tc2096Lazy || JSON.stringify(value.tc2481WebRouting) !== JSON.stringify(approvedTc2481WebOptional))) ||
      (finalTransport && (!tc2481Web ||
        JSON.stringify(tc2481OfflineReplicaTransport) !== JSON.stringify(approvedTc2481OfflineReplicaTransport) ||
        !hasTc2481OfflineOptionalEntry(value))) ||
      (hasCompactFix && (!ciToolchainCorrection ||
        JSON.stringify(value.fixRequired) !== JSON.stringify([approvedCompactFixRequired])))) {
    throw new Error(`${path}: only the exact paired relocation, canonical toolchain correction and reviewed fix-required first-import caps are approved`);
  }
  validateGatedOnlyRatchet(value.gatedOnlyRatchet);
}

/**
 * Keep literal charges visible. Only the exact reviewed CJS baseline retirement
 * changes cumulative accounting; the direct artifact comparison remains mandatory.
 * The checker's merge-base prefix validation remains mandatory too.
 */
export function evaluateOptionalBudget(value: OptionalLedger, root: Ledger, direct: LoadedSizes): Array<{
  format: typeof optionalFormats[number]; raw: number; effective: number; direct: number; ceiling: number; exceeded: boolean;
}> {
  if (root.tc2931BootstrapScope !== undefined &&
      (JSON.stringify(value.tc2931) !== JSON.stringify(approvedTc2931Optional) || !hasTc2931OptionalEntry(value))) {
    throw new Error("TC-2931 optional accounting requires its exact named record and measured entry.");
  }
  if (root.tc3947ReplicaRevokeRoot !== undefined &&
      (JSON.stringify(value.tc3947) !== JSON.stringify(approvedTc3947Optional) || !hasTc3947OptionalEntry(value))) {
    throw new Error("TC-3947 optional accounting requires its exact named record and measured entry.");
  }
  if (root.tc4650BootstrapSpacesKvWorker !== undefined && JSON.stringify(value.tc4650) !== JSON.stringify(approvedTc4650Optional)) {
    throw new Error("TC-4650 optional accounting requires its exact named record.");
  }
  if (value.tc503 !== undefined &&
      (root.tc4650BootstrapSpacesKvWorker === undefined || JSON.stringify(value.tc503) !== JSON.stringify(approvedTc503Optional) || !hasTc503OptionalEntry(value))) {
    throw new Error("TC-503 optional accounting requires its exact named record, the TC-4650 admission and its measured #1332 entry.");
  }
  if (value.tc503Pr1386 !== undefined &&
      (value.tc503 === undefined || JSON.stringify(value.tc503Pr1386) !== JSON.stringify(approvedTc503Pr1386Optional) || !hasTc503Pr1386OptionalEntry(value))) {
    throw new Error("TC-503 #1386 optional accounting requires its exact named record, the TC-503 admission and its measured #1386 entry.");
  }
  const raw: LoadedSizes = { "replica.mjs": 0, "replica.cjs": 0, "activation.mjs": 0, "activation.cjs": 0 };
  for (const entry of value.entries) {
    for (const format of optionalFormats) raw[format] += entry[format];
  }
  const effective = { ...raw };
  let allowance = tc2481WebOptionalAllowance;
  if (root.tc2481OfflineReplicaTransport !== undefined) {
    validateLedger(root);
    if (!hasTc2481OfflineOptionalEntry(value) ||
        optionalFormats.some((format) => value.allowance[format] !== (value.tc503Pr1386 !== undefined ? tc503Pr1386OptionalAllowance : value.tc503 !== undefined ? tc503OptionalAllowance : root.tc4650BootstrapSpacesKvWorker ? tc4650OptionalAllowance : root.tc3947ReplicaRevokeRoot ? tc3947OptionalAllowance : root.tc2931BootstrapScope ? tc2931OptionalAllowance : tc2481OfflineOptionalAllowance)[format])) {
      throw new Error("The final TC-2481 optional cap requires its matching true accounting and exact root admission.");
    }
    allowance = value.tc503Pr1386 !== undefined ? tc503Pr1386OptionalAllowance : value.tc503 !== undefined ? tc503OptionalAllowance : root.tc4650BootstrapSpacesKvWorker ? tc4650OptionalAllowance : root.tc3947ReplicaRevokeRoot ? tc3947OptionalAllowance : root.tc2931BootstrapScope ? tc2931OptionalAllowance : tc2481OfflineOptionalAllowance;
  }
  if (value.tc2481WebRouting !== undefined || root.tc2481WebRouting !== undefined) {
    const entries = value.entries.filter((entry) => entry.pr === "#872");
    const rootEntries = root.entries.filter((entry) => entry.pr === "#872");
    const entryIndex = value.entries.findIndex((entry) => entry.pr === "#872");
    const priorCjs = value.entries.slice(0, entryIndex).reduce((sum, entry) => sum + entry["replica.cjs"], 0);
    if (JSON.stringify(value.tc2481WebRouting) !== JSON.stringify(approvedTc2481WebOptional) ||
        JSON.stringify(root.tc2481WebRouting) !== JSON.stringify(approvedTc2481WebRouting) ||
        JSON.stringify(root.tc2481RegistryFreshness) !== JSON.stringify(approvedTc2481RegistryFreshness) ||
        optionalFormats.some((format) => value.allowance[format] !== allowance[format]) ||
        rootEntries.length !== 1 || !isTc2481ZeroRootEntry(rootEntries[0]) ||
        entries.length !== 1 || entries[0].ticket !== "TC-2481" || !hasTc2481WebEvidence(entries[0].note) ||
        optionalFormats.some((format) => entries[0][format] !== approvedTc2481WebOptional.canonicalCI.delta[format]) ||
        priorCjs !== approvedTc2481WebOptional.baselineAlignment.before) {
      throw new Error("TC-2481 cumulative alignment requires the entire approved source/CI record, matching root admission and exact accounting entries.");
    }
    // Fixed CJS-only retirement of pre-existing baseline headroom, once.
    effective["replica.cjs"] -= 4;
  }
  return optionalFormats.map((format) => ({
    format, raw: raw[format], effective: effective[format], direct: direct[format], ceiling: value.allowance[format],
    exceeded: effective[format] > value.allowance[format] || direct[format] > value.allowance[format],
  }));
}

/** The final optional admission cannot be changed or removed once it is in the base. */
export function validateTc2481WebOptionalTransition(base?: OptionalWebRoutingRatchet, current?: OptionalWebRoutingRatchet): void {
  if (current !== undefined && JSON.stringify(current) !== JSON.stringify(approvedTc2481WebOptional) ||
      base !== undefined && JSON.stringify(current) !== JSON.stringify(base)) {
    throw new Error("The final TC-2481 optional ratchet may be introduced once and cannot change later.");
  }
}

/**
 * The source commit each source-backed optional row present in `ledger` pins, in check order. A
 * PR that introduces the row must contain the literal commit; once merged, the row resolves through
 * its squash commit instead (see landingCommit in replica-size-policy.ts).
 */
export function optionalSourcePins(ledger: OptionalLedger): Array<{ row: "relocations" | "measurementCorrection" | "fixRequired" | "tc2481WebRouting" | "tc2931" | "tc3947" | "tc4650" | "tc503" | "tc503Pr1386"; pin: string }> {
  const pins: Array<{ row: "relocations" | "measurementCorrection" | "fixRequired" | "tc2481WebRouting" | "tc2931" | "tc3947" | "tc4650" | "tc503" | "tc503Pr1386"; pin: string }> = [];
  if (ledger.relocations !== undefined) pins.push({ row: "relocations", pin: relocationCommit });
  if (ledger.measurementCorrection !== undefined) pins.push({ row: "measurementCorrection", pin: approvedMeasurementCorrection.commit });
  if (ledger.fixRequired !== undefined) pins.push({ row: "fixRequired", pin: approvedCompactFixRequired.integratedCommit });
  if (ledger.tc2481WebRouting !== undefined) pins.push({ row: "tc2481WebRouting", pin: ledger.tc2481WebRouting.sourceCommits.at(-1)! });
  if (ledger.tc2931 !== undefined) pins.push({ row: "tc2931", pin: ledger.tc2931.sourceCommits.at(-1)! });
  if (ledger.tc3947 !== undefined) pins.push({ row: "tc3947", pin: ledger.tc3947.sourceCommits.at(-1)! });
  if (ledger.tc4650 !== undefined) pins.push({ row: "tc4650", pin: ledger.tc4650.sourceCommits.at(-1)! });
  if (ledger.tc503 !== undefined) pins.push({ row: "tc503", pin: ledger.tc503.sourceCommits.at(-1)! });
  if (ledger.tc503Pr1386 !== undefined) pins.push({ row: "tc503Pr1386", pin: ledger.tc503Pr1386.sourceCommits.at(-1)! });
  return pins;
}

/**
 * The pins of rows already merged into a base (root, gated-only and optional) for which `ref`
 * fails pinLandedOn. check-phase1-replica-dist.ts refuses a PR whose base yields any.
 */
export function mergedPinsNotLandedOn(
  root: string, base: Ledger, baseOptional: OptionalLedger, ref: string,
): Array<{ row: string; pin: string }> {
  return [...ancestryPins(base, baseOptional.gatedOnlyRatchet !== undefined), ...optionalSourcePins(baseOptional)]
    .filter(({ pin }) => !pinLandedOn(root, pin, ref));
}

/**
 * A pull request that introduces a source-backed row must contain that row's source commit. Squash
 * merges leave branch commits out of master, so rows already in the merge base are not re-checked;
 * validateOptionalLedger keeps them pinned to the exact approved values.
 */
export function validateIntroducedOptionalSources(base: OptionalLedger, current: OptionalLedger): void {
  const path = "packages/web-sdk/scripts/replica-optional-size-ledger.json";
  const errors = {
    relocations: "approved relocation commit is not an ancestor of HEAD",
    measurementCorrection: "ce52494d measurement correction requires its approved source ancestor",
    fixRequired: "compact fix requires the integrated source commit",
    tc2481WebRouting: "TC-2481 Web routing requires its final measured source commit",
    tc2931: "TC-2931 optional admission requires its measured source commit",
    tc3947: "TC-3947 optional admission requires its measured source commit",
    tc4650: "TC-4650 optional admission requires its measured source commit",
    tc503: "TC-503 optional admission requires its measured source commit",
    tc503Pr1386: "TC-503 #1386 optional admission requires its measured source commit",
  };
  const merged = new Set(optionalSourcePins(base).map(({ row }) => row));
  for (const { row, pin } of optionalSourcePins(current)) {
    if (merged.has(row)) continue;
    try {
      execFileSync("git", ["merge-base", "--is-ancestor", pin, "HEAD"], {
        cwd: resolve(import.meta.dir, "../../.."), stdio: "ignore",
      });
    } catch {
      throw new Error(`${path}: ${errors[row]}`);
    }
  }
}

/**
 * TC-4174: the merge-base build is not deterministic (±2 B observed on identical sources); Naomi 00:09Z ruling,
 * confirmed 00:33Z. The PR's own bytes stay exact against the ledger ceilings (DIRECT/EFFECTIVE checks are unchanged).
 */
export const OPTIONAL_MERGE_BASE_TOLERANCE = 2;

/** Only rows already in the PR merge base are immutable; the PR's own last row is measured. */
export function validateOptionalEntryTransition(
  base: readonly OptionalEntry[],
  current: readonly OptionalEntry[],
  observed: LoadedSizes,
  expectedPr: string,
): void {
  const prefixMatches = current.length === base.length + 1 && base.every((entry, index) => {
    const candidate = current[index];
    return candidate.pr === entry.pr && candidate.ticket === entry.ticket &&
      candidate.note === entry.note && optionalFormats.every((format) => candidate[format] === entry[format]);
  });
  if (!/^#\d+$/.test(expectedPr) || base.some((entry) => entry.pr === expectedPr) ||
      !prefixMatches || current[base.length].pr !== expectedPr ||
      optionalFormats.some((format) => Math.abs(current[base.length][format] - observed[format]) > OPTIONAL_MERGE_BASE_TOLERANCE)) {
    throw new Error("Merged optional rows must remain unchanged and must not repeat this PR; its one new row must have the requested PR number and exact observed gzip deltas (±2 B per file for the merge-base build, TC-4174).");
  }
}

export function hasTc2931OptionalEntry(value: OptionalLedger): boolean {
  const entries = value.entries.filter((entry) => entry.pr === "#945");
  return entries.length === 1 && entries[0].ticket === "TC-2931" &&
    optionalFormats.every((format) => entries[0][format] === approvedTc2931Optional.canonicalCI.delta[format]);
}

export function hasTc3947OptionalEntry(value: OptionalLedger): boolean {
  const entries = value.entries.filter((entry) => entry.pr === "#1138");
  return entries.length === 1 && entries[0].ticket === "TC-3947" &&
    optionalFormats.every((format) => entries[0][format] === approvedTc3947Optional.canonicalCI.delta[format]);
}

export function validateTc3947OptionalTransition(base?: OptionalTc2931Ratchet, current?: OptionalTc2931Ratchet): void {
  if (current !== undefined && JSON.stringify(current) !== JSON.stringify(approvedTc3947Optional) ||
      base !== undefined && JSON.stringify(current) !== JSON.stringify(base)) {
    throw new Error("The exact TC-3947 optional admission may be introduced once and cannot change later.");
  }
}

export function validateTc4650OptionalTransition(base?: OptionalTc2931Ratchet, current?: OptionalTc2931Ratchet): void {
  if (current !== undefined && JSON.stringify(current) !== JSON.stringify(approvedTc4650Optional) ||
      base !== undefined && JSON.stringify(current) !== JSON.stringify(base)) {
    throw new Error("The exact TC-4650 optional admission may be introduced once and cannot change later.");
  }
}

export function hasTc503OptionalEntry(value: OptionalLedger): boolean {
  const entries = value.entries.filter((entry) => entry.pr === "#1332");
  return entries.length === 1 && entries[0].ticket === "TC-503" &&
    optionalFormats.every((format) => entries[0][format] === approvedTc503Optional.canonicalCI.delta[format]);
}

export function validateTc503OptionalTransition(base?: OptionalTc2931Ratchet, current?: OptionalTc2931Ratchet): void {
  if (current !== undefined && JSON.stringify(current) !== JSON.stringify(approvedTc503Optional) ||
      base !== undefined && JSON.stringify(current) !== JSON.stringify(base)) {
    throw new Error("The exact TC-503 optional admission may be introduced once and cannot change later.");
  }
}

export function hasTc503Pr1386OptionalEntry(value: OptionalLedger): boolean {
  const entries = value.entries.filter((entry) => entry.pr === "#1386");
  return entries.length === 1 && entries[0].ticket === "TC-503" &&
    optionalFormats.every((format) => entries[0][format] === approvedTc503Pr1386Optional.canonicalCI.delta[format]);
}

export function validateTc503Pr1386OptionalTransition(base?: OptionalTc2931Ratchet, current?: OptionalTc2931Ratchet): void {
  if (current !== undefined && JSON.stringify(current) !== JSON.stringify(approvedTc503Pr1386Optional) ||
      base !== undefined && JSON.stringify(current) !== JSON.stringify(base)) {
    throw new Error("The exact TC-503 #1386 optional admission may be introduced once and cannot change later.");
  }
}

export function validateTc2931OptionalTransition(base?: OptionalTc2931Ratchet, current?: OptionalTc2931Ratchet): void {
  if (current !== undefined && JSON.stringify(current) !== JSON.stringify(approvedTc2931Optional) ||
      base !== undefined && JSON.stringify(current) !== JSON.stringify(base)) {
    throw new Error("The exact TC-2931 optional admission may be introduced once and cannot change later.");
  }
}
