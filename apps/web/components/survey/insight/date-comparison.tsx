"use client";

import { isValidSurveyResponse } from "@repo/contracts/survey-report";
import { Button } from "@/components/ui/button";
import type { AnalysisBatch } from "@/lib/survey/summary-measures";
import { localDate } from "@/lib/survey/local-range";
import type { Day, Insights } from "./analysis";
import { adjacentRange, type DateRange } from "./periods";
import { f, pc } from "./graphics";

// Retain counts only. Moving through dates must not rerun question analysis for the prior period.
export function submissionCalendar(responses: AnalysisBatch["responses"]) {
  const days = new Map<string, Day>();
  let latest = -Infinity;
  let first = "";
  let last = "";
  for (const response of responses) {
    const time = Date.parse(response.submittedAt);
    if (!Number.isFinite(time)) continue;
    latest = Math.max(latest, time);
    const date = localDate(new Date(time));
    if (!first || date < first) first = date;
    if (date > last) last = date;
    const counts = days.get(date) ?? { date, total: 0, valid: 0 };
    counts.total++;
    if (isValidSurveyResponse(response)) counts.valid++;
    days.set(date, counts);
  }
  return { days, latest, first, last };
}

function dates(from: string, until: string) {
  return from === until ? from : from + " – " + until;
}

export function DateComparison({ en, data, calendar, onShift, onBack }: {
  en: boolean;
  data: Insights;
  calendar: ReturnType<typeof submissionCalendar>;
  onShift: (next: DateRange) => void;
  onBack?: () => void;
}) {
  const { timeline, submitted, valid, from, until } = data;
  if (!calendar.first && !onBack) return null;
  const filtered = !!(from || until);
  const range = { from: from || calendar.first, until: until || calendar.last };
  const previous = filtered ? adjacentRange(range, -1) : undefined;
  const next = filtered ? adjacentRange(range, 1) : undefined;
  const overlaps = (r: DateRange) => r.until >= calendar.first && r.from <= calendar.last;
  let total = 0, included = 0;
  if (previous && overlaps(previous)) {
    for (const day of calendar.days.values()) {
      if (day.date < previous.from || day.date > previous.until) continue;
      total += day.total;
      included += day.valid;
    }
  }
  const signed = (value: number) => (value > 0 ? "+" : "") + f(value);
  const points = total && submitted ? Number((100 * (valid / submitted - included / total)).toFixed(1)) : null;
  return (
    <div className="space-y-2 text-12 tabular-nums text-muted-foreground">
      <div className="flex flex-wrap items-center justify-between gap-2">
        <p aria-live="polite">
          {timeline.length
            ? (en ? "Submission dates " : "实际提交日期 ") + dates(timeline[0]!.date, timeline.at(-1)!.date) +
              " · " + (en ? "Days with submissions " + timeline.length : "有提交 " + timeline.length + " 天")
            : (en ? "No submissions in this range" : "当前范围内无提交")}
        </p>
        {filtered && <div className="flex flex-wrap items-center gap-1">
          {onBack && <Button size="sm" variant="ghost" onClick={onBack}>
            {en ? "Back to original range" : "返回原范围"}
          </Button>}
          {([previous, next] as const).map((target, index) => (
            <Button key={index} size="sm" variant="outline"
              disabled={!target || !overlaps(target)}
              title={target && dates(target.from, target.until)}
              onClick={() => target && onShift(target)}>
              {index ? (en ? "Next period" : "下一期") : (en ? "Previous period" : "上一期")}
            </Button>
          ))}
        </div>}
      </div>
      {previous && <div aria-live="polite" className="flex flex-wrap gap-x-4 gap-y-1">
        <span>{en ? "Previous period " : "上期 "}{dates(previous.from, previous.until)}</span>
        {total ? <>
          <span>{en ? "Submitted " : "提交 "}{f(total)}</span>
          <span>{en ? "Valid " : "有效 "}{f(included)}</span>
          <span>{en ? "Valid rate " : "有效率 "}{pc(included, total)}</span>
          {submitted > 0 && <span className="font-medium text-foreground">
            {en ? "Change vs. prior period" : "本期较上期"} · {en ? "Submitted " : "提交 "}{signed(submitted - total)}
            {" · "}{en ? "Valid " : "有效 "}{signed(valid - included)}
            {" · "}{en ? "Valid rate " : "有效率 "}{points !== null && points > 0 ? "+" : ""}
            {points?.toFixed(1)}{en ? " pp" : " 个百分点"}
          </span>}
        </> : <span>{en ? "No prior submissions to compare." : "上期无提交，暂无法比较。"}</span>}
      </div>}
    </div>
  );
}
