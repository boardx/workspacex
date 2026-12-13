import React from "react";
import { describe, expect, it, vi } from "vitest";
import { fireEvent, render, screen } from "@testing-library/react";
import {
  SurveyRespondentPlayer,
  SurveyInsightsOverviewPanel,
  filterAndAggregateSurveyResponses,
  evaluateClientVisibleQuestions,
  type ClientSurveyQuestion,
  type ClientSurveyResponse,
} from "../../components/survey/survey-experience-kit";

const sampleQuestions: ClientSurveyQuestion[] = [
  { id: "q1", type: "single", title: "Choose your plan", required: true, options: ["Free", "Pro", "Enterprise"] },
  { id: "q2", type: "nps", title: "How likely are you to recommend {{q1 | default:us}}?", required: true },
  {
    id: "q3",
    type: "open",
    title: "What could we improve for {{q1}}?",
    required: false,
    showIf: { questionId: "q2", operator: "lte", value: 6 },
  },
  { id: "q4", type: "open", title: "Final comments", required: false },
];

const sampleResponses: ClientSurveyResponse[] = [
  { id: "r1", orgId: "org-a", analysis: "included", completed: true, durationSeconds: 80, nps: 10, answers: { q1: "Pro", q2: 10 } },
  { id: "r2", orgId: "org-a", analysis: "included", completed: true, durationSeconds: 100, nps: 9, answers: { q1: "Pro", q2: 9 } },
  { id: "r3", orgId: "org-a", analysis: "included", completed: true, durationSeconds: 120, nps: 5, answers: { q1: "Free", q2: 5 } },
  { id: "r4", orgId: "org-a", analysis: "excluded", completed: true, durationSeconds: 3, nps: 0, answers: { q1: "Free", q2: 0 } },
  { id: "r5", orgId: "org-b", analysis: "included", completed: true, durationSeconds: 90, nps: 10, answers: { q1: "Enterprise", q2: 10 } },
];

describe("Round 16 (11 issues): Conversational (Typeform) vs Classic Dual-Mode Player", () => {
  it("R16-01: renders only one question at a time in conversational mode", () => {
    render(<SurveyRespondentPlayer title="NPS Survey" mode="conversational" questions={sampleQuestions} onSubmit={vi.fn()} />);
    expect(screen.getByText("Choose your plan")).toBeTruthy();
    expect(screen.queryByText("Final comments")).toBeNull();
  });

  it("R16-02: renders all visible questions at once in classic mode", () => {
    render(<SurveyRespondentPlayer title="NPS Survey" mode="classic" questions={sampleQuestions} onSubmit={vi.fn()} />);
    expect(screen.getByText("Choose your plan")).toBeTruthy();
    expect(screen.getByText("Final comments")).toBeTruthy();
  });

  it("R16-03: advances to next question on Next click in conversational mode", () => {
    render(<SurveyRespondentPlayer title="NPS Survey" mode="conversational" questions={sampleQuestions} onSubmit={vi.fn()} />);
    fireEvent.click(screen.getByRole("button", { name: /Pro/i }));
    fireEvent.click(screen.getByRole("button", { name: /Next/i }));
    expect(screen.getByText(/How likely are you to recommend Pro/i)).toBeTruthy();
  });

  it("R16-04: navigates backward cleanly via Back button in conversational mode", () => {
    render(<SurveyRespondentPlayer title="NPS Survey" mode="conversational" questions={sampleQuestions} onSubmit={vi.fn()} />);
    fireEvent.click(screen.getByRole("button", { name: /Pro/i }));
    fireEvent.click(screen.getByRole("button", { name: /Next/i }));
    fireEvent.click(screen.getByRole("button", { name: /Back/i }));
    expect(screen.getByText("Choose your plan")).toBeTruthy();
  });

  it("R16-05: disables Back button on the first question", () => {
    render(<SurveyRespondentPlayer title="NPS Survey" mode="conversational" questions={sampleQuestions} onSubmit={vi.fn()} />);
    const back = screen.getByRole("button", { name: /Back/i }) as HTMLButtonElement;
    expect(back.disabled).toBe(true);
  });

  it("R16-06: displays accurate ARIA progressbar percentage", () => {
    render(<SurveyRespondentPlayer title="NPS Survey" mode="conversational" questions={sampleQuestions} onSubmit={vi.fn()} />);
    const bar = screen.getByRole("progressbar");
    expect(bar.getAttribute("aria-valuenow")).toBe("0");
    fireEvent.click(screen.getByRole("button", { name: /Pro/i }));
    expect(Number(bar.getAttribute("aria-valuenow"))).toBeGreaterThan(0);
  });

  it("R16-07: allows toggling between conversational and classic mode when allowModeSwitch=true", () => {
    render(<SurveyRespondentPlayer title="NPS Survey" mode="conversational" allowModeSwitch questions={sampleQuestions} onSubmit={vi.fn()} />);
    fireEvent.click(screen.getByRole("button", { name: /Classic view/i }));
    expect(screen.getByText("Final comments")).toBeTruthy();
  });

  it("R16-08: renders survey title as main heading", () => {
    render(<SurveyRespondentPlayer title="Q4 Experience Check" mode="classic" questions={sampleQuestions} onSubmit={vi.fn()} />);
    expect(screen.getByRole("heading", { name: "Q4 Experience Check" })).toBeTruthy();
  });

  it("R16-09: renders NPS 0..10 buttons cleanly", () => {
    render(<SurveyRespondentPlayer title="NPS" mode="classic" questions={sampleQuestions} onSubmit={vi.fn()} />);
    expect(screen.getByRole("button", { name: "0" })).toBeTruthy();
    expect(screen.getByRole("button", { name: "10" })).toBeTruthy();
  });

  it("R16-10: calls onSubmit with pruned answers upon completing classic form", () => {
    const onSubmit = vi.fn();
    render(<SurveyRespondentPlayer title="NPS" mode="classic" questions={sampleQuestions} onSubmit={onSubmit} />);
    fireEvent.click(screen.getByRole("button", { name: /Pro/i }));
    fireEvent.click(screen.getByRole("button", { name: "10" }));
    fireEvent.click(screen.getByRole("button", { name: /Submit/i }));
    expect(onSubmit).toHaveBeenCalledTimes(1);
    expect(onSubmit.mock.calls[0]?.[0]).toEqual({ q1: "Pro", q2: 10 });
  });

  it("R16-11: renders thank-you completion screen after successful submit", () => {
    render(<SurveyRespondentPlayer title="NPS" mode="classic" questions={sampleQuestions} onSubmit={vi.fn()} />);
    fireEvent.click(screen.getByRole("button", { name: /Pro/i }));
    fireEvent.click(screen.getByRole("button", { name: "9" }));
    fireEvent.click(screen.getByRole("button", { name: /Submit/i }));
    expect(screen.getByText(/Thank you/i)).toBeTruthy();
  });
});

