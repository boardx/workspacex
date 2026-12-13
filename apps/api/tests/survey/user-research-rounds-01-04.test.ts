/**
 * User Research 20-Round Test-First Suite — Rounds 1-4 (Survey Analytics, Logic Graph,
 * Response Quality Guard, Cross-Tabulation & Privacy Suppression).
 *
 * 11 concrete test cases per round (44 total) — run RED first, then implemented to GREEN.
 */
import { describe, expect, it } from "vitest";
import {
  auditSurveySubmissionQuality,
  computeSurveyCrossTab,
  computeSurveyResponseAnalytics,
  exportSurveyResponsesCsv,
  validateSurveyLogicGraph,
  type SurveyQuestionSpec,
  type SurveySubmissionRecord,
} from "../../src/domain/survey/survey-research-analytics";

const SAMPLE_QUESTIONS: SurveyQuestionSpec[] = [
  { id: "q1", title: "Role", type: "single_choice", required: true, options: [{ id: "pm", label: "PM" }, { id: "eng", label: "Eng" }] },
  { id: "q2", title: "How likely to recommend (0-10)?", type: "nps", required: true, min: 0, max: 10 },
  { id: "q3", title: "Ease of use (1-5)", type: "scale", required: true, min: 1, max: 5 },
  { id: "q4", title: "Top feedback", type: "text", required: false },
];

const SAMPLE_SUBMISSIONS: SurveySubmissionRecord[] = [
  { id: "r1", analysis: "included", completed: true, durationSec: 95, answers: { q1: "pm", q2: 10, q3: 5, q4: "Fast and intuitive" } },
  { id: "r2", analysis: "included", completed: true, durationSec: 120, answers: { q1: "pm", q2: 9, q3: 4, q4: "Great citation tracking" } },
  { id: "r3", analysis: "included", completed: true, durationSec: 80, answers: { q1: "eng", q2: 7, q3: 4, q4: "=CMD|' /C calc'!A0" } },
  { id: "r4", analysis: "included", completed: true, durationSec: 110, answers: { q1: "eng", q2: 4, q3: 2, q4: "Needs faster export" } },
  { id: "r5", analysis: "excluded", completed: true, durationSec: 5, answers: { q1: "pm", q2: 0, q3: 1, q4: "spam" } },
  { id: "r6", analysis: "included", completed: false, durationSec: 30, answers: { q1: "pm", q2: 8 } },
];

describe("Round 1 (11 issues): Survey Response Analytics & Safe CSV Export", () => {
  const analytics = computeSurveyResponseAnalytics(SAMPLE_QUESTIONS, SAMPLE_SUBMISSIONS);

  it("R1-01: excludes analysis='excluded' responses from valid sample count", () => {
    expect(analytics.validCount).toBe(5);
    expect(analytics.excludedCount).toBe(1);
  });

  it("R1-02: computes completion rate over valid responses accurately", () => {
    expect(analytics.completedCount).toBe(4);
    expect(analytics.completionRate).toBeCloseTo(0.8, 2);
  });

  it("R1-03: computes median, average, and P90 completion duration over completed valid rows", () => {
    expect(analytics.avgDurationSec).toBeCloseTo(101.25, 1);
    expect(analytics.medianDurationSec).toBeCloseTo(102.5, 1);
    expect(analytics.p90DurationSec).toBeGreaterThanOrEqual(110);
  });

  it("R1-04: computes NPS score (-100..100) and promoter/passive/detractor breakdown", () => {
    // Valid q2 answers: 10 (P), 9 (P), 7 (Pass), 4 (D), 8 (Pass) => 2P, 2Pass, 1D => (2-1)/5 = +20
    expect(analytics.nps?.promoters).toBe(2);
    expect(analytics.nps?.passives).toBe(2);
    expect(analytics.nps?.detractors).toBe(1);
    expect(analytics.nps?.score).toBe(20);
  });

  it("R1-05: computes Likert/scale mean and standard deviation", () => {
    // q3 values: 5, 4, 4, 2 => mean = 3.75
    expect(analytics.scaleStats.q3?.mean).toBeCloseTo(3.75, 2);
    expect(analytics.scaleStats.q3?.stdDev).toBeGreaterThan(0.9);
  });

  it("R1-06: computes top-2-box percentage for scale questions", () => {
    // 5, 4, 4 out of 4 => 75%
    expect(analytics.scaleStats.q3?.top2BoxRate).toBeCloseTo(0.75, 2);
  });

  it("R1-07: computes per-question drop-off funnel counts", () => {
    expect(analytics.funnel.find((f) => f.questionId === "q1")?.answeredCount).toBe(5);
    expect(analytics.funnel.find((f) => f.questionId === "q3")?.answeredCount).toBe(4);
  });

  it("R1-08: handles zero valid responses cleanly without NaN or demo fallback", () => {
    const empty = computeSurveyResponseAnalytics(SAMPLE_QUESTIONS, [SAMPLE_SUBMISSIONS[4]!]);
    expect(empty.validCount).toBe(0);
    expect(empty.completionRate).toBe(0);
    expect(empty.nps).toBeNull();
    expect(empty.hasSufficientData).toBe(false);
  });

  it("R1-09: computes choice option distributions with counts and percentages", () => {
    expect(analytics.choiceDistributions.q1?.pm?.count).toBe(3);
    expect(analytics.choiceDistributions.q1?.eng?.count).toBe(2);
  });

  it("R1-10: exportSurveyResponsesCsv excludes excluded rows and neutralizes spreadsheet formula injection", () => {
    const csv = exportSurveyResponsesCsv(SAMPLE_QUESTIONS, SAMPLE_SUBMISSIONS);
    expect(csv).not.toContain("spam");
    expect(csv).toContain("'=CMD|' /C calc'!A0");
  });

  it("R1-11: exportSurveyResponsesCsv escapes commas and double quotes per RFC 4180", () => {
    const csv = exportSurveyResponsesCsv(SAMPLE_QUESTIONS, [
      { id: "r9", analysis: "included", completed: true, durationSec: 50, answers: { q1: "pm", q2: 9, q3: 5, q4: 'Fast, "reliable" tool' } },
    ]);
    expect(csv).toContain('"Fast, ""reliable"" tool"');
  });
});

