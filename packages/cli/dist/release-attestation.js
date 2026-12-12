// src/lib/provenance.ts
import { createHash, createPublicKey, verify as verifySignature } from "crypto";

// src/lib/tarball.ts
import { gunzipSync } from "zlib";

// src/lib/versions.ts
import { spawnSync } from "child_process";
import { closeSync, fsyncSync, mkdirSync, openSync, readFileSync, readdirSync, realpathSync, renameSync, rmSync, statSync, unlinkSync, writeSync } from "fs";
import { homedir } from "os";
import { basename, dirname, join, resolve, sep } from "path";
import { fileURLToPath } from "url";
var LEASE_MAX_AGE_MS = 24 * 60 * 60 * 1e3;
var LEASE_RENEW_MS = 60 * 60 * 1e3;

// src/lib/provenance.ts
var REGISTRY = "https://registry.npmjs.org";
var RELEASE_IDENTITY = {
  certificateIssuer: "https://token.actions.githubusercontent.com",
  certificateIdentityURI: "https://github.com/TinyCloudLabs/js-sdk/.github/workflows/changesets.yml@refs/heads/master",
  /** Fulcio extensions 1.3.6.1.4.1.57264.1.12 / .14 / .15: source repository URI, ref and (rename-proof) id. */
  sourceRepositoryURI: "https://github.com/TinyCloudLabs/js-sdk",
  sourceRepositoryRef: "refs/heads/master",
  sourceRepositoryId: "913991042"
};
var SLSA_PROVENANCE = "https://slsa.dev/provenance/v1";
var FULCIO_SOURCE_OIDS = {
  "1.3.6.1.4.1.57264.1.12": RELEASE_IDENTITY.sourceRepositoryURI,
  "1.3.6.1.4.1.57264.1.14": RELEASE_IDENTITY.sourceRepositoryRef,
  "1.3.6.1.4.1.57264.1.15": RELEASE_IDENTITY.sourceRepositoryId
};
var VerificationError = class extends Error {
  constructor(code, packageId, detail) {
    super(`${packageId}: ${detail}`);
    this.code = code;
    this.packageId = packageId;
    this.name = "VerificationError";
  }
};
var ProvenanceUnavailableError = class extends Error {
  constructor(cause) {
    super(`sigstore trust root unavailable: ${cause instanceof Error ? cause.message : String(cause)}`);
    this.name = "ProvenanceUnavailableError";
  }
};
function derUtf8(value) {
  const bytes = Buffer.from(value);
  if (bytes[0] !== 12 || bytes.length < 2) return null;
  let length = bytes[1];
  let offset = 2;
  if (length & 128) {
    const count = length & 127;
    if (count === 0 || count > 2 || bytes.length < 2 + count) return null;
    length = 0;
    for (let index = 0; index < count; index += 1) length = length * 256 + bytes[2 + index];
    offset = 2 + count;
  }
  return bytes.length === offset + length ? bytes.subarray(offset).toString("utf8") : null;
}
function releaseIdentityMismatch(identity) {
  if (identity.subjectAlternativeName !== RELEASE_IDENTITY.certificateIdentityURI) {
    return `signed by ${JSON.stringify(identity.subjectAlternativeName)}, not the Release workflow`;
  }
  if (identity.extensions?.issuer !== RELEASE_IDENTITY.certificateIssuer) return `issuer ${JSON.stringify(identity.extensions?.issuer)}`;
  for (const [oid, expected] of Object.entries(FULCIO_SOURCE_OIDS)) {
    const values = (identity.oids ?? []).filter((entry) => entry.oid?.id.join(".") === oid).map((entry) => derUtf8(entry.value));
    if (values.length !== 1 || values[0] !== expected) return `certificate extension ${oid} is ${JSON.stringify(values)}, not ${JSON.stringify(expected)}`;
  }
  return null;
}
function packageUrlPath(name) {
  return name.startsWith("@") ? `@${encodeURIComponent(name.slice(1))}` : encodeURIComponent(name);
}
function purl(name, version) {
  return `pkg:npm/${name.startsWith("@") ? `%40${name.slice(1)}` : name}@${version}`;
}
function sha512Hex(integrity) {
  const sri = integrity.split(/\s+/).find((part) => part.startsWith("sha512-"));
  return sri ? Buffer.from(sri.slice("sha512-".length), "base64").toString("hex") : null;
}
async function verifyProvenance(registry, verifyBundle, manifest) {
  const id = `${manifest.name}@${manifest.version}`;
  const attestations = await registry.attestations(manifest.name, manifest.version);
  const provenance = attestations?.find((attestation) => attestation.predicateType === SLSA_PROVENANCE);
  if (!provenance) return false;
  const statement = dsseStatement(provenance.bundle);
  const subject = statement?.subject?.[0];
  if (!subject || subject.name !== purl(manifest.name, manifest.version) || subject.digest?.sha512 !== sha512Hex(manifest.dist.integrity)) {
    throw new VerificationError("PROVENANCE_INVALID", id, "provenance does not name this package's tarball");
  }
  let signer;
  try {
    signer = await verifyBundle(provenance.bundle);
  } catch (error) {
    if (error instanceof ProvenanceUnavailableError) throw new VerificationError("PROVENANCE_UNAVAILABLE", id, error.message);
    const code = error.code;
    throw new VerificationError("PROVENANCE_INVALID", id, `provenance does not verify: ${typeof code === "string" ? `${code}: ` : ""}${error.message}`);
  }
  const mismatch = releaseIdentityMismatch(signer);
  if (mismatch) throw new VerificationError("PROVENANCE_INVALID", id, `provenance ${mismatch}`);
  return true;
}
async function requireReleaseProvenance(registry, verifyBundle, name, version, integrity) {
  const manifest = await registry.manifest(name, version);
  if (manifest.dist.integrity !== integrity) {
    throw new VerificationError("PROVENANCE_INVALID", `${name}@${version}`, `npm serves ${manifest.dist.integrity}, not the pinned ${integrity}`);
  }
  if (!await verifyProvenance(registry, verifyBundle, manifest)) {
    throw new VerificationError("PROVENANCE_MISSING", `${name}@${version}`, "no provenance attestation");
  }
}
function dsseStatement(bundle) {
  if (!bundle || typeof bundle !== "object" || !("dsseEnvelope" in bundle)) return null;
  const envelope = bundle.dsseEnvelope;
  if (!envelope || typeof envelope !== "object" || !("payload" in envelope) || typeof envelope.payload !== "string") return null;
  try {
    const statement = JSON.parse(Buffer.from(envelope.payload, "base64").toString("utf8"));
    return statement && typeof statement === "object" ? statement : null;
  } catch {
    return null;
  }
}
async function getJson(url, timeoutMs) {
  const response = await fetch(url, { signal: AbortSignal.timeout(timeoutMs), headers: { accept: "application/json" } });
  return { status: response.status, body: response.status === 200 ? await response.json() : null };
}
function npmRegistry(timeoutMs = 3e4) {
  let keys;
  const packuments = /* @__PURE__ */ new Map();
  const expect = async (url) => {
    const { status, body } = await getJson(url, timeoutMs);
    if (status !== 200) throw new Error(`${url} returned ${status}`);
    return body;
  };
  return {
    async manifest(name, version) {
      return await expect(`${REGISTRY}/${packageUrlPath(name)}/${version}`);
    },
    async attestations(name, version) {
      const { status, body } = await getJson(`${REGISTRY}/-/npm/v1/attestations/${packageUrlPath(name)}@${version}`, timeoutMs);
      if (status === 404) return null;
      if (status !== 200 || !body || typeof body !== "object" || !("attestations" in body) || !Array.isArray(body.attestations)) {
        throw new Error(`attestations for ${name}@${version} returned ${status}`);
      }
      return body.attestations;
    },
    keys() {
      keys ??= expect(`${REGISTRY}/-/npm/v1/keys`).then((body) => {
        if (!body || typeof body !== "object" || !("keys" in body) || !Array.isArray(body.keys)) throw new Error("registry keys unreadable");
        return body.keys;
      });
      return keys;
    },
    async publishedAt(name, version) {
      let packument = packuments.get(name);
      if (!packument) packuments.set(name, packument = expect(`${REGISTRY}/${packageUrlPath(name)}`));
      const body = await packument;
      const time = body && typeof body === "object" && "time" in body && body.time && typeof body.time === "object" && version in body.time ? Date.parse(String(body.time[version])) : NaN;
      if (!Number.isFinite(time)) throw new Error(`no publish time for ${name}@${version}`);
      return time;
    },
    async tarball(name, version) {
      const url = `${REGISTRY}/${name}/-/${name.split("/").pop()}-${version}.tgz`;
      const response = await fetch(url, { signal: AbortSignal.timeout(Math.max(timeoutMs, 12e4)) });
      if (response.status !== 200) throw new Error(`${url} returned ${response.status}`);
      return new Uint8Array(await response.arrayBuffer());
    }
  };
}
function sigstoreVerifier(tufCachePath) {
  let verifier;
  return async (bundle) => {
    const pending = verifier ??= import("sigstore").then(({ createVerifier }) => createVerifier({ tufCachePath })).catch((error) => {
      verifier = void 0;
      throw new ProvenanceUnavailableError(error);
    });
    const { identity } = (await pending).verify(bundle);
    if (!identity) throw new Error("the bundle has no certificate identity");
    return identity;
  };
}

// src/release-attestation.ts
function releaseAttestationVerifier(tufCachePath) {
  const registry = npmRegistry();
  const verifyBundle = sigstoreVerifier(tufCachePath);
  return (name, version, integrity) => requireReleaseProvenance(registry, verifyBundle, name, version, integrity);
}
export {
  releaseAttestationVerifier
};
//# sourceMappingURL=release-attestation.js.map