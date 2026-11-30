import { readFileSync } from "node:fs";
import { createRequire } from "node:module";
import { expect, it, vi } from "vitest";
import { SynthesisMapCandidateOutput } from "@repo/contracts/synthesis-map-candidate";
import { TrustedSkillPackage } from "@repo/contracts/standard-capabilities";
import { isExactSynthesisMapCandidate, prepareSynthesisMapTrial } from "../../src/application/skill/prepare-synthesis-map-trial";
import { ProjectSourceVersionStale, type CurrentProjectSourceBytes } from "../../src/application/work-content/project-source-reader";
import { computeContentHash, versionContentHash } from "../../src/domain/artifact/content-hash";
import { toOrgId } from "../../src/domain/org-id";

const require = createRequire(import.meta.url);
const { buildSynthesisMap } = require("../../../../skills/work-synthesis-map-candidate/knowledge-synthesis-review/scripts/map.cjs") as {
  buildSynthesisMap(input: unknown): unknown;
};
const actor = { orgId: toOrgId("synthetic-o"), userId: "member" };
const projectId = "synthetic-p";
const policy = { resolveProject: async () => projectId };
const marker = { syntheticOnly: true, projectId, domain: "synthetic-product-design" };
const source = (artifactId: string, data: unknown) => {
  const bytes = Buffer.from(JSON.stringify(data));
  const versionId = `${artifactId}-v1`;
  const sha256 = versionContentHash([computeContentHash(bytes)]);
  return { ref: { artifactId, versionId, sha256 }, snapshot: { bytes, metadata: { artifactId, versionId, contentHash: sha256, sizeBytes: bytes.length } } };
};
const scope = source("scope", { ...marker, kind: "research-scope", topicId: "release", questionIds: ["design", "testing"] });
const item = {
  itemId: "doc", topicId: "release", questionId: "design", slotId: "format", contextId: "beta", revision: null,
  statement: "Use JSON", sourceText: "Proposed: Use JSON", quote: "Use JSON", offset: 10, anchor: "line-1", rootKey: "proposal",
};
const materialData = { ...marker, kind: "proposition-material", scope: scope.ref, items: [item] };
const doc = source("doc", materialData);
const mail = source("mail", { ...materialData, items: [{ ...item, itemId: "mail", anchor: "body-1" }] });
const request = {
  ...marker, compatibility: "S169-project-proposition-map-v1",
  scope: scope.ref, materials: [doc.ref, mail.ref],
};
const reader = () => vi.fn<CurrentProjectSourceBytes["readCurrentBytes"]>()
  .mockResolvedValueOnce(scope.snapshot).mockResolvedValueOnce(doc.snapshot).mockResolvedValueOnce(mail.snapshot);
const prepare = (readCurrentBytes: CurrentProjectSourceBytes["readCurrentBytes"], changes = {}) =>
  prepareSynthesisMapTrial(policy, { readCurrentBytes }, actor, JSON.stringify({ ...request, ...changes }));

it("selects only the exact existing S169 1.0.1 package", () => {
  const pack = JSON.parse(readFileSync(new URL("../../../../skills/starter-packs/work-synthesis-map/0.1.0.json", import.meta.url), "utf8"));
  const candidate = {
    versionId: "local-s169", name: "Synthetic Proposition Map", content: "", stableName: "knowledge-synthesis-review",
    package: TrustedSkillPackage.parse({ skillId: "s169", versionId: "local-s169", files: pack.skills[0].files }),
  };
  expect(isExactSynthesisMapCandidate(candidate)).toBe(true);
  expect(isExactSynthesisMapCandidate({ ...candidate, versionId: "other" })).toBe(false);
  expect(isExactSynthesisMapCandidate({
    ...candidate, package: { ...candidate.package, files: candidate.package.files.filter(file => file.path === "SKILL.md") },
  })).toBe(false);
});

it("preserves the exact material origins while grouping synthetic propositions from one project", async () => {
  const read = reader();
  const prepared = await prepare(read);
  expect(read.mock.calls).toEqual([scope, doc, mail].map(({ ref }) => [
    actor.orgId, actor.userId, projectId, { versionId: ref.versionId, expectedSha256: ref.sha256 },
  ]));
  expect(prepared?.sources).toEqual({ scope: scope.ref, materials: [doc.ref, mail.ref] });
  const result = SynthesisMapCandidateOutput.parse(buildSynthesisMap(prepared?.input));
  expect(result).toMatchObject({
    mergedDuplicates: 1,
    units: [{ provenance: [
      { itemId: "doc", quote: "Use JSON", sourceId: "doc", sha256: doc.ref.sha256 },
      { itemId: "mail", quote: "Use JSON", sourceId: "mail", sha256: mail.ref.sha256 },
    ] }],
  });
});

it("rejects synthetic context bypass, inline values, duplicate materials and an unsupported declared scope", async () => {
  const read = vi.fn<CurrentProjectSourceBytes["readCurrentBytes"]>();
  await expect(prepareSynthesisMapTrial(undefined, { readCurrentBytes: read }, actor, JSON.stringify(request))).resolves.toBeNull();
  await expect(prepare(read, { projectId: "other" })).resolves.toBeNull();
  await expect(prepare(read, { items: [item] })).resolves.toBeNull();
  await expect(prepare(read, { materials: [doc.ref, doc.ref] })).resolves.toBeNull();
  await expect(prepare(read, { domain: "unsupported" })).resolves.toBeNull();
  expect(read).not.toHaveBeenCalled();
});

it("returns the same refusal for denied, stale, replaced and truncated bytes", async () => {
  for (const rejection of [new Error("denied"), new ProjectSourceVersionStale()]) {
    const read = vi.fn<CurrentProjectSourceBytes["readCurrentBytes"]>().mockResolvedValueOnce(scope.snapshot)
      .mockRejectedValueOnce(rejection).mockResolvedValueOnce(mail.snapshot);
    await expect(prepare(read)).resolves.toBeNull();
  }
  const bytes = Buffer.from(doc.snapshot.bytes);
  bytes[0] = bytes[0]! + 1;
  for (const snapshot of [{ ...doc.snapshot, bytes }, { ...doc.snapshot, bytes: bytes.subarray(0, 10) },
    { ...doc.snapshot, metadata: { ...doc.snapshot.metadata, artifactId: "substitute" } }]) {
    const read = vi.fn<CurrentProjectSourceBytes["readCurrentBytes"]>().mockResolvedValueOnce(scope.snapshot)
      .mockResolvedValueOnce(snapshot).mockResolvedValueOnce(mail.snapshot);
    await expect(prepare(read)).resolves.toBeNull();
  }
});

it("rejects stored materials with different scope, foreign project or caller-asserted provenance", async () => {
  for (const changed of [
    { ...materialData, scope: { ...scope.ref, versionId: "older" } },
    { ...materialData, projectId: "other" },
    { ...materialData, items: [{ ...item, provenance: { sourceId: "substitute" } }] },
    { ...materialData, items: [{ ...item, itemId: "mail" }] },
  ]) {
    const replacement = source("replacement", changed);
    const read = vi.fn<CurrentProjectSourceBytes["readCurrentBytes"]>().mockResolvedValueOnce(scope.snapshot)
      .mockResolvedValueOnce(replacement.snapshot).mockResolvedValueOnce(mail.snapshot);
    await expect(prepare(read, { materials: [replacement.ref, mail.ref] })).resolves.toBeNull();
  }
});
