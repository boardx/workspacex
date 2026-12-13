import { describe, expect, it } from "vitest";
import {
  aggregateProjectEvidenceChain,
  buildOrgBrainContextPack,
  detectEvidenceContradictionsAndStaleness,
  prepareKnowledgeReflowBundle,
  verifyCopilotRecommendationGrounding,
  type ConsultingEvidenceItem,
  type OrgBrainClaimNode,
} from "../../src/domain/project/consulting-org-brain-bridge";

const evidenceItems: ConsultingEvidenceItem[] = [
  { id: "ev-1", orgId: "org-1", projectId: "p1", sourceCapability: "deep_research", topic: "automation_roi", stance: "supports", confidence: 0.9, summary: "Industry benchmark shows 32% ticket deflection with AI agents.", capturedAtIso: "2026-12-01T00:00:00Z" },
  { id: "ev-2", orgId: "org-1", projectId: "p1", sourceCapability: "interview", topic: "automation_roi", stance: "contradicts", confidence: 0.85, summary: "VP Ops warned legacy ERP lacks APIs, delaying deflection.", capturedAtIso: "2026-12-05T00:00:00Z" },
  { id: "ev-3", orgId: "org-1", projectId: "p1", sourceCapability: "survey", topic: "adoption_readiness", stance: "supports", confidence: 0.8, summary: "78% of frontline staff want AI copilot training.", capturedAtIso: "2026-12-10T00:00:00Z" },
  { id: "ev-old", orgId: "org-1", projectId: "p1", sourceCapability: "transcription", topic: "legacy_erp", stance: "neutral", confidence: 0.6, summary: "2025 ERP upgrade timeline notes.", capturedAtIso: "2026-06-01T00:00:00Z" },
  { id: "ev-other-org", orgId: "org-2", projectId: "p1", sourceCapability: "survey", topic: "adoption_readiness", stance: "supports", confidence: 0.99, summary: "Cross-tenant leak test", capturedAtIso: "2026-12-12T00:00:00Z" },
];

describe("Round 6 (11 issues): Multi-Source Evidence Aggregator & Provenance Chain", () => {
  it("R06-01: filters evidence strictly by orgId and projectId (zero cross-tenant leakage)", () => {
    const chain = aggregateProjectEvidenceChain(evidenceItems, { orgId: "org-1", projectId: "p1" });
    expect(chain.totalItems).toBe(4);
    expect(chain.items.some((e) => e.id === "ev-other-org")).toBe(false);
  });

  it("R06-02: groups evidence counts accurately by sourceCapability", () => {
    const chain = aggregateProjectEvidenceChain(evidenceItems, { orgId: "org-1", projectId: "p1" });
    expect(chain.countsByCapability.deep_research).toBe(1);
    expect(chain.countsByCapability.interview).toBe(1);
    expect(chain.countsByCapability.survey).toBe(1);
    expect(chain.countsByCapability.transcription).toBe(1);
  });

  it("R06-03: groups evidence by topic for triangulation review", () => {
    const chain = aggregateProjectEvidenceChain(evidenceItems, { orgId: "org-1", projectId: "p1" });
    expect(chain.byTopic["automation_roi"]).toHaveLength(2);
  });

  it("R06-04: computes triangulationScore (distinct capabilities per topic)", () => {
    const chain = aggregateProjectEvidenceChain(evidenceItems, { orgId: "org-1", projectId: "p1" });
    expect(chain.triangulatedTopics).toContain("automation_roi");
    expect(chain.triangulatedTopics).not.toContain("adoption_readiness");
  });

  it("R06-05: computes average confidence across included items", () => {
    const chain = aggregateProjectEvidenceChain(evidenceItems, { orgId: "org-1", projectId: "p1" });
    expect(chain.averageConfidence).toBeCloseTo(0.79, 2);
  });

  it("R06-06: deduplicates repeated evidence IDs deterministically", () => {
    const chain = aggregateProjectEvidenceChain([evidenceItems[0]!, evidenceItems[0]!], { orgId: "org-1", projectId: "p1" });
    expect(chain.totalItems).toBe(1);
  });

  it("R06-07: excludes evidence below optional minConfidence threshold", () => {
    const chain = aggregateProjectEvidenceChain(evidenceItems, { orgId: "org-1", projectId: "p1", minConfidence: 0.75 });
    expect(chain.totalItems).toBe(3);
  });

  it("R06-08: sorts items newest-first by capturedAtIso", () => {
    const chain = aggregateProjectEvidenceChain(evidenceItems, { orgId: "org-1", projectId: "p1" });
    expect(chain.items[0]!.id).toBe("ev-3");
  });

  it("R06-09: handles empty evidence list cleanly with zero averages", () => {
    const chain = aggregateProjectEvidenceChain([], { orgId: "org-1", projectId: "p1" });
    expect(chain.totalItems).toBe(0);
    expect(chain.averageConfidence).toBe(0);
  });

  it("R06-10: counts distinct source capabilities represented in project", () => {
    const chain = aggregateProjectEvidenceChain(evidenceItems, { orgId: "org-1", projectId: "p1" });
    expect(chain.distinctCapabilityCount).toBe(4);
  });

  it("R06-11: does not mutate caller's input evidence array", () => {
    const copy = [...evidenceItems];
    aggregateProjectEvidenceChain(copy, { orgId: "org-1", projectId: "p1" });
    expect(copy[0]!.id).toBe("ev-1");
  });
});

