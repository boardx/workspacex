"use client";
/**
 * User Research Rounds 14 & 15: Research Insight Board (with Evidence Provenance Drawer,
 * Simulated-Evidence Disclosure & Facet Filtering) and Survey/Interview Pre-Flight Readiness Panel.
 */
import * as React from "react";

export interface InsightQuoteItem {
  readonly sourceLabel: string;
  readonly text: string;
}

export interface InsightBoardItem {
  readonly id: string;
  readonly title: string;
  readonly summary: string;
  readonly confidenceTier: "high" | "medium" | "low" | "insufficient";
  readonly confidenceScore: number;
  readonly simulatedOnly: boolean;
  readonly tags: readonly string[];
  readonly quotes: readonly InsightQuoteItem[];
}

export function ResearchInsightBoard({ insights }: { insights: readonly InsightBoardItem[] }) {
  const [query, setQuery] = React.useState("");
  const [tierFilter, setTierFilter] = React.useState<string>("all");
  const [activeTag, setActiveTag] = React.useState<string | null>(null);
  const [realOnly, setRealOnly] = React.useState(false);
  const [expandedQuotes, setExpandedQuotes] = React.useState<Record<string, boolean>>({});
  const [copiedId, setCopiedId] = React.useState<string | null>(null);

  const allTags = React.useMemo(() => {
    const set = new Set<string>();
    for (const item of insights) for (const t of item.tags) set.add(t);
    return [...set].sort();
  }, [insights]);

  const filtered = React.useMemo(() => {
    const needle = query.trim().toLowerCase();
    return insights.filter((item) => {
      if (realOnly && item.simulatedOnly) return false;
      if (tierFilter !== "all" && item.confidenceTier !== tierFilter) return false;
      if (activeTag && !item.tags.includes(activeTag)) return false;
      if (needle) {
        const hay = [
          item.title,
          item.summary,
          ...item.tags,
          ...item.quotes.map((q) => `${q.sourceLabel} ${q.text}`),
        ].join(" ").toLowerCase();
        if (!hay.includes(needle)) return false;
      }
      return true;
    });
  }, [insights, query, tierFilter, activeTag, realOnly]);

  const resetFilters = () => {
    setQuery("");
    setTierFilter("all");
    setActiveTag(null);
    setRealOnly(false);
  };

  const copyInsight = async (item: InsightBoardItem) => {
    const md = [
      `### ${item.title}`,
      `Confidence: ${item.confidenceTier} (${item.confidenceScore}/100)${item.simulatedOnly ? " · Simulated evidence" : ""}`,
      "",
      item.summary,
      "",
      ...item.quotes.map((q) => `> "${q.text}" — ${q.sourceLabel}`),
    ].join("\n");
    try {
      await navigator.clipboard?.writeText(md);
      setCopiedId(item.id);
      window.setTimeout(() => setCopiedId((cur) => (cur === item.id ? null : cur)), 1500);
    } catch {
      /* Clipboard unavailable */
    }
  };

  return (
    <section data-testid="research-insight-board" className="space-y-4">
      <div className="flex flex-wrap items-center gap-2">
        <input
          type="search"
          value={query}
          onChange={(e) => setQuery(e.target.value)}
          placeholder="Search insights, quotes, or tags..."
          aria-label="Search insights"
          data-testid="insight-board-search"
          className="min-w-48 flex-1 rounded-md border border-border bg-background px-3 py-1.5 text-sm"
        />
        <select
          value={tierFilter}
          onChange={(e) => setTierFilter(e.target.value)}
          aria-label="Filter by confidence tier"
          data-testid="insight-board-tier-filter"
          className="rounded-md border border-border bg-background px-2.5 py-1.5 text-sm"
        >
          <option value="all">All confidence</option>
          <option value="high">High</option>
          <option value="medium">Medium</option>
          <option value="low">Low</option>
          <option value="insufficient">Insufficient</option>
        </select>
        <label className="inline-flex cursor-pointer items-center gap-1.5 text-xs text-muted-foreground">
          <input
            type="checkbox"
            checked={realOnly}
            onChange={(e) => setRealOnly(e.target.checked)}
            data-testid="insight-board-real-only"
          />
          Real evidence only
        </label>
        <span data-testid="insight-board-count" className="text-xs text-muted-foreground tabular-nums">
          {filtered.length} / {insights.length}
        </span>
      </div>

      {allTags.length > 0 && (
        <div className="flex flex-wrap gap-1.5">
          {allTags.map((tag) => (
            <button
              key={tag}
              type="button"
              data-testid={`insight-tag-pill-${tag}`}
              aria-pressed={activeTag === tag}
              onClick={() => setActiveTag((cur) => (cur === tag ? null : tag))}
              className={`rounded-full px-2.5 py-0.5 text-xs transition-colors ${activeTag === tag ? "bg-primary text-primary-foreground" : "bg-muted text-muted-foreground hover:text-foreground"}`}
            >
              #{tag}
            </button>
          ))}
        </div>
      )}

      {filtered.length === 0 ? (
        <div data-testid="insight-board-empty" className="rounded-lg border border-dashed border-border p-6 text-center text-sm text-muted-foreground">
          <p>No insights match the active filters.</p>
          <button
            type="button"
            data-testid="insight-board-reset-filters"
            onClick={resetFilters}
            className="mt-2 rounded-md border border-border px-3 py-1 text-xs font-medium text-foreground hover:bg-muted"
          >
            Reset filters
          </button>
        </div>
      ) : (
        <ul className="space-y-3">
          {filtered.map((item) => {
            const open = Boolean(expandedQuotes[item.id]);
            return (
              <li key={item.id} data-testid={`insight-card-${item.id}`} className="rounded-xl border border-border bg-card p-4">
                <div className="flex flex-wrap items-start justify-between gap-2">
                  <div className="space-y-1">
                    <h3 className="text-base font-semibold">{item.title}</h3>
                    <div className="flex flex-wrap items-center gap-1.5 text-xs">
                      <span data-testid={`insight-confidence-${item.id}`} className="rounded bg-primary/10 px-2 py-0.5 font-medium text-primary">
                        {item.confidenceTier} · {item.confidenceScore}
                      </span>
                      {item.simulatedOnly && (
                        <span data-testid={`insight-simulated-badge-${item.id}`} className="rounded bg-amber-500/15 px-2 py-0.5 font-medium text-amber-700 dark:text-amber-300">
                          Simulated evidence
                        </span>
                      )}
                    </div>
                  </div>
                  <div className="flex items-center gap-2">
                    <button
                      type="button"
                      data-testid={`insight-copy-${item.id}`}
                      onClick={() => { void copyInsight(item); }}
                      className="rounded-md border border-border px-2.5 py-1 text-xs hover:bg-muted"
                    >
                      {copiedId === item.id ? "Copied" : "Copy"}
                    </button>
                    <button
                      type="button"
                      aria-expanded={open}
                      data-testid={`insight-toggle-quotes-${item.id}`}
                      onClick={() => setExpandedQuotes((prev) => ({ ...prev, [item.id]: !open }))}
                      className="rounded-md border border-border px-2.5 py-1 text-xs hover:bg-muted"
                    >
                      {open ? "Hide quotes" : `Quotes (${item.quotes.length})`}
                    </button>
                  </div>
                </div>
                <p className="mt-2 text-sm text-muted-foreground">{item.summary}</p>
                {open && (
                  <div data-testid={`insight-quotes-${item.id}`} className="mt-3 space-y-2 border-t border-border pt-3">
                    {item.quotes.map((q, idx) => (
                      <blockquote key={idx} className="border-l-2 border-primary/40 pl-3 text-xs text-muted-foreground">
                        <p className="text-foreground">&ldquo;{q.text}&rdquo;</p>
                        <footer className="mt-0.5 text-[11px]">— {q.sourceLabel}</footer>
                      </blockquote>
                    ))}
                  </div>
                )}
              </li>
            );
          })}
        </ul>
      )}
    </section>
  );
}

