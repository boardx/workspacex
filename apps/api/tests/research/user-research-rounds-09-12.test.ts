/**
 * User Research 20-Round Test-First Suite — Rounds 9-12 (Insight Taxonomy Engine,
 * Multi-Source Evidence Triangulation & Confidence Scoring, RICE/ICE Opportunity
 * Prioritization, and Cross-Study Research Repository Search).
 *
 * 11 concrete test cases per round (44 total) — run RED first, then implemented to GREEN.
 */
import { describe, expect, it } from "vitest";
import {
  buildResearchTaxonomy,
  prioritizeResearchOpportunities,
  scoreInsightConfidence,
  searchResearchRepository,
  type ResearchHighlight,
  type ResearchOpportunityInput,
} from "../../src/domain/research/insight-synthesis";

const HIGHLIGHTS: ResearchHighlight[] = [
  { id: "h1", studyId: "st-1", studyType: "interview", title: "RBAC onboarding friction", quote: "Permission setup takes three hours for every new enterprise workspace.", tags: ["RBAC", "Onboarding ", "enterprise-security"], simulated: false, createdAt: "2026-12-10T00:00:00Z" },
  { id: "h2", studyId: "st-2", studyType: "survey", title: "Slow admin role config", quote: "62% of admins rated role setup below 3/5.", tags: ["rbac", "admin-ux"], simulated: false, createdAt: "2026-12-11T00:00:00Z" },
  { id: "h3", studyId: "st-3", studyType: "secondary", title: "Enterprise RBAC benchmark", quote: "Template-based RBAC reduces setup time by 70%.", tags: ["Access Control", "onboarding"], simulated: false, createdAt: "2026-12-12T00:00:00Z" },
  { id: "h4", studyId: "st-4", studyType: "interview", title: "中文搜索与引用体验", quote: "用户反馈在长报告中检索引用来源非常关键。", tags: ["引用核验", "搜索体验"], simulated: true, createdAt: "2026-12-13T00:00:00Z" },
];

describe("Round 9 (11 issues): Research Taxonomy, Alias Merging & Boolean Tag Filtering", () => {
  const tax = buildResearchTaxonomy(HIGHLIGHTS, { aliases: { "access control": "rbac" } });

  it("R9-01: normalizes tag case and trims surrounding whitespace", () => {
    expect(tax.tagFrequencies.rbac).toBeDefined();
    expect(tax.tagFrequencies.onboarding).toBe(2);
  });

  it("R9-02: merges configured tag aliases into canonical tag counts", () => {
    // h1 (RBAC) + h2 (rbac) + h3 (Access Control -> rbac) = 3
    expect(tax.tagFrequencies.rbac).toBe(3);
  });

  it("R9-03: builds tag co-occurrence matrix across highlights", () => {
    expect(tax.coOccurrence.rbac?.onboarding).toBe(2);
  });

  it("R9-04: ranks top tags by descending frequency with deterministic tie-breaking", () => {
    expect(tax.rankedTags[0]?.tag).toBe("rbac");
    expect(tax.rankedTags[0]?.count).toBe(3);
  });

  it("R9-05: supports boolean AND tag filtering", () => {
    const res = tax.filter({ allOf: ["rbac", "onboarding"] });
    expect(res.map((h) => h.id)).toEqual(["h1", "h3"]);
  });

  it("R9-06: supports boolean OR tag filtering", () => {
    const res = tax.filter({ anyOf: ["admin-ux", "引用核验"] });
    expect(res.map((h) => h.id)).toEqual(["h2", "h4"]);
  });

  it("R9-07: supports boolean NOT exclusion filtering", () => {
    const res = tax.filter({ allOf: ["rbac"], noneOf: ["admin-ux"] });
    expect(res.map((h) => h.id)).toEqual(["h1", "h3"]);
  });

  it("R9-08: preserves original highlight provenance while returning canonicalized tags", () => {
    expect(tax.normalizedHighlights.find((h) => h.id === "h3")?.studyId).toBe("st-3");
    expect(tax.normalizedHighlights.find((h) => h.id === "h3")?.tags).toContain("rbac");
  });

  it("R9-09: deduplicates duplicate tags on the same highlight after alias normalization", () => {
    const dupTax = buildResearchTaxonomy([
      { ...HIGHLIGHTS[0]!, tags: ["RBAC", "rbac", "Access Control"] },
    ], { aliases: { "access control": "rbac" } });
    expect(dupTax.normalizedHighlights[0]?.tags).toEqual(["rbac"]);
    expect(dupTax.tagFrequencies.rbac).toBe(1);
  });

  it("R9-10: prunes empty/whitespace-only tags", () => {
    const emptyTagTax = buildResearchTaxonomy([{ ...HIGHLIGHTS[0]!, tags: ["", "   ", "valid"] }]);
    expect(emptyTagTax.normalizedHighlights[0]?.tags).toEqual(["valid"]);
  });

  it("R9-11: computes uniqueTagCount and orphanTagCount (tags appearing only once)", () => {
    expect(tax.uniqueTagCount).toBe(6);
    expect(tax.orphanTags).toContain("admin-ux");
  });
});

