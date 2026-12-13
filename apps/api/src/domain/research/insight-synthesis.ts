/**
 * User Research Rounds 9-12: Research Insight Taxonomy Engine, Multi-Source Evidence
 * Triangulation & Confidence Scoring, RICE/ICE Opportunity Prioritizer, and
 * Cross-Study Research Repository Search.
 */

export type ResearchStudyType = "interview" | "survey" | "secondary" | "recording";

export interface ResearchHighlight {
  readonly id: string;
  readonly studyId: string;
  readonly studyType: ResearchStudyType;
  readonly title: string;
  readonly quote: string;
  readonly tags: readonly string[];
  readonly simulated: boolean;
  readonly createdAt: string;
}

export interface TaxonomyFilter {
  readonly allOf?: readonly string[];
  readonly anyOf?: readonly string[];
  readonly noneOf?: readonly string[];
}

export interface ResearchTaxonomyResult {
  readonly normalizedHighlights: readonly ResearchHighlight[];
  readonly tagFrequencies: Readonly<Record<string, number>>;
  readonly coOccurrence: Readonly<Record<string, Readonly<Record<string, number>>>>;
  readonly rankedTags: readonly { tag: string; count: number }[];
  readonly uniqueTagCount: number;
  readonly orphanTags: readonly string[];
  filter(query: TaxonomyFilter): readonly ResearchHighlight[];
}

/** Round 9: Research Insight Taxonomy, Alias Merging, Co-Occurrence & Boolean Filtering. */
export function buildResearchTaxonomy(
  highlights: readonly ResearchHighlight[],
  options: { aliases?: Readonly<Record<string, string>> } = {},
): ResearchTaxonomyResult {
  const aliasMap = new Map<string, string>();
  for (const [k, v] of Object.entries(options.aliases ?? {})) {
    const nk = k.trim().toLowerCase();
    const nv = v.trim().toLowerCase();
    if (nk && nv) aliasMap.set(nk, nv);
  }

  const normalizeTag = (raw: string): string | null => {
    const clean = raw.trim().toLowerCase();
    if (!clean) return null;
    return aliasMap.get(clean) ?? clean;
  };

  const tagFrequencies: Record<string, number> = {};
  const coOccurrence: Record<string, Record<string, number>> = {};

  const normalizedHighlights: ResearchHighlight[] = highlights.map((h) => {
    const tagSet = new Set<string>();
    for (const raw of h.tags) {
      const t = normalizeTag(raw);
      if (t) tagSet.add(t);
    }
    const tags = [...tagSet];
    for (const t of tags) {
      tagFrequencies[t] = (tagFrequencies[t] ?? 0) + 1;
    }
    for (let i = 0; i < tags.length; i++) {
      for (let j = i + 1; j < tags.length; j++) {
        const a = tags[i]!;
        const b = tags[j]!;
        (coOccurrence[a] ??= {})[b] = ((coOccurrence[a] ??= {})[b] ?? 0) + 1;
        (coOccurrence[b] ??= {})[a] = ((coOccurrence[b] ??= {})[a] ?? 0) + 1;
      }
    }
    return { ...h, tags };
  });

  const rankedTags = Object.entries(tagFrequencies)
    .map(([tag, count]) => ({ tag, count }))
    .sort((a, b) => b.count - a.count || a.tag.localeCompare(b.tag));

  const orphanTags = rankedTags.filter((r) => r.count === 1).map((r) => r.tag);

  const filter = (query: TaxonomyFilter): readonly ResearchHighlight[] => {
    const allOf = (query.allOf ?? []).map((t) => normalizeTag(t)).filter((t): t is string => Boolean(t));
    const anyOf = (query.anyOf ?? []).map((t) => normalizeTag(t)).filter((t): t is string => Boolean(t));
    const noneOf = (query.noneOf ?? []).map((t) => normalizeTag(t)).filter((t): t is string => Boolean(t));
    return normalizedHighlights.filter((h) => {
      const set = new Set(h.tags);
      if (allOf.some((t) => !set.has(t))) return false;
      if (anyOf.length > 0 && !anyOf.some((t) => set.has(t))) return false;
      if (noneOf.some((t) => set.has(t))) return false;
      return true;
    });
  };

  return {
    normalizedHighlights,
    tagFrequencies,
    coOccurrence,
    rankedTags,
    uniqueTagCount: rankedTags.length,
    orphanTags,
    filter,
  };
}

