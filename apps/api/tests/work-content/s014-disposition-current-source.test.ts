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

it("requires a trusted synthetic context before normal S014 2.1.0 trial submission", async () => {
  const { SkillTrialRunController } = await import("../../src/interface/controllers/skill-trial-run.controller");
  const version = pinned("0.3.0");
  const fixtureData = fixture("blocker");
  const enqueue = vi.fn();
  const kick = vi.fn();
  const controller = new SkillTrialRunController(
    { readPinnedSkills: vi.fn().mockResolvedValue([version]) } as unknown as ConstructorParameters<typeof SkillTrialRunController>[0],
    { findOrgMembership: vi.fn().mockResolvedValue({ orgRole: "consultant" }) } as unknown as ConstructorParameters<typeof SkillTrialRunController>[1],
    { enqueue } as unknown as ConstructorParameters<typeof SkillTrialRunController>[2], { kick, tick: vi.fn() },
    {} as ConstructorParameters<typeof SkillTrialRunController>[4],
    { readCurrentBytes: fixtureData.readCurrentBytes }, {} as ConstructorParameters<typeof SkillTrialRunController>[6],
    { resolveProject: fixtureData.resolveProject },
  );
  const submit = () => controller.trialRun(actor, version.versionId, {
    versionId: version.versionId, sampleInput: JSON.stringify(fixtureData.request),
  });
  fixtureData.resolveProject.mockResolvedValueOnce(null);
  await expect(submit()).rejects.toMatchObject({ status: 404 });
  expect(enqueue).not.toHaveBeenCalled();
  expect(fixtureData.readCurrentBytes).not.toHaveBeenCalled();

  await expect(submit()).resolves.toMatchObject({ asyncTaskId: expect.any(String) });
  expect(enqueue).toHaveBeenCalledTimes(1);
  expect(kick).toHaveBeenCalledWith(actor.orgId);
});

it.each(["allowed", "no-scope", "standard-revoked", "severity-downgraded"] as const)(
  "keeps S014 disposition deferred unless scope, source and severity are current (%s)", async scenario => {
    const { executeQueuedTrialRuns } = await import("../../src/application/skill/execute-trial-run");
    const { executeScript } = await import("../../../skill-sandbox/src/execute-script");
    const { DocumentReviewDispositionOutput } = await import("@repo/contracts/document-review-candidate");
    const version = pinned("0.3.0");
    const { document, standard, request, resolveProject, readCurrentBytes } = fixture("blocker");
    const run = { id: "trial", actorId: actor.userId, versionId: version.versionId, sampleInput: JSON.stringify(request) };
    if (scenario === "standard-revoked") {
      readCurrentBytes.mockResolvedValueOnce(document.snapshot).mockResolvedValueOnce(standard.snapshot)
        .mockResolvedValueOnce(document.snapshot).mockRejectedValueOnce(new ProjectSourceVersionStale());
    }

    const sandbox = vi.fn(async (input: Parameters<typeof executeScript>[0]) => {
      const answer = await executeScript(input);
      if (scenario !== "severity-downgraded") return answer;
      const file = answer.files[0]!;
      const output = DocumentReviewDispositionOutput.parse(JSON.parse(Buffer.from(file.contentBase64, "base64").toString("utf8")));
      const changes = { ...output, recommendedDisposition: "approve-recommended", findings: [
        { ...output.findings[0], severity: "minor" },
      ] };
      const bytes = Buffer.from(JSON.stringify(changes));
      return { ...answer, files: [{ ...file, contentBase64: bytes.toString("base64"), sizeBytes: bytes.byteLength }] };
    });
    const putOnce = vi.fn();
    const complete = vi.fn();
    const succeed = vi.fn();
    const fail = vi.fn();
    await executeQueuedTrialRuns({
      store: { claimQueued: async () => [run], succeed, fail },
      runs: { readPinnedSkills: async () => [version] }, model: { complete }, sandbox: { run: sandbox },
      objects: { putOnce }, projectSources: { readCurrentBytes },
      syntheticTrialProject: scenario === "no-scope" ? undefined : { resolveProject },
      modelProvider: "test", modelId: "test", log: () => undefined,
    } as unknown as Parameters<typeof executeQueuedTrialRuns>[0], { orgId: actor.orgId });

    expect(complete).not.toHaveBeenCalled();
    if (scenario === "no-scope") {
      expect(sandbox).not.toHaveBeenCalled();
      expect(readCurrentBytes).not.toHaveBeenCalled();
    } else {
      expect(sandbox).toHaveBeenCalledTimes(1);
      expect(readCurrentBytes).toHaveBeenCalledTimes(4);
    }
    if (scenario !== "allowed") {
      expect(fail).toHaveBeenCalledWith(expect.objectContaining({
        code: scenario === "severity-downgraded" ? "SCRIPT_FAILED_AFTER_RETRIES" : "DEPENDENCY_UNAVAILABLE",
      }));
      expect(putOnce).not.toHaveBeenCalled();
      expect(succeed).not.toHaveBeenCalled();
      return;
    }
    expect(fail).not.toHaveBeenCalled();
    expect(putOnce).toHaveBeenCalledTimes(1);
    expect(succeed).toHaveBeenCalledWith(expect.objectContaining({ tokens: 0 }));
    const [key, bytes] = putOnce.mock.calls[0]!;
    expect(key).toBe("skill-trial-runs/trial/document-review-disposition-draft.json");
    const output = DocumentReviewDispositionOutput.parse(JSON.parse(Buffer.from(bytes).toString("utf8")));
    expect(output).toMatchObject({
      status: "pending-review", dispositionScope: "explicit-criteria-only", recommendedDisposition: "revise",
      findings: [{ criterionId: "C4", severity: "blocker" }],
      sources: { projectId, document: document.locator, standard: standard.locator },
    });
  },
);
