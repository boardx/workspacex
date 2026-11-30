import { expect, it, vi } from "vitest";
import { DecisionFramingInput, DecisionFramingOutput } from "@repo/contracts/decision-framing-preview";
import { StandardContextService } from "../../src/application/agent-run/standard-context-tools";
import { readCurrentSynthesisGaps } from "../../src/application/skill/prepare-synthesis-gap-trial";
import { toOrgId } from "../../src/domain/org-id";

vi.mock("../../src/application/skill/prepare-synthesis-gap-trial", () => ({
  readCurrentSynthesisGaps: vi.fn(),
}));

it("shows the S020 evidence blocker only for an authorized current gap receipt in private Chat", async () => {
  const read = vi.mocked(readCurrentSynthesisGaps);
  const actor = { orgId: toOrgId("s020-framing"), userId: "owner", projectId: "project", threadId: "thread" };
  const gapReceipt = { trialRunId: "s063-run", versionId: "s063-version", expectedSha256: "a".repeat(64) };
  const gaps = {
    receipt: { trialRunId: gapReceipt.trialRunId, versionId: gapReceipt.versionId, sha256: gapReceipt.expectedSha256 },
    report: {
      scope: "synthetic-reviewed-evidence-gaps" as const,
      upstream: { trialRunId: "s171-run", versionId: "s171-version", sha256: "b".repeat(64) },
      findings: [],
      unansweredQuestions: [{ questionId: "missing-source", why: "insufficient" as const }],
    },
  };
  read.mockResolvedValue(gaps);
  const savedTrials = {
    sources: { readCurrentBytes: vi.fn() }, store: { findForActor: vi.fn() },
    runs: { readPinnedSkills: vi.fn() }, objects: { get: vi.fn() },
  };
  const unneeded = undefined as never;
  const service = new StandardContextService(unneeded, unneeded, unneeded, undefined, undefined, undefined, savedTrials);
  const request = DecisionFramingInput.parse({ request: "Compare weekly material", gapReceipt });
  expect(await service.decisionFraming(actor, request, false)).toEqual({ status: "unavailable" });
  expect(read).not.toHaveBeenCalled();

  const noReceipt = DecisionFramingInput.parse({ request: request.request });
  const legacy = DecisionFramingOutput.parse(await service.decisionFraming(actor, noReceipt, true));
  expect(legacy.status).toBe("draft");
  expect(legacy).not.toHaveProperty("draft.briefingReadiness");
  expect(read).not.toHaveBeenCalled();

  const authorized = DecisionFramingOutput.parse(await service.decisionFraming(actor, request, true));
  expect(authorized).toMatchObject({
    status: "draft", draft: {
      evidenceGaps: gaps, briefingReadiness: { status: "insufficient-evidence", code: "S020_BLUF_UNSUPPORTED" },
      recommendation: "no-recommendation", evidenceReviewed: false, distributionAllowed: false,
    },
  });
  expect(read).toHaveBeenCalledWith(savedTrials, actor, actor.projectId, gapReceipt);

  read.mockResolvedValue(null);
  expect(await service.decisionFraming(actor, request, true)).toEqual({ status: "unavailable" });
});