export interface EvidencePoint {
  readonly sourceType: ResearchStudyType;
  readonly simulated: boolean;
  readonly supports: boolean;
  readonly ageDays: number;
}

export type ConfidenceTier = "high" | "medium" | "low" | "insufficient";

export interface InsightConfidenceScore {
  readonly score: number;
  readonly tier: ConfidenceTier;
  readonly triangulatedMethods: number;
  readonly contradictionCount: number;
  readonly staleEvidenceCount: number;
  readonly realEvidenceRatio: number;
  readonly simulatedOnlyCapApplied: boolean;
  readonly reasons: readonly string[];
}

/** Round 10: Multi-Source Evidence Triangulation & Confidence Scoring (caps simulated-only evidence). */
export function scoreInsightConfidence(input: { evidence: readonly EvidencePoint[] }): InsightConfidenceScore {
  const { evidence } = input;
  if (evidence.length === 0) {
    return {
      score: 0,
      tier: "insufficient",
      triangulatedMethods: 0,
      contradictionCount: 0,
      staleEvidenceCount: 0,
      realEvidenceRatio: 0,
      simulatedOnlyCapApplied: false,
      reasons: ["No supporting evidence recorded yet."],
    };
  }

  const supporting = evidence.filter((e) => e.supports);
  const contradicting = evidence.filter((e) => !e.supports);
  const realCount = evidence.filter((e) => !e.simulated).length;
  const realEvidenceRatio = realCount / evidence.length;
  const staleEvidenceCount = evidence.filter((e) => e.ageDays > 180).length;
  const methods = new Set(supporting.map((e) => e.sourceType));
  const reasons: string[] = [];

  if (supporting.length === 0) {
    return {
      score: 0,
      tier: "insufficient",
      triangulatedMethods: 0,
      contradictionCount: contradicting.length,
      staleEvidenceCount,
      realEvidenceRatio,
      simulatedOnlyCapApplied: false,
      reasons: ["All linked evidence contradicts this insight."],
    };
  }

  // Base volume (up to 45) + cross-method triangulation (up to 45) + freshness bonus (10)
  let raw = Math.min(45, supporting.length * 18) + Math.min(45, methods.size * 15) + (staleEvidenceCount === 0 ? 10 : 0);
  raw -= contradicting.length * 18;
  raw -= staleEvidenceCount * 15;

  let simulatedOnlyCapApplied = false;
  if (realCount === 0) {
    simulatedOnlyCapApplied = true;
    raw = Math.min(raw, 65);
    reasons.push("Capped at 65 because all linked evidence is simulated (requires real user validation for high confidence).");
  }
  if (methods.size >= 2) reasons.push(`Triangulated across ${methods.size} distinct research methods.`);
  if (contradicting.length > 0) reasons.push(`${contradicting.length} contradicting evidence item(s) reduced confidence.`);
  if (staleEvidenceCount > 0) reasons.push(`${staleEvidenceCount} evidence item(s) older than 180 days.`);

  const score = Math.max(0, Math.min(100, Math.round(raw)));
  const tier: ConfidenceTier = score >= 80 && !simulatedOnlyCapApplied
    ? "high"
    : score >= 55
      ? "medium"
      : score > 0
        ? "low"
        : "insufficient";

  return {
    score,
    tier,
    triangulatedMethods: methods.size,
    contradictionCount: contradicting.length,
    staleEvidenceCount,
    realEvidenceRatio,
    simulatedOnlyCapApplied,
    reasons,
  };
}

