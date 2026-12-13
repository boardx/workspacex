"use client";

import React, { useEffect, useMemo, useState } from "react";

export interface ClientShowIfRule {
  questionId: string;
  operator: "equals" | "not_equals" | "lte" | "gte";
  value: string | number;
}

export interface ClientSurveyQuestion {
  id: string;
  type: "single" | "nps" | "open";
  title: string;
  required?: boolean;
  options?: string[];
  showIf?: ClientShowIfRule;
}

export interface ClientSurveyResponse {
  id: string;
  orgId: string;
  analysis: "included" | "excluded";
  completed: boolean;
  durationSeconds: number;
  nps?: number;
  answers: Record<string, unknown>;
}

export interface ClientSurveyAggregate {
  filteredResponses: ClientSurveyResponse[];
  validCount: number;
  excludedCount: number;
  completionRatePct: number;
  medianDurationSeconds: number | null;
  npsScore: number | null;
}

function evalShowIf(rule: ClientShowIfRule, answers: Record<string, unknown>): boolean {
  const actual = answers[rule.questionId];
  switch (rule.operator) {
    case "equals":
      return actual === rule.value;
    case "not_equals":
      return actual !== rule.value;
    case "lte":
      return typeof actual === "number" && typeof rule.value === "number" && actual <= rule.value;
    case "gte":
      return typeof actual === "number" && typeof rule.value === "number" && actual >= rule.value;
  }
}

/** Evaluates client-side visible question list in O(n) respecting showIf rules. */
export function evaluateClientVisibleQuestions(
  questions: readonly ClientSurveyQuestion[],
  answers: Record<string, unknown>,
): ClientSurveyQuestion[] {
  const visible: ClientSurveyQuestion[] = [];
  const visibleIds = new Set<string>();
  for (const q of questions) {
    if (!q.showIf) {
      visible.push(q);
      visibleIds.add(q.id);
      continue;
    }
    if (visibleIds.has(q.showIf.questionId) && evalShowIf(q.showIf, answers)) {
      visible.push(q);
      visibleIds.add(q.id);
    }
  }
  return visible;
}

/** Single-pass plain-text piping interpolation (React auto-escapes rendered text nodes). */
function interpolateClientPiping(template: string, answers: Record<string, unknown>): string {
  return template.replace(/\{\{\s*([^}|]+?)(?:\s*\|\s*default:([^}]*))?\s*\}\}/g, (_m, rawKey: string, rawFallback?: string) => {
    const val = answers[rawKey.trim()];
    if (val === undefined || val === null || (typeof val === "string" && val.trim() === "")) {
      return rawFallback?.trim() ?? "";
    }
    return String(val);
  });
}

function isAnswerFilled(value: unknown): boolean {
  if (value === undefined || value === null) return false;
  if (typeof value === "string") return value.trim().length > 0;
  return true;
}

export interface SurveyRespondentPlayerProps {
  title: string;
  mode: "conversational" | "classic";
  questions: ClientSurveyQuestion[];
  status?: "active" | "closed" | "quota_full" | "not_started";
  allowModeSwitch?: boolean;
  anonymousMode?: boolean;
  requireGdprConsent?: boolean;
  previewMode?: boolean;
  initialAnswers?: Record<string, unknown>;
  resumedSession?: boolean;
  onAutoSave?: (answers: Record<string, unknown>) => void;
  onSubmit: (answers: Record<string, unknown>) => void;
}

