import { describe, expect, it } from "vitest";
import {
  computeDescriptiveStats,
  computeNpsMetrics,
  computeCsatCesMetrics,
  computeRankingBorda,
  computeCrosstab,
  analyzeOpenTextResponses,
  computeDropOffFunnel,
  exportResponsesToCsv,
  exportSurveyReportMarkdown,
  type SurveyResponseRecord,
} from "../../src/domain/survey/survey-analytics-engine";

const sampleResponses: SurveyResponseRecord[] = [
  { id: "r1", analysis: "included", completed: true, durationSeconds: 90, answers: { plan: "Pro", nps: 10, csat: 5, ces: 5, rank: ["UX", "Speed", "Price"], feedback: "Great fast interface and helpful charts" }, meta: { email: "a@acme.io" } },
  { id: "r2", analysis: "included", completed: true, durationSeconds: 110, answers: { plan: "Pro", nps: 9, csat: 4, ces: 4, rank: ["Speed", "UX", "Price"], feedback: "Love the speed, great analytics" }, meta: { email: "b@acme.io" } },
  { id: "r3", analysis: "included", completed: true, durationSeconds: 130, answers: { plan: "Free", nps: 7, csat: 3, ces: 3, rank: ["Price", "UX", "Speed"], feedback: "Okay experience but slow export" }, meta: { email: "c@acme.io" } },
  { id: "r4", analysis: "included", completed: true, durationSeconds: 80, answers: { plan: "Free", nps: 4, csat: 2, ces: 2, rank: ["Price", "Speed", "UX"], feedback: "Buggy and frustrating slow load" }, meta: { email: "d@acme.io" } },
  { id: "r5", analysis: "excluded", completed: true, durationSeconds: 4, answers: { plan: "Free", nps: 0, csat: 1, ces: 1, rank: ["Price", "Speed", "UX"], feedback: "spam spam" }, meta: { email: "bot@spam.io" } },
  { id: "r6", analysis: "included", completed: false, durationSeconds: 20, answers: { plan: "Pro" } },
];

describe("Round 11 (11 issues): Descriptive Statistics & Excluded-Response Hygiene", () => {
  it("R11-01: strictly excludes analysis='excluded' responses from numeric mean", () => {
    const stats = computeDescriptiveStats(sampleResponses, "nps");
    expect(stats.validCount).toBe(4);
    expect(stats.mean).toBe(7.5); // (10+9+7+4)/4 = 7.5
  });

  it("R11-02: strictly excludes incomplete responses by default", () => {
    const stats = computeDescriptiveStats(sampleResponses, "plan");
    expect(stats.validCount).toBe(4);
  });

  it("R11-03: computes exact median for even and odd sample sizes", () => {
    const stats = computeDescriptiveStats(sampleResponses, "nps");
    expect(stats.median).toBe(8); // median of [4, 7, 9, 10]
  });

  it("R11-04: computes population standard deviation accurately", () => {
    const stats = computeDescriptiveStats(sampleResponses, "nps");
    expect(stats.stdDev).toBeCloseTo(2.29, 2);
  });

  it("R11-05: computes p90 percentile cleanly", () => {
    const stats = computeDescriptiveStats(sampleResponses, "nps");
    expect(stats.p90).toBe(10);
  });

  it("R11-06: computes categorical frequency distribution and percentages summing to 100%", () => {
    const stats = computeDescriptiveStats(sampleResponses, "plan");
    expect(stats.distribution["Pro"]).toEqual({ count: 2, pct: 50 });
    expect(stats.distribution["Free"]).toEqual({ count: 2, pct: 50 });
  });

  it("R11-07: returns empty zero-sample state cleanly without NaN when no valid answers exist", () => {
    const stats = computeDescriptiveStats([sampleResponses[4]!], "nps");
    expect(stats.validCount).toBe(0);
    expect(stats.mean).toBeNull();
    expect(stats.median).toBeNull();
    expect(stats.hasData).toBe(false);
  });

  it("R11-08: tracks excludedCount transparently for audit banner", () => {
    const stats = computeDescriptiveStats(sampleResponses, "nps");
    expect(stats.excludedCount).toBe(1);
  });

  it("R11-09: computes min and max values for numeric questions", () => {
    const stats = computeDescriptiveStats(sampleResponses, "nps");
    expect(stats.min).toBe(4);
    expect(stats.max).toBe(10);
  });

  it("R11-10: handles multi-choice array answers in frequency distribution", () => {
    const multiRes: SurveyResponseRecord[] = [
      { id: "m1", analysis: "included", completed: true, durationSeconds: 30, answers: { tags: ["A", "B"] } },
      { id: "m2", analysis: "included", completed: true, durationSeconds: 30, answers: { tags: ["A", "C"] } },
    ];
    const stats = computeDescriptiveStats(multiRes, "tags");
    expect(stats.distribution["A"]?.count).toBe(2);
    expect(stats.distribution["A"]?.pct).toBe(100); // 2 of 2 respondents selected A
  });

  it("R11-11: computes mode (most frequent category or score)", () => {
    const res: SurveyResponseRecord[] = [
      { id: "a", analysis: "included", completed: true, durationSeconds: 30, answers: { x: "Pro" } },
      { id: "b", analysis: "included", completed: true, durationSeconds: 30, answers: { x: "Pro" } },
      { id: "c", analysis: "included", completed: true, durationSeconds: 30, answers: { x: "Free" } },
    ];
    expect(computeDescriptiveStats(res, "x").mode).toBe("Pro");
  });
});