export interface ResearchOpportunityInput {
  readonly id: string;
  readonly title: string;
  readonly reach: number;
  readonly impact: number;
  readonly confidence: number;
  readonly effort: number;
  readonly evidenceIds: readonly string[];
  readonly dependsOn?: readonly string[];
}

export interface RankedOpportunity extends ResearchOpportunityInput {
  readonly riceScore: number;
  readonly iceScore: number;
  readonly quadrant: "quick_win" | "big_bet" | "fill_in" | "reconsider";
}

export interface OpportunityPrioritizationResult {
  readonly items: readonly RankedOpportunity[];
  readonly evidenceBackedCount: number;
  readonly assumptionOnlyIds: readonly string[];
  readonly hasDependencyCycle: boolean;
  readonly markdownTable: string;
}

/** Round 11: Opportunity Solution Tree & RICE/ICE Prioritizer with Cycle Detection. */
export function prioritizeResearchOpportunities(
  opportunities: readonly ResearchOpportunityInput[],
): OpportunityPrioritizationResult {
  // Deduplicate by normalized title, keeping the entry with more evidence
  const byTitle = new Map<string, ResearchOpportunityInput>();
  for (const opp of opportunities) {
    const key = opp.title.trim().toLowerCase();
    const prev = byTitle.get(key);
    if (!prev || opp.evidenceIds.length > prev.evidenceIds.length) {
      byTitle.set(key, opp);
    }
  }
  const unique = [...byTitle.values()];

  // Detect dependency cycles via DFS
  const adj = new Map<string, readonly string[]>();
  for (const o of unique) adj.set(o.id, o.dependsOn ?? []);
  const color = new Map<string, 0 | 1 | 2>();
  let hasDependencyCycle = false;
  const dfs = (id: string) => {
    color.set(id, 1);
    for (const dep of adj.get(id) ?? []) {
      const c = color.get(dep) ?? 0;
      if (c === 1) hasDependencyCycle = true;
      else if (c === 0 && adj.has(dep)) dfs(dep);
    }
    color.set(id, 2);
  };
  for (const o of unique) {
    if ((color.get(o.id) ?? 0) === 0) dfs(o.id);
  }

  const ranked: RankedOpportunity[] = unique.map((o) => {
    const safeReach = Math.max(0, Number.isFinite(o.reach) ? o.reach : 0);
    const safeImpact = Math.max(0, Number.isFinite(o.impact) ? o.impact : 0);
    const safeConf = Math.max(0, Math.min(1, Number.isFinite(o.confidence) ? o.confidence : 0));
    const safeEffort = Math.max(0.25, Number.isFinite(o.effort) ? o.effort : 1);
    const riceScore = (safeReach * safeImpact * safeConf) / safeEffort;
    const ease = Math.max(1, 10 - Math.min(9, safeEffort));
    const iceScore = safeImpact * (safeConf * 10) * ease;
    const quadrant: RankedOpportunity["quadrant"] = safeImpact >= 2 && safeEffort <= 2
      ? "quick_win"
      : safeImpact >= 2 && safeEffort > 2
        ? "big_bet"
        : safeImpact < 2 && safeEffort <= 2
          ? "fill_in"
          : "reconsider";
    return { ...o, riceScore, iceScore, quadrant };
  }).sort((a, b) => b.riceScore - a.riceScore || b.evidenceIds.length - a.evidenceIds.length || a.id.localeCompare(b.id));

  const assumptionOnlyIds = ranked.filter((o) => o.evidenceIds.length === 0).map((o) => o.id);
  const evidenceBackedCount = ranked.length - assumptionOnlyIds.length;

  const mdLines = [
    "| Rank | Opportunity | RICE | Quadrant | Evidence |",
    "|---:|---|---:|---|---:|",
    ...ranked.map((o, idx) => `| ${idx + 1} | ${o.title} | ${Math.round(o.riceScore)} | ${o.quadrant} | ${o.evidenceIds.length} |`),
  ];

  return {
    items: ranked,
    evidenceBackedCount,
    assumptionOnlyIds,
    hasDependencyCycle,
    markdownTable: mdLines.join("\n"),
  };
}

