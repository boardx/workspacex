/**
 * User Research 20-Round Test-First Suite — Rounds 13-16 (Unified Research Hub Filter &
 * Health Indicators, Research Insight Board UI, Survey/Interview Pre-Flight Checklist UI,
 * and High-Volume Stress Performance Benchmarks).
 *
 * 11 concrete test cases per round (44 total) — run RED first, then implemented to GREEN.
 */
import * as React from "react";
import { describe, expect, it, vi } from "vitest";
import { render, screen, fireEvent, waitFor } from "@testing-library/react";
import {
  filterAndSortResearchStudies,
  type ResearchStudyCard,
} from "@/lib/user-research-studio-ux";
import {
  ResearchInsightBoard,
  ResearchPreflightPanel,
  type InsightBoardItem,
  type PreflightIssueItem,
} from "@/components/research-studio/user-research-excellence-panels";

const STUDIES: ResearchStudyCard[] = [
  { id: "st-1", title: "Enterprise RBAC Study", kind: "interview", status: "in_progress", archived: false, sourceCount: 4, readinessScore: 88, tags: ["rbac", "enterprise"], updatedAt: "2026-12-13T10:00:00Z" },
  { id: "st-2", title: "Q3 Pricing Survey", kind: "survey", status: "needs_attention", archived: false, sourceCount: 0, readinessScore: 45, tags: ["pricing"], updatedAt: "2026-10-01T10:00:00Z" },
  { id: "st-3", title: "AI Workflow Benchmark", kind: "research", status: "completed", archived: false, sourceCount: 12, readinessScore: 96, tags: ["ai", "rbac"], updatedAt: "2026-12-14T02:00:00Z" },
  { id: "st-4", title: "Archived Legacy Study", kind: "survey", status: "completed", archived: true, sourceCount: 8, readinessScore: 90, tags: ["legacy"], updatedAt: "2026-12-01T10:00:00Z" },
];

describe("Round 13 (11 issues): Unified Research Hub Filtering, Health & Status Counts", () => {
  it("R13-01: excludes archived studies by default", () => {
    const res = filterAndSortResearchStudies(STUDIES, {});
    expect(res.items.map((s) => s.id)).not.toContain("st-4");
    expect(res.items).toHaveLength(3);
  });

  it("R13-02: includes archived studies only when includeArchived=true", () => {
    const res = filterAndSortResearchStudies(STUDIES, { includeArchived: true });
    expect(res.items).toHaveLength(4);
  });

  it("R13-03: filters by status facet directly from header status counts", () => {
    const res = filterAndSortResearchStudies(STUDIES, { status: "needs_attention" });
    expect(res.items.map((s) => s.id)).toEqual(["st-2"]);
  });

  it("R13-04: combines status + tag + keyword search simultaneously", () => {
    const res = filterAndSortResearchStudies(STUDIES, { tag: "rbac", query: "enterprise" });
    expect(res.items.map((s) => s.id)).toEqual(["st-1"]);
  });

  it("R13-05: filters by study kind (interview / survey / research)", () => {
    const res = filterAndSortResearchStudies(STUDIES, { kind: "survey" });
    expect(res.items.map((s) => s.id)).toEqual(["st-2"]);
  });

  it("R13-06: flags zero-source evidence gap on non-archived studies", () => {
    const res = filterAndSortResearchStudies(STUDIES, {});
    expect(res.evidenceGapIds).toEqual(["st-2"]);
  });

  it("R13-07: flags stale studies inactive for > 30 days", () => {
    const res = filterAndSortResearchStudies(STUDIES, { nowIso: "2026-12-14T04:00:00Z" });
    expect(res.staleIds).toEqual(["st-2"]);
  });

  it("R13-08: sorts by updatedAt descending by default", () => {
    const res = filterAndSortResearchStudies(STUDIES, {});
    expect(res.items.map((s) => s.id)).toEqual(["st-3", "st-1", "st-2"]);
  });

  it("R13-09: supports sorting by readinessScore descending", () => {
    const res = filterAndSortResearchStudies(STUDIES, { sortBy: "readiness" });
    expect(res.items.map((s) => s.id)).toEqual(["st-3", "st-1", "st-2"]);
  });

  it("R13-10: supports sorting alphabetically by title", () => {
    const res = filterAndSortResearchStudies(STUDIES, { sortBy: "title" });
    expect(res.items.map((s) => s.id)).toEqual(["st-3", "st-1", "st-2"]);
  });

  it("R13-11: computes accurate statusCounts across non-archived studies regardless of active status filter", () => {
    const res = filterAndSortResearchStudies(STUDIES, { status: "completed" });
    expect(res.statusCounts.in_progress).toBe(1);
    expect(res.statusCounts.needs_attention).toBe(1);
    expect(res.statusCounts.completed).toBe(1);
  });
});