describe("Round 12 (11 issues): NPS, CSAT, CES & Ranking Borda Aggregators", () => {
  it("R12-01: computes NPS score = %Promoters(9-10) - %Detractors(0-6)", () => {
    // Valid NPS: [10, 9, 7, 4] -> 2 promoters (50%), 1 passive (25%), 1 detractor (25%) -> NPS = +25
    const nps = computeNpsMetrics(sampleResponses, "nps");
    expect(nps.score).toBe(25);
    expect(nps.promoters).toBe(2);
    expect(nps.passives).toBe(1);
    expect(nps.detractors).toBe(1);
  });

  it("R12-02: ignores excluded responses in NPS calculation", () => {
    const nps = computeNpsMetrics(sampleResponses, "nps");
    expect(nps.totalValid).toBe(4);
  });

  it("R12-03: returns score=null when zero valid NPS responses exist", () => {
    const nps = computeNpsMetrics([], "nps");
    expect(nps.score).toBeNull();
    expect(nps.totalValid).toBe(0);
  });

  it("R12-04: clamps/ignores out-of-range NPS values (< 0 or > 10)", () => {
    const bad: SurveyResponseRecord[] = [
      { id: "x1", analysis: "included", completed: true, durationSeconds: 20, answers: { nps: 10 } },
      { id: "x2", analysis: "included", completed: true, durationSeconds: 20, answers: { nps: 99 } },
    ];
    const nps = computeNpsMetrics(bad, "nps");
    expect(nps.totalValid).toBe(1);
    expect(nps.score).toBe(100);
  });

  it("R12-05: computes CSAT Top-2-Box percentage (scores 4 & 5 on 5-point scale)", () => {
    // Valid CSAT: [5, 4, 3, 2] -> 2/4 = 50%
    const csat = computeCsatCesMetrics(sampleResponses, "csat", { scaleMax: 5 });
    expect(csat.topTwoBoxPct).toBe(50);
    expect(csat.mean).toBe(3.5);
  });

  it("R12-06: computes CES effortless percentage on 5-point scale", () => {
    const ces = computeCsatCesMetrics(sampleResponses, "ces", { scaleMax: 5 });
    expect(ces.topTwoBoxPct).toBe(50);
    expect(ces.validCount).toBe(4);
  });

  it("R12-07: computes ranking mean rank and first-choice share accurately", () => {
    const ranking = computeRankingBorda(sampleResponses, "rank");
    const price = ranking.find((r) => r.option === "Price")!;
    expect(price.firstChoicePct).toBe(50); // r3 and r4 ranked Price #1
  });

  it("R12-08: assigns Borda points (higher is better) and orders descending by Borda score", () => {
    const ranking = computeRankingBorda(sampleResponses, "rank");
    expect(ranking.length).toBe(3);
    expect(ranking[0]!.bordaScore).toBeGreaterThanOrEqual(ranking[1]!.bordaScore);
  });

  it("R12-09: preserves tied rank positions when two options have identical mean rank", () => {
    const tied: SurveyResponseRecord[] = [
      { id: "t1", analysis: "included", completed: true, durationSeconds: 20, answers: { rank: ["A", "B"] } },
      { id: "t2", analysis: "included", completed: true, durationSeconds: 20, answers: { rank: ["B", "A"] } },
    ];
    const ranking = computeRankingBorda(tied, "rank");
    expect(ranking[0]!.meanRank).toBe(ranking[1]!.meanRank);
    expect(ranking[0]!.rankPosition).toBe(1);
    expect(ranking[1]!.rankPosition).toBe(1);
  });

  it("R12-10: handles empty ranking set gracefully", () => {
    expect(computeRankingBorda([], "rank")).toEqual([]);
  });

  it("R12-11: computes promoterPct, passivePct, detractorPct summing to 100%", () => {
    const nps = computeNpsMetrics(sampleResponses, "nps");
    expect(nps.promoterPct + nps.passivePct + nps.detractorPct).toBe(100);
  });
});