describe("Round 2 (11 issues): Survey Conditional Logic & Skip-Branch Graph Validator", () => {
  it("R2-01: detects direct self-reference loop in skip logic", () => {
    const res = validateSurveyLogicGraph([
      { id: "q1", title: "A", type: "single_choice", required: true, options: [{ id: "o1", label: "Yes" }], jumpRules: [{ whenOptionId: "o1", targetQuestionId: "q1" }] },
    ]);
    expect(res.issues.some((i) => i.code === "SELF_LOOP")).toBe(true);
  });

  it("R2-02: detects multi-node cycle in skip logic", () => {
    const res = validateSurveyLogicGraph([
      { id: "q1", title: "A", type: "single_choice", required: true, options: [{ id: "o1", label: "Go" }], jumpRules: [{ whenOptionId: "o1", targetQuestionId: "q2" }] },
      { id: "q2", title: "B", type: "single_choice", required: true, options: [{ id: "o2", label: "Back" }], jumpRules: [{ whenOptionId: "o2", targetQuestionId: "q1" }] },
    ]);
    expect(res.issues.some((i) => i.code === "CYCLE_DETECTED")).toBe(true);
  });

  it("R2-03: detects dangling targetQuestionId pointing to non-existent question", () => {
    const res = validateSurveyLogicGraph([
      { id: "q1", title: "A", type: "single_choice", required: true, options: [{ id: "o1", label: "Go" }], jumpRules: [{ whenOptionId: "o1", targetQuestionId: "q999" }] },
    ]);
    expect(res.issues.some((i) => i.code === "DANGLING_TARGET")).toBe(true);
  });

  it("R2-04: detects backward jump to an earlier question", () => {
    const res = validateSurveyLogicGraph([
      { id: "q1", title: "A", type: "text", required: false },
      { id: "q2", title: "B", type: "single_choice", required: true, options: [{ id: "o1", label: "Back" }], jumpRules: [{ whenOptionId: "o1", targetQuestionId: "q1" }] },
    ]);
    expect(res.issues.some((i) => i.code === "BACKWARD_JUMP")).toBe(true);
  });

  it("R2-05: detects duplicate option IDs within a single choice question", () => {
    const res = validateSurveyLogicGraph([
      { id: "q1", title: "A", type: "single_choice", required: true, options: [{ id: "dup", label: "One" }, { id: "dup", label: "Two" }] },
    ]);
    expect(res.issues.some((i) => i.code === "DUPLICATE_OPTION_ID")).toBe(true);
  });

  it("R2-06: detects jump rule referencing an unknown option ID", () => {
    const res = validateSurveyLogicGraph([
      { id: "q1", title: "A", type: "single_choice", required: true, options: [{ id: "o1", label: "Yes" }], jumpRules: [{ whenOptionId: "missing", targetQuestionId: "q2" }] },
      { id: "q2", title: "B", type: "text", required: false },
    ]);
    expect(res.issues.some((i) => i.code === "UNKNOWN_OPTION_REF")).toBe(true);
  });

  it("R2-07: detects choice question with fewer than 2 options", () => {
    const res = validateSurveyLogicGraph([
      { id: "q1", title: "A", type: "single_choice", required: true, options: [{ id: "o1", label: "Only" }] },
    ]);
    expect(res.issues.some((i) => i.code === "INSUFFICIENT_OPTIONS")).toBe(true);
  });

  it("R2-08: detects invalid scale bounds (min >= max)", () => {
    const res = validateSurveyLogicGraph([
      { id: "q1", title: "Rate", type: "scale", required: true, min: 5, max: 3 },
    ]);
    expect(res.issues.some((i) => i.code === "INVALID_SCALE_BOUNDS")).toBe(true);
  });

  it("R2-09: detects duplicate question IDs", () => {
    const res = validateSurveyLogicGraph([
      { id: "q1", title: "A", type: "text", required: false },
      { id: "q1", title: "B", type: "text", required: false },
    ]);
    expect(res.issues.some((i) => i.code === "DUPLICATE_QUESTION_ID")).toBe(true);
  });

  it("R2-10: detects unreachable question skipped unconditionally by all options of previous question", () => {
    const res = validateSurveyLogicGraph([
      {
        id: "q1", title: "Gate", type: "single_choice", required: true,
        options: [{ id: "a", label: "A" }, { id: "b", label: "B" }],
        jumpRules: [{ whenOptionId: "a", targetQuestionId: "q3" }, { whenOptionId: "b", targetQuestionId: "q3" }],
      },
      { id: "q2", title: "Dead", type: "text", required: false },
      { id: "q3", title: "End", type: "text", required: false },
    ]);
    expect(res.issues.some((i) => i.code === "UNREACHABLE_QUESTION" && i.questionId === "q2")).toBe(true);
  });

  it("R2-11: computes estimated respondent completion seconds and readiness score 0-100 for valid survey", () => {
    const res = validateSurveyLogicGraph(SAMPLE_QUESTIONS);
    expect(res.valid).toBe(true);
    expect(res.readinessScore).toBe(100);
    expect(res.estimatedSeconds).toBeGreaterThan(20);
  });
});