/** Dual-mode (Conversational Typeform + Classic) accessible Survey Respondent Player. */
export function SurveyRespondentPlayer(props: SurveyRespondentPlayerProps) {
  const [activeMode, setActiveMode] = useState<"conversational" | "classic">(props.mode);
  const [answers, setAnswers] = useState<Record<string, unknown>>(() => ({ ...(props.initialAnswers ?? {}) }));
  const [stepIndex, setStepIndex] = useState(0);
  const [errorMsg, setErrorMsg] = useState<string | null>(null);
  const [savedFlag, setSavedFlag] = useState(false);
  const [gdprAccepted, setGdprAccepted] = useState(!props.requireGdprConsent);
  const [submitted, setSubmitted] = useState(false);

  const visibleQuestions = useMemo(
    () => evaluateClientVisibleQuestions(props.questions, answers),
    [props.questions, answers],
  );

  const safeStepIndex = Math.min(stepIndex, Math.max(0, visibleQuestions.length - 1));
  const currentQuestion = visibleQuestions[safeStepIndex];

  const answeredCount = visibleQuestions.filter((q) => isAnswerFilled(answers[q.id])).length;
  const progressPct = visibleQuestions.length > 0 ? Math.round((answeredCount / visibleQuestions.length) * 100) : 0;
  const estimatedMinutes = Math.max(1, Math.ceil(visibleQuestions.length / 4));

  function updateAnswer(questionId: string, value: unknown) {
    const next = { ...answers, [questionId]: value };
    setAnswers(next);
    setErrorMsg(null);
    if (props.onAutoSave) {
      props.onAutoSave(next);
      setSavedFlag(true);
    }
  }

  function buildPrunedAnswers(): Record<string, unknown> {
    const visSet = new Set(visibleQuestions.map((q) => q.id));
    const pruned: Record<string, unknown> = {};
    for (const [k, v] of Object.entries(answers)) {
      if (visSet.has(k) && isAnswerFilled(v)) {
        pruned[k] = v;
      }
    }
    return pruned;
  }

  function handleNext() {
    if (!currentQuestion) return;
    if (currentQuestion.required && !isAnswerFilled(answers[currentQuestion.id])) {
      setErrorMsg(`Please answer "${interpolateClientPiping(currentQuestion.title, answers)}" before continuing.`);
      return;
    }
    setErrorMsg(null);
    setStepIndex((idx) => Math.min(visibleQuestions.length - 1, idx + 1));
  }

  function handleSubmit() {
    for (const q of visibleQuestions) {
      if (q.required && !isAnswerFilled(answers[q.id])) {
        setErrorMsg(`Please complete required question: ${interpolateClientPiping(q.title, answers)}`);
        return;
      }
    }
    if (props.requireGdprConsent && !gdprAccepted) {
      setErrorMsg("Please accept the privacy consent before submitting.");
      return;
    }
    setErrorMsg(null);
    if (props.previewMode) {
      setSubmitted(true);
      return;
    }
    props.onSubmit(buildPrunedAnswers());
    setSubmitted(true);
  }

  useEffect(() => {
    if (activeMode !== "conversational" || props.status && props.status !== "active" || submitted) return;
    function onKeyDown(e: KeyboardEvent) {
      if (!currentQuestion) return;
      if (e.key === "Enter" && currentQuestion.type !== "open") {
        e.preventDefault();
        if (safeStepIndex < visibleQuestions.length - 1) handleNext();
        else handleSubmit();
      } else if (currentQuestion.type === "single" && currentQuestion.options && /^[1-9]$/.test(e.key)) {
        const opt = currentQuestion.options[Number(e.key) - 1];
        if (opt !== undefined) updateAnswer(currentQuestion.id, opt);
      }
    }
    window.addEventListener("keydown", onKeyDown);
    return () => window.removeEventListener("keydown", onKeyDown);
  });

  if (props.status === "closed") {
    return <section><h1>{props.title}</h1><p>This survey is closed and no longer accepting responses.</p></section>;
  }
  if (props.status === "quota_full") {
    return <section><h1>{props.title}</h1><p>Response quota reached. Thank you for your interest.</p></section>;
  }
  if (props.status === "not_started") {
    return <section><h1>{props.title}</h1><p>This survey is not open yet. Please check back later.</p></section>;
  }

  if (submitted) {
    return (
      <section>
        <h1>{props.title}</h1>
        {props.previewMode ? <p>Preview mode complete — no response was recorded.</p> : <p>Thank you for your response!</p>}
      </section>
    );
  }

  const questionsToRender = activeMode === "conversational"
    ? (currentQuestion ? [currentQuestion] : [])
    : visibleQuestions;

  return (
    <section aria-label={props.title}>
      <header>
        <h1>{props.title}</h1>
        <div>
          <span>~{estimatedMinutes} min</span>
          {props.anonymousMode && <span>Anonymous</span>}
          {savedFlag && <span>Saved</span>}
          {props.allowModeSwitch && (
            <button
              type="button"
              onClick={() => setActiveMode((m) => (m === "conversational" ? "classic" : "conversational"))}
            >
              {activeMode === "conversational" ? "Classic view" : "Conversational view"}
            </button>
          )}
        </div>
        <div
          role="progressbar"
          aria-valuemin={0}
          aria-valuemax={100}
          aria-valuenow={progressPct}
        >
          {progressPct}%
        </div>
        {props.resumedSession && <p>Resumed from saved draft</p>}
      </header>

      {errorMsg && <div role="alert">{errorMsg}</div>}

      <div>
        {questionsToRender.map((q) => {
          const labelText = interpolateClientPiping(q.title, answers);
          return (
            <div key={q.id}>
              <label htmlFor={`survey-q-${q.id}`}>
                {labelText}
                {q.required && <span aria-hidden="true">*</span>}
              </label>

              {q.type === "single" && q.options && (
                <div>
                  {q.options.map((opt) => (
                    <button
                      key={opt}
                      type="button"
                      aria-pressed={answers[q.id] === opt ? "true" : "false"}
                      onClick={() => updateAnswer(q.id, opt)}
                    >
                      {opt}
                    </button>
                  ))}
                </div>
              )}

              {q.type === "nps" && (
                <div>
                  {Array.from({ length: 11 }, (_, score) => (
                    <button
                      key={score}
                      type="button"
                      aria-pressed={answers[q.id] === score ? "true" : "false"}
                      onClick={() => updateAnswer(q.id, score)}
                    >
                      {score}
                    </button>
                  ))}
                </div>
              )}

              {q.type === "open" && (
                <textarea
                  id={`survey-q-${q.id}`}
                  aria-label={labelText}
                  value={typeof answers[q.id] === "string" ? (answers[q.id] as string) : ""}
                  onChange={(e) => updateAnswer(q.id, e.target.value)}
                />
              )}
            </div>
          );
        })}
      </div>

      {props.requireGdprConsent && (
        <label>
          <input
            type="checkbox"
            checked={gdprAccepted}
            onChange={(e) => setGdprAccepted(e.target.checked)}
          />
          I consent to the privacy notice
        </label>
      )}

      <footer>
        {activeMode === "conversational" ? (
          <div>
            <button type="button" disabled={safeStepIndex === 0} onClick={() => setStepIndex((i) => Math.max(0, i - 1))}>
              Back
            </button>
            {safeStepIndex < visibleQuestions.length - 1 ? (
              <button type="button" onClick={handleNext}>Next</button>
            ) : (
              <button type="button" onClick={handleSubmit}>Submit</button>
            )}
          </div>
        ) : (
          <button type="button" onClick={handleSubmit}>Submit</button>
        )}
      </footer>
    </section>
  );
}

