/**
 * User Research 20-Round Test-First Suite — Rounds 5-8 (User Interview Guide Auditor,
 * Expert Panel Diversity & Material Boundaries, Transcript Evidence Quote Verifier,
 * and Cross-Expert Consensus & Contradiction Matrix).
 *
 * 11 concrete test cases per round (44 total) — run RED first, then implemented to GREEN.
 */
import { describe, expect, it } from "vitest";
import {
  analyzeExpertPanelCoverage,
  auditInterviewGuide,
  buildInterviewConsensusMatrix,
  verifyInterviewReportCitations,
} from "../../src/domain/interview/interview-research-quality";

describe("Round 5 (11 issues): Interview Guide & Question Quality Auditor", () => {
  it("R5-01: detects English leading questions ('Don't you think', 'Wouldn't you agree')", () => {
    const res = auditInterviewGuide([
      { id: "q1", phase: "core", text: "Don't you think our new onboarding flow is much easier?" },
    ]);
    expect(res.issues.some((i) => i.code === "LEADING_QUESTION" && i.questionId === "q1")).toBe(true);
  });

  it("R5-02: detects Chinese leading questions ('难道不觉得', '是不是更好')", () => {
    const res = auditInterviewGuide([
      { id: "q2", phase: "core", text: "你难道不觉得这个新功能是不是更好用？" },
    ]);
    expect(res.issues.some((i) => i.code === "LEADING_QUESTION" && i.questionId === "q2")).toBe(true);
  });

  it("R5-03: detects double-barreled questions combining two distinct questions", () => {
    const res = auditInterviewGuide([
      { id: "q3", phase: "core", text: "How do you evaluate pricing and how do you onboard new teammates?" },
    ]);
    expect(res.issues.some((i) => i.code === "DOUBLE_BARRELED")).toBe(true);
  });

  it("R5-04: flags high closed yes/no question ratio (> 40%)", () => {
    const res = auditInterviewGuide([
      { id: "q1", phase: "core", text: "Do you use spreadsheets?" },
      { id: "q2", phase: "core", text: "Is the dashboard slow?" },
      { id: "q3", phase: "core", text: "Have you tried export?" },
    ]);
    expect(res.closedQuestionRatio).toBeGreaterThan(0.4);
    expect(res.issues.some((i) => i.code === "HIGH_CLOSED_RATIO")).toBe(true);
  });

  it("R5-05: detects duplicate or near-duplicate questions across the guide", () => {
    const res = auditInterviewGuide([
      { id: "q1", phase: "core", text: "Walk me through the last time you exported a report." },
      { id: "q2", phase: "core", text: "Walk me through the last time you exported a report!" },
    ]);
    expect(res.issues.some((i) => i.code === "DUPLICATE_QUESTION")).toBe(true);
  });

  it("R5-06: flags missing warm-up phase when guide has >= 4 questions", () => {
    const res = auditInterviewGuide([
      { id: "q1", phase: "core", text: "Describe your daily workflow." },
      { id: "q2", phase: "core", text: "What blocks you most often?" },
      { id: "q3", phase: "core", text: "How do you share insights with leadership?" },
      { id: "q4", phase: "wrapup", text: "Anything else we should have asked?" },
    ]);
    expect(res.issues.some((i) => i.code === "MISSING_WARMUP")).toBe(true);
  });

  it("R5-07: flags missing wrap-up phase when guide has >= 4 questions", () => {
    const res = auditInterviewGuide([
      { id: "q1", phase: "warmup", text: "Tell me about your role." },
      { id: "q2", phase: "core", text: "Describe your workflow." },
      { id: "q3", phase: "core", text: "What slows you down?" },
      { id: "q4", phase: "core", text: "How do you verify sources?" },
    ]);
    expect(res.issues.some((i) => i.code === "MISSING_WRAPUP")).toBe(true);
  });

  it("R5-08: detects overly long/complex single questions (> 180 chars)", () => {
    const longQ = "Tell me in complete detail about " + "every single step of your quarterly procurement workflow ".repeat(5) + "?";
    const res = auditInterviewGuide([{ id: "q1", phase: "core", text: longQ }]);
    expect(res.issues.some((i) => i.code === "OVERLY_LONG_QUESTION")).toBe(true);
  });

  it("R5-09: estimates total interview duration in minutes based on question count & probes", () => {
    const res = auditInterviewGuide([
      { id: "q1", phase: "warmup", text: "Tell me about your role and team." },
      { id: "q2", phase: "core", text: "Walk me through your last research project.", probes: ["What surprised you?"] },
      { id: "q3", phase: "core", text: "Where did evidence verification break down?", probes: ["How did you fix it?"] },
      { id: "q4", phase: "wrapup", text: "What did we miss today?" },
    ]);
    expect(res.estimatedMinutes).toBeGreaterThanOrEqual(15);
    expect(res.estimatedMinutes).toBeLessThanOrEqual(45);
  });

  it("R5-10: provides actionable rewrite suggestion for leading questions", () => {
    const res = auditInterviewGuide([
      { id: "q1", phase: "core", text: "Wouldn't you agree that automated tagging saves hours?" },
    ]);
    const issue = res.issues.find((i) => i.code === "LEADING_QUESTION");
    expect(issue?.suggestion).toBeTruthy();
  });

  it("R5-11: gives well-balanced open-ended guide readinessScore >= 90", () => {
    const res = auditInterviewGuide([
      { id: "q1", phase: "warmup", text: "Tell me about your role and recent projects." },
      { id: "q2", phase: "core", text: "Walk me through the last time you synthesized user interviews.", probes: ["What took the longest?"] },
      { id: "q3", phase: "core", text: "How do stakeholders currently challenge your findings?", probes: ["Can you give an example?"] },
      { id: "q4", phase: "wrapup", text: "What else should we explore next?" },
    ]);
    expect(res.readinessScore).toBeGreaterThanOrEqual(90);
    expect(res.issues).toHaveLength(0);
  });
});