describe("Round 3 (11 issues): Survey Response Quality & Anti-Spam Guard", () => {
  const scaleQuestions: SurveyQuestionSpec[] = [
    { id: "s1", title: "Q1", type: "scale", required: true, min: 1, max: 5 },
    { id: "s2", title: "Q2", type: "scale", required: true, min: 1, max: 5 },
    { id: "s3", title: "Q3", type: "scale", required: true, min: 1, max: 5 },
    { id: "s4", title: "Q4", type: "scale", required: true, min: 1, max: 5 },
    { id: "t1", title: "Open comment", type: "text", required: false },
  ];

  it("R3-01: flags speeder response well below expected completion threshold", () => {
    const audit = auditSurveySubmissionQuality(scaleQuestions, {
      id: "x1", analysis: "included", completed: true, durationSec: 3, answers: { s1: 3, s2: 4, s3: 2, s4: 5, t1: "Good" },
    });
    expect(audit.flags).toContain("SPEEDER");
  });

  it("R3-02: flags straight-lining across >= 4 scale items with identical values", () => {
    const audit = auditSurveySubmissionQuality(scaleQuestions, {
      id: "x2", analysis: "included", completed: true, durationSec: 60, answers: { s1: 3, s2: 3, s3: 3, s4: 3, t1: "Fine" },
    });
    expect(audit.flags).toContain("STRAIGHT_LINING");
  });

  it("R3-03: flags gibberish / repeated-character open text", () => {
    const audit = auditSurveySubmissionQuality(scaleQuestions, {
      id: "x3", analysis: "included", completed: true, durationSec: 60, answers: { s1: 1, s2: 2, s3: 4, s4: 5, t1: "aaaaaaaaaaaaaaa" },
    });
    expect(audit.flags).toContain("GIBBERISH_TEXT");
  });

  it("R3-04: flags missing required answers on completed submission", () => {
    const audit = auditSurveySubmissionQuality(scaleQuestions, {
      id: "x4", analysis: "included", completed: true, durationSec: 60, answers: { s1: 1, s2: 2 },
    });
    expect(audit.flags).toContain("MISSING_REQUIRED");
  });

  it("R3-05: flags out-of-range scale values", () => {
    const audit = auditSurveySubmissionQuality(scaleQuestions, {
      id: "x5", analysis: "included", completed: true, durationSec: 60, answers: { s1: 99, s2: 2, s3: 3, s4: 4 },
    });
    expect(audit.flags).toContain("OUT_OF_RANGE");
  });

  it("R3-06: detects PII email/phone leak in anonymous survey open text", () => {
    const audit = auditSurveySubmissionQuality(scaleQuestions, {
      id: "x6", analysis: "included", completed: true, durationSec: 60, answers: { s1: 1, s2: 2, s3: 3, s4: 4, t1: "Contact me at alice@corp.com" },
    }, { anonymous: true });
    expect(audit.flags).toContain("ANONYMOUS_PII_DETECTED");
  });

  it("R3-07: detects duplicate response fingerprint against seen fingerprints", () => {
    const seen = new Set<string>();
    const sub: SurveySubmissionRecord = { id: "x7", analysis: "included", completed: true, durationSec: 55, answers: { s1: 1, s2: 2, s3: 4, s4: 5, t1: "Unique reply" } };
    const first = auditSurveySubmissionQuality(scaleQuestions, sub, { seenFingerprints: seen });
    const second = auditSurveySubmissionQuality(scaleQuestions, { ...sub, id: "x8" }, { seenFingerprints: seen });
    expect(first.flags).not.toContain("DUPLICATE_RESPONSE");
    expect(second.flags).toContain("DUPLICATE_RESPONSE");
  });

  it("R3-08: gives clean thoughtful submission qualityScore >= 90 and recommendExclude=false", () => {
    const audit = auditSurveySubmissionQuality(scaleQuestions, {
      id: "x9", analysis: "included", completed: true, durationSec: 75, answers: { s1: 4, s2: 5, s3: 3, s4: 4, t1: "Helpful workflow, export could be faster." },
    });
    expect(audit.qualityScore).toBeGreaterThanOrEqual(90);
    expect(audit.recommendExclude).toBe(false);
  });

  it("R3-09: recommends auto-exclusion when qualityScore drops below 50", () => {
    const audit = auditSurveySubmissionQuality(scaleQuestions, {
      id: "x10", analysis: "included", completed: true, durationSec: 2, answers: { s1: 5, s2: 5, s3: 5, s4: 5, t1: "asdfasdfasdfasdf" },
    });
    expect(audit.qualityScore).toBeLessThan(50);
    expect(audit.recommendExclude).toBe(true);
  });

  it("R3-10: ignores non-scale questions when checking straight-lining", () => {
    const audit = auditSurveySubmissionQuality(
      [{ id: "s1", title: "Q1", type: "scale", required: true, min: 1, max: 5 }, { id: "s2", title: "Q2", type: "scale", required: true, min: 1, max: 5 }],
      { id: "x11", analysis: "included", completed: true, durationSec: 40, answers: { s1: 4, s2: 4 } },
    );
    expect(audit.flags).not.toContain("STRAIGHT_LINING");
  });

  it("R3-11: flags negative or NaN duration as INVALID_DURATION", () => {
    const audit = auditSurveySubmissionQuality(scaleQuestions, {
      id: "x12", analysis: "included", completed: true, durationSec: -5, answers: { s1: 1, s2: 2, s3: 3, s4: 4 },
    });
    expect(audit.flags).toContain("INVALID_DURATION");
  });
});

