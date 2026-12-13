/**
 * User Research Rounds 13 & 16: Unified Research Hub Filtering, Health Indicators,
 * Stale-Study Detection, and High-Volume Deterministic Sorting.
 */

export type ResearchStudyKind = "interview" | "survey" | "research";
export type ResearchStudyStatus = "in_progress" | "needs_attention" | "completed";

export interface ResearchStudyCard {
  readonly id: string;
  readonly title: string;
  readonly kind: ResearchStudyKind;
  readonly status: ResearchStudyStatus;
  readonly archived: boolean;
  readonly sourceCount: number;
  readonly readinessScore: number;
  readonly tags: readonly string[];
  readonly updatedAt: string;
}

export interface ResearchHubFilterOptions {
  readonly includeArchived?: boolean;
  readonly status?: ResearchStudyStatus;
  readonly kind?: ResearchStudyKind;
  readonly tag?: string;
  readonly query?: string;
  readonly sortBy?: "updated" | "readiness" | "title";
  readonly nowIso?: string;
  readonly staleThresholdDays?: number;
}

export interface ResearchHubFilterResult {
  readonly items: readonly ResearchStudyCard[];
  readonly statusCounts: Readonly<Record<ResearchStudyStatus, number>>;
  readonly evidenceGapIds: readonly string[];
  readonly staleIds: readonly string[];
}

const MS_PER_DAY = 86_400_000;

export function filterAndSortResearchStudies(
  studies: readonly ResearchStudyCard[],
  options: ResearchHubFilterOptions,
): ResearchHubFilterResult {
  const activePool = options.includeArchived ? studies : studies.filter((s) => !s.archived);
  const statusCounts: Record<ResearchStudyStatus, number> = {
    in_progress: 0,
    needs_attention: 0,
    completed: 0,
  };
  const evidenceGapIds: string[] = [];
  const staleIds: string[] = [];
  const nowMs = options.nowIso ? Date.parse(options.nowIso) : Date.now();
  const staleMs = (options.staleThresholdDays ?? 30) * MS_PER_DAY;

  for (const s of activePool) {
    statusCounts[s.status]++;
    if (s.sourceCount === 0) evidenceGapIds.push(s.id);
    const updatedMs = Date.parse(s.updatedAt);
    if (Number.isFinite(nowMs) && Number.isFinite(updatedMs) && nowMs - updatedMs > staleMs) {
      staleIds.push(s.id);
    }
  }

  const tagNeedle = options.tag?.trim().toLowerCase() ?? "";
  const queryNeedle = options.query?.trim().toLowerCase() ?? "";

  const filtered = activePool.filter((s) => {
    if (options.status && s.status !== options.status) return false;
    if (options.kind && s.kind !== options.kind) return false;
    if (tagNeedle && !s.tags.some((t) => t.trim().toLowerCase() === tagNeedle)) return false;
    if (queryNeedle) {
      const hay = `${s.title} ${s.tags.join(" ")}`.toLowerCase();
      if (!hay.includes(queryNeedle)) return false;
    }
    return true;
  });

  const sortBy = options.sortBy ?? "updated";
  const sorted = [...filtered].sort((a, b) => {
    if (sortBy === "readiness") {
      return b.readinessScore - a.readinessScore || a.id.localeCompare(b.id);
    }
    if (sortBy === "title") {
      return a.title.localeCompare(b.title) || a.id.localeCompare(b.id);
    }
    return b.updatedAt.localeCompare(a.updatedAt) || a.id.localeCompare(b.id);
  });

  return {
    items: sorted,
    statusCounts,
    evidenceGapIds,
    staleIds,
  };
}