describe("Round 6 (11 issues): Expert Panel Diversity & Material Boundary Analyzer", () => {
  const experts = [
    { id: "e1", role: "VP Engineering", domain: "enterprise_saas", seniority: "executive" as const, simulated: true, materialSources: ["q3-architecture.md"] },
    { id: "e2", role: "Staff Security Architect", domain: "fintech", seniority: "senior" as const, simulated: true, materialSources: ["soc2-audit.pdf"] },
    { id: "e3", role: "Frontline Support Lead", domain: "enterprise_saas", seniority: "mid" as const, simulated: false, materialSources: [] },
  ];

  const report = analyzeExpertPanelCoverage(experts, ["enterprise_saas", "fintech", "healthcare"]);

  it("R6-01: computes simulated vs real expert counts and requires simulated disclosure when any expert is simulated", () => {
    expect(report.simulatedCount).toBe(2);
    expect(report.realCount).toBe(1);
    expect(report.requiresSimulatedDisclosure).toBe(true);
  });

  it("R6-02: identifies missing target domains as coverage gaps", () => {
    expect(report.missingDomains).toEqual(["healthcare"]);
  });

  it("R6-03: computes role diversity index (0..1)", () => {
    expect(report.roleDiversityScore).toBe(1);
  });

  it("R6-04: detects duplicate role personas in the panel", () => {
    const dup = analyzeExpertPanelCoverage([
      { id: "e1", role: "Product Manager", domain: "saas", seniority: "senior", simulated: true, materialSources: [] },
      { id: "e2", role: "product manager", domain: "saas", seniority: "senior", simulated: true, materialSources: [] },
    ], ["saas"]);
    expect(dup.duplicateRoles).toContain("product manager");
  });

  it("R6-05: computes seniority distribution accurately", () => {
    expect(report.seniorityCounts.executive).toBe(1);
    expect(report.seniorityCounts.senior).toBe(1);
    expect(report.seniorityCounts.mid).toBe(1);
  });

  it("R6-06: flags echo-chamber risk when all experts share identical domain and seniority", () => {
    const mono = analyzeExpertPanelCoverage([
      { id: "e1", role: "PM 1", domain: "saas", seniority: "senior", simulated: true, materialSources: [] },
      { id: "e2", role: "PM 2", domain: "saas", seniority: "senior", simulated: true, materialSources: [] },
    ], ["saas"]);
    expect(mono.echoChamberRisk).toBe(true);
  });

  it("R6-07: tracks material-grounded vs ungrounded simulated experts", () => {
    expect(report.materialGroundedCount).toBe(2);
  });

  it("R6-08: flags ungrounded simulated experts lacking material boundaries", () => {
    const ungrounded = analyzeExpertPanelCoverage([
      { id: "e1", role: "Analyst", domain: "finance", seniority: "mid", simulated: true, materialSources: [] },
    ], ["finance"]);
    expect(ungrounded.ungroundedSimulatedIds).toEqual(["e1"]);
  });

  it("R6-09: computes panel coverage score 0-100 reflecting domain & diversity coverage", () => {
    expect(report.coverageScore).toBeGreaterThanOrEqual(60);
    expect(report.coverageScore).toBeLessThanOrEqual(100);
  });

  it("R6-10: handles empty panel gracefully with coverageScore = 0", () => {
    const empty = analyzeExpertPanelCoverage([], ["saas"]);
    expect(empty.coverageScore).toBe(0);
    expect(empty.missingDomains).toEqual(["saas"]);
  });

  it("R6-11: sets requiresSimulatedDisclosure=false when all experts are real humans", () => {
    const realOnly = analyzeExpertPanelCoverage([
      { id: "e1", role: "CTO", domain: "saas", seniority: "executive", simulated: false, materialSources: [] },
    ], ["saas"]);
    expect(realOnly.requiresSimulatedDisclosure).toBe(false);
  });
});