/** High-performance multi-org tenant-isolated survey response filter & KPI aggregator. */
export function filterAndAggregateSurveyResponses(
  responses: readonly ClientSurveyResponse[],
  options: {
    orgId: string;
    includeExcluded?: boolean;
    segmentQuestionId?: string;
    segmentValue?: string;
  },
): ClientSurveyAggregate {
  const orgRows: ClientSurveyResponse[] = [];
  let excludedCount = 0;

  for (const r of responses) {
    if (r.orgId !== options.orgId) continue;
    if (r.analysis === "excluded") excludedCount += 1;
    if (!options.includeExcluded && r.analysis === "excluded") continue;
    if (options.segmentQuestionId && options.segmentValue) {
      if (r.answers[options.segmentQuestionId] !== options.segmentValue) continue;
    }
    orgRows.push(r);
  }

  const completed = orgRows.filter((r) => r.completed);
  const completionRatePct = orgRows.length > 0 ? Math.round((completed.length / orgRows.length) * 100) : 0;

  const durations = completed.map((r) => r.durationSeconds).filter((d) => Number.isFinite(d) && d >= 0).sort((a, b) => a - b);
  let medianDurationSeconds: number | null = null;
  if (durations.length > 0) {
    const mid = Math.floor(durations.length / 2);
    medianDurationSeconds = durations.length % 2 === 1
      ? durations[mid]!
      : Math.round((durations[mid - 1]! + durations[mid]!) / 2);
  }

  let promoters = 0;
  let detractors = 0;
  let npsTotal = 0;
  for (const r of completed) {
    if (typeof r.nps === "number" && r.nps >= 0 && r.nps <= 10) {
      npsTotal += 1;
      if (r.nps >= 9) promoters += 1;
      else if (r.nps <= 6) detractors += 1;
    }
  }
  const npsScore = npsTotal > 0
    ? Math.round((promoters / npsTotal) * 100) - Math.round((detractors / npsTotal) * 100)
    : null;

  return {
    filteredResponses: completed,
    validCount: completed.length,
    excludedCount,
    completionRatePct,
    medianDurationSeconds,
    npsScore,
  };
}

