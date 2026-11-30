import { readFileSync } from "node:fs";
import { expect, it, vi } from "vitest";
import { isExactKnowledgeCaptureCandidate, prepareKnowledgeCaptureTrial } from "../../src/application/skill/prepare-knowledge-capture-trial";
import type { ArtifactVersionRecord } from "../../src/application/artifact/ports";
import { ProjectSourceVersionStale } from "../../src/application/work-content/project-source-reader";
import { computeContentHash, versionContentHash } from "../../src/domain/artifact/content-hash";
import { toOrgId } from "../../src/domain/org-id";
import { verifySkillStarterPack } from "../../src/domain/skill/starter-pack";

const actor = { orgId: toOrgId("s016-synthetic"), userId: "member", projectId: "project" };

it("binds S016 to exact package bytes and actor-authorized current uploads", async () => {
  const pack = verifySkillStarterPack(JSON.parse(readFileSync(new URL(
    "../../../../skills/starter-packs/work-knowledge-capture/0.1.0.json", import.meta.url,
  ), "utf8")), { packId: "work-knowledge-capture", packVersion: "0.1.0" });
  const [skill] = pack.skills;
  if (!skill) throw new Error("missing S016 package");
  expect(skill.semanticVersion).toBe("1.0.1");
  const pinned = {
    versionId: "s016-skill-v1", stableName: "knowledge-capture", name: "Knowledge Capture", content: "",
    package: { versionId: "s016-skill-v1", skillId: "s016", files: [...skill.files] },
  };
  expect(isExactKnowledgeCaptureCandidate(pinned)).toBe(true);
  expect(isExactKnowledgeCaptureCandidate({ ...pinned, versionId: "wrong-skill-id" })).toBe(false);

  const content = "Decision: Retain the synthetic weekly report.";
  const bytes = Buffer.from(content);
  const byteDigest = computeContentHash(bytes);
  const uploadHash = versionContentHash([byteDigest]);
  const pinnedAt = "2026-11-28T12:15:00.000Z";
  const generatedAt = "2026-11-30T12:16:00.000Z";
  const version: ArtifactVersionRecord = {
    id: "source-v1", artifactId: "source-artifact", versionNumber: 1, mime: "text/plain; charset=UTF-8",
    contentHash: uploadHash, sizeBytes: bytes.byteLength, pinnedBy: "member",
    pinnedAt, objectStorageKey: "synthetic-object", contextPackId: null,
  };
  const source = {
    bytes, metadata: { versionId: version.id, artifactId: version.artifactId, contentHash: uploadHash, sizeBytes: bytes.byteLength },
  };
  const read = vi.fn().mockResolvedValue(source);
  const findVersion = vi.fn().mockResolvedValue(version);
  const deps = { sources: { readCurrentBytes: read }, artifacts: { findVersion }, now: () => new Date(generatedAt) };
  const input = {
    compatibility: "S016-project-capture-v1", syntheticOnly: true, locale: "en-US", maxRecords: 6,
    source: { versionId: version.id, sha256: uploadHash },
  };
  const prepare = (value: unknown) => prepareKnowledgeCaptureTrial(deps, actor, JSON.stringify(value));
  expect(await prepare({ ...input, projectId: "elsewhere", content: "Fact: self-reported" })).toBeNull();
  expect(read).not.toHaveBeenCalled();

  expect(await prepare(input)).toEqual({
    captureContext: "sweep", domainProfile: "general", syntheticOnly: true, locale: "en-US", maxRecords: 6,
    generatedAt, source: {
      sourceId: version.artifactId, sourceVersionId: version.id, sourceKind: "document",
      observedAt: pinnedAt, sourceLayer: "project", content, sha256: byteDigest,
    },
  });
  expect(read).toHaveBeenCalledWith(actor.orgId, actor.userId, actor.projectId, {
    versionId: version.id, expectedSha256: uploadHash,
  });
  expect(findVersion).toHaveBeenCalledWith(actor.orgId, version.id);

  findVersion.mockClear();
  read.mockRejectedValueOnce(new ProjectSourceVersionStale());
  expect(await prepare(input)).toBeNull();
  read.mockRejectedValueOnce(new Error("not visible"));
  expect(await prepare(input)).toBeNull();
  read.mockResolvedValueOnce({ ...source, bytes: Buffer.alloc(bytes.byteLength, 0x41) });
  expect(await prepare(input)).toBeNull();
  expect(findVersion).not.toHaveBeenCalled();

  findVersion.mockResolvedValueOnce({ ...version, artifactId: "mismatched-artifact" });
  expect(await prepare(input)).toBeNull();
  findVersion.mockResolvedValueOnce({ ...version, mime: "application/pdf" });
  expect(await prepare(input)).toBeNull();
});