describe("Round 7 (11 issues): Interview Transcript Evidence Grounding & Quote Verifier", () => {
  const answers = [
    { expertId: "e1", questionId: "q1", simulated: true, text: "Permission setup takes three hours for every new enterprise workspace." },
    { expertId: "e2", questionId: "q1", simulated: false, text: "Our compliance team requires immutable audit trails before rollout." },
  ];

  it("R7-01: passes exact verbatim quote matched to the right expert", () => {
    const res = verifyInterviewReportCitations({
      hasSimulatedNotice: true,
      findings: [
        { id: "f1", claim: "Permissions slow onboarding", citations: [{ expertId: "e1", quote: "Permission setup takes three hours" }] },
      ],
    }, answers);
    expect(res.valid).toBe(true);
    expect(res.verifiedQuoteCount).toBe(1);
  });

  it("R7-02: rejects fabricated quote not present in saved interview answers", () => {
    const res = verifyInterviewReportCitations({
      hasSimulatedNotice: true,
      findings: [
        { id: "f1", claim: "Pricing issue", citations: [{ expertId: "e1", quote: "Pricing is 50% too expensive" }] },
      ],
    }, answers);
    expect(res.valid).toBe(false);
    expect(res.issues.some((i) => i.code === "UNVERIFIED_QUOTE")).toBe(true);
  });

  it("R7-03: detects cross-expert misattribution (quote belongs to e2, cited as e1)", () => {
    const res = verifyInterviewReportCitations({
      hasSimulatedNotice: true,
      findings: [
        { id: "f1", claim: "Audit requirement", citations: [{ expertId: "e1", quote: "immutable audit trails before rollout" }] },
      ],
    }, answers);
    expect(res.issues.some((i) => i.code === "MISATTRIBUTED_EXPERT")).toBe(true);
  });

  it("R7-04: rejects unknown expertId anchor", () => {
    const res = verifyInterviewReportCitations({
      hasSimulatedNotice: true,
      findings: [
        { id: "f1", claim: "Claim", citations: [{ expertId: "e999", quote: "Permission setup" }] },
      ],
    }, answers);
    expect(res.issues.some((i) => i.code === "UNKNOWN_EXPERT_ANCHOR")).toBe(true);
  });

  it("R7-05: detects fabricated external URLs inside interview report claims", () => {
    const res = verifyInterviewReportCitations({
      hasSimulatedNotice: true,
      findings: [
        { id: "f1", claim: "See https://fake-gartner.example.com/report for details", citations: [{ expertId: "e1", quote: "Permission setup takes three hours" }] },
      ],
    }, answers);
    expect(res.issues.some((i) => i.code === "FABRICATED_URL")).toBe(true);
  });

  it("R7-06: flags unsupported finding with zero citations", () => {
    const res = verifyInterviewReportCitations({
      hasSimulatedNotice: true,
      findings: [{ id: "f1", claim: "Everyone wants dark mode", citations: [] }],
    }, answers);
    expect(res.issues.some((i) => i.code === "UNSUPPORTED_FINDING")).toBe(true);
  });

  it("R7-07: enforces simulated-evidence disclosure when any cited answer is simulated", () => {
    const res = verifyInterviewReportCitations({
      hasSimulatedNotice: false,
      findings: [
        { id: "f1", claim: "Permissions slow onboarding", citations: [{ expertId: "e1", quote: "Permission setup takes three hours" }] },
      ],
    }, answers);
    expect(res.issues.some((i) => i.code === "MISSING_SIMULATED_DISCLOSURE")).toBe(true);
  });

  it("R7-08: does not require simulated disclosure when all cited answers are real", () => {
    const res = verifyInterviewReportCitations({
      hasSimulatedNotice: false,
      findings: [
        { id: "f1", claim: "Audit trails required", citations: [{ expertId: "e2", quote: "immutable audit trails before rollout" }] },
      ],
    }, answers);
    expect(res.valid).toBe(true);
  });

  it("R7-09: computes quoteCoverageRate across findings", () => {
    const res = verifyInterviewReportCitations({
      hasSimulatedNotice: true,
      findings: [
        { id: "f1", claim: "C1", citations: [{ expertId: "e1", quote: "Permission setup takes three hours" }] },
        { id: "f2", claim: "C2", citations: [] },
      ],
    }, answers);
    expect(res.findingCoverageRate).toBeCloseTo(0.5, 2);
  });

  it("R7-10: ignores extra internal whitespace differences during verbatim quote matching", () => {
    const res = verifyInterviewReportCitations({
      hasSimulatedNotice: true,
      findings: [
        { id: "f1", claim: "C1", citations: [{ expertId: "e1", quote: "Permission   setup\ntakes three hours" }] },
      ],
    }, answers);
    expect(res.valid).toBe(true);
  });

  it("R7-11: rejects empty or overly short quotes (< 6 chars) as TRIVIAL_QUOTE", () => {
    const res = verifyInterviewReportCitations({
      hasSimulatedNotice: true,
      findings: [
        { id: "f1", claim: "C1", citations: [{ expertId: "e1", quote: "the" }] },
      ],
    }, answers);
    expect(res.issues.some((i) => i.code === "TRIVIAL_QUOTE")).toBe(true);
  });
});

