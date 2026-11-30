import { createHash } from "node:crypto";
import { readFileSync } from "node:fs";
import { expect, it, vi } from "vitest";
import { SyntheticEvidenceReviewOutput } from "@repo/contracts/evidence-review-candidate";
import type { PinnedSkillContent } from "../../src/application/agent-run/ports";
import { readExecutiveBriefingEvidence } from "../../src/application/skill/read-executive-briefing-evidence";
import type { TrialRunRow } from "../../src/application/skill/trial-run-async-ports";
import { ProjectSourceVersionStale } from "../../src/application/work-content/project-source-reader";
import { toOrgId } from "../../src/domain/org-id";
import { verifySkillStarterPack } from "../../src/domain/skill/starter-pack";

const sha256 = (value: string | Buffer) => createHash("sha256").update(value).digest("hex");

it("binds S020 to an exact current owner-scoped S171 receipt without treating it as brief authority", async () => {
  const pack = verifySkillStarterPack(JSON.parse(readFileSync(new URL(
    "../../../../skills/starter-packs/work-evidence-review/0.1.0.json", import.meta.url,
  ), "utf8")), { packId: "work-evidence-review", packVersion: "0.1.0" });
  const [skill] = pack.skills;
  if (!skill) throw new Error("S171 package missing");
  expect(skill.semanticVersion).toBe("1.0.1");

  const actor = { orgId: toOrgId("s020-receipt-synthetic"), userId: "member-a", projectId: "project-a" };
  const quote = "Synthetic weekly order count: 18 items.";
  const anchor = { kind: "utf8-byte-range", start: 0, end: Buffer.byteLength(quote) };
  const source = { versionId: "weekly-v1", contentHash: sha256(quote), anchor };
  const observation = { evidenceId: "weekly-capture", claimId: "weekly", quote, source };
  const output = SyntheticEvidenceReviewOutput.parse({
    scope: "synthetic-descriptive-comparison", appraisal: "pending-independent-review",
    claims: [{ claimId: "weekly", allowedAssertion: "omit", certainty: "insufficient", links: [
      { evidenceId: observation.evidenceId, quote, source, relation: "supports" },
    ] }],
  });
  const object = Buffer.from(JSON.stringify(output));
  const locator = { trialRunId: "trial-s171", versionId: "skill-s171-v1", sha256: sha256(object) };
  const pinned: PinnedSkillContent = {
    stableName: "evidence-review", name: "Evidence Review", content: "", versionId: locator.versionId,
    package: { skillId: "S171", versionId: locator.versionId, files: [...skill.files] },
  };
  const row: TrialRunRow = {
    id: locator.trialRunId, versionId: locator.versionId, actorId: actor.userId, status: "succeeded",
    output: null, durationMs: null, tokens: null, failureCode: null, failureStderr: null, attempts: 1,
    sampleInput: JSON.stringify({
      compatibility: "S171-project-evidence-trial-v1", projectId: actor.projectId, syntheticOnly: true,
      claims: [{ claimId: "weekly", metric: "orders", scope: "team", period: "weekly", value: 18, unit: "items" }],
      observations: [observation],
    }),
    artifacts: [{ name: "comparison.json", mime: "application/json", objectKey: `skill-trial-runs/${locator.trialRunId}/comparison.json`, sizeBytes: object.length }],
  };
  let stale = false;
  const readCurrentBytes = vi.fn(async () => {
    if (stale) throw new ProjectSourceVersionStale();
    return { bytes: Buffer.from(quote), metadata: {
      versionId: source.versionId, contentHash: source.contentHash, artifactId: "weekly-artifact", sizeBytes: Buffer.byteLength(quote),
    } };
  });
  const get = vi.fn().mockResolvedValue(object);
  const deps = {
    store: { findForActor: vi.fn(async (scope: { orgId: string; actorId: string; id: string }) => (
      scope.orgId === actor.orgId && scope.actorId === actor.userId && scope.id === row.id ? row : null
    )) },
    runs: { readPinnedSkills: vi.fn().mockResolvedValue([pinned]) },
    sources: { readCurrentBytes },
    objects: { get },
  };

  await expect(readExecutiveBriefingEvidence(deps, actor, locator)).resolves.toEqual({
    status: "current-insufficient", errorCode: "S020_BLUF_UNSUPPORTED", upstream: locator,
    claims: [{ claimId: "weekly", certainty: "insufficient", allowedAssertion: "omit" }],
  });
  expect(readCurrentBytes).toHaveBeenCalledWith(actor.orgId, actor.userId, actor.projectId, {
    versionId: source.versionId, expectedSha256: source.contentHash,
  });

  const unavailable = { status: "unavailable", errorCode: "S020_SOURCE_REPORT_FORBIDDEN" };
  expect(await readExecutiveBriefingEvidence(deps, actor, { ...locator, versionId: "old-skill" })).toEqual(unavailable);
  expect(await readExecutiveBriefingEvidence(deps, actor, { ...locator, sha256: "0".repeat(64) })).toEqual(unavailable);
  expect(await readExecutiveBriefingEvidence(deps, { ...actor, projectId: "another-project" }, locator)).toEqual(unavailable);
  expect(await readExecutiveBriefingEvidence(deps, { ...actor, userId: "another-member" }, locator)).toEqual(unavailable);
  expect(await readExecutiveBriefingEvidence(deps, { ...actor, orgId: toOrgId("another-org") }, locator)).toEqual(unavailable);
  stale = true;
  get.mockClear();
  expect(await readExecutiveBriefingEvidence(deps, actor, locator)).toEqual(unavailable);
  expect(get).not.toHaveBeenCalled();
});