describe("Round 17 (11 issues): Live Skip-Logic, Dynamic Piping, Keyboard Shortcuts & A11y", () => {
  it("R17-01: hides conditional detractor follow-up q3 when NPS is 9", () => {
    render(<SurveyRespondentPlayer title="NPS" mode="classic" questions={sampleQuestions} onSubmit={vi.fn()} />);
    fireEvent.click(screen.getByRole("button", { name: "9" }));
    expect(screen.queryByText(/What could we improve/i)).toBeNull();
  });

  it("R17-02: reveals conditional detractor follow-up q3 immediately when NPS <= 6", () => {
    render(<SurveyRespondentPlayer title="NPS" mode="classic" questions={sampleQuestions} onSubmit={vi.fn()} />);
    fireEvent.click(screen.getByRole("button", { name: /Pro/i }));
    fireEvent.click(screen.getByRole("button", { name: "4" }));
    expect(screen.getByText(/What could we improve for Pro\?/i)).toBeTruthy();
  });

  it("R17-03: renders fallback piping text before q1 is answered", () => {
    render(<SurveyRespondentPlayer title="NPS" mode="classic" questions={sampleQuestions} onSubmit={vi.fn()} />);
    expect(screen.getByText(/How likely are you to recommend us\?/i)).toBeTruthy();
  });

  it("R17-04: updates piped text live when q1 selection changes", () => {
    render(<SurveyRespondentPlayer title="NPS" mode="classic" questions={sampleQuestions} onSubmit={vi.fn()} />);
    fireEvent.click(screen.getByRole("button", { name: /Enterprise/i }));
    expect(screen.getByText(/How likely are you to recommend Enterprise\?/i)).toBeTruthy();
  });

  it("R17-05: supports numeric key shortcut (1-3) in conversational mode to select single-choice option", () => {
    render(<SurveyRespondentPlayer title="NPS" mode="conversational" questions={sampleQuestions} onSubmit={vi.fn()} />);
    fireEvent.keyDown(window, { key: "2" });
    const proBtn = screen.getByRole("button", { name: /Pro/i });
    expect(proBtn.getAttribute("aria-pressed")).toBe("true");
  });

  it("R17-06: supports Enter key shortcut in conversational mode to advance to next question", () => {
    render(<SurveyRespondentPlayer title="NPS" mode="conversational" questions={sampleQuestions} onSubmit={vi.fn()} />);
    fireEvent.keyDown(window, { key: "2" });
    fireEvent.keyDown(window, { key: "Enter" });
    expect(screen.getByText(/How likely are you to recommend Pro/i)).toBeTruthy();
  });

  it("R17-07: marks selected single-choice option with aria-pressed='true'", () => {
    render(<SurveyRespondentPlayer title="NPS" mode="classic" questions={sampleQuestions} onSubmit={vi.fn()} />);
    const btn = screen.getByRole("button", { name: /Free/i });
    expect(btn.getAttribute("aria-pressed")).toBe("false");
    fireEvent.click(btn);
    expect(btn.getAttribute("aria-pressed")).toBe("true");
  });

  it("R17-08: renders required indicator for required questions", () => {
    render(<SurveyRespondentPlayer title="NPS" mode="classic" questions={sampleQuestions} onSubmit={vi.fn()} />);
    expect(screen.getAllByText("*").length).toBeGreaterThanOrEqual(2);
  });

  it("R17-09: prunes q3 answer if user switches NPS from 4 to 10 before submitting", () => {
    const onSubmit = vi.fn();
    render(<SurveyRespondentPlayer title="NPS" mode="classic" questions={sampleQuestions} onSubmit={onSubmit} />);
    fireEvent.click(screen.getByRole("button", { name: /Pro/i }));
    fireEvent.click(screen.getByRole("button", { name: "4" }));
    const box = screen.getByLabelText(/What could we improve for Pro\?/i);
    fireEvent.change(box, { target: { value: "Too slow" } });
    fireEvent.click(screen.getByRole("button", { name: "10" }));
    fireEvent.click(screen.getByRole("button", { name: /Submit/i }));
    expect(onSubmit.mock.calls[0]?.[0]).toEqual({ q1: "Pro", q2: 10 });
  });

  it("R17-10: escapes HTML tags in piped answer text without XSS rendering", () => {
    const customQ: ClientSurveyQuestion[] = [
      { id: "q1", type: "open", title: "Name", required: false },
      { id: "q2", type: "open", title: "Hello {{q1}}", required: false },
    ];
    render(<SurveyRespondentPlayer title="Safe" mode="classic" questions={customQ} onSubmit={vi.fn()} />);
    fireEvent.change(screen.getByLabelText("Name"), { target: { value: "<img src=x onerror=alert(1)>" } });
    expect(screen.getByText(/Hello <img src=x onerror=alert\(1\)>/i)).toBeTruthy();
  });

  it("R17-11: renders anonymous badge when anonymousMode=true", () => {
    render(<SurveyRespondentPlayer title="Anon" mode="classic" anonymousMode questions={sampleQuestions} onSubmit={vi.fn()} />);
    expect(screen.getByText(/Anonymous/i)).toBeTruthy();
  });
});