describe("Round 8 (11 issues): Cross-Expert Consensus & Contradiction Matrix", () => {
  const matrix = buildInterviewConsensusMatrix(
    ["e1", "e2", "e3"],
    [
      { questionId: "q1", questionTitle: "RBAC Complexity", responses: [
        { expertId: "e1", stance: "agree", theme: "rbac", summary: "Too complex" },
        { expertId: "e2", stance: "agree", theme: "rbac", summary: "Needs templates" },
        { expertId: "e3", stance: "agree", theme: "rbac", summary: "Hard for admins" },
      ] },
      { questionId: "q2", questionTitle: "Self-Serve Pricing", responses: [
        { expertId: "e1", stance: "agree", theme: "pricing", summary: "Transparent tiers help" },
        { expertId: "e2", stance: "disagree", theme: "pricing", summary: "Enterprise needs custom quotes" },
        { expertId: "e3", stance: "neutral", theme: "pricing", summary: "Depends on seat count" },
      ] },
      { questionId: "q3", questionTitle: "Offline Mode", responses: [
        { expertId: "e1", stance: "agree", theme: "offline", summary: "Essential for field ops" },
      ] },
    ],
  );

  it("R8-01: classifies unanimous agreement as 'consensus'", () => {
    expect(matrix.rows.find((r) => r.questionId === "q1")?.classification).toBe("consensus");
  });

  it("R8-02: classifies opposing stances (agree + disagree) as 'contested'", () => {
    expect(matrix.rows.find((r) => r.questionId === "q2")?.classification).toBe("contested");
  });

  it("R8-03: classifies low-response question (< 50% experts) as 'insufficient'", () => {
    expect(matrix.rows.find((r) => r.questionId === "q3")?.classification).toBe("insufficient");
  });

  it("R8-04: preserves minority/dissenting viewpoints explicitly on contested rows", () => {
    const q2 = matrix.rows.find((r) => r.questionId === "q2");
    expect(q2?.dissentingViews.length).toBeGreaterThan(0);
    expect(q2?.dissentingViews[0]?.expertId).toBe("e2");
  });

  it("R8-05: computes overall expert completion rate across questions", () => {
    // 3 + 3 + 1 = 7 out of 9 slots
    expect(matrix.overallCompletionRate).toBeCloseTo(7 / 9, 2);
  });

  it("R8-06: tracks skipped experts per question", () => {
    expect(matrix.rows.find((r) => r.questionId === "q3")?.missingExpertIds).toEqual(["e2", "e3"]);
  });

  it("R8-07: computes agreement score (0..1) per question", () => {
    expect(matrix.rows.find((r) => r.questionId === "q1")?.agreementScore).toBe(1);
    expect(matrix.rows.find((r) => r.questionId === "q2")?.agreementScore).toBeLessThan(0.5);
  });

  it("R8-08: aggregates theme frequency counts across all expert responses", () => {
    expect(matrix.themeFrequency.rbac).toBe(3);
    expect(matrix.themeFrequency.pricing).toBe(3);
    expect(matrix.themeFrequency.offline).toBe(1);
  });

  it("R8-09: summarizes consensusCount, contestedCount, and insufficientCount", () => {
    expect(matrix.consensusCount).toBe(1);
    expect(matrix.contestedCount).toBe(1);
    expect(matrix.insufficientCount).toBe(1);
  });

  it("R8-10: exports clean Markdown consensus matrix", () => {
    expect(matrix.markdownTable).toContain("RBAC Complexity");
    expect(matrix.markdownTable).toContain("consensus");
    expect(matrix.markdownTable).toContain("contested");
  });

  it("R8-11: handles empty expert/question lists without NaN", () => {
    const empty = buildInterviewConsensusMatrix([], []);
    expect(empty.overallCompletionRate).toBe(0);
    expect(empty.rows).toHaveLength(0);
  });
});