describe("Round 14 (11 issues): Research Insight Board & Evidence Drawer UX", () => {
  const insights: InsightBoardItem[] = [
    {
      id: "ins-1",
      title: "RBAC setup slows enterprise activation",
      summary: "3 of 4 enterprise teams spent over 3 hours configuring roles.",
      confidenceTier: "high",
      confidenceScore: 88,
      simulatedOnly: false,
      tags: ["rbac", "onboarding"],
      quotes: [{ sourceLabel: "VP Eng (Interview #1)", text: "Permission setup takes three hours for every new workspace." }],
    },
    {
      id: "ins-2",
      title: "Simulated persona predicts export demand",
      summary: "Digital experts requested BibTeX and SRT exports.",
      confidenceTier: "medium",
      confidenceScore: 62,
      simulatedOnly: true,
      tags: ["export"],
      quotes: [{ sourceLabel: "Digital Expert D002", text: "Researchers need BibTeX and SRT exports out of the box." }],
    },
  ];

  it("R14-01: renders all insights with title, summary, and confidence tier badge", () => {
    render(<ResearchInsightBoard insights={insights} />);
    expect(screen.getByText("RBAC setup slows enterprise activation")).toBeTruthy();
    expect(screen.getByTestId("insight-confidence-ins-1").textContent).toContain("high");
  });

  it("R14-02: displays explicit simulated-evidence disclosure badge when simulatedOnly=true", () => {
    render(<ResearchInsightBoard insights={insights} />);
    expect(screen.getByTestId("insight-simulated-badge-ins-2")).toBeTruthy();
    expect(screen.queryByTestId("insight-simulated-badge-ins-1")).toBeNull();
  });

  it("R14-03: filters insights live by keyword search", () => {
    render(<ResearchInsightBoard insights={insights} />);
    fireEvent.change(screen.getByTestId("insight-board-search"), { target: { value: "BibTeX" } });
    expect(screen.queryByTestId("insight-card-ins-1")).toBeNull();
    expect(screen.getByTestId("insight-card-ins-2")).toBeTruthy();
  });

  it("R14-04: filters insights by confidence tier selector", () => {
    render(<ResearchInsightBoard insights={insights} />);
    fireEvent.change(screen.getByTestId("insight-board-tier-filter"), { target: { value: "high" } });
    expect(screen.getByTestId("insight-card-ins-1")).toBeTruthy();
    expect(screen.queryByTestId("insight-card-ins-2")).toBeNull();
  });

  it("R14-05: filters insights by clicking a tag pill", () => {
    render(<ResearchInsightBoard insights={insights} />);
    fireEvent.click(screen.getByTestId("insight-tag-pill-export"));
    expect(screen.queryByTestId("insight-card-ins-1")).toBeNull();
    expect(screen.getByTestId("insight-card-ins-2")).toBeTruthy();
  });

  it("R14-06: toggles expandable verbatim quote provenance drawer per insight", () => {
    render(<ResearchInsightBoard insights={insights} />);
    expect(screen.queryByTestId("insight-quotes-ins-1")).toBeNull();
    fireEvent.click(screen.getByTestId("insight-toggle-quotes-ins-1"));
    expect(screen.getByTestId("insight-quotes-ins-1").textContent).toContain("Permission setup takes three hours");
  });

  it("R14-07: copies clean insight Markdown to clipboard on one-click Copy button", async () => {
    const writeText = vi.fn(async (_s: string) => undefined);
    Object.defineProperty(navigator, "clipboard", { value: { writeText }, configurable: true });
    render(<ResearchInsightBoard insights={insights} />);
    fireEvent.click(screen.getByTestId("insight-copy-ins-1"));
    await waitFor(() => expect(writeText).toHaveBeenCalledTimes(1));
    expect(writeText.mock.calls[0]?.[0]).toContain("RBAC setup slows enterprise activation");
  });

  it("R14-08: renders clear-filters empty state when filters match zero insights", () => {
    render(<ResearchInsightBoard insights={insights} />);
    fireEvent.change(screen.getByTestId("insight-board-search"), { target: { value: "zzz-no-match" } });
    expect(screen.getByTestId("insight-board-empty")).toBeTruthy();
    fireEvent.click(screen.getByTestId("insight-board-reset-filters"));
    expect(screen.getByTestId("insight-card-ins-1")).toBeTruthy();
    expect(screen.getByTestId("insight-card-ins-2")).toBeTruthy();
  });

  it("R14-09: hides simulated insights when 'Real evidence only' toggle is enabled", () => {
    render(<ResearchInsightBoard insights={insights} />);
    fireEvent.click(screen.getByTestId("insight-board-real-only"));
    expect(screen.getByTestId("insight-card-ins-1")).toBeTruthy();
    expect(screen.queryByTestId("insight-card-ins-2")).toBeNull();
  });

  it("R14-10: displays accurate visible count vs total count", () => {
    render(<ResearchInsightBoard insights={insights} />);
    expect(screen.getByTestId("insight-board-count").textContent).toContain("2 / 2");
  });

  it("R14-11: sets aria-expanded correctly on quote drawer toggle button", () => {
    render(<ResearchInsightBoard insights={insights} />);
    const btn = screen.getByTestId("insight-toggle-quotes-ins-1");
    expect(btn.getAttribute("aria-expanded")).toBe("false");
    fireEvent.click(btn);
    expect(btn.getAttribute("aria-expanded")).toBe("true");
  });
});

