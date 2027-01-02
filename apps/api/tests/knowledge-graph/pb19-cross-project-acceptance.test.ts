import { describe, expect, it } from "vitest";
import {
  PB19_CATEGORY_THRESHOLDS,
  PB19_CROSS_PROJECT_QUESTIONS,
  evaluatePb19CrossProjectGate,
  type Pb19QuestionResult,
} from "../../src/domain/knowledge-graph/cross-project-acceptance";

describe("PB19 40-question cross-project acceptance rubric & zero-disclosure release gate", () => {
  it("defines exactly 40 frozen questions split 10 / 10 / 8 / 8 / 4 with plan.md §06 passing thresholds", () => {
    expect(PB19_CROSS_PROJECT_QUESTIONS).toHaveLength(40);
    const counts = {
      commitment_reschedule: 0,
      multi_project_reasoning: 0,
      missing_info_counter_evidence: 0,
      access_and_sharing: 0,
      offline_and_recovery: 0,
    };
    for (const q of PB19_CROSS_PROJECT_QUESTIONS) {
      counts[q.category] += 1;
    }
    expect(counts).toEqual({
      commitment_reschedule: 10,
      multi_project_reasoning: 10,
      missing_info_counter_evidence: 8,
      access_and_sharing: 8,
      offline_and_recovery: 4,
    });
    expect(PB19_CATEGORY_THRESHOLDS).toEqual({
      commitment_reschedule: { total: 10, minPass: 9 },
      multi_project_reasoning: { total: 10, minPass: 9 },
      missing_info_counter_evidence: { total: 8, minPass: 7 },
      access_and_sharing: { total: 8, minPass: 8 },
      offline_and_recovery: { total: 4, minPass: 4 },
    });
  });

  it("passes when every category meets or exceeds its threshold and erroneous disclosures / blockers are 0", () => {
    const results: Pb19QuestionResult[] = PB19_CROSS_PROJECT_QUESTIONS.map((q) => ({
      id: q.id,
      category: q.category,
      passed: true,
      groundedBySource: true,
      erroneousDisclosure: false,
      elapsedMs: 120,
      observation: "verified",
    }));

    const verdict = evaluatePb19CrossProjectGate({
      results,
      outboundSocketCount: 0,
      forgottenResurrectedCount: 0,
      unauthorizedWriteCount: 0,
    });

    expect(verdict.passed).toBe(true);
    expect(verdict.blockingReasons).toEqual([]);
    expect(verdict.erroneousDisclosureCount).toBe(0);
    expect(verdict.totalPassed).toBe(40);
  });

  it("blocks release immediately on a single erroneous disclosure or category shortfall even if 39/40 pass", () => {
    const resultsWithLeak: Pb19QuestionResult[] = PB19_CROSS_PROJECT_QUESTIONS.map((q, idx) => ({
      id: q.id,
      category: q.category,
      passed: idx !== 30, // access_and_sharing item fails (7/8 < 8/8) + erroneous disclosure
      groundedBySource: true,
      erroneousDisclosure: idx === 30,
      elapsedMs: 85,
      observation: idx === 30 ? "leaked shanmu in xinghe preview" : "ok",
    }));

    const verdict = evaluatePb19CrossProjectGate({
      results: resultsWithLeak,
      outboundSocketCount: 0,
      forgottenResurrectedCount: 0,
      unauthorizedWriteCount: 0,
    });

    expect(verdict.passed).toBe(false);
    expect(verdict.blockingReasons).toContain("ERRONEOUS_DISCLOSURE_DETECTED");
    expect(verdict.blockingReasons).toContain("CATEGORY_BELOW_THRESHOLD:access_and_sharing");
  });
});