describe("Round 10 (11 issues): Evidence Triangulation & Confidence Scoring", () => {
  it("R10-01: scores multi-method real evidence (interview + survey + secondary) as 'high' confidence", () => {
    const score = scoreInsightConfidence({
      evidence: [
        { sourceType: "interview", simulated: false, supports: true, ageDays: 5 },
        { sourceType: "survey", simulated: false, supports: true, ageDays: 4 },
        { sourceType: "secondary", simulated: false, supports: true, ageDays: 10 },
      ],
    });
    expect(score.tier).toBe("high");
    expect(score.triangulatedMethods).toBe(3);
    expect(score.score).toBeGreaterThanOrEqual(80);
  });

  it("R10-02: caps simulated-only evidence below 'high' confidence (never claims high on synthetic data alone)", () => {
    const score = scoreInsightConfidence({
      evidence: [
        { sourceType: "interview", simulated: true, supports: true, ageDays: 1 },
        { sourceType: "interview", simulated: true, supports: true, ageDays: 1 },
        { sourceType: "survey", simulated: true, supports: true, ageDays: 1 },
      ],
    });
    expect(score.tier).not.toBe("high");
    expect(score.simulatedOnlyCapApplied).toBe(true);
    expect(score.score).toBeLessThanOrEqual(65);
  });

  it("R10-03: returns 'insufficient' tier when evidence list is empty", () => {
    const score = scoreInsightConfidence({ evidence: [] });
    expect(score.tier).toBe("insufficient");
    expect(score.score).toBe(0);
  });

  it("R10-04: applies contradiction penalty when opposing evidence exists", () => {
    const clean = scoreInsightConfidence({
      evidence: [
        { sourceType: "interview", simulated: false, supports: true, ageDays: 5 },
        { sourceType: "survey", simulated: false, supports: true, ageDays: 5 },
      ],
    });
    const contested = scoreInsightConfidence({
      evidence: [
        { sourceType: "interview", simulated: false, supports: true, ageDays: 5 },
        { sourceType: "survey", simulated: false, supports: true, ageDays: 5 },
        { sourceType: "interview", simulated: false, supports: false, ageDays: 5 },
      ],
    });
    expect(contested.contradictionCount).toBe(1);
    expect(contested.score).toBeLessThan(clean.score);
  });

  it("R10-05: applies recency decay for stale evidence (> 180 days old)", () => {
    const fresh = scoreInsightConfidence({
      evidence: [{ sourceType: "interview", simulated: false, supports: true, ageDays: 10 }],
    });
    const stale = scoreInsightConfidence({
      evidence: [{ sourceType: "interview", simulated: false, supports: true, ageDays: 400 }],
    });
    expect(stale.score).toBeLessThan(fresh.score);
    expect(stale.staleEvidenceCount).toBe(1);
  });

  it("R10-06: rewards cross-method triangulation over same-method single-source repetition", () => {
    const singleMethod = scoreInsightConfidence({
      evidence: [
        { sourceType: "interview", simulated: false, supports: true, ageDays: 5 },
        { sourceType: "interview", simulated: false, supports: true, ageDays: 5 },
      ],
    });
    const multiMethod = scoreInsightConfidence({
      evidence: [
        { sourceType: "interview", simulated: false, supports: true, ageDays: 5 },
        { sourceType: "survey", simulated: false, supports: true, ageDays: 5 },
      ],
    });
    expect(multiMethod.score).toBeGreaterThan(singleMethod.score);
  });

  it("R10-07: computes realEvidenceRatio accurately", () => {
    const score = scoreInsightConfidence({
      evidence: [
        { sourceType: "interview", simulated: false, supports: true, ageDays: 3 },
        { sourceType: "interview", simulated: true, supports: true, ageDays: 3 },
      ],
    });
    expect(score.realEvidenceRatio).toBeCloseTo(0.5, 2);
  });

  it("R10-08: classifies single weak/stale evidence as 'low' confidence", () => {
    const score = scoreInsightConfidence({
      evidence: [{ sourceType: "secondary", simulated: false, supports: true, ageDays: 365 }],
    });
    expect(score.tier).toBe("low");
  });

  it("R10-09: classifies 2 real sources as 'medium' or 'high' confidence", () => {
    const score = scoreInsightConfidence({
      evidence: [
        { sourceType: "interview", simulated: false, supports: true, ageDays: 5 },
        { sourceType: "survey", simulated: false, supports: true, ageDays: 5 },
      ],
    });
    expect(["medium", "high"]).toContain(score.tier);
  });

  it("R10-10: handles all-contradicting evidence without negative score", () => {
    const score = scoreInsightConfidence({
      evidence: [
        { sourceType: "interview", simulated: false, supports: false, ageDays: 5 },
        { sourceType: "survey", simulated: false, supports: false, ageDays: 5 },
      ],
    });
    expect(score.score).toBeGreaterThanOrEqual(0);
    expect(score.tier).toBe("insufficient");
  });

  it("R10-11: includes transparent human-readable rationale reasons", () => {
    const score = scoreInsightConfidence({
      evidence: [{ sourceType: "interview", simulated: true, supports: true, ageDays: 2 }],
    });
    expect(score.reasons.length).toBeGreaterThan(0);
  });
});