describe("Round 7 (11 issues): Org Brain Knowledge Graph Recall & Token-Budgeted Context Pack", () => {
  const claims: OrgBrainClaimNode[] = [
    { id: "c1", orgId: "org-1", text: "Manufacturing ERP AI integration reduces invoice cycle by 40%.", tags: ["manufacturing", "erp", "ai"], confidence: 0.95, updatedAtIso: "2026-12-01T00:00:00Z", status: "active" },
    { id: "c2", orgId: "org-1", text: "Retail store footfall forecasting playbook.", tags: ["retail"], confidence: 0.9, updatedAtIso: "2026-12-01T00:00:00Z", status: "active" },
    { id: "c3", orgId: "org-1", text: "Deprecated 2023 RPA guideline.", tags: ["manufacturing", "ai"], confidence: 0.99, updatedAtIso: "2023-01-01T00:00:00Z", status: "superseded" },
    { id: "c4", orgId: "org-2", text: "Other org secret manufacturing AI benchmark.", tags: ["manufacturing", "ai"], confidence: 0.99, updatedAtIso: "2026-12-10T00:00:00Z", status: "active" },
  ];

  it("R07-01: recalls only active claims belonging to the matching orgId", () => {
    const pack = buildOrgBrainContextPack(claims, { orgId: "org-1", queryTerms: ["manufacturing", "ai"], maxChars: 1000 });
    expect(pack.claims.map((c) => c.id)).toEqual(["c1"]);
  });

  it("R07-02: excludes superseded or archived claims from Org Brain recall", () => {
    const pack = buildOrgBrainContextPack(claims, { orgId: "org-1", queryTerms: ["manufacturing"], maxChars: 1000 });
    expect(pack.claims.some((c) => c.id === "c3")).toBe(false);
  });

  it("R07-03: guarantees zero cross-tenant leakage from org-2", () => {
    const pack = buildOrgBrainContextPack(claims, { orgId: "org-1", queryTerms: ["manufacturing", "ai"], maxChars: 1000 });
    expect(pack.claims.some((c) => c.orgId === "org-2")).toBe(false);
  });

  it("R07-04: ranks higher tag/text overlap ahead of weaker matches", () => {
    const extra: OrgBrainClaimNode[] = [
      ...claims,
      { id: "c5", orgId: "org-1", text: "General AI ethics checklist.", tags: ["ai"], confidence: 0.95, updatedAtIso: "2026-12-01T00:00:00Z", status: "active" },
    ];
    const pack = buildOrgBrainContextPack(extra, { orgId: "org-1", queryTerms: ["manufacturing", "erp", "ai"], maxChars: 1000 });
    expect(pack.claims[0]!.id).toBe("c1");
  });

  it("R07-05: enforces strict maxChars budget without truncating mid-claim", () => {
    const many: OrgBrainClaimNode[] = Array.from({ length: 20 }, (_, i) => ({
      id: `m${i}`, orgId: "org-1", text: `Manufacturing AI insight #${i} with detailed benchmark evidence.`, tags: ["manufacturing"], confidence: 0.9, updatedAtIso: "2026-12-01T00:00:00Z", status: "active",
    }));
    const pack = buildOrgBrainContextPack(many, { orgId: "org-1", queryTerms: ["manufacturing"], maxChars: 200 });
    expect(pack.totalChars).toBeLessThanOrEqual(200);
    expect(pack.claims.length).toBeGreaterThan(0);
    expect(pack.truncatedCount).toBeGreaterThan(0);
  });

  it("R07-06: supports CJK query terms matching CJK Org Brain claims", () => {
    const cjk: OrgBrainClaimNode[] = [
      { id: "zh1", orgId: "org-1", text: "制造业供应链 AI 预测可将库存周转提升 25%。", tags: ["制造业", "供应链"], confidence: 0.92, updatedAtIso: "2026-12-10T00:00:00Z", status: "active" },
    ];
    const pack = buildOrgBrainContextPack(cjk, { orgId: "org-1", queryTerms: ["制造业", "供应链"], maxChars: 500 });
    expect(pack.claims).toHaveLength(1);
  });

  it("R07-07: returns empty context pack when no claim matches queryTerms", () => {
    const pack = buildOrgBrainContextPack(claims, { orgId: "org-1", queryTerms: ["biotech_genomics"], maxChars: 500 });
    expect(pack.claims).toEqual([]);
    expect(pack.totalChars).toBe(0);
  });

  it("R07-08: includes deterministic contextPackHash for audit provenance", () => {
    const pack = buildOrgBrainContextPack(claims, { orgId: "org-1", queryTerms: ["manufacturing"], maxChars: 500 });
    expect(pack.contextPackHash).toMatch(/^[a-f0-9]{16}$/);
  });

  it("R07-09: respects maxClaims cap even when maxChars is large", () => {
    const many: OrgBrainClaimNode[] = Array.from({ length: 10 }, (_, i) => ({
      id: `m${i}`, orgId: "org-1", text: `AI claim ${i}`, tags: ["ai"], confidence: 0.9, updatedAtIso: "2026-12-01T00:00:00Z", status: "active",
    }));
    const pack = buildOrgBrainContextPack(many, { orgId: "org-1", queryTerms: ["ai"], maxChars: 5000, maxClaims: 3 });
    expect(pack.claims).toHaveLength(3);
  });

  it("R07-10: ignores empty/whitespace query terms safely", () => {
    const pack = buildOrgBrainContextPack(claims, { orgId: "org-1", queryTerms: ["  ", ""], maxChars: 500 });
    expect(pack.claims).toEqual([]);
  });

  it("R07-11: applies confidence weighting as tie-breaker when term overlap is equal", () => {
    const tied: OrgBrainClaimNode[] = [
      { id: "low", orgId: "org-1", text: "AI ops benchmark A", tags: ["ai"], confidence: 0.6, updatedAtIso: "2026-12-01T00:00:00Z", status: "active" },
      { id: "high", orgId: "org-1", text: "AI ops benchmark B", tags: ["ai"], confidence: 0.98, updatedAtIso: "2026-12-01T00:00:00Z", status: "active" },
    ];
    const pack = buildOrgBrainContextPack(tied, { orgId: "org-1", queryTerms: ["ai"], maxChars: 500 });
    expect(pack.claims[0]!.id).toBe("high");
  });
});