describe("Round 4 (11 issues): Survey Cross-Tabulation, Segment Deltas & K-Anonymity", () => {
  const rows: SurveySubmissionRecord[] = [
    ...Array.from({ length: 8 }, (_, i) => ({ id: `pm-y-${i}`, analysis: "included" as const, completed: true, durationSec: 60, answers: { role: "pm", adopt: "yes" } })),
    ...Array.from({ length: 2 }, (_, i) => ({ id: `pm-n-${i}`, analysis: "included" as const, completed: true, durationSec: 60, answers: { role: "pm", adopt: "no" } })),
    ...Array.from({ length: 3 }, (_, i) => ({ id: `eng-y-${i}`, analysis: "included" as const, completed: true, durationSec: 60, answers: { role: "eng", adopt: "yes" } })),
    ...Array.from({ length: 7 }, (_, i) => ({ id: `eng-n-${i}`, analysis: "included" as const, completed: true, durationSec: 60, answers: { role: "eng", adopt: "no" } })),
    { id: "ex-1", analysis: "excluded", completed: true, durationSec: 5, answers: { role: "pm", adopt: "no" } },
  ];

  const ct = computeSurveyCrossTab(rows, "role", "adopt");

  it("R4-01: excludes analysis='excluded' rows from cross-tabulation", () => {
    expect(ct.totalCount).toBe(20);
  });

  it("R4-02: builds accurate row totals for each segment", () => {
    expect(ct.rowTotals.pm).toBe(10);
    expect(ct.rowTotals.eng).toBe(10);
  });

  it("R4-03: builds accurate column totals", () => {
    expect(ct.colTotals.yes).toBe(11);
    expect(ct.colTotals.no).toBe(9);
  });

  it("R4-04: computes exact cell counts", () => {
    expect(ct.cells.pm?.yes?.count).toBe(8);
    expect(ct.cells.eng?.no?.count).toBe(7);
  });

  it("R4-05: computes row percentages summing to 1.0", () => {
    expect(ct.cells.pm?.yes?.rowPct).toBeCloseTo(0.8, 2);
    expect(ct.cells.pm?.no?.rowPct).toBeCloseTo(0.2, 2);
  });

  it("R4-06: computes chi-square statistic and significance flag (p < 0.05)", () => {
    // 8/2 vs 3/7 => chi2 = 5.05 > 3.841 => significant
    expect(ct.chiSquare).toBeGreaterThan(3.84);
    expect(ct.significant).toBe(true);
  });

  it("R4-07: marks uniform distribution as not statistically significant", () => {
    const flat = computeSurveyCrossTab([
      ...Array.from({ length: 5 }, (_, i) => ({ id: `a1-${i}`, analysis: "included" as const, completed: true, durationSec: 40, answers: { role: "pm", adopt: "yes" } })),
      ...Array.from({ length: 5 }, (_, i) => ({ id: `a2-${i}`, analysis: "included" as const, completed: true, durationSec: 40, answers: { role: "pm", adopt: "no" } })),
      ...Array.from({ length: 5 }, (_, i) => ({ id: `b1-${i}`, analysis: "included" as const, completed: true, durationSec: 40, answers: { role: "eng", adopt: "yes" } })),
      ...Array.from({ length: 5 }, (_, i) => ({ id: `b2-${i}`, analysis: "included" as const, completed: true, durationSec: 40, answers: { role: "eng", adopt: "no" } })),
    ], "role", "adopt");
    expect(flat.chiSquare).toBeCloseTo(0, 4);
    expect(flat.significant).toBe(false);
  });

  it("R4-08: enforces k-anonymity cell suppression (k=5) when privacySuppression is enabled", () => {
    const priv = computeSurveyCrossTab(rows, "role", "adopt", { minCellSize: 5 });
    expect(priv.cells.pm?.yes?.suppressed).toBe(false);
    expect(priv.cells.pm?.no?.suppressed).toBe(true);
    expect(priv.cells.pm?.no?.displayCount).toBe("<5");
    expect(priv.cells.eng?.yes?.suppressed).toBe(true);
  });

  it("R4-09: computes max segment delta between highest and lowest row percentage for each column", () => {
    // yes: pm=0.8, eng=0.3 => delta = 0.5
    expect(ct.maxColumnDelta.yes).toBeCloseTo(0.5, 2);
  });

  it("R4-10: exports cross-tab as clean Markdown table", () => {
    expect(ct.markdownTable).toContain("| role \\ adopt | no | yes | Total |");
    expect(ct.markdownTable).toContain("80%");
  });

  it("R4-11: handles empty dataset without division by zero", () => {
    const empty = computeSurveyCrossTab([], "role", "adopt");
    expect(empty.totalCount).toBe(0);
    expect(empty.chiSquare).toBe(0);
    expect(empty.significant).toBe(false);
  });
});
