import { readFileSync } from "node:fs";
import { expect, it, vi } from "vitest";
import {
  isExactDocumentReviewDispositionCandidate, isExactDocumentReviewSourceCandidate,
  prepareDocumentReviewDispositionTrial, prepareDocumentReviewTrial,
} from "../../src/application/skill/prepare-document-review-trial";
import { ProjectSourceVersionStale, type CurrentProjectSourceBytes } from "../../src/application/work-content/project-source-reader";
import { computeContentHash, versionContentHash } from "../../src/domain/artifact/content-hash";
import { toOrgId } from "../../src/domain/org-id";
import { verifySkillStarterPack } from "../../src/domain/skill/starter-pack";

const actor = { orgId: toOrgId("s014-synthetic"), userId: "reviewer" };
const projectId = "synthetic-project";
const criterion = { criterionId: "C4", blockId: "L1", requiredText: "Record review date" };

function upload(artifactId: string, contents: string) {
  const bytes = Buffer.from(contents);
  const metadata = {
    artifactId, versionId: `${artifactId}-v1`, contentHash: versionContentHash([computeContentHash(bytes)]),
    sizeBytes: bytes.length,
  };
  return { snapshot: { bytes, metadata }, locator: { versionId: metadata.versionId, sha256: metadata.contentHash } };
}

function fixture(defaultSeverity?: "blocker") {
  const document = upload("document", "Retain reviewer name.");
  const standard = upload("standard", JSON.stringify({
    standardId: "review", standardVersion: "v1",
    criteria: [{ ...criterion, ...(defaultSeverity ? { defaultSeverity } : {}) }],
  }));
  const request = {
    compatibility: "S014-project-review-v1", projectId, document: document.locator, standard: standard.locator,
  };
  const resolveProject = vi.fn().mockResolvedValue(projectId);
  const readCurrentBytes = vi.fn<CurrentProjectSourceBytes["readCurrentBytes"]>(async (orgId, userId, scope, locator) => {
    expect({ orgId, userId, scope }).toEqual({ ...actor, scope: projectId });
    const found = [document, standard].find(row => row.locator.versionId === locator.versionId &&
      row.locator.sha256 === locator.expectedSha256);
    if (!found) throw new Error("not visible");
    return found.snapshot;
  });
  const sample = (input: unknown = request) => JSON.stringify(input);
  const prepare = (input: unknown = request) => prepareDocumentReviewDispositionTrial(
    { resolveProject }, { readCurrentBytes }, actor, sample(input),
  );
  const prepareLegacy = () => prepareDocumentReviewTrial({ readCurrentBytes }, actor, sample());
  return { document, standard, request, resolveProject, readCurrentBytes, prepare, prepareLegacy };
}

function pinned(packVersion: string) {
  const pack = verifySkillStarterPack(JSON.parse(readFileSync(new URL(
    `../../../../skills/starter-packs/work-document-review/${packVersion}.json`, import.meta.url,
  ), "utf8")), { packId: "work-document-review", packVersion });
  const [skill] = pack.skills;
  if (!skill) throw new Error("missing S014 package");
  return {
    versionId: packVersion, stableName: skill.stableName, name: skill.name, content: "",
    package: { skillId: "s014", versionId: packVersion, files: [...skill.files] },
  };
}

it("binds only S014 2.1.0 to severity from a versioned synthetic project standard and retains 2.0.0 behavior", async () => {
  const old = pinned("0.2.0");
  const disposition = pinned("0.3.0");
  expect(isExactDocumentReviewSourceCandidate(old)).toBe(true);
  expect(isExactDocumentReviewDispositionCandidate(old)).toBe(false);
  expect(isExactDocumentReviewDispositionCandidate(disposition)).toBe(true);
  expect(isExactDocumentReviewSourceCandidate(disposition)).toBe(false);

  const scoped = fixture("blocker");
  expect(await scoped.prepare()).toMatchObject({
    artifactVersionId: scoped.document.locator.versionId,
    reviewStandard: { criteria: [{ ...criterion, defaultSeverity: "blocker" }] },
    sources: { projectId, document: scoped.document.locator, standard: scoped.standard.locator },
  });
  expect(scoped.resolveProject).toHaveBeenCalledWith(actor);
  expect(scoped.readCurrentBytes).toHaveBeenCalledTimes(2);
  expect(await scoped.prepareLegacy()).toBeNull();

  const legacy = fixture();
  expect(await legacy.prepare()).toBeNull();
  expect(await legacy.prepareLegacy()).toMatchObject({ reviewStandard: { criteria: [criterion] } });
});

it("refuses missing scope, cross-project, stale, or altered document/standard bytes", async () => {
  const sample = fixture("blocker");
  sample.resolveProject.mockResolvedValueOnce(null);
  expect(await sample.prepare()).toBeNull();
  expect(await sample.prepare({ ...sample.request, projectId: "another-project" })).toBeNull();
  expect(await sample.prepare({ ...sample.request, reviewStandard: { criteria: [criterion] } })).toBeNull();
  expect(sample.readCurrentBytes).not.toHaveBeenCalled();

  sample.readCurrentBytes.mockResolvedValueOnce(sample.document.snapshot).mockRejectedValueOnce(new ProjectSourceVersionStale());
  expect(await sample.prepare()).toBeNull();
  sample.readCurrentBytes.mockResolvedValueOnce({
    ...sample.document.snapshot, bytes: Buffer.alloc(sample.document.snapshot.bytes.length, 0x41),
  }).mockResolvedValueOnce(sample.standard.snapshot);
  expect(await sample.prepare()).toBeNull();
});