describe("Round 8 (11 issues): Contradiction & Stale-Evidence (> 90d) Hypothesis Guard", () => {
  const nowIso = "2026-12-14T00:00:00Z";

  it("R08-01: detects contradiction when same topic has both 'supports' and 'contradicts' evidence", () => {
    const res = detectEvidenceContradictionsAndStaleness(evidenceItems.slice(0, 4), { nowIso });
    expect(res.contradictions).toHaveLength(1);
    expect(res.contradictions[0]!.topic).toBe("automation_roi");
  });

  it("R08-02: lists both supporting and contradicting evidence IDs for consultant resolution", () => {
    const res = detectEvidenceContradictionsAndStaleness(evidenceItems.slice(0, 4), { nowIso });
    expect(res.contradictions[0]!.supportingIds).toEqual(["ev-1"]);
    expect(res.contradictions[0]!.contradictingIds).toEqual(["ev-2"]);
  });

  it("R08-03: flags evidence older than maxAgeDays (default 90 days) as stale", () => {
    const res = detectEvidenceContradictionsAndStaleness(evidenceItems.slice(0, 4), { nowIso });
    expect(res.staleEvidenceIds).toEqual(["ev-old"]);
  });

  it("R08-04: respects custom maxAgeDays=365 without false stale warning", () => {
    const res = detectEvidenceContradictionsAndStaleness(evidenceItems.slice(0, 4), { nowIso, maxAgeDays: 365 });
    expect(res.staleEvidenceIds).toEqual([]);
  });

  it("R08-05: does NOT flag contradiction when all items on topic are 'supports' or 'neutral'", () => {
    const harmonious: ConsultingEvidenceItem[] = [
      evidenceItems[0]!,
      { ...evidenceItems[1]!, stance: "neutral" },
    ];
    expect(detectEvidenceContradictionsAndStaleness(harmonious, { nowIso }).contradictions).toEqual([]);
  });

  it("R08-06: sets hasBlockers=true when unresolved contradictions exist", () => {
    const res = detectEvidenceContradictionsAndStaleness(evidenceItems.slice(0, 4), { nowIso });
    expect(res.hasBlockers).toBe(true);
  });

  it("R08-07: sets hasBlockers=false when evidence is fresh and consistent", () => {
    const res = detectEvidenceContradictionsAndStaleness([evidenceItems[0]!, evidenceItems[2]!], { nowIso });
    expect(res.hasBlockers).toBe(false);
  });

  it("R08-08: ignores low-confidence (< 0.5) rumor evidence when flagging high-signal contradictions", () => {
    const weak: ConsultingEvidenceItem[] = [
      evidenceItems[0]!,
      { ...evidenceItems[1]!, confidence: 0.3 },
    ];
    expect(detectEvidenceContradictionsAndStaleness(weak, { nowIso }).contradictions).toEqual([]);
  });

  it("R08-09: handles malformed ISO timestamps safely by marking item stale", () => {
    const badDate: ConsultingEvidenceItem[] = [{ ...evidenceItems[0]!, capturedAtIso: "not-a-date" }];
    expect(detectEvidenceContradictionsAndStaleness(badDate, { nowIso }).staleEvidenceIds).toContain("ev-1");
  });

  it("R08-10: computes freshnessRatioPct accurately", () => {
    // 3 fresh out of 4 = 75%
    const res = detectEvidenceContradictionsAndStaleness(evidenceItems.slice(0, 4), { nowIso });
    expect(res.freshnessRatioPct).toBe(75);
  });

  it("R08-11: returns freshnessRatioPct=100 cleanly for empty input", () => {
    expect(detectEvidenceContradictionsAndStaleness([], { nowIso }).freshnessRatioPct).toBe(100);
  });
});