export interface RepositorySearchQuery {
  readonly query?: string;
  readonly studyTypes?: readonly ResearchStudyType[];
  readonly tags?: readonly string[];
  readonly excludeSimulated?: boolean;
  readonly since?: string;
  readonly until?: string;
  readonly limit?: number;
  readonly offset?: number;
}

export interface RepositorySearchResult {
  readonly total: number;
  readonly items: readonly { highlight: ResearchHighlight; score: number }[];
  readonly facets: { readonly studyType: Readonly<Record<string, number>> };
}

function tokenizeQuery(q: string): string[] {
  const clean = q.trim().toLowerCase();
  if (!clean) return [];
  const latin = clean.match(/[a-z0-9_-]+/g) ?? [];
  const cjk = clean.match(/[\u4e00-\u9fff]{2,}/g) ?? [];
  return [...new Set([...latin, ...cjk])];
}

/** Round 12: Cross-Study Research Repository Weighted Search, Deduplication & Faceting. */
export function searchResearchRepository(
  highlights: readonly ResearchHighlight[],
  query: RepositorySearchQuery,
): RepositorySearchResult {
  // Deduplicate identical studyId + normalized quote
  const seen = new Set<string>();
  const deduped: ResearchHighlight[] = [];
  for (const h of highlights) {
    const key = `${h.studyId}::${h.quote.replace(/\s+/g, " ").trim().toLowerCase()}`;
    if (seen.has(key)) continue;
    seen.add(key);
    deduped.push(h);
  }

  const studyTypeSet = query.studyTypes?.length ? new Set(query.studyTypes) : null;
  const tagFilters = (query.tags ?? []).map((t) => t.trim().toLowerCase()).filter(Boolean);
  const sinceMs = query.since ? Date.parse(query.since) : NaN;
  const untilMs = query.until ? Date.parse(query.until) : NaN;
  const tokens = tokenizeQuery(query.query ?? "");
  const rawNeedle = (query.query ?? "").trim().toLowerCase();

  const scored: Array<{ highlight: ResearchHighlight; score: number }> = [];
  const studyTypeFacets: Record<string, number> = {};

  for (const h of deduped) {
    if (query.excludeSimulated && h.simulated) continue;
    if (studyTypeSet && !studyTypeSet.has(h.studyType)) continue;
    const lowerTags = h.tags.map((t) => t.trim().toLowerCase());
    if (tagFilters.length > 0 && !tagFilters.every((tf) => lowerTags.includes(tf))) continue;
    const createdMs = Date.parse(h.createdAt);
    if (Number.isFinite(sinceMs) && Number.isFinite(createdMs) && createdMs < sinceMs) continue;
    if (Number.isFinite(untilMs) && Number.isFinite(createdMs) && createdMs > untilMs) continue;

    let score = 1;
    if (rawNeedle) {
      const titleL = h.title.toLowerCase();
      const quoteL = h.quote.toLowerCase();
      const tagStr = lowerTags.join(" ");
      score = 0;
      if (titleL.includes(rawNeedle)) score += 10;
      if (tagStr.includes(rawNeedle)) score += 7;
      if (quoteL.includes(rawNeedle)) score += 5;
      for (const tok of tokens) {
        if (titleL.includes(tok)) score += 4;
        if (tagStr.includes(tok)) score += 3;
        if (quoteL.includes(tok)) score += 2;
      }
      if (score === 0) continue;
    }

    studyTypeFacets[h.studyType] = (studyTypeFacets[h.studyType] ?? 0) + 1;
    scored.push({ highlight: h, score });
  }

  scored.sort((a, b) => b.score - a.score || b.highlight.createdAt.localeCompare(a.highlight.createdAt) || a.highlight.id.localeCompare(b.highlight.id));

  const offset = Math.max(0, query.offset ?? 0);
  const limit = Math.max(1, query.limit ?? scored.length + 1);
  return {
    total: scored.length,
    items: scored.slice(offset, offset + limit),
    facets: { studyType: studyTypeFacets },
  };
}
