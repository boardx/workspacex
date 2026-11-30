import { readFileSync } from "node:fs";
import { AuditEvidenceWithFinanceInput } from "@repo/contracts/audit-evidence-candidate";
import { TrustedSkillPackage } from "@repo/contracts/standard-capabilities";
import { expect, it, vi } from "vitest";
import { prepareAuditEvidenceTrial } from "../../src/application/skill/prepare-audit-evidence-trial";
import { SkillTrialRunController } from "../../src/interface/controllers/skill-trial-run.controller";
import { toOrgId } from "../../src/domain/org-id";
import type { TrialRunRow } from "../../src/application/skill/trial-run-async-ports";

vi.mock("../../src/application/skill/prepare-audit-evidence-trial", async (importOriginal) => ({
  ...await importOriginal<typeof import("../../src/application/skill/prepare-audit-evidence-trial")>(),
  prepareAuditEvidenceTrial: vi.fn(),
}));

const readJson = (name: string) => JSON.parse(readFileSync(new URL(`../../../../${name}`, import.meta.url), "utf8"));
const { output } = readJson("docs/testing/work-stack-effects-2026-10-01/cloud-20261130/round107-w038/runtime-receipt.json");
const pack = readJson("skills/starter-packs/work-audit-evidence/0.3.0.json");
const actor = { orgId: toOrgId("synthetic"), userId: "member" };
const versionId = "s086-0.4.0";
const skill = { stableName: "audit-support", versionId, name: "Audit Support", content: "",
  package: TrustedSkillPackage.parse({ skillId: "s086", versionId, files: pack.skills[0].files }),
};
const draftInput = AuditEvidenceWithFinanceInput.strip().parse(output);
const { projectId, reconciliation, modelAudit, documentReview, financeLedger } = draftInput;
const artifact = "audit-evidence-draft.json";
const trialRunId = "audit-trial";
const locator = `skill-trial-runs/${trialRunId}/${artifact}`;

it("reopens the existing W038 exact four-source draft and fails closed when its current evidence disappears", async () => {
  let bytes = Buffer.from(JSON.stringify(output));
  let requestVersion = "W038-audit-evidence-v3";
  const readPinnedSkills = vi.fn().mockResolvedValue([skill]);
  const findForActor = vi.fn(async ({ orgId, actorId, id }: { orgId: string; actorId: string; id: string }): Promise<TrialRunRow | null> => {
    if (orgId !== actor.orgId || actorId !== actor.userId || id !== trialRunId) return null;
    return {
      id, actorId, versionId, status: "succeeded", durationMs: 0, tokens: 0, failureCode: null, failureStderr: null, attempts: 1,
      output: "Original status", sampleInput: JSON.stringify({ compatibility: requestVersion, projectId, reconciliation, modelAudit, documentReview, financeLedger }),
      artifacts: [{ name: artifact, objectKey: locator, sizeBytes: bytes.length, mime: "application/json" }],
    };
  });
  const get = vi.fn(async () => bytes);
  const prepare = vi.mocked(prepareAuditEvidenceTrial).mockResolvedValue(draftInput);
  const fake = { readPinnedSkills, findForActor, get };
  type Deps = ConstructorParameters<typeof SkillTrialRunController>;
  const controller = new SkillTrialRunController(fake as unknown as Deps[0], {} as Deps[1], fake as unknown as Deps[2],
    {} as Deps[3], {} as Deps[4], {} as Deps[5], fake as unknown as Deps[6]);
  const run = () => controller.getTrialRun(actor, trialRunId);
  const valid = await run();
  expect(JSON.parse(valid.trialRun!.output)).toEqual(output);
  expect(prepare).toHaveBeenLastCalledWith(expect.anything(), actor, expect.any(String), "v3");
  expect(get).toHaveBeenLastCalledWith(locator);
  await expect(controller.getTrialRun({ ...actor, userId: "other" }, trialRunId)).rejects.toMatchObject({ status: 404 });
  bytes = Buffer.from(JSON.stringify({ ...output, financeGate: "pass" }));
  await expect(run()).rejects.toMatchObject({ status: 404 });
  prepare.mockResolvedValue(null);
  get.mockClear();
  await expect(run()).rejects.toMatchObject({ status: 404 });
  expect(get).not.toHaveBeenCalled();
  requestVersion = "W038-audit-evidence-v2";
  expect((await run()).trialRun?.output).toBe("Original status");
});