describe("Round 9 (11 issues): Validated Knowledge Reflow & Client-PII Sanitization Pipeline", () => {
  it("R09-01: strips client company name, email addresses, and phone numbers during Org Brain reflow", () => {
    const res = prepareKnowledgeReflowBundle({
      clientName: "Acme Manufacturing",
      projectId: "p1",
      insights: [{ id: "i1", text: "Acme Manufacturing VP (john@acme.com, +86-13800138000) achieved 32% deflection.", verified: true, confidentiality: "sanitizable" }],
    });
    expect(res.publishedClaims).toHaveLength(1);
    expect(res.publishedClaims[0]!.sanitizedText).not.toContain("Acme Manufacturing");
    expect(res.publishedClaims[0]!.sanitizedText).not.toContain("john@acme.com");
    expect(res.publishedClaims[0]!.sanitizedText).not.toContain("13800138000");
    expect(res.publishedClaims[0]!.sanitizedText).toContain("[CLIENT]");
  });

  it("R09-02: blocks unverified draft insights from reflowing to Org Brain", () => {
    const res = prepareKnowledgeReflowBundle({
      clientName: "Acme",
      projectId: "p1",
      insights: [{ id: "i1", text: "Unverified hunch", verified: false, confidentiality: "sanitizable" }],
    });
    expect(res.publishedClaims).toHaveLength(0);
    expect(res.skippedIds).toContain("i1");
  });

  it("R09-03: blocks strictly client_confidential insights from ever entering firm-wide Org Brain", () => {
    const res = prepareKnowledgeReflowBundle({
      clientName: "Acme",
      projectId: "p1",
      insights: [{ id: "i1", text: "Board M&A pricing model", verified: true, confidentiality: "client_confidential" }],
    });
    expect(res.publishedClaims).toHaveLength(0);
    expect(res.blockedConfidentialIds).toContain("i1");
  });

  it("R09-04: attaches sourceProjectId provenance without exposing clientName", () => {
    const res = prepareKnowledgeReflowBundle({
      clientName: "Acme",
      projectId: "p1",
      insights: [{ id: "i1", text: "AI triage cut SLA 40%.", verified: true, confidentiality: "sanitizable" }],
    });
    expect(res.publishedClaims[0]!.sourceProjectId).toBe("p1");
  });

  it("R09-05: redacts case-insensitive occurrences of clientName", () => {
    const res = prepareKnowledgeReflowBundle({
      clientName: "Acme Corp",
      projectId: "p1",
      insights: [{ id: "i1", text: "acme corp deployed 3 agents.", verified: true, confidentiality: "sanitizable" }],
    });
    expect(res.publishedClaims[0]!.sanitizedText).not.toMatch(/acme corp/i);
  });

  it("R09-06: counts exact redactions applied for compliance audit receipt", () => {
    const res = prepareKnowledgeReflowBundle({
      clientName: "Acme",
      projectId: "p1",
      insights: [{ id: "i1", text: "Acme contact a@b.com", verified: true, confidentiality: "sanitizable" }],
    });
    expect(res.redactionCount).toBeGreaterThanOrEqual(2);
  });

  it("R09-07: handles empty insights array cleanly", () => {
    const res = prepareKnowledgeReflowBundle({ clientName: "Acme", projectId: "p1", insights: [] });
    expect(res.publishedClaims).toEqual([]);
    expect(res.redactionCount).toBe(0);
  });

  it("R09-08: skips empty text insights even if verified=true", () => {
    const res = prepareKnowledgeReflowBundle({
      clientName: "Acme",
      projectId: "p1",
      insights: [{ id: "i1", text: "   ", verified: true, confidentiality: "sanitizable" }],
    });
    expect(res.publishedClaims).toHaveLength(0);
  });

  it("R09-09: redacts client aliases when clientAliases provided", () => {
    const res = prepareKnowledgeReflowBundle({
      clientName: "Acme Manufacturing",
      clientAliases: ["ACME-CN", "艾克米"],
      projectId: "p1",
      insights: [{ id: "i1", text: "艾克米 工厂通过 AI 排产提效 22%。", verified: true, confidentiality: "sanitizable" }],
    });
    expect(res.publishedClaims[0]!.sanitizedText).not.toContain("艾克米");
    expect(res.publishedClaims[0]!.sanitizedText).toContain("[CLIENT]");
  });

  it("R09-10: emits deterministic reflowDigest SHA-256 prefix", () => {
    const res = prepareKnowledgeReflowBundle({
      clientName: "Acme",
      projectId: "p1",
      insights: [{ id: "i1", text: "Insight A", verified: true, confidentiality: "sanitizable" }],
    });
    expect(res.reflowDigest).toMatch(/^[a-f0-9]{16}$/);
  });

  it("R09-11: allows public_benchmark insights without altering general metrics", () => {
    const res = prepareKnowledgeReflowBundle({
      clientName: "Acme",
      projectId: "p1",
      insights: [{ id: "i1", text: "Industry median AI adoption is 44%.", verified: true, confidentiality: "public_benchmark" }],
    });
    expect(res.publishedClaims[0]!.sanitizedText).toBe("Industry median AI adoption is 44%.");
  });
});