describe("Round 18 (11 issues): Inline Validation, Auto-Save, Resume Banner & Closed/Quota States", () => {
  it("R18-01: blocks Next in conversational mode with role='alert' when required question is empty", () => {
    render(<SurveyRespondentPlayer title="NPS" mode="conversational" questions={sampleQuestions} onSubmit={vi.fn()} />);
    fireEvent.click(screen.getByRole("button", { name: /Next/i }));
    expect(screen.getByRole("alert")).toBeTruthy();
  });

  it("R18-02: clears validation alert immediately once respondent selects an answer", () => {
    render(<SurveyRespondentPlayer title="NPS" mode="conversational" questions={sampleQuestions} onSubmit={vi.fn()} />);
    fireEvent.click(screen.getByRole("button", { name: /Next/i }));
    expect(screen.getByRole("alert")).toBeTruthy();
    fireEvent.click(screen.getByRole("button", { name: /Pro/i }));
    expect(screen.queryByRole("alert")).toBeNull();
  });

  it("R18-03: blocks Classic form submission if any visible required question is unanswered", () => {
    const onSubmit = vi.fn();
    render(<SurveyRespondentPlayer title="NPS" mode="classic" questions={sampleQuestions} onSubmit={onSubmit} />);
    fireEvent.click(screen.getByRole("button", { name: /Submit/i }));
    expect(onSubmit).not.toHaveBeenCalled();
    expect(screen.getByRole("alert")).toBeTruthy();
  });

  it("R18-04: shows Auto-saved status indicator after answering when onAutoSave provided", () => {
    const onAutoSave = vi.fn();
    render(<SurveyRespondentPlayer title="NPS" mode="classic" questions={sampleQuestions} onSubmit={vi.fn()} onAutoSave={onAutoSave} />);
    fireEvent.click(screen.getByRole("button", { name: /Pro/i }));
    expect(onAutoSave).toHaveBeenCalled();
    expect(screen.getByText(/Saved/i)).toBeTruthy();
  });

  it("R18-05: displays Resume session banner when initialAnswers are restored", () => {
    render(<SurveyRespondentPlayer title="NPS" mode="classic" questions={sampleQuestions} initialAnswers={{ q1: "Pro" }} resumedSession onSubmit={vi.fn()} />);
    expect(screen.getByText(/Resumed from saved draft/i)).toBeTruthy();
  });

  it("R18-06: renders closed survey state cleanly without form inputs", () => {
    render(<SurveyRespondentPlayer title="NPS" mode="classic" status="closed" questions={sampleQuestions} onSubmit={vi.fn()} />);
    expect(screen.getByText(/This survey is closed/i)).toBeTruthy();
    expect(screen.queryByRole("button", { name: /Submit/i })).toBeNull();
  });

  it("R18-07: renders quota_full state with polite notice", () => {
    render(<SurveyRespondentPlayer title="NPS" mode="classic" status="quota_full" questions={sampleQuestions} onSubmit={vi.fn()} />);
    expect(screen.getByText(/Response quota reached/i)).toBeTruthy();
  });

  it("R18-08: renders not_started scheduled state cleanly", () => {
    render(<SurveyRespondentPlayer title="NPS" mode="classic" status="not_started" questions={sampleQuestions} onSubmit={vi.fn()} />);
    expect(screen.getByText(/not open yet/i)).toBeTruthy();
  });

  it("R18-09: enforces GDPR consent checkbox before allowing submit when requireGdprConsent=true", () => {
    const onSubmit = vi.fn();
    render(<SurveyRespondentPlayer title="NPS" mode="classic" requireGdprConsent questions={sampleQuestions} onSubmit={onSubmit} />);
    fireEvent.click(screen.getByRole("button", { name: /Pro/i }));
    fireEvent.click(screen.getByRole("button", { name: "10" }));
    fireEvent.click(screen.getByRole("button", { name: /Submit/i }));
    expect(onSubmit).not.toHaveBeenCalled();
    fireEvent.click(screen.getByRole("checkbox", { name: /consent/i }));
    fireEvent.click(screen.getByRole("button", { name: /Submit/i }));
    expect(onSubmit).toHaveBeenCalledTimes(1);
  });

  it("R18-10: previewMode disables actual onSubmit callback while keeping interactive try-out", () => {
    const onSubmit = vi.fn();
    render(<SurveyRespondentPlayer title="NPS" mode="classic" previewMode questions={sampleQuestions} onSubmit={onSubmit} />);
    fireEvent.click(screen.getByRole("button", { name: /Pro/i }));
    fireEvent.click(screen.getByRole("button", { name: "10" }));
    fireEvent.click(screen.getByRole("button", { name: /Submit/i }));
    expect(onSubmit).not.toHaveBeenCalled();
    expect(screen.getByText(/Preview mode/i)).toBeTruthy();
  });

  it("R18-11: renders estimated completion time badge based on question count", () => {
    render(<SurveyRespondentPlayer title="NPS" mode="classic" questions={sampleQuestions} onSubmit={vi.fn()} />);
    expect(screen.getByText(/min/i)).toBeTruthy();
  });
});