describe("Round 13 (11 issues): Crosstabulation, k-Anonymity Suppression & Chi-Square", () => {
  const bigCohort: SurveyResponseRecord[] = [
    ...Array.from({ length: 20 }, (_, i) => ({ id: `p${i}`, analysis: "included" as const, completed: true, durationSeconds: 40, answers: { plan: "Pro", satisfied: "Yes" } })),
    ...Array.from({ length: 5 }, (_, i) => ({ id: `pn${i}`, analysis: "included" as const, completed: true, durationSeconds: 40, answers: { plan: "Pro", satisfied: "No" } })),
    ...Array.from({ length: 6 }, (_, i) => ({ id: `f${i}`, analysis: "included" as const, completed: true, durationSeconds: 40, answers: { plan: "Free", satisfied: "Yes" } })),
    ...Array.from({ length: 19 }, (_, i) => ({ id: `fn${i}`, analysis: "included" as const, completed: true, durationSeconds: 40, answers: { plan: "Free", satisfied: "No" } })),
  ];

  it("R13-01: builds 2D contingency table with exact cell counts", () => {
    const ct = computeCrosstab(bigCohort, "plan", "satisfied");
    expect(ct.cells["Pro"]?.["Yes"]?.count).toBe(20);
    expect(ct.cells["Free"]?.["No"]?.count).toBe(19);
  });

  it("R13-02: computes row percentages summing to 100% per banner row", () => {
    const ct = computeCrosstab(bigCohort, "plan", "satisfied");
    expect(ct.cells["Pro"]?.["Yes"]?.rowPct).toBe(80);
    expect(ct.cells["Pro"]?.["No"]?.rowPct).toBe(20);
  });

  it("R13-03: computes column totals and grand total accurately", () => {
    const ct = computeCrosstab(bigCohort, "plan", "satisfied");
    expect(ct.grandTotal).toBe(50);
    expect(ct.rowTotals["Pro"]).toBe(25);
    expect(ct.colTotals["Yes"]).toBe(26);
  });

  it("R13-04: computes Pearson Chi-Square statistic & flags statistically significant association (p < 0.01)", () => {
    const ct = computeCrosstab(bigCohort, "plan", "satisfied");
    expect(ct.chiSquare).toBeGreaterThan(10);
    expect(ct.significant).toBe(true);
  });

  it("R13-05: reports non-significant Chi-Square for balanced independent distribution", () => {
    const flat: SurveyResponseRecord[] = [
      ...Array.from({ length: 10 }, (_, i) => ({ id: `a${i}`, analysis: "included" as const, completed: true, durationSeconds: 30, answers: { g: "A", r: "Y" } })),
      ...Array.from({ length: 10 }, (_, i) => ({ id: `b${i}`, analysis: "included" as const, completed: true, durationSeconds: 30, answers: { g: "A", r: "N" } })),
      ...Array.from({ length: 10 }, (_, i) => ({ id: `c${i}`, analysis: "included" as const, completed: true, durationSeconds: 30, answers: { g: "B", r: "Y" } })),
      ...Array.from({ length: 10 }, (_, i) => ({ id: `d${i}`, analysis: "included" as const, completed: true, durationSeconds: 30, answers: { g: "B", r: "N" } })),
    ];
    const ct = computeCrosstab(flat, "g", "r");
    expect(ct.chiSquare).toBe(0);
    expect(ct.significant).toBe(false);
  });

  it("R13-06: suppresses small cells (< minCellCount=5) for k-anonymity privacy", () => {
    const ct = computeCrosstab(sampleResponses, "plan", "nps", { minCellCount: 5 });
    const allCells = Object.values(ct.cells).flatMap((row) => Object.values(row));
    expect(allCells.every((c) => c.suppressed)).toBe(true);
  });

  it("R13-07: leaves cells unsuppressed when minCellCount=0", () => {
    const ct = computeCrosstab(sampleResponses, "plan", "nps", { minCellCount: 0 });
    expect(ct.cells["Pro"]?.["10"]?.suppressed).toBe(false);
  });

  it("R13-08: excludes analysis='excluded' rows from crosstab", () => {
    const ct = computeCrosstab(sampleResponses, "plan", "nps", { minCellCount: 0 });
    expect(ct.grandTotal).toBe(4);
  });

  it("R13-09: computes degrees of freedom = (rows - 1) * (cols - 1)", () => {
    const ct = computeCrosstab(bigCohort, "plan", "satisfied");
    expect(ct.degreesOfFreedom).toBe(1);
  });

  it("R13-10: handles empty dataset without division-by-zero or NaN", () => {
    const ct = computeCrosstab([], "plan", "satisfied");
    expect(ct.grandTotal).toBe(0);
    expect(ct.chiSquare).toBe(0);
  });

  it("R13-11: supports multi-choice array expansion on row dimension", () => {
    const multi: SurveyResponseRecord[] = [
      { id: "m1", analysis: "included", completed: true, durationSeconds: 30, answers: { ch: ["Email", "Slack"], ok: "Yes" } },
      { id: "m2", analysis: "included", completed: true, durationSeconds: 30, answers: { ch: ["Slack"], ok: "No" } },
    ];
    const ct = computeCrosstab(multi, "ch", "ok", { minCellCount: 0 });
    expect(ct.rowTotals["Slack"]).toBe(2);
    expect(ct.rowTotals["Email"]).toBe(1);
  });
});