describe("Round 10 (11 issues): AI Copilot Grounding & Citation Integrity Guard", () => {
  const validIds = new Set(["ev-1", "ev-2", "ev-3", "c1"]);

  it("R10-01: approves recommendation when every claim cites >= 1 valid evidence/Org Brain ID", () => {
    const res = verifyCopilotRecommendationGrounding(
      [{ id: "rec-1", statement: "Start with L1 support copilot.", citedIds: ["ev-1", "ev-3"] }],
      validIds,
    );
    expect(res.grounded).toBe(true);
    expect(res.violations).toHaveLength(0);
  });

  it("R10-02: blocks recommendation with zero citations (ungrounded hallucination)", () => {
    const res = verifyCopilotRecommendationGrounding(
      [{ id: "rec-1", statement: "Double headcount immediately.", citedIds: [] }],
      validIds,
    );
    expect(res.grounded).toBe(false);
    expect(res.violations[0]!.reason).toBe("missing_citation");
  });

  it("R10-03: blocks recommendation citing fabricated/non-existent evidence ID", () => {
    const res = verifyCopilotRecommendationGrounding(
      [{ id: "rec-1", statement: "Claim X", citedIds: ["ev-999"] }],
      validIds,
    );
    expect(res.grounded).toBe(false);
    expect(res.violations[0]!.reason).toBe("fabricated_citation");
  });

  it("R10-04: rejects mixed valid + fabricated citations (fail-closed)", () => {
    const res = verifyCopilotRecommendationGrounding(
      [{ id: "rec-1", statement: "Claim X", citedIds: ["ev-1", "ghost-id"] }],
      validIds,
    );
    expect(res.grounded).toBe(false);
  });

  it("R10-05: computes groundingCoveragePct accurately across multiple recommendations", () => {
    const res = verifyCopilotRecommendationGrounding(
      [
        { id: "r1", statement: "Good", citedIds: ["ev-1"] },
        { id: "r2", statement: "Bad", citedIds: [] },
      ],
      validIds,
    );
    expect(res.groundingCoveragePct).toBe(50);
  });

  it("R10-06: accepts Org Brain claim IDs ('c1') as valid citations", () => {
    const res = verifyCopilotRecommendationGrounding(
      [{ id: "r1", statement: "Apply org benchmark", citedIds: ["c1"] }],
      validIds,
    );
    expect(res.grounded).toBe(true);
  });

  it("R10-07: flags empty statement text as invalid_statement", () => {
    const res = verifyCopilotRecommendationGrounding(
      [{ id: "r1", statement: "   ", citedIds: ["ev-1"] }],
      validIds,
    );
    expect(res.grounded).toBe(false);
    expect(res.violations[0]!.reason).toBe("empty_statement");
  });

  it("R10-08: handles empty recommendations array cleanly with grounded=true and 100%", () => {
    const res = verifyCopilotRecommendationGrounding([], validIds);
    expect(res.grounded).toBe(true);
    expect(res.groundingCoveragePct).toBe(100);
  });

  it("R10-09: deduplicates repeated citation IDs when computing uniqueCitedCount", () => {
    const res = verifyCopilotRecommendationGrounding(
      [{ id: "r1", statement: "S1", citedIds: ["ev-1", "ev-1", "ev-2"] }],
      validIds,
    );
    expect(res.uniqueCitedCount).toBe(2);
  });

  it("R10-10: blocks empty validEvidenceIds set whenever any recommendation exists", () => {
    const res = verifyCopilotRecommendationGrounding(
      [{ id: "r1", statement: "S1", citedIds: ["ev-1"] }],
      new Set(),
    );
    expect(res.grounded).toBe(false);
  });

  it("R10-11: flags duplicate recommendation IDs as duplicate_recommendation_id", () => {
    const res = verifyCopilotRecommendationGrounding(
      [
        { id: "r1", statement: "A", citedIds: ["ev-1"] },
        { id: "r1", statement: "B", citedIds: ["ev-2"] },
      ],
      validIds,
    );
    expect(res.grounded).toBe(false);
    expect(res.violations.some((v) => v.reason === "duplicate_recommendation_id")).toBe(true);
  });
});