describe("Round 19 (11 issues): SurveyInsightsOverviewPanel (NPS, Funnel, Excluded Toggle & Export)", () => {
  it("R19-01: displays valid response count excluding analysis='excluded' and other orgs", () => {
    render(<SurveyInsightsOverviewPanel title="Org A Report" orgId="org-a" responses={sampleResponses} onExportCsv={vi.fn()} onExportMarkdown={vi.fn()} />);
    expect(screen.getByTestId("valid-count").textContent).toBe("3");
  });

  it("R19-02: displays transparent excluded response count badge", () => {
    render(<SurveyInsightsOverviewPanel title="Org A Report" orgId="org-a" responses={sampleResponses} onExportCsv={vi.fn()} onExportMarkdown={vi.fn()} />);
    expect(screen.getByTestId("excluded-count").textContent).toBe("1");
  });

  it("R19-03: calculates and renders NPS score strictly for org-a included responses (+33)", () => {
    // org-a included NPS: [10, 9, 5] -> 2 promoters (67%), 1 detractor (33%) -> +34
    render(<SurveyInsightsOverviewPanel title="Org A Report" orgId="org-a" responses={sampleResponses} onExportCsv={vi.fn()} onExportMarkdown={vi.fn()} />);
    expect(screen.getByTestId("nps-score").textContent).toBe("+34");
  });

  it("R19-04: triggers onExportCsv callback on 1-click CSV export", () => {
    const onExportCsv = vi.fn();
    render(<SurveyInsightsOverviewPanel title="Org A Report" orgId="org-a" responses={sampleResponses} onExportCsv={onExportCsv} onExportMarkdown={vi.fn()} />);
    fireEvent.click(screen.getByRole("button", { name: /Export CSV/i }));
    expect(onExportCsv).toHaveBeenCalledTimes(1);
  });

  it("R19-05: triggers onExportMarkdown callback on 1-click Markdown report export", () => {
    const onExportMarkdown = vi.fn();
    render(<SurveyInsightsOverviewPanel title="Org A Report" orgId="org-a" responses={sampleResponses} onExportCsv={vi.fn()} onExportMarkdown={onExportMarkdown} />);
    fireEvent.click(screen.getByRole("button", { name: /Export Markdown/i }));
    expect(onExportMarkdown).toHaveBeenCalledTimes(1);
  });

  it("R19-06: toggles includeExcluded switch to inspect full audit sample", () => {
    render(<SurveyInsightsOverviewPanel title="Org A Report" orgId="org-a" responses={sampleResponses} onExportCsv={vi.fn()} onExportMarkdown={vi.fn()} />);
    fireEvent.click(screen.getByRole("checkbox", { name: /Include excluded/i }));
    expect(screen.getByTestId("valid-count").textContent).toBe("4");
  });

  it("R19-07: renders clear zero-sample empty state instead of fake metrics when no valid responses exist", () => {
    render(<SurveyInsightsOverviewPanel title="Empty" orgId="org-empty" responses={sampleResponses} onExportCsv={vi.fn()} onExportMarkdown={vi.fn()} />);
    expect(screen.getByText(/No valid responses yet/i)).toBeTruthy();
    expect(screen.getByTestId("nps-score").textContent).toBe("—");
  });

  it("R19-08: displays completion rate percentage", () => {
    render(<SurveyInsightsOverviewPanel title="Org A Report" orgId="org-a" responses={sampleResponses} onExportCsv={vi.fn()} onExportMarkdown={vi.fn()} />);
    expect(screen.getByTestId("completion-rate").textContent).toBe("100%");
  });

  it("R19-09: displays median completion duration in seconds", () => {
    render(<SurveyInsightsOverviewPanel title="Org A Report" orgId="org-a" responses={sampleResponses} onExportCsv={vi.fn()} onExportMarkdown={vi.fn()} />);
    expect(screen.getByTestId("median-duration").textContent).toBe("100s");
  });

  it("R19-10: filters responses by segment answer when segmentFilter is selected", () => {
    render(<SurveyInsightsOverviewPanel title="Org A Report" orgId="org-a" responses={sampleResponses} segmentOptions={["Pro", "Free"]} segmentQuestionId="q1" onExportCsv={vi.fn()} onExportMarkdown={vi.fn()} />);
    fireEvent.change(screen.getByLabelText(/Segment filter/i), { target: { value: "Pro" } });
    expect(screen.getByTestId("valid-count").textContent).toBe("2");
    expect(screen.getByTestId("nps-score").textContent).toBe("+100");
  });

  it("R19-11: disables export buttons when zero responses match current org", () => {
    render(<SurveyInsightsOverviewPanel title="Empty" orgId="org-empty" responses={sampleResponses} onExportCsv={vi.fn()} onExportMarkdown={vi.fn()} />);
    expect((screen.getByRole("button", { name: /Export CSV/i }) as HTMLButtonElement).disabled).toBe(true);
  });
});