describe("Round 14 (11 issues): Open-Text Sentiment, Keyword Coding & Drop-Off Funnel", () => {
  it("R14-01: classifies positive vs negative vs neutral open-text sentiment buckets", () => {
    const text = analyzeOpenTextResponses(sampleResponses, "feedback");
    expect(text.sentiment.positive).toBeGreaterThanOrEqual(2);
    expect(text.sentiment.negative).toBeGreaterThanOrEqual(1);
  });

  it("R14-02: excludes analysis='excluded' spam text from keyword counts", () => {
    const text = analyzeOpenTextResponses(sampleResponses, "feedback");
    expect(text.topKeywords.some((k) => k.term === "spam")).toBe(false);
  });

  it("R14-03: filters English stopwords ('the', 'and', 'but') from top keywords", () => {
    const text = analyzeOpenTextResponses(sampleResponses, "feedback");
    expect(text.topKeywords.some((k) => ["the", "and", "but"].includes(k.term))).toBe(false);
  });

  it("R14-04: extracts repeated domain keywords ('great', 'slow') ranked by frequency", () => {
    const text = analyzeOpenTextResponses(sampleResponses, "feedback");
    expect(text.topKeywords.some((k) => k.term === "great" && k.count === 2)).toBe(true);
    expect(text.topKeywords.some((k) => k.term === "slow" && k.count === 2)).toBe(true);
  });

  it("R14-05: supports CJK sentiment and phrase extraction", () => {
    const cjk: SurveyResponseRecord[] = [
      { id: "c1", analysis: "included", completed: true, durationSeconds: 40, answers: { fb: "体验非常好，导出清晰快捷" } },
      { id: "c2", analysis: "included", completed: true, durationSeconds: 40, answers: { fb: "加载太慢，卡顿严重" } },
    ];
    const text = analyzeOpenTextResponses(cjk, "fb");
    expect(text.sentiment.positive).toBe(1);
    expect(text.sentiment.negative).toBe(1);
  });

  it("R14-06: computes drop-off funnel per question including partial sessions", () => {
    const funnel = computeDropOffFunnel(sampleResponses, ["plan", "nps", "csat", "feedback"]);
    expect(funnel.steps[0]!.answeredCount).toBe(5); // r1..r4 + r6 (r5 excluded)
    expect(funnel.steps[1]!.answeredCount).toBe(4); // r6 dropped after plan
  });

  it("R14-07: identifies highest drop-off bottleneck question accurately", () => {
    const funnel = computeDropOffFunnel(sampleResponses, ["plan", "nps", "csat"]);
    expect(funnel.bottleneckQuestionId).toBe("nps");
  });

  it("R14-08: calculates overall completion rate percentage", () => {
    const funnel = computeDropOffFunnel(sampleResponses, ["plan", "nps"]);
    expect(funnel.completionRatePct).toBe(80); // 4 completed of 5 included sessions
  });

  it("R14-09: computes median completion duration in seconds", () => {
    const funnel = computeDropOffFunnel(sampleResponses, ["plan", "nps"]);
    expect(funnel.medianDurationSeconds).toBe(100); // median of [80, 90, 110, 130]
  });

  it("R14-10: handles empty question list in funnel without throwing", () => {
    const funnel = computeDropOffFunnel(sampleResponses, []);
    expect(funnel.steps).toEqual([]);
    expect(funnel.bottleneckQuestionId).toBeNull();
  });

  it("R14-11: returns zero-text summary cleanly when no open-text answers exist", () => {
    const text = analyzeOpenTextResponses([], "feedback");
    expect(text.totalTexts).toBe(0);
    expect(text.topKeywords).toEqual([]);
  });
});