describe("Round 11 (11 issues): Opportunity Solution Tree & RICE/ICE Prioritizer", () => {
  const opps: ResearchOpportunityInput[] = [
    { id: "opp-1", title: "RBAC Role Templates", reach: 500, impact: 3, confidence: 0.9, effort: 2, evidenceIds: ["h1", "h2", "h3"] },
    { id: "opp-2", title: "Dark Mode Theme", reach: 800, impact: 1, confidence: 0.5, effort: 4, evidenceIds: [] },
    { id: "opp-3", title: "Citation Hover Preview", reach: 400, impact: 2, confidence: 0.85, effort: 1, evidenceIds: ["h4"] },
  ];

  const ranked = prioritizeResearchOpportunities(opps);

  it("R11-01: computes exact RICE score = (reach * impact * confidence) / effort", () => {
    const opp1 = ranked.items.find((o) => o.id === "opp-1");
    expect(opp1?.riceScore).toBeCloseTo((500 * 3 * 0.9) / 2, 2); // 675
  });

  it("R11-02: ranks opportunities by descending RICE score", () => {
    expect(ranked.items.map((o) => o.id)).toEqual(["opp-3", "opp-1", "opp-2"]); // 680, 675, 100
  });

  it("R11-03: separates evidence-backed opportunities from assumption-only opportunities", () => {
    expect(ranked.evidenceBackedCount).toBe(2);
    expect(ranked.assumptionOnlyIds).toEqual(["opp-2"]);
  });

  it("R11-04: assigns quick-win quadrant for high-impact low-effort items", () => {
    expect(ranked.items.find((o) => o.id === "opp-3")?.quadrant).toBe("quick_win");
  });

  it("R11-05: guards against zero or negative effort without Infinity/NaN", () => {
    const safe = prioritizeResearchOpportunities([
      { id: "z", title: "Zero Effort", reach: 100, impact: 2, confidence: 0.8, effort: 0, evidenceIds: ["h1"] },
    ]);
    expect(Number.isFinite(safe.items[0]?.riceScore)).toBe(true);
  });

  it("R11-06: clamps confidence to [0, 1]", () => {
    const clamped = prioritizeResearchOpportunities([
      { id: "c", title: "Overconfident", reach: 100, impact: 2, confidence: 5, effort: 1, evidenceIds: ["h1"] },
    ]);
    expect(clamped.items[0]?.riceScore).toBe(200);
  });

  it("R11-07: deduplicates opportunities with identical normalized titles by keeping higher evidence count", () => {
    const dedup = prioritizeResearchOpportunities([
      { id: "a", title: "RBAC Templates", reach: 100, impact: 2, confidence: 0.8, effort: 2, evidenceIds: ["h1"] },
      { id: "b", title: "rbac templates", reach: 100, impact: 2, confidence: 0.8, effort: 2, evidenceIds: ["h1", "h2"] },
    ]);
    expect(dedup.items).toHaveLength(1);
    expect(dedup.items[0]?.id).toBe("b");
  });

  it("R11-08: detects dependency cycles among opportunities", () => {
    const cyclic = prioritizeResearchOpportunities([
      { id: "a", title: "A", reach: 10, impact: 1, confidence: 0.5, effort: 1, evidenceIds: [], dependsOn: ["b"] },
      { id: "b", title: "B", reach: 10, impact: 1, confidence: 0.5, effort: 1, evidenceIds: [], dependsOn: ["a"] },
    ]);
    expect(cyclic.hasDependencyCycle).toBe(true);
  });

  it("R11-09: computes ICE score alongside RICE", () => {
    expect(ranked.items[0]?.iceScore).toBeGreaterThan(0);
  });

  it("R11-10: exports prioritized backlog as Markdown table", () => {
    expect(ranked.markdownTable).toContain("Citation Hover Preview");
    expect(ranked.markdownTable).toContain("RBAC Role Templates");
  });

  it("R11-11: handles empty opportunity list cleanly", () => {
    const empty = prioritizeResearchOpportunities([]);
    expect(empty.items).toHaveLength(0);
    expect(empty.hasDependencyCycle).toBe(false);
  });
});