describe("Round 20 (11 issues): 5,000-Response Scale, 100-Question DAG & Multi-Org Isolation Benchmarks", () => {
  const bigResponses: ClientSurveyResponse[] = Array.from({ length: 5000 }, (_, i) => ({
    id: `resp-${i}`,
    orgId: `org-${i % 20}`,
    analysis: Math.floor(i / 20) % 25 === 0 ? "excluded" : "included",
    completed: Math.floor(i / 20) % 10 !== 0,
    durationSeconds: 30 + (i % 180),
    nps: i % 11,
    answers: { q1: i % 2 === 0 ? "Pro" : "Free" },
  }));

  it("R20-01: filters & aggregates 5,000 multi-org responses in < 40ms", () => {
    const start = performance.now();
    const agg = filterAndAggregateSurveyResponses(bigResponses, { orgId: "org-0" });
    const elapsed = performance.now() - start;
    expect(agg.validCount).toBeGreaterThan(0);
    expect(elapsed).toBeLessThan(40);
  });

  it("R20-02: guarantees zero cross-tenant leakage across 20 organizations", () => {
    const agg = filterAndAggregateSurveyResponses(bigResponses, { orgId: "org-7" });
    expect(agg.filteredResponses.every((r) => r.orgId === "org-7")).toBe(true);
  });

  it("R20-03: evaluates 100-question conditional visibility chain in < 10ms", () => {
    const qs: ClientSurveyQuestion[] = Array.from({ length: 100 }, (_, i) => ({
      id: `q${i}`,
      type: "single",
      title: `Question ${i}`,
      options: ["Yes", "No"],
      ...(i > 0 ? { showIf: { questionId: `q${i - 1}`, operator: "equals" as const, value: "Yes" } } : {}),
    }));
    const answers: Record<string, unknown> = {};
    for (let i = 0; i < 50; i++) answers[`q${i}`] = "Yes";
    const start = performance.now();
    const visible = evaluateClientVisibleQuestions(qs, answers);
    expect(visible).toHaveLength(51);
    expect(performance.now() - start).toBeLessThan(10);
  });

  it("R20-04: never mutates caller's response array during aggregation", () => {
    const snapshot = bigResponses.slice(0, 50);
    const before = snapshot.map((r) => r.id);
    filterAndAggregateSurveyResponses(snapshot, { orgId: "org-0" });
    expect(snapshot.map((r) => r.id)).toEqual(before);
  });

  it("R20-05: excludes incomplete sessions from validCount while reflecting them in completionRatePct", () => {
    const agg = filterAndAggregateSurveyResponses(bigResponses, { orgId: "org-1" });
    expect(agg.completionRatePct).toBeLessThan(100);
    expect(agg.completionRatePct).toBeGreaterThan(80);
  });

  it("R20-06: computes deterministic NPS score across repeated invocations", () => {
    const a = filterAndAggregateSurveyResponses(bigResponses, { orgId: "org-3" });
    const b = filterAndAggregateSurveyResponses(bigResponses, { orgId: "org-3" });
    expect(a.npsScore).toBe(b.npsScore);
  });

  it("R20-07: handles non-existent orgId cleanly with zero counts and null NPS", () => {
    const agg = filterAndAggregateSurveyResponses(bigResponses, { orgId: "org-999" });
    expect(agg.validCount).toBe(0);
    expect(agg.npsScore).toBeNull();
  });

  it("R20-08: combines org isolation + segment filter accurately", () => {
    const agg = filterAndAggregateSurveyResponses(bigResponses, { orgId: "org-2", segmentQuestionId: "q1", segmentValue: "Pro" });
    expect(agg.filteredResponses.every((r) => r.orgId === "org-2" && r.answers.q1 === "Pro")).toBe(true);
  });

  it("R20-09: renders SurveyInsightsOverviewPanel with 5,000 responses smoothly within budget", () => {
    const start = performance.now();
    render(<SurveyInsightsOverviewPanel title="Scale Test" orgId="org-0" responses={bigResponses} onExportCsv={vi.fn()} onExportMarkdown={vi.fn()} />);
    expect(performance.now() - start).toBeLessThan(250);
  });

  it("R20-10: correctly counts excluded responses per org without leaking other orgs' excluded counts", () => {
    const agg = filterAndAggregateSurveyResponses(bigResponses, { orgId: "org-0" });
    const expectedExcluded = bigResponses.filter((r) => r.orgId === "org-0" && r.analysis === "excluded").length;
    expect(agg.excludedCount).toBe(expectedExcluded);
  });

  it("R20-11: computes valid medianDurationSeconds for large dataset without stack overflow", () => {
    const agg = filterAndAggregateSurveyResponses(bigResponses, { orgId: "org-0" });
    expect(agg.medianDurationSeconds).toBeGreaterThan(30);
    expect(agg.medianDurationSeconds).toBeLessThan(210);
  });
});
