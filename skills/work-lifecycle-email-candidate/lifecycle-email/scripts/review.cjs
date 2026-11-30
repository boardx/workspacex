"use strict";

function evaluateFixture(fixture, stages) {
  const { caseId, eligibility, coverage, events } = fixture;
  if (new Set(events.map(item => item.eventId)).size !== events.length ||
      new Set(events.map(item => item.ordinal)).size !== events.length) throw new Error("S055_DUPLICATE_EVENT");
  const ordered = [...events].sort((left, right) => left.ordinal - right.ordinal);
  const kinds = ordered.map(item => item.kind);
  const result = (status, reason, proposedStage = null) => ({
    caseId, status, reason, proposedStage, evaluatedEvents: ordered,
  });

  if (kinds.includes("withdrawal")) return result("suppressed-in-fixture", "withdrawal-recorded");
  if (eligibility === "declined") return result("suppressed-in-fixture", "eligibility-declined");
  if (kinds.includes("completion")) return result("suppressed-in-fixture", "completion-recorded");
  if (eligibility === "unknown") return result("held-for-review", "eligibility-unknown");
  if (coverage === "partial-fixture") return result("held-for-review", "partial-fixture-coverage");
  if (!kinds.includes("entry")) return result("held-for-review", "missing-entry");
  if (kinds[0] !== "entry" || new Set(kinds).size !== kinds.length) return result("held-for-review", "conflicting-event-sequence");

  const stage = stages.get(kinds.includes("progress") ? "progress-review" : "entry-review");
  return result("draft-stage-for-review", "eligible-fixture-sequence", stage);
}

function reviewLifecycleSequence(input) {
  if (input.syntheticOnly !== true) throw new Error("S055_SYNTHETIC_INPUT_REQUIRED");
  const { scope, stages, fixtures } = input;
  const byStage = new Map(stages.map(stage => [stage.stage, stage]));
  if (byStage.size !== stages.length ||
      new Set(stages.map(stage => stage.content.sha256)).size !== stages.length) throw new Error("S055_AMBIGUOUS_STAGE_DEFINITION");
  if (new Set(fixtures.map(fixture => fixture.caseId)).size !== fixtures.length) throw new Error("S055_DUPLICATE_FIXTURE");

  return {
    summary: "Review the synthetic stage references, suppressed cases and evidence gaps.",
    scope, stages, decisions: fixtures.map(fixture => evaluateFixture(fixture, byStage)),
    assumption: "synthetic-sequence-events-and-stages-only", validation: "checked-synthetic-order-and-suppression",
    riskFlags: ["source-authority-unverified", "no-mailing-authorization"],
    recommendation: "review-stage-references-and-held-fixtures", humanReviewRequired: true,
  };
}

module.exports = { reviewLifecycleSequence };