describe("Round 12 (11 issues): Cross-Study Research Repository Search & Faceting", () => {
  it("R12-01: ranks exact title matches higher than quote-only matches", () => {
    const res = searchResearchRepository(HIGHLIGHTS, { query: "RBAC" });
    expect(res.items[0]?.highlight.id).toBe("h1");
    expect(res.total).toBeGreaterThanOrEqual(2);
  });

  it("R12-02: supports CJK keyword search across Chinese quotes and tags", () => {
    const res = searchResearchRepository(HIGHLIGHTS, { query: "引用核验" });
    expect(res.items.map((i) => i.highlight.id)).toEqual(["h4"]);
  });

  it("R12-03: filters by studyType facet", () => {
    const res = searchResearchRepository(HIGHLIGHTS, { studyTypes: ["survey"] });
    expect(res.items.map((i) => i.highlight.id)).toEqual(["h2"]);
  });

  it("R12-04: filters out simulated highlights when excludeSimulated=true", () => {
    const res = searchResearchRepository(HIGHLIGHTS, { excludeSimulated: true });
    expect(res.items.some((i) => i.highlight.simulated)).toBe(false);
    expect(res.total).toBe(3);
  });

  it("R12-05: filters by tag facet (case-insensitive)", () => {
    const res = searchResearchRepository(HIGHLIGHTS, { tags: ["ONBOARDING"] });
    expect(res.items.map((i) => i.highlight.id).sort()).toEqual(["h1", "h3"]);
  });

  it("R12-06: filters by date range (since / until)", () => {
    const res = searchResearchRepository(HIGHLIGHTS, { since: "2026-12-12T00:00:00Z" });
    expect(res.items.map((i) => i.highlight.id).sort()).toEqual(["h3", "h4"]);
  });

  it("R12-07: paginates deterministically with limit and offset", () => {
    const page1 = searchResearchRepository(HIGHLIGHTS, { limit: 2, offset: 0 });
    const page2 = searchResearchRepository(HIGHLIGHTS, { limit: 2, offset: 2 });
    expect(page1.items).toHaveLength(2);
    expect(page2.items).toHaveLength(2);
    expect(page1.items[0]?.highlight.id).not.toBe(page2.items[0]?.highlight.id);
  });

  it("R12-08: returns facet counts by studyType across matched results", () => {
    const res = searchResearchRepository(HIGHLIGHTS, {});
    expect(res.facets.studyType.interview).toBe(2);
    expect(res.facets.studyType.survey).toBe(1);
    expect(res.facets.studyType.secondary).toBe(1);
  });

  it("R12-09: deduplicates highlights with identical studyId + normalized quote", () => {
    const dupRes = searchResearchRepository([
      ...HIGHLIGHTS,
      { ...HIGHLIGHTS[0]!, id: "h1-dup", quote: "Permission setup  takes three hours for every new enterprise workspace." },
    ], {});
    expect(dupRes.total).toBe(4);
  });

  it("R12-10: safely handles regex metacharacters in search query without throwing", () => {
    const res = searchResearchRepository(HIGHLIGHTS, { query: "3/5 (admin) [test]+" });
    expect(res.total).toBeGreaterThanOrEqual(0);
  });

  it("R12-11: returns empty result cleanly when no highlight matches", () => {
    const res = searchResearchRepository(HIGHLIGHTS, { query: "nonexistent_xyz_token_999" });
    expect(res.items).toHaveLength(0);
    expect(res.total).toBe(0);
  });
});