export interface PreflightIssueItem {
  readonly id: string;
  readonly severity: "error" | "warning";
  readonly code: string;
  readonly targetId?: string;
  readonly message: string;
  readonly suggestion?: string;
}

export function ResearchPreflightPanel({
  score,
  estimatedMinutes,
  issues,
  containsSimulatedExperts = false,
  onJumpToTarget,
  onLaunch,
}: {
  score: number;
  estimatedMinutes: number;
  issues: readonly PreflightIssueItem[];
  containsSimulatedExperts?: boolean;
  onJumpToTarget?: (targetId: string) => void;
  onLaunch?: () => void;
}) {
  const clampedScore = Math.max(0, Math.min(100, Math.round(score)));
  const errors = issues.filter((i) => i.severity === "error");
  const warnings = issues.filter((i) => i.severity === "warning");

  return (
    <section data-testid="research-preflight-panel" className="space-y-3 rounded-xl border border-border bg-card p-4">
      <div className="flex flex-wrap items-center justify-between gap-2">
        <div role="status" className="flex flex-wrap items-center gap-3 text-sm">
          <strong data-testid="preflight-score" className="text-base tabular-nums">
            Readiness {clampedScore}/100
          </strong>
          <span data-testid="preflight-duration" className="text-xs text-muted-foreground">
            ~{Math.max(1, Math.round(estimatedMinutes))} min
          </span>
          <span data-testid="preflight-error-count" className="rounded bg-destructive/10 px-2 py-0.5 text-xs text-destructive">
            {errors.length} blocking
          </span>
          <span data-testid="preflight-warning-count" className="rounded bg-amber-500/10 px-2 py-0.5 text-xs text-amber-700 dark:text-amber-300">
            {warnings.length} warnings
          </span>
        </div>
        {onLaunch && (
          <button
            type="button"
            data-testid="preflight-launch-btn"
            disabled={errors.length > 0}
            onClick={onLaunch}
            className="rounded-md bg-primary px-3 py-1.5 text-xs font-medium text-primary-foreground disabled:opacity-50"
          >
            Launch study
          </button>
        )}
      </div>

      {containsSimulatedExperts && (
        <p data-testid="preflight-simulated-notice" className="rounded-md border border-amber-500/30 bg-amber-500/10 px-3 py-2 text-xs text-amber-800 dark:text-amber-200">
          This panel includes simulated digital experts; generated findings will carry a simulated-evidence disclosure.
        </p>
      )}

      {issues.length === 0 ? (
        <p data-testid="preflight-all-clear" className="text-xs text-emerald-700 dark:text-emerald-300">
          All pre-flight quality checks passed. Ready to launch.
        </p>
      ) : (
        <ul className="space-y-2">
          {issues.map((issue) => (
            <li key={issue.id} className="flex flex-wrap items-start justify-between gap-2 rounded-md border border-border p-2.5 text-xs">
              <div className="space-y-0.5">
                <p className={issue.severity === "error" ? "font-medium text-destructive" : "font-medium text-foreground"}>
                  [{issue.code}] {issue.message}
                </p>
                {issue.suggestion && <p className="text-muted-foreground">{issue.suggestion}</p>}
              </div>
              {issue.targetId && onJumpToTarget && (
                <button
                  type="button"
                  data-testid={`preflight-jump-${issue.id}`}
                  onClick={() => onJumpToTarget(issue.targetId!)}
                  className="shrink-0 rounded border border-border px-2 py-0.5 text-xs hover:bg-muted"
                >
                  Jump
                </button>
              )}
            </li>
          ))}
        </ul>
      )}
    </section>
  );
}