describe("Round 15 (11 issues): Survey & Interview Readiness Pre-Flight Checklist UI", () => {
  const issues: PreflightIssueItem[] = [
    { id: "iss-1", severity: "error", code: "CYCLE_DETECTED", targetId: "q2", message: "Skip logic forms a loop at Q2", suggestion: "Remove backward jump" },
    { id: "iss-2", severity: "warning", code: "LEADING_QUESTION", targetId: "q4", message: "Leading wording in Q4", suggestion: "Reframe neutrally" },
  ];

  it("R15-01: displays readiness score prominently", () => {
    render(<ResearchPreflightPanel score={72} estimatedMinutes={8} issues={issues} />);
    expect(screen.getByTestId("preflight-score").textContent).toContain("72");
  });

  it("R15-02: displays estimated respondent duration", () => {
    render(<ResearchPreflightPanel score={72} estimatedMinutes={8} issues={issues} />);
    expect(screen.getByTestId("preflight-duration").textContent).toContain("8 min");
  });

  it("R15-03: groups blocking errors separately from non-blocking warnings", () => {
    render(<ResearchPreflightPanel score={72} estimatedMinutes={8} issues={issues} />);
    expect(screen.getByTestId("preflight-error-count").textContent).toContain("1");
    expect(screen.getByTestId("preflight-warning-count").textContent).toContain("1");
  });

  it("R15-04: invokes onJumpToTarget callback when user clicks Jump button on an issue", () => {
    const onJump = vi.fn();
    render(<ResearchPreflightPanel score={72} estimatedMinutes={8} issues={issues} onJumpToTarget={onJump} />);
    fireEvent.click(screen.getByTestId("preflight-jump-iss-1"));
    expect(onJump).toHaveBeenCalledWith("q2");
  });

  it("R15-05: renders actionable suggestion text when present", () => {
    render(<ResearchPreflightPanel score={72} estimatedMinutes={8} issues={issues} />);
    expect(screen.getByText("Remove backward jump")).toBeTruthy();
  });

  it("R15-06: disables launch CTA when blocking errors exist", () => {
    render(<ResearchPreflightPanel score={72} estimatedMinutes={8} issues={issues} onLaunch={vi.fn()} />);
    expect((screen.getByTestId("preflight-launch-btn") as HTMLButtonElement).disabled).toBe(true);
  });

  it("R15-07: enables launch CTA when zero blocking errors exist (even with warnings)", () => {
    const onLaunch = vi.fn();
    render(<ResearchPreflightPanel score={92} estimatedMinutes={6} issues={[issues[1]!]} onLaunch={onLaunch} />);
    const btn = screen.getByTestId("preflight-launch-btn") as HTMLButtonElement;
    expect(btn.disabled).toBe(false);
    fireEvent.click(btn);
    expect(onLaunch).toHaveBeenCalledTimes(1);
  });

  it("R15-08: renders clean all-clear state when issues list is empty", () => {
    render(<ResearchPreflightPanel score={100} estimatedMinutes={5} issues={[]} />);
    expect(screen.getByTestId("preflight-all-clear")).toBeTruthy();
  });

  it("R15-09: displays simulated-panel disclosure banner when containsSimulatedExperts=true", () => {
    render(<ResearchPreflightPanel score={100} estimatedMinutes={5} issues={[]} containsSimulatedExperts />);
    expect(screen.getByTestId("preflight-simulated-notice")).toBeTruthy();
  });

  it("R15-10: announces readiness status via role='status' for screen readers", () => {
    render(<ResearchPreflightPanel score={100} estimatedMinutes={5} issues={[]} />);
    expect(screen.getByRole("status")).toBeTruthy();
  });

  it("R15-11: clamps out-of-range scores safely to 0-100", () => {
    render(<ResearchPreflightPanel score={140} estimatedMinutes={5} issues={[]} />);
    expect(screen.getByTestId("preflight-score").textContent).toContain("100");
  });
});