export interface SurveyInsightsOverviewPanelProps {
  title: string;
  orgId: string;
  responses: ClientSurveyResponse[];
  segmentQuestionId?: string;
  segmentOptions?: string[];
  onExportCsv: () => void;
  onExportMarkdown: () => void;
}

/** Interactive Survey Insights Dashboard with NPS gauge, completion KPIs, segment filter & 1-click export. */
export function SurveyInsightsOverviewPanel(props: SurveyInsightsOverviewPanelProps) {
  const [includeExcluded, setIncludeExcluded] = useState(false);
  const [segmentValue, setSegmentValue] = useState("");

  const agg = useMemo(
    () =>
      filterAndAggregateSurveyResponses(props.responses, {
        orgId: props.orgId,
        includeExcluded,
        segmentQuestionId: props.segmentQuestionId,
        segmentValue: segmentValue || undefined,
      }),
    [props.responses, props.orgId, includeExcluded, props.segmentQuestionId, segmentValue],
  );

  const formattedNps = agg.npsScore === null ? "—" : agg.npsScore > 0 ? `+${agg.npsScore}` : String(agg.npsScore);

  return (
    <section aria-label={props.title}>
      <header>
        <h2>{props.title}</h2>
        <div>
          <label>
            <input
              type="checkbox"
              checked={includeExcluded}
              onChange={(e) => setIncludeExcluded(e.target.checked)}
            />
            Include excluded
          </label>
          {props.segmentOptions && props.segmentOptions.length > 0 && (
            <select
              aria-label="Segment filter"
              value={segmentValue}
              onChange={(e) => setSegmentValue(e.target.value)}
            >
              <option value="">All segments</option>
              {props.segmentOptions.map((opt) => (
                <option key={opt} value={opt}>{opt}</option>
              ))}
            </select>
          )}
          <button type="button" disabled={agg.validCount === 0} onClick={props.onExportCsv}>
            Export CSV
          </button>
          <button type="button" disabled={agg.validCount === 0} onClick={props.onExportMarkdown}>
            Export Markdown
          </button>
        </div>
      </header>

      <div>
        <div><span>Valid Responses</span><strong data-testid="valid-count">{agg.validCount}</strong></div>
        <div><span>Excluded</span><strong data-testid="excluded-count">{agg.excludedCount}</strong></div>
        <div><span>NPS</span><strong data-testid="nps-score">{formattedNps}</strong></div>
        <div><span>Completion Rate</span><strong data-testid="completion-rate">{agg.completionRatePct}%</strong></div>
        <div><span>Median Duration</span><strong data-testid="median-duration">{agg.medianDurationSeconds !== null ? `${agg.medianDurationSeconds}s` : "—"}</strong></div>
      </div>

      {agg.validCount === 0 && <p>No valid responses yet for this filter.</p>}
    </section>
  );
}
