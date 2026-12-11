import assert from "node:assert/strict";
import { createHash } from "node:crypto";
import { describe, test } from "node:test";
import {
  cliVersionFromLog,
  matchesIntegrity,
  tarballUrl,
  updateFormula,
  verifiedTarballSha256,
} from "./update-homebrew-cli-formula.mjs";

const SAMPLE_FORMULA = `class Tinycloud < Formula
  desc "TinyCloud CLI: manage data, delegations and your local node"
  homepage "https://github.com/TinyCloudLabs/js-sdk"
  url "https://registry.npmjs.org/@tinycloud/cli/-/cli-1.16.0.tgz"
  sha256 "59ee37fcd6323a6b7ad6fcc851a7cbd93a3f9fe2eb13aadf2a1ad64335435aae"
  revision 2
  license :cannot_represent

  depends_on "node"
  depends_on "tinycloudlabs/tap/tinycloud-node"
end
`;

describe("update-homebrew-cli-formula", () => {
  test("cliVersionFromLog picks only stable @tinycloud/cli releases", () => {
    assert.equal(
      cliVersionFromLog("packages published successfully:\n@tinycloud/sdk-core@3.24.0\n@tinycloud/cli@1.17.2\n"),
      "1.17.2",
    );
    assert.equal(
      cliVersionFromLog("packages published successfully:\n@tinycloud/cli@1.17.0-beta.1\n"),
      null,
    );
  });

  test("matchesIntegrity and verifiedTarballSha256 validate registry sha512 and return tarball sha256", async () => {
    const bytes = Buffer.from("tinycloud-cli-tarball-bytes");
    const sha512 = `sha512-${createHash("sha512").update(bytes).digest("base64")}`;
    const expectedSha256 = createHash("sha256").update(bytes).digest("hex");

    assert.equal(matchesIntegrity(bytes, sha512), true);
    assert.equal(matchesIntegrity(bytes, "sha512-wrong=="), false);

    const mockFetch = async (url) => {
      if (String(url) === "https://registry.npmjs.org/@tinycloud/cli/1.17.2") {
        return new Response(
          JSON.stringify({ dist: { tarball: tarballUrl("1.17.2"), integrity: sha512 } }),
          { status: 200 },
        );
      }
      if (String(url) === tarballUrl("1.17.2")) {
        return new Response(bytes, { status: 200 });
      }
      return new Response("not found", { status: 404 });
    };

    assert.equal(await verifiedTarballSha256("1.17.2", mockFetch), expectedSha256);

    const badFetch = async (url) => {
      if (String(url) === "https://registry.npmjs.org/@tinycloud/cli/1.17.2") {
        return new Response(
          JSON.stringify({ dist: { tarball: tarballUrl("1.17.2"), integrity: "sha512-deadbeef" } }),
          { status: 200 },
        );
      }
      return new Response(bytes, { status: 200 });
    };
    await assert.rejects(() => verifiedTarballSha256("1.17.2", badFetch), /integrity/);
  });

  test("updateFormula rewrites url and sha256 and drops revision", () => {
    const newSha = "a".repeat(64);
    const updated = updateFormula(SAMPLE_FORMULA, "1.17.2", newSha);
    assert.match(updated, /url "https:\/\/registry\.npmjs\.org\/@tinycloud\/cli\/-\/cli-1\.17\.2\.tgz"/);
    assert.match(updated, new RegExp(`sha256 "${newSha}"`));
    assert.doesNotMatch(updated, /revision 2/);
    assert.match(updated, /depends_on "tinycloudlabs\/tap\/tinycloud-node"/);
  });
});