describe("Round 15 (11 issues): Multi-Format Formula-Safe CSV & Executive Markdown Export", () => {
  it("R15-01: prepends UTF-8 BOM (\\uFEFF) to CSV for Excel CJK compatibility", () => {
    const csv = exportResponsesToCsv(sampleResponses, ["plan", "nps"]);
    expect(csv.startsWith("\uFEFF")).toBe(true);
  });

  it("R15-02: neutralizes CSV formula injection (=, +, -, @) by prefixing single quote", () => {
    const malicious: SurveyResponseRecord[] = [
      { id: "x1", analysis: "included", completed: true, durationSeconds: 20, answers: { fb: "=CMD|' /C calc'!A0", note: "+1234", tag: "@SUM(A1:A2)" } },
    ];
    const csv = exportResponsesToCsv(malicious, ["fb", "note", "tag"]);
    expect(csv).toContain("'=CMD");
    expect(csv).toContain("'+1234");
    expect(csv).toContain("'@SUM");
  });

  it("R15-03: escapes embedded commas, quotes, and newlines per RFC 4180", () => {
    const tricky: SurveyResponseRecord[] = [
      { id: "q1", analysis: "included", completed: true, durationSeconds: 20, answers: { fb: 'Hello, "world"\nline2' } },
    ];
    const csv = exportResponsesToCsv(tricky, ["fb"]);
    expect(csv).toContain('"Hello, ""world""\nline2"');
  });

  it("R15-04: excludes analysis='excluded' rows from default CSV export", () => {
    const csv = exportResponsesToCsv(sampleResponses, ["plan", "nps"]);
    expect(csv).not.toContain("bot@spam.io");
    expect(csv).not.toContain("r5");
  });

  it("R15-05: supports includeExcluded=true option for full audit CSV export", () => {
    const csv = exportResponsesToCsv(sampleResponses, ["plan", "nps"], { includeExcluded: true });
    expect(csv).toContain("r5");
  });

  it("R15-06: redacts respondent email/PII when redactPii=true", () => {
    const csv = exportResponsesToCsv(sampleResponses, ["plan"], { includeEmail: true, redactPii: true });
    expect(csv).not.toContain("a@acme.io");
    expect(csv).toContain("[REDACTED]");
  });

  it("R15-07: serializes array answers with semicolon separator cleanly", () => {
    const csv = exportResponsesToCsv(sampleResponses, ["rank"]);
    expect(csv).toContain("UX; Speed; Price");
  });

  it("R15-08: generates executive Markdown report with title, valid sample size & excluded count", () => {
    const md = exportSurveyReportMarkdown({ title: "Q4 Product Satisfaction", responses: sampleResponses, npsQuestionId: "nps", questionIds: ["plan", "nps", "feedback"] });
    expect(md).toContain("# Q4 Product Satisfaction");
    expect(md).toContain("4");
    expect(md).toContain("NPS");
  });

  it("R15-09: includes explicit 'No valid responses' notice in Markdown report when sample is empty", () => {
    const md = exportSurveyReportMarkdown({ title: "Empty Survey", responses: [], questionIds: ["plan"] });
    expect(md).toContain("No valid responses");
  });

  it("R15-10: handles empty response set in CSV by emitting header row only", () => {
    const csv = exportResponsesToCsv([], ["plan", "nps"]);
    const lines = csv.replace(/^\uFEFF/, "").trim().split("\n");
    expect(lines).toHaveLength(1);
    expect(lines[0]).toContain("plan,nps");
  });

  it("R15-11: includes completion funnel summary section in executive Markdown report", () => {
    const md = exportSurveyReportMarkdown({ title: "Funnel Report", responses: sampleResponses, questionIds: ["plan", "nps"] });
    expect(md).toContain("Completion Rate");
    expect(md).toContain("80%");
  });
});
