import { readFileSync } from "node:fs";
import { expect, it, vi } from "vitest";
import { TrustedSkillPackage } from "@repo/contracts/standard-capabilities";
import { isExactDataPackBuilderCandidate, prepareSyntheticDataPackBuilderTrial } from "../../src/application/skill/prepare-data-pack-builder-trial";
import type { CurrentProjectSourceBytes } from "../../src/application/work-content/project-source-reader";
import type { PinnedSkillContent } from "../../src/application/agent-run/ports";
import { computeContentHash, versionContentHash } from "../../src/domain/artifact/content-hash";
import { toOrgId } from "../../src/domain/org-id";

const actor = { orgId: toOrgId("synthetic-o"), userId: "member", projectId: "synthetic-p" };
const bytes = Buffer.from("synthetic ledger body");
const sha256 = computeContentHash(bytes);
const versionSha256 = versionContentHash([sha256]);
const exact = { artifactId: "ledger", versionId: "v2", sha256, versionSha256, sizeBytes: bytes.length, required: true };
const current = { bytes, metadata: { artifactId: exact.artifactId, versionId: exact.versionId, sizeBytes: exact.sizeBytes, contentHash: versionSha256 } };
const request = {
  syntheticOnly: true,
  compatibility: "S102-project-data-pack-v1",
  intent: "build-data-pack-manifest",
  scope: { projectId: actor.projectId, packId: "candidate" },
  budgetBytes: 100,
  requested: [exact],
};
const prepare = (source: CurrentProjectSourceBytes, changes = {}) =>
  prepareSyntheticDataPackBuilderTrial(source, actor, JSON.stringify({ ...request, ...changes }));

it("pins the exact installed candidate profile only", () => {
  const pack = JSON.parse(readFileSync(new URL("../../../../skills/starter-packs/work-data-pack-builder/0.1.0.json", import.meta.url), "utf8"));
  const candidate: PinnedSkillContent = {
    stableName: "data-pack-builder", name: "Data Pack Builder", content: "", versionId: "local",
    package: TrustedSkillPackage.parse({ skillId: "s102", versionId: "local", files: pack.skills[0].files }),
  };
  expect(isExactDataPackBuilderCandidate(candidate)).toBe(true);
  expect(isExactDataPackBuilderCandidate({ ...candidate, versionId: "other" })).toBe(false);
  expect(isExactDataPackBuilderCandidate({ ...candidate, stableName: "other" })).toBe(false);
});

it("uses the authorized project reader and verifies both native and raw content digests", async () => {
  const readCurrentBytes = vi.fn<CurrentProjectSourceBytes["readCurrentBytes"]>().mockResolvedValue(current);
  const prepared = await prepare({ readCurrentBytes });
  expect(readCurrentBytes).toHaveBeenCalledTimes(1);
  expect(readCurrentBytes).toHaveBeenCalledWith(actor.orgId, actor.userId, actor.projectId, {
    versionId: exact.versionId, expectedSha256: versionSha256,
  });
  expect(prepared).toMatchObject({
    scope: request.scope,
    requested: [{ artifactId: exact.artifactId, versionId: exact.versionId, sha256 }],
    supplied: [{ artifactId: exact.artifactId, versionId: exact.versionId, contentBase64: bytes.toString("base64") }],
  });
  expect(prepared?.requested[0]).not.toHaveProperty("versionSha256");
});

it("rejects context substitution, caller bytes and duplicate refs before reading", async () => {
  const readCurrentBytes = vi.fn<CurrentProjectSourceBytes["readCurrentBytes"]>().mockResolvedValue(current);
  const source = { readCurrentBytes };
  await expect(prepare(source, { scope: { ...request.scope, projectId: "other" } })).resolves.toBeNull();
  await expect(prepare(source, { supplied: [{ ...exact, contentBase64: "" }] })).resolves.toBeNull();
  await expect(prepare(source, { requested: [exact, exact] })).resolves.toBeNull();
  expect(readCurrentBytes).not.toHaveBeenCalled();
});

it("withholds denied required sources and omits unavailable optional sources", async () => {
  const readCurrentBytes = vi.fn<CurrentProjectSourceBytes["readCurrentBytes"]>().mockRejectedValue(new Error("simulated denial"));
  await expect(prepare({ readCurrentBytes })).resolves.toBeNull();
  const optional = { ...exact, artifactId: "optional", versionId: "optional-v2", required: false };
  readCurrentBytes.mockResolvedValueOnce(current);
  await expect(prepare({ readCurrentBytes }, { requested: [exact, optional] })).resolves.toMatchObject({
    requested: [{ artifactId: exact.artifactId }, { artifactId: optional.artifactId }],
    supplied: [{ artifactId: exact.artifactId }],
  });
});

it("rejects incorrect identity, byte length, raw digest and version digest", async () => {
  const readCurrentBytes = vi.fn<CurrentProjectSourceBytes["readCurrentBytes"]>();
  const source = { readCurrentBytes };
  readCurrentBytes.mockResolvedValue({ ...current, metadata: { ...current.metadata, artifactId: "other" } });
  await expect(prepare(source)).resolves.toBeNull();
  readCurrentBytes.mockResolvedValue({ ...current, metadata: { ...current.metadata, sizeBytes: 0 } });
  await expect(prepare(source)).resolves.toBeNull();
  readCurrentBytes.mockResolvedValue(current);
  await expect(prepare(source, { requested: [{ ...exact, sha256: "0".repeat(64) }] })).resolves.toBeNull();
  const incorrectNative = "1".repeat(64);
  readCurrentBytes.mockResolvedValue({ ...current, metadata: { ...current.metadata, contentHash: incorrectNative } });
  await expect(prepare(source, { requested: [{ ...exact, versionSha256: incorrectNative }] })).resolves.toBeNull();
});