describe("Round 16 (11 issues): High-Volume Performance & Immutability Stress Benchmarks", () => {
  const bigStudies: ResearchStudyCard[] = Array.from({ length: 1500 }, (_, i) => ({
    id: `st-${i}`,
    title: `Study ${i} ${i % 3 === 0 ? "Enterprise RBAC" : "Onboarding"}`,
    kind: i % 3 === 0 ? "interview" : i % 3 === 1 ? "survey" : "research",
    status: i % 4 === 0 ? "needs_attention" : i % 2 === 0 ? "completed" : "in_progress",
    archived: i % 10 === 0,
    sourceCount: i % 7 === 0 ? 0 : (i % 15) + 1,
    readinessScore: 50 + (i % 51),
    tags: i % 2 === 0 ? ["rbac", "q3"] : ["pricing"],
    updatedAt: new Date(Date.UTC(2026, 11, 14) - i * 3_600_000).toISOString(),
  }));

  it("R16-01: filters & sorts 1,500 studies in < 60ms", () => {
    const t0 = performance.now();
    const res = filterAndSortResearchStudies(bigStudies, { query: "RBAC", tag: "rbac", sortBy: "readiness" });
    expect(res.items.length).toBeGreaterThan(100);
    expect(performance.now() - t0).toBeLessThan(60);
  });

  it("R16-02: never mutates the caller's input studies array", () => {
    const snapshot = bigStudies.map((s) => s.id);
    filterAndSortResearchStudies(bigStudies, { sortBy: "title" });
    expect(bigStudies.map((s) => s.id)).toEqual(snapshot);
  });

  it("R16-03: handles 1,500 studies statusCounts aggregation accurately", () => {
    const res = filterAndSortResearchStudies(bigStudies, {});
    const sum = res.statusCounts.in_progress + res.statusCounts.needs_attention + res.statusCounts.completed;
    expect(sum).toBe(1350); // 150 archived excluded
  });

  it("R16-04: handles empty search whitespace cleanly without filtering out items", () => {
    const res = filterAndSortResearchStudies(STUDIES, { query: "    " });
    expect(res.items).toHaveLength(3);
  });

  it("R16-05: handles CJK titles in study search accurately", () => {
    const res = filterAndSortResearchStudies([
      ...STUDIES,
      { id: "cn-1", title: "企业权限调研", kind: "interview", status: "in_progress", archived: false, sourceCount: 3, readinessScore: 85, tags: ["权限"], updatedAt: "2026-12-14T00:00:00Z" },
    ], { query: "权限" });
    expect(res.items.map((s) => s.id)).toEqual(["cn-1"]);
  });

  it("R16-06: handles invalid ISO dates in stale calculation without throwing", () => {
    const res = filterAndSortResearchStudies([
      { ...STUDIES[0]!, updatedAt: "not-a-date" },
    ], { nowIso: "2026-12-14T00:00:00Z" });
    expect(res.staleIds).toEqual([]);
  });

  it("R16-07: InsightBoard renders 100 insights smoothly within budget", () => {
    const many: InsightBoardItem[] = Array.from({ length: 100 }, (_, i) => ({
      id: `ins-${i}`,
      title: `Insight #${i}`,
      summary: `Summary for insight ${i}`,
      confidenceTier: i % 3 === 0 ? "high" : "medium",
      confidenceScore: 70 + (i % 30),
      simulatedOnly: i % 5 === 0,
      tags: ["ux", `tag-${i % 4}`],
      quotes: [{ sourceLabel: `Source ${i}`, text: `Quote text ${i}` }],
    }));
    const t0 = performance.now();
    render(<ResearchInsightBoard insights={many} />);
    expect(screen.getByTestId("insight-board-count").textContent).toContain("100 / 100");
    expect(performance.now() - t0).toBeLessThan(1000);
  });

  it("R16-08: PreflightPanel handles 50 issues cleanly", () => {
    const manyIssues: PreflightIssueItem[] = Array.from({ length: 50 }, (_, i) => ({
      id: `iss-${i}`,
      severity: i < 5 ? "error" : "warning",
      code: "CHECK",
      targetId: `q-${i}`,
      message: `Issue ${i}`,
    }));
    render(<ResearchPreflightPanel score={20} estimatedMinutes={15} issues={manyIssues} />);
    expect(screen.getByTestId("preflight-error-count").textContent).toContain("5");
    expect(screen.getByTestId("preflight-warning-count").textContent).toContain("45");
  });

  it("R16-09: tag filter is case-insensitive on Research Hub", () => {
    const res = filterAndSortResearchStudies(STUDIES, { tag: "RBAC" });
    expect(res.items.map((s) => s.id).sort()).toEqual(["st-1", "st-3"]);
  });

  it("R16-10: deterministic tie-breaking on identical readinessScore", () => {
    const res = filterAndSortResearchStudies([
      { ...STUDIES[0]!, id: "b", readinessScore: 80 },
      { ...STUDIES[1]!, id: "a", readinessScore: 80 },
    ], { sortBy: "readiness" });
    expect(res.items.map((s) => s.id)).toEqual(["a", "b"]);
  });

  it("R16-11: returns empty items & zeroed statusCounts on empty input", () => {
    const res = filterAndSortResearchStudies([], {});
    expect(res.items).toEqual([]);
    expect(res.statusCounts).toEqual({ in_progress: 0, needs_attention: 0, completed: 0 });
  });
});
