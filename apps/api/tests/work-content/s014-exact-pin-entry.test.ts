import { createHash } from "node:crypto";
import { readFileSync } from "node:fs";
import { expect, it, vi } from "vitest";
import type { AgentRunStore, PinnedSkillContent } from "../../src/application/agent-run/ports";
import type { ObjectStore } from "../../src/application/artifact/ports";
import type { IdentityRepository } from "../../src/application/identity/ports";
import type { LoggerPort } from "../../src/application/ports/logger.port";
import type { SkillTrialRunExecutorPort, SkillTrialRunStore } from "../../src/application/skill/trial-run-async-ports";
import { isExactDocumentReviewSourceCandidate } from "../../src/application/skill/prepare-document-review-trial";
import { ProjectSourceVersionStale, type CurrentProjectSourceBytes } from "../../src/application/work-content/project-source-reader";
import { toOrgId } from "../../src/domain/org-id";
import { verifySkillStarterPack } from "../../src/domain/skill/starter-pack";
import { SkillTrialRunController } from "../../src/interface/controllers/skill-trial-run.controller";

const actor = { orgId: toOrgId("s014-e2-synthetic"), userId: "ordinary-member" };

function bytes(versionId: string, artifactId: string, content: string) {
  const data = Buffer.from(content);
  return { bytes: data, metadata: {
    versionId, artifactId, contentHash: createHash("sha256").update(data).digest("hex"), sizeBytes: data.byteLength,
  } };
}

it("checks exact S014 source pins before the normal trial-run controller can enqueue work", async () => {
  const pack = verifySkillStarterPack(JSON.parse(readFileSync(new URL(
    "../../../../skills/starter-packs/work-document-review/0.2.0.json", import.meta.url,
  ), "utf8")), { packId: "work-document-review", packVersion: "0.2.0" });
  const [source] = pack.skills;
  if (!source) throw new Error("missing exact S014 package");
  const pinned: PinnedSkillContent = {
    versionId: "skill-v2", name: "Document review", content: "", stableName: "document-review",
    package: { versionId: "skill-v2", skillId: "s014", files: [...source.files] },
  };
  expect(isExactDocumentReviewSourceCandidate(pinned)).toBe(true);

  const document = bytes("document-v1", "document", "Retain reviewer name.");
  const standard = bytes("standard-v1", "standard", JSON.stringify({
    standardId: "review", standardVersion: "v1", criteria: [
      { criterionId: "C4", blockId: "L1", requiredText: "Retain reviewer name" },
    ],
  }));
  let current = true;
  const readCurrentBytes = vi.fn<CurrentProjectSourceBytes["readCurrentBytes"]>(async (orgId, userId, projectId, ref) => {
    expect({ orgId, userId, projectId }).toEqual({ ...actor, projectId: "project" });
    const result = [document, standard].find(item => item.metadata.versionId === ref.versionId);
    if (!result || (!current && result === document)) throw new ProjectSourceVersionStale();
    return result;
  });
  const enqueue = vi.fn();
  const kick = vi.fn();
  const controller = new SkillTrialRunController(
    { readPinnedSkills: vi.fn().mockResolvedValue([pinned]) } as Partial<AgentRunStore> as AgentRunStore,
    { findOrgMembership: vi.fn().mockResolvedValue({ orgRole: "consultant" }) } as Partial<IdentityRepository> as IdentityRepository,
    { enqueue } as Partial<SkillTrialRunStore> as SkillTrialRunStore,
    { kick } as SkillTrialRunExecutorPort, {} as LoggerPort, { readCurrentBytes }, {} as ObjectStore,
  );
  const input = {
    compatibility: "S014-project-review-v1", projectId: "project",
    document: { versionId: document.metadata.versionId, sha256: document.metadata.contentHash },
    standard: { versionId: standard.metadata.versionId, sha256: standard.metadata.contentHash },
  };
  const submit = (draft: unknown) =>
    controller.trialRun(actor, pinned.versionId, { versionId: pinned.versionId, sampleInput: JSON.stringify(draft) });

  // An artifact identifier alone cannot request the latest text or substitute for a pinned version.
  await expect(submit({ ...input, document: { artifactId: "document" } })).rejects.toMatchObject({ status: 404 });
  expect(readCurrentBytes).not.toHaveBeenCalled();
  await expect(submit({ ...input, document: { ...input.document, sha256: "0".repeat(64) } }))
    .rejects.toMatchObject({ status: 404 });
  current = false;
  await expect(submit(input)).rejects.toMatchObject({ status: 404 });
  expect(enqueue).not.toHaveBeenCalled();
  expect(kick).not.toHaveBeenCalled();

  current = true;
  await expect(submit(input)).resolves.toMatchObject({ trialRun: null, asyncTaskId: expect.any(String) });
  expect(enqueue).toHaveBeenCalledTimes(1);
  expect(enqueue).toHaveBeenCalledWith(expect.objectContaining({
    orgId: actor.orgId, actorId: actor.userId, versionId: pinned.versionId, sampleInput: JSON.stringify(input),
  }));
  expect(kick).toHaveBeenCalledTimes(1);
  expect(kick).toHaveBeenCalledWith(actor.orgId);
});
